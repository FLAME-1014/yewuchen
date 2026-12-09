package com.yirenshi.meals

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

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
    AlertDialog(onDismissRequest = close, title = { Text("生活计划") }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row {
                TextAction(if (monthMode) "周历" else "周历 ✓", { monthMode = false })
                TextAction(if (monthMode) "月历 ✓" else "月历", { monthMode = true })
                TextAction(if (review) "收起复盘" else "周月复盘", { review = !review })
            }
            Text("${calendarDays.first()} 至 ${calendarDays.last()}")
            Row {
                val delta = if (monthMode) plannerMonthDelta(day, -1) else HealthDates.shift(day, -7)
                val next = if (monthMode) plannerMonthDelta(day, 1) else HealthDates.shift(day, 7)
                TextAction(if (monthMode) "上月" else "上周", { day = delta })
                TextAction(if (monthMode) "下月" else "下周", { day = next })
            }
            calendarDays.forEach { date ->
                val count = plannerAgenda(vm.life.value, date).size
                val stateMark = if (vm.life.value.states.any { it.day == date }) " · 有短记" else ""
                TextAction("$date · $count 项$stateMark", { day = date })
            }
            if (review) PlannerReviewCard(vm.life.value, day, reviewMonth, { reviewMonth = !reviewMonth }) { target -> day = target }
            Text(day, style = MaterialTheme.typography.titleMedium)
            PlanRows(vm, day)
            PlannerSeriesEditor(vm, day)
            PlannerStateEditor(vm, day)
            TextAction("查看当天记录", { history(day) })
        }
    }, confirmButton = { TextAction("关闭", close) })
}

@Composable private fun PlanRows(vm: MealsViewModel, day: String) {
    var edit by rememberSaveable { mutableStateOf<String?>(null) }
    var title by rememberSaveable { mutableStateOf("") }
    var date by rememberSaveable { mutableStateOf(day) }
    fun start(plan: Plan?) { edit = plan?.id ?: freshId(); title = plan?.title.orEmpty(); date = plan?.day ?: day }
    PlannerDayRows(vm, day)
    vm.life.value.plans.filter { it.day == day }.forEach { p -> TextAction("编辑「${p.title}」", { start(p) }) }
    TextAction("添加单次安排", { start(null) })
    edit?.let { id -> AlertDialog(onDismissRequest = { edit = null }, title = { Text("单次安排") }, text = {
        Column { OutlinedTextField(title, { title = it }, label = { Text("事项") }); OutlinedTextField(date, { date = it }, label = { Text("日期 YYYY-MM-DD") }) }
    }, confirmButton = { TextAction("保存", {
        val savedTitle = title.trim(); val savedDay = date
        vm.updateLife { s -> s.copy(plans = s.plans.filterNot { it.id == id } + Plan(id, savedDay, savedTitle, s.plans.find { it.id == id }?.done ?: false)) }; edit = null
    }, enabled = title.isNotBlank() && HealthDates.validDay(date)) }, dismissButton = { TextAction("取消", { edit = null }) }) }
}

private fun plannerMonthDelta(day: String, delta: Int): String {
    val first = "${day.take(7)}-01"
    return generateSequence(first) { current ->
        if (delta > 0) HealthDates.shift(plannerMonthDays(current).last(), 1)
        else HealthDates.shift("${current.take(7)}-01", -1).take(7) + "-01"
    }.drop(kotlin.math.abs(delta)).first()
}
