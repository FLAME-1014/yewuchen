import './style.css'

import {
  ApiConnectionError,
  deleteMyRecipe,
  deleteMyRecipePhoto,
  importRecipeDraft,
  listMyRecipes,
  loginAccount,
  logoutAccount,
  onSessionExpired,
  registerAccount,
  saveConfirmedRecipe,
  updateMyRecipe,
  uploadMyRecipePhoto,
  getMyRecipePhoto,
} from './api'
import type {
  Difficulty,
  ImportedRecipeDraft,
  MealSlot,
  PrivateRecipe,
  RecipeIngredient,
  RecipeSource,
  RecipeStep,
  RecipeWriteInput,
} from './api'
import { getApiBaseUrl, saveApiBaseUrl } from './api-config'
import {
  createLocalBackup,
  deleteHealthEntry,
  loadLocalData,
  localBackupSummary,
  parseLocalBackup,
  resetGoals,
  saveCookedMeal,
  saveHealthEntry,
  saveLocalData,
} from './local-data'
import type { CookedMealSlot, DailyGoals, HealthEntry, HealthEntryDraft, LocalBackup } from './local-data'
import {
  createLocalShoppingList,
  createShoppingList,
  filterPublicRecipes,
  maxServings,
  readCatalog,
  validatePrivateShoppingSelections,
} from './recipes'
import type { PublicRecipe, RecipeSummary, Selection } from './recipes'
import {
  loadShoppingState,
  retainedBoughtKeys,
  saveShoppingState,
  shoppingItemKey,
} from './shopping-state'
import type { ShoppingState } from './shopping-state'
import { currentSession, takeSessionNotice } from './session'
import { shareRecipeText } from './share'
import { LifeUI } from './life-ui'
import { discoverPublicRecipes } from './recipes'
import { agendaFor, cookingStepCount, cookingStepAt, uid, dayKey as localDayKey } from './life-data'

type Route = 'welcome' | 'auth' | 'today' | 'recipes' | 'shopping' | 'stats' | 'weekly' | 'settings'
type AuthMode = 'login' | 'register'
type GoalName = 'water' | 'sleep' | 'workout'
type HealthKind = HealthEntry['kind']

function required<T extends Element>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector)
  if (!element) throw new Error(`页面缺少必要节点：${selector}`)
  return element
}

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text) element.textContent = text
  return element
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请重试。'
}

const routes: Route[] = ['welcome', 'auth', 'today', 'recipes', 'shopping', 'stats', 'weekly', 'settings']
const screens = new Map<Route, HTMLElement>(routes.map((route) => [route, required(`#screen-${route}`)]))
const appHeader = required<HTMLElement>('#app-header')
const mainContent = required<HTMLElement>('#main-content')
const accountChip = required<HTMLButtonElement>('#account-chip')
const themeToggle = required<HTMLButtonElement>('#theme-toggle')
const themeMeta = required<HTMLMetaElement>('meta[name="theme-color"]')
const toastNode = required<HTMLElement>('#toast')

let localData = loadLocalData()
function currentShoppingOwner(): string {
  const session = currentSession()
  return session ? `${getApiBaseUrl()}|${session.user.username}` : 'anonymous'
}

let shoppingOwner = currentShoppingOwner()
let shoppingState = loadShoppingState(shoppingOwner)
let authMode: AuthMode = 'login'
const initialSession = currentSession()
let authExpired = takeSessionNotice() === 'expired'
let authConnectionUnavailable = false
let authRequestBusy = false
let catalogRecipes: PublicRecipe[] = []
let catalogPromise: Promise<void> | null = null
let privateRecipes: PrivateRecipe[] = []
let privateLoadEpoch = 0
let activityEpoch = 0
let shoppingRequestRevision = 0
let editingRecipeId: string | null = null
let editingSource: RecipeSource | null = null
let selectedBackup: LocalBackup | null = null
let selectedBackupName = ''
let restorePreviewSnapshot = ''
let backupReadEpoch = 0
type SettingsPage = 'root' | 'account' | 'goals' | 'reminders' | 'backup' | 'data' | 'about'
let healthEditorKind: HealthKind | null = null
let healthEditorEntryId: string | null = null
let pendingSleepConfirmation: HealthEntryDraft | null = null
let healthUndoEntries: HealthEntry[] | null = null
let statsWeekOffset = 0
let statsAnchorDay = localDayKey()
let statsPeriod: 'week' | 'month' = 'week'
let recipeTab: 'public' | 'private' = 'public'
let selectedPublicRecipeId: string | null = null
let cookingPaused = false
let selectedTodayDay = localDayKey()
let pantryIngredients = new Set<string>()
let toastTimer: number | null = null
const photoUrls = new Map<string, string>()

const welcomePhoto = required<HTMLImageElement>('#welcome-photo')
welcomePhoto.src = new URL('./assets/dish-tomato-egg.jpg', import.meta.url).href

function settingsSnapshot(): string {
  return JSON.stringify({ localData, shoppingOwner, shoppingState })
}

function clearRestorePreview(close = true): void {
  backupReadEpoch += 1
  selectedBackup = null
  selectedBackupName = ''
  restorePreviewSnapshot = ''
  const check = required<HTMLInputElement>('#restore-confirm-check')
  check.checked = false
  required<HTMLButtonElement>('#confirm-restore').disabled = true
  required<HTMLElement>('#restore-summary').textContent = ''
  required<HTMLElement>('#restore-export-status').textContent = ''
  if (close) {
    const dialog = required<HTMLDialogElement>('#restore-dialog')
    if (dialog.open) dialog.close()
  }
}

const lifeUI = new LifeUI({
  get: () => localData,
  commit: (next) => { saveLocalData(next); localData = next; renderGoals(); renderHealthToday(); renderHealthStats(); renderSettingsSummaries() },
  history: (day) => { selectedTodayDay = day; go('today') },
  record: (kind) => { selectedTodayDay = todayKey(); go('today', true); openHealthEditor(kind) },
  weekly: () => go('weekly'),
})

function resolvedTheme(): 'light' | 'dark' {
  if (localData.theme === 'system') {
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return localData.theme
}

function applyTheme(): void {
  const theme = resolvedTheme()
  document.documentElement.dataset.theme = theme
  themeToggle.textContent = theme === 'dark' ? '浅色' : '深色'
  themeMeta.content = theme === 'dark' ? '#0c1016' : '#f1f3f5'
  const summary = document.getElementById('settings-theme-summary')
  if (summary) summary.textContent = `当前${theme === 'dark' ? '深色' : '浅色'} · 点击切换`
  const settingsToggle = document.getElementById('settings-theme-action')
  if (settingsToggle instanceof HTMLButtonElement) settingsToggle.setAttribute('aria-label', `切换为${theme === 'dark' ? '浅色' : '深色'}主题`)
}

function toast(message: string): void {
  toastNode.textContent = message
  toastNode.hidden = false
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastNode.hidden = true
    toastTimer = null
  }, 2600)
}

function routeFromHash(): Route | null {
  const route = location.hash.replace(/^#/, '')
  return routes.includes(route as Route) ? route as Route : null
}

function go(route: Route, replace = false): void {
  if (routeFromHash() === route) {
    renderRoute(route)
    return
  }
  if (replace) history.replaceState(null, '', `#${route}`)
  else location.hash = route
  if (replace) renderRoute(route)
}

function updateAccountUi(): void {
  const session = currentSession()
  accountChip.textContent = session?.user.username ?? '未登录'
  const settingsCopy = required<HTMLElement>('#settings-account-copy')
  settingsCopy.textContent = session
    ? `${session.user.username} · 登录有效至 ${new Date(session.expiresAt).toLocaleDateString('zh-CN')}`
    : '未登录 · 登录后可以保存自己的菜谱'
  required<HTMLElement>('#settings-account-status').textContent = session
    ? `${session.user.username} · 登录有效至 ${new Date(session.expiresAt).toLocaleDateString('zh-CN')}` : '未登录'
  required<HTMLElement>('#auth-server-value').textContent = getApiBaseUrl()
  required<HTMLInputElement>('#api-base-url').value = getApiBaseUrl()
  required<HTMLElement>('#offline-note').hidden = !authConnectionUnavailable
}

function renderRoute(route: Route): void {
  closeHealthEditor()
  for (const [name, screen] of screens) screen.hidden = name !== route
  if (route !== 'settings') {
    clearRestorePreview()
    const goalDialog = document.getElementById('goal-reset-dialog')
    if (goalDialog instanceof HTMLDialogElement && goalDialog.open) goalDialog.close()
  }
  appHeader.hidden = route === 'welcome' || route === 'auth'
  document.querySelectorAll<HTMLButtonElement>('[data-route]').forEach((button) => {
    if (button.closest('.app-nav')) {
      if (button.dataset.route === route) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    }
  })
  updateAccountUi()
  renderGoals()
  refreshShoppingOwner()
  if (route === 'auth') renderAuth()
  if (route === 'recipes') void loadRecipeData()
  if (route === 'shopping') void loadShoppingData()
  if (route === 'today') renderHealthToday()
  if (route === 'stats') renderHealthStats()
  if (route === 'weekly') lifeUI.openAgenda(selectedTodayDay)
  if (route === 'settings') renderSettings()
  if (route === 'today') lifeUI.refresh(selectedTodayDay)
  window.scrollTo({ top: 0, behavior: 'auto' })
}

const settingsPageIds: Record<SettingsPage, string> = {
  root: 'settings-root', account: 'settings-page-account', goals: 'settings-page-goals',
  reminders: 'settings-page-reminders', backup: 'settings-page-backup', data: 'settings-page-data', about: 'settings-page-about',
}

function renderSettingsSummaries(): void {
  const session = currentSession()
  const life = localData.life
  required<HTMLElement>('#settings-my-recipes-summary').textContent = session ? '登录后可查看、编辑与分享' : '登录后可用 · 点按前往登录'
  required<HTMLElement>('#settings-plans-summary').textContent = `单次 ${life.plans.length} 项 · 重复计划与习惯 ${life.series.length} 项`
  const bought = shoppingState.items.filter((item) => shoppingState.boughtKeys.includes(shoppingItemKey(item))).length
  required<HTMLElement>('#settings-shopping-summary').textContent = shoppingState.items.length
    ? `已买 ${bought}/${shoppingState.items.length} 项` : '查看当前采购清单'
  const enabledReminders = life.reminders.filter((rule) => rule.enabled).length
  required<HTMLElement>('#settings-reminders-summary').textContent = `${enabledReminders} 条启用 · 共 ${life.reminders.length} 条`
}

function showSettingsPage(page: SettingsPage): void {
  clearRestorePreview()
  for (const [name, id] of Object.entries(settingsPageIds) as Array<[SettingsPage, string]>) {
    required<HTMLElement>(`#${id}`).hidden = name !== page
  }
  if (page === 'account') updateAccountUi()
  if (page === 'goals') renderGoals()
  if (page === 'reminders' || page === 'data') lifeUI.renderSettings()
  renderSettingsSummaries()
  const heading = required<HTMLElement>(`#${settingsPageIds[page]} h1`)
  heading.tabIndex = -1
  heading.focus({ preventScroll: true })
  window.scrollTo({ top: 0, behavior: 'auto' })
}

const settingsScreen = required<HTMLElement>('#screen-settings')
settingsScreen.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const open = target.closest<HTMLElement>('[data-settings-open]')
  const requestedPage = open?.dataset.settingsOpen as SettingsPage | undefined
  if (requestedPage && requestedPage in settingsPageIds) { showSettingsPage(requestedPage); return }
  if (target.closest('[data-settings-back]')) { showSettingsPage('root'); return }
  const destination = target.closest<HTMLElement>('[data-settings-destination]')?.dataset.settingsDestination
  if (destination && routes.includes(destination as Route)) { go(destination as Route); return }
})

