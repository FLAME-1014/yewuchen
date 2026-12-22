var MAX_SHARE_PATH_LENGTH = 2200;
var MAX_SHARE_ITEMS = 60;
var MAX_SHARE_SOURCES = 4;
var MAX_SHARE_NOTES = 40;
var MAX_RECIPE_ID_LENGTH = 120;

function text(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= (maxLength || 160);
}

function recipeShare(recipe, servings) {
  if (!recipe || typeof recipe.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(recipe.id) ||
    recipe.id.length > MAX_RECIPE_ID_LENGTH || !text(recipe.name, 100) ||
    !Number.isInteger(servings) || servings < 1 || servings > 12) {
    throw new Error('这道公开菜谱暂时无法分享');
  }
  var result = {
    title: recipe.name.trim() + ' · 一人食菜谱',
    path: '/pages/recipe/index?id=' + encodeURIComponent(recipe.id) + '&servings=' + servings,
  };
  if (typeof recipe.cover === 'string' && new RegExp('^/pages/recipes/photos/[a-z0-9-]+[.]jpg$').test(recipe.cover)) {
    result.imageUrl = recipe.cover;
  }
  if (result.path.length > MAX_SHARE_PATH_LENGTH) { throw new Error('这道菜的分享链接过长，暂时无法通过小程序卡片分享'); }
  return result;
}

function validItems(items) {
  return Array.isArray(items) && items.length > 0 && items.length <= MAX_SHARE_ITEMS && items.every(function (item) {
    return item && text(item.name, 80) && text(item.unit, 24) &&
      typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0;
  });
}

function shoppingShare(items, sources, notes) {
  if (!validItems(items)) { throw new Error('没有可分享的待买食材'); }
  var sourceRows = (Array.isArray(sources) ? sources : []).filter(function (source) {
    return source && text(source.name, 100) && text(source.servingsText, 100);
  }).map(function (source) {
    return { name: source.name, servingsText: source.servingsText };
  });
  if (sourceRows.length > MAX_SHARE_SOURCES) { throw new Error('来源菜谱过多，暂时无法通过小程序卡片分享'); }
  var noteRows = (Array.isArray(notes) ? notes : []).filter(function (note) { return text(note, 240); }).slice(0, MAX_SHARE_NOTES);
  var payload = {
    version: 1,
    items: items.map(function (item) { return { name: item.name, quantity: item.quantity, unit: item.unit }; }),
    sources: sourceRows,
    notes: noteRows,
  };
  var path = '/pages/shopping/index?shared=' + encodeURIComponent(JSON.stringify(payload));
  if (path.length > MAX_SHARE_PATH_LENGTH) { throw new Error('这份清单较长，暂时无法通过小程序卡片分享'); }
  var names = sourceRows.map(function (source) { return source.name; });
  return { title: '待买清单' + (names.length ? ' · ' + names.join('、').slice(0, 38) : ''), path: path };
}

function readShoppingShare(query) {
  if (typeof query !== 'string' || query.length === 0 || query.length > MAX_SHARE_PATH_LENGTH) { return null; }
  var payload;
  try { payload = JSON.parse(query); }
  catch (error) {
    try { payload = JSON.parse(decodeURIComponent(query)); }
    catch (decodeError) { return null; }
  }
  if (!payload || payload.version !== 1 || !validItems(payload.items) ||
    !Array.isArray(payload.sources) || payload.sources.length > MAX_SHARE_SOURCES ||
    !payload.sources.every(function (source) { return source && text(source.name, 100) && text(source.servingsText, 100); }) ||
    !Array.isArray(payload.notes) || payload.notes.length > MAX_SHARE_NOTES ||
    !payload.notes.every(function (note) { return text(note, 240); })) {
    return null;
  }
  return {
    items: payload.items.map(function (item) { return { name: item.name, quantity: item.quantity, unit: item.unit }; }),
    sources: payload.sources.map(function (source) { return { name: source.name, servingsText: source.servingsText }; }),
    notes: payload.notes.slice(),
  };
}

module.exports = {
  MAX_SHARE_PATH_LENGTH: MAX_SHARE_PATH_LENGTH,
  MAX_SHARE_SOURCES: MAX_SHARE_SOURCES,
  recipeShare: recipeShare,
  shoppingShare: shoppingShare,
  readShoppingShare: readShoppingShare,
};
