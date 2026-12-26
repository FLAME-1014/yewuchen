// Journal v3：日期按设备当地日历保存，健康记录和餐食只留在本机。
var sequence = 0;
var MAX_INTEGER = 9007199254740991;

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function text(value) { return typeof value === 'string' && value.trim().length > 0; }
function finite(value) { return typeof value === 'number' && isFinite(value); }
function integer(value) { return finite(value) && Math.floor(value) === value && Math.abs(value) <= MAX_INTEGER; }
function strings(value) { return Array.isArray(value) && value.every(text); }
function distinct(value) {
  return value.every(function (item, index) { return value.indexOf(item) === index; });
}
function cleanStrings(value) {
  return Array.isArray(value) ? value.filter(function (item, index) {
    return text(item) && value.indexOf(item) === index;
  }) : [];
}
function rows(value, predicate, key) {
  var seen = Object.create(null);
  return (Array.isArray(value) ? value : []).filter(function (row) {
    if (!predicate(row)) { return false; }
    var id = key ? key(row) : row.id;
    if (seen[id]) { return false; }
    seen[id] = true;
    return true;
  });
}
function slot(value) { return ['breakfast', 'lunch', 'dinner'].indexOf(value) >= 0; }
function two(value) { return value < 10 ? '0' + value : String(value); }

function newJournal() {
  return {
    version: 3, entries: [], meals: [], favorites: [], plans: [],
    local: { recipes: [], cooking: [], mealNotes: [], waterGoalMl: 0, sleepGoalMinutes: 480, workoutGoalMinutes: 30 },
    life: { series: [], occurrences: [], states: [], reminders: [] }
  };
}
function dayKey(date) {
  if (!date || !finite(date.getTime())) { return ''; }
  var year = String(date.getFullYear());
  while (year.length < 4) { year = '0' + year; }
  return year + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate());
}
function validDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    dayKey(new Date(value + 'T12:00:00')) === value;
}
function shiftDay(day, delta) {
  if (!validDay(day) || !integer(delta)) { return ''; }
  var date = new Date(day + 'T12:00:00');
  date.setDate(date.getDate() + delta);
  return dayKey(date);
}
function uniqueId() {
  sequence = (sequence + 1) % MAX_INTEGER;
  return String(Date.now()) + '-' + sequence.toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}
function sleepMinutes(day, start, end) {
  var clock = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!validDay(day) || !clock.test(start) || !clock.test(end) || start === end) { return 0; }
  var from = start > end ? shiftDay(day, -1) : day;
  return (new Date(day + 'T' + end + ':00').getTime() -
    new Date(from + 'T' + start + ':00').getTime()) / 60000;
}

