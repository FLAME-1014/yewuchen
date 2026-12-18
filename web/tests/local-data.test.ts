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
const { emptyShoppingState, loadShoppingState, saveShoppingState } = await import('../src/shopping-state.ts')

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
      recipeName: '番茄炒蛋', completedAt: '2026-12-09T12:00:00.000Z', actualMinutes: 25, rating: 4,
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

test('shows each current backup category as backup to local value to restore result', () => {
  const backupData = {
    ...defaultLocalData(),
    entries: [{ id: 'water-backup', kind: 'water' as const, day: '2026-12-09', amount: 250, start: '', end: '', label: '' }],
    cookedMeals: [{ id: 'meal-backup', day: '2026-12-09', mealSlot: 'dinner' as const, recipeId: 'tomato-egg', recipeName: '番茄炒蛋', completedAt: '2026-12-09T12:00:00.000Z' }],
    favoriteRecipeIds: ['tomato-egg'],
  }
  const backup = createLocalBackup(backupData)
  const current = { ...defaultLocalData(), goals: { waterMl: 2250, sleepMinutes: 510, workoutMinutes: 35 } }
  const summary = localBackupSummary(backup, current, emptyShoppingState())

  assert.match(summary, /每日目标：备份 2000 ml · 睡眠 480 分钟 · 运动 30 分钟 → 本机当前 2250 ml · 睡眠 510 分钟 · 运动 35 分钟 → 恢复后 2000 ml · 睡眠 480 分钟 · 运动 30 分钟/)
  assert.match(summary, /饮水记录：备份 1 条 → 本机当前 0 条 → 恢复后 1 条/)
  assert.match(summary, /睡眠记录：备份 0 条 → 本机当前 0 条 → 恢复后 0 条/)
  assert.match(summary, /运动记录：备份 0 条 → 本机当前 0 条 → 恢复后 0 条/)
  assert.match(summary, /自炊餐次：备份 1 餐 → 本机当前 0 餐 → 恢复后 1 餐/)
  assert.match(summary, /菜谱收藏：备份 1 道 → 本机当前 0 道 → 恢复后 1 道/)
  assert.match(summary, /单次计划：备份 0 项（已完成 0） → 本机当前 0 项（已完成 0） → 恢复后 0 项（已完成 0）/)
  assert.match(summary, /重复计划：备份 0 项 → 本机当前 0 项 → 恢复后 0 项/)
  assert.match(summary, /自定义习惯：备份 0 项 → 本机当前 0 项 → 恢复后 0 项/)
  assert.match(summary, /重复计划\/习惯执行：备份 完成 0 次 · 跳过 0 次 → 本机当前 完成 0 次 · 跳过 0 次 → 恢复后 完成 0 次 · 跳过 0 次/)
  assert.match(summary, /心情与精力短记：备份 0 天 → 本机当前 0 天 → 恢复后 0 天/)
  assert.match(summary, /提醒规则：备份 0 条启用 · 共 0 条 → 本机当前 0 条启用 · 共 0 条 → 恢复后 0 条启用 · 共 0 条/)
  assert.match(summary, /提醒处理记录：备份 0 次（稍后 0、忽略 0、打开 0） → 本机当前 0 次（稍后 0、忽略 0、打开 0） → 恢复后 0 次（稍后 0、忽略 0、打开 0）/)
  assert.match(summary, /烹饪续做：备份 无续做 → 本机当前 无续做 → 恢复后 无续做/)
  assert.match(summary, /公开菜谱选菜：备份 0 道 → 本机当前 0 道 → 恢复后 0 道/)
  assert.match(summary, /个人菜谱引用：备份 0 道 → 本机当前 0 道 → 恢复后 0 道/)
  assert.match(summary, /采购清单：备份 0 项 → 本机当前 0 项 → 恢复后 0 项/)
  assert.match(summary, /已买标记：备份 0 项 → 本机当前 0 项 → 恢复后 0 项/)
  assert.match(summary, /采购生成状态：备份 可直接使用 → 本机当前 可直接使用 → 恢复后 可直接使用/)
  assert.match(summary, /主题偏好：备份 跟随系统 → 本机当前 跟随系统 → 恢复后 跟随系统/)
  assert.match(summary, /首次使用引导：备份 未完成 → 本机当前 未完成 → 恢复后 未完成/)
  assert.match(summary, /浏览器通知权限：备份未包含 → 本机浏览器管理 → 恢复后系统权限保留，系统通知需重新启用/)
})

