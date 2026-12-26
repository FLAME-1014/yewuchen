import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const storage = new Map<string, string>()
let failWrites = false
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failWrites) throw new Error('quota exceeded')
      storage.set(key, value)
    },
  },
})

const {
  createLocalBackup,
  defaultLocalData,
  deleteQuickMeal,
  isQuickMeal,
  isSelfCookedMeal,
  loadLocalData,
  localBackupSummary,
  parseLocalBackup,
  parseLocalData,
  quickMealDaySnapshot,
  saveLocalData,
  saveQuickMealWithState,
  selfCookedMealCount,
  undoQuickMealDeletion,
} = await import('../src/local-data.ts')
const webRoot = fileURLToPath(new URL('..', import.meta.url))

const draft = { day: '2026-12-24', mealSlot: 'lunch' as const, manualMealName: '附近的牛肉面' }

test.beforeEach(() => { storage.clear(); failWrites = false })

test('slot-only lunch survives storage and backup, then accepts a name on the original record', () => {
  const slot = { day: draft.day, mealSlot: draft.mealSlot }
  const first = saveQuickMealWithState(defaultLocalData(), slot, {}, '2026-12-24T05:00:00.000Z')
  const meal = first.cookedMeals[0]!
  assert.equal(meal.recipeName, '')
  assert.equal(meal.manualMealName, undefined)
  assert.equal(meal.photoId, undefined)
  assert.equal(isQuickMeal(meal), true)
  assert.equal(selfCookedMealCount(first.cookedMeals), 0)
  assert.deepEqual(first.life.states, [])
  saveLocalData(first)
  assert.deepEqual(loadLocalData(), first)
  const restored = parseLocalBackup(JSON.stringify(createLocalBackup(loadLocalData()))).data
  assert.deepEqual(restored, first)
  const removed = deleteQuickMeal(restored, meal.id)
  assert.deepEqual(undoQuickMealDeletion(removed.data, removed.meal, JSON.stringify(removed.data)), first)
  assert.throws(() => saveQuickMealWithState(restored, { ...slot, id: meal.id, manualMealName: '  ' }), /填写菜名/)
  const named = saveQuickMealWithState(restored, { ...draft, id: meal.id, manualMealName: '  拌面  ' })
  assert.deepEqual(named.cookedMeals, [{ ...meal, recipeName: '拌面', manualMealName: '拌面' }])
  assert.throws(() => saveQuickMealWithState(named, { ...slot, id: meal.id }), /填写菜名/)
  assert.throws(() => saveQuickMealWithState(named, { ...draft, id: 'stale-id' }), /已变化/)
  assert.deepEqual(parseLocalBackup(JSON.stringify(createLocalBackup(named))).data, named)
})

test('blank names are valid only for a new manual slot and never relax historical meal validation', () => {
  const first = saveQuickMealWithState(defaultLocalData(), { ...draft, manualMealName: '   ' })
  const meal = first.cookedMeals[0]!
  assert.equal(meal.manualMealName, undefined)
  for (const invalid of [{ selfCooked: true }, { selfCooked: undefined }, { recipeId: 'tomato-egg' },
    { manualMealName: ' ' }, { recipeName: ' ' }, { recipeName: '无对应手填菜名' }]) {
    assert.equal(parseLocalData({ ...first, cookedMeals: [{ ...meal, ...invalid }] }), null)
  }
  assert.equal(parseLocalData({ ...first, cookedMeals: [meal, { ...meal, id: 'duplicate', recipeId: 'manual-meal:duplicate' }] }), null)
})

test('naming a photo-only meal keeps the photo, daily state and neighbouring cooked meal', () => {
  const breakfast = { id: 'cooked', day: draft.day, mealSlot: 'breakfast' as const, recipeId: 'oats',
    recipeName: '燕麦', selfCooked: true, completedAt: '2026-12-24T00:00:00.000Z' }
  const first = saveQuickMealWithState({ ...defaultLocalData(), cookedMeals: [breakfast] }, {
    ...draft, manualMealName: '', photoId: 'lunch-photo', photoMime: 'image/png',
  }, { mood: 4, energy: 3, note: '午餐短记' })
  const lunch = first.cookedMeals[1]!
  const named = saveQuickMealWithState(first, { ...draft, id: lunch.id })
  assert.deepEqual(named.cookedMeals, [breakfast, { ...lunch, recipeName: draft.manualMealName, manualMealName: draft.manualMealName }])
  assert.deepEqual(named.life, first.life)
  assert.equal(selfCookedMealCount(named.cookedMeals), 1)
  assert.throws(() => saveQuickMealWithState(first, { day: draft.day, mealSlot: 'breakfast' }), /已有自炊/)
})

