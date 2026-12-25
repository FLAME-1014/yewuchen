package com.yirenshi.meals

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.math.BigDecimal
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Composable
internal fun SettingsScreen(
    viewModel: MealsViewModel,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
    onLogout: () -> Unit,
    onOpenPage: (AppPage) -> Unit,
    onOpenRecipes: () -> Unit,
    onOpenShopping: () -> Unit,
) {
    var pendingHealthImport by remember { mutableStateOf<List<HealthEntry>?>(null) }
    when (viewModel.page.value) {
        AppPage.SETTINGS_REMINDERS -> SettingsReminderScreen { onOpenPage(AppPage.SETTINGS) }
        AppPage.SETTINGS_PLANS -> SettingsPlansScreen(viewModel) { onOpenPage(AppPage.SETTINGS) }
        AppPage.SETTINGS_ACCOUNT -> AccountSettingsScreen(viewModel, onBack, onSignIn, onLogout, onOpenRecipes)
        AppPage.SETTINGS_HEALTH -> SettingsSubpage("健康数据", { onOpenPage(AppPage.SETTINGS) }) {
            DeviceHealthSettings(onRead = { entries ->
                pendingHealthImport = entries
                viewModel.page.value = AppPage.SETTINGS_BACKUP
            }, onCancel = {
                viewModel.notice.value = null
            })
        }
        AppPage.SETTINGS_BACKUP -> BackupSettingsScreen(
            viewModel,
            pendingHealthImport,
            onInitialHealthConsumed = { pendingHealthImport = null },
            onBack = { onOpenPage(AppPage.SETTINGS) },
        )
        AppPage.SETTINGS_DATA -> SettingsSubpage("数据与同步", onBack) {
            DataSyncSettings(viewModel)
        }
        AppPage.SETTINGS_PRIVACY -> SettingsSubpage("隐私与数据", { onOpenPage(AppPage.SETTINGS) }) {
            PrivacySettings()
        }
        AppPage.SETTINGS_RULES -> SettingsSubpage("使用规则", { onOpenPage(AppPage.SETTINGS) }) {
            UsageRules()
        }
        else -> SettingsRoot(viewModel, onBack, onSignIn, onLogout, onOpenPage, onOpenRecipes, onOpenShopping)
    }
}

