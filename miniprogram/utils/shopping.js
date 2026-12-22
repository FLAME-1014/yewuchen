var MAX_SERVINGS = 12;
function finite(value) { return typeof value === 'number' && isFinite(value); }
function round(value) { return Math.round(value * 100) / 100; }
function toggleKey(keys, key) {
  return keys.indexOf(key) >= 0 ? keys.filter(function (item) { return item !== key; }) : keys.concat(key);
}
function groceriesForServings(recipes, selections, previous, boughtKeys) {
  var source = Array.isArray(recipes) ? recipes : recipes.recipes;
  var targets = [];
  var items = [];
  var byKey = Object.create(null);
  previous = previous || [];
  boughtKeys = boughtKeys || [];
  if (!Array.isArray(selections)) { throw new Error('请选择菜谱及份数'); }
  selections.forEach(function (selection) {
    if (!selection || !finite(selection.servings) || Math.floor(selection.servings) !== selection.servings ||
      selection.servings < 1 || selection.servings > MAX_SERVINGS) {
      throw new Error('每道菜的份数须为 1 至 12 的整数');
    }
    var target = targets.filter(function (row) { return row.recipeId === selection.recipeId; })[0];
    if (target) { target.servings += selection.servings; }
    else { targets.push({ recipeId: selection.recipeId, servings: selection.servings }); }
    target = targets.filter(function (row) { return row.recipeId === selection.recipeId; })[0];
    if (target.servings > MAX_SERVINGS) { throw new Error('每道菜的合计份数不能超过 12'); }
  });
  targets.forEach(function (target) {
    var recipe = source.filter(function (row) { return row.id === target.recipeId; })[0];
    if (!recipe) { throw new Error('找不到已选菜谱'); }
    var original = recipe.servings === undefined ? 1 : recipe.servings;
    if (!finite(original) || original <= 0 || Math.floor(original) !== original) { throw new Error('菜谱原方份数无效'); }
    var ratio = target.servings / original;
    recipe.ingredients.forEach(function (part) {
      var amount = round(part.quantity * ratio);
      if (!finite(part.quantity) || part.quantity <= 0 || !finite(amount)) { throw new Error('采购数量超出可计算范围'); }
      if (amount <= 0) { throw new Error('缩放后数量不足 0.01，请改用更小的单位'); }
      var key = JSON.stringify([part.name, part.unit]);
      var row = byKey[key];
      if (!row) {
        row = { key: key, name: part.name, unit: part.unit, quantity: 0, sources: [] };
        byKey[key] = row;
        items.push(row);
      }
      row.quantity = round(row.quantity + amount);
      if (!finite(row.quantity)) { throw new Error('采购数量超出可计算范围'); }
      if (row.sources.indexOf(recipe.name) < 0) { row.sources.push(recipe.name); }
    });
  });
  var retained = [];
  var increased = [];
  items.forEach(function (item) {
    if (boughtKeys.indexOf(item.key) < 0) { return; }
    var old = previous.filter(function (row) { return row.key === item.key; })[0];
    if (old && item.quantity <= old.quantity) { retained.push(item.key); }
    else if (old && increased.indexOf(item.name) < 0) { increased.push(item.name); }
  });
  return { items: items, boughtKeys: retained, increasedNames: increased };
}

module.exports = { MAX_SERVINGS: MAX_SERVINGS, groceriesForServings: groceriesForServings, toggleKey: toggleKey };
