// Journal v3 生活逻辑。日期按本机日历；这里不申请权限、不发送通知或网络请求。
var model = require('./journal');
var state = require('./state');
var WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
var STATUS = { pending: '待办', done: '已完成', skipped: '已跳过' };

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function snapshot(value) { return value ? JSON.stringify(value) : ''; }
function find(rows, id) { return rows.filter(function (row) { return row.id === id; })[0]; }
function lifeData(journal) { return journal.life || { states: [], series: [], occurrences: [], reminders: [] }; }
function integer(value) { return typeof value === 'number' && isFinite(value) && Math.floor(value) === value; }
function supportedDay(day) { return model.validDay(day) && day >= '1900-01-01' && day <= '2099-12-31'; }
function actualDay(day, now) {
  if (!supportedDay(day) || day > model.dayKey(now || new Date())) {
    throw new Error('未来日期只可安排计划，不能记录状态、完成或跳过');
  }
}
function weekday(day) { return (new Date(day + 'T12:00:00').getDay() + 6) % 7 + 1; }
function validWeekdays(days) {
  return Array.isArray(days) && days.length > 0 && days.every(function (day, index) {
    return integer(day) && day >= 1 && day <= 7 && days.indexOf(day) === index;
  });
}
function frequency(days) {
  return days.length === 7 ? '每天' : '每周' + days.slice().sort(function (a, b) { return a - b; })
    .map(function (day) { return '一二三四五六日'.charAt(day - 1); }).join('、');
}
function requireSnapshot(row, expected) {
  if (snapshot(row) !== expected) { throw new Error('这条记录已在其他入口变化，请重新打开；填写仍保留'); }
}
function replace(rows, row) {
  var current = find(rows, row.id);
  if (current) { rows[rows.indexOf(current)] = clone(row); }
  else { rows.push(clone(row)); }
}

// 验证发生在 state.updateJournal 的最新副本上；保留具体冲突原因。
function commit(updater) {
  var validationError;
  var result = state.updateJournal(function (journal) {
    try { updater(journal); }
    catch (error) { validationError = error; throw error; }
  });
  if (!result.ok && validationError) {
    result.error = { code: 'conflict-or-invalid', message: validationError.message || '请核对填写内容' };
  }
  return result;
}

function stateFor(journal, day) { return find(lifeData(journal).states, day); }
function saveState(journal, row, expected, now) {
  actualDay(row.day, now);
  var score = function (value) { return value === null || integer(value) && value >= 1 && value <= 5; };
  if (row.id !== row.day || !score(row.mood) || !score(row.energy) || typeof row.note !== 'string' ||
    row.mood === null && row.energy === null && !row.note.trim()) {
    throw new Error('心情、精力可分别留空（1–5 分），或写一段短记；至少保留一项');
  }
  requireSnapshot(stateFor(journal, row.day), expected);
  replace(journal.life.states, { id: row.day, day: row.day, mood: row.mood, energy: row.energy, note: row.note.trim() });
}
function deleteState(journal, day, expected, now) {
  actualDay(day, now);
  if (!expected) { throw new Error('请重新打开当天状态'); }
  requireSnapshot(stateFor(journal, day), expected);
  journal.life.states = journal.life.states.filter(function (row) { return row.id !== day; });
}

