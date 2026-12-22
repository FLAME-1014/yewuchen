var catalogApi = require('../../utils/catalog');
var state = require('../../utils/state');
var journalApi = require('../../utils/journal');
var cooking = require('../../utils/cooking');
var journalModel = require('../../utils/journal');

function showError(error, fallback) {
  wx.showToast({ title: error && error.message ? error.message : fallback, icon: 'none' });
}

function safeCover(recipe) {
  var cover = recipe && recipe.cover ? recipe.cover : '';
  return cover.indexOf('http://') === 0 || cover.indexOf('https://') === 0 ? '' : cover;
}

function findDraft(journal, day) {
  var rows = journal.meals.filter(function (meal) { return meal.day === day && meal.phase === 'pick'; });
  return rows[rows.length - 1] || null;
}

function recipeView(recipe, selected) {
  return { id: recipe.id, name: recipe.name, category: recipe.category, cover: safeCover(recipe), timeMinutes: recipe.timeMinutes, servings: recipe.servings, difficultyLabel: { easy: '简单', medium: '适中', hard: '进阶' }[recipe.difficulty] || '家常', picked: selected.indexOf(recipe.id) >= 0 };
}

var TIME_OPTIONS = [15, 30];
var DIFFICULTY_LABELS = { easy: '简单', medium: '适中', hard: '进阶' };
var MEAL_SLOT_LABELS = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐' };

function emptyFilterState() {
  return { maxMinutes: 0, category: '', difficulty: '', mealSlot: '', favoriteOnly: false };
}

function activeFilterCount(state) {
  return Object.keys(state).filter(function (key) { return !!state[key]; }).length;
}

function presentValues(recipes, order, read) {
  var present = {};
  recipes.forEach(function (recipe) { [].concat(read(recipe)).forEach(function (value) { present[value] = true; }); });
  return order.filter(function (value) { return present[value]; });
}

function filterViews(state, recipes) {
  var categories = Array.from(new Set(recipes.map(function (recipe) { return recipe.category; }))).sort();
  var groups = [
    { key: 'maxMinutes', label: '时间', options: TIME_OPTIONS.map(function (minutes) { return { key: 'maxMinutes:' + minutes, label: minutes + ' 分钟内', value: minutes }; }) },
    { key: 'category', label: '类别', options: categories.map(function (category) { return { key: 'category:' + category, label: category, value: category }; }) },
    { key: 'difficulty', label: '难度', options: presentValues(recipes, Object.keys(DIFFICULTY_LABELS), function (recipe) { return recipe.difficulty; }).map(function (level) { return { key: 'difficulty:' + level, label: DIFFICULTY_LABELS[level], value: level }; }) },
    { key: 'mealSlot', label: '餐次', options: presentValues(recipes, Object.keys(MEAL_SLOT_LABELS), function (recipe) { return recipe.mealSlots; }).map(function (slot) { return { key: 'mealSlot:' + slot, label: MEAL_SLOT_LABELS[slot], value: slot }; }) },
    { key: 'favoriteOnly', label: '收藏', options: [{ key: 'favoriteOnly:true', label: '只看收藏', value: true }] }
  ];
  return groups.filter(function (group) { return group.options.length; }).map(function (group) {
    return { key: group.key, label: group.label, options: group.options.map(function (option) {
      return Object.assign({}, option, { selected: state[group.key] === option.value });
    }) };
  });
}

