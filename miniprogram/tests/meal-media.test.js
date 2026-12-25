var assert = require('assert');
var crypto = require('crypto');
var fs = require('fs');
var path = require('path');
var media = require('../utils/meal-media');
var model = require('../utils/journal');
var cooking = require('../utils/cooking');
var state = require('../utils/state');
var transfer = require('../utils/transfer');

var JPEG = new Uint8Array(fs.readFileSync(path.join(__dirname, '../pages/recipes/photos/tomato-noodle.jpg')));
var PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
var WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
var GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00]);
var OLD_PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/5ncLrgAAAABJRU5ErkJggg==', 'base64'));
var DAY = model.dayKey(new Date());
function copy(value) { return JSON.parse(JSON.stringify(value)); }
function ab(value) { var bytes = value instanceof Uint8Array ? value : new Uint8Array(value); var next = new Uint8Array(bytes.length); next.set(bytes); return next.buffer; }
function byteArray(value) { return Array.from(value instanceof Uint8Array ? value : new Uint8Array(value)); }
function journalWithPhoto(photo, stateRow) {
  var journal = model.newJournal();
  journal.local.cooking.push({ id: 'meal-photo-record', day: DAY, slot: 'dinner', recipeIds: [], selfCooked: false,
    manualMealName: '外带晚餐', photoId: photo.photoId, photoMime: photo.photoMime });
  if (stateRow) { journal.life.states.push({ id: DAY, day: DAY, mood: 4, energy: 3, note: '状态保留' }); }
  return journal;
}
function pageInstance(name, options) {
  var pagePath = require.resolve('../pages/' + name + '/index');
  var previousPage = global.Page; var previousModule = require.cache[pagePath]; var definition;
  global.Page = function (value) { definition = value; };
  delete require.cache[pagePath];
  try { require(pagePath); } finally {
    if (previousPage === undefined) { delete global.Page; } else { global.Page = previousPage; }
    delete require.cache[pagePath]; if (previousModule) { require.cache[pagePath] = previousModule; }
  }
  var page = Object.assign({}, definition, { data: copy(definition.data) });
  page.setData = function (patch) { Object.assign(this.data, patch); };
  if (typeof page.onLoad === 'function') { page.onLoad(options || {}); }
  return page;
}
function expireDeleteTimer(page) {
  var previousTimeout = global.setTimeout; var expire;
  global.setTimeout = function (callback, delay) {
    assert.strictEqual(delay, 8000); expire = callback; return { mediaTestTimer: true };
  };
  try { page.deleteQuickMeal(); } finally { global.setTimeout = previousTimeout; }
  assert.strictEqual(typeof expire, 'function');
  return expire;
}
function settle() { return new Promise(function (resolve) { setImmediate(resolve); }); }
function runtime(action, options) {
  var old = global.wx; var values = Object.create(null); var files = Object.create(null);
  var settings = Object.assign({ choose: 'success', writeFailure: 0, partialWriteFailure: 0, readFailurePath: '',
    storageReadFailure: false, storageWriteFailure: 0, toasts: [], modalMessages: [], modalConfirm: true }, options || {});
  var manager = {
    writeFile: function (request) {
      if (settings.writeFailure > 0) { settings.writeFailure--; request.fail({ errCode: 1300202, errMsg: 'storage limit exceeded' }); return; }
      files[request.filePath] = request.encoding === 'utf8' ? request.data : new Uint8Array(request.data);
      if (settings.partialWriteFailure > 0) { settings.partialWriteFailure--; request.fail({ errCode: 1300005, errMsg: 'write failed after partial data' }); return; }
      request.success({});
    },
    readFile: function (request) {
      if (settings.readFailurePath && request.filePath === settings.readFailurePath) { request.fail({ errCode: 1300005, errMsg: 'read failed' }); return; }
      if (!Object.prototype.hasOwnProperty.call(files, request.filePath)) { request.fail({ errCode: 1300002, errMsg: 'file not exist' }); return; }
      var stored = files[request.filePath];
      request.success({ data: request.encoding === 'utf8' ? stored : ab(stored) });
    },
    unlink: function (request) {
      if (!Object.prototype.hasOwnProperty.call(files, request.filePath)) { request.fail({ errCode: 1300002, errMsg: 'file not exist' }); return; }
      delete files[request.filePath]; request.success({});
    }
  };
  global.wx = { env: { USER_DATA_PATH: '/wx/user' }, getFileSystemManager: function () { return manager; },
    getStorageSync: function (key) {
      if (settings.storageReadFailure) { throw new Error('mock storage read failed'); }
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : '';
    },
    setStorageSync: function (key, value) {
      if (settings.storageWriteFailure > 0) { settings.storageWriteFailure--; throw new Error('mock storage write failed'); }
      values[key] = copy(value);
    },
    removeStorageSync: function (key) { delete values[key]; },
    chooseMedia: function (request) {
      if (settings.choose === 'cancel') { request.fail({ errMsg: 'chooseMedia:fail cancel' }); return; }
      if (settings.choose === 'deny') { request.fail({ errMsg: 'chooseMedia:fail permission denied' }); return; }
      if (settings.choose === 'missing') { return; }
      request.success({ tempFiles: [{ tempFilePath: '/tmp/selected.jpg', fileType: 'jpg' }] });
    },
    showModal: function (request) { settings.modalMessages.push(request.content); request.success({ confirm: settings.modalConfirm }); },
    showToast: function (request) { settings.toasts.push(request.title); }
  };
  files['/tmp/selected.jpg'] = JPEG;
  return Promise.resolve().then(function () { return action({ files: files, values: values, manager: manager, settings: settings }); })
    .finally(function () { if (old === undefined) { delete global.wx; } else { global.wx = old; } });
}

