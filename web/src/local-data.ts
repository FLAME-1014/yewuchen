import type { ShoppingState } from './shopping-state'
import { emptyShoppingState, parseShoppingStateSnapshot } from './shopping-state'
import { emptyLifeData, parseLifeData, text } from './life-data'
import type { LifeData } from './life-data'

export interface DailyGoals {
  waterMl: number
  sleepMinutes: number
  workoutMinutes: number
}

export interface HealthEntry {
  id: string
  kind: 'water' | 'sleep' | 'workout'
  day: string
  amount: number
  start: string
  end: string
  label: string
  source?: string
  sourceId?: string
  zoneId?: string
}

export type HealthEntryDraft = Omit<HealthEntry, 'id'> & { id?: string }
export type SaveHealthEntryResult = { saved: HealthEntry[] } | { requiresConfirmation: true }

export type CookedMealSlot = 'breakfast' | 'lunch' | 'dinner'

export interface CookedMeal {
  id: string
  day: string
  mealSlot: CookedMealSlot
  recipeId: string
  recipeName: string
  completedAt: string
  selfCooked?: boolean
  manualMealName?: string
  photoId?: string
  photoMime?: string
  photoUnavailable?: boolean
  sessionId?: string
  recipeIds?: string[]
  actualMinutes?: number
  rating?: number
}

export type CookedMealDraft = Omit<CookedMeal, 'id' | 'completedAt'>

export interface LocalAppData {
  version: 4
  welcomeSeen: boolean
  theme: 'light' | 'dark' | 'system'
  goals: DailyGoals
  entries: HealthEntry[]
  favoriteRecipeIds: string[]
  cookedMeals: CookedMeal[]
  life: LifeData
}

export interface LocalBackup {
  kind: 'yirenshi-web-local-backup'
  version: 4 | 5
  exportedAt: string
  sourceVersion?: number
  data: LocalAppData
  shopping: ShoppingState
  mediaManifest?: MealMediaManifestEntry[]
}

export interface MealMediaManifestEntry {
  photoId: string
  mime: string
  byteLength: number
  sha256: string
  recordIds: string[]
  available: boolean
  bytesBase64?: string
}

const localDataKey = '{{SECRET_a1sgmrcd}}'
const defaultGoals: DailyGoals = { waterMl: 2000, sleepMinutes: 480, workoutMinutes: 30 }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

function isValidDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T12:00:00`)
  const [year, month, day] = value.split('-').map(Number)
  return !Number.isNaN(date.getTime()) && date.getFullYear() === year && date.getMonth() + 1 === month && date.getDate() === day
}

function sleepDuration(day: string, start: string, end: string): number {
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/
  if (!isValidDay(day) || !clock.test(start) || !clock.test(end) || start === end) return 0
  const startDay = new Date(`${day}T12:00:00`)
  if (start > end) startDay.setDate(startDay.getDate() - 1)
  const startDayKey = `${startDay.getFullYear()}-${String(startDay.getMonth() + 1).padStart(2, '0')}-${String(startDay.getDate()).padStart(2, '0')}`
  const from = `${startDayKey}T${start}:00`
  const to = `${day}T${end}:00`
  return (new Date(to).getTime() - new Date(from).getTime()) / 60000
}

export function isValidHealthEntry(value: unknown): value is HealthEntry {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim() ||
    !['water', 'sleep', 'workout'].includes(String(value.kind)) || !isValidDay(value.day) ||
    typeof value.amount !== 'number' || !Number.isSafeInteger(value.amount) || value.amount <= 0 ||
    typeof value.start !== 'string' || typeof value.end !== 'string' || typeof value.label !== 'string') return false

  if ((value.source !== undefined || value.sourceId !== undefined) && (!text(value.source) || !text(value.sourceId))) return false
  if (value.zoneId !== undefined && !text(value.zoneId)) return false
  if (value.kind === 'water') return value.amount <= 2000 && !value.start && !value.end && !value.label
  if (value.kind === 'workout') return value.amount <= 300 && value.label.trim().length > 0 && !value.start && !value.end
  return !value.label && value.amount >= 30 && value.amount <= 840 &&
    (value.zoneId ? /^([01]\d|2[0-3]):[0-5]\d$/.test(value.start) && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.end)
      : sleepDuration(value.day, value.start, value.end) === value.amount)
}

function isValidEntryList(value: unknown): value is HealthEntry[] {
  if (!Array.isArray(value) || !value.every(isValidHealthEntry)) return false
  const ids = value.map((entry) => entry.id)
  if (new Set(ids).size !== ids.length) return false
  const sleeps = value.filter((entry) => entry.kind === 'sleep').map((entry) => entry.day)
  return new Set(sleeps).size === sleeps.length
}

function isValidCookedMeal(value: unknown): value is CookedMeal {
  if (!isRecord(value) || !text(value.id)) return false
  const slotOnly = value.selfCooked === false && value.recipeName === '' &&
    value.manualMealName === undefined && value.recipeId === `manual-meal:${value.id}`
  return isValidDay(value.day) && ['breakfast', 'lunch', 'dinner'].includes(String(value.mealSlot)) &&
    typeof value.recipeId === 'string' && value.recipeId.trim().length > 0 &&
    (slotOnly || text(value.recipeName)) &&
    typeof value.completedAt === 'string' && Number.isFinite(Date.parse(value.completedAt)) &&
    (value.selfCooked === undefined || typeof value.selfCooked === 'boolean') &&
    (value.manualMealName === undefined || text(value.manualMealName)) &&
    (value.selfCooked !== false || slotOnly || text(value.manualMealName)) &&
    ((value.photoId === undefined) === (value.photoMime === undefined)) &&
    (value.photoId === undefined || (typeof value.photoId === 'string' && /^[a-zA-Z0-9_-]{8,100}$/.test(value.photoId))) &&
    (value.photoMime === undefined || ['image/jpeg', 'image/png', 'image/webp'].includes(String(value.photoMime))) &&
    (value.photoUnavailable === undefined || typeof value.photoUnavailable === 'boolean') &&
    (value.photoUnavailable !== true || typeof value.photoId === 'string') &&
    (value.sessionId === undefined || (typeof value.sessionId === 'string' && value.sessionId.trim().length > 0)) &&
    (value.recipeIds === undefined || (Array.isArray(value.recipeIds) && value.recipeIds.length > 0 &&
      value.recipeIds.every((id) => typeof id === 'string' && id.trim().length > 0) && new Set(value.recipeIds).size === value.recipeIds.length &&
      value.recipeIds.includes(value.recipeId))) &&
    (value.actualMinutes === undefined || (typeof value.actualMinutes === 'number' && Number.isSafeInteger(value.actualMinutes) && value.actualMinutes > 0)) &&
    (value.rating === undefined || (typeof value.rating === 'number' && Number.isInteger(value.rating) && value.rating >= 1 && value.rating <= 5))
}

function isValidCookedMealList(value: unknown): value is CookedMeal[] {
  if (!Array.isArray(value) || !value.every(isValidCookedMeal)) return false
  const ids = value.map((meal) => meal.id)
  if (new Set(ids).size !== ids.length) return false
  const mealKeys = value.map((meal) => `${meal.day}:${meal.mealSlot}`)
  return new Set(mealKeys).size === mealKeys.length
}

function isValidFavoriteRecipeIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 1000 && value.every((id) => typeof id === 'string' && id.trim().length > 0)
}

export function parseLocalData(value: unknown): LocalAppData | null {
  if (!isRecord(value) || ![1, 2, 3, 4, 5].includes(Number(value.version)) || typeof value.welcomeSeen !== 'boolean' ||
    !['light', 'dark', 'system'].includes(String(value.theme)) || !isRecord(value.goals) ||
    !inRange(value.goals.waterMl, 500, 5000) || value.goals.waterMl % 250 !== 0 ||
    !inRange(value.goals.sleepMinutes, 240, 720) || value.goals.sleepMinutes % 30 !== 0 ||
    !inRange(value.goals.workoutMinutes, 10, 120) || value.goals.workoutMinutes % 5 !== 0) return null

  const entries = value.version === 1 ? [] : value.entries
  if (!isValidEntryList(entries)) return null
  const favoriteRecipeIds = Number(value.version) >= 3 ? value.favoriteRecipeIds : []
  const cookedMeals = Number(value.version) >= 3 ? value.cookedMeals : []
  const life = value.version === 4 ? parseLifeData(value.life) : emptyLifeData()
  if (!life) return null
  if (!isValidFavoriteRecipeIds(favoriteRecipeIds) || !isValidCookedMealList(cookedMeals)) return null
  return {
    version: 4,
    welcomeSeen: value.welcomeSeen,
    theme: value.theme as LocalAppData['theme'],
    goals: {
      waterMl: value.goals.waterMl,
      sleepMinutes: value.goals.sleepMinutes,
      workoutMinutes: value.goals.workoutMinutes,
    },
    entries: entries.map(cleanHealthEntry),
    favoriteRecipeIds: [...new Set(favoriteRecipeIds)],
    cookedMeals: cookedMeals.map((meal) => ({
      id: meal.id, day: meal.day, mealSlot: meal.mealSlot, recipeId: meal.recipeId, recipeName: meal.recipeName,
      completedAt: meal.completedAt,
      ...(typeof meal.selfCooked === 'boolean' ? { selfCooked: meal.selfCooked } : {}),
      ...(text(meal.manualMealName) ? { manualMealName: meal.manualMealName } : {}),
      ...(text(meal.photoId) && text(meal.photoMime) ? { photoId: meal.photoId, photoMime: meal.photoMime } : {}),
      ...(meal.photoUnavailable === true ? { photoUnavailable: true } : {}),
      ...(text(meal.sessionId) ? { sessionId: meal.sessionId } : {}),
      ...(Array.isArray(meal.recipeIds) && meal.recipeIds.every(text) ? { recipeIds: [...meal.recipeIds] } : {}),
      ...(meal.actualMinutes !== undefined ? { actualMinutes: meal.actualMinutes } : {}),
      ...(meal.rating !== undefined ? { rating: meal.rating } : {}),
    })),
    life,
  }
}

export function defaultLocalData(): LocalAppData {
  return {
    version: 4,
    welcomeSeen: false,
    theme: 'system',
    goals: { ...defaultGoals },
    entries: [],
    favoriteRecipeIds: [],
    cookedMeals: [],
    life: emptyLifeData(),
  }
}

// Cleanup must distinguish an empty saved library from one we could not read.
export function readStoredLocalData({ allowMissing = false } = {}): LocalAppData | null {
  try {
    const stored = localStorage.getItem(localDataKey)
    if (stored === null) return allowMissing ? defaultLocalData() : null
    return parseLocalData(JSON.parse(stored))
  } catch {
    return null
  }
}

export function loadLocalData(): LocalAppData {
  return readStoredLocalData() ?? defaultLocalData()
}

export function saveLocalData(data: LocalAppData): void {
  const checked = parseLocalData(data)
  if (!checked) throw new Error('本地资料格式无效，未保存。')
  try {
    localStorage.setItem(localDataKey, JSON.stringify(checked))
  } catch {
    throw new Error('浏览器无法保存本地资料，请检查站点存储权限。')
  }
}

export function resetGoals(data: LocalAppData): LocalAppData {
  return { ...data, goals: { ...defaultGoals } }
}

export function saveHealthEntry(
  entries: HealthEntry[],
  draft: HealthEntryDraft,
  confirmSleepOverwrite = false,
): SaveHealthEntryResult {
  const id = draft.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const entry = { ...draft, id }
  if (!isValidHealthEntry(entry)) throw new Error('记录内容无效，请检查日期和数值。')

  if (entry.kind === 'sleep') {
    const existing = entries.find((current) => current.kind === 'sleep' && current.day === entry.day && current.id !== entry.id)
    if (existing && !confirmSleepOverwrite && Math.abs(existing.amount - entry.amount) > 30) {
      return { requiresConfirmation: true }
    }
    if (existing) {
      return { saved: [...entries.filter((current) => current.id !== existing.id && current.id !== entry.id), { ...entry, id: existing.id }] }
    }
  }
  return { saved: [...entries.filter((current) => current.id !== id), entry] }
}

export function deleteHealthEntry(entries: HealthEntry[], id: string): HealthEntry[] {
  return entries.filter((entry) => entry.id !== id)
}

export function cleanHealthEntry(entry: HealthEntry): HealthEntry {
  return { id: entry.id, kind: entry.kind, day: entry.day, amount: entry.amount, start: entry.start, end: entry.end, label: entry.label,
    ...(entry.source && entry.sourceId ? { source: entry.source, sourceId: entry.sourceId } : {}),
    ...(entry.zoneId ? { zoneId: entry.zoneId } : {}) }
}

export function saveCookedMeal(meals: CookedMeal[], draft: CookedMealDraft, completedAt = new Date().toISOString()): CookedMeal[] {
  const previous = meals.find((meal) => draft.sessionId ? meal.sessionId === draft.sessionId :
    meal.day === draft.day && meal.mealSlot === draft.mealSlot && meal.recipeId === draft.recipeId)
  if (previous) return meals
  if (meals.some((meal) => meal.day === draft.day && meal.mealSlot === draft.mealSlot)) {
    throw new Error('这个餐次已有记录，请选择其他餐次或先到历史记录核对。')
  }
  const meal: CookedMeal = {
    ...draft,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    completedAt,
    selfCooked: draft.selfCooked ?? true,
  }
  if (!isValidCookedMeal(meal)) throw new Error('餐食记录内容无效，未保存。')
  return [...meals, meal]
}

export interface QuickMealDraft {
  day: string
  mealSlot: CookedMealSlot
  manualMealName?: string
  id?: string
  photoId?: string
  photoMime?: string
  removePhoto?: boolean
}

export interface QuickMealStateDraft {
  mood?: number
  energy?: number
  note?: string
}

export function isSelfCookedMeal(meal: CookedMeal): boolean {
  return meal.selfCooked !== false
}

export function isQuickMeal(meal: CookedMeal): boolean {
  return meal.selfCooked === false
}

export function clearMealPhotoUnavailable(meal: CookedMeal): CookedMeal {
  const { photoUnavailable: _unavailable, ...available } = meal
  return available
}

export function selfCookedMealCount(meals: CookedMeal[], days?: string[]): number {
  return meals.filter((meal) => isSelfCookedMeal(meal) && (!days || days.includes(meal.day))).length
}

export function quickMealDaySnapshot(data: LocalAppData, day: string): string {
  return JSON.stringify({
    meals: data.cookedMeals.filter((meal) => meal.day === day),
    state: data.life.states.find((state) => state.day === day) ?? null,
  })
}

export function saveQuickMeal(meals: CookedMeal[], draft: QuickMealDraft, completedAt = new Date().toISOString()): CookedMeal[] {
  const manualMealName = draft.manualMealName?.trim() ?? ''
  if (!isValidDay(draft.day) || !['breakfast', 'lunch', 'dinner'].includes(draft.mealSlot)) {
    throw new Error('请选择有效的日期和餐次。')
  }
  const existing = meals.find((meal) => meal.day === draft.day && meal.mealSlot === draft.mealSlot)
  if (existing && !isQuickMeal(existing)) {
    throw new Error('这个餐次已有自炊或历史记录，补记没有覆盖。请先查看当天记录。')
  }
  if (draft.id && existing?.id !== draft.id) {
    throw new Error('这条补记已变化或不存在，请重新读取当天记录后再保存。')
  }
  if (existing && !manualMealName) throw new Error('请填写菜名再保存，原记录未改动。')
  const id = existing?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const preservedPhoto = !draft.removePhoto && !draft.photoId && existing?.photoId && existing.photoMime
    ? { photoId: existing.photoId, photoMime: existing.photoMime, ...(existing.photoUnavailable ? { photoUnavailable: true } : {}) }
    : {}
  const baseExisting: Partial<CookedMeal> = existing ? { ...existing } : {}
  if (draft.removePhoto) {
    delete baseExisting.photoId
    delete baseExisting.photoMime
    delete baseExisting.photoUnavailable
  } else if (draft.photoId) delete baseExisting.photoUnavailable
  const meal: CookedMeal = {
    ...baseExisting,
    id,
    day: draft.day,
    mealSlot: draft.mealSlot,
    recipeId: existing?.recipeId ?? `manual-meal:${id}`,
    recipeName: manualMealName,
    ...(manualMealName ? { manualMealName } : {}),
    selfCooked: false,
    completedAt: existing?.completedAt ?? completedAt,
    ...(draft.photoId && draft.photoMime ? { photoId: draft.photoId, photoMime: draft.photoMime } : preservedPhoto),
  }
  if (!isValidCookedMeal(meal)) throw new Error('餐食补记内容无效，未保存。')
  return existing ? meals.map((item) => item.id === existing.id ? meal : item) : [...meals, meal]
}

export function saveQuickMealWithState(
  data: LocalAppData,
  draft: QuickMealDraft,
  stateDraft: QuickMealStateDraft = {},
  completedAt = new Date().toISOString(),
): LocalAppData {
  const cookedMeals = saveQuickMeal(data.cookedMeals, draft, completedAt)
  const current = data.life.states.find((state) => state.day === draft.day)
  const noteProvided = stateDraft.note !== undefined && Boolean(stateDraft.note.trim())
  const hasStateInput = stateDraft.mood !== undefined || stateDraft.energy !== undefined || noteProvided
  if (!hasStateInput) return { ...data, cookedMeals }

  const merged = {
    day: draft.day,
    mood: stateDraft.mood ?? current?.mood ?? null,
    energy: stateDraft.energy ?? current?.energy ?? null,
    note: noteProvided ? stateDraft.note! : current?.note ?? '',
  }
  const states = current
    ? data.life.states.map((state) => state.day === draft.day ? merged : state)
    : [...data.life.states, merged]
  const life = parseLifeData({ ...data.life, states })
  if (!life) throw new Error('当天状态内容无效，餐食和状态都未保存。')
  return { ...data, cookedMeals, life }
}

export function deleteQuickMeal(data: LocalAppData, id: string): { data: LocalAppData; meal: CookedMeal } {
  const meal = data.cookedMeals.find((item) => item.id === id)
  if (!meal || !isQuickMeal(meal)) throw new Error('只可删除已经补记的餐次，请刷新后重试。')
  return { data: { ...data, cookedMeals: data.cookedMeals.filter((item) => item.id !== id) }, meal }
}

export function undoQuickMealDeletion(data: LocalAppData, meal: CookedMeal, expectedSnapshot: string): LocalAppData {
  if (JSON.stringify(data) !== expectedSnapshot) {
    throw new Error('本机资料在删除后已变化，撤销没有覆盖新内容。')
  }
  if (data.cookedMeals.some((item) => item.day === meal.day && item.mealSlot === meal.mealSlot)) {
    throw new Error('这个餐次已有新记录，撤销没有覆盖它。')
  }
  return { ...data, cookedMeals: [...data.cookedMeals, meal] }
}

export function createLocalBackup(data: LocalAppData, shopping: ShoppingState = emptyShoppingState()): LocalBackup {
  const checked = parseLocalData(data)
  if (!checked) throw new Error('本地资料格式无效，未能导出备份。')
  const checkedShopping = parseShoppingStateSnapshot(shopping)
  if (!checkedShopping) throw new Error('采购工作状态格式无效，未能导出备份。')
  return {
    kind: 'yirenshi-web-local-backup',
    version: 4,
    exportedAt: new Date().toISOString(),
    data: checked,
    shopping: privateShoppingBackup(checkedShopping),
  }
}

function privateShoppingBackup(shopping: ShoppingState): ShoppingState {
  if (!shopping.privateSelections.length) return shopping
  return { ...shopping, items: [], boughtKeys: [], dirty: true }
}

function parseMealManifest(items: unknown[], meals: CookedMeal[]): MealMediaManifestEntry[] {
  // Count by photoId before validating fields: a malformed duplicate is still a conflict.
  const rows = new Map<string, Record<string, unknown> | null>()
  for (const item of items) {
    if (!isRecord(item) || typeof item.photoId !== 'string') continue
    rows.set(item.photoId, rows.has(item.photoId) ? null : item)
  }
  const references = new Map<string, { mime: string; recordIds: string[] }>()
  for (const { id, photoId, photoMime } of meals) {
    if (!photoId || !photoMime || !rows.has(photoId)) continue
    const ref = references.get(photoId) ?? { mime: photoMime, recordIds: [] }
    ref.recordIds.push(id)
    references.set(photoId, ref)
  }
  return [...references].map(([photoId, { mime, recordIds }]) => {
    const row = rows.get(photoId)
    const supplied = Array.isArray(row?.recordIds) ? row.recordIds : []
    const ids = new Set(supplied)
    if (!row || typeof row.mime !== 'string' || typeof row.sha256 !== 'string' ||
      typeof row.byteLength !== 'number' || !Number.isSafeInteger(row.byteLength) || row.byteLength < 0 ||
      supplied.length !== recordIds.length || !recordIds.every(id => ids.has(id))) {
      return { photoId, mime, recordIds, byteLength: 0, sha256: '', available: false }
    }
    return { photoId, mime: row.mime, byteLength: row.byteLength, sha256: row.sha256, recordIds,
      available: row.available === true, ...(typeof row.bytesBase64 === 'string' ? { bytesBase64: row.bytesBase64 } : {}) }
  })
}

export function parseLocalBackup(text: string): LocalBackup {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('所选文件不是完整的 JSON 备份。')
  }
  if (!isRecord(value) || value.kind !== 'yirenshi-web-local-backup' || ![1, 2, 3, 4, 5].includes(Number(value.version)) ||
    typeof value.exportedAt !== 'string' || !Number.isFinite(Date.parse(value.exportedAt))) {
    throw new Error('所选文件不是一人食 Web 本地备份。')
  }
  const data = parseLocalData(value.data)
  if (!data) throw new Error('备份里的本地资料格式无效。')
  const shopping = Number(value.version) >= 3 ? parseShoppingStateSnapshot(value.shopping) : emptyShoppingState()
  if (!shopping) throw new Error('备份里的采购工作状态格式无效。')
  const mediaManifest = Number(value.version) === 5 && Array.isArray(value.mediaManifest)
    ? parseMealManifest(value.mediaManifest, data.cookedMeals)
    : undefined
  return { kind: 'yirenshi-web-local-backup', version: Number(value.version) === 5 ? 5 : 4, sourceVersion: Number(value.version), exportedAt: value.exportedAt, data, shopping: privateShoppingBackup(shopping), ...(mediaManifest ? { mediaManifest } : {}) }
}

function themeLabel(theme: LocalAppData['theme']): string {
  return theme === 'system' ? '跟随系统' : theme === 'dark' ? '深色' : '浅色'
}

function cookingLabel(data: LocalAppData): string {
  const cooking = data.life.cooking
  if (!cooking) return '无续做'
  const phase = cooking.phase === 'cooking' ? `进行中第 ${cooking.step + 1} 步` :
    cooking.phase === 'complete' ? '步骤完成待记餐' : '已记录'
  return `${phase} · ${cooking.recipeIds.length} 道菜`
}

function comparisonLine(
  label: string,
  sourceVersion: number,
  introducedIn: number,
  backupValue: string,
  currentValue: string | undefined,
  restoredValue: string,
): string {
  const includedBackupValue = sourceVersion < introducedIn ? `v${sourceVersion} 未包含` : backupValue
  const result = sourceVersion < introducedIn ? '清空（旧版未包含）' : restoredValue
  return `${label}：备份 ${includedBackupValue} → 本机当前 ${currentValue ?? '未读取'} → 恢复后 ${result}`
}

function countValue(value: number, unit: string): string {
  return `${value} ${unit}`
}

function shoppingListValue(shopping: ShoppingState): string {
  return `${shopping.items.length} 项`
}

function shoppingBoughtValue(shopping: ShoppingState): string {
  return `${shopping.boughtKeys.length} 项`
}

function shoppingRefreshValue(shopping: ShoppingState): string {
  return shopping.dirty ? '待重新生成' : '可直接使用'
}

export function localBackupSummary(
  backup: LocalBackup,
  currentData?: LocalAppData,
  currentShopping?: ShoppingState,
  fileName?: string,
): string {
  const version = backup.sourceVersion ?? backup.version
  const backupData = backup.data
  const backupShopping = backup.shopping
  const entries = (data: LocalAppData, kind: HealthEntry['kind']): number => data.entries.filter((entry) => entry.kind === kind).length
  const plans = (data: LocalAppData): string => {
    const completed = data.life.plans.filter((plan) => plan.done).length
    return `${data.life.plans.length} 项（已完成 ${completed}）`
  }
  const seriesCount = (data: LocalAppData, kind: 'plan' | 'habit'): number => data.life.series.filter((series) => series.kind === kind).length
  const occurrenceValue = (data: LocalAppData): string => {
    const completed = data.life.occurrences.filter((item) => item.status === 'done').length
    const skipped = data.life.occurrences.filter((item) => item.status === 'skipped').length
    return `完成 ${completed} 次 · 跳过 ${skipped} 次`
  }
  const responseValue = (data: LocalAppData): string => {
    const responses = data.life.reminderResponses
    return `${responses.length} 次（稍后 ${responses.filter((item) => item.status === 'snoozed').length}、忽略 ${responses.filter((item) => item.status === 'dismissed').length}、打开 ${responses.filter((item) => item.status === 'opened').length}）`
  }
  const currentDataValue = currentData
  const currentShoppingValue = currentShopping
  const dataCategory = (
    label: string,
    introducedIn: number,
    backupValue: string,
    currentValue: string | undefined,
  ): string => comparisonLine(label, version, introducedIn, backupValue, currentValue, backupValue)
  const shoppingCategory = (
    label: string,
    backupValue: string,
    currentValue: string | undefined,
    restoredValue = backupValue,
  ): string => comparisonLine(label, version, 3, backupValue, currentValue, restoredValue)
  const lifeCategory = (
    label: string,
    backupValue: string,
    currentValue: string | undefined,
  ): string => comparisonLine(label, version, 4, backupValue, currentValue, backupValue)
  const comparisonLines = [
    ...(fileName ? [`备份文件：${fileName}`] : []),
    `备份创建时间：${new Date(backup.exportedAt).toLocaleString('zh-CN')} · 格式 v${version}`,
    ...(version >= 5
      ? [`餐次照片：${backup.mediaManifest?.filter((item) => item.available && item.bytesBase64).length ?? 0}/${backup.mediaManifest?.length ?? 0} 项含字节，恢复时会逐项校验。${backup.data.cookedMeals.some((meal) => meal.photoId) ? '缺图或校验失败会保留餐次并标记附件不可用，可重试或重新导出含照片备份。' : ''}`]
      : ['餐次照片：此 JSON-only 备份不含照片字节；原有照片引用恢复后会标记附件不可用。']),
    ...(version >= 5 ? (backup.mediaManifest ?? []).map((item) => '附件 ' + item.photoId.slice(-12) + ' · ' + item.mime + ' · ' + item.byteLength + ' 字节 · ' + item.recordIds.length + ' 条餐次 · ' + (item.available && item.bytesBase64 ? '待校验' : '不可用')) : []),
    ...(version >= 5 ? backup.data.cookedMeals
      .filter((meal) => meal.photoId && !(backup.mediaManifest ?? []).some((item) => item.photoId === meal.photoId))
      .map((meal) => '附件 ' + meal.photoId?.slice(-12) + ' · 清单缺失 · 不可用') : []),
    '逐类对照：备份值 → 本机当前值 → 确认后的恢复结果',
    dataCategory('每日目标', 1,
      `${backupData.goals.waterMl} ml · 睡眠 ${backupData.goals.sleepMinutes} 分钟 · 运动 ${backupData.goals.workoutMinutes} 分钟`,
      currentDataValue ? `${currentDataValue.goals.waterMl} ml · 睡眠 ${currentDataValue.goals.sleepMinutes} 分钟 · 运动 ${currentDataValue.goals.workoutMinutes} 分钟` : undefined),
    ...(['water', 'sleep', 'workout'] as const).map((kind) => {
      const label = kind === 'water' ? '饮水记录' : kind === 'sleep' ? '睡眠记录' : '运动记录'
      return dataCategory(label, 2, countValue(entries(backupData, kind), '条'), currentDataValue ? countValue(entries(currentDataValue, kind), '条') : undefined)
    }),
    dataCategory('自炊餐次', 3, countValue(selfCookedMealCount(backupData.cookedMeals), '餐'), currentDataValue ? countValue(selfCookedMealCount(currentDataValue.cookedMeals), '餐') : undefined),
    dataCategory('菜谱收藏', 3, countValue(backupData.favoriteRecipeIds.length, '道'), currentDataValue ? countValue(currentDataValue.favoriteRecipeIds.length, '道') : undefined),
    lifeCategory('单次计划', plans(backupData), currentDataValue ? plans(currentDataValue) : undefined),
    lifeCategory('重复计划', countValue(seriesCount(backupData, 'plan'), '项'), currentDataValue ? countValue(seriesCount(currentDataValue, 'plan'), '项') : undefined),
    lifeCategory('自定义习惯', countValue(seriesCount(backupData, 'habit'), '项'), currentDataValue ? countValue(seriesCount(currentDataValue, 'habit'), '项') : undefined),
    lifeCategory('重复计划/习惯执行', occurrenceValue(backupData), currentDataValue ? occurrenceValue(currentDataValue) : undefined),
    lifeCategory('心情与精力短记', countValue(backupData.life.states.length, '天'), currentDataValue ? countValue(currentDataValue.life.states.length, '天') : undefined),
    lifeCategory('提醒规则', `${backupData.life.reminders.filter((rule) => rule.enabled).length} 条启用 · 共 ${backupData.life.reminders.length} 条`, currentDataValue ? `${currentDataValue.life.reminders.filter((rule) => rule.enabled).length} 条启用 · 共 ${currentDataValue.life.reminders.length} 条` : undefined),
    lifeCategory('提醒处理记录', responseValue(backupData), currentDataValue ? responseValue(currentDataValue) : undefined),
    lifeCategory('烹饪续做', cookingLabel(backupData), currentDataValue ? cookingLabel(currentDataValue) : undefined),
    dataCategory('主题偏好', 1, themeLabel(backupData.theme), currentDataValue ? themeLabel(currentDataValue.theme) : undefined),
    dataCategory('首次使用引导', 1, backupData.welcomeSeen ? '已完成' : '未完成', currentDataValue ? (currentDataValue.welcomeSeen ? '已完成' : '未完成') : undefined),
    shoppingCategory('公开菜谱选菜', countValue(backupShopping.publicSelections.length, '道'), currentShoppingValue ? countValue(currentShoppingValue.publicSelections.length, '道') : undefined),
    shoppingCategory('个人菜谱引用', countValue(backupShopping.privateSelections.length, '道'), currentShoppingValue ? countValue(currentShoppingValue.privateSelections.length, '道') : undefined),
    shoppingCategory('采购清单', shoppingListValue(backupShopping), currentShoppingValue ? shoppingListValue(currentShoppingValue) : undefined,
      backupShopping.privateSelections.length ? '清空（含个人菜谱，需重新生成）' : shoppingListValue(backupShopping)),
    shoppingCategory('已买标记', shoppingBoughtValue(backupShopping), currentShoppingValue ? shoppingBoughtValue(currentShoppingValue) : undefined,
      backupShopping.privateSelections.length ? '清空（需重新生成清单后再核对）' : shoppingBoughtValue(backupShopping)),
    shoppingCategory('采购生成状态', shoppingRefreshValue(backupShopping), currentShoppingValue ? shoppingRefreshValue(currentShoppingValue) : undefined),
    '浏览器通知权限：备份未包含 → 本机浏览器管理 → 恢复后系统权限保留，系统通知需重新启用。',
  ]
  const lines = [
    ...comparisonLines,
    backupShopping.privateSelections.length
      ? '个人菜谱采购仅保留菜谱 ID 与份数，不含私有配料或已买标记；恢复后请登录对应账号重新生成并核对。'
      : '公开菜谱采购清单与已买状态可随备份恢复。',
    '采购工作单会写入当前账号或游客空间；如需恢复账号采购单，请在该账号登录后执行恢复。',
  ]
  return lines.join('\n')
}
