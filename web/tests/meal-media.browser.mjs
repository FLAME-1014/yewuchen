// Run after npm run build, from web/: node tests/meal-media.browser.mjs
// Set MEAL_TEST_PLAYWRIGHT to the file URL of an external playwright/index.mjs if needed.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
const { chromium } = await import(process.env.MEAL_TEST_PLAYWRIGHT || 'playwright')

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.png': 'image/png' }
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  const path = resolve(dist, url.pathname === '/' ? 'index.html' : '.' + url.pathname)
  try {
    if (!path.startsWith(resolve(dist) + sep) || !types[extname(path)]) throw Error('unknown asset')
    const body = await readFile(path)
    res.writeHead(200, { 'Content-Type': types[extname(path)] }).end(body)
  } catch { res.writeHead(404).end() }
})
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const photoId = 'meal_' + sha256(png)
const upload = { name: 'fictional.png', mimeType: 'image/png', buffer: png }
const note = '虚构餐次回归'
const log = value => console.log(JSON.stringify(value))
const step = async (page, name) => {
  const data = await page.evaluate(async () => {
    const data = Object.values(localStorage).flatMap(s => {
      try { return JSON.parse(s)?.cookedMeals ? [JSON.parse(s)] : [] } catch { return [] }
    })[0]
    const media = await new Promise((ok, bad) => {
      const open = indexedDB.open('yirenshi-web-meal-media-v1')
      open.onupgradeneeded = () => open.transaction.abort()
      open.onerror = () => bad(open.error)
      open.onsuccess = () => {
        const db = open.result
        const read = db.transaction('photos', 'readonly').objectStore('photos').getAll()
        read.onsuccess = () => ok(read.result.map(p => ({ photoId: p.photoId, bytes: [...p.bytes] })))
        read.onerror = () => bad(read.error)
        db.close()
      }
    })
    return { meals: data.cookedMeals.map(({id, mealSlot, photoId, photoUnavailable}) => ({id, mealSlot, photoId, photoUnavailable})),
      notes: data.life.states.map(s => s.note), media, undo: !document.querySelector('#quick-meal-undo').hidden,
      shown: [...document.querySelectorAll('#today-meals img')].filter(i => !i.hidden && i.naturalWidth > 0).length,
      unavailable: [...document.querySelectorAll('#today-meals .meal-photo-unavailable')].map(i => i.textContent).filter(Boolean),
      status: document.querySelector('#quick-meal-status').textContent }
  })
  data.media = data.media.map(({photoId, bytes}) => ({photoId, length: bytes.length, sha256: sha256(Buffer.from(bytes)), same: png.equals(Buffer.from(bytes))}))
  log({case: page.testName, step: name, msAfterDelete: page.deletedAt ? Date.now() - page.deletedAt : null, ...data})
  return data
}

function check(data, slots, keep, visible = false) {
  assert.deepEqual(data.meals.map(m => m.mealSlot).sort(), [...slots].sort())
  assert.deepEqual(data.notes, [note])
  assert.ok(data.meals.every(m => m.photoId === photoId && !m.photoUnavailable))
  assert.equal(data.media.length, Number(keep), 'unexpected number of IndexedDB images')
  if (keep) assert.ok(data.media[0].same && data.media[0].photoId === photoId)
  if (visible) { assert.equal(data.shown, slots.length); assert.deepEqual(data.unavailable, []) }
}
async function choose(page, slot) {
  await page.locator('#quick-meal-open').click()
  await page.locator('#quick-meal-slot').selectOption(slot)
  await page.locator('#quick-meal-name').fill('虚构-' + slot)
  await page.locator('#quick-meal-note').fill(note)
  await page.locator('#quick-meal-photo-file').setInputFiles(upload)
  await page.locator('#quick-meal-photo-status').filter({ hasText: '照片已保存' }).waitFor()
}
async function save(page) {
  await page.locator('#quick-meal-form [type=submit]').click()
  await page.waitForFunction(() => document.querySelector('#quick-meal-form').hidden || document.querySelector('#quick-meal-status').textContent.includes('照片尚未'))
}
async function add(page, slot) { await choose(page, slot); await save(page) }
async function remove(page, slot) {
  await page.locator('#today-meals li').filter({ hasText: '虚构-' + slot }).locator('[data-delete-quick-meal]').click()
  await page.locator('[data-undo-quick-meal]').waitFor()
  page.deletedAt = Date.now()
}
async function undo(page) {
  await page.locator('[data-undo-quick-meal]').click()
  await page.locator('[data-undo-quick-meal]').waitFor({state: 'hidden'})
}
async function expiry(page) {
  await page.locator('[data-undo-quick-meal]').waitFor({state: 'hidden', timeout: 10500})
  await delay(Math.max(100, page.deletedAt + 8200 - Date.now()))
}
async function reload(page) {
  await page.reload()
  await page.locator('#quick-meal-open').waitFor()
  await page.waitForFunction(() => [...document.querySelectorAll('#today-meals .meal-photo-view')].every(v => v.querySelector('img').naturalWidth > 0 || v.querySelector('.meal-photo-unavailable').textContent))
  return step(page, 'reload')
}
async function backup(page) {
  await page.locator('[data-route=settings]:visible').first().click()
  await page.locator('[data-settings-open=backup]').click()
  const [saved] = await Promise.all([page.waitForEvent('download'), page.locator('#export-backup').click()])
  const file = await readFile(await saved.path())
  await page.locator('button[data-route=today]:visible').first().click()
  await page.locator('#quick-meal-open').waitFor()
  return { name: 'fictional.json', mimeType: 'application/json', buffer: file }
}
async function previewRestore(page, file) {
  await page.locator('button[data-route=settings]:visible').first().click()
  await page.locator('[data-settings-open=backup]').click()
  await page.locator('#backup-file').setInputFiles(file)
  await page.locator('#restore-confirm-check').check()
}
async function restore(page, file) {
  await previewRestore(page, file)
  await page.locator('#confirm-restore').click()
  await page.locator('#restore-dialog').waitFor({ state: 'hidden' })
  await page.locator('button[data-route=today]:visible').first().click()
}

