'use strict';

const assert = require('node:assert/strict');
const catalog = require('../utils/catalog');
const share = require('../utils/share');

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function loadPage(relativePath) {
  const previous = global.Page;
  let definition;
  const resolved = require.resolve(relativePath);
  global.Page = function (value) { definition = value; };
  delete require.cache[resolved];
  try { require(resolved); }
  finally {
    delete require.cache[resolved];
    if (previous === undefined) delete global.Page;
    else global.Page = previous;
  }
  return definition;
}

function createPage(definition) {
  const page = { data: clone(definition.data) };
  Object.keys(definition).forEach(function (key) {
    if (key !== 'data') page[key] = definition[key];
  });
  page.setData = function (patch) {
    Object.keys(patch).forEach(function (key) {
      const parts = key.split('.');
      let target = page.data;
      for (let index = 0; index < parts.length - 1; index += 1) {
        if (!target[parts[index]] || typeof target[parts[index]] !== 'object') target[parts[index]] = {};
        target = target[parts[index]];
      }
      target[parts[parts.length - 1]] = patch[key];
    });
  };
  return page;
}

function withWx(action) {
  const previous = global.wx;
  const values = new Map();
  let writes = 0;
  global.wx = {
    getStorageSync: function (key) { return values.has(key) ? clone(values.get(key)) : ''; },
    setStorageSync: function (key, value) { writes += 1; values.set(key, clone(value)); },
    removeStorageSync: function (key) { values.delete(key); },
    showToast: function () {},
    navigateTo: function () {},
    navigateBack: function (options) { if (options && options.fail) options.fail(); },
    switchTab: function () {},
  };
  try { return action(function () { return writes; }); }
  finally {
    if (previous === undefined) delete global.wx;
    else global.wx = previous;
  }
}

