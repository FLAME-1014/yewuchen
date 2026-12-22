package com.yirenshi.meals

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp

@Composable
internal fun AccountLifecycleDialog(
    action: AccountLifecycleAction,
    username: String,
    loading: Boolean,
    notice: AppNotice?,
    onDismissNotice: () -> Unit,
    onDismiss: () -> Unit,
    onSubmit: (String, String, Boolean) -> Unit,
) {
    var currentPassword by remember(action, username) { mutableStateOf("") }
    var confirmUsername by remember(action, username) { mutableStateOf("") }
    var passwordVisible by remember(action) { mutableStateOf(false) }
    var attempted by remember(action) { mutableStateOf(false) }
    var confirming by remember(action) { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val currentPasswordError = currentAccountPasswordError(currentPassword)
    val usernameError = if (action == AccountLifecycleAction.DELETE_ACCOUNT && confirmUsername != username)
        "请逐字输入 $username，大小写必须完全一致" else null

    fun review() {
        if (loading) return
        attempted = true
        if (currentPasswordError == null && usernameError == null) {
            focus.clearFocus()
            confirming = true
        }
    }

    if (confirming) {
        val deleting = action == AccountLifecycleAction.DELETE_ACCOUNT
        AlertDialog(
            onDismissRequest = { if (!loading) confirming = false },
            title = { Text(if (deleting) "确认永久注销账号？" else "生成新的恢复码？") },
            text = {
                Text(when {
                    deleting -> "${accountDeletionConfirmation(username)} 邀请码使用记录会保留。"
                    else -> "恢复码只会在生成成功后显示这一次，请现在保存到安全位置并确认保存后再关闭。重新生成会立即替换整组旧码，所有旧码随即失效。"
                }, color = MaterialTheme.colorScheme.onSurfaceVariant)
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        when {
                            deleting -> {
                                confirming = false
                                onSubmit(currentPassword, confirmUsername, true)
                            }
                            else -> {
                                confirming = false
                                onSubmit(currentPassword, "", false)
                            }
                        }
                    },
                    enabled = !loading,
                ) {
                    Text(when {
                        deleting && loading -> "正在注销…"
                        deleting -> "永久注销账号"
                        loading -> "正在生成…"
                        else -> "生成并替换恢复码"
                    })
                }
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        if (!loading) confirming = false
                    },
                    enabled = !loading,
                ) { Text(if (deleting) "返回修改用户名或密码" else "取消") }
            },
        )
        return
    }

    val deleting = action == AccountLifecycleAction.DELETE_ACCOUNT
    AlertDialog(
        modifier = Modifier.imePadding(),
        onDismissRequest = { if (!loading) onDismiss() },
        title = { Text(action.label) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    if (deleting) "注销需要当前密码、完整用户名和二次确认。${accountDeletionPreview(username)}忘记密码时请先使用恢复码找回密码。"
                    else "恢复码可在忘记密码时重设密码。重新生成会立即使之前整组恢复码失效；新码只在这次成功响应中显示。",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                FeedbackBanner(notice, onDismissNotice)
                LifecyclePasswordField(
                    value = currentPassword,
                    onValueChange = { currentPassword = it; onDismissNotice() },
                    error = currentPasswordError.takeIf { attempted || currentPassword.isNotEmpty() },
                    visible = passwordVisible,
                    onToggleVisibility = { passwordVisible = !passwordVisible },
                    enabled = !loading,
                    onDone = { if (deleting) focus.moveFocus(FocusDirection.Down) else review() },
                )
                if (deleting) {
                    OutlinedTextField(
                        value = confirmUsername,
                        onValueChange = { confirmUsername = it; onDismissNotice() },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("输入用户名以确认") },
                        supportingText = { Text(usernameError ?: "请原样输入 $username，注意大小写") },
                        singleLine = true,
                        enabled = !loading,
                        isError = (attempted || confirmUsername.isNotEmpty()) && usernameError != null,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { review() }),
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = ::review, enabled = !loading) {
                Text(if (loading) "正在${action.label}…" else if (deleting) "继续核对注销" else "继续")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !loading) { Text("取消") } },
    )
}

@Composable
internal fun AccountRecoveryCodesDialog(codes: List<String>, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("立即保存恢复码") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    "这些恢复码仅在此次生成后显示。请现在保存；关闭后无法再次查看。",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    "每个恢复码由 32 位大写十六进制组成，按 8 组四位显示。",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    "重新生成会立即替换整组旧码，所有旧码都会失效。",
                    color = MaterialTheme.colorScheme.error,
                )
                Surface(shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.secondaryContainer) {
                    SelectionContainer {
                        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            codes.forEachIndexed { index, code ->
                                Text("${index + 1}.  ${formatRecoveryCode(code)}", style = MaterialTheme.typography.bodyLarge)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("已保存，关闭") } },
    )
}

@Composable
private fun LifecyclePasswordField(
    value: String,
    onValueChange: (String) -> Unit,
    error: String?,
    visible: Boolean,
    onToggleVisibility: () -> Unit,
    enabled: Boolean,
    onDone: () -> Unit,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = Modifier.fillMaxWidth(),
        label = { Text("当前密码") },
        supportingText = { Text(error ?: "再次输入当前账号密码，8–128 位") },
        singleLine = true,
        enabled = enabled,
        isError = error != null,
        visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
        trailingIcon = { TextButton(onClick = onToggleVisibility, enabled = enabled) { Text(if (visible) "隐藏" else "显示") } },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
    )
}
