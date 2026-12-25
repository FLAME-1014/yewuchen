package com.yirenshi.meals

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest
import java.util.Base64

private val readImage = Class.forName("javax.imageio.ImageIO").getMethod("read", java.io.InputStream::class.java)

private fun decodeOnJvm(bytes: ByteArray): Boolean = try {
    readImage.invoke(null, bytes.inputStream()) != null
} catch (error: java.lang.reflect.InvocationTargetException) {
    if (error.cause !is java.io.IOException) throw error
    false
}

private fun expectedJsonOnlyEnvelope(payload: String, version: Int, reminders: String? = null): JsonObject {
    val checksumText = if (reminders == null) payload else payload + "\n" + reminders
    val checksum = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256")
        .digest(checksumText.toByteArray(Charsets.UTF_8)))
    return buildJsonObject {
        put("format", JsonPrimitive("tanlang-hua-ji-goals-backup"))
        put("version", JsonPrimitive(version))
        put("payload", JsonPrimitive(payload))
        if (reminders != null) put("reminders", JsonPrimitive(reminders))
        put("checksum", JsonPrimitive(checksum))
    }
}

private fun isJsonOnlyEnvelope(root: JsonObject, expectedVersion: Int) =
    root["version"]?.jsonPrimitive?.contentOrNull == expectedVersion.toString() &&
        root["media"] == null && root["bytes"] == null

private fun productionJsonOnlyPathIsUnchanged(): Boolean {
    val viewModel = File("android/app/src/main/java/com/yirenshi/meals/MealsViewModel.kt").readText()
    val storage = File("android/app/src/main/java/com/yirenshi/meals/HealthStorage.kt").readText()
    return "encodeBackup(snapshot(), ReminderEngine.exportRules(getApplication()))" in viewModel &&
        "envelope.put(\"version\", 3)" in storage && "envelope.put(\"version\", 4)" in storage &&
        "version in 1..4" in storage && "encodeJsonOnlyBackup" !in viewModel
}

internal fun verifyIsolatedMediaDecoding(root: File, jpeg: ByteArray, png: ByteArray, verify: (Boolean, String) -> Unit) {
    val day = "2024-05-10"
    val a = CookedMeal("a", day, listOf("早餐"), photoId = "good", photoMime = "image/jpeg")
    val b = CookedMeal("b", day, listOf("午餐"), photoId = "7", photoMime = "image/png")
    val life = LifeData(meals = listOf(a, b), states = listOf(LifeState(day, 4, 5, "保留")))
    val data = HealthData(DailyGoals(), emptyList(), life)
    val source = MealPhotoStore(File(root, "decode-source"))
    source.write("good", "image/jpeg", jpeg, mealPhotoSha256(jpeg))
    source.write("7", "image/png", png, mealPhotoSha256(png))
    val envelope = journalJson.parseToJsonElement(encodeMealMediaBackup(data, null, source)).jsonObject
    val rows = envelope.getValue("media").jsonArray.map { it.jsonObject }
    val good = rows.single { it["photoId"] == JsonPrimitive("good") }
    val target = rows.single { it["photoId"] == JsonPrimitive("7") }
    fun scenario(name: String, missing: Boolean, vararg items: JsonElement) {
        val raw = JsonObject(envelope + ("media" to JsonArray(items.toList()))).toString()
        val backup = checkNotNull(decodeMealMediaBackup(raw, ::decodeOnJvm))
        val store = MealPhotoStore(File(root, "decode-$name"))
        val restored = restoreMealMedia(backup, HealthData(backup.goals, backup.entries.orEmpty()), store) { }
        val expected = life.copy(meals = listOf(a, b.copy(photoUnavailable = missing)))
        val actual = store.read("7")
        verify(unavailableBackupPhotoIds(backup) == (if (missing) setOf("7") else emptySet()) &&
            restored.life == expected && store.read("good")?.bytes?.contentEquals(jpeg) == true &&
            (if (missing) actual == null else actual?.bytes?.contentEquals(png) == true),
            "$name: isolate malformed v5 media in preview and restore, preserving unaffected bytes and DailyState")
    }
    scenario("null-row", true, JsonNull, good)
    scenario("missing-id", true, good, JsonObject(target - "photoId"))
    scenario("object-id", true, good, JsonObject(target + ("photoId" to JsonObject(emptyMap()))))
    scenario("array-id", true, good, JsonObject(target + ("photoId" to JsonArray(emptyList()))))
    scenario("numeric-id", true, good, JsonObject(target + ("photoId" to JsonPrimitive(7))))
    scenario("unrelated", false, good, JsonNull, target)
    scenario("missing", true, good)
    scenario("corrupt", true, good, JsonObject(target + ("bytes" to JsonPrimitive("!"))))
    scenario("duplicate", true, target, good, JsonObject(target - "mime"))
    val invalid = JsonObject(envelope + ("checksum" to JsonPrimitive("invalid")))
    verify(runCatching { decodeMealMediaBackup(invalid.toString()) }.isFailure, "Reject a corrupt journal checksum")
}

