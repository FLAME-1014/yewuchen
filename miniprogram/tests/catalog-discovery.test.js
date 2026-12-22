var assert = require('assert');
var model = require('../utils/journal');
var catalog = require('../utils/catalog');
var discovery = require('../utils/discovery');
var discoveryPage;
var previousPage = global.Page;
global.Page = function (definition) { discoveryPage = definition; };
require('../pages/discovery/index');
if (previousPage === undefined) { delete global.Page; } else { global.Page = previousPage; }

function runDiscoveryPage(catalogValue, selectedNames, minutes) {
  var names = discovery.availableIngredients(catalogValue);
  var page = {
    data: { ingredients: names.map(function (name) { return { name: name, selected: false }; }), selected: selectedNames, minutes: minutes },
    _catalog: catalogValue,
    setData: function (updates) { Object.keys(updates).forEach(function (key) { this.data[key] = updates[key]; }, this); }
  };
  discoveryPage.findRecipes.call(page);
  return page.data;
}

function withRecipesPage(action) {
  var previousWx = global.wx;
  var previousPageFn = global.Page;
  var store = {};
  var toasts = [];
  var definition;
  global.wx = {
    getStorageSync: function (key) { return store[key]; },
    setStorageSync: function (key, value) { store[key] = JSON.parse(JSON.stringify(value)); },
    removeStorageSync: function (key) { delete store[key]; },
    showToast: function (options) { toasts.push(options.title); },
    navigateTo: function () {}
  };
  global.Page = function (value) { definition = value; };
  var resolved = require.resolve('../pages/recipes/index');
  delete require.cache[resolved];
  try {
    require(resolved);
    var page = Object.assign({}, definition, { data: JSON.parse(JSON.stringify(definition.data)) });
    page.setData = function (patch, callback) {
      Object.keys(patch).forEach(function (key) { page.data[key] = patch[key]; });
      if (callback) { callback(); }
    };
    action(page, toasts);
  } finally {
    delete require.cache[resolved];
    if (previousWx === undefined) { delete global.wx; } else { global.wx = previousWx; }
    if (previousPageFn === undefined) { delete global.Page; } else { global.Page = previousPageFn; }
  }
}

function tap(page, key) { page.chooseFilter({ currentTarget: { dataset: { key: key } } }); }
function visibleIds(page) { return (page.data.featured ? [page.data.featured.id] : []).concat(page.data.recipes.map(function (row) { return row.id; })); }
function selectedOption(page, group) {
  var row = page.data.filters.filter(function (item) { return item.key === group; })[0];
  return row ? row.options.filter(function (option) { return option.selected; }).map(function (option) { return option.key; }) : [];
}

