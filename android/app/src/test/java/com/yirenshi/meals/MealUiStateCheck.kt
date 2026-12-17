package com.yirenshi.meals

/** Run with MealUiState.kt on the JVM; no Android or network dependency. */
fun main() {
    fun action(
        cooking: Boolean = false, selected: Boolean = true, rows: Boolean = true,
        dirty: Boolean = false, pending: Boolean = false, hasPrivate: Boolean = false,
        available: Boolean = true,
        scheduledDay: String? = null, today: String = "2026-12-16",
    ) = mealPrimaryAction(cooking, selected, rows, dirty, pending, hasPrivate, available, scheduledDay, today)

    check(action(selected = false, rows = false) == MealPrimaryAction.PICK) { "A new install must lead to recipe selection" }
    check(action(rows = false) == MealPrimaryAction.UPDATE_LIST) { "Selected recipes require a list before cooking" }
    check(action(dirty = true, pending = false) == MealPrimaryAction.UPDATE_LIST) { "Previously purchased items cannot bypass changed servings" }
    check(action(dirty = true, selected = false) == MealPrimaryAction.PICK) { "Removing the last selection must not start an old list" }
    check(action(pending = true) == MealPrimaryAction.SHOP) { "Any unpurchased item must lead to shopping" }
    check(action() == MealPrimaryAction.START) { "A current, fully purchased public meal can start" }
    check(action(scheduledDay = "2026-12-17", today = "2026-12-16") == MealPrimaryAction.WAIT_SCHEDULED) { "A future meal must wait for its scheduled day" }
    check(action(scheduledDay = "2026-12-16", today = "2026-12-16") == MealPrimaryAction.START) { "A meal can start on its scheduled day" }
    check(action(hasPrivate = true) == MealPrimaryAction.VIEW_RECIPES) { "Mixed/private meals retain their existing recipe viewing path" }
    check(action(available = false) == MealPrimaryAction.UNAVAILABLE) { "A missing recipe cannot enter cooking" }
    check(action(selected = false) == MealPrimaryAction.UNAVAILABLE) { "Orphan list rows cannot create an empty kitchen" }
    check(action(cooking = true, rows = false, selected = false, available = false) == MealPrimaryAction.RESUME) { "Persisted cooking must resume after its basket was consumed" }
    check(action(cooking = true, dirty = true, pending = true, hasPrivate = true) == MealPrimaryAction.RESUME) { "A next-meal draft must not replace active cooking" }
    println("13 meal UI state scenarios passed")
}
