import { GroceryItem } from './ShoppingList';

import { CatalogRecipe, IdentifiedRecord, MAX_SELECTION_SERVINGS, RecipeSelection, mealSlot, positiveInteger, validDraft } from '../data/Recipes';

export interface HabitEntry extends IdentifiedRecord {
  kind: string;
  day: string;
  amount: number;
  label: string;
  start: string;
  end: string;
}
export interface CookingCard { id: string; name: string; steps: string[]; }
export interface WeekPlan extends IdentifiedRecord { day: string; title: string; done: boolean; }
export interface CookedMeal {
  mealId?: string;
  day: string;
  slot?: string;
  recipeIds: string[];
  rating?: number;
  actualMinutes?: number;
}
export interface CookingLog extends CookedMeal, IdentifiedRecord { slot: string; }
export interface LocalJournalData {
  recipes: CatalogRecipe[];
  cooking: CookingLog[];
  waterGoalMl: number;
  sleepGoalMinutes?: number;
  workoutGoalMinutes?: number;
}
export interface MealPlan extends IdentifiedRecord {
  day: string;
  selected: string[];
  selections?: RecipeSelection[];
  items: GroceryItem[];
  bought: string[];
  cards: CookingCard[];
  step: number;
  phase: string;
}
export interface Journal {
  version: number;
  entries: HabitEntry[];
  meals: MealPlan[];
  favorites: string[];
  plans: WeekPlan[];
  // Legacy page callers may omit this section. File writes preserve it.
  local?: LocalJournalData;
}
function emptyLocal(): LocalJournalData { return { recipes: [], cooking: [], waterGoalMl: 0, sleepGoalMinutes: 480, workoutGoalMinutes: 30 }; }
export function newJournal(): Journal { return { version: 3, entries: [], meals: [], favorites: [], plans: [], local: emptyLocal() }; }
export function localData(journal: Journal): LocalJournalData {
  if (!journal.local) { journal.local = emptyLocal(); }
  return journal.local;
}
export function uniqueId(): string { return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
export function validDay(text: string): boolean {
  return typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text) && dayKey(new Date(text + 'T12:00:00')) === text;
}
export function shiftDay(day: string, delta: number): string {
  const d = new Date(day+'T12:00:00'); d.setDate(d.getDate()+delta); return dayKey(d);
}
export function sleepMinutes(day: string, start: string, end: string): number {
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!validDay(day) || !clock.test(start) || !clock.test(end) || start === end) { return 0; }
  const from = start > end ? shiftDay(day,-1) : day;
  return (new Date(`${day}T${end}:00`).getTime() - new Date(`${from}T${start}:00`).getTime()) / 60000;
}
function nonempty(text: string): boolean { return typeof text === 'string' && text.trim().length > 0; }
function strings(list: string[]): boolean { return Array.isArray(list) && list.every(nonempty); }
function distinct(list: string[]): boolean { return new Set<string>(list).size === list.length; }
export function validEntry(e: HabitEntry): boolean {
  if (!e || !nonempty(e.id) || !validDay(e.day) || !Number.isSafeInteger(e.amount) || e.amount <= 0 ||
    typeof e.start !== 'string' || typeof e.end !== 'string' || typeof e.label !== 'string') { return false; }
  if (e.kind === 'sleep') { return sleepMinutes(e.day,e.start,e.end) === e.amount; }
  return e.kind === 'water' || (e.kind === 'sport' && nonempty(e.label));
}
function validMeal(m: MealPlan): boolean {
  if (!m || !nonempty(m.id) || !validDay(m.day) || !strings(m.selected) || !distinct(m.selected) || !strings(m.bought) ||
    !distinct(m.bought) || !Array.isArray(m.items) || !Array.isArray(m.cards) || !Number.isInteger(m.step) || m.step < 0) { return false; }
  if (m.selections !== undefined && (!Array.isArray(m.selections) || !m.selections.every((s: RecipeSelection): boolean =>
    !!s && m.selected.includes(s.recipeId) && positiveInteger(s.servings) && s.servings <= MAX_SELECTION_SERVINGS))) { return false; }
  if (!m.items.every((i: GroceryItem): boolean => !!i && nonempty(i.name) && nonempty(i.unit) &&
    i.key === JSON.stringify([i.name,i.unit]) && Number.isFinite(i.quantity) && i.quantity > 0 && strings(i.sources) &&
    (i.manualQuantity === undefined || (Number.isFinite(i.manualQuantity) && i.manualQuantity > 0 && i.manualQuantity <= i.quantity)))) { return false; }
  const keys = m.items.map((i: GroceryItem): string => i.key);
  if (!distinct(keys) || !m.bought.every((k: string): boolean => keys.includes(k))) { return false; }
  if (!m.cards.every((c: CookingCard): boolean => !!c && nonempty(c.id) && nonempty(c.name) && strings(c.steps) && c.steps.length > 0)) { return false; }
  if (m.phase === 'pick' || m.phase === 'list') { return m.step === 0 && m.cards.length === 0; }
  const count = m.cards.reduce((n: number,c: CookingCard): number => n+c.steps.length,0);
  return (m.phase === 'cook' || m.phase === 'done') && count > m.step && m.cards.length === m.selected.length &&
    m.cards.every((c: CookingCard, i: number): boolean => c.id === m.selected[i]);
}
export function validCookingLog(log: CookingLog): boolean {
  return !!log && nonempty(log.id) && validDay(log.day) && mealSlot(log.slot) && strings(log.recipeIds) &&
    log.recipeIds.length > 0 && distinct(log.recipeIds) && (log.mealId === undefined || nonempty(log.mealId)) &&
    (log.rating === undefined || (positiveInteger(log.rating) && log.rating <= 5)) &&
    (log.actualMinutes === undefined || positiveInteger(log.actualMinutes));
}
function validLocal(data: LocalJournalData): boolean {
  if (!data || !Number.isSafeInteger(data.waterGoalMl) || data.waterGoalMl < 0 || !Array.isArray(data.recipes) ||
    (data.sleepGoalMinutes !== undefined && (!Number.isInteger(data.sleepGoalMinutes) || data.sleepGoalMinutes < 240 || data.sleepGoalMinutes > 720 || data.sleepGoalMinutes % 30 !== 0)) ||
    (data.workoutGoalMinutes !== undefined && (!Number.isInteger(data.workoutGoalMinutes) || data.workoutGoalMinutes < 10 || data.workoutGoalMinutes > 120 || data.workoutGoalMinutes % 5 !== 0)) ||
    !data.recipes.every((r: CatalogRecipe): boolean => validDraft(r) && nonempty(r.id) && r.id.startsWith('local:') && nonempty(r.source)) ||
    !distinct(data.recipes.map((r: CatalogRecipe): string => r.id)) || !Array.isArray(data.cooking) || !data.cooking.every(validCookingLog)) { return false; }
  const keys = data.cooking.map((log: CookingLog): string => log.mealId ? 'meal:' + log.mealId : log.day + ':' + log.slot);
  return distinct(keys) && distinct(data.cooking.map((log: CookingLog): string => log.id));
}
export function readJournal(text: string): Journal {
  const data = JSON.parse(text) as Journal;
  if (!data || ![1, 2, 3].includes(data.version) || !Array.isArray(data.entries) || !data.entries.every(validEntry) ||
    !distinct(data.entries.map((e: HabitEntry): string => e.id)) || !Array.isArray(data.meals) || !data.meals.every(validMeal) ||
    !distinct(data.meals.map((m: MealPlan): string => m.id)) || !strings(data.favorites) || !distinct(data.favorites)) {
    throw new Error('备份格式或记录无效');
  }
  if (data.version === 1) {
    data.plans = [];
  } else if (!Array.isArray(data.plans) || !data.plans.every((p: WeekPlan): boolean =>
    !!p && nonempty(p.id) && validDay(p.day) && nonempty(p.title) && typeof p.done === 'boolean') ||
    !distinct(data.plans.map((p: WeekPlan): string => p.id))) {
    throw new Error('备份中的周计划无效');
  }
  if (data.version < 3) { data.local = emptyLocal(); }
  else if (!data.local || !validLocal(data.local)) { throw new Error('备份中的菜谱、做菜打卡或每日目标无效'); }
  else {
    data.local.sleepGoalMinutes = data.local.sleepGoalMinutes ?? 480;
    data.local.workoutGoalMinutes = data.local.workoutGoalMinutes ?? 30;
  }
  data.version = 3;
  return data;
}
export function backupSummary(data: Journal): string {
  const dates = data.entries.map((e: HabitEntry): string => e.day).concat(data.meals.map((m: MealPlan): string => m.day),
    data.plans.map((p: WeekPlan): string => p.day), (data.local?.cooking ?? []).map((log: CookingLog): string => log.day)).sort();
  const range = dates.length ? `${dates[0]} 至 ${dates[dates.length-1]}` : '无日期记录';
  return `${range}\n生活记录 ${data.entries.length} 条 · 餐食 ${data.meals.length} 份 · 收藏 ${data.favorites.length} 道 · 周计划 ${data.plans.length} 项\n自建菜谱 ${data.local?.recipes.length ?? 0} 道 · 做菜打卡 ${data.local?.cooking.length ?? 0} 条\n目标：饮水 ${(data.local?.waterGoalMl || 2000) / 1000} L · 睡眠 ${(data.local?.sleepGoalMinutes ?? 480) / 60} 小时 · 运动 ${data.local?.workoutGoalMinutes ?? 30} 分钟`;
}
export function newMeal(day: string): MealPlan {
  return { id: uniqueId(), day: day, selected: [], items: [], bought: [], cards: [], step: 0, phase: 'pick' };
}
