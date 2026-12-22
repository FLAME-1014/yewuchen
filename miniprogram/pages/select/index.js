var state = require('../../utils/state');
var catalogApi = require('../../utils/catalog');
var journalApi = require('../../utils/journal');
var cooking = require('../../utils/cooking');

function notify(error, fallback) { wx.showToast({ title: error && error.message ? error.message : fallback, icon: 'none' }); }
function findMeal(journal, id) { return journal.meals.filter(function (meal) { return meal.id === id; })[0] || null; }

Page({
  data: { mode: 'pick', day: '', mealId: '', title: '安排这餐', rows: [], selectedCount: 0, empty: true, error: '', canSubmit: false, browseOpen: false, available: [] },
  onLoad: function (options) { this._requestedId = options.mealId || ''; this._day = options.day || journalApi.dayKey(new Date()); this._mode = options.mode === 'plan' ? 'plan' : 'pick'; },
  onShow: function () { this.refresh(); },

  refresh: function () {
    var result = state.readJournal();
    if (result.error) { this.setData({ error: result.error.message, canSubmit: false }); notify(result.error, '本机记录读取失败，请重试'); return; }
    try {
      this._catalog = catalogApi.loadCatalog();
      var meal = this._requestedId ? findMeal(result.journal, this._requestedId) : null;
      if (this._mode === 'plan' && (!meal || meal.phase !== 'list')) { this.setData({ error: '未找到可调整的餐食安排，请刷新后重试', canSubmit: false }); return; }
      if (!meal && this._mode === 'pick') {
        var drafts = result.journal.meals.filter(function (row) { return row.phase === 'pick' && row.day === this._day; }, this);
        meal = drafts.length ? drafts[drafts.length - 1] : null;
      }
      this._meal = meal; this._journal = result.journal;
      this.buildRows(meal ? meal.selections : []);
      this.setData({ error: '', mealId: meal ? meal.id : '', day: meal ? meal.day : this._day, mode: this._mode, title: this._mode === 'plan' ? '调整这餐' : '安排这餐', browseOpen: false });
    } catch (error) { this.setData({ error: error.message || '选菜资料读取失败', canSubmit: false }); notify(error, '选菜资料读取失败'); }
  },

  buildRows: function (selections) {
    var chosen = selections.map(function (row) {
      var recipe = catalogApi.findRecipe(row.recipeId, this._catalog);
      return { id: row.recipeId, name: recipe ? recipe.name : '已保存菜谱', servings: row.servings };
    }, this);
    var available = this._catalog.recipes.filter(function (recipe) { return !selections.some(function (row) { return row.recipeId === recipe.id; }); }).map(function (recipe) {
      return { id: recipe.id, name: recipe.name, timeMinutes: recipe.timeMinutes, difficultyLabel: { easy: '简单', medium: '适中', hard: '进阶' }[recipe.difficulty] || '家常' };
    });
    this.setData({ rows: chosen, available: available, selectedCount: chosen.length, empty: chosen.length === 0, canSubmit: chosen.length > 0 });
  },

  stepServings: function (event) {
    var id = event.currentTarget.dataset.id; var delta = Number(event.currentTarget.dataset.delta);
    var rows = this.data.rows.map(function (row) {
      if (row.id === id) { return { id: row.id, name: row.name, servings: Math.max(1, Math.min(12, row.servings + delta)) }; }
      return row;
    });
    this.setData({ rows: rows });
  },

  removeRecipe: function (event) {
    var id = event.currentTarget.dataset.id; var rows = this.data.rows.filter(function (row) { return row.id !== id; });
    var available = this.data.available.slice();
    var recipe = catalogApi.findRecipe(id, this._catalog);
    if (recipe) { available.push({ id: recipe.id, name: recipe.name, timeMinutes: recipe.timeMinutes, difficultyLabel: { easy: '简单', medium: '适中', hard: '进阶' }[recipe.difficulty] || '家常' }); }
    this.setData({ rows: rows, available: available, selectedCount: rows.length, empty: !rows.length, canSubmit: rows.length > 0 });
  },

  addRecipe: function (event) {
    if (this.data.rows.length >= 2) { wx.showToast({ title: '一餐最多选 2 道菜，先移出一道再选吧', icon: 'none' }); return; }
    var id = event.currentTarget.dataset.id; var recipe = catalogApi.findRecipe(id, this._catalog);
    if (!recipe) { notify(null, '这道菜暂时没读到，请重试'); return; }
    this.buildRows(this.data.rows.concat([{ recipeId: id, servings: recipe.servings }]));
  },

  toggleBrowse: function () { this.setData({ browseOpen: !this.data.browseOpen }); },
  generate: function () {
    if (!this.data.canSubmit || this.data.error) { return; }
    var page = this; var id = this._meal ? this._meal.id : ''; var mode = this._mode; var day = this.data.day; var catalog = this._catalog;
    var selections = this.data.rows.map(function (row) { return { recipeId: row.id, servings: row.servings }; });
    var result = state.updateJournal(function (journal) {
      var meal = id ? findMeal(journal, id) : null;
      if (id && (!meal || mode === 'plan' && meal.phase !== 'list' || mode === 'pick' && meal.phase !== 'pick')) { throw new Error('这餐已变更，请重新打开后再试'); }
      if (!meal) { meal = cooking.newMeal(day, cooking.slotAt(new Date().getHours())); journal.meals.push(meal); }
      var updated = cooking.applySelections(meal, catalog, selections);
      updated.phase = 'list';
      journal.meals[journal.meals.indexOf(meal)] = updated;
      return journal;
    });
    if (!result.ok) { notify(result.error, '清单未保存，请重试'); return; }
    page._journal = result.journal;
    wx.switchTab({ url: '/pages/shopping/index', fail: function () { notify(null, '清单已保存，暂时无法打开采购页'); } });
  },
  cancel: function () { wx.switchTab({ url: '/pages/recipes/index', fail: function () { notify(null, '暂时无法返回食谱页，请重试'); } }); }
});
