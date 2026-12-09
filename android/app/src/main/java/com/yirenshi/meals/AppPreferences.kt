package com.yirenshi.meals

import android.content.Context

@kotlinx.serialization.Serializable
internal data class DailyGoals(
    val waterMl: Int = 2_000,
    val sleepMinutes: Int = 480,
    val workoutMinutes: Int = 30,
)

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
    ).also { it.validate() }

    private companion object {
        const val KEY_WELCOME = "welcome_completed"
        const val KEY_ACCOUNT_USERNAME = "account_username"
        const val KEY_ACCOUNT_EXPIRY = "account_expires_at"
        const val KEY_WATER = "water_goal_ml"
        const val KEY_SLEEP = "sleep_goal_minutes"
        const val KEY_WORKOUT = "workout_goal_minutes"
    }
}
