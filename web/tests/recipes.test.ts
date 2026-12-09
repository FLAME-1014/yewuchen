import assert from 'node:assert/strict'
import test from 'node:test'

import type { PublicRecipe } from '../src/recipes.ts'

const { createLocalShoppingList, discoverPublicRecipes, filterPublicRecipes, validatePrivateShoppingSelections } =
  await import('../src/recipes.ts')

const recipes: PublicRecipe[] = [
  {
    id: 'first', name: '番茄炒蛋', category: '炒菜', difficulty: 'easy', mealSlots: ['lunch', 'dinner'],
    servings: 2, timeMinutes: 10,
    ingredients: [{ name: '番茄', quantity: 2, unit: '个' }, { name: '鸡蛋', quantity: 2, unit: '个' }],
    steps: ['炒蛋'], source: '测试',
  },
  {
    id: 'second', name: '番茄汤', category: '汤', difficulty: 'medium', mealSlots: ['dinner'],
    servings: 1, timeMinutes: 20,
    ingredients: [{ name: '番茄', quantity: 1, unit: '个' }, { name: '盐', quantity: 0.125, unit: '勺' }],
    steps: ['煮汤'], source: '测试',
  },
]

test('filters offline recipes by query, difficulty, meal slot and maximum time', () => {
  assert.deepEqual(filterPublicRecipes(recipes, {
    query: '番茄', difficulty: 'easy', mealSlot: 'lunch', maxMinutes: 10,
  }).map((recipe) => recipe.id), ['first'])
  assert.deepEqual(filterPublicRecipes(recipes, {
    query: '鸡蛋', difficulty: '', mealSlot: '', maxMinutes: null,
  }).map((recipe) => recipe.id), ['first'])
})

test('discovers only recipes with a pantry hit and sorts ready before missing with deduplicated names', () => {
  const found = discoverPublicRecipes(recipes, { query: '', difficulty: '', mealSlot: '', maxMinutes: null, ingredients: ['番茄', '鸡蛋', '番茄'] })
  assert.deepEqual(found.map((match) => ({ id: match.recipe.id, matched: match.matched, missing: match.missing, ready: match.ready })), [
    { id: 'first', matched: ['番茄', '鸡蛋'], missing: [], ready: true },
    { id: 'second', matched: ['番茄'], missing: ['盐'], ready: false },
  ])
  assert.deepEqual(discoverPublicRecipes(recipes, { query: '', difficulty: '', mealSlot: '', maxMinutes: null, ingredients: ['巧克力'] }), [])
  assert.deepEqual(discoverPublicRecipes(recipes, { query: '', difficulty: '', mealSlot: '', maxMinutes: 10, ingredients: ['番茄'] }).map((match) => match.recipe.id), ['first'])
})

test('calculates a public-only list locally with duplicate servings, stable order and two decimals', () => {
  assert.deepEqual(createLocalShoppingList(recipes, [
    { recipeId: 'first', servings: 1 },
    { recipeId: 'second', servings: 1 },
    { recipeId: 'first', servings: 2 },
  ]), [
    { name: '番茄', quantity: 4, unit: '个' },
    { name: '鸡蛋', quantity: 3, unit: '个' },
    { name: '盐', quantity: 0.13, unit: '勺' },
  ])
})

test('rejects a selected private recipe with contract error text before sending the whole list', () => {
  const recipe = {
    id: 'private-1', name: '私房菜', category: null, difficulty: null, mealSlots: [], servings: 1,
    timeMinutes: null, ingredients: [{ name: '食材', quantity: null, unit: null, pending: true }],
    steps: [], source: null, photo: null, createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z',
  }
  assert.throws(
    () => validatePrivateShoppingSelections([{ recipeId: 'private-1', servings: 1 }], [recipe]),
    /私有菜谱 private-1 不能用于采购：含待确认配料/,
  )
})
