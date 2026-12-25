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
  var log = { id: existing ? existing.id : model.uniqueId(), day: meal.day, selfCooked: true,
    slot: meal.mealSlot || (existing && existing.slot) || slotAt(new Date().getHours()),
    recipeIds: meal.selected.slice(), mealId: meal.id };
  if (input.removePhoto !== true) {
    var photoId = input.photoId || (existing && existing.photoId);
    var photoMime = input.photoMime || (existing && existing.photoMime);
    if (photoId && photoMime) {
      log.photoId = photoId; log.photoMime = photoMime;
      if (!input.photoId && existing && existing.photoUnavailable === true) { log.photoUnavailable = true; }
    }
  }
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
  var cookedLogs = logs.filter(function (log) { return log.selfCooked !== false; });
  var result = cookedLogs.slice();
  var linked = cookedLogs.filter(function (log) { return log.mealId !== undefined; }).map(function (log) { return log.mealId; });
  var standalone = cookedLogs.filter(function (log) { return log.mealId === undefined; });
  var unlinked = journal.meals.filter(function (meal) { return meal.phase === 'done' && linked.indexOf(meal.id) < 0; });
  standalone.forEach(function (log) {
    var matching = unlinked.filter(function (meal) { return meal.day === log.day && sameDishes(meal.selected, log.recipeIds); });
    var matchingLogs = standalone.filter(function (row) { return row.day === log.day && sameDishes(row.recipeIds, log.recipeIds); });
    if (matching.length === 1 && matchingLogs.length === 1) { linked.push(matching[0].id); }
  });
  journal.meals.forEach(function (meal) {
    if (meal.phase === 'done' && linked.indexOf(meal.id) < 0) {
      var row = { day: meal.day, recipeIds: meal.selected.slice(), mealId: meal.id, selfCooked: true };
      if (meal.mealSlot) { row.slot = meal.mealSlot; }
      result.push(row);
    }
  });
  return result;
}
function todayCooking(journal, day) {
  return cookedMeals(journal).filter(function (meal) { return meal.day === day; });
}
function mealRecords(journal) {
  return cookedMeals(journal).concat(records(journal).filter(function (log) { return log.selfCooked === false; }))
    .sort(function (a, b) {
      var slotA = typeof a.slot === 'string' ? a.slot : '';
      var slotB = typeof b.slot === 'string' ? b.slot : '';
      return a.day.localeCompare(b.day) || slotA.localeCompare(slotB);
    });
}
function todayMeals(journal, day) {
  return mealRecords(journal).filter(function (meal) { return meal.day === day; });
}
function snapshot(row) { return row ? JSON.stringify(row) : ''; }
function findLog(journal, id) {
  return records(journal).filter(function (log) { return log.id === id; })[0];
}
function quickSlotConflict(journal, day, slot, ignoreId) {
  var logConflict = records(journal).filter(function (log) { return log.day === day && log.slot === slot && log.id !== ignoreId; })[0];
  if (logConflict) { return logConflict; }
  return (journal.meals || []).filter(function (meal) {
    return meal.day === day && meal.mealSlot === slot && ['list', 'cook', 'done'].indexOf(meal.phase) >= 0;
  })[0];
}
function hasQuickSlotConflict(journal, day, slot, ignoreId) {
  return !!quickSlotConflict(journal, day, slot, ignoreId);
}
function mergeQuickState(journal, input, expectedState) {
  var current = journal.life.states.filter(function (row) { return row.day === input.day; })[0];
  if (snapshot(current) !== expectedState) { throw new Error('当天状态已在其他入口变化，请重新打开；补记表单仍保留'); }
  var mood = integer(input.mood) && input.mood >= 1 && input.mood <= 5 ? input.mood : current ? current.mood : null;
  var energy = integer(input.energy) && input.energy >= 1 && input.energy <= 5 ? input.energy : current ? current.energy : null;
  var note = typeof input.note === 'string' && input.note.trim() ? input.note.trim() : current ? current.note : '';
  if (mood === null && energy === null && !note) { return; }
  var next = { id: input.day, day: input.day, mood: mood, energy: energy, note: note };
  if (current) { journal.life.states[journal.life.states.indexOf(current)] = next; }
  else { journal.life.states.push(next); }
}
function applyQuickMeal(journal, input) {
  if (!input || !model.validDay(input.day) || input.day > model.dayKey(new Date())) { throw new Error('请选择今天或过去的有效日期'); }
  if (!validSlot(input.slot)) { throw new Error('请选择早餐、午餐或晚餐'); }
  if (typeof input.manualMealName !== 'string' || !input.manualMealName.trim()) { throw new Error('请填写一行餐食描述'); }
  var logs = records(journal);
  var current = input.id ? findLog(journal, input.id) : undefined;
  if (input.id && (!current || current.selfCooked !== false || snapshot(current) !== input.expectedMeal)) {
    throw new Error('这条补记已变化或不再存在，请重新打开；填写仍保留');
  }
  if (!input.id && input.expectedMeal) { throw new Error('这条补记已变化，请重新打开；填写仍保留'); }
  var conflict = quickSlotConflict(journal, input.day, input.slot, current && current.id);
  if (conflict) { throw new Error('这个餐次已有餐食记录，未覆盖原记录；请查看历史或选择其他餐次'); }
  if (current && records(journal).some(function (log) { return log.id !== current.id && log.day === input.day && log.slot === input.slot; })) {
    throw new Error('这个餐次已有餐食记录，未覆盖原记录；请查看历史或选择其他餐次');
  }
  mergeQuickState(journal, input, input.expectedState || '');
  var saved = { id: current ? current.id : model.uniqueId(), day: input.day, slot: input.slot, recipeIds: [],
    selfCooked: false, manualMealName: input.manualMealName.trim() };
  if (!input.removePhoto && input.photoId && input.photoMime) {
    saved.photoId = input.photoId; saved.photoMime = input.photoMime;
    if (input.photoUnavailable === true) { saved.photoUnavailable = true; }
  } else if (!input.removePhoto && current && current.photoId && !input.photoId) {
    saved.photoId = current.photoId; saved.photoMime = current.photoMime;
    if (current.photoUnavailable === true) { saved.photoUnavailable = true; }
  }
  if (current) { logs[logs.indexOf(current)] = saved; }
  else { logs.push(saved); }
  return saved;
}
function commitMutation(updater) {
  var state = require('./state');
  var mutationError;
  var result = state.updateJournal(function (journal) {
    try { updater(journal); }
    catch (error) { mutationError = error; throw error; }
  });
  if (!result.ok && mutationError) { result.error = { code: 'conflict-or-invalid', message: mutationError.message || '请核对填写内容' }; }
  return result;
}
function commitQuickMeal(input) {
  var saved;
  var result = commitMutation(function (journal) { saved = applyQuickMeal(journal, input); });
  if (result.ok) { result.meal = saved; }
  return result;
}
function applyDeleteQuickMeal(journal, id, expected) {
  var row = findLog(journal, id);
  if (!row || row.selfCooked !== false || snapshot(row) !== expected) {
    throw new Error('这条补记已变化或不再存在，请重新读取后重试');
  }
  journal.local.cooking = journal.local.cooking.filter(function (log) { return log.id !== id; });
  return JSON.parse(JSON.stringify(row));
}
function commitDeleteQuickMeal(id, expected) {
  var removed;
  var result = commitMutation(function (journal) { removed = applyDeleteQuickMeal(journal, id, expected); });
  if (result.ok) { result.removed = removed; result.afterSnapshot = JSON.stringify(result.journal); }
  return result;
}
function applyUndoQuickMeal(journal, removed, expectedAfter) {
  if (!removed || JSON.stringify(journal) !== expectedAfter) {
    throw new Error('删除后本机记录已有变化，不能安全撤销；请从历史核对');
  }
  if (findLog(journal, removed.id) || quickSlotConflict(journal, removed.day, removed.slot)) {
    throw new Error('这个餐次已有新记录，不能恢复旧补记；请从历史核对');
  }
  journal.local.cooking.push(JSON.parse(JSON.stringify(removed)));
}
function commitUndoQuickMeal(removed, expectedAfter) {
  return commitMutation(function (journal) { applyUndoQuickMeal(journal, removed, expectedAfter); });
}
module.exports = {
  slotAt: slotAt, newMeal: newMeal, applySelections: applySelections, nextCookingStep: nextCookingStep,
  startCooking: startCooking, finishMeal: finishMeal, resumeMeal: resumeMeal, cookedMeals: cookedMeals,
  cookingLogForMeal: cookingLogForMeal, todayCooking: todayCooking, mealRecords: mealRecords, todayMeals: todayMeals,
  snapshot: snapshot, applyQuickMeal: applyQuickMeal, commitQuickMeal: commitQuickMeal,
  hasQuickSlotConflict: hasQuickSlotConflict,
  applyDeleteQuickMeal: applyDeleteQuickMeal, commitDeleteQuickMeal: commitDeleteQuickMeal,
  applyUndoQuickMeal: applyUndoQuickMeal, commitUndoQuickMeal: commitUndoQuickMeal
};
