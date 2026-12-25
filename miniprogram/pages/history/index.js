var state = require('../../utils/state');
var journalApi = require('../../utils/journal');
var cookingApi = require('../../utils/cooking');
var catalogApi = require('../../utils/catalog');
var mealMedia = require('../../utils/meal-media');

function toast(message) { wx.showToast({ title: message || '本机记录操作失败', icon: 'none' }); }

function mealName(log, journal, catalog) {
  var meals = journal && Array.isArray(journal.meals) ? journal.meals : [];
  var i;
  var recipe;
  if (log.mealId) {
    for (i = meals.length - 1; i >= 0; i -= 1) {
      if (meals[i].id === log.mealId && Array.isArray(meals[i].cards) && meals[i].cards.length) {
        return meals[i].cards.map(function (card) { return card.name; }).join('、');
      }
    }
  }
  if (Array.isArray(log.recipeIds) && log.recipeIds.length) {
    return log.recipeIds.map(function (id) {
      recipe = catalogApi.findRecipe(id, catalog);
      return recipe ? recipe.name : '已保存菜谱';
    }).join('、');
  }
  return '本餐';
}

function slotName(slot) {
  return slot === 'breakfast' ? '早餐' : slot === 'lunch' ? '午餐' : slot === 'dinner' ? '晚餐' : '餐食';
}

function entryText(entry) {
  if (entry.kind === 'water') { return entry.amount + ' mL'; }
  if (entry.kind === 'sleep') { return entry.start + ' — ' + entry.end + ' · ' + (entry.amount / 60).toFixed(1) + ' 小时'; }
  return (entry.label || '运动') + ' · ' + entry.amount + ' 分钟';
}

