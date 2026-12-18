import assert from 'node:assert/strict'
import test from 'node:test'

const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  },
})

const { emptyShoppingState, loadShoppingState, pendingListText, retainedBoughtKeys, saveShoppingState } =
  await import('../src/shopping-state.ts')

test.beforeEach(() => storage.clear())

test('retains bought status only when the ingredient key remains and quantity does not increase', () => {
  const previous = {
    ...emptyShoppingState(),
    items: [
      { name: '番茄', quantity: 2, unit: '个' },
      { name: '鸡蛋', quantity: 2, unit: '个' },
    ],
    boughtKeys: ['["番茄","个"]', '["鸡蛋","个"]'],
  }

  assert.deepEqual(retainedBoughtKeys(previous, [
    { name: '番茄', quantity: 3, unit: '个' },
    { name: '鸡蛋', quantity: 1, unit: '个' },
    { name: '豆腐', quantity: 1, unit: '块' },
  ]), ['["鸡蛋","个"]'])
})

test('shopping state persists per owner and rejects bought keys for missing rows', () => {
  const state = {
    ...emptyShoppingState(),
    publicSelections: [{ recipeId: 'tomato-egg', servings: 2 }],
    items: [{ name: '番茄', quantity: 2, unit: '个' }],
    boughtKeys: ['["番茄","个"]'],
  }

  saveShoppingState('alice', state)
  assert.deepEqual(loadShoppingState('alice'), state)
  assert.deepEqual(loadShoppingState('bob'), emptyShoppingState())
})

test('does not return a malformed record or a bought key for an absent ingredient', () => {
  assert.throws(() => saveShoppingState('alice', {
    ...emptyShoppingState(),
    items: [{ name: '番茄', quantity: 2, unit: '个' }],
    boughtKeys: ['["鸡蛋","个"]'],
  }), /采购清单本地资料无效/)
  assert.deepEqual(loadShoppingState('alice'), emptyShoppingState())
})

test('shares only pending quantities, excludes bought items, and blocks stale lists', () => {
  const state = {
    ...emptyShoppingState(),
    items: [
      { name: '番茄', quantity: 3, unit: '个' },
      { name: '鸡蛋', quantity: 2, unit: '个' },
    ],
    boughtKeys: ['["番茄","个"]'],
  }
  assert.equal(pendingListText(state), '待买清单\n鸡蛋 2 个')
  assert.equal(pendingListText({ ...state, dirty: true }), '')
  assert.equal(pendingListText({ ...state, boughtKeys: ['["番茄","个"]', '["鸡蛋","个"]'] }), '')
})
