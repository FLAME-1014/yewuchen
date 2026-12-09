import { common } from '@kit.AbilityKit';
import { loadJournal, saveJournal } from '../data/JournalFile';
import { DailyState, HabitEntry, HabitOccurrence, HabitSeries, LifeJournalData, Journal, WeekPlan, dayKey, emptyLife, newJournal, seriesIncludesDay, shiftDay, uniqueId, validDay } from '../model/Journal';
import { periodTrend, TrendDay } from '../model/WeekReview';
import { PageBack } from '../components/PageBack';

interface LifeRoute { day?: string; month?: boolean; review?: boolean; }

@Entry
@Component
struct Life {
  @State journal: Journal = newJournal();
  @State day: string = dayKey(new Date());
  @State month: string = `${dayKey(new Date()).slice(0, 7)}-01`;
  @State showMonth: boolean = false;
  @State seriesTitle: string = '';
  @State seriesKind: string = 'plan';
  @State seriesWeekdays: number[] = [];
  @State seriesEndDay: string = '';
  @State mood: number = 0;
  @State energy: number = 0;
  @State note: string = '';
  @State notice: string = '';
  @State editingSeries: string = '';
  @State moveId: string = '';
  @State moveDay: string = '';
  @State deleteId: string = '';
  @State review: boolean = false;
  @State reviewMonth: boolean = false;
  private folder: string = '';
  private loaded: boolean = false;

  aboutToAppear(): void {
    const route = this.getUIContext().getRouter().getParams() as LifeRoute;
    if (route?.day && validDay(route.day)) { this.day = route.day; }
    this.month = this.day.slice(0, 7) + '-01';
    this.showMonth = route?.month === true;
    this.review = route?.review === true;
  }

  onPageShow(): void {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.folder = context.filesDir;
    this.reload();
  }

  private reload(): void {
    try {
      this.journal = loadJournal(this.folder);
      this.loaded = true;
      this.syncStateForm();
      this.notice = '';
    } catch {
      this.loaded = false;
      this.notice = '本机生活记录无法读取，请先从有效备份恢复';
    }
  }

  private lifeData(): LifeJournalData { return this.journal.life ?? emptyLife(); }

  private syncStateForm(): void {
    const state = this.lifeData().states.find((row: DailyState): boolean => row.day === this.day);
    this.mood = state?.mood ?? 0;
    this.energy = state?.energy ?? 0;
    this.note = state?.note ?? '';
  }

  private write(next: Journal): boolean {
    if (!this.loaded) { this.notice = '本机记录尚未读取，不能保存'; return false; }
    try {
      saveJournal(this.folder, next);
      this.journal = loadJournal(this.folder);
      this.syncStateForm();
      this.notice = '已保存在本机';
      return true;
    } catch (error) {
      this.notice = error instanceof Error ? error.message : '保存失败，请重新读取后再试';
      return false;
    }
  }

  private copyWithLife(life: LifeJournalData): Journal {
    return { version: this.journal.version, entries: this.journal.entries, meals: this.journal.meals,
      favorites: this.journal.favorites, plans: this.journal.plans, local: this.journal.local, life: life };
  }

  private monthCells(): string[] {
    const first = new Date(`${this.month}T12:00:00`);
    const offset = (first.getDay() + 6) % 7;
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cells: string[] = [];
    for (let blank = 0; blank < offset; blank += 1) { cells.push(`blank-${blank}|`); }
    for (let date = 1; date <= days; date += 1) {
      const dateText = `${this.month.slice(0, 8)}${String(date).padStart(2, '0')}`;
      cells.push(`${dateText}|${String(date)}`);
    }
    while (cells.length < 42) { cells.push(`blank-${cells.length}|`); }
    return cells;
  }

  private dayHasContent(date: string): boolean {
    if (!date) { return false; }
    return this.seriesOn(date).length > 0 || this.journal.entries.some((entry: HabitEntry): boolean => entry.day === date) ||
      this.journal.plans.some((plan: WeekPlan): boolean => plan.day === date) ||
      this.lifeData().states.some((state: DailyState): boolean => state.day === date) ||
      this.lifeData().occurrences.some((row: HabitOccurrence): boolean => row.day === date);
  }

