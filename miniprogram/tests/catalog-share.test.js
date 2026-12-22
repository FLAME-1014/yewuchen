var assert = require('assert');
var fs = require('fs');
var path = require('path');
var catalog = require('../utils/catalog');
var share = require('../utils/share');
var storage = require('../utils/storage');
var journal = require('../utils/journal');
var cooking = require('../utils/cooking');
var state = require('../utils/state');

module.exports = [
  {
    name: '离线目录与 HarmonyOS 内容一致并保留 active、legacy 与照片',
    run: function () {
      var bundled = catalog.bundledCatalog();
      assert.strictEqual(bundled.contentVersion, '2.0.1');
      assert.strictEqual(bundled.recipes.length, 15);
      assert.strictEqual(bundled.legacyRecipes.length, 14);
      assert.strictEqual(new Set(bundled.recipes.concat(bundled.legacyRecipes).map(function (recipe) { return recipe.id; })).size, 29);
      assert.strictEqual(bundled.recipes.every(function (recipe) {
        var localPhoto = path.join(__dirname, '..', 'pages', 'recipes', 'photos', recipe.id + '.jpg');
        var harmonyPhoto = path.join(__dirname, '..', '..', 'app', 'entry', 'src', 'main', 'resources', 'rawfile', 'recipe-photos', recipe.id + '.jpg');
        return recipe.sourceUrl && (recipe.ingredientNotes === undefined || Array.isArray(recipe.ingredientNotes)) &&
          fs.existsSync(localPhoto) && fs.readFileSync(localPhoto).equals(fs.readFileSync(harmonyPhoto));
      }), true);
      assert.strictEqual(catalog.isCatalog(bundled), true);
    }
  },
  {
    name: '旧合成目录缓存自动迁移且离线重载不发起联网请求',
    run: function () {
      storage.write(catalog.CATALOG_STORAGE_KEY, catalog.SYNTHETIC_CATALOG);
      var loaded = catalog.loadCatalog();
      var refreshed = catalog.refreshCatalog();
      assert.strictEqual(loaded.source, 'bundled-public');
      assert.strictEqual(loaded.contentVersion, '2.0.1');
      assert.strictEqual(loaded.recipes.length, 15);
      assert.strictEqual(refreshed.ok, true);
      assert.ok(refreshed.message.indexOf('离线目录 2.0.1 已就绪') >= 0);
      assert.ok(refreshed.message.indexOf('尚未配置已确认的 HTTPS 更新服务') >= 0);
    }
  },
  {
    name: '历史下架菜仅可回看，活跃菜可检索且额外必需食材参与搜索',
    run: function () {
      var bundled = catalog.bundledCatalog();
      assert.ok(catalog.findRecipe('tomato-egg', bundled));
      assert.strictEqual(catalog.isActiveRecipe('tomato-egg', bundled), false);
      assert.strictEqual(catalog.filterRecipes(bundled, { keyword: '番茄炒蛋' }).length, 0);
      assert.strictEqual(catalog.filterRecipes(bundled, { keyword: '排骨' }).some(function (recipe) {
        return recipe.id === 'corn-ribs-soup';
      }), true);
    }
  },
  {
    name: '最近做过合并未关联的已完成餐食、去重并排除未来和 legacy',
    run: function () {
      var data = journal.newJournal();
      data.local.cooking.push({ id: 'log-1', day: '2026-12-19', recipeIds: ['tomato-noodle'] });
      data.local.cooking.push({ id: 'log-2', day: '2026-12-18', recipeIds: ['tomato-noodle', 'tomato-egg'] });
      data.local.cooking.push({ id: 'log-future', day: '2026-12-22', recipeIds: ['spinach-egg'] });
      data.meals.push({ id: 'done-unlinked', day: '2026-12-20', phase: 'done', selected: ['spinach-egg'] });
      var recent = catalog.recentRecipes(data, catalog.bundledCatalog(), '2026-12-21', 6);
      assert.deepStrictEqual(recent.map(function (row) { return [row.id, row.day]; }), [
        ['spinach-egg', '2026-12-20'], ['tomato-noodle', '2026-12-19']
      ]);
    }
  },
  {
    name: '公开菜谱分享保留来源照片与目标份数并拒绝无效菜谱',
    run: function () {
      var recipe = catalog.findRecipe('tomato-noodle');
      assert.ok(recipe.sourceUrl);
      assert.ok(recipe.ingredientNotes.length);
      var payload = share.recipeShare(recipe, 4);
      assert.strictEqual(payload.path, '/pages/recipe/index?id=tomato-noodle&servings=4');
      assert.strictEqual(payload.imageUrl, recipe.cover);
      assert.throws(function () { share.recipeShare(recipe, 13); });
      assert.throws(function () { share.recipeShare({ id: '../private', name: '私有菜谱' }, 1); });
    }
  },
  {
    name: '待买清单分享只带待买食材、菜谱份数和原方说明并可安全回读',
    run: function () {
      var incoming = {
        items: [{ name: '鸡蛋', quantity: 2, unit: '个' }, { name: '番茄', quantity: 1, unit: '个' }],
        sources: [{ name: '西红柿鸡蛋挂面', servingsText: '本餐 2 人份 · 原方 1 人份' }],
        notes: ['鸡蛋1–2个；按口味调整。']
      };
      var result = share.shoppingShare(incoming.items, incoming.sources, incoming.notes);
      var encoded = result.path.slice(result.path.indexOf('shared=') + 'shared='.length);
      assert.ok(result.path.indexOf('/pages/shopping/index?shared=') === 0);
      assert.deepStrictEqual(share.readShoppingShare(encoded), incoming);
      assert.strictEqual(/water|sleep|workout|journal|health|account|token/i.test(decodeURIComponent(encoded)), false);
    }
  },
  {
    name: '无待买项、损坏分享参数及超长分享路径安全拒绝',
    run: function () {
      assert.throws(function () { share.shoppingShare([], [], []); });
      assert.strictEqual(share.readShoppingShare('%E0%A4%A'), null);
      var many = [];
      for (var i = 0; i < 60; i += 1) {
        many.push({ name: '长长长长长长长长长长' + i, quantity: 1000 + i, unit: '个' });
      }
      assert.throws(function () { share.shoppingShare(many, [], []); }, /较长/);
    }
  },
  {
    name: '采购页实际分享只编码待买数量并可由微信分享路径回读',
    run: function () {
      var oldWx = global.wx;
      var oldPage = global.Page;
      var original = require.resolve('../pages/shopping/index');
      var values = Object.create(null);
      var definition;
      var page;
      try {
        global.wx = {
          getStorageSync: function (key) { return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : ''; },
          setStorageSync: function (key, value) { values[key] = JSON.parse(JSON.stringify(value)); },
          removeStorageSync: function (key) { delete values[key]; },
          showToast: function () {},
        };
        global.Page = function (value) { definition = value; };
        delete require.cache[original];
        require('../pages/shopping/index');
        var day = journal.dayKey(new Date());
        var meal = cooking.newMeal(day, 'dinner');
        cooking.applySelections(meal, catalog.bundledCatalog(), [{ recipeId: 'spinach-egg', servings: 1 }]);
        meal.bought = [meal.items[0].key];
        var saved = journal.newJournal();
        saved.meals.push(meal);
        assert.strictEqual(state.writeJournal(saved).ok, true);
        page = Object.create(null);
        Object.keys(definition).forEach(function (key) { page[key] = definition[key]; });
        page.data = JSON.parse(JSON.stringify(definition.data));
        page.setData = function (patch) { Object.assign(this.data, patch); };
        page.getTabBar = function () { return { setData: function () {} }; };
        definition.onShow.call(page);
        assert.strictEqual(page.data.canShare, true);
        assert.ok(page._sharePayload.path.indexOf('/pages/shopping/index?shared=') === 0);
        var encoded = page._sharePayload.path.slice(page._sharePayload.path.indexOf('shared=') + 'shared='.length);
        var received = share.readShoppingShare(encoded);
        assert.strictEqual(received.items.length, meal.items.length - 1);
        assert.strictEqual(received.items.some(function (item) { return item.name === meal.items[0].name; }), false);
        assert.deepStrictEqual(definition.onShareAppMessage.call(page), page._sharePayload);
      } finally {
        delete require.cache[original];
        if (oldWx === undefined) { delete global.wx; } else { global.wx = oldWx; }
        if (oldPage === undefined) { delete global.Page; } else { global.Page = oldPage; }
      }
    }
  },
  {
    name: '本机日志读取失败时菜谱详情仍可离线查看和分享',
    run: function () {
      var oldWx = global.wx;
      var oldPage = global.Page;
      var original = require.resolve('../pages/recipe/index');
      var definition;
      try {
        global.wx = {
          getStorageSync: function () { throw new Error('injected storage read failure'); },
          setStorageSync: function () { throw new Error('injected storage write failure'); },
          removeStorageSync: function () {},
          showToast: function () {},
        };
        global.Page = function (value) { definition = value; };
        delete require.cache[original];
        require('../pages/recipe/index');
        var page = Object.create(null);
        Object.keys(definition).forEach(function (key) { page[key] = definition[key]; });
        page.data = JSON.parse(JSON.stringify(definition.data));
        page.setData = function (patch) { Object.assign(this.data, patch); };
        page.onLoad({ id: 'tomato-noodle', servings: '3' });
        page.onShow();
        assert.strictEqual(page.data.error, '');
        assert.strictEqual(page.data.recipe.id, 'tomato-noodle');
        assert.strictEqual(page.data.recipe.servings, 3);
        assert.ok(page.data.recipe.storageWarning.indexOf('离线菜谱仍可浏览和分享') >= 0);
        assert.strictEqual(page.onShareAppMessage().path, '/pages/recipe/index?id=tomato-noodle&servings=3');
      } finally {
        delete require.cache[original];
        if (oldWx === undefined) { delete global.wx; } else { global.wx = oldWx; }
        if (oldPage === undefined) { delete global.Page; } else { global.Page = oldPage; }
      }
    }
  }
];
