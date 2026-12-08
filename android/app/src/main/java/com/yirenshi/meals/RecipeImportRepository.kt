package com.yirenshi.meals

import java.math.BigDecimal
import org.json.JSONObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Implements the published public-link import contract only. */
class RecipeImportRepository(private val transport: BearerHttpTransport) {
    suspend fun importDraft(sourceUrl: String): ImportedRecipeDraft {
        val expectedSessionRevision = transport.sessionRevision()
        return withContext(Dispatchers.IO) {
            val parsedUrl = runCatching { java.net.URI(sourceUrl.trim()) }.getOrNull()
            require(parsedUrl?.isAbsolute == true && parsedUrl.host != null && parsedUrl.userInfo == null &&
                (parsedUrl.scheme.equals("http", true) || parsedUrl.scheme.equals("https", true))) {
                "请输入完整且不含登录凭据的 http(s) 菜谱链接"
            }
            val body = JSONObject().put("url", sourceUrl.trim()).toString()
            val response = requireSuccessful(
                transport.request("POST", "/recipes/import", body, expectedSessionRevision = expectedSessionRevision),
            )
            parseDraft(JSONObject(response.body).getJSONObject("draft"))
        }
    }

    private fun parseDraft(value: JSONObject): ImportedRecipeDraft {
        val sourceJson = value.getJSONObject("source")
        val ingredientRows = value.getJSONArray("ingredients")
        val stepRows = value.getJSONArray("steps")
        return ImportedRecipeDraft(
            name = value.getString("name"),
            category = value.optionalString("category"),
            difficulty = value.optionalString("difficulty"),
            mealSlots = value.getStringArray("mealSlots"),
            servings = value.optionalInt("servings"),
            servingsText = value.optionalString("servingsText"),
            timeMinutes = value.optionalInt("timeMinutes"),
            ingredients = List(ingredientRows.length()) { index -> ingredientRows.getJSONObject(index).toIngredientDraft() },
            steps = List(stepRows.length()) { index ->
                val step = stepRows.getJSONObject(index)
                ImportedStepDraft(step.getString("text"), step.optionalString("section"))
            },
            source = ImportedRecipeSource(
                url = sourceJson.getString("url"),
                site = sourceJson.optionalString("site"),
                title = sourceJson.optionalString("title"),
                via = sourceJson.optionalString("via"),
                publishedAt = sourceJson.optionalString("publishedAt"),
            ),
            pendingFields = value.getStringArray("pendingFields"),
            notes = value.getStringArray("notes"),
        )
    }
}

class RecipeDraftReview(val draft: ImportedRecipeDraft) {
    /** Call only from the explicit user-confirm action after editing pending fields. */
    fun confirm(edited: ConfirmedRecipeDraft): ConfirmedRecipeDraft {
        require(edited.name.isNotBlank())
        require(edited.ingredients.isNotEmpty())
        return edited
    }
}

private fun JSONObject.optionalString(key: String): String? =
    if (isNull(key)) null else optString(key).takeIf { it.isNotBlank() }

private fun JSONObject.optionalInt(key: String): Int? =
    if (isNull(key)) null else optInt(key).takeIf { it > 0 }

private fun JSONObject.getStringArray(key: String): List<String> {
    val array = getJSONArray(key)
    return List(array.length()) { array.getString(it) }
}

private fun JSONObject.toIngredientDraft(): ImportedIngredientDraft {
    val quantityValue = if (isNull("quantity")) null else opt("quantity")?.toString()?.toBigDecimalOrNull()
    return ImportedIngredientDraft(
        raw = getString("raw"),
        name = getString("name"),
        quantity = quantityValue,
        unit = optionalString("unit"),
        pending = optBoolean("pending", false),
        reason = optionalString("reason"),
    )
}

private fun String.toBigDecimalOrNull(): BigDecimal? = runCatching { toBigDecimal() }.getOrNull()
