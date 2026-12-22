'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const model = require('../utils/journal');
const state = require('../utils/state');
const life = require('../utils/life');
const catalog = require('../utils/catalog');
const NativeDate = Date;
let passed = 0;
let failed = 0;

function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
function at(day, time) { return new NativeDate(day + 'T' + (time || '12:00') + ':00'); }
function event(data) { return { currentTarget: { dataset: data } }; }
function rule(extra) {
  return Object.assign({ id: 'water', title: '喝水', kind: 'water', hour: 9, minute: 0,
    weekdays: [1, 2, 3, 4, 5, 6, 7], enabled: true }, extra);
}
function test(name, action) {
  try { action(); passed += 1; process.stdout.write('ok - ' + name + '\n'); }
  catch (error) { failed += 1; process.stderr.write('FAIL - ' + name + '\n' + error.stack + '\n'); }
}

// 所有 Page、存储、时钟和外部 API 都是隔离夹具，不访问微信或真实用户资料。
function sandbox(action, now) {
  const original = { wx: global.wx, Page: global.Page, Date: global.Date,
    setInterval: global.setInterval, clearInterval: global.clearInterval };
  const values = new Map();
  const timers = new Map();
  let nextTimer = 0;
  const box = { now: (now || at('2026-12-21', '10:00')).getTime(), reads: 0, writes: 0,
    failRead: false, failNextWrite: false, mismatchNextWrite: false, toasts: [], modals: [], externalCalls: 0, timers: timers };
  global.Date = class extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [box.now])); }
    static now() { return box.now; }
  };
  function external() { box.externalCalls += 1; throw new Error('unexpected network or notification call'); }
  global.wx = {
    getStorageSync: function (key) {
      box.reads += 1;
      if (box.failRead) { throw new Error('injected read failure'); }
      return values.has(key) ? clone(values.get(key)) : '';
    },
    setStorageSync: function (key, value) {
      box.writes += 1;
      if (box.failNextWrite && value.entries && !key.includes('backup')) { box.failNextWrite = false; throw new Error('injected main write failure'); }
      if (box.mismatchNextWrite && value.entries && !key.includes('backup')) {
        box.mismatchNextWrite = false; const changed = clone(value); changed.plans = []; values.set(key, changed); return;
      }
      values.set(key, clone(value));
    },
    removeStorageSync: function (key) { values.delete(key); },
    showToast: function (options) { box.toasts.push(options.title); },
    showModal: function (options) { box.modals.push(options); },
    navigateTo: function () {}, switchTab: function () {},
    request: external, uploadFile: external, downloadFile: external, connectSocket: external,
    requestSubscribeMessage: external, authorize: external, cloud: { callFunction: external, uploadFile: external }
  };
  global.setInterval = function (callback, delay) { const id = nextTimer++; timers.set(id, { callback: callback, delay: delay }); return id; };
  global.clearInterval = function (id) { timers.delete(id); };
  box.tick = function (date) { box.now = date.getTime(); Array.from(timers.values()).forEach(function (timer) { timer.callback(); }); };
  box.seed = function (journal) { const result = state.writeJournal(journal); assert.equal(result.ok, true); };
  box.page = function (name, options) {
    // 这些 Today 场景模拟已完成首次引导后的回访，不覆盖 onboarding.test.js 的首启行为。
    if (name === 'today') { values.set('flame.wx.onboarding-complete', true); }
    let definition;
    global.Page = function (value) { definition = value; };
    const file = require.resolve('../pages/' + name + '/index'); delete require.cache[file]; require(file);
    const page = Object.assign({}, definition); page.data = clone(definition.data);
    page.setData = function (next) { Object.assign(this.data, clone(next)); };
    page.getTabBar = function () { return null; };
    if (page.onLoad) { page.onLoad(options || {}); }
    return page;
  };
  try { action(box); assert.equal(box.externalCalls, 0, '生活、健康和餐食不得触发网络、授权或通知 API'); }
  finally { Object.keys(original).forEach(function (key) { if (original[key] === undefined) { delete global[key]; } else { global[key] = original[key]; } }); }
}

