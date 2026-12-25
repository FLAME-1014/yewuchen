package com.yirenshi.meals

import android.graphics.BitmapFactory
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.security.MessageDigest

internal data class MealMediaAsset(
    val photoId: String,
    val mime: String,
    val byteLength: Long,
    val sha256: String,
    val recordIds: List<String>,
    val bytesBase64: String,
)

private val mealMediaJson = Json { encodeDefaults = true }

private fun List<CookedMeal>.availablePhotoMime(): String? {
    val mime = firstOrNull { !it.photoUnavailable }?.photoMime ?: return null
    return if (any { !it.photoUnavailable && it.photoMime != mime }) null else mime
}

internal fun encodeMealMediaBackup(data: HealthData, reminderRules: String?, store: MealPhotoStore): String {
    data.validateAll()
    reminderRules?.let(ReminderEngine::validateBackup)
    val assets = data.life.meals.filter { it.photoId != null }.groupBy { requireNotNull(it.photoId) }
        .mapNotNull { (photoId, meals) ->
            val mime = meals.availablePhotoMime() ?: return@mapNotNull null
            val stored = store.read(photoId) ?: return@mapNotNull null
            if (stored.mime != mime) return@mapNotNull null
            MealMediaAsset(photoId, stored.mime, stored.bytes.size.toLong(), stored.sha256,
                meals.map { it.id }.distinct().sorted(), mealBase64Encode(stored.bytes))
        }.sortedBy(MealMediaAsset::photoId)
    val payload = encodeJournalPayload(data)
    val checksumText = if (reminderRules == null) payload else payload + "\n" + reminderRules
    val root = buildJsonObject {
        put("format", JsonPrimitive("tanlang-hua-ji-goals-backup"))
        put("version", JsonPrimitive(5))
        put("payload", JsonPrimitive(payload))
        if (reminderRules != null) put("reminders", JsonPrimitive(reminderRules))
        put("checksum", JsonPrimitive(mediaEnvelopeDigest(checksumText)))
        put("media", buildJsonArray { assets.forEach { add(it.toJson()) } })
    }
    val raw = root.toString()
    require(raw.toByteArray(Charsets.UTF_8).size <= MAX_HEALTH_BYTES) { "完整备份超过 16 MiB 上限" }
    return raw
}

private fun MealMediaAsset.toJson(): JsonObject = buildJsonObject {
    put("photoId", JsonPrimitive(photoId))
    put("mime", JsonPrimitive(mime))
    put("byteLength", JsonPrimitive(byteLength))
    put("sha256", JsonPrimitive(sha256))
    put("recordIds", JsonArray(recordIds.map { JsonPrimitive(it) }))
    put("bytes", JsonPrimitive(bytesBase64))
}

internal fun decodeMealMediaBackup(raw: String, decodePhoto: (ByteArray) -> Boolean = ::decodeBackupPhoto): HealthBackup? {
    val root = mealMediaJson.parseToJsonElement(raw).jsonObject
    val version = root["version"]?.jsonPrimitive?.intOrNull ?: return null
    if (version != 5) return null
    require(root["format"]?.jsonPrimitive?.contentOrNull == "tanlang-hua-ji-goals-backup") { "请选择 Android 本机备份" }
    val payload = root["payload"]?.jsonPrimitive?.contentOrNull ?: error("备份缺少生活数据")
    val reminders = root["reminders"]?.jsonPrimitive?.contentOrNull
    reminders?.let(ReminderEngine::validateBackup)
    val checksumText = if (reminders == null) payload else payload + "\n" + reminders
    require(mediaEnvelopeDigest(checksumText) == root["checksum"]?.jsonPrimitive?.contentOrNull) { "备份校验失败" }
    val data = decodeJournalPayload(payload)
    val assets = mutableListOf<MealMediaAsset>()
    val problems = mutableSetOf<String>()
    val media = root["media"] as? JsonArray
    media?.forEach { value ->
        // Unidentifiable rows cannot invalidate other photos. Missing references are checked below.
        val row = value as? JsonObject ?: return@forEach
        val id = (row["photoId"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return@forEach
        val parsed = runCatching {
            MealMediaAsset(
                photoId = id,
                mime = row.getValue("mime").jsonPrimitive.content,
                byteLength = row.getValue("byteLength").jsonPrimitive.content.toLong(),
                sha256 = row.getValue("sha256").jsonPrimitive.content,
                recordIds = row.getValue("recordIds").jsonArray.map { it.jsonPrimitive.content },
                bytesBase64 = row.getValue("bytes").jsonPrimitive.content,
            )
        }.getOrNull()
        if (parsed == null) problems += id else assets += parsed
    }
    return HealthBackup(data.goals, data.entries, data.life, reminders, assets, true, problems,
        mediaMalformed = media == null, decodePhoto = decodePhoto)
}

private fun mediaEnvelopeDigest(text: String): String = mealBase64Encode(
    MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8)),
)

