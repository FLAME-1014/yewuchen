'use strict';

const assert = require('node:assert/strict');
const storage = new Map();
const routes = [];
const toastMessages = [];
let failWrites = false;
let writeCalls = 0;
const pageDefinitions = [];

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

global.wx = {
  getStorageSync: function (key) { return storage.has(key) ? clone(storage.get(key)) : ''; },
  setStorageSync: function (key, value) {
    writeCalls += 1;
    if (failWrites) { throw new Error('injected storage write failure'); }
    storage.set(key, clone(value));
  },
  removeStorageSync: function (key) { storage.delete(key); },
  showToast: function (options) { toastMessages.push(options); },
  navigateTo: function (options) { routes.push(options.url); },
};
global.Page = function (definition) { pageDefinitions.push(definition); };

require('../pages/today/index');
require('../pages/history/index');
require('../pages/stats/index');
const todayDefinition = pageDefinitions[0];
const historyDefinition = pageDefinitions[1];
const statsDefinition = pageDefinitions[2];
const journalApi = require('../utils/journal');
const state = require('../utils/state');
const catalog = require('../utils/catalog');

function makePage(definition) {
  const page = Object.create(definition);
  page.data = clone(definition.data);
  page.setData = function (next) {
    Object.keys(next).forEach(function (key) {
      const path = key.split('.');
      let target = page.data;
      for (let i = 0; i < path.length - 1; i += 1) {
        if (!target[path[i]] || typeof target[path[i]] !== 'object') target[path[i]] = {};
        target = target[path[i]];
      }
      target[path[path.length - 1]] = next[key];
    });
  };
  page.getTabBar = function () { return { setData: function () {} }; };
  return page;
}

function savedJournal() {
  const result = state.readJournal();
  assert.equal(result.error, null, result.error && result.error.message);
  return result.journal;
}

function openHealthEntry(page, kind) {
  page.openHealthEntry({ currentTarget: { dataset: { kind: kind } } });
}