test('自然周从周一开始，年末截断、闰月和 ISO 星期 7 均可回看', function () {
  assert.equal(life.periodDays('2027-01-03', 'week')[0], '2026-12-28');
  assert.equal(life.periodDays('2024-02-29', 'month').length, 29);
  const journal = model.newJournal();
  life.saveSeries(journal, { id: 'sunday', title: '周日拉伸', kind: 'habit', startDay: '2026-12-20', endDay: '2027-01-03', weekdays: [7, 2] }, '');
  assert.equal(life.tasksForDay(journal, '2027-01-03').length, 1);
  assert.equal(life.tasksForDay(journal, '2026-12-21').length, 0);
  assert.equal(life.tasksForDay(journal, '2027-01-10').length, 0);
  [[], [0], [8], [1, 1], ['1']].forEach(function (days) {
    assert.throws(function () { life.saveSeries(journal, { id: 'invalid', title: '无效星期', kind: 'plan', startDay: '2026-12-21', endDay: '', weekdays: days }, ''); });
  });
  sandbox(function (box) { box.seed(journal); const page = box.page('life', { day: '2099-12-31' }); page.onShow(); assert.match(page.data.monthLabel, /2099-12-28/); });
});

test('月历日期和占位格按同一顺序渲染', function () {
  sandbox(function (box) {
    const page = box.page('life', { day: '2026-12-21' }); page.onShow(); page.switchPeriod(event({ period: 'month' }));
    assert.equal(page.data.calendarDays[0].day, '');
    assert.equal(page.data.calendarDays[1].day, '2026-12-01');
    assert.equal(page.data.calendarDays.length % 7, 0);
    const source = fs.readFileSync(path.join(__dirname, '../pages/life/index.wxml'), 'utf8');
    assert.equal((source.match(/wx:for="{{calendarDays}}"/g) || []).length, 1, '占位格不可移到所有日期之后');
  });
});

test('跳过与完成独立计数，跨周不污染下一次，旧快照不能重复提交', function () {
  sandbox(function (box) {
    const journal = model.newJournal();
    journal.life.series.push({ id: 'habit', title: '拉伸', kind: 'habit', startDay: '2026-12-14', endDay: '', weekdays: [1] });
    box.seed(journal);
    const monday = life.tasksForDay(journal, '2026-12-14')[0];
    assert.equal(life.commit(function (draft) { life.changeTask(draft, monday, 'skipped', at('2026-12-21')); }).ok, true);
    assert.equal(life.commit(function (draft) { life.changeTask(draft, monday, 'done', at('2026-12-21')); }).ok, false);
    let saved = state.readJournal().journal;
    assert.equal(life.tasksForDay(saved, '2026-12-21')[0].status, 'pending');
    assert.equal(life.review(saved, '2026-12-14', 'week', at('2026-12-21')).habits, 0);
    const skipped = life.tasksForDay(saved, '2026-12-14')[0];
    life.commit(function (draft) { life.changeTask(draft, skipped, 'pending', at('2026-12-21')); });
    saved = state.readJournal().journal; const pending = life.tasksForDay(saved, '2026-12-14')[0];
    life.commit(function (draft) { life.changeTask(draft, pending, 'done', at('2026-12-21')); });
    assert.equal(life.review(state.readJournal().journal, '2026-12-14', 'week', at('2026-12-21')).habits, 1);
  });
});

test('稍后跨午夜只处理原发生日，不吞掉次日晚间规则', function () {
  const journal = model.newJournal(); const reminder = rule({ hour: 23, minute: 50 }); journal.life.reminders.push(reminder);
  life.respondReminder(journal, reminder.id, life.snapshot(reminder), 'later', at('2026-12-21', '23:55'));
  assert.equal(life.dueInPage(reminder, at('2026-12-22', '00:04')), false);
  assert.equal(reminder.snoozeTargetDay, '2026-12-22');
  assert.equal(life.dueInPage(reminder, at('2026-12-22', '00:05')), true);
  life.respondReminder(journal, reminder.id, life.snapshot(reminder), 'ignore', at('2026-12-22', '00:06'));
  assert.equal(life.dueInPage(reminder, at('2026-12-22', '23:50')), true);
  assert.equal(reminder.handledDay, '2026-12-22');
  assert.equal(reminder.handledSnoozedDay, '2026-12-21');
});