required<HTMLButtonElement>('#settings-my-recipes').addEventListener('click', () => {
  if (!currentSession()) { go('auth'); return }
  recipeTab = 'private'
  go('recipes')
})

function toggleTheme(): void {
  const previous = localData
  localData = { ...localData, theme: resolvedTheme() === 'dark' ? 'light' : 'dark' }
  try {
    saveLocalData(localData)
    applyTheme()
    renderSettingsSummaries()
  } catch (error) { localData = previous; required<HTMLElement>('#settings-status').textContent = errorMessage(error) }
}

document.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const routeButton = target.closest<HTMLElement>('[data-route]')
  const route = routeButton?.dataset.route
  if (route && routes.includes(route as Route)) go(route as Route)
})

required('#welcome-auth').addEventListener('click', () => go('auth'))
required('#welcome-skip').addEventListener('click', () => {
  localData = { ...localData, welcomeSeen: true }
  saveLocalData(localData)
  go('today')
})
required('#auth-skip').addEventListener('click', () => {
  localData = { ...localData, welcomeSeen: true }
  saveLocalData(localData)
  go('today')
})
function openDataSettings(): void {
  go('settings', true)
  showSettingsPage('data')
  required<HTMLInputElement>('#api-base-url').focus()
}
required('#auth-settings').addEventListener('click', openDataSettings)
required('#auth-offline-settings').addEventListener('click', openDataSettings)
required('#auth-enter').addEventListener('click', () => go('today'))
accountChip.addEventListener('click', () => go('settings'))
themeToggle.addEventListener('click', toggleTheme)
required<HTMLButtonElement>('#settings-theme-action').addEventListener('click', toggleTheme)
window.addEventListener('hashchange', () => renderRoute(routeFromHash() ?? 'today'))

const authForm = required<HTMLFormElement>('#auth-form')
const authTitle = required<HTMLElement>('#auth-title')
const authSubtitle = required<HTMLElement>('#auth-subtitle')
const authUsername = required<HTMLInputElement>('#auth-username')
const authPassword = required<HTMLInputElement>('#auth-password')
const authInvite = required<HTMLInputElement>('#auth-invite')
const authInviteField = required<HTMLElement>('#auth-invite-field')
const authConfirm = required<HTMLInputElement>('#auth-confirm')
const authConfirmField = required<HTMLElement>('#auth-confirm-field')
const authError = required<HTMLElement>('#auth-error')
const authExpiredBanner = required<HTMLElement>('#auth-expired')
const authOfflineBanner = required<HTMLElement>('#auth-offline')
const authSubmit = required<HTMLButtonElement>('#auth-submit')
const authSubmitLabel = required<HTMLElement>('#auth-submit-label')
const authDone = required<HTMLElement>('#auth-done')

function setAuthMode(mode: AuthMode): void {
  authMode = mode
  const registering = mode === 'register'
  required<HTMLButtonElement>('#auth-mode-login').setAttribute('aria-selected', String(!registering))
  required<HTMLButtonElement>('#auth-mode-register').setAttribute('aria-selected', String(registering))
  authTitle.textContent = registering ? '注册' : '登录'
  authSubtitle.textContent = registering
    ? '注册后直接获得当前服务的登录状态；每日目标仍只存本机。'
    : '登录后可以保存自己的菜谱和照片；每日目标仍只存本机。'
  authSubmitLabel.textContent = registering ? '注册并登录' : '登录'
  authConfirmField.hidden = !registering
  authInviteField.hidden = !registering
  authConfirm.required = registering
  authPassword.autocomplete = registering ? 'new-password' : 'current-password'
  if (!registering) {
    authConfirm.value = ''
    authConfirm.setCustomValidity('')
    authInvite.value = ''
  }
  authError.hidden = true
}

function validatePasswordConfirmation(): void {
  authConfirm.setCustomValidity(authMode === 'register' && authConfirm.value !== authPassword.value
    ? '两次输入的密码不一致。' : '')
}

function setAuthBusy(busy: boolean): void {
  authRequestBusy = busy
  authSubmit.disabled = busy || !navigator.onLine
  if (!navigator.onLine) required<HTMLElement>('#auth-offline').hidden = false
  authSubmit.setAttribute('aria-busy', String(busy))
  authUsername.disabled = busy
  authPassword.disabled = busy
  authConfirm.disabled = busy
  authInvite.disabled = busy
  required<HTMLButtonElement>('#auth-mode-login').disabled = busy
  required<HTMLButtonElement>('#auth-mode-register').disabled = busy
  const offlineSettings = document.querySelector<HTMLButtonElement>('#auth-offline-settings')
  if (offlineSettings) offlineSettings.disabled = busy
}

function renderAuth(): void {
  const session = currentSession()
  authExpiredBanner.hidden = !authExpired || Boolean(session)
  authOfflineBanner.hidden = Boolean(session) || (navigator.onLine && !authConnectionUnavailable)
  authForm.hidden = Boolean(session)
  authDone.hidden = !session
  required<HTMLElement>('.auth-foot').hidden = Boolean(session)
  authSubmit.disabled = authRequestBusy || !navigator.onLine
  if (session) {
    authOfflineBanner.hidden = true
    required<HTMLElement>('#auth-done-copy').textContent =
      `账号 ${session.user.username} · 登录状态有效至 ${new Date(session.expiresAt).toLocaleDateString('zh-CN')}`
  } else {
    if (!navigator.onLine) authOfflineBanner.hidden = false
    setAuthMode(authMode)
  }
}

window.addEventListener('offline', () => {
  authConnectionUnavailable = true
  renderAuth()
  required<HTMLElement>('#offline-note').hidden = false
})
window.addEventListener('online', () => {
  authConnectionUnavailable = false
  renderAuth()
  required<HTMLElement>('#offline-note').hidden = true
})

required('#auth-mode-login').addEventListener('click', () => setAuthMode('login'))
required('#auth-mode-register').addEventListener('click', () => setAuthMode('register'))
authPassword.addEventListener('input', validatePasswordConfirmation)
authConfirm.addEventListener('input', validatePasswordConfirmation)
document.querySelectorAll<HTMLButtonElement>('[data-password-target]').forEach((button) => {
  button.addEventListener('click', () => {
    const input = required<HTMLInputElement>(`#${button.dataset.passwordTarget}`)
    const showing = input.type === 'text'
    input.type = showing ? 'password' : 'text'
    button.textContent = showing ? '显示' : '隐藏'
    button.setAttribute('aria-pressed', String(!showing))
  })
})

authForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  validatePasswordConfirmation()
  if (!authForm.reportValidity()) return
  setAuthBusy(true)
  authConnectionUnavailable = !navigator.onLine
  authError.hidden = true
  renderAuth()
  try {
    if (authMode === 'register') await registerAccount(authUsername.value, authPassword.value, authInvite.value.trim())
    else await loginAccount(authUsername.value, authPassword.value)
    localData = { ...localData, welcomeSeen: true }
    saveLocalData(localData)
    authExpired = false
    authConnectionUnavailable = false
    authPassword.value = ''
    authInvite.value = ''
    authConfirm.value = ''
    activityEpoch += 1
    updateAccountUi()
    renderAuth()
  } catch (error) {
    if (error instanceof ApiConnectionError || !navigator.onLine) {
      authConnectionUnavailable = true
      authOfflineBanner.hidden = false
      required<HTMLElement>('#offline-note').hidden = false
    } else {
      authError.textContent = errorMessage(error)
      authError.hidden = false
    }
  } finally {
    setAuthBusy(false)
  }
})

async function signOut(statusTarget: HTMLElement): Promise<void> {
  activityEpoch += 1
  privateLoadEpoch += 1
  clearPhotoUrls()
  privateRecipes = []
  let message: string
  try {
    await logoutAccount()
    message = '已退出登录。本地目标没有改变。'
  } catch (error) {
    message = errorMessage(error)
  }
  updateAccountUi()
  renderAuth()
  renderPrivateRecipes()
  renderShoppingSelections()
  renderSettingsSummaries()
  statusTarget.textContent = message
  if (statusTarget === authError) statusTarget.hidden = false
}

required('#auth-signout').addEventListener('click', () => void signOut(authError))

onSessionExpired(() => {
  activityEpoch += 1
  privateLoadEpoch += 1
  authExpired = true
  privateRecipes = []
  clearPhotoUrls()
  go('auth')
})

const goalBounds: Record<GoalName, { key: keyof DailyGoals; min: number; max: number; step: number }> = {
  water: { key: 'waterMl', min: 500, max: 5000, step: 250 },
  sleep: { key: 'sleepMinutes', min: 240, max: 720, step: 30 },
  workout: { key: 'workoutMinutes', min: 10, max: 120, step: 5 },
}

function todayKey(): string {
  return localDayKey()
}

