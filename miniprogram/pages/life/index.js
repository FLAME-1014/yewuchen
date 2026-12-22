var journalApi = require('../../utils/journal');
var state = require('../../utils/state');
var lifeApi = require('../../utils/life');
var trendsApi = require('../../utils/trends');

var WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
var MOOD_LABELS = ['', '很低落', '有点低落', '平平常常', '还不错', '很好'];
var ENERGY_LABELS = ['', '很疲惫', '有点累', '一般', '有精神', '很充沛'];
function toast(message) { wx.showToast({ title: message || '本机生活记录操作失败', icon: 'none' }); }
function dateTitle(day) { return Number(day.slice(5, 7)) + '月' + Number(day.slice(8, 10)) + '日'; }
function scoreLabel(score, labels) { return score ? score + ' 分 · ' + labels[score] : '未记录'; }
function dayHasContent(journal, day) {
  return !!lifeApi.stateFor(journal, day) || lifeApi.tasksForDay(journal, day).length > 0;
}
function numberValue(value) { return typeof value === 'number' && isFinite(value) ? value : 0; }
function durationText(minutes) {
  minutes = Math.max(0, Math.round(numberValue(minutes)));
  if (!minutes) { return '0 分钟'; }
  var hours = Math.floor(minutes / 60);
  var remainder = minutes % 60;
  return hours ? hours + ' 小时' + (remainder ? ' ' + remainder + ' 分' : '') : minutes + ' 分钟';
}
function habitDoneByDay(journal, day, today) {
  var life = journal && journal.life ? journal.life : {};
  var series = Array.isArray(life.series) ? life.series : [];
  var occurrences = Array.isArray(life.occurrences) ? life.occurrences : [];
  if (day > today) { return 0; }
  return occurrences.filter(function (row) {
    var rule = series.filter(function (item) { return item.id === row.seriesId; })[0];
    return row.day === day && row.status === 'done' && rule && rule.kind === 'habit';
  }).length;
}
function reviewView(journal, anchor, period, now) {
  var today = journalApi.dayKey(now || new Date());
  var stateReview = lifeApi.review(journal, anchor, period, now);
  var trend = trendsApi.periodTrend(journal, anchor, period);
  var stateRows = Array.isArray(stateReview.rows) ? stateReview.rows : [];
  var trendDays = trend && Array.isArray(trend.days) ? trend.days : [];
  var rowsByDay = Object.create(null);
  var validDays = [];
  var totals = { meals: 0, water: 0, sleep: 0, sport: 0, waterDays: 0, sleepDays: 0, sportDays: 0, cookingDays: 0 };
  var planCount = 0;
  var completed = 0;
  var i;
  var row;
  var item;
  var health;
  var healthMetrics;
  stateRows.forEach(function (stateRow) {
    if (!stateRow || !stateRow.day || stateRow.day > today) { return; }
    rowsByDay[stateRow.day] = { day: stateRow.day, mood: stateRow.mood, energy: stateRow.energy,
      note: stateRow.note || '', meals: 0, water: 0, sleep: 0, sport: 0, habits: 0 };
  });
  trendDays.forEach(function (trendRow) {
    if (!trendRow || !trendRow.day || trendRow.day > today) { return; }
    validDays.push(trendRow);
    item = rowsByDay[trendRow.day] || { day: trendRow.day, mood: null, energy: null, note: '', meals: 0, water: 0, sleep: 0, sport: 0, habits: 0 };
    item.meals = numberValue(trendRow.mealsCooked);
    item.water = numberValue(trendRow.water);
    item.sleep = numberValue(trendRow.sleep);
    item.sport = numberValue(trendRow.exercise);
    item.habits = habitDoneByDay(journal, trendRow.day, today);
    rowsByDay[trendRow.day] = item;
    totals.meals += item.meals;
    totals.water += item.water;
    totals.sleep += item.sleep;
    totals.sport += item.sport;
    planCount += numberValue(trendRow.planCount);
    completed += numberValue(trendRow.completed);
    if (item.water > 0) { totals.waterDays += 1; }
    if (item.sleep > 0) { totals.sleepDays += 1; }
    if (item.sport > 0) { totals.sportDays += 1; }
    if (item.meals > 0) { totals.cookingDays += 1; }
  });
  stateRows.forEach(function (stateRow) {
    if (!stateRow || !stateRow.day || stateRow.day > today || rowsByDay[stateRow.day]) { return; }
    rowsByDay[stateRow.day] = { day: stateRow.day, mood: stateRow.mood, energy: stateRow.energy,
      note: stateRow.note || '', meals: 0, water: 0, sleep: 0, sport: 0, habits: habitDoneByDay(journal, stateRow.day, today) };
  });
  for (i = 0; i < validDays.length; i += 1) {
    row = validDays[i];
    item = rowsByDay[row.day];
    item.hasHealth = item.meals > 0 || item.water > 0 || item.sleep > 0 || item.sport > 0;
    item.hasContent = !!item.note || item.mood !== null && item.mood !== undefined || item.energy !== null && item.energy !== undefined || item.hasHealth || item.habits > 0;
    item.mealsText = item.meals + ' 餐';
    item.waterText = item.water + ' mL';
    item.sleepText = durationText(item.sleep);
    item.sportText = item.sport + ' 分钟';
  }
  var rows = Object.keys(rowsByDay).map(function (day) { return rowsByDay[day]; }).filter(function (value) { return value.hasContent; })
    .sort(function (a, b) { return b.day.localeCompare(a.day); });
  health = {
    meals: { value: totals.meals, valueText: totals.meals + ' 餐', detail: totals.cookingDays + ' 天有记录' },
    water: { value: totals.water, valueText: totals.water + ' mL', detail: totals.waterDays + ' 天有记录' },
    sleep: { value: totals.sleep, valueText: durationText(totals.sleep), detail: totals.sleepDays + ' 天有记录' },
    sport: { value: totals.sport, valueText: totals.sport + ' 分钟', detail: totals.sportDays + ' 天有记录' }
  };
  healthMetrics = [
    { key: 'meals', label: '自炊', value: health.meals.value, valueText: health.meals.valueText, detail: health.meals.detail },
    { key: 'water', label: '饮水', value: health.water.value, valueText: health.water.valueText, detail: health.water.detail },
    { key: 'sleep', label: '睡眠', value: health.sleep.value, valueText: health.sleep.valueText, detail: health.sleep.detail },
    { key: 'sport', label: '运动', value: health.sport.value, valueText: health.sport.valueText, detail: health.sport.detail }
  ];
  return {
    rows: rows, stateDays: stateReview.stateDays, mood: stateReview.mood, energy: stateReview.energy, habits: stateReview.habits,
    health: health, healthMetrics: healthMetrics,
    trend: { days: validDays, totals: { planCount: planCount, completed: completed, water: totals.water, exercise: totals.sport,
      sleepDays: totals.sleepDays, averageSleep: totals.sleepDays ? Math.round(totals.sleep / totals.sleepDays) : 0 },
      mealsCooked: totals.meals, cookingDays: totals.cookingDays }
  };
}

