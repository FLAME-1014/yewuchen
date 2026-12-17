package com.yirenshi.meals

/** Standalone JVM regression check, compiled alongside RecipeDomain.kt. */
suspend fun main() {
    check(recipeOwner("https://first.example/api/", "same-user") == recipeOwner("https://first.example/api", "same-user"))
    check(recipeOwner("https://first.example/api", "same-user") != recipeOwner("https://second.example/api", "same-user"))
    check(recipeOwner("https://first.example/api", "same-user") != recipeOwner("https://first.example/api", "other-user"))
    check(recipeOwner("https://first.example/api", null) == null)

    val salt = ImportedIngredientDraft("盐 | 少许", "盐", null, null, true, "用量不明确")
    check(salt.toInput().confirm(0) == salt)
    val input = salt.toInput().copy(pending = false, quantity = "0.5", unit = "克")
    val confirmed = input.confirm(0)
    check(confirmed.quantity == "0.5".toBigDecimal() && confirmed.raw == salt.raw && confirmed.reason == null)
    check(input.copy(pending = true).confirm(0).quantity == null)
    for (invalid in listOf("", "0", "-3", "少许")) {
        check(runCatching { input.copy(quantity = invalid).confirm(0) }.isFailure)
    }
    check(runCatching { input.copy(unit = "").confirm(0) }.isFailure)
    check(recipeDifficultyLabel("easy") == "简单")
    check(recipeDifficultyLabel("medium") == "适中")
    check(recipeDifficultyLabel("hard") == "较难")
    check(recipeDifficultyLabel(null) == "未填写")
    check(recipeMealSlotsLabel(listOf("dinner", "lunch", "unsupported", "dinner")) == "晚餐、午餐")
    check(recipeMealSlotsLabel(emptyList()) == "餐次未填写")
    val recipe = PrivateRecipe("id", "示例", null, null, emptyList(), 2, null, listOf(confirmed), emptyList(), null, null, "", "")
    check(recipeDifficultyLabel(recipe.difficulty) == "未填写")
    check(recipe.canPurchase)
    check(!recipe.copy(servings = null).canPurchase)
    check(!recipe.copy(ingredients = listOf(confirmed, salt)).canPurchase)
    check(!recipe.copy(ingredients = listOf(confirmed.copy(unit = null))).canPurchase)

    val source = ImportedRecipeSource("https://example.org/recipe", "示例", null, null, null)
    val editor = RecipeEditorState(
        null, "番茄炒蛋", "家常", "2", "10", listOf(IngredientInput("鸡蛋", "2", "个")),
        listOf(ImportedStepDraft("炒熟", null)), source, null, emptyList(),
        // Both replace and remove use the same two-step save transaction. Use the
        // URI-free change here so this check also runs on a JVM without Android.
        RecipePhotoChange.Remove,
    )
    check(editor.imported && editor.confirmed().source == source)
    val structured = editor.copy(
        source = null, difficulty = "medium", mealSlots = listOf("lunch", "dinner"),
        steps = listOf(ImportedStepDraft(" 洋葱切丝 ", " 准备食材 "), ImportedStepDraft("炒熟", "   ")),
    ).confirmed()
    check(structured.difficulty == "medium" && structured.mealSlots == listOf("lunch", "dinner"))
    check(structured.steps == listOf(ImportedStepDraft(" 洋葱切丝 ", "准备食材"), ImportedStepDraft("炒熟", null)))
    check(runCatching { editor.copy(steps = listOf(ImportedStepDraft("炒熟", "x".repeat(61)))).confirmed() }.isFailure)
    check(runCatching { editor.copy(difficulty = "expert").confirmed() }.isFailure)
    check(runCatching { editor.copy(mealSlots = listOf("brunch")).confirmed() }.isFailure)
    val photoDraft = RecipePhotoDraft(editor.copy(photoChange = null))
    val removeDraft = photoDraft.copy(change = RecipePhotoChange.Remove)
    check(removeDraft.changed && photoDraft.editor.photoChange == null)
    check(removeDraft.applyTo(photoDraft.editor).photoChange == RecipePhotoChange.Remove)
    check(!removeDraft.copy(change = photoDraft.editor.photoChange).changed)
    check(runCatching { removeDraft.applyTo(photoDraft.editor.copy(name = "后来修改的文字")) }.isFailure)
    // Leaving the photo page drops only the staged copy; text and an earlier
    // acknowledged photo selection still belong to the editor.
    val withPreviousChoice = RecipePhotoDraft(editor)
    val cancelledChoice = withPreviousChoice.copy(change = null)
    check(cancelledChoice.changed && cancelledChoice.editor.name == editor.name)
    check(withPreviousChoice.editor == editor && withPreviousChoice.editor.photoChange == RecipePhotoChange.Remove)
    var saved: RecipeEditorState? = null
    val operations = mutableListOf<String>()
    val saveText: suspend (String?, ConfirmedRecipeDraft) -> String = { id, _ ->
        operations += if (id == null) "create" else "update:$id"
        "server-id"
    }
    val savePhoto: suspend (String, RecipePhotoChange) -> Unit = { id, _ ->
        operations += "photo:$id"
        if (operations.size == 2) error("模拟照片请求失败")
    }
    check(runCatching { editor.save(null, false, saveText, { saved = it }, savePhoto) }.isFailure)
    val retry = checkNotNull(saved)
    check(!retry.imported && retry.recipeId == "server-id")
    val acknowledged = retry.copy(photoChange = null)
    retry.save(acknowledged, true, saveText, { error("不应重复提交文字") }, savePhoto)
    check(operations == listOf("create", "photo:server-id", "photo:server-id"))
    retry.copy(name = "修改后").save(acknowledged, true, saveText, {}, savePhoto)
    check(operations.takeLast(2) == listOf("update:server-id", "photo:server-id"))
    operations.clear()
    check(runCatching {
        editor.save(null, false, { _, _ -> error("模拟文字请求失败") }, {}, savePhoto)
    }.isFailure)
    check(operations.isEmpty())
}