test('states legacy categories were absent and will be restored empty', () => {
  const backup = parseLocalBackup(JSON.stringify({
    kind: 'yirenshi-web-local-backup',
    version: 1,
    exportedAt: '2026-12-09T12:00:00.000Z',
    data: {
      version: 1,
      welcomeSeen: true,
      theme: 'light',
      goals: { waterMl: 2000, sleepMinutes: 480, workoutMinutes: 30 },
    },
  }))
  const current = {
    ...defaultLocalData(),
    entries: [{ id: 'water-current', kind: 'water' as const, day: '2026-12-09', amount: 250, start: '', end: '', label: '' }],
    cookedMeals: [{ id: 'meal-current', day: '2026-12-09', mealSlot: 'dinner' as const, recipeId: 'tomato-egg', recipeName: '番茄炒蛋', completedAt: '2026-12-09T12:00:00.000Z' }],
    favoriteRecipeIds: ['tomato-egg'],
  }
  const summary = localBackupSummary(backup, current, emptyShoppingState())

  assert.match(summary, /饮水记录：备份 v1 未包含 → 本机当前 1 条 → 恢复后 清空（旧版未包含）/)
  assert.match(summary, /自炊餐次：备份 v1 未包含 → 本机当前 1 餐 → 恢复后 清空（旧版未包含）/)
  assert.match(summary, /菜谱收藏：备份 v1 未包含 → 本机当前 1 道 → 恢复后 清空（旧版未包含）/)
  assert.match(summary, /提醒规则：备份 v1 未包含 → 本机当前 0 条启用 · 共 0 条 → 恢复后 清空（旧版未包含）/)
  assert.match(summary, /公开菜谱选菜：备份 v1 未包含 → 本机当前 0 道 → 恢复后 清空（旧版未包含）/)
})

