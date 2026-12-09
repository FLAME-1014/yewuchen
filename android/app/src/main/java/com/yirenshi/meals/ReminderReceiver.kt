package com.yirenshi.meals

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.util.concurrent.Executors

internal object ReminderPlatform {
    private const val CHANNEL = "life_reminders_v1"
    private const val PREFIX = "com.yirenshi.meals.reminder."
    const val FIRE = PREFIX + "FIRE"
    const val IGNORE = PREFIX + "IGNORE"
    const val LATER = PREFIX + "LATER"
    const val OPEN = PREFIX + "OPEN"
    private const val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

    private fun uri(id: String, token: String = "") = Uri.Builder().scheme("meals-reminder").authority("local")
        .appendPath(id).apply { if (token.isNotEmpty()) appendQueryParameter("instance", token) }.build()

    private fun operation(c: Context, action: String, id: String, token: String = "") = PendingIntent.getBroadcast(c, 0,
        Intent(c, ReminderReceiver::class.java).setAction(action).setData(uri(id, token)), FLAGS)

    fun schedule(c: Context, row: ReminderRow) {
        requireNotNull(c.getSystemService(AlarmManager::class.java)).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,
            row.wakeTime(), operation(c, FIRE, row.rule.id))
    }

    fun clearNotification(c: Context, id: String) { NotificationManagerCompat.from(c).cancel(id, 1) }

    fun cancel(c: Context, id: String) {
        val alarm = operation(c, FIRE, id)
        requireNotNull(c.getSystemService(AlarmManager::class.java)).cancel(alarm)
        alarm.cancel()
        clearNotification(c, id)
    }

    fun allowed(c: Context): Boolean {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT >= 26) {
            val manager = requireNotNull(c.getSystemService(NotificationManager::class.java))
            manager.createNotificationChannel(NotificationChannel(CHANNEL, "生活提醒", NotificationManager.IMPORTANCE_DEFAULT))
            return manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }
        return true
    }

    fun notify(c: Context, row: ReminderRow): Boolean {
        if (!allowed(c)) return false
        val rule = row.rule
        val intent = Intent(c, MainActivity::class.java).setAction(OPEN).setData(uri(rule.id, row.token))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(ReminderEngine.EXTRA_KIND, rule.kind).putExtra(ReminderEngine.EXTRA_TOKEN, row.token)
        val ignore = operation(c, IGNORE, rule.id, row.token)
        val notification = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.reminder_notification).setContentTitle(rule.label)
            .setContentText("${row.occurrenceDay} ${rule.time} · 点按去记录")
            .setContentIntent(PendingIntent.getActivity(c, 0, intent, FLAGS)).setAutoCancel(true)
            .setDeleteIntent(ignore).setOnlyAlertOnce(true).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .addAction(0, "稍后 10 分钟", operation(c, LATER, rule.id, row.token))
            .addAction(0, "忽略本次", ignore).build()
        return try { NotificationManagerCompat.from(c).notify(rule.id, 1, notification); true }
        catch (_: SecurityException) { false }
    }
}

/** Manifest receiver is non-exported. Only system events and our immutable PendingIntents enter here. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        val result = goAsync()
        val app = context.applicationContext
        executor.execute {
            try {
                when (action) {
                    Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> ReminderEngine.refresh(app, rearm = true)
                    Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED -> ReminderEngine.refresh(app, resetClock = true, rearm = true)
                    ReminderPlatform.FIRE -> ReminderEngine.refresh(app)
                    ReminderPlatform.IGNORE, ReminderPlatform.LATER -> {
                        val id = intent.data?.lastPathSegment
                        val token = intent.data?.getQueryParameter("instance")
                        if (id != null && token != null) ReminderEngine.respond(app, id, token, later = action == ReminderPlatform.LATER)
                    }
                }
            } catch (e: Exception) { Log.w("LifeReminders", "Reminder update failed", e) }
            finally { result.finish() }
        }
    }

    private companion object { val executor = Executors.newSingleThreadExecutor() }
}
