import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const { catalogEmptyState, catalogNoticeState } = await import('../src/catalog-notice.ts')

const webRoot = fileURLToPath(new URL('..', import.meta.url))
const offlineFallbackCopy = '在线菜谱暂不可用，当前显示随页面提供的离线版本。'

test('offline fallback notice is visible, informational and keeps its original copy', () => {
  assert.deepEqual(catalogNoticeState(offlineFallbackCopy, 15), {
    text: offlineFallbackCopy,
    hidden: false,
    tone: 'info',
  })
})

test('a catalog that also fails the offline bundle is an error notice', () => {
  const state = catalogNoticeState('无法读取在线或离线菜谱：网络错误', 0)
  assert.equal(state.hidden, false)
  assert.equal(state.tone, 'error')
})

test('no catalog notice is rendered while the online catalog succeeds', () => {
  assert.deepEqual(catalogNoticeState(null, 15), { text: '', hidden: true, tone: 'info' })
})

test('empty catalog and a filter with no matches have different empty-state copy', () => {
  assert.deepEqual(catalogEmptyState(0), {
    title: '当前没有公共菜谱', description: '当前菜谱目录中暂无可展示的内容。',
  })
  assert.deepEqual(catalogEmptyState(15), {
    title: '没有匹配的菜谱', description: '换个搜索词或放宽筛选条件。',
  })
})

test('the catalog notice lives in the public recipes panel, not in the private panel', async () => {
  const html = await readFile(new URL('index.html', `file:///${webRoot.replaceAll('\\', '/')}/`), 'utf8')
  const publicPanel = html.slice(html.indexOf('id="public-recipes-panel"'), html.indexOf('id="private-recipes-panel"'))
  const privatePanel = html.slice(html.indexOf('id="private-recipes-panel"'))
  assert.match(publicPanel, /id="catalog-status"/, 'catalog notice must render inside #public-recipes-panel')
  assert.doesNotMatch(privatePanel, /id="catalog-status"/, 'catalog notice must not render inside #private-recipes-panel')
  assert.match(publicPanel, /id="catalog-status"[^>]*role="status"[^>]*aria-live="polite"/)
  assert.match(publicPanel, /id="catalog-status"[^>]*hidden/)
  assert.match(publicPanel, /id="public-recipes-loading"[^>]*role="status"[^>]*aria-live="polite"[^>]*hidden/)
  assert.match(publicPanel, /正在读取公共菜谱…/)
  assert.match(publicPanel, /id="public-recipes-empty"[^>]*hidden/)
  // The legacy carrier stays where private/shopping/local-data copy still needs it.
  assert.match(privatePanel, /id="recipes-status"/)
})

test('catalog failure copy is never written into the private-panel status line', async () => {
  const source = await readFile(new URL('src/main.ts', `file:///${webRoot.replaceAll('\\', '/')}/`), 'utf8')
  for (const line of source.split('\n')) {
    if (!line.includes('#recipes-status')) continue
    assert.doesNotMatch(line, /catalogLoadError/, `#recipes-status must not carry catalog copy: ${line.trim()}`)
  }
  assert.match(source, /renderCatalogNotice\(\)/)
  assert.match(source, /required<HTMLElement>\('#catalog-status'\)/)
})

test('catalog request loading hides the empty result until loading finishes', async () => {
  const source = await readFile(join(webRoot, 'src/main.ts'), 'utf8')
  assert.match(source, /if \(!catalogInstalled\) \{\s*publicRecipesLoading\.hidden = false/)
  assert.match(source, /publicRecipesEmpty\.hidden = loading \|\| cards\.length > 0/)
  assert.match(source, /if \(loading\) publicRecipeCount\.textContent = '正在读取…'/)
  assert.match(source, /publicRecipesLoading\.hidden = true/)
})

test('empty-state copy is selected from directory contents after filter rendering', async () => {
  const source = await readFile(join(webRoot, 'src/main.ts'), 'utf8')
  assert.match(source, /const emptyState = catalogEmptyState\(catalogRecipes\.length\)/)
  assert.match(source, /publicRecipesEmptyTitle\.textContent = emptyState\.title/)
  assert.match(source, /publicRecipesEmptyDescription\.textContent = emptyState\.description/)
})

test('backend catalog failures attempt offline fallback before showing catalog failure copy', async () => {
  const source = await readFile(join(webRoot, 'src/main.ts'), 'utf8')
  assert.match(source, /await readCatalog\('backend'\)[\s\S]*catch \{\s*try \{\s*const catalog = await readCatalog\('local'\)/)
  assert.match(source, /catalogLoadError = '在线菜谱暂不可用，当前显示随页面提供的离线版本。'/)
  assert.match(source, /无法读取在线或离线菜谱：/)
})
