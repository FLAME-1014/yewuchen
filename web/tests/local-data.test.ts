import assert from 'node:assert/strict'
import test from 'node:test'

const storage = new Map<string, string>()
let lastReadKey = ''
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => {
      lastReadKey = key
      return storage.get(key) ?? null
    },
    setItem: (key: string, value: string) => storage.set(key, value),
  },
})

const { createLocalBackup, defaultLocalData, deleteHealthEntry, loadLocalData, localBackupSummary, parseLocalBackup, saveCookedMeal, saveHealthEntry, saveLocalData } =
  await import('../src/local-data.ts')
const { emptyShoppingState } = await import('../src/shopping-state.ts')

test.beforeEach(() => storage.clear())

test('migrates existing local preferences to an empty health journal', () => {
  loadLocalData()
  storage.set(lastReadKey, JSON.stringify({
    version: 1,
    welcomeSeen: true,
    theme: 'dark',
    goals: { waterMl: 2250, sleepMinutes: 450, workoutMinutes: 35 },
  }))

  assert.deepEqual(loadLocalData(), {
    ...defaultLocalData(),
    version: 4,
    welcomeSeen: true,
    theme: 'dark',
    goals: { waterMl: 2250, sleepMinutes: 450, workoutMinutes: 35 },
    entries: [],
    favoriteRecipeIds: [],
    cookedMeals: [],
  })
})

test('saves valid local health entries and rejects invalid ranges or calendar dates', () => {
  const data = {
    ...defaultLocalData(),
    entries: [
      { id: 'water-1', kind: 'water', day: '2026-12-09', amount: 250, start: '', end: '', label: '' },
      { id: 'sleep-1', kind: 'sleep', day: '2026-12-09', amount: 450, start: '23:30', end: '07:00', label: '' },
      { id: 'workout-1', kind: 'workout', day: '2026-12-09', amount: 30, start: '', end: '', label: '跑步' },
    ],
  }

  saveLocalData(data)
  assert.deepEqual(loadLocalData().entries, data.entries)
  assert.throws(() => saveLocalData({
    ...data,
    entries: [{ id: 'water-2', kind: 'water', day: '2026-02-30', amount: 250, start: '', end: '', label: '' }],
  }), /本地资料格式无效/)
  assert.throws(() => saveLocalData({
    ...data,
    entries: [{ id: 'sleep-2', kind: 'sleep', day: '2026-12-09', amount: 30, start: '23:30', end: '07:00', label: '' }],
  }), /本地资料格式无效/)
})

test('round-trips local records and current shopping work through a backup without account data', () => {
  const data = {
    ...defaultLocalData(),
    entries: [{ id: 'water-1', kind: 'water', day: '2026-12-09', amount: 500, start: '', end: '', label: '' }],
    favoriteRecipeIds: ['tomato-egg'],
    cookedMeals: [{
      id: 'meal-1', day: '2026-12-09', mealSlot: 'dinner', recipeId: 'tomato-egg',
      recipeName: '番茄炒蛋', completedAt: '2026-12-09T12:00:00.000Z',
    }],
  }
  const shopping = {
    ...emptyShoppingState(),
    publicSelections: [{ recipeId: 'tomato-egg', servings: 2 }],
    items: [{ name: '番茄', quantity: 4, unit: '个' }],
    boughtKeys: ['["番茄","个"]'],
  }
  const backup = createLocalBackup(data, shopping)
  const parsed = parseLocalBackup(JSON.stringify(backup))

  assert.equal(backup.version, 4)
  assert.deepEqual(parsed.data.entries, data.entries)
  assert.deepEqual(parsed.data.favoriteRecipeIds, data.favoriteRecipeIds)
  assert.deepEqual(parsed.data.cookedMeals, data.cookedMeals)
  assert.deepEqual(parsed.shopping, shopping)
  assert.equal(JSON.stringify(backup).includes('token'), false)
  assert.equal(JSON.stringify(backup).includes('apiBaseUrl'), false)
  assert.equal(JSON.stringify(backup).includes('username'), false)
})

test('keeps only private recipe references in a backup and marks shopping for regeneration', () => {
  const shopping = {
    ...emptyShoppingState(),
    publicSelections: [{ recipeId: 'tomato-egg', servings: 1 }],
    privateSelections: [{ recipeId: 'private-recipe-id', servings: 2 }],
    items: [{ name: '私房配料名称', quantity: 3, unit: '份' }],
    boughtKeys: ['["私房配料名称","份"]'],
  }

  const backup = createLocalBackup(defaultLocalData(), shopping)
  const serialized = JSON.stringify(backup)
  const parsed = parseLocalBackup(serialized)

  assert.equal(serialized.includes('私房配料名称'), false)
  assert.deepEqual(parsed.shopping.privateSelections, [{ recipeId: 'private-recipe-id', servings: 2 }])
  assert.deepEqual(parsed.shopping.items, [])
  assert.deepEqual(parsed.shopping.boughtKeys, [])
  assert.equal(parsed.shopping.dirty, true)
  assert.match(localBackupSummary(parsed), /重新生成并核对/)
})

