import { cleanHealthEntry, isValidHealthEntry } from './local-data'
import type { DailyGoals, HealthEntry, LocalAppData } from './local-data'
import { record, text, validDay, validPlan, validSeries, validOccurrence, validState, seriesOccurs, validLifeCollections } from './life-data'
import type { DayPlan, LifeSeries, Occurrence, DayState } from './life-data'

export interface TransferData {
  goals?: DailyGoals; health?: HealthEntry[]; plans?: DayPlan[]; series?: LifeSeries[]; occurrences?: Occurrence[]; states?: DayState[]
}
export interface LifeTransfer { kind: 'yewuchen-life-transfer'; version: 1; data: TransferData }
export type TransferCategory = 'goals' | 'health' | 'plans' | 'series' | 'states'
export interface MergeResult { candidate: LocalAppData; added: number; duplicates: number; conflicts: string[]; warnings: string[]; zones: string[] }
export interface HealthOverlap { incoming: HealthEntry; existing: HealthEntry[] }
export function validGoals(value: unknown): value is DailyGoals {
  if (!record(value)) return false
  return Number.isInteger(value.waterMl) && Number(value.waterMl) >= 500 && Number(value.waterMl) <= 5000 && Number(value.waterMl) % 250 === 0 &&
    Number.isInteger(value.sleepMinutes) && Number(value.sleepMinutes) >= 240 && Number(value.sleepMinutes) <= 720 && Number(value.sleepMinutes) % 30 === 0 &&
    Number.isInteger(value.workoutMinutes) && Number(value.workoutMinutes) >= 10 && Number(value.workoutMinutes) <= 120 && Number(value.workoutMinutes) % 5 === 0
}
function normalized(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalized)
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalized(value[key])]))
  return value
}
function same(left: unknown, right: unknown): boolean { return JSON.stringify(normalized(left)) === JSON.stringify(normalized(right)) }
function checkedArray<T>(value: unknown, valid: (item: unknown) => item is T, key: (item: T) => string): T[] {
  if (!Array.isArray(value) || value.length > 20000 || !value.every(valid) || new Set(value.map(key)).size !== value.length) {
    throw new Error('迁移文件含无效、重复或过多的记录。')
  }
  return value
}
export function parseTransfer(input: string): LifeTransfer {
  const file: unknown = JSON.parse(input)
  if (!record(file) || file.kind !== 'yewuchen-life-transfer' || file.version !== 1 || !record(file.data)) {
    throw new Error('请选择生活资料迁移 v1 JSON 文件。')
  }
  if (Object.keys(file).some((key) => !['kind', 'version', 'data'].includes(key))) throw new Error('迁移文件包含未知顶层字段。')
  const source = file.data
  const keys = Object.keys(source)
  if (!keys.length || keys.some((key) => !['goals', 'health', 'plans', 'series', 'occurrences', 'states'].includes(key))) {
    throw new Error('迁移类别为空或包含未知类别。')
  }
  const data: TransferData = {}
  if ('goals' in source) {
    if (!validGoals(source.goals)) throw new Error('迁移目标的单位、范围或步长无效。')
    data.goals = { waterMl: source.goals.waterMl, sleepMinutes: source.goals.sleepMinutes, workoutMinutes: source.goals.workoutMinutes }
  }
  if ('health' in source) data.health = checkedArray(source.health, isValidHealthEntry, (entry) => entry.id).map(cleanHealthEntry)
  if ('plans' in source) data.plans = checkedArray(source.plans, validPlan, (plan) => plan.id)
    .map((p) => ({ id: p.id, day: p.day, title: p.title, done: p.done }))
  if (('series' in source) !== ('occurrences' in source)) throw new Error('重复系列与单次完成记录必须一并迁移。')
  if ('series' in source) {
    data.series = checkedArray(source.series, validSeries, (series) => series.id)
      .map((s) => ({ id: s.id, title: s.title, kind: s.kind, startDay: s.startDay, endDay: s.endDay, weekdays: [...s.weekdays].sort((a, b) => a - b) }))
    data.occurrences = checkedArray(source.occurrences, validOccurrence, (o) => `${o.seriesId}:${o.day}`)
      .map((o) => ({ seriesId: o.seriesId, day: o.day, status: o.status }))
    if (!validLifeCollections({ plans: [], states: [], series: data.series, occurrences: data.occurrences })) {
      throw new Error('重复记录的日期、结束日或所属系列不一致。')
    }
  }
  if ('states' in source) data.states = checkedArray(source.states, validState, (state) => state.day)
    .map((s) => ({ day: s.day, mood: s.mood, energy: s.energy, note: s.note }))
  return { kind: 'yewuchen-life-transfer', version: 1, data }
}
export function createTransfer(local: LocalAppData, categories: TransferCategory[]): LifeTransfer {
  if (!categories.length) throw new Error('请至少选择一个迁移类别。')
  const data: TransferData = {}
  for (const category of categories) {
    if (category === 'goals') data.goals = { ...local.goals }
    if (category === 'health') data.health = local.entries.map(cleanHealthEntry)
    if (category === 'plans') data.plans = local.life.plans
    if (category === 'series') { data.series = local.life.series; data.occurrences = local.life.occurrences }
    if (category === 'states') data.states = local.life.states
  }
  return parseTransfer(JSON.stringify({ kind: 'yewuchen-life-transfer', version: 1, data }))
}

