import { describe, expect, it } from '@ohos/hypium';
import { accountFailure, accountFieldError, privateRecipeReturnAfterAuth } from '../main/ets/data/AccountAuth';
import { AccountIdentity, AccountSessionController } from '../main/ets/model/AccountSession';
import { MealRecipe } from '../main/ets/data/Recipes';
import { canProceedWithLifeTransfer, hasSelectedLifeTransferCategories, LifeTransferCategoryFlags } from '../main/ets/model/LifeTransferAction';
import { journalCsv } from '../main/ets/model/JournalCsv';
import { CookingCard, CookingLog, HabitEntry, MealPlan, newJournal, newMeal, readJournal } from '../main/ets/model/Journal';
import { mergeHealthImportEntries } from '../main/ets/model/HealthImport';
import { ImportedRecipeDraft, confirmedPrivateRecipeInput, editImportedDraft, privateShoppingIssue } from '../main/ets/model/RecipeImportDraft';
import { fromService, generateGroceries, groceriesForServings, toggleKey } from '../main/ets/model/ShoppingList';
import { canStartMealCooking, cookedMeals, deleteManualMeal, mealSlotOccupied, nextCookingStep, nextOpenMealSlot, quickMealForSlot, restoreManualMeal, resumeMeal, saveManualMeal, saveQuickMeal } from '../main/ets/model/Cooking';

const SAMPLE_RECIPES: MealRecipe[] = [
  { id: 'tomato-egg', name: '番茄炒蛋', ingredients: [
    { name: '番茄', quantity: 2, unit: '个' }, { name: '鸡蛋', quantity: 2, unit: '个' }
  ] },
  { id: 'tomato-tofu-soup', name: '番茄豆腐汤', ingredients: [
    { name: '番茄', quantity: 1, unit: '个' }, { name: '豆腐', quantity: 1, unit: '块' }
  ] }
];

