'use strict';
var assert = require('assert');
var journalApi = require('../../../utils/journal');
var life = require('../../../utils/life');
var state = require('../../../utils/state');

function date(day, clock) { return new Date(day + 'T' + (clock || '12:00') + ':00'); }
function withStorage(run, failAtWrite) {
  var previous = global.wx; var values = Object.create(null); var writes = 0;
  global.wx = {
    getStorageSync: function (key) { return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : ''; },
    setStorageSync: function (key, value) {
      writes += 1;
      if (failAtWrite && writes === failAtWrite) { throw new Error('injected storage failure'); }
      values[key] = JSON.parse(JSON.stringify(value));
    },
    removeStorageSync: function (key) { delete values[key]; }
  };
  try { run(values); }
  finally { if (previous === undefined) { delete global.wx; } else { global.wx = previous; } }
}
function run(name, action) { action(); process.stdout.write('ok - ' + name + '\n'); }

run('周/月日期按本机自然日历生成，跨月跨年和闰年边界正确', function () {
  assert.deepStrictEqual(life.periodDays('2026-12-31', 'week'),
    ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  assert.strictEqual(life.periodDays('2024-02-29', 'month').length, 29);
  assert.strictEqual(life.periodDays('2025-02-15', 'month').length, 28);
  assert.strictEqual(life.periodDays('2026-12-15', 'month')[0], '2026-12-01');
  assert.strictEqual(life.nextPeriod('2026-12-31', 'month', 1), '2027-01-01');
  assert.strictEqual(life.nextPeriod('2027-01-01', 'week', -1), '2026-12-25');
});

run('重复规则按周一到周日计算，并保留有效结束日边界', function () {
  var series = { id: 'run', title: '散步', kind: 'habit', startDay: '2026-12-21', endDay: '2026-12-27', weekdays: [1, 3, 7] };
  assert.strictEqual(life.weekday('2026-12-21'), 1);
  assert.strictEqual(life.seriesIncludesDay(series, '2026-12-21'), true);
  assert.strictEqual(life.seriesIncludesDay(series, '2026-12-23'), true);
  assert.strictEqual(life.seriesIncludesDay(series, '2026-12-27'), true);
  assert.strictEqual(life.seriesIncludesDay(series, '2026-12-28'), false);
  assert.strictEqual(life.frequency([1, 2, 3, 4, 5, 6, 7]), '每天');
  assert.strictEqual(life.frequency([1, 3, 7]), '每周一、三、日');
});

run('当天状态允许心情或精力单独留空，冲突和空记录均阻止覆盖', function () {
  var journal = journalApi.newJournal();
  var first = { id: '2026-12-21', day: '2026-12-21', mood: 4, energy: null, note: '' };
  life.saveState(journal, first, '', date('2026-12-21'));
  assert.strictEqual(life.stateFor(journal, first.day).mood, 4);
  assert.strictEqual(life.stateFor(journal, first.day).energy, null);
  var changed = { id: first.day, day: first.day, mood: null, energy: 3, note: '今天完成了散步' };
  life.saveState(journal, changed, life.snapshot(first), date('2026-12-21'));
  assert.strictEqual(life.stateFor(journal, first.day).note, '今天完成了散步');
  assert.throws(function () { life.saveState(journal, first, '', date('2026-12-21')); }, /变化/);
  assert.throws(function () { life.saveState(journal, { id: first.day, day: first.day, mood: null, energy: null, note: '  ' }, life.snapshot(changed), date('2026-12-21')); }, /至少保留一项/);
  assert.strictEqual(life.review(journal, '2026-12-21', 'week', date('2026-12-21')).energy.value, '3.0');
});

run('系列完成、跳过、恢复按系列 ID 与日期保存，重复提交被拒绝', function () {
  var journal = journalApi.newJournal();
  var rule = { id: 'series-1', title: '饭后散步', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1, 2, 3, 4, 5, 6, 7] };
  journal.life.series.push(rule);
  var task = life.tasksForDay(journal, '2026-12-21')[0];
  life.changeTask(journal, task, 'done', date('2026-12-21'));
  assert.strictEqual(journal.life.occurrences[0].id, 'series-1:2026-12-21');
  assert.strictEqual(journal.life.occurrences[0].status, 'done');
  assert.throws(function () { life.changeTask(journal, task, 'done', date('2026-12-21')); }, /变化/);
  task = life.tasksForDay(journal, '2026-12-21')[0];
  life.changeTask(journal, task, 'pending', date('2026-12-21'));
  assert.strictEqual(journal.life.occurrences.length, 0);
  task = life.tasksForDay(journal, '2026-12-21')[0];
  life.changeTask(journal, task, 'skipped', date('2026-12-21'));
  assert.strictEqual(journal.life.occurrences[0].status, 'skipped');
  task = life.tasksForDay(journal, '2026-12-21')[0];
  life.changeTask(journal, task, 'pending', date('2026-12-21'));
  assert.strictEqual(journal.life.occurrences.length, 0);
  task = life.tasksForDay(journal, '2026-12-21')[0];
  assert.throws(function () { life.changeTask(journal, task, 'done', date('2026-12-20')); }, /未来日期/);
});

