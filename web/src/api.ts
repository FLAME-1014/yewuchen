import { apiUrl, getApiBaseUrl } from './api-config'
import { isFormattedRecoveryCode, isRecoveryCode, matchesAccountDeletionUsername, normalizeRecoveryCode } from './account-lifecycle'
import { maxPhotoBytes, prepareRecipePhoto } from './photos'
import type { AccountUser } from './session'
import {
  beginAuthAttempt,
  clearSession,
  clearSessionIfToken,
  currentAuthAttempt,
  currentSession,
  invalidateAuthAttempts,
  storeSession,
} from './session'

export type Difficulty = 'easy' | 'medium' | 'hard'
export type MealSlot = 'breakfast' | 'lunch' | 'dinner'

export interface RecipeIngredient {
  name: string
  quantity: number | null
  unit: string | null
  raw?: string
  pending?: boolean
  reason?: string
}

export interface RecipeStep {
  text: string
  section: string | null
}

export interface RecipeSource {
  url: string | null
  site: string | null
  via: string | null
  publishedAt: string | null
  title?: string | null
}

export interface RecipeWriteInput {
  name: string
  category: string | null
  difficulty: Difficulty | null
  mealSlots: MealSlot[]
  servings: number | null
  timeMinutes: number | null
  ingredients: RecipeIngredient[]
  steps: RecipeStep[]
  source: RecipeSource | null
}

export interface ImportedRecipeDraft extends RecipeWriteInput {
  servingsText: string | null
  pendingFields: string[]
  notes: string[]
}

export interface PhotoMetadata {
  mime: string
  bytes: number
  updatedAt: string
}

export interface PrivateRecipe extends RecipeWriteInput {
  id: string
  photo: PhotoMetadata | null
  createdAt: string
  updatedAt: string
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'ApiError'
  }
}

export class ApiConnectionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ApiConnectionError'
  }
}

export interface ApiRequestOptions {
  method?: string
  json?: unknown
  body?: BodyInit
  contentType?: string
  authenticated?: boolean
  token?: string
  timeoutMs?: number
  baseUrl?: string
}

const supportedPhotoTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
const unauthorizedEvent = 'yirenshi:session-expired'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function apiErrorMessage(body: unknown, fallback: string): string {
  return isRecord(body) && typeof body.error === 'string' ? body.error : fallback
}

async function responseError(response: Response): Promise<ApiError> {
  let body: unknown = null
  try {
    if (response.headers.get('content-type')?.includes('application/json')) {
      body = await response.json()
    }
  } catch {
    body = null
  }
  return new ApiError(apiErrorMessage(body, `请求失败（HTTP ${response.status}）。`), response.status)
}

interface SentResponse {
  response: Response
  assertSessionCurrent(): void
  clearExpiredSession(): void
}

async function send(path: string, options: ApiRequestOptions = {}): Promise<SentResponse> {
  const requestApiBaseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '')
  const url = apiUrl(path, requestApiBaseUrl)
  const headers = new Headers()
  let token = options.token
  const session = options.authenticated ? currentSession() : null
  const explicitLogout = options.authenticated === true && Boolean(options.token) &&
    (options.method ?? 'GET') === 'POST' && path.replace(/^\/+/, '') === 'auth/logout'
  if (options.authenticated) {
    token = token ?? session?.token
    if (!token) throw new Error('请先登录账号。')
    if (!explicitLogout && (!session || session.token !== token || session.apiBaseUrl !== requestApiBaseUrl)) {
      throw new Error('账号或后端地址已切换，已取消旧账号请求。')
    }
    headers.set('Authorization', `Bearer ${token}`)
  }

  const assertSessionCurrent = (): void => {
    if (!options.authenticated || explicitLogout) return
    const current = currentSession()
    if (!current || current.token !== token || current.apiBaseUrl !== requestApiBaseUrl) {
      throw new Error('账号或后端地址已切换，已丢弃旧请求结果。')
    }
  }

  let body: BodyInit | undefined
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json; charset=utf-8')
    body = JSON.stringify(options.json)
  } else {
    body = options.body
    if (options.contentType) headers.set('Content-Type', options.contentType)
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(options.timeoutMs ?? 15000),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ApiConnectionError('后端请求超时，请检查服务地址后重试。')
    }
    throw new ApiConnectionError(`无法连接后端 ${url.origin}，请检查服务地址与网络。`)
  }

  assertSessionCurrent()
  return {
    response,
    assertSessionCurrent,
    clearExpiredSession: () => {
      if (response.status === 401 && options.authenticated && !explicitLogout && token &&
        clearSessionIfToken(token)) window.dispatchEvent(new Event(unauthorizedEvent))
    },
  }
}

