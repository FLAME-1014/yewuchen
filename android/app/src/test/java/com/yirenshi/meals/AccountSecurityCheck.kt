package com.yirenshi.meals

/** JVM checks for reauthentication forms and the shared security endpoint response. */
fun main() {
    var assertions = 0
    fun verify(value: Boolean) { check(value); assertions++ }
    val change = AccountSecurityAction.CHANGE_PASSWORD
    val revoke = AccountSecurityAction.REVOKE_OTHER_SESSIONS
    // Synthetic values, never a stored or real account credential.
    val current = "c".repeat(8)
    val next = "n".repeat(8)
    for (action in AccountSecurityAction.entries) {
        verify(validateAccountSecurityForm(action, "", next, next).currentPasswordError == "请输入当前密码")
        verify(!validateAccountSecurityForm(action, "c".repeat(7), next, next).valid)
        verify(validateAccountSecurityForm(action, current, next, next).valid)
        verify(validateAccountSecurityForm(action, "c".repeat(128), next, next).valid)
        verify(!validateAccountSecurityForm(action, "c".repeat(129), next, next).valid)
        verify(validateAccountSecurityForm(action, " 123456 ", next, next).valid)
    }
    verify(!validateAccountSecurityForm(change, current, "", "").valid)
    verify(!validateAccountSecurityForm(change, current, "n".repeat(7), "n".repeat(7)).valid)
    verify(validateAccountSecurityForm(change, current, "n".repeat(128), "n".repeat(128)).valid)
    verify(!validateAccountSecurityForm(change, current, "n".repeat(129), "n".repeat(129)).valid)
    verify(validateAccountSecurityForm(change, current, next, "").confirmationError == "请再次输入新密码")
    verify(validateAccountSecurityForm(change, current, next, "different").confirmationError == "两次输入的新密码不一致")
    verify(validateAccountSecurityForm(change, current, next, " $next").confirmationError != null)
    verify(validateAccountSecurityForm(revoke, current).valid)
    verify(validateAccountSecurityForm(revoke, current, "ignored", "mismatch").valid)
    verify(parseAccountSecurityResponse("{\"ok\":true,\"revokedSessions\":0}").revokedSessions == 0)
    verify(parseAccountSecurityResponse("{\"ok\":true,\"revokedSessions\":3}").revokedSessions == 3)
    verify(parseAccountSecurityResponse("{\"ok\":true,\"revokedSessions\":2,\"extra\":null}").revokedSessions == 2)
    val invalidResponses = listOf(
        "", "not-json", "null", "[]", "{}", "{\"revokedSessions\":0}",
        "{\"ok\":false,\"revokedSessions\":0}", "{\"ok\":\"true\",\"revokedSessions\":0}",
        "{\"ok\":true}", "{\"ok\":true,\"revokedSessions\":-1}",
        "{\"ok\":true,\"revokedSessions\":1.5}", "{\"ok\":true,\"revokedSessions\":\"2\"}",
        "{\"ok\":true,\"revokedSessions\":null}", "{\"ok\":true,\"revokedSessions\":{}}",
        "{\"ok\":true,\"revokedSessions\":2147483648}",
    )
    invalidResponses.forEach { body -> verify(runCatching { parseAccountSecurityResponse(body) }.isFailure) }
    verify(accountSecurityFailureDisposition(ApiException(403, "当前密码不正确")) == AccountSecurityFailureDisposition.KEEP_SESSION)
    verify(accountSecurityFailureDisposition(ApiException(401, "会话无效或已过期")) == AccountSecurityFailureDisposition.EXPIRE_SESSION)
    verify(accountSecurityFailureDisposition(ApiException(429, "尝试过于频繁")) == AccountSecurityFailureDisposition.KEEP_SESSION)
    verify(accountSecurityFailureDisposition(java.io.IOException("网络中断")) == AccountSecurityFailureDisposition.KEEP_SESSION)
    verify(accountSecuritySuccessMessage(change, AccountSecurityResult(2)).contains("密码已修改；已退出 2 个其他会话"))
    verify(accountSecuritySuccessMessage(revoke, AccountSecurityResult(0)) == "没有需要退出的其他会话。本机保持登录。")
    println("$assertions account security form and response assertions passed")
}
