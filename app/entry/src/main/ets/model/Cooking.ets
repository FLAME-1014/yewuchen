import { CatalogRecipe, mealSlot } from '../data/Recipes';
import { CookedMeal, CookingCard, CookingLog, Journal, MealPlan, localData, shiftDay, uniqueId, validCookingLog, validDay } from './Journal';

export interface CheckInInput {
  day: string;
  slot: string;
  recipeIds: string[];
  mealId?: string;
  rating?: number;
  actualMinutes?: number;
}

export interface ManualMealInput {
  day: string;
  slot: string;
  name: string;
  recordId?: string;
  snapshot?: string;
}

export interface QuickMealInput extends ManualMealInput {
  mood?: number;
  energy?: number;
  note?: string;
  photoId?: string;
  photoMime?: string;
  clearPhoto?: boolean;
}

function sameDishes(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id: string): boolean => b.includes(id));
}

// Legacy quick check-ins can be paired only when both the meal and record are unambiguous.
export function cookingLogForMeal(journal: Journal, mealId: string): CookingLog | undefined {
  const records = journal.local?.cooking ?? [];
  const linked = records.find((record: CookingLog): boolean => record.mealId === mealId);
  if (linked) { return linked; }
  const meal = journal.meals.find((row: MealPlan): boolean => row.id === mealId && row.phase === 'done');
  if (!meal) { return undefined; }
  const standalone = records.filter((record: CookingLog): boolean => record.mealId === undefined &&
    record.day === meal.day && sameDishes(record.recipeIds, meal.selected));
  const matches = journal.meals.filter((row: MealPlan): boolean => row.phase === 'done' && row.day === meal.day &&
    sameDishes(row.selected, meal.selected) && !records.some((record: CookingLog): boolean => record.mealId === row.id));
  return standalone.length === 1 && matches.length === 1 ? standalone[0] : undefined;
}

// Keep an interrupted cooking session visible after a cold start. A focused meal
// from an explicit route wins; otherwise an in-progress meal is more actionable
// than a later shopping draft.
export function resumeMeal(journal: Journal, focusedMealId: string = '', today: string = ''): MealPlan | undefined {
  if (focusedMealId) {
    const focused = journal.meals.find((meal: MealPlan): boolean => meal.id === focusedMealId);
    if (focused && (focused.phase === 'list' || focused.phase === 'cook' || focused.phase === 'done')) { return focused; }
  }
  const cooking = journal.meals.filter((meal: MealPlan): boolean => meal.phase === 'cook');
  if (cooking.length) { return cooking[cooking.length - 1]; }
  const shopping = journal.meals.filter((meal: MealPlan): boolean => meal.phase === 'list');
  if (shopping.length) { return shopping[shopping.length - 1]; }
  const completed = today ? journal.meals.filter((meal: MealPlan): boolean => meal.phase === 'done' && meal.day === today) : [];
  return completed.length ? completed[completed.length - 1] : undefined;
}

// The step is a flat index across all dishes in their saved order. Returning the
// current index at either edge keeps the UI action idempotent.
export function nextCookingStep(meal: MealPlan, delta: number): number {
  if (!meal || meal.phase !== 'cook' || !Number.isInteger(delta)) { throw new Error('烹饪餐食状态无效'); }
  const count = meal.cards.reduce((total: number, card: CookingCard): number => total + card.steps.length, 0);
  if (count <= 0 || meal.step < 0 || meal.step >= count) { throw new Error('烹饪步骤状态无效'); }
  const next = meal.step + delta;
  return next < 0 || next >= count ? meal.step : next;
}

export function canStartMealCooking(meal: MealPlan | undefined, today: string, allowHome: boolean = false): boolean {
  return !!meal && meal.phase === 'list' && validDay(today) && meal.day <= today && meal.items.length > 0 &&
    (allowHome || meal.items.every((item) => meal.bought.includes(item.key)));
}

export function nextOpenMealSlot(records: CookingLog[], day: string, preferred: string): string | undefined {
  const slots: string[] = ['breakfast', 'lunch', 'dinner'];
  const start = slots.indexOf(preferred);
  if (!validDay(day) || start < 0) { return undefined; }
  const ordered = slots.slice(start).concat(slots.slice(0, start));
  return ordered.find((slot: string): boolean => !records.some((record: CookingLog): boolean => record.day === day && record.slot === slot));
}

