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
    recipeIds: ids, mealId: mealId, actualMinutes: input.actualMinutes ?? previous?.actualMinutes, rating: input.rating ?? previous?.rating };
  if (!validCookingLog(record)) { throw new Error('请核对日期、餐次、菜谱、1 至 5 星评分和实际分钟数'); }
  if (index < 0) { records.push(record); } else { records[index] = record; }
  if (planned && planned.phase !== 'done') {
    planned.step = planned.cards.reduce((n: number, c: CookingCard): number => n + c.steps.length, 0) - 1;
    planned.phase = 'done';
  }
  return record;
}

// Old completed meals have no recorded slot, rating or actual time. Keep those unknown.
export function cookedMeals(journal: Journal): CookedMeal[] {
  const result: CookedMeal[] = [];
  const linked = new Set<string>();
  const standalone: CookingLog[] = [];
  for (const record of journal.local?.cooking ?? []) {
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
