import { describe, expect, it } from '@ohos/hypium';
import { checkIn, cookedMeals } from '../main/ets/model/Cooking';
import { CookingLog, Journal, newJournal, newMeal, readJournal } from '../main/ets/model/Journal';
import { cookingReviewSummary, parseCookingReview, updateCookingReview } from '../main/ets/model/CookingReview';

export default function cookingReviewTests() {
  describe('CookingReview', () => {
    it('acceptsEveryWholeStarAndPositiveMinute', 0, () => {
      for (let rating = 1; rating <= 5; rating++) {
        const review = parseCookingReview('1', rating);
        expect(review.actualMinutes).assertEqual(1);
        expect(review.rating).assertEqual(rating);
      }
      expect(parseCookingReview('600', 1).actualMinutes).assertEqual(600);
      expect(parseCookingReview('20', 5).rating).assertEqual(5);
    });

    it('allowsSkippingAndRejectsInvalidMinutesOrStars', 0, () => {
      const empty = parseCookingReview('', 0);
      expect(empty.actualMinutes === undefined).assertTrue();
      expect(empty.rating === undefined).assertTrue();
      expect(parseCookingReview('  ', 0).actualMinutes === undefined).assertTrue();
      for (const minutes of ['0', '-1', '1.5', '1e2', '9007199254740992', 'abc']) {
        let rejected = false;
        try { parseCookingReview(minutes, 0); } catch { rejected = true; }
        expect(rejected).assertTrue();
      }
      for (const rating of [-1, 0.5, 6, 9007199254740992]) {
        let rejected = false;
        try { parseCookingReview('', rating); } catch { rejected = true; }
        expect(rejected).assertTrue();
      }
    });

    it('completesWithOptionalReviewAndKeepsOlderCompletionUnknown', 0, () => {
      const journal: Journal = newJournal();
      const meal = newMeal('2026-12-18');
      meal.selected = ['tomato-egg']; meal.cards = [{ id: 'tomato-egg', name: '番茄炒蛋', steps: ['完成'] }];
      meal.phase = 'done'; journal.meals.push(meal);
      const oldCompletion = cookedMeals(journal)[0];
      expect(oldCompletion.actualMinutes === undefined).assertTrue();
      expect(oldCompletion.rating === undefined).assertTrue();
      expect(cookingReviewSummary(oldCompletion)).assertEqual('实际用时：未记录 · 口味评分：未记录');

      const restored = readJournal(JSON.stringify(journal));
      const legacyStandalone: CookingLog = { id: 'old-check-in', day: meal.day, slot: 'dinner', recipeIds: meal.selected };
      restored.local?.cooking.push(legacyStandalone);
      const legacyRoundTrip = readJournal(JSON.stringify(restored));
      expect(legacyRoundTrip.local?.cooking[0].actualMinutes === undefined).assertTrue();
      expect(legacyRoundTrip.local?.cooking[0].rating === undefined).assertTrue();
      expect(cookingReviewSummary(legacyRoundTrip.local?.cooking[0])).assertEqual('实际用时：未记录 · 口味评分：未记录');
      restored.local!.cooking = [];
      const review = parseCookingReview('23', 4);
      const saved = checkIn(restored, [], { mealId: meal.id, day: meal.day, slot: 'dinner',
        recipeIds: meal.selected, actualMinutes: review.actualMinutes, rating: review.rating });
      expect(saved.mealId).assertEqual(meal.id);
      expect(saved.actualMinutes).assertEqual(23);
      expect(saved.rating).assertEqual(4);
      const roundTrip = readJournal(JSON.stringify(restored));
      expect(roundTrip.local?.cooking[0].actualMinutes).assertEqual(23);
      expect(roundTrip.local?.cooking[0].rating).assertEqual(4);
    });

    it('canExplicitlyEditOrClearSavedValuesWithoutChangingRecordIdentity', 0, () => {
      const journal = newJournal();
      const record: CookingLog = { id: 'legacy-check-in', day: '2026-12-18', slot: 'lunch', recipeIds: ['tomato-egg'] };
      journal.local?.cooking.push(record);
      const snapshot = JSON.stringify(record);
      updateCookingReview(journal, record.id, parseCookingReview('35', 2), snapshot);
      const updated = journal.local?.cooking[0];
      expect(updated?.id).assertEqual('legacy-check-in');
      expect(updated?.actualMinutes).assertEqual(35);
      expect(updated?.rating).assertEqual(2);
      const updatedSnapshot = JSON.stringify(updated);
      let staleRejected = false;
      try { updateCookingReview(journal, record.id, parseCookingReview('10', 5), snapshot); }
      catch { staleRejected = true; }
      expect(staleRejected).assertTrue();
      updateCookingReview(journal, record.id, parseCookingReview('', 0), updatedSnapshot);
      const cleared = journal.local?.cooking[0];
      expect(cleared?.id).assertEqual('legacy-check-in');
      expect(cleared?.actualMinutes === undefined).assertTrue();
      expect(cleared?.rating === undefined).assertTrue();
    });
  });
}
