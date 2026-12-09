package com.yirenshi.meals

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

private val weekdayLabels = listOf("一", "二", "三", "四", "五", "六", "日")

@Composable
internal fun PlannerDayRows(vm: MealsViewModel, day: String) {
    val life = vm.life.value
    val items = plannerAgenda(life, day)
    var movingSeriesId by rememberSaveable { mutableStateOf<String?>(null) }
    var moveDay by rememberSaveable { mutableStateOf(HealthDates.shift(day, 1)) }
    var moveError by rememberSaveable { mutableStateOf<String?>(null) }
    if (items.isEmpty()) Text("当天没有安排")
    items.forEach { item ->
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(item.title, style = MaterialTheme.typography.bodyLarge)
            if (item.seriesId == null) {
                Text("单次计划 · ${if (item.status == "done") "已完成" else "待完成"}", style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row {
                    TextAction(if (item.status == "done") "撤销完成" else "完成", {
                        vm.updateLife { state -> state.copy(plans = state.plans.map { plan ->
                            if (plan.id == item.id) plan.copy(done = !plan.done) else plan
                        }) }
                    })
                    TextAction("删除", { vm.updateLife { state -> state.copy(plans = state.plans.filterNot { it.id == item.id }) } })
                }
            } else {
                Text("${if (item.kind == "habit") "习惯" else "重复计划"} · ${plannerStatusLabel(item.status)}",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row {
                    TextAction(if (item.status == "done") "撤销完成" else "完成", {
                        vm.updateLife { state -> plannerSetOccurrence(state, item.seriesId, day,
                            if (item.status == "done") "pending" else "done") }
                    })
                    TextAction(if (item.status == "skipped") "撤销跳过" else "跳过", {
                        vm.updateLife { state -> plannerSetOccurrence(state, item.seriesId, day,
                            if (item.status == "skipped") "pending" else "skipped") }
                    })
                    TextAction("单次改期", {
                        movingSeriesId = item.seriesId
                        moveDay = HealthDates.shift(day, 1)
                        moveError = null
                    })
                }
            }
        }
    }
    movingSeriesId?.let { seriesId ->
        AlertDialog(
            onDismissRequest = { movingSeriesId = null },
            title = { Text("单次改期") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("原日期 $day 会记为跳过，新日期会生成一条单次计划。")
                    OutlinedTextField(moveDay, { moveDay = it }, label = { Text("新日期 YYYY-MM-DD") })
                    moveError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                TextAction("确认改期", {
                    vm.updateLife { state -> plannerMoveOnce(state, seriesId, day, moveDay) }
                    movingSeriesId = null
                }, enabled = HealthDates.validDay(moveDay) && moveDay != day)
            },
            dismissButton = { TextAction("取消", { movingSeriesId = null }) },
        )
    }
}

@Composable
internal fun PlannerSeriesEditor(vm: MealsViewModel, selectedDay: String) {
    var editingId by rememberSaveable { mutableStateOf<String?>(null) }
    var title by rememberSaveable { mutableStateOf("") }
    var kind by rememberSaveable { mutableStateOf("plan") }
    var startDay by rememberSaveable { mutableStateOf(selectedDay) }
    var endDay by rememberSaveable { mutableStateOf("") }
    var weekdaySelection by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val weekdays = weekdaySelection.split(',').mapNotNull(String::toIntOrNull).distinct().sorted()

    fun open(series: LifeSeries?) {
        editingId = series?.id ?: ""
        title = series?.title.orEmpty()
        kind = series?.kind ?: "plan"
        startDay = series?.startDay ?: selectedDay
        endDay = series?.endDay.orEmpty()
        weekdaySelection = series?.weekdays.orEmpty().joinToString(",")
        error = null
    }

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        vm.life.value.series.sortedBy { it.title }.forEach { series ->
            val historyCount = vm.life.value.occurrences.count { it.seriesId == series.id }
            Text("${series.title} · ${if (series.kind == "habit") "习惯" else "计划"} · ${series.weekdays.joinToString("、")}")
            Row {
                TextAction("编辑系列", { open(series) })
                if (historyCount == 0) {
                    TextAction("删除系列", { vm.updateLife { plannerRemoveSeries(it, series.id) } })
                } else {
                    Text("已有 $historyCount 条历史，编辑结束日期可停止后续安排", style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        TextAction("新建重复事项", { open(null) })
    }

    editingId?.let { id ->
        AlertDialog(
            onDismissRequest = { editingId = null },
            title = { Text(if (id.isEmpty()) "新建重复事项" else "编辑重复事项") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(title, { title = it }, label = { Text("标题") }, modifier = Modifier.fillMaxWidth())
                    Row {
                        TextAction(if (kind == "plan") "计划 ✓" else "计划", { kind = "plan" })
                        TextAction(if (kind == "habit") "习惯 ✓" else "习惯", { kind = "habit" })
                    }
                    OutlinedTextField(startDay, { startDay = it }, label = { Text("开始日期 YYYY-MM-DD") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(endDay, { endDay = it }, label = { Text("结束日期，可留空") }, modifier = Modifier.fillMaxWidth())
                    Text("重复星期", style = MaterialTheme.typography.bodyMedium)
                    Row {
                        weekdayLabels.forEachIndexed { index, label ->
                            val value = index + 1
                            TextAction(if (value in weekdays) "$label ✓" else label, {
                                weekdaySelection = (if (value in weekdays) weekdays - value else weekdays + value).sorted().joinToString(",")
                            })
                        }
                    }
                    TextAction(if (weekdays.size == 7) "每日 ✓" else "设为每日", { weekdaySelection = (1..7).joinToString(",") })
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                TextAction("保存", {
                    val candidate = LifeSeries(
                        id = id.ifEmpty(::freshId), title = title.trim(), kind = kind, startDay = startDay,
                        endDay = endDay, weekdays = weekdays,
                    )
                    val failure = runCatching { plannerSaveSeries(vm.life.value, candidate) }
                        .exceptionOrNull()
                    if (failure == null) {
                        vm.updateLife { plannerSaveSeries(it, candidate) }
                        editingId = null
                    } else error = failure.message ?: "请核对标题、日期和重复星期"
                }, enabled = title.isNotBlank() && HealthDates.validDay(startDay) && weekdays.isNotEmpty() &&
                    (endDay.isEmpty() || HealthDates.validDay(endDay) && endDay >= startDay))
            },
            dismissButton = { TextAction("取消", { editingId = null }) },
        )
    }
}

@Composable
internal fun PlannerStateEditor(vm: MealsViewModel, day: String) {
    val saved = vm.life.value.states.find { it.day == day }
    var mood by rememberSaveable(day) { mutableStateOf(saved?.mood ?: 0) }
    var energy by rememberSaveable(day) { mutableStateOf(saved?.energy ?: 0) }
    var note by rememberSaveable(day) { mutableStateOf(saved?.note.orEmpty()) }
    LaunchedEffect(day, saved) {
        mood = saved?.mood ?: 0
        energy = saved?.energy ?: 0
        note = saved?.note.orEmpty()
    }
    ContentCard {
        Text("心情、精力与短记", style = MaterialTheme.typography.titleMedium)
        PlannerScoreRow("心情", mood) { mood = it }
        PlannerScoreRow("精力", energy) { energy = it }
        OutlinedTextField(note, { note = it }, label = { Text("当天短记") }, modifier = Modifier.fillMaxWidth())
        Row {
            TextAction("保存", {
                vm.updateLife { plannerSaveState(it, LifeState(day, mood.takeIf { it > 0 }, energy.takeIf { it > 0 }, note.trim())) }
            }, enabled = mood > 0 || energy > 0 || note.isNotBlank())
            if (saved != null) TextAction("删除", { vm.updateLife { plannerDeleteState(it, day) } })
        }
    }
}

@Composable
private fun PlannerScoreRow(label: String, value: Int, update: (Int) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row {
            (1..5).forEach { score -> TextAction(if (score == value) "$score ✓" else "$score", { update(score) }) }
            if (value > 0) TextAction("清空", { update(0) })
        }
    }
}

@Composable
internal fun PlannerReviewCard(life: LifeData, day: String, month: Boolean, onToggle: () -> Unit, onDay: (String) -> Unit) {
    val review = plannerReview(life, day, month)
    ContentCard {
        Row(Modifier.fillMaxWidth()) {
            Text(if (month) "本月生活复盘" else "本周生活复盘", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            TextAction(if (month) "切换到周" else "切换到月", onToggle)
        }
        Text("${review.firstDay} 至 ${review.lastDay}")
        Text("完成计划 ${review.completedPlans} 项 · 完成习惯 ${review.completedHabits} 次 · 跳过 ${review.skipped} 次")
        Text("状态记录 ${review.stateDays} 天 · 平均心情 ${review.averageMood?.let { "%.1f".format(it) } ?: "—"} · 平均精力 ${review.averageEnergy?.let { "%.1f".format(it) } ?: "—"}")
        review.days.filter { target ->
            plannerAgenda(life, target).isNotEmpty() || life.states.any { it.day == target }
        }.forEach { target -> TextAction("$target · 查看明细", { onDay(target) }) }
    }
}

private fun plannerStatusLabel(status: String): String = when (status) {
    "done" -> "已完成"
    "skipped" -> "已跳过"
    else -> "待完成"
}
