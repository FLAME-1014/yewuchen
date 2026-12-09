package com.yirenshi.meals

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import java.util.Locale
import java.util.TimeZone

internal enum class TransferCategory(val field: String, val title: String) {
    GOALS("goals", "每日目标"), HEALTH("health", "健康记录"), PLANS("plans", "单次计划"),
    SERIES("series", "重复安排与打卡"), STATES("states", "心情、精力与短记")
}

@Serializable
internal data class TransferEntry(val id: String, val kind: String, val day: String, val amount: Int,
    val label: String, val start: String, val end: String, val zoneId: String? = null,
    val source: String? = null, val sourceId: String? = null) {
    fun toLocal(): HealthEntry {
        require(kind in setOf("water", "sleep", "workout")) { "无法识别健康记录类型" }
        require((source == null) == (sourceId == null) && source?.isBlank() != true && sourceId?.isBlank() != true)
        require(zoneId?.isBlank() != true)
        val zone = zoneId ?: if (kind == "sleep") TimeZone.getDefault().id else ""
        return HealthEntry(id, HealthKind.valueOf(kind.uppercase(Locale.ROOT)), day, amount, label, start, end,
            zone, source.orEmpty(), sourceId.orEmpty(), usesReportedSleepDuration = kind == "sleep" &&
                HealthDates.sleepMinutes(day, start, end, zone) != amount).also { it.validate() }
    }
}

private fun HealthEntry.toPortable() = TransferEntry(id, kind.name.lowercase(Locale.ROOT), day, amount, label, start, end,
    zoneId.takeIf { it.isNotEmpty() }, source.takeIf { it.isNotEmpty() }, sourceId.takeIf { it.isNotEmpty() })

internal data class TransferContent(val goals: DailyGoals? = null, val health: List<HealthEntry>? = null,
    val plans: List<Plan>? = null, val series: List<LifeSeries>? = null, val occurrences: List<LifeOccurrence>? = null,
    val states: List<LifeState>? = null) {
    fun categories() = TransferCategory.values().filter { category -> when (category) {
        TransferCategory.GOALS -> goals != null
        TransferCategory.HEALTH -> health != null
        TransferCategory.PLANS -> plans != null
        TransferCategory.SERIES -> series != null
        TransferCategory.STATES -> states != null
    } }.toSet()
}

internal object LifeTransfer {
    private const val KIND = "yewuchen-life-transfer"
    fun export(base: HealthData, categories: Set<TransferCategory>): String {
        require(categories.isNotEmpty()) { "请选择要导出的类别" }
        val body = buildJsonObject {
            if (TransferCategory.GOALS in categories) put("goals", journalJson.encodeToJsonElement(base.goals))
            if (TransferCategory.HEALTH in categories) put("health", Json.encodeToJsonElement(base.entries.map { it.toPortable() }))
            if (TransferCategory.PLANS in categories) put("plans", journalJson.encodeToJsonElement(base.life.plans))
            if (TransferCategory.SERIES in categories) {
                put("series", journalJson.encodeToJsonElement(base.life.series))
                put("occurrences", journalJson.encodeToJsonElement(base.life.occurrences))
            }
            if (TransferCategory.STATES in categories) put("states", journalJson.encodeToJsonElement(base.life.states))
        }
        return buildJsonObject { put("kind", KIND); put("version", 1); put("data", body) }.toString().also { parse(it) }
    }

    fun parse(raw: String): TransferContent {
        require(raw.toByteArray(Charsets.UTF_8).size <= MAX_HEALTH_BYTES) { "迁移文件超过 16 MiB" }
        val root = Json.parseToJsonElement(raw).jsonObject
        require(root["kind"] == JsonPrimitive(KIND) && root["version"] == JsonPrimitive(1)) { "请选择生活资料 v1 文件" }
        val data = root.getValue("data").jsonObject
        require(data.isNotEmpty() && data.keys.all { it == "occurrences" || TransferCategory.values().any { c -> c.field == it } })
        require(("series" in data) == ("occurrences" in data)) { "重复安排与打卡记录须同时存在" }
        val goals = data["goals"]?.let {
            require(it.jsonObject.keys == setOf("waterMl", "sleepMinutes", "workoutMinutes")) { "目标字段不完整" }
            journalJson.decodeFromJsonElement<DailyGoals>(it).also { g -> g.validate() }
        }
        val health = data["health"]?.let { journalJson.decodeFromJsonElement<List<TransferEntry>>(it).map { e -> e.toLocal() } }
        val plans = data["plans"]?.let { journalJson.decodeFromJsonElement<List<Plan>>(it) }
        val series = data["series"]?.let { journalJson.decodeFromJsonElement<List<LifeSeries>>(it) }
        val occurrences = data["occurrences"]?.let { journalJson.decodeFromJsonElement<List<LifeOccurrence>>(it) }
        val states = data["states"]?.let { journalJson.decodeFromJsonElement<List<LifeState>>(it) }
        LifeData(plans = plans.orEmpty(), series = series.orEmpty(), occurrences = occurrences.orEmpty(), states = states.orEmpty()).validate()
        return TransferContent(goals, health, plans, series, occurrences, states)
    }
}

