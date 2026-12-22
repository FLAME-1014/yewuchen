'use strict';

const assert = require('node:assert/strict');
const model = require('../utils/journal');
const MAIN = 'flame.wx.journal.v3';
const BACKUP = 'flame.wx.journal.v3.backup';
const PENDING = 'flame.wx.journal.commit-pending';
const MAIN_KEY = 'journal.v3';
let passed = 0;
let failed = 0;

function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
function journal(count) {
  const value = model.newJournal();
  for (let index = 0; index < count; index += 1) {
    value.entries.push({ id: 'water-' + index, kind: 'water', day: '2026-12-20',
      amount: 250, label: '', start: '', end: '' });
  }
  value.local.waterGoalMl = 1200;
  return value;
}
function append(draft) {
  draft.entries.push({ id: 'water-' + draft.entries.length, kind: 'water', day: '2026-12-20',
    amount: 250, label: '', start: '', end: '' });
}
function test(name, action) {
  try { action(); passed += 1; console.log('PASS ' + name); }
  catch (error) { failed += 1; console.error('FAIL ' + name + '\n' + error.stack); }
}

// 每个用例独立载入实现；只操作克隆的内存值，不访问平台或用户资料。
function sandbox(initial, action) {
  const previous = { wx: global.wx, App: global.App, Page: global.Page, getApp: global.getApp };
  const paths = ['../utils/storage', '../utils/state', '../utils/journal', '../app', '../pages/today/index'];
  const savedModules = paths.map(function (name) {
    const resolved = require.resolve(name);
    const saved = require.cache[resolved];
    delete require.cache[resolved];
    return { resolved: resolved, saved: saved };
  });
  const box = { values: new Map(), hooks: {}, calls: [], toasts: [] };
  Object.keys(initial).forEach(function (key) { box.values.set(key, clone(initial[key])); });
  global.wx = {
    getStorageSync: function (key) {
      box.calls.push({ method: 'get', key: key });
      if (box.hooks.read) {
        const value = box.hooks.read(key);
        if (value !== undefined) { return clone(value); }
      }
      return box.values.has(key) ? clone(box.values.get(key)) : '';
    },
    setStorageSync: function (key, value) {
      box.calls.push({ method: 'set', key: key, value: clone(value) });
      if (box.hooks.beforeWrite && box.hooks.beforeWrite(key, clone(value)) === false) { return; }
      box.values.set(key, clone(value));
      if (box.hooks.afterWrite) { box.hooks.afterWrite(key, clone(value)); }
    },
    removeStorageSync: function (key) {
      box.calls.push({ method: 'remove', key: key });
      if (box.hooks.beforeRemove && box.hooks.beforeRemove(key) === false) { return; }
      box.values.delete(key);
      if (box.hooks.afterRemove) { box.hooks.afterRemove(key); }
    },
    showToast: function (options) { box.toasts.push(clone(options)); }
  };
  box.storage = require('../utils/storage');
  box.state = require('../utils/state');
  global.getApp = function () { return box.appDefinition || null; };
  box.app = function () {
    let definition;
    global.App = function (value) { definition = value; };
    require('../app');
    box.appDefinition = definition;
    return definition;
  };
  box.coldStart = function () {
    ['../utils/storage', '../utils/state', '../utils/journal', '../app'].forEach(function (name) {
      delete require.cache[require.resolve(name)];
    });
    box.storage = require('../utils/storage');
    box.state = require('../utils/state');
    let definition;
    global.App = function (value) { definition = value; };
    require('../app');
    box.appDefinition = definition;
    return definition;
  };
  box.page = function () {
    let definition;
    global.Page = function (value) { definition = value; };
    require('../pages/today/index');
    const page = Object.assign({}, definition, { data: clone(definition.data) });
    page.setData = function (patch) { Object.assign(page.data, patch); };
    return page;
  };
  try { action(box); }
  finally {
    Object.keys(previous).forEach(function (key) {
      if (previous[key] === undefined) { delete global[key]; } else { global[key] = previous[key]; }
    });
    savedModules.forEach(function (item) {
      delete require.cache[item.resolved];
      if (item.saved) { require.cache[item.resolved] = item.saved; }
    });
  }
}
function once(box, hook, matches, action) {
  box.hooks[hook] = function (key, value) {
    if (!matches(key, value)) { return; }
    delete box.hooks[hook];
    return action(key, value);
  };
}
function fail() { throw new Error('injected storage fault'); }
function writes(box, key) {
  return box.calls.filter(function (call) { return call.method === 'set' && (!key || call.key === key); });
}
function assertFailed(result, count, code) {
  assert.equal(result.ok, false);
  assert.equal(result.error.code, code || 'write-failed');
  assert.equal(result.journal.entries.length, count);
}

