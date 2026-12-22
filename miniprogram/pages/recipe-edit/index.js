var recipeStore = require('../../utils/personal-recipes');
var journal = require('../../utils/journal');

function initialDraft(id) {
  var now = new Date().toISOString();
  return { id: id, name: '', category: '', difficulty: '', mealSlots: [], servings: null, timeMinutes: null,
    ingredients: [{ name: '', quantity: null, unit: '', pending: false, raw: '', reason: '' }], steps: [],
    source: { url: '', site: '', title: '', via: 'manual', publishedAt: null }, photoPath: null, createdAt: now, updatedAt: now };
}
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function wholeNumber(value) { return value === '' ? null : Number(value); }
function slotFlags(values) {
  values = values || [];
  return { breakfast: values.indexOf('breakfast') >= 0, lunch: values.indexOf('lunch') >= 0, dinner: values.indexOf('dinner') >= 0 };
}
function draftSnapshot(draft) {
  return JSON.stringify([draft.name, draft.category, draft.difficulty, draft.mealSlots, draft.servings, draft.timeMinutes,
    draft.ingredients, draft.steps, draft.source, draft.photoPath]);
}

Page({
  data: { draft: null, slotFlags: {}, stepsText: '', isNew: true, busy: false, error: '', loadError: '',
    dirty: false, draftSaved: false, photoBusy: false, photoUnavailable: false, showPrivacy: false, privacyName: '隐私保护指引' },

  onLoad: function (options) {
    var page = this;
    this.originalPhotoPath = '';
    this.resolvePrivacy = null;
    this.pageAlive = true;
    this.photoSequence = 0;
    this.photoPicking = false;
    this.requestedId = options && options.id ? options.id : '';
    if (typeof wx.onNeedPrivacyAuthorization === 'function') {
      wx.onNeedPrivacyAuthorization(function (resolve, eventInfo) {
        if (!page.pageAlive) { resolve({ event: 'disagree' }); return; }
        page.resolvePrivacy = resolve;
        page.setData({ showPrivacy: true, privacyName: eventInfo && eventInfo.privacyContractName ? eventInfo.privacyContractName : '隐私保护指引' });
      });
    }
    this.loadDraft();
  },

  loadDraft: function () {
    var requestedId = this.requestedId;
    if (requestedId && !/^[A-Za-z0-9._-]{6,100}$/.test(requestedId)) {
      this.setData({ loadError: '菜谱地址无效，请返回我的菜谱重新进入。' }); return;
    }
    var existing = requestedId ? recipeStore.getRecipe(requestedId) : { recipe: null, error: null };
    var restored = recipeStore.readDraft(requestedId);
    if (existing.error || restored.error) { this.setData({ loadError: existing.error || restored.error }); return; }
    if (requestedId && !existing.recipe) { this.setData({ loadError: '菜谱已删除或不存在，请返回我的菜谱。原草稿仍保留。' }); return; }
    this.isNewDraft = !requestedId;
    this.recipeId = requestedId || (restored.draft && restored.draft.id ? restored.draft.id : journal.uniqueId());
    this.originalPhotoPath = existing.recipe && existing.recipe.photoPath ? existing.recipe.photoPath : '';
    var base = existing.recipe ? clone(existing.recipe) : initialDraft(this.recipeId);
    var draft = restored.draft || clone(base);
    draft.id = this.recipeId;
    if (!draft.source) { draft.source = { url: '', site: '', title: '', via: 'manual', publishedAt: null }; }
    this.baseSnapshot = draftSnapshot(base);
    this.setData({ draft: draft, slotFlags: slotFlags(draft.mealSlots), stepsText: draft.steps.map(function (step) { return step.text; }).join('\n'),
      isNew: !existing.recipe, loadError: '', error: '', photoUnavailable: false });
    this.persistDraft(draft);
  },

  onUnload: function () {
    this.pageAlive = false;
    this.photoSequence = (this.photoSequence || 0) + 1;
    this.photoPicking = false;
    if (typeof wx.disableAlertBeforeUnload === 'function') { wx.disableAlertBeforeUnload(); }
    if (typeof this.resolvePrivacy === 'function') {
      var resolve = this.resolvePrivacy; this.resolvePrivacy = null;
      resolve({ event: 'disagree' });
    }
  },

  persistDraft: function (draft) {
    var result = recipeStore.saveDraft(this.isNewDraft ? '' : this.recipeId, draft);
    this.setData({ error: result.ok ? '' : result.error, draftSaved: result.ok, dirty: draftSnapshot(draft) !== this.baseSnapshot });
    this.syncLeaveAlert();
    return result.ok;
  },

  syncLeaveAlert: function () {
    if (this.data.dirty && typeof wx.enableAlertBeforeUnload === 'function') {
      wx.enableAlertBeforeUnload({ message: this.data.draftSaved ? '菜谱尚未保存，草稿已留在本机。确定离开？' : '最新修改尚未写入草稿，离开可能丢失。' });
    } else if (typeof wx.disableAlertBeforeUnload === 'function') { wx.disableAlertBeforeUnload(); }
  },

  updateField: function (event) {
    if (!this.data.draft || this.data.busy) { return; }
    var field = event.currentTarget.dataset.field;
    var next = clone(this.data.draft);
    var value = event.detail.value;
    if (field === 'servings' || field === 'timeMinutes') { value = wholeNumber(value); }
    if (field === 'sourceUrl') { next.source.url = value; }
    else if (field === 'stepText') { next.steps = String(value || '').split(/\r?\n/).map(function (line) { return { text: line, section: null }; }); }
    else { next[field] = value; }
    this.setData({ draft: next, stepsText: field === 'stepText' ? value : this.data.stepsText });
    this.persistDraft(next);
  },

  chooseDifficulty: function (event) {
    if (!this.data.draft || this.data.busy) { return; }
    var next = clone(this.data.draft); next.difficulty = event.currentTarget.dataset.value;
    this.setData({ draft: next, slotFlags: slotFlags(next.mealSlots) }); this.persistDraft(next);
  },

  changeSlot: function (event) {
    if (!this.data.draft || this.data.busy) { return; }
    var next = clone(this.data.draft); var slot = event.currentTarget.dataset.value;
    var index = next.mealSlots.indexOf(slot);
    if (index >= 0) { next.mealSlots.splice(index, 1); } else { next.mealSlots.push(slot); }
    this.setData({ draft: next, slotFlags: slotFlags(next.mealSlots) }); this.persistDraft(next);
  },

  updateIngredient: function (event) {
    if (!this.data.draft || this.data.busy) { return; }
    var next = clone(this.data.draft); var index = Number(event.currentTarget.dataset.index);
    var field = event.currentTarget.dataset.field; var row = next.ingredients[index];
    if (!row) { return; }
    var value = event.detail.value;
    if (field === 'quantity') { value = value === '' ? null : Number(value); }
    if (field === 'pending') { row.pending = value.length > 0; if (row.pending) { row.quantity = null; } }
    else { row[field] = value; if (field === 'quantity') { row.pending = false; } }
    this.setData({ draft: next }); this.persistDraft(next);
  },

  addIngredient: function () {
    if (!this.data.draft || this.data.busy) { return; }
    if (this.data.draft.ingredients.length >= 60) { wx.showToast({ title: '配料最多 60 项', icon: 'none' }); return; }
    var next = clone(this.data.draft); next.ingredients.push({ name: '', quantity: null, unit: '', pending: false, raw: '', reason: '' });
    this.setData({ draft: next }); this.persistDraft(next);
  },

  removeIngredient: function (event) {
    if (!this.data.draft || this.data.busy) { return; }
    var next = clone(this.data.draft); var index = Number(event.currentTarget.dataset.index);
    if (next.ingredients.length <= 1) { next.ingredients[0] = { name: '', quantity: null, unit: '', pending: false, raw: '', reason: '' }; }
    else { next.ingredients.splice(index, 1); }
    this.setData({ draft: next }); this.persistDraft(next);
  },

  choosePhoto: function () {
    if (!this.data.draft || this.data.busy || this.photoPicking) { return; }
    if (typeof wx.chooseMedia !== 'function') { this.setData({ error: '当前微信基础库不支持照片选择，请升级后重试。' }); return; }
    if (typeof wx.onNeedPrivacyAuthorization !== 'function') {
      this.setData({ error: '当前基础库缺少隐私授权流程。请升级微信，并在小程序后台完成隐私保护指引配置后再选择照片。' }); return;
    }
    var page = this;
    var sequence = (this.photoSequence || 0) + 1;
    this.photoSequence = sequence;
    this.photoPicking = true;
    this.setData({ photoBusy: true, error: '' });
    function current() { return page.pageAlive && page.photoSequence === sequence && !!page.data.draft; }
    function discard(filePath, fs) {
      if (!filePath || !recipeStore.localPhotoPath(filePath) || !fs || typeof fs.removeSavedFile !== 'function') { return; }
      try { fs.removeSavedFile({ filePath: filePath }); } catch (error) {}
    }
    function failCurrent(message) {
      if (!current()) { return; }
      page.photoPicking = false;
      page.setData({ photoBusy: false, error: message });
    }
    try { wx.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album', 'camera'], sizeType: ['compressed'],
      success: function (result) {
        if (!current()) { return; }
        var file = result && result.tempFiles && result.tempFiles[0];
        if (!file || typeof file.tempFilePath !== 'string' || !file.tempFilePath) { failCurrent('没有取得所选照片，请重试。'); return; }
        if (typeof file.size === 'number' && (file.size < 1 || file.size > recipeStore.PHOTO_LIMIT)) {
          failCurrent('照片须小于等于 5 MiB。'); return;
        }
        if (typeof wx.getFileSystemManager !== 'function') { failCurrent('当前基础库无法保存本机照片，请升级微信后重试。'); return; }
        var fs;
        try { fs = wx.getFileSystemManager(); } catch (error) { failCurrent('当前微信文件系统暂不可用，草稿和已有照片均已保留。'); return; }
        if (!fs || typeof fs.saveFile !== 'function' || typeof fs.readFile !== 'function') {
          failCurrent('当前微信文件系统暂不可用，草稿和已有照片均已保留。'); return;
        }
        try { fs.saveFile({ tempFilePath: file.tempFilePath,
          success: function (saved) {
            var newPath = saved && saved.savedFilePath;
            if (!newPath || !recipeStore.localPhotoPath(newPath)) { discard(newPath, fs); failCurrent('微信没有返回可持续保存的本机照片路径。'); return; }
            if (!current()) { discard(newPath, fs); return; }
            try { fs.readFile({ filePath: newPath,
              success: function (read) {
                var problem = recipeStore.photoError(file.size || (read.data && read.data.byteLength), read.data);
                if (problem) { discard(newPath, fs); failCurrent(problem); return; }
                if (!current()) { discard(newPath, fs); return; }
                var oldPath = page.data.draft.photoPath;
                var next = clone(page.data.draft); next.photoPath = newPath;
                page.setData({ draft: next });
                page.photoPicking = false;
                page.setData({ photoBusy: false });
                if (!page.persistDraft(next)) {
                  discard(newPath, fs); page.setData({ draft: Object.assign({}, page.data.draft, { photoPath: oldPath }) });
                  page.syncLeaveAlert(); return;
                }
                page.setData({ photoUnavailable: false });
                if (oldPath && oldPath !== page.originalPhotoPath && oldPath !== newPath) { discard(oldPath, fs); }
              },
              fail: function () { discard(newPath, fs); failCurrent('照片已选中但无法读取，本机原稿仍保留。'); }
            }); } catch (error) { discard(newPath, fs); failCurrent('照片已选中但无法读取，本机原稿仍保留。'); }
          },
          fail: function () { failCurrent('照片未能保存到本机，现有草稿没有更改。'); }
        }); } catch (error) { failCurrent('照片未能保存到本机，现有草稿没有更改。'); }
      },
      fail: function (error) {
        if (!current()) { return; }
        page.photoPicking = false;
        page.setData({ photoBusy: false });
        if (error && /cancel/i.test(String(error.errMsg || ''))) { return; }
        failCurrent('照片选择未完成。请检查隐私保护指引与微信照片授权后重试。');
      }
    }); } catch (error) { failCurrent('照片选择未能启动，请检查微信相册权限后重试。'); }
  },

  removePhoto: function () {
    if (!this.data.draft || this.data.busy || this.photoPicking || !this.data.draft.photoPath) { return; }
    var oldPath = this.data.draft.photoPath;
    var next = clone(this.data.draft); next.photoPath = null;
    this.setData({ draft: next });
    if (!this.persistDraft(next)) { this.setData({ draft: Object.assign({}, this.data.draft, { photoPath: oldPath }) }); return; }
    this.setData({ photoUnavailable: false });
    if (oldPath !== this.originalPhotoPath && typeof wx.getFileSystemManager === 'function') {
      try { wx.getFileSystemManager().removeSavedFile({ filePath: oldPath }); }
      catch (error) { this.setData({ error: '照片已从草稿移除，但图片文件未能清理。保存菜谱后可再次尝试。' }); }
    }
  },

  photoFailed: function () {
    this.setData({ photoUnavailable: true, error: '照片预览无法读取，可重新选择或移除照片。菜谱文字和原照片路径均已保留。' });
  },

  agreePrivacy: function () {
    if (typeof this.resolvePrivacy === 'function') {
      var resolve = this.resolvePrivacy; this.resolvePrivacy = null;
      this.setData({ showPrivacy: false });
      resolve({ buttonId: 'agree-privacy', event: 'agree' });
      return;
    }
    this.setData({ showPrivacy: false });
  },

  cancelPrivacy: function () {
    var resolve = this.resolvePrivacy;
    this.resolvePrivacy = null;
    this.setData({ showPrivacy: false });
    if (typeof resolve === 'function') { resolve({ event: 'disagree' }); }
  },

  save: function () {
    if (!this.data.draft || this.data.busy || this.photoPicking) { return; }
    var message = recipeStore.validateDraft(this.data.draft);
    if (message) { this.setData({ error: message }); return; }
    var saved = recipeStore.saveRecipe(this.data.draft);
    if (!saved.ok) { this.setData({ error: saved.error }); return; }
    this.baseSnapshot = draftSnapshot(this.data.draft);
    this.setData({ dirty: false });
    this.syncLeaveAlert();
    var removed = recipeStore.removeDraft(this.isNewDraft ? '' : this.recipeId);
    if (saved.previous && saved.previous.photoPath && saved.previous.photoPath !== saved.recipe.photoPath &&
      typeof wx.getFileSystemManager === 'function') {
      try { wx.getFileSystemManager().removeSavedFile({ filePath: saved.previous.photoPath }); } catch (error) {}
    }
    this.originalPhotoPath = saved.recipe.photoPath || '';
    if (!removed.ok) { this.setData({ error: '菜谱已保存；草稿清理失败，返回详情后可重试。' }); return; }
    wx.showToast({ title: '已保存在本机', icon: 'success' });
    this.leaveEditor();
  },

  leaveEditor: function () {
    var page = this;
    var fail = function () { page.syncLeaveAlert(); page.setData({ error: '返回未完成，内容仍保留，请重试。' }); };
    if (getCurrentPages().length > 1) { wx.navigateBack({ fail: fail }); }
    else { wx.redirectTo({ url: '/pages/personal-recipes/index', fail: fail }); }
  },

  cancel: function () {
    if (this.data.busy || this.leaving) { return; }
    if (this.photoPicking) { this.setData({ error: '照片正在处理，请稍候再返回。' }); return; }
    if (!this.data.draft || !this.data.dirty) { this.leaveEditor(); return; }
    var page = this;
    this.leaving = true;
    wx.showModal({ title: '离开菜谱编辑？',
      content: this.data.draftSaved ? '菜谱尚未保存。草稿会留在本机，下次进入可继续编辑。' : '最新修改还没有写入本机草稿。离开前将重试保存，失败时会留在此页。',
      cancelText: '继续编辑', confirmText: '保留草稿',
      success: function (result) {
        page.leaving = false;
        if (!result.confirm) { return; }
        if (!page.data.draftSaved && !page.persistDraft(page.data.draft)) { return; }
        page.leaveEditor();
      },
      fail: function () { page.leaving = false; page.setData({ error: '离开确认未能打开，草稿仍保留，请重试。' }); }
    });
  }
});
