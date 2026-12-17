package com.yirenshi.meals

import java.math.BigDecimal
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** A target serving count for a public recipe in POST /shopping-list. */
data class PublicRecipeSelection(val recipeId: String, val servings: Int)

/** A target serving count for a recipe owned by the current account. */
data class PrivateRecipeSelection(val recipeId: String, val servings: Int)

/** Explicit request model for the mixed public/private shopping-list endpoint. */
data class ShoppingListRequest(
    val selections: List<PublicRecipeSelection>? = null,
    val privateSelections: List<PrivateRecipeSelection>? = null,
)

data class ShoppingListItem(val name: String, val quantity: BigDecimal, val unit: String)

data class ShoppingIngredientNote(
    val recipeId: String,
    val name: String,
    val servings: Int,
    val baseServings: Int,
    val notes: List<String>,
)

data class ShoppingListResponse(
    val items: List<ShoppingListItem>,
    val ingredientNotes: List<ShoppingIngredientNote> = emptyList(),
)

/** Builds a shopping list from public selections and recipes owned by the current account. */
class ShoppingListRepository(
    private val transport: BearerHttpTransport,
    private val privateRecipes: PrivateRecipeRepository,
) {
    suspend fun create(request: ShoppingListRequest): ShoppingListResponse = withContext(Dispatchers.IO) {
        val privateSelections = request.privateSelections
        val hasPrivateSelections = privateSelections != null
        val revision = transport.sessionRevision()

        validateRequest(request)

        if (hasPrivateSelections) {
            val ownedRecipes = privateRecipes.listWithRevision(revision).associateBy { it.id }
            val mergedPrivateSelections = mergePrivateSelections(privateSelections.orEmpty())
            mergedPrivateSelections.forEach { selection ->
                val recipe = ownedRecipes[selection.recipeId]
                    ?: throw ApiException(404, "菜谱不存在")
                validatePurchasableRecipe(recipe)
            }

            val body = encodeRequest(request.copy(privateSelections = mergedPrivateSelections))
            val response = requireSuccessful(
                transport.request(
                    "POST", "/shopping-list", body, requiresBearer = true,
                    expectedSessionRevision = revision,
                ),
            )
            parseResponse(response.body)
        } else {
            val response = requireSuccessful(
                transport.request(
                    "POST", "/shopping-list", encodeRequest(request),
                    expectedSessionRevision = revision,
                ),
            )
            parseResponse(response.body)
        }
    }

    private fun validateRequest(request: ShoppingListRequest) {
        require(request.selections != null || request.privateSelections != null) {
            "至少提供 selections 或 privateSelections"
        }
        request.selections?.forEach { selection ->
            require(selection.recipeId.isNotBlank() && selection.servings in 1..MAX_SERVINGS) {
                "公共菜谱份数须为 1 到 12"
            }
        }
        request.privateSelections?.let { selections ->
            require(selections.size <= MAX_PRIVATE_SELECTIONS) { "私有菜谱最多选择 100 项" }
            selections.forEach { selection ->
                require(selection.servings in 1..MAX_SERVINGS) {
                    "私有菜谱份数须为 1 到 12"
                }
            }
        }
    }

    private fun mergePrivateSelections(selections: List<PrivateRecipeSelection>): List<PrivateRecipeSelection> {
        val totals = linkedMapOf<String, Int>()
        selections.forEach { selection ->
            totals[selection.recipeId] = (totals[selection.recipeId] ?: 0) + selection.servings
        }
        return totals.flatMap { (recipeId, totalServings) ->
            buildList {
                var remaining = totalServings
                while (remaining > 0) {
                    val servings = minOf(remaining, MAX_SERVINGS)
                    add(PrivateRecipeSelection(recipeId, servings))
                    remaining -= servings
                }
            }
        }
    }

    private fun validatePurchasableRecipe(recipe: PrivateRecipe) {
        require(recipe.servings != null) {
            "私有菜谱 ${recipe.id} 不能用于采购：没有基准份数"
        }
        require(recipe.ingredients.isNotEmpty()) {
            "私有菜谱 ${recipe.id} 不能用于采购：没有配料"
        }
        require(recipe.ingredients.none { it.pending }) {
            "私有菜谱 ${recipe.id} 不能用于采购：含待确认配料"
        }
        require(recipe.ingredients.all { ingredient ->
            ingredient.quantity != null && ingredient.quantity > BigDecimal.ZERO &&
                ingredient.unit?.isNotBlank() == true
        }) {
            "私有菜谱 ${recipe.id} 不能用于采购：配料缺少数量或单位"
        }
    }

    private fun encodeRequest(request: ShoppingListRequest): String {
        val body = JSONObject()
        request.selections?.let { selections ->
            body.put("selections", JSONArray().apply {
                selections.forEach { selection ->
                    put(JSONObject().put("recipeId", selection.recipeId).put("servings", selection.servings))
                }
            })
        }
        request.privateSelections?.let { selections ->
            body.put("privateSelections", JSONArray().apply {
                selections.forEach { selection ->
                    put(JSONObject().put("recipeId", selection.recipeId).put("servings", selection.servings))
                }
            })
        }
        val encoded = body.toString()
        require(encoded.toByteArray(Charsets.UTF_8).size <= MAX_REQUEST_BYTES) {
            "采购清单请求超过 16 KiB"
        }
        return encoded
    }

    private fun parseResponse(body: String): ShoppingListResponse {
        val value = JSONObject(body)
        val rows = value.getJSONArray("items")
        val notes = value.optJSONArray("ingredientNotes")
        return ShoppingListResponse(
            items = List(rows.length()) { index ->
                val row = rows.getJSONObject(index)
                val quantity = row.get("quantity").toString().toBigDecimal()
                ShoppingListItem(row.getString("name"), quantity, row.getString("unit"))
            },
            ingredientNotes = notes?.let { array -> List(array.length()) { index ->
                val row = array.getJSONObject(index)
                val lines = row.optJSONArray("notes")
                ShoppingIngredientNote(
                    recipeId = row.getString("recipeId"),
                    name = row.getString("name"),
                    servings = row.getInt("servings"),
                    baseServings = row.getInt("baseServings"),
                    notes = lines?.let { values -> List(values.length(), values::getString) }.orEmpty(),
                )
            } }.orEmpty(),
        )
    }

    private companion object {
        const val MAX_SERVINGS = 12
        const val MAX_PRIVATE_SELECTIONS = 100
        const val MAX_REQUEST_BYTES = 16 * 1024
    }
}
