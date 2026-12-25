var assert = require('assert');
var model = require('../utils/journal');
var cooking = require('../utils/cooking');
var trends = require('../utils/trends');
var today = require('../utils/today');

var DAY = '2026-12-20';
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function quickInput(overrides) {
  return Object.assign({ day: DAY, slot: 'dinner', manualMealName: '公司食堂鸡腿饭', mood: 0, energy: 0, note: '',
    expectedMeal: '', expectedState: '' }, overrides || {});
}
function quickRow(id, slot, name) {
  return { id: id, day: DAY, slot: slot, recipeIds: [], selfCooked: false, manualMealName: name || '便利店饭团' };
}
function withFreshTransaction(action) {
  var oldWx = global.wx;
  var names = ['../utils/storage', '../utils/state', '../utils/journal', '../utils/cooking'];
  var saved = names.map(function (name) {
    var resolved = require.resolve(name); var cached = require.cache[resolved]; delete require.cache[resolved];
    return { resolved: resolved, cached: cached };
  });
  var values = new Map();
  var failWrites = false;
  global.wx = {
    getStorageSync: function (key) { return values.has(key) ? clone(values.get(key)) : ''; },
    setStorageSync: function (key, value) { if (failWrites) { throw new Error('injected disk full'); } values.set(key, clone(value)); },
    removeStorageSync: function (key) { values.delete(key); }
  };
  var stateApi = require('../utils/state');
  var cookingApi = require('../utils/cooking');
  try { action({ state: stateApi, cooking: cookingApi, values: values, failWrites: function (value) { failWrites = value; } }); }
  finally {
    if (oldWx === undefined) { delete global.wx; } else { global.wx = oldWx; }
    saved.forEach(function (item) { delete require.cache[item.resolved]; if (item.cached) { require.cache[item.resolved] = item.cached; } });
  }
}

