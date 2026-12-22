'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
function loadAccount() {
  const target = require.resolve('../utils/account'); delete require.cache[target]; return require('../utils/account');
}
function configured(account, transport, now) {
  return account.createAccountRepository({ serviceUrl: 'https://api.example.com', domainApproved: true, reviewApproved: true,
    now: now || Date.now, transport: transport });
}
function sessionResponse() {
  return { statusCode: 200, data: { user: { id: 'account-1', username: 'demo_user', createdAt: '2026-12-20T00:00:00.000Z' },
    token: 'opaque-test-token', expiresAt: '2027-01-20T00:00:00.000Z' } };
}

async function testContractedSecurityTransport() {
  const account = loadAccount(); const requests = [];
  const repository = configured(account, function (request) {
    requests.push(clone(request));
    if (request.url.endsWith('/auth/login')) return Promise.resolve(sessionResponse());
    return Promise.resolve({ statusCode: 200, data: { ok: true, revokedSessions: 2 } });
  });
  await repository.login('demo_user', 'password123');
  const initial = repository.sessionState();
  assert.deepEqual(await repository.changePassword('password123', 'newPassword123'), { ok: true, revokedSessions: 2 });
  assert.deepEqual(await repository.revokeOtherSessions('newPassword123'), { ok: true, revokedSessions: 2 });
  assert.deepEqual(requests.slice(1).map(function (item) { return [item.url, item.method, item.data]; }), [
    ['https://api.example.com/auth/password/change', 'POST', { currentPassword: 'password123', newPassword: 'newPassword123' }],
    ['https://api.example.com/auth/sessions/revoke-others', 'POST', { currentPassword: 'newPassword123' }],
  ]);
  assert.equal(requests[1].header.Authorization, 'Bearer opaque-test-token');
  assert.equal(repository.sessionState().user.id, initial.user.id);
  assert.equal(repository.sessionState().expiresAt, initial.expiresAt);
  assert.equal(requests.slice(1).every(function (item) { return !/journal|health|life|recipe|photo|draft/i.test(JSON.stringify(item.data)); }), true);
}

async function testUnsupportedActionsAndConcurrency() {
  const account = loadAccount(); let calls = 0; let release;
  const repository = configured(account, function (request) {
    calls += 1;
    if (request.url.endsWith('/auth/login')) return Promise.resolve(sessionResponse());
    return new Promise(function (resolve) { release = resolve; });
  });
  await repository.login('demo_user', 'password123');
  const pending = repository.revokeOtherSessions('password123');
  await assert.rejects(repository.changePassword('password123', 'newPassword123'), function (error) { return error.code === 'account-busy'; });
  assert.equal(calls, 2, '重复安全提交不得产生第二个 transport 请求');
  release({ statusCode: 200, data: { ok: true, revokedSessions: 0 } }); await pending;
  const before = repository.sessionState(); const sentBefore = calls;
  const unsupported = [repository.recoverAccount(), repository.listSessions(), repository.revokeSession('any-id'), repository.deleteAccount()];
  for (const operation of unsupported) await assert.rejects(operation, function (error) { return error.code === 'unsupported'; });
  assert.equal(calls, sentBefore, '合同缺失动作不得发起任何 transport 请求');
  assert.deepEqual(repository.sessionState(), before, '不支持动作不得改变账号会话');
}

async function testFailureExpiryAndLogout() {
  const account = loadAccount(); let mode = '403';
  const repository = configured(account, function (request) {
    if (request.url.endsWith('/auth/login')) return Promise.resolve(sessionResponse());
    if (request.url.endsWith('/auth/logout')) return Promise.reject(new Error('offline'));
    if (mode === 'network') return Promise.reject(new Error('offline'));
    return Promise.resolve({ statusCode: Number(mode), data: { error: 'injected' } });
  });
  await repository.login('demo_user', 'password123');
  await assert.rejects(repository.changePassword('wrong-pass', 'newPassword123'), function (error) { return error.statusCode === 403; });
  assert.equal(repository.sessionState().phase, 'signed-in', '403 当前密码错误不能清除仍有效的会话');
  mode = 'network';
  await assert.rejects(repository.revokeOtherSessions('password123'), /offline/);
  assert.equal(repository.sessionState().phase, 'signed-in', '网络失败允许用户重试且保留当前会话');
  mode = '401';
  await assert.rejects(repository.revokeOtherSessions('password123'), function (error) { return error.statusCode === 401; });
  assert.equal(repository.sessionState().phase, 'signed-out', '服务端 401 清除过期 Bearer');

  await repository.login('demo_user', 'password123');
  await assert.rejects(repository.logout(), function (error) { return error.code === 'logout-offline'; });
  assert.equal(repository.sessionState().phase, 'signed-out', '退出失败仍立即清除本机会话');
}

