'use strict';

var assert = require('assert');
var journalApi = require('../../../utils/journal');

var NativeDate = Date;

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function at(day, time) { return new NativeDate(day + 'T' + (time || '12:00') + ':00'); }
function metric(review, key) { return review.healthMetrics.filter(function (item) { return item.key === key; })[0]; }
function event(data) { return { currentTarget: { dataset: data } }; }

function sampleJournal() {
  var journal = journalApi.newJournal();
  journal.life.series.push({ id: 'habit-1', title: '饭后散步', kind: 'habit', startDay: '2026-12-14', endDay: '', weekdays: [1, 2, 3, 4, 5, 6, 7] });
  journal.life.occurrences.push(
    { id: 'habit-1:2026-12-15', seriesId: 'habit-1', day: '2026-12-15', status: 'done' },
    { id: 'habit-1:2026-12-17', seriesId: 'habit-1', day: '2026-12-17', status: 'done' },
    { id: 'habit-1:2026-12-18', seriesId: 'habit-1', day: '2026-12-18', status: 'skipped' },
    { id: 'habit-1:2026-12-22', seriesId: 'habit-1', day: '2026-12-22', status: 'done' }
  );
  journal.life.states.push(
    { id: '2026-12-15', day: '2026-12-15', mood: 2, energy: null, note: '' },
    { id: '2026-12-16', day: '2026-12-16', mood: 4, energy: 4, note: '' },
    { id: '2026-12-17', day: '2026-12-17', mood: null, energy: null, note: '只写短记' },
    { id: '2026-12-22', day: '2026-12-22', mood: 5, energy: 5, note: '' }
  );
  journal.entries.push(
    { id: 'water-1', kind: 'water', day: '2026-12-15', amount: 250, label: '', start: '', end: '' },
    { id: 'water-2', kind: 'water', day: '2026-12-15', amount: 750, label: '', start: '', end: '' },
    { id: 'sleep-1', kind: 'sleep', day: '2026-12-15', amount: 480, label: '', start: '23:00', end: '07:00' },
    { id: 'sport-1', kind: 'sport', day: '2026-12-15', amount: 30, label: '散步', start: '', end: '' },
    { id: 'water-future', kind: 'water', day: '2026-12-22', amount: 5000, label: '', start: '', end: '' }
  );
  journal.local.cooking.push(
    { id: 'meal-1', mealId: 'meal-1', day: '2026-12-15', slot: 'dinner', recipeIds: ['recipe-a', 'recipe-b'] },
    { id: 'meal-future', mealId: 'meal-future', day: '2026-12-22', slot: 'dinner', recipeIds: ['recipe-c', 'recipe-d'] }
  );
  return journal;
}

function loadPage(journal, now) {
  var original = { Date: global.Date, wx: global.wx, Page: global.Page };
  var definition;
  var calls = { writes: 0, urls: [], toasts: [] };
  global.Date = class extends NativeDate {
    constructor() { super(...(arguments.length ? arguments : [now.getTime()])); }
    static now() { return now.getTime(); }
  };
  global.wx = {
    getStorageSync: function () { return ''; },
    setStorageSync: function () { calls.writes += 1; },
    removeStorageSync: function () {},
    showToast: function (options) { calls.toasts.push(options.title); },
    navigateTo: function (options) { calls.urls.push(options.url); }
  };
  global.Page = function (value) { definition = value; };
  var file = require.resolve('../index');
  delete require.cache[file];
  require(file);
  var page = Object.assign({}, definition);
  page.data = clone(definition.data);
  page.setData = function (next) { Object.assign(this.data, clone(next)); };
  page.getTabBar = function () { return null; };
  page.onLoad({ day: '2026-12-17' });
  page._journal = journal;
  page.render();
  return {
    page: page,
    calls: calls,
    restore: function () {
      if (original.Date === undefined) { delete global.Date; } else { global.Date = original.Date; }
      if (original.wx === undefined) { delete global.wx; } else { global.wx = original.wx; }
      if (original.Page === undefined) { delete global.Page; } else { global.Page = original.Page; }
    }
  };
}

function test(name, action) {
  try { action(); process.stdout.write('ok - ' + name + String.fromCharCode(10)); }
  catch (error) { process.stderr.write('FAIL - ' + name + String.fromCharCode(10) + error.stack + String.fromCharCode(10)); process.exitCode = 1; }
}

test('回顾组合保留未填分数规则，并汇总自炊与健康数据', function () {
  var box = loadPage(sampleJournal(), at('2026-12-21', '10:00'));
  try {
    var review = box.page.data.review;
    assert.strictEqual(review.mood.value, '3.0');
    assert.strictEqual(review.mood.days, 2);
    assert.strictEqual(review.energy.value, '4.0');
    assert.strictEqual(review.energy.days, 1);
    assert.strictEqual(review.stateDays, 3, '只写短记的日期应计入状态日');
    assert.strictEqual(review.habits, 2, '只计已完成的习惯发生日');
    assert.strictEqual(metric(review, 'meals').valueText, '1 餐', '两道菜的一条 meal 只计一餐');
    assert.strictEqual(metric(review, 'water').valueText, '1000 mL');
    assert.strictEqual(metric(review, 'sleep').value, 480, '睡眠使用已保存分钟');
    assert.strictEqual(metric(review, 'sport').valueText, '30 分钟');
    assert.strictEqual(review.rows.some(function (row) { return row.day === '2026-12-17' && row.note === '只写短记'; }), true);
    assert.strictEqual(review.rows.some(function (row) { return row.day === '2026-12-22'; }), false, '未来状态、健康与习惯不进入回顾');
  } finally { box.restore(); }
});

test('周月切换和重复渲染只重算视图，不写 Journal', function () {
  var box = loadPage(sampleJournal(), at('2026-12-21', '10:00'));
  try {
    var page = box.page;
    var writes = box.calls.writes;
    page.openReview(); page.render(); page.render();
    assert.strictEqual(page.data.period, 'week');
    assert.strictEqual(page.data.review.trend.days.length, 7);
    page.switchPeriod(event({ period: 'month' }));
    assert.strictEqual(page.data.period, 'month');
    assert.strictEqual(page.data.review.trend.days.length, 21, '月回顾只保留截至今天的日期');
    assert.strictEqual(metric(page.data.review, 'water').valueText, '1000 mL');
    assert.strictEqual(box.calls.writes, writes);
  } finally { box.restore(); }
});

test('空周期保持零汇总，逐日入口携带正确 History day 参数', function () {
  var box = loadPage(sampleJournal(), at('2026-12-21', '10:00'));
  try {
    var page = box.page;
    page.openReview();
    page.openDayHistory(event({ day: '2026-12-17' }));
    assert.strictEqual(box.calls.urls[0], '/pages/history/index?day=2026-12-17');
    page.data.day = '2027-01-15';
    page.data.period = 'month';
    page.render();
    assert.strictEqual(page.data.review.rows.length, 0);
    assert.strictEqual(page.data.review.stateDays, 0);
    assert.strictEqual(metric(page.data.review, 'meals').valueText, '0 餐');
    assert.strictEqual(metric(page.data.review, 'water').valueText, '0 mL');
    assert.strictEqual(metric(page.data.review, 'sleep').value, 0);
    assert.strictEqual(metric(page.data.review, 'sport').valueText, '0 分钟');
  } finally { box.restore(); }
});