export async function requestJson(path: string, options: ApiRequestOptions = {}): Promise<unknown> {
  const sent = await send(path, options)
  const { response } = sent
  if (response.status === 204) {
    sent.assertSessionCurrent()
    return undefined
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    sent.assertSessionCurrent()
    if (!response.ok) {
      sent.clearExpiredSession()
      throw new ApiError(`请求失败（HTTP ${response.status}）。`, response.status)
    }
    throw new Error('后端响应不是完整的 JSON。')
  }
  sent.assertSessionCurrent()
  if (!response.ok) {
    sent.clearExpiredSession()
    throw new ApiError(apiErrorMessage(body, `请求失败（HTTP ${response.status}）。`), response.status)
  }
  return body
}

function parseUser(value: unknown): AccountUser {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.username !== 'string' ||
    typeof value.createdAt !== 'string') {
    throw new Error('后端返回的账号信息格式有误。')
  }
  return { id: value.id, username: value.username, createdAt: value.createdAt }
}

function parseRecipeWrite(value: unknown): RecipeWriteInput {
  if (!isRecord(value) || typeof value.name !== 'string' ||
    (value.category !== null && typeof value.category !== 'string') ||
    !Array.isArray(value.mealSlots) || !Array.isArray(value.ingredients) || !Array.isArray(value.steps)) {
    throw new Error('后端返回的菜谱字段格式有误。')
  }
  const difficulty = value.difficulty
  const servings = value.servings
  const timeMinutes = value.timeMinutes
  if ((difficulty !== null && difficulty !== 'easy' && difficulty !== 'medium' && difficulty !== 'hard') ||
    (servings !== null && typeof servings !== 'number') ||
    (timeMinutes !== null && typeof timeMinutes !== 'number')) {
    throw new Error('后端返回的菜谱份数、用时或难度格式有误。')
  }

  const mealSlots = value.mealSlots.filter((slot): slot is MealSlot =>
    slot === 'breakfast' || slot === 'lunch' || slot === 'dinner')
  if (mealSlots.length !== value.mealSlots.length) throw new Error('后端返回的餐次取值有误。')

  const ingredients: RecipeIngredient[] = value.ingredients.map((ingredient) => {
    if (!isRecord(ingredient) || typeof ingredient.name !== 'string' ||
      (ingredient.unit !== null && typeof ingredient.unit !== 'string') ||
      (ingredient.quantity !== null && typeof ingredient.quantity !== 'number') ||
      (ingredient.pending !== undefined && typeof ingredient.pending !== 'boolean') ||
      (ingredient.raw !== undefined && typeof ingredient.raw !== 'string') ||
      (ingredient.reason !== undefined && typeof ingredient.reason !== 'string')) {
      throw new Error('后端返回的食材格式有误。')
    }
    return {
      name: ingredient.name,
      quantity: ingredient.quantity as number | null,
      unit: ingredient.unit,
      ...(typeof ingredient.raw === 'string' ? { raw: ingredient.raw } : {}),
      ...(typeof ingredient.pending === 'boolean' ? { pending: ingredient.pending } : {}),
      ...(typeof ingredient.reason === 'string' ? { reason: ingredient.reason } : {}),
    }
  })

  const steps: RecipeStep[] = value.steps.map((step) => {
    if (!isRecord(step) || typeof step.text !== 'string' ||
      (step.section !== null && typeof step.section !== 'string')) throw new Error('后端返回的步骤格式有误。')
    return { text: step.text, section: step.section as string | null }
  })

  let source: RecipeSource | null = null
  if (value.source !== null) {
    if (!isRecord(value.source) || (value.source.url !== null && typeof value.source.url !== 'string') ||
      (value.source.site !== null && typeof value.source.site !== 'string') ||
      (value.source.via !== null && typeof value.source.via !== 'string') ||
      (value.source.publishedAt !== null && typeof value.source.publishedAt !== 'string') ||
      (value.source.title !== undefined && value.source.title !== null && typeof value.source.title !== 'string')) {
      throw new Error('后端返回的来源字段格式有误。')
    }
    source = {
      url: value.source.url as string | null,
      site: value.source.site as string | null,
      via: value.source.via as string | null,
      publishedAt: value.source.publishedAt as string | null,
      ...(typeof value.source.title === 'string' || value.source.title === null ? { title: value.source.title } : {}),
    }
  }

  const recipe: RecipeWriteInput = {
    name: value.name,
    category: value.category,
    difficulty,
    mealSlots,
    servings: servings as number | null,
    timeMinutes: timeMinutes as number | null,
    ingredients,
    steps,
    source,
  }
  return recipe
}