test('冷启动读失败禁止写库，今日页重试读取最新记录并清除全局提示', function () {
  sandbox({ [MAIN]: journal(2) }, function (box) {
    const original = clone(box.values.get(MAIN));
    const app = box.app();
    box.hooks.read = fail;
    app.onLaunch.call(app);
    assert.equal(app.globalData.storageError.code, 'read-failed');
    assert.equal(box.toasts.length, 1);
    const page = box.page();
    page.refresh();
    assert.ok(page.data.error);
    let updaterCalled = false;
    assertFailed(box.state.updateJournal(function () { updaterCalled = true; }), 0, 'read-failed');
    assert.equal(box.state.writeJournal(journal(0)).ok, false);
    assert.equal(updaterCalled, false);
    assert.equal(writes(box).length, 0);
    assert.deepEqual(box.values.get(MAIN), original);
    box.values.set(MAIN, journal(3));
    box.hooks = {};
    page.refresh();
    assert.equal(page.data.error, '');
    assert.equal(page._journal.entries.length, 3);
    assert.equal(app.globalData.storageError, null);
    assert.equal(writes(box, MAIN).length, 0);
    assert.equal(box.values.get(MAIN).entries.length, 3);
  });
});

test('回到前台重新读取，不保留已经恢复的启动错误', function () {
  sandbox({ [MAIN]: journal(2) }, function (box) {
    const app = box.app();
    box.hooks.read = fail;
    app.onLaunch.call(app);
    box.hooks = {};
    app.onShow.call(app);
    assert.equal(app.globalData.storageError, null);
    assert.equal(writes(box).length, 0);
    assert.equal(box.values.get(MAIN).entries.length, 2);
  });
});

test('损坏主库与旧版本读取均不自动覆写原始内容', function () {
  ['{broken', JSON.stringify({ version: 1, entries: [], meals: [], favorites: [] })].forEach(function (raw) {
    sandbox({ [MAIN]: raw }, function (box) {
      const read = box.state.readJournal();
      if (raw === '{broken') {
        assert.equal(read.error.code, 'corrupt');
        assertFailed(box.state.updateJournal(append), 0, 'corrupt');
      } else { assert.equal(read.error, null); assert.equal(read.journal.entries.length, 0); }
      assert.equal(box.values.get(MAIN), raw);
      assert.equal(writes(box).length, 0);
    });
  });
});

test('受支持旧版读取后仍可原子升级到最新 Journal', function () {
  const legacy = { version: 1, entries: [], meals: [], favorites: [] };
  sandbox({ [MAIN]: JSON.stringify(legacy) }, function (box) {
    const result = box.state.updateJournal(append);
    assert.equal(result.ok, true);
    assert.equal(result.journal.version, 3);
    assert.equal(result.journal.entries.length, 1);
    assert.equal(box.values.get(MAIN).version, 3);
    assert.equal(box.values.get(BACKUP).version, 3);
    assert.equal(box.values.get(BACKUP).entries.length, 0);
  });
});

['主库写前异常', '主库写后异常', '主库回读异常', '主库回读不一致',
  '备份写前异常', '备份写后异常', '备份回读异常', '备份回读不一致'].forEach(function (scenario) {
  [false, true].forEach(function (serialized) {
    test(scenario + (serialized ? '（字符串旧库）' : '（对象旧库）') + '保留旧值，恢复后只新增一次', function () {
      const old = journal(2);
      const raw = serialized ? JSON.stringify(old) : old;
      const oldBackup = journal(1);
      sandbox({ [MAIN]: raw, [BACKUP]: oldBackup }, function (box) {
        const target = scenario.indexOf('备份') === 0 ? BACKUP : MAIN;
        if (scenario.indexOf('写前') >= 0) {
          once(box, 'beforeWrite', function (key) { return key === target; }, fail);
        } else if (scenario.indexOf('写后') >= 0) {
          once(box, 'afterWrite', function (key) { return key === target; }, fail);
        } else {
          once(box, 'afterWrite', function (key) { return key === target; }, function () {
            once(box, 'read', function (key) { return key === target; },
              scenario.indexOf('异常') >= 0 ? fail : function () { return journal(0); });
          });
        }
        assertFailed(box.state.updateJournal(append), 2);
        assert.deepEqual(box.values.get(MAIN), raw);
        assert.deepEqual(box.values.get(BACKUP), target === BACKUP ? oldBackup : old);
        if (target === BACKUP) { assert.equal(writes(box, MAIN).length, 0); }
        box.hooks = {};
        const retry = box.state.updateJournal(append);
        assert.equal(retry.ok, true);
        assert.equal(retry.journal.entries.length, 3);
        assert.equal(box.values.get(MAIN).entries.length, 3);
        assert.deepEqual(box.values.get(BACKUP), old);
      });
    });
  });
});

