import { common } from '@kit.AbilityKit';
import { ColorMetrics, LengthMetrics } from '@kit.ArkUI';
import { loadJournal } from '../data/JournalFile';
import { DailyState, HabitOccurrence, HabitSeries, Journal, WeekPlan, dayKey, emptyLife, newJournal, seriesIncludesDay, shiftDay, uniqueId, validDay } from '../model/Journal';
import { TrendDay, periodTrend, weekDates } from '../model/WeekReview';
import { LifeTask, changeLifeTask, deleteLifeSeries, deleteLifeState, deleteSinglePlan, lifeTasks, moveLifeOccurrence, saveLifeSeries, saveLifeState, saveSinglePlan, seriesOccurrencesSnapshot, watchLifeUndo } from '../data/LifeService';
import { LifeUndoBar } from './LifeUndoBar';

export interface LifeRoute { day?: string; month?: boolean; review?: boolean; screen?: string; }
export class LifePageController {
  back: () => boolean = (): boolean => false;
  refresh: () => void = (): void => {};
  hide: () => void = (): void => {};
}
interface LifeDraft {
  title: string; date: string; start: string; end: string; kind: string; weekdays: number[];
  mood: number; energy: number; note: string;
}
interface LifeReviewSummary { mood: string; moodDays: number; energy: string; energyDays: number; stateDays: number; habits: number; }
@Extend(Button)
function lifeControl() {
  .height('auto').constraintSize({ minHeight: 44, minWidth: 44 }).borderRadius(6)
  .backgroundColor(Color.Transparent).fontColor($r('app.color.v4_accent'))
  .focusBox({ strokeColor: ColorMetrics.resourceColor($r('app.color.v4_focus')), strokeWidth: LengthMetrics.vp(2) })
}

@Component
export struct LifeWorkspace {
  home: string = 'daily';
  route: LifeRoute = {};
  controller: LifePageController = new LifePageController();
  @State journal: Journal = newJournal();
  @State screen: string = 'daily';
  @State day: string = dayKey(new Date());
  @State today: string = dayKey(new Date());
  @State period: string = 'week';
  @State reviewPeriod: string = 'week';
  @State reviewDay: string = dayKey(new Date());
  @State filter: string = 'all';
  @State loaded: boolean = false;
  @State notice: string = '';
  @State deleting: boolean = false;
  @State title: string = '';
  @State draftDay: string = '';
  @State start: string = '';
  @State end: string = '';
  @State kind: string = 'plan';
  @State weekdays: number[] = [];
  @State mood: number = 0;
  @State energy: number = 0;
  @State note: string = '';
  @State detail: LifeTask | undefined = undefined;
  private folder: string = '';
  private expected: string = '';
  private occurrenceExpected: string = '';
  private editingId: string = '';
  private base: string = '';
  private returnScreen: string = 'plans';
  private clock: number = -1;
  private stop: () => void = (): void => {};
  private discardOpen: boolean = false;

