'use strict';

const assert = require('node:assert/strict');
const storage = new Map();
const pageDefinitions = [];
const navigations = [];
const toasts = [];
let writeCalls = 0;
let failWrites = false;
let failReads = false;

function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }

global.wx = {
  getStorageSync: function (key) {
    if (failReads) { throw new Error('injected storage read failure'); }
    return storage.has(key) ? clone(storage.get(key)) : '';
  },
  setStorageSync: function (key, value) {
    writeCalls += 1;
    if (failWrites) { throw new Error('injected storage write failure'); }
    storage.set(key, clone(value));
  },
  removeStorageSync: function (key) { storage.delete(key); },
  showToast: function (options) { toasts.push(options); },
  navigateTo: function (options) { navigations.push({ type: 'push', url: options.url }); },
  switchTab: function (options) { navigations.push({ type: 'tab', url: options.url }); },
  navigateBack: function (options) { navigations.push({ type: 'back', delta: options.delta }); },
};
global.Page = function (definition) { pageDefinitions.push(definition); };

require('../pages/stats/index');
require('../pages/cook/index');
require('../pages/done/index');

const statsDefinition = pageDefinitions[0];
const cookDefinition = pageDefinitions[1];
const doneDefinition = pageDefinitions[2];
const state = require('../utils/state');
const journalApi = require('../utils/journal');
const cooking = require('../utils/cooking');

function makePage(definition) {
  const page = Object.create(definition);
  page.data = clone(definition.data);
  page.setData = function (values) { Object.keys(values).forEach(function (key) { page.data[key] = values[key]; }); };
  return page;
}

function resetStore() {
  storage.clear();
  failWrites = false;
  failReads = false;
  writeCalls = 0;
  navigations.length = 0;
  toasts.length = 0;
}

function seed(journal) {
  const result = state.writeJournal(journal);
  assert.equal(result.ok, true, result.error && result.error.message);
}

function savedJournal() {
  const result = state.readJournal();
  assert.equal(result.error, null, result.error && result.error.message);
  return result.journal;
}

