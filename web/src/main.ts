import './style.css'
import './v41.css'

import {
  ApiConnectionError,
  ApiError,
  changeAccountPassword,
  deleteAccount,
  deleteMyRecipe,
  deleteMyRecipePhoto,
  generateAccountRecoveryCodes,
  importRecipeDraft,
  listMyRecipes,
  loginAccount,
  logoutAccount,
  onSessionExpired,
  registerAccount,
  recoverAccountPassword,
  revokeOtherAccountSessions,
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
import { catalogEmptyState, catalogNoticeState } from './catalog-notice'
import {
  clearMealPhotoUnavailable,
  createLocalBackup,
  defaultLocalData,
  deleteQuickMeal,
  deleteHealthEntry,
  isQuickMeal,
  loadLocalData,
  localBackupSummary,
  parseLocalBackup,
  quickMealDaySnapshot,
  readStoredLocalData,
  resetGoals,
  saveCookedMeal,
  saveHealthEntry,
  saveQuickMealWithState,
  saveLocalData,
  selfCookedMealCount,
  undoQuickMealDeletion,
} from './local-data'
import type { CookedMeal, CookedMealSlot, DailyGoals, HealthEntry, HealthEntryDraft, LocalAppData, LocalBackup } from './local-data'
import {
  browserMealMediaStore,
  commitStoredMealPhoto,
  commitStagedMealMediaRestore,
  createMealMediaBackup,
  mealPhotoPreviewUrl,
  persistMealPhotoSelection,
  readVerifiedMealPhoto,
  removeUnreferencedMealPhotos,
  stageMealMediaRestore,
} from './meal-media'
import type { MealMediaRecord, MealMediaStore, MealPhotoReference } from './meal-media'
import {
  createLocalShoppingList,
  createShoppingList,
  filterPublicRecipes,
  publicRecipeCardContent,
  publicRecipeMeta,
  maxServings,
  privateShoppingBlock,
  readCatalog,
  validatePrivateShoppingSelections,
  readCatalogPhoto,
  shoppingNotesFromSelections,
} from './recipes'
import type { PublicCatalog, PublicRecipe, RecipeSummary, Selection, ShoppingIngredientNote } from './recipes'
import {
  loadShoppingState,
  pendingListText,
  readStoredShoppingState,
  retainedBoughtKeys,
  saveShoppingState,
  shoppingItemKey,
} from './shopping-state'
import type { ShoppingState } from './shopping-state'
import { currentSession, takeSessionNotice } from './session'
import { canConfirmAccountDeletion, formatRecoveryCode, matchesAccountDeletionUsername, passwordsMatch } from './account-lifecycle'
import { shareRecipeText, shareText } from './share'
import { LifeUI } from './life-ui'
import { discoverPublicRecipes } from './recipes'
import { agendaFor, cookingStepCount, cookingStepAt, uid, dayKey as localDayKey } from './life-data'
import { lastCookedByRecipe, pickRecipe, recentRecipes } from './meal-ideas'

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
let quickMealDay = ''
let quickMealEditingId: string | null = null
let quickMealOpenSnapshot = ''
let quickMealDraftDirty = false
let quickMealSubmitting = false
let quickMealUndo: { meal: CookedMeal; snapshot: string; timer: number } | null = null
let quickMealPhoto: (MealPhotoReference & { photoUnavailable?: boolean }) | null = null
let quickMealOriginalPhotoId: string | null = null
let cookMealPhoto: MealPhotoReference | null = null
const mealPhotoPreviewUrls = new Map<string, string>()
const mealPhotoPreviewRevisions = new Map<string, number>()
const mealPhotoSelectionRevisions = new Map<string, number>()
let restorePending = false

function mealPhotoStatus(prefix: string): HTMLElement {
  return required<HTMLElement>(`#${prefix}-photo-status`)
}

function clearMealPhotoPreview(prefix: string): void {
  const url = mealPhotoPreviewUrls.get(prefix)
  if (url) URL.revokeObjectURL(url)
  mealPhotoPreviewUrls.delete(prefix)
  required<HTMLElement>('#' + prefix + '-photo-preview').replaceChildren()
}

function showMealPhotoPreview(prefix: string, record: MealMediaRecord | undefined, status = '', hasReference = Boolean(record)): void {
  clearMealPhotoPreview(prefix)
  const preview = required<HTMLElement>('#' + prefix + '-photo-preview')
  const remove = required<HTMLButtonElement>(`#${prefix}-photo-remove`)
  remove.hidden = !hasReference
  mealPhotoStatus(prefix).textContent = status
  if (!record) return
  try {
    const url = mealPhotoPreviewUrl(record)
    mealPhotoPreviewUrls.set(prefix, url)
    const image = node('img', 'meal-photo-preview') as HTMLImageElement
    image.alt = '餐次照片预览'
    image.src = url
    preview.append(image)
  } catch {
    mealPhotoStatus(prefix).textContent = '无法预览照片；餐次内容仍可保存，请重新选择照片或无照片保存。'
  }
}

async function loadMealPhotoPreview(prefix: string, reference: typeof quickMealPhoto): Promise<void> {
  const revision = (mealPhotoPreviewRevisions.get(prefix) ?? 0) + 1
  mealPhotoPreviewRevisions.set(prefix, revision)
  if (!reference) {
    showMealPhotoPreview(prefix, undefined, '', false)
    return
  }
  if (reference.photoUnavailable) {
    showMealPhotoPreview(prefix, undefined, '附件不可用。可重试读取、重新选择，或重新导出含照片备份。', true)
    return
  }
  showMealPhotoPreview(prefix, undefined, '正在读取本机照片…', true)
  try {
    const record = await readVerifiedMealPhoto(browserMealMediaStore, reference.photoId, reference.photoMime)
    if (mealPhotoPreviewRevisions.get(prefix) !== revision) return
    showMealPhotoPreview(prefix, record, record ? '' : '附件不可用。可重新选择，或重新导出含照片备份。', true)
  } catch {
    if (mealPhotoPreviewRevisions.get(prefix) === revision) showMealPhotoPreview(prefix, undefined, '无法读取本机照片。可重新选择，或重新导出含照片备份。', true)
  }
}

async function cleanupMealPhotos(ids: string[], leaving = false): Promise<void> {
  const pending = quickMealUndo?.meal.photoId
  const candidates = ids.filter(id => id !== pending &&
    (leaving || (id !== quickMealPhoto?.photoId && id !== cookMealPhoto?.photoId)))
  if (!candidates.length) return
  // Another tab may have attached or restored the same photo since this page last loaded.
  const latest = readStoredLocalData()
  if (latest) await removeUnreferencedMealPhotos(browserMealMediaStore, latest.cookedMeals, candidates)
}

// A commit rollback can also release staged photos. Apply the same live-reference check.
const mealCommitStore: MealMediaStore = {
  get: id => browserMealMediaStore.get(id),
  getAll: () => browserMealMediaStore.getAll(),
  putMany: records => browserMealMediaStore.putMany(records),
  deleteMany: cleanupMealPhotos,
}

function queueMealPhotoCleanup(photoIds: Array<string | undefined>, leaving = false): void {
  const ids = photoIds.filter((photoId): photoId is string => Boolean(photoId))
  if (!ids.length) return
  // Finish replacing the undo slot or draft before deciding which references are still live.
  queueMicrotask(() => {
    void cleanupMealPhotos(ids, leaving).catch(() => {})
  })
}

function bindMealPhotoPicker(prefix: string, onSelected: (record: MealMediaRecord) => void): void {
  required<HTMLButtonElement>(`#${prefix}-photo-pick`).addEventListener('click', () => required<HTMLInputElement>(`#${prefix}-photo-file`).click())
  required<HTMLInputElement>(`#${prefix}-photo-file`).addEventListener('change', async (event) => {
    const input = event.currentTarget as HTMLInputElement
    if (prefix === 'quick-meal' && quickMealSubmitting) {
      input.value = ''
      return
    }
    const file = input.files?.[0]
    if (!file) {
      await persistMealPhotoSelection(browserMealMediaStore, file)
      return
    }
    const revision = (mealPhotoSelectionRevisions.get(prefix) ?? 0) + 1
    mealPhotoSelectionRevisions.set(prefix, revision)
    if (prefix === 'quick-meal') quickMealDraftDirty = true
    const form = input.closest('form')
    const submitButtons = Array.from(form?.querySelectorAll<HTMLButtonElement>('button[type="submit"]') ?? [])
    const submitStates = submitButtons.map((button) => button.disabled)
    submitButtons.forEach((button) => { button.disabled = true })
    const pickerButton = required<HTMLButtonElement>('#' + prefix + '-photo-pick')
    const removeButton = required<HTMLButtonElement>('#' + prefix + '-photo-remove')
    pickerButton.disabled = true
    removeButton.disabled = true
    const status = mealPhotoStatus(prefix)
    status.textContent = '正在保存照片到本机…'
    try {
      const record = await persistMealPhotoSelection(browserMealMediaStore, file)
      if (!record) return
      if (mealPhotoSelectionRevisions.get(prefix) !== revision) {
        queueMealPhotoCleanup([record.photoId])
        return
      }
      onSelected(record)
      showMealPhotoPreview(prefix, record, '照片已保存到本机；提交餐次后会一起保存引用。', true)
    } catch (error) {
      status.textContent = errorMessage(error)
    } finally {
      input.value = ''
      submitButtons.forEach((button, index) => { button.disabled = submitStates[index] ?? false })
      pickerButton.disabled = false
      removeButton.disabled = false
    }
  })
}

function createMealPhotoView(meal: CookedMeal): HTMLElement | null {
  if (!meal.photoId || !meal.photoMime) return null
  const view = node('div', 'meal-photo-view')
  const image = node('img', 'meal-log-photo') as HTMLImageElement
  image.alt = `${mealSlotLabel(meal.mealSlot)}餐次照片`
  image.hidden = true
  const message = node('span', 'meal-photo-unavailable')
  const retry = node('button', 'text-button', '重试读取')
  retry.type = 'button'
  retry.dataset.retryMealPhoto = meal.id
  retry.hidden = true
  view.append(image, message, retry)
  const showUnavailable = () => {
    image.hidden = true
    message.textContent = '附件不可用，可重试读取或重新导出含照片备份。'
    retry.hidden = false
  }
  if (meal.photoUnavailable) showUnavailable()
  else void readVerifiedMealPhoto(browserMealMediaStore, meal.photoId, meal.photoMime).then((record) => {
    if (!view.isConnected) return
    if (!record) { showUnavailable(); return }
    const url = mealPhotoPreviewUrl(record)
    image.onload = () => URL.revokeObjectURL(url)
    image.onerror = () => URL.revokeObjectURL(url)
    image.src = url
    image.hidden = false
    message.textContent = ''
    retry.hidden = true
  }).catch(showUnavailable)
  return view
}
function currentShoppingOwner(): string {
  const session = currentSession()
  return session ? `${getApiBaseUrl()}|${session.user.username}` : 'anonymous'
}

let shoppingOwner = currentShoppingOwner()
let shoppingState = loadShoppingState(shoppingOwner)
let authMode: AuthMode = 'login'
let authReturnRoute: Route = 'welcome'
let authFromMyRecipes = false
let serviceReturnRoute: Route | null = null
const initialSession = currentSession()
let authExpired = takeSessionNotice() === 'expired'
let authConnectionUnavailable = false
let authServiceUnavailable = false
let authRateLimited = false
let authRequestBusy = false
let authRecoveryMode = false
let authRecoveryBusy = false
let catalogRecipes: PublicRecipe[] = []
let legacyCatalogRecipes: PublicRecipe[] = []
let catalogLoadError: string | null = null
let catalogInstalled = false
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
let statsAnchorDay = localDayKey()
let statsPeriod: 'week' | 'month' = 'week'
let statsMetric: HealthKind = 'water'
let recipeTab: 'public' | 'private' = 'public'
let selectedPublicRecipeId: string | null = null
let recipeDetailServingId: string | null = null
let recipeDetailServings = 1
let cookingPaused = false
let selectedTodayDay = localDayKey()
let pantryIngredients = new Set<string>()
let recommendedRecipeId: string | null = null
let toastTimer: number | null = null
const photoUrls = new Map<string, string>()
const pendingCatalogPhotos = new Map<string, Promise<string | null>>()
let shoppingIngredientNotes: ShoppingIngredientNote[] = []
const catalogPhotoObserver = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
  const pending: Array<{ image: HTMLImageElement; recipe: PublicRecipe }> = []
  for (const entry of entries) {
    if (!entry.isIntersecting || !(entry.target instanceof HTMLImageElement)) continue
    const image = entry.target
    const recipe = catalogRecipes.concat(legacyCatalogRecipes).find((item) => item.id === image.dataset.recipeId)
    if (recipe) pending.push({ image, recipe })
    catalogPhotoObserver?.unobserve(image)
  }
  window.setTimeout(() => {
    for (const { image, recipe } of pending) void loadCatalogPhoto(recipe).then((url) => {
      if (url) image.src = url
      else {
        const cover = image.parentElement
        if (cover) { cover.classList.add('recipe-photo-empty'); cover.append(node('span', '', recipe.category), node('small', '', '照片暂不可用')) }
      }
    })
  }, 0)
}, { rootMargin: '160px' })

const welcomePhoto = required<HTMLImageElement>('#welcome-photo')
welcomePhoto.src = new URL('./assets/dish-tomato-egg.jpg', import.meta.url).href

// Only map photos to dishes already present in the Web catalog. Catalog data and IDs stay unchanged.
const publicRecipePhotos: Record<string, string> = {
  'tomato-egg': new URL('./assets/dish-tomato-egg.jpg', import.meta.url).href,
  'tomato-noodle': new URL('./assets/tomato-noodle.jpg', import.meta.url).href,
}
const bundledRecipePhotos: Record<string, string> = {
  'tomato-noodle': new URL('./assets/tomato-noodle.jpg', import.meta.url).href,
  'spinach-egg': new URL('./assets/spinach-egg.jpg', import.meta.url).href,
  'microwave-egg-custard': new URL('./assets/microwave-egg-custard.jpg', import.meta.url).href,
  'mapo-duck-egg': new URL('./assets/mapo-duck-egg.jpg', import.meta.url).href,
  'onion-egg': new URL('./assets/onion-egg.jpg', import.meta.url).href,
  'zucchini-egg': new URL('./assets/zucchini-egg.jpg', import.meta.url).href,
  'braised-melon': new URL('./assets/braised-melon.jpg', import.meta.url).href,
  'snow-peas-sausage': new URL('./assets/snow-peas-sausage.jpg', import.meta.url).href,
  'butter-shrimp': new URL('./assets/butter-shrimp.jpg', import.meta.url).href,
  'sweet-tomato': new URL('./assets/sweet-tomato.jpg', import.meta.url).href,
  'pepper-lotus': new URL('./assets/pepper-lotus.jpg', import.meta.url).href,
  'blanched-choy': new URL('./assets/blanched-choy.jpg', import.meta.url).href,
  'ham-onigiri': new URL('./assets/ham-onigiri.jpg', import.meta.url).href,
  'corn-ribs-soup': new URL('./assets/corn-ribs-soup.jpg', import.meta.url).href,
  'shredded-cabbage': new URL('./assets/shredded-cabbage.jpg', import.meta.url).href,
  'tomato-egg': new URL('./assets/dish-tomato-egg.jpg', import.meta.url).href,
}

function recipeCover(recipe: PublicRecipe, className = 'recipe-photo'): HTMLElement {
  const cover = node('div', className)
  const photo = bundledRecipePhotos[recipe.id] ?? publicRecipePhotos[recipe.id]
  if (photo || recipe.photoSha256) {
    const image = node('img')
    if (photo) image.src = photo
    image.alt = recipe.name
    image.loading = 'lazy'
    image.decoding = 'async'
    cover.append(image)
    if (!photo && recipe.photoSha256) {
      image.dataset.recipeId = recipe.id
      if (catalogPhotoObserver) catalogPhotoObserver.observe(image)
      else void loadCatalogPhoto(recipe).then((url) => {
        if (url) image.src = url
        else { cover.classList.add('recipe-photo-empty'); cover.append(node('span', '', recipe.category), node('small', '', '照片暂不可用')) }
      })
    }
  } else {
    cover.classList.add('recipe-photo-empty')
    cover.append(node('span', '', recipe.category), node('small', '', '暂无成品照片'))
  }
  return cover
}

function formatRecipeQuantity(value: number): string {
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(Math.round((value + Number.EPSILON) * 100) / 100)
}

function loadCatalogPhoto(recipe: PublicRecipe): Promise<string | null> {
  const hash = recipe.photoSha256
  if (!hash) return Promise.resolve(null)
  const key = `catalog:${hash}`
  const cached = photoUrls.get(key)
  if (cached) return Promise.resolve(cached)
  const pending = pendingCatalogPhotos.get(key)
  if (pending) return pending
  const request = readCatalogPhoto(hash).then(async (blob) => {
    if (recipe.photoBytes !== undefined && blob.size !== recipe.photoBytes) throw new Error('菜谱图片字节数不符。')
    const url = URL.createObjectURL(blob)
    photoUrls.set(key, url)
    return url
  }).catch(() => null).finally(() => pendingCatalogPhotos.delete(key))
  pendingCatalogPhotos.set(key, request)
  return request
}

type RestoreData = { shoppingOwner: string; localData: LocalAppData; shoppingState: ShoppingState }

function settingsSnapshot(current: RestoreData = { shoppingOwner, localData, shoppingState }): string {
  return JSON.stringify(current)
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

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  for (const dialog of Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]'))) dialog.close()
  if (routeFromHash() === 'recipes' && !recipePhotoPanel.hidden) { event.preventDefault(); closeRecipePhotoPanel() }
})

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
  themeMeta.content = document.documentElement.dataset.ui === 'quiet'
    ? theme === 'dark' ? '#141c25' : '#fcfaf4'
    : theme === 'dark' ? '#0c1016' : '#f1f3f5'
  const summary = document.getElementById('settings-theme-summary')
  if (summary) summary.textContent = `当前${theme === 'dark' ? '深色' : '浅色'} · 点击切换`
  const settingsToggle = document.getElementById('settings-theme-action')
  if (settingsToggle instanceof HTMLButtonElement) settingsToggle.setAttribute('aria-label', `切换为${theme === 'dark' ? '浅色' : '深色'}主题`)
}

