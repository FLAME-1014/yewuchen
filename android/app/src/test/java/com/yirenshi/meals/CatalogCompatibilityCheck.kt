package com.yirenshi.meals

/** Run against the compiled production classes with Kotlin 2.1.10. */
fun main(args: Array<String>) {
    fun ingredient(name: String, amount: String, unit: String) = Ingredient(name, unit, amount.toBigDecimal())
    val old = Recipe(
        "same-id", "旧做法", 1,
        listOf(ingredient("面条", "100", "克"), ingredient("番茄", "1", "个"), ingredient("鸡蛋", "1", "个")),
        15, "主食", listOf("旧步骤"), "compatibility fixture",
    )
    val updated = old.copy(
        name = "新做法",
        ingredients = listOf(ingredient("挂面", "1", "把"), ingredient("番茄", "1", "个"), ingredient("盐", "5", "克")),
        steps = listOf("新步骤"),
    )
    val oldCatalog = RecipeCatalog(listOf(old), 12, emptyList())
    val current = RecipeCatalog(listOf(updated), 12, emptyList())
    val ready = Basket(publicPicks = mapOf(old.id to 1)).regenerate(
        oldCatalog.shoppingList(mapOf(old.id to 1)).map { ShoppingListItem(it.name, it.quantity, it.unit) },
    ).let { it.copy(rows = it.rows.map { row -> row.copy(purchased = row.quantity) }) }

    check(!oldCatalog.requiresShoppingReview(ready)) { "An unchanged, fully purchased recipe must remain ready" }
    check(current.requiresShoppingReview(ready)) { "The same ID with changed ingredients cannot reuse an old ready basket" }
    val changedAmount = oldCatalog.copy(recipes = listOf(old.copy(
        ingredients = old.ingredients.map { if (it.name == "面条") it.copy(quantity = "150".toBigDecimal()) else it },
    )))
    check(changedAmount.requiresShoppingReview(ready)) {
        "A changed amount requires rechecking even when every ingredient name is unchanged"
    }
    val changedUnit = oldCatalog.copy(recipes = listOf(old.copy(
        ingredients = old.ingredients.map { if (it.name == "面条") it.copy(unit = "把") else it },
    )))
    check(changedUnit.requiresShoppingReview(ready)) {
        "A unit change must not inherit the purchase of a different unit"
    }
    check(!oldCatalog.requiresShoppingReview(ready.copy(rows = ready.rows.reversed().map { it.copy(quantity = it.quantity.toBigDecimal().setScale(3).toPlainString()) }))) {
        "Formatting and row ordering alone do not invalidate a saved basket"
    }
    check(current.copy(recipes = emptyList()).requiresShoppingReview(ready)) { "An unavailable selected ID cannot be treated as current" }

    val withLegacy = RecipeCatalog(listOf(updated.copy(id = "new-id")), 12, emptyList(), listOf(old))
    check(!withLegacy.requiresShoppingReview(ready)) { "An unchanged legacy recipe remains valid without promotion" }
    val increased = ready.copy(publicPicks = mapOf(old.id to 2))
    check(oldCatalog.requiresShoppingReview(increased)) { "Serving changes must invalidate old quantities" }
    val refreshed = ready.regenerate(current.shoppingList(ready.publicPicks).map { ShoppingListItem(it.name, it.quantity, it.unit) })
    check(!current.requiresShoppingReview(refreshed))
    check(refreshed.rows.single { it.name == "番茄" }.complete) { "Rechecking must preserve the matching purchased amount" }
    check(refreshed.rows.filter { it.name != "番茄" }.all { !it.complete }) { "New names or units remain pending" }
    check(ready.rows.all { it.complete } && ready.rows.any { it.name == "面条" }) { "The review check must not modify the original snapshot" }
    println("12 catalog compatibility scenarios passed")
}