async function storeAuthResponse(value: unknown, attempt: ReturnType<typeof beginAuthAttempt>): Promise<AccountUser> {
  if (!isRecord(value) || typeof value.token !== 'string' || typeof value.expiresAt !== 'string') {
    throw new Error('后端返回的登录会话格式有误。')
  }
  const user = parseUser(value.user)
  if (!currentAuthAttempt(attempt)) {
    await revokeSessionToken(value.token, attempt.apiBaseUrl)
    throw new Error('登录响应已过期，已保留当前账号状态。')
  }
  try {
    storeSession({ user, token: value.token, expiresAt: value.expiresAt }, attempt.apiBaseUrl)
  } catch (error) {
    await revokeSessionToken(value.token, attempt.apiBaseUrl)
    throw error
  }
  return user
}

async function revokeSessionToken(token: string, baseUrl: string): Promise<void> {
  try {
    await requestJson('/auth/logout', { method: 'POST', authenticated: true, token, baseUrl })
  } catch {
    // A stale token must never clear the current browser session.
  }
}

function assertRecipeWrite(recipe: RecipeWriteInput): void {
  if (!recipe.name.trim() || recipe.name.length > 120) throw new Error('菜名须为 1 至 120 个字符。')
  if ((recipe.category?.length ?? 0) > 60) throw new Error('分类不能超过 60 个字符。')
  if (recipe.difficulty !== null && !['easy', 'medium', 'hard'].includes(recipe.difficulty)) {
    throw new Error('请选择有效的难度。')
  }
  if (!Array.isArray(recipe.mealSlots) || recipe.mealSlots.some((slot) =>
    !['breakfast', 'lunch', 'dinner'].includes(slot))) throw new Error('餐次取值无效。')
  if (recipe.servings !== null && (!Number.isInteger(recipe.servings) || recipe.servings < 1 || recipe.servings > 12)) {
    throw new Error('基准份数须为 1 至 12 的整数，或留空。')
  }
  if (recipe.timeMinutes !== null && (!Number.isInteger(recipe.timeMinutes) || recipe.timeMinutes < 1 || recipe.timeMinutes > 600)) {
    throw new Error('用时须为 1 至 600 分钟的整数，或留空。')
  }
  if (recipe.ingredients.length < 1 || recipe.ingredients.length > 60 || recipe.steps.length > 60) {
    throw new Error('食材须为 1 至 60 项，步骤最多 60 步。')
  }
  const seenIngredients = new Set<string>()
  for (const ingredient of recipe.ingredients) {
    if (!ingredient.name.trim() || ingredient.name.length > 60 || (ingredient.unit?.length ?? 0) > 12 ||
      (ingredient.quantity !== null && (!Number.isFinite(ingredient.quantity) || ingredient.quantity <= 0)) ||
      (ingredient.pending && ingredient.quantity !== null) || (ingredient.raw?.length ?? 0) > 200 ||
      (ingredient.reason?.length ?? 0) > 120) throw new Error('请核对食材名称、用量、单位和待确认状态。')
    const key = `${ingredient.name.trim()}|${ingredient.unit ?? ''}`
    if (seenIngredients.has(key)) throw new Error('同名同单位的食材不能重复。')
    seenIngredients.add(key)
  }
  if (recipe.steps.some((step) => !step.text.trim() || step.text.length > 400 || (step.section?.length ?? 0) > 60)) {
    throw new Error('每个烹饪步骤须为 1 至 400 个字符。')
  }
  if (recipe.source?.url) {
    let sourceUrl: URL
    try {
      sourceUrl = new URL(recipe.source.url)
    } catch {
      throw new Error('来源链接格式无效。')
    }
    if (!['http:', 'https:'].includes(sourceUrl.protocol)) throw new Error('来源链接须使用 HTTP 或 HTTPS。')
  }
}