// Fail reads in one tab only. The other tab's persisted records remain intact.
async function failCleanupRead(page, fault) {
  await page.evaluate(fault => {
    const getItem = Storage.prototype.getItem
    const key = Object.keys(localStorage).find(key => {
      try { return Array.isArray(JSON.parse(localStorage.getItem(key))?.cookedMeals) } catch { return false }
    })
    if (!key) throw Error('No persisted meal data to test')
    window.failedMealReads = 0
    Storage.prototype.getItem = function (name) {
      if (this !== localStorage || name !== key) return getItem.call(this, name)
      window.failedMealReads++
      if (fault === 'read-error') throw new DOMException('read denied', 'SecurityError')
      if (fault === 'read-missing') return null
      if (fault === 'read-json') return '{'
      return JSON.stringify({ cookedMeals: [] }) // Valid JSON but not a valid local library.
    }
  }, fault)
}

async function restorePreviewScenario(name, page, open, a, b) {
  await add(page, a)
  const file = await backup(page)
  if (name === 'preview-normal') {
    await add(page, b)
    await restore(page, file)
    check(await reload(page), [a], true, true)
    return
  }

  await previewRestore(page, file)
  const other = await open()
  const stateOnly = name === 'preview-state'
  const changedNote = note + '（另一页已修改）'
  if (stateOnly) {
    await other.locator('#life-today .life-state-form textarea').fill(changedNote)
    await other.locator('#life-today .life-state-form button[type=submit]').click()
    await other.locator('#life-today .status-line').filter({ hasText: '已保存' }).waitFor()
  } else await add(other, b)
  const saved = await step(other, 'other-saved')
  assert.deepEqual(saved.notes, [stateOnly ? changedNote : note])
  assert.equal(saved.meals.length, stateOnly ? 1 : 2)
  const fault = name.startsWith('preview-read-')
  if (fault) await failCleanupRead(page, name.slice('preview-'.length))
  await page.locator('#confirm-restore').click()
  if (fault) {
    await page.locator('#settings-status').filter({ hasText: '已停止恢复' }).waitFor()
    await page.locator('#restore-dialog').waitFor({ state: 'hidden' })
  } else {
    await page.locator('#restore-summary').filter({ hasText: '请再次核对并勾选确认' }).waitFor()
    assert.ok(await page.evaluate(() => !document.querySelector('#restore-confirm-check').checked && document.querySelector('#confirm-restore').disabled))
  }
  const retained = await step(other, 'first-confirmation-blocked')
  assert.deepEqual(retained.meals, saved.meals)
  assert.deepEqual(retained.notes, saved.notes)
  assert.deepEqual(retained.media, saved.media)
  if (stateOnly) {
    await page.locator('#restore-confirm-check').check()
    await page.locator('#confirm-restore').click()
    await page.locator('#restore-dialog').waitFor({ state: 'hidden' })
  } else if (!fault) await page.locator('#cancel-restore').click()
  await page.locator('button[data-route=today]:visible').first().click()
  await page.locator('#quick-meal-open').waitFor()
  check(await reload(page), stateOnly ? [a] : [a,b], true, true)
}