Page({
  data: {
    day: '', meals: [], waterRows: [], sleepRows: [], sportRows: [],
    formOpen: false, editingId: '', kind: 'water', amount: '250', label: '步行', start: '23:00', end: '07:00'
  },

  onLoad: function (options) {
    var today = journalApi.dayKey(new Date());
    var day = options && options.day ? options.day : today;
    var newKind = options && options.newKind;
    this.setData({ day: journalApi.validDay(day) && day <= today ? day : today });
    if (newKind === 'sleep' || newKind === 'sport') { this.openAdd(newKind); }
  },

  onShow: function () { this.refresh(); },

  refresh: function () {
    var result = state.readJournal();
    var journal;
    var catalog;
    var meals;
    var entries;
    var water = [];
    var sleep = [];
    var sport = [];
    var logs;
    var i;
    var log;
    var day = this.data.day || journalApi.dayKey(new Date());
    if (!result || result.error || !result.journal) { toast(result && result.error ? result.error.message : '本机记录读取失败'); return; }
    journal = result.journal;
    try { catalog = catalogApi.loadCatalog(); } catch (error) { catalog = null; }
    logs = journal.local && Array.isArray(journal.local.cooking) ? journal.local.cooking : [];
    meals = [];
    for (i = 0; i < logs.length; i += 1) {
      log = logs[i];
      if (log.day !== day) { continue; }
      var mealView = { id: log.id, name: log.selfCooked === false ? log.manualMealName : mealName(log, journal, catalog),
        slot: slotName(log.slot), rating: log.rating || 0, ratingText: log.rating ? log.rating + ' 星' : '未评分',
        mealId: log.mealId || '', quick: log.selfCooked === false };
      if (log.photoId) {
        mealView.photoPath = mealMedia.pathFor(log.photoId, log.photoMime);
        mealView.photoUnavailable = !!log.photoUnavailable;
      }
      meals.push(mealView);
    }
    entries = Array.isArray(journal.entries) ? journal.entries : [];
    for (i = 0; i < entries.length; i += 1) {
      if (entries[i].day !== day) { continue; }
      var view = { id: entries[i].id, text: entryText(entries[i]), kind: entries[i].kind };
      if (entries[i].kind === 'water') { water.push(view); }
      else if (entries[i].kind === 'sleep') { sleep.push(view); }
      else if (entries[i].kind === 'sport') { sport.push(view); }
    }
    this.setData({ day: day, meals: meals, waterRows: water, sleepRows: sleep, sportRows: sport });
  },

  openAdd: function (event) {
    var requestedKind = typeof event === 'string' ? event : event && event.currentTarget && event.currentTarget.dataset ? event.currentTarget.dataset.kind : '';
    var kind = ['water', 'sleep', 'sport'].indexOf(requestedKind) >= 0 ? requestedKind : 'water';
    this.setData({ formOpen: true, editingId: '', kind: kind, amount: kind === 'water' ? '250' : '30',
      label: '步行', start: '23:00', end: '07:00' });
  },

  editQuickMeal: function (event) {
    var id = event.currentTarget.dataset.id;
    var day = this.data.day;
    wx.navigateTo({ url: '/pages/quick-meal/index?day=' + encodeURIComponent(day) + '&id=' + encodeURIComponent(id),
      fail: function () { toast('暂时无法打开补记，请重试'); } });
  },

  previewMealPhoto: function (event) {
    var photoPath = event.currentTarget.dataset.path;
    if (photoPath) { wx.previewImage({ urls: [photoPath] }); }
  },

  editEntry: function (event) {
    var id = event.currentTarget.dataset.id;
    var result = state.readJournal();
    var entries;
    var entry = null;
    var i;
    if (!result || result.error || !result.journal) { toast(result && result.error ? result.error.message : '本机记录读取失败'); return; }
    entries = Array.isArray(result.journal.entries) ? result.journal.entries : [];
    for (i = 0; i < entries.length; i += 1) { if (entries[i].id === id) { entry = entries[i]; break; } }
    if (!entry) { toast('这条记录已不存在'); return; }
    this.setData({ formOpen: true, editingId: id, kind: entry.kind, amount: String(entry.amount),
      label: entry.label || '步行', start: entry.start || '23:00', end: entry.end || '07:00' });
  },

  cancelForm: function () { this.setData({ formOpen: false, editingId: '' }); },
  chooseKind: function (event) { this.setData({ kind: event.currentTarget.dataset.kind }); },
  inputField: function (event) { var field = event.currentTarget.dataset.field; var data = {}; data[field] = event.detail.value; this.setData(data); },

  saveEntry: function () {
    var editingId = this.data.editingId;
    var page = this;
    var amountText = String(this.data.amount || '').trim();
    var amount = Number(amountText);
    var entry = { id: editingId || journalApi.uniqueId(), kind: this.data.kind, day: this.data.day,
      amount: amount, label: this.data.kind === 'sport' ? String(this.data.label || '').trim() : '',
      start: this.data.kind === 'sleep' ? this.data.start : '', end: this.data.kind === 'sleep' ? this.data.end : '' };
    var result;
    if (!journalApi.validDay(entry.day) || entry.day > journalApi.dayKey(new Date())) { toast('记录日期无效'); return; }
    if (entry.kind === 'sleep') {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.end) || entry.start === entry.end) {
        toast('请填写不同的入睡与起床时间'); return;
      }
      entry.amount = journalApi.sleepMinutes(entry.day, entry.start, entry.end);
    } else {
      if (!/^\d+$/.test(amountText) || !isFinite(amount) || amount <= 0 || amount > 1000000) { toast('请输入大于 0 的整数'); return; }
      if (entry.kind === 'sport' && !entry.label) { toast('请填写运动类型'); return; }
    }
    if (!entry.id || !isFinite(entry.amount) || Math.floor(entry.amount) !== entry.amount || entry.amount <= 0 ||
      ['water', 'sleep', 'sport'].indexOf(entry.kind) < 0 ||
      (entry.kind === 'sleep' && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(entry.end))) ||
      (entry.kind === 'sport' && !entry.label)) { toast('请核对记录内容'); return; }
    result = state.updateJournal(function (journal) {
      var entries = Array.isArray(journal.entries) ? journal.entries : (journal.entries = []);
      var i;
      if (editingId) {
        for (i = 0; i < entries.length; i += 1) {
          if (entries[i].id === editingId) {
            var copy = JSON.parse(JSON.stringify(entries[i]));
            copy.kind = entry.kind; copy.day = entry.day; copy.amount = entry.amount; copy.label = entry.label; copy.start = entry.start; copy.end = entry.end;
            entries[i] = copy;
            return journal;
          }
        }
        throw new Error('这条记录已不存在，请刷新后重试');
      }
      entries.push(entry);
      return journal;
    });
    if (!result || !result.ok) { toast(result && result.error ? result.error.message : '保存失败，可重试'); return; }
    page.setData({ formOpen: false, editingId: '' });
    page.refresh();
  },

  deleteEntry: function (event) {
    var id = event.currentTarget.dataset.id;
    var page = this;
    wx.showModal({ title: '删除这条记录？', content: '删除后无法恢复。', confirmText: '删除', confirmColor: '#9c3d2b',
      success: function (modal) {
        var result;
        if (!modal.confirm) { return; }
        result = state.updateJournal(function (journal) {
          journal.entries = (journal.entries || []).filter(function (entry) { return entry.id !== id; });
          return journal;
        });
        if (!result || !result.ok) { toast(result && result.error ? result.error.message : '删除失败，可重试'); return; }
        page.refresh();
      }
    });
  }
});
