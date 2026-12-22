import { common } from '@kit.AbilityKit';
import { ColorMetrics, LengthMetrics } from '@kit.ArkUI';
import { MealDetail } from '../data/Catalog';
import { loadJournal, saveJournal, updateJournal } from '../data/JournalFile';
import { Journal, MealPlan, CookingCard, CookingLog, newJournal, dayKey, newMeal, validDay } from '../model/Journal';
import { MAX_SELECTION_SERVINGS, MealRecipe, RecipeIngredient, RecipeSelection } from '../data/Recipes';
import { groceriesForServings, GroceryItem, toggleKey } from '../model/ShoppingList';
import { availableIngredients, findRecipes, RecipeMatch } from '../model/RecipeDiscovery';
import { readAppPreferences } from '../data/AppPreferences';
import { catalogSyncStatus, loadCatalogSnapshot, recipeImageSource, refreshCatalog, watchCatalog } from '../data/CatalogSync';
import { canStartMealCooking, checkIn, cookingLogForMeal, nextCookingStep, slotAt, suggestRecipes } from '../model/Cooking';
import { CookingReviewFields } from '../components/CookingReviewFields';
import { cookingReviewSummary, parseCookingReview, updateCookingReview, CookingReviewValues } from '../model/CookingReview';

interface MealRoute { mealId: string; intent?: string; recipeId?: string; mealSlot?: string; reviewRecordId?: string; }
interface MealStepPosition { card: CookingCard; localIndex: number; }
interface MealPortionView { recipe: MealRecipe; servings: number; }

@Extend(Button)
function mealControl() {
  .height('auto')
  .constraintSize({ minHeight: 44, minWidth: 44 })
  .padding({ left: 8, right: 8, top: 8, bottom: 8 })
  .borderRadius(6)
  .fontSize(15)
  .backgroundColor(Color.Transparent)
  .fontColor($r('app.color.v4_accent'))
  .focusBox({ strokeColor: ColorMetrics.resourceColor($r('app.color.v4_focus')), strokeWidth: LengthMetrics.vp(2) })
}



@Entry
@Component
struct Index {
  @State showingList: boolean = false;
  @State selectedIds: string[] = [];
  @State groceryItems: GroceryItem[] = [];
  @State boughtKeys: string[] = [];
  @State feedback: string = '';
  @State recipes: MealRecipe[] = [];
  @State legacyRecipes: MealDetail[] = [];
  @State loading: boolean = false;
  @State failure: string = '';
  @State detail: MealDetail | undefined = undefined;
  @State phase: string = 'pick';
  @State cards: CookingCard[] = [];
  @State stepIndex: number = 0;
  @State favorites: string[] = [];
  @State onlyFavorites: boolean = false;
  @State discovery: string = '';
  private detailFromRoute: boolean = false;
  @State pantry: string[] = [];
  @State maxMinutes: number = 0;
  @State reviewingShopping: boolean = false;
  @State reviewingCompletion: boolean = false;
  @State reviewMinutesText: string = '';
  @State reviewRating: number = 0;
  @State reviewRecordId: string = '';
  @State increaseNames: string[] = [];
  @State planDay: string = dayKey(new Date());
  @State draftDay: string = dayKey(new Date());
  @State portionsByDish: RecipeSelection[] = [];
  @State catalogStatus: string = '使用内置菜谱 · 可离线使用';
  @State catalogVersion: string = '';
  @State view: string = 'browse';
  @State query: string = '';
  @State filter: string = 'all';
  @State detailServings: number = 1;
  @State moreIngredients: boolean = false;
  @State ingredientsOpen: boolean = false;
  @State boughtOpen: boolean = false;
  @State failedPhotos: string[] = [];
  @State catalogReady: boolean = false;
  @State refreshing: boolean = false;
  @State catalogError: string = '';
  private journal: Journal = newJournal();
  private plan: MealPlan = newMeal(dayKey(new Date()));
  @State offline: MealDetail[] = [];
  private folder: string = '';
  private context: common.UIAbilityContext | undefined = undefined;
  private stopWatchingCatalog: () => void = (): void => {};
  private catalogLoadId: number = 0;
  private enteringMeal: boolean = true;
  private activePage: boolean = true;
  private feedbackTimer: number = -1;
  private routeMealSlot: string = '';
  private detailReturnView: string = 'browse';
  private detailReturnDiscovery: string = '';
  private reviewRecordSnapshot: string = '';
  private catalogEndpoint: string = '';
  private stepScroller: Scroller = new Scroller();

  private syncWithLatest(): void {
    const latest = loadJournal(this.folder);
    const saved = latest.meals.find((meal: MealPlan): boolean => meal.id === this.plan.id);
    if (!saved) {
      if (this.plan.phase === 'pick') { this.journal = latest; this.favorites = latest.favorites; return; }
      throw new Error('餐食记录已变化，请返回重新打开');
    }
    this.journal = latest; this.plan = saved; this.selectedIds = saved.selected; this.groceryItems = saved.items;
    this.boughtKeys = saved.bought; this.cards = saved.cards; this.stepIndex = saved.step; this.phase = saved.phase;
    this.showingList = saved.phase === 'list'; this.favorites = latest.favorites; this.increaseNames = [];
    this.planDay = saved.day; this.draftDay = saved.day; this.portionsByDish = saved.selections ?? [];
    this.routeMealSlot = saved.mealSlot || this.routeMealSlot;
  }

  aboutToAppear(): void {
    this.activePage = true;
    this.enteringMeal = true;
    const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.context = ctx;
    this.folder = ctx.filesDir;
    this.stopWatchingCatalog();
    this.stopWatchingCatalog = watchCatalog((): void => { if (!this.enteringMeal) { this.reloadCatalog(); } });
    try {
      this.journal = loadJournal(this.folder);
      this.favorites = this.journal.favorites;
      const params = this.getUIContext().getRouter().getParams() as MealRoute;
      this.routeMealSlot = params?.mealSlot === 'breakfast' || params?.mealSlot === 'lunch' || params?.mealSlot === 'dinner' ? params.mealSlot : '';
      if (params?.reviewRecordId) {
        const record = this.journal.local?.cooking.find((row: CookingLog): boolean => row.id === params.reviewRecordId);
        if (!record) { this.enteringMeal = false; this.failure = '本餐记录已变化，请从历史重新打开'; return; }
        this.selectedIds = record.recipeIds.slice(); this.planDay = record.day; this.phase = 'done';
        this.reviewRecordId = record.id; this.cards = record.recipeIds.map((id: string): CookingCard => ({
          id: id, name: id, steps: ['']
        }));
        this.openCookingReview();
        this.reloadCatalog().finally((): void => {
          const current = this.journal.local?.cooking.find((row: CookingLog): boolean => row.id === this.reviewRecordId);
          if (current) {
            this.cards = current.recipeIds.map((id: string): CookingCard => ({
              id: id, name: this.recipeById(id)?.name ?? '已保存菜谱', steps: ['']
            }));
          }
          this.enteringMeal = false;
        });
        return;
      }
      if (params?.mealId) {
        this.plan = this.journal.meals.find((m: MealPlan): boolean => m.id === params.mealId) ?? this.plan;
        this.syncWithLatest();
      }
      this.enterMeal(params?.intent ?? '', params?.recipeId ?? '').catch((): void => {
        this.failure = '无法读取餐食资料';
      }).finally((): void => { this.enteringMeal = false; this.reloadCatalog(); });
    } catch { this.enteringMeal = false; this.failure = '无法读取餐食资料'; }
  }

  private async enterMeal(intent: string, recipeId: string): Promise<void> {
    if (!this.plan.id || !this.journal.meals.some((meal: MealPlan): boolean => meal.id === this.plan.id)) {
      this.resetMeal();
    }
    await this.reloadCatalog();
    if (!this.activePage) { return; }
    if (this.phase === 'list' && (intent === 'cook' || intent === 'cook-on-hand')) {
      const allowHome = intent === 'cook-on-hand';
      if (canStartMealCooking(this.plan, dayKey(new Date()), allowHome)) { await this.startCooking(allowHome); return; }
      this.failure = allowHome ? '清单状态已变化，请返回核对' : '请先买齐采购清单'; return;
    }
    if (this.phase === 'cook' || this.phase === 'done') {
      if (this.phase === 'cook' && this.routeMealSlot && !this.plan.mealSlot) { this.persist(); }
      this.reviewingShopping = intent === 'shopping';
      if (this.phase === 'done') { this.reviewRecordId = ''; }
      if (intent === 'recipe') { await this.openDetail(recipeId || this.selectedIds[0]); this.detailFromRoute = !!this.detail; }
      return;
    }

    await this.loadRecipes();
    if (!this.activePage) { return; }
    if (intent === 'recipe') {
      const id = recipeId || this.selectedIds[0] || this.recipes[0]?.id || '';
      if (id) { await this.openDetail(id); this.detailFromRoute = !!this.detail; }
      return;
    }
    if (this.phase === 'list' && intent === 'shopping') { this.reviewingShopping = true; return; }
    if (intent === 'pantry') { this.discovery = 'ingredients'; return; }
    if (intent === 'plan') {
      if (this.phase === 'list') { this.editSelection(); }
      this.view = 'plan'; return;
    }
    if (intent === 'shopping' && this.selectedIds.length && !this.showingList) {
      await this.generate();
    } else if (intent === 'select' && this.showingList) { this.editSelection(); }
  }
  private async loadRecipes(): Promise<void> {
    if (this.loading) { return; }
    this.failure = '';
    this.loading = true;
    try {
      await this.reloadCatalog();
      if (this.catalogError) { this.failure = this.catalogError; }
    } catch {
      if (this.activePage) {
        this.failure = '菜谱缓存读取失败，请重试';
      }
    } finally {
      this.loading = false;
    }
  }