function runPage(definitionPath, repository, wxStub, test) {
  const previousPage = global.Page; const previousWx = global.wx; const previousPages = global.getCurrentPages; const accountPath = require.resolve('../utils/account');
  const pagePath = path.resolve(__dirname, '../pages/account/index.js'); const oldAccount = require.cache[accountPath]; const oldPage = require.cache[pagePath];
  let definition;
  require.cache[accountPath] = { id: accountPath, filename: accountPath, loaded: true, exports: { repository: repository,
    accountFailure: function (error) { return { field: '', message: error.message }; },
    accountSecurityFailure: function (error) {
      if (error.statusCode === 403) return { field: 'currentPassword', message: '当前密码不正确，请重新输入' };
      return { field: '', message: error.message || '网络失败，可重试' };
    } } };
  global.Page = function (value) { definition = value; }; global.wx = wxStub; global.getCurrentPages = function () { return [{}, {}]; };
  delete require.cache[pagePath]; require(pagePath);
  const context = { data: { register: false, username: 'demo_user', secret: '', confirm: '', invite: '', currentPassword: '', newPassword: '',
    securityAction: '', busy: false, confirmingDelete: false, error: '', fieldError: '', session: null, service: null },
    setData: function (patch) { this.data = Object.assign({}, this.data, patch); } };
  definition.onShow.call(context);
  return Promise.resolve(test(definition, context)).finally(function () {
    if (oldAccount) require.cache[accountPath] = oldAccount; else delete require.cache[accountPath];
    if (oldPage) require.cache[pagePath] = oldPage; else delete require.cache[pagePath];
    global.Page = previousPage; global.wx = previousWx; global.getCurrentPages = previousPages;
  });
}

async function testLateLoginCancellationAndBusyBack() {
  const account = loadAccount(); let release; let transportCalls = 0; const navigation = [];
  const repository = configured(account, function () {
    transportCalls += 1; return new Promise(function (resolve) { release = resolve; });
  });
  const wxStub = { showToast: function () {}, navigateBack: function () { navigation.push('back'); },
    switchTab: function (value) { navigation.push(value.url); } };
  const accountWxml = fs.readFileSync(path.resolve(__dirname, '../pages/account/index.wxml'), 'utf8');
  assert.match(accountWxml, /class="back" disabled="\{\{busy\}\}" bindtap="back"/, '返回按钮在忙碌时禁用');
  await runPage('../pages/account/index.js', repository, wxStub, async function (definition, page) {
    page.setData({ username: 'demo_user', secret: 'password123' });
    definition.submit.call(page); assert.equal(page.data.busy, true);
    await Promise.resolve(); assert.equal(transportCalls, 1, '登录请求进入延迟 transport');
    definition.back.call(page); assert.deepEqual(navigation, [], 'busy 时程序化返回也被拦截');
    definition.onHide.call(page);
    assert.equal(repository.sessionState().phase, 'signed-out', '隐藏页立即废弃待完成的认证 ticket');
    assert.equal(page.data.secret, '', '隐藏页清除口令输入');
    release(sessionResponse());
    await new Promise(function (resolve) { setImmediate(resolve); });
    assert.equal(repository.sessionState().phase, 'signed-out', '隐藏后迟到成功响应不得安装会话');
    await assert.rejects(repository.privateRequest('GET', '/my/recipes', undefined, 200), function (error) { return error.code === 'session-expired'; });
    assert.equal(transportCalls, 1, '迟到响应没有留下可用于私有请求的 token');
  });

  const successfulRepository = configured(account, function () { return Promise.resolve(sessionResponse()); });
  await runPage('../pages/account/index.js', successfulRepository, wxStub, async function (definition, page) {
    page.setData({ username: 'demo_user', secret: 'password123' });
    definition.submit.call(page);
    await new Promise(function (resolve) { setImmediate(resolve); });
    assert.equal(successfulRepository.sessionState().phase, 'signed-in', '正常登录成功路径仍可建立会话');
    assert.deepEqual(navigation, ['back'], '登录成功后仍返回来源页面');
    assert.equal(page.data.secret, '');
  });
}

