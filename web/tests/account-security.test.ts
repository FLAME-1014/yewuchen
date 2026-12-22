import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const apiOrigin = 'http://127.0.0.1:3001'
const stored = new Map<string, string>()
const dispatchedEvents: Event[] = []

Object.assign(globalThis, {
  window: {
    location: { hostname: '127.0.0.1', protocol: 'http:' },
    dispatchEvent(event: Event) { dispatchedEvents.push(event); return true },
    addEventListener() {},
    removeEventListener() {},
  },
  localStorage: {
    getItem(key: string) { return stored.get('local:' + key) ?? null },
    setItem(key: string, value: string) { stored.set('local:' + key, value) },
    removeItem(key: string) { stored.delete('local:' + key) },
  },
  sessionStorage: {
    getItem(key: string) { return stored.get('session:' + key) ?? null },
    setItem(key: string, value: string) { stored.set('session:' + key, value) },
    removeItem(key: string) { stored.delete('session:' + key) },
  },
})

const {
  changeAccountPassword,
  deleteAccount,
  generateAccountRecoveryCodes,
  recoverAccountPassword,
  revokeOtherAccountSessions,
  ApiError,
} = await import('../src/api.ts')
const {
  canConfirmAccountDeletion,
  formatRecoveryCode,
  isFormattedRecoveryCode,
  isRecoveryCode,
  matchesAccountDeletionUsername,
  normalizeRecoveryCode,
  passwordsMatch,
} = await import('../src/account-lifecycle.ts')
const { currentSession, storeSession } = await import('../src/session.ts')
const sessionKey = 'yirenshi.web.account-session'
const token = 'current-tab-token-1234567890'

function createSession(): string {
  storeSession({
    user: { id: 'user-1', username: 'demo_user', createdAt: '2026-01-01T00:00:00.000Z' },
    token,
    expiresAt: '2030-01-01T00:00:00.000Z',
  }, apiOrigin)
  return stored.get('session:' + sessionKey)!
}

test('account security API posts current credentials and preserves the current tab session', async () => {
  const before = createSession()
  const requests: Array<{ url: string; init: RequestInit; body: unknown }> = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    requests.push({ url: String(input), init: init!, body: JSON.parse(String(init?.body)) })
    const path = new URL(String(input)).pathname
    return new Response(JSON.stringify({ ok: true, revokedSessions: path.endsWith('change') ? 2 : 3 }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    assert.equal(await changeAccountPassword('old-password', 'new-password'), 2)
    assert.equal(await revokeOtherAccountSessions('old-password'), 3)
  } finally {
    globalThis.fetch = originalFetch
  }

  assert.deepEqual(requests.map(request => new URL(request.url).pathname), [
    '/auth/password/change', '/auth/sessions/revoke-others',
  ])
  assert.deepEqual(requests.map(request => request.body), [
    { currentPassword: 'old-password', newPassword: 'new-password' },
    { currentPassword: 'old-password' },
  ])
  for (const request of requests) {
    assert.equal(new Headers(request.init.headers).get('authorization'), 'Bearer ' + token)
    assert.equal(request.init.method, 'POST')
  }
  assert.equal(stored.get('session:' + sessionKey), before)
  assert.equal(currentSession()?.token, token)
  assert.deepEqual(dispatchedEvents, [])
})

test('403 password errors remain business errors and keep session without expiry notification', async () => {
  const before = createSession()
  dispatchedEvents.length = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ error: '当前密码不正确' }), {
    status: 403,
    headers: { 'content-type': 'application/json' },
  })
  try {
    await assert.rejects(changeAccountPassword('wrong-password', 'new-password'), (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 403)
      assert.equal(error.message, '当前密码不正确')
      return true
    })
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(stored.get('session:' + sessionKey), before)
  assert.equal(currentSession()?.token, token)
  assert.deepEqual(dispatchedEvents, [])
})

test('malformed session operation responses are rejected without clearing the session', async () => {
  const before = createSession()
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, revokedSessions: -1 }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
  try {
    await assert.rejects(revokeOtherAccountSessions('old-password'), /会话操作结果格式有误/)
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(stored.get('session:' + sessionKey), before)
  assert.equal(currentSession()?.token, token)
})

