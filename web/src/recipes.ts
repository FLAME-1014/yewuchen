import { requestJson } from './api'
import { apiUrl, getApiBaseUrl } from './api-config'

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
  sourceUrl?: string
  imageUrl?: string
  cover?: string
  ingredientNotes?: string[]
  extraIngredientNames?: string[]
  photoSha256?: string
  photoBytes?: number
}
export interface PublicCatalog {
  recipes: PublicRecipe[]
  legacyRecipes: PublicRecipe[]
  revision: string
  updatedAt: string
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
  revision?: string
  updatedAt?: string
  legacyRecipes?: PublicRecipe[]
}
export interface ShoppingIngredientNote {
  recipeId: string
  name: string
  servings: number
  baseServings: number
  notes: string[]
}
export interface ShoppingListResult {
  items: Ingredient[]
  ingredientNotes: ShoppingIngredientNote[]
}

export interface PublicRecipeFilters {
  query: string
  difficulty: PublicDifficulty | ''
  mealSlot: PublicMealSlot | ''
  maxMinutes: number | null
  ingredients?: string[]
}
export interface RecipeMatch { recipe: PublicRecipe; matched: string[]; missing: string[]; ready: boolean }
export interface PublicRecipeCardContent { title: string; metadata: string; ingredientPreview: string }

export function publicRecipeMeta(recipe: PublicRecipe): string {
  const difficulty = recipe.difficulty === 'easy' ? '简单' : recipe.difficulty === 'medium' ? '适中' : '较难'
  return `${difficulty} · ${recipe.timeMinutes} 分钟 · ${recipe.servings} 人份`
}

export function publicRecipeCardContent(
  recipe: PublicRecipe, match: RecipeMatch | undefined, hasPantryIngredients: boolean,
): PublicRecipeCardContent {
  return {
    title: recipe.name,
    metadata: publicRecipeMeta(recipe),
    ingredientPreview: hasPantryIngredients
      ? `${match?.ready ? '食材已齐' : `还缺 ${match?.missing.join('、') || '—'}`} · 已有 ${match?.matched.join('、') || '—'}`
      : recipe.ingredients.map((item) => item.name).join('、'),
  }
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

function isPublicCatalogRecipe(value: unknown): value is PublicRecipe {
  return isRecipe(value) && isRecord(value) && typeof value.category === 'string' && value.category.trim().length > 0 &&
    ['easy', 'medium', 'hard'].includes(String(value.difficulty)) && Array.isArray(value.mealSlots) && value.mealSlots.length > 0 &&
    value.mealSlots.every((slot) => ['breakfast', 'lunch', 'dinner'].includes(String(slot))) &&
    Number.isSafeInteger(value.servings) && (value.servings as number) > 0 && Number.isSafeInteger(value.timeMinutes) &&
    (value.timeMinutes as number) > 0 && Array.isArray(value.steps) && value.steps.length > 0 &&
    value.steps.every((step) => typeof step === 'string' && step.trim().length > 0) &&
    typeof value.source === 'string' && value.source.trim().length > 0
}

async function readBoundedBytes(response: Response, limit: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > limit) throw new Error('菜谱数据大小超出限制。')
  if (!response.body) throw new Error('浏览器无法读取菜谱响应。')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  let complete = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) { complete = true; break }
      length += value.length
      if (length > limit) {
        await reader.cancel()
        throw new Error('菜谱数据大小超出限制。')
      }
      chunks.push(value)
    }
  } finally {
    if (!complete) void reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}

