package com.yirenshi.meals

/** Presentation only: no persisted data or network effects. */
internal enum class MealPrimaryAction { PICK, UPDATE_LIST, SHOP, START, WAIT_SCHEDULED, RESUME, VIEW_RECIPES, UNAVAILABLE }

internal fun servingsSummary(targetServings: Int, baseServings: Int?): String {
    require(targetServings in 1..12)
    val base = baseServings?.let { "原方 $it 人份" } ?: "原方份数待确认"
    return "本餐 $targetServings 人份 · $base"
}

internal fun mealPrimaryAction(
    kitchenActive: Boolean,
    hasSelections: Boolean,
    hasRows: Boolean,
    basketDirty: Boolean,
    pendingItems: Boolean,
    hasPrivateRecipes: Boolean,
    recipesAvailable: Boolean,
    scheduledDay: String? = null,
    today: String = HealthDates.today(),
): MealPrimaryAction = when {
    kitchenActive -> MealPrimaryAction.RESUME
    hasSelections && (basketDirty || !hasRows) -> MealPrimaryAction.UPDATE_LIST
    !hasRows -> MealPrimaryAction.PICK
    basketDirty -> MealPrimaryAction.PICK
    pendingItems -> MealPrimaryAction.SHOP
    hasPrivateRecipes -> MealPrimaryAction.VIEW_RECIPES
    !hasSelections || !recipesAvailable -> MealPrimaryAction.UNAVAILABLE
    scheduledDay != null && scheduledDay > today -> MealPrimaryAction.WAIT_SCHEDULED
    else -> MealPrimaryAction.START
}