Page({
  data: {
    screen: 'daily', period: 'week', day: '', today: '', monthLabel: '', calendarDays: [],
    tasks: [], state: null, review: null, moodLabels: MOOD_LABELS, energyLabels: ENERGY_LABELS,
    weekdays: [], scores: [1, 2, 3, 4, 5], error: '', notice: '', busy: false,
    mood: 0, energy: 0, note: '', title: '', kind: 'plan', startDay: '', endDay: '', selectedDays: [], editingSeriesId: '',
    formTitle: '', removeTitle: ''
  },

  onLoad: function (options) {
    var today = journalApi.dayKey(new Date());
    var day = options && options.day && lifeApi.supportedDay(options.day) ? options.day : today;
    this._expected = ''; this._occurrencesExpected = ''; this._editingId = ''; this._base = ''; this._journal = null; this._timer = -1;
    this.setData({ day: day, today: today, weekdays: WEEK_LABELS.map(function (label, index) { return { value: index + 1, label: label }; }) });
  },

  onShow: function () {
    this.getTabBar && this.getTabBar() && this.getTabBar().setData({ selected: 0 }); this.refresh();
    this.stopClock(); var page = this; this._timer = setInterval(function () {
      if (!page.data.error && page._journal) { page.render(); }
    }, 60000);
  },
  onHide: function () { this.stopClock(); },
  onUnload: function () { this.stopClock(); },
  stopClock: function () { if (this._timer >= 0) { clearInterval(this._timer); this._timer = -1; } },

  refresh: function () {
    var result = state.readJournal();
    if (!result || result.error || !result.journal) {
      this.setData({ error: result && result.error ? result.error.message : '本机生活记录读取失败，请重试' }); return;
    }
    this._journal = result.journal; this.render();
  },

  render: function () {
    if (!this._journal) { return; }
    var page = this; var day = this.data.day; var now = new Date(); var today = journalApi.dayKey(now);
    var days = lifeApi.periodDays(day, this.data.period);
    var calendar = days.map(function (value) {
      return { key: value, day: value, number: String(Number(value.slice(8, 10))), selected: value === day, today: value === today,
        future: value > today, hasContent: dayHasContent(page._journal, value), mood: scoreLabel((lifeApi.stateFor(page._journal, value) || {}).mood, MOOD_LABELS) };
    });
    if (this.data.period === 'month') {
      var offset = lifeApi.weekday(days[0]) - 1;
      for (var i = 0; i < offset; i += 1) { calendar.unshift({ day: '', key: 'blank-' + i }); }
      while (calendar.length % 7) { calendar.push({ day: '', key: 'blank-tail-' + calendar.length }); }
    }
    var currentState = lifeApi.stateFor(this._journal, day) || null;
    var tasks = lifeApi.tasksForDay(this._journal, day).map(function (task) {
      task.canChange = day <= today; task.canSkip = !!task.seriesId && task.status === 'pending' && day <= today;
      task.canRestore = task.status !== 'pending' && day <= today; task.statusClass = 'status-' + task.status;
      task.isSeries = !!task.seriesId; return task;
    });
    var review = reviewView(this._journal, day, this.data.period, now);
    var stats = this.data.period === 'month' ? (Number(day.slice(5, 7)) + ' 月') :
      days.length ? (days[0] + ' – ' + days[days.length - 1].slice(5)) : day;
    this.setData({ today: today, monthLabel: stats, calendarDays: calendar, tasks: tasks, state: currentState, review: review, error: '' });
  },

  switchPeriod: function (event) { this.setData({ period: event.currentTarget.dataset.period }); this.render(); },
  previousPeriod: function () { this.shiftPeriod(-1); },
  nextPeriod: function () { this.shiftPeriod(1); },
  shiftPeriod: function (amount) {
    var next = lifeApi.nextPeriod(this.data.day, this.data.period, amount);
    if (lifeApi.supportedDay(next)) { this.setData({ day: next }); this.render(); }
  },
  selectDay: function (event) {
    var day = event.currentTarget.dataset.day;
    if (day && lifeApi.supportedDay(day)) { this.setData({ day: day, screen: 'daily', notice: '' }); this.render(); }
  },
  openPlans: function () { this.setData({ screen: 'plans', notice: '' }); this.render(); },
  openDaily: function () { this.setData({ screen: 'daily', notice: '' }); this.render(); },
  openReview: function () { this.setData({ screen: 'review', notice: '' }); this.render(); },
  openReminders: function () { wx.navigateTo({ url: '/pages/reminders/index', fail: function () { toast('提醒页尚未登记路由，请稍后再试'); } }); },

  openStateForm: function () {
    if (this.data.day > this.data.today) { toast('未来日期可以安排计划，不能记录当天状态'); return; }
    var row = lifeApi.stateFor(this._journal, this.data.day);
    this._editingId = this.data.day; this._expected = lifeApi.snapshot(row);
    this.setData({ screen: 'state-form', formTitle: row ? '修改当天状态' : '记下当天状态',
      mood: row ? row.mood || 0 : 0, energy: row ? row.energy || 0 : 0, note: row ? row.note : '', notice: '' });
    this.setFormBase();
  },
  chooseScore: function (event) {
    var field = event.currentTarget.dataset.field; var next = {}; next[field] = Number(event.currentTarget.dataset.value); this.setData(next);
  },
  clearScore: function (event) { var next = {}; next[event.currentTarget.dataset.field] = 0; this.setData(next); },
  inputNote: function (event) { this.setData({ note: event.detail.value }); },

  openSeriesForm: function (event) {
    var id = event && event.currentTarget && event.currentTarget.dataset.id || '';
    var row = id ? (this._journal.life.series || []).filter(function (item) { return item.id === id; })[0] : null;
    if (id && !row) { toast('重复规则已变化，请刷新后重试'); return; }
    var selected = row ? row.weekdays.slice() : [lifeApi.weekday(this.data.day)];
    this._editingId = row ? row.id : journalApi.uniqueId(); this._expected = lifeApi.snapshot(row);
    this._occurrencesExpected = row ? lifeApi.seriesOccurrencesSnapshot(this._journal, row.id) : '[]';
    this.setData({ screen: 'series-form', formTitle: row ? '编辑整个重复规则' : '新增重复计划',
      title: row ? row.title : '', kind: row ? row.kind : 'plan', startDay: row ? row.startDay : this.data.day,
      endDay: row ? row.endDay : '', selectedDays: selected, editingSeriesId: row ? row.id : '', notice: '' });
    this.setData({ weekdays: this.data.weekdays.map(function (item) {
      return { value: item.value, label: item.label, selected: selected.indexOf(item.value) >= 0 };
    }) });
    this.setFormBase();
  },
  inputTitle: function (event) { this.setData({ title: event.detail.value }); },
  chooseKind: function (event) { this.setData({ kind: event.currentTarget.dataset.kind }); },
  changeDate: function (event) {
    var field = event.currentTarget.dataset.field; var next = {};
    next[field] = event.detail.value; this.setData(next);
  },
  clearEndDay: function () { this.setData({ endDay: '' }); },
  toggleWeekday: function (event) {
    var value = Number(event.currentTarget.dataset.value); var days = this.data.selectedDays.slice(); var index = days.indexOf(value);
    if (index < 0) { days.push(value); } else { days.splice(index, 1); }
    days.sort(function (a, b) { return a - b; });
    this.setData({ selectedDays: days, weekdays: this.data.weekdays.map(function (item) {
      return { value: item.value, label: item.label, selected: days.indexOf(item.value) >= 0 };
    }) });
  },
  setFormBase: function () { this._base = JSON.stringify([this.data.screen, this.data.day, this.data.mood, this.data.energy, this.data.note, this.data.title, this.data.kind, this.data.startDay, this.data.endDay, this.data.selectedDays]); },
  isDirty: function () { return this.data.screen === 'state-form' || this.data.screen === 'series-form' ? this._base !== JSON.stringify([this.data.screen, this.data.day, this.data.mood, this.data.energy, this.data.note, this.data.title, this.data.kind, this.data.startDay, this.data.endDay, this.data.selectedDays]) : false; },
  cancelForm: function () {
    var page = this; var finish = function () { page.setData({ screen: page.data.screen === 'state-form' ? 'daily' : 'plans', notice: '' }); page.render(); };
    if (!this.isDirty()) { finish(); return; }
    wx.showModal({ title: '放弃未保存的内容？', content: '已保存的生活记录不会改变。', confirmText: '继续填写', cancelText: '放弃草稿',
      success: function (result) { if (!result.confirm) { finish(); } } });
  },
  saveState: function () {
    var page = this; var now = new Date(); var row = { id: this.data.day, day: this.data.day,
      mood: this.data.mood || null, energy: this.data.energy || null, note: String(this.data.note || '').trim() };
    if (this.data.busy) { return; } this.setData({ busy: true });
    var result = lifeApi.commit(function (journal) { lifeApi.saveState(journal, row, page._expected, now); });
    this.setData({ busy: false });
    if (!result.ok) { this.setData({ notice: result.error.message || '未能保存，原记录已保留；请重试' }); return; }
    this._journal = result.journal; this.setData({ screen: 'daily', notice: '已保存当天状态' }); this.render();
  },
  deleteState: function () {
    var page = this; var day = this.data.day; var expected = this._expected;
    wx.showModal({ title: '删除当天状态？', content: '只删除心情、精力和短记，计划及健康记录会保留。', confirmText: '删除', confirmColor: '#9c3d2b',
      success: function (modal) { if (!modal.confirm) { return; }
        var result = lifeApi.commit(function (journal) { lifeApi.deleteState(journal, day, expected, new Date()); });
        if (!result.ok) { page.setData({ notice: result.error.message }); return; }
        page._journal = result.journal; page.setData({ screen: 'daily', notice: '已删除当天状态' }); page.render();
      } });
  },

  changeTask: function (event) {
    var key = event.currentTarget.dataset.key; var status = event.currentTarget.dataset.status;
    var task = this.data.tasks.filter(function (row) { return row.key === key; })[0];
    if (!task) { toast('事项已变化，请刷新后重试'); return; }
    if (this.data.day > this.data.today) { toast('未来事项只能查看，不能提前完成或跳过'); return; }
    var result = lifeApi.commit(function (journal) { lifeApi.changeTask(journal, task, status, new Date()); });
    if (!result.ok) { this.setData({ notice: result.error.message || '事项未保存，请刷新后重试' }); return; }
    this._journal = result.journal; this.setData({ notice: status === 'done' ? '已完成这一次' : status === 'skipped' ? '已跳过这一次' : '已恢复为待办' }); this.render();
  },
  deleteSeries: function (event) {
    var id = event.currentTarget.dataset.id; var rule = (this._journal.life.series || []).filter(function (row) { return row.id === id; })[0];
    if (!rule) { toast('重复规则已变化，请刷新后重试'); return; }
    var page = this; var expected = lifeApi.snapshot(rule); var occurrences = lifeApi.seriesOccurrencesSnapshot(this._journal, id);
    var count = JSON.parse(occurrences).length;
    wx.showModal({ title: '删除整个重复规则？', content: '将一并删除 ' + count + ' 条完成或跳过记录；独立计划不会变化。', confirmText: '删除规则', confirmColor: '#9c3d2b',
      success: function (modal) { if (!modal.confirm) { return; }
        var result = lifeApi.commit(function (journal) { lifeApi.deleteSeries(journal, id, expected, occurrences); });
        if (!result.ok) { page.setData({ notice: result.error.message }); return; }
        page._journal = result.journal; page.setData({ notice: '已删除重复规则', screen: 'plans' }); page.render();
      } });
  },
  saveSeries: function () {
    var page = this; var row = { id: this._editingId, title: this.data.title, kind: this.data.kind,
      startDay: this.data.startDay, endDay: this.data.endDay || '', weekdays: this.data.selectedDays.slice() };
    if (this.data.busy) { return; } this.setData({ busy: true });
    var result = lifeApi.commit(function (journal) { lifeApi.saveSeries(journal, row, page._expected); });
    this.setData({ busy: false });
    if (!result.ok) { this.setData({ notice: result.error.message || '保存失败，填写仍保留' }); return; }
    this._journal = result.journal; this.setData({ screen: 'plans', day: this.data.startDay, notice: '已保存重复规则' }); this.render();
  },
  openDayHistory: function (event) {
    var day = event.currentTarget.dataset.day; if (!day || day > this.data.today) { return; }
    wx.navigateTo({ url: '/pages/history/index?day=' + encodeURIComponent(day), fail: function () { toast('暂时无法打开当天记录'); } });
  }
});
