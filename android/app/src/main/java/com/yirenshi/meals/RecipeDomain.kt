package com.yirenshi.meals

import java.math.BigDecimal

/** Fields returned by POST /recipes/import. A draft remains editable until the user confirms it. */
data class ImportedIngredientDraft(
    val raw: String,
    val name: String,
    val quantity: BigDecimal?,
    val unit: String?,
    val pending: Boolean,
    val reason: String?,
)

data class ImportedStepDraft(val text: String, val section: String?)

data class ImportedRecipeSource(
    val url: String,
    val site: String?,
    val title: String?,
    val via: String?,
    val publishedAt: String?,
)

data class ImportedRecipeDraft(
    val name: String,
    val category: String?,
    val difficulty: String?,
    val mealSlots: List<String>,
    val servings: Int?,
    val servingsText: String?,
    val timeMinutes: Int?,
    val ingredients: List<ImportedIngredientDraft>,
    val steps: List<ImportedStepDraft>,
    val source: ImportedRecipeSource,
    val pendingFields: List<String>,
    val notes: List<String>,
)

/** User-edited fields passed to create or update only after explicit confirmation. */
data class ConfirmedRecipeDraft(
    val name: String,
    val category: String?,
    val difficulty: String?,
    val mealSlots: List<String>,
    val servings: Int?,
    val timeMinutes: Int?,
    val ingredients: List<ImportedIngredientDraft>,
    val steps: List<ImportedStepDraft>,
    val source: ImportedRecipeSource?,
)

class SanitizedPhoto internal constructor(val contentUri: android.net.Uri, val mimeType: String = "image/jpeg")

data class AuthUser(val id: String, val username: String, val createdAt: String)
/** Contains no raw token. The token remains encrypted inside SecureTokenStore. */
data class AuthSession(val user: AuthUser, val expiresAt: String)

internal data class RecipeOwner(val serviceAddress: String, val userId: String)

internal fun recipeOwner(serviceAddress: String, userId: String?): RecipeOwner? =
    userId?.takeIf(String::isNotBlank)?.let { RecipeOwner(serviceAddress.trim().trimEnd('/'), it) }

data class PrivateRecipe(
    val id: String,
    val name: String,
    val category: String?,
    val difficulty: String?,
    val mealSlots: List<String>,
    val servings: Int?,
    val timeMinutes: Int?,
    val ingredients: List<ImportedIngredientDraft>,
    val steps: List<ImportedStepDraft>,
    val source: ImportedRecipeSource?,
    val photo: PrivateRecipePhoto?,
    val createdAt: String,
    val updatedAt: String,
)

data class PrivateRecipePhoto(val mime: String, val bytes: Int, val updatedAt: String?)

internal fun recipeDifficultyLabel(value: String?): String = when (value) {
    "easy" -> "简单"
    "medium" -> "适中"
    "hard" -> "较难"
    else -> "未填写"
}

internal fun recipeMealSlotsLabel(values: List<String>): String {
    val labels = values.mapNotNull { value ->
        when (value) {
            "breakfast" -> "早餐"
            "lunch" -> "午餐"
            "dinner" -> "晚餐"
            else -> null
        }
    }.distinct()
    return labels.takeIf { it.isNotEmpty() }?.joinToString("、") ?: "餐次未填写"
}

internal val PrivateRecipe.canPurchase: Boolean
    get() = servings != null && servings in 1..12 && ingredients.isNotEmpty() && ingredients.all {
        !it.pending && it.quantity != null && it.quantity.signum() > 0 && !it.unit.isNullOrBlank()
    }

