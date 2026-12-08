package com.yirenshi.meals

import java.math.BigDecimal

data class RecipeShareContent(val title: String, val text: String)

/** Formats the latest editable field values and every saved cooking step. */
fun ConfirmedRecipeDraft.shareContent(): RecipeShareContent {
    val lines = mutableListOf<String>()
    lines += name
    if (!category.isNullOrBlank()) lines += category
    if (servings != null) lines += "份量 · $servings 份"
    if (timeMinutes != null) lines += "用时 · $timeMinutes 分钟"
    lines += ""
    lines += "食材"
    ingredients.forEach { item -> lines += "• ${item.name} · ${formatIngredientQuantity(item)}" }
    if (steps.isNotEmpty()) {
        lines += ""
        lines += "做法"
        steps.forEachIndexed { index, step ->
            val section = step.section?.takeIf { it.isNotBlank() }?.let { "$it：" } ?: ""
            lines += "${index + 1}. $section${step.text}"
        }
    }
    source?.url?.takeIf { it.startsWith("http://") || it.startsWith("https://") }?.let {
        lines += ""
        lines += "来源 · $it"
    }
    return RecipeShareContent(name, lines.joinToString("\n"))
}

fun PrivateRecipe.shareContent(): RecipeShareContent = ConfirmedRecipeDraft(
    name = name,
    category = category,
    difficulty = difficulty,
    mealSlots = mealSlots,
    servings = servings,
    timeMinutes = timeMinutes,
    ingredients = ingredients,
    steps = steps,
    source = source,
).shareContent()

private fun formatIngredientQuantity(item: ImportedIngredientDraft): String {
    val quantity = item.quantity
    if (quantity != null) {
        val exact = quantity.stripTrailingZeros().toPlainString()
        val unit = item.unit?.takeIf { it.isNotBlank() }?.let { " $it" } ?: ""
        return "$exact$unit"
    }
    return if (item.pending) item.raw.takeIf { it.isNotBlank() } ?: "用量待确认" else "用量待确认"
}
