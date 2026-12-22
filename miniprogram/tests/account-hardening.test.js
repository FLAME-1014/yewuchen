'use strict';

const assert = require('node:assert/strict');

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function recipePayload(id) {
  const payload = {
    name: '番茄鸡蛋', category: '家常菜', difficulty: 'easy', mealSlots: ['dinner'],
    servings: 1, timeMinutes: 15,
    ingredients: [{ name: '番茄', quantity: 2, unit: '个', pending: false }],
    steps: [{ text: '炒熟', section: null }], source: null,
  };
  if (id) { payload.id = id; }
  return payload;
}

function loadAccount() {
  const path = require.resolve('../utils/account');
  delete require.cache[path];
  return require('../utils/account');
}

function loadRecipes() {
  const paths = ['../utils/personal-recipes', '../utils/storage', '../utils/journal'];
  paths.forEach(function (path) { delete require.cache[require.resolve(path)]; });
  return require('../utils/personal-recipes');
}

async function testAccountBoundary() {
  const account = loadAccount();
  let calls = [];
  const blocked = account.createAccountRepository({
    transport: function (request) { calls.push(request); return Promise.resolve({ statusCode: 200, data: {} }); },
  });
  await assert.rejects(blocked.login('demo_user', 'password123'), function (error) {
    return error.code === 'service-unconfigured';
  });
  assert.equal(calls.length, 0, '没有 serviceUrl 时不得发请求');
  assert.throws(function () { account.normalizeServiceAddress('http://api.example.com'); }, /HTTPS/);
  assert.throws(function () { account.normalizeServiceAddress('https://127.0.0.1:3001'); }, /HTTPS/);
  assert.doesNotThrow(function () { account.normalizeServiceAddress('https://api.example.com:443'); });

  let now = Date.parse('2026-12-21T00:00:00.000Z');
  const requests = [];
  const repository = account.createAccountRepository({
    serviceUrl: 'https://api.example.com', domainApproved: true, reviewApproved: true,
    now: function () { return now; },
    transport: function (request) {
      requests.push(clone(request));
      if (request.url.endsWith('/auth/login')) {
        return Promise.resolve({ statusCode: 200, data: {
          user: { id: 'user-one', username: 'demo_user', createdAt: '2026-12-20T00:00:00.000Z' },
          token: 'token-one', expiresAt: '2026-12-22T00:00:00.000Z',
        } });
      }
      if (request.url.endsWith('/my/recipes')) {
        return Promise.resolve({ statusCode: 200, data: { recipes: [] } });
      }
      if (request.url.endsWith('/auth/logout')) { return Promise.resolve({ statusCode: 200, data: {} }); }
      return Promise.resolve({ statusCode: 200, data: {} });
    },
  });
  await repository.login('demo_user', 'password123');
  await repository.privateRequest('POST', '/my/recipes', recipePayload(), 200);
  const requestText = requests.map(function (request) { return JSON.stringify(request.data || ''); }).join('\n').toLowerCase();
  assert.equal(/water|sleep|workout|journal|health|reminder|life/.test(requestText), false,
    '账号与私有菜谱请求不得携带健康、生活或餐食记录');
  const privateRequest = requests.filter(function (request) { return request.url.endsWith('/my/recipes'); })[0];
  assert.deepEqual(Object.keys(privateRequest.data).sort(), Object.keys(recipePayload()).filter(function (key) { return key !== 'id'; }).sort());

  let logoutCalls = 0;
  const raceRepository = account.createAccountRepository({
    serviceUrl: 'https://api.example.com', domainApproved: true, reviewApproved: true,
    transport: function (request) {
      if (request.url.endsWith('/auth/login')) {
        return Promise.resolve({ statusCode: 200, data: {
          user: { id: 'user-one', username: 'demo_user', createdAt: '2026-12-20T00:00:00.000Z' },
          token: 'token-one', expiresAt: '2026-12-22T00:00:00.000Z',
        } });
      }
      if (request.url.endsWith('/auth/logout')) { logoutCalls += 1; }
      return Promise.resolve({ statusCode: 200, data: {} });
    },
  });
  await raceRepository.login('demo_user', 'password123');
  const logout = raceRepository.logout();
  const nextLogin = raceRepository.login('demo_user', 'password123');
  await Promise.allSettled([logout, nextLogin]);
  assert.equal(logoutCalls, 0, '退出后立刻重新登录时不得发送旧会话退出请求');
  assert.equal(raceRepository.sessionState().phase, 'signed-in');

  let delayedCalls = 0;
  const delayedRepository = account.createAccountRepository({
    serviceUrl: 'https://api.example.com', domainApproved: true, reviewApproved: true,
    transport: function (request) {
      if (request.url.endsWith('/auth/login')) {
        return Promise.resolve({ statusCode: 200, data: {
          user: { id: 'user-one', username: 'demo_user', createdAt: '2026-12-20T00:00:00.000Z' },
          token: 'token-one', expiresAt: '2026-12-22T00:00:00.000Z',
        } });
      }
      if (request.url.endsWith('/my/recipes')) { delayedCalls += 1; }
      return Promise.resolve({ statusCode: 200, data: {} });
    },
  });
  await delayedRepository.login('demo_user', 'password123');
  const oldRequest = delayedRepository.privateRequest('GET', '/my/recipes', undefined, 200);
  const immediateLogout = delayedRepository.logout();
  await assert.rejects(oldRequest, function (error) { return error.code === 'session-changed'; });
  await immediateLogout;
  assert.equal(delayedCalls, 0, '退出后尚未发出的私有请求必须被取消');

  const invalidatingRepository = account.createAccountRepository({
    serviceUrl: 'https://api.example.com', domainApproved: true, reviewApproved: true,
    transport: function (request) {
      if (request.url.endsWith('/auth/login')) {
        return Promise.resolve({ statusCode: 200, data: {
          user: { id: 'user-one', username: 'demo_user', createdAt: '2026-12-20T00:00:00.000Z' },
          token: 'token-one', expiresAt: '2026-12-22T00:00:00.000Z',
        } });
      }
      return Promise.resolve({ statusCode: 401, data: { error: '会话无效或已过期' } });
    },
  });
  await invalidatingRepository.login('demo_user', 'password123');
  await assert.rejects(invalidatingRepository.privateRequest('GET', '/my/recipes', undefined, 200), function (error) {
    return error.statusCode === 401;
  });
  assert.equal(invalidatingRepository.sessionState().phase, 'signed-out', '私有请求 401 后必须清除当前会话');

  now = Date.parse('2026-12-23T00:00:00.000Z');
  assert.equal(repository.sessionState().phase, 'signed-out', '自然过期后不得继续展示账号会话');
}

