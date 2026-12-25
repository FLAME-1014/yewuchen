// 餐次照片只写入微信小程序 USER_DATA_PATH，不涉及个人菜谱或网络。
var SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];
var BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function fail(message, code) { var error = new Error(message); error.code = code || 'media-failed'; return error; }
function hasOwn(value, key) { return Object.prototype.hasOwnProperty.call(value, key); }
function bytesOf(value) {
  if (value instanceof ArrayBuffer) { return new Uint8Array(value); }
  if (ArrayBuffer.isView(value)) { return new Uint8Array(value.buffer, value.byteOffset, value.byteLength); }
  if (Array.isArray(value)) { return new Uint8Array(value); }
  throw fail('照片文件内容无法读取', 'media-corrupt');
}
function copyBytes(value) { return new Uint8Array(bytesOf(value)); }
function arrayBuffer(value) { var bytes = bytesOf(value); var copy = new Uint8Array(bytes.length); copy.set(bytes); return copy.buffer; }
function rotr(value, bits) { return (value >>> bits) | (value << (32 - bits)); }
function sha256(value) {
  var input = bytesOf(value);
  var bitLength = input.length * 8;
  var paddedLength = Math.ceil((input.length + 9) / 64) * 64;
  var padded = new Uint8Array(paddedLength);
  padded.set(input); padded[input.length] = 0x80;
  var high = Math.floor(bitLength / 0x100000000); var low = bitLength >>> 0;
  padded[paddedLength - 8] = high >>> 24; padded[paddedLength - 7] = high >>> 16;
  padded[paddedLength - 6] = high >>> 8; padded[paddedLength - 5] = high;
  padded[paddedLength - 4] = low >>> 24; padded[paddedLength - 3] = low >>> 16;
  padded[paddedLength - 2] = low >>> 8; padded[paddedLength - 1] = low;
  var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  var words = new Uint32Array(64);
  for (var offset = 0; offset < padded.length; offset += 64) {
    var i;
    for (i = 0; i < 16; i++) {
      var at = offset + i * 4; words[i] = ((padded[at] << 24) | (padded[at + 1] << 16) | (padded[at + 2] << 8) | padded[at + 3]) >>> 0;
    }
    for (i = 16; i < 64; i++) {
      var s0 = rotr(words[i - 15], 7) ^ rotr(words[i - 15], 18) ^ (words[i - 15] >>> 3);
      var s1 = rotr(words[i - 2], 17) ^ rotr(words[i - 2], 19) ^ (words[i - 2] >>> 10);
      words[i] = (words[i - 16] + s0 + words[i - 7] + s1) >>> 0;
    }
    var a = h[0]; var b = h[1]; var c = h[2]; var d = h[3];
    var e = h[4]; var f = h[5]; var g = h[6]; var z = h[7];
    for (i = 0; i < 64; i++) {
      var big1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      var choose = (e & f) ^ (~e & g);
      var t1 = (z + big1 + choose + SHA_K[i] + words[i]) >>> 0;
      var big0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      var majority = (a & b) ^ (a & c) ^ (b & c);
      var t2 = (big0 + majority) >>> 0;
      z = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + z) >>> 0;
  }
  return h.map(function (word) { return ('00000000' + word.toString(16)).slice(-8); }).join('');
}
function detectMime(value) {
  var bytes = bytesOf(value);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) { return 'image/jpeg'; }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) { return 'image/png'; }
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) { return 'image/webp'; }
  return '';
}
// MIME 签名和摘要都不能排除文件截断。只检查图像主体与容器边界，不代替像素解码。
function hasJpegScan(bytes) {
  var frame = false; var i = 2;
  while (i + 3 < bytes.length && bytes[i] === 0xff) {
    while (bytes[i] === 0xff) { i++; }
    var marker = bytes[i++];
    var size = bytes[i] * 256 + bytes[i + 1];
    if (size < 2 || i + size > bytes.length) { return false; }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      frame = size >= 11 && !!(bytes[i + 5] || bytes[i + 6]);
    }
    if (marker === 0xda) {
      if (!frame || size < 8) { return false; }
      // 允许渐进式多次扫描和结束标记之后的相机附加数据。
      for (i += size + 1; i + 1 < bytes.length; i++) {
        if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) { return true; }
      }
      return false;
    }
    i += size;
  }
  return false;
}
function hasImageBody(bytes, mime) {
  if (!mime || detectMime(bytes) !== mime) { return false; }
  if (mime === 'image/jpeg') { return hasJpegScan(bytes); }
  var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  var i; var size; var type;
  if (mime === 'image/png') {
    if (bytes.length < 33 || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452 ||
      !view.getUint32(16) || !view.getUint32(20)) { return false; } // IHDR
    var compressed = 0;
    for (i = 33; i + 12 <= bytes.length; i += 12 + size) {
      size = view.getUint32(i); type = view.getUint32(i + 4);
      if (i + 12 + size > bytes.length) { return false; }
      if (type === 0x49444154) { compressed += size; } // IDAT
      if (type === 0x49454e44) { return size === 0 && compressed > 6; } // IEND
    }
    return false;
  }
  var end = view.getUint32(4, true) + 8; // WebP RIFF
  if (end > bytes.length) { return false; }
  var image = false;
  for (i = 12; i + 8 <= end; i += 8 + size + (size % 2)) {
    type = view.getUint32(i); size = view.getUint32(i + 4, true);
    if (i + 8 + size > end) { return false; }
    if ((type === 0x56503820 && size > 10) || (type === 0x5650384c && size > 5) ||
      (type === 0x414e4d46 && size > 29)) { image = true; } // VP8 / VP8L / ANMF
  }
  return image && i === end;
}
function encodeBase64(value) {
  var bytes = bytesOf(value); var output = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var a = bytes[i]; var hasB = i + 1 < bytes.length; var hasC = i + 2 < bytes.length;
    var b = hasB ? bytes[i + 1] : 0; var c = hasC ? bytes[i + 2] : 0;
    output += BASE64.charAt(a >> 2) + BASE64.charAt(((a & 3) << 4) | (b >> 4)) +
      (hasB ? BASE64.charAt(((b & 15) << 2) | (c >> 6)) : '=') + (hasC ? BASE64.charAt(c & 63) : '=');
  }
  return output;
}
function decodeBase64(value) {
  if (typeof value !== 'string' || value.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw fail('备份中的照片字节无法解码', 'media-corrupt');
  }
  var padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  var output = new Uint8Array(value.length / 4 * 3 - padding); var index = 0;
  for (var i = 0; i < value.length; i += 4) {
    var n = (BASE64.indexOf(value[i]) << 18) | (BASE64.indexOf(value[i + 1]) << 12) |
      ((BASE64.indexOf(value[i + 2]) & 63) << 6) | (BASE64.indexOf(value[i + 3]) & 63);
    if (index < output.length) { output[index++] = n >> 16; }
    if (index < output.length) { output[index++] = n >> 8; }
    if (index < output.length) { output[index++] = n; }
  }
  return output;
}
function validId(value) { return typeof value === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(value); }
function mimeExtension(mime) { return mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : ''; }
function rootPath() {
  var root = typeof wx !== 'undefined' && wx && wx.env && wx.env.USER_DATA_PATH;
  if (typeof root !== 'string' || !root.trim()) { throw fail('无法定位小程序本机用户文件目录', 'file-unavailable'); }
  return root.replace(/\/$/, '');
}
function pathFor(photoId, mime) {
  if (!validId(photoId) || !mimeExtension(mime)) { return ''; }
  try { return rootPath() + '/meal-photo-' + photoId + '.' + mimeExtension(mime); } catch (error) { return ''; }
}
function manager() {
  if (typeof wx === 'undefined' || !wx || typeof wx.getFileSystemManager !== 'function') { throw fail('当前环境不支持小程序本机文件系统', 'file-unavailable'); }
  return wx.getFileSystemManager();
}
function call(method, options) {
  return new Promise(function (resolve, reject) {
    var fs; try { fs = manager(); } catch (error) { reject(error); return; }
    if (!fs || typeof fs[method] !== 'function') { reject(fail('当前基础库缺少照片文件操作能力', 'file-unavailable')); return; }
    var request = Object.assign({}, options, { success: resolve, fail: reject });
    try { fs[method](request); } catch (error) { reject(error); }
  });
}
function readRaw(photoId, mime) { return call('readFile', { filePath: pathFor(photoId, mime) }).then(function (result) { return copyBytes(result && result.data); }); }
function errorCode(error) { return error && (error.errCode !== undefined ? Number(error.errCode) : Number(error.code)); }
function sameBytes(left, right) {
  if (left.length !== right.length) { return false; }
  for (var index = 0; index < left.length; index++) { if (left[index] !== right[index]) { return false; } }
  return true;
}
function restoreSnapshot(photoId, mime, value) {
  var bytes = copyBytes(value);
  return call('writeFile', { filePath: pathFor(photoId, mime), data: arrayBuffer(bytes) })
    .then(function () { return readRaw(photoId, mime); })
    .then(function (checked) {
      if (!sameBytes(checked, bytes)) { throw fail('旧照片回滚校验失败', 'media-rollback-failed'); }
      return true;
    });
}
function writeBytes(photoId, mime, value) {
  var bytes = copyBytes(value);
  if (!validId(photoId) || !mimeExtension(mime) || detectMime(bytes) !== mime) { return Promise.reject(fail('照片格式或标识无效', 'media-corrupt')); }
  return call('writeFile', { filePath: pathFor(photoId, mime), data: arrayBuffer(bytes) })
    .then(function () { return readRaw(photoId, mime); })
    .then(function (checked) { if (sha256(checked) !== sha256(bytes)) { throw fail('照片写入回读不一致，请重试', 'media-verify-failed'); } return { photoId: photoId, photoMime: mime, byteLength: bytes.length, sha256: sha256(bytes), path: pathFor(photoId, mime) }; });
}
function randomId() { return 'mp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12); }
function storeBytes(value, expectedMime) {
  var bytes; var mime; try { bytes = copyBytes(value); mime = detectMime(bytes); } catch (error) { return Promise.reject(error); }
  if (!mime || (expectedMime && expectedMime !== mime)) { return Promise.reject(fail('请选择有效的 JPEG、PNG 或 WebP 图片', 'media-type')); }
  var id = randomId();
  return writeBytes(id, mime, bytes).catch(function (error) {
    var code = error && (error.errCode !== undefined ? Number(error.errCode) : Number(error.code));
    var detail = String(error && (error.errMsg || error.message || '') || '').toLowerCase();
    var message = code === 1300202 || /no space|storage.*limit|insufficient storage/.test(detail) ?
      '本机照片空间不足或写入失败；旧照片与表单已保留，可释放空间后重试' :
      '本机照片写入失败；旧照片与表单已保留，可重试';
    return call('unlink', { filePath: pathFor(id, mime) }).catch(function () {}).then(function () { throw fail(message, 'media-write-failed'); });
  });
}
function importFile(filePath, expectedMime) {
  if (typeof filePath !== 'string' || !filePath) { return Promise.reject(fail('没有取得所选照片路径', 'media-read-failed')); }
  return call('readFile', { filePath: filePath }).then(function (result) {
    var bytes = bytesOf(result && result.data); var mime = detectMime(bytes);
    if (mime && !hasImageBody(bytes, mime)) { throw fail('照片文件不完整，原照片与表单已保留，请重新选择', 'media-corrupt'); }
    return storeBytes(bytes, expectedMime);
  })
    .catch(function (error) { throw error && error.code ? error : fail('照片读取失败；旧照片与表单已保留，可重试', 'media-read-failed'); });
}
function chooseAndStore() {
  return new Promise(function (resolve, reject) {
    if (typeof wx === 'undefined' || !wx || typeof wx.chooseMedia !== 'function') { reject(fail('当前基础库不支持选图，请更新微信后重试', 'choose-unavailable')); return; }
    try {
      wx.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album', 'camera'], success: function (result) {
        var file = result && result.tempFiles && result.tempFiles[0];
        if (!file || !file.tempFilePath) { reject(fail('没有取得所选照片，原表单保持不变', 'media-read-failed')); return; }
        importFile(file.tempFilePath).then(resolve, reject);
      }, fail: function (error) {
        var detail = String(error && error.errMsg || '').toLowerCase();
        if (detail.indexOf('cancel') >= 0) { reject(fail('已取消选图，原照片与表单保持不变', 'cancelled')); return; }
        reject(fail('选图失败或未获相册权限；原照片与表单保持不变，可重试', 'choose-failed'));
      } });
    } catch (error) { reject(fail('选图失败；原照片与表单保持不变，可重试', 'choose-failed')); }
  });
}
function refs(journal) {
  var logs = journal && journal.local && Array.isArray(journal.local.cooking) ? journal.local.cooking : [];
  return logs.filter(function (row) { return row && validId(row.photoId); });
}
function hasReference(journal, photoId) { return refs(journal).some(function (row) { return row.photoId === photoId; }); }
function remove(photoId, mime) {
  var path = pathFor(photoId, mime); if (!path) { return Promise.resolve(false); }
  return call('unlink', { filePath: path }).then(function () { return true; }).catch(function () { return false; });
}
function cleanupIfUnreferenced(photoId, mime, journal) { return hasReference(journal, photoId) ? Promise.resolve(false) : remove(photoId, mime); }
function collectManifest(journal, options) {
  var copy = JSON.parse(JSON.stringify(journal)); var groups = Object.create(null);
  refs(copy).forEach(function (row) {
    var group = groups[row.photoId] || (groups[row.photoId] = { mime: row.photoMime, rows: [] });
    group.rows.push(row);
    if (row.photoUnavailable) { group.unavailable = true; }
  });
  var ids = Object.keys(groups); var items = [];
  return ids.reduce(function (promise, id) {
    return promise.then(function () {
      var group = groups[id];
      function markUnavailable() { group.rows.forEach(function (row) { row.photoUnavailable = true; }); }
      // v4 按 photoId 校验整组餐次。任一引用不可用时，页面导出不能用同名旧文件补齐整组。
      if (options && options.skipUnavailable && group.unavailable) { markUnavailable(); return; }
      return readRaw(id, group.mime).then(function (bytes) {
        if (!hasImageBody(bytes, group.mime)) { throw fail('照片格式校验失败', 'media-corrupt'); }
        items.push({ photoId: id, mime: group.mime, byteLength: bytes.length, sha256: sha256(bytes),
          recordIds: group.rows.map(function (row) { return row.id; }), data: encodeBase64(bytes) });
      }).catch(markUnavailable);
    });
  }, Promise.resolve()).then(function () { return { journal: copy, media: { version: 1, items: items } }; });
}
function checkItem(item) {
  try {
    if (!item || !validId(item.photoId) || ['image/jpeg', 'image/png', 'image/webp'].indexOf(item.mime) < 0 ||
      !Number.isInteger(item.byteLength) || item.byteLength < 1 || typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256) ||
      !Array.isArray(item.recordIds) || !item.recordIds.length || item.recordIds.some(function (id, index) { return typeof id !== 'string' || !id || item.recordIds.indexOf(id) !== index; })) { return null; }
    var bytes = decodeBase64(item.data);
    if (bytes.length !== item.byteLength || !hasImageBody(bytes, item.mime) || sha256(bytes) !== item.sha256) { return null; }
    return bytes;
  } catch (error) { return null; }
}
function validatedManifest(journal, manifest) {
  var expected = Object.create(null);
  var all = refs(journal);
  all.forEach(function (row) {
    var group = expected[row.photoId];
    if (!group) { group = expected[row.photoId] = { recordIds: [], mime: row.photoMime, consistentMime: true }; }
    if (group.recordIds.indexOf(row.id) < 0) { group.recordIds.push(row.id); }
    if (group.mime !== row.photoMime) { group.consistentMime = false; }
  });
  var counts = Object.create(null);
  var first = Object.create(null);
  var items = manifest && Array.isArray(manifest.items) ? manifest.items : [];
  items.forEach(function (item) {
    if (!item || !validId(item.photoId)) { return; }
    counts[item.photoId] = (counts[item.photoId] || 0) + 1;
    if (counts[item.photoId] === 1) { first[item.photoId] = item; }
  });
  var valid = Object.create(null);
  Object.keys(expected).forEach(function (photoId) {
    var group = expected[photoId];
    var item = first[photoId];
    if (counts[photoId] !== 1 || !group.consistentMime || !item || item.mime !== group.mime || !checkItem(item) ||
      item.recordIds.length !== group.recordIds.length || item.recordIds.some(function (id) { return group.recordIds.indexOf(id) < 0; })) { return; }
    valid[photoId] = item;
  });
  return { expected: expected, valid: valid };
}
function manifestAvailability(journal, manifest) {
  var index = validatedManifest(journal, manifest);
  var all = refs(journal); var available = 0; var missing = 0;
  all.forEach(function (row) {
    if (index.valid[row.photoId]) { available++; } else { missing++; }
  });
  return { available: available, missing: missing, validPhotoIds: index.valid };
}
function restoreManifest(journal, manifest) {
  var index = validatedManifest(journal, manifest);
  var writes = [];
  var logs = refs(journal);
  return logs.reduce(function (promise, row) {
    return promise.then(function () {
      var item = index.valid[row.photoId]; var bytes = item ? checkItem(item) : null;
      if (!bytes) { row.photoUnavailable = true; return; }
      return readRaw(row.photoId, row.photoMime).then(function (current) {
        if (sha256(current) === item.sha256 && detectMime(current) === item.mime) { row.photoUnavailable = false; return; }
        return writeBytes(row.photoId, row.photoMime, bytes).then(function (written) { writes.push(written); row.photoUnavailable = false; })
          .catch(function () {
            return restoreSnapshot(row.photoId, row.photoMime, current).then(function () { row.photoUnavailable = true; });
          });
      }, function (error) {
        if (errorCode(error) !== 1300002) { row.photoUnavailable = true; return; }
        return writeBytes(row.photoId, row.photoMime, bytes).then(function (written) { writes.push(written); row.photoUnavailable = false; })
          .catch(function () {
            return remove(row.photoId, row.photoMime).then(function () { row.photoUnavailable = true; });
          });
      });
    });
  }, Promise.resolve()).then(function () { return writes; });
}
function cleanupRemoved(previous, next) {
  var old = refs(previous); var nextIds = Object.create(null);
  refs(next).forEach(function (row) { nextIds[row.photoId] = true; });
  var seen = Object.create(null);
  return old.reduce(function (promise, row) {
    return promise.then(function () {
      if (seen[row.photoId] || nextIds[row.photoId]) { return; }
      seen[row.photoId] = true; return remove(row.photoId, row.photoMime);
    });
  }, Promise.resolve());
}

module.exports = { sha256: sha256, detectMime: detectMime, encodeBase64: encodeBase64, decodeBase64: decodeBase64,
  pathFor: pathFor, storeBytes: storeBytes, importFile: importFile, chooseAndStore: chooseAndStore, readRaw: readRaw,
  writeBytes: writeBytes, restoreSnapshot: restoreSnapshot, remove: remove, hasReference: hasReference, cleanupIfUnreferenced: cleanupIfUnreferenced,
  collectManifest: collectManifest, checkItem: checkItem, manifestAvailability: manifestAvailability,
  restoreManifest: restoreManifest, cleanupRemoved: cleanupRemoved };
