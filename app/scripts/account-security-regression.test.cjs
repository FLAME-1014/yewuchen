// Node 24 isolated account security regression tests. No real account, token, network or device is used.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ets = join(__dirname, '../entry/src/main/ets');

function load(file, names, adapters = {}) {
  let source = readFileSync(join(ets, file), 'utf8').replace(/^import\b[\s\S]*?;\r?\n/gm, '');
  source = source.replace(/\bexport\s+(?=(?:interface|function|class|const|type)\b)/g, '');
  const context = { Error, Date, JSON, Number, URL, ...adapters };
  const compiled = stripTypeScriptTypes(source + '\nglobalThis.__loaded = { ' + names.join(',') + ' };');
  runInNewContext(compiled, context);
  return context.__loaded;
}

const session = load('model/AccountSession.ets', ['AccountSessionController', 'validExpiry']);
const auth = load('data/AccountAuth.ets', ['accountSecurityFieldError', 'accountSecurityFailure']);
const current = 'old-test-password';
const next = 'new-test-password';
const expiry = new Date(Date.now() + 3600000).toISOString();

async function repositoryFixture() {
  const calls = [];
  const queue = [];
  const http = {
    RequestMethod: { POST: 'POST', GET: 'GET' }, HttpDataType: { STRING: 'STRING' },
    createHttp: () => ({
      request: async (address, options) => {
        calls.push({ address, options });
        assert.ok(queue.length, 'unexpected request');
        return await queue.shift()();
      },
      destroy: () => {},
    }),
  };
  const api = load('data/AccountRepository.ets', ['AccountRepository'], {
    ...session,
    http,
    url: { URL: { parseURL: address => new URL(address) } },
  });
  const sessions = new session.AccountSessionController();
  const repository = new api.AccountRepository('https://account.example.test', sessions);
  queue.push(() => ({ responseCode: 200, result: JSON.stringify({
    user: { id: 'user-a', username: 'test-user', createdAt: '2026-12-01T00:00:00Z' },
    token: 'isolated-token', expiresAt: expiry,
  }) }));
  await repository.login('test-user', current);
  calls.length = 0;
  return { repository, sessions, calls, queue };
}

test('current password is required by both operations; new password and exact confirmation apply only to password change', () => {
  for (const change of [true, false]) {
    for (const value of ['', 'x'.repeat(7), 'x'.repeat(129)]) {
      assert.equal(auth.accountSecurityFieldError(value, next, next, change).field, 'currentPassword');
    }
  }
  assert.equal(auth.accountSecurityFieldError(current, '', 'different', false), undefined);
  for (const value of ['', 'x'.repeat(7), 'x'.repeat(129)]) {
    assert.equal(auth.accountSecurityFieldError(current, value, value, true).field, 'newPassword');
  }
  assert.equal(auth.accountSecurityFieldError(current, 'x'.repeat(8), 'x'.repeat(8), true), undefined);
  assert.equal(auth.accountSecurityFieldError(current, 'x'.repeat(128), 'x'.repeat(128), true), undefined);
  assert.equal(auth.accountSecurityFieldError(current, next, ' different ', true).field, 'confirm');
});

test('security errors keep a wrong-current-password response distinct from auth expiry and redact server details', () => {
  for (const error of ['当前密码不正确', '请求失败（HTTP 403）']) {
    assert.equal(auth.accountSecurityFailure(error).field, 'currentPassword');
  }
  assert.match(auth.accountSecurityFailure('请求失败（HTTP 429）').message, /频繁/);
  assert.match(auth.accountSecurityFailure('connect timeout').message, /网络/);
  assert.doesNotMatch(auth.accountSecurityFailure('database internals').message, /database/);
});