function validEntry(row) {
  if (!record(row) || !text(row.id) || !validDay(row.day) || !integer(row.amount) || row.amount <= 0 ||
    typeof row.label !== 'string' || typeof row.start !== 'string' || typeof row.end !== 'string' ||
    ((row.source === undefined) !== (row.sourceId === undefined)) ||
    (row.source !== undefined && (!text(row.source) || !text(row.sourceId))) ||
    (row.zoneId !== undefined && !text(row.zoneId))) { return false; }
  if (row.kind === 'sleep') {
    var clock = /^([01]\d|2[0-3]):[0-5]\d$/;
    return clock.test(row.start) && clock.test(row.end) && row.start !== row.end;
  }
  return row.kind === 'water' || (row.kind === 'sport' && text(row.label));
}
function validPlan(row) {
  return record(row) && text(row.id) && validDay(row.day) && text(row.title) && typeof row.done === 'boolean';
}
function validItem(row) {
  return record(row) && text(row.name) && text(row.unit) &&
    row.key === JSON.stringify([row.name, row.unit]) && finite(row.quantity) && row.quantity > 0 &&
    strings(row.sources) && distinct(row.sources);
}
function validCard(row) {
  return record(row) && text(row.id) && text(row.name) && strings(row.steps) && row.steps.length > 0;
}
function validMeal(row) {
  if (!record(row) || !text(row.id) || !validDay(row.day) ||
    (row.mealSlot !== undefined && !slot(row.mealSlot)) ||
    !strings(row.selected) || row.selected.length > 2 || !distinct(row.selected) ||
    (row.selections !== undefined && (!Array.isArray(row.selections) || row.selections.length !== row.selected.length ||
    !row.selections.every(function (selection, index) {
      return record(selection) && selection.recipeId === row.selected[index] &&
        integer(selection.servings) && selection.servings >= 1 && selection.servings <= 12;
    }))) || !Array.isArray(row.items) || !row.items.every(validItem) ||
    !distinct(row.items.map(function (item) { return item.key; })) || !strings(row.bought) ||
    !distinct(row.bought) || !row.bought.every(function (key) {
      return row.items.some(function (item) { return item.key === key; });
    }) || !Array.isArray(row.cards) || !row.cards.every(validCard) ||
    !distinct(row.cards.map(function (card) { return card.id; })) ||
    !integer(row.step) || row.step < 0 || ['pick', 'list', 'cook', 'done'].indexOf(row.phase) < 0) { return false; }
  if (row.phase === 'pick') { return row.step === 0 && row.cards.length === 0; }
  if (row.phase === 'list') {
    return row.step === 0 && (row.cards.length === 0 || (row.cards.length === row.selected.length &&
      row.cards.every(function (card, index) { return card.id === row.selected[index]; })));
  }
  var count = row.cards.reduce(function (total, card) { return total + card.steps.length; }, 0);
  return row.selected.length > 0 && row.cards.length === row.selected.length && row.step < count &&
    row.cards.every(function (card, index) { return card.id === row.selected[index]; });
}
function validLog(row) {
  return record(row) && text(row.id) && validDay(row.day) && slot(row.slot) && strings(row.recipeIds) &&
    row.recipeIds.length > 0 && distinct(row.recipeIds) && (row.mealId === undefined || text(row.mealId)) &&
    (row.rating === undefined || (integer(row.rating) && row.rating >= 1 && row.rating <= 5)) &&
    (row.actualMinutes === undefined || (integer(row.actualMinutes) && row.actualMinutes > 0));
}
function validMealNote(row) {
  return record(row) && text(row.id) && validDay(row.day) && slot(row.slot) &&
    (row.name === undefined || (text(row.name) && row.name.trim().length <= 60));
}
function mealSlotOccupied(journal, day, mealSlot, allowedNoteId) {
  var local = journal && journal.local ? journal.local : {};
  return (Array.isArray(local.mealNotes) && local.mealNotes.some(function (note) {
    return note.day === day && note.slot === mealSlot && note.id !== allowedNoteId;
  })) ||
    (Array.isArray(local.cooking) && local.cooking.some(function (log) {
      return log.day === day && log.slot === mealSlot;
    })) ||
    (Array.isArray(journal && journal.meals) && journal.meals.some(function (meal) {
      return meal.phase === 'done' && meal.day === day && meal.mealSlot === mealSlot;
    }));
}
function weekdays(value) {
  return Array.isArray(value) && value.length > 0 && distinct(value) &&
    value.every(function (day) { return integer(day) && day >= 1 && day <= 7; });
}
function validSeries(row) {
  return record(row) && text(row.id) && text(row.title) && ['plan', 'habit'].indexOf(row.kind) >= 0 &&
    validDay(row.startDay) && (row.endDay === '' || (validDay(row.endDay) && row.endDay >= row.startDay)) && weekdays(row.weekdays);
}
function validOccurrence(row) {
  return record(row) && text(row.seriesId) && validDay(row.day) &&
    row.id === row.seriesId + ':' + row.day && ['done', 'skipped'].indexOf(row.status) >= 0;
}
function score(value) { return value === null || (integer(value) && value >= 1 && value <= 5); }
function validState(row) {
  return record(row) && validDay(row.day) && row.id === row.day && score(row.mood) && score(row.energy) &&
    typeof row.note === 'string' && (row.mood !== null || row.energy !== null || text(row.note));
}
function validReminder(row) {
  return record(row) && text(row.id) && text(row.title) && ['water', 'activity', 'sleep'].indexOf(row.kind) >= 0 &&
    integer(row.hour) && row.hour >= 0 && row.hour <= 23 && integer(row.minute) && row.minute >= 0 && row.minute <= 59 &&
    weekdays(row.weekdays) && typeof row.enabled === 'boolean' &&
    (row.preferSystem === undefined || typeof row.preferSystem === 'boolean') &&
    (row.systemReminderId === undefined || (integer(row.systemReminderId) && row.systemReminderId >= 0)) &&
    (row.handledDay === undefined || validDay(row.handledDay)) &&
    (row.snoozeUntil === undefined || (integer(row.snoozeUntil) && row.snoozeUntil > 0));
}
function validRecipes(value) {
  return Array.isArray(value) && value.every(function (recipe) {
    return require('./catalog').isCatalog({ schemaVersion: 1, recipes: [recipe] });
  }) && distinct(value.map(function (recipe) { return recipe.id; }));
}
function validRows(value, predicate) {
  return Array.isArray(value) && value.every(predicate) && distinct(value.map(function (row) { return row.id; }));
}
function goal(value, min, max, step) {
  return integer(value) && value >= min && value <= max && value % step === 0;
}
function validate(value) {
  try {
    if (!record(value) || value.version !== 3 || !validRows(value.entries, validEntry) ||
      !validRows(value.meals, validMeal) || !strings(value.favorites) || !distinct(value.favorites) ||
      !validRows(value.plans, validPlan)) { return false; }
    var local = value.local;
    var life = value.life;
    if (!record(local) || !validRecipes(local.recipes) || !validRows(local.cooking, validLog) ||
      !distinct(local.cooking.map(function (log) { return log.mealId ? 'meal:' + log.mealId : log.day + ':' + log.slot; })) ||
      (local.mealNotes !== undefined && (!validRows(local.mealNotes, validMealNote) ||
        !distinct(local.mealNotes.map(function (note) { return note.day + ':' + note.slot; })))) ||
      !goal(local.waterGoalMl, 0, MAX_INTEGER, 1) || !goal(local.sleepGoalMinutes, 240, 720, 30) ||
      !goal(local.workoutGoalMinutes, 10, 120, 5) || !record(life) ||
      !validRows(life.series, validSeries) || !validRows(life.occurrences, validOccurrence) ||
      !validRows(life.states, validState) || !validRows(life.reminders, validReminder)) { return false; }
    return life.occurrences.every(function (row) {
      return life.series.some(function (series) { return series.id === row.seriesId; });
    });
  } catch (error) { return false; }
}

