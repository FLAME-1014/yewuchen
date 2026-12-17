import { CatalogRecipe, RecipeIngredient, hasText } from '../data/Recipes';

export interface ImportedRecipeIngredient {
  raw?: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  pending: boolean;
  reason?: string;
}

export interface ImportedRecipeStep { text: string; section: string | null; }

export interface ImportedRecipeSource {
  url: string;
  site: string;
  title: string;
  via: string;
  publishedAt: string | null;
}

export interface ImportedRecipeDraft {
  name: string;
  category: string | null;
  difficulty: string | null;
  mealSlots: string[];
  servings: number | null;
  servingsText: string | null;
  timeMinutes: number | null;
  ingredients: ImportedRecipeIngredient[];
  steps: ImportedRecipeStep[];
  source: ImportedRecipeSource;
  pendingFields: string[];
  notes: string[];
}

export interface ImportedDraftResponse { draft: ImportedRecipeDraft; }

export interface PrivateRecipeIngredient {
  name: string;
  quantity: number | null;
  unit: string | null;
  pending: boolean;
  raw?: string;
  reason?: string;
}

export interface PrivateRecipeStep { text: string; section: string | null; }

export interface PrivateRecipeSource {
  url: string | null;
  site: string | null;
  title: string | null;
  via: string | null;
  publishedAt: string | null;
}

export interface PrivateRecipeInput {
  name: string;
  category: string | null;
  difficulty: string | null;
  mealSlots: string[];
  servings: number | null;
  timeMinutes: number | null;
  ingredients: PrivateRecipeIngredient[];
  steps: PrivateRecipeStep[];
  source: PrivateRecipeSource | null;
}

export interface PrivateRecipePhotoInfo { mime: string; bytes: number; updatedAt: string; }

export interface PrivateRecipeRecord extends PrivateRecipeInput {
  id: string;
  photo: PrivateRecipePhotoInfo | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeImportEdits {
  name?: string;
  category?: string | null;
  difficulty?: string | null;
  mealSlots?: string[];
  servings?: number | null;
  timeMinutes?: number | null;
  ingredients?: ImportedRecipeIngredient[];
  steps?: ImportedRecipeStep[];
}

export interface PrivateRecipePatch {
  name?: string;
  category?: string | null;
  difficulty?: string | null;
  mealSlots?: string[];
  servings?: number | null;
  timeMinutes?: number | null;
  ingredients?: PrivateRecipeIngredient[];
  steps?: PrivateRecipeStep[];
  source?: PrivateRecipeSource | null;
}

function isRecord(value: Object | null): boolean { return value !== null && typeof value === 'object' && !Array.isArray(value); }

function isNullableText(value: string | null): boolean { return value === null || typeof value === 'string'; }

function isNullablePositiveNumber(value: number | null): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0);
}

function validDifficulty(value: string | null): boolean {
  return value === null || value === 'easy' || value === 'medium' || value === 'hard';
}

function validMealSlot(value: string): boolean {
  return value === 'breakfast' || value === 'lunch' || value === 'dinner';
}

function validImportedIngredient(row: ImportedRecipeIngredient): boolean {
  return isRecord(row) && hasText(row.name) && isNullablePositiveNumber(row.quantity) && isNullableText(row.unit) &&
    typeof row.pending === 'boolean' && (row.pending ? row.quantity === null : row.quantity !== null) &&
    (row.raw === undefined || typeof row.raw === 'string') && (row.reason === undefined || typeof row.reason === 'string');
}

function validImportedStep(step: ImportedRecipeStep): boolean {
  return isRecord(step) && hasText(step.text) && isNullableText(step.section);
}

export function validImportedDraft(draft: ImportedRecipeDraft): boolean {
  return isRecord(draft) && hasText(draft.name) && isNullableText(draft.category) && isNullableText(draft.difficulty) &&
    validDifficulty(draft.difficulty) && Array.isArray(draft.mealSlots) && draft.mealSlots.every(validMealSlot) &&
    new Set<string>(draft.mealSlots).size === draft.mealSlots.length &&
    (draft.servings === null || (Number.isInteger(draft.servings) && draft.servings >= 1 && draft.servings <= 12)) &&
    isNullableText(draft.servingsText) &&
    (draft.timeMinutes === null || (Number.isInteger(draft.timeMinutes) && draft.timeMinutes >= 1 && draft.timeMinutes <= 600)) &&
    Array.isArray(draft.ingredients) &&
    draft.ingredients.length > 0 && draft.ingredients.every(validImportedIngredient) && Array.isArray(draft.steps) &&
    draft.steps.every(validImportedStep) && isRecord(draft.source) && hasText(draft.source.url) &&
    hasText(draft.source.site) && typeof draft.source.title === 'string' && typeof draft.source.via === 'string' &&
    isNullableText(draft.source.publishedAt) && Array.isArray(draft.pendingFields) &&
    draft.pendingFields.every((field: string): boolean => typeof field === 'string') && Array.isArray(draft.notes) &&
    draft.notes.every((note: string): boolean => typeof note === 'string');
}

export function readImportedDraft(text: string): ImportedRecipeDraft {
  const response = JSON.parse(text) as ImportedDraftResponse;
  if (!response || !validImportedDraft(response.draft)) { throw new Error('导入的菜谱草稿格式无效'); }
  return response.draft;
}

