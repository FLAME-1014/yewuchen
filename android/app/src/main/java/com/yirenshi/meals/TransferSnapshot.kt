package com.yirenshi.meals

/** Keeps the exact base shown for a migration preview together with its candidate result. */
internal data class TransferSnapshot<T>(val base: T, val candidate: T, val revision: Long)

internal fun <T> transferSnapshot(base: T, candidate: T, revision: Long) = TransferSnapshot(base, candidate, revision)

internal fun <T> transferSnapshotFresh(preview: TransferSnapshot<T>, current: T, revision: Long): Boolean =
    preview.base == current && preview.revision == revision

internal fun migrationBaseFresh(previewBase: HealthData, current: HealthData): Boolean = previewBase == current

internal fun migrationPreviewFresh(previewBase: HealthData, inMemory: HealthData, persisted: HealthData): Boolean =
    previewBase == inMemory && previewBase == persisted

internal fun <T> transferSnapshotAfterRefresh(preview: TransferSnapshot<T>, current: T, revision: Long): TransferSnapshot<T> =
    TransferSnapshot(current, preview.candidate, revision)
