var catalogApi = require('../../utils/catalog');
var discoveryApi = require('../../utils/discovery');

function notify(error, fallback) { wx.showToast({ title: error && error.message ? error.message : fallback, icon: 'none' }); }

function presentMatch(match, hasIngredients) {
  var recipe = match.recipe;
  return { id: recipe.id, name: recipe.name, timeMinutes: recipe.timeMinutes, difficultyLabel: { easy: '简单', medium: '适中', hard: '进阶' }[recipe.difficulty] || '家常', missingCount: match.missing.length, missingNames: match.missing.join('、'), hasIngredients: hasIngredients };
}

Page({
  data: { ingredients: [], selected: [], minutes: 0, limits: [{ value: 15, label: '15 分钟内' }, { value: 30, label: '30 分钟内' }, { value: 0, label: '不限' }], ready: false, hasIngredientFilter: false, canMake: [], missing: [], empty: false, error: '', moreIngredients: false },
  onLoad: function () { this.refresh(); },
  refresh: function () {
    try {
      this._catalog = catalogApi.loadCatalog();
      var names = discoveryApi.availableIngredients(this._catalog);
      this.setData({ ingredients: names.map(function (name) { return { name: name, selected: false }; }), ready: true, error: '' }, this.findRecipes.bind(this));
    } catch (error) { this.setData({ error: error.message || '食材列表读取失败，请重试', ready: false }); notify(error, '食材列表读取失败，请重试'); }
  },
  toggleIngredient: function (event) {
    var name = event.currentTarget.dataset.name; var selected = this.data.selected.slice(); var index = selected.indexOf(name);
    if (index >= 0) { selected.splice(index, 1); } else { selected.push(name); }
    this.setData({ selected: selected }, this.findRecipes.bind(this));
  },
  chooseLimit: function (event) { this.setData({ minutes: Number(event.currentTarget.dataset.value) }, this.findRecipes.bind(this)); },
  findRecipes: function () {
    if (!this._catalog) { return; }
    try {
      var all = discoveryApi.findRecipes(this._catalog, this.data.selected, this.data.minutes);
      var canMake = []; var missing = []; var hasIngredients = this.data.selected.length > 0;
      all.forEach(function (match) {
        var view = presentMatch(match, hasIngredients);
        if (!view.missingCount) { canMake.push(view); } else { missing.push(view); }
      });
      var selectedNames = this.data.selected;
      this.setData({ ingredients: this.data.ingredients.map(function (row) { return { name: row.name, selected: selectedNames.indexOf(row.name) >= 0 }; }), hasIngredientFilter: hasIngredients, canMake: canMake, missing: missing, empty: !all.length, error: '' });
    } catch (error) { this.setData({ error: error.message || '食材匹配失败，请重试' }); notify(error, '食材匹配失败，请重试'); }
  },
  toggleMore: function () { this.setData({ moreIngredients: !this.data.moreIngredients }); },
  openRecipe: function (event) {
    wx.navigateTo({ url: '/pages/recipe/index?id=' + encodeURIComponent(event.currentTarget.dataset.id), fail: function () { notify(null, '暂时无法打开菜谱详情，请重试'); } });
  },
  goBack: function () { wx.navigateBack({ delta: 1, fail: function () { wx.switchTab({ url: '/pages/recipes/index' }); } }); }
});
