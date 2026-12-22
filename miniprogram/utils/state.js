var storage = require('./storage');
var model = require('./journal');
var JOURNAL_KEY = 'journal.v3';
var BACKUP_KEY = 'journal.v3.backup';
var PENDING_KEY = 'journal.commit-pending';
var transactionActive = false;
var transactionJournal = null;

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function failure(code, message) { return { code: code, message: message }; }
function publishStorageError(error) {
  try {
    if (typeof getApp !== 'function') { return; }
    var app = getApp();
    if (app && app.globalData) { app.globalData.storageError = error || null; }
  } catch (ignored) {}
}
function activeFailure() {
  return { ok: false, journal: transactionJournal ? clone(transactionJournal) : model.newJournal(),
    error: failure('write-failed', '本机记录正在保存，请稍后重试') };
}
function supportedLegacy(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    [1, 2, 3].indexOf(value.version) < 0) { return null; }
  var candidate;
  try { candidate = clone(value); } catch (error) { return null; }
  if (candidate.version === 1 && candidate.plans === undefined) { candidate.plans = []; }
  if (candidate.version < 3) { candidate.local = model.newJournal().local; }
  if (candidate.life === undefined) { candidate.life = model.newJournal().life; }
  candidate.version = 3;
  return model.validate(candidate) ? candidate : null;
}
function decodeJournal(raw) {
  var value;
  try { value = typeof raw === 'string' ? JSON.parse(raw) : clone(raw); } catch (error) { return null; }
  if (model.validate(value)) { return value; }
  return supportedLegacy(value);
}
function recoverPendingWrite() {
  var rawMarker;
  try { rawMarker = storage.readStrict(PENDING_KEY, null); } catch (error) {
    return failure('read-failed', '读取本机提交标记失败，主库未接受；备份键未修改，请重试');
  }
  if (rawMarker === null) { return null; }
  var marker;
  try { marker = typeof rawMarker === 'string' ? JSON.parse(rawMarker) : clone(rawMarker); } catch (error) { marker = null; }
  if (!marker || marker.version !== 1 || typeof marker.hadJournal !== 'boolean') {
    return failure('corrupt', '本机提交标记无效，主库未读取；备份键未修改');
  }
  if (marker.hadJournal) {
    var backupRaw;
    try { backupRaw = storage.readStrict(BACKUP_KEY, null); } catch (error) {
      return failure('read-failed', '读取本机恢复备份失败，提交标记保留，主库未接受');
    }
    var backup = backupRaw === null ? null : decodeJournal(backupRaw);
    if (!backup) { return failure('corrupt', '本机恢复备份缺失或无效，提交标记保留，主库未接受'); }
    try { storage.writeChecked(JOURNAL_KEY, clone(backup)); } catch (error) {
      return failure('write-failed', '恢复旧本机资料失败，提交标记保留且备份未修改，请重试');
    }
  } else {
    try {
      if (storage.readStrict(JOURNAL_KEY, null) !== null) { storage.remove(JOURNAL_KEY); }
    } catch (error) {
      return failure('write-failed', '清除首次提交的未完成主库失败，提交标记和备份已保留');
    }
  }
  try { storage.remove(PENDING_KEY); } catch (error) {
    return failure('write-failed', '旧本机资料已恢复，但提交标记清理失败；备份已保留，请重试');
  }
  return null;
}
function readJournal() {
  var recoveryError = recoverPendingWrite();
  if (recoveryError) {
    publishStorageError(recoveryError);
    return { journal: model.newJournal(), error: recoveryError };
  }
  var raw;
  try { raw = storage.readStrict(JOURNAL_KEY, null); } catch (error) {
    var readError = failure('read-failed', '读取本机资料失败，请稍后重试');
    publishStorageError(readError);
    return { journal: model.newJournal(), error: readError };
  }
  if (raw === null) { publishStorageError(null); return { journal: model.newJournal(), error: null }; }
  var value;
  try { value = typeof raw === 'string' ? JSON.parse(raw) : clone(raw); } catch (error) {
    var parseError = failure('corrupt', '本机资料格式损坏，原资料已保留，请勿覆盖');
    publishStorageError(parseError);
    return { journal: model.newJournal(), error: parseError };
  }
  if (!model.validate(value)) {
    var migrated = supportedLegacy(value);
    if (migrated) { publishStorageError(null); return { journal: migrated, error: null }; }
    var validationError = failure('corrupt', '本机资料包含无效记录，原资料已保留，请勿覆盖');
    publishStorageError(validationError);
    return { journal: model.normalize(value), error: validationError };
  }
  publishStorageError(null);
  return { journal: value, error: null };
}