const systemTheme = matchMedia('(prefers-color-scheme: dark)')
systemTheme.addEventListener('change', () => {
  if (localData.theme !== 'system') return
  applyTheme()
  renderSettingsSummaries()
})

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
  required<HTMLButtonElement>('#settings-change-password').hidden = !session
  required<HTMLButtonElement>('#settings-revoke-others').hidden = !session
  required<HTMLButtonElement>('#settings-recovery-codes').hidden = !session
  required<HTMLButtonElement>('#settings-delete-account').hidden = !session
  required<HTMLElement>('#delete-account-current-username').textContent = session?.user.username ?? ''
  required<HTMLElement>('#auth-server-value').textContent = getApiBaseUrl()
  required<HTMLInputElement>('#api-base-url').value = getApiBaseUrl()
  required<HTMLElement>('#offline-note').hidden = !authConnectionUnavailable
}

function renderRoute(route: Route): void {
  if (route !== 'auth') {
    authRecoveryMode = false
    authRecoverForm.reset()
    authRecoverConfirm.setCustomValidity('')
    authRecoverStatus.textContent = ''
    authRecoverSuccess.hidden = true
  }
  document.documentElement.dataset.ui = route === 'welcome' || route === 'auth' ? 'account' : 'quiet'
  document.documentElement.dataset.route = route
  document.documentElement.classList.toggle('quick-meal-form-active', route === 'today' && !required<HTMLFormElement>('#quick-meal-form').hidden)
  applyTheme()
  closeHealthEditor()
  if (route !== 'settings') clearRecoveryCodeDisplay()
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
  applyTheme()
  if (route === 'auth') renderAuth()
  if (route === 'recipes') void loadRecipeData()
  if (route === 'shopping') void loadShoppingData()
  if (route === 'today') renderHealthToday()
  if (route === 'stats') renderHealthStats()
  if (route === 'weekly') lifeUI.openAgenda(selectedTodayDay)
  if (route === 'settings') renderSettings()
  if (route !== 'settings') serviceReturnRoute = null
  if (route === 'today') {
    lifeUI.refresh(selectedTodayDay)
    renderTodaySummary()
    void ensureCatalog().then(() => { renderTodaySummary(); renderResumeCooking() }).catch((error) => {
      required<HTMLElement>('#today-feature-description').textContent = errorMessage(error)
    })
  }
  window.scrollTo({ top: 0, behavior: 'auto' })
}

const settingsPageIds: Record<SettingsPage, string> = {
  root: 'settings-root', account: 'settings-page-account', goals: 'settings-page-goals',
  reminders: 'settings-page-reminders', backup: 'settings-page-backup', data: 'settings-page-data', about: 'settings-page-about',
}

function renderSettingsSummaries(): void {
  const session = currentSession()
  const life = localData.life
  required<HTMLElement>('#settings-my-recipes-summary').textContent = session ? '查看、编辑与分享' : '登录后可用 · 点按前往登录'
  required<HTMLElement>('#settings-plans-summary').textContent = `计划 ${life.plans.length} 项 · 习惯 ${life.series.filter((series) => series.kind === 'habit').length} 项 · 重复计划 ${life.series.filter((series) => series.kind === 'plan').length} 项`
  const bought = shoppingState.items.filter((item) => shoppingState.boughtKeys.includes(shoppingItemKey(item))).length
  required<HTMLElement>('#settings-shopping-summary').textContent = shoppingState.items.length
    ? `已买 ${bought}/${shoppingState.items.length} 项` : '查看当前采购清单'
  const enabledReminders = life.reminders.filter((rule) => rule.enabled).length
  required<HTMLElement>('#settings-reminders-summary').textContent = `${enabledReminders} 条启用 · 共 ${life.reminders.length} 条`
}

function showSettingsPage(page: SettingsPage): void {
  clearRestorePreview()
  if (page !== 'account') closeAccountSecurityPanels()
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
  if (target.closest('[data-settings-back]')) {
    if (serviceReturnRoute) { authReturnRoute = serviceReturnRoute; go('auth', true) }
    else showSettingsPage('root')
    return
  }
  const destination = target.closest<HTMLElement>('[data-settings-destination]')?.dataset.settingsDestination
  if (destination && routes.includes(destination as Route)) { go(destination as Route); return }
})

required<HTMLButtonElement>('#settings-my-recipes').addEventListener('click', () => {
  if (!currentSession()) { authReturnRoute = 'settings'; authFromMyRecipes = true; go('auth'); return }
  recipeTab = 'private'
  go('recipes')
})

function toggleTheme(): void {
  const previous = localData
  localData = { ...localData, theme: resolvedTheme() === 'dark' ? 'light' : 'dark' }
  try {
    saveLocalData(localData)
    applyTheme()
    renderGoals()
    renderHealthToday()
    renderSettingsSummaries()
  } catch (error) { localData = previous; required<HTMLElement>('#settings-status').textContent = errorMessage(error) }
}

document.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const routeButton = target.closest<HTMLButtonElement>('button[data-route]')
  const route = routeButton?.dataset.route
  if (route && routes.includes(route as Route)) go(route as Route)
})

required('#welcome-auth').addEventListener('click', () => { authReturnRoute = 'welcome'; authFromMyRecipes = false; go('auth') })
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
required<HTMLButtonElement>('#auth-back').addEventListener('click', () => {
  go(authReturnRoute, true)
  if (authReturnRoute === 'settings' && !authFromMyRecipes) showSettingsPage('account')
  authFromMyRecipes = false
})
function openDataSettings(): void {
  serviceReturnRoute = authReturnRoute
  go('settings', true)
  showSettingsPage('data')
  required<HTMLInputElement>('#api-base-url').focus()
}
required('#auth-settings').addEventListener('click', openDataSettings)
required('#auth-offline-settings').addEventListener('click', openDataSettings)
required('#auth-enter').addEventListener('click', () => {
  const destination = authReturnRoute === 'settings' && authFromMyRecipes ? 'recipes' : authReturnRoute === 'welcome' ? 'today' : authReturnRoute
  if (destination === 'recipes' && authReturnRoute === 'settings') recipeTab = 'private'
  go(destination, true)
  if (destination === 'settings') showSettingsPage('account')
  authFromMyRecipes = false
})
accountChip.addEventListener('click', () => go('settings'))
themeToggle.addEventListener('click', toggleTheme)
required<HTMLButtonElement>('#settings-theme-action').addEventListener('click', toggleTheme)
window.addEventListener('hashchange', () => {
  const route = routeFromHash() ?? 'today'
  if (document.documentElement.dataset.route === 'recipes' && route !== 'recipes' && !recipeEditor.hidden && currentSession()) {
    history.replaceState(null, '', '#recipes')
    requestEditorClose(() => go(route, true))
  } else renderRoute(route)
})

const authForm = required<HTMLFormElement>('#auth-form')
const authRecoverForm = required<HTMLFormElement>('#auth-recover-form')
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
const authRecoverUsername = required<HTMLInputElement>('#auth-recover-username')
const authRecoverCode = required<HTMLInputElement>('#auth-recover-code')
const authRecoverPassword = required<HTMLInputElement>('#auth-recover-password')
const authRecoverConfirm = required<HTMLInputElement>('#auth-recover-confirm')
const authRecoverSubmit = required<HTMLButtonElement>('#auth-recover-submit')
const authRecoverStatus = required<HTMLElement>('#auth-recover-status')
const authRecoverSuccess = required<HTMLElement>('#auth-recover-success')

function setAuthMode(mode: AuthMode): void {
  authMode = mode
  authRecoveryMode = false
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

function clearAuthFeedback(): void {
  authRateLimited = false
  authServiceUnavailable = false
  authConnectionUnavailable = false
  required<HTMLElement>('#auth-rate').hidden = true
  required<HTMLElement>('#auth-unavailable').hidden = true
  authError.hidden = true
}

function validatePasswordConfirmation(): void {
  authConfirm.setCustomValidity(authMode === 'register' && !passwordsMatch(authConfirm.value, authPassword.value)
    ? '两次输入的密码不一致。' : '')
}

function validateRecoveryPasswordConfirmation(): void {
  authRecoverConfirm.setCustomValidity(authRecoverConfirm.value && !passwordsMatch(authRecoverPassword.value, authRecoverConfirm.value)
    ? '两次输入的新密码不一致。' : '')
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
  required<HTMLButtonElement>('#auth-forgot-password').disabled = busy
  const offlineSettings = document.querySelector<HTMLButtonElement>('#auth-offline-settings')
  if (offlineSettings) offlineSettings.disabled = busy
}

function setAuthRecoveryBusy(busy: boolean): void {
  authRecoveryBusy = busy
  authRecoverForm.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')
    .forEach((control) => { control.disabled = busy })
  required<HTMLButtonElement>('#auth-back').disabled = busy
}

function renderAuth(): void {
  const session = currentSession()
  authExpiredBanner.hidden = !authExpired || Boolean(session)
  authOfflineBanner.hidden = Boolean(session) || (navigator.onLine && !authConnectionUnavailable)
  required<HTMLElement>('#auth-rate').hidden = !authRateLimited || Boolean(session)
  required<HTMLElement>('#auth-unavailable').hidden = !authServiceUnavailable || Boolean(session)
  authForm.hidden = Boolean(session) || authRecoveryMode
  authRecoverForm.hidden = Boolean(session) || !authRecoveryMode
  authDone.hidden = !session
  required<HTMLElement>('.auth-foot').hidden = Boolean(session) || authRecoveryMode
  required<HTMLButtonElement>('#auth-back').hidden = Boolean(session)
  authSubmit.disabled = authRequestBusy || !navigator.onLine
  authRecoverSubmit.disabled = authRecoveryBusy || !navigator.onLine
  if (session) {
    authOfflineBanner.hidden = true
    authRecoverSuccess.hidden = true
    required<HTMLElement>('#auth-done-copy').textContent =
      `账号 ${session.user.username} · 登录状态有效至 ${new Date(session.expiresAt).toLocaleDateString('zh-CN')}`
  } else {
    if (!navigator.onLine) authOfflineBanner.hidden = false
    if (authRecoveryMode) {
      authTitle.textContent = '找回密码'
      authSubtitle.textContent = '使用事先保存的恢复码重设密码。恢复成功后需用新密码重新登录。'
    } else setAuthMode(authMode)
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

required('#auth-mode-login').addEventListener('click', () => { clearAuthFeedback(); authRecoverSuccess.hidden = true; setAuthMode('login') })
required('#auth-mode-register').addEventListener('click', () => { clearAuthFeedback(); authRecoverSuccess.hidden = true; setAuthMode('register') })
required<HTMLButtonElement>('#auth-forgot-password').addEventListener('click', () => {
  clearAuthFeedback()
  authRecoverForm.reset()
  authRecoverConfirm.setCustomValidity('')
  authRecoverUsername.value = authUsername.value.trim()
  authRecoverStatus.textContent = ''
  authRecoverSuccess.hidden = true
  authRecoveryMode = true
  renderAuth()
  authRecoverUsername.focus()
})
required<HTMLButtonElement>('#auth-recover-back').addEventListener('click', () => {
  authRecoverForm.reset()
  authRecoverConfirm.setCustomValidity('')
  authRecoverStatus.textContent = ''
  authRecoveryMode = false
  renderAuth()
  authUsername.focus()
})
authPassword.addEventListener('input', validatePasswordConfirmation)
authConfirm.addEventListener('input', validatePasswordConfirmation)
authRecoverPassword.addEventListener('input', validateRecoveryPasswordConfirmation)
authRecoverConfirm.addEventListener('input', validateRecoveryPasswordConfirmation)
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
  authServiceUnavailable = false
  authRateLimited = false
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
      if (error instanceof ApiError && error.status === 429) {
        authRateLimited = true
      } else if (error instanceof ApiError && error.status >= 500) {
        authServiceUnavailable = true
      } else {
        authError.textContent = errorMessage(error)
        authError.hidden = false
      }
      renderAuth()
    }
  } finally {
    setAuthBusy(false)
  }
})

authRecoverForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  validateRecoveryPasswordConfirmation()
  if (!authRecoverForm.reportValidity()) return
  setAuthRecoveryBusy(true)
  authRecoverSubmit.setAttribute('aria-busy', 'true')
  authRecoverStatus.textContent = ''
  try {
    await recoverAccountPassword(authRecoverUsername.value, authRecoverCode.value, authRecoverPassword.value)
    const username = authRecoverUsername.value.trim()
    authRecoverForm.reset()
    authRecoverConfirm.setCustomValidity('')
    authRecoveryMode = false
    setAuthMode('login')
    authUsername.value = username
    authPassword.value = ''
    authRecoverSuccess.hidden = false
    renderAuth()
    authUsername.focus()
  } catch (error) {
    if (error instanceof ApiConnectionError || !navigator.onLine) {
      authRecoverStatus.textContent = '无法连接同步服务，请检查网络和服务地址后重试。'
      authOfflineBanner.hidden = false
    } else if (error instanceof ApiError && error.status === 429) {
      authRecoverStatus.textContent = '尝试过于频繁，请稍后再试。'
    } else if (error instanceof ApiError && error.status >= 500) {
      authRecoverStatus.textContent = '同步服务暂时不可用，请稍后重试。'
    } else {
      authRecoverStatus.textContent = errorMessage(error)
    }
  } finally {
    setAuthRecoveryBusy(false)
    authRecoverSubmit.removeAttribute('aria-busy')
    renderAuth()
  }
})

