package com.yirenshi.meals

import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString

fun main() {
    var checks = 0
    fun verify(value: Boolean, message: String = "assertion failed") { check(value) { message }; checks++ }
    fun reload(life: LifeData): LifeData = journalJson
        .decodeFromString<LifeData>(journalJson.encodeToString(life))
        .also(LifeData::validate)

    val day = "2026-12-19"
    val originalKitchen = Kitchen(
        id = "meal-1", dishes = listOf("番茄炒蛋", "青菜"),
        steps = listOf("番茄炒蛋 · 切番茄", "番茄炒蛋 · 炒蛋", "青菜 · 焯青菜"), step = 0,
        scheduledDay = day, groceries = listOf(Grocery("鸡蛋", "个", "2", "2")),
    )
    val started = LifeData(kitchen = originalKitchen)
    val afterFirstStep = advanceCookingState(started, day)
    verify(started.kitchen?.step == 0, "Step changes must not mutate the saved snapshot")
    verify(afterFirstStep.kitchen?.step == 1)

    val afterProcessRestart = reload(afterFirstStep)
    val resumed = afterProcessRestart.kitchen
    verify(resumed?.id == originalKitchen.id)
    verify(resumed?.let { it.step == 1 && it.steps[1] == originalKitchen.steps[1] } == true)
    verify(resumed?.let { it.scheduledDay == day && it.groceries == originalKitchen.groceries } == true)
    verify(mealPrimaryAction(
        kitchenActive = resumed != null, hasSelections = false, hasRows = false, basketDirty = false,
        pendingItems = false, hasPrivateRecipes = false, recipesAvailable = false,
    ) == MealPrimaryAction.RESUME)

    val movedBack = previousCookingState(afterProcessRestart)
    verify(movedBack.kitchen?.step == 0)
    verify(previousCookingState(movedBack) == movedBack)
    val finalStep = reload(advanceCookingState(afterProcessRestart, day))
    verify(finalStep.kitchen?.step == 2)
    val completed = advanceCookingState(finalStep, day)
    verify(completed.kitchen == null)
    verify(completed.meals.single().id == originalKitchen.id)
    verify(completed.meals.single().day == day && completed.meals.single().dishes == originalKitchen.dishes)
    verify(runCatching { advanceCookingState(completed, day) }.isFailure)

    println("$checks cooking interruption and resume assertions passed")
}
