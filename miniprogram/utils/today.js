var model = require('./journal');
var catalogModule = require('./catalog');
var cooking = require('./cooking');
var trends = require('./trends');
function todayCardData(journal, catalog, now) {
  now = now || new Date();
  var day = model.dayKey(now);
  var source = Array.isArray(catalog) ? catalog :
    (catalog && Array.isArray(catalog.recipes) ? catalog.recipes : catalogModule.loadCatalog().recipes);
  var slot = cooking.slotAt(now.getHours());
  var weekly = trends.periodTrend(journal, day, 'week');
  var progress = weekly.days.filter(function (row) { return row.day === day; })[0];
  var waterGoalMl = journal.local ? journal.local.waterGoalMl : 0;
  var done = cooking.todayCooking(journal, day);
  var mealViews = ['breakfast', 'lunch', 'dinner'].map(function (mealSlot) {
    var meals = journal.meals.filter(function (meal) { return meal.day === day && meal.mealSlot === mealSlot; });
    var finished = done.filter(function (meal) {
      if (meal.slot === mealSlot) { return true; }
      return journal.meals.some(function (plan) { return plan.id === meal.mealId && plan.mealSlot === mealSlot; });
    });
    var meal = meals.length ? meals[meals.length - 1] : undefined;
    return { slot: mealSlot, cooked: finished.length > 0 || !!(meal && meal.phase === 'done'),
      meal: meal, log: finished.length ? finished[finished.length - 1] : (meal ? cooking.cookingLogForMeal(journal, meal.id) : undefined) };
  });
  var todayMeals = journal.meals.filter(function (meal) { return meal.day === day && meal.phase !== 'done'; });
  var activeMeal = todayMeals.filter(function (meal) { return meal.phase === 'cook'; })[0] ||
    (todayMeals.length ? todayMeals[todayMeals.length - 1] : undefined);
  var result = { progress: progress, waterGoalMl: waterGoalMl, streakDays: trends.cookingStreak(journal, day),
    slot: slot, recommendation: catalogModule.suggestRecipes(journal, source, day, slot)[0],
    mealViews: mealViews };
  if (waterGoalMl) { result.waterRemainingMl = Math.max(0, waterGoalMl - progress.water); }
  if (activeMeal) { result.activeMeal = activeMeal; }
  return result;
}

module.exports = { todayCardData: todayCardData };
