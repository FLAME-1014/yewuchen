package com.yirenshi.meals

import java.io.IOException
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL

data class HttpResult(val statusCode: Int, val body: String, val contentType: String?)
data class BinaryHttpResult(val statusCode: Int, val body: ByteArray, val contentType: String?)

class ApiException(val statusCode: Int, val serverMessage: String) : IOException(serverMessage)

/** Blocking transport used exclusively from the repositories' IO dispatcher. */
class BearerHttpTransport(
    private val endpointStore: ServiceEndpointStore,
    private val tokenStore: SecureTokenStore,
) {
    fun request(
        method: String,
        path: String,
        jsonBody: String? = null,
        requiresBearer: Boolean = false,
        expectedSessionRevision: Long = accountSessionRevision.get(),
    ): HttpResult {
        val response = perform(method, path, jsonBody?.toByteArray(Charsets.UTF_8),
            if (jsonBody == null) null else "application/json; charset=utf-8", requiresBearer,
            MAX_JSON_RESPONSE_BYTES, expectedSessionRevision)
        val body = response.body.toString(Charsets.UTF_8)
        return HttpResult(response.statusCode, body, response.contentType)
    }

    fun requestBytes(
        method: String,
        path: String,
        body: ByteArray? = null,
        contentType: String? = null,
        requiresBearer: Boolean = false,
        expectedSessionRevision: Long = accountSessionRevision.get(),
    ): BinaryHttpResult = perform(method, path, body, contentType, requiresBearer, 5 * 1024 * 1024, expectedSessionRevision)

    internal fun baseUrl(): String = endpointStore.read()
    internal fun sessionRevision(): Long = accountSessionRevision.get()

    private fun perform(
        method: String,
        path: String,
        body: ByteArray?,
        contentType: String?,
        requiresBearer: Boolean,
        responseLimit: Int,
        requestSessionRevision: Long,
    ): BinaryHttpResult {
        return synchronized(accountSessionLock) {
            if (accountSessionRevision.get() != requestSessionRevision) {
                throw ApiException(409, "会话或服务地址已更改，请重试")
            }
            require(path.startsWith('/') && !path.startsWith("//") && !path.contains("?") && !path.contains("#"))
            val base = endpointStore.read()
            require(base.isNotBlank()) { "请先设置局域网服务地址" }
            val url = URL(URI(base + path).toASCIIString())
            val connection = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 8_000
                readTimeout = 12_000
                instanceFollowRedirects = false
                useCaches = false
                doInput = true
                setRequestProperty("Accept", "application/json")
                if (requiresBearer) {
                    val token = tokenStore.read(base)?.takeIf { it.isNotBlank() } ?: throw ApiException(401, "请先登录")
                    setRequestProperty("Authorization", "Bearer $token")
                }
                if (body != null) {
                    doOutput = true
                    setFixedLengthStreamingMode(body.size)
                    setRequestProperty("Content-Type", contentType ?: "application/octet-stream")
                }
            }
            try {
                if (body != null) {
                    connection.outputStream.use { it.write(body) }
                }
                val code = connection.responseCode
                val stream = if (code == 204) null else if (code in 200..399) connection.inputStream else connection.errorStream
                val responseBody = stream?.use { readLimited(it, responseLimit) } ?: byteArrayOf()
                if (requiresBearer && code == 401) tokenStore.clear()
                BinaryHttpResult(code, responseBody, connection.contentType)
            } finally {
                connection.disconnect()
            }
        }
    }

    private fun readLimited(input: InputStream, limit: Int): ByteArray {
        val buffer = ByteArray(8192)
        val output = ByteArrayOutputStream()
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            require(output.size() + count <= limit) { "服务响应超过大小上限" }
            output.write(buffer, 0, count)
        }
        return output.toByteArray()
    }

    private companion object {
        const val MAX_JSON_RESPONSE_BYTES = 65 * 1024 * 1024
    }
}

fun requireSuccessful(result: HttpResult): HttpResult {
    if (result.statusCode !in 200..299) throw parseApiError(result.statusCode, result.body)
    return result
}

fun requireSuccessful(result: BinaryHttpResult): BinaryHttpResult {
    if (result.statusCode !in 200..299) throw parseApiError(result.statusCode, result.body.toString(Charsets.UTF_8))
    return result
}

private fun parseApiError(statusCode: Int, body: String): ApiException {
    val message = runCatching { org.json.JSONObject(body).optString("error") }
        .getOrNull()?.takeIf { it.isNotBlank() } ?: "请求失败（$statusCode）"
    return ApiException(statusCode, message)
}
