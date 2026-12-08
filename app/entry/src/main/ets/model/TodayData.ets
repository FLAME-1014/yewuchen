import { CatalogRecipe, positiveInteger } from '../data/Recipes';
import { Journal, HabitEntry, MealPlan, dayKey, localData, uniqueId, validEntry } from './Journal';
import { MealSuggestion, slotAt, suggestRecipes } from './Cooking';
import { TrendDay, cookingStreak, periodTrend } from './WeekReview';

export function setWaterGoal(journal: Journal, milliliters: number): void {
  if (milliliters !== 0 && !positiveInteger(milliliters)) { throw new Error('请输入正整数毫升数，或用 0 取消目标'); }
  localData(journal).waterGoalMl = milliliters;
}

export function recordHabit(journal: Journal, entry: HabitEntry): void {
  if (!validEntry(entry)) { throw new Error('请核对日期、数量或起止时间'); }
  const index = journal.entries.findIndex((row: HabitEntry): boolean => row.id === entry.id);
  if (index === -1) { journal.entries.push(entry); } else { journal.entries[index] = entry; }
}

// A quick-action caller can reuse its action ID when retrying the same tap.
export function quickWater(journal: Journal, day: string, milliliters: number, actionId: string = uniqueId()): string {
  recordHabit(journal, { id: actionId, day: day, kind: 'water', amount: milliliters, label: '', start: '', end: '' });
  return actionId;
}

export interface TodayCardData {
  progress: TrendDay;
  waterGoalMl: number;
  waterRemainingMl?: number;
  cupsMl: number[];
  streakDays: number;
  slot: string;
  recommendation?: MealSuggestion;
  activeMeal?: MealPlan;
}

export function todayCardData(journal: Journal, catalog: CatalogRecipe[], now: Date = new Date()): TodayCardData {
  const day = dayKey(now);
  const slot = slotAt(now.getHours());
  const progress = periodTrend(journal, day, 'week').days.find((row: TrendDay): boolean => row.day === day);
  if (!progress) { throw new Error('日期无效'); }
  const goal = journal.local?.waterGoalMl ?? 0;
  const activeMeals = journal.meals.filter((m: MealPlan): boolean => m.day === day && m.phase !== 'done');
  return { progress: progress, waterGoalMl: goal, waterRemainingMl: goal ? Math.max(0, goal - progress.water) : undefined,
    cupsMl: [150, 250, 350], streakDays: cookingStreak(journal, day), slot: slot,
    recommendation: suggestRecipes(journal, catalog, day, slot)[0], activeMeal: activeMeals[activeMeals.length - 1] };
}
