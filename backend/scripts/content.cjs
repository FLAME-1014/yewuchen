#!/usr/bin/env node
/**
 * 菜谱内容维护脚本。内容源是 data/recipes.json，只改它。
 *
 *   node scripts/content.cjs validate   # 校验内容（App 兼容字段、必填项、ID 唯一、保留 ID）
 *   node scripts/content.cjs build      # 校验后生成 backend/dist 与鸿蒙 rawfile 离线包；共享工作区需隔离运行
 *   node scripts/content.cjs check      # 校验并检查离线包是否与内容源同步（发布前用）
 *   node scripts/content.cjs samples    # 由内容源重建列表样例与发现接口固定样例（不动服务）
 *   node scripts/content.cjs archive    # 把当前版本快照到 data/archive/，回退用
 *   node scripts/content.cjs archive --force   # 同版本快照已存在时覆盖
 *
 * 退出码 0 = 通过；1 = 校验失败；2 = 用法错误。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { discover, ingredientNames, DIFFICULTIES, MEAL_SLOTS } = require('../lib/discover.cjs');
const { normalizeSelections, shoppingResult, MAX_SERVINGS } = require('../lib/shopping-list.cjs');

const root = path.join(__dirname, '..');
const dataFile = path.join(root, 'data', 'recipes.json');
const distFile = path.join(root, 'dist', 'recipes.offline.json');
const rawDir = path.resolve(root, '../app/entry/src/main/resources/rawfile');
const appFile = path.join(rawDir, 'recipes.offline.json');
const samplesDir = path.join(root, 'samples');
const archiveDir = path.join(root, 'data', 'archive');

const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
// 路由保留字：/recipes/discover 与 /recipes/import 由固定接口占用，菜谱 ID 不能再叫这两个。
const RESERVED_IDS = ['discover', 'import'];

// 首轮已交付的两道菜：ID、食材名和数量必须保持不变，App 与 qa 都按它写死。
const LOCKED = [
  { id: 'tomato-egg', ingredients: [['番茄', 2, '个'], ['鸡蛋', 2, '个']] },
  { id: 'tomato-tofu-soup', ingredients: [['番茄', 1, '个'], ['豆腐', 1, '块']] },
];

function readContent() {
  return JSON.parse(fs.readFileSync(dataFile, 'utf8'));
}

function validate(content) {
  const errors = [];
  if (!VERSION_PATTERN.test(String(content.contentVersion || ''))) errors.push('contentVersion 须为 x.y.z');
  if (!DATE_PATTERN.test(String(content.updatedAt || ''))) errors.push('updatedAt 须为 YYYY-MM-DD');
  if (!Array.isArray(content.recipes) || content.recipes.length < 14) errors.push('recipes 至少 14 道');
  if (!content.discoverRule || typeof content.discoverRule !== 'object') errors.push('缺 discoverRule 说明');
  if (!content.filterRule || typeof content.filterRule !== 'object') errors.push('缺 filterRule 说明');

  const ids = new Set();
  const live = Array.isArray(content.recipes) ? content.recipes : [];
  const all = live.concat(content.legacyRecipes || []);
  for (const [index, recipe] of all.entries()) {
    const at = 'recipes[' + index + ']' + (recipe && recipe.id ? '(' + recipe.id + ')' : '');
    if (!recipe || typeof recipe !== 'object') { errors.push(at + ' 不是对象'); continue; }
    if (!ID_PATTERN.test(String(recipe.id || ''))) errors.push(at + ' id 须为小写连字符');
    else if (ids.has(recipe.id)) errors.push(at + ' id 重复');
    else if (RESERVED_IDS.includes(recipe.id)) errors.push(at + ' id 与保留路由冲突');
    ids.add(recipe.id);
    if (index < live.length && Number.parseInt(content.contentVersion, 10) >= 2) {
      if (!/^https:\/\//.test(recipe.sourceUrl) || !/^https:\/\//.test(recipe.imageUrl)) errors.push(at + ' 缺原文或图片链接');
      if (!ID_PATTERN.test(recipe.id) || recipe.cover !== `recipe-photos/${recipe.id}.jpg` || !fs.existsSync(path.join(rawDir, recipe.cover))) errors.push(at + ' 缺对应的本地菜图');
      for (const key of ['ingredientNotes', 'extraIngredientNames']) {
        if (recipe[key] !== undefined && !(Array.isArray(recipe[key]) && recipe[key].every(x => typeof x === 'string' && x.trim()))) errors.push(at + ' 无效字段 ' + key);
      }
    }
    if (typeof recipe.name !== 'string' || !recipe.name.trim()) errors.push(at + ' 缺 name');
    if (typeof recipe.category !== 'string' || !recipe.category.trim()) errors.push(at + ' 缺 category');
    if (!Number.isInteger(recipe.servings) || recipe.servings < 1) errors.push(at + ' servings 须为正整数');
    if (!Number.isInteger(recipe.timeMinutes) || recipe.timeMinutes < 1) errors.push(at + ' timeMinutes 须为正整数');
    if (!DIFFICULTIES.includes(recipe.difficulty)) errors.push(at + ' difficulty 须为 ' + DIFFICULTIES.join('/'));
    if (!Array.isArray(recipe.mealSlots) || recipe.mealSlots.length < 1) {
      errors.push(at + ' mealSlots 至少 1 项');
    } else {
      const seenSlots = new Set();
      for (const slot of recipe.mealSlots) {
        if (!MEAL_SLOTS.includes(slot)) errors.push(at + ' mealSlots 含未知餐次 ' + JSON.stringify(slot));
        else if (seenSlots.has(slot)) errors.push(at + ' mealSlots 重复 ' + slot);
        seenSlots.add(slot);
      }
    }
    if (typeof recipe.source !== 'string' || !recipe.source.trim()) errors.push(at + ' 缺 source（内容来源）');

    if (!Array.isArray(recipe.ingredients) || recipe.ingredients.length < 1) {
      errors.push(at + ' ingredients 至少 1 项');
    } else {
      const seen = new Set();
      for (const [i, row] of recipe.ingredients.entries()) {
        const rowAt = at + '.ingredients[' + i + ']';
        if (!row || typeof row !== 'object') { errors.push(rowAt + ' 不是对象'); continue; }
        if (typeof row.name !== 'string' || !row.name.trim()) errors.push(rowAt + ' 缺 name');
        if (typeof row.unit !== 'string' || !row.unit.trim()) errors.push(rowAt + ' 缺 unit');
        if (typeof row.quantity !== 'number' || !Number.isFinite(row.quantity) || row.quantity <= 0) {
          errors.push(rowAt + ' quantity 须为正数');
        }
        const key = row.name + '|' + row.unit;
        if (seen.has(key)) errors.push(rowAt + ' 同名同单位重复');
        seen.add(key);
      }
    }

    if (!Array.isArray(recipe.steps) || recipe.steps.length < 2) errors.push(at + ' steps 至少 2 步');
    else if (!recipe.steps.every(step => typeof step === 'string' && step.trim())) errors.push(at + ' steps 含空步骤');
  }

  for (const lock of LOCKED) {
    const recipe = all.find(item => item && item.id === lock.id);
    if (!recipe) { errors.push('缺少首轮锁定菜谱 ' + lock.id); continue; }
    const got = (recipe.ingredients || []).map(row => [row.name, row.quantity, row.unit]);
    if (JSON.stringify(got) !== JSON.stringify(lock.ingredients)) {
      errors.push(lock.id + ' 食材被改动：' + JSON.stringify(got) + ' 应为 ' + JSON.stringify(lock.ingredients));
    }
  }

  return errors;
}

function ingredientVocabulary(content) {
  const names = new Set();
  for (const recipe of content.recipes) {
    for (const name of ingredientNames(recipe)) names.add(name);
  }
  return [...names].sort();
}

function buildOffline(content) {
  const offline = {
    contentVersion: content.contentVersion,
    updatedAt: content.updatedAt,
    generatedBy: 'backend/scripts/content.cjs',
    note: 'App 离线打包用。字段与 GET /recipes/{id} 一致；discoverRule、filterRule 与 ingredients 供本地按食材找菜和浏览筛选，内容源 data/recipes.json。',
    discoverRule: content.discoverRule,
    filterRule: content.filterRule,
    filters: { difficulty: DIFFICULTIES, mealSlots: MEAL_SLOTS },
    maxServings: MAX_SERVINGS,
    ingredients: ingredientVocabulary(content),
    recipes: content.recipes,
    legacyRecipes: content.legacyRecipes || [],
  };
  return JSON.stringify(offline, null, 2) + '\n';
}

function encodeDiscoverPath(item) {
  const parts = [];
  for (const term of item.ingredients || []) parts.push('ingredient=' + encodeURIComponent(term));
  if (item.maxMinutes !== undefined) parts.push('maxMinutes=' + encodeURIComponent(String(item.maxMinutes)));
  for (const value of item.difficulties || []) parts.push('difficulty=' + encodeURIComponent(value));
  for (const value of item.mealSlots || []) parts.push('mealSlot=' + encodeURIComponent(value));
  return parts.length ? '/recipes/discover?' + parts.join('&') : '/recipes/discover';
}

function writeSamples(content) {
  const indexFile = path.join(samplesDir, 'index.json');
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  const recipesById = new Map(content.recipes.concat(content.legacyRecipes || []).map(recipe => [recipe.id, recipe]));

  const put = (id, request, status, body, note) => {
    const requestFile = id + '.request.json';
    const responseFile = id + '.response.json';
    const reqDoc = { method: request.method, path: request.path };
    if (request.body !== undefined) reqDoc.body = request.body;
    fs.writeFileSync(path.join(samplesDir, requestFile), JSON.stringify(reqDoc, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(samplesDir, responseFile), JSON.stringify({ status, body }, null, 2) + '\n', 'utf8');
    const entry = {
      id,
      method: request.method,
      path: request.path,
      status,
      requestFile,
      responseFile,
      ...(note ? { note } : {}),
    };
    const at = index.samples.findIndex(sample => sample.id === id);
    if (at >= 0) index.samples[at] = { ...index.samples[at], ...entry, ...(note ? { note } : {}) };
    else index.samples.push(entry);
  };
  const get = (id, requestPath, status, body, note) => put(id, { method: 'GET', path: requestPath }, status, body, note);
  const post = (id, body, status, responseBody, note) =>
    put(id, { method: 'POST', path: '/shopping-list', body }, status, responseBody, note);

  // 00 列表：数量随内容扩充变化，字段保持 id/name/ingredients。
  get('00-recipes', '/recipes', 200, {
    recipes: content.recipes.map(recipe => ({ id: recipe.id, name: recipe.name, ingredients: recipe.ingredients })),
  }, '菜谱列表（字段仍为 id/name/ingredients）');

  // 详情样例：字段与 GET /recipes/{id} 一致，含 difficulty 与 mealSlots。
  for (const [id, recipeId, note] of [
    ['12-recipe-detail-tomato-egg', 'tomato-egg', '首轮菜谱详情：份量、食材、有序步骤'],
    ['13-recipe-detail-tomato-tofu-soup', 'tomato-tofu-soup', '首轮菜谱详情'],
    ['14-recipe-detail-garlic-greens', 'garlic-greens', '新增菜谱详情（内容版本 1.1.0）'],
    ['77-recipe-detail-corn-ribs', 'corn-ribs-soup', '在架菜谱：同源配方、原图和离线封面'],
  ]) {
    const recipe = recipesById.get(recipeId);
    if (recipe) get(id, '/recipes/' + recipeId, 200, { recipe }, note);
  }

  const discoverCase = (id, item, note) => {
    get(id, encodeDiscoverPath(item), 200, discover(content.recipes, {
      ingredients: item.ingredients,
      maxMinutes: item.maxMinutes,
      difficulties: item.difficulties,
      mealSlots: item.mealSlots,
    }), note);
  };

  discoverCase('17-discover-browse', { ingredients: [] }, '无食材浏览：按用时、稳定 ID 排序，matched/missing 为空');
  discoverCase('18-discover-full-match', { ingredients: ['番茄', '鸡蛋'] }, '两项都齐的排前；缺一种的按缺数、用时、ID 排');
  discoverCase('19-discover-missing-one', { ingredients: ['番茄', '豆腐'] }, '按配方列出已备和仍缺的食材');
  discoverCase('20-discover-time-cap', { ingredients: ['番茄', '鸡蛋'], maxMinutes: 10 }, '仅保留十分钟内的候选');
  discoverCase('21-discover-zero', { ingredients: ['巧克力'] }, '零结果：不认识的食材名不命中任何菜谱');
  get('22-discover-bad-max-minutes', encodeDiscoverPath({ ingredients: ['番茄'], maxMinutes: 'abc' }), 400,
    { error: 'maxMinutes 须为正整数' }, 'maxMinutes 非整数时返回 400');

  // 浏览筛选：difficulty / mealSlot 可重复，同一参数内取或，两参数之间取且。
  discoverCase('23-discover-filter-easy', { difficulties: ['easy'] },
    '简单菜谱按用时、ID 排');
  discoverCase('24-discover-filter-breakfast', { mealSlots: ['breakfast'] },
    '早餐候选按用时、ID 排');
  discoverCase('25-discover-filter-easy-dinner', { difficulties: ['easy'], mealSlots: ['dinner'] },
    '同时符合简单及晚餐条件');
  discoverCase('26-discover-filter-with-terms', { ingredients: ['番茄', '鸡蛋'], mealSlots: ['breakfast'] },
    '匹配食材并筛选早餐，按缺料数、用时、ID 排');
  get('27-discover-bad-difficulty', encodeDiscoverPath({ difficulties: ['简单'] }), 400,
    { error: 'difficulty 须为 easy、medium、hard 之一' }, 'difficulty 未知取值返回 400');
  get('28-discover-bad-meal-slot', encodeDiscoverPath({ mealSlots: ['supper'] }), 400,
    { error: 'mealSlot 须为 breakfast、lunch、dinner 之一' }, 'mealSlot 未知取值返回 400');

  // 采购清单：selections 按 目标份数 / 基准份数 缩放；旧 recipeIds 口径原样保留。
  const listOf = (entries) => shoppingResult(recipesById, entries);
  const selectionsOf = (selections) => {
    const normalized = normalizeSelections(selections, recipesById);
    if (normalized.error) throw new Error('样例 selections 非法：' + JSON.stringify(selections));
    return normalized.entries;
  };

  post('29-shopping-list-selections', {
    selections: [{ recipeId: 'tomato-egg', servings: 2 }, { recipeId: 'tomato-tofu-soup', servings: 1 }],
  }, 200, listOf(selectionsOf([
    { recipeId: 'tomato-egg', servings: 2 }, { recipeId: 'tomato-tofu-soup', servings: 1 },
  ])), '按份数缩放：番茄 4+1=5 个、鸡蛋 4 个、豆腐 1 块');

  post('30-shopping-list-selections-grams', {
    selections: [{ recipeId: 'garlic-greens', servings: 2 }, { recipeId: 'corn-peas', servings: 1 }],
  }, 200, listOf(selectionsOf([
    { recipeId: 'garlic-greens', servings: 2 }, { recipeId: 'corn-peas', servings: 1 },
  ])), '克/瓣/根按份数放大：上海青 600 克、大蒜 4 瓣、玉米粒 100 克、豌豆 100 克、胡萝卜 1 根');

  post('31-shopping-list-selections-dup', {
    selections: [{ recipeId: 'tomato-egg', servings: 1 }, { recipeId: 'tomato-egg', servings: 1 }],
  }, 200, listOf(selectionsOf([
    { recipeId: 'tomato-egg', servings: 1 }, { recipeId: 'tomato-egg', servings: 1 },
  ])), '同一 recipeId 出现两次：份数相加按 2 份算，番茄 4 个、鸡蛋 4 个');

  post('33-shopping-list-bad-servings', { selections: [{ recipeId: 'tomato-egg', servings: 0 }] }, 400,
    { error: 'selections 须为 {recipeId, servings} 数组，recipeId 须已知、servings 须为 1 到 12 的整数' },
    '份数非 1–12 整数返回 400');

  post('34-shopping-list-both-forms', {
    recipeIds: ['tomato-egg'],
    selections: [{ recipeId: 'tomato-egg', servings: 2 }],
  }, 400, { error: 'recipeIds 与 selections 只能给一个' }, '两种口径同时给返回 400，不猜意图');

  if (recipesById.has('corn-ribs-soup')) {
    const selections = [{ recipeId: 'corn-ribs-soup', servings: 1 }];
    post('78-shopping-list-corn-ribs', { selections }, 200, listOf(selectionsOf(selections)), '精确用量按份缩放，排骨等原方用量附基准份数');
  }
  index.contentVersion = content.contentVersion;
  index.generatedAt = content.updatedAt;
  index.samples.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  fs.writeFileSync(indexFile, JSON.stringify(index, null, 2) + '\n', 'utf8');
  console.log('已重建样例：samples/index.json（' + index.samples.length + ' 条）');
}

function main() {
  const [command, ...flags] = process.argv.slice(2);
  const valid = ['validate', 'build', 'check', 'samples', 'archive'];
  if (!valid.includes(command)) {
    console.error('用法：node scripts/content.cjs <' + valid.join('|') + '>');
    process.exit(2);
  }

  const content = readContent();
  const errors = validate(content);
  if (errors.length) {
    console.error('内容校验失败，共 ' + errors.length + ' 条：');
    for (const error of errors) console.error('  - ' + error);
    process.exit(1);
  }
  console.log('内容校验通过：' + content.contentVersion + '，' + content.recipes.length + ' 道菜');

  if (command === 'validate') return;

  if (command === 'samples') {
    writeSamples(content);
    return;
  }

  if (command === 'build' || command === 'check') {
    const text = buildOffline(content);
    if (command === 'check') {
      if ([distFile, appFile].every(file => fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text)) { console.log('后端和 App 离线包均与内容源一致'); return; }
      console.error('离线包与内容源不一致，跑 npm run content:build 重新生成。');
      process.exit(1);
    }
    fs.mkdirSync(path.dirname(distFile), { recursive: true });
    fs.writeFileSync(distFile, text, 'utf8');
    fs.writeFileSync(appFile, text, 'utf8');
    console.log('已生成 dist/recipes.offline.json（' + content.contentVersion + '）');
    return;
  }

  const target = path.join(archiveDir, 'recipes-' + content.contentVersion + '.json');
  if (fs.existsSync(target) && !flags.includes('--force')) {
    console.error('快照已存在：' + target + '（覆盖加 --force）');
    process.exit(1);
  }
  fs.mkdirSync(archiveDir, { recursive: true });
  fs.copyFileSync(dataFile, target);
  console.log('已快照到 ' + target);
}

main();