async function signOut(statusTarget: HTMLElement): Promise<void> {
  activityEpoch += 1
  privateLoadEpoch += 1
  clearPhotoUrls()
  closeEditor()
  clearImport()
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
  const sourceRoute = routeFromHash()
  authReturnRoute = sourceRoute && sourceRoute !== 'auth' && sourceRoute !== 'welcome' ? sourceRoute : 'welcome'
  authFromMyRecipes = false
  activityEpoch += 1
  privateLoadEpoch += 1
  authExpired = true
  privateRecipes = []
  clearPhotoUrls()
  go('auth', true)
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
  required<HTMLElement>('#today-date').textContent = formatDay(todayKey())
  required<HTMLButtonElement>('[data-quick-water]').disabled = day !== todayKey()
  required<HTMLButtonElement>('#quick-meal-open').disabled = day !== todayKey()
  if (day !== todayKey()) required<HTMLButtonElement>('[data-quick-water]').setAttribute('aria-description', '请先切回今天，再记录饮水。')
  else required<HTMLButtonElement>('[data-quick-water]').removeAttribute('aria-description')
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

function renderTodaySummary(): void {
  const selections = shoppingState.publicSelections
  const selectedRecipes = selections.flatMap((selection) => {
    const recipe = getRecipe(selection.recipeId)
    return recipe ? [{ recipe, servings: selection.servings }] : []
  })
  const totalSelected = selections.length + shoppingState.privateSelections.length
  const historicalSelection = selections.some((selection) => legacyCatalogRecipes.some((recipe) => recipe.id === selection.recipeId))
  const first = selectedRecipes[0]
  const cooking = localData.life.cooking
  const canResume = Boolean(cooking && cooking.phase !== 'recorded')
  const image = required<HTMLImageElement>('#today-feature-photo')
  const photo = first
    ? bundledRecipePhotos[first.recipe.id] ?? publicRecipePhotos[first.recipe.id]
    : totalSelected ? undefined : publicRecipePhotos['tomato-egg']
  image.hidden = !photo
  if (photo) { image.src = photo; image.alt = first ? first.recipe.name : '一盘番茄炒蛋' }
  if (first && first.recipe.photoSha256 && !publicRecipePhotos[first.recipe.id]) {
    image.hidden = false
    image.alt = first.recipe.name
    const photoKey = `catalog:${first.recipe.photoSha256}`
    const cached = photoUrls.get(photoKey)
    if (cached) image.src = cached
    else void loadCatalogPhoto(first.recipe).then((url) => { if (url) image.src = url })
  }
  required<HTMLElement>('#today-feature-kicker').textContent = totalSelected
    ? shoppingState.dirty ? '这餐已选 · 清单待更新' : '这餐已选' : '在家选菜'
  required<HTMLElement>('#today-feature-title').textContent = first
    ? `${first.recipe.name}${totalSelected > 1 ? `等 ${totalSelected} 道` : ''}`
    : totalSelected ? `这餐已选 ${totalSelected} 道菜` : '今晚吃什么？'
  required<HTMLElement>('#today-feature-description').textContent = historicalSelection
    ? '这份历史清单可继续查看，无法生成新的采购单。'
    : first
    ? `${first.servings} 人份 · ${first.recipe.timeMinutes} 分钟${totalSelected > 1 ? ' · 按各道菜的份量准备食材' : ` · ${first.recipe.category}`}`
    : totalSelected ? '到采购页核对选菜、份数和食材。' : '从手边食材开始，选一道菜，再把要买的食材带去市场。'
  const action = required<HTMLButtonElement>('#today-feature-action')
  action.dataset.route = canResume || totalSelected ? 'shopping' : 'recipes'
  action.textContent = canResume ? cooking?.phase === 'complete' ? '完成并记下这餐' : '继续这餐' : totalSelected ? '查看这餐' : '去选一道菜'
  if (canResume) action.dataset.openCooking = 'true'
  else delete action.dataset.openCooking
  const pending = shoppingState.items.filter((item) => !shoppingState.boughtKeys.includes(shoppingItemKey(item)))
  const count = shoppingState.items.length
  const summary = required<HTMLElement>('#today-shopping-summary')
  summary.textContent = shoppingState.dirty ? '选菜或份数有变化，重新生成后再核对。'
    : count ? `已买 ${count - pending.length} / ${count} 项${pending.length ? ` · 还差 ${pending.length} 样` : ' · 食材已备齐'}`
      : '选好菜，食材会列在这里。'
  const list = required<HTMLUListElement>('#today-shopping-preview')
  list.replaceChildren(...pending.slice(0, 3).map((item) => {
    const row = node('li')
    row.append(node('span', '', item.name), node('strong', '', `${item.quantity} ${item.unit}`))
    return row
  }))
  const shoppingAction = required<HTMLButtonElement>('#today-shopping-action')
  shoppingAction.textContent = shoppingState.dirty ? '更新采购清单' : count ? pending.length ? '去采购' : '查看清单 · 开始做菜' : '去选菜并生成清单'
}

function mealSlotLabel(slot: CookedMealSlot): string {
  return slot === 'breakfast' ? '早餐' : slot === 'lunch' ? '午餐' : '晚餐'
}

function cookedMealReview(meal: CookedMeal): string {
  return [
    meal.actualMinutes === undefined ? '用时未记录' : '实际用时 ' + meal.actualMinutes + ' 分钟',
    meal.rating === undefined ? '口味未记录' : '口味 ' + meal.rating + '/5',
  ].join(' · ')
}

function defaultQuickMealSlot(meals: CookedMeal[], day: string): CookedMealSlot {
  const hour = new Date().getHours()
  const preferred = hour < 11 ? 'breakfast' : hour < 16 ? 'lunch' : 'dinner'
  const slots: CookedMealSlot[] = [preferred, 'breakfast', 'lunch', 'dinner']
  return slots.find(slot => !meals.some(meal => meal.day === day && meal.mealSlot === slot)) ?? preferred
}

function updateQuickMealAction(): void {
  const name = required<HTMLInputElement>('#quick-meal-name').value.trim()
  const slot = required<HTMLSelectElement>('#quick-meal-slot').value as CookedMealSlot
  required<HTMLElement>('#quick-meal-name-label').textContent = quickMealEditingId ? '菜名' : '吃了什么（可稍后补）'
  required<HTMLButtonElement>('#quick-meal-form [type=submit]').textContent = quickMealEditingId
    ? '保存修改' : name ? '保存补记' : `只记${mealSlotLabel(slot)}`
}

function quickMealPhotoDraft(meal?: CookedMeal): typeof quickMealPhoto {
  if (!meal?.photoId || !meal.photoMime) return null
  return { photoId: meal.photoId, photoMime: meal.photoMime as MealPhotoReference['photoMime'], photoUnavailable: meal.photoUnavailable }
}

function readQuickMealData(): LocalAppData | null {
  return readStoredLocalData({ allowMissing: !localData.welcomeSeen && JSON.stringify(localData) === JSON.stringify(defaultLocalData()) })
}

function revealQuickMealArea(target: HTMLElement, edge: 'start' | 'end' = 'start'): void {
  if (!target.getClientRects().length) return
  const bounds = target.getBoundingClientRect()
  const top = appHeader.getBoundingClientRect().bottom + 6
  const bottom = (toastNode.hidden ? window.innerHeight : toastNode.getBoundingClientRect().top) - 6
  const alignStart = bounds.top - top
  const alignEnd = bounds.bottom - bottom
  let offset = Math.min(alignStart, Math.max(0, alignEnd))
  if (bounds.height > bottom - top) offset = edge === 'end' ? alignEnd : alignStart
  window.scrollBy({ top: offset, behavior: 'instant' })
}

function focusQuickMealOpen(): void {
  const button = required<HTMLButtonElement>('#quick-meal-open')
  if (button.disabled) return
  button.focus({ preventScroll: true })
  revealQuickMealArea(button)
}

function openQuickMealForm(meal?: CookedMeal): void {
  const form = required<HTMLFormElement>('#quick-meal-form')
  const data = readQuickMealData()
  const day = meal?.day ?? selectedTodayDay
  const slot = meal?.mealSlot ?? defaultQuickMealSlot(data?.cookedMeals ?? [], day)
  const existing = data?.cookedMeals.find(item => item.day === day && item.mealSlot === slot)
  const editable = existing && isQuickMeal(existing) ? existing : undefined
  const feedback = required<HTMLElement>('#quick-meal-feedback')
  if (!data || (meal && editable?.id !== meal.id)) {
    feedback.textContent = '无法读取这条补记，请刷新后查看当天记录。'
    return
  }
  feedback.textContent = ''
  if (!form.hidden && quickMealDraftDirty && !window.confirm('放弃当前未保存的补记内容并打开另一条吗？')) return
  mealPhotoSelectionRevisions.set('quick-meal', (mealPhotoSelectionRevisions.get('quick-meal') ?? 0) + 1)
  queueMealPhotoCleanup([quickMealPhoto?.photoId !== quickMealOriginalPhotoId ? quickMealPhoto?.photoId : undefined])

  localData = data
  quickMealDay = day
  selectedTodayDay = quickMealDay
  const slotInput = required<HTMLSelectElement>('#quick-meal-slot')
  const nameInput = required<HTMLInputElement>('#quick-meal-name')
  const state = data.life.states.find((item) => item.day === quickMealDay)
  required<HTMLElement>('#quick-meal-form-title').textContent = editable ? '编辑快捷补记' : '补记一餐'
  slotInput.value = slot
  slotInput.disabled = Boolean(editable)
  nameInput.value = editable?.manualMealName ?? ''
  required<HTMLSelectElement>('#quick-meal-mood').value = state?.mood === null || state?.mood === undefined ? '' : String(state.mood)
  required<HTMLSelectElement>('#quick-meal-energy').value = state?.energy === null || state?.energy === undefined ? '' : String(state.energy)
  required<HTMLTextAreaElement>('#quick-meal-note').value = state?.note ?? ''
  required<HTMLElement>('#quick-meal-status').textContent = existing && !editable
    ? '这个餐次已有自炊或历史记录，保存不会覆盖已有内容。' : ''
  quickMealEditingId = editable?.id ?? null
  updateQuickMealAction()
  quickMealPhoto = quickMealPhotoDraft(editable)
  quickMealOriginalPhotoId = quickMealPhoto?.photoId ?? null
  quickMealOpenSnapshot = quickMealDaySnapshot(data, quickMealDay)
  quickMealDraftDirty = false
  form.hidden = false
  document.documentElement.classList.add('quick-meal-form-active')
  void loadMealPhotoPreview('quick-meal', quickMealPhoto)
  renderHealthToday(quickMealDay)
  lifeUI.refresh(quickMealDay)
  nameInput.focus({ preventScroll: true })
  revealQuickMealArea(form)
}

function resetQuickMealForm(): void {
  mealPhotoSelectionRevisions.set('quick-meal', (mealPhotoSelectionRevisions.get('quick-meal') ?? 0) + 1)
  queueMealPhotoCleanup([quickMealPhoto?.photoId !== quickMealOriginalPhotoId ? quickMealPhoto?.photoId : undefined])
  quickMealPhoto = null
  quickMealOriginalPhotoId = null
  showMealPhotoPreview('quick-meal', undefined)
  required<HTMLFormElement>('#quick-meal-form').hidden = true
  document.documentElement.classList.remove('quick-meal-form-active')
  required<HTMLSelectElement>('#quick-meal-slot').disabled = false
  required<HTMLElement>('#quick-meal-status').textContent = ''
  quickMealEditingId = null
  quickMealOpenSnapshot = ''
  quickMealDraftDirty = false
}

function refreshAfterQuickMealChange(day: string): void {
  selectedTodayDay = day
  renderHealthToday(day)
  lifeUI.refresh(day)
  renderHealthStats()
  renderTodaySummary()
}

function hideQuickMealUndo(): void {
  const pending = quickMealUndo
  if (pending) {
    window.clearTimeout(pending.timer)
    queueMealPhotoCleanup([pending.meal.photoId])
  }
  quickMealUndo = null
  const undo = required<HTMLElement>('#quick-meal-undo')
  undo.hidden = true
  undo.replaceChildren()
}

function restoreQuickMeal(): void {
  const pending = quickMealUndo
  if (!pending) return
  const previous = localData
  try {
    const current = loadLocalData()
    const restored = undoQuickMealDeletion(current, pending.meal, pending.snapshot)
    saveLocalData(restored)
    localData = restored
    hideQuickMealUndo()
    required<HTMLElement>('#quick-meal-feedback').textContent = ''
    refreshAfterQuickMealChange(pending.meal.day)
    toast(`${mealSlotLabel(pending.meal.mealSlot)}补记已撤销删除。`)
  } catch (error) {
    localData = previous
    required<HTMLElement>('#quick-meal-feedback').textContent = errorMessage(error)
  }
}

function deleteQuickMealRecord(id: string): void {
  if (quickMealEditingId === id && quickMealDraftDirty && !window.confirm('当前补记有未保存修改，删除前放弃这些修改吗？')) return
  const visibleMeal = localData.cookedMeals.find((meal) => meal.id === id)
  if (!visibleMeal || !isQuickMeal(visibleMeal)) return
  const name = visibleMeal.manualMealName ? `“${visibleMeal.manualMealName}”` : ''
  if (!window.confirm(`确认删除${mealSlotLabel(visibleMeal.mealSlot)}补记${name}吗？删除后 8 秒内可撤销。`)) return
  const previous = localData
  try {
    const current = readQuickMealData()
    const latest = current?.cookedMeals.find(meal => meal.id === id)
    if (!current || !latest || latest.day !== visibleMeal.day || latest.mealSlot !== visibleMeal.mealSlot ||
        latest.manualMealName !== visibleMeal.manualMealName || latest.photoId !== visibleMeal.photoId) {
      throw new Error('这条补记已变化，未删除。请刷新后查看当天记录。')
    }
    const removed = deleteQuickMeal(current, id)
    saveLocalData(removed.data)
    localData = removed.data
    required<HTMLElement>('#quick-meal-feedback').textContent = ''
    hideQuickMealUndo()
    const undo = required<HTMLElement>('#quick-meal-undo')
    const action = node('button', 'text-button', '撤销删除')
    action.type = 'button'
    action.dataset.undoQuickMeal = 'true'
    undo.replaceChildren(node('span', '', `${mealSlotLabel(removed.meal.mealSlot)}补记已删除。`), action)
    undo.hidden = false
    const snapshot = JSON.stringify(removed.data)
    const timer = window.setTimeout(hideQuickMealUndo, 8000)
    quickMealUndo = { meal: removed.meal, snapshot, timer }
    if (quickMealEditingId === id) resetQuickMealForm()
    refreshAfterQuickMealChange(removed.meal.day)
  } catch (error) {
    localData = previous
    required<HTMLElement>('#quick-meal-feedback').textContent = errorMessage(error)
  }
}

required<HTMLButtonElement>('#quick-meal-open').addEventListener('click', () => openQuickMealForm())
required<HTMLFormElement>('#quick-meal-form').addEventListener('focusin', (event) => {
  const field = event.target
  if (field instanceof HTMLElement) revealQuickMealArea(field.closest('label') ?? field)
})
bindMealPhotoPicker('quick-meal', (record) => {
  queueMealPhotoCleanup([quickMealPhoto?.photoId !== quickMealOriginalPhotoId ? quickMealPhoto?.photoId : undefined])
  quickMealPhoto = { photoId: record.photoId, photoMime: record.photoMime }
  quickMealDraftDirty = true
})
required<HTMLButtonElement>('#quick-meal-photo-remove').addEventListener('click', () => {
  mealPhotoSelectionRevisions.set('quick-meal', (mealPhotoSelectionRevisions.get('quick-meal') ?? 0) + 1)
  queueMealPhotoCleanup([quickMealPhoto?.photoId !== quickMealOriginalPhotoId ? quickMealPhoto?.photoId : undefined])
  quickMealPhoto = null
  quickMealDraftDirty = true
  showMealPhotoPreview('quick-meal', undefined, quickMealOriginalPhotoId ? '保存后会移除这张照片；取消表单会保留原照片。' : '', false)
})
bindMealPhotoPicker('cook-meal', (record) => {
  queueMealPhotoCleanup([cookMealPhoto?.photoId])
  cookMealPhoto = { photoId: record.photoId, photoMime: record.photoMime }
})
required<HTMLButtonElement>('#cook-meal-photo-remove').addEventListener('click', () => {
  mealPhotoSelectionRevisions.set('cook-meal', (mealPhotoSelectionRevisions.get('cook-meal') ?? 0) + 1)
  queueMealPhotoCleanup([cookMealPhoto?.photoId])
  cookMealPhoto = null
  showMealPhotoPreview('cook-meal', undefined, '照片已移除；可以无照片记下这餐。', false)
})
required<HTMLButtonElement>('#quick-meal-cancel').addEventListener('click', () => {
  if (quickMealDraftDirty && !window.confirm('放弃这条未保存的补记吗？')) return
  resetQuickMealForm()
  focusQuickMealOpen()
})
required<HTMLSelectElement>('#quick-meal-slot').addEventListener('change', (event) => {
  const slot = (event.currentTarget as HTMLSelectElement).value as CookedMealSlot
  const existing = localData.cookedMeals.find((meal) => meal.day === quickMealDay && meal.mealSlot === slot)
  const editable = existing && isQuickMeal(existing) ? existing : undefined
  quickMealEditingId = editable?.id ?? null
  required<HTMLSelectElement>('#quick-meal-slot').disabled = Boolean(editable)
  required<HTMLElement>('#quick-meal-form-title').textContent = editable ? '编辑快捷补记' : '补记一餐'
  const nameInput = required<HTMLInputElement>('#quick-meal-name')
  if (!nameInput.value.trim()) nameInput.value = editable?.manualMealName ?? ''
  quickMealOriginalPhotoId = editable?.photoId ?? null
  if (!quickMealPhoto) {
    quickMealPhoto = quickMealPhotoDraft(editable)
    void loadMealPhotoPreview('quick-meal', quickMealPhoto)
  }
  updateQuickMealAction()
  required<HTMLElement>('#quick-meal-status').textContent = existing && !editable
    ? '这个餐次已有自炊或历史记录；保存不会覆盖已有内容。'
    : editable ? '这个餐次已有补记；保存会编辑原记录，不会增加第二条。' : ''
})
required<HTMLInputElement>('#quick-meal-name').addEventListener('input', updateQuickMealAction)
for (const selector of ['#quick-meal-slot', '#quick-meal-name', '#quick-meal-mood', '#quick-meal-energy', '#quick-meal-note']) {
  required<HTMLElement>(selector).addEventListener('input', () => { quickMealDraftDirty = true })
  required<HTMLElement>(selector).addEventListener('change', () => { quickMealDraftDirty = true })
}
required<HTMLFormElement>('#quick-meal-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.currentTarget as HTMLFormElement
  const submit = required<HTMLButtonElement>('button[type="submit"]', form)
  if (form.hidden || quickMealSubmitting || submit.disabled) return
  const pickPhoto = required<HTMLButtonElement>('#quick-meal-photo-pick')
  const status = required<HTMLElement>('#quick-meal-status')
  const showError = (message: string) => {
    status.textContent = message
    revealQuickMealArea(form, 'end')
  }
  quickMealSubmitting = true
  submit.disabled = true
  pickPhoto.disabled = true
  try {
    if (!form.reportValidity()) return
    const current = readQuickMealData()
    if (!current) {
      showError('无法读取本机资料，输入仍保留。请检查浏览器存储后重试。')
      return
    }
    if (quickMealDaySnapshot(current, quickMealDay) !== quickMealOpenSnapshot) {
      localData = current
      renderHealthToday(quickMealDay)
      lifeUI.refresh(quickMealDay)
      showError('当天餐次或状态已变化，输入仍保留；请重新读取当天记录后再保存。')
      return
    }
    const revision = mealPhotoSelectionRevisions.get('quick-meal')
    const manualMealName = required<HTMLInputElement>('#quick-meal-name').value.trim()
    const moodValue = required<HTMLSelectElement>('#quick-meal-mood').value
    const energyValue = required<HTMLSelectElement>('#quick-meal-energy').value
    const noteValue = required<HTMLTextAreaElement>('#quick-meal-note').value
    const next = saveQuickMealWithState(current, {
      id: quickMealEditingId ?? undefined,
      day: quickMealDay,
      mealSlot: required<HTMLSelectElement>('#quick-meal-slot').value as CookedMealSlot,
      manualMealName,
      ...(quickMealPhoto ? { photoId: quickMealPhoto.photoId, photoMime: quickMealPhoto.photoMime } : {}),
      ...(!quickMealPhoto && quickMealOriginalPhotoId ? { removePhoto: true } : {}),
    }, {
      ...(moodValue ? { mood: Number(moodValue) } : {}),
      ...(energyValue ? { energy: Number(energyValue) } : {}),
      ...(noteValue.trim() ? { note: noteValue } : {}),
    })
    const photoChanged = quickMealPhoto?.photoId !== quickMealOriginalPhotoId
    if (quickMealPhoto && !photoChanged) {
      let unavailable = false
      try { unavailable = quickMealPhoto.photoUnavailable || !(await readVerifiedMealPhoto(browserMealMediaStore, quickMealPhoto.photoId, quickMealPhoto.photoMime)) }
      catch { unavailable = true }
      next.cookedMeals = next.cookedMeals.map((meal) => {
        if (meal.id !== quickMealEditingId) return meal
        if (unavailable) return { ...meal, photoUnavailable: true }
        return clearMealPhotoUnavailable(meal)
      })
    }
    const commit = () => {
      if (revision !== mealPhotoSelectionRevisions.get('quick-meal')) throw new Error('补记已更改，请确认后重新保存。')
      if (quickMealPhoto && JSON.stringify(readQuickMealData()) !== JSON.stringify(current)) {
        throw new Error('本机资料已变化，输入仍保留。请重新读取当天记录后再保存。')
      }
      saveLocalData(next)
    }
    if (quickMealPhoto && photoChanged) await commitStoredMealPhoto(mealCommitStore, quickMealPhoto, commit, current.cookedMeals)
    else commit()
    localData = next
    queueMealPhotoCleanup([quickMealOriginalPhotoId !== quickMealPhoto?.photoId ? quickMealOriginalPhotoId ?? undefined : undefined])
    const label = mealSlotLabel(required<HTMLSelectElement>('#quick-meal-slot').value as CookedMealSlot)
    resetQuickMealForm()
    refreshAfterQuickMealChange(quickMealDay)
    if (document.activeElement === document.body || form.contains(document.activeElement)) focusQuickMealOpen()
    toast(manualMealName ? `${label}补记已保存（非自炊），当天状态按填写合并保留。` : `已记下${label}，可随时补菜名。`)
  } catch (error) {
    showError(errorMessage(error))
  } finally {
    quickMealSubmitting = false
    submit.disabled = false
    pickPhoto.disabled = false
    if (!form.hidden && document.activeElement === document.body) submit.focus({ preventScroll: true })
  }
})
window.addEventListener('beforeunload', (event) => {
  if (required<HTMLFormElement>('#quick-meal-form').hidden || !quickMealDraftDirty) return
  event.preventDefault()
  event.returnValue = ''
})
window.addEventListener('pagehide', () => {
  hideQuickMealUndo()
  queueMealPhotoCleanup([
    quickMealPhoto?.photoId !== quickMealOriginalPhotoId ? quickMealPhoto?.photoId : undefined,
    cookMealPhoto?.photoId,
  ], true)
})

