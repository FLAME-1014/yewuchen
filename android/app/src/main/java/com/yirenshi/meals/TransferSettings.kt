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
    var previewStale by remember { mutableStateOf(false) }
    var revision by remember { mutableLongStateOf(0L) }
    var selected by remember { mutableStateOf(emptySet<TransferCategory>()) }
    var separate by remember { mutableStateOf(emptySet<String>()) }
    var overwriteGoals by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var checkingBase by remember { mutableStateOf(false) }
    val ready = !vm.loadingHealth.value && vm.healthError.value == null && !busy && !checkingBase

    fun showPreview(content: TransferContent) {
        base = vm.snapshot()
        previewStale = false
        revision++
        vm.notice.value = null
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
                saveFile.launch("贪狼化忌生活迁移-v1.json")
            }
        }, enabled = ready && outgoing.isNotEmpty())
        SecondaryAction("选择迁移文件", { openFile.launch(arrayOf("application/json", "text/json", "application/octet-stream")) }, enabled = ready)

        DeviceHealthSettings(onRead = { entries ->
            if (ready && entries.isNotEmpty()) showPreview(TransferContent(health = entries))
        })
        val incoming = file
        val original = base
        val changedAfterPreview = original != null && vm.snapshot() != original
        LaunchedEffect(original, vm.snapshot(), revision) {
            if (original != null && vm.snapshot() != original && file === incoming) previewStale = true
        }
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
            if (previewStale || changedAfterPreview) Text("本机资料在预览后发生变化。刷新预览后请重新核对；旧结果不会提交。", color = MaterialTheme.colorScheme.error)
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
        PrimaryAction(if (previewStale || changedAfterPreview) "刷新预览" else "确认合并所选资料", {
                    if (previewStale || changedAfterPreview) {
                scope.launch {
                    checkingBase = true
                    val refreshed = vm.refreshHealthForTransfer()
                    if (refreshed && file === incoming) {
                        showPreview(incoming)
                        message = "本机资料已变化，预览已刷新；请重新核对后确认。"
                    } else message = vm.notice.value?.text ?: "未能刷新本机资料，请稍后重试。"
                    checkingBase = false
                }
                    } else perform {
                        if (vm.acceptTransfer(merge.base, merge.result)) {
                            message = "已保存，新增 ${merge.added} 条，跳过 ${merge.duplicates + merge.conflicts.size} 条"
                            file = null; base = null
                        } else {
                            previewStale = true
                            message = vm.notice.value?.text ?: "本机资料在预览后发生变化，请刷新预览。"
                        }
                    }
                }, enabled = !preview.isFailure && !busy && !checkingBase && !vm.loadingHealth.value && selected.isNotEmpty() && (TransferCategory.GOALS !in selected || overwriteGoals))
            }
            TextAction("取消本次导入", { file = null; base = null; previewStale = false; message = "已取消"; vm.notice.value = null }, enabled = !busy)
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
