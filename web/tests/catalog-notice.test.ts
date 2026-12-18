import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const { catalogNoticeState } = await import('../src/catalog-notice.ts')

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

test('the catalog notice lives in the public recipes panel, not in the private panel', async () => {
  const html = await readFile(new URL('index.html', `file:///${webRoot.replaceAll('\\', '/')}/`), 'utf8')
  const publicPanel = html.slice(html.indexOf('id="public-recipes-panel"'), html.indexOf('id="private-recipes-panel"'))
  const privatePanel = html.slice(html.indexOf('id="private-recipes-panel"'))
  assert.match(publicPanel, /id="catalog-status"/, 'catalog notice must render inside #public-recipes-panel')
  assert.doesNotMatch(privatePanel, /id="catalog-status"/, 'catalog notice must not render inside #private-recipes-panel')
  assert.match(publicPanel, /id="catalog-status"[^>]*role="status"[^>]*aria-live="polite"/)
  assert.match(publicPanel, /id="catalog-status"[^>]*hidden/)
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