function shiftDay(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00`)
  date.setDate(date.getDate() + amount)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function formatDay(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short' })
}

function entriesFor(kind: HealthKind, day?: string): HealthEntry[] {
  return localData.entries.filter((entry) => entry.kind === kind && (!day || entry.day === day))
    .sort((left, right) => kind === 'sleep'
      ? left.day.localeCompare(right.day)
      : right.day.localeCompare(left.day) || right.id.localeCompare(left.id))
}

function entryValue(entry: HealthEntry): string {
  if (entry.kind === 'water') return `${entry.amount} ml`
  if (entry.kind === 'workout') return `${entry.label} · ${entry.amount} 分钟`
  return `${entry.start}–${entry.end} · ${Math.floor(entry.amount / 60)} 小时 ${entry.amount % 60} 分钟`
}

function renderHealthToday(day = selectedTodayDay): void {
  selectedTodayDay = day
  required<HTMLInputElement>('#health-view-day').value = day
  required<HTMLElement>('#health-date').textContent = formatDay(day)
  const totals = {
    water: entriesFor('water', day).reduce((sum, entry) => sum + entry.amount, 0),
    sleep: entriesFor('sleep', day).at(-1)?.amount ?? 0,
    workout: entriesFor('workout', day).reduce((sum, entry) => sum + entry.amount, 0),
  }
  required<HTMLOutputElement>('#health-water-progress').value = `${totals.water} / ${localData.goals.waterMl} ml`
  required<HTMLOutputElement>('#health-sleep-progress').value = totals.sleep
    ? `${Math.floor(totals.sleep / 60)} 小时 ${totals.sleep % 60} 分 / ${localData.goals.sleepMinutes / 60} 小时`
    : `目标 ${localData.goals.sleepMinutes / 60} 小时`
  required<HTMLOutputElement>('#health-workout-progress').value = `${totals.workout} / ${localData.goals.workoutMinutes} 分钟`
  renderHealthEntries('water', '#health-water-list', day)
  renderHealthEntries('sleep', '#health-sleep-list', day)
  renderHealthEntries('workout', '#health-workout-list', day)
  renderTodayMeals(day)
  renderResumeCooking()
}

function mealSlotLabel(slot: CookedMealSlot): string {
  return slot === 'breakfast' ? '早餐' : slot === 'lunch' ? '午餐' : '晚餐'
}

function renderTodayMeals(day: string): void {
  const meals = localData.cookedMeals.filter((meal) => meal.day === day)
    .sort((left, right) => left.mealSlot.localeCompare(right.mealSlot))
  required<HTMLElement>('#today-meal-count').textContent = `${meals.length} 餐`
  const list = required<HTMLUListElement>('#today-meals')
  list.replaceChildren(...meals.map((meal) => {
    const row = node('li', 'meal-log-row')
    row.append(node('strong', '', mealSlotLabel(meal.mealSlot)), node('span', '', meal.recipeName))
    return row
  }))
  if (!meals.length) list.append(node('li', 'health-entry-empty', '今天还没有完成的自炊餐次'))
}

function renderHealthEntries(kind: HealthKind, selector: string, day: string): void {
  const list = required<HTMLUListElement>(selector)
  const entries = entriesFor(kind, day)
  list.replaceChildren(...healthEntryRows(entries))
  if (entries.length === 0) list.append(node('li', 'health-entry-empty', '今天还没有记录'))
}

function healthEntryRows(entries: HealthEntry[]): HTMLLIElement[] {
  return entries.map((entry) => {
    const row = node('li', 'health-entry')
    const detail = node('span', '', entryValue(entry))
    const actions = node('span', 'health-entry-actions')
    const edit = node('button', 'text-button', '修改')
    edit.type = 'button'
    edit.dataset.editEntry = entry.id
    const remove = node('button', 'text-button danger-text', '删除')
    remove.type = 'button'
    remove.dataset.deleteEntry = entry.id
    actions.append(edit, remove)
    row.append(detail, actions)
    return row
  })
}

function renderHealthStats(): void {
  const root = required<HTMLElement>('#weekly-stats')
  const days = statsPeriod === 'week'
    ? Array.from({ length: 7 }, (_, index) => shiftDay(statsAnchorDay, index - ((new Date(`${statsAnchorDay}T12:00:00`).getDay() + 6) % 7)))
    : (() => {
      const first = `${statsAnchorDay.slice(0, 7)}-01`
      const next = new Date(`${first}T12:00:00`); next.setMonth(next.getMonth() + 1)
      const count = Math.round((next.getTime() - new Date(`${first}T12:00:00`).getTime()) / 86400000)
      return Array.from({ length: count }, (_, index) => shiftDay(first, index))
    })()
  const weekLabel = required<HTMLOutputElement>('#stats-week-label')
  weekLabel.value = statsPeriod === 'month'
    ? `${days[0]} — ${days[days.length - 1]}`
    : `${formatDay(days[0])} — ${formatDay(days[6])}`
  required<HTMLElement>('#stats-title').textContent = statsPeriod === 'month' ? '本月记录' : '本周记录'
  const activePeriodStart = statsPeriod === 'week'
    ? shiftDay(todayKey(), -((new Date(`${todayKey()}T12:00:00`).getDay() + 6) % 7))
    : `${todayKey().slice(0, 7)}-01`
  required<HTMLButtonElement>('#stats-next-week').disabled = days[0] >= activePeriodStart
  const summaries = days.map((day) => ({
    day,
    entries: localData.entries.filter((entry) => entry.day === day),
    water: entriesFor('water', day).reduce((sum, entry) => sum + entry.amount, 0),
    sleep: entriesFor('sleep', day).at(-1)?.amount ?? 0,
    workout: entriesFor('workout', day).reduce((sum, entry) => sum + entry.amount, 0),
  }))
  const cookedMeals = localData.cookedMeals.filter((meal) => days.includes(meal.day))
  required<HTMLOutputElement>('#weekly-cook-count').value = `${cookedMeals.length} 餐`
  lifeUI.review(days)
  required<HTMLButtonElement>('#stats-previous-week').textContent = statsPeriod === 'month' ? '上一月' : '上一周'
  required<HTMLButtonElement>('#stats-next-week').textContent = statsPeriod === 'month' ? '下一月' : '下一周'
  required<HTMLElement>('#weekly-cook-title').textContent = statsPeriod === 'month' ? '本月做过几餐' : '本周做过几餐'
  root.replaceChildren(...summaries.map((summary) => {
    const row = node('article', 'weekly-row')
    row.append(node('h2', '', formatDay(summary.day)))
    const details = node('dl', 'weekly-values')
    details.append(
      node('dt', '', '饮水'), node('dd', '', `${summary.water} ml`),
      node('dt', '', '睡眠'), node('dd', '', summary.sleep ? `${(summary.sleep / 60).toFixed(1)} 小时` : '—'),
      node('dt', '', '运动'), node('dd', '', `${summary.workout} 分钟`),
    )
    row.append(details)
    const history = node('ul', 'health-entry-list weekly-entry-list')
    history.append(...summary.entries.map((entry) => {
      const item = node('li', 'health-entry')
      item.append(node('span', '', `${entry.kind === 'water' ? '饮水' : entry.kind === 'sleep' ? '睡眠' : '运动'} · ${entryValue(entry)}`))
      return item
    }))
    const dayMeals = localData.cookedMeals.filter((meal) => meal.day === summary.day)
    for (const meal of dayMeals) history.append(node('li', 'weekly-plan-summary', `自炊 · ${meal.mealSlot === 'breakfast' ? '早餐' : meal.mealSlot === 'lunch' ? '午餐' : '晚餐'} · ${meal.recipeName}`))
    const agenda = lifeUIAgendaFor(summary.day)
    if (agenda.length) {
      const plans = node('li', 'weekly-plan-summary')
      plans.textContent = `安排 ${agenda.filter((item) => item.status === 'done').length}/${agenda.length} 完成 · ${agenda.filter((item) => item.status === 'skipped').length} 次跳过`
      history.append(plans)
    }
    if (!summary.entries.length && !dayMeals.length) history.append(node('li', 'health-entry-empty', '这一天没有记录'))
    const dayButton = node('button', 'text-button', '查看这一天')
    dayButton.type = 'button'
    dayButton.dataset.historyDay = summary.day
    row.append(dayButton)
    row.append(history)
    return row
  }))
}

required<HTMLButtonElement>('#stats-previous-week').addEventListener('click', () => {
  statsAnchorDay = statsPeriod === 'week' ? shiftDay(statsAnchorDay, -7) : shiftMonthDay(statsAnchorDay, -1)
  statsWeekOffset += 1
  renderHealthStats()
})
required<HTMLButtonElement>('#stats-next-week').addEventListener('click', () => {
  if (statsAnchorDay >= todayKey()) return
  statsAnchorDay = statsPeriod === 'week' ? shiftDay(statsAnchorDay, 7) : shiftMonthDay(statsAnchorDay, 1)
  statsWeekOffset = Math.max(0, statsWeekOffset - 1)
  renderHealthStats()
})

function shiftMonthDay(day: string, delta: number): string {
  const date = new Date(`${day.slice(0, 7)}-01T12:00:00`)
  date.setMonth(date.getMonth() + delta)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`
}

function lifeUIAgendaFor(day: string): ReturnType<typeof agendaFor> {
  return agendaFor(localData.life, day)
}

required<HTMLSelectElement>('#stats-period').addEventListener('change', (event) => {
  statsPeriod = (event.currentTarget as HTMLSelectElement).value as 'week' | 'month'
  statsAnchorDay = todayKey(); renderHealthStats()
})

document.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const historyDay = target.closest<HTMLElement>('[data-history-day]')?.dataset.historyDay
  if (historyDay) { selectedTodayDay = historyDay; go('today') }
})

required<HTMLInputElement>('#health-view-day').addEventListener('change', (event) => {
  const day = (event.currentTarget as HTMLInputElement).value
  if (!day) return
  renderHealthToday(day); lifeUI.refresh(day)
})

function closeHealthEditor(): void {
  const wasVisible = !required<HTMLFormElement>('#health-entry-form').hidden
  required<HTMLFormElement>('#health-entry-form').hidden = true
  required<HTMLElement>('#health-entry-status').textContent = ''
  healthEditorKind = null
  healthEditorEntryId = null
  pendingSleepConfirmation = null
  if (wasVisible) required<HTMLElement>('#health-title').focus()
}

function openHealthEditor(kind: HealthKind, entry?: HealthEntry): void {
  healthEditorKind = kind
  healthEditorEntryId = entry?.id ?? null
  pendingSleepConfirmation = null
  required<HTMLElement>('#health-editor-title').textContent = `${entry ? '修改' : '记录'}${kind === 'water' ? '饮水' : kind === 'sleep' ? '睡眠' : '运动'}`
  required<HTMLInputElement>('#health-entry-day').value = entry?.day ?? selectedTodayDay
  const amount = required<HTMLInputElement>('#health-entry-amount')
  const amountField = required<HTMLElement>('#health-amount-field')
  const startField = required<HTMLElement>('#health-start-field')
  const endField = required<HTMLElement>('#health-end-field')
  const labelField = required<HTMLElement>('#health-label-field')
  startField.hidden = kind !== 'sleep'
  endField.hidden = kind !== 'sleep'
  labelField.hidden = kind !== 'workout'
  amountField.hidden = kind === 'sleep'
  amount.required = kind !== 'sleep'
  amount.max = kind === 'water' ? '2000' : '300'
  amount.value = entry && kind !== 'sleep' ? String(entry.amount) : kind === 'water' ? '250' : '30'
  required<HTMLElement>('#health-amount-label').textContent = kind === 'water' ? '饮水量（ml）' : '运动时长（分钟）'
  required<HTMLInputElement>('#health-entry-start').value = entry?.kind === 'sleep' ? entry.start : '23:00'
  required<HTMLInputElement>('#health-entry-end').value = entry?.kind === 'sleep' ? entry.end : '07:00'
  required<HTMLInputElement>('#health-entry-label').value = entry?.kind === 'workout' ? entry.label : '运动'
  required<HTMLElement>('#health-entry-status').textContent = ''
  required<HTMLButtonElement>('#health-entry-save').textContent = entry ? '保存修改' : '保存记录'
  const editor = required<HTMLFormElement>('#health-entry-form')
  editor.hidden = false
  editor.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  required<HTMLInputElement>(kind === 'sleep' ? '#health-entry-start' : '#health-entry-amount').focus()
}

function healthDraftFromForm(kind: HealthKind): HealthEntryDraft {
  const day = required<HTMLInputElement>('#health-entry-day').value
  if (kind === 'sleep') {
    const start = required<HTMLInputElement>('#health-entry-start').value
    const end = required<HTMLInputElement>('#health-entry-end').value
    const minutes = sleepDurationFromClock(day, start, end)
    if (minutes < 30 || minutes > 14 * 60) throw new Error('睡眠需在 30 分钟到 14 小时之间。')
    return { id: healthEditorEntryId ?? undefined, kind, day, amount: minutes, start, end, label: '' }
  }
  const amount = required<HTMLInputElement>('#health-entry-amount').valueAsNumber
  return {
    id: healthEditorEntryId ?? undefined,
    kind,
    day,
    amount,
    start: '',
    end: '',
    label: kind === 'workout' ? required<HTMLInputElement>('#health-entry-label').value.trim() : '',
  }
}

function sleepDurationFromClock(day: string, start: string, end: string): number {
  const from = `${shiftDay(day, start > end ? -1 : 0)}T${start}:00`
  return (new Date(`${day}T${end}:00`).getTime() - new Date(from).getTime()) / 60000
}

function commitHealthEntries(entries: HealthEntry[], successMessage: string): void {
  const previous = localData.entries
  localData = { ...localData, entries }
  try {
    saveLocalData(localData)
    healthUndoEntries = previous
    renderHealthToday()
    renderHealthStats()
    if (!required<HTMLFormElement>('#health-entry-form').hidden) {
      required<HTMLElement>('#health-entry-status').textContent = successMessage
    }
    toastWithUndo(successMessage)
  } catch (error) {
    localData = { ...localData, entries: previous }
    required<HTMLElement>('#health-entry-status').textContent = errorMessage(error)
  }
}

function toastWithUndo(message: string): void {
  toastNode.replaceChildren(document.createTextNode(message + ' '))
  const undo = node('button', 'toast-undo', '撤销')
  undo.type = 'button'
  undo.addEventListener('click', () => {
    if (!healthUndoEntries) return
    const restored = healthUndoEntries
    healthUndoEntries = null
    const prior = localData.entries
    localData = { ...localData, entries: restored }
    try {
      saveLocalData(localData)
      renderHealthToday()
      renderHealthStats()
      toastNode.replaceChildren(document.createTextNode('已撤销'))
    } catch (error) {
      localData = { ...localData, entries: prior }
      required<HTMLElement>('#settings-status').textContent = errorMessage(error)
    }
  })
  toastNode.append(undo)
  toastNode.hidden = false
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastNode.hidden = true
    toastTimer = null
  }, 6000)
}

