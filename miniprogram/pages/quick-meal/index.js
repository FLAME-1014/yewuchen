var journalApi = require('../../utils/journal');
var state = require('../../utils/state');
var lifeApi = require('../../utils/life');
var cookingApi = require('../../utils/cooking');
var mealMedia = require('../../utils/meal-media');

var SLOT_LABELS = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' };
var drafts = Object.create(null);

function toast(message) { wx.showToast({ title: message || '补记操作失败，请重试', icon: 'none' }); }
function formKey(day, id) { return day + ':' + (id || 'new'); }
function cleanupExpiredPhoto(photo) {
  if (!photo || !photo.photoId) { return; }
  var latest = state.readJournal();
  if (!latest || latest.error || !latest.journal) { return; }
  mealMedia.cleanupIfUnreferenced(photo.photoId, photo.photoMime, latest.journal);
}
function validSlot(slot) { return Object.prototype.hasOwnProperty.call(SLOT_LABELS, slot); }
function quickForSlot(journal, day, slot) {
  return (journal.local.cooking || []).filter(function (row) {
    return row.day === day && row.slot === slot && row.selfCooked === false;
  })[0];
}
function snapshotState(journal, day) { return lifeApi.snapshot(lifeApi.stateFor(journal, day)); }
function dateLabel(day) { return day.slice(5, 7) + '月' + day.slice(8, 10) + '日'; }