  private seriesOn(day: string): HabitSeries[] {
    return this.lifeData().series.filter((series: HabitSeries): boolean => seriesIncludesDay(series, day) ||
      this.lifeData().occurrences.some((row: HabitOccurrence): boolean => row.seriesId === series.id && row.day === day));
  }

  private occurrence(seriesId: string): HabitOccurrence | undefined {
    return this.lifeData().occurrences.find((row: HabitOccurrence): boolean => row.seriesId === seriesId && row.day === this.day);
  }

  private toggleOccurrence(series: HabitSeries, status: string): void {
    const life = this.lifeData();
    const old = this.occurrence(series.id);
    const occurrences = life.occurrences.filter((row: HabitOccurrence): boolean => row.id !== old?.id);
    if (old?.status !== status) { occurrences.push({ id: `${series.id}:${this.day}`, seriesId: series.id, day: this.day, status: status }); }
    this.write(this.copyWithLife({ series: life.series, occurrences: occurrences, states: life.states, reminders: life.reminders }));
  }

  private moveOnce(series: HabitSeries): void {
    if (!validDay(this.moveDay) || this.moveDay === this.day) { this.notice = '请填写另一天的有效日期'; return; }
    const life = this.lifeData();
    const rows = life.occurrences.filter((row: HabitOccurrence): boolean => row.seriesId !== series.id || row.day !== this.day);
    rows.push({ id: `${series.id}:${this.day}`, seriesId: series.id, day: this.day, status: 'skipped' });
    const next = this.copyWithLife({ series: life.series, occurrences: rows, states: life.states, reminders: life.reminders });
    next.plans = next.plans.concat({ id: uniqueId(), day: this.moveDay, title: series.title, done: false });
    if (this.write(next)) { this.moveId = ''; }
  }

  private changeMonth(delta: number): void {
    const date = new Date(this.month + 'T12:00:00'); date.setMonth(date.getMonth() + delta);
    this.month = dayKey(date);
  }

  private chooseDay(day: string): void {
    this.day = day; this.month = day.slice(0, 7) + '-01'; this.moveId = ''; this.deleteId = '';
    this.syncStateForm();
  }

  private reviewDays(): string[] {
    return periodTrend(this.journal, this.day, this.reviewMonth ? 'month' : 'week').days.map((row: TrendDay): string => row.day);
  }

  private reviewSummary(): string {
    const days = this.reviewDays();
    const states = this.lifeData().states.filter((row: DailyState): boolean => days.includes(row.day));
    let moods = 0; let energies = 0; let moodDays = 0; let energyDays = 0;
    for (const row of states) {
      if (row.mood !== null) { moods += row.mood; moodDays++; }
      if (row.energy !== null) { energies += row.energy; energyDays++; }
    }
    const count = this.lifeData().occurrences.filter((row: HabitOccurrence): boolean => days.includes(row.day) && row.status === 'done' &&
      this.lifeData().series.some((item: HabitSeries): boolean => item.id === row.seriesId && item.kind === 'habit')).length;
    return `${days[0]} 至 ${days[days.length - 1]}\n状态记录 ${states.length} 天 · 习惯完成 ${count} 次\n平均心情 ${moodDays ? (moods / moodDays).toFixed(1) : '—'} · 平均精力 ${energyDays ? (energies / energyDays).toFixed(1) : '—'}`;
  }

  private deleteState(): void {
    const life = this.lifeData();
    this.write(this.copyWithLife({ series: life.series, occurrences: life.occurrences,
      states: life.states.filter((row: DailyState): boolean => row.day !== this.day), reminders: life.reminders }));
  }

  private saveState(): void {
    if (this.mood === 0 && this.energy === 0 && !this.note.trim()) {
      this.notice = '至少填写心情、精力或短记中的一项';
      return;
    }
    const life = this.lifeData();
    const state: DailyState = { id: this.day, day: this.day, mood: this.mood || null, energy: this.energy || null, note: this.note.trim() };
    const states = life.states.some((row: DailyState): boolean => row.day === this.day) ?
      life.states.map((row: DailyState): DailyState => row.day === this.day ? state : row) : life.states.concat(state);
    this.write(this.copyWithLife({ series: life.series, occurrences: life.occurrences, states: states, reminders: life.reminders }));
  }

