var assert = require('assert');
var model = require('../utils/journal');
var shopping = require('../utils/shopping');
var cooking = require('../utils/cooking');
function recipe(id, name, ingredients, servings, steps) {
  return { id: id, name: name, category: '主食', difficulty: 'easy', mealSlots: ['breakfast', 'lunch', 'dinner'],
    servings: servings, timeMinutes: 10, ingredients: ingredients, steps: steps || ['准备', '烹饪', '调味', '完成'], source: '测试' };
}
function sample() {
  return [recipe('one', '西红柿菜', [{ name: '番茄', quantity: 100, unit: '克' }, { name: '盐', quantity: 2, unit: '克' }], 2),
    recipe('two', '番茄汤', [{ name: '番茄', quantity: 50, unit: '克' }], 1)];
}
function buyAll(meal) { meal.bought = meal.items.map(function (item) { return item.key; }); }
module.exports = [
  {
    name: '按食材名称与单位合单并按目标份数缩放',
    run: function () {
      var result = shopping.groceriesForServings(sample(),
        [{ recipeId: 'one', servings: 4 }, { recipeId: 'two', servings: 2 }], [], []);
      assert.strictEqual(result.items.length, 2);
      assert.strictEqual(result.items[0].quantity, 300);
      assert.deepStrictEqual(result.items[0].sources, ['西红柿菜', '番茄汤']);
      assert.strictEqual(result.items[1].quantity, 4);
    }
  },
  {
    name: '份数 1 与 12 可用且 13 拒绝',
    run: function () {
      var recipes = sample();
      assert.strictEqual(shopping.groceriesForServings(recipes, [{ recipeId: 'one', servings: 1 }], [], []).items[0].quantity, 50);
      assert.strictEqual(shopping.groceriesForServings(recipes, [{ recipeId: 'one', servings: 12 }], [], []).items[0].quantity, 600);
      assert.throws(function () { shopping.groceriesForServings(recipes, [{ recipeId: 'one', servings: 13 }], [], []); });
      assert.throws(function () { shopping.groceriesForServings(recipes,
        [{ recipeId: 'one', servings: 7 }, { recipeId: 'one', servings: 6 }], [], []); });
    }
  },
  {
    name: '已买清单只保留数量未增加的键并报告增加项',
    run: function () {
      var tomatoKey = JSON.stringify(['番茄', '克']);
      var saltKey = JSON.stringify(['盐', '克']);
      var previous = [{ key: tomatoKey, name: '番茄', unit: '克', quantity: 250, sources: [] },
        { key: saltKey, name: '盐', unit: '克', quantity: 3, sources: [] }];
      var result = shopping.groceriesForServings(sample(), [{ recipeId: 'one', servings: 4 }], previous,
        [tomatoKey, saltKey, 'stale']);
      assert.deepStrictEqual(result.boughtKeys, [tomatoKey]);
      assert.deepStrictEqual(result.increasedNames, ['盐']);
    }
  },
  {
    name: '一餐最多两道菜且步骤份数越界安全处理',
    run: function () {
      var recipes = sample().concat([recipe('three', '第三道', [{ name: '米', quantity: 1, unit: '碗' }], 1)]);
      var meal = cooking.newMeal('2026-12-20', 'dinner');
      assert.throws(function () { cooking.applySelections(meal, recipes, [
        { recipeId: 'one', servings: 1 }, { recipeId: 'two', servings: 1 }, { recipeId: 'three', servings: 1 }]); });
      assert.throws(function () { cooking.applySelections(meal, recipes, [{ recipeId: 'one', servings: 13 }]); });
      cooking.applySelections(meal, recipes, [{ recipeId: 'one', servings: 12 }]);
      assert.strictEqual(meal.selections[0].servings, 12);
      var journal = model.newJournal();
      journal.meals.push(meal);
      assert.strictEqual(model.validate(journal), true);
      assert.strictEqual(meal.cards.length, 1);
      buyAll(meal);
      cooking.startCooking(meal);
      assert.strictEqual(cooking.nextCookingStep(meal, -99), 0);
      assert.strictEqual(cooking.nextCookingStep(meal, 99), 3);
    }
  },
  {
    name: '重复完成同一餐复用 mealId 且不新增烹饪记录',
    run: function () {
      var recipes = sample();
      var data = model.newJournal();
      var meal = cooking.newMeal('2026-12-20', 'dinner');
      data.meals.push(meal);
      cooking.applySelections(meal, recipes, [{ recipeId: 'one', servings: 1 }]);
      buyAll(meal);
      cooking.startCooking(meal);
      var first = cooking.finishMeal(data, meal.id, { rating: 5, actualMinutes: 20 });
      var second = cooking.finishMeal(data, meal.id, { rating: 4, actualMinutes: 25 });
      assert.strictEqual(data.local.cooking.length, 1);
      assert.strictEqual(first.log.id, second.log.id);
      assert.strictEqual(second.log.rating, 4);
      assert.strictEqual(meal.phase, 'done');
      assert.strictEqual(cooking.todayCooking(data, '2026-12-20').length, 1);
    }
  }
];
