package com.yirenshi.meals

import java.math.BigDecimal

private fun checkRecipeDiscovery(condition: Boolean, message: String) {
    check(condition) { message }
}

fun main() {
    val active = listOf(
        Recipe("a", "番茄蛋", 2, emptyList(), 10, "主菜", emptyList(), "测试", difficulty = "easy", mealSlots = listOf("dinner")),
        Recipe("b", "蛋花汤", 2, emptyList(), 8, "汤", emptyList(), "测试", difficulty = "easy", mealSlots = listOf("dinner")),
        Recipe("c", "青菜", 2, emptyList(), 6, "蔬菜", emptyList(), "测试", difficulty = "easy", mealSlots = listOf("lunch")),
        Recipe("d", "米饭", 2, emptyList(), 20, "主食", emptyList(), "测试", difficulty = "easy", mealSlots = listOf("lunch")),
        Recipe("e", "豆腐", 2, emptyList(), 15, "主菜", emptyList(), "测试", difficulty = "easy", mealSlots = listOf("dinner")),
        Recipe("f", "鱼", 2, emptyList(), 15, "主菜", emptyList(), "测试", difficulty = "easy", mealSlots = listOf("dinner")),
    )
    val history = listOf(
        CookedMeal("multi", "2026-12-17", listOf("番茄蛋", "蛋花汤")),
        CookedMeal("old", "2026-12-12", listOf("青菜")),
        CookedMeal("future", "2026-12-19", listOf("鱼")),
    )
    val recent = recentCookedRecipes(history, active, "2026-12-18")
    checkRecipeDiscovery(recent.map { it.recipe.id }.toSet() == setOf("a", "b", "c"), "recent history must include distinct active dishes, including multi-dish meals")
    checkRecipeDiscovery(recent.none { it.recipe.id == "f" }, "future meal must be ignored")
    val recentIds = recentlyCookedRecipeIds(history, active, "2026-12-18")
    checkRecipeDiscovery(recentIds == setOf("a", "b", "c"), "recommendation recency uses an inclusive seven-day window")
    checkRecipeDiscovery(nextRecipeRecommendation(active.take(1), recentIds)?.id == "a", "single candidate can be recommended")
    checkRecipeDiscovery(nextRecipeRecommendation(emptyList(), recentIds) == null, "empty candidates produce no recommendation")
    checkRecipeDiscovery(recentCookedRecipes(history, active, "2026-12-18", limit = 2).size == 2, "history limit is applied")
    println("6 recipe discovery scenarios passed")
}
