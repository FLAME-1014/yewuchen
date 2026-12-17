package com.yirenshi.meals

import android.content.Context
import android.health.connect.HealthConnectException
import android.health.connect.HealthConnectManager
import android.health.connect.ReadRecordsRequestUsingFilters
import android.health.connect.ReadRecordsResponse
import android.health.connect.TimeInstantRangeFilter
import android.health.connect.datatypes.ExerciseSessionRecord
import android.health.connect.datatypes.ExerciseSessionType
import android.health.connect.datatypes.IntervalRecord
import android.health.connect.datatypes.SleepSessionRecord
import android.os.Build
import android.os.OutcomeReceiver
import android.os.ext.SdkExtensions
import androidx.annotation.RequiresApi
import java.security.MessageDigest
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset
import java.util.Locale
import java.util.concurrent.Executor
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.coroutines.suspendCoroutine

internal const val DEVICE_HEALTH_READ_SLEEP = "android.permission.health.READ_SLEEP"
internal const val DEVICE_HEALTH_READ_EXERCISE = "android.permission.health.READ_EXERCISE"
internal val DEVICE_HEALTH_PERMISSIONS = arrayOf(DEVICE_HEALTH_READ_SLEEP, DEVICE_HEALTH_READ_EXERCISE)

internal enum class DeviceHealthAvailability { AVAILABLE, FILE_IMPORT_ONLY }

internal data class DeviceHealthReadBatch(
    val entries: List<HealthEntry>,
    val skippedInvalid: Int,
    val truncated: Boolean,
)

internal object DeviceHealthReader {
    private const val MIN_EXTENSION = 7
    private const val PAGE_SIZE = 500
    private const val MAX_RECORDS_PER_TYPE = 4_000
    private val directExecutor = Executor { command -> command.run() }