@Composable
private fun SettingsRoot(
    viewModel: MealsViewModel,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
    onLogout: () -> Unit,
    onOpenPage: (AppPage) -> Unit,
    onOpenRecipes: () -> Unit,
    onOpenShopping: () -> Unit,
) {
    val user = viewModel.authUser.value

    SettingsSubpageScaffold(title = "设置", onBack = onBack) {
        item { FeedbackBanner(viewModel.notice.value) { viewModel.notice.value = null } }
        item { SettingsListSection("账号") {
            Column {
                SettingsRow("账号与登录", user?.username ?: "未登录") {
                    onOpenPage(AppPage.SETTINGS_ACCOUNT)
                }
                SettingsDivider()
                SettingsRow("我的菜谱", if (user == null) "去登录" else "${viewModel.privateRecipes.value.size} 道") {
                    onOpenRecipes()
                }
                if (user != null) {
                    SettingsDivider()
                    SettingsRow(
                        if (viewModel.logoutInProgress.value) "正在退出…" else "退出登录",
                        "本机记录仍保留",
                        enabled = !viewModel.logoutInProgress.value,
                        danger = true,
                        onClick = onLogout,
                    )
                }
            }
        } }
        item {
            Text("记录只存本机；登录只同步自建菜谱与照片。", modifier = Modifier.padding(horizontal = 4.dp),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        item { SettingsListSection("每日目标") {
            Column {
                GoalRow("饮水", formatWaterGoal(viewModel.goals.value.waterMl), "0.5–5 L · 250 mL/步",
                    { viewModel.changeGoal("water", -250) }, { viewModel.changeGoal("water", 250) },
                    viewModel.goals.value.waterMl > 500, viewModel.goals.value.waterMl < 5_000)
                SettingsDivider()
                GoalRow("睡眠", formatGoalDuration(viewModel.goals.value.sleepMinutes), "4–12 h · 30 min/步",
                    { viewModel.changeGoal("sleep", -30) }, { viewModel.changeGoal("sleep", 30) },
                    viewModel.goals.value.sleepMinutes > 240, viewModel.goals.value.sleepMinutes < 720)
                SettingsDivider()
                GoalRow("运动", "${viewModel.goals.value.workoutMinutes} 分钟", "10–120 min · 5 min/步",
                    { viewModel.changeGoal("workout", -5) }, { viewModel.changeGoal("workout", 5) },
                    viewModel.goals.value.workoutMinutes > 10, viewModel.goals.value.workoutMinutes < 120)
            }
        } }
        item { SettingsListSection("记录与计划") {
            Column {
                SettingsRow("生活计划", "${viewModel.life.value.plans.size + viewModel.life.value.series.size} 项") { onOpenPage(AppPage.SETTINGS_PLANS) }
                SettingsDivider()
                SettingsRow("购物清单", if (viewModel.life.value.basket.rows.isEmpty()) "查看" else "${viewModel.life.value.basket.rows.count { it.complete }}/${viewModel.life.value.basket.rows.size}") { onOpenShopping() }
                SettingsDivider()
                SettingsRow("提醒", "管理时间与重复") { onOpenPage(AppPage.SETTINGS_REMINDERS) }
                SettingsDivider()
                SettingsRow("健康数据", deviceHealthAccessSummary()) { onOpenPage(AppPage.SETTINGS_HEALTH) }
            }
        } }
        item { SettingsListSection("数据") {
            Column {
                SettingsRow("备份与迁移", "导出或恢复本机资料") { onOpenPage(AppPage.SETTINGS_BACKUP) }
                SettingsDivider()
                SettingsRow("数据与同步", "仅本机") { onOpenPage(AppPage.SETTINGS_DATA) }
            }
        } }
        item { SettingsListSection("关于") {
            Column {
                SettingsRow("隐私与数据") { onOpenPage(AppPage.SETTINGS_PRIVACY) }
                SettingsDivider()
                SettingsRow("使用规则") { onOpenPage(AppPage.SETTINGS_RULES) }
                SettingsDivider()
                SettingsRow("版本", "1.0", enabled = false) {}
            }
        } }
        item { Spacer(Modifier.size(8.dp)) }
    }

}

@Composable
private fun SettingsPlansScreen(viewModel: MealsViewModel, onBack: () -> Unit) {
    val context = LocalContext.current
    var day by rememberSaveable { mutableStateOf(HealthDates.today()) }
    var month by rememberSaveable { mutableStateOf(false) }
    var filter by rememberSaveable { mutableStateOf("all") }
    SettingsSubpageScaffold("生活计划", onBack) {
        item {
            ContentCard {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    TextAction(if (month) "周" else "周 ✓", { month = false }, modifier = Modifier.weight(1f))
                    TextAction(if (month) "月 ✓" else "月", { month = true }, modifier = Modifier.weight(1f))
                    TextAction("‹", { day = if (month) plannerMonthDelta(day, -1) else HealthDates.shift(day, -7) })
                    TextAction("›", { day = if (month) plannerMonthDelta(day, 1) else HealthDates.shift(day, 7) })
                }
                TextButton(
                    onClick = {
                        val parts = day.split('-').mapNotNull(String::toIntOrNull)
                        if (parts.size == 3) android.app.DatePickerDialog(context, { _, year, monthIndex, date ->
                            day = "%04d-%02d-%02d".format(year, monthIndex + 1, date)
                        }, parts[0], parts[1] - 1, parts[2]).show()
                    },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) { Text("选择日期 · $day", style = MaterialTheme.typography.titleMedium) }
                Row(Modifier.fillMaxWidth()) {
                    listOf("all" to "全部", "plan" to "计划", "habit" to "习惯").forEach { (key, label) ->
                        androidx.compose.material3.FilterChip(filter == key, { filter = key }, { Text(label) }, modifier = Modifier.weight(1f))
                    }
                }
                val days = if (month) plannerMonthDays(day) else plannerWeekDays(day)
                PlannerCalendarDates(viewModel.life.value, days, day) { day = it }
            }
        }
        item { ContentCard { PlannerSinglePlans(viewModel, day, filter) } }
        item { ContentCard { PlannerSeriesEditor(viewModel, day) } }
        item { PlannerStateEditor(viewModel, day) }
        item { PlannerReviewCard(viewModel.life.value, day, month, { month = !month }) { day = it } }
    }
}

@Composable
private fun AccountSettingsScreen(
    viewModel: MealsViewModel,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
    onLogout: () -> Unit,
    onOpenRecipes: () -> Unit,
) {
    val user = viewModel.authUser.value
    var securityAction by remember(user?.id, viewModel.serviceAddress.value) { mutableStateOf<AccountSecurityAction?>(null) }
    var lifecycleAction by remember(user?.id, viewModel.serviceAddress.value) { mutableStateOf<AccountLifecycleAction?>(null) }
    var recoveryCodes by remember(user?.id, viewModel.serviceAddress.value) { mutableStateOf<List<String>?>(null) }
    val expiry = viewModel.authExpiresAt.value?.let { raw ->
        runCatching {
            DateTimeFormatter.ofPattern("yyyy-MM-dd")
                .withZone(ZoneId.systemDefault())
                .format(Instant.parse(raw))
        }.getOrNull()
    }

    SettingsSubpageScaffold("账号与登录", onBack) {
        item { FeedbackBanner(viewModel.notice.value) { viewModel.notice.value = null } }
        item {
            SettingsSection("账号状态") {
                if (user == null) {
                    Text("未登录", style = MaterialTheme.typography.titleMedium)
                    Text("登录后可以保存自己的菜谱与照片。本机生活记录仍由这台设备保存。",
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    PrimaryAction("登录或注册", onSignIn)
                } else {
                    Text(user.username, style = MaterialTheme.typography.titleMedium)
                    Text(
                        when {
                            viewModel.sessionAuthenticated.value && expiry != null -> "会话有效至 $expiry"
                            viewModel.sessionCheckInProgress.value -> "正在检查登录状态"
                            else -> "暂时无法验证服务会话，本机记录仍可使用"
                        },
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Text("健康记录、每日目标和生活计划只保存在本机。登录只同步个人菜谱与照片。",
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (!viewModel.sessionAuthenticated.value) TextAction("重新登录", onSignIn)
                    PrimaryAction(if (viewModel.logoutInProgress.value) "正在退出…" else "退出登录", onLogout,
                        enabled = !viewModel.logoutInProgress.value && !viewModel.accountSecurityInProgress.value)
                }
                SecondaryAction("我的菜谱", onOpenRecipes, enabled = !viewModel.logoutInProgress.value && !viewModel.accountSecurityInProgress.value)
            }
        }
        if (user != null && viewModel.sessionAuthenticated.value) {
            item { SettingsListSection("账号安全") {
                Column {
                    SettingsAction("修改密码", "重新验证当前密码；其他已登录端将失效", enabled = !viewModel.logoutInProgress.value && !viewModel.accountSecurityInProgress.value) {
                        viewModel.accountSecurityNotice.value = null
                        securityAction = AccountSecurityAction.CHANGE_PASSWORD
                    }
                    SettingsDivider()
                    SettingsAction("退出其他会话", "退出其他登录会话，本机保持登录", enabled = !viewModel.logoutInProgress.value && !viewModel.accountSecurityInProgress.value) {
                        viewModel.accountSecurityNotice.value = null
                        securityAction = AccountSecurityAction.REVOKE_OTHER_SESSIONS
                    }
                    SettingsDivider()
                    SettingsAction("生成恢复码", "重新验证当前密码；新码会立即替换并使旧码失效", enabled = !viewModel.logoutInProgress.value && !viewModel.accountSecurityInProgress.value) {
                        viewModel.accountSecurityNotice.value = null
                        lifecycleAction = AccountLifecycleAction.GENERATE_RECOVERY_CODES
                    }
                }
            } }
            item { SettingsSection("注销账号") {
                Text(accountDeletionPreview(user.username),
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                SettingsAction("永久注销账号", "需要当前密码和完整用户名，并进行两次确认",
                    enabled = !viewModel.logoutInProgress.value && !viewModel.accountSecurityInProgress.value, danger = true) {
                    viewModel.accountSecurityNotice.value = null
                    lifecycleAction = AccountLifecycleAction.DELETE_ACCOUNT
                }
            } }
        }
    }
    securityAction?.takeIf { viewModel.sessionAuthenticated.value }?.let { action ->
        AccountSecurityDialog(
            action = action, loading = viewModel.accountSecurityInProgress.value,
            notice = viewModel.accountSecurityNotice.value,
            onDismissNotice = { viewModel.accountSecurityNotice.value = null },
            onDismiss = { securityAction = null; viewModel.accountSecurityNotice.value = null },
            onSubmit = { current, next, confirmation ->
                viewModel.submitAccountSecurity(action, current, next, confirmation) { securityAction = null }
            },
        )
    }
    lifecycleAction?.takeIf { viewModel.sessionAuthenticated.value && user != null }?.let { action ->
        AccountLifecycleDialog(
            action = action, username = user?.username.orEmpty(),
            loading = viewModel.accountSecurityInProgress.value,
            notice = viewModel.accountSecurityNotice.value,
            onDismissNotice = { viewModel.accountSecurityNotice.value = null },
            onDismiss = { lifecycleAction = null; viewModel.accountSecurityNotice.value = null },
            onSubmit = { currentPassword, confirmUsername, secondConfirmed ->
                viewModel.submitAccountLifecycle(action, currentPassword, confirmUsername, secondConfirmed) { codes ->
                    lifecycleAction = null
                    viewModel.accountSecurityNotice.value = null
                    recoveryCodes = codes
                }
            },
        )
    }
    recoveryCodes?.let { codes -> AccountRecoveryCodesDialog(codes) { recoveryCodes = null } }
}

@Composable
private fun BackupSettingsScreen(
    viewModel: MealsViewModel,
    initialHealthEntries: List<HealthEntry>?,
    onInitialHealthConsumed: () -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var pendingExport by rememberSaveable { mutableStateOf<String?>(null) }
    val preview = viewModel.restorePreview.value
    val loading = viewModel.restoreBusy.value
    LaunchedEffect(initialHealthEntries) {
        if (!initialHealthEntries.isNullOrEmpty()) viewModel.notice.value = AppNotice("已读取 ${initialHealthEntries.size} 条设备记录，请在下方迁移预览中确认导入。")
    }
    val exportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) scope.launch {
            try {
                val raw = pendingExport ?: viewModel.backupJson()
                withContext(Dispatchers.IO) {
                    val stream = context.contentResolver.openOutputStream(uri, "wt") ?: throw IOException("无法创建备份文件")
                    stream.bufferedWriter(Charsets.UTF_8).use { it.write(raw) }
                }
                viewModel.notice.value = AppNotice("已导出贪狼化忌备份.json")
            } catch (error: CancellationException) { throw error }
            catch (error: Exception) { viewModel.notice.value = AppNotice("未能导出备份。${error.message.orEmpty()}", true) }
            finally { pendingExport = null }
        }
    }
    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) viewModel.inspectBackup(uri)
    }

    SettingsSubpageScaffold(title = "备份与恢复", onBack = onBack) {
        item { FeedbackBanner(viewModel.notice.value) { viewModel.notice.value = null } }
        item { SettingsSection("本机备份") {
            Text("完整备份包含每日目标、健康与生活记录、计划、收藏、采购进度、提醒和可用的餐次照片；仅数据备份不含照片。个人账号菜谱仍保存在服务端。",
                color = MaterialTheme.colorScheme.onSurfaceVariant)
            SettingsAction("导出完整备份（含照片）", "餐次照片随本机资料一并保存", enabled = !loading) {
                scope.launch {
                    try {
                        pendingExport = viewModel.backupJson()
                        exportLauncher.launch("贪狼化忌备份.json")
                    } catch (error: CancellationException) { throw error }
                    catch (error: Exception) { viewModel.notice.value = AppNotice("无法创建备份。${error.message.orEmpty()}", true) }
                }
            }
            SettingsAction("导出仅数据备份（不含照片）", "仅 JSON 资料；恢复后附件会标为不可用", enabled = !loading) {
                scope.launch {
                    try {
                        pendingExport = viewModel.jsonOnlyBackup()
                        exportLauncher.launch("贪狼化忌仅数据备份.json")
                    } catch (error: CancellationException) { throw error }
                    catch (error: Exception) { viewModel.notice.value = AppNotice("无法创建仅数据备份。${error.message.orEmpty()}", true) }
                }
            }
            SettingsAction("从备份恢复", "选择文件并先查看覆盖范围", enabled = !loading) {
                viewModel.cancelRestore()
                importLauncher.launch(arrayOf("application/json", "text/json", "application/octet-stream"))
            }
        } }
        item { TransferSettings(viewModel, initialHealthEntries, onInitialHealthConsumed) }
        item {
            if (loading) LoadingOrMessage(true, "正在读取备份…")
        }
    }

    if (preview != null) {
        val current = viewModel.snapshot()
        LaunchedEffect(preview, current, loading) {
            while (!loading && !preview.stale && viewModel.restorePreview.value === preview) {
                val reminders = withContext(Dispatchers.IO) {
                    runCatching { ReminderEngine.restoreStateSnapshot(context) }.getOrNull()
                }
                val updatedPreview = preview.afterLiveSnapshot(current, reminders)
                if (updatedPreview !== preview) {
                    if (!viewModel.restoreBusy.value && viewModel.restorePreview.value === preview) {
                        viewModel.restorePreview.value = updatedPreview
                    }
                    break
                }
                delay(1_000)
            }
        }
        val analysis = remember(preview.backup, preview.current, preview.reminderSummary) {
            restoreAnalysis(preview.backup, preview.current, preview.reminderSummary.rules, preview.reminderSummary)
        }
        val canConfirm = !loading && !preview.stale && current == preview.current
        AlertDialog(
            onDismissRequest = viewModel::cancelRestore,
            title = { Text("覆盖本机资料？") },
            text = {
                Column(
                    Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("恢复会覆盖适用类别中的当前资料，且不可撤销。先导出本机资料可保留退路。")
                    SettingsFactRow("备份文件", preview.fileName)
                    SettingsFactRow("文件时间", preview.modifiedAt?.let(::formatTimestamp) ?: "文件系统未提供时间")
                    SettingsFactRow("备份内容", analysis.backupSummary)
                    SettingsFactRow("当前本机", analysis.currentSummary)
                    Text("恢复变化", style = MaterialTheme.typography.labelLarge)
                    analysis.differenceSummary.lines().forEach { difference ->
                        Text(difference, style = MaterialTheme.typography.bodySmall)
                    }
                    Text(analysis.versionNote, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = preview.acknowledged, enabled = canConfirm, onCheckedChange = { checked ->
                            if (!viewModel.restoreBusy.value && viewModel.restorePreview.value === preview) {
                                viewModel.restorePreview.value = preview.copy(acknowledged = checked)
                            }
                        })
                        Text("我已了解恢复后不可撤销", modifier = Modifier.weight(1f))
                    }
                    if (preview.stale) Text(RESTORE_CONFLICT, color = MaterialTheme.colorScheme.error)
                    preview.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    TextAction("先导出当前数据", {
                        scope.launch {
                            try {
                                pendingExport = viewModel.backupJson()
                                exportLauncher.launch("贪狼化忌备份-恢复前.json")
                            } catch (error: CancellationException) { throw error }
                            catch (error: Exception) { viewModel.notice.value = AppNotice("无法导出当前数据。${error.message.orEmpty()}", true) }
                        }
                    })
                }
            },
            confirmButton = {
                if (preview.stale) {
                    TextAction("刷新预览", viewModel::refreshRestore, enabled = !loading)
                } else {
                    TextAction(if (loading) "恢复中…" else "覆盖并恢复", { viewModel.confirmRestore(preview) },
                        enabled = canConfirm && preview.acknowledged)
                }
            },
            dismissButton = { TextAction("取消", viewModel::cancelRestore, enabled = !loading) },
        )
    }
}

