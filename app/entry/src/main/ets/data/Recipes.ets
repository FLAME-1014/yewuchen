export interface RecipeIngredient {
  name: string;
  quantity: number;
  unit: string;
}

export interface IdentifiedRecord { id: string; }

export interface MealRecipe extends IdentifiedRecord {
  name: string;
  ingredients: RecipeIngredient[];
  servings?: number;
}

export interface RecipeDraft {
  name: string;
  category: string;
  servings: number;
  timeMinutes: number;
  difficulty: string;
  mealSlots: string[];
  ingredients: RecipeIngredient[];
  steps: string[];
}

export interface CatalogRecipe extends MealRecipe, RecipeDraft {
  servings: number;
  source: string;
  cover?: string;
  sourceUrl?: string;
  ingredientNotes?: string[];
  extraIngredientNames?: string[];
  photoSha256?: string;
  photoBytes?: number;
  localPhotoPath?: string;
}

export interface RecipeSelection { recipeId: string; servings: number; }
export const MAX_SELECTION_SERVINGS: number = 12;

export function mealSlot(slot: string): boolean {
  return slot === 'breakfast' || slot === 'lunch' || slot === 'dinner';
}

export function validDifficulty(level: string): boolean {
  return level === 'easy' || level === 'medium' || level === 'hard';
}

export function positiveInteger(n: number): boolean { return Number.isSafeInteger(n) && n > 0; }

export function hasText(s: string): boolean { return typeof s === 'string' && s.trim().length > 0; }

export function validIngredient(part: RecipeIngredient): boolean {
  return !!part && hasText(part.name) && hasText(part.unit) && Number.isFinite(part.quantity) && part.quantity > 0;
}

export function validDraft(recipe: RecipeDraft): boolean {
  return !!recipe && hasText(recipe.name) && hasText(recipe.category) && positiveInteger(recipe.servings) &&
    positiveInteger(recipe.timeMinutes) && validDifficulty(recipe.difficulty) && Array.isArray(recipe.mealSlots) &&
    recipe.mealSlots.length > 0 && recipe.mealSlots.every(mealSlot) && new Set<string>(recipe.mealSlots).size === recipe.mealSlots.length &&
    Array.isArray(recipe.ingredients) && recipe.ingredients.length > 0 && recipe.ingredients.every(validIngredient) &&
    Array.isArray(recipe.steps) && recipe.steps.length > 0 && recipe.steps.every(hasText);
}

export function validCatalogMetadata(recipe: CatalogRecipe, requireRecipeMedia: boolean = false): boolean {
  return (!requireRecipeMedia || (hasText(recipe.cover ?? '') && hasText(recipe.sourceUrl ?? ''))) &&
    (recipe.cover === undefined || recipe.cover === `recipe-photos/${recipe.id}.jpg`) &&
    (recipe.sourceUrl === undefined || (typeof recipe.sourceUrl === 'string' && /^https?:\/\//i.test(recipe.sourceUrl))) &&
    (recipe.ingredientNotes === undefined || (Array.isArray(recipe.ingredientNotes) && recipe.ingredientNotes.every(hasText))) &&
    (recipe.extraIngredientNames === undefined || (Array.isArray(recipe.extraIngredientNames) &&
      recipe.extraIngredientNames.every(hasText)));
}
