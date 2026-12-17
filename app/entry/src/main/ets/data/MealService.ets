import { MealDetail } from './Catalog';
import { http } from '@kit.NetworkKit';
import { CatalogRecipe, MealRecipe, RecipeIngredient, RecipeSelection, hasText, validCatalogMetadata, validDraft } from './Recipes';

interface RecipeResponse { recipes: MealRecipe[]; }
interface ShoppingResponse { items: RecipeIngredient[]; }
interface ShoppingRequest { recipeIds?: string[]; selections?: RecipeSelection[]; }

function validIngredient(row: RecipeIngredient): boolean {
  return !!row && typeof row.name === 'string' && row.name.length > 0 &&
    typeof row.unit === 'string' && row.unit.length > 0 && Number.isFinite(row.quantity) && row.quantity > 0;
}

async function request(port: number, path: string, method: http.RequestMethod, body?: ShoppingRequest): Promise<string> {
  const client = http.createHttp();
  try {
    const options: http.HttpRequestOptions = { method: method, expectDataType: http.HttpDataType.STRING,
      usingCache: false, usingProxy: false, connectTimeout: 3000, readTimeout: 5000 };
    if (body) {
      options.header = { 'Content-Type': 'application/json' };
      options.extraData = JSON.stringify(body);
    }
    const response = await client.request(`http://127.0.0.1:${port}${path}`, options);
    if (response.responseCode !== 200 || typeof response.result !== 'string') {
      throw new Error(`HTTP ${response.responseCode}`);
    }
    return response.result;
  } finally {
    client.destroy();
  }
}

export async function fetchRecipes(port: number): Promise<MealRecipe[]> {
  const payload = JSON.parse(await request(port, '/recipes', http.RequestMethod.GET)) as RecipeResponse;
  if (!Array.isArray(payload.recipes) || !payload.recipes.every((r: MealRecipe): boolean =>
    !!r && typeof r.id === 'string' && r.id.length > 0 && typeof r.name === 'string' &&
      Array.isArray(r.ingredients) && r.ingredients.every(validIngredient))) {
    throw new Error('菜谱数据格式错误');
  }
  return payload.recipes;
}

export async function fetchShoppingList(port: number, ids: string[]): Promise<RecipeIngredient[]> {
  return requestList(port, { recipeIds: ids });
}

export async function fetchPortionedList(port: number, selections: RecipeSelection[]): Promise<RecipeIngredient[]> {
  return requestList(port, { selections: selections });
}

async function requestList(port: number, body: ShoppingRequest): Promise<RecipeIngredient[]> {
  const payload = JSON.parse(await request(port, '/shopping-list', http.RequestMethod.POST, body)) as ShoppingResponse;
  if (!Array.isArray(payload.items) || !payload.items.every(validIngredient)) {
    throw new Error('清单数据格式错误');
  }
  return payload.items;
}

interface RecipeDetailResponse { recipe: MealDetail; }
export async function fetchDetail(port: number, id: string): Promise<MealDetail> {
  const payload = JSON.parse(await request(port, '/recipes/' + encodeURIComponent(id), http.RequestMethod.GET)) as RecipeDetailResponse;
  const recipe = payload.recipe as CatalogRecipe;
  if (!recipe || recipe.id !== id || !validDraft(recipe) || !hasText(recipe.source) || !validCatalogMetadata(recipe, true) ||
    !recipe.ingredients.every(validIngredient)) { throw new Error('菜谱详情无效'); }
  recipe.localPhotoPath = undefined;
  return recipe;
}
