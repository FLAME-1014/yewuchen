var storage = require('./storage');
var BUNDLED_CATALOG = require('../pages/recipes/catalog-data.js');

var CATALOG_STORAGE_KEY = 'catalog.cache.v1';

// 首冲数据仅用于旧缓存兼容和既有逻辑夹具，页面默认使用下方正式离线包。
var SYNTHETIC_CATALOG = {
  schemaVersion: 1,
  contentVersion: 'wechat-seed-0.1.0',
  updatedAt: '2026-12-20',
  source: 'local-synthetic',
  recipes: [
    {
      id: 'tomato-noodle',
      name: '西红柿鸡蛋挂面',
      category: '主食',
      difficulty: 'easy',
      mealSlots: ['breakfast', 'lunch', 'dinner'],
      servings: 1,
      ingredientNotes: ['挂面 1 把', '番茄 1 个', '鸡蛋 1 个', '食用油 10 克', '盐 2 克'],
      timeMinutes: 20,
      ingredients: [
        { name: '挂面', quantity: 1, unit: '把' },
        { name: '番茄', quantity: 1, unit: '个' },
        { name: '鸡蛋', quantity: 1, unit: '个' },
        { name: '食用油', quantity: 10, unit: '克' },
        { name: '盐', quantity: 2, unit: '克' },
      ],
      steps: [
        '番茄切块，鸡蛋打散。',
        '热锅炒熟鸡蛋后盛出。',
        '炒番茄出汁，加盐调味并倒回鸡蛋。',
        '另锅煮熟挂面，和番茄鸡蛋拌匀。',
      ],
      source: '本地合成目录（首冲）',
    },
    {
      id: 'spinach-egg',
      name: '菠菜炒鸡蛋',
      category: '炒菜',
      difficulty: 'easy',
      mealSlots: ['lunch', 'dinner'],
      servings: 1,
      ingredientNotes: ['菠菜 200 克', '鸡蛋 2 个', '大蒜 1 瓣', '食用油 10 克', '盐 2 克'],
      timeMinutes: 15,
      ingredients: [
        { name: '菠菜', quantity: 200, unit: '克' },
        { name: '鸡蛋', quantity: 2, unit: '个' },
        { name: '大蒜', quantity: 1, unit: '瓣' },
        { name: '食用油', quantity: 10, unit: '克' },
        { name: '盐', quantity: 2, unit: '克' },
      ],
      steps: [
        '菠菜洗净焯水，挤干后切段。',
        '鸡蛋打散炒至凝固，盛出备用。',
        '锅中炒香蒜末，加入菠菜。',
        '倒回鸡蛋，加盐翻匀出锅。',
      ],
      source: '本地合成目录（首冲）',
    },
    {
      id: 'tomato-tofu-soup',
      name: '番茄豆腐汤',
      category: '汤羹',
      difficulty: 'easy',
      mealSlots: ['lunch', 'dinner'],
      servings: 2,
      ingredientNotes: ['番茄 2 个', '内酯豆腐 1 盒', '葱 1 根', '开水 500 毫升', '盐 3 克'],
      timeMinutes: 25,
      ingredients: [
        { name: '番茄', quantity: 2, unit: '个' },
        { name: '内酯豆腐', quantity: 1, unit: '盒' },
        { name: '葱', quantity: 1, unit: '根' },
        { name: '开水', quantity: 500, unit: '毫升' },
        { name: '盐', quantity: 3, unit: '克' },
      ],
      steps: [
        '番茄切块，豆腐切小块，葱切花。',
        '番茄下锅炒出汁。',
        '加入开水和豆腐，小火煮 8 分钟。',
        '加盐调味，撒葱花后关火。',
      ],
      source: '本地合成目录（首冲）',
    },
    {
      id: 'pepper-chicken',
      name: '青椒鸡丁',
      category: '肉类',
      difficulty: 'medium',
      mealSlots: ['lunch', 'dinner'],
      servings: 1,
      ingredientNotes: ['鸡胸肉 150 克', '青椒 2 个', '生抽 10 毫升', '淀粉 5 克', '食用油 15 克'],
      timeMinutes: 22,
      ingredients: [
        { name: '鸡胸肉', quantity: 150, unit: '克' },
        { name: '青椒', quantity: 2, unit: '个' },
        { name: '生抽', quantity: 10, unit: '毫升' },
        { name: '淀粉', quantity: 5, unit: '克' },
        { name: '食用油', quantity: 15, unit: '克' },
      ],
      steps: [
        '鸡胸肉切丁，加生抽和淀粉抓匀。',
        '青椒切丁，热锅滑炒鸡丁至变色。',
        '加入青椒翻炒至断生。',
        '合炒并调味，出锅装盘。',
      ],
      source: '本地合成目录（首冲）',
    },
  ],
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRecipe(value) {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.name === 'string' && value.name.length > 0 &&
    typeof value.category === 'string' && value.category.length > 0 &&
    ['easy', 'medium', 'hard'].indexOf(value.difficulty) >= 0 &&
    Array.isArray(value.mealSlots) && value.mealSlots.length > 0 &&
    value.mealSlots.every(function (slot) {
      return ['breakfast', 'lunch', 'dinner'].indexOf(slot) >= 0;
    }) &&
    Number.isInteger(value.servings) && value.servings > 0 &&
    Number.isInteger(value.timeMinutes) && value.timeMinutes > 0 &&
    Array.isArray(value.ingredients) && value.ingredients.length > 0 &&
    value.ingredients.every(function (ingredient) {
      return isRecord(ingredient) && typeof ingredient.name === 'string' && ingredient.name.length > 0 &&
        typeof ingredient.unit === 'string' && ingredient.unit.length > 0 &&
        typeof ingredient.quantity === 'number' && Number.isFinite(ingredient.quantity) && ingredient.quantity > 0;
    }) &&
    Array.isArray(value.steps) && value.steps.length > 0 &&
    value.steps.every(function (step) { return typeof step === 'string' && step.trim().length > 0; }) &&
    typeof value.source === 'string' && value.source.length > 0 &&
    (value.sourceUrl === undefined || typeof value.sourceUrl === 'string') &&
    (value.ingredientNotes === undefined || (Array.isArray(value.ingredientNotes) && value.ingredientNotes.every(function (note) { return typeof note === 'string'; })));
}

function isCatalog(value) {
  if (!isRecord(value) || value.schemaVersion !== 1 || !Array.isArray(value.recipes) ||
    value.recipes.length === 0 || !value.recipes.every(isRecipe) ||
    (value.legacyRecipes !== undefined && (!Array.isArray(value.legacyRecipes) || !value.legacyRecipes.every(isRecipe)))) {
    return false;
  }
  var activeIds = value.recipes.map(function (recipe) { return recipe.id; });
  var legacyIds = (value.legacyRecipes || []).map(function (recipe) { return recipe.id; });
  return new Set(activeIds).size === activeIds.length && new Set(legacyIds).size === legacyIds.length &&
    legacyIds.every(function (id) { return activeIds.indexOf(id) < 0; });
}

function catalogSource(value) {
  if (Array.isArray(value)) { return { recipes: value, legacyRecipes: [] }; }
  return value && isCatalog(value) ? value : loadCatalog();
}

function searchableText(recipe) {
  return [recipe.name, recipe.category].concat(recipe.ingredients.map(function (item) { return item.name; }),
    recipe.extraIngredientNames || []).join(' ').toLowerCase();
}

function favoriteIds(value) {
  return Array.isArray(value) ? value.filter(function (id) { return typeof id === 'string' && id.length > 0; }) : [];
}

function bundledCatalog() {
  var local = clone(BUNDLED_CATALOG);
  local.schemaVersion = 1;
  local.source = 'bundled-public';
  local.recipes.concat(local.legacyRecipes || []).forEach(function (recipe) {
    if (typeof recipe.cover === 'string' && recipe.cover) {
      recipe.cover = '/pages/recipes/photos/' + recipe.id + '.jpg';
    }
  });
  if (!isCatalog(local)) { throw new Error('随包菜谱目录格式无效，请检查 2.0.0 内容包'); }
  return local;
}

function loadCatalog() {
  var bundled = bundledCatalog();
  var cached = storage.read(CATALOG_STORAGE_KEY, null);
  if (isCatalog(cached) && cached.source === 'catalog-release' &&
    (!cached.updatedAt || !bundled.updatedAt || cached.updatedAt >= bundled.updatedAt)) {
    return clone(cached);
  }
  storage.write(CATALOG_STORAGE_KEY, bundled);
  return clone(bundled);
}

function refreshCatalog() {
  try {
    var catalog = loadCatalog();
    return {
      ok: true,
      catalog: catalog,
      message: '离线目录 ' + catalog.contentVersion + ' 已就绪；尚未配置已确认的 HTTPS 更新服务，暂不检查在线更新。',
    };
  } catch (error) {
    return {
      ok: false,
      catalog: null,
      message: (error && error.message ? error.message : '离线目录读取失败') + '；现有页面目录仍保留，可重试读取。',
    };
  }
}

function findRecipe(id, catalog) {
  var source = catalogSource(catalog);
  return source.recipes.concat(source.legacyRecipes || []).find(function (recipe) { return recipe.id === id; }) || null;
}

function isActiveRecipe(id, catalog) {
  var source = catalogSource(catalog);
  return source.recipes.some(function (recipe) { return recipe.id === id; });
}

function recentRecipes(journal, catalog, day, limit) {
  var source = catalogSource(catalog);
  var model = require('./journal');
  var cooking = require('./cooking');
  if (!journal || !model.validDay(day)) { return []; }
  var safeJournal = {
    meals: Array.isArray(journal.meals) ? journal.meals : [],
    local: journal.local && typeof journal.local === 'object' ? journal.local : { cooking: [] },
  };
  if (!Array.isArray(safeJournal.local.cooking)) { safeJournal.local.cooking = []; }
  var active = Object.create(null);
  source.recipes.forEach(function (recipe) { active[recipe.id] = recipe; });
  var latest = Object.create(null);
  cooking.cookedMeals(safeJournal).forEach(function (meal) {
    if (!model.validDay(meal.day) || meal.day > day || !Array.isArray(meal.recipeIds)) { return; }
    meal.recipeIds.forEach(function (id) {
      if (active[id] && (!latest[id] || latest[id] < meal.day)) { latest[id] = meal.day; }
    });
  });
  return Object.keys(latest).map(function (id) {
    return { id: id, name: active[id].name, day: latest[id] };
  }).sort(function (a, b) {
    return b.day.localeCompare(a.day) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }).slice(0, Math.max(0, Number.isInteger(limit) ? limit : 6));
}

function searchRecipes(keyword, catalog) {
  var source = catalogSource(catalog);
  var query = String(keyword == null ? '' : keyword).trim().toLowerCase();
  if (!query) {
    return clone(source.recipes);
  }
  return clone(source.recipes.filter(function (recipe) {
    return searchableText(recipe).indexOf(query) >= 0;
  }));
}

function filterRecipes(catalog, options) {
  options = options || {};
  var source = catalogSource(catalog);
  var keyword = String(options.keyword == null ? '' : options.keyword).trim().toLowerCase();
  var filter = options.filter || 'all';
  if (['all', 'quick', 'beginner', 'favorites', 'breakfast'].indexOf(filter) < 0) {
    throw new Error('请选择有效食谱筛选');
  }
  var favoriteOnly = options.favoriteOnly === true || filter === 'favorites';
  var favorites = Array.isArray(options.favorites) ? options.favorites :
    (options.journal && Array.isArray(options.journal.favorites) ? options.journal.favorites : null);
  if (!favorites && favoriteOnly) {
    try {
      var stored = require('./state').readJournal();
      favorites = stored && stored.journal && stored.journal.favorites;
    } catch (error) {
      favorites = [];
    }
  }
  favorites = favoriteIds(favorites);
  function optionList(values, value) {
    var list = Array.isArray(values) ? values : (value ? [value] : []);
    return Array.from(new Set(list.filter(function (item) { return typeof item === 'string' && item.length > 0; })));
  }
  var maxMinutes = Number.isInteger(options.maxMinutes) && options.maxMinutes > 0 ? options.maxMinutes : 0;
  var categories = optionList(options.categories, options.category);
  var difficulties = optionList(options.difficulties, options.difficulty);
  var mealSlots = optionList(options.mealSlots, options.mealSlot);
  return clone(source.recipes.filter(function (recipe) {
    var searchable = searchableText(recipe);
    return (!keyword || searchable.indexOf(keyword) >= 0) &&
      (filter !== 'quick' || recipe.timeMinutes <= 15) &&
      (filter !== 'beginner' || recipe.difficulty === 'easy') &&
      (filter !== 'breakfast' || recipe.mealSlots.indexOf('breakfast') >= 0) &&
      (!maxMinutes || recipe.timeMinutes <= maxMinutes) &&
      (!categories.length || categories.indexOf(recipe.category) >= 0) &&
      (!difficulties.length || difficulties.indexOf(recipe.difficulty) >= 0) &&
      (!mealSlots.length || recipe.mealSlots.some(function (slot) { return mealSlots.indexOf(slot) >= 0; })) &&
      (!favoriteOnly || favorites.indexOf(recipe.id) >= 0);
  }));
}

function suggestRecipes(journal, catalog, day, mealSlot) {
  var cooking = require('./cooking');
  var journalModel = require('./journal');
  var source = catalogSource(catalog);
  if (!journalModel.validDay(day) || ['breakfast', 'lunch', 'dinner'].indexOf(mealSlot) < 0) {
    throw new Error('日期或餐次无效');
  }
  var safeJournal = journal && typeof journal === 'object' ? journal : journalModel.newJournal();
  if (!Array.isArray(safeJournal.meals)) { safeJournal = Object.assign({}, safeJournal, { meals: [] }); }
  if (!safeJournal.local || typeof safeJournal.local !== 'object') { safeJournal.local = { cooking: [] }; }
  if (!Array.isArray(safeJournal.local.cooking)) { safeJournal.local = Object.assign({}, safeJournal.local, { cooking: [] }); }
  var favorites = favoriteIds(safeJournal.favorites);
  var latest = Object.create(null);
  cooking.cookedMeals(safeJournal).forEach(function (meal) {
    if (meal.day > day) { return; }
    meal.recipeIds.forEach(function (id) {
      if (!latest[id] || latest[id] < meal.day) { latest[id] = meal.day; }
    });
  });
  var recent = journalModel.shiftDay(day, -6);
  return source.recipes.map(function (recipe) {
    var lastCooked = latest[recipe.id];
    var score = (recipe.mealSlots.indexOf(mealSlot) >= 0 ? 8 : 0) +
      (!lastCooked || lastCooked < recent ? 4 : 0) +
      (favorites.indexOf(recipe.id) >= 0 ? 3 : 0) +
      (recipe.difficulty === 'easy' ? 2 : recipe.difficulty === 'medium' ? 1 : 0);
    var item = { recipe: clone(recipe), score: score };
    if (lastCooked) { item.lastCooked = lastCooked; }
    return item;
  }).sort(function (a, b) {
    return b.score - a.score || a.recipe.timeMinutes - b.recipe.timeMinutes ||
      (a.recipe.id < b.recipe.id ? -1 : a.recipe.id > b.recipe.id ? 1 : 0);
  });
}

module.exports = {
  CATALOG_STORAGE_KEY: CATALOG_STORAGE_KEY,
  SYNTHETIC_CATALOG: SYNTHETIC_CATALOG,
  BUNDLED_CATALOG: BUNDLED_CATALOG,
  isCatalog: isCatalog,
  bundledCatalog: bundledCatalog,
  loadCatalog: loadCatalog,
  refreshCatalog: refreshCatalog,
  findRecipe: findRecipe,
  isActiveRecipe: isActiveRecipe,
  recentRecipes: recentRecipes,
  searchRecipes: searchRecipes,
  filterRecipes: filterRecipes,
  suggestRecipes: suggestRecipes,
};
