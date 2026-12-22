package com.yirenshi.meals

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull

internal enum class AccountSecurityAction(val label: String) {
    CHANGE_PASSWORD("修改密码"),
    REVOKE_OTHER_SESSIONS("退出其他会话"),
}

internal data class AccountSecurityValidation(
    val currentPasswordError: String?,
    val newPasswordError: String? = null,
    val confirmationError: String? = null,
) {
    val valid: Boolean get() = firstError == null
    val firstError: String? get() = currentPasswordError ?: newPasswordError ?: confirmationError
}

/** Passwords are checked as entered; leading/trailing spaces are part of the password. */
internal fun validateAccountSecurityForm(
    action: AccountSecurityAction,
    currentPassword: String,
    newPassword: String = "",
    confirmation: String = "",
): AccountSecurityValidation = AccountSecurityValidation(
    currentPasswordError = currentAccountPasswordError(currentPassword),
    newPasswordError = if (action == AccountSecurityAction.CHANGE_PASSWORD) when {
        newPassword.isEmpty() -> "请输入新密码"
        newPassword.length !in 8..128 -> "新密码长度须为 8–128 位"
        else -> null
    } else null,
    confirmationError = if (action == AccountSecurityAction.CHANGE_PASSWORD) when {
        confirmation.isEmpty() -> "请再次输入新密码"
        confirmation != newPassword -> "两次输入的新密码不一致"
        else -> null
    } else null,
)

internal fun currentAccountPasswordError(password: String): String? = when {
    password.isEmpty() -> "请输入当前密码"
    password.length !in 8..128 -> "当前密码长度须为 8–128 位"
    else -> null
}

internal data class AccountSecurityResult(val revokedSessions: Int)

internal enum class AccountSecurityFailureDisposition { KEEP_SESSION, EXPIRE_SESSION }

internal fun accountSecurityFailureDisposition(error: Exception): AccountSecurityFailureDisposition =
    if (error is ApiException && error.statusCode == 401) {
        AccountSecurityFailureDisposition.EXPIRE_SESSION
    } else {
        AccountSecurityFailureDisposition.KEEP_SESSION
    }

/** Both security endpoints keep the existing bearer; they return no replacement token. */
internal fun parseAccountSecurityResponse(body: String): AccountSecurityResult {
    val invalidResponse = "服务返回的账号安全结果无效，请稍后确认"
    val value = runCatching { Json.parseToJsonElement(body) as? JsonObject }.getOrNull()
    val ok = value?.get("ok") as? JsonPrimitive
    val revoked = value?.get("revokedSessions") as? JsonPrimitive
    val count = revoked?.takeUnless { it.isString }?.intOrNull
    require(ok != null && !ok.isString && ok.booleanOrNull == true && count != null && count >= 0) { invalidResponse }
    return AccountSecurityResult(count)
}

internal fun accountSecuritySuccessMessage(action: AccountSecurityAction, result: AccountSecurityResult): String {
    val resultText = if (result.revokedSessions == 0) "没有需要退出的其他会话" else "已退出 ${result.revokedSessions} 个其他会话"
    val prefix = if (action == AccountSecurityAction.CHANGE_PASSWORD) "密码已修改；" else ""
    return "$prefix$resultText。本机保持登录。"
}
