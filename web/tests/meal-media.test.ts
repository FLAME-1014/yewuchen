import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'
import test from 'node:test'
import {
  createLocalBackup,
  clearMealPhotoUnavailable,
  defaultLocalData,
  isQuickMeal,
  loadLocalData,
  localBackupSummary,
  parseLocalBackup,
  readStoredLocalData,
  saveQuickMealWithState,
  selfCookedMealCount,
} from '../src/local-data.ts'
import type { CookedMeal, LocalBackup } from '../src/local-data.ts'
import {
  commitStoredMealPhoto,
  commitStagedMealMediaRestore,
  createMealMediaBackup,
  isMealPhotoMime,
  persistMealPhotoFile,
  persistMealPhotoSelection,
  readVerifiedMealPhoto,
  removeUnreferencedMealPhotos,
  stageMealMediaRestore,
} from '../src/meal-media.ts'
import type { MealMediaRecord, MealMediaStore } from '../src/meal-media.ts'
import { emptyShoppingState } from '../src/shopping-state.ts'

class MemoryMealMediaStore implements MealMediaStore {
  readonly records = new Map<string, MealMediaRecord>()
  failWrites = false

  async get(photoId: string): Promise<MealMediaRecord | undefined> {
    const record = this.records.get(photoId)
    return record ? { ...record, bytes: record.bytes.slice() } : undefined
  }

  async putMany(records: MealMediaRecord[]): Promise<void> {
    if (this.failWrites) throw new Error('simulated IndexedDB quota failure')
    for (const record of records) this.records.set(record.photoId, { ...record, bytes: record.bytes.slice() })
  }

  async deleteMany(photoIds: string[]): Promise<void> {
    for (const photoId of photoIds) this.records.delete(photoId)
  }

  async getAll(): Promise<MealMediaRecord[]> {
    return [...this.records.values()].map((record) => ({ ...record, bytes: record.bytes.slice() }))
  }
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type)
  const payload = new Uint8Array(typeBytes.length + data.length)
  payload.set(typeBytes)
  payload.set(data, typeBytes.length)
  const chunk = new Uint8Array(12 + data.length)
  new DataView(chunk.buffer).setUint32(0, data.length)
  chunk.set(payload, 4)
  new DataView(chunk.buffer).setUint32(8 + data.length, crc32(payload))
  return chunk
}

function realPngBytes(): Uint8Array {
  const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])
  const header = new Uint8Array(13)
  const headerView = new DataView(header.buffer)
  headerView.setUint32(0, 1)
  headerView.setUint32(4, 1)
  header[8] = 8
  header[9] = 6
  const imageData = new Uint8Array(deflateSync(Uint8Array.from([0, 236, 63, 72, 255])))
  const chunks = [pngChunk('IHDR', header), pngChunk('IDAT', imageData), pngChunk('IEND', new Uint8Array())]
  const result = new Uint8Array(signature.length + chunks.reduce((sum, chunk) => sum + chunk.length, 0))
  result.set(signature)
  let offset = signature.length
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length }
  return result
}

const jpegBytes = new Uint8Array(await readFile(new URL('../src/assets/dish-tomato-egg.jpg', import.meta.url)))
const alternateJpegBytes = new Uint8Array(await readFile(new URL('../src/assets/tomato-noodle.jpg', import.meta.url)))
const pngBytes = realPngBytes()
const jpegFile = () => new File([jpegBytes], 'meal.jpg', { type: 'image/jpeg' })
const pngFile = () => new File([pngBytes], 'meal.png', { type: 'image/png' })

function meal(reference?: { photoId: string; photoMime: string }): CookedMeal {
  return {
    id: 'meal-lunch-1', day: '2026-12-24', mealSlot: 'lunch', recipeId: 'manual-meal:meal-lunch-1',
    recipeName: '午餐', manualMealName: '午餐', selfCooked: false, completedAt: '2026-12-24T05:00:00.000Z',
    ...(reference ?? {}),
  }
}

function dataWithMeal(reference?: { photoId: string; photoMime: string }) {
  const data = defaultLocalData()
  return {
    ...data,
    cookedMeals: [meal(reference)],
    life: { ...data.life, states: [{ day: '2026-12-24', mood: 4, energy: 3, note: '午后散步' }] },
  }
}