test('连续处理两天后时区回到前一当地日，不再次出现已处理提醒', function () {
  const journal = model.newJournal(); const reminder = rule(); journal.life.reminders.push(reminder);
  life.respondReminder(journal, reminder.id, life.snapshot(reminder), 'ignore', at('2026-12-21', '10:00'));
  life.respondReminder(journal, reminder.id, life.snapshot(reminder), 'ignore', at('2026-12-22', '10:00'));
  assert.equal(life.dueInPage(reminder, at('2026-12-21', '20:00')), false);
  assert.equal(life.dueInPage(reminder, at('2026-12-23', '09:00')), true);
});

test('早晨的旧稍后不冒充次日的新计划，越过夏令时/时区后刚到期仍可处理', function () {
  const reminder = rule({ hour: 9, minute: 0, snoozeUntil: at('2026-12-21', '09:10').getTime(),
    snoozedDay: '2026-12-21', snoozeTargetDay: '2026-12-21' });
  assert.equal(life.dueInPage(reminder, at('2026-12-22', '08:55')), false);
  assert.equal(life.dueInPage(reminder, at('2026-12-22', '09:05')), true, '到期应来自次日规则，不应复用前日稍后');
  const deadline = at('2026-12-22', '00:05').getTime();
  const shiftedLocal = at('2026-12-23', '00:15');
  const shifted = { getTime: function () { return deadline + 600000; },
    getFullYear: function () { return shiftedLocal.getFullYear(); }, getMonth: function () { return shiftedLocal.getMonth(); },
    getDate: function () { return shiftedLocal.getDate(); }, getDay: function () { return shiftedLocal.getDay(); },
    getHours: function () { return shiftedLocal.getHours(); }, getMinutes: function () { return shiftedLocal.getMinutes(); } };
  const overnight = rule({ hour: 23, minute: 50, snoozeUntil: deadline, snoozedDay: '2026-12-21', snoozeTargetDay: '2026-12-22' });
  assert.equal(life.dueInPage(overnight, shifted), true, '时区跳日后刚过期的稍后仍可处理');
});

test('暂停会取消稍后，重新启用依原时间到期，旧系统凭据不能阻止页内处理', function () {
  const journal = model.newJournal(); const reminder = rule({ preferSystem: true, systemReminderId: 5 }); journal.life.reminders.push(reminder);
  assert.equal(life.dueInPage(reminder, at('2026-12-21', '10:00')), true);
  life.respondReminder(journal, reminder.id, life.snapshot(reminder), 'later', at('2026-12-21', '10:00'));
  life.saveReminder(journal, Object.assign({}, reminder, { enabled: false }), life.reminderVersion(reminder));
  let saved = journal.life.reminders[0];
  assert.equal(saved.snoozeUntil, undefined); assert.equal(saved.systemReminderId, undefined); assert.equal(saved.preferSystem, false);
  life.saveReminder(journal, Object.assign({}, saved, { enabled: true }), life.reminderVersion(saved)); saved = journal.life.reminders[0];
  assert.equal(life.dueInPage(saved, at('2026-12-21', '10:01')), true);
});

test('旧版跨午夜稍后可处理，过期稍后不跨多天积累', function () {
  const journal = model.newJournal(); const reminder = rule({ hour: 23, minute: 50, snoozeUntil: at('2026-12-22', '00:05').getTime() }); journal.life.reminders.push(reminder);
  life.respondReminder(journal, reminder.id, life.snapshot(reminder), 'ignore', at('2026-12-22', '00:06'));
  assert.equal(life.dueInPage(reminder, at('2026-12-22', '23:50')), true);
  reminder.snoozeUntil = at('2026-12-20', '23:55').getTime();
  assert.equal(life.dueInPage(reminder, at('2026-12-23', '10:00')), false);
  assert.equal(life.dueInPage(reminder, at('2026-12-23', '23:50')), true);
});

test('状态写入失败保留表单，重试后只保存一条且不覆盖其他类别', function () {
  sandbox(function (box) {
    const journal = model.newJournal(); journal.entries.push({ id: 'water-entry', kind: 'water', day: '2026-12-21', amount: 250, label: '饮水', start: '', end: '' }); box.seed(journal);
    const page = box.page('life'); page.onShow(); page.openStateForm(); page.inputNote({ detail: { value: '散步后心情不错' } });
    box.failNextWrite = true; page.saveState();
    assert.equal(page.data.screen, 'state-form'); assert.equal(page.data.note, '散步后心情不错'); assert.equal(page.data.busy, false);
    assert.deepEqual(state.readJournal().journal, journal);
    page.saveState(); assert.equal(page.data.screen, 'daily');
    assert.equal(state.readJournal().journal.life.states.length, 1); assert.equal(state.readJournal().journal.entries.length, 1);
  });
});