['写前异常', '写后异常', '回读异常', '回读不一致'].forEach(function (scenario) {
  [MAIN, BACKUP].forEach(function (target) {
    test('首次写' + (target === MAIN ? '主库' : '备份') + scenario + '恢复为无原键', function () {
      sandbox({}, function (box) {
        if (scenario === '写前异常') {
          once(box, 'beforeWrite', function (key) { return key === target; }, fail);
        } else {
          once(box, 'afterWrite', function (key) { return key === target; }, function () {
            if (scenario === '写后异常') { fail(); }
            once(box, 'read', function (key) { return key === target; },
              scenario === '回读异常' ? fail : function () { return journal(7); });
          });
        }
        assertFailed(box.state.updateJournal(append), 0);
        assert.equal(box.values.has(target), false);
        assert.equal(box.values.has(MAIN), false);
        if (target === MAIN) { assert.deepEqual(box.values.get(BACKUP), model.newJournal()); }
        else { assert.equal(writes(box, MAIN).length, 0); }
        box.hooks = {};
        const retry = box.state.updateJournal(append);
        assert.equal(retry.ok, true);
        assert.equal(retry.journal.entries.length, 1);
        assert.equal(box.values.get(MAIN).entries.length, 1);
      });
    });
  });
});

['抛错', '未执行'].forEach(function (scenario) {
  test('恢复旧值' + scenario + '明确报错，恢复前禁止把未提交记录读成成功', function () {
    sandbox({ [MAIN]: journal(2) }, function (box) {
      const app = box.app();
      app.onLaunch.call(app);
      once(box, 'afterWrite', function (key) { return key === MAIN; }, function () {
        box.hooks.beforeWrite = function (key, value) {
          if (key === MAIN && value.entries.length === 2) {
            if (scenario === '抛错') { fail(); }
            return false;
          }
        };
        fail();
      });
      const result = box.state.updateJournal(append);
      assertFailed(result, 2);
      assert.doesNotMatch(result.error.message, /原资料已保留/);
      assert.equal(app.globalData.storageError.code, 'write-failed');
      assert.equal(box.values.get(MAIN).entries.length, 3);
      assert.equal(box.state.readJournal().error.code, 'write-failed');
      assertFailed(box.state.updateJournal(append), 0, 'write-failed');
      box.hooks = {};
      assert.equal(box.state.readJournal().journal.entries.length, 2);
      assert.equal(app.globalData.storageError, null);
      assert.equal(box.state.updateJournal(append).ok, true);
      assert.equal(box.values.get(MAIN).entries.length, 3);
    });
  });

  test('首次写回滚删除' + scenario + '不伪装成保存或读取成功', function () {
    sandbox({}, function (box) {
      box.hooks.beforeRemove = function (key) {
        if (key === MAIN) { if (scenario === '抛错') { fail(); } return false; }
      };
      once(box, 'afterWrite', function (key) { return key === MAIN; }, fail);
      const result = box.state.updateJournal(append);
      assertFailed(result, 0);
      assert.doesNotMatch(result.error.message, /原资料已保留/);
      assert.equal(box.values.get(MAIN).entries.length, 1);
      assert.equal(box.state.readJournal().error.code, 'write-failed');
      box.hooks = {};
      const recovered = box.state.readJournal();
      assert.equal(recovered.error, null);
      assert.equal(recovered.journal.entries.length, 0);
      assert.equal(box.values.has(MAIN), false);
      assert.equal(box.state.updateJournal(append).ok, true);
      assert.equal(box.values.get(MAIN).entries.length, 1);
    });
  });
});