required<HTMLButtonElement>('#quick-water').addEventListener('click', () => {
  const result = saveHealthEntry(localData.entries, {
    kind: 'water', day: selectedTodayDay, amount: 250, start: '', end: '', label: '',
  })
  if ('saved' in result) commitHealthEntries(result.saved, '已记下饮水 250 ml')
})

document.querySelectorAll<HTMLButtonElement>('[data-add-entry]').forEach((button) => {
  button.addEventListener('click', () => openHealthEditor(button.dataset.addEntry as HealthKind))
})

required<HTMLFormElement>('#health-entry-form').addEventListener('submit', (event) => {
  event.preventDefault()
  const form = event.currentTarget
  if (!(form instanceof HTMLFormElement) || !form.reportValidity() || !healthEditorKind) return
  const status = required<HTMLElement>('#health-entry-status')
  try {
    const original = localData.entries.find((entry) => entry.id === healthEditorEntryId)
    const draft = pendingSleepConfirmation ?? { ...(original ?? {}), ...healthDraftFromForm(healthEditorKind) }
    const result = saveHealthEntry(localData.entries, draft, pendingSleepConfirmation !== null)
    if ('requiresConfirmation' in result) {
      pendingSleepConfirmation = draft
      status.textContent = '与昨晚记录相差超过 30 分钟。再次保存将覆盖昨晚的睡眠记录。'
      required<HTMLButtonElement>('#health-entry-save').textContent = '确认覆盖睡眠记录'
      return
    }
    const kind = healthEditorKind
    selectedTodayDay = draft.day
    commitHealthEntries(result.saved, kind === 'sleep' ? '睡眠记录已保存' : '健康记录已保存')
    closeHealthEditor()
  } catch (error) {
    status.textContent = errorMessage(error)
  }
})

for (const selector of ['#health-entry-cancel', '#health-entry-cancel-top']) {
  required<HTMLButtonElement>(selector).addEventListener('click', closeHealthEditor)
}

document.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof HTMLElement)) return
  const editButton = target.closest<HTMLButtonElement>('[data-edit-entry]')
  const deleteButton = target.closest<HTMLButtonElement>('[data-delete-entry]')
  if (editButton) {
    const entry = localData.entries.find((current) => current.id === editButton.dataset.editEntry)
    if (entry) { selectedTodayDay = entry.day; go('today', true); openHealthEditor(entry.kind, entry) }
  }
  if (deleteButton) {
    const entry = localData.entries.find((current) => current.id === deleteButton.dataset.deleteEntry)
    if (entry && window.confirm(`确认删除${entry.kind === 'water' ? '饮水' : entry.kind === 'sleep' ? '睡眠' : '运动'}记录吗？`)) {
      commitHealthEntries(deleteHealthEntry(localData.entries, entry.id), '记录已删除')
    }
  }
})

function goalLabel(goal: GoalName, value: number): string {
  if (goal === 'water') return `${value / 1000} L`
  if (goal === 'sleep') return `${value / 60} 小时`
  return `${value} 分钟`
}

function renderGoals(): void {
  const values: Record<GoalName, number> = {
    water: localData.goals.waterMl,
    sleep: localData.goals.sleepMinutes,
    workout: localData.goals.workoutMinutes,
  }
  for (const goal of Object.keys(values) as GoalName[]) {
    const label = goalLabel(goal, values[goal])
    required<HTMLOutputElement>(`#goal-${goal}`).value = label
    required<HTMLElement>(`#today-${goal}`).textContent = label
    document.querySelectorAll<HTMLButtonElement>(`[data-goal-step="${goal}"]`).forEach((button) => {
      const next = values[goal] + Number(button.dataset.delta)
      button.disabled = next < goalBounds[goal].min || next > goalBounds[goal].max
    })
  }
}

document.querySelectorAll<HTMLButtonElement>('[data-goal-step]').forEach((button) => {
  button.addEventListener('click', () => {
    const goal = button.dataset.goalStep as GoalName
    const config = goalBounds[goal]
    if (!config) return
    const current = localData.goals[config.key]
    const next = Math.min(config.max, Math.max(config.min, current + Number(button.dataset.delta)))
    const previous = localData
    localData = { ...localData, goals: { ...localData.goals, [config.key]: next } }
    try {
      saveLocalData(localData)
      renderGoals()
      renderSettingsSummaries()
      renderHealthToday()
      toast('目标已保存')
    } catch (error) {
      localData = previous
      required<HTMLElement>('#settings-status').textContent = errorMessage(error)
    }
  })
})

const goalResetDialog = required<HTMLDialogElement>('#goal-reset-dialog')
required<HTMLButtonElement>('#reset-goals').addEventListener('click', () => {
  required<HTMLElement>('#goal-reset-status').textContent = ''
  goalResetDialog.showModal()
})
required<HTMLButtonElement>('#cancel-goal-reset').addEventListener('click', () => goalResetDialog.close())
goalResetDialog.addEventListener('cancel', () => { /* Native Escape closes this confirmation. */ })
required<HTMLButtonElement>('#confirm-goal-reset').addEventListener('click', () => {
  const previous = localData
  const next = resetGoals(localData)
  try {
    saveLocalData(next)
    localData = next
    renderGoals()
    renderSettingsSummaries()
    renderHealthToday()
    goalResetDialog.close()
    required<HTMLElement>('#settings-status').textContent = '默认目标已恢复：饮水 2 L、睡眠 8 小时、运动 30 分钟。'
  } catch (error) {
    localData = previous
    required<HTMLElement>('#goal-reset-status').textContent = errorMessage(error)
  }
})
goalResetDialog.addEventListener('close', () => {
  if (!screens.get('settings')?.hidden && !required<HTMLElement>('#settings-page-goals').hidden) showSettingsPage('root')
})

function renderSettings(): void {
  updateAccountUi()
  renderGoals()
  required<HTMLElement>('#logout-panel').hidden = true
  renderSettingsSummaries()
  showSettingsPage('root')
}

required('#settings-account').addEventListener('click', () => {
  if (currentSession()) required<HTMLElement>('#logout-panel').hidden = false
  else go('auth')
})
required('#cancel-logout').addEventListener('click', () => { required<HTMLElement>('#logout-panel').hidden = true })
required('#confirm-logout').addEventListener('click', () => {
  required<HTMLElement>('#logout-panel').hidden = true
  void signOut(required<HTMLElement>('#settings-status'))
})

required<HTMLFormElement>('#api-form').addEventListener('submit', (event) => {
  event.preventDefault()
  const form = event.currentTarget
  if (!(form instanceof HTMLFormElement) || !form.reportValidity()) return
  const status = required<HTMLElement>('#settings-status')
  const before = currentSession()
  try {
    const saved = saveApiBaseUrl(required<HTMLInputElement>('#api-base-url').value)
    authConnectionUnavailable = false
    required<HTMLElement>('#offline-note').hidden = true
    activityEpoch += 1
    privateLoadEpoch += 1
    const after = currentSession()
    takeSessionNotice()
    clearPhotoUrls()
    privateRecipes = []
    updateAccountUi()
    renderPrivateRecipes()
    renderShoppingSelections()
    renderSettingsSummaries()
    status.textContent = before && !after
      ? `服务地址已更新为 ${saved}。旧地址的登录状态已清除。`
      : `服务地址已更新为 ${saved}。`
  } catch (error) {
    status.textContent = errorMessage(error)
  }
})

function exportLocalBackup(status: HTMLElement): boolean {
  try {
    const backup = createLocalBackup(localData, shoppingState)
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = '贪狼化忌备份.json'
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
    status.textContent = '已导出「贪狼化忌备份.json」。'
    return true
  } catch (error) {
    status.textContent = errorMessage(error)
    return false
  }
}

required('#export-backup').addEventListener('click', () => exportLocalBackup(required<HTMLElement>('#settings-status')))

const restoreDialog = required<HTMLDialogElement>('#restore-dialog')
const restoreConfirmCheck = required<HTMLInputElement>('#restore-confirm-check')
const restoreConfirmButton = required<HTMLButtonElement>('#confirm-restore')
const restoreSummary = required<HTMLElement>('#restore-summary')
const backupInput = required<HTMLInputElement>('#backup-file')
required('#pick-backup').addEventListener('click', () => {
  clearRestorePreview()
  backupInput.value = ''
  backupInput.click()
})
restoreConfirmCheck.addEventListener('change', () => { restoreConfirmButton.disabled = !restoreConfirmCheck.checked })
restoreDialog.addEventListener('cancel', () => clearRestorePreview(false))
restoreDialog.addEventListener('close', () => {
  if (!restoreDialog.open) clearRestorePreview(false)
})

function refreshRestorePreview(message = ''): void {
  if (!selectedBackup) return
  restorePreviewSnapshot = settingsSnapshot()
  restoreConfirmCheck.checked = false
  restoreConfirmButton.disabled = true
  restoreSummary.textContent = `${localBackupSummary(selectedBackup, localData, shoppingState, selectedBackupName)}${message ? `\n\n${message}` : ''}`
}

required<HTMLInputElement>('#backup-file').addEventListener('change', async (event) => {
  const input = event.currentTarget
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return
  clearRestorePreview()
  const revision = backupReadEpoch
  const file = input.files[0]
  const status = required<HTMLElement>('#settings-status')
  try {
    if (file.size <= 0 || file.size > 2 * 1024 * 1024) throw new Error('备份文件须大于 0 且不超过 2 MiB。')
    const parsed = parseLocalBackup(await file.text())
    if (revision !== backupReadEpoch || required<HTMLElement>('#screen-settings').hidden) return
    selectedBackup = parsed
    selectedBackupName = file.name
    refreshRestorePreview()
    restoreDialog.showModal()
    status.textContent = '备份已校验，请比较文件内容与本机当前资料。'
  } catch (error) {
    if (revision === backupReadEpoch) status.textContent = errorMessage(error)
  } finally {
    input.value = ''
  }
})
required('#cancel-restore').addEventListener('click', () => {
  clearRestorePreview()
  required<HTMLElement>('#settings-status').textContent = '已取消恢复，本地资料没有改变。'
})
required<HTMLButtonElement>('#restore-export-current').addEventListener('click', () => {
  exportLocalBackup(required<HTMLElement>('#restore-export-status'))
})
required('#confirm-restore').addEventListener('click', () => {
  const status = required<HTMLElement>('#settings-status')
  if (!selectedBackup || !restoreConfirmCheck.checked) return
  if (restorePreviewSnapshot !== settingsSnapshot()) {
    refreshRestorePreview('预览后本机资料发生变化，摘要已更新。请再次核对并勾选确认。')
    return
  }
  const confirmedBackup = selectedBackup
  const previousLocalData = localData
  const previousShoppingState = shoppingState
  try {
    saveLocalData(confirmedBackup.data)
    saveShoppingState(shoppingOwner, confirmedBackup.shopping)
    localData = confirmedBackup.data
    shoppingState = confirmedBackup.shopping
    applyTheme()
    renderGoals()
    renderHealthToday()
    renderHealthStats()
    lifeUI.afterRestore()
    renderShoppingSelections()
    renderPublicRecipes()
    renderCookSession()
    renderSettingsSummaries()
    shoppingRequestRevision += 1
    healthUndoEntries = null
    toastNode.hidden = true
    clearRestorePreview()
    status.textContent = '已整体恢复备份中的目标、健康记录、自炊餐次、收藏、计划、习惯、状态短记、提醒、续做、采购工作状态和主题。'
  } catch (error) {
    localData = previousLocalData
    shoppingState = previousShoppingState
    try {
      saveLocalData(previousLocalData)
      saveShoppingState(shoppingOwner, previousShoppingState)
    } catch {
      // Keep the original failure visible; the in-memory state remains unchanged.
    }
    restoreConfirmCheck.checked = false
    restoreConfirmButton.disabled = true
    status.textContent = errorMessage(error)
    required<HTMLElement>('#restore-export-status').textContent = errorMessage(error)
  }
})

