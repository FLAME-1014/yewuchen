var catalogApi = require('../../utils/catalog');
var storage = require('../../utils/storage');

function today() {
  var date = new Date();
  var month = String(date.getMonth() + 1).padStart(2, '0');
  var day = String(date.getDate()).padStart(2, '0');
  return date.getFullYear() + '-' + month + '-' + day;
}

function presentRecipe(recipe) {
  return recipe ? {
    id: recipe.id,
    name: recipe.name,
    category: recipe.category,
    timeMinutes: recipe.timeMinutes,
    ingredients: recipe.ingredients,
  } : null;
}

Page({
  data: {
    selected: null,
    servings: 1,
    meals: [],
    today: '',
  },

  onShow: function () {
    this.refresh();
  },

  refresh: function () {
    var selectedId = storage.read('selectedRecipeId', '');
    var selected = catalogApi.findRecipe(selectedId);
    var meals = storage.read('meals', []);
    var list = Array.isArray(meals) ? meals : [];
    this.setData({
      selected: presentRecipe(selected),
      meals: list.slice(-5).reverse(),
      today: today(),
    });
  },

  increaseServing: function () {
    if (this.data.servings < 12) {
      this.setData({ servings: this.data.servings + 1 });
    }
  },

  decreaseServing: function () {
    if (this.data.servings > 1) {
      this.setData({ servings: this.data.servings - 1 });
    }
  },

  recordMeal: function () {
    if (!this.data.selected) {
      wx.showToast({ title: '请先选择菜谱', icon: 'none' });
      return;
    }
    var meals = storage.read('meals', []);
    var list = Array.isArray(meals) ? meals : [];
    list.push({
      id: 'meal-' + Date.now(),
      recipeId: this.data.selected.id,
      recipeName: this.data.selected.name,
      servings: this.data.servings,
      day: this.data.today,
      completedAt: new Date().toISOString(),
    });
    storage.write('meals', list);
    wx.showToast({ title: '已保存到本机', icon: 'success' });
    this.refresh();
  },

  clearSelection: function () {
    storage.remove('selectedRecipeId');
    this.setData({ selected: null, servings: 1 });
  },

  openRecipes: function () {
    wx.navigateTo({ url: '/pages/recipes/index' });
  },
});
