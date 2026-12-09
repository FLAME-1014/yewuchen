import { Warm } from '../data/WarmTheme';
import { PageBack } from '../components/PageBack';
import { bundledRecipes, MealDetail } from '../data/Catalog';
import { common } from '@kit.AbilityKit';
import { chooseJournal, exportJournal, loadJournal, saveJournal } from '../data/JournalFile';
import { Journal, HabitEntry, MealPlan, CookingCard, WeekPlan, backupSummary, newJournal, dayKey, shiftDay, validDay, validEntry, sleepMinutes, uniqueId } from '../model/Journal';

import { reconcileReminders } from '../data/LifeReminderService';

interface DayHistoryRoute { historyDay?: string; reminderKind?: string; }

@Entry
@Component
struct Today {
  @State data: Journal = newJournal();
  @State page: string = 'today';
  @State day: string = dayKey(new Date());
  @State historyInput: string = '';
  @State message: string = '';
  @State entryKind: string = '';
  @State editing: string = '';
  @State amount: string = '250';
  @State label: string = '步行';
  @State startClock: string = '23:00';
  @State endClock: string = '07:00';
  @State formDay: string = '';
  @State pending: Journal | undefined = undefined;
  @State cup: number = 250;
  private catalog: MealDetail[] = [];
  private previousPage: string = 'today';
  private fromRecap: boolean = false;
  aboutToAppear(): void {
    const params = this.getUIContext().getRouter().getParams() as DayHistoryRoute;
    const date = params?.historyDay ?? '';
    if (validDay(date)) {
      this.fromRecap = true;
      this.day = date;
      this.history();
    } else if (params?.reminderKind === 'water' || params?.reminderKind === 'sleep' || params?.reminderKind === 'activity') {
      this.form(params.reminderKind === 'activity' ? 'sport' : params.reminderKind);
    }
  }
  private context(): common.UIAbilityContext { return this.getUIContext().getHostContext() as common.UIAbilityContext; }
  onPageShow(): void {
    try { this.catalog = bundledRecipes(this.context().resourceManager); this.data = loadJournal(this.context().filesDir); } catch { this.message = '本机资料读取失败，请从备份恢复'; }
    if (this.page === 'today') { this.day = dayKey(new Date()); }
  }
  private write(next: Journal): boolean {
    try { saveJournal(this.context().filesDir,next); this.data = next; return true; }
    catch { this.message = '未能保存更改'; return false; }
  }
  private summary(e: HabitEntry): string {
    if (e.kind === 'water') { return `饮水 ${e.amount} mL`; }
    if (e.kind === 'sport') { return `${e.label} ${e.amount} 分钟`; }
    return `睡眠 ${e.start > e.end ? '前一晚 ' : ''}${e.start} 至 ${e.end} · ${Math.floor(e.amount/60)} 小时 ${e.amount%60} 分`;
  }
  private records(): HabitEntry[] { return this.data.entries.filter((e: HabitEntry): boolean => e.day === this.day); }
  private meals(): MealPlan[] { return this.data.meals.filter((m: MealPlan): boolean => m.day === this.day); }
  private form(kind: string, record?: HabitEntry): void {
    this.previousPage = this.page; this.entryKind = kind; this.editing = record?.id ?? ''; this.formDay = record?.day ?? this.day;
    this.amount = record ? String(record.amount) : (kind === 'water' ? '250' : '30');
    this.label = record?.label || '步行'; this.startClock = record?.start || '23:00'; this.endClock = record?.end || '07:00';
    this.page = 'form'; this.message = '';
  }
  private saveEntry(e: HabitEntry): boolean {
    if (!validEntry(e)) { this.message = '请核对日期、时间和正整数用量'; return false; }
    const next: Journal = { version: this.data.version, entries: this.data.entries.filter((old: HabitEntry): boolean => old.id !== e.id).concat(e),
      meals: this.data.meals, favorites: this.data.favorites, plans: this.data.plans };
    return this.write(next);
  }
  private saveForm(): void {
    const old = this.data.entries.find((entry: HabitEntry): boolean => entry.id === this.editing);
    const e: HabitEntry = { id: this.editing || uniqueId(), kind: this.entryKind, day: this.formDay,
      amount: this.entryKind === 'sleep' ? sleepMinutes(this.formDay,this.startClock,this.endClock) : Number(this.amount),
      label: this.entryKind === 'sport' ? this.label.trim() : '', start: this.entryKind === 'sleep' ? this.startClock : '',
      end: this.entryKind === 'sleep' ? this.endClock : '' };
    if (old) {
      e.source = old.source; e.sourceId = old.sourceId;
      if (old.day === e.day && old.start === e.start && old.end === e.end) {
        e.zoneId = old.zoneId;
        if (e.kind === 'sleep') { e.amount = old.amount; }
      }
    }
    if (this.saveEntry(e)) { this.page = this.previousPage; this.message = '已保存'; }
  }
  private quickWater(n: number): void {
    if (this.saveEntry({ id: uniqueId(), kind:'water', day:this.day, amount:n, label:'', start:'', end:'' })) {
      this.message = `已记录 ${n} mL`;
    }
  }
  private deleteEntry(): void {
    const next: Journal = { version: this.data.version, entries: this.data.entries.filter((e: HabitEntry): boolean => e.id !== this.editing),
      meals: this.data.meals, favorites: this.data.favorites, plans: this.data.plans };
    if (this.write(next)) { this.page = this.previousPage; this.message = '已删除'; }
  }
  private async documents(restore: boolean): Promise<void> {
    this.message = ''; this.pending = undefined;
    try {
      if (restore) { this.pending = await chooseJournal(this.context()); }
      else if (await exportJournal(this.context(),this.data)) { this.message = '已导出备份'; }
    } catch { this.message = restore ? '无法读取备份，原数据已保留' : '未能导出备份'; }
  }
  private go(target: string): void { this.page = target; this.message = ''; this.pending = undefined; }
  private meal(id: string, intent: string = ''): void {
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Index', params: { mealId: id, intent: intent } });
  }
  private back(): void {
    if (this.page === 'form' || this.page === 'delete') { this.go(this.previousPage); }
    else if (this.page === 'backup') { this.go('history'); }
    else if (this.page === 'history' && this.fromRecap) { this.getUIContext().getRouter().back(); }
    else { this.go('today'); this.day = dayKey(new Date()); }
  }
  onBackPress(): boolean { if (this.page === 'today') { return false; } this.back(); return true; }