test('each operation sends its required POST body and current bearer without changing local identity or expiry', async () => {
  for (const change of [true, false]) {
    const f = await repositoryFixture();
    const before = f.repository.sessionState();
    const revision = f.sessions.revisionNumber();
    f.queue.push(() => ({ responseCode: 200, result: '{"ok":true,"revokedSessions":2}' }));
    if (change) { await f.repository.changePassword(current, next); }
    else { await f.repository.revokeOtherSessions(current); }
    const request = f.calls[0];
    assert.equal(request.address, 'https://account.example.test' +
      (change ? '/auth/password/change' : '/auth/sessions/revoke-others'));
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.header.Authorization, 'Bearer isolated-token');
    assert.deepEqual(JSON.parse(request.options.extraData), change ?
      { currentPassword: current, newPassword: next } : { currentPassword: current });
    assert.deepEqual(f.repository.sessionState(), before);
    assert.equal(f.sessions.revisionNumber(), revision);
    f.queue.push(() => ({ responseCode: 200, result: '{"ok":true,"revokedSessions":0}' }));
    await f.repository.revokeOtherSessions(current);
    assert.equal(f.calls[1].options.header.Authorization, 'Bearer isolated-token');
  }
});

test('403 and 429 preserve both current bearer sessions; 401 expires only the unauthenticated session', async () => {
  for (const change of [true, false]) {
    for (const status of [403, 429]) {
      const f = await repositoryFixture();
      const before = f.repository.sessionState();
      const revision = f.sessions.revisionNumber();
      f.queue.push(() => ({ responseCode: status, result: JSON.stringify({
        error: status === 403 ? '当前密码不正确' : '尝试过于频繁，请稍后再试',
      }) }));
      await assert.rejects(change ? f.repository.changePassword(current, next) :
        f.repository.revokeOtherSessions(current));
      assert.deepEqual(f.repository.sessionState(), before);
      assert.equal(f.sessions.revisionNumber(), revision);
      f.queue.push(() => ({ responseCode: 200, result: '{"ok":true,"revokedSessions":0}' }));
      await f.repository.revokeOtherSessions(current);
      assert.equal(f.calls.at(-1).options.header.Authorization, 'Bearer isolated-token');
    }
    const f = await repositoryFixture();
    f.queue.push(() => ({ responseCode: 401, result: '{"error":"会话无效或已过期"}' }));
    await assert.rejects(change ? f.repository.changePassword(current, next) :
      f.repository.revokeOtherSessions(current), /已过期/);
    assert.equal(f.repository.sessionState().phase, 'signed-out');
    await assert.rejects(f.repository.revokeOtherSessions(current), /请先登录/);
    assert.equal(f.calls.length, 1);
  }
});

test('invalid success and a late response after service switch never report success or clear another identity', async () => {
  const f = await repositoryFixture();
  for (const body of ['{', '{"ok":false,"revokedSessions":0}', '{"ok":true,"revokedSessions":-1}']) {
    f.queue.push(() => ({ responseCode: 200, result: body }));
    await assert.rejects(f.repository.revokeOtherSessions(current), /响应格式/);
    assert.equal(f.repository.sessionState().phase, 'signed-in');
  }
  let finish;
  f.queue.push(() => new Promise(resolve => { finish = resolve; }));
  const pending = f.repository.changePassword(current, next);
  f.repository.configureServiceAddress('https://different.example.test');
  finish({ responseCode: 200, result: '{"ok":true,"revokedSessions":1}' });
  await assert.rejects(pending, /会话已切换/);
  assert.equal(f.repository.sessionState().phase, 'signed-out');
});

test('account screen surfaces current-password errors locally, expires after 401, and does not return early for security actions', () => {
  const page = readFileSync(join(ets, 'pages/Account.ets'), 'utf8');
  assert.match(page, /if \(this\.securityAction\) \{ this\.closeSecurity\(\); return true; \}/);
  assert.match(page, /const failure = accountSecurityFailure\(/);
  assert.match(page, /if \(!this\.applySession\(false\)\) \{/);
  assert.match(page, /if \(failure\.field === 'currentPassword'\) \{ this\.currentPassword = ''; \}/);
  assert.match(page, /其他端需要重新登录/);
  assert.match(page, /本机保持登录/);
  assert.match(page, /退出其他会话/);
  assert.doesNotMatch(page, /会话列表|设备列表|设备清单/);
});
