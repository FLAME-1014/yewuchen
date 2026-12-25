package com.yirenshi.meals

/** Keep the candidate and the comparison shown to the user in one in-memory session. */
internal data class BackupRestorePreview(
    val backup: HealthBackup,
    val fileName: String,
    val modifiedAt: Long?,
    val current: HealthData,
    val journalRevision: String?,
    val reminders: String,
    val reminderSummary: ReminderStateSummary,
    val acknowledged: Boolean = false,
    val stale: Boolean = false,
    val error: String? = null,
) {
    fun invalidate() = copy(stale = true, acknowledged = false, error = null)

    fun afterLiveSnapshot(live: HealthData, reminderStateSnapshot: String?): BackupRestorePreview =
        if (current != live || reminderStateSnapshot?.let { reminders != it } == true) invalidate() else this

    fun checkedData(live: HealthData, revision: String?): HealthData {
        check(acknowledged && !stale && current == live && journalRevision == revision) { RESTORE_CONFLICT }
        return HealthData(backup.goals, backup.entries ?: current.entries, backup.life ?: current.life)
    }
}

internal const val RESTORE_CONFLICT = "本机资料或提醒已变化，请刷新预览并重新确认。"