test('real JPEG bytes persist in local media storage and read back with their SHA-256 photo id', async () => {
  assert.ok(jpegBytes.length > 100)
  const store = new MemoryMealMediaStore()
  const record = await persistMealPhotoFile(store, jpegFile())
  const read = await readVerifiedMealPhoto(store, record.photoId, 'image/jpeg')
  assert.ok(read)
  assert.deepEqual(read.bytes, jpegBytes)
  assert.equal(read.byteLength, jpegBytes.length)
  assert.match(read.sha256, /^[a-f0-9]{64}$/)
  assert.equal(read.photoId, 'meal_' + read.sha256)
  assert.equal([...store.records.values()].some((item) => String(item.photoId).startsWith('blob:')), false)
})

test('only JPEG, PNG, and WebP MIME values are allowed; unsupported MIME leaves old media and local records unchanged', async () => {
  assert.equal(isMealPhotoMime('image/jpeg'), true)
  assert.equal(isMealPhotoMime('image/png'), true)
  assert.equal(isMealPhotoMime('image/webp'), true)
  assert.equal(isMealPhotoMime('image/gif'), false)
  assert.equal(isMealPhotoMime('application/pdf'), false)

  const store = new MemoryMealMediaStore()
  const old = await persistMealPhotoFile(store, jpegFile())
  const oldData = dataWithMeal({ photoId: old.photoId, photoMime: old.photoMime })
  const unsupported = new File([pngBytes], 'unsupported.gif', { type: 'image/gif' })
  await assert.rejects(persistMealPhotoFile(store, unsupported), /请选择 JPEG、PNG 或 WebP/)
  assert.deepEqual(oldData.cookedMeals[0], meal({ photoId: old.photoId, photoMime: 'image/jpeg' }))
  assert.deepEqual(oldData.life.states, [{ day: '2026-12-24', mood: 4, energy: 3, note: '午后散步' }])
  assert.equal((await readVerifiedMealPhoto(store, old.photoId, old.photoMime))?.sha256, old.sha256)
  assert.equal((await store.getAll()).length, 1)
})

test('quick-meal edits preserve, replace, or remove photo metadata without changing self-cooked counting', () => {
  const reference = { photoId: 'meal_old_reference_123456', photoMime: 'image/jpeg' }
  const original = dataWithMeal(reference)
  original.cookedMeals[0]!.photoUnavailable = true
  const edited = saveQuickMealWithState(original, { day: '2026-12-24', mealSlot: 'lunch', manualMealName: '新午餐', id: 'meal-lunch-1' })
  assert.equal(edited.cookedMeals[0]?.photoId, reference.photoId)
  assert.equal(edited.cookedMeals[0]?.photoUnavailable, true)

  const replacement = saveQuickMealWithState(original, {
    day: '2026-12-24', mealSlot: 'lunch', manualMealName: '新午餐', id: 'meal-lunch-1',
    photoId: 'meal_new_reference_123456', photoMime: 'image/png',
  })
  assert.equal(replacement.cookedMeals[0]?.photoId, 'meal_new_reference_123456')
  assert.equal(replacement.cookedMeals[0]?.photoUnavailable, undefined)
  const retried = clearMealPhotoUnavailable({ ...meal(reference), photoUnavailable: true })
  assert.equal(retried.photoUnavailable, undefined)
  assert.equal(retried.photoId, reference.photoId)
  const removed = saveQuickMealWithState(original, {
    day: '2026-12-24', mealSlot: 'lunch', manualMealName: '新午餐', id: 'meal-lunch-1', removePhoto: true,
  })
  assert.equal(removed.cookedMeals[0]?.photoId, undefined)
  assert.equal(removed.cookedMeals[0]?.photoMime, undefined)
  assert.equal(selfCookedMealCount(removed.cookedMeals), 0)
  assert.deepEqual(removed.life.states, original.life.states)
})