function run() {
  const today = journalApi.dayKey(new Date());
  assert.equal(state.writeJournal(journalApi.newJournal()).ok, true);

  const todayPage = makePage(todayDefinition);
  todayPage._catalog = catalog.loadCatalog();
  todayPage.setData({ day: today });
  openHealthEntry(todayPage, 'sleep');
  assert.equal(routes.pop(), '/pages/history/index?day=' + today + '&newKind=sleep');
  openHealthEntry(todayPage, 'sport');
  assert.equal(routes.pop(), '/pages/history/index?day=' + today + '&newKind=sport');
  openHealthEntry(todayPage, 'unexpected');
  assert.equal(routes.pop(), '/pages/history/index?day=' + today, '非法入口类型应回到当天历史，不拼入非法 kind');
  openHealthEntry(todayPage, 'water');
  assert.equal(savedJournal().entries.filter(function (entry) { return entry.kind === 'water'; })[0].amount, 250, '饮水入口继续快记 250 mL');

  ['sleep', 'sport'].forEach(function (kind) {
    const page = makePage(historyDefinition);
    page.onLoad({ day: today, newKind: kind });
    assert.equal(page.data.day, today);
    assert.equal(page.data.formOpen, true, kind + ' 路由应直开预置表单');
    assert.equal(page.data.kind, kind);
  });
  const fallbackPage = makePage(historyDefinition);
  fallbackPage.onLoad({ day: 'invalid-day', newKind: '' });
  assert.equal(fallbackPage.data.day, today, '空 kind 与非法日期安全回退当天');
  assert.equal(fallbackPage.data.formOpen, false, '空 kind 不应误开饮水表单');
  const invalidKindPage = makePage(historyDefinition);
  invalidKindPage.onLoad({ day: today, newKind: 'water' });
  assert.equal(invalidKindPage.data.formOpen, false, '不允许通过 newKind 预开不支持的种类');
  console.log('[PASS] Today 路由参数、kind 回退与饮水 +250 mL 快记');

  const sleepPage = makePage(historyDefinition);
  sleepPage.onLoad({ day: today, newKind: 'sleep' });
  sleepPage.saveEntry();
  let journal = savedJournal();
  const sleepEntry = journal.entries.filter(function (entry) { return entry.kind === 'sleep'; })[0];
  assert.ok(sleepEntry, '默认 23:00–07:00 睡眠应保存');
  assert.equal(sleepEntry.day, today, '睡眠记录按起床日保存');
  assert.equal(sleepEntry.start, '23:00');
  assert.equal(sleepEntry.end, '07:00');
  assert.equal(sleepEntry.amount, 480);

  const sportPage = makePage(historyDefinition);
  sportPage.onLoad({ day: today, newKind: 'sport' });
  sportPage.setData({ label: '快走', amount: '30' });
  sportPage.saveEntry();
  journal = savedJournal();
  const sportEntry = journal.entries.filter(function (entry) { return entry.kind === 'sport'; })[0];
  assert.ok(sportEntry, '运动记录应保存');
  assert.equal(sportEntry.day, today);
  assert.equal(sportEntry.amount, 30);
  assert.equal(sportEntry.label, '快走');
  assert.equal(sleepPage.data.formOpen, false);
  assert.equal(sportPage.data.formOpen, false);

  todayPage.refresh();
  assert.equal(todayPage.data.entryCount, 3);
  assert.equal(todayPage.data.health.filter(function (item) { return item.kind === 'sleep'; })[0].value, '8.0');
  assert.equal(todayPage.data.health.filter(function (item) { return item.kind === 'sport'; })[0].value, 30);
  const historyPage = makePage(historyDefinition);
  historyPage.onLoad({ day: today });
  historyPage.refresh();
  assert.match(historyPage.data.sleepRows[0].text, /23:00 — 07:00 · 8.0 小时/);
  assert.match(historyPage.data.sportRows[0].text, /快走 · 30 分钟/);
  const statsPage = makePage(statsDefinition);
  statsPage.onLoad();
  statsPage.setData({ period: 'week', anchor: today, metric: 'sleep' });
  statsPage.refresh();
  assert.equal(statsPage.data.overviewValue, '8 小时', 'Stats 周期平均睡眠整小时按已有格式省略分钟');
  assert.equal(statsPage.data.dailyRows.filter(function (row) { return row.day === today; })[0].value, 480);
  assert.equal(statsPage.data.dailyRows.filter(function (row) { return row.day === today; })[0].displayValue, '8.0', 'Stats 每日图表仍按小时保留一位小数');
  statsPage.setData({ metric: 'sport' });
  statsPage.refresh();
  assert.equal(statsPage.data.overviewValue, '30');
  assert.equal(statsPage.data.dailyRows.filter(function (row) { return row.day === today; })[0].value, 30);
  assert.deepEqual(savedJournal().entries.map(function (entry) { return entry.id; }), journal.entries.map(function (entry) { return entry.id; }));
  console.log('[PASS] 跨夜睡眠 480 分钟按起床日保存，Today/History/Stats 读取同一 Journal');

  const beforeInvalid = savedJournal();
  const writesBeforeInvalid = writeCalls;
  const futurePage = makePage(historyDefinition);
  futurePage.setData({ day: journalApi.shiftDay(today, 1), formOpen: true, kind: 'sport', amount: '20', label: '步行' });
  futurePage.saveEntry();
  assert.equal(writeCalls, writesBeforeInvalid, '未来日期校验不得写库');
  assert.equal(futurePage.data.formOpen, true);
  assert.equal(futurePage.data.amount, '20');

  const sameTimePage = makePage(historyDefinition);
  sameTimePage.setData({ day: today, formOpen: true, kind: 'sleep', start: '23:00', end: '23:00' });
  sameTimePage.saveEntry();
  assert.equal(writeCalls, writesBeforeInvalid, '相同睡眠时间校验不得写库');
  assert.equal(sameTimePage.data.formOpen, true);
  assert.equal(sameTimePage.data.start, '23:00');
  assert.equal(sameTimePage.data.end, '23:00');

  const invalidMinutesPage = makePage(historyDefinition);
  invalidMinutesPage.setData({ day: today, formOpen: true, kind: 'sport', amount: '30.5', label: '快走' });
  invalidMinutesPage.saveEntry();
  assert.equal(writeCalls, writesBeforeInvalid, '无效分钟校验不得写库');
  assert.equal(invalidMinutesPage.data.formOpen, true);
  assert.equal(invalidMinutesPage.data.amount, '30.5');

  const failedWritePage = makePage(historyDefinition);
  failedWritePage.setData({ day: today, formOpen: true, kind: 'sport', amount: '45', label: '骑行' });
  failWrites = true;
  failedWritePage.saveEntry();
  failWrites = false;
  assert.deepEqual(savedJournal(), beforeInvalid, '写失败后 Journal 不得留下半条记录');
  assert.equal(failedWritePage.data.formOpen, true, '写失败保留表单');
  assert.equal(failedWritePage.data.kind, 'sport');
  assert.equal(failedWritePage.data.amount, '45');
  assert.equal(failedWritePage.data.label, '骑行');
  assert.ok(toastMessages.length >= 4, '校验和写失败应提示原因');
  console.log('[PASS] 未来日期、相同时间、无效分钟与写失败均零写入并保留表单');
}

try {
  run();
} catch (error) {
  console.error('[FAIL] 今日健康记录直达：' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
}