test('备份写后失败且备份回滚也失败时，未恢复前主库不提交且重试明确失败', function () {
  sandbox({ [MAIN]: journal(2), [BACKUP]: journal(1) }, function (box) {
    once(box, 'afterWrite', function (key) { return key === BACKUP; }, function () {
      box.hooks.beforeWrite = function (key, value) {
        if (key === BACKUP && value.entries.length === 1) { fail(); }
      };
      fail();
    });
    assertFailed(box.state.updateJournal(append), 2);
    const blocked = box.state.updateJournal(append);
    assertFailed(blocked, 2);
    assert.doesNotMatch(blocked.error.message, /原资料已保留/);
    assert.equal(box.values.get(MAIN).entries.length, 2);
    assert.equal(writes(box, MAIN).length, 0);
    box.hooks = {};
    const recovered = box.state.updateJournal(append);
    assert.equal(recovered.ok, true);
    assert.equal(recovered.journal.entries.length, 3);
    assert.equal(box.values.get(BACKUP).entries.length, 2);
    assert.equal(box.values.get(MAIN).entries.length, 3);
  });
});

['写前异常', '写后异常'].forEach(function (scenario) {
  test('提交标记' + scenario + '时不改主库', function () {
    const old = journal(2);
    sandbox({ [MAIN]: old }, function (box) {
      if (scenario === '写前异常') {
        once(box, 'beforeWrite', function (key) { return key === PENDING; }, fail);
      } else {
        once(box, 'afterWrite', function (key) { return key === PENDING; }, fail);
      }
      const result = box.state.updateJournal(append);
      assertFailed(result, 2);
      assert.deepEqual(box.values.get(MAIN), old);
      assert.deepEqual(box.values.get(BACKUP), old);
      assert.equal(box.values.has(PENDING), false);
      assert.equal(writes(box, MAIN).length, 0);
    });
  });
});

test('主键写后抛错且回滚写失败，冷启动用持久标记和备份恢复旧 Journal', function () {
  const old = journal(2);
  sandbox({ [MAIN]: old, [BACKUP]: journal(1) }, function (box) {
    box.hooks.afterWrite = function (key, value) {
      if (key === MAIN && value.entries.length === 3) {
        delete box.hooks.afterWrite;
        fail();
      }
    };
    box.hooks.beforeWrite = function (key, value) {
      if (key === MAIN && value.entries.length === 2) { fail(); }
    };
    const result = box.state.updateJournal(append);
    assertFailed(result, 2);
    assert.equal(box.values.get(MAIN).entries.length, 3);
    assert.deepEqual(box.values.get(BACKUP), old);
    assert.deepEqual(box.values.get(PENDING), { version: 1, hadJournal: true });
    box.hooks = {};
    const app = box.coldStart();
    app.onLaunch.call(app);
    const recovered = box.state.readJournal();
    assert.equal(recovered.error, null);
    assert.equal(recovered.journal.entries.length, 2);
    assert.deepEqual(box.values.get(MAIN), old);
    assert.deepEqual(box.values.get(BACKUP), old);
    assert.equal(box.values.has(PENDING), false);
  });
});

['删除前异常', '删除后异常'].forEach(function (scenario) {
  test('提交标记' + scenario + '不报告成功，主库回滚后冷启动保留旧值', function () {
    const old = journal(2);
    sandbox({ [MAIN]: old, [BACKUP]: journal(1) }, function (box) {
      once(box, scenario === '删除前异常' ? 'beforeRemove' : 'afterRemove',
        function (key) { return key === PENDING; }, fail);
      const result = box.state.updateJournal(append);
      assertFailed(result, 2);
      assert.deepEqual(box.values.get(MAIN), old);
      assert.equal(box.values.get(BACKUP).entries.length, 2);
      box.hooks = {};
      const app = box.coldStart();
      app.onLaunch.call(app);
      assert.equal(app.globalData.storageError, null);
      assert.equal(box.state.readJournal().journal.entries.length, 2);
      assert.deepEqual(box.values.get(MAIN), old);
      assert.equal(box.values.has(PENDING), false);
    });
  });
});