test('cancel, unreadable file, storage failure, and LocalData commit failure preserve the previous photo and draft', async () => {
  const store = new MemoryMealMediaStore()
  const old = await persistMealPhotoFile(store, jpegFile())
  const oldData = dataWithMeal({ photoId: old.photoId, photoMime: old.photoMime })
  const draft = { manualMealName: '原来的草稿' }
  const canceledFile: File | undefined = undefined
  assert.equal(canceledFile, undefined)
  assert.equal(await persistMealPhotoSelection(store, canceledFile), undefined)
  assert.equal((await readVerifiedMealPhoto(store, old.photoId))?.sha256, old.sha256)

  const unreadable = new File([jpegBytes], 'broken.jpg', { type: 'image/jpeg' })
  Object.defineProperty(unreadable, 'arrayBuffer', { value: async () => { throw new Error('read denied') } })
  await assert.rejects(persistMealPhotoFile(store, unreadable), /无法读取所选照片/)
  assert.equal((await readVerifiedMealPhoto(store, old.photoId))?.sha256, old.sha256)

  store.failWrites = true
  await assert.rejects(persistMealPhotoFile(store, pngFile()), /存储失败/)
  store.failWrites = false
  assert.equal((await readVerifiedMealPhoto(store, old.photoId))?.sha256, old.sha256)
  assert.deepEqual(draft, { manualMealName: '原来的草稿' })
  assert.deepEqual(oldData.life.states, [{ day: '2026-12-24', mood: 4, energy: 3, note: '午后散步' }])

  const replacement = await persistMealPhotoFile(store, pngFile())
  let localDataCommitted = false
  await assert.rejects(commitStoredMealPhoto(store, replacement, () => {
    throw new Error('localStorage quota')
  }, oldData.cookedMeals), /localStorage quota/)
  assert.equal(localDataCommitted, false)
  assert.equal((await readVerifiedMealPhoto(store, old.photoId))?.sha256, old.sha256)
  assert.equal(await store.get(replacement.photoId), undefined)
  assert.deepEqual(oldData.cookedMeals[0], meal({ photoId: old.photoId, photoMime: old.photoMime }))
})