function recipePayload(recipe: RecipeWriteInput): RecipeWriteInput {
  assertRecipeWrite(recipe)
  return {
    name: recipe.name.trim(),
    category: recipe.category?.trim() || null,
    difficulty: recipe.difficulty,
    mealSlots: [...new Set(recipe.mealSlots)],
    servings: recipe.servings,
    timeMinutes: recipe.timeMinutes,
    ingredients: recipe.ingredients.map((ingredient) => ({
      ...ingredient,
      name: ingredient.name.trim(),
      unit: ingredient.unit?.trim() || null,
    })),
    steps: recipe.steps.map((step) => ({ text: step.text.trim(), section: step.section?.trim() || null })),
    source: recipe.source ? {
      url: recipe.source.url,
      site: recipe.source.site,
      title: recipe.source.title ?? null,
      via: recipe.source.via,
      publishedAt: recipe.source.publishedAt,
    } : null,
  }
}

function parsePrivateRecipe(value: unknown): PrivateRecipe {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string') throw new Error('后端返回的私有菜谱格式有误。')
  const recipe = parseRecipeWrite(value)
  assertRecipeWrite(recipe)
  let photo: PhotoMetadata | null = null
  if (value.photo !== null) {
    if (!isRecord(value.photo) || typeof value.photo.mime !== 'string' ||
      typeof value.photo.bytes !== 'number' || !Number.isFinite(value.photo.bytes) ||
      typeof value.photo.updatedAt !== 'string') throw new Error('后端返回的照片信息格式有误。')
    photo = { mime: value.photo.mime, bytes: value.photo.bytes, updatedAt: value.photo.updatedAt }
  }
  return { ...recipe, id: value.id, photo, createdAt: value.createdAt, updatedAt: value.updatedAt }
}

export async function registerAccount(username: string, password: string, inviteCode = ''): Promise<AccountUser> {
  const attempt = beginAuthAttempt()
  validateCredentials(username, password)
  const code = inviteCode.trim()
  const response = await requestJson('/auth/register', {
    method: 'POST', json: { username: username.trim(), password, ...(code ? { inviteCode: code } : {}) }, baseUrl: attempt.apiBaseUrl,
  })
  return storeAuthResponse(response, attempt)
}

export async function loginAccount(username: string, password: string): Promise<AccountUser> {
  const attempt = beginAuthAttempt()
  validateCredentials(username, password)
  const response = await requestJson('/auth/login', {
    method: 'POST', json: { username: username.trim(), password }, baseUrl: attempt.apiBaseUrl,
  })
  return storeAuthResponse(response, attempt)
}

function validateCredentials(username: string, password: string): void {
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username.trim())) {
    throw new Error('用户名须为 3 至 32 位字母、数字、下划线、点或连字符。')
  }
  if (password.length < 8 || password.length > 128) throw new Error('密码长度须为 8 至 128 位。')
}

export async function currentAccount(): Promise<AccountUser> {
  const startingSession = currentSession()
  if (!startingSession) throw new Error('请先登录账号。')
  const response = await requestJson('/auth/me', {
    authenticated: true, token: startingSession.token, baseUrl: startingSession.apiBaseUrl,
  })
  if (!isRecord(response)) throw new Error('后端返回的账号信息格式有误。')
  const user = parseUser(response.user)
  const session = currentSession()
  if (!session || session.token !== startingSession.token) throw new Error('账号已切换，请重新读取账号信息。')
  storeSession({ user, token: session.token, expiresAt: session.expiresAt })
  return user
}

function parseSessionRevocationResult(value: unknown): number {
  if (!isRecord(value) || value.ok !== true || !Number.isSafeInteger(value.revokedSessions) ||
    (value.revokedSessions as number) < 0) {
    throw new Error('后端返回的会话操作结果格式有误。')
  }
  return value.revokedSessions as number
}

function validateAccountPassword(password: string): void {
  if (password.length < 8 || password.length > 128) throw new Error('密码长度须为 8 至 128 位。')
}