test('reads version 1 backups and initializes their health journal empty', () => {
  const backup = {
    kind: 'yirenshi-web-local-backup',
    version: 1,
    exportedAt: '2026-12-08T12:00:00.000Z',
    data: {
      version: 1,
      welcomeSeen: true,
      theme: 'light',
      goals: { waterMl: 2000, sleepMinutes: 480, workoutMinutes: 30 },
    },
  }

  const parsed = parseLocalBackup(JSON.stringify(backup))
  assert.deepEqual(parsed.data.entries, [])
  assert.deepEqual(parsed.data.favoriteRecipeIds, [])
  assert.deepEqual(parsed.data.cookedMeals, [])
  assert.deepEqual(parsed.shopping, emptyShoppingState())
})

test('reads version 2 backups and initializes newer local collections empty', () => {
  const backup = {
    kind: 'yirenshi-web-local-backup',
    version: 2,
    exportedAt: '2026-12-08T12:00:00.000Z',
    data: {
      version: 2,
      welcomeSeen: true,
      theme: 'dark',
      goals: { waterMl: 2000, sleepMinutes: 480, workoutMinutes: 30 },
      entries: [{ id: 'water-1', kind: 'water', day: '2026-12-08', amount: 250, start: '', end: '', label: '' }],
    },
  }

  const parsed = parseLocalBackup(JSON.stringify(backup))
  assert.equal(parsed.data.version, 4)
  assert.equal(parsed.data.entries.length, 1)
  assert.deepEqual(parsed.data.favoriteRecipeIds, [])
  assert.deepEqual(parsed.data.cookedMeals, [])
})

test('edits the same sleep directly but confirms before replacing another record for the night', () => {
  const current = [{ id: 'sleep-1', kind: 'sleep' as const, day: '2026-12-09', amount: 450, start: '23:30', end: '07:00', label: '' }]
  const next = { kind: 'sleep' as const, day: '2026-12-09', amount: 510, start: '23:30', end: '08:00', label: '' }

  const withinThreshold = saveHealthEntry(current, { ...next, id: 'sleep-1', amount: 480, end: '07:30' })
  assert.deepEqual(withinThreshold, {
    saved: [{ ...next, id: 'sleep-1', amount: 480, end: '07:30' }],
  })
  assert.deepEqual(saveHealthEntry(current, { ...next, id: 'sleep-1' }), { saved: [{ ...next, id: 'sleep-1' }] })
  assert.deepEqual(saveHealthEntry(current, next), { requiresConfirmation: true })
  assert.deepEqual(saveHealthEntry(current, { ...next, id: 'sleep-new' }), { requiresConfirmation: true })
  assert.deepEqual(saveHealthEntry(current, { ...next, id: 'sleep-new' }, true), {
    saved: [{ ...next, id: 'sleep-1' }],
  })
})

test('keeps one stable cooked-meal record for a repeated session submission and rejects a slot collision', () => {
  const first = saveCookedMeal([], {
    day: '2026-12-09', mealSlot: 'dinner', recipeId: 'tomato-egg', recipeName: '番茄炒蛋',
    sessionId: 'session-1', recipeIds: ['tomato-egg', 'tomato-tofu-soup'],
  }, '2026-12-09T12:00:00.000Z')
  const repeated = saveCookedMeal(first, {
    day: '2026-12-09', mealSlot: 'dinner', recipeId: 'tomato-egg', recipeName: '番茄炒蛋',
    sessionId: 'session-1', recipeIds: ['tomato-egg', 'tomato-tofu-soup'],
  }, '2026-12-09T13:00:00.000Z')

  assert.deepEqual(repeated, first)
  assert.equal(repeated[0].id, first[0].id)
  assert.throws(() => saveCookedMeal(first, {
    day: '2026-12-09', mealSlot: 'dinner', recipeId: 'tomato-noodle', recipeName: '番茄鸡蛋面', sessionId: 'session-2',
  }), /这个餐次已有记录/)
})

test('restores a version 3 backup without losing older meal or shopping work', () => {
  const data = {
    ...defaultLocalData(), version: 3, life: undefined,
    favoriteRecipeIds: ['tomato-egg'],
    cookedMeals: [{ id: 'old-meal', day: '2026-12-09', mealSlot: 'dinner', recipeId: 'tomato-egg', recipeName: '番茄炒蛋', completedAt: '2026-12-09T12:00:00.000Z' }],
  }
  const shopping = { ...emptyShoppingState(), publicSelections: [{ recipeId: 'tomato-egg', servings: 1 }] }
  const parsed = parseLocalBackup(JSON.stringify({ kind: 'yirenshi-web-local-backup', version: 3, exportedAt: '2026-12-09T12:00:00.000Z', data, shopping }))
  assert.deepEqual(parsed.data.cookedMeals, data.cookedMeals)
  assert.deepEqual(parsed.data.favoriteRecipeIds, data.favoriteRecipeIds)
  assert.deepEqual(parsed.shopping, shopping)
  assert.deepEqual(parsed.data.life, defaultLocalData().life)
})

test('edits and deletes a record by id while preserving other records', () => {
  const current = [
    { id: 'water-1', kind: 'water' as const, day: '2026-12-09', amount: 250, start: '', end: '', label: '' },
    { id: 'water-2', kind: 'water' as const, day: '2026-12-09', amount: 500, start: '', end: '', label: '' },
  ]
  assert.deepEqual(saveHealthEntry(current, { ...current[0], amount: 300 }), { saved: [
    { ...current[1] },
    { ...current[0], amount: 300 },
  ] })
  assert.deepEqual(deleteHealthEntry(current, 'water-1'), [current[1]])
})
