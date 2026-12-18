package com.yirenshi.meals

import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject

fun main() {
    var checks = 0
    fun verify(value: Boolean, message: String) { check(value) { message }; checks++ }
    fun rejects(message: String, action: () -> Unit) = verify(runCatching(action).isFailure, message)

    verify(mealReviewMinutes("") == null && mealReviewMinutes("  ") == null, "Skipping time keeps it unrecorded")
    verify(mealReviewMinutes("1") == 1 && mealReviewMinutes(" 025 ") == 25, "Positive whole minutes are accepted")
    verify(mealReviewMinutes(Int.MAX_VALUE.toString()) == Int.MAX_VALUE, "The positive Int boundary is accepted")
    listOf("0", "00", "-1", "+1", "1.5", "1e2", "2 分钟", "1 2", "2147483648").forEach { value ->
        rejects("Invalid minute input must fail: $value") { mealReviewMinutes(value) }
    }

    // Both health-journal.json and v3/v4 backup envelopes use this same HealthStorage payload decoder.
    val oldPayload = """{"goals":{"waterMl":2000,"sleepMinutes":480,"workoutMinutes":30},"entries":[],"life":{"meals":[{"id":"old-meal","day":"2026-12-18","dishes":["番茄炒蛋","青菜"]}]}}"""
    val old = decodeJournalPayload(oldPayload)
    val meal = old.life.meals.single()
    verify(meal.actualMinutes == null && meal.rating == null, "Missing review fields in an old journal decode as unrecorded")
    verify(meal.reviewSummary == "实际用时 未记录 · 口味 未记录", "Older meals display both unrecorded values")
    val encodedOld = encodeJournalPayload(old)
    val savedOldMeal = journalJson.parseToJsonElement(encodedOld).jsonObject.getValue("life").jsonObject
        .getValue("meals").jsonArray.single().jsonObject
    verify("actualMinutes" !in savedOldMeal && "rating" !in savedOldMeal, "Skipping review omits both optional JSON fields")
    verify(decodeJournalPayload(encodedOld) == old, "An old journal survives a save and reload without review defaults")
    verify(old.life.withMealReview(meal, "", null) == old.life, "An untouched review makes no change to the life journal")

    val other = CookedMeal("other", meal.day, listOf("汤"))
    val life = old.life.copy(meals = listOf(meal, other))
    val reviewedLife = life.withMealReview(meal, "25", 4)
    val reviewedMeal = reviewedLife.meals.first()
    val reviewed = old.copy(life = reviewedLife)
    verify(reviewedMeal == meal.copy(actualMinutes = 25, rating = 4), "Only the chosen time and score are applied")
    verify(reviewedLife.meals.size == 2 && reviewedLife.meals.last() == other, "Reviewing updates the original meal and preserves other meals")
    verify(reviewedMeal.reviewSummary == "实际用时 25 分钟 · 口味 4/5 分", "Completion and history share recorded values")
    verify(decodeJournalPayload(encodeJournalPayload(reviewed)) == reviewed, "Recorded review values survive HealthStorage payload encoding")
    verify(life.withMealReview(meal, "25", null).meals.first().rating == null, "Time can be saved without a score")
    verify(life.withMealReview(meal, "", 5).meals.first().actualMinutes == null, "A score can be saved without a time")
    verify(reviewedLife.withMealReview(reviewedMeal, "", null) == life, "Clearing both chosen values returns to unrecorded")
    listOf(null, 1, 5).forEach { score ->
        verify(runCatching { life.withMealReview(meal, "1", score).validate() }.isSuccess, "Optional score and inclusive bounds are accepted")
    }
    listOf(0, -1, 6).forEach { score ->
        rejects("Invalid scores cannot be saved") { life.withMealReview(meal, "1", score) }
        rejects("Invalid scores cannot be encoded in a backup") { encodeJournalPayload(old.copy(life = LifeData(meals = listOf(meal.copy(rating = score))))) }
    }
    listOf(0, -1).forEach { minutes ->
        rejects("Invalid minutes cannot be encoded in a backup") { encodeJournalPayload(old.copy(life = LifeData(meals = listOf(meal.copy(actualMinutes = minutes))))) }
    }
    rejects("A stale review must not overwrite a newer save") { reviewedLife.withMealReview(meal, "30", 3) }
    rejects("A removed meal must not be recreated by saving a review") { LifeData().withMealReview(meal, "30", 3) }

    fun payloadWith(fields: String) = oldPayload.replace("\"dishes\":", "$fields,\"dishes\":")
    verify(decodeJournalPayload(payloadWith("\"actualMinutes\":null,\"rating\":null")) == old, "Explicit nulls also remain compatible")
    verify(decodeJournalPayload(payloadWith("\"actualMinutes\":12")).life.meals.single() == meal.copy(actualMinutes = 12), "A missing score is independent of recorded time")
    verify(decodeJournalPayload(payloadWith("\"rating\":1")).life.meals.single() == meal.copy(rating = 1), "A missing time is independent of a score")
    listOf("\"actualMinutes\":0", "\"actualMinutes\":-1", "\"actualMinutes\":1.5", "\"rating\":0", "\"rating\":6", "\"rating\":2.5").forEach { fields ->
        rejects("Invalid JSON review value must fail: $fields") { decodeJournalPayload(payloadWith(fields)) }
    }
    println("$checks meal review and legacy journal compatibility assertions passed")
}