@Composable
private fun DataSyncSettings(viewModel: MealsViewModel) {
    var serviceAddress by rememberSaveable(viewModel.serviceAddress.value) { mutableStateOf(viewModel.serviceAddress.value) }
    var resetGoals by rememberSaveable { mutableStateOf(false) }
    SettingsSection("数据与同步") {
        Text("每日目标、健康记录、生活计划、心情和短记只保存在本机，不会自动上传或随账号同步。登录用于账号及个人菜谱、照片。",
            color = MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedTextField(serviceAddress, { serviceAddress = it }, modifier = Modifier.fillMaxWidth(),
            label = { Text("服务地址") }, placeholder = { Text("http://192.168.1.10:3001") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), singleLine = true)
        PrimaryAction("保存服务地址", {
            if (viewModel.saveServiceAddress(serviceAddress)) serviceAddress = viewModel.serviceAddress.value
        })
        SettingsRow("恢复默认目标", "2 L / 8 h / 30 min") { resetGoals = true }
        Text("服务地址变更会清除当前账号会话；请使用局域网地址连接开发机。",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    if (resetGoals) AlertDialog(
        onDismissRequest = { resetGoals = false },
        title = { Text("恢复默认目标？") },
        text = { Text("饮水将设为 2 L，睡眠设为 8 小时，运动设为 30 分钟。") },
        confirmButton = { TextAction("恢复默认", { resetGoals = false; viewModel.resetGoals() }) },
        dismissButton = { TextAction("取消", { resetGoals = false }) },
    )
}

@Composable
private fun PrivacySettings() {
    SettingsSection("隐私与数据") {
        Text("健康记录、生活计划、每日目标、心情和短记只保存在这台设备，不会自动上传或随账号同步。需要换机时，可从设置手动导出备份。")
        Text("登录后仅个人菜谱与照片保存在账号中。退出登录不会删除本机记录或服务端菜谱。")
        Text("设备健康数据只在用户授权后读取，并在导入前展示预览。")
    }
}

@Composable
private fun UsageRules() {
    SettingsSection("使用规则") {
        Text("饮水和运动按日累计。每个起床日期保留一条睡眠记录，时长相差超过 30 分钟时需确认覆盖。")
        Text("重复计划按星期生成单次安排。完成、跳过和改期只影响对应日期，已有历史会保留。")
        Text("恢复备份会覆盖文件中包含的本机类别，确认后不能撤销。")
    }
}

@Composable
private fun SettingsReminderScreen(onBack: () -> Unit) {
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Row(Modifier.fillMaxWidth().padding(start = 8.dp, top = 4.dp, bottom = 4.dp)) {
            SettingsBackButton(onBack)
        }
        Text("提醒", Modifier.padding(horizontal = 20.dp), fontSize = 28.sp, lineHeight = 36.sp,
            fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onBackground)
        Box(Modifier.fillMaxWidth().weight(1f).imePadding()) { ReminderSettings() }
    }
}

@Composable
private fun SettingsSubpage(title: String, onBack: () -> Unit, content: @Composable () -> Unit) {
    SettingsSubpageScaffold(title, onBack) { item { content() } }
}

@Composable
private fun SettingsSubpageScaffold(title: String, onBack: () -> Unit, content: androidx.compose.foundation.lazy.LazyListScope.() -> Unit) {
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Row(
            Modifier.fillMaxWidth().padding(start = 8.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SettingsBackButton(onBack)
        }
        LazyColumn(
            modifier = Modifier.fillMaxWidth().weight(1f).imePadding(),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(start = 20.dp, end = 20.dp, top = 4.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            item {
                Text(title, fontSize = 28.sp, lineHeight = 36.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onBackground)
            }
            content()
        }
    }
}

@Composable
private fun SettingsBackButton(onBack: () -> Unit) {
    val iconColor = MaterialTheme.colorScheme.onSurface
    Box(
        Modifier.size(44.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surface)
            .clickable(onClick = onBack)
            .semantics { contentDescription = "返回"; role = Role.Button },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(20.dp)) {
            val stroke = 1.6.dp.toPx()
            val start = Offset(size.width * 0.62f, size.height * 0.2f)
            val middle = Offset(size.width * 0.32f, size.height * 0.5f)
            val end = Offset(size.width * 0.62f, size.height * 0.8f)
            drawLine(iconColor, start, middle, strokeWidth = stroke, cap = StrokeCap.Round)
            drawLine(iconColor, middle, end, strokeWidth = stroke, cap = StrokeCap.Round)
        }
    }
}

@Composable
private fun SettingsSection(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, modifier = Modifier.padding(start = 2.dp, top = 4.dp),
            style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        ContentCard(content)
    }
}

@Composable
private fun SettingsListSection(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            title,
            modifier = Modifier.padding(start = 8.dp, top = 4.dp),
            fontSize = 13.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(12.dp),
            color = MaterialTheme.colorScheme.surface,
        ) {
            content()
        }
    }
}

