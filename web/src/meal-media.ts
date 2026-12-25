import { createLocalBackup } from './local-data'
import type { CookedMeal, LocalAppData, LocalBackup, MealMediaManifestEntry } from './local-data'
import type { ShoppingState } from './shopping-state'

export type MealPhotoMime = 'image/jpeg' | 'image/png' | 'image/webp'

export interface MealPhotoReference {
  photoId: string
  photoMime: MealPhotoMime
}

export interface MealMediaRecord extends MealPhotoReference {
  byteLength: number
  sha256: string
  bytes: Uint8Array
}

export interface MealMediaStore {
  get(photoId: string): Promise<MealMediaRecord | undefined>
  putMany(records: MealMediaRecord[]): Promise<void>
  deleteMany(photoIds: string[]): Promise<void>
  getAll(): Promise<MealMediaRecord[]>
}

const databaseName = 'yirenshi-web-meal-media-v1'
const objectStoreName = 'photos'
let databasePromise: Promise<IDBDatabase> | undefined

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise
  const opening: Promise<IDBDatabase> = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('此浏览器不支持本机照片存储。'))
      return
    }
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(objectStoreName)) database.createObjectStore(objectStoreName, { keyPath: 'photoId' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开本机照片存储。'))
    request.onblocked = () => reject(new Error('本机照片存储正在升级，请关闭其他页面后重试。'))
  }).catch((error: unknown) => {
    databasePromise = undefined
    throw error
  })
  databasePromise = opening
  return opening
}

function runTransaction<T>(
  mode: IDBTransactionMode,
  enqueue: (store: IDBObjectStore, setResult: (value: T) => void) => void,
): Promise<T> {
  return openDatabase().then((database) => new Promise<T>((resolve, reject) => {
    let result!: T
    let failed = false
    let activeTransaction: IDBTransaction | undefined
    try {
      const transaction = database.transaction(objectStoreName, mode)
      activeTransaction = transaction
      transaction.oncomplete = () => { if (!failed) resolve(result) }
      transaction.onerror = () => { failed = true; reject(transaction.error ?? new Error('本机照片存储事务失败。')) }
      transaction.onabort = () => { failed = true; reject(transaction.error ?? new Error('本机照片存储事务已回滚。')) }
      enqueue(transaction.objectStore(objectStoreName), (value) => { result = value })
    } catch (error) {
      failed = true
      try { activeTransaction?.abort() } catch { /* The transaction may not have opened. */ }
      reject(error)
    }
  }))
}

export class IndexedDbMealMediaStore implements MealMediaStore {
  get(photoId: string): Promise<MealMediaRecord | undefined> {
    return runTransaction('readonly', (store, setResult) => {
      const request = store.get(photoId)
      request.onsuccess = () => setResult(request.result as MealMediaRecord | undefined)
    })
  }

  putMany(records: MealMediaRecord[]): Promise<void> {
    return runTransaction('readwrite', (store, setResult) => {
      for (const record of records) store.put({ ...record, bytes: record.bytes.slice() })
      setResult(undefined)
    })
  }

  deleteMany(photoIds: string[]): Promise<void> {
    return runTransaction('readwrite', (store, setResult) => {
      for (const photoId of photoIds) store.delete(photoId)
      setResult(undefined)
    })
  }

  getAll(): Promise<MealMediaRecord[]> {
    return runTransaction('readonly', (store, setResult) => {
      const request = store.getAll()
      request.onsuccess = () => setResult(request.result as MealMediaRecord[])
    })
  }
}

export const browserMealMediaStore: MealMediaStore = new IndexedDbMealMediaStore()

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function sha256(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('当前浏览器无法校验照片，请使用安全连接后重试。')
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer as ArrayBuffer)
  return hex(new Uint8Array(digest))
}

function photoIdForHash(hash: string): string {
  return `meal_${hash}`
}

function hasImageSignature(bytes: Uint8Array, mime: MealPhotoMime): boolean {
  if (mime === 'image/jpeg') return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (mime === 'image/png') {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    return bytes.length > signature.length && signature.every((byte, index) => bytes[index] === byte)
  }
  return bytes.length > 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
}

