import { common } from '@kit.AbilityKit';
import { Warm } from '../data/WarmTheme';
import { PageBack } from '../components/PageBack';
import { loadJournal, saveJournal } from '../data/JournalFile';
import { Journal, WeekPlan, dayKey, newJournal, shiftDay, uniqueId } from '../model/Journal';
import { WeekReview, summarizeWeek, weekDates } from '../model/WeekReview';

interface WeekReviewView { totals: WeekReview; }

@Entry
@Component
struct Weekly {
  @State journal: Journal = newJournal();
  @State screen: string = 'plans';
  @State selectedDay: string = dayKey(new Date());
  @State draftDay: string = '';
  @State draftTitle: string = '';
  @State message: string = '';
  private editingId: string = '';
  private folder: string = '';
  private journalLoaded: boolean = false;

  onPageShow(): void {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.folder = context.filesDir;
    try { this.journal = loadJournal(this.folder); this.journalLoaded = true; }
    catch { this.journalLoaded = false; this.message = '无法读取本机记录'; }
  }

  private savePlans(plans: WeekPlan[]): boolean {
    if (!this.journalLoaded) { this.message = '无法读取本机记录，请返回后重试'; return false; }
    const next: Journal = { version: this.journal.version, entries: this.journal.entries, meals: this.journal.meals,
      favorites: this.journal.favorites, plans: plans };
    try {
      saveJournal(this.folder, next);
      this.journal = next;
      this.message = '';
      return true;
    } catch { this.message = '计划保存失败，请重试'; return false; }
  }

  private edit(plan?: WeekPlan): void {
    this.editingId = plan?.id ?? '';
    this.draftDay = plan?.day ?? this.selectedDay;
    this.draftTitle = plan?.title ?? '';
    this.message = '';
    this.screen = 'edit';
  }

  private commit(): void {
    const title = this.draftTitle.trim();
    if (!title) { this.message = '请填写要做的事'; return; }
    const previous = this.journal.plans.find((p: WeekPlan): boolean => p.id === this.editingId);
    const item: WeekPlan = { id: previous?.id ?? uniqueId(), day: this.draftDay, title: title, done: previous?.done ?? false };
    const plans = previous ? this.journal.plans.map((p: WeekPlan): WeekPlan => p.id === item.id ? item : p) :
      this.journal.plans.concat(item);
    if (this.savePlans(plans)) { this.selectedDay = item.day; this.screen = 'plans'; }
  }

  private toggle(plan: WeekPlan): void {
    const changed: WeekPlan = { id: plan.id, title: plan.title, day: plan.day, done: !plan.done };
    this.savePlans(this.journal.plans.map((p: WeekPlan): WeekPlan => p.id === plan.id ? changed : p));
  }

  private back(): void {
    this.message = '';
    if (this.screen === 'plans') { this.getUIContext().getRouter().back(); }
    else { this.screen = 'plans'; }
  }

  onBackPress(): boolean {
    if (this.screen === 'plans') { return false; }
    this.back(); return true;
  }

