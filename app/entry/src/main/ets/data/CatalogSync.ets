import { common } from '@kit.AbilityKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { fileIo as fs, fileUri } from '@kit.CoreFileKit';
import { http } from '@kit.NetworkKit';
import { util, url } from '@kit.ArkTS';
import { BundledCatalog, bundledCatalog } from './Catalog';
import { CatalogRecipe, hasText, validCatalogMetadata, validDraft } from './Recipes';
import { loadJournal, preserveMealRecipeSnapshots } from './JournalFile';
import { readAppPreferences } from './AppPreferences';

const MAX_SNAPSHOT_BYTES: number = 8 * 1024 * 1024;
const MAX_PHOTO_BYTES: number = 2 * 1024 * 1024;
const MAX_CATALOG_PHOTOS_BYTES: number = 64 * 1024 * 1024;
const MAX_RECIPES: number = 300;
const REFRESH_INTERVAL_MS: number = 5 * 60 * 1000;

interface CatalogSnapshot {
  schemaVersion: number;
  recipes: CatalogRecipe[];
  legacyRecipes: CatalogRecipe[];
}

interface CatalogManifest {
  schemaVersion: number;
  version: string;
  updatedAt: string;
  snapshotUrl: string;
}

interface InstalledCatalog {
  version: string;
  updatedAt: string;
  recipes: CatalogRecipe[];
  legacyRecipes: CatalogRecipe[];
}

interface CurrentPointer { version: string; updatedAt: string; }
interface CheckState { attemptedAt: number; error: string; }
interface EndpointPaths { endpoint: string; root: string; }

const CATALOG_CHANGED: string = '下载期间菜谱版本已变化，请重新刷新';

export interface CatalogSyncResult {
  version: string;
  updatedAt: string;
  recipes: CatalogRecipe[];
  legacyRecipes: CatalogRecipe[];
  changed: boolean;
  throttled: boolean;
  lastError?: string;
}

function resultFor(catalog: InstalledCatalog, changed: boolean = false, throttled: boolean = false,
  lastError: string = ''): CatalogSyncResult {
  return { version: catalog.version, updatedAt: catalog.updatedAt, recipes: catalog.recipes, legacyRecipes: catalog.legacyRecipes,
    changed: changed, throttled: throttled, lastError: lastError };
}

let imageSandbox: string = '';
const installedCatalogs = new Map<string, InstalledCatalog>();
const syncMessages = new Map<string, string>();
const listeners = new Set<() => void>();
export function watchCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return (): void => { listeners.delete(listener); };
}
function notifyCatalog(): void { for (const listener of listeners) { try { listener(); } catch {} } }
export function catalogSyncStatus(endpoint: string): string {
  try { return syncMessages.get(normalizeEndpoint(endpoint)) ?? ''; } catch { return '菜谱服务地址无效'; }
}

function encode(text: string): Uint8Array { return util.TextEncoder.create('utf-8').encodeInto(text); }

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = cryptoFramework.createMd('SHA256');
  await digest.update({ data: bytes });
  const output = await digest.digest();
  return Array.from(output.data).map((part: number): string => part.toString(16).padStart(2, '0')).join('');
}

function copyBytes(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy.buffer;
}

function ensureDirectory(path: string): void {
  if (!fs.accessSync(path)) { fs.mkdirSync(path); }
}

function atomicWrite(path: string, bytes: Uint8Array): void {
  const temp = `${path}.${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`;
  const file = fs.openSync(temp, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try {
    const count = fs.writeSync(file.fd, copyBytes(bytes));
    if (count !== bytes.length) { throw new Error('菜谱缓存写入不完整'); }
    fs.fsyncSync(file.fd);
  } catch (error) {
    fs.closeSync(file);
    if (fs.accessSync(temp)) { fs.unlinkSync(temp); }
    throw new Error(error instanceof Error ? error.message : '菜谱缓存写入失败');
  }
  fs.closeSync(file);
  try { fs.renameSync(temp, path); }
  catch (error) {
    if (fs.accessSync(temp)) { fs.unlinkSync(temp); }
    throw new Error(error instanceof Error ? error.message : '菜谱缓存替换失败');
  }
}

function readBytes(path: string, limit: number): Uint8Array {
  const file = fs.openSync(path, fs.OpenMode.READ_ONLY);
  try {
    const size = fs.statSync(file.fd).size;
    if (!Number.isSafeInteger(size) || size <= 0 || size > limit) { throw new Error('菜谱缓存大小无效'); }
    const buffer = new ArrayBuffer(size);
    const count = fs.readSync(file.fd, buffer);
    if (count !== size) { throw new Error('菜谱缓存读取不完整'); }
    return new Uint8Array(buffer);
  } finally { fs.closeSync(file); }
}

function decode(bytes: Uint8Array): string { return util.TextDecoder.create('utf-8').decodeToString(bytes); }

function validHash(value: string): boolean { return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value); }

