var assert = require('assert');
var state = require('../utils/state');
var model = require('../utils/journal');
var journalKey = 'flame.wx.journal.v3';
var backupKey = 'flame.wx.journal.v3.backup';
function withWx(values, behavior, action) {
  var old = global.wx;
  var data = values;
  global.wx = {
    getStorageSync: function (key) {
      if (behavior && behavior.get) { return behavior.get(key, data); }
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : '';
    },
    setStorageSync: function (key, value) {
      if (behavior && behavior.set) { behavior.set(key, value, data); }
      data[key] = JSON.parse(JSON.stringify(value));
    },
    removeStorageSync: function (key) { delete data[key]; }
  };
  try { return action(data); }
  finally { if (old === undefined) { delete global.wx; } else { global.wx = old; } }
}
module.exports = [
  {
    name: 'writeChecked 写异常时保留原库并返回 write-failed',
    run: function () {
      var old = model.newJournal();
      old.local.waterGoalMl = 1200;
      var values = {};
      values[journalKey] = old;
      var before = JSON.stringify(values[journalKey]);
      withWx(values, { set: function (key, value, store) {
        if (key === journalKey && value.local.waterGoalMl === 2400) {
          store[key] = JSON.parse(JSON.stringify(value));
          throw new Error('注入 setStorageSync 异常');
        }
      } }, function (store) {
        var result = state.updateJournal(function (draft) { draft.local.waterGoalMl = 2400; });
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.error.code, 'write-failed');
        assert.strictEqual(result.journal.local.waterGoalMl, 1200);
        assert.strictEqual(JSON.stringify(store[journalKey]), before);
      });
    }
  },
  {
    name: 'getStorageSync 讀異常返回 read-failed 且不更改舊值',
    run: function () {
      var old = model.newJournal();
      old.local.waterGoalMl = 900;
      var values = {};
      values[journalKey] = old;
      var before = JSON.stringify(values[journalKey]);
      withWx(values, { get: function () { throw new Error('注入 getStorageSync 异常'); } }, function (store) {
        var result = state.readJournal();
        assert.strictEqual(result.error.code, 'read-failed');
        assert.strictEqual(JSON.stringify(store[journalKey]), before);
      });
    }
  },
  {
    name: '首次主库写入后抛错时回滚为无主库',
    run: function () {
      var values = {};
      withWx(values, { set: function (key, value, store) {
        if (key === journalKey) {
          store[key] = JSON.parse(JSON.stringify(value));
          throw new Error('注入首次 setStorageSync 异常');
        }
      } }, function (store) {
        var result = state.updateJournal(function (draft) { draft.local.waterGoalMl = 1500; });
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.error.code, 'write-failed');
        assert.strictEqual(Object.prototype.hasOwnProperty.call(store, journalKey), false);
      });
    }
  },
  {
    name: 'writeChecked 回读异常回滚旧库并返回 write-failed',
    run: function () {
      var old = model.newJournal();
      old.local.waterGoalMl = 800;
      var values = {};
      values[journalKey] = old;
      var gets = 0;
      var before = JSON.stringify(old);
      withWx(values, { get: function (key, store) {
        if (key === journalKey) {
          gets++;
          if (gets === 4) { throw new Error('注入回读异常'); }
        }
        return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : '';
      } }, function (store) {
        var result = state.updateJournal(function (draft) { draft.local.waterGoalMl = 2000; });
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.error.code, 'write-failed');
        assert.strictEqual(result.journal.local.waterGoalMl, 800);
        assert.strictEqual(JSON.stringify(store[journalKey]), before);
      });
    }
  },
  {
    name: '损坏存储报告 corrupt 并原样保留',
    run: function () {
      var broken = '{invalid json';
      var values = {};
      values[journalKey] = broken;
      withWx(values, null, function (store) {
        var result = state.readJournal();
        assert.strictEqual(result.error.code, 'corrupt');
        assert.strictEqual(store[journalKey], broken);
        assert.ok(model.validate(result.journal));
      });
    }
  },
  {
    name: '升级旧 Journal 版本与缺失 life 集合',
    run: function () {
      var old = { version: 1, entries: [], meals: [], favorites: [] };
      var values = {};
      values[journalKey] = old;
      withWx(values, null, function () {
        var result = state.readJournal();
        assert.strictEqual(result.error, null);
        assert.strictEqual(result.journal.version, 3);
        assert.strictEqual(result.journal.local.waterGoalMl, 0);
        assert.deepStrictEqual(result.journal.life.series, []);
      });
    }
  },
  {
    name: '成功提交前将旧库写入 journal.v3.backup',
    run: function () {
      var old = model.newJournal();
      old.local.waterGoalMl = 1000;
      var values = {};
      values[journalKey] = old;
      withWx(values, null, function (store) {
        var result = state.updateJournal(function (draft) { draft.local.waterGoalMl = 1800; });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(store[backupKey].local.waterGoalMl, 1000);
        assert.strictEqual(store[journalKey].local.waterGoalMl, 1800);
      });
    }
  }
];