function renderTodayMeals(day: string): void {
  const meals = localData.cookedMeals.filter((meal) => meal.day === day)
    .sort((left, right) => left.mealSlot.localeCompare(right.mealSlot))
  required<HTMLElement>('#today-meal-count').textContent = `${meals.length} 餐`
  const list = required<HTMLUListElement>('#today-meals')
  list.replaceChildren(...meals.map((meal) => {
    const row = node('li', 'meal-log-row')
    const copy = node('div', 'meal-log-copy')
    copy.append(node('strong', '', mealSlotLabel(meal.mealSlot) + (meal.recipeName ? ' · ' + meal.recipeName : '')))
    if (isQuickMeal(meal)) copy.append(node('span', 'meal-log-tag', '补记 · 非自炊'))
    else copy.append(node('span', 'meal-log-review', cookedMealReview(meal)))
    const photo = createMealPhotoView(meal)
    if (photo) copy.append(photo)
    row.append(copy)
    if (isQuickMeal(meal)) {
      const actions = node('div', 'meal-log-actions')
      const edit = node('button', 'text-button', meal.manualMealName ? '编辑补记' : '补菜名')
      edit.type = 'button'; edit.dataset.editQuickMeal = meal.id
      const remove = node('button', 'text-button danger-text', '删除补记')
      remove.type = 'button'; remove.dataset.deleteQuickMeal = meal.id
      actions.append(edit, remove); row.append(actions)
    }
    return row
  }))
  if (!meals.length) list.append(node('li', 'health-entry-empty', '这一天还没有餐次记录'))
}

document.addEventListener('click', async (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const mealId = target.closest<HTMLElement>('[data-retry-meal-photo]')?.dataset.retryMealPhoto
  if (!mealId) return
  const meal = localData.cookedMeals.find((item) => item.id === mealId)
  if (!meal?.photoId || !meal.photoMime) return
  const button = target.closest<HTMLButtonElement>('[data-retry-meal-photo]')
  if (button) { button.disabled = true; button.textContent = '正在读取…' }
  try {
    const record = await readVerifiedMealPhoto(browserMealMediaStore, meal.photoId, meal.photoMime)
    if (!record) throw new Error('本机没有可用照片；请重新导出含照片备份后恢复。')
    const next: LocalAppData = { ...localData, cookedMeals: localData.cookedMeals.map((item) => item.id === meal.id
      ? clearMealPhotoUnavailable(item)
      : item) }
    saveLocalData(next)
    localData = next
    renderHealthToday(meal.day)
    renderHealthStats()
  } catch (error) {
    if (button) { button.disabled = false; button.textContent = '重试读取' }
    const message = target.closest('.meal-photo-view')?.querySelector<HTMLElement>('.meal-photo-unavailable')
    if (message) message.textContent = errorMessage(error)
  }
})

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
  required<HTMLOutputElement>('#weekly-cook-count').value = `${selfCookedMealCount(localData.cookedMeals, days)} 餐`
  renderStatsOverview(summaries)
  lifeUI.review(days)
  required<HTMLButtonElement>('#stats-previous-week').textContent = statsPeriod === 'month' ? '上一月' : '上一周'
  required<HTMLButtonElement>('#stats-next-week').textContent = statsPeriod === 'month' ? '下一月' : '下一周'
  required<HTMLElement>('#weekly-cook-title').textContent = statsPeriod === 'month' ? '本月自炊餐次' : '本周自炊餐次'
  root.replaceChildren(...summaries.map((summary) => {
    const row = node('article', 'weekly-row')
    row.tabIndex = -1
    row.dataset.daySummary = summary.day
    row.append(node('h2', '', formatDay(summary.day)))
    const details = node('dl', 'weekly-values')
    for (const [label, value] of [
      ['饮水', summary.water ? `${summary.water} mL` : '未记录'],
      ['睡眠', summary.sleep ? `${(summary.sleep / 60).toFixed(1)} 小时` : '未记录'],
      ['运动', summary.workout ? `${summary.workout} 分钟` : '未记录'],
    ]) {
      const group = node('div')
      group.append(node('dt', '', label), node('dd', '', value))
      details.append(group)
    }
    row.append(details)
    const history = node('ul', 'health-entry-list weekly-entry-list')
    history.append(...summary.entries.map((entry) => {
      const item = node('li', 'health-entry')
      item.append(node('span', '', `${entry.kind === 'water' ? '饮水' : entry.kind === 'sleep' ? '睡眠' : '运动'} · ${entryValue(entry)}`))
      return item
    }))
    const dayMeals = localData.cookedMeals.filter((meal) => meal.day === summary.day)
    for (const meal of dayMeals) {
      const item = node('li', 'weekly-plan-summary')
      const description = [isQuickMeal(meal) ? '补记 · 非自炊' : '自炊', mealSlotLabel(meal.mealSlot), meal.recipeName]
      if (!isQuickMeal(meal)) description.push(cookedMealReview(meal))
      item.append(node('span', '', description.filter(Boolean).join(' · ')))
      if (isQuickMeal(meal)) {
        const actions = node('span', 'meal-log-actions')
        const edit = node('button', 'text-button', meal.manualMealName ? '编辑补记' : '补菜名')
        edit.type = 'button'; edit.dataset.editQuickMeal = meal.id
        const remove = node('button', 'text-button danger-text', '删除补记')
        remove.type = 'button'; remove.dataset.deleteQuickMeal = meal.id
        actions.append(edit, remove); item.append(actions)
      }
      history.append(item)
    }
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

function renderStatsOverview(summaries: Array<{ day: string; entries: HealthEntry[]; water: number; sleep: number; workout: number }>): void {
  const root = required<HTMLElement>('#stats-health-overview')
  const labels: Record<HealthKind, string> = { water: '饮水', sleep: '睡眠', workout: '运动' }
  const tabs = node('div', 'stats-metric-tabs')
  tabs.setAttribute('role', 'group')
  tabs.setAttribute('aria-label', '查看健康指标')
  for (const kind of ['water', 'sleep', 'workout'] as const) {
    const tab = node('button', 'text-button', labels[kind])
    tab.type = 'button'
    tab.setAttribute('aria-pressed', String(statsMetric === kind))
    tab.addEventListener('click', () => {
      statsMetric = kind
      renderStatsOverview(summaries)
      root.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
    })
    tabs.append(tab)
  }
  const recorded = summaries.filter((summary) => summary.entries.some((entry) => entry.kind === statsMetric))
  const total = recorded.reduce((sum, day) => sum + day[statsMetric], 0)
  const value = statsMetric === 'sleep' ? recorded.length ? total / recorded.length / 60 : 0 : total
  const unit = statsMetric === 'water' ? 'mL' : statsMetric === 'sleep' ? '小时' : '分钟'
  const metric = node('div', 'stats-total')
  metric.append(node('span', '', statsMetric === 'sleep' ? '已记睡眠日平均' : `${labels[statsMetric]}累计`),
    node('strong', '', statsMetric === 'sleep' ? value.toFixed(1) : String(value)), node('span', '', unit))
  const caption = node('p', 'health-date', recorded.length
    ? `已记录 ${recorded.length} 天 · 点选日期查看明细${statsMetric === 'sleep' ? ' · 未记录日不计入平均' : ''}`
    : '这段时间还没有记录 · 可点选日期开始记录')
  const chart = node('div', statsPeriod === 'month' ? 'stats-day-chart is-month' : 'stats-day-chart')
  chart.setAttribute('role', 'group')
  chart.setAttribute('aria-label', `${labels[statsMetric]}逐日记录`)
  const max = Math.max(1, ...summaries.map((summary) => summary[statsMetric]))
  if (statsPeriod === 'month' && summaries.length) {
    const weekday = (new Date(`${summaries[0].day}T12:00:00`).getDay() + 6) % 7
    for (let day = 0; day < weekday; day++) chart.append(node('span'))
  }
  for (const summary of summaries) {
    const amount = summary[statsMetric]
    const display = statsMetric === 'sleep' ? (amount / 60).toFixed(1) : String(amount)
    const day = node('button', 'stats-chart-day')
    day.type = 'button'
    day.dataset.historyDay = summary.day
    day.dataset.recorded = String(summary.entries.some((entry) => entry.kind === statsMetric))
    day.setAttribute('aria-label', `${formatDay(summary.day)}，${amount ? `${labels[statsMetric]} ${display} ${unit}` : '未记录'}，查看这一天`)
    if (summary.day === todayKey()) day.setAttribute('aria-current', 'date')
    const bar = node('span', `stats-bar${amount ? '' : ' is-empty'}`)
    bar.style.setProperty('--bar-height', `${amount ? Math.max(4, Math.round(amount / max * 100)) : 2}%`)
    const well = node('span', 'stats-bar-well')
    well.setAttribute('aria-hidden', 'true')
    well.append(bar)
    day.append(node('small', 'stats-chart-value', amount ? display : '—'), well,
      node('span', '', statsPeriod === 'month' ? String(Number(summary.day.slice(-2))) : '一二三四五六日'[(new Date(`${summary.day}T12:00:00`).getDay() + 6) % 7]))
    chart.append(day)
  }
  root.replaceChildren(tabs, metric, caption, chart)
}

required<HTMLButtonElement>('#stats-previous-week').addEventListener('click', () => {
  statsAnchorDay = statsPeriod === 'week' ? shiftDay(statsAnchorDay, -7) : shiftMonthDay(statsAnchorDay, -1)
  renderHealthStats()
})
required<HTMLButtonElement>('#stats-next-week').addEventListener('click', () => {
  if (statsAnchorDay >= todayKey()) return
  statsAnchorDay = statsPeriod === 'week' ? shiftDay(statsAnchorDay, 7) : shiftMonthDay(statsAnchorDay, 1)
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

function openHistoryDay(day: string): void {
  selectedTodayDay = day
  go('today')
  window.setTimeout(() => {
    const recordTarget = required<HTMLElement>('#health-title')
    recordTarget.tabIndex = -1
    recordTarget.focus({ preventScroll: true })
    recordTarget.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, 0)
}

document.addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const editQuickMealId = target.closest<HTMLElement>('[data-edit-quick-meal]')?.dataset.editQuickMeal
  if (editQuickMealId) {
    const meal = localData.cookedMeals.find((item) => item.id === editQuickMealId)
    if (!meal || !isQuickMeal(meal)) return
    if (routeFromHash() === 'today') openQuickMealForm(meal)
    else {
      window.addEventListener('hashchange', () => {
        if (routeFromHash() === 'today') openQuickMealForm(meal)
      }, { once: true })
      go('today')
    }
    return
  }
  const deleteQuickMealId = target.closest<HTMLElement>('[data-delete-quick-meal]')?.dataset.deleteQuickMeal
  if (deleteQuickMealId) { deleteQuickMealRecord(deleteQuickMealId); return }
  if (target.closest('[data-undo-quick-meal]')) { restoreQuickMeal(); return }
  const historyDay = target.closest<HTMLElement>('[data-history-day]')?.dataset.historyDay
  if (historyDay) openHistoryDay(historyDay)
})

document.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (!(event.target instanceof HTMLElement)) return
  const day = event.target.closest<HTMLElement>('[data-day-summary]')?.dataset.daySummary
  if (!day || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
  const row = event.target.closest<HTMLElement>('[data-day-summary]')
  if (!row) return
  event.preventDefault()
  const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-day-summary]'))
  const next = rows[Math.min(rows.length - 1, Math.max(0, rows.indexOf(row) + (event.key === 'ArrowRight' ? 1 : -1)))]
  next?.focus()
})

required<HTMLInputElement>('#health-view-day').addEventListener('change', (event) => {
  const day = (event.currentTarget as HTMLInputElement).value
  if (!day) return
  renderHealthToday(day); lifeUI.refresh(day)
})

required('[data-quick-water]').addEventListener('click', () => {
  if (selectedTodayDay !== todayKey()) return
  selectedTodayDay = todayKey()
  renderHealthToday()
  lifeUI.refresh(selectedTodayDay)
  required<HTMLButtonElement>('#quick-water').click()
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
    renderTodaySummary()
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
      renderTodaySummary()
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
      renderTodaySummary()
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
  closeAccountSecurityPanels()
  required<HTMLElement>('#settings-status').textContent = ''
  renderSettingsSummaries()
  showSettingsPage('root')
}

function closeAccountSecurityPanels(): void {
  required<HTMLFormElement>('#change-password-panel').hidden = true
  required<HTMLFormElement>('#revoke-others-panel').hidden = true
  const recoveryForm = required<HTMLFormElement>('#recovery-codes-panel')
  const deleteForm = required<HTMLFormElement>('#delete-account-panel')
  recoveryForm.hidden = true
  deleteForm.hidden = true
  resetAccountSecurityForm(recoveryForm)
  resetAccountSecurityForm(deleteForm)
  clearRecoveryCodeDisplay()
  const deleteDialog = required<HTMLDialogElement>('#delete-account-dialog')
  if (deleteDialog.open) deleteDialog.close()
}

function clearRecoveryCodeDisplay(): void {
  const list = required<HTMLOListElement>('#recovery-code-list')
  list.replaceChildren()
  required<HTMLElement>('#generated-recovery-codes').hidden = true
  required<HTMLElement>('#recovery-codes-copy-status').textContent = ''
}

function setAccountSecurityBusy(form: HTMLFormElement, busy: boolean): void {
  form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button').forEach((control) => {
    control.disabled = busy
  })
  form.setAttribute('aria-busy', String(busy))
}

function resetAccountSecurityForm(form: HTMLFormElement): void {
  form.reset()
  form.querySelectorAll<HTMLInputElement>('input').forEach((input) => input.setCustomValidity(''))
  const status = form.querySelector<HTMLElement>('[role="status"]')
  if (status) status.textContent = ''
}

required('#settings-account').addEventListener('click', () => {
  if (currentSession()) {
    closeAccountSecurityPanels()
    required<HTMLElement>('#logout-panel').hidden = false
  }
  else { authReturnRoute = 'settings'; authFromMyRecipes = false; go('auth') }
})
required('#cancel-logout').addEventListener('click', () => { required<HTMLElement>('#logout-panel').hidden = true })
required('#confirm-logout').addEventListener('click', () => {
  required<HTMLElement>('#logout-panel').hidden = true
  void signOut(required<HTMLElement>('#settings-status'))
})

required<HTMLButtonElement>('#settings-change-password').addEventListener('click', () => {
  const panel = required<HTMLFormElement>('#change-password-panel')
  closeAccountSecurityPanels()
  required<HTMLElement>('#logout-panel').hidden = true
  panel.hidden = false
  required<HTMLInputElement>('#change-current-password').focus()
})

required<HTMLButtonElement>('#settings-revoke-others').addEventListener('click', () => {
  const panel = required<HTMLFormElement>('#revoke-others-panel')
  closeAccountSecurityPanels()
  required<HTMLElement>('#logout-panel').hidden = true
  panel.hidden = false
  required<HTMLInputElement>('#revoke-current-password').focus()
})

required<HTMLButtonElement>('#settings-recovery-codes').addEventListener('click', () => {
  closeAccountSecurityPanels()
  required<HTMLElement>('#logout-panel').hidden = true
  const panel = required<HTMLFormElement>('#recovery-codes-panel')
  panel.hidden = false
  required<HTMLInputElement>('#recovery-codes-current-password').focus()
})

required<HTMLButtonElement>('#settings-delete-account').addEventListener('click', () => {
  closeAccountSecurityPanels()
  required<HTMLElement>('#logout-panel').hidden = true
  const panel = required<HTMLFormElement>('#delete-account-panel')
  panel.hidden = false
  required<HTMLElement>('#delete-account-status').textContent = ''
  required<HTMLInputElement>('#delete-account-current-password').focus()
})

document.querySelectorAll<HTMLButtonElement>('[data-account-security-cancel]').forEach((button) => {
  button.addEventListener('click', () => {
    const formId = button.dataset.accountSecurityCancel
    if (!formId) return
    const form = document.getElementById(formId)
    if (!(form instanceof HTMLFormElement)) return
    resetAccountSecurityForm(form)
    form.hidden = true
    if (formId === 'recovery-codes-panel') clearRecoveryCodeDisplay()
  })
})

required<HTMLFormElement>('#change-password-panel').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.currentTarget as HTMLFormElement
  if (!form.reportValidity()) return
  const currentPassword = required<HTMLInputElement>('#change-current-password').value
  const newPassword = required<HTMLInputElement>('#change-new-password').value
  const confirmation = required<HTMLInputElement>('#change-confirm-password')
  confirmation.setCustomValidity(newPassword === confirmation.value ? '' : '两次输入的新密码不一致。')
  if (!form.reportValidity()) { confirmation.reportValidity(); return }
  const status = required<HTMLElement>('#change-password-status')
  setAccountSecurityBusy(form, true)
  status.textContent = ''
  try {
    const revoked = await changeAccountPassword(currentPassword, newPassword)
    status.textContent = '密码已修改；已退出 ' + revoked + ' 个其它会话。当前标签页仍保持登录。'
    form.reset()
    required<HTMLInputElement>('#change-confirm-password').setCustomValidity('')
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    setAccountSecurityBusy(form, false)
  }
})

required<HTMLInputElement>('#change-new-password').addEventListener('input', () => {
  const confirmation = required<HTMLInputElement>('#change-confirm-password')
  confirmation.setCustomValidity(confirmation.value && confirmation.value !== required<HTMLInputElement>('#change-new-password').value
    ? '两次输入的新密码不一致。' : '')
})
required<HTMLInputElement>('#change-confirm-password').addEventListener('input', () => {
  const confirmation = required<HTMLInputElement>('#change-confirm-password')
  confirmation.setCustomValidity(confirmation.value === required<HTMLInputElement>('#change-new-password').value
    ? '' : '两次输入的新密码不一致。')
})

required<HTMLFormElement>('#revoke-others-panel').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.currentTarget as HTMLFormElement
  if (!form.reportValidity()) return
  const status = required<HTMLElement>('#revoke-others-status')
  setAccountSecurityBusy(form, true)
  status.textContent = ''
  try {
    const revoked = await revokeOtherAccountSessions(required<HTMLInputElement>('#revoke-current-password').value)
    status.textContent = '已退出 ' + revoked + ' 个其它会话；当前标签页仍保持登录。'
    form.reset()
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    setAccountSecurityBusy(form, false)
  }
})

required<HTMLFormElement>('#recovery-codes-panel').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.currentTarget as HTMLFormElement
  if (!form.reportValidity()) return
  clearRecoveryCodeDisplay()
  const status = required<HTMLElement>('#recovery-codes-status')
  status.textContent = ''
  setAccountSecurityBusy(form, true)
  try {
    const codes = await generateAccountRecoveryCodes(required<HTMLInputElement>('#recovery-codes-current-password').value)
    const list = required<HTMLOListElement>('#recovery-code-list')
    list.replaceChildren(...codes.map((codeValue) => {
      const item = document.createElement('li')
      const code = document.createElement('code')
      code.textContent = formatRecoveryCode(codeValue)
      item.append(code)
      return item
    }))
    required<HTMLElement>('#generated-recovery-codes').hidden = false
    form.reset()
    status.textContent = '已生成 8 个恢复码。它们只在本次响应后显示；请现在保存。'
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    setAccountSecurityBusy(form, false)
  }
})

