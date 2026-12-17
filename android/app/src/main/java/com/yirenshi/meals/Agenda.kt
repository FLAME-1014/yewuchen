package com.yirenshi.meals

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

@Composable internal fun DayAgenda(vm: MealsViewModel, today: String, history: (String) -> Unit) {
    if (vm.loadingHealth.value || vm.healthError.value != null) return
    var open by rememberSaveable { mutableStateOf(false) }
    ContentCard {
        Text("今天的安排", style = MaterialTheme.typography.titleMedium)
        PlannerDayRows(vm, today)
        TextAction("周历、月历与重复事项", { open = true })
    }
    if (open) AgendaCalendar(vm, today, { open = false }, { open = false; history(it) })
}

@Composable private fun AgendaCalendar(vm: MealsViewModel, today: String, close: () -> Unit, history: (String) -> Unit) {
    var day by rememberSaveable { mutableStateOf(today) }
    var monthMode by rememberSaveable { mutableStateOf(false) }
    var review by rememberSaveable { mutableStateOf(false) }
    var reviewMonth by rememberSaveable { mutableStateOf(false) }
    val calendarDays = if (monthMode) plannerMonthDays(day) else plannerWeekDays(day)
    Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Column(Modifier.fillMaxSize()) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    TextAction("返回", close)
                    Column(Modifier.weight(1f).padding(start = 8.dp)) {
                        Text("生活计划", style = MaterialTheme.typography.titleLarge)
                        Text("按日期安排和回看日常", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                androidx.activity.compose.BackHandler(enabled = true, onBack = close)
                androidx.compose.foundation.lazy.LazyColumn(
                    Modifier.weight(1f).fillMaxWidth().imePadding(),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 20.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    item { ContentCard {
                        Row(Modifier.fillMaxWidth()) {
                            TextAction(if (monthMode) "周历" else "周历 ✓", { monthMode = false }, modifier = Modifier.weight(1f))
                            TextAction(if (monthMode) "月历 ✓" else "月历", { monthMode = true }, modifier = Modifier.weight(1f))
                            TextAction(if (review) "收起复盘" else "周月复盘", { review = !review }, modifier = Modifier.weight(1f))
                        }
                        Text("${calendarDays.first()} 至 ${calendarDays.last()}", style = MaterialTheme.typography.titleMedium)
                        Row(Modifier.fillMaxWidth()) {
                            val delta = if (monthMode) plannerMonthDelta(day, -1) else HealthDates.shift(day, -7)
                            val next = if (monthMode) plannerMonthDelta(day, 1) else HealthDates.shift(day, 7)
                            TextAction(if (monthMode) "上月" else "上周", { day = delta }, modifier = Modifier.weight(1f))
                            TextAction(if (monthMode) "下月" else "下周", { day = next }, modifier = Modifier.weight(1f))
                        }
                    } }
                    item { ContentCard {
                        Text(if (monthMode) "月历" else "本周", style = MaterialTheme.typography.titleMedium)
                        PlannerCalendarDates(vm.life.value, calendarDays, day) { day = it }
                    } }
                    if (review) item { PlannerReviewCard(vm.life.value, day, reviewMonth, { reviewMonth = !reviewMonth }) { target -> day = target } }
                    item { Text(day, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 8.dp)) }
                    item { ContentCard { PlannerSinglePlans(vm, day) } }
                    item { ContentCard { PlannerSeriesEditor(vm, day) } }
                    item { PlannerStateEditor(vm, day) }
                    item { TextAction("查看当天健康记录", { history(day) }, modifier = Modifier.fillMaxWidth()) }
                }
                PlannerUndoBar(vm)
            }
        }
    }
}

internal fun plannerMonthDelta(day: String, delta: Int): String {
    val first = "${day.take(7)}-01"
    return generateSequence(first) { current ->
        if (delta > 0) HealthDates.shift(plannerMonthDays(current).last(), 1)
        else HealthDates.shift("${current.take(7)}-01", -1).take(7) + "-01"
    }.drop(kotlin.math.abs(delta)).first()
}