  private focusDate(): string { return this.screen === 'edit' ? this.draftDay : this.selectedDay; }
  private setDate(day: string): void {
    if (this.screen === 'edit') { this.draftDay = day; }
    else { this.selectedDay = day; }
  }
  private chooseDate(day: string): void {
    this.setDate(day);
    if (this.screen === 'recap') {
      this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { historyDay: day } });
    }
  }

  @Builder
  weekBar() {
    Row({space: 6}) {
      Button('‹ 上周').fontSize(14).height(44).backgroundColor(Color.Transparent).fontColor(Warm.action)
        .onClick(() => { this.setDate(shiftDay(this.focusDate(), -7)); })
      Text(`${weekDates(this.focusDate())[0]} 至 ${weekDates(this.focusDate())[6]}`).layoutWeight(1)
        .textAlign(TextAlign.Center).fontSize(14).fontColor(Warm.muted)
      Button('下周 ›').fontSize(14).height(44).backgroundColor(Color.Transparent).fontColor(Warm.action)
        .onClick(() => { this.setDate(shiftDay(this.focusDate(), 7)); })
    }.width('100%')
  }

  @Builder
  dayStrip() {
    Row({space: 3}) {
      ForEach(weekDates(this.focusDate()), (date: string, index: number) => {
        Button({type: ButtonType.Normal}) {
          Column({space: 3}) {
            Text('一二三四五六日'.charAt(index)).fontSize(12).fontColor(date === this.focusDate() ? Warm.onAction : Warm.muted)
            Text(String(Number(date.slice(-2)))).fontSize(18).fontColor(date === this.focusDate() ? Warm.onAction : Warm.ink)
          }
        }.layoutWeight(1).height(57).padding(0).borderRadius(12).accessibilityText(`${date} 星期${'一二三四五六日'.charAt(index)}`)
          .backgroundColor(date === this.focusDate() ? Warm.action : Warm.surface).onClick(() => { this.chooseDate(date); })
      }, (date: string): string => date)
    }.width('100%')
  }

  @Builder
  plansPage() {
    this.dayStrip()
    Button('月历与重复事项').onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Life', params: { day: this.selectedDay, month: true } }); })
    Text(`${this.selectedDay} · 待办与已完成`).fontSize(15).fontColor(Warm.muted)
    if (!this.journal.plans.some((p: WeekPlan): boolean => p.day === this.selectedDay)) {
      Text('这天还没有计划').fontColor(Warm.muted)
    }
    ForEach(this.journal.plans.filter((p: WeekPlan): boolean => p.day === this.selectedDay), (p: WeekPlan) => {
      Row({space: 4}) {
        Button(p.done ? '✓ 已完成' : '未完成').fontSize(14).height(44).fontColor(Warm.action).backgroundColor(Warm.surface)
          .accessibilityText(`${p.title}，${p.done ? '撤销完成' : '标为完成'}`).onClick(() => { this.toggle(p); })
        Button({type: ButtonType.Normal}) {
          Text(p.title).fontSize(17).fontColor(p.done ? Warm.muted : Warm.ink).width('100%')
        }.layoutWeight(1).height('auto').constraintSize({minHeight:44}).backgroundColor(Color.Transparent)
          .accessibilityText(`编辑 ${p.title}`).onClick(() => { this.edit(p); })
      }.width('100%')
      Divider().color(Warm.line)
    }, (p: WeekPlan): string => JSON.stringify(p))
  }

  @Builder
  editPage() {
    Text('要做的事').fontColor(Warm.muted)
    TextInput({text: this.draftTitle, placeholder: '输入计划标题'}).fontColor(Warm.ink).backgroundColor(Warm.surface)
      .onChange((value: string) => { this.draftTitle = value; })
    Text('安排日期').fontColor(Warm.muted)
    this.dayStrip()
    Text(this.draftDay).fontSize(14).fontColor(Warm.muted)
  }

  @Builder
  recapPage($$: WeekReviewView) {
    Column({space: 8}) {
      Text('已完成计划').fontSize(15).fontColor(Warm.action)
      Text(`${$$.totals.completed} / ${$$.totals.planCount} 项`).fontSize(30).fontWeight(FontWeight.Bold).fontColor(Warm.ink)
    }.alignItems(HorizontalAlign.Start).width('100%').padding(18).borderRadius(18).backgroundColor(Warm.hero)
    Text($$.totals.waterDays ? `饮水 · ${$$.totals.waterDays} 天有记录　${$$.totals.water} mL` : '饮水 · 暂无记录').fontColor(Warm.ink)
    Divider().color(Warm.line)
    Text($$.totals.exerciseRecorded ? `运动时长　${$$.totals.exercise} 分钟` : '运动 · 暂无记录').fontColor(Warm.ink)
    Divider().color(Warm.line)
    Text($$.totals.sleepDays ? `睡眠 · ${$$.totals.sleepDays} 天有记录　平均 ${Math.floor($$.totals.averageSleep / 60)} 小时 ${$$.totals.averageSleep % 60} 分` : '睡眠 · 暂无记录').fontColor(Warm.ink)
    Divider().color(Warm.line)
    Text('点一天看记录').fontSize(16).fontColor(Warm.muted)
    this.dayStrip()
  }

  build() {
    Column({space: 12}) {
      Row() {
        PageBack({
          tint: Warm.action,
          fill: Warm.surface,
          onTap: (): void => { this.back(); }
        })
        Blank()
      }
      .width('100%')
      Text(this.screen === 'plans' ? '本周计划' : this.screen === 'recap' ? '本周回顾' : this.editingId ? '编辑计划' : '新增计划')
        .fontSize(32).fontWeight(FontWeight.Bold).fontColor(Warm.ink)
      this.weekBar()
      Scroll() {
        Column({space: 16}) {
          if (this.screen === 'plans') { this.plansPage() }
          else if (this.screen === 'edit') { this.editPage() }
          else { this.recapPage({totals: summarizeWeek(this.journal, this.selectedDay)}) }
        }.alignItems(HorizontalAlign.Start).width('100%')
      }.layoutWeight(1).width('100%').align(Alignment.Top)
      if (this.message) { Text(this.message).fontColor(Warm.action) }
      if (this.screen === 'plans') {
        Button('＋ 新增计划').height(46).width('100%').borderRadius(14).backgroundColor(Warm.action).fontColor(Warm.onAction)
          .onClick(() => { this.edit(); })
        Button('查看本周回顾').height(46).width('100%').borderRadius(14).backgroundColor(Warm.hero).fontColor(Warm.action)
          .onClick(() => { this.screen = 'recap'; })
      } else if (this.screen === 'edit') {
        Button('保存计划').height(46).width('100%').borderRadius(14).backgroundColor(Warm.action).fontColor(Warm.onAction)
          .onClick(() => { this.commit(); })
        if (this.editingId) {
          Button('删除这条计划').height(44).width('100%').borderRadius(14).backgroundColor(Warm.hero).fontColor(Warm.action)
            .onClick(() => {
              if (this.savePlans(this.journal.plans.filter((p: WeekPlan): boolean => p.id !== this.editingId))) { this.screen = 'plans'; }
            })
        }
      }
    }.width('100%').height('100%').padding(18).alignItems(HorizontalAlign.Start).backgroundColor(Warm.page)
  }
}
