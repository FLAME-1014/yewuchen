'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const storage = new Map();
const toastMessages = [];
let failWrites = false;
let failReads = false;
let writeCalls = 0;

global.wx = {
  getStorageSync: function (key) {
    if (failReads) throw new Error('injected storage read failure');
    return storage.has(key) ? clone(storage.get(key)) : '';
  },
  setStorageSync: function (key, value) {
    writeCalls += 1;
    if (failWrites) throw new Error('injected storage failure');
    storage.set(key, clone(value));
  },
  removeStorageSync: function (key) { storage.delete(key); },
  showToast: function (options) { toastMessages.push(options); },
};

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function pass(label) { console.log('[PASS] ' + label); }

function loadModules() {
  const modulePaths = [
    '../utils/storage', '../utils/state', '../utils/journal', '../utils/catalog',
    '../utils/shopping', '../utils/cooking', '../utils/trends',
  ];
  modulePaths.forEach(function (modulePath) {
    const resolved = require.resolve(modulePath);
    delete require.cache[resolved];
  });
  return {
    storage: require('../utils/storage'),
    state: require('../utils/state'),
    journal: require('../utils/journal'),
    catalog: require('../utils/catalog'),
    shopping: require('../utils/shopping'),
    cooking: require('../utils/cooking'),
    trends: require('../utils/trends'),
  };
}

function updateMeal(stateApi, meal) {
  const result = stateApi.updateJournal(function (journal) {
    const index = journal.meals.findIndex(function (item) { return item.id === meal.id; });
    if (index < 0) journal.meals.push(meal);
    else journal.meals[index] = meal;
    return journal;
  });
  assert.equal(result.ok, true, result.error && result.error.message);
  return result.journal;
}

