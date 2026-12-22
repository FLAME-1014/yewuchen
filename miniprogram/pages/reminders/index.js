var journalApi = require('../../utils/journal');
var state = require('../../utils/state');
var lifeApi = require('../../utils/life');

var DAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
function toast(message) { wx.showToast({ title: message || '提醒规则操作失败', icon: 'none' }); }
function localToday() { return journalApi.dayKey(new Date()); }
function findRule(journal, id) { return (journal.life.reminders || []).filter(function (rule) { return rule.id === id; })[0]; }

Page({
  data: { screen: 'list', reminders: [], weekdays: [], scores: [], error: '', notice: '', busy: false,
    title: '', kind: 'water', time: '09:00', selectedDays: [], enabled: true,
    formTitle: '', editingReminderId: '', recordKind: '', recordDay: '', amount: '250', label: '步行', start: '23:00', end: '07:00' },

  onLoad: function (options) {
    this._journal = null; this._expected = ''; this._editingId = ''; this._base = ''; this._recordBase = ''; this._recordReminder = null; this._timer = -1;
    this._initialRecordId = options && options.record ? options.record : '';
    this._today = localToday();
    this.setData({ weekdays: DAY_LABELS.map(function (label, index) { return { value: index + 1, label: label, selected: false }; }) });
  },
  onShow: function () { this.refresh(); this.startClock(); if (this._initialRecordId) { var id = this._initialRecordId; this._initialRecordId = ''; this.openRecordForId(id); } },
  onHide: function () { this.stopClock(); },
  onUnload: function () { this.stopClock(); },
  startClock: function () {
    this.stopClock(); var page = this; this._timer = setInterval(function () {
      if (page.data.screen === 'list') { page._today = localToday(); page.refreshView(); }
    }, 60000);
  },
  stopClock: function () { if (this._timer >= 0) { clearInterval(this._timer); this._timer = -1; } },
  refresh: function () {
    var result = state.readJournal();
    if (!result || result.error || !result.journal) { this.setData({ error: result && result.error ? result.error.message : '本机资料读取失败，请重试' }); return; }
    this._journal = result.journal; this.render();
  },
  render: function () {
    if (!this._journal) { return; }
    var now = new Date(); var rows = (this._journal.life.reminders || []).map(function (rule) {
      return lifeApi.reminderView(rule, now);
    }).sort(function (a, b) { return Number(b.due) - Number(a.due) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title); });
    this._today = localToday(); this.setData({ reminders: rows, error: '', today: this._today });
  },
  refreshView: function () {
    if (!this.data.error && this._journal) { this.render(); }
  },
  openNew: function () {
    this._editingId = journalApi.uniqueId(); this._expected = '';
    this.setData({ screen: 'form', formTitle: '新增提醒规则', editingReminderId: '', title: '', kind: 'water', time: '09:00',
      selectedDays: [1, 2, 3, 4, 5, 6, 7], enabled: true, notice: '' });
    this.syncWeekdays(); this.setFormBase();
  },
  openEdit: function (event) {
    var id = event.currentTarget.dataset.id; var rule = findRule(this._journal, id);
    if (!rule) { toast('提醒规则已变化，请重新打开'); return; }
    this._editingId = rule.id; this._expected = lifeApi.reminderVersion(rule);
    this.setData({ screen: 'form', formTitle: '编辑提醒规则', editingReminderId: rule.id, title: rule.title, kind: rule.kind,
      time: lifeApi.timeText(rule), selectedDays: rule.weekdays.slice(), enabled: rule.enabled, notice: '' });
    this.syncWeekdays(); this.setFormBase();
  },
  inputTitle: function (event) { this.setData({ title: event.detail.value }); },
  chooseKind: function (event) { this.setData({ kind: event.currentTarget.dataset.kind }); },
  chooseTime: function (event) { this.setData({ time: event.detail.value }); },
  toggleDay: function (event) {
    var value = Number(event.currentTarget.dataset.value); var days = this.data.selectedDays.slice(); var index = days.indexOf(value);
    if (index < 0) { days.push(value); } else { days.splice(index, 1); }
    days.sort(function (a, b) { return a - b; }); this.setData({ selectedDays: days }); this.syncWeekdays();
  },
  syncWeekdays: function () {
    var days = this.data.selectedDays; this.setData({ weekdays: DAY_LABELS.map(function (label, index) {
      return { value: index + 1, label: label, selected: days.indexOf(index + 1) >= 0 };
    }) });
  },
  toggleEnabled: function (event) { this.setData({ enabled: !!event.detail.value }); },
  setFormBase: function () { this._base = JSON.stringify([this.data.title, this.data.kind, this.data.time, this.data.selectedDays, this.data.enabled]); },
  isDirty: function () { return this.data.screen === 'form' && this._base !== JSON.stringify([this.data.title, this.data.kind, this.data.time, this.data.selectedDays, this.data.enabled]); },
  cancelForm: function () {
    if (this.data.screen === 'record-form') { this.cancelRecord(); return; }
    var page = this; var leave = function () { page.setData({ screen: 'list', notice: '' }); page.render(); };
    if (!this.isDirty()) { leave(); return; }
    wx.showModal({ title: '放弃未保存的规则？', content: '已保存的提醒不会改变。', confirmText: '继续编辑', cancelText: '放弃草稿',
      success: function (result) { if (!result.confirm) { leave(); } } });
  },
  saveRule: function () {
    var page = this; var parsed = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(this.data.time);
    if (!parsed) { this.setData({ notice: '请选择有效的本机时间' }); return; }
    var row = { id: this._editingId, title: this.data.title, kind: this.data.kind, hour: Number(parsed[1]), minute: Number(parsed[2]),
      weekdays: this.data.selectedDays.slice(), enabled: this.data.enabled };
    if (this.data.busy) { return; } this.setData({ busy: true });
    var result = lifeApi.commit(function (journal) { lifeApi.saveReminder(journal, row, page._expected); });
    this.setData({ busy: false });
    if (!result.ok) { this.setData({ notice: result.error.message || '未能保存规则，原规则已保留；请重试' }); return; }
    this._journal = result.journal; this.setData({ screen: 'list', notice: '已保存；只在打开小程序时显示到期状态，不会推送' }); this.render();
  },
  toggleRule: function (event) {
    var id = event.currentTarget.dataset.id; var rule = findRule(this._journal, id);
    if (!rule) { toast('提醒规则已变化，请刷新后重试'); return; }
    var row = JSON.parse(JSON.stringify(rule)); row.enabled = !row.enabled; var page = this;
    var result = lifeApi.commit(function (journal) { lifeApi.saveReminder(journal, row, lifeApi.reminderVersion(rule)); });
    if (!result.ok) { this.setData({ notice: result.error.message }); return; }
    this._journal = result.journal; this.setData({ notice: row.enabled ? '规则已启用；不会推送' : '规则已暂停' }); this.render();
  },
  deleteRule: function (event) {
    var page = this; var id = event.currentTarget.dataset.id; var rule = findRule(this._journal, id);
    if (!rule) { toast('提醒规则已变化，请刷新后重试'); return; }
    var expected = lifeApi.reminderVersion(rule);
    wx.showModal({ title: '删除这条提醒规则？', content: '本机规则及其稍后状态会一并删除。', confirmText: '删除', confirmColor: '#9c3d2b',
      success: function (modal) { if (!modal.confirm) { return; }
        var result = lifeApi.commit(function (journal) { lifeApi.deleteReminder(journal, id, expected); });
        if (!result.ok) { page.setData({ notice: result.error.message }); return; }
        page._journal = result.journal; page.setData({ notice: '已删除提醒规则' }); page.render();
      } });
  },
  respond: function (event) {
    var id = event.currentTarget.dataset.id; var action = event.currentTarget.dataset.action; var rule = findRule(this._journal, id);
    if (!rule) { toast('提醒规则已变化，请刷新后重试'); return; }
    var now = new Date(); var expected = lifeApi.snapshot(rule); var page = this;
    var result = lifeApi.commit(function (journal) { lifeApi.respondReminder(journal, id, expected, action, now); });
    if (!result.ok) { this.setData({ notice: result.error.message }); this.refresh(); return; }
    this._journal = result.journal; this.setData({ notice: action === 'later' ? '已延后 10 分钟；到时打开小程序查看' : '已忽略本次提醒' }); this.render();
  },
  recordReminder: function (event) {
    this.openRecordForId(event.currentTarget.dataset.id);
  },
  openRecordForId: function (id) {
    if (!this._journal) { toast('本机资料读取失败，请重试'); return; }
    var rule = findRule(this._journal, id);
    if (!rule) { toast('提醒规则已变化，请刷新后重试'); return; }
    var now = new Date(); var expected = lifeApi.snapshot(rule);
    if (!lifeApi.dueInPage(rule, now)) { toast('这条提醒目前还未到时间'); this.refresh(); return; }
    if (rule.kind === 'water') {
      var day = localToday(); var entry = { id: journalApi.uniqueId(), kind: 'water', day: day, amount: 250, label: '饮水', start: '', end: '' };
      var quick = lifeApi.commit(function (journal) { lifeApi.saveHealthEntry(journal, entry, { id: id, snapshot: expected, day: day }, now); });
      if (!quick.ok) { this.setData({ notice: quick.error.message }); return; }
      this._journal = quick.journal; this.setData({ notice: '已记录 250 mL；提醒已处理' }); this.render(); return;
    }
    this._recordReminder = { id: id, snapshot: expected, day: localToday() };
    this.setData({ screen: 'record-form', recordKind: rule.kind === 'activity' ? 'sport' : 'sleep', recordDay: localToday(),
      amount: rule.kind === 'activity' ? '30' : '', label: '步行', start: '23:00', end: '07:00', notice: '' });
    this.setRecordFormBase();
  },
  setRecordFormBase: function () { this._recordBase = JSON.stringify([this.data.recordKind, this.data.recordDay, this.data.amount, this.data.label, this.data.start, this.data.end]); },
  isRecordFormDirty: function () { return this._recordBase !== JSON.stringify([this.data.recordKind, this.data.recordDay, this.data.amount, this.data.label, this.data.start, this.data.end]); },
  inputRecord: function (event) { var next = {}; next[event.currentTarget.dataset.field] = event.detail.value; this.setData(next); },
  changeRecordTime: function (event) { var next = {}; next[event.currentTarget.dataset.field] = event.detail.value; this.setData(next); },
  saveRecord: function () {
    var now = new Date(); var kind = this.data.recordKind; var amountText = String(this.data.amount || '').trim(); var amount = Number(amountText);
    var row = { id: journalApi.uniqueId(), kind: kind, day: this.data.recordDay, amount: amount,
      label: kind === 'sport' ? String(this.data.label || '').trim() : '',
      start: kind === 'sleep' ? this.data.start : '', end: kind === 'sleep' ? this.data.end : '' };
    if (kind === 'sleep') {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.end)) { this.setData({ notice: '请填写有效的入睡与起床时间' }); return; }
      row.amount = journalApi.sleepMinutes(row.day, row.start, row.end);
      if (!row.amount) { this.setData({ notice: '入睡和起床时间不能相同' }); return; }
    } else if (!/^\d+$/.test(amountText) || !isFinite(amount) || amount <= 0 || amount > 1000000 || !row.label) {
      this.setData({ notice: '请输入正整数分钟并填写运动类型' }); return;
    }
    if (!this._recordReminder) { this.setData({ notice: '提醒已变化，请返回重新打开' }); return; }
    var page = this; var context = this._recordReminder;
    var result = lifeApi.commit(function (journal) { lifeApi.saveHealthEntry(journal, row, context, now); });
    if (!result.ok) { this.setData({ notice: result.error.message || '记录未保存；填写仍保留，请重试' }); return; }
    this._recordReminder = null; this._recordBase = ''; this._journal = result.journal;
    this.setData({ screen: 'list', notice: '已保存本机记录；提醒已处理' }); this.render();
  },
  cancelRecord: function () {
    var page = this; var leave = function () {
      page._recordReminder = null; page._recordBase = ''; page.setData({ screen: 'list', notice: '' }); page.render();
    };
    if (!this.isRecordFormDirty()) { leave(); return; }
    wx.showModal({ title: '放弃未保存的记录？', content: '已保存的健康记录与提醒状态不会改变。',
      confirmText: '继续填写', cancelText: '放弃草稿', success: function (result) { if (!result.confirm) { leave(); } } });
  }
});
