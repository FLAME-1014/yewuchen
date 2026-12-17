package com.yirenshi.meals

fun main() {
    var checks = 0
    fun verify(condition: Boolean) { check(condition); checks++ }
    fun rejected(action: () -> Unit) { verify(runCatching(action).isFailure) }
    val day = HealthDates.today()
    val yesterday = HealthDates.shift(day, -1)
    val tomorrow = HealthDates.shift(day, 1)
    val single = Plan("single", day, "原计划", false)
    val independent = Plan("moved", tomorrow, "独立改期", false)
    val series = LifeSeries("series", "习惯", "habit", yesterday, "", (1..7).toList())
    val history = listOf(LifeOccurrence(series.id, yesterday, "done"), LifeOccurrence(series.id, day, "skipped"))
    val base = LifeData(plans = listOf(single, independent), series = listOf(series), occurrences = history,
        favorites = setOf("tomato-noodle"), states = listOf(LifeState(day, 3, null, "原短记")))
    base.validate()
    val deleted = plannerRemoveSeries(base, series.id)
    verify(deleted.series.isEmpty() && deleted.occurrences.isEmpty())
    verify(deleted.plans == base.plans && deleted.states == base.states && deleted.favorites == base.favorites)
    val token = requireNotNull(plannerCreateUndo(base, deleted, "删除系列", 1_000))
    verify(token.until == 9_000L)
    val restored = plannerRestoreUndo(deleted, token, 8_999)
    verify(restored.series == base.series && restored.occurrences.toSet() == base.occurrences.toSet())
    rejected { plannerRestoreUndo(deleted, token, 9_000) }
    rejected { plannerRestoreUndo(deleted.copy(series = listOf(series.copy(title = "新建同ID"))), token, 2_000) }
    val altered = deleted.copy(plans = deleted.plans + Plan("other", day, "别的计划", true), states = emptyList(), favorites = setOf("new"))
    val preserve = plannerRestoreUndo(altered, token, 2_000)
    verify(preserve.plans == altered.plans && preserve.states.isEmpty() && preserve.favorites == altered.favorites)
    verify(preserve.plans.any { it.id == independent.id })
    rejected { plannerCheckSeries(base, series.id, series, emptyList()) }
    rejected { plannerCheckSeries(base, series.id, series.copy(title = "过时标题"), history) }
    val movedForConflict = plannerMoveOnce(base.copy(occurrences = history.filterNot { it.day == day }), series.id, day, tomorrow)
    val moveToken = requireNotNull(plannerCreateUndo(base.copy(occurrences = history.filterNot { it.day == day }), movedForConflict, "改期", 1_000))
    rejected { plannerRestoreUndo(movedForConflict.copy(occurrences = movedForConflict.occurrences + LifeOccurrence(series.id, tomorrow, "skipped")), moveToken, 2_000) }
    rejected { plannerCheckPlan(base, single.id, single.copy(done = true)) }
    rejected { plannerCheckState(base, day, null) }
    val removedPlan = base.copy(plans = base.plans.filterNot { it.id == single.id })
    val planUndo = requireNotNull(plannerCreateUndo(base, removedPlan, "删除单次", 1_000))
    val otherHealthData = removedPlan.copy(basket = Basket(publicPicks = mapOf("onion-egg" to 1)), states = listOf(LifeState(day, 5, 4, "新短记")))
    val restorePlan = plannerRestoreUndo(otherHealthData, planUndo, 2_000)
    verify(restorePlan.plans.toSet() == base.plans.toSet())
    verify(restorePlan.basket == otherHealthData.basket && restorePlan.states == otherHealthData.states)
    rejected { plannerRestoreUndo(removedPlan.copy(plans = removedPlan.plans + single.copy(title = "重新创建")), planUndo, 2_000) }
    val editedSeries = plannerSaveSeries(base, series.copy(title = "编辑标题"))
    val editUndo = requireNotNull(plannerCreateUndo(base, editedSeries, "改系列", 1_000))
    rejected { plannerRestoreUndo(editedSeries.copy(occurrences = history + LifeOccurrence(series.id, tomorrow, "skipped")), editUndo, 2_000) }
    rejected { plannerSaveSeries(base, series.copy(startDay = day)) }
    rejected { plannerSaveSeries(base, series.copy(weekdays = listOf(plannerIsoWeekday(tomorrow)))) }
    val changedState = plannerSaveState(base, LifeState(day, 4, 2, "新记录"))
    val stateUndo = requireNotNull(plannerCreateUndo(base, changedState, "状态", 1_000))
    rejected { plannerRestoreUndo(changedState.copy(states = listOf(LifeState(day, 1, null, "其他修改"))), stateUndo, 2_000) }
    verify(plannerRestoreUndo(changedState.copy(plans = emptyList()), stateUndo, 2_000).plans.isEmpty())
    val pending = base.copy(occurrences = history.filterNot { it.day == day })
    val moved = plannerMoveOnce(pending, series.id, day, tomorrow)
    val moveUndo = requireNotNull(plannerCreateUndo(pending, moved, "改期", 1_000))
    verify(moved.plans.count { it.day == tomorrow } == 2)
    verify(plannerRestoreUndo(moved, moveUndo, 2_000).plans.toSet() == pending.plans.toSet())
    verify(plannerRestoreUndo(moved, moveUndo, 2_000).occurrences.toSet() == pending.occurrences.toSet())
    verify(plannerCreateUndo(base, base.copy(favorites = emptySet()), "无生活变化", 1_000) == null)
    println("$checks planner transaction/undo assertions passed")
}