const recipeEditor = required<HTMLElement>('#recipe-editor')
const recipeForm = required<HTMLFormElement>('#recipe-form')
const ingredientRows = required<HTMLElement>('#ingredient-rows')
const stepRows = required<HTMLElement>('#step-rows')
const publicRecipesNode = required<HTMLElement>('#public-recipes')
const publicRecipesEmpty = required<HTMLElement>('#public-recipes-empty')
const publicRecipeDetail = required<HTMLElement>('#public-recipe-detail')
const cookPanel = required<HTMLElement>('#cook-panel')
const privateRecipesNode = required<HTMLElement>('#private-recipes')
const privateEmpty = required<HTMLElement>('#private-recipes-empty')

function clearPhotoUrls(): void {
  for (const url of photoUrls.values()) URL.revokeObjectURL(url)
  photoUrls.clear()
}

function miniField(labelText: string, input: HTMLInputElement | HTMLTextAreaElement): HTMLLabelElement {
  const label = node('label', 'mini-field')
  label.append(node('span', '', labelText), input)
  return label
}

function addIngredientRow(ingredient: RecipeIngredient = {
  name: '', quantity: null, unit: null, pending: false,
}): void {
  if (ingredientRows.children.length >= 60) {
    required<HTMLElement>('#recipes-status').textContent = '食材最多 60 项。'
    return
  }
  const row = node('div', 'ingredient-row')
  const name = node('input')
  name.className = 'ingredient-name'
  name.required = true
  name.maxLength = 60
  name.value = ingredient.name

  const quantity = node('input')
  quantity.className = 'ingredient-quantity'
  quantity.type = 'number'
  quantity.min = '0.000001'
  quantity.step = 'any'
  quantity.inputMode = 'decimal'
  quantity.value = ingredient.quantity === null ? '' : String(ingredient.quantity)

  const unit = node('input')
  unit.className = 'ingredient-unit'
  unit.maxLength = 12
  unit.value = ingredient.unit ?? ''

  const raw = node('input')
  raw.className = 'ingredient-raw'
  raw.maxLength = 200
  raw.value = ingredient.raw ?? ''

  const reason = node('input')
  reason.className = 'ingredient-reason'
  reason.maxLength = 120
  reason.value = ingredient.reason ?? ''

  const pending = node('input')
  pending.className = 'ingredient-pending'
  pending.type = 'checkbox'
  pending.checked = Boolean(ingredient.pending)
  const pendingLabel = node('label', 'pending-label')
  pendingLabel.append(pending, document.createTextNode('用量待确认'))
  const syncPending = (): void => {
    quantity.disabled = pending.checked
    if (pending.checked) quantity.value = ''
  }
  pending.addEventListener('change', syncPending)
  syncPending()

  const remove = node('button', 'row-remove', '删除')
  remove.type = 'button'
  remove.setAttribute('aria-label', '删除这项食材')
  remove.addEventListener('click', () => {
    if (ingredientRows.children.length > 1) row.remove()
    else {
      name.value = ''
      quantity.value = ''
      unit.value = ''
      raw.value = ''
      reason.value = ''
      pending.checked = false
      syncPending()
      name.focus()
    }
  })

  const extra = node('div', 'ingredient-extra')
  extra.append(miniField('原文（可选）', raw), miniField('待确认原因（可选）', reason))
  row.append(
    miniField('食材名称', name),
    miniField('数量', quantity),
    miniField('单位', unit),
    pendingLabel,
    remove,
    extra,
  )
  ingredientRows.append(row)
}

function addStepRow(step: RecipeStep = { text: '', section: null }): void {
  if (stepRows.children.length >= 60) {
    required<HTMLElement>('#recipes-status').textContent = '步骤最多 60 项。'
    return
  }
  const row = node('div', 'step-row')
  const text = node('textarea')
  text.className = 'step-text'
  text.required = true
  text.maxLength = 400
  text.value = step.text
  const section = node('input')
  section.className = 'step-section'
  section.maxLength = 60
  section.value = step.section ?? ''
  const remove = node('button', 'row-remove', '删除')
  remove.type = 'button'
  remove.setAttribute('aria-label', '删除这个步骤')
  remove.addEventListener('click', () => row.remove())
  row.append(miniField('步骤内容', text), miniField('小节（可选）', section), remove)
  stepRows.append(row)
}

function openEditor(recipe?: RecipeWriteInput, notes: string[] = []): void {
  const empty: RecipeWriteInput = {
    name: '', category: null, difficulty: null, mealSlots: [], servings: 1, timeMinutes: null,
    ingredients: [{ name: '', quantity: null, unit: null, pending: false }],
    steps: [{ text: '', section: null }], source: null,
  }
  const value = recipe ?? empty
  required<HTMLInputElement>('#recipe-name').value = value.name
  required<HTMLInputElement>('#recipe-category').value = value.category ?? ''
  required<HTMLSelectElement>('#recipe-difficulty').value = value.difficulty ?? ''
  required<HTMLInputElement>('#recipe-servings').value = value.servings === null ? '' : String(value.servings)
  required<HTMLInputElement>('#recipe-time').value = value.timeMinutes === null ? '' : String(value.timeMinutes)
  document.querySelectorAll<HTMLInputElement>('input[name="meal-slot"]').forEach((input) => {
    input.checked = value.mealSlots.includes(input.value as MealSlot)
  })
  ingredientRows.replaceChildren()
  for (const ingredient of value.ingredients.length ? value.ingredients : empty.ingredients) addIngredientRow(ingredient)
  stepRows.replaceChildren()
  for (const step of value.steps) addStepRow(step)
  editingSource = value.source ? { ...value.source } : null
  const sourceNode = required<HTMLElement>('#editor-source')
  sourceNode.hidden = !editingSource
  sourceNode.textContent = editingSource?.url ? `来源：${editingSource.url}` : ''
  const notesNode = required<HTMLElement>('#editor-notes')
  notesNode.hidden = notes.length === 0
  notesNode.textContent = notes.join('\n')
  required<HTMLElement>('#editor-title').textContent = editingRecipeId ? '编辑个人菜谱' : '保存前核对'
  required<HTMLButtonElement>('#recipe-save').textContent = editingRecipeId ? '保存修改' : '确认保存'
  recipeEditor.hidden = false
  recipeEditor.scrollIntoView({ block: 'start', behavior: 'smooth' })
  required<HTMLInputElement>('#recipe-name').focus({ preventScroll: true })
}

function closeEditor(): void {
  recipeEditor.hidden = true
  editingRecipeId = null
  editingSource = null
  recipeForm.reset()
  ingredientRows.replaceChildren()
  stepRows.replaceChildren()
}

function nullableInteger(input: HTMLInputElement): number | null {
  return input.value.trim() ? input.valueAsNumber : null
}

function readEditorRecipe(): RecipeWriteInput {
  const ingredients: RecipeIngredient[] = Array.from(ingredientRows.querySelectorAll<HTMLElement>('.ingredient-row')).map((row) => {
    const pending = required<HTMLInputElement>('.ingredient-pending', row).checked
    const quantityInput = required<HTMLInputElement>('.ingredient-quantity', row)
    const raw = required<HTMLInputElement>('.ingredient-raw', row).value.trim()
    const reason = required<HTMLInputElement>('.ingredient-reason', row).value.trim()
    return {
      name: required<HTMLInputElement>('.ingredient-name', row).value.trim(),
      quantity: pending || !quantityInput.value.trim() ? null : quantityInput.valueAsNumber,
      unit: required<HTMLInputElement>('.ingredient-unit', row).value.trim() || null,
      pending,
      ...(raw ? { raw } : {}),
      ...(reason ? { reason } : {}),
    }
  })
  const steps: RecipeStep[] = Array.from(stepRows.querySelectorAll<HTMLElement>('.step-row')).map((row) => ({
    text: required<HTMLTextAreaElement>('.step-text', row).value.trim(),
    section: required<HTMLInputElement>('.step-section', row).value.trim() || null,
  }))
  const difficultyValue = required<HTMLSelectElement>('#recipe-difficulty').value
  const mealSlots = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="meal-slot"]:checked'))
    .map((input) => input.value as MealSlot)
  return {
    name: required<HTMLInputElement>('#recipe-name').value.trim(),
    category: required<HTMLInputElement>('#recipe-category').value.trim() || null,
    difficulty: difficultyValue ? difficultyValue as Difficulty : null,
    mealSlots,
    servings: nullableInteger(required<HTMLInputElement>('#recipe-servings')),
    timeMinutes: nullableInteger(required<HTMLInputElement>('#recipe-time')),
    ingredients,
    steps,
    source: editingSource,
  }
}

required('#add-ingredient').addEventListener('click', () => addIngredientRow())
required('#add-step').addEventListener('click', () => addStepRow())
required('#editor-close').addEventListener('click', closeEditor)
required('#recipe-cancel').addEventListener('click', closeEditor)
required('#new-recipe').addEventListener('click', () => {
  setRecipeTab('private')
  editingRecipeId = null
  openEditor()
})

required<HTMLFormElement>('#import-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.currentTarget
  if (!(form instanceof HTMLFormElement) || !form.reportValidity()) return
  const button = required<HTMLButtonElement>('#import-submit')
  const status = required<HTMLElement>('#recipes-status')
  const requestEpoch = activityEpoch
  button.disabled = true
  status.textContent = '正在读取可编辑草稿…'
  try {
    const draft: ImportedRecipeDraft = await importRecipeDraft(required<HTMLInputElement>('#import-url').value)
    if (requestEpoch !== activityEpoch) return
    editingRecipeId = null
    const notes = [
      ...draft.notes,
      ...(draft.pendingFields.length ? [`待确认字段：${draft.pendingFields.join('、')}`] : []),
      ...(draft.servingsText ? [`来源份量原文：${draft.servingsText}`] : []),
    ]
    openEditor(draft, notes)
    status.textContent = '草稿已读取。请逐项核对，确认保存后才会写入账号。'
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    button.disabled = false
  }
})

recipeForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!recipeForm.reportValidity()) return
  const status = required<HTMLElement>('#recipes-status')
  if (!currentSession()) {
    status.textContent = '请先登录，再把确认过的菜谱保存到账号。'
    go('auth')
    return
  }
  if (ingredientRows.children.length === 0) {
    status.textContent = '请至少填写一项食材。'
    return
  }
  const button = required<HTMLButtonElement>('#recipe-save')
  const requestEpoch = activityEpoch
  button.disabled = true
  status.textContent = editingRecipeId ? '正在保存修改…' : '正在保存个人菜谱…'
  try {
    const payload = readEditorRecipe()
    if (editingRecipeId) await updateMyRecipe(editingRecipeId, payload)
    else await saveConfirmedRecipe(payload)
    if (requestEpoch !== activityEpoch) return
    status.textContent = editingRecipeId ? '菜谱修改已保存。' : '个人菜谱已保存。'
    closeEditor()
    await loadPrivateRecipes()
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    button.disabled = false
  }
})

