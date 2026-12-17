package com.yirenshi.meals

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.health.connect.HealthConnectManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import java.io.ByteArrayOutputStream
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class DeviceHealthUiState { READY, PERMISSION_REQUIRED, DENIED, READING, PREVIEW, EMPTY, FAILED, FILE_ONLY }

@Composable
internal fun DeviceHealthSettings(onRead: (List<HealthEntry>) -> Unit, onCancel: () -> Unit = {}) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val availability = remember(context) { DeviceHealthReader.availability(context) }
    var state by remember { mutableStateOf(DeviceHealthUiState.FILE_ONLY) }
    var message by remember { mutableStateOf("") }
    var preview by remember { mutableStateOf(emptyList<HealthEntry>()) }

    fun accept(entries: List<HealthEntry>, detail: String = "", fromFile: Boolean = false) {
        preview = healthPreviewEntries(entries)
        state = if (preview.isEmpty()) DeviceHealthUiState.EMPTY else DeviceHealthUiState.PREVIEW
        val summary = if (preview.isEmpty()) "没有可导入的睡眠或运动记录" else "可预览 ${preview.size} 条睡眠与运动记录"
        val excludedWater = if (fromFile && entries.any { it.kind == HealthKind.WATER }) "。本次不导入饮水记录" else ""
        message = summary + excludedWater + detail
    }

    fun readDevice() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
        state = DeviceHealthUiState.READING
        message = "正在读取最近 30 天的睡眠与运动"
        scope.launch {
            try {
                val batch = DeviceHealthReader.read(context)
                val notes = buildList {
                    if (batch.skippedInvalid > 0) add("跳过 ${batch.skippedInvalid} 条不完整或超出手记范围的记录")
                    if (batch.truncated) add("记录较多，预览已达到本次读取上限")
                }
                accept(batch.entries, notes.joinToString("，", prefix = if (notes.isEmpty()) "" else "。"))
            } catch (error: CancellationException) {
                throw error
            } catch (error: SecurityException) {
                state = DeviceHealthUiState.DENIED
                message = "系统未授予睡眠和运动读取权限"
            } catch (error: Exception) {
                state = DeviceHealthUiState.FAILED
                message = "读取失败。${error.message.orEmpty()}"
            }
        }
    }

    val permissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        if (DEVICE_HEALTH_PERMISSIONS.all { result[it] == true || hasPermission(context, it) }) {
            state = DeviceHealthUiState.READY
            message = "已授权读取睡眠与运动"
            readDevice()
        } else {
            state = DeviceHealthUiState.DENIED
            message = "未授予全部权限，可前往系统设置重新授权"
        }
    }
    val importFile = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            state = DeviceHealthUiState.READING
            message = "正在读取健康记录文件"
            try {
                val raw = withContext(Dispatchers.IO) { readDeviceHealthFile(context, uri) }
                val entries = LifeTransfer.parse(raw).health.orEmpty()
                accept(entries, fromFile = true)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                state = DeviceHealthUiState.FAILED
                message = "文件读取失败。${error.message.orEmpty()}"
            }
        }
    }

    LaunchedEffect(availability) {
        state = when {
            availability == DeviceHealthAvailability.FILE_IMPORT_ONLY -> DeviceHealthUiState.FILE_ONLY
            DEVICE_HEALTH_PERMISSIONS.all { hasPermission(context, it) } -> DeviceHealthUiState.READY
            else -> DeviceHealthUiState.PERMISSION_REQUIRED
        }
        message = when (state) {
            DeviceHealthUiState.FILE_ONLY -> "此设备使用生活资料文件导入睡眠与运动"
            DeviceHealthUiState.READY -> "已授权读取最近 30 天的睡眠与运动"
            else -> "授权后只读最近 30 天的睡眠与运动，保存前会先预览"
        }
    }

    ContentCard {
        Text("设备健康数据", style = MaterialTheme.typography.titleMedium)
        Text(message, color = if (state == DeviceHealthUiState.FAILED) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
        if (state == DeviceHealthUiState.READING) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator()
            }
        }
        when (state) {
            DeviceHealthUiState.PERMISSION_REQUIRED -> PrimaryAction("授权读取", { permissions.launch(DEVICE_HEALTH_PERMISSIONS) })
            DeviceHealthUiState.READY -> PrimaryAction("读取设备记录", ::readDevice)
            DeviceHealthUiState.DENIED -> {
                PrimaryAction("重新请求授权", { permissions.launch(DEVICE_HEALTH_PERMISSIONS) })
                SecondaryAction("打开系统健康权限", { openDeviceHealthPermissionSettings(context) })
            }
            DeviceHealthUiState.PREVIEW -> DeviceHealthPreview(preview, {
                val accepted = preview
                preview = emptyList()
                state = if (availability == DeviceHealthAvailability.AVAILABLE) DeviceHealthUiState.READY else DeviceHealthUiState.FILE_ONLY
                message = "已转到迁移预览，请核对后保存。"
                onRead(accepted)
            }, {
                preview = emptyList()
                message = "已取消预览，未导入记录。"
                state = if (availability == DeviceHealthAvailability.AVAILABLE) DeviceHealthUiState.READY else DeviceHealthUiState.FILE_ONLY
                onCancel()
            })
            DeviceHealthUiState.EMPTY, DeviceHealthUiState.FAILED -> {
                if (availability == DeviceHealthAvailability.AVAILABLE) PrimaryAction("重新读取", ::readDevice)
            }
            else -> Unit
        }
        if (state != DeviceHealthUiState.READING && state != DeviceHealthUiState.PREVIEW) {
            SecondaryAction("从生活资料文件导入", { importFile.launch(arrayOf("application/json", "text/json", "application/octet-stream")) })
        }
        if (availability == DeviceHealthAvailability.AVAILABLE && state != DeviceHealthUiState.DENIED) {
            TextAction("管理或撤销系统健康权限", { openDeviceHealthPermissionSettings(context) })
        }
    }
}

@Composable
private fun DeviceHealthPreview(entries: List<HealthEntry>, confirm: () -> Unit, cancel: () -> Unit) {
    val sleep = entries.count { it.kind == HealthKind.SLEEP }
    val workout = entries.count { it.kind == HealthKind.WORKOUT }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("预览：睡眠 $sleep 条 · 运动 $workout 条", style = MaterialTheme.typography.bodyLarge)
        entries.take(5).forEach { entry ->
            val label = if (entry.kind == HealthKind.SLEEP) "睡眠 ${entry.amount} 分钟" else "${entry.label} ${entry.amount} 分钟"
            Text("${entry.day} · $label", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (entries.size > 5) Text("另有 ${entries.size - 5} 条", style = MaterialTheme.typography.bodySmall)
        PrimaryAction("交给迁移预览", confirm)
        TextAction("取消", cancel)
    }
}

private fun hasPermission(context: Context, permission: String): Boolean =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

private fun openDeviceHealthPermissionSettings(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
    val intent = Intent(HealthConnectManager.ACTION_MANAGE_HEALTH_PERMISSIONS)
        .putExtra(Intent.EXTRA_PACKAGE_NAME, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
        context.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
        context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

private fun readDeviceHealthFile(context: Context, uri: Uri): String {
    val input = context.contentResolver.openInputStream(uri) ?: throw IOException("无法打开所选文件")
    return input.use { stream ->
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val count = stream.read(buffer)
            if (count < 0) break
            require(output.size() + count <= MAX_HEALTH_BYTES) { "文件超过 16 MiB 上限" }
            output.write(buffer, 0, count)
        }
        output.toString(Charsets.UTF_8.name())
    }
}