function seriesIncludesDay(series, day) {
  return supportedDay(day) && day >= series.startDay && (!series.endDay || day <= series.endDay) &&
    series.weekdays.indexOf(weekday(day)) >= 0;
}
function tasksForDay(journal, day) {
  if (!supportedDay(day)) { return []; }
  var life = lifeData(journal);
  var tasks = journal.plans.filter(function (row) { return row.day === day; }).map(function (row) {
    return { key: 'single:' + row.id, id: row.id, day: day, title: row.title, kind: 'single', seriesId: '',
      status: row.done ? 'done' : 'pending', snapshot: snapshot(row), seriesSnapshot: '', frequency: '单次计划' };
  });
  life.series.forEach(function (series) {
    var occurrence = find(life.occurrences, series.id + ':' + day);
    if (!occurrence && !seriesIncludesDay(series, day)) { return; }
    tasks.push({ key: 'series:' + series.id + ':' + day, id: series.id + ':' + day, day: day, title: series.title,
      kind: series.kind, seriesId: series.id, status: occurrence ? occurrence.status : 'pending',
      snapshot: snapshot(occurrence), seriesSnapshot: snapshot(series), frequency: frequency(series.weekdays) });
  });
  var rank = { pending: 0, done: 1, skipped: 2 };
  return tasks.sort(function (a, b) { return rank[a.status] - rank[b.status] || a.title.localeCompare(b.title); })
    .map(function (task) { task.statusText = STATUS[task.status]; return task; });
}
function changeTask(journal, task, status, now) {
  actualDay(task.day, now);
  if (!Object.prototype.hasOwnProperty.call(STATUS, status) || !task.seriesId && status === 'skipped') {
    throw new Error('无效的事项状态');
  }
  if (task.status !== 'pending' && status !== 'pending') { throw new Error('请先恢复为待办，再修改这次状态'); }
  if (task.status === status) { throw new Error('状态已变化，请重新打开'); }
  if (!task.seriesId) {
    var plan = find(journal.plans, task.id);
    requireSnapshot(plan, task.snapshot);
    if (!plan || plan.day !== task.day) { throw new Error('这条计划已变化，请重新打开'); }
    plan.done = status === 'done';
    return;
  }
  var series = find(journal.life.series, task.seriesId);
  requireSnapshot(series, task.seriesSnapshot);
  var current = find(journal.life.occurrences, task.id);
  requireSnapshot(current, task.snapshot);
  if (!series || task.id !== series.id + ':' + task.day || !current && !seriesIncludesDay(series, task.day)) {
    throw new Error('重复规则已不包含这一天，请重新打开');
  }
  journal.life.occurrences = journal.life.occurrences.filter(function (row) { return row.id !== task.id; });
  if (status !== 'pending') {
    journal.life.occurrences.push({ id: task.id, seriesId: series.id, day: task.day, status: status });
  }
}
function seriesOccurrencesSnapshot(journal, id) {
  return JSON.stringify(lifeData(journal).occurrences.filter(function (row) { return row.seriesId === id; })
    .sort(function (a, b) { return a.id.localeCompare(b.id); }));
}
function saveSeries(journal, row, expected) {
  if (!row.id || typeof row.title !== 'string' || !row.title.trim() || ['plan', 'habit'].indexOf(row.kind) < 0 ||
    !supportedDay(row.startDay) || row.endDay !== '' && (!supportedDay(row.endDay) || row.endDay < row.startDay) ||
    !validWeekdays(row.weekdays)) { throw new Error('请填写标题、有效起止日期，并至少选择一个星期'); }
  var current = find(journal.life.series, row.id);
  requireSnapshot(current, expected);
  if (current && current.startDay !== row.startDay) { throw new Error('编辑系列保留原开始日期；需要改开始日期时请另建系列'); }
  var excluded = journal.life.occurrences.filter(function (item) {
    return item.seriesId === row.id && !seriesIncludesDay(row, item.day);
  })[0];
  if (excluded) { throw new Error('新规则排除了 ' + excluded.day + ' 的完成或跳过记录，请保留该日期或另建系列'); }
  var saved = clone(row); saved.title = row.title.trim(); saved.weekdays.sort(function (a, b) { return a - b; });
  replace(journal.life.series, saved);
}
function deleteSeries(journal, id, expected, expectedOccurrences) {
  requireSnapshot(find(journal.life.series, id), expected);
  if (!expected || seriesOccurrencesSnapshot(journal, id) !== expectedOccurrences) {
    throw new Error('此系列的打卡记录已变化，请重新打开并核对删除范围');
  }
  journal.life.series = journal.life.series.filter(function (row) { return row.id !== id; });
  journal.life.occurrences = journal.life.occurrences.filter(function (row) { return row.seriesId !== id; });
}