required<HTMLButtonElement>('#copy-recovery-codes').addEventListener('click', async () => {
  const text = Array.from(required<HTMLOListElement>('#recovery-code-list').querySelectorAll('code'))
    .map((code) => code.textContent ?? '').join('\n')
  const status = required<HTMLElement>('#recovery-codes-copy-status')
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
    await navigator.clipboard.writeText(text)
    status.textContent = '已复制全部恢复码，请将它们保存在安全的位置。'
  } catch {
    status.textContent = '无法自动复制，请手动选择上方恢复码并保存。'
  }
})

required<HTMLButtonElement>('#hide-recovery-codes').addEventListener('click', () => {
  clearRecoveryCodeDisplay()
  required<HTMLElement>('#recovery-codes-status').textContent = '已关闭恢复码显示；之后无法再次查看这一组。'
})

const deleteAccountForm = required<HTMLFormElement>('#delete-account-panel')
const deleteUsernameConfirmation = required<HTMLInputElement>('#delete-account-username-confirm')
const deleteAccountDialog = required<HTMLDialogElement>('#delete-account-dialog')
const deleteAccountConfirmButton = required<HTMLButtonElement>('#confirm-delete-account')
const deleteAccountCancelButton = required<HTMLButtonElement>('#cancel-delete-account')

function validateDeleteAccountUsername(): void {
  const session = currentSession()
  const matches = Boolean(session && matchesAccountDeletionUsername(session.user.username, deleteUsernameConfirmation.value))
  deleteUsernameConfirmation.setCustomValidity(deleteUsernameConfirmation.value && !matches
    ? '用户名须与上方显示完全一致，并区分大小写。' : '')
}

deleteUsernameConfirmation.addEventListener('input', validateDeleteAccountUsername)
deleteAccountForm.addEventListener('submit', (event) => {
  event.preventDefault()
  validateDeleteAccountUsername()
  if (!deleteAccountForm.reportValidity()) return
  required<HTMLElement>('#delete-account-dialog-status').textContent = ''
  deleteAccountDialog.showModal()
})
deleteAccountCancelButton.addEventListener('click', () => deleteAccountDialog.close())
deleteAccountDialog.addEventListener('close', () => {
  if (currentSession() && !deleteAccountForm.hidden && !required<HTMLElement>('#settings-page-account').hidden) {
    deleteUsernameConfirmation.focus()
  }
})
deleteAccountConfirmButton.addEventListener('click', async () => {
  const session = currentSession()
  if (!session || !canConfirmAccountDeletion(session.user.username, deleteUsernameConfirmation.value, true)) {
    required<HTMLElement>('#delete-account-dialog-status').textContent = '账号已切换或用户名确认不匹配，请返回检查。'
    return
  }
  if (!deleteAccountForm.reportValidity()) { deleteAccountDialog.close(); return }
  const currentPassword = required<HTMLInputElement>('#delete-account-current-password').value
  deleteAccountConfirmButton.disabled = true
  deleteAccountCancelButton.disabled = true
  setAccountSecurityBusy(deleteAccountForm, true)
  required<HTMLElement>('#delete-account-dialog-status').textContent = '正在删除账号及其服务端资料…'
  try {
    await deleteAccount(currentPassword, deleteUsernameConfirmation.value)
    deleteAccountDialog.close()
    deleteAccountForm.reset()
    deleteUsernameConfirmation.setCustomValidity('')
    deleteAccountForm.hidden = true
    activityEpoch += 1
    privateLoadEpoch += 1
    clearPhotoUrls()
    closeEditor()
    clearImport()
    privateRecipes = []
    updateAccountUi()
    renderAuth()
    renderPrivateRecipes()
    renderShoppingSelections()
    renderSettingsSummaries()
    required<HTMLElement>('#settings-status').textContent = '账号已删除。本机生活记录仍保留在此浏览器。'
  } catch (error) {
    deleteAccountDialog.close()
    required<HTMLElement>('#delete-account-status').textContent = errorMessage(error)
  } finally {
    setAccountSecurityBusy(deleteAccountForm, false)
    deleteAccountConfirmButton.disabled = false
    deleteAccountCancelButton.disabled = false
  }
})

required<HTMLFormElement>('#api-form').addEventListener('submit', (event) => {
  event.preventDefault()
  const form = event.currentTarget
  if (!(form instanceof HTMLFormElement) || !form.reportValidity()) return
  const status = required<HTMLElement>('#settings-status')
  const before = currentSession()
  const previousBaseUrl = getApiBaseUrl()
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
    if (saved !== previousBaseUrl) { closeEditor(); clearImport() }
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

function downloadLocalBackup(backup: LocalBackup, filename: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function exportJsonOnlyBackup(status: HTMLElement): boolean {
  try {
    const backup = createLocalBackup(localData, shoppingState)
    downloadLocalBackup(backup, '贪狼化忌仅数据备份.json')
    status.textContent = '已导出仅数据 JSON 备份；文件不含餐次照片字节。'
    return true
  } catch (error) {
    status.textContent = errorMessage(error)
    return false
  }
}

async function exportFullLocalBackup(status: HTMLElement): Promise<void> {
  const button = required<HTMLButtonElement>('#export-backup')
  if (button.disabled) return
  button.disabled = true
  status.textContent = '正在校验并整理本机照片…'
  try {
    const backup = await createMealMediaBackup(localData, shoppingState, browserMealMediaStore)
    downloadLocalBackup(backup, '贪狼化忌完整备份.json')
    const unavailable = backup.mediaManifest?.filter((item) => !item.available).length ?? 0
    status.textContent = unavailable
      ? '已导出完整备份；' + unavailable + ' 项照片当前不可用，餐次仍已保留。'
      : '已导出 v5 完整备份（含照片）。'
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    button.disabled = false
  }
}

required('#export-backup').addEventListener('click', () => { void exportFullLocalBackup(required<HTMLElement>('#settings-status')) })
required('#export-json-backup').addEventListener('click', () => exportJsonOnlyBackup(required<HTMLElement>('#settings-status')))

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

function readRestoreData(): RestoreData | null {
  // A fresh browser can open #settings before its first save. Never replace an unreadable library with defaults.
  const latest = readStoredLocalData({ allowMissing: !localData.welcomeSeen && JSON.stringify(localData) === JSON.stringify(defaultLocalData()) })
  // A service change in another tab or session expiry can invalidate the cached owner while the dialog is open.
  const owner = currentShoppingOwner()
  const shopping = readStoredShoppingState(owner)
  if (latest && shopping) return { shoppingOwner: owner, localData: latest, shoppingState: shopping }
  clearRestorePreview()
  required<HTMLElement>('#settings-status').textContent = '无法读取最新本机资料，已停止恢复。请检查浏览器存储后重新选择备份。'
  return null
}

function refreshRestorePreview(latest: RestoreData, message = ''): void {
  if (!selectedBackup) return
  localData = latest.localData
  if (shoppingOwner !== latest.shoppingOwner || JSON.stringify(shoppingState) !== JSON.stringify(latest.shoppingState)) {
    shoppingOwner = latest.shoppingOwner
    shoppingState = latest.shoppingState
    shoppingIngredientNotes = []
    updateAccountUi()
    renderSettingsSummaries()
  }
  restorePreviewSnapshot = settingsSnapshot()
  restoreConfirmCheck.checked = false
  restoreConfirmButton.disabled = true
  const summary = localBackupSummary(selectedBackup, localData, shoppingState, selectedBackupName)
  restoreSummary.textContent = message ? message + '\n\n' + summary : summary
  restoreSummary.scrollTop = 0
}

function restorePreviewIsCurrent(): boolean {
  const latest = readRestoreData()
  if (!latest) return false
  if (restorePreviewSnapshot === settingsSnapshot() && restorePreviewSnapshot === settingsSnapshot(latest)) return true
  refreshRestorePreview(latest, shoppingOwner !== latest.shoppingOwner
    ? `采购空间已切换，尚未恢复。采购单将写入${latest.shoppingOwner === 'anonymous' ? '游客空间' : '当前账号'}。请再次核对并勾选确认。`
    : '预览后本机资料发生变化，摘要已更新。请再次核对并勾选确认。')
  return false
}

required<HTMLInputElement>('#backup-file').addEventListener('change', async (event) => {
  const input = event.currentTarget
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return
  clearRestorePreview()
  const revision = backupReadEpoch
  const file = input.files[0]
  const status = required<HTMLElement>('#settings-status')
  try {
    if (file.size <= 0) throw new Error('备份文件为空。')
    const parsed = parseLocalBackup(await file.text())
    if (revision !== backupReadEpoch || required<HTMLElement>('#screen-settings').hidden) return
    const latest = readRestoreData()
    if (!latest) return
    selectedBackup = parsed
    selectedBackupName = file.name
    refreshRestorePreview(latest)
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
  void exportFullLocalBackup(required<HTMLElement>('#restore-export-status'))
})
required('#confirm-restore').addEventListener('click', async () => {
  const status = required<HTMLElement>('#settings-status')
  if (!selectedBackup || !restoreConfirmCheck.checked || restorePending) return
  restorePending = true
  restoreConfirmButton.disabled = true
  if (!restorePreviewIsCurrent()) {
    restorePending = false
    return
  }
  const confirmedBackup = selectedBackup
  const previousLocalData = localData
  const previousShoppingState = shoppingState
  try {
    status.textContent = '正在校验并准备餐次照片…'
    const restoredMedia = await stageMealMediaRestore(confirmedBackup, browserMealMediaStore)
    if (selectedBackup !== confirmedBackup || !restorePreviewIsCurrent()) {
      await cleanupMealPhotos(restoredMedia.availablePhotoIds).catch(() => {})
      return
    }
    await commitStagedMealMediaRestore(restoredMedia, mealCommitStore, previousLocalData.cookedMeals, (restoredData) => {
      saveLocalData(restoredData)
      try { saveShoppingState(shoppingOwner, confirmedBackup.shopping) }
      catch (error) {
        try {
          saveLocalData(previousLocalData)
          saveShoppingState(shoppingOwner, previousShoppingState)
        } catch { /* The outer restore handler keeps the original failure visible. */ }
        throw error
      }
    })
    localData = restoredMedia.data
    shoppingState = confirmedBackup.shopping
    shoppingIngredientNotes = []
    applyTheme()
    renderGoals()
    renderHealthToday()
    renderHealthStats()
    lifeUI.afterRestore()
    renderShoppingSelections()
    renderPublicRecipes()
    renderCookSession()
    renderSettingsSummaries()
    renderTodaySummary()
    queueMealPhotoCleanup(previousLocalData.cookedMeals.map(meal => meal.photoId))
    shoppingRequestRevision += 1
    healthUndoEntries = null
    toastNode.hidden = true
    clearRestorePreview()
    status.textContent = restoredMedia.unavailablePhotoIds.length
      ? '已恢复本机资料；' + restoredMedia.unavailablePhotoIds.length + ' 项附件不可用。餐次与当天状态已保留，可重试读取或重新导出含照片备份。'
      : '已整体恢复备份中的目标、健康记录、餐次照片、收藏、计划、习惯、状态短记、提醒、续做、采购工作状态和主题。'
  } catch (error) {
    localData = previousLocalData
    shoppingState = previousShoppingState
    shoppingIngredientNotes = []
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
  } finally {
    restorePending = false
    if (selectedBackup && restoreDialog.open) restoreConfirmButton.disabled = !restoreConfirmCheck.checked
  }
})

const recipeEditor = required<HTMLElement>('#recipe-editor')
const recipeEditorPhoto = required<HTMLElement>('#recipe-editor-photo')
const recipePhotoPanel = required<HTMLElement>('#recipe-photo-panel')
type RecipePhotoDraft = File | 'remove' | null
let recipePhotoDraft: RecipePhotoDraft = null
let recipePhotoSelection: RecipePhotoDraft = null
let recipePhotoPreviewUrl: string | null = null
let recipeEditorSaving = false
const recipeForm = required<HTMLFormElement>('#recipe-form')
const ingredientRows = required<HTMLElement>('#ingredient-rows')
const stepRows = required<HTMLElement>('#step-rows')
const publicRecipesNode = required<HTMLElement>('#public-recipes')
const publicRecipesLoading = required<HTMLElement>('#public-recipes-loading')
const publicRecipesEmpty = required<HTMLElement>('#public-recipes-empty')
const publicRecipesEmptyTitle = required<HTMLElement>('#public-recipes-empty-title')
const publicRecipesEmptyDescription = required<HTMLElement>('#public-recipes-empty-description')
const publicRecipeCount = required<HTMLElement>('#public-recipe-count')
const publicRecipeDetail = required<HTMLElement>('#public-recipe-detail')
const cookPanel = required<HTMLElement>('#cook-panel')
const privateRecipesNode = required<HTMLElement>('#private-recipes')
const privateEmpty = required<HTMLElement>('#private-recipes-empty')
const recipeDeleteDialog = required<HTMLDialogElement>('#recipe-delete-dialog')
let pendingRecipeDeleteId: string | null = null
let selectedPrivateRecipeId: string | null = null
let pendingEditorClose: (() => void) | null = null
let importPreview: ImportedRecipeDraft | null = null
let editorOwner = ''
const privateDetail = required<HTMLElement>('#private-detail')
const privateList = required<HTMLElement>('#private-list')
const privateStart = required<HTMLElement>('#private-start')
const privateSearch = required<HTMLInputElement>('#private-search')
const privateCategory = required<HTMLSelectElement>('#private-category')
const privateTools = required<HTMLElement>('#private-tools')
const recipeLeaveDialog = required<HTMLDialogElement>('#recipe-leave-dialog')
let editorBaseline = ''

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
  const currentRecipe = editingRecipeId ? privateRecipes.find((item) => item.id === editingRecipeId) : null
  recipeEditorPhoto.hidden = false
  required<HTMLElement>('#recipe-editor-photo-copy').textContent = currentRecipe?.photo
    ? '此菜谱已有照片；上传新照片会替换原照片。'
    : '可添加一张 JPEG、PNG 或 WebP 照片（最多 5 MiB）。'
  required<HTMLInputElement>('#recipe-editor-photo-input').value = ''
  recipePhotoDraft = recipePhotoSelection = null
  recipePhotoPanel.hidden = true
  recipeForm.hidden = false
  clearRecipePhotoPreview()
  const sourceNode = required<HTMLElement>('#editor-source')
  sourceNode.hidden = !editingSource
  sourceNode.textContent = editingSource?.url ? `来源：${editingSource.url}` : ''
  const notesNode = required<HTMLElement>('#editor-notes')
  notesNode.hidden = notes.length === 0
  notesNode.textContent = notes.join('\n')
  required<HTMLElement>('#editor-title').textContent = editingRecipeId ? '编辑个人菜谱' : '保存前核对'
  required<HTMLButtonElement>('#recipe-save').textContent = editingRecipeId ? '保存修改' : '确认保存'
  recipeEditor.hidden = false
  editorOwner = currentShoppingOwner()
  editorBaseline = JSON.stringify(readEditorRecipe())
  syncPrivateView()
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
  editorOwner = ''
  recipePhotoDraft = recipePhotoSelection = null
  recipePhotoPanel.hidden = true
  recipeForm.hidden = false
  clearRecipePhotoPreview()
  syncPrivateView()
}

function editorChanged(): boolean {
  return !recipeEditor.hidden && (editorBaseline !== JSON.stringify(readEditorRecipe()) || recipePhotoDraft !== null || (!recipePhotoPanel.hidden && recipePhotoSelection !== recipePhotoDraft))
}

function requestEditorClose(after = () => {}): void {
  if (recipeEditorSaving) { required<HTMLElement>('#recipes-status').textContent = '正在保存，请稍候再离开。'; return }
  if (!editorChanged()) { closeEditor(); after(); return }
  pendingEditorClose = after
  recipeLeaveDialog.returnValue = ''
  recipeLeaveDialog.showModal()
}

recipeLeaveDialog.addEventListener('close', () => {
  const after = pendingEditorClose
  pendingEditorClose = null
  if (recipeLeaveDialog.returnValue === 'discard') { closeEditor(); after?.() }
})
window.addEventListener('beforeunload', (event) => {
  if (editorChanged()) { event.preventDefault(); event.returnValue = true }
})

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
required('#editor-close').addEventListener('click', () => {
  if (!recipePhotoPanel.hidden) closeRecipePhotoPanel()
  else requestEditorClose()
})
required('#private-login').addEventListener('click', () => { authReturnRoute = 'recipes'; authFromMyRecipes = false; go('auth') })
required('#recipe-cancel').addEventListener('click', () => requestEditorClose())
required('#new-recipe').addEventListener('click', () => {
  if (!currentSession()) { recipeTab = 'private'; authReturnRoute = 'recipes'; authFromMyRecipes = false; go('auth'); return }
  setRecipeTab('private')
  editingRecipeId = null
  openEditor()
})

required<HTMLButtonElement>('#private-new-recipe').addEventListener('click', () => {
  if (!currentSession()) { authReturnRoute = 'recipes'; authFromMyRecipes = false; go('auth'); return }
  editingRecipeId = null
  openEditor()
})

function clearRecipePhotoPreview(): void {
  if (recipePhotoPreviewUrl) URL.revokeObjectURL(recipePhotoPreviewUrl)
  recipePhotoPreviewUrl = null
  required<HTMLElement>('#recipe-photo-preview').replaceChildren()
}

function renderRecipePhotoSelection(): void {
  clearRecipePhotoPreview()
  const preview = required<HTMLElement>('#recipe-photo-preview')
  const placeholder = required<HTMLElement>('#recipe-photo-placeholder')
  const currentRecipe = privateRecipes.find(item => item.id === editingRecipeId)
  const storedUrl = editingRecipeId ? photoUrls.get(editingRecipeId) : undefined
  const hasPhoto = recipePhotoSelection instanceof File || (recipePhotoSelection !== 'remove' && Boolean(currentRecipe?.photo))
  let src: string | undefined
  if (recipePhotoSelection instanceof File) {
    recipePhotoPreviewUrl = URL.createObjectURL(recipePhotoSelection)
    src = recipePhotoPreviewUrl
  } else if (recipePhotoSelection !== 'remove' && storedUrl) src = storedUrl
  if (src) {
    const image = node('img')
    image.alt = '所选菜谱照片'
    image.src = src
    preview.append(image)
  }
  preview.hidden = !src
  placeholder.hidden = Boolean(src)
  placeholder.textContent = recipePhotoSelection === 'remove' ? '保存后将移除照片' : hasPhoto ? '现有照片暂时无法预览，可重新选择。' : '还没有照片'
  required<HTMLButtonElement>('#recipe-photo-remove').hidden = !hasPhoto
  const apply = required<HTMLButtonElement>('#recipe-photo-apply')
  apply.disabled = recipePhotoSelection === recipePhotoDraft
  apply.textContent = recipePhotoSelection === 'remove' ? '确认移除照片' : '使用这张照片'
}

function openRecipePhotoPanel(): void {
  recipePhotoSelection = recipePhotoDraft
  recipePhotoPanel.hidden = false
  recipeForm.hidden = true
  required<HTMLElement>('#editor-notes').hidden = true
  required<HTMLElement>('#recipe-photo-status').textContent = ''
  required<HTMLElement>('#editor-title').textContent = '菜谱照片'
  renderRecipePhotoSelection()
  required<HTMLElement>('#editor-title').focus()
}

function closeRecipePhotoPanel(): void {
  recipePhotoSelection = recipePhotoDraft
  recipePhotoPanel.hidden = true
  recipeForm.hidden = false
  required<HTMLElement>('#editor-notes').hidden = !required<HTMLElement>('#editor-notes').textContent
  clearRecipePhotoPreview()
  required<HTMLElement>('#editor-title').textContent = editingRecipeId ? '编辑个人菜谱' : '保存前核对'
  required<HTMLButtonElement>('#recipe-manage-photo').focus()
}

required('#recipe-manage-photo').addEventListener('click', openRecipePhotoPanel)
required('#recipe-photo-cancel').addEventListener('click', closeRecipePhotoPanel)
required('#recipe-photo-remove').addEventListener('click', () => {
  const currentRecipe = privateRecipes.find(item => item.id === editingRecipeId)
  recipePhotoSelection = currentRecipe?.photo ? 'remove' : null
  required<HTMLElement>('#recipe-photo-status').textContent = '照片尚未移除，确认后保存菜谱才会生效。'
  renderRecipePhotoSelection()
})
required('#recipe-photo-apply').addEventListener('click', () => {
  recipePhotoDraft = recipePhotoSelection
  required<HTMLElement>('#recipe-editor-photo-copy').textContent = recipePhotoDraft === 'remove'
    ? '已暂存移除照片，保存菜谱后生效。'
    : recipePhotoDraft instanceof File ? `已选 ${recipePhotoDraft.name}，保存菜谱后上传。` : '照片保持不变。'
  closeRecipePhotoPanel()
})
required<HTMLInputElement>('#recipe-editor-photo-input').addEventListener('change', (event) => {
  const input = event.currentTarget
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return
  const file = input.files[0]
  input.value = ''
  const status = required<HTMLElement>('#recipe-photo-status')
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size <= 0 || file.size > 5 * 1024 * 1024) {
    status.textContent = '请选择大于 0 且不超过 5 MiB 的 JPEG、PNG 或 WebP 照片。'
    return
  }
  recipePhotoSelection = file
  status.textContent = '仅在本页预览，确认并保存菜谱后才会上传。'
  renderRecipePhotoSelection()
})

const privateImportToggle = required<HTMLButtonElement>('#private-import-toggle')
const privateImportForm = required<HTMLFormElement>('#import-form')
privateImportToggle.addEventListener('click', () => {
  if (!currentSession()) { authReturnRoute = 'recipes'; authFromMyRecipes = false; go('auth'); return }
  privateImportForm.hidden = !privateImportForm.hidden
  privateImportToggle.setAttribute('aria-expanded', String(!privateImportForm.hidden))
  if (!privateImportForm.hidden) required<HTMLInputElement>('#import-url').focus()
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
    if (requestEpoch !== activityEpoch || privateImportForm.hidden || privateStart.hidden || routeFromHash() !== 'recipes' || recipeTab !== 'private') return
    importPreview = draft
    syncPrivateView()
    status.textContent = '草稿已读取。请逐项核对，确认保存后才会写入账号。'
  } catch (error) {
    status.textContent = error instanceof ApiError && error.status === 422
      ? '这页没有可读取的菜谱内容。换一个公开网址，或手动新建。'
      : errorMessage(error)
  } finally {
    button.disabled = false
  }
})

recipeForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (!recipeForm.reportValidity()) return
  const status = required<HTMLElement>('#recipes-status')
  if (!currentSession()) {
    if (takeSessionNotice() === 'expired') authExpired = true
    status.textContent = '请先登录，再把确认过的菜谱保存到账号。'
    authReturnRoute = 'recipes'
    authFromMyRecipes = false
    recipeTab = 'private'
    go('auth')
    return
  }
  if (ingredientRows.children.length === 0) {
    status.textContent = '请至少填写一项食材。'
    return
  }
  const button = required<HTMLButtonElement>('#recipe-save')
  const requestEpoch = activityEpoch
  const owner = editorOwner
  if (owner !== currentShoppingOwner()) { status.textContent = '账号已切换，请重新打开菜谱再编辑。'; return }
  recipeEditorSaving = true
  const controls = Array.from(recipeForm.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>('input, select, textarea, button'))
  const disabledBeforeSaving = controls.map(control => control.disabled)
  controls.forEach(control => { control.disabled = true })
  button.disabled = true
  status.textContent = editingRecipeId ? '正在保存修改…' : '正在保存个人菜谱…'
  try {
    const payload = readEditorRecipe()
    let saved: PrivateRecipe | undefined
    if (editingRecipeId) {
      if (editorBaseline !== JSON.stringify(payload)) saved = await updateMyRecipe(editingRecipeId, payload)
    } else {
      try {
        saved = await saveConfirmedRecipe(payload)
      } catch (error) {
        if (error instanceof ApiError && error.status === 409 && error.message.includes('500')) {
          required<HTMLElement>('#private-recipes-limit').hidden = false
          status.textContent = '账号最多保存 500 道个人菜谱。编辑已有菜谱或删除不再需要的菜谱后，可继续添加。'
          return
        }
        throw error
      }
    }
    if (requestEpoch !== activityEpoch) return
    if (saved) {
      editingRecipeId = saved.id
      selectedPrivateRecipeId = saved.id
      privateRecipes = [saved, ...privateRecipes.filter(item => item.id !== saved.id)]
      editorBaseline = JSON.stringify(payload)
      required<HTMLButtonElement>('#recipe-save').textContent = '保存修改'
    }
    if (editingRecipeId && recipePhotoDraft !== null) {
      status.textContent = '菜谱文字已保存，正在提交照片…'
      const updated = recipePhotoDraft === 'remove'
        ? await deleteMyRecipePhoto(editingRecipeId)
        : await uploadMyRecipePhoto(editingRecipeId, recipePhotoDraft)
      if (requestEpoch !== activityEpoch || owner !== currentShoppingOwner()) return
      privateRecipes = privateRecipes.map(item => item.id === updated.id ? updated : item)
      recipePhotoDraft = recipePhotoSelection = null
    }
    toast('个人菜谱已保存。')
    if (importPreview) clearImport()
    closeEditor()
    await loadPrivateRecipes()
  } catch (error) {
    status.textContent = `${errorMessage(error)}${recipePhotoDraft !== null && editorBaseline === JSON.stringify(readEditorRecipe()) ? ' 菜谱文字已保存，照片草稿仍保留。可再次保存重试照片，不会重复创建菜谱。' : ' 已保留本页草稿，可重试。'}`
  } finally {
    recipeEditorSaving = false
    controls.forEach((control, index) => { control.disabled = disabledBeforeSaving[index] })
  }
})