function normalizeEndpoint(value: string): string {
  const text = value.trim().replace(/\/+$/, '');
  try {
    const parsed = url.URL.parseURL(text);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname || parsed.username ||
      parsed.password || parsed.search || parsed.hash || text.includes('?') || text.includes('#')) { throw new Error(); }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch { throw new Error('菜谱服务地址无效'); }
}

function validRecipe(recipe: CatalogRecipe, live: boolean): boolean {
  if (!recipe || !hasText(recipe.id) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(recipe.id) ||
    !validDraft(recipe) || !hasText(recipe.source) || !validCatalogMetadata(recipe)) { return false; }
  if (recipe.sourceUrl !== undefined) {
    try {
      const source = url.URL.parseURL(recipe.sourceUrl);
      if (!source.hostname || source.username || source.password) { return false; }
    } catch { return false; }
  }
  if (live) {
    return hasText(recipe.sourceUrl ?? '') && recipe.cover === `recipe-photos/${recipe.id}.jpg` && validHash(recipe.photoSha256 ?? '') &&
      Number.isSafeInteger(recipe.photoBytes ?? 0) && (recipe.photoBytes ?? 0) > 0 && (recipe.photoBytes ?? 0) <= MAX_PHOTO_BYTES;
  }
  const hasHash = recipe.photoSha256 !== undefined || recipe.photoBytes !== undefined;
  return !hasHash || (recipe.cover === `recipe-photos/${recipe.id}.jpg` && validHash(recipe.photoSha256 ?? '') &&
    Number.isSafeInteger(recipe.photoBytes ?? 0) && (recipe.photoBytes ?? 0) > 0 && (recipe.photoBytes ?? 0) <= MAX_PHOTO_BYTES);
}

function parseSnapshot(bytes: Uint8Array): CatalogSnapshot {
  if (!bytes.length || bytes.length > MAX_SNAPSHOT_BYTES) { throw new Error('菜谱快照大小超出限制'); }
  let snapshot: CatalogSnapshot;
  try { snapshot = JSON.parse(decode(bytes)) as CatalogSnapshot; }
  catch { throw new Error('菜谱快照 JSON 无效'); }
  if (!snapshot || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.recipes) ||
    !Array.isArray(snapshot.legacyRecipes) ||
    snapshot.recipes.length + snapshot.legacyRecipes.length > MAX_RECIPES ||
    !snapshot.recipes.every((recipe: CatalogRecipe): boolean => validRecipe(recipe, true)) ||
    !snapshot.legacyRecipes.every((recipe: CatalogRecipe): boolean => validRecipe(recipe, false))) {
    throw new Error('菜谱快照格式或菜谱字段无效');
  }
  const ids = new Set<string>(snapshot.recipes.map((recipe: CatalogRecipe): string => recipe.id));
  if (ids.size !== snapshot.recipes.length || snapshot.legacyRecipes.some((recipe: CatalogRecipe): boolean => ids.has(recipe.id)) ||
    new Set<string>(snapshot.legacyRecipes.map((recipe: CatalogRecipe): string => recipe.id)).size !== snapshot.legacyRecipes.length) {
    throw new Error('菜谱快照包含重复 ID');
  }
  const photos = new Map<string, number>();
  let photoBytes = 0;
  for (const recipe of snapshot.recipes.concat(snapshot.legacyRecipes)) {
    // Filesystem locations belong to this installation, never to the network payload.
    recipe.localPhotoPath = undefined;
    if (!recipe.photoSha256) { continue; }
    const size = recipe.photoBytes ?? 0;
    const previous = photos.get(recipe.photoSha256);
    if (previous !== undefined && previous !== size) { throw new Error('相同菜谱图片摘要声明了不同大小'); }
    if (previous === undefined) { photos.set(recipe.photoSha256, size); photoBytes += size; }
  }
  if (photoBytes > MAX_CATALOG_PHOTOS_BYTES) { throw new Error('菜谱图片总量超出 64 MiB 限制'); }
  return snapshot;
}

