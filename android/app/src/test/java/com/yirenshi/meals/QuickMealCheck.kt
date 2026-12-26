package com.yirenshi.meals

import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString

fun main() {
    var checks = 0
    fun verify(value: Boolean, message: String = "assertion failed") { check(value) { message }; checks++ }
    fun rejected(action: () -> Unit) = verify(runCatching(action).isFailure)
    val day = HealthDates.today()
    val oldMeal = CookedMeal("cooked", HealthDates.shift(day, -2), listOf("家常菜"))
    val previousState = LifeState(day, 4, 2, "今天有点累")
    val initial = LifeData(meals = listOf(oldMeal), states = listOf(previousState))
    val expected = quickMealSnapshot(initial, day)
    val cookedBreakfast = CookedMeal("cooked-breakfast", day, listOf("粥"), slot = "breakfast")
    verify(quickMealConflict(listOf(cookedBreakfast), "breakfast") != null)
    verify(quickMealConflict(listOf(cookedBreakfast), "lunch") == null, "Another known slot stays available")
    val emptySaved = saveQuickMeal(initial, expected, "lunch", "", null, null, "")
    val emptyLunch = emptySaved.meals.single { it.slot == "lunch" }
    verify(emptyLunch == CookedMeal("quick:$day:lunch", day, emptyList(), selfCooked = false, manualMealName = "", slot = "lunch"),
        "A slot-only lunch counts as one meal with zero dishes")
    verify(saveQuickMeal(initial, expected, "lunch", "  ", null, null, "") == emptySaved, "Whitespace is not a dish")
    rejected { LifeData(meals = listOf(cookedBreakfast.copy(dishes = emptyList()))).validate() }
    rejected { LifeData(meals = listOf(emptyLunch.copy(slot = null))).validate() }
    rejected { LifeData(meals = listOf(emptyLunch.copy(manualMealName = null))).validate() }
    val emptyBackupData = HealthData(DailyGoals(), emptyList(), emptySaved)
    val emptyPayload = encodeJournalPayload(emptyBackupData)
    verify(journalJson.decodeFromString<HealthData>(emptyPayload) == emptyBackupData, "The raw journal stores an empty dish list")
    verify(decodeJournalPayload(emptyPayload) == emptyBackupData, "An unnamed meal-only record survives journal close and reopen")
    val localBeforeRestore = HealthData(DailyGoals(), emptyList(), initial)
    val emptyRestorePreview = BackupRestorePreview(decodeBackup(encodeBackup(emptyBackupData)), "meal-only.json", null,
        localBeforeRestore, "revision", "", ReminderStateSummary(0, 0, 0, 0, 0), acknowledged = true)
    verify(emptyRestorePreview.checkedData(localBeforeRestore, "revision") == emptyBackupData,
        "The backup restore workflow restores an unnamed meal-only record")

    val photoLunch = emptyLunch.copy(id = "legacy-lunch", photoId = "meal-photo-old", photoMime = "image/png", photoUnavailable = true)
    fun withLunch(lunch: CookedMeal) = emptyBackupData.copy(life = emptySaved.copy(meals = listOf(oldMeal, cookedBreakfast, lunch)))
    val legacyData = withLunch(photoLunch.copy(dishes = listOf("")))
    val reopened = decodeJournalPayload(journalJson.encodeToString(legacyData))
    verify(reopened == withLunch(photoLunch), "Only the legacy empty dish is removed, preserving neighbors, state and photo metadata")
    verify(journalJson.decodeFromString<HealthData>(encodeJournalPayload(legacyData)) == reopened,
        "Saving a legacy record cannot re-export the empty dish")
    val namedLunch = saveQuickMeal(reopened.life, quickMealSnapshot(reopened.life, day), "lunch", "  楼下牛肉面  ", null, null, "")
    verify(namedLunch == withLunch(photoLunch.copy(manualMealName = "楼下牛肉面", dishes = listOf("楼下牛肉面"))).life,
        "Adding a name after reopening changes only the name and one real dish")
    val blankReedit = saveQuickMeal(namedLunch, quickMealSnapshot(namedLunch, day), "lunch", "  ", null, null, "")
    verify(blankReedit == namedLunch, "Blank edit preserves the saved name and dish")
    val reminders = """{"version":1,"rules":[]}"""
    for (data in listOf(reopened, reopened.copy(life = namedLunch))) {
        val backup = decodeBackup(encodeBackup(data, reminders))
        verify(backup.life == data.life && backup.entries == data.entries && backup.goals == data.goals && backup.reminderRules == reminders,
            "Backups preserve the empty or named dish list, original ID, photo reference and reminders")
    }
    val saved = saveQuickMeal(initial, expected, "breakfast", "豆浆和包子", null, 5, "")
    val first = saved.meals.single { it.slot == "breakfast" }
    verify(first.id == "quick:$day:breakfast" && !first.selfCooked && first.manualMealName == "豆浆和包子")
    verify(first.mealLabel == "补记 · 非自炊 · 早餐" && first.mealTitle == "豆浆和包子")
    verify(saved.meals.single { it.id == oldMeal.id } == oldMeal, "Saving one slot preserves other meals")
    verify(saved.states.single() == previousState.copy(energy = 5), "Unfilled state fields retain their same-day values")
    val editBase = saved.copy(meals = saved.meals + CookedMeal("other-day", HealthDates.shift(day, -1), listOf("昨天")))
    val edit = saveQuickMeal(editBase, quickMealSnapshot(editBase, day), "breakfast", "改成豆浆油条", 3, null, "早餐記")
    verify(edit.meals.size == 3 && edit.meals.single { it.slot == "breakfast" }.id == first.id, "Editing a slot keeps its stable ID")
    verify(edit.meals.single { it.slot == "breakfast" }.manualMealName == "改成豆浆油条")
    verify(edit.states.single { it.day == day } == LifeState(day, 3, 5, "早餐記"))
    val repeated = saveQuickMeal(saved, quickMealSnapshot(saved, day), "breakfast", "第二条", null, null, "")
    verify(repeated.meals.size == saved.meals.size && repeated.meals.single { it.slot == "breakfast" }.id == first.id &&
        repeated.meals.single { it.slot == "breakfast" }.manualMealName == "第二条",
        "Repeated same-slot quick notes update the stable ID without appending a meal")
    val failedWriteCandidate = saveQuickMeal(initial, expected, "lunch", "", null, null, "")
    val retriedAfterUnpublishedWrite = saveQuickMeal(initial, expected, "lunch", "", null, null, "")
    verify(failedWriteCandidate == retriedAfterUnpublishedWrite &&
        retriedAfterUnpublishedWrite.meals.count { it.id == "quick:$day:lunch" } == 1,
        "Retrying after an unpublished journal write keeps one stable meal ID")
    verify(quickMealConflict(listOf(oldMeal.copy(day = day)), "lunch") != null, "Unslotted legacy meals block ambiguous same-day overwrites")
    rejected { saveQuickMeal(initial.copy(states = listOf(previousState.copy(note = "新值"))), expected, "breakfast", "过期", null, null, "") }
    val untouched = quickMealSnapshot(initial, day)
    val selfCookedLunch = CookedMeal("self-lunch", day, listOf("自炊菜"), slot = "lunch")
    rejected { saveQuickMeal(initial.copy(meals = initial.meals + selfCookedLunch), quickMealSnapshot(initial.copy(meals = initial.meals + selfCookedLunch), day), "lunch", "", null, null, "") }
    verify(initial == LifeData(meals = listOf(oldMeal), states = listOf(previousState)), "Rejected saves leave their immutable source unchanged")
    rejected { LifeData(meals = listOf(first)).withMealReview(first, "20", 4) }
    verify(selfCookedMeals(listOf(first, oldMeal)) == listOf(oldMeal))
    verify(cookingStreak(listOf(first, CookedMeal("yesterday", HealthDates.shift(day, -1), listOf("昨天"))), day) == 1)
    verify(cookingStreak(listOf(first), day) == 0)
    val deleted = deleteQuickMeal(edit, edit.meals.single { it.slot == "breakfast" })
    verify(deleted.meals.none { it.id == first.id } && deleted.states == edit.states)
    val undo = requireNotNull(plannerCreateUndo(edit, deleted, "补记已删除", 100))
    val restored = plannerRestoreUndo(deleted, undo, 8_099)
    verify(restored.meals.toSet() == edit.meals.toSet() && restored.states == edit.states && undo.until == 8_100L)
    rejected { plannerRestoreUndo(deleted, undo, 8_100) }
    rejected { plannerRestoreUndo(deleted.copy(meals = listOf(first.copy(manualMealName = "冲突"))), undo, 101) }

    val oldPayload = """{"goals":{"waterMl":2000,"sleepMinutes":480,"workoutMinutes":30},"entries":[],"life":{"meals":[{"id":"old","day":"$day","dishes":["旧餐"]}]}}"""
    val legacy = decodeJournalPayload(oldPayload).life.meals.single()
    verify(legacy.selfCooked && legacy.slot == null && legacy.manualMealName == null, "Missing quick-meal fields retain historical cooked semantics")
    verify(decodeJournalPayload(encodeJournalPayload(HealthData(DailyGoals(), emptyList(), edit))).life == edit)
    val newPayload = journalJson.parseToJsonElement(encodeJournalPayload(HealthData(DailyGoals(), emptyList(), edit)))
        .toString()
    verify(newPayload.contains("\"selfCooked\":false") && newPayload.contains("\"slot\":\"breakfast\""))
    verify(oldMeal.copy(selfCooked = true).mealLabel == "自炊")
    println("$checks Android quick meal, state merge, stats, undo and legacy journal assertions passed")
    val photographed = first.copy(photoId = "meal-photo-test", photoMime = "image/jpeg")
    verify(decodeJournalPayload(encodeJournalPayload(HealthData(DailyGoals(), emptyList(), LifeData(meals = listOf(photographed))))).life.meals.single() == photographed,
        "Optional meal photo references survive journal serialization")
    val oldWithoutPhoto = decodeJournalPayload(oldPayload).life.meals.single()
    verify(oldWithoutPhoto.photoId == null && oldWithoutPhoto.photoMime == null && !oldWithoutPhoto.photoUnavailable,
        "Legacy meals default to no photo and remain available")
    verify(selfCookedMeals(listOf(photographed, oldMeal)) == listOf(oldMeal), "Meal photos do not change quick-meal statistics")
    println("$checks Android quick meal and photo compatibility assertions passed")
}
