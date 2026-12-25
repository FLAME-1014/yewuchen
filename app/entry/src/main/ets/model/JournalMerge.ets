import { Journal, MealPlan, emptyLife, localData, readJournal } from './Journal';

import { CatalogRecipe, IdentifiedRecord, RecipeSelection } from '../data/Recipes';

function equalRecord<T>(a: T, b: T): boolean { return JSON.stringify(a) === JSON.stringify(b); }

// Apply only the caller's edits to the latest file. Two changes to the same record require a reload.
function mergeRows<T extends IdentifiedRecord>(base: T[], edited: T[], latest: T[]): T[] {
  const result = latest.slice();
  const changes = new Map<string, T>();
  for (const row of edited) { changes.set(row.id, row); }
  for (const old of base) {
    const next = changes.get(old.id);
    changes.delete(old.id);
    if (equalRecord(next, old)) { continue; }
    const index = result.findIndex((r: T): boolean => r.id === old.id);
    const current = result[index];
    if (equalRecord(next, current)) { continue; }
    if (!equalRecord(old, current)) { throw new Error('记录已更新，请重新打开后保存'); }
    if (next === undefined) { result.splice(index, 1); } else { result[index] = next; }
  }
  for (const added of changes.values()) {
    const other = result.find((r: T): boolean => r.id === added.id);
    if (other === undefined) { result.push(added); }
    else if (!equalRecord(added, other)) { throw new Error('记录已更新，请重新打开后保存'); }
  }
  return result;
}

export function mergeJournal(base: Journal, edited: Journal, latest: Journal): Journal {
  const result = readJournal(JSON.stringify(latest));
  result.entries = mergeRows(base.entries, edited.entries, latest.entries);
  result.plans = mergeRows(base.plans, edited.plans, latest.plans);
  // Older callers can reconstruct a MealPlan without newer optional fields.
  for (const meal of edited.meals) {
    const previous = base.meals.find((old: MealPlan): boolean => old.id === meal.id);
    if (meal.mealSlot === undefined && previous?.mealSlot !== undefined) { meal.mealSlot = previous.mealSlot; }
    if (meal.selections === undefined && previous?.selections !== undefined) {
      meal.selections = previous.selections.filter((s: RecipeSelection): boolean => meal.selected.includes(s.recipeId));
    }
    if (meal.recipeSnapshots === undefined && previous?.recipeSnapshots !== undefined) {
      meal.recipeSnapshots = previous.recipeSnapshots.filter((recipe: CatalogRecipe): boolean => meal.selected.includes(recipe.id));
    }
  }
  result.meals = mergeRows(base.meals, edited.meals, latest.meals);
  result.favorites = latest.favorites.filter((id: string): boolean => !base.favorites.includes(id) || edited.favorites.includes(id));
  for (const id of edited.favorites) {
    if (!base.favorites.includes(id) && !result.favorites.includes(id)) { result.favorites.push(id); }
  }
  if (edited.life) {
    const life = result.life ?? emptyLife();
    const priorLife = base.life ?? emptyLife();
    life.series = mergeRows(priorLife.series, edited.life.series, (latest.life ?? emptyLife()).series);
    life.occurrences = mergeRows(priorLife.occurrences, edited.life.occurrences, (latest.life ?? emptyLife()).occurrences);
    life.states = mergeRows(priorLife.states, edited.life.states, (latest.life ?? emptyLife()).states);
    life.reminders = mergeRows(priorLife.reminders, edited.life.reminders, (latest.life ?? emptyLife()).reminders);
    result.life = life;
  }
  if (edited.local) {
    const local = localData(result);
    const prior = localData(base);
    local.recipes = mergeRows(prior.recipes, edited.local.recipes, local.recipes);
    // A quick-meal undo inserts at its original index; mergeRows appends additions.
    local.cooking = equalRecord(prior.cooking, local.cooking) ? edited.local.cooking.slice() :
      mergeRows(prior.cooking, edited.local.cooking, local.cooking);
    if (prior.waterGoalMl !== edited.local.waterGoalMl) {
      if (local.waterGoalMl !== prior.waterGoalMl && local.waterGoalMl !== edited.local.waterGoalMl) {
        throw new Error('饮水目标已更新，请重新打开后保存');
      }
      local.waterGoalMl = edited.local.waterGoalMl;
    }
    if (prior.sleepGoalMinutes !== edited.local.sleepGoalMinutes) {
      if (local.sleepGoalMinutes !== prior.sleepGoalMinutes && local.sleepGoalMinutes !== edited.local.sleepGoalMinutes) {
        throw new Error('睡眠目标已更新，请重新打开后保存');
      }
      local.sleepGoalMinutes = edited.local.sleepGoalMinutes;
    }
    if (prior.workoutGoalMinutes !== edited.local.workoutGoalMinutes) {
      if (local.workoutGoalMinutes !== prior.workoutGoalMinutes && local.workoutGoalMinutes !== edited.local.workoutGoalMinutes) {
        throw new Error('运动目标已更新，请重新打开后保存');
      }
      local.workoutGoalMinutes = edited.local.workoutGoalMinutes;
    }
  }
  return result;
}