export async function readCatalog(source: 'local' | 'backend'): Promise<Catalog | PublicCatalog> {
  if (source === 'local') {
    const { default: bundle } = await import('./data/recipes.offline.json')
    return { recipes: bundle.recipes as PublicRecipe[], contentVersion: bundle.contentVersion, legacyRecipes: (bundle.legacyRecipes ?? []) as PublicRecipe[] }
  }

  const manifestBody = await requestJson('/catalog/manifest')
  if (!isRecord(manifestBody) || manifestBody.schemaVersion !== 1 ||
    typeof manifestBody.version !== 'string' || !/^[0-9a-f]{64}$/.test(manifestBody.version) ||
    typeof manifestBody.updatedAt !== 'string' || !Number.isFinite(Date.parse(manifestBody.updatedAt)) ||
    manifestBody.snapshotUrl !== `/catalog/releases/${manifestBody.version}.json`) {
    throw new Error('菜谱版本清单格式无效。')
  }
  const response = await fetch(apiUrl(manifestBody.snapshotUrl, getApiBaseUrl()), {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error(`菜谱目录返回 HTTP ${response.status}。`)
  const bytes = await readBoundedBytes(response, 8 * 1024 * 1024)
  if (bytes.byteLength === 0) throw new Error('菜谱快照大小无效。')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes)))
  const hash = [...digest].map((value) => value.toString(16).padStart(2, '0')).join('')
  if (hash !== manifestBody.version) throw new Error('菜谱快照 SHA-256 校验失败。')
  const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  const totalRecipes = isRecord(body) && Array.isArray(body.recipes) && Array.isArray(body.legacyRecipes)
    ? body.recipes.length + body.legacyRecipes.length : Infinity
  const recipeIds = (value: unknown): string[] | null => Array.isArray(value) && value.every((recipe) => isRecord(recipe) && typeof recipe.id === 'string' && recipe.id.trim().length > 0)
    ? value.map((recipe) => (recipe as Record<string, unknown>).id as string) : null
  const activeIds = recipeIds(isRecord(body) ? body.recipes : undefined)
  const legacyIds = recipeIds(isRecord(body) ? body.legacyRecipes : undefined)
  if (!isRecord(body) || body.schemaVersion !== 1 || !Array.isArray(body.recipes) ||
    !Array.isArray(body.legacyRecipes) || totalRecipes > 300 || !activeIds || !legacyIds ||
    !body.recipes.every((recipe) => isPublicCatalogRecipe(recipe) && hasLivePhotoMetadata(recipe)) ||
    new Set(activeIds).size !== activeIds.length || new Set(legacyIds).size !== legacyIds.length ||
    activeIds.some((id) => legacyIds.includes(id)) ||
    !body.legacyRecipes.every((recipe) => isPublicCatalogRecipe(recipe) && hasLegacyMediaMetadata(recipe))) {
    throw new Error('菜谱快照格式或菜谱字段无效。')
  }
  const uniquePhotos = new Map<string, number>()
  for (const recipe of (body.recipes as PublicRecipe[]).filter((item) => item.photoSha256)) {
    const previous = uniquePhotos.get(recipe.photoSha256!)
    if (previous !== undefined && previous !== recipe.photoBytes) throw new Error('相同菜谱图片摘要声明了不同大小。')
    uniquePhotos.set(recipe.photoSha256!, recipe.photoBytes!)
  }
  for (const recipe of body.legacyRecipes as PublicRecipe[]) {
    if (recipe.photoSha256 && !recipe.photoBytes || recipe.photoBytes && !recipe.photoSha256) throw new Error('历史菜谱图片元数据不完整。')
    if (!recipe.photoSha256) continue
    if (!hasLegacyMediaMetadata(recipe)) throw new Error('历史菜谱图片元数据无效。')
    const previous = uniquePhotos.get(recipe.photoSha256)
    if (previous !== undefined && previous !== recipe.photoBytes) throw new Error('相同菜谱图片摘要声明了不同大小。')
    uniquePhotos.set(recipe.photoSha256, recipe.photoBytes!)
  }
  if ([...uniquePhotos.values()].reduce((sum, size) => sum + size, 0) > 64 * 1024 * 1024) throw new Error('菜谱图片总量超出 64 MiB 限制。')
  return { recipes: body.recipes as PublicRecipe[], legacyRecipes: body.legacyRecipes as PublicRecipe[], revision: manifestBody.version, updatedAt: manifestBody.updatedAt }
}

export async function readCatalogPhoto(hash: string, baseUrl?: string): Promise<Blob> {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('菜谱图片摘要格式无效。')
  const response = await fetch(apiUrl(`/catalog/photos/${hash}.jpg`, baseUrl ?? getApiBaseUrl()), {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error(`菜谱图片返回 HTTP ${response.status}。`)
  const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
  if (contentType !== 'image/jpeg') throw new Error('菜谱图片格式或大小无效。')
  const bytes = await readBoundedBytes(response, 2 * 1024 * 1024)
  if (bytes.byteLength === 0) {
    throw new Error('菜谱图片格式或大小无效。')
  }
  if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error('菜谱照片不是 JPEG。')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes)))
  const actualHash = [...digest].map((value) => value.toString(16).padStart(2, '0')).join('')
  if (actualHash !== hash) throw new Error('菜谱图片 SHA-256 校验失败。')
  return new Blob([Uint8Array.from(bytes)], { type: 'image/jpeg' })
}