var cases = [
  { name: 'JPEG/PNG/WebP MIME 允许且字节在 USER_DATA_PATH 往返，SHA-256 与 Node 校验一致', run: async function () {
    assert.strictEqual(media.detectMime(JPEG), 'image/jpeg'); assert.strictEqual(media.detectMime(PNG), 'image/png');
    assert.strictEqual(media.detectMime(WEBP), 'image/webp');
    await runtime(async function () {
      var storedJpeg = await media.storeBytes(JPEG, 'image/jpeg');
      var storedPng = await media.storeBytes(PNG, 'image/png');
      var storedWebp = await media.storeBytes(WEBP, 'image/webp');
      var storedPhotos = [storedJpeg, storedPng, storedWebp];
      var sourceBytes = [JPEG, PNG, WEBP];
      for (var index = 0; index < storedPhotos.length; index++) {
        var stored = storedPhotos[index];
        var bytes = sourceBytes[index];
        assert.ok(stored.photoId.indexOf('/') < 0);
        assert.deepStrictEqual(byteArray(await media.readRaw(stored.photoId, stored.photoMime)), byteArray(bytes));
        assert.strictEqual(stored.sha256, crypto.createHash('sha256').update(Buffer.from(bytes)).digest('hex'));
      }
    });
  } },
  { name: '拒绝非允许 MIME 或 MIME 与字节不匹配，旧照片、餐次和 DailyState 均不变', run: async function () {
    await runtime(async function () {
      var oldPhoto = await media.storeBytes(JPEG, 'image/jpeg');
      var journal = journalWithPhoto(oldPhoto, true);
      var snapshot = JSON.stringify(journal); assert.strictEqual(state.writeJournal(journal).ok, true);
      assert.strictEqual(media.detectMime(GIF), '');
      await assert.rejects(media.storeBytes(GIF, 'image/gif'), /JPEG、PNG 或 WebP/);
      await assert.rejects(media.storeBytes(PNG, 'image/gif'), /JPEG、PNG 或 WebP/);
      await assert.rejects(media.storeBytes(JPEG, 'image/png'), /JPEG、PNG 或 WebP/);
      assert.strictEqual(JSON.stringify(state.readJournal().journal), snapshot);
      assert.deepStrictEqual(byteArray(await media.readRaw(oldPhoto.photoId, oldPhoto.photoMime)), byteArray(JPEG));
    });
  } },
  { name: '选图取消、隐私拒绝、chooseMedia 不可用与沙盒写失败均保留旧图、Journal 和 DailyState', run: async function () {
    await runtime(async function (box) {
      var oldPhoto = await media.storeBytes(JPEG, 'image/jpeg');
      var journal = journalWithPhoto(oldPhoto, true);
      var original = JSON.stringify(journal); assert.strictEqual(state.writeJournal(journal).ok, true);
      box.settings.choose = 'cancel'; await assert.rejects(media.chooseAndStore(), /取消选图/);
      box.settings.choose = 'deny'; await assert.rejects(media.chooseAndStore(), /未获相册权限/);
      box.settings.choose = 'success'; box.settings.readFailurePath = '/tmp/selected.jpg';
      await assert.rejects(media.chooseAndStore(), /照片读取失败/);
      box.settings.readFailurePath = '';
      var chooseMedia = global.wx.chooseMedia; global.wx.chooseMedia = undefined;
      await assert.rejects(media.chooseAndStore(), /不支持选图/); global.wx.chooseMedia = chooseMedia;
      box.settings.choose = 'success'; box.settings.writeFailure = 1; await assert.rejects(media.chooseAndStore(), /空间不足/);
      assert.strictEqual(JSON.stringify(state.readJournal().journal), original);
      assert.deepStrictEqual(byteArray(await media.readRaw(oldPhoto.photoId, oldPhoto.photoMime)), byteArray(JPEG));
      assert.strictEqual(state.readJournal().journal.life.states[0].note, '状态保留');
      var pageDefinition; var priorPage = global.Page; var quickPath = require.resolve('../pages/quick-meal/index'); var cachedQuick = require.cache[quickPath];
      global.Page = function (definition) { pageDefinition = definition; }; delete require.cache[quickPath]; require('../pages/quick-meal/index');
      var page = Object.assign({}, pageDefinition, { data: { busy: false, photoId: oldPhoto.photoId, photoMime: oldPhoto.photoMime,
        photoPath: media.pathFor(oldPhoto.photoId, oldPhoto.photoMime), photoUnavailable: false, removePhoto: false, notice: '' }, _journal: journal,
        _originalPhotoId: oldPhoto.photoId, _originalPhotoMime: oldPhoto.photoMime });
      page.setData = function (patch) { Object.assign(this.data, patch); };
      try {
        box.settings.readFailurePath = '/tmp/selected.jpg'; page.choosePhoto(); await new Promise(function (resolve) { setImmediate(resolve); });
        assert.strictEqual(page.data.photoId, oldPhoto.photoId); assert.strictEqual(page.data.photoPath, media.pathFor(oldPhoto.photoId, oldPhoto.photoMime));
        assert.match(page.data.notice, /照片读取失败/);
      } finally {
        if (priorPage === undefined) { delete global.Page; } else { global.Page = priorPage; }
        delete require.cache[quickPath]; if (cachedQuick) { require.cache[quickPath] = cachedQuick; }
      }
    });
  } },
  { name: '写入后报错会清理半写文件，旧引用、旧照片和状态不变且无新悬空引用', run: async function () {
    await runtime(async function (box) {
      var oldPhoto = await media.storeBytes(JPEG, 'image/jpeg'); var journal = journalWithPhoto(oldPhoto, true);
      var snapshot = JSON.stringify(journal); assert.strictEqual(state.writeJournal(journal).ok, true);
      box.settings.partialWriteFailure = 1; await assert.rejects(media.chooseAndStore(), /照片写入失败/);
      assert.strictEqual(JSON.stringify(state.readJournal().journal), snapshot);
      assert.deepStrictEqual(byteArray(await media.readRaw(oldPhoto.photoId, oldPhoto.photoMime)), byteArray(JPEG));
      var persistedPhotos = Object.keys(box.files).filter(function (filePath) { return filePath.indexOf('/wx/user/meal-photo-') === 0; });
      assert.deepStrictEqual(persistedPhotos, [media.pathFor(oldPhoto.photoId, oldPhoto.photoMime)]);
      assert.strictEqual(state.readJournal().journal.local.cooking.some(function (row) { return row.photoId !== oldPhoto.photoId; }), false);
    });
  } },
  { name: 'chooseMedia 成功选取真实 JPEG 后先落沙盒，再原子保存餐次引用与状态', run: async function () {
    await runtime(async function () {
      var initial = model.newJournal();
      initial.life.states.push({ id: DAY, day: DAY, mood: 3, energy: null, note: '先前短记' });
      assert.strictEqual(state.writeJournal(initial).ok, true);
      var selected = await media.chooseAndStore();
      assert.strictEqual(selected.photoMime, 'image/jpeg');
      assert.deepStrictEqual(byteArray(await media.readRaw(selected.photoId, selected.photoMime)), byteArray(JPEG));
      var saved = cooking.commitQuickMeal({ day: DAY, slot: 'dinner', manualMealName: '真图晚餐', mood: 0, energy: 5, note: '',
        expectedMeal: '', expectedState: JSON.stringify(initial.life.states[0]), photoId: selected.photoId, photoMime: selected.photoMime });
      assert.strictEqual(saved.ok, true); assert.strictEqual(saved.meal.photoId, selected.photoId);
      assert.strictEqual(saved.journal.life.states[0].note, '先前短记');
      assert.deepStrictEqual(byteArray(await media.readRaw(saved.meal.photoId, saved.meal.photoMime)), byteArray(JPEG));
    });
  } },
  { name: '补记照片替换和移除只在提交后清理；撤销窗口内保留并可恢复原照片引用', run: async function () {
    await runtime(async function () {
      var oldPhoto = await media.storeBytes(JPEG, 'image/jpeg'); var newPhoto = await media.storeBytes(PNG, 'image/png');
      var journal = journalWithPhoto(oldPhoto, true); var oldMeal = journal.local.cooking[0];
      oldMeal.photoUnavailable = true;
      var replaced = cooking.applyQuickMeal(journal, { id: oldMeal.id, day: DAY, slot: 'dinner', manualMealName: oldMeal.manualMealName,
        mood: 0, energy: 0, note: '', expectedMeal: cooking.snapshot(oldMeal), expectedState: JSON.stringify(journal.life.states[0]),
        photoId: newPhoto.photoId, photoMime: newPhoto.photoMime });
      assert.strictEqual(replaced.photoId, newPhoto.photoId); assert.strictEqual(replaced.photoUnavailable, undefined);
      assert.strictEqual(cooking.cookedMeals(journal).length, 0);
      assert.strictEqual(await media.cleanupIfUnreferenced(oldPhoto.photoId, oldPhoto.photoMime, journal), true);
      var removedPhoto = { photoId: replaced.photoId, photoMime: replaced.photoMime };
      var removed = cooking.applyQuickMeal(journal, { id: replaced.id, day: DAY, slot: 'dinner', manualMealName: replaced.manualMealName,
        mood: 0, energy: 0, note: '', expectedMeal: cooking.snapshot(replaced), expectedState: JSON.stringify(journal.life.states[0]), removePhoto: true });
      assert.strictEqual(Object.prototype.hasOwnProperty.call(removed, 'photoId'), false);
      assert.strictEqual(await media.cleanupIfUnreferenced(removedPhoto.photoId, removedPhoto.photoMime, journal), true);
      var third = await media.storeBytes(JPEG, 'image/jpeg');
      var withThird = cooking.applyQuickMeal(journal, { id: replaced.id, day: DAY, slot: 'dinner', manualMealName: replaced.manualMealName,
        mood: 0, energy: 0, note: '', expectedMeal: cooking.snapshot(removed), expectedState: JSON.stringify(journal.life.states[0]),
        photoId: third.photoId, photoMime: third.photoMime });
      var deleteSnapshot = cooking.snapshot(withThird); var deleted = cooking.applyDeleteQuickMeal(journal, withThird.id, deleteSnapshot);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(journal.local.cooking[0] || {}, 'id'), false);
      assert.deepStrictEqual(byteArray(await media.readRaw(third.photoId, third.photoMime)), byteArray(JPEG));
      cooking.applyUndoQuickMeal(journal, deleted, JSON.stringify(journal));
      assert.strictEqual(journal.local.cooking[0].photoId, third.photoId);
      cooking.applyDeleteQuickMeal(journal, withThird.id, cooking.snapshot(journal.local.cooking[0]));
      assert.strictEqual(await media.cleanupIfUnreferenced(third.photoId, third.photoMime, journal), true);
    });
  } },
  { name: '完整備份 v4 精確去重 manifest 引用、回復清除不可用標記；JSON v3 不含照片', run: async function () {
    await runtime(async function (box) {
      var photo = await media.storeBytes(JPEG, 'image/jpeg');
      var source = journalWithPhoto(photo, true); var personal = { recipes: [], drafts: {} };
      source.local.cooking[0].photoUnavailable = true;
      source.local.cooking.push({ id: 'second-photo-reference', day: DAY, slot: 'lunch', recipeIds: [], selfCooked: false,
        manualMealName: '同一照片另一餐', photoId: photo.photoId, photoMime: photo.photoMime, photoUnavailable: true });
      var full = await transfer.makeFullBackupDocument(source, personal);
      assert.strictEqual(full.version, 4); assert.strictEqual(full.media.items.length, 1);
      assert.strictEqual(full.media.items[0].sha256, photo.sha256);
      assert.strictEqual(full.media.items[0].byteLength, JPEG.byteLength);
      assert.strictEqual(full.media.items[0].sha256, crypto.createHash('sha256')
        .update(Buffer.from(media.decodeBase64(full.media.items[0].data))).digest('hex'));
      assert.deepStrictEqual(full.media.items[0].recordIds, source.local.cooking.map(function (row) { return row.id; }));
      assert.strictEqual(Object.keys(box.files).filter(function (filePath) { return filePath.indexOf('/wx/user/meal-photo-') === 0; }).length, 1);
      var jsonOnly = transfer.makeBackupDocument(source, personal);
      assert.strictEqual(jsonOnly.version, 3); assert.strictEqual(Object.prototype.hasOwnProperty.call(jsonOnly, 'media'), false);
      assert.strictEqual(JSON.stringify(jsonOnly).indexOf('photoId') < 0, true);
      assert.strictEqual(JSON.stringify(jsonOnly).indexOf(media.encodeBase64(JPEG)) < 0, true);
      await media.remove(photo.photoId, photo.photoMime);
      var current = model.newJournal(); current.life.states.push({ id: DAY, day: DAY, mood: 2, energy: null, note: '当前状态' });
      assert.strictEqual(state.writeJournal(current).ok, true);
      var currentSnapshot = transfer.captureLocalSnapshot();
      var preview = transfer.previewBackupRestore(current, full, currentSnapshot);
      assert.strictEqual(preview.mediaStatus.available, 2);
      var applied = await transfer.applyBackupPreview(preview); assert.strictEqual(applied.ok, true);
      var restored = state.readJournal().journal;
      assert.strictEqual(restored.local.cooking.length, 2);
      assert.strictEqual(restored.local.cooking[0].photoId, photo.photoId);
      assert.strictEqual(restored.local.cooking.every(function (row) { return row.photoUnavailable === false; }), true);
      assert.strictEqual(restored.life.states[0].note, '状态保留');
      assert.deepStrictEqual(byteArray(await media.readRaw(photo.photoId, photo.photoMime)), byteArray(JPEG));
    });
  } },
  { name: 'v1-v3 旧备份可读；v4 缺失或哈希錯誤时保留 Journal/每日状态并标不可用', run: async function () {
    await runtime(async function () {
      var photo = await media.storeBytes(PNG, 'image/png'); var source = journalWithPhoto(photo, true);
      [1, 2, 3].forEach(function (version) {
        var legacy = copy(model.newJournal()); legacy.version = version;
        if (version === 1) { delete legacy.plans; }
        if (version < 3) { delete legacy.local; }
        assert.strictEqual(transfer.validateBackup(legacy).sourceVersion, version);
      });
      var full = await transfer.makeFullBackupDocument(source, { recipes: [], drafts: {} });
      var damaged = copy(full); damaged.media.items[0].sha256 = '0'.repeat(64);
      var missing = copy(full); missing.media.items = [];
      var extraRecordId = copy(full); extraRecordId.media.items[0].recordIds.push('unrelated-record');
      var missingRecordId = copy(full); missingRecordId.media.items[0].recordIds.pop();
      var duplicateRecordId = copy(full); duplicateRecordId.media.items[0].recordIds.push(duplicateRecordId.media.items[0].recordIds[0]);
      var duplicateItem = copy(full); duplicateItem.media.items.push(copy(duplicateItem.media.items[0]));
      var damagedBackups = [damaged, missing, extraRecordId, missingRecordId, duplicateRecordId, duplicateItem];
      for (var variant = 0; variant < damagedBackups.length; variant++) {
        var current = model.newJournal(); assert.strictEqual(state.writeJournal(current).ok, true);
        var currentSnapshot = transfer.captureLocalSnapshot();
        var preview = transfer.previewBackupRestore(current, damagedBackups[variant], currentSnapshot);
        assert.strictEqual(preview.mediaStatus.missing, 1);
        var applied = await transfer.applyBackupPreview(preview); assert.strictEqual(applied.ok, true);
        var restored = state.readJournal().journal;
        assert.strictEqual(restored.local.cooking.length, 1);
        assert.strictEqual(restored.local.cooking[0].photoUnavailable, true);
        assert.strictEqual(restored.life.states[0].note, '状态保留');
      }
    });
  } },
  { name: '撤销到期时 Journal 读取失败会保留旧照片，不依据不确定状态清理', run: async function () {
    await runtime(async function (box) {
      var photo = await media.storeBytes(PNG, 'image/png');
      var journal = journalWithPhoto(photo, true); assert.strictEqual(state.writeJournal(journal).ok, true);
      var page = pageInstance('quick-meal', { day: DAY, id: journal.local.cooking[0].id });
      expireDeleteTimer(page);
      box.settings.storageReadFailure = true; page.onUnload(); box.settings.storageReadFailure = false;
      await settle();
      assert.strictEqual(state.readJournal().journal.local.cooking.length, 0);
      assert.deepStrictEqual(byteArray(await media.readRaw(photo.photoId, photo.photoMime)), byteArray(PNG));
    });
  } },
  { name: '撤销定时器按最新 Journal 引用清理，共享照片仍被保留', run: async function () {
    await runtime(async function () {
      var photo = await media.storeBytes(PNG, 'image/png');
      var journal = journalWithPhoto(photo, true); assert.strictEqual(state.writeJournal(journal).ok, true);
      var page = pageInstance('quick-meal', { day: DAY, id: journal.local.cooking[0].id });
      var expire = expireDeleteTimer(page);
      var shared = copy(journal.local.cooking[0]); shared.id = 'latest-shared-reference'; shared.slot = 'dinner';
      assert.strictEqual(state.updateJournal(function (latest) { latest.local.cooking.push(shared); }).ok, true);
      expire(); await settle();
      assert.strictEqual(state.readJournal().journal.local.cooking[0].photoId, photo.photoId);
      assert.deepStrictEqual(byteArray(await media.readRaw(photo.photoId, photo.photoMime)), byteArray(PNG));
    });
  } },
  { name: '撤销期清理后新餐次不再引用已过期照片文件', run: async function () {
    await runtime(async function () {
      var photo = await media.storeBytes(PNG, 'image/png');
      var journal = journalWithPhoto(photo, true); assert.strictEqual(state.writeJournal(journal).ok, true);
      var page = pageInstance('quick-meal', { day: DAY, id: journal.local.cooking[0].id });
      expireDeleteTimer(page)(); await settle();
      assert.strictEqual(await media.remove(photo.photoId, photo.photoMime), false);
      page.inputMealName({ detail: { value: '撤销后新餐' } }); page.saveQuickMeal();
      var saved = state.readJournal().journal.local.cooking[0];
      assert.strictEqual(saved.manualMealName, '撤销后新餐');
      assert.strictEqual(saved.photoId, undefined);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(saved, 'photoMime'), false);
    });
  } },
  { name: 'v4 恢复后 Journal 写入失败会回滚新媒体并保留旧 Journal 和旧照片', run: async function () {
    await runtime(async function () {
      var oldPhoto = await media.storeBytes(JPEG, 'image/jpeg');
      var current = journalWithPhoto(oldPhoto, true); current.life.states[0].note = '恢复前状态';
      assert.strictEqual(state.writeJournal(current).ok, true);
      var incomingPhoto = await media.storeBytes(PNG, 'image/png');
      var incoming = journalWithPhoto(incomingPhoto, true); incoming.life.states[0].note = '备份状态';
      var full = await transfer.makeFullBackupDocument(incoming, { recipes: [], drafts: {} });
      assert.strictEqual(await media.remove(incomingPhoto.photoId, incomingPhoto.photoMime), true);
      var preview = transfer.previewBackupRestore(current, full, transfer.captureLocalSnapshot());
      var writeJournal = state.writeJournal;
      state.writeJournal = function () { return { ok: false, error: { code: 'write-failed', message: 'mock Journal commit failure' } }; };
      var applied;
      try { applied = await transfer.applyBackupPreview(preview); } finally { state.writeJournal = writeJournal; }
      assert.strictEqual(applied.ok, false);
      assert.deepStrictEqual(state.readJournal().journal, current);
      assert.deepStrictEqual(byteArray(await media.readRaw(oldPhoto.photoId, oldPhoto.photoMime)), byteArray(JPEG));
      await assert.rejects(media.readRaw(incomingPhoto.photoId, incomingPhoto.photoMime));
    });
  } },
  { name: '从 v4 恢复后重新导出 v3 不携带 media、照片字段或照片字节', run: async function () {
    await runtime(async function () {
      var photo = await media.storeBytes(JPEG, 'image/jpeg'); var source = journalWithPhoto(photo, true);
      var full = await transfer.makeFullBackupDocument(source, { recipes: [], drafts: {} });
      assert.strictEqual(await media.remove(photo.photoId, photo.photoMime), true);
      var current = model.newJournal(); assert.strictEqual(state.writeJournal(current).ok, true);
      var preview = transfer.previewBackupRestore(current, full, transfer.captureLocalSnapshot());
      var applied = await transfer.applyBackupPreview(preview); assert.strictEqual(applied.ok, true);
      var snapshot = transfer.captureLocalSnapshot();
      assert.strictEqual(Object.prototype.hasOwnProperty.call(snapshot.journal, 'media'), false);
      var jsonOnly = transfer.makeBackupDocument(snapshot.journal, snapshot.personal);
      assert.strictEqual(jsonOnly.version, 3);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(jsonOnly, 'media'), false);
      assert.strictEqual(JSON.stringify(jsonOnly).indexOf('photoId'), -1);
      assert.strictEqual(JSON.stringify(jsonOnly).indexOf(media.encodeBase64(JPEG)), -1);
      assert.strictEqual(state.readJournal().journal.local.cooking[0].photoUnavailable, false);
    });
  } },
  { name: 'v1-v2 旧备份保留本机照片与 DailyState，不误标附件不可用', run: async function () {
    await runtime(async function () {
      for (var version = 1; version <= 2; version++) {
        var photo = await media.storeBytes(PNG, 'image/png'); var current = journalWithPhoto(photo, true);
        assert.strictEqual(state.writeJournal(current).ok, true);
        var legacy = { version: version, entries: [], meals: [], favorites: [] };
        if (version === 2) { legacy.plans = []; }
        var preview = transfer.previewBackupRestore(current, legacy, transfer.captureLocalSnapshot());
        var applied = await transfer.applyBackupPreview(preview); assert.strictEqual(applied.ok, true);
        var restored = state.readJournal().journal;
        assert.strictEqual(restored.local.cooking[0].photoId, photo.photoId);
        assert.strictEqual(restored.local.cooking[0].photoUnavailable, undefined);
        assert.deepStrictEqual(restored.life.states, current.life.states);
        assert.deepStrictEqual(byteArray(await media.readRaw(photo.photoId, photo.photoMime)), byteArray(PNG));
      }
    });
  } },
  { name: 'v1-v4 恢复预览、可见说明和确认文案与各版本照片行为一致', run: async function () {
    await runtime(async function (box) {
      box.settings.modalConfirm = false;
      var dataToolsTemplate = fs.readFileSync(require.resolve('../pages/data-tools/index.wxml'), 'utf8');
      assert.ok(dataToolsTemplate.indexOf('{{previewMediaText}}') >= 0);
      var photo = await media.storeBytes(PNG, 'image/png'); var current = journalWithPhoto(photo, true);
      assert.strictEqual(state.writeJournal(current).ok, true);
      var personal = { recipes: [], drafts: {} };
      function renderConfirmation(document) {
        var preview = transfer.previewBackupRestore(current, document, transfer.captureLocalSnapshot());
        var page = pageInstance('data-tools'); page._pendingBackup = preview; page.renderBackupPreview();
        page.setData({ confirmChecked: true }); page.confirmImport();
        return { preview: preview, page: page, modal: box.settings.modalMessages[box.settings.modalMessages.length - 1] };
      }
      var legacyV1 = { version: 1, entries: [], meals: [], favorites: [] };
      var legacyV2 = { version: 2, entries: [], meals: [], favorites: [], plans: [] };
      [legacyV1, legacyV2].forEach(function (legacy) {
        var rendered = renderConfirmation(legacy);
        assert.match(rendered.preview.summary, /本机现有做菜打卡及照片状态保持原样/);
        assert.strictEqual(rendered.preview.journal.local.cooking[0].photoId, photo.photoId);
        assert.notStrictEqual(rendered.preview.journal.local.cooking[0].photoUnavailable, true);
        assert.match(rendered.page.data.previewMediaText, /本机现有做菜打卡和照片状态会保留/);
        assert.match(rendered.modal, /本机现有做菜打卡及照片状态会保留/);
        assert.doesNotMatch(rendered.modal, /标记附件不可用/);
      });
      var v3JsonOnly = transfer.makeBackupDocument(current, personal);
      var v3WithoutRefs = renderConfirmation(v3JsonOnly);
      assert.match(v3WithoutRefs.preview.summary, /v3 JSON-only 备份不含照片字节/);
      assert.match(v3WithoutRefs.preview.summary, /本次没有餐次照片引用需要处理/);
      assert.doesNotMatch(v3WithoutRefs.preview.summary, /标为附件不可用/);
      assert.match(v3WithoutRefs.page.data.previewMediaText, /本次没有餐次照片引用需要处理/);
      var v3WithRefsDocument = copy(current); v3WithRefsDocument.version = 3;
      var v3WithRefs = renderConfirmation(v3WithRefsDocument);
      assert.match(v3WithRefs.preview.summary, /1 条带照片引用的餐次会保留记录并标为附件不可用/);
      assert.strictEqual(v3WithRefs.preview.journal.local.cooking[0].photoUnavailable, true);
      assert.match(v3WithRefs.page.data.previewMediaText, /1 条带照片引用的餐次会保留记录并标记附件不可用/);
      assert.match(v3WithRefs.modal, /仅带照片引用的餐次会保留记录并标记附件不可用/);
      var fullV4 = await transfer.makeFullBackupDocument(current, personal);
      var v4 = renderConfirmation(fullV4);
      assert.match(v4.preview.summary, /按 v4 清单校验/);
      assert.match(v4.page.data.previewMediaText, /照片清单：1 条可用/);
      assert.match(v4.modal, /按 v4 manifest 清单逐项校验/);
    });
  } },
  { name: '恢复媒体半写失败清理最终路径，保留餐次和 DailyState 并标附件不可用', run: async function () {
    await runtime(async function (box) {
      var photo = await media.storeBytes(PNG, 'image/png'); var source = journalWithPhoto(photo, true);
      var full = await transfer.makeFullBackupDocument(source, { recipes: [], drafts: {} });
      assert.strictEqual(await media.remove(photo.photoId, photo.photoMime), true);
      var current = model.newJournal(); assert.strictEqual(state.writeJournal(current).ok, true);
      var preview = transfer.previewBackupRestore(current, full, transfer.captureLocalSnapshot());
      box.settings.partialWriteFailure = 1;
      var applied = await transfer.applyBackupPreview(preview);
      assert.strictEqual(applied.ok, true);
      var restored = state.readJournal().journal;
      assert.strictEqual(restored.local.cooking.length, 1);
      assert.strictEqual(restored.local.cooking[0].photoUnavailable, true);
      assert.deepStrictEqual(restored.life.states, source.life.states);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(box.files, media.pathFor(photo.photoId, photo.photoMime)), false);
    });
  } },
  { name: '缺图恢复完成后显示附件不可用和重选照片/重新导出引导', run: async function () {
    await runtime(async function (box) {
      var photo = await media.storeBytes(PNG, 'image/png'); var source = journalWithPhoto(photo, true);
      var full = await transfer.makeFullBackupDocument(source, { recipes: [], drafts: {} });
      var fullWithPhoto = copy(full);
      full.media.items = [];
      var current = model.newJournal(); assert.strictEqual(state.writeJournal(current).ok, true);
      var preview = transfer.previewBackupRestore(current, full, transfer.captureLocalSnapshot());
      var page = pageInstance('data-tools'); page._pendingBackup = preview;
      await page.applyConfirmedImport('backup');
      var restored = state.readJournal().journal;
      assert.strictEqual(restored.local.cooking[0].photoUnavailable, true);
      assert.deepStrictEqual(restored.life.states, source.life.states);
      assert.match(page.data.recoveryWarning, /附件不可用/);
      assert.match(page.data.recoveryWarning, /重新选择照片/);
      assert.match(box.settings.toasts.join(' '), /照片附件不可用/);
      var retryJournal = state.readJournal().journal;
      var retryPreview = transfer.previewBackupRestore(retryJournal, fullWithPhoto, transfer.captureLocalSnapshot());
      page._pendingBackup = retryPreview;
      await page.applyConfirmedImport('backup');
      var retried = state.readJournal().journal;
      assert.strictEqual(retried.local.cooking[0].photoUnavailable, false);
      assert.strictEqual(page.data.recoveryWarning, '');
      assert.deepStrictEqual(byteArray(await media.readRaw(photo.photoId, photo.photoMime)), byteArray(PNG));
    });
  } },
  { name: 'v4 顶层 media 缺失按空清单降级并可用完整备份重试', run: async function () {
    await runtime(async function (box) {
      var photo = await media.storeBytes(PNG, 'image/png'); var source = journalWithPhoto(photo, true);
      assert.strictEqual(state.writeJournal(source).ok, true);
      var full = await transfer.makeFullBackupDocument(source, { recipes: [], drafts: {} });
      var missingMedia = copy(full); delete missingMedia.media;
      var checked = transfer.validateBackup(missingMedia);
      assert.strictEqual(checked.sourceVersion, 4);
      assert.deepStrictEqual(checked.media, { version: 1, items: [] });
      assert.strictEqual(Object.prototype.hasOwnProperty.call(missingMedia, 'media'), false);
      assert.strictEqual(await media.remove(photo.photoId, photo.photoMime), true);
      var page = pageInstance('data-tools');
      var preview = transfer.previewBackupRestore(source, missingMedia, transfer.captureLocalSnapshot());
      assert.strictEqual(preview.mediaStatus.available, 0);
      assert.strictEqual(preview.mediaStatus.missing, 1);
      page._pendingBackup = preview; page.renderBackupPreview();
      assert.strictEqual(page.data.previewHasMedia, true);
      assert.match(page.data.previewMediaText, /0 条可用，1 条缺失或校验失败/);
      await page.applyConfirmedImport('backup');
      var degraded = state.readJournal().journal;
      assert.strictEqual(degraded.local.cooking.length, 1);
      assert.strictEqual(degraded.local.cooking[0].photoId, photo.photoId);
      assert.strictEqual(degraded.local.cooking[0].photoMime, photo.photoMime);
      assert.strictEqual(degraded.local.cooking[0].photoUnavailable, true);
      assert.deepStrictEqual(degraded.life.states, source.life.states);
      assert.strictEqual(Object.keys(box.files).some(function (filePath) { return filePath.indexOf('/wx/user/meal-photo-') === 0; }), false);
      assert.match(page.data.recoveryWarning, /附件不可用/);
      assert.match(page.data.recoveryWarning, /重新选择照片/);
      assert.match(page.data.recoveryWarning, /重新导出含照片的完整备份/);
      assert.match(box.settings.toasts.join(' '), /照片附件不可用/);
      var retry = transfer.previewBackupRestore(degraded, full, transfer.captureLocalSnapshot());
      assert.strictEqual(retry.mediaStatus.available, 1);
      assert.strictEqual(retry.mediaStatus.missing, 0);
      page._pendingBackup = retry; page.renderBackupPreview();
      await page.applyConfirmedImport('backup');
      var restored = state.readJournal().journal;
      assert.strictEqual(restored.local.cooking[0].photoUnavailable, false);
      assert.deepStrictEqual(restored.life.states, source.life.states);
      assert.deepStrictEqual(byteArray(await media.readRaw(photo.photoId, photo.photoMime)), byteArray(PNG));
      assert.strictEqual(page.data.recoveryWarning, '');
    });
  } },
  { name: 'v4 同键坏行或串餐降级后，再导出不把旧文件挂回共享餐次，保留邻餐照片', run: async function () {
    await runtime(async function (box) {
      var photo = await media.storeBytes(PNG, 'image/png');
      var neighbor = await media.storeBytes(JPEG, 'image/jpeg');
      var source = journalWithPhoto(photo, true);
      var first = source.local.cooking[0];
      source.local.cooking.push(Object.assign({}, first, { id: 'shared', slot: 'lunch' }),
        Object.assign({}, first, { id: 'other', slot: 'breakfast', photoId: neighbor.photoId, photoMime: neighbor.photoMime }));
      var full = await transfer.makeFullBackupDocument(source, { recipes: [], drafts: {} });
      var item = full.media.items[0]; var good = full.media.items[1]; var bad = { photoId: item.photoId };
      await media.writeBytes(photo.photoId, photo.photoMime, OLD_PNG);
      var variants = [[bad, good, item], [item, good, bad], [Object.assign({}, item, { recordIds: [first.id, 'other'] }), good]];
      for (var i = 0; i < variants.length; i++) {
        full.media.items = variants[i];
        var current = journalWithPhoto(photo, false);
        assert.strictEqual(state.writeJournal(current).ok, true);
        var page = pageInstance('data-tools');
        page._pendingBackup = transfer.previewBackupRestore(current, full, transfer.captureLocalSnapshot());
        page.renderBackupPreview();
        assert.match(page.data.previewMediaText, /1 条可用，2 条缺失或校验失败/);
        page.toggleConfirm(); page.confirmImport(); await settle();
        assert.match(page.data.recoveryWarning, /2 个餐次照片附件不可用/);
        var reopened = pageInstance('data-tools'); reopened.exportBackup(); await settle();
        var output = JSON.parse(box.files['/wx/user/' + reopened.data.exportName]);
        assert.deepStrictEqual(output.media.items, [good]);
        assert.deepStrictEqual(output.life.states, source.life.states);
        assert.deepStrictEqual(output.local.cooking, source.local.cooking.map(function (row) {
          return Object.assign({}, row, { photoUnavailable: row.photoId === photo.photoId });
        }));
        assert.deepStrictEqual(await media.readRaw(photo.photoId, photo.photoMime), OLD_PNG);
        assert.deepStrictEqual(await media.readRaw(neighbor.photoId, neighbor.photoMime), JPEG);
      }
    });
  } },
  { name: 'v4 页面导出遇到混合共享引用不误绑旧图，原包可重试并再次共享', run: async function () {
    await runtime(async function (box) {
      var photo = await media.storeBytes(PNG, 'image/png');
      var source = journalWithPhoto(photo, true);
      source.local.cooking.push(Object.assign({}, source.local.cooking[0], { id: 'shared', slot: 'lunch' }));
      var original = await transfer.makeFullBackupDocument(source, { recipes: [], drafts: {} });
      for (var i = 0; i < 2; i++) {
        var mixed = copy(source);
        mixed.local.cooking[i].photoUnavailable = true;
        await media.writeBytes(photo.photoId, photo.photoMime, OLD_PNG);
        assert.strictEqual(state.writeJournal(mixed).ok, true);
        var page = pageInstance('data-tools'); page.exportBackup(); await settle();
        var output = JSON.parse(box.files['/wx/user/' + page.data.exportName]);
        assert.deepStrictEqual(state.readJournal().journal, mixed);
        assert.deepStrictEqual(await media.readRaw(photo.photoId, photo.photoMime), OLD_PNG);
        assert.deepStrictEqual(output.media.items, []);
        assert.ok(output.local.cooking.every(function (row) { return row.photoUnavailable; }));
        var preview = transfer.previewBackupRestore(mixed, output, transfer.captureLocalSnapshot());
        assert.strictEqual(preview.mediaStatus.missing, 2);
        assert.strictEqual((await transfer.applyBackupPreview(preview)).mediaUnavailable, 2);
        var current = transfer.captureLocalSnapshot();
        var retry = transfer.previewBackupRestore(current.journal, original, current);
        assert.strictEqual((await transfer.applyBackupPreview(retry)).mediaUnavailable, 0);
        assert.deepStrictEqual(await media.readRaw(photo.photoId, photo.photoMime), PNG);
        page.exportBackup(); await settle();
        assert.deepStrictEqual(JSON.parse(box.files['/wx/user/' + page.data.exportName]).media, original.media);
      }
    });
  } },
  { name: 'v4 长度和摘要自洽的截断图不覆盖原图、不接受换图、也不再导出', run: async function () {
    await runtime(async function (box) {
      var fullWebp = Uint8Array.from(Buffer.from('UklGRkgAAABXRUJQVlA4IDwAAADwAQCdASoIAAYAAUAmJbACdLoB+AAEgwAA/vPhIGZrwr/yDIAErMXbN8n/4kMIYx32s/jKnxlT/i5gAAA=', 'base64'));
      var inputs = [[JPEG, JPEG.slice(0, 3)], [PNG, PNG.slice(0, 8)], [fullWebp, WEBP]];
      for (var i = 0; i < inputs.length; i++) {
        var bytes = inputs[i][0]; var header = inputs[i][1];
        var photo = await media.storeBytes(bytes);
        var current = journalWithPhoto(photo, true);
        assert.strictEqual(state.writeJournal(current).ok, true);
        var collections = { recipes: [], drafts: {} };
        var full = await transfer.makeFullBackupDocument(current, collections);
        var item = full.media.items[0];
        assert.deepStrictEqual(media.checkItem(item), bytes);
        item.data = media.encodeBase64(header); item.byteLength = header.length;
        item.sha256 = crypto.createHash('sha256').update(header).digest('hex');
        var preview = transfer.previewBackupRestore(current, full, transfer.captureLocalSnapshot());
        assert.strictEqual(preview.mediaStatus.missing, 1);
        assert.strictEqual((await transfer.applyBackupPreview(preview)).mediaUnavailable, 1);
        assert.deepStrictEqual(await media.readRaw(photo.photoId, photo.photoMime), bytes);
        assert.deepStrictEqual(state.readJournal().journal.life.states, current.life.states);
        assert.strictEqual(state.writeJournal(current).ok, true);
        box.files['/tmp/selected.jpg'] = header;
        var form = pageInstance('quick-meal', { day: DAY, id: current.local.cooking[0].id });
        form.choosePhoto(); await settle();
        assert.match(form.data.notice, /不完整/);
        form.saveQuickMeal(); await settle();
        assert.strictEqual(state.readJournal().journal.local.cooking[0].photoId, photo.photoId);
        assert.deepStrictEqual(await media.readRaw(photo.photoId, photo.photoMime), bytes);
        box.files[photo.path] = header;
        var out = await transfer.makeFullBackupDocument(current, collections, { skipUnavailable: true });
        assert.deepStrictEqual(out.media.items, []);
        assert.strictEqual(out.local.cooking[0].photoUnavailable, true);
      }
    });
  } },
  { name: '餐食记录照片字段需成对且不改变补记非自炊统计口径', run: function () {
    var journal = model.newJournal();
    var row = { id: 'manual-with-photo', day: DAY, slot: 'lunch', recipeIds: [], selfCooked: false, manualMealName: '食堂午餐',
      photoId: 'photo_123', photoMime: 'image/jpeg' };
    journal.local.cooking.push(row);
    assert.strictEqual(model.validate(journal), true); assert.strictEqual(cooking.cookedMeals(journal).length, 0);
    row.photoMime = 'text/plain'; assert.strictEqual(model.validate(journal), false);
  } }
];

module.exports = cases;
