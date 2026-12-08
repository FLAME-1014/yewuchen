import { util } from '@kit.ArkTS';
import { resourceManager } from '@kit.LocalizationKit';
import { CatalogRecipe, RecipeDraft, RecipeIngredient, hasText, validDraft } from './Recipes';
import { Journal, localData, uniqueId } from '../model/Journal';
export { CatalogRecipe as MealDetail } from './Recipes';
interface ContentPack { contentVersion: string; recipes: CatalogRecipe[]; }
export function bundledRecipes(resources: resourceManager.ResourceManager): CatalogRecipe[] {
  const bytes = resources.getRawFileContentSync('recipes.offline.json');
  const content = JSON.parse(util.TextDecoder.create('utf-8').decodeToString(bytes)) as ContentPack;
  if (!Array.isArray(content.recipes) || !content.recipes.every((r: CatalogRecipe): boolean =>
    validDraft(r) && hasText(r.id) && hasText(r.source))) { throw new Error('离线菜谱包无效'); }
  return content.recipes;
}

export function localCatalog(builtIn: CatalogRecipe[], journal: Journal): CatalogRecipe[] {
  return builtIn.concat(localData(journal).recipes);
}

// Use the returned ID for selection, favorites and check-ins; renaming a recipe keeps its ID.
export function savePersonalRecipe(journal: Journal, draft: RecipeDraft, editId?: string): string {
  if (!validDraft(draft)) { throw new Error('请核对菜名、分类、基准份数、难度、餐次、食材与步骤'); }
  const recipes = localData(journal).recipes;
  const id = editId ?? 'local:' + uniqueId();
  const index = recipes.findIndex((r: CatalogRecipe): boolean => r.id === id);
  if (editId !== undefined && index < 0) { throw new Error('找不到要修改的自建菜谱'); }
  const recipe: CatalogRecipe = { id: id, name: draft.name.trim(), source: '本机自建', category: draft.category.trim(),
    servings: draft.servings, timeMinutes: draft.timeMinutes, difficulty: draft.difficulty, mealSlots: draft.mealSlots.slice(),
    steps: draft.steps.map((s: string): string => s.trim()), ingredients: draft.ingredients.map((part: RecipeIngredient): RecipeIngredient => {
      return { name: part.name.trim(), quantity: part.quantity, unit: part.unit.trim() };
    }) };
  if (index < 0) { recipes.push(recipe); } else { recipes[index] = recipe; }
  return id;
}
