import { Warm } from '../data/WarmTheme';
import { common } from '@kit.AbilityKit';
import { bundledRecipes, MealDetail } from '../data/Catalog';
import { loadJournal, saveJournal } from '../data/JournalFile';
import { Journal, MealPlan, CookingCard, newJournal, dayKey, newMeal } from '../model/Journal';
import { MealRecipe, RecipeIngredient } from '../data/Recipes';
import { fromService, generateGroceries, GroceryItem, toggleKey } from '../model/ShoppingList';
import { availableIngredients, findRecipes, RecipeMatch } from '../model/RecipeDiscovery';
import { fetchDetail, fetchRecipes, fetchShoppingList } from '../data/MealService';

interface MealRoute { mealId: string; intent?: string; }
interface MealStepPosition { card: CookingCard; localIndex: number; }
interface RecipeResultsView { matches: RecipeMatch[]; }

@Component
struct MealChoiceRow {
  @Prop title: string = '';
  @Prop detail: string = '';
  @Prop statusText: string = '';
  @Prop active: boolean = false;
  onToggle: () => void = () => {};

  build() {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 12 }) {
        Column({ space: 4 }) {
          Text(this.title).fontColor(Warm.ink).fontSize(18).fontWeight(FontWeight.Medium)
          Text(this.detail).fontSize(14).fontColor(Warm.muted)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        Text(this.statusText).fontSize(16)
          .fontColor(this.active ? Warm.action : Warm.muted)
      }
      .padding(16)
      .width('100%')
    }
    .width('100%')
    .height('auto')
    .borderRadius(12)
    .backgroundColor(Warm.surface)
    .accessibilityText(`${this.title}，${this.detail}，${this.statusText}`)
    .onClick(this.onToggle)
  }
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
  @State loading: boolean = false;
  @State failure: string = '';
  @State detail: MealDetail | undefined = undefined;
  @State phase: string = 'pick';
  @State cards: CookingCard[] = [];
  @State stepIndex: number = 0;
  @State favorites: string[] = [];
  @State onlyFavorites: boolean = false;
  @State discovery: string = '';
  @State pantry: string[] = [];
  @State maxMinutes: number = 0;
  @State reviewingShopping: boolean = false;
  @State increaseNames: string[] = [];
  private detailId: string = '';
  private journal: Journal = newJournal();
  private plan: MealPlan = newMeal(dayKey(new Date()));
  private offline: MealDetail[] = [];
  private folder: string = '';
  private servicePort: number = AppStorage.get<number>('mealServicePort') ?? 0;
  private activePage: boolean = true;
  private feedbackTimer: number = -1;

  aboutToAppear(): void {
    this.activePage = true;
    const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.folder = ctx.filesDir;
    try {
      this.offline = bundledRecipes(ctx.resourceManager);
      this.journal = loadJournal(this.folder);
      this.favorites = this.journal.favorites;
      const params = this.getUIContext().getRouter().getParams() as MealRoute;
      const saved = this.journal.meals.find((m: MealPlan): boolean => m.id === params?.mealId);
      if (saved) {
        this.plan = saved; this.selectedIds = saved.selected; this.groceryItems = saved.items; this.boughtKeys = saved.bought;
        this.phase = saved.phase; this.showingList = saved.phase === 'list'; this.cards = saved.cards; this.stepIndex = saved.step;
      }
      this.enterMeal(params?.intent ?? '');
    } catch { this.failure = '无法读取餐食资料'; }
  }

  private async enterMeal(intent: string): Promise<void> {
    if (this.phase === 'cook' || this.phase === 'done') {
      this.reviewingShopping = intent === 'shopping';
      if (this.phase === 'done' && intent === 'recipe' && this.selectedIds.length) { await this.openDetail(this.selectedIds[0]); }
      return;
    }
    await this.loadRecipes();
    if (!this.activePage || !this.recipes.length) { return; }
    if (intent === 'recipe') {
      const id = this.selectedIds[0] ?? this.recipes[0].id;
      await this.openDetail(id);
    } else if (intent === 'shopping' && this.selectedIds.length && !this.showingList) {
      await this.generate();
    } else if (intent === 'select' && this.showingList) { this.editSelection(); }
  }
  private async loadRecipes(): Promise<void> {
    if (this.loading) { return; }
    this.failure = '';
    this.loading = true;
    try {
      const data = this.servicePort > 0 ? await fetchRecipes(this.servicePort) : this.offline;
      if (this.activePage) { this.recipes = data; }
    } catch {
      if (this.activePage) { this.failure = '菜谱加载失败，请检查服务后重试'; }
    } finally {
      if (this.activePage) { this.loading = false; }
    }
  }

  private persist(): void {
    const next: MealPlan = { id:this.plan.id, day:this.plan.day, selected:this.selectedIds, items:this.groceryItems,
      bought:this.boughtKeys, cards:this.cards, step:this.stepIndex, phase:this.phase };
    const meals = this.journal.meals.filter((m: MealPlan): boolean => m.id !== next.id);
    if (next.selected.length || next.phase !== 'pick') { meals.push(next); }
    const updated: Journal = { version:this.journal.version, entries:this.journal.entries, meals:meals, favorites:this.favorites, plans:this.journal.plans };
    try { saveJournal(this.folder,updated); this.journal=updated; } catch { this.failure='未能保存餐食更改'; }
  }
  private chooseDish(id: string): void {
    this.selectedIds = toggleKey(this.selectedIds,id); this.failure=''; this.persist();
  }
  private async lookup(id: string): Promise<MealDetail> {
    if (this.servicePort > 0) { return fetchDetail(this.servicePort,id); }
    const match = this.offline.find((d: MealDetail): boolean => d.id === id);
    if (!match) { throw new Error('找不到菜谱'); } return match;
  }
  private async openDetail(id: string): Promise<void> {
    this.loading=true; this.failure=''; this.detailId=id;
    try { this.detail=await this.lookup(id); } catch { this.failure='详情加载失败，请重试'; } finally { this.loading=false; }
  }
  private async startCooking(): Promise<void> {
    if (this.loading || !this.groceryItems.length || this.boughtKeys.length !== this.groceryItems.length) { return; }
    this.loading=true; this.failure='';
    try {
      const next: CookingCard[]=[];
      for (const id of this.selectedIds) {
        const recipe=await this.lookup(id);
        next.push({id:id,name:recipe.name,steps:recipe.steps});
      }
      if (this.activePage) { this.cards=next; this.phase='cook'; this.stepIndex=0; this.persist(); }
    } catch { this.failure='步骤加载失败，请重试开始做菜'; } finally { this.loading=false; }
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
    const recipe = this.offline.find((r: MealDetail): boolean => r.id === this.locateStep(this.stepIndex).card.id);
    return recipe ? `${recipe.servings} 人份 · ${recipe.timeMinutes} 分钟` : this.plan.day;
  }
  private cookIngredients(): string {
    const recipe = this.offline.find((r: MealDetail): boolean => r.id === this.locateStep(this.stepIndex).card.id);
    return recipe ? this.recipeSummary(recipe) : this.groceryItems.map((i: GroceryItem): string => `${i.name} ${i.quantity} ${i.unit}`).join('、');
  }
  private notify(text: string): void {
    clearTimeout(this.feedbackTimer);
    this.feedback = text;
    this.feedbackTimer = setTimeout(() => { this.feedback = ''; }, 1800);
  }

  aboutToDisappear(): void {
    this.activePage = false;
    clearTimeout(this.feedbackTimer);
  }

  private editSelection(): void {
    clearTimeout(this.feedbackTimer);
    this.feedback = '';
    this.showingList = false; this.phase='pick'; this.persist();
  }

  private async generate(): Promise<void> {
    if (this.loading) { return; }
    if (this.selectedIds.length === 0) {
      this.notify('先选一道菜，再生成清单');
      return;
    }
    this.failure = '';
    this.loading = true;
    try {
      const list = this.servicePort > 0 ? fromService(await fetchShoppingList(this.servicePort, this.selectedIds),
        this.recipes, this.selectedIds, this.groceryItems, this.boughtKeys) :
        generateGroceries(this.recipes, this.selectedIds, this.groceryItems, this.boughtKeys);
      if (!this.activePage) { return; }
      this.groceryItems = list.items; this.increaseNames = list.increasedNames;
      this.boughtKeys = list.boughtKeys;
      this.showingList = true; this.phase='list'; this.persist();
      this.notify(list.increasedNames.length > 0 ?
        `${list.increasedNames.join('、')}用量增加，已改回未买` : `已按 ${this.selectedIds.length} 道菜合并生成`);
    } catch {
      if (this.activePage) { this.failure = '清单生成失败，已保留选菜，请重试'; }
    } finally {
      if (this.activePage) { this.loading = false; }
    }
  }

  onBackPress(): boolean {
    if (this.detail) { this.detail=undefined; return true; }
    if (this.discovery) { this.discovery = this.discovery === 'results' ? 'ingredients' : ''; return true; }
    if (this.phase === 'cook' || this.phase === 'done') { return false; }
    if (this.showingList) {
      this.editSelection();
      return true;
    }
    return false;
  }

  private recipeSummary(recipe: MealRecipe): string {
    return recipe.ingredients.map((part: RecipeIngredient): string => `${part.name} ${part.quantity} ${part.unit}`).join('、');
  }

  @Builder
  discoveryResults($$: RecipeResultsView) {
    Text(`${this.maxMinutes ? this.maxMinutes + ' 分钟内' : '不限用时'} · ${$$.matches.length} 道菜`).fontColor(Warm.muted)
    Text(this.pantry.length ? this.pantry.join('、') : '全部食材').fontColor(Warm.muted)
    if ($$.matches.length === 0) {
      Text('这些条件下没有匹配的菜谱').fontSize(18).fontColor(Warm.ink)
    }
    ForEach($$.matches, (match: RecipeMatch) => {
      Button({type: ButtonType.Normal}) {
        Column({space: 6}) {
          Row({space: 8}) {
            Text(match.recipe.name).fontSize(19).fontWeight(FontWeight.Medium).fontColor(Warm.ink).layoutWeight(1)
            Text(`${match.recipe.timeMinutes} 分钟　›`).fontSize(14).fontColor(Warm.muted)
          }.width('100%')
          Text(!this.pantry.length ? '查看配料' : match.missing.length ? `缺 ${match.missing.join('、')}` : '✓ 食材已齐')
            .fontSize(15).fontColor(Warm.action)
        }.width('100%').alignItems(HorizontalAlign.Start).padding(14)
      }.width('100%').height('auto').borderRadius(14).backgroundColor(Warm.surface)
        .id(`match-${match.recipe.id}`).onClick(() => { this.detail = match.recipe; })
    }, (match: RecipeMatch): string => JSON.stringify([match.recipe.id, match.missing.join('、'), this.pantry.length.toString()]))
  }

  @Builder
  discoveryPage() {
    Text(this.discovery === 'results' ? '匹配结果' : '手边有什么？').fontSize(31).fontWeight(FontWeight.Bold).fontColor(Warm.ink)
    Scroll() {
      Column({space: 16}) {
        if (this.discovery === 'ingredients') {
          Text('已有食材').fontSize(17).fontColor(Warm.muted)
          Flex({wrap: FlexWrap.Wrap}) {
            ForEach(availableIngredients(this.offline), (name: string) => {
              Button(`${this.pantry.includes(name) ? '✓ ' : ''}${name}`).height(44).borderRadius(12).margin(3)
                .backgroundColor(this.pantry.includes(name) ? Warm.action : Warm.surface)
                .fontColor(this.pantry.includes(name) ? Warm.onAction : Warm.ink)
                .onClick(() => { this.pantry = toggleKey(this.pantry, name); })
            }, (name: string): string => name)
          }.width('100%')
          Text('可用时间').fontSize(17).fontColor(Warm.muted)
          Flex({wrap: FlexWrap.Wrap}) {
            ForEach([0, 10, 15], (limit: number) => {
              Button(limit ? `${limit} 分钟内` : '不限').height(44).borderRadius(12).margin(3)
                .backgroundColor(this.maxMinutes === limit ? Warm.action : Warm.surface)
                .fontColor(this.maxMinutes === limit ? Warm.onAction : Warm.ink).onClick(() => { this.maxMinutes = limit; })
            }, (limit: number): string => String(limit))
          }.width('100%')
        } else {
          this.discoveryResults({matches: findRecipes(this.offline, this.pantry, this.maxMinutes)})
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.width('100%').layoutWeight(1).align(Alignment.Top)
    Button(this.discovery === 'results' ? '调整食材或用时' : '查看匹配菜谱').height(46).width('100%')
      .borderRadius(14).backgroundColor(Warm.action).fontColor(Warm.onAction)
      .onClick(() => { this.discovery = this.discovery === 'results' ? 'ingredients' : 'results'; })
  }

  @Builder
  pickRows() {
    ForEach(this.recipes.filter((r: MealRecipe): boolean => !this.onlyFavorites || this.favorites.includes(r.id)), (recipe: MealRecipe) => {
      MealChoiceRow({ title: recipe.name, detail: this.recipeSummary(recipe),
        active: this.selectedIds.includes(recipe.id),
        statusText: this.selectedIds.includes(recipe.id) ? '已选' : '未选',
        onToggle: () => { this.chooseDish(recipe.id); } })
        .id(`dish-${recipe.id}`)
      Button('查看' + recipe.name + '详情',{type:ButtonType.Normal}).height(44).fontColor(Warm.action).backgroundColor(Color.Transparent).id(`detail-${recipe.id}`).onClick(() => { this.openDetail(recipe.id); })
    }, (recipe: MealRecipe): string => recipe.id)
  }

  @Builder
  listGroup(bought: boolean) {
    ForEach(this.groceryItems.filter((i: GroceryItem): boolean => this.boughtKeys.includes(i.key) === bought), (item: GroceryItem) => {
      MealChoiceRow({ title: `${item.name}  ${item.quantity} ${item.unit}`, detail: this.increaseNames.includes(item.name) && !bought ? '用量增加，请补买' : item.sources.join('、'),
        active: this.boughtKeys.includes(item.key),
        statusText: this.boughtKeys.includes(item.key) ? '✓ 已买' : '未买',
        onToggle: () => { if (this.reviewingShopping) { return; } this.boughtKeys = toggleKey(this.boughtKeys, item.key); this.persist(); } })
        .id(`grocery-${item.name}-${item.unit}`).enabled(!this.reviewingShopping)
    }, (item: GroceryItem): string => item.key)
  }

  @Builder
  shoppingRows() {
    Text(`待买 · ${this.groceryItems.length - this.boughtKeys.length} 项`).fontColor(Warm.action).fontWeight(FontWeight.Medium)
    this.listGroup(false)
    if (this.boughtKeys.length > 0) {
      Divider().color(Warm.line)
      Text(`已买 · ${this.boughtKeys.length} 项`).fontColor(Warm.muted)
      this.listGroup(true)
    }
  }
  @Builder
  cookPage() {
    Text(this.locateStep(this.stepIndex).card.name).fontSize(31).fontWeight(FontWeight.Bold).fontColor(Warm.ink)
    Text(this.cookMeta()).fontSize(14).fontColor(Warm.muted)
    Scroll() {
      Column({space:16}) {
        Divider().color(Warm.line)
        Text(`配料　${this.cookIngredients()}`).fontSize(15).fontColor(Warm.muted)
        Column({space:16}) {
          Text(this.dishProgress()).fontSize(16).fontColor(Warm.action).fontWeight(FontWeight.Medium)
          if (this.cards.length > 1) {
            Text(`整餐第 ${this.stepIndex + 1} / ${this.totalSteps()} 步`).fontSize(14).fontColor(Warm.muted)
          }
          Image($r('app.media.meal_pan')).width('100%').height(112).objectFit(ImageFit.Contain).accessibilityLevel('no')
          Text(this.stepText(this.stepIndex)).fontSize(23).fontColor(Warm.ink).fontWeight(FontWeight.Medium)
        }.width('100%').alignItems(HorizontalAlign.Start).padding(20).backgroundColor(Warm.hero).borderRadius(24)
        if (this.stepIndex+1 < this.totalSteps()) {
          Text(this.nextCaption()).fontSize(14).fontColor(Warm.muted)
          Text(this.stepText(this.stepIndex+1)).fontSize(17).fontColor(Warm.ink)
        }
        if (this.stepIndex > 0) {
          Button('上一步').height(44).backgroundColor(Color.Transparent).fontColor(Warm.action)
            .onClick(() => { this.stepIndex--; this.persist(); })
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.width('100%').layoutWeight(1).align(Alignment.Top)
    Button(this.stepIndex+1 < this.totalSteps() ? '完成这步，继续' : '完成这餐',{type:ButtonType.Normal})
      .id('next-step').width('100%').height(46).borderRadius(14).backgroundColor(Warm.action).fontColor(Warm.onAction)
      .onClick(() => {
        if (this.stepIndex+1 < this.totalSteps()) { this.stepIndex++; } else { this.phase='done'; }
        this.persist();
      })
  }
  build() {
    Column({ space: 12 }) {
      Button(this.discovery ? (this.detail ? '‹　匹配结果' : this.discovery === 'results' ? '‹　选食材' : '‹　选菜') : '‹　今天', {type:ButtonType.Normal})
        .height(44).backgroundColor(Color.Transparent).fontColor(Warm.action).id('back-today').onClick(() => {
          if (this.discovery) { this.onBackPress(); } else { this.getUIContext().getRouter().back(); }
        })
      if (this.detail) {
        Text(this.detail.name).fontSize(31).fontWeight(FontWeight.Bold).fontColor(Warm.ink)
        Text(`${this.detail.servings} 人份 · ${this.detail.timeMinutes} 分钟`)
        Scroll() {
          Column({space:10}) {
            Text(this.recipeSummary(this.detail))
            ForEach(this.detail.steps,(s:string,i:number) => { Text(`${i+1}. ${s}`).width('100%') },(s:string):string => s)
          }.width('100%')
        }.layoutWeight(1).align(Alignment.Top)
        Button(this.favorites.includes(this.detail.id) ? '取消收藏' : '收藏菜谱',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).id('favorite').onClick(() => {
          if (this.detail) { this.favorites=toggleKey(this.favorites,this.detail.id); this.persist(); }
        })
        if (this.phase !== 'done') {
        Button(this.selectedIds.includes(this.detail.id) ? '移出今日餐食' : '加入今日餐食',{type:ButtonType.Normal}).width('100%').height(44).borderRadius(14).backgroundColor(Warm.action).fontColor(Warm.onAction).id('add-to-meal').onClick(() => {
          if (this.detail) { this.chooseDish(this.detail.id); this.detail=undefined; this.discovery=''; this.editSelection(); }
        })
        }
        Button(this.phase === 'done' ? '查看完成记录' : this.discovery ? '返回匹配结果' : '返回选菜',{type:ButtonType.Normal}).height(44).backgroundColor(Color.Transparent).fontColor(Warm.action).onClick(() => { this.detail=undefined; })
      } else if (this.discovery) {
        this.discoveryPage()
      } else if (this.reviewingShopping) {
        Text('采购清单').fontSize(31).fontWeight(FontWeight.Bold).fontColor(Warm.ink)
        Scroll() { Column({space:10}) { this.shoppingRows() }.width('100%').alignItems(HorizontalAlign.Start) }.layoutWeight(1).align(Alignment.Top)
      } else if (this.phase === 'cook') {
        this.cookPage()
      } else if (this.phase === 'done') {
        Text('这餐已完成').fontSize(31).fontColor(Warm.ink).fontWeight(FontWeight.Bold)
        Text(this.cards.map((c: CookingCard): string => c.name).join('、')).fontColor(Warm.muted)
      } else {
      Text(this.showingList ? '采购清单' : '今天吃什么')
        .fontSize(31).fontWeight(FontWeight.Bold).fontColor(Warm.ink)
      if (this.servicePort === 0) {
        Text('离线菜谱').fontSize(14).fontColor(Warm.muted)
      }
      Text(this.showingList ? `${this.selectedIds.length} 道菜 · 一人份` :
        (this.selectedIds.length > 0 ? `一人份 · 已选 ${this.selectedIds.length} 道` : '一人份 · 未选择'))
        .fontSize(16).fontColor(Warm.muted)
      if (this.showingList) {
        Text(`已买 ${this.boughtKeys.length} / ${this.groceryItems.length}`).fontSize(18).id('progress')
      }
      if (!this.showingList) {
        Row({space:8}) {
          Button('按食材找',{type:ButtonType.Normal}).height(44).backgroundColor(Warm.hero).fontColor(Warm.action).borderRadius(14)
            .id('discover-recipes').onClick(() => { this.discovery = 'ingredients'; })
          Button(this.onlyFavorites ? '查看全部菜谱' : '只看收藏',{type:ButtonType.Normal}).height(44).backgroundColor(Warm.surface).fontColor(Warm.action).borderRadius(14).onClick(() => { this.onlyFavorites=!this.onlyFavorites; })
        }
      }
      Scroll() {
        Column({ space: 10 }) {
          if (this.showingList) {
            this.shoppingRows()
          } else {
            this.pickRows()
          }
        }.width('100%')
      }
      .align(Alignment.Top)
      .enabled(!this.loading)
      .layoutWeight(1)
      .width('100%')

      if (this.failure.length > 0) {
        Text(this.failure).fontSize(15).id('service-error')
      } else if (this.loading) {
        Text(this.recipes.length === 0 ? '正在加载菜谱…' : '正在生成清单…').fontSize(15)
      } else if (!this.showingList && this.recipes.length === 0) {
        Text('暂无可选菜谱').fontSize(15)
      } else if (this.feedback.length > 0) {
        Text(this.feedback).fontSize(15).fontColor(Warm.ink).id('feedback')
      }
      if (this.showingList) {
        Button('开始做菜',{type:ButtonType.Normal}).width('100%').height(44).borderRadius(14).backgroundColor(Warm.action).fontColor(Warm.onAction).id('start-cooking').enabled(!this.loading && this.groceryItems.length > 0 && this.boughtKeys.length === this.groceryItems.length).onClick(() => { this.startCooking(); })
        Button('返回修改选菜',{type:ButtonType.Normal}).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).width('100%').height(48).id('edit-selection')
          .onClick(() => { this.editSelection(); })
      } else if (this.recipes.length === 0) {
        Button('重新加载菜谱',{type:ButtonType.Normal}).borderRadius(14).backgroundColor(Warm.action).fontColor(Warm.onAction).enabled(!this.loading).width('100%').height(48).id('retry-recipes')
          .onClick(() => { this.loadRecipes(); })
      } else {
        Button(this.failure.length > 0 ? '重新生成清单' :
          (this.selectedIds.length > 0 ? `生成采购清单（${this.selectedIds.length} 道菜）` : '生成采购清单'),{type:ButtonType.Normal}).borderRadius(14).backgroundColor(Warm.action).fontColor(Warm.onAction)
          .enabled(!this.loading)
          .width('100%').height(48).id('generate-list')
          .onClick(() => { this.generate(); })
      }
      }
    }
    .alignItems(HorizontalAlign.Start)
    .padding(18)
    .width('100%')
    .height('100%')
    .backgroundColor(Warm.page)
  }
}