function hasLivePhotoMetadata(value: unknown): boolean {
  return isRecord(value) && typeof value.sourceUrl === 'string' && /^https?:\/\//i.test(value.sourceUrl) &&
    typeof value.cover === 'string' && value.cover === `recipe-photos/${value.id}.jpg` &&
    typeof value.photoSha256 === 'string' && /^[0-9a-f]{64}$/.test(value.photoSha256) &&
    typeof value.photoBytes === 'number' && Number.isSafeInteger(value.photoBytes) && value.photoBytes > 0 && value.photoBytes <= 2 * 1024 * 1024 &&
    (value.ingredientNotes === undefined || Array.isArray(value.ingredientNotes) && value.ingredientNotes.every((note) => typeof note === 'string')) &&
    (value.extraIngredientNames === undefined || Array.isArray(value.extraIngredientNames) && value.extraIngredientNames.every((name) => typeof name === 'string'))
}

function hasLegacyMediaMetadata(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (value.cover !== undefined && value.cover !== `recipe-photos/${value.id}.jpg`) return false
  if (value.sourceUrl !== undefined && (typeof value.sourceUrl !== 'string' || !/^https?:\/\//i.test(value.sourceUrl))) return false
  const hasHash = value.photoSha256 !== undefined
  const hasBytes = value.photoBytes !== undefined
  if (hasHash !== hasBytes) return false
  if (hasHash) return hasLivePhotoMetadata(value)
  return (value.ingredientNotes === undefined || Array.isArray(value.ingredientNotes) && value.ingredientNotes.every((note) => typeof note === 'string')) &&
    (value.extraIngredientNames === undefined || Array.isArray(value.extraIngredientNames) && value.extraIngredientNames.every((name) => typeof name === 'string'))
}

export function filterPublicRecipes(recipes: PublicRecipe[], filters: PublicRecipeFilters): PublicRecipe[] {
  const query = filters.query.trim().toLocaleLowerCase('zh-CN')
  return recipes.filter((recipe) => {
    const searchable = [recipe.name, ...recipe.ingredients.map((ingredient) => ingredient.name), ...(recipe.extraIngredientNames ?? [])]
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
    const names = [...new Set([...recipe.ingredients.map((part) => part.name), ...(recipe.extraIngredientNames ?? [])])]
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

export function privateShoppingBlock(recipe: Pick<PrivateShoppingRecipe, 'servings' | 'ingredients'>): string {
  if (recipe.servings === null) return '没有基准份数'
  if (recipe.ingredients.some((item) => item.pending)) return '含待确认配料'
  if (recipe.ingredients.some((item) => item.quantity === null || !item.unit?.trim())) return '配料缺少数量或单位'
  return recipe.ingredients.length ? '' : '没有配料'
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
    const reason = privateShoppingBlock(recipe)
    if (reason) throw new Error(`私有菜谱 ${recipe.id} 不能用于采购：${reason}`)
  }
}

export async function createShoppingList(
  selections: Selection[],
  privateSelections?: Selection[],
): Promise<ShoppingListResult> {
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
  if (!isRecord(body) || !Array.isArray(body.items) || !body.items.every(isIngredient) ||
    (body.ingredientNotes !== undefined && (!Array.isArray(body.ingredientNotes) || !body.ingredientNotes.every(isShoppingIngredientNote)))) {
    throw new Error('本机后端返回的采购清单格式有误。')
  }
  return { items: body.items, ingredientNotes: body.ingredientNotes ?? [] }
}

export function shoppingNotesFromSelections(
  selections: Selection[], recipes: PublicRecipe[],
): ShoppingIngredientNote[] {
  return selections.flatMap((selection) => {
    const recipe = recipes.find((item) => item.id === selection.recipeId)
    const notes = recipe
      ? [...(recipe.ingredientNotes ?? []), ...(recipe.extraIngredientNames ?? []).map((name) => `${name}（原方补充食材）`)]
      : []
    if (!recipe || !notes.length) return []
    return [{ recipeId: recipe.id, name: recipe.name, servings: selection.servings, baseServings: recipe.servings, notes }]
  })
}

function isShoppingIngredientNote(value: unknown): value is ShoppingIngredientNote {
  return isRecord(value) && typeof value.recipeId === 'string' && value.recipeId.length > 0 &&
    typeof value.name === 'string' && value.name.length > 0 && Number.isSafeInteger(value.servings) && Number.isSafeInteger(value.baseServings) &&
    (value.servings as number) > 0 && (value.baseServings as number) > 0 && Array.isArray(value.notes) &&
    value.notes.every((note) => typeof note === 'string' && note.trim().length > 0)
}