private const val MEAL_BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

private fun mealBase64Encode(bytes: ByteArray): String = buildString((bytes.size + 2) / 3 * 4) {
    var index = 0
    while (index < bytes.size) {
        val remaining = bytes.size - index
        val a = bytes[index].toInt() and 0xff
        val b = if (remaining > 1) bytes[index + 1].toInt() and 0xff else 0
        val c = if (remaining > 2) bytes[index + 2].toInt() and 0xff else 0
        append(MEAL_BASE64[a ushr 2])
        append(MEAL_BASE64[((a and 3) shl 4) or (b ushr 4)])
        append(if (remaining > 1) MEAL_BASE64[((b and 15) shl 2) or (c ushr 6)] else '=')
        append(if (remaining > 2) MEAL_BASE64[c and 63] else '=')
        index += 3
    }
}

private fun mealBase64Decode(text: String): ByteArray? {
    if (text.length % 4 != 0 || text.any { it != '=' && MEAL_BASE64.indexOf(it) < 0 }) return null
    val padding = text.takeLastWhile { it == '=' }.length
    if (padding > 2 || text.dropLast(padding).contains('=')) return null
    val output = ByteArray(text.length / 4 * 3 - padding)
    var outputIndex = 0
    var index = 0
    while (index < text.length) {
        val chars = text.substring(index, index + 4)
        val values = IntArray(4) { position -> if (chars[position] == '=') 0 else MEAL_BASE64.indexOf(chars[position]) }
        val bits = (values[0] shl 18) or (values[1] shl 12) or (values[2] shl 6) or values[3]
        if (outputIndex < output.size) output[outputIndex++] = (bits ushr 16).toByte()
        if (outputIndex < output.size) output[outputIndex++] = (bits ushr 8).toByte()
        if (outputIndex < output.size) output[outputIndex++] = bits.toByte()
        index += 4
    }
    return output
}

internal fun decodeBackupPhoto(bytes: ByteArray): Boolean {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return false
    val longest = maxOf(bounds.outWidth, bounds.outHeight)
    val options = BitmapFactory.Options().apply {
        inSampleSize = 1
        while (longest > 512L * inSampleSize) inSampleSize *= 2
    }
    val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return false
    return try {
        bitmap.width > 0 && bitmap.height > 0
    } finally {
        bitmap.recycle()
    }
}

private fun hasImageEnd(bytes: ByteArray, mime: String): Boolean = when (mime) {
    "image/jpeg" -> {
        val end = (bytes.lastIndex downTo 1).firstOrNull { bytes[it] == 0xd9.toByte() && bytes[it - 1] == 0xff.toByte() }
        end != null && (end + 1..bytes.lastIndex).none { bytes[it] == 0xda.toByte() && bytes[it - 1] == 0xff.toByte() }
    }
    "image/png" -> bytes.size >= 20 && bytes.copyOfRange(bytes.size - 12, bytes.size).contentEquals(
        byteArrayOf(0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae.toByte(), 0x42, 0x60, 0x82.toByte()))
    "image/webp" -> {
        val size = (4..7).fold(0L) { acc, index -> acc or ((bytes[index].toLong() and 255) shl (8 * (index - 4))) }
        size >= 12 && size + 8 <= bytes.size
    }
    else -> false
}

internal fun unavailableBackupPhotoIds(backup: HealthBackup): Set<String> = backup.unavailablePhotoIds

