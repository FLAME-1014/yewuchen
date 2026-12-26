package com.yirenshi.meals

import kotlinx.serialization.Serializable
import java.util.Calendar

internal val mealSlots = listOf("breakfast", "lunch", "dinner")
internal fun mealSlotLabel(slot: String?) = when (slot) {
    "breakfast" -> "早餐"
    "lunch" -> "午餐"
    "dinner" -> "晚餐"
    else -> "历史餐次"
}
internal fun currentMealSlot(): String = when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
    in 0..10 -> "breakfast"
    in 11..15 -> "lunch"
    else -> "dinner"
}
internal val CookedMeal.isUnnamedQuickMeal: Boolean get() = !selfCooked && manualMealName?.isBlank() == true
internal val CookedMeal.mealTitle: String get() = manualMealName?.takeIf { !selfCooked } ?: dishes.joinToString("、")
internal val CookedMeal.mealLabel: String get() = if (selfCooked) "自炊" else "补记 · 非自炊 · ${mealSlotLabel(slot)}"
internal fun selfCookedMeals(meals: List<CookedMeal>) = meals.filter { it.selfCooked }
internal fun cookingStreak(meals: List<CookedMeal>, today: String): Int {
    val days = selfCookedMeals(meals).map { it.day }.toSet()
    var cursor = if (today in days) today else HealthDates.shift(today, -1)
    var count = 0
    while (cursor in days) { count++; cursor = HealthDates.shift(cursor, -1) }
    return count
}

@Serializable
internal data class QuickMealSnapshot(val day: String, val meals: List<CookedMeal>, val state: LifeState?)
internal fun quickMealSnapshot(life: LifeData, day: String) =
    QuickMealSnapshot(day, life.meals.filter { it.day == day }, life.states.find { it.day == day })

internal fun quickMealConflict(meals: List<CookedMeal>, slot: String): String? {
    val rows = meals.filter { it.slot == null || it.slot == slot }
    return when {
        rows.any { it.slot == null } -> "当天已有未标餐次的历史记录，无法确认餐次；请查看历史，补记不会覆盖或自动换餐次。"
        rows.any { it.selfCooked } -> "${mealSlotLabel(slot)}已有自炊或已完成餐次，请查看历史；补记不会覆盖或自动换餐次。"
        rows.size > 1 -> "该餐次已有多条记录，请先查看历史。"
        else -> null
    }
}

internal fun saveQuickMeal(
    life: LifeData, expected: QuickMealSnapshot, slot: String, name: String,
    mood: Int?, energy: Int?, note: String,
): LifeData {
    require(HealthDates.validDay(expected.day) && expected.day <= HealthDates.today()) { "请选择今天或过去的日期" }
    require(slot in mealSlots) { "请选择餐次" }
    require(mood == null || mood in 1..5)
    require(energy == null || energy in 1..5)
    require(quickMealSnapshot(life, expected.day) == expected) { "当天餐次或状态已变化；输入已保留，请重新读取后核对再保存" }
    require(quickMealConflict(expected.meals, slot) == null) { quickMealConflict(expected.meals, slot).orEmpty() }
    val old = expected.meals.singleOrNull { it.slot == slot }
    val id = old?.id ?: "quick:${expected.day}:$slot"
    require(life.meals.none { it.id == id && it != old }) { "餐次编号已存在，请重新查看历史" }
    val effectiveName = name.trim().ifBlank { old?.manualMealName.orEmpty() }
    val meal = (old ?: CookedMeal(id, expected.day, emptyList())).copy(
        dishes = if (effectiveName.isBlank()) emptyList() else listOf(effectiveName),
        selfCooked = false, manualMealName = effectiveName, slot = slot,
    )
    val previous = expected.state
    val merged = LifeState(expected.day, mood ?: previous?.mood, energy ?: previous?.energy,
        note.trim().ifBlank { previous?.note.orEmpty() })
    val states = if (merged.mood == null && merged.energy == null && merged.note.isBlank()) life.states
        else life.states.filterNot { it.day == expected.day } + merged
    return life.copy(meals = life.meals.filterNot { it.id == id } + meal, states = states).also(LifeData::validate)
}

internal fun deleteQuickMeal(life: LifeData, expected: CookedMeal): LifeData {
    require(!expected.selfCooked && life.meals.find { it.id == expected.id } == expected) { "餐次已变化，请重新打开后再删除" }
    return life.copy(meals = life.meals.filterNot { it.id == expected.id }).also(LifeData::validate)
}
