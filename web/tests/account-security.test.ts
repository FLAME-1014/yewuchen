import assert from 'node:assert/strict'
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

const { changeAccountPassword, revokeOtherAccountSessions, ApiError } = await import('../src/api.ts')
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