async function invalidAttachment(page, slot, neighborSlot, reuseId) {
  await add(page, slot)
  const file = await backup(page)
  const input = JSON.parse(file.buffer.toString())
  const [meal] = input.data.cookedMeals
  const [entry] = input.mediaManifest
  const header = png.subarray(0, 33)
  const id = reuseId ? photoId : 'meal_' + sha256(header)
  Object.assign(meal, { id: 'imported', photoId: id, recipeId: 'manual-meal:imported' })
  Object.assign(entry, { photoId: id, recordIds: [meal.id], byteLength: header.length, sha256: sha256(header), bytesBase64: header.toString('base64') })
  const jpeg = Buffer.from(await page.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]), 'base64')
  const otherId = 'meal_' + sha256(jpeg)
  input.data.cookedMeals.push({ ...meal, id: 'control', recipeId: 'manual-meal:control', mealSlot: neighborSlot, photoId: otherId, photoMime: 'image/jpeg' })
  const control = { photoId: otherId, mime: 'image/jpeg', recordIds: ['control'], byteLength: jpeg.length, sha256: sha256(jpeg), bytesBase64: jpeg.toString('base64'), available: true }
  input.mediaManifest.push(control)
  await restore(page, { ...file, buffer: Buffer.from(JSON.stringify(input)) })
  const saved = await step(page, 'confirmed')
  assert.equal(saved.meals[0].photoUnavailable, true)
  const reopened = await reload(page)
  assert.equal(reopened.shown, 1)
  assert.equal(reopened.unavailable.length, 1)
  assert.equal(reopened.media.some(item => item.same), reuseId)
  assert.ok(!reopened.media.some(item => item.sha256 === sha256(header)))
  const exported = JSON.parse((await backup(page)).buffer.toString())
  assert.deepEqual(exported.data.life, input.data.life)
  assert.deepEqual(exported.data.cookedMeals, [{ ...meal, photoUnavailable: true }, input.data.cookedMeals[1]])
  assert.deepEqual(exported.mediaManifest, [{ photoId: id, mime: entry.mime, recordIds: [meal.id], byteLength: 0, sha256: '', available: false }, control])
  await page.locator('#today-meals [data-edit-quick-meal=imported]').click()
  await page.locator('#quick-meal-name').fill('仅改餐名')
  await save(page)
  assert.equal((await step(page, 'rename')).meals[0].photoUnavailable, true)
  if (reuseId) {
    await page.locator('#today-meals [data-retry-meal-photo=imported]').click()
    await page.locator('#today-meals [data-retry-meal-photo=imported]').waitFor({state:'hidden'})
    assert.equal((await reload(page)).shown, 2)
  }
}

async function shoppingPreviewScenario(page, open) {
  const shopping = '.app-nav [data-route=shopping]'
  await page.locator(shopping).click()
  await page.locator('#shopping-selections [data-recipe-id="tomato-noodle"] .selection-check').check()
  await page.locator('#shopping-submit').click()
  await page.locator('#shopping-items input').first().waitFor()
  const file = await backup(page)
  await previewRestore(page, file)

  const other = await open()
  await other.locator(shopping).click()
  await other.locator('#shopping-items input').first().click()
  const bought = '#shopping-bought-items input:checked'
  const key = await other.locator(bought).getAttribute('data-item-key')
  assert.ok(key)
  await page.locator('#confirm-restore').click()
  await page.waitForFunction(() => !document.querySelector('#restore-dialog').open || document.querySelector('#restore-summary').textContent.includes('请再次核对'))
  assert.ok(await page.locator('#restore-dialog').isVisible(), 'restore overwrote a purchase saved in another tab')
  assert.match(await page.locator('#restore-summary').textContent(), /已买标记：备份 0 项 → 本机当前 1 项/)
  assert.equal(await page.locator('#restore-confirm-check').isChecked(), false)
  assert.ok(await page.locator('#confirm-restore').isDisabled())
  await page.locator('#cancel-restore').click()
  await page.reload()
  await page.locator(shopping).click()
  assert.equal(await page.locator(bought).getAttribute('data-item-key'), key)
}

async function restoreOwnerScenario(page, open) {
  // Both carts are empty: the owner change alone must invalidate consent to replace the ledger.
  const file = await backup(page)
  await page.locator('#quick-meal-open').click()
  await page.locator('#quick-meal-name').fill('切换前保留的餐次')
  await save(page)
  const user = { id: 'offline', username: 'mock_user', createdAt: new Date().toISOString() }
  await page.route('**/auth/login', route => route.fulfill({ json: {
    user, token: randomUUID(), expiresAt: new Date(Date.now() + 86400000).toISOString(),
  } }))
  await page.locator('[data-route=settings]:visible').first().click()
  await page.locator('[data-settings-open=account]').click()
  await page.locator('#settings-account').click()
  await page.locator('#auth-username').fill(user.username)
  await page.locator('#auth-password').fill(randomUUID())
  await page.locator('#auth-submit').click()
  await page.locator('#auth-enter').click()
  await previewRestore(page, file)
  assert.equal(await page.locator('#account-chip').textContent(), user.username)

  const other = await open()
  await other.locator('[data-route=settings]:visible').first().click()
  await other.locator('[data-settings-open=data]').filter({ hasText: '数据与同步' }).click()
  await other.locator('#api-base-url').fill('http://127.0.0.1:39102')
  await other.locator('#api-form button[type=submit]').click()
  const before = await page.evaluate(() => ({ ...localStorage }))
  await page.locator('#confirm-restore').click()
  await page.waitForFunction(() => !document.querySelector('#restore-dialog').open || !document.querySelector('#restore-confirm-check').checked)
  assert.deepEqual(await page.evaluate(() => ({ ...localStorage })), before, 'stale consent changed local data')
  assert.ok(await page.locator('#restore-dialog').isVisible())
  assert.match(await page.locator('#restore-summary').textContent(), /游客空间.*再次核对/)
  assert.equal(await page.locator('#restore-confirm-check').isChecked(), false)
  assert.ok(await page.locator('#confirm-restore').isDisabled())
}

const quickData = page => page.evaluate(() => {
  for (const value of Object.values(localStorage)) {
    try {
      const data = JSON.parse(value)
      if (Array.isArray(data?.cookedMeals)) return data
    } catch {}
  }
  throw Error('Missing local meals')
})