@Composable
private fun SettingsDivider() {
    androidx.compose.material3.HorizontalDivider(
        modifier = Modifier.padding(start = 14.dp),
        color = MaterialTheme.colorScheme.outline,
        thickness = 1.dp,
    )
}

@Composable
private fun SettingsFactRow(label: String, value: String) {
    Column(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, Modifier.fillMaxWidth(), style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun SettingsRow(
    title: String,
    value: String = "",
    enabled: Boolean = true,
    danger: Boolean = false,
    onClick: () -> Unit,
) {
    val chevronColor = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp).clip(RoundedCornerShape(4.dp))
            .clickable(enabled = enabled, onClick = onClick, role = Role.Button)
            .padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            title,
            modifier = Modifier.weight(1f),
            fontSize = 16.sp,
            color = when {
                !enabled -> MaterialTheme.colorScheme.onSurfaceVariant
                danger -> MaterialTheme.colorScheme.error
                else -> MaterialTheme.colorScheme.onSurface
            },
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (value.isNotBlank()) {
            Spacer(Modifier.width(8.dp))
            Text(
                value,
                modifier = Modifier.widthIn(max = 132.dp),
                fontSize = 14.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.End,
            )
        }
        Spacer(Modifier.width(8.dp))
        Canvas(Modifier.size(16.dp)) {
            val stroke = 1.4.dp.toPx()
            val start = Offset(size.width * 0.38f, size.height * 0.2f)
            val middle = Offset(size.width * 0.66f, size.height * 0.5f)
            val end = Offset(size.width * 0.38f, size.height * 0.8f)
            drawLine(chevronColor, start, middle, strokeWidth = stroke, cap = StrokeCap.Round)
            drawLine(chevronColor, middle, end, strokeWidth = stroke, cap = StrokeCap.Round)
        }
    }
}