test('saves a non-self-cooked meal with stable id and edits the same slot in place', () => {
  const first = saveQuickMealWithState(defaultLocalData(), draft, {}, '2026-12-24T05:00:00.000Z')
  const meal = first.cookedMeals[0]!
  assert.equal(meal.selfCooked, false)
  assert.equal(meal.manualMealName, draft.manualMealName)
  assert.equal(meal.mealSlot, 'lunch')
  assert.equal(isQuickMeal(meal), true)

  const edited = saveQuickMealWithState(first, { ...draft, id: meal.id, manualMealName: '换成了盖饭' })
  assert.equal(edited.cookedMeals.length, 1)
  assert.equal(edited.cookedMeals[0]?.id, meal.id)
  assert.equal(edited.cookedMeals[0]?.manualMealName, '换成了盖饭')
  assert.equal(edited.cookedMeals[0]?.completedAt, meal.completedAt)
})

test('rejects a same-slot self-cooked or legacy record without changing it', () => {
  const oldMeal = {
    id: 'legacy-dinner', day: draft.day, mealSlot: 'lunch', recipeId: 'tomato-egg', recipeName: '番茄炒蛋',
    completedAt: '2026-12-24T05:00:00.000Z',
  }
  assert.equal(isSelfCookedMeal(oldMeal), true)
  assert.throws(() => saveQuickMealWithState({ ...defaultLocalData(), cookedMeals: [oldMeal] }, draft), /已有自炊或历史记录/)
  assert.equal(oldMeal.recipeName, '番茄炒蛋')
})

test('merges only entered daily state fields and preserves all blank values', () => {
  const original = {
    ...defaultLocalData(),
    life: { ...defaultLocalData().life, states: [{ day: draft.day, mood: 4, energy: 2, note: '原有短记' }] },
  }
  const changed = saveQuickMealWithState(original, draft, { mood: 5 })
  assert.deepEqual(changed.life.states, [{ day: draft.day, mood: 5, energy: 2, note: '原有短记' }])
  const updated = saveQuickMealWithState(original, draft, { energy: 5, note: '今天状态更新' })
  assert.deepEqual(updated.life.states, [{ day: draft.day, mood: 4, energy: 5, note: '今天状态更新' }])
  assert.deepEqual(saveQuickMealWithState(original, draft).life.states, original.life.states)
  assert.deepEqual(original.life.states, [{ day: draft.day, mood: 4, energy: 2, note: '原有短记' }])
})

test('quick meals are excluded from self-cooked counts while old meals retain legacy meaning', () => {
  const saved = saveQuickMealWithState(defaultLocalData(), draft)
  const oldMeal = {
    id: 'legacy-breakfast', day: draft.day, mealSlot: 'breakfast' as const, recipeId: 'oats', recipeName: '燕麦',
    completedAt: '2026-12-24T00:00:00.000Z',
  }
  const meals = [...saved.cookedMeals, oldMeal]
  assert.equal(selfCookedMealCount(meals), 1)
  assert.equal(selfCookedMealCount(meals, [draft.day]), 1)
  const backup = localBackupSummary({
    kind: 'yirenshi-web-local-backup', version: 4, sourceVersion: 4, exportedAt: '2026-12-24T00:00:00.000Z',
    data: { ...defaultLocalData(), cookedMeals: meals },
    shopping: { version: 1, publicSelections: [], privateSelections: [], items: [], boughtKeys: [], dirty: false },
  })
  assert.match(backup, /自炊餐次：备份 1 餐/)
})