export function editImportedDraft(draft: ImportedRecipeDraft, edits: RecipeImportEdits): ImportedRecipeDraft {
  const difficulty = edits.difficulty === undefined ? draft.difficulty : edits.difficulty;
  const mealSlots = (edits.mealSlots ?? draft.mealSlots).slice();
  const servings = edits.servings === undefined ? draft.servings : edits.servings;
  const timeMinutes = edits.timeMinutes === undefined ? draft.timeMinutes : edits.timeMinutes;
  const ingredients = (edits.ingredients ?? draft.ingredients).map((row: ImportedRecipeIngredient): ImportedRecipeIngredient => {
    return { raw: row.raw, name: row.name, quantity: row.quantity, unit: row.unit, pending: row.pending,
      reason: row.pending ? row.reason : undefined };
  });
  const steps = (edits.steps ?? draft.steps).map((step: ImportedRecipeStep): ImportedRecipeStep => {
    return { text: step.text, section: step.section };
  });
  const pendingFields = new Set<string>();
  for (const field of draft.pendingFields) {
    if (field === 'difficulty' && difficulty !== null) { continue; }
    if (field === 'mealSlots' && mealSlots.length > 0) { continue; }
    if (field === 'servings' && servings !== null) { continue; }
    if (field === 'timeMinutes' && timeMinutes !== null) { continue; }
    if (field === 'steps' && steps.length > 0) { continue; }
    pendingFields.add(field);
  }
  if (difficulty === null) { pendingFields.add('difficulty'); }
  if (mealSlots.length === 0) { pendingFields.add('mealSlots'); }
  if (servings === null) { pendingFields.add('servings'); }
  if (timeMinutes === null) { pendingFields.add('timeMinutes'); }
  if (steps.length === 0) { pendingFields.add('steps'); }
  const notes = draft.notes.filter((note: string): boolean => !/^\d+ 项配料用量待确认/.test(note));
  const pendingIngredientCount = ingredients.filter((row: ImportedRecipeIngredient): boolean => row.pending).length;
  if (pendingIngredientCount > 0) { notes.unshift(`${pendingIngredientCount} 项配料用量待确认（请逐项确认）`); }
  const result: ImportedRecipeDraft = {
    name: edits.name === undefined ? draft.name : edits.name,
    category: edits.category === undefined ? draft.category : edits.category,
    difficulty: difficulty,
    mealSlots: mealSlots,
    servings: servings,
    servingsText: draft.servingsText,
    timeMinutes: timeMinutes,
    ingredients: ingredients,
    steps: steps,
    source: { url: draft.source.url, site: draft.source.site, title: draft.source.title, via: draft.source.via,
      publishedAt: draft.source.publishedAt },
    pendingFields: Array.from(pendingFields), notes: notes
  };
  if (!validImportedDraft(result)) { throw new Error('请核对菜名、配料和步骤'); }
  return result;
}

// Call only from the user's explicit confirmation action. Pending values and source provenance remain intact.
export function confirmedPrivateRecipeInput(draft: ImportedRecipeDraft): PrivateRecipeInput {
  if (!validImportedDraft(draft)) { throw new Error('导入的菜谱草稿格式无效'); }
  return {
    name: draft.name.trim(), category: draft.category?.trim() || null, difficulty: draft.difficulty,
    mealSlots: draft.mealSlots.slice(), servings: draft.servings, timeMinutes: draft.timeMinutes,
    ingredients: draft.ingredients.map((row: ImportedRecipeIngredient): PrivateRecipeIngredient => {
      return { name: row.name.trim(), quantity: row.quantity, unit: row.unit?.trim() || null, pending: row.pending,
        raw: row.raw, reason: row.reason };
    }),
    steps: draft.steps.map((step: ImportedRecipeStep): PrivateRecipeStep => { return { text: step.text.trim(), section: step.section }; }),
    source: { url: draft.source.url, site: draft.source.site, title: draft.source.title, via: draft.source.via,
      publishedAt: draft.source.publishedAt }
  };
}

export function privateShoppingIssue(recipe: PrivateRecipeInput): string {
  if (recipe.servings === null) { return '缺少基准份数，暂不可采购'; }
  if (!recipe.ingredients.length || recipe.ingredients.some((item: PrivateRecipeIngredient): boolean =>
    item.pending || item.quantity === null || item.quantity <= 0 || !item.unit?.trim())) {
    return '有待确认用量，请先补齐数量和单位';
  }
  return '';
}

export function privateRecipeToCatalog(recipe: PrivateRecipeRecord): CatalogRecipe {
  const ingredients: RecipeIngredient[] = [];
  for (const part of recipe.ingredients) {
    if (part.quantity === null || part.unit === null || part.pending) { throw new Error('待确认用量不能加入普通菜谱目录'); }
    ingredients.push({ name: part.name, quantity: part.quantity, unit: part.unit });
  }
  if (recipe.servings === null || recipe.timeMinutes === null || recipe.difficulty === null || !recipe.category ||
    recipe.mealSlots.length === 0) { throw new Error('待确认字段不能加入普通菜谱目录'); }
  return { id: recipe.id, name: recipe.name, category: recipe.category, difficulty: recipe.difficulty,
    mealSlots: recipe.mealSlots.slice(), servings: recipe.servings, timeMinutes: recipe.timeMinutes,
    ingredients: ingredients, steps: recipe.steps.map((step: PrivateRecipeStep): string => step.text), source: '个人菜谱' };
}
