import { LifeUndoBar } from '../components/LifeUndoBar';
import { LifeTask, changeLifeTask, lifeTasks } from '../data/LifeService';
import { HealthUndoBar } from '../components/HealthUndoBar';
import { saveHealthRecord } from '../data/HealthRecordUndo';
import { common } from '@kit.AbilityKit';
import { ColorMetrics, LengthMetrics } from '@kit.ArkUI';
import { CatalogRecipe, RecipeIngredient, RecipeSelection } from '../data/Recipes';
import { MealSuggestion, canStartMealCooking, cookedMeals, quickMealForSlot, resumeMeal, slotAt, suggestRecipes } from '../model/Cooking';
import { loadJournal, updateJournal } from '../data/JournalFile';
import { dueInPage, reconcileReminders } from '../data/LifeReminderService';
import { LifeReminder } from '../model/Journal';
import { accountRepository } from '../data/AccountService';
import { AccountSessionState } from '../model/AccountSession';
import { CookedMeal, CookingCard, CookingLog, HabitEntry, Journal, MealPlan, dayKey, newJournal, shiftDay, uniqueId, validDay } from '../model/Journal';
import { GroceryItem } from '../model/ShoppingList';
import { PeriodTrend, TrendDay, periodTrend, weekDates } from '../model/WeekReview';
import { readAppPreferences, writeAppPreferences, AppPreferenceValues } from '../data/AppPreferences';
import { catalogSyncStatus, loadCatalogSnapshot, recipeImageSource, refreshCatalog, watchCatalog } from '../data/CatalogSync';
import { shareRecipeText } from '../data/RecipeShare';

interface V3TabItem {
  index: number;
  label: string;
  icon: Resource;
  selectedIcon: Resource;
}

interface V3MealView {
  slot: string;
  label: string;
  done: boolean;
}

interface V3StatData {
  label: string;
  value: string;
  unit: string;
  detail: string;
  color: Resource;
}

interface V3FilterChip {
  label: string;
  key: string;
}

interface V3RecipeMenuRow {
  item: CatalogRecipe;
}

interface V3RecentRecipeView {
  item: CatalogRecipe;
  day: string;
}

interface V3ShoppingRowView {
  item: GroceryItem;
  bought: boolean;
}

interface V4PeriodMetricView {
  label: string;
  value: string;
  unit: string;
  detail: string;
}

interface V4TaskView {
  record: LifeTask;
  id: string;
  seriesId: string;
  day: string;
  title: string;
  series: boolean;
  done: boolean;
  skipped: boolean;
}

interface V4BoughtChange {
  key: string;
  before: boolean;
  after: boolean;
}

// V4.1 controls use the same keyboard focus treatment as the reviewed pages.
@Extend(Button)
function v4Control() {
  .height('auto')
  .constraintSize({ minHeight: 44, minWidth: 44 })
  .borderRadius(6)
  .backgroundColor(Color.Transparent)
  .fontColor($r('app.color.v4_accent'))
  .focusBox({ strokeColor: ColorMetrics.resourceColor($r('app.color.v4_focus')), strokeWidth: LengthMetrics.vp(2) })
}

@Entry
@Component
struct Main {
  @State journal: Journal = newJournal();
  @State catalog: CatalogRecipe[] = [];
  @State legacyCatalog: CatalogRecipe[] = [];
  @State today: string = dayKey(new Date());
  @State currentTab: number = 0;
  @State message: string = '';
  @State catalogStatus: string = '使用内置菜谱 · 可离线使用';
  @State catalogVersion: string = '';
  @State catalogRefreshing: boolean = false;
  @State catalogReady: boolean = false;
  @State accountActive: boolean = false;
  @State showWelcome: boolean = false;
  @State welcomePhotoFailed: boolean = false;
  @State activeShoppingMealId: string = '';
  @State statsDay: string = dayKey(new Date());
  @State statsPeriod: string = 'week';
  @State statsMetric: string = 'meals';
  @State recipeQuery: string = '';
  @State recipeFilter: string = 'all';
  @State recommendedRecipeId: string = '';
  @State recentRecipesOpen: boolean = false;
  @State shoppingBoughtOpen: boolean = false;
  @State sharingShopping: boolean = false;
  @State feedbackVisible: boolean = false;
  @State feedbackText: string = '';
  @State restoreTick: string = '';
  @State failedPhotos: string[] = [];
  @State shoppingRevision: number = 0;
  @State reminderClock: number = Date.now();
  private reminderTimer: number = -1;
  private reminderOffset: number = new Date().getTimezoneOffset();
  private undoMealId: string = '';
  private undoBought: V4BoughtChange[] = [];
  private undoMealShape: string = '';
  private undoUntil: number = 0;
  private undoKind: string = '';
  private undoReminderId: string = '';
  private undoReminderBefore: string = '';
  private undoReminderAfter: string = '';
  private undoTimer: number = -1;
  private folder: string = '';
  private catalogContext: common.UIAbilityContext | undefined = undefined;
  private stopWatchingCatalog: () => void = (): void => {};
  private catalogLoadId: number = 0;
  private catalogEndpoint: string = '';
  private tabsController: TabsController = new TabsController();

  aboutToAppear(): void {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.catalogContext = context;
    this.stopWatchingCatalog();
    this.stopWatchingCatalog = watchCatalog((): void => { this.reloadPublicCatalog(); });
    this.folder = context.filesDir;
    try {
      this.journal = loadJournal(this.folder);
      const preferences: AppPreferenceValues = readAppPreferences(this.folder);
      accountRepository.configureServiceAddress(preferences.serviceUrl);
      this.showWelcome = !preferences.onboardingComplete && accountRepository.sessionState().phase !== 'signed-in';
      this.refreshPublicCatalog(false);
    } catch {
      this.message = '本机资料读取失败';
    }
  }

  onPageShow(): void {
    const currentRestoreTick = AppStorage.get<string>('v4JournalRestoreTick') ?? '';
    if (currentRestoreTick && currentRestoreTick !== this.restoreTick) {
      this.restoreTick = currentRestoreTick;
      this.clearFeedback();
    }
    this.today = dayKey(new Date());
    this.failedPhotos = [];
    this.clampStatsDay();
    this.reminderClock = Date.now();
    if (this.reminderTimer >= 0) { clearInterval(this.reminderTimer); }
    this.reminderTimer = setInterval((): void => {
      const now = new Date(); this.reminderClock = now.getTime(); this.today = dayKey(now); this.clampStatsDay();
        if (this.reminderOffset !== now.getTimezoneOffset()) { this.refreshReminders(); }
    }, 15000);
    this.refreshReminders();
    if (AppStorage.get<boolean>('v3OpenShopping') === true) {
      AppStorage.setOrCreate<boolean>('v3OpenShopping', false);
      this.activeShoppingMealId = AppStorage.get<string>('v3CurrentShoppingMealId') ?? '';
      this.goTab(2);
    }
    const requestedTab = AppStorage.get<number>('v4OpenTab');
    if (requestedTab !== undefined && requestedTab >= 0 && requestedTab <= 3) {
      AppStorage.setOrCreate<number>('v4OpenTab', -1); this.goTab(requestedTab);
      const focusedMeal = AppStorage.get<string>('v4FocusedMealId') ?? '';
      AppStorage.setOrCreate<string>('v4FocusedMealId', '');
      if (focusedMeal) { this.activeShoppingMealId = focusedMeal; }
    }
    const statsRouteDay = AppStorage.get<string>('v4StatsDay') ?? '';
    if (statsRouteDay) {
      AppStorage.setOrCreate<string>('v4StatsDay', '');
      if (validDay(statsRouteDay) && statsRouteDay >= '1900-01-01' && statsRouteDay <= this.today) {
        this.statsDay = statsRouteDay; this.statsPeriod = AppStorage.get<string>('v4StatsPeriod') === 'month' ? 'month' : 'week';
      }
    }
    const mealNotice = AppStorage.get<string>('v4MealNotice') ?? '';
    if (mealNotice) { AppStorage.setOrCreate<string>('v4MealNotice', ''); this.message = mealNotice; }
    try {
      this.journal = loadJournal(this.folder);
      this.checkFeedback();
      const preferences: AppPreferenceValues = readAppPreferences(this.folder);
      accountRepository.configureServiceAddress(preferences.serviceUrl);
      this.refreshPublicCatalog(false);
      const currentSession: AccountSessionState = accountRepository.sessionState();
      this.accountActive = currentSession.phase === 'signed-in' && !!currentSession.expiresAt &&
        Date.parse(currentSession.expiresAt) > Date.now();
      if (this.accountActive) { this.showWelcome = false; this.tabsController.changeIndex(this.currentTab); }
      else { this.showWelcome = !preferences.onboardingComplete; }
    } catch {
      this.message = '本机资料读取失败';
    }
  }

  private async refreshPublicCatalog(force: boolean): Promise<void> {
    const context = this.catalogContext;
    if (!context || this.catalogRefreshing) { return; }
    this.catalogRefreshing = true;
    this.catalogStatus = '正在检查菜谱更新';
    try {
      const preferences = readAppPreferences(this.folder);
      await this.reloadPublicCatalog();
      await refreshCatalog(context, preferences.serviceUrl, force);
    } catch { /* The sync service retains the installed version and exposes its error. */ }
    finally { this.catalogRefreshing = false; await this.reloadPublicCatalog(); }
  }

  private async reloadPublicCatalog(): Promise<void> {
    const context = this.catalogContext;
    if (!context) { return; }
    const endpoint = readAppPreferences(this.folder).serviceUrl;
    const loadId = ++this.catalogLoadId;
    if (endpoint !== this.catalogEndpoint) {
      this.catalog = []; this.legacyCatalog = []; this.catalogReady = false;
      this.catalogEndpoint = endpoint;
    }
    try {
      const cached = await loadCatalogSnapshot(context, endpoint);
      if (loadId !== this.catalogLoadId || readAppPreferences(this.folder).serviceUrl !== endpoint) { return; }
      this.catalog = cached.recipes; this.legacyCatalog = cached.legacyRecipes;
      this.catalogVersion = cached.version;
      this.catalogReady = true;
      this.journal = loadJournal(this.folder);
      this.checkFeedback();
      this.catalogStatus = catalogSyncStatus(endpoint) || (cached.version ? `已缓存菜谱 · ${cached.version.slice(0, 8)}` : '使用内置菜谱 · 可离线使用');
    } catch { this.catalogStatus = '菜谱缓存读取失败'; }
  }

  private refreshReminders(): void {
    this.reminderOffset = new Date().getTimezoneOffset();
    reconcileReminders(this.getUIContext().getHostContext() as common.UIAbilityContext).then((): void => {
      this.journal = loadJournal(this.folder);
      this.checkFeedback();
    }).catch((): void => { this.message = '请在设置中核对系统提醒权限'; });
  }

  onPageHide(): void {
    if (this.reminderTimer >= 0) { clearInterval(this.reminderTimer); this.reminderTimer = -1; }
  }

  private pageReminders(): LifeReminder[] {
    return (this.journal.life?.reminders ?? []).filter((row: LifeReminder): boolean => dueInPage(row, new Date(this.reminderClock)));
  }

