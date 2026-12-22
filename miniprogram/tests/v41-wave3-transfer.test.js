var assert = require('assert');
var transfer = require('../utils/transfer');
var personal = require('../utils/personal-recipes');
var state = require('../utils/state');
var model = require('../utils/journal');

var journalKey = 'flame.wx.journal.v3';
var backupKey = 'flame.wx.journal.v3.backup';
var recipeKey = 'flame.wx.personal-recipes.v1';
var draftKey = 'flame.wx.personal-recipe-drafts.v1';
var pendingKey = 'flame.wx.transfer.commit-pending';

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function withWxStorage(values, action, behavior) {
  var previous = global.wx;
  var writes = 0;
  global.wx = {
    env: { USER_DATA_PATH: '/sandbox/user' },
    getStorageSync: function (key) {
      if (behavior && behavior.get) { return behavior.get(key, values); }
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : '';
    },
    setStorageSync: function (key, value) {
      writes++;
      if (behavior && behavior.set) { behavior.set(key, value, values); }
      values[key] = clone(value);
    },
    removeStorageSync: function (key) {
      if (behavior && behavior.remove) { behavior.remove(key, values); }
      delete values[key];
    }
  };
  try { return action(values, function () { return writes; }); }
  finally { if (previous === undefined) { delete global.wx; } else { global.wx = previous; } }
}
function recipe(id, photoPath) {
  return { id: id, name: '番茄鸡蛋面', category: '一人食', difficulty: 'easy', mealSlots: ['dinner'], servings: 1, timeMinutes: 15,
    ingredients: [{ name: '番茄', quantity: 1, unit: '个', pending: false, raw: '', reason: '' }],
    steps: [{ text: '煮面，加入番茄和鸡蛋。', section: '煮制' }], source: null, photoPath: photoPath,
    createdAt: '2026-12-20T08:00:00.000Z', updatedAt: '2026-12-21T08:00:00.000Z' };
}
function draft(id, name, photoPath) {
  return { id: id, name: name, category: '试做', difficulty: '', mealSlots: ['lunch'], servings: null, timeMinutes: null,
    ingredients: [{ name: '青菜', quantity: null, unit: '把', pending: true, raw: '一把', reason: '待称重' }],
    steps: [{ text: '洗净切好。', section: '' }], source: null, photoPath: photoPath,
    createdAt: '2026-12-20T08:00:00.000Z', updatedAt: '2026-12-21T08:00:00.000Z' };
}
function personalSeed() {
  return { recipes: [recipe('recipe-123', '/sandbox/user/dinner.jpg')],
    drafts: { new: draft('draft-123', '青菜待试', '/sandbox/user/draft.jpg') } };
}
function lifeDoc(data) { return { kind: transfer.LIFE_KIND, version: 1, data: data }; }
function withPage(action) {
  var previous = global.Page;
  var definition;
  global.Page = function (value) { definition = value; };
  var resolved = require.resolve('../pages/data-tools/index');
  delete require.cache[resolved];
  try { require(resolved); } finally {
    delete require.cache[resolved];
    if (previous === undefined) { delete global.Page; } else { global.Page = previous; }
  }
  var page = { data: clone(definition.data) };
  page.setData = function (patch) { Object.keys(patch).forEach(function (key) { page.data[key] = patch[key]; }); };
  Object.keys(definition).forEach(function (key) { if (key !== 'data') { page[key] = definition[key]; } });
  action(page);
}

