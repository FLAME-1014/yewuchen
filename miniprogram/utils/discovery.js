function ingredientNames(recipe) {
  var parts = Array.isArray(recipe.ingredients) ? recipe.ingredients.map(function (part) { return part.name; }) : [];
  var extras = Array.isArray(recipe.extraIngredientNames) ? recipe.extraIngredientNames : [];
  var result = [];
  parts.concat(extras).forEach(function (name) {
    if (typeof name === 'string' && name.trim() && result.indexOf(name) < 0) { result.push(name); }
  });
  return result;
}
function availableIngredients(catalog) {
  var source = Array.isArray(catalog) ? catalog : catalog.recipes;
  var names = [];
  source.forEach(function (recipe) {
    ingredientNames(recipe).forEach(function (name) { if (names.indexOf(name) < 0) { names.push(name); } });
  });
  return names;
}
function findRecipes(catalog, selectedNames, maxMinutes) {
  var source = Array.isArray(catalog) ? catalog : catalog.recipes;
  var selected = Array.isArray(selectedNames) ? selectedNames : [];
  var results = [];
  source.forEach(function (recipe) {
    if (typeof maxMinutes === 'number' && maxMinutes > 0 && recipe.timeMinutes > maxMinutes) { return; }
    var names = ingredientNames(recipe);
    var matched = names.filter(function (name) { return selected.indexOf(name) >= 0; });
    if (selected.length && !matched.length) { return; }
    results.push({ recipe: recipe, matched: matched, missing: selected.length ? names.filter(function (name) {
      return selected.indexOf(name) < 0;
    }) : [] });
  });
  return results.sort(function (a, b) {
    return (selected.length ? a.missing.length - b.missing.length : 0) ||
      a.recipe.timeMinutes - b.recipe.timeMinutes ||
      (a.recipe.id < b.recipe.id ? -1 : a.recipe.id > b.recipe.id ? 1 : 0);
  });
}

module.exports = { availableIngredients: availableIngredients, findRecipes: findRecipes };
