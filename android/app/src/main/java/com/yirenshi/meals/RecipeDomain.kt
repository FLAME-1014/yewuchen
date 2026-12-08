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