@Composable
private fun SettingsAction(title: String, detail: String, enabled: Boolean = true, danger: Boolean = false, onClick: () -> Unit) {
    Column {
        SettingsRow(title, enabled = enabled, danger = danger, onClick = onClick)
        Text(detail, modifier = Modifier.padding(start = 12.dp, bottom = 4.dp),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
        Row(
            Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(title, fontSize = 15.sp, color = MaterialTheme.colorScheme.onSurface)
                Text(range, fontSize = 11.sp, lineHeight = 15.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            GoalStepperAction("减少$title", decreaseEnabled, onDecrease, drawPlus = false)
            Text(value, modifier = Modifier.widthIn(min = 60.dp), fontSize = 14.sp, textAlign = TextAlign.End, color = MaterialTheme.colorScheme.onSurface)
            GoalStepperAction("增加$title", increaseEnabled, onIncrease, drawPlus = true)
        }
    }
}

@Composable
private fun GoalStepperAction(label: String, enabled: Boolean, onClick: () -> Unit, drawPlus: Boolean) {
    val iconColor = MaterialTheme.colorScheme.onSurface
    val surfaceColor = MaterialTheme.colorScheme.surfaceVariant
    Box(
        Modifier.size(44.dp).clip(CircleShape)
            .background(surfaceColor.copy(alpha = if (enabled) 1f else 0.4f))
            .clickable(enabled = enabled, onClick = onClick, role = Role.Button)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(16.dp)) {
            val stroke = 1.7.dp.toPx()
            val centerX = size.width / 2f
            val centerY = size.height / 2f
            drawLine(iconColor, Offset(centerX - size.width * 0.32f, centerY),
                Offset(centerX + size.width * 0.32f, centerY), strokeWidth = stroke, cap = StrokeCap.Round)
            if (drawPlus) {
                drawLine(iconColor, Offset(centerX, centerY - size.height * 0.32f),
                    Offset(centerX, centerY + size.height * 0.32f), strokeWidth = stroke, cap = StrokeCap.Round)
            }
        }
    }
}

private data class RestoreAnalysis(val backupSummary: String, val currentSummary: String, val differenceSummary: String, val versionNote: String)

private fun restoreAnalysis(
    backup: HealthBackup,
    current: HealthData,
    currentReminderCount: Int,
    currentReminderSummary: ReminderStateSummary?,
): RestoreAnalysis {
    val backedEntries = backup.entries
    val backupLife = backup.life
    val backupEntryCount = backedEntries?.size
    val currentEntryCount = current.entries.size
    val backupPlanCount = backupLife?.plans?.size
    val currentPlanCount = current.life.plans.size
    val backupSeriesCount = backupLife?.series?.size
    val currentSeriesCount = current.life.series.size
    val backupStateCount = backupLife?.states?.size
    val currentStateCount = current.life.states.size
    val backupMealCount = backupLife?.meals?.size
    val currentMealCount = current.life.meals.size
    val backupPhotoCount = backupLife?.meals?.count { it.photoId != null }
    val unavailablePhotoCount = unavailableBackupPhotoCount(backup)
    val backupFavorites = backupLife?.favorites?.size
    val currentFavorites = current.life.favorites.size
    val backupGroceryRows = backupLife?.basket?.rows?.size
    val currentGroceryRows = current.life.basket.rows.size
    val backupReminders = backup.reminderRules?.let(ReminderEngine::validateBackup)
    val facts = listOfNotNull(
        "饮水 ${backup.goals.waterMl} mL",
        "睡眠 ${backup.goals.sleepMinutes} 分钟（${formatDuration(backup.goals.sleepMinutes)}）",
        "运动 ${backup.goals.workoutMinutes} 分钟",
        backupEntryCount?.let { "健康记录 $it 条" },
        backupPlanCount?.let { "计划 $it 项" },
        backupSeriesCount?.let { "重复事项 $it 个 · 完成/跳过 ${backupLife?.occurrences?.size ?: 0} 次" },
        backupStateCount?.let { "状态短记 $it 天" },
        backupMealCount?.let { "共 $it 餐" },
        backupPhotoCount?.let { if (backup.mediaIncluded) "餐次照片 " + (it - unavailablePhotoCount) + " 张可用" + (if (unavailablePhotoCount == 0) "" else " · 附件不可用 " + unavailablePhotoCount + " 张") else "仅数据备份 · 不含餐次照片（附件不可用 " + it + " 张）" },
        backupFavorites?.let { "收藏 $it 道" },
        backupGroceryRows?.let { "采购食材 $it 种" },
        backup.reminderRules?.let {
            val rules = currentReminderSummary
            val reminderState = if (rules == null) "提醒状态不可读" else
                "${rules.enabledRules} 条启用，${rules.pendingInstances} 个待触发，${rules.snoozedInstances} 个稍后，${rules.postedNotifications} 条通知"
            "提醒规则 $backupReminders 条（恢复后全部暂停） · 本机 $reminderState"
        },
    )
    val currentFacts = listOfNotNull(
        "饮水 ${current.goals.waterMl} mL",
        "睡眠 ${current.goals.sleepMinutes} 分钟（${formatDuration(current.goals.sleepMinutes)}）",
        "运动 ${current.goals.workoutMinutes} 分钟",
        "$currentEntryCount 条健康记录",
        "$currentPlanCount 项计划",
        "$currentSeriesCount 个重复事项 · ${current.life.occurrences.size} 次完成/跳过",
        "${currentStateCount} 天状态短记",
        "$currentMealCount 餐",
        "$currentFavorites 道收藏",
        "${currentGroceryRows} 种采购食材",
        currentReminderSummary?.let {
            "提醒规则 ${it.rules} 条（${it.enabledRules} 条启用），${it.pendingInstances} 个待触发，${it.snoozedInstances} 个稍后，${it.postedNotifications} 条通知"
        } ?: "$currentReminderCount 条提醒，实例状态不可读",
    )
    val differences = listOf(
        "饮水 ${backup.goals.waterMl} mL → ${current.goals.waterMl} mL；恢复后 ${backup.goals.waterMl} mL",
        "睡眠 ${backup.goals.sleepMinutes} 分钟 → ${current.goals.sleepMinutes} 分钟；恢复后 ${backup.goals.sleepMinutes} 分钟",
        "运动 ${backup.goals.workoutMinutes} 分钟 → ${current.goals.workoutMinutes} 分钟；恢复后 ${backup.goals.workoutMinutes} 分钟",
        "健康记录 ${backupEntryCount?.toString() ?: "未包含"} → $currentEntryCount；恢复后 ${backupEntryCount?.toString() ?: "保留本机 $currentEntryCount 条"}",
        "单次计划 ${backupPlanCount?.toString() ?: "未包含"} → $currentPlanCount；恢复后 ${backupPlanCount?.toString() ?: "保留本机 $currentPlanCount 项"}",
        "重复计划 ${backupSeriesCount?.toString() ?: "未包含"} → $currentSeriesCount；恢复后 ${backupSeriesCount?.toString() ?: "保留本机 $currentSeriesCount 项"}",
        "发生记录 ${backupLife?.occurrences?.size?.toString() ?: "未包含"} → ${current.life.occurrences.size}；恢复后 ${backupLife?.occurrences?.size?.toString() ?: "保留本机 ${current.life.occurrences.size} 项"}",
        "状态短记 ${backupStateCount?.toString() ?: "未包含"} → $currentStateCount；恢复后 ${backupStateCount?.toString() ?: "保留本机 $currentStateCount 天"}",
        "餐次 ${backupMealCount?.toString() ?: "未包含"} → $currentMealCount；恢复后 ${backupMealCount?.toString() ?: "保留本机 $currentMealCount 餐"}",
        "餐次照片 " + (backupPhotoCount?.let { "备份 " + it + " 张，其中 " + unavailablePhotoCount + " 张不可用" } ?: "未包含") + "；缺失照片仅标记不可用并保留餐次与当天状态",
        "收藏 ${backupFavorites?.toString() ?: "未包含"} → $currentFavorites；恢复后 ${backupFavorites?.toString() ?: "保留本机 $currentFavorites 道"}",
        "采购食材 ${backupGroceryRows?.toString() ?: "未包含"} → $currentGroceryRows；恢复后 ${backupGroceryRows?.toString() ?: "保留本机 $currentGroceryRows 项"}",
        "提醒 ${backupReminders?.let { "备份 $it 条规则" } ?: "备份未包含"} → 本机 ${currentReminderSummary?.rules ?: currentReminderCount} 条规则；恢复后 ${backupReminders?.let { "$it 条全部暂停并清除稍后/通知实例" } ?: "保留本机规则及实例"}",
        if (backup.life == null) "公开/个人菜份数及做菜进度未包含 → 保留本机现值；旧版恢复后保留本机"
        else "公开菜份数 ${backupLife?.basket?.publicPicks?.values?.sum() ?: 0} → ${current.life.basket.publicPicks.values.sum()}；恢复后 ${backupLife?.basket?.publicPicks?.values?.sum() ?: 0} · 个人菜份数 ${backupLife?.basket?.privatePicks?.values?.sum() ?: 0} → ${current.life.basket.privatePicks.values.sum()}；恢复后 ${backupLife?.basket?.privatePicks?.values?.sum() ?: 0} · 做菜进度 ${if (backupLife?.kitchen == null) "无" else "有"} → ${if (current.life.kitchen == null) "无" else "有"}；恢复后 ${if (backupLife?.kitchen == null) "清除" else "按备份"}",
    )
    val notes = buildList {
        if (backup.entries == null) add("旧版目标备份只恢复目标，其余健康记录保留本机。")
        if (backup.life == null) add("文件未包含的计划、收藏、采购和做菜进度保留本机。")
        if (backup.reminderRules == null) add("文件未包含的提醒保留本机。")
        add("个人账号菜谱与照片不包含在本机备份中。")
        if (unavailablePhotoCount > 0) add("有 " + unavailablePhotoCount + " 张餐次照片缺失或校验失败；餐次与当天状态仍会恢复，可重新选择或重新导出含照片备份。")
    }.joinToString(" ")
    return RestoreAnalysis(
        backupSummary = facts.joinToString(" · "),
        currentSummary = currentFacts.joinToString(" · "),
        differenceSummary = differences.joinToString("\n"),
        versionNote = notes,
    )
}

@Composable
private fun deviceHealthAccessSummary(): String {
    val context = LocalContext.current
    if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return "仅文件导入"
    val granted = DEVICE_HEALTH_PERMISSIONS.count {
        androidx.core.content.ContextCompat.checkSelfPermission(context, it) == android.content.pm.PackageManager.PERMISSION_GRANTED
    }
    return when {
        granted == DEVICE_HEALTH_PERMISSIONS.size -> "已授权读取"
        granted > 0 -> "部分授权"
        else -> "未授权"
    }
}

private fun formatDuration(minutes: Int): String = "${minutes / 60} 小时 ${minutes % 60} 分钟"

private fun formatGoalDuration(minutes: Int): String = if (minutes % 60 == 0) {
    "${minutes / 60} 小时"
} else formatDuration(minutes)

private fun formatWaterGoal(milliliters: Int): String =
    "${BigDecimal.valueOf(milliliters.toLong(), 3).stripTrailingZeros().toPlainString()} L"

internal fun backupMetadata(context: android.content.Context, uri: android.net.Uri): Pair<String, Long?> {
    val result = runCatching {
        context.contentResolver.query(uri,
            arrayOf(android.provider.OpenableColumns.DISPLAY_NAME, android.provider.DocumentsContract.Document.COLUMN_LAST_MODIFIED), null, null, null)?.use { cursor ->
            if (!cursor.moveToFirst()) null else {
                val nameIndex = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                val modifiedIndex = cursor.getColumnIndex(android.provider.DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                (if (nameIndex >= 0) cursor.getString(nameIndex) else null) to
                    (if (modifiedIndex >= 0 && !cursor.isNull(modifiedIndex)) cursor.getLong(modifiedIndex) else null)
            }
        }
    }.getOrNull()
    return (result?.first?.takeIf(String::isNotBlank) ?: "所选备份") to result?.second
}

private fun formatTimestamp(epochMillis: Long): String = runCatching {
    DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZoneId.systemDefault()).format(Instant.ofEpochMilli(epochMillis))
}.getOrDefault("文件时间未知")

internal fun readHealthBackup(input: InputStream): String {
    val bytes = ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) {
        val length = input.read(buffer)
        if (length < 0) break
        require(bytes.size() + length <= MAX_HEALTH_BYTES) { "文件超过 16 MiB 上限" }
        bytes.write(buffer, 0, length)
    }
    return bytes.toString("UTF-8")
}