async function ensureCatalog(): Promise<void> {
  if (catalogRecipes.length) return
  if (catalogPromise) return catalogPromise
  catalogPromise = (async () => {
    const catalog = await readCatalog('local')
    catalogRecipes = catalog.recipes as PublicRecipe[]
    renderPantryChoices()
    renderPublicRecipes()
  })()
  try {
    await catalogPromise
  } finally {
    catalogPromise = null
  }
}

function publicRecipeFilters(): Parameters<typeof filterPublicRecipes>[1] {
  const maxValue = required<HTMLSelectElement>('#public-recipe-max-minutes').value
  return {
    query: required<HTMLInputElement>('#public-recipe-search').value,
    difficulty: required<HTMLSelectElement>('#public-recipe-difficulty').value as Parameters<typeof filterPublicRecipes>[1]['difficulty'],
    mealSlot: required<HTMLSelectElement>('#public-recipe-meal-slot').value as Parameters<typeof filterPublicRecipes>[1]['mealSlot'],
    maxMinutes: maxValue ? Number(maxValue) : null,
  }
}

function favoriteRecipe(recipeId: string): void {
  const ids = new Set(localData.favoriteRecipeIds)
  if (ids.has(recipeId)) ids.delete(recipeId)
  else ids.add(recipeId)
  const previous = localData
  localData = { ...localData, favoriteRecipeIds: [...ids] }
  try {
    saveLocalData(localData)
    renderPublicRecipes()
    if (selectedPublicRecipeId === recipeId) renderPublicRecipeDetail(recipeId)
  } catch (error) {
    localData = previous
    required<HTMLElement>('#recipes-status').textContent = errorMessage(error)
  }
}

function publicRecipeMeta(recipe: PublicRecipe): string {
  const difficulty = recipe.difficulty === 'easy' ? '简单' : recipe.difficulty === 'medium' ? '适中' : '较难'
  return `${difficulty} · ${recipe.timeMinutes} 分钟 · ${recipe.servings} 人份`
}

function renderPublicRecipes(): void {
  if (!publicRecipesNode) return
  const matches = discoverPublicRecipes(catalogRecipes, { ...publicRecipeFilters(), ingredients: [...pantryIngredients] })
  const filtered = matches.map((match) => match.recipe)
  required<HTMLElement>('#public-recipe-count').textContent = `${filtered.length} 道`
  publicRecipesEmpty.hidden = filtered.length > 0
  publicRecipesNode.replaceChildren(...filtered.map((recipe) => {
    const match = matches.find((item) => item.recipe.id === recipe.id)
    const card = node('article', 'recipe-card public-recipe-card')
    const body = node('div', 'recipe-card-body')
    const title = node('h3', '', recipe.name)
    const favorite = node('button', 'favorite-button', localData.favoriteRecipeIds.includes(recipe.id) ? '已收藏' : '收藏')
    favorite.type = 'button'
    favorite.dataset.publicAction = 'favorite'
    favorite.dataset.recipeId = recipe.id
    favorite.setAttribute('aria-pressed', String(localData.favoriteRecipeIds.includes(recipe.id)))
    const heading = node('div', 'recipe-card-heading')
    heading.append(title, favorite)
    const detail = node('button', 'secondary-button', '查看详情')
    detail.type = 'button'
    detail.dataset.publicAction = 'detail'
    detail.dataset.recipeId = recipe.id
    const matchLine = pantryIngredients.size
      ? `${match?.ready ? '食材已齐' : `还缺 ${match?.missing.join('、') || '—'}`} · 已有 ${match?.matched.join('、') || '—'}`
      : recipe.ingredients.map((item) => item.name).join('、')
    body.append(heading, node('p', 'recipe-meta', publicRecipeMeta(recipe)), node('p', 'ingredient-preview', matchLine), detail)
    card.append(node('div', 'recipe-photo public-recipe-mark', recipe.category), body)
    return card
  }))
}

function renderPantryChoices(): void {
  const rootNode = required<HTMLElement>('#pantry-ingredients')
  const names = [...new Set(catalogRecipes.flatMap((recipe) => recipe.ingredients.map((item) => item.name)))].sort()
  rootNode.replaceChildren(...names.map((name) => {
    const label = node('label', 'pantry-choice')
    const check = node('input')
    check.type = 'checkbox'; check.checked = pantryIngredients.has(name); check.value = name
    check.addEventListener('change', () => {
      if (check.checked) pantryIngredients.add(name); else pantryIngredients.delete(name)
      renderPublicRecipes()
    })
    label.append(check, document.createTextNode(name))
    return label
  }))
}

function renderPublicRecipeDetail(recipeId: string): void {
  const recipe = catalogRecipes.find((item) => item.id === recipeId)
  if (!recipe) {
    selectedPublicRecipeId = null
    publicRecipeDetail.hidden = true
    return
  }
  selectedPublicRecipeId = recipe.id
  const title = node('h2', '', recipe.name)
  title.id = 'public-detail-title'
  const close = node('button', 'quiet-button', '收起详情')
  close.type = 'button'
  close.dataset.publicAction = 'close-detail'
  const heading = node('div', 'panel-heading')
  heading.append(title, close)
  const ingredients = node('ul', 'detail-ingredients')
  ingredients.append(...recipe.ingredients.map((ingredient) => node('li', '', `${ingredient.name} · ${ingredient.quantity} ${ingredient.unit}`)))
  const steps = node('ol', 'detail-steps')
  steps.append(...recipe.steps.map((step) => node('li', '', step)))
  const favorite = node('button', 'secondary-button', localData.favoriteRecipeIds.includes(recipe.id) ? '取消收藏' : '收藏菜谱')
  favorite.type = 'button'
  favorite.dataset.publicAction = 'favorite'
  favorite.dataset.recipeId = recipe.id
  const start = node('button', 'primary-button', '开始做菜')
  start.type = 'button'
  start.dataset.publicAction = 'start-cook'
  start.dataset.recipeId = recipe.id
  const actions = node('div', 'recipe-actions')
  const addToMeal = node('button', 'secondary-button', '加入本餐采购')
  addToMeal.type = 'button'; addToMeal.dataset.publicAction = 'add-to-meal'; addToMeal.dataset.recipeId = recipe.id
  actions.append(addToMeal, start, favorite)
  publicRecipeDetail.replaceChildren(heading, node('p', 'recipe-meta', `${recipe.category} · ${publicRecipeMeta(recipe)}`), actions,
    node('h3', '', '所需食材'), ingredients, node('h3', '', '烹饪步骤'), steps)
  publicRecipeDetail.hidden = false
  publicRecipeDetail.scrollIntoView({ block: 'start', behavior: 'smooth' })
}

function persistCooking(step: number, phase: 'cooking' | 'complete' | 'recorded' = 'cooking'): boolean {
  const session = localData.life.cooking
  if (!session) return false
  const previous = localData
  localData = { ...localData, life: { ...localData.life, cooking: { ...session, step, phase } } }
  try { saveLocalData(localData); return true }
  catch (error) { localData = previous; required<HTMLElement>('#cook-status').textContent = errorMessage(error); return false }
}

function selectedCookingRecipes(ids: string[] = localData.life.cooking?.recipeIds ?? []): PublicRecipe[] {
  return ids.map((id) => catalogRecipes.find((recipe) => recipe.id === id)).filter((recipe): recipe is PublicRecipe => Boolean(recipe))
}

function startCooking(recipeIds: string[]): void {
  const ids = [...new Set(recipeIds)]
  if (!ids.length || ids.some((id) => !catalogRecipes.some((recipe) => recipe.id === id))) return
  if (localData.life.cooking && !window.confirm('已有未完成餐食。开始新餐会替换当前续做进度，是否继续？')) return
  const previous = localData
  localData = { ...localData, life: { ...localData.life, cooking: {
    id: uid(), day: todayKey(), recipeIds: ids, step: 0, phase: 'cooking', mealSlot: '',
  } } }
  try { saveLocalData(localData); cookingPaused = false; renderCookSession(); cookPanel.scrollIntoView({ block: 'start', behavior: 'smooth' }) }
  catch (error) { localData = previous; required<HTMLElement>('#recipes-status').textContent = errorMessage(error) }
}

function renderCookSession(): void {
  const session = localData.life.cooking
  const recipes = selectedCookingRecipes()
  if (!session || !recipes.length || session.phase === 'recorded' || cookingPaused) { cookPanel.hidden = true; return }
  const count = cookingStepCount(localData.life, recipes)
  if (!count) { cookPanel.hidden = true; return }
  const position = cookingStepAt(localData.life, recipes, session.step)
  const isComplete = session.phase === 'complete' || session.step >= count
  cookPanel.hidden = false
  const complete = required<HTMLElement>('#cook-complete')
  const step = required<HTMLElement>('#cook-step')
  const previous = required<HTMLButtonElement>('#cook-previous')
  const next = required<HTMLButtonElement>('#cook-next')
  const progress = required<HTMLElement>('#cook-progress')
  progress.textContent = `${session.recipeIds.map((id) => catalogRecipes.find((recipe) => recipe.id === id)?.name ?? id).join('、')} · ${isComplete ? '步骤已完成' : `整餐第 ${session.step + 1} / ${count} 步${position ? ` · ${position.recipe.name}第 ${position.localStep + 1} 步` : ''}`}`
  step.hidden = isComplete
  complete.hidden = !isComplete
  previous.disabled = session.step <= 0
  next.hidden = isComplete
  next.textContent = session.step === count - 1 ? '完成这餐' : '完成这步，继续'
  step.replaceChildren(node('p', 'cook-step-number', position ? `${position.recipe.name} · 第 ${position.localStep + 1} / ${position.recipe.steps.length} 步` : ''), node('p', '', position?.text ?? ''))
}

function renderResumeCooking(): void {
  const session = localData.life.cooking
  const resume = required<HTMLButtonElement>('#resume-cooking')
  resume.hidden = !session || session.phase === 'recorded'
  if (session && session.phase !== 'recorded') resume.textContent = `${session.phase === 'complete' ? '完成并记餐' : '继续这餐'} · ${session.recipeIds.map((id) => catalogRecipes.find((recipe) => recipe.id === id)?.name ?? id).join('、')}`
}

function exitCooking(): void {
  cookingPaused = true
  cookPanel.hidden = true
  renderResumeCooking()
}

function setRecipeTab(tab: 'public' | 'private'): void {
  recipeTab = tab
  required<HTMLElement>('#public-recipes-panel').hidden = tab !== 'public'
  required<HTMLElement>('#private-recipes-panel').hidden = tab !== 'private'
  required<HTMLButtonElement>('#public-recipes-tab').setAttribute('aria-selected', String(tab === 'public'))
  required<HTMLButtonElement>('#private-recipes-tab').setAttribute('aria-selected', String(tab === 'private'))
  if (tab === 'public') renderPublicRecipes()
}

