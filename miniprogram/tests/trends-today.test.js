var assert = require('assert');
var model = require('../utils/journal');
var catalog = require('../utils/catalog');
var cooking = require('../utils/cooking');
var trends = require('../utils/trends');
var today = require('../utils/today');
function finishOn(journal, day) {
  var meal = cooking.newMeal(day, 'dinner');
  journal.meals.push(meal);
  cooking.applySelections(meal, catalog.SYNTHETIC_CATALOG.recipes, [{ recipeId: 'spinach-egg', servings: 1 }]);
  meal.bought = meal.items.map(function (item) { return item.key; });
  cooking.startCooking(meal);
  cooking.finishMeal(journal, meal.id, {});
}
function recommendationFixture(id) {
  return { id: id, name: '今日卡片测试推荐', category: '主食', difficulty: 'easy', mealSlots: ['lunch'],
    servings: 1, timeMinutes: 10, ingredients: [{ name: '米饭', quantity: 1, unit: '碗' }],
    steps: ['加热'], source: 'test' };
}
module.exports = [
  {
    name: '趋势周与月字段、总量和平均睡眠对齐',
    run: function () {
      var data = model.newJournal();
      data.entries = [
        { id: 'w1', day: '2026-12-16', kind: 'water', amount: 250, label: '', start: '', end: '' },
        { id: 'w2', day: '2026-12-16', kind: 'water', amount: 100, label: '', start: '', end: '' },
        { id: 's1', day: '2026-12-14', kind: 'sleep', amount: 480, label: '', start: '23:00', end: '07:00' },
        { id: 'e1', day: '2026-12-15', kind: 'sport', amount: 30, label: '跑步', start: '', end: '' },
        { id: 'm1', day: '2026-12-01', kind: 'water', amount: 50, label: '', start: '', end: '' }
      ];
      data.plans = [{ id: 'p1', day: '2026-12-16', title: '走路', done: true },
        { id: 'p2', day: '2026-12-17', title: '买菜', done: false }];
      finishOn(data, '2026-12-14');
      finishOn(data, '2026-12-15');
      finishOn(data, '2026-12-16');
      var week = trends.periodTrend(data, '2026-12-16', 'week');
      assert.strictEqual(week.days.length, 7);
      assert.strictEqual(week.days[0].day, '2026-12-14');
      assert.strictEqual(week.totals.water, 350);
      assert.strictEqual(week.totals.waterDays, 1);
      assert.strictEqual(week.totals.exercise, 30);
      assert.strictEqual(week.totals.exerciseRecorded, true);
      assert.strictEqual(week.totals.averageSleep, 480);
      assert.strictEqual(week.totals.planCount, 2);
      assert.strictEqual(week.totals.completed, 1);
      assert.strictEqual(week.mealsCooked, 3);
      assert.strictEqual(trends.cookingStreak(data, '2026-12-16'), 3);
      var month = trends.periodTrend(data, '2026-12-16', 'month');
      assert.strictEqual(month.days.length, 31);
      assert.strictEqual(month.days[0].day, '2026-12-01');
      assert.strictEqual(month.totals.water, 400);
    }
  },
  {
    name: '今日卡片返回进度、餐次视图、推荐和活动餐',
    run: function () {
      var data = model.newJournal();
      data.local.waterGoalMl = 1500;
      data.entries.push({ id: 'water', day: '2026-12-20', kind: 'water', amount: 250, label: '', start: '', end: '' });
      var meal = cooking.newMeal('2026-12-20', 'lunch');
      data.meals.push(meal);
      cooking.applySelections(meal, catalog.SYNTHETIC_CATALOG.recipes, [{ recipeId: 'spinach-egg', servings: 1 }]);
      var result = today.todayCardData(data, [recommendationFixture('today-array-only')], new Date(2026, 11, 20, 12));
      assert.strictEqual(result.progress.water, 250);
      assert.strictEqual(result.waterRemainingMl, 1250);
      assert.strictEqual(result.slot, 'lunch');
      assert.strictEqual(result.activeMeal.id, meal.id);
      assert.strictEqual(result.mealViews.length, 3);
      assert.strictEqual(result.mealViews[1].slot, 'lunch');
      assert.strictEqual(result.recommendation.recipe.id, 'today-array-only');
    }
  },
  {
    name: '今日卡片空数组不回退到本机目录',
    run: function () {
      var result = today.todayCardData(model.newJournal(), [], new Date(2026, 11, 20, 12));
      assert.strictEqual(result.recommendation, undefined);
    }
  },
  {
    name: '今日卡片接受目录对象输入',
    run: function () {
      var source = { recipes: [recommendationFixture('today-object-only')] };
      var result = today.todayCardData(model.newJournal(), source, new Date(2026, 11, 20, 12));
      assert.strictEqual(result.recommendation.recipe.id, 'today-object-only');
    }
  },
  {
    name: '今日卡片无效目录安全回退',
    run: function () {
      var originalLoadCatalog = catalog.loadCatalog;
      var fallbackRecipe = recommendationFixture('today-fallback');
      catalog.loadCatalog = function () { return { recipes: [fallbackRecipe] }; };
      try {
        var result = today.todayCardData(model.newJournal(), { recipes: 'invalid' }, new Date(2026, 11, 20, 12));
        assert.strictEqual(result.recommendation.recipe.id, 'today-fallback');
      } finally {
        catalog.loadCatalog = originalLoadCatalog;
      }
    }
  },
  {
    name: '今日推荐卡片解包推荐包装并显示正确时长，同时兼容原始菜谱',
    run: function () {
      var pagePath = require.resolve('../pages/today/index');
      var cachedPage = require.cache[pagePath];
      var oldPage = global.Page;
      var pageDefinition;
      delete require.cache[pagePath];
      global.Page = function (definition) { pageDefinition = definition; };
      try {
        require(pagePath);
      } finally {
        if (oldPage === undefined) { delete global.Page; } else { global.Page = oldPage; }
        delete require.cache[pagePath];
        if (cachedPage) { require.cache[pagePath] = cachedPage; }
      }

      var originalTodayCardData = today.todayCardData;
      var recipe = recommendationFixture('today-render-duration');
      recipe.timeMinutes = 37;
      try {
        [
          { recipe: recipe, score: 8 },
          recipe
        ].forEach(function (recommendation) {
          today.todayCardData = function () {
            return {
              activeMeal: null,
              recommendation: recommendation,
              mealViews: [{ cooked: false }, { cooked: false }, { cooked: false }],
              streakDays: 0
            };
          };
          var page = Object.create(pageDefinition);
          page.data = {};
          page.setData = function (next) { this.data = Object.assign({}, this.data, next); };
          page._catalog = [];
          page.renderJournal(model.newJournal());
          assert.strictEqual(page.data.hero.meta, '约 37 分钟 · 简单');
          assert.strictEqual(page.data.hero.meta.indexOf('undefined'), -1);
        });
      } finally {
        today.todayCardData = originalTodayCardData;
      }
    }
  }
];
