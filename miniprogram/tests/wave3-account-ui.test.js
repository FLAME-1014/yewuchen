'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
function copy(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
function runPage(pageFile, mocks, wxStub, pageCount, test) {
  const oldPage = global.Page;
  const oldWx = global.wx;
  const oldPages = global.getCurrentPages;
  const target = path.join(root, pageFile);
  const oldTarget = require.cache[target];
  const oldMocks = new Map();
  for (const [relative, exports] of Object.entries(mocks || {})) {
    const resolved = require.resolve(relative, { paths: [path.dirname(target)] });
    oldMocks.set(resolved, require.cache[resolved]);
    require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
  }
  let definition;
  global.Page = function (value) { definition = value; };
  global.wx = wxStub || {};
  global.getCurrentPages = function () { return new Array(pageCount === undefined ? 2 : pageCount); };
  delete require.cache[target];
  try {
    require(target);
    function page(data) {
      const instance = {
        data: copy(data),
        setData: function (patch) { this.data = Object.assign({}, this.data, patch); },
      };
      for (const [name, method] of Object.entries(definition)) {
        if (typeof method === 'function') { instance[name] = method; }
      }
      return instance;
    }
    return test(definition, page);
  } finally {
    if (oldTarget) { require.cache[target] = oldTarget; } else { delete require.cache[target]; }
    for (const [resolved, previous] of oldMocks) {
      if (previous) { require.cache[resolved] = previous; } else { delete require.cache[resolved]; }
    }
    global.Page = oldPage; global.wx = oldWx; global.getCurrentPages = oldPages;
  }
}

const recipe = {
  id: 'recipe-001', name: '番茄炒蛋', category: '家常', difficulty: 'easy', mealSlots: ['dinner'],
  servings: 2, timeMinutes: 15, ingredients: [{ name: '番茄', quantity: 2, unit: '个', pending: false }],
  steps: [{ text: '炒熟', section: null }], source: { url: '', site: '', title: '', via: 'manual', publishedAt: null },
  photoPath: 'wxfile://usr/kept.jpg', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z',
};
const recipesMock = { list: [], drafts: Object.create(null), failDraft: false, failList: false, failPhotoRead: false };
recipesMock.getRecipe = function (id) {
  const found = recipesMock.list.find(function (item) { return item.id === id; });
  return { recipe: found ? copy(found) : null, error: recipesMock.failList ? '本机菜谱读取失败，请重试' : null };
};
recipesMock.listRecipes = function () {
  return recipesMock.failList ? { recipes: [], error: '本机菜谱读取失败，请重试' } : { recipes: copy(recipesMock.list), error: null };
};
recipesMock.readDraft = function (id) { return { draft: copy(recipesMock.drafts[id || 'new'] || null), error: null }; };
recipesMock.saveDraft = function (id, draft) {
  if (recipesMock.failDraft) { return { ok: false, error: '本机草稿保存失败，请重试' }; }
  recipesMock.drafts[id || 'new'] = copy(draft); return { ok: true };
};
recipesMock.removeDraft = function (id) { delete recipesMock.drafts[id || 'new']; return { ok: true }; };
recipesMock.validateDraft = function () { return ''; };
recipesMock.saveRecipe = function (draft) {
  const previous = recipesMock.list.find(function (item) { return item.id === draft.id; });
  const saved = copy(draft); recipesMock.list = recipesMock.list.filter(function (item) { return item.id !== draft.id; }).concat(saved);
  return { ok: true, recipe: saved, previous: previous ? copy(previous) : null };
};
recipesMock.deleteRecipe = function (id) {
  const removed = recipesMock.list.find(function (item) { return item.id === id; });
  recipesMock.list = recipesMock.list.filter(function (item) { return item.id !== id; });
  return { ok: !!removed, recipe: removed, error: removed ? '' : '菜谱已不存在' };
};
recipesMock.localPhotoPath = function (value) { return typeof value === 'string' && value.startsWith('wxfile://usr/'); };
recipesMock.photoError = function () { return ''; };
recipesMock.PHOTO_LIMIT = 5 * 1024 * 1024;
const recipeModules = { '../../utils/personal-recipes': recipesMock, '../../utils/journal': { uniqueId: function () { return 'recipe-001'; } } };

function testAccountUnavailableAndStaleFailure() {
  let ready = false; let loginCalls = 0; let loginError = '';
  let resolveLogin;
  function pendingLogin() {
    loginCalls += 1;
    if (loginError) { return Promise.reject(new Error(loginError)); }
    return new Promise(function (resolve, reject) { resolveLogin = resolve; });
  }
  const repository = {
    serviceStatus: function () { return { ready: ready, message: ready ? '已连接' : '账号服务尚未开通；本机功能仍可使用' }; },
    sessionState: function () { return { phase: 'signed-out' }; },
    login: pendingLogin,
    register: pendingLogin,
  };
  return runPage('pages/account/index.js', { '../../utils/account': { repository: repository, accountFailure: function (error) { return { field: '', message: error.message }; } } },
    { showToast: function () {} }, 2, async function (definition, page) {
      const context = page({ register: false, username: 'local_user', secret: 'private-value', confirm: '', invite: '', busy: false, error: '', fieldError: '', session: null, service: null });
      definition.onShow.call(context); definition.submit.call(context);
      assert.equal(loginCalls, 0); assert.match(context.data.error, /服务尚未开通/);
      definition.selectMode.call(context, { currentTarget: { dataset: { mode: 'register' } } });
      definition.submit.call(context); assert.equal(loginCalls, 0);
      ready = true; definition.onShow.call(context); definition.submit.call(context);
      assert.equal(loginCalls, 1); assert.equal(context.data.busy, true);
      definition.onHide.call(context); assert.equal(context.data.secret, '');
      resolveLogin(); await Promise.resolve(); await Promise.resolve();
      assert.equal(context.data.busy, false, '过期的账号响应不能将离开页面后的状态重新置为 loading');
      loginError = '账号服务暂时无法连接';
      definition.onShow.call(context); definition.submit.call(context);
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
      assert.match(context.data.error, /暂时无法连接/);
      assert.equal(context.data.busy, false, '连接失败后页面保留可重试状态');
    });
}

function testRecipeFailureEmptyPhotoAndReturn() {
  recipesMock.list = []; recipesMock.failList = true; recipesMock.failDraft = false; recipesMock.drafts = Object.create(null);
  let routes = [];
  return runPage('pages/personal-recipes/index.js', recipeModules,
    { navigateTo: function (value) { routes.push(['push', value.url]); }, switchTab: function (value) { routes.push(['tab', value.url]); }, showToast: function () {} }, 1, function (definition, page) {
      const context = page({ items: [], selected: null, error: '', readError: false, photoErrors: {}, mode: 'list', busy: false });
      definition.refresh.call(context);
      assert.equal(context.data.readError, true); assert.equal(context.data.items.length, 0);
      definition.newRecipe.call(context); assert.equal(routes.length, 0, '读取失败时不得把损坏存储伪装成空菜谱库');
      recipesMock.failList = false; recipesMock.list = [copy(recipe)]; definition.refresh.call(context);
      assert.equal(context.data.readError, false); assert.equal(context.data.items.length, 1);
      definition.openRecipe.call(context, { currentTarget: { dataset: { index: 0 } } });
      assert.match(routes.pop()[1], /recipe-001/);
      recipesMock.list = [copy(recipe)];
      definition.onLoad.call(context, { id: 'recipe-001' }); definition.refresh.call(context);
      definition.photoFailed.call(context, { currentTarget: { dataset: { id: 'recipe-001' } } });
      assert.equal(context.data.selected.photoPath, recipe.photoPath, 'broken photo presentation cannot clear the saved photo or recipe');
      assert.equal(context.data.photoErrors['recipe-001'], true);
      definition.back.call(context); assert.deepEqual(routes.pop(), ['tab', '/pages/recipes/index']);
    });
}

function editorWx() {
  const calls = { dialogs: [], enabled: [], disabled: 0, back: 0, redirect: [], toast: [], chosen: 0, discarded: [] };
  return { calls: calls, wx: {
    onNeedPrivacyAuthorization: function () {},
    enableAlertBeforeUnload: function (options) { calls.enabled.push(options.message); },
    disableAlertBeforeUnload: function () { calls.disabled += 1; },
    showModal: function (options) { calls.dialogs.push(options); },
    showToast: function (options) { calls.toast.push(options); },
    navigateBack: function (options) { calls.back += 1; if (options && options.success) options.success(); },
    redirectTo: function (options) { calls.redirect.push(options.url); if (options && options.success) options.success(); },
    chooseMedia: function (options) { calls.chosen += 1; options.fail({ errMsg: 'chooseMedia:fail permission denied' }); },
  } };
}

function testEditorExitDraftPhotoAndSave() {
  recipesMock.list = []; recipesMock.failDraft = false; recipesMock.drafts = Object.create(null);
  const harness = editorWx();
  return runPage('pages/recipe-edit/index.js', recipeModules, harness.wx, 1, function (definition, page) {
    const context = page({ draft: null, slotFlags: {}, stepsText: '', isNew: true, busy: false, error: '', loadError: '',
      dirty: false, draftSaved: false, photoBusy: false, photoUnavailable: false, showPrivacy: false, privacyName: '隐私保护指引' });
    definition.onLoad.call(context, {});
    definition.updateField.call(context, { currentTarget: { dataset: { field: 'name' } }, detail: { value: '新菜谱' } });
    assert.equal(context.data.dirty, true); assert.equal(context.data.draftSaved, true);
    assert.match(harness.calls.enabled.at(-1), /草稿已留在本机/);
    definition.choosePhoto.call(context);
    assert.equal(context.data.draft.photoPath, null); assert.equal(context.data.photoBusy, false);
    assert.match(context.data.error, /检查隐私保护指引/);
    definition.cancel.call(context);
    assert.match(harness.calls.dialogs.at(-1).content, /草稿会留在本机/);
    harness.calls.dialogs.at(-1).success({ confirm: false });
    assert.equal(harness.calls.redirect.length, 0); assert.equal(context.data.draft.name, '新菜谱');
    definition.cancel.call(context); harness.calls.dialogs.at(-1).success({ confirm: true });
    assert.deepEqual(harness.calls.redirect, ['/pages/personal-recipes/index']);
    assert.equal(recipesMock.drafts.new.name, '新菜谱');
    assert.equal(harness.calls.disabled, 1, '退出编辑前关闭保存成功后的系统级离开警告');
  });
}

function testEditorWriteFailureAndSaveBack() {
  recipesMock.list = []; recipesMock.drafts = Object.create(null); recipesMock.failDraft = true;
  const failed = editorWx();
  return Promise.resolve(runPage('pages/recipe-edit/index.js', recipeModules, failed.wx, 1, function (definition, page) {
    const context = page({ draft: null, slotFlags: {}, stepsText: '', isNew: true, busy: false, error: '', loadError: '',
      dirty: false, draftSaved: false, photoBusy: false, photoUnavailable: false, showPrivacy: false, privacyName: '隐私保护指引' });
    definition.onLoad.call(context, {});
    definition.updateField.call(context, { currentTarget: { dataset: { field: 'name' } }, detail: { value: '尚未保存' } });
    assert.equal(context.data.draftSaved, false); assert.match(context.data.error, /草稿保存失败/);
    definition.cancel.call(context); assert.match(failed.calls.dialogs.at(-1).content, /还没有写入/);
    recipesMock.failDraft = false; failed.calls.dialogs.at(-1).success({ confirm: true });
    assert.equal(recipesMock.drafts.new.name, '尚未保存', '离开操作重试持久化草稿');
  })).then(function () {
    recipesMock.failDraft = false; recipesMock.drafts = Object.create(null); recipesMock.list = [copy(recipe)];
    const harness = editorWx();
    return runPage('pages/recipe-edit/index.js', recipeModules, harness.wx, 2, function (definition, page) {
      const context = page({ draft: null, slotFlags: {}, stepsText: '', isNew: false, busy: false, error: '', loadError: '',
        dirty: false, draftSaved: false, photoBusy: false, photoUnavailable: false, showPrivacy: false, privacyName: '隐私保护指引' });
      definition.onLoad.call(context, { id: recipe.id }); definition.save.call(context);
      assert.equal(harness.calls.back, 1); assert.equal(harness.calls.dialogs.length, 0);
      assert.equal(context.data.dirty, false); assert.equal(recipesMock.drafts[recipe.id], undefined);
      assert.equal(recipesMock.list[0].id, recipe.id);
    });
  });
}

function testPhotoFileFailureKeepsOriginalAndCleansCandidate() {
  recipesMock.list = [copy(recipe)]; recipesMock.drafts = Object.create(null); recipesMock.failDraft = false;
  const harness = editorWx();
  harness.wx.chooseMedia = function (options) { options.success({ tempFiles: [{ tempFilePath: 'wxfile://tmp/selected.jpg', size: 2048 }] }); };
  harness.wx.getFileSystemManager = function () {
    return {
      saveFile: function (options) { options.success({ savedFilePath: 'wxfile://usr/failed-candidate.jpg' }); },
      readFile: function (options) { options.fail({ errMsg: 'read failed' }); },
      removeSavedFile: function (options) { harness.calls.discarded.push(options.filePath); },
    };
  };
  return runPage('pages/recipe-edit/index.js', recipeModules, harness.wx, 2, function (definition, page) {
    const context = page({ draft: null, slotFlags: {}, stepsText: '', isNew: false, busy: false, error: '', loadError: '',
      dirty: false, draftSaved: false, photoBusy: false, photoUnavailable: false, showPrivacy: false, privacyName: '隐私保护指引' });
    definition.onLoad.call(context, { id: recipe.id }); definition.choosePhoto.call(context);
    assert.equal(context.data.draft.photoPath, recipe.photoPath, '照片读取失败保留原照片');
    assert.deepEqual(harness.calls.discarded, ['wxfile://usr/failed-candidate.jpg']);
    assert.equal(context.data.photoBusy, false); assert.match(context.data.error, /原稿仍保留/);
  });
}

function testSettingsAccessErrorsAndPrivacyScope() {
  let result = { error: { message: '本机记录读取失败，请重试' }, journal: null };
  let saveCalls = 0; let clearing; const navigation = [];
  const state = { readJournal: function () { return result; }, updateJournal: function () { saveCalls += 1; return { ok: false, error: { message: '保存失败' } }; } };
  const account = { repository: { sessionState: function () { return { phase: 'signed-out' }; }, serviceStatus: function () { return { ready: false }; } } };
  const wx = { showToast: function () {}, navigateTo: function (value) { navigation.push(value.url); }, switchTab: function (value) { navigation.push(value.url); },
    showModal: function (options) { clearing = options; } };
  return runPage('pages/settings/index.js', { '../../utils/state': state, '../../utils/storage': { remove: function () {} },
    '../../utils/journal': { newJournal: function () { return { local: {} }; } }, '../../utils/account': account }, wx, 1, function (definition, page) {
    const context = page({ waterGoalMl: '2000', sleepGoalMinutes: '480', workoutGoalMinutes: '30', clearStep: 0, clearText: '', accountSummary: '', goalsReady: false, error: '' });
    definition.onShow.call(context); assert.match(context.data.error, /读取失败/); definition.saveGoals.call(context); assert.equal(saveCalls, 0);
    definition.goAccount.call(context); definition.goRecipes.call(context); assert.deepEqual(navigation, ['/pages/account/index', '/pages/personal-recipes/index']);
    definition.beginClear.call(context); assert.match(clearing.content, /个人菜谱、草稿、照片和账号保留/);
    result = { error: null, journal: { local: { waterGoalMl: 1750, sleepGoalMinutes: 450, workoutGoalMinutes: 35 } } };
    definition.refresh.call(context); assert.equal(context.data.goalsReady, true); assert.equal(context.data.waterGoalMl, '1750');
    definition.back.call(context); assert.equal(navigation.at(-1), '/pages/today/index');
    const wxml = fs.readFileSync(path.join(root, 'pages/settings/index.wxml'), 'utf8');
    assert.match(wxml, /本机个人菜谱/); assert.match(wxml, /账号与登录/);
    assert.match(wxml, /系统通知与订阅提醒暂不提供/); assert.match(wxml, /系统健康读取/);
  });
}

(async function run() {
  await testAccountUnavailableAndStaleFailure();
  testRecipeFailureEmptyPhotoAndReturn();
  testEditorExitDraftPhotoAndSave();
  await testEditorWriteFailureAndSaveBack();
  testPhotoFileFailureKeepsOriginalAndCleansCandidate();
  testSettingsAccessErrorsAndPrivacyScope();
  console.log('PASS W3-E 账号失败、菜谱错误空态/照片、草稿离开/保存返回、设置入口/删除范围');
})().catch(function (error) {
  console.error('[FAIL] W3-E: ' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});