async function failOneMealWrite(page) {
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && value.includes('"cookedMeals"')) {
        Storage.prototype.setItem = original
        throw new DOMException('Test storage full', 'QuotaExceededError')
      }
      return original.call(this, key, value)
    }
  })
  await page.locator('#quick-meal-form [type=submit]').click()
  await page.locator('#quick-meal-status').filter({ hasText: '浏览器无法保存' }).waitFor()
  assert.equal(await page.locator('#quick-meal-form [type=submit]').isEnabled(), true)
}

const quickSubmit = '#quick-meal-form [type=submit]'
const quickCancel = '#quick-meal-cancel'

async function clickQuickCenter(page, selector) {
  await page.locator(selector).scrollIntoViewIfNeeded()
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  const point = await page.locator(selector).evaluate(element => {
    const bounds = element.getBoundingClientRect()
    window.mealClick = false
    window.addEventListener('click', event => {
      window.mealClick = event.isTrusted && element.contains(event.target)
    }, { once: true, capture: true })
    return { left: bounds.left + bounds.width / 2, top: bounds.top + bounds.height / 2 }
  })
  await page.mouse.click(point.left, point.top)
  const trusted = await page.evaluate(() => window.mealClick)
  log({ case: page.testName, click: selector, ...point, trusted })
  assert.ok(trusted, 'click missed ' + selector)
}

async function keepQuickDraft(page) {
  page.dismissDraftCancel = true
  await clickQuickCenter(page, quickCancel)
  assert.equal(page.dismissDraftCancel, false)
  assert.ok(await page.locator('#quick-meal-form').isVisible())
}

async function assertQuickHeaderMode(page, formOpen) {
  const state = await page.evaluate(() => ({
    active: document.documentElement.classList.contains('quick-meal-form-active'),
    position: getComputedStyle(document.querySelector('#app-header')).position,
    width: innerWidth,
  }))
  assert.equal(state.active, formOpen)
  assert.equal(state.position, formOpen && state.width <= 900 ? 'static' : 'sticky')
}

async function checkQuickView(page, state, selector = '#quick-meal-form') {
  await page.evaluate(() => Promise.all([...document.images].map(image => {
    image.loading = 'eager'
    return image.decode()
  })))
  const layout = await page.evaluate(() => ({
    width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth + 1,
    broken: [...document.images].filter(image => !image.complete || !image.naturalWidth).length,
  }))
  assert.deepEqual(layout, { width: Number(process.env.MEAL_TEST_WIDTH || 1280), overflow: false, broken: 0 })
  const targets = selector === '#quick-meal-form'
    ? state.includes('error')
      ? ['#quick-meal-status', quickSubmit, quickCancel]
      : ['#quick-meal-form-title', '[for="quick-meal-slot"] span', '#quick-meal-slot', '#quick-meal-name', quickSubmit, quickCancel]
    : ['#quick-meal-open', '#today-meals [data-edit-quick-meal]']
  if (state === 'conflict') targets.push('#quick-meal-form-title', '[for="quick-meal-slot"] span', '#quick-meal-slot', '#quick-meal-name', '#quick-meal-status')
  if (state === 'photo-error-dark') targets.push('.quick-meal-form .meal-photo-preview', '#quick-meal-photo-status')
  const view = await page.evaluate(async targets => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    const header = document.querySelector('#app-header').getBoundingClientRect().bottom
    const toast = document.querySelector('#toast')
    const limit = toast.hidden ? innerHeight : toast.getBoundingClientRect().top
    const boxes = targets.map(selector => {
      const element = document.querySelector(selector)
      const { left, top, right, bottom } = element.getBoundingClientRect()
      const visible = left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight
      const hit = visible && document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
      return { selector, top, bottom, visible, clear: !visible ||
        (top >= header && bottom <= limit && element.contains(hit)) }
    })
    const focus = document.activeElement.id || document.activeElement.className || document.activeElement.tagName
    return { theme: document.documentElement.dataset.theme, scrollY, header, limit, toast: !toast.hidden, focus, boxes }
  }, targets)
  log({ case: page.testName, state, width: layout.width, ...view })
  if (process.env.MEAL_TEST_SCREENSHOTS) {
    const path = resolve(process.env.MEAL_TEST_SCREENSHOTS, `${state}-${layout.width}.jpg`)
    await page.screenshot({ path, quality: 85 })
  }
  for (const box of view.boxes) assert.ok(box.clear, state + ' obstructed: ' + box.selector)
  if (state.includes('first-name')) assert.equal(view.focus, 'quick-meal-name')
  if (state === 'today-saved') assert.equal(view.focus, 'quick-meal-open')
}