Page({
  data: { keyword: '', total: 0, selectedCount: 0, error: '', loading: true, catalogStatus: '', filters: [], activeFilterCount: 0, recommendation: null, canRecommend: false, canChange: false, recent: [], recentOpen: false, featured: null, recipes: [], continuingMeal: null, emptyTitle: '', emptyDetail: '', emptyActionLabel: '重新载入' },

  onShow: function () { var tab = this.getTabBar && this.getTabBar(); if (tab && tab.setData) { tab.setData({ selected: 1 }); } this.refresh(); },

  refresh: function () {
    var catalogResult = catalogApi.refreshCatalog();
    var result;
    if (!catalogResult.ok || !catalogResult.catalog) {
      this.setData({ loading: false, error: catalogResult.message || '离线菜谱目录暂时无法读取，请重试' });
      showError(null, catalogResult.message || '离线菜谱目录暂时无法读取，请重试');
      return;
    }
    this._catalog = catalogResult.catalog;
    try { result = state.readJournal(); }
    catch (error) { result = { error: error }; }
    if (result && !result.error && result.journal) {
      this._journal = result.journal;
      this._storageWarning = '';
    } else {
      this._journal = journalModel.newJournal();
      this._storageWarning = '本机记录暂时无法读取；离线菜谱仍可浏览，但收藏和选菜可能无法保存。';
    }
    this.setData({ loading: false, catalogStatus: '离线菜谱 ' + catalogResult.catalog.contentVersion + ' · 本机目录', error: this._storageWarning });
    this._setFilterViews();
    this.renderRecipes();
  },

  _setFilterViews: function () {
    if (!this._filterState) { this._filterState = emptyFilterState(); }
    this.setData({ filters: filterViews(this._filterState, this._catalog ? this._catalog.recipes : []), activeFilterCount: activeFilterCount(this._filterState) });
  },

  renderRecipes: function () {
    var journal = this._journal;
    var catalog = this._catalog;
    if (!journal || !catalog) { return; }
    var filterState = this._filterState || emptyFilterState();
    var onlyFavoriteFilter = filterState.favoriteOnly && activeFilterCount(filterState) === 1 && !this.data.keyword;
    var rows = catalogApi.filterRecipes(catalog, { keyword: this.data.keyword, favorites: journal.favorites, maxMinutes: filterState.maxMinutes, category: filterState.category, difficulty: filterState.difficulty, mealSlot: filterState.mealSlot, favoriteOnly: filterState.favoriteOnly });
    this._visibleRecipes = rows;
    var meal = findDraft(journal, journalApi.dayKey(new Date()));
    this._draftId = meal ? meal.id : '';
    var selected = meal ? meal.selected : [];
    var recommendation = rows.filter(function (recipe) { return recipe.id === this._recommendationId; }, this)[0] || null;
    var recent = catalogApi.recentRecipes(journal, catalog, journalApi.dayKey(new Date()), 6)
      .map(function (row) { return { id: row.id, name: row.name, day: row.day.replace(/-/g, '.') }; });
    var active = journal.meals.filter(function (item) { return item.phase === 'cook'; });
    active = active.length ? active[active.length - 1] : null;
    this.setData({
      error: this._storageWarning || '', total: rows.length, selectedCount: selected.length, recommendation: recommendation ? recipeView(recommendation, selected) : null, canRecommend: rows.length > 0, canChange: rows.length > 1,
      recent: recent, featured: rows.length ? recipeView(rows[0], selected) : null, recipes: rows.slice(1).map(function (recipe) { return recipeView(recipe, selected); }), recentOpen: this.data.recentOpen,
      continuingMeal: active ? { id: active.id, step: active.step + 1, name: active.cards.map(function (card) { return card.name; }).join('、') } : null,
      emptyTitle: onlyFavoriteFilter ? '还没收藏食谱' : catalog.recipes.length ? '没有符合条件的菜谱' : '当前没有在架菜谱',
      emptyDetail: onlyFavoriteFilter ? '在菜谱详情点收藏，喜欢的做法留在这里。' : catalog.recipes.length ? '试试其他菜名、食材或筛选条件。' : '离线目录没有可浏览的在架菜谱，请重新载入。',
      emptyActionLabel: this.hasActiveFilters() ? '清除筛选' : '重新载入'
    });
  },

  hasActiveFilters: function () { return !!this.data.keyword || activeFilterCount(this._filterState || emptyFilterState()) > 0; },
  onSearchInput: function (event) { this._recommendationId = ''; this.setData({ keyword: event.detail.value }, this.renderRecipes.bind(this)); },
  chooseFilter: function (event) {
    var key = event.currentTarget.dataset.key || '';
    var current = this._filterState || emptyFilterState();
    var next = emptyFilterState();
    if (key !== 'all') {
      var separator = key.indexOf(':');
      var group = separator > 0 ? key.slice(0, separator) : '';
      var raw = separator > 0 ? key.slice(separator + 1) : '';
      if (!Object.prototype.hasOwnProperty.call(next, group) || !raw) { return; }
      var value = group === 'maxMinutes' ? Number(raw) : group === 'favoriteOnly' ? raw === 'true' : raw;
      next = Object.assign({}, current);
      next[group] = current[group] === value ? emptyFilterState()[group] : value;
    }
    this._filterState = next;
    this._recommendationId = '';
    this._setFilterViews();
    this.renderRecipes();
  },
  clearFilters: function () { this._recommendationId = ''; this._filterState = emptyFilterState(); this.setData({ keyword: '' }); this._setFilterViews(); this.renderRecipes(); },
  recoverEmpty: function () {
    if (this.hasActiveFilters()) { this.clearFilters(); }
    else { this.refresh(); }
  },

  recommend: function () {
    if (!this._visibleRecipes || !this._visibleRecipes.length) { return; }
    try {
      var all = catalogApi.suggestRecipes(this._journal, this._catalog, journalApi.dayKey(new Date()), cooking.slotAt(new Date().getHours()));
      var choices = all.filter(function (item) { return this._visibleRecipes.some(function (visible) { return visible.id === item.recipe.id; }); }, this);
      if (!choices.length) { choices = this._visibleRecipes.map(function (recipe) { return { recipe: recipe }; }); }
      var ids = choices.map(function (item) { return item.recipe.id; });
      this._recommendationId = ids[(ids.indexOf(this._recommendationId) + 1) % ids.length];
      this.renderRecipes();
    } catch (error) { showError(error, '暂时无法推荐，请重试'); }
  },

  toggleRecent: function () { this.setData({ recentOpen: !this.data.recentOpen }); },

  toggleRecipe: function (event) {
    var id = event.currentTarget.dataset.id;
    var recipe = catalogApi.findRecipe(id, this._catalog);
    var catalog = this._catalog;
    var day = journalApi.dayKey(new Date());
    if (!recipe) { showError(null, '这道菜暂时没读到，请刷新后重试'); return; }
    var current = findDraft(this._journal, day);
    if (current && current.selected.indexOf(id) < 0 && current.selected.length >= 2) { showError(null, '一餐最多选 2 道菜，先移出一道再选吧'); return; }
    var result = state.updateJournal(function (journal) {
      var meal = findDraft(journal, day);
      if (!meal) { meal = cooking.newMeal(day, cooking.slotAt(new Date().getHours())); journal.meals.push(meal); }
      var picks = meal.selections.map(function (row) { return { recipeId: row.recipeId, servings: row.servings }; });
      var index = meal.selected.indexOf(id);
      if (index >= 0) { picks.splice(index, 1); }
      else { if (picks.length >= 2) { throw new Error('一餐最多选 2 道菜，先移出一道再选吧'); } picks.push({ recipeId: id, servings: Math.max(1, Math.min(12, recipe.servings)) }); }
      var updated;
      if (picks.length) {
        updated = cooking.applySelections(meal, catalog, picks);
        updated.phase = 'pick';
        updated.cards = [];
        updated.step = 0;
      } else {
        meal.selected = []; meal.selections = []; meal.items = []; meal.bought = []; meal.cards = []; meal.step = 0; meal.phase = 'pick';
        updated = meal;
      }
      journal.meals[journal.meals.indexOf(meal)] = updated;
      return journal;
    });
    if (!result.ok) { showError(result.error, '选菜未保存，请重试'); return; }
    this._journal = result.journal;
    this.renderRecipes();
  },

  openRecipe: function (event) { this.openPage('/pages/recipe/index?id=' + encodeURIComponent(event.currentTarget.dataset.id)); },
  openDiscovery: function () { this.openPage('/pages/discovery/index'); },
  openSelection: function () { this.openPage('/pages/select/index?mode=pick' + (this._draftId ? '&mealId=' + encodeURIComponent(this._draftId) : '')); },
  continueCooking: function () { if (this.data.continuingMeal) { this.openPage('/pages/cook/index?mealId=' + encodeURIComponent(this.data.continuingMeal.id)); } },
  openPage: function (url) { wx.navigateTo({ url: url, fail: function () { showError(null, '暂时无法打开页面，请重试'); } }); },

  photoFailed: function (event) {
    var id = event.currentTarget.dataset.id;
    var patch = {};
    if (this.data.featured && this.data.featured.id === id) { patch['featured.cover'] = ''; }
    if (this.data.recommendation && this.data.recommendation.id === id) { patch['recommendation.cover'] = ''; }
    this.data.recipes.forEach(function (recipe, index) { if (recipe.id === id) { patch['recipes[' + index + '].cover'] = ''; } });
    this.setData(patch);
  }
});
