package com.yirenshi.meals

import android.content.Context
import android.system.Os
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest

internal data class HealthBackup(val goals: DailyGoals, val entries: List<HealthEntry>?, val life: LifeData? = null,
    val reminderRules: String? = null, val mediaManifest: List<MealMediaAsset> = emptyList(),
    val mediaIncluded: Boolean = false, val mediaProblems: Set<String> = emptySet(), val mediaMalformed: Boolean = false,
    private val decodePhoto: (ByteArray) -> Boolean = ::decodeBackupPhoto) {
    val unavailablePhotoIds = validateBackupPhotoIds(this, decodePhoto)
    val summary: String get() {
        val target = "每日目标：饮水 ${goals.waterMl} mL · 睡眠 ${goals.sleepMinutes} 分钟 · 运动 ${goals.workoutMinutes} 分钟"
        val rows = entries ?: return "$target\n旧版目标备份。确认后只恢复目标，保留本机健康记录。"
        val range = if (rows.isEmpty()) "没有健康记录" else "${rows.minOf { it.day }} 至 ${rows.maxOf { it.day }}"
        val counts = HealthKind.values().associateWith { kind -> rows.count { it.kind == kind } }
        val photoCount = life?.meals?.count { it.photoId != null } ?: 0
        val unavailable = unavailableBackupPhotoCount(this)
        val media = when {
            mediaIncluded -> "含照片 ${photoCount - unavailable} 张${if (unavailable == 0) "" else " · 附件不可用 $unavailable 张"}。"
            photoCount > 0 -> "照片未包含，恢复后附件不可用 $photoCount 张。"
            else -> "仅数据备份（不含照片）。"
        }
        val extra = life?.let { "同时恢复本机生活资料、${it.plans.size} 条计划、${it.meals.size} 餐和采购进度。$media" } ?: "保留现有计划、采购及生活资料。"
        val reminders = reminderRules?.let { "\n还原 ${ReminderEngine.validateBackup(it)} 条提醒。恢复后可在设置里重新启用。" }.orEmpty()
        return "$target\n$range\n饮水 ${counts[HealthKind.WATER]} 条 · 睡眠 ${counts[HealthKind.SLEEP]} 条 · 运动 ${counts[HealthKind.WORKOUT]} 条\n$extra$reminders"
    }
}

internal class HealthStorage(context: Context) {
    private val file = File(context.noBackupFilesDir, "health-journal.json")
    private val preferences = AppPreferences(context)

    // Compare the on-disk journal even when recovering from an unreadable payload.
    fun revision(): String? {
        if (!file.exists()) return null
        val hash = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(8192)
            while (true) {
                val size = input.read(buffer)
                if (size < 0) break
                hash.update(buffer, 0, size)
            }
        }
        return Base64.encodeToString(hash.digest(), Base64.NO_WRAP)
    }

    fun read(): HealthData {
        if (!file.exists()) return HealthData(preferences.goals(), emptyList())
        require(file.length() <= MAX_HEALTH_BYTES) { "本机日志超过大小上限" }
        val saved = decodeBackup(file.readText(Charsets.UTF_8))
        return HealthData(saved.goals, saved.entries.orEmpty(), saved.life ?: LifeData())
    }

    fun write(data: HealthData) {
        val raw = encodeBackup(data)
        val temp = File.createTempFile("health-", ".tmp", file.parentFile)
        try {
            FileOutputStream(temp).use { stream ->
                stream.write(raw.toByteArray(Charsets.UTF_8))
                stream.fd.sync()
            }
            Os.rename(temp.absolutePath, file.absolutePath)
        } finally {
            temp.delete()
        }
    }
}

private const val FORMAT = "tanlang-hua-ji-goals-backup"
internal const val MAX_HEALTH_BYTES = 16 * 1024 * 1024

internal fun DailyGoals.validate() {
    require(waterMl in 500..5000 && waterMl % 250 == 0) { "饮水目标须为 500–5000 mL，按 250 mL 调整" }
    require(sleepMinutes in 240..720 && sleepMinutes % 30 == 0) { "睡眠目标须为 240–720 分钟，按 30 分钟调整" }
    require(workoutMinutes in 10..120 && workoutMinutes % 5 == 0) { "运动目标须为 10–120 分钟，按 5 分钟调整" }
}

private fun JSONObject.integer(key: String): Int = get(key) as? Int ?: error("$key 须为整数")
private fun JSONObject.text(key: String): String = get(key) as? String ?: error("$key 须为文本")

private fun entryArray(entries: List<HealthEntry>): JSONArray = JSONArray().apply {
    entries.forEach { entry ->
        put(JSONObject().put("id", entry.id).put("kind", entry.kind.name).put("day", entry.day)
            .put("amount", entry.amount).put("label", entry.label).put("start", entry.start)
            .put("end", entry.end).put("zoneId", entry.zoneId))
    }
}

