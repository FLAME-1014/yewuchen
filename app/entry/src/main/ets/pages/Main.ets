import { common } from '@kit.AbilityKit';
import { bundledRecipes } from '../data/Catalog';
import { CatalogRecipe, RecipeIngredient } from '../data/Recipes';
import { loadJournal, saveJournal, updateJournal } from '../data/JournalFile';
import { dueInPage, reconcileReminders } from '../data/LifeReminderService';
import { LifeReminder } from '../model/Journal';
import { accountRepository } from '../data/AccountService';
import { AccountSessionState } from '../model/AccountSession';
import { CookingLog, HabitEntry, HabitOccurrence, WeekPlan, Journal, LocalJournalData, MealPlan, dayKey, newJournal, shiftDay, uniqueId } from '../model/Journal';
import { GroceryItem } from '../model/ShoppingList';
import { PeriodTrend, TrendDay, periodTrend, weekDates } from '../model/WeekReview';
import { readAppPreferences, writeAppPreferences, AppPreferenceValues } from '../data/AppPreferences';

interface V3TabItem {
  index: number;
  label: string;
  icon: Resource;
}

interface V3MealView {
  slot: string;
  label: string;
  done: boolean;
}

interface V3DayBar {
  day: string;
  label: string;
  count: number;
  height: number;
}

interface V3StatData {
  label: string;
  value: string;
  unit: string;
  color: Resource;
}

interface V3FilterChip {
  label: string;
  key: string;
}

interface V3RecipeMenuRow {
  item: CatalogRecipe;
}

interface V3ShoppingRowView {
  item: GroceryItem;
  bought: boolean;
}

interface V3MetricView {
  label: string;
  value: string;
  unit: string;
  divider: boolean;
}

@Entry
@Component
struct Main {
  @State journal: Journal = newJournal();
  @State catalog: CatalogRecipe[] = [];
  @State today: string = dayKey(new Date());
  @State currentTab: number = 0;
  @State message: string = '';
  @State accountActive: boolean = false;
  @State showWelcome: boolean = false;
  @State activeShoppingMealId: string = '';
  @State statsDay: string = dayKey(new Date());
  @State recipeQuery: string = '';
  @State recipeFilter: string = 'all';
  @State shoppingBoughtOpen: boolean = false;
  @State shoppingUndoVisible: boolean = false;
  @State shoppingUndoText: string = '';
  @State reminderClock: number = Date.now();
  private reminderTimer: number = -1;
  private reminderOffset: number = new Date().getTimezoneOffset();
  private shoppingUndoMealId: string = '';
  private shoppingUndoBought: string[] = [];
  private shoppingUndoTimer: number = -1;
  private folder: string = '';
  private tabsController: TabsController = new TabsController();

  aboutToAppear(): void {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.folder = context.filesDir;
    try {
      this.catalog = bundledRecipes(context.resourceManager);
      this.journal = loadJournal(this.folder);
      const preferences: AppPreferenceValues = readAppPreferences(this.folder);
      accountRepository.configureServiceAddress(preferences.serviceUrl);
      this.showWelcome = !preferences.onboardingComplete && accountRepository.sessionState().phase !== 'signed-in';
    } catch {
      this.message = '本机资料读取失败';
    }
  }

  onPageShow(): void {
    this.today = dayKey(new Date());
    this.reminderClock = Date.now();
    if (this.reminderTimer >= 0) { clearInterval(this.reminderTimer); }
    this.reminderTimer = setInterval((): void => {
      const now = new Date(); this.reminderClock = now.getTime(); this.today = dayKey(now);
      if (this.reminderOffset !== now.getTimezoneOffset()) { this.refreshReminders(); }
    }, 15000);
    this.refreshReminders();
    if (AppStorage.get<boolean>('v3OpenShopping') === true) {
      AppStorage.setOrCreate<boolean>('v3OpenShopping', false);
      this.activeShoppingMealId = AppStorage.get<string>('v3CurrentShoppingMealId') ?? '';
      this.goTab(2);
    }
    try {
      this.journal = loadJournal(this.folder);
      if (!this.catalog.length) {
        const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
        this.catalog = bundledRecipes(context.resourceManager);
      }
      const preferences: AppPreferenceValues = readAppPreferences(this.folder);
      accountRepository.configureServiceAddress(preferences.serviceUrl);
      const currentSession: AccountSessionState = accountRepository.sessionState();
      this.accountActive = currentSession.phase === 'signed-in' && !!currentSession.expiresAt &&
        Date.parse(currentSession.expiresAt) > Date.now();
      if (this.accountActive) { this.showWelcome = false; }
    } catch {
      this.message = '本机资料读取失败';
    }
  }

  private refreshReminders(): void {
    this.reminderOffset = new Date().getTimezoneOffset();
    reconcileReminders(this.getUIContext().getHostContext() as common.UIAbilityContext).then((): void => {
      this.journal = loadJournal(this.folder);
    }).catch((): void => { this.message = '请在设置中核对系统提醒权限'; });
  }

  onPageHide(): void {
    if (this.reminderTimer >= 0) { clearInterval(this.reminderTimer); this.reminderTimer = -1; }
  }

  private pageReminders(): LifeReminder[] {
    return (this.journal.life?.reminders ?? []).filter((row: LifeReminder): boolean => dueInPage(row, new Date(this.reminderClock)));
  }