internal fun verifyMediaReexport(root: File, jpeg: ByteArray, png: ByteArray, verify: (Boolean, String) -> Unit) {
    val day = "2024-05-10"
    val good = CookedMeal("a", day, listOf("早餐"), photoId = "good", photoMime = "image/jpeg")
    val b = CookedMeal("b", day, listOf("午餐"), photoId = "shared", photoMime = "image/png")
    val c = b.copy(id = "c", dishes = listOf("晚餐"))
    val data = HealthData(DailyGoals(), emptyList(), LifeData(meals = listOf(good, b, c),
        states = listOf(LifeState(day, 4, 5, "保留"))))
    val dir = File(root, "reexport")
    val store = MealPhotoStore(dir)
    store.write("good", "image/jpeg", jpeg, mealPhotoSha256(jpeg))
    store.write("shared", "image/png", png, mealPhotoSha256(png))
    fun export(value: HealthData) = checkNotNull(decodeMealMediaBackup(encodeMealMediaBackup(value, null, MealPhotoStore(dir)), ::decodeOnJvm))
    val original = export(data)
    val adjacent = original.mediaManifest.single { it.photoId == "good" }
    val wrong = adjacent.copy(photoId = "shared", mime = "image/png", recordIds = listOf("b", "c"))
    val journal = File(root, "reexport.json")
    restoreMealMedia(original.copy(mediaManifest = listOf(adjacent, wrong)), data, store) {
        journal.writeText(encodeJournalPayload(it))
    }
    val reopened = decodeJournalPayload(journal.readText())
    val expected = data.copy(life = data.life.copy(meals = listOf(good, b.copy(photoUnavailable = true), c.copy(photoUnavailable = true))))
    val exported = export(reopened)
    verify(reopened == expected && exported.life == expected.life && exported.mediaManifest == listOf(adjacent) &&
        MealPhotoStore(dir).read("shared")?.bytes.contentEquals(png), "Never export or delete a stale same-ID photo")
    val second = MealPhotoStore(File(root, "reexport-fresh"))
    verify(restoreMealMedia(exported, data, second) { } == expected && second.read("shared") == null &&
        second.read("good")?.bytes.contentEquals(jpeg) && unavailableBackupPhotoCount(exported) == 2,
        "Reopening a new export keeps both unavailable references, adjacent photo and DailyState")
    val legacy = original.copy(life = expected.life)
    verify(restoreMealMedia(legacy, data, second) { } == expected && second.read("shared") == null,
        "An older export carrying stale bytes cannot revive unavailable meals")

    for (off in listOf(b.copy(photoUnavailable = true), c.copy(photoUnavailable = true),
        b.copy(photoUnavailable = true, photoMime = "image/webp"))) {
        val mixed = data.copy(life = data.life.copy(meals = data.life.meals.map { if (it.id == off.id) off else it }))
        val shared = export(mixed)
        val other = MealPhotoStore(File(root, "mixed-" + off.id + "-" + off.photoMime?.substringAfter('/')))
        verify(shared.mediaManifest == original.mediaManifest && unavailableBackupPhotoCount(shared) == 1 &&
            restoreMealMedia(shared, data, other) { } == mixed && other.read("shared")?.bytes.contentEquals(png),
            "Keep one file, exact recordIds and per-meal status when only one shared reference is unavailable")
    }
}

