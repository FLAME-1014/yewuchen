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

internal fun CookedMeal.validateMealPhoto() {
    require((photoId == null) == (photoMime == null)) { "照片编号与类型须同时提供" }
    require(photoId == null || photoId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) { "照片编号无效" }
    require(photoMime == null || photoMime in setOf("image/jpeg", "image/png", "image/webp")) { "照片类型无效" }
    require(!photoUnavailable || photoId != null) { "无照片餐次不能标记附件不可用" }
}

internal fun LifeData.withMealReview(expected: CookedMeal, minutes: String, rating: Int?): LifeData {
    require(expected.selfCooked) { "快捷补记不是自炊餐，不能填写自炊回顾" }
    require(meals.firstOrNull { it.id == expected.id } == expected) { "这餐记录已变化，请重新查看" }
    val reviewed = expected.copy(actualMinutes = mealReviewMinutes(minutes), rating = rating).also(CookedMeal::validateReview)
    return copy(meals = meals.map { if (it.id == expected.id) reviewed else it })
}

internal val CookedMeal.reviewSummary: String
    get() = "实际用时 ${actualMinutes?.let { "$it 分钟" } ?: "未记录"} · 口味 ${rating?.let { "$it/5 分" } ?: "未记录"}"