  private respondToReminder(rule: LifeReminder, action: string): void {
    try {
      this.journal = updateJournal(this.folder, (journal: Journal): void => {
        const row = journal.life?.reminders.find((r: LifeReminder): boolean => r.id === rule.id);
        if (!row) { return; }
        if (action === 'later') { row.snoozeUntil = Date.now() + 600000; }
        else { row.handledDay = dayKey(new Date()); row.snoozeUntil = undefined; }
      });
      if (action === 'record') { this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { reminderKind: rule.kind } }); }
    } catch { this.message = '提醒处理失败，请重试'; }
  }

  aboutToDisappear(): void {
    if (this.shoppingUndoTimer >= 0) {
      clearTimeout(this.shoppingUndoTimer);
      this.shoppingUndoTimer = -1;
    }
    this.shoppingUndoVisible = false;
    this.shoppingUndoMealId = '';
    this.shoppingUndoBought = [];
  }

  private save(next: Journal): void {
    try {
      saveJournal(this.folder, next);
      this.journal = next;
      this.message = '';
    } catch {
      this.message = '未能保存更改';
    }
  }

  private copyJournal(entries: HabitEntry[], meals: MealPlan[], local: LocalJournalData | undefined): Journal {
    return {
      version: this.journal.version,
      entries: entries,
      meals: meals,
      favorites: this.journal.favorites,
      plans: this.journal.plans,
      local: local
    };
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
      { slot: 'breakfast', label: '早饭', done: done.includes('breakfast') },
      { slot: 'lunch', label: '午饭', done: done.includes('lunch') },
      { slot: 'dinner', label: '晚饭', done: done.includes('dinner') }
    ];
  }

  private mealCount(): number {
    return this.todayCooking().length;
  }

  private streak(): number {
    const days: Set<string> = new Set<string>();
    (this.journal.local?.cooking ?? []).forEach((log: CookingLog): void => { days.add(log.day); });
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
    const meals: MealPlan[] = this.journal.meals;
    if (!meals.length) { return undefined; }
    const open: MealPlan | undefined = meals.find((m: MealPlan): boolean => m.phase !== 'done');
    return open ?? meals[meals.length - 1];
  }

  private activeShoppingMeal(): MealPlan | undefined {
    const requested = this.activeShoppingMealId;
    if (requested) {
      const match = this.journal.meals.find((meal: MealPlan): boolean => meal.id === requested);
      if (match) { return match; }
    }
    const shoppingMeals = this.journal.meals.filter((meal: MealPlan): boolean => meal.phase === 'list');
    return shoppingMeals[shoppingMeals.length - 1] ?? this.currentMeal();
  }

  private currentShoppingItems(): GroceryItem[] { return this.activeShoppingMeal()?.items ?? []; }

  private currentShoppingBought(): string[] { return this.activeShoppingMeal()?.bought ?? []; }

  private heroRecipe(): CatalogRecipe | undefined {
    const meal: MealPlan | undefined = this.currentMeal();
    const id: string | undefined = meal?.selected[0];
    const found: CatalogRecipe | undefined = this.catalog.find((r: CatalogRecipe): boolean => r.id === id);
    return found ?? this.catalog[0];
  }

  private heroName(): string {
    const recipe: CatalogRecipe | undefined = this.heroRecipe();
    return recipe?.name ?? '今晚吃什么';
  }

  private heroMeta(): string {
    const recipe: CatalogRecipe | undefined = this.heroRecipe();
    if (!recipe) { return '还没有选菜'; }
    const difficulty: string = recipe.difficulty === 'easy' ? '新手' : recipe.difficulty === 'medium' ? '进阶' : '挑战';
    return `${recipe.timeMinutes} 分钟 · ${recipe.servings} 人份 · ${difficulty} · ${recipe.steps.length} 步`;
  }

  private pendingItems(): GroceryItem[] {
    const meal: MealPlan | undefined = this.activeShoppingMeal();
    if (!meal) { return []; }
    return meal.items.filter((item: GroceryItem): boolean => !meal.bought.includes(item.key));
  }

  private itemCount(): number {
    return this.activeShoppingMeal()?.items.length ?? 0;
  }

  private boughtCount(): number {
    return this.activeShoppingMeal()?.bought.length ?? 0;
  }

  private waterGoal(): number {
    return this.journal.local?.waterGoalMl ? this.journal.local.waterGoalMl : 2000;
  }

  private addWater(amount: number): void {
    const entry: HabitEntry = {
      id: uniqueId(), kind: 'water', day: this.today, amount: amount, label: '', start: '', end: ''
    };
    this.save(this.copyJournal(this.journal.entries.concat(entry), this.journal.meals, this.journal.local));
    this.message = `已记 ${amount} mL`;
  }

  private markMeal(slot: string): void {
    const exists: boolean = this.todayCooking().some((log: CookingLog): boolean => log.slot === slot);
    if (exists) {
      this.message = '这一餐已经记过了';
      return;
    }
    const meal: MealPlan | undefined = this.currentMeal();
    const recipeId: string | undefined = meal?.selected[0] ?? this.catalog[0]?.id;
    if (!recipeId) {
      this.message = '先选一道菜再记餐';
      return;
    }
    const base = this.journal.local ?? { recipes: [], cooking: [], waterGoalMl: 0 };
    const log: CookingLog = {
      id: uniqueId(), day: this.today, slot: slot, recipeIds: [recipeId]
    };
    const nextLocal: LocalJournalData = {
      recipes: base.recipes,
      cooking: base.cooking.concat(log),
      waterGoalMl: base.waterGoalMl,
      sleepGoalMinutes: base.sleepGoalMinutes,
      workoutGoalMinutes: base.workoutGoalMinutes
    };
    this.save(this.copyJournal(this.journal.entries, this.journal.meals, nextLocal));
    this.message = '已记一餐';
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

  private mealsWithBought(mealId: string, bought: string[]): MealPlan[] {
    return this.journal.meals.map((m: MealPlan): MealPlan => {
      if (m.id !== mealId) { return m; }
      return {
        id: m.id, day: m.day, selected: m.selected, selections: m.selections, items: m.items,
        bought: bought, cards: m.cards, step: m.step, phase: m.phase
      };
    });
  }

  private armShoppingUndo(text: string, mealId: string, previous: string[]): void {
    if (this.shoppingUndoTimer >= 0) { clearTimeout(this.shoppingUndoTimer); }
    this.shoppingUndoMealId = mealId;
    this.shoppingUndoBought = previous.slice();
    this.shoppingUndoText = text;
    this.shoppingUndoVisible = true;
    this.shoppingUndoTimer = setTimeout((): void => {
      this.shoppingUndoVisible = false;
      this.shoppingUndoTimer = -1;
    }, 8000);
  }

  private undoShopping(): void {
    const mealId: string = this.shoppingUndoMealId;
    if (!mealId || !this.journal.meals.some((m: MealPlan): boolean => m.id === mealId)) { return; }
    this.save(this.copyJournal(this.journal.entries, this.mealsWithBought(mealId, this.shoppingUndoBought.slice()),
      this.journal.local));
    if (this.shoppingUndoTimer >= 0) { clearTimeout(this.shoppingUndoTimer); this.shoppingUndoTimer = -1; }
    this.shoppingUndoVisible = false;
    this.shoppingUndoMealId = '';
    this.shoppingUndoBought = [];
  }

  private buyAll(): void {
    const meal: MealPlan | undefined = this.activeShoppingMeal();
    if (!meal || !meal.items.length) { return; }
    const previous: string[] = meal.bought.slice();
    const all: string[] = meal.items.map((item: GroceryItem): string => item.key);
    if (all.every((key: string): boolean => previous.includes(key))) { return; }
    this.save(this.copyJournal(this.journal.entries, this.mealsWithBought(meal.id, all), this.journal.local));
    this.armShoppingUndo('已全部买齐', meal.id, previous);
  }

  private toggleBought(item: GroceryItem): void {
    const meal: MealPlan | undefined = this.activeShoppingMeal();
    if (!meal) { return; }
    const previous: string[] = meal.bought.slice();
    const has: boolean = meal.bought.includes(item.key);
    const bought: string[] = has ? meal.bought.filter((key: string): boolean => key !== item.key) : meal.bought.concat(item.key);
    this.save(this.copyJournal(this.journal.entries, this.mealsWithBought(meal.id, bought), this.journal.local));
    this.armShoppingUndo(has ? `已取消 ${item.name}` : `已买 ${item.name}`, meal.id, previous);
  }

  private openMeal(intent: string): void {
    const meal: MealPlan | undefined = this.currentMeal();
    this.getUIContext().getRouter().pushUrl({
      url: 'pages/Index',
      params: { mealId: meal?.id ?? '', intent: intent }
    });
  }

  private openRecords(): void {
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Today' });
  }

  private openAccount(): void {
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Account' });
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
    this.completeWelcome();
    this.openAccount();
  }

  private openRecipe(recipe: CatalogRecipe): void {
    this.getUIContext().getRouter().pushUrl({
      url: 'pages/Index',
      params: { mealId: this.currentMeal()?.id ?? '', intent: 'recipe', recipeId: recipe.id }
    });
  }

  private recipeImage(name: string): Resource {
    if (name.indexOf('土豆') >= 0) { return $r('app.media.dish_potato'); }
    if (name.indexOf('西兰花') >= 0) { return $r('app.media.dish_broccoli'); }
    return $r('app.media.dish_tomato');
  }

  private difficultyText(level: string): string {
    if (level === 'easy') { return '新手'; }
    if (level === 'medium') { return '进阶'; }
    return '挑战';
  }

  private visibleRecipes(): CatalogRecipe[] {
    const query: string = this.recipeQuery.trim().toLowerCase();
    return this.catalog.filter((item: CatalogRecipe): boolean => {
      if (query.length > 0 && item.name.toLowerCase().indexOf(query) < 0 &&
        !item.ingredients.some((part: RecipeIngredient): boolean =>
          part.name.toLowerCase().indexOf(query) >= 0)) {
        return false;
      }
      if (this.recipeFilter === 'quick') { return item.timeMinutes <= 12; }
      if (this.recipeFilter === 'beginner') { return item.difficulty === 'easy'; }
      if (this.recipeFilter === 'breakfast') { return item.mealSlots.indexOf('breakfast') >= 0; }
      return true;
    }).sort((a: CatalogRecipe, b: CatalogRecipe): number => {
      if (a.timeMinutes !== b.timeMinutes) { return a.timeMinutes - b.timeMinutes; }
      if (a.name < b.name) { return -1; }
      if (a.name > b.name) { return 1; }
      return 0;
    });
  }

  private filterChipList(): V3FilterChip[] {
    return [
      { label: '全部', key: 'all' },
      { label: '快手', key: 'quick' },
      { label: '新手', key: 'beginner' },
      { label: '早餐', key: 'breakfast' }
    ];
  }

  private featuredRecipes(): CatalogRecipe[] {
    if (this.recipeQuery.trim().length > 0 || this.recipeFilter !== 'all') { return []; }
    return this.visibleRecipes().filter((item: CatalogRecipe): boolean =>
      item.name === '番茄炒蛋' || item.name === '清炒土豆丝');
  }

  private menuRecipes(): CatalogRecipe[] {
    const featured: CatalogRecipe[] = this.featuredRecipes();
    return this.visibleRecipes().filter((item: CatalogRecipe): boolean =>
      !featured.some((picked: CatalogRecipe): boolean => picked.id === item.id));
  }

  private clearRecipeFilters(): void {
    this.recipeQuery = '';
    this.recipeFilter = 'all';
  }

  private weekBars(): V3DayBar[] {
    const labels: string[] = ['一', '二', '三', '四', '五', '六', '日'];
    const days = this.statsTrend().days;
    const maximum = days.reduce((n: number, row: TrendDay): number => Math.max(n, row.mealsCooked), 1);
    return days.map((row: TrendDay, index: number): V3DayBar => {
      const count: number = row.mealsCooked;
      const height: number = count <= 0 ? 2 : Math.max(3, Math.round(count / maximum * 68));
      return { day: row.day, label: labels[index], count: count, height: height };
    });
  }

  private statsTrend(): PeriodTrend { return periodTrend(this.journal, this.statsDay, 'week'); }

  private weekRangeText(): string {
    const days: string[] = weekDates(this.statsDay);
    const start: string = days[0];
    const end: string = days[6];
    return `${start} 至 ${end}`;
  }

  private statsWeekLabel(): string {
    const days: string[] = weekDates(this.today);
    return this.statsDay >= days[0] && this.statsDay <= days[6] ? '本周自炊' : '该周自炊';
  }

  private waterDailyValue(): string {
    const totals = this.statsTrend().totals;
    if (!totals.waterDays) { return '—'; }
    return (totals.water / 7 / 1000).toFixed(1);
  }

  private sleepDailyValue(): string {
    const totals = this.statsTrend().totals;
    if (!totals.sleepDays) { return '—'; }
    const hours: number = Math.floor(totals.averageSleep / 60);
    const minutes: number = totals.averageSleep % 60;
    return minutes > 0 ? `${hours}h${minutes}m` : `${hours}h`;
  }

  private exerciseValue(): string {
    const totals = this.statsTrend().totals;
    return totals.exerciseRecorded ? `${totals.exercise}` : '—';
  }

  private statsMetrics(): V3MetricView[] {
    const totals = this.statsTrend().totals;
    return [
      { label: '饮水日均', value: this.waterDailyValue(), unit: totals.waterDays ? 'L' : '', divider: true },
      { label: '睡眠日均', value: this.sleepDailyValue(), unit: '', divider: true },
      { label: '运动', value: this.exerciseValue(), unit: totals.exerciseRecorded ? 'min' : '', divider: true },
      { label: '自炊天数', value: `${this.statsTrend().cookingDays}`, unit: '天', divider: false }
    ];
  }

  private statsInsight(): string {
    const trend: PeriodTrend = this.statsTrend();
    let sleepDays: number = 0;
    let goodSleepDays: number = 0;
    let exerciseOnGoodDays: number = 0;
    trend.days.forEach((row: TrendDay): void => {
      if (row.sleep > 0) { sleepDays += 1; }
      if (row.sleep >= 420) {
        goodSleepDays += 1;
        if (row.exercise > 0) { exerciseOnGoodDays += 1; }
      }
    });
    if (!sleepDays) { return '还没有睡眠记录。'; }
    if (!goodSleepDays) { return '还没有 ≥7h 的睡眠记录。'; }
    if (!exerciseOnGoodDays) { return `睡眠 ≥7h 的 ${goodSleepDays} 天里，还没有运动记录。`; }
    return `睡眠 ≥7h 的 ${goodSleepDays} 天里，有 ${exerciseOnGoodDays} 天也记录了运动。`;
  }

  private openHistory(day: string): void {
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { historyDay: day } });
  }

  private todayTasks(): string[] {
    const day = this.today;
    const weekday = (new Date(day + 'T12:00:00').getDay() + 6) % 7 + 1;
    const tasks = this.journal.plans.filter((plan: WeekPlan): boolean => plan.day === day && !plan.done)
      .map((plan: WeekPlan): string => plan.title);
    for (const series of this.journal.life?.series ?? []) {
      if (series.startDay <= day && (!series.endDay || series.endDay >= day) && series.weekdays.includes(weekday) &&
        !this.journal.life?.occurrences.some((row: HabitOccurrence): boolean => row.day === day && row.seriesId === series.id)) {
        tasks.push(series.title);
      }
    }
    return tasks;
  }

  private goTab(index: number): void {
    this.currentTab = index;
    this.tabsController.changeIndex(index);
  }

  @Builder
  tabBar(item: V3TabItem) {
    Column({ space: 2 }) {
      Image(item.icon)
        .width(24)
        .height(24)
        .fillColor(this.currentTab === item.index ? $r('app.color.v3_brand') : $r('app.color.v3_muted'))
      Text(item.label)
        .fontSize(11)
        .fontColor(this.currentTab === item.index ? $r('app.color.v3_brand') : $r('app.color.v3_muted'))
    }
    .justifyContent(FlexAlign.Center)
    .height(58)
    .width('100%')
    .backgroundColor($r('app.color.v3_surface'))
    .onClick((): void => { this.goTab(item.index); })
  }

  @Builder
  mealPill(item: V3MealView) {
    Button(item.done ? `${item.label} ✓` : item.label, { type: ButtonType.Normal })
      .height(44)
      .padding({ left: 10, right: 10 })
      .fontSize(12)
      .borderRadius(22)
      .backgroundColor(item.done ? $r('app.color.v3_success') : $r('app.color.v3_surface'))
      .fontColor(item.done ? Color.White : $r('app.color.v3_muted'))
      .border({ width: item.done ? 0 : 1, color: item.done ? Color.Transparent : $r('app.color.v3_divider') })
      .onClick((): void => { this.markMeal(item.slot); })
  }

  @Builder
  statCell(item: V3StatData) {
    Column({ space: 4 }) {
      Row({ space: 6 }) {
        Column().width(6).height(6).borderRadius(3).backgroundColor(item.color)
        Text(item.label).fontSize(12).fontColor($r('app.color.v3_muted'))
      }
      Row({ space: 2 }) {
        Text(item.value).fontSize(26).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.v3_ink'))
        Text(item.unit).fontSize(12).fontColor($r('app.color.v3_muted'))
      }
    }
    .alignItems(HorizontalAlign.Start)
    .layoutWeight(1)
    .padding(12)
  }

  @Builder
  filterChip(item: V3FilterChip) {
    Button(item.label, { type: ButtonType.Normal })
      .height(44)
      .padding({ left: 13, right: 13 })
      .borderRadius(22)
      .backgroundColor(this.recipeFilter === item.key ? $r('app.color.v3_brand') : Color.Transparent)
      .fontColor(this.recipeFilter === item.key ? $r('app.color.v3_on_brand') : $r('app.color.v3_muted'))
      .fontSize(12)
      .onClick((): void => { this.recipeFilter = item.key; })
  }

  @Builder
  featuredRecipe(item: CatalogRecipe) {
    Button({ type: ButtonType.Normal }) {
      Column() {
        Image(this.recipeImage(item.name))
          .width('100%')
          .height(94)
          .objectFit(ImageFit.Cover)
          .borderRadius({ topLeft: 14, topRight: 14, bottomLeft: 0, bottomRight: 0 })
        Column({ space: 2 }) {
          Text(item.name).fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(`${item.timeMinutes} 分钟 · ${this.difficultyText(item.difficulty)}`)
            .fontSize(11).fontColor($r('app.color.v3_muted'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding({ left: 10, right: 10, top: 9, bottom: 11 })
      }
      .width('100%')
    }
    .layoutWeight(1)
    .height('auto')
    .borderRadius(14)
    .backgroundColor($r('app.color.v3_surface'))
    .onClick((): void => { this.openRecipe(item); })
  }

  @Builder
  recipeMenuRow(row: V3RecipeMenuRow) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 10 }) {
        Column({ space: 2 }) {
          Text(row.item.name).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
          Text(`${row.item.timeMinutes} 分钟 · ${this.difficultyText(row.item.difficulty)}`)
            .fontSize(11).fontColor($r('app.color.v3_muted'))
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
        Image($r('app.media.chevron_right'))
          .width(16)
          .height(16)
          .fillColor($r('app.color.v3_muted'))
      }
      .width('100%')
      .padding({ left: 13, right: 13 })
    }
    .width('100%')
    .height(54)
    .backgroundColor(Color.Transparent)
    .onClick((): void => { this.openRecipe(row.item); })
  }

  @Builder
  shoppingRow(row: V3ShoppingRowView) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 10 }) {
        Row() {
          if (row.bought) {
            Image($r('app.media.check'))
              .width(12)
              .height(12)
              .fillColor($r('app.color.v3_on_brand'))
          }
        }
        .width(22)
        .height(22)
        .borderRadius(11)
        .justifyContent(FlexAlign.Center)
        .backgroundColor(row.bought ? $r('app.color.v3_brand') : Color.Transparent)
        .border({ width: row.bought ? 0 : 1.5, color: $r('app.color.v3_outline') })
        Text(row.item.name)
          .fontSize(15)
          .fontColor(row.bought ? $r('app.color.v3_muted') : $r('app.color.v3_ink'))
          .layoutWeight(1)
        Text(`${row.item.quantity} ${row.item.unit}`)
          .fontSize(12)
          .fontColor($r('app.color.v3_muted'))
      }
      .width('100%')
      .height('100%')
      .padding({ left: 13, right: 13 })
    }
    .width('100%')
    .height(52)
    .backgroundColor(Color.Transparent)
    .accessibilityText(`${row.item.name}，${row.bought ? '已买' : '待买'}，${row.item.quantity} ${row.item.unit}`)
    .onClick((): void => { this.toggleBought(row.item); })
  }

  @Builder
  metricCell(item: V3MetricView) {
    Column({ space: 4 }) {
      Text(item.label)
        .fontSize(10)
        .lineHeight(14)
        .fontColor($r('app.color.v3_muted'))
        .maxLines(1)
      Row({ space: 2 }) {
        Text(item.value).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
          .maxLines(1)
        if (item.unit.length > 0) {
          Text(item.unit).fontSize(10).fontColor($r('app.color.v3_muted'))
            .margin({ top: 4 })
        }
      }
      .alignItems(VerticalAlign.Bottom)
    }
    .layoutWeight(1)
    .alignItems(HorizontalAlign.Start)
    .padding({ left: 10, right: 10 })
  }

  @Builder
  settingsShortcut() {
    Button('设置', { type: ButtonType.Normal })
      .height(40).padding({ left: 14, right: 14 }).borderRadius(20)
      .fontSize(13).backgroundColor($r('app.color.v3_surface')).fontColor($r('app.color.v3_ink'))
      .onClick((): void => { this.openSettings(); })
    if (this.accountActive) {
      Button('我的菜谱', { type: ButtonType.Normal })
        .height(40).padding({ left: 14, right: 14 }).borderRadius(20)
        .fontSize(13).backgroundColor($r('app.color.v3_surface')).fontColor($r('app.color.v3_ink'))
        .onClick((): void => { AppStorage.setOrCreate<boolean>('v3OpenPrivateRecipes', true); this.openSettings(); })
    }
  }

  @Builder
  todayTab() {
    Scroll() {
      Column({ space: 12 }) {
        Row() {
          Text('今日').fontSize(30).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
          Blank()
          Row({ space: 8 }) {
            Button({ type: ButtonType.Normal }) {
              Image($r('app.media.account'))
                .width(22)
                .height(22)
                .fillColor(this.accountActive ? $r('app.color.v3_brand') : $r('app.color.v3_ink'))
            }
            .width(44)
            .height(44)
            .borderRadius(22)
            .padding(0)
            .backgroundColor($r('app.color.v3_surface'))
            .border({ width: 1, color: $r('app.color.v3_divider') })
            .accessibilityText(this.accountActive ? '账号，已登录' : '账号与登录')
            .onClick((): void => { this.openAccount(); })
            this.settingsShortcut()
            Button('+ 250ml', { type: ButtonType.Normal })
              .height(44)
              .borderRadius(22)
              .fontSize(14)
              .backgroundColor($r('app.color.v3_brand'))
              .fontColor($r('app.color.v3_on_brand'))
              .onClick((): void => { this.addWater(250); })
          }
        }
        .width('100%')

        Column({ space: 8 }) {
          Text(`连续自炊 ${this.streak()} 天`).fontSize(18).fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.v3_ink'))
          Row({ space: 6 }) {
            Text(`今天 ${this.mealCount()} 餐`).fontSize(12).fontColor($r('app.color.v3_muted')).layoutWeight(1)
            ForEach(this.mealViews(), (item: V3MealView) => {
              this.mealPill(item)
            }, (item: V3MealView): string => item.slot)
          }
          .width('100%')
          Row({ space: 8 }) {
            Button(this.accountActive ? '账号' : '登录', { type: ButtonType.Normal })
              .height(40).padding({ left: 16, right: 16 }).borderRadius(20)
              .backgroundColor($r('app.color.v3_surface')).fontColor($r('app.color.v3_ink'))
              .onClick((): void => { this.openAccount(); })
            this.settingsShortcut()
          }
          .width('100%')
        }
        .alignItems(HorizontalAlign.Start)
        .padding(12)
        .width('100%')
        .borderRadius(16)
        .backgroundColor($r('app.color.v3_surface'))

        Stack({ alignContent: Alignment.BottomStart }) {
          Image($r('app.media.dish_tomato'))
            .width('100%')
            .height(180)
            .objectFit(ImageFit.Cover)
            .borderRadius(20)
          Column({ space: 6 }) {
            Text('今晚做这道').fontSize(11).fontColor('#1A1A1A')
              .backgroundColor('#E6FFFFFF')
              .borderRadius(12)
              .padding({ left: 8, right: 8, top: 2, bottom: 2 })
            Text(this.heroName()).fontSize(24).fontWeight(FontWeight.Bold).fontColor(Color.White)
            Text(this.heroMeta()).fontSize(12).fontColor('#CCFFFFFF')
            Button(this.pendingItems().length ? '去采购' : '开始做', { type: ButtonType.Normal })
              .height(44)
              .borderRadius(22)
              .fontSize(14)
              .backgroundColor($r('app.color.v3_brand'))
              .fontColor($r('app.color.v3_on_brand'))
              .margin({ top: 4 })
              .onClick((): void => { this.openMeal(this.pendingItems().length ? 'shopping' : 'recipe'); })
          }
          .alignItems(HorizontalAlign.Start)
          .width('100%')
          .padding(14)
          .backgroundColor('#66000000')
          .borderRadius(20)
        }
        .width('100%')

        Column({ space: 6 }) {
          Row() {
            Text('采购').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
            Text(`还差 ${this.pendingItems().length} 样`).fontSize(13).fontColor($r('app.color.v3_muted')).margin({ left: 8 })
            Blank()
            Text(`已买 ${this.boughtCount()}/${this.itemCount()}`).fontSize(13).fontColor($r('app.color.v3_muted'))
          }
          .width('100%')
          ForEach(this.pendingItems().slice(0, 2), (item: GroceryItem) => {
            Row({ space: 8 }) {
              Text(item.name).fontSize(14).fontColor($r('app.color.v3_ink')).layoutWeight(1)
              Text(`${item.quantity} ${item.unit}`).fontSize(12).fontColor($r('app.color.v3_muted'))
            }
            .width('100%')
            .height(36)
          }, (item: GroceryItem): string => item.key)
          if (!this.itemCount()) {
            Text('还没有采购清单').fontSize(13).fontColor($r('app.color.v3_muted'))
          }
        }
        .alignItems(HorizontalAlign.Start)
        .padding(12)
        .width('100%')
        .borderRadius(16)
        .backgroundColor($r('app.color.v3_surface'))
        .onClick((): void => { this.openMeal('shopping'); })

        Button(`今日待办 ${this.todayTasks().length} 项 · 记录状态 →`).width('100%')
          .backgroundColor($r('app.color.v3_tint')).fontColor($r('app.color.v3_brand'))
          .onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Life', params: { day: this.today } }); })
        if (this.todayTasks().length) { Text(this.todayTasks().join('、')).fontColor($r('app.color.v3_ink')).width('100%') }
        ForEach(this.pageReminders(), (rule: LifeReminder) => {
          Text(rule.title).fontColor($r('app.color.v3_ink'))
          Row() {
            Button('去记录').onClick((): void => { this.respondToReminder(rule, 'record'); })
            Button('稍后 10 分钟').onClick((): void => { this.respondToReminder(rule, 'later'); })
            Button('忽略本次').onClick((): void => { this.respondToReminder(rule, 'ignore'); })
          }
        }, (rule: LifeReminder): string => rule.id)
        Row() {
          Text('身体').fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
          Blank()
          Button(`记录 ${this.todayEntries().length} 条 →`, { type: ButtonType.Normal })
            .height(44)
            .backgroundColor(Color.Transparent)
            .fontSize(13)
            .fontColor($r('app.color.v3_muted'))
            .onClick((): void => { this.openRecords(); })
        }
        .width('100%')

        Row() {
          this.statCell({ label: '饮水', value: `${this.total('water')}`, unit: 'mL', color: $r('app.color.v3_water') })
          Column().width(1).height(52).backgroundColor($r('app.color.v3_divider'))
          this.statCell({ label: '睡眠', value: `${Math.round(this.total('sleep') / 60)}`, unit: 'h', color: $r('app.color.v3_sleep') })
          Column().width(1).height(52).backgroundColor($r('app.color.v3_divider'))
          this.statCell({ label: '运动', value: `${this.total('sport')}`, unit: 'min', color: $r('app.color.v3_run') })
        }
        .width('100%')
        .borderRadius(16)
        .backgroundColor($r('app.color.v3_surface'))

        if (this.message.length) {
          Text(this.message).fontSize(12).fontColor($r('app.color.v3_muted')).width('100%')
        }
      }
      .padding({ left: 16, right: 16, top: 8, bottom: 16 })
      .width('100%')
    }
    .width('100%')
    .height('100%')
    .scrollBar(BarState.Off)
  }

  @Builder
  recipesTab() {
    Scroll() {
      Column({ space: 0 }) {
        Row() {
          Text('食谱').fontSize(30).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
          Blank()
          Text(`${this.visibleRecipes().length} 道`).fontSize(12).fontColor($r('app.color.v3_muted'))
        }
        .width('100%')
        .padding({ left: 2, right: 2, top: 4, bottom: 12 })

        Row({ space: 8 }) {
          Image($r('app.media.search')).width(16).height(16).fillColor($r('app.color.v3_muted'))
          TextInput({ text: this.recipeQuery, placeholder: '搜菜名、食材' })
            .layoutWeight(1)
            .height(44)
            .fontSize(14)
            .fontColor($r('app.color.v3_ink'))
            .placeholderColor($r('app.color.v3_muted'))
            .backgroundColor(Color.Transparent)
            .padding(0)
            .accessibilityText('搜索菜名或食材')
            .onChange((value: string): void => { this.recipeQuery = value; })
        }
        .width('100%')
        .height(44)
        .padding({ left: 13, right: 12 })
        .borderRadius(12)
        .backgroundColor($r('app.color.v3_surface'))
        .border({ width: 1, color: $r('app.color.v3_divider') })

        Row({ space: 8 }) {
          ForEach(this.filterChipList(), (item: V3FilterChip) => {
            this.filterChip(item)
          }, (item: V3FilterChip): string => item.key)
        }
        .width('100%')
        .margin({ top: 10 })

        if (this.featuredRecipes().length > 0) {
          Row() {
            Text('10 分钟内').fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
            Blank()
            Text(`${this.featuredRecipes().length} 道`).fontSize(11).fontColor($r('app.color.v3_muted'))
          }
          .width('100%')
          .margin({ top: 16, bottom: 7 })

          Row({ space: 10 }) {
            ForEach(this.featuredRecipes(), (item: CatalogRecipe) => {
              this.featuredRecipe(item)
            }, (item: CatalogRecipe): string => item.id)
          }
          .width('100%')
        }

        if (this.visibleRecipes().length === 0) {
          Column({ space: 8 }) {
            Text(this.catalog.length ? '没有找到匹配的食谱' : '菜谱加载失败，请稍后重试')
              .fontSize(14).fontColor($r('app.color.v3_muted'))
            if (this.catalog.length) {
              Button('清除筛选', { type: ButtonType.Normal })
                .height(44)
                .borderRadius(22)
                .fontSize(13)
                .backgroundColor(Color.Transparent)
                .fontColor($r('app.color.v3_brand'))
                .onClick((): void => { this.clearRecipeFilters(); })
            }
          }
          .width('100%')
          .padding({ top: 28, bottom: 20 })
          .alignItems(HorizontalAlign.Center)
        }

        if (this.visibleRecipes().length > 0 && this.menuRecipes().length > 0) {
          Row() {
            Text(this.recipeQuery.trim().length > 0 || this.recipeFilter !== 'all' ? '结果' : '全部')
              .fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
            Blank()
            Text('按用时排序').fontSize(11).fontColor($r('app.color.v3_muted'))
          }
          .width('100%')
          .margin({ top: 16, bottom: 7 })

          Column() {
            ForEach(this.menuRecipes(), (item: CatalogRecipe, index: number) => {
              Column() {
                this.recipeMenuRow({ item: item })
                if (index < this.menuRecipes().length - 1) {
                  Divider().color($r('app.color.v3_divider')).margin({ left: 13, right: 13 })
                }
              }
              .width('100%')
            }, (item: CatalogRecipe): string => item.id)
          }
          .width('100%')
          .backgroundColor($r('app.color.v3_surface'))
          .borderRadius(14)
        }

        if (this.message.length) {
          Text(this.message).fontSize(12).fontColor($r('app.color.v3_muted')).width('100%').margin({ top: 10 })
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .scrollBar(BarState.Off)
  }

  @Builder
  shoppingTab() {
    Scroll() {
      Column({ space: 0 }) {
        Row() {
          Text('采购').fontSize(30).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
          Blank()
          Text(`${this.shoppingBought().length}/${this.currentShoppingItems().length}`).fontSize(12).fontColor($r('app.color.v3_muted'))
        }
        .width('100%')
        .padding({ left: 2, right: 2, top: 4, bottom: 10 })

        Row() {
          Column()
            .width(`${this.shoppingPercent()}%`)
            .height(3)
            .borderRadius(2)
            .backgroundColor($r('app.color.v3_brand'))
          Column()
            .layoutWeight(1)
            .height(3)
            .backgroundColor($r('app.color.v3_divider'))
        }
        .width('100%')
        .height(3)
        .margin({ bottom: 14 })
        .accessibilityText(`采购进度 ${this.shoppingPercent()}%`)

        if (this.itemCount() === 0) {
          Column({ space: 10 }) {
            Text('还没有采购清单').fontSize(14).fontColor($r('app.color.v3_muted'))
            Button('去选菜', { type: ButtonType.Normal })
              .height(44)
              .borderRadius(22)
              .fontSize(13)
              .backgroundColor($r('app.color.v3_brand'))
              .fontColor($r('app.color.v3_on_brand'))
              .onClick((): void => { this.openMeal('select'); })
          }
          .width('100%')
          .padding({ top: 28, bottom: 20 })
          .alignItems(HorizontalAlign.Center)
        } else {
          Row() {
            Text(`待买 ${this.pendingShopping().length}`)
              .fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
            Blank()
            if (this.pendingShopping().length > 0) {
              Button('全部买齐', { type: ButtonType.Normal })
                .height(44)
                .padding({ left: 4, right: 2 })
                .backgroundColor(Color.Transparent)
                .fontSize(12)
                .fontColor($r('app.color.v3_brand'))
                .onClick((): void => { this.buyAll(); })
            } else {
              Text('都买齐了').fontSize(12).fontColor($r('app.color.v3_success'))
            }
          }
          .width('100%')
          .height(44)

          if (this.pendingShopping().length > 0) {
            Column() {
              ForEach(this.pendingShopping(), (item: GroceryItem, index: number) => {
                Column() {
                  this.shoppingRow({ item: item, bought: false })
                  if (index < this.pendingShopping().length - 1) {
                    Divider().color($r('app.color.v3_divider')).margin({ left: 45, right: 13 })
                  }
                }
                .width('100%')
              }, (item: GroceryItem): string => item.key)
            }
            .width('100%')
            .backgroundColor($r('app.color.v3_surface'))
            .borderRadius(14)
          }

          if (this.shoppingBought().length > 0) {
            Column() {
              Button({ type: ButtonType.Normal }) {
                Row() {
                  Text(`已买 ${this.shoppingBought().length} 项`)
                    .fontSize(12).fontColor($r('app.color.v3_ink'))
                  Blank()
                  Text(this.shoppingBoughtOpen ? '收起' : '展开')
                    .fontSize(12).fontColor($r('app.color.v3_brand'))
                }
                .width('100%')
                .height('100%')
                .padding({ left: 13, right: 13 })
              }
              .width('100%')
              .height(50)
              .backgroundColor(Color.Transparent)
              .onClick((): void => { this.shoppingBoughtOpen = !this.shoppingBoughtOpen; })

              if (this.shoppingBoughtOpen) {
                Divider().color($r('app.color.v3_divider')).margin({ left: 45, right: 13 })
                ForEach(this.shoppingBought(), (item: GroceryItem, index: number) => {
                  Column() {
                    this.shoppingRow({ item: item, bought: true })
                    if (index < this.shoppingBought().length - 1) {
                      Divider().color($r('app.color.v3_divider')).margin({ left: 45, right: 13 })
                    }
                  }
                  .width('100%')
                }, (item: GroceryItem): string => item.key)
              }
            }
            .width('100%')
            .backgroundColor($r('app.color.v3_surface'))
            .borderRadius(14)
            .margin({ top: 14 })
          }

          if (this.shoppingUndoVisible) {
            Row() {
              Text(this.shoppingUndoText)
                .fontSize(12)
                .fontColor($r('app.color.v3_muted'))
                .layoutWeight(1)
              Button('撤销', { type: ButtonType.Normal })
                .height(44)
                .backgroundColor(Color.Transparent)
                .fontSize(12)
                .fontColor($r('app.color.v3_brand'))
                .onClick((): void => { this.undoShopping(); })
            }
            .width('100%')
            .height(44)
            .padding({ left: 11, right: 2 })
            .backgroundColor($r('app.color.v3_info_bg'))
            .borderRadius(10)
            .margin({ top: 12 })
          } else {
            Text('勾选后 8 秒内可撤销。')
              .fontSize(11)
              .fontColor($r('app.color.v3_muted'))
              .margin({ top: 12 })
          }
        }

        if (this.message.length) {
          Text(this.message).fontSize(12).fontColor($r('app.color.v3_muted')).width('100%').margin({ top: 10 })
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .scrollBar(BarState.Off)
  }

  @Builder
  statsTab() {
    Scroll() {
      Column({ space: 0 }) {
        Row() {
          Text('统计').fontSize(30).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
        }
        .width('100%')
        .padding({ left: 2, right: 2, top: 4, bottom: 4 })

        Row() {
          Button({ type: ButtonType.Normal }) {
            Image($r('app.media.chevron_left')).width(18).height(18).fillColor($r('app.color.v3_muted'))
          }
          .width(44)
          .height(44)
          .backgroundColor(Color.Transparent)
          .accessibilityText('上一周')
          .onClick((): void => { this.statsDay = shiftDay(this.statsDay, -7); })

          Text(this.weekRangeText()).fontSize(12).fontColor($r('app.color.v3_muted'))

          Button({ type: ButtonType.Normal }) {
            Image($r('app.media.chevron_right')).width(18).height(18).fillColor($r('app.color.v3_muted'))
          }
          .width(44)
          .height(44)
          .backgroundColor(Color.Transparent)
          .accessibilityText('下一周')
          .onClick((): void => { this.statsDay = shiftDay(this.statsDay, 7); })
        }
        .width('100%')
        .height(44)
        .justifyContent(FlexAlign.SpaceBetween)

        Column({ space: 2 }) {
          Text(this.statsWeekLabel()).fontSize(12).fontColor($r('app.color.v3_muted'))
          if (this.statsTrend().mealsCooked === 0) { Text('该周没有自炊记录').fontSize(13).fontColor($r('app.color.v3_muted')) }
          Button('生活状态与习惯 · 周／月回顾').backgroundColor($r('app.color.v3_tint')).fontColor($r('app.color.v3_brand'))
            .onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Life', params: { day: this.statsDay, review: true } }); })
          Row({ space: 3 }) {
            Text(`${this.statsTrend().mealsCooked}`)
              .fontSize(34).lineHeight(40).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
            Text('餐').fontSize(12).fontColor($r('app.color.v3_muted')).margin({ bottom: 5 })
          }
          .alignItems(VerticalAlign.Bottom)

          Row() {
            ForEach(this.weekBars(), (bar: V3DayBar) => {
              Column({ space: 4 }) {
                Text(`${bar.count}`).fontSize(10).fontColor($r('app.color.v3_muted'))
                Column()
                  .width(22)
                  .height(bar.height)
                  .borderRadius(4)
                  .backgroundColor(bar.day === this.today ? $r('app.color.v3_brand') : $r('app.color.v3_info_bg'))
                Text(bar.label)
                  .fontSize(10)
                  .fontColor(bar.day === this.today ? $r('app.color.v3_brand') : $r('app.color.v3_muted'))
              }
              .width(28)
              .height(104)
              .justifyContent(FlexAlign.End)
              .accessibilityText(`${bar.day}，自炊 ${bar.count} 餐，查看当日记录`)
              .onClick((): void => { this.openHistory(bar.day); })
            }, (bar: V3DayBar): string => bar.day)
          }
          .width('100%')
          .height(104)
          .justifyContent(FlexAlign.SpaceBetween)
          .alignItems(VerticalAlign.Bottom)
          .margin({ top: 10 })
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding(15)
        .backgroundColor($r('app.color.v3_surface'))
        .borderRadius(16)

        Row() {
          this.metricCell(this.statsMetrics()[0])
          Column().width(1).height(34).backgroundColor($r('app.color.v3_divider'))
          this.metricCell(this.statsMetrics()[1])
          Column().width(1).height(34).backgroundColor($r('app.color.v3_divider'))
          this.metricCell(this.statsMetrics()[2])
          Column().width(1).height(34).backgroundColor($r('app.color.v3_divider'))
          this.metricCell(this.statsMetrics()[3])
        }
        .width('100%')
        .padding({ top: 11, bottom: 11 })
        .backgroundColor($r('app.color.v3_surface'))
        .borderRadius(16)
        .margin({ top: 10 })
        .alignItems(VerticalAlign.Center)

        Row({ space: 7 }) {
          Column()
            .width(5)
            .height(5)
            .borderRadius(2.5)
            .backgroundColor($r('app.color.v3_brand'))
            .margin({ top: 5 })
          Text(this.statsInsight())
            .fontSize(11)
            .lineHeight(16)
            .fontColor($r('app.color.v3_muted'))
            .layoutWeight(1)
        }
        .width('100%')
        .alignItems(VerticalAlign.Top)
        .padding(10)
        .backgroundColor($r('app.color.v3_info_bg'))
        .borderRadius(10)
        .margin({ top: 10 })

        Text('点一天查看、补记或纠正记录。')
          .fontSize(11)
          .fontColor($r('app.color.v3_muted'))
          .margin({ top: 10 })

        if (this.message.length) {
          Text(this.message).fontSize(12).fontColor($r('app.color.v3_muted')).width('100%').margin({ top: 10 })
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 16 })
    }
    .width('100%')
    .height('100%')
    .scrollBar(BarState.Off)
  }

  @Builder
  welcomeScreen() {
    Column() {
        Blank()
        Text('一人食 · 生活记录')
          .fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_muted'))
          .width('100%').padding({ left: 2 })
        Text('一个人，\n也要好好吃饭。')
          .fontSize(30).lineHeight(38).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
          .width('100%').padding({ left: 2 }).margin({ top: 12 })
        Text('每天吃了什么、睡了多久，\n都替你记着。')
          .fontSize(14).lineHeight(22).fontColor($r('app.color.v3_muted'))
          .width('100%').padding({ left: 2 }).margin({ top: 10 })
        Image($r('app.media.dish_tomato'))
          .width('100%').height(240).borderRadius(20).objectFit(ImageFit.Cover).margin({ top: 24, bottom: 24 })
        Blank()
        Button('登录或注册', { type: ButtonType.Normal })
          .width('100%').height(44).borderRadius(22).fontSize(16)
          .backgroundColor($r('app.color.v3_brand')).fontColor($r('app.color.v3_on_brand'))
          .onClick((): void => { this.openWelcomeAccount(); })
        Button('先不登录，直接使用', { type: ButtonType.Normal })
          .width('100%').height(44).backgroundColor(Color.Transparent).fontSize(14)
          .fontColor($r('app.color.v3_brand')).margin({ top: 8 })
          .onClick((): void => { this.completeWelcome(); })
        Text('不登录也能用。登录后可以保存自己的菜谱和照片；饮水、睡眠、运动记录只存本机。')
          .width('100%').textAlign(TextAlign.Center).fontSize(12).lineHeight(17)
          .fontColor($r('app.color.v3_muted')).margin({ top: 2 })
      }
      .padding({ left: 16, right: 16, top: 40, bottom: 28 })
      .width('100%').height('100%').backgroundColor($r('app.color.v3_bg'))
  }

  build() {
    Column() {
      if (this.showWelcome) {
        this.welcomeScreen()
      } else {
        Tabs({ barPosition: BarPosition.End, index: this.currentTab, controller: this.tabsController }) {
        TabContent() { this.todayTab() }
          .tabBar(this.tabBar({ index: 0, label: '今日', icon: $r('app.media.tab_today') }))
        TabContent() { this.recipesTab() }
          .tabBar(this.tabBar({ index: 1, label: '食谱', icon: $r('app.media.tab_recipes') }))
        TabContent() { this.shoppingTab() }
          .tabBar(this.tabBar({ index: 2, label: '采购', icon: $r('app.media.tab_shopping') }))
        TabContent() { this.statsTab() }
          .tabBar(this.tabBar({ index: 3, label: '统计', icon: $r('app.media.tab_stats') }))
      }
        .barHeight(64)
        .barMode(BarMode.Fixed)
        .scrollable(false)
        .animationDuration(200)
        .onChange((index: number): void => { this.currentTab = index; })
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.v3_bg'))
  }
}