Page({
  data: {
    day: '', dateLabel: '', slot: 'dinner', slotOptions: [], scores: [1, 2, 3, 4, 5], id: '', editing: false, readError: false,
    manualMealName: '', mood: 0, energy: 0, note: '', conflict: '', notice: '', busy: false, undoVisible: false,
    photoId: '', photoMime: '', photoPath: '', photoUnavailable: false, removePhoto: false
  },

  onLoad: function (options) {
    var today = journalApi.dayKey(new Date());
    var requestedDay = options && options.day;
    var day = journalApi.validDay(requestedDay) && requestedDay <= today ? requestedDay : today;
    var requestedId = options && options.id || '';
    var slot = options && validSlot(options.slot) ? options.slot : cookingApi.slotAt(new Date().getHours());
    var read = state.readJournal();
    var row;
    var currentState;
    var key;
    var draft;
    if (read.error) {
      this._readFailed = true;
      this._options = options || {};
      this._id = requestedId;
      this._expectedMeal = '';
      this._expectedState = '';
      this._dirty = false;
      this._draftKey = formKey(day, requestedId);
      this.setData({ day: day, dateLabel: dateLabel(day), slot: slot, readError: true, notice: read.error.message });
      this._journal = null;
      return;
    }
    this._journal = read.journal;
    this._readFailed = false;
    this._options = options || {};
    if (requestedId) {
      row = read.journal.local.cooking.filter(function (item) { return item.id === requestedId && item.selfCooked === false; })[0];
      if (!row) {
        this.setData({ day: day, dateLabel: dateLabel(day), notice: '这条补记已不存在或已变化，请从历史重新打开。' });
        return;
      }
      day = row.day;
      slot = row.slot;
    } else if (validSlot(slot)) {
      row = quickForSlot(read.journal, day, slot);
      if (row) { requestedId = row.id; }
    }
    currentState = lifeApi.stateFor(read.journal, day);
    this._id = requestedId;
    this._expectedMeal = cookingApi.snapshot(row);
    this._expectedState = lifeApi.snapshot(currentState);
    this._dirty = false;
    this._draftKey = formKey(day, requestedId);
    draft = drafts[this._draftKey];
    this.setData({
      day: day, dateLabel: dateLabel(day), slot: slot,
      slotOptions: Object.keys(SLOT_LABELS).map(function (value) { return { value: value, label: SLOT_LABELS[value] }; }),
      id: requestedId, editing: !!row, readError: false, manualMealName: row ? row.manualMealName : '',
      mood: currentState && currentState.mood || 0, energy: currentState && currentState.energy || 0,
      note: currentState && currentState.note || '', photoId: row && row.photoId || '', photoMime: row && row.photoMime || '',
      photoPath: row && row.photoId ? mealMedia.pathFor(row.photoId, row.photoMime) : '',
      photoUnavailable: !!(row && row.photoUnavailable), removePhoto: false
    });
    if (draft) {
      this._expectedMeal = draft.expectedMeal;
      this._expectedState = draft.expectedState;
      this._dirty = true;
      this.setData({ slot: draft.slot, manualMealName: draft.manualMealName, mood: draft.mood,
        energy: draft.energy, note: draft.note, photoId: draft.photoId || '', photoMime: draft.photoMime || '',
        photoPath: draft.photoId ? mealMedia.pathFor(draft.photoId, draft.photoMime) : '',
        photoUnavailable: !!draft.photoUnavailable, removePhoto: !!draft.removePhoto, notice: '已恢复未保存的补记草稿。' });
    }
    this._originalPhotoId = row && row.photoId || '';
    this._originalPhotoMime = row && row.photoMime || '';
    this.refreshConflict();
  },

  onUnload: function () {
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null; }
    if (this._undo) { cleanupExpiredPhoto(this._undo.removed); }
  },

  retryRead: function () {
    var draft = this._dirty ? { slot: this.data.slot, manualMealName: this.data.manualMealName, mood: this.data.mood,
      energy: this.data.energy, note: this.data.note, expectedMeal: this._expectedMeal, expectedState: this._expectedState,
      photoId: this.data.photoId, photoMime: this.data.photoMime, photoUnavailable: this.data.photoUnavailable, removePhoto: this.data.removePhoto,
      baselineUnknown: !!this._readFailed, key: this._draftKey } : null;
    if (draft) { drafts[draft.key] = draft; }
    this.onLoad(this._options || {});
    if (draft && this._journal) {
      var row = this._id ? this._journal.local.cooking.filter(function (item) { return item.id === this._id && item.selfCooked === false; }, this)[0] :
        quickForSlot(this._journal, this.data.day, this.data.slot);
      if (draft.baselineUnknown) {
        if (row) { this._id = row.id; }
        this._expectedMeal = cookingApi.snapshot(row);
        this._expectedState = snapshotState(this._journal, this.data.day);
      } else {
        this._expectedMeal = draft.expectedMeal;
        this._expectedState = draft.expectedState;
      }
      delete drafts[draft.key];
      this._draftKey = formKey(this.data.day, this._id);
      this._dirty = true;
      this.setData({ slot: draft.slot, id: this._id, editing: !!row || !!this._id, manualMealName: draft.manualMealName,
        mood: draft.mood, energy: draft.energy, note: draft.note, photoId: draft.photoId || '', photoMime: draft.photoMime || '',
        photoPath: draft.photoId ? mealMedia.pathFor(draft.photoId, draft.photoMime) : '', photoUnavailable: !!draft.photoUnavailable,
        removePhoto: !!draft.removePhoto, readError: false, notice: '已恢复未保存的补记草稿。' });
      this.refreshConflict();
      this.rememberDraft();
    }
  },

  rememberDraft: function () {
    if (!this._draftKey || !this._dirty) { return; }
    drafts[this._draftKey] = { slot: this.data.slot, manualMealName: this.data.manualMealName,
      mood: this.data.mood, energy: this.data.energy, note: this.data.note,
      photoId: this.data.photoId, photoMime: this.data.photoMime, photoUnavailable: this.data.photoUnavailable, removePhoto: this.data.removePhoto,
      expectedMeal: this._expectedMeal, expectedState: this._expectedState, baselineUnknown: !!this._readFailed };
  },

  refreshConflict: function () {
    if (!this._journal || !validSlot(this.data.slot)) { this.setData({ conflict: '' }); return; }
    var conflict = cookingApi.hasQuickSlotConflict(this._journal, this.data.day, this.data.slot, this._id);
    this.setData({ conflict: conflict ? '这个餐次已有自炊或历史餐食，未覆盖原记录。请选择其他餐次，或查看当天历史。' : '' });
  },

  chooseSlot: function (event) {
    var slot = event.currentTarget.dataset.value;
    if (!validSlot(slot) || this.data.busy) { return; }
    var existing = this._journal && !this._id ? quickForSlot(this._journal, this.data.day, slot) : null;
    var patch = { slot: slot, notice: '' };
    if (existing) {
      this._id = existing.id;
      this._expectedMeal = cookingApi.snapshot(existing);
      this._draftKey = formKey(this.data.day, existing.id);
      patch.id = existing.id;
      patch.editing = true;
      patch.photoId = existing.photoId || ''; patch.photoMime = existing.photoMime || '';
      patch.photoPath = existing.photoId ? mealMedia.pathFor(existing.photoId, existing.photoMime) : '';
      patch.photoUnavailable = !!existing.photoUnavailable; patch.removePhoto = false;
      this._originalPhotoId = existing.photoId || ''; this._originalPhotoMime = existing.photoMime || '';
      if (!this.data.manualMealName) { patch.manualMealName = existing.manualMealName; }
    }
    this._dirty = true;
    this.setData(patch);
    this.refreshConflict();
    this.rememberDraft();
  },

  inputMealName: function (event) {
    this._dirty = true;
    this.setData({ manualMealName: event.detail.value, notice: '' });
    this.rememberDraft();
  },

  chooseScore: function (event) {
    var field = event.currentTarget.dataset.field;
    var value = Number(event.currentTarget.dataset.value);
    if (['mood', 'energy'].indexOf(field) < 0 || value < 1 || value > 5) { return; }
    var next = {}; next[field] = value;
    this._dirty = true;
    this.setData(next);
    this.rememberDraft();
  },

  inputNote: function (event) {
    this._dirty = true;
    this.setData({ note: event.detail.value });
    this.rememberDraft();
  },

  choosePhoto: function () {
    var page = this;
    if (this.data.busy) { return; }
    mealMedia.chooseAndStore().then(function (photo) {
      var priorId = page.data.photoId; var priorMime = page.data.photoMime;
      page._dirty = true;
      page.setData({ photoId: photo.photoId, photoMime: photo.photoMime, photoPath: photo.path, photoUnavailable: false,
        removePhoto: false, notice: '照片已保存在本机；保存补记后与记录关联。' });
      page.rememberDraft();
      if (priorId && priorId !== page._originalPhotoId && priorId !== photo.photoId) {
        mealMedia.cleanupIfUnreferenced(priorId, priorMime, page._journal);
      }
    }).catch(function (error) {
      page.setData({ notice: error && error.message || '选图失败；原照片与表单已保留，可重试。' });
    });
  },

  previewPhoto: function () {
    if (this.data.photoPath && !this.data.photoUnavailable) { wx.previewImage({ urls: [this.data.photoPath] }); }
  },

  removePhoto: function () {
    if (this.data.busy || !this.data.photoId) { return; }
    var photoId = this.data.photoId; var photoMime = this.data.photoMime;
    this._dirty = true;
    this.setData({ photoId: '', photoMime: '', photoPath: '', photoUnavailable: false, removePhoto: true, notice: '保存补记后移除照片；原记录尚未更改。' });
    this.rememberDraft();
    if (photoId !== this._originalPhotoId) { mealMedia.cleanupIfUnreferenced(photoId, photoMime, this._journal); }
  },

  saveQuickMeal: function () {
    if (this.data.busy || this.data.conflict || !this._journal) { return; }
    this.rememberDraft();
    this.setData({ busy: true, notice: '' });
    var result = cookingApi.commitQuickMeal({ id: this._id, day: this.data.day, slot: this.data.slot,
      manualMealName: this.data.manualMealName, mood: this.data.mood, energy: this.data.energy, note: this.data.note,
      expectedMeal: this._expectedMeal, expectedState: this._expectedState, photoId: this.data.photoId, photoMime: this.data.photoMime,
      photoUnavailable: this.data.photoUnavailable, removePhoto: this.data.removePhoto });
    if (!result.ok) {
      this.rememberDraft();
      this.setData({ busy: false, notice: result.error ? result.error.message : '保存失败，表单已保留，可重试。' });
      return;
    }
    var oldPhotoId = this._originalPhotoId;
    var oldPhotoMime = this._originalPhotoMime;
    this._journal = result.journal;
    this._id = result.meal.id;
    this._expectedMeal = cookingApi.snapshot(result.meal);
    this._expectedState = snapshotState(result.journal, this.data.day);
    this._originalPhotoId = result.meal.photoId || '';
    this._originalPhotoMime = result.meal.photoMime || '';
    this.setData({ photoUnavailable: !!result.meal.photoUnavailable, removePhoto: false });
    if (oldPhotoId && oldPhotoId !== result.meal.photoId) { mealMedia.cleanupIfUnreferenced(oldPhotoId, oldPhotoMime, result.journal); }
    this._dirty = false;
    delete drafts[this._draftKey];
    this._draftKey = formKey(this.data.day, this._id);
    this.setData({ id: this._id, editing: true, busy: false, conflict: '', notice: '补记已保存；当天状态按本次填写合并保留。' });
    toast('补记已保存，状态已合并');
  },

  deleteQuickMeal: function () {
    if (this.data.busy || !this._id) { return; }
    var page = this;
    wx.showModal({ title: '删除这条补记？', content: '只删除餐食补记；当天生活状态会保留。删除后 8 秒内可以撤销。',
      confirmText: '删除补记', confirmColor: '#9c3d2b',
      success: function (modal) {
        if (!modal.confirm) { return; }
        page.setData({ busy: true, notice: '' });
        var result = cookingApi.commitDeleteQuickMeal(page._id, page._expectedMeal);
        if (!result.ok) {
          page.setData({ busy: false, notice: result.error ? result.error.message : '删除失败，原记录已保留，可重试。' });
          return;
        }
        page._journal = result.journal;
        page._undo = { removed: result.removed, expectedAfter: result.afterSnapshot, expiresAt: Date.now() + 8000 };
        page._id = '';
        page._expectedMeal = '';
        page._dirty = false;
        delete drafts[page._draftKey];
        page._draftKey = formKey(page.data.day, '');
        page.setData({ id: '', editing: false, manualMealName: '', busy: false, conflict: '', undoVisible: true,
          photoId: '', photoMime: '', photoPath: '', photoUnavailable: false, removePhoto: false,
          notice: '补记已删除，可在 8 秒内撤销。当天状态已保留。' });
        if (page._undoTimer) { clearTimeout(page._undoTimer); }
        page._undoTimer = setTimeout(function () {
          var removed = page._undo && page._undo.removed;
          page._undo = null;
          page._undoTimer = null;
          page.setData({ undoVisible: false });
          cleanupExpiredPhoto(removed);
        }, 8000);
      }
    });
  },

  undoDelete: function () {
    if (!this._undo || Date.now() > this._undo.expiresAt) {
      var expired = this._undo && this._undo.removed;
      this._undo = null;
      this.setData({ undoVisible: false, notice: '撤销时间已过，请从历史核对。' });
      cleanupExpiredPhoto(expired);
      return;
    }
    var result = cookingApi.commitUndoQuickMeal(this._undo.removed, this._undo.expectedAfter);
    if (!result.ok) {
      var conflict = result.error && result.error.code === 'conflict-or-invalid';
      if (conflict) { this._undo = null; this.setData({ undoVisible: false }); }
      this.setData({ notice: result.error ? result.error.message : '撤销失败，请重试。' });
      return;
    }
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null; }
    this._journal = result.journal;
    var restored = this._undo.removed;
    this._undo = null;
    this._id = restored.id;
    this._expectedMeal = cookingApi.snapshot(restored);
    this._expectedState = snapshotState(result.journal, restored.day);
    this._dirty = false;
    this.setData({ id: restored.id, day: restored.day, slot: restored.slot, manualMealName: restored.manualMealName,
      photoId: restored.photoId || '', photoMime: restored.photoMime || '',
      photoPath: restored.photoId ? mealMedia.pathFor(restored.photoId, restored.photoMime) : '',
      photoUnavailable: !!restored.photoUnavailable, removePhoto: false,
      editing: true, undoVisible: false, notice: '已撤销删除，补记已恢复。' });
    toast('已撤销删除');
  },

  cancelForm: function () {
    var page = this;
    if (!this._dirty) { this.leavePage(); return; }
    this.rememberDraft();
    wx.showModal({ title: '离开补记？', content: '未保存的输入会保留为草稿，下次打开可继续编辑。',
      confirmText: '离开并保留', cancelText: '继续编辑',
      success: function (modal) { if (modal.confirm) { page.leavePage(); } }
    });
  },

  leavePage: function () {
    wx.navigateBack({ delta: 1, fail: function () { toast('暂时无法返回，请重试'); } });
  },

  openHistory: function () {
    wx.navigateTo({ url: '/pages/history/index?day=' + encodeURIComponent(this.data.day),
      fail: function () { toast('暂时无法打开当天历史，请重试'); } });
  }
});
