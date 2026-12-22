package com.yirenshi.meals

import java.math.BigDecimal

fun main() {
    var checks = 0
    fun verify(value: Boolean) { check(value); checks++ }

    val note = "食用油 10–20 毫升可选；盐适量。"
    val recipe = Recipe(
        id = "portion-check", name = "份数核对", baseServings = 3,
        ingredients = listOf(Ingredient("米", "克", BigDecimal("100"))),
        minutes = 10, category = "主食", steps = listOf("煮饭"), source = "fixture",
        ingredientNotes = listOf(note),
    )
    val bundled = RecipeCatalog(listOf(recipe), 12, listOf("米"))
    val service = bundled.copy(origin = RecipeCatalogOrigin.SERVICE)

    val offlineCached = offlineCatalogFallback(service, bundled)
    verify(offlineCached.origin == RecipeCatalogOrigin.DEVICE_CACHE)
    verify(offlineCached.origin.shoppingLabel.contains("本机缓存") && offlineCached.origin.shoppingLabel.contains("离线可用"))
    val offlineBundled = offlineCatalogFallback(null, bundled)
    verify(offlineBundled.origin == RecipeCatalogOrigin.BUILT_IN)
    verify(offlineBundled.origin.shoppingLabel.contains("应用内置") && offlineBundled.origin.shoppingLabel.contains("离线可用"))
    verify(service.origin.shoppingLabel == "服务目录")

    val target = 2
    val detailQuantity = scaledIngredientQuantity(recipe.ingredients.single().quantity, recipe.baseServings, target)
    val shoppingQuantity = offlineCached.shoppingList(mapOf(recipe.id to target)).single().quantity
    verify(detailQuantity.compareTo(BigDecimal("66.67")) == 0)
    verify(shoppingQuantity.compareTo(detailQuantity) == 0)
    verify(servingsSummary(target, recipe.baseServings) == "本餐 2 人份 · 原方 3 人份")
    verify(servingsSummary(target, null) == "本餐 2 人份 · 原方份数待确认")
    verify(offlineCached.ingredientNotes(mapOf(recipe.id to target)).single().notes == listOf(note))
    verify(runCatching { scaledIngredientQuantity(BigDecimal.ONE, 0, target) }.isFailure)
    verify(runCatching { servingsSummary(13, 3) }.isFailure)

    println("$checks catalog source and serving assertions passed")
}