function run() {
  const DAY = '2026-12-20';
  let modules = loadModules();
  const initial = modules.journal.newJournal();
  const initialWrite = modules.state.writeJournal(initial);
  assert.equal(initialWrite.ok, true, initialWrite.error && initialWrite.error.message);

  const beforeFailure = modules.state.readJournal().journal;
  const mainKey = 'flame.wx.journal.v3';
  const storedBeforeFailure = clone(storage.get(mainKey));
  failWrites = true;
  const failedUpdate = modules.state.updateJournal(function (journal) {
    journal.local.waterGoalMl += 250;
    return journal;
  });
  failWrites = false;
  assert.equal(failedUpdate.ok, false, '写库失败应返回 ok:false');
  assert.deepEqual(failedUpdate.journal, beforeFailure, '失败结果应保留旧库对象');
  assert.deepEqual(storage.get(mainKey), storedBeforeFailure, '失败后持久化主库必须保持原值');
  pass('注入 setStorageSync 失败后旧库保持不变');

  let appDefinition;
  global.App = function (definition) { appDefinition = definition; };
  delete require.cache[require.resolve('../app')];
  require('../app');
  const writesBeforeLaunch = writeCalls;
  const toastsBeforeLaunch = toastMessages.length;
  failReads = true;
  appDefinition.onLaunch.call(appDefinition);
  failReads = false;
  assert.equal(appDefinition.globalData.storageError.code, 'read-failed', '启动时应公开存储读取错误');
  assert.equal(writeCalls, writesBeforeLaunch, '启动初始化不得写库');
  assert.equal(toastMessages.length, toastsBeforeLaunch + 1, '启动读取失败应提示用户');
  pass('启动读取失败挂到 globalData 并提示，且没有写库');

  const catalog = modules.catalog.loadCatalog();
  assert.ok(catalog.recipes.length >= 3, '集成流程需要至少三道目录菜');
  const recipes = catalog.recipes.slice(0, 3);
  const selections = [
    { recipeId: recipes[0].id, servings: 1 },
    { recipeId: recipes[1].id, servings: 2 },
  ];
  let meal = modules.cooking.newMeal(DAY, 'dinner');
  meal = modules.cooking.applySelections(meal, catalog, selections);
  assert.equal(meal.selections.length, 2);
  assert.deepEqual(meal.selections.map(function (item) { return item.servings; }), [1, 2]);
  assert.ok(meal.items.length > 0, '选择菜品后应生成采购清单');

  const thirdSelection = selections.concat([{ recipeId: recipes[2].id, servings: 1 }]);
  const mealBeforeThirdAttempt = clone(meal);
  let thirdDishRejected = false;
  try {
    const attempted = modules.cooking.applySelections(meal, catalog, thirdSelection);
    thirdDishRejected = attempted === false || attempted == null ||
      (typeof attempted === 'object' && (attempted.ok === false || Boolean(attempted.error))) ||
      JSON.stringify(attempted) === JSON.stringify(mealBeforeThirdAttempt);
  } catch (error) {
    thirdDishRejected = true;
  }
  assert.equal(thirdDishRejected, true, '第三道菜必须被拒绝');
  assert.equal(meal.selections.length, 2, '拒绝第三道菜后原餐单应保持两道菜');
  pass('新建晚餐、选择 2 道菜（1 份与 2 份），第三道菜被拒绝');

  const expectedList = modules.shopping.groceriesForServings(recipes, selections, [], []);
  assert.deepEqual(meal.items, expectedList.items, '餐单清单应与份数合单结果一致');
  assert.equal(new Set(meal.items.map(function (item) { return item.key; })).size, meal.items.length, '相同食材应合单');
  assert.ok(meal.items.some(function (item) { return item.sources.length > 1; }), '至少一个共同食材应记录多个菜品来源');
  let currentJournal = updateMeal(modules.state, meal);
  pass('按 1 份与 2 份合并生成购物清单');

  for (const item of meal.items) {
    meal.bought = modules.shopping.toggleKey(meal.bought, item.key);
    currentJournal = updateMeal(modules.state, meal);
  }
  assert.equal(meal.bought.length, meal.items.length, '每一行都应标记为已买');
  assert.ok(meal.items.every(function (item) { return meal.bought.includes(item.key); }));
  assert.equal(currentJournal.meals[0].bought.length, meal.items.length);
  pass('逐行标记已买，清单全部买齐');

  meal = modules.cooking.startCooking(meal);
  assert.equal(meal.phase, 'cook');
  currentJournal = updateMeal(modules.state, meal);
  for (let step = 0; step < 2; step += 1) {
    meal.step = modules.cooking.nextCookingStep(meal, 1);
    currentJournal = updateMeal(modules.state, meal);
  }
  const savedStep = meal.step;
  assert.ok(savedStep >= 2, '应推进到第 2 步');
  pass('开始烹饪并推进两步');

  modules = loadModules();
  const reopened = modules.state.readJournal();
  assert.equal(reopened.error, null, reopened.error && reopened.error.message);
  const resumed = modules.cooking.resumeMeal(reopened.journal, DAY);
  assert.ok(resumed, '重开后应恢复进行中的餐');
  assert.equal(resumed.id, meal.id);
  assert.equal(resumed.step, savedStep);
  meal = resumed;
  pass('重新 require 后恢复同一餐及步骤游标');

  const completed = modules.cooking.finishMeal(reopened.journal, meal.id, { rating: 5, actualMinutes: 30 });
  assert.ok(completed.log, '首次完成应生成烹饪记录');
  assert.equal(completed.journal.meals.find(function (item) { return item.id === meal.id; }).phase, 'done');
  const completedWrite = modules.state.writeJournal(completed.journal);
  assert.equal(completedWrite.ok, true, completedWrite.error && completedWrite.error.message);

  const journalAfterComplete = modules.state.readJournal().journal;
  const completedAgain = modules.cooking.finishMeal(journalAfterComplete, meal.id, { rating: 5, actualMinutes: 30 });
  const records = completedAgain.journal.local.cooking.filter(function (item) { return item.mealId === meal.id; });
  assert.equal(records.length, 1, '重复完成必须复用同一餐记录');
  const repeatedWrite = modules.state.writeJournal(completedAgain.journal);
  assert.equal(repeatedWrite.ok, true, repeatedWrite.error && repeatedWrite.error.message);
  const journalAfterRepeat = modules.state.readJournal().journal;
  const trend = modules.trends.periodTrend(journalAfterRepeat, DAY, 'week');
  assert.equal(trend.mealsCooked, 1, '统计自炊数应增加 1');
  pass('完成幂等，只保留一条记录，统计自炊 +1');

  console.log('PASS 集成总结：8 项闭环验收通过。');
}

try {
  run();
} catch (error) {
  console.error('[FAIL] 集成测试：' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
}