function normalizeMeal(raw) {
  if (!record(raw) || !text(raw.id) || !validDay(raw.day)) { return null; }
  var selections = Array.isArray(raw.selections) ? raw.selections : [];
  var selected = cleanStrings(Array.isArray(raw.selected) ? raw.selected : selections.map(function (row) {
    return row && row.recipeId;
  })).slice(0, 2);
  var meal = { id: raw.id, day: raw.day, selected: selected, selections: [], items: [], bought: [], cards: [], step: 0,
    phase: ['pick', 'list', 'cook', 'done'].indexOf(raw.phase) >= 0 ? raw.phase : 'pick' };
  if (slot(raw.mealSlot)) { meal.mealSlot = raw.mealSlot; }
  meal.selections = selected.map(function (id) {
    var found = selections.filter(function (row) { return record(row) && row.recipeId === id; })[0];
    var servings = found && finite(found.servings) ? Math.floor(found.servings) : 1;
    return { recipeId: id, servings: Math.max(1, Math.min(12, servings)) };
  });
  meal.items = rows((Array.isArray(raw.items) ? raw.items : []).map(function (item) {
    if (!record(item) || !text(item.name) || !text(item.unit) || !finite(item.quantity) || item.quantity <= 0) { return null; }
    return { key: JSON.stringify([item.name, item.unit]), name: item.name, unit: item.unit,
      quantity: item.quantity, sources: cleanStrings(item.sources) };
  }), validItem, function (item) { return item.key; });
  meal.bought = cleanStrings(raw.bought).filter(function (key) {
    return meal.items.some(function (item) { return item.key === key; });
  });
  var cards = rows(raw.cards, validCard);
  meal.cards = selected.map(function (id) {
    return cards.filter(function (card) { return card.id === id; })[0];
  }).filter(function (card) { return !!card; });
  var count = meal.cards.reduce(function (total, card) { return total + card.steps.length; }, 0);
  if (meal.phase === 'pick') { meal.cards = []; }
  if (meal.phase === 'list' && (meal.cards.length !== selected.length ||
    !meal.cards.every(function (card, index) { return card.id === selected[index]; }))) {
    meal.cards = [];
  }
  if (meal.phase === 'cook' || meal.phase === 'done') {
    if (!count || meal.cards.length !== selected.length) {
      meal.phase = selected.length ? 'list' : 'pick';
      meal.cards = [];
    }
    else { meal.step = Math.max(0, Math.min(count - 1, integer(raw.step) ? raw.step : 0)); }
  }
  return meal;
}
function normalize(raw) {
  var result = newJournal();
  try {
    var value = typeof raw === 'string' ? JSON.parse(raw) : JSON.parse(JSON.stringify(raw));
    if (!record(value)) { return result; }
    result.entries = rows(value.entries, validEntry);
    result.meals = rows((Array.isArray(value.meals) ? value.meals : []).map(normalizeMeal), validMeal);
    result.favorites = cleanStrings(value.favorites);
    result.plans = rows(value.plans, validPlan);
    var local = record(value.local) ? value.local : {};
    result.local.recipes = rows(local.recipes, function (recipe) { return validRecipes([recipe]); });
    result.local.cooking = rows(local.cooking, validLog);
    if (local.mealNotes !== undefined) {
      result.local.mealNotes = rows(local.mealNotes, validMealNote).filter(function (note, index, notes) {
        return notes.findIndex(function (row) { return row.day === note.day && row.slot === note.slot; }) === index;
      });
    }
    var logKeys = Object.create(null);
    result.local.cooking = result.local.cooking.filter(function (log) {
      var key = log.mealId ? 'meal:' + log.mealId : log.day + ':' + log.slot;
      if (logKeys[key]) { return false; }
      logKeys[key] = true;
      return true;
    });
    if (goal(local.waterGoalMl, 0, MAX_INTEGER, 1)) { result.local.waterGoalMl = local.waterGoalMl; }
    if (goal(local.sleepGoalMinutes, 240, 720, 30)) { result.local.sleepGoalMinutes = local.sleepGoalMinutes; }
    if (goal(local.workoutGoalMinutes, 10, 120, 5)) { result.local.workoutGoalMinutes = local.workoutGoalMinutes; }
    var life = record(value.life) ? value.life : {};
    result.life.series = rows(life.series, validSeries);
    result.life.occurrences = rows(life.occurrences, validOccurrence).filter(function (row) {
      return result.life.series.some(function (series) { return series.id === row.seriesId; });
    });
    result.life.states = rows(life.states, validState);
    result.life.reminders = rows(life.reminders, validReminder);
    return result;
  } catch (error) { return result; }
}

module.exports = {
  newJournal: newJournal, dayKey: dayKey, validDay: validDay, shiftDay: shiftDay, uniqueId: uniqueId,
  sleepMinutes: sleepMinutes, mealSlotOccupied: mealSlotOccupied, validate: validate, normalize: normalize
};