async function ensureCatalog(): Promise<void> {
  if (catalogInstalled) return
  if (catalogPromise) return catalogPromise
  catalogPromise = (async () => {
    catalogLoadError = null
    try {
      const catalog = await readCatalog('backend') as PublicCatalog
      const activeIds = new Set(catalog.recipes.map((recipe) => recipe.id))
      catalogInstalled = true
      catalogRecipes = catalog.recipes
      legacyCatalogRecipes = catalog.legacyRecipes.filter((recipe) => !activeIds.has(recipe.id))
    } catch {
      try {
        const catalog = await readCatalog('local')
        catalogRecipes = catalog.recipes as PublicRecipe[]
        legacyCatalogRecipes = (catalog.legacyRecipes ?? []).filter((recipe) => !catalogRecipes.some((active) => active.id === recipe.id))
        catalogInstalled = true
        catalogLoadError = '在线菜谱暂不可用，当前显示随页面提供的离线版本。'
        const description = document.getElementById('today-feature-description')
        if (description && routeFromHash() === 'today') description.textContent = '同步目录暂不可用，当前使用随页面提供的离线菜谱。'
      } catch (error) {
        catalogRecipes = []
        legacyCatalogRecipes = []
        catalogInstalled = true
        catalogLoadError = `无法读取在线或离线菜谱：${errorMessage(error)}`
      }
    }
    renderPantryChoices()
    renderPublicRecipes()
    renderTodaySummary()
    renderCatalogNotice()
  })()
  try {
    await catalogPromise
  } finally {
    catalogPromise = null
  }
}

// Catalog source notices belong to the public recipes view that is actually visible;
// #recipes-status stays reserved for private-recipe, shopping and local-data copy.
function renderCatalogNotice(): void {
  const notice = required<HTMLElement>('#catalog-status')
  const state = catalogNoticeState(catalogLoadError, catalogRecipes.length + legacyCatalogRecipes.length)
  notice.textContent = state.text
  notice.hidden = state.hidden
  notice.classList.toggle('banner-error', state.tone === 'error')
  notice.classList.toggle('banner-info', state.tone === 'info')
}