  private saveSeries(): void {
    const title = this.seriesTitle.trim();
    const weekdays = this.seriesWeekdays.slice().sort((left: number, right: number): number => left - right);
    const life = this.lifeData();
    const old = life.series.find((row: HabitSeries): boolean => row.id === this.editingSeries);
    const start = old?.startDay ?? this.day;
    if (!title || weekdays.length === 0 || (this.seriesEndDay && (!validDay(this.seriesEndDay) || this.seriesEndDay < start))) {
      this.notice = '请填写标题、至少一个星期和有效的结束日期';
      return;
    }
    const series: HabitSeries = { id: old?.id ?? uniqueId(), title: title, kind: this.seriesKind,
      startDay: start, endDay: this.seriesEndDay, weekdays: weekdays };
    const excluded = life.occurrences.find((row: HabitOccurrence): boolean => row.seriesId === series.id && !seriesIncludesDay(series, row.day));
    if (excluded) {
      this.notice = `已有 ${excluded.day} 的完成或跳过记录，请保留覆盖这一天的规则，或另建系列`; return;
    }
    const seriesRows = old ? life.series.map((row: HabitSeries): HabitSeries => row.id === old.id ? series : row) : life.series.concat(series);
    if (this.write(this.copyWithLife({ series: seriesRows, occurrences: life.occurrences,
      states: life.states, reminders: life.reminders }))) {
      this.seriesTitle = '';
      this.editingSeries = '';
      this.seriesWeekdays = [];
      this.seriesEndDay = '';
    }
  }

  private setWeekday(day: number): void {
    this.seriesWeekdays = this.seriesWeekdays.includes(day) ? this.seriesWeekdays.filter((value: number): boolean => value !== day) :
      this.seriesWeekdays.concat(day);
  }

  private removeSeries(seriesId: string): void {
    const life = this.lifeData();
    this.write(this.copyWithLife({ series: life.series.filter((row: HabitSeries): boolean => row.id !== seriesId),
      occurrences: life.occurrences.filter((row: HabitOccurrence): boolean => row.seriesId !== seriesId),
      states: life.states, reminders: life.reminders }));
  }

