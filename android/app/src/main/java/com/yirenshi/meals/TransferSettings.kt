package com.yirenshi.meals

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun TransferSettings(
    vm: MealsViewModel,
    initialHealthEntries: List<HealthEntry>? = null,
    onInitialHealthConsumed: () -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var outgoing by remember { mutableStateOf(emptySet<TransferCategory>()) }
    var pendingExport by remember { mutableStateOf<String?>(null) }
    var file by remember { mutableStateOf<TransferContent?>(null) }
    var base by remember { mutableStateOf<HealthData?>(null) }
    var selected by remember { mutableStateOf(emptySet<TransferCategory>()) }
    var separate by remember { mutableStateOf(emptySet<String>()) }
    var overwriteGoals by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    val ready = !vm.loadingHealth.value && vm.healthError.value == null && !busy

    fun showPreview(content: TransferContent) {
        base = vm.snapshot()
        file = content
        selected = content.categories()
        separate = emptySet()
        overwriteGoals = false
        message = ""
    }
    LaunchedEffect(initialHealthEntries, vm.loadingHealth.value, vm.healthError.value) {
        if (!initialHealthEntries.isNullOrEmpty() && !vm.loadingHealth.value && vm.healthError.value == null) {
            showPreview(TransferContent(health = initialHealthEntries))
            onInitialHealthConsumed()
        }
    }
    fun perform(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                action()
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: Exception) {
                message = failure.localizedMessage ?: "处理失败，请检查文件后重试"
            } finally {
                busy = false
            }
        }
    }
    val saveFile = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val captured = pendingExport
        pendingExport = null
        if (uri != null && captured != null) perform {
            withContext(Dispatchers.IO) {
                requireNotNull(context.contentResolver.openOutputStream(uri, "wt")) { "无法写入所选文件" }
                    .bufferedWriter(Charsets.UTF_8).use { it.write(captured) }
            }
            message = "已导出所选资料"
        } else if (uri != null) message = "导出选择已失效，请重新选择资料"
    }
    val openFile = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) perform {
            file = null
            val content = withContext(Dispatchers.IO) {
                val raw = requireNotNull(context.contentResolver.openInputStream(uri)) { "无法打开文件" }.use(::readHealthBackup)
                LifeTransfer.parse(raw)
            }
            showPreview(content)
        }
    }

    ContentCard {
        SectionTitle("迁移生活资料")
        Text("选择要带走的本机资料。文件可能包含健康记录和私人笔记。")
        for (category in TransferCategory.values()) {
            TransferCheck(category.title, category in outgoing) { checked ->
                outgoing = if (checked) outgoing + category else outgoing - category
            }
        }
        SecondaryAction("导出所选类别", {
            val snapshot = vm.snapshot()
            val categories = outgoing
            perform {
                pendingExport = withContext(Dispatchers.Default) { LifeTransfer.export(snapshot, categories) }
                saveFile.launch("一人食生活迁移-v1.json")
            }
        }, enabled = ready && outgoing.isNotEmpty())
        SecondaryAction("选择迁移文件", { openFile.launch(arrayOf("application/json", "text/json", "application/octet-stream")) }, enabled = ready)

        DeviceHealthSettings { entries ->
            if (ready && entries.isNotEmpty()) showPreview(TransferContent(health = entries))
        }
        val incoming = file
        val original = base
        if (incoming != null && original != null) {
            Text("导入预览", style = MaterialTheme.typography.titleMedium)
            for (category in incoming.categories()) {
                TransferCheck(category.title, category in selected) { checked ->
                    selected = if (checked) selected + category else selected - category
                    separate = emptySet(); overwriteGoals = false
                }
            }
            if (TransferCategory.GOALS in selected) TransferCheck("允许覆盖本机目标", overwriteGoals) { overwriteGoals = it }
            val preview = remember(original, incoming, selected, overwriteGoals, separate) {
                runCatching { previewTransfer(original, incoming, selected, overwriteGoals, separate) }
            }
            if (preview.isFailure) Text(preview.exceptionOrNull()?.localizedMessage ?: "资料无法合并")
            val merge = preview.getOrNull()
            if (merge != null) {
                Text("新增 ${merge.added} 条，重复 ${merge.duplicates} 条，冲突 ${merge.conflicts.size} 条")
                for (reason in merge.conflicts.take(10)) Text(reason)
                if (merge.conflicts.size > 10) Text("另有 ${merge.conflicts.size - 10} 项冲突将跳过")
                for (entry in merge.workoutChoices) {
                    TransferCheck("${entry.day} ${entry.label} ${entry.amount} 分钟 · 作为独立运动追加（保留当天手记）", entry.id in separate) {
                        separate = if (it) separate + entry.id else separate - entry.id
                    }
                }
                PrimaryAction("确认合并所选资料", {
                    perform {
                        if (vm.acceptTransfer(merge.base, merge.result)) {
                            message = "已保存，新增 ${merge.added} 条，跳过 ${merge.duplicates + merge.conflicts.size} 条"
                            file = null; base = null
                        } else {
                            showPreview(incoming)
                            message = vm.notice.value?.text ?: "请重新核对预览后确认"
                        }
                    }
                }, enabled = ready && selected.isNotEmpty() && (TransferCategory.GOALS !in selected || overwriteGoals))
            }
            TextAction("取消本次导入", { file = null; base = null; message = "已取消" }, enabled = !busy)
        }
        if (message.isNotEmpty()) Text(message)
    }
}

@Composable
private fun TransferCheck(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked = checked, onCheckedChange = onChange)
        Text(label, Modifier.weight(1f))
    }
}