async function decodesMealPhoto(record: MealMediaRecord): Promise<boolean> {
  if (typeof document === 'undefined') return true
  const url = mealPhotoPreviewUrl(record)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image.naturalWidth > 0 && image.naturalHeight > 0
  } catch {
    return false
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function isMealPhotoMime(value: string): value is MealPhotoMime {
  return value === 'image/jpeg' || value === 'image/png' || value === 'image/webp'
}

async function recordFromBytes(bytes: Uint8Array, mime: string): Promise<MealMediaRecord> {
  if (!isMealPhotoMime(mime) || !hasImageSignature(bytes, mime)) throw new Error('照片格式无效，请选择有效的 JPEG、PNG 或 WebP 图片。')
  const digest = await sha256(bytes)
  const record = { photoId: photoIdForHash(digest), photoMime: mime, byteLength: bytes.byteLength, sha256: digest, bytes: bytes.slice() }
  if (!await decodesMealPhoto(record)) throw new Error('照片格式无效，无法解码，请重新选择照片。')
  return record
}

export async function persistMealPhotoFile(store: MealMediaStore, file: File): Promise<MealMediaRecord> {
  if (!isMealPhotoMime(file.type)) throw new Error('请选择 JPEG、PNG 或 WebP 照片。')
  let buffer: ArrayBuffer
  try {
    buffer = await file.arrayBuffer()
  } catch {
    throw new Error('无法读取所选照片；原照片和表单内容已保留，请重新选择。')
  }
  let record: MealMediaRecord
  try {
    record = await recordFromBytes(new Uint8Array(buffer), file.type)
  } catch (error) {
    if (error instanceof Error && error.message.includes('格式无效')) throw error
    throw new Error('无法校验所选照片；原照片和表单内容已保留，请重新选择。')
  }
  try {
    await store.putMany([record])
  } catch {
    throw new Error('本机照片存储失败；原照片和表单内容已保留，请检查浏览器存储权限后重试。')
  }
  return record
}

export async function persistMealPhotoSelection(store: MealMediaStore, file?: File): Promise<MealMediaRecord | undefined> {
  if (!file) return undefined
  return persistMealPhotoFile(store, file)
}

export async function readVerifiedMealPhoto(
  store: MealMediaStore,
  photoId: string,
  expectedMime?: string,
): Promise<MealMediaRecord | undefined> {
  const stored = await store.get(photoId)
  if (!stored) return undefined
  if (!isMealPhotoMime(stored.photoMime) || (expectedMime && stored.photoMime !== expectedMime) ||
    stored.byteLength !== stored.bytes.byteLength || !hasImageSignature(stored.bytes, stored.photoMime)) return undefined
  const digest = await sha256(stored.bytes)
  if (digest !== stored.sha256 || photoIdForHash(digest) !== photoId || !await decodesMealPhoto(stored)) return undefined
  return { ...stored, bytes: stored.bytes.slice() }
}

export async function commitStoredMealPhoto(
  store: MealMediaStore,
  reference: MealPhotoReference,
  commit: () => void,
  remainingMeals: CookedMeal[] = [],
): Promise<void> {
  const stored = await readVerifiedMealPhoto(store, reference.photoId, reference.photoMime)
  if (!stored) throw new Error('照片尚未可靠保存在本机，餐次没有更改；请重新选择照片或无照片保存。')
  try {
    commit()
  } catch (error) {
    try { await removeUnreferencedMealPhotos(store, remainingMeals, [reference.photoId]) }
    catch { /* Keep the original commit error visible; failed cleanup only leaves unreferenced media. */ }
    throw error
  }
}

export function mealPhotoPreviewUrl(record: MealMediaRecord): string {
  return URL.createObjectURL(new Blob([record.bytes.slice().buffer as ArrayBuffer], { type: record.photoMime }))
}

export async function removeUnreferencedMealPhotos(
  store: MealMediaStore,
  remainingMeals: CookedMeal[],
  candidatePhotoIds: string[],
): Promise<void> {
  const referenced = new Set(remainingMeals.flatMap((meal) => meal.photoId ? [meal.photoId] : []))
  const removable = [...new Set(candidatePhotoIds)].filter((photoId) => !referenced.has(photoId))
  if (removable.length) await store.deleteMany(removable)
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)))
  }
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error('照片字节编码无效。')
  const binary = atob(value)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  if (bytesToBase64(bytes) !== value) throw new Error('照片字节编码无效。')
  return bytes
}

export async function createMealMediaBackup(
  data: LocalAppData,
  shopping: ShoppingState,
  store: MealMediaStore,
): Promise<LocalBackup> {
  const backup = createLocalBackup(data, shopping)
  const recordIdsByPhoto = new Map<string, string[]>()
  for (const meal of backup.data.cookedMeals) {
    if (meal.photoId) recordIdsByPhoto.set(meal.photoId, [...(recordIdsByPhoto.get(meal.photoId) ?? []), meal.id])
  }
  const mediaManifest: MealMediaManifestEntry[] = []
  for (const [photoId, recordIds] of recordIdsByPhoto) {
    const meals = backup.data.cookedMeals.filter((meal) => meal.photoId === photoId)
    const available = meals.find((meal) => !meal.photoUnavailable)
    let record: MealMediaRecord | undefined
    try { if (available) record = await readVerifiedMealPhoto(store, photoId, available.photoMime) }
    catch { record = undefined }
    mediaManifest.push(record
      ? { photoId, mime: record.photoMime, byteLength: record.byteLength, sha256: record.sha256, recordIds, available: true, bytesBase64: bytesToBase64(record.bytes) }
      : { photoId, mime: meals[0]?.photoMime ?? '', byteLength: 0, sha256: '', recordIds, available: false })
  }
  return { ...backup, version: 5, mediaManifest }
}

