package com.yirenshi.meals

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun SettingsScreen(
    viewModel: MealsViewModel,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
    onLogout: () -> Unit,
) {
    var serviceAddress by rememberSaveable(viewModel.serviceAddress.value) { mutableStateOf(viewModel.serviceAddress.value) }
    var restorePreview by remember { mutableStateOf<GoalsBackup?>(null) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val exportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) writeBackupFile(context, uri, viewModel)
    }
    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            scope.launch {
                val raw = runCatching {
                    withContext(Dispatchers.IO) {
                        context.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }
                            ?: throw IOException("无法读取所选文件")
                    }
                }.getOrElse {
                    viewModel.notice.value = AppNotice("无法读取备份，现有目标未更改。${it.message.orEmpty()}", true)
                    return@launch
                }
                if (viewModel.inspectBackup(raw)) restorePreview = viewModel.confirmedBackup.value
            }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().imePadding(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { AppHeader("设置", "目标、账号与本机备份") }
        item { FeedbackBanner(viewModel.notice.value) { viewModel.notice.value = null } }
        item {
            SectionTitle("账号")
            ContentCard {
                val user = viewModel.authUser.value
                Text(if (user == null) "未登录" else "账号 ${user.username}", style = MaterialTheme.typography.titleMedium)
                Text("${if (user == null) "登录后" else "已登录"}可保存自己的菜谱与照片。健康目标始终只存本机。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (user == null) SecondaryAction("登录或注册", onSignIn)
                else SecondaryAction("退出登录", onLogout)
            }
        }
        item {
            SectionTitle("同步服务地址")
            ContentCard {
                Text("登录和个人菜谱使用此地址；离线公共菜谱无需联网。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedTextField(
                    serviceAddress,
                    { serviceAddress = it },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("后端地址") },
                    placeholder = { Text("http://192.168.1.10:3001") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    singleLine = true,
                )
                PrimaryAction("保存服务地址", { if (viewModel.saveServiceAddress(serviceAddress)) serviceAddress = viewModel.serviceAddress.value })
            }
        }
        item {
            SectionTitle("每日目标")
            ContentCard {
                GoalRow("饮水目标", "${viewModel.goals.value.waterMl} mL", "500–5000 mL · 每次 250 mL", onDecrease = { viewModel.changeGoal("water", -250) }, onIncrease = { viewModel.changeGoal("water", 250) }, decreaseEnabled = viewModel.goals.value.waterMl > 500, increaseEnabled = viewModel.goals.value.waterMl < 5_000)
                GoalRow("睡眠目标", formatDuration(viewModel.goals.value.sleepMinutes), "240–720 分钟 · 每次 30 分钟", onDecrease = { viewModel.changeGoal("sleep", -30) }, onIncrease = { viewModel.changeGoal("sleep", 30) }, decreaseEnabled = viewModel.goals.value.sleepMinutes > 240, increaseEnabled = viewModel.goals.value.sleepMinutes < 720)
                GoalRow("运动目标", "${viewModel.goals.value.workoutMinutes} 分钟", "10–120 分钟 · 每次 5 分钟", onDecrease = { viewModel.changeGoal("workout", -5) }, onIncrease = { viewModel.changeGoal("workout", 5) }, decreaseEnabled = viewModel.goals.value.workoutMinutes > 10, increaseEnabled = viewModel.goals.value.workoutMinutes < 120)
                TextAction("恢复默认目标", viewModel::resetGoals)
                Text("修改即保存到本机。Android 当前没有饮水、睡眠、运动或自炊记录流程。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        item {
            SectionTitle("备份与恢复")
            ContentCard {
                Text("只导出本机每日目标，不包含健康记录、账号令牌、会话或服务端菜谱。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                PrimaryAction("导出备份文件", { exportLauncher.launch("贪狼化忌备份.json") })
                SecondaryAction("从备份恢复", { importLauncher.launch(arrayOf("application/json", "text/json", "application/octet-stream")) })
            }
        }
        item {
            SectionTitle("规则")
            ContentCard {
                Text("• 自炊按早、午、晚去重，一天最多三格。")
                Text("• 连续天数按当天至少一餐自炊累计。")
                Text("• 睡眠保存会覆盖昨晚记录，差异超过 30 分钟需二次确认。")
                Text("以上为产品跨端规则。Android 当前未接入健康记录，因此不会产生或导入这些记录。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        item { SecondaryAction("返回", onBack, modifier = Modifier.fillMaxWidth()) }
    }

    restorePreview?.let { preview ->
        ConfirmDialog(
            title = "确认整体恢复",
            message = "已选择：贪狼化忌备份.json\n${preview.summary}\n\n确认后只替换本机每日目标。账号与会话不会改变。",
            confirmText = "确认恢复",
            onConfirm = {
                viewModel.confirmRestore()
                restorePreview = null
            },
            onDismiss = {
                viewModel.cancelRestore()
                restorePreview = null
            },
            destructive = true,
        )
    }
}

@Composable
private fun GoalRow(
    title: String,
    value: String,
    range: String,
    onDecrease: () -> Unit,
    onIncrease: () -> Unit,
    decreaseEnabled: Boolean,
    increaseEnabled: Boolean,
) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.bodyLarge)
                Text(range, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            TextAction("−", onDecrease, enabled = decreaseEnabled)
            Text(value, style = MaterialTheme.typography.bodyLarge)
            TextAction("＋", onIncrease, enabled = increaseEnabled)
        }
    }
}

private fun formatDuration(minutes: Int): String = "${minutes / 60} 小时 ${minutes % 60} 分钟"

private fun writeBackupFile(context: android.content.Context, uri: Uri, viewModel: MealsViewModel) {
    runCatching {
        context.contentResolver.openOutputStream(uri, "wt")?.bufferedWriter(Charsets.UTF_8)?.use {
            it.write(viewModel.backupJson())
        } ?: throw IOException("无法创建备份文件")
    }.onFailure {
        viewModel.notice.value = AppNotice("未能导出备份。${it.message.orEmpty()}", true)
    }.onSuccess {
        viewModel.notice.value = AppNotice("已导出贪狼化忌备份.json")
    }
}
