package com.yirenshi.meals

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import java.util.TimeZone
import java.util.UUID
import kotlin.math.roundToInt

@Composable
internal fun HealthToday(
    viewModel: MealsViewModel,
    today: String,
    onHistory: (String) -> Unit,
) {
    val safeToday = remember(today) { today.takeIf(HealthDates::validDay) ?: HealthDates.today() }
    val dayEntries = if (!viewModel.loadingHealth.value && viewModel.healthError.value == null) {
        viewModel.healthEntries.value.filter { it.day == safeToday }
    } else emptyList()
    val water = dayEntries.filter { it.kind == HealthKind.WATER }.sumOf { it.amount }
    val workout = dayEntries.filter { it.kind == HealthKind.WORKOUT }.sumOf { it.amount }
    val sleep = dayEntries.firstOrNull { it.kind == HealthKind.SLEEP }
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(false) }
    var localError by rememberSaveable { mutableStateOf<String?>(null) }
    val canWrite = !saving && !viewModel.loadingHealth.value && viewModel.healthError.value == null

    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("健康", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
            TextAction("查看记录", { onHistory(safeToday) })
        }
        when {
            viewModel.loadingHealth.value -> LoadingOrMessage(true, "正在读取本机健康记录")
            viewModel.healthError.value != null -> HealthErrorPanel(viewModel.healthError.value.orEmpty())
            else -> ContentCard {
                Text(safeToday, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                GoalProgress("饮水", "$water / ${viewModel.goals.value.waterMl} mL", water, viewModel.goals.value.waterMl, V3Colors.Water)
                GoalProgress(
                    "睡眠",
                    sleep?.let { "${formatMinutes(it.amount)} / ${formatMinutes(viewModel.goals.value.sleepMinutes)}" }
                        ?: "暂无记录 / ${formatMinutes(viewModel.goals.value.sleepMinutes)}",
                    sleep?.amount ?: 0,
                    viewModel.goals.value.sleepMinutes,
                    V3Colors.Sleep,
                )
                GoalProgress("运动", "$workout / ${viewModel.goals.value.workoutMinutes} 分钟", workout, viewModel.goals.value.workoutMinutes, V3Colors.Workout)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SecondaryAction(
                        if (saving) "正在记录…" else "饮水 +250 mL",
                        onClick = {
                            if (canWrite) {
                                saving = true
                                localError = null
                                scope.launch {
                                    try {
                                        if (viewModel.saveHealth(HealthEntry(UUID.randomUUID().toString(), HealthKind.WATER, safeToday, 250)) == HealthSaveResult.FAILED) {
                                            localError = viewModel.notice.value?.text ?: "饮水记录保存失败。"
                                        }
                                    } finally {
                                        saving = false
                                    }
                                }
                            }
                        },
                        enabled = canWrite,
                        modifier = Modifier.weight(1f),
                    )
                    SecondaryAction("全部记录", { onHistory(safeToday) }, enabled = !saving)
                }
                localError?.let { HealthInlineMessage(it, isError = true) }
            }
        }
    }
}

@Composable
internal fun HealthHistory(
    viewModel: MealsViewModel,
    day: String,
    onDay: (String) -> Unit,
    onBack: () -> Unit,
) {
    HealthDayScreen(
        viewModel = viewModel,
        initialDay = day,
        title = "记录历史",
        onDay = onDay,
        onBack = onBack,
    )
}

