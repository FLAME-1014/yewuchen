var assert = require('assert');
var fs = require('fs');
var path = require('path');
var transfer = require('../utils/transfer');
var state = require('../utils/state');
var model = require('../utils/journal');

var journalKey = 'flame.wx.journal.v3';
var backupKey = 'flame.wx.journal.v3.backup';
var schemaPath = path.join(__dirname, '../../shared/transfer/life-v1.schema.json');
var examplePath = path.join(__dirname, '../../shared/transfer/life-v1.example.json');

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function withWxStorage(values, action, behavior) {
  var previous = global.wx;
  global.wx = {
    getStorageSync: function (key) {
      if (behavior && behavior.get) { return behavior.get(key, values); }
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : '';
    },
    setStorageSync: function (key, value) {
      if (behavior && behavior.set) { behavior.set(key, value, values); }
      values[key] = clone(value);
    },
    removeStorageSync: function (key) {
      if (behavior && behavior.remove) { behavior.remove(key, values); }
      delete values[key];
    }
  };
  try { return action(values); }
  finally { if (previous === undefined) { delete global.wx; } else { global.wx = previous; } }
}
function withWxFiles(manager, action) {
  var previous = global.wx;
  global.wx = { env: { USER_DATA_PATH: '/synthetic/user' }, getFileSystemManager: function () { return manager; } };
  return Promise.resolve().then(action).finally(function () {
    if (previous === undefined) { delete global.wx; } else { global.wx = previous; }
  });
}
function createPage(definition) {
  var page = { data: clone(definition.data) };
  page.setData = function (patch) { Object.keys(patch).forEach(function (key) { page.data[key] = patch[key]; }); };
  Object.keys(definition).forEach(function (key) { if (key !== 'data') { page[key] = definition[key]; } });
  return page;
}
function loadPage(relativePath) {
  var previous = global.Page;
  var definition;
  var resolved = require.resolve(relativePath);
  global.Page = function (value) { definition = value; };
  delete require.cache[resolved];
  try { require(resolved); }
  finally {
    delete require.cache[resolved];
    if (previous === undefined) { delete global.Page; } else { global.Page = previous; }
  }
  return definition;
}

