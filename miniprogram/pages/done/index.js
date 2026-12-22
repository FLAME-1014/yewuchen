var state = require('../../utils/state');
var cookingApi = require('../../utils/cooking');

function toast(message) { wx.showToast({ title: message || '本机记录读取失败', icon: 'none' }); }

function findMeal(journal, mealId) {
  var meals = journal && Array.isArray(journal.meals) ? journal.meals : [];
  var i;
  for (i = 0; i < meals.length; i += 1) { if (meals[i] && meals[i].id === mealId) { return meals[i]; } }
  return null;
}

function totalSteps(meal) {
  var cards = meal && Array.isArray(meal.cards) ? meal.cards : [];
  return cards.reduce(function (total, card) { return total + (card && Array.isArray(card.steps) ? card.steps.length : 0); }, 0);
}

Page({
  data: { mealId: '', mealName: '本餐', rating: 0, minutes: '', alreadyRecorded: false,
    canComplete: false, notice: '', formError: '', submitting: false },

  onLoad: function (options) { this.setData({ mealId: options && options.mealId ? options.mealId : '' }); },
  onShow: function () { this.refresh(); },

  refresh: function () {
    var result = state.readJournal();
    var meal;
    var log;
    var count;
    var alreadyRecorded;
    var canComplete;
    var notice;
    if (!result || result.error || !result.journal) {
      var readMessage = result && result.error ? result.error.message : '本机记录读取失败';
      this.setData({ canComplete: false, notice: readMessage });
      toast(readMessage); return;
    }
    meal = findMeal(result.journal, this.data.mealId);
    if (!meal) {
      this.setData({ canComplete: false, notice: '本餐记录已不存在，请返回烹饪页重新打开。' });
      toast('本餐记录已不存在'); return;
    }
    log = cookingApi.cookingLogForMeal(result.journal, meal.id);
    count = totalSteps(meal);
    alreadyRecorded = meal.phase === 'done' || !!log;
    canComplete = alreadyRecorded || (meal.phase === 'cook' && count > 0 && meal.step === count - 1);
    notice = alreadyRecorded ? '本餐已记录，再次提交不会新增记录。' :
      canComplete ? '' : '请先回到烹饪页完成全部步骤，再记录本餐。';
    this.setData({ mealName: meal.cards && meal.cards.length ? meal.cards.map(function (card) { return card.name; }).join('、') : '本餐',
      alreadyRecorded: alreadyRecorded, canComplete: canComplete, notice: notice, formError: '',
      rating: log && log.rating !== undefined ? log.rating : 0,
      minutes: log && log.actualMinutes !== undefined ? String(log.actualMinutes) : '' });
  },

  chooseRating: function (event) {
    var rating = Number(event.currentTarget.dataset.rating);
    if (this.data.alreadyRecorded || (rating !== 0 && (rating < 1 || rating > 5 || Math.floor(rating) !== rating))) { return; }
    this.setData({ rating: rating, formError: '' });
  },
  inputMinutes: function (event) {
    if (this.data.alreadyRecorded) { return; }
    this.setData({ minutes: event.detail.value, formError: '' });
  },

  submit: function () {
    var rating = Number(this.data.rating);
    var minutesText = String(this.data.minutes || '').trim();
    var options = {};
    var mealId = this.data.mealId;
    var previous = this.data.alreadyRecorded;
    var actualMinutes;
    var result;
    var message;
    if (this.data.submitting) { return; }
    if (previous) {
      toast('本餐已记录');
      setTimeout(function () { wx.switchTab({ url: '/pages/today/index' }); }, 600);
      return;
    }
    if (!this.data.canComplete) {
      message = this.data.notice || '请先完成全部烹饪步骤，再记录本餐。';
      this.setData({ formError: message }); toast(message); return;
    }
    if (rating !== 0 && (rating < 1 || rating > 5 || Math.floor(rating) !== rating)) {
      message = '评分请选择 1 至 5 星，或选择不评分。';
      this.setData({ formError: message }); toast(message); return;
    }
    actualMinutes = Number(minutesText);
    if (minutesText && (!/^\d+$/.test(minutesText) || !isFinite(actualMinutes) || Math.floor(actualMinutes) !== actualMinutes ||
      actualMinutes < 1 || actualMinutes > 9007199254740991)) {
      message = '实际用时请输入正整数分钟，或留空不记录。';
      this.setData({ formError: message }); toast(message); return;
    }
    if (rating) { options.rating = rating; }
    if (minutesText) { options.actualMinutes = actualMinutes; }
    this.setData({ submitting: true });
    result = state.updateJournal(function (journal) {
      var finishResult = cookingApi.finishMeal(journal, mealId, options);
      if (!finishResult || !finishResult.journal) { throw new Error('本餐无法完成，请重新打开后重试'); }
      return finishResult.journal;
    });
    this.setData({ submitting: false });
    if (!result || !result.ok) {
      message = result && result.error ? result.error.message : '保存失败，可重试';
      this.setData({ formError: message }); toast(message); return;
    }
    this.setData({ alreadyRecorded: true, canComplete: true, notice: '本餐已记录，再次提交不会新增记录。', formError: '' });
    toast('本餐已记录');
    setTimeout(function () { wx.switchTab({ url: '/pages/today/index' }); }, 600);
  },

  returnToCooking: function () {
    wx.navigateBack({ delta: 1, fail: function () { wx.switchTab({ url: '/pages/today/index' }); } });
  }
});
