'use strict';

/**
 * 按食材发现菜谱的纯函数，服务端与样例生成共用同一份规则。
 *
 * 用户提交的 ingredient 视为“家里已有”。对每道菜：
 * - matched = 配方食材里已有的部分，按配方顺序列名；
 * - missing = 配方食材里还缺的部分，按配方顺序列名；
 * - 有食材筛选时，至少命中一种才进候选；无食材时返回全部。
 * 排序：有食材时食材已齐（缺 0 种）优先 → 缺少种数少 → 用时短 → 稳定 ID 字典序；
 *       无食材时只按用时短 → 稳定 ID 字典序（缺料数无意义，跳过）。
 * maxMinutes 为可选上限，只保留 timeMinutes <= maxMinutes。
 *
 * 浏览筛选（与 ingredient 正交，先缩候选再做匹配）：
 * - difficulty 可重复，取 easy/medium/hard；同一参数内“或”；
 * - mealSlot 可重复，取 breakfast/lunch/dinner；菜谱的 mealSlots 里含任一即命中；
 * - 两个筛选项之间是“且”。筛选不改变匹配口径与排序规则。
 */

const DIFFICULTIES = ['easy', 'medium', 'hard'];
const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner'];

/** 归一化并校验一组筛选值。未知值返回 { error }，成功返回 { values }（去重、按允许顺序）。 */
function parseFilters(values, allowed, label) {
  const wanted = [];
  for (const raw of values || []) {
    const value = String(raw).trim();
    if (!allowed.includes(value)) return { error: label + ' 须为 ' + allowed.join('、') + ' 之一' };
    if (!wanted.includes(value)) wanted.push(value);
  }
  return { values: allowed.filter(value => wanted.includes(value)) };
}

function normalizeTerms(terms) {
  const seen = new Set();
  const result = [];
  for (const term of terms || []) {
    const name = String(term).trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    result.push(name);
  }
  return result;
}

function ingredientNames(recipe) {
  return [...new Set(recipe.ingredients.map(ingredient => ingredient.name).concat(recipe.extraIngredientNames || []))];
}

function compareRows(a, b) {
  if (a.missing.length !== b.missing.length) return a.missing.length - b.missing.length;
  if (a.timeMinutes !== b.timeMinutes) return a.timeMinutes - b.timeMinutes;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * @param {Array} recipes 内容源 recipes
 * @param {{ingredients?: string[], maxMinutes?: number|null, difficulties?: string[], mealSlots?: string[]}} options
 */
function discover(recipes, options) {
  const opts = options || {};
  const have = normalizeTerms(opts.ingredients);
  const limit = Number.isInteger(opts.maxMinutes) ? opts.maxMinutes : null;
  const difficulties = Array.isArray(opts.difficulties) ? opts.difficulties : [];
  const mealSlots = Array.isArray(opts.mealSlots) ? opts.mealSlots : [];
  const withTerms = have.length > 0;
  const rows = [];
  for (const recipe of recipes) {
    if (limit !== null && recipe.timeMinutes > limit) continue;
    if (difficulties.length && !difficulties.includes(recipe.difficulty)) continue;
    if (mealSlots.length && !(recipe.mealSlots || []).some(slot => mealSlots.includes(slot))) continue;
    const names = ingredientNames(recipe);
    const matched = withTerms ? names.filter(name => have.includes(name)) : [];
    const missing = withTerms ? names.filter(name => !have.includes(name)) : [];
    if (withTerms && matched.length === 0) continue;
    rows.push({
      id: recipe.id,
      name: recipe.name,
      category: recipe.category,
      difficulty: recipe.difficulty,
      mealSlots: recipe.mealSlots,
      timeMinutes: recipe.timeMinutes,
      matched,
      missing,
      ready: withTerms && missing.length === 0,
    });
  }
  if (withTerms) rows.sort(compareRows);
  else rows.sort((a, b) => a.timeMinutes - b.timeMinutes || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    ingredients: have,
    maxMinutes: limit,
    difficulties,
    mealSlots,
    count: rows.length,
    recipes: rows,
  };
}

module.exports = { discover, ingredientNames, normalizeTerms, parseFilters, DIFFICULTIES, MEAL_SLOTS };