function testLocalRecipeBoundary() {
  const previousWx = global.wx;
  const values = new Map();
  global.wx = {
    env: { USER_DATA_PATH: 'http://usr' },
    getStorageSync: function (key) { return values.has(key) ? clone(values.get(key)) : ''; },
    setStorageSync: function (key, value) { values.set(key, clone(value)); },
    removeStorageSync: function (key) { values.delete(key); },
  };
  try {
    const recipes = loadRecipes();
    const draft = recipePayload('draft-one');
    draft.photoPath = 'http://usr/photo.jpg';
    draft.createdAt = '2026-12-21T00:00:00.000Z';
    draft.updatedAt = draft.createdAt;
    assert.equal(recipes.localPhotoPath('http://usr/photo.jpg'), true);
    assert.equal(recipes.localPhotoPath('wxfile://usr/photo.jpg'), true, '跨平台本地用户文件协议应保持可读');
    assert.equal(recipes.localPhotoPath('https://example.com/photo.jpg'), false);
    assert.equal(recipes.saveDraft('', draft).ok, true, '新建草稿应写入稳定的 new 槽位');
    assert.equal(recipes.readDraft('').draft.id, 'draft-one', '重新进入新建编辑页应恢复草稿');
    assert.equal(recipes.validateDraft(draft), '', '开发者工具本地文件路径应可通过草稿校验');

    values.set('flame.wx.personal-recipes.v1', { corrupt: true });
    const failedList = recipes.listRecipes();
    assert.equal(failedList.recipes.length, 0, '菜谱库损坏时不得暴露残留菜谱');
    assert.match(failedList.error, /无效|失败/);
  } finally {
    global.wx = previousWx;
  }
}