@Composable
internal fun HealthStats(
    viewModel: MealsViewModel,
    today: String,
    onHistory: (String) -> Unit,
    onSettings: () -> Unit,
) {
    val safeToday = remember(today) { today.takeIf(HealthDates::validDay) ?: HealthDates.today() }
    var referenceDay by rememberSaveable(safeToday) { mutableStateOf(safeToday) }
    var reviewMonth by rememberSaveable { mutableStateOf(false) }
    val weekStart = remember(referenceDay) {
        if (HealthDates.validDay(referenceDay)) HealthDates.monday(referenceDay) else HealthDates.monday(safeToday)
    }
    val days = remember(weekStart) {
        (0..6).map { offset -> HealthDates.shift(weekStart, offset) }
    }
    val entries = viewModel.healthEntries.value.filter { it.day in days }
    val water = entries.filter { it.kind == HealthKind.WATER }.sumOf { it.amount }
    val workout = entries.filter { it.kind == HealthKind.WORKOUT }.sumOf { it.amount }
    val sleeps = entries.filter { it.kind == HealthKind.SLEEP }
    val averageSleep = sleeps.takeIf { it.isNotEmpty() }?.let { rows ->
        (rows.sumOf { it.amount }.toFloat() / rows.size).roundToInt()
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().imePadding(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            AppHeader("本周健康", "汇总周一至周日的本机记录", trailing = { TextAction("设置", onSettings) })
        }
        item {
            WeekSelector(
                weekStart = weekStart,
                onPrevious = {
                    referenceDay = HealthDates.shift(referenceDay, -7)
                },
                onNext = {
                    if (HealthDates.shift(weekStart, 7) <= HealthDates.monday(safeToday)) {
                        referenceDay = HealthDates.shift(referenceDay, 7)
                    }
                },
                canAdvance = weekStart < HealthDates.monday(safeToday),
            )
        }
        when {
            viewModel.loadingHealth.value -> item { LoadingOrMessage(true, "正在读取本机健康记录") }
            viewModel.healthError.value != null -> item { HealthErrorPanel(viewModel.healthError.value.orEmpty()) }
            else -> {
                item {
                    ContentCard {
                        Text("本周汇总", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                        Text("自炊 ${viewModel.life.value.meals.count { it.day in days }} 餐 · 完成安排 ${viewModel.life.value.plans.count { it.day in days && it.done }} 项")
                        HealthStatLine("饮水总量", "${water} mL", V3Colors.Water)
                        HealthStatLine("运动总时长", "$workout 分钟", V3Colors.Workout)
                        HealthStatLine(
                            "有记录夜晚的平均睡眠",
                            averageSleep?.let(::formatMinutes) ?: "暂无睡眠记录",
                            V3Colors.Sleep,
                        )
                        Text(
                            if (sleeps.isEmpty()) "本周没有睡眠记录，平均值暂不可计算。"
                            else "平均值只统计 ${sleeps.size} 个有记录的夜晚。",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                }
                item {
                    PlannerReviewCard(
                        life = viewModel.life.value,
                        day = referenceDay,
                        month = reviewMonth,
                        onToggle = { reviewMonth = !reviewMonth },
                        onDay = onHistory,
                    )
                }
                item { SectionTitle("逐日记录") }
                items(days, key = { "week-$it" }) { day ->
                    val dayEntries = entries.filter { it.day == day }
                    val dayWater = dayEntries.filter { it.kind == HealthKind.WATER }.sumOf { it.amount }
                    val dayWorkout = dayEntries.filter { it.kind == HealthKind.WORKOUT }.sumOf { it.amount }
                    val daySleep = dayEntries.firstOrNull { it.kind == HealthKind.SLEEP }
                    ContentCard {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(day, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Medium)
                                Text(
                                    if (dayEntries.isEmpty()) "这一天没有健康记录"
                                    else listOf(
                                        "饮水 ${dayWater} mL",
                                        "运动 $dayWorkout 分钟",
                                        "睡眠 ${daySleep?.let { formatMinutes(it.amount) } ?: "无记录"}",
                                    ).joinToString(" · "),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    style = MaterialTheme.typography.bodySmall,
                                )
                            }
                            TextAction("查看", { onHistory(day) })
                        }
                    }
                }
                if (entries.isEmpty()) {
                    item {
                        Text(
                            "本周还没有健康记录。记录会保存在这台设备上。",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 4.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun HealthDayScreen(
    viewModel: MealsViewModel,
    initialDay: String,
    title: String,
    onDay: (String) -> Unit,
    onBack: () -> Unit,
) {
    val safeInitialDay = remember(initialDay) { initialDay.takeIf(HealthDates::validDay) ?: HealthDates.today() }
    var day by rememberSaveable(safeInitialDay) { mutableStateOf(safeInitialDay) }
    var editorKindValue by rememberSaveable { mutableStateOf("") }
    var editorId by rememberSaveable { mutableStateOf<String?>(null) }
    var editorDay by rememberSaveable { mutableStateOf(safeInitialDay) }
    var amountText by rememberSaveable { mutableStateOf("") }
    var labelText by rememberSaveable { mutableStateOf("") }
    var startText by rememberSaveable { mutableStateOf("") }
    var endText by rememberSaveable { mutableStateOf("") }
    var zoneId by rememberSaveable { mutableStateOf(TimeZone.getDefault().id) }
    var localError by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingSleepConfirmation by rememberSaveable { mutableStateOf(false) }
    var pendingDeleteId by rememberSaveable { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val editingKind = remember(editorKindValue) { editorKindValue.takeIf(String::isNotEmpty)?.let(HealthKind::valueOf) }
    val validDay = remember(day) { HealthDates.validDay(day) }
    val dayEntries = if (validDay && !viewModel.loadingHealth.value && viewModel.healthError.value == null) {
        viewModel.healthEntries.value.filter { it.day == day }
    } else emptyList()
    val canWrite = !saving && !viewModel.loadingHealth.value && viewModel.healthError.value == null

    fun openEditor(kind: HealthKind, entry: HealthEntry? = null) {
        editorKindValue = kind.name
        editorId = entry?.id
        editorDay = entry?.day ?: day
        amountText = when (kind) {
            HealthKind.WATER -> entry?.amount?.toString() ?: "250"
            HealthKind.WORKOUT -> entry?.amount?.toString() ?: "30"
            HealthKind.SLEEP -> ""
        }
        labelText = entry?.label ?: if (kind == HealthKind.WORKOUT) "散步" else ""
        startText = entry?.start ?: "23:00"
        endText = entry?.end ?: "07:00"
        zoneId = entry?.zoneId ?: TimeZone.getDefault().id
        localError = null
        pendingSleepConfirmation = false
    }

    LaunchedEffect(viewModel.pendingReminderKind.value, canWrite, day) {
        val reminderKind = viewModel.pendingReminderKind.value
        if (canWrite && reminderKind != null) {
            openEditor(reminderKind)
            day = HealthDates.today()
            editorDay = day
            viewModel.pendingReminderKind.value = null
        }
    }

    fun closeEditor() {
        editorKindValue = ""
        editorId = null
        pendingSleepConfirmation = false
        localError = null
    }

    fun saveEditor(confirmed: Boolean = false) {
        if (!canWrite || editingKind == null) return
        localError = null
        if (!HealthDates.validDay(editorDay)) {
            localError = "请输入有效日期，格式为 YYYY-MM-DD。"
            return
        }
        val previous = editorId?.let { id -> viewModel.healthEntries.value.find { it.id == id } }
        val keepSleepDuration = previous != null && previous.usesReportedSleepDuration && previous.day == editorDay &&
            previous.start == startText.trim() && previous.end == endText.trim()
        val amount = when (editingKind) {
            HealthKind.WATER, HealthKind.WORKOUT -> amountText.toIntOrNull()
            HealthKind.SLEEP -> if (keepSleepDuration) previous?.amount else HealthDates.sleepMinutes(editorDay, startText.trim(), endText.trim(), zoneId)
        }
        if (amount == null || when (editingKind) {
                HealthKind.WATER -> amount !in 1..2_000
                HealthKind.WORKOUT -> amount !in 1..300 || labelText.trim().isEmpty() || labelText.trim().length > 40
                HealthKind.SLEEP -> amount !in 30..840
            }
        ) {
            localError = when (editingKind) {
                HealthKind.WATER -> "单次饮水量需为 1–2000 mL。"
                HealthKind.WORKOUT -> "请填写运动类型（最多 40 字）和 1–300 分钟。"
                HealthKind.SLEEP -> "请检查入睡和起床时间，睡眠需为 30 分钟到 14 小时。"
            }
            return
        }
        val entry = HealthEntry(
            id = editorId ?: UUID.randomUUID().toString(),
            kind = editingKind,
            day = editorDay,
            amount = amount,
            label = if (editingKind == HealthKind.WORKOUT) labelText.trim() else "",
            start = if (editingKind == HealthKind.SLEEP) startText.trim() else "",
            end = if (editingKind == HealthKind.SLEEP) endText.trim() else "",
            zoneId = zoneId,
            source = previous?.source.orEmpty(),
            sourceId = previous?.sourceId.orEmpty(),
            usesReportedSleepDuration = keepSleepDuration,
        )
        saving = true
        scope.launch {
            try {
                when (viewModel.saveHealth(entry, confirmed)) {
                    HealthSaveResult.SAVED -> {
                        day = entry.day
                        onDay(entry.day)
                        closeEditor()
                    }
                    HealthSaveResult.CONFIRM -> pendingSleepConfirmation = true
                    HealthSaveResult.FAILED -> localError = viewModel.notice.value?.text ?: "保存失败，请检查本机存储后重试。"
                }
            } finally {
                saving = false
            }
        }
    }

    fun changeDay(delta: Int) {
        if (!validDay) return
        day = HealthDates.shift(day, delta)
        localError = null
        onDay(day)
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().imePadding(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            AppHeader(
                title,
                "按日期查看、补录和整理本机记录",
                trailing = { TextAction("返回", onBack) },
            )
        }
        item {
            DaySelector(
                day = day,
                valid = validDay,
                onDayChange = { value ->
                    day = value
                    localError = null
                    if (HealthDates.validDay(value)) onDay(value)
                },
                onPrevious = { changeDay(-1) },
                onNext = { changeDay(1) },
            )
        }
        when {
            viewModel.loadingHealth.value -> item { LoadingOrMessage(true, "正在读取本机健康记录") }
            viewModel.healthError.value != null -> item { HealthErrorPanel(viewModel.healthError.value.orEmpty()) }
            else -> Unit
        }
        if (!viewModel.loadingHealth.value && viewModel.healthError.value == null) {
            if (validDay) item {
                viewModel.life.value.meals.filter { it.day == day }.forEach { Text("自炊 · ${it.dishes.joinToString("、")}") }
                plannerAgenda(viewModel.life.value, day).forEach { item ->
                    Text("${when (item.status) { "done" -> "已完成"; "skipped" -> "已跳过"; else -> "待办" }} · ${item.title}")
                }
            }
            if (validDay) item { PlannerStateEditor(viewModel, day) }
            if (viewModel.canUndoHealth.value) {
                item {
                    ContentCard {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text("可以撤销上一次健康记录修改。", modifier = Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant)
                            TextAction("撤销", {
                                if (!saving) {
                                    saving = true
                                    scope.launch {
                                        try { viewModel.undoHealth() } finally { saving = false }
                                    }
                                }
                            }, enabled = canWrite)
                        }
                    }
                }
            }
            if (!validDay) {
                item { HealthInlineMessage("日期无效，请使用 YYYY-MM-DD。", isError = true) }
            } else {
                HealthKind.entries.forEach { kind ->
                    item(key = "section-${kind.name}") {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            SectionTitle(kindTitle(kind), Modifier.weight(1f))
                            TextAction("添加", { openEditor(kind) }, enabled = canWrite)
                        }
                    }
                    if (editingKind == kind) {
                        item(key = "editor-${kind.name}") {
                            HealthEntryEditor(
                                kind = kind,
                                entryId = editorId,
                                day = editorDay,
                                onDayChange = { editorDay = it },
                                amount = amountText,
                                onAmountChange = { amountText = it.filter(Char::isDigit).take(4) },
                                label = labelText,
                                onLabelChange = { labelText = it.take(40) },
                                start = startText,
                                onStartChange = { startText = it.take(5) },
                                end = endText,
                                onEndChange = { endText = it.take(5) },
                                zoneId = zoneId,
                                localError = localError,
                                saving = saving,
                                onSave = { saveEditor(false) },
                                onCancel = ::closeEditor,
                            )
                        }
                    }
                    val rows = dayEntries.filter { it.kind == kind }
                    if (rows.isEmpty() && editingKind != kind) {
                        item(key = "empty-${kind.name}") {
                            Text(
                                "这一天还没有${kindTitle(kind)}记录。",
                                modifier = Modifier.padding(horizontal = 4.dp),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                style = MaterialTheme.typography.bodyMedium,
                            )
                        }
                    }
                    items(rows, key = { "${kind.name}-${it.id}" }) { entry ->
                        HealthEntryRow(
                            entry = entry,
                            enabled = canWrite,
                            onEdit = { openEditor(kind, entry) },
                            onDelete = { pendingDeleteId = entry.id },
                        )
                    }
                }
            }
        }
    }

    if (pendingSleepConfirmation) {
        AlertDialog(
            onDismissRequest = { pendingSleepConfirmation = false },
            title = { Text("确认覆盖睡眠记录") },
            text = { Text("这条睡眠记录与同日起床记录相差超过 30 分钟。再次保存将替换原记录。") },
            confirmButton = {
                TextButton(enabled = canWrite, onClick = { pendingSleepConfirmation = false; saveEditor(confirmed = true) }) {
                    Text("确认保存")
                }
            },
            dismissButton = { TextButton(onClick = { pendingSleepConfirmation = false }) { Text("取消") } },
        )
    }
    pendingDeleteId?.let { id ->
        AlertDialog(
            onDismissRequest = { pendingDeleteId = null },
            title = { Text("删除这条记录？") },
            text = { Text("删除后可使用撤销恢复最近一次健康记录修改。") },
            confirmButton = {
                TextButton(enabled = canWrite, onClick = {
                    pendingDeleteId = null
                    saving = true
                    scope.launch {
                        try { viewModel.deleteHealth(id) } finally { saving = false }
                    }
                }) { Text("删除") }
            },
            dismissButton = { TextButton(onClick = { pendingDeleteId = null }) { Text("取消") } },
        )
    }
}

@Composable
private fun DaySelector(
    day: String,
    valid: Boolean,
    onDayChange: (String) -> Unit,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
) {
    ContentCard {
        OutlinedTextField(
            value = day,
            onValueChange = { value -> onDayChange(value.filter { it.isDigit() || it == '-' }.take(10)) },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("日期（YYYY-MM-DD）") },
            singleLine = true,
            isError = !valid,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryAction("前一天", onPrevious, modifier = Modifier.weight(1f), enabled = valid)
            SecondaryAction("后一天", onNext, modifier = Modifier.weight(1f), enabled = valid)
        }
    }
}

@Composable
private fun WeekSelector(weekStart: String, onPrevious: () -> Unit, onNext: () -> Unit, canAdvance: Boolean) {
    ContentCard {
        Text("${weekStart} 至 ${HealthDates.shift(weekStart, 6)}", style = MaterialTheme.typography.titleMedium)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryAction("上一周", onPrevious, modifier = Modifier.weight(1f))
            SecondaryAction("下一周", onNext, modifier = Modifier.weight(1f), enabled = canAdvance)
        }
    }
}

@Composable
private fun HealthEntryEditor(
    kind: HealthKind,
    entryId: String?,
    day: String,
    onDayChange: (String) -> Unit,
    amount: String,
    onAmountChange: (String) -> Unit,
    label: String,
    onLabelChange: (String) -> Unit,
    start: String,
    onStartChange: (String) -> Unit,
    end: String,
    onEndChange: (String) -> Unit,
    zoneId: String,
    localError: String?,
    saving: Boolean,
    onSave: () -> Unit,
    onCancel: () -> Unit,
) {
    ContentCard {
        Text("${if (entryId == null) "记录" else "修改"}${kindTitle(kind)}", style = MaterialTheme.typography.titleMedium)
        OutlinedTextField(
            value = day,
            onValueChange = { value -> onDayChange(value.filter { it.isDigit() || it == '-' }.take(10)) },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("日期（YYYY-MM-DD）") },
            singleLine = true,
            isError = !HealthDates.validDay(day),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text),
        )
        when (kind) {
            HealthKind.WATER -> OutlinedTextField(
                value = amount,
                onValueChange = onAmountChange,
                modifier = Modifier.fillMaxWidth(),
                label = { Text("饮水量（mL）") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            )
            HealthKind.WORKOUT -> {
                OutlinedTextField(
                    value = label,
                    onValueChange = onLabelChange,
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("运动类型") },
                    singleLine = true,
                )
                OutlinedTextField(
                    value = amount,
                    onValueChange = onAmountChange,
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("时长（分钟）") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
            }
            HealthKind.SLEEP -> {
                Text("按起床日记录；跨午夜时入睡时间填写为较晚时刻。", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = start,
                        onValueChange = onStartChange,
                        modifier = Modifier.weight(1f),
                        label = { Text("入睡（HH:mm）") },
                        singleLine = true,
                    )
                    OutlinedTextField(
                        value = end,
                        onValueChange = onEndChange,
                        modifier = Modifier.weight(1f),
                        label = { Text("起床（HH:mm）") },
                        singleLine = true,
                    )
                }
                val minutes = HealthDates.sleepMinutes(day, start, end, zoneId)
                Text("计算睡眠：${if (minutes > 0) formatMinutes(minutes) else "请检查时间"}", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (localError != null) HealthInlineMessage(localError, isError = true)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryAction("取消", onCancel, modifier = Modifier.weight(1f), enabled = !saving)
            PrimaryAction(if (saving) "正在保存…" else "保存记录", onSave, enabled = !saving, modifier = Modifier.weight(1f))
        }
    }
}

@Composable
private fun HealthEntryRow(entry: HealthEntry, enabled: Boolean, onEdit: () -> Unit, onDelete: () -> Unit) {
    ContentCard {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(entrySummary(entry), style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                Text(entry.day, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
            TextAction("修改", onEdit, enabled = enabled)
            TextAction("删除", onDelete, enabled = enabled)
        }
    }
}

@Composable
private fun GoalProgress(label: String, value: String, current: Int, goal: Int, color: Color) {
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            Text(value, color = color, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
        }
        LinearProgressIndicator(
            progress = if (goal > 0) (current.toFloat() / goal).coerceIn(0f, 1f) else 0f,
            modifier = Modifier.fillMaxWidth(),
            color = color,
            trackColor = MaterialTheme.colorScheme.surfaceVariant,
        )
    }
}

@Composable
private fun HealthStatLine(label: String, value: String, color: Color) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, modifier = Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, color = color, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun HealthErrorPanel(message: String) {
    ContentCard {
        Text("本机健康记录暂不可用", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.titleMedium)
        Text(message, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text("记录和统计不会用空数据代替读取失败。", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun HealthInlineMessage(message: String, isError: Boolean) {
    Text(
        message,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
        color = if (isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        style = MaterialTheme.typography.bodySmall,
    )
}

private fun kindTitle(kind: HealthKind): String = when (kind) {
    HealthKind.WATER -> "饮水"
    HealthKind.SLEEP -> "睡眠"
    HealthKind.WORKOUT -> "运动"
}

private fun entrySummary(entry: HealthEntry): String = when (entry.kind) {
    HealthKind.WATER -> "饮水 ${entry.amount} mL"
    HealthKind.SLEEP -> "睡眠 ${entry.start}–${entry.end} · ${formatMinutes(entry.amount)}"
    HealthKind.WORKOUT -> "${entry.label} · ${entry.amount} 分钟"
}

private fun formatMinutes(minutes: Int): String = "${minutes / 60} 小时 ${minutes % 60} 分"