test('Web v1-v4 data and backups remain readable; missing selfCooked stays historical', () => {
  const base = { welcomeSeen: true, theme: 'light', goals: { waterMl: 2000, sleepMinutes: 480, workoutMinutes: 30 } }
  const oldMeal = {
    id: 'old-meal', day: draft.day, mealSlot: 'breakfast', recipeId: 'oats', recipeName: '燕麦',
    completedAt: '2026-12-24T00:00:00.000Z',
  }
  for (const version of [1, 2, 3, 4]) {
    const data = {
      version, ...base,
      ...(version >= 2 ? { entries: [] } : {}),
      ...(version >= 3 ? { favoriteRecipeIds: [], cookedMeals: [oldMeal] } : {}),
      ...(version === 4 ? { life: defaultLocalData().life } : {}),
    }
    const parsed = parseLocalData(data)
    assert.ok(parsed, 'v' + version + ' local data should parse')
    if (version >= 3) {
      assert.equal(parsed.cookedMeals[0]?.selfCooked, undefined)
      assert.equal(selfCookedMealCount(parsed.cookedMeals), 1)
    } else assert.equal(parsed.cookedMeals.length, 0)

    const backup = parseLocalBackup(JSON.stringify({
      kind: 'yirenshi-web-local-backup', version, exportedAt: '2026-12-24T00:00:00.000Z', data,
      ...(version >= 3 ? { shopping: { version: 1, publicSelections: [], privateSelections: [], items: [], boughtKeys: [], dirty: false } } : {}),
    }))
    assert.equal(backup.sourceVersion, version)
    if (version >= 3) assert.equal(selfCookedMealCount(backup.data.cookedMeals), 1)
  }

  const newData = saveQuickMealWithState(defaultLocalData(), draft, {}, '2026-12-24T05:00:00.000Z')
  const parsedNew = parseLocalData(JSON.parse(JSON.stringify(newData)))
  assert.equal(parsedNew?.cookedMeals[0]?.selfCooked, false)
  assert.equal(parsedNew?.cookedMeals[0]?.manualMealName, draft.manualMealName)
  const withPhotoReference = parseLocalData({
    ...newData,
    cookedMeals: [{ ...newData.cookedMeals[0], photoId: 'meal-photo-1', photoMime: 'image/jpeg' }],
  })
  assert.equal(withPhotoReference?.cookedMeals[0]?.photoId, 'meal-photo-1')
  assert.equal(withPhotoReference?.cookedMeals[0]?.photoMime, 'image/jpeg')
})

test('delete and eight-second undo restore the same record only when the snapshot is unchanged', () => {
  const data = saveQuickMealWithState(defaultLocalData(), draft, {}, '2026-12-24T05:00:00.000Z')
  const id = data.cookedMeals[0]!.id
  const removed = deleteQuickMeal(data, id)
  assert.equal(removed.data.cookedMeals.length, 0)
  const snapshot = JSON.stringify(removed.data)
  const restored = undoQuickMealDeletion(removed.data, removed.meal, snapshot)
  assert.deepEqual(restored.cookedMeals, data.cookedMeals)
  assert.throws(() => undoQuickMealDeletion({ ...removed.data, theme: 'dark' }, removed.meal, snapshot), /资料在删除后已变化/)
})

test('storage failure leaves persisted data unchanged and the draft object available for retry', () => {
  const original = defaultLocalData()
  saveLocalData(original)
  const saved = storage.values().next().value as string
  const formDraft = { ...draft }
  const candidate = saveQuickMealWithState(original, formDraft, { mood: 3 })
  failWrites = true
  assert.throws(() => saveLocalData(candidate), /浏览器无法保存本地资料/)
  assert.equal(storage.values().next().value, saved)
  assert.deepEqual(formDraft, draft)
  assert.equal(original.cookedMeals.length, 0)
})

test('today and history expose補记 labels, edit/delete, conflict feedback, and the undo window', async () => {
  const [html, source] = await Promise.all([
    readFile(webRoot + '/index.html', 'utf8'),
    readFile(webRoot + '/src/main.ts', 'utf8'),
  ])
  assert.match(html, /id="quick-meal-open"[^>]*>快捷补记一餐/)
  assert.match(html, /留空的状态字段会保留当天原值/)
  assert.match(source, /补记 · 非自炊/)
  assert.match(source, /data-edit-quick-meal/)
  assert.match(source, /data-delete-quick-meal/)
  assert.match(source, /已有自炊或历史记录/)
  assert.match(source, /window\.setTimeout\(hideQuickMealUndo, 8000\)/)
  const changed = saveQuickMealWithState(defaultLocalData(), draft, { mood: 4 })
  assert.notEqual(quickMealDaySnapshot(changed, draft.day), quickMealDaySnapshot(defaultLocalData(), draft.day))
})
