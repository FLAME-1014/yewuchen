import { UIUtils } from '@kit.ArkUI';
import { MAX_SELECTION_SERVINGS, MealRecipe, RecipeIngredient, RecipeSelection, positiveInteger, validIngredient } from '../data/Recipes';

export interface GroceryItem extends RecipeIngredient {
  key: string;
  sources: string[];
  manualQuantity?: number;
}

export interface GroceryList {
  items: GroceryItem[];
  boughtKeys: string[];
  increasedNames: string[];
}

// Legacy generateGroceries callers supply the previous list but not its meal's saved portions.
const portionsByList = new WeakMap<GroceryItem[], RecipeSelection[]>();
export function bindListPortions(items: GroceryItem[], selections: RecipeSelection[]): void {
  portionsByList.set(UIUtils.getTarget(items), selections);
}

export function toggleKey(keys: string[], key: string): string[] {
  if (keys.includes(key)) {
    return keys.filter((current: string): boolean => current !== key);
  }
  return keys.concat(key);
}

export function generateGroceries(recipes: MealRecipe[], selectedIds: string[], previous: GroceryItem[],
  boughtKeys: string[]): GroceryList {
  const amounts = new Map<string, number>();
  const prior = portionsByList.get(UIUtils.getTarget(previous)) ?? [];
  for (const id of new Set<string>(selectedIds)) {
    const recipe = recipes.find((r: MealRecipe): boolean => r.id === id);
    if (!recipe) { throw new Error('找不到已选菜谱'); }
    const stored = prior.filter((s: RecipeSelection): boolean => s.recipeId === id);
    amounts.set(id, stored.length ? stored.reduce((sum: number, s: RecipeSelection): number => sum + s.servings, 0) : recipe.servings ?? 1);
  }
  return buildList(recipes, amounts, previous, boughtKeys, manualGroceries(previous));
}

function roundQuantity(n: number): number { return Math.round(n * 100) / 100; }

export function shoppingItemsFromIngredients(parts: RecipeIngredient[], source: string): GroceryItem[] {
  const items: GroceryItem[] = [];
  for (const part of parts) { addPart(items, part, source, false); }
  return items;
}

function addPart(items: GroceryItem[], part: RecipeIngredient, source: string, manual: boolean): void {
  const key = JSON.stringify([part.name, part.unit]);
  let row = items.find((item: GroceryItem): boolean => item.key === key);
  if (!row) {
    row = { key: key, name: part.name, unit: part.unit, quantity: 0, sources: [] };
    items.push(row);
  }
  row.quantity = roundQuantity(row.quantity + part.quantity);
  if (!Number.isFinite(row.quantity)) { throw new Error('采购数量超出可计算范围'); }
  if (manual) { row.manualQuantity = roundQuantity((row.manualQuantity ?? 0) + part.quantity); }
  if (source && !row.sources.includes(source)) { row.sources.push(source); }
}

export function manualGroceries(rows: GroceryItem[]): RecipeIngredient[] {
  const result: RecipeIngredient[] = [];
  for (const row of rows) {
    if (row.manualQuantity !== undefined) { result.push({ name: row.name, unit: row.unit, quantity: row.manualQuantity }); }
  }
  return result;
}

function addManual(items: GroceryItem[], manual: RecipeIngredient[]): void {
  for (const part of manual) {
    if (!validIngredient(part) || roundQuantity(part.quantity) <= 0) { throw new Error('请核对手动采购名称、单位与数量'); }
    addPart(items, { name: part.name.trim(), unit: part.unit.trim(), quantity: roundQuantity(part.quantity) }, '', true);
  }
}

// Omit manual to retain the saved additions. Pass the edited full manual list to add, replace or remove rows.
export function groceriesForServings(recipes: MealRecipe[], selections: RecipeSelection[], previous: GroceryItem[],
  boughtKeys: string[], manual: RecipeIngredient[] = manualGroceries(previous)): GroceryList {
  const targets = new Map<string, number>();
  for (const selection of selections) {
    if (!selection || !positiveInteger(selection.servings) || selection.servings > MAX_SELECTION_SERVINGS) { throw new Error('每项目标份数须为 1 至 12 的整数'); }
    targets.set(selection.recipeId, (targets.get(selection.recipeId) ?? 0) + selection.servings);
  }
  return buildList(recipes, targets, previous, boughtKeys, manual);
}

function buildList(recipes: MealRecipe[], targets: Map<string, number>, previous: GroceryItem[],
  boughtKeys: string[], manual: RecipeIngredient[]): GroceryList {
  const items: GroceryItem[] = [];
  for (const id of targets.keys()) {
    const recipe = recipes.find((r: MealRecipe): boolean => r.id === id);
    if (!recipe) { throw new Error('找不到已选菜谱'); }
    const ratio = (targets.get(id) ?? 0) / (recipe.servings ?? 1);
    for (const part of recipe.ingredients) {
      const amount = roundQuantity(part.quantity * ratio);
      if (amount <= 0) { throw new Error('缩放后数量不足 0.01，请改用更小的单位'); }
      addPart(items, { name: part.name, unit: part.unit, quantity: amount }, recipe.name, false);
    }
  }
  addManual(items, manual);
  return updateBought(items, previous, boughtKeys);
}

// Only use recipe metadata for provenance. All displayed live quantities come from the response.
export function fromService(rows: RecipeIngredient[], recipes: MealRecipe[], selectedIds: string[],
  previous: GroceryItem[], boughtKeys: string[]): GroceryList {
  const items: GroceryItem[] = rows.map((row: RecipeIngredient): GroceryItem => {
    const sources = recipes.filter((recipe: MealRecipe): boolean => selectedIds.includes(recipe.id) &&
      recipe.ingredients.some((p: RecipeIngredient): boolean => p.name === row.name && p.unit === row.unit));
    return { name: row.name, quantity: row.quantity, unit: row.unit, key: JSON.stringify([row.name, row.unit]),
      sources: sources.map((recipe: MealRecipe): string => recipe.name) };
  });
  addManual(items, manualGroceries(previous));
  return updateBought(items, previous, boughtKeys);
}

function updateBought(items: GroceryItem[], previous: GroceryItem[], boughtKeys: string[]): GroceryList {
  const retained: string[] = [];
  const increased: string[] = [];
  for (const item of items) {
    if (boughtKeys.includes(item.key)) {
      const old = previous.find((row: GroceryItem): boolean => row.key === item.key);
      if (old && item.quantity <= old.quantity) {
        retained.push(item.key);
      } else if (old) {
        increased.push(item.name);
      }
    }
  }
  return { items: items, boughtKeys: retained, increasedNames: increased };
}
