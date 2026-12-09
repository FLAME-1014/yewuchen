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
  sessionId?: string
  recipeIds?: string[]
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
  version: 4
  exportedAt: string
  data: LocalAppData
  shopping: ShoppingState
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
  return isRecord(value) && typeof value.id === 'string' && value.id.trim().length > 0 &&
    isValidDay(value.day) && ['breakfast', 'lunch', 'dinner'].includes(String(value.mealSlot)) &&
    typeof value.recipeId === 'string' && value.recipeId.trim().length > 0 &&
    typeof value.recipeName === 'string' && value.recipeName.trim().length > 0 &&
    typeof value.completedAt === 'string' && Number.isFinite(Date.parse(value.completedAt)) &&
    (value.sessionId === undefined || (typeof value.sessionId === 'string' && value.sessionId.trim().length > 0)) &&
    (value.recipeIds === undefined || (Array.isArray(value.recipeIds) && value.recipeIds.length > 0 &&
      value.recipeIds.every((id) => typeof id === 'string' && id.trim().length > 0) && new Set(value.recipeIds).size === value.recipeIds.length &&
      value.recipeIds.includes(value.recipeId)))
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
  if (!isRecord(value) || ![1, 2, 3, 4].includes(Number(value.version)) || typeof value.welcomeSeen !== 'boolean' ||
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
      ...(text(meal.sessionId) ? { sessionId: meal.sessionId } : {}),
      ...(Array.isArray(meal.recipeIds) && meal.recipeIds.every(text) ? { recipeIds: [...meal.recipeIds] } : {}),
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

export function loadLocalData(): LocalAppData {
  try {
    const stored = localStorage.getItem(localDataKey)
    if (!stored) return defaultLocalData()
    return parseLocalData(JSON.parse(stored)) ?? defaultLocalData()
  } catch {
    return defaultLocalData()
  }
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
  }
  if (!isValidCookedMeal(meal)) throw new Error('餐食记录内容无效，未保存。')
  return [...meals, meal]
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

export function parseLocalBackup(text: string): LocalBackup {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('所选文件不是完整的 JSON 备份。')
  }
  if (!isRecord(value) || value.kind !== 'yirenshi-web-local-backup' || ![1, 2, 3, 4].includes(Number(value.version)) ||
    typeof value.exportedAt !== 'string' || !Number.isFinite(Date.parse(value.exportedAt))) {
    throw new Error('所选文件不是一人食 Web 本地备份。')
  }
  const data = parseLocalData(value.data)
  if (!data) throw new Error('备份里的本地资料格式无效。')
  const shopping = Number(value.version) >= 3 ? parseShoppingStateSnapshot(value.shopping) : emptyShoppingState()
  if (!shopping) throw new Error('备份里的采购工作状态格式无效。')
  return { kind: 'yirenshi-web-local-backup', version: 4, exportedAt: value.exportedAt, data, shopping: privateShoppingBackup(shopping) }
}

export function localBackupSummary(backup: LocalBackup): string {
  const { waterMl, sleepMinutes, workoutMinutes } = backup.data.goals
  return [
    `导出时间：${new Date(backup.exportedAt).toLocaleString('zh-CN')}`,
    `每日目标：饮水 ${waterMl / 1000} L · 睡眠 ${sleepMinutes / 60} 小时 · 运动 ${workoutMinutes} 分钟`,
    `本机健康记录：饮水 ${backup.data.entries.filter((entry) => entry.kind === 'water').length} 条 · 睡眠 ${backup.data.entries.filter((entry) => entry.kind === 'sleep').length} 条 · 运动 ${backup.data.entries.filter((entry) => entry.kind === 'workout').length} 条`,
    `本机餐食：${backup.data.cookedMeals.length} 条 · 收藏菜谱：${backup.data.favoriteRecipeIds.length} 道 · 公开菜谱采购项：${backup.shopping.items.length} 项`,
    `采购选择：公开菜谱 ${backup.shopping.publicSelections.length} 道 · 个人菜谱引用 ${backup.shopping.privateSelections.length} 道`,
    backup.shopping.privateSelections.length
      ? '采购清单含个人菜谱：只备份菜谱 ID 与份数，不包含清单配料或已买勾选；恢复后请登录对应账号重新生成并核对。'
      : '采购清单与已买状态可在恢复后继续使用。',
    `生活资料：单次计划 ${backup.data.life.plans.length} 项 · 重复系列 ${backup.data.life.series.length} 项 · 完成/跳过 ${backup.data.life.occurrences.length} 项 · 状态短记 ${backup.data.life.states.length} 天 · 提醒 ${backup.data.life.reminders.length} 项 · 续做 ${backup.data.life.cooking ? '有' : '无'}`,
    `本地偏好：${backup.data.theme === 'system' ? '跟随系统' : backup.data.theme === 'dark' ? '深色' : '浅色'}主题`,
    '整体替换上述本机资料。采购工作单写入当前账号或游客空间；如需恢复账号采购单，请在该账号登录后执行恢复。个人菜谱引用仅保留 ID，需登录对应账号重新生成并核对；提醒需在本设备重新确认浏览器授权。',
  ].join('\n')
}