run('单次计划可以完成并撤销，未来日期无法提前标记完成', function () {
  var journal = journalApi.newJournal();
  journal.plans.push({ id: 'single-1', day: '2026-12-21', title: '买菜', done: false });
  var task = life.tasksForDay(journal, '2026-12-21')[0];
  life.changeTask(journal, task, 'done', date('2026-12-21'));
  assert.strictEqual(journal.plans[0].done, true);
  task = life.tasksForDay(journal, '2026-12-21')[0]; life.changeTask(journal, task, 'pending', date('2026-12-21'));
  assert.strictEqual(journal.plans[0].done, false);
  var future = { id: 'single-future', day: '2026-12-22', title: '安排散步', done: false };
  journal.plans.push(future); task = life.tasksForDay(journal, future.day)[0];
  assert.throws(function () { life.changeTask(journal, task, 'done', date('2026-12-21')); }, /未来日期/);
});

run('重复规则和发生状态通过 state.updateJournal 持久保存', function () {
  withStorage(function () {
    var created = life.commit(function (journal) {
      life.saveSeries(journal, { id: 'persisted', title: '拉伸', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1, 3] }, '');
    });
    assert.strictEqual(created.ok, true);
    var task = life.tasksForDay(created.journal, '2026-12-21')[0];
    var completed = life.commit(function (journal) { life.changeTask(journal, task, 'done', date('2026-12-21')); });
    assert.strictEqual(completed.ok, true);
    var loaded = state.readJournal().journal;
    assert.strictEqual(loaded.life.series.length, 1);
    assert.strictEqual(loaded.life.occurrences[0].id, 'persisted:2026-12-21');
    assert.strictEqual(loaded.life.occurrences[0].status, 'done');
  });
});

run('编辑重复规则不得排除已有打卡，删除有 occurrence 的系列需匹配快照', function () {
  var journal = journalApi.newJournal();
  var original = { id: 'keep', title: '运动', kind: 'habit', startDay: '2026-12-21', endDay: '', weekdays: [1, 2, 3, 4, 5, 6, 7] };
  journal.life.series.push(original);
  var task = life.tasksForDay(journal, '2026-12-21')[0]; life.changeTask(journal, task, 'done', date('2026-12-21'));
  var changed = JSON.parse(JSON.stringify(original)); changed.weekdays = [2, 3, 4, 5, 6, 7];
  assert.throws(function () { life.saveSeries(journal, changed, life.snapshot(original)); }, /排除了 2026-12-21/);
  assert.strictEqual(journal.life.series[0].weekdays[0], 1);
  var occurrences = life.seriesOccurrencesSnapshot(journal, 'keep');
  life.deleteSeries(journal, 'keep', life.snapshot(original), occurrences);
  assert.strictEqual(journal.life.occurrences.length, 0);
  assert.strictEqual(journal.life.series.length, 0);
});