function withFixedDate(iso, action) {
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

function healthEntry(id, day, kind, amount) {
  return { id: id, day: day, kind: kind, amount: amount, label: kind === 'sport' ? '快走' : '',
    start: kind === 'sleep' ? '23:00' : '', end: kind === 'sleep' ? '07:00' : '' };
}

function recipe(id, name, steps) {
  return { id: id, name: name, category: '主食', difficulty: 'easy', mealSlots: ['dinner'], servings: 1, timeMinutes: 20,
    ingredients: [{ name: id + ' 食材', quantity: 1, unit: '份' }], steps: steps, source: 'test' };
}

function addCookedMeal(journal, day, recipes) {
  const meal = cooking.newMeal(day, 'dinner');
  journal.meals.push(meal);
  cooking.applySelections(meal, recipes, recipes.map(function (row) { return { recipeId: row.id, servings: 1 }; }));
  meal.bought = meal.items.map(function (item) { return item.key; });
  cooking.startCooking(meal);
  meal.step = meal.cards.reduce(function (total, card) { return total + card.steps.length; }, 0) - 1;
  cooking.finishMeal(journal, meal.id, {});
  return meal;
}

function addPlannedMeal(journal, day, recipeRow) {
  const meal = cooking.newMeal(day, 'dinner');
  journal.meals.push(meal);
  cooking.applySelections(meal, [recipeRow], [{ recipeId: recipeRow.id, servings: 1 }]);
  return meal;
}

function addCookingMeal(journal, day, recipes, step, boughtAll) {
  const meal = cooking.newMeal(day, 'dinner');
  journal.meals.push(meal);
  cooking.applySelections(meal, recipes, recipes.map(function (row) { return { recipeId: row.id, servings: 1 }; }));
  if (boughtAll) { meal.bought = meal.items.map(function (item) { return item.key; }); }
  cooking.startCooking(meal);
  meal.step = step;
  return meal;
}

function testStatsPeriodsAndFutureBoundaries() {
  resetStore();
  withFixedDate('2024-12-18T12:00:00', function () {
    const journal = journalApi.newJournal();
    journal.entries.push(
      healthEntry('w1', '2024-12-16', 'water', 250), healthEntry('w2', '2024-12-16', 'water', 500),
      healthEntry('w3', '2024-12-17', 'water', 1250), healthEntry('w4', '2024-12-19', 'water', 9000),
      healthEntry('s1', '2024-12-16', 'sleep', 420), healthEntry('s2', '2024-12-17', 'sleep', 540),
      healthEntry('s3', '2024-12-19', 'sleep', 720),
      healthEntry('e1', '2024-12-16', 'sport', 30), healthEntry('e2', '2024-12-17', 'sport', 45),
      healthEntry('e3', '2024-12-19', 'sport', 300)
    );
    const first = recipe('stats-one', '一菜', ['准备', '煎熟']);
    const second = recipe('stats-two', '二菜', ['切配', '下锅', '调味']);
    addCookedMeal(journal, '2024-12-16', [first, second]);
    addCookedMeal(journal, '2024-12-17', [first]);
    addPlannedMeal(journal, '2024-12-19', second);
    seed(journal);

    const page = makePage(statsDefinition);
    page.setData({ period: 'week', anchor: '2024-12-18', metric: 'water' });
    page.refresh();
    assert.equal(page.data.rangeLabel, '12.16 — 12.18', '当前周范围截止今天，不显示未来日期');
    assert.equal(page.data.overviewValue, '1', '饮水显示有记录日均升数');
    assert.equal(page.data.overviewUnit, 'L / 有记录日均');
    assert.equal(page.data.totalValue, '2000', '期间饮水总量保留毫升');
    assert.equal(page.data.activeDays, 2);
    assert.equal(page.data.dailyRows.length, 7);
    const future = page.data.dailyRows.find(function (row) { return row.day === '2024-12-19'; });
    assert.equal(future.value, 0, '未来饮水不进汇总');
    assert.equal(future.disabled, true);
    assert.equal(future.listText, '尚未到');

    page.setData({ metric: 'sleep' });
    page.refresh();
    assert.equal(page.data.overviewValue, '8 小时', '睡眠按有记录日计算平均时长');
    assert.equal(page.data.totalValue, '16.0', '逐日睡眠仍累计展示');
    page.setData({ metric: 'sport' });
    page.refresh();
    assert.equal(page.data.overviewValue, '75');
    assert.equal(page.data.overviewUnit, '分钟累计');
    page.setData({ metric: 'meals' });
    page.refresh();
    assert.equal(page.data.overviewValue, '2', '两道菜的同一餐只计一餐');
    assert.equal(page.data.activeDays, 2);

    const navigationsBefore = navigations.length;
    page.openHistory({ currentTarget: { dataset: { day: '2024-12-17' } } });
    assert.equal(navigations.pop().url, '/pages/history/index?day=2024-12-17');
    page.openHistory({ currentTarget: { dataset: { day: '2024-12-19' } } });
    assert.equal(navigations.length, navigationsBefore, '未来日不进入历史');
  });

  resetStore();
  withFixedDate('2024-03-01T12:00:00', function () {
    const journal = journalApi.newJournal();
    journal.entries.push(healthEntry('feb', '2024-02-29', 'water', 250),
      healthEntry('mar', '2024-03-01', 'water', 500), healthEntry('future', '2024-03-02', 'water', 1200));
    seed(journal);
    const page = makePage(statsDefinition);
    page.setData({ period: 'month', anchor: '2024-02-29', metric: 'water' });
    page.refresh();
    assert.equal(page.data.rangeLabel, '2024 年 02 月');
    assert.equal(page.data.dailyRows.length, 29, '闰年二月包含 29 天');
    assert.equal(page.data.monthCells.filter(function (cell) { return !!cell.day; }).length, 29);
    assert.equal(page.data.totalValue, '250', '月份边界之外与未来记录不计入二月');

    page.setData({ anchor: '2024-03-01' });
    page.refresh();
    assert.equal(page.data.dailyRows.length, 31);
    assert.equal(page.data.totalValue, '500');
    assert.equal(page.data.monthCells.find(function (cell) { return cell.day === '2024-03-02'; }).disabled, true);
    const before = navigations.length;
    page.openHistory({ currentTarget: { dataset: { day: '2024-03-02' } } });
    assert.equal(navigations.length, before);
  });

  resetStore();
  withFixedDate('2025-01-10T12:00:00', function () {
    const journal = journalApi.newJournal();
    journal.entries.push(healthEntry('dec', '2024-12-31', 'sport', 90), healthEntry('jan', '2025-01-01', 'sport', 30));
    seed(journal);
    const page = makePage(statsDefinition);
    page.setData({ period: 'month', anchor: '2025-01-01', metric: 'sport' });
    page.refresh();
    assert.equal(page.data.rangeLabel, '2025 年 01 月');
    assert.equal(page.data.dailyRows.length, 31);
    assert.equal(page.data.totalValue, '30', '跨年汇总不带入上一月记录');
  });
  console.log('[PASS] Stats 周/月四项口径、未来日禁用、逐日路由与月份边界');
}

function testCookingResumeAndPurchaseGate() {
  resetStore();
  const journal = journalApi.newJournal();
  const meal = addCookingMeal(journal, '2024-12-18', [
    recipe('cook-one', '青菜', ['洗净', '切段']),
    recipe('cook-two', '鸡蛋', ['打散', '煎熟', '装盘'])
  ], 2, true);
  seed(journal);

  let page = makePage(cookDefinition);
  page.onLoad({ mealId: meal.id });
  page.onShow();
  assert.equal(page.data.totalSteps, 5, '两道菜步骤平铺成整餐总步数');
  assert.equal(page.data.dishCount, 2);
  assert.equal(page.data.stepIndex, 2, '冷启动读取已保存游标');
  assert.equal(page.data.current.cardName, '鸡蛋');
  assert.equal(page.data.current.dishNumber, 2);
  assert.equal(page.data.current.dishStep, 1);

  page.moveStep({ currentTarget: { dataset: { delta: '1' } } });
  assert.equal(savedJournal().meals.find(function (row) { return row.id === meal.id; }).step, 3);
  page = makePage(cookDefinition);
  page.onLoad({ mealId: meal.id });
  page.onShow();
  assert.equal(page.data.stepIndex, 3, '重新创建页面仍从写入游标恢复');
  assert.equal(page.data.current.text, '煎熟');
  page.finishCooking();
  assert.equal(navigations.length, 0, '剩余步骤未完成时不能进入完成页');
  page.moveStep({ currentTarget: { dataset: { delta: '1' } } });
  page.finishCooking();
  assert.equal(navigations.pop().url, '/pages/done/index?mealId=' + encodeURIComponent(meal.id));

  resetStore();
  const pendingJournal = journalApi.newJournal();
  const pendingMeal = cooking.newMeal('2024-12-18', 'dinner');
  pendingJournal.meals.push(pendingMeal);
  cooking.applySelections(pendingMeal, [recipe('pending-one', '待买菜', ['准备', '完成'])],
    [{ recipeId: 'pending-one', servings: 1 }]);
  seed(pendingJournal);
  const writesBeforeOpen = writeCalls;
  const pendingPage = makePage(cookDefinition);
  pendingPage.onLoad({ mealId: pendingMeal.id });
  pendingPage.onShow();
  assert.equal(pendingPage.data.needsShopping, true);
  assert.equal(pendingPage.data.pendingCount, pendingMeal.items.length);
  assert.equal(pendingPage.data.current, null);
  assert.equal(savedJournal().meals[0].phase, 'list', '待买未清时不写入 cook 状态');
  assert.equal(writeCalls, writesBeforeOpen, '采购未清时不写 Journal');
  pendingPage.openShopping();
  assert.equal(navigations.pop().url, '/pages/shopping/index');
  console.log('[PASS] Cooking 整餐游标冷启动恢复、两菜总步数、未买齐门禁和完成步数门禁');
}

function testDoneValidationIdempotencyAndFailureRetention() {
  resetStore();
  const immediateTimeout = global.setTimeout;
  global.setTimeout = function (callback) { callback(); return 1; };
  try {
    let journal = journalApi.newJournal();
    const optionalMeal = addCookingMeal(journal, '2024-12-18', [recipe('done-optional', '番茄', ['洗净', '出锅'])], 1, true);
    seed(journal);
    let page = makePage(doneDefinition);
    page.onLoad({ mealId: optionalMeal.id });
    page.onShow();
    assert.equal(page.data.canComplete, true);
    const writesBefore = writeCalls;
    page.submit();
    let log = savedJournal().local.cooking.find(function (row) { return row.mealId === optionalMeal.id; });
    assert.ok(log, '评分和实际用时都可留空后完成');
    assert.equal(log.rating, undefined);
    assert.equal(log.actualMinutes, undefined);
    const logId = log.id;
    const writesAfterComplete = writeCalls;
    assert.ok(writesAfterComplete > writesBefore);
    page.submit();
    log = savedJournal().local.cooking.find(function (row) { return row.mealId === optionalMeal.id; });
    assert.equal(log.id, logId, '重复完成仍对应同一条记录');
    assert.equal(savedJournal().local.cooking.filter(function (row) { return row.mealId === optionalMeal.id; }).length, 1);
    assert.equal(writeCalls, writesAfterComplete, '已完成状态再次提交不写第二条记录');

    resetStore();
    journal = journalApi.newJournal();
    const ratedMeal = addCookingMeal(journal, '2024-12-18', [recipe('done-rated', '豆腐', ['切块', '煮熟'])], 1, true);
    seed(journal);
    page = makePage(doneDefinition);
    page.onLoad({ mealId: ratedMeal.id });
    page.onShow();
    let writes = writeCalls;
    page.setData({ rating: 6, minutes: '25' });
    page.submit();
    assert.equal(writeCalls, writes, '非法评分不落库');
    assert.match(page.data.formError, /评分/);
    page.setData({ rating: 5, minutes: '1.5' });
    page.submit();
    assert.equal(writeCalls, writes, '非整数用时不落库');
    assert.match(page.data.formError, /正整数/);
    page.setData({ rating: 5, minutes: '9007199254740992' });
    page.submit();
    assert.equal(writeCalls, writes, '超出安全整数范围的用时不落库');
    page.setData({ rating: 5, minutes: '1441' });
    page.submit();
    const ratedLog = savedJournal().local.cooking.find(function (row) { return row.mealId === ratedMeal.id; });
    assert.equal(ratedLog.rating, 5);
    assert.equal(ratedLog.actualMinutes, 1441, '正整数用时沿用 Harmony 契约，不额外截断到一天');

    resetStore();
    journal = journalApi.newJournal();
    const failureMeal = addCookingMeal(journal, '2024-12-18', [recipe('done-failure', '青椒', ['处理', '炒熟'])], 1, true);
    seed(journal);
    page = makePage(doneDefinition);
    page.onLoad({ mealId: failureMeal.id });
    page.onShow();
    page.setData({ rating: 4, minutes: '25' });
    failWrites = true;
    page.submit();
    failWrites = false;
    assert.equal(page.data.alreadyRecorded, false);
    assert.equal(page.data.rating, 4, '写失败保留评分');
    assert.equal(page.data.minutes, '25', '写失败保留实际用时');
    assert.match(page.data.formError, /保存/);
    assert.equal(savedJournal().meals[0].phase, 'cook', '写失败保留原餐状态');
    assert.equal(savedJournal().local.cooking.length, 0, '写失败不产生半条记录');

    resetStore();
    journal = journalApi.newJournal();
    const incompleteMeal = addCookingMeal(journal, '2024-12-18', [recipe('done-incomplete', '未完成菜', ['准备', '完成'])], 0, true);
    seed(journal);
    page = makePage(doneDefinition);
    page.onLoad({ mealId: incompleteMeal.id });
    page.onShow();
    writes = writeCalls;
    assert.equal(page.data.canComplete, false);
    page.submit();
    assert.equal(writeCalls, writes, '未完成步骤时不能记录餐食');
    assert.match(page.data.notice, /完成全部步骤/);
  } finally {
    global.setTimeout = immediateTimeout;
  }
  console.log('[PASS] Done 评分/用时校验、可选回顾、幂等完成与失败留页');
}

testStatsPeriodsAndFutureBoundaries();
testCookingResumeAndPurchaseGate();
testDoneValidationIdempotencyAndFailureRetention();