const cases = [
  {
    name: '查询、分类和收藏筛选只返回在架菜谱',
    run: function () {
      const bundled = catalog.bundledCatalog();
      const byCategory = catalog.filterRecipes(bundled, { keyword: '  主食 ', filter: 'all' });
      assert.ok(byCategory.some(function (recipe) { return recipe.id === 'tomato-noodle'; }));
      assert.ok(byCategory.every(function (recipe) { return bundled.recipes.some(function (active) { return active.id === recipe.id; }); }));
      assert.ok(catalog.searchRecipes('蚝油', bundled).some(function (recipe) { return recipe.id === 'tomato-noodle'; }));
      const favorites = catalog.filterRecipes(bundled, { filter: 'favorites', favorites: ['tomato-egg', 'tomato-noodle'] });
      assert.deepEqual(favorites.map(function (recipe) { return recipe.id; }), ['tomato-noodle']);
      assert.throws(function () { catalog.filterRecipes(bundled, { filter: 'category-does-not-exist' }); }, /有效食谱筛选/);
    },
  },
  {
    name: '近期记录和推荐在缺少可选集合时仍保持离线可读',
    run: function () {
      const bundled = catalog.bundledCatalog();
      assert.deepEqual(catalog.recentRecipes({ meals: [] }, bundled, '2026-12-21', 6), []);
      const suggestions = catalog.suggestRecipes({ meals: [], favorites: [] }, bundled, '2026-12-21', 'dinner');
      assert.equal(suggestions.length, bundled.recipes.length);
      assert.equal(suggestions.every(function (item) { return item.recipe && item.recipe.id; }), true);
    },
  },
  {
    name: '菜谱与采购分享只保留公开白名单字段',
    run: function () {
      const recipe = Object.assign({}, catalog.findRecipe('tomato-noodle'), {
        token: 'private-token', journal: { entries: ['private'] }, sourceUrl: 'https://example.invalid/private',
        cover: 'https://example.invalid/private.jpg',
      });
      const recipePayload = share.recipeShare(recipe, 3);
      assert.deepEqual(Object.keys(recipePayload).sort(), ['path', 'title']);
      assert.match(recipePayload.path, /id=tomato-noodle&servings=3$/);
      assert.equal(/private-token|journal|sourceUrl|example.invalid/.test(JSON.stringify(recipePayload)), false);

      const shoppingPayload = share.shoppingShare(
        [{ name: '鸡蛋', quantity: 2.5, unit: '个', bought: true, journal: 'private' }],
        [{ name: '西红柿鸡蛋挂面', servingsText: '本餐 2 人份 · 原方 1 人份', sourceUrl: 'https://private.invalid' }],
        ['按口味调整', '私密备注字段不应被传播']
      );
      const received = share.readShoppingShare(shoppingPayload.path.split('shared=')[1]);
      assert.deepEqual(received, {
        items: [{ name: '鸡蛋', quantity: 2.5, unit: '个' }],
        sources: [{ name: '西红柿鸡蛋挂面', servingsText: '本餐 2 人份 · 原方 1 人份' }],
        notes: ['按口味调整', '私密备注字段不应被传播'],
      });
      assert.equal(/private|journal|sourceUrl/.test(decodeURIComponent(shoppingPayload.path)), false);
    },
  },
  {
    name: '分享边界不会生成无法回读的超长或超多来源链接',
    run: function () {
      const recipe = catalog.findRecipe('tomato-noodle');
      assert.throws(function () {
        share.recipeShare(Object.assign({}, recipe, { id: 'a'.repeat(121) }), 1);
      }, /公开菜谱|链接过长/);
      const sources = Array.from({ length: share.MAX_SHARE_SOURCES + 1 }, function (_, index) {
        return { name: '菜谱' + index, servingsText: '本餐 1 人份' };
      });
      assert.throws(function () {
        share.shoppingShare([{ name: '番茄', quantity: 1, unit: '个' }], sources, []);
      }, /来源菜谱过多/);
      assert.equal(share.readShoppingShare('%E0%A4%A'), null);
    },
  },
  {
    name: '历史下架详情只读且份数步进拒绝异常输入',
    run: function () {
      withWx(function (getWrites) {
        const definition = loadPage('../pages/recipe/index');
        const page = createPage(definition);
        page.onLoad();
        page.onLoad({ id: 'tomato-egg', servings: '3' });
        page.onShow();
        assert.equal(page.data.recipe.selectable, false);
        assert.equal(page.data.recipe.servings, 3);
        assert.equal(page.data.recipe.ingredients[0].quantity, 6);
        const writesBeforeFavorite = getWrites();
        page.toggleFavorite();
        assert.equal(getWrites(), writesBeforeFavorite);
        assert.equal(page.data.recipe.favorite, false);
        page.stepServings({ currentTarget: { dataset: { delta: 'invalid' } } });
        assert.equal(page.data.recipe.servings, 3);
        assert.equal(page.onShareAppMessage().path, '/pages/recipes/index');
        page.onLoad({ id: 'tomato-noodle', servings: '4' });
        page.onShow();
        assert.match(page.data.recipe.source, /HowToCook/);
        assert.equal(page.data.recipe.sourceUrl.indexOf('https://'), 0);
        assert.equal(page.onShareAppMessage().path, '/pages/recipe/index?id=tomato-noodle&servings=4');
      });
    },
  },
  {
    name: '采购分享进入后保持只读且损坏参数给出明确空态',
    run: function () {
      withWx(function () {
        const definition = loadPage('../pages/shopping/index');
        const page = createPage(definition);
        page.getTabBar = function () { return { setData: function () {} }; };
        const encoded = encodeURIComponent(JSON.stringify({
          version: 1, items: [{ name: '番茄', quantity: 1, unit: '个' }],
          sources: [], notes: [],
        }));
        page.onLoad({ shared: encoded });
        page.onShow();
        assert.equal(page.data.sharedView, true);
        page.toggleItem({ currentTarget: { dataset: { key: 'shared-0' } } });
        page.buyAll();
        assert.equal(page.data.pending.length, 1);

        const invalid = createPage(definition);
        invalid.getTabBar = function () { return { setData: function () {} }; };
        invalid.onLoad({ shared: '%E0%A4%A' });
        invalid.onShow();
        assert.equal(invalid.data.sharedView, true);
        assert.match(invalid.data.readError, /格式无效/);
      });
    },
  },
];

let passed = 0;
let failed = 0;
for (const item of cases) {
  try {
    item.run();
    passed += 1;
    console.log('PASS ' + item.name);
  } catch (error) {
    failed += 1;
    console.error('FAIL ' + item.name + ': ' + (error && error.stack ? error.stack : error));
  }
}
console.log('RESULT ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