test('冷启动发现 durable pending 但恢复写失败时返回 write-failed 并保留标记和备份', function () {
  const old = journal(2);
  sandbox({ [MAIN]: journal(3), [BACKUP]: old, [PENDING]: { version: 1, hadJournal: true } }, function (box) {
    box.hooks.beforeWrite = function (key, value) {
      if (key === MAIN && value.entries.length === 2) { fail(); }
    };
    const app = box.coldStart();
    app.onLaunch.call(app);
    assert.equal(app.globalData.storageError.code, 'write-failed');
    assert.equal(box.state.readJournal().error.code, 'write-failed');
    assert.equal(box.values.get(MAIN).entries.length, 3);
    assert.deepEqual(box.values.get(BACKUP), old);
    assert.deepEqual(box.values.get(PENDING), { version: 1, hadJournal: true });
    box.hooks = {};
    app.onShow.call(app);
    assert.equal(app.globalData.storageError, null);
    assert.equal(box.state.readJournal().journal.entries.length, 2);
    assert.equal(box.values.has(PENDING), false);
  });
});

test('首次写主键抛错且回滚删除失败，冷启动依标记移除未提交主值', function () {
  sandbox({}, function (box) {
    box.hooks.afterWrite = function (key, value) {
      if (key === MAIN && value.entries.length === 1) {
        delete box.hooks.afterWrite;
        fail();
      }
    };
    box.hooks.beforeRemove = function (key) {
      if (key === MAIN) {
        delete box.hooks.beforeRemove;
        fail();
      }
    };
    const result = box.state.updateJournal(append);
    assertFailed(result, 0);
    assert.equal(box.values.get(MAIN).entries.length, 1);
    assert.equal(box.values.get(PENDING).hadJournal, false);
    assert.deepEqual(box.values.get(BACKUP), model.newJournal());
    box.hooks = {};
    const app = box.coldStart();
    app.onLaunch.call(app);
    assert.equal(app.globalData.storageError, null);
    assert.equal(box.values.has(MAIN), false);
    assert.equal(box.values.has(PENDING), false);
    assert.equal(box.state.readJournal().journal.entries.length, 0);
  });
});

test('删除失败、无效删除和删除后的读异常均向调用方抛错', function () {
  sandbox({ [MAIN]: journal(2) }, function (box) {
    box.hooks.beforeRemove = fail;
    assert.throws(function () { box.storage.remove(MAIN_KEY); });
    assert.equal(box.values.get(MAIN).entries.length, 2);
    box.hooks.beforeRemove = function () { return false; };
    assert.throws(function () { box.storage.remove(MAIN_KEY); });
    assert.equal(box.values.get(MAIN).entries.length, 2);
    box.hooks = { afterRemove: function () { box.hooks.read = fail; } };
    assert.throws(function () { box.storage.remove(MAIN_KEY); });
    assert.equal(box.values.has(MAIN), false);
    box.hooks = {};
    box.storage.remove(MAIN_KEY);
    assert.equal(box.storage.readStrict(MAIN_KEY, null), null);
  });
});

test('平台接口缺失时严格路径不回退内存，不误报持久化成功', function () {
  ['getStorageSync', 'setStorageSync'].forEach(function (method) {
    sandbox({ [MAIN]: journal(2) }, function (box) {
      delete global.wx[method];
      assertFailed(box.state.updateJournal(append), method === 'getStorageSync' ? 0 : 2,
        method === 'getStorageSync' ? 'read-failed' : 'write-failed');
      assert.equal(box.values.get(MAIN).entries.length, 2);
      assert.equal(writes(box, MAIN).length, 0);
    });
  });
  sandbox({ [MAIN]: journal(2) }, function (box) {
    delete global.wx.removeStorageSync;
    assert.equal(box.state.readJournal().journal.entries.length, 2);
    assert.throws(function () { box.storage.remove(MAIN_KEY); });
    assert.equal(box.values.get(MAIN).entries.length, 2);
  });
});

['update', 'write'].forEach(function (operation) {
  test('拒绝 updater 内重入' + operation + '，已报告成功的更新不会被旧快照覆盖', function () {
    sandbox({ [MAIN]: journal(2) }, function (box) {
      let nested;
      const result = box.state.updateJournal(function (draft) {
        nested = operation === 'update' ? box.state.updateJournal(append) : box.state.writeJournal(journal(9));
        append(draft);
      });
      assertFailed(nested, 2);
      assert.equal(result.ok, true);
      assert.equal(box.values.get(MAIN).entries.length, 3);
      assert.equal(writes(box, MAIN).length, 1);
      assert.equal(box.state.updateJournal(append).ok, true);
      assert.equal(box.values.get(MAIN).entries.length, 4);
    });
  });
});

