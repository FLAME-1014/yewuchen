// Execute the app's controllers, journal transactions and backup code with in-memory platform adapters.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = file => readFileSync(join(__dirname, '../entry/src/main/ets', file + '.ets'), 'utf8');
const main = source('pages/Main');
const today = source('pages/Today');
const day = '2026-12-19';
const folder = '/isolated';
const platform = { filesDir: folder, cacheDir: '/scratch' };
const noop = () => {};

function methods(page, names) {
  return names.map(name => {
    const start = page.search(new RegExp('^  (?:private )?(?:async )?' + name + '[(]', 'm'));
    assert.notEqual(start, -1, 'Missing controller method ' + name);
    const end = page.indexOf('\n  }', start);
    assert.notEqual(end, -1);
    return page.slice(start, end + 4);
  }).join('\n');
}

const modules = ['data/Recipes', 'model/Journal', 'model/Cooking', 'model/JournalMerge', 'model/JournalBackup',
  'data/JournalFile'].map(file => source(file).trimStart().replace(/^import .*;\r?$/gm, '').replace(/^export /gm, ''));
const program = stripTypeScriptTypes([...modules,
  'const saveQuickMealRecord = saveQuickMeal;',
  'class Main {', methods(main, ['todayCooking', 'mealViews', 'mealCount', 'openQuickMeal', 'openRecords']), '}',
  'class Today {', methods(today, ['aboutToAppear', 'refresh', 'slotName', 'openQuickMealForm', 'selectQuickMealSlot',
    'showOccupiedMeal', 'saveQuickMeal', 'openCookingReview', 'standaloneLogs', 'back']), '}',
  '({ Main, Today, loadJournal, updateJournal, saveJournal, exportJournalV4, exportJournal, chooseJournal,',
  '   validateRestorePreview, quickMealForSlot, saveQuickMeal, cookedMeals, newMeal })',
].join('\n'));

function start(files = new Map(), hour = 12) {
  let failRename = false;
  let route;
  const dialogs = [];
  const router = { pushUrl: next => { route = next; }, getParams: () => route.params };
  const getUIContext = () => ({ getRouter: () => router, showAlertDialog: dialog => dialogs.push(dialog) });
  const fs = {
    OpenMode: { CREATE: 1, READ_WRITE: 2, TRUNC: 4, READ_ONLY: 8 },
    accessSync: path => files.has(path), readTextSync: path => files.get(path),
    openSync: path => ({ fd: path }), closeSync: noop, fsyncSync: noop,
    writeSync(path, buffer) { files.set(path, Buffer.from(buffer).toString()); return buffer.byteLength; },
    statSync: path => ({ size: Buffer.byteLength(files.get(path)) }),
    copyFileSync: (path, to) => files.set(to, files.get(path)), unlinkSync: path => files.delete(path),
    renameSync(path, to) {
      if (failRename) { throw new Error('模拟写入失败'); }
      files.set(to, files.get(path)); files.delete(path);
    },
  };
  const api = runInNewContext(program, {
    JSON, Error, fs, UIUtils: { getTarget: value => value }, watchCatalog: () => noop, watchLifeUndo: () => noop,
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [2026, 11, 19, hour])); } },
    util: { TextEncoder: { create: () => ({ encodeInto: value => new TextEncoder().encode(value) }) }, Base64Helper: class {} },
    picker: { DocumentViewPicker: class { save() { return ['/backup']; } select() { return ['/backup']; } } },
  });
  const read = () => api.loadJournal(folder);
  const home = Object.assign(new api.Main(), { getUIContext, folder, today: day, journal: read() });
  function show() {
    assert.equal(route.url, 'pages/Today');
    const page = Object.assign(new api.Today(), { getUIContext, context: () => platform, page: 'history',
      stopWatchingCatalog: noop, stopWatchUndo: noop, message: '' });
    page.aboutToAppear();
    return page;
  }
  return { api, read, files, home, dialogs, show, fail: value => { failRename = value; },
    quick(slot) { home.openQuickMeal(slot); return show(); },
    lunch: () => api.quickMealForSlot(read(), day, 'lunch'),
    update: edit => api.updateJournal(folder, edit) };
}