// A planned meal is keyed by its stable ID. A standalone check-in is keyed by date and meal slot.
// A second submission updates the same record. Pass all dishes of the meal in recipeIds.
export function checkIn(journal: Journal, catalog: CatalogRecipe[], input: CheckInInput): CookingLog {
  const records = localData(journal).cooking;
  let planned = input.mealId === undefined ? undefined : journal.meals.find((m: MealPlan): boolean => m.id === input.mealId);
  if (input.mealId !== undefined && (!planned || (planned.phase !== 'cook' && planned.phase !== 'done') ||
    planned.day !== input.day)) { throw new Error('请选择当天已开始或已完成的餐食'); }
  const ids = Array.from(new Set<string>(input.recipeIds));
  if (planned && !sameDishes(ids, planned.selected)) {
    throw new Error('打卡菜谱须与这餐的选菜一致');
  }
  if (!planned) {
    const matches = journal.meals.filter((m: MealPlan): boolean => m.phase === 'done' && m.day === input.day &&
      sameDishes(ids, m.selected) && !records.some((log: CookingLog): boolean => log.mealId === m.id && log.slot !== input.slot));
    if (matches.length > 1) { throw new Error('当天有多餐包含相同菜谱，请指定要打卡的餐食'); }
    planned = matches[0];
  }
  if (!ids.every((id: string): boolean => catalog.some((r: CatalogRecipe): boolean => r.id === id) ||
    (planned?.selected.includes(id) ?? false))) { throw new Error('找不到打卡菜谱'); }
  const mealId = planned?.id;
  let index = mealId === undefined ? -1 : records.findIndex((log: CookingLog): boolean => log.mealId === mealId);
  if (index < 0) {
    index = records.findIndex((log: CookingLog): boolean => log.mealId === undefined && log.day === input.day &&
      log.slot === input.slot && sameDishes(ids, log.recipeIds));
  }
  if (mealId === undefined && index < 0 && records.some((log: CookingLog): boolean => log.day === input.day && log.slot === input.slot)) {
    throw new Error('这个餐次已有另一条做菜记录，请检查菜谱或指定餐食');
  }
  const previous = records[index];
  const record: CookingLog = { id: index >= 0 ? records[index].id : uniqueId(), day: input.day, slot: input.slot,
    recipeIds: ids, mealId: mealId, selfCooked: true,
    actualMinutes: input.actualMinutes ?? previous?.actualMinutes, rating: input.rating ?? previous?.rating };
  if (!validCookingLog(record)) { throw new Error('请核对日期、餐次、菜谱、1 至 5 星评分和实际分钟数'); }
  if (index < 0) { records.push(record); } else { records[index] = record; }
  if (planned && planned.phase !== 'done') {
    planned.step = planned.cards.reduce((n: number, c: CookingCard): number => n + c.steps.length, 0) - 1;
    planned.phase = 'done';
  }
  return record;
}

export function saveManualMeal(journal: Journal, input: ManualMealInput): CookingLog {
  const name = input.name.trim();
  if (!validDay(input.day) || !mealSlot(input.slot) || name.length > 80) {
    throw new Error('餐食文字最多 80 个字，请选择有效日期和餐次');
  }
  const records = localData(journal).cooking;
  const index = input.recordId ? records.findIndex((record: CookingLog): boolean => record.id === input.recordId) : -1;
  const previous = index >= 0 ? records[index] : undefined;
  if (input.recordId && (!previous || previous.selfCooked !== false || previous.mealId !== undefined ||
    JSON.stringify(previous) !== input.snapshot)) {
    throw new Error('这条餐食记录已变化，请重新打开后修改');
  }
  if (records.some((record: CookingLog): boolean => record.id !== previous?.id && record.day === input.day && record.slot === input.slot)) {
    throw new Error('这个餐次已有记录，请先到历史里核对');
  }
  const record: CookingLog = { id: previous?.id ?? uniqueId(), day: input.day, slot: input.slot,
    recipeIds: previous?.recipeIds ?? ['manual:meal'], manualMealName: name || previous?.manualMealName, selfCooked: false,
    rating: previous?.rating, actualMinutes: previous?.actualMinutes, photoId: previous?.photoId,
    photoMime: previous?.photoMime, photoUnavailable: previous?.photoUnavailable };
  if (!validCookingLog(record)) { throw new Error('餐食记录格式无效'); }
  if (index >= 0) { records[index] = record; } else { records.push(record); }
  return record;
}