run('提醒时间、星期、启停及到期分钟边界正确', function () {
  var rule = { id: 'water-1', title: '喝水', kind: 'water', hour: 9, minute: 30, weekdays: [1], enabled: true };
  assert.strictEqual(life.timeText(rule), '09:30');
  assert.strictEqual(life.dueInPage(rule, date('2026-12-21', '09:29')), false);
  assert.strictEqual(life.dueInPage(rule, date('2026-12-21', '09:30')), true);
  assert.strictEqual(life.dueInPage(rule, date('2026-12-21', '10:45')), true);
  assert.strictEqual(life.dueInPage(rule, date('2026-12-22', '10:00')), false);
  assert.strictEqual(life.dueInPage(Object.assign({}, rule, { enabled: false }), date('2026-12-21', '10:00')), false);
  assert.strictEqual(life.reminderView(rule, date('2026-12-21', '09:00')).nextLabel, '今天 09:30');
  assert.strictEqual(life.reminderView(rule, date('2026-12-21', '10:00')).due, true);
});

run('稍后十分钟可跨午夜到期，忽略后当天不再出现', function () {
  var journal = journalApi.newJournal();
  var rule = { id: 'sleep-1', title: '准备睡觉', kind: 'sleep', hour: 23, minute: 50, weekdays: [1], enabled: true };
  journal.life.reminders.push(rule);
  var now = date('2026-12-21', '23:55'); var expected = life.snapshot(rule);
  life.respondReminder(journal, rule.id, expected, 'later', now);
  assert.strictEqual(rule.snoozeUntil, date('2026-12-22', '00:05').getTime());
  assert.strictEqual(life.dueInPage(rule, date('2026-12-22', '00:04')), false);
  assert.strictEqual(life.dueInPage(rule, date('2026-12-22', '00:05')), true);
  expected = life.snapshot(rule); life.respondReminder(journal, rule.id, expected, 'ignore', date('2026-12-22', '00:06'));
  assert.strictEqual(rule.handledDay, '2026-12-22');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(rule, 'snoozeUntil'), false);
  assert.strictEqual(life.dueInPage(rule, date('2026-12-22', '00:07')), false);
});

run('提醒编辑与成功记录经 state.updateJournal 本机提交', function () {
  withStorage(function () {
    var saved = life.commit(function (journal) {
      life.saveReminder(journal, { id: 'local-reminder', title: '休息一下', kind: 'activity', hour: 14, minute: 5, weekdays: [1, 5], enabled: true }, '');
    });
    assert.strictEqual(saved.ok, true); assert.strictEqual(saved.journal.life.reminders[0].preferSystem, false);
    var rule = saved.journal.life.reminders[0]; var now = date('2026-12-21', '14:05');
    var entry = { id: 'activity-1', kind: 'sport', day: '2026-12-21', amount: 30, label: '散步', start: '', end: '' };
    var recorded = life.commit(function (journal) { life.saveHealthEntry(journal, entry, { id: rule.id, snapshot: life.snapshot(rule), day: '2026-12-21' }, now); });
    assert.strictEqual(recorded.ok, true); assert.strictEqual(recorded.journal.entries[0].amount, 30);
    assert.strictEqual(recorded.journal.life.reminders[0].handledDay, '2026-12-21');
    assert.strictEqual(state.readJournal().journal.entries.length, 1);
  });
});

run('存储写入失败时当天状态不会覆盖旧库', function () {
  withStorage(function () {
    var result = life.commit(function (journal) {
      life.saveState(journal, { id: '2026-12-21', day: '2026-12-21', mood: 4, energy: null, note: '' }, '', date('2026-12-21'));
    });
    assert.strictEqual(result.ok, false);
    assert.strictEqual(state.readJournal().journal.life.states.length, 0);
  }, 2);
});