test('ArkUI source binds today entry, slot selection, name, save, history row and back to the controllers', () => {
  assert.ok(main.includes('if (item.done) { this.openRecords(item.slot); } else { this.markMeal(item.slot); }'));
  assert.match(main, /快速补记一餐[^\n]*\r?\n\s*\.onClick\(.*this\.openQuickMeal\(\)/);
  assert.match(today, /\.onClick\(.*this\.selectQuickMealSlot\(slot\)/);
  assert.match(today, /TextInput\(\{ text: this\.quickMealName,[\s\S]{0,450}\.onChange\(.*this\.quickMealName = text/);
  assert.match(today, /'保存修改' : '记下这餐'.*this\.saveQuickMeal\(\)/);
  assert.match(today, /ForEach\(this\.standaloneLogs\(\)[\s\S]*?\.onClick\(.*this\.openCookingReview\(record\)/);
  assert.match(today, /onBackPress\(\): boolean \{ this\.back\(\); return true;/);
});

test('today controller cancels without writing, restarts and names the same lunch once', () => {
  const first = start();
  const cancelled = first.quick();
  cancelled.quickMealName = '不保存';
  cancelled.back();
  assert.equal(cancelled.page, 'history');
  assert.equal(first.files.size, 0);
  const form = first.quick();
  assert.equal(form.quickMealSlot, 'lunch');
  form.saveQuickMeal();
  assert.equal(form.page, 'history', form.message);
  const lunch = first.lunch();
  assert.equal(lunch.manualMealName, undefined);
  assert.equal(lunch.photoId, undefined);
  assert.equal(lunch.selfCooked, false);
  assert.equal(first.read().meals.length, 0);
  const next = start(first.files, 19);
  assert.equal(next.home.mealCount(), 1);
  const selected = next.home.mealViews().find(item => item.slot === 'lunch');
  assert.equal(selected.done, true);
  next.home.openRecords(selected.slot);
  const reopened = next.show();
  assert.equal(reopened.page, 'meal-form');
  assert.equal(reopened.quickMealId, lunch.id);
  assert.equal(reopened.quickMealName, '');
  reopened.quickMealName = '  番茄饭  ';
  reopened.saveQuickMeal();
  assert.deepEqual(next.lunch(), { ...lunch, manualMealName: '番茄饭' });
  assert.equal(next.read().local.cooking.length, 1);
  next.home.openRecords();
  const history = next.show();
  history.openCookingReview(history.standaloneLogs()[0]);
  assert.equal(history.quickMealName, '番茄饭');
  history.quickMealName = '放弃修改';
  history.back();
  assert.equal(next.lunch().manualMealName, '番茄饭');
  assert.equal(next.read().local.cooking.length, 1);
});

test('two open lunch forms reject the stale save and preserve the newer edit and adjacent meals', () => {
  const app = start();
  app.update(data => {
    data.meals.push({ ...app.api.newMeal(day), selected: ['dish'], mealSlot: 'dinner' });
    data.local.cooking.push({ id: 'breakfast', recipeIds: ['dish'], day, slot: 'breakfast', selfCooked: true });
    app.api.saveQuickMeal(data, { day, slot: 'lunch', name: '', mood: 3, photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
    app.api.saveQuickMeal(data, { day, slot: 'dinner', name: '米粉' });
  });
  const expected = app.read();
  app.home.openRecords('breakfast');
  assert.equal(app.show().page, 'history');
  const old = app.quick();
  const current = app.quick();
  old.quickMealName = '旧草稿';
  current.quickMealName = '新午餐';
  current.saveQuickMeal();
  expected.local.cooking[1].manualMealName = '新午餐';
  assert.deepEqual(app.read(), expected);
  old.saveQuickMeal();
  assert.match(old.message, /已变化/);
  assert.equal(old.page, 'meal-form');
  assert.equal(old.quickMealName, '旧草稿');
  assert.deepEqual(app.read(), expected);
  assert.equal(app.api.cookedMeals(app.read()).length, 1);
});

test('failed transaction keeps the name draft and retries once on the original lunch', () => {
  const app = start();
  app.quick().saveQuickMeal();
  const before = app.read();
  const edit = app.quick();
  edit.quickMealName = '炒面';
  app.fail(true);
  edit.saveQuickMeal();
  assert.match(edit.message, /模拟写入失败/);
  assert.equal(edit.page, 'meal-form');
  assert.equal(edit.quickMealName, '炒面');
  assert.deepEqual(app.read(), before);
  app.fail(false);
  edit.saveQuickMeal();
  assert.equal(edit.page, 'history', edit.message);
  before.local.cooking[0].manualMealName = '炒面';
  assert.deepEqual(app.read(), before);
});

test('v4 restores an unnamed lunch for editing and both exports restore the named lunch', async () => {
  let app = start();
  app.quick().saveQuickMeal();
  const expected = app.read();
  for (const format of ['v4', 'v4', 'legacy']) {
    if (format === 'v4') { assert.equal((await app.api.exportJournalV4(platform, app.read())).saved, true); }
    else { assert.equal(await app.api.exportJournal(platform, app.read()), true); }
    const restored = start(new Map([['/backup', app.files.get('/backup')]]));
    const preview = await restored.api.chooseJournal(platform);
    restored.api.saveJournal(folder, restored.api.validateRestorePreview(folder, preview));
    app = start(restored.files);
    assert.deepEqual(app.read(), expected);
    const edit = app.quick();
    assert.equal(edit.quickMealId, expected.local.cooking[0].id);
    assert.equal(edit.quickMealName, expected.local.cooking[0].manualMealName ?? '');
    if (!edit.quickMealName) {
      edit.quickMealName = '紫菜饭';
      edit.saveQuickMeal();
      expected.local.cooking[0].manualMealName = '紫菜饭';
      assert.deepEqual(app.read(), expected);
    }
  }
});

test('switching from an auto-opened breakfast to a free lunch creates a separate unnamed meal', () => {
  const app = start(new Map(), 8);
  app.update(data => app.api.saveQuickMeal(data, { day, slot: 'breakfast', name: '牛奶',
    photoId: '1798099999999-abc123', photoMime: 'image/jpeg' }));
  const breakfast = app.read().local.cooking[0];
  const form = app.quick();
  assert.equal(form.quickMealSlot, 'breakfast');
  form.selectQuickMealSlot('lunch');
  form.saveQuickMeal();
  assert.deepEqual(app.read().local.cooking[0], breakfast);
  assert.equal(app.read().local.cooking.length, 2);
  assert.notEqual(app.lunch().id, breakfast.id);
  assert.equal(app.lunch().manualMealName, undefined);
  assert.equal(app.lunch().photoId, undefined);
});

test('naming lunch preserves newer daily state from another editor', () => {
  const app = start();
  app.update(data => app.api.saveQuickMeal(data, { day, slot: 'lunch', name: '', mood: 2, energy: 4, note: '早上' }));
  const edit = app.quick();
  app.update(data => Object.assign(data.life.states[0], { mood: 5, energy: 3, note: '中午' }));
  const expected = app.read();
  edit.quickMealName = '鱼饭';
  edit.saveQuickMeal();
  expected.local.cooking[0].manualMealName = '鱼饭';
  assert.deepEqual(app.read(), expected);
});

test('explicit history edit may change slot and mood while retaining other state', () => {
  const app = start();
  app.update(data => app.api.saveQuickMeal(data, { day, slot: 'lunch', name: '米饭', mood: 3, energy: 2, note: '天气好' }));
  const before = app.lunch();
  app.home.openRecords();
  const history = app.show();
  history.openCookingReview(history.standaloneLogs()[0]);
  history.selectQuickMealSlot('dinner');
  history.quickMealMood = 4;
  history.quickMealName = '   ';
  history.saveQuickMeal();
  assert.deepEqual(app.read().local.cooking, [{ ...before, slot: 'dinner' }]);
  assert.deepEqual(app.read().life.states, [{ id: day, day, mood: 4, energy: 2, note: '天气好' }]);
});
