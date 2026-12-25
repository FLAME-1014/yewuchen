package com.yirenshi.meals

import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal data class MealPhotoDraft(
    val photoId: String,
    val mime: String,
    val bytes: ByteArray,
    val sha256: String,
)

internal data class StoredMealPhoto(val photoId: String, val mime: String, val bytes: ByteArray, val sha256: String)

internal data class MealPhotoFormSelection(
    val draft: MealPhotoDraft? = null,
    val remove: Boolean = false,
    val failure: String? = null,
) {
    fun selected(value: MealPhotoDraft) = copy(draft = value, remove = false, failure = null)
    fun cancelled() = this
    fun failed(message: String) = copy(failure = message)
    fun removed() = copy(draft = null, remove = true, failure = null)
}

internal fun CookedMeal.withMealPhoto(photoId: String?, photoMime: String?): CookedMeal =
    copy(photoId = photoId, photoMime = photoMime, photoUnavailable = false)

internal fun mealPhotoSha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256")
    .digest(bytes).joinToString("") { "%02x".format(it) }

internal fun detectedMealPhotoMime(bytes: ByteArray): String? = when {
    bytes.size >= 3 && bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte() && bytes[2] == 0xff.toByte() -> "image/jpeg"
    bytes.size >= 8 && bytes.copyOfRange(0, 8).contentEquals(byteArrayOf(
        0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    )) -> "image/png"
    bytes.size >= 12 && String(bytes, 0, 4, Charsets.US_ASCII) == "RIFF" &&
        String(bytes, 8, 4, Charsets.US_ASCII) == "WEBP" -> "image/webp"
    else -> null
}

internal class MealPhotoStore(
    private val directory: File,
    private val rename: (File, File) -> Boolean = { source, target -> source.renameTo(target) },
) {
    companion object {
        private val validId = Regex("[A-Za-z0-9_-]{1,80}")
        private val validMimes = setOf("image/jpeg", "image/png", "image/webp")
    }

    fun draft(bytes: ByteArray, claimedMime: String?): MealPhotoDraft {
        val mime = detectedMealPhotoMime(bytes) ?: error("所选文件不是支持的 JPEG、PNG 或 WebP 图片")
        require(claimedMime.isNullOrBlank() || claimedMime == mime || claimedMime == "application/octet-stream") {
            "图片类型与文件内容不一致，请重新选择"
        }
        return MealPhotoDraft("meal_" + UUID.randomUUID(), mime, bytes.copyOf(), mealPhotoSha256(bytes))
    }

    fun write(draft: MealPhotoDraft): StoredMealPhoto {
        stage(draft).previous?.delete()
        return StoredMealPhoto(draft.photoId, draft.mime, draft.bytes.copyOf(), draft.sha256)
    }

    private data class StagedPhoto(val target: File, val previous: File?)

    // Keep the original file itself until the journal commits. A failed read cannot prove absence.
    fun restore(drafts: List<MealPhotoDraft>, writeJournal: () -> Unit) {
        val staged = mutableListOf<StagedPhoto>()
        try {
            drafts.forEach { staged += stage(it) }
            writeJournal()
        } catch (failure: Exception) {
            for ((target, previous) in staged.asReversed()) {
                try {
                    if (!target.delete() && target.exists()) {
                        // A stuck incoming file must not mask the old bytes on restart.
                        if (previous != null && !rename(previous, rollbackFile(target))) {
                            error("无法回滚照片，原文件仍保留在旧备份中")
                        }
                        error("无法移除本次暂存照片")
                    }
                    // read() also falls back to .old if the rename itself fails.
                    if (previous != null && !rename(previous, target)) error("原照片仍保留在备份文件中")
                } catch (rollback: Exception) {
                    failure.addSuppressed(rollback)
                }
            }
            throw failure
        }
        staged.forEach { it.previous?.delete() }
    }

    private fun stage(draft: MealPhotoDraft): StagedPhoto {
        require(validId.matches(draft.photoId)) { "照片编号无效" }
        require(draft.mime in validMimes && detectedMealPhotoMime(draft.bytes) == draft.mime) { "照片内容或类型无效" }
        require(mealPhotoSha256(draft.bytes) == draft.sha256) { "照片校验失败" }
        directory.mkdirs()
        val target = file(draft.photoId)
        val old = File(directory, target.name + ".old")
        val rollback = rollbackFile(target)
        if (rollback.exists()) {
            check(rollback.isFile && !old.exists() && (!target.exists() || target.delete()) && rename(rollback, target)) {
                "无法完成上次照片回滚，原文件已保留"
            }
        }
        if (old.exists()) {
            if (target.exists()) error("照片仍有待清理的旧备份，请稍后重试")
            if (!old.isFile || !rename(old, target)) error("无法恢复原照片备份；备份文件已保留")
        }
        val temp = File.createTempFile("meal-", ".tmp", directory)
        var replacementComplete = false
        try {
            FileOutputStream(temp).use { stream ->
                stream.write(draft.bytes)
                stream.fd.sync()
            }
            val previous = if (target.exists()) {
                if (!target.isFile || !rename(target, old)) error("无法暂存原照片")
                old
            } else null
            if (!rename(temp, target)) {
                error("无法保存照片到本机")
            }
            replacementComplete = true
            return StagedPhoto(target, previous)
        } finally {
            temp.delete()
            if (!replacementComplete && old.exists() && !target.exists()) {
                rename(old, target)
            }
        }
    }

    fun write(photoId: String, mime: String, bytes: ByteArray, sha256: String): StoredMealPhoto =
        write(MealPhotoDraft(photoId, mime, bytes, sha256))

    fun read(photoId: String): StoredMealPhoto? {
        if (!validId.matches(photoId)) return null
        val target = file(photoId).let { current ->
            rollbackFile(current).takeIf { it.isFile } ?: current.takeIf { it.isFile } ?: File(directory, current.name + ".old")
        }
        if (!target.isFile) return null
        val bytes = runCatching { target.readBytes() }.getOrNull() ?: return null
        val mime = detectedMealPhotoMime(bytes) ?: return null
        return StoredMealPhoto(photoId, mime, bytes, mealPhotoSha256(bytes))
    }

    fun remove(photoId: String) {
        if (validId.matches(photoId)) {
            val target = file(photoId)
            target.delete()
            File(directory, target.name + ".old").delete()
            rollbackFile(target).delete()
        }
    }

    fun removeUnreferenced(referencedIds: Set<String>) {
        if (!directory.isDirectory) return
        directory.listFiles()?.forEach { candidate ->
            if (candidate.name.endsWith(".photo")) {
                val id = candidate.name.removeSuffix(".photo")
                if (validId.matches(id) && id !in referencedIds) candidate.delete()
            } else if (candidate.name.endsWith(".photo.old")) {
                val id = candidate.name.removeSuffix(".photo.old")
                // If both survived a failed rollback, don't discard a referenced original.
                if (id !in referencedIds && File(directory, "$id.photo").isFile) candidate.delete()
            } else if (candidate.name.endsWith(".photo.rollback")) {
                val id = candidate.name.removeSuffix(".photo.rollback")
                if (validId.matches(id) && id !in referencedIds) candidate.delete()
            }
        }
    }

    private fun rollbackFile(target: File) = File(directory, target.name + ".rollback")

    private fun file(photoId: String): File {
        require(validId.matches(photoId)) { "照片编号无效" }
        return File(directory, photoId + ".photo")
    }
}