required('#public-recipes-tab').addEventListener('click', () => setRecipeTab('public'))
required('#private-recipes-tab').addEventListener('click', () => { setRecipeTab('private'); void loadPrivateRecipes() })
required('#pantry-clear').addEventListener('click', () => { pantryIngredients.clear(); renderPantryChoices(); renderPublicRecipes() })
for (const selector of ['#public-recipe-search', '#public-recipe-difficulty', '#public-recipe-meal-slot', '#public-recipe-max-minutes']) {
  required(selector).addEventListener('input', renderPublicRecipes)
  required(selector).addEventListener('change', renderPublicRecipes)
}
publicRecipesNode.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest<HTMLButtonElement>('[data-public-action]')
  if (!button) return
  const recipeId = button.dataset.recipeId
  if (button.dataset.publicAction === 'favorite' && recipeId) favoriteRecipe(recipeId)
  if (button.dataset.publicAction === 'detail' && recipeId) renderPublicRecipeDetail(recipeId)
})
publicRecipeDetail.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest<HTMLButtonElement>('[data-public-action]')
  if (!button) return
  const recipeId = button.dataset.recipeId ?? selectedPublicRecipeId
  if (button.dataset.publicAction === 'favorite' && recipeId) favoriteRecipe(recipeId)
  if (button.dataset.publicAction === 'start-cook' && recipeId) startCooking([recipeId])
  if (button.dataset.publicAction === 'add-to-meal' && recipeId) {
    const selected = shoppingState.publicSelections.some((selection) => selection.recipeId === recipeId)
    const next: ShoppingState = { ...shoppingState,
      publicSelections: selected ? shoppingState.publicSelections : [...shoppingState.publicSelections, { recipeId, servings: 1 }], dirty: true }
    try { saveShoppingState(shoppingOwner, next); shoppingState = next; shoppingRequestRevision++; go('shopping') }
    catch (error) { toast(errorMessage(error)) }
  }
  if (button.dataset.publicAction === 'close-detail') {
    selectedPublicRecipeId = null
    publicRecipeDetail.hidden = true
  }
})
required('#cook-exit').addEventListener('click', exitCooking)
required('#cook-previous').addEventListener('click', () => {
  const step = localData.life.cooking?.step ?? 0
  if (step > 0 && persistCooking(step - 1)) renderCookSession()
})
required('#cook-next').addEventListener('click', () => {
  const current = localData.life.cooking
  if (!current) return
  const total = cookingStepCount(localData.life, selectedCookingRecipes())
  const nextStep = Math.min(total, current.step + 1)
  if (persistCooking(nextStep, nextStep >= total ? 'complete' : 'cooking')) renderCookSession()
})
document.querySelectorAll<HTMLButtonElement>('[data-cook-meal]').forEach((button) => {
  button.addEventListener('click', () => {
    const session = localData.life.cooking
    const recipes = selectedCookingRecipes()
    const mealSlot = button.dataset.cookMeal as CookedMealSlot | undefined
    if (!session || !recipes.length || !mealSlot || session.phase !== 'complete') return
    const previous = localData
    try {
      localData = {
        ...localData,
        cookedMeals: saveCookedMeal(localData.cookedMeals, {
          day: session.day, mealSlot, recipeId: recipes[0].id, recipeName: recipes.map((recipe) => recipe.name).join('、'),
          sessionId: session.id, recipeIds: session.recipeIds,
        }),
        life: { ...localData.life, cooking: null },
      }
      saveLocalData(localData)
      cookingPaused = true
      cookPanel.hidden = true
      renderHealthToday()
      renderHealthStats()
      toast(`已记下 · ${mealSlotLabel(mealSlot)}`)
      go('today')
    } catch (error) {
      localData = previous
      required<HTMLElement>('#cook-status').textContent = errorMessage(error)
    }
  })
})

required<HTMLButtonElement>('#resume-cooking').addEventListener('click', () => {
  cookingPaused = false
  setRecipeTab('public')
  go('recipes')
  renderCookSession()
  cookPanel.scrollIntoView({ behavior: 'smooth', block: 'start' })
})

async function loadPrivateRecipes(
  statusTarget: HTMLElement = required<HTMLElement>('#recipes-status'),
): Promise<boolean> {
  const epoch = ++privateLoadEpoch
  if (!currentSession()) {
    privateRecipes = []
    renderPrivateRecipes()
    renderShoppingSelections()
    return true
  }
  try {
    const recipes = await listMyRecipes()
    if (epoch !== privateLoadEpoch) return false
    privateRecipes = recipes
    renderPrivateRecipes()
    renderShoppingSelections()
    return true
  } catch (error) {
    if (epoch !== privateLoadEpoch) return false
    renderShoppingSelections()
    statusTarget.textContent = errorMessage(error)
    return false
  }
}

async function loadRecipeData(): Promise<void> {
  try {
    await ensureCatalog()
    setRecipeTab(recipeTab)
    renderCookSession()
    if (recipeTab === 'private') await loadPrivateRecipes()
  } catch (error) {
    required<HTMLElement>('#recipes-status').textContent = errorMessage(error)
  }
}

function recipeMeta(recipe: PrivateRecipe): string {
  const details = [
    recipe.category,
    recipe.servings ? `${recipe.servings} 份` : null,
    recipe.timeMinutes ? `${recipe.timeMinutes} 分钟` : null,
  ].filter((item): item is string => Boolean(item))
  return details.join(' · ') || '未填写分类、份数或用时'
}

async function attachRecipePhoto(recipe: PrivateRecipe, image: HTMLImageElement, placeholder: HTMLElement, epoch: number): Promise<void> {
  if (!recipe.photo) return
  try {
    const blob = await getMyRecipePhoto(recipe.id)
    if (epoch !== privateLoadEpoch || !privateRecipes.some((item) => item.id === recipe.id)) return
    const url = URL.createObjectURL(blob)
    const oldUrl = photoUrls.get(recipe.id)
    if (oldUrl) URL.revokeObjectURL(oldUrl)
    photoUrls.set(recipe.id, url)
    image.src = url
    image.hidden = false
    placeholder.hidden = true
  } catch (error) {
    placeholder.textContent = errorMessage(error)
  }
}

function recipeAction(label: string, action: string, recipeId: string, danger = false): HTMLButtonElement {
  const button = node('button', danger ? 'danger-action' : '', label)
  button.type = 'button'
  button.dataset.action = action
  button.dataset.recipeId = recipeId
  return button
}

function renderPrivateRecipes(): void {
  clearPhotoUrls()
  privateRecipesNode.replaceChildren()
  const signedIn = Boolean(currentSession())
  required<HTMLElement>('#private-recipe-count').textContent = `${privateRecipes.length} 道`
  privateEmpty.hidden = privateRecipes.length > 0
  required<HTMLElement>('h3', privateEmpty).textContent = signedIn ? '还没有个人菜谱' : '登录后查看个人菜谱'
  required<HTMLElement>('p', privateEmpty).textContent = signedIn
    ? '从公开页面导入，或直接新建一份自己的菜谱。'
    : '公共菜谱和采购功能仍可使用；登录只用于个人菜谱与照片。'
  const epoch = privateLoadEpoch
  for (const recipe of privateRecipes) {
    const card = node('article', 'recipe-card')
    const photo = node('div', 'recipe-photo')
    const placeholder = node('span', '', recipe.photo ? '正在读取照片…' : '还没有照片')
    const image = node('img')
    image.alt = `${recipe.name}的照片`
    image.hidden = true
    photo.append(placeholder, image)
    const body = node('div', 'recipe-card-body')
    body.append(
      node('h3', '', recipe.name),
      node('p', 'recipe-meta', recipeMeta(recipe)),
      node('p', 'ingredient-preview', recipe.ingredients.slice(0, 4).map((item) => item.name).join('、')),
    )
    const actions = node('div', 'recipe-actions')
    actions.append(
      recipeAction('编辑', 'edit', recipe.id),
      recipeAction('分享文本', 'share', recipe.id),
    )
    const uploadLabel = node('label', 'photo-label', recipe.photo ? '替换照片' : '上传照片')
    const upload = node('input', 'visually-hidden')
    upload.type = 'file'
    upload.accept = 'image/jpeg,image/png,image/webp'
    upload.dataset.recipeId = recipe.id
    upload.classList.add('photo-input')
    uploadLabel.append(upload)
    actions.append(uploadLabel)
    if (recipe.photo) actions.append(recipeAction('删除照片', 'delete-photo', recipe.id, true))
    actions.append(recipeAction('删除菜谱', 'delete', recipe.id, true))
    body.append(actions)
    card.append(photo, body)
    privateRecipesNode.append(card)
    if (recipe.photo) void attachRecipePhoto(recipe, image, placeholder, epoch)
  }
}

privateRecipesNode.addEventListener('click', async (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest<HTMLButtonElement>('button[data-action]')
  const recipe = privateRecipes.find((item) => item.id === button?.dataset.recipeId)
  if (!button || !recipe) return
  const status = required<HTMLElement>('#recipes-status')
  button.disabled = true
  try {
    if (button.dataset.action === 'edit') {
      editingRecipeId = recipe.id
      openEditor(recipe)
    } else if (button.dataset.action === 'share') {
      const result = await shareRecipeText(recipe)
      if (result === 'copied') toast('菜谱文本已复制')
      if (result === 'shared') toast('已打开系统分享')
    } else if (button.dataset.action === 'delete-photo') {
      await deleteMyRecipePhoto(recipe.id)
      status.textContent = '照片已删除。'
      await loadPrivateRecipes()
    } else if (button.dataset.action === 'delete') {
      if (!window.confirm(`确认删除“${recipe.name}”及其照片吗？此操作无法撤销。`)) return
      await deleteMyRecipe(recipe.id)
      status.textContent = '个人菜谱已删除。'
      await loadPrivateRecipes()
    }
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    button.disabled = false
  }
})

privateRecipesNode.addEventListener('change', async (event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.classList.contains('photo-input') || !input.files?.[0]) return
  const recipeId = input.dataset.recipeId
  if (!recipeId) return
  const status = required<HTMLElement>('#recipes-status')
  input.disabled = true
  status.textContent = '正在处理并上传照片…'
  try {
    await uploadMyRecipePhoto(recipeId, input.files[0])
    status.textContent = '照片已上传；重新上传会替换旧照片。'
    await loadPrivateRecipes()
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    input.disabled = false
    input.value = ''
  }
})

const shoppingForm = required<HTMLFormElement>('#shopping-form')
const shoppingSelections = required<HTMLElement>('#shopping-selections')
const shoppingStatus = required<HTMLElement>('#shopping-status')
const shoppingItems = required<HTMLUListElement>('#shopping-items')
const shoppingEmpty = required<HTMLElement>('#shopping-empty')
const shoppingSubmit = required<HTMLButtonElement>('#shopping-submit')

function persistShoppingState(): void {
  saveShoppingState(shoppingOwner, shoppingState)
}

function refreshShoppingOwner(): void {
  const owner = currentShoppingOwner()
  if (owner === shoppingOwner) return
  shoppingOwner = owner
  shoppingState = loadShoppingState(owner)
}

function renderShoppingResult(): void {
  const pendingItems = shoppingState.items.filter((item) => !shoppingState.boughtKeys.includes(shoppingItemKey(item)))
  const boughtItems = shoppingState.items.filter((item) => shoppingState.boughtKeys.includes(shoppingItemKey(item)))
  const count = shoppingState.items.length
  const progress = required<HTMLOutputElement>('#shopping-progress')
  const pendingTitle = required<HTMLElement>('#shopping-pending-title')
  const boughtTitle = required<HTMLElement>('#shopping-bought-title')
  const buyAll = required<HTMLButtonElement>('#shopping-buy-all')
  const boughtList = required<HTMLUListElement>('#shopping-bought-items')
  const startCooking = required<HTMLButtonElement>('#shopping-start-cooking')
  const hasPrivate = shoppingState.privateSelections.length > 0
  const canCook = !shoppingState.dirty && shoppingState.publicSelections.length > 0 && !hasPrivate &&
    count > 0 && boughtItems.length === count
  startCooking.disabled = !canCook
  required<HTMLElement>('#shopping-cooking-note').textContent = hasPrivate
    ? '当前清单含个人菜谱；可在公共菜谱详情逐道烹饪。'
    : shoppingState.dirty ? '选菜或份数有变化，请重新生成清单。'
      : count > 0 && boughtItems.length < count ? `还差 ${count - boughtItems.length} 样，买齐后可开始做菜。`
        : '买齐后按公共菜谱顺序逐步烹饪，进度会保存在本机。'

  shoppingItems.replaceChildren(...pendingItems.map((item) => shoppingRow(item, false)))
  boughtList.replaceChildren(...boughtItems.map((item) => shoppingRow(item, true)))
  required<HTMLElement>('#shopping-item-count').textContent = `${count} 项`
  progress.textContent = count
    ? `已买 ${boughtItems.length}/${count}${pendingItems.length ? ` · 还差 ${pendingItems.length} 样` : ' · 已备齐'}`
    : '还没有清单'
  pendingTitle.textContent = `待买 ${pendingItems.length}`
  pendingTitle.hidden = count === 0 || pendingItems.length === 0
  boughtTitle.textContent = `已买 ${boughtItems.length}`
  boughtTitle.hidden = boughtItems.length === 0
  buyAll.hidden = pendingItems.length === 0
  shoppingEmpty.hidden = count > 0
  shoppingEmpty.textContent = count ? '' : '所选菜谱没有可采购的食材。'
}