  private respondToReminder(rule: LifeReminder, action: string): void {
    if (action === 'record') {
      if (rule.kind === 'water') { this.addWater(250, rule.id); return; }
      // Opening a form does not mean a health record has been saved.
      this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: {
        reminderKind: rule.kind, reminderId: rule.id, reminderSnapshot: JSON.stringify(rule)
      } });
      return;
    }
    let before = '';
    let after = '';
    try {
      this.journal = updateJournal(this.folder, (journal: Journal): void => {
        const row = journal.life?.reminders.find((item: LifeReminder): boolean => item.id === rule.id);
        if (!row || !dueInPage(row, new Date())) { throw new Error('提醒已更新'); }
        before = JSON.stringify(row);
        if (action === 'later') { row.snoozeUntil = Date.now() + 600000; }
        else { row.handledDay = dayKey(new Date()); row.snoozeUntil = undefined; }
        after = JSON.stringify(row);
      });
      this.armFeedback('reminder', action === 'later' ? '提醒已延后 10 分钟' : '已忽略本次提醒');
      this.undoReminderId = rule.id;
      this.undoReminderBefore = before;
      this.undoReminderAfter = after;
    } catch { this.message = '提醒已变化，请重新核对'; }
  }

  aboutToDisappear(): void {
    this.stopWatchingCatalog();
    this.catalogLoadId++;
    if (this.reminderTimer >= 0) { clearInterval(this.reminderTimer); this.reminderTimer = -1; }
    this.clearFeedback();
  }

  private todayEntries(): HabitEntry[] {
    return this.journal.entries.filter((e: HabitEntry): boolean => e.day === this.today);
  }

  private total(kind: string): number {
    return this.todayEntries().filter((e: HabitEntry): boolean => e.kind === kind)
      .reduce((sum: number, e: HabitEntry): number => sum + e.amount, 0);
  }

  private todayCooking(): CookingLog[] {
    return (this.journal.local?.cooking ?? []).filter((log: CookingLog): boolean => log.day === this.today);
  }

  private mealViews(): V3MealView[] {
    const done: string[] = this.todayCooking().map((log: CookingLog): string => log.slot);
    return [
      { slot: 'breakfast', label: '早餐', done: done.includes('breakfast') },
      { slot: 'lunch', label: '午餐', done: done.includes('lunch') },
      { slot: 'dinner', label: '晚餐', done: done.includes('dinner') }
    ];
  }

  private mealCount(): number {
    return this.mealViews().filter((row: V3MealView): boolean => row.done).length;
  }

  private todayLabel(): string {
    const date = new Date(this.today + 'T12:00:00');
    const names: string[] = ['日', '一', '二', '三', '四', '五', '六'];
    return `${date.getMonth() + 1}月${date.getDate()}日 周${names[date.getDay()]}`;
  }

  private streak(): number {
    const days: Set<string> = new Set<string>();
    cookedMeals(this.journal).forEach((meal: CookedMeal): void => { days.add(meal.day); });
    let cursor: string = this.today;
    if (!days.has(cursor)) { cursor = shiftDay(cursor, -1); }
    let count: number = 0;
    while (days.has(cursor)) {
      count += 1;
      cursor = shiftDay(cursor, -1);
    }
    return count;
  }

  private currentMeal(): MealPlan | undefined {
    const shopping = this.activeShoppingMeal();
    if (shopping) { return shopping; }
    const drafts = this.journal.meals.filter((meal: MealPlan): boolean => meal.day === this.today && meal.phase === 'pick');
    return drafts[drafts.length - 1];
  }

  private activeShoppingMeal(): MealPlan | undefined {
    return resumeMeal(this.journal, this.activeShoppingMealId, this.today);
  }

  private shoppingMeal(): MealPlan | undefined {
    return this.activeShoppingMeal();
  }

  private currentShoppingItems(): GroceryItem[] { return this.shoppingMeal()?.items ?? []; }

  private currentShoppingBought(): string[] { return this.shoppingMeal()?.bought ?? []; }

  private heroRecipe(): CatalogRecipe | undefined {
    const meal: MealPlan | undefined = this.currentMeal();
    const id: string | undefined = meal?.selected[0];
    if (id) { return this.recipeById(id); }
    return suggestRecipes(this.journal, this.catalog, this.today, slotAt(new Date().getHours()))[0]?.recipe;
  }

  private recipeById(id: string): CatalogRecipe | undefined {
    const frozen = this.currentMeal()?.recipeSnapshots?.find((recipe: CatalogRecipe): boolean => recipe.id === id);
    if (frozen) { return frozen; }
    return this.catalog.find((recipe: CatalogRecipe): boolean => recipe.id === id) ??
      this.legacyCatalog.find((recipe: CatalogRecipe): boolean => recipe.id === id) ??
      this.journal.local?.recipes.find((recipe: CatalogRecipe): boolean => recipe.id === id);
  }

  private heroName(): string {
    const meal = this.currentMeal();
    if (!meal?.selected.length) { return this.heroRecipe()?.name ?? '今晚吃什么？'; }
    return meal.selected.map((id: string): string => this.recipeById(id)?.name ??
      meal.cards.find((card: CookingCard): boolean => card.id === id)?.name ?? '已保存菜谱').join('、');
  }

  private heroMeta(): string {
    const meal = this.currentMeal();
    const recipe: CatalogRecipe | undefined = this.heroRecipe();
    if (meal?.selected.length) {
      const state = meal.phase === 'done' ? '本餐已完成' : meal.phase === 'cook' ? `正在烹饪 · 第 ${meal.step + 1} 步` :
        `${meal.selected.length} 道菜 · ${meal.items.length} 样食材`;
      return `${meal.day === this.today ? '今天' : meal.day} · ${state}${meal.selected.length === 1 && recipe ?
        ` · 约 ${recipe.timeMinutes} 分钟 · ${this.difficultyText(recipe.difficulty)} · 本餐 ${this.recipeServings(recipe)} 人份 · 原方 ${recipe.servings} 人份` : ''}`;
    }
    if (!recipe) { return '选好菜，食材会列在采购清单里。'; }
    const difficulty: string = recipe.difficulty === 'easy' ? '新手' : recipe.difficulty === 'medium' ? '进阶' : '挑战';
    return `今日推荐 · 约 ${recipe.timeMinutes} 分钟 · ${difficulty} · 原方 ${recipe.servings} 人份`;
  }

  private itemCount(): number { return this.shoppingMeal()?.items.length ?? 0; }

  private canStartCooking(): boolean {
    return canStartMealCooking(this.shoppingMeal(), this.today);
  }

  private canStartWithHome(): boolean {
    return canStartMealCooking(this.shoppingMeal(), this.today, true) && this.pendingShopping().length > 0;
  }

  private startWithHome(): void {
    if (!this.canStartWithHome()) { this.message = '请先核对餐食日期和采购清单'; return; }
    const count = this.pendingShopping().length;
    this.getUIContext().showAlertDialog({ title: '确认剩余食材都在家？',
      message: `还有 ${count} 项没有标为已买。开始后仍会保留未买状态，不会把家中食材记成采购。`, autoCancel: true,
      primaryButton: { value: '确认开始', action: (): void => { this.clearFeedback(); this.openMeal('cook-on-hand', this.shoppingMeal()?.mealSlot ?? ''); } },
      secondaryButton: { value: '返回清单', action: (): void => {} } });
  }

  private openQuickMeal(slot: string = slotAt(new Date().getHours())): void {
    const latest = loadJournal(this.folder);
    this.journal = latest;
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { mealRecordSlot: slot, historyDay: this.today } });
  }

  private waterGoal(): number {
    return this.journal.local?.waterGoalMl ? this.journal.local.waterGoalMl : 2000;
  }

  private sleepGoal(): number { return this.journal.local?.sleepGoalMinutes ?? 480; }

  private workoutGoal(): number { return this.journal.local?.workoutGoalMinutes ?? 30; }

  private addWater(amount: number, reminderId: string = ''): void {
    const today = dayKey(new Date());
    const entry: HabitEntry = { id: uniqueId(), kind: 'water', day: today, amount: amount, label: '', start: '', end: '' };
    const rule = reminderId ? this.journal.life?.reminders.find((row: LifeReminder): boolean => row.id === reminderId) : undefined;
    if (reminderId && (!rule || !dueInPage(rule, new Date()))) { this.message = '提醒已更新，请重新核对'; return; }
    try {
      this.journal = saveHealthRecord(this.folder, entry, '', rule ? { id: rule.id, snapshot: JSON.stringify(rule) } : undefined);
      this.today = today; this.message = '';
    } catch (error) { this.message = error instanceof Error ? error.message : '饮水保存失败，请重试'; }
  }

  private async markMeal(slot: string): Promise<void> {
    this.journal = loadJournal(this.folder);
    const exists: boolean = this.todayCooking().some((log: CookingLog): boolean => log.slot === slot);
    if (exists) {
      this.message = '这一餐已经记过了';
      return;
    }
    const latest = loadJournal(this.folder);
    this.journal = latest;
    const meal: MealPlan | undefined = this.currentMeal();
    const recipeId: string | undefined = meal?.selected[0] ?? this.heroRecipe()?.id;
    if (!recipeId) {
      this.message = '先选一道菜再记餐';
      return;
    }
    if (meal && meal.phase === 'cook') { this.openMeal('', slot); return; }
    if (meal && meal.phase === 'list') {
      if (meal.day > this.today) { this.message = `安排在 ${meal.day}，日期未到`; return; }
      if (!this.canStartCooking()) { this.goTab(2); return; }
      this.clearFeedback(); this.openMeal('cook', slot); return;
    }
    if (!meal || meal.phase === 'done' || meal.phase === 'pick') { this.openMeal('select', slot); }
  }

  private shoppingPercent(): number {
    const total: number = this.currentShoppingItems().length;
    if (!total) { return 0; }
    return Math.round(this.shoppingBought().length / total * 100);
  }

  private pendingShopping(): GroceryItem[] {
    const bought: string[] = this.currentShoppingBought();
    return this.currentShoppingItems().filter((item: GroceryItem): boolean => !bought.includes(item.key));
  }

  private shoppingBought(): GroceryItem[] {
    const bought: string[] = this.currentShoppingBought();
    return this.currentShoppingItems().filter((item: GroceryItem): boolean => bought.includes(item.key));
  }

  private clearFeedback(): void {
    if (this.undoTimer >= 0) { clearTimeout(this.undoTimer); this.undoTimer = -1; }
    this.feedbackVisible = false;
    this.undoKind = ''; this.undoUntil = 0;
    this.undoMealId = ''; this.undoBought = []; this.undoMealShape = '';
    this.undoReminderId = '';
    this.undoReminderBefore = ''; this.undoReminderAfter = '';
  }

  private armFeedback(kind: string, text: string): void {
    this.clearFeedback();
    this.undoKind = kind; this.undoUntil = Date.now() + 8000;
    this.feedbackText = text; this.feedbackVisible = true; this.message = '';
    this.undoTimer = setTimeout((): void => { this.clearFeedback(); }, 8000);
  }

  private mealListShape(meal: MealPlan): string {
    return JSON.stringify([meal.day, JSON.stringify(meal.selected), JSON.stringify(meal.selections), JSON.stringify(meal.items)]);
  }

  private checkFeedback(): void {
    if (!this.feedbackVisible) { return; }
    const meal = this.journal.meals.find((row: MealPlan): boolean => row.id === this.undoMealId);
    if (Date.now() >= this.undoUntil || (this.undoKind === 'shopping' &&
      (!meal || meal.phase !== 'list' || this.mealListShape(meal) !== this.undoMealShape))) { this.clearFeedback(); }
  }

  private buyAll(): void { this.changeBought(undefined); }

  private toggleBought(item: GroceryItem): void { this.changeBought(item); }

  private changeBought(item: GroceryItem | undefined): void {
    const mealId = this.shoppingMeal()?.id ?? '';
    if (!mealId || this.shoppingMeal()?.phase !== 'list') { return; }
    const changes: V4BoughtChange[] = [];
    let shape = '';
    let label = '';
    try {
      this.journal = updateJournal(this.folder, (journal: Journal): void => {
        const meal = journal.meals.find((row: MealPlan): boolean => row.id === mealId);
        if (!meal || meal.phase !== 'list') { throw new Error('这餐已进入烹饪，清单只供核对'); }
        shape = this.mealListShape(meal);
        if (item) {
          const current = meal.items.find((row: GroceryItem): boolean => row.key === item.key);
          if (!current || JSON.stringify(current) !== JSON.stringify(item)) { throw new Error('清单已更新'); }
          const before = meal.bought.includes(item.key);
          changes.push({ key: item.key, before: before, after: !before });
          meal.bought = before ? meal.bought.filter((key: string): boolean => key !== item.key) : meal.bought.concat(item.key);
          label = `${before ? '改回待买' : '已买'}：${current.name}`;
        } else {
          for (const row of meal.items) {
            if (!meal.bought.includes(row.key)) { changes.push({ key: row.key, before: false, after: true }); }
          }
          meal.bought = meal.items.map((row: GroceryItem): string => row.key);
          label = `已买齐 ${meal.items.length} 项`;
        }
      });
      if (!changes.length) { return; }
      this.shoppingRevision += 1;
      this.armFeedback('shopping', label);
      this.undoMealId = mealId; this.undoBought = changes; this.undoMealShape = shape;
    } catch (error) {
      this.message = error instanceof Error ? error.message : '采购状态保存失败';
      this.journal = loadJournal(this.folder);
      this.checkFeedback();
    }
  }

  private undoFeedback(): void {
    if (!this.feedbackVisible || Date.now() >= this.undoUntil) { this.clearFeedback(); return; }
    const kind = this.undoKind;
    const changes = this.undoBought.slice();
    const mealId = this.undoMealId;
    const shape = this.undoMealShape;
    const reminderId = this.undoReminderId;
    const reminderBefore = this.undoReminderBefore;
    const reminderAfter = this.undoReminderAfter;
    try {
      this.journal = updateJournal(this.folder, (journal: Journal): void => {
        if (kind === 'shopping') {
          const meal = journal.meals.find((row: MealPlan): boolean => row.id === mealId);
          if (!meal || meal.phase !== 'list' || this.mealListShape(meal) !== shape ||
            changes.some((change: V4BoughtChange): boolean => meal.bought.includes(change.key) !== change.after)) {
            throw new Error('清单已变化，保留当前采购进度');
          }
          // Restore only touched keys, preserving purchases made from other pages.
          for (const change of changes) {
            meal.bought = meal.bought.filter((key: string): boolean => key !== change.key);
            if (change.before) { meal.bought.push(change.key); }
          }
        }
        if (reminderId) {
          const row = journal.life?.reminders.find((rule: LifeReminder): boolean => rule.id === reminderId);
          if (!row || JSON.stringify(row) !== reminderAfter) { throw new Error('提醒已更新，保留当前状态'); }
          const old = JSON.parse(reminderBefore) as LifeReminder;
          row.handledDay = old.handledDay; row.snoozeUntil = old.snoozeUntil;
        }
      });
      if (kind === 'shopping') { this.shoppingRevision += 1; }
      this.message = '已撤销';
    } catch (error) {
      this.message = error instanceof Error ? error.message : '未能撤销，请重新核对';
      this.journal = loadJournal(this.folder);
    }
    this.clearFeedback();
  }

  private openMeal(intent: string, mealSlot: string = ''): void {
    if (intent === 'shopping') { this.goTab(2); return; }
    const latest = loadJournal(this.folder);
    this.journal = latest;
    const current: MealPlan | undefined = this.currentMeal();
    const cookingIntent = intent === 'cook' || intent === 'cook-on-hand';
    if (current?.phase === 'cook' || cookingIntent) { this.clearFeedback(); }
    const meal: MealPlan | undefined = intent === 'select' && (current?.phase === 'done' || current?.phase === 'cook') ? undefined : current;
    this.getUIContext().getRouter().pushUrl({
      url: 'pages/Index',
      params: { mealId: (cookingIntent ? this.activeShoppingMeal()?.id : meal?.id) ?? '', intent: intent, mealSlot: mealSlot,
        recipeId: intent === 'recipe' ? this.heroRecipe()?.id : undefined }
    });
  }

  private heroActionLabel(): string {
    const meal: MealPlan | undefined = this.currentMeal();
    if (!meal || meal.phase === 'pick') { return '去选菜'; }
    if (meal.phase === 'list') {
      if (this.pendingShopping().length) { return '去采购'; }
      return meal.day > this.today ? '安排日期未到' : '开始做';
    }
    if (meal.phase === 'cook') { return '继续烹饪'; }
    return '查看本餐';
  }

  private heroActionIntent(): string {
    const meal: MealPlan | undefined = this.currentMeal();
    if (!meal || meal.phase === 'pick') { return 'select'; }
    if (meal.phase === 'list') { return this.pendingShopping().length ? 'shopping' : 'cook'; }
    return '';
  }

  private mainActionEnabled(): boolean {
    const meal = this.currentMeal();
    return !(meal?.phase === 'list' && !this.pendingShopping().length && !this.canStartCooking());
  }

  private runMainAction(): void {
    if (!this.mainActionEnabled()) { return; }
    if (this.currentMeal()?.phase === 'cook' || this.heroActionIntent() === 'cook') { this.clearFeedback(); }
    this.openMeal(this.heroActionIntent());
  }

  private openHeroDetails(): void {
    if (this.heroRecipe() || this.currentMeal()?.selected.length) { this.openMeal('recipe'); }
    else { this.openMeal('select'); }
  }

  private heroTag(): string {
    const meal = this.currentMeal();
    if (!meal?.selected.length) { return '推荐'; }
    if (meal.day !== this.today) { return '安排'; }
    const log = this.todayCooking().find((row: CookingLog): boolean => row.mealId === meal.id);
    const slot = log?.slot ?? meal.mealSlot ?? (meal.phase === 'done' ? '' : slotAt(new Date(this.reminderClock).getHours()));
    return slot ? (slot === 'breakfast' ? '早餐' : slot === 'lunch' ? '午餐' : '晚餐') : '本餐';
  }

  private photoKey(recipe: CatalogRecipe): string {
    return `${this.catalogEndpoint}:${recipe.id}:${this.catalogVersion}:${recipe.photoSha256 ?? ''}:${recipe.localPhotoPath ?? ''}:${recipe.cover ?? ''}`;
  }

  private showPhoto(recipe: CatalogRecipe | undefined): boolean {
    if (!recipe?.cover) { return false; }
    return recipeImageSource(recipe) !== '' && !this.failedPhotos.includes(this.photoKey(recipe));
  }

  private photoFailed(recipe: CatalogRecipe | undefined): void {
    if (!recipe) { return; }
    const key = this.photoKey(recipe);
    if (!this.failedPhotos.includes(key)) { this.failedPhotos = this.failedPhotos.concat(key); }
  }

  private shoppingStatus(): string {
    const meal = this.shoppingMeal();
    if (!meal) { return '暂无清单'; }
    if (meal.phase === 'cook') { return '烹饪中 · 仅供核对'; }
    if (meal.phase === 'done') { return '本餐已完成 · 仅供核对'; }
    return this.pendingShopping().length ? `还差 ${this.pendingShopping().length} 样` : '已买齐';
  }

  private shoppingDate(): string {
    const meal = this.shoppingMeal();
    return meal ? `${meal.day === this.today ? '今天' : meal.day}${meal.day > this.today ? ' · 未来安排' : ''}` : '';
  }

  private openRecords(slot: string = ''): void {
    const latest = loadJournal(this.folder);
    this.journal = latest;
    if (slot && quickMealForSlot(latest, this.today, slot)) {
      this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { historyDay: this.today, mealRecordSlot: slot } });
      return;
    }
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { historyDay: this.today } });
  }

  private openHealth(kind: string): void {
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { reminderKind: kind } });
  }

  private openSettings(): void {
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Settings' });
  }

  private completeWelcome(): void {
    this.showWelcome = false;
    try {
      const prefs = readAppPreferences(this.folder);
      writeAppPreferences(this.folder, { serviceUrl: prefs.serviceUrl, onboardingComplete: true });
    } catch {
      this.message = '欢迎状态暂未保存';
    }
  }

  private openWelcomeAccount(): void {
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Account', params: { from: 'welcome' } });
  }

  private openRecipe(recipe: CatalogRecipe): void {
    if (!this.catalogReady && !this.journal.local?.recipes.some((row: CatalogRecipe): boolean => row.id === recipe.id)) { return; }
    this.getUIContext().getRouter().pushUrl({
      url: 'pages/Index',
      params: { mealId: this.selectionMeal()?.id ?? '', intent: 'recipe', recipeId: recipe.id }
    });
  }

  private browseCatalog(): CatalogRecipe[] {
    const result = this.catalog.slice();
    for (const recipe of this.journal.local?.recipes ?? []) {
      if (!result.some((row: CatalogRecipe): boolean => row.id === recipe.id)) { result.push(recipe); }
    }
    return result;
  }

  private openRecipeFlow(intent: string): void {
    const meal = intent === 'plan' && this.currentTab === 2 ? this.shoppingMeal() : this.selectionMeal();
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Index', params: {
      mealId: meal?.phase === 'pick' || meal?.phase === 'list' ? meal.id : '', intent: intent
    } });
  }

  private selectionMeal(): MealPlan | undefined {
    const drafts = this.journal.meals.filter((meal: MealPlan): boolean => meal.phase === 'pick');
    if (drafts.length) { return drafts[drafts.length - 1]; }
    const lists = this.journal.meals.filter((meal: MealPlan): boolean => meal.phase === 'list');
    return lists[lists.length - 1];
  }

  private difficultyText(level: string): string {
    if (level === 'easy') { return '新手'; }
    if (level === 'medium') { return '进阶'; }
    return '挑战';
  }

  private visibleRecipes(): CatalogRecipe[] {
    const query: string = this.recipeQuery.trim().toLowerCase();
    return this.browseCatalog().filter((item: CatalogRecipe): boolean => {
      if (query.length > 0 && item.name.toLowerCase().indexOf(query) < 0 &&
        !item.ingredients.some((part: RecipeIngredient): boolean => part.name.toLowerCase().indexOf(query) >= 0) &&
        !(item.extraIngredientNames ?? []).some((name: string): boolean => name.toLowerCase().indexOf(query) >= 0)) {
        return false;
      }
      if (this.recipeFilter === 'favorites' && !this.journal.favorites.includes(item.id)) { return false; }
      if (this.recipeFilter === 'quick') { return item.timeMinutes <= 15; }
      if (this.recipeFilter === 'beginner') { return item.difficulty === 'easy'; }
      if (this.recipeFilter === 'breakfast') { return item.mealSlots.indexOf('breakfast') >= 0; }
      return true;
    }).sort((a: CatalogRecipe, b: CatalogRecipe): number => a.timeMinutes - b.timeMinutes ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  // Recommendations and history intentionally use only the current active public catalog.
  // Personal and legacy recipes stay available through the existing browser and favorites flow.
  private publicVisibleRecipes(): CatalogRecipe[] {
    const activeIds: Set<string> = new Set<string>(this.catalog.map((item: CatalogRecipe): string => item.id));
    return this.visibleRecipes().filter((item: CatalogRecipe): boolean => activeIds.has(item.id));
  }

  private latestCookedDays(): Map<string, string> {
    const latest = new Map<string, string>();
    for (const meal of cookedMeals(this.journal)) {
      if (!validDay(meal.day) || meal.day > this.today) { continue; }
      for (const id of meal.recipeIds) {
        if ((latest.get(id) ?? '') < meal.day) { latest.set(id, meal.day); }
      }
    }
    return latest;
  }

  private recentPublicRecipes(): V3RecentRecipeView[] {
    const latest = this.latestCookedDays();
    const rows: V3RecentRecipeView[] = [];
    this.catalog.forEach((item: CatalogRecipe): void => {
      const day = latest.get(item.id);
      if (day) { rows.push({ item: item, day: day }); }
    });
    return rows.sort((a: V3RecentRecipeView, b: V3RecentRecipeView): number => b.day.localeCompare(a.day) ||
        (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0)).slice(0, 5);
  }

  private recommendedRecipe(): CatalogRecipe | undefined {
    return this.publicVisibleRecipes().find((item: CatalogRecipe): boolean => item.id === this.recommendedRecipeId);
  }

  private chooseRecommendedRecipe(excludeId: string = ''): void {
    const candidates = this.publicVisibleRecipes();
    if (!candidates.length) { this.recommendedRecipeId = ''; return; }
    const latest = this.latestCookedDays();
    const alternatives = candidates.filter((item: CatalogRecipe): boolean => item.id !== excludeId);
    const pool = alternatives.length ? alternatives : candidates;
    const cutoff = shiftDay(this.today, -6);
    const fresh = pool.filter((item: CatalogRecipe): boolean => (latest.get(item.id) ?? '') < cutoff);
    const choices = fresh.length ? fresh : pool;
    this.recommendedRecipeId = choices[Math.floor(Math.random() * choices.length)].id;
  }

  private clearRecipeRecommendation(): void {
    this.recommendedRecipeId = '';
  }

  private canSharePendingShopping(): boolean {
    const meal = this.shoppingMeal();
    return !!this.catalogContext && !!meal && meal.phase === 'list' && meal.day >= this.today &&
      meal.items.length > 0 && this.pendingShopping().length > 0 && !this.sharingShopping;
  }

  private async sharePendingShopping(): Promise<void> {
    const context = this.catalogContext;
    const meal = this.shoppingMeal();
    if (!context || !meal || !this.canSharePendingShopping()) { return; }
    const lines = this.pendingShopping().map((item: GroceryItem): string => `${item.name} ${item.quantity} ${item.unit}`);
    if (!lines.length) { return; }
    this.sharingShopping = true;
    this.message = '';
    try {
      await shareRecipeText(context, lines.join('\n'), '待买清单');
    } catch (error) {
      this.message = error instanceof Error ? error.message : '分享待买清单失败';
    } finally {
      this.sharingShopping = false;
    }
  }

  private filterChipList(): V3FilterChip[] {
    return [
      { label: '全部', key: 'all' },
      { label: '15 分钟内', key: 'quick' },
      { label: '新手', key: 'beginner' },
      { label: '收藏', key: 'favorites' }
    ];
  }

  private featuredRecipes(): CatalogRecipe[] {
    if (this.recipeQuery.trim().length > 0 || this.recipeFilter !== 'all') { return []; }
    return suggestRecipes(this.journal, this.browseCatalog(), this.today, slotAt(new Date().getHours()))
      .slice(0, 1).map((item: MealSuggestion): CatalogRecipe => item.recipe);
  }

  private legacyFavoriteRecipes(): CatalogRecipe[] {
    const query = this.recipeQuery.trim().toLowerCase();
    return this.legacyCatalog.filter((recipe: CatalogRecipe): boolean => this.journal.favorites.includes(recipe.id) &&
      (!query || recipe.name.toLowerCase().includes(query) || recipe.ingredients.some((part: RecipeIngredient): boolean =>
        part.name.toLowerCase().includes(query)) || (recipe.extraIngredientNames ?? []).some((name: string): boolean =>
        name.toLowerCase().includes(query))));
  }

  private recipeServings(recipe: CatalogRecipe): number {
    const meal: MealPlan | undefined = this.currentMeal();
    const selections = meal?.selections?.filter((selection: RecipeSelection): boolean => selection.recipeId === recipe.id) ?? [];
    return selections.length ? selections.reduce((total: number, row: RecipeSelection): number => total + row.servings, 0) : recipe.servings;
  }

  private visibleRecipeCount(): number {
    return this.visibleRecipes().length + (this.recipeFilter === 'favorites' ? this.legacyFavoriteRecipes().length : 0);
  }

  private shoppingRecipe(): CatalogRecipe | undefined {
    const id: string | undefined = this.activeShoppingMeal()?.selected[0];
    return id ? this.recipeById(id) : undefined;
  }

  private shoppingIngredientNotes(): string[] {
    const meal = this.activeShoppingMeal();
    if (!meal) { return []; }
    return meal.selected.map((id: string): string => {
      const recipe = this.recipeById(id);
      if (!recipe?.ingredientNotes?.length) { return ''; }
      return `${recipe.name} · 原方基准 ${recipe.servings} 人份：${recipe.ingredientNotes.join('、')}`;
    }).filter((note: string): boolean => note.length > 0);
  }

  private menuRecipes(): CatalogRecipe[] {
    return this.visibleRecipes().filter((recipe: CatalogRecipe): boolean => !this.featuredRecipes().some((featured: CatalogRecipe): boolean => featured.id === recipe.id));
  }

  private clearRecipeFilters(): void {
    this.recipeQuery = '';
    this.recipeFilter = 'all';
    this.clearRecipeRecommendation();
  }



  private statsTrend(): PeriodTrend {
    const journal: Journal = {
      version: this.journal.version,
      entries: this.journal.entries.filter((entry: HabitEntry): boolean => entry.day <= this.today),
      meals: this.journal.meals.filter((meal: MealPlan): boolean => meal.day <= this.today),
      favorites: this.journal.favorites,
      plans: this.journal.plans,
      local: this.journal.local ? {
        recipes: this.journal.local.recipes,
        cooking: this.journal.local.cooking.filter((log: CookingLog): boolean => log.day <= this.today),
        waterGoalMl: this.journal.local.waterGoalMl,
        sleepGoalMinutes: this.journal.local.sleepGoalMinutes,
        workoutGoalMinutes: this.journal.local.workoutGoalMinutes
      } : undefined,
      life: this.journal.life
    };
    return periodTrend(journal, this.statsDay, this.statsPeriod);
  }

  private currentWeekStart(): string {
    const weekday: number = (new Date(this.today + 'T12:00:00').getDay() + 6) % 7;
    return shiftDay(this.today, -weekday);
  }

  private statsWeekStart(): string { return weekDates(this.statsDay)[0]; }

  private statsMonthStart(): string { return `${this.statsDay.slice(0, 7)}-01`; }

  private currentMonthStart(): string { return `${this.today.slice(0, 7)}-01`; }

  private canMoveStatsForward(): boolean {
    return this.statsPeriod === 'month' ? this.statsMonthStart() < this.currentMonthStart() : this.statsWeekStart() < this.currentWeekStart();
  }

  private canMoveStatsBackward(): boolean {
    return this.statsPeriod === 'month' ? this.statsMonthStart() > '1900-01-01' : this.statsWeekStart() > '1900-01-01';
  }

  private weekRangeText(): string {
    const days: string[] = weekDates(this.statsDay);
    const start: string = days[0];
    const end: string = days[6] > this.today ? this.today : days[6];
    return `${start.replace(/-/g, '.')} – ${end.replace(/-/g, '.')}`;
  }

  private clampStatsDay(): void {
    if (!validDay(this.statsDay) || this.statsDay < '1900-01-01' ||
      (this.statsPeriod === 'month' ? this.statsMonthStart() > this.currentMonthStart() : this.statsWeekStart() > this.currentWeekStart())) {
      this.statsDay = this.today;
    }
  }
  private refreshHealthRecords(): void {
    try { this.journal = loadJournal(this.folder); }
    catch { this.message = '本机记录读取失败，请重新打开'; }
  }
  private monthRows(): string[][] {
    const days = this.statsDays().map((row: TrendDay): string => row.day);
    const offset = (new Date(days[0] + 'T12:00:00').getDay() + 6) % 7;
    const cells: string[] = [];
    for (let i = 0; i < offset; i++) { cells.push(''); }
    cells.push(...days);
    while (cells.length % 7) { cells.push(''); }
    const rows: string[][] = [];
    for (let i = 0; i < cells.length; i += 7) { rows.push(cells.slice(i, i + 7)); }
    return rows;
  }
  private statsForDay(day: string): TrendDay | undefined { return this.statsDays().find((row: TrendDay): boolean => row.day === day); }
  private statsMaximum(): number { return this.statsDays().reduce((max: number, row: TrendDay): number => Math.max(max, this.statsMetricValue(row)), 1); }
  private statsBarHeight(row: TrendDay): number {
    const value = this.statsMetricValue(row); return value ? Math.max(4, Math.round(value / this.statsMaximum() * 86)) : 3;
  }
  private statsMonthLevel(day: string): number {
    const row = this.statsForDay(day); const value = row ? this.statsMetricValue(row) : 0;
    return value ? value / this.statsMaximum() > 0.65 ? 2 : 1 : 0;
  }
  private statsOverview(): V4PeriodMetricView {
    const label = this.statsMetricLabel();
    return this.periodMetricRows().find((row: V4PeriodMetricView): boolean => row.label === label) ?? this.periodMetricRows()[3];
  }
  private statsCaption(): string {
    if (this.statsMetric === 'water') { return '图中单位为 L，未记饮水的日期不计入日均。点日期查看明细。'; }
    if (this.statsMetric === 'sleep') { return '图中单位为小时，跨夜睡眠归起床日，未记录日不计入日均。点日期查看明细。'; }
    if (this.statsMetric === 'sport') { return '图中单位为分钟，多条运动按实际分钟累计。点日期查看明细。'; }
    return '按完成的整餐计数，同一餐中的多道菜记为一餐。点日期查看明细。';
  }
  private statsDailyRows(): TrendDay[] { return this.statsDays().filter((row: TrendDay): boolean => row.day <= this.today && row.day >= '1900-01-01').slice(-7).reverse(); }
  private statsRecordsCount(day: string): number { return this.journal.entries.filter((row: HabitEntry): boolean => row.day === day).length; }
  private calendarCellHeight(): number { return Math.max(49, Math.ceil(24 * (this.catalogContext?.config.fontSizeScale ?? 1) + 25)); }

  private statsRangeText(): string {
    if (this.statsPeriod === 'week') { return this.weekRangeText(); }
    return `${this.statsDay.slice(0, 4)}年${Number(this.statsDay.slice(5, 7))}月`;
  }

  private statsShift(delta: number): void {
    if (this.statsPeriod === 'week') {
      const next = shiftDay(this.statsDay, delta * 7);
      if (delta > 0 && !this.canMoveStatsForward()) { return; }
      if (delta < 0 && !this.canMoveStatsBackward()) { return; }
      this.statsDay = next < '1900-01-01' ? '1900-01-01' : next;
      return;
    }
    const source = new Date(this.statsMonthStart() + 'T12:00:00');
    source.setMonth(source.getMonth() + delta);
    const next = dayKey(source);
    if (delta > 0 && !this.canMoveStatsForward()) { return; }
    if (delta < 0 && next < '1900-01-01') { return; }
    this.statsDay = next;
  }

  private statsDays(): TrendDay[] { return this.statsTrend().days; }

  private statsMetricValue(row: TrendDay): number {
    return this.statsMetric === 'water' ? row.water : this.statsMetric === 'sleep' ? row.sleep :
      this.statsMetric === 'sport' ? row.exercise : row.mealsCooked;
  }

  private statsMetricLabel(): string {
    return this.statsMetric === 'water' ? '饮水' : this.statsMetric === 'sleep' ? '睡眠' : this.statsMetric === 'sport' ? '运动' : '自炊';
  }

  private statsMetricUnit(): string { return this.statsMetric === 'water' ? 'L' : this.statsMetric === 'sleep' ? '小时' : this.statsMetric === 'sport' ? '分钟' : '餐'; }

  private statsMetricValueText(value: number): string {
    if (!value) { return '—'; }
    if (this.statsMetric === 'water') { return (value / 1000).toFixed(2).replace(/0$/, '').replace(/\.0$/, ''); }
    if (this.statsMetric === 'sleep') { return (value / 60).toFixed(1); }
    return `${value}`;
  }

  private periodMetricRows(): V4PeriodMetricView[] {
    const totals = this.statsTrend().totals;
    return [
      { label: '饮水', value: totals.waterDays ? (totals.water / totals.waterDays / 1000).toFixed(2).replace(/0$/, '').replace(/\.0$/, '') : '—', unit: 'L/有记录日均', detail: `记录 ${totals.waterDays} 天 · 累计 ${totals.water} mL` },
      { label: '睡眠', value: totals.sleepDays ? this.sleepDailyValue() : '—', unit: '有记录日均', detail: `记录 ${totals.sleepDays} 天` },
      { label: '运动', value: totals.exerciseRecorded ? `${totals.exercise}` : '—', unit: '分钟累计', detail: totals.exerciseRecorded ? '按实际分钟合计' : '暂无运动记录' },
      { label: '自炊', value: `${this.statsTrend().mealsCooked}`, unit: '餐', detail: `完成 ${this.statsTrend().cookingDays} 天 · 多菜一餐只计一次` }
    ];
  }



  private sleepDailyValue(): string {
    const totals = this.statsTrend().totals;
    if (!totals.sleepDays) { return '—'; }
    const avgMinutes: number = Math.round(totals.averageSleep);
    const avgHours: number = Math.floor(avgMinutes / 60);
    const remainder: number = avgMinutes % 60;
    return remainder > 0 ? `${avgHours} 小时 ${remainder} 分` : `${avgHours} 小时`;
  }



  private shoppingSource(): string {
    const meal: MealPlan | undefined = this.shoppingMeal();
    if (!meal || !meal.selected.length) { return ''; }
    const source: string[] = meal.selected.map((id: string): string => {
      const recipe: CatalogRecipe | undefined = this.recipeById(id);
      const selections = meal.selections?.filter((item: RecipeSelection): boolean => item.recipeId === id) ?? [];
      const servings = selections.length ? selections.reduce((total: number, row: RecipeSelection): number => total + row.servings, 0) : recipe?.servings;
      return `${recipe?.name ?? meal.cards.find((card: CookingCard): boolean => card.id === id)?.name ?? '已保存菜谱'}${servings ? ` · 本餐 ${servings} 人份 · 原方 ${recipe?.servings ?? '未知'} 人份` : ' · 份数未记录'}`;
    });
    return `${this.shoppingDate()} · ${source.join('、')}`;
  }

  private todayGoalDetail(kind: string): string {
    if (this.todayGoalReached(kind)) { return '已达标'; }
    if (kind === 'water') {
      const goal: number = this.waterGoal();
      return `目标 ${goal % 1000 === 0 ? goal / 1000 : (goal / 1000).toFixed(1)} L`;
    }
    if (kind === 'sleep') { return `目标 ${this.sleepGoal() / 60} 小时`; }
    return `目标 ${this.workoutGoal()} 分钟`;
  }

  private todayGoalReached(kind: string): boolean {
    if (kind === 'water') { return this.total('water') >= this.waterGoal(); }
    if (kind === 'sleep') { return this.total('sleep') >= this.sleepGoal(); }
    return this.total('sport') >= this.workoutGoal();
  }



  private openHistory(day: string): void {
    if (!validDay(day) || day < '1900-01-01' || day > dayKey(new Date())) { return; }
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { historyDay: day } });
  }

  private todayTaskViews(): V4TaskView[] {
    return lifeTasks(this.journal, this.today).map((task: LifeTask): V4TaskView => ({
      record: task, id: task.id, seriesId: task.seriesId, day: task.day, title: task.title, series: !!task.seriesId,
      done: task.status === 'done', skipped: task.status === 'skipped'
    }));
  }

  private taskCountLabel(): string {
    const tasks = this.todayTaskViews();
    const pending = tasks.filter((task: V4TaskView): boolean => !task.done && !task.skipped).length;
    const skipped = tasks.filter((task: V4TaskView): boolean => task.skipped).length;
    const done = tasks.filter((task: V4TaskView): boolean => task.done).length;
    return pending ? `还剩 ${pending} 项${skipped ? ` · 跳过 ${skipped}` : ''}` :
      skipped ? `完成 ${done} · 跳过 ${skipped}` : tasks.length ? '全部完成' : '暂无事项';
  }

  private toggleTodayTask(task: V4TaskView): void {
    if (task.skipped) { return; }
    try {
      // The displayed ID and version are checked against the latest Journal by the shared service.
      this.journal = changeLifeTask(this.folder, task.record, task.done ? 'pending' : 'done');
      this.message = '';
    } catch (error) {
      this.message = error instanceof Error ? error.message : '待办保存失败';
      this.refreshHealthRecords();
    }
  }

  private goTab(index: number): void {
    this.currentTab = index;
    this.checkFeedback();
    this.tabsController.changeIndex(index);
  }

  private v4BarHeight(): number {
    const scale = this.catalogContext?.config.fontSizeScale ?? 1;
    return Math.max(60, Math.ceil(42 + 18 * scale));
  }

  @Builder
  tabBar(item: V3TabItem) {
    Column({ space: 2 }) {
      Image(this.currentTab === item.index ? item.selectedIcon : item.icon)
        .width(22)
        .height(22)
      Text(item.label)
        .fontSize(12)
        .fontWeight(this.currentTab === item.index ? FontWeight.Bold : FontWeight.Normal)
        .fontColor(this.currentTab === item.index ? $r('app.color.v4_accent') : $r('app.color.v4_muted'))
    }
    .justifyContent(FlexAlign.Center)
    .height(this.v4BarHeight())
    .width('100%')
    .backgroundColor($r('app.color.v4_surface'))
    .border({ width: { top: 1 }, color: $r('app.color.v4_rule') })
    .accessibilityText(`${item.label}${this.currentTab === item.index ? '，当前页面' : ''}`)
    .onClick((): void => { this.goTab(item.index); })
  }

  @Builder
  v4Circle(checked: boolean, small: boolean = false) {
    Row() {
      if (checked) { Image($r('app.media.check')).width(small ? 11 : 13).height(small ? 11 : 13).fillColor($r('app.color.v4_on_primary')) }
    }.width(small ? 20 : 23).height(small ? 20 : 23).borderRadius(12).justifyContent(FlexAlign.Center)
      .backgroundColor(checked ? $r('app.color.v4_check') : Color.Transparent)
      .border({ width: checked ? 0 : 1.6, color: $r('app.color.v4_outline') }).flexShrink(0)
  }

  @Builder
  mealPill(item: V3MealView) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 8 }) {
        this.v4Circle(item.done, true)
        Text(item.label).fontSize(15).fontColor($r('app.color.v4_ink')).flexShrink(1)
      }.padding({ top: 6, bottom: 6 })
    }.v4Control().padding({ left: 0, right: 8 })
      .accessibilityText(`${item.label}，${item.done ? '已记录，查看记录' : '未记录，进入真实餐食流程'}`)
      .onClick((): void => { if (item.done) { this.openRecords(item.slot); } else { this.markMeal(item.slot); } })
  }

  @Builder
  statCell(item: V3StatData) {
    Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
      Row({ space: 8 }) {
        Column().width(6).height(6).borderRadius(3).backgroundColor(item.color)
        Text(item.label).fontSize(16).fontColor($r('app.color.v4_ink'))
      }.margin({ right: 10 })
      Text(item.detail).fontSize(12).fontColor(item.detail === '已达标' ? $r('app.color.v4_success') : $r('app.color.v4_muted'))
        .flexGrow(1).margin({ right: 8 })
      Text() {
        Span(item.value).fontSize(20).fontWeight(FontWeight.Medium)
        Span(` ${item.unit}`).fontSize(13)
      }.fontColor($r('app.color.v4_ink')).textAlign(TextAlign.End)
    }.width('100%').constraintSize({ minHeight: 54 }).padding({ top: 10, bottom: 10 })
      .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
      .accessibilityText(`${item.label} ${item.value} ${item.unit}，记录${item.label}`)
      .onClick((): void => { this.openHealth(item.label === '饮水' ? 'water' : item.label === '睡眠' ? 'sleep' : 'activity'); })
  }

  @Builder
  filterChip(item: V3FilterChip) {
    Button(item.label, { type: ButtonType.Normal }).v4Control().fontSize(15).padding({ left: 2, right: 2, top: 10, bottom: 10 })
      .borderRadius(0).fontWeight(this.recipeFilter === item.key ? FontWeight.Medium : FontWeight.Normal)
      .fontColor(this.recipeFilter === item.key ? $r('app.color.v4_ink') : $r('app.color.v4_muted'))
      .border({ width: { bottom: this.recipeFilter === item.key ? 2 : 0 }, color: $r('app.color.v4_accent') })
      .margin({ right: 18 }).onClick((): void => { this.recipeFilter = item.key; this.clearRecipeRecommendation(); })
  }

  @Builder
  recipeRecommendation() {
    if (this.publicVisibleRecipes().length) {
      Column({ space: 7 }) {
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
        Text('帮我选一道').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
        if (this.recommendedRecipe() && this.publicVisibleRecipes().length > 1) {
          Button('换一道', { type: ButtonType.Normal }).v4Control().fontSize(14).padding({ left: 4, right: 0 })
            .onClick((): void => { this.chooseRecommendedRecipe(this.recommendedRecipe()!.id); })
        }
      }.width('100%').constraintSize({ minHeight: 40 })
      if (this.recommendedRecipe()) {
        Button({ type: ButtonType.Normal }) {
          Row({ space: 12 }) {
            if (this.showPhoto(this.recommendedRecipe())) {
              Image(recipeImageSource(this.recommendedRecipe()!)).width(58).height(58).borderRadius(10).objectFit(ImageFit.Cover)
                .onError((): void => { this.photoFailed(this.recommendedRecipe()); }).accessibilityLevel('no')
            } else {
              Column() { Text(this.recommendedRecipe()!.category).fontSize(12).fontColor($r('app.color.v4_muted')) }
                .width(58).height(58).borderRadius(10).justifyContent(FlexAlign.Center).backgroundColor($r('app.color.v4_warm'))
            }
            Column({ space: 3 }) {
              Text(this.recommendedRecipe()!.name).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
              Text(`约 ${this.recommendedRecipe()!.timeMinutes} 分钟 · ${this.difficultyText(this.recommendedRecipe()!.difficulty)} · 原方 ${this.recommendedRecipe()!.servings} 人份`)
                .fontSize(13).fontColor($r('app.color.v4_muted'))
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            this.v4Icon($r('app.media.v4_right'), 17)
          }.width('100%')
        }.v4Control().width('100%').padding({ left: 0, right: 0, top: 7, bottom: 7 })
          .onClick((): void => { this.openRecipe(this.recommendedRecipe()!); })
      } else {
        Text('点按后从当前筛选的在架菜中挑一道').fontSize(14).fontColor($r('app.color.v4_muted')).width('100%')
      }
      if (!this.recommendedRecipe()) {
        Button('开始推荐', { type: ButtonType.Normal }).v4Control().fontSize(14).padding({ left: 0, right: 0 })
          .onClick((): void => { this.chooseRecommendedRecipe(); })
      }
      }.width('100%').padding({ top: 11, bottom: 7 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
    }
  }

  @Builder
  recentRecipesSection() {
    if (this.recentPublicRecipes().length) {
      Column({ space: 0 }) {
      Button({ type: ButtonType.Normal }) {
        Row({ space: 8 }) {
          Text('最近做过').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
          Text(this.recentRecipesOpen ? '收起' : `${this.recentPublicRecipes().length} 道 · 展开`).fontSize(14).fontColor($r('app.color.v4_accent'))
          Image($r('app.media.v4_down')).width(17).height(17).rotate({ angle: this.recentRecipesOpen ? 180 : 0 }).accessibilityLevel('no')
        }.width('100%').padding({ top: 9, bottom: 9 })
      }.v4Control().width('100%').padding(0).accessibilityText(`最近做过，${this.recentRecipesOpen ? '收起' : '展开'}`)
        .onClick((): void => { this.recentRecipesOpen = !this.recentRecipesOpen; })
      if (this.recentRecipesOpen) {
        ForEach(this.recentPublicRecipes(), (row: V3RecentRecipeView) => {
          Button({ type: ButtonType.Normal }) {
            Row({ space: 10 }) {
              Text(row.item.name).fontSize(15).fontColor($r('app.color.v4_ink')).layoutWeight(1)
              Text(row.day.replace('-', '.').replace('-', '.')).fontSize(13).fontColor($r('app.color.v4_muted'))
              this.v4Icon($r('app.media.v4_right'), 15)
            }.width('100%').padding({ top: 7, bottom: 7 })
          }.v4Control().width('100%').padding(0).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
            .onClick((): void => { this.openRecipe(row.item); })
        }, (row: V3RecentRecipeView): string => `${row.item.id}:${row.day}`)
      }
      }.width('100%').padding({ top: 7, bottom: 7 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
    }
  }

  @Builder
  featuredRecipe(item: CatalogRecipe) {
    Button({ type: ButtonType.Normal }) {
      Column({ space: 8 }) {
        if (this.showPhoto(item)) {
          Image(recipeImageSource(item)).width('100%').height(156).objectFit(ImageFit.Cover).borderRadius(12)
            .onError((): void => { this.photoFailed(item); }).accessibilityLevel('no')
        } else {
          Column() { Text(item.category).fontSize(18).fontColor($r('app.color.v4_muted')) }
            .width('100%').height(150).justifyContent(FlexAlign.Center).backgroundColor($r('app.color.v4_warm')).borderRadius(12)
        }
        Row({ space: 10 }) {
          Text(item.name).fontSize(29).fontWeight(FontWeight.Normal).letterSpacing(0.6).fontColor($r('app.color.v4_ink')).layoutWeight(1)
          Text('推荐').fontSize(12).fontColor($r('app.color.v4_seal')).padding(3).border({ width: 1, color: $r('app.color.v4_seal') }).borderRadius(3)
          this.v4Icon($r('app.media.v4_right'), 17)
        }.width('100%')
        Text(`约 ${item.timeMinutes} 分钟 · ${this.difficultyText(item.difficulty)} · 原方 ${item.servings} 人份`)
          .fontSize(14).fontColor($r('app.color.v4_muted')).width('100%')
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.v4Control().width('100%').padding(0).margin({ top: 10, bottom: 16 }).onClick((): void => { this.openRecipe(item); })
  }

  @Builder
  recipeMenuRow(row: V3RecipeMenuRow) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 12 }) {
        if (this.showPhoto(row.item)) {
          Image(recipeImageSource(row.item)).width(66).height(66).borderRadius(10).objectFit(ImageFit.Cover)
            .onError((): void => { this.photoFailed(row.item); }).accessibilityLevel('no')
        } else {
          Column() { Text(row.item.category).fontSize(12).fontColor($r('app.color.v4_muted')) }
            .width(66).height(66).borderRadius(10).justifyContent(FlexAlign.Center).backgroundColor($r('app.color.v4_warm'))
        }
        Column({ space: 5 }) {
          Text(row.item.name).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
          Text(`约 ${row.item.timeMinutes} 分钟 · ${this.difficultyText(row.item.difficulty)}${this.legacyCatalog.some((recipe: CatalogRecipe): boolean => recipe.id === row.item.id) ? ' · 已下架收藏' : ''}`)
            .fontSize(13).fontColor($r('app.color.v4_muted'))
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        this.v4Icon($r('app.media.v4_right'), 17)
      }.width('100%')
    }.v4Control().width('100%').padding({ left: 0, right: 0, top: 13, bottom: 13 }).constraintSize({ minHeight: 84 })
      .borderRadius(0).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') }).onClick((): void => { this.openRecipe(row.item); })
  }

  @Builder
  shoppingRow(row: V3ShoppingRowView, summary: boolean = false) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 14 }) {
        this.v4Circle(row.bought)
        Text(row.item.name).fontSize(row.bought ? 15 : summary ? 17 : 18)
          .fontWeight(row.bought ? FontWeight.Normal : FontWeight.Medium)
          .fontColor(row.bought ? $r('app.color.v4_muted') : $r('app.color.v4_ink'))
          .decoration({ type: row.bought ? TextDecorationType.LineThrough : TextDecorationType.None,
            color: $r('app.color.v4_muted') }).layoutWeight(1)
        Text() {
          Span(`${row.item.quantity}`).fontSize(row.bought ? 15 : 24).fontWeight(row.bought ? FontWeight.Normal : FontWeight.Medium)
          Span(` ${row.item.unit}`).fontSize(row.bought ? 15 : 16)
        }.fontColor(row.bought ? $r('app.color.v4_muted') : $r('app.color.v4_ink'))
          .textAlign(TextAlign.End).constraintSize({ maxWidth: '45%' }).flexShrink(0)
      }.width('100%').padding({ top: 9, bottom: 9 })
    }.v4Control().width('100%').padding(0)
      .constraintSize({ minHeight: row.bought ? 46 : summary ? 54 : 64 })
      .borderRadius(0).border({ width: { bottom: row.bought ? 0 : 1 }, color: $r('app.color.v4_rule') })
      .stateEffect(this.shoppingMeal()?.phase === 'list')
      .accessibilityText(`${row.item.name}，${row.bought ? '已买' : '待买'}，${row.item.quantity} ${row.item.unit}${this.shoppingMeal()?.phase !== 'list' ? '，仅供核对' : ''}`)
      .onClick((): void => { if (this.shoppingMeal()?.phase === 'list') { this.toggleBought(row.item); } })
  }



  @Builder
  v4Icon(icon: Resource, size: number = 18) {
    Image(icon).width(size).height(size).accessibilityLevel('no')
  }

  @Builder
  v4Feedback() {
    if (this.feedbackVisible) {
      Row({ space: 8 }) {
        Text(this.feedbackText).fontSize(14).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        Button('撤销', { type: ButtonType.Normal }).v4Control().fontSize(14).fontWeight(FontWeight.Medium)
          .padding({ left: 8, right: 8 }).onClick((): void => { this.undoFeedback(); })
      }.width('100%').constraintSize({ minHeight: 44 }).padding({ left: 14, right: 6 })
        .backgroundColor($r('app.color.v4_tint')).borderRadius(12).margin({ bottom: 8 })
    }
  }

  @Builder
  v4FootAction(shopping: boolean = false) {
    Column() {
      this.v4Feedback()
      if (shopping && this.shoppingMeal()?.phase === 'list' && this.pendingShopping().length) {
        Button('其余食材都在家，直接开始').v4Control().width('100%').constraintSize({ minHeight: 50 })
          .padding(12).fontSize(17).fontWeight(FontWeight.Medium)
          .backgroundColor(this.canStartWithHome() ? $r('app.color.v4_primary') : $r('app.color.v4_tint'))
          .fontColor(this.canStartWithHome() ? $r('app.color.v4_on_primary') : $r('app.color.v4_muted'))
          .borderRadius(12).enabled(this.canStartWithHome()).opacity(1)
          .accessibilityText('剩余未买食材都在家中，保留未买状态并开始做菜')
          .onClick((): void => { this.startWithHome(); })
      } else {
        Button(this.heroActionLabel(), { type: ButtonType.Normal }).v4Control().width('100%')
          .constraintSize({ minHeight: 50 }).padding(12).fontSize(17).fontWeight(FontWeight.Medium)
          .backgroundColor(this.mainActionEnabled() ? $r('app.color.v4_primary') : $r('app.color.v4_tint'))
          .fontColor(this.mainActionEnabled() ? $r('app.color.v4_on_primary') : $r('app.color.v4_muted'))
          .borderRadius(12).enabled(this.mainActionEnabled()).opacity(1)
          .onClick((): void => { this.runMainAction(); })
      }
    }.width('100%').padding({ left: 20, right: 20, top: 8, bottom: 12 }).backgroundColor($r('app.color.v4_bg'))
  }

  @Builder
  v4Hero() {
    Button({ type: ButtonType.Normal }) {
      Column({ space: 0 }) {
        if (this.showPhoto(this.heroRecipe())) {
          Image(recipeImageSource(this.heroRecipe()!)).width('100%').height(164).objectFit(ImageFit.Cover).borderRadius(12)
            .onError((): void => { this.photoFailed(this.heroRecipe()); }).accessibilityLevel('no')
        } else {
          Column({ space: 6 }) {
            Text(this.heroRecipe()?.category ?? '今晚吃什么？').fontSize(20).fontColor($r('app.color.v4_ink'))
            Text(this.heroRecipe() ? '暂无菜品照片' : '选一道想吃的菜').fontSize(14).fontColor($r('app.color.v4_muted'))
          }.width('100%').height(150).justifyContent(FlexAlign.Center).backgroundColor($r('app.color.v4_tint')).borderRadius(12)
        }
        Row({ space: 10 }) {
          Text(this.heroTag().split('').join('\n')).fontSize(12).fontColor($r('app.color.v4_seal'))
            .padding({ left: 3, right: 3, top: 4, bottom: 4 }).border({ width: 1.3, color: $r('app.color.v4_seal') }).borderRadius(3)
          // No redistributable Chinese handwriting font is bundled: use the device system font.
          Text(this.heroName()).fontSize(30).fontWeight(FontWeight.Normal).letterSpacing(0.6)
            .fontColor($r('app.color.v4_ink')).layoutWeight(1)
          this.v4Icon($r('app.media.v4_right'))
        }.width('100%').margin({ top: 12, bottom: 3 })
        Text(this.heroMeta()).fontSize(14).fontColor($r('app.color.v4_muted')).width('100%')
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.v4Control().width('100%').padding(0).margin({ top: 8, bottom: 12 })
      .accessibilityText(`${this.heroName()}，${this.heroMeta()}，查看食谱`)
      .onClick((): void => { this.openHeroDetails(); })
  }

  @Builder
  v4TasksAndReminders() {
    Column({ space: 0 }) {
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
        Text('今日待办').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
        Text(this.taskCountLabel()).fontSize(13).fontColor($r('app.color.v4_muted')).margin({ left: 8, right: 8 })
        Button('管理全部', { type: ButtonType.Normal }).v4Control().fontSize(14).padding({ left: 2, right: 0 })
          .onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Weekly', params: { day: this.today } }); })
      }.width('100%').constraintSize({ minHeight: 44 })
      ForEach(this.todayTaskViews(), (task: V4TaskView) => {
        Button({ type: ButtonType.Normal }) {
          Row({ space: 10 }) {
            this.v4Circle(task.done, true)
            Text(task.title).fontSize(15).fontColor(task.done || task.skipped ? $r('app.color.v4_muted') : $r('app.color.v4_ink'))
              .decoration({ type: task.done ? TextDecorationType.LineThrough : TextDecorationType.None }).layoutWeight(1)
            if (task.skipped) { Text('已跳过').fontSize(13).fontColor($r('app.color.v4_muted')) }
          }.width('100%').padding({ top: 10, bottom: 10 })
        }.v4Control().width('100%').padding(0).borderRadius(0)
          .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') }).stateEffect(!task.skipped)
          .accessibilityText(`${task.title}，${task.done ? '已完成，点按取消' : task.skipped ? '已跳过，管理全部中修改' : '未完成，点按打卡'}`)
          .onClick((): void => {
            if (task.skipped) { this.getUIContext().getRouter().pushUrl({ url: 'pages/Weekly', params: { day: task.day } }); }
            else { this.toggleTodayTask(task); }
          })
      }, (task: V4TaskView): string => `${task.series ? 'series' : 'once'}:${task.id}:${task.day}`)
      ForEach(this.pageReminders(), (rule: LifeReminder) => {
        Column({ space: 2 }) {
          Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
            Row({ space: 8 }) {
              this.v4Icon(rule.kind === 'water' ? $r('app.media.v4_water') : $r('app.media.v4_list'), 19)
              Text(rule.title).fontSize(15).fontColor($r('app.color.v4_ink')).flexShrink(1)
            }.flexShrink(1)
            Text(`${String(rule.hour).padStart(2, '0')}:${String(rule.minute).padStart(2, '0')} 到点`)
              .fontSize(13).fontColor($r('app.color.v4_muted'))
          }.width('100%').constraintSize({ minHeight: 44 })
          Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween }) {
            Button(rule.kind === 'water' ? '记 250 mL' : '去记录', { type: ButtonType.Normal }).v4Control()
              .fontSize(14).padding({ left: 8, right: 8 }).backgroundColor($r('app.color.v4_tint')).borderRadius(10)
              .onClick((): void => { this.respondToReminder(rule, 'record'); })
            Button('稍后 10 分钟', { type: ButtonType.Normal }).v4Control().fontSize(14).padding({ left: 6, right: 6 })
              .onClick((): void => { this.respondToReminder(rule, 'later'); })
            Button('忽略本次', { type: ButtonType.Normal }).v4Control().fontSize(14).padding({ left: 6, right: 6 })
              .onClick((): void => { this.respondToReminder(rule, 'ignore'); })
          }.width('100%')
        }.width('100%').margin({ top: 6, bottom: 4 })
      }, (rule: LifeReminder): string => rule.id)
    }.width('100%').padding({ top: 14, bottom: 10 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
  }

  @Builder
  todayTab() {
    Column({ space: 0 }) {
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
        Row({ space: 8 }) {
          Text('今日').fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink'))
          Text(this.todayLabel()).fontSize(13).fontColor($r('app.color.v4_muted')).flexShrink(1)
        }.constraintSize({ minHeight: 44 }).flexShrink(1)
        Row({ space: 0 }) {
          Button({ type: ButtonType.Normal }) {
            Row({ space: 3 }) {
              this.v4Icon($r('app.media.v4_water'), 19)
              Text('+250 mL').fontSize(14).fontColor($r('app.color.v4_accent'))
            }
          }.v4Control().padding({ left: 0, right: 0 }).accessibilityText('饮水加 250 毫升')
            .onClick((): void => { this.addWater(250); })
          Button({ type: ButtonType.Normal }) { this.v4Icon($r('app.media.v4_settings'), 22) }
            .v4Control().width(44).padding(0).accessibilityText('设置').onClick((): void => { this.openSettings(); })
        }
      }.width('100%').constraintSize({ minHeight: 56 }).padding({ left: 20, right: 20 })
      Scroll() {
        Column({ space: 0 }) {
          this.v4Hero()
          if (this.shoppingMeal()) {
            Button({ type: ButtonType.Normal }) {
              Row({ space: 8 }) {
                Text('采购清单').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
                Text(this.shoppingStatus()).fontSize(14).fontColor($r('app.color.v4_accent')).flexShrink(1)
                this.v4Icon($r('app.media.v4_right'), 16)
              }.width('100%')
            }.v4Control().width('100%').padding(0).onClick((): void => { this.goTab(2); })
              ForEach(this.pendingShopping().slice(0, 2), (item: GroceryItem) => {
              this.shoppingRow({ item: item, bought: false }, true)
              }, (item: GroceryItem): string => `${item.key}:${this.shoppingRevision}`)
          }
          Column({ space: 0 }) {
            Row({ space: 8 }) {
              Text(`连续自炊 ${this.streak()} 天`).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
              Button(`今天 ${this.mealCount()} 餐 · 记一餐`, { type: ButtonType.Normal }).v4Control().fontSize(13).padding(4)
                .accessibilityText(`今天已记 ${this.mealCount()} 餐，快速补记一餐`)
                .onClick((): void => { this.openQuickMeal(); })
            }.width('100%').constraintSize({ minHeight: 44 })
            Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween }) {
              ForEach(this.mealViews(), (item: V3MealView) => { this.mealPill(item) }, (item: V3MealView): string => item.slot)
            }.width('100%')
          }.width('100%').padding({ top: 14, bottom: 10 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
          this.v4TasksAndReminders()
          Column({ space: 0 }) {
            Button({ type: ButtonType.Normal }) {
              Row() {
                Text('身体').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
                Text(`记录 ${this.todayEntries().length} 条`).fontSize(14).fontColor($r('app.color.v4_accent'))
                this.v4Icon($r('app.media.v4_right'), 16)
              }.width('100%')
            }.v4Control().width('100%').padding(0).onClick((): void => { this.openRecords(); })
            this.statCell({ label: '饮水', value: `${this.total('water')}`, unit: 'mL', detail: this.todayGoalDetail('water'), color: $r('app.color.v4_water') })
            this.statCell({ label: '睡眠', value: this.total('sleep') ? `${(this.total('sleep') / 60).toFixed(1)}` : '—', unit: '小时', detail: this.todayGoalDetail('sleep'), color: $r('app.color.v4_sleep') })
            this.statCell({ label: '运动', value: `${this.total('sport')}`, unit: '分钟', detail: this.todayGoalDetail('workout'), color: $r('app.color.v4_run') })
          }.width('100%').padding({ top: 14, bottom: 10 })
          if (this.message.length) { Text(this.message).fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 8 }) }
        }.width('100%').padding({ left: 20, right: 20, bottom: 20 })
      }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
      Column() { LifeUndoBar({ folder: this.folder, onChanged: (): void => { this.refreshHealthRecords(); } }) }.width('100%').padding({ left: 20, right: 20 })
      Column() { HealthUndoBar({ folder: this.folder, onChanged: (): void => { this.refreshHealthRecords(); } }) }.width('100%').padding({ left: 20, right: 20 })
      this.v4FootAction()
    }.width('100%').height('100%').backgroundColor($r('app.color.v4_bg'))
  }

  @Builder
  recipesTab() {
    Column({ space: 0 }) {
      Row() {
        Text('食谱').fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        Text(`${this.visibleRecipeCount()} 道`).fontSize(14).fontColor($r('app.color.v4_muted'))
      }.width('100%').constraintSize({ minHeight: 56 }).padding({ left: 20, right: 20 })
      Scroll() {
        Column({ space: 0 }) {
          Row({ space: 9 }) {
            this.v4Icon($r('app.media.v4_search'), 20)
            TextInput({ text: this.recipeQuery, placeholder: '搜菜名、食材' }).layoutWeight(1).height(48).fontSize(15)
              .fontColor($r('app.color.v4_ink')).placeholderColor($r('app.color.v4_muted')).backgroundColor(Color.Transparent)
              .padding(0).accessibilityText('搜索菜名或食材').onChange((value: string): void => { this.recipeQuery = value; this.clearRecipeRecommendation(); })
          }.width('100%').padding({ left: 12, right: 8 }).borderRadius(12).backgroundColor($r('app.color.v4_warm')).margin({ top: 8, bottom: 6 })
          Flex({ wrap: FlexWrap.Wrap }) {
            ForEach(this.filterChipList(), (item: V3FilterChip) => { this.filterChip(item) }, (item: V3FilterChip): string => item.key)
          }.width('100%').border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
          Button({ type: ButtonType.Normal }) {
            Row({ space: 8 }) {
              this.v4Icon($r('app.media.v4_pantry'))
              Text('用手边食材找菜').fontSize(15).fontColor($r('app.color.v4_accent')).layoutWeight(1)
              this.v4Icon($r('app.media.v4_right'), 17)
            }.width('100%')
          }.v4Control().width('100%').padding(0).constraintSize({ minHeight: 48 }).onClick((): void => { this.openRecipeFlow('pantry'); })
          this.recipeRecommendation()
          this.recentRecipesSection()
          Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
            Button(this.recipeFilter === 'breakfast' ? '早餐 · 显示全部' : '早餐食谱', { type: ButtonType.Normal }).v4Control().fontSize(13).padding(0)
              .onClick((): void => { this.recipeFilter = this.recipeFilter === 'breakfast' ? 'all' : 'breakfast'; this.clearRecipeRecommendation(); })
            Button('多选安排这餐', { type: ButtonType.Normal }).v4Control().fontSize(13).padding(0).onClick((): void => { this.openRecipeFlow('select'); })
          }.width('100%')
          if (this.currentMeal()?.phase === 'cook') {
            Button({ type: ButtonType.Normal }) {
              Row({ space: 10 }) {
                Column({ space: 4 }) {
                  Text(`继续做${this.heroName()}`).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
                  Text(`已到整餐第 ${this.currentMeal()!.step + 1} 步`).fontSize(13).fontColor($r('app.color.v4_muted'))
                }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                this.v4Icon($r('app.media.v4_right'))
              }.width('100%')
            }.v4Control().width('100%').padding(12).backgroundColor($r('app.color.v4_tint')).borderRadius(12)
              .margin({ top: 10, bottom: 18 }).onClick((): void => { this.openMeal(''); })
          }
          ForEach(this.featuredRecipes(), (recipe: CatalogRecipe) => { this.featuredRecipe(recipe) }, (recipe: CatalogRecipe): string => `${recipe.id}:${this.catalogVersion}`)
          if (this.menuRecipes().length) {
            Row() {
              Text(this.featuredRecipes().length ? '再看看这些' : '找到的食谱').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
              Text(`${this.menuRecipes().length} 道`).fontSize(13).fontColor($r('app.color.v4_muted'))
            }.width('100%').constraintSize({ minHeight: 44 })
            ForEach(this.menuRecipes(), (recipe: CatalogRecipe) => { this.recipeMenuRow({ item: recipe }) }, (recipe: CatalogRecipe): string => `${recipe.id}:${this.catalogVersion}`)
          }
          if (this.recipeFilter === 'favorites' && this.legacyFavoriteRecipes().length) {
            Text('已下架收藏 · 仅查看原方').fontSize(14).fontColor($r('app.color.v4_muted')).margin({ top: 16, bottom: 8 })
            ForEach(this.legacyFavoriteRecipes(), (recipe: CatalogRecipe) => { this.recipeMenuRow({ item: recipe }) }, (recipe: CatalogRecipe): string => `${recipe.id}:legacy:${this.catalogVersion}`)
          }
          if (!this.visibleRecipeCount()) {
            Column({ space: 12 }) {
              Text(!this.catalogReady ? this.catalogStatus.includes('失败') ? '菜谱暂时没读到，请重试' : '正在读取菜谱…' : this.recipeFilter === 'favorites' && !this.recipeQuery ? '还没收藏食谱' : this.browseCatalog().length ? '没有找到这道菜' : '当前没有在架菜谱')
                .fontSize(20).fontColor($r('app.color.v4_ink'))
              Text(this.recipeFilter === 'favorites' ? '在菜谱详情点收藏，喜欢的做法留在这里。' : '试试其他菜名、食材或筛选条件。')
                .fontSize(15).fontColor($r('app.color.v4_muted'))
              Button(this.recipeFilter === 'favorites' ? '看看全部食谱' : '清除筛选', { type: ButtonType.Normal }).v4Control()
                .onClick((): void => { this.clearRecipeFilters(); })
            }.width('100%').padding({ top: 36, bottom: 36 })
          }
          Row({ space: 8 }) {
            Text(`${this.catalogStatus} · 用时为估计值`).fontSize(13).fontColor($r('app.color.v4_muted')).layoutWeight(1)
            Button({ type: ButtonType.Normal }) {
              Row({ space: 6 }) { this.v4Icon($r('app.media.v4_refresh'), 17); Text('刷新').fontSize(14).fontColor($r('app.color.v4_accent')) }
            }.v4Control().enabled(!this.catalogRefreshing)
              .onClick((): void => { this.refreshPublicCatalog(true); })
          }.width('100%').margin({ top: 6, bottom: 12 })
          if (this.message.length) { Text(this.message).fontSize(13).fontColor($r('app.color.v4_muted')).width('100%') }
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, bottom: 20 })
      }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
      if (this.selectionMeal()?.phase === 'pick' && this.selectionMeal()!.selected.length) {
        Column() {
          Button(`安排这餐 · 已选 ${this.selectionMeal()!.selected.length} 道`, { type: ButtonType.Normal }).v4Control().width('100%')
            .constraintSize({ minHeight: 50 }).padding(12).fontSize(17).fontWeight(FontWeight.Medium).borderRadius(12)
            .backgroundColor($r('app.color.v4_primary')).fontColor($r('app.color.v4_on_primary')).onClick((): void => { this.openRecipeFlow('plan'); })
        }.width('100%').padding({ left: 20, right: 20, top: 10, bottom: 12 })
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.v4_bg'))
  }

  @Builder
  shoppingTab() {
    Column({ space: 0 }) {
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
        Text('采购').fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink'))
        if (this.shoppingMeal()) {
          Text() {
            Span('已买 ').fontSize(15)
            Span(`${this.shoppingBought().length}`).fontSize(20).fontWeight(FontWeight.Medium)
            Span(` / ${this.itemCount()}`).fontSize(15)
          }.fontColor($r('app.color.v4_ink'))
        }
      }.width('100%').constraintSize({ minHeight: 56 }).padding({ left: 20, right: 20 })
      if (this.shoppingMeal()) {
        Column() {
          Row() {
            Column().width(`${this.shoppingPercent()}%`).height(4).backgroundColor($r('app.color.v4_check'))
            Blank().height(4)
          }.height(4).width('100%').backgroundColor($r('app.color.v4_rule')).borderRadius(2)
            .accessibilityText(`已买 ${this.shoppingBought().length} 项，共 ${this.itemCount()} 项，采购进度 ${this.shoppingPercent()}%`)
        }.width('100%').padding({ left: 20, right: 20 })
      }
      Scroll() {
        Column({ space: 0 }) {
          if (!this.shoppingMeal()) {
            Column({ space: 10 }) {
              this.v4Icon($r('app.media.v4_list'), 40)
              Text('还没有采购清单').fontSize(20).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
              Text('选好菜，按份量列出要买的食材。').fontSize(15).fontColor($r('app.color.v4_muted'))
            }.width('100%').padding({ top: 60, bottom: 60 }).alignItems(HorizontalAlign.Center)
          } else {
            Button({ type: ButtonType.Normal }) {
              Row({ space: 14 }) {
                if (this.showPhoto(this.shoppingRecipe())) {
                  Image(recipeImageSource(this.shoppingRecipe()!)).width(52).height(52).objectFit(ImageFit.Cover).borderRadius(9)
                    .onError((): void => { this.photoFailed(this.shoppingRecipe()); }).accessibilityLevel('no')
                } else {
                  Column() { Text(this.shoppingRecipe()?.category ?? '本餐').fontSize(12).fontColor($r('app.color.v4_muted')) }
                    .width(52).height(52).borderRadius(9).justifyContent(FlexAlign.Center).backgroundColor($r('app.color.v4_tint'))
                }
                Column({ space: 3 }) {
                  Text(this.heroName()).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
                  Text(this.shoppingSource()).fontSize(13).fontColor($r('app.color.v4_muted'))
                }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                this.v4Icon($r('app.media.v4_right'))
              }.width('100%')
            }.v4Control().width('100%').padding({ top: 16, bottom: 8, left: 0, right: 0 })
              .onClick((): void => { this.openHeroDetails(); })
            if (this.shoppingMeal()?.phase !== 'list') {
              Text(this.shoppingStatus()).fontSize(14).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 12 })
            }
            if (this.pendingShopping().length && this.shoppingMeal()?.phase === 'list') {
              Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
                Text(`待买 ${this.pendingShopping().length}`).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
                Row({ space: 12 }) {
                  if (this.shoppingMeal()?.phase === 'list') {
                    Button('全部买齐', { type: ButtonType.Normal }).v4Control().fontSize(15).padding({ left: 4, right: 0 })
                      .onClick((): void => { this.buyAll(); })
                  }
                  if (this.canSharePendingShopping()) {
                    Button(this.sharingShopping ? '分享中…' : '分享待买', { type: ButtonType.Normal }).v4Control().fontSize(15).padding({ left: 4, right: 0 })
                      .enabled(!this.sharingShopping).onClick((): void => { this.sharePendingShopping(); })
                  }
                }
              }.width('100%').constraintSize({ minHeight: 44 }).margin({ top: 16 })
                ForEach(this.pendingShopping(), (item: GroceryItem) => {
                this.shoppingRow({ item: item, bought: false })
                }, (item: GroceryItem): string => `${item.key}:${this.shoppingRevision}`)
            } else if (this.pendingShopping().length) {
              Row({ space: 10 }) {
                this.v4Circle(true)
                Text(`家中已有 ${this.pendingShopping().length} 项 · 保持未买状态`).fontSize(15).fontColor($r('app.color.v4_ink'))
                  .layoutWeight(1)
              }.width('100%').padding({ top: 18, bottom: 18 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
            } else {
              Row({ space: 10 }) {
                this.v4Circle(true)
                Text(this.shoppingMeal()?.phase === 'done' ? '本餐已完成' : this.shoppingMeal()?.phase === 'cook' ?
                  `正在烹饪 · 第 ${this.shoppingMeal()!.step + 1} 步` : '食材已备齐')
                  .fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_success')).layoutWeight(1)
              }.width('100%').padding({ top: 24, bottom: 24 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
            }
            if (this.shoppingBought().length) {
              Button({ type: ButtonType.Normal }) {
                Row({ space: 8 }) {
                  Text(`已买 ${this.shoppingBought().length} 项`).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
                  Text(this.shoppingBoughtOpen ? '收起' : '展开').fontSize(15).fontColor($r('app.color.v4_accent'))
                  Image($r('app.media.v4_down')).width(17).height(17).rotate({ angle: this.shoppingBoughtOpen ? 180 : 0 })
                    .accessibilityLevel('no')
                }.width('100%').padding({ top: 8, bottom: 8 })
              }.v4Control().width('100%').padding(0).margin({ top: 16 })
                .accessibilityText(`已买 ${this.shoppingBought().length} 项，${this.shoppingBoughtOpen ? '收起' : '展开'}`)
                .onClick((): void => { this.shoppingBoughtOpen = !this.shoppingBoughtOpen; })
              if (this.shoppingBoughtOpen) {
                ForEach(this.shoppingBought(), (item: GroceryItem) => {
                  this.shoppingRow({ item: item, bought: true })
                }, (item: GroceryItem): string => `${item.key}:${this.shoppingRevision}`)
              }
            }
            if (this.shoppingMeal()?.phase === 'list') {
              Button('调整选菜与份数', { type: ButtonType.Normal }).v4Control().fontSize(15).padding(0).margin({ top: 12 })
                .onClick((): void => { this.openRecipeFlow('plan'); })
            }
            if (this.shoppingIngredientNotes().length) {
              Column({ space: 7 }) {
                Text('原方范围与适量').fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
                ForEach(this.shoppingIngredientNotes(), (note: string) => {
                  Text(note).fontSize(14).fontColor($r('app.color.v4_muted')).width('100%')
                }, (note: string): string => note)
              }.width('100%').alignItems(HorizontalAlign.Start).padding(12).margin({ top: 18 })
                .backgroundColor($r('app.color.v4_tint')).borderRadius(10)
            }
          }
          if (this.message.length) { Text(this.message).fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 10 }) }
        }.width('100%').padding({ left: 20, right: 20, bottom: 20 })
      }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
      this.v4FootAction(true)
    }.width('100%').height('100%').backgroundColor($r('app.color.v4_bg'))
  }

  @Builder
  statsWeekChart() {
    Scroll() {
      Row({ space: 4 }) {
        ForEach(this.statsDays(), (row: TrendDay, index: number) => {
          Button({ type: ButtonType.Normal }) {
            Column({ space: 7 }) {
              Text(row.day > this.today ? '未到' : this.statsMetricValueText(this.statsMetricValue(row))).fontSize(13).fontColor($r('app.color.v4_ink'))
              Column() {
                Column().width(22).height(this.statsBarHeight(row)).borderRadius(4)
                  .backgroundColor(this.statsMetricValue(row) ? $r('app.color.v4_check') : $r('app.color.v4_rule'))
              }.height(90).justifyContent(FlexAlign.End)
              Text(row.day === this.today ? '今天' : `周${['一', '二', '三', '四', '五', '六', '日'][index]}`).fontSize(12).fontColor($r('app.color.v4_muted'))
            }.width('100%').padding({ top: 5, bottom: 5 })
          }.v4Control().constraintSize({ minWidth: 44, minHeight: 150 }).layoutWeight(1).padding(0)
            .enabled(row.day <= this.today && row.day >= '1900-01-01')
            .backgroundColor(row.day === this.today ? $r('app.color.v4_tint') : Color.Transparent)
            .accessibilityText(`${row.day}，${this.statsMetricLabel()} ${this.statsMetricValueText(this.statsMetricValue(row))} ${this.statsMetricUnit()}，${row.day > this.today ? '日期未到' : '查看记录'}`)
            .onClick((): void => { this.openHistory(row.day); })
        }, (row: TrendDay): string => row.day)
      }.constraintSize({ minWidth: 332 }).width('100%')
    }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).width('100%').margin({ top: 20, bottom: 8 })
  }
  @Builder
  statsMonthChart() {
    Scroll() {
      Column({ space: 5 }) {
        Row({ space: 3 }) {
          ForEach(['一', '二', '三', '四', '五', '六', '日'], (label: string) => {
            Text(label).fontSize(12).fontColor($r('app.color.v4_muted')).layoutWeight(1).textAlign(TextAlign.Center)
          }, (label: string): string => label)
        }.width('100%')
        ForEach(this.monthRows(), (week: string[], index: number) => {
          Row({ space: 3 }) {
            ForEach(week, (day: string, cell: number) => {
              if (day) {
                Button({ type: ButtonType.Normal }) {
                  Column({ space: 4 }) {
                    Text(`${Number(day.slice(8))}`).fontSize(14).fontColor(this.statsMonthLevel(day) === 2 ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
                    Column().width(4).height(4).borderRadius(2).backgroundColor(this.statsMonthLevel(day) ?
                      this.statsMonthLevel(day) === 2 ? $r('app.color.v4_on_primary') : $r('app.color.v4_accent') : Color.Transparent)
                  }.width('100%').padding({ top: 7, bottom: 7 })
                }.v4Control().layoutWeight(1).constraintSize({ minWidth: 44, minHeight: this.calendarCellHeight() }).padding(0).borderRadius(7)
                  .backgroundColor(this.statsMonthLevel(day) === 2 ? $r('app.color.v4_check') : this.statsMonthLevel(day) === 1 ? $r('app.color.v4_tint') : $r('app.color.v4_warm'))
                  .border({ width: day === this.today ? 2 : 0, color: $r('app.color.v4_accent') }).enabled(day <= this.today)
                  .accessibilityText(`${day}，${this.statsMetricLabel()} ${this.statsMetricValueText(this.statsForDay(day) ? this.statsMetricValue(this.statsForDay(day)!) : 0)} ${this.statsMetricUnit()}，${day > this.today ? '日期未到' : '查看记录'}`)
                  .onClick((): void => { this.openHistory(day); })
              } else { Column().layoutWeight(1).constraintSize({ minWidth: 44 }).height(this.calendarCellHeight()) }
            }, (day: string, cell: number): string => day || `blank-${index}-${cell}`)
          }.width('100%')
        }, (week: string[], index: number): string => `${this.statsMonthStart()}:${index}`)
      }.width('100%').constraintSize({ minWidth: 326 })
    }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).width('100%').margin({ top: 16, bottom: 12 })
  }
  @Builder
  statsTab() {
    Column({ space: 0 }) {
      Row({ space: 10 }) {
        Text('统计').fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        Row() {
          ForEach(['week', 'month'], (period: string, index: number) => {
            Button(index === 0 ? '周' : '月', { type: ButtonType.Normal }).v4Control().padding({ left: 10, right: 10 })
              .backgroundColor(this.statsPeriod === period ? $r('app.color.v4_bg') : Color.Transparent)
              .fontColor($r('app.color.v4_ink')).fontWeight(this.statsPeriod === period ? FontWeight.Medium : FontWeight.Normal)
              .onClick((): void => { this.statsPeriod = period; this.clampStatsDay(); })
          }, (period: string): string => period)
        }.padding(3).backgroundColor($r('app.color.v4_warm')).borderRadius(10)
      }.width('100%').constraintSize({ minHeight: 56 }).padding({ left: 20, right: 20 })
      Scroll() {
        Column({ space: 0 }) {
          Row({ space: 8 }) {
            Button({ type: ButtonType.Normal }) { this.v4Icon($r('app.media.v4_back')) }.v4Control().width(44).padding(0)
              .enabled(this.canMoveStatsBackward()).accessibilityText('上一期间').onClick((): void => { this.statsShift(-1); })
            Text(this.statsRangeText()).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1).textAlign(TextAlign.Center)
            Button({ type: ButtonType.Normal }) { this.v4Icon($r('app.media.v4_right')) }.v4Control().width(44).padding(0)
              .enabled(this.canMoveStatsForward()).accessibilityText('下一期间').onClick((): void => { this.statsShift(1); })
          }.width('100%').margin({ top: 6, bottom: 8 })
          Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween }) {
            ForEach(['meals', 'water', 'sleep', 'sport'], (metric: string, index: number) => {
              Button(['自炊', '饮水', '睡眠', '运动'][index], { type: ButtonType.Normal }).v4Control().constraintSize({ minHeight: 48 })
                .padding({ left: 2, right: 2 }).borderRadius(0).fontSize(15)
                .fontColor(this.statsMetric === metric ? $r('app.color.v4_accent') : $r('app.color.v4_muted'))
                .border({ width: { bottom: this.statsMetric === metric ? 2 : 0 }, color: $r('app.color.v4_accent') })
                .onClick((): void => { this.statsMetric = metric; })
            }, (metric: string): string => metric)
          }.width('100%').border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
          Column({ space: 8 }) {
            Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
              Text(this.statsOverview().value).fontSize(42).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).margin({ right: 7 })
              Text(this.statsOverview().unit).fontSize(14).fontColor($r('app.color.v4_muted'))
            }.width('100%')
            Text(`${this.statsOverview().detail} · 截至 ${this.statsDailyRows()[0]?.day ?? this.today}`).fontSize(13).fontColor($r('app.color.v4_muted')).width('100%')
          }.width('100%').padding({ top: 22, bottom: 8 }).alignItems(HorizontalAlign.Start)
          if (this.statsPeriod === 'week') { this.statsWeekChart() } else { this.statsMonthChart() }
          Text(this.statsCaption()).fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').padding({ bottom: 18 })
          ForEach(this.periodMetricRows(), (metric: V4PeriodMetricView, index: number) => {
            Button({ type: ButtonType.Normal }) {
              Row({ space: 12 }) {
                Column({ space: 4 }) {
                  Text(metric.label).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
                  Text(metric.detail).fontSize(12).fontColor($r('app.color.v4_muted'))
                }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                Text(`${metric.value} ${metric.unit}`).fontSize(16).fontColor($r('app.color.v4_ink')).constraintSize({ maxWidth: '50%' }).textAlign(TextAlign.End)
                this.v4Icon($r('app.media.v4_right'), 16)
              }.width('100%')
            }.v4Control().width('100%').padding({ top: 15, bottom: 15, left: 0, right: 0 }).constraintSize({ minHeight: 62 }).borderRadius(0)
              .border({ width: { top: 1 }, color: $r('app.color.v4_rule') }).onClick((): void => { this.statsMetric = ['water', 'sleep', 'sport', 'meals'][index]; })
          }, (metric: V4PeriodMetricView): string => metric.label)
          Row() {
            Text('逐日记录').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
            Text(this.statsPeriod === 'month' ? '本月最近 7 天' : '本周').fontSize(13).fontColor($r('app.color.v4_muted'))
          }.width('100%').constraintSize({ minHeight: 44 }).margin({ top: 22, bottom: 4 })
          ForEach(this.statsDailyRows(), (row: TrendDay) => {
            Button({ type: ButtonType.Normal }) {
              Row({ space: 12 }) {
                Text(row.day.slice(5).replace('-', '.')).fontSize(15).fontColor($r('app.color.v4_ink')).layoutWeight(1)
                Text(this.statsRecordsCount(row.day) || row.mealsCooked ? `${this.statsRecordsCount(row.day)} 条 · 自炊 ${row.mealsCooked} 餐` : '未记录')
                  .fontSize(14).fontColor($r('app.color.v4_muted')).flexShrink(1)
                this.v4Icon($r('app.media.v4_right'), 16)
              }.width('100%')
            }.v4Control().width('100%').padding({ top: 10, bottom: 10, left: 0, right: 0 }).constraintSize({ minHeight: 56 }).borderRadius(0)
              .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') }).onClick((): void => { this.openHistory(row.day); })
          }, (row: TrendDay): string => row.day)
          if (this.message) { Text(this.message).fontSize(13).fontColor($r('app.color.v4_warning')).width('100%') }
        }.width('100%').padding({ left: 20, right: 20, bottom: 20 })
      }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
      Column() { HealthUndoBar({ folder: this.folder, onChanged: (): void => { this.refreshHealthRecords(); } }) }.width('100%').padding({ left: 20, right: 20 })
    }.width('100%').height('100%').backgroundColor($r('app.color.v4_bg'))
  }

  @Builder
  welcomeScreen() {
    Scroll() {
      Column({ space: 0 }) {
        Row({ space: 10 }) {
          Image($r('app.media.startIcon'))
            .width(44).height(44).borderRadius(10).objectFit(ImageFit.Contain)
            .border({ width: 1, color: $r('app.color.v4_rule') }).accessibilityLevel('no')
          Text('贪狼化忌').fontSize(16).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink'))
        }.width('100%').alignItems(VerticalAlign.Center)
        Text('一个人，也要\n好好吃饭。')
          .fontSize(32).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink'))
          .width('100%').margin({ top: 18 })
        Text('每天吃了什么、睡了多久，\n买菜要带什么，都替你记着。')
          .fontSize(15).lineHeight('26fp').fontColor($r('app.color.v4_muted'))
          .width('100%').margin({ top: 8 })
        if (!this.welcomePhotoFailed) {
          Image($r('app.media.dish_tomato')).accessibilityText('一盘番茄炒蛋')
            .width('100%').aspectRatio(1.08).borderRadius(16).objectFit(ImageFit.Cover).margin({ top: 18, bottom: 16 })
            .onError((): void => { this.welcomePhotoFailed = true; })
        } else {
          Column() { Text('没有菜谱封面时，仍可直接开始记录。').fontSize(14).fontColor($r('app.color.v4_muted')) }
            .width('100%').constraintSize({ minHeight: 170 }).padding(20).justifyContent(FlexAlign.Center).borderRadius(16)
            .border({ width: 1, color: $r('app.color.v4_rule') }).margin({ top: 18, bottom: 16 })
        }
        Button('开始使用', { type: ButtonType.Normal }).v4Control()
          .width('100%').constraintSize({ minHeight: 50 }).borderRadius(12).fontSize(17).fontWeight(FontWeight.Medium)
          .backgroundColor($r('app.color.v4_primary')).fontColor($r('app.color.v4_on_primary'))
          .onClick((): void => { this.completeWelcome(); })
        Button('已有账号，登录', { type: ButtonType.Normal }).v4Control()
          .width('100%').constraintSize({ minHeight: 48 }).borderRadius(12).fontSize(15)
          .border({ width: 1, color: $r('app.color.v4_outline') })
          .fontColor($r('app.color.v4_ink')).margin({ top: 8 })
          .onClick((): void => { this.openWelcomeAccount(); })
        Text('记录保存在本机，账号只用于个人菜谱与照片。').fontSize(14).lineHeight('23fp')
          .fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 10 })
      }.width('100%').constraintSize({ maxWidth: 480 }).padding({ left: 20, right: 20, top: 8, bottom: 20 })
    }.width('100%').height('100%').align(Alignment.Top).scrollBar(BarState.Off).backgroundColor($r('app.color.v4_bg'))
  }

  build() {
    Column() {
      if (this.showWelcome) {
        this.welcomeScreen()
      } else {
        Tabs({ barPosition: BarPosition.End, index: this.currentTab, controller: this.tabsController }) {
        TabContent() { this.todayTab() }
          .tabBar(this.tabBar({ index: 0, label: '今日', icon: $r('app.media.v4_tab_today'), selectedIcon: $r('app.media.v4_tab_today_selected') }))
        TabContent() { this.recipesTab() }
          .tabBar(this.tabBar({ index: 1, label: '食谱', icon: $r('app.media.v4_tab_recipes'), selectedIcon: $r('app.media.v4_tab_recipes_selected') }))
        TabContent() { this.shoppingTab() }
          .tabBar(this.tabBar({ index: 2, label: '采购', icon: $r('app.media.v4_tab_shopping'), selectedIcon: $r('app.media.v4_tab_shopping_selected') }))
        TabContent() { this.statsTab() }
          .tabBar(this.tabBar({ index: 3, label: '统计', icon: $r('app.media.v4_tab_stats'), selectedIcon: $r('app.media.v4_tab_stats_selected') }))
      }
        .barHeight(this.v4BarHeight())
        .barMode(BarMode.Fixed)
        .scrollable(false)
        .animationDuration(200)
        .onChange((index: number): void => { this.currentTab = index; this.checkFeedback(); })
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.v4_bg'))
  }
}
