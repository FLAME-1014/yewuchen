package com.yirenshi.meals

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/** Focused JVM regression checks for the frozen account lifecycle HTTP and confirmation contract. */
fun main() {
    var assertions = 0
    fun verify(value: Boolean) { check(value); assertions++ }
    fun checkFailure(block: () -> Unit): Exception = try {
        block()
        error("Expected this lifecycle operation to reject its inputs or response")
    } catch (error: IllegalStateException) {
        if (error.message?.startsWith("Expected this lifecycle") == true) throw error else error
    } catch (error: Exception) { error }
    fun json(request: AccountLifecycleRequest) = Json.parseToJsonElement(request.body) as JsonObject
    val currentPassword = "p".repeat(8)
    val code = "0123 4567-89AB-CDEF-0123 4567-89AB-CDEF"
    val generatedCodes = (0 until 8).map { index ->
        val alphabet = "0123456789ABCDEF"
        (0 until 32).joinToString("") { offset -> alphabet[(index + offset) % alphabet.length].toString() }
    }
    val encodedCodes = generatedCodes.joinToString(",") { "\"$it\"" }
    fun codesResponse(codes: List<String>) =
        "{\"ok\":true,\"codes\":[${codes.joinToString(",") { "\"$it\"" }}]}"

    verify(currentAccountPasswordError("") != null)
    verify(currentAccountPasswordError("p".repeat(7)) != null)
    verify(currentAccountPasswordError(currentPassword) == null)
    verify(currentAccountPasswordError("p".repeat(128)) == null)
    verify(currentAccountPasswordError("p".repeat(129)) != null)
    val generate = recoveryCodesRequest(currentPassword)
    verify(generate.method == "POST" && generate.path == "/auth/recovery-codes")
    verify(generate.requiresBearer && json(generate).keys == setOf("currentPassword"))
    verify((json(generate)["currentPassword"] as? kotlinx.serialization.json.JsonPrimitive)?.content == currentPassword)

    val normalizedCode = "0123456789ABCDEF0123456789ABCDEF"
    verify(normalizeRecoveryCode(code) == normalizedCode)
    verify(normalizeRecoveryCode(" 0123 4567-89ab-cdef-0123 4567-89ab-cdef ") == normalizedCode)
    verify(formatRecoveryCode(normalizedCode) == "0123-4567-89AB-CDEF-0123-4567-89AB-CDEF")
    verify(validatePasswordRecoveryForm(" demo_user ", code, currentPassword, currentPassword).valid)
    verify(validatePasswordRecoveryForm("demo_user", "0123456789abcdef0123456789abcdef", currentPassword, currentPassword).valid)
    verify(validatePasswordRecoveryForm("ab", code, currentPassword, currentPassword).usernameError != null)
    verify(validatePasswordRecoveryForm("demo_user", "0123456789ABCDEF0123456789ABCDE", currentPassword, currentPassword).recoveryCodeError != null)
    verify(validatePasswordRecoveryForm("demo_user", "0123456789ABCDEF0123456789ABCDEFG", currentPassword, currentPassword).recoveryCodeError != null)
    verify(validatePasswordRecoveryForm("demo_user", "0123456789ABCDEF0123456789ABCDEG", currentPassword, currentPassword).recoveryCodeError != null)
    verify(validatePasswordRecoveryForm("demo_user", code, "p".repeat(7), "p".repeat(7)).newPasswordError != null)
    verify(validatePasswordRecoveryForm("demo_user", code, currentPassword, "different-password").confirmationError != null)
    verify(validatePasswordRecoveryForm("demo_user", code, "p".repeat(128), "p".repeat(128)).valid)
    verify(validatePasswordRecoveryForm("demo_user", code, "p".repeat(129), "p".repeat(129)).newPasswordError != null)
    val recover = passwordRecoveryRequest(" demo_user ", code, currentPassword, currentPassword)
    verify(recover.method == "POST" && recover.path == "/auth/password/recover" && !recover.requiresBearer)
    verify(json(recover).keys == setOf("username", "recoveryCode", "newPassword"))
    verify((json(recover)["username"] as? kotlinx.serialization.json.JsonPrimitive)?.content == "demo_user")
    verify((json(recover)["recoveryCode"] as? kotlinx.serialization.json.JsonPrimitive)?.content == normalizedCode)
    verify((json(recover)["newPassword"] as? kotlinx.serialization.json.JsonPrimitive)?.content == currentPassword)
    checkFailure { passwordRecoveryRequest("demo_user", code, currentPassword, "different-password") }

    verify(parseRecoveryCodesResponse(200, codesResponse(generatedCodes)) == generatedCodes)
    verify(parsePasswordRecoveryResponse(200, "{\"ok\":true}").let { true })
    val invalidCodeLists = listOf(
        emptyList(),
        generatedCodes.take(7),
        generatedCodes.dropLast(1) + "BAD",
        generatedCodes.dropLast(1) + "0123456789ABCDE",
        generatedCodes.dropLast(1) + "0123456789ABCDEF0123456789ABCDEF0",
        generatedCodes.dropLast(1) + "0123456789ABCDEF0123456789ABCDEG",
        generatedCodes.dropLast(1) + "0123456789abcdef0123456789abcdef",
    )
    val invalidCodeResponses = listOf(
        "", "not json", "{\"ok\":false,\"codes\":[$encodedCodes]}",
    ) + invalidCodeLists.map(::codesResponse)
    invalidCodeResponses.forEach { body -> checkFailure { parseRecoveryCodesResponse(200, body) } }
    verify(checkFailure { parseRecoveryCodesResponse(201, codesResponse(generatedCodes)) }.message?.contains("旧恢复码") == true)
    verify(checkFailure { parsePasswordRecoveryResponse(401, "{\"error\":\"用户名、恢复码或密码不正确\"}") }.message?.contains("服务返回") == true)
    val stablePasswordRecovery401 = "用户名、恢复码或密码不正确，请检查后重试。"
    verify(passwordRecoveryFailureMessage(ApiException(401, "用户名、恢复码或密码不正确")) == stablePasswordRecovery401)
    verify(passwordRecoveryFailureMessage(ApiException(401, "Invalid recovery credential")) == stablePasswordRecovery401)
    verify(passwordRecoveryFailureMessage(ApiException(401, "服务端的另一种本地化错误")) == stablePasswordRecovery401)
    verify(passwordRecoveryFailureMessage(ApiException(429, "尝试过于频繁")) == "尝试过于频繁")
    verify(passwordRecoveryFailureMessage(java.io.IOException("连接失败")) == "连接失败")

    val username = "Demo_User"
    verify(validateAccountDeletion(currentPassword, username, username).valid)
    verify(validateAccountDeletion(currentPassword, "demo_user", username).usernameError != null)
    verify(validateAccountDeletion(currentPassword, "$username ", username).usernameError != null)
    verify(validateAccountDeletion(currentPassword, username, username, requireSecondConfirmation = true).secondConfirmationError != null)
    verify(validateAccountDeletion(currentPassword, username, username, true, true).valid)
    verify(validateAccountDeletion("short", username, username, true, true).currentPasswordError != null)
    val backupNotice = "在线账号资料会立即删除；运行方加密备份中的副本最长保留 30 天。本机生活记录仍保留。"
    verify(ACCOUNT_DELETION_BACKUP_NOTICE == backupNotice)
    verify(accountDeletionPreview(username).endsWith(backupNotice))
    verify(accountDeletionConfirmation(username).endsWith(backupNotice))
    verify(accountLifecycleFailureDisposition(ApiException(403, "当前密码不正确")) == AccountLifecycleFailureDisposition.KEEP_SESSION)
    verify(accountLifecycleFailureDisposition(ApiException(401, "会话失效")) == AccountLifecycleFailureDisposition.EXPIRE_SESSION)
    verify(accountLifecycleFailureDisposition(ApiException(429, "尝试过于频繁")) == AccountLifecycleFailureDisposition.KEEP_SESSION)
    verify(accountLifecycleFailureDisposition(java.io.IOException("连接失败")) == AccountLifecycleFailureDisposition.KEEP_SESSION)
    val deletion = accountDeletionRequest(currentPassword, username, username, secondConfirmed = true)
    verify(deletion.method == "DELETE" && deletion.path == "/auth/account" && deletion.requiresBearer)
    verify(json(deletion).keys == setOf("currentPassword", "confirmUsername"))
    verify((json(deletion)["confirmUsername"] as? kotlinx.serialization.json.JsonPrimitive)?.content == username)
    checkFailure { accountDeletionRequest(currentPassword, "demo_user", username, true) }
    checkFailure { accountDeletionRequest(currentPassword, username, username, secondConfirmed = false) }

    var cleared = 0
    completeAccountDeletion(204, "") { cleared++ }
    verify(cleared == 1)
    listOf(200 to "{\"ok\":true}", 204 to "unexpected body", 403 to "", 401 to "").forEach { (status, body) ->
        checkFailure { completeAccountDeletion(status, body) { cleared++ } }
        verify(cleared == 1)
    }
    println("$assertions account lifecycle payload, response, error and confirmation assertions passed")
}
