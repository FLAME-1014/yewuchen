var state = require('../../utils/state');
var journalApi = require('../../utils/journal');
var slots = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' };

function toast(message) { wx.showToast({ title: message || '本机餐次记录操作失败', icon: 'none' }); }
function findById(notes, id) { return notes.filter(function (note) { return note.id === id; })[0] || null; }

Page({
  data: { day: '', slot: '', slotLabel: '', entryId: '', name: '', formError: '', busy: false, editing: false },

  onLoad: function (options) {
    var day = options && options.day ? options.day : journalApi.dayKey(new Date());
    var slot = options && options.slot ? options.slot : '';
    var entryId = options && options.entryId ? options.entryId : '';
    var result;
    var notes;
    var entry = null;
    if (entryId) {
      result = state.readJournal();
      if (result.error) { this.setData({ formError: result.error.message }); toast(result.error.message); return; }
      notes = result.journal.local && Array.isArray(result.journal.local.mealNotes) ? result.journal.local.mealNotes : [];
      entry = findById(notes, entryId);
      if (!entry) { this.setData({ formError: '这条餐次记录已不存在，请返回历史查看。' }); return; }
      day = entry.day;
      slot = entry.slot;
    } else {
      if (!journalApi.validDay(day) || day > journalApi.dayKey(new Date()) || !slots[slot]) {
        this.setData({ formError: '餐次日期或类型无效，请返回今日重新打开。' }); return;
      }
      result = state.readJournal();
      if (result.error) { this.setData({ formError: result.error.message }); toast(result.error.message); return; }
      notes = result.journal.local && Array.isArray(result.journal.local.mealNotes) ? result.journal.local.mealNotes : [];
      entry = notes.filter(function (note) { return note.day === day && note.slot === slot; })[0] || null;
      if (entry) { entryId = entry.id; }
    }
    if (!slots[slot]) { this.setData({ formError: '餐次类型无效，请返回历史重新打开。' }); return; }
    if (journalApi.mealSlotOccupied(result.journal, day, slot, entry && entry.id)) {
      this.setData({ formError: '这餐已有记录，请返回历史查看；没有创建重复餐次。' }); return;
    }
    this._entryId = entryId || journalApi.uniqueId();
    this._expected = entry ? JSON.stringify(entry) : null;
    this.setData({ day: day, slot: slot, slotLabel: slots[slot], entryId: this._entryId,
      name: entry && entry.name ? entry.name : '', editing: !!entry, formError: '', busy: false });
  },

  inputName: function (event) {
    if (!this.data.busy) { this.setData({ name: event.detail.value, formError: '' }); }
  },

  cancelNote: function () {
    if (this.data.busy) { return; }
    wx.navigateBack({ delta: 1, fail: function () { toast('无法返回上一页，请重试'); } });
  },

  saveNote: function () {
    var page = this;
    var id = this._entryId;
    var day = this.data.day;
    var slot = this.data.slot;
    var name = String(this.data.name || '').trim();
    var expected = this._expected;
    var conflict = '';
    var saved;
    var result;
    if (this.data.busy || !id || !journalApi.validDay(day) || day > journalApi.dayKey(new Date()) || !slots[slot]) { return; }
    this.setData({ busy: true, formError: '' });
    result = state.updateJournal(function (journal) {
      var notes = journal.local.mealNotes || (journal.local.mealNotes = []);
      var current = findById(notes, id);
      var sameSlot = notes.filter(function (note) { return note.day === day && note.slot === slot; })[0];
      var index;
      if (sameSlot && sameSlot.id !== id) {
        conflict = '这餐已由另一条记录更新，请返回后重新打开。';
        throw new Error(conflict);
      }
      if (journalApi.mealSlotOccupied(journal, day, slot, id)) {
        conflict = '这餐已有其他记录，未创建重复餐次；请返回历史查看。';
        throw new Error(conflict);
      }
      if (expected && (!current || JSON.stringify(current) !== expected)) {
        conflict = '这条餐次记录已变化，未覆盖新内容，请返回后重新打开。';
        throw new Error(conflict);
      }
      if (current && (current.day !== day || current.slot !== slot)) {
        conflict = '这条餐次记录位置已变化，未保存，请返回后重新打开。';
        throw new Error(conflict);
      }
      saved = current ? JSON.parse(JSON.stringify(current)) : { id: id, day: day, slot: slot };
      if (name) { saved.name = name; }
      index = current ? notes.indexOf(current) : -1;
      if (index >= 0) { notes[index] = saved; }
      else { notes.push(saved); }
      return journal;
    });
    if (!result || !result.ok) {
      var message = conflict || result && result.error && result.error.message || '保存失败，内容已保留，请重试';
      this.setData({ busy: false, formError: message });
      toast(message);
      return;
    }
    this._expected = JSON.stringify(saved);
    this.setData({ busy: false, editing: true, formError: '' });
    toast(name ? '菜名已保存' : '餐次已记录');
    wx.navigateBack({ delta: 1, fail: function () { page.setData({ busy: false }); } });
  }
});