async function captureQuickViewport(page, state) {
  const metrics = await page.evaluate(() => {
    const rect = element => {
      if (!element) return null
      const box = element.getBoundingClientRect()
      return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height,
        visible: box.width > 0 && box.height > 0 && box.right > 0 && box.left < innerWidth && box.bottom > 0 && box.top < innerHeight }
    }
    const hit = element => {
      const box = rect(element)
      if (!box?.visible) return false
      const top = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2)
      return top === element || element.contains(top)
    }
    const overlaps = (left, right) => Boolean(left?.visible && right?.visible &&
      left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top)
    const header = rect(document.querySelector('.app-header'))
    const form = document.querySelector('#quick-meal-form')
    const title = rect(document.querySelector('#quick-meal-form-title'))
    const statusNode = document.querySelector('#quick-meal-status')
    const submitNode = document.querySelector('#quick-meal-form button[type=submit]')
    const cancelNode = document.querySelector('#quick-meal-cancel')
    const toast = rect(document.querySelector('.toast'))
    return {
      width: innerWidth, height: innerHeight, scrollY, theme: document.documentElement.dataset.theme,
      header, title, titleHiddenByHeader: overlaps(header, title),
      status: { text: statusNode.textContent.trim(), ...rect(statusNode) },
      submit: { ...rect(submitNode), hit: hit(submitNode) },
      cancel: { ...rect(cancelNode), hit: hit(cancelNode) },
      toast, toastOverlapsSubmit: overlaps(toast, rect(submitNode)), toastOverlapsCancel: overlaps(toast, rect(cancelNode)),
      formOpen: !form.hidden, focus: document.activeElement.id,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
    }
  })
  assert.equal(metrics.horizontalOverflow, false, state + ': horizontal overflow')
  if (metrics.titleHiddenByHeader) throw Error(state + ': form title intersects sticky header')
  if (state === 'conflict' || state === 'photo-error-dark') {
    assert.equal(metrics.submit.visible, true, state + ': submit must be visible')
    assert.equal(metrics.cancel.visible, true, state + ': cancel must be visible')
    assert.equal(metrics.submit.hit, true, state + ': submit center must receive pointer input')
    assert.equal(metrics.cancel.hit, true, state + ': cancel center must receive pointer input')
    assert.equal(metrics.toastOverlapsSubmit, false, state + ': toast must not overlap submit')
    assert.equal(metrics.toastOverlapsCancel, false, state + ': toast must not overlap cancel')
  }
  if (process.env.MEAL_TEST_SCREENSHOTS) {
    const path = resolve(process.env.MEAL_TEST_SCREENSHOTS, state + '-' + metrics.width + '-viewport.png')
    await page.screenshot({ path, fullPage: false })
  }
  log({case: 'quick-viewport', state, ...metrics})
  return metrics
}

async function scrollQuickTitleIntoView(page, state) {
  const before = await page.evaluate(() => ({
    title: document.querySelector('#quick-meal-form-title').getBoundingClientRect().top,
    header: document.querySelector('.app-header').getBoundingClientRect().bottom,
  }))
  if (before.title < before.header) {
    await page.mouse.wheel(0, before.title - before.header - 12)
    await page.waitForFunction(() => document.querySelector('#quick-meal-form-title').getBoundingClientRect().top >= document.querySelector('.app-header').getBoundingClientRect().bottom)
  }
  const after = await page.evaluate(() => ({
    title: document.querySelector('#quick-meal-form-title').getBoundingClientRect(),
    header: document.querySelector('.app-header').getBoundingClientRect(),
  }))
  assert.ok(after.title.top >= after.header.bottom, state + ': form title should scroll below sticky header')
  await captureQuickViewport(page, state + '-scrolled')
}