  @Builder
  scorePicker(label: string, current: number, moodScore: boolean) {
    Column({ space: 8 }) {
      Text(label).fontSize(14).fontColor($r('app.color.v3_muted'))
      Row({ space: 8 }) {
        ForEach([1, 2, 3, 4, 5], (score: number) => {
          Button(`${score}`, { type: ButtonType.Normal }).width(42).height(42).borderRadius(21)
            .backgroundColor(score === current ? $r('app.color.v3_brand') : $r('app.color.v3_surface'))
            .fontColor(score === current ? $r('app.color.v3_on_brand') : $r('app.color.v3_ink'))
            .onClick((): void => { if (moodScore) { this.mood = score; } else { this.energy = score; } })
        }, (score: number): string => String(score))
        Button('清空').fontSize(12).backgroundColor(Color.Transparent).fontColor($r('app.color.v3_muted'))
          .onClick((): void => { if (moodScore) { this.mood = 0; } else { this.energy = 0; } })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  monthCalendar() {
    Row({ space: 8 }) {
      ForEach(['一', '二', '三', '四', '五', '六', '日'], (label: string) => {
        Text(label).fontSize(11).fontColor($r('app.color.v3_muted')).width('13.5%').textAlign(TextAlign.Center)
      }, (label: string): string => label)
    }.width('100%')
    ForEach([0, 1, 2, 3, 4, 5], (week: number) => {
      Row({ space: 3 }) {
        ForEach(this.monthCells().slice(week * 7, week * 7 + 7), (cell: string) => {
          Button({ type: ButtonType.Normal }) {
            Column({ space: 2 }) {
              Text(cell.split('|')[1]).fontSize(14).fontColor(cell.split('|')[0] === this.day ? $r('app.color.v3_on_brand') : $r('app.color.v3_ink'))
              Text(this.dayHasContent(cell.split('|')[0]) ? '•' : ' ').fontSize(9)
                .fontColor(cell.split('|')[0] === this.day ? $r('app.color.v3_on_brand') : $r('app.color.v3_brand'))
            }.height(38).width('100%').justifyContent(FlexAlign.Center)
          }.width('13.5%').height(42).padding(0).borderRadius(10)
            .backgroundColor(cell.split('|')[0] === this.day ? $r('app.color.v3_brand') : $r('app.color.v3_surface'))
            .enabled(cell.split('|')[0].startsWith(this.month.slice(0, 7)))
            .onClick((): void => { if (validDay(cell.split('|')[0])) { this.day = cell.split('|')[0]; this.syncStateForm(); } })
        }, (cell: string): string => cell.split('|')[0])
      }.width('100%')
    }, (week: number): string => `week-${week}`)
  }

  build() {
    Column({ space: 12 }) {
      Row() {
        PageBack({
          tint: $r('app.color.v3_ink'),
          fill: $r('app.color.v3_surface'),
          onTap: (): void => { this.getUIContext().getRouter().back(); }
        })
        Text('生活计划').fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink')).layoutWeight(1)
      }.width('100%')
      Row({ space: 8 }) {
        Button('‹').onClick((): void => { this.chooseDay(shiftDay(this.day, -1)); })
        Text(this.day).layoutWeight(1).textAlign(TextAlign.Center).fontColor($r('app.color.v3_ink'))
        Button('›').onClick((): void => { this.chooseDay(shiftDay(this.day, 1)); })
        Button(this.showMonth ? '收起月历' : '月历').onClick((): void => { this.showMonth = !this.showMonth; })
      }.width('100%')
      Scroll() {
        Column({ space: 14 }) {
          if (this.showMonth) {
            Row() {
              Button('‹').onClick((): void => { this.changeMonth(-1); })
              Text(this.month.slice(0, 7)).layoutWeight(1).textAlign(TextAlign.Center)
              Button('›').onClick((): void => { this.changeMonth(1); })
            }.width('100%')
            this.monthCalendar()
          }
          Button(this.review ? '收起生活回顾' : '查看生活回顾').onClick((): void => { this.review = !this.review; })
          if (this.review) {
            Button(this.reviewMonth ? '切换到周回顾' : '切换到月回顾').onClick((): void => { this.reviewMonth = !this.reviewMonth; })
            Text(this.reviewSummary())
            ForEach(this.reviewDays().filter((day: string): boolean => this.dayHasContent(day)), (day: string) => {
              Button(`${day} · 查看当天`).onClick((): void => { this.day = day; this.month = day.slice(0, 7) + '-01'; this.review = false; this.syncStateForm(); })
            }, (day: string): string => day)
          }
          Text('当天事项').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
          ForEach(this.journal.plans.filter((plan: WeekPlan): boolean => plan.day === this.day), (plan: WeekPlan) => {
            Button(`${plan.done ? '✓' : '○'} ${plan.title}`).fontSize(15).fontColor(plan.done ? $r('app.color.v3_muted') : $r('app.color.v3_ink'))
              .backgroundColor($r('app.color.v3_surface')).onClick((): void => {
                const next = this.copyWithLife(this.lifeData());
                next.plans = next.plans.map((item: WeekPlan): WeekPlan => item.id === plan.id ? { id: item.id, title: item.title, day: item.day, done: !item.done } : item);
                this.write(next);
              })
          }, (plan: WeekPlan): string => JSON.stringify(plan))
          ForEach(this.seriesOn(this.day), (series: HabitSeries) => {
            Text(series.title).fontSize(16).fontColor($r('app.color.v3_ink'))
            Row() {
              Button(this.occurrence(series.id)?.status === 'done' ? '撤销完成' : '完成')
                .backgroundColor($r('app.color.v3_surface')).fontColor($r('app.color.v3_brand'))
                .onClick((): void => { this.toggleOccurrence(series, 'done'); })
              Button(this.occurrence(series.id)?.status === 'skipped' ? '撤销跳过' : '跳过').onClick((): void => { this.toggleOccurrence(series, 'skipped'); })
              Button('单次改期').onClick((): void => { this.moveId = series.id; this.moveDay = shiftDay(this.day, 1); })
            }.width('100%').padding(8).borderRadius(12).backgroundColor($r('app.color.v3_surface'))
            if (this.moveId === series.id) {
              TextInput({ text: this.moveDay, placeholder: 'YYYY-MM-DD' }).onChange((value: string): void => { this.moveDay = value; })
              Button('跳过本次，在新日期添加单次计划').onClick((): void => { this.moveOnce(series); })
            }
            Row() {
              Button('编辑整个系列').onClick((): void => { this.editingSeries = series.id; this.seriesTitle = series.title;
                this.seriesKind = series.kind; this.seriesWeekdays = series.weekdays.slice(); this.seriesEndDay = series.endDay; })
              Button('删除系列').onClick((): void => { this.deleteId = series.id; })
            }
            if (this.deleteId === series.id) {
              Text('同时删除这个系列的所有打卡？')
              Row() {
                Button('保留').onClick((): void => { this.deleteId = ''; })
                Button('确认删除系列').onClick((): void => { this.removeSeries(series.id); this.deleteId = ''; })
              }
            }
          }, (series: HabitSeries): string => `${series.id}:${this.day}:${series.title}:${this.occurrence(series.id)?.status ?? 'pending'}`)
          if (!this.seriesOn(this.day).length && !this.journal.plans.some((plan: WeekPlan): boolean => plan.day === this.day)) {
            Text('这天没有待办，完成后会保留在对应日期').fontSize(13).fontColor($r('app.color.v3_muted'))
          }
          Text(this.editingSeries ? '编辑整个系列' : `从 ${this.day} 开始重复`).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
          TextInput({ text: $$this.seriesTitle, placeholder: '如：午后散步' }).height(44).backgroundColor($r('app.color.v3_surface'))
            .onChange((value: string): void => { this.seriesTitle = value; })
          Row({ space: 8 }) {
            Button(this.seriesKind === 'plan' ? '计划 ✓' : '计划').onClick((): void => { this.seriesKind = 'plan'; })
            Button(this.seriesKind === 'habit' ? '习惯 ✓' : '习惯').onClick((): void => { this.seriesKind = 'habit'; })
            TextInput({ text: $$this.seriesEndDay, placeholder: '结束日期 YYYY-MM-DD（可空）' }).layoutWeight(1)
              .onChange((value: string): void => { this.seriesEndDay = value; })
          }.width('100%')
          Row({ space: 5 }) {
            ForEach(['一', '二', '三', '四', '五', '六', '日'], (label: string, index: number) => {
              Button(label).width('13%').height(38).padding(0).borderRadius(10)
                .backgroundColor(this.seriesWeekdays.includes(index + 1) ? $r('app.color.v3_brand') : $r('app.color.v3_surface'))
                .fontColor(this.seriesWeekdays.includes(index + 1) ? $r('app.color.v3_on_brand') : $r('app.color.v3_ink'))
                .onClick((): void => { this.setWeekday(index + 1); })
            }, (label: string): string => label)
          }.width('100%')
          Button('保存重复事项').width('100%').height(42).backgroundColor($r('app.color.v3_tint')).fontColor($r('app.color.v3_brand'))
            .onClick((): void => { this.saveSeries(); })
          Text('每日状态').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
          this.scorePicker('心情 · 1–5', this.mood, true)
          this.scorePicker('精力 · 1–5', this.energy, false)
          TextArea({ text: $$this.note, placeholder: '写一两句今天的感受' }).height(88).backgroundColor($r('app.color.v3_surface'))
            .onChange((value: string): void => { this.note = value; })
          Button('保存当天状态').width('100%').height(44).borderRadius(22).backgroundColor($r('app.color.v3_brand'))
            .fontColor($r('app.color.v3_on_brand')).onClick((): void => { this.saveState(); })
          if (this.lifeData().states.some((row: DailyState): boolean => row.day === this.day)) {
            Button('删除当天状态').onClick((): void => { this.deleteState(); })
          }
          Text('生活与健康数据保存在本机。睡眠按起床日显示；跨时区资料保留来源时区。')
            .fontSize(12).lineHeight(18).fontColor($r('app.color.v3_muted'))
          if (this.notice) { Text(this.notice).fontSize(13).fontColor($r('app.color.v3_brand')) }
        }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 24 }).alignItems(HorizontalAlign.Start)
      }.layoutWeight(1).scrollBar(BarState.Off)
    }.width('100%').height('100%').padding({ left: 12, right: 12, top: 12 })
      .backgroundColor($r('app.color.v3_bg'))
  }
}
