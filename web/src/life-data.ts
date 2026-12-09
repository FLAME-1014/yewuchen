export interface DayPlan { id: string; day: string; title: string; done: boolean }
export interface LifeSeries {
  id: string; title: string; kind: 'plan' | 'habit'; startDay: string; endDay: string; weekdays: number[]
}
export interface Occurrence { seriesId: string; day: string; status: 'done' | 'skipped' }
export interface DayState { day: string; mood: number | null; energy: number | null; note: string }
export interface ReminderRule {
  id: string; kind: 'water' | 'workout' | 'sleep'; time: string; weekdays: number[]; enabled: boolean; revision: string
}
export interface ReminderResponse { key: string; ruleId: string; day: string; status: 'snoozed' | 'dismissed' | 'opened'; dueAt: number }
export interface CookingSession {
  id: string; day: string; recipeIds: string[]; step: number; phase: 'cooking' | 'complete' | 'recorded'; mealSlot: string
}
export interface LifeData {
  plans: DayPlan[]; series: LifeSeries[]; occurrences: Occurrence[]; states: DayState[]
  reminders: ReminderRule[]; reminderResponses: ReminderResponse[]; cooking: CookingSession | null
}
export interface AgendaItem {
  id: string; day: string; title: string; kind: 'plan' | 'habit'; seriesId?: string; status: 'pending' | 'done' | 'skipped'
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
export function text(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0 }
export function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T12:00:00`)
  return !Number.isNaN(date.getTime()) && dayKey(date) === value
}
export function dayKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function moveDay(day: string, count: number): string {
  const date = new Date(`${day}T12:00:00`)
  date.setDate(date.getDate() + count)
  return dayKey(date)
}
export function isoWeekday(day: string): number { return ((new Date(`${day}T12:00:00`).getDay() + 6) % 7) + 1 }
export function weekDays(day: string): string[] {
  const monday = moveDay(day, 1 - isoWeekday(day))
  return Array.from({ length: 7 }, (_, index) => moveDay(monday, index))
}
export function monthDays(day: string): string[] {
  const start = `${day.slice(0, 7)}-01`
  const next = new Date(`${start}T12:00:00`)
  next.setMonth(next.getMonth() + 1)
  const count = Math.round((new Date(`${dayKey(next)}T12:00:00`).getTime() - new Date(`${start}T12:00:00`).getTime()) / 86400000)
  return Array.from({ length: count }, (_, index) => moveDay(start, index))
}
export function moveMonth(day: string, count: number): string {
  const date = new Date(`${day.slice(0, 7)}-01T12:00:00`)
  date.setMonth(date.getMonth() + count)
  return dayKey(date)
}
export function uid(): string { return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}` }
export function validWeekdays(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 7 &&
    value.every((day) => Number.isInteger(day) && day >= 1 && day <= 7) && new Set(value).size === value.length
}
export function validPlan(value: unknown): value is DayPlan {
  return record(value) && text(value.id) && validDay(value.day) && text(value.title) && typeof value.done === 'boolean'
}
export function validSeries(value: unknown): value is LifeSeries {
  return record(value) && text(value.id) && text(value.title) && ['plan', 'habit'].includes(String(value.kind)) &&
    validDay(value.startDay) && (value.endDay === '' || (validDay(value.endDay) && value.endDay >= value.startDay)) && validWeekdays(value.weekdays)
}
export function seriesOccurs(series: LifeSeries, day: string): boolean {
  return validDay(day) && day >= series.startDay && (!series.endDay || day <= series.endDay) && series.weekdays.includes(isoWeekday(day))
}
export function validOccurrence(value: unknown): value is Occurrence {
  return record(value) && text(value.seriesId) && validDay(value.day) && ['done', 'skipped'].includes(String(value.status))
}
export function validState(value: unknown): value is DayState {
  if (!record(value) || !validDay(value.day) || typeof value.note !== 'string') return false
  const score = (item: unknown): boolean => item === null || (typeof item === 'number' && Number.isInteger(item) && item >= 1 && item <= 5)
  return score(value.mood) && score(value.energy) && (value.mood !== null || value.energy !== null || Boolean(value.note.trim()))
}
export function emptyLifeData(): LifeData {
  return { plans: [], series: [], occurrences: [], states: [], reminders: [], reminderResponses: [], cooking: null }
}
function unique<T>(items: T[], key: (item: T) => string): boolean { return new Set(items.map(key)).size === items.length }
export function validLifeCollections(value: unknown): boolean {
  if (!record(value) || !Array.isArray(value.plans) || !value.plans.every(validPlan) || !unique(value.plans, (p) => p.id) ||
    !Array.isArray(value.series) || !value.series.every(validSeries) || !unique(value.series, (s) => s.id) ||
    !Array.isArray(value.occurrences) || !value.occurrences.every(validOccurrence) ||
    !unique(value.occurrences, (o) => `${o.seriesId}:${o.day}`) || !Array.isArray(value.states) ||
    !value.states.every(validState) || !unique(value.states, (s) => s.day)) return false
  return value.occurrences.every((occurrence) => value.series instanceof Array && value.series.some((series: LifeSeries) =>
    series.id === occurrence.seriesId && seriesOccurs(series, occurrence.day)))
}
export function parseLifeData(value: unknown): LifeData | null {
  if (!validLifeCollections(value) || !record(value) || !Array.isArray(value.reminders) ||
    !value.reminders.every((rule) => record(rule) && text(rule.id) && ['water', 'workout', 'sleep'].includes(String(rule.kind)) &&
      typeof rule.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time) && validWeekdays(rule.weekdays) &&
      typeof rule.enabled === 'boolean' && text(rule.revision)) || !unique(value.reminders, (rule) => rule.id) ||
    !Array.isArray(value.reminderResponses) || !value.reminderResponses.every((response) => record(response) && text(response.key) &&
      text(response.ruleId) && validDay(response.day) && ['snoozed', 'dismissed', 'opened'].includes(String(response.status)) &&
      typeof response.dueAt === 'number' && Number.isFinite(response.dueAt)) || !unique(value.reminderResponses, (response) => response.key)) return null
  if (value.cooking !== null) {
    const cooking = value.cooking
    if (!record(cooking) || !text(cooking.id) || !validDay(cooking.day) || !Array.isArray(cooking.recipeIds) ||
      !cooking.recipeIds.length || !cooking.recipeIds.every(text) || !unique(cooking.recipeIds, (id) => id) ||
      typeof cooking.step !== 'number' || !Number.isSafeInteger(cooking.step) || cooking.step < 0 ||
      !['cooking', 'complete', 'recorded'].includes(String(cooking.phase)) ||
      !['', 'breakfast', 'lunch', 'dinner'].includes(String(cooking.mealSlot))) return null
  }
  const checked = value as unknown as LifeData
  const cooking = checked.cooking
  return {
    plans: checked.plans.map((p) => ({ id: p.id, day: p.day, title: p.title, done: p.done })),
    series: checked.series.map((s) => ({ id: s.id, title: s.title, kind: s.kind, startDay: s.startDay, endDay: s.endDay, weekdays: [...s.weekdays] })),
    occurrences: checked.occurrences.map((o) => ({ seriesId: o.seriesId, day: o.day, status: o.status })),
    states: checked.states.map((s) => ({ day: s.day, mood: s.mood, energy: s.energy, note: s.note })),
    reminders: checked.reminders.map((r) => ({ id: r.id, kind: r.kind, time: r.time, weekdays: [...r.weekdays], enabled: r.enabled, revision: r.revision })),
    reminderResponses: checked.reminderResponses.map((r) => ({ key: r.key, ruleId: r.ruleId, day: r.day, status: r.status, dueAt: r.dueAt })),
    cooking: cooking ? { id: cooking.id, day: cooking.day, recipeIds: [...cooking.recipeIds], step: cooking.step, phase: cooking.phase, mealSlot: cooking.mealSlot } : null,
  }
}
export function agendaFor(life: LifeData, day: string): AgendaItem[] {
  return [
    ...life.plans.filter((plan) => plan.day === day).map((plan): AgendaItem => ({
      ...plan, kind: 'plan', status: plan.done ? 'done' : 'pending',
    })),
    ...life.series.filter((series) => seriesOccurs(series, day)).map((series): AgendaItem => ({
      id: `${series.id}:${day}`, seriesId: series.id, day, title: series.title, kind: series.kind,
      status: life.occurrences.find((occurrence) => occurrence.seriesId === series.id && occurrence.day === day)?.status ?? 'pending',
    })),
  ]
}
export function setOccurrence(life: LifeData, seriesId: string, day: string, status: Occurrence['status'] | 'pending'): LifeData {
  const series = life.series.find((item) => item.id === seriesId)
  if (!series || !seriesOccurs(series, day)) throw new Error('这个日期不在系列安排内。')
  const occurrences = life.occurrences.filter((item) => item.seriesId !== seriesId || item.day !== day)
  return { ...life, occurrences: status === 'pending' ? occurrences : [...occurrences, { seriesId, day, status }] }
}
export function cookingStepCount(life: LifeData, recipes: Array<{ id: string; steps: string[] }>): number {
  const session = life.cooking
  if (!session) return 0
  return session.recipeIds.reduce((total, id) => total + (recipes.find((recipe) => recipe.id === id)?.steps.length ?? 0), 0)
}
export function cookingStepAt(
  life: LifeData,
  recipes: Array<{ id: string; name: string; steps: string[] }>,
  step: number,
): { recipe: { id: string; name: string; steps: string[] }; localStep: number; text: string } | null {
  const session = life.cooking
  if (!session || step < 0 || !Number.isInteger(step)) return null
  let offset = step
  for (const id of session.recipeIds) {
    const recipe = recipes.find((item) => item.id === id)
    if (!recipe) continue
    if (offset < recipe.steps.length) return { recipe, localStep: offset, text: recipe.steps[offset] }
    offset -= recipe.steps.length
  }
  return null
}