private fun checksum(goals: DailyGoals, entries: JSONArray?): String {
    val prefix = "${goals.waterMl}|${goals.sleepMinutes}|${goals.workoutMinutes}|$FORMAT"
    val value = if (entries == null) "$prefix|1" else "$prefix|2|$entries"
    val digest = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
    return Base64.encodeToString(digest, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
}

internal fun encodeBackup(data: HealthData, reminderRules: String? = null): String {
    val payload = encodeJournalPayload(data)
    val envelope = JSONObject().put("format", FORMAT).put("payload", payload)
    if (reminderRules == null) envelope.put("version", 3).put("checksum", digest(payload))
    else {
        ReminderEngine.validateBackup(reminderRules)
        envelope.put("version", 4).put("reminders", reminderRules).put("checksum", digest("$payload\n$reminderRules"))
    }
    val raw = envelope.toString()
    require(raw.toByteArray(Charsets.UTF_8).size <= MAX_HEALTH_BYTES) { "健康日志超过 16 MiB 上限" }
    return raw
}

private fun digest(text: String) = Base64.encodeToString(MessageDigest.getInstance("SHA-256")
    .digest(text.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)

private fun HealthData.normalizeLegacyMealDishes(): HealthData {
    fun CookedMeal.hasPlaceholder() = isUnnamedQuickMeal && dishes.singleOrNull() == ""
    if (life.meals.none { it.hasPlaceholder() }) return this
    val meals = life.meals.map { if (it.hasPlaceholder()) it.copy(dishes = emptyList()) else it }
    return copy(life = life.copy(meals = meals))
}

internal fun encodeJournalPayload(data: HealthData): String {
    val normalized = data.normalizeLegacyMealDishes()
    normalized.validateAll()
    return journalJson.encodeToString(HealthData.serializer(), normalized)
}

internal fun decodeJournalPayload(payload: String): HealthData =
    journalJson.decodeFromString(HealthData.serializer(), payload).normalizeLegacyMealDishes().also(HealthData::validateAll)

internal fun HealthData.validateAll() {
    goals.validate()
    entries.forEach(HealthEntry::validate)
    require(entries.distinctBy { it.id }.size == entries.size)
    val sleep = entries.filter { it.kind == HealthKind.SLEEP }
    require(sleep.distinctBy { it.day }.size == sleep.size)
    val external = entries.filter { it.source.isNotEmpty() }
    require(external.distinctBy { it.source to it.sourceId }.size == external.size)
    life.validate()
}

internal fun decodeBackup(raw: String): HealthBackup {
    val input = JSONTokener(raw)
    val root = input.nextValue() as? JSONObject ?: error("健康备份须为 JSON 对象")
    require(input.nextClean() == '\u0000') { "备份文件结尾含多余内容" }
    val version = root.integer("version")
    val format = root.text("format")
    if (format == FORMAT && version == 5) return requireNotNull(decodeMealMediaBackup(raw))
    require(format == FORMAT && version in 1..4) { "请选择 Android 本机备份" }
    if (version >= 3) {
        val payload = root.text("payload")
        val reminders = if (version == 4) root.text("reminders") else null
        require(digest(if (reminders == null) payload else "$payload\n$reminders") == root.text("checksum")) { "备份校验失败" }
        reminders?.let(ReminderEngine::validateBackup)
        val data = decodeJournalPayload(payload)
        return HealthBackup(data.goals, data.entries, data.life, reminders)
    }
    val fields = root.getJSONObject("goals")
    val goals = DailyGoals(fields.integer("waterMl"), fields.integer("sleepMinutes"), fields.integer("workoutMinutes"))
    goals.validate()
    val entries = if (version == 1) {
        require(!root.has("entries")) { "旧版目标备份不能包含记录列表" }
        null
    } else {
        val ids = mutableSetOf<String>()
        val wakeDays = mutableSetOf<String>()
        val rows = root.getJSONArray("entries")
        List(rows.length()) { index ->
            val row = rows.getJSONObject(index)
            val entry = HealthEntry(row.text("id"), HealthKind.valueOf(row.text("kind")), row.text("day"),
                row.integer("amount"), row.text("label"), row.text("start"), row.text("end"), row.text("zoneId"))
            entry.validate()
            require(ids.add(entry.id)) { "备份含重复记录" }
            require(entry.kind != HealthKind.SLEEP || wakeDays.add(entry.day)) { "同一起床日有多条睡眠记录" }
            entry
        }
    }
    require(root.text("checksum") == checksum(goals, entries?.let(::entryArray))) { "备份校验失败" }
    return HealthBackup(goals, entries)
}
