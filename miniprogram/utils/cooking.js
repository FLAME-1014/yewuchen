var model = require('./journal');
var shopping = require('./shopping');

function integer(value) { return typeof value === 'number' && isFinite(value) && Math.floor(value) === value; }
function validSlot(value) { return ['breakfast', 'lunch', 'dinner'].indexOf(value) >= 0; }
function slotAt(hour) {
  if (!integer(hour) || hour < 0 || hour > 23) { throw new Error('小时无效'); }
  return hour < 10 ? 'breakfast' : hour < 16 ? 'lunch' : 'dinner';
}
function newMeal(day, mealSlot) {
  if (!model.validDay(day)) { throw new Error('请选择有效日期'); }
  var slot = mealSlot === undefined ? slotAt(new Date().getHours()) : mealSlot;
  if (!validSlot(slot)) { throw new Error('请选择有效餐次'); }
  return { id: model.uniqueId(), day: day, mealSlot: slot, selected: [], selections: [],
    items: [], bought: [], cards: [], step: 0, phase: 'pick' };
}
function applySelections(meal, catalog, selections) {
  if (!meal || ['pick', 'list'].indexOf(meal.phase) < 0) { throw new Error('只能修改尚未开始的餐食'); }
  if (!Array.isArray(selections) || selections.length < 1 || selections.length > 2) { throw new Error('一餐请选择 1 至 2 道菜'); }
  var ids = [];
  selections.forEach(function (selection) {
    if (!selection || typeof selection.recipeId !== 'string' || !selection.recipeId.trim() ||
      ids.indexOf(selection.recipeId) >= 0) { throw new Error('请选择不同的菜谱'); }
    if (!integer(selection.servings) || selection.servings < 1 || selection.servings > shopping.MAX_SERVINGS) {
      throw new Error('每道菜的份数须为 1 至 12 的整数');
    }
    ids.push(selection.recipeId);
  });
  var recipes = Array.isArray(catalog) ? catalog : catalog.recipes;
  var cards = ids.map(function (id) {
    var recipe = recipes.filter(function (row) { return row.id === id; })[0];
    if (!recipe || !Array.isArray(recipe.steps) || !recipe.steps.length ||
      !recipe.steps.every(function (step) { return typeof step === 'string' && step.trim(); })) {
      throw new Error('找不到菜谱或有效的烹饪步骤');
    }
    return { id: id, name: recipe.name, steps: recipe.steps.slice() };
  });
  var list = shopping.groceriesForServings(recipes, selections, meal.items, meal.bought);
  // 所有校验及清单计算成功后才改变餐食，拒绝操作不会丢失原清单。
  meal.selected = ids;
  meal.selections = selections.map(function (selection) {
    return { recipeId: selection.recipeId, servings: selection.servings };
  });
  meal.items = list.items;
  meal.bought = list.boughtKeys;
  meal.cards = cards;
  meal.step = 0;
  meal.phase = 'list';
  return meal;
}
function stepCount(meal) {
  return meal && Array.isArray(meal.cards) ? meal.cards.reduce(function (total, card) {
    return total + (card && Array.isArray(card.steps) ? card.steps.length : 0);
  }, 0) : 0;
}
function nextCookingStep(meal, delta) {
  var last = Math.max(0, stepCount(meal) - 1);
  var step = meal && integer(meal.step) ? meal.step : 0;
  var movement = integer(delta) ? delta : 0;
  return Math.max(0, Math.min(last, step + movement));
}
function purchaseError(meal) {
  if (!meal || !Array.isArray(meal.items) || !Array.isArray(meal.bought)) {
    return '采购清单无效，请重新核对';
  }
  var keys = [];
  var item;
  var key;
  var boughtKeys = [];
  for (var index = 0; index < meal.items.length; index += 1) {
    item = meal.items[index];
    if (!item || typeof item.name !== 'string' || !item.name.trim() ||
      typeof item.unit !== 'string' || !item.unit.trim() || typeof item.key !== 'string' ||
      item.key !== JSON.stringify([item.name, item.unit]) || keys.indexOf(item.key) >= 0) {
      return '采购清单无效，请重新核对';
    }
    keys.push(item.key);
  }
  if (!keys.length) { return '采购清单为空，请先生成清单'; }
  for (var boughtIndex = 0; boughtIndex < meal.bought.length; boughtIndex += 1) {
    key = meal.bought[boughtIndex];
    if (typeof key !== 'string' || keys.indexOf(key) < 0 || boughtKeys.indexOf(key) >= 0) {
      return '采购状态无效，请重新核对清单';
    }
    boughtKeys.push(key);
  }
  return boughtKeys.length === keys.length ? '' : '请先买齐采购清单';
}
function cookingCardsReady(meal) {
  if (!meal || !Array.isArray(meal.selected) || !meal.selected.length || meal.selected.length > 2 ||
    !meal.selected.every(function (id, index) {
      return typeof id === 'string' && id.trim() && meal.selected.indexOf(id) === index;
    }) || !Array.isArray(meal.cards) || meal.cards.length !== meal.selected.length) {
    return false;
  }
  return meal.cards.every(function (card, index) {
    return card && card.id === meal.selected[index] && Array.isArray(card.steps) && card.steps.length > 0 &&
      card.steps.every(function (step) { return typeof step === 'string' && step.trim(); });
  });
}
function startCooking(meal) {
  if (!meal || ['list', 'cook'].indexOf(meal.phase) < 0 || !model.validDay(meal.day) ||
    !cookingCardsReady(meal) || !stepCount(meal)) {
    throw new Error('请先选菜并生成清单');
  }
  if (meal.day > model.dayKey(new Date())) { throw new Error('这餐还未到安排日期'); }
  var shoppingError = purchaseError(meal);
  if (shoppingError) { throw new Error(shoppingError); }
  if (meal.phase === 'list') {
    if (!integer(meal.step) || meal.step !== 0) { throw new Error('烹饪进度无效，请重新打开本餐'); }
    meal.step = 0;
  } else if (!integer(meal.step) || meal.step < 0 || meal.step >= stepCount(meal)) {
    throw new Error('烹饪进度无效，请重新打开本餐');
  }
  meal.phase = 'cook';
  return meal;
}
function sameDishes(a, b) {
  return a.length === b.length && a.every(function (id) { return b.indexOf(id) >= 0; });
}
function records(journal) { return journal.local && Array.isArray(journal.local.cooking) ? journal.local.cooking : []; }
function cookingLogForMeal(journal, mealId) {
  var logs = records(journal);
  var linked = logs.filter(function (log) { return log.mealId === mealId; })[0];
  if (linked) { return linked; }
  var meal = journal.meals.filter(function (row) { return row.id === mealId && row.phase === 'done'; })[0];
  if (!meal) { return undefined; }
  var standalone = logs.filter(function (log) {
    return log.mealId === undefined && log.day === meal.day && sameDishes(log.recipeIds, meal.selected);
  });
  var matches = journal.meals.filter(function (row) {
    return row.phase === 'done' && row.day === meal.day && sameDishes(row.selected, meal.selected) &&
      !logs.some(function (log) { return log.mealId === row.id; });
  });
  return standalone.length === 1 && matches.length === 1 ? standalone[0] : undefined;
}
function finishMeal(journal, mealId, input) {
  input = input || {};
  var meal = journal.meals.filter(function (row) { return row.id === mealId; })[0];
  if (!meal || ['cook', 'done'].indexOf(meal.phase) < 0 || !meal.selected.length || !stepCount(meal)) {
    throw new Error('请选择已开始或已完成的餐食');
  }
  if (!model.validDay(meal.day) || meal.day > model.dayKey(new Date())) {
    throw new Error('这餐还未到安排日期');
  }
  if (input.rating !== undefined && (!integer(input.rating) || input.rating < 1 || input.rating > 5)) {
    throw new Error('评分须为 1 至 5 星');
  }
  if (input.actualMinutes !== undefined && (!integer(input.actualMinutes) || input.actualMinutes <= 0 || input.actualMinutes > 9007199254740991)) {
    throw new Error('实际用时须为正整数分钟');
  }
  var existing = cookingLogForMeal(journal, mealId);
  var log = { id: existing ? existing.id : model.uniqueId(), day: meal.day,
    slot: meal.mealSlot || (existing && existing.slot) || slotAt(new Date().getHours()),
    recipeIds: meal.selected.slice(), mealId: meal.id };
  var rating = input.rating !== undefined ? input.rating : existing && existing.rating;
  var minutes = input.actualMinutes !== undefined ? input.actualMinutes : existing && existing.actualMinutes;
  if (rating !== undefined) { log.rating = rating; }
  if (minutes !== undefined) { log.actualMinutes = minutes; }
  if (!journal.local) { journal.local = model.newJournal().local; }
  if (!Array.isArray(journal.local.cooking)) { journal.local.cooking = []; }
  var index = existing ? journal.local.cooking.indexOf(existing) : -1;
  if (index < 0) { journal.local.cooking.push(log); }
  else { journal.local.cooking[index] = log; }
  meal.phase = 'done';
  meal.step = stepCount(meal) - 1;
  return { journal: journal, log: log };
}
function resumeMeal(journal, today) {
  var phases = ['cook', 'list', 'done'];
  for (var index = 0; index < phases.length; index++) {
    var phase = phases[index];
    var found = journal.meals.filter(function (meal) {
      return meal.phase === phase && (phase !== 'done' || meal.day === today);
    });
    if (found.length) { return found[found.length - 1]; }
  }
  return undefined;
}
function cookedMeals(journal) {
  var logs = records(journal);
  var result = logs.slice();
  var linked = logs.filter(function (log) { return log.mealId !== undefined; }).map(function (log) { return log.mealId; });
  var standalone = logs.filter(function (log) { return log.mealId === undefined; });
  var unlinked = journal.meals.filter(function (meal) { return meal.phase === 'done' && linked.indexOf(meal.id) < 0; });
  standalone.forEach(function (log) {
    var matching = unlinked.filter(function (meal) { return meal.day === log.day && sameDishes(meal.selected, log.recipeIds); });
    var matchingLogs = standalone.filter(function (row) { return row.day === log.day && sameDishes(row.recipeIds, log.recipeIds); });
    if (matching.length === 1 && matchingLogs.length === 1) { linked.push(matching[0].id); }
  });
  journal.meals.forEach(function (meal) {
    if (meal.phase === 'done' && linked.indexOf(meal.id) < 0) {
      var row = { day: meal.day, recipeIds: meal.selected.slice(), mealId: meal.id };
      if (meal.mealSlot) { row.slot = meal.mealSlot; }
      result.push(row);
    }
  });
  return result;
}
function todayCooking(journal, day) {
  return cookedMeals(journal).filter(function (meal) { return meal.day === day; });
}

module.exports = {
  slotAt: slotAt, newMeal: newMeal, applySelections: applySelections, nextCookingStep: nextCookingStep,
  startCooking: startCooking, finishMeal: finishMeal, resumeMeal: resumeMeal, cookedMeals: cookedMeals,
  cookingLogForMeal: cookingLogForMeal, todayCooking: todayCooking
};
