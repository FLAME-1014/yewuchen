import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { discoverPublicRecipes, publicRecipeCardContent, readCatalog } from '../src/recipes.ts'
import type { PublicCatalog } from '../src/recipes.ts'

const projectRoot = resolve(fileURLToPath(new URL('../../', import.meta.url)))

async function availablePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  await new Promise<void>((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()))
  return address.port
}

async function waitForCatalog(baseUrl: string, child: ChildProcess, getOutput: () => string): Promise<void> {
  const deadline = Date.now() + 15000
  let lastError = '后端尚未响应。'
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`后端在启动时退出（${child.exitCode}）：${getOutput()}`)
    try {
      const response = await fetch(`${baseUrl}/catalog/manifest`, { signal: AbortSignal.timeout(1000) })
      if (response.ok) return
      lastError = `HTTP ${response.status}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 50))
  }
  throw new Error(`等待后端目录超时（${lastError}）：${getOutput()}`)
}

async function stopBackend(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise<void>((resolveExit) => child.once('exit', () => resolveExit()))
  child.kill()
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    exited,
    new Promise<void>((resolveDelay) => { timer = setTimeout(resolveDelay, 3000) }),
  ])
  if (timer) clearTimeout(timer)
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
}

test('real backend catalog data reaches the Web public recipe card content', async (t) => {
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'yirenshi-web-catalog-'))
  assert.ok(resolve(temporaryRoot).startsWith(resolve(tmpdir()) + sep), '临时目录必须位于系统临时目录下')
  const port = await availablePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, [join(projectRoot, 'backend/server.cjs')], {
    cwd: projectRoot,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      HOST: '127.0.0.1',
      MEAL_DATA_DIR: join(temporaryRoot, 'data'),
      MEAL_CATALOG_DIR: join(temporaryRoot, 'catalog'),
      MEAL_CATALOG_SYNC: 'off',
      MEAL_CATALOG_REVIEWED_ONLY: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let backendOutput = ''
  child.stdout?.on('data', (chunk: Buffer) => { backendOutput += chunk.toString() })
  child.stderr?.on('data', (chunk: Buffer) => { backendOutput += chunk.toString() })
  t.after(async () => {
    await stopBackend(child)
    await rm(temporaryRoot, { recursive: true, force: true })
  })

  await waitForCatalog(baseUrl, child, () => backendOutput)
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => key === 'yirenshi.web.api-base-url' ? baseUrl : null },
  })
  t.after(() => {
    if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })

  const source = JSON.parse(await readFile(join(projectRoot, 'backend/data/recipes.json'), 'utf8')) as {
    recipes: Array<{ id: string; name: string; timeMinutes: number; servings: number; ingredients: Array<{ name: string }> }>
  }
  const expected = source.recipes[0]
  assert.ok(expected)

  const catalog = await readCatalog('backend') as PublicCatalog
  assert.match(catalog.revision, /^[0-9a-f]{64}$/)
  assert.ok(Number.isFinite(Date.parse(catalog.updatedAt)))
  assert.equal(catalog.recipes.length, source.recipes.length)

  const listed = discoverPublicRecipes(catalog.recipes, {
    query: '', difficulty: '', mealSlot: '', maxMinutes: null,
  })
  const visible = listed.find(({ recipe }) => recipe.id === expected.id)
  assert.ok(visible, `菜谱页浏览结果应包含后端菜谱 ${expected.id}`)
  const card = publicRecipeCardContent(visible.recipe, visible, false)
  assert.equal(card.title, expected.name)
  assert.equal(card.metadata, `${visible.recipe.difficulty === 'easy' ? '简单' : visible.recipe.difficulty === 'medium' ? '适中' : '较难'} · ${expected.timeMinutes} 分钟 · ${expected.servings} 人份`)
  assert.equal(card.ingredientPreview, expected.ingredients.map(({ name }) => name).join('、'))
})