internal data class TransferPreview(val base: HealthData, val result: HealthData, val added: Int,
    val duplicates: Int, val conflicts: List<String>, val workoutChoices: List<HealthEntry>)

internal fun previewTransfer(base: HealthData, incoming: TransferContent, selected: Set<TransferCategory>,
    overwriteGoals: Boolean, separateWorkouts: Set<String> = emptySet()): TransferPreview {
    var added = 0
    var duplicates = 0
    val conflicts = mutableListOf<String>()
    val choices = mutableListOf<HealthEntry>()
    fun <T,K> merge(old: List<T>, rows: List<T>, label: String, key: (T) -> K): List<T> {
        val byKey = old.associateBy(key).toMutableMap()
        for (row in rows) {
            val id = key(row)
            val prior = byKey[id]
            if (prior == null) { byKey[id] = row; added++ }
            else if (prior == row) duplicates++ else conflicts.add("$label $id 已有不同内容，保留本机")
        }
        return byKey.values.toList()
    }
    var life = base.life
    if (TransferCategory.PLANS in selected) life = life.copy(plans = merge(life.plans, incoming.plans.orEmpty(), "计划") { it.id })
    if (TransferCategory.SERIES in selected) {
        val localSeries = life.series.associateBy { it.id }
        val rejected = incoming.series.orEmpty().filter { localSeries[it.id]?.let { old -> old != it } == true }.map { it.id }.toSet()
        val accepted = incoming.occurrences.orEmpty().filter {
            if (it.seriesId !in rejected) true else { conflicts.add("${it.day} 所属系列有冲突，跳过此次打卡"); false }
        }
        life = life.copy(series = merge(life.series, incoming.series.orEmpty(), "系列") { it.id },
            occurrences = merge(life.occurrences, accepted, "打卡") { it.seriesId to it.day })
    }
    if (TransferCategory.STATES in selected) life = life.copy(states = merge(life.states, incoming.states.orEmpty(), "状态") { it.day })
    val entries = base.entries.associateBy { it.id }.toMutableMap()
    val sources = base.entries.filter { it.source.isNotEmpty() }.associateBy { it.source to it.sourceId }.toMutableMap()
    val sleepDays = base.entries.filter { it.kind == HealthKind.SLEEP }.map { it.day }.toMutableSet()
    val manualDays = base.entries.filter { it.kind == HealthKind.WORKOUT && it.source.isEmpty() }.map { it.day }.toSet()
    for (row in incoming.health.orEmpty().filter { TransferCategory.HEALTH in selected }) {
        val prior = entries[row.id] ?: sources[row.source to row.sourceId]
        if (prior != null) {
            if (prior.copy(id = row.id) == row) duplicates++ else conflicts.add("${row.day} 记录标识相同，保留本机记录")
            continue
        }
        if (row.kind == HealthKind.SLEEP && !sleepDays.add(row.day)) { conflicts.add("${row.day} 已有睡眠，保留原记录"); continue }
        if (row.kind == HealthKind.WORKOUT && row.source.isNotEmpty() && row.day in manualDays) {
            choices.add(row)
            if (row.id !in separateWorkouts) { conflicts.add("${row.day} 运动与手记同日，已跳过"); continue }
        }
        entries[row.id] = row
        if (row.source.isNotEmpty()) sources[row.source to row.sourceId] = row
        added++
    }
    val goals = if (overwriteGoals && TransferCategory.GOALS in selected) incoming.goals ?: base.goals else base.goals
    val result = base.copy(goals = goals, life = life, entries = entries.values.toList()).also { it.validateAll() }
    return TransferPreview(base, result, added, duplicates, conflicts, choices)
}
