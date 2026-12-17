package com.yirenshi.meals

import android.content.Context
import android.content.Intent
import android.util.AtomicFile
import kotlinx.serialization.Serializable
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.UUID

@Serializable
internal data class ReminderRule(
    val id: String, val kind: String, val hour: Int, val minute: Int,
    val weekdays: List<Int>, val enabled: Boolean,
) {
    val label get() = when (kind) { "water" -> "喝水"; "activity" -> "活动"; else -> "准备睡觉" }
    val time get() = String.format(Locale.ROOT, "%02d:%02d", hour, minute)

    fun validate() {
        require(UUID.fromString(id).toString() == id && kind in setOf("water", "activity", "sleep")) { "提醒类型或标识无效" }
        require(hour in 0..23 && minute in 0..59 && weekdays.isNotEmpty() &&
            weekdays.all { it in 1..7 } && weekdays.distinct().size == weekdays.size) { "提醒时间或重复日无效" }
    }

    fun timeForDay(day: Calendar): Long? {
        val weekday = (day.get(Calendar.DAY_OF_WEEK) + 5) % 7 + 1
        if (weekday !in weekdays) return null
        return (day.clone() as Calendar).apply {
            set(Calendar.HOUR_OF_DAY, hour); set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    fun nextAfter(now: Long, excludeDay: String = ""): Long {
        val day = Calendar.getInstance().apply { timeInMillis = now }
        for (offset in 0..14) {
            val time = timeForDay(day)
            if (time != null && time > now && reminderDay(time) != excludeDay) return time
            day.add(Calendar.DATE, 1)
        }
        error("无法计算下次提醒")
    }
}

private fun reminderDay(millis: Long) = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(java.util.Date(millis))

@Serializable
internal data class ReminderRow(
    val rule: ReminderRule, val next: Long, val occurrenceDay: String = "", val token: String = "",
    val snooze: Long = 0, val posted: Boolean = false,
) {
    fun visible(now: Long) = rule.enabled && token.isNotEmpty() && snooze <= now
    fun wakeTime() = if (snooze > 0) minOf(next, snooze) else next
}

@Serializable private data class ReminderDisk(val rows: List<ReminderRow>)
@Serializable private data class ReminderBackup(val version: Int, val rules: List<ReminderRule>)
@Serializable private data class ReminderRestoreRow(
    val rule: ReminderRule,
    val next: Long,
    val occurrenceDay: String,
    val token: String,
    val snooze: Long,
    val posted: Boolean,
)
@Serializable private data class ReminderRestoreSnapshot(val rows: List<ReminderRestoreRow>)
internal data class ReminderStateSummary(
    val rules: Int,
    val enabledRules: Int,
    val pendingInstances: Int,
    val snoozedInstances: Int,
    val postedNotifications: Int,
)

internal object ReminderEngine {
    const val EXTRA_KIND = "com.yirenshi.meals.reminder.KIND"
    internal const val EXTRA_TOKEN = "com.yirenshi.meals.reminder.TOKEN"
    private const val LIMIT = 128

    private fun file(c: Context) = AtomicFile(File(c.noBackupFilesDir, "life-reminders-v1.json"))

    @Synchronized fun rows(c: Context): List<ReminderRow> {
        val file = file(c)
        val bytes = try { file.readFully() } catch (e: java.io.FileNotFoundException) {
            if (file.baseFile.exists()) throw e else return emptyList()
        }
        return journalJson.decodeFromString(ReminderDisk.serializer(), bytes.toString(Charsets.UTF_8)).rows
    }

    private fun write(c: Context, rows: List<ReminderRow>) {
        val bytes = journalJson.encodeToString(ReminderDisk.serializer(), ReminderDisk(rows)).toByteArray(Charsets.UTF_8)
        val storage = file(c)
        val out = storage.startWrite()
        try { out.write(bytes); storage.finishWrite(out) }
        catch (e: Exception) { storage.failWrite(out); throw e }
    }

    private fun fresh(rule: ReminderRule) = ReminderRow(rule, if (rule.enabled) rule.nextAfter(System.currentTimeMillis()) else 0)

    @Synchronized fun change(c: Context, original: ReminderRule?, newRule: ReminderRule?) {
        val id = newRule?.id ?: requireNotNull(original).id
        val current = rows(c)
        require(current.find { it.rule.id == id }?.rule == original) { "提醒已更改，请重新编辑" }
        val updated = current.filterNot { it.rule.id == id }.toMutableList()
        newRule?.let { it.validate(); updated.add(fresh(it)) }
        require(updated.size <= LIMIT) { "最多设置 $LIMIT 条提醒" }
        write(c, updated)
        ReminderPlatform.cancel(c, id)
        updated.find { it.rule.id == id && it.rule.enabled }?.let { ReminderPlatform.schedule(c, it) }
    }

    /** All entry points share this serialized transaction. Foreground polling also catches delayed alarms. */
    @Synchronized fun refresh(c: Context, resetClock: Boolean = false, rearm: Boolean = false): List<ReminderRow> {
        val before = rows(c)
        val now = System.currentTimeMillis()
        val today = reminderDay(now)
        val updated = before.map { old ->
            val rule = old.rule
            if (!rule.enabled) return@map old
            var row = old
            if (resetClock) {
                // Keep a snooze as an absolute instant. Recompute scheduled hours in the new local zone.
                row = row.copy(next = rule.nextAfter(now, row.occurrenceDay))
            }
            if (row.next <= now) {
                // Recover today's due instance even if the device was off through an earlier one.
                val due = rule.timeForDay(Calendar.getInstance().apply { timeInMillis = now })
                row = if (due != null && due <= now && today != row.occurrenceDay) {
                    ReminderRow(rule, rule.nextAfter(now, today), today, UUID.randomUUID().toString())
                } else row.copy(next = rule.nextAfter(now, row.occurrenceDay))
            }
            if (row.snooze in 1..now) row = row.copy(snooze = 0, posted = false)
            if (row.token.isNotEmpty() && row.occurrenceDay != today && old.snooze == 0L && row.snooze == 0L) {
                // A snooze may legitimately cross midnight. Retire a stale instance only at a new scheduled occurrence.
                if (dueDayIsSuperseded(rule, row.occurrenceDay, now)) row = row.copy(token = "", posted = false)
            }
            row
        }.toMutableList()
        if (before != updated) write(c, updated)
        var postedChanged = false
        for ((index, row) in updated.withIndex()) {
            val old = before[index]
            if (!row.rule.enabled) continue
            if (old.token.isNotEmpty() && old.token != row.token) ReminderPlatform.clearNotification(c, row.rule.id)
            if (row.visible(now) && (!row.posted || rearm) && ReminderPlatform.notify(c, row)) {
                updated[index] = row.copy(posted = true)
                postedChanged = true
            }
            if (rearm || resetClock || old.wakeTime() != row.wakeTime()) ReminderPlatform.schedule(c, row)
        }
        if (postedChanged) write(c, updated)
        return updated
    }

    private fun dueDayIsSuperseded(rule: ReminderRule, day: String, now: Long): Boolean {
        val start = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).parse(day)?.time ?: return true
        return rule.nextAfter(start, day) <= now
    }

    @Synchronized fun respond(c: Context, id: String, token: String, later: Boolean): String? {
        val rows = rows(c).toMutableList()
        val i = rows.indexOfFirst { it.rule.id == id && it.token == token && it.visible(System.currentTimeMillis()) }
        if (i < 0) return null
        val old = rows[i]
        rows[i] = old.copy(token = if (later) UUID.randomUUID().toString() else "", posted = false,
            snooze = if (later) System.currentTimeMillis() + 10 * 60_000L else 0)
        write(c, rows)
        ReminderPlatform.clearNotification(c, id)
        ReminderPlatform.schedule(c, rows[i])
        return old.rule.kind
    }

    fun consumeRecordIntent(context: Context, intent: Intent?): String? {
        if (intent?.action != ReminderPlatform.OPEN) return null
        val id = intent.data?.lastPathSegment ?: return null
        val token = intent.getStringExtra(EXTRA_TOKEN) ?: return null
        val kind = intent.getStringExtra(EXTRA_KIND) ?: return null
        intent.removeExtra(EXTRA_TOKEN)
        return respond(context, id, token, later = false)?.takeIf { it == kind }
    }

    fun exportRules(context: Context): String = journalJson.encodeToString(ReminderBackup.serializer(),
        ReminderBackup(1, rows(context).map { it.rule }))

    @Synchronized fun restoreStateSnapshot(context: Context): String = journalJson.encodeToString(
        ReminderRestoreSnapshot.serializer(),
        ReminderRestoreSnapshot(rows(context).map {
            ReminderRestoreRow(it.rule, it.next, it.occurrenceDay, it.token, it.snooze, it.posted)
        }),
    )

    @Synchronized fun restoreComparison(context: Context) = restoreStateSnapshot(context) to stateSummary(context)

    @Synchronized fun stateSummary(context: Context): ReminderStateSummary {
        val current = rows(context)
        return ReminderStateSummary(
            rules = current.size,
            enabledRules = current.count { it.rule.enabled },
            pendingInstances = current.count { it.token.isNotEmpty() },
            snoozedInstances = current.count { it.snooze > 0 },
            postedNotifications = current.count { it.posted },
        )
    }

    private fun decodeBackup(raw: String): List<ReminderRule> {
        require(raw.length <= 128 * 1024) { "提醒备份过大" }
        val backup = journalJson.decodeFromString(ReminderBackup.serializer(), raw)
        require(backup.version == 1 && backup.rules.size <= LIMIT && backup.rules.distinctBy { it.id }.size == backup.rules.size) { "提醒备份格式无效" }
        backup.rules.forEach(ReminderRule::validate)
        return backup.rules
    }

    fun validateBackup(raw: String): Int = decodeBackup(raw).size

    @Synchronized fun restoreWithJournal(
        context: Context,
        raw: String?,
        expectedRulesSnapshot: String,
        saveJournal: () -> Unit,
    ) {
        check(restoreStateSnapshot(context) == expectedRulesSnapshot) { RESTORE_CONFLICT }
        if (raw == null) return saveJournal()
        val old = rows(context)
        val restored = decodeBackup(raw).map { fresh(it.copy(enabled = false)) }
        write(context, restored)
        try { saveJournal() } catch (failure: Exception) {
            write(context, old)
            throw failure
        }
        old.forEach { runCatching { ReminderPlatform.cancel(context, it.rule.id) } }
    }
}