test('主库存储回读不一致时恢复完成状态，重试不重复生成 occurrence', function () {
  sandbox(function (box) {
    const journal = model.newJournal(); journal.plans.push({ id: 'single', title: '买菜', day: '2026-12-21', done: false }); box.seed(journal);
    const page = box.page('life'); page.onShow(); const task = page.data.tasks[0];
    box.mismatchNextWrite = true; page.changeTask(event({ key: task.key, status: 'done' }));
    assert.deepEqual(state.readJournal().journal, journal); assert.equal(page.data.tasks[0].status, 'pending');
    page.changeTask(event({ key: task.key, status: 'done' })); assert.equal(state.readJournal().journal.plans[0].done, true);
  });
});

test('提醒响应写失败后不消失，记录重试只产生一次健康记录', function () {
  sandbox(function (box) {
    const journal = model.newJournal(); journal.life.reminders.push(rule()); box.seed(journal);
    const page = box.page('reminders'); page.onShow();
    box.failNextWrite = true; page.respond(event({ id: 'water', action: 'ignore' }));
    assert.equal(page.data.reminders[0].due, true); assert.equal(state.readJournal().journal.life.reminders[0].handledDay, undefined);
    box.failNextWrite = true; page.openRecordForId('water'); assert.equal(state.readJournal().journal.entries.length, 0);
    page.openRecordForId('water'); assert.equal(state.readJournal().journal.entries.length, 1);
    page.openRecordForId('water'); assert.equal(state.readJournal().journal.entries.length, 1);
  });
});

test('提醒规则与活动记录失败仍保留草稿，返回按钮处理当前表单', function () {
  sandbox(function (box) {
    const journal = model.newJournal(); journal.life.reminders.push(rule({ kind: 'activity' })); box.seed(journal);
    const page = box.page('reminders'); page.onShow(); page.openEdit(event({ id: 'water' })); page.inputTitle({ detail: { value: '饭后散步' } });
    box.failNextWrite = true; page.saveRule(); assert.equal(page.data.screen, 'form'); assert.equal(page.data.title, '饭后散步');
    page.saveRule(); assert.equal(page.data.screen, 'list'); page.openRecordForId('water');
    page.inputRecord({ currentTarget: { dataset: { field: 'label' } }, detail: { value: '散步' } });
    box.failNextWrite = true; page.saveRecord(); assert.equal(page.data.screen, 'record-form'); assert.equal(page.data.label, '散步');
    page.cancelForm(); assert.equal(box.modals.length, 1, '顶部返回也应询问是否放弃活动草稿');
    box.modals[0].success({ confirm: false }); assert.equal(page._recordReminder, null); assert.equal(page.data.screen, 'list');
  });
});

test('跨午夜未保存的提醒记录保留原日期并拒绝静默处理次日提醒', function () {
  sandbox(function (box) {
    const journal = model.newJournal(); journal.life.reminders.push(rule({ kind: 'activity' })); box.seed(journal);
    const page = box.page('reminders'); page.onShow(); page.openRecordForId('water');
    box.now = at('2026-12-22', '10:00').getTime(); page.saveRecord();
    assert.equal(page.data.screen, 'record-form'); assert.match(page.data.notice, /跨日/); assert.equal(state.readJournal().journal.entries.length, 0);
  });
});

test('今日页跨午夜点击旧待办不会修改昨天记录', function () {
  sandbox(function (box) {
    const journal = model.newJournal(); journal.plans.push({ id: 'yesterday', title: '昨日待办', day: '2026-12-21', done: false }); box.seed(journal);
    const page = box.page('today'); page.onShow(); const key = page.data.plans[0].key;
    box.now = at('2026-12-22', '00:00').getTime(); page.togglePlan(event({ key: key }));
    assert.equal(state.readJournal().journal.plans[0].done, false); assert.equal(page.data.day, '2026-12-22');
  });
});

