'use strict';

/**
 * 采购清单计算的纯函数，服务端与样例生成共用同一份规则。
 *
 * 两种请求口径：
 * - recipeIds：首轮兼容口径，每个 ID 只计一次，按菜谱基准份数（servings）原量；
 * - selections：[{recipeId, servings}]，按 目标份数 / 基准份数 缩放后再合计。
 *
 * 合并规则：同名同单位（name+unit）相加并合并为一行，跨单位不合计；
 * 行顺序按物料首次出现的顺序（与首轮交付一致，App 已按此渲染）。
 * 缩放结果保留两位小数，整数不带小数点（2 × 2 = 4，不是 4.00）。
 */

/** 目标份数上限：一人食场景 1–12 份，防止手误把一份算成一百份。 */
const MAX_SERVINGS = 12;
const MAX_PRIVATE_SELECTIONS = 100;

/** 私有菜谱能否直接参与采购：份数、配料、待确认标记都得是可确定的状态。 */
function privateRecipeProblem(recipe) {
  if (!Number.isInteger(recipe.servings) || recipe.servings < 1) return '没有基准份数';
  if (!Array.isArray(recipe.ingredients) || recipe.ingredients.length === 0) return '没有配料';
  if (recipe.ingredients.some(item => item.pending === true)) return '含待确认配料';
  if (recipe.ingredients.some(item => typeof item.name !== 'string' || !item.name
    || typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || item.quantity <= 0
    || typeof item.unit !== 'string' || !item.unit)) {
    return '配料缺少数量或单位';
  }
  return null;
}

/**
 * 归一化 privateSelections（当前账号的私有菜谱）。id 与所有权由调用方先校验（不属于本人先 404），
 * 这里只做形状、份数与「能否采购」的检查；任何一条不可采购就整单 400，不生成部分结果。
 */
function normalizePrivateSelections(privateSelections, privateById) {
  const shapeError = 'privateSelections 须为 {recipeId, servings} 数组，recipeId 须属于当前账号、servings 须为 1 到 12 的整数';
  if (!Array.isArray(privateSelections)) return { error: shapeError };
  if (privateSelections.length > MAX_PRIVATE_SELECTIONS) {
    return { error: 'privateSelections 最多 ' + MAX_PRIVATE_SELECTIONS + ' 条' };
  }
  const merged = new Map();
  const order = [];
  for (const item of privateSelections) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { error: shapeError };
    const { recipeId, servings } = item;
    if (typeof recipeId !== 'string' || !privateById.has(recipeId)) return { error: shapeError };
    if (!Number.isInteger(servings) || servings < 1 || servings > MAX_SERVINGS) return { error: shapeError };
    if (!merged.has(recipeId)) {
      merged.set(recipeId, servings);
      order.push(recipeId);
    } else {
      merged.set(recipeId, merged.get(recipeId) + servings);
    }
  }
  for (const recipeId of order) {
    const recipe = privateById.get(recipeId);
    const problem = privateRecipeProblem(recipe);
    if (problem) {
      return { error: '私有菜谱 ' + recipeId + ' 不能用于采购：' + problem, recipeId };
    }
  }
  return {
    entries: order.map(recipeId => ({
      recipeId,
      servings: merged.get(recipeId),
      baseServings: privateById.get(recipeId).servings,
    })),
  };
}

/**
 * 归一化 selections。成功返回 { entries }，失败返回 { error }（值为给 App 的中文说明）。
 * entries = [{ recipeId, servings, baseServings }]，同一 recipeId 出现多次时份数相加（按首次出现顺序）。
 */
function normalizeSelections(selections, recipesById) {
  if (!Array.isArray(selections)) {
    return { error: 'selections 须为 {recipeId, servings} 数组，recipeId 须已知、servings 须为 1 到 12 的整数' };
  }
  const merged = new Map();
  const order = [];
  for (const item of selections) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { error: 'selections 须为 {recipeId, servings} 数组，recipeId 须已知、servings 须为 1 到 12 的整数' };
    }
    const recipeId = item.recipeId;
    const servings = item.servings;
    if (typeof recipeId !== 'string' || !recipesById.has(recipeId)) {
      return { error: 'selections 须为 {recipeId, servings} 数组，recipeId 须已知、servings 须为 1 到 12 的整数' };
    }
    if (!Number.isInteger(servings) || servings < 1 || servings > MAX_SERVINGS) {
      return { error: 'selections 须为 {recipeId, servings} 数组，recipeId 须已知、servings 须为 1 到 12 的整数' };
    }
    if (!merged.has(recipeId)) {
      merged.set(recipeId, servings);
      order.push(recipeId);
    } else {
      merged.set(recipeId, merged.get(recipeId) + servings);
    }
  }
  return {
    entries: order.map(recipeId => ({
      recipeId,
      servings: merged.get(recipeId),
      baseServings: recipesById.get(recipeId).servings,
    })),
  };
}

/** 首轮兼容口径：recipeIds 每个只计一次、按基准份数换算成 entries。调用方已保证 ID 已知。 */
function entriesFromRecipeIds(recipeIds, recipesById) {
  const entries = [];
  const seen = new Set();
  for (const recipeId of recipeIds) {
    if (seen.has(recipeId)) continue;
    seen.add(recipeId);
    entries.push({ recipeId, servings: recipesById.get(recipeId).servings, baseServings: recipesById.get(recipeId).servings });
  }
  return entries;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/** 按 entries 算物料：每行 = 配方用量 × (目标份数 / 基准份数)，再同名同单位合并。 */
function buildItems(recipesById, entries) {
  const totals = new Map();
  for (const entry of entries) {
    const recipe = recipesById.get(entry.recipeId);
    const ratio = entry.servings / recipe.servings;
    for (const ingredient of recipe.ingredients) {
      const quantity = round2(ingredient.quantity * ratio);
      const key = JSON.stringify([ingredient.name, ingredient.unit]);
      if (totals.has(key)) totals.get(key).quantity = round2(totals.get(key).quantity + quantity);
      else totals.set(key, { name: ingredient.name, quantity, unit: ingredient.unit });
    }
  }
  return [...totals.values()];
}

function shoppingResult(recipesById, entries) {
  const result = { items: buildItems(recipesById, entries) };
  const notes = [];
  for (const { recipeId, servings, baseServings } of entries) {
    const recipe = recipesById.get(recipeId);
    if (recipe.ingredientNotes?.length) {
      notes.push({ recipeId, name: recipe.name, servings, baseServings, notes: recipe.ingredientNotes });
    }
  }
  if (notes.length) result.ingredientNotes = notes;
  return result;
}

module.exports = {
  shoppingResult,
  MAX_SERVINGS,
  MAX_PRIVATE_SELECTIONS,
  normalizeSelections,
  normalizePrivateSelections,
  entriesFromRecipeIds,
  buildItems,
};
