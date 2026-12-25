import { common } from '@kit.AbilityKit';
import { dataSharePredicates } from '@kit.ArkData';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { fileIo as fs, fileUri } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';

export const MAX_MEAL_PHOTO_BYTES: number = 5 * 1024 * 1024;
const PHOTO_FOLDER: string = '/meal-photos';

export interface MealPhotoSelection { photoId: string; mime: string; byteLength: number; sha256: string; }
// IDs identify a photo across all extensions, including pending restore files.
export function newMealPhotoId(folder: string, reserved: Set<string>, cacheDir: string = ''): string {
  for (let attempt = 0; attempt < 16; attempt++) {
    const id = `${String(Date.now()).padStart(13, '0')}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
    if (reserved.has(id) || photoIdExists(folder, id)) { continue; }
    if (cacheDir && ['.jpg', '.png', '.webp'].some((ext: string): boolean =>
      fs.accessSync(cacheDir + '/restore-meal-' + id + ext))) { continue; }
    reserved.add(id);
    return id;
  }
  throw new Error('无法分配餐次照片编号，请重试');
}

function photoIdExists(folder: string, id: string): boolean {
  const prefix = folder + PHOTO_FOLDER + '/' + id;
  return fs.accessSync(prefix + '.jpg') || fs.accessSync(prefix + '.png') || fs.accessSync(prefix + '.webp');
}

function extension(mime: string): string {
  if (mime === 'image/jpeg') { return '.jpg'; }
  if (mime === 'image/png') { return '.png'; }
  if (mime === 'image/webp') { return '.webp'; }
  throw new Error('只支持 JPEG、PNG、WebP 图片');
}

function mimeOf(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) { return 'image/jpeg'; }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) { return 'image/png'; }
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) { return 'image/webp'; }
  return '';
}

// A matching header and digest do not guarantee readable pixels. Decode a bounded
// preview without modifying the original bytes stored in the media package.
export async function validMealPhotoBytes(bytes: Uint8Array, mime: string): Promise<boolean> {
  if (!mime || !bytes.length || bytes.length > MAX_MEAL_PHOTO_BYTES || mimeOf(bytes) !== mime) { return false; }
  let source: image.ImageSource | undefined = undefined;
  let pixel: image.PixelMap | undefined = undefined;
  try {
    source = image.createImageSource(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const info = await source.getImageInfo();
    const width = info.size.width;
    const height = info.size.height;
    if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) { return false; }
    const ratio = Math.min(1, 512 / Math.max(width, height));
    pixel = await source.createPixelMap({ desiredSize: {
      width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) } });
    return !!pixel;
  } catch { return false; }
  finally {
    if (pixel) { try { await pixel.release(); } catch {} }
    if (source) { try { await source.release(); } catch {} }
  }
}

export function validMealPhotoId(id: string): boolean { return /^[0-9]{13}-[a-z0-9]{6}$/.test(id); }

export async function mealPhotoSha256(bytes: Uint8Array): Promise<string> {
  const digest = cryptoFramework.createMd('SHA256');
  await digest.update({ data: bytes });
  const result = await digest.digest();
  return Array.from(result.data).map((part: number): string => part.toString(16).padStart(2, '0')).join('');
}

function photoPath(folder: string, id: string, mime: string): string {
  if (!validMealPhotoId(id)) { throw new Error('餐次照片引用无效'); }
  return `${folder}${PHOTO_FOLDER}/${id}${extension(mime)}`;
}

function ensurePhotoFolder(folder: string): string {
  const path = folder + PHOTO_FOLDER;
  if (!fs.accessSync(path)) { fs.mkdirSync(path); }
  return path;
}

function atomicBytes(path: string, bytes: Uint8Array): void {
  const temp = `${path}.${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`;
  const file = fs.openSync(temp, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try {
    const count = fs.writeSync(file.fd, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    if (count !== bytes.byteLength) { throw new Error('照片写入不完整'); }
    fs.fsyncSync(file.fd);
  } catch (error) {
    fs.closeSync(file);
    if (fs.accessSync(temp)) { fs.unlinkSync(temp); }
    throw new Error(error instanceof Error ? error.message : '照片写入失败');
  }
  fs.closeSync(file);
  // Never replace a file created after the availability check.
  try { fs.moveFileSync(temp, path, 1); }
  catch (error) {
    if (fs.accessSync(temp)) { fs.unlinkSync(temp); }
    throw new Error(error instanceof Error ? error.message : '照片落盘失败');
  }
}

function bytesAt(path: string): Uint8Array {
  const file = fs.openSync(path, fs.OpenMode.READ_ONLY);
  try {
    const size = fs.statSync(file.fd).size;
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_MEAL_PHOTO_BYTES) { throw new Error('餐次照片大小无效'); }
    const buffer = new ArrayBuffer(size);
    if (fs.readSync(file.fd, buffer) !== size) { throw new Error('餐次照片读取不完整'); }
    return new Uint8Array(buffer);
  } finally { fs.closeSync(file); }
}

async function bytesFromPicker(context: common.UIAbilityContext, uri: string): Promise<Uint8Array> {
  const predicates = new dataSharePredicates.DataSharePredicates();
  predicates.equalTo(photoAccessHelper.PhotoKeys.URI, uri);
  const access = photoAccessHelper.getPhotoAccessHelper(context);
  const rows = await access.getAssets({ fetchColumns: [photoAccessHelper.PhotoKeys.URI], predicates: predicates });
  try {
    if (rows.getCount() !== 1) { throw new Error('所选照片已不可访问，可继续保存无照片记录'); }
    const asset = await rows.getFirstObject();
    const file = await fs.open(asset.uri, fs.OpenMode.READ_ONLY);
    try {
      const size = (await fs.stat(file.fd)).size;
      if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_MEAL_PHOTO_BYTES) { throw new Error('照片为空或超过 5 MiB；可继续保存无照片记录'); }
      const buffer = new ArrayBuffer(size);
      if (fs.readSync(file.fd, buffer) !== size) { throw new Error('照片读取不完整；可继续保存无照片记录'); }
      return new Uint8Array(buffer);
    } finally { fs.closeSync(file); }
  } finally { rows.close(); }
}

export async function chooseAndStoreMealPhoto(context: common.UIAbilityContext, reserved: Set<string>): Promise<MealPhotoSelection | undefined> {
  const filter = new photoAccessHelper.MimeTypeFilter();
  filter.mimeTypeArray = ['image/jpeg', 'image/png', 'image/webp'];
  const options = new photoAccessHelper.PhotoSelectOptions();
  options.maxSelectNumber = 1; options.mimeTypeFilter = filter; options.isPhotoTakingSupported = false;
  const selected = await new photoAccessHelper.PhotoViewPicker().select(options);
  const uri = selected.photoUris[0];
  if (!uri) { return undefined; }
  const bytes = await bytesFromPicker(context, uri);
  const mime = mimeOf(bytes);
  if (!await validMealPhotoBytes(bytes, mime)) { throw new Error('所选照片损坏或格式不受支持；可继续保存无照片记录'); }
  const sha256 = await mealPhotoSha256(bytes);
  ensurePhotoFolder(context.filesDir);
  const photoId = newMealPhotoId(context.filesDir, reserved, context.cacheDir);
  atomicBytes(photoPath(context.filesDir, photoId, mime), bytes);
  return { photoId: photoId, mime: mime, byteLength: bytes.byteLength, sha256: sha256 };
}

export function storedMealPhotoBytes(folder: string, photoId: string, mime: string): Uint8Array {
  const bytes = bytesAt(photoPath(folder, photoId, mime));
  if (mimeOf(bytes) !== mime) { throw new Error('餐次照片格式损坏'); }
  return bytes;
}

export function storedMealPhotoUri(folder: string, photoId: string, mime: string): string {
  if (!validMealPhotoId(photoId)) { return ''; }
  const path = photoPath(folder, photoId, mime);
  try { return fs.accessSync(path) ? fileUri.getUriFromPath(path) : ''; } catch { return ''; }
}

export function removeStoredMealPhoto(folder: string, photoId: string, mime: string): void {
  if (!validMealPhotoId(photoId)) { return; }
  try {
    const path = photoPath(folder, photoId, mime);
    if (fs.accessSync(path)) { fs.unlinkSync(path); }
  } catch { /* A stale or missing attachment never blocks the saved meal or state. */ }
}

export function installStagedMealPhoto(folder: string, photoId: string, mime: string, stagedPath: string,
  reserved: Set<string> = new Set<string>()): string {
  ensurePhotoFolder(folder);
  const installedId = photoIdExists(folder, photoId) ? newMealPhotoId(folder, reserved) : photoId;
  const bytes = bytesAt(stagedPath);
  if (mimeOf(bytes) !== mime) { throw new Error('暂存餐次照片已损坏'); }
  atomicBytes(photoPath(folder, installedId, mime), bytes);
  return installedId;
}

export function stageMealPhoto(context: common.UIAbilityContext, photoId: string, mime: string, bytes: Uint8Array): string {
  if (mimeOf(bytes) !== mime || bytes.length <= 0 || bytes.length > MAX_MEAL_PHOTO_BYTES) { throw new Error('备份照片格式或大小无效'); }
  const path = `${context.cacheDir}/restore-meal-${photoId}${extension(mime)}`;
  atomicBytes(path, bytes);
  return path;
}

export function discardStagedMealPhoto(context: common.UIAbilityContext, path: string): void {
  if (path.startsWith(context.cacheDir + '/') && !path.split('/').includes('..')) {
    try { if (fs.accessSync(path)) { fs.unlinkSync(path); } } catch {}
  }
}