function persist(journal, previous) {
  if (!model.validate(journal)) {
    return { ok: false, error: failure('corrupt', '待保存的资料无效，请核对后重试') };
  }
  try {
    // 备份和提交标记均严格回读成功后才允许动主库。
    var expectedMain = storage.readStrict(JOURNAL_KEY, null);
    var expectedBackup = storage.readStrict(BACKUP_KEY, null);
    var expectedMarker = storage.readStrict(PENDING_KEY, null);
    if (expectedMarker !== null) { throw new Error('本机存在未完成的提交标记，请先恢复'); }
    var marker = { version: 1, hadJournal: expectedMain !== null };
    storage.writeChecked(BACKUP_KEY, clone(previous), expectedBackup);
    storage.writeChecked(PENDING_KEY, marker, expectedMarker);
    storage.writeChecked(JOURNAL_KEY, clone(journal), expectedMain);
    try {
      storage.remove(PENDING_KEY);
    } catch (clearError) {
      var markerDurable = false;
      try {
        var currentMarker = storage.readStrict(PENDING_KEY, null);
        if (JSON.stringify(currentMarker) === JSON.stringify(marker)) { markerDurable = true; }
        else {
          storage.writeChecked(PENDING_KEY, marker, currentMarker);
          markerDurable = true;
        }
      } catch (markerError) {}
      var restored = false;
      try {
        if (marker.hadJournal) { storage.writeChecked(JOURNAL_KEY, clone(previous), journal); }
        else if (storage.readStrict(JOURNAL_KEY, null) !== null) { storage.remove(JOURNAL_KEY); }
        restored = true;
      } catch (restoreError) {}
      return { ok: false, error: failure('write-failed', restored ?
        '提交标记清理失败，旧本机资料已恢复；备份已保留，请重试' :
        markerDurable ? '提交标记清理和主库恢复未完成；恢复标记和备份已保留，请重试' :
          '提交标记清理和恢复标记写入均失败；主库恢复状态未确认，备份已保留') };
    }
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error: failure('write-failed', error && (error.rollbackFailed || error.recoveryPending) ?
      '保存本机资料失败，当前状态未确认，请重试恢复后再保存' : '保存本机资料失败，原资料已保留，请重试') };
  }
}
function writeJournal(journal) {
  if (transactionActive) { return activeFailure(); }
  transactionActive = true;
  try {
    var current = readJournal();
    if (current.error) { return { ok: false, error: current.error }; }
    transactionJournal = clone(current.journal);
    var result = persist(journal, current.journal);
    if (!result.ok) { result.journal = current.journal; }
    publishStorageError(result.error);
    return result;
  } finally { transactionActive = false; transactionJournal = null; }
}
function updateJournal(updater) {
  if (transactionActive) { return activeFailure(); }
  transactionActive = true;
  try {
    var current = readJournal();
    if (current.error) { return { ok: false, journal: current.journal, error: current.error }; }
    transactionJournal = clone(current.journal);
    var draft = clone(current.journal);
    try {
      if (typeof updater !== 'function') { throw new Error('需要资料更新函数'); }
      var returned = updater(draft);
      if (returned !== undefined) { draft = returned; }
      if (draft && typeof draft.then === 'function') { throw new Error('资料更新函数必须同步完成'); }
    } catch (error) {
      return { ok: false, journal: current.journal, error: failure('write-failed', '资料未能更新，原资料已保留，请重试') };
    }
    // 副作用或重入若已经改变主库，拒绝用这份旧快照提交。
    try {
      var latest = storage.readStrict(JOURNAL_KEY, null);
      if (latest !== null && typeof latest === 'string') { latest = JSON.parse(latest); }
      var unchanged;
      if (latest === null) { unchanged = JSON.stringify(current.journal) === JSON.stringify(model.newJournal()); }
      else if (model.validate(latest)) { unchanged = JSON.stringify(latest) === JSON.stringify(current.journal); }
      else {
        var migratedLatest = supportedLegacy(latest);
        unchanged = !!migratedLatest && JSON.stringify(migratedLatest) === JSON.stringify(current.journal);
      }
      if (!unchanged) {
        return { ok: false, journal: current.journal,
          error: failure('write-failed', '本机资料已在更新时变化，未覆盖新记录，请重试') };
      }
    } catch (error) {
      var verifyError = failure('read-failed', '更新期间本机资料读取失败，未保存，请恢复后重试');
      publishStorageError(verifyError);
      return { ok: false, journal: current.journal, error: verifyError };
    }
    var result = persist(draft, current.journal);
    publishStorageError(result.ok ? null : result.error);
    return { ok: result.ok, journal: result.ok ? clone(draft) : current.journal, error: result.error };
  } finally { transactionActive = false; transactionJournal = null; }
}

module.exports = { readJournal: readJournal, writeJournal: writeJournal, updateJournal: updateJournal };
