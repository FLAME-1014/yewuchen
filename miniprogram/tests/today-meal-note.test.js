'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const values = new Map();
const routes = [];
const backs = [];
const definitions = [];
let actionSheet;
let failWrites = false;

function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
global.wx = {
  env: { USER_DATA_PATH: '/sandbox/user' },
  getStorageSync: function (key) { return values.has(key) ? clone(values.get(key)) : ''; },
  setStorageSync: function (key, value) {
    if (failWrites) { throw new Error('injected storage write failure'); }
    values.set(key, clone(value));
  },
  removeStorageSync: function (key) { values.delete(key); },
  navigateTo: function (options) { routes.push(options.url); },
  navigateBack: function (options) { backs.push(options.delta); },
  showActionSheet: function (options) { actionSheet = options; },
  showToast: function () {}
};
global.Page = function (definition) { definitions.push(definition); };

require('../pages/today/index');
require('../pages/history/index');
require('../pages/meal-note/index');
const todayDefinition = definitions[0];
const historyDefinition = definitions[1];
const noteDefinition = definitions[2];
const journalApi = require('../utils/journal');
const cooking = require('../utils/cooking');
const state = require('../utils/state');
const catalog = require('../utils/catalog');
const transfer = require('../utils/transfer');
const personal = require('../utils/personal-recipes');

