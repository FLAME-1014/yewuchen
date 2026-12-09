package com.yirenshi.meals

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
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
    onSkip: () -> Unit,
    onDismissNotice: () -> Unit,
    onSettings: () -> Unit,
) {
    var registering by rememberSaveable { mutableStateOf(false) }
    var username by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var inviteCode by rememberSaveable { mutableStateOf("") }
    val focus = LocalFocusManager.current
    val inviteFocus = remember { FocusRequester() }
    val usernameValid = username.matches(Regex("^[A-Za-z0-9_.-]{3,32}$"))
    val passwordValid = password.length in 8..128

    Column(
        modifier = Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(if (registering) "注册" else "登录", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                Text("登录后可以保存自己的菜谱和照片；记录仍只存本机。", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            TextAction("服务地址", onSettings)
        }
        FeedbackBanner(notice, onDismissNotice)
        Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.secondaryContainer) {
            Text(
                if (serviceAddress.isBlank()) "请先在设置中填写后端地址，才能登录或注册。离线选菜仍可用。"
                else "服务地址：$serviceAddress",
                modifier = Modifier.fillMaxWidth().padding(12.dp),
                color = MaterialTheme.colorScheme.onSecondaryContainer,
                style = MaterialTheme.typography.bodySmall,
            )
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (registering) SecondaryAction("登录", { registering = false; password = ""; inviteCode = "" }, Modifier.weight(1f))
            else PrimaryAction("登录", { registering = false; inviteCode = "" }, modifier = Modifier.weight(1f))
            if (registering) PrimaryAction("注册", { registering = true }, modifier = Modifier.weight(1f))
            else SecondaryAction("注册", { registering = true; password = "" }, Modifier.weight(1f))
        }
        OutlinedTextField(
            value = username,
            onValueChange = { if (it.length <= 32) username = it },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("用户名") },
            supportingText = { Text("3–32 位字母、数字、下划线、点或连字符") },
            singleLine = true,
            isError = username.isNotEmpty() && !usernameValid,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
            keyboardActions = KeyboardActions(onNext = { focus.moveFocus(FocusDirection.Down) }),
        )
        OutlinedTextField(
            value = password,
            onValueChange = { if (it.length <= 128) password = it },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("口令") },
            supportingText = { Text("8–128 位。可使用系统密码管理器，也可粘贴。") },
            singleLine = true,
            isError = password.isNotEmpty() && !passwordValid,
            visualTransformation = PasswordVisualTransformation(),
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
                value = inviteCode,
                onValueChange = { if (it.length <= 128) inviteCode = it },
                modifier = Modifier.fillMaxWidth().focusRequester(inviteFocus),
                label = { Text("邀请码（可选）") },
                supportingText = { Text("开放注册时可留空；内测邀请码仅在注册时提交。") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
            )
        }
        PrimaryAction(
            if (loading) "正在${if (registering) "注册" else "登录"}…" else if (registering) "注册并登录" else "登录",
            onClick = {
                focus.clearFocus()
                onAuthenticate(username, password, registering, inviteCode.trim().takeIf { registering && it.isNotEmpty() })
            },
            enabled = !loading && usernameValid && passwordValid && serviceAddress.isNotBlank(),
        )
        TextButton(onClick = onSkip, modifier = Modifier.align(Alignment.CenterHorizontally)) {
            Text("先不登录，直接使用")
        }
        Text(
            "登录只同步自建菜谱与照片。Android 的健康记录和每日目标保存在本机。",
            modifier = Modifier.align(Alignment.CenterHorizontally),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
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
) {
    Column(
        Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Spacer(Modifier.weight(1f))
        Text("已登录", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold)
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
        }
        Text("健康记录和每日目标仍只保存在本机。", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.weight(1f))
        PrimaryAction("进入今日", onContinue, enabled = isSessionValid || !checkingSession)
        TextAction("退出登录", onLogout, modifier = Modifier.align(Alignment.CenterHorizontally))
    }
}