export default function localUnitTest() {
  describe('MealFlow', () => {
    it('startsWithAlreadyOwnedIngredientsWithoutChangingPurchaseMarks', 0, () => {
      const meal = newMeal('2026-12-19');
      meal.phase = 'list'; meal.selected = ['dish-a'];
      meal.items = [{ key: '["米","克"]', name: '米', quantity: 100, unit: '克', sources: ['一人食'] }];
      expect(!canStartMealCooking(meal, '2026-12-19')).assertTrue();
      expect(canStartMealCooking(meal, '2026-12-19', true)).assertTrue();
      expect(meal.bought.length).assertEqual(0);
      expect(!canStartMealCooking(meal, '2026-12-18', true)).assertTrue();
    });

    it('savesManualMealWithoutCountingItAsSelfCookingAndKeepsItEditable', 0, () => {
      const journal = newJournal();
      const planned = newMeal('2026-12-19');
      planned.id = 'planned-lunch'; planned.phase = 'list'; planned.mealSlot = 'lunch'; planned.selected = ['dish-a'];
      journal.meals.push(planned);
      const record = saveManualMeal(journal, { day: '2026-12-19', slot: 'lunch', name: '外食 · 牛肉饭' });
      expect(record.selfCooked).assertFalse();
      expect(record.manualMealName).assertEqual('外食 · 牛肉饭');
      expect(cookedMeals(journal).length).assertEqual(0);
      expect(nextOpenMealSlot([record], '2026-12-19', 'lunch')).assertEqual('dinner');
      expect(nextOpenMealSlot([record], '2026-12-19', 'breakfast')).assertEqual('breakfast');
      expect(journalCsv(journal).includes('外食 · 牛肉饭')).assertTrue();
      expect(journalCsv(journal).includes('餐食补记')).assertTrue();
      const restored = readJournal(JSON.stringify(journal));
      expect(restored.local!.cooking[0].manualMealName).assertEqual('外食 · 牛肉饭');

      let duplicateRejected = false;
      try { saveManualMeal(journal, { day: '2026-12-19', slot: 'lunch', name: '第二条' }); } catch { duplicateRejected = true; }
      expect(duplicateRejected).assertTrue();

      const edited = saveManualMeal(journal, { day: '2026-12-19', slot: 'dinner', name: '自己做的面',
        recordId: record.id, snapshot: JSON.stringify(record) });
      expect(edited.id).assertEqual(record.id);
      expect(edited.manualMealName).assertEqual('自己做的面');
      deleteManualMeal(journal, edited.id, JSON.stringify(edited));
      expect(journal.local!.cooking.length).assertEqual(0);
      expect(journal.meals.length).assertEqual(1);
    });

    it('savesOnlyTheSelectedSlotAndKeepsBlankQuickFieldsOptional', 0, () => {
      const journal = newJournal();
      const record = saveQuickMeal(journal, { day: '2026-12-19', slot: 'breakfast', name: '' });
      expect(record.selfCooked).assertFalse();
      expect(record.manualMealName === undefined).assertTrue();
      expect(record.slot).assertEqual('breakfast');
      expect(journal.local!.cooking.length).assertEqual(1);
      expect(journal.life!.states.length).assertEqual(0);
      expect(cookedMeals(journal).length).assertEqual(0);
      const restored = readJournal(JSON.stringify(journal));
      expect(restored.local!.cooking[0].selfCooked).assertFalse();
      expect(restored.local!.cooking[0].manualMealName === undefined).assertTrue();
      const edited = saveQuickMeal(restored, { day: '2026-12-19', slot: 'breakfast', name: '',
        recordId: record.id, snapshot: JSON.stringify(restored.local!.cooking[0]) });
      expect(edited.id).assertEqual(record.id);
      expect(restored.local!.cooking.length).assertEqual(1);
    });

    it('savesMoodEnergyOrShortNoteIndependently', 0, () => {
      const moodOnly = newJournal();
      saveQuickMeal(moodOnly, { day: '2026-12-19', slot: 'breakfast', name: '', mood: 2 });
      expect(moodOnly.life!.states.length).assertEqual(1);
      expect(moodOnly.life!.states[0].mood).assertEqual(2);
      expect(moodOnly.life!.states[0].energy).assertEqual(null);
      const energyOnly = newJournal();
      saveQuickMeal(energyOnly, { day: '2026-12-19', slot: 'lunch', name: '', energy: 4 });
      expect(energyOnly.life!.states.length).assertEqual(1);
      expect(energyOnly.life!.states[0].mood).assertEqual(null);
      expect(energyOnly.life!.states[0].energy).assertEqual(4);
      const noteOnly = newJournal();
      saveQuickMeal(noteOnly, { day: '2026-12-19', slot: 'dinner', name: '', note: '今天慢慢来' });
      expect(noteOnly.life!.states.length).assertEqual(1);
      expect(noteOnly.life!.states[0].mood).assertEqual(null);
      expect(noteOnly.life!.states[0].energy).assertEqual(null);
      expect(noteOnly.life!.states[0].note).assertEqual('今天慢慢来');
    });

    it('editsTheSameQuickRecordAndPreservesUnselectedDailyStateValues', 0, () => {
      const journal = newJournal();
      const first = saveQuickMeal(journal, { day: '2026-12-19', slot: 'lunch', name: '外食', mood: 2, energy: 4, note: '今天有点累' });
      const snapshot = JSON.stringify(first);
      const edited = saveQuickMeal(journal, { day: '2026-12-19', slot: 'lunch', name: '牛肉饭', mood: 3,
        recordId: first.id, snapshot: snapshot });
      expect(edited.id).assertEqual(first.id);
      expect(journal.local!.cooking.length).assertEqual(1);
      expect(quickMealForSlot(journal, '2026-12-19', 'lunch')?.manualMealName).assertEqual('牛肉饭');
      expect(journal.life!.states.length).assertEqual(1);
      expect(journal.life!.states[0].id).assertEqual('2026-12-19');
      expect(journal.life!.states[0].mood).assertEqual(3);
      expect(journal.life!.states[0].energy).assertEqual(4);
      expect(journal.life!.states[0].note).assertEqual('今天有点累');
      expect(journal.life!.states[0].mood !== null).assertTrue();
    });

    it('blocksOccupiedCookingAndHistoricalSlotsWithoutCreatingOrRotatingRecords', 0, () => {
      const journal = newJournal();
      const occupied: CookingLog = { id: 'self-cooked', day: '2026-12-19', slot: 'lunch', recipeIds: ['dish'], selfCooked: true };
      journal.local!.cooking.push(occupied);
      expect(mealSlotOccupied(journal, '2026-12-19', 'lunch')).assertTrue();
      let rejected = false;
      try { saveQuickMeal(journal, { day: '2026-12-19', slot: 'lunch', name: '' }); } catch { rejected = true; }
      expect(rejected).assertTrue();
      expect(journal.local!.cooking.length).assertEqual(1);
      expect(journal.local!.cooking[0].id).assertEqual('self-cooked');
      expect(journal.local!.cooking[0].slot).assertEqual('lunch');
      expect(quickMealForSlot(journal, '2026-12-19', 'lunch') === undefined).assertTrue();
    });

    it('readsLegacyEmptyManualCheckinsAndRejectsStaleQuickEdits', 0, () => {
      const journal = newJournal();
      const legacy: CookingLog = { id: 'old-manual', day: '2026-12-19', slot: 'dinner', recipeIds: ['manual:meal'], selfCooked: false };
      journal.local!.cooking.push(legacy);
      const restored = readJournal(JSON.stringify(journal));
      expect(quickMealForSlot(restored, '2026-12-19', 'dinner')?.id).assertEqual('old-manual');
      restored.local!.cooking[0].manualMealName = '并发改动';
      let staleRejected = false;
      try { saveQuickMeal(restored, { day: '2026-12-19', slot: 'dinner', name: '新内容', recordId: 'old-manual', snapshot: JSON.stringify(legacy) }); }
      catch { staleRejected = true; }
      expect(staleRejected).assertTrue();
      expect(restored.local!.cooking[0].manualMealName).assertEqual('并发改动');
    });

    it('restoresDeletedQuickMealWithSameIdPhotoAndRejectsNewSlotRecord', 0, () => {
      const journal = newJournal();
      const first = saveQuickMeal(journal, { day: '2026-12-19', slot: 'lunch', name: '外食', mood: 3,
        photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
      const snapshot = JSON.stringify(journal.local!.cooking[0]);
      deleteManualMeal(journal, first.id, snapshot);
      expect(journal.local!.cooking.length).assertEqual(0);
      expect(journal.life!.states.length).assertEqual(1);
      expect(journal.life!.states[0].mood).assertEqual(3);
      const restored = restoreManualMeal(journal, snapshot);
      expect(restored.id).assertEqual(first.id);
      expect(restored.slot).assertEqual('lunch');
      expect(restored.manualMealName).assertEqual('外食');
      expect(restored.photoId).assertEqual('1798099999999-abc123');
      expect(restored.photoMime).assertEqual('image/jpeg');
      expect(restored.selfCooked).assertFalse();
      expect(cookedMeals(journal).length).assertEqual(0);
      expect(journal.local!.cooking.length).assertEqual(1);
      expect(journal.life!.states[0].mood).assertEqual(3);

      deleteManualMeal(journal, restored.id, JSON.stringify(restored));
      const newer = saveQuickMeal(journal, { day: '2026-12-19', slot: 'lunch', name: '新的午餐' });
      let conflictRejected = false;
      try { restoreManualMeal(journal, snapshot); } catch { conflictRejected = true; }
      expect(conflictRejected).assertTrue();
      expect(journal.local!.cooking.length).assertEqual(1);
      expect(journal.local!.cooking[0].id).assertEqual(newer.id);
      expect(journal.local!.cooking[0].manualMealName).assertEqual('新的午餐');
    });

    it('scalesTargetServingsFromRecipeBase', 0, () => {
      const recipe: MealRecipe = { id: 'base-two', name: '基准两人份', servings: 2, ingredients: [
        { name: '米', quantity: 100, unit: '克' }, { name: '盐', quantity: 1, unit: '克' }
      ] };
      const list = groceriesForServings([recipe], [{ recipeId: recipe.id, servings: 3 }], [], []);
      expect(list.items[0].quantity).assertEqual(150);
      expect(list.items[1].quantity).assertEqual(1.5);
    });

    it('resumesInterruptedMealAndPersistsFlatStepAcrossDishes', 0, () => {
      const journal = newJournal();
      const cooking = newMeal('2026-12-19');
      cooking.id = 'meal-cooking'; cooking.phase = 'cook'; cooking.selected = ['dish-a', 'dish-b']; cooking.step = 2;
      cooking.selections = [{ recipeId: 'dish-a', servings: 3 }, { recipeId: 'dish-b', servings: 1 }];
      cooking.items = [{ key: '["菜","个"]', name: '菜', quantity: 1, unit: '个', sources: ['第一道'] }];
      cooking.bought = ['["菜","个"]'];
      const cards: CookingCard[] = [
        { id: 'dish-a', name: '第一道', steps: ['准备', '炒熟'] },
        { id: 'dish-b', name: '第二道', steps: ['下锅', '收汁'] }
      ];
      cooking.cards = cards;
      const laterList = newMeal('2026-12-19');
      laterList.id = 'meal-later'; laterList.phase = 'list'; laterList.selected = ['dish-c'];
      laterList.items = [{ key: '["菜","个"]', name: '菜', quantity: 1, unit: '个', sources: ['第三道'] }];
      journal.meals = [cooking, laterList];

      expect(resumeMeal(journal, '', '2026-12-19')?.id).assertEqual('meal-cooking');
      expect(resumeMeal(journal, 'meal-cooking', '2026-12-19')?.id).assertEqual('meal-cooking');
      expect(resumeMeal(journal, 'meal-later', '2026-12-19')?.id).assertEqual('meal-later');
      expect(nextCookingStep(cooking, 1)).assertEqual(3);
      expect(nextCookingStep(cooking, -1)).assertEqual(1);
      expect(nextCookingStep(cooking, 10)).assertEqual(2);

      cooking.step = nextCookingStep(cooking, 1);
      const restored = readJournal(JSON.stringify(journal));
      const restoredMeal = restored.meals.find((meal: MealPlan): boolean => meal.id === 'meal-cooking')!;
      expect(restoredMeal.phase).assertEqual('cook');
      expect(restoredMeal.step).assertEqual(3);
      expect(restoredMeal.bought.length).assertEqual(1);
      expect(restoredMeal.selections![0].servings).assertEqual(3);
      expect(nextCookingStep(restoredMeal, -1)).assertEqual(2);
    });
  });

  describe('PrivateRecipeReview', () => {
    it('keepsSourceAndUnconfirmedAmountUntilReviewed', 0, () => {
      const draft: ImportedRecipeDraft = {
        name: '蒸蛋', category: null, difficulty: null, mealSlots: [], servings: 1, servingsText: null,
        timeMinutes: null, ingredients: [{ name: '盐', raw: '盐少许', pending: true, quantity: null, unit: null }],
        steps: [{ text: '加盐', section: '调味' }], pendingFields: [], notes: [],
        source: { url: 'https://example.org/egg', site: 'example.org', title: '蒸蛋', via: 'json-ld', publishedAt: null }
      };
      const edited = editImportedDraft(draft, { name: '家常蒸蛋' });
      const pending = confirmedPrivateRecipeInput(edited);
      expect(draft.name).assertEqual('蒸蛋');
      expect(edited.name).assertEqual('家常蒸蛋');
      expect(edited.source.url).assertEqual('https://example.org/egg');
      expect(pending.source?.url).assertEqual(draft.source.url);
      expect(pending.steps[0].section).assertEqual('调味');
      expect(pending.ingredients[0].raw).assertEqual('盐少许');
      expect(privateShoppingIssue(pending).length > 0).assertTrue();
      const ready = confirmedPrivateRecipeInput(editImportedDraft(edited, {
        ingredients: [{ name: '盐', pending: false, quantity: 0.5, unit: '克' }]
      }));
      expect(privateShoppingIssue(ready)).assertEqual('');
      ready.ingredients[0].unit = null;
      expect(privateShoppingIssue(ready).length > 0).assertTrue();
      ready.ingredients[0].unit = '克';
      ready.servings = null;
      expect(privateShoppingIssue(ready).length > 0).assertTrue();
      ready.servings = 1;
      ready.ingredients[0].quantity = null;
      expect(privateShoppingIssue(ready).length > 0).assertTrue();
      expect(draft.ingredients[0].pending).assertTrue();
    });
  });
  describe('AccountAuth', () => {
    it('returnsSameOwnerToDraftAndDifferentOwnerToRecipeList', 0, () => {
      expect(privateRecipeReturnAfterAuth('[service,7]', '[service,7]', 'recipe-edit')).assertEqual('recipe-edit');
      expect(privateRecipeReturnAfterAuth('[service,7]', '[service,9]', 'recipe-edit')).assertEqual('recipes');
      expect(privateRecipeReturnAfterAuth('', '[service,9]', 'recipes')).assertEqual('recipes');
      expect(privateRecipeReturnAfterAuth('[service,7]', '[service,9]', 'sync')).assertEqual('sync');
    });

    it('usesTheSameUsernameAndPasswordLimitsForBothModes', 0, () => {
      const short = 'x'.repeat(8);
      const long = 'x'.repeat(128);
      expect(accountFieldError('A-1', short, '', false) === undefined).assertTrue();
      expect(accountFieldError('a._-'.repeat(8), long, long, true) === undefined).assertTrue();
      expect(accountFieldError('a_', long, long, true)?.field).assertEqual('username');
      expect(accountFieldError('a'.repeat(33), short, '', false)?.field).assertEqual('username');
      expect(accountFieldError('a/b', short, '', false)?.field).assertEqual('username');
      expect(accountFieldError('abc', short.slice(1), '', false)?.field).assertEqual('password');
      expect(accountFieldError('abc', long + 'x', long, true)?.field).assertEqual('password');
      expect(accountFieldError('abc', long, short, true)?.field).assertEqual('confirm');
    });

    it('distinguishesInvalidFieldsRateLimitOfflineAndServerFailure', 0, () => {
      expect(accountFailure('请求失败（HTTP 401）').field).assertEqual('password');
      expect(accountFailure('请求失败（HTTP 409）').field).assertEqual('username');
      expect(accountFailure('邀请码无效或已使用').field).assertEqual('invite');
      expect(accountFailure('请求失败（HTTP 429）').message.includes('频繁')).assertTrue();
      expect(accountFailure('Could not resolve host').message.includes('网络')).assertTrue();
      expect(accountFailure('请求失败（HTTP 503）').message.includes('暂时不可用')).assertTrue();
      expect(accountFailure('unexpected response').message.includes('unexpected')).assertFalse();
    });

    it('keepsPendingPrivateRequestsValidWhenTheSameAccountProfileRefreshes', 0, () => {
      const sessions = new AccountSessionController();
      const generation = sessions.bindServiceAddress('https://account.example.org');
      const user: AccountIdentity = { id: 'account-a', username: 'before', createdAt: '2026-12-01T00:00:00Z' };
      const expiry = new Date(Date.now() + 60000).toISOString();
      sessions.beginSignIn();
      sessions.acceptSession(user, expiry);
      const pendingReadRevision = sessions.revisionNumber();
      const pendingWriteRevision = sessions.revisionNumber();
      sessions.updateIdentity({ id: user.id, username: 'after', createdAt: user.createdAt });
      sessions.updateIdentity({ id: user.id, username: 'after', createdAt: user.createdAt });
      expect(sessions.revisionNumber()).assertEqual(pendingReadRevision);
      expect(sessions.revisionNumber()).assertEqual(pendingWriteRevision);
      expect(sessions.isBoundTo('https://account.example.org', generation)).assertTrue();
      expect(sessions.current().phase).assertEqual('signed-in');
      expect(sessions.current().user?.username).assertEqual('after');
      expect(sessions.current().expiresAt).assertEqual(expiry);
    });

    it('rejectsAnIdentityFromAnotherAccountAndInvalidatesPendingRequests', 0, () => {
      const sessions = new AccountSessionController();
      sessions.bindServiceAddress('https://account.example.org');
      sessions.acceptSession({ id: 'account-a', username: 'alice', createdAt: '2026-12-01T00:00:00Z' },
        new Date(Date.now() + 60000).toISOString());
      const pendingRevision = sessions.revisionNumber();
      let rejected = false;
      try { sessions.updateIdentity({ id: 'account-b', username: 'bob', createdAt: '2026-12-02T00:00:00Z' }); }
      catch { rejected = true; }
      expect(rejected).assertTrue();
      expect(sessions.revisionNumber() > pendingRevision).assertTrue();
      expect(sessions.current().phase).assertEqual('signed-out');
      expect(sessions.current().user === undefined).assertTrue();
    });

    it('stillInvalidatesPendingRequestsOnLoginLogoutAndServiceChanges', 0, () => {
      const sessions = new AccountSessionController();
      const firstGeneration = sessions.bindServiceAddress('https://first.example.org');
      const user: AccountIdentity = { id: 'account-a', username: 'alice', createdAt: '2026-12-01T00:00:00Z' };
      const expiry = new Date(Date.now() + 60000).toISOString();
      sessions.acceptSession(user, expiry);
      const beforeLogin = sessions.revisionNumber();
      sessions.beginSignIn();
      expect(sessions.revisionNumber() > beforeLogin).assertTrue();
      const beforeAcceptance = sessions.revisionNumber();
      sessions.acceptSession(user, expiry);
      expect(sessions.revisionNumber() > beforeAcceptance).assertTrue();
      const beforeLogout = sessions.revisionNumber();
      sessions.beginSignOut();
      expect(sessions.revisionNumber() > beforeLogout).assertTrue();
      sessions.finishSignOut();
      sessions.acceptSession(user, expiry);
      const beforeAddressChange = sessions.revisionNumber();
      sessions.bindServiceAddress('https://first.example.org');
      expect(sessions.revisionNumber()).assertEqual(beforeAddressChange);
      sessions.bindServiceAddress('https://second.example.org');
      expect(sessions.revisionNumber() > beforeAddressChange).assertTrue();
      expect(sessions.isBoundTo('https://first.example.org', firstGeneration)).assertFalse();
      expect(sessions.current().phase).assertEqual('signed-out');
    });
  });

  describe('HealthImport', () => {
    it('keepsUnrelatedRecordsAndAddsConfirmedEntriesAfterSleepReplacement', 0, () => {
      const existing: HabitEntry[] = [
        { id: 'manual-sleep', kind: 'sleep', day: '2026-12-08', amount: 480, label: '', start: '23:00', end: '07:00' },
        { id: 'manual-water', kind: 'water', day: '2026-12-08', amount: 250, label: '', start: '', end: '' }
      ];
      const imported: HabitEntry[] = [
        { id: 'device-sleep', kind: 'sleep', day: '2026-12-08', amount: 450, label: '', start: '23:30', end: '07:00' },
        { id: 'device-walk', kind: 'sport', day: '2026-12-09', amount: 30, label: '散步', start: '', end: '', source: 'device', sourceId: 'walk-1' }
      ];
      const merged = mergeHealthImportEntries(existing, imported, new Set<string>(['manual-sleep']));
      expect(merged.length).assertEqual(3);
      expect(merged.some((entry: HabitEntry): boolean => entry.id === 'manual-sleep')).assertFalse();
      expect(merged.some((entry: HabitEntry): boolean => entry.id === 'manual-water')).assertTrue();
      expect(merged.some((entry: HabitEntry): boolean => entry.id === 'device-sleep')).assertTrue();
      expect(merged.some((entry: HabitEntry): boolean => entry.id === 'device-walk')).assertTrue();
    });
  });

  describe('LifeTransferSelection', () => {
    it('enablesSelectedExportBeforeImportAndOnlyMatchesPresentCategories', 0, () => {
      const goalsOnly: LifeTransferCategoryFlags = { goals: true, health: false, plans: false, series: false, states: false };
      expect(hasSelectedLifeTransferCategories(goalsOnly)).assertTrue();
      expect(hasSelectedLifeTransferCategories({ goals: false, health: false, plans: false, series: false, states: false })).assertFalse();
      expect(hasSelectedLifeTransferCategories({ goals: false, health: true, plans: false, series: false, states: false },
        { goals: false, health: true, plans: false, series: false, states: false })).assertTrue();
      expect(hasSelectedLifeTransferCategories(goalsOnly, { goals: false, health: true, plans: false, series: false, states: false })).assertFalse();
      expect(canProceedWithLifeTransfer(true, false, false, false, false, false)).assertTrue();
      expect(canProceedWithLifeTransfer(false, false, false, false, false, false)).assertFalse();
      expect(canProceedWithLifeTransfer(true, true, false, false, false, false)).assertFalse();
      expect(canProceedWithLifeTransfer(true, true, true, false, true, false)).assertFalse();
      expect(canProceedWithLifeTransfer(true, true, true, false, true, true)).assertTrue();
      expect(canProceedWithLifeTransfer(false, true, false, true, false, false)).assertTrue();
      expect(canProceedWithLifeTransfer(false, false, false, true, false, false)).assertFalse();
    });
  });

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