function makePage(definition) {
  const page = Object.create(definition);
  page.data = clone(definition.data);
  page.setData = function (patch) {
    Object.keys(patch).forEach(function (key) {
      const pathParts = key.split('.');
      let target = page.data;
      for (let index = 0; index < pathParts.length - 1; index += 1) {
        if (!target[pathParts[index]] || typeof target[pathParts[index]] !== 'object') target[pathParts[index]] = {};
        target = target[pathParts[index]];
      }
      target[pathParts[pathParts.length - 1]] = patch[key];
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

function mealNotePage(options) {
  const page = makePage(noteDefinition);
  page.onLoad(options);
  return page;
}

function run() {
  const day = journalApi.dayKey(new Date());
  const priorDay = journalApi.shiftDay(day, -1);
  const lunchDraft = cooking.newMeal(day, 'lunch');
  const breakfastNote = { id: 'note-breakfast', day: day, slot: 'breakfast', name: '早饭' };
  const dinnerLog = { id: 'log-dinner', mealId: 'meal-dinner', day: day, slot: 'dinner', recipeIds: ['recipe-dinner'], rating: 4 };
  const initial = journalApi.newJournal();
  initial.meals.push(lunchDraft);
  initial.local.mealNotes.push(breakfastNote);
  initial.local.cooking.push(dinnerLog);
  initial.life.states.push({ id: day, day: day, mood: 3, energy: 4, note: '状态保留' });
  values.set('flame.wx.onboarding-complete', true);
  assert.equal(state.writeJournal(initial).ok, true);

  const photoRecipe = personal.saveRecipe({ id: 'photo-12345', name: '带照片菜谱', category: '家常', difficulty: 'easy',
    mealSlots: ['lunch'], servings: 1, timeMinutes: 10,
    ingredients: [{ name: '米饭', unit: '碗', quantity: 1, pending: false, raw: '', reason: '' }],
    steps: [{ text: '准备好即可。', section: '' }], source: null, photoPath: '/sandbox/user/lunch.jpg',
    createdAt: '2026-12-20T08:00:00.000Z', updatedAt: '2026-12-20T08:00:00.000Z' });
  assert.equal(photoRecipe.ok, true, photoRecipe.error);

  const todayWxml = fs.readFileSync(path.join(__dirname, '../pages/today/index.wxml'), 'utf8');
  const noteWxml = fs.readFileSync(path.join(__dirname, '../pages/meal-note/index.wxml'), 'utf8');
  const historyWxml = fs.readFileSync(path.join(__dirname, '../pages/history/index.wxml'), 'utf8');
  const appConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8'));
  assert.match(todayWxml, /bindtap="openSlot"/);
  assert.match(noteWxml, /bindinput="inputName"/);
  assert.match(noteWxml, /bindtap="saveNote"/);
  assert.match(noteWxml, /bindtap="cancelNote"/);
  assert.match(historyWxml, /bindtap="openMealNote"/);
  assert.ok(appConfig.pages.includes('pages/meal-note/index'));

  const todayPage = makePage(todayDefinition);
  todayPage._catalog = catalog.loadCatalog();
  todayPage.onShow();
  todayPage.onHide();
  assert.equal(todayPage.data.mealCount, 2, '只计已保存餐次和完成记录，不计午餐选菜草稿');
  assert.equal(todayPage.data.mealViews.filter(function (row) { return row.slot === 'lunch'; })[0].done, false);

  const beforeMenuCancel = JSON.stringify(savedJournal());
  todayPage.openSlot({ currentTarget: { dataset: { slot: 'lunch', done: false } } });
  assert.deepEqual(actionSheet.itemList, ['只记餐次', '选菜生成清单']);
  assert.equal(JSON.stringify(savedJournal()), beforeMenuCancel, '取消入口选择不写入新餐次，也不动选菜草稿');

  todayPage.openSlot({ currentTarget: { dataset: { slot: 'lunch', done: false } } });
  actionSheet.success({ tapIndex: 1 });
  assert.equal(routes.pop(), '/pages/select/index?mealId=' + lunchDraft.id + '&mode=pick', '原选菜入口仍复用同一草稿');
  assert.equal(savedJournal().meals.filter(function (meal) { return meal.id === lunchDraft.id; }).length, 1);

  todayPage.openSlot({ currentTarget: { dataset: { slot: 'lunch', done: false } } });
  actionSheet.success({ tapIndex: 0 });
  assert.equal(routes.pop(), '/pages/meal-note/index?day=' + day + '&slot=lunch');
  const cancelPage = mealNotePage({ day: day, slot: 'lunch' });
  const cancelledId = cancelPage._entryId;
  cancelPage.cancelNote();
  assert.equal(savedJournal().local.mealNotes.some(function (row) { return row.id === cancelledId; }), false, '新餐次表单取消不留记录');

  todayPage.openSlot({ currentTarget: { dataset: { slot: 'lunch', done: false } } });
  actionSheet.success({ tapIndex: 0 });
  const notePage = mealNotePage({ day: day, slot: 'lunch' });
  const lunchId = notePage._entryId;
  notePage.saveNote();
  let journal = savedJournal();
  let lunchNote = journal.local.mealNotes.filter(function (row) { return row.slot === 'lunch' && row.day === day; })[0];
  assert.equal(lunchNote.id, lunchId);
  assert.equal(lunchNote.name, undefined, '首次空菜名仍保存一条餐次');
  assert.equal(journal.local.mealNotes.filter(function (row) { return row.day === day && row.slot === 'lunch'; }).length, 1);
  assert.equal(journal.meals.filter(function (meal) { return meal.id === lunchDraft.id; }).length, 1, '空餐次与原选菜草稿分开保存');

  todayPage.onShow();
  todayPage.onHide();
  assert.equal(todayPage.data.mealCount, 3);
  assert.equal(todayPage.data.mealViews.filter(function (row) { return row.slot === 'lunch'; })[0].done, true);
  todayPage.openSlot({ currentTarget: { dataset: { slot: 'lunch', done: true } } });
  const reopenRoute = routes.pop();
  assert.equal(reopenRoute, '/pages/meal-note/index?day=' + day + '&slot=lunch&entryId=' + lunchId, '关闭后从今日重新打开同条记录');
  const reopened = mealNotePage({ entryId: lunchId });
  reopened.setData({ name: '饭团' });
  reopened.saveNote();
  journal = savedJournal();
  lunchNote = journal.local.mealNotes.filter(function (row) { return row.id === lunchId; })[0];
  assert.equal(lunchNote.name, '饭团');
  assert.equal(lunchNote.day, day);
  assert.equal(journal.local.mealNotes.filter(function (row) { return row.id === lunchId; }).length, 1);

  const blankEdit = mealNotePage({ entryId: lunchId });
  blankEdit.setData({ name: '   ' });
  blankEdit.saveNote();
  assert.equal(savedJournal().local.mealNotes.filter(function (row) { return row.id === lunchId; })[0].name, '饭团', '补名空白不覆盖已有菜名');
  assert.equal(journalApi.mealSlotOccupied(savedJournal(), day, 'lunch', lunchId), false, '编辑现有餐次不把自身判为重复');

  const beforeOccupiedAttempt = JSON.stringify(savedJournal());
  const occupiedDinner = mealNotePage({ day: day, slot: 'dinner' });
  assert.match(occupiedDinner.data.formError, /已有记录/);
  assert.equal(occupiedDinner._entryId, undefined, '已完成的同日同餐次不生成补记 ID');
  occupiedDinner.saveNote();
  assert.equal(JSON.stringify(savedJournal()), beforeOccupiedAttempt, '已有自炊餐次时只记餐次不写入');

  const olderDay = journalApi.shiftDay(priorDay, -1);
  const dinnerPage = mealNotePage({ day: olderDay, slot: 'dinner' });
  const dinnerNoteId = dinnerPage._entryId;
  failWrites = true;
  dinnerPage.saveNote();
  failWrites = false;
  assert.equal(savedJournal().local.mealNotes.filter(function (row) { return row.slot === 'dinner' && row.day === olderDay; }).length, 0);
  assert.equal(dinnerPage.data.entryId, dinnerNoteId, '失败后保留待重试 ID');
  dinnerPage.saveNote();
  journal = savedJournal();
  assert.equal(journal.local.mealNotes.filter(function (row) { return row.id === dinnerNoteId && row.day === olderDay; }).length, 1, '同页重试不重复新增');
  assert.equal(journal.local.cooking.filter(function (row) { return row.id === dinnerLog.id; })[0].rating, 4, '原自炊评分保留');

  const staleCooking = mealNotePage({ day: priorDay, slot: 'dinner' });
  staleCooking.setData({ name: '过期补记' });
  const concurrentLog = { id: 'log-concurrent', day: priorDay, slot: 'dinner', recipeIds: ['recipe-concurrent'] };
  assert.equal(state.updateJournal(function (draft) { draft.local.cooking.push(concurrentLog); return draft; }).ok, true);
  staleCooking.saveNote();
  journal = savedJournal();
  assert.match(staleCooking.data.formError, /已有其他记录/);
  assert.equal(journal.local.mealNotes.some(function (row) { return row.day === priorDay && row.slot === 'dinner'; }), false, '餐次表单打开后同 slot 被占用则拒绝提交');
  assert.ok(journal.local.cooking.some(function (row) { return row.id === concurrentLog.id; }));

  const staleNew = mealNotePage({ day: priorDay, slot: 'breakfast' });
  staleNew.setData({ name: '旧输入' });
  const conflictingNote = { id: 'note-concurrent', day: priorDay, slot: 'breakfast', name: '并发记录' };
  assert.equal(state.updateJournal(function (draft) { draft.local.mealNotes.push(conflictingNote); return draft; }).ok, true);
  staleNew.saveNote();
  assert.equal(savedJournal().local.mealNotes.filter(function (row) { return row.day === priorDay && row.slot === 'breakfast'; })[0].name, '并发记录', '并发新增不被空白页覆盖');

  const staleEdit = mealNotePage({ entryId: lunchId });
  staleEdit.setData({ name: '过期名称' });
  assert.equal(state.updateJournal(function (draft) {
    draft.local.mealNotes.filter(function (row) { return row.id === lunchId; })[0].name = '并发更新';
    return draft;
  }).ok, true);
  staleEdit.saveNote();
  assert.equal(savedJournal().local.mealNotes.filter(function (row) { return row.id === lunchId; })[0].name, '并发更新', '编辑冲突保留较新的内容');

  const historyPage = makePage(historyDefinition);
  historyPage.setData({ day: day });
  historyPage.refresh();
  assert.ok(historyPage.data.meals.some(function (row) { return row.id === lunchId && row.mealNote; }));
  historyPage.openMealNote({ currentTarget: { dataset: { id: lunchId } } });
  assert.equal(routes.pop(), '/pages/meal-note/index?entryId=' + lunchId);

  journal = savedJournal();
  assert.equal(journal.meals.filter(function (meal) { return meal.id === lunchDraft.id; }).length, 1);
  assert.equal(journal.local.mealNotes.filter(function (row) { return row.id === breakfastNote.id; })[0].name, '早饭');
  assert.equal(journal.life.states.filter(function (row) { return row.day === day; })[0].note, '状态保留');
  assert.equal(personal.getRecipe('photo-12345').recipe.photoPath, '/sandbox/user/lunch.jpg', '本机菜谱照片路径未被餐次写入触碰');

  const backup = transfer.makeBackupDocument(journal, { recipes: [], drafts: {} });
  const validated = transfer.validateBackup(backup);
  const empty = journalApi.newJournal();
  assert.equal(state.writeJournal(empty).ok, true);
  const preview = transfer.previewBackupRestore(empty, validated);
  assert.deepEqual(preview.journal.local.mealNotes, journal.local.mealNotes);
  assert.equal(preview.rows.filter(function (row) { return row.label === '只记餐次'; })[0].after, journal.local.mealNotes.length);
  assert.equal(transfer.applyBackupPreview(preview).ok, true);
  assert.deepEqual(savedJournal(), journal, '完整备份恢复保留同日邻餐、状态、选菜草稿和餐次记录');
  assert.deepEqual(savedJournal().local.mealNotes, journal.local.mealNotes, '完整备份恢复往返保留餐次编号、日期和菜名');
  assert.equal(savedJournal().meals.filter(function (meal) { return meal.id === lunchDraft.id; }).length, 1);

  console.log('[PASS] 今日绑定、取消零写入、空餐次、重开补名、空白保护、失败重试与冲突保护');
  console.log('[PASS] 邻餐、自炊评分、心情、选菜草稿、照片路径与备份恢复往返');
}

try {
  run();
} catch (error) {
  console.error('[FAIL] 今日只记餐次与补名：' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
}