async function currentPasswordRequest(path: string, currentPassword: string, newPassword?: string): Promise<number> {
  validateAccountPassword(currentPassword)
  if (newPassword !== undefined) validateAccountPassword(newPassword)
  const session = currentSession()
  if (!session) throw new Error('请先登录账号。')
  const response = await requestJson(path, {
    method: 'POST',
    authenticated: true,
    token: session.token,
    baseUrl: session.apiBaseUrl,
    json: { currentPassword, ...(newPassword !== undefined ? { newPassword } : {}) },
  })
  const revokedSessions = parseSessionRevocationResult(response)
  const current = currentSession()
  if (!current || current.token !== session.token || current.apiBaseUrl !== session.apiBaseUrl) {
    throw new Error('账号已切换，请重新读取账号信息。')
  }
  return revokedSessions
}

export async function changeAccountPassword(currentPassword: string, newPassword: string): Promise<number> {
  return currentPasswordRequest('/auth/password/change', currentPassword, newPassword)
}

export async function revokeOtherAccountSessions(currentPassword: string): Promise<number> {
  return currentPasswordRequest('/auth/sessions/revoke-others', currentPassword)
}

function assertAccountSessionCurrent(session: NonNullable<ReturnType<typeof currentSession>>): void {
  const current = currentSession()
  if (!current || current.token !== session.token || current.apiBaseUrl !== session.apiBaseUrl) {
    throw new Error('账号已切换，请重新读取账号信息。')
  }
}

export async function generateAccountRecoveryCodes(currentPassword: string): Promise<string[]> {
  validateAccountPassword(currentPassword)
  const session = currentSession()
  if (!session) throw new Error('请先登录账号。')
  const response = await requestJson('/auth/recovery-codes', {
    method: 'POST',
    authenticated: true,
    token: session.token,
    baseUrl: session.apiBaseUrl,
    json: { currentPassword },
  })
  if (!isRecord(response) || response.ok !== true || !Array.isArray(response.codes) ||
    response.codes.length !== 8 || !response.codes.every((code) => typeof code === 'string' && isFormattedRecoveryCode(code))) {
    throw new Error('后端返回的恢复码格式有误。')
  }
  assertAccountSessionCurrent(session)
  return response.codes as string[]
}

export async function recoverAccountPassword(
  username: string,
  recoveryCode: string,
  newPassword: string,
): Promise<void> {
  validateCredentials(username, newPassword)
  const normalizedCode = normalizeRecoveryCode(recoveryCode)
  if (!isRecoveryCode(normalizedCode)) throw new Error('恢复码须为 32 位大写十六进制字符。')
  let response: unknown
  try {
    response = await requestJson('/auth/password/recover', {
      method: 'POST',
      json: { username: username.trim(), recoveryCode: normalizedCode, newPassword },
    })
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      throw new ApiError('用户名、恢复码或密码不正确，请检查后重试。', 401)
    }
    throw error
  }
  if (!isRecord(response) || response.ok !== true) throw new Error('后端返回的密码恢复结果格式有误。')
}

export async function deleteAccount(currentPassword: string, confirmUsername: string): Promise<void> {
  validateAccountPassword(currentPassword)
  const session = currentSession()
  if (!session) throw new Error('请先登录账号。')
  if (!matchesAccountDeletionUsername(session.user.username, confirmUsername)) {
    throw new Error('请逐字符输入当前账号显示名（区分大小写）。')
  }
  const response = await requestJson('/auth/account', {
    method: 'DELETE',
    authenticated: true,
    token: session.token,
    baseUrl: session.apiBaseUrl,
    json: { currentPassword, confirmUsername },
  })
  if (response !== undefined) throw new Error('后端删除账号响应格式有误。')
  assertAccountSessionCurrent(session)
  if (!clearSessionIfToken(session.token)) throw new Error('账号已切换，请重新读取账号信息。')
}

export async function logoutAccount(): Promise<void> {
  const session = currentSession()
  invalidateAuthAttempts()
  if (!session) {
    clearSession()
    return
  }
  clearSessionIfToken(session.token)
  try {
    await requestJson('/auth/logout', {
      method: 'POST', authenticated: true, token: session.token, baseUrl: session.apiBaseUrl,
    })
  } finally {
    clearSessionIfToken(session.token)
  }
}

