import { common } from '@kit.AbilityKit';
import { ColorMetrics, LengthMetrics } from '@kit.ArkUI';
import { HealthUndoBar } from '../components/HealthUndoBar';
import { LifeUndoBar } from '../components/LifeUndoBar';
import { MealDetail } from '../data/Catalog';
import { mealSlot } from '../data/Recipes';
import { loadJournal, updateJournal } from '../data/JournalFile';
import { deleteHealthRecord, saveHealthRecord } from '../data/HealthRecordUndo';
import { deleteQuickMeal as deleteQuickMealRecord, endQuickMealUndo, lifeUndoState, watchLifeUndo } from '../data/LifeService';
import { cookedMeals, cookingLogForMeal, mealSlotOccupied, quickMealForSlot, saveQuickMeal as saveQuickMealRecord, slotAt } from '../model/Cooking';
import { journalPhotoIds, recordsForPhoto } from '../model/JournalBackup';
import { CookedMeal, CookingCard, CookingLog, DailyState, HabitEntry, Journal, MealPlan, dayKey, newJournal, shiftDay, sleepMinutes, uniqueId, validDay, validEntry } from '../model/Journal';
import { cookingReviewSummary } from '../model/CookingReview';
import { readAppPreferences } from '../data/AppPreferences';
import { loadCatalogSnapshot, watchCatalog } from '../data/CatalogSync';
import { MealPhotoSelection, chooseAndStoreMealPhoto, removeStoredMealPhoto, storedMealPhotoUri } from '../data/MealPhoto';

interface DayHistoryRoute { historyDay?: string; reminderKind?: string; reminderId?: string; reminderSnapshot?: string; mealRecordSlot?: string; }

@Extend(Button)
function recordControl() {
  .height('auto')
  .constraintSize({ minHeight: 44, minWidth: 44 })
  .padding({ left: 8, right: 8, top: 8, bottom: 8 })
  .fontSize(15)
  .fontColor($r('app.color.v4_accent'))
  .backgroundColor(Color.Transparent)
  .borderRadius(8)
  .focusBox({ strokeColor: ColorMetrics.resourceColor($r('app.color.v4_focus')), strokeWidth: LengthMetrics.vp(2) })
}

@Entry
@Component
struct Today {
  @State data: Journal = newJournal();
  @State page: string = 'history';
  @State day: string = dayKey(new Date());
  @State today: string = dayKey(new Date());
  @State message: string = '';
  @State entryKind: string = 'water';
  @State editing: string = '';
  @State amount: string = '250';
  @State label: string = '步行';
  @State startClock: string = '23:00';
  @State endClock: string = '07:00';
  @State formDay: string = dayKey(new Date());
  @State quickMealName: string = '';
  @State quickMealId: string = '';
  @State quickMealSlot: string = 'lunch';
  @State quickMealMood: number = 0;
  @State quickMealEnergy: number = 0;
  @State quickMealNote: string = '';
  @State quickMealPhotoId: string = '';
  @State quickMealPhotoMime: string = '';
  @State quickMealPhotoChanged: boolean = false;
  private quickMealSaveFailed: boolean = false;
  @State deleteConfirm: boolean = false;
  @State catalog: MealDetail[] = [];
  @State legacyCatalog: MealDetail[] = [];
  private stopWatchingCatalog: () => void = (): void => {};
  private catalogLoadId: number = 0;
  private editingSnapshot: string = '';
  private draftId: string = '';
  private routeEntry: boolean = false;
  private routeReminderId: string = '';
  private routeReminderSnapshot: string = '';
  private quickMealSnapshot: string = '';
  private quickMealBySlot: boolean = false;
  private quickMealState: DailyState | undefined = undefined;
  private stopWatchUndo: () => void = (): void => {};
  private deletedPhotoId: string = '';
  private deletedPhotoMime: string = '';
  private deletedPhotoUntil: number = 0;
  private clockTimer: number = -1;
  private folder: string = '';