var cases = [
  {
    name: 'shared life-v1 example fixture validates and migrates without deleting unselected local data',
    run: function () {
      var schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
      var fixture = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
      assert.strictEqual(schema.properties.kind.const, transfer.LIFE_KIND);
      assert.strictEqual(schema.properties.version.const, 1);
      assert.deepStrictEqual(Object.keys(schema.properties.data.properties).sort(),
        ['goals', 'health', 'plans', 'series', 'occurrences', 'states'].sort());
      var parsed = transfer.validateLifeTransfer(fixture);
      assert.strictEqual(parsed.data.occurrences[0].seriesId, 'walk-1');
      var current = model.newJournal();
      current.local.waterGoalMl = 1750;
      current.plans = [{ id: 'keep-plan', day: '2026-12-21', title: '保留的合成计划', done: false }];
      var preview = transfer.previewLifeTransfer(current, parsed, { health: true });
      assert.strictEqual(preview.journal.local.waterGoalMl, 1750);
      assert.deepStrictEqual(preview.journal.plans, current.plans);
      assert.strictEqual(preview.journal.entries.length, fixture.data.health.length);
    }
  },
  {
    name: 'unknown life-v1 fields and versions are rejected before preview',
    run: function () {
      var document = { kind: transfer.LIFE_KIND, version: 1, data: { goals: { waterMl: 2000, sleepMinutes: 480, workoutMinutes: 30 } } };
      var badVersion = clone(document); badVersion.version = 2;
      var badRoot = clone(document); badRoot.extra = true;
      var badData = clone(document); badData.data.extra = [];
      var badGoal = clone(document); badGoal.data.goals.extra = 1;
      [badVersion, badRoot, badData, badGoal].forEach(function (value) {
        assert.throws(function () { transfer.validateLifeTransfer(value); });
      });
      var backup = model.newJournal(); backup.version = 4;
      assert.strictEqual(transfer.validateBackup(backup).sourceVersion, 4);
      var unknown = clone(backup); unknown.version = 5;
      assert.throws(function () { transfer.validateBackup(unknown); }, { code: 'unsupported-version', message: /版本/ });
      var malformed = clone(backup); malformed.local = {}; malformed.life = {};
      assert.throws(function () { transfer.validateBackup(malformed); }, { code: 'schema-invalid', message: /Journal schema/ });
      malformed.version = 5;
      assert.throws(function () { transfer.validateBackup(malformed); }, { code: 'unsupported-version', message: /版本/ });
      assert.throws(function () { transfer.validateBackup({ version: 3, entries: [], meals: [], favorites: [], plans: [], local: {}, life: {}, extra: true }); }, /字段/);
    }
  },
  {
    name: 'conflicting repeated source, plan, and state identities are rejected',
    run: function () {
      var healthA = { id: 'h1', kind: 'water', day: '2026-12-21', amount: 250, label: '', start: '', end: '', source: 'fixture', sourceId: 'a' };
      var healthB = Object.assign({}, healthA, { id: 'h2', amount: 500 });
      var plans = [
        { id: 'p1', day: '2026-12-21', title: '计划甲', done: false },
        { id: 'p1', day: '2026-12-21', title: '计划乙', done: false }
      ];
      var states = [
        { day: '2026-12-21', mood: 3, energy: null, note: '' },
        { day: '2026-12-21', mood: 4, energy: null, note: '' }
      ];
      [
        { health: [healthA, healthB] },
        { plans: plans },
        { states: states }
      ].forEach(function (data) {
        assert.throws(function () { transfer.validateLifeTransfer({ kind: transfer.LIFE_KIND, version: 1, data: data }); }, /不同.*内容/);
      });
      var sameHealth = clone(healthA);
      var sameDocument = { kind: transfer.LIFE_KIND, version: 1, data: { health: [healthA, sameHealth] } };
      assert.strictEqual(transfer.previewLifeTransfer(model.newJournal(), sameDocument, { health: true }).journal.entries.length, 1);
      var sameSeries = { id: 's', title: '步行', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1] };
      var sameOccurrence = { seriesId: 's', day: '2026-12-21', status: 'done' };
      var sameSeriesDocument = { kind: transfer.LIFE_KIND, version: 1, data: {
        series: [sameSeries, clone(sameSeries)], occurrences: [sameOccurrence, clone(sameOccurrence)]
      } };
      var sameSeriesPreview = transfer.previewLifeTransfer(model.newJournal(), sameSeriesDocument, { series: true });
      assert.strictEqual(sameSeriesPreview.journal.life.series.length, 1);
      assert.strictEqual(sameSeriesPreview.journal.life.occurrences.length, 1);
      assert.strictEqual(sameSeriesPreview.duplicates, 2);
      assert.strictEqual(sameSeriesPreview.details.filter(function (row) { return row.status === '重复'; }).length, 2);
      var duplicateSeries = { kind: transfer.LIFE_KIND, version: 1, data: {
        series: [
          { id: 's', title: '步行', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1] },
          { id: 's', title: '阅读', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1] }
        ], occurrences: []
      } };
      assert.throws(function () { transfer.validateLifeTransfer(duplicateSeries); }, /重复/);
      var duplicateOccurrence = { kind: transfer.LIFE_KIND, version: 1, data: {
        series: [{ id: 's', title: '步行', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1] }],
        occurrences: [
          { seriesId: 's', day: '2026-12-21', status: 'done' },
          { seriesId: 's', day: '2026-12-21', status: 'skipped' }
        ]
      } };
      assert.throws(function () { transfer.validateLifeTransfer(duplicateOccurrence); }, /重复/);
    }
  },
  {
    name: 'stable source ID with changed content is shown as a conflict and keeps the local record',
    run: function () {
      var current = model.newJournal();
      current.entries = [{ id: 'local-health', kind: 'sport', day: '2026-12-21', amount: 20, label: '散步', start: '', end: '', source: 'fixture', sourceId: 'walk-1' }];
      var incoming = { kind: transfer.LIFE_KIND, version: 1, data: { health: [{
        id: 'incoming-health', kind: 'workout', day: '2026-12-21', amount: 30, label: '散步', start: '', end: '', source: 'fixture', sourceId: 'walk-1'
      }] } };
      var preview = transfer.previewLifeTransfer(current, incoming, { health: true });
      assert.strictEqual(preview.conflicts, 1);
      assert.strictEqual(preview.duplicates, 0);
      assert.strictEqual(preview.journal.entries.length, 1);
      assert.strictEqual(preview.journal.entries[0].amount, 20);
    }
  },
  {
    name: 'UTF-8 Unicode export round-trips and multi-byte oversize import is rejected',
    run: async function () {
      var files = Object.create(null);
      var manager = {
        writeFile: function (options) { files[options.filePath] = options.data; options.success({}); },
        readFile: function (options) { options.success({ data: files[options.filePath] }); }
      };
      var note = '晚饭后散步 🙂';
      var document = { kind: transfer.LIFE_KIND, version: 1, data: { states: [{ day: '2026-12-21', mood: null, energy: 4, note: note }] } };
      await withWxFiles(manager, async function () {
        var filePath = await transfer.writeExportToSandbox('life', document);
        var content = await transfer.readJsonFile({ path: filePath, name: 'life.json' });
        assert.strictEqual(transfer.validateLifeTransfer(content).data.states[0].note, note);
        assert.strictEqual(JSON.parse(files[filePath]).data.states[0].note, note);
      });
      var oversized = '{"note":"' + '中'.repeat(Math.floor(transfer.MAX_IMPORT_BYTES / 3) + 1) + '"}';
      assert.ok(oversized.length < transfer.MAX_IMPORT_BYTES);
      await withWxFiles({ readFile: function (options) { options.success({ data: oversized }); } }, async function () {
        await assert.rejects(transfer.readJsonFile({ path: '/synthetic/large.json', name: 'large.json' }), /16 MB/);
        await assert.rejects(transfer.readJsonFile({ path: '/synthetic/large.json', name: 'large.json', size: transfer.MAX_IMPORT_BYTES + 1 }), /16 MB/);
      });
    }
  },
  {
    name: 'legacy v1 restore preserves categories absent from the old backup',
    run: function () {
      var current = model.newJournal();
      current.local.waterGoalMl = 1750;
      current.plans = [{ id: 'current-plan', day: '2026-12-21', title: '当前合成计划', done: false }];
      current.life.states = [{ id: '2026-12-21', day: '2026-12-21', mood: 3, energy: null, note: '当前合成状态' }];
      var legacy = { version: 1, entries: [], meals: [], favorites: [] };
      var preview = transfer.previewBackupRestore(current, legacy);
      assert.strictEqual(preview.sourceVersion, 1);
      assert.deepStrictEqual(preview.journal.plans, current.plans);
      assert.deepStrictEqual(preview.journal.local, current.local);
      assert.deepStrictEqual(preview.journal.life, current.life);
    }
  },
  {
    name: 'partial primary write failure leaves the old journal and the pre-write backup intact',
    run: function () {
      var values = {};
      var current = model.newJournal();
      current.local.waterGoalMl = 1250;
      var incoming = model.newJournal();
      incoming.local.waterGoalMl = 2500;
      var failOnce = true;
      withWxStorage(values, function (store) {
        assert.strictEqual(state.writeJournal(current).ok, true);
        var before = clone(store[journalKey]);
        var preview = transfer.previewBackupRestore(state.readJournal().journal, incoming);
        var result = transfer.applyBackupPreview(preview);
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.error.code, 'write-failed');
        assert.deepStrictEqual(store[journalKey], before);
        assert.deepStrictEqual(store[backupKey], before);
        assert.deepStrictEqual(state.readJournal().journal, before);
      }, { set: function (key, value, store) {
        if (key === journalKey && value.local && value.local.waterGoalMl === 2500 && failOnce) {
          failOnce = false;
          store[key] = clone(value);
          throw new Error('synthetic partial write');
        }
      } });
    }
  },
  {
    name: 'cancelled import and clear confirmations perform no storage writes',
    run: function () {
      var values = {};
      var toolsPage = loadPage('../pages/data-tools/index');
      var settingsPage = loadPage('../pages/settings/index');
      var current = model.newJournal();
      current.local.waterGoalMl = 1500;
      withWxStorage(values, function (store) {
        assert.strictEqual(state.writeJournal(current).ok, true);
        var beforePrimary = clone(store[journalKey]);
        var beforeBackup = clone(store[backupKey]);
        var removals = 0;
        global.wx.showModal = function (options) { options.success({ confirm: false, cancel: true }); };
        global.wx.removeStorageSync = function (key) { removals++; delete store[key]; };
        var tools = createPage(toolsPage);
        tools.data.previewKind = 'backup';
        tools.data.confirmChecked = true;
        tools.data.previewCanApply = true;
        tools.data.fileBusy = false;
        tools._pendingBackup = {};
        tools.confirmImport();
        assert.strictEqual(tools.data.fileBusy, false);
        assert.strictEqual(tools.data.confirmChecked, false);
        assert.strictEqual(store[journalKey].local.waterGoalMl, 1500);
        var settings = createPage(settingsPage);
        settings.data.clearStep = 1;
        settings.data.clearText = '清空';
        settings.confirmClear();
        assert.strictEqual(settings.data.clearStep, 0);
        assert.strictEqual(settings.data.clearText, '');
        assert.deepStrictEqual(store[journalKey], beforePrimary);
        assert.deepStrictEqual(store[backupKey], beforeBackup);
        assert.strictEqual(removals, 0);
      });
    }
  }
];

module.exports = cases;

if (require.main === module) {
  (async function () {
    var passed = 0;
    var failed = 0;
    for (var i = 0; i < cases.length; i++) {
      try {
        await cases[i].run();
        passed++;
        console.log('PASS ' + cases[i].name);
      } catch (error) {
        failed++;
        console.error('FAIL ' + cases[i].name + ': ' + (error && error.stack ? error.stack : error));
      }
    }
    console.log('RESULT ' + passed + ' passed, ' + failed + ' failed');
    if (failed) { process.exitCode = 1; }
  })();
}
