var state = require('../../utils/state');
var catalogApi = require('../../utils/catalog');
var journalApi = require('../../utils/journal');
var journalModel = require('../../utils/journal');
var cooking = require('../../utils/cooking');
var shareApi = require('../../utils/share');

function notify(error, fallback) { wx.showToast({ title: error && error.message ? error.message : fallback, icon: 'none' }); }

function normalizedServings(value, fallback) {
  var next = Number(value);
  var base = Number(fallback);
  if (!Number.isInteger(base) || base < 1) { base = 1; }
  if (!Number.isInteger(next)) { next = base; }
  return Math.max(1, Math.min(12, next));
}

function makeView(recipe, servings, favorite, catalog) {
  var cover = recipe.cover || '';
  if (cover.indexOf('http://') === 0 || cover.indexOf('https://') === 0) { cover = ''; }
  servings = normalizedServings(servings, recipe.servings);
  return {
    id: recipe.id, name: recipe.name, category: recipe.category, timeMinutes: recipe.timeMinutes,
    difficultyLabel: { easy: '简单', medium: '适中', hard: '进阶' }[recipe.difficulty] || '家常',
    baseServings: recipe.servings, servings: servings, cover: cover, favorite: favorite,
    ingredientNotes: Array.isArray(recipe.ingredientNotes) ? recipe.ingredientNotes.slice() : [],
    sourceUrl: recipe.sourceUrl || '', selectable: catalogApi.isActiveRecipe(recipe.id, catalog),
    storageWarning: '',
    ingredients: recipe.ingredients.map(function (item) { return { name: item.name, unit: item.unit, quantity: Math.round(item.quantity * servings / recipe.servings * 100) / 100 }; }),
    steps: recipe.steps.map(function (step, index) { return { number: index + 1, text: step }; }), source: recipe.source || '本地菜谱'
  };
}

Page({
  data: { id: '', recipe: null, error: '' },
  onLoad: function (options) {
    options = options || {};
    this._id = options.id || '';
    var servings = Number(options.servings);
    this._sharedServings = Number.isInteger(servings) && servings >= 1 && servings <= 12 ? servings : 0;
  },
  onShow: function () { this.refresh(); },
  refresh: function () {
    try {
      var catalog = catalogApi.loadCatalog();
      var recipe = catalogApi.findRecipe(this._id, catalog);
      if (!recipe) { this.setData({ recipe: null, error: '这道菜暂时没读到，请返回食谱重试。' }); return; }
      var result = state.readJournal();
      var journal = result && !result.error && result.journal ? result.journal : journalModel.newJournal();
      this._storageWarning = result && result.error ? '本机记录读取失败；离线菜谱仍可浏览和分享，收藏与选菜暂不可用。' : '';
      var servings = this._sharedServings || recipe.servings;
      journal.meals.forEach(function (meal) {
        if (this._sharedServings) { return; }
        if (meal.phase === 'pick') {
          var selected = meal.selections.filter(function (row) { return row.recipeId === recipe.id; })[0];
          if (selected) { servings = selected.servings; }
        }
      }, this);
      this._catalog = catalog; this._recipe = recipe; this._journal = journal;
       var view = makeView(recipe, servings, journal.favorites.indexOf(recipe.id) >= 0, catalog);
      view.storageWarning = this._storageWarning;
      this.setData({ id: recipe.id, error: '', recipe: view });
    } catch (error) { this.setData({ error: error.message || '菜谱读取失败' }); notify(error, '菜谱读取失败'); }
  },
  stepServings: function (event) {
    if (!this.data.recipe || !event || !event.currentTarget || !event.currentTarget.dataset) { return; }
    var delta = Number(event.currentTarget.dataset.delta);
    if (!Number.isInteger(delta) || (delta !== -1 && delta !== 1)) { return; }
    var servings = Math.max(1, Math.min(12, this.data.recipe.servings + delta));
    if (servings !== this.data.recipe.servings) { this.setData({ recipe: makeView(this._recipe, servings, this.data.recipe.favorite, this._catalog) }); }
  },
  toggleFavorite: function () {
    if (!this.data.recipe || !this.data.recipe.selectable) { notify(null, '历史下架菜谱仅供查看，不能收藏'); return; }
    var id = this._id;
    var result = state.updateJournal(function (journal) {
      var index = journal.favorites.indexOf(id);
      if (index < 0) { journal.favorites.push(id); } else { journal.favorites.splice(index, 1); }
      return journal;
    });
    if (!result.ok) { notify(result.error, '收藏未保存，请重试'); return; }
    this._journal = result.journal;
    this.setData({ 'recipe.favorite': result.journal.favorites.indexOf(id) >= 0 });
  },
  selectRecipe: function () {
    if (!this.data.recipe || !this.data.recipe.selectable) { notify(null, '历史下架菜谱仅供查看，不能加入新餐'); return; }
    if (this.data.recipe.storageWarning) { notify(null, this.data.recipe.storageWarning); return; }
    var page = this; var recipe = this._recipe; var servings = this.data.recipe.servings; var day = journalApi.dayKey(new Date()); var mealId = '';
    var current = this._journal.meals.filter(function (meal) { return meal.day === day && meal.phase === 'pick'; });
    current = current.length ? current[current.length - 1] : null;
    if (current && current.selected.indexOf(recipe.id) < 0 && current.selected.length >= 2) { notify(null, '一餐最多选 2 道菜，先移出一道再选吧'); return; }
    var result = state.updateJournal(function (journal) {
      var drafts = journal.meals.filter(function (meal) { return meal.day === day && meal.phase === 'pick'; });
      var meal = drafts[drafts.length - 1];
      if (!meal) { meal = cooking.newMeal(day, cooking.slotAt(new Date().getHours())); journal.meals.push(meal); }
      var selections = meal.selections.map(function (row) { return { recipeId: row.recipeId, servings: row.servings }; });
      var index = meal.selected.indexOf(recipe.id);
      if (index >= 0) { selections[index].servings = servings; }
      else { if (selections.length >= 2) { throw new Error('一餐最多选 2 道菜，先移出一道再选吧'); } selections.push({ recipeId: recipe.id, servings: servings }); }
      var updated = cooking.applySelections(meal, page._catalog, selections); updated.phase = 'pick';
      mealId = meal.id; journal.meals[journal.meals.indexOf(meal)] = updated; return journal;
    });
    if (!result.ok) { notify(result.error, '选菜未保存，请重试'); return; }
    wx.navigateTo({ url: '/pages/select/index?mealId=' + encodeURIComponent(mealId) + '&mode=pick', fail: function () { notify(null, '暂时无法打开选菜页，请重试'); } });
  },
  photoFailed: function () { this.setData({ 'recipe.cover': '' }); },
  onShareAppMessage: function () {
    if (!this._recipe || !catalogApi.isActiveRecipe(this._recipe.id, this._catalog)) {
      return { title: '一人食菜谱', path: '/pages/recipes/index' };
    }
    try {
      return shareApi.recipeShare(this._recipe, this.data.recipe ? this.data.recipe.servings : this._recipe.servings);
    } catch (error) {
      return { title: '一人食菜谱', path: '/pages/recipes/index' };
    }
  },
  goBack: function () { wx.navigateBack({ delta: 1, fail: function () { wx.switchTab({ url: '/pages/recipes/index' }); } }); }
});
