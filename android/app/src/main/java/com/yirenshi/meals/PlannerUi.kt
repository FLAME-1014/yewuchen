package com.yirenshi.meals

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun PlannerDayRows(vm: MealsViewModel, day: String, filter: String = "all") {
    val life = vm.life.value
    val items = plannerAgenda(life, day).filter { filter == "all" || it.kind == filter }
    val canRecord = day <= HealthDates.today()
    var deletePlan by rememberSaveable { mutableStateOf("") }
    var moving by rememberSaveable { mutableStateOf("") }
    var moveDay by rememberSaveable { mutableStateOf(day) }
    var moveOrigin by rememberSaveable { mutableStateOf(day) }
    if (items.isEmpty()) Text("当天没有安排")
    items.forEach { item ->
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(item.title, style = MaterialTheme.typography.bodyLarge)
            Text((if (item.seriesId == null) "单次计划" else if (item.kind == "habit") "习惯" else "重复计划") + " · " + plannerStatusLabel(item.status), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                TextAction(if (item.status == "done") "撤销完成" else "完成", {
                    val expectedPlan = life.plans.find { it.id == item.id }
                    val expectedSeries = life.series.find { it.id == item.seriesId }
                    vm.updatePlanner(if (item.status == "done") "已撤销一次完成" else "已完成这一次") { current ->
                        if (item.seriesId == null) {
                            plannerCheckPlan(current, item.id, expectedPlan)
                            plannerSetPlanDone(current, item.id, item.status != "done")
                        } else {
                            require(current.series.find { it.id == item.seriesId } == expectedSeries && plannerAgenda(current, day).any { it.id == item.id && it.status == item.status }) { "这次安排已变化，请重新查看" }
                            plannerSetOccurrence(current, item.seriesId, day, if (item.status == "done") "pending" else "done")
                        }
                    }
                }, enabled = canRecord || item.status == "done")
                if (item.seriesId == null) TextAction("删除", {
                    life.plans.find { it.id == item.id }?.let { deletePlan = journalJson.encodeToString(Plan.serializer(), it) }
                }) else {
                    TextAction(if (item.status == "skipped") "撤销跳过" else "跳过", {
                        val expectedSeries = life.series.find { it.id == item.seriesId }
                        vm.updatePlanner(if (item.status == "skipped") "已恢复一次待办" else "已跳过这一次") { current ->
                            require(current.series.find { it.id == item.seriesId } == expectedSeries && plannerAgenda(current, day).any { it.id == item.id && it.status == item.status }) { "这次安排已变化，请重新查看" }
                            plannerSetOccurrence(current, item.seriesId, day, if (item.status == "skipped") "pending" else "skipped")
                        }
                    }, enabled = canRecord || item.status == "skipped")
                    TextAction("单次改期", {
                        life.series.find { it.id == item.seriesId }?.let {
                            moving = journalJson.encodeToString(LifeSeries.serializer(), it); moveOrigin = day; moveDay = HealthDates.shift(day, 1)
                        }
                    }, enabled = item.status == "pending")
                }
            }
        }
    }
    if (deletePlan.isNotEmpty()) {
        val expected = journalJson.decodeFromString(Plan.serializer(), deletePlan)
        PlannerDeleteDialog(vm, "删除单次安排？", "删除「" + expected.title + "」（" + expected.day + "），其他日期安排不受影响。", "单次安排已删除", { deletePlan = "" }) { current ->
            plannerCheckPlan(current, expected.id, expected)
            current.copy(plans = current.plans.filterNot { it.id == expected.id })
        }
    }
    if (moving.isNotEmpty()) {
        val expected = journalJson.decodeFromString(LifeSeries.serializer(), moving)
        PlannerFormDialog(vm, "单次改期", moveDay != HealthDates.shift(moveOrigin, 1), HealthDates.validDay(moveDay) && moveDay != moveOrigin,
            { moving = "" }, "确认改期", save = {
                val target = moveDay
                vm.changePlanner("这一次已改期") { current ->
                    require(current.series.find { it.id == expected.id } == expected) { "系列已变化，请返回重新打开" }
                    plannerMoveOnce(current, expected.id, moveOrigin, target)
                }
            }) {
            Text("原日期 " + moveOrigin + " 会记为跳过，新日期生成独立单次计划。其他重复日期不变。")
            PlannerDateAction("选择新日期", moveDay, { moveDay = it })
        }
    }
}

