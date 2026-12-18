import type { Ingredient, Selection } from './recipes'

export interface ShoppingState {
  version: 1
  publicSelections: Selection[]
  privateSelections: Selection[]
  items: Ingredient[]
  boughtKeys: string[]
  dirty: boolean
}

const storageKey = '{{SECRET_xk1mz1gv}}'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isSelection(value: unknown): value is Selection {
  return isRecord(value) && typeof value.recipeId === 'string' && value.recipeId.length > 0 &&
    typeof value.servings === 'number' && Number.isInteger(value.servings) && value.servings >= 1 && value.servings <= 12
}

function isIngredient(value: unknown): value is Ingredient {
  return isRecord(value) && typeof value.name === 'string' && value.name.trim().length > 0 &&
    typeof value.unit === 'string' && value.unit.trim().length > 0 &&
    typeof value.quantity === 'number' && Number.isFinite(value.quantity) && value.quantity > 0
}

function itemKey(item: Ingredient): string {
  return JSON.stringify([item.name, item.unit])
}

export function parseShoppingStateSnapshot(value: unknown): ShoppingState | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.publicSelections) ||
    !value.publicSelections.every(isSelection) || !Array.isArray(value.privateSelections) ||
    !value.privateSelections.every(isSelection) || value.privateSelections.length > 100 ||
    !Array.isArray(value.items) || !value.items.every(isIngredient) ||
    !Array.isArray(value.boughtKeys) || !value.boughtKeys.every((key) => typeof key === 'string') ||
    typeof value.dirty !== 'boolean') return null

  const keys = value.items.map(itemKey)
  if (new Set(keys).size !== keys.length || !value.boughtKeys.every((key) => keys.includes(key)) ||
    new Set(value.boughtKeys).size !== value.boughtKeys.length) return null

  return {
    version: 1,
    publicSelections: value.publicSelections.map((s) => ({ recipeId: s.recipeId, servings: s.servings })),
    privateSelections: value.privateSelections.map((s) => ({ recipeId: s.recipeId, servings: s.servings })),
    items: value.items.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit })),
    boughtKeys: [...value.boughtKeys],
    dirty: value.dirty,
  }
}

export function emptyShoppingState(): ShoppingState {
  return { version: 1, publicSelections: [], privateSelections: [], items: [], boughtKeys: [], dirty: false }
}

export function loadShoppingState(owner: string): ShoppingState {
  try {
    const stored = localStorage.getItem(`${storageKey}:${encodeURIComponent(owner)}`)
    if (!stored) return emptyShoppingState()
    const envelope: unknown = JSON.parse(stored)
    if (!isRecord(envelope) || envelope.owner !== owner) return emptyShoppingState()
    const parsed = parseShoppingStateSnapshot(envelope.state)
    if (!parsed) return emptyShoppingState()
    const validKeys = new Set(parsed.items.map(itemKey))
    return {
      ...parsed,
      boughtKeys: parsed.boughtKeys.filter((key) => validKeys.has(key)),
    }
  } catch {
    return emptyShoppingState()
  }
}

export function saveShoppingState(owner: string, state: ShoppingState): void {
  const checked = parseShoppingStateSnapshot(state)
  if (!checked) throw new Error('采购清单本地资料无效，未保存。')
  try {
    localStorage.setItem(`${storageKey}:${encodeURIComponent(owner)}`, JSON.stringify({ version: 1, owner, state: checked }))
  } catch {
    throw new Error('浏览器无法保存采购清单，请检查站点存储权限。')
  }
}

export function retainedBoughtKeys(previous: ShoppingState, nextItems: Ingredient[]): string[] {
  const previousItems = new Map(previous.items.map((item) => [itemKey(item), item]))
  return nextItems.flatMap((item) => {
    const key = itemKey(item)
    const oldItem = previousItems.get(key)
    return previous.boughtKeys.includes(key) && oldItem && oldItem.quantity >= item.quantity ? [key] : []
  })
}

export function shoppingItemKey(item: Ingredient): string {
  return itemKey(item)
}

export function pendingListText(state: ShoppingState, additionalItems: Ingredient[] = []): string {
  if (state.dirty) return ''
  const items = [...state.items]
  for (const item of additionalItems) {
    if (!items.some(existing => itemKey(existing) === itemKey(item))) items.push(item)
  }
  const lines = items
    .filter(item => !state.boughtKeys.includes(itemKey(item)))
    .map(item => `${item.name} ${item.quantity} ${item.unit}`)
  return lines.length ? ['待买清单', ...lines].join('\n') : ''
}
