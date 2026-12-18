package com.yirenshi.meals

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
internal fun AccountSecurityDialog(
    action: AccountSecurityAction,
    loading: Boolean,
    notice: AppNotice?,
    onDismissNotice: () -> Unit,
    onDismiss: () -> Unit,
    onSubmit: (String, String, String) -> Unit,
) {
    // Deliberately keep passwords only in this dialog's in-memory composition.
    var currentPassword by remember(action) { mutableStateOf("") }
    var newPassword by remember(action) { mutableStateOf("") }
    var confirmation by remember(action) { mutableStateOf("") }
    var passwordVisible by remember(action) { mutableStateOf(false) }
    var attempted by remember(action) { mutableStateOf(false) }
    var confirming by remember(action) { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val validation = validateAccountSecurityForm(action, currentPassword, newPassword, confirmation)
    val changingPassword = action == AccountSecurityAction.CHANGE_PASSWORD
    fun review() {
        if (loading) return
        attempted = true
        if (validation.valid) {
            focus.clearFocus()
            confirming = true
        }
    }

    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text("确认${action.label}？") },
            text = {
                Text(if (changingPassword)
                    "新密码保存后，此账号在其他已登录端的会话将失效，需要用新密码重新登录。本机保持登录，本机记录不受影响。"
                else "此账号在其他已登录端的会话将失效，需要重新登录。本机当前会话保持登录，本机记录不受影响。")
            },
            confirmButton = {
                TextButton(onClick = {
                    confirming = false
                    onSubmit(currentPassword, newPassword, confirmation)
                }) { Text(if (changingPassword) "确认修改密码" else "确认退出其他会话") }
            },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text("返回检查") } },
        )
        return
    }

    AlertDialog(
        modifier = Modifier.imePadding(),
        onDismissRequest = { if (!loading) onDismiss() },
        title = { Text(action.label) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(if (changingPassword) "请验证当前密码，再设置新密码。修改后其他已登录端需要重新登录，本机保持登录。"
                    else "请验证当前密码，退出此账号的其他登录会话。本机保持登录。",
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                FeedbackBanner(notice, onDismissNotice)
                AccountPasswordField(
                    label = "当前密码", value = currentPassword,
                    onValueChange = { currentPassword = it; onDismissNotice() },
                    error = validation.currentPasswordError.takeIf { attempted || currentPassword.isNotEmpty() },
                    hint = "再次输入当前账号密码，8–128 位",
                    visible = passwordVisible, onToggleVisibility = { passwordVisible = !passwordVisible },
                    enabled = !loading, last = !changingPassword,
                    onNext = { focus.moveFocus(FocusDirection.Down) }, onDone = ::review,
                )
                if (changingPassword) {
                    AccountPasswordField(
                        label = "新密码", value = newPassword,
                        onValueChange = { newPassword = it; onDismissNotice() },
                        error = validation.newPasswordError.takeIf { attempted || newPassword.isNotEmpty() },
                        hint = "8–128 位，可粘贴或使用密码管理器",
                        visible = passwordVisible, onToggleVisibility = { passwordVisible = !passwordVisible },
                        enabled = !loading, last = false,
                        onNext = { focus.moveFocus(FocusDirection.Down) }, onDone = ::review,
                    )
                    AccountPasswordField(
                        label = "确认新密码", value = confirmation,
                        onValueChange = { confirmation = it; onDismissNotice() },
                        error = validation.confirmationError.takeIf { attempted || confirmation.isNotEmpty() },
                        hint = "再次输入上面的新密码",
                        visible = passwordVisible, onToggleVisibility = { passwordVisible = !passwordVisible },
                        enabled = !loading, last = true,
                        onNext = { focus.moveFocus(FocusDirection.Down) }, onDone = ::review,
                    )
                }
            }
        },
        confirmButton = { TextButton(onClick = ::review, enabled = !loading) { Text(if (loading) "正在${action.label}…" else "继续") } },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !loading) { Text("取消") } },
    )
}

@Composable
private fun AccountPasswordField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    error: String?,
    hint: String,
    visible: Boolean,
    onToggleVisibility: () -> Unit,
    enabled: Boolean,
    last: Boolean,
    onNext: () -> Unit,
    onDone: () -> Unit,
) {
    OutlinedTextField(
        value = value, onValueChange = onValueChange, modifier = Modifier.fillMaxWidth(),
        label = { Text(label) }, supportingText = { Text(error ?: hint) },
        enabled = enabled, singleLine = true, isError = error != null,
        visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
        trailingIcon = { TextButton(onClick = onToggleVisibility, enabled = enabled) { Text(if (visible) "隐藏" else "显示") } },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = if (last) ImeAction.Done else ImeAction.Next),
        keyboardActions = KeyboardActions(onNext = { onNext() }, onDone = { onDone() }),
    )
}