for (const version of [1, 2]) {
  test(`matches the version ${version} restore preview to the persisted category sets`, () => {
    const backupEntries = [
      { id: 'legacy-water', kind: 'water' as const, day: '2026-12-08', amount: 250, start: '', end: '', label: '' },
      { id: 'legacy-sleep', kind: 'sleep' as const, day: '2026-12-08', amount: 480, start: '23:00', end: '07:00', label: '' },
      { id: 'legacy-workout', kind: 'workout' as const, day: '2026-12-08', amount: 30, start: '', end: '', label: '散步' },
    ]
    const backup = parseLocalBackup(JSON.stringify({
      kind: 'yirenshi-web-local-backup',
      version,
      exportedAt: '2026-12-08T12:00:00.000Z',
      data: {
        version,
        welcomeSeen: true,
        theme: 'light',
        goals: { waterMl: 2000, sleepMinutes: 480, workoutMinutes: 30 },
        ...(version === 2 ? { entries: backupEntries } : {}),
      },
    }))
    const current = {
      ...defaultLocalData(),
      theme: 'dark' as const,
      goals: { waterMl: 2250, sleepMinutes: 510, workoutMinutes: 35 },
      entries: [{ id: 'current-water', kind: 'water' as const, day: '2026-12-09', amount: 250, start: '', end: '', label: '' }],
      favoriteRecipeIds: ['tomato-egg'],
      cookedMeals: [{ id: 'current-meal', day: '2026-12-09', mealSlot: 'dinner' as const, recipeId: 'tomato-egg', recipeName: '番茄炒蛋', completedAt: '2026-12-09T12:00:00.000Z' }],
      life: {
        ...defaultLocalData().life,
        plans: [{ id: 'current-plan', day: '2026-12-09', title: '散步', done: true }],
        series: [
          { id: 'current-series', title: '拉伸', kind: 'plan' as const, startDay: '2026-12-09', endDay: '', weekdays: [3] },
          { id: 'current-habit', title: '阅读', kind: 'habit' as const, startDay: '2026-12-09', endDay: '', weekdays: [3] },
        ],
        occurrences: [
          { seriesId: 'current-series', day: '2026-12-09', status: 'done' as const },
          { seriesId: 'current-habit', day: '2026-12-09', status: 'skipped' as const },
        ],
        states: [{ day: '2026-12-09', mood: 4, energy: null, note: '测试短记' }],
        reminders: [
          { id: 'current-reminder', kind: 'water' as const, time: '09:00', weekdays: [3], enabled: true, revision: 'current' },
          { id: 'disabled-reminder', kind: 'sleep' as const, time: '22:00', weekdays: [3], enabled: false, revision: 'current' },
        ],
        reminderResponses: [{ key: 'current-response', ruleId: 'current-reminder', day: '2026-12-09', status: 'snoozed' as const, dueAt: 1796778000000 }],
        cooking: { id: 'current-cooking', day: '2026-12-09', recipeIds: ['tomato-egg'], step: 0, phase: 'cooking' as const, mealSlot: 'dinner' as const },
      },
    }
    const currentShopping = {
      ...emptyShoppingState(),
      publicSelections: [{ recipeId: 'tomato-egg', servings: 1 }],
      privateSelections: [{ recipeId: 'test-private-recipe', servings: 1 }],
      items: [{ name: '番茄', quantity: 2, unit: '个' }],
      boughtKeys: ['["番茄","个"]'],
      dirty: true,
    }
    saveLocalData(current)
    saveShoppingState('legacy-restore', currentShopping)
    const summaryLines = localBackupSummary(backup, loadLocalData(), loadShoppingState('legacy-restore')).split('\n')

    assert.ok(summaryLines.includes('每日目标：备份 2000 ml · 睡眠 480 分钟 · 运动 30 分钟 → 本机当前 2250 ml · 睡眠 510 分钟 · 运动 35 分钟 → 恢复后 2000 ml · 睡眠 480 分钟 · 运动 30 分钟'))
    for (const [label, currentCount] of [['饮水记录', 1], ['睡眠记录', 0], ['运动记录', 0]]) {
      const expected = version === 1
        ? `${label}：备份 v1 未包含 → 本机当前 ${currentCount} 条 → 恢复后 清空（旧版未包含）`
        : `${label}：备份 1 条 → 本机当前 ${currentCount} 条 → 恢复后 1 条`
      assert.ok(summaryLines.includes(expected), expected)
    }
    for (const [label, currentValue] of [
      ['自炊餐次', '1 餐'], ['菜谱收藏', '1 道'], ['单次计划', '1 项（已完成 1）'],
      ['重复计划', '1 项'], ['自定义习惯', '1 项'], ['重复计划/习惯执行', '完成 1 次 · 跳过 1 次'],
      ['心情与精力短记', '1 天'], ['提醒规则', '1 条启用 · 共 2 条'],
      ['提醒处理记录', '1 次（稍后 1、忽略 0、打开 0）'], ['烹饪续做', '进行中第 1 步 · 1 道菜'],
      ['公开菜谱选菜', '1 道'], ['个人菜谱引用', '1 道'], ['采购清单', '1 项'], ['已买标记', '1 项'],
      ['采购生成状态', '待重新生成'],
    ]) {
      const expected = `${label}：备份 v${version} 未包含 → 本机当前 ${currentValue} → 恢复后 清空（旧版未包含）`
      assert.ok(summaryLines.includes(expected), expected)
    }
    assert.ok(summaryLines.includes('主题偏好：备份 浅色 → 本机当前 深色 → 恢复后 浅色'))
    assert.ok(summaryLines.includes('首次使用引导：备份 已完成 → 本机当前 未完成 → 恢复后 已完成'))
    assert.ok(summaryLines.includes('浏览器通知权限：备份未包含 → 本机浏览器管理 → 恢复后系统权限保留，系统通知需重新启用。'))

    saveLocalData(backup.data)
    saveShoppingState('legacy-restore', backup.shopping)
    assert.equal(backup.sourceVersion, version)
    assert.deepEqual(loadLocalData(), {
      version: 4,
      welcomeSeen: true,
      theme: 'light',
      goals: { waterMl: 2000, sleepMinutes: 480, workoutMinutes: 30 },
      entries: version === 1 ? [] : backupEntries,
      favoriteRecipeIds: [],
      cookedMeals: [],
      life: { plans: [], series: [], occurrences: [], states: [], reminders: [], reminderResponses: [], cooking: null },
    })
    assert.deepEqual(loadShoppingState('legacy-restore'), {
      version: 1, publicSelections: [], privateSelections: [], items: [], boughtKeys: [], dirty: false,
    })
  })
}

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

test('validates optional cooked-meal actual time and rating while allowing an unrated legacy record', () => {
  const legacyMeal = {
    id: 'old-meal', day: '2026-12-09', mealSlot: 'dinner', recipeId: 'tomato-egg', recipeName: '番茄炒蛋',
    completedAt: '2026-12-09T12:00:00.000Z',
  }
  const data = { ...defaultLocalData(), cookedMeals: [legacyMeal] }
  saveLocalData(data)
  assert.deepEqual(loadLocalData().cookedMeals, [legacyMeal])

  for (const actualMinutes of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => saveCookedMeal([], { ...legacyMeal, actualMinutes }, '2026-12-09T12:00:00.000Z'), /餐食记录内容无效/)
  }
  for (const rating of [0, 6, 2.5, Number.NaN]) {
    assert.throws(() => saveCookedMeal([], { ...legacyMeal, rating }, '2026-12-09T12:00:00.000Z'), /餐食记录内容无效/)
  }

  const reviewed = saveCookedMeal([], { ...legacyMeal, actualMinutes: 37, rating: 5 }, '2026-12-09T13:00:00.000Z')
  assert.equal(reviewed[0].actualMinutes, 37)
  assert.equal(reviewed[0].rating, 5)
  saveLocalData({ ...defaultLocalData(), cookedMeals: reviewed })
  assert.deepEqual(loadLocalData().cookedMeals, reviewed)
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