  private async reloadCatalog(): Promise<void> {
    const ctx = this.context;
    if (!ctx) { return; }
    const endpoint = readAppPreferences(this.folder).serviceUrl;
    if (this.catalogEndpoint !== endpoint) {
      this.catalogEndpoint = endpoint; this.offline = []; this.recipes = []; this.legacyRecipes = []; this.catalogReady = false;
    }
    const requestId = ++this.catalogLoadId;
    try {
      const catalog = await loadCatalogSnapshot(ctx, endpoint);
      if (!this.activePage || requestId !== this.catalogLoadId || readAppPreferences(this.folder).serviceUrl !== endpoint) { return; }
      this.offline = catalog.recipes; this.recipes = catalog.recipes; this.legacyRecipes = catalog.legacyRecipes;
      this.catalogVersion = catalog.version; this.catalogReady = true; this.catalogError = '';
      this.catalogStatus = catalogSyncStatus(endpoint) || (catalog.version ? `已缓存菜谱 · ${catalog.version.slice(0, 8)}` : '使用内置菜谱 · 可离线使用');
      this.journal = loadJournal(this.folder);
      const saved = this.journal.meals.find((meal: MealPlan): boolean => meal.id === this.plan.id);
      if (saved && JSON.stringify(saved) !== JSON.stringify(this.plan)) { this.syncWithLatest(); }
      if (this.detail && !this.selectedIds.includes(this.detail.id)) {
        this.detail = this.recipeById(this.detail.id) ?? this.detail;
      }
    } catch { this.catalogError = '菜谱缓存读取失败，已选菜保留'; this.catalogStatus = this.catalogError; }
  }

  onPageShow(): void {
    this.activePage = true;
    this.failedPhotos = [];
    try {
      const latest = loadJournal(this.folder);
      const saved = latest.meals.find((item: MealPlan): boolean => item.id === this.plan.id);
      if (saved && JSON.stringify(saved) !== JSON.stringify(this.plan)) { this.syncWithLatest(); }
      this.journal = latest;
    } catch { this.failure = '无法刷新本机餐食状态'; }
    if (!this.enteringMeal) { this.reloadCatalog(); }
  }

  private persist(): void {
    const next: MealPlan = { id:this.plan.id, day:this.planDay, selected:this.selectedIds, items:this.groceryItems,
      bought:this.boughtKeys, cards:this.cards, step:this.stepIndex, phase:this.phase,
      recipeSnapshots: this.selectedSnapshots(),
      selections:this.portionsByDish.filter((item: RecipeSelection): boolean => this.selectedIds.includes(item.recipeId)),
      mealSlot: this.routeMealSlot || this.plan.mealSlot };
    const before = JSON.stringify(this.plan);
    try {
      this.journal = updateJournal(this.folder, (journal: Journal): void => {
        const current = journal.meals.find((meal: MealPlan): boolean => meal.id === next.id);
        if ((current && JSON.stringify(current) !== before) || (!current && this.plan.phase !== 'pick')) {
          throw new Error('这餐已在其他入口更新，请核对后重试');
        }
        journal.meals = journal.meals.filter((meal: MealPlan): boolean => meal.id !== next.id);
        if (next.selected.length || next.phase !== 'pick') { journal.meals.push(next); }
      });
      this.plan = this.journal.meals.find((meal: MealPlan): boolean => meal.id === next.id) ?? next;
      this.portionsByDish = this.plan.selections ?? []; }
    catch { this.failure='未能保存餐食更改'; this.syncFromDisk(); }
  }

  private syncFromDisk(): void {
    try {
      const latest = loadJournal(this.folder);
      if (latest.meals.some((meal: MealPlan): boolean => meal.id === this.plan.id)) { this.syncWithLatest(); }
      else { this.journal = latest; this.favorites = latest.favorites; this.resetMeal(); }
    } catch { this.failure = '无法重读本机记录，请返回后重试'; }
  }
  private chooseDish(id: string): void {
    if (this.phase !== 'pick') { return; }
    if (!this.selectedIds.includes(id) && !this.offline.some((recipe: MealDetail): boolean => recipe.id === id) &&
      !this.journal.local?.recipes.some((recipe: MealDetail): boolean => recipe.id === id)) {
      this.failure = '这道菜已撤下，请重新选菜'; return;
    }
    this.selectedIds = toggleKey(this.selectedIds,id); this.failure=''; this.persist();
  }
  private async lookup(id: string): Promise<MealDetail> {
    const match = this.recipeById(id);
    if (!match) { throw new Error('找不到菜谱'); } return match;
  }

  private recipeById(id: string): MealDetail | undefined {
    return this.plan.recipeSnapshots?.find((recipe: MealDetail): boolean => recipe.id === id && this.selectedIds.includes(id)) ??
      this.offline.find((recipe: MealDetail): boolean => recipe.id === id) ??
      this.legacyRecipes.find((recipe: MealDetail): boolean => recipe.id === id) ??
      this.journal.local?.recipes.find((recipe: MealDetail): boolean => recipe.id === id);
  }

  private selectedSnapshots(): MealDetail[] {
    const snapshots: MealDetail[] = [];
    for (const id of this.selectedIds) {
      const recipe = this.recipeById(id);
      if (recipe) { snapshots.push(recipe); }
    }
    return snapshots;
  }

  private legacyFavoriteRecipes(): MealDetail[] {
    return this.legacyRecipes.filter((recipe: MealDetail): boolean => this.favorites.includes(recipe.id) && this.matchesQuery(recipe));
  }

  private selectable(id: string): boolean {
    return this.offline.some((recipe: MealDetail): boolean => recipe.id === id) ||
      (this.journal.local?.recipes.some((recipe: MealDetail): boolean => recipe.id === id) ?? false);
  }

  private isLegacyRecipe(id: string): boolean { return !this.selectable(id); }

  private async openDetail(id: string): Promise<void> {
    if (this.loading) { return; }
    this.detailFromRoute = false; this.detailReturnView = this.view; this.detailReturnDiscovery = this.discovery;
    this.failure = '';
    try {
      this.detail = await this.lookup(id);
      this.detailServings = this.selectedIds.includes(id) ? this.servingsFor(id) :
        this.isLegacyRecipe(id) ? this.detail.servings : Math.max(1, Math.min(MAX_SELECTION_SERVINGS, this.detail.servings));
    } catch { this.failure = '详情暂时未读到，请刷新菜谱后重试'; }
  }

  private async startCooking(allowHome: boolean = false): Promise<void> {
    if (this.loading || !canStartMealCooking(this.plan, dayKey(new Date()), allowHome)) { return; }
    this.loading=true; this.failure='';
    try {
      this.syncWithLatest();
      if (!canStartMealCooking(this.plan, dayKey(new Date()), allowHome)) {
        this.failure = '采购状态已变化，请重新核对清单'; return;
      }
      if (this.planDay > dayKey(new Date())) { this.failure = '这餐还未到安排日期'; return; }
      if (this.routeMealSlot && this.plan.mealSlot !== this.routeMealSlot) {
        this.persist();
        if (this.failure) { return; }
      }
      const mealId = this.plan.id;
      const selectedIds = this.selectedIds.slice();
      const before = JSON.stringify(this.plan);
      const next: CookingCard[]=[];
      for (const id of selectedIds) {
        const recipe=await this.lookup(id);
        next.push({id:id,name:recipe.name,steps:recipe.steps});
      }
      if (this.activePage) {
        const latest = loadJournal(this.folder);
        const latestMeal = latest.meals.find((meal: MealPlan): boolean => meal.id === mealId);
        if (!latestMeal || JSON.stringify(latestMeal) !== before) {
          if (latestMeal) { this.journal = latest; this.syncWithLatest(); }
          this.failure = '采购状态已变化，请重新核对清单'; return;
        }
        this.syncWithLatest();
        this.cards=next; this.phase='cook'; this.stepIndex=0; this.persist();
        if (!this.failure) { this.feedback = allowHome ? '已按家中现有食材开始做菜，未买项目仍保留原状态' : '清单已买齐，可以开始做菜'; }
      }
    } catch { this.failure='步骤加载失败，请重试开始做菜'; } finally { this.loading=false; }
  }

  private servingsFor(id: string, selections: RecipeSelection[] = this.portionsByDish): number {
    const stored = selections.filter((item: RecipeSelection): boolean => item.recipeId === id);
    return stored.length ? stored.reduce((total: number, item: RecipeSelection): number => total + item.servings, 0) :
      this.recipeById(id)?.servings ?? 1;
  }

  private portions(): MealPortionView[] {
    const rows: MealPortionView[] = [];
    for (const id of this.selectedIds) {
      const recipe = this.recipeById(id);
      if (recipe) {
        rows.push({ recipe: recipe, servings: this.servedByRecipe(id) });
      }
    }
    return rows;
  }

  private servingsText(): string {
    return this.selectedIds.length ? this.selectedIds.map((id: string): string => {
      const recipe = this.recipeById(id);
      return recipe ? `${recipe.name} · 原方 ${recipe.servings} 人份 · 本餐 ${this.servingsLabel(id)}` : this.servingsLabel(id);
    }).join('、') : '按一人份准备';
  }

