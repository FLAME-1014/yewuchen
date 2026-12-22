var catalogApi = require('../../utils/catalog');
var storage = require('../../utils/storage');

function today() {
  var date = new Date();
  var month = String(date.getMonth() + 1).padStart(2, '0');
  var day = String(date.getDate()).padStart(2, '0');
  return date.getFullYear() + '-' + month + '-' + day;
}

Page({
  data: {
    recipeCount: 0,
    mealCount: 0,
    recentMeals: [],
  },

  onShow: function () {
    this.refresh();
  },

  refresh: function () {
    var catalog = catalogApi.loadCatalog();
    var meals = storage.read('meals', []);
    var list = Array.isArray(meals) ? meals : [];
    this.setData({
      recipeCount: catalog.recipes.length,
      mealCount: list.length,
      recentMeals: list.slice(-3).reverse(),
      today: today(),
    });
  },

  openRecipes: function () {
    wx.navigateTo({ url: '/pages/recipes/index' });
  },

  openMeal: function () {
    wx.navigateTo({ url: '/pages/meal/index' });
  },
});
