import { positiveInteger } from '../data/Recipes';
import { CookedMeal, CookingLog, Journal, validCookingLog } from './Journal';

export interface CookingReviewValues { actualMinutes?: number; rating?: number; }

// The form uses 0 only for the unselected rating; persisted omissions stay undefined.
export function parseCookingReview(minutesText: string, rating: number): CookingReviewValues {
  const text = minutesText.trim();
  const minutes = text ? Number(text) : undefined;
  if (text && (!/^[0-9]+$/.test(text) || !positiveInteger(minutes ?? 0))) {
    throw new Error('实际用时请填正整数分钟，或留空不记录');
  }
  if (rating !== 0 && (!positiveInteger(rating) || rating > 5)) {
    throw new Error('口味评分请选择 1 至 5 分，或选择不评分');
  }
  return { actualMinutes: minutes, rating: rating === 0 ? undefined : rating };
}

export function cookingReviewSummary(record?: CookedMeal): string {
  const minutes = record?.actualMinutes === undefined ? '未记录' : `${record.actualMinutes} 分钟`;
  const rating = record?.rating === undefined ? '未记录' : `${record.rating} / 5 分`;
  return `实际用时：${minutes} · 口味评分：${rating}`;
}

// An explicit edit replaces both optional fields, including clearing a previous value.
export function updateCookingReview(journal: Journal, id: string, review: CookingReviewValues, snapshot: string): CookingLog {
  const records = journal.local?.cooking ?? [];
  const index = records.findIndex((record: CookingLog): boolean => record.id === id);
  const previous = records[index];
  if (!previous || JSON.stringify(previous) !== snapshot) { throw new Error('本餐记录已变化，请重新打开回顾后保存'); }
  const next: CookingLog = { id: previous.id, mealId: previous.mealId, day: previous.day, slot: previous.slot,
    recipeIds: previous.recipeIds, actualMinutes: review.actualMinutes, rating: review.rating };
  if (!validCookingLog(next)) { throw new Error('请核对正整数分钟和 1 至 5 分评分，或留空不记录'); }
  records[index] = next;
  return next;
}
