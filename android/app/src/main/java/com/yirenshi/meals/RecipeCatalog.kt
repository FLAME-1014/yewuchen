package com.yirenshi.meals

import android.content.res.AssetManager
import java.math.BigDecimal
import java.math.RoundingMode
import org.json.JSONObject

internal data class Ingredient(val name: String, val unit: String, val quantity: BigDecimal)

internal data class Recipe(
    val id: String,
    val name: String,
    val baseServings: Int,
    val ingredients: List<Ingredient>,
    val minutes: Int, val category: String, val steps: List<String>, val source: String,
)

internal data class RecipeCatalog(val recipes: List<Recipe>, val maxServings: Int, val ingredients: List<String>) {
    fun shoppingList(portions: Map<String, Int>): List<Ingredient> {
        val byId = recipes.associateBy { it.id }
        val totals = linkedMapOf<Pair<String, String>, BigDecimal>()
        for ((id, servings) in portions) {
            require(servings in 1..maxServings)
            val recipe = byId.getValue(id)
            for (ingredient in recipe.ingredients) {
                val key = ingredient.name to ingredient.unit
                val scaled = ingredient.quantity.multiply(servings.toBigDecimal())
                    .divide(recipe.baseServings.toBigDecimal(), 2, RoundingMode.HALF_UP)
                totals[key] = totals.getOrDefault(key, BigDecimal.ZERO) + scaled
            }
        }
        return totals.map { (key, quantity) -> Ingredient(key.first, key.second, quantity) }
    }
}

internal fun loadRecipeCatalog(assets: AssetManager): RecipeCatalog {
    val json = assets.open("recipes.offline.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
    val pack = JSONObject(json)
    val rows = pack.getJSONArray("recipes")
    val recipes = List(rows.length()) { i ->
        val row = rows.getJSONObject(i)
        val ingredients = row.getJSONArray("ingredients")
        Recipe(
            id = row.getString("id"),
            name = row.getString("name"),
            minutes = row.getInt("timeMinutes"), category = row.getString("category"), source = row.getString("source"),
            steps = row.getJSONArray("steps").let { list -> List(list.length(), list::getString) },
            baseServings = row.getInt("servings").also { require(it > 0) },
            ingredients = List(ingredients.length()) { j ->
                val item = ingredients.getJSONObject(j)
                Ingredient(
                    name = item.getString("name"),
                    unit = item.getString("unit"),
                    quantity = item.get("quantity").toString().toBigDecimal()
                        .also { require(it > BigDecimal.ZERO) },
                )
            },
        )
    }
    require(recipes.map { it.id }.distinct().size == recipes.size)
    return RecipeCatalog(recipes, pack.getInt("maxServings").also { require(it > 0) },
        pack.getJSONArray("ingredients").let { list -> List(list.length(), list::getString) })
}