fun main() {
    var checks = 0
    fun verify(value: Boolean, message: String = "assertion failed") { check(value) { message }; checks++ }
    val jpeg = File("android/app/src/main/res/drawable/dish_tomato_egg.jpg").readBytes()
    val png = File("android/app/src/main/res/drawable-nodpi/welcome_app_icon.png").readBytes()
    val root = Files.createTempDirectory("meal-media-backup-check-").toFile()
    try {
        verifyIsolatedMediaDecoding(root, jpeg, png, ::verify)
        verifyMediaReexport(root, jpeg, png, ::verify)
        val sourceDirectory = File(root, "source")
        val sourceStore = MealPhotoStore(sourceDirectory)
        val firstPhoto = sourceStore.write(sourceStore.draft(jpeg, "image/jpeg"))
        val secondPhoto = sourceStore.write(sourceStore.draft(png, "image/png"))
        val day = HealthDates.today()
        val first = CookedMeal("meal-1", day, listOf("番茄炒蛋"), photoId = firstPhoto.photoId, photoMime = firstPhoto.mime)
        val second = CookedMeal("meal-2", day, listOf("第二餐"), photoId = firstPhoto.photoId, photoMime = firstPhoto.mime)
        val third = CookedMeal("meal-3", day, listOf("午餐"), selfCooked = false, manualMealName = "午餐", slot = "lunch",
            photoId = secondPhoto.photoId, photoMime = secondPhoto.mime)
        val state = LifeState(day, 5, 4, "餐次照片备份")
        val data = HealthData(DailyGoals(), emptyList(), LifeData(meals = listOf(first, second, third), states = listOf(state)))
        val raw = encodeMealMediaBackup(data, null, sourceStore)
        val rootJson = kotlinx.serialization.json.Json.parseToJsonElement(raw).jsonObject
        verify(rootJson["version"]?.jsonPrimitive?.contentOrNull == "5", "Full media backup uses version 5")
        val backup = requireNotNull(decodeMealMediaBackup(raw, ::decodeOnJvm))
        verify(backup.mediaIncluded && backup.mediaManifest.size == 2, "Each photoId is stored once in the manifest")
        val sharedAsset = backup.mediaManifest.single { it.photoId == firstPhoto.photoId }
        val expectedSharedIds = data.life.meals.filter { it.photoId == firstPhoto.photoId }.map { it.id }.toSet()
        verify(sharedAsset.recordIds.toSet() == expectedSharedIds && sharedAsset.recordIds.size == expectedSharedIds.size,
            "Manifest recordIds exactly equal every record referencing the shared photoId")
        verify(sharedAsset.byteLength == jpeg.size.toLong() && sharedAsset.sha256 == mealPhotoSha256(jpeg),
            "Manifest byteLength equals real bytes and SHA-256 can be recomputed")
        verify(sourceDirectory.listFiles()?.count { it.name.endsWith(".photo") } == 2,
            "A shared photoId is stored once even when multiple meals reference it")
        verify(backup.mediaManifest.all { unavailableBackupPhotoIds(backup).none { unavailable -> unavailable == it.photoId } },
            "Every exported image passes the byte count, MIME, SHA-256 and recordIds checks")

        val restoreStore = MealPhotoStore(File(root, "restore"))
        val restored = restoreMealMedia(backup, HealthData(DailyGoals(), emptyList(), LifeData()), restoreStore) { }
        verify(restored.life.meals == data.life.meals && restored.life.states == data.life.states,
            "A v5 restore keeps every meal and the complete DailyState")
        verify(restoreStore.read(firstPhoto.photoId)?.bytes?.contentEquals(jpeg) == true &&
            restoreStore.read(firstPhoto.photoId)?.sha256 == firstPhoto.sha256, "JPEG bytes and SHA-256 survive a v5 round trip")
        verify(restoreStore.read(secondPhoto.photoId)?.bytes?.contentEquals(png) == true &&
            restoreStore.read(secondPhoto.photoId)?.mime == "image/png", "PNG bytes and MIME survive a v5 round trip")

        val retrySource = data.copy(life = data.life.copy(meals = data.life.meals.map { it.copy(photoUnavailable = true) }))
        val retryStore = MealPhotoStore(File(root, "retry"))
        retryStore.write(firstPhoto.photoId, "image/png", png, mealPhotoSha256(png))
        val retried = restoreMealMedia(backup, retrySource, retryStore) { }
        verify(retried.life.meals.none(CookedMeal::photoUnavailable), "A successful media retry clears photoUnavailable for each valid attachment")
        verify(retried == data && retryStore.read(firstPhoto.photoId)?.bytes.contentEquals(jpeg),
            "Retry with a valid backup replaces stale bytes for all sharing meals")

        val badHash = backup.copy(mediaManifest = backup.mediaManifest.map {
            if (it.photoId == firstPhoto.photoId) it.copy(sha256 = "0".repeat(64)) else it
        })
        val badHashRestored = restoreMealMedia(badHash, HealthData(DailyGoals(), emptyList(), LifeData()), MealPhotoStore(File(root, "bad-hash"))) { }
        verify(badHashRestored.life.meals.map { it.photoUnavailable } == listOf(true, true, false),
            "A SHA-256 mismatch degrades only the affected shared photo references")
        verify(badHashRestored.life.states == data.life.states && badHashRestored.life.meals.size == data.life.meals.size,
            "A SHA-256 mismatch does not drop meals or DailyState")

        val badRecords = backup.copy(mediaManifest = backup.mediaManifest.map {
            if (it.photoId == firstPhoto.photoId) it.copy(recordIds = listOf("meal-1")) else it
        })
        verify(unavailableBackupPhotoIds(badRecords) == setOf(firstPhoto.photoId), "Manifest recordIds must exactly match references")
        val damagedBytes = backup.copy(mediaManifest = backup.mediaManifest.map {
            if (it.photoId == secondPhoto.photoId) it.copy(bytesBase64 = "not base64") else it
        })
        verify(unavailableBackupPhotoIds(damagedBytes) == setOf(secondPhoto.photoId), "Malformed image bytes are marked unavailable")
        val missingMedia = backup.copy(mediaManifest = emptyList())
        verify(unavailableBackupPhotoIds(missingMedia) == setOf(firstPhoto.photoId, secondPhoto.photoId), "A missing manifest marks only photo references unavailable")
        val missingRestored = restoreMealMedia(missingMedia, HealthData(DailyGoals(), emptyList(), LifeData()), MealPhotoStore(File(root, "missing"))) { }
        verify(missingRestored.life.meals.size == 3 && missingRestored.life.states == data.life.states &&
            missingRestored.life.meals.all(CookedMeal::photoUnavailable), "Missing media preserves all meal and state records")

        val jsonOnlyPayload = encodeJournalPayload(data)
        verify(productionJsonOnlyPathIsUnchanged(), "Production JSON-only export still uses the original encodeBackup v3/v4 path")
        val jsonOnlyV3Root = expectedJsonOnlyEnvelope(jsonOnlyPayload, 3)
        verify(isJsonOnlyEnvelope(jsonOnlyV3Root, 3), "The existing JSON-only v3 shape has no media or bytes fields")
        verify(!jsonOnlyPayload.contains(firstPhoto.sha256) && !jsonOnlyPayload.contains(secondPhoto.sha256) &&
            !jsonOnlyPayload.contains(String(firstPhoto.bytes.copyOfRange(0, 80), Charsets.ISO_8859_1)),
            "The real encoded journal payload contains photo references but no image bytes")
        val jsonOnlyV4Root = expectedJsonOnlyEnvelope(jsonOnlyPayload, 4, """{"version":1,"rules":[]}""")
        verify(isJsonOnlyEnvelope(jsonOnlyV4Root, 4) && jsonOnlyV4Root["reminders"] != null,
            "The existing JSON-only v4 shape with reminders has no media fields")
        val jsonOnlyBackup = HealthBackup(data.goals, data.entries, data.life, mediaIncluded = false)
        verify(unavailableBackupPhotoIds(jsonOnlyBackup) == setOf(firstPhoto.photoId, secondPhoto.photoId),
            "JSON-only restore preview clearly identifies photos as unavailable")

        val oldNoMedia = HealthBackup(data.goals, data.entries, data.life, mediaIncluded = false)
        val fallback = restoreMealMedia(oldNoMedia, HealthData(DailyGoals(), emptyList(), LifeData()), MealPhotoStore(File(root, "old-format"))) { }
        verify(fallback.life.meals.size == data.life.meals.size && fallback.life.states == data.life.states &&
            fallback.life.meals.all(CookedMeal::photoUnavailable), "A legacy JSON-only backup keeps meals and DailyState while marking missing photos")
        verifyMediaRestoreRollback(root, jpeg, png, ::verify)
        verifyBackupPixels(root, jpeg, png, ::verify)
        println("$checks v5 media manifest, real JPEG/PNG round trip, per-record integrity, degradation and JSON-only assertions passed")
    } finally {
        root.deleteRecursively()
    }
}