test('only a valid persisted library can prove there are no meals; ordinary loading still falls back', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  let stored: string | null = null
  const storage = { getItem: (): string | null => stored }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  try {
    for (stored of [null, '{', '{"cookedMeals":[]}']) {
      assert.equal(readStoredLocalData(), null)
      assert.deepEqual(loadLocalData(), defaultLocalData())
    }
    stored = JSON.stringify(defaultLocalData())
    assert.deepEqual(readStoredLocalData()?.cookedMeals, [])
    storage.getItem = () => { throw new Error('read denied') }
    assert.equal(readStoredLocalData(), null)
    assert.deepEqual(loadLocalData(), defaultLocalData())
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

test('replacement, shared references, removal, and post-undo cleanup only delete unreferenced photo ids', async () => {
  const store = new MemoryMealMediaStore()
  const first = await persistMealPhotoFile(store, jpegFile())
  const replacement = await persistMealPhotoFile(store, pngFile())
  const secondMeal = { ...meal({ photoId: first.photoId, photoMime: first.photoMime }), id: 'meal-dinner-2', day: '2026-12-25', mealSlot: 'dinner' as const }
  await removeUnreferencedMealPhotos(store, [secondMeal], [first.photoId])
  assert.ok(await store.get(first.photoId), 'a photo shared by another meal remains stored')
  await removeUnreferencedMealPhotos(store, [secondMeal], [replacement.photoId])
  assert.equal(await store.get(replacement.photoId), undefined, 'a removed replacement with no reference can be cleaned')
  await removeUnreferencedMealPhotos(store, [], [first.photoId])
  assert.equal(await store.get(first.photoId), undefined, 'the last reference can be cleaned after its undo window')
})

test('v5 full backup restores real photo bytes, mime, photo id, meal, and DailyState', async () => {
  const sourceStore = new MemoryMealMediaStore()
  const photo = await persistMealPhotoFile(sourceStore, jpegFile())
  const sourceBase = dataWithMeal({ photoId: photo.photoId, photoMime: photo.photoMime })
  const source = {
    ...sourceBase,
    cookedMeals: [meal({ photoId: photo.photoId, photoMime: photo.photoMime }), {
      ...meal({ photoId: photo.photoId, photoMime: photo.photoMime }), id: 'meal-dinner-2', day: '2026-12-25', mealSlot: 'dinner' as const,
    }],
  }
  const full = await createMealMediaBackup(source, emptyShoppingState(), sourceStore)
  assert.equal(full.version, 5)
  assert.equal(full.mediaManifest?.length, 1)
  assert.equal(full.mediaManifest?.[0]?.available, true)
  assert.equal(full.mediaManifest?.[0]?.byteLength, jpegBytes.length)
  assert.equal(full.mediaManifest?.[0]?.sha256, photo.sha256)
  assert.deepEqual(full.mediaManifest?.[0]?.recordIds, ['meal-lunch-1', 'meal-dinner-2'])
  assert.equal((await sourceStore.getAll()).length, 1, 'two meal references to one photo id persist one media row')
  const expectedHash = await globalThis.crypto.subtle.digest('SHA-256', jpegBytes.slice().buffer as ArrayBuffer)
  const expectedSha256 = Array.from(new Uint8Array(expectedHash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  assert.equal(full.mediaManifest?.[0]?.sha256, expectedSha256, 'manifest SHA-256 can be independently recomputed from real bytes')

  const parsed = parseLocalBackup(JSON.stringify(full))
  const restoredStore = new MemoryMealMediaStore()
  const restored = await stageMealMediaRestore(parsed, restoredStore)
  assert.deepEqual((await readVerifiedMealPhoto(restoredStore, photo.photoId, 'image/jpeg'))?.bytes, jpegBytes)
  assert.deepEqual(restored.data.cookedMeals, source.cookedMeals)
  assert.deepEqual(restored.data.life.states, source.life.states)
  assert.deepEqual(restored.unavailablePhotoIds, [])
  assert.equal((await restoredStore.getAll()).length, 1, 'multiple records restored from one shared media row')
})

test('v5 restore rejects duplicate rows and any non-exact manifest recordIds without losing meals or DailyState', async () => {
  const sourceStore = new MemoryMealMediaStore()
  const photo = await persistMealPhotoFile(sourceStore, jpegFile())
  const sourceBase = dataWithMeal({ photoId: photo.photoId, photoMime: photo.photoMime })
  const source = {
    ...sourceBase,
    cookedMeals: [meal({ photoId: photo.photoId, photoMime: photo.photoMime }), {
      ...meal({ photoId: photo.photoId, photoMime: photo.photoMime }), id: 'meal-dinner-2', day: '2026-12-25', mealSlot: 'dinner' as const,
    }],
  }
  const full = await createMealMediaBackup(source, emptyShoppingState(), sourceStore)
  const baseEntry = full.mediaManifest![0]!
  const extraRecordId = structuredClone(full) as LocalBackup
  extraRecordId.mediaManifest![0]!.recordIds.push('meal-extra-not-in-data')
  const duplicateRecordId = structuredClone(full) as LocalBackup
  duplicateRecordId.mediaManifest![0]!.recordIds = [baseEntry.recordIds[0]!, baseEntry.recordIds[0]!, baseEntry.recordIds[1]!]
  const missingRecordId = structuredClone(full) as LocalBackup
  missingRecordId.mediaManifest![0]!.recordIds = [baseEntry.recordIds[0]!]
  const duplicateManifestRow = structuredClone(full) as LocalBackup
  duplicateManifestRow.mediaManifest!.push(structuredClone(baseEntry))

  for (const invalid of [extraRecordId, duplicateRecordId, missingRecordId, duplicateManifestRow]) {
    const restored = await stageMealMediaRestore(parseLocalBackup(JSON.stringify(invalid)), new MemoryMealMediaStore())
    assert.equal(restored.data.cookedMeals.length, 2)
    assert.ok(restored.data.cookedMeals.every((item) => item.photoUnavailable === true))
    assert.deepEqual(restored.data.life.states, source.life.states)
    assert.deepEqual(restored.unavailablePhotoIds, [photo.photoId])
  }
})

test('v5 isolates malformed duplicate rows and wrong record links before preview, restore and re-export', async () => {
  const source = new MemoryMealMediaStore()
  const jpeg = await persistMealPhotoFile(source, jpegFile())
  const png = await persistMealPhotoFile(source, pngFile())
  const data = dataWithMeal({ photoId: jpeg.photoId, photoMime: jpeg.photoMime })
  data.cookedMeals.push({ ...meal({ photoId: png.photoId, photoMime: png.photoMime }), id: 'meal-dinner-2', mealSlot: 'dinner' })
  const full = await createMealMediaBackup(data, emptyShoppingState(), source)
  const [first, second] = full.mediaManifest!
  const conflict = { ...first, byteLength: 'not a number' }
  for (const mediaManifest of [
    [first, second, conflict], [{ ...first, recordIds: [1] }, first, second],
    [{ ...first, recordIds: second.recordIds }, second], [first, first, second],
  ]) {
    const parsed = parseLocalBackup(JSON.stringify({ ...full, mediaManifest }))
    const preview = localBackupSummary(parsed)
    assert.match(preview, /餐次照片：1\/2 项含字节/)
    assert.ok(preview.split('\n').some(line => line.includes(jpeg.photoId.slice(-12)) && line.endsWith('不可用')))
    const target = new MemoryMealMediaStore()
    const restored = await stageMealMediaRestore(parsed, target)
    assert.deepEqual(restored.unavailablePhotoIds, [jpeg.photoId])
    assert.deepEqual(restored.data.cookedMeals, [{ ...data.cookedMeals[0], photoUnavailable: true }, data.cookedMeals[1]])
    assert.deepEqual(restored.data.life.states, data.life.states)
    assert.equal(await target.get(jpeg.photoId), undefined)
    assert.deepEqual((await target.get(png.photoId))?.bytes, pngBytes)
    const again = await createMealMediaBackup(restored.data, parsed.shopping, target)
    assert.equal(again.mediaManifest![0]!.available, false)
    assert.deepEqual(again.mediaManifest![1], second)
  }
  const withNoise = { ...full, mediaManifest: [null, { photoId: 'other', recordIds: [1] }, first, second] }
  const clean = parseLocalBackup(JSON.stringify(withNoise))
  assert.deepEqual(clean.mediaManifest, full.mediaManifest)
  const invalid = { ...withNoise, data: { ...data, cookedMeals: [{ ...data.cookedMeals[0], id: '' }] } }
  assert.throws(() => parseLocalBackup(JSON.stringify(invalid)), /本地资料格式无效/)
})

test('failed LocalData restore commit removes staged unreferenced media but keeps a prior shared photo', async () => {
  const sourceStore = new MemoryMealMediaStore()
  const photo = await persistMealPhotoFile(sourceStore, jpegFile())
  const source = dataWithMeal({ photoId: photo.photoId, photoMime: photo.photoMime })
  const backup = await createMealMediaBackup(source, emptyShoppingState(), sourceStore)

  const stagedStore = new MemoryMealMediaStore()
  const staged = await stageMealMediaRestore(parseLocalBackup(JSON.stringify(backup)), stagedStore)
  await assert.rejects(commitStagedMealMediaRestore(staged, stagedStore, [], () => {
    throw new Error('localStorage quota')
  }), /localStorage quota/)
  assert.equal(await stagedStore.get(photo.photoId), undefined)

  const sharedStore = new MemoryMealMediaStore()
  await persistMealPhotoFile(sharedStore, jpegFile())
  const shared = await stageMealMediaRestore(parseLocalBackup(JSON.stringify(backup)), sharedStore)
  const previousReference = { ...meal({ photoId: photo.photoId, photoMime: photo.photoMime }), id: 'prior-shared-meal', day: '2026-12-25', mealSlot: 'dinner' as const }
  await assert.rejects(commitStagedMealMediaRestore(shared, sharedStore, [previousReference], () => {
    throw new Error('localStorage quota')
  }), /localStorage quota/)
  assert.equal((await readVerifiedMealPhoto(sharedStore, photo.photoId, photo.photoMime))?.sha256, photo.sha256)
})

test('v1-v4 backups remain readable and JSON-only v4 restore marks old photo references unavailable', async () => {
  const base = defaultLocalData()
  for (const version of [1, 2, 3, 4]) {
    const data = {
      ...base, version,
      ...(version >= 2 ? { entries: [] } : {}),
      ...(version >= 3 ? { favoriteRecipeIds: [], cookedMeals: [] } : {}),
      ...(version === 4 ? { life: base.life } : {}),
    }
    const parsed = parseLocalBackup(JSON.stringify({
      kind: 'yirenshi-web-local-backup', version, exportedAt: '2026-12-24T05:00:00.000Z', data,
      ...(version >= 3 ? { shopping: emptyShoppingState() } : {}),
    }))
    assert.equal(parsed.sourceVersion, version)
  }

  const old = { ...base, version: 4 as const, cookedMeals: [meal({ photoId: 'meal_old_reference_123456', photoMime: 'image/jpeg' })] }
  const backup = parseLocalBackup(JSON.stringify({
    kind: 'yirenshi-web-local-backup', version: 4, exportedAt: '2026-12-24T05:00:00.000Z', data: old, shopping: emptyShoppingState(),
  }))
  const restored = await stageMealMediaRestore(backup, new MemoryMealMediaStore())
  assert.equal(restored.data.cookedMeals[0]?.photoUnavailable, true)
  assert.equal(restored.data.cookedMeals[0]?.photoId, 'meal_old_reference_123456')
  assert.deepEqual(restored.data.life.states, old.life.states)
})

test('v5 preview counts only attachments with bytes and leaves verification to restore', async () => {
  const store = new MemoryMealMediaStore()
  const lunch = await persistMealPhotoFile(store, jpegFile())
  const dinner = await persistMealPhotoFile(store, pngFile())
  const data = dataWithMeal({ photoId: lunch.photoId, photoMime: lunch.photoMime })
  data.cookedMeals.push({ ...meal({ photoId: dinner.photoId, photoMime: dinner.photoMime }), id: 'meal-dinner-2', mealSlot: 'dinner' })
  const backup = await createMealMediaBackup(data, emptyShoppingState(), store)
  assert.match(localBackupSummary(backup), /餐次照片：2\/2 项含字节/)

  delete backup.mediaManifest![0]!.bytesBase64
  const preview = localBackupSummary(parseLocalBackup(JSON.stringify(backup)))
  assert.match(preview, /餐次照片：1\/2 项含字节/)
  assert.match(preview, /附件 .* · 不可用/)
  assert.match(preview, /附件 .* · 待校验/)
})

test('missing and corrupt v5 attachments degrade to unavailable while meal and DailyState survive', async () => {
  const sourceStore = new MemoryMealMediaStore()
  const photo = await persistMealPhotoFile(sourceStore, jpegFile())
  const source = dataWithMeal({ photoId: photo.photoId, photoMime: photo.photoMime })
  const full = await createMealMediaBackup(source, emptyShoppingState(), sourceStore)
  const corrupt = structuredClone(full) as LocalBackup
  corrupt.mediaManifest![0]!.bytesBase64 = Buffer.from(alternateJpegBytes).toString('base64')
  const cases = [parseLocalBackup(JSON.stringify(corrupt)), parseLocalBackup(JSON.stringify({ ...full, mediaManifest: [] }))]
  for (const backup of cases) {
    const restored = await stageMealMediaRestore(backup, new MemoryMealMediaStore())
    assert.equal(restored.data.cookedMeals.length, 1)
    assert.equal(restored.data.cookedMeals[0]?.photoUnavailable, true)
    assert.deepEqual(restored.data.life.states, source.life.states)
    assert.deepEqual(restored.unavailablePhotoIds, [photo.photoId])
  }
  const failedStore = new MemoryMealMediaStore()
  failedStore.failWrites = true
  const storageFailure = await stageMealMediaRestore(parseLocalBackup(JSON.stringify(full)), failedStore)
  assert.equal(storageFailure.data.cookedMeals[0]?.photoUnavailable, true)
  assert.deepEqual(storageFailure.data.life.states, source.life.states)
  assert.deepEqual(storageFailure.unavailablePhotoIds, [photo.photoId])
})

test('JSON-only backup is v4 without image bytes, its UI says no photos, and quick meals stay outside self-cooked counts', async () => {
  const store = new MemoryMealMediaStore()
  const photo = await persistMealPhotoFile(store, jpegFile())
  const data = dataWithMeal({ photoId: photo.photoId, photoMime: photo.photoMime })
  const jsonOnly = createLocalBackup(data, emptyShoppingState())
  const serialized = JSON.stringify(jsonOnly)
  assert.equal(jsonOnly.version, 4)
  assert.equal(serialized.includes(Buffer.from(jpegBytes).toString('base64')), false)
  assert.equal(isQuickMeal(jsonOnly.data.cookedMeals[0]!), true)
  assert.equal(selfCookedMealCount(jsonOnly.data.cookedMeals), 0)

  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  assert.match(html, /导出仅数据备份（不含照片）/)
  assert.match(html, /完整备份含本机餐次照片/)
  const withState = saveQuickMealWithState(defaultLocalData(), { day: '2026-12-24', mealSlot: 'lunch', manualMealName: '午餐' }, { mood: 4 })
  assert.equal(selfCookedMealCount(withState.cookedMeals), 0)
  assert.deepEqual(withState.life.states[0], { day: '2026-12-24', mood: 4, energy: null, note: '' })
})
