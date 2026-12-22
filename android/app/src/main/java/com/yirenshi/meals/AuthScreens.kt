package com.yirenshi.meals

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Composable
internal fun AuthScreen(
    loading: Boolean,
    notice: AppNotice?,
    serviceAddress: String,
    onAuthenticate: (String, String, Boolean, String?) -> Unit,
    onBack: () -> Unit,
    onSkip: () -> Unit,
    onDismissNotice: () -> Unit,
    onSettings: () -> Unit,
    passwordRecoveryCompletedRevision: Int,
    onRecoverPassword: (String, String, String, String) -> Unit,
) {
    var registering by rememberSaveable { mutableStateOf(false) }
    var recovering by rememberSaveable { mutableStateOf(false) }
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    var inviteCode by remember { mutableStateOf("") }
    var recoveryCode by remember { mutableStateOf("") }
    var recoveryPassword by remember { mutableStateOf("") }
    var recoveryConfirmation by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var attempted by rememberSaveable { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val inviteFocus = remember { FocusRequester() }
    val usernameValid = username.matches(Regex("^[A-Za-z0-9_.-]{3,32}$"))
    val passwordValid = password.length in 8..128
    val confirmationValid = !registering || (confirmation.isNotEmpty() && confirmation == password)
    val recoveryValidation = validatePasswordRecoveryForm(username, recoveryCode, recoveryPassword, recoveryConfirmation)
    val canSubmit = usernameValid && passwordValid && confirmationValid && serviceAddress.isNotBlank() && !loading && !recovering
    fun leaveRecovery() {
        if (loading) return
        recovering = false
        recoveryCode = ""
        recoveryPassword = ""
        recoveryConfirmation = ""
        attempted = false
        onDismissNotice()
    }
    fun switchMode(register: Boolean) {
        if (loading || recovering || register == registering) return
        registering = register
        password = ""
        confirmation = ""
        inviteCode = ""
        passwordVisible = false
        attempted = false
        onDismissNotice()
    }
    LaunchedEffect(passwordRecoveryCompletedRevision) {
        if (passwordRecoveryCompletedRevision > 0) {
            recovering = false
            registering = false
            password = ""
            confirmation = ""
            recoveryCode = ""
            recoveryPassword = ""
            recoveryConfirmation = ""
            attempted = false
        }
    }
    BackHandler(enabled = recovering) { leaveRecovery() }

    Column(
        modifier = Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TextAction(if (recovering) "返回登录" else "返回", if (recovering) ::leaveRecovery else onBack, enabled = !loading)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(if (recovering) "重设密码" else if (registering) "创建账号" else "登录", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                Text(
                    if (recovering) "使用用户名和一次性恢复码，设置新的登录密码。"
                    else if (registering) "登录后只保存个人菜谱与照片。生活和健康记录仍保存在本机。"
                    else "账号用于个人菜谱与照片；不登录也能记录日常。",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            TextAction("服务地址", onSettings, enabled = !loading)
        }
        FeedbackBanner(notice, onDismissNotice)
        when {
            serviceAddress.isBlank() -> AuthStatusNote("尚未设置服务地址", "到设置填写后才能登录、注册或重设密码；本机记录不受影响。", warning = true)
            recovering && notice?.isError == true && (notice.text.contains("429") || notice.text.contains("频繁")) ->
                AuthStatusNote("尝试次数较多", "请稍后再试。", warning = true)
            !recovering && notice?.isError == true && (notice.text.contains("429") || notice.text.contains("过于频繁")) ->
                AuthStatusNote("尝试次数较多", "请稍后再试。登录限制按账号计算，注册限制按网络地址计算。", warning = true)
            !recovering && notice?.isError == true && (notice.text.contains("401") || notice.text.contains("密码不正确")) ->
                AuthStatusNote("账号或密码不正确", "请检查输入后重试。", warning = true)
            !recovering && notice?.isError == true && (notice.text.contains("409") || notice.text.contains("已被占用")) ->
                AuthStatusNote("用户名已被占用", "换一个用户名后重试。", warning = true)
            !recovering && notice?.isError == true && notice.text.contains("邀请码") ->
                AuthStatusNote("邀请码无效或已使用", "检查邀请码后重试；如果当前服务开放注册，可留空。", warning = true)
            notice?.isError == true && notice.text.contains("服务地址") ->
                AuthStatusNote("服务地址不可用", "到设置 › 数据与同步 检查地址后重试。", warning = true)
            notice?.isError == true && (notice.text.contains("连接") || notice.text.contains("超时") || notice.text.contains("网络")) ->
                AuthStatusNote("暂时连不上服务", "本机记录照常可用。检查网络或服务地址后重试。", warning = true)
        }
        Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.secondaryContainer) {
            Text(
                "服务地址：$serviceAddress",
                modifier = Modifier.fillMaxWidth().padding(12.dp),
                color = MaterialTheme.colorScheme.onSecondaryContainer,
                style = MaterialTheme.typography.bodySmall,
            )
        }
        if (recovering) {
            OutlinedTextField(
                value = username, onValueChange = { if (it.length <= 64) username = it },
                modifier = Modifier.fillMaxWidth(), label = { Text("用户名") },
                supportingText = { Text(recoveryValidation.usernameError ?: "3–32 位字母、数字、下划线、点或连字符") },
                singleLine = true, isError = (attempted || username.isNotEmpty()) && recoveryValidation.usernameError != null,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
                keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) }),
            )
            OutlinedTextField(
                value = recoveryCode, onValueChange = { if (it.length <= 64) recoveryCode = it },
                modifier = Modifier.fillMaxWidth(), label = { Text("恢复码") },
                supportingText = { Text(recoveryValidation.recoveryCodeError ?: "输入生成时保存的 32 位大写十六进制恢复码，可粘贴 8 组四位格式") },
                singleLine = true, isError = (attempted || recoveryCode.isNotEmpty()) && recoveryValidation.recoveryCodeError != null,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
                keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) }),
            )
            OutlinedTextField(
                value = recoveryPassword, onValueChange = { if (it.length <= 128) recoveryPassword = it },
                modifier = Modifier.fillMaxWidth(), label = { Text("新密码") },
                supportingText = { Text(recoveryValidation.newPasswordError ?: "8–128 位，可粘贴或使用密码管理器") },
                singleLine = true, isError = (attempted || recoveryPassword.isNotEmpty()) && recoveryValidation.newPasswordError != null,
                visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                trailingIcon = { TextButton(onClick = { passwordVisible = !passwordVisible }) { Text(if (passwordVisible) "隐藏" else "显示") } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Next),
                keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) }),
            )
            OutlinedTextField(
                value = recoveryConfirmation, onValueChange = { if (it.length <= 128) recoveryConfirmation = it },
                modifier = Modifier.fillMaxWidth(), label = { Text("确认新密码") },
                supportingText = { Text(recoveryValidation.confirmationError ?: "再次输入新密码") },
                singleLine = true, isError = (attempted || recoveryConfirmation.isNotEmpty()) && recoveryValidation.confirmationError != null,
                visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                trailingIcon = { TextButton(onClick = { passwordVisible = !passwordVisible }) { Text(if (passwordVisible) "隐藏" else "显示") } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = {
                    attempted = true
                    if (recoveryValidation.valid && serviceAddress.isNotBlank() && !loading) {
                        focus.clearFocus()
                        onRecoverPassword(username, recoveryCode, recoveryPassword, recoveryConfirmation)
                    }
                }),
            )
            PrimaryAction(
                if (loading) "正在重设密码…" else "重设密码",
                onClick = {
                    attempted = true
                    if (recoveryValidation.valid && serviceAddress.isNotBlank() && !loading) {
                        focus.clearFocus()
                        onRecoverPassword(username, recoveryCode, recoveryPassword, recoveryConfirmation)
                    }
                },
                enabled = recoveryValidation.valid && serviceAddress.isNotBlank() && !loading,
            )
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (registering) SecondaryAction("登录", { switchMode(false) }, Modifier.weight(1f), enabled = !loading)
                else PrimaryAction("登录", { switchMode(false) }, modifier = Modifier.weight(1f), enabled = !loading)
                if (registering) PrimaryAction("注册", { switchMode(true) }, modifier = Modifier.weight(1f), enabled = !loading)
                else SecondaryAction("注册", { switchMode(true) }, Modifier.weight(1f), enabled = !loading)
            }
            OutlinedTextField(
                value = username,
                onValueChange = { if (it.length <= 32) username = it },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("用户名") },
                supportingText = { Text(if (attempted && !usernameValid) "请输入 3–32 位字母、数字、下划线、点或连字符" else "3–32 位字母、数字、下划线、点或连字符") },
                singleLine = true,
                isError = (username.isNotEmpty() || attempted) && !usernameValid,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
                keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) }),
            )
            OutlinedTextField(
                value = password,
                onValueChange = { if (it.length <= 128) password = it },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("密码") },
                supportingText = { Text(if (attempted && !passwordValid) "密码长度须为 8–128 位" else "8–128 位。可使用系统密码管理器，也可粘贴。") },
                singleLine = true,
                isError = (password.isNotEmpty() || attempted) && !passwordValid,
                visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                trailingIcon = { TextButton(onClick = { passwordVisible = !passwordVisible }) { Text(if (passwordVisible) "隐藏" else "显示") } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = if (registering) ImeAction.Next else ImeAction.Done),
                keyboardActions = KeyboardActions(onNext = { inviteFocus.requestFocus() }, onDone = {
                    if (!registering) {
                        focus.clearFocus()
                        if (usernameValid && passwordValid && serviceAddress.isNotBlank() && !loading) onAuthenticate(username, password, false, null)
                    }
                }),
            )
            if (registering) {
                OutlinedTextField(
                    value = confirmation,
                    onValueChange = { if (it.length <= 128) confirmation = it },
                    modifier = Modifier.fillMaxWidth().focusRequester(inviteFocus),
                    label = { Text("确认密码") },
                    supportingText = { if ((attempted || confirmation.isNotEmpty()) && !confirmationValid) Text("两次输入的密码不一致") else Text("再次输入上面的密码") },
                    singleLine = true,
                    isError = (attempted || confirmation.isNotEmpty()) && !confirmationValid,
                    visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Next),
                    keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) }),
                )
                OutlinedTextField(
                    value = inviteCode,
                    onValueChange = { if (it.length <= 128) inviteCode = it },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("邀请码（可选）") },
                    supportingText = { Text("当前服务启用邀请码时必填；未启用时可留空。") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                )
            }
            PrimaryAction(
                if (loading) "正在${if (registering) "注册" else "登录"}…" else if (registering) "注册并登录" else "登录",
                onClick = {
                    focus.clearFocus()
                    attempted = true
                    if (canSubmit) onAuthenticate(username, password, registering, inviteCode.trim().takeIf { registering && it.isNotEmpty() })
                },
                enabled = canSubmit,
            )
            if (!registering) {
                TextAction("忘记密码", {
                    recovering = true
                    attempted = false
                    recoveryCode = ""
                    recoveryPassword = ""
                    recoveryConfirmation = ""
                    onDismissNotice()
                }, enabled = !loading, modifier = Modifier.align(Alignment.End))
            }
            TextButton(onClick = onSkip, enabled = !loading, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                Text("先不登录，直接使用")
            }
        }
        Text(
            "饮水、睡眠、运动、计划、短记与提醒仍保存在本机，不随账号同步。",
            modifier = Modifier.align(Alignment.CenterHorizontally),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun AuthStatusNote(title: String, message: String, warning: Boolean) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = if (warning) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.secondaryContainer,
    ) {
        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, fontWeight = FontWeight.SemiBold, color = if (warning) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onSecondaryContainer)
            Text(message, style = MaterialTheme.typography.bodySmall, color = if (warning) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onSecondaryContainer)
        }
    }
}