  private servedByRecipe(id: string): number {
    return this.servingsFor(id);
  }

  private servingsLabel(id: string): string {
    const saved = this.portionsByDish.filter((row: RecipeSelection): boolean => row.recipeId === id);
    if (saved.length || this.recipeById(id)) { return `${this.servingsFor(id)} 人份`; }
    return '份数未记录';
  }

  private setServings(id: string, delta: number): void {
    const recipe = this.recipeById(id);
    if (!recipe || this.phase !== 'pick') { return; }
    const previous = this.servedByRecipe(id);
    const servings = Math.max(1, Math.min(MAX_SELECTION_SERVINGS, previous + delta));
    if (servings === previous) { return; }
    this.portionsByDish = this.portionsByDish.filter((item: RecipeSelection): boolean => item.recipeId !== id)
      .concat({ recipeId: id, servings: servings });
    this.failure = ''; this.persist();
  }

  private setPlanDay(day: string): void {
    if (!validDay(day)) { this.failure = '请选择有效日期'; return; }
    if (this.planDay === day) { return; }
    this.planDay = day;
    this.failure = ''; this.persist();
  }

  private finishCooking(): void {
    if (this.loading) { return; }
    this.loading = true;
    try {
      this.journal = updateJournal(this.folder, (journal: Journal): void => {
        const meal = journal.meals.find((row: MealPlan): boolean => row.id === this.plan.id);
        if (!meal) { throw new Error('这餐已变化，请返回重新打开'); }
        if (meal.phase === 'done') { return; }
        const count = meal.cards.reduce((n: number, card: CookingCard): number => n + card.steps.length, 0);
        if (meal.phase !== 'cook' || meal.step !== this.stepIndex || this.stepIndex !== count - 1 ||
          JSON.stringify(meal.cards) !== JSON.stringify(this.cards)) { throw new Error('步骤已更新，请核对后完成'); }
        if (meal.day > dayKey(new Date())) { throw new Error('这餐还未到安排日期'); }
        checkIn(journal, this.offline, { mealId: meal.id, day: meal.day,
          slot: meal.mealSlot || this.routeMealSlot || slotAt(new Date().getHours()), recipeIds: meal.selected });
      });
      this.syncWithLatest(); this.failure = ''; this.feedback = '自炊记录已保存';
      this.openCookingReview();
    } catch (error) {
      this.failure = error instanceof Error ? error.message : '记录保存失败，请重试'; this.syncFromDisk();
    } finally { this.loading = false; }
  }

  private savedCookingReview(): CookingLog | undefined {
    if (this.reviewRecordId) {
      return this.journal.local?.cooking.find((record: CookingLog): boolean => record.id === this.reviewRecordId);
    }
    return cookingLogForMeal(this.journal, this.plan.id);
  }

  private openCookingReview(): void {
    const record = this.savedCookingReview();
    this.reviewRecordId = record?.id ?? '';
    this.reviewRecordSnapshot = record ? JSON.stringify(record) : '';
    this.reviewMinutesText = record?.actualMinutes?.toString() ?? '';
    this.reviewRating = record?.rating ?? 0;
    this.reviewingCompletion = true;
    this.failure = '';
  }

  private closeCookingReview(): void { this.reviewingCompletion = false; this.failure = ''; }

  private saveCookingReview(): void {
    if (this.loading) { return; }
    try {
      const review: CookingReviewValues = parseCookingReview(this.reviewMinutesText, this.reviewRating);
      this.loading = true;
      this.journal = updateJournal(this.folder, (journal: Journal): void => {
        if (this.reviewRecordId) {
          updateCookingReview(journal, this.reviewRecordId, review, this.reviewRecordSnapshot);
          return;
        }
        const meal = journal.meals.find((row: MealPlan): boolean => row.id === this.plan.id && row.phase === 'done');
        if (!meal) { throw new Error('本餐记录已变化，请重新打开'); }
        checkIn(journal, this.offline, { mealId: meal.id, day: meal.day,
          slot: meal.mealSlot || this.routeMealSlot || slotAt(new Date().getHours()), recipeIds: meal.selected,
          actualMinutes: review.actualMinutes, rating: review.rating });
      });
      const existing = this.journal.meals.find((meal: MealPlan): boolean => meal.id === this.plan.id);
      if (existing) { this.syncWithLatest(); }
      this.reviewRecordId = this.reviewRecordId || this.savedCookingReview()?.id || '';
      const saved = this.savedCookingReview(); this.reviewRecordSnapshot = saved ? JSON.stringify(saved) : '';
      this.reviewingCompletion = false; this.failure = ''; this.feedback = '餐食回顾已保存';
    } catch (error) {
      this.failure = error instanceof Error ? error.message : '餐食回顾保存失败，请重试';
      try { this.journal = loadJournal(this.folder); } catch { /* Preserve the editable fields for retry. */ }
    } finally { this.loading = false; }
  }

  private resetMeal(): void {
    this.plan = newMeal(dayKey(new Date())); this.journal = loadJournal(this.folder);
    this.planDay = this.plan.day; this.draftDay = this.plan.day; this.favorites = this.journal.favorites;
    this.selectedIds = []; this.portionsByDish = []; this.groceryItems = []; this.boughtKeys = []; this.increaseNames = [];
    this.cards = []; this.stepIndex = 0; this.phase = 'pick'; this.showingList = false; this.reviewingShopping = false;
    this.reviewingCompletion = false; this.reviewRecordId = ''; this.reviewMinutesText = ''; this.reviewRating = 0;
    this.detail = undefined; this.feedback = ''; this.view = 'browse'; this.discovery = ''; this.ingredientsOpen = false;
  }

  private async commitStep(delta: number): Promise<void> {
    if (this.loading) { return; }
    this.loading = true;
    try {
      const latest = loadJournal(this.folder);
      const current = latest.meals.find((meal: MealPlan): boolean => meal.id === this.plan.id);
      if (!current || current.phase !== 'cook' || current.step !== this.stepIndex) {
        this.journal = latest;
        if (current) { this.syncWithLatest(); }
        this.failure = '烹饪进度已更新，请核对后继续'; return;
      }
      const nextStep = nextCookingStep(current, delta);
      if (nextStep === current.step) { return; }
      current.step = nextStep;
      // Advance the visible state before the disk round trip. The saved copy is
      // still verified below, and syncFromDisk() restores the previous value if
      // the write fails.
      this.stepIndex = nextStep;
      saveJournal(this.folder, latest);
      this.journal = loadJournal(this.folder); this.syncWithLatest(); this.failure = '';
      this.ingredientsOpen = false; this.stepScroller.scrollEdge(Edge.Top);
    } catch { this.syncFromDisk(); this.failure = '烹饪进度保存失败'; }
    finally { this.loading = false; }
  }

  private totalSteps(): number {
    return this.cards.reduce((total: number, card: CookingCard): number => total + card.steps.length, 0);
  }
  private locateStep(mealIndex: number): MealStepPosition {
    let localIndex = mealIndex;
    for (const card of this.cards) {
      if (localIndex < card.steps.length) { return { card: card, localIndex: localIndex }; }
      localIndex -= card.steps.length;
    }
    throw new Error('餐食步骤超出范围');
  }
  private stepText(mealIndex: number): string {
    const position = this.locateStep(mealIndex);
    return position.card.steps[position.localIndex];
  }
  private dishProgress(): string {
    const position = this.locateStep(this.stepIndex);
    return `本菜第 ${position.localIndex + 1} / ${position.card.steps.length} 步`;
  }
  private nextCaption(): string {
    const next = this.locateStep(this.stepIndex + 1);
    return next.localIndex === 0 ? `下一道菜 · ${next.card.name}` : '接下来';
  }
  private cookMeta(): string {
    const id = this.locateStep(this.stepIndex).card.id;
    const recipe = this.recipeById(id);
    const servings = this.servedByRecipe(id);
    return recipe ? `本餐 ${servings} 人份 · 原方 ${recipe.servings} 人份 · 约 ${recipe.timeMinutes} 分钟` : this.servingsLabel(id);
  }
  private cookIngredients(): string {
    const card = this.locateStep(this.stepIndex).card;
    const recipe = this.recipeById(card.id);
    if (!recipe) { return '份量见采购清单'; }
    const ratio = this.servedByRecipe(card.id) / (recipe.servings ?? 1);
    return recipe.ingredients.map((item: RecipeIngredient): string =>
      `${item.name} ${Math.round(item.quantity * ratio * 100) / 100} ${item.unit}`).join('、');
  }

  private shoppingIngredientNotes(): string[] {
    return this.selectedIds.map((id: string): string => {
      const recipe = this.recipeById(id);
      if (!recipe?.ingredientNotes?.length) { return ''; }
      return `${recipe.name} · 原方基准 ${recipe.servings} 人份：${recipe.ingredientNotes.join('、')}`;
    }).filter((note: string): boolean => note.length > 0);
  }
  private notify(text: string): void {
    clearTimeout(this.feedbackTimer);
    this.feedback = text;
    this.feedbackTimer = setTimeout(() => { this.feedback = ''; }, 1800);
  }

  aboutToDisappear(): void {
    this.stopWatchingCatalog();
    this.catalogLoadId++;
    this.activePage = false;
    clearTimeout(this.feedbackTimer);
  }