  aboutToAppear(): void {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.folder = context.filesDir;
    if (this.route.day && this.allowed(this.route.day)) { this.day = this.route.day; }
    this.period = this.route.month ? 'month' : 'week';
    this.reviewPeriod = this.period; this.reviewDay = this.day > this.today ? this.today : this.day;
    this.screen = this.route.review || this.route.screen === 'recap' ? 'review' : this.route.month ? 'plans' : this.home;
    this.controller.back = (): boolean => { this.back(); return true; };
    this.controller.refresh = (): void => { this.reload(); this.startClock(); };
    this.controller.hide = (): void => { this.stopClock(); };
    this.stop = watchLifeUndo((): void => { this.reload(); });
    this.reload(); this.startClock();
  }
  aboutToDisappear(): void { this.stop(); this.stopClock(); }
  private startClock(): void {
    this.stopClock(); this.clock = setInterval((): void => { this.today = dayKey(new Date()); }, 15000);
  }
  private stopClock(): void { if (this.clock >= 0) { clearInterval(this.clock); this.clock = -1; } }
  private reload(): void {
    this.today = dayKey(new Date());
    try {
      this.journal = loadJournal(this.folder); this.loaded = true;
      if (this.screen === 'detail' && this.detail && !this.deleting) {
        const current = lifeTasks(this.journal, this.detail.day).find((row: LifeTask): boolean => row.id === this.detail?.id && row.seriesId === this.detail?.seriesId);
        if (current) { this.detail = current; this.occurrenceExpected = current.seriesId ? seriesOccurrencesSnapshot(this.journal, current.seriesId) : ''; }
        else { this.screen = 'plans'; this.notice = '这条事项已移除，已显示最新计划'; }
      }
    } catch { this.loaded = false; this.notice = '本机生活记录读取失败，请重试或从有效备份恢复；当前不能保存'; }
    // Never reset draft, expected versions, selected date or period when returning to this page.
  }
  private allowed(day: string): boolean { return validDay(day) && day >= '1900-01-01' && day <= '2099-12-31'; }
  private state(day: string = this.day): DailyState | undefined { return this.journal.life?.states.find((row: DailyState): boolean => row.day === day); }
  private tasks(): LifeTask[] { return lifeTasks(this.journal, this.day); }
  private shownTasks(): LifeTask[] { return this.tasks().filter((task: LifeTask): boolean => this.filter === 'all' || task.status === this.filter); }
  private habits(): LifeTask[] { return this.tasks().filter((task: LifeTask): boolean => task.kind === 'habit'); }
  private taskCount(): string {
    const tasks = this.tasks(); return `${tasks.filter((task: LifeTask): boolean => task.status === 'done').length} / ${tasks.length} 项已完成 · ${tasks.filter((task: LifeTask): boolean => task.status === 'skipped').length} 项跳过`;
  }
  private status(task: LifeTask): string { return task.status === 'done' ? '已完成' : task.status === 'skipped' ? '已跳过' : '待办'; }
  private frequency(series: HabitSeries): string { return series.weekdays.length === 7 ? '每天' : `每周${series.weekdays.map((n: number): string => '一二三四五六日'.charAt(n - 1)).join('、')}`; }
  private taskMeta(task: LifeTask): string {
    return `${task.seriesId ? `${task.kind === 'habit' ? '习惯' : '重复计划'} · ${this.frequency(JSON.parse(task.seriesSnapshot) as HabitSeries)}` : '单次计划'} · ${this.status(task)}`;
  }
  private draft(): string {
    const value: LifeDraft = { title: this.title, date: this.draftDay, start: this.start, end: this.end, kind: this.kind,
      weekdays: this.weekdays, mood: this.mood, energy: this.energy, note: this.note };
    return JSON.stringify(value);
  }
  private isForm(): boolean { return ['state', 'single', 'series', 'move'].includes(this.screen); }
  private leave(action: () => void): void {
    if (this.isForm() && this.draft() !== this.base) {
      if (this.discardOpen) { return; }
      this.discardOpen = true;
      this.getUIContext().showAlertDialog({ title: '还有未保存的内容', message: '继续填写，或只放弃这一次草稿。已保存记录不会改变。',
        primaryButton: { value: '继续填写', action: (): void => { this.discardOpen = false; } },
        secondaryButton: { value: '放弃草稿', action: (): void => { this.discardOpen = false; this.deleting = false; this.base = this.draft(); action(); } },
        cancel: (): void => { this.discardOpen = false; } });
    } else { this.deleting = false; action(); }
  }
  private back(): void {
    if (this.deleting) { this.deleting = false; return; }
    if (this.screen === 'detail' || this.screen === 'rules') { this.screen = 'plans'; return; }
    if (this.isForm()) { this.leave((): void => { this.screen = this.returnScreen; this.notice = ''; }); return; }
    if (this.screen !== this.home) { this.screen = this.home; return; }
    this.getUIContext().getRouter().back();
  }
  private navigate(screen: string): void { this.leave((): void => { this.screen = screen; this.notice = ''; }); }
  private selectDay(day: string): void {
    if (!this.allowed(day)) { this.notice = '请选择 1900 至 2099 年之间的有效日期'; return; }
    this.leave((): void => { this.day = day; this.notice = ''; });
  }
  private picker(field: string): void {
    if (field === 'start' && this.expected) { return; }
    const current = field === 'day' ? this.day : field === 'start' ? this.start : field === 'end' ? this.end : this.draftDay;
    this.getUIContext().showDatePickerDialog({ start: new Date('1900-01-01T12:00:00'), end: new Date('2099-12-31T12:00:00'),
      selected: new Date(`${this.allowed(current) ? current : this.today}T12:00:00`),
      onDateAccept: (value: Date): void => {
        const day = dayKey(value); if (!this.allowed(day)) { this.notice = '请选择有效日期'; return; }
        if (field === 'day') { this.selectDay(day); } else if (field === 'start') { this.start = day; }
        else if (field === 'end') { this.end = day; } else { this.draftDay = day; }
      } });
  }
  private dates(anchor: string, period: string): string[] {
    if (period === 'week') { return weekDates(anchor); }
    const dates: string[] = []; let day = anchor.slice(0, 7) + '-01';
    while (day.slice(0, 7) === anchor.slice(0, 7)) { dates.push(day); day = shiftDay(day, 1); }
    return dates;
  }
  private nextPeriod(anchor: string, period: string, delta: number): string {
    if (period === 'week') { return shiftDay(anchor, delta * 7); }
    const first = new Date(`${anchor.slice(0, 7)}-01T12:00:00`); first.setMonth(first.getMonth() + delta); return dayKey(first);
  }
  private canPeriod(delta: number, review: boolean): boolean {
    const next = this.nextPeriod(review ? this.reviewDay : this.day, review ? this.reviewPeriod : this.period, delta);
    return this.allowed(next) && (!review || this.dates(next, this.reviewPeriod)[0] <= this.today);
  }
  private stepPeriod(delta: number, review: boolean): void {
    if (!this.canPeriod(delta, review)) { return; }
    if (review) { this.reviewDay = this.nextPeriod(this.reviewDay, this.reviewPeriod, delta); }
    else { this.selectDay(this.nextPeriod(this.day, this.period, delta)); }
  }
  private periodTitle(review: boolean): string {
    const anchor = review ? this.reviewDay : this.day; const period = review ? this.reviewPeriod : this.period;
    const dates = this.dates(anchor, period);
    return period === 'month' ? `${anchor.slice(0, 4)} 年 ${Number(anchor.slice(5, 7))} 月` : `${dates[0]} — ${dates[6].slice(5)}`;
  }
  private calendarRows(): string[][] {
    const days = this.dates(this.day, this.period); const cells: string[] = [];
    if (this.period === 'month') { const offset = (new Date(`${days[0]}T12:00:00`).getDay() + 6) % 7; for (let i = 0; i < offset; i++) { cells.push(''); } }
    cells.push(...days); while (cells.length % 7) { cells.push(''); }
    const rows: string[][] = []; for (let i = 0; i < cells.length; i += 7) { rows.push(cells.slice(i, i + 7)); } return rows;
  }
  private dayContent(day: string): boolean { return !!day && (!!this.state(day) || lifeTasks(this.journal, day).length > 0); }
  private openState(): void {
    if (!this.loaded || this.day > this.today) { return; }
    const row = this.state(); this.expected = row ? JSON.stringify(row) : ''; this.editingId = this.day;
    this.draftDay = this.day; this.mood = row?.mood ?? 0; this.energy = row?.energy ?? 0; this.note = row?.note ?? '';
    this.returnScreen = 'daily'; this.screen = 'state'; this.beginDraft();
  }
  private openSingle(task?: LifeTask): void {
    if (!this.loaded) { return; }
    const row = task ? JSON.parse(task.snapshot) as WeekPlan : undefined;
    this.editingId = row?.id ?? uniqueId(); this.expected = task?.snapshot ?? ''; this.title = row?.title ?? '';
    this.draftDay = row?.day ?? this.day; this.returnScreen = 'plans'; this.screen = 'single'; this.beginDraft();
  }
  private openDetail(task: LifeTask): void {
    this.detail = task; this.occurrenceExpected = task.seriesId ? seriesOccurrencesSnapshot(this.journal, task.seriesId) : '';
    this.screen = 'detail'; this.deleting = false; this.notice = '';
  }
  private openRule(rule: HabitSeries): void {
    const occurrence = this.journal.life?.occurrences.find((item: HabitOccurrence): boolean => item.id === `${rule.id}:${this.day}`);
    this.detail = { id: `${rule.id}:${this.day}`, day: this.day, title: rule.title, status: occurrence?.status ?? 'pending', seriesId: rule.id,
      kind: rule.kind, snapshot: occurrence ? JSON.stringify(occurrence) : '', seriesSnapshot: JSON.stringify(rule) };
    this.openSeries(true);
  }
  private openSeries(existing: boolean): void {
    if (!this.loaded) { return; }
    const row = existing && this.detail?.seriesId ? JSON.parse(this.detail.seriesSnapshot) as HabitSeries : undefined;
    this.editingId = row?.id ?? uniqueId(); this.expected = row ? JSON.stringify(row) : ''; this.title = row?.title ?? '';
    this.start = row?.startDay ?? this.day; this.end = row?.endDay ?? ''; this.kind = row?.kind ?? 'plan';
    this.weekdays = row ? row.weekdays.slice() : [(new Date(`${this.day}T12:00:00`).getDay() + 6) % 7 + 1];
    this.occurrenceExpected = seriesOccurrencesSnapshot(this.journal, this.editingId);
    this.returnScreen = 'plans'; this.screen = 'series'; this.beginDraft();
  }
  private openMove(): void {
    if (!this.detail || this.detail.status !== 'pending' || !this.detail.seriesId) { return; }
    this.draftDay = this.allowed(shiftDay(this.detail.day, 1)) ? shiftDay(this.detail.day, 1) : this.detail.day; this.returnScreen = 'detail'; this.screen = 'move'; this.beginDraft();
  }
  private reopenLatest(): void {
    const target = this.screen; const id = this.editingId; const task = this.detail;
    this.leave((): void => {
      this.reload(); if (!this.loaded) { return; }
      if (target === 'state') { this.day = this.draftDay; this.openState(); }
      else if (target === 'single') {
        const row = this.journal.plans.find((item: WeekPlan): boolean => item.id === id);
        if (row) { const current = lifeTasks(this.journal, row.day).find((item: LifeTask): boolean => !item.seriesId && item.id === id); this.openSingle(current); }
        else { this.screen = 'plans'; this.notice = '该单次计划已不存在，请重新添加'; }
      } else if (target === 'series') {
        const rule = this.journal.life?.series.find((item: HabitSeries): boolean => item.id === id);
        if (rule) {
          const occurrence = this.journal.life?.occurrences.find((item: HabitOccurrence): boolean => item.id === `${rule.id}:${this.day}`);
          this.detail = { id: `${rule.id}:${this.day}`, day: this.day, title: rule.title, status: occurrence?.status ?? 'pending', seriesId: rule.id,
            kind: rule.kind, snapshot: occurrence ? JSON.stringify(occurrence) : '', seriesSnapshot: JSON.stringify(rule) };
          this.openSeries(true);
        } else { this.screen = 'plans'; this.notice = '该系列已不存在，请重新添加'; }
      } else if (task?.seriesId) {
        const current = lifeTasks(this.journal, task.day).find((item: LifeTask): boolean => item.id === task.id && item.seriesId === task.seriesId);
        if (current) { this.openDetail(current); if (target === 'move') { this.openMove(); } }
        else { this.screen = 'plans'; this.notice = '该系列或实例已不存在，请重新查看'; }
      } else { this.screen = 'plans'; }
    });
  }
  private beginDraft(): void { this.deleting = false; this.notice = ''; this.base = this.draft(); }
  private apply(action: () => Journal, day: string, screen: string): void {
    if (!this.loaded) { this.notice = '请先重新读取本机资料'; return; }
    try {
      this.journal = action(); this.day = day; this.screen = screen; this.deleting = false; this.notice = ''; this.base = this.draft();
    } catch (error) { this.notice = error instanceof Error ? error.message : '保存失败，填写已保留，请重试'; }
  }
  private save(): void {
    if (this.screen === 'state') {
      const row: DailyState = { id: this.draftDay, day: this.draftDay, mood: this.mood || null, energy: this.energy || null, note: this.note.trim() };
      this.apply((): Journal => saveLifeState(this.folder, row, this.expected), row.day, 'daily');
    } else if (this.screen === 'single') {
      const row: WeekPlan = { id: this.editingId, day: this.draftDay, title: this.title.trim(), done: this.expected ? (JSON.parse(this.expected) as WeekPlan).done : false };
      this.apply((): Journal => saveSinglePlan(this.folder, row, this.expected), row.day, 'plans');
    } else if (this.screen === 'series') {
      const row: HabitSeries = { id: this.editingId, title: this.title.trim(), kind: this.kind, startDay: this.start, endDay: this.end, weekdays: this.weekdays.slice().sort((a: number, b: number): number => a - b) };
      this.apply((): Journal => saveLifeSeries(this.folder, row, this.expected), this.expected ? this.day : row.startDay, 'plans');
    } else if (this.screen === 'move' && this.detail) {
      const task = this.detail; this.apply((): Journal => moveLifeOccurrence(this.folder, task, this.draftDay), this.draftDay, 'plans');
    }
  }
  private toggle(task: LifeTask, status: string = ''): void {
    const next = status || (task.status === 'pending' ? 'done' : 'pending');
    this.apply((): Journal => changeLifeTask(this.folder, task, next), task.day, this.screen);
    if (!this.notice && this.screen === 'detail') {
      const updated = this.tasks().find((row: LifeTask): boolean => row.id === task.id && row.seriesId === task.seriesId); if (updated) { this.openDetail(updated); }
    }
  }
  private deleteCurrent(): void {
    if (this.screen === 'state') { this.apply((): Journal => deleteLifeState(this.folder, this.editingId, this.expected), this.draftDay, 'daily'); }
    else if (this.screen === 'single') { this.apply((): Journal => deleteSinglePlan(this.folder, this.editingId, this.expected), this.draftDay, 'plans'); }
    else {
      const rule = this.screen === 'series' ? JSON.parse(this.expected) as HabitSeries : this.detail ? JSON.parse(this.detail.seriesSnapshot) as HabitSeries : undefined;
      if (rule) { this.apply((): Journal => deleteLifeSeries(this.folder, rule, this.occurrenceExpected), this.day, 'plans'); }
    }
  }
  private deleteText(): string {
    return this.screen === 'state' ? '只删除这天的心情、精力和短记，事项与健康记录保留。' : this.screen === 'single' ? '只删除这条单次计划。' :
      `将删除整个重复规则与 ${(JSON.parse(this.occurrenceExpected || '[]') as HabitOccurrence[]).length} 条完成／跳过记录。改期另建的独立计划保留。`;
  }
  private reviewRows(): DailyState[] {
    const days = this.dates(this.reviewDay, this.reviewPeriod);
    return (this.journal.life ?? emptyLife()).states.filter((row: DailyState): boolean => row.day <= this.today && days.includes(row.day))
      .sort((a: DailyState, b: DailyState): number => b.day.localeCompare(a.day));
  }
  private reviewSummary(): LifeReviewSummary {
    const rows = this.reviewRows(); const moods = rows.filter((row: DailyState): boolean => row.mood !== null);
    const energies = rows.filter((row: DailyState): boolean => row.energy !== null); const days = this.dates(this.reviewDay, this.reviewPeriod);
    const life = this.journal.life ?? emptyLife();
    return { mood: moods.length ? (moods.reduce((sum: number, row: DailyState): number => sum + (row.mood ?? 0), 0) / moods.length).toFixed(1) : '—', moodDays: moods.length,
      energy: energies.length ? (energies.reduce((sum: number, row: DailyState): number => sum + (row.energy ?? 0), 0) / energies.length).toFixed(1) : '—', energyDays: energies.length,
      stateDays: rows.length, habits: life.occurrences.filter((row: HabitOccurrence): boolean => row.status === 'done' && row.day <= this.today && days.includes(row.day) && life.series.some((rule: HabitSeries): boolean => rule.id === row.seriesId && rule.kind === 'habit')).length };
  }
  private healthSummary(): string {
    const data = periodTrend(this.journal, this.reviewDay, this.reviewPeriod);
    const rows = data.days.filter((row: TrendDay): boolean => row.day <= this.today);
    const water = rows.reduce((sum: number, row: TrendDay): number => sum + row.water, 0); const waterDays = rows.filter((row: TrendDay): boolean => row.water > 0).length;
    const sleep = rows.reduce((sum: number, row: TrendDay): number => sum + row.sleep, 0); const sleepDays = rows.filter((row: TrendDay): boolean => row.sleep > 0).length;
    return `自炊 ${rows.reduce((sum: number, row: TrendDay): number => sum + row.mealsCooked, 0)} 餐\n饮水 ${water} mL · ${waterDays} 天有记录${waterDays ? ` · 日均 ${Math.round(water / waterDays)} mL` : ''}\n睡眠 ${sleepDays} 天有记录${sleepDays ? ` · 日均 ${(sleep / sleepDays / 60).toFixed(1)} 小时` : ''}\n运动累计 ${rows.reduce((sum: number, row: TrendDay): number => sum + row.exercise, 0)} 分钟`;
  }
  private openRecords(day: string): void {
    if (!this.allowed(day) || day > this.today) { return; }
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { historyDay: day } });
  }
  private heading(): string {
    if (this.screen === 'daily') { return '生活状态'; } if (this.screen === 'plans') { return '计划'; }
    if (this.screen === 'rules') { return '重复规则'; }
    if (this.screen === 'review') { return '生活回顾'; } if (this.screen === 'detail') { return '事项详情'; }
    if (this.screen === 'state') { return this.expected ? '编辑状态' : '记下状态'; }
    if (this.screen === 'single') { return this.expected ? '编辑计划' : '新增计划'; }
    if (this.screen === 'series') { return this.expected ? '编辑整个系列' : '重复事项或习惯'; } return '这一次改期';
  }
  private footerLabel(): string {
    if (this.screen === 'daily') { return this.day > this.today ? '安排这一天' : this.state() ? '修改状态' : '记下当天状态'; }
    if (this.screen === 'rules') { return '添加重复事项或习惯'; }
    if (this.screen === 'plans') { return '＋ 新增计划'; } if (this.screen === 'review') { return '回到当天状态'; }
    if (this.screen === 'detail') { return this.day > this.today ? '返回计划' : this.detail?.status === 'done' ? '撤销这次完成' : this.detail?.status === 'skipped' ? '恢复为待办' : '完成这一次'; }
    return this.screen === 'state' ? '保存当天状态' : this.screen === 'single' ? '保存计划' : this.screen === 'move' ? '确认这一次改期' : this.expected ? '保存整个系列' : '建立重复事项';
  }
  private primary(): void {
    if (this.screen === 'daily') { if (this.day > this.today) { this.screen = 'plans'; } else { this.openState(); } }
    else if (this.screen === 'rules') { this.openSeries(false); }
    else if (this.screen === 'plans') { this.openSingle(); } else if (this.screen === 'review') { this.screen = 'daily'; }
    else if (this.screen === 'detail') { if (this.day > this.today) { this.screen = 'plans'; } else if (this.detail) { this.toggle(this.detail); } }
    else { this.save(); }
  }

  @Builder
  line() { Divider().color($r('app.color.v4_rule')) }
  @Builder
  label(text: string) { Text(text).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%').margin({ top: 20, bottom: 8 }) }
  @Builder
  hint(text: string) { Text(text).fontSize(14).fontColor($r('app.color.v4_muted')).lineHeight(25).width('100%').margin({ top: 6, bottom: 10 }) }
  @Builder
  section(text: string) { Text(text).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%').margin({ top: 24, bottom: 12 }) }
  @Builder
  textLink(text: string, action: () => void) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 8 }) {
        Text(text).fontSize(15).fontColor($r('app.color.v4_accent')).layoutWeight(1)
        Image($r('app.media.v4_right')).width(18).height(18)
      }.width('100%').padding({ top: 10, bottom: 10 })
    }.lifeControl().width('100%').constraintSize({ minHeight: 56 }).padding(0).onClick(action)
  }
  @Builder
  iconButton(back: boolean, name: string, enabled: boolean, action: () => void) {
    Button({ type: ButtonType.Normal }) {
      Image(back ? $r('app.media.v4_back') : $r('app.media.v4_right')).width(22).height(22)
    }.lifeControl().width(44).padding(0).enabled(enabled).opacity(enabled ? 1 : 0.4).accessibilityText(name).onClick(action)
  }
  @Builder
  periodSwitch(review: boolean) {
    Row({ space: 2 }) {
      ForEach(['week', 'month'], (value: string) => {
        Button(value === 'week' ? '周' : '月', { type: ButtonType.Normal }).lifeControl().fontSize(14).padding({ left: 10, right: 10 })
          .backgroundColor((review ? this.reviewPeriod : this.period) === value ? $r('app.color.v4_surface') : Color.Transparent)
          .accessibilityText(`${value === 'week' ? '周' : '月'}视图${(review ? this.reviewPeriod : this.period) === value ? '，已选中' : ''}`)
          .onClick((): void => { if (review) { this.reviewPeriod = value; } else { this.period = value; } })
      }, (value: string): string => value)
    }.padding(3).borderRadius(10).backgroundColor($r('app.color.v4_warm'))
  }
  @Builder
  rangeBar(review: boolean) {
    Row({ space: 4 }) {
      this.iconButton(true, '上一期间', this.canPeriod(-1, review), (): void => { this.stepPeriod(-1, review); })
      Text(this.periodTitle(review)).fontSize(15).fontWeight(FontWeight.Medium).textAlign(TextAlign.Center)
        .fontColor($r('app.color.v4_ink')).layoutWeight(1)
      this.iconButton(false, '下一期间', this.canPeriod(1, review), (): void => { this.stepPeriod(1, review); })
    }.width('100%').constraintSize({ minHeight: 52 }).margin({ top: 4, bottom: 8 })
  }
  private canNextDay(): boolean { return this.day < '2099-12-31'; }
  @Builder
  dateNavigation() {
    Row({ space: 4 }) {
      this.iconButton(true, '前一天', this.day > '1900-01-01', (): void => { this.selectDay(shiftDay(this.day, -1)); })
      Button(this.day, { type: ButtonType.Normal }).lifeControl().fontSize(16).layoutWeight(1).padding({ left: 2, right: 2 })
        .fontColor($r('app.color.v4_ink')).accessibilityText(`查看日期 ${this.day}，选择日期`).onClick((): void => { this.picker('day'); })
      this.iconButton(false, '后一天', this.canNextDay(), (): void => { this.selectDay(shiftDay(this.day, 1)); })
    }.width('100%').constraintSize({ minHeight: 52 }).margin({ top: 4, bottom: 8 })
    this.hint(`${this.day} · 周${'一二三四五六日'.charAt((new Date(`${this.day}T12:00:00`).getDay() + 6) % 7)}${this.day === this.today ? ' · 今天' : this.day > this.today ? ' · 未来安排' : ''}`)
  }
  @Builder
  calendar() {
    Scroll() {
      Column({ space: 0 }) {
        Row() {
          ForEach([1, 2, 3, 4, 5, 6, 7], (value: number) => {
            Text('一二三四五六日'.charAt(value - 1)).layoutWeight(1).textAlign(TextAlign.Center).fontSize(13).fontColor($r('app.color.v4_muted')).padding({ top: 4, bottom: 6 })
          }, (value: number): string => String(value))
        }.width('100%')
        ForEach(this.calendarRows(), (days: string[], index: number) => {
          Row({ space: 2 }) {
            ForEach(days, (date: string, col: number) => {
              if (date) {
                Button({ type: ButtonType.Normal }) {
                  Column({ space: 4 }) {
                    Text(String(Number(date.slice(-2)))).fontSize(16)
                      .fontColor(date === this.day ? $r('app.color.v4_on_primary') : date > this.today ? $r('app.color.v4_accent') : $r('app.color.v4_ink'))
                    Circle().width(4).height(4).fill(this.dayContent(date) ? date === this.day ? $r('app.color.v4_on_primary') : $r('app.color.v4_accent') : Color.Transparent)
                  }.padding({ top: 9, bottom: 9 })
                }.lifeControl().layoutWeight(1).constraintSize({ minHeight: this.period === 'week' ? 68 : 50, minWidth: 44 }).padding(0).borderRadius(8)
                  .backgroundColor(date === this.day ? $r('app.color.v4_check') : Color.Transparent)
                  .border({ width: date === this.today && date !== this.day ? 1 : 0, color: $r('app.color.v4_accent') })
                  .enabled(this.allowed(date)).accessibilityText(`${date}，${lifeTasks(this.journal, date).length} 项安排${this.state(date) ? '，有状态记录' : ''}${date === this.day ? '，已选中' : ''}`)
                  .onClick((): void => { this.selectDay(date); })
              } else { Row().layoutWeight(1).constraintSize({ minWidth: 44 }) }
            }, (date: string, col: number): string => `${index}:${col}:${date}`)
          }.width('100%')
        }, (days: string[], index: number): string => `${index}:${days.join(',')}`)
      }.width('100%').constraintSize({ minWidth: 320 })
    }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).width('100%').margin({ bottom: 12 })
  }
  @Builder
  scoreSummary(label: string, value: number | null) {
    Column({ space: 6 }) {
      Text(label).fontSize(14).fontColor($r('app.color.v4_muted'))
      Row({ space: 6 }) {
        Text(value ? String(value) : '—').fontSize(26).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
        Text(value ? '/ 5' : '未记录').fontSize(13).fontColor($r('app.color.v4_muted'))
      }
      if (value) {
        Text((label === '心情' ? ['很低落', '有点低落', '平平常常', '还不错', '很好'] : ['很疲惫', '有点累', '一般', '有精神', '很充沛'])[value - 1])
          .fontSize(13).fontColor($r('app.color.v4_muted'))
      }
    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
  }
  @Builder
  dailyPage() {
    this.dateNavigation()
    this.section('当天状态')
    if (this.day > this.today) {
      this.hint('这天还没到。可以先安排计划，心情和精力等当天再记。')
    } else if (this.state()) {
      Row({ space: 20 }) {
        this.scoreSummary('心情', this.state()?.mood ?? null)
        this.scoreSummary('精力', this.state()?.energy ?? null)
      }.width('100%').padding({ top: 18, bottom: 22 }).border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') })
      Text(this.state()?.note || '这天没有写短记。').fontSize(this.state()?.note ? 17 : 15).lineHeight(32)
        .fontColor(this.state()?.note ? $r('app.color.v4_ink') : $r('app.color.v4_muted')).width('100%').padding({ top: 16, bottom: 22 })
      this.line()
    } else {
      Text('这天感觉怎么样？').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).margin({ top: 20 })
      this.hint('记一个分数，或写一两句话。心情、精力和短记都可以单独保存。')
    }
    this.section('这天的安排')
    Text(this.taskCount()).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%').padding({ top: 16, bottom: 16 })
      .border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') })
    this.textLink('查看全部事项', (): void => { this.navigate('plans'); })
    if (this.habits().length) {
      this.section('习惯 · 只记这一天')
      ForEach(this.habits(), (task: LifeTask) => {
        Row({ space: 12 }) {
          Button({ type: ButtonType.Normal }) {
            Column({ space: 4 }) {
              Text(task.title).fontSize(16).fontColor($r('app.color.v4_ink')).width('100%')
              Text(this.taskMeta(task)).fontSize(13).fontColor($r('app.color.v4_muted')).width('100%')
            }.padding({ top: 12, bottom: 12 })
          }.lifeControl().layoutWeight(1).padding(0).onClick((): void => { this.openDetail(task); })
          Button(task.status === 'done' ? '撤销完成' : task.status === 'skipped' ? '恢复待办' : '打卡', { type: ButtonType.Normal })
            .lifeControl().fontSize(14).padding({ left: 5, right: 5 }).enabled(this.day <= this.today).onClick((): void => { this.toggle(task); })
        }.width('100%').constraintSize({ minHeight: 68 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
      }, (task: LifeTask): string => `${task.seriesId ? 'series' : 'single'}:${task.id}`)
    }
    if (this.day <= this.today) { this.textLink('查看当天健康与餐食记录', (): void => { this.openRecords(this.day); }) }
  }
  @Builder
  taskCircle(task: LifeTask) {
    if (task.status === 'done') {
      Image($r('app.media.v4_selected')).width(24).height(24)
    } else {
      Row() {
        if (task.status === 'skipped') { Image($r('app.media.v4_minus')).width(17).height(17) }
      }.width(24).height(24).borderRadius(12).justifyContent(FlexAlign.Center)
        .border({ width: 1.5, color: $r('app.color.v4_outline') })
    }
  }
  @Builder
  taskRow(task: LifeTask) {
    Row({ space: 8 }) {
      Button({ type: ButtonType.Normal }) { this.taskCircle(task) }.lifeControl().width(44).padding(0).enabled(this.day <= this.today)
        .accessibilityText(`${task.title}，${this.status(task)}，${task.status === 'done' ? '撤销完成' : task.status === 'skipped' ? '恢复待办' : '标为完成'}`)
        .onClick((): void => { this.toggle(task); })
      Button({ type: ButtonType.Normal }) {
        Row({ space: 8 }) {
          Column({ space: 5 }) {
            Text(task.title).fontSize(17).fontColor(task.status === 'pending' ? $r('app.color.v4_ink') : $r('app.color.v4_muted')).width('100%')
            Text(this.taskMeta(task)).fontSize(13).fontColor($r('app.color.v4_muted')).width('100%')
          }.layoutWeight(1).padding({ top: 12, bottom: 12 })
          Image($r('app.media.v4_right')).width(17).height(17)
        }.width('100%')
      }.lifeControl().layoutWeight(1).padding(0).onClick((): void => { this.openDetail(task); })
    }.width('100%').constraintSize({ minHeight: 76 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
  }
  @Builder
  plansPage() {
    this.rangeBar(false)
    this.calendar()
    Row({ space: 8 }) {
      Button(this.day, { type: ButtonType.Normal }).lifeControl().fontSize(17).fontColor($r('app.color.v4_ink')).layoutWeight(1).padding(0)
        .accessibilityText(`选中 ${this.day}，选择日期`).onClick((): void => { this.picker('day'); })
      Button(this.day === this.today ? '今天' : '回今天', { type: ButtonType.Normal }).lifeControl().fontSize(14).padding({ left: 6, right: 6 })
        .onClick((): void => { this.selectDay(this.today); })
    }.width('100%')
    Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
      ForEach(['all', 'pending', 'done'], (value: string, index: number) => {
        Button(['全部', '待办', '已完成'][index], { type: ButtonType.Normal }).lifeControl().fontSize(15).padding({ left: 5, right: 5 }).margin({ right: 8 })
          .fontColor(this.filter === value ? $r('app.color.v4_accent') : $r('app.color.v4_muted'))
          .border({ width: { bottom: this.filter === value ? 2 : 0 }, color: $r('app.color.v4_accent') }).borderRadius(0)
          .accessibilityText(`${['全部', '待办', '已完成'][index]}${this.filter === value ? '，已选中' : ''}`).onClick((): void => { this.filter = value; })
      }, (value: string): string => value)
    }.width('100%').margin({ top: 10, bottom: 4 })
    this.hint(this.taskCount())
    this.line()
    ForEach(this.shownTasks(), (task: LifeTask) => { this.taskRow(task) }, (task: LifeTask): string => task.id)
    if (!this.shownTasks().length) {
      this.section(this.tasks().length ? '这里没有符合的事项' : '这天还没有安排')
      this.hint(this.tasks().length ? '切换“全部”查看其他状态。' : '先安排一件小事，按自己的节奏来。')
    }
    if (this.day > this.today) { this.hint('可以提前安排，日期到后再完成或打卡。') }
    this.textLink('管理全部重复规则', (): void => { this.screen = 'rules'; })
    this.textLink('查看当天状态', (): void => { this.navigate('daily'); })
    this.textLink('生活、餐食与健康回顾', (): void => { this.reviewDay = this.day > this.today ? this.today : this.day; this.screen = 'review'; })
  }
  @Builder
  rulesPage() {
    this.hint('包括尚未开始和已经结束的系列。编辑影响整个系列及统计归类；已保存的打卡日期必须保留在规则内。')
    ForEach(this.journal.life?.series ?? [], (rule: HabitSeries) => {
      this.textLink(rule.title, (): void => { this.openRule(rule); })
      this.hint(`${rule.kind === 'habit' ? '习惯' : '重复计划'} · ${this.frequency(rule)}\n${rule.startDay} — ${rule.endDay || '不设结束日期'} · ${(JSON.parse(seriesOccurrencesSnapshot(this.journal, rule.id)) as HabitOccurrence[]).length} 条打卡`)
      this.line()
    }, (rule: HabitSeries): string => rule.id)
    if (!(this.journal.life?.series.length ?? 0)) {
      this.section('还没有重复事项')
      this.hint('可以创建每周计划或习惯，按自己的节奏安排。')
    }
  }
  @Builder
  dateField(label: string, field: string, enabled: boolean = true) {
    this.label(label)
    Button(field === 'start' ? this.start : field === 'end' ? this.end : this.draftDay, { type: ButtonType.Normal })
      .lifeControl().width('100%').fontSize(16).constraintSize({ minHeight: 48 }).padding({ left: 12, right: 12 })
      .fontColor($r('app.color.v4_ink')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).enabled(enabled)
      .accessibilityText(`${label}，${field === 'start' ? this.start : field === 'end' ? this.end : this.draftDay}${enabled ? '，选择日期' : '，保留原日期'}`)
      .onClick((): void => { this.picker(field); })
  }
  @Builder
  titleField(label: string) {
    this.label(label)
    TextInput({ text: this.title, placeholder: '输入要做的事' }).height('auto').constraintSize({ minHeight: 48 }).fontSize(16)
      .fontColor($r('app.color.v4_ink')).placeholderColor($r('app.color.v4_muted')).backgroundColor(Color.Transparent)
      .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).padding(12).accessibilityText(label)
      .onChange((value: string): void => { this.title = value; })
  }
  @Builder
  scoreField(mood: boolean) {
    Row() {
      Text(`${mood ? '心情' : '精力'} · 选填`).fontSize(15).fontColor($r('app.color.v4_ink')).layoutWeight(1)
      Button('清空', { type: ButtonType.Normal }).lifeControl().fontSize(14).padding({ left: 8, right: 0 })
        .onClick((): void => { if (mood) { this.mood = 0; } else { this.energy = 0; } })
    }.width('100%').margin({ top: 16, bottom: 8 })
    Row({ space: 8 }) {
      ForEach([1, 2, 3, 4, 5], (value: number) => {
        Button(String(value), { type: ButtonType.Normal }).lifeControl().layoutWeight(1).constraintSize({ minHeight: 48, minWidth: 44 }).fontSize(18).padding(0)
          .fontColor((mood ? this.mood : this.energy) === value ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
          .backgroundColor((mood ? this.mood : this.energy) === value ? $r('app.color.v4_check') : Color.Transparent)
          .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
          .accessibilityText(`${mood ? '心情' : '精力'} ${value} 分，${(mood ? ['很低落', '有点低落', '平平常常', '还不错', '很好'] : ['很疲惫', '有点累', '一般', '有精神', '很充沛'])[value - 1]}${(mood ? this.mood : this.energy) === value ? '，已选中' : ''}`)
          .onClick((): void => { if (mood) { this.mood = value; } else { this.energy = value; } })
      }, (value: number): string => String(value))
    }.width('100%')
    Row() {
      Text(mood ? '1 · 很低落' : '1 · 很疲惫').fontSize(13).fontColor($r('app.color.v4_muted')).layoutWeight(1)
      Text(mood ? '5 · 很好' : '5 · 很充沛').fontSize(13).fontColor($r('app.color.v4_muted'))
    }.width('100%').margin({ top: 8, bottom: 10 })
  }
  @Builder
  deleteControls() {
    if (this.deleting) {
      Column({ space: 8 }) {
        Text('确认删除？').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%')
        this.hint(`${this.deleteText()} 可在成功后的 8 秒内撤销最近一次操作。`)
        Row({ space: 10 }) {
          Button('保留', { type: ButtonType.Normal }).lifeControl().layoutWeight(1).border({ width: 1, color: $r('app.color.v4_outline') })
            .onClick((): void => { this.deleting = false; })
          Button('确认删除', { type: ButtonType.Normal }).lifeControl().layoutWeight(1).backgroundColor($r('app.color.v4_warning')).fontColor($r('app.color.v4_on_warning'))
            .onClick((): void => { this.deleteCurrent(); })
        }.width('100%')
      }.width('100%').padding({ top: 18, bottom: 18 }).border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') }).margin({ top: 20 })
    } else {
      Button(this.screen === 'state' ? '删除当天状态' : this.screen === 'single' ? '删除这条计划' : '删除整个系列', { type: ButtonType.Normal })
        .lifeControl().width('100%').fontSize(15).constraintSize({ minHeight: 48 }).fontColor($r('app.color.v4_warning'))
        .border({ width: { top: 1 }, color: $r('app.color.v4_rule') }).margin({ top: 20 }).onClick((): void => { this.deleting = true; })
    }
  }
  @Builder
  stateForm() {
    this.hint(`${this.draftDay} · ${this.expected ? '修改这天的状态' : '保存到这一天'}`)
    this.scoreField(true)
    this.scoreField(false)
    this.label('短记 · 选填')
    TextArea({ text: this.note, placeholder: '写一两句今天的感受' }).width('100%').constraintSize({ minHeight: 148 })
      .fontSize(17).fontColor($r('app.color.v4_ink')).placeholderColor($r('app.color.v4_muted')).backgroundColor(Color.Transparent)
      .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).padding(12).accessibilityText('当天短记')
      .onChange((value: string): void => { this.note = value; })
    this.hint('至少留下一项。没有选择的分数不计入平均值。')
    if (this.expected) { this.deleteControls() }
  }
  @Builder
  singleForm() {
    this.titleField('要做的事')
    this.dateField('安排日期', 'draft')
    this.section('只安排这一次')
    this.hint(this.expected ? '修改日期会移动这条计划。已完成计划若要移到未来，需先返回撤销完成。' : '可以选择今天、过去或未来的日期。需要固定重复时，使用“重复事项或习惯”。')
    if (this.expected) { this.deleteControls() }
  }
  @Builder
  seriesForm() {
    if (this.expected) {
      this.section('正在编辑整个系列')
      this.hint(`标题、类型和重复规则影响整个系列及统计归类。已有 ${(JSON.parse(this.occurrenceExpected) as HabitOccurrence[]).length} 条完成／跳过记录，日期仍需被新规则覆盖。`)
    }
    this.titleField('事项名称')
    this.label('类型')
    Flex({ wrap: FlexWrap.Wrap }) {
      ForEach(['plan', 'habit'], (value: string) => {
        Button(value === 'plan' ? '重复计划' : '习惯 · 计入习惯打卡', { type: ButtonType.Normal }).lifeControl().fontSize(15).padding({ left: 12, right: 12 }).margin({ right: 8, bottom: 8 })
          .backgroundColor(this.kind === value ? $r('app.color.v4_check') : Color.Transparent)
          .fontColor(this.kind === value ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
          .border({ width: 1, color: $r('app.color.v4_outline') }).accessibilityText(`${value === 'plan' ? '重复计划' : '习惯'}${this.kind === value ? '，已选中' : ''}`)
          .onClick((): void => { this.kind = value; })
      }, (value: string): string => value)
    }.width('100%')
    this.dateField('开始日期', 'start', !this.expected)
    if (this.expected) { this.hint('保留原开始日期。若需新的开始日期，请另建系列。') }
    this.label('每周重复 · 至少选择一个星期')
    Scroll() {
      Row({ space: 2 }) {
        ForEach([1, 2, 3, 4, 5, 6, 7], (value: number) => {
          Button('一二三四五六日'.charAt(value - 1), { type: ButtonType.Normal }).lifeControl().layoutWeight(1).constraintSize({ minHeight: 48, minWidth: 44 }).padding(0).fontSize(15)
            .backgroundColor(this.weekdays.includes(value) ? $r('app.color.v4_check') : Color.Transparent)
            .fontColor(this.weekdays.includes(value) ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
            .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(8)
            .accessibilityText(`星期${'一二三四五六日'.charAt(value - 1)}${this.weekdays.includes(value) ? '，已选中' : ''}`)
            .onClick((): void => { this.weekdays = this.weekdays.includes(value) ? this.weekdays.filter((day: number): boolean => day !== value) : this.weekdays.concat(value).sort((a: number, b: number): number => a - b); })
        }, (value: number): string => String(value))
      }.width('100%').constraintSize({ minWidth: 320 })
    }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).width('100%')
    Button('每天', { type: ButtonType.Normal }).lifeControl().fontSize(15).onClick((): void => { this.weekdays = [1, 2, 3, 4, 5, 6, 7]; })
    this.label('结束')
    Row({ space: 8 }) {
      Button('不设结束日期', { type: ButtonType.Normal }).lifeControl().layoutWeight(1).fontSize(15).padding({ left: 4, right: 4 })
        .backgroundColor(!this.end ? $r('app.color.v4_tint') : Color.Transparent).border({ width: 1, color: $r('app.color.v4_outline') })
        .onClick((): void => { this.end = ''; })
      Button('指定日期', { type: ButtonType.Normal }).lifeControl().layoutWeight(1).fontSize(15).padding({ left: 4, right: 4 })
        .backgroundColor(this.end ? $r('app.color.v4_tint') : Color.Transparent).border({ width: 1, color: $r('app.color.v4_outline') })
        .onClick((): void => { this.picker('end'); })
    }.width('100%')
    if (this.end) { this.dateField('结束日期', 'end') }
    this.section('安排预览')
    this.hint(`${this.weekdays.length ? this.frequency({ id: this.editingId, title: this.title, kind: this.kind, startDay: this.start, endDay: this.end, weekdays: this.weekdays }) : '尚未选择星期'}，从 ${this.start} 开始，${this.end ? `${this.end} 结束` : '持续安排'}。`)
    if (this.expected) { this.deleteControls() }
  }
  @Builder
  detailRow(label: string, value: string) {
    Row({ space: 14 }) {
      Text(label).fontSize(15).fontColor($r('app.color.v4_muted'))
      Text(value).fontSize(15).fontColor($r('app.color.v4_ink')).layoutWeight(1).textAlign(TextAlign.End)
    }.width('100%').padding({ top: 16, bottom: 16 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
  }
  @Builder
  detailPage(task: LifeTask) {
    Text(task.title).fontSize(22).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%').margin({ top: 14, bottom: 8 })
    this.detailRow('这一次', task.day)
    this.detailRow('状态', this.status(task))
    this.detailRow('安排', this.taskMeta(task))
    if (task.seriesId) {
      this.section('先处理这一次')
      this.hint(`完成、跳过或改期只影响 ${task.day}。其他日期继续按原规则安排。`)
      Flex({ wrap: FlexWrap.Wrap }) {
        Button(task.status === 'skipped' ? '恢复待办' : '跳过这一次', { type: ButtonType.Normal }).lifeControl().fontSize(15).padding({ left: 10, right: 10 }).margin({ right: 10, bottom: 8 })
          .border({ width: 1, color: $r('app.color.v4_outline') }).enabled(task.day <= this.today && task.status !== 'done')
          .onClick((): void => { this.toggle(task, task.status === 'skipped' ? 'pending' : 'skipped'); })
        Button('这一次改期', { type: ButtonType.Normal }).lifeControl().fontSize(15).padding({ left: 10, right: 10 }).margin({ bottom: 8 })
          .border({ width: 1, color: $r('app.color.v4_outline') }).enabled(task.status === 'pending').onClick((): void => { this.openMove(); })
      }.width('100%').margin({ top: 10, bottom: 10 })
      if (task.status !== 'pending') { this.hint('改期前先恢复待办，已完成或跳过的记录才不会被替换。') }
      this.textLink('编辑整个系列', (): void => { this.openSeries(true); })
      this.deleteControls()
    } else {
      this.hint('编辑日期会移动这条计划。已完成计划若要移到未来，先撤销完成。')
      this.textLink('修改内容或日期', (): void => { this.openSingle(task); })
    }
    if (task.day > this.today) { this.hint('日期到后再完成或打卡。可以提前调整安排。') }
  }
  @Builder
  moveForm() {
    Text(this.detail?.title ?? '这条事项').fontSize(22).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%').margin({ top: 14 })
    this.section(`只改 ${this.detail?.day ?? this.day} 这一次`)
    this.hint('原日期标为“已跳过”，新日期建立独立的单次计划。之后编辑或删除整个系列，不会修改这条独立计划。两项更改一起保存。')
    this.dateField('改到哪一天', 'draft')
    if (this.detail?.seriesId && this.allowed(this.draftDay) && seriesIncludesDay(JSON.parse(this.detail.seriesSnapshot) as HabitSeries, this.draftDay)) {
      this.hint('新日期本来就有这个系列的安排：原重复实例保留，另外建立一条独立单次计划，两条会分别显示。')
    }
  }
  @Builder
  reviewMetric(label: string, value: string, description: string) {
    Column({ space: 6 }) {
      Text(label).fontSize(14).fontColor($r('app.color.v4_muted'))
      Text(value).fontSize(24).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
      Text(description).fontSize(13).fontColor($r('app.color.v4_muted'))
    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
  }
  @Builder
  reviewPage() {
    this.rangeBar(true)
    Column({ space: 20 }) {
      Row({ space: 20 }) {
        this.reviewMetric('平均心情', this.reviewSummary().mood, `${this.reviewSummary().moodDays} 天有分数`)
        this.reviewMetric('平均精力', this.reviewSummary().energy, `${this.reviewSummary().energyDays} 天有分数`)
      }.width('100%')
      Row({ space: 20 }) {
        this.reviewMetric('状态记录', `${this.reviewSummary().stateDays} 天`, '包括只写短记的日期')
        this.reviewMetric('习惯完成', `${this.reviewSummary().habits} 次`, '按习惯与日期计数')
      }.width('100%')
    }.width('100%').padding({ top: 20, bottom: 20 }).border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') })
    this.hint('心情和精力分别按有分数的日期平均，未填项不按 0 分计算；未来记录不计入回顾。')
    this.section('逐日回看')
    ForEach(this.reviewRows(), (row: DailyState) => {
      Button({ type: ButtonType.Normal }) {
        Row({ space: 12 }) {
          Column({ space: 5 }) {
            Text(row.day).fontSize(16).fontColor($r('app.color.v4_ink')).width('100%')
            Text(row.note || '这天没有写短记').fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
          }.layoutWeight(1)
          Column({ space: 5 }) {
            Text(`心情 ${row.mood ?? '—'}`).fontSize(14).fontColor($r('app.color.v4_ink'))
            Text(`精力 ${row.energy ?? '—'}`).fontSize(13).fontColor($r('app.color.v4_muted'))
          }
          Image($r('app.media.v4_right')).width(17).height(17)
        }.width('100%').padding({ top: 14, bottom: 14 })
      }.lifeControl().width('100%').padding(0).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
        .onClick((): void => { this.day = row.day; this.screen = 'daily'; })
    }, (row: DailyState): string => row.id)
    if (!this.reviewRows().length) { this.hint('这段时间还没有状态记录。从一天、一句话开始，以后就能回来看。') }
    this.section('餐食与健康')
    Text(this.healthSummary()).fontSize(15).lineHeight(28).fontColor($r('app.color.v4_ink')).width('100%')
    this.hint('统计沿用本机餐食和健康记录；一餐多道菜只计一餐，睡眠使用已保存的实际分钟。')
    this.textLink('选择日期查看餐食与健康明细', (): void => { this.day = this.reviewDay; this.screen = 'daily'; })
    ForEach(this.dates(this.reviewDay, this.reviewPeriod).filter((date: string): boolean => date <= this.today && this.allowed(date)), (date: string) => {
      this.textLink(`${date} · 日常记录`, (): void => { this.openRecords(date); })
    }, (date: string): string => date)
  }
  build() {
    Column({ space: 0 }) {
      Row({ space: 8 }) {
        this.iconButton(true, '返回', true, (): void => { this.back(); })
        Text(this.heading()).fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        if (this.screen === 'plans' || this.screen === 'review') { this.periodSwitch(this.screen === 'review') }
        if (this.screen === 'daily') {
          Button('回顾', { type: ButtonType.Normal }).lifeControl().fontSize(15).padding({ left: 4, right: 4 })
            .onClick((): void => { this.reviewDay = this.day > this.today ? this.today : this.day; this.screen = 'review'; })
        }
      }.width('100%').constraintSize({ minHeight: 56 }).padding({ left: 10, right: 20 })
      Scroll() {
        Column({ space: 0 }) {
          if (!this.loaded) {
            this.section('本机资料尚未读取')
            this.hint('读取失败时不能录入，以免覆盖已有资料。重新读取不会清空当前草稿。')
            Button('重新读取', { type: ButtonType.Normal }).lifeControl().onClick((): void => { this.notice = ''; this.reload(); })
          } else if (this.screen === 'daily') { this.dailyPage() }
          else if (this.screen === 'plans') { this.plansPage() }
          else if (this.screen === 'rules') { this.rulesPage() }
          else if (this.screen === 'state') { this.stateForm() }
          else if (this.screen === 'single') { this.singleForm() }
          else if (this.screen === 'series') { this.seriesForm() }
          else if (this.screen === 'move') { this.moveForm() }
          else if (this.screen === 'review') { this.reviewPage() }
          else if (this.detail) { this.detailPage(this.detail) }
          if (this.notice) {
            Text(this.notice).fontSize(14).lineHeight(25).fontColor($r('app.color.v4_warning')).width('100%').padding(12)
              .backgroundColor($r('app.color.v4_warm')).borderRadius(10).margin({ top: 12, bottom: 10 })
            if (this.loaded) {
              Button(this.isForm() ? '刷新本机资料（保留填写）' : '刷新本机资料', { type: ButtonType.Normal }).lifeControl().fontSize(14)
                .onClick((): void => { this.reload(); })
              if (this.isForm()) {
                this.hint('刷新保留填写与打开时版本。若目标已更新，可继续保留草稿，或放弃草稿后重新打开最新记录。')
                Button('重新打开最新记录', { type: ButtonType.Normal }).lifeControl().fontSize(14).onClick((): void => { this.reopenLatest(); })
              }
            }
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, bottom: 24 })
      }.layoutWeight(1).width('100%').align(Alignment.Top).scrollBar(BarState.Off)
      Column({ space: 0 }) {
        LifeUndoBar({ folder: this.folder, onChanged: (): void => { this.reload(); } })
        if (!this.deleting && this.loaded) {
          Button(this.footerLabel(), { type: ButtonType.Normal }).lifeControl().width('100%').constraintSize({ minHeight: 50 }).fontSize(16)
            .backgroundColor($r('app.color.v4_primary')).fontColor($r('app.color.v4_on_primary')).borderRadius(12)
            .onClick((): void => { this.primary(); })
          if (this.screen === 'plans') {
            Button('添加重复事项或习惯', { type: ButtonType.Normal }).lifeControl().width('100%').fontSize(15).margin({ top: 4 })
              .onClick((): void => { this.openSeries(false); })
          }
        }
      }.width('100%').padding({ left: 20, right: 20, top: 10, bottom: 14 }).border({ width: { top: 1 }, color: $r('app.color.v4_rule') })
    }.width('100%').height('100%').backgroundColor($r('app.color.v4_bg'))
  }
}
