package com.yirenshi.meals

internal fun mealReviewMinutes(text: String): Int? {
    val value = text.trim()
    if (value.isEmpty()) return null
    val minutes = value.takeIf { it.all { digit -> digit in '0'..'9' } }?.toIntOrNull()
    require(minutes != null && minutes > 0) { "实际用时须为正整数分钟" }
    return minutes
}

internal fun CookedMeal.validateReview() {
    require(actualMinutes == null || actualMinutes > 0) { "实际用时须为正整数分钟" }
    require(rating == null || rating in 1..5) { "口味评分须为 1–5 分，也可不评分" }
}

internal fun LifeData.withMealReview(expected: CookedMeal, minutes: String, rating: Int?): LifeData {
    require(meals.firstOrNull { it.id == expected.id } == expected) { "这餐记录已变化，请重新查看" }
    val reviewed = expected.copy(actualMinutes = mealReviewMinutes(minutes), rating = rating).also(CookedMeal::validateReview)
    return copy(meals = meals.map { if (it.id == expected.id) reviewed else it })
}

internal val CookedMeal.reviewSummary: String
    get() = "实际用时 ${actualMinutes?.let { "$it 分钟" } ?: "未记录"} · 口味 ${rating?.let { "$it/5 分" } ?: "未记录"}"
