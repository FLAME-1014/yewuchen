package com.yirenshi.meals

import java.util.Locale
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

internal enum class AccountLifecycleAction(val label: String) {
    GENERATE_RECOVERY_CODES("生成恢复码"),
    DELETE_ACCOUNT("注销账号"),
}

internal const val ACCOUNT_DELETION_BACKUP_NOTICE =
    "在线账号资料会立即删除；运行方加密备份中的副本最长保留 30 天。本机生活记录仍保留。"

internal fun accountDeletionPreview(username: String): String =
    "永久注销会删除账号 $username、全部会话、私有菜谱与照片。$ACCOUNT_DELETION_BACKUP_NOTICE"

internal fun accountDeletionConfirmation(username: String): String =
    "确认永久注销账号 $username？账号、全部会话、私有菜谱与照片将从在线服务中删除。$ACCOUNT_DELETION_BACKUP_NOTICE"

internal enum class AccountLifecycleFailureDisposition { KEEP_SESSION, EXPIRE_SESSION }

internal fun accountLifecycleFailureDisposition(error: Exception): AccountLifecycleFailureDisposition =
    if (error is ApiException && error.statusCode == 401) AccountLifecycleFailureDisposition.EXPIRE_SESSION
    else AccountLifecycleFailureDisposition.KEEP_SESSION

internal data class AccountLifecycleValidation(
    val currentPasswordError: String? = null,
    val usernameError: String? = null,
    val recoveryCodeError: String? = null,
    val newPasswordError: String? = null,
    val confirmationError: String? = null,
    val secondConfirmationError: String? = null,
) {
    val firstError: String? get() = currentPasswordError ?: usernameError ?: recoveryCodeError ?:
        newPasswordError ?: confirmationError ?: secondConfirmationError
    val valid: Boolean get() = firstError == null
}

internal fun normalizeRecoveryCode(value: String): String =
    value.filterNot { it.isWhitespace() || it == '-' }.uppercase(Locale.ROOT)

internal fun formatRecoveryCode(value: String): String = value.chunked(4).joinToString("-")

internal fun validatePasswordRecoveryForm(
    username: String,
    recoveryCode: String,
    newPassword: String,
    confirmation: String,
): AccountLifecycleValidation = AccountLifecycleValidation(
    usernameError = if (username.trim().matches(Regex("^[A-Za-z0-9_.-]{3,32}$"))) null
        else "请输入 3–32 位字母、数字、下划线、点或连字符",
    recoveryCodeError = if (normalizeRecoveryCode(recoveryCode).matches(Regex("^[A-F0-9]{32}$"))) null
        else "请输入 32 位十六进制恢复码，可保留空格或连字符",
    newPasswordError = if (newPassword.length in 8..128) null else "新密码长度须为 8–128 位",
    confirmationError = when {
        confirmation.isEmpty() -> "请再次输入新密码"
        confirmation != newPassword -> "两次输入的新密码不一致"
        else -> null
    },
)

internal fun validateAccountDeletion(
    currentPassword: String,
    confirmUsername: String,
    expectedUsername: String,
    secondConfirmed: Boolean = false,
    requireSecondConfirmation: Boolean = false,
): AccountLifecycleValidation = AccountLifecycleValidation(
    currentPasswordError = currentAccountPasswordError(currentPassword),
    usernameError = if (expectedUsername.isNotEmpty() && confirmUsername == expectedUsername) null
        else "请逐字输入当前用户名，大小写和空格必须完全一致",
    secondConfirmationError = if (requireSecondConfirmation && !secondConfirmed) "请再次确认永久注销账号" else null,
)

/** Only the frozen wire fields are serialized; UI confirmation is never sent to the service. */
internal data class AccountLifecycleRequest(
    val method: String,
    val path: String,
    val body: String,
    val requiresBearer: Boolean,
)

internal fun recoveryCodesRequest(currentPassword: String): AccountLifecycleRequest {
    require(currentAccountPasswordError(currentPassword) == null) { currentAccountPasswordError(currentPassword).orEmpty() }
    return AccountLifecycleRequest("POST", "/auth/recovery-codes", JsonObject(mapOf(
        "currentPassword" to JsonPrimitive(currentPassword),
    )).toString(), true)
}

internal fun passwordRecoveryRequest(
    username: String, recoveryCode: String, newPassword: String, confirmation: String,
): AccountLifecycleRequest {
    val validation = validatePasswordRecoveryForm(username, recoveryCode, newPassword, confirmation)
    require(validation.valid) { validation.firstError.orEmpty() }
    return AccountLifecycleRequest("POST", "/auth/password/recover", JsonObject(mapOf(
        "username" to JsonPrimitive(username.trim()),
        "recoveryCode" to JsonPrimitive(normalizeRecoveryCode(recoveryCode)),
        "newPassword" to JsonPrimitive(newPassword),
    )).toString(), false)
}

internal fun accountDeletionRequest(
    currentPassword: String, confirmUsername: String, expectedUsername: String, secondConfirmed: Boolean,
): AccountLifecycleRequest {
    val validation = validateAccountDeletion(currentPassword, confirmUsername, expectedUsername, secondConfirmed, true)
    require(validation.valid) { validation.firstError.orEmpty() }
    return AccountLifecycleRequest("DELETE", "/auth/account", JsonObject(mapOf(
        "currentPassword" to JsonPrimitive(currentPassword),
        "confirmUsername" to JsonPrimitive(confirmUsername),
    )).toString(), true)
}

private fun successfulAccountObject(statusCode: Int, body: String, invalid: String): JsonObject {
    val value = runCatching { Json.parseToJsonElement(body) as? JsonObject }.getOrNull()
    val ok = value?.get("ok") as? JsonPrimitive
    require(statusCode == 200 && ok != null && !ok.isString && ok.booleanOrNull == true) { invalid }
    return requireNotNull(value)
}

internal fun parseRecoveryCodesResponse(statusCode: Int, body: String): List<String> {
    val invalid = "服务返回的恢复码无效；若已生成，旧恢复码可能已失效，请重新生成并立即保存"
    val recoveryCode = Regex("^[A-F0-9]{32}$")
    val value = successfulAccountObject(statusCode, body, invalid)
    val codes = (value["codes"] as? JsonArray)?.map { (it as? JsonPrimitive)?.takeIf { code -> code.isString }?.content }
    require(codes != null && codes.size == 8 && codes.all { it != null && it.matches(recoveryCode) }) { invalid }
    return codes.filterNotNull()
}

internal fun parsePasswordRecoveryResponse(statusCode: Int, body: String) {
    successfulAccountObject(statusCode, body, "服务返回的密码恢复结果无效，请尝试登录确认后再操作")
}

/** Called under the account lock. A failed or unexpected response cannot clear the session. */
internal fun completeAccountDeletion(statusCode: Int, body: String, clearSession: () -> Unit) {
    require(statusCode == 204 && body.isEmpty()) { "服务未确认完成账号注销，请稍后确认；本机会话暂时保留" }
    clearSession()
}

internal fun passwordRecoveryFailureMessage(error: Exception): String =
    if (error is ApiException && error.statusCode == 401) "用户名、恢复码或密码不正确，请检查后重试。"
    else error.message ?: "密码重设失败，请稍后重试"