internal data class IngredientInput(
    val name: String = "",
    val quantity: String = "",
    val unit: String = "",
    val pending: Boolean = false,
    val raw: String = "",
    val reason: String? = null,
) {
    fun confirm(index: Int): ImportedIngredientDraft {
        val label = "食材 ${index + 1}"
        require(name.trim().length in 1..60) { "$label 的名称须为 1–60 个字" }
        val amount = if (pending) null else quantity.trim().toBigDecimalOrNull()
        require(pending || (amount != null && amount.signum() > 0 && amount.toDouble().isFinite())) {
            "$label 的数量须为正数，不确定时可保留原文"
        }
        require(pending || unit.trim().length in 1..12) { "$label 的单位须为 1–12 个字" }
        return ImportedIngredientDraft(raw, name.trim(), amount, unit.trim().ifEmpty { null }, pending, if (pending) reason else null)
    }
}

internal fun ImportedIngredientDraft.toInput() = IngredientInput(
    name, quantity?.stripTrailingZeros()?.toPlainString().orEmpty(), unit.orEmpty(), pending || quantity == null, raw, reason,
)

internal sealed interface RecipePhotoChange {
    data object Remove : RecipePhotoChange
    data class Replace(val photo: SanitizedPhoto) : RecipePhotoChange
}

/** Photo-page choices stay separate until the user returns with an explicit confirmation. */
internal data class RecipePhotoDraft(
    val editor: RecipeEditorState,
    val change: RecipePhotoChange? = editor.photoChange,
) {
    val changed: Boolean get() = change != editor.photoChange

    fun applyTo(current: RecipeEditorState): RecipeEditorState {
        require(current == editor) { "菜谱草稿已更改，请重新打开照片页" }
        return current.copy(photoChange = change)
    }
}

internal data class RecipeEditorState(
    val recipeId: String?,
    val name: String,
    val category: String,
    val servings: String,
    val timeMinutes: String,
    val ingredients: List<IngredientInput>,
    val steps: List<ImportedStepDraft>,
    val source: ImportedRecipeSource?,
    val difficulty: String?,
    val mealSlots: List<String>,
    val photoChange: RecipePhotoChange? = null,
) {
    val imported: Boolean get() = recipeId == null && source != null

    fun confirmed(): ConfirmedRecipeDraft {
        require(name.isNotBlank()) { "请填写菜名" }
        require(ingredients.isNotEmpty()) { "请至少添加一项食材" }
        require(difficulty == null || difficulty in setOf("easy", "medium", "hard")) { "请选择有效难度" }
        require(mealSlots.all { it in setOf("breakfast", "lunch", "dinner") }) { "请选择有效餐次" }
        require(servings.isBlank() || (servings.toIntOrNull() ?: 0) in 1..12) { "份数须为 1 到 12" }
        require(timeMinutes.isBlank() || (timeMinutes.toIntOrNull() ?: 0) in 1..600) { "用时须为 1 到 600 分钟" }
        val confirmedSteps = steps.filter { it.text.isNotBlank() }.map { step ->
            val section = step.section?.trim()?.takeIf(String::isNotEmpty)
            require(section == null || section.length <= 60) { "步骤小节名不能超过 60 个字符" }
            step.copy(section = section)
        }
        return ConfirmedRecipeDraft(
            name.trim(), category.trim().ifEmpty { null }, difficulty, mealSlots,
            servings.toIntOrNull(), timeMinutes.toIntOrNull(),
            ingredients.mapIndexed { index, ingredient -> ingredient.confirm(index) },
            confirmedSteps, source,
        )
    }

    // Keep the acknowledged ID even if the separate photo request fails.
    suspend fun save(
        acknowledged: RecipeEditorState?,
        photoOnlyRetry: Boolean,
        saveText: suspend (String?, ConfirmedRecipeDraft) -> String,
        onTextSaved: (RecipeEditorState) -> Unit,
        savePhoto: suspend (String, RecipePhotoChange) -> Unit,
    ) {
        val id = if (photoOnlyRetry && recipeId != null && photoChange != null && copy(photoChange = null) == acknowledged) {
            recipeId
        } else {
            saveText(recipeId, confirmed()).also { onTextSaved(copy(recipeId = it)) }
        }
        photoChange?.let { savePhoto(id, it) }
    }
}

