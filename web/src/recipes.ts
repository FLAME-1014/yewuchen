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
    return { recipes: bundle.recipes, contentVersion: bundle.contentVersion }
  }

  const body = await requestJson('/recipes')
  if (!isRecord(body) || !Array.isArray(body.recipes) || !body.recipes.every(isRecipe)) {
    throw new Error('本机后端返回的菜谱列表格式有误。')
  }
  return { recipes: body.recipes }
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