export interface RestoredMealMedia {
  data: LocalAppData
  availablePhotoIds: string[]
  unavailablePhotoIds: string[]
}

export async function commitStagedMealMediaRestore(
  restored: RestoredMealMedia,
  store: MealMediaStore,
  stillCurrentMeals: CookedMeal[],
  commit: (data: LocalAppData) => void,
): Promise<void> {
  try {
    commit(restored.data)
  } catch (error) {
    try { await removeUnreferencedMealPhotos(store, stillCurrentMeals, restored.availablePhotoIds) }
    catch { /* Keep the original commit error visible; failed cleanup only leaves unreferenced media. */ }
    throw error
  }
}

export async function stageMealMediaRestore(backup: LocalBackup, store: MealMediaStore): Promise<RestoredMealMedia> {
  const manifestEntriesByPhoto = new Map<string, MealMediaManifestEntry[]>()
  for (const entry of backup.mediaManifest ?? []) {
    manifestEntriesByPhoto.set(entry.photoId, [...(manifestEntriesByPhoto.get(entry.photoId) ?? []), entry])
  }
  const checkedRecords = new Map<string, MealMediaRecord>()
  const references = backup.data.cookedMeals.filter((meal) => meal.photoId && meal.photoMime)
  const unavailablePhotoIds: string[] = []
  const unavailableRecordIds = new Set<string>()

  if ((backup.sourceVersion ?? backup.version) >= 5) {
    for (const meal of references) {
      if (meal.photoUnavailable) {
        unavailablePhotoIds.push(meal.photoId!)
        unavailableRecordIds.add(meal.id)
        continue
      }
      const relatedMeals = references.filter((item) => item.photoId === meal.photoId)
      const entries = manifestEntriesByPhoto.get(meal.photoId!) ?? []
      const entry = entries.length === 1 ? entries[0] : undefined
      const expectedRecordIds = relatedMeals.map((item) => item.id).sort()
      const actualRecordIds = entry?.recordIds.slice().sort() ?? []
      const recordIdsMatch = Boolean(entry) && new Set(entry!.recordIds).size === entry!.recordIds.length &&
        actualRecordIds.length === expectedRecordIds.length && actualRecordIds.every((id, index) => id === expectedRecordIds[index])
      if (!entry || !recordIdsMatch) {
        unavailablePhotoIds.push(meal.photoId!)
        for (const related of relatedMeals) unavailableRecordIds.add(related.id)
        checkedRecords.delete(meal.photoId!)
        continue
      }
      if (checkedRecords.has(meal.photoId!)) continue
      try {
        if (!entry?.available || !entry.bytesBase64 || !isMealPhotoMime(entry.mime) || entry.mime !== meal.photoMime ||
          !entry.recordIds.includes(meal.id) || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
          photoIdForHash(entry.sha256) !== entry.photoId) throw new Error('附件清单不完整。')
        const bytes = base64ToBytes(entry.bytesBase64)
        if (bytes.byteLength !== entry.byteLength) throw new Error('附件长度不匹配。')
        const record = await recordFromBytes(bytes, entry.mime)
        if (record.sha256 !== entry.sha256 || record.photoId !== entry.photoId) throw new Error('附件校验失败。')
        checkedRecords.set(record.photoId, record)
      } catch {
        unavailablePhotoIds.push(meal.photoId!)
        for (const related of references.filter((item) => item.photoId === meal.photoId)) unavailableRecordIds.add(related.id)
      }
    }
    const records = [...checkedRecords.values()]
    if (records.length) {
      try { await store.putMany(records) }
      catch {
        for (const record of records) {
          checkedRecords.delete(record.photoId)
          unavailablePhotoIds.push(record.photoId)
          for (const related of references.filter((item) => item.photoId === record.photoId)) unavailableRecordIds.add(related.id)
        }
      }
    }
  } else {
    for (const meal of references) {
      unavailablePhotoIds.push(meal.photoId!)
      unavailableRecordIds.add(meal.id)
    }
  }

  const cookedMeals = backup.data.cookedMeals.map((meal) => {
    if (!meal.photoId) return meal
    if (unavailableRecordIds.has(meal.id) || !checkedRecords.has(meal.photoId)) return { ...meal, photoUnavailable: true }
    const { photoUnavailable: _unavailable, ...availableMeal } = meal
    return availableMeal
  })
  return {
    data: { ...backup.data, cookedMeals },
    availablePhotoIds: [...checkedRecords.keys()],
    unavailablePhotoIds: [...new Set(unavailablePhotoIds)],
  }
}
