import { MealDetail } from '../data/Catalog';
import { RecipeIngredient } from '../data/Recipes';
import { Journal } from './Journal';

export interface RecipeMatch { recipe: MealDetail; matched: string[]; missing: string[]; }

function ingredientNames(recipe: MealDetail): string[] {
  return Array.from(new Set<string>(recipe.ingredients.map((part: RecipeIngredient): string => part.name)
    .concat(recipe.extraIngredientNames ?? [])));
}

export function availableIngredients(catalog: MealDetail[]): string[] {
  const names = new Set<string>();
  for (const recipe of catalog) {
    for (const name of ingredientNames(recipe)) { names.add(name); }
  }
  return Array.from(names);
}

export function findRecipes(catalog: MealDetail[], selected: string[], maxMinutes: number): RecipeMatch[] {
  const pantry = new Set<string>(selected);
  const results: RecipeMatch[] = [];
  for (const recipe of catalog) {
    if (maxMinutes > 0 && recipe.timeMinutes > maxMinutes) { continue; }
    const names = ingredientNames(recipe);
    const matched = names.filter((name: string): boolean => pantry.has(name));
    if (pantry.size > 0 && matched.length === 0) { continue; }
    const missing: string[] = pantry.size ? names.filter((name: string): boolean => !pantry.has(name)) : [];
    results.push({recipe: recipe, matched: matched, missing: missing});
  }
  return results.sort((a: RecipeMatch, b: RecipeMatch): number => {
    const priority = pantry.size ? a.missing.length - b.missing.length : 0;
    return priority || a.recipe.timeMinutes - b.recipe.timeMinutes || (a.recipe.id < b.recipe.id ? -1 : a.recipe.id > b.recipe.id ? 1 : 0);
  });
}

export interface CatalogFilter {
  text?: string;
  category?: string;
  difficulties?: string[];
  mealSlots?: string[];
  favoriteOnly?: boolean;
  ingredients?: string[];
  maxMinutes?: number;
}

export function browseRecipes(catalog: MealDetail[], favorites: string[], filter: CatalogFilter): RecipeMatch[] {
  const query = (filter.text ?? '').trim().toLowerCase();
  const levels = filter.difficulties ?? [];
  const slots = filter.mealSlots ?? [];
  const candidates = catalog.filter((r: MealDetail): boolean => (!query || r.name.toLowerCase().includes(query) ||
    r.ingredients.some((part: RecipeIngredient): boolean => part.name.toLowerCase().includes(query)) ||
    (r.extraIngredientNames ?? []).some((name: string): boolean => name.toLowerCase().includes(query))) &&
    (!filter.category || r.category === filter.category) && (!levels.length || levels.includes(r.difficulty)) &&
    (!slots.length || r.mealSlots.some((slot: string): boolean => slots.includes(slot))) &&
    (!filter.favoriteOnly || favorites.includes(r.id)));
  return findRecipes(candidates, filter.ingredients ?? [], filter.maxMinutes ?? 0);
}

export function setFavorite(journal: Journal, recipeId: string, favorite: boolean): void {
  if (!recipeId.trim()) { throw new Error('请选择菜谱'); }
  if (favorite && !journal.favorites.includes(recipeId)) { journal.favorites.push(recipeId); }
  else if (!favorite) { journal.favorites = journal.favorites.filter((id: string): boolean => id !== recipeId); }
}
