package com.yirenshi.meals

import android.Manifest
import android.app.TimePickerDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

private val reminderKinds = mapOf("water" to "喝水", "activity" to "活动", "sleep" to "准备睡觉")
private val reminderDays = listOf("一", "二", "三", "四", "五", "六", "日")

@Composable
fun ReminderSettings() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var rules by remember { mutableStateOf(emptyList<ReminderRule>()) }
    var notifications by remember { mutableStateOf(false) }
    var editor by remember { mutableStateOf<ReminderRule?>(null) }
    var original by remember { mutableStateOf<ReminderRule?>(null) }
    var message by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var revision by remember { mutableStateOf(0) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        message = if (granted) "已更新通知授权" else "可在今日页处理到期提醒"
        revision++
    }
    LaunchedEffect(context, revision) {
        var reconcile = true
        while (true) {
            try {
                val snapshot = withContext(Dispatchers.IO) {
                    ReminderEngine.refresh(context, rearm = reconcile).map { it.rule } to ReminderPlatform.allowed(context)
                }
                rules = snapshot.first
                notifications = snapshot.second
                reconcile = false
            } catch (e: Exception) { message = e.localizedMessage ?: "无法读取提醒" }
            delay(5_000)
        }
    }
    fun change(old: ReminderRule?, next: ReminderRule?) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                withContext(Dispatchers.IO) { ReminderEngine.change(context, old, next) }
                editor = null
                message = when { next == null -> "已删除提醒"; next.enabled -> "提醒已保存"; else -> "已暂停提醒" }
            } catch (e: Exception) { message = e.localizedMessage ?: "保存提醒失败" }
            finally { busy = false; revision++ }
        }
    }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 20.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
    item {
        Text(if (notifications) "系统通知已开启。省电模式可能推迟送达。" else "通知已关闭，到期提醒会出现在今日页。", style = MaterialTheme.typography.bodySmall)
        if (!notifications) {
            if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                OutlinedButton(onClick = { permission.launch(Manifest.permission.POST_NOTIFICATIONS) }) { Text("允许通知") }
            }
            TextButton(onClick = {
                val intent = if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
                runCatching { context.startActivity(intent) }.onFailure { message = "请在系统应用设置中开启通知" }
            }) { Text("系统通知设置") }
        }
    }
    items(rules, key = { it.id }) { rule ->
        Column(Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().heightIn(min = 76.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Row(
                        Modifier.weight(1f).heightIn(min = 48.dp).clickable(enabled = !busy) {
                            original = rule
                            editor = rule
                            message = ""
                        },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.Center) {
                            Text("${rule.label} · ${rule.time}")
                            Text(if (rule.weekdays.size == 7) "每天" else "周" + rule.weekdays.sorted().joinToString("、") { reminderDays[it - 1] },
                                style = MaterialTheme.typography.bodySmall)
                        }
                        ReminderChevron()
                    }
                    Switch(
                        checked = rule.enabled,
                        enabled = !busy,
                        onCheckedChange = { change(rule, rule.copy(enabled = it)) },
                        modifier = Modifier.heightIn(min = 48.dp)
                            .semantics { contentDescription = "启用${rule.label} ${rule.time}" },
                    )
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }
    }
    item { TextButton(enabled = !busy, onClick = {
        original = null
        editor = ReminderRule(UUID.randomUUID().toString(), "water", 9, 0, (1..7).toList(), true)
        message = ""
    }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("新增提醒") } }
    if (message.isNotEmpty()) item { Text(message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
    editor?.let { draft ->
        AlertDialog(onDismissRequest = { if (!busy) editor = null }, title = { Text(if (original == null) "添加提醒" else "编辑提醒") }, text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.horizontalScroll(rememberScrollState())) {
                    reminderKinds.forEach { (kind, label) ->
                        TextButton(
                            onClick = { editor = draft.copy(kind = kind) },
                            colors = ButtonDefaults.textButtonColors(containerColor = if (draft.kind == kind) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface),
                        ) { Text(if (draft.kind == kind) "✓ $label" else label) }
                    }
                }
                OutlinedButton(onClick = {
                    TimePickerDialog(context, { _, hour, minute -> editor = draft.copy(hour = hour, minute = minute) }, draft.hour, draft.minute, true).show()
                }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("提醒时间 · ${draft.time}") }
                Text("重复日", style = MaterialTheme.typography.labelLarge)
                repeat(2) { group ->
                    Row {
                        reminderDays.indices.drop(group * 4).take(4).forEach { index ->
                            val day = index + 1
                            TextButton(
                                onClick = { editor = draft.copy(weekdays = if (day in draft.weekdays) draft.weekdays - day else (draft.weekdays + day).distinct().sorted()) },
                                modifier = Modifier.width(48.dp).heightIn(min = 48.dp),
                                colors = ButtonDefaults.textButtonColors(containerColor = if (day in draft.weekdays) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface, contentColor = if (day in draft.weekdays) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface),
                            ) { Text(reminderDays[index], modifier = Modifier.semantics { contentDescription = "星期${reminderDays[index]} ${if (day in draft.weekdays) "已选" else "未选"}" }) }
                        }
                    }
                }
                if (original != null) TextButton(enabled = !busy, onClick = { change(original, null) }) { Text("删除这条提醒") }
                if (message.isNotEmpty()) Text(message, style = MaterialTheme.typography.bodySmall)
            }
        }, confirmButton = {
            Button(enabled = !busy && draft.weekdays.isNotEmpty(), onClick = { change(original, draft) }) { Text("保存") }
        }, dismissButton = { TextButton(enabled = !busy, onClick = { editor = null }) { Text("取消") } })
    }
}