function periodDays(anchor, period) {
  if (!supportedDay(anchor)) { return []; }
  var first = period === 'month' ? anchor.slice(0, 7) + '-01' : model.shiftDay(anchor, 1 - weekday(anchor));
  var days = [];
  for (var i = 0; i < (period === 'month' ? 31 : 7); i += 1) {
    var day = model.shiftDay(first, i);
    if (period === 'month' && day.slice(0, 7) !== first.slice(0, 7)) { break; }
    if (supportedDay(day)) { days.push(day); }
  }
  return days;
}
function nextPeriod(anchor, period, delta) {
  if (!supportedDay(anchor)) { return ''; }
  if (period !== 'month') { return model.shiftDay(anchor, delta * 7); }
  var date = new Date(anchor.slice(0, 7) + '-01T12:00:00');
  date.setMonth(date.getMonth() + delta);
  return model.dayKey(date);
}
function review(journal, anchor, period, now) {
  var days = periodDays(anchor, period);
  var today = model.dayKey(now || new Date());
  var life = lifeData(journal);
  var rows = life.states.filter(function (row) { return row.day <= today && days.indexOf(row.day) >= 0; })
    .slice().sort(function (a, b) { return b.day.localeCompare(a.day); });
  function average(field) {
    var scored = rows.filter(function (row) { return row[field] !== null; });
    return { value: scored.length ? (scored.reduce(function (sum, row) { return sum + row[field]; }, 0) / scored.length).toFixed(1) : '—', days: scored.length };
  }
  return { rows: rows, stateDays: rows.length, mood: average('mood'), energy: average('energy'),
    habits: life.occurrences.filter(function (row) {
      var series = find(life.series, row.seriesId);
      return row.status === 'done' && row.day <= today && days.indexOf(row.day) >= 0 && series && series.kind === 'habit';
    }).length };
}