test('今日与提醒重复进入只保留一个计时器，后台/卸载后全部停止', function () {
  ['today', 'reminders', 'life'].forEach(function (name) {
    sandbox(function (box) {
      const page = box.page(name); page.onShow(); page.onShow();
      assert.equal(box.timers.size, 1, name);
      assert.ok(Array.from(box.timers.values())[0].delay >= 60000, name + ' 不应高频轮询整库');
      page.onHide(); assert.equal(box.timers.size, 0); page.onShow(); page.onUnload(); assert.equal(box.timers.size, 0);
    });
  });
});

test('前台时钟只更新缓存视图，到期与跨午夜刷新不反复读取整库和菜谱', function () {
  ['today', 'reminders', 'life'].forEach(function (name) {
    sandbox(function (box) {
      const journal = model.newJournal(); journal.life.reminders.push(rule({ hour: 10, minute: 1 })); box.seed(journal);
      const page = box.page(name); page.onShow(); const reads = box.reads; const writes = box.writes;
      box.tick(at('2026-12-21', '10:01'));
      if (name !== 'life') { assert.equal(page.data.reminders[0].due, true, name); }
      box.tick(at('2026-12-22', '00:00'));
      assert.equal(name === 'today' ? page.data.day : page.data.today, '2026-12-22');
      assert.equal(box.reads, reads, name + ' 时钟不应重读存储'); assert.equal(box.writes, writes);
    });
  });
});

test('读取失败仍显示错误，时钟不能清掉错误或覆盖本机资料', function () {
  sandbox(function (box) {
    const journal = model.newJournal(); journal.life.reminders.push(rule()); box.seed(journal);
    const page = box.page('reminders'); page.onShow(); box.failRead = true; page.refresh(); const error = page.data.error; const writes = box.writes;
    box.tick(at('2026-12-21', '10:01')); assert.equal(page.data.error, error);
    page.openRecordForId('water'); assert.equal(box.writes, writes); box.failRead = false; page.refresh(); assert.equal(page.data.error, '');
  });
});

test('无通知权限或系统能力仍可本机操作，今日入口说明不会推送', function () {
  sandbox(function (box) {
    const journal = model.newJournal(); journal.life.reminders.push(rule({ preferSystem: true, systemReminderId: 3 })); box.seed(journal);
    const page = box.page('today'); page.onShow(); assert.equal(page.data.reminders[0].due, true); page.recordReminder(event({ id: 'water' }));
    assert.equal(state.readJournal().journal.entries.length, 1);
    ['today', 'reminders'].forEach(function (name) {
      assert.match(fs.readFileSync(path.join(__dirname, '../pages/' + name + '/index.wxml'), 'utf8'), /不会推送/);
    });
  });
});

// TZ 在进程启动时指定，避免 Windows 与不同 Node 版本动态修改 TZ 的行为差异。
if (!process.env.LIFE_HARDENING_TZ) {
  test('上海/纽约/奥克兰隔离时区含夏令时验证', function () {
    ['Asia/Shanghai', 'America/New_York', 'Pacific/Auckland'].forEach(function (zone) {
      const result = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { TZ: zone, LIFE_HARDENING_TZ: '1' }), encoding: 'utf8', timeout: 20000 });
      assert.equal(result.status, 0, zone + '\n' + result.stdout + result.stderr);
    });
  });
}

test('当地计划时间与 DST 的实际到期时刻一致，跨夜睡眠按起床日', function () {
  const reminder = rule({ hour: 2, minute: 30 }); const before = at('2026-03-08', '01:59');
  const next = life.nextReminderAt(reminder, before);
  assert.equal(life.dueInPage(reminder, new NativeDate(next - 1)), false); assert.equal(life.dueInPage(reminder, new NativeDate(next)), true);
  const journal = model.newJournal(); const minutes = model.sleepMinutes('2026-03-08', '23:00', '07:00');
  life.saveHealthEntry(journal, { id: 'sleep', kind: 'sleep', day: '2026-03-08', amount: minutes, label: '', start: '23:00', end: '07:00' }, null, at('2026-03-08'));
  assert.equal(journal.entries[0].day, '2026-03-08');
  assert.equal(minutes, new NativeDate('2026-03-08T07:00:00').getTimezoneOffset() !== new NativeDate('2026-03-07T23:00:00').getTimezoneOffset() ? 420 : 480);
});

process.stdout.write('life-hardening: ' + passed + ' passed, ' + failed + ' failed\n');
if (failed) { process.exitCode = 1; }