function shoppingRow(item: { name: string; quantity: number; unit: string }, isBought: boolean): HTMLLIElement {
  const key = shoppingItemKey(item)
  const row = node('li', isBought ? 'shopping-item is-bought' : 'shopping-item')
  const checkbox = node('input')
  checkbox.type = 'checkbox'
  checkbox.checked = isBought
  checkbox.dataset.itemKey = key
  checkbox.setAttribute('aria-label', `${item.name}，${item.quantity} ${item.unit}，${isBought ? '已买' : '待买'}`)
  checkbox.addEventListener('change', () => {
    const previousState = shoppingState
    const restoreFocus = document.activeElement === checkbox
    shoppingState = {
      ...shoppingState,
      boughtKeys: checkbox.checked
        ? [...shoppingState.boughtKeys, key]
        : shoppingState.boughtKeys.filter((current) => current !== key),
    }
    try {
      persistShoppingState()
      renderShoppingResult()
      if (restoreFocus) {
        Array.from(document.querySelectorAll<HTMLInputElement>('.shopping-item input[type="checkbox"]'))
          .find((candidate) => candidate.dataset.itemKey === key)?.focus()
      }
    } catch (error) {
      shoppingState = previousState
      shoppingStatus.textContent = errorMessage(error)
      renderShoppingResult()
    }
  })
  row.append(
    checkbox,
    node('span', 'shopping-item-name', item.name),
    node('span', 'shopping-item-quantity', `${item.quantity} ${item.unit}`),
  )
  return row
}

function updateShoppingChoiceCount(): void {
  const count = shoppingSelections.querySelectorAll<HTMLInputElement>('.selection-check:checked').length
  required<HTMLElement>('#shopping-choice-count').textContent = `${count} 道已选`
}

function selectionRow(
  kind: 'public' | 'private',
  recipeId: string,
  name: string,
  ingredientNames: string[],
  canPurchase = true,
): HTMLElement {
  const row = node('div', canPurchase ? 'selection-row' : 'selection-row is-unavailable')
  row.dataset.selectionKind = kind
  row.dataset.recipeId = recipeId

  const checkbox = node('input', 'selection-check')
  checkbox.type = 'checkbox'
  checkbox.disabled = !canPurchase
  checkbox.setAttribute('aria-label', `选择${name}`)

  const description = node('span')
  description.append(
    node('strong', '', name),
    node('small', '', canPurchase
      ? ingredientNames.slice(0, 4).join('、') || '暂无食材摘要'
      : '缺少基准份数，暂不可采购'),
  )

  const servings = node('input', 'selection-servings')
  servings.type = 'number'
  servings.min = '1'
  servings.max = String(maxServings)
  servings.step = '1'
  servings.inputMode = 'numeric'
  servings.value = '1'
  servings.disabled = true
  servings.required = true
  servings.setAttribute('aria-label', `${name}的目标份数`)

  row.append(checkbox, description, servings)
  return row
}

function appendSelectionGroup(title: string, rows: HTMLElement[], emptyCopy?: string): void {
  shoppingSelections.append(node('h3', 'selection-group-title', title), ...rows)
  if (!rows.length && emptyCopy) shoppingSelections.append(node('p', 'selection-message', emptyCopy))
}

function renderShoppingSelections(): void {
  refreshShoppingOwner()
  shoppingSelections.replaceChildren()
  const publicRows = catalogRecipes.map((recipe) => selectionRow(
    'public',
    recipe.id,
    recipe.name,
    recipe.ingredients.map((ingredient) => ingredient.name),
  ))
  appendSelectionGroup('公共菜谱', publicRows, '公共菜谱暂不可用。')

  const signedIn = Boolean(currentSession())
  const privateRows = signedIn
    ? privateRecipes.map((recipe) => selectionRow(
      'private',
      recipe.id,
      recipe.name,
      recipe.ingredients.map((ingredient) => ingredient.name),
      recipe.servings !== null,
    ))
    : []
  appendSelectionGroup(
    '个人菜谱',
    privateRows,
    signedIn ? '还没有个人菜谱，可先到菜谱页新建或导入。' : '登录后可把个人菜谱加入同一张采购单。',
  )
  restoreShoppingSelections()
  renderShoppingResult()
  shoppingStatus.textContent = shoppingState.dirty ? '选菜或份数已变化，当前清单尚未更新。' : ''
}

async function loadShoppingData(): Promise<void> {
  shoppingStatus.textContent = '正在准备可选菜谱…'
  try {
    await ensureCatalog()
    renderShoppingSelections()
    await loadPrivateRecipes(shoppingStatus)
  } catch (error) {
    shoppingStatus.textContent = errorMessage(error)
  }
}

function rowSelection(row: HTMLElement): Selection | null {
  const checkbox = required<HTMLInputElement>('.selection-check', row)
  if (!checkbox.checked) return null
  return {
    recipeId: row.dataset.recipeId ?? '',
    servings: required<HTMLInputElement>('.selection-servings', row).valueAsNumber,
  }
}

function restoreShoppingSelections(): void {
  for (const kind of ['public', 'private'] as const) {
    const selections = kind === 'public' ? shoppingState.publicSelections : shoppingState.privateSelections
    const rows = Array.from(shoppingSelections.querySelectorAll<HTMLElement>(`[data-selection-kind="${kind}"]`))
    for (const selection of selections) {
      const row = rows.find((candidate) => candidate.dataset.recipeId === selection.recipeId)
      if (!row) continue
      if (kind === 'private' && privateRecipes.find((recipe) => recipe.id === selection.recipeId)?.servings === null) continue
      const checkbox = required<HTMLInputElement>('.selection-check', row)
      checkbox.checked = true
      const servings = required<HTMLInputElement>('.selection-servings', row)
      servings.disabled = false
      servings.value = String(selection.servings)
    }
  }
  updateShoppingChoiceCount()
}

function selectedRecipes(kind: 'public' | 'private'): Selection[] {
  return Array.from(shoppingSelections.querySelectorAll<HTMLElement>(`[data-selection-kind="${kind}"]`))
    .map(rowSelection)
    .filter((selection): selection is Selection => selection !== null)
}

shoppingSelections.addEventListener('change', (event) => {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  if (target.classList.contains('selection-check')) {
    const row = target.closest<HTMLElement>('.selection-row')
    if (!row) return
    const servings = required<HTMLInputElement>('.selection-servings', row)
    servings.disabled = !target.checked
    if (target.checked) servings.focus()
    updateShoppingChoiceCount()
  }
  if (target.classList.contains('selection-check') || target.classList.contains('selection-servings')) {
    shoppingRequestRevision += 1
    const nextState: ShoppingState = {
      ...shoppingState,
      publicSelections: selectedRecipes('public'),
      privateSelections: selectedRecipes('private'),
      dirty: true,
    }
    try {
      saveShoppingState(shoppingOwner, nextState)
      shoppingState = nextState
    } catch (error) {
      shoppingStatus.textContent = errorMessage(error)
      return
    }
  }
  renderShoppingResult()
  shoppingStatus.textContent = shoppingState.items.length
    ? '选择已改变，请重新生成采购清单。当前清单暂未更新。'
    : ''
})

shoppingSelections.addEventListener('input', (event) => {
  const target = event.target
  if (!(target instanceof HTMLInputElement) || !target.classList.contains('selection-servings')) return
  shoppingRequestRevision += 1
  const nextState: ShoppingState = {
    ...shoppingState,
    publicSelections: selectedRecipes('public'),
    privateSelections: selectedRecipes('private'),
    dirty: true,
  }
  try {
    saveShoppingState(shoppingOwner, nextState)
    shoppingState = nextState
    renderShoppingResult()
    shoppingStatus.textContent = shoppingState.items.length
      ? '份数已改变，请重新生成采购清单。当前清单暂未更新。'
      : ''
  } catch (error) {
    shoppingStatus.textContent = errorMessage(error)
  }
})

required<HTMLButtonElement>('#shopping-buy-all').addEventListener('click', () => {
  const previousState = shoppingState
  const nextState: ShoppingState = {
    ...shoppingState,
    boughtKeys: shoppingState.items.map(shoppingItemKey),
  }
  try {
    saveShoppingState(shoppingOwner, nextState)
    shoppingState = nextState
    renderShoppingResult()
    shoppingStatus.textContent = '已全部买齐。'
  } catch (error) {
    shoppingState = previousState
    shoppingStatus.textContent = errorMessage(error)
    renderShoppingResult()
  }
})

shoppingForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!shoppingForm.reportValidity()) return
  const publicSelections = selectedRecipes('public')
  const privateSelections = selectedRecipes('private')
  if (!publicSelections.length && !privateSelections.length) {
    shoppingStatus.textContent = '请至少选择一道菜。'
    return
  }

  const requestEpoch = activityEpoch
  const selectionRevision = shoppingRequestRevision
  const startingOwner = shoppingOwner
  shoppingSubmit.disabled = true
  shoppingSubmit.setAttribute('aria-busy', 'true')
  shoppingStatus.textContent = '正在按份数合并食材…'
  try {
    if (privateSelections.length) validatePrivateShoppingSelections(privateSelections, privateRecipes)
    const items = privateSelections.length
      ? await createShoppingList(publicSelections, privateSelections)
      : createLocalShoppingList(catalogRecipes, publicSelections)
    if (requestEpoch !== activityEpoch || selectionRevision !== shoppingRequestRevision || startingOwner !== currentShoppingOwner()) return
    const nextState: ShoppingState = {
      version: 1,
      publicSelections,
      privateSelections,
      items,
      boughtKeys: retainedBoughtKeys(shoppingState, items),
      dirty: false,
    }
    const removedBought = shoppingState.boughtKeys.filter((key) => !nextState.boughtKeys.includes(key)).length
    saveShoppingState(shoppingOwner, nextState)
    shoppingState = nextState
    renderShoppingResult()
    shoppingStatus.textContent = `已合并 ${publicSelections.length + privateSelections.length} 道菜。${removedBought ? `数量增加，${removedBought} 项已恢复待买。` : ''}`
  } catch (error) {
    if (requestEpoch !== activityEpoch || selectionRevision !== shoppingRequestRevision || startingOwner !== currentShoppingOwner()) return
    shoppingStatus.textContent = errorMessage(error)
  } finally {
    shoppingSubmit.disabled = false
    shoppingSubmit.removeAttribute('aria-busy')
  }
})

required<HTMLButtonElement>('#shopping-start-cooking').addEventListener('click', () => {
  if (shoppingState.dirty || shoppingState.privateSelections.length || !shoppingState.publicSelections.length ||
    shoppingState.items.length === 0 || shoppingState.boughtKeys.length !== shoppingState.items.length) return
  startCooking(shoppingState.publicSelections.map((selection) => selection.recipeId))
  if (!cookPanel.hidden) { setRecipeTab('public'); go('recipes') }
})

applyTheme()
const initialRoute = authExpired ? 'auth' : routeFromHash() ?? (initialSession || localData.welcomeSeen ? 'today' : 'welcome')
go(initialRoute, !routeFromHash())