  private editSelection(): void {
    clearTimeout(this.feedbackTimer);
    this.feedback = '';
    if (this.phase !== 'list' && this.phase !== 'pick') { return; }
    this.showingList = false; this.reviewingShopping = false; this.phase='pick'; this.persist();
  }

  private async generate(): Promise<void> {
    if (this.loading) { return; }
    if (this.phase !== 'pick') { this.failure = '先返回选菜后再生成采购清单'; return; }
    if (this.selectedIds.length === 0) {
      this.notify('先选一道菜，再生成清单');
      return;
    }
    if (!validDay(this.draftDay)) { this.failure = '请输入有效的安排日期（YYYY-MM-DD）'; return; }
    this.failure = '';
    this.setPlanDay(this.draftDay);
    if (this.failure) { return; }
    const mealId = this.plan.id;
    const selectedIds = this.selectedIds.slice();
    const previousItems = this.groceryItems;
    const previousBought = this.boughtKeys.slice();
    const previousSelections = this.portionsByDish.slice();
    this.loading = true;
    try {
      const selections: RecipeSelection[] = [];
      for (const id of selectedIds) {
        const saved = previousSelections.filter((item: RecipeSelection): boolean => item.recipeId === id);
        if (saved.length) { selections.push(...saved); }
        else { selections.push({ recipeId: id, servings: this.servingsFor(id, previousSelections) }); }
      }
      const list = groceriesForServings(this.selectedSnapshots(), selections, previousItems, previousBought);
      if (!this.activePage) { return; }
      const latest = loadJournal(this.folder);
      const latestMeal = latest.meals.find((meal: MealPlan): boolean => meal.id === mealId);
      const latestBase = this.journal.meals.find((meal: MealPlan): boolean => meal.id === mealId);
      if (latestMeal && latestBase && JSON.stringify(latestMeal) !== JSON.stringify(latestBase)) {
        this.syncWithLatest(); this.failure = '餐食已在其他入口更新，请核对后重试'; return;
      }
      if (this.plan.id !== mealId || this.selectedIds.join('\n') !== selectedIds.join('\n') ||
        JSON.stringify(this.portionsByDish) !== JSON.stringify(previousSelections)) {
        this.failure = '选菜或份数已变化，请重新生成清单'; return;
      }
      this.portionsByDish = selections;
      this.groceryItems = list.items; this.increaseNames = list.increasedNames;
      this.boughtKeys = list.boughtKeys;
      this.showingList = true; this.phase='list'; this.persist();
      if (!this.failure) {
        const note = list.increasedNames.length > 0 ? `${list.increasedNames.join('、')}用量增加，已改回待买` : `已按 ${selectedIds.length} 道菜合并生成`;
        this.openMain(2, note);
      }
    } catch (error) {
      if (this.activePage) { this.syncFromDisk(); this.failure = error instanceof Error ? `${error.message}，已保留选菜` : '清单生成失败，已保留选菜，请重试'; }
    } finally {
      this.loading = false;
    }
  }

  onBackPress(): boolean {
    if (this.reviewingCompletion) { this.closeCookingReview(); return true; }
    if (this.detail) {
      if (this.detailFromRoute) { this.detailFromRoute = false; return false; }
      this.detail = undefined; this.view = this.detailReturnView; this.discovery = this.detailReturnDiscovery; return true;
    }
    if (this.reviewingShopping) { this.reviewingShopping = false; return true; }
    if (this.discovery) { this.discovery = this.discovery === 'results' ? 'ingredients' : ''; return true; }
    if (this.view === 'plan') { this.view = 'browse'; return true; }
    return false;
  }

  private back(): void {
    if (!this.onBackPress()) { this.getUIContext().getRouter().back(); }
  }

  private openMain(tab: number, notice: string = ''): void {
    AppStorage.setOrCreate<number>('v4OpenTab', tab);
    AppStorage.setOrCreate<string>('v4MealNotice', notice);
    AppStorage.setOrCreate<string>('v4FocusedMealId', this.plan.id);
    AppStorage.setOrCreate<string>('v3CurrentShoppingMealId', this.plan.id);
    if (tab === 2) { AppStorage.setOrCreate<boolean>('v3OpenShopping', true); }
    const router = this.getUIContext().getRouter();
    if (router.getStateByUrl('pages/Main').length) { router.back({ url: 'pages/Main' }); }
    else { router.replaceUrl({ url: 'pages/Main' }).catch((): void => { this.failure = '未能返回主界面，请点返回重试'; }); }
  }

  onPageHide(): void { this.activePage = false; clearTimeout(this.feedbackTimer); }

  private async refreshRecipes(): Promise<void> {
    if (!this.context || this.refreshing) { return; }
    this.refreshing = true;
    this.failedPhotos = [];
    try {
      await refreshCatalog(this.context, readAppPreferences(this.folder).serviceUrl, true);
      await this.reloadCatalog();
    } catch { this.failure = '刷新失败，保留已选菜与本机配方，可稍后重试'; }
    finally { this.refreshing = false; }
  }