internal fun validateBackupPhotoIds(backup: HealthBackup, decodePhoto: (ByteArray) -> Boolean): Set<String> {
    val refs = backup.life?.meals.orEmpty().filter { it.photoId != null }.groupBy { requireNotNull(it.photoId) }
    if (refs.isEmpty()) return emptySet()
    if (!backup.mediaIncluded || backup.mediaMalformed) return refs.keys
    val unavailable = (refs.keys intersect backup.mediaProblems).toMutableSet()
    backup.mediaManifest.groupBy(MealMediaAsset::photoId).forEach { (photoId, rows) ->
        if (photoId !in refs || photoId in unavailable) return@forEach
        if (rows.size != 1) {
            unavailable += photoId
            return@forEach
        }
        val asset = rows.single()
        val meals = refs.getValue(photoId)
        val bytes = mealBase64Decode(asset.bytesBase64)
        val expectedIds = meals.map(CookedMeal::id).toSet()
        val readable = bytes != null && asset.byteLength == bytes.size.toLong() &&
            asset.recordIds.size == asset.recordIds.distinct().size && asset.recordIds.toSet() == expectedIds &&
            asset.mime in setOf("image/jpeg", "image/png", "image/webp") && meals.availablePhotoMime() == asset.mime &&
            detectedMealPhotoMime(bytes) == asset.mime && mealPhotoSha256(bytes) == asset.sha256 &&
            hasImageEnd(bytes, asset.mime) && try {
                decodePhoto(bytes)
            } catch (_: RuntimeException) {
                false
            } catch (_: OutOfMemoryError) {
                false
            }
        if (!readable) unavailable += photoId
    }
    unavailable += refs.keys - backup.mediaManifest.map(MealMediaAsset::photoId).toSet()
    return unavailable
}

internal fun unavailableBackupPhotoCount(backup: HealthBackup): Int {
    val meals = backup.life?.meals ?: return 0
    val unavailable = unavailableBackupPhotoIds(backup)
    return meals.count { it.photoId != null && (it.photoUnavailable || it.photoId in unavailable) }
}

internal fun restoreMealMedia(
    backup: HealthBackup,
    target: HealthData,
    store: MealPhotoStore,
    writeJournal: (HealthData) -> Unit,
): HealthData {
    val backedLife = backup.life ?: target.life
    val groups = backedLife.meals.filter { it.photoId != null }.groupBy { requireNotNull(it.photoId) }
    if (backup.life == null) {
        writeJournal(target)
        return target
    }
    val unavailable = groups.keys.toMutableSet()
    val usable = mutableListOf<MealPhotoDraft>()
    if (backup.mediaIncluded && !backup.mediaMalformed) {
        val unavailableByValidation = unavailableBackupPhotoIds(backup)
        backup.mediaManifest.groupBy(MealMediaAsset::photoId).forEach { (photoId, rows) ->
            if (rows.size != 1 || photoId in unavailableByValidation) return@forEach
            val asset = rows.single()
            val refs = groups[photoId] ?: return@forEach
            val decoded = mealBase64Decode(asset.bytesBase64) ?: return@forEach
            val expectedIds = refs.map(CookedMeal::id).toSet()
            val valid = asset.byteLength == decoded.size.toLong() && asset.recordIds.size == asset.recordIds.distinct().size &&
                asset.recordIds.toSet() == expectedIds && asset.mime in setOf("image/jpeg", "image/png", "image/webp") &&
                refs.availablePhotoMime() == asset.mime && detectedMealPhotoMime(decoded) == asset.mime &&
                mealPhotoSha256(decoded) == asset.sha256
            if (valid) {
                usable += MealPhotoDraft(photoId, asset.mime, decoded, asset.sha256)
                unavailable.remove(photoId)
            }
        }
    }
    val restoredLife = backedLife.copy(meals = backedLife.meals.map { meal ->
        val id = meal.photoId ?: return@map meal.copy(photoUnavailable = false)
        meal.copy(photoUnavailable = meal.photoUnavailable || id in unavailable)
    })
    val restored = target.copy(life = restoredLife).also(HealthData::validateAll)
    store.restore(usable) { writeJournal(restored) }
    store.removeUnreferenced(restoredLife.meals.mapNotNull(CookedMeal::photoId).toSet())
    return restored
}
