'use strict';

const assert = require('node:assert/strict');

const storage = new Map();
const pageDefinitions = [];
const toasts = [];
let failWrites = false;
let writeCalls = 0;

function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }

global.wx = {
  getStorageSync: function (key) { return storage.has(key) ? clone(storage.get(key)) : ''; },
  setStorageSync: function (key, value) {
    writeCalls += 1;
    if (failWrites) { throw new Error('injected storage write failure'); }
    storage.set(key, clone(value));
  },
  removeStorageSync: function (key) { storage.delete(key); },
  showToast: function (options) { toasts.push(options); },
  switchTab: function () {},
  navigateBack: function () {},
};
global.Page = function (definition) { pageDefinitions.push(definition); };

const journalApi = require('../utils/journal');
const state = require('../utils/state');
const cooking = require('../utils/cooking');
require('../pages/done/index');
const doneDefinition = pageDefinitions[0];

function makePage(definition) {
  const page = Object.create(definition);
  page.data = clone(definition.data);
  page.setData = function (values) {
    Object.keys(values).forEach(function (key) { page.data[key] = values[key]; });
  };
  return page;
}

function resetStore() {
  storage.clear();
  toasts.length = 0;
  failWrites = false;
  writeCalls = 0;
}

function fixedDate(iso, action) {
  const RealDate = global.Date;
  class FixedDate extends RealDate {
    constructor() {
      if (arguments.length) { super(...arguments); }
      else { super(iso); }
    }
  }
  FixedDate.now = function () { return new RealDate(iso).getTime(); };
  global.Date = FixedDate;
  try { return action(); }
  finally { global.Date = RealDate; }
}

function recipe(id, steps) {
  return { id: id, name: id + ' 菜', category: '主食', difficulty: 'easy', mealSlots: ['dinner'],
    servings: 1, timeMinutes: 20, ingredients: [{ name: id + ' 食材', quantity: 1, unit: '份' }],
    steps: steps || ['准备', '完成'], source: 'test' };
}

function makeMeal(day) {
  const meal = cooking.newMeal(day, 'dinner');
  cooking.applySelections(meal, [recipe('wave5-meal')], [{ recipeId: 'wave5-meal', servings: 1 }]);
  return meal;
}

function buyAll(meal) { meal.bought = meal.items.map(function (item) { return item.key; }); }

function seed(journal) {
  const result = state.writeJournal(journal);
  assert.equal(result.ok, true, result.error && result.error.message);
}

function savedJournal() {
  const result = state.readJournal();
  assert.equal(result.error, null, result.error && result.error.message);
  return result.journal;
}

function testStartGateAndResume() {
  fixedDate('2026-12-21T12:00:00', function () {
    let meal = makeMeal('2026-12-21');
    assert.throws(function () { cooking.startCooking(meal); }, /买齐采购清单/);
    assert.equal(meal.phase, 'list', '缺料时仍停留在采购阶段');

    meal.bought = ['["不是清单里的食材","份"]'];
    assert.throws(function () { cooking.startCooking(meal); }, /采购状态无效/);
    assert.equal(meal.phase, 'list', '损坏 bought key 不得改变阶段');

    buyAll(meal);
    cooking.startCooking(meal);
    meal.step = 1;
    const duplicate = cooking.startCooking(meal);
    assert.strictEqual(duplicate, meal, '重复开始返回同一餐对象');
    assert.equal(meal.phase, 'cook');
    assert.equal(meal.step, 1, '重复开始保留当前步骤');

    const journal = journalApi.newJournal();
    journal.meals.push(meal);
    const resumed = cooking.resumeMeal(journal, '2026-12-21');
    assert.strictEqual(resumed, meal, '恢复入口找到同一餐');
    assert.equal(resumed.step, 1, '恢复入口保留已保存步骤');

    const future = makeMeal('2026-12-22');
    buyAll(future);
    assert.throws(function () { cooking.startCooking(future); }, /还未到安排日期/);
    assert.equal(future.phase, 'list', '未来餐食不能提前进入烹饪');
    future.phase = 'cook';
    future.step = future.cards[0].steps.length - 1;
    const futureJournal = journalApi.newJournal();
    futureJournal.meals.push(future);
    assert.throws(function () { cooking.finishMeal(futureJournal, future.id, {}); }, /还未到安排日期/);
  });
  console.log('[PASS] startCooking 采购门禁、损坏 bought key、未来日、重复开始与恢复状态');
}

function testDoneOptionalIdempotencyAndFailureRetention() {
  resetStore();
  const immediateTimeout = global.setTimeout;
  global.setTimeout = function (callback) { callback(); return 1; };
  try {
    fixedDate('2026-12-21T12:00:00', function () {
      let journal = journalApi.newJournal();
      const meal = makeMeal('2026-12-20');
      buyAll(meal);
      cooking.startCooking(meal);
      meal.step = meal.cards[0].steps.length - 1;
      journal.meals.push(meal);
      seed(journal);

      const page = makePage(doneDefinition);
      page.onLoad({ mealId: meal.id });
      page.onShow();
      assert.equal(page.data.canComplete, true, '空评分和空分钟仍可完成');
      const writesBefore = writeCalls;
      page.submit();
      let saved = savedJournal();
      let log = saved.local.cooking.find(function (row) { return row.mealId === meal.id; });
      assert.ok(log);
      assert.equal(log.rating, undefined);
      assert.equal(log.actualMinutes, undefined);
      const logId = log.id;
      const writesAfter = writeCalls;
      assert.ok(writesAfter > writesBefore);

      page.submit();
      saved = savedJournal();
      log = saved.local.cooking.find(function (row) { return row.mealId === meal.id; });
      assert.equal(log.id, logId, '同 mealId 重复提交复用同一记录');
      assert.equal(saved.local.cooking.filter(function (row) { return row.mealId === meal.id; }).length, 1);
      assert.equal(writeCalls, writesAfter, '已完成餐食再次提交不写新记录');

      resetStore();
      journal = journalApi.newJournal();
      const failedMeal = makeMeal('2026-12-20');
      buyAll(failedMeal);
      cooking.startCooking(failedMeal);
      failedMeal.step = failedMeal.cards[0].steps.length - 1;
      journal.meals.push(failedMeal);
      seed(journal);
      const failedPage = makePage(doneDefinition);
      failedPage.onLoad({ mealId: failedMeal.id });
      failedPage.onShow();
      failedPage.setData({ rating: 4, minutes: '25' });
      failWrites = true;
      failedPage.submit();
      failWrites = false;
      assert.equal(failedPage.data.rating, 4, '写失败保留评分输入');
      assert.equal(failedPage.data.minutes, '25', '写失败保留分钟输入');
      assert.match(failedPage.data.formError, /保存/);
      saved = savedJournal();
      assert.equal(saved.meals[0].phase, 'cook', '写失败保留原餐阶段');
      assert.equal(saved.local.cooking.length, 0, '写失败不留下半条烹饪记录');
    });
  } finally {
    global.setTimeout = immediateTimeout;
  }
  console.log('[PASS] 完成页空回顾可完成、同 mealId 幂等及失败留值');
}

testStartGateAndResume();
testDoneOptionalIdempotencyAndFailureRetention();
