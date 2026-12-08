'use strict';

/**
 * 私有菜谱照片：收、验、去元数据、存、取。
 *
 * - 上限 5 MiB（超过按 413 拒）；
 * - 只认 JPEG / PNG / WebP，按文件头签名判断，Content-Type 只作参考；
 * - 落盘前去掉元数据：JPEG 丢弃 APP0–APP15 与 COM 段，PNG 丢弃 eXIf/tEXt/zTXt/iTXt/tIME 块，
 *   WebP 丢弃 EXIF 与 XMP 块，GPS 信息随 EXIF 一起去掉；
 * - 文件名是 16 字节随机 + 扩展名，不暴露账号或菜谱 ID；
 * - 不返回原图其它信息，GET 只回图片字节与 Content-Type。
 */

const fs = require('node:fs');
const store = require('./store.cjs');

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MIME_BY_EXT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

class PhotoError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.body = { error: message };
  }
}

function startsWith(buffer, bytes) {
  if (buffer.length < bytes.length) return false;
  return bytes.every((byte, index) => buffer[index] === byte);
}

function sniffMime(buffer) {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (buffer.length >= 16 && buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = buffer.toString('latin1', 12, 16);
    if (chunk === 'VP8 ' || chunk === 'VP8L' || chunk === 'VP8X') return 'image/webp';
  }
  return null;
}

function stripJpeg(buffer) {
  const parts = [buffer.subarray(0, 2)];
  let index = 2;
  while (index + 1 < buffer.length) {
    if (buffer[index] !== 0xff) throw new PhotoError(400, 'JPEG 结构无法解析');
    const marker = buffer[index + 1];
    if (marker === 0xd9) {
      parts.push(buffer.subarray(index, index + 2));
      return Buffer.concat(parts);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      index += 2;
      continue;
    }
    if (marker === 0xda) {
      parts.push(buffer.subarray(index));
      return Buffer.concat(parts);
    }
    if (index + 4 > buffer.length) throw new PhotoError(400, 'JPEG 结构无法解析');
    const length = buffer.readUInt16BE(index + 2);
    if (length < 2 || index + 2 + length > buffer.length) throw new PhotoError(400, 'JPEG 结构无法解析');
    const segment = buffer.subarray(index, index + 2 + length);
    const isMetadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) parts.push(segment);
    index += 2 + length;
  }
  throw new PhotoError(400, 'JPEG 缺少结束标记');
}

const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function stripPng(buffer) {
  const parts = [buffer.subarray(0, 8)];
  let index = 8;
  while (index + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(index);
    const type = buffer.toString('latin1', index + 4, index + 8);
    const end = index + 12 + length;
    if (end > buffer.length) throw new PhotoError(400, 'PNG 结构无法解析');
    if (!PNG_DROP.has(type)) parts.push(buffer.subarray(index, end));
    index = end;
    if (type === 'IEND') break;
  }
  return Buffer.concat(parts);
}

function stripWebp(buffer) {
  const parts = [];
  let index = 12;
  while (index + 8 <= buffer.length) {
    const fourcc = buffer.toString('latin1', index, index + 4);
    const size = buffer.readUInt32LE(index + 4);
    const end = index + 8 + size + (size % 2);
    if (end > buffer.length + 1) throw new PhotoError(400, 'WebP 结构无法解析');
    if (fourcc !== 'EXIF' && fourcc !== 'XMP ') parts.push(buffer.subarray(index, Math.min(end, buffer.length)));
    index = end;
  }
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return Buffer.concat([header, body]);
}

/** 校验并清掉元数据。失败抛 PhotoError（413/400）。 */
function prepare(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new PhotoError(400, '图片内容为空');
  if (buffer.length > MAX_PHOTO_BYTES) throw new PhotoError(413, '图片超过 5 MiB 上限');
  const mime = sniffMime(buffer);
  if (!mime) throw new PhotoError(400, '只支持 JPEG、PNG、WebP 图片');
  let clean;
  if (mime === 'image/jpeg') clean = stripJpeg(buffer);
  else if (mime === 'image/png') clean = stripPng(buffer);
  else clean = stripWebp(buffer);
  if (!clean.length) throw new PhotoError(400, '图片清洗后为空');
  if (clean.length > MAX_PHOTO_BYTES) throw new PhotoError(413, '图片超过 5 MiB 上限');
  return { buffer: clean, mime };
}

/** 落盘并返回照片元信息 {name, mime, bytes}。 */
function save(buffer) {
  const { buffer: clean, mime } = prepare(buffer);
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp';
  const name = store.uniqueName('photo', '.' + ext);
  const file = store.photoPath(name);
  if (!file) throw new PhotoError(500, '照片文件名生成失败');
  store.ensureDirs();
  fs.writeFileSync(file, clean);
  return { name, mime, bytes: clean.length };
}

function remove(name) {
  const file = store.photoPath(name);
  if (file) store.removeFileIfExists(file);
}

function read(name) {
  const file = store.photoPath(name);
  if (!file) return null;
  try {
    return fs.readFileSync(file);
  } catch {
    return null;
  }
}

function mimeOf(name) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

/**
 * 从 multipart/form-data 里取第一个 image/* 部件（Android 侧习惯的写法）。
 * 找不到返回 null；边界解析很宽松，够本地联调用，不做完整 RFC 校验。
 */
function fromMultipart(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(contentType || ''));
  if (!match) return null;
  const boundary = '--' + (match[1] || match[2]).trim();
  let index = buffer.indexOf(boundary);
  while (index >= 0) {
    const start = index + boundary.length;
    const next = buffer.indexOf(boundary, start);
    if (next < 0) break;
    const part = buffer.subarray(start, next);
    const split = part.indexOf('\r\n\r\n');
    if (split >= 0) {
      const headers = part.subarray(0, split).toString('latin1').toLowerCase();
      if (/content-type:\s*image\//.test(headers)) {
        let body = part.subarray(split + 4);
        if (body.length >= 2 && body[body.length - 2] === 0x0d && body[body.length - 1] === 0x0a) {
          body = body.subarray(0, body.length - 2);
        }
        return body;
      }
    }
    index = next;
  }
  return null;
}

// 兼容两种入口：save/prepare；后两者供服务端在不需要落盘时使用。
function inspect(buffer) {
  const mime = sniffMime(buffer);
  return { mime, bytes: buffer ? buffer.length : 0 };
}

module.exports = {
  MAX_PHOTO_BYTES,
  PhotoError,
  sniffMime,
  prepare,
  save,
  remove,
  read,
  mimeOf,
  inspect,
  fromMultipart,
};