  private context(): common.UIAbilityContext { return this.getUIContext().getHostContext() as common.UIAbilityContext; }
  aboutToAppear(): void {
    this.folder = this.context().filesDir;
    this.stopWatchingCatalog();
    this.stopWatchingCatalog = watchCatalog((): void => { this.reloadCatalog(); });
    this.stopWatchUndo();
    this.stopWatchUndo = watchLifeUndo((): void => { this.settleDeletedPhoto(); });
    this.today = dayKey(new Date());
    this.refresh();
    const params = this.getUIContext().getRouter().getParams() as DayHistoryRoute;
    const date = params?.historyDay ?? '';
    this.day = validDay(date) && date >= '1900-01-01' && date <= this.today ? date : this.today;
    if (params?.reminderKind === 'water' || params?.reminderKind === 'sleep' || params?.reminderKind === 'activity') {
      this.routeReminderId = params.reminderId ?? ''; this.routeReminderSnapshot = params.reminderSnapshot ?? '';
      this.form(params.reminderKind === 'activity' ? 'sport' : params.reminderKind, undefined, true);
    } else if (mealSlot(params?.mealRecordSlot ?? '')) {
      this.openQuickMealForm(undefined, params.mealRecordSlot, this.day);
    }
  }
  onPageShow(): void {
    this.today = dayKey(new Date()); this.refresh(); this.reloadCatalog();
    if (this.clockTimer >= 0) { clearInterval(this.clockTimer); }
    this.clockTimer = setInterval((): void => { this.today = dayKey(new Date()); }, 15000);
  }
  onPageHide(): void {
    if (this.clockTimer >= 0) { clearInterval(this.clockTimer); this.clockTimer = -1; }
    endQuickMealUndo(this.folder);
    this.settleDeletedPhoto();
  }
  aboutToDisappear(): void { this.onPageHide(); this.stopWatchUndo(); this.stopWatchingCatalog(); this.catalogLoadId++; }
  private cleanupUnusedPhoto(photoId: string, mime: string): void {
    if (!photoId || !mime) { return; }
    try {
      const journal = loadJournal(this.folder);
      if (recordsForPhoto(journal, photoId).length === 0) { removeStoredMealPhoto(this.folder, photoId, mime); }
    } catch { /* Keep the attachment when the latest journal cannot be read. */ }
  }
  private settleDeletedPhoto(): void {
    if (!this.deletedPhotoId) { return; }
    const state = lifeUndoState(this.folder);
    if (state.visible && state.until === this.deletedPhotoUntil) { return; }
    const photoId = this.deletedPhotoId; const mime = this.deletedPhotoMime;
    this.deletedPhotoId = ''; this.deletedPhotoMime = ''; this.deletedPhotoUntil = 0;
    this.cleanupUnusedPhoto(photoId, mime);
  }
  private refresh(): void {
    try { this.data = loadJournal(this.folder); }
    catch { this.message = '本机记录读取失败，请重试；已填内容仍保留。'; }
  }
  private async reloadCatalog(): Promise<void> {
    const endpoint = readAppPreferences(this.folder).serviceUrl;
    const requestId = ++this.catalogLoadId;
    try {
      const result = await loadCatalogSnapshot(this.context(), endpoint);
      if (requestId !== this.catalogLoadId || readAppPreferences(this.folder).serviceUrl !== endpoint) { return; }
      this.catalog = result.recipes; this.legacyCatalog = result.legacyRecipes;
    } catch { /* Health records remain available when recipe metadata cannot be read. */ }
  }
  private records(): HabitEntry[] { return this.data.entries.filter((entry: HabitEntry): boolean => entry.day === this.day); }
  private total(kind: string, day: string = this.day): number {
    return this.data.entries.filter((entry: HabitEntry): boolean => entry.day === day && entry.kind === kind)
      .reduce((sum: number, entry: HabitEntry): number => sum + entry.amount, 0);
  }
  private meals(): MealPlan[] { return this.data.meals.filter((meal: MealPlan): boolean => meal.day === this.day); }
  private completed(): CookedMeal[] { return cookedMeals(this.data).filter((meal: CookedMeal): boolean => meal.day === this.day); }
  private mealLog(meal: MealPlan): CookingLog | undefined { return cookingLogForMeal(this.data, meal.id); }
  private standaloneLogs(): CookingLog[] {
    const logs = (this.data.local?.cooking ?? []).filter((record: CookingLog): boolean => record.day === this.day);
    return logs.filter((record: CookingLog): boolean => !this.data.meals.some((meal: MealPlan): boolean =>
      meal.phase === 'done' && meal.day === record.day && this.mealLog(meal)?.id === record.id));
  }
  private slotName(slot: string): string {
    return slot === 'breakfast' ? '早餐' : slot === 'lunch' ? '午餐' : slot === 'dinner' ? '晚餐' : '餐食';
  }
  private mealRecordName(record: CookingLog): string {
    return record.manualMealName ?? (record.selfCooked === false ? '未填写餐食' :
      record.recipeIds.map((id: string): string => this.recipeName(id)).join('、'));
  }
  private openQuickMealForm(record?: CookingLog, slot: string = '', targetDay: string = this.today): void {
    const requested = mealSlot(slot) ? slot : 'lunch';
    const selectedDay = validDay(targetDay) && targetDay <= this.today ? targetDay : this.today;
    const bySlot = !record;
    if (!record) {
      record = quickMealForSlot(this.data, selectedDay, requested);
      if (!record && mealSlotOccupied(this.data, selectedDay, requested)) {
        this.showOccupiedMeal(selectedDay, requested); return;
      }
    }
    this.quickMealBySlot = bySlot;
    this.quickMealId = record?.id ?? '';
    this.quickMealSnapshot = record ? JSON.stringify(record) : '';
    this.quickMealName = record?.manualMealName ?? '';
    this.quickMealSlot = record?.slot ?? requested;
    this.day = record?.day ?? selectedDay;
    const state = this.data.life?.states.find((row: DailyState): boolean => row.day === this.day);
    this.quickMealState = state;
    this.quickMealMood = state?.mood ?? 0; this.quickMealEnergy = state?.energy ?? 0; this.quickMealNote = state?.note ?? '';
    this.quickMealPhotoId = record?.photoId ?? '';
    this.quickMealPhotoMime = record?.photoUnavailable ? '' : record?.photoMime ?? '';
    this.quickMealPhotoChanged = false;
    this.quickMealSaveFailed = false;
    this.page = 'meal-form';
    this.message = '';
  }
  private showOccupiedMeal(day: string, slot: string): void {
    this.getUIContext().showAlertDialog({ title: `${this.slotName(slot)}已有记录`,
      message: '已有自炊或历史餐次记录。快捷记录不会覆盖它，也不会自动改到其他餐次。',
      primaryButton: { value: '查看当天记录', action: (): void => { this.day = day; this.page = 'history'; this.message = '可在当天记录中查看或修改已有餐次。'; this.refresh(); } },
      secondaryButton: { value: '取消', action: (): void => {} } });
  }
  private selectQuickMealSlot(slot: string): void {
    if (slot === this.quickMealSlot) { return; }
    const existing = quickMealForSlot(this.data, this.day, slot);
    if (existing) {
      this.getUIContext().showAlertDialog({ title: `${this.slotName(slot)}已有快捷记录`,
        message: '打开后会离开当前表单。已有记录只有一条，保存会更新这条记录。',
        primaryButton: { value: '打开已有记录', action: (): void => { this.openQuickMealForm(undefined, slot, this.day); } },
        secondaryButton: { value: '留在当前表单', action: (): void => {} } });
      return;
    }
    if (mealSlotOccupied(this.data, this.day, slot, this.quickMealId)) {
      this.showOccupiedMeal(this.day, slot); return;
    }
    if (this.quickMealBySlot && this.quickMealId) {
      this.openQuickMealForm(undefined, slot, this.day); return;
    }
    this.quickMealSlot = slot; this.message = '';
  }
  private openSelectedQuickDate(): void {
    this.today = dayKey(new Date());
    this.getUIContext().showDatePickerDialog({ start: new Date('1900-01-01T12:00:00'), end: new Date(),
      selected: new Date(`${this.day}T12:00:00`), onDateAccept: (date: Date): void => {
        const selected = dayKey(date);
        if (selected <= this.today) { this.refresh(); this.openQuickMealForm(undefined, this.quickMealSlot, selected); }
      } });
  }
  private saveQuickMeal(): void {
    const previousRecord = this.quickMealId ? this.data.local?.cooking.find((row: CookingLog): boolean => row.id === this.quickMealId) : undefined;
    const oldPhotoId = previousRecord?.photoUnavailable ? '' : previousRecord?.photoId ?? '';
    const oldPhotoMime = previousRecord?.photoMime ?? '';
    try {
      this.data = updateJournal(this.folder, (journal: Journal): void => {
        saveQuickMealRecord(journal, { day: this.day, slot: this.quickMealSlot, name: this.quickMealName,
          mood: this.quickMealMood > 0 && this.quickMealMood !== this.quickMealState?.mood ? this.quickMealMood : undefined,
          energy: this.quickMealEnergy > 0 && this.quickMealEnergy !== this.quickMealState?.energy ? this.quickMealEnergy : undefined,
          note: this.quickMealNote !== this.quickMealState?.note ? this.quickMealNote : undefined,
          photoId: this.quickMealPhotoChanged && this.quickMealPhotoId ? this.quickMealPhotoId : undefined,
          photoMime: this.quickMealPhotoChanged && this.quickMealPhotoId ? this.quickMealPhotoMime : undefined,
          clearPhoto: this.quickMealPhotoChanged && !this.quickMealPhotoId,
          recordId: this.quickMealId || undefined, snapshot: this.quickMealSnapshot || undefined });
      });
      this.page = 'history';
      this.message = `${this.slotName(this.quickMealSlot)}已保存；当天生活状态按本次填写合并保留。`;
      if (this.quickMealPhotoChanged && oldPhotoId && oldPhotoId !== this.quickMealPhotoId && oldPhotoMime &&
        oldPhotoId !== this.deletedPhotoId &&
        !(this.data.local?.cooking ?? []).some((row: CookingLog): boolean => row.photoId === oldPhotoId)) {
        removeStoredMealPhoto(this.folder, oldPhotoId, oldPhotoMime);
      }
      this.quickMealId = ''; this.quickMealSnapshot = ''; this.quickMealSaveFailed = false; this.quickMealPhotoChanged = false;
    } catch (error) { this.quickMealSaveFailed = true; this.message = `${error instanceof Error ? error.message : '餐食记录保存失败'}。未确认保存，当前填写内容仍保留，可重试。`; }
  }
  private async chooseQuickMealPhoto(): Promise<void> {
    try {
      const selected: MealPhotoSelection | undefined = await chooseAndStoreMealPhoto(this.context(), journalPhotoIds(this.data));
      if (!selected) { return; }
      this.quickMealPhotoId = selected.photoId; this.quickMealPhotoMime = selected.mime; this.quickMealPhotoChanged = true;
      this.message = '照片已保存在本机；保存餐次失败时仍可在当前表单重试。';
    } catch (error) {
      const detail = error instanceof Error ? error.message : '照片未加入';
      this.message = `${detail}。当前餐次与状态仍可无照片保存；此前已选照片保持不变。`;
    }
  }
  private removeQuickMealPhoto(): void {
    this.quickMealPhotoId = ''; this.quickMealPhotoMime = ''; this.quickMealPhotoChanged = true;
    this.message = '保存后移除这张餐次照片；餐次和当天状态仍会保留。';
  }
  private deleteQuickMeal(): void {
    const old = this.data.local?.cooking.find((row: CookingLog): boolean => row.id === this.quickMealId);
    try {
      this.data = deleteQuickMealRecord(this.folder, this.quickMealId, this.quickMealSnapshot);
      const undo = lifeUndoState(this.folder);
      if (!old?.photoUnavailable && undo.visible && undo.until > 0) {
        this.deletedPhotoId = old?.photoId ?? ''; this.deletedPhotoMime = old?.photoMime ?? '';
        this.deletedPhotoUntil = undo.until;
      } else if (!old?.photoUnavailable && old?.photoId && old.photoMime) {
        this.cleanupUnusedPhoto(old.photoId, old.photoMime);
      }
      this.page = 'history'; this.message = '';
      this.quickMealId = ''; this.quickMealSnapshot = '';
    } catch (error) {
      this.message = `${error instanceof Error ? error.message : '餐食记录删除失败'}。未删除，当前记录仍保留，可重试。`;
    }
  }
  private confirmDeleteQuickMeal(): void {
    this.getUIContext().showAlertDialog({ title: '删除这条餐食补记？',
      message: '只删除这一条餐食补记，不影响其他餐食或生活记录；8 秒内可在撤销条恢复。', autoCancel: true,
      primaryButton: { value: '保留记录', action: (): void => {} },
      secondaryButton: { value: '删除补记', action: (): void => { this.deleteQuickMeal(); } } });
  }
  private openCookingReview(record: CookingLog): void {
    if (record.selfCooked === false) { this.openQuickMealForm(record); return; }
    const linked = record.mealId ? this.data.meals.find((meal: MealPlan): boolean => meal.id === record.mealId) :
      this.data.meals.find((meal: MealPlan): boolean => meal.phase === 'done' && meal.day === record.day && this.mealLog(meal)?.id === record.id);
    if (linked) {
      this.getUIContext().getRouter().pushUrl({ url: 'pages/Index', params: { mealId: linked.id } });
    } else {
      this.getUIContext().getRouter().pushUrl({ url: 'pages/Index', params: { reviewRecordId: record.id } });
    }
  }
  private duration(minutes: number): string { return `${Math.floor(minutes / 60)} 小时${minutes % 60 ? ` ${minutes % 60} 分` : ''}`; }
  private kindName(kind: string): string { return kind === 'water' ? '饮水' : kind === 'sleep' ? '睡眠' : '运动'; }
  private fieldHeight(): number { return Math.max(48, Math.ceil(28 * (this.context().config.fontSizeScale ?? 1) + 24)); }
  private source(entry: HabitEntry): string { return entry.source ? `来源 ${entry.source}` : '手动记录'; }
  private shortSummary(entry: HabitEntry): string {
    return entry.kind === 'sleep' ? `${entry.start > entry.end ? '前一晚 ' : ''}${entry.start} — ${entry.end}` :
      entry.kind === 'sport' ? entry.label : '记一杯水';
  }
  private recipeName(id: string, meal?: MealPlan): string {
    return meal?.recipeSnapshots?.find((row: MealDetail): boolean => row.id === id)?.name ??
      meal?.cards.find((row: CookingCard): boolean => row.id === id)?.name ?? this.catalog.find((row: MealDetail): boolean => row.id === id)?.name ??
      this.legacyCatalog.find((row: MealDetail): boolean => row.id === id)?.name ?? this.data.local?.recipes.find((row: MealDetail): boolean => row.id === id)?.name ?? '已保存菜谱';
  }
  private clearReminderContext(): void {
    this.routeEntry = false; this.routeReminderId = ''; this.routeReminderSnapshot = '';
  }
  private form(kind: string, record?: HabitEntry, fromReminder: boolean = false): void {
    if (!fromReminder) { this.clearReminderContext(); }
    this.routeEntry = fromReminder;
    this.entryKind = kind; this.editing = record?.id ?? ''; this.editingSnapshot = record ? JSON.stringify(record) : '';
    this.draftId = record?.id ?? uniqueId(); this.formDay = record?.day ?? this.day;
    this.amount = record ? String(record.amount) : kind === 'water' ? '250' : '30';
    this.label = record?.label || '步行'; this.startClock = record?.start || '23:00'; this.endClock = record?.end || '07:00';
    this.deleteConfirm = false; this.page = 'form'; this.message = '';
  }
  private oldEntry(): HabitEntry | undefined { return this.editingSnapshot ? JSON.parse(this.editingSnapshot) as HabitEntry : undefined; }
  private candidate(): HabitEntry {
    const old = this.oldEntry();
    const sameClock = !!old && old.day === this.formDay && old.start === this.startClock && old.end === this.endClock;
    const entry: HabitEntry = { id: this.draftId, kind: this.entryKind, day: this.formDay,
      amount: this.entryKind === 'sleep' ? sameClock ? old!.amount : sleepMinutes(this.formDay, this.startClock, this.endClock) : Number(this.amount),
      label: this.entryKind === 'sport' ? this.label.trim() : '', start: this.entryKind === 'sleep' ? this.startClock : '',
      end: this.entryKind === 'sleep' ? this.endClock : '' };
    if (old) {
      entry.source = old.source; entry.sourceId = old.sourceId;
      if (old.day === entry.day && old.start === entry.start && old.end === entry.end) { entry.zoneId = old.zoneId; }
    }
    return entry;
  }
  private validation(): string {
    if (!validDay(this.formDay) || this.formDay < '1900-01-01' || this.formDay > dayKey(new Date())) { return '请选择今天或过去的有效日期'; }
    if (this.entryKind === 'sleep' && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(this.startClock) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(this.endClock) || this.startClock === this.endClock)) { return '请核对入睡与起床时间，起止时间不能相同'; }
    if (this.entryKind !== 'sleep' && (!/^\d+$/.test(this.amount.trim()) || !Number.isSafeInteger(Number(this.amount)) || Number(this.amount) <= 0)) { return '请输入大于 0 的安全整数'; }
    if (this.entryKind === 'sport' && !this.label.trim()) { return '请填写运动类型'; }
    return validEntry(this.candidate()) ? '' : '请核对本条记录的日期、时间和用量';
  }
  private preview(): string {
    const error = this.validation(); if (error) { return error; }
    const entry = this.candidate();
    const current = this.data.entries.find((row: HabitEntry): boolean => row.id === this.editing && row.day === entry.day && row.kind === entry.kind);
    const total = this.total(entry.kind, entry.day) - (current?.amount ?? 0) + entry.amount;
    return entry.kind === 'sleep' ? `本次 ${this.duration(entry.amount)}\n保存后当日睡眠 ${this.duration(total)}` :
      `保存后当日${entry.kind === 'water' ? '饮水' : '运动'}合计 ${total} ${entry.kind === 'water' ? 'mL' : '分钟'}`;
  }
  private saveForm(): void {
    const error = this.validation(); if (error) { this.message = error; return; }
    const entry = this.candidate();
    try {
      this.data = saveHealthRecord(this.folder, entry, this.editingSnapshot,
        { id: this.routeReminderId, snapshot: this.routeReminderSnapshot });
      this.day = entry.day; this.page = 'history'; this.deleteConfirm = false; this.message = '';
      this.clearReminderContext();
    } catch (error) { this.message = error instanceof Error ? error.message : '保存失败，已保留填写内容，可重试'; }
  }
  private quickWater(): void {
    if (!validDay(this.day) || this.day < '1900-01-01' || this.day > dayKey(new Date())) { this.message = '请选择有效的非未来日期'; return; }
    try {
      this.data = saveHealthRecord(this.folder, { id: uniqueId(), kind: 'water', day: this.day, amount: 250, label: '', start: '', end: '' });
      this.message = '';
    } catch (error) { this.message = error instanceof Error ? error.message : '保存失败，可重试'; }
  }
  private deleteEntry(): void {
    try {
      const old = this.oldEntry(); if (!old) { return; }
      this.data = deleteHealthRecord(this.folder, this.editing, this.editingSnapshot);
      this.day = old.day; this.page = 'history'; this.deleteConfirm = false; this.message = '';
      this.clearReminderContext();
    } catch (error) { this.message = error instanceof Error ? error.message : '删除失败，可重试'; }
  }
  private reopen(): void {
    this.refresh();
    const current = this.data.entries.find((row: HabitEntry): boolean => row.id === this.editing);
    if (current) { this.form(current.kind, current); }
    else { this.message = '这条记录已不存在，返回列表核对'; }
  }
  private chooseDay(form: boolean = false): void {
    this.today = dayKey(new Date());
    const current = form ? this.formDay : this.day;
    this.getUIContext().showDatePickerDialog({ start: new Date('1900-01-01T12:00:00'), end: new Date(),
      selected: new Date((validDay(current) && current <= this.today ? current : this.today) + 'T12:00:00'),
      onDateAccept: (date: Date): void => {
        const day = dayKey(date); if (day > dayKey(new Date())) { return; }
        if (form) { this.formDay = day; } else { this.day = day; this.message = ''; this.refresh(); }
      } });
  }
  private chooseTime(start: boolean): void {
    const clock = start ? this.startClock : this.endClock;
    const selected = new Date();
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) { selected.setHours(Number(clock.slice(0, 2)), Number(clock.slice(3)), 0, 0); }
    this.getUIContext().showTimePickerDialog({ selected: selected, useMilitaryTime: true,
      onAccept: (value: TimePickerResult): void => {
        if (value.hour === undefined || value.minute === undefined) { return; }
        const text = `${String(value.hour).padStart(2, '0')}:${String(value.minute).padStart(2, '0')}`;
        if (start) { this.startClock = text; } else { this.endClock = text; }
      } });
  }
  private changeDay(delta: number): void {
    const next = shiftDay(this.day, delta);
    if (next >= '1900-01-01' && next <= dayKey(new Date())) { this.day = next; this.message = ''; this.refresh(); }
  }
  private showStats(): void {
    AppStorage.setOrCreate<number>('v4OpenTab', 3); AppStorage.setOrCreate<string>('v4StatsDay', this.day);
    AppStorage.setOrCreate<string>('v4StatsPeriod', 'week');
    const router = this.getUIContext().getRouter();
    if (router.getStateByUrl('pages/Main').length) { router.back({ url: 'pages/Main' }); }
    else { router.replaceUrl({ url: 'pages/Main' }).catch((): void => { this.message = '未能打开统计，请返回重试'; }); }
  }
  private back(): void {
    if (this.deleteConfirm) { this.deleteConfirm = false; return; }
    if (this.page === 'meal-form') {
      if (!this.quickMealSaveFailed) {
        this.page = 'history'; this.message = ''; this.quickMealId = ''; this.quickMealSnapshot = ''; return;
      }
      this.getUIContext().showAlertDialog({ title: '离开快捷记录？',
        message: '当前填写内容尚未提交。留在表单可继续修改或重试保存；返回不会写入本机记录。',
        primaryButton: { value: '留在表单', action: (): void => {} },
        secondaryButton: { value: '返回当天', action: (): void => { this.page = 'history'; this.quickMealId = ''; this.quickMealSnapshot = ''; this.message = ''; } } });
      return;
    }
    if (this.page === 'form' && !this.routeEntry) { this.page = 'history'; this.message = ''; return; }
    const router = this.getUIContext().getRouter();
    if (router.getStackSize() > 1) { router.back(); }
    else { router.replaceUrl({ url: 'pages/Main' }).catch((): void => { this.message = '未能返回，请重试'; }); }
  }
  onBackPress(): boolean { this.back(); return true; }

  @Builder
  icon(source: Resource) { Image(source).width(20).height(20).accessibilityLevel('no') }
  @Builder
  primary(label: string, action: () => void) {
    Button(label, { type: ButtonType.Normal }).recordControl().width('100%').constraintSize({ minHeight: 50 }).padding(12)
      .fontSize(17).fontWeight(FontWeight.Medium).borderRadius(12).backgroundColor($r('app.color.v4_primary'))
      .fontColor($r('app.color.v4_on_primary')).onClick(action)
  }
  @Builder
  fact(label: string, kind: string, unit: string) {
    Column({ space: 7 }) {
      Text(label).fontSize(13).fontColor($r('app.color.v4_muted'))
      Text() {
        Span(this.total(kind) ? (kind === 'sleep' ? (this.total(kind) / 60).toFixed(1) : `${this.total(kind)}`) : '—')
          .fontSize(20).fontWeight(FontWeight.Medium)
        Span(` ${unit}`).fontSize(12)
      }.fontColor($r('app.color.v4_ink'))
    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
  }
  @Builder
  historyPage() {
    Scroll() {
      Column({ space: 0 }) {
        Button('快速记一餐', { type: ButtonType.Normal }).recordControl().width('100%').constraintSize({ minHeight: 50 })
          .fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_on_primary'))
          .backgroundColor($r('app.color.v4_primary')).borderRadius(12).margin({ bottom: 16 })
          .accessibilityText('打开今天的快捷记餐，默认选择当前餐次')
          .onClick((): void => { this.openQuickMealForm(undefined, slotAt(new Date().getHours()), this.today); })
        Row({ space: 10 }) {
          Button({ type: ButtonType.Normal }) { this.icon($r('app.media.v4_back')) }.recordControl().width(44).padding(0).enabled(this.day > '1900-01-01')
            .accessibilityText('前一天').onClick((): void => { this.changeDay(-1); })
          Button(this.day, { type: ButtonType.Normal }).recordControl().layoutWeight(1).fontColor($r('app.color.v4_ink'))
            .accessibilityText('选择记录日期').onClick((): void => { this.chooseDay(); })
          Button({ type: ButtonType.Normal }) { this.icon($r('app.media.v4_right')) }.recordControl().width(44).padding(0).enabled(this.day < this.today)
            .accessibilityText('后一天').onClick((): void => { this.changeDay(1); })
        }.width('100%').padding({ bottom: 14 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
        Row({ space: 8 }) {
          this.fact('饮水', 'water', 'mL')
          this.fact('睡眠', 'sleep', '小时')
          this.fact('运动', 'sport', '分钟')
        }.width('100%').padding({ top: 18, bottom: 21 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
        Row() {
          Text(`${this.day.slice(5).replace('-', '月')}日`).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
          Text(`${this.records().length} 条记录`).fontSize(13).fontColor($r('app.color.v4_muted'))
        }.width('100%').constraintSize({ minHeight: 44 }).margin({ top: 22, bottom: 4 })
        ForEach(this.records(), (entry: HabitEntry) => {
          Button({ type: ButtonType.Normal }) {
            Row({ space: 12 }) {
              Column({ space: 5 }) {
                Text(`${this.kindName(entry.kind)}${entry.kind === 'sport' ? ` · ${entry.label}` : ''}`).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
                Text(`${this.shortSummary(entry)} · ${this.source(entry)}`).fontSize(13).fontColor($r('app.color.v4_muted'))
              }.layoutWeight(1).alignItems(HorizontalAlign.Start)
              Text() {
                Span(entry.kind === 'sleep' ? this.duration(entry.amount) : `${entry.amount}`).fontSize(19).fontWeight(FontWeight.Medium)
                if (entry.kind !== 'sleep') { Span(` ${entry.kind === 'water' ? 'mL' : '分钟'}`).fontSize(13) }
              }.fontColor($r('app.color.v4_ink')).constraintSize({ maxWidth: '45%' }).textAlign(TextAlign.End)
              this.icon($r('app.media.v4_right'))
            }.width('100%')
          }.recordControl().width('100%').padding({ top: 16, bottom: 16, left: 0, right: 0 }).constraintSize({ minHeight: 72 }).borderRadius(0)
            .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') }).onClick((): void => { this.form(entry.kind, entry); })
        }, (entry: HabitEntry): string => JSON.stringify(entry))
        if (this.completed().length) { Text(`自炊 ${this.completed().length} 餐 · 完成的整餐计数`).fontSize(15).fontColor($r('app.color.v4_ink')).width('100%').padding({ top: 14, bottom: 14 }) }
        ForEach(this.meals(), (meal: MealPlan) => {
          Column({ space: 2 }) {
            Button({ type: ButtonType.Normal }) {
              Row({ space: 8 }) {
                Text(`${meal.phase === 'done' ? '已完成' : meal.phase === 'cook' ? '继续烹饪' : '已安排'} · ${meal.selected.map((id: string): string => this.recipeName(id, meal)).join('、')}`)
                  .fontSize(15).fontColor($r('app.color.v4_ink')).layoutWeight(1)
                this.icon($r('app.media.v4_right'))
              }.width('100%')
            }.recordControl().width('100%').padding({ top: 10, bottom: 6, left: 0, right: 0 })
              .onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Index', params: { mealId: meal.id, intent: meal.phase === 'list' ? 'shopping' : '' } }); })
            if (meal.phase === 'done') {
              Text(cookingReviewSummary(this.mealLog(meal))).fontSize(13).fontColor($r('app.color.v4_muted'))
                .width('100%').padding({ bottom: 8 })
            }
          }.width('100%').border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
        }, (meal: MealPlan): string => `${meal.id}:${meal.phase}:${meal.step}:${JSON.stringify(meal.selected)}`)
        ForEach(this.standaloneLogs(), (record: CookingLog) => {
          Button({ type: ButtonType.Normal }) {
            Column({ space: 6 }) {
              Text(`${this.slotName(record.slot)} · ${this.mealRecordName(record)}`)
                .fontSize(15).fontColor($r('app.color.v4_ink')).width('100%').textAlign(TextAlign.Start)
              if (record.selfCooked === false) {
                Text('餐食补记 · 只计用餐记录，不计自炊').fontSize(13).fontColor($r('app.color.v4_muted'))
                  .width('100%').textAlign(TextAlign.Start)
                if (!record.photoUnavailable && record.photoId && record.photoMime && storedMealPhotoUri(this.folder, record.photoId, record.photoMime)) {
                  Image(storedMealPhotoUri(this.folder, record.photoId, record.photoMime)).width(92).height(72).borderRadius(8)
                    .objectFit(ImageFit.Cover).accessibilityText('餐次照片')
                } else if (record.photoId) {
                  Text('照片附件不可用 · 可重新选择').fontSize(12).fontColor($r('app.color.v4_warning'))
                }
              } else {
                Text(cookingReviewSummary(record)).fontSize(13).fontColor($r('app.color.v4_muted'))
                  .width('100%').textAlign(TextAlign.Start)
              }
            }.width('100%').alignItems(HorizontalAlign.Start)
          }.recordControl().width('100%').padding({ top: 12, bottom: 12, left: 0, right: 0 })
            .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
            .accessibilityText(`${this.slotName(record.slot)}，${this.mealRecordName(record)}，${record.selfCooked === false ? '餐食补记，修改或删除' : cookingReviewSummary(record) + '，补录或修改'}`)
            .onClick((): void => { this.openCookingReview(record); })
        }, (record: CookingLog): string => record.id)
        if (!this.records().length && !this.completed().length && !this.standaloneLogs().length) {
          Column({ space: 12 }) {
            Text('这天还没有记录').fontSize(20).fontColor($r('app.color.v4_ink'))
            Text('记下用餐、喝水、睡眠或运动，以后可以回来看。').fontSize(15).fontColor($r('app.color.v4_muted'))
          }.width('100%').padding({ top: 36, bottom: 36 })
        }
        Button('查看这周的统计', { type: ButtonType.Normal }).recordControl().width('100%').padding(0).onClick((): void => { this.showStats(); })
        Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween }) {
          Button('生活与事项', { type: ButtonType.Normal }).recordControl().fontSize(14).onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Life', params: { day: this.day } }); })
          Button('周计划', { type: ButtonType.Normal }).recordControl().fontSize(14).onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Weekly', params: { day: this.day } }); })
          Button('备份恢复', { type: ButtonType.Normal }).recordControl().fontSize(14).onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Settings', params: { section: 'backup' } }); })
        }.width('100%')
      }.width('100%').padding({ left: 20, right: 20, bottom: 20 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
  }
  @Builder
  quickMealPage() {
    Scroll() {
      Column({ space: 0 }) {
        Text('记录日期').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 20, bottom: 9 })
        Button(this.day, { type: ButtonType.Normal }).recordControl().width('100%').constraintSize({ minHeight: 48 })
          .fontColor($r('app.color.v4_ink')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
          .accessibilityText(`记录日期 ${this.day}，选择今天或过去日期`).onClick((): void => { this.openSelectedQuickDate(); })
        Text('餐次').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 20, bottom: 9 })
        Row({ space: 8 }) {
          ForEach(['breakfast', 'lunch', 'dinner'], (slot: string) => {
            Button(this.slotName(slot), { type: ButtonType.Normal }).recordControl().layoutWeight(1).constraintSize({ minHeight: 48 })
              .fontColor(this.quickMealSlot === slot ? $r('app.color.v4_accent') : $r('app.color.v4_ink'))
              .backgroundColor(this.quickMealSlot === slot ? $r('app.color.v4_tint') : Color.Transparent)
              .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
              .accessibilityText(`${this.slotName(slot)}${this.quickMealSlot === slot ? '，已选中' : ''}`)
              .onClick((): void => { this.selectQuickMealSlot(slot); })
          }, (slot: string): string => slot)
        }.width('100%')
        Text('心情 · 可跳过').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 22, bottom: 9 })
        this.quickScoreField(true)
        Text('精力 · 可跳过').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 18, bottom: 9 })
        this.quickScoreField(false)
        Text('餐食文字 · 可跳过').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 22, bottom: 9 })
        TextInput({ text: this.quickMealName, placeholder: '例如：外食、牛肉饭或自己做的菜；最多 80 个字' })
          .fontSize(16).fontColor($r('app.color.v4_ink')).backgroundColor(Color.Transparent).height(this.fieldHeight())
          .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).accessibilityText('餐食文字，可跳过，最多 80 个字')
          .onChange((text: string): void => { this.quickMealName = text; this.message = ''; })
        Text('当天短记 · 留空时保留已有内容').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 20, bottom: 9 })
        TextArea({ text: this.quickMealNote, placeholder: '写一两句今天的感受，可跳过' }).width('100%').constraintSize({ minHeight: 92 })
          .fontSize(16).fontColor($r('app.color.v4_ink')).placeholderColor($r('app.color.v4_muted')).backgroundColor(Color.Transparent)
          .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).padding(12).accessibilityText('当天短记')
          .onChange((text: string): void => { this.quickMealNote = text; this.message = ''; })
        Text('只选餐次也能保存；这条记录明确不计入自炊统计。留空的心情、精力和短记会保留当天已有值。')
          .fontSize(13).lineHeight(22).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 18 })
        Text('餐次照片可选并只保存在本机。JSON 备份不含餐次照片；v4 完整备份可携带照片。')
          .fontSize(13).lineHeight(22).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 18 })
        Text('支持 JPEG、PNG、WebP；每张照片最多 5 MiB。')
          .fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 4 })
        if (this.quickMealPhotoId && this.quickMealPhotoMime && storedMealPhotoUri(this.folder, this.quickMealPhotoId, this.quickMealPhotoMime)) {
          Image(storedMealPhotoUri(this.folder, this.quickMealPhotoId, this.quickMealPhotoMime)).width('100%').height(176)
            .borderRadius(12).objectFit(ImageFit.Cover).accessibilityText('已选餐次照片，仅保存在本机')
        } else if (this.quickMealPhotoId) {
          Text('这张照片在本机不可用。可重新选择或移除；餐次与状态仍可保存。')
            .fontSize(13).lineHeight(22).fontColor($r('app.color.v4_warning')).width('100%').margin({ top: 12 })
        }
        Row({ space: 10 }) {
          Button(this.quickMealPhotoId ? '更换照片' : '添加照片', { type: ButtonType.Normal }).recordControl().constraintSize({ minHeight: 48 })
            .accessibilityText('从相册选择餐次照片，可跳过').onClick((): void => { this.chooseQuickMealPhoto(); })
          if (this.quickMealPhotoId) {
            Button('移除照片', { type: ButtonType.Normal }).recordControl().constraintSize({ minHeight: 48 })
              .accessibilityText('移除这张餐次照片').onClick((): void => { this.removeQuickMealPhoto(); })
          }
        }.width('100%').margin({ top: 12 })
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, bottom: 20 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
  }
  @Builder
  quickScoreField(mood: boolean) {
    Row({ space: 7 }) {
      ForEach([1, 2, 3, 4, 5], (value: number) => {
        Button(String(value), { type: ButtonType.Normal }).recordControl().layoutWeight(1).constraintSize({ minHeight: 48, minWidth: 44 })
          .fontSize(18).padding(0).fontColor((mood ? this.quickMealMood : this.quickMealEnergy) === value ?
            $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
          .backgroundColor((mood ? this.quickMealMood : this.quickMealEnergy) === value ? $r('app.color.v4_check') : Color.Transparent)
          .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
          .accessibilityText(`${mood ? '心情' : '精力'} ${value} 分，${(mood ? ['很低落', '有点低落', '平平常常', '还不错', '很好'] : ['很疲惫', '有点累', '一般', '有精神', '很充沛'])[value - 1]}${(mood ? this.quickMealMood : this.quickMealEnergy) === value ? '，已选中' : ''}`)
          .onClick((): void => { if (mood) { this.quickMealMood = value; } else { this.quickMealEnergy = value; } this.message = ''; })
      }, (value: number): string => String(value))
    }.width('100%')
    Row() {
      Text(mood ? '1 · 很低落' : '1 · 很疲惫').fontSize(12).fontColor($r('app.color.v4_muted')).layoutWeight(1)
      Text(mood ? '5 · 很好' : '5 · 很充沛').fontSize(12).fontColor($r('app.color.v4_muted'))
    }.width('100%').margin({ top: 7 })
  }
  @Builder
  formPage() {
    Scroll() {
      Column({ space: 0 }) {
        Text(this.entryKind === 'sleep' ? '起床日期' : '记录日期').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 20, bottom: 9 })
        Button(this.formDay || '选择日期', { type: ButtonType.Normal }).recordControl().width('100%').constraintSize({ minHeight: 48 })
          .fontColor($r('app.color.v4_ink')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).onClick((): void => { this.chooseDay(true); })
        if (this.entryKind === 'sleep') {
          Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween }) {
            Column({ space: 9 }) {
              Text('入睡时间').fontSize(15).fontColor($r('app.color.v4_ink'))
              Button(this.startClock || '选择时间', { type: ButtonType.Normal }).recordControl().constraintSize({ minHeight: 48, minWidth: 120 })
                .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).onClick((): void => { this.chooseTime(true); })
            }.alignItems(HorizontalAlign.Start).margin({ top: 20, right: 12 })
            Column({ space: 9 }) {
              Text('起床时间').fontSize(15).fontColor($r('app.color.v4_ink'))
              Button(this.endClock || '选择时间', { type: ButtonType.Normal }).recordControl().constraintSize({ minHeight: 48, minWidth: 120 })
                .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).onClick((): void => { this.chooseTime(false); })
            }.alignItems(HorizontalAlign.Start).margin({ top: 20 })
          }.width('100%')
          Text('睡眠归起床日。起床时间早于入睡时，入睡归前一晚；时长按本机当地时间计算。').fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 14 })
        } else {
          if (this.entryKind === 'sport') {
            Text('运动类型').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 20, bottom: 9 })
            TextInput({ text: this.label, placeholder: '例如步行、拉伸' }).fontSize(16).fontColor($r('app.color.v4_ink')).backgroundColor(Color.Transparent)
              .height(this.fieldHeight()).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).onChange((text: string): void => { this.label = text; })
          }
          Text(this.entryKind === 'water' ? '这一杯' : '时长').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 20, bottom: 9 })
          Row({ space: 8 }) {
            TextInput({ text: this.amount, placeholder: '正整数' }).type(InputType.Number).height(this.fieldHeight()).fontSize(24).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.v4_ink')).backgroundColor(Color.Transparent).layoutWeight(1).onChange((text: string): void => { this.amount = text; })
            Text(this.entryKind === 'water' ? 'mL' : '分钟').fontSize(14).fontColor($r('app.color.v4_muted'))
          }.width('100%').padding({ right: 12 }).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
          if (this.entryKind === 'water') {
            Flex({ wrap: FlexWrap.Wrap }) {
              ForEach([150, 250, 350], (amount: number) => {
                Button(`${amount} mL`, { type: ButtonType.Normal }).recordControl().constraintSize({ minHeight: 48 }).margin({ right: 10, top: 10 })
                  .backgroundColor(Number(this.amount) === amount ? $r('app.color.v4_check') : Color.Transparent)
                  .fontColor(Number(this.amount) === amount ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
                  .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).onClick((): void => { this.amount = String(amount); })
              }, (amount: number): string => String(amount))
            }.width('100%')
          }
        }
        Text(this.preview()).fontSize(20).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%').padding({ top: 18, bottom: 18 })
          .margin({ top: 20 }).border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') })
        if (this.oldEntry()?.source) {
          Text(`来源 ${this.oldEntry()!.source}。保存保留来源标识；日期和时间不变时保留原分钟数与时区，改变日期或时间后按当地时间计算。`)
            .fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').padding({ top: 12, bottom: 12 })
        }
        if (this.editing && !this.deleteConfirm) {
          Button('删除这条记录', { type: ButtonType.Normal }).recordControl().width('100%').fontColor($r('app.color.v4_warning'))
            .constraintSize({ minHeight: 48 }).margin({ top: 16 }).onClick((): void => { this.deleteConfirm = true; this.message = ''; })
        }
        if (this.deleteConfirm) {
          Column({ space: 12 }) {
            Text(`删除这条${this.kindName(this.entryKind)}记录？`).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
            Text('只删除这一条，可以在 8 秒内撤销。').fontSize(15).fontColor($r('app.color.v4_muted'))
            Flex({ wrap: FlexWrap.Wrap }) {
              Button('保留记录', { type: ButtonType.Normal }).recordControl().onClick((): void => { this.deleteConfirm = false; })
              Button('删除记录', { type: ButtonType.Normal }).recordControl().fontColor($r('app.color.v4_on_warning')).backgroundColor($r('app.color.v4_warning'))
                .onClick((): void => { this.deleteEntry(); })
            }.width('100%')
          }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 18, bottom: 18 }).margin({ top: 20 })
            .border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') })
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, bottom: 20 })
    }.width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
  }
  build() {
    Column({ space: 0 }) {
      Row({ space: 8 }) {
        Button({ type: ButtonType.Normal }) { this.icon($r('app.media.v4_back')) }.recordControl().width(44).padding(0).accessibilityText('返回')
          .onClick((): void => { this.back(); })
        Text(this.page === 'form' ? `${this.editing ? '编辑' : '记'}${this.kindName(this.entryKind)}` :
          this.page === 'meal-form' ? `${this.quickMealId ? '修改' : '记'}一餐` : '日常记录')
          .fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink')).layoutWeight(1)
      }.width('100%').constraintSize({ minHeight: 56 }).padding({ left: 10, right: 20 })
      if (this.page === 'form') { this.formPage() } else if (this.page === 'meal-form') { this.quickMealPage() } else { this.historyPage() }
      if (this.message) {
        Column({ space: 2 }) {
          Text(this.message).fontSize(14).fontColor($r('app.color.v4_warning')).width('100%')
          if (this.page === 'form' && this.editing) {
            Button('重新打开最新记录', { type: ButtonType.Normal }).recordControl().fontSize(13).onClick((): void => { this.reopen(); })
          } else if (this.page === 'meal-form' && this.message.includes('历史记录占用')) {
            Button('查看当天记录', { type: ButtonType.Normal }).recordControl().fontSize(13)
              .onClick((): void => { this.page = 'history'; this.message = '可查看已有餐次；当前失败的快捷记录没有写入。'; this.refresh(); })
          } else if (this.page === 'history') { Button('重新读取', { type: ButtonType.Normal }).recordControl().fontSize(13).onClick((): void => { this.message = ''; this.refresh(); }) }
        }.width('100%').padding({ left: 20, right: 20, top: 8, bottom: 8 })
      }
      if (this.page !== 'meal-form') {
        Column() { LifeUndoBar({ folder: this.folder, onChanged: (): void => { this.message = ''; this.refresh(); } }) }.width('100%').padding({ left: 20, right: 20 })
        Column() { HealthUndoBar({ folder: this.folder, onChanged: (): void => { this.refresh(); } }) }.width('100%').padding({ left: 20, right: 20 })
      }
      if (this.page === 'form') {
        if (!this.deleteConfirm) {
          Column() { this.primary(this.editing ? '保存修改' : '保存记录', (): void => { this.saveForm(); }) }
            .width('100%').padding({ left: 20, right: 20, top: 10, bottom: 14 })
        }
      } else if (this.page === 'meal-form') {
        Column({ space: 6 }) {
          if (this.quickMealId) {
            Button('删除这条补记', { type: ButtonType.Normal }).recordControl().width('100%').fontColor($r('app.color.v4_warning'))
              .onClick((): void => { this.confirmDeleteQuickMeal(); })
          }
          this.primary(this.quickMealId ? '保存修改' : '记下这餐', (): void => { this.saveQuickMeal(); })
        }.width('100%').padding({ left: 20, right: 20, top: 10, bottom: 14 })
      } else {
        Column({ space: 7 }) {
          Button('记 250 mL', { type: ButtonType.Normal }).recordControl().width('100%').constraintSize({ minHeight: 48 })
            .fontWeight(FontWeight.Medium).backgroundColor($r('app.color.v4_tint')).borderRadius(12).onClick((): void => { this.quickWater(); })
          Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween }) {
            Button('自定饮水量', { type: ButtonType.Normal }).recordControl().onClick((): void => { this.form('water'); })
            Button('记睡眠', { type: ButtonType.Normal }).recordControl().onClick((): void => { this.form('sleep'); })
            Button('记运动', { type: ButtonType.Normal }).recordControl().onClick((): void => { this.form('sport'); })
          }.width('100%')
        }.width('100%').padding({ left: 20, right: 20, top: 10, bottom: 12 }).border({ width: { top: 1 }, color: $r('app.color.v4_rule') })
      }
    }.width('100%').height('100%').backgroundColor($r('app.color.v4_bg'))
  }
}
