import assert from 'node:assert/strict'
import test from 'node:test'

import type { CookedMeal } from '../src/local-data.ts'
import type { PublicRecipe } from '../src/recipes.ts'

const { lastCookedByRecipe, pickRecipe, recentRecipes } = await import('../src/meal-ideas.ts')

const recipe = (id: string): PublicRecipe => ({
  id, name: id, category: '主食', difficulty: 'easy', mealSlots: ['dinner'], servings: 1, timeMinutes: 10,
  ingredients: [], steps: ['完成'], source: '测试',
})

const meal = (id: string, day: string, recipeId: string, recipeIds?: string[]): CookedMeal => ({
  id, day, mealSlot: 'dinner', recipeId, recipeName: recipeId, completedAt: `${day}T18:00:00.000Z`, recipeIds,
})

test('finds latest dates for every dish in a meal and supports legacy single-recipe records', () => {
  const history = [
    meal('multi', '2026-12-16', 'a', ['a', 'b']),
    meal('old', '2026-12-12', 'a'),
    meal('future', '2026-12-20', 'c'),
  ]
  const last = lastCookedByRecipe(history, '2026-12-18')
  assert.equal(last.get('a')?.day, '2026-12-16')
  assert.equal(last.get('b')?.day, '2026-12-16')
  assert.equal(last.has('c'), false)
})

test('shows five distinct active recipes by latest completion date', () => {
  const history = [
    meal('m1', '2026-12-12', 'a'), meal('m2', '2026-12-13', 'b'),
    meal('m3', '2026-12-14', 'a'), meal('m4', '2026-12-15', 'c'),
    meal('m5', '2026-12-16', 'd'), meal('m6', '2026-12-17', 'e'),
    meal('m7', '2026-12-18', 'f'), meal('legacy', '2026-12-18', 'removed'),
  ]
  const found = recentRecipes(['a', 'b', 'c', 'd', 'e', 'f'].map(recipe), lastCookedByRecipe(history, '2026-12-18'))
  assert.deepEqual(found.map(item => item.recipe.id), ['f', 'e', 'd', 'c', 'a'])
  assert.equal(found[4]?.day, '2026-12-14')
  assert.deepEqual(recentRecipes([], new Map()), [])
})

test('recommendation prefers recipes not cooked within the inclusive seven-day window and rotates', () => {
  const candidates = ['a', 'b', 'c'].map(recipe)
  const last = new Map([['a', { day: '2026-12-12' }], ['b', { day: '2026-12-11' }]]) as Map<string, Pick<CookedMeal, 'day'>>
  assert.equal(pickRecipe(candidates, last, '2026-12-18', 'b')?.id, 'c')
  const onlyRecent = new Map([['a', { day: '2026-12-18' }], ['b', { day: '2026-12-18' }]]) as Map<string, Pick<CookedMeal, 'day'>>
  const rotated = pickRecipe(candidates, onlyRecent, '2026-12-18', 'a')
  assert.ok(rotated && rotated.id !== 'a')
  assert.equal(pickRecipe([], last, '2026-12-18'), undefined)
})
