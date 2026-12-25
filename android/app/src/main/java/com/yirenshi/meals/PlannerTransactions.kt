package com.yirenshi.meals

internal data class PlannerDelta<T>(val key: String, val before: T?, val after: T?)
internal data class PlannerUndoToken(
    val id: String, val until: Long, val message: String,
    val plans: List<PlannerDelta<Plan>>,
    val series: List<PlannerDelta<LifeSeries>>,
    val occurrences: List<PlannerDelta<LifeOccurrence>>,
    val states: List<PlannerDelta<LifeState>>,
    val seriesContext: Map<String, LifeSeries?>,
    val occurrenceContext: Map<String, Set<LifeOccurrence>>,
    val meals: List<PlannerDelta<CookedMeal>> = emptyList(),
    val mealContext: Map<String, Set<CookedMeal>> = emptyMap(),
)

private fun occurrenceKey(row: LifeOccurrence) = "${row.seriesId.length}:${row.seriesId}${row.day}"

private fun <T> deltas(before: List<T>, after: List<T>, key: (T) -> String): List<PlannerDelta<T>> {
    val old = before.associateBy(key)
    val fresh = after.associateBy(key)
    return (old.keys + fresh.keys).mapNotNull { id ->
        if (old[id] == fresh[id]) null else PlannerDelta(id, old[id], fresh[id])
    }
}

internal fun plannerCreateUndo(before: LifeData, after: LifeData, message: String, now: Long): PlannerUndoToken? {
    val plans = deltas(before.plans, after.plans, Plan::id)
    val series = deltas(before.series, after.series, LifeSeries::id)
    val occurrences = deltas(before.occurrences, after.occurrences, ::occurrenceKey)
    val states = deltas(before.states, after.states, LifeState::day)
    val meals = deltas(before.meals, after.meals, CookedMeal::id)
    if (plans.isEmpty() && series.isEmpty() && occurrences.isEmpty() && states.isEmpty() && meals.isEmpty()) return null
    val changedSeries = series.map { it.key }.toSet()
    val dependencies = changedSeries + occurrences.mapNotNull { it.after?.seriesId ?: it.before?.seriesId }
    return PlannerUndoToken(
        freshId(), now + 8_000L, message, plans, series, occurrences, states,
        dependencies.associateWith { id -> after.series.find { it.id == id } },
        dependencies.associateWith { id -> after.occurrences.filter { it.seriesId == id }.toSet() },
        meals, meals.mapNotNull { it.before?.day ?: it.after?.day }.toSet().associateWith { day -> after.meals.filter { it.day == day }.toSet() },
    )
}

internal fun plannerRestoreUndo(current: LifeData, token: PlannerUndoToken, now: Long): LifeData {
    require(now < token.until) { "撤销时间已过，请重新查看记录" }
    token.mealContext.forEach { (day, expected) ->
        require(current.meals.filter { it.day == day }.toSet() == expected) { "当天餐次已变化，无法撤销；请查看历史" }
    }
    token.seriesContext.forEach { (id, expected) ->
        require(current.series.find { it.id == id } == expected) { "系列已发生变化，无法撤销这次操作" }
    }
    token.occurrenceContext.forEach { (id, expected) ->
        require(current.occurrences.filter { it.seriesId == id }.toSet() == expected) { "系列打卡已发生变化，无法撤销这次操作" }
    }
    fun <T> restore(rows: List<T>, changes: List<PlannerDelta<T>>, key: (T) -> String): List<T> {
        val byId = rows.associateBy(key)
        require(changes.all { byId[it.key] == it.after }) { "目标记录已发生变化，无法撤销这次操作" }
        val touched = changes.map { it.key }.toSet()
        return rows.filterNot { key(it) in touched } + changes.mapNotNull { it.before }
    }
    return current.copy(
        plans = restore(current.plans, token.plans, Plan::id),
        series = restore(current.series, token.series, LifeSeries::id),
        occurrences = restore(current.occurrences, token.occurrences, ::occurrenceKey),
        states = restore(current.states, token.states, LifeState::day),
        meals = restore(current.meals, token.meals, CookedMeal::id),
    ).also(LifeData::validate)
}

internal fun plannerCheckPlan(life: LifeData, id: String, expected: Plan?) {
    require(life.plans.find { it.id == id } == expected) { "计划已发生变化，请返回重新打开" }
}

internal fun plannerCheckState(life: LifeData, day: String, expected: LifeState?) {
    require(life.states.find { it.day == day } == expected) { "当天状态已发生变化，请返回重新打开" }
}

internal fun plannerCheckSeries(life: LifeData, id: String, expected: LifeSeries?, history: List<LifeOccurrence>) {
    require(life.series.find { it.id == id } == expected && life.occurrences.filter { it.seriesId == id }.toSet() == history.toSet()) {
        "系列或打卡记录已发生变化，请返回重新打开"
    }
}