export function quickMealForSlot(journal: Journal, day: string, slot: string): CookingLog | undefined {
  return (journal.local?.cooking ?? []).find((record: CookingLog): boolean =>
    record.day === day && record.slot === slot && record.selfCooked === false);
}

export function mealSlotOccupied(journal: Journal, day: string, slot: string, exceptId: string = ''): boolean {
  return (journal.local?.cooking ?? []).some((record: CookingLog): boolean =>
    record.id !== exceptId && record.day === day && record.slot === slot) ||
    journal.meals.some((meal: MealPlan): boolean => meal.phase === 'done' && meal.day === day && meal.mealSlot === slot);
}

// The meal and today's one DailyState are changed together in the caller's single updateJournal transaction.
// Empty score/note input means skip: retain the existing value and do not create an empty state.
export function saveQuickMeal(journal: Journal, input: QuickMealInput): CookingLog {
  const scoreValid = (value: number | undefined): boolean => value === undefined || Number.isInteger(value) && value >= 1 && value <= 5;
  if (!validDay(input.day) || !mealSlot(input.slot) || typeof input.name !== 'string' || input.name.trim().length > 80 ||
    !scoreValid(input.mood) || !scoreValid(input.energy) || input.note !== undefined && typeof input.note !== 'string' ||
    input.photoId !== undefined && (!/^[0-9]{13}-[a-z0-9]{6}$/.test(input.photoId) ||
      input.photoMime !== 'image/jpeg' && input.photoMime !== 'image/png' && input.photoMime !== 'image/webp')) {
    throw new Error('请核对日期、餐次、心情精力分数和餐食文字');
  }
  if (!journal.life) { throw new Error('本机生活状态格式无效，餐次未保存'); }
  const records = localData(journal).cooking;
  const previous = input.recordId ? records.find((record: CookingLog): boolean => record.id === input.recordId) : undefined;
  if (input.recordId && (!previous || previous.selfCooked !== false || previous.mealId !== undefined ||
    JSON.stringify(previous) !== input.snapshot)) {
    throw new Error('这条餐食记录已变化，请重新打开后修改；当前填写内容仍保留');
  }
  if (mealSlotOccupied(journal, input.day, input.slot, previous?.id ?? '')) {
    throw new Error('这个餐次已由自炊或历史记录占用，请查看当天记录；快捷记录不会覆盖或改到其他餐次');
  }
  const record = saveManualMeal(journal, input);
  if (input.photoId !== undefined) {
    record.photoId = input.photoId; record.photoMime = input.photoMime; record.photoUnavailable = false;
  } else if (input.clearPhoto) {
    record.photoId = undefined; record.photoMime = undefined; record.photoUnavailable = undefined;
  }
  const life = journal.life;
  const existing = life.states.find((row) => row.day === input.day);
  const mood = input.mood === undefined ? (existing?.mood ?? null) : input.mood;
  const energy = input.energy === undefined ? (existing?.energy ?? null) : input.energy;
  const note = input.note?.trim() ? input.note.trim() : (existing?.note ?? '');
  if (existing) {
    existing.mood = mood; existing.energy = energy; existing.note = note;
  } else if (mood !== null || energy !== null || note) {
    life.states.push({ id: input.day, day: input.day, mood: mood, energy: energy, note: note });
  }
  return record;
}

export function deleteManualMeal(journal: Journal, recordId: string, snapshot: string): void {
  const records = localData(journal).cooking;
  const index = records.findIndex((record: CookingLog): boolean => record.id === recordId);
  const current = index >= 0 ? records[index] : undefined;
  if (!current || current.selfCooked !== false || current.mealId !== undefined || JSON.stringify(current) !== snapshot) {
    throw new Error('这条餐食记录已变化，请重新读取后删除');
  }
  records.splice(index, 1);
}