function two(value) { return ('0' + value).slice(-2); }
function timeText(rule) { return two(rule.hour) + ':' + two(rule.minute); }
function reminderVersion(rule) {
  return rule ? JSON.stringify([rule.id, rule.title, rule.kind, rule.hour, rule.minute, rule.weekdays, rule.enabled, rule.preferSystem]) : '';
}
function snoozePending(rule, now) {
  if (!rule.snoozeUntil) { return false; }
  if (rule.snoozeUntil > now.getTime()) { return true; }
  var targetDay = rule.snoozeTargetDay || model.dayKey(new Date(rule.snoozeUntil));
  var age = now.getTime() - rule.snoozeUntil;
  // 目标当地日内保留待处理状态；时区位移后以短宽限保住刚到期的稍后事件。
  return targetDay === model.dayKey(now) || age <= 60 * 60 * 1000;
}
function sameSchedule(a, b) {
  return a.kind === b.kind && a.hour === b.hour && a.minute === b.minute &&
    a.weekdays.slice().sort().join(',') === b.weekdays.slice().sort().join(',');
}
function saveReminder(journal, row, expected) {
  if (!row.id || typeof row.title !== 'string' || !row.title.trim() || ['water', 'activity', 'sleep'].indexOf(row.kind) < 0 ||
    !integer(row.hour) || row.hour < 0 || row.hour > 23 || !integer(row.minute) || row.minute < 0 || row.minute > 59 ||
    !validWeekdays(row.weekdays) || typeof row.enabled !== 'boolean') { throw new Error('请填写标题、有效时间和至少一个重复日'); }
  var current = find(journal.life.reminders, row.id);
  if (reminderVersion(current) !== expected) { throw new Error('提醒规则已更新，请重新打开；填写仍保留'); }
  var saved = { id: row.id, title: row.title.trim(), kind: row.kind, hour: row.hour, minute: row.minute,
    weekdays: row.weekdays.slice().sort(function (a, b) { return a - b; }), enabled: row.enabled, preferSystem: false };
  if (current && current.handledDay) { saved.handledDay = current.handledDay; }
  if (current && current.handledSnoozedDay) { saved.handledSnoozedDay = current.handledSnoozedDay; }
  if (current && sameSchedule(current, saved)) {
    // 暂停会取消待处理稍后状态，规则改时也不应复活过期稍后提醒。
    if (row.enabled && current.enabled && current.snoozeUntil) {
      saved.snoozeUntil = current.snoozeUntil;
      saved.snoozedDay = current.snoozedDay || model.dayKey(new Date(current.snoozeUntil - 600000));
      saved.snoozeTargetDay = current.snoozeTargetDay || model.dayKey(new Date(current.snoozeUntil));
    }
  }
  // 鸿蒙备份中的 systemReminderId 不是微信通知凭据，不能据此声称已推送。
  replace(journal.life.reminders, saved);
}
function deleteReminder(journal, id, expected) {
  var current = find(journal.life.reminders, id);
  if (!current || reminderVersion(current) !== expected) { throw new Error('提醒规则已更新，请重新打开并核对'); }
  journal.life.reminders = journal.life.reminders.filter(function (row) { return row.id !== id; });
}
function dueInPage(rule, now) {
  var day = model.dayKey(now);
  // 调整时区回到较早的当地日期时，已处理的日发生仍算已处理。
  if (!day || !rule.enabled) { return false; }
  var carriedOccurrenceDue = rule.handledDay === day && rule.handledSnoozedDay && rule.handledSnoozedDay < day &&
    rule.weekdays.indexOf((now.getDay() + 6) % 7 + 1) >= 0 &&
    now.getHours() * 60 + now.getMinutes() >= rule.hour * 60 + rule.minute;
  if (rule.handledDay && rule.handledDay >= day && !carriedOccurrenceDue) { return false; }
  if (rule.snoozeUntil) {
    if (rule.snoozeUntil > now.getTime()) { return false; }
    if (snoozePending(rule, now)) { return true; }
  }
  return rule.weekdays.indexOf((now.getDay() + 6) % 7 + 1) >= 0 &&
    now.getHours() * 60 + now.getMinutes() >= rule.hour * 60 + rule.minute;
}
function nextReminderAt(rule, now) {
  if (!rule.enabled || !model.dayKey(now)) { return null; }
  var today = model.dayKey(now);
  if (rule.snoozeUntil) {
    var snoozedDay = rule.snoozedDay || model.dayKey(new Date(rule.snoozeUntil - 600000));
    if (snoozePending(rule, now) && (!rule.handledDay || rule.handledDay < snoozedDay || rule.snoozeUntil > now.getTime())) {
      return rule.snoozeUntil;
    }
  }
  for (var i = 0; i <= 7; i += 1) {
    var day = model.shiftDay(today, i);
    var carriedOccurrence = rule.handledDay === day && rule.handledSnoozedDay && rule.handledSnoozedDay < day;
    if (rule.handledDay && rule.handledDay > day || rule.handledDay === day && !carriedOccurrence ||
      rule.weekdays.indexOf(weekday(day)) < 0) { continue; }
    var date = new Date(day + 'T12:00:00');
    date.setHours(rule.hour, rule.minute, 0, 0);
    // 夏令时跳过的本地时刻顺延到当天第一个真实存在的分钟。
    if (model.dayKey(date) !== day || date.getHours() !== rule.hour || date.getMinutes() !== rule.minute) {
      var firstMinute = rule.hour * 60 + rule.minute; var found = null;
      for (var minute = firstMinute; minute < 1440; minute += 1) {
        var candidate = new Date(day + 'T12:00:00');
        candidate.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
        if (model.dayKey(candidate) === day && candidate.getHours() === Math.floor(minute / 60) &&
          candidate.getMinutes() === minute % 60) { found = candidate; break; }
      }
      if (!found) { continue; }
      date = found;
    }
    return date.getTime();
  }
  return null;
}
function reminderView(rule, now) {
  var due = dueInPage(rule, now);
  var day = model.dayKey(now);
  var next = nextReminderAt(rule, now);
  var nextDate = next === null ? null : new Date(next);
  var nextLabel = nextDate ? (model.dayKey(nextDate) === day ? '今天' : model.dayKey(nextDate)) + ' ' + two(nextDate.getHours()) + ':' + two(nextDate.getMinutes()) : '';
  return { id: rule.id, title: rule.title, kind: rule.kind, kindLabel: { water: '喝水', activity: '活动', sleep: '睡前' }[rule.kind],
    enabled: rule.enabled, time: timeText(rule), frequency: frequency(rule.weekdays), due: due, nextAt: next, nextLabel: nextLabel,
    status: !rule.enabled ? '已暂停' : due ? '已到时间 · 待处理' : rule.handledDay && rule.handledDay >= day ?
      (rule.handledDay === day ? '今天已处理' : '时区调整后已处理') :
      rule.snoozeUntil && rule.snoozeUntil > now.getTime() ? '稍后至 ' + nextLabel : '下次 ' + nextLabel,
    snapshot: snapshot(rule), version: reminderVersion(rule) };
}
function respondReminder(journal, id, expected, action, now) {
  var rule = find(journal.life.reminders, id);
  requireSnapshot(rule, expected);
  if (!rule || !dueInPage(rule, now) || ['later', 'ignore'].indexOf(action) < 0) { throw new Error('提醒已变化，请重新核对'); }
  if (action === 'later') {
    rule.snoozeUntil = now.getTime() + 600000;
    rule.snoozedDay = model.dayKey(now);
    rule.snoozeTargetDay = model.dayKey(new Date(rule.snoozeUntil));
  }
  else {
    var handledDay = model.dayKey(now);
    var originalDay = rule.snoozeUntil ? rule.snoozedDay || model.dayKey(new Date(rule.snoozeUntil - 600000)) : '';
    rule.handledDay = handledDay;
    var todayScheduled = rule.weekdays.indexOf((now.getDay() + 6) % 7 + 1) >= 0 &&
      now.getHours() * 60 + now.getMinutes() >= rule.hour * 60 + rule.minute;
    if (originalDay && originalDay < handledDay && !todayScheduled) { rule.handledSnoozedDay = originalDay; }
    else { delete rule.handledSnoozedDay; }
    delete rule.snoozeUntil; delete rule.snoozedDay; delete rule.snoozeTargetDay;
  }
}
function saveHealthEntry(journal, row, reminder, now) {
  actualDay(row.day, now);
  if (!row.id || ['water', 'sleep', 'sport'].indexOf(row.kind) < 0 || !integer(row.amount) || row.amount <= 0 || row.amount > 1000000 ||
    typeof row.label !== 'string' || typeof row.start !== 'string' || typeof row.end !== 'string' ||
    row.kind === 'sport' && !row.label.trim() || row.kind === 'sleep' && model.sleepMinutes(row.day, row.start, row.end) !== row.amount) {
    throw new Error('请核对日期、时间和记录内容');
  }
  if (find(journal.entries, row.id)) { throw new Error('这条记录已保存，请重新查看'); }
  var rule;
  if (reminder && reminder.id) {
    rule = find(journal.life.reminders, reminder.id);
    requireSnapshot(rule, reminder.snapshot);
    if (reminder.day !== model.dayKey(now) || row.day !== reminder.day) { throw new Error('已跨日，请取消后重新打开当天提醒；填写仍保留'); }
    if (!rule || !dueInPage(rule, now) || (rule.kind === 'activity' ? 'sport' : rule.kind) !== row.kind) {
      throw new Error('提醒已变化，请取消后重新打开；填写仍保留');
    }
  }
  journal.entries.push(clone(row));
  if (rule) {
    var handledDay = model.dayKey(now);
    var originalDay = rule.snoozeUntil ? rule.snoozedDay || model.dayKey(new Date(rule.snoozeUntil - 600000)) : '';
    rule.handledDay = handledDay;
    var todayScheduled = rule.weekdays.indexOf((now.getDay() + 6) % 7 + 1) >= 0 &&
      now.getHours() * 60 + now.getMinutes() >= rule.hour * 60 + rule.minute;
    if (originalDay && originalDay < handledDay && !todayScheduled) { rule.handledSnoozedDay = originalDay; }
    else { delete rule.handledSnoozedDay; }
    delete rule.snoozeUntil; delete rule.snoozedDay; delete rule.snoozeTargetDay;
  }
}

module.exports = {
  WEEKDAYS: WEEKDAYS, supportedDay: supportedDay, weekday: weekday, frequency: frequency, snapshot: snapshot,
  commit: commit, stateFor: stateFor, saveState: saveState, deleteState: deleteState,
  seriesIncludesDay: seriesIncludesDay, tasksForDay: tasksForDay, changeTask: changeTask,
  saveSeries: saveSeries, deleteSeries: deleteSeries, seriesOccurrencesSnapshot: seriesOccurrencesSnapshot,
  periodDays: periodDays, nextPeriod: nextPeriod, review: review, timeText: timeText,
  reminderVersion: reminderVersion, saveReminder: saveReminder, deleteReminder: deleteReminder,
  dueInPage: dueInPage, nextReminderAt: nextReminderAt, reminderView: reminderView,
  respondReminder: respondReminder, saveHealthEntry: saveHealthEntry
};
