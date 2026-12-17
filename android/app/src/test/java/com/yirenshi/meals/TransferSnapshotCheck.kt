package com.yirenshi.meals

fun main() {
    var checks = 0
    fun verify(value: Boolean) { check(value); checks++ }
    val original = listOf("record-1:250", "record-2:30")
    val preview = transferSnapshot(original, original + "incoming", 0L)
    verify(transferSnapshotFresh(preview, original, 0L))
    val savedRecord = listOf("record-1:310", "record-2:30")
    verify(!transferSnapshotFresh(preview, savedRecord, 0L))
    verify(!transferSnapshotFresh(preview, original, 1L))
    verify(!transferSnapshotFresh(preview, original + "new", 0L))
    val refreshed = transferSnapshotAfterRefresh(preview, savedRecord, 1L)
    verify(transferSnapshotFresh(refreshed, savedRecord, 1L))
    verify(refreshed.candidate == preview.candidate)
    verify(!transferSnapshotFresh(refreshed, savedRecord, 2L))
    println("$checks migration preview freshness assertions passed")
}