// The JVM runner also exercises rollback without requiring Android filesystem APIs.
internal fun verifyMediaRestoreRollback(root: File, jpeg: ByteArray, png: ByteArray, verify: (Boolean, String) -> Unit) {
    val day = "2024-05-10"
    val meals = listOf(CookedMeal("a", day, listOf("早餐"), photoId = "aa", photoMime = "image/jpeg"),
        CookedMeal("b", day, listOf("午餐"), photoId = "bb", photoMime = "image/png"))
    val local = HealthData(DailyGoals(), emptyList(), LifeData(meals = meals, states = listOf(LifeState(day, 2, 3, "本机"))))
    val incoming = local.copy(life = local.life.copy(meals = listOf(meals[0].copy(photoMime = "image/png"),
        meals[1].copy(photoMime = "image/jpeg")), states = listOf(LifeState(day, 4, 5, "备份"))))
    val source = MealPhotoStore(File(root, "rollback-source"))
    source.write("aa", "image/png", png, mealPhotoSha256(png))
    source.write("bb", "image/jpeg", jpeg, mealPhotoSha256(jpeg))
    val backup = checkNotNull(decodeMealMediaBackup(encodeMealMediaBackup(incoming, null, source), ::decodeOnJvm))
    for (scenario in listOf("unreadable", "untouched", "second", "journal", "old-fallback")) {
        val dir = File(root, "rollback-$scenario").apply { check(mkdir()) }
        val journal = File(dir, "journal.json").apply { writeText(encodeJournalPayload(local)) }
        val originalA = if (scenario == "unreadable") byteArrayOf(1, 2, 3) else jpeg
        val originalB = if (scenario == "untouched") byteArrayOf(4, 5, 6) else png
        File(dir, "aa.photo").writeBytes(originalA)
        File(dir, "bb.photo").writeBytes(originalB)
        var commit = false
        var failedSecond = false
        val store = MealPhotoStore(dir) { from, to ->
            when {
                scenario == "untouched" && from.name == "aa.photo" -> false
                scenario == "second" && from.extension == "tmp" && to.name == "bb.photo" -> {
                    failedSecond = true
                    false
                }
                (failedSecond || (scenario == "journal" && commit)) && from.extension != "old" -> false
                scenario == "old-fallback" && commit && from.extension == "old" -> false
                else -> from.renameTo(to)
            }
        }
        val failure = runCatching {
            restoreMealMedia(backup, incoming, store) {
                commit = true
                if (scenario == "second" || scenario == "untouched") journal.writeText(encodeJournalPayload(it))
                else throw java.io.IOException("journal commit rejected")
            }
        }.exceptionOrNull()
        verify(when (scenario) {
            "second" -> failedSecond && failure != null && !commit
            "untouched" -> failure != null && !commit
            else -> failure is java.io.IOException
        },
            "$scenario: restoration must fail at the intended stage")
        verify(decodeJournalPayload(journal.readText()) == local, "$scenario: keep local meal references and DailyState")
        val reopened = MealPhotoStore(dir)
        for ((id, original) in listOf("aa" to originalA, "bb" to originalB)) {
            val bytes = if (detectedMealPhotoMime(original) == null) File(dir, "$id.photo").takeIf { it.isFile }?.readBytes()
                else reopened.read(id)?.bytes
            verify(bytes.contentEquals(original), "$scenario: keep original bytes for $id after reopening")
        }
    }
    val stuck = File(root, "rollback-stuck").apply { check(mkdir()) }
    File(stuck, "aa.photo").writeBytes(png)
    File(stuck, "aa.photo.rollback").writeBytes(jpeg)
    val recovered = MealPhotoStore(stuck)
    recovered.removeUnreferenced(setOf("aa"))
    verify(recovered.read("aa")?.bytes.contentEquals(jpeg), "A stuck replacement cannot mask a referenced original after restart")
    recovered.write("aa", "image/png", png, mealPhotoSha256(png))
    verify(MealPhotoStore(stuck).read("aa")?.bytes.contentEquals(png), "A subsequent write resolves a pending rollback")
}

