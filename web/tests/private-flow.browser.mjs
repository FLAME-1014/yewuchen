import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

// A fresh browser context and intercepted API keep this test away from real accounts.
const webRoot = fileURLToPath(new URL('..', import.meta.url))
const distRoot = resolve(webRoot, 'dist')
const server = createServer(async (request, response) => {
  const path = resolve(distRoot, `.${decodeURIComponent(new URL(request.url, 'http://localhost').pathname)}`)
  if (path !== distRoot && !path.startsWith(distRoot + sep)) { response.writeHead(403).end(); return }
  try {
    const file = path === distRoot ? resolve(distRoot, 'index.html') : path
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg' }
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' })
    response.end(await readFile(file))
  } catch { response.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const appOrigin = `http://127.0.0.1:${server.address().port}`
const apiOrigin = 'http://127.0.0.1:9'
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
const page = await context.newPage()
const failures = []
const screenshots = await mkdtemp(resolve(tmpdir(), 'web-fg-visual-'))
page.on('pageerror', error => failures.push(error.message))
const calls = []
const now = '2026-12-13T00:00:00.000Z'
const user = { id: 'mock-user', username: 'mock_user', createdAt: now }
const session = { user, token: 'mocktoken_123456789012345678901', expiresAt: '2030-12-13T00:00:00.000Z', apiBaseUrl: apiOrigin }
const baseRecipe = {
  id: 'private-mock', name: '测试番茄炒蛋', category: '炒菜', difficulty: 'easy', mealSlots: ['dinner'],
  servings: 1, timeMinutes: 10, ingredients: [{ name: '番茄', quantity: 1, unit: '个', pending: false }],
  steps: [{ text: '炒熟', section: null }], source: null, photo: null, createdAt: now, updatedAt: now,
}
let recipes = [structuredClone(baseRecipe)]
let photoFailure = false
let saveExpiry = false
const image = await readFile(resolve(webRoot, 'src/assets/dish-tomato-egg.jpg'))
await context.addInitScript(({ session, apiOrigin }) => {
  localStorage.setItem('yirenshi.web.api-base-url', apiOrigin)
  sessionStorage.setItem('yirenshi.web.account-session', JSON.stringify(session))
}, { session, apiOrigin })
await context.route(`${apiOrigin}/**`, async route => {
  const request = route.request()
  const path = new URL(request.url()).pathname
  const method = request.method()
  calls.push({ method, path })
  const answer = (json, status = 200) => route.fulfill({ status, json })
  if (path === '/auth/login' || path === '/auth/register') return answer(session)
  if (path === '/auth/logout') return answer({ ok: true })
  if (path === '/my/recipes' && method === 'GET') return answer({ recipes })
  if (path === '/recipes/import') return answer({ draft: { ...baseRecipe, name: '导入草稿番茄蛋', pendingFields: [], notes: [], servingsText: '1 人份' } })
  if (/\/photo$/.test(path)) {
    if (method === 'GET') return route.fulfill({ contentType: 'image/jpeg', body: image })
    if (photoFailure) { photoFailure = false; return answer({ error: '模拟照片上传失败' }, 503) }
    const recipe = recipes.find(item => path === `/my/recipes/${item.id}/photo`)
    recipe.photo = method === 'DELETE' ? null : { mime: 'image/jpeg', bytes: image.length, updatedAt: now }
    return answer({ recipe })
  }
  if (path === '/my/recipes' && method === 'POST') {
    const recipe = { ...request.postDataJSON(), id: `private-${recipes.length}`, photo: null, createdAt: now, updatedAt: now }
    recipes.unshift(recipe)
    return answer({ recipe })
  }
  if (path.startsWith('/my/recipes/') && method === 'PATCH') {
    if (saveExpiry) { saveExpiry = false; return answer({ error: '模拟会话过期' }, 401) }
    const recipe = recipes.find(item => path === `/my/recipes/${item.id}`)
    Object.assign(recipe, request.postDataJSON())
    return answer({ recipe })
  }
  return answer({ error: 'isolated test does not call real service' }, 503)
})

async function visible(selector) { await page.locator(selector).waitFor({ state: 'visible' }) }
async function click(selector) { await page.locator(selector).click() }
async function text(selector, expected) {
  await page.waitForFunction(({ selector, expected }) => document.querySelector(selector)?.textContent.includes(expected), { selector, expected })
}
async function value(selector, expected) { assert.equal(await page.locator(selector).inputValue(), expected) }
const photoWrites = () => calls.filter(call => call.path.endsWith('/photo') && call.method !== 'GET').length
const recipeCreates = () => calls.filter(call => call.path === '/my/recipes' && call.method === 'POST').length
async function enterPrivate() {
  await page.goto(`${appOrigin}/#recipes`)
  await click('#private-recipes-tab')
  await visible('#private-recipes .private-open')
}
async function discardEditor() {
  await click('#recipe-cancel')
  await visible('#recipe-leave-dialog')
  await click('#recipe-leave-dialog button[value="discard"]')
  await page.locator('#recipe-editor').waitFor({ state: 'hidden' })
}

try {
  await enterPrivate()
  await click('#private-recipes .private-open')
  await click('#private-detail [data-action="edit"]')
  await page.locator('#recipe-name').fill('尚未保存的文字')
  await click('#recipe-manage-photo')
  await page.locator('#recipe-editor-photo-input').setInputFiles({ name: 'sample.jpg', mimeType: 'image/jpeg', buffer: image })
  assert.equal(photoWrites(), 0)
  await click('#recipe-photo-cancel')
  await value('#recipe-name', '尚未保存的文字')
  await click('#recipe-manage-photo')
  assert.equal(await page.locator('#recipe-photo-preview').isVisible(), false)
  await click('#recipe-photo-cancel')
  await discardEditor()
  assert.equal(photoWrites(), 0)
  assert.equal(recipes[0].name, baseRecipe.name)
  console.log('PASS selecting and cancelling a photo neither uploads nor discards text')

  await click('#private-detail [data-action="manage-photo"]')
  await page.locator('#recipe-editor-photo-input').setInputFiles({ name: 'sample.jpg', mimeType: 'image/jpeg', buffer: image })
  await click('#recipe-photo-apply')
  assert.equal(photoWrites(), 0)
  await discardEditor()
  assert.equal(photoWrites(), 0)
  console.log('PASS applying a photo remains a draft until recipe save; discard has no writes')

  await click('#private-detail [data-action="back"]')
  await click('#private-new-recipe')
  await page.locator('#recipe-name').fill('新建照片重试菜谱')
  await page.locator('.ingredient-name').fill('鸡蛋')
  await page.locator('.ingredient-quantity').fill('1')
  await page.locator('.ingredient-unit').fill('个')
  await page.locator('.step-text').fill('煮熟')
  await click('#recipe-manage-photo')
  await page.locator('#recipe-editor-photo-input').setInputFiles({ name: 'sample.jpg', mimeType: 'image/jpeg', buffer: image })
  await click('#recipe-photo-apply')
  photoFailure = true
  await click('#recipe-save')
  await text('#recipes-status', '不会重复创建菜谱')
  await value('#recipe-name', '新建照片重试菜谱')
  assert.equal(recipeCreates(), 1)
  assert.equal(photoWrites(), 1)
  await click('#recipe-save')
  await page.locator('#recipe-editor').waitFor({ state: 'hidden' })
  assert.equal(recipeCreates(), 1)
  assert.equal(photoWrites(), 2)
  assert.ok(recipes.find(item => item.name === '新建照片重试菜谱').photo)
  console.log('PASS failed photo upload preserves drafts and retries the same created recipe')

  await click('#private-detail [data-action="manage-photo"]')
  await click('#recipe-photo-remove')
  await click('#recipe-photo-cancel')
  assert.equal(photoWrites(), 2)
  await click('#recipe-manage-photo')
  await click('#recipe-photo-remove')
  await click('#recipe-photo-apply')
  assert.equal(photoWrites(), 2)
  await click('#recipe-save')
  await page.locator('#recipe-editor').waitFor({ state: 'hidden' })
  assert.equal(photoWrites(), 3)
  assert.equal(recipes.find(item => item.name === '新建照片重试菜谱').photo, null)
  console.log('PASS photo removal is staged and only committed by recipe save')

  await click('#private-detail [data-action="back"]')
  await click('#private-import-toggle')
  await page.locator('#import-url').fill('https://example.com/recipe')
  await click('#import-submit')
  await visible('#private-detail [data-action="edit-draft"]')
  assert.equal(recipeCreates(), 1)
  await click('#private-detail [data-action="edit-draft"]')
  await page.locator('#recipe-name').fill('未保存的导入修改')
  await click('#recipe-cancel')
  await visible('#recipe-leave-dialog')
  await click('#recipe-leave-dialog button[value="continue"]')
  await value('#recipe-name', '未保存的导入修改')
  await discardEditor()
  await text('#private-title', '导入草稿番茄蛋')
  await click('#private-detail [data-action="confirm-import"]')
  await text('#private-title', '导入草稿番茄蛋')
  await page.waitForFunction(() => document.querySelector('#private-detail [data-action="edit"]'))
  assert.equal(recipeCreates(), 2)
  console.log('PASS import parses without saving, edit has discard confirmation, and confirm saves once')

  await click('#private-detail [data-action="edit"]')
  await page.locator('#recipe-name').fill('过期后保留的草稿')
  saveExpiry = true
  await click('#recipe-save')
  await visible('#screen-auth')
  await visible('#auth-expired')
  await page.locator('#auth-username').fill('mock_user')
  await page.locator('#auth-password').fill('mockpass123')
  await click('#auth-submit')
  await visible('#auth-enter')
  await click('#auth-enter')
  await visible('#recipe-editor')
  await value('#recipe-name', '过期后保留的草稿')
  await click('#recipe-save')
  await page.locator('#recipe-editor').waitFor({ state: 'hidden' })
  assert.ok(recipes.some(item => item.name === '过期后保留的草稿'))
  console.log('PASS session expiration preserves editor draft and same-account sign-in resumes it')

  await click('#private-detail [data-action="edit"]')
  await page.locator('#recipe-name').fill('自然过期保留的草稿')
  await page.evaluate(() => {
    const key = 'yirenshi.web.account-session'
    const current = JSON.parse(sessionStorage.getItem(key))
    current.expiresAt = '2000-01-01T00:00:00.000Z'
    sessionStorage.setItem(key, JSON.stringify(current))
  })
  await click('#recipe-save')
  await visible('#auth-expired')
  await page.locator('#auth-username').fill('mock_user')
  await page.locator('#auth-password').fill('mockpass123')
  await click('#auth-submit')
  await visible('#auth-enter')
  await click('#auth-enter')
  await visible('#recipe-editor')
  await value('#recipe-name', '自然过期保留的草稿')
  await discardEditor()
  console.log('PASS locally expired sessions retain drafts as API-expired sessions do')

  await click('#private-detail [data-action="edit"]')
  await page.locator('#recipe-name').fill('账号隔离草稿')
  const writesBeforeSwitch = calls.filter(call => call.method === 'PATCH').length
  await page.evaluate(() => {
    const key = 'yirenshi.web.account-session'
    const current = JSON.parse(sessionStorage.getItem(key))
    current.user = { ...current.user, id: 'mock-other-user', username: 'mock_other' }
    sessionStorage.setItem(key, JSON.stringify(current))
  })
  await click('#recipe-save')
  await text('#recipes-status', '账号已切换')
  assert.equal(calls.filter(call => call.method === 'PATCH').length, writesBeforeSwitch)
  await page.evaluate(session => sessionStorage.setItem('yirenshi.web.account-session', JSON.stringify(session)), session)
  await discardEditor()
  console.log('PASS changing account never sends the original account draft to the new account')

  for (const width of [360, 390, 420]) {
    await page.setViewportSize({ width, height: 844 })
    await click('#private-detail [data-action="edit"]')
    await click('#recipe-manage-photo')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    assert.equal(overflow, false, `${width}px photo screen overflow`)
    await page.screenshot({ path: resolve(screenshots, `photo-${width}-light.png`), fullPage: false })
    await click('#recipe-photo-cancel')
    await click('#recipe-cancel')
  }
  await page.emulateMedia({ colorScheme: 'dark' })
  await click('#private-detail [data-action="edit"]')
  await click('#recipe-manage-photo')
  await page.screenshot({ path: resolve(screenshots, 'photo-420-dark.png'), fullPage: false })
  await click('#recipe-photo-cancel')
  await click('#recipe-cancel')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  console.log('PASS 360/390/420 and dark photo pages have no horizontal overflow or page errors')

  await page.evaluate(() => { sessionStorage.removeItem('yirenshi.web.account-session'); location.hash = 'settings' })
  await visible('#settings-root')
  await click('#settings-my-recipes')
  await visible('#auth-form')
  await click('#auth-back')
  await visible('#settings-root')
  await click('[data-settings-open="account"]')
  await click('#settings-account')
  await click('#auth-mode-register')
  await page.locator('#auth-username').fill('mock_user')
  await page.locator('#auth-password').fill('mockpass123')
  await page.locator('#auth-confirm').fill('mockpass123')
  await click('#auth-submit')
  await visible('#auth-enter')
  await click('#auth-enter')
  await visible('#settings-page-account')
  assert.ok(page.url().endsWith('#settings'))
  console.log('PASS cancelling personal-recipe login cannot send a later settings registration to recipes')
  assert.deepEqual(failures, [])
  console.log(`VISUAL_SCREENSHOTS ${screenshots}`)
  console.log(`ISOLATED_BROWSER_CHECKS_PASSED API calls=${calls.length}`)
} finally {
  await context.close()
  await browser.close()
  await new Promise(resolve => server.close(resolve))
}
