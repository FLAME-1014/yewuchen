// Node 24: execute actual ArkTS pure cooking-review/check-in functions with local collaborators isolated.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const ets = join(__dirname, '../entry/src/main/ets');

function load(file, names, collaborators = {}) {
  const source = readFileSync(join(ets, file), 'utf8').replace(/^import\s+.*?;\r?\n/gm, '')
    .replace(/\bexport\s+(?=(?:interface|function|class|const|type)\b)/g, '');
  const runnable = stripTypeScriptTypes(`${source}\nglobalThis.__testExports = { ${names.join(', ')} };`);
  const context = {
    JSON, Number, String, Math, Array, Map, Set, Date, RegExp, Error,
    ...collaborators,
  };
  runInNewContext(runnable, context);
  return context.__testExports;
}

const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);
const validCookingLog = log => !!log && typeof log.id === 'string' && !!log.id && validDay(log.day) &&
  ['breakfast', 'lunch', 'dinner'].includes(log.slot) && Array.isArray(log.recipeIds) && log.recipeIds.length > 0 &&
  log.recipeIds.every(id => typeof id === 'string' && !!id) && new Set(log.recipeIds).size === log.recipeIds.length &&
  (log.rating === undefined || (Number.isSafeInteger(log.rating) && log.rating >= 1 && log.rating <= 5)) &&
  (log.actualMinutes === undefined || (Number.isSafeInteger(log.actualMinutes) && log.actualMinutes > 0));

const review = load('model/CookingReview.ets',
  ['parseCookingReview', 'cookingReviewSummary', 'updateCookingReview'], {
    positiveInteger: number => Number.isSafeInteger(number) && number > 0, validCookingLog,
  });
const cooking = load('model/Cooking.ets', ['checkIn', 'cookedMeals', 'cookingLogForMeal'], {
  mealSlot: slot => ['breakfast', 'lunch', 'dinner'].includes(slot),
  localData: journal => journal.local ?? (journal.local = { cooking: [] }),
  uniqueId: () => 'new-cooking-log', validCookingLog, validDay, shiftDay: () => '',
});

test('optional values are absent when the user skips both fields', () => {
  assert.deepEqual({ ...review.parseCookingReview('', 0) }, { actualMinutes: undefined, rating: undefined });
  assert.deepEqual({ ...review.parseCookingReview('   ', 0) }, { actualMinutes: undefined, rating: undefined });
  assert.equal(review.cookingReviewSummary(undefined), '实际用时：未记录 · 口味评分：未记录');
});

test('minutes require a positive safe whole-number decimal, while blank remains optional', () => {
  assert.equal(review.parseCookingReview('1', 0).actualMinutes, 1);
  assert.equal(review.parseCookingReview('600', 0).actualMinutes, 600);
  for (const minutes of ['0', '-1', '1.5', '1e2', '0x20', '9007199254740992', 'abc']) {
    assert.throws(() => review.parseCookingReview(minutes, 0), /正整数/);
  }
});

test('ratings 1 to 5 pass and out-of-range or fractional values fail', () => {
  for (let rating = 1; rating <= 5; rating++) {
    assert.equal(review.parseCookingReview('', rating).rating, rating);
  }
  for (const rating of [-1, 0.5, 6, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => review.parseCookingReview('', rating), /1 至 5/);
  }
});

test('existing completion remains unknown until recorded, then check-in attaches both values', () => {
  const meal = { id: 'meal-a', day: '2026-12-18', phase: 'done', selected: ['tomato-egg'], cards: [{
    id: 'tomato-egg', name: '番茄炒蛋', steps: ['完成'],
  }] };
  const journal = { meals: [meal], local: { cooking: [] } };
  assert.deepEqual({ ...cooking.cookedMeals(journal)[0] }, {
    day: meal.day, recipeIds: meal.selected, mealId: meal.id,
  });
  assert.equal(cooking.cookingLogForMeal(journal, meal.id), undefined);
  const values = review.parseCookingReview('23', 4);
  const saved = cooking.checkIn(journal, [], { mealId: meal.id, slot: 'dinner', day: meal.day,
    recipeIds: meal.selected, actualMinutes: values.actualMinutes, rating: values.rating });
  assert.equal(saved.actualMinutes, 23);
  assert.equal(saved.rating, 4);
  assert.equal(cooking.cookingLogForMeal(journal, meal.id).id, saved.id);
});

test('legacy standalone and linked logs remain readable without filled fields', () => {
  const legacyMeal = { id: 'meal-b', day: '2026-12-18', phase: 'done', selected: ['legacy-dish'] };
  const legacyLog = { id: 'legacy-log', day: legacyMeal.day, slot: 'lunch', recipeIds: ['legacy-dish'] };
  const journal = { meals: [legacyMeal], local: { cooking: [legacyLog] } };
  assert.equal(cooking.cookingLogForMeal(journal, legacyMeal.id), legacyLog);
  assert.equal(review.cookingReviewSummary(legacyLog), '实际用时：未记录 · 口味评分：未记录');
  assert.equal(cooking.cookedMeals(journal).length, 1);
  assert.equal(cooking.cookedMeals(journal)[0].actualMinutes, undefined);
  assert.equal(cooking.cookedMeals(journal)[0].rating, undefined);
});

test('review edits replace or clear values and reject a stale history snapshot', () => {
  const record = { id: 'legacy-check-in', day: '2026-12-18', slot: 'lunch', recipeIds: ['tomato-egg'] };
  const journal = { local: { cooking: [record] }, meals: [] };
  const firstSnapshot = JSON.stringify(record);
  review.updateCookingReview(journal, record.id, review.parseCookingReview('35', 2), firstSnapshot);
  const updated = journal.local.cooking[0];
  assert.equal(updated.id, 'legacy-check-in');
  assert.equal(updated.actualMinutes, 35);
  assert.equal(updated.rating, 2);
  assert.throws(() => review.updateCookingReview(journal, record.id,
    review.parseCookingReview('10', 5), firstSnapshot), /重新打开/);
  const secondSnapshot = JSON.stringify(updated);
  review.updateCookingReview(journal, record.id, review.parseCookingReview('', 0), secondSnapshot);
  const cleared = journal.local.cooking[0];
  assert.equal(cleared.id, 'legacy-check-in');
  assert.equal(cleared.actualMinutes, undefined);
  assert.equal(cleared.rating, undefined);
  assert.throws(() => review.updateCookingReview(journal, cleared.id,
    review.parseCookingReview('10', 5), secondSnapshot), /重新打开/);
});