test('recovery-code generation sends the current password and validates eight one-time codes', async () => {
  const before = createSession()
  const codes = Array.from({ length: 8 }, (_, index) =>
    formatRecoveryCode((index + 1).toString(16).toUpperCase().padStart(32, '0')))
  let request: { url: string; init: RequestInit; body: unknown } | undefined
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    request = { url: String(input), init: init!, body: JSON.parse(String(init?.body)) }
    return new Response(JSON.stringify({ ok: true, codes }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }
  try {
    assert.deepEqual(await generateAccountRecoveryCodes('current-password'), codes)
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.ok(request)
  assert.equal(new URL(request.url).pathname, '/auth/recovery-codes')
  assert.equal(request.init.method, 'POST')
  assert.deepEqual(request.body, { currentPassword: 'current-password' })
  assert.equal(new Headers(request.init.headers).get('authorization'), 'Bearer ' + token)
  assert.equal(stored.get('session:' + sessionKey), before)
})

test('password recovery normalizes username and recovery code without sending a bearer token', async () => {
  createSession()
  let request: { url: string; init: RequestInit; body: unknown } | undefined
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    request = { url: String(input), init: init!, body: JSON.parse(String(init?.body)) }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }
  try {
    await recoverAccountPassword('  demo_user  ', '001a-2b3c 4d5e-6f70 8192-abcd ef00-0001', 'new-password')
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.ok(request)
  assert.equal(new URL(request.url).pathname, '/auth/password/recover')
  assert.equal(request.init.method, 'POST')
  assert.deepEqual(request.body, {
    username: 'demo_user', recoveryCode: '001A2B3C4D5E6F708192ABCDEF000001', newPassword: 'new-password',
  })
  assert.equal(new Headers(request.init.headers).get('authorization'), null)
  assert.equal(currentSession()?.token, token)
})

test('password recovery maps every HTTP 401 body to the same generic client message', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ error: '后端本次使用的另一种本地化错误' }), {
    status: 401, headers: { 'content-type': 'application/json' },
  })
  try {
    await assert.rejects(
      recoverAccountPassword('demo_user', '0123456789ABCDEF0123456789ABCDEF', 'new-password'),
      (error: unknown) => {
        assert.ok(error instanceof ApiError)
        assert.equal(error.status, 401)
        assert.equal(error.message, '用户名、恢复码或密码不正确，请检查后重试。')
        return true
      },
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('password recovery local validation uses the 32-digit hexadecimal guidance', async () => {
  const originalFetch = globalThis.fetch
  let sent = false
  globalThis.fetch = async () => {
    sent = true
    return new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  }
  try {
    await assert.rejects(
      recoverAccountPassword('demo_user', '0123456789ABCDEF', 'new-password'),
      /恢复码须为 32 位大写十六进制字符。/,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(sent, false)
})

test('account deletion sends exact display name and clears only its session after HTTP 204', async () => {
  createSession()
  stored.set('local:life-records-sentinel', '{"water":250}')
  let request: { url: string; init: RequestInit; body: unknown } | undefined
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    request = { url: String(input), init: init!, body: JSON.parse(String(init?.body)) }
    return new Response(null, { status: 204 })
  }
  try {
    await deleteAccount('current-password', 'demo_user')
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.ok(request)
  assert.equal(new URL(request.url).pathname, '/auth/account')
  assert.equal(request.init.method, 'DELETE')
  assert.deepEqual(request.body, { currentPassword: 'current-password', confirmUsername: 'demo_user' })
  assert.equal(new Headers(request.init.headers).get('authorization'), 'Bearer ' + token)
  assert.equal(currentSession(), null)
  assert.equal(stored.get('local:life-records-sentinel'), '{"water":250}')
})

test('account lifecycle business errors preserve the current session', async () => {
  const before = createSession()
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ error: '当前密码不正确' }), {
    status: 403, headers: { 'content-type': 'application/json' },
  })
  try {
    await assert.rejects(deleteAccount('wrong-password', 'demo_user'), (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 403)
      assert.equal(error.message, '当前密码不正确')
      return true
    })
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(stored.get('session:' + sessionKey), before)
  assert.equal(currentSession()?.token, token)
})

test('account deletion rejects a case or whitespace mismatch before sending a request', async () => {
  const before = createSession()
  const originalFetch = globalThis.fetch
  let sent = false
  globalThis.fetch = async () => {
    sent = true
    return new Response(null, { status: 204 })
  }
  try {
    await assert.rejects(deleteAccount('current-password', 'Demo_User'), /区分大小写/)
    await assert.rejects(deleteAccount('current-password', ' demo_user '), /区分大小写/)
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(sent, false)
  assert.equal(stored.get('session:' + sessionKey), before)
})

test('a stale account deletion response cannot clear a replacement session', async () => {
  createSession()
  const originalFetch = globalThis.fetch
  const replacementToken = 'replacement_test_token_1234567890'
  globalThis.fetch = async () => {
    storeSession({
      user: { id: 'user-2', username: 'next_user', createdAt: '2026-01-02T00:00:00.000Z' },
      token: replacementToken,
      expiresAt: '2030-01-01T00:00:00.000Z',
    }, apiOrigin)
    return new Response(null, { status: 204 })
  }
  try {
    await assert.rejects(deleteAccount('current-password', 'demo_user'), /账号或后端地址已切换/)
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(currentSession()?.token, replacementToken)
  assert.equal(currentSession()?.user.username, 'next_user')
})

test('lifecycle response validation rejects malformed recovery codes and non-204 deletion success', async () => {
  const before = createSession()
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input) => new URL(String(input)).pathname === '/auth/recovery-codes'
    ? new Response(JSON.stringify({ ok: true, codes: ['00000000000000000000000000000001'] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
    : new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { 'content-type': 'application/json' },
    })
  try {
    await assert.rejects(generateAccountRecoveryCodes('current-password'), /恢复码格式有误/)
    await assert.rejects(deleteAccount('current-password', 'demo_user'), /响应格式有误/)
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(stored.get('session:' + sessionKey), before)
  assert.equal(currentSession()?.token, token)
})

test('confirmation rules require matching passwords, exact username casing and a second confirmation', () => {
  assert.equal(passwordsMatch('new-password', 'new-password'), true)
  assert.equal(passwordsMatch('new-password', 'New-password'), false)
  assert.equal(normalizeRecoveryCode('001a-2b3c 4d5e-6f70 8192-abcd ef00-0001'), '001A2B3C4D5E6F708192ABCDEF000001')
  assert.equal(isRecoveryCode('001a-2b3c 4d5e-6f70 8192-abcd ef00-0001'), true)
  assert.equal(isRecoveryCode('001A-2B3C'), false)
  assert.equal(isFormattedRecoveryCode('001A-2B3C-4D5E-6F70-8192-ABCD-EF00-0001'), true)
  assert.equal(isFormattedRecoveryCode('001A2B3C4D5E6F708192ABCDEF000001'), false)
  assert.equal(formatRecoveryCode('001A2B3C4D5E6F708192ABCDEF000001'), '001A-2B3C-4D5E-6F70-8192-ABCD-EF00-0001')
  assert.equal(matchesAccountDeletionUsername('Demo_User', 'Demo_User'), true)
  assert.equal(matchesAccountDeletionUsername('Demo_User', 'demo_user'), false)
  assert.equal(matchesAccountDeletionUsername('Demo_User', ' Demo_User'), false)
  assert.equal(canConfirmAccountDeletion('Demo_User', 'Demo_User', false), false)
  assert.equal(canConfirmAccountDeletion('Demo_User', 'demo_user', true), false)
  assert.equal(canConfirmAccountDeletion('Demo_User', 'Demo_User', true), true)
})

test('account deletion preview and final confirmation disclose the 30-day backup retention', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  const disclosure = '在线账号资料会立即删除；运行方加密备份中的副本最长保留 30 天。本机生活记录仍保留。'
  const previewStart = html.indexOf('id="delete-account-panel"')
  const previewEnd = html.indexOf('</form>', previewStart)
  const finalStart = html.indexOf('id="delete-account-dialog"')
  const finalEnd = html.indexOf('</dialog>', finalStart)

  assert.notEqual(previewStart, -1)
  assert.notEqual(finalStart, -1)
  assert.ok(html.slice(previewStart, previewEnd).includes(disclosure))
  assert.ok(html.slice(finalStart, finalEnd).includes(disclosure))
})
