package com.yirenshi.meals

import org.json.JSONObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Account endpoints and encrypted token lifecycle. */
class AccountRepository(
    private val transport: BearerHttpTransport,
    private val tokenStore: SecureTokenStore,
) {
    suspend fun register(username: String, password: String, inviteCode: String? = null): AuthSession = withContext(Dispatchers.IO) {
        authenticate("/auth/register", username, password, inviteCode?.trim()?.takeIf(String::isNotEmpty))
    }

    suspend fun login(username: String, password: String): AuthSession = withContext(Dispatchers.IO) {
        authenticate("/auth/login", username, password, null)
    }

    suspend fun currentUser(): AuthUser {
        val expectedSessionRevision = transport.sessionRevision()
        return withContext(Dispatchers.IO) {
            val response = requireSuccessful(
                transport.request("GET", "/auth/me", requiresBearer = true, expectedSessionRevision = expectedSessionRevision),
            )
            parseUser(JSONObject(response.body).getJSONObject("user"))
        }
    }

    internal suspend fun changePassword(currentPassword: String, newPassword: String): AccountSecurityResult {
        val validation = validateAccountSecurityForm(AccountSecurityAction.CHANGE_PASSWORD, currentPassword, newPassword, newPassword)
        require(validation.valid) { validation.firstError.orEmpty() }
        return securityRequest(
            "/auth/password/change",
            JSONObject().put("currentPassword", currentPassword).put("newPassword", newPassword).toString(),
        )
    }

    internal suspend fun revokeOtherSessions(currentPassword: String): AccountSecurityResult {
        val validation = validateAccountSecurityForm(AccountSecurityAction.REVOKE_OTHER_SESSIONS, currentPassword)
        require(validation.valid) { validation.firstError.orEmpty() }
        return securityRequest("/auth/sessions/revoke-others", JSONObject().put("currentPassword", currentPassword).toString())
    }

    private suspend fun securityRequest(path: String, body: String): AccountSecurityResult {
        val expectedSessionRevision = transport.sessionRevision()
        return withContext(Dispatchers.IO) {
            val response = requireSuccessful(
                transport.request("POST", path, body, requiresBearer = true, expectedSessionRevision = expectedSessionRevision),
            )
            // A 403 is a business error, not a logout. Neither success nor 403 rewrites the encrypted token.
            parseAccountSecurityResponse(response.body)
        }
    }

    internal suspend fun generateRecoveryCodes(currentPassword: String): List<String> {
        val request = recoveryCodesRequest(currentPassword)
        val expectedRevision = transport.sessionRevision()
        return withContext(Dispatchers.IO) {
            val response = lifecycleRequest(request, expectedRevision)
            parseRecoveryCodesResponse(response.statusCode, response.body)
        }
    }

    internal suspend fun recoverPassword(username: String, recoveryCode: String, newPassword: String, confirmation: String) {
        val request = passwordRecoveryRequest(username, recoveryCode, newPassword, confirmation)
        val expectedRevision = transport.sessionRevision()
        withContext(Dispatchers.IO) {
            val response = lifecycleRequest(request, expectedRevision)
            // This public endpoint never reads, clears, or replaces the locally stored bearer on a 401.
            parsePasswordRecoveryResponse(response.statusCode, response.body)
        }
    }

    internal suspend fun deleteAccount(
        currentPassword: String, confirmUsername: String, expectedUsername: String, secondConfirmed: Boolean,
    ): Long {
        val request = accountDeletionRequest(currentPassword, confirmUsername, expectedUsername, secondConfirmed)
        val expectedRevision = transport.sessionRevision()
        return withContext(Dispatchers.IO) {
            synchronized(accountSessionLock) {
                val response = lifecycleRequest(request, expectedRevision)
                completeAccountDeletion(response.statusCode, response.body) { tokenStore.clear() }
                transport.sessionRevision()
            }
        }
    }

    private fun lifecycleRequest(request: AccountLifecycleRequest, expectedRevision: Long): HttpResult = requireSuccessful(
        transport.request(request.method, request.path, request.body, request.requiresBearer, expectedRevision),
    )

    suspend fun logout() {
        val logoutSessionRevision = transport.sessionRevision()
        withContext(Dispatchers.IO) {
            synchronized(accountSessionLock) {
                if (accountSessionRevision.get() != logoutSessionRevision) {
                    throw ApiException(409, "会话已更改，未退出当前账号")
                }
                try {
                    requireSuccessful(
                        transport.request(
                            "POST",
                            "/auth/logout",
                            requiresBearer = true,
                            expectedSessionRevision = logoutSessionRevision,
                        ),
                    )
                } finally {
                    tokenStore.clear()
                }
            }
        }
    }

    private fun authenticate(path: String, username: String, password: String, inviteCode: String?): AuthSession = synchronized(accountSessionLock) {
        require(username.matches(Regex("^[A-Za-z0-9_.-]{3,32}$"))) { "用户名须为 3 到 32 位字母、数字、下划线、点或连字符" }
        require(password.length in 8..128) { "口令长度须为 8 到 128 位" }
        val currentBase = transport.baseUrl()
        val previousToken = tokenStore.read(currentBase)
        val body = JSONObject().put("username", username).put("password", password).apply {
            if (path == "/auth/register" && inviteCode != null) put("inviteCode", inviteCode)
        }.toString()
        val response = requireSuccessful(transport.request("POST", path, body))
        val value = JSONObject(response.body)
        val bearer = value.getString("token")
        require(bearer.isNotBlank()) { "服务未返回会话令牌" }
        val session = AuthSession(
            user = parseUser(value.getJSONObject("user")),
            expiresAt = value.getString("expiresAt"),
        )
        if (previousToken != null) {
            val logout = transport.request("POST", "/auth/logout", requiresBearer = true)
            if (logout.statusCode != 401) requireSuccessful(logout)
        }
        tokenStore.save(bearer, currentBase)
        session
    }
}

internal fun parseUser(value: JSONObject): AuthUser = AuthUser(
    id = value.getString("id"),
    username = value.getString("username"),
    createdAt = value.getString("createdAt"),
)