function getRecipe(id: string): PublicRecipe | undefined {
  return catalogRecipes.find((recipe) => recipe.id === id) ?? legacyCatalogRecipes.find((recipe) => recipe.id === id)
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

function renderPublicRecipes(): void {
  if (!publicRecipesNode) return
  const matches = discoverPublicRecipes(catalogRecipes, { ...publicRecipeFilters(), ingredients: [...pantryIngredients] })
  const filtered = matches.map((match) => match.recipe)
  renderMealIdeas(filtered)
  const cards = filtered.map((recipe) => {
    const match = matches.find((item) => item.recipe.id === recipe.id)
    const cardContent = publicRecipeCardContent(recipe, match, pantryIngredients.size > 0)
    const card = node('article', 'recipe-card public-recipe-card')
    const body = node('div', 'recipe-card-body')
    const title = node('h3', '', cardContent.title)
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
    body.append(heading, node('p', 'recipe-meta', cardContent.metadata), node('p', 'ingredient-preview', cardContent.ingredientPreview), detail)
    card.append(recipeCover(recipe), body)
    return card
  })
  for (const id of localData.favoriteRecipeIds) {
    const legacy = legacyCatalogRecipes.find((recipe) => recipe.id === id)
    if (!legacy) continue
    const card = node('article', 'recipe-card public-recipe-card legacy-recipe-card')
    const body = node('div', 'recipe-card-body')
    const heading = node('div', 'recipe-card-heading')
    heading.append(node('h3', '', legacy.name), node('span', 'legacy-recipe-mark', '历史收藏'))
    body.append(heading, node('p', 'recipe-meta', `${publicRecipeMeta(legacy)} · 已不在当前菜单`))
    const detail = node('button', 'secondary-button', '查看历史食谱')
    detail.type = 'button'
    detail.dataset.publicAction = 'detail'
    detail.dataset.recipeId = legacy.id
    body.append(detail)
    card.append(recipeCover(legacy), body)
    cards.push(card)
  }
  publicRecipesNode.replaceChildren(...cards)
  const historicalCount = cards.length - filtered.length
  required<HTMLElement>('#public-recipe-count').textContent = `${filtered.length} 道${historicalCount ? ` · 历史收藏 ${historicalCount} 道` : ''}`
  const loading = !publicRecipesLoading.hidden
  if (loading) publicRecipeCount.textContent = '正在读取…'
  publicRecipesEmpty.hidden = loading || cards.length > 0
  if (!loading && cards.length === 0) {
    const emptyState = catalogEmptyState(catalogRecipes.length)
    publicRecipesEmptyTitle.textContent = emptyState.title
    publicRecipesEmptyDescription.textContent = emptyState.description
  }
  if (selectedPublicRecipeId && getRecipe(selectedPublicRecipeId)) renderPublicRecipeDetail(selectedPublicRecipeId)
}

function renderMealIdeas(filtered: PublicRecipe[]): void {
  const today = localDayKey()
  const lastCooked = lastCookedByRecipe(localData.cookedMeals, today)
  const recent = recentRecipes(catalogRecipes, lastCooked)
  const recentRoot = required<HTMLDetailsElement>('#recent-recipes')
  const recentList = required<HTMLElement>('#recent-recipe-list')
  recentRoot.hidden = recent.length === 0
  recentList.replaceChildren(...recent.map(({ recipe, day }) => {
    const row = node('div', 'recent-recipe-row')
    const open = node('button', 'text-button', recipe.name)
    open.type = 'button'
    open.dataset.publicAction = 'detail'
    open.dataset.recipeId = recipe.id
    const date = node('time', 'recent-recipe-day', `上次 ${day}`)
    date.dateTime = day
    row.append(open, date)
    return row
  }))

  const choose = required<HTMLButtonElement>('#suggest-recipe')
  const suggestion = required<HTMLElement>('#recipe-suggestion')
  choose.hidden = filtered.length === 0
  const current = filtered.find(recipe => recipe.id === recommendedRecipeId)
  if (!current) { recommendedRecipeId = null; suggestion.replaceChildren() }
  choose.textContent = current ? '换一道' : '帮我选一道'
  choose.disabled = Boolean(current && filtered.length < 2)
  choose.hidden = filtered.length === 0 || Boolean(current && filtered.length < 2)
  if (!current) return
  const card = node('div', 'recipe-suggestion-card')
  card.append(node('strong', '', current.name), node('span', 'recipe-meta', publicRecipeMeta(current)))
  const detail = node('button', 'text-button', '看详情')
  detail.type = 'button'; detail.dataset.publicAction = 'detail'; detail.dataset.recipeId = current.id
  card.append(detail)
  suggestion.replaceChildren(card)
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
  const recipe = getRecipe(recipeId)
  if (!recipe) {
    selectedPublicRecipeId = null
    publicRecipeDetail.hidden = true
    return
  }
  selectedPublicRecipeId = recipe.id
  if (recipeDetailServingId !== recipe.id) {
    recipeDetailServingId = recipe.id
    recipeDetailServings = recipe.servings
  }
  const title = node('h2', '', recipe.name)
  title.id = 'public-detail-title'
  const close = node('button', 'quiet-button', '收起详情')
  close.type = 'button'
  close.dataset.publicAction = 'close-detail'
  const heading = node('div', 'panel-heading')
  heading.append(title, close)
  const cover = recipeCover(recipe, 'recipe-detail-cover')
  const ingredients = node('ul', 'detail-ingredients')
  const factor = recipeDetailServings / recipe.servings
  ingredients.append(...recipe.ingredients.map((ingredient) => node('li', '', `${ingredient.name} · ${formatRecipeQuantity(ingredient.quantity * factor)} ${ingredient.unit}`)))
  const portion = node('div', 'recipe-detail-portions')
  const portionLabel = node('span', 'health-date', `原方 ${recipe.servings} 人份 · 当前 ${recipeDetailServings} 人份`)
  const decrement = node('button', 'secondary-button', '−')
  decrement.type = 'button'
  decrement.disabled = recipeDetailServings <= 1 || legacyCatalogRecipes.some((item) => item.id === recipe.id)
  decrement.setAttribute('aria-label', `减少${recipe.name}份数`)
  decrement.addEventListener('click', () => {
    recipeDetailServings = Math.max(1, recipeDetailServings - 1)
    renderPublicRecipeDetail(recipe.id)
  })
  const increment = node('button', 'secondary-button', '＋')
  increment.type = 'button'
  increment.disabled = recipeDetailServings >= maxServings || legacyCatalogRecipes.some((item) => item.id === recipe.id)
  increment.setAttribute('aria-label', `增加${recipe.name}份数`)
  increment.addEventListener('click', () => {
    recipeDetailServings = Math.min(maxServings, recipeDetailServings + 1)
    renderPublicRecipeDetail(recipe.id)
  })
  portion.append(portionLabel, decrement, increment)
  const steps = node('ol', 'detail-steps')
  steps.append(...recipe.steps.map((step) => node('li', '', step)))
  const favorite = node('button', 'secondary-button', localData.favoriteRecipeIds.includes(recipe.id) ? '取消收藏' : '收藏菜谱')
  favorite.type = 'button'
  favorite.dataset.publicAction = 'favorite'
  favorite.dataset.recipeId = recipe.id
  const historical = legacyCatalogRecipes.some((item) => item.id === recipe.id)
  const existingCook = localData.life.cooking?.recipeIds.includes(recipe.id) ?? false
  const start = node('button', 'primary-button', historical ? '继续这餐' : '开始做菜')
  start.type = 'button'
  start.dataset.publicAction = historical && existingCook ? 'resume-cooking' : 'start-cook'
  start.dataset.recipeId = recipe.id
  start.disabled = historical && !existingCook
  if (historical) start.title = '历史菜谱只用于打开已有烹饪进度，不支持新建烹饪会话。'
  const actions = node('div', 'recipe-actions')
  const addToMeal = node('button', 'secondary-button', historical ? '历史菜谱不能用于新采购' : '加入本餐采购')
  addToMeal.type = 'button'; addToMeal.dataset.publicAction = 'add-to-meal'; addToMeal.dataset.recipeId = recipe.id
  addToMeal.disabled = historical
  if (historical) addToMeal.title = '历史菜谱可以继续查看或完成既有烹饪进度，不能加入新清单。'
  actions.append(addToMeal, start, favorite)
  const recipeNotes = node('section', 'recipe-ingredient-notes')
  recipeNotes.append(node('h3', '', '原方补充用量'))
  const noteList = node('ul')
  const supplementalNotes = [...(recipe.ingredientNotes ?? []), ...(recipe.extraIngredientNames ?? []).map((name) => `${name}（原方补充食材，采购时请一并确认）`)]
  noteList.append(...(supplementalNotes.length ? supplementalNotes : ['此菜谱暂无原方补充用量。']).map((text) => node('li', '', text)))
  if (recipe.sourceUrl) {
    const sourceLink = node('a', 'source-recipe-link', '查看原方')
    sourceLink.href = recipe.sourceUrl
    sourceLink.target = '_blank'
    sourceLink.rel = 'noopener noreferrer'
    recipeNotes.append(sourceLink)
  }
  recipeNotes.append(noteList)
  publicRecipeDetail.replaceChildren(heading, cover, node('p', 'recipe-meta', `${recipe.category} · ${publicRecipeMeta(recipe)}${historical ? ' · 历史菜谱' : ''}`), portion, actions,
    node('h3', '', '所需食材'), ingredients, recipeNotes, node('h3', '', '烹饪步骤'), steps)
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
  return ids.map((id) => getRecipe(id)).filter((recipe): recipe is PublicRecipe => Boolean(recipe))
}

function startCooking(recipeIds: string[]): void {
  const ids = [...new Set(recipeIds)]
  if (!ids.length || ids.some((id) => !getRecipe(id))) return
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
  const historicalCooking = session.recipeIds.some((id) => legacyCatalogRecipes.some((recipe) => recipe.id === id))
  cookPanel.hidden = false
  const complete = required<HTMLElement>('#cook-complete')
  const historicalNotice = cookPanel.querySelector<HTMLElement>('.historical-cook-note')
  if (historicalCooking && !historicalNotice) {
    const notice = node('p', 'historical-cook-note', '这餐沿用已保存的历史菜谱，只用于完成当前烹饪记录。')
    required<HTMLElement>('#cook-progress').after(notice)
  } else if (!historicalCooking) historicalNotice?.remove()
  document.querySelectorAll<HTMLButtonElement>('[data-cook-meal]').forEach((button) => {
    button.disabled = historicalCooking
    if (historicalCooking) button.title = '历史菜谱不支持创建新的自炊餐次记录。'
    else button.removeAttribute('title')
  })
  const step = required<HTMLElement>('#cook-step')
  const previous = required<HTMLButtonElement>('#cook-previous')
  const next = required<HTMLButtonElement>('#cook-next')
  const progress = required<HTMLElement>('#cook-progress')
  const track = required<HTMLProgressElement>('#cooking-track')
  track.max = count
  track.value = isComplete ? count : Math.min(count, session.step + 1)
  track.setAttribute('aria-valuetext', isComplete ? `共 ${count} 步，已完成` : `第 ${session.step + 1} 步，共 ${count} 步`)
  track.setAttribute('aria-valuenow', String(track.value))
  track.setAttribute('aria-valuemin', '0')
  track.setAttribute('aria-valuemax', String(count))
  progress.textContent = `${session.recipeIds.map((id) => getRecipe(id)?.name ?? id).join('、')} · ${isComplete ? '步骤已完成' : `整餐第 ${session.step + 1} / ${count} 步${position ? ` · ${position.recipe.name}第 ${position.localStep + 1} 步` : ''}`}`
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
  if (session && session.phase !== 'recorded') resume.textContent = `${session.phase === 'complete' ? '完成并记餐' : '继续这餐'} · ${session.recipeIds.map((id) => getRecipe(id)?.name ?? id).join('、')}`
}

function exitCooking(): void {
  cookingPaused = true
  cookPanel.hidden = true
  renderResumeCooking()
}

function setRecipeTab(tab: 'public' | 'private'): void {
  required<HTMLElement>('#new-recipe').hidden = tab === 'private'
  recipeTab = tab
  required<HTMLElement>('#public-recipes-panel').hidden = tab !== 'public'
  required<HTMLElement>('#private-recipes-panel').hidden = tab !== 'private'
  required<HTMLButtonElement>('#public-recipes-tab').setAttribute('aria-selected', String(tab === 'public'))
  required<HTMLButtonElement>('#private-recipes-tab').setAttribute('aria-selected', String(tab === 'private'))
  required<HTMLButtonElement>('#public-recipes-tab').tabIndex = tab === 'public' ? 0 : -1
  required<HTMLButtonElement>('#private-recipes-tab').tabIndex = tab === 'private' ? 0 : -1
  if (tab === 'public') renderPublicRecipes()
}

required('#public-recipes-tab').addEventListener('click', () => requestEditorClose(() => setRecipeTab('public')))
required('#private-recipes-tab').addEventListener('click', () => requestEditorClose(() => {
  setRecipeTab('private')
  void loadPrivateRecipes()
}))
for (const [tab, target] of [['public', '#public-recipes-tab'], ['private', '#private-recipes-tab']] as const) {
  required<HTMLButtonElement>(target).addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    const nextTab = event.key === 'Home' ? 'public' : event.key === 'End' ? 'private' : tab === 'public' ? 'private' : 'public'
    requestEditorClose(() => {
      setRecipeTab(nextTab)
      required<HTMLButtonElement>(nextTab === 'public' ? '#public-recipes-tab' : '#private-recipes-tab').focus()
      if (nextTab === 'private') void loadPrivateRecipes()
    })
  })
}
required('#pantry-clear').addEventListener('click', () => { pantryIngredients.clear(); renderPantryChoices(); renderPublicRecipes() })
for (const selector of ['#public-recipe-search', '#public-recipe-difficulty', '#public-recipe-meal-slot', '#public-recipe-max-minutes']) {
  required(selector).addEventListener('input', renderPublicRecipes)
  required(selector).addEventListener('change', renderPublicRecipes)
}
required<HTMLButtonElement>('#suggest-recipe').addEventListener('click', () => {
  const filtered = discoverPublicRecipes(catalogRecipes, { ...publicRecipeFilters(), ingredients: [...pantryIngredients] })
    .map(match => match.recipe)
  recommendedRecipeId = pickRecipe(filtered, lastCookedByRecipe(localData.cookedMeals, localDayKey()), localDayKey(), recommendedRecipeId ?? undefined)?.id ?? null
  renderMealIdeas(filtered)
})
required<HTMLButtonElement>('#shopping-share').addEventListener('click', async (event) => {
  const button = event.currentTarget as HTMLButtonElement
  const listText = pendingListTextForDisplay()
  if (!listText || shoppingState.dirty || button.disabled) return
  button.disabled = true
  try {
    const result = await shareText('待买清单', listText)
    if (result === 'shared') toast('已打开系统分享')
    else if (result === 'copied') toast('待买清单已复制')
  } catch (error) { shoppingStatus.textContent = errorMessage(error) }
  finally { button.disabled = false }
})
required<HTMLElement>('.recipe-shortcuts').addEventListener('click', (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest<HTMLButtonElement>('[data-public-action="detail"]')
  if (button?.dataset.recipeId) renderPublicRecipeDetail(button.dataset.recipeId)
})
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
  if (button.dataset.publicAction === 'resume-cooking' && recipeId) { cookingPaused = false; setRecipeTab('public'); go('recipes'); renderCookSession() }
  if (button.dataset.publicAction === 'add-to-meal' && recipeId) {
    const selected = shoppingState.publicSelections.some((selection) => selection.recipeId === recipeId)
    const recipe = getRecipe(recipeId)
    if (!recipe || legacyCatalogRecipes.some((item) => item.id === recipe.id)) return
    const next: ShoppingState = { ...shoppingState,
      publicSelections: selected
        ? shoppingState.publicSelections.map((selection) => selection.recipeId === recipeId ? { ...selection, servings: recipeDetailServings } : selection)
        : [...shoppingState.publicSelections, { recipeId, servings: recipeDetailServings }], dirty: true }
    try {
      saveShoppingState(shoppingOwner, next)
      shoppingState = next
      shoppingIngredientNotes = []
      shoppingRequestRevision++
      go('shopping')
    }
    catch (error) { toast(errorMessage(error)) }
  }
  if (button.dataset.publicAction === 'close-detail') {
    selectedPublicRecipeId = null
    publicRecipeDetail.hidden = true
  }
})
required('#cook-exit').addEventListener('click', () => {
  mealPhotoSelectionRevisions.set('cook-meal', (mealPhotoSelectionRevisions.get('cook-meal') ?? 0) + 1)
  queueMealPhotoCleanup([cookMealPhoto?.photoId])
  cookMealPhoto = null
  showMealPhotoPreview('cook-meal', undefined)
  exitCooking()
})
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
    const mealSlot = button.dataset.cookMeal as CookedMealSlot | undefined
    if (!session || !mealSlot || session.phase !== 'complete') return
    required<HTMLInputElement>('#cook-meal-slot').value = mealSlot
    required<HTMLElement>('#cook-status').textContent = ''
    const review = required<HTMLFormElement>('#cook-meal-review-form')
    review.hidden = false
    required<HTMLInputElement>('#cook-actual-minutes').value = ''
    required<HTMLSelectElement>('#cook-rating').value = ''
    required<HTMLInputElement>('#cook-actual-minutes').focus()
  })
})

required<HTMLFormElement>('#cook-meal-review-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const submitter = (event as SubmitEvent).submitter
    const skipReview = submitter instanceof HTMLButtonElement && submitter.dataset.skipCookReview === 'true'
    if (skipReview) {
      required<HTMLInputElement>('#cook-actual-minutes').value = ''
      required<HTMLSelectElement>('#cook-rating').value = ''
    }
    const session = localData.life.cooking
    const recipes = selectedCookingRecipes()
    const mealSlot = required<HTMLInputElement>('#cook-meal-slot').value as CookedMealSlot
    const actualMinutesInput = required<HTMLInputElement>('#cook-actual-minutes')
    const actualMinutesText = actualMinutesInput.value.trim()
    const actualMinutes = actualMinutesText ? Number(actualMinutesText) : undefined
    const ratingText = required<HTMLSelectElement>('#cook-rating').value
    const rating = ratingText ? Number(ratingText) : undefined
    if (!session || !recipes.length || !['breakfast', 'lunch', 'dinner'].includes(mealSlot) || session.phase !== 'complete') return
    if (actualMinutesText && (!/^\d+$/.test(actualMinutesText) || !Number.isSafeInteger(actualMinutes) || (actualMinutes ?? 0) <= 0)) {
      required<HTMLElement>('#cook-status').textContent = '实际用时须为正整数分钟，或留空不记录。'
      required<HTMLInputElement>('#cook-actual-minutes').focus()
      return
    }
    if (rating !== undefined && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
      required<HTMLElement>('#cook-status').textContent = '口味评分请选择 1–5 分，或选择不评分。'
      required<HTMLSelectElement>('#cook-rating').focus()
      return
    }
    const previous = localData
    const form = event.currentTarget as HTMLFormElement
    const submit = form.querySelector<HTMLButtonElement>('button.primary-button')
    if (submit?.disabled) return
    if (submit) submit.disabled = true
    try {
      const next: LocalAppData = {
        ...localData,
        cookedMeals: saveCookedMeal(localData.cookedMeals, {
          day: session.day, mealSlot, recipeId: recipes[0].id, recipeName: recipes.map((recipe) => recipe.name).join('、'),
          sessionId: session.id, recipeIds: session.recipeIds,
          ...(cookMealPhoto ? { photoId: cookMealPhoto.photoId, photoMime: cookMealPhoto.photoMime } : {}),
          ...(actualMinutes !== undefined ? { actualMinutes } : {}),
          ...(rating !== undefined ? { rating } : {}),
        }),
        life: { ...localData.life, cooking: null },
      }
      if (cookMealPhoto) await commitStoredMealPhoto(mealCommitStore, cookMealPhoto, () => saveLocalData(next), previous.cookedMeals)
      else saveLocalData(next)
      localData = next
      cookMealPhoto = null
      showMealPhotoPreview('cook-meal', undefined)
      const returnToToday = window.confirm(`已完成${mealSlotLabel(mealSlot)} · ${recipes.map((recipe) => recipe.name).join('、')}。要回到今日看看安排吗？`)
      cookingPaused = true
      cookPanel.hidden = true
      required<HTMLFormElement>('#cook-meal-review-form').hidden = true
      renderHealthToday()
      renderHealthStats()
      toast(`已记下 · ${mealSlotLabel(mealSlot)}`)
      renderTodaySummary()
      if (returnToToday) go('today')
      else renderCookSession()
    } catch (error) {
      localData = previous
      required<HTMLElement>('#cook-status').textContent = errorMessage(error)
    } finally {
      if (submit) submit.disabled = false
    }
})

required<HTMLButtonElement>('#resume-cooking').addEventListener('click', () => {
  cookingPaused = false
  setRecipeTab('public')
  go('recipes')
  renderCookSession()
  cookPanel.scrollIntoView({ behavior: 'smooth', block: 'start' })
})

required<HTMLButtonElement>('#today-feature-action').addEventListener('click', () => {
  const button = required<HTMLButtonElement>('#today-feature-action')
  if (button.dataset.openCooking !== 'true') return
  const cooking = localData.life.cooking
  if (!cooking || cooking.phase === 'recorded') return
  cookingPaused = false
  setRecipeTab('public')
})

async function loadPrivateRecipes(
  statusTarget: HTMLElement = required<HTMLElement>('#recipes-status'),
): Promise<boolean> {
  const epoch = ++privateLoadEpoch
  const loading = required<HTMLElement>('#private-recipes-loading')
  const failure = required<HTMLElement>('#private-recipes-error')
  const limit = required<HTMLElement>('#private-recipes-limit')
  loading.hidden = false
  failure.hidden = true
  if (statusTarget === required<HTMLElement>('#recipes-status')) statusTarget.textContent = ''
  if (!currentSession()) {
    loading.hidden = true
    limit.hidden = true
    privateRecipes = []
    renderPrivateRecipes()
    renderShoppingSelections()
    return true
  }
  renderPrivateRecipes()
  try {
    const recipes = await listMyRecipes()
    if (epoch !== privateLoadEpoch) return false
    privateRecipes = recipes
    loading.hidden = true
    failure.hidden = true
    limit.hidden = true
    statusTarget.textContent = ''
    renderPrivateRecipes()
    renderShoppingSelections()
    if (recipes.length >= 500) statusTarget.textContent = '账号已保存 500 道个人菜谱，达到当前数量上限。'
    return true
  } catch (error) {
    if (epoch !== privateLoadEpoch) return false
    loading.hidden = true
    failure.hidden = false
    required<HTMLElement>('#private-recipes-error-copy').textContent = error instanceof ApiConnectionError || !navigator.onLine
      ? '当前无法连接服务。检查网络或服务地址后重试；本机生活记录仍可使用。'
      : '服务暂时无法读取个人菜谱，请稍后重试。本机生活记录仍可使用。'
    renderShoppingSelections()
    renderPrivateRecipes()
    statusTarget.textContent = error instanceof ApiError && error.status >= 500
      ? '服务暂时无法读取个人菜谱，请稍后重试。'
      : errorMessage(error)
    return false
  }
}

async function loadRecipeData(): Promise<void> {
  if (!catalogInstalled) {
    publicRecipesLoading.hidden = false
    publicRecipesEmpty.hidden = true
    publicRecipeCount.textContent = '正在读取…'
  }
  try {
    await ensureCatalog()
    publicRecipesLoading.hidden = true
    renderCatalogNotice()
    setRecipeTab(recipeTab)
    renderCookSession()
    if (recipeTab === 'private') await loadPrivateRecipes()
  } catch (error) {
    publicRecipesLoading.hidden = true
    required<HTMLElement>('#recipes-status').textContent = errorMessage(error)
  }
}

function recipeMeta(recipe: RecipeWriteInput): string {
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
    placeholder.classList.add('photo-load-error')
  } finally {
    if (selectedPrivateRecipeId === recipe.id && image.isConnected && !privateDetail.hidden) {
      const photo = image.parentElement
      if (photo) privateDetail.querySelector('.recipe-photo')?.replaceWith(photo.cloneNode(true))
    }
  }
}

function recipeAction(label: string, action: string, recipeId: string, danger = false): HTMLButtonElement {
  const button = node('button', danger ? 'danger-action' : '', label)
  button.type = 'button'
  button.dataset.action = action
  button.dataset.recipeId = recipeId
  return button
}

function clearImport(): void {
  importPreview = null
  privateImportForm.hidden = true
  privateImportForm.reset()
  privateImportToggle.setAttribute('aria-expanded', 'false')
}

function syncPrivateView(): void {
  const saved = privateRecipes.find(item => item.id === selectedPrivateRecipeId)
  const recipe = importPreview ?? saved
  privateList.hidden = privateStart.hidden = !recipeEditor.hidden || Boolean(recipe)
  privateDetail.hidden = !recipeEditor.hidden || !recipe
  privateDetail.replaceChildren()
  if (!recipe || privateDetail.hidden) return
  const back = recipeAction(importPreview ? '修改网址' : '返回我的菜谱', 'back', '')
  back.className = 'text-button'
  back.onclick = () => {
    const preview = Boolean(importPreview)
    selectedPrivateRecipeId = null
    importPreview = null
    required<HTMLElement>('#recipes-status').textContent = ''
    syncPrivateView()
    if (preview) required<HTMLInputElement>('#import-url').focus()
    else privateSearch.focus()
  }
  const title = node('h2', '', recipe.name)
  title.id = 'private-title'
  const difficulty = recipe.difficulty ? {easy:'简单',medium:'适中',hard:'较难'}[recipe.difficulty] : '难度未填写'
  privateDetail.append(back, title, node('p','recipe-meta', recipeMeta(recipe)),
    node('p','recipe-meta', `${recipe.mealSlots.map(mealSlotLabel).join('、') || '餐次未填写'} · ${difficulty}`))
  if (saved) {
    const card = Array.from(privateRecipesNode.children)[privateRecipes.indexOf(saved)]
    const cover = card?.querySelector('.recipe-photo')
    if (cover) privateDetail.append(cover.cloneNode(true))
  }
  if (recipe.source?.url && /^https?:\/\//i.test(recipe.source.url)) {
    const link = node('a', '', `来源 · ${recipe.source.site || '公开网页'} · ${recipe.source.title || recipe.source.url}`)
    link.href = recipe.source.url
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    privateDetail.append(link)
  } else privateDetail.append(node('p','recipe-meta','自己整理的做法'))
  if (importPreview) privateDetail.append(node('p','private-lead', ['尚未保存，请核对菜名、份数和用量。',importPreview.servingsText,...importPreview.notes,...importPreview.pendingFields].join(' ')))
  privateDetail.append(node('h3','','食材'))
  for (const item of recipe.ingredients) {
    const row = node('div','private-ingredient')
    const amount = item.pending ? `${item.raw || '用量'} · 待确认` : item.quantity === null ? '用量未填写' : `${item.quantity} ${item.unit || '单位未填写'}`
    row.append(node('span','',item.name),node('span','',amount))
    privateDetail.append(row)
  }
  const block = privateShoppingBlock(recipe)
  if (block) privateDetail.append(node('p','private-warning',`${block}，暂不可采购。可在编辑时补齐。`))
  privateDetail.append(node('h3','','做法'))
  const steps = node('ol')
  for (const step of recipe.steps) steps.append(node('li','', [step.section,step.text].filter(Boolean).join(' · ')))
  privateDetail.append(recipe.steps.length ? steps : node('p','recipe-meta','做法还未填写。'))
  const actions = node('div','recipe-actions')
  if (saved) {
    actions.append(recipeAction('编辑菜谱','edit',saved.id),recipeAction('分享文本','share',saved.id))
    actions.append(recipeAction('管理照片','manage-photo',saved.id))
    actions.append(recipeAction('删除菜谱','delete',saved.id,true))
  } else if (importPreview) {
    const draft = importPreview
    const edit = recipeAction('编辑并补充信息','edit-draft','')
    edit.onclick = () => openEditor(draft,[...draft.notes,...draft.pendingFields])
    const save = recipeAction('确认保存','confirm-import','')
    save.onclick = async () => {
      save.disabled = edit.disabled = back.disabled = true
      try {
        const result = await saveConfirmedRecipe(draft)
        if (draft !== importPreview) return
        clearImport()
        selectedPrivateRecipeId = result.id
        toast('个人菜谱已保存。')
        await loadPrivateRecipes()
      } catch (error) { required<HTMLElement>('#recipes-status').textContent = errorMessage(error) }
      finally { save.disabled = edit.disabled = back.disabled = false }
    }
    actions.append(edit,save)
  }
  privateDetail.append(actions)
}

