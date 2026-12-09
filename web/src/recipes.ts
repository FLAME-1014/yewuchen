import { requestJson } from './api'

export interface Ingredient {
  name: string
  quantity: number
  unit: string
}

export interface RecipeSummary {
  id: string
  name: string
  ingredients: Ingredient[]
}

export type PublicDifficulty = 'easy' | 'medium' | 'hard'
export type PublicMealSlot = 'breakfast' | 'lunch' | 'dinner'

export interface PublicRecipe extends RecipeSummary {
  category: string
  difficulty: PublicDifficulty
  mealSlots: PublicMealSlot[]
  servings: number
  timeMinutes: number
  steps: string[]
  source: string
}

export interface Selection {
  recipeId: string
  servings: number
}

export interface ShoppingListRequest {
  selections: Selection[]
  privateSelections?: Selection[]
}

export interface Catalog {
  recipes: RecipeSummary[]
  contentVersion?: string
}

export interface PublicRecipeFilters {
  query: string
  difficulty: PublicDifficulty | ''
  mealSlot: PublicMealSlot | ''
  maxMinutes: number | null
  ingredients?: string[]
}
export interface RecipeMatch { recipe: PublicRecipe; matched: string[]; missing: string[]; ready: boolean }

export const maxServings = 12

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isIngredient(value: unknown): value is Ingredient {
  return isRecord(value) && typeof value.name === 'string' &&
    typeof value.quantity === 'number' && Number.isFinite(value.quantity) &&
    typeof value.unit === 'string'
}

function isRecipe(value: unknown): value is RecipeSummary {
  return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string' &&
    Array.isArray(value.ingredients) && value.ingredients.every(isIngredient)
}

export async function readCatalog(source: 'local' | 'backend'): Promise<Catalog> {
  if (source === 'local') {
    const { default: bundle } = await import('./data/recipes.offline.json')
    return { recipes: bundle.recipes as PublicRecipe[], contentVersion: bundle.contentVersion }
  }

  const body = await requestJson('/recipes')
  if (!isRecord(body) || !Array.isArray(body.recipes) || !body.recipes.every(isRecipe)) {
    throw new Error('本机后端返回的菜谱列表格式有误。')
  }
  return { recipes: body.recipes }
}

export function filterPublicRecipes(recipes: PublicRecipe[], filters: PublicRecipeFilters): PublicRecipe[] {
  const query = filters.query.trim().toLocaleLowerCase('zh-CN')
  return recipes.filter((recipe) => {
    const searchable = [recipe.name, ...recipe.ingredients.map((ingredient) => ingredient.name)]
      .join(' ').toLocaleLowerCase('zh-CN')
    return (!query || searchable.includes(query)) &&
      (!filters.difficulty || recipe.difficulty === filters.difficulty) &&
      (!filters.mealSlot || recipe.mealSlots.includes(filters.mealSlot)) &&
      (filters.maxMinutes === null || recipe.timeMinutes <= filters.maxMinutes)
  })
}

export function discoverPublicRecipes(recipes: PublicRecipe[], filters: PublicRecipeFilters): RecipeMatch[] {
  const pantry = new Set(filters.ingredients ?? [])
  return filterPublicRecipes(recipes, filters).flatMap((recipe): RecipeMatch[] => {
    const names = [...new Set(recipe.ingredients.map((part) => part.name))]
    const matched = names.filter((name) => pantry.has(name))
    if (pantry.size && !matched.length) return []
    const missing = pantry.size ? names.filter((name) => !pantry.has(name)) : []
    return [{ recipe, matched, missing, ready: pantry.size > 0 && missing.length === 0 }]
  }).sort((a, b) => (pantry.size ? a.missing.length - b.missing.length : 0) ||
    a.recipe.timeMinutes - b.recipe.timeMinutes || (a.recipe.id < b.recipe.id ? -1 : a.recipe.id > b.recipe.id ? 1 : 0))
}

function roundedQuantity(quantity: number): number {
  return Math.round((quantity + Number.EPSILON) * 100) / 100
}

export function createLocalShoppingList(recipes: PublicRecipe[], selections: Selection[]): Ingredient[] {
  const combinedSelections = new Map<string, number>()
  for (const selection of selections) {
    if (!Number.isInteger(selection.servings) || selection.servings < 1 || selection.servings > maxServings) {
      throw new Error(`每道菜的目标份数须为 1 至 ${maxServings} 的整数。`)
    }
    combinedSelections.set(selection.recipeId, (combinedSelections.get(selection.recipeId) ?? 0) + selection.servings)
  }
  const ingredientMap = new Map<string, Ingredient>()
  for (const [recipeId, servings] of combinedSelections) {
    const recipe = recipes.find((item) => item.id === recipeId)
    if (!recipe) throw new Error('所选公共菜谱不存在，无法生成采购清单。')
    const factor = servings / recipe.servings
    for (const ingredient of recipe.ingredients) {
      const key = JSON.stringify([ingredient.name, ingredient.unit])
      const current = ingredientMap.get(key)
      if (current) current.quantity += ingredient.quantity * factor
      else ingredientMap.set(key, {
        name: ingredient.name,
        quantity: ingredient.quantity * factor,
        unit: ingredient.unit,
      })
    }
  }
  return [...ingredientMap.values()].map((item) => ({ ...item, quantity: roundedQuantity(item.quantity) }))
}

export interface PrivateShoppingRecipe {
  id: string
  servings: number | null
  ingredients: Array<{ quantity: number | null; unit: string | null; pending?: boolean }>
}

export function validatePrivateShoppingSelections(
  selections: Selection[],
  recipes: PrivateShoppingRecipe[],
): void {
  for (const selection of selections) {
    if (!Number.isInteger(selection.servings) || selection.servings < 1 || selection.servings > maxServings) {
      throw new Error(`privateSelections 须为 {recipeId, servings} 数组，recipeId 须属于当前账号、servings 须为 1 到 ${maxServings} 的整数`)
    }
    const recipe = recipes.find((item) => item.id === selection.recipeId)
    if (!recipe) continue
    if (recipe.servings === null) throw new Error(`私有菜谱 ${recipe.id} 不能用于采购：没有基准份数`)
    if (recipe.ingredients.some((ingredient) => ingredient.pending)) {
      throw new Error(`私有菜谱 ${recipe.id} 不能用于采购：含待确认配料`)
    }
    if (recipe.ingredients.some((ingredient) => ingredient.quantity === null || !ingredient.unit?.trim())) {
      throw new Error(`私有菜谱 ${recipe.id} 不能用于采购：配料缺少数量或单位`)
    }
    if (!recipe.ingredients.length) throw new Error(`私有菜谱 ${recipe.id} 不能用于采购：没有配料`)
  }
}

export async function createShoppingList(
  selections: Selection[],
  privateSelections?: Selection[],
): Promise<Ingredient[]> {
  const allSelections = [...selections, ...(privateSelections ?? [])]
  if (allSelections.some(({ servings }) => !Number.isInteger(servings) || servings < 1 || servings > maxServings)) {
    throw new Error(`每道菜的目标份数须为 1 至 ${maxServings} 的整数。`)
  }
  const request: ShoppingListRequest = { selections, privateSelections }
  const body = await requestJson('/shopping-list', {
    method: 'POST',
    json: request,
    authenticated: privateSelections !== undefined,
  })
  if (!isRecord(body) || !Array.isArray(body.items) || !body.items.every(isIngredient)) {
    throw new Error('本机后端返回的采购清单格式有误。')
  }
  return body.items
}
