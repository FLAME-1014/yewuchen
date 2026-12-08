import { common } from '@kit.AbilityKit';
import { bundledRecipes } from '../data/Catalog';
import { CatalogRecipe } from '../data/Recipes';
import { loadJournal, saveJournal } from '../data/JournalFile';
import { accountRepository } from '../data/AccountService';
import { AccountSessionState } from '../model/AccountSession';
import { CookingLog, HabitEntry, Journal, LocalJournalData, MealPlan, dayKey, newJournal, shiftDay, uniqueId } from '../model/Journal';
import { GroceryItem } from '../model/ShoppingList';
import { weekDates } from '../model/WeekReview';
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

  private toggleBought(item: GroceryItem): void {
    const meal: MealPlan | undefined = this.activeShoppingMeal();
    if (!meal) { return; }
    const has: boolean = meal.bought.includes(item.key);
    const bought: string[] = has ? meal.bought.filter((key: string): boolean => key !== item.key) : meal.bought.concat(item.key);
    const nextMeals: MealPlan[] = this.journal.meals.map((m: MealPlan): MealPlan => {
      if (m.id !== meal.id) { return m; }
      return {
        id: m.id, day: m.day, selected: m.selected, selections: m.selections, items: m.items,
        bought: bought, cards: m.cards, step: m.step, phase: m.phase
      };
    });
    this.save(this.copyJournal(this.journal.entries, nextMeals, this.journal.local));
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

  private weekBars(): V3DayBar[] {
    const cooking: CookingLog[] = this.journal.local?.cooking ?? [];
    const labels: string[] = ['一', '二', '三', '四', '五', '六', '日'];
    return weekDates(this.today).map((day: string, index: number): V3DayBar => {
      const count: number = cooking.filter((log: CookingLog): boolean => log.day === day).length;
      const height: number = Math.min(1, count / 3) * 72;
      return { label: labels[index], count: count, height: height };
    });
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
  recipeCard(item: CatalogRecipe) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 12 }) {
        Image(this.recipeImage(item.name))
          .width(84)
          .height(64)
          .borderRadius(12)
          .objectFit(ImageFit.Cover)
        Column({ space: 4 }) {
          Text(item.name).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
          Text(`${item.timeMinutes} 分钟 · ${item.difficulty === 'easy' ? '新手' : '进阶'} · ${item.steps.length} 步`)
            .fontSize(12).fontColor($r('app.color.v3_muted'))
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .padding(10)
      .width('100%')
    }
    .width('100%')
    .height('auto')
    .borderRadius(16)
    .backgroundColor($r('app.color.v3_surface'))
    .onClick((): void => { this.openRecipe(item); })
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
    Column({ space: 10 }) {
      Text('食谱').fontSize(30).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
        .width('100%')
        .padding({ left: 16, right: 16, top: 8 })
      List({ space: 10 }) {
        ForEach(this.catalog, (item: CatalogRecipe) => {
          ListItem() {
            this.recipeCard(item)
          }
        }, (item: CatalogRecipe): string => item.id)
      }
      .layoutWeight(1)
      .padding({ left: 16, right: 16 })
      .scrollBar(BarState.Off)
      if (!this.catalog.length) {
        Text('菜谱加载失败，请稍后重试').fontSize(13).fontColor($r('app.color.v3_muted'))
      }
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  shoppingTab() {
    Scroll() {
      Column({ space: 10 }) {
        Row() {
          Text('采购').fontSize(30).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
          Blank()
          Text(`已买 ${this.boughtCount()}/${this.itemCount()}`).fontSize(13).fontColor($r('app.color.v3_muted'))
        }
        .width('100%')
        if (!this.itemCount()) {
          Text('还没有采购清单').fontSize(14).fontColor($r('app.color.v3_muted'))
          Button('去选菜', { type: ButtonType.Normal })
            .height(44).borderRadius(22).fontSize(14)
            .backgroundColor($r('app.color.v3_brand')).fontColor($r('app.color.v3_on_brand'))
            .onClick((): void => { this.openMeal('select'); })
        } else {
          ForEach(this.currentShoppingItems(), (item: GroceryItem) => {
            Button({ type: ButtonType.Normal }) {
              Row({ space: 10 }) {
                Text(this.currentShoppingBought().includes(item.key) ? '✓' : '○')
                  .fontSize(18)
                  .fontColor(this.currentShoppingBought().includes(item.key) ? $r('app.color.v3_brand') : $r('app.color.v3_muted'))
                Text(item.name).fontSize(14).fontColor($r('app.color.v3_ink')).layoutWeight(1)
                Text(`${item.quantity} ${item.unit}`).fontSize(12).fontColor($r('app.color.v3_muted'))
              }
              .width('100%')
              .padding(12)
            }
            .width('100%')
            .height('auto')
            .borderRadius(14)
            .backgroundColor($r('app.color.v3_surface'))
            .onClick((): void => { this.toggleBought(item); })
          }, (item: GroceryItem): string => item.key)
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
  statsTab() {
    Scroll() {
      Column({ space: 12 }) {
        Text('统计').fontSize(30).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
          .width('100%')
        Column({ space: 6 }) {
          Text('本周自炊').fontSize(12).fontColor($r('app.color.v3_muted'))
          Text(`${this.journal.local?.cooking.length ?? 0} 餐`).fontSize(30).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.v3_ink'))
          Row({ space: 8 }) {
            ForEach(this.weekBars(), (bar: V3DayBar) => {
              Column({ space: 4 }) {
                Text(`${bar.count}`).fontSize(10).fontColor($r('app.color.v3_muted'))
                Column()
                  .width(28)
                  .height(bar.height)
                  .borderRadius(4)
                  .backgroundColor($r('app.color.v3_tint'))
                Text(bar.label).fontSize(11).fontColor($r('app.color.v3_muted'))
              }
              .justifyContent(FlexAlign.End)
              .height(100)
            }, (bar: V3DayBar): string => bar.label)
          }
          .width('100%')
          .alignItems(VerticalAlign.Bottom)
        }
        .alignItems(HorizontalAlign.Start)
        .padding(14)
        .width('100%')
        .borderRadius(16)
        .backgroundColor($r('app.color.v3_surface'))
        Row() {
          this.statCell({ label: '饮水日均', value: `${Math.round(this.journal.entries.filter((e: HabitEntry): boolean => e.kind === 'water').reduce((n: number, e: HabitEntry): number => n + e.amount, 0) / 7)}`, unit: 'mL', color: $r('app.color.v3_water') })
          this.statCell({ label: '运动记录', value: `${this.journal.entries.filter((e: HabitEntry): boolean => e.kind === 'sport').length}`, unit: '次', color: $r('app.color.v3_run') })
        }
        .width('100%')
        .borderRadius(16)
        .backgroundColor($r('app.color.v3_surface'))
      }
      .padding({ left: 16, right: 16, top: 8, bottom: 16 })
      .width('100%')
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
