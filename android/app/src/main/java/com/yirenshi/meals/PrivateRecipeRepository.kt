package com.yirenshi.meals

import android.content.Context
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.math.BigDecimal
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** Bearer-protected repository for account-owned recipes and their photos. */
class PrivateRecipeRepository(
    private val context: Context,
    private val transport: BearerHttpTransport,
) {
    suspend fun list(): List<PrivateRecipe> = withCapturedSession { revision ->
        listWithRevision(revision)
    }

    /** Loads the current account's recipes under a caller-captured session revision. */
    internal fun listWithRevision(revision: Long): List<PrivateRecipe> {
        val response = requireSuccessful(
            transport.request("GET", "/my/recipes", requiresBearer = true, expectedSessionRevision = revision),
        )
        val rows = JSONObject(response.body).getJSONArray("recipes")
        return List(rows.length()) { index -> parsePrivateRecipe(rows.getJSONObject(index)) }
    }

    suspend fun get(recipeId: String): PrivateRecipe = withCapturedSession { revision ->
        getWithRevision(recipeId, revision)
    }

    /** Accepts only the user-confirmed draft type, never an import response. */
    suspend fun create(draft: ConfirmedRecipeDraft): PrivateRecipe = withCapturedSession { revision ->
        validateConfirmedDraft(draft)
        val response = requireSuccessful(
            transport.request(
                "POST", "/my/recipes", encodeDraft(draft), requiresBearer = true,
                expectedSessionRevision = revision,
            ),
        )
        parsePrivateRecipe(JSONObject(response.body).getJSONObject("recipe"))
    }

    suspend fun patch(recipeId: String, name: String? = null, servings: Int? = null): PrivateRecipe = withCapturedSession { revision ->
        require(name != null || servings != null) { "没有要保存的修改" }
        if (servings != null) require(servings in 1..12)
        val body = JSONObject()
        if (name != null) body.put("name", name)
        if (servings != null) body.put("servings", servings)
        val response = requireSuccessful(
            transport.request(
                "PATCH", recipePath(recipeId), body.toString(), requiresBearer = true,
                expectedSessionRevision = revision,
            ),
        )
        parsePrivateRecipe(JSONObject(response.body).getJSONObject("recipe"))
    }

    /** Replaces editable recipe fields through PATCH while preserving its photo and ID. */
    suspend fun update(recipeId: String, draft: ConfirmedRecipeDraft): PrivateRecipe = withCapturedSession { revision ->
        validateConfirmedDraft(draft)
        val response = requireSuccessful(
            transport.request(
                "PATCH", recipePath(recipeId), encodeDraft(draft), requiresBearer = true,
                expectedSessionRevision = revision,
            ),
        )
        parsePrivateRecipe(JSONObject(response.body).getJSONObject("recipe"))
    }

    suspend fun delete(recipeId: String): Unit = withCapturedSession { revision ->
        requireSuccessful(
            transport.request(
                "DELETE", recipePath(recipeId), requiresBearer = true,
                expectedSessionRevision = revision,
            ),
        )
        Unit
    }

    /** Sends raw sanitized image bytes as the request body, never multipart. */
    suspend fun uploadPhoto(recipeId: String, photo: SanitizedPhoto): PrivateRecipe = withCapturedSession { revision ->
        require(photo.mimeType in SUPPORTED_IMAGE_TYPES) { "照片只支持 JPEG、PNG 或 WebP" }
        val bytes = context.contentResolver.openInputStream(photo.contentUri)?.use { input ->
            val output = java.io.ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                require(output.size() + count <= MAX_PHOTO_BYTES) { "图片超过 5 MiB 上限" }
                output.write(buffer, 0, count)
            }
            output.toByteArray()
        } ?: throw IllegalArgumentException("无法读取所选照片")
        require(sniffImageMime(bytes) == photo.mimeType) { "照片内容与文件类型不一致" }
        val response = requireSuccessful(
            transport.requestBytes(
                "POST", photoPath(recipeId), bytes, photo.mimeType, requiresBearer = true,
                expectedSessionRevision = revision,
            ),
        )
        parsePrivateRecipe(JSONObject(response.body.toString(Charsets.UTF_8)).getJSONObject("recipe"))
    }

    /** Fetches private photo bytes with Bearer and writes them to a private cache URI. */
    suspend fun getPhoto(recipeId: String): SanitizedPhoto = withCapturedSession { revision ->
        val response = requireSuccessful(
            transport.requestBytes(
                "GET", photoPath(recipeId), requiresBearer = true,
                expectedSessionRevision = revision,
            ),
        )
        val mime = response.contentType?.substringBefore(';')?.trim()?.lowercase()
            ?: throw IllegalArgumentException("服务未返回照片类型")
        require(mime in SUPPORTED_IMAGE_TYPES) { "服务返回了不支持的照片类型" }
        require(sniffImageMime(response.body) == mime) { "服务返回的照片内容与文件类型不一致" }
        val extension = when (mime) {
            "image/png" -> "png"
            "image/webp" -> "webp"
            else -> "jpg"
        }
        val directory = File(context.cacheDir, "recipe-share").apply { mkdirs() }
        val file = File(directory, "${java.util.UUID.randomUUID()}.$extension")
        FileOutputStream(file).use { it.write(response.body) }
        SanitizedPhoto(
            FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file),
            mime!!,
        )
    }

    suspend fun deletePhoto(recipeId: String): PrivateRecipe = withCapturedSession { revision ->
        try {
            val response = requireSuccessful(
                transport.request(
                    "DELETE", photoPath(recipeId), requiresBearer = true,
                    expectedSessionRevision = revision,
                ),
            )
            parsePrivateRecipe(JSONObject(response.body).getJSONObject("recipe"))
        } catch (error: ApiException) {
            // Contract says DELETE clears photo metadata. Current server returns
            // this specific 404 when an owned recipe already has no photo.
            if (error.statusCode == 404 && error.serverMessage == "这篇菜谱没有照片") getWithRevision(recipeId, revision)
            else throw error
        }
    }

    private fun getWithRevision(recipeId: String, revision: Long): PrivateRecipe {
        val response = requireSuccessful(
            transport.request(
                "GET", recipePath(recipeId), requiresBearer = true,
                expectedSessionRevision = revision,
            ),
        )
        return parsePrivateRecipe(JSONObject(response.body).getJSONObject("recipe"))
    }

    private suspend fun <T> withCapturedSession(block: (Long) -> T): T {
        val revision = transport.sessionRevision()
        return withContext(Dispatchers.IO) { block(revision) }
    }

    private fun recipePath(recipeId: String): String = "/my/recipes/${encodePathSegment(recipeId)}"

    private fun photoPath(recipeId: String): String = "${recipePath(recipeId)}/photo"

    private fun draftJson(draft: ConfirmedRecipeDraft): JSONObject {
        val ingredients = JSONArray()
        for (item in draft.ingredients) {
            require(item.name.isNotBlank() && item.name.length <= 60) { "食材名称须为 1 到 60 个字符" }
            require(item.unit == null || item.unit.length <= 12) { "食材单位不能超过 12 个字符" }
            require(item.raw.length <= 200 && (item.reason?.length ?: 0) <= 120) { "食材备注超过长度限制" }
            require(item.quantity == null || (item.quantity > BigDecimal.ZERO && item.quantity.toDouble().isFinite())) {
                "食材用量须为有限正数或待确认"
            }
            require(!item.pending || item.quantity == null) { "待确认食材不能同时填写用量" }
            val ingredient = JSONObject()
                .put("name", item.name.trim())
                .put("quantity", item.quantity?.let { it } ?: JSONObject.NULL)
                .put("unit", item.unit?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
                .put("pending", item.pending)
            item.raw.takeIf { it.isNotBlank() }?.let { ingredient.put("raw", it) }
            item.reason?.takeIf { it.isNotBlank() }?.let { ingredient.put("reason", it) }
            ingredients.put(ingredient)
        }
        val steps = JSONArray()
        draft.steps.forEach { step ->
            steps.put(JSONObject().put("text", step.text).put("section", step.section ?: JSONObject.NULL))
        }
        val source = draft.source?.let {
            JSONObject()
                .put("url", it.url.takeIf { url -> url.isNotBlank() } ?: JSONObject.NULL)
                .put("site", it.site ?: JSONObject.NULL)
                .put("title", it.title ?: JSONObject.NULL)
                .put("via", it.via ?: JSONObject.NULL)
                .put("publishedAt", it.publishedAt ?: JSONObject.NULL)
        }
        return JSONObject()
            .put("name", draft.name.trim())
            .put("category", draft.category ?: JSONObject.NULL)
            .put("difficulty", draft.difficulty ?: JSONObject.NULL)
            .put("mealSlots", JSONArray(draft.mealSlots))
            .put("servings", draft.servings ?: JSONObject.NULL)
            .put("timeMinutes", draft.timeMinutes ?: JSONObject.NULL)
            .put("ingredients", ingredients)
            .put("steps", steps)
            .put("source", source ?: JSONObject.NULL)
    }

    private fun encodeDraft(draft: ConfirmedRecipeDraft): String {
        val body = draftJson(draft).toString()
        require(body.toByteArray(Charsets.UTF_8).size <= MAX_JSON_BODY_BYTES) {
            "菜谱草稿超过当前服务的 128 KiB 请求体上限"
        }
        return body
    }

    private fun validateConfirmedDraft(draft: ConfirmedRecipeDraft) {
        require(draft.name.isNotBlank() && draft.name.length <= 120) { "菜名须为 1 到 120 个字符" }
        require(draft.category == null || draft.category.length <= 60) { "分类不能超过 60 个字符" }
        require(draft.difficulty == null || draft.difficulty in setOf("easy", "medium", "hard")) { "难度值无效" }
        require(draft.mealSlots.all { it in setOf("breakfast", "lunch", "dinner") }) { "餐次值无效" }
        require(draft.servings == null || draft.servings in 1..12) { "份数须为 1 到 12" }
        require(draft.timeMinutes == null || draft.timeMinutes in 1..600) { "用时须为 1 到 600 分钟" }
        require(draft.ingredients.isNotEmpty() && draft.ingredients.size <= 60) { "请填写 1 到 60 项食材" }
        require(draft.ingredients.map { it.name.trim() to it.unit.orEmpty().trim() }.distinct().size == draft.ingredients.size) {
            "同名同单位食材请合并为一项"
        }
        require(draft.steps.size <= 60 && draft.steps.all { it.text.isNotBlank() && it.text.length <= 400 }) {
            "步骤须为 1 到 400 个字符，最多 60 步"
        }
        require(draft.steps.all { it.section == null || it.section.trim().length <= 60 }) { "步骤分节不能超过 60 个字符" }
        require(draft.steps.all { it.section == null || it.section == it.section.trim() }) { "请删除小节名开头或结尾的空格" }
        val sourceUrl = draft.source?.url.orEmpty()
        require(sourceUrl.isBlank() || sourceUrl.startsWith("http://") || sourceUrl.startsWith("https://")) { "来源须为 http(s) 地址" }
        val source = draft.source
        require(source == null || (source.url.length <= 2048 && (source.site?.length ?: 0) <= 120 &&
            (source.title?.length ?: 0) <= 120 &&
            (source.via?.length ?: 0) <= 20 && (source.publishedAt?.length ?: 0) <= 40)) { "来源信息超过长度限制" }
    }

    private fun parsePrivateRecipe(value: JSONObject): PrivateRecipe {
        val ingredients = value.getJSONArray("ingredients")
        val steps = value.getJSONArray("steps")
        val source = if (value.isNull("source")) null else value.getJSONObject("source")
        val photo = if (value.isNull("photo")) null else value.getJSONObject("photo").let { row ->
            PrivateRecipePhoto(row.getString("mime"), row.getInt("bytes"), row.optNullableString("updatedAt"))
        }
        return PrivateRecipe(
            id = value.getString("id"),
            name = value.getString("name"),
            category = value.optNullableString("category"),
            difficulty = value.optNullableString("difficulty"),
            mealSlots = value.getJSONArray("mealSlots").toStringList(),
            servings = value.optNullableInt("servings"),
            timeMinutes = value.optNullableInt("timeMinutes"),
            ingredients = List(ingredients.length()) { ingredients.getJSONObject(it).toImportedIngredient() },
            steps = List(steps.length()) { index ->
                val row = steps.get(index)
                if (row is JSONObject) ImportedStepDraft(row.getString("text"), row.optNullableString("section"))
                else ImportedStepDraft(row.toString(), null)
            },
            source = source?.let {
                ImportedRecipeSource(
                    url = it.optNullableString("url") ?: "",
                    site = it.optNullableString("site"),
                    title = it.optNullableString("title"),
                    via = it.optNullableString("via"),
                    publishedAt = it.optNullableString("publishedAt"),
                )
            },
            photo = photo,
            createdAt = value.getString("createdAt"),
            updatedAt = value.getString("updatedAt"),
        )
    }

    private fun JSONObject.toImportedIngredient(): ImportedIngredientDraft {
        val quantity = if (isNull("quantity")) null else opt("quantity")?.toString()?.toBigDecimalOrNull()
        return ImportedIngredientDraft(
            raw = optNullableString("raw") ?: "",
            name = getString("name"),
            quantity = quantity,
            unit = optNullableString("unit"),
            pending = optBoolean("pending", false),
            reason = optNullableString("reason"),
        )
    }

    private fun JSONObject.optNullableString(key: String): String? =
        if (isNull(key)) null else optString(key).takeIf { it.isNotBlank() }

    private fun JSONObject.optNullableInt(key: String): Int? =
        if (isNull(key)) null else optInt(key).takeIf { it > 0 }

    private fun JSONArray.toStringList(): List<String> = List(length()) { getString(it) }

    private fun String.toBigDecimalOrNull(): BigDecimal? = runCatching { toBigDecimal() }.getOrNull()

    private fun sniffImageMime(bytes: ByteArray): String? = when {
        bytes.size >= 3 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte() && bytes[2] == 0xFF.toByte() -> "image/jpeg"
        bytes.size >= 8 && bytes.sliceArray(0..7).contentEquals(
            byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A),
        ) -> "image/png"
        bytes.size >= 16 && String(bytes, 0, 4, Charsets.ISO_8859_1) == "RIFF" &&
            String(bytes, 8, 4, Charsets.ISO_8859_1) == "WEBP" &&
            String(bytes, 12, 4, Charsets.ISO_8859_1) in setOf("VP8 ", "VP8L", "VP8X") -> "image/webp"
        else -> null
    }

    private companion object {
        const val MAX_PHOTO_BYTES = 5 * 1024 * 1024
        const val MAX_JSON_BODY_BYTES = 128 * 1024
        val SUPPORTED_IMAGE_TYPES = setOf("image/jpeg", "image/png", "image/webp")
    }
}

private fun encodePathSegment(value: String): String =
    java.net.URLEncoder.encode(value, Charsets.UTF_8.name()).replace("+", "%20")