@Composable
internal fun AuthDoneScreen(
    user: AuthUser?,
    expiresAt: String?,
    isSessionValid: Boolean,
    checkingSession: Boolean,
    onRetry: () -> Unit,
    onContinue: () -> Unit,
    onLogout: () -> Unit,
    onSignIn: () -> Unit,
    continueLabel: String,
    notice: AppNotice?,
) {
    Column(
        Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Spacer(Modifier.weight(1f))
        Text(if (isSessionValid) "已登录" else "登录状态待确认", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold)
        Text(
            if (!isSessionValid) "登录状态尚未确认"
            else buildString {
                append("账号 ")
                append(user?.username ?: "")
                expiresAt?.let {
                    val formatted = runCatching {
                        DateTimeFormatter.ofPattern("yyyy-MM-dd").withZone(ZoneId.systemDefault()).format(Instant.parse(it))
                    }.getOrNull()
                    if (formatted != null) append(" · 登录状态有效至 $formatted")
                }
            },
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (!isSessionValid) {
            Text("离线状态下暂时无法验证会话。可以重试，或稍后继续使用离线菜谱。", color = MaterialTheme.colorScheme.onSurfaceVariant)
            TextAction("重试", onRetry, enabled = !checkingSession)
            TextAction("重新登录", onSignIn, enabled = !checkingSession)
        }
        Text("健康记录和每日目标仍只保存在本机。", color = MaterialTheme.colorScheme.onSurfaceVariant)
        notice?.takeIf { it.isError }?.let { Text(it.text, color = MaterialTheme.colorScheme.error) }
        Spacer(Modifier.weight(1f))
        PrimaryAction(continueLabel, onContinue, enabled = isSessionValid || !checkingSession)
        TextAction("退出登录", onLogout, modifier = Modifier.align(Alignment.CenterHorizontally))
    }
}
