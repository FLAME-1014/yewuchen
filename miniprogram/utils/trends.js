var model = require('./journal');
var cooking = require('./cooking');
function weekDates(day) {
  if (!model.validDay(day)) { throw new Error('请选择有效日期'); }
  var weekday = new Date(day + 'T12:00:00').getDay();
  var monday = model.shiftDay(day, -((weekday + 6) % 7));
  var dates = [];
  for (var index = 0; index < 7; index++) { dates.push(model.shiftDay(monday, index)); }
  return dates;
}
function periodDates(day, period) {
  if (!model.validDay(day)) { throw new Error('请选择有效日期'); }
  if (period === 'week') { return weekDates(day); }
  if (period !== 'month') { throw new Error('请选择周或月'); }
  var date = new Date(day.slice(0, 7) + '-01T12:00:00');
  var month = date.getMonth();
  var result = [];
  while (date.getMonth() === month) {
    result.push(model.dayKey(date));
    date.setDate(date.getDate() + 1);
  }
  return result;
}
function periodTrend(journal, day, period) {
  var days = periodDates(day, period).map(function (date) {
    return { day: date, water: 0, exercise: 0, sleep: 0, mealsCooked: 0, planCount: 0, completed: 0 };
  });
  var byDate = Object.create(null);
  days.forEach(function (row) { byDate[row.day] = row; });
  journal.entries.forEach(function (entry) {
    var row = byDate[entry.day];
    if (!row) { return; }
    if (entry.kind === 'water') { row.water += entry.amount; }
    else if (entry.kind === 'sport') { row.exercise += entry.amount; }
    else if (entry.kind === 'sleep') { row.sleep += entry.amount; }
  });
  cooking.cookedMeals(journal).forEach(function (meal) {
    if (byDate[meal.day]) { byDate[meal.day].mealsCooked++; }
  });
  journal.plans.forEach(function (plan) {
    if (!byDate[plan.day]) { return; }
    byDate[plan.day].planCount++;
    if (plan.done) { byDate[plan.day].completed++; }
  });
  var totals = { planCount: 0, completed: 0, water: 0, waterDays: 0, exercise: 0,
    exerciseRecorded: false, sleepDays: 0, averageSleep: 0 };
  var mealsCooked = 0;
  var cookingDays = 0;
  var sleepMinutes = 0;
  days.forEach(function (row) {
    totals.planCount += row.planCount;
    totals.completed += row.completed;
    totals.water += row.water;
    totals.exercise += row.exercise;
    sleepMinutes += row.sleep;
    mealsCooked += row.mealsCooked;
    if (row.water > 0) { totals.waterDays++; }
    if (row.sleep > 0) { totals.sleepDays++; }
    if (row.mealsCooked > 0) { cookingDays++; }
  });
  totals.exerciseRecorded = totals.exercise > 0;
  totals.averageSleep = totals.sleepDays ? Math.round(sleepMinutes / totals.sleepDays) : 0;
  return { days: days, totals: totals, mealsCooked: mealsCooked, cookingDays: cookingDays };
}
function cookingStreak(journal, day) {
  if (!model.validDay(day)) { throw new Error('日期无效'); }
  var dates = Object.create(null);
  cooking.cookedMeals(journal).forEach(function (meal) { dates[meal.day] = true; });
  var count = 0;
  for (var current = day; dates[current]; current = model.shiftDay(current, -1)) { count++; }
  return count;
}

module.exports = { weekDates: weekDates, periodTrend: periodTrend, cookingStreak: cookingStreak };
