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
const auth = load('data/AccountAuth.ets', ['accountSecurityFieldError', 'accountSecurityFailure',
  'accountRecoveryFieldError', 'accountRecoveryFailure', 'accountDeletionFieldError', 'accountDeletionStep',
  'accountDeletionFailure', 'formatRecoveryCode']);
const current = 'old-test-password';
const next = 'new-test-password';
const expiry = new Date(Date.now() + 3600000).toISOString();

async function repositoryFixture() {
  const calls = [];
  const queue = [];
  const http = {
    RequestMethod: { POST: 'POST', GET: 'GET', DELETE: 'DELETE' }, HttpDataType: { STRING: 'STRING' },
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

test('recovery code validation and display formatting enforce the frozen eight-code form', () => {
  const codes = Array.from({ length: 8 }, (_, index) =>
    (index + 1).toString(16).toUpperCase().padStart(2, '0') + '23456789ABCDEF0123456789ABCDEF');
  assert.equal(codes.length, 8);
  assert.ok(codes.every(code => /^[A-F0-9]{32}$/.test(code)));
  assert.equal(auth.formatRecoveryCode(codes[0]), '0123-4567-89AB-CDEF-0123-4567-89AB-CDEF');
  assert.equal(auth.accountRecoveryFieldError(' test-user ', codes[0], next, next), undefined);
  assert.equal(auth.accountRecoveryFieldError('test-user', ' 0123-4567 89ab-cdef 0123-4567-89ab-cdef ', next, next), undefined);
  assert.equal(auth.accountRecoveryFieldError('bad name', codes[0], next, next).field, 'username');
  assert.equal(auth.accountRecoveryFieldError('test-user', codes[0].slice(0, -1), next, next).field, 'recoveryCode');
  assert.equal(auth.accountRecoveryFieldError('test-user', codes[0].slice(0, -1) + 'G', next, next).field, 'recoveryCode');
  assert.equal(auth.accountRecoveryFieldError('test-user', codes[0], 'short', 'short').field, 'newPassword');
  assert.equal(auth.accountRecoveryFieldError('test-user', codes[0], next, 'different').field, 'confirm');
  assert.equal(auth.accountRecoveryFailure('HTTP 401').field, 'recoveryCode');
  assert.equal(auth.accountRecoveryFailure('请求失败（HTTP 401）').message, '用户名、恢复码或密码不正确，请检查后重试。');
  assert.match(auth.accountRecoveryFailure('请求失败（HTTP 429）').message, /频繁/);
  assert.match(auth.accountRecoveryFailure('network timeout').message, /网络/);
  assert.doesNotMatch(auth.accountRecoveryFailure('database internals').message, /database/);
});

test('account deletion enforces password, exact display-name match and a distinct second confirmation', () => {
  assert.equal(auth.accountDeletionFieldError('short').field, 'currentPassword');
  assert.equal(auth.accountDeletionFieldError(current), undefined);
  assert.equal(auth.accountDeletionStep('test-user ', 'test-user', false), 'username');
  assert.equal(auth.accountDeletionStep('Test-User', 'test-user', false), 'username');
  assert.equal(auth.accountDeletionStep('test-user', 'test-user', false), 'second-confirmation');
  assert.equal(auth.accountDeletionStep('test-user', 'test-user', true), 'ready');
  assert.equal(auth.accountDeletionFailure('当前密码不正确').field, 'currentPassword');
  assert.equal(auth.accountDeletionFailure('用户名确认不匹配').field, 'confirmUsername');
  assert.match(auth.accountDeletionFailure('connect timeout').message, /网络/);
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

test('recovery-code generation sends the current bearer and exact payload, validates one-time response shape', async () => {
  const f = await repositoryFixture();
  const codes = Array.from({ length: 8 }, (_, index) =>
    (index + 1).toString(16).toUpperCase().padStart(2, '0') + '23456789ABCDEF0123456789ABCDEF');
  const before = f.repository.sessionState();
  f.queue.push(() => ({ responseCode: 200, result: JSON.stringify({ ok: true, codes }) }));
  assert.deepEqual(await f.repository.generateRecoveryCodes(current), codes);
  assert.equal(f.calls[0].address, 'https://account.example.test/auth/recovery-codes');
  assert.equal(f.calls[0].options.method, 'POST');
  assert.equal(f.calls[0].options.header.Authorization, 'Bearer isolated-token');
  assert.deepEqual(JSON.parse(f.calls[0].options.extraData), { currentPassword: current });
  assert.deepEqual(f.repository.sessionState(), before);
  for (const body of ['{', JSON.stringify({ ok: false, codes }), JSON.stringify({ ok: true, codes: codes.slice(1) }),
    JSON.stringify({ ok: true, codes: codes.map((code, index) => index === 7 ? code.slice(0, -1) + 'G' : code) })]) {
    f.queue.push(() => ({ responseCode: 200, result: body }));
    await assert.rejects(f.repository.generateRecoveryCodes(current), /响应格式/);
    assert.equal(f.repository.sessionState().phase, 'signed-in');
  }
});

test('recovery-code generation classifies wrong password and expiry without clearing valid sessions', async () => {
  for (const status of [403, 429]) {
    const f = await repositoryFixture();
    const before = f.repository.sessionState();
    f.queue.push(() => ({ responseCode: status, result: JSON.stringify({
      error: status === 403 ? '当前密码不正确' : '尝试过于频繁，请稍后再试',
    }) }));
    await assert.rejects(f.repository.generateRecoveryCodes(current));
    assert.deepEqual(f.repository.sessionState(), before);
  }
  const expired = await repositoryFixture();
  expired.queue.push(() => ({ responseCode: 401, result: '{"error":"会话无效或已过期"}' }));
  await assert.rejects(expired.repository.generateRecoveryCodes(current), /已过期/);
  assert.equal(expired.repository.sessionState().phase, 'signed-out');
});

test('password recovery sends its anonymous payload, accepts only ok success and leaves account sessions untouched', async () => {
  const f = await repositoryFixture();
  const before = f.repository.sessionState();
  f.queue.push(() => ({ responseCode: 200, result: '{"ok":true}' }));
  const recoveryInput = '0123-4567 89ab-cdef 0123-4567-89ab-cdef';
  await f.repository.recoverPassword('  test-user  ', recoveryInput, next);
  assert.equal(f.calls[0].address, 'https://account.example.test/auth/password/recover');
  assert.equal(f.calls[0].options.method, 'POST');
  assert.equal(f.calls[0].options.header.Authorization, undefined);
  assert.deepEqual(JSON.parse(f.calls[0].options.extraData), {
    username: 'test-user', recoveryCode: recoveryInput.replace(/[\s-]/g, '').toUpperCase(), newPassword: next,
  });
  assert.deepEqual(f.repository.sessionState(), before);
  f.queue.push(() => ({ responseCode: 200, result: '{"ok":false}' }));
  await assert.rejects(f.repository.recoverPassword('test-user', 'invalid-code-0000', next), /响应格式/);
  for (const localizedError of ['后端本地化错误 A', 'backend recovery translation B']) {
    f.queue.push(() => ({ responseCode: 401, result: JSON.stringify({ error: localizedError }) }));
    await assert.rejects(f.repository.recoverPassword('test-user', 'bad-code', next), (error) => {
      assert.equal(error.message, 'HTTP 401');
      const failure = auth.accountRecoveryFailure(error.message);
      assert.equal(failure.message, '用户名、恢复码或密码不正确，请检查后重试。');
      assert.ok(!failure.message.includes(localizedError));
      return true;
    });
  }
  assert.deepEqual(f.repository.sessionState(), before);
});

test('account deletion sends exact confirmation and only clears the matching session after empty 204', async () => {
  const f = await repositoryFixture();
  const before = f.repository.sessionState();
  f.queue.push(() => ({ responseCode: 204, result: '' }));
  await f.repository.deleteAccount(current, 'test-user');
  assert.equal(f.calls[0].address, 'https://account.example.test/auth/account');
  assert.equal(f.calls[0].options.method, 'DELETE');
  assert.equal(f.calls[0].options.header.Authorization, 'Bearer isolated-token');
  assert.deepEqual(JSON.parse(f.calls[0].options.extraData), { currentPassword: current, confirmUsername: 'test-user' });
  assert.equal(f.repository.sessionState().phase, 'signed-out');
  assert.equal(f.repository.sessionState().message, '账号已删除');
  assert.equal(before.phase, 'signed-in');
});

test('account deletion preserves a valid session on 400/403, expires on 401, and ignores late success', async () => {
  for (const status of [400, 403]) {
    const f = await repositoryFixture();
    const before = f.repository.sessionState();
    f.queue.push(() => ({ responseCode: status, result: JSON.stringify({
      error: status === 400 ? '用户名确认不匹配' : '当前密码不正确',
    }) }));
    await assert.rejects(f.repository.deleteAccount(current, 'wrong-name'));
    assert.deepEqual(f.repository.sessionState(), before);
  }
  const expired = await repositoryFixture();
  expired.queue.push(() => ({ responseCode: 401, result: '{"error":"会话无效或已过期"}' }));
  await assert.rejects(expired.repository.deleteAccount(current, 'test-user'), /已过期/);
  assert.equal(expired.repository.sessionState().phase, 'signed-out');

  const stale = await repositoryFixture();
  let finish;
  stale.queue.push(() => new Promise(resolve => { finish = resolve; }));
  const pending = stale.repository.deleteAccount(current, 'test-user');
  stale.repository.configureServiceAddress('https://different.example.test');
  finish({ responseCode: 204, result: '' });
  await assert.rejects(pending, /会话已切换/);
  assert.equal(stale.repository.sessionState().phase, 'signed-out');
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
  assert.match(page, /忘记密码/);
  assert.match(page, /A1B2-C3D4-E5F6-7890-ABCD-EF01-2345-6789/);
  assert.match(page, /32 位十六进制恢复码/);
  assert.match(page, /生成恢复码/);
  assert.match(page, /重新生成会替换整组恢复码/);
  assert.match(page, /生活记录.*本机/);
  assert.match(page, /accountDeletionStep\(/);
  const deletionDisclosure = '在线账号资料会立即删除；运行方加密备份中的副本最长保留 30 天。本机生活记录仍保留。';
  assert.equal(page.split(deletionDisclosure).length - 1, 2);
});