async function quickSlotScenario(page, open) {
  await captureQuickViewport(page, 'today')
  const start = async () => {
    await page.locator('#quick-meal-open').click()
    await page.locator('#quick-meal-slot').selectOption('lunch')
  }
  const submit = tab => tab.locator('#quick-meal-form [type=submit]').click()
  const edit = tab => tab.locator('#today-meals [data-edit-quick-meal]').click()
  await start()
  await assertQuickHeaderMode(page, true)
  assert.equal(await page.locator('#quick-meal-name').evaluate(input => input === document.activeElement), true)
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.locator('#quick-meal-slot').evaluate(input => input === document.activeElement), true)
  await page.keyboard.press('Tab')
  assert.equal(await page.locator('#quick-meal-name').evaluate(input => input === document.activeElement), true)
  assert.equal(await page.locator('#quick-meal-form [type=submit]').textContent(), '只记午餐')
  await checkQuickView(page, 'new')
  await captureQuickViewport(page, 'first-add')
  await clickQuickCenter(page, '#quick-meal-slot')
  await page.keyboard.press('Escape')
  await clickQuickCenter(page, quickCancel)
  assert.equal(await page.locator('#quick-meal-open:focus').count(), 1)
  await assertQuickHeaderMode(page, false)
  assert.deepEqual((await quickData(page)).cookedMeals, [])
  await start()
  await failOneMealWrite(page)
  assert.deepEqual((await quickData(page)).cookedMeals, [])
  await checkQuickView(page, 'write-error')
  await clickQuickCenter(page, quickSubmit)
  await checkQuickView(page, 'today-saved', '#today-meals')
  await assertQuickHeaderMode(page, false)
  const first = await quickData(page)
  assert.equal(first.cookedMeals.length, 1)
  const lunch = first.cookedMeals[0]
  assert.equal(lunch.mealSlot, 'lunch')
  assert.equal(lunch.day, await page.locator('#health-view-day').inputValue())
  assert.equal(lunch.recipeName, '')
  assert.equal(lunch.selfCooked, false)
  assert.equal(lunch.manualMealName, undefined)
  assert.equal(lunch.photoId, undefined)
  await page.close()
  page = await open()
  assert.deepEqual((await quickData(page)).cookedMeals, [lunch])
  assert.equal(await page.locator('#today-meals [data-edit-quick-meal]').textContent(), '补菜名')
  assert.equal(await page.locator('#today-meal-count').textContent(), '1 餐')
  await page.mouse.wheel(0, 5000)
  await page.waitForFunction(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 1)
  await checkQuickView(page, 'slot', '#today-meals')
  await clickQuickCenter(page, '#today-meals [data-edit-quick-meal]')
  await checkQuickView(page, 'first-name')
  assert.equal(await page.locator('#quick-meal-name').inputValue(), '')
  assert.equal(await page.locator('#quick-meal-slot').isDisabled(), true)
  await page.mouse.move(4, 300)
  await page.mouse.wheel(0, -500)
  await page.waitForFunction(() => document.querySelector('#quick-meal-cancel').getBoundingClientRect().bottom > innerHeight)
  for (const selector of ['#quick-meal-mood', '#quick-meal-energy', '#quick-meal-photo-pick', '#quick-meal-note', quickSubmit, quickCancel]) {
    await page.keyboard.press('Tab')
    const visible = await page.locator(selector).evaluate(control => {
      const bounds = control.getBoundingClientRect()
      return document.activeElement === control && bounds.top >= document.querySelector('#app-header').getBoundingClientRect().bottom && bounds.bottom <= innerHeight
    })
    assert.ok(visible, 'tab focus out of view: ' + selector)
  }
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.locator(quickSubmit + ':focus').count(), 1)
  await page.locator('#quick-meal-name').fill('   ')
  await submit(page)
  assert.match(await page.locator('#quick-meal-status').textContent(), /请填写菜名/)
  await page.locator('#quick-meal-cancel').click()
  assert.deepEqual((await quickData(page)).cookedMeals, [lunch])
  const file = await backup(page)
  const stale = await open()
  const other = await open()
  await edit(other)
  await other.locator('#quick-meal-name').fill('过期草稿')
  await edit(page)
  await page.locator('#quick-meal-name').fill('  番茄拌面  ')
  await failOneMealWrite(page)
  assert.deepEqual((await quickData(page)).cookedMeals, [lunch])
  assert.equal(await page.locator('#quick-meal-name').inputValue(), '  番茄拌面  ')
  await submit(page)
  const named = { ...lunch, recipeName: '番茄拌面', manualMealName: '番茄拌面' }
  await stale.locator('#today-meals [data-delete-quick-meal]').click()
  assert.match(await stale.locator('#quick-meal-feedback').textContent(), /未删除/)
  assert.deepEqual((await quickData(stale)).cookedMeals, [named])
  await stale.close()
  await clickQuickCenter(other, quickSubmit)
  assert.match(await other.locator('#quick-meal-status').textContent(), /已变化/)
  assert.equal(await other.locator('#quick-meal-name').inputValue(), '过期草稿')
  await checkQuickView(other, 'conflict')
  await captureQuickViewport(other, 'conflict')
  await keepQuickDraft(other)
  await scrollQuickTitleIntoView(other, 'conflict')
  await other.close()
  await page.reload()
  await page.locator('#today-meals [data-edit-quick-meal]').waitFor()
  assert.deepEqual((await quickData(page)).cookedMeals, [named])
  await edit(page)
  await page.locator('#quick-meal-name').fill('')
  await submit(page)
  assert.match(await page.locator('#quick-meal-status').textContent(), /请填写菜名/)
  await page.locator('#quick-meal-cancel').click()
  assert.deepEqual((await quickData(page)).cookedMeals, [named])
  await restore(page, file)
  assert.deepEqual((await quickData(page)).cookedMeals, [lunch])
  await page.locator('#today-meals [data-delete-quick-meal]').click()
  await undo(page)
  assert.deepEqual((await quickData(page)).cookedMeals, [lunch])
  await page.locator('button[data-route=stats]:visible').first().click()
  await page.locator('.weekly-row [data-edit-quick-meal]').filter({ hasText: '补菜名' }).click()
  await page.locator('#quick-meal-name:focus').waitFor()
  await checkQuickView(page, 'stats-first-name')
  await page.locator('#quick-meal-name').fill('番茄拌面')
  await submit(page)
  assert.deepEqual((await quickData(page)).cookedMeals, [named])
  await checkQuickView(page, 'named', '#today-meals')
}