module.exports = [
  {
    name: '快捷补记字段可选，Journal v1–v3 旧数据与旧完整备份继续可读',
    run: function () {
      var legacy = model.newJournal();
      legacy.local.cooking.push({ id: 'old-cooked', day: DAY, slot: 'breakfast', recipeIds: ['recipe-old'] });
      assert.strictEqual(model.validate(legacy), true, '旧日志缺 selfCooked 时仍按自炊读取');
      var withQuick = clone(legacy);
      withQuick.local.cooking.push(quickRow('quick-old', 'lunch', '旧备份里的补记'));
      assert.strictEqual(model.validate(withQuick), true);
      assert.strictEqual(model.normalize(legacy).local.cooking[0].selfCooked, undefined);
      var transfer = require('../utils/transfer');
      var oldV1 = { version: 1, entries: [], meals: [], favorites: [] };
      var oldV2 = { version: 2, entries: [], meals: [], favorites: [], plans: [] };
      var oldV3 = clone(legacy);
      [oldV1, oldV2, oldV3].forEach(function (backup, index) {
        var parsed = transfer.validateBackup(backup);
        assert.strictEqual(parsed.sourceVersion, index + 1);
        assert.strictEqual(parsed.journal.version, 3);
      });
      assert.strictEqual(transfer.validateBackup(Object.assign({}, withQuick)).journal.local.cooking[1].selfCooked, false);
    }
  },
  {
    name: '保存快捷补记与状态合并，空字段保留旧值且同餐次编辑复用稳定 ID',
    run: function () {
      var journal = model.newJournal();
      journal.life.states.push({ id: DAY, day: DAY, mood: 3, energy: 2, note: '原有短记' });
      var first = cooking.applyQuickMeal(journal, quickInput({ energy: 4, expectedState: JSON.stringify(journal.life.states[0]) }));
      assert.deepStrictEqual(first, { id: first.id, day: DAY, slot: 'dinner', recipeIds: [], selfCooked: false, manualMealName: '公司食堂鸡腿饭' });
      assert.strictEqual(journal.local.cooking.length, 1);
      assert.strictEqual(journal.life.states[0].mood, 3);
      assert.strictEqual(journal.life.states[0].energy, 4);
      assert.strictEqual(journal.life.states[0].note, '原有短记');
      var edited = cooking.applyQuickMeal(journal, quickInput({ id: first.id, manualMealName: '换成牛肉盖饭',
        expectedMeal: cooking.snapshot(first), expectedState: JSON.stringify(journal.life.states[0]), note: '晚饭吃得很满足' }));
      assert.strictEqual(edited.id, first.id);
      assert.strictEqual(journal.local.cooking.length, 1);
      assert.strictEqual(journal.local.cooking[0].manualMealName, '换成牛肉盖饭');
      assert.strictEqual(journal.life.states[0].mood, 3);
      assert.strictEqual(journal.life.states[0].energy, 4);
      assert.strictEqual(journal.life.states[0].note, '晚饭吃得很满足');
      assert.strictEqual(model.validate(journal), true);
      var stale = clone(journal);
      stale.local.cooking[0].manualMealName = '另一个入口改过的内容';
      var staleBefore = JSON.stringify(stale);
      assert.throws(function () { cooking.applyQuickMeal(stale, quickInput({ id: first.id, manualMealName: '旧表单',
        expectedMeal: cooking.snapshot(journal.local.cooking[0]), expectedState: JSON.stringify(journal.life.states[0]) })); }, /已变化/);
      assert.strictEqual(JSON.stringify(stale), staleBefore);
    }
  },
  {
    name: '同餐次自炊或历史餐食明确冲突且不覆盖原记录',
    run: function () {
      var journal = model.newJournal();
      journal.local.cooking.push({ id: 'old-lunch', day: DAY, slot: 'dinner', recipeIds: ['recipe-old'] });
      var before = JSON.stringify(journal);
      assert.throws(function () { cooking.applyQuickMeal(journal, quickInput()); }, /已有餐食记录/);
      assert.strictEqual(JSON.stringify(journal), before);
      journal.local.cooking = [];
      journal.meals.push({ id: 'planned-done', day: DAY, mealSlot: 'dinner', selected: ['recipe-old'], selections: [{ recipeId: 'recipe-old', servings: 1 }],
        items: [], bought: [], cards: [{ id: 'recipe-old', name: '旧菜', steps: ['完成'] }], step: 0, phase: 'done' });
      before = JSON.stringify(journal);
      assert.throws(function () { cooking.applyQuickMeal(journal, quickInput()); }, /已有餐食记录/);
      assert.strictEqual(JSON.stringify(journal), before);
    }
  },
  {
    name: '补记显示为用餐记录但排除自炊数、做菜天数和连续自炊',
    run: function () {
      var journal = model.newJournal();
      journal.local.cooking.push({ id: 'legacy-self', day: DAY, slot: 'breakfast', recipeIds: ['recipe-old'] });
      journal.local.cooking.push(quickRow('manual-dinner', 'dinner', '外卖粥'));
      assert.strictEqual(cooking.todayMeals(journal, DAY).length, 2);
      assert.strictEqual(cooking.todayCooking(journal, DAY).length, 1);
      var trend = trends.periodTrend(journal, DAY, 'week');
      assert.strictEqual(trend.mealsCooked, 1);
      assert.strictEqual(trend.cookingDays, 1);
      assert.strictEqual(trends.cookingStreak(journal, DAY), 1);
      var summary = today.todayCardData(journal, [], new Date(2026, 11, 20, 12));
      assert.strictEqual(summary.mealViews[0].quick, false);
      assert.strictEqual(summary.mealViews[2].quick, true);
      assert.strictEqual(summary.mealViews[2].log.manualMealName, '外卖粥');
      var stateApi = require('../utils/state');
      var oldRead = stateApi.readJournal;
      var oldPage = global.Page;
      var historyPath = require.resolve('../pages/history/index');
      var oldModule = require.cache[historyPath];
      var historyDefinition;
      global.Page = function (value) { historyDefinition = value; };
      delete require.cache[historyPath];
      stateApi.readJournal = function () { return { journal: journal, error: null }; };
      require('../pages/history/index');
      var page = Object.assign({}, historyDefinition, { data: { day: DAY } });
      page.setData = function (next) { Object.assign(this.data, next); };
      try {
        page.refresh();
        var manualView = page.data.meals.filter(function (row) { return row.id === 'manual-dinner'; })[0];
        assert.strictEqual(manualView.name, '外卖粥');
        assert.strictEqual(manualView.quick, true);
      } finally {
        stateApi.readJournal = oldRead;
        if (oldPage === undefined) { delete global.Page; } else { global.Page = oldPage; }
        delete require.cache[historyPath]; if (oldModule) { require.cache[historyPath] = oldModule; }
      }
      var quickPath = require.resolve('../pages/quick-meal/index');
      var oldQuickModule = require.cache[quickPath];
      var quickDefinition;
      global.Page = function (value) { quickDefinition = value; };
      stateApi.readJournal = function () { return { journal: journal, error: null }; };
      delete require.cache[quickPath];
      require('../pages/quick-meal/index');
      var quickPage = Object.assign({}, quickDefinition, { data: clone(quickDefinition.data) });
      quickPage.setData = function (next) { Object.assign(this.data, next); };
      try {
        quickPage.onLoad({ day: DAY, slot: 'breakfast' });
        quickPage.chooseSlot({ currentTarget: { dataset: { value: 'dinner' } } });
        assert.strictEqual(quickPage._id, 'manual-dinner');
        assert.strictEqual(quickPage.data.editing, true);
        assert.strictEqual(quickPage.data.manualMealName, '外卖粥');
      } finally {
        stateApi.readJournal = oldRead;
        if (oldPage === undefined) { delete global.Page; } else { global.Page = oldPage; }
        delete require.cache[quickPath]; if (oldQuickModule) { require.cache[quickPath] = oldQuickModule; }
      }
    }
  },
  {
    name: '补记删除可撤销，撤销快照变化时拒绝覆盖新记录',
    run: function () {
      var journal = model.newJournal();
      journal.life.states.push({ id: DAY, day: DAY, mood: 3, energy: null, note: '' });
      journal.local.cooking.push(quickRow('manual-delete', 'dinner'));
      var stateBefore = JSON.stringify(journal.life.states);
      var removed = cooking.applyDeleteQuickMeal(journal, 'manual-delete', cooking.snapshot(journal.local.cooking[0]));
      assert.strictEqual(journal.local.cooking.length, 0);
      assert.strictEqual(JSON.stringify(journal.life.states), stateBefore);
      var afterSnapshot = JSON.stringify(journal);
      cooking.applyUndoQuickMeal(journal, removed, afterSnapshot);
      assert.strictEqual(journal.local.cooking[0].id, 'manual-delete');
      var removedAgain = cooking.applyDeleteQuickMeal(journal, 'manual-delete', cooking.snapshot(journal.local.cooking[0]));
      journal.entries.push({ id: 'water-1', kind: 'water', day: DAY, amount: 250, label: '', start: '', end: '' });
      assert.throws(function () { cooking.applyUndoQuickMeal(journal, removedAgain, afterSnapshot); }, /已有变化/);
      assert.strictEqual(journal.local.cooking.length, 0);
    }
  },
  {
    name: 'Journal 写入失败保留旧资料，页面提交失败保留表单输入',
    run: function () {
      withFreshTransaction(function (box) {
        var initial = model.newJournal();
        assert.strictEqual(box.state.writeJournal(initial).ok, true);
        var before = Array.from(box.values.entries()).map(function (row) { return [row[0], clone(row[1])]; });
        box.failWrites(true);
        var result = box.cooking.commitQuickMeal(quickInput());
        assert.strictEqual(result.ok, false);
        assert.deepStrictEqual(Array.from(box.values.entries()), before);
        assert.strictEqual(result.journal.local.cooking.length, 0);
        box.failWrites(false);
        var saved = box.cooking.commitQuickMeal(quickInput());
        assert.strictEqual(saved.ok, true);
        var expectedMeal = box.cooking.snapshot(saved.meal);
        var beforeDelete = Array.from(box.values.entries()).map(function (row) { return [row[0], clone(row[1])]; });
        box.failWrites(true);
        var failedDelete = box.cooking.commitDeleteQuickMeal(saved.meal.id, expectedMeal);
        assert.strictEqual(failedDelete.ok, false);
        assert.deepStrictEqual(Array.from(box.values.entries()), beforeDelete);
        box.failWrites(false);
        var deleted = box.cooking.commitDeleteQuickMeal(saved.meal.id, expectedMeal);
        assert.strictEqual(deleted.ok, true);
        var afterDelete = Array.from(box.values.entries()).map(function (row) { return [row[0], clone(row[1])]; });
        box.failWrites(true);
        assert.strictEqual(box.cooking.commitUndoQuickMeal(deleted.removed, deleted.afterSnapshot).ok, false);
        assert.deepStrictEqual(Array.from(box.values.entries()), afterDelete);
        box.failWrites(false);
        assert.strictEqual(box.cooking.commitUndoQuickMeal(deleted.removed, deleted.afterSnapshot).ok, true);
        assert.strictEqual(box.state.readJournal().journal.local.cooking.length, 1);
      });

      var definition;
      var oldPage = global.Page;
      var oldWx = global.wx;
      var pagePath = require.resolve('../pages/quick-meal/index');
      var oldModule = require.cache[pagePath];
      global.Page = function (value) { definition = value; };
      global.wx = { showToast: function () {} };
      delete require.cache[pagePath];
      require('../pages/quick-meal/index');
      var oldCommit = cooking.commitQuickMeal;
      cooking.commitQuickMeal = function () { return { ok: false, error: { message: '注入存储失败' } }; };
      var page = Object.assign({}, definition, { data: { day: DAY, slot: 'dinner', manualMealName: '输入仍在', mood: 4, energy: 0,
        note: '可重试', busy: false, conflict: '' }, _journal: model.newJournal(), _id: '', _expectedMeal: '', _expectedState: '',
        _dirty: true, _draftKey: DAY + ':new' });
      page.setData = function (next) { Object.assign(this.data, next); };
      try {
        page.saveQuickMeal();
        assert.strictEqual(page.data.manualMealName, '输入仍在');
        assert.strictEqual(page.data.mood, 4);
        assert.strictEqual(page.data.note, '可重试');
        assert.strictEqual(page.data.busy, false);
        assert.match(page.data.notice, /注入存储失败/);
      } finally {
        cooking.commitQuickMeal = oldCommit;
        if (oldPage === undefined) { delete global.Page; } else { global.Page = oldPage; }
        if (oldWx === undefined) { delete global.wx; } else { global.wx = oldWx; }
        delete require.cache[pagePath]; if (oldModule) { require.cache[pagePath] = oldModule; }
      }
    }
  }
];
