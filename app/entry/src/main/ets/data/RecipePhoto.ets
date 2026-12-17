import { common } from '@kit.AbilityKit';
import { dataSharePredicates } from '@kit.ArkData';
import { fileIo as fs } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';

export const MAX_RECIPE_PHOTO_BYTES: number = 5 * 1024 * 1024;
const RECIPE_SHARE_PHOTO_PREFIX: string = 'recipe-share-photo-';
const RECIPE_SHARE_PHOTO_RETENTION_MS: number = 24 * 60 * 60 * 1000;

export interface RecipePhotoFile {
  path: string;
  data: ArrayBuffer;
  mime: string;
  filename: string;
  size: number;
  metadataCleaned: true;
}

function mimeFromBytes(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) { return 'image/jpeg'; }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) { return 'image/png'; }
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) { return 'image/webp'; }
  return '';
}

function extensionFor(mime: string): string {
  if (mime === 'image/jpeg') { return '.jpg'; }
  if (mime === 'image/png') { return '.png'; }
  if (mime === 'image/webp') { return '.webp'; }
  throw new Error('只支持 JPEG、PNG、WebP 图片');
}

function copyBytes(source: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(source.length);
  copy.set(source);
  return copy.buffer;
}

function parseExifOrientation(text: string): number {
  const value = text.trim().toLowerCase();
  const descriptions: string[] = ['top-left', 'top-right', 'bottom-right', 'bottom-left',
    'left-top', 'right-top', 'right-bottom', 'left-bottom'];
  const index = descriptions.indexOf(value);
  if (index >= 0) { return index + 1; }
  const orientation = Number(value);
  if (Number.isInteger(orientation) && orientation >= 1 && orientation <= 8) { return orientation; }
  throw new Error('无法识别照片方向，请重新选择或另存照片');
}

async function applyExifOrientation(pixelMap: image.PixelMap, orientation: number): Promise<void> {
  switch (orientation) {
    case 2:
      await pixelMap.flip(true, false);
      break;
    case 3:
      await pixelMap.rotate(180);
      break;
    case 4:
      await pixelMap.flip(false, true);
      break;
    case 5:
      await pixelMap.flip(true, false);
      await pixelMap.rotate(270);
      break;
    case 6:
      await pixelMap.rotate(90);
      break;
    case 7:
      // EXIF Right-bottom is the anti-diagonal reflection. Vertical flip + 90 would duplicate orientation 5.
      await pixelMap.flip(true, false);
      await pixelMap.rotate(90);
      break;
    case 8:
      await pixelMap.rotate(270);
      break;
  }
}

async function cleanPhotoMetadata(bytes: Uint8Array, mime: string): Promise<Uint8Array> {
  const source = image.createImageSource(copyBytes(bytes));
  let pixelMap: image.PixelMap | undefined = undefined;
  let packer: image.ImagePacker | undefined = undefined;
  try {
    const orientationText = await source.getImageProperty(image.PropertyKey.ORIENTATION, { defaultValue: '1' });
    const orientation = parseExifOrientation(orientationText);
    pixelMap = await source.createPixelMap({ editable: true });
    await applyExifOrientation(pixelMap, orientation);
    packer = image.createImagePacker();
    const packedData = await packer.packToData(pixelMap, { format: mime, quality: 92, needsPackProperties: false });
    const cleaned = new Uint8Array(packedData.byteLength);
    cleaned.set(new Uint8Array(packedData));
    if (!cleaned.length || cleaned.length > MAX_RECIPE_PHOTO_BYTES || mimeFromBytes(cleaned) !== mime) {
      throw new Error('图片清理后的大小或格式无效');
    }
    return cleaned;
  } catch (error) {
    if (error instanceof Error) { throw new Error(error.message); }
    throw new Error('图片元数据清理失败');
  } finally {
    if (pixelMap) {
      try { await pixelMap.release(); } catch {}
    }
    if (packer) {
      try { await packer.release(); } catch {}
    }
    try { await source.release(); } catch {}
  }
}

export async function cleanRecipePhotoBytes(bytes: ArrayBuffer, mime: string): Promise<ArrayBuffer> {
  const original = new Uint8Array(bytes);
  if (!original.length || original.length > MAX_RECIPE_PHOTO_BYTES || mimeFromBytes(original) !== mime) {
    throw new Error('照片格式或大小无效');
  }
  return copyBytes(await cleanPhotoMetadata(original, mime));
}