function parseManifest(text: string): CatalogManifest {
  let manifest: CatalogManifest;
  try { manifest = JSON.parse(text) as CatalogManifest; }
  catch { throw new Error('菜谱版本清单 JSON 无效'); }
  if (!manifest || manifest.schemaVersion !== 1 || !validHash(manifest.version) ||
    typeof manifest.updatedAt !== 'string' || !Number.isFinite(Date.parse(manifest.updatedAt)) ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(manifest.updatedAt) ||
    manifest.snapshotUrl !== `/catalog/releases/${manifest.version}.json`) {
    throw new Error('菜谱版本清单格式无效');
  }
  return manifest;
}

async function request(endpoint: string, path: string, type: http.HttpDataType, limit: number): Promise<string | ArrayBuffer> {
  const client = http.createHttp();
  let timedOut = false;
  const timer = setTimeout((): void => { timedOut = true; client.destroy(); }, 20000);
  try {
    const response = await client.request(endpoint + path, { method: http.RequestMethod.GET, expectDataType: type,
      usingCache: false, usingProxy: false, connectTimeout: 5000, readTimeout: 10000, maxRedirects: 0, maxLimit: limit });
    if (response.responseCode !== 200) { throw new Error(`菜谱服务返回 HTTP ${response.responseCode}`); }
    if (type === http.HttpDataType.STRING) {
      if (typeof response.result !== 'string' || encode(response.result).length > limit) { throw new Error('菜谱版本清单响应无效'); }
      return response.result;
    }
    if (!(response.result instanceof ArrayBuffer) || response.result.byteLength > limit) { throw new Error('菜谱二进制响应无效'); }
    return response.result;
  } catch (error) {
    if (timedOut) { throw new Error('菜谱服务请求超时'); }
    throw new Error(error instanceof Error ? error.message : '菜谱服务请求失败');
  } finally { clearTimeout(timer); client.destroy(); }
}

function jpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function attachPhotoPaths(recipes: CatalogRecipe[], root: string): CatalogRecipe[] {
  return recipes.map((recipe: CatalogRecipe): CatalogRecipe => {
    if (!recipe.photoSha256) { recipe.cover = undefined; return recipe; }
    const path = `${root}/photos/${recipe.photoSha256}.jpg`;
    if (!fs.accessSync(path)) { throw new Error(`菜谱图片缓存缺失：${recipe.id}`); }
    const stat = fs.statSync(path);
    if (stat.size !== recipe.photoBytes) { throw new Error(`菜谱图片缓存大小无效：${recipe.id}`); }
    recipe.localPhotoPath = path;
    return recipe;
  });
}

function readPointer(root: string): CurrentPointer | undefined {
  const path = `${root}/current.json`;
  if (!fs.accessSync(path)) { return undefined; }
  try {
    const pointer = JSON.parse(decode(readBytes(path, 4096))) as CurrentPointer;
    return pointer && validHash(pointer.version) && typeof pointer.updatedAt === 'string' &&
      Number.isFinite(Date.parse(pointer.updatedAt)) ? pointer : undefined;
  } catch { return undefined; }
}

