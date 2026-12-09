package com.yirenshi.meals

import java.util.Calendar
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs

@kotlinx.serialization.Serializable
internal enum class HealthKind { WATER, SLEEP, WORKOUT }

@kotlinx.serialization.Serializable
internal data class HealthEntry(
    val id: String,
    val kind: HealthKind,
    val day: String,
    val amount: Int,
    val label: String = "",
    val start: String = "",
    val end: String = "",
    val zoneId: String = if (kind == HealthKind.SLEEP) TimeZone.getDefault().id else "",
    val source: String = "",
    val sourceId: String = "",
    val usesReportedSleepDuration: Boolean = false,
) {
    fun validate() {
        require(id.isNotBlank() && HealthDates.validDay(day)) { "请选择有效的记录日期" }
        require(source.isBlank() == sourceId.isBlank()) { "来源与原记录标识须同时提供" }
        when (kind) {
            HealthKind.WATER -> require(amount in 1..2000 && label.isEmpty() && start.isEmpty() && end.isEmpty()) {
                "单次饮水量须为 1–2000 mL"
            }
            HealthKind.WORKOUT -> require(amount in 1..300 && label.isNotBlank() && label.length <= 40 && start.isEmpty() && end.isEmpty()) {
                "请填写运动类型（最多 40 字）和 1–300 分钟的时长"
            }
            HealthKind.SLEEP -> require(label.isEmpty() && amount in 30..840 &&
                (HealthDates.sleepMinutes(day, start, end, zoneId) == amount ||
                    (usesReportedSleepDuration && HealthDates.validClock(start) && HealthDates.validClock(end) && start != end))) {
                "请核对入睡和起床时间，睡眠须在 30 分钟到 14 小时之间"
            }
        }
    }
}

internal object HealthDates {
    private val isoDay = Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")
    private val clock = Regex("(?:[01][0-9]|2[0-3]):[0-5][0-9]")
    private val zones by lazy { TimeZone.getAvailableIDs().toSet() }

    private fun calendar(day: String, zone: TimeZone = TimeZone.getDefault()): GregorianCalendar {
        require(isoDay.matches(day)) { "日期格式应为 YYYY-MM-DD" }
        return GregorianCalendar(zone, Locale.ROOT).apply {
            clear()
            isLenient = false
            set(day.substring(0, 4).toInt(), day.substring(5, 7).toInt() - 1, day.substring(8).toInt(), 12, 0)
            timeInMillis // Resolve fields now, before calendar arithmetic.
        }
    }

    private fun key(date: Calendar): String = String.format(Locale.ROOT, "%04d-%02d-%02d",
        date.get(Calendar.YEAR), date.get(Calendar.MONTH) + 1, date.get(Calendar.DAY_OF_MONTH))

    fun today(): String = key(GregorianCalendar())

    fun validDay(day: String): Boolean = runCatching { key(calendar(day)) == day }.getOrDefault(false)

    fun validClock(value: String): Boolean = clock.matches(value)

    fun shift(day: String, delta: Int): String = key(calendar(day).apply { add(Calendar.DAY_OF_MONTH, delta) })

    fun monday(day: String): String = shift(day, -((calendar(day).get(Calendar.DAY_OF_WEEK) + 5) % 7))

    fun sleepMinutes(day: String, start: String, end: String, zoneId: String = TimeZone.getDefault().id): Int {
        if (!clock.matches(start) || !clock.matches(end) || start == end) return 0
        val zone = TimeZone.getTimeZone(zoneId)
        if (zone.id != zoneId && zoneId !in zones) return 0
        return try {
            val wake = calendar(day, zone)
            val bed = wake.clone() as Calendar
            if (start > end) bed.add(Calendar.DAY_OF_MONTH, -1)
            fun at(date: Calendar, value: String): Long {
                date.set(Calendar.HOUR_OF_DAY, value.take(2).toInt())
                date.set(Calendar.MINUTE, value.takeLast(2).toInt())
                return date.timeInMillis
            }
            ((at(wake, end) - at(bed, start)) / 60_000L).toInt()
        } catch (_: IllegalArgumentException) {
            0
        }
    }
}

@kotlinx.serialization.Serializable
internal data class HealthData(val goals: DailyGoals, val entries: List<HealthEntry>, val life: LifeData = LifeData())

internal enum class HealthSaveResult { SAVED, CONFIRM, FAILED }

/** A null result asks the caller to confirm overwriting the sleep entry on the target day. */
internal fun updatedHealthEntries(entries: List<HealthEntry>, entry: HealthEntry, confirmed: Boolean): List<HealthEntry>? {
    entry.validate()
    val target = if (entry.kind == HealthKind.SLEEP) entries.find { it.day == entry.day && it.kind == HealthKind.SLEEP } else null
    if (target != null && abs(target.amount - entry.amount) > 30 && !confirmed) return null
    val saved = if (target != null) entry.copy(id = target.id) else entry
    return entries.filterNot { it.id == entry.id || it.id == saved.id } + saved
}
