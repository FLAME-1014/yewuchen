var assert = require('assert');
var transfer = require('../utils/transfer');
var model = require('../utils/journal');
var state = require('../utils/state');

function lifeJournal() {
  var journal = model.newJournal();
  journal.local.waterGoalMl = 1750;
  journal.local.sleepGoalMinutes = 480;
  journal.local.workoutGoalMinutes = 35;
  journal.entries = [
    { id: 'health-old', kind: 'water', day: '2026-12-21', amount: 250, label: '', start: '', end: '' },
    { id: 'health-source', kind: 'sport', day: '2026-12-20', amount: 25, label: '散步', start: '', end: '', source: 'health', sourceId: 'synthetic-1' }
  ];
  journal.plans = [{ id: 'plan-old', day: '2026-12-21', title: '整理冰箱', done: false }];
  journal.life.series = [
    { id: 'rule-old', title: '旧规则', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1] }
  ];
  journal.life.occurrences = [
    { id: 'rule-old:2026-12-21', seriesId: 'rule-old', day: '2026-12-21', status: 'done' }
  ];
  journal.life.states = [
    { id: '2026-12-21', day: '2026-12-21', mood: 3, energy: null, note: '合成旧短记' }
  ];
  return journal;
}

function transferDocument() {
  return {
    kind: 'yewuchen-life-transfer', version: 1,
    data: {
      goals: { waterMl: 2500, sleepMinutes: 510, workoutMinutes: 40 },
      health: [
        { id: 'health-new', kind: 'water', day: '2026-12-21', amount: 500, label: '', start: '', end: '' },
        { id: 'health-old', kind: 'water', day: '2026-12-21', amount: 500, label: '', start: '', end: '' },
        { id: 'health-source-copy', kind: 'workout', day: '2026-12-20', amount: 25, label: '散步', start: '', end: '', source: 'health', sourceId: 'synthetic-1' }
      ],
      plans: [
        { id: 'plan-old', day: '2026-12-21', title: '改名后的计划', done: false },
        { id: 'plan-new', day: '2026-12-22', title: '收衣服', done: true }
      ],
      series: [
        { id: 'rule-old', title: '冲突规则', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1] },
        { id: 'rule-new', title: '散步', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1] }
      ],
      occurrences: [
        { seriesId: 'rule-old', day: '2026-12-21', status: 'skipped' },
        { seriesId: 'rule-new', day: '2026-12-21', status: 'done' }
      ],
      states: [
        { day: '2026-12-21', mood: 4, energy: 2, note: '新的合成短记' },
        { day: '2026-12-22', mood: null, energy: 4, note: '' }
      ]
    }
  };
}

function withWxStorage(values, action, behavior) {
  var previous = global.wx;
  global.wx = {
    getStorageSync: function (key) {
      if (behavior && behavior.get) { return behavior.get(key, values); }
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : '';
    },
    setStorageSync: function (key, value) {
      if (behavior && behavior.set) { behavior.set(key, value, values); }
      values[key] = JSON.parse(JSON.stringify(value));
    },
    removeStorageSync: function (key) { delete values[key]; }
  };
  try { return action(values); }
  finally { if (previous === undefined) { delete global.wx; } else { global.wx = previous; } }
}

function withWxFiles(manager, action) {
  var previous = global.wx;
  global.wx = { env: { USER_DATA_PATH: '/sandbox/user' }, getFileSystemManager: function () { return manager; } };
  return Promise.resolve().then(action).finally(function () {
    if (previous === undefined) { delete global.wx; } else { global.wx = previous; }
  });
}