export function selectTransferCategories(file: LifeTransfer, categories: TransferCategory[]): LifeTransfer {
  const selected = new Set(categories)
  if (!selected.size) throw new Error('请至少选择一个接收类别。')
  const data: TransferData = {}
  if (selected.has('goals') && file.data.goals) data.goals = file.data.goals
  if (selected.has('health') && file.data.health) data.health = file.data.health
  if (selected.has('plans') && file.data.plans) data.plans = file.data.plans
  if (selected.has('series') && file.data.series && file.data.occurrences) {
    data.series = file.data.series; data.occurrences = file.data.occurrences
  }
  if (selected.has('states') && file.data.states) data.states = file.data.states
  return parseTransfer(JSON.stringify({ kind: 'yewuchen-life-transfer', version: 1, data }))
}

export function healthOverlaps(local: LocalAppData, file: LifeTransfer): HealthOverlap[] {
  return (file.data.health ?? []).flatMap((incoming) => {
    const duplicate = local.entries.some((row) => row.id === incoming.id ||
      (incoming.source && incoming.sourceId && row.source === incoming.source && row.sourceId === incoming.sourceId))
    if (duplicate) return []
    const existing = local.entries.filter((row) => row.day === incoming.day && row.kind === incoming.kind &&
      (incoming.kind === 'sleep' || (incoming.kind === 'workout' && !row.source)))
    return existing.length ? [{ incoming, existing }] : []
  })
}