// Undo restores the original quick-meal snapshot with its stable ID. It never overwrites
// a record recreated after deletion, and the same meal slot can only hold one record.
export function validateManualMealRestore(journal: Journal, snapshot: string): CookingLog {
  let record: CookingLog;
  try { record = JSON.parse(snapshot) as CookingLog; }
  catch { throw new Error('撤销快照无效，未恢复；请核对当前记录'); }
  if (!record || !validCookingLog(record) || record.selfCooked !== false || record.mealId !== undefined) {
    throw new Error('撤销快照无效，未恢复；请核对当前记录');
  }
  const records = localData(journal).cooking;
  if (records.some((row: CookingLog): boolean => row.id === record.id)) {
    throw new Error('这条记录已在其他入口更新，未覆盖当前资料；请核对当前记录');
  }
  if (mealSlotOccupied(journal, record.day, record.slot, record.id)) {
    throw new Error('这个餐次已有新的记录，未恢复已删除的补记；请核对当前记录');
  }
  return record;
}

export function restoreManualMeal(journal: Journal, snapshot: string, index: number = -1): CookingLog {
  const record = validateManualMealRestore(journal, snapshot);
  const records = localData(journal).cooking;
  if (Number.isInteger(index) && index >= 0 && index <= records.length) { records.splice(index, 0, record); }
  else { records.push(record); }
  return record;
}

// Old completed meals have no recorded slot, rating or actual time. Keep those unknown.
export function cookedMeals(journal: Journal): CookedMeal[] {
  const result: CookedMeal[] = [];
  const linked = new Set<string>();
  const standalone: CookingLog[] = [];
  for (const record of journal.local?.cooking ?? []) {
    if (record.selfCooked === false) { continue; }
    if (record.mealId !== undefined) { linked.add(record.mealId); }
    else { standalone.push(record); }
    result.push(record);
  }
  // A quick check-in may precede completion through the old cooking screen, which has no slot field.
  // Pair only unambiguous one-to-one matches; explicit meal IDs always win.
  const unlinked = journal.meals.filter((m: MealPlan): boolean => m.phase === 'done' && !linked.has(m.id));
  for (const record of standalone) {
    const matching = unlinked.filter((m: MealPlan): boolean => m.day === record.day && sameDishes(m.selected, record.recipeIds));
    if (matching.length === 1 && standalone.filter((other: CookingLog): boolean => other.day === record.day &&
      sameDishes(other.recipeIds, record.recipeIds)).length === 1) { linked.add(matching[0].id); }
  }
  for (const meal of journal.meals) {
    if (meal.phase === 'done' && !linked.has(meal.id)) {
      result.push({ day: meal.day, recipeIds: meal.selected, mealId: meal.id });
    }
  }
  return result;
}

export interface MealSuggestion { recipe: CatalogRecipe; score: number; lastCooked?: string; }

export function slotAt(hour: number): string {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) { throw new Error('小时无效'); }
  return hour < 10 ? 'breakfast' : hour < 16 ? 'lunch' : 'dinner';
}

export function suggestRecipes(journal: Journal, catalog: CatalogRecipe[], day: string, slot: string): MealSuggestion[] {
  if (!validDay(day) || !mealSlot(slot)) { throw new Error('日期或餐次无效'); }
  const latest = new Map<string, string>();
  for (const meal of cookedMeals(journal)) {
    if (meal.day > day) { continue; }
    for (const id of meal.recipeIds) {
      if ((latest.get(id) ?? '') < meal.day) { latest.set(id, meal.day); }
    }
  }
  const recent = shiftDay(day, -6);
  const suggestions = catalog.map((recipe: CatalogRecipe): MealSuggestion => {
    const last = latest.get(recipe.id);
    const score = (recipe.mealSlots.includes(slot) ? 8 : 0) + (!last || last < recent ? 4 : 0) +
      (journal.favorites.includes(recipe.id) ? 3 : 0) + (recipe.difficulty === 'easy' ? 2 : recipe.difficulty === 'medium' ? 1 : 0);
    return { recipe: recipe, score: score, lastCooked: last };
  });
  return suggestions.sort((a: MealSuggestion, b: MealSuggestion): number => b.score - a.score ||
    a.recipe.timeMinutes - b.recipe.timeMinutes || (a.recipe.id < b.recipe.id ? -1 : a.recipe.id > b.recipe.id ? 1 : 0));
}