  private photoKey(recipe: MealDetail): string {
    return `${this.catalogEndpoint}:${this.catalogVersion}:${recipe.id}:${recipe.localPhotoPath ?? ''}:${recipe.photoSha256 ?? ''}`;
  }
  private hasPhoto(recipe: MealDetail | undefined): boolean {
    if (!recipe?.cover) { return false; }
    return recipeImageSource(recipe) !== '' && !this.failedPhotos.includes(this.photoKey(recipe));
  }
  private badPhoto(recipe: MealDetail | undefined): void {
    if (recipe && !this.failedPhotos.includes(this.photoKey(recipe))) { this.failedPhotos = this.failedPhotos.concat(this.photoKey(recipe)); }
  }
  private matchesQuery(recipe: MealDetail): boolean {
    const query = this.query.trim().toLowerCase();
    return !query || recipe.name.toLowerCase().includes(query) ||
      recipe.ingredients.some((part: RecipeIngredient): boolean => part.name.toLowerCase().includes(query)) ||
      (recipe.extraIngredientNames ?? []).some((name: string): boolean => name.toLowerCase().includes(query));
  }
  private liveRecipes(): MealDetail[] {
    const result = this.offline.slice();
    for (const recipe of this.journal.local?.recipes ?? []) {
      if (!result.some((row: MealDetail): boolean => row.id === recipe.id)) { result.push(recipe); }
    }
    return result;
  }
  private browseRecipes(): MealDetail[] {
    return this.liveRecipes().filter((row: MealDetail): boolean => this.matchesQuery(row) &&
      (!this.onlyFavorites || this.favorites.includes(row.id)) && (this.filter !== 'quick' || row.timeMinutes <= 15) &&
      (this.filter !== 'easy' || row.difficulty === 'easy') && (this.filter !== 'breakfast' || row.mealSlots.includes('breakfast')))
      .sort((a: MealDetail, b: MealDetail): number => a.timeMinutes - b.timeMinutes || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  private featured(): MealDetail | undefined {
    if (this.query.trim() || this.filter !== 'all' || this.onlyFavorites || !this.catalogReady) { return undefined; }
    return suggestRecipes(this.journal, this.liveRecipes(), dayKey(new Date()), slotAt(new Date().getHours()))[0]?.recipe;
  }
  private listedRecipes(): MealDetail[] { return this.browseRecipes().filter((row: MealDetail): boolean => row.id !== this.featured()?.id); }
  private recipeMeta(recipe: MealDetail): string {
    return `约 ${recipe.timeMinutes} 分钟 · ${recipe.difficulty === 'easy' ? '新手' : recipe.difficulty === 'medium' ? '进阶' : '挑战'}`;
  }
  private showPlan(): void {
    if (this.phase === 'cook' || this.phase === 'done') { return; }
    this.failure = '';
    if (this.phase === 'list') { this.editSelection(); }
    if (this.failure) { return; }
    this.detail = undefined; this.detailFromRoute = false; this.discovery = ''; this.view = 'plan';
  }
  private addDetail(): void {
    const recipe = this.detail;
    if (!recipe || this.phase === 'cook' || this.phase === 'done') { return; }
    this.failure = '';
    if (!this.selectedIds.includes(recipe.id) && !this.selectable(recipe.id)) { this.failure = '这道菜已下架，仅供查看'; return; }
    if (this.phase === 'list') { this.editSelection(); }
    if (this.failure) { return; }
    if (!this.selectedIds.includes(recipe.id)) { this.chooseDish(recipe.id); }
    if (this.failure) { return; }
    this.portionsByDish = this.portionsByDish.filter((row: RecipeSelection): boolean => row.recipeId !== recipe.id)
      .concat({ recipeId: recipe.id, servings: this.detailServings });
    this.persist();
    if (!this.failure) { this.showPlan(); }
  }
  private removeDish(id: string): void {
    if (this.phase === 'cook' || this.phase === 'done') { return; }
    this.failure = '';
    if (this.phase === 'list') { this.editSelection(); }
    if (!this.failure && this.selectedIds.includes(id)) { this.chooseDish(id); }
  }
  private pickDate(): void {
    const today = dayKey(new Date());
    this.getUIContext().showDatePickerDialog({ start: new Date(today + 'T12:00:00'), end: new Date('2100-12-31T12:00:00'),
      selected: new Date((validDay(this.draftDay) ? this.draftDay : today) + 'T12:00:00'),
      onDateAccept: (date: Date): void => { this.draftDay = dayKey(date); this.setPlanDay(this.draftDay); } });
  }
  private portionIngredients(recipe: MealDetail, servings: number): RecipeIngredient[] {
    return recipe.ingredients.map((row: RecipeIngredient): RecipeIngredient => ({ name: row.name, unit: row.unit,
      quantity: Math.round(row.quantity * servings / recipe.servings * 100) / 100 }));
  }

  private missingRecipes(): string[] { return this.selectedIds.filter((id: string): boolean => !this.recipeById(id)); }
  private detailLocked(): boolean { return this.phase === 'cook' || this.phase === 'done'; }
  private stepRecipe(): MealDetail | undefined { return this.cards.length ? this.recipeById(this.locateStep(this.stepIndex).card.id) : undefined; }
  private nextAction(): string {
    if (this.stepIndex + 1 >= this.totalSteps()) { return '完成这餐'; }
    return this.locateStep(this.stepIndex + 1).localIndex === 0 ? '继续下一道' : '完成这步';
  }
  private planItemCount(): string {
    try {
      const selections = this.selectedIds.map((id: string): RecipeSelection => ({ recipeId: id, servings: this.servingsFor(id) }));
      return `${groceriesForServings(this.selectedSnapshots(), selections, this.groceryItems, this.boughtKeys).items.length} 项食材`;
    } catch { return '用量待核对'; }
  }
  private title(): string {
    if (this.detail) { return '菜谱'; }
    if (this.reviewingShopping) { return '核对清单'; }
    if (this.phase === 'cook') { return '烹饪中'; }
    if (this.phase === 'done') { return '本餐记录'; }
    if (this.discovery) { return '手边食材'; }
    return this.view === 'plan' ? '安排这餐' : '食谱';
  }

  @Builder
  icon(source: Resource, size: number = 20) {
    Image(source).width(size).height(size).accessibilityLevel('no')
  }

  @Builder
  photo(recipe: MealDetail, large: boolean = false) {
    if (this.hasPhoto(recipe)) {
      Image(recipeImageSource(recipe)).width(large ? '100%' : 66).height(large ? 180 : 66)
        .objectFit(ImageFit.Cover).borderRadius(large ? 12 : 10).onError((): void => { this.badPhoto(recipe); }).accessibilityLevel('no')
    } else {
      Column({ space: 4 }) {
        Text(recipe.category).fontSize(large ? 18 : 12).fontColor($r('app.color.v4_muted'))
        if (large) { Text('暂无菜品照片').fontSize(13).fontColor($r('app.color.v4_muted')) }
      }.width(large ? '100%' : 66).height(large ? 150 : 66).justifyContent(FlexAlign.Center)
        .backgroundColor($r('app.color.v4_warm')).borderRadius(large ? 12 : 10)
    }
  }

  @Builder
  primary(label: string, action: () => void, enabled: boolean = true) {
    Button(label, { type: ButtonType.Normal }).mealControl().width('100%').constraintSize({ minHeight: 50 })
      .padding(12).fontSize(17).fontWeight(FontWeight.Medium).borderRadius(12)
      .backgroundColor(enabled ? $r('app.color.v4_primary') : $r('app.color.v4_tint'))
      .fontColor(enabled ? $r('app.color.v4_on_primary') : $r('app.color.v4_muted')).enabled(enabled).opacity(1)
      .onClick(action)
  }

  @Builder
  footer(label: string, action: () => void, enabled: boolean = true) {
    Column() { this.primary(label, action, enabled) }.width('100%').padding({ left: 20, right: 20, top: 10, bottom: 14 })
      .backgroundColor($r('app.color.v4_bg'))
  }

  @Builder
  section(title: string, meta: string = '') {
    Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
      Text(title).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
      if (meta) { Text(meta).fontSize(13).fontColor($r('app.color.v4_muted')) }
    }.width('100%').constraintSize({ minHeight: 44 })
  }

  @Builder
  stepper(id: string, servings: number, detail: boolean = false) {
    Row() {
      Button({ type: ButtonType.Normal }) { this.icon($r('app.media.v4_minus'), 17) }
        .mealControl().width(44).padding(0).enabled((detail ? this.detailServings : servings) > 1 && !this.loading)
        .accessibilityText('减少份数').onClick((): void => {
          if (detail) { this.detailServings = Math.max(1, this.detailServings - 1); } else { this.setServings(id, -1); }
        })
      Text(`本餐 ${detail ? this.detailServings : servings} 人份`).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
        .constraintSize({ minWidth: 64 }).textAlign(TextAlign.Center)
      Button({ type: ButtonType.Normal }) { this.icon($r('app.media.v4_plus'), 17) }
        .mealControl().width(44).padding(0).enabled((detail ? this.detailServings : servings) < MAX_SELECTION_SERVINGS && !this.loading)
        .accessibilityText('增加份数').onClick((): void => {
          if (detail) { this.detailServings = Math.min(MAX_SELECTION_SERVINGS, this.detailServings + 1); } else { this.setServings(id, 1); }
        })
    }.backgroundColor($r('app.color.v4_warm')).borderRadius(10).flexShrink(0)
  }

  @Builder
  ingredients(recipe: MealDetail, servings: number) {
    ForEach(this.portionIngredients(recipe, servings), (item: RecipeIngredient) => {
      Row({ space: 12 }) {
        Text(item.name).fontSize(15).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        Text() {
          Span(item.quantity > 0 ? `${item.quantity}` : '<0.01').fontSize(18).fontWeight(FontWeight.Medium)
          Span(` ${item.unit}`).fontSize(14)
        }.fontColor($r('app.color.v4_ink')).textAlign(TextAlign.End).constraintSize({ maxWidth: '45%' })
      }.width('100%').constraintSize({ minHeight: 44 }).padding({ top: 11, bottom: 11 })
        .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
    }, (item: RecipeIngredient, index: number): string => `${recipe.id}:${index}:${servings}`)
    if (recipe.ingredientNotes?.length) {
      Column({ space: 7 }) {
        Text(`原方补充 · 基准 ${recipe.servings} 人份`).fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_muted'))
        ForEach(recipe.ingredientNotes, (note: string, index: number) => {
          Text(note).fontSize(14).fontColor($r('app.color.v4_muted')).width('100%')
        }, (note: string, index: number): string => `${recipe.id}:note:${index}`)
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 12, bottom: 12 })
    }
    if (recipe.extraIngredientNames?.length) {
      Text(`另需核对：${recipe.extraIngredientNames.join('、')}，用量见原方补充。`).fontSize(13)
        .fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 8, bottom: 8 })
    }
  }

  @Builder
  recipeRow(recipe: MealDetail, match: string = '', multiselect: boolean = false) {
    Row({ space: 4 }) {
      Button({ type: ButtonType.Normal }) {
        Row({ space: 12 }) {
          this.photo(recipe)
          Column({ space: 5 }) {
            Text(recipe.name).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
            Text(`${this.recipeMeta(recipe)}${this.isLegacyRecipe(recipe.id) ? ' · 已下架' : ''}${this.selectedIds.includes(recipe.id) ? ' · 已选' : ''}`)
              .fontSize(13).fontColor($r('app.color.v4_muted'))
            if (match) { Text(match).fontSize(13).fontColor($r('app.color.v4_success')) }
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          if (!multiselect) { this.icon($r('app.media.v4_right'), 17) }
        }.width('100%')
      }.mealControl().padding({ top: 13, bottom: 13, left: 0, right: 0 }).layoutWeight(1)
        .onClick((): void => { this.openDetail(recipe.id); })
      if (multiselect) {
        Button({ type: ButtonType.Normal }) {
          if (this.selectedIds.includes(recipe.id)) { this.icon($r('app.media.v4_selected'), 23) }
          else { this.icon($r('app.media.v4_plus'), 22) }
        }.mealControl().width(44).padding(0).enabled(!this.loading)
          .accessibilityText(`${this.selectedIds.includes(recipe.id) ? '移出' : '选择'}${recipe.name}`)
          .onClick((): void => { this.chooseDish(recipe.id); })
      }
    }.width('100%').constraintSize({ minHeight: 84 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
  }

  @Builder
  browsePage() {
    Scroll() {
      Column({ space: 0 }) {
        Row({ space: 9 }) {
          this.icon($r('app.media.v4_search'), 20)
          TextInput({ text: this.query, placeholder: '搜菜名、食材' }).layoutWeight(1).height(48).fontSize(15)
            .fontColor($r('app.color.v4_ink')).placeholderColor($r('app.color.v4_muted')).backgroundColor(Color.Transparent)
            .padding(0).onChange((value: string): void => { this.query = value; })
        }.width('100%').padding({ left: 12, right: 8 }).backgroundColor($r('app.color.v4_warm')).borderRadius(12).margin({ top: 8, bottom: 6 })
        Flex({ wrap: FlexWrap.Wrap }) {
          ForEach(['all', 'quick', 'easy', 'favorites'], (key: string, index: number) => {
            Button(['全部', '15 分钟内', '新手', '收藏'][index], { type: ButtonType.Normal }).mealControl()
              .fontColor((key === 'favorites' ? this.onlyFavorites : !this.onlyFavorites && this.filter === key) ? $r('app.color.v4_ink') : $r('app.color.v4_muted'))
              .borderRadius(0).border({ width: { bottom: (key === 'favorites' ? this.onlyFavorites : !this.onlyFavorites && this.filter === key) ? 2 : 0 }, color: $r('app.color.v4_accent') })
              .margin({ right: 8 }).onClick((): void => { this.onlyFavorites = key === 'favorites'; this.filter = key === 'favorites' ? 'all' : key; })
          }, (key: string): string => key)
        }.width('100%').border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
        Button(this.filter === 'breakfast' ? '早餐筛选 · 显示全部' : '早餐食谱', { type: ButtonType.Normal }).mealControl().fontSize(13)
          .padding({ left: 0, right: 0 }).onClick((): void => { this.filter = this.filter === 'breakfast' ? 'all' : 'breakfast'; this.onlyFavorites = false; })
        Button({ type: ButtonType.Normal }) {
          Row({ space: 8 }) {
            this.icon($r('app.media.v4_pantry'))
            Text('用手边食材找菜').fontSize(15).fontColor($r('app.color.v4_accent')).layoutWeight(1)
            this.icon($r('app.media.v4_right'), 17)
          }.width('100%')
        }.mealControl().width('100%').padding(0).onClick((): void => { this.discovery = 'ingredients'; })
        if (this.featured()) {
          Button({ type: ButtonType.Normal }) {
            Column({ space: 8 }) {
              this.photo(this.featured()!, true)
              Row({ space: 10 }) {
                Text(this.featured()!.name).fontSize(29).fontWeight(FontWeight.Normal).letterSpacing(0.6).fontColor($r('app.color.v4_ink')).layoutWeight(1)
                this.icon($r('app.media.v4_right'), 17)
              }.width('100%')
              Text(`${this.recipeMeta(this.featured()!)} · 原方 ${this.featured()!.servings} 人份`).fontSize(14).fontColor($r('app.color.v4_muted')).width('100%')
            }.width('100%')
          }.mealControl().width('100%').padding(0).margin({ top: 10, bottom: 16 }).onClick((): void => { this.openDetail(this.featured()!.id); })
        }
        this.section(this.featured() ? '再看看这些' : '食谱', `${this.browseRecipes().length} 道`)
        ForEach(this.listedRecipes(), (recipe: MealDetail) => { this.recipeRow(recipe, '', true) }, (recipe: MealDetail): string => `${recipe.id}:${this.catalogVersion}`)
        if (this.onlyFavorites) {
          ForEach(this.legacyFavoriteRecipes(), (recipe: MealDetail) => { this.recipeRow(recipe) }, (recipe: MealDetail): string => `${recipe.id}:legacy`)
        }
        if (!this.browseRecipes().length && (!this.onlyFavorites || !this.legacyFavoriteRecipes().length)) {
          Column({ space: 10 }) {
            Text(!this.catalogReady ? this.catalogError ? '菜谱暂时没读到，请重试' : '正在读取菜谱…' : this.onlyFavorites && !this.query ? '还没收藏食谱' : this.liveRecipes().length ? '没有匹配的食谱' : '当前没有在架菜谱').fontSize(20).fontColor($r('app.color.v4_ink'))
            Text(this.onlyFavorites ? '在详情中收藏喜欢的做法。' : '试试其他菜名、食材或筛选条件。').fontSize(15).fontColor($r('app.color.v4_muted'))
            Button('查看全部', { type: ButtonType.Normal }).mealControl().onClick((): void => { this.query = ''; this.filter = 'all'; this.onlyFavorites = false; })
          }.width('100%').padding({ top: 36, bottom: 36 })
        }
        Row({ space: 8 }) {
          Text(this.catalogStatus).fontSize(13).fontColor($r('app.color.v4_muted')).layoutWeight(1)
          Button({ type: ButtonType.Normal }) {
            Row({ space: 6 }) { this.icon($r('app.media.v4_refresh'), 17); Text('刷新').fontSize(14).fontColor($r('app.color.v4_accent')) }
          }.mealControl().enabled(!this.refreshing).onClick((): void => { this.refreshRecipes(); })
        }.width('100%').margin({ top: 8 })
        if (this.catalogError) { Text(this.catalogError).fontSize(14).fontColor($r('app.color.v4_seal')).width('100%') }
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, bottom: 20 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
    if (this.selectedIds.length) { this.footer(`安排这餐 · 已选 ${this.selectedIds.length} 道`, (): void => { this.showPlan(); }, !this.loading) }
  }

  @Builder
  detailPage(recipe: MealDetail) {
    Scroll() {
      Column({ space: 0 }) {
        this.photo(recipe, true)
        Text(recipe.name).fontSize(32).fontWeight(FontWeight.Normal).letterSpacing(0.6).fontColor($r('app.color.v4_ink')).margin({ top: 15, bottom: 6 })
        Text(`${this.recipeMeta(recipe)} · ${recipe.category}`).fontSize(14).fontColor($r('app.color.v4_muted'))
        if (this.selectedIds.includes(recipe.id) || this.isLegacyRecipe(recipe.id)) {
          Text(this.detailLocked() ? '本餐保存的配方，仅供核对。' : this.isLegacyRecipe(recipe.id) ? '历史已下架菜谱，仅供查看；已保存餐食可继续。' : '本餐按保存时的配方准备。')
            .fontSize(13).fontColor($r('app.color.v4_muted')).padding(12).width('100%').backgroundColor($r('app.color.v4_warm')).borderRadius(10).margin({ top: 12 })
        }
        Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween, alignItems: ItemAlign.Center }) {
          Text('食材用量').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
          if (!this.detailLocked() && (this.selectable(recipe.id) || this.selectedIds.includes(recipe.id))) { this.stepper(recipe.id, this.detailServings, true) }
          else { Text(`本餐 ${this.detailServings} 人份`).fontSize(15).fontColor($r('app.color.v4_muted')) }
        }.width('100%').margin({ top: 22 })
        Text(`原方份数 ${recipe.servings} 人份 · 本餐份数 ${this.detailServings} 人份 · 清单精确用量按本餐份数换算，范围与适量保留原文。`)
          .fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 9, bottom: 10 })
        this.ingredients(recipe, this.detailServings)
        this.section('做法', `${recipe.steps.length} 步`)
        Text(`以下为原方 ${recipe.servings} 人份做法，步骤原文中的数量未随份数改写。`).fontSize(13).fontColor($r('app.color.v4_muted')).margin({ bottom: 12 })
        ForEach(recipe.steps, (step: string, index: number) => {
          Row({ space: 12 }) {
            Text(`${index + 1}`).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_accent')).width(22)
            Text(step).fontSize(15).lineHeight('27fp').fontColor($r('app.color.v4_ink')).layoutWeight(1)
          }.width('100%').alignItems(VerticalAlign.Top).margin({ bottom: 13 })
        }, (step: string, index: number): string => `${recipe.id}:step:${index}`)
        Text(recipe.source).fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').padding({ top: 14 })
          .border({ width: { top: 1 }, color: $r('app.color.v4_rule') })
        if (recipe.sourceUrl) { Hyperlink(recipe.sourceUrl, '查看原方').color($r('app.color.v4_accent')).constraintSize({ minHeight: 44 }) }
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, top: 4, bottom: 20 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
    if (this.detailLocked()) {
      this.footer(this.phase === 'cook' ? '继续这餐' : '查看本餐记录', (): void => { this.detail = undefined; this.detailFromRoute = false; })
    } else if (this.selectable(recipe.id) || this.selectedIds.includes(recipe.id)) {
      Row({ space: 10 }) {
        if (this.selectedIds.includes(recipe.id)) {
          Button('移出这餐', { type: ButtonType.Normal }).mealControl().border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(12)
            .onClick((): void => { this.removeDish(recipe.id); if (!this.failure) { this.detailServings = recipe.servings; } })
        }
        Column() { this.primary(this.selectedIds.includes(recipe.id) ? '查看这餐' : '加入这餐', (): void => { this.addDetail(); }, !this.loading) }.layoutWeight(1)
      }.width('100%').padding({ left: 20, right: 20, top: 10, bottom: 14 })
    } else { this.footer('返回', (): void => { this.back(); }) }
  }

  @Builder
  planPage() {
    Scroll() {
      Column({ space: 0 }) {
        Text('安排这餐').fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink')).margin({ top: 15, bottom: 6 })
        Text('每道菜的份数可以分别调整。').fontSize(14).fontColor($r('app.color.v4_muted'))
        ForEach(this.portions(), (row: MealPortionView) => {
          Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
            Column({ space: 0 }) {
              Button(row.recipe.name, { type: ButtonType.Normal }).mealControl().fontSize(17).fontColor($r('app.color.v4_ink')).padding(0)
                .onClick((): void => { this.openDetail(row.recipe.id); })
              Button('移出这餐', { type: ButtonType.Normal }).mealControl().fontSize(13).padding(0).onClick((): void => { this.removeDish(row.recipe.id); })
            }.alignItems(HorizontalAlign.Start).constraintSize({ minWidth: 135 }).flexGrow(1)
            this.stepper(row.recipe.id, row.servings)
          }.width('100%').padding({ top: 18, bottom: 18 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
        }, (row: MealPortionView): string => `${row.recipe.id}:${row.servings}`)
        if (this.portions().length !== this.selectedIds.length) { Text('有菜谱资料缺失，请返回移除或刷新后重试。').fontSize(14).fontColor($r('app.color.v4_seal')) }
        ForEach(this.missingRecipes(), (id: string) => {
          Row() {
            Text('已保存菜谱资料缺失').fontSize(15).fontColor($r('app.color.v4_muted')).layoutWeight(1)
            Button('移出这餐', { type: ButtonType.Normal }).mealControl().onClick((): void => { this.removeDish(id); })
          }.width('100%')
        }, (id: string): string => id)
        if (!this.selectedIds.length) { Text('这餐还没选菜，先挑一道想吃的。').fontSize(16).fontColor($r('app.color.v4_muted')).padding({ top: 28, bottom: 28 }) }
        Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
          Text('安排日期').fontSize(16).fontColor($r('app.color.v4_ink'))
          Button(this.draftDay, { type: ButtonType.Normal }).mealControl().fontSize(15).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
            .onClick((): void => { this.pickDate(); })
        }.width('100%').margin({ top: 20, bottom: 20 })
        Button({ type: ButtonType.Normal }) {
          Row({ space: 8 }) { this.icon($r('app.media.v4_plus')); Text('再加一道').fontSize(15).fontColor($r('app.color.v4_accent')) }
        }.mealControl().padding(0).onClick((): void => { this.view = 'browse'; })
        Text(`${this.selectedIds.length} 道菜 · ${this.planItemCount()}\n相同名称与单位合并，按各自份数计算。`).fontSize(14).fontColor($r('app.color.v4_muted')).margin({ top: 14 })
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, bottom: 20 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
    this.footer(this.loading ? '正在生成清单…' : '生成采购清单', (): void => { this.generate(); }, !this.loading && this.selectedIds.length > 0)
  }

  @Builder
  discoveryPage() {
    Scroll() {
      Column({ space: 0 }) {
        if (this.discovery === 'ingredients') {
          Text('手边有什么？').fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink')).margin({ top: 15, bottom: 6 })
          Text('选已有食材，看看还差什么。').fontSize(14).fontColor($r('app.color.v4_muted'))
          Flex({ wrap: FlexWrap.Wrap }) {
            ForEach(availableIngredients(this.liveRecipes()).slice(0, this.moreIngredients ? undefined : 18), (name: string) => {
              Button(name, { type: ButtonType.Normal }).mealControl().padding({ top: 8, bottom: 8, left: 13, right: 13 })
                .backgroundColor(this.pantry.includes(name) ? $r('app.color.v4_check') : Color.Transparent)
                .fontColor(this.pantry.includes(name) ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
                .border({ width: 1, color: this.pantry.includes(name) ? $r('app.color.v4_check') : $r('app.color.v4_outline') })
                .borderRadius(10).margin({ right: 10, bottom: 10 }).accessibilityText(`${name}，${this.pantry.includes(name) ? '已选' : '未选'}`)
                .onClick((): void => { this.pantry = toggleKey(this.pantry, name); })
            }, (name: string): string => name)
          }.width('100%').margin({ top: 12, bottom: 8 })
          if (availableIngredients(this.liveRecipes()).length > 18) {
            Button(this.moreIngredients ? '收起其他食材' : '展开全部食材', { type: ButtonType.Normal }).mealControl().padding(0)
              .onClick((): void => { this.moreIngredients = !this.moreIngredients; })
          }
          this.section('可用时间')
          Flex({ wrap: FlexWrap.Wrap }) {
            ForEach([0, 10, 15], (limit: number) => {
              Button(limit ? `${limit} 分钟内` : '不限', { type: ButtonType.Normal }).mealControl()
                .padding({ top: 8, bottom: 8, left: 13, right: 13 }).margin({ right: 10, bottom: 10 })
                .backgroundColor(this.maxMinutes === limit ? $r('app.color.v4_check') : Color.Transparent)
                .fontColor(this.maxMinutes === limit ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
                .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
                .onClick((): void => { this.maxMinutes = limit; })
            }, (limit: number): string => String(limit))
          }.width('100%')
        } else {
          Text(`${this.pantry.join('、') || '未限定食材'} · ${this.maxMinutes ? this.maxMinutes + ' 分钟内' : '不限用时'}`)
            .fontSize(14).fontColor($r('app.color.v4_muted')).margin({ top: 12, bottom: 8 })
          this.section('匹配食谱', `${findRecipes(this.liveRecipes(), this.pantry, this.maxMinutes).length} 道`)
          ForEach(findRecipes(this.liveRecipes(), this.pantry, this.maxMinutes), (match: RecipeMatch) => {
            this.recipeRow(match.recipe, !this.pantry.length ? '查看所需食材' : match.missing.length ? `还缺 ${match.missing.length} 种 · ${match.missing.join('、')}` : '食材已齐')
          }, (match: RecipeMatch): string => `${match.recipe.id}:${this.catalogVersion}`)
          if (!findRecipes(this.liveRecipes(), this.pantry, this.maxMinutes).length) {
            Text('暂时没有合适的菜，放宽用时或再选几种食材。').fontSize(16).fontColor($r('app.color.v4_muted')).padding({ top: 28, bottom: 28 })
          }
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, bottom: 24 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
    this.footer(this.discovery === 'results' ? '调整食材与用时' : '查看匹配食谱', (): void => { this.discovery = this.discovery === 'results' ? 'ingredients' : 'results'; })
  }

  @Builder
  reviewRow(item: GroceryItem) {
    Row({ space: 14 }) {
      if (this.boughtKeys.includes(item.key)) { this.icon($r('app.media.v4_selected'), 23) }
      else { Row().width(23).height(23).border({ width: 1.6, color: $r('app.color.v4_outline') }).borderRadius(12) }
      Text(item.name).fontSize(this.boughtKeys.includes(item.key) ? 15 : 18).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        .decoration({ type: this.boughtKeys.includes(item.key) ? TextDecorationType.LineThrough : TextDecorationType.None })
      Text() { Span(`${item.quantity}`).fontSize(22).fontWeight(FontWeight.Medium); Span(` ${item.unit}`).fontSize(15) }
        .fontColor($r('app.color.v4_ink')).constraintSize({ maxWidth: '45%' }).textAlign(TextAlign.End)
    }.width('100%').constraintSize({ minHeight: this.boughtKeys.includes(item.key) ? 46 : 64 }).padding({ top: 9, bottom: 9 })
      .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') }).accessibilityText(`${item.name} ${item.quantity} ${item.unit}，仅供核对`)
  }

  @Builder
  shoppingReviewPage() {
    Scroll() {
      Column({ space: 0 }) {
        Text(`${this.planDay} · ${this.servingsText()}`).fontSize(14).fontColor($r('app.color.v4_muted')).margin({ top: 14, bottom: 14 })
        Text(`已买 ${this.boughtKeys.length} / ${this.groceryItems.length} · 仅供核对，保留原采购进度`).fontSize(15).fontColor($r('app.color.v4_ink'))
        ForEach(this.groceryItems.filter((item: GroceryItem): boolean => !this.boughtKeys.includes(item.key)), (item: GroceryItem) => { this.reviewRow(item) }, (item: GroceryItem): string => item.key)
        Button(`已买 ${this.boughtKeys.length} 项 · ${this.boughtOpen ? '收起' : '展开'}`, { type: ButtonType.Normal }).mealControl().width('100%')
          .onClick((): void => { this.boughtOpen = !this.boughtOpen; })
        if (this.boughtOpen) {
          ForEach(this.groceryItems.filter((item: GroceryItem): boolean => this.boughtKeys.includes(item.key)), (item: GroceryItem) => { this.reviewRow(item) }, (item: GroceryItem): string => item.key)
        }
        ForEach(this.shoppingIngredientNotes(), (note: string) => { Text(note).fontSize(14).fontColor($r('app.color.v4_muted')).width('100%').padding({ top: 10, bottom: 10 }) }, (note: string): string => note)
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, bottom: 20 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
    this.footer(this.phase === 'cook' ? '回到当前步骤' : '返回本餐', (): void => { this.reviewingShopping = false; })
  }

  @Builder
  cookPage() {
    Scroll(this.stepScroller) {
      Column({ space: 0 }) {
        Text(this.locateStep(this.stepIndex).card.name).fontSize(30).fontWeight(FontWeight.Normal).letterSpacing(0.6)
          .fontColor($r('app.color.v4_ink')).margin({ top: 12, bottom: 5 })
        Text(`${this.cards.length > 1 ? `第 ${this.cards.findIndex((card: CookingCard): boolean => card.id === this.locateStep(this.stepIndex).card.id) + 1} 道 / 共 ${this.cards.length} 道 · ` : ''}${this.cookMeta()}`)
          .fontSize(14).fontColor($r('app.color.v4_muted')).width('100%').padding({ bottom: 18 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
        Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center, justifyContent: FlexAlign.SpaceBetween }) {
          Text(this.dishProgress()).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
          Text(`整餐 ${this.stepIndex + 1} / ${this.totalSteps()}`).fontSize(13).fontColor($r('app.color.v4_muted'))
        }.width('100%').constraintSize({ minHeight: 44 })
        Row({ space: 5 }) {
          ForEach(this.locateStep(this.stepIndex).card.steps, (step: string, index: number) => {
            Column().layoutWeight(1).height(3).borderRadius(2).backgroundColor(index <= this.locateStep(this.stepIndex).localIndex ? $r('app.color.v4_check') : $r('app.color.v4_rule'))
          }, (step: string, index: number): string => `${this.locateStep(this.stepIndex).card.id}:${index}:${this.stepIndex}`)
        }.width('100%').margin({ top: 8 })
        if (this.stepRecipe()) {
          Text(`做法保留原方 ${this.stepRecipe()!.servings} 人份文字；当前 ${this.servedByRecipe(this.stepRecipe()!.id)} 人份，精确用量见配料，范围与适量请按原文核对。`)
            .fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 14 })
        }
        Text(this.stepText(this.stepIndex)).fontSize(26).lineHeight('45fp').fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
          .width('100%').margin({ top: 28, bottom: 32 })
        Column({ space: 7 }) {
          Text(this.stepIndex + 1 < this.totalSteps() ? this.nextCaption() : '最后一步').fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
          Text(this.stepIndex + 1 < this.totalSteps() ? this.stepText(this.stepIndex + 1) : '做好后点「完成这餐」，记下本次自炊。')
            .fontSize(14).lineHeight('25fp').fontColor($r('app.color.v4_muted')).width('100%')
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 18, bottom: 16 }).border({ width: { top: 1 }, color: $r('app.color.v4_rule') })
        Button({ type: ButtonType.Normal }) {
          Row() {
            Text('查看本菜配料').fontSize(15).fontColor($r('app.color.v4_accent')).layoutWeight(1)
            Image($r('app.media.v4_down')).width(17).height(17).rotate({ angle: this.ingredientsOpen ? 180 : 0 })
          }.width('100%')
        }.mealControl().width('100%').padding({ left: 0, right: 0 }).constraintSize({ minHeight: 52 })
          .border({ width: { top: 1 }, color: $r('app.color.v4_rule') }).onClick((): void => { this.ingredientsOpen = !this.ingredientsOpen; })
        if (this.ingredientsOpen) {
          if (this.stepRecipe()) {
            this.ingredients(this.stepRecipe()!, this.servedByRecipe(this.stepRecipe()!.id))
            Text(this.stepRecipe()!.source).fontSize(13).fontColor($r('app.color.v4_muted')).width('100%')
            if (this.stepRecipe()!.sourceUrl) { Hyperlink(this.stepRecipe()!.sourceUrl!, '查看原方').color($r('app.color.v4_accent')).constraintSize({ minHeight: 44 }) }
          }
          else { Text(this.cookIngredients()).fontSize(14).fontColor($r('app.color.v4_muted')) }
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, bottom: 20 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
    Text('已记住进度，可返回后继续').fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').textAlign(TextAlign.Center).padding({ left: 20, right: 20, bottom: 7 })
    Row({ space: 16 }) {
      Button('上一步', { type: ButtonType.Normal }).mealControl().constraintSize({ minWidth: 72 }).enabled(!this.loading && this.stepIndex > 0)
        .onClick((): void => { this.commitStep(-1); })
      Column() {
        Button(this.nextAction(), { type: ButtonType.Normal }).mealControl().width('100%').constraintSize({ minHeight: 50 })
          .padding(12).fontSize(17).fontWeight(FontWeight.Medium).borderRadius(12)
          .backgroundColor(!this.loading ? $r('app.color.v4_primary') : $r('app.color.v4_tint'))
          .fontColor(!this.loading ? $r('app.color.v4_on_primary') : $r('app.color.v4_muted')).enabled(!this.loading).opacity(1)
          .onClick((): void => { if (this.stepIndex + 1 < this.totalSteps()) { this.commitStep(1); } else { this.finishCooking(); } })
      }.layoutWeight(1)
    }.width('100%').padding({ left: 20, right: 20, top: 12, bottom: 14 })
  }

  @Builder
  donePage() {
    Scroll() {
      Column({ space: 12 }) {
        this.icon($r('app.media.v4_selected'), 48)
        Text('这餐做好了').fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink'))
        Text(`${this.planDay} · 自炊已记录`).fontSize(15).fontColor($r('app.color.v4_muted'))
        if (this.selectedIds.length && this.recipeById(this.selectedIds[0])) { this.photo(this.recipeById(this.selectedIds[0])!, true) }
        ForEach(this.cards, (card: CookingCard) => {
          Text(`${card.name} · 本餐 ${this.servingsLabel(card.id)}`).fontSize(18).fontColor($r('app.color.v4_ink')).width('100%').textAlign(TextAlign.Center)
        }, (card: CookingCard): string => card.id)
        Text(`完成 ${this.selectedIds.length} 道菜，本餐记录 1 次。`).fontSize(13).fontColor($r('app.color.v4_muted'))
        Text(cookingReviewSummary(this.savedCookingReview())).fontSize(15).fontColor($r('app.color.v4_ink')).width('100%')
          .textAlign(TextAlign.Center).padding({ top: 12, bottom: 8 })
        if (this.reviewingCompletion) {
          CookingReviewFields({ minutesText: this.reviewMinutesText, rating: this.reviewRating, editingEnabled: !this.loading,
            onMinutesChange: (value: string): void => { this.reviewMinutesText = value; },
            onRatingChange: (value: number): void => { this.reviewRating = value; } })
          Row({ space: 8 }) {
            Button('跳过回顾', { type: ButtonType.Normal }).mealControl().layoutWeight(1).enabled(!this.loading)
              .onClick((): void => { this.closeCookingReview(); })
            Button('保存回顾', { type: ButtonType.Normal }).mealControl().layoutWeight(1).enabled(!this.loading)
              .backgroundColor($r('app.color.v4_primary')).fontColor($r('app.color.v4_on_primary'))
              .onClick((): void => { this.saveCookingReview(); })
          }.width('100%').margin({ top: 18 })
        } else {
          Button('补录 / 修改回顾', { type: ButtonType.Normal }).mealControl().width('100%')
            .margin({ top: 12 }).onClick((): void => { this.openCookingReview(); })
        }
        Button('另选新餐', { type: ButtonType.Normal }).mealControl().onClick((): void => { this.routeMealSlot = ''; this.reviewRecordId = ''; this.failure = ''; this.resetMeal(); this.loadRecipes(); })
      }.width('100%').padding({ left: 20, right: 20, top: 35, bottom: 20 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
    this.footer('回到今日', (): void => { this.openMain(0); })
  }

  build() {
    Column({ space: 0 }) {
      Row({ space: 8 }) {
        Button({ type: ButtonType.Normal }) { this.icon($r('app.media.v4_back'), 22) }.mealControl().width(44).padding(0)
          .accessibilityText('返回').onClick((): void => { this.back(); })
        Text(this.title()).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        if (this.detail) {
          Button({ type: ButtonType.Normal }) { this.icon(this.favorites.includes(this.detail!.id) ? $r('app.media.v4_bookmark_selected') : $r('app.media.v4_bookmark'), 22) }
            .mealControl().width(44).padding(0).accessibilityText(this.favorites.includes(this.detail!.id) ? '取消收藏' : '收藏菜谱')
            .onClick((): void => { this.toggleFavorite(); })
        } else if (this.phase === 'cook' && !this.reviewingShopping) {
          Button('核对清单', { type: ButtonType.Normal }).mealControl().fontSize(14).padding(0).onClick((): void => { this.reviewingShopping = true; })
        }
      }.width('100%').constraintSize({ minHeight: 56 }).padding({ left: 10, right: 20 })
      if (this.failure) {
        Row({ space: 8 }) {
          Text(this.failure).fontSize(14).fontColor($r('app.color.v4_seal')).layoutWeight(1)
          if (this.phase === 'cook' || this.phase === 'done') {
            Button('重新核对', { type: ButtonType.Normal }).mealControl().fontSize(13).enabled(!this.loading).onClick((): void => { this.syncFromDisk(); })
          } else {
            Button('重试读取', { type: ButtonType.Normal }).mealControl().fontSize(13).enabled(!this.loading).onClick((): void => { this.loadRecipes(); })
          }
        }.width('100%').padding({ left: 20, right: 20, top: 6, bottom: 6 }).backgroundColor($r('app.color.v4_tint'))
      }
      if (this.feedback && this.phase !== 'cook') { Text(this.feedback).fontSize(14).fontColor($r('app.color.v4_ink')).width('100%').padding({ left: 20, right: 20, top: 8, bottom: 8 }).backgroundColor($r('app.color.v4_tint')) }
      if (this.detail) { this.detailPage(this.detail!) }
      else if (this.reviewingShopping && (this.phase === 'cook' || this.phase === 'done')) { this.shoppingReviewPage() }
      else if (this.phase === 'cook' && this.cards.length) { this.cookPage() }
      else if (this.phase === 'done') { this.donePage() }
      else if (this.discovery) { this.discoveryPage() }
      else if (this.view === 'plan') { this.planPage() }
      else if (this.phase === 'list') {
        Column({ space: 12 }) {
          Text('这餐的采购清单已保存').fontSize(20).fontColor($r('app.color.v4_ink'))
          Text(this.servingsText()).fontSize(15).fontColor($r('app.color.v4_muted'))
          Button('调整选菜与份数', { type: ButtonType.Normal }).mealControl().onClick((): void => { this.showPlan(); })
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center).padding(20)
        this.footer('查看采购清单', (): void => { this.openMain(2); })
      } else { this.browsePage() }
    }.width('100%').height('100%').backgroundColor($r('app.color.v4_bg'))
  }

  private toggleFavorite(): void {
    if (!this.detail) { return; }
    const id = this.detail.id;
    try {
      this.journal = updateJournal(this.folder, (journal: Journal): void => { journal.favorites = toggleKey(journal.favorites, id); });
      this.favorites = this.journal.favorites;
    } catch { this.failure = '收藏保存失败，请重试'; }
  }


}