export function mergeTransfer(
  local: LocalAppData,
  file: LifeTransfer,
  overwriteGoals = false,
  replaceHealthById: Record<string, string> = {},
  skipHealthIds: string[] = [],
): MergeResult {
  const candidate = structuredClone(local)
  const result: MergeResult = { candidate, added: 0, duplicates: 0, conflicts: [], warnings: [], zones: [] }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  function merge<T>(incoming: T[], current: T[], key: (item: T) => string, label: string): void {
    for (const item of incoming) {
      const existing = current.find((row) => key(row) === key(item))
      if (!existing) { current.push(structuredClone(item)); result.added++ }
      else if (same(existing, item)) result.duplicates++
      else result.conflicts.push(`${label} ${key(item)}：本机内容已保留`)
    }
  }
  if (file.data.goals) {
    if (same(local.goals, file.data.goals)) result.duplicates++
    else if (overwriteGoals) { candidate.goals = { ...file.data.goals }; result.added++ }
    else result.conflicts.push('每日目标：需单独勾选覆盖，当前保留本机目标')
  }
  const incomingSleepDays = new Set<string>()
  for (const entry of file.data.health ?? []) {
    if (entry.kind === 'sleep') {
      if (incomingSleepDays.has(entry.day)) {
        result.conflicts.push(`健康记录 ${entry.id}（${entry.day}）：来源中同日起床睡眠重复，已跳过`)
        continue
      }
      incomingSleepDays.add(entry.day)
    }
    if (entry.zoneId && entry.zoneId !== zone) result.zones.push(`${entry.day} 睡眠原时区 ${entry.zoneId}，保留原日期与 ${entry.amount} 分钟`)
    const existing = candidate.entries.find((row) => row.id === entry.id ||
      (entry.source && entry.sourceId && row.source === entry.source && row.sourceId === entry.sourceId))
    if (existing) {
      if (same({ ...existing, id: entry.id }, entry)) result.duplicates++
      else result.conflicts.push(`健康记录 ${entry.id}：标识冲突，保留本机`)
      continue
    }
    const overlap = candidate.entries.filter((row) => row.day === entry.day && row.kind === entry.kind &&
      (entry.kind === 'sleep' || (entry.kind === 'workout' && !row.source)))
    const replaceId = replaceHealthById[entry.id]
    if (skipHealthIds.includes(entry.id)) {
      result.conflicts.push(`健康记录 ${entry.id}（${entry.day}）：按选择保留本机记录，来源记录已跳过`)
      continue
    }
    if (replaceId && !overlap.some((row) => row.id === replaceId)) {
      result.conflicts.push(`健康记录 ${entry.id}（${entry.day}）：选中的本机替换记录已变化，来源记录已跳过`)
      continue
    }
    if (entry.kind === 'sleep' && overlap.length && !replaceId) {
      result.conflicts.push(`健康记录 ${entry.id}（${entry.day}）：同日起床睡眠 ${overlap.map((row) => `${row.id} ${row.amount} 分钟`).join('、')}，本机记录已保留，来源记录已跳过`)
      continue
    }
    if (entry.kind === 'workout' && overlap.length && !replaceId) {
      result.warnings.push(`运动 ${entry.id}（${entry.day} ${entry.amount} 分钟）与本机手记同日：${overlap.map((row) => `${row.id} ${row.label} ${row.amount} 分钟`).join('、')}；均已保留`)
    }
    if (replaceId) candidate.entries = candidate.entries.filter((row) => row.id !== replaceId)
    candidate.entries.push(cleanHealthEntry(entry)); result.added++
  }
  merge(file.data.plans ?? [], candidate.life.plans, (plan) => plan.id, '单次计划')
  const rejectedSeries = new Set<string>()
  for (const series of file.data.series ?? []) {
    const existing = candidate.life.series.find((row) => row.id === series.id)
    if (existing && !same(existing, series)) rejectedSeries.add(series.id)
  }
  merge(file.data.series ?? [], candidate.life.series, (series) => series.id, '重复系列')
  for (const occurrence of file.data.occurrences ?? []) {
    const series = candidate.life.series.find((row) => row.id === occurrence.seriesId)
    if (rejectedSeries.has(occurrence.seriesId) || !series || !seriesOccurs(series, occurrence.day)) {
      result.conflicts.push(`单次完成 ${occurrence.seriesId}:${occurrence.day}：所属系列冲突，已跳过`)
    } else merge([occurrence], candidate.life.occurrences, (row) => `${row.seriesId}:${row.day}`, '单次完成')
  }
  merge(file.data.states ?? [], candidate.life.states, (state) => state.day, '状态短记')
  return result
}
export function transferSummary(file: LifeTransfer): string {
  const data = file.data
  return [data.goals ? '每日目标 1 组' : '', data.health ? `健康 ${data.health.length} 条` : '',
    data.plans ? `单次计划 ${data.plans.length} 项` : '', data.series ? `重复系列 ${data.series.length} 项 / 完成记录 ${data.occurrences?.length ?? 0} 项` : '',
    data.states ? `状态短记 ${data.states.length} 天` : ''].filter(Boolean).join('；')
}

export interface HealthSourceFile { source: string; entries: HealthEntry[] }
export function parseHealthSource(input: string, sourceChoice: string): HealthSourceFile {
  const file: unknown = JSON.parse(input)
  if (!record(file) || file.kind !== 'yewuchen-health-source' || file.version !== 1 || !text(file.source) ||
    !['system-health', 'watch-export', 'other'].includes(sourceChoice) || !Array.isArray(file.records) || file.records.length > 20000) {
    throw new Error('兼容文件需为 yewuchen-health-source v1，包含 source 与 records。')
  }
  if (Object.keys(file).some((key) => !['kind', 'version', 'source', 'records'].includes(key))) throw new Error('健康来源文件包含未知顶层字段。')
  const source = file.source
  const entries = file.records.map((row): HealthEntry => {
    if (!record(row) || !text(row.sourceId) || !['sleep', 'workout'].includes(String(row.kind))) throw new Error('健康来源记录缺少稳定 sourceId，或不是睡眠/运动。')
    const entry = { ...row, id: `${source}:${row.sourceId}`, source, sourceId: row.sourceId } as unknown as HealthEntry
    if (!isValidHealthEntry(entry) || !validDay(entry.day)) throw new Error(`健康来源记录 ${row.sourceId} 的日期、时间或分钟数无效。`)
    return cleanHealthEntry(entry)
  })
  if (new Set(entries.map((row) => row.sourceId)).size !== entries.length) throw new Error('来源文件的 sourceId 重复。')
  return { source, entries }
}
