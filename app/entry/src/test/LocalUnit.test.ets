import { describe, expect, it } from '@ohos/hypium';
import { MealRecipe, SAMPLE_RECIPES } from '../main/ets/data/Recipes';
import { fromService, generateGroceries, toggleKey } from '../main/ets/model/ShoppingList';

export default function localUnitTest() {
  describe('ShoppingList', () => {
    const egg = 'tomato-egg';
    const soup = 'tomato-tofu-soup';

    it('useServerRowsQuantityAndOrder', 0, () => {
      const old = generateGroceries(SAMPLE_RECIPES, [egg], [], []);
      const live = fromService([{ name: '豆腐', quantity: 4, unit: '块' }, { name: '番茄', quantity: 7, unit: '个' }],
        SAMPLE_RECIPES, [egg, soup], old.items, [old.items[0].key]);
      expect(live.items.length).assertEqual(2);
      expect(live.items[0].name).assertEqual('豆腐');
      expect(live.items[0].quantity).assertEqual(4);
      expect(live.items[1].quantity).assertEqual(7);
      expect(live.items[1].sources.length).assertEqual(2);
      expect(live.increasedNames.join()).assertEqual('番茄');
    });

    it('emptyAndSingleRecipe', 0, () => {
      expect(generateGroceries(SAMPLE_RECIPES, [], [], []).items.length).assertEqual(0);
      const list = generateGroceries(SAMPLE_RECIPES, [soup], [], []);
      expect(list.items.length).assertEqual(2);
      expect(list.items[0].name).assertEqual('番茄');
      expect(list.items[0].quantity).assertEqual(1);
      expect(list.items[1].name).assertEqual('豆腐');
      expect(list.items[1].unit).assertEqual('块');
    });

    it('mergeFullSelectionWithoutDoubleCounting', 0, () => {
      const list = generateGroceries(SAMPLE_RECIPES, [egg, soup, egg], [], []);
      expect(list.items.length).assertEqual(3);
      expect(list.items[0].name).assertEqual('番茄');
      expect(list.items[0].quantity).assertEqual(3);
      expect(list.items[0].sources.join('、')).assertEqual('番茄炒蛋、番茄豆腐汤');
      expect(list.items[1].quantity).assertEqual(2);
      expect(list.items[2].quantity).assertEqual(1);
      expect(list.boughtKeys.length).assertEqual(0);
    });

    it('toggleThenResetOnlyIncreasedQuantity', 0, () => {
      const first = generateGroceries(SAMPLE_RECIPES, [egg], [], []);
      const tomato = first.items[0].key;
      const eggs = first.items[1].key;
      const checked = toggleKey(toggleKey([], tomato), eggs);
      expect(toggleKey(checked, tomato).join()).assertEqual(eggs);
      const next = generateGroceries(SAMPLE_RECIPES, [egg, soup], first.items, checked);
      expect(next.boughtKeys.join()).assertEqual(eggs);
      expect(next.increasedNames.join()).assertEqual('番茄');
      expect(first.items[0].quantity).assertEqual(2);
    });

    it('keepReducedDropRemovedAndRecalculate', 0, () => {
      const both = generateGroceries(SAMPLE_RECIPES, [egg, soup], [], []);
      const bought = [both.items[0].key, both.items[2].key];
      const reduced = generateGroceries(SAMPLE_RECIPES, [egg], both.items, bought);
      expect(reduced.items.length).assertEqual(2);
      expect(reduced.items[0].quantity).assertEqual(2);
      expect(reduced.boughtKeys.join()).assertEqual(both.items[0].key);
      expect(reduced.increasedNames.length).assertEqual(0);
      const repeat = generateGroceries(SAMPLE_RECIPES, [egg], reduced.items, reduced.boughtKeys);
      expect(repeat.items[0].quantity).assertEqual(2);
      expect(repeat.boughtKeys.length).assertEqual(1);
      const readded = generateGroceries(SAMPLE_RECIPES, [egg, soup], repeat.items, repeat.boughtKeys);
      expect(readded.boughtKeys.length).assertEqual(0);
    });

    it('keepDifferentUnitsSeparate', 0, () => {
      const fixture: MealRecipe = { id: 'sample', name: '配料样例', ingredients: [
        { name: '番茄', quantity: 1, unit: '个' }, { name: '番茄', quantity: 100, unit: '克' }
      ] };
      const list = generateGroceries([fixture], ['sample'], [], []);
      expect(list.items.length).assertEqual(2);
      expect(list.items[1].unit).assertEqual('克');
    });
  });
}