async function quickPhotoScenario(page) {
  await page.locator('button[data-route=settings]:visible').first().click()
  await page.locator('#settings-theme-action').click()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  const selection = '#shopping-selections [data-recipe-id="tomato-noodle"] .selection-check'
  await page.locator('.app-nav [data-route=shopping]').click()
  await page.locator(selection).check()
  await page.locator('#shopping-submit').click()
  await page.locator('#shopping-items input').first().waitFor()
  await page.locator('button[data-route=today]:visible').first().click()
  await page.locator('#quick-meal-open').click()
  await page.locator('#quick-meal-slot').selectOption('breakfast')
  await page.locator('#quick-meal-name').fill('早餐燕麦')
  await save(page)
  const breakfast = (await quickData(page)).cookedMeals[0]
  await choose(page, 'lunch')
  await page.locator('#quick-meal-name').fill('')
  await page.locator('#quick-meal-mood').selectOption('4')
  await page.locator('#quick-meal-energy').selectOption('3')
  await failOneMealWrite(page)
  const staged = await step(page, 'write-failed')
  await checkQuickView(page, 'photo-error-dark')
  await captureQuickViewport(page, 'photo-error-dark')
  assert.equal(await page.locator(quickSubmit + ':focus').count(), 1)
  assert.deepEqual((await quickData(page)).cookedMeals, [breakfast])
  assert.equal(staged.media[0]?.same, true)
  await keepQuickDraft(page)
  await scrollQuickTitleIntoView(page, 'photo-error-dark')
  await clickQuickCenter(page, quickSubmit)
  await page.locator('#quick-meal-form').waitFor({ state: 'hidden' })
  assert.equal((await reload(page)).shown, 1)
  const before = await quickData(page)
  const lunch = before.cookedMeals[1]
  assert.equal(lunch.photoId, photoId)
  assert.equal(lunch.manualMealName, undefined)
  assert.deepEqual(before.life.states, [{ day: lunch.day, mood: 4, energy: 3, note }])
  await page.locator('#today-meals [data-edit-quick-meal]').filter({ hasText: '补菜名' }).click()
  await page.locator('#quick-meal-name').fill('带图午餐')
  await failOneMealWrite(page)
  assert.deepEqual(await quickData(page), before)
  await save(page)
  const saved = await reload(page)
  assert.equal(saved.media[0]?.same, true)
  assert.equal(saved.shown, 1)
  await page.locator('#today-meals').scrollIntoViewIfNeeded()
  await checkQuickView(page, 'photo-dark', '#today-meals')
  assert.deepEqual(await quickData(page), {
    ...before, cookedMeals: [breakfast, { ...lunch, manualMealName: '带图午餐', recipeName: '带图午餐' }],
  })
  await page.locator('.app-nav [data-route=shopping]').click()
  assert.equal(await page.locator(selection).isChecked(), true)
}

async function duplicateQuickSubmitScenario(page) {
  await page.locator('#quick-meal-open').click()
  await page.locator('#quick-meal-slot').selectOption('lunch')
  await page.locator('#quick-meal-name').fill('测试午餐')
  await page.locator('#quick-meal-note').fill(note)
  await page.evaluate((bytes) => {
    const form = document.querySelector('#quick-meal-form')
    const input = document.querySelector('#quick-meal-photo-file')
    const transfer = new DataTransfer()
    transfer.items.add(new File([new Uint8Array(bytes)], 'fictional.png', { type: 'image/png' }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    form.requestSubmit()
  }, [...png])
  assert.deepEqual((await quickData(page)).cookedMeals, [])
  await page.locator('#quick-meal-photo-status').filter({ hasText: '照片已保存' }).waitFor()
  await failOneMealWrite(page)
  assert.deepEqual((await quickData(page)).cookedMeals, [])
  assert.equal(await page.locator('#quick-meal-name').inputValue(), '测试午餐')
  assert.equal(await page.locator('#quick-meal-note').inputValue(), note)

  const burst = await page.evaluate(() => {
    const form = document.querySelector('#quick-meal-form')
    const submit = form.querySelector('button[type=submit]')
    const { getItem, setItem } = Storage.prototype
    const counts = window.quickSubmitCounts = { reads: 0, writes: 0 }
    Storage.prototype.getItem = function (key) {
      const value = getItem.call(this, key)
      if (this === localStorage && value?.includes('"cookedMeals"')) counts.reads++
      return value
    }
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && value.includes('"cookedMeals"')) counts.writes++
      return setItem.call(this, key, value)
    }
    submit.click()
    const first = { ...counts, submitting: submit.disabled }
    submit.click()
    form.requestSubmit()
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
    return { first, last: { ...counts, submitting: submit.disabled } }
  })
  assert.equal(burst.first.submitting, true)
  assert.deepEqual(burst.last, burst.first)
  await page.locator('#quick-meal-form').waitFor({ state: 'hidden' })
  const after = await page.evaluate(() => {
    const before = { ...window.quickSubmitCounts }
    document.querySelector('#quick-meal-form').requestSubmit()
    return { before, after: window.quickSubmitCounts, status: document.querySelector('#quick-meal-status').textContent }
  })
  assert.equal(after.after.writes, 1)
  assert.deepEqual(after.after, after.before)
  assert.equal(after.status, '')
  const saved = await step(page, 'duplicate-submit')
  check(saved, ['lunch'], true)
}