function testPageFailureFallback() {
  const previousWx = global.wx;
  const previousPage = global.Page;
  let definition;
  global.Page = function (value) { definition = value; };
  global.wx = {
    onNeedPrivacyAuthorization: function () {},
    chooseMedia: function (options) { options.fail({ errMsg: 'chooseMedia:fail permission denied' }); },
  };
  try {
    const pagePath = require.resolve('../pages/recipe-edit/index.js');
    delete require.cache[pagePath];
    require(pagePath);
    const context = {
      pageAlive: true,
      photoSequence: 0,
      photoPicking: false,
      data: { draft: { photoPath: 'http://usr/old.jpg' }, busy: false, error: '' },
      setData: function (patch) { this.data = Object.assign({}, this.data, patch); },
    };
    definition.choosePhoto.call(context);
    assert.equal(context.data.draft.photoPath, 'http://usr/old.jpg', '照片选择失败不得清除已有照片');
    assert.match(context.data.error, /照片选择未完成/);
  } finally {
    global.wx = previousWx;
    global.Page = previousPage;
  }
}

function testAccountPageLogoutBoundary() {
  const previousWx = global.wx;
  const previousPage = global.Page;
  const accountPath = require.resolve('../utils/account');
  const pagePath = require.resolve('../pages/account/index.js');
  const previousAccountModule = require.cache[accountPath];
  const previousPageModule = require.cache[pagePath];
  let definition;
  let current = { phase: 'signed-in', user: { id: 'user-one', username: 'demo_user' }, expiresAt: '2026-12-22T00:00:00.000Z' };
  let release;
  const fakeAccount = {
    accountFailure: function (error) { return { field: '', message: error.message }; },
    repository: {
      serviceStatus: function () { return { ready: true, message: '' }; },
      sessionState: function () { return clone(current); },
      logout: function () {
        current = { phase: 'signed-out' };
        return new Promise(function (resolve) { release = resolve; });
      },
      login: function () { return Promise.resolve(); },
      register: function () { return Promise.resolve(); },
    },
  };
  require.cache[accountPath] = { id: accountPath, filename: accountPath, loaded: true, exports: fakeAccount };
  global.Page = function (value) { definition = value; };
  global.wx = { showToast: function () {} };
  try {
    delete require.cache[pagePath];
    require(pagePath);
    const page = {
      data: { register: false, username: '', secret: '', confirm: '', invite: '', busy: false, error: '', fieldError: '', session: null, service: null },
      setData: function (patch) { this.data = Object.assign({}, this.data, patch); },
    };
    definition.onShow.call(page);
    definition.signOut.call(page);
    assert.equal(page.data.session.phase, 'signed-out', '退出点击后页面应立即隐藏账号资料');
    release();
  } finally {
    if (previousAccountModule) { require.cache[accountPath] = previousAccountModule; } else { delete require.cache[accountPath]; }
    if (previousPageModule) { require.cache[pagePath] = previousPageModule; } else { delete require.cache[pagePath]; }
    global.wx = previousWx;
    global.Page = previousPage;
  }
}

(async function run() {
  await testAccountBoundary();
  testLocalRecipeBoundary();
  testPageFailureFallback();
  testAccountPageLogoutBoundary();
  console.log('PASS account hardening: 账号请求、会话边界、本机草稿、照片失败回退均通过');
})().catch(function (error) {
  console.error('[FAIL] account hardening: ' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});