async function testPageFlowsKeepLocalData() {
  const account = loadAccount(); const local = new Map([
    ['journal', { life: { note: '本机日记' } }], ['recipes', [{ name: '本机菜谱' }]],
    ['draft', { name: '未完成草稿' }], ['photo', { path: 'wxfile://usr/private.jpg' }],
  ]);
  let session = { phase: 'signed-in', user: { id: 'account-1', username: 'demo_user' }, expiresAt: '2027-01-20T00:00:00.000Z' };
  let changeCalls = 0; let revokeCalls = 0; let deleteCalls = 0; let logoutCalls = 0; let rejectNextChange = true; let releaseChange;
  const repository = { serviceStatus: function () { return { ready: true, message: '' }; }, sessionState: function () { return clone(session); },
    changePassword: function () { changeCalls += 1; if (rejectNextChange) { rejectNextChange = false; return Promise.reject(new Error('offline')); }
      return new Promise(function (resolve) { releaseChange = resolve; }); },
    revokeOtherSessions: function () { revokeCalls += 1; return Promise.resolve({ ok: true, revokedSessions: 1 }); },
    recoverAccount: function () { return Promise.reject(Object.assign(new Error('恢复方式尚未接入'), { code: 'unsupported' })); },
    listSessions: function () { return Promise.reject(Object.assign(new Error('服务端不提供会话列表'), { code: 'unsupported' })); },
    deleteAccount: function () { deleteCalls += 1; return Promise.reject(Object.assign(new Error('删除账号接口尚未接入，可重试；本机资料未更改'), { code: 'unsupported' })); },
    logout: function () { logoutCalls += 1; session = { phase: 'signed-out' }; return Promise.reject(new Error('服务端撤销未确认')); },
  };
  const modals = []; const wxStub = { showModal: function (options) { modals.push(options); } };
  function assertLocal() {
    assert.deepEqual(local.get('journal'), { life: { note: '本机日记' } });
    assert.deepEqual(local.get('recipes'), [{ name: '本机菜谱' }]);
    assert.deepEqual(local.get('draft'), { name: '未完成草稿' });
    assert.deepEqual(local.get('photo'), { path: 'wxfile://usr/private.jpg' });
  }
  await runPage('../pages/account/index.js', repository, wxStub, async function (definition, page) {
    definition.openSecurity.call(page, { currentTarget: { dataset: { action: 'change-password' } } });
    page.setData({ currentPassword: 'password123', newPassword: 'newPassword123', confirm: 'newPassword123' });
    definition.submitSecurity.call(page); await Promise.resolve(); await Promise.resolve();
    assert.match(page.data.error, /offline/); assert.equal(page.data.busy, false); assert.equal(page.data.securityAction, 'change-password');
    definition.submitSecurity.call(page); assert.equal(page.data.busy, true); definition.submitSecurity.call(page); assert.equal(changeCalls, 2, 'busy 状态抑制重复提交');
    releaseChange({ ok: true, revokedSessions: 1 }); await Promise.resolve(); await Promise.resolve();
    assert.equal(page.data.session.phase, 'signed-in'); assert.match(page.data.error, /密码已修改/);
    definition.openSecurity.call(page, { currentTarget: { dataset: { action: 'revoke-others' } } });
    page.setData({ currentPassword: 'password123' }); definition.submitSecurity.call(page); await Promise.resolve(); await Promise.resolve();
    assert.equal(revokeCalls, 1); assert.match(page.data.error, /其他会话已撤销/); assert.equal(page.data.session.phase, 'signed-in');
    definition.unavailableAction.call(page, { currentTarget: { dataset: { action: 'recovery' } } }); await Promise.resolve();
    assert.equal(page.data.securityAction, 'recovery'); assert.match(page.data.error, /尚未接入/);
    definition.unavailableAction.call(page, { currentTarget: { dataset: { action: 'sessions' } } }); await Promise.resolve();
    assert.equal(page.data.securityAction, 'sessions'); assert.match(page.data.error, /会话列表/);

    definition.deleteAccount.call(page); assert.equal(modals.length, 1);
    modals[0].success({ confirm: false }); assert.equal(modals.length, 1); assert.equal(page.data.busy, false); assert.equal(deleteCalls, 0, '首个确认取消不调用删除');
    definition.deleteAccount.call(page); modals[1].success({ confirm: true }); assert.equal(modals.length, 3);
    modals[2].success({ confirm: false }); assert.equal(deleteCalls, 0, '第二次确认取消不调用删除'); assert.equal(page.data.busy, false);
    definition.deleteAccount.call(page); modals[3].success({ confirm: true }); modals[4].success({ confirm: true });
    await new Promise(function (resolve) { setImmediate(resolve); }); assert.equal(deleteCalls, 1); assert.equal(page.data.session.phase, 'signed-in');
    assert.match(page.data.error, /尚未接入/); assert.equal(page.data.busy, false);
    definition.deleteAccount.call(page); modals[5].success({ confirm: true }); modals[6].success({ confirm: true });
    await new Promise(function (resolve) { setImmediate(resolve); }); assert.equal(deleteCalls, 2, '删号失败后可重新完整确认并重试');

    definition.signOut.call(page); definition.signOut.call(page); await Promise.resolve(); await Promise.resolve();
    assert.equal(logoutCalls, 1, '退出中的重复点击只发起一次请求'); assert.equal(page.data.session.phase, 'signed-out');
    assert.match(page.data.error, /撤销未确认/); assert.equal(page.data.busy, false);
    assertLocal();
  });
}

(async function run() {
  await testContractedSecurityTransport();
  await testUnsupportedActionsAndConcurrency();
  await testFailureExpiryAndLogout();
  await testLateLoginCancellationAndBusyBack();
  await testPageFlowsKeepLocalData();
  console.log('PASS F-02 mock: 合同内改密/撤销、恢复/会话/删号阻断、取消重试、重复提交、过期会话与本机资料保留');
})().catch(function (error) {
  console.error('[FAIL] F-02 mock: ' + (error && error.stack ? error.stack : error)); process.exitCode = 1;
});
