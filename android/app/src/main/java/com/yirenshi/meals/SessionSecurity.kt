package com.yirenshi.meals

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.util.concurrent.atomic.AtomicLong
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties

private const val SESSION_KEY_ALIAS = "private_session_aes_gcm"

// Serialize account changes and requests so a request never combines two accounts or servers.
internal val accountSessionLock = Any()

// Requests capture this before dispatch and reject themselves if a login, logout, or base URL change wins the lock first.
internal val accountSessionRevision = AtomicLong(0L)

/** AES-GCM token storage in the platform's private, backup-excluded directory. */
class SecureTokenStore(context: Context) {
    private val file = AtomicFile(File(context.noBackupFilesDir, "meal-session.enc"))

    internal fun save(token: String, baseUrl: String) = synchronized(accountSessionLock) {
        require(token.isNotBlank())
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(baseUrl.toByteArray(StandardCharsets.UTF_8))
        val encrypted = cipher.doFinal(token.toByteArray(StandardCharsets.UTF_8))
        val payload = ByteArray(cipher.iv.size + encrypted.size)
        cipher.iv.copyInto(payload)
        encrypted.copyInto(payload, cipher.iv.size)
        val output = file.startWrite()
        try {
            output.write(payload)
            file.finishWrite(output)
            accountSessionRevision.incrementAndGet()
        } catch (error: Exception) {
            file.failWrite(output)
            throw error
        }
    }

    internal fun read(baseUrl: String): String? = synchronized(accountSessionLock) {
        if (!file.baseFile.exists()) return@synchronized null
        try {
            val payload = file.readFully()
            require(payload.size > 12)
            val iv = payload.copyOfRange(0, 12)
            val encrypted = payload.copyOfRange(12, payload.size)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
            cipher.updateAAD(baseUrl.toByteArray(StandardCharsets.UTF_8))
            String(cipher.doFinal(encrypted), StandardCharsets.UTF_8)
        } catch (_: Exception) {
            file.delete()
            accountSessionRevision.incrementAndGet()
            null
        }
    }

    internal fun clear() = synchronized(accountSessionLock) {
        file.delete()
        accountSessionRevision.incrementAndGet()
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(SESSION_KEY_ALIAS, null)
        if (existing is SecretKey) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(
                SESSION_KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build(),
        )
        return generator.generateKey()
    }
}

class ServiceEndpointStore(context: Context) {
    private val preferences = context.getSharedPreferences("service_endpoint", Context.MODE_PRIVATE)
    private val tokenStore = SecureTokenStore(context)

    fun read(): String = synchronized(accountSessionLock) {
        preferences.getString("base_url", "") ?: ""
    }

    fun save(raw: String): Result<String> = synchronized(accountSessionLock) {
        val normalized = raw.trim().trimEnd('/')
        val parsed = runCatching { java.net.URI(normalized) }.getOrNull()
        val valid = parsed != null && parsed.host != null &&
            (parsed.scheme == "http" || parsed.scheme == "https") &&
            parsed.userInfo == null && parsed.query == null && parsed.fragment == null &&
            (parsed.port == -1 || parsed.port in 1..65535)
        if (!valid) return@synchronized Result.failure(IllegalArgumentException("请输入完整的 http(s) 服务地址"))
        if (normalized != read()) {
            tokenStore.clear()
            if (!preferences.edit().putString("base_url", normalized).commit()) {
                return@synchronized Result.failure(java.io.IOException("服务地址保存失败"))
            }
        }
        Result.success(normalized)
    }
}