function filterPrivateRecipes(): void {
  const query = privateSearch.value.trim().toLowerCase()
  const category = privateCategory.value
  let count = 0
  Array.from(privateRecipesNode.children).forEach((card,index) => {
    const recipe = privateRecipes[index]
    const show = (!category || recipe.category === category) && recipe.name.toLowerCase().includes(query)
    card.toggleAttribute('hidden', !show)
    if (show) count++
  })
  required<HTMLElement>('#private-recipe-count').textContent = `${count} 道`
  required<HTMLElement>('#private-no-match').hidden = privateTools.hidden || count > 0
}
privateSearch.oninput = privateCategory.onchange = filterPrivateRecipes
required('#private-clear').addEventListener('click', () => {
  privateSearch.value = privateCategory.value = ''
  filterPrivateRecipes()
  privateSearch.focus()
})

function renderPrivateRecipes(): void {
  clearPhotoUrls()
  privateRecipesNode.replaceChildren()
  const signedIn = Boolean(currentSession())
  if (!signedIn && takeSessionNotice() === 'expired') authExpired = true
  const failed = !required<HTMLElement>('#private-recipes-error').hidden
  const loading = !required<HTMLElement>('#private-recipes-loading').hidden
  privateRecipesNode.hidden = failed || loading || !signedIn
  if ((!signedIn && !authExpired) || (signedIn && editorOwner && editorOwner !== currentShoppingOwner())) {
    selectedPrivateRecipeId = null
    clearImport()
    closeEditor()
    privateSearch.value = ''
  }
  privateTools.hidden = privateRecipesNode.hidden || !privateRecipes.length
  const category = privateCategory.value
  const categories = [...new Set(privateRecipes.map(item => item.category).filter((name): name is string => Boolean(name)))]
  privateCategory.replaceChildren(new Option('全部分类',''), ...categories.map(name => new Option(name,name)))
  if (categories.includes(category)) privateCategory.value = category
  required<HTMLElement>('#private-recipe-count').textContent = `${privateRecipes.length} 道`
  privateEmpty.hidden = privateRecipes.length > 0 || failed || loading
  required<HTMLElement>('#private-login').hidden = signedIn
  const atRecipeLimit = privateRecipes.length >= 500
  required<HTMLElement>('#private-new-recipe').hidden = !signedIn || failed || loading || atRecipeLimit
  privateImportToggle.hidden = !signedIn || failed || loading || atRecipeLimit
  required<HTMLElement>('.private-list-heading').hidden = !signedIn || failed || loading
  required<HTMLElement>('#private-recipes-limit').hidden = !signedIn || failed || loading || !atRecipeLimit
  if (atRecipeLimit) required<HTMLElement>('#private-recipes-limit').querySelector('p')!.textContent = '每个账号最多保存 500 道。现有菜谱仍可查看、编辑或删除。'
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
    const block = privateShoppingBlock(recipe)
    if (block) body.append(node('small','private-warning',block))
    const open = recipeAction('查看详情','detail',recipe.id)
    open.setAttribute('aria-label',`查看${recipe.name}`)
    open.className = 'text-button private-open'
    open.onclick = () => {
      selectedPrivateRecipeId = recipe.id
      syncPrivateView()
      required<HTMLButtonElement>('button',privateDetail).focus()
    }
    card.append(photo, body, open)
    privateRecipesNode.append(card)
    if (recipe.photo) void attachRecipePhoto(recipe, image, placeholder, epoch)
  }
  filterPrivateRecipes()
  syncPrivateView()
}

privateDetail.addEventListener('click', async (event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  const button = target.closest<HTMLButtonElement>('button[data-action]')
  const recipe = privateRecipes.find((item) => item.id === button?.dataset.recipeId)
  if (!button || !recipe) return
  if (button.dataset.action === 'delete') {
    pendingRecipeDeleteId = recipe.id
    required<HTMLElement>('#recipe-delete-copy').textContent = `“${recipe.name}”及其照片会从当前账号移除。已经记录的生活数据不受影响，此操作无法撤销。`
    required<HTMLElement>('#recipe-delete-status').textContent = ''
    recipeDeleteDialog.showModal()
    return
  }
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
    } else if (button.dataset.action === 'manage-photo') {
      editingRecipeId = recipe.id
      openEditor(recipe)
      openRecipePhotoPanel()
    }
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    button.disabled = false
  }
})

required<HTMLButtonElement>('#recipe-delete-cancel').addEventListener('click', () => {
  pendingRecipeDeleteId = null
  recipeDeleteDialog.close()
})
required<HTMLButtonElement>('#recipe-delete-confirm').addEventListener('click', async () => {
  const recipeId = pendingRecipeDeleteId
  if (!recipeId) return
  const confirmButton = required<HTMLButtonElement>('#recipe-delete-confirm')
  const status = required<HTMLElement>('#recipe-delete-status')
  confirmButton.disabled = true
  status.textContent = '正在删除个人菜谱…'
  try {
    await deleteMyRecipe(recipeId)
    selectedPrivateRecipeId = null
    recipeDeleteDialog.close()
    pendingRecipeDeleteId = null
    required<HTMLElement>('#recipes-status').textContent = '个人菜谱已删除。'
    await loadPrivateRecipes()
  } catch (error) {
    status.textContent = errorMessage(error)
  } finally {
    confirmButton.disabled = false
  }
})
recipeDeleteDialog.addEventListener('close', () => { pendingRecipeDeleteId = null })

required<HTMLButtonElement>('#private-recipes-retry').addEventListener('click', () => {
  void loadPrivateRecipes()
})

window.addEventListener('offline', () => {
  if (routeFromHash() !== 'recipes' || recipeTab !== 'private' || !currentSession()) return
  required<HTMLElement>('#private-recipes-error').hidden = false
  required<HTMLElement>('#private-recipes-loading').hidden = true
  required<HTMLElement>('#private-recipes-error-copy').textContent = '当前处于离线状态。恢复网络后重新读取；本机生活记录仍可使用。'
  renderPrivateRecipes()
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
  shoppingIngredientNotes = []
}

function renderShoppingResult(): void {
  const pendingItems = shoppingState.items.filter((item) => !shoppingState.boughtKeys.includes(shoppingItemKey(item)))
  const boughtItems = shoppingState.items.filter((item) => shoppingState.boughtKeys.includes(shoppingItemKey(item)))
  const selectedLegacy = shoppingState.publicSelections.filter((selection) => legacyCatalogRecipes.some((recipe) => recipe.id === selection.recipeId))
  const effectiveItems = [...shoppingState.items]
  for (const selection of selectedLegacy) {
    const recipe = getRecipe(selection.recipeId)
    if (!recipe) continue
    for (const name of recipe.extraIngredientNames ?? []) {
      const item = { name, quantity: selection.servings / recipe.servings, unit: '项' }
      if (!effectiveItems.some((existing) => existing.name === item.name && existing.unit === item.unit)) effectiveItems.push(item)
    }
  }
  const effectivePending = effectiveItems.filter((item) => !shoppingState.boughtKeys.includes(shoppingItemKey(item)))
  const effectiveBought = effectiveItems.filter((item) => shoppingState.boughtKeys.includes(shoppingItemKey(item)))
  const effectiveCount = effectiveItems.length
  const count = shoppingState.items.length
  const progress = required<HTMLOutputElement>('#shopping-progress')
  const pendingTitle = required<HTMLElement>('#shopping-pending-title')
  const boughtTitle = required<HTMLElement>('#shopping-bought-title')
  const buyAll = required<HTMLButtonElement>('#shopping-buy-all')
  const sharePending = required<HTMLButtonElement>('#shopping-share')
  const boughtList = required<HTMLUListElement>('#shopping-bought-items')
  const startCooking = required<HTMLButtonElement>('#shopping-start-cooking')
  const hasPrivate = shoppingState.privateSelections.length > 0
  const sources = required<HTMLElement>('#shopping-sources')
  const sourceNames = [
    ...shoppingState.publicSelections.map((selection) => getRecipe(selection.recipeId)?.name),
    ...shoppingState.privateSelections.map((selection) => privateRecipes.find((recipe) => recipe.id === selection.recipeId)?.name),
  ].filter((name): name is string => Boolean(name))
  const sourcePills = sourceNames.map((name) => node('span', '', name))
  const ingredientNotes = shoppingNotesForDisplay()
  for (const note of ingredientNotes) sourcePills.push(node('span', '', `${note.name} · 原方 ${note.baseServings} 份`))
  sources.replaceChildren(...sourcePills)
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
  if (effectivePending.some((item) => !shoppingState.items.some((existing) => existing.name === item.name && existing.unit === item.unit))) {
    const supplemental = effectivePending.filter((item) => !shoppingState.items.some((existing) => existing.name === item.name && existing.unit === item.unit))
    const rows = supplemental.map((item) => {
      const row = node('li', 'shopping-note-row')
      row.append(node('span', 'shopping-note-mark', '原'), node('span', 'shopping-note-copy', `${item.name} · 原方补充`))
      return row
    })
    shoppingItems.append(...rows)
  }
  if (selectedLegacy.length) {
    const annotation = node('p', 'legacy-shopping-note', '这是历史菜谱采购；清单计算仍按当前精确用量，补充食材显示原方名称。')
    shoppingItems.prepend(annotation)
  }
  if (ingredientNotes.length) {
    const notesRoot = node('section', 'shopping-ingredient-notes')
    const toggle = node('button', 'text-button', '原方范围、可选与补充食材')
    toggle.type = 'button'
    toggle.setAttribute('aria-expanded', 'false')
    const details = node('ul', 'shopping-notes-list')
    details.hidden = true
    toggle.addEventListener('click', () => {
      const expanded = toggle.getAttribute('aria-expanded') === 'true'
      toggle.setAttribute('aria-expanded', String(!expanded))
      toggle.textContent = expanded ? '原方范围、可选与补充食材' : '收起原方补充用量'
      details.hidden = expanded
    })
    details.append(...ingredientNotes.flatMap((note) => note.notes.map((text) => {
      const row = node('li')
      row.append(node('strong', '', `${note.name} · 原方 ${note.baseServings} 份`), node('span', '', `${text}（当前 ${note.servings} 份）`))
      return row
    })))
    notesRoot.append(toggle, details)
    shoppingItems.append(notesRoot)
  }
  const displayCount = effectiveCount
  const displayBought = effectiveBought.length
  const displayPending = effectivePending.length
  required<HTMLElement>('#shopping-item-count').textContent = `${displayCount} 项`
  progress.textContent = displayCount
    ? `已买 ${displayBought}/${displayCount}${displayPending ? ` · 还差 ${displayPending} 样` : ' · 已备齐'}`
    : '还没有清单'
  const track = required<HTMLProgressElement>('#shopping-track')
  track.hidden = count === 0
  track.max = Math.max(1, displayCount)
  track.value = displayBought
  track.setAttribute('aria-valuetext', `已买 ${displayBought} 项，共 ${displayCount} 项`)
  track.setAttribute('aria-valuenow', String(displayBought))
  track.setAttribute('aria-valuemax', String(displayCount))
  pendingTitle.textContent = `待买 ${displayPending}`
  pendingTitle.hidden = displayCount === 0 || displayPending === 0
  const shareTextValue = pendingListTextForDisplay()
  sharePending.hidden = !shareTextValue || shoppingState.dirty
  sharePending.disabled = !shareTextValue || shoppingState.dirty
  boughtTitle.textContent = `已买 ${displayBought}`
  boughtTitle.hidden = displayBought === 0
  buyAll.hidden = displayPending === 0
  shoppingEmpty.hidden = effectiveCount > 0
  shoppingEmpty.textContent = effectiveCount ? '' : '所选菜谱没有可采购的食材。'
}

function pendingListTextForDisplay(): string {
  const selectedLegacy = shoppingState.publicSelections.filter(selection =>
    legacyCatalogRecipes.some(recipe => recipe.id === selection.recipeId))
  const additional = selectedLegacy.flatMap(selection => {
    const recipe = getRecipe(selection.recipeId)
    if (!recipe) return []
    return (recipe.extraIngredientNames ?? []).map(name => ({
      name, quantity: selection.servings / recipe.servings, unit: '项',
    }))
  })
  return pendingListText(shoppingState, additional)
}

function shoppingNotesForDisplay(): ShoppingIngredientNote[] {
  if (shoppingIngredientNotes.length) return shoppingIngredientNotes
  return shoppingNotesFromSelections(shoppingState.publicSelections, catalogRecipes.concat(legacyCatalogRecipes))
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
      shoppingIngredientNotes = []
      persistShoppingState()
      renderShoppingResult()
      renderTodaySummary()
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
  blocked = '',
): HTMLElement {
  const canPurchase = !blocked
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
      : `${blocked}，暂不可采购`),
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
  for (const selection of shoppingState.publicSelections) {
    const recipe = getRecipe(selection.recipeId)
    if (!recipe || catalogRecipes.some((active) => active.id === recipe.id)) continue
    publicRows.push(selectionRow('public', recipe.id, `${recipe.name} · 历史菜谱`, recipe.ingredients.map((ingredient) => ingredient.name)))
  }
  const legacyRows = legacyCatalogRecipes
    .filter((recipe) => !shoppingState.publicSelections.some((selection) => selection.recipeId === recipe.id))
    .filter((recipe) => recipe.name || localData.favoriteRecipeIds.includes(recipe.id))
    .map((recipe) => selectionRow('public', recipe.id, `${recipe.name} · 历史菜谱`, recipe.ingredients.map((ingredient) => ingredient.name)))
  appendSelectionGroup('公共菜谱', publicRows, '公共菜谱暂不可用。')
  if (legacyRows.length) {
    const legacyGroup = node('details', 'legacy-shopping-picker')
    const summary = node('summary', '', '历史菜谱（仅回看或再次采购）')
    const legacyList = node('div', 'selection-list')
    legacyList.append(...legacyRows)
    legacyGroup.append(summary, legacyList)
    shoppingSelections.append(legacyGroup)
  }

  const signedIn = Boolean(currentSession())
  const privateRows = signedIn
    ? privateRecipes.map((recipe) => selectionRow(
      'private',
      recipe.id,
      recipe.name,
      recipe.ingredients.map((ingredient) => ingredient.name),
      privateShoppingBlock(recipe),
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
  if (checkbox.disabled || !checkbox.checked) return null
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
      const checkbox = required<HTMLInputElement>('.selection-check', row)
      if (checkbox.disabled) continue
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
    const priorSelections = shoppingState.publicSelections
    shoppingIngredientNotes = []
    try {
      saveShoppingState(shoppingOwner, nextState)
      shoppingState = nextState
    } catch (error) {
      shoppingStatus.textContent = errorMessage(error)
      return
    }
    const historicalAdded = nextState.publicSelections.some((selection) =>
      !priorSelections.some((prior) => prior.recipeId === selection.recipeId) && legacyCatalogRecipes.some((recipe) => recipe.id === selection.recipeId))
    if (historicalAdded) {
      for (const selection of nextState.publicSelections) {
        if (!priorSelections.some((prior) => prior.recipeId === selection.recipeId) && legacyCatalogRecipes.some((recipe) => recipe.id === selection.recipeId)) {
          if (!priorSelections.length) priorSelections.push(selection)
        }
      }
      if (!priorSelections.length) {
        shoppingState = { ...shoppingState, publicSelections: priorSelections }
        try { saveShoppingState(shoppingOwner, shoppingState) }
        catch (error) { shoppingStatus.textContent = errorMessage(error) }
        renderShoppingSelections()
        shoppingStatus.textContent = '历史菜谱只用于回看已有记录，不能加入新采购。'
        return
      }
    }
  }
  renderShoppingResult()
  renderTodaySummary()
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
  if (nextState.publicSelections.some((selection) => legacyCatalogRecipes.some((recipe) => recipe.id === selection.recipeId))) {
    shoppingStatus.textContent = '历史菜谱只供回看或再次采购，不可编辑新采购份数。'
    renderShoppingSelections()
    return
  }
  try {
    saveShoppingState(shoppingOwner, nextState)
    shoppingState = nextState
    shoppingIngredientNotes = []
    renderShoppingResult()
    renderTodaySummary()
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
    shoppingIngredientNotes = []
    renderShoppingResult()
    renderTodaySummary()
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
  if (publicSelections.some((selection) => legacyCatalogRecipes.some((recipe) => recipe.id === selection.recipeId))) {
    shoppingStatus.textContent = '清单中有历史菜谱，无法为它生成新的采购单。请取消历史菜谱后再生成。'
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
    const result = privateSelections.length
      ? await createShoppingList(publicSelections, privateSelections)
      : { items: createLocalShoppingList(catalogRecipes, publicSelections), ingredientNotes: [] }
    const items = result.items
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
    shoppingIngredientNotes = result.ingredientNotes
    renderTodaySummary()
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