@Composable
internal fun MealPhotoControls(
    vm: MealsViewModel,
    photoId: String?,
    photoMime: String?,
    unavailable: Boolean,
    draft: MealPhotoDraft?,
    enabled: Boolean,
    selectionFailure: String?,
    onDraft: (MealPhotoDraft) -> Unit,
    onFailure: (String) -> Unit,
    onRemove: () -> Unit,
) {
    val context = LocalContext.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) scope.launch {
            try {
                val staged = withContext(Dispatchers.IO) {
                    val bytes = requireNotNull(context.contentResolver.openInputStream(uri)) { "无法读取所选照片" }.use { it.readBytes() }
                    vm.makeMealPhotoDraft(bytes, context.contentResolver.getType(uri))
                }
                onDraft(staged)
                vm.notice.value = AppNotice("照片已准备好，保存餐次后写入本机")
            } catch (error: Exception) {
                onFailure(error.message ?: "读取照片失败，请重新选择")
                vm.notice.value = AppNotice("照片未更改，餐次与状态仍可保存。${error.message.orEmpty()}", true)
            }
        }
    }
    Column(verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(4.dp)) {
        Text("餐次照片 · 选填", style = MaterialTheme.typography.titleSmall)
        if (draft != null || photoId != null) MealPhotoPreview(vm, photoId, unavailable, draft)
        if (photoMime != null && draft == null) Text(photoMime, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        androidx.compose.foundation.layout.Row {
            TextButton(onClick = { picker.launch("image/*") }, enabled = enabled) { Text(if (draft != null || photoId != null) "替换照片" else "选择照片") }
            if (draft != null || photoId != null) TextButton(onClick = onRemove, enabled = enabled) { Text("移除") }
        }
        selectionFailure?.let { Text("照片未更改，餐次与状态仍可保存。" + it, color = MaterialTheme.colorScheme.error) }
        if (draft != null) Text("保存餐次时一并保存照片；失败时保留当前照片。", style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
internal fun MealPhotoPreview(vm: MealsViewModel, photoId: String?, unavailable: Boolean, draft: MealPhotoDraft? = null) {
    var bitmap by remember(photoId, draft?.photoId) { mutableStateOf<ImageBitmap?>(null) }
    var failed by remember(photoId, draft?.photoId) { mutableStateOf(false) }
    LaunchedEffect(photoId, draft?.photoId) {
        val bytes = withContext(Dispatchers.IO) { draft?.bytes ?: photoId?.let { vm.readMealPhoto(it)?.bytes } }
        bitmap = withContext(Dispatchers.IO) {
            bytes?.let { runCatching { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }.getOrNull() }
        }
        failed = bytes == null || bitmap == null
    }
    when {
        (unavailable && draft == null) || failed -> Text("附件不可用，可重新选择照片或重新导出含照片备份。", color = MaterialTheme.colorScheme.onSurfaceVariant)
        bitmap != null -> Image(bitmap!!, contentDescription = "餐次照片", modifier = Modifier.fillMaxWidth().heightIn(max = 220.dp), contentScale = ContentScale.Fit)
        photoId != null || draft != null -> Text("正在读取照片…", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
