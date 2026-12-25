package com.yirenshi.meals

internal data class RecentCookedRecipe(val recipe: Recipe, val day: String)

/** Resolve old name-only meal records only when that exact name identifies one active public recipe. */
internal fun recentCookedRecipes(
    meals: List<CookedMeal>,
    activeRecipes: List<Recipe>,
    today: String,
    limit: Int = 5,
): List<RecentCookedRecipe> {
    if (!HealthDates.validDay(today)) return emptyList()
    val recipesByName = activeRecipes.groupBy(Recipe::name)
    return selfCookedMeals(meals).asSequence()
        .filter { meal -> HealthDates.validDay(meal.day) && meal.day <= today }
        .sortedByDescending(CookedMeal::day)
        .flatMap { meal ->
            meal.dishes.asSequence().mapNotNull { name ->
                recipesByName[name]?.singleOrNull()?.let { RecentCookedRecipe(it, meal.day) }
            }
        }
        .distinctBy { it.recipe.id }
        .take(limit.coerceAtLeast(0))
        .toList()
}

/** All exact, uniquely matched active dishes made in the last seven local calendar days, inclusive. */
internal fun recentlyCookedRecipeIds(
    meals: List<CookedMeal>,
    activeRecipes: List<Recipe>,
    today: String,
): Set<String> {
    if (!HealthDates.validDay(today)) return emptySet()
    val firstDay = HealthDates.shift(today, -6)
    val recipesByName = activeRecipes.groupBy(Recipe::name)
    return selfCookedMeals(meals).asSequence()
        .filter { meal -> HealthDates.validDay(meal.day) && meal.day in firstDay..today }
        .flatMap { meal -> meal.dishes.asSequence() }
        .mapNotNull { name -> recipesByName[name]?.singleOrNull()?.id }
        .toSet()
}

internal fun nextRecipeRecommendation(
    candidates: List<Recipe>,
    recentlyCookedIds: Set<String>,
    excludeId: String? = null,
): Recipe? {
    val alternatives = candidates.filterNot { it.id == excludeId }
    if (alternatives.isEmpty()) return candidates.firstOrNull()
    val notRecentlyCooked = alternatives.filterNot { it.id in recentlyCookedIds }
    return (notRecentlyCooked.ifEmpty { alternatives }).random()
}
