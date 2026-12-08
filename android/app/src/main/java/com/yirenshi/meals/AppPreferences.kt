package com.yirenshi.meals

import android.content.Context
import org.json.JSONObject
import android.util.Base64

internal data class DailyGoals(
    val waterMl: Int = 2_000,
    val sleepMinutes: Int = 480,
    val workoutMinutes: Int = 30,
)

internal data class GoalsBackup(val goals: DailyGoals, val summary: String)

internal data class CachedAccount(val username: String, val expiresAt: String)

/** Only stores preferences that currently exist in the Android application. */
internal class AppPreferences(context: Context) {
    private val preferences = context.getSharedPreferences("local_preferences", Context.MODE_PRIVATE)

    fun hasCompletedWelcome(): Boolean = preferences.getBoolean(KEY_WELCOME, false)

    fun completeWelcome() {
        check(preferences.edit().putBoolean(KEY_WELCOME, true).commit()) { "无法保存欢迎页状态" }
    }

    fun saveAccount(username: String, expiresAt: String) {
        check(preferences.edit().putString(KEY_ACCOUNT_USERNAME, username)
            .putString(KEY_ACCOUNT_EXPIRY, expiresAt).commit()) { "无法保存账号状态" }
    }

    fun cachedAccount(): CachedAccount? {
        val username = preferences.getString(KEY_ACCOUNT_USERNAME, null)?.takeIf(String::isNotBlank) ?: return null
        val expiresAt = preferences.getString(KEY_ACCOUNT_EXPIRY, null)?.takeIf(String::isNotBlank) ?: return null
        return CachedAccount(username, expiresAt)
    }

    fun clearAccount() {
        preferences.edit().remove(KEY_ACCOUNT_USERNAME).remove(KEY_ACCOUNT_EXPIRY).commit()
    }

    fun goals(): DailyGoals = DailyGoals(
        waterMl = preferences.getInt(KEY_WATER, 2_000),
        sleepMinutes = preferences.getInt(KEY_SLEEP, 480),
        workoutMinutes = preferences.getInt(KEY_WORKOUT, 30),
    ).also(::validateGoals)

    fun saveGoals(goals: DailyGoals) {
        validateGoals(goals)
        check(preferences.edit()
            .putInt(KEY_WATER, goals.waterMl)
            .putInt(KEY_SLEEP, goals.sleepMinutes)
            .putInt(KEY_WORKOUT, goals.workoutMinutes)
            .commit()) { "每日目标保存失败，请检查设备存储空间" }
    }

    fun exportGoals(): String {
        val current = goals()
        return JSONObject()
            .put("format", BACKUP_FORMAT)
            .put("version", 1)
            .put("createdAt", System.currentTimeMillis())
            .put("goals", JSONObject()
                .put("waterMl", current.waterMl)
                .put("sleepMinutes", current.sleepMinutes)
                .put("workoutMinutes", current.workoutMinutes))
            .put("checksum", backupChecksum(current))
            .toString(2)
    }

    fun inspectBackup(raw: String): GoalsBackup {
        require(raw.length <= MAX_BACKUP_CHARS) { "备份文件超过大小上限" }
        val root = JSONObject(raw)
        require(root.getString("format") == BACKUP_FORMAT && root.getInt("version") == 1) {
            "不支持此备份文件格式"
        }
        val values = root.getJSONObject("goals")
        val restored = DailyGoals(
            waterMl = values.getInt("waterMl"),
            sleepMinutes = values.getInt("sleepMinutes"),
            workoutMinutes = values.getInt("workoutMinutes"),
        )
        validateGoals(restored)
        require(root.getString("checksum") == backupChecksum(restored)) { "备份校验失败，现有目标未更改" }
        val summary = "饮水 ${restored.waterMl} mL · 睡眠 ${formatHours(restored.sleepMinutes)} 小时 · 运动 ${restored.workoutMinutes} 分钟\nAndroid 当前只在本机保存每日目标，不含健康记录、账号或会话。"
        return GoalsBackup(restored, summary)
    }

    private fun validateGoals(goals: DailyGoals) {
        require(goals.waterMl in 500..5_000 && goals.waterMl % 250 == 0) { "饮水目标须为 500–5000 mL，按 250 mL 调整" }
        require(goals.sleepMinutes in 240..720 && goals.sleepMinutes % 30 == 0) { "睡眠目标须为 240–720 分钟，按 30 分钟调整" }
        require(goals.workoutMinutes in 10..120 && goals.workoutMinutes % 5 == 0) { "运动目标须为 10–120 分钟，按 5 分钟调整" }
    }

    private fun formatHours(minutes: Int): String = if (minutes % 60 == 0) "${minutes / 60}" else "${minutes / 60}.${minutes % 60 / 6}"

    private fun backupChecksum(goals: DailyGoals): String {
        val canonical = "${goals.waterMl}|${goals.sleepMinutes}|${goals.workoutMinutes}|$BACKUP_FORMAT|1"
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(canonical.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(digest, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    }

    private companion object {
        const val KEY_WELCOME = "welcome_completed"
        const val KEY_ACCOUNT_USERNAME = "account_username"
        const val KEY_ACCOUNT_EXPIRY = "account_expires_at"
        const val KEY_WATER = "water_goal_ml"
        const val KEY_SLEEP = "sleep_goal_minutes"
        const val KEY_WORKOUT = "workout_goal_minutes"
        const val BACKUP_FORMAT = "tanlang-hua-ji-goals-backup"
        const val MAX_BACKUP_CHARS = 16_384
    }
}
