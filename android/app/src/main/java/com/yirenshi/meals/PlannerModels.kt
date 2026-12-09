package com.yirenshi.meals

import java.util.Calendar
import java.util.GregorianCalendar
import java.util.Locale

internal data class PlannerItem(
    val id: String,
    val day: String,
    val title: String,
    val kind: String,
    val seriesId: String? = null,
    val status: String,
)

internal data class PlannerReview(
    val firstDay: String,
    val lastDay: String,
    val days: List<String>,
    val completedPlans: Int,
    val completedHabits: Int,
    val skipped: Int,
    val stateDays: Int,
    val averageMood: Float?,
    val averageEnergy: Float?,
)

internal fun plannerIsoWeekday(day: String): Int {
    require(HealthDates.validDay(day))
    val calendar = GregorianCalendar(Locale.ROOT).apply {
        clear()
        isLenient = false
        set(day.substring(0, 4).toInt(), day.substring(5, 7).toInt() - 1, day.substring(8).toInt(), 12, 0)
        timeInMillis
    }
    return (calendar.get(Calendar.DAY_OF_WEEK) + 5) % 7 + 1
}

internal fun plannerSeriesOccurs(series: LifeSeries, day: String): Boolean =
    HealthDates.validDay(day) && day >= series.startDay &&
        (series.endDay.isEmpty() || day <= series.endDay) && plannerIsoWeekday(day) in series.weekdays

internal fun plannerAgenda(life: LifeData, day: String): List<PlannerItem> {
    if (!HealthDates.validDay(day)) return emptyList()
    val plans = life.plans.filter { it.day == day }.map { plan ->
        PlannerItem(plan.id, day, plan.title, "plan", status = if (plan.done) "done" else "pending")
    }
    val recurring = life.series.filter { plannerSeriesOccurs(it, day) }.map { series ->
        val occurrence = life.occurrences.find { it.seriesId == series.id && it.day == day }
        PlannerItem("${series.id}:$day", day, series.title, series.kind, series.id, occurrence?.status ?: "pending")
    }
    return plans + recurring
}

internal fun plannerSetOccurrence(life: LifeData, seriesId: String, day: String, status: String): LifeData {
    require(status in setOf("pending", "done", "skipped"))
    val series = life.series.firstOrNull { it.id == seriesId } ?: error("重复事项不存在")
    require(plannerSeriesOccurs(series, day)) { "这个日期不在系列安排内" }
    val remaining = life.occurrences.filterNot { it.seriesId == seriesId && it.day == day }
    return life.copy(occurrences = if (status == "pending") remaining else remaining + LifeOccurrence(seriesId, day, status))
        .also(LifeData::validate)
}

internal fun plannerMoveOnce(life: LifeData, seriesId: String, day: String, targetDay: String): LifeData {
    require(HealthDates.validDay(targetDay) && targetDay != day) { "请选择另一个有效日期" }
    val series = life.series.firstOrNull { it.id == seriesId } ?: error("重复事项不存在")
    val skipped = plannerSetOccurrence(life, seriesId, day, "skipped")
    return skipped.copy(plans = skipped.plans + Plan(freshId(), targetDay, series.title, false)).also(LifeData::validate)
}

internal fun plannerSaveSeries(life: LifeData, series: LifeSeries): LifeData {
    val candidate = life.copy(series = life.series.filterNot { it.id == series.id } + series)
    require(candidate.occurrences.none { it.seriesId == series.id && !plannerSeriesOccurs(series, it.day) }) {
        "已有完成或跳过记录不在新规则内，请保留覆盖这些日期的规则"
    }
    candidate.validate()
    return candidate
}

internal fun plannerRemoveSeries(life: LifeData, seriesId: String): LifeData {
    val history = life.occurrences.filter { it.seriesId == seriesId }
    require(history.isEmpty()) { "这个系列已有完成或跳过历史，请先设置结束日期来保留历史" }
    return life.copy(series = life.series.filterNot { it.id == seriesId }).also(LifeData::validate)
}

internal fun plannerSaveState(life: LifeData, state: LifeState): LifeData {
    require(state.mood != null || state.energy != null || state.note.isNotBlank()) { "请填写心情、精力或短记中的一项" }
    return life.copy(states = life.states.filterNot { it.day == state.day } + state).also(LifeData::validate)
}

internal fun plannerDeleteState(life: LifeData, day: String): LifeData =
    life.copy(states = life.states.filterNot { it.day == day }).also(LifeData::validate)

internal fun plannerWeekDays(day: String): List<String> {
    val monday = HealthDates.monday(day)
    return (0..6).map { HealthDates.shift(monday, it) }
}

internal fun plannerMonthDays(day: String): List<String> {
    require(HealthDates.validDay(day))
    val first = "${day.take(7)}-01"
    val nextMonth = GregorianCalendar(Locale.ROOT).apply {
        clear()
        set(first.substring(0, 4).toInt(), first.substring(5, 7).toInt() - 1, 1, 12, 0)
        add(Calendar.MONTH, 1)
    }
    val next = String.format(Locale.ROOT, "%04d-%02d-01", nextMonth.get(Calendar.YEAR), nextMonth.get(Calendar.MONTH) + 1)
    val days = mutableListOf<String>()
    var cursor = first
    while (cursor < next) {
        days += cursor
        cursor = HealthDates.shift(cursor, 1)
    }
    return days
}

internal fun plannerReview(life: LifeData, day: String, month: Boolean): PlannerReview {
    val days = if (month) plannerMonthDays(day) else plannerWeekDays(day)
    val agenda = days.flatMap { plannerAgenda(life, it) }
    val states = life.states.filter { it.day in days }
    val moods = states.mapNotNull { it.mood }
    val energies = states.mapNotNull { it.energy }
    return PlannerReview(
        firstDay = days.first(),
        lastDay = days.last(),
        days = days,
        completedPlans = agenda.count { it.kind == "plan" && it.status == "done" },
        completedHabits = agenda.count { it.kind == "habit" && it.status == "done" },
        skipped = agenda.count { it.status == "skipped" },
        stateDays = states.size,
        averageMood = moods.takeIf { it.isNotEmpty() }?.average()?.toFloat(),
        averageEnergy = energies.takeIf { it.isNotEmpty() }?.average()?.toFloat(),
    )
}