export async function importRecipeDraft(url: string): Promise<ImportedRecipeDraft> {
  const value = await requestJson('/recipes/import', { method: 'POST', json: { url: url.trim() }, timeoutMs: 20000 })
  if (!isRecord(value) || !isRecord(value.draft) || !Array.isArray(value.draft.pendingFields) ||
    !value.draft.pendingFields.every((field) => typeof field === 'string') ||
    !Array.isArray(value.draft.notes) || !value.draft.notes.every((note) => typeof note === 'string') ||
    (value.draft.servingsText !== undefined && value.draft.servingsText !== null && typeof value.draft.servingsText !== 'string')) {
    throw new Error('后端返回的菜谱草稿格式有误。')
  }
  const recipe = parseRecipeWrite(value.draft)
  return {
    ...recipe,
    servingsText: typeof value.draft.servingsText === 'string' ? value.draft.servingsText : null,
    pendingFields: value.draft.pendingFields,
    notes: value.draft.notes,
  }
}

export async function listMyRecipes(): Promise<PrivateRecipe[]> {
  const value = await requestJson('/my/recipes', { authenticated: true })
  if (!isRecord(value) || !Array.isArray(value.recipes)) throw new Error('后端返回的菜谱列表格式有误。')
  return value.recipes.map(parsePrivateRecipe)
}

export async function getMyRecipe(recipeId: string): Promise<PrivateRecipe> {
  const value = await requestJson(`/my/recipes/${encodeURIComponent(recipeId)}`, { authenticated: true })
  if (!isRecord(value)) throw new Error('后端返回的菜谱格式有误。')
  return parsePrivateRecipe(value.recipe)
}

export async function saveConfirmedRecipe(recipe: RecipeWriteInput): Promise<PrivateRecipe> {
  const value = await requestJson('/my/recipes', {
    method: 'POST', authenticated: true, json: recipePayload(recipe),
  })
  if (!isRecord(value)) throw new Error('后端返回的菜谱格式有误。')
  return parsePrivateRecipe(value.recipe)
}

export async function updateMyRecipe(recipeId: string, changes: Partial<RecipeWriteInput>): Promise<PrivateRecipe> {
  const value = await requestJson(`/my/recipes/${encodeURIComponent(recipeId)}`, {
    method: 'PATCH', authenticated: true, json: changes,
  })
  if (!isRecord(value)) throw new Error('后端返回的菜谱格式有误。')
  return parsePrivateRecipe(value.recipe)
}

export async function deleteMyRecipe(recipeId: string): Promise<void> {
  await requestJson(`/my/recipes/${encodeURIComponent(recipeId)}`, { method: 'DELETE', authenticated: true })
}

export async function uploadMyRecipePhoto(recipeId: string, file: File): Promise<PrivateRecipe> {
  const { blob: photo, mimeType } = await prepareRecipePhoto(file)
  if (photo.size <= 0 || photo.size > maxPhotoBytes) throw new Error('照片须大于 0 且不超过 5 MiB。')
  if (!supportedPhotoTypes.has(mimeType) || photo.type !== mimeType) {
    throw new Error('只支持 JPEG、PNG 或 WebP 照片。')
  }

  const result = await requestJson(`/my/recipes/${encodeURIComponent(recipeId)}/photo`, {
    method: 'POST', authenticated: true, body: photo, contentType: mimeType, timeoutMs: 20000,
  })
  if (!isRecord(result)) throw new Error('照片上传响应格式有误。')
  return parsePrivateRecipe(result.recipe)
}

export async function getMyRecipePhoto(recipeId: string): Promise<Blob> {
  const sent = await send(`/my/recipes/${encodeURIComponent(recipeId)}/photo`, { authenticated: true })
  const { response } = sent
  if (!response.ok) {
    const error = await responseError(response)
    sent.assertSessionCurrent()
    sent.clearExpiredSession()
    throw error
  }
  const contentType = response.headers.get('content-type')?.split(';')[0].trim() ?? ''
  if (!supportedPhotoTypes.has(contentType)) throw new Error('后端返回的照片类型无效。')
  const blob = await response.blob()
  sent.assertSessionCurrent()
  return blob
}

export async function deleteMyRecipePhoto(recipeId: string): Promise<PrivateRecipe> {
  const value = await requestJson(`/my/recipes/${encodeURIComponent(recipeId)}/photo`, {
    method: 'DELETE', authenticated: true,
  })
  if (!isRecord(value)) throw new Error('后端返回的菜谱格式有误。')
  return parsePrivateRecipe(value.recipe)
}

export function onSessionExpired(listener: () => void): () => void {
  window.addEventListener(unauthorizedEvent, listener)
  return () => window.removeEventListener(unauthorizedEvent, listener)
}
