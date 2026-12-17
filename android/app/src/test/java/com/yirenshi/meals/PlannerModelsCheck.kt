package com.yirenshi.meals

fun main() {
    val today = HealthDates.today()
    val tomorrow = HealthDates.shift(today, 1)
    val yesterday = HealthDates.shift(today, -1)
    val base = LifeData(
        plans = listOf(Plan("future-plan", tomorrow, "明天计划", false), Plan("past-plan", yesterday, "昨天计划", false)),
        series = listOf(LifeSeries("daily", "每日事项", "habit", yesterday, "", (1..7).toList())),
    )

    check(runCatching { plannerSaveState(base, LifeState(tomorrow, 3, null, "未来")) }.isFailure)
    check(runCatching { plannerSetPlanDone(base, "future-plan", true) }.isFailure)
    check(runCatching { plannerSetOccurrence(base, "daily", tomorrow, "done") }.isFailure)
    check(runCatching { plannerSetOccurrence(base, "daily", tomorrow, "skipped") }.isFailure)
    check(plannerSaveState(base, LifeState(today, 3, 2, "今天")).states.single().day == today)
    check(plannerSetPlanDone(base, "past-plan", true).plans.single { it.id == "past-plan" }.done)

    val rescheduled = plannerMoveOnce(base, "daily", yesterday, today)
    check(rescheduled.occurrences.single().let { it.day == yesterday && it.status == "skipped" })
    check(rescheduled.plans.any { it.day == today && it.title == "每日事项" && !it.done })
    val futureMoved = plannerMoveOnce(base, "daily", tomorrow, HealthDates.shift(tomorrow, 1))
    check(futureMoved.occurrences.single().let { it.day == tomorrow && it.status == "skipped" })
    check(plannerAgenda(futureMoved, tomorrow).single { it.seriesId == "daily" }.status == "skipped")
    check(runCatching { plannerSavePlan(base, base.plans.first().copy(done = true)) }.isFailure)
    check(plannerSavePlan(base, Plan("new", tomorrow, "明天的新安排", false)).plans.size == 3)
    val historicalInvalid = base.copy(
        states = listOf(LifeState(tomorrow, 5, 4, "旧版本未来资料")),
        occurrences = listOf(LifeOccurrence("daily", tomorrow, "done")),
    ).also(LifeData::validate)
    val review = plannerReview(historicalInvalid, tomorrow, false)
    check(review.stateDays == 0 && review.completedHabits == 0 && review.completedPlans == 0)
    check(plannerSetOccurrence(historicalInvalid, "daily", tomorrow, "pending").occurrences.isEmpty())
    println("14 planner date-boundary assertions passed")
}
