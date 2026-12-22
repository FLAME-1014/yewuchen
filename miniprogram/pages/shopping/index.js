var state = require('../../utils/state');
var journalApi = require('../../utils/journal');
var shoppingApi = require('../../utils/shopping');
var cookingApi = require('../../utils/cooking');
var catalogApi = require('../../utils/catalog');
var shareApi = require('../../utils/share');

function toast(message) {
  wx.showToast({ title: message || '本机记录读取失败', icon: 'none' });
}

function indexOfMeal(journal, mealId) {
  var meals = journal && Array.isArray(journal.meals) ? journal.meals : [];
  var i;
  for (i = 0; i < meals.length; i += 1) {
    if (meals[i] && meals[i].id === mealId) { return i; }
  }
  return -1;
}

function itemView(item, boughtKeys) {
  var bought = boughtKeys.indexOf(item.key) >= 0;
  var quantity = Number(item.quantity);
  return {
    key: item.key,
    name: item.name,
    unit: item.unit,
    quantity: isFinite(quantity) ? quantity : null,
    quantityText: isFinite(quantity) ? String(quantity) : String(item.quantity || ''),
    bought: bought
  };
}

Page({
  data: {
    hasMeal: false, mealId: '', phase: '', phaseTip: '', boughtText: '已买 0 / 0',
    progressWidth: '0%', sources: [], pending: [], bought: [], notes: [],
    boughtOpen: false, mainLabel: '暂无采购清单', mainDisabled: true,
    canShare: false, shareError: '', sharedView: false, readError: ''
  },

  onLoad: function (options) {
    this._incomingShared = shareApi.readShoppingShare(options && options.shared);
    this._incomingSharedInvalid = !!(options && options.shared && !this._incomingShared);
  },

  onShow: function () {
    var tab = this.getTabBar && this.getTabBar();
    if (tab && tab.setData) { tab.setData({ selected: 2 }); }
    if (this._incomingShared) { this.showSharedList(this._incomingShared); return; }
    if (this._incomingSharedInvalid) {
      this.setData({ hasMeal: false, sharedView: true, pending: [], bought: [], sources: [], notes: [],
        readError: '分享清单格式无效或内容不完整；没有写入本机记录。', mainLabel: '返回我的采购清单', mainDisabled: false });
      return;
    }
    this.refresh();
  },

  onHide: function () {
    if (this.data.sharedView) {
      this._incomingShared = null;
      this._incomingSharedInvalid = false;
      this._sharePayload = null;
      this.setData({ sharedView: false });
    }
  },

  showSharedList: function (shared) {
    this._sharePayload = null;
    this.setData({ sharedView: true, hasMeal: true, mealId: '', phase: 'shared',
      phaseTip: '这是朋友分享的待买清单，仅供查看；不会写入你的本机记录。',
      boughtText: '分享清单 · ' + shared.items.length + ' 项', progressWidth: '0%',
      sources: shared.sources, pending: shared.items.map(function (item, index) {
        return { key: 'shared-' + index, name: item.name, unit: item.unit,
          quantityText: String(item.quantity), bought: false };
      }), bought: [], notes: shared.notes, boughtOpen: false,
      mainLabel: '返回我的采购清单', mainDisabled: false, canShare: false, shareError: '', readError: '' });
  },

  refresh: function () {
    var result;
    var journal;
    var meal;
    var catalog;
    var items;
    var keys;
    var sources = [];
    var notes = [];
    var selections;
    var i;
    var recipe;
    var selection;
    var all;
    var pending = [];
    var bought = [];
    var percent;
    var label;
    var disabled;
    try {
      result = state.readJournal();
      if (!result || result.error || !result.journal) { toast(result && result.error ? result.error.message : '本机记录读取失败'); return; }
      journal = result.journal;
      meal = cookingApi.resumeMeal(journal, journalApi.dayKey(new Date()));
      if (!meal) {
        this._sharePayload = null;
        this.setData({ hasMeal: false, mealId: '', phase: '', sources: [], pending: [], bought: [], notes: [],
          boughtText: '已买 0 / 0', progressWidth: '0%', mainLabel: '暂无采购清单', mainDisabled: true, phaseTip: '',
          canShare: false, shareError: '', sharedView: false, readError: '' });
        return;
      }
      catalog = catalogApi.loadCatalog();
      items = Array.isArray(meal.items) ? meal.items : [];
      keys = Array.isArray(meal.bought) ? meal.bought : [];
      all = items.length;
      for (i = 0; i < items.length; i += 1) {
        if (keys.indexOf(items[i].key) >= 0) { bought.push(itemView(items[i], keys)); }
        else { pending.push(itemView(items[i], keys)); }
      }
      selections = Array.isArray(meal.selections) ? meal.selections : [];
      if (!selections.length && Array.isArray(meal.cards)) {
        selections = meal.cards.map(function (card) { return { recipeId: card.id, servings: 1 }; });
      }
      for (i = 0; i < selections.length; i += 1) {
        selection = selections[i] || {};
        recipe = catalogApi.findRecipe(selection.recipeId, catalog);
        sources.push({
          id: selection.recipeId || String(i),
          name: recipe ? recipe.name : (meal.cards && meal.cards[i] ? meal.cards[i].name : '本餐菜谱'),
          servingsText: '本餐 ' + (selection.servings || 1) + ' 人份 · 原方 ' + (recipe && recipe.servings ? recipe.servings : 1) + ' 人份'
        });
        if (recipe && Array.isArray(recipe.ingredientNotes)) {
          recipe.ingredientNotes.forEach(function (note) {
            if (note && notes.indexOf(note) < 0) { notes.push(note); }
          });
        }
      }
      if (!sources.length && Array.isArray(meal.cards)) {
        meal.cards.forEach(function (card) { sources.push({ id: card.id, name: card.name, servingsText: '本餐菜谱' }); });
      }
      percent = all ? Math.round(bought.length * 100 / all) : 0;
      label = meal.phase === 'cook' ? '继续烹饪' : meal.phase === 'done' ? '查看本餐' : pending.length ? '先把食材买齐' : '开始做';
      disabled = meal.phase === 'list' && pending.length > 0;
      var sharePayload = null;
      var shareError = '';
      if (meal.phase === 'list' && pending.length) {
        try { sharePayload = shareApi.shoppingShare(pending, sources, notes); }
        catch (error) { shareError = error && error.message ? error.message : '待买清单暂时无法分享'; }
      }
      this._sharePayload = sharePayload;
      this.setData({
        hasMeal: true, mealId: meal.id, phase: meal.phase,
        phaseTip: meal.phase === 'cook' ? '正在烹饪，采购清单只读。' : meal.phase === 'done' ? '本餐已完成，采购清单只读。' : '',
        boughtText: '已买 ' + bought.length + ' / ' + all, progressWidth: percent + '%',
        sources: sources, pending: pending, bought: bought, notes: notes,
        mainLabel: label, mainDisabled: disabled, canShare: !!sharePayload, shareError: shareError,
        sharedView: false, readError: ''
      });
    } catch (error) {
      var message = error && error.message ? error.message : '采购清单读取失败';
      this.setData({ readError: message + '；当前列表已保留，重新打开采购页可重试。', mainDisabled: true, canShare: false });
      toast(message);
    }
  },

  toggleItem: function (event) {
    if (this.data.sharedView) { return; }
    if (!event || !event.currentTarget || !event.currentTarget.dataset) { return; }
    var key = event.currentTarget.dataset.key;
    var mealId = this.data.mealId;
    var result;
    if (this.data.phase !== 'list') { toast('烹饪中或已完成，采购清单只读'); return; }
    result = state.updateJournal(function (journal) {
      var index = indexOfMeal(journal, mealId);
      if (index < 0) { throw new Error('本餐记录已不存在'); }
      journal.meals[index].bought = shoppingApi.toggleKey(journal.meals[index].bought || [], key);
      return journal;
    });
    if (!result || !result.ok) { toast(result && result.error ? result.error.message : '保存失败，可重试'); return; }
    this.refresh();
  },

  toggleBought: function () { this.setData({ boughtOpen: !this.data.boughtOpen }); },

  buyAll: function () {
    if (this.data.sharedView || this.data.phase !== 'list') { return; }
    var mealId = this.data.mealId;
    var result = state.updateJournal(function (journal) {
      var index = indexOfMeal(journal, mealId);
      var meal;
      var keys;
      var i;
      if (index < 0) { throw new Error('本餐记录已不存在'); }
      meal = journal.meals[index];
      keys = Array.isArray(meal.bought) ? meal.bought.slice() : [];
      for (i = 0; i < (meal.items || []).length; i += 1) {
        if (keys.indexOf(meal.items[i].key) < 0) { keys = shoppingApi.toggleKey(keys, meal.items[i].key); }
      }
      meal.bought = keys;
      return journal;
    });
    if (!result || !result.ok) { toast(result && result.error ? result.error.message : '保存失败，可重试'); return; }
    this.refresh();
  },

  openRecipes: function () {
    wx.switchTab({ url: '/pages/recipes/index', fail: function () { toast('暂时无法打开食谱，请重试'); } });
  },

  openMain: function () {
    var page;
    var mealId = this.data.mealId;
    if (this.data.sharedView) { this.closeShared(); return; }
    if (!mealId || this.data.mainDisabled) { return; }
    if (this.data.phase === 'list') {
      var result = state.updateJournal(function (journal) {
        var index = indexOfMeal(journal, mealId);
        var meal;
        var started;
        if (index < 0) { throw new Error('本餐记录已不存在'); }
        meal = journal.meals[index];
        if (meal.phase === 'list') {
          started = cookingApi.startCooking(meal);
          if (started && typeof started === 'object') { journal.meals[index] = started; }
        }
        return journal;
      });
      if (!result || !result.ok) { toast(result && result.error ? result.error.message : '保存失败，可重试'); return; }
      page = '/pages/cook/index?mealId=' + encodeURIComponent(mealId);
    } else if (this.data.phase === 'cook') {
      page = '/pages/cook/index?mealId=' + encodeURIComponent(mealId);
    } else if (this.data.phase === 'done') {
      page = '/pages/done/index?mealId=' + encodeURIComponent(mealId);
    } else { return; }
    wx.navigateTo({ url: page });
  },

  closeShared: function () {
    this._incomingShared = null;
    this._incomingSharedInvalid = false;
    this._sharePayload = null;
    this.refresh();
  },

  onShareAppMessage: function () {
    return this._sharePayload || { title: '待买清单', path: '/pages/shopping/index' };
  }
});