async function readInstalled(root: string, verifyDisk: boolean = false): Promise<InstalledCatalog | undefined> {
  const pointer = readPointer(root);
  if (!pointer) { return undefined; }
  const memo = installedCatalogs.get(root);
  if (!verifyDisk && memo?.version === pointer.version) { return memo; }
  try {
    const bytes = readBytes(`${root}/versions/${pointer.version}.json`, MAX_SNAPSHOT_BYTES);
    if (await sha256(bytes) !== pointer.version) { return undefined; }
    const snapshot = parseSnapshot(bytes);
    const verified = new Set<string>();
    for (const recipe of snapshot.recipes.concat(snapshot.legacyRecipes)) {
      if (!recipe.photoSha256 || verified.has(recipe.photoSha256)) { continue; }
      const photo = readBytes(`${root}/photos/${recipe.photoSha256}.jpg`, MAX_PHOTO_BYTES);
      if (photo.length !== recipe.photoBytes || !jpeg(photo) || await sha256(photo) !== recipe.photoSha256) { return undefined; }
      verified.add(recipe.photoSha256);
    }
    const installed: InstalledCatalog = { version: pointer.version, updatedAt: pointer.updatedAt,
      recipes: attachPhotoPaths(snapshot.recipes, root), legacyRecipes: attachPhotoPaths(snapshot.legacyRecipes, root) };
    if (readPointer(root)?.version !== pointer.version) { return readInstalled(root, verifyDisk); }
    installedCatalogs.set(root, installed);
    return installed;
  } catch { return undefined; }
}

async function endpointRoot(context: common.UIAbilityContext, endpoint: string): Promise<EndpointPaths> {
  imageSandbox = context.filesDir;
  const normalized = normalizeEndpoint(endpoint);
  const endpointHash = await sha256(encode(normalized));
  const root = `${context.filesDir}/catalog-cache/${endpointHash}`;
  ensureDirectory(`${context.filesDir}/catalog-cache`);
  ensureDirectory(root);
  ensureDirectory(`${root}/versions`);
  ensureDirectory(`${root}/photos`);
  return { endpoint: normalized, root: root };
}

export async function loadCatalogSnapshot(context: common.UIAbilityContext, endpoint: string): Promise<CatalogSyncResult> {
  try {
    const paths = await endpointRoot(context, endpoint);
    const installed = await readInstalled(paths.root);
    if (installed) { return resultFor(installed); }
  } catch {}
  const bundled: BundledCatalog = bundledCatalog(context.resourceManager);
  return { version: '', updatedAt: '', recipes: bundled.recipes, legacyRecipes: bundled.legacyRecipes, changed: false, throttled: false };
}

