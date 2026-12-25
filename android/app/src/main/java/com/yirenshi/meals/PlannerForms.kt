package com.yirenshi.meals

import android.app.DatePickerDialog
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

@Composable
internal fun PlannerDateAction(label: String, day: String, onSelected: (String) -> Unit, clear: (() -> Unit)? = null, enabled: Boolean = true) {
    val context = LocalContext.current
    TextAction(label + " · " + day.ifBlank { "不设结束日" }, {
        val parts = day.ifBlank { HealthDates.today() }.split('-').map(String::toInt)
        DatePickerDialog(context, { _, year, month, selected ->
            onSelected("%04d-%02d-%02d".format(java.util.Locale.ROOT, year, month + 1, selected))
        }, parts[0], parts[1] - 1, parts[2]).show()
    }, enabled = enabled, modifier = Modifier.fillMaxWidth())
    if (clear != null && day.isNotBlank()) TextAction("清除结束日期", clear, enabled = enabled)
}

@Composable
internal fun PlannerFormDialog(
    vm: MealsViewModel, title: String, dirty: Boolean, valid: Boolean, onClose: () -> Unit,
    actionLabel: String = "保存", save: suspend () -> Boolean, content: @Composable () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var discard by rememberSaveable { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    fun dismiss() {
        if (busy) return
        if (discard) discard = false else if (dirty) discard = true else onClose()
    }
    androidx.activity.compose.BackHandler(enabled = true) { dismiss() }
    AlertDialog(
        onDismissRequest = ::dismiss,
        title = { Text(title) },
        text = {
            Column(Modifier.fillMaxWidth().heightIn(max = 480.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                content()
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = { TextAction(if (busy) "保存中…" else actionLabel, {
            busy = true
            error = null
            scope.launch {
                try {
                    if (save()) onClose() else error = (vm.notice.value?.text ?: "保存失败") + "。输入已保留，可重试或返回重新打开。"
                } finally { busy = false }
            }
        }, enabled = valid && !busy && !vm.loadingHealth.value && vm.healthError.value == null) },
        dismissButton = { TextAction("返回", ::dismiss, enabled = !busy) },
    )
    if (discard) AlertDialog(
        onDismissRequest = { discard = false }, title = { Text("有内容还没保存") },
        text = { Text("离开会放弃这次填写。已经保存的记录不受影响。") },
        confirmButton = { TextAction("放弃并离开", { discard = false; onClose() }) },
        dismissButton = { TextAction("继续填写", { discard = false }) },
    )
}

@Composable
internal fun PlannerDeleteDialog(vm: MealsViewModel, title: String, description: String, message: String, onClose: () -> Unit, change: (LifeData) -> LifeData) {
    PlannerFormDialog(vm, title, false, true, onClose, "确认删除", save = { vm.changePlanner(message, change) }) {
        Text(description)
        Text("成功后 8 秒内可撤销；其他生活与健康记录会保留。", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
internal fun PlannerSinglePlans(vm: MealsViewModel, day: String, filter: String = "all") {
    var editingId by rememberSaveable { mutableStateOf<String?>(null) }
    var editSession by rememberSaveable { mutableStateOf("") }
    var original by rememberSaveable { mutableStateOf("") }
    PlannerUndoBar(vm)
    PlannerDayRows(vm, day, filter)
    if (filter != "habit") vm.life.value.plans.filter { it.day == day }.forEach { plan ->
        TextAction("编辑「${plan.title}」", {
            original = journalJson.encodeToString(Plan.serializer(), plan)
            editSession = freshId()
            editingId = plan.id
        })
    }
    TextAction("添加单次安排", { original = ""; editSession = freshId(); editingId = freshId() })
    editingId?.let { id ->
        val expected = original.takeIf(String::isNotEmpty)?.let { journalJson.decodeFromString(Plan.serializer(), it) }
        var title by rememberSaveable(editSession) { mutableStateOf(expected?.title.orEmpty()) }
        var date by rememberSaveable(editSession) { mutableStateOf(expected?.day ?: day) }
        PlannerFormDialog(vm, if (expected == null) "新增单次安排" else "编辑单次安排",
            title != expected?.title.orEmpty() || date != (expected?.day ?: day),
            title.isNotBlank() && HealthDates.validDay(date), { editingId = null }, save = {
                vm.changePlanner("单次计划已保存") { life ->
                    plannerCheckPlan(life, id, expected)
                    plannerSavePlan(life, Plan(id, date, title.trim(), expected?.done ?: false))
                }
            }) {
            OutlinedTextField(title, { title = it }, label = { Text("事项") }, modifier = Modifier.fillMaxWidth())
            PlannerDateAction("日期", date, { date = it })
            if (expected?.done == true) Text("已完成的事项不能改到未来日期。", style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
internal fun PlannerStateEditor(vm: MealsViewModel, day: String) {
    val saved = vm.life.value.states.find { it.day == day }
    var editSession by rememberSaveable(day) { mutableStateOf("") }
    var original by rememberSaveable(day) { mutableStateOf("") }
    var deleting by rememberSaveable(day) { mutableStateOf<String?>(null) }
    ContentCard {
        if (vm.plannerUndo.value?.meals.isNullOrEmpty()) PlannerUndoBar(vm)
        Text("心情、精力与短记", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text(day, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        when {
            day > HealthDates.today() -> Text("未来日期暂不能记录状态，可以先安排计划。", color = MaterialTheme.colorScheme.onSurfaceVariant)
            saved == null -> Text("这天感觉怎么样？记一个分数，或写一两句话。", color = MaterialTheme.colorScheme.onSurfaceVariant)
            else -> {
                Text("心情 ${saved.mood ?: "未填"} · 精力 ${saved.energy ?: "未填"}")
                if (saved.note.isNotBlank()) Text(saved.note, maxLines = 2, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (day <= HealthDates.today()) TextAction(if (saved == null) "记下当天状态" else "修改当天状态", {
            original = saved?.let { journalJson.encodeToString(LifeState.serializer(), it) }.orEmpty()
            editSession = freshId()
        }, enabled = !vm.loadingHealth.value && vm.healthError.value == null)
        if (saved != null) TextAction("删除当天状态", { deleting = journalJson.encodeToString(LifeState.serializer(), saved) })
    }
    if (editSession.isNotEmpty()) {
        val expected = original.takeIf(String::isNotEmpty)?.let { journalJson.decodeFromString(LifeState.serializer(), it) }
        var mood by rememberSaveable(editSession) { mutableStateOf(expected?.mood ?: 0) }
        var energy by rememberSaveable(editSession) { mutableStateOf(expected?.energy ?: 0) }
        var note by rememberSaveable(editSession) { mutableStateOf(expected?.note.orEmpty()) }
        PlannerFormDialog(vm, if (expected == null) "记下状态" else "编辑状态",
            mood != (expected?.mood ?: 0) || energy != (expected?.energy ?: 0) || note != expected?.note.orEmpty(),
            day <= HealthDates.today() && (mood > 0 || energy > 0 || note.isNotBlank()), { editSession = "" }, save = {
                vm.changePlanner("当天状态已保存") { life ->
                    plannerCheckState(life, day, expected)
                    plannerSaveState(life, LifeState(day, mood.takeIf { it > 0 }, energy.takeIf { it > 0 }, note.trim()))
                }
            }) {
            Text(day, color = MaterialTheme.colorScheme.onSurfaceVariant)
            PlannerScoreField("心情", mood, "清空心情") { mood = it }
            PlannerScoreField("精力", energy, "清空精力") { energy = it }
            OutlinedTextField(note, { note = it }, label = { Text("当天短记") }, modifier = Modifier.fillMaxWidth())
            Text("至少留下一项，未填写的分数不按 0 分计入平均值。", style = MaterialTheme.typography.bodySmall)
        }
    }
    deleting?.let { raw ->
        val expected = journalJson.decodeFromString(LifeState.serializer(), raw)
        PlannerDeleteDialog(vm, "删除当天状态？", "只删除 $day 的心情、精力和短记。当天事项与健康记录会保留。",
            "当天状态已删除", { deleting = null }) { life ->
            plannerCheckState(life, day, expected)
            plannerDeleteState(life, day)
        }
    }
}

@Composable
internal fun PlannerScoreField(label: String, value: Int, clearLabel: String = "清空$label", update: (Int) -> Unit) {
    Column {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(label + " · 选填", Modifier.weight(1f), style = MaterialTheme.typography.titleSmall)
            TextAction(clearLabel, { update(0) })
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            (1..5).forEach { score -> FilterChip(value == score, { update(score) }, { Text(score.toString(), maxLines = 1) },
                modifier = Modifier.widthIn(min = 48.dp).heightIn(min = 48.dp)) }
        }
    }
}
