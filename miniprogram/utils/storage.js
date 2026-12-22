// 小程序本机存储适配器。Node 检查时没有 wx，因此回退到进程内存。
var STORAGE_PREFIX = 'flame.wx.';
var memoryStore = Object.create(null);
var activeWrites = Object.create(null);
var pendingRestores = Object.create(null);
var recovering = Object.create(null);

function storageKey(key) {
  var value = String(key == null ? '' : key).trim();
  if (!value) {
    throw new Error('本机存储 key 不能为空');
  }
  return STORAGE_PREFIX + value;
}

function hasWxStorage() {
  return typeof wx !== 'undefined' && wx !== null &&
    typeof wx.getStorageSync === 'function' &&
    typeof wx.setStorageSync === 'function' &&
    typeof wx.removeStorageSync === 'function';
}
function wxRuntime() { return typeof wx !== 'undefined' && wx !== null; }
function requireStorageMethod(method) {
  if (typeof wx[method] !== 'function') { throw new Error('本机存储暂不可用，请重试'); }
}
function readStored(fullKey, fallback) {
  if (wxRuntime()) {
    requireStorageMethod('getStorageSync');
    var value = wx.getStorageSync(fullKey);
    return value === undefined || value === null || value === '' ? fallback : value;
  }
  return Object.prototype.hasOwnProperty.call(memoryStore, fullKey) ? memoryStore[fullKey] : fallback;
}
function writeStored(fullKey, value) {
  if (wxRuntime()) {
    requireStorageMethod('setStorageSync');
    wx.setStorageSync(fullKey, value);
  } else { memoryStore[fullKey] = value; }
}
function removeStored(fullKey) {
  if (wxRuntime()) {
    requireStorageMethod('removeStorageSync');
    wx.removeStorageSync(fullKey);
  }
  delete memoryStore[fullKey];
}

function read(key, fallback) {
  var fullKey = storageKey(key);
  if (hasWxStorage()) {
    try {
      var value = wx.getStorageSync(fullKey);
      return value === undefined || value === null || value === '' ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }
  return Object.prototype.hasOwnProperty.call(memoryStore, fullKey) ? memoryStore[fullKey] : fallback;
}

// 严格读：wx 读取异常直接抛出，让调用方区分「没有数据」与「读不出来」。
function readStrict(key, fallback) {
  var fullKey = storageKey(key);
  recoverPending(fullKey);
  return readStored(fullKey, fallback);
}

function hasValue(key) {
  return readStrict(key, null) !== null;
}

function write(key, value) {
  var fullKey = storageKey(key);
  if (hasWxStorage()) {
    try {
      wx.setStorageSync(fullKey, value);
      return value;
    } catch (error) {
      // 测试环境或存储空间异常时继续使用本进程回退。
    }
  }
  memoryStore[fullKey] = value;
  return value;
}

// 严格写：wx 写入异常直接抛出，不回退内存，避免把失败伪装成成功。
function writeStrict(key, value) {
  var fullKey = storageKey(key);
  recoverPending(fullKey);
  writeStored(fullKey, value);
  return value;
}

function remove(key) {
  var fullKey = storageKey(key);
  if (activeWrites[fullKey] || recovering[fullKey]) { throw new Error('本机存储正在保存，请稍后重试'); }
  recoverPending(fullKey);
  removeStored(fullKey);
  if (readStored(fullKey, null) !== null) {
    throw new Error('本机存储清理失败，请重试');
  }
}

function sameValue(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function previousMatches(fullKey, previous) {
  var current = readStored(fullKey, null);
  return previous.existed ? sameValue(current, previous.value) : current === null;
}
function restorePrevious(fullKey, previous) {
  // 平台可能先写入再抛错；也可能抛错前未改值，先核对可避免无谓覆盖。
  try { if (previousMatches(fullKey, previous)) { return; } } catch (readError) {}
  var restoreError;
  try {
    if (previous.existed) { writeStored(fullKey, JSON.parse(JSON.stringify(previous.value))); }
    else { removeStored(fullKey); }
  } catch (error) { restoreError = error; }
  try { if (previousMatches(fullKey, previous)) { return; } } catch (verifyError) {
    restoreError = restoreError || verifyError;
  }
  throw restoreError || new Error('本机存储回滚未能确认，请重试');
}
function recoverPending(fullKey) {
  var previous = pendingRestores[fullKey];
  if (!previous) { return; }
  if (recovering[fullKey] || previous.backend !== (wxRuntime() ? wx : null)) {
    var pendingError = new Error('本机存储正在等待恢复，请重试');
    pendingError.recoveryPending = true;
    throw pendingError;
  }
  recovering[fullKey] = true;
  try {
    restorePrevious(fullKey, previous);
    delete pendingRestores[fullKey];
  } catch (error) {
    error.recoveryPending = true;
    throw error;
  } finally { delete recovering[fullKey]; }
}

// 写入后立即回读；读不回或内容不一致时回滚到写前状态再抛错。
// 原本无值则回滚为无值，原本有值则回滚旧值，避免主库停留在半写入状态。
function writeChecked(key, value, expected) {
  var fullKey = storageKey(key);
  if (activeWrites[fullKey] || recovering[fullKey]) { throw new Error('本机存储正在保存，请稍后重试'); }
  var snapshot = JSON.parse(JSON.stringify(value));
  activeWrites[fullKey] = true;
  try {
    var current = readStrict(key, null);
    if (arguments.length > 2 && !sameValue(current, expected)) {
      throw new Error('本机资料已变化，请重新读取后重试');
    }
    var previous = { existed: current !== null, value: JSON.parse(JSON.stringify(current)),
      backend: wxRuntime() ? wx : null };
    try {
      writeStrict(key, snapshot);
      var readBack = readStrict(key, null);
      if (readBack === null || !sameValue(readBack, snapshot)) {
        throw new Error('本机存储写入失败');
      }
      return readBack;
    } catch (error) {
      var problem = error instanceof Error ? error : new Error('本机存储写入失败');
      try { restorePrevious(fullKey, previous); } catch (restoreError) {
        // 保留当前进程中的恢复目标；故障解除前不把未提交值读成成功。
        pendingRestores[fullKey] = previous;
        problem.rollbackFailed = true;
        problem.rollbackError = restoreError;
      }
      throw problem;
    }
  } finally { delete activeWrites[fullKey]; }
}

function update(key, updater, fallback) {
  if (typeof updater !== 'function') {
    throw new Error('本机存储 update 需要函数');
  }
  var fullKey = storageKey(key);
  if (activeWrites[fullKey] || recovering[fullKey]) {
    throw new Error('本机存储正在保存，请稍后重试');
  }
  var previous = readStrict(key, null);
  var value = previous === null ? fallback : previous;
  var next = updater(value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  return writeChecked(key, next, previous);
}

module.exports = {
  read: read,
  readStrict: readStrict,
  write: write,
  writeStrict: writeStrict,
  writeChecked: writeChecked,
  remove: remove,
  update: update,
};
