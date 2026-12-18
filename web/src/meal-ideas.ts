import { moveDay, validDay } from './life-data'
import type { CookedMeal } from './local-data'
import type { PublicRecipe } from './recipes'

type Completed = Pick<CookedMeal, 'day' | 'completedAt' | 'recipeId' | 'recipeIds'>

// One meal can contain several dishes. Old backups only have the first recipe ID.
export function lastCookedByRecipe(meals: Completed[], today: string): Map<string, Completed> {
  const last = new Map<string, Completed>()
  if (!validDay(today)) return last
  for (const meal of meals) {
    if (!validDay(meal.day) || meal.day > today) continue
    for (const id of meal.recipeIds ?? [meal.recipeId]) {
      const previous = last.get(id)
      if (!previous || previous.day < meal.day ||
          (previous.day === meal.day && Date.parse(previous.completedAt) < Date.parse(meal.completedAt))) {
        last.set(id, meal)
      }
    }
  }
  return last
}

export function recentRecipes(active: PublicRecipe[], last: Map<string, Completed>) {
  return active.flatMap(recipe => {
    const meal = last.get(recipe.id)
    return meal ? [{ recipe, day: meal.day, time: Date.parse(meal.completedAt) }] : []
  }).sort((a, b) => b.day.localeCompare(a.day) || b.time - a.time).slice(0, 5)
}

export function pickRecipe(matches: PublicRecipe[], last: Map<string, Completed>, today: string,
  currentId?: string): PublicRecipe | undefined {
  if (!validDay(today)) return matches.find(recipe => recipe.id !== currentId) ?? matches[0]
  if (matches.length < 2) return matches[0]
  const alternatives = matches.filter(recipe => recipe.id !== currentId)
  const cutoff = moveDay(today, -6)
  const fresh = alternatives.filter(recipe => (last.get(recipe.id)?.day ?? '') < cutoff)
  const pool = fresh.length ? fresh : alternatives
  return pool[Math.floor(Math.random() * pool.length)]
}