async function syncEndpoint(context: common.UIAbilityContext, endpoint: string, force: boolean): Promise<CatalogSyncResult> {
  const paths = await endpointRoot(context, endpoint);
  const checkPath = `${paths.root}/check.json`;
  let check: CheckState = { attemptedAt: 0, error: '' };
  try {
    const stored = JSON.parse(decode(readBytes(checkPath, 4096))) as CheckState;
    if (stored && Number.isSafeInteger(stored.attemptedAt) && typeof stored.error === 'string') { check = stored; }
  } catch {}
  const elapsed = Date.now() - check.attemptedAt;
  if (!force && elapsed >= 0 && elapsed < REFRESH_INTERVAL_MS) {
    const installed = await readInstalled(paths.root);
    if (installed) { return resultFor(installed, false, true, check.error); }
    const bundled = bundledCatalog(context.resourceManager);
    return { version: '', updatedAt: '', recipes: bundled.recipes, legacyRecipes: bundled.legacyRecipes, changed: false,
      throttled: true, lastError: check.error };
  }
  atomicWrite(checkPath, encode(JSON.stringify({ attemptedAt: Date.now(), error: '' } as CheckState)));
  const manifest = parseManifest(await request(paths.endpoint, '/catalog/manifest', http.HttpDataType.STRING, 16384) as string);
  const installed = await readInstalled(paths.root, true);
  if (installed && installed.version === manifest.version) {
    const pointer: CurrentPointer = { version: manifest.version, updatedAt: manifest.updatedAt };
    atomicWrite(`${paths.root}/current.json`, encode(JSON.stringify(pointer)));
    installed.updatedAt = manifest.updatedAt;
    return resultFor(installed);
  }

  const versionPath = `${paths.root}/versions/${manifest.version}.json`;
  let snapshotBytes: Uint8Array | undefined = undefined;
  try {
    const cached = readBytes(versionPath, MAX_SNAPSHOT_BYTES);
    if (await sha256(cached) === manifest.version) { snapshotBytes = cached; }
  } catch { /* Fetch the missing or unreadable snapshot below. */ }
  const replaceSnapshot = snapshotBytes === undefined;
  if (!snapshotBytes) {
    const response = await request(paths.endpoint, manifest.snapshotUrl, http.HttpDataType.ARRAY_BUFFER, MAX_SNAPSHOT_BYTES) as ArrayBuffer;
    snapshotBytes = new Uint8Array(response);
    if (await sha256(snapshotBytes) !== manifest.version) { throw new Error('菜谱快照 SHA-256 校验失败'); }
  }
  const snapshot = parseSnapshot(snapshotBytes);
  syncMessages.set(paths.endpoint, '正在准备菜谱图片');
  notifyCatalog();
  const prepared = new Set<string>();
  const photoRecipes = snapshot.recipes.concat(snapshot.legacyRecipes.filter((recipe: CatalogRecipe): boolean =>
    recipe.photoSha256 !== undefined));
  for (const recipe of photoRecipes) {
    if (normalizeEndpoint(readAppPreferences(context.filesDir).serviceUrl) !== paths.endpoint) { throw new Error('服务地址已切换'); }
    const hash = recipe.photoSha256 as string;
    const declaredBytes = recipe.photoBytes as number;
    if (prepared.has(hash)) { continue; }
    const localPath = `${paths.root}/photos/${hash}.jpg`;
    if (fs.accessSync(localPath)) {
      try {
        const cached = readBytes(localPath, MAX_PHOTO_BYTES);
        if (cached.length === declaredBytes && jpeg(cached) && await sha256(cached) === hash) { prepared.add(hash); continue; }
      } catch { /* A damaged content-addressed file is replaced only by verified bytes. */ }
    }
    const response = await request(paths.endpoint, `/catalog/photos/${hash}.jpg`, http.HttpDataType.ARRAY_BUFFER, declaredBytes) as ArrayBuffer;
    const photo = new Uint8Array(response);
    if (photo.length !== declaredBytes || photo.length > MAX_PHOTO_BYTES || !jpeg(photo) || await sha256(photo) !== hash) {
      throw new Error(`菜谱图片校验失败：${recipe.name}`);
    }
    atomicWrite(localPath, photo);
    if (await sha256(readBytes(localPath, MAX_PHOTO_BYTES)) !== hash) { throw new Error(`菜谱图片落盘校验失败：${recipe.name}`); }
    prepared.add(hash);
    syncMessages.set(paths.endpoint, `正在准备菜谱图片 · 已完成 ${prepared.size} 张`);
    notifyCatalog();
  }

  if (replaceSnapshot) { atomicWrite(versionPath, snapshotBytes); }
  if (await sha256(readBytes(versionPath, MAX_SNAPSHOT_BYTES)) !== manifest.version) { throw new Error('菜谱快照落盘校验失败'); }
  const next: InstalledCatalog = { version: manifest.version, updatedAt: manifest.updatedAt,
    recipes: attachPhotoPaths(snapshot.recipes, paths.root), legacyRecipes: attachPhotoPaths(snapshot.legacyRecipes, paths.root) };
  const latest = parseManifest(await request(paths.endpoint, '/catalog/manifest', http.HttpDataType.STRING, 16384) as string);
  if (latest.version !== manifest.version) { throw new Error(CATALOG_CHANGED); }
  if (normalizeEndpoint(readAppPreferences(context.filesDir).serviceUrl) !== paths.endpoint) { throw new Error('服务地址已切换'); }
  const lastInstalled = installed ?? installedCatalogs.get(paths.root);
  const previous = lastInstalled ?? bundledCatalog(context.resourceManager);
  preserveMealRecipeSnapshots(context.filesDir, previous.recipes.concat(previous.legacyRecipes));
  atomicWrite(`${paths.root}/current.json`, encode(JSON.stringify({ version: manifest.version, updatedAt: manifest.updatedAt } as CurrentPointer)));
  installedCatalogs.set(paths.root, next);
  try { pruneCache(context.filesDir, paths.root, next, lastInstalled); } catch { /* Retention never invalidates an installed release. */ }
  return resultFor(next, true);
}