private fun verifyBackupPixels(root: File, jpeg: ByteArray, png: ByteArray, verify: (Boolean, String) -> Unit) {
    val day = "2024-05-10"
    val shared = CookedMeal("a", day, listOf("早餐"), photoId = "shared", photoMime = "image/png")
    val neighbor = CookedMeal("b", day, listOf("午餐"), photoId = "other", photoMime = "image/jpeg")
    val life = LifeData(meals = listOf(shared, shared.copy(id = "c"), neighbor), states = listOf(LifeState(day, 3, 4, "保留")))
    val data = HealthData(DailyGoals(), emptyList(), life)
    val source = MealPhotoStore(File(root, "pixels-source"))
    source.write("shared", "image/png", png, mealPhotoSha256(png))
    source.write("other", "image/jpeg", jpeg, mealPhotoSha256(jpeg))
    val envelope = journalJson.parseToJsonElement(encodeMealMediaBackup(data, null, source)).jsonObject
    fun checkImport(name: String, bytes: ByteArray, missing: Boolean, pixelCalls: Int) {
        val rows = envelope.getValue("media").jsonArray.map { row ->
            if (row.jsonObject["photoId"] != JsonPrimitive("shared")) row else JsonObject(row.jsonObject + mapOf(
                "bytes" to JsonPrimitive(Base64.getEncoder().encodeToString(bytes)),
                "byteLength" to JsonPrimitive(bytes.size), "sha256" to JsonPrimitive(mealPhotoSha256(bytes))))
        }
        var calls = 0
        val backup = checkNotNull(decodeMealMediaBackup(JsonObject(envelope + ("media" to JsonArray(rows))).toString()) {
            calls++
            decodeOnJvm(it)
        })
        val dir = File(root, "pixels-$name")
        val store = MealPhotoStore(dir)
        store.write("shared", "image/jpeg", jpeg, mealPhotoSha256(jpeg))
        val expected = if (missing) setOf("shared") else emptySet()
        verify(calls == pixelCalls && unavailableBackupPhotoIds(backup) == expected &&
            unavailableBackupPhotoCount(backup) == (if (missing) 2 else 0) &&
            "含照片 " + (if (missing) 1 else 3) + " 张" in backup.summary, "$name: check each distinct photo once before preview")
        val restored = restoreMealMedia(backup, data, store) { }
        val meals = life.meals.map { it.copy(photoUnavailable = it.photoId in expected) }
        verify(calls == pixelCalls && restored == data.copy(life = life.copy(meals = meals)) &&
            File(dir, "shared.photo").readBytes().contentEquals(if (missing) jpeg else png) &&
            File(dir, "other.photo").readBytes().contentEquals(jpeg), "$name: preserve state and neighbor; only replace with readable pixels")
        if (missing) {
            val reexport = checkNotNull(decodeMealMediaBackup(encodeMealMediaBackup(restored, null, store), ::decodeOnJvm))
            verify(reexport.mediaManifest.map { it.photoId } == listOf("other") && reexport.life == restored.life &&
                unavailableBackupPhotoCount(reexport) == 2, "$name: preserved local bytes never travel with unavailable meals")
            val retry = checkNotNull(decodeMealMediaBackup(envelope.toString(), ::decodeOnJvm))
            verify(restoreMealMedia(retry, restored, store) { } == data && store.read("shared")?.bytes.contentEquals(png),
                "$name: original backup repairs all unavailable references and replaces preserved bytes")
        }
    }
    checkImport("signature", png.copyOf(8), true, 1)
    checkImport("no-pixels", png.copyOf(33) + png.takeLast(12).toByteArray(), true, 2)
    checkImport("replace", png, false, 2)
}