test('拒绝存储回调中的重入更新，失败后释放事务锁', function () {
  sandbox({ [MAIN]: journal(2) }, function (box) {
    let nested;
    once(box, 'afterWrite', function (key) { return key === BACKUP; }, function () {
      nested = box.state.updateJournal(append);
    });
    assert.equal(box.state.updateJournal(append).ok, true);
    assertFailed(nested, 2);
    assert.equal(box.values.get(MAIN).entries.length, 3);
    assertFailed(box.state.updateJournal(function () { fail(); }), 3);
    assert.equal(box.state.updateJournal(append).ok, true);
    assert.equal(box.values.get(MAIN).entries.length, 4);
  });
});

test('updater 期间主库变化时拒绝提交旧快照，重试基于最新记录', function () {
  sandbox({ [MAIN]: journal(2) }, function (box) {
    const result = box.state.updateJournal(function (draft) {
      box.values.set(MAIN, journal(5));
      append(draft);
    });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'write-failed');
    assert.equal(box.values.get(MAIN).entries.length, 5);
    assert.equal(writes(box).length, 0);
    assert.equal(box.state.updateJournal(append).ok, true);
    assert.equal(box.values.get(MAIN).entries.length, 6);
  });
});

test('writeChecked 与 update 重入不会覆盖已经完成的同键写入', function () {
  sandbox({ [MAIN]: journal(2) }, function (box) {
    let nested;
    once(box, 'afterWrite', function (key) { return key === MAIN; }, function () {
      try { box.storage.writeChecked(MAIN_KEY, journal(9)); } catch (error) { nested = error; }
    });
    assert.equal(box.storage.writeChecked(MAIN_KEY, journal(3)).entries.length, 3);
    assert.ok(nested instanceof Error);
    assert.equal(box.values.get(MAIN).entries.length, 3);
    assert.throws(function () {
      box.storage.update(MAIN_KEY, function (draft) {
        box.storage.writeChecked(MAIN_KEY, journal(5));
        append(draft);
        return draft;
      }, journal(0));
    });
    assert.equal(box.values.get(MAIN).entries.length, 5);
  });
});

test('writeChecked 进行中拒绝同键 update，避免 updater 读取未核验的新值', function () {
  sandbox({ [MAIN]: journal(2) }, function (box) {
    let nested;
    let updaterCalled = false;
    once(box, 'afterWrite', function (key) { return key === MAIN; }, function () {
      try {
        box.storage.update(MAIN_KEY, function (draft) {
          updaterCalled = true;
          append(draft);
          return draft;
        });
      } catch (error) { nested = error; }
    });
    assert.equal(box.storage.writeChecked(MAIN_KEY, journal(3)).entries.length, 3);
    assert.ok(nested instanceof Error);
    assert.equal(updaterCalled, false);
    assert.equal(box.values.get(MAIN).entries.length, 3);
  });
});

test('存储 update 使用严格读取和核验写入，读失败不调用 updater', function () {
  sandbox({ [MAIN]: journal(2) }, function (box) {
    let called = false;
    box.hooks.read = fail;
    assert.throws(function () {
      box.storage.update(MAIN_KEY, function (draft) { called = true; return draft; }, journal(0));
    });
    assert.equal(called, false);
    assert.equal(writes(box).length, 0);
    box.hooks = {};
    once(box, 'afterWrite', function (key) { return key === MAIN; }, fail);
    assert.throws(function () {
      box.storage.update(MAIN_KEY, function (draft) { append(draft); return draft; });
    });
    assert.equal(box.values.get(MAIN).entries.length, 2);
  });
});

test('拒绝异步 updater，失败不写入也不污染下一次更新', function () {
  sandbox({ [MAIN]: journal(2) }, function (box) {
    assertFailed(box.state.updateJournal(function () { return { then: function () {} }; }), 2);
    assert.equal(writes(box).length, 0);
    assert.equal(box.state.updateJournal(append).ok, true);
    assert.equal(box.values.get(MAIN).entries.length, 3);
  });
});

console.log('RESULT ' + passed + ' passed, ' + failed + ' failed');
if (failed) { process.exitCode = 1; }