function copyPhotoToCache(context: common.UIAbilityContext, bytes: Uint8Array, mime: string,
  prefix: string = 'recipe-photo-'): RecipePhotoFile {
  const path = context.cacheDir + '/' + prefix + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + extensionFor(mime);
  const file = fs.openSync(path, fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try {
    const written = fs.writeSync(file.fd, copyBytes(bytes));
    if (written !== bytes.length) { throw new Error('照片暂存不完整'); }
    fs.fsyncSync(file.fd);
  } catch (error) {
    fs.closeSync(file);
    if (fs.accessSync(path)) { fs.unlinkSync(path); }
    throw new Error(error instanceof Error ? error.message : '照片暂存失败');
  }
  fs.closeSync(file);
  return { path: path, data: copyBytes(bytes), mime: mime, filename: path.split('/').pop() ?? '',
    size: bytes.length, metadataCleaned: true };
}

async function readPhotoAsset(context: common.UIAbilityContext, uri: string): Promise<Uint8Array> {
  if (!uri.startsWith('file://media/Photo/')) { throw new Error('相册返回了无效的图片 URI'); }
  const predicates = new dataSharePredicates.DataSharePredicates();
  predicates.equalTo(photoAccessHelper.PhotoKeys.URI, uri);
  const access = photoAccessHelper.getPhotoAccessHelper(context);
  // Query only the URI returned by PhotoViewPicker. Its asset grant avoids broad library access.
  const rows = await access.getAssets({ fetchColumns: [photoAccessHelper.PhotoKeys.URI], predicates: predicates });
  try {
    if (rows.getCount() !== 1) { throw new Error('所选照片已不可访问，请重新选择'); }
    const asset = await rows.getFirstObject();
    const file = await fs.open(asset.uri, fs.OpenMode.READ_ONLY);
    try {
      const fileStat = await fs.stat(file.fd);
      if (fileStat.size <= 0) { throw new Error('所选照片为空'); }
      if (fileStat.size > MAX_RECIPE_PHOTO_BYTES) { throw new Error('照片超过 5 MiB 上限'); }
      const collected: Uint8Array[] = [];
      let remaining = fileStat.size;
      let total = 0;
      while (remaining > 0) {
        const chunk = new ArrayBuffer(Math.min(65536, remaining));
        const count = fs.readSync(file.fd, chunk);
        if (count <= 0) { break; }
        collected.push(new Uint8Array(chunk, 0, count));
        total += count;
        remaining -= count;
      }
      if (remaining !== 0 || total !== fileStat.size) { throw new Error('无法完整读取所选照片'); }
      const result = new Uint8Array(total);
      let offset = 0;
      for (const chunk of collected) {
        result.set(chunk, offset);
        offset += chunk.length;
      }
      return result;
    } finally { fs.closeSync(file); }
  } finally { rows.close(); }
}

async function removeExpiredSharePhotos(context: common.UIAbilityContext): Promise<void> {
  try {
    const filenames = await fs.listFile(context.cacheDir);
    const cutoff = Date.now() - RECIPE_SHARE_PHOTO_RETENTION_MS;
    for (const filename of filenames) {
      if (!/^recipe-share-photo-\d+-[a-z0-9]+\.(jpg|png|webp)$/.test(filename)) { continue; }
      const createdAt = Number(filename.slice(RECIPE_SHARE_PHOTO_PREFIX.length).split('-')[0]);
      if (!Number.isFinite(createdAt) || createdAt >= cutoff) { continue; }
      try { await fs.unlink(context.cacheDir + '/' + filename); } catch {}
    }
  } catch {}
}

// Must be called from the foreground UIAbility flow that owns the system picker.
export async function chooseRecipePhoto(context: common.UIAbilityContext): Promise<RecipePhotoFile | undefined> {
  const typeFilter = new photoAccessHelper.MimeTypeFilter();
  typeFilter.mimeTypeArray = ['image/jpeg', 'image/png', 'image/webp'];
  const options = new photoAccessHelper.PhotoSelectOptions();
  options.maxSelectNumber = 1;
  options.mimeTypeFilter = typeFilter;
  options.isPhotoTakingSupported = false;
  const selected = await new photoAccessHelper.PhotoViewPicker().select(options);
  const uri = selected.photoUris[0];
  if (!uri) { return undefined; }
  const bytes = await readPhotoAsset(context, uri);
  const mime = mimeFromBytes(bytes);
  if (!mime) { throw new Error('只支持 JPEG、PNG、WebP 图片'); }
  const cleaned = await cleanRecipePhotoBytes(copyBytes(bytes), mime);
  return copyPhotoToCache(context, new Uint8Array(cleaned), mime);
}

export async function savePrivatePhotoForSharing(context: common.UIAbilityContext, bytes: ArrayBuffer,
  mime: string): Promise<RecipePhotoFile> {
  // show() only confirms the panel is displayed. Retain clean files for receivers and reap on a later share.
  await removeExpiredSharePhotos(context);
  const cleaned = await cleanRecipePhotoBytes(bytes, mime);
  return copyPhotoToCache(context, new Uint8Array(cleaned), mime, RECIPE_SHARE_PHOTO_PREFIX);
}

export function removeRecipePhotoFile(context: common.UIAbilityContext, photo: RecipePhotoFile): void {
  if (photo.path.startsWith(context.cacheDir + '/') && !photo.path.split('/').includes('..') && fs.accessSync(photo.path)) {
    fs.unlinkSync(photo.path);
  }
}

export function detectRecipePhotoMime(bytes: ArrayBuffer): string {
  return mimeFromBytes(new Uint8Array(bytes));
}
