package com.yirenshi.meals

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import androidx.core.content.FileProvider
import androidx.exifinterface.media.ExifInterface
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Copies a selected image into private cache as a JPEG with no retained metadata. */
class PhotoTransfer(private val context: Context) {
    suspend fun sanitizeToCache(source: Uri): Result<SanitizedPhoto> = withContext(Dispatchers.IO) {
        var bitmap: Bitmap? = null
        var outputFile: File? = null
        try {
            val resolver = context.contentResolver
            val orientation = resolver.openInputStream(source)?.use { input ->
                ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
            } ?: throw IOException("无法读取所选照片")

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            val boundsInput = resolver.openInputStream(source) ?: throw IOException("无法读取所选照片")
            boundsInput.use { BitmapFactory.decodeStream(it, null, bounds) }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IOException("所选文件不是可读图片")

            val options = BitmapFactory.Options().apply {
                inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight)
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            val decoded = resolver.openInputStream(source)?.use { BitmapFactory.decodeStream(it, null, options) }
                ?: throw IOException("无法解码所选照片")
            bitmap = decoded

            val oriented = applyOrientation(decoded, orientation)
            if (oriented !== decoded) {
                decoded.recycle()
                bitmap = oriented
            }

            val sanitized = compressUnderLimit(bitmap ?: throw IOException("照片解码状态已丢失"))
            val directory = File(context.cacheDir, "recipe-share")
            if (!directory.isDirectory && !directory.mkdirs()) throw IOException("无法准备照片缓存")
            val sanitizedFile = File(directory, "${UUID.randomUUID()}.jpg")
            outputFile = sanitizedFile
            FileOutputStream(sanitizedFile).use { stream ->
                stream.write(sanitized)
                stream.flush()
            }
            val shareUri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", sanitizedFile)
            Result.success(SanitizedPhoto(shareUri))
        } catch (error: CancellationException) {
            outputFile?.delete()
            throw error
        } catch (error: Exception) {
            outputFile?.delete()
            Result.failure(IOException(error.message ?: "照片清洗失败，请重新选择", error))
        } catch (_: OutOfMemoryError) {
            outputFile?.delete()
            Result.failure(IOException("照片分辨率过高，清洗失败，请选择较小的图片"))
        } finally {
            bitmap?.takeIf { !it.isRecycled }?.recycle()
        }
    }

    fun shareRecipe(content: RecipeShareContent, photo: SanitizedPhoto?) {
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = if (photo == null) "text/plain" else photo.mimeType
            putExtra(Intent.EXTRA_TITLE, content.title)
            putExtra(Intent.EXTRA_TEXT, content.text)
            if (photo != null) {
                putExtra(Intent.EXTRA_STREAM, photo.contentUri)
                clipData = ClipData.newRawUri(content.title, photo.contentUri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        }
        context.startActivity(Intent.createChooser(intent, "分享菜谱"))
    }

    private fun sampleSize(width: Int, height: Int): Int {
        var sample = 1
        while (width / sample > MAX_IMAGE_DIMENSION || height / sample > MAX_IMAGE_DIMENSION) {
            sample *= 2
        }
        return sample
    }

    private fun compressUnderLimit(source: Bitmap): ByteArray {
        var current = source
        var owned: Bitmap? = null
        var lastSize = 0
        try {
            for (attempt in 0..MAX_RESIZE_ATTEMPTS) {
                val bytes = ByteArrayOutputStream()
                if (!current.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, bytes)) {
                    throw IOException("无法压缩所选照片")
                }
                lastSize = bytes.size()
                if (lastSize <= MAX_PHOTO_BYTES) return bytes.toByteArray()
                if (attempt == MAX_RESIZE_ATTEMPTS) break
                val resized = Bitmap.createScaledBitmap(
                    current,
                    (current.width * RESIZE_FACTOR).toInt().coerceAtLeast(1),
                    (current.height * RESIZE_FACTOR).toInt().coerceAtLeast(1),
                    true,
                )
                if (resized !== current) {
                    owned?.takeIf { it !== source && !it.isRecycled }?.recycle()
                    owned = resized.takeIf { it !== source }
                }
                current = resized
            }
        } finally {
            owned?.takeIf { it !== source && !it.isRecycled }?.recycle()
        }
        throw IOException("压缩后的照片仍超过 5 MiB（$lastSize 字节）")
    }

    private fun applyOrientation(bitmap: Bitmap, orientation: Int): Bitmap {
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(-90f); matrix.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
            else -> return bitmap
        }
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    }

    private companion object {
        const val MAX_PHOTO_BYTES = 5 * 1024 * 1024
        const val MAX_IMAGE_DIMENSION = 2048
        const val MAX_RESIZE_ATTEMPTS = 5
        const val JPEG_QUALITY = 85
        const val RESIZE_FACTOR = 0.72f
    }
}
