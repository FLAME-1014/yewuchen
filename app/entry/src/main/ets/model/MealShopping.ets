import { MAX_SELECTION_SERVINGS, MealRecipe, RecipeIngredient, RecipeSelection } from '../data/Recipes';
import { MealPlan } from './Journal';
import { GroceryList, groceriesForServings, manualGroceries } from './ShoppingList';

// V1/v2 selections are IDs at the recipe's base yield. Keep distinct targets in submission order.
export function mealSelections(meal: MealPlan, catalog: MealRecipe[]): RecipeSelection[] {
  const result: RecipeSelection[] = [];
  for (const id of meal.selected) {
    const saved = (meal.selections ?? []).filter((s: RecipeSelection): boolean => s.recipeId === id);
    if (saved.length) { result.push(...saved); continue; }
    const recipe = catalog.find((r: MealRecipe): boolean => r.id === id);
    if (!recipe) { throw new Error('找不到这餐的菜谱'); }
    const base = recipe.servings ?? 1;
    if (base > MAX_SELECTION_SERVINGS) { throw new Error('这道菜的基准份数较大，请直接设置本餐的目标份数'); }
    result.push({ recipeId: id, servings: base });
  }
  return result;
}

export function updateMealShopping(meal: MealPlan, catalog: MealRecipe[], selections: RecipeSelection[],
  manual: RecipeIngredient[] = manualGroceries(meal.items)): GroceryList {
  if (meal.phase !== 'pick' && meal.phase !== 'list') { throw new Error('已开始做菜，采购清单已归档'); }
  const result = groceriesForServings(catalog, selections, meal.items, meal.bought, manual);
  meal.selections = selections.map((s: RecipeSelection): RecipeSelection => { return { recipeId: s.recipeId, servings: s.servings }; });
  meal.selected = Array.from(new Set<string>(selections.map((s: RecipeSelection): string => s.recipeId)));
  meal.items = result.items;
  meal.bought = result.boughtKeys;
  meal.phase = result.items.length ? 'list' : 'pick';
  return result;
}