function pruneCache(folder: string, root: string, current: InstalledCatalog, previous?: InstalledCatalog): void {
  const versions = new Set<string>([current.version]);
  const photos = new Set<string>();
  const retained = current.recipes.concat(current.legacyRecipes, previous?.recipes ?? [], previous?.legacyRecipes ?? []);
  if (previous) { versions.add(previous.version); }
  for (const recipe of retained) { if (recipe.photoSha256) { photos.add(recipe.photoSha256); } }
  for (const meal of loadJournal(folder).meals) {
    for (const recipe of meal.recipeSnapshots ?? []) {
      if (recipe.photoSha256 && recipe.localPhotoPath === `${root}/photos/${recipe.photoSha256}.jpg`) { photos.add(recipe.photoSha256); }
    }
  }
  for (const name of fs.listFileSync(`${root}/versions`)) {
    if (/^[0-9a-f]{64}\.json$/.test(name) && !versions.has(name.slice(0, -5))) { fs.unlinkSync(`${root}/versions/${name}`); }
  }
  for (const name of fs.listFileSync(`${root}/photos`)) {
    if (/^[0-9a-f]{64}\.jpg$/.test(name) && !photos.has(name.slice(0, -4))) { fs.unlinkSync(`${root}/photos/${name}`); }
  }
}

async function syncLatestEndpoint(context: common.UIAbilityContext, endpoint: string, force: boolean): Promise<CatalogSyncResult> {
  try { return await syncEndpoint(context, endpoint, force); }
  catch (error) {
    if (error instanceof Error && (error.message === CATALOG_CHANGED || error.message === '菜谱服务返回 HTTP 404')) {
      return syncEndpoint(context, endpoint, true);
    }
    throw new Error(error instanceof Error ? error.message : '菜谱同步失败');
  }
}

const pending = new Map<string, Promise<CatalogSyncResult>>();

export async function refreshCatalog(context: common.UIAbilityContext, endpoint: string, force: boolean = false): Promise<CatalogSyncResult> {
  let paths: EndpointPaths;
  try { paths = await endpointRoot(context, endpoint); }
  catch (error) {
    try { syncMessages.set(normalizeEndpoint(endpoint), '菜谱缓存不可写，继续使用离线菜谱'); } catch {}
    notifyCatalog();
    throw new Error(error instanceof Error ? error.message : '菜谱缓存不可写');
  }
  const active = pending.get(paths.root);
  if (active) { return active; }
  const operation = syncLatestEndpoint(context, paths.endpoint, force);
  pending.set(paths.root, operation);
  syncMessages.set(paths.endpoint, '正在检查菜谱更新');
  notifyCatalog();
  try {
    const result = await operation;
    syncMessages.set(paths.endpoint, result.lastError ? `上次同步失败 · ${result.lastError} · 继续使用离线菜谱` :
      result.version ? `菜谱已同步 · ${result.version.slice(0, 8)}` : '使用内置菜谱 · 可离线使用');
    return result;
  }
  catch (error) {
    const state: CheckState = { attemptedAt: Date.now(), error: error instanceof Error ? error.message : '同步失败' };
    try { atomicWrite(`${paths.root}/check.json`, encode(JSON.stringify(state))); } catch {}
    syncMessages.set(paths.endpoint, `菜谱同步失败 · ${state.error} · 继续使用离线菜谱`);
    throw new Error(error instanceof Error ? error.message : '同步失败');
  }
  finally { pending.delete(paths.root); notifyCatalog(); }
}

export function recipeImageSource(recipe: CatalogRecipe): Resource | string {
  if (imageSandbox && recipe.localPhotoPath?.startsWith(imageSandbox + '/catalog-cache/') &&
    /^[0-9a-f]{64}\/photos\/[0-9a-f]{64}\.jpg$/.test(recipe.localPhotoPath.slice((imageSandbox + '/catalog-cache/').length))) {
    try { return fs.accessSync(recipe.localPhotoPath) ? fileUri.getUriFromPath(recipe.localPhotoPath) : ''; } catch { return ''; }
  }
  if (recipe.photoSha256) { return ''; }
  return recipe.cover ? $rawfile(recipe.cover) : '';
}