async function scenario(name, page, open) {
  if (name === 'quick-slot') return quickSlotScenario(page, open)
  if (name === 'quick-photo') return quickPhotoScenario(page)
  if (name === 'quick-submit-duplicate') return duplicateQuickSubmitScenario(page)
  if (name === 'preview-owner') return restoreOwnerScenario(page, open)
  if (name === 'preview-shopping') return shoppingPreviewScenario(page, open)
  // Keep the default slot free, so opening another new form never edits a previous row.
  const defaults = await page.evaluate(() => new Date().getHours())
  const [a,b] = ['breakfast', 'lunch', 'dinner'].filter(s => s !== (defaults < 11 ? 'breakfast' : defaults < 16 ? 'lunch' : 'dinner'))
  if (name === 'header-only' || name === 'old-photo-id') return invalidAttachment(page, a, b, name === 'old-photo-id')
  if (name.startsWith('preview-')) return restorePreviewScenario(name, page, open, a, b)
  const shared = ['only-one', 'both-undo', 'both-expire'].includes(name)
  await add(page, a)
  if (shared) await add(page, b)
  const before = await step(page, 'before')
  check(before, shared ? [a,b] : [a], true)
  const file = name.includes('restore') ? await backup(page) : null
  await remove(page, a)
  const pending = await step(page, 'deleted')
  check(pending, shared ? [b] : [], true)
  assert.equal(pending.undo, true)
  if (name === 'both-undo' || name === 'both-expire') {
    await remove(page, b)
    await step(page, 'second-deleted')
  }
  let expected = [b]
  if (name === 'undo' || name === 'both-undo' || name === 'cancel-undo') {
    if (name === 'cancel-undo') {
      await choose(page, b)
      await page.locator('#quick-meal-cancel').click()
      await step(page, 'cancelled')
    }
    await undo(page)
    await step(page, 'undone')
    if (name !== 'both-undo') expected = [a]
    if (name === 'undo') await expiry(page)
  } else if (name === 'after-restore' || name === 'after-add') {
    await expiry(page)
    check(await step(page, 'expired'), [], false)
    if (file) { await restore(page, file); expected = [a] } else await add(page, b)
  } else {
    const readFault = name.startsWith('read-')
    const other = readFault || name.startsWith('other-') ? await open() : page
    if (file) { await restore(other, file); expected = [a] }
    if (name === 'add' || name === 'other-add' || readFault) await add(other, b)
    if (name === 'draft' || name === 'draft-remove') await choose(page, b)
    if (['last', 'both-expire', 'draft-remove'].includes(name)) expected = []
    const during = await step(page, 'during')
    check(during, name === 'draft' ? [] : expected, true)
    if (readFault) await failCleanupRead(page, name)
    assert.ok(during.undo && Date.now() - page.deletedAt < 8000, 'must precede expiration')
    await expiry(page)
    if (readFault) {
      const reads = await page.evaluate(() => window.failedMealReads)
      log({case: name, injectedReads: reads})
      assert.ok(reads > 0, 'the cleanup must attempt a fresh read')
    }
    const expired = await step(page, 'expired')
    if (name === 'draft' || name === 'draft-remove') check(expired, [], true)
    if (name === 'draft') await save(page)
    if (name === 'draft-remove') {
      await page.locator('#quick-meal-photo-remove').click()
      await page.locator('#quick-meal-cancel').click()
    }
    if (other !== page) page = other
  }
  const after = await step(page, 'final')
  const refreshed = await reload(page)
  check(after, expected, !!expected.length)
  check(refreshed, expected, !!expected.length, true)
  if (name.includes('undo') || file || name === 'only-one') {
    assert.deepEqual(refreshed.meals, before.meals.filter(m => expected.includes(m.mealSlot)))
  }
}

await new Promise(ok => server.listen(0, '127.0.0.1', ok))
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ headless: true, executablePath: process.env.MEAL_TEST_CHROMIUM })
log({origin, browser: browser.version(), photoId, pngLength: png.length})
async function run(name) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: {
    width: Number(process.env.MEAL_TEST_WIDTH || 1280),
    height: Number(process.env.MEAL_TEST_HEIGHT || 1100),
  } })
  const errors = []
  try {
    await ctx.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin) return route.continue()
      if (name.startsWith('quick-') && url.pathname === '/catalog/manifest') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': origin } })
      }
      return route.abort()
    })
    async function open() {
      const tab = await ctx.newPage()
      tab.testName = name
      tab.setDefaultTimeout(4000)
      tab.on('pageerror', err => errors.push(err.message))
      if (name.startsWith('quick-')) {
        tab.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
        tab.on('response', response => { if (response.status() >= 400) errors.push(response.status()) })
      }
      tab.on('dialog', dialog => {
        if (!tab.dismissDraftCancel || !dialog.message().includes('放弃这条未保存的补记')) return dialog.accept()
        tab.dismissDraftCancel = false
        return dialog.dismiss()
      })
      await tab.goto(origin)
      if (await tab.locator('#welcome-skip').isVisible()) await tab.locator('#welcome-skip').click()
      await tab.locator('#quick-meal-open').waitFor()
      return tab
    }
    await scenario(name, await open(), open)
    assert.deepEqual(errors, [])
    log({case:name, result:'PASS'})
  } catch (e) {
    log({case:name, result:'FAIL', error:e.stack, errors})
    process.exitCode = 1
  } finally { await ctx.close() }
}
try {
  const selected = process.argv.slice(2)
  const names = selected.length ? selected : [
    'quick-slot', 'quick-photo', 'quick-submit-duplicate', 'header-only', 'old-photo-id',
    'undo', 'only-one', 'last', 'both-undo', 'cancel-undo', 'both-expire', 'add', 'restore',
    'after-add', 'after-restore', 'draft', 'draft-remove', 'other-add', 'other-restore',
    'read-error', 'read-missing', 'read-json', 'read-invalid',
    'preview-normal', 'preview-add', 'preview-state', 'preview-shopping', 'preview-owner',
    'preview-read-error', 'preview-read-missing', 'preview-read-json', 'preview-read-invalid',
  ]
  for (let i=0; i<names.length; i+=3) await Promise.all(names.slice(i,i+3).map(run))
} finally { await browser.close(); server.close() }
