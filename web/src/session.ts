import { getApiBaseUrl } from './api-config'

export interface AccountUser {
  id: string
  username: string
  createdAt: string
}

export interface AccountSession {
  user: AccountUser
  token: string
  expiresAt: string
  apiBaseUrl: string
}

export interface AuthAttempt {
  id: number
  apiBaseUrl: string
}

const sessionKey = 'yirenshi.web.account-session'
let authAttempt = 0
let sessionNotice: 'expired' | 'api-changed' | null = null

export function beginAuthAttempt(): AuthAttempt {
  authAttempt += 1
  return { id: authAttempt, apiBaseUrl: getApiBaseUrl() }
}

export function currentAuthAttempt(attempt: AuthAttempt): boolean {
  return authAttempt === attempt.id && getApiBaseUrl() === attempt.apiBaseUrl
}

export function invalidateAuthAttempts(): void {
  authAttempt += 1
}

function isAccountSession(value: unknown): value is AccountSession {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  if (typeof record.token !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(record.token) ||
    typeof record.apiBaseUrl !== 'string' ||
    typeof record.expiresAt !== 'string' || !Number.isFinite(Date.parse(record.expiresAt))) return false
  if (typeof record.user !== 'object' || record.user === null) return false
  const user = record.user as Record<string, unknown>
  return typeof user.id === 'string' && typeof user.username === 'string' && typeof user.createdAt === 'string'
}

export function currentSession(): AccountSession | null {
  try {
    const stored = sessionStorage.getItem(sessionKey)
    if (!stored) return null
    const parsed: unknown = JSON.parse(stored)
    if (!isAccountSession(parsed)) {
      clearSession()
      return null
    }
    if (Date.parse(parsed.expiresAt) <= Date.now()) {
      clearSession()
      sessionNotice = 'expired'
      return null
    }
    if (parsed.apiBaseUrl !== getApiBaseUrl()) {
      clearSession()
      sessionNotice = 'api-changed'
      return null
    }
    return parsed
  } catch {
    clearSession()
    return null
  }
}

export function takeSessionNotice(): 'expired' | 'api-changed' | null {
  const notice = sessionNotice
  sessionNotice = null
  return notice
}

export function storeSession(
  session: Omit<AccountSession, 'apiBaseUrl'>,
  apiBaseUrl = getApiBaseUrl(),
): void {
  const boundSession: AccountSession = { ...session, apiBaseUrl }
  if (!isAccountSession(boundSession) || Date.parse(boundSession.expiresAt) <= Date.now()) {
    throw new Error('登录响应中的会话信息无效或已过期。')
  }
  try {
    sessionStorage.setItem(sessionKey, JSON.stringify(boundSession))
  } catch {
    throw new Error('浏览器无法保存本标签页的登录状态。')
  }
}

export function clearSession(): void {
  invalidateAuthAttempts()
  try {
    sessionStorage.removeItem(sessionKey)
  } catch {
    // Clearing the visible account state still lets the user switch accounts.
  }
}

export function clearSessionIfToken(token: string): boolean {
  if (currentSession()?.token !== token) return false
  clearSession()
  return true
}
