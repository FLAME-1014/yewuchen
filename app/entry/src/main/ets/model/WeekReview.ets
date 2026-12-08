import { Journal, dayKey, shiftDay, validDay } from './Journal';
import { cookedMeals } from './Cooking';

export function weekDates(day: string): string[] {
  const weekday = new Date(day + 'T12:00:00').getDay();
  const monday = shiftDay(day, -((weekday + 6) % 7));
  return [0, 1, 2, 3, 4, 5, 6].map((offset: number): string => shiftDay(monday, offset));
}

export interface TrendDay {
  day: string;
  water: number;
  exercise: number;
  sleep: number;
  mealsCooked: number;
  planCount: number;
  completed: number;
}

export interface WeekReview {
  planCount: number;
  completed: number;
  water: number;
  waterDays: number;
  exercise: number;
  exerciseRecorded: boolean;
  sleepDays: number;
  averageSleep: number;
}

export interface PeriodTrend {
  days: TrendDay[];
  totals: WeekReview;
  mealsCooked: number;
  cookingDays: number;
}

function datesFor(day: string, period: string): string[] {
  if (!validDay(day)) { throw new Error('请选择有效日期'); }
  if (period === 'week') { return weekDates(day); }
  if (period !== 'month') { throw new Error('请选择周或月'); }
  const dates: string[] = [];
  const start = day.slice(0, 7) + '-01';
  const date = new Date(start + 'T12:00:00');
  const month = date.getMonth();
  while (date.getMonth() === month) { dates.push(dayKey(date)); date.setDate(date.getDate() + 1); }
  return dates;
}

// Calendar heatmap uses mealsCooked for each local date, including zero-count days.
export function periodTrend(journal: Journal, day: string, period: string): PeriodTrend {
  const days = datesFor(day, period).map((date: string): TrendDay => {
    return { day: date, water: 0, exercise: 0, sleep: 0, mealsCooked: 0, planCount: 0, completed: 0 };
  });
  const byDate = new Map<string, TrendDay>();
  for (const row of days) { byDate.set(row.day, row); }
  for (const entry of journal.entries) {
    const row = byDate.get(entry.day);
    if (!row) { continue; }
    if (entry.kind === 'water') { row.water += entry.amount; }
    else if (entry.kind === 'sport') { row.exercise += entry.amount; }
    else if (entry.kind === 'sleep') { row.sleep += entry.amount; }
  }
  for (const meal of cookedMeals(journal)) {
    const row = byDate.get(meal.day);
    if (row) { row.mealsCooked++; }
  }
  for (const plan of journal.plans) {
    const row = byDate.get(plan.day);
    if (row) { row.planCount++; if (plan.done) { row.completed++; } }
  }
  const totals: WeekReview = { planCount: 0, completed: 0, water: 0, waterDays: 0, exercise: 0,
    exerciseRecorded: false, sleepDays: 0, averageSleep: 0 };
  let meals = 0;
  let cookingDays = 0;
  let sleepMinutes = 0;
  for (const row of days) {
    totals.planCount += row.planCount;
    totals.completed += row.completed;
    totals.water += row.water;
    totals.exercise += row.exercise;
    sleepMinutes += row.sleep;
    meals += row.mealsCooked;
    if (row.water > 0) { totals.waterDays++; }
    if (row.sleep > 0) { totals.sleepDays++; }
    if (row.mealsCooked > 0) { cookingDays++; }
  }
  totals.exerciseRecorded = totals.exercise > 0;
  totals.averageSleep = totals.sleepDays ? Math.round(sleepMinutes / totals.sleepDays) : 0;
  return { days: days, totals: totals, mealsCooked: meals, cookingDays: cookingDays };
}

export function summarizeWeek(journal: Journal, day: string): WeekReview { return periodTrend(journal, day, 'week').totals; }

export function cookingStreak(journal: Journal, day: string): number {
  if (!validDay(day)) { throw new Error('日期无效'); }
  const dates = new Set<string>();
  for (const meal of cookedMeals(journal)) { dates.add(meal.day); }
  let count = 0;
  for (let date = day; dates.has(date); date = shiftDay(date, -1)) { count++; }
  return count;
}
