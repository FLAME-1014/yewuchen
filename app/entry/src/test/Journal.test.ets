import { describe, expect, it } from '@ohos/hypium';
import { Journal, newJournal, newMeal, readJournal, sleepMinutes, validDay } from '../main/ets/model/Journal';

export default function journalTests() {
  describe('PersonalJournal', () => {
    it('wakeDayAcrossYearBoundary', 0, () => {
      expect(sleepMinutes('2027-01-01','23:30','06:30')).assertEqual(420);
      expect(sleepMinutes('2026-12-07','12:00','12:45')).assertEqual(45);
      expect(sleepMinutes('2026-12-07','00:00','00:00')).assertEqual(0);
      expect(validDay('2026-02-30')).assertFalse();
    });
    it('wholeBackupRetainsCookingAndFavorites',0,() => {
      const data = newJournal();
      data.entries.push({id:'drink', kind:'water', day:'2026-12-07', amount:250, label:'',start:'',end:''});
      data.favorites.push('tomato-egg');
      const meal = newMeal('2026-12-07');
      meal.phase='cook'; meal.selected=['tomato-egg']; meal.step=1;
      meal.cards=[{id:'tomato-egg',name:'番茄炒蛋',steps:['准备','炒熟']}];
      data.meals.push(meal);
      const restored=readJournal(JSON.stringify(data));
      expect(restored.meals[0].step).assertEqual(1);
      expect(restored.favorites[0]).assertEqual('tomato-egg');
      expect(restored.entries[0].amount).assertEqual(250);
    });
    it('keepsVersionOneAndTwoBackupsReadable', 0, () => {
      const v1 = readJournal(JSON.stringify({ version: 1, entries: [], meals: [], favorites: [] }));
      expect(v1.version).assertEqual(3);
      expect(v1.plans.length).assertEqual(0);
      expect(v1.local!.cooking.length).assertEqual(0);
      expect(v1.life!.states.length).assertEqual(0);
      const v2 = readJournal(JSON.stringify({ version: 2, entries: [], meals: [], favorites: [], plans: [] }));
      expect(v2.version).assertEqual(3);
      expect(v2.plans.length).assertEqual(0);
      expect(v2.local!.cooking.length).assertEqual(0);
      expect(v2.life!.states.length).assertEqual(0);
    });
    it('invalidBackupLeavesOriginalStateIntact',0,() => {
      let original: Journal = newJournal(); original.favorites=['tomato-egg'];
      for (const text of ['{broken', '{"version":2}', '{"version":1,"entries":[],"meals":[{}],"favorites":[]}']) {
        let rejected=false;
        try { original=readJournal(text); } catch { rejected=true; }
        expect(rejected).assertTrue(); expect(original.favorites[0]).assertEqual('tomato-egg');
      }
    });
  });
}