var cases = [
  { name: '完整备份往返 Journal、独立菜谱和草稿并清除照片路径', run: function () {
    var values = {};
    withWxStorage(values, function (store) {
      var original = model.newJournal();
      original.local.waterGoalMl = 1750;
      original.life.states = [{ id: '2026-12-21', day: '2026-12-21', mood: 4, energy: null, note: '晚饭后散步 🙂' }];
      assert.strictEqual(state.writeJournal(original).ok, true);
      var personalData = personalSeed();
      store[recipeKey] = personalData.recipes;
      store[draftKey] = personalData.drafts;
      var snapshot = transfer.captureLocalSnapshot();
      var exported = transfer.makeBackupDocument(snapshot.journal, snapshot.personal);
      assert.strictEqual(exported.personal.recipes[0].photoPath, null);
      assert.strictEqual(exported.personal.drafts.new.photoPath, null);
      assert.strictEqual(JSON.stringify(exported).indexOf('/sandbox/user/dinner.jpg'), -1);
      var unicodeRoundTrip = transfer.validateBackup(JSON.stringify(exported));
      assert.strictEqual(unicodeRoundTrip.journal.life.states[0].note, '晚饭后散步 🙂');
      store[recipeKey] = [recipe('recipe-local', null)];
      store[draftKey] = {};
      var current = transfer.captureLocalSnapshot();
      var preview = transfer.previewBackupRestore(current.journal, unicodeRoundTrip, current);
      assert.ok(preview.summary.indexOf('照片图片文件不包含') >= 0);
      var applied = transfer.applyBackupPreview(preview);
      assert.strictEqual(applied.ok, true);
      assert.strictEqual(store[recipeKey][0].id, 'recipe-123');
      assert.strictEqual(store[recipeKey][0].photoPath, null);
      assert.strictEqual(store[draftKey].new.name, '青菜待试');
      assert.strictEqual(store[draftKey].new.photoPath, null);
      assert.strictEqual(state.readJournal().journal.life.states[0].note, '晚饭后散步 🙂');
    });
  } },
  { name: '提交标记写入失败但三份资料已生效时仍报告成功', run: function () {
    var values = {};
    withWxStorage(values, function (store) {
      var current = model.newJournal();
      current.local.waterGoalMl = 1750;
      assert.strictEqual(state.writeJournal(current).ok, true);
      store[recipeKey] = [recipe('recipe-old', null)];
      store[draftKey] = { new: draft('draft-old', '旧草稿', null) };
      var snapshot = transfer.captureLocalSnapshot();
      var backup = transfer.makeBackupDocument(snapshot.journal, snapshot.personal);
      backup.local.waterGoalMl = 2500;
      backup.personal.recipes = [recipe('recipe-new', null)];
      backup.personal.drafts = { new: draft('draft-new', '新草稿', null) };
      var preview = transfer.previewBackupRestore(snapshot.journal, transfer.validateBackup(backup), snapshot);
      var result = transfer.applyBackupPreview(preview);
      assert.strictEqual(result.ok, true);
      assert.strictEqual(state.readJournal().journal.local.waterGoalMl, 2500);
      assert.strictEqual(store[recipeKey][0].id, 'recipe-new');
      assert.strictEqual(store[draftKey].new.id, 'draft-new');
      assert.strictEqual(Object.prototype.hasOwnProperty.call(store, pendingKey), false);
    }, { set: function (key, value) {
      if (key === pendingKey && value.phase === 'committed') { throw new Error('synthetic commit marker write failure'); }
    } });
  } },
  { name: '已生效恢复的标记清理失败时保留可恢复警告', run: function () {
    var values = {};
    var failCleanup = true;
    withWxStorage(values, function (store) {
      var current = model.newJournal();
      current.local.waterGoalMl = 1750;
      assert.strictEqual(state.writeJournal(current).ok, true);
      store[recipeKey] = [recipe('recipe-old', null)];
      store[draftKey] = { new: draft('draft-old', '旧草稿', null) };
      var snapshot = transfer.captureLocalSnapshot();
      var backup = transfer.makeBackupDocument(snapshot.journal, snapshot.personal);
      backup.local.waterGoalMl = 2500;
      backup.personal.recipes = [recipe('recipe-new', null)];
      backup.personal.drafts = { new: draft('draft-new', '新草稿', null) };
      var preview = transfer.previewBackupRestore(snapshot.journal, transfer.validateBackup(backup), snapshot);
      var result = transfer.applyBackupPreview(preview);
      assert.strictEqual(result.ok, true);
      assert.strictEqual(result.error.code, 'recovery-pending');
      assert.strictEqual(state.readJournal().journal.local.waterGoalMl, 2500);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(store, pendingKey), true);
      failCleanup = false;
      assert.strictEqual(transfer.recoverPendingTransaction().ok, true);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(store, pendingKey), false);
    }, { set: function (key, value) {
      if (key === pendingKey && value.phase === 'committed') { throw new Error('synthetic commit marker write failure'); }
    }, remove: function (key) {
      if (key === pendingKey && failCleanup) { throw new Error('synthetic marker cleanup failure'); }
    } });
  } },
  { name: '个人菜谱和草稿备份只保留明确字段并清除嵌套敏感值', run: function () {
    var values = {};
    withWxStorage(values, function (store) {
      assert.strictEqual(state.writeJournal(model.newJournal()).ok, true);
      var localRecipe = recipe('recipe-unknown', '/sandbox/user/recipe.jpg');
      localRecipe.authToken = 'synthetic-recipe-token';
      localRecipe.photoBytes = [1, 2, 3];
      localRecipe.metadata = { originalPhotoPath: '/sandbox/user/recipe-private.jpg' };
      localRecipe.ingredients[0].metadata = { originalPhotoPath: '/sandbox/user/ingredient-private.jpg' };
      localRecipe.steps[0].metadata = { originalPhotoPath: '/sandbox/user/step-private.jpg' };
      localRecipe.source = { url: '', site: 'example.invalid', title: '', via: 'manual', publishedAt: null,
        metadata: { originalPhotoPath: '/sandbox/user/source-private.jpg' } };
      var localDraft = draft('draft-unknown', '带扩展字段的草稿', '/sandbox/user/draft.jpg');
      localDraft.authToken = 'synthetic-draft-token';
      localDraft.photoBytes = [4, 5, 6];
      localDraft.metadata = { originalPhotoPath: '/sandbox/user/draft-private.jpg' };
      localDraft.ingredients[0].metadata = { originalPhotoPath: '/sandbox/user/draft-ingredient-private.jpg' };
      assert.strictEqual(personal.saveRecipe(localRecipe).ok, true);
      assert.strictEqual(personal.saveDraft('', localDraft).ok, true);
      var snapshot = transfer.captureLocalSnapshot();
      var exported = transfer.makeBackupDocument(snapshot.journal, snapshot.personal);
      var direct = transfer.makeBackupDocument(snapshot.journal, { recipes: store[recipeKey], drafts: store[draftKey] });
      [exported, direct].forEach(function (document) {
        var json = JSON.stringify(document);
        assert.strictEqual(json.indexOf('synthetic-'), -1);
        assert.strictEqual(json.indexOf('private.jpg'), -1);
        assert.strictEqual(Object.prototype.hasOwnProperty.call(document.personal.recipes[0], 'authToken'), false);
        assert.strictEqual(document.personal.recipes[0].photoPath, null);
        assert.strictEqual(document.personal.drafts.new.photoPath, null);
        assert.strictEqual(transfer.validateBackup(document).personal.recipes[0].id, 'recipe-unknown');
      });
    });
  } },
  { name: '导出和完整备份预览清楚说明照片图片文件被排除', run: function () {
    var fs = require('fs');
    var wxml = fs.readFileSync(require.resolve('../pages/data-tools/index.wxml'), 'utf8');
    assert.ok(wxml.indexOf('照片图片文件不包含在导出或恢复文件中') >= 0);
    assert.ok(wxml.indexOf('照片不会随文件恢复') >= 0);
  } },
  { name: 'life-v1 缺席类别与空类别不清除本机内容', run: function () {
    var current = model.newJournal();
    current.plans = [{ id: 'local-plan', day: '2026-12-21', title: '本机计划', done: false }];
    var preview = transfer.previewLifeTransfer(current, lifeDoc({ health: [] }), { health: true });
    assert.deepStrictEqual(preview.journal.plans, current.plans);
    assert.deepStrictEqual(preview.journal.entries, current.entries);
  } },
  { name: '相同 source/sourceId 和内容重复跳过', run: function () {
    var row = { id: 'h-1', kind: 'water', day: '2026-12-21', amount: 250, label: '', start: '', end: '', source: 'fixture', sourceId: 'same-1' };
    var preview = transfer.previewLifeTransfer(model.newJournal(), lifeDoc({ health: [row, clone(row)] }), { health: true });
    assert.strictEqual(preview.journal.entries.length, 1);
    assert.strictEqual(preview.duplicates, 1);
  } },
  { name: '冲突 source/sourceId 保留本机并在预览中报告', run: function () {
    var current = model.newJournal();
    current.entries = [{ id: 'local-health', kind: 'sport', day: '2026-12-21', amount: 20, label: '散步', start: '', end: '', source: 'fixture', sourceId: 'walk-1' }];
    var incoming = { id: 'incoming-health', kind: 'workout', day: '2026-12-21', amount: 30, label: '散步', start: '', end: '', source: 'fixture', sourceId: 'walk-1' };
    var preview = transfer.previewLifeTransfer(current, lifeDoc({ health: [incoming] }), { health: true });
    assert.strictEqual(preview.conflicts, 1);
    assert.strictEqual(preview.journal.entries.length, 1);
    assert.strictEqual(preview.journal.entries[0].amount, 20);
    assert.ok(preview.details.some(function (item) { return item.status === '冲突' && item.reason.indexOf('稳定来源 ID') >= 0; }));
  } },
  { name: 'life-v1 未知根字段和记录字段均拒绝', run: function () {
    var root = lifeDoc({ states: [{ day: '2026-12-21', mood: 3, energy: null, note: '' }] });
    root.extra = true;
    assert.throws(function () { transfer.validateLifeTransfer(root); }, /字段/);
    var recordExtra = lifeDoc({ states: [{ day: '2026-12-21', mood: 3, energy: null, note: '', extra: 'x' }] });
    assert.throws(function () { transfer.validateLifeTransfer(recordExtra); }, /字段/);
  } },
  { name: '选择目标需要独立第二次确认，取消时零写入', run: function () {
    var values = {};
    withWxStorage(values, function (store, writeCount) {
      var current = model.newJournal();
      assert.strictEqual(state.writeJournal(current).ok, true);
      var baseline = writeCount();
      var modalCount = 0;
      global.wx.showModal = function (options) {
        modalCount++;
        options.success(modalCount === 1 ? { confirm: true } : { confirm: false });
      };
      global.wx.showToast = function () {};
      withPage(function (page) {
        page.data.previewKind = 'life'; page.data.confirmChecked = true; page.data.previewCanApply = true; page.data.fileBusy = false;
        page._lifeSelection = { goals: true };
        page._pendingLifePreview = { journal: model.newJournal() };
        page.confirmImport();
        assert.strictEqual(modalCount, 2);
        assert.strictEqual(writeCount(), baseline);
        assert.strictEqual(page.data.previewWarning, '目标替换已取消，本机资料未更改');
        assert.deepStrictEqual(store[journalKey], current);
      });
    });
  } },
  { name: '第一步确认取消时不写 Journal 或菜谱键', run: function () {
    var values = {};
    withWxStorage(values, function (store, writeCount) {
      var current = model.newJournal(); assert.strictEqual(state.writeJournal(current).ok, true);
      store[recipeKey] = [recipe('recipe-123', null)];
      store[draftKey] = { new: draft('draft-123', '草稿', null) };
      var baseline = writeCount();
      global.wx.showModal = function (options) { options.success({ confirm: false }); };
      global.wx.showToast = function () {};
      withPage(function (page) {
        page.data.previewKind = 'backup'; page.data.confirmChecked = true; page.data.previewCanApply = true; page.data.fileBusy = false;
        page._pendingBackup = {}; page.confirmImport();
        assert.strictEqual(writeCount(), baseline);
        assert.strictEqual(store[recipeKey][0].id, 'recipe-123');
        assert.strictEqual(store[draftKey].new.name, '草稿');
        page.data.previewKind = 'backup';
        page.data.confirmChecked = true;
        page.cancelPreview();
        assert.strictEqual(writeCount(), baseline);
      });
    });
  } },
  { name: '过期的 Journal 哈希预览拒绝写入', run: function () {
    var values = {};
    withWxStorage(values, function (store, writeCount) {
      var current = model.newJournal(); assert.strictEqual(state.writeJournal(current).ok, true);
      var preview = transfer.previewLifeTransfer(current, lifeDoc({ health: [] }), { health: true });
      state.updateJournal(function (next) { next.local.waterGoalMl = 1500; return next; });
      var baseline = writeCount();
      var result = transfer.applyLifePreview(preview);
      assert.strictEqual(result.ok, false);
      assert.strictEqual(result.error.code, 'stale-preview');
      assert.strictEqual(writeCount(), baseline);
      assert.strictEqual(state.readJournal().journal.local.waterGoalMl, 1500);
    });
  } },
  { name: '独立菜谱变化也会使完整备份预览过期', run: function () {
    var values = {};
    withWxStorage(values, function (store, writeCount) {
      assert.strictEqual(state.writeJournal(model.newJournal()).ok, true);
      store[recipeKey] = [recipe('recipe-123', null)];
      store[draftKey] = {};
      var snapshot = transfer.captureLocalSnapshot();
      var document = transfer.makeBackupDocument(snapshot.journal, snapshot.personal);
      var preview = transfer.previewBackupRestore(snapshot.journal, document, snapshot);
      store[recipeKey][0].name = '用户后续改名';
      var baseline = writeCount();
      var result = transfer.applyBackupPreview(preview);
      assert.strictEqual(result.ok, false);
      assert.strictEqual(result.error.code, 'stale-preview');
      assert.strictEqual(writeCount(), baseline);
      assert.strictEqual(store[recipeKey][0].name, '用户后续改名');
    });
  } },
  { name: '菜谱草稿写入失败时保留恢复标记并可回滚三份资料', run: function () {
    var values = {};
    var failDraft = true;
    withWxStorage(values, function (store) {
      var current = model.newJournal(); current.local.waterGoalMl = 1250;
      assert.strictEqual(state.writeJournal(current).ok, true);
      store[recipeKey] = [recipe('recipe-old', null)];
      store[draftKey] = { new: draft('draft-old', '旧草稿', null) };
      var oldRecipes = clone(store[recipeKey]); var oldDrafts = clone(store[draftKey]);
      var snapshot = transfer.captureLocalSnapshot();
      var backup = transfer.makeBackupDocument(snapshot.journal, snapshot.personal);
      backup.personal.recipes = [recipe('recipe-new', null)];
      backup.personal.drafts = { new: draft('draft-new', '新草稿', null) };
      var parsed = transfer.validateBackup(backup);
      var preview = transfer.previewBackupRestore(snapshot.journal, parsed, snapshot);
      var result = transfer.applyBackupPreview(preview);
      assert.strictEqual(result.ok, false);
      assert.strictEqual(result.error.code, 'recovery-pending');
      assert.ok(store[pendingKey]);
      assert.strictEqual(store[pendingKey].phase, 'pending');
      assert.ok(personal.listRecipes().error.indexOf('等待迁移恢复') >= 0);
      assert.deepStrictEqual(state.readJournal().journal, current);
      assert.deepStrictEqual(store[recipeKey], oldRecipes);
      assert.deepStrictEqual(store[draftKey], oldDrafts);
      failDraft = false;
      assert.strictEqual(transfer.recoverPendingTransaction().ok, true);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(store, pendingKey), false);
      assert.deepStrictEqual(state.readJournal().journal, current);
    }, { set: function (key, value, store) {
      if (key === draftKey && failDraft) { store[key] = clone(value); throw new Error('synthetic draft store failure'); }
    } });
  } },
  { name: '重新导入同一 life-v1 文件幂等跳过已导入内容', run: function () {
    var values = {};
    withWxStorage(values, function () {
      assert.strictEqual(state.writeJournal(model.newJournal()).ok, true);
      var doc = lifeDoc({ states: [{ day: '2026-12-21', mood: 4, energy: null, note: '再来一碗 🙂' }] });
      var firstPreview = transfer.previewLifeTransfer(state.readJournal().journal, doc, { states: true });
      assert.strictEqual(transfer.applyLifePreview(firstPreview).ok, true);
      var secondPreview = transfer.previewLifeTransfer(state.readJournal().journal, doc, { states: true });
      assert.strictEqual(secondPreview.added, 0);
      assert.strictEqual(secondPreview.duplicates, 1);
      assert.strictEqual(transfer.applyLifePreview(secondPreview).ok, true);
      assert.strictEqual(state.readJournal().journal.life.states.length, 1);
    });
  } }
];

(async function () {
  var passed = 0;
  var failed = 0;
  for (var i = 0; i < cases.length; i++) {
    try { await cases[i].run(); passed++; console.log('PASS ' + cases[i].name); }
    catch (error) { failed++; console.error('FAIL ' + cases[i].name + ': ' + (error && error.stack ? error.stack : error)); }
  }
  console.log('RESULT ' + passed + ' passed, ' + failed + ' failed');
  if (failed) { process.exitCode = 1; }
})();
