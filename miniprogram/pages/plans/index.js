var state = require('../../utils/state');
var journalApi = require('../../utils/journal');

function toast(message) { wx.showToast({ title: message || '计划操作失败', icon: 'none' }); }

Page({
  data: { day: '', title: '', plans: [], today: '' },

  onLoad: function (options) {
    var today = journalApi.dayKey(new Date());
    var day = options && options.day ? options.day : today;
    this.setData({ today: today, day: journalApi.validDay(day) ? day : today });
  },

  onShow: function () { this.refresh(); },

  refresh: function () {
    var result = state.readJournal();
    var plans;
    var rows;
    var day = this.data.day || journalApi.dayKey(new Date());
    if (!result || result.error || !result.journal) { toast(result && result.error ? result.error.message : '本机记录读取失败'); return; }
    plans = Array.isArray(result.journal.plans) ? result.journal.plans : [];
    rows = plans.filter(function (plan) { return plan.day === day; }).map(function (plan) {
      return { id: plan.id, day: plan.day, title: plan.title, done: !!plan.done };
    });
    this.setData({ plans: rows, day: day });
  },

  inputTitle: function (event) { this.setData({ title: event.detail.value }); },

  addPlan: function () {
    var title = String(this.data.title || '').trim();
    var plan;
    var result;
    if (!title) { toast('请填写计划标题'); return; }
    if (title.length > 80) { toast('标题请控制在 80 字以内'); return; }
    plan = { id: journalApi.uniqueId(), day: this.data.day, title: title, done: false };
    result = state.updateJournal(function (journal) {
      if (!Array.isArray(journal.plans)) { journal.plans = []; }
      journal.plans.push(plan);
      return journal;
    });
    if (!result || !result.ok) { toast(result && result.error ? result.error.message : '保存失败，可重试'); return; }
    this.setData({ title: '' });
    this.refresh();
  },

  togglePlan: function (event) {
    var id = event.currentTarget.dataset.id;
    var result = state.updateJournal(function (journal) {
      var plans = journal.plans || [];
      var i;
      for (i = 0; i < plans.length; i += 1) {
        if (plans[i].id === id) { plans[i].done = !plans[i].done; break; }
      }
      return journal;
    });
    if (!result || !result.ok) { toast(result && result.error ? result.error.message : '保存失败，可重试'); return; }
    this.refresh();
  },

  deletePlan: function (event) {
    var id = event.currentTarget.dataset.id;
    var page = this;
    var result = state.updateJournal(function (journal) {
      journal.plans = (journal.plans || []).filter(function (plan) { return plan.id !== id; });
      return journal;
    });
    if (!result || !result.ok) { toast(result && result.error ? result.error.message : '删除失败，可重试'); return; }
    page.refresh();
  }
});