var discoveryFixture = {
  recipes: [
    { id: 'ready', name: '鸡蛋', difficulty: 'easy', timeMinutes: 10, ingredients: [{ name: '鸡蛋' }] },
    { id: 'partial', name: '鸡蛋面', difficulty: 'medium', timeMinutes: 12, ingredients: [{ name: '鸡蛋' }, { name: '面条' }], extraIngredientNames: ['酱油'] },
    { id: 'unmatched', name: '米饭', difficulty: 'easy', timeMinutes: 8, ingredients: [{ name: '大米' }] },
    { id: 'slow', name: '慢炖鸡蛋', difficulty: 'hard', timeMinutes: 20, ingredients: [{ name: '鸡蛋' }] }
  ],
  legacyRecipes: [
    { id: 'legacy', name: '旧版鸡蛋菜', difficulty: 'easy', timeMinutes: 9, ingredients: [{ name: '鸡蛋' }] }
  ]
};
module.exports = [
  {
    name: '目录追加 ingredientNotes 且维持既有 schemaVersion',
    run: function () {
      assert.strictEqual(catalog.SYNTHETIC_CATALOG.schemaVersion, 1);
      assert.strictEqual(catalog.isCatalog(catalog.SYNTHETIC_CATALOG), true);
      assert.strictEqual(catalog.SYNTHETIC_CATALOG.recipes.every(function (recipe) {
        return Array.isArray(recipe.ingredientNotes);
      }), true);
    }
  },
  {
    name: '食谱筛选和推荐按匹配分数稳定排序',
    run: function () {
      var data = model.newJournal();
      data.favorites = ['spinach-egg'];
      assert.strictEqual(catalog.filterRecipes(catalog.SYNTHETIC_CATALOG, { filter: 'favorites', journal: data })[0].id, 'spinach-egg');
      var result = catalog.suggestRecipes(data, catalog.SYNTHETIC_CATALOG.recipes, '2026-12-20', 'breakfast');
      assert.ok(result.length > 1);
      for (var i = 1; i < result.length; i++) { assert.ok(result[i - 1].score >= result[i].score); }
      assert.strictEqual(result[0].recipe.id, 'tomato-noodle');
    }
  },
  {
    name: '公共目录支持时间、类别、难度、餐次和收藏组合筛选且排除 legacy',
    run: function () {
      var bundled = catalog.bundledCatalog();
      var category = bundled.recipes.filter(function (recipe) { return recipe.category === '炒菜'; });
      assert.ok(category.length > 0);
      assert.ok(catalog.filterRecipes(bundled, { category: '炒菜' }).every(function (recipe) { return recipe.category === '炒菜'; }));
      assert.ok(catalog.filterRecipes(bundled, { difficulty: 'easy' }).every(function (recipe) { return recipe.difficulty === 'easy'; }));
      assert.ok(catalog.filterRecipes(bundled, { mealSlot: 'breakfast' }).every(function (recipe) { return recipe.mealSlots.indexOf('breakfast') >= 0; }));
      assert.ok(catalog.filterRecipes(bundled, { maxMinutes: 15 }).every(function (recipe) { return recipe.timeMinutes <= 15; }));
      var favorite = bundled.recipes[0].id;
      var combined = catalog.filterRecipes(bundled, { category: bundled.recipes[0].category, difficulty: bundled.recipes[0].difficulty, favoriteOnly: true, favorites: [favorite] });
      assert.deepStrictEqual(combined.map(function (recipe) { return recipe.id; }), [favorite]);
      assert.strictEqual(catalog.filterRecipes({ recipes: bundled.recipes, legacyRecipes: [{ id: 'legacy-only', category: '炒菜', difficulty: 'easy', mealSlots: ['breakfast'], timeMinutes: 1 }] }, { category: '炒菜' }).some(function (recipe) { return recipe.id === 'legacy-only'; }), false);
      assert.strictEqual(catalog.filterRecipes(bundled, { filter: 'quick', maxMinutes: 30 }).every(function (recipe) { return recipe.timeMinutes <= 15; }), true);
      assert.strictEqual(catalog.filterRecipes(bundled, { category: '', difficulty: null, mealSlots: [''] }).length, bundled.recipes.length);
      assert.strictEqual(catalog.findRecipe('tomato-egg', bundled).id, 'tomato-egg');
    }
  },
  {
    name: '食谱页组合筛选可清除、零结果可恢复且不丢本机选菜',
    run: function () {
      withRecipesPage(function (page, toasts) {
        var bundled = catalog.bundledCatalog();
        assert.strictEqual(page.data.loading, true);
        page.onShow();
        assert.strictEqual(page.data.loading, false);
        assert.strictEqual(page.data.error, '');
        assert.strictEqual(page.data.total, bundled.recipes.length);
        assert.deepStrictEqual(page.data.filters.map(function (group) { return group.key; }), ['maxMinutes', 'category', 'difficulty', 'mealSlot', 'favoriteOnly']);
        assert.strictEqual(page.data.activeFilterCount, 0);

        var firstId = visibleIds(page)[0];
        page.toggleRecipe({ currentTarget: { dataset: { id: firstId } } });
        assert.strictEqual(page.data.selectedCount, 1);

        tap(page, 'category:炒菜');
        tap(page, 'difficulty:easy');
        var expected = catalog.filterRecipes(bundled, { category: '炒菜', difficulty: 'easy' }).map(function (recipe) { return recipe.id; });
        assert.ok(expected.length > 0);
        assert.deepStrictEqual(visibleIds(page), expected);
        assert.deepStrictEqual(selectedOption(page, 'category'), ['category:炒菜']);
        assert.strictEqual(page.data.activeFilterCount, 2);
        assert.strictEqual(page.data.selectedCount, 1);

        tap(page, 'difficulty:easy');
        assert.deepStrictEqual(selectedOption(page, 'difficulty'), []);
        assert.strictEqual(page.data.activeFilterCount, 1);

        var emptyCategory = Array.from(new Set(bundled.recipes.map(function (recipe) { return recipe.category; }))).filter(function (category) {
          return category !== '炒菜' && catalog.filterRecipes(bundled, { category: category, mealSlot: 'breakfast' }).length === 0;
        })[0];
        assert.ok(emptyCategory);
        tap(page, 'category:' + emptyCategory);
        tap(page, 'mealSlot:breakfast');
        assert.strictEqual(page.data.total, 0);
        assert.strictEqual(page.data.emptyTitle, '没有符合条件的菜谱');
        assert.strictEqual(page.data.emptyActionLabel, '清除筛选');
        assert.strictEqual(page.data.selectedCount, 1);
        page.recoverEmpty();
        assert.strictEqual(page.data.total, bundled.recipes.length);
        assert.strictEqual(page.data.activeFilterCount, 0);
        assert.strictEqual(page.data.selectedCount, 1);

        page.onSearchInput({ detail: { value: '番茄' } });
        tap(page, 'maxMinutes:15');
        tap(page, 'all');
        assert.strictEqual(page.data.keyword, '番茄');
        assert.strictEqual(page.data.activeFilterCount, 0);
        assert.deepStrictEqual(visibleIds(page), catalog.filterRecipes(bundled, { keyword: '番茄' }).map(function (recipe) { return recipe.id; }));
        page.clearFilters();

        tap(page, 'favoriteOnly:true');
        assert.strictEqual(page.data.total, 0);
        assert.strictEqual(page.data.emptyTitle, '还没收藏食谱');
        tap(page, 'unknown:value');
        assert.strictEqual(page.data.activeFilterCount, 1);
        page.clearFilters();

        var originalRefresh = catalog.refreshCatalog;
        catalog.refreshCatalog = function () { return { ok: false, catalog: null, message: '离线目录读取失败；现有页面目录仍保留，可重试读取。' }; };
        try { page.refresh(); } finally { catalog.refreshCatalog = originalRefresh; }
        assert.match(page.data.error, /现有页面目录仍保留/);
        assert.strictEqual(page.data.loading, false);
        assert.strictEqual(page.data.total, bundled.recipes.length);
        assert.ok(toasts.length > 0);
        page.refresh();
        assert.strictEqual(page.data.error, '');
        assert.strictEqual(page.data.selectedCount, 1);
      });
    }
  },
  {
    name: '手边食材发现按缺少食材数量和用时排序',
    run: function () {
      var rows = discovery.findRecipes(catalog.SYNTHETIC_CATALOG, ['鸡蛋'], 25);
      assert.ok(rows.length > 0);
      assert.ok(rows[0].matched.indexOf('鸡蛋') >= 0);
      for (var i = 1; i < rows.length; i++) {
        assert.ok(rows[i - 1].missing.length <= rows[i].missing.length ||
          rows[i - 1].missing.length === rows[i].missing.length && rows[i - 1].recipe.timeMinutes <= rows[i].recipe.timeMinutes);
      }
    }
  },
  {
    name: '无食材选择显示未筛选状态且有选择时保留齐料缺料分类',
    run: function () {
      var fs = require('fs');
      var path = require('path');
      var wxml = fs.readFileSync(path.join(__dirname, '../pages/discovery/index.wxml'), 'utf8');
      var unfiltered = runDiscoveryPage(discoveryFixture, [], 15);
      assert.strictEqual(unfiltered.hasIngredientFilter, false);
      assert.deepStrictEqual(unfiltered.canMake.map(function (row) { return row.id; }), ['unmatched', 'ready', 'partial']);
      assert.deepStrictEqual(unfiltered.missing, []);
      assert.ok(unfiltered.canMake.every(function (row) { return !row.hasIngredients; }));
      assert.ok(/wx:if="\{\{hasIngredientFilter\}\}"[^>]*>可以做<\/text><text wx:else[^>]*>未按食材筛选<\/text>/.test(wxml));
      assert.ok(/wx:else class="muted">查看所需食材<\/text>/.test(wxml));

      var filtered = runDiscoveryPage(discoveryFixture, ['鸡蛋'], 15);
      assert.strictEqual(filtered.hasIngredientFilter, true);
      assert.deepStrictEqual(filtered.canMake.map(function (row) { return row.id; }), ['ready']);
      assert.strictEqual(filtered.canMake[0].hasIngredients, true);
      assert.deepStrictEqual(filtered.missing.map(function (row) { return row.id; }), ['partial']);
      assert.strictEqual(filtered.missing[0].missingCount, 2);
      assert.strictEqual(filtered.missing[0].missingNames, '面条、酱油');
      assert.ok(filtered.canMake.every(function (row) { return row.id !== 'slow' && row.id !== 'legacy'; }));
      assert.ok(filtered.missing.every(function (row) { return row.id !== 'slow' && row.id !== 'legacy'; }));
    }
  }
];