@Composable
internal fun PlannerSeriesEditor(vm: MealsViewModel, selectedDay: String) {
    var editingId by rememberSaveable { mutableStateOf<String?>(null) }
    var editSession by rememberSaveable { mutableStateOf("") }
    var baseline by rememberSaveable { mutableStateOf("") }
    var deleting by rememberSaveable { mutableStateOf("") }
    fun snapshot(series: LifeSeries) = journalJson.encodeToString(LifeData.serializer(), LifeData(series = listOf(series), occurrences = vm.life.value.occurrences.filter { it.seriesId == series.id }))
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        vm.life.value.series.sortedBy { it.title }.forEach { series ->
            val count = vm.life.value.occurrences.count { it.seriesId == series.id }
            Text(series.title + " · " + (if (series.kind == "habit") "习惯" else "计划"), style = MaterialTheme.typography.titleSmall)
            Text(if (series.weekdays.size == 7) "每天 · " + count + " 条打卡" else "周 " + series.weekdays.joinToString("、") + " · " + count + " 条打卡", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row {
                TextAction("编辑系列", { baseline = snapshot(series); editSession = freshId(); editingId = series.id })
                TextAction("删除系列", { deleting = snapshot(series) })
            }
        }
        TextAction("新建重复事项", { baseline = ""; editSession = freshId(); editingId = freshId() })
    }
    editingId?.let { id ->
        val old = baseline.takeIf(String::isNotEmpty)?.let { journalJson.decodeFromString(LifeData.serializer(), it) }
        val expected = old?.series?.single()
        var title by rememberSaveable(editSession) { mutableStateOf(expected?.title.orEmpty()) }
        var kind by rememberSaveable(editSession) { mutableStateOf(expected?.kind ?: "plan") }
        var start by rememberSaveable(editSession) { mutableStateOf(expected?.startDay ?: selectedDay) }
        var end by rememberSaveable(editSession) { mutableStateOf(expected?.endDay.orEmpty()) }
        var selected by rememberSaveable(editSession) { mutableStateOf(expected?.weekdays.orEmpty().joinToString(",")) }
        val weekdays = selected.split(',').mapNotNull(String::toIntOrNull).distinct().sorted()
        val dirty = title != expected?.title.orEmpty() || kind != (expected?.kind ?: "plan") || start != (expected?.startDay ?: selectedDay) || end != expected?.endDay.orEmpty() || weekdays != expected?.weekdays.orEmpty().sorted()
        PlannerFormDialog(vm, if (expected == null) "新建重复事项" else "编辑重复事项", dirty,
            title.isNotBlank() && weekdays.isNotEmpty() && HealthDates.validDay(start) && (end.isEmpty() || HealthDates.validDay(end) && end >= start), { editingId = null }, save = {
                val candidate = LifeSeries(id, title.trim(), kind, start, end, weekdays)
                vm.changePlanner("重复系列已保存") { current ->
                    plannerCheckSeries(current, id, expected, old?.occurrences.orEmpty())
                    plannerSaveSeries(current, candidate)
                }
            }) {
            OutlinedTextField(title, { title = it }, label = { Text("标题") }, modifier = Modifier.fillMaxWidth())
            Row {
                FilterChip(kind == "plan", { kind = "plan" }, { Text("计划") }); Spacer(Modifier.width(8.dp))
                FilterChip(kind == "habit", { kind = "habit" }, { Text("习惯") })
            }
            PlannerDateAction("开始日期", start, { start = it }, enabled = expected == null)
            if (expected != null) Text("已有系列的开始日期保留。新规则须覆盖全部已完成和已跳过日期。", style = MaterialTheme.typography.bodySmall)
            PlannerDateAction("结束日期", end, { end = it }, { end = "" })
            Text("重复星期")
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf("一", "二", "三", "四", "五", "六", "日").forEachIndexed { index, label ->
                    val value = index + 1
                    FilterChip(value in weekdays, { selected = (if (value in weekdays) weekdays - value else weekdays + value).sorted().joinToString(",") }, { Text(label, maxLines = 1) }, modifier = Modifier.widthIn(min = 48.dp).heightIn(min = 48.dp))
                }
            }
            TextAction(if (weekdays.size == 7) "每日已选" else "设为每日", { selected = (1..7).joinToString(",") })
        }
    }
    if (deleting.isNotEmpty()) {
        val snapshot = journalJson.decodeFromString(LifeData.serializer(), deleting)
        val expected = snapshot.series.single()
        val done = snapshot.occurrences.count { it.status == "done" }
        val skipped = snapshot.occurrences.count { it.status == "skipped" }
        PlannerDeleteDialog(vm, "删除整个系列？", "将删除「" + expected.title + "」和 " + done + " 条完成、" + skipped + " 条跳过记录。独立改期的单次计划会保留。", "系列与打卡已删除", { deleting = "" }) { current ->
            plannerCheckSeries(current, expected.id, expected, snapshot.occurrences)
            plannerRemoveSeries(current, expected.id)
        }
    }
}

@Composable
internal fun PlannerReviewCard(life: LifeData, day: String, month: Boolean, onToggle: () -> Unit, onDay: (String) -> Unit) {
    val review = plannerReview(life, day, month)
    ContentCard {
        Text(if (month) "本月生活复盘" else "本周生活复盘", style = MaterialTheme.typography.titleMedium)
        TextAction(if (month) "切换到周" else "切换到月", onToggle)
        Text(review.firstDay + " 至 " + review.lastDay)
        Text("完成计划 " + review.completedPlans + " 项 · 完成习惯 " + review.completedHabits + " 次 · 跳过 " + review.skipped + " 次")
        Text("状态记录 " + review.stateDays + " 天 · 平均心情 " + (review.averageMood?.let { "%.1f".format(it) } ?: "—") + " · 平均精力 " + (review.averageEnergy?.let { "%.1f".format(it) } ?: "—"))
        review.days.filter { target -> plannerAgenda(life, target).isNotEmpty() || life.states.any { it.day == target } }.forEach { target -> TextAction(target + " · 查看明细", { onDay(target) }) }
    }
}

private fun plannerStatusLabel(status: String) = when (status) { "done" -> "已完成"; "skipped" -> "已跳过"; else -> "待完成" }