  @Builder
  diaryRows() {
    Button('查看当天事项、打卡与短记').backgroundColor(Warm.surface).fontColor(Warm.action)
      .onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Life', params: { day: this.day } }); })
    ForEach(this.records(), (e: HabitEntry) => {
      Button(this.summary(e),{type:ButtonType.Normal}).backgroundColor(Warm.surface).fontColor(Warm.ink).height(48).borderRadius(14).width('100%').id(`record-${e.id}`).onClick(() => { this.form(e.kind,e); })
    }, (e: HabitEntry): string => JSON.stringify(e))
    ForEach(this.meals(), (m: MealPlan) => {
      Button(m.phase === 'done' ? `已完成 · ${m.cards.map((c: CookingCard): string => c.name).join('、')}` : '继续这餐',{type:ButtonType.Normal}).backgroundColor(Warm.surface).fontColor(Warm.action).height(48).borderRadius(14)
        .width('100%').onClick(() => { this.meal(m.id); })
    }, (m: MealPlan): string => `${m.id}-${m.phase}`)
    if (this.records().length + this.meals().length === 0) { Text('当天暂无记录') }
  }
  private currentMeal(): MealPlan | undefined {
    const meals = this.meals();
    return meals.find((m: MealPlan): boolean => m.phase !== 'done') ?? meals[meals.length - 1];
  }
  private dinnerName(): string {
    const meal = this.currentMeal();
    if (!meal || !meal.selected.length) { return this.catalog[0]?.name ?? '选一道菜'; }
    return meal.selected.map((id: string): string => this.catalog.find((r: MealDetail): boolean => r.id === id)?.name ??
      meal.cards.find((c: CookingCard): boolean => c.id === id)?.name ?? id).join('、');
  }
  private dinnerInfo(): string {
    const meal = this.currentMeal();
    if (!meal) { return '今日推荐 · 一人份'; }
    if (meal.phase === 'done') { return '这餐已完成'; }
    if (meal.phase === 'cook') { return `${meal.cards.length > 1 ? '整餐' : '本菜'}第 ${meal.step + 1} 步`; }
    return `${meal.selected.length} 道菜 · 一人份`;
  }
  private total(kind: string): number {
    return this.records().filter((e: HabitEntry): boolean => e.kind === kind).reduce((n: number,e: HabitEntry): number => n + e.amount,0);
  }
  private last(kind: string): HabitEntry | undefined {
    const rows=this.records().filter((e: HabitEntry): boolean => e.kind === kind);
    return rows[rows.length-1];
  }
  private dateCaption(): string {
    const d = new Date(this.day+'T12:00:00');
    return `${d.getMonth()+1} 月 ${d.getDate()} 日　星期${'日一二三四五六'.charAt(d.getDay())}`;
  }
  private history(): void { this.historyInput=this.day; this.go('history'); }
  @Builder
  totalWater(large: boolean) {
    Row({ space: 6 }) {
      Text(this.total('water').toLocaleString('en-US')).fontSize(large ? 57 : 48).fontColor(Warm.ink).fontFamily('serif')
      Text('mL').fontSize(15).fontColor(Warm.muted).margin({ top: 18 })
    }
  }
  @Builder
  waterPage() {
    Column({space:20}) {
      Text('今天已喝').fontColor(Warm.muted).fontSize(15)
      Row() {
        Column() { this.totalWater(true) }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Image($r('app.media.meal_glass')).width(74).height(100).objectFit(ImageFit.Contain).accessibilityLevel('no')
      }.width('100%')
      Text(this.dateCaption()).fontColor(Warm.muted).fontSize(14)
    }.padding(20).alignItems(HorizontalAlign.Start).width('100%').borderRadius(24).backgroundColor(Warm.hero)
    Text('这一杯').fontSize(19).fontColor(Warm.ink).fontWeight(FontWeight.Medium).margin({top:16})
    Row({space:8}) {
      ForEach([150,250,350], (n: number) => {
        Button(`${n} mL`, {type:ButtonType.Normal}).id(`water-${n}`).layoutWeight(1).height(67).borderRadius(14)
          .padding(4).fontSize(16).backgroundColor(this.cup === n ? Warm.action : Warm.surface)
          .fontColor(this.cup === n ? Warm.onAction : Warm.ink).onClick(() => { this.cup=n; this.message=''; })
      }, (n: number): string => String(n))
    }.width('100%')
    Row() {
      Text('记入后').fontSize(15).fontColor(Warm.muted).layoutWeight(1)
      Text(`今日合计 ${(this.total('water')+this.cup).toLocaleString('en-US')} mL`).fontColor(Warm.ink).fontSize(16)
    }.width('100%').padding({top:8,bottom:8})
    Divider().color(Warm.line)
  }
  @Builder
  quickActions() {
    Column({space:8}) {
      Text('今晚吃').fontColor(Warm.action).fontWeight(FontWeight.Bold).fontSize(15)
      Row({space:8}) {
        Column({space:6}) {
          Text(this.dinnerName()).fontSize(30).fontWeight(FontWeight.Bold).fontColor(Warm.ink)
          Text(this.dinnerInfo()).fontSize(14).fontColor(Warm.muted)
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        Image($r('app.media.meal_tomato')).width(70).height(72).objectFit(ImageFit.Contain).accessibilityLevel('no')
      }.width('100%')
      Row({space:8}) {
        Button('查看做法 →', {type:ButtonType.Normal}).id('view-recipe').fontColor(Warm.onAction).backgroundColor(Warm.action)
          .borderRadius(14).height(44).onClick(() => { this.meal(this.currentMeal()?.id ?? '', 'recipe'); })
        Button('采购清单', {type:ButtonType.Normal}).id('home-shopping').fontColor(Warm.action).backgroundColor(Color.Transparent)
          .height(44).onClick(() => { this.meal(this.currentMeal()?.id ?? '', 'shopping'); })
      }
    }.width('100%').alignItems(HorizontalAlign.Start).backgroundColor(Warm.hero).borderRadius(24).padding(18)
    Row() {
      Column({space:2}) {
        Text('喝水').fontSize(15).fontColor(Warm.muted)
        this.totalWater(false)
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Button(`＋ ${this.cup} mL`, {type:ButtonType.Normal}).id('water-quick').height(44).borderRadius(14)
        .backgroundColor(Warm.action).fontColor(Warm.onAction).onClick(() => { this.go('water'); })
    }.padding({top:8,bottom:4,left:5,right:5}).width('100%')
    Divider().color(Warm.line)
    Button({type:ButtonType.Normal}) {
      Row() {
        Text('昨晚睡眠').fontColor(Warm.ink).fontWeight(FontWeight.Medium).layoutWeight(1)
        Text(this.last('sleep') ? `${Math.floor(this.last('sleep')!.amount/60)} 小时 ${this.last('sleep')!.amount%60} 分` : '记睡眠　›').fontColor(Warm.muted)
      }.width('100%')
    }.id('sleep').width('100%').height(44).padding(5).backgroundColor(Color.Transparent).onClick(() => { this.form('sleep'); })
    Divider().color(Warm.line)
    Button({type:ButtonType.Normal}) {
      Row() {
        Text('今日运动').fontColor(Warm.ink).fontWeight(FontWeight.Medium).layoutWeight(1)
        Text(this.last('sport') ? `${this.last('sport')!.label} · 合计 ${this.total('sport')} 分钟` : '记运动　›').fontColor(Warm.muted)
      }.width('100%')
    }.id('sport').width('100%').height(44).padding(5).backgroundColor(Color.Transparent).onClick(() => { this.form('sport'); })
    Divider().color(Warm.line)
    Button('本周 · 查看计划　›', {type:ButtonType.Normal}).height(44).fontColor(Warm.action)
      .backgroundColor(Warm.surface).id('weekly-plans').onClick(() => { this.getUIContext().getRouter().pushUrl({url:'pages/Weekly'}); })
    Button('重复事项 · 心情短记 · 月历　›', {type:ButtonType.Normal}).height(44).fontColor(Warm.action)
      .backgroundColor(Warm.surface).onClick(() => { this.getUIContext().getRouter().pushUrl({url:'pages/Life'}); })
    ForEach(this.data.plans.filter((p: WeekPlan): boolean => p.day === this.day && !p.done), (p: WeekPlan) => {
      Text(`待办 · ${p.title}`).width('100%').fontSize(16).fontColor(Warm.ink)
    }, (p: WeekPlan): string => JSON.stringify(p))
    Row() {
      Button('查看记录　→').backgroundColor(Color.Transparent).fontColor(Warm.action).onClick(() => { this.history(); })
      Blank()
      Button('选菜',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).id('meal-hub').backgroundColor(Color.Transparent).fontColor(Warm.action).onClick(() => {
        const meal = this.currentMeal(); this.meal(meal?.phase === 'done' || meal?.phase === 'cook' ? '' : meal?.id ?? '', 'select');
      })
    }.width('100%')
  }
  @Builder
  entryForm() {
    Text(this.entryKind === 'sleep' ? '起床日期' : '记录日期')
    TextInput({ text:this.formDay, placeholder:'YYYY-MM-DD' }).backgroundColor(Warm.surface).fontColor(Warm.ink).onChange((s: string) => { this.formDay=s; })
    if (this.entryKind === 'sleep') {
      Text('入睡时间（24 小时制）')
      TextInput({ text:this.startClock, placeholder:'23:00' }).backgroundColor(Warm.surface).fontColor(Warm.ink).onChange((s: string) => { this.startClock=s; })
      Text('起床时间')
      TextInput({ text:this.endClock, placeholder:'07:00' }).backgroundColor(Warm.surface).fontColor(Warm.ink).onChange((s: string) => { this.endClock=s; })
      if (this.startClock > this.endClock) { Text('入睡时间归前一晚，记录归起床日') }
    } else {
      if (this.entryKind === 'sport') {
        Text('运动类型')
        TextInput({text:this.label}).backgroundColor(Warm.surface).fontColor(Warm.ink).onChange((s: string) => { this.label=s; })
      }
      Text(this.entryKind === 'water' ? '饮水量（mL）' : '时长（分钟）')
      TextInput({text:this.amount}).type(InputType.Number).backgroundColor(Warm.surface).fontColor(Warm.ink).onChange((s: string) => { this.amount=s; })
    }
    Button('保存记录',{type:ButtonType.Normal}).backgroundColor(Warm.action).fontColor(Warm.onAction).borderRadius(14).width('100%').id('save-entry').onClick(() => { this.saveForm(); })
    if (this.editing.length > 0) { Button('删除记录',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).onClick(() => { this.go('delete'); }) }
  }
  @Builder
  backupPage() {
    Text(backupSummary(this.data))
    Button('导出备份文件',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).width('100%').onClick(() => { this.documents(false); })
    Button('选择备份文件',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).width('100%').onClick(() => { this.documents(true); })
    if (this.pending) {
      Text('将整体替换本机资料').fontSize(20)
      Text(backupSummary(this.pending))
      Button('确认整体恢复',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).onClick(() => {
        if (this.pending && this.write(this.pending)) { this.pending = undefined; this.message = '已恢复备份';
          reconcileReminders(this.context()).catch((): void => { this.message = '已恢复，系统提醒请在设置中重新核对'; }); }
      })
      Button('取消恢复',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).onClick(() => { this.pending = undefined; })
    }
  }
  build() {
    Column({space:12}) {
      if (this.page === 'today') { Text(this.dateCaption()).fontSize(14).fontColor(Warm.muted) }
      if (this.page !== 'today') {
        Row() {
          PageBack({
            tint: Warm.action,
            fill: Warm.surface,
            onTap: (): void => { this.back(); }
          })
          Blank()
        }
        .width('100%')
      }
      Text(this.page === 'today' ? '今天' : this.page === 'water' ? '喝水快记' : this.page === 'history' ? '历史记录' : this.page === 'backup' ? '备份与恢复' :
        this.page === 'delete' ? '删除这条记录？' : this.entryKind === 'water' ? '饮水记录' : this.entryKind === 'sport' ? '运动记录' : '睡眠记录')
        .fontWeight(FontWeight.Bold).fontSize(this.page === 'today' ? 44 : 31).fontColor(Warm.ink)
      Scroll() {
        Column({space:12}) {
          if (this.page === 'today') {
            this.quickActions()
          } else if (this.page === 'water') { this.waterPage()
          } else if (this.page === 'history') {
            TextInput({text:this.historyInput, placeholder:'YYYY-MM-DD'}).backgroundColor(Warm.surface).fontColor(Warm.ink).onChange((s: string) => { this.historyInput=s; })
            Row({space:8}) {
              Button('前一天',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).onClick(() => { this.day=shiftDay(this.day,-1); this.historyInput=this.day; })
              Button('查看日期',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).onClick(() => { if (validDay(this.historyInput)) { this.day=this.historyInput; this.message=''; } else { this.message='日期格式为 YYYY-MM-DD'; } })
              Button('后一天',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).onClick(() => { this.day=shiftDay(this.day,1); this.historyInput=this.day; })
            }
            Text(this.day)
            this.diaryRows()
            Button('备份与恢复',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).onClick(() => { this.go('backup'); })
          } else if (this.page === 'form') { this.entryForm() }
          else if (this.page === 'backup') { this.backupPage() }
          else if (this.page === 'delete') {
            Button('确认删除',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).onClick(() => { this.deleteEntry(); })
            Button('取消',{type:ButtonType.Normal}).height(44).borderRadius(14).backgroundColor(Warm.surface).fontColor(Warm.action).onClick(() => { this.go('form'); })
          }
        }.width('100%').alignItems(HorizontalAlign.Start)
      }.width('100%').layoutWeight(1).align(Alignment.Top)
      if (this.page === 'water') {
        Button(`记下 ${this.cup} mL`,{type:ButtonType.Normal}).id('confirm-water').height(46).width('100%')
          .borderRadius(14).backgroundColor(Warm.action).fontColor(Warm.onAction).onClick(() => { this.quickWater(this.cup); })
      }
      if (this.message.length > 0) { Text(this.message).fontSize(15) }
    }.padding(18).width('100%').height('100%').alignItems(HorizontalAlign.Start).backgroundColor(Warm.page)
  }
}