    fun availability(context: Context): DeviceHealthAvailability {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            return DeviceHealthAvailability.FILE_IMPORT_ONLY
        }
        val extension = SdkExtensions.getExtensionVersion(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
        val manager = context.getSystemService(HealthConnectManager::class.java)
        return if (extension >= MIN_EXTENSION && manager != null) DeviceHealthAvailability.AVAILABLE
        else DeviceHealthAvailability.FILE_IMPORT_ONLY
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    suspend fun read(context: Context): DeviceHealthReadBatch {
        check(availability(context) == DeviceHealthAvailability.AVAILABLE) {
            "此设备不支持系统健康数据读取，请改用文件导入"
        }
        val manager = checkNotNull(context.getSystemService(HealthConnectManager::class.java)) {
            "系统健康数据服务不可用"
        }
        val end = Instant.now()
        val start = end.minus(Duration.ofDays(30))
        val sleep = readAll(manager, SleepSessionRecord::class.java, start, end)
        val exercise = readAll(manager, ExerciseSessionRecord::class.java, start, end)
        var skipped = 0
        val mapped = buildList {
            sleep.records.forEach { record -> record.toHealthEntry()?.let(::add) ?: skipped++ }
            exercise.records.forEach { record -> record.toHealthEntry()?.let(::add) ?: skipped++ }
        }
        return DeviceHealthReadBatch(
            entries = deduplicateDeviceHealthEntries(mapped),
            skippedInvalid = skipped,
            truncated = sleep.truncated || exercise.truncated,
        )
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private suspend fun <T : android.health.connect.datatypes.Record> readAll(
        manager: HealthConnectManager,
        recordType: Class<T>,
        start: Instant,
        end: Instant,
    ): PagedRecords<T> {
        val records = mutableListOf<T>()
        var pageToken = -1L
        var firstPage = true
        while (records.size < MAX_RECORDS_PER_TYPE) {
            val builder = ReadRecordsRequestUsingFilters.Builder(recordType)
                .setPageSize(PAGE_SIZE)
                .setTimeRangeFilter(TimeInstantRangeFilter.Builder().setStartTime(start).setEndTime(end).build())
            if (firstPage) builder.setAscending(false) else builder.setPageToken(pageToken)
            val response = readPage(manager, builder.build())
            records.addAll(response.records.take(MAX_RECORDS_PER_TYPE - records.size))
            pageToken = response.nextPageToken
            firstPage = false
            if (pageToken == -1L) return PagedRecords(records, false)
        }
        return PagedRecords(records, pageToken != -1L)
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private suspend fun <T : android.health.connect.datatypes.Record> readPage(
        manager: HealthConnectManager,
        request: ReadRecordsRequestUsingFilters<T>,
    ): ReadRecordsResponse<T> = suspendCoroutine { continuation ->
        manager.readRecords(
            request,
            directExecutor,
            object : OutcomeReceiver<ReadRecordsResponse<T>, HealthConnectException> {
                override fun onResult(result: ReadRecordsResponse<T>) = continuation.resume(result)
                override fun onError(error: HealthConnectException) = continuation.resumeWithException(error)
            },
        )
    }

    private data class PagedRecords<T>(val records: List<T>, val truncated: Boolean)
}

internal fun healthPreviewEntries(entries: List<HealthEntry>): List<HealthEntry> =
    deduplicateDeviceHealthEntries(entries.filter { it.kind == HealthKind.SLEEP || it.kind == HealthKind.WORKOUT })

internal fun deduplicateDeviceHealthEntries(entries: List<HealthEntry>): List<HealthEntry> {
    val unique = linkedMapOf<String, HealthEntry>()
    entries.forEach { entry ->
        val key = if (entry.source.isNotBlank()) "${entry.source}\u0000${entry.sourceId}" else entry.id
        if (key !in unique) unique[key] = entry
    }
    return unique.values.toList()
}

@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
private fun SleepSessionRecord.toHealthEntry(): HealthEntry? {
    val duration = Duration.between(startTime, endTime).toMinutes().toInt()
    if (duration !in 30..840) return null
    val source = sourceName() ?: return null
    val sourceId = metadata.id.takeIf(String::isNotBlank) ?: return null
    val offset = endZoneOffset
    val day = endTime.atOffset(offset).toLocalDate().toString()
    val zoneId = offset.toTimeZoneId()
    val startClock = startTime.atOffset(startZoneOffset).toLocalTime().withSecond(0).withNano(0).toString()
    val endClock = endTime.atOffset(offset).toLocalTime().withSecond(0).withNano(0).toString()
    return HealthEntry(
        id = stableHealthEntryId(source, sourceId),
        kind = HealthKind.SLEEP,
        day = day,
        amount = duration,
        start = startClock,
        end = endClock,
        zoneId = zoneId,
        source = source,
        sourceId = sourceId,
        usesReportedSleepDuration = HealthDates.sleepMinutes(day, startClock, endClock, zoneId) != duration,
    ).validatedOrNull()
}

@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
private fun ExerciseSessionRecord.toHealthEntry(): HealthEntry? {
    val duration = Duration.between(startTime, endTime).toMinutes().toInt()
    if (duration !in 1..300) return null
    val source = sourceName() ?: return null
    val sourceId = metadata.id.takeIf(String::isNotBlank) ?: return null
    return HealthEntry(
        id = stableHealthEntryId(source, sourceId),
        kind = HealthKind.WORKOUT,
        day = endTime.atOffset(endZoneOffset).toLocalDate().toString(),
        amount = duration,
        label = exerciseLabel(),
        zoneId = endZoneOffset.toTimeZoneId(),
        source = source,
        sourceId = sourceId,
    ).validatedOrNull()
}

@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
private fun IntervalRecord.sourceName(): String? = metadata.dataOrigin.packageName
    .takeIf(String::isNotBlank)?.let { "health-connect:$it" }

private fun HealthEntry.validatedOrNull(): HealthEntry? = runCatching { validate(); this }.getOrNull()

private fun stableHealthEntryId(source: String, sourceId: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest("$source\u0000$sourceId".toByteArray(Charsets.UTF_8))
    return "hc-" + digest.take(16).joinToString("") { byte -> "%02x".format(Locale.ROOT, byte.toInt() and 0xff) }
}

private fun ZoneOffset.toTimeZoneId(): String = if (totalSeconds == 0) "UTC" else "GMT$id"

@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
private fun ExerciseSessionRecord.exerciseLabel(): String {
    val custom = title?.toString()?.trim().orEmpty()
    if (custom.isNotEmpty()) return custom.take(40)
    return when (exerciseType) {
        ExerciseSessionType.EXERCISE_SESSION_TYPE_WALKING -> "步行"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING,
        ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING_TREADMILL -> "跑步"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_BIKING,
        ExerciseSessionType.EXERCISE_SESSION_TYPE_BIKING_STATIONARY -> "骑行"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_SWIMMING_OPEN_WATER,
        ExerciseSessionType.EXERCISE_SESSION_TYPE_SWIMMING_POOL -> "游泳"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_STRENGTH_TRAINING,
        ExerciseSessionType.EXERCISE_SESSION_TYPE_WEIGHTLIFTING -> "力量训练"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_YOGA -> "瑜伽"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_HIKING -> "徒步"
        ExerciseSessionType.EXERCISE_SESSION_TYPE_DANCING -> "舞蹈"
        else -> "运动 ${exerciseType}"
    }
}
