var state = require('../../utils/state');
var cookingApi = require('../../utils/cooking');
var mealMedia = require('../../utils/meal-media');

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
    canComplete: false, notice: '', formError: '', submitting: false, photoId: '', photoMime: '', photoPath: '',
    photoUnavailable: false, removePhoto: false },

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
      minutes: log && log.actualMinutes !== undefined ? String(log.actualMinutes) : '',
      photoId: log && log.photoId || '', photoMime: log && log.photoMime || '',
      photoPath: log && log.photoId ? mealMedia.pathFor(log.photoId, log.photoMime) : '',
      photoUnavailable: !!(log && log.photoUnavailable), removePhoto: false });
    this._originalPhotoId = log && log.photoId || '';
    this._originalPhotoMime = log && log.photoMime || '';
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

  choosePhoto: function () {
    var page = this;
    if (this.data.submitting || this.data.alreadyRecorded) { return; }
    mealMedia.chooseAndStore().then(function (photo) {
      var priorId = page.data.photoId; var priorMime = page.data.photoMime;
      page._photoTouched = true;
      page.setData({ photoId: photo.photoId, photoMime: photo.photoMime, photoPath: photo.path, photoUnavailable: false,
        removePhoto: false, formError: '' });
      if (priorId && priorId !== page._originalPhotoId && priorId !== photo.photoId) {
        var current = state.readJournal();
        if (current && current.journal) { mealMedia.cleanupIfUnreferenced(priorId, priorMime, current.journal); }
      }
    }).catch(function (error) { page.setData({ formError: error && error.message || '选图失败；原照片与表单已保留，可重试。' }); });
  },

  previewPhoto: function () {
    if (this.data.photoPath && !this.data.photoUnavailable) { wx.previewImage({ urls: [this.data.photoPath] }); }
  },

  removePhoto: function () {
    if (this.data.submitting || this.data.alreadyRecorded || !this.data.photoId) { return; }
    var photoId = this.data.photoId; var photoMime = this.data.photoMime;
    this._photoTouched = true;
    this.setData({ photoId: '', photoMime: '', photoPath: '', photoUnavailable: false, removePhoto: true, formError: '' });
    if (photoId !== this._originalPhotoId) {
      var current = state.readJournal();
      if (current && current.journal) { mealMedia.cleanupIfUnreferenced(photoId, photoMime, current.journal); }
    }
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
    if (this._photoTouched) {
      options.photoId = this.data.photoId; options.photoMime = this.data.photoMime; options.photoUnavailable = this.data.photoUnavailable;
      options.removePhoto = this.data.removePhoto;
    }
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
    if (this._photoTouched && this._originalPhotoId && this._originalPhotoId !== this.data.photoId) {
      mealMedia.cleanupIfUnreferenced(this._originalPhotoId, this._originalPhotoMime, result.journal);
    }
    this._originalPhotoId = this.data.photoId; this._originalPhotoMime = this.data.photoMime; this._photoTouched = false;
    this.setData({ alreadyRecorded: true, canComplete: true, notice: '本餐已记录，再次提交不会新增记录。', formError: '' });
    toast('本餐已记录');
    setTimeout(function () { wx.switchTab({ url: '/pages/today/index' }); }, 600);
  },

  returnToCooking: function () {
    wx.navigateBack({ delta: 1, fail: function () { wx.switchTab({ url: '/pages/today/index' }); } });
  }
});