var cases = [
  {
    name: 'life-v1 导出遵循 shared schema 并映射 sport 为 workout',
    run: function () {
      var journal = lifeJournal();
      var document = transfer.makeLifeTransfer(journal, { goals: true, health: true, plans: true, series: true, states: true });
      assert.strictEqual(document.kind, 'yewuchen-life-transfer');
      assert.strictEqual(document.version, 1);
      assert.strictEqual(document.data.health[1].kind, 'workout');
      assert.deepStrictEqual(document.data.goals, { waterMl: 1750, sleepMinutes: 480, workoutMinutes: 35 });
      assert.strictEqual(transfer.validateLifeTransfer(JSON.stringify(document)).data.states.length, 1);
    }
  },
  {
    name: 'life-v1 校验拒绝未知版本、额外字段、无效日期和越界目标',
    run: function () {
      var document = { kind: transfer.LIFE_KIND, version: 1, data: { goals: { waterMl: 2000, sleepMinutes: 480, workoutMinutes: 30 } } };
      var badVersion = JSON.parse(JSON.stringify(document)); badVersion.version = 2;
      assert.throws(function () { transfer.validateLifeTransfer(badVersion); }, /版本/);
      var extra = JSON.parse(JSON.stringify(document)); extra.data.extra = [];
      assert.throws(function () { transfer.validateLifeTransfer(extra); }, /字段/);
      var badDate = { kind: transfer.LIFE_KIND, version: 1, data: { plans: [{ id: 'p', day: '2026-02-30', title: '合成', done: false }] } };
      assert.throws(function () { transfer.validateLifeTransfer(badDate); }, /字段/);
      var badGoal = JSON.parse(JSON.stringify(document)); badGoal.data.goals.waterMl = 2100;
      assert.throws(function () { transfer.validateLifeTransfer(badGoal); }, /字段/);
    }
  },
  {
    name: 'life-v1 校验循环计划与 occurrence 日期、引用和重复 ID',
    run: function () {
      var document = { kind: transfer.LIFE_KIND, version: 1, data: {
        series: [{ id: 'r', title: '合成规则', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1] }],
        occurrences: [{ seriesId: 'r', day: '2026-12-22', status: 'done' }]
      } };
      assert.throws(function () { transfer.validateLifeTransfer(document); }, /规则/);
      document.data.occurrences = [{ seriesId: 'missing', day: '2026-12-21', status: 'done' }];
      assert.throws(function () { transfer.validateLifeTransfer(document); }, /不存在/);
      document.data.occurrences = [
        { seriesId: 'r', day: '2026-12-21', status: 'done' },
        { seriesId: 'r', day: '2026-12-21', status: 'skipped' }
      ];
      assert.throws(function () { transfer.validateLifeTransfer(document); }, /重复/);
    }
  },
  {
    name: 'life-v1 预览新增、跳过重复并保留 ID/日期冲突',
    run: function () {
      var current = lifeJournal();
      var preview = transfer.previewLifeTransfer(current, transferDocument(), { goals: true, health: true, plans: true, series: true, states: true });
      assert.strictEqual(preview.journal.local.waterGoalMl, 2500);
      assert.strictEqual(preview.journal.entries.some(function (row) { return row.id === 'health-new'; }), true);
      assert.strictEqual(preview.journal.entries.filter(function (row) { return row.id === 'health-old'; })[0].amount, 250);
      assert.strictEqual(preview.journal.entries.length, current.entries.length + 1);
      assert.strictEqual(preview.journal.plans.length, 2);
      assert.strictEqual(preview.journal.plans.filter(function (row) { return row.id === 'plan-old'; })[0].title, '整理冰箱');
      assert.strictEqual(preview.journal.life.series.some(function (row) { return row.id === 'rule-new'; }), true);
      assert.strictEqual(preview.journal.life.occurrences.some(function (row) { return row.id === 'rule-old:2026-12-21' && row.status === 'done'; }), true);
      assert.strictEqual(preview.journal.life.states.filter(function (row) { return row.day === '2026-12-21'; })[0].note, '合成旧短记');
      assert.strictEqual(preview.journal.life.states.some(function (row) { return row.day === '2026-12-22'; }), true);
      assert.strictEqual(preview.duplicates, 1);
      assert.ok(preview.conflicts >= 4);
      assert.ok(preview.conflictDays.indexOf('2026-12-21') >= 0);
    }
  },
  {
    name: '取消 goals 类别时不覆盖目标，菜谱和烹饪数据保持不变',
    run: function () {
      var current = lifeJournal();
      current.local.recipes = [{ id: 'recipe-local', name: '合成菜', category: '晚餐', difficulty: 'easy', mealSlots: ['dinner'], servings: 1,
        timeMinutes: 10, ingredients: [{ name: '豆腐', quantity: 1, unit: '块' }], steps: ['切块'], source: 'synthetic' }];
      assert.strictEqual(model.validate(current), true);
      var preview = transfer.previewLifeTransfer(current, transferDocument(), { goals: false, health: true, plans: false, series: false, states: false });
      assert.strictEqual(preview.journal.local.waterGoalMl, 1750);
      assert.strictEqual(preview.journal.local.recipes[0].id, 'recipe-local');
      assert.strictEqual(preview.journal.plans.length, current.plans.length);
      assert.strictEqual(preview.journal.life.series.length, current.life.series.length);
    }
  },
  {
    name: '完整备份 v1/v2 兼容旧字段并保留未提供的本机分类',
    run: function () {
      var current = lifeJournal();
      var legacy = { version: 1, entries: [], meals: [], favorites: [] };
      var checked = transfer.validateBackup(legacy);
      var preview = transfer.previewBackupRestore(current, checked);
      assert.strictEqual(preview.sourceVersion, 1);
      assert.deepStrictEqual(preview.journal.plans, current.plans);
      assert.deepStrictEqual(preview.journal.local, current.local);
      assert.deepStrictEqual(preview.journal.life, current.life);
      assert.strictEqual(transfer.validateBackup(JSON.stringify({ version: 2, entries: [], meals: [], favorites: [], plans: [] })).sourceVersion, 2);
    }
  },
  {
    name: '完整备份恢复预览暂停导入提醒并拒绝损坏库覆盖',
    run: function () {
      var current = lifeJournal();
      var incoming = model.newJournal();
      incoming.local.waterGoalMl = 2250;
      incoming.life.reminders = [{ id: 'reminder-synthetic', title: '喝水', kind: 'water', hour: 8, minute: 0,
        weekdays: [1], enabled: true, preferSystem: true, systemReminderId: 7, handledDay: '2026-12-21', snoozeUntil: 1766282400000 }];
      assert.strictEqual(model.validate(incoming), true);
      var preview = transfer.previewBackupRestore(current, transfer.validateBackup(incoming));
      assert.strictEqual(preview.journal.local.waterGoalMl, 2250);
      assert.strictEqual(preview.journal.life.reminders[0].enabled, false);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(preview.journal.life.reminders[0], 'systemReminderId'), false);
      assert.throws(function () { transfer.previewBackupRestore({ version: 3 }, incoming); }, /损坏/);
    }
  },
  {
    name: '预览过期不写入，成功提交前把旧 Journal 备份到既有 storage 保护键',
    run: function () {
      var values = {};
      withWxStorage(values, function (store) {
        var current = lifeJournal();
        assert.strictEqual(state.writeJournal(current).ok, true);
        var preview = transfer.previewLifeTransfer(state.readJournal().journal, transferDocument(), { goals: true, health: true, plans: true, series: true, states: true });
        state.updateJournal(function (draft) { draft.local.waterGoalMl = 2000; return draft; });
        var stale = transfer.applyLifePreview(preview);
        assert.strictEqual(stale.ok, false);
        assert.strictEqual(stale.error.code, 'stale-preview');
        assert.strictEqual(state.readJournal().journal.local.waterGoalMl, 2000);
        var fresh = transfer.previewLifeTransfer(state.readJournal().journal, transferDocument(), { goals: true, health: true, plans: true, series: true, states: true });
        var before = state.readJournal().journal;
        var applied = transfer.applyLifePreview(fresh);
        assert.strictEqual(applied.ok, true);
        assert.strictEqual(state.readJournal().journal.local.waterGoalMl, 2500);
        assert.ok(Object.keys(store).some(function (key) { return key !== '' && store[key] && store[key].local && store[key].local.waterGoalMl === before.local.waterGoalMl; }));
      });
    }
  },
  {
    name: '沙盒导出回读验证、导入读取和空间不足错误保护',
    run: async function () {
      var files = Object.create(null);
      var manager = {
        writeFile: function (options) { files[options.filePath] = options.data; options.success({}); },
        readFile: function (options) {
          if (!Object.prototype.hasOwnProperty.call(files, options.filePath)) { options.fail({ errCode: 1300002 }); return; }
          options.success({ data: files[options.filePath] });
        }
      };
      await withWxFiles(manager, async function () {
        var journal = lifeJournal();
        var path = await transfer.writeExportToSandbox('backup', journal);
        assert.ok(path.indexOf('/sandbox/user/yewuchen-backup-v3-') === 0);
        assert.strictEqual(transfer.validateBackup(files[path]).journal.version, 3);
        var text = await transfer.readJsonFile({ path: path, name: 'journal.json', size: files[path].length });
        assert.strictEqual(transfer.validateBackup(text).journal.entries.length, journal.entries.length);
      });
      var fullManager = { writeFile: function (options) { options.fail({ errCode: 1300202, errMsg: 'storage limit exceeded' }); } };
      await withWxFiles(fullManager, async function () {
        await assert.rejects(transfer.writeExportToSandbox('backup', lifeJournal()), /空间不足/);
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
