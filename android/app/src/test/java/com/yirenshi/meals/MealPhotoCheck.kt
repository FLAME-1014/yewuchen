package com.yirenshi.meals

import java.io.File
import java.nio.file.Files
import java.util.Base64

fun main() {
    var checks = 0
    fun verify(value: Boolean, message: String = "assertion failed") { check(value) { message }; checks++ }
    val jpegFile = File("android/app/src/main/res/drawable/dish_tomato_egg.jpg")
    val pngFile = File("android/app/src/main/res/drawable-nodpi/welcome_app_icon.png")
    check(jpegFile.isFile && pngFile.isFile) { "Run this check from the repository root to use the real image fixtures" }
    val jpeg = jpegFile.readBytes()
    val png = pngFile.readBytes()
    val webp = Base64.getDecoder().decode("UklGRkAAAABXRUJQVlA4IDQAAABwAQCdASoFAAUAAUAmJagCdAIHgAD+W9I1//i4+/rj7+Vql99v6uf5NYz91/yb/QN+NIAA")
    verify(detectedMealPhotoMime(jpeg) == "image/jpeg", "The JPEG fixture must contain real JPEG bytes")
    verify(detectedMealPhotoMime(png) == "image/png", "The PNG fixture must contain real PNG bytes")
    verify(detectedMealPhotoMime(webp) == "image/webp", "WebP content is recognized and allowed")
    val gif = byteArrayOf(0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00)
    verify(detectedMealPhotoMime(gif) == null, "Other image MIME types are rejected")

    val root = Files.createTempDirectory("meal-photo-check-").toFile()
    try {
        val store = MealPhotoStore(File(root, "private"))
        val oldDraft = store.draft(jpeg, "image/jpeg")
        val old = store.write(oldDraft)
        verify(old.bytes.contentEquals(jpeg) && old.sha256 == mealPhotoSha256(jpeg))
        val webpPhoto = store.write(store.draft(webp, "image/webp"))
        verify(webpPhoto.mime == "image/webp" && store.read(webpPhoto.photoId)?.bytes?.contentEquals(webp) == true,
            "WebP photos can be staged, stored and read")
        store.remove(webpPhoto.photoId)
        val read = requireNotNull(store.read(old.photoId))
        verify(read.bytes.contentEquals(jpeg) && read.sha256 == old.sha256 && read.mime == "image/jpeg")
        verify(runCatching { store.draft(png, "image/jpeg") }.isFailure, "MIME claims that disagree with the image are rejected")
        verify(runCatching { store.draft(gif, "image/gif") }.isFailure, "GIF and other unsupported MIME types are rejected")
        verify(runCatching { store.draft(byteArrayOf(1, 2, 3), "image/jpeg") }.isFailure, "Read failures cannot replace the previous selection")
        verify(store.read(old.photoId)?.bytes?.contentEquals(jpeg) == true, "Cancel and failed reads leave the old photo intact")
        val noSelection = MealPhotoFormSelection()
        verify(noSelection.cancelled() == noSelection, "Picker cancellation leaves selection state untouched")
        val pendingReplacement = noSelection.selected(replacementDraft(store, png))
        val denied = pendingReplacement.failed("相册权限被拒绝")
        val readFailed = pendingReplacement.failed("读取照片失败")
        verify(denied.draft == pendingReplacement.draft && !denied.remove && readFailed.draft == pendingReplacement.draft,
            "Permission denial and read failures preserve the current form selection")
        verify(store.read(old.photoId)?.bytes?.contentEquals(jpeg) == true, "Picker failures do not change the previously stored photo")

        val blockedPath = File(root, "blocked")
        blockedPath.writeText("not a directory")
        val replacement = store.draft(png, "image/png")
        verify(runCatching { MealPhotoStore(blockedPath).write(replacement) }.isFailure, "A private-directory write failure is surfaced")
        verify(store.read(old.photoId)?.sha256 == old.sha256, "A write failure preserves the prior stored photo")

        val failureOld = store.write(store.draft(jpeg, "image/jpeg"))
        val failedReplacement = MealPhotoDraft(failureOld.photoId, "image/png", png, mealPhotoSha256(png))
        val failureDirectory = File(root, "rename-failure")
        val normalFailureStore = MealPhotoStore(failureDirectory)
        normalFailureStore.write("rename-failure-photo", failureOld.mime, failureOld.bytes, failureOld.sha256)
        var renameCalls = 0
        val failedRenameStore = MealPhotoStore(failureDirectory) { source, target ->
            renameCalls++
            if (renameCalls >= 2) false else source.renameTo(target)
        }
        val failureDraft = failedReplacement.copy(photoId = "rename-failure-photo")
        verify(runCatching { failedRenameStore.write(failureDraft) }.isFailure, "A failed replacement rename is reported")
        val preservedOld = File(failureDirectory, "rename-failure-photo.photo.old")
        val missingTarget = File(failureDirectory, "rename-failure-photo.photo")
        verify(preservedOld.isFile && !missingTarget.exists(), "Failed restoration keeps the only old photo backup")
        verify(preservedOld.readBytes().contentEquals(failureOld.bytes), "The preserved .old file contains the full prior photo bytes")
        verify(failedRenameStore.read("rename-failure-photo")?.bytes?.contentEquals(failureOld.bytes) == true,
            "A meal still reads its prior photo while rollback data remains in .old")
        failedRenameStore.removeUnreferenced(emptySet())
        verify(preservedOld.isFile, "Cleanup never deletes an .old backup while its .photo target is absent")
        val recovered = normalFailureStore.write(failureDraft)
        verify(recovered.bytes.contentEquals(png) && !preservedOld.exists(), "A later write restores the old file before replacing it")

        val next = store.write(replacement)
        verify(next.photoId != old.photoId && next.mime == "image/png")
        verify(store.read(next.photoId)?.bytes?.contentEquals(png) == true, "Replacing a photo persists the selected PNG bytes")
        store.removeUnreferenced(setOf(old.photoId, next.photoId))
        verify(store.read(old.photoId) != null, "A photo remains available while the undo token still references it")
        store.removeUnreferenced(setOf(next.photoId))
        verify(store.read(old.photoId) == null && store.read(next.photoId) != null, "Expired unreferenced photo files are cleaned")
        store.remove(next.photoId)
        verify(store.read(next.photoId) == null, "Removing a photo deletes its private file")

        val day = HealthDates.today()
        val transactionPhoto = store.write(store.draft(jpeg, "image/jpeg"))
        val meal = CookedMeal("quick:$day:lunch", day, listOf("午餐"), selfCooked = false,
            manualMealName = "午餐", slot = "lunch", photoId = transactionPhoto.photoId, photoMime = transactionPhoto.mime)
        val state = LifeState(day, 4, 3, "有照片")
        val life = LifeData(meals = listOf(meal), states = listOf(state))
        val snapshot = quickMealSnapshot(life, day)
        verify(runCatching { saveQuickMeal(life, snapshot, "lunch", " ", null, null, "") }.isFailure)
        verify(life.meals.single() == meal && life.states.single() == state, "A rejected no-photo save leaves the meal and DailyState unchanged")
        val savedWithoutChangingPhoto = saveQuickMeal(life, snapshot, "lunch", "午餐已补记", null, null, "")
        verify(savedWithoutChangingPhoto.meals.single().photoId == transactionPhoto.photoId && savedWithoutChangingPhoto.states.single() == state,
            "A no-photo transaction remains available and preserves the prior photo and DailyState")
        val failedNewDraft = store.draft(png, "image/png")
        verify(runCatching { MealPhotoStore(blockedPath).write(failedNewDraft) }.isFailure)
        verify(life.meals.single().photoId == transactionPhoto.photoId && life.meals.none { it.photoId == failedNewDraft.photoId } &&
            life.states.single() == state && store.read(transactionPhoto.photoId)?.bytes?.contentEquals(jpeg) == true,
            "A half-failed new photo write creates no meal reference and preserves the old photo and state")
        val retryMeal = meal.copy(photoUnavailable = true).withMealPhoto(failedNewDraft.photoId, failedNewDraft.mime)
        verify(!retryMeal.photoUnavailable && retryMeal.photoId == failedNewDraft.photoId && retryMeal.photoMime == "image/png",
            "Selecting a replacement photo clears photoUnavailable")

        store.write(failedNewDraft)
        val replaced = life.copy(meals = listOf(retryMeal))
        val replaceUndo = checkNotNull(plannerCreateUndo(life, replaced, "替换照片", 0L))
        store.removeUnreferenced(mealPhotoReferences(replaced, replaceUndo))
        verify(store.read(transactionPhoto.photoId)?.bytes?.contentEquals(jpeg) == true &&
            store.read(failedNewDraft.photoId)?.bytes?.contentEquals(png) == true,
            "Cleanup keeps both the current photo and the one a replacement undo would restore")

        val deleted = deleteQuickMeal(replaced, retryMeal)
        val deleteUndo = checkNotNull(plannerCreateUndo(replaced, deleted, "删除补记", 1_000L))
        store.removeUnreferenced(mealPhotoReferences(deleted, deleteUndo))
        verify(store.read(transactionPhoto.photoId) == null && store.read(failedNewDraft.photoId)?.bytes?.contentEquals(png) == true,
            "Superseding the replacement undo releases only the first photo, not the newly deleted meal's photo")
        val restored = plannerRestoreUndo(deleted, deleteUndo, deleteUndo.until - 1)
        store.removeUnreferenced(mealPhotoReferences(restored, null))
        verify(restored.meals.single() == retryMeal && store.read(failedNewDraft.photoId)?.bytes?.contentEquals(png) == true,
            "A last-moment undo restores the same photo ID with the original PNG bytes")
    } finally {
        root.deleteRecursively()
    }
    println("$checks real JPEG/PNG photo storage, replacement, failure preservation and cleanup assertions passed")
}

private fun replacementDraft(store: MealPhotoStore, bytes: ByteArray) = store.draft(bytes, "image/png")