@Composable
private fun ReminderChevron() {
    val color = MaterialTheme.colorScheme.onSurfaceVariant
    Canvas(Modifier.size(16.dp)) {
        val stroke = 1.4.dp.toPx()
        val start = Offset(size.width * 0.38f, size.height * 0.2f)
        val middle = Offset(size.width * 0.66f, size.height * 0.5f)
        val end = Offset(size.width * 0.38f, size.height * 0.8f)
        drawLine(color, start, middle, strokeWidth = stroke, cap = StrokeCap.Round)
        drawLine(color, middle, end, strokeWidth = stroke, cap = StrokeCap.Round)
    }
}

@Composable
fun ReminderInbox(onRecord: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var due by remember { mutableStateOf(emptyList<ReminderRow>()) }
    var message by remember { mutableStateOf("") }
    var revision by remember { mutableStateOf(0) }
    LaunchedEffect(context, revision) {
        var rearm = true
        while (true) {
            try {
                due = withContext(Dispatchers.IO) { ReminderEngine.refresh(context, rearm = rearm).filter { it.visible(System.currentTimeMillis()) } }
                rearm = false
            } catch (e: Exception) { message = e.localizedMessage ?: "无法读取提醒" }
            delay(5_000)
        }
    }
    fun respond(row: ReminderRow, later: Boolean, record: Boolean = false) {
        scope.launch {
            try {
                val kind = withContext(Dispatchers.IO) { ReminderEngine.respond(context, row.rule.id, row.token, later) }
                due = due.filterNot { it.token == row.token }
                message = if (kind == null) "本次提醒已处理" else if (later) "将在 10 分钟后再次提醒" else ""
                revision++
                if (record && kind != null) onRecord(kind)
            } catch (e: Exception) { message = e.localizedMessage ?: "无法处理提醒" }
        }
    }
    if (due.isNotEmpty() || message.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        due.forEach { row ->
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp)) {
                    Text("${row.rule.time} · ${row.rule.label}", style = MaterialTheme.typography.titleMedium)
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        TextButton(onClick = { respond(row, later = false, record = true) }) { Text("去记录") }
                        TextButton(onClick = { respond(row, later = true) }) { Text("稍后 10 分钟") }
                        TextButton(onClick = { respond(row, later = false) }) { Text("忽略本次") }
                    }
                }
            }
        }
        if (message.isNotEmpty()) Text(message, style = MaterialTheme.typography.bodySmall)
    }
}
