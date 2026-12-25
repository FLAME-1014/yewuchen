import { bundleManager, common } from '@kit.AbilityKit';
import { ColorMetrics, LengthMetrics } from '@kit.ArkUI';
import { notificationManager } from '@kit.NotificationKit';
import { url, util } from '@kit.ArkTS';
import { image } from '@kit.ImageKit';
import { accountRepository } from '../data/AccountService';
import { privateRecipeReturnAfterAuth } from '../data/AccountAuth';
import { normalizeServiceAddress } from '../data/AccountRepository';
import { PrivateRecipeShoppingSelection } from '../data/AccountRepository';
import { readAppPreferences, writeAppPreferences, AppPreferenceValues } from '../data/AppPreferences';
import { chooseJournal, discardJournalRestoreMedia, exportJournal, exportJournalV4, loadJournal, preserveMealRecipeSnapshots, refreshRestorePreview, restoreComparison, RestoreRow, restorePreviewIsCurrent, validateRestorePreview, saveJournal, updateJournal } from '../data/JournalFile';
import { LifeTransferCategories, LifeTransferDocument, LifeTransferPreview, LifeTransferItemPreview, chooseLifeTransfer, exportLifeTransfer,
  LifeTransferCategoryFlags, makeLifeTransfer, previewLifeTransfer } from '../data/LifeTransfer';
import { reconcileReminders, requestReminderPermission } from '../data/LifeReminderService';
import { readAuthorizedHealth, revokeHealthRead } from '../data/HealthServiceImport';
import { invalidateHealthUndo } from '../data/HealthRecordUndo';
import { invalidateLifeUndo } from '../data/LifeService';
import { catalogSyncStatus, loadCatalogSnapshot, refreshCatalog, watchCatalog } from '../data/CatalogSync';
import { shareStructuredRecipe, shareRecipePhoto } from '../data/RecipeShare';
import { chooseRecipePhoto, RecipePhotoFile, removeRecipePhotoFile, savePrivatePhotoForSharing } from '../data/RecipePhoto';
import { CatalogRecipe, RecipeIngredient, RecipeSelection } from '../data/Recipes';
import { ImportedRecipeDraft, ImportedRecipeIngredient, ImportedRecipeStep, PrivateRecipeRecord, PrivateRecipeIngredient, PrivateRecipeStep,
  PrivateRecipePatch, RecipeImportEdits, PrivateRecipeInput, confirmedPrivateRecipeInput, privateShoppingIssue } from '../model/RecipeImportDraft';
import { Journal, MealPlan, localData, newJournal, dayKey } from '../model/Journal';
import { HabitEntry, LifeReminder, emptyLife, uniqueId } from '../model/Journal';
import { mergeHealthImportEntries } from '../model/HealthImport';
import { canProceedWithLifeTransfer, hasSelectedLifeTransferCategories } from '../model/LifeTransferAction';
import { GroceryItem, groceriesForServings, shoppingItemsFromIngredients } from '../model/ShoppingList';

interface SettingsRoute { section?: string; }

@Component
struct RecipeThumbnail {
  recipeId: string = '';
  @State thumbnail: image.PixelMap | undefined = undefined;
  private revision: number = 0;

  private async show(visible: boolean): Promise<void> {
    const revision = ++this.revision;
    if (!visible) { this.thumbnail = undefined; return; }
    try {
      const photo = await accountRepository.downloadPhoto(this.recipeId);
      if (revision !== this.revision) { return; }
      const source = image.createImageSource(photo.data);
      try {
        const info = await source.getImageInfo();
        const ratio = Math.min(1, 216 / Math.min(info.size.width, info.size.height));
        const pixel = await source.createPixelMap({ desiredSize: {
          width: Math.round(info.size.width * ratio), height: Math.round(info.size.height * ratio) } });
        if (revision === this.revision) { this.thumbnail = pixel; }
        else { await pixel.release(); }
      } finally { await source.release(); }
    } catch { /* The row remains usable if its photo is unavailable. */ }
  }

  aboutToDisappear(): void { this.revision++; this.thumbnail = undefined; }

  build() {
    Stack() {
      if (this.thumbnail) { Image(this.thumbnail).width('100%').height('100%').objectFit(ImageFit.Cover) }
      else { Image($r('app.media.v4_bookmark')).width(24).height(24) }
    }.width(76).height(76).backgroundColor($r('app.color.v4_warm')).borderRadius(10).clip(true)
      .onVisibleAreaChange([0], (visible: boolean): void => { this.show(visible); })
  }
}

@Extend(Button)
function eControl() {
  .height('auto').constraintSize({ minHeight: 44, minWidth: 44 }).borderRadius(8)
  .backgroundColor(Color.Transparent).fontColor($r('app.color.v4_accent'))
  .focusBox({ strokeColor: ColorMetrics.resourceColor($r('app.color.v4_focus')), strokeWidth: LengthMetrics.vp(2) })
}

@Entry
@Component
struct Settings {
  @State journal: Journal = newJournal();
  @State activeSection: string = 'settings';
  @State serviceAddressText: string = 'http://127.0.0.1:3001';
  @State loaded: boolean = false;
  @State busy: boolean = false;
  @State fileBusy: boolean = false;
  @State savingTransfer: boolean = false;
  @State healthAvailable: boolean = true;
  @State healthAccessState: string = '尚未读取系统健康';
  @State healthCanRevoke: boolean = false;
  @State healthReadAvailable: boolean = true;
  @State healthPermissionFailed: boolean = false;
  @State healthSystemPermissionVisible: boolean = false;
  @State healthReadCompleted: boolean = false;
  private permissionBusy: boolean = false;
  private alive: boolean = true;
  @State discardOpen: boolean = false;
  @State savingServiceAddress: boolean = false;
  @State serviceBase: string = '';
  @State lastRestoreTick: string = '';
  @State signedIn: boolean = false;
  @State signedUser: string = '';
  @State waterGoal: number = 2000;
  @State sleepGoal: number = 480;
  @State workoutGoal: number = 30;
  @State noticeText: string = '';
  @State pendingJournal: Journal | undefined = undefined;
  @State restoreStale: boolean = false;
  @State restoreChecked: boolean = false;
  @State restoreSheet: boolean = false;
  @State restoreSummary: string = '';
  @State restoreRows: RestoreRow[] = [];
  @State restoreSourceVersion: number = 3;
  @State restoreRefreshBusy: boolean = false;
  @State confirmRestoreOpen: boolean = false;
  @State restoreNotice: string = '';
  @State appVersion: string = '—';
  @State notificationState: string = '读取中';
  @State privateRecipes: PrivateRecipeRecord[] = [];
  @State privateRecipesLoading: boolean = false;
  @State privateRecipesLoaded: boolean = false;
  @State privateRecipeError: string = '';
  @State privateRecipeQuery: string = '';
  @State privateRecipeFilter: string = '全部';
  @State privateRecipeLimitReached: boolean = false;
  @State privateRecipePhotoError: string = '';
  @State draft: ImportedRecipeDraft | undefined = undefined;
  @State importUrl: string = '';
  @State editName: string = '';
  @State editCategory: string = '';
  @State editDifficulty: string = 'easy';
  @State editMealSlots: string = 'lunch,dinner';
  @State editServings: string = '1';
  @State editMinutes: string = '20';
  @State quantityTexts: string[] = [];
  @State ingredientKeys: string[] = [];
  @State stepKeys: string[] = [];
  @State editIngredientRows: PrivateRecipeIngredient[] = [];
  @State editStepRows: PrivateRecipeStep[] = [];
  @State recipeEditMode: string = '';
  @State recipeReturnSection: string = 'recipes';
  @State recipeDraftBase: string = '';
  @State recipePhotoLoading: boolean = false;
  @State recipePhotoRemoved: boolean = false;
  @State photoReturn: string = 'recipe-detail';
  @State candidatePhoto: image.PixelMap | undefined = undefined;
  @State candidateRemoved: boolean = false;
  @State candidateName: string = '';
  private photoBaseFile: RecipePhotoFile | undefined = undefined;
  private photoBaseRemoved: boolean = false;
  private candidateFile: RecipePhotoFile | undefined = undefined;
  private originalPhoto: image.PixelMap | undefined = undefined;
  private draftPhoto: RecipePhotoFile | undefined = undefined;
  private draftPixel: image.PixelMap | undefined = undefined;
  private recipeAuthReturn: string = '';
  private recipeAuthOwner: string = '';
  @State private accountReturnSection: string = 'settings';
  private privateOwner: string = '';
  private listRevision: number = 0;
  private photoRevision: number = 0;
  @State selectedRecipe: PrivateRecipeRecord | undefined = undefined;
  @State selectedPhoto: image.PixelMap | undefined = undefined;
  @State shoppingSelections: RecipeSelection[] = [];
  @State shoppingPublicSelections: RecipeSelection[] = [];
  @State shoppingNotice: string = '';
  @State publicCatalog: CatalogRecipe[] = [];
  @State catalogStatus: string = '使用内置菜谱 · 可离线使用';
  @State catalogVersion: string = '';
  @State catalogUpdatedAt: string = '';
  @State catalogRefreshing: boolean = false;
  private stopWatchingCatalog: () => void = (): void => {};
  private catalogLoadId: number = 0;
  @State transferGoals: boolean = false;
  @State transferHealth: boolean = false;
  @State transferPlans: boolean = false;
  @State transferSeries: boolean = false;
  @State transferStates: boolean = false;
  @State allowGoalReplacement: boolean = false;
  private previewBase: string = '';
  @State pendingTransfer: LifeTransferDocument | undefined = undefined;
  @State transferPreview: LifeTransferPreview | undefined = undefined;
  @State transferStale: boolean = false;
  @State reminderTitle: string = '';
  @State reminderEditing: string = '';
  @State reminderBusy: boolean = false;
  @State reminderKind: string = 'water';
  @State reminderTime: string = '09:00';
  @State reminderDays: number[] = [1, 2, 3, 4, 5, 6, 7];
  @State reminderEnabled: boolean = true;
  @State reminderNotice: string = '';
  @State reminderBase: string = '';
  @State reminderOriginal: string = '';
  private goalsBase: string = '';
  @State healthBusy: boolean = false;
  @State healthCandidates: HabitEntry[] = [];
  @State chosenHealthConflicts: string[] = [];
  private healthBase: string = '';
  @State healthStale: boolean = false;
  @State healthNotice: string = '';
  private folderPath: string = '';
  private entrySection: string = '';
  private transferReturnSection: string = 'backup';
  private appContext: common.UIAbilityContext | undefined = undefined;
  private photoFile: RecipePhotoFile | undefined = undefined;

  private transferCategories(): LifeTransferCategoryFlags {
    return { goals: this.transferGoals, health: this.transferHealth, plans: this.transferPlans,
      series: this.transferSeries, states: this.transferStates };
  }

  private async exportTransferFile(): Promise<void> {
    const context = this.appContext;
    if (!context || this.fileBusy) { return; }
    this.fileBusy = true;
    try {
      const document = makeLifeTransfer(loadJournal(this.folderPath), this.transferCategories());
      this.noticeText = await exportLifeTransfer(context, document) ? '已导出所选生活资料' : '已取消导出';
    } catch (error) { this.noticeText = error instanceof Error ? error.message : '迁移文件导出失败'; } finally { this.fileBusy = false; }
  }

  private async selectTransferFile(): Promise<void> {
    const context = this.appContext;
    if (!context || this.fileBusy) { return; }
    this.fileBusy = true;
    try {
      const document = await chooseLifeTransfer(context);
      if (!document) { this.noticeText = '已取消选择，现有资料和预览保持不变'; return; }
      if (!this.alive || this.activeSection !== 'transfer') { return; }
      this.pendingTransfer = document;
      this.refreshTransferPreview();
      if (this.transferPreview) { this.noticeText = '请核对分类、重复和冲突，再确认合并'; }
    } catch (error) { this.noticeText = error instanceof Error ? error.message : '无法读取迁移文件'; } finally { this.fileBusy = false; }
  }

  private refreshTransferPreview(): void {
    this.allowGoalReplacement = false;
    if (!this.pendingTransfer) { return; }
    try {
      const latest = loadJournal(this.folderPath);
      this.journal = latest; this.loaded = true;
      this.previewBase = JSON.stringify(latest);
      this.transferPreview = previewLifeTransfer(latest, this.pendingTransfer, this.transferCategories());
      this.transferStale = false;
    } catch (error) {
      this.transferStale = true;
      this.transferPreview = undefined;
      this.noticeText = error instanceof Error ? error.message : '无法生成预览，原选择仍保留';
    }
  }

  private confirmTransferMerge(): void {
    const document = this.pendingTransfer;
    if (!document || !this.transferPreview || !this.loaded || this.fileBusy || this.savingTransfer) { return; }
    const data = document.data;
    if (!(this.transferGoals && data.goals || this.transferPlans && data.plans || this.transferSeries && data.series ||
      this.transferHealth && data.health || this.transferStates && data.states)) { this.noticeText = '请选择文件中包含的类别'; return; }
    this.savingTransfer = true;
    try {
      const latest = loadJournal(this.folderPath);
      if (this.previewBase !== JSON.stringify(latest) || this.transferStale) {
        this.refreshTransferPreview(); this.transferStale = false; this.allowGoalReplacement = false; this.noticeText = '本机资料已更新，预览已刷新；请重新核对并确认目标覆盖'; return;
      }
      if (this.transferGoals && document.data.goals && !this.allowGoalReplacement) {
        this.noticeText = '请确认目标覆盖或取消选择目标'; return;
      }
      const preview = previewLifeTransfer(latest, document, this.transferCategories());
      const healthChanged = JSON.stringify(latest.entries) !== JSON.stringify(preview.journal.entries);
      const lifeBefore = latest.life;
      const lifeAfter = preview.journal.life;
      const lifeChanged = JSON.stringify(latest.plans) !== JSON.stringify(preview.journal.plans) ||
        JSON.stringify(lifeBefore?.series ?? []) !== JSON.stringify(lifeAfter?.series ?? []) ||
        JSON.stringify(lifeBefore?.occurrences ?? []) !== JSON.stringify(lifeAfter?.occurrences ?? []) ||
        JSON.stringify(lifeBefore?.states ?? []) !== JSON.stringify(lifeAfter?.states ?? []);
      this.journal = updateJournal(this.folderPath, (current: Journal): void => {
        if (JSON.stringify(current) !== this.previewBase) { throw new Error('本机资料已变化，请刷新预览并重新核对'); }
        current.entries = preview.journal.entries;
        current.meals = preview.journal.meals;
        current.favorites = preview.journal.favorites;
        current.plans = preview.journal.plans;
        current.local = preview.journal.local;
        current.life = preview.journal.life;
      });
      this.loaded = true;
      if (healthChanged) { invalidateHealthUndo(); }
      if (lifeChanged) { invalidateLifeUndo(); }
      if (preview.journal.local) {
        this.waterGoal = preview.journal.local.waterGoalMl || 2000; this.sleepGoal = preview.journal.local.sleepGoalMinutes ?? 480;
        this.workoutGoal = preview.journal.local.workoutGoalMinutes ?? 30; this.goalsBase = this.goalSnapshot(preview.journal);
      }
      this.healthCandidates = []; this.healthStale = false; this.chosenHealthConflicts = [];
      this.pendingTransfer = undefined; this.transferPreview = undefined; this.transferStale = false;
      this.noticeText = `已合并 ${preview.added} 项；相同内容跳过 ${preview.duplicates} 项；冲突保留本机 ${preview.conflicts} 项`;
    } catch (error) { this.noticeText = error instanceof Error ? error.message : '合并失败，本机资料已保留'; }
    finally { this.savingTransfer = false; }
  }

  private transferCounts(): string {
    const data = this.pendingTransfer?.data;
    if (!data) { return ''; }
    const parts: string[] = [];
    if (data.goals) { parts.push('每日目标 1 组'); }
    if (data.health) { parts.push(`健康记录 ${data.health.length} 条`); }
    if (data.plans) { parts.push(`单次计划 ${data.plans.length} 项`); }
    if (data.series) { parts.push(`重复事项 ${data.series.length} 个，打卡 ${data.occurrences?.length ?? 0} 次`); }
    if (data.states) { parts.push(`状态短记 ${data.states.length} 天`); }
    return parts.join(' · ');
  }

  private async revokeHealth(): Promise<void> {
    if (this.healthBusy || !this.appContext) { return; }
    this.healthBusy = true;
    try {
      await revokeHealthRead(this.appContext);
      this.healthCandidates = []; this.chosenHealthConflicts = []; this.healthStale = false;
      this.healthCanRevoke = false; this.healthPermissionFailed = false; this.healthAccessState = '已撤销系统健康授权';
      this.healthNotice = '已撤销健康资料授权，已保存的本机记录仍可查看';
    }
    catch (err) { this.healthNotice = err instanceof Error ? err.message : '撤销失败，请在系统健康授权设置中核对'; }
    finally { this.healthBusy = false; }
  }

  private async requestHealthRead(): Promise<void> {
    if (this.healthBusy || !this.appContext) { return; }
    this.healthBusy = true;
    this.healthNotice = '正在向系统申请只读睡眠与运动权限';
    try {
      this.healthSystemPermissionVisible = true;
      const candidates = await readAuthorizedHealth(this.appContext);
      this.journal = loadJournal(this.folderPath);
      this.healthBase = JSON.stringify(this.journal.entries);
      this.healthCandidates = candidates.slice(0, 200);
      this.healthReadCompleted = true; this.healthStale = false;
      this.healthAvailable = true; this.healthReadAvailable = true; this.healthPermissionFailed = false;
      this.healthAccessState = '已读取系统健康资料'; this.healthCanRevoke = true;
      this.chosenHealthConflicts = [];
      this.healthNotice = this.healthCandidates.length ?
        `读取 ${this.healthCandidates.length} 条系统记录；授权来源与日期均可在确认前核对` : '系统没有返回可导入的睡眠或运动记录';
    } catch (error) {
      this.healthAccessState = error instanceof Error ? error.message : '系统健康数据读取失败';
      this.healthReadCompleted = false;
      if (this.healthAccessState.includes('设备未提供')) { this.healthAvailable = false; this.healthReadAvailable = false; this.healthCanRevoke = false; this.healthPermissionFailed = false; }
      else if (this.healthAccessState.includes('未授予')) { this.healthCanRevoke = false; this.healthPermissionFailed = true; }
      else { this.healthPermissionFailed = true; }
      this.healthNotice = this.healthAccessState;
    } finally { this.healthSystemPermissionVisible = false; this.healthBusy = false; }
  }

  private healthDuplicateCount(): number {
    return this.healthCandidates.filter((candidate: HabitEntry): boolean => this.journal.entries.some((entry: HabitEntry): boolean =>
      entry.id === candidate.id || (candidate.source !== undefined && entry.source === candidate.source && entry.sourceId === candidate.sourceId))).length;
  }

  private healthConflicts(): HabitEntry[] {
    return this.healthCandidates.filter((candidate: HabitEntry): boolean => {
      if (this.journal.entries.some((entry: HabitEntry): boolean => entry.id === candidate.id ||
        (candidate.source !== undefined && entry.source === candidate.source && entry.sourceId === candidate.sourceId))) { return false; }
      return this.journal.entries.some((entry: HabitEntry): boolean => this.healthOverlaps(entry, candidate)) ||
        (candidate.kind === 'sleep' && this.healthCandidates.some((other: HabitEntry): boolean =>
          other.id !== candidate.id && other.kind === 'sleep' && other.day === candidate.day));
    });
  }

  private healthOverlaps(existing: HabitEntry, candidate: HabitEntry): boolean {
    return existing.day === candidate.day && existing.kind === candidate.kind &&
      (candidate.kind === 'sleep' || existing.source === undefined);
  }

  private chooseHealthConflict(candidate: HabitEntry, selected: boolean): void {
    if (this.healthStale) { return; }
    const remove = this.healthCandidates.filter((row: HabitEntry): boolean => row.id === candidate.id ||
      (candidate.kind === 'sleep' && row.kind === 'sleep' && row.day === candidate.day)).map((row: HabitEntry): string => row.id);
    const keep = this.chosenHealthConflicts.filter((id: string): boolean => !remove.includes(id));
    this.chosenHealthConflicts = selected ? keep.concat(candidate.id) : keep;
  }

  private sleepReplacements(candidate: HabitEntry): HabitEntry[] {
    if (candidate.kind !== 'sleep' || !this.chosenHealthConflicts.includes(candidate.id)) { return []; }
    return this.journal.entries.filter((entry: HabitEntry): boolean => entry.kind === 'sleep' && entry.day === candidate.day);
  }

  private healthImportRows(): HabitEntry[] {
    const conflicts = this.healthConflicts();
    return this.healthCandidates.filter((candidate: HabitEntry): boolean => {
      if (this.journal.entries.some((entry: HabitEntry): boolean => entry.id === candidate.id ||
        candidate.source !== undefined && entry.source === candidate.source && entry.sourceId === candidate.sourceId)) { return false; }
      return !conflicts.some((entry: HabitEntry): boolean => entry.id === candidate.id) || this.chosenHealthConflicts.includes(candidate.id);
    });
  }
  private healthReplacementCount(): number {
    const ids = new Set<string>();
    for (const candidate of this.healthImportRows()) { for (const old of this.sleepReplacements(candidate)) { ids.add(old.id); } }
    return ids.size;
  }
  private refreshHealthPreview(): void {
    try {
      this.journal = loadJournal(this.folderPath); this.loaded = true;
      this.healthBase = JSON.stringify(this.journal.entries); this.healthStale = false; this.chosenHealthConflicts = [];
      this.healthNotice = '预览已刷新，同日冲突选择已清空，请重新核对';
    } catch { this.healthStale = true; this.healthNotice = '本机记录读取失败，原候选及选择已保留，请重试'; }
  }

  private confirmHealthImport(): void {
    if (!this.healthCandidates.length || !this.loaded || this.healthBusy || this.fileBusy || this.savingTransfer) { return; }
    this.savingTransfer = true;
    try {
      const latest = loadJournal(this.folderPath);
      if (this.healthBase !== JSON.stringify(latest.entries)) {
        this.journal = latest; this.healthStale = true; this.chosenHealthConflicts = [];
        this.healthNotice = '本机记录有更改，请刷新冲突预览后再次确认'; return;
      }
      this.journal = latest;
      const kept = this.healthImportRows();
      if (!kept.length) { this.healthNotice = '本次没有选择可新增的记录；来源重复会跳过'; return; }
      const duplicates = this.healthDuplicateCount();
      const replacedSleepIds = new Set<string>();
      for (const candidate of kept) {
        for (const sleep of this.sleepReplacements(candidate)) { replacedSleepIds.add(sleep.id); }
      }
      const base = this.healthBase;
      const expectedEntries = mergeHealthImportEntries(latest.entries, kept, replacedSleepIds);
      this.journal = updateJournal(this.folderPath, (current: Journal): void => {
        if (JSON.stringify(current.entries) !== base) { throw new Error('本机健康记录已变化，请刷新冲突预览后再导入'); }
        current.entries = mergeHealthImportEntries(current.entries, kept, replacedSleepIds);
      });
      if (JSON.stringify(this.journal.entries) !== JSON.stringify(expectedEntries)) { throw new Error('保存后的本机健康记录与导入预览不一致，请刷新后重试'); }
      invalidateHealthUndo();
      this.healthNotice = `已导入 ${kept.length} 条，替换睡眠 ${replacedSleepIds.size} 条，来源重复跳过 ${duplicates} 条`;
      this.healthCandidates = []; this.healthStale = false; this.healthBase = JSON.stringify(this.journal.entries);
      this.chosenHealthConflicts = [];
    } catch (error) {
      this.healthNotice = error instanceof Error ? error.message : '导入保存失败，本机记录未覆盖';
      try {
        this.journal = loadJournal(this.folderPath);
        if (JSON.stringify(this.journal.entries) !== this.healthBase) { this.healthStale = true; this.chosenHealthConflicts = []; }
      } catch { this.loaded = false; }
    } finally { this.savingTransfer = false; }
  }

  private async addReminder(): Promise<void> {
    const parts = this.reminderTime.split(':');
    const hour = Number(parts[0]);
    const minute = Number(parts[1]);
    const title = this.reminderTitle.trim();
    if (!this.loaded || !title || !/^([01]\d|2[0-3]):[0-5]\d$/.test(this.reminderTime) || !['water','activity','sleep'].includes(this.reminderKind) || parts.length !== 2 || !Number.isInteger(hour) || hour < 0 || hour > 23 ||
      !Number.isInteger(minute) || minute < 0 || minute > 59 || !this.reminderDays.length || !this.appContext) {
      this.reminderNotice = '请填写标题、有效时间和至少一个重复日';
      return;
    }
    if (this.reminderBusy) { return; }
    this.reminderBusy = true;
    const id = this.reminderEditing || uniqueId();
    const previous = this.reminderOriginal ? JSON.parse(this.reminderOriginal) as LifeReminder : undefined;
    const reminder: LifeReminder = { id: id, title: title, kind: this.reminderKind, hour: hour,
      minute: minute, weekdays: this.reminderDays.slice(), enabled: this.reminderEnabled };
    try {
      if (reminder.enabled) { await requestReminderPermission(this.appContext); } reminder.preferSystem = true;
      const saved = await this.saveRule(reminder, previous ? this.reminderVersion(previous) : '');
      if (saved) { this.reminderEditing = ''; this.reminderTitle = ''; this.reminderBase = ''; this.reminderOriginal = ''; this.activeSection = 'reminders'; }
      this.refreshPermission();
    } catch (error) {
      this.reminderNotice = error instanceof Error ? error.message : '保存提醒失败';
    } finally { this.reminderBusy = false; }
  }

  private reminderVersion(rule: LifeReminder): string {
    return JSON.stringify([rule.id, rule.title, rule.kind, rule.hour, rule.minute, rule.weekdays, rule.enabled, rule.preferSystem]);
  }

  private async saveRule(rule: LifeReminder, expected: string): Promise<boolean> {
    this.journal = updateJournal(this.folderPath, (latest: Journal): void => {
      const life = latest.life ?? emptyLife();
      const current = life.reminders.find((row: LifeReminder): boolean => row.id === rule.id);
      if ((current ? this.reminderVersion(current) : '') !== expected) { throw new Error('这条提醒已更新，请返回重新打开；填写仍保留'); }
      if (current) {
        rule.systemReminderId = current.systemReminderId;
        if (current.kind === rule.kind && current.hour === rule.hour && current.minute === rule.minute && JSON.stringify(current.weekdays) === JSON.stringify(rule.weekdays)) {
          rule.handledDay = current.handledDay; rule.snoozeUntil = current.snoozeUntil;
        }
      }
      life.reminders = life.reminders.filter((row: LifeReminder): boolean => row.id !== rule.id).concat(rule);
      latest.life = life;
    });
    try {
      if (this.appContext) { await reconcileReminders(this.appContext); }
      this.journal = loadJournal(this.folderPath);
      const saved = this.journal.life?.reminders.find((row: LifeReminder): boolean => row.id === rule.id);
      this.reminderNotice = !saved?.enabled ? '已暂停' : saved.systemReminderId !== undefined ? '已安排系统提醒' : '已保存，使用今日页提醒';
      if (!saved || this.reminderVersion(saved) !== this.reminderVersion(rule)) {
        throw new Error('提醒规则保存后已在其他入口变化，请重新打开；当前输入仍保留');
      }
    } catch (error) {
      this.reminderNotice = error instanceof Error && error.message.includes('保存后') ? error.message :
        '提醒规则已保存，系统排程未完成；可重试排程或在今日页处理';
      try {
        this.journal = loadJournal(this.folderPath);
        const saved = this.journal.life?.reminders.find((row: LifeReminder): boolean => row.id === rule.id);
        if (saved && this.reminderVersion(saved) === this.reminderVersion(rule)) {
          this.reminderNotice = !saved.enabled ? '已暂停' : '规则已保存，系统排程未完成；可重试排程或使用今日页提醒';
        } else { this.reminderNotice = '提醒已保存，但近期修改覆盖了页面状态；请返回重新读取'; }
      } catch { this.noticeText = '排程失败且提醒重新读取失败；请重新读取本机资料后重试'; }
    }
    this.validatePreviews(); return true;
  }

  private async toggleReminder(reminder: LifeReminder): Promise<void> {
    if (this.reminderBusy || !this.appContext) { return; }
    this.reminderBusy = true;
    const enabled = !reminder.enabled;
    try {
      const updatedReminder: LifeReminder = { id: reminder.id, title: reminder.title, kind: reminder.kind,
        hour: reminder.hour, minute: reminder.minute, weekdays: reminder.weekdays, enabled: enabled };
      if (enabled) { await requestReminderPermission(this.appContext); }
      updatedReminder.preferSystem = true;
      await this.saveRule(updatedReminder, this.reminderVersion(reminder));
      this.refreshPermission();
    } catch (error) {
      this.reminderNotice = error instanceof Error ? error.message : '系统提醒状态更新失败';
    } finally { this.reminderBusy = false; }
  }

  private reminderDraft(): string {
    return JSON.stringify([this.reminderTitle, this.reminderKind, this.reminderTime, this.reminderDays.slice().sort((a: number, b: number): number => a - b), this.reminderEnabled]);
  }

  private chooseReminderTime(): void {
    const parts = this.reminderTime.split(':');
    const selected = new Date();
    if (parts.length === 2 && /^([01]\d|2[0-3]):[0-5]\d$/.test(this.reminderTime)) {
      selected.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
    }
    this.getUIContext().showTimePickerDialog({ selected: selected, useMilitaryTime: true, onAccept: (value: TimePickerResult): void => {
      if (value.hour === undefined || value.minute === undefined) { return; }
      this.reminderTime = `${String(value.hour).padStart(2, '0')}:${String(value.minute).padStart(2, '0')}`;
    } });
  }

  private async retryReminderSchedules(): Promise<void> {
    if (!this.appContext || this.reminderBusy || !this.loaded) { return; }
    this.reminderBusy = true;
    try {
      const authorized = await requestReminderPermission(this.appContext);
      if (authorized) { this.journal = updateJournal(this.folderPath, (latest: Journal): void => {
        for (const rule of latest.life?.reminders ?? []) { if (rule.enabled) { rule.preferSystem = true; } }
      }); }
      await reconcileReminders(this.appContext);
      this.journal = loadJournal(this.folderPath);
      this.reminderNotice = authorized ? '系统排程已重新核对' : '未开启通知，规则继续在今日页处理';
      await this.refreshPermission();
    } catch (error) { this.reminderNotice = error instanceof Error ? error.message : '排程仍未成功，已启用规则继续在今日页显示'; }
    finally { this.reminderBusy = false; }
  }

  private leaveGoals(target: string): void { this.confirmLeave(target, '目标尚未保存', '最后一次调整未能保存，继续调整或放弃这次未保存的修改。'); }
  private leaveReminder(target: string): void {
    if (this.reminderBusy) { return; }
    if (this.reminderDraft() !== this.reminderBase || this.reminderNotice.includes('失败') || this.reminderNotice.includes('更新')) { this.confirmLeave(target, '提醒尚未保存', '继续填写或放弃这次草稿，现有规则保留。'); }
    else { this.activeSection = target; this.noticeText = ''; }
  }
  private confirmLeave(target: string, title: string, message: string): void {
    if (this.discardOpen) { return; } this.discardOpen = true;
    this.getUIContext().showAlertDialog({ title: title, message: message,
      primaryButton: { value: '继续填写', action: (): void => { this.discardOpen = false; } },
      secondaryButton: { value: '放弃修改', action: (): void => {
        this.discardOpen = false;
        if (this.activeSection === 'goals') { this.reloadLocal(); }
        if (this.activeSection === 'service' || this.activeSection === 'sync') {
          this.serviceAddressText = readAppPreferences(this.folderPath).serviceUrl; this.serviceBase = this.serviceAddressText;
        }
        this.activeSection = target; this.noticeText = '';
      } }, cancel: (): void => { this.discardOpen = false; } });
  }


  private setReminderDay(day: number): void {
    this.reminderDays = this.reminderDays.includes(day) ?
      this.reminderDays.filter((value: number): boolean => value !== day) : this.reminderDays.concat(day);
  }

  aboutToAppear(): void {
    this.alive = true;
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.appContext = context;
    this.folderPath = context.filesDir;
    this.stopWatchingCatalog();
    this.stopWatchingCatalog = watchCatalog((): void => { this.reloadPublicCatalog(); });
    const route = this.getUIContext().getRouter().getParams() as SettingsRoute;
    if (route?.section === 'backup' || route?.section === 'sync' || route?.section === 'recipes') {
      this.activeSection = route.section;
      this.entrySection = route.section;
    }
    if (route?.section === 'goals' || route?.section === 'health' || route?.section === 'reminders' || route?.section === 'account') {
      this.activeSection = route.section;
    }
    try { this.appVersion = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT).versionName; } catch {}
    this.reloadLocal();
    const prefs: AppPreferenceValues = readAppPreferences(this.folderPath);
    this.serviceAddressText = prefs.serviceUrl; this.serviceBase = prefs.serviceUrl;
    try {
      accountRepository.configureServiceAddress(prefs.serviceUrl);
    } catch {
      this.noticeText = '保存的同步服务地址无效';
    }
    this.refreshAccount();
    this.reloadPublicCatalog();
    if (AppStorage.get<boolean>('v3OpenPrivateRecipes') === true) {
      AppStorage.setOrCreate<boolean>('v3OpenPrivateRecipes', false);
      if (this.signedIn) {
        this.activeSection = 'recipes';
      } else {
        this.activeSection = 'account'; this.noticeText = '登录后可查看个人菜谱';
      }
    }
  }

  onPageShow(): void {
    const restoreTick = AppStorage.get<string>('v4JournalRestoreTick') ?? '';
    if (restoreTick && restoreTick !== this.lastRestoreTick) { this.lastRestoreTick = restoreTick; this.clearRestore(); }
    this.reloadPublicCatalog();
    this.reloadLocal((this.activeSection === 'goals' && this.goalDraftDirty()) || this.activeSection === 'reminder-form' || this.activeSection === 'service' && this.serviceAddressText !== this.serviceBase);
    this.validatePreviews();
    this.refreshPermission(); this.refreshAccount();
    if (this.recipeAuthReturn && this.signedIn) { this.returnFromAuth(); }
    if (this.activeSection === 'recipes' && this.signedIn) { this.loadPrivateRecipes(); }
  }

  private validatePreviews(): void {
    if (this.pendingJournal) {
      try { this.restoreStale = !restorePreviewIsCurrent(this.folderPath, this.pendingJournal); }
      catch { this.restoreStale = true; }
      if (this.restoreStale) { this.restoreChecked = false; this.restoreNotice = '本机资料已更新，请刷新比较后重新确认'; }
    }
    if (this.pendingTransfer) {
      this.transferStale = !this.loaded || this.previewBase !== JSON.stringify(this.journal);
      if (this.transferStale) { this.allowGoalReplacement = false; }
    }
    if (this.healthCandidates.length) {
    this.healthStale = !this.loaded || this.healthBase !== JSON.stringify(this.journal.entries);
      if (this.healthStale) { this.chosenHealthConflicts = []; }
    }
  }

  private async refreshPermission(): Promise<void> {
    if (this.permissionBusy || this.reminderBusy || !this.appContext) { return; }
    this.permissionBusy = true;
    try {
      this.notificationState = canIUse('SystemCapability.Notification.ReminderAgent') ?
        (await notificationManager.isNotificationEnabled() ? '已开启' : '已关闭') : '设备不支持';
      try { await reconcileReminders(this.appContext); }
      catch { this.reminderNotice = '部分系统排程未完成，相关规则使用今日页提醒，可重新同步'; }
      if (this.alive) { this.reloadLocal(this.activeSection === 'goals' && this.goalDraftDirty()); this.validatePreviews(); }
    } catch { this.notificationState = '无法读取'; this.reminderNotice = '无法读取系统通知状态，可重试或打开系统通知设置'; }
    finally { this.permissionBusy = false; }
  }

  onPageHide(): void { /* Native pickers and system settings may hide the page; keep drafts and previews. */ }


  private async notificationSettings(): Promise<void> {
    if (!this.appContext) { this.reminderNotice = '请返回后重试'; return; }
    if (!canIUse('SystemCapability.Notification.ReminderAgent')) { this.reminderNotice = '设备不支持系统通知设置；启用规则会在今日页显示'; return; }
    try { await notificationManager.openNotificationSettings(this.appContext); }
    catch { this.reminderNotice = '可在系统设置的通知管理中选择本应用'; }
    await this.refreshPermission();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.stopWatchingCatalog();
    this.catalogLoadId++;
    this.clearPhotoDraft();
    this.photoRevision++;
    this.listRevision++;
  }

  private reloadLocal(preserveGoals: boolean = false): void {
    try {
      this.journal = loadJournal(this.folderPath); this.loaded = true;
      if (!preserveGoals) {
        this.waterGoal = this.journal.local?.waterGoalMl || 2000;
        this.sleepGoal = this.journal.local?.sleepGoalMinutes ?? 480;
        this.workoutGoal = this.journal.local?.workoutGoalMinutes ?? 30;
        this.goalsBase = this.goalSnapshot(this.journal);
      }
    } catch { this.loaded = false; this.noticeText = '本机资料读取失败，不能保存设置；可重试读取或从有效备份恢复'; }
  }


  private refreshAccount(): void {
    const session = accountRepository.sessionState();
    this.signedIn = session.phase === 'signed-in' && !!session.expiresAt && Date.parse(session.expiresAt) > Date.now();
    this.signedUser = this.signedIn ? (session.user?.username ?? '') : '';
    const owner = this.signedIn ? JSON.stringify([accountRepository.serviceAddress(), session.user?.id]) : '';
    if (!owner || owner !== this.privateOwner) {
      this.listRevision++; this.photoRevision++;
      this.privateRecipes = []; this.shoppingSelections = []; this.privateRecipesLoaded = false;
      this.privateRecipesLoading = false; this.privateRecipeLimitReached = false;
      this.privateRecipeQuery = ''; this.privateRecipeFilter = '全部';
      if (this.privateOwner && (owner || !this.recipeAuthReturn && !this.isRecipeSection())) {
        this.clearPhotoDraft(); this.draft = undefined; this.selectedRecipe = undefined; this.selectedPhoto = undefined;
        this.recipeEditMode = ''; this.importUrl = ''; this.recipeAuthReturn = '';
        if (this.isRecipeSection()) { this.activeSection = 'recipes'; }
      }
    }
    if (owner || !this.isRecipeSection()) { this.privateOwner = owner; }
  }

  private isRecipeSection(): boolean {
    return this.activeSection === 'recipes' || this.activeSection.startsWith('recipe-') || this.activeSection === 'photo-preview';
  }

  private async loadPrivateRecipes(): Promise<void> {
    if (!this.signedIn || this.privateRecipesLoading || this.busy) { return; }
    const revision = ++this.listRevision;
    this.privateRecipesLoading = true; this.privateRecipeError = '';
    try {
      const rows = await accountRepository.listMyRecipes();
      if (!this.alive || revision !== this.listRevision) { return; }
      this.setRecipeList(rows);
    } catch (error) {
      if (revision !== this.listRevision || !this.alive) { return; }
      this.reportPrivateRecipeError(error);
    } finally {
      if (revision === this.listRevision) { this.privateRecipesLoading = false; }
    }
  }

  private setRecipeList(rows: PrivateRecipeRecord[]): void {
    this.privateRecipes = rows;
    this.privateRecipesLoaded = true;
    this.privateRecipeError = '';
    this.privateRecipeLimitReached = rows.length >= 500;
    this.setPrivateRecipeFilters();
    this.shoppingSelections = this.shoppingSelections.filter((selection: RecipeSelection): boolean =>
      rows.some((row: PrivateRecipeRecord): boolean => row.id === selection.recipeId && !privateShoppingIssue(row)));
  }

  private filteredPrivateRecipes(): PrivateRecipeRecord[] {
    const query = this.privateRecipeQuery.trim().toLocaleLowerCase();
    return this.privateRecipes.slice().sort((left: PrivateRecipeRecord, right: PrivateRecipeRecord): number =>
      right.createdAt.localeCompare(left.createdAt)).filter((recipe: PrivateRecipeRecord): boolean =>
      (this.privateRecipeFilter === '全部' || (recipe.category?.trim() || '未分类') === this.privateRecipeFilter) &&
      (!query || recipe.name.toLocaleLowerCase().includes(query) || recipe.ingredients.some((item: PrivateRecipeIngredient): boolean => item.name.toLocaleLowerCase().includes(query))));
  }

  private privateRecipeCategories(): string[] {
    const values = this.privateRecipes.map((recipe: PrivateRecipeRecord): string => recipe.category?.trim() || '未分类');
    return ['全部'].concat(Array.from(new Set<string>(values)).sort((left: string, right: string): number => left.localeCompare(right)));
  }

  private privateRecipeSlotLabel(slot: string): string {
    if (slot === 'breakfast') { return '早餐'; }
    if (slot === 'lunch') { return '午餐'; }
    if (slot === 'dinner') { return '晚餐'; }
    return '';
  }

  private privateRecipeDifficultyLabel(difficulty: string | null | undefined): string {
    if (difficulty === 'easy') { return '简单'; }
    if (difficulty === 'medium') { return '适中'; }
    if (difficulty === 'hard') { return '较难'; }
    return '难度未填写';
  }

  private categoryOptions(): SelectOption[] {
    return this.privateRecipeCategories().map((value: string): SelectOption => ({ value: value }));
  }

  private setPrivateRecipeFilters(): void {
    const categories = this.privateRecipeCategories();
    if (!categories.includes(this.privateRecipeFilter)) { this.privateRecipeFilter = '全部'; }
    if (this.privateRecipeQuery.trim().length > 0 || this.privateRecipeFilter !== '全部') { this.noticeText = ''; }
  }

  private startEditor(mode: string, input: PrivateRecipeInput, parent: string): void {
    this.recipeEditMode = mode; this.recipeReturnSection = parent;
    this.editName = input.name; this.editCategory = input.category ?? ''; this.editDifficulty = input.difficulty ?? '';
    this.editMealSlots = input.mealSlots.join(',');
    this.editServings = input.servings === null ? '' : String(input.servings);
    this.editMinutes = input.timeMinutes === null ? '' : String(input.timeMinutes);
    this.editIngredientRows = JSON.parse(JSON.stringify(input.ingredients)) as PrivateRecipeIngredient[];
    this.editStepRows = JSON.parse(JSON.stringify(input.steps)) as PrivateRecipeStep[];
    this.quantityTexts = input.ingredients.map((row: PrivateRecipeIngredient): string => row.quantity === null ? '' : String(row.quantity));
    this.ingredientKeys = input.ingredients.map((): string => uniqueId());
    this.stepKeys = input.steps.map((): string => uniqueId());
    this.privateRecipeError = ''; this.noticeText = '';
    this.recipeDraftBase = this.recipeDraftSnapshot(); this.activeSection = 'recipe-edit';
  }

  private beginRecipeEdit(): void {
    if (!this.selectedRecipe || this.busy || !this.signedIn) { return; }
    this.clearPhotoDraft();
    this.startEditor('edit', this.selectedRecipe, 'recipe-detail');
  }

  private recipeDraftSnapshot(): string {
    return JSON.stringify([this.editName, this.editCategory, this.editDifficulty, this.editMealSlots,
      this.editServings, this.editMinutes, this.editIngredientRows, this.quantityTexts, this.editStepRows,
      this.photoFile?.path ?? '', this.recipePhotoRemoved]);
  }

  private recipeDraftDirty(): boolean {
    return this.recipeEditMode !== '' && this.recipeDraftSnapshot() !== this.recipeDraftBase;
  }

  private beginManualRecipe(): void {
    if (!this.signedIn) { this.openAuth(); return; }
    if (this.privateRecipesLoaded && this.privateRecipes.length >= 500) {
      this.privateRecipeLimitReached = true; this.activeSection = 'recipe-limit'; return;
    }
    this.privateRecipeLimitReached = false;
    this.clearPhotoDraft(); this.selectedPhoto = undefined; this.selectedRecipe = undefined; this.draft = undefined;
    this.startEditor('new', { name: '', category: null, difficulty: null, mealSlots: [], servings: null,
      timeMinutes: null, ingredients: [{ name: '', quantity: null, unit: null, pending: false }],
      steps: [], source: null }, 'recipes');
  }

  private addPrivateIngredient(): void {
    if (this.editIngredientRows.length >= 60) { this.noticeText = '最多保存 60 项食材'; return; }
    this.editIngredientRows = this.editIngredientRows.concat({ name: '', quantity: null, unit: '', pending: false });
    this.ingredientKeys.push(uniqueId()); this.quantityTexts.push('');
  }

  private removePrivateIngredient(index: number): void {
    if (this.editIngredientRows.length <= 1) { return; }
    this.editIngredientRows = this.editIngredientRows.filter((_row: PrivateRecipeIngredient, rowIndex: number): boolean => rowIndex !== index);
    this.ingredientKeys.splice(index, 1); this.quantityTexts.splice(index, 1);
  }

  private addPrivateStep(): void {
    if (this.editStepRows.length >= 60) { this.noticeText = '最多保存 60 步做法'; return; }
    this.editStepRows = this.editStepRows.concat({ text: '', section: null });
    this.stepKeys.push(uniqueId());
  }

  private removePrivateStep(index: number): void {
    this.editStepRows = this.editStepRows.filter((_row: PrivateRecipeStep, rowIndex: number): boolean => rowIndex !== index);
    this.stepKeys.splice(index, 1);
  }

  private changeIngredient(index: number, field: string, value: string | boolean): void {
    const rows = this.editIngredientRows.slice();
    const row = rows[index];
    if (!row) { return; }
    if (field === 'name' && typeof value === 'string') { row.name = value; }
    else if (field === 'quantity' && typeof value === 'string') { this.quantityTexts[index] = value; row.quantity = value.trim() ? Number(value) : null; }
    else if (field === 'unit' && typeof value === 'string') { row.unit = value; }
    else if (field === 'raw' && typeof value === 'string') { row.raw = value; }
    else if (field === 'pending' && typeof value === 'boolean') {
      row.pending = value; this.quantityTexts[index] = ''; row.reason = undefined;
      if (value) { row.raw = row.raw?.trim() || `${row.name} 用量待确认`; row.quantity = null; row.unit = null; }
      else { row.raw = undefined; row.quantity = null; row.unit = ''; }
    }
    this.editIngredientRows = rows;
    this.privateRecipeError = '';
  }

  private changeStep(index: number, field: string, value: string): void {
    const rows = this.editStepRows.slice();
    const row = rows[index];
    if (!row) { return; }
    if (field === 'section') { row.section = value.trim() || null; }
    else { row.text = value; }
    this.editStepRows = rows;
    this.privateRecipeError = '';
  }

  private askDiscardRecipeEdits(target: string): void {
    if (this.busy) { return; }
    if (!this.recipeDraftDirty()) { this.leaveRecipeEditor(target); return; }
    this.getUIContext().showAlertDialog({ title: '放弃未保存的修改？', message: '继续编辑会保留当前输入和照片。',
      primaryButton: { value: '继续编辑', action: (): void => {} },
      secondaryButton: { value: '放弃修改', fontColor: $r('app.color.v4_warning'), action: (): void => { this.leaveRecipeEditor(target); } } });
  }

  private leaveRecipeEditor(target: string): void {
    if (target === 'recipe-preview') {
      this.replacePhotoFile(this.draftPhoto); this.selectedPhoto = this.draftPixel;
    } else {
      this.clearPhotoDraft(); this.selectedPhoto = this.originalPhoto;
    }
    this.recipeEditMode = ''; this.activeSection = target;
    this.privateRecipeError = ''; this.privateRecipePhotoError = ''; this.noticeText = '';
  }

  private goalValue(kind: string): number {
    if (kind === 'water') { return this.waterGoal; }
    if (kind === 'sleep') { return this.sleepGoal; }
    return this.workoutGoal;
  }

  private canStep(kind: string, delta: number): boolean {
    const next: number = this.goalValue(kind) + delta;
    if (kind === 'water') { return next >= 500 && next <= 5000; }
    if (kind === 'sleep') { return next >= 240 && next <= 720; }
    return next >= 10 && next <= 120;
  }

  private goalSnapshot(journal: Journal): string {
    const local = localData(journal);
    return JSON.stringify([local.waterGoalMl || 2000, local.sleepGoalMinutes ?? 480, local.workoutGoalMinutes ?? 30]);
  }

  private goalDraftDirty(): boolean {
    if (!this.goalsBase) { return false; }
    const base = JSON.parse(this.goalsBase) as number[];
    return this.waterGoal !== base[0] || this.sleepGoal !== base[1] || this.workoutGoal !== base[2];
  }

  private setGoal(kind: string, delta: number): void {
    if (!this.loaded || !this.canStep(kind, delta)) { return; }
    if (kind === 'water') { this.waterGoal += delta; }
    else if (kind === 'sleep') { this.sleepGoal += delta; }
    else { this.workoutGoal += delta; }
    this.persistGoals();
  }

  private persistGoals(): boolean {
    if (!this.loaded) { this.noticeText = '请先重新读取本机资料'; return false; }
    if (!Number.isInteger(this.waterGoal) || this.waterGoal < 500 || this.waterGoal > 5000 || this.waterGoal % 250 ||
      !Number.isInteger(this.sleepGoal) || this.sleepGoal < 240 || this.sleepGoal > 720 || this.sleepGoal % 30 ||
      !Number.isInteger(this.workoutGoal) || this.workoutGoal < 10 || this.workoutGoal > 120 || this.workoutGoal % 5) {
      this.noticeText = '请核对目标范围和调整步长'; return false;
    }
    try {
      this.journal = updateJournal(this.folderPath, (latest: Journal): void => {
        if (this.goalSnapshot(latest) !== this.goalsBase) { throw new Error('目标已在其他入口更新，请重新读取目标后再调整'); }
        const local = localData(latest);
        local.waterGoalMl = this.waterGoal; local.sleepGoalMinutes = this.sleepGoal; local.workoutGoalMinutes = this.workoutGoal;
      });
      this.goalsBase = this.goalSnapshot(this.journal); this.noticeText = '每日目标已保存'; this.validatePreviews(); return true;
    } catch (error) { this.noticeText = error instanceof Error ? error.message : '目标保存失败，调整值已保留，可重试'; return false; }
  }

  private saveGoals(): void { this.persistGoals(); }
  private refreshGoalVersion(): void {
    this.getUIContext().showAlertDialog({ title: '重新读取当前目标？', message: '将放弃这次未保存的调整，读取其他入口已保存的目标。',
      primaryButton: { value: '保留调整', action: (): void => {} },
      secondaryButton: { value: '重新读取', action: (): void => { this.reloadLocal(); } } });
  }
  private resetGoals(): void {
    this.waterGoal = 2000; this.sleepGoal = 480; this.workoutGoal = 30;
    if (this.persistGoals()) { this.noticeText = '已恢复默认目标'; }
  }


  private async saveServiceAddress(): Promise<void> {
    if (this.savingServiceAddress) { return; }
    this.savingServiceAddress = true;
    let address = '';
    try { address = normalizeServiceAddress(this.serviceAddressText); } catch (error) { this.noticeText = error instanceof Error ? error.message : '服务地址无效'; this.savingServiceAddress = false; return; }
    if (readAppPreferences(this.folderPath).serviceUrl !== this.serviceBase) {
      this.noticeText = '服务地址已在其他入口改变，请返回重新打开'; this.savingServiceAddress = false; return;
    }
    const originalAddress = this.serviceBase;
    try {
      if (this.appContext) {
        const previous = await loadCatalogSnapshot(this.appContext, readAppPreferences(this.folderPath).serviceUrl);
        this.journal = preserveMealRecipeSnapshots(this.folderPath, previous.recipes.concat(previous.legacyRecipes));
      }
      const normalized = address;
      const prefs: AppPreferenceValues = readAppPreferences(this.folderPath);
      if (prefs.serviceUrl !== originalAddress) { throw new Error('服务地址在保存前发生变化，请返回重新打开'); }
      accountRepository.configureServiceAddress(normalized);
      try { writeAppPreferences(this.folderPath, { serviceUrl: normalized, onboardingComplete: prefs.onboardingComplete }); }
      catch (error) {
        try { accountRepository.configureServiceAddress(originalAddress); } catch { /* Keep original endpoint binding when reverting fails. */ }
        if (error instanceof Error) { throw new Error(error.message); }
        throw new Error('服务地址保存失败');
      }
      this.serviceAddressText = normalized; this.serviceBase = normalized;
      this.publicCatalog = [];
      this.shoppingPublicSelections = [];
      this.reloadPublicCatalog();
      if (this.appContext) { refreshCatalog(this.appContext, normalized).catch((): void => {}); }
      this.refreshAccount();
      this.noticeText = '同步服务地址已保存';
      this.serviceBase = normalized; this.activeSection = 'sync';
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '服务地址保存失败';
    } finally { this.savingServiceAddress = false; }
  }

  private async reloadPublicCatalog(): Promise<void> {
    const context = this.appContext;
    if (!context) { return; }
    const endpoint = readAppPreferences(this.folderPath).serviceUrl;
    const requestId = ++this.catalogLoadId;
    try {
      const cached = await loadCatalogSnapshot(context, endpoint);
      if (requestId !== this.catalogLoadId || readAppPreferences(this.folderPath).serviceUrl !== endpoint) { return; }
      this.publicCatalog = cached.recipes;
      this.catalogVersion = cached.version;
      this.catalogUpdatedAt = cached.updatedAt;
      this.catalogStatus = catalogSyncStatus(endpoint) || (cached.version ? '公共菜谱已缓存 · 可离线使用' : '使用内置菜谱 · 可离线使用');
      this.shoppingPublicSelections = this.shoppingPublicSelections.filter((selection: RecipeSelection): boolean =>
        cached.recipes.some((recipe: CatalogRecipe): boolean => recipe.id === selection.recipeId));
    } catch { this.catalogStatus = '菜谱缓存读取失败'; }
  }

  private async refreshPublicCatalog(): Promise<void> {
    if (!this.appContext || this.catalogRefreshing) { return; }
    this.catalogRefreshing = true;
    this.catalogStatus = '正在检查菜谱更新';
    try { await refreshCatalog(this.appContext, readAppPreferences(this.folderPath).serviceUrl, true); }
    catch { /* The retained release and error are shown after reloading status. */ }
    finally { this.catalogRefreshing = false; await this.reloadPublicCatalog(); }
  }

  private async exportBackup(): Promise<void> {
    if (!this.appContext || this.fileBusy) { return; }
    this.fileBusy = true;
    this.restoreChecked = false;
    try {
      const latest = loadJournal(this.folderPath);
      this.journal = latest; this.loaded = true;
      const saved = await exportJournal(this.appContext, latest, '贪狼化忌备份.json');
      this.noticeText = saved ? '已导出 JSON 备份（不含餐次照片）' : '已取消导出';
    } catch {
      this.noticeText = '未能导出备份';
    }
    this.fileBusy = false; this.validatePreviews();
    if (this.restoreSheet) { this.restoreNotice = this.noticeText; }
  }

  private async exportMediaBackup(): Promise<void> {
    if (!this.appContext || this.fileBusy) { return; }
    this.fileBusy = true;
    this.restoreChecked = false;
    try {
      const latest = loadJournal(this.folderPath);
      this.journal = latest; this.loaded = true;
      const result = await exportJournalV4(this.appContext, latest);
      this.noticeText = !result.saved ? '已取消导出' : result.photosUnavailable ?
        `v4 备份已导出；${result.photosUnavailable} 个照片附件未纳入或不可用，餐次与状态已包含，请重新选择照片后再备份` :
        'v4 完整备份已导出，包含本机餐次照片';
    } catch (error) {
      this.noticeText = error instanceof Error ? `v4 备份未完成：${error.message}；本机餐次与状态未改变，所选目标文件可能不完整，请重新导出后再恢复` :
        'v4 备份未完成；本机餐次与状态未改变，所选目标文件可能不完整，请重新导出后再恢复';
    }
    this.fileBusy = false; this.validatePreviews();
    if (this.restoreSheet) { this.restoreNotice = this.noticeText; }
  }

  private async selectBackup(): Promise<void> {
    if (!this.appContext || this.fileBusy) { return; }
    this.fileBusy = true;
    this.restoreChecked = false;
    try {
      const preview = await chooseJournal(this.appContext);
      if (!preview) { this.noticeText = '已取消选择，现有本机资料保持不变'; return; }
      if (this.activeSection !== 'backup') { discardJournalRestoreMedia(this.appContext, preview); return; }
      const comparison = restoreComparison(preview);
      this.restoreStale = false;
      this.restoreSummary = comparison.summary; this.restoreRows = comparison.rows;
      this.restoreSourceVersion = comparison.sourceVersion; this.pendingJournal = preview;
      this.restoreNotice = ''; this.restoreSheet = true; this.activeSection = 'backup';
    } catch (error) {
      this.noticeText = error instanceof Error ? `无法读取备份：${error.message}；原数据及当前预览均保留` : '无法读取备份，原数据及当前预览均保留';
    } finally { this.fileBusy = false; }
  }

  private clearRestore(): void {
    discardJournalRestoreMedia(this.appContext, this.pendingJournal);
    this.restoreStale = false; this.restoreRefreshBusy = false; this.restoreSheet = false; this.pendingJournal = undefined;
    this.restoreSummary = ''; this.restoreRows = []; this.restoreSourceVersion = 3; this.restoreNotice = ''; this.restoreChecked = false;
  }

  private refreshRestoreComparison(): void {
    const old = this.pendingJournal;
    if (!old || this.restoreRefreshBusy || this.activeSection !== 'backup') { return; }
    this.restoreRefreshBusy = true; this.restoreChecked = false;
    try {
      const preview = refreshRestorePreview(this.folderPath, old);
      const comparison = restoreComparison(preview);
      this.pendingJournal = preview; this.restoreRows = comparison.rows;
      this.restoreSummary = comparison.summary; this.restoreSourceVersion = comparison.sourceVersion;
      this.restoreStale = false; this.restoreNotice = '比较已刷新；请重新核对并再次确认';
    } catch (error) {
      this.restoreNotice = error instanceof Error ? error.message : '无法刷新恢复比较，请重新选择文件';
    } finally { this.restoreRefreshBusy = false; }
  }

  private confirmRestore(): void {
    const selected = this.pendingJournal;
    if (!selected || !this.restoreSheet || !this.restoreChecked || this.activeSection !== 'backup' || this.fileBusy || this.confirmRestoreOpen) { return; }
    try {
      if (!restorePreviewIsCurrent(this.folderPath, selected)) {
        this.restoreStale = true; this.restoreChecked = false; this.restoreNotice = '本机资料在预览后有变化；刷新比较并重新确认后才能恢复';
        this.noticeText = this.restoreNotice; return;
      }
      const target = localData(selected);
      target.waterGoalMl = target.waterGoalMl || 2000;
      target.sleepGoalMinutes = target.sleepGoalMinutes ?? 480;
      target.workoutGoalMinutes = target.workoutGoalMinutes ?? 30;
      this.confirmRestoreOpen = true;
      this.getUIContext().showAlertDialog({ title: '覆盖并恢复本机资料？',
        message: `将按已选备份替换本机资料（备份版本 ${this.restoreSourceVersion}），不可撤销。请再核对数量与提醒影响。`,
        primaryButton: { value: '返回检查', action: (): void => { this.confirmRestoreOpen = false; } },
        secondaryButton: { value: '覆盖并恢复', action: (): void => {
          this.confirmRestoreOpen = false;
          this.fileBusy = true;
          try {
            const freshPreview = validateRestorePreview(this.folderPath, selected);
            const comparison = restoreComparison(freshPreview);
            this.restoreSummary = comparison.summary; this.restoreRows = comparison.rows;
            this.restoreSourceVersion = comparison.sourceVersion;
            saveJournal(this.folderPath, freshPreview);
            this.journal = freshPreview; this.loaded = true;
            invalidateHealthUndo(); invalidateLifeUndo();
            AppStorage.setOrCreate<string>('v4JournalRestoreTick', uniqueId());
            this.waterGoal = localData(freshPreview).waterGoalMl || 2000;
            this.sleepGoal = localData(freshPreview).sleepGoalMinutes ?? 480;
            this.workoutGoal = localData(freshPreview).workoutGoalMinutes ?? 30;
            this.goalsBase = this.goalSnapshot(freshPreview);
            const unavailable = comparison.photosUnavailable;
            this.clearRestore(); this.noticeText = unavailable ? `已恢复餐次和状态；${unavailable} 张照片附件不可用，可在餐次中重新选择` : '已恢复备份';
            if (this.appContext) { reconcileReminders(this.appContext).catch((): void => { this.noticeText = '已恢复，请重新核对系统提醒'; }); }
          } catch (error) {
            try { this.restoreStale = !restorePreviewIsCurrent(this.folderPath, selected); } catch { this.restoreStale = true; }
            this.restoreChecked = false;
            this.restoreNotice = error instanceof Error ? error.message : '恢复失败，本机资料已保留，请刷新预览重试';
            this.noticeText = this.restoreNotice;
          } finally { this.fileBusy = false; this.confirmRestoreOpen = false; }
        } }, cancel: (): void => { this.confirmRestoreOpen = false; } });
    } catch (error) { this.restoreNotice = error instanceof Error ? error.message : '无法确认恢复，请重试'; }
  }

  private async signOut(): Promise<void> {
    if (this.busy) { return; }
    this.busy = true;
    try {
      await accountRepository.logout();
      this.refreshAccount();
      this.privateRecipes = [];
      this.privateRecipesLoaded = false;
      this.privateRecipeError = '';
      this.privateRecipeQuery = '';
      this.privateRecipeFilter = '全部';
      this.recipeAuthReturn = '';
      this.openSection('settings');
      this.noticeText = '已退出登录，本机记录仍保留';
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '退出登录失败';
    } finally {
      this.busy = false;
    }
  }

  private openAuth(): void {
    this.recipeAuthOwner = this.privateOwner;
    this.accountReturnSection = this.activeSection === 'recipes' || this.activeSection.startsWith('recipe-') ?
      this.activeSection : this.activeSection === 'sync' || this.activeSection === 'service' ? 'sync' : 'settings';
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Account', params: { from: this.accountReturnSection } });
  }

  private beginImport(): void {
    if (!this.signedIn) { this.openAuth(); return; }
    if (this.privateRecipeLimitReached) { this.activeSection = 'recipe-limit'; return; }
    this.selectedRecipe = undefined; this.selectedPhoto = undefined; this.clearPhotoDraft();
    this.activeSection = 'recipe-import'; this.importUrl = ''; this.draft = undefined;
    this.privateRecipeError = ''; this.noticeText = '';
  }

  private async requestImport(): Promise<void> {
    if (this.busy || this.privateRecipesLoading) { return; }
    const address = this.importUrl.trim();
    try {
      const link = url.URL.parseURL(address);
      if (!['http:', 'https:'].includes(link.protocol) || !link.hostname || link.username || link.password) {
        throw new Error('invalid');
      }
    } catch { this.privateRecipeError = '请输入完整的公开 HTTP(S) 网址'; return; }
    this.busy = true; this.privateRecipeError = '';
    try {
      if (!this.privateRecipesLoaded) { this.setRecipeList(await accountRepository.listMyRecipes()); }
      if (this.privateRecipeLimitReached) { this.activeSection = 'recipe-limit'; return; }
      const draft = await accountRepository.importRecipe(address);
      if (!this.alive || this.activeSection !== 'recipe-import') { return; }
      this.draft = draft; this.activeSection = 'recipe-preview';
    } catch (error) { this.reportPrivateRecipeError(error); }
    finally { this.busy = false; }
  }

  private openImportDraftEditor(): void {
    if (this.busy || !this.draft) { return; }
    this.startEditor('import', confirmedPrivateRecipeInput(this.draft), 'recipe-preview');
  }

  private readEditedSteps(): PrivateRecipeStep[] {
    return this.editStepRows.map((step: PrivateRecipeStep): PrivateRecipeStep => ({ text: step.text.trim(), section: step.section?.trim() || null }))
      .filter((step: PrivateRecipeStep): boolean => step.text.length > 0 || !!step.section);
  }

  private readManualIngredientRows(): PrivateRecipeIngredient[] {
    return this.editIngredientRows.map((row: PrivateRecipeIngredient): PrivateRecipeIngredient => ({
      name: row.name.trim(), quantity: row.pending ? null : row.quantity,
      unit: row.unit?.trim() || null, pending: row.pending,
      raw: row.raw?.trim() || undefined, reason: row.reason
    }));
  }

  private readDraftIngredientRows(): ImportedRecipeIngredient[] {
    return this.editIngredientRows.map((row: PrivateRecipeIngredient): ImportedRecipeIngredient => ({
      name: row.name.trim(), quantity: row.pending ? null : row.quantity,
      unit: row.unit?.trim() || null, pending: row.pending,
      raw: row.raw, reason: row.reason
    }));
  }

  private validatePrivateInput(input: PrivateRecipeInput): void {
    if (!input.name.trim() || input.name.length > 120) { throw new Error('请填写菜名，最多 120 字'); }
    if ((input.category?.length ?? 0) > 60) { throw new Error('分类最多 60 字'); }
    if (input.difficulty !== null && input.difficulty !== 'easy' && input.difficulty !== 'medium' && input.difficulty !== 'hard') {
      throw new Error('请选择有效难度或留空');
    }
    if (input.servings !== null && (!Number.isInteger(input.servings) || input.servings < 1 || input.servings > 12)) {
      throw new Error('原方份数须为 1–12 的整数或留空');
    }
    if (input.timeMinutes !== null && (!Number.isInteger(input.timeMinutes) || input.timeMinutes < 1 || input.timeMinutes > 600)) {
      throw new Error('用时须为 1–600 分钟的整数或留空');
    }
    if (input.mealSlots.length > 3 || input.mealSlots.some((slot: string): boolean => !['breakfast', 'lunch', 'dinner'].includes(slot)) ||
      new Set<string>(input.mealSlots).size !== input.mealSlots.length) { throw new Error('请核对适合的餐次'); }
    if (input.ingredients.length < 1 || input.ingredients.length > 60) { throw new Error('请保留 1–60 项食材'); }
    const seen = new Set<string>();
    for (let index = 0; index < input.ingredients.length; index += 1) {
      const row = input.ingredients[index];
      if (!row.name.trim() || row.name.length > 60 || (row.unit?.length ?? 0) > 12 || (row.raw?.length ?? 0) > 200) {
        throw new Error(`请核对第 ${index + 1} 项食材名称、单位或原文`);
      }
      if (row.pending) {
        if (row.quantity !== null || !row.raw?.trim()) { throw new Error(`第 ${index + 1} 项待确认用量请保留原文`); }
      } else if (row.quantity === null || !Number.isFinite(row.quantity) || row.quantity <= 0 || !row.unit?.trim()) {
        throw new Error(`请填写第 ${index + 1} 项数量和单位，或标为待确认并保留原文`);
      }
      const key = `${row.name.trim()}|${row.unit?.trim() ?? ''}`;
      if (seen.has(key)) { throw new Error(`第 ${index + 1} 项与已有食材同名同单位，请合并`); }
      seen.add(key);
    }
    if (input.steps.length > 60 || input.steps.some((step: PrivateRecipeStep): boolean =>
      !step.text.trim() || step.text.length > 400 || (step.section?.length ?? 0) > 60)) {
      throw new Error('做法最多 60 步，每步 1–400 字，小节名最多 60 字');
    }
    const bytes = util.TextEncoder.create('utf-8').encodeInto(JSON.stringify(input));
    if (bytes.byteLength > 128 * 1024) { throw new Error('菜谱内容超过 128 KiB，请精简后保存'); }
  }

  private currentPrivateInput(): PrivateRecipeInput {
    return { name: this.editName.trim(), category: this.editCategory.trim() || null,
      difficulty: this.editDifficulty.trim() || null,
      mealSlots: this.editMealSlots.split(',').map((slot: string): string => slot.trim()).filter((slot: string): boolean => !!slot),
      servings: this.editServings.trim() ? Number(this.editServings) : null,
      timeMinutes: this.editMinutes.trim() ? Number(this.editMinutes) : null,
      ingredients: this.readManualIngredientRows(), steps: this.readEditedSteps(), source: null };
  }

  private reportPrivateRecipeError(error: Object): void {
    const message = error instanceof Error ? error.message : '个人菜谱操作失败，请重试';
    this.privateRecipeError = message;
    if (message.includes('私有菜谱超过 500 条上限')) { this.privateRecipeLimitReached = true; }
    this.refreshAccount();
    if (!this.signedIn && this.isRecipeSection() && this.activeSection !== 'recipe-auth') {
      this.recipeAuthReturn = this.activeSection; this.recipeAuthOwner = this.privateOwner; this.activeSection = 'recipe-auth';
    }
  }

  private returnFromAuth(): void {
    const target = this.recipeAuthReturn;
    const next = privateRecipeReturnAfterAuth(this.recipeAuthOwner, this.privateOwner, target);
    this.recipeAuthReturn = ''; this.recipeAuthOwner = ''; this.activeSection = next; this.privateRecipeError = '';
    if (next === 'recipe-detail' && this.selectedRecipe) { this.loadPhotoPreview(this.selectedRecipe); }
  }

  private applyDraftEdits(): ImportedRecipeDraft | undefined {
    if (!this.draft) { return undefined; }
    try {
      const slots = this.editMealSlots.split(',').map((slot: string): string => slot.trim()).filter((slot: string): boolean => slot.length > 0);
      const servings = this.editServings.trim() ? Number(this.editServings) : null;
      const minutes = this.editMinutes.trim() ? Number(this.editMinutes) : null;
      const ingredients = this.readDraftIngredientRows();
      const steps = this.readEditedSteps();
      const edits: RecipeImportEdits = { name: this.editName.trim(), category: this.editCategory.trim() || null,
        difficulty: this.editDifficulty.trim() || null, mealSlots: slots, servings: servings, timeMinutes: minutes,
        ingredients: ingredients, steps: steps };
      return accountRepository.editImportDraft(this.draft, edits);
    } catch (error) {
      this.noticeText = error instanceof Error ? error.message : '请核对菜谱字段';
      return undefined;
    }
  }

  private saveEditedImportPreview(): void {
    try {
      this.validatePrivateInput(this.currentPrivateInput());
      const edited = this.applyDraftEdits();
      if (!edited) { return; }
      this.draft = edited;
      if (this.draftPhoto?.path !== this.photoFile?.path) { this.cleanupPhoto(this.draftPhoto); }
      this.draftPhoto = this.photoFile; this.draftPixel = this.selectedPhoto;
      this.recipeEditMode = ''; this.privateRecipeError = ''; this.noticeText = '';
      this.activeSection = 'recipe-preview';
    } catch (error) { this.reportPrivateRecipeError(error); }
  }

  private async savePrivateRecipe(): Promise<void> {
    if (this.busy || !this.signedIn) { return; }
    const importing = this.activeSection === 'recipe-preview';
    const editing = this.recipeEditMode === 'edit';
    const retryingPhoto = this.activeSection === 'photo-preview' && !!this.candidateFile && !!this.selectedRecipe;
    const draft = this.draft;
    if (importing && !draft) { return; }
    this.busy = true; this.privateRecipeError = ''; this.noticeText = '';
    try {
      if (retryingPhoto) {
        await this.persistPhoto(this.selectedRecipe!);
        this.noticeText = '照片已更新';
        return;
      }
      const input = importing && draft ? confirmedPrivateRecipeInput(draft) : this.currentPrivateInput();
      this.validatePrivateInput(input);
      let saved: PrivateRecipeRecord;
      if (editing) {
        if (!this.selectedRecipe) { throw new Error('请重新打开要编辑的菜谱'); }
        const patch: PrivateRecipePatch = { name: input.name, category: input.category, difficulty: input.difficulty,
          mealSlots: input.mealSlots, servings: input.servings, timeMinutes: input.timeMinutes,
          ingredients: input.ingredients, steps: input.steps };
        saved = await accountRepository.updateMyRecipe(this.selectedRecipe.id, patch);
      } else {
        if (!this.privateRecipesLoaded) { this.setRecipeList(await accountRepository.listMyRecipes()); }
        if (this.privateRecipeLimitReached) { throw new Error('已达 500 道上限，请先删除已有菜谱'); }
        saved = importing && draft ? await accountRepository.saveConfirmedRecipe(draft) : await accountRepository.createMyRecipe(input);
      }
      if (!this.alive) { return; }
      // Text and photo use separate endpoints. Retrying a photo must never repeat the create.
      this.upsertRecipe(saved); this.selectedRecipe = saved; this.draft = undefined;
      this.recipeEditMode = ''; this.draftPhoto = undefined; this.draftPixel = undefined;
      if (this.photoFile || this.recipePhotoRemoved) {
        this.candidateFile = this.photoFile; this.candidatePhoto = this.selectedPhoto;
        this.candidateName = this.photoFile?.filename ?? ''; this.candidateRemoved = this.recipePhotoRemoved;
        this.photoFile = undefined; this.recipePhotoRemoved = false;
        this.photoReturn = 'recipe-detail'; this.activeSection = 'photo-preview';
        this.noticeText = '菜谱文字已保存';
        try {
          await this.persistPhoto(saved);
          this.noticeText = editing ? '菜谱和照片已更新' : '个人菜谱已保存';
        } catch (error) {
          this.privateRecipePhotoError = error instanceof Error ? error.message : '照片上传失败';
          this.privateRecipeError = '菜谱文字已保存。照片未更新，可重试上传或暂时返回。';
          this.activeSection = 'photo-preview';
          return;
        }
      } else { this.openRecipe(saved); }
      if (!this.privateRecipePhotoError) { this.noticeText = editing ? '菜谱已更新' : '个人菜谱已保存'; }
    } catch (error) {
      this.reportPrivateRecipeError(error);
    } finally { this.busy = false; }
  }

  private upsertRecipe(recipe: PrivateRecipeRecord): void {
    this.setRecipeList([recipe].concat(this.privateRecipes.filter((item: PrivateRecipeRecord): boolean => item.id !== recipe.id)));
  }

  private openRecipe(recipe: PrivateRecipeRecord): void {
    this.clearPhotoDraft(); this.selectedRecipe = recipe; this.recipeEditMode = ''; this.draft = undefined;
    this.activeSection = 'recipe-detail'; this.selectedPhoto = undefined; this.originalPhoto = undefined;
    this.privateRecipeError = ''; this.noticeText = ''; this.loadPhotoPreview(recipe);
  }

  private async loadPhotoPreview(recipe: PrivateRecipeRecord): Promise<void> {
    const revision = ++this.photoRevision;
    this.recipePhotoLoading = !!recipe.photo; this.privateRecipePhotoError = '';
    if (!recipe.photo || !this.signedIn) { this.recipePhotoLoading = false; return; }
    try {
      const downloaded = await accountRepository.downloadPhoto(recipe.id);
      const pixel = await this.decodePhoto(downloaded.data);
      if (this.photoRevision !== revision || this.selectedRecipe?.id !== recipe.id) { await pixel.release(); return; }
      this.originalPhoto = pixel;
      if (!this.photoFile && !this.recipePhotoRemoved) { this.selectedPhoto = pixel; }
    } catch (error) {
      if (revision !== this.photoRevision) { return; }
      this.privateRecipePhotoError = '照片暂时无法读取，可重试。';
      if (accountRepository.sessionState().phase !== 'signed-in') { this.reportPrivateRecipeError(error); }
    } finally { if (revision === this.photoRevision) { this.recipePhotoLoading = false; } }
  }

  private async decodePhoto(data: ArrayBuffer): Promise<image.PixelMap> {
    const source = image.createImageSource(data);
    try { return await source.createPixelMap({ editable: false }); }
    finally { await source.release(); }
  }

  private deleteRecipe(): void {
    const recipe = this.selectedRecipe;
    if (!recipe || this.busy) { return; }
    this.getUIContext().showAlertDialog({ title: '删除这道菜谱？',
      message: `「${recipe.name}」和关联照片将从账号移除。已记录的餐食历史会保留。`,
      primaryButton: { value: '取消', action: (): void => {} },
      secondaryButton: { value: '确认删除', fontColor: $r('app.color.v4_warning'), action: (): void => { this.performDeleteRecipe(recipe.id); } } });
  }

  private async performDeleteRecipe(id: string): Promise<void> {
    if (this.busy || this.selectedRecipe?.id !== id) { return; }
    this.busy = true; this.privateRecipeError = '';
    try {
      await accountRepository.deleteMyRecipe(id);
      this.photoRevision++; this.selectedRecipe = undefined; this.selectedPhoto = undefined; this.originalPhoto = undefined;
      this.setRecipeList(this.privateRecipes.filter((recipe: PrivateRecipeRecord): boolean => recipe.id !== id));
      this.activeSection = 'recipes'; this.noticeText = '个人菜谱已删除';
    } catch (error) { this.reportPrivateRecipeError(error); }
    finally { this.busy = false; }
  }

  private cleanupPhoto(file?: RecipePhotoFile): void {
    if (file && this.appContext) {
      try { removeRecipePhotoFile(this.appContext, file); } catch { /* Cache cleanup does not change save status. */ }
    }
  }

  private replacePhotoFile(file?: RecipePhotoFile): void {
    if (this.photoFile !== file && this.photoFile !== this.draftPhoto) { this.cleanupPhoto(this.photoFile); }
    this.photoFile = file;
  }

  private clearCandidate(): void {
    if (!this.candidateFile && !this.candidatePhoto && !this.candidateRemoved && !this.candidateName) { return; }
    if (this.candidateFile !== this.photoFile && this.candidateFile !== this.draftPhoto && this.candidateFile !== this.photoBaseFile) {
      this.cleanupPhoto(this.candidateFile);
    }
    if (this.candidatePhoto && this.candidatePhoto !== this.selectedPhoto && this.candidatePhoto !== this.originalPhoto &&
      this.candidatePhoto !== this.draftPixel) {
      this.candidatePhoto.release().catch((): void => {});
    }
    this.candidateFile = undefined; this.candidatePhoto = undefined;
    this.candidateRemoved = false; this.candidateName = '';
  }

  private clearPhotoDraft(): void {
    this.clearCandidate(); this.replacePhotoFile(); this.cleanupPhoto(this.draftPhoto);
    if (this.draftPixel && this.draftPixel !== this.selectedPhoto && this.draftPixel !== this.originalPhoto) {
      this.draftPixel.release().catch((): void => {});
    }
    this.draftPhoto = undefined; this.draftPixel = undefined; this.recipePhotoRemoved = false;
    this.privateRecipePhotoError = '';
  }

  private openRecipePhotoManager(): void {
    if (this.busy) { return; }
    this.clearCandidate(); this.privateRecipePhotoError = ''; this.noticeText = '';
    this.photoReturn = this.activeSection === 'recipe-edit' ? 'recipe-edit' : 'recipe-detail';
    this.photoBaseFile = this.photoFile;
    this.photoBaseRemoved = this.recipePhotoRemoved;
    this.activeSection = 'photo-preview';
  }

  private async choosePhoto(): Promise<void> {
    if (!this.appContext || this.busy) { return; }
    this.busy = true;
    let file: RecipePhotoFile | undefined = undefined;
    try {
      file = await chooseRecipePhoto(this.appContext);
      if (!file) { return; }
      const pixel = await this.decodePhoto(file.data);
      if (!this.alive || this.activeSection !== 'photo-preview') { await pixel.release(); return; }
      this.clearCandidate(); this.candidateFile = file; this.candidatePhoto = pixel;
      this.candidateName = file.filename; this.privateRecipePhotoError = ''; this.privateRecipeError = '';
      file = undefined;
    } catch (error) { this.privateRecipePhotoError = error instanceof Error ? error.message : '无法读取照片，请重新选择'; }
    finally { this.cleanupPhoto(file); this.busy = false; }
  }

  private requestRemovePhoto(): void {
    if (this.busy) { return; }
    this.getUIContext().showAlertDialog({ title: '移除这张照片？', message: '保存后移除照片，菜谱文字和来源会保留。',
      primaryButton: { value: '取消', action: (): void => {} },
      secondaryButton: { value: '移除', fontColor: $r('app.color.v4_warning'), action: (): void => {
        this.clearCandidate(); this.candidateRemoved = true;
        this.privateRecipeError = ''; this.privateRecipePhotoError = '';
      } } });
  }

  private cancelPhoto(): void {
    if (this.busy) { return; }
    if (!this.candidateFile && !this.candidateRemoved) { this.finishPhotoCancel(); return; }
    this.getUIContext().showAlertDialog({ title: '放弃这次照片修改？', message: '返回后保留进入照片页前的内容。',
      primaryButton: { value: '继续处理', action: (): void => {} },
      secondaryButton: { value: '放弃修改', action: (): void => { this.finishPhotoCancel(); } } });
  }

  private finishPhotoCancel(): void {
    this.clearCandidate();
    if (this.photoFile !== this.photoBaseFile) { this.cleanupPhoto(this.photoFile); }
    this.photoFile = this.photoBaseFile;
    this.recipePhotoRemoved = this.photoBaseRemoved;
    this.photoBaseFile = undefined; this.photoBaseRemoved = false;
    this.activeSection = this.photoReturn; this.privateRecipePhotoError = ''; this.privateRecipeError = '';
    if (this.photoReturn === 'recipe-detail' && this.selectedRecipe) {
      this.activeSection = 'recipe-detail'; this.selectedPhoto = undefined; this.originalPhoto = undefined;
      this.loadPhotoPreview(this.selectedRecipe);
    }
  }

  private async applyPhoto(): Promise<void> {
    if (this.busy || (!this.candidateFile && !this.candidateRemoved)) { return; }
    if (this.photoReturn === 'recipe-edit') {
      if (this.candidateFile) {
        this.replacePhotoFile(this.candidateFile); this.selectedPhoto = this.candidatePhoto;
        this.recipePhotoRemoved = false;
      } else if (this.candidateRemoved) {
        this.replacePhotoFile(); this.selectedPhoto = undefined;
        this.recipePhotoRemoved = !!this.selectedRecipe?.photo;
      }
      this.clearCandidate(); this.activeSection = 'recipe-edit'; this.noticeText = '照片已暂存，保存菜谱后生效';
      this.photoBaseFile = undefined; this.photoBaseRemoved = false;
      return;
    }
    if (!this.selectedRecipe) { return; }
    this.busy = true;
    try { await this.persistPhoto(this.selectedRecipe); this.noticeText = '照片已更新'; }
    catch (error) { this.reportPrivateRecipeError(error); }
    finally { this.busy = false; }
  }

  private async persistPhoto(recipe: PrivateRecipeRecord): Promise<void> {
    const file = this.candidateFile;
    const pixel = this.candidatePhoto;
    const removed = this.candidateRemoved;
    this.privateRecipePhotoError = '';
    try {
      const saved = removed ? await accountRepository.deletePhoto(recipe.id) :
        await accountRepository.uploadPhoto(recipe.id, file!);
      this.photoRevision++; this.recipePhotoLoading = false; this.upsertRecipe(saved); this.selectedRecipe = saved;
      if (this.selectedPhoto && this.selectedPhoto !== this.originalPhoto && this.selectedPhoto !== pixel) {
        this.selectedPhoto.release().catch((): void => {});
      }
      if (this.originalPhoto && this.originalPhoto !== pixel) { this.originalPhoto.release().catch((): void => {}); }
      this.selectedPhoto = pixel; this.originalPhoto = pixel;
      this.photoFile = undefined; this.recipePhotoRemoved = false;
      this.photoBaseFile = undefined; this.photoBaseRemoved = false;
      this.clearCandidate();
      this.privateRecipePhotoError = ''; this.activeSection = 'recipe-detail';
    } catch (error) {
      this.candidateFile = file; this.candidatePhoto = pixel; this.candidateRemoved = removed;
      this.candidateName = file?.filename ?? (removed ? '移除照片' : '');
      throw error instanceof Error ? error : new Error('照片修改失败，原照片和输入仍保留，请重试');
    }
  }

  private async shareRecipe(): Promise<void> {
    const recipe = this.selectedRecipe;
    const context = this.appContext;
    if (!recipe || !context) { return; }
    try {
      if (recipe.photo) {
        const downloaded = await accountRepository.downloadPhoto(recipe.id);
        const photo = await savePrivatePhotoForSharing(context, downloaded.data, downloaded.mime);
        await shareStructuredRecipe(context, recipe, photo);
      } else {
        await shareStructuredRecipe(context, recipe);
      }
      this.noticeText = '已打开系统分享面板';
    } catch (error) {
      this.reportPrivateRecipeError(error instanceof Error ? error : new Error('菜谱分享失败'));
    }
  }

  private async sharePhoto(): Promise<void> {
    const recipe = this.selectedRecipe;
    const context = this.appContext;
    if (!recipe || !context || !recipe.photo) { return; }
    try {
      const downloaded = await accountRepository.downloadPhoto(recipe.id);
      const photo = await savePrivatePhotoForSharing(context, downloaded.data, downloaded.mime);
      await shareRecipePhoto(context, photo, recipe.name, '来自一人食菜谱');
      this.noticeText = '已打开系统分享面板';
    } catch (error) {
      this.reportPrivateRecipeError(error instanceof Error ? error : new Error('照片分享失败'));
    }
  }

  private requestShareRecipe(): void {
    this.performShareRecipe();
  }

  private async performShareRecipe(): Promise<void> {
    if (this.busy) { return; }
    this.busy = true;
    await this.shareRecipe();
    this.busy = false;
  }

  private retryPrivatePhoto(): void {
    if (this.selectedRecipe) { this.loadPhotoPreview(this.selectedRecipe); }
  }

  private toggleShoppingRecipe(recipe: PrivateRecipeRecord): void {
    if (recipe.servings === null || privateShoppingIssue(recipe)) {
      this.shoppingNotice = privateShoppingIssue(recipe);
      return;
    }
    const selected = this.shoppingSelections.find((selection: RecipeSelection): boolean => selection.recipeId === recipe.id);
    if (selected) {
      this.shoppingSelections = this.shoppingSelections.filter((selection: RecipeSelection): boolean => selection.recipeId !== recipe.id);
    } else {
      this.shoppingSelections = this.shoppingSelections.concat({ recipeId: recipe.id, servings: recipe.servings });
    }
    this.shoppingNotice = '';
  }

  private togglePublicRecipe(recipe: CatalogRecipe): void {
    const selected = this.shoppingPublicSelections.find((selection: RecipeSelection): boolean => selection.recipeId === recipe.id);
    if (selected) {
      this.shoppingPublicSelections = this.shoppingPublicSelections.filter((selection: RecipeSelection): boolean => selection.recipeId !== recipe.id);
    } else {
      this.shoppingPublicSelections = this.shoppingPublicSelections.concat({ recipeId: recipe.id, servings: recipe.servings });
    }
    this.shoppingNotice = '';
  }

  private setShoppingServings(isPrivate: boolean, id: string, delta: number): void {
    const source: RecipeSelection[] = isPrivate ? this.shoppingSelections : this.shoppingPublicSelections;
    const next = source.map((selection: RecipeSelection): RecipeSelection => selection.recipeId === id ?
      { recipeId: selection.recipeId, servings: Math.max(1, Math.min(12, selection.servings + delta)) } : selection);
    if (isPrivate) { this.shoppingSelections = next; } else { this.shoppingPublicSelections = next; }
    this.shoppingNotice = '';
  }

  private async generatePrivateShopping(): Promise<void> {
    if (this.busy) { return; }
    if (this.shoppingSelections.some((selection: RecipeSelection): boolean => !this.privateRecipes.some(
      (recipe: PrivateRecipeRecord): boolean => recipe.id === selection.recipeId && !privateShoppingIssue(recipe)))) {
      this.shoppingNotice = '所选菜谱已变化，请重新核对用量和份数'; return;
    }
    const privateSelections: PrivateRecipeShoppingSelection[] = this.privateRecipes
      .filter((recipe: PrivateRecipeRecord): boolean => recipe.servings !== null)
      .filter((recipe: PrivateRecipeRecord): boolean => this.shoppingSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id))
      .map((recipe: PrivateRecipeRecord): PrivateRecipeShoppingSelection => {
        const selection = this.shoppingSelections.find((item: RecipeSelection): boolean => item.recipeId === recipe.id);
        return { recipe: recipe, servings: selection?.servings ?? recipe.servings ?? 1 };
      });
    const publicSelections = this.shoppingPublicSelections;
    if (!privateSelections.length && !publicSelections.length) {
      this.shoppingNotice = '请至少选择一道公共或个人菜谱';
      return;
    }
    if (privateSelections.length > 0 && !this.signedIn) {
      this.shoppingNotice = '选择个人菜谱需要登录账号';
      return;
    }
    this.busy = true;
    try {
      const context = this.appContext;
      if (!context) { throw new Error('应用上下文不可用'); }
      const endpoint = readAppPreferences(this.folderPath).serviceUrl;
      const version = this.catalogVersion;
      const frozen = this.publicCatalog.filter((recipe: CatalogRecipe): boolean =>
        publicSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id));
      const publicItems: RecipeIngredient[] = groceriesForServings(frozen, publicSelections, [], []).items;
      let privateItems: RecipeIngredient[] = [];
      if (privateSelections.length > 0) {
        privateItems = await accountRepository.calculateShoppingList([], privateSelections);
      }
      if (readAppPreferences(this.folderPath).serviceUrl !== endpoint || version !== this.catalogVersion) {
        throw new Error('菜谱版本或服务地址已变化，请重新生成清单');
      }
      const items: GroceryItem[] = shoppingItemsFromIngredients(publicItems.concat(privateItems), '公共与个人菜谱');
      const meal: MealPlan = { id: `mixed-shopping-${Date.now()}`, day: dayKey(new Date()),
        selected: publicSelections.map((selection: RecipeSelection): string => selection.recipeId),
        selections: publicSelections, recipeSnapshots: frozen, items: items, bought: [], cards: [], step: 0, phase: 'list' };
      this.journal.meals = this.journal.meals.concat(meal);
      saveJournal(this.folderPath, this.journal);
      this.journal = loadJournal(this.folderPath);
      this.shoppingNotice = `${items.length} 项食材已生成采购清单`;
      this.noticeText = `已将 ${publicSelections.length} 道公共菜谱与 ${privateSelections.length} 道个人菜谱合并到同一采购清单`;
      AppStorage.setOrCreate<string>('v3CurrentShoppingMealId', meal.id);
      AppStorage.setOrCreate<boolean>('v3OpenShopping', true);
      this.getUIContext().getRouter().back();
    } catch (error) {
      this.refreshAccount();
      this.shoppingNotice = error instanceof Error ? error.message : '采购清单生成失败';
    } finally {
      this.busy = false;
    }
  }

  @Builder
  sectionHeading(title: string, detail: string) {
    Column({ space: 4 }) {
      Text(detail).fontSize(14).lineHeight(24).fontColor($r('app.color.v4_muted')).width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start).margin({ top: 8, bottom: 12 })
  }

  @Builder
  groupTitle(title: string) { Text(title).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%').margin({ top: 26, bottom: 8 }) }

  @Builder
  statusBlock(title: string, detail: string) {
    Column({ space: 7 }) {
      Text(title).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%')
      Text(detail).fontSize(14).lineHeight(24).fontColor($r('app.color.v4_muted')).width('100%')
    }.width('100%').padding({ top: 16, bottom: 16 }).border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') }).margin({ top: 12, bottom: 16 })
  }


  @Builder
  cardRow(title: string, detail: string, action: () => void) { this.systemRow(title, detail, action) }

  @Builder
  stepperRow(title: string, value: string, goalKind: string, delta: number, unit: string) {
    Column({ space: 14 }) {
      Row({ space: 10 }) {
        Text(title).fontSize(16).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        Text(value).fontSize(23).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).textAlign(TextAlign.End).constraintSize({ maxWidth: '65%' })
      }.width('100%')
      Row({ space: 12 }) {
        Button({ type: ButtonType.Normal }) { Image($r('app.media.v4_minus')).width(20).height(20) }
          .eControl().width(48).constraintSize({ minHeight: 48 }).padding(0).border({ width: 1, color: $r('app.color.v4_outline') })
          .enabled(this.loaded && this.canStep(goalKind, -delta)).opacity(this.canStep(goalKind, -delta) ? 1 : 0.4)
          .accessibilityText(`减少${title}目标`).onClick((): void => { this.setGoal(goalKind, -delta); })
        Text(unit).fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')).layoutWeight(1).textAlign(TextAlign.Center)
        Button({ type: ButtonType.Normal }) { Image($r('app.media.v4_plus')).width(20).height(20) }
          .eControl().width(48).constraintSize({ minHeight: 48 }).padding(0).border({ width: 1, color: $r('app.color.v4_outline') })
          .enabled(this.loaded && this.canStep(goalKind, delta)).opacity(this.canStep(goalKind, delta) ? 1 : 0.4)
          .accessibilityText(`增加${title}目标`).onClick((): void => { this.setGoal(goalKind, delta); })
      }.width('100%')
    }.width('100%').padding({ top: 20, bottom: 20 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
  }


  @Builder
  transferOption(title: string, selected: boolean, action: () => void) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 12 }) {
        if (selected) { Image($r('app.media.v4_selected')).width(23).height(23) }
        else { Row().width(22).height(22).borderRadius(5).border({ width: 1.5, color: $r('app.color.v4_outline') }) }
        Text(title).fontSize(16).lineHeight(23).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        Text(selected ? '已选' : '未选').fontSize(13).fontColor($r('app.color.v4_muted'))
      }.width('100%').padding({ top: 12, bottom: 12 })
    }.eControl().width('100%').padding(0).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
      .accessibilityText(`${title}，${selected ? '已选择' : '未选择'}，点按切换`).onClick(action)
  }

  @Builder
  transferPage() {
    this.sectionHeading('迁移生活资料', '按类别导出；接收文件先预览，确认后合并')
    Text('选择导出或导入的类别').fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
    if (!this.hasTransferSelection()) {
      Text('选择至少一个类别后，底部按钮即可导出当前资料或确认导入。')
        .fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')).width('100%')
    }
    this.transferOption('目标', this.transferGoals, (): void => { this.transferGoals = !this.transferGoals; this.refreshTransferPreview(); })
    this.transferOption('健康记录', this.transferHealth, (): void => { this.transferHealth = !this.transferHealth; this.refreshTransferPreview(); })
    this.transferOption('单次计划', this.transferPlans, (): void => { this.transferPlans = !this.transferPlans; this.refreshTransferPreview(); })
    this.transferOption('重复计划与习惯（含打卡）', this.transferSeries, (): void => { this.transferSeries = !this.transferSeries; this.refreshTransferPreview(); })
    this.transferOption('每日状态与短记', this.transferStates, (): void => { this.transferStates = !this.transferStates; this.refreshTransferPreview(); })
    Text('文件保存在所选位置。健康记录和短记可能含有私人信息。')
      .fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted'))

    if (this.transferPreview) {
      Text('导入预览').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
      Text(this.transferCounts()).fontSize(13).fontColor($r('app.color.v4_ink'))
      if (this.transferHealth && this.pendingTransfer?.data.health) {
        ForEach(this.pendingTransfer?.data.health ?? [], (row: HabitEntry) => {
          Text(`${row.day} · ${row.kind === 'water' ? `饮水 ${row.amount} mL` : row.kind === 'sleep' ? `睡眠 ${row.start}–${row.end} · ${row.amount} 分钟` : `${row.label} ${row.amount} 分钟`}\n${row.source ?? '文件记录'} · ${row.sourceId ?? row.id} · ${row.zoneId ?? '未提供时区'}`)
            .fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')).width('100%').padding({ top: 7, bottom: 7 })
        }, (row: HabitEntry, index: number): string => `${index}:${row.id}`)
      }
      Text(`新增 ${this.transferPreview.added} 项 · 完全相同跳过 ${this.transferPreview.duplicates} 项 · ID 冲突 ${this.transferPreview.conflicts} 项`)
        .fontSize(14).lineHeight(20).fontColor($r('app.color.v4_ink'))
      if (this.transferPreview.conflictDays.length) {
        Text(`保留本机记录的日期：${this.transferPreview.conflictDays.join('、')}`)
          .fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted'))
      }
    if (this.transferPreview.details.length) {
      this.groupTitle('逐项核对')
      ForEach(this.transferPreview.details, (item: LifeTransferItemPreview, index: number) => {
        Row({ space: 10 }) {
          Column({ space: 4 }) {
            Text(`${item.category} · ${item.day ? `${item.day} · ` : ''}${item.title}`).fontSize(14).lineHeight(20).fontColor($r('app.color.v4_ink')).width('100%')
            Text(`${item.status} · ${item.reason}${item.source ? `\n${item.source}${item.sourceId ? ` · ${item.sourceId}` : ''}${item.zoneId ? ` · ${item.zoneId}` : ''}` : ''}`)
              .fontSize(12).lineHeight(18).fontColor(item.status === '冲突' ? $r('app.color.v4_warning') : $r('app.color.v4_muted')).width('100%')
          }.layoutWeight(1)
        }.width('100%').padding({ top: 10, bottom: 10 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
      }, (item: LifeTransferItemPreview, index: number): string => `${item.category}:${item.id}:${index}`)
    }
      if (this.transferGoals && this.pendingTransfer?.data.goals) {
        Row() {
          Checkbox().select(this.allowGoalReplacement).onChange((selected: boolean): void => { this.allowGoalReplacement = selected; })
          Text(`覆盖目标：${this.pendingTransfer?.data.goals?.waterMl} mL / 睡眠 ${this.pendingTransfer?.data.goals?.sleepMinutes} 分 / 运动 ${this.pendingTransfer?.data.goals?.workoutMinutes} 分`).layoutWeight(1)
        }
      }
      Text('目标采用所选文件的值；同 ID 不同内容保留本机记录；未选择的类别保持本机原样。')
        .fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted'))
      if (this.transferStale) {
        Text('本机资料已变化；点击刷新预览后需要重新确认目标覆盖。').fontSize(14).lineHeight(22).fontColor($r('app.color.v4_warning')).width('100%')
        Button('刷新预览并清除确认', { type: ButtonType.Normal }).eControl().width('100%').onClick((): void => { this.refreshTransferPreview(); })
      }

    }
  }

  @Builder
  reminderForm() {
    Text('提醒名称').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 18, bottom: 8 })
    TextInput({ text: $$this.reminderTitle, placeholder: '例如：记得喝一杯水' }).height(48).width('100%').fontSize(16)
      .fontColor($r('app.color.v4_ink')).placeholderColor($r('app.color.v4_muted')).backgroundColor($r('app.color.v4_surface'))
      .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).padding({ left: 12, right: 12 })
      .accessibilityText('提醒名称').onChange((value: string): void => { this.reminderTitle = value; })
    Text('类型').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 20, bottom: 8 })
    Flex({ wrap: FlexWrap.Wrap }) {
      ForEach(['water', 'activity', 'sleep'], (kind: string, index: number) => {
        Button(['喝水', '活动', '睡前'][index], { type: ButtonType.Normal }).eControl().fontSize(15).padding({ left: 12, right: 12 }).margin({ right: 8, bottom: 8 })
          .backgroundColor(this.reminderKind === kind ? $r('app.color.v4_check') : $r('app.color.v4_surface'))
          .fontColor(this.reminderKind === kind ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
          .border({ width: 1, color: $r('app.color.v4_outline') }).accessibilityText(`${['喝水','活动','睡前'][index]}${this.reminderKind === kind ? '，已选择' : ''}`)
          .onClick((): void => { this.reminderKind = kind; })
      }, (kind: string): string => kind)
    }.width('100%')
    Text('当地时间').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 16, bottom: 8 })
    Button({ type: ButtonType.Normal }) {
      Row() { Text(this.reminderTime).fontSize(27).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1); Image($r('app.media.v4_right')).width(18).height(18) }
        .width('100%').padding({ left: 12, right: 12 })
    }.eControl().width('100%').constraintSize({ minHeight: 56 }).padding(0).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
      .accessibilityText(`提醒时间 ${this.reminderTime}，选择本地时间`).onClick((): void => { this.chooseReminderTime(); })
    Text('重复日').fontSize(15).fontColor($r('app.color.v4_ink')).margin({ top: 20, bottom: 6 })
    Scroll() {
      Row({ space: 2 }) {
        ForEach(['一', '二', '三', '四', '五', '六', '日'], (label: string, index: number) => {
        Button(label, { type: ButtonType.Normal }).eControl().layoutWeight(1).constraintSize({ minWidth: 44, minHeight: 48 }).padding(0)
          .backgroundColor(this.reminderDays.includes(index + 1) ? $r('app.color.v4_check') : Color.Transparent)
          .fontColor(this.reminderDays.includes(index + 1) ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
          .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(8)
          .accessibilityText(`星期${label}${this.reminderDays.includes(index + 1) ? '，已选中' : ''}`).onClick((): void => { this.setReminderDay(index + 1); })
        }, (label: string): string => label)
      }.width('100%').constraintSize({ minWidth: 320 })
    }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
    Button('每天', { type: ButtonType.Normal }).eControl().fontSize(14).margin({ top: 4 }).onClick((): void => { this.reminderDays = [1, 2, 3, 4, 5, 6, 7]; })
    Row({ space: 10 }) {
      Toggle({ type: ToggleType.Switch, isOn: this.reminderEnabled }).width(48).height(28)
        .responseRegion({ x: 0, y: -8, width: 48, height: 44 })
        .accessibilityText('提醒启用').onChange((enabled: boolean): void => { this.reminderEnabled = enabled; })
      Text(this.reminderEnabled ? '保存后启用此提醒' : '保存后暂停此提醒')
        .fontSize(14).lineHeight(21).fontColor($r('app.color.v4_ink')).layoutWeight(1)
    }.width('100%').constraintSize({ minHeight: 48 }).margin({ top: 16 })
    Text(this.reminderNotice || (!this.reminderDays.length ? '至少选择一个重复日。' : !this.reminderEditing ? '新提醒默认启用；保存后按权限使用系统通知，未授权或设备不支持时显示在今日页。' : '编辑保留当前启停状态；保存后按权限更新系统排程或今日页提醒。'))
      .fontSize(14).lineHeight(24).fontColor(this.reminderNotice.includes('失败') ? $r('app.color.v4_warning') : $r('app.color.v4_muted')).width('100%').margin({ top: 16 })
  }

  private openReminderForm(rule?: LifeReminder): void {
    this.reminderEditing = rule?.id ?? ''; this.reminderTitle = rule?.title ?? '';
    this.reminderKind = rule?.kind ?? 'water'; this.reminderDays = rule?.weekdays.slice() ?? [1, 2, 3, 4, 5, 6, 7];
    this.reminderTime = rule ? `${String(rule.hour).padStart(2, '0')}:${String(rule.minute).padStart(2, '0')}` : '09:00';
    this.reminderEnabled = rule?.enabled ?? true;
    this.reminderNotice = '';
    this.reminderOriginal = rule ? JSON.stringify(rule) : '';
    this.reminderBase = this.reminderDraft();
    this.activeSection = 'reminder-form';
  }

  @Builder
  remindersSettings() {
    Text(`${this.journal.life?.reminders.filter((row: LifeReminder): boolean => row.enabled).length ?? 0} 条已启用 · 设备当地时间`)
      .fontSize(14).lineHeight(22).fontColor($r('app.color.v4_muted')).width('100%')
    if (!(this.journal.life?.reminders.length ?? 0)) {
      this.statusBlock('还没有提醒', '设定时间和重复日后，提醒会按设备通知能力送达，或在今日页显示。')
    }
    ForEach(this.journal.life?.reminders ?? [], (reminder: LifeReminder) => {
      Row({ space: 8 }) {
        Button({ type: ButtonType.Normal }) {
          Row({ space: 8 }) {
            Column({ space: 3 }) {
              Text(reminder.title).fontSize(17).fontColor($r('app.color.v4_ink'))
              Text(`${String(reminder.hour).padStart(2, '0')}:${String(reminder.minute).padStart(2, '0')} · ${reminder.weekdays.length === 7 ? '每天' : '周' + reminder.weekdays.map((n: number): string => '一二三四五六日'.charAt(n - 1)).join('、')}\n${!reminder.enabled ? '已暂停' : reminder.systemReminderId !== undefined && this.notificationState === '已开启' ? '系统提醒' : '今日页提醒'}`)
                .fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted'))
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            Image($r('app.media.v4_right')).width(17).height(17)
          }.width('100%')
        }.layoutWeight(1).constraintSize({ minHeight: 44 }).padding({ top: 8, bottom: 8 }).backgroundColor(Color.Transparent).enabled(!this.reminderBusy)
          .accessibilityText(`编辑${reminder.title}`).onClick((): void => { this.openReminderForm(reminder); })
        Row() {
          Toggle({ type: ToggleType.Switch, isOn: reminder.enabled }).width(44).height(26).enabled(!this.reminderBusy)
            .responseRegion({ x: 0, y: -9, width: 44, height: 44 })
            .accessibilityText(`${reminder.title}提醒`).onChange((on: boolean): void => { if (on !== reminder.enabled) { this.toggleReminder(reminder); } })
        }.width(44).height(44).justifyContent(FlexAlign.Center)
      }.width('100%').constraintSize({ minHeight: 94 }).padding({ top: 10, bottom: 10 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
    }, (reminder: LifeReminder): string => JSON.stringify(reminder))
    Text(`系统通知${this.notificationState}。${this.notificationState === '已开启' ? '支持的规则可在应用外送达。' : '规则仍可在今日页处理；应用关闭时不会通过系统送达。'}`)
      .fontSize(14).lineHeight(24).fontColor($r('app.color.v4_muted')).width('100%').padding({ top: 14, bottom: 14 }).border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') })
    if (this.notificationState !== '设备不支持') {
      this.systemRow('系统通知设置', '管理通知权限与送达方式', (): void => { this.notificationSettings(); })
    }
    if (this.notificationState !== '设备不支持' && this.journal.life?.reminders.some((row: LifeReminder): boolean => row.enabled && row.preferSystem !== false && row.systemReminderId === undefined)) {
      this.systemRow(this.reminderBusy ? '正在核对排程…' : '重新同步系统排程', '失败或权限变化时可重新尝试', (): void => { this.retryReminderSchedules(); })
    }
    Text(this.reminderNotice).fontSize(14).fontColor($r('app.color.v4_muted'))
  }

  @Builder
  healthSettings() {
    this.statusBlock(this.healthAccessState, this.healthAccessState.includes('设备未提供') ? '设备不支持系统健康服务；仍可手动记录或从兼容迁移文件导入。' :
      this.healthAccessState.includes('未授予') ? '没有授权，现有资料不受影响。可在系统设置的应用权限中检查健康授权，返回后重试；也可手动记录或从兼容文件导入。' :
      this.healthAccessState.includes('失败') || this.healthAccessState.includes('无法') ? '读取没有成功；现有资料不受影响。可重试、手动记录或从兼容文件导入。' :
      this.healthReadCompleted && this.healthCandidates.length === 0 ? '系统没有返回可导入的记录；可以稍后重试、手动记录或从兼容文件导入。' :
      '系统只读近 31 天睡眠与运动，每类最多 100 条；确认后才导入。')
    Text('读取近 31 天的睡眠和运动，每类最多 100 条，确认后保存在本机。系统读取需要支持的设备、健康服务应用资质与用户授权。')
      .fontSize(14).lineHeight(24).fontColor($r('app.color.v4_muted')).width('100%')
    if (!this.healthReadAvailable) { Text('当前设备不支持系统健康服务，仍可手动记录或从兼容文件导入。').fontSize(14).lineHeight(23).fontColor($r('app.color.v4_muted')).width('100%') }
    if (this.healthCanRevoke) { Button('撤销系统健康授权', { type: ButtonType.Normal }).eControl().enabled(!this.healthBusy).onClick((): void => { this.getUIContext().showAlertDialog({ title: '撤销系统健康授权？', message: '之后停止读取系统资料，已经保存的本机记录保留。', primaryButton: { value: '保留授权', action: (): void => {} }, secondaryButton: { value: '撤销授权', action: (): void => { this.revokeHealth(); } } }); }) }
    Button('从兼容健康文件导入', { type: ButtonType.Normal }).eControl().onClick((): void => { this.transferReturnSection = 'health'; this.openSection('transfer');
      this.transferHealth = true; this.transferSeries = false; this.transferPlans = false; this.transferStates = false;
      this.transferGoals = false; this.selectTransferFile(); })
    Button('打开日常记录', { type: ButtonType.Normal }).eControl().fontSize(15).onClick((): void => {
      this.getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { historyDay: dayKey(new Date()) } });
    })
    if (this.healthCandidates.length) {
      if (this.healthStale) { this.statusBlock('本机健康记录已变化', '导入前刷新预览，同日冲突的选择会清空。') }
      Text(`本次导入 ${this.healthImportRows().length} 条 · 来源重复 ${this.healthDuplicateCount()} 条 · 替换睡眠 ${this.healthReplacementCount()} 条`)
        .fontSize(14).lineHeight(22).fontColor($r('app.color.v4_ink'))
      ForEach(this.healthCandidates, (candidate: HabitEntry) => {
        Text(`${candidate.day} · ${candidate.kind === 'sleep' ? `睡眠 ${candidate.start}–${candidate.end}` : `运动 · ${candidate.label}`} · ${candidate.amount} 分钟\n${candidate.source ?? '未知来源'} · ${candidate.sourceId ?? '无来源标识'} · ${candidate.zoneId ?? '设备本地时区'}`)
          .fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')).width('100%').padding({ top: 7, bottom: 7 })
        if (this.healthConflicts().some((row: HabitEntry): boolean => row.id === candidate.id)) {
          Row({ space: 8 }) {
            Checkbox().select(this.chosenHealthConflicts.includes(candidate.id)).enabled(!this.healthStale).onChange((selected: boolean): void => { this.chooseHealthConflict(candidate, selected); })
            Text(candidate.kind === 'sleep' ? '采用这条睡眠，替换同日起床日的本机睡眠' : '另存设备运动；本机手记保留，两条都计入').fontSize(14).lineHeight(22).fontColor($r('app.color.v4_ink')).layoutWeight(1)
          }.constraintSize({ minHeight: 56 }).width('100%')
          if (this.chosenHealthConflicts.includes(candidate.id)) {
            Text(candidate.kind === 'sleep' ? `将添加设备睡眠 1 条，替换同日起床日睡眠 ${this.sleepReplacements(candidate).length} 条` : '将追加设备运动 1 条，不删除本机运动记录')
              .fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted'))
            ForEach(this.sleepReplacements(candidate), (sleep: HabitEntry) => {
              Text(`${sleep.day} · ${sleep.start} 至 ${sleep.end} · ${sleep.amount} 分钟 · ${sleep.source ?? '手工记录'}`).fontSize(12)
            }, (sleep: HabitEntry): string => sleep.id)
          }
        }
      }, (candidate: HabitEntry): string => candidate.id)
      if (this.healthImportRows().length || this.healthDuplicateCount() || this.healthStale) {
        this.statusBlock('本次确认后的变化', `新增 ${this.healthImportRows().length} 条；替换本机睡眠 ${this.healthReplacementCount()} 条；来源重复跳过 ${this.healthDuplicateCount()} 条。未选择的冲突暂不导入。`)
      }
    }
    Text(this.healthNotice).fontSize(14).lineHeight(24).fontColor(this.healthNotice.includes('失败') || this.healthNotice.includes('未授予') ? $r('app.color.v4_warning') : $r('app.color.v4_muted')).width('100%').margin({ top: 12 })
  }

  @Builder
  systemRow(title: string, detail: string, action: () => void) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 12 }) {
        Column({ space: 5 }) {
          Text(title).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%')
          if (detail) { Text(detail).fontSize(13).lineHeight(22).fontColor($r('app.color.v4_muted')).width('100%') }
        }.layoutWeight(1).padding({ top: 16, bottom: 16 })
        Image($r('app.media.v4_right')).width(17).height(17)
      }.width('100%')
    }.eControl().width('100%').constraintSize({ minHeight: 72 }).padding(0).borderRadius(0)
      .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') }).onClick(action)
  }
  @Builder
  groupDivider() { Divider().color(Color.Transparent).height(0) }


  private shoppingProgress(): string {
    const meal = this.journal.meals.slice().reverse().find((item: MealPlan): boolean => item.items.length > 0);
    return meal ? `${meal.bought.length}/${meal.items.length}` : '暂无清单';
  }

  private openSection(section: string): void {
    if (this.activeSection === 'recipe-edit' && section !== 'recipe-edit' && this.recipeDraftDirty()) {
      this.askDiscardRecipeEdits(section); return;
    }
    if (this.activeSection === 'service' && section !== 'service' && this.serviceAddressText !== this.serviceBase) { this.confirmLeave(section, '地址尚未保存', '继续填写或放弃本次修改。'); return; }
    if (this.activeSection === 'reminder-form' && section !== 'reminder-form') { this.leaveReminder(section); return; }
    if (this.activeSection === 'goals' && section !== 'goals' && this.goalDraftDirty()) { this.leaveGoals(section); return; }
    if ((section === 'backup' || this.activeSection === 'backup') && !this.restoreSheet) { this.clearRestore(); }
    if (section === 'goals') {
      try {
        this.journal = loadJournal(this.folderPath); this.loaded = true;
        this.waterGoal = this.journal.local?.waterGoalMl || 2000;
        this.sleepGoal = this.journal.local?.sleepGoalMinutes ?? 480;
        this.workoutGoal = this.journal.local?.workoutGoalMinutes ?? 30;
        this.goalsBase = this.goalSnapshot(this.journal); this.noticeText = '';
      } catch { this.loaded = false; this.noticeText = '无法读取目标；原设置保持不变，请重试读取'; }
    }
    if (section === 'service') { this.serviceAddressText = readAppPreferences(this.folderPath).serviceUrl; this.serviceBase = this.serviceAddressText; }
    this.activeSection = section;
  }

  private plansCount(): string {
    return `${this.journal.plans.length + (this.journal.life?.series.length ?? 0)} 项`;
  }

  private goalsSummary(): string {
    const water: string = this.waterGoal % 1000 === 0 ? `${this.waterGoal / 1000}` : (this.waterGoal / 1000).toFixed(1);
    const sleep: string = this.sleepGoal % 60 === 0 ? `${this.sleepGoal / 60}` : (this.sleepGoal / 60).toFixed(1);
    return `${water} L · ${sleep} 小时 · ${this.workoutGoal} 分钟`;
  }

  private confirmResetGoals(): void {
    this.getUIContext().showAlertDialog({ title: '恢复默认目标？', message: '饮水 2 L、睡眠 8 小时、运动 30 分钟。已有记录保留。', autoCancel: true,
      primaryButton: { value: '取消', action: (): void => {} }, secondaryButton: { value: '恢复默认目标', action: (): void => { this.resetGoals(); } } });
  }

  @Builder
  mainSettings() {
    this.groupTitle('本机使用')
    this.systemRow('账号与登录', this.signedIn ? this.signedUser : '未登录 · 个人菜谱与照片使用账号服务', (): void => {
      this.openSection('account');
    })
    this.groupTitle('日常')
    this.systemRow('每日目标', this.goalsSummary(), (): void => { this.openSection('goals'); })
    this.systemRow('提醒', `${this.journal.life?.reminders.filter((rule: LifeReminder): boolean => rule.enabled).length ?? 0} 条已启用 · ${this.notificationState === '已开启' ? '系统提醒' : '今日页提醒'}`,
      (): void => { this.openSection('reminders'); this.refreshPermission(); })
    this.systemRow('健康数据', `${this.journal.entries.length} 条记录 · 系统只读授权`, (): void => { this.openSection('health'); })
    this.groupTitle('资料')
    this.systemRow('备份与迁移', '完整备份 · 恢复 · 分类换机', (): void => { this.openSection('backup'); })
    this.systemRow('数据与同步', '公共菜谱 · 服务地址', (): void => { this.openSection('sync'); })
    this.systemRow('购物清单', this.shoppingProgress(), (): void => { this.openSection('shopping'); if (this.signedIn) { this.loadPrivateRecipes(); } })
    this.groupTitle('应用')
    this.systemRow('生活与计划', `${this.plansCount()} · 状态、日历和习惯`, (): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Life' }); })
    this.systemRow('关于', `版本 ${this.appVersion} · 隐私与使用规则`, (): void => { this.openSection('about'); })
    Text('健康记录、心情、精力、短记、计划、餐食、采购清单和烹饪进度只保存在本机；账号服务只用于个人菜谱与照片。文件导出前可查看包含的资料。').fontSize(14).lineHeight(24).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 16 })
  }

  @Builder
  accountPage() {
    this.sectionHeading('账号', '登录用于个人菜谱与照片；健康、心情、短记、餐食和采购记录继续保存在本机。')
    Column() {
      this.systemRow('账号与登录', this.signedIn ? this.signedUser : '未登录', (): void => { this.openAuth(); })
      this.systemRow('我的菜谱', this.signedIn ? (this.privateRecipesLoaded ? `${this.privateRecipes.length} 道 · 查看菜谱` : '查看菜谱') : '登录后查看个人菜谱', (): void => {
        this.privateRecipeError = ''; this.privateRecipeLimitReached = false;
        if (!this.signedIn) { this.recipeAuthReturn = 'recipes'; this.openAuth(); return; }
        this.activeSection = 'recipes'; this.loadPrivateRecipes();
      })
      if (this.signedIn) {
        this.systemRow(this.busy ? '正在退出…' : '退出登录', '本机记录仍保留', (): void => { this.signOut(); })
      }
    }
    if (!this.signedIn) {
      Text('未登录也可以记录生活、安排计划与迁移资料。账号只用于保存个人菜谱与照片。')
        .fontSize(12).fontColor($r('app.color.v4_muted')).margin({ top: 8 })
    }
  }

  @Builder
  goalsPage() {
    this.sectionHeading('每日目标', '调整后即保存，只改变目标，已有记录保留。')
    this.stepperRow('饮水', `${this.waterGoal} mL`, 'water', 250, '500–5000 mL · 每次 250 mL')
    this.stepperRow('睡眠', `${this.sleepGoal / 60} 小时`, 'sleep', 30, '4–12 小时 · 每次 30 分钟')
    this.stepperRow('运动', `${this.workoutGoal} 分钟`, 'workout', 5, '10–120 分钟 · 每次 5 分钟')
    Button('恢复默认目标', { type: ButtonType.Normal }).eControl().width('100%').fontSize(14).margin({ top: 12 })
      .fontColor($r('app.color.v4_accent')).border({ width: { top: 1 }, color: $r('app.color.v4_rule') }).onClick((): void => { this.confirmResetGoals(); })
  }


  @Builder
  dataPage() {
    this.sectionHeading('资料', '本机备份、分类迁移与公共菜谱服务。')
    this.systemRow('备份与迁移', '导出 · 恢复 · 换机', (): void => { this.openSection('backup'); })
    this.systemRow('数据与同步', '公共菜谱 · 服务地址', (): void => { this.openSection('sync'); })
  }

  @Builder
  aboutPage() {
    this.sectionHeading('关于', '贪狼化忌 · 一个人也要好好吃饭')
    Column() {
      this.systemRow('隐私与数据', '', (): void => { this.openSection('privacy'); })
      this.systemRow('使用规则', '', (): void => { this.openSection('rules'); })
      Row() {
        Text('版本').layoutWeight(1).fontSize(16).fontColor($r('app.color.v4_ink'))
        Text(this.appVersion).fontSize(14).fontColor($r('app.color.v4_muted'))
      }.width('100%').height(50).padding({ left: 14, right: 14 }).backgroundColor($r('app.color.v4_surface'))
    }
  }

  @Builder
  syncPage() {
    this.sectionHeading('数据与同步', '公共菜谱更新与服务地址')
    Column({ space: 8 }) {
      Text('公共菜谱自动更新').fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
      Text(this.catalogStatus).fontSize(13).lineHeight(19).fontColor($r('app.color.v4_muted'))
      Text(`当前 ${this.publicCatalog.length} 道 · ${this.catalogVersion ? '版本 ' + this.catalogVersion.slice(0, 12) : '内置版本'}`)
        .fontSize(12).fontColor($r('app.color.v4_muted'))
      if (this.catalogUpdatedAt) {
        Text(`内容更新时间 ${this.catalogUpdatedAt}`).fontSize(12).fontColor($r('app.color.v4_muted'))
      }
      Text('打开应用或回到前台时检查，每 5 分钟最多一次。下载完整后更新，失败继续使用已保存菜谱。')
        .fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted'))
      Button(this.catalogRefreshing ? '正在刷新…' : '立即刷新公共菜谱', { type: ButtonType.Normal }).eControl()
        .constraintSize({ minHeight: 50 }).backgroundColor($r('app.color.v4_primary')).fontColor($r('app.color.v4_on_primary'))
        .enabled(!this.catalogRefreshing).onClick((): void => { this.refreshPublicCatalog(); })
    }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 16, bottom: 16 }).border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') })
    this.cardRow('服务地址', readAppPreferences(this.folderPath).serviceUrl, (): void => { this.openSection('service'); })
  }

  @Builder
  servicePage() {
    this.sectionHeading('服务地址', '公共菜谱和个人菜谱的服务端点；生活数据不上传。')
    Column({ space: 12 }) {
      TextInput({ text: $$this.serviceAddressText, placeholder: 'http://192.168.1.10:3001' })
        .height(48).width('100%').fontSize(16).fontColor($r('app.color.v4_ink'))
        .backgroundColor($r('app.color.v4_surface')).borderRadius(10).padding({ left: 12, right: 12 })
        .onChange((value: string): void => { this.serviceAddressText = value; })
      Text('公共菜谱从此地址更新；登录后可保存个人菜谱与照片。生活记录只存本机。修改地址会清除登录状态并切换到该地址自己的菜谱缓存。')
        .fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted'))

    }
  }

  @Builder
  backupPage() {
    Text('本机资料可导出为兼容 JSON 或带餐次照片的 v4 单文件备份；恢复前会核对缺失附件。分类迁移只包含生活类别，不含餐次照片。')
      .fontSize(14).lineHeight(24).fontColor($r('app.color.v4_muted')).margin({ top: 8, bottom: 12 })
    this.cardRow('导出 JSON 备份', '兼容旧版本 · 包含本机记录与目标 · 不含餐次照片', (): void => { this.exportBackup(); })
    this.cardRow('导出 v4 媒体备份', '单个 JSON 文件 · manifest 与餐次照片 · 附件合计最多 64 MiB · 缺图会标注', (): void => { this.exportMediaBackup(); })
    this.cardRow('从备份恢复', '选择旧 v1–v3 JSON 或 v4 文件，核对摘要并确认整体替换', (): void => { this.selectBackup(); })
    this.cardRow('迁移到另一台设备', '按类别导出与预览合并 life-v1.json', (): void => {
      this.transferReturnSection = 'backup'; this.openSection('transfer'); this.pendingTransfer = undefined; this.transferPreview = undefined;
    })
  }

  @Builder
  restorePanel() {
    Column({ space: 8 }) {
      Text('恢复备份预览').fontSize(22).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink'))
      if (this.restoreStale) {
        Text('本机资料已变化。以下仍是原预览，刷新前不可恢复。').fontSize(14).lineHeight(22)
          .fontColor($r('app.color.v4_warning')).width('100%')
      }
      Column({ space: 12 }) {
          Text(this.restoreSummary).fontSize(14).lineHeight(22).fontWeight(FontWeight.Medium)
            .width('100%').padding(12).borderRadius(12).backgroundColor($r('app.color.v4_tint')).fontColor($r('app.color.v4_ink'))
          Row({ space: 12 }) {
            Text(`资料 · 备份版本 ${this.restoreSourceVersion}`).layoutWeight(1).fontSize(13).fontColor($r('app.color.v4_muted'))
            Text('本机').fontSize(13).fontColor($r('app.color.v4_muted')).width(72).textAlign(TextAlign.End)
            Text('恢复后').fontSize(13).fontColor($r('app.color.v4_muted')).width(80).textAlign(TextAlign.End)
          }.width('100%').padding({ top: 8, bottom: 8 })
          ForEach(this.restoreRows, (row: RestoreRow, index: number) => {
            Row({ space: 10 }) {
              Column({ space: 4 }) {
                Text(row.label).fontSize(14).fontColor($r('app.color.v4_ink')).width('100%')
                Text(row.note).fontSize(11).lineHeight(16).fontColor($r('app.color.v4_muted')).width('100%')
              }.layoutWeight(1)
              Text(row.before).fontSize(12).fontColor($r('app.color.v4_muted')).width(64).textAlign(TextAlign.End)
              Text(row.after).fontSize(12).fontColor(row.reduced ? $r('app.color.v4_warning') : $r('app.color.v4_ink')).width(74).textAlign(TextAlign.End)
            }.width('100%').padding({ top: 8, bottom: 8 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
          }, (row: RestoreRow, index: number): string => `${index}:${row.label}`)
        }.width('100%').alignItems(HorizontalAlign.Start)
      Row({ space: 10 }) {
        Checkbox().select(this.restoreChecked).enabled(!this.restoreStale && !this.fileBusy)
          .onChange((checked: boolean): void => { this.restoreChecked = checked; })
        Text('我已核对恢复结果，并了解此操作不可撤销。')
          .fontSize(14).lineHeight(21).fontColor($r('app.color.v4_ink')).layoutWeight(1)
      }.width('100%').constraintSize({ minHeight: 52 }).padding({ top: 8, bottom: 8 })
      if (this.restoreNotice) { Text(this.restoreNotice).fontSize(14).lineHeight(22).width('100%').fontColor($r('app.color.v4_warning')).margin({ top: 10 }) }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  privateRecipePhotoView() {
    if (!this.candidateRemoved && (this.candidatePhoto || !this.recipePhotoRemoved && this.selectedPhoto)) {
      Image(this.candidatePhoto ?? this.selectedPhoto!).width('100%').height(204).borderRadius(12).objectFit(ImageFit.Cover)
    } else {
      Text(this.candidateRemoved ? '保存后移除照片' : this.recipePhotoLoading ? '正在读取照片…' : '暂无照片')
        .width('100%').height(150).textAlign(TextAlign.Center).fontSize(14).fontColor($r('app.color.v4_muted'))
        .backgroundColor($r('app.color.v4_warm')).borderRadius(12)
    }
    Text(this.selectedRecipe?.name ?? (this.editName || '新的菜谱')).fontSize(20).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
    Text(this.photoReturn === 'recipe-edit' ? '先预览，保存菜谱时一起更新。' : '确认保存后更新账号照片，菜谱文字和做法不变。')
      .fontSize(14).lineHeight(22).fontColor($r('app.color.v4_muted'))
    this.systemRow(this.candidateName ? '重新选择照片' : '从相册选择照片', 'JPEG、PNG、WebP，每张最多 5 MiB', (): void => { this.choosePhoto(); })
    if ((this.candidateName || !this.recipePhotoRemoved && (this.selectedRecipe?.photo || this.photoFile)) && !this.candidateRemoved) {
      this.systemRow('移除照片', '', (): void => { this.requestRemovePhoto(); })
    }
    if (this.privateRecipePhotoError) { Text(this.privateRecipePhotoError).fontColor($r('app.color.v4_warning')) }
  }

  @Builder
  importPreview(draft: ImportedRecipeDraft) {
    Text(draft.name).fontSize(24).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
    Text(`${draft.servings ? `${draft.servings} 人份` : (draft.servingsText || '份数未填写')} · ${draft.timeMinutes ? `${draft.timeMinutes} 分钟` : '用时未填写'}`)
      .fontSize(14).fontColor($r('app.color.v4_muted'))
    Hyperlink(draft.source.url, `查看原文 · ${draft.source.site}`).color($r('app.color.v4_accent')).constraintSize({ minHeight: 44 })
    this.statusBlock('尚未保存', '请核对菜名、份数和用量。待确认的用量会保留原文，补齐前不能用于采购。')
    if (this.selectedPhoto) { Image(this.selectedPhoto).width(84).height(84).objectFit(ImageFit.Cover).borderRadius(10) }
    this.groupTitle('食材')
    ForEach(draft.ingredients, (row: ImportedRecipeIngredient) => {
      Row({ space: 12 }) {
        Text(row.name).layoutWeight(1).fontColor($r('app.color.v4_ink'))
        Text(row.pending ? `${row.raw ?? '用量'} · 待确认` : `${row.quantity ?? ''} ${row.unit ?? ''}`)
          .fontSize(14).fontColor($r('app.color.v4_muted')).constraintSize({ maxWidth: '60%' })
      }.width('100%').padding({ top: 6, bottom: 6 })
    }, (row: ImportedRecipeIngredient, index: number): string => `${index}:${JSON.stringify(row)}`)
    this.groupTitle('做法')
    if (!draft.steps.length) { Text('做法还未填写').fontColor($r('app.color.v4_muted')) }
    ForEach(draft.steps, (step: ImportedRecipeStep, index: number) => {
      Text(`${index + 1}. ${step.section ? `${step.section} · ` : ''}${step.text}`).lineHeight(25).fontColor($r('app.color.v4_ink'))
    }, (step: ImportedRecipeStep, index: number): string => `${index}:${JSON.stringify(step)}`)
    this.systemRow('编辑并补充信息', '可修改用量、步骤和照片', (): void => { this.openImportDraftEditor(); })
  }

  @Builder
  recipeEditor() {
    if (this.recipeEditMode === 'import') {
      Text('正在编辑导入草稿').fontSize(13).fontColor($r('app.color.v4_muted')).width('100%').padding({ top: 4, bottom: 8 })
    }
    Text('菜名').fontSize(14).fontColor($r('app.color.v4_ink')).margin({ top: 12, bottom: 6 })
    TextInput({ text: $$this.editName, placeholder: '写下这道菜的名字' }).width('100%').height(48).fontSize(16)
      .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
      .padding({ left: 12, right: 12 }).onChange((value: string): void => { this.editName = value; this.privateRecipeError = ''; })
    Text('分类（可选）').fontSize(14).fontColor($r('app.color.v4_ink')).margin({ top: 14, bottom: 6 })
    TextInput({ text: $$this.editCategory, placeholder: '例如：家常菜' }).width('100%').height(48).fontSize(16)
      .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
      .padding({ left: 12, right: 12 }).onChange((value: string): void => { this.editCategory = value; this.privateRecipeError = ''; })
    Row({ space: 10 }) {
      Column({ space: 6 }) {
        Text('原方份数').fontSize(14).fontColor($r('app.color.v4_ink'))
        TextInput({ text: $$this.editServings, placeholder: '可留空' }).width('100%').height(48).type(InputType.Number)
          .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
          .padding({ left: 10, right: 10 }).onChange((value: string): void => { this.editServings = value; })
      }.layoutWeight(1)
      Column({ space: 6 }) {
        Text('用时 / 分钟').fontSize(14).fontColor($r('app.color.v4_ink'))
        TextInput({ text: $$this.editMinutes, placeholder: '可留空' }).width('100%').height(48).type(InputType.Number)
          .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
          .padding({ left: 10, right: 10 }).onChange((value: string): void => { this.editMinutes = value; })
      }.layoutWeight(1)
    }.width('100%').margin({ top: 14 })
    Text('难度').fontSize(14).fontColor($r('app.color.v4_ink')).margin({ top: 16, bottom: 6 })
    Flex({ wrap: FlexWrap.Wrap }) {
      ForEach(['', 'easy', 'medium', 'hard'], (level: string, index: number) => {
        Button(['未填写', '简单', '适中', '较难'][index], { type: ButtonType.Normal }).eControl().margin({ right: 8, bottom: 6 })
          .backgroundColor(this.editDifficulty === level ? $r('app.color.v4_check') : $r('app.color.v4_surface'))
          .fontColor(this.editDifficulty === level ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
          .onClick((): void => { this.editDifficulty = level; })
      }, (level: string): string => `difficulty:${level}`)
    }.width('100%')
    Text('适合餐次（可不选）').fontSize(14).fontColor($r('app.color.v4_ink')).margin({ top: 10, bottom: 4 })
    Flex({ wrap: FlexWrap.Wrap }) {
      ForEach(['breakfast', 'lunch', 'dinner'], (slot: string, index: number) => {
        Button(['早餐', '午餐', '晚餐'][index], { type: ButtonType.Normal }).eControl().margin({ right: 8, bottom: 6 })
          .backgroundColor(this.editMealSlots.split(',').map((value: string): string => value.trim()).includes(slot) ? $r('app.color.v4_check') : $r('app.color.v4_surface'))
          .fontColor(this.editMealSlots.split(',').map((value: string): string => value.trim()).includes(slot) ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
          .accessibilityText(`${['早餐', '午餐', '晚餐'][index]}${this.editMealSlots.split(',').map((value: string): string => value.trim()).includes(slot) ? '，已选' : '，未选'}`)
          .onClick((): void => {
            const slots = this.editMealSlots.split(',').map((value: string): string => value.trim()).filter((value: string): boolean => !!value);
            this.editMealSlots = slots.includes(slot) ? slots.filter((value: string): boolean => value !== slot).join(',') : slots.concat(slot).join(',');
          })
      }, (slot: string): string => slot)
    }.width('100%')
    Row({ space: 12 }) {
      if (this.selectedPhoto) { Image(this.selectedPhoto).width(72).height(72).borderRadius(10).objectFit(ImageFit.Cover) }
      else { Text(this.recipePhotoLoading ? '正在读取照片…' : '暂无照片').width(72).height(72).textAlign(TextAlign.Center).fontSize(12).fontColor($r('app.color.v4_muted')).backgroundColor($r('app.color.v4_warm')).borderRadius(10) }
      Column({ space: 3 }) {
        Text('照片').fontSize(14).fontColor($r('app.color.v4_ink'))
        Text('JPEG、PNG、WebP · 最多 5 MiB').fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted'))
        Button(this.selectedPhoto || this.selectedRecipe?.photo ? '管理照片' : '添加照片', { type: ButtonType.Normal }).eControl()
          .onClick((): void => { this.openRecipePhotoManager(); })
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
    }.width('100%').constraintSize({ minHeight: 84 }).padding({ top: 14, bottom: 14 })
      .border({ width: { top: 1, bottom: 1 }, color: $r('app.color.v4_rule') })
    if (this.privateRecipePhotoError) { Text(this.privateRecipePhotoError).fontSize(13).lineHeight(20).fontColor($r('app.color.v4_warning')).width('100%') }
    this.groupTitle('食材')
    ForEach(this.editIngredientRows, (row: PrivateRecipeIngredient, index: number) => {
      Column({ space: 8 }) {
        Row({ space: 8 }) {
          Text(`食材 ${index + 1}`).fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
          Button('删除', { type: ButtonType.Normal }).eControl().fontSize(13).fontColor($r('app.color.v4_warning'))
            .enabled(this.editIngredientRows.length > 1).accessibilityText(`删除第 ${index + 1} 项食材`)
            .onClick((): void => { this.removePrivateIngredient(index); })
        }.width('100%')
        TextInput({ text: row.name, placeholder: '食材名称' }).width('100%').height(46)
          .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
          .padding({ left: 10, right: 10 }).onChange((value: string): void => { this.changeIngredient(index, 'name', value); })
        Row({ space: 8 }) {
          if (row.pending) {
            TextInput({ text: row.raw ?? '', placeholder: '保留原方用量，例如：少许' }).layoutWeight(1).height(46)
              .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
              .padding({ left: 10, right: 10 }).onChange((value: string): void => { this.changeIngredient(index, 'raw', value); })
          } else {
            TextInput({ text: this.quantityTexts[index] ?? '', placeholder: '数量' }).layoutWeight(1).height(46).type(InputType.NUMBER_DECIMAL)
              .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
              .padding({ left: 10, right: 10 }).onChange((value: string): void => { this.changeIngredient(index, 'quantity', value); })
            TextInput({ text: row.unit ?? '', placeholder: '单位' }).layoutWeight(1).height(46)
              .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
              .padding({ left: 10, right: 10 }).onChange((value: string): void => { this.changeIngredient(index, 'unit', value); })
          }
        }.width('100%')
        Row({ space: 8 }) {
          Checkbox().select(row.pending).onChange((checked: boolean): void => { this.changeIngredient(index, 'pending', checked); })
          Text('用量不确定，保留原文（暂不用于采购）').fontSize(13).lineHeight(19).fontColor($r('app.color.v4_muted')).layoutWeight(1)
        }.width('100%').constraintSize({ minHeight: 44 })
      }.width('100%').padding({ top: 12, bottom: 12 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
    }, (row: PrivateRecipeIngredient, index: number): string => `ingredient:${index}:${this.ingredientKeys[index]}:${row.pending}`)
    Button('＋ 添加食材', { type: ButtonType.Normal }).eControl().width('100%')
      .enabled(this.editIngredientRows.length < 60).onClick((): void => { this.addPrivateIngredient(); })
    this.groupTitle('做法')
    ForEach(this.editStepRows, (step: PrivateRecipeStep, index: number) => {
      Column({ space: 8 }) {
        Row({ space: 8 }) {
          Text(`第 ${index + 1} 步`).fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).layoutWeight(1)
          Button('删除', { type: ButtonType.Normal }).eControl().fontSize(13).fontColor($r('app.color.v4_warning'))
            .accessibilityText(`删除第 ${index + 1} 步`).onClick((): void => { this.removePrivateStep(index); })
        }.width('100%')
        TextInput({ text: step.section ?? '', placeholder: '小节名（可选）' }).width('100%').height(44)
          .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
          .padding({ left: 10, right: 10 }).onChange((value: string): void => { this.changeStep(index, 'section', value); })
        TextArea({ text: step.text, placeholder: '写下这一步的做法' }).width('100%').height(100).fontSize(15)
          .backgroundColor($r('app.color.v4_surface')).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
          .padding(10).onChange((value: string): void => { this.changeStep(index, 'text', value); })
      }.width('100%').padding({ top: 12, bottom: 12 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
    }, (step: PrivateRecipeStep, index: number): string => `step:${index}:${this.stepKeys[index]}`)
    Button('＋ 添加一步', { type: ButtonType.Normal }).eControl().width('100%')
      .enabled(this.editStepRows.length < 60).onClick((): void => { this.addPrivateStep(); })
    if (this.recipeEditMode === 'import' && this.draft) {
      Hyperlink(this.draft.source.url, '查看原文').color($r('app.color.v4_accent')).constraintSize({ minHeight: 44 })
    }
    Text('待确认用量保留原文，保存后仍不能用于采购计算。').fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')).width('100%').padding({ top: 12, bottom: 12 })
    if (this.privateRecipeError) { Text(this.privateRecipeError).fontSize(14).lineHeight(22).fontColor($r('app.color.v4_warning')).width('100%') }
  }

  @Builder
  privateRecipeList() {
    Text('保存自己的做法，下次照着做。').fontSize(14).lineHeight(22).fontColor($r('app.color.v4_muted'))
    if (!this.signedIn) {
      this.statusBlock('登录后查看个人菜谱', '生活与健康记录仍保存在本机。')
      this.systemRow('去登录', '', (): void => { this.recipeAuthReturn = 'recipes'; this.openAuth(); })
      this.systemRow('返回设置', '生活记录与资料设置', (): void => { this.activeSection = 'settings'; })
    } else if (this.privateRecipesLoading && !this.privateRecipesLoaded) {
      this.statusBlock('正在读取你的菜谱', '请稍候')
    } else if (this.privateRecipeError && !this.privateRecipes.length) {
      this.statusBlock('暂时无法读取菜谱', this.privateRecipeError)
      this.systemRow('重新读取', '', (): void => { this.loadPrivateRecipes(); })
    } else {
      this.privateRecipeResults()
    }
  }

  @Builder
  privateRecipeResults() {
    if (this.privateRecipeLimitReached) {
      this.statusBlock('菜谱数量已达上限', '每个账号最多保存 500 道。删除一道后可以继续添加。')
    }
    if (this.privateRecipes.length > 0) {
      Row({ space: 8 }) {
        Search({ value: this.privateRecipeQuery, placeholder: '搜索菜名或食材' }).layoutWeight(1).height(46)
          .backgroundColor($r('app.color.v4_surface'))
          .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).accessibilityText('搜索我的菜谱')
          .onChange((value: string): void => { this.privateRecipeQuery = value; })
        Select(this.categoryOptions()).value(this.privateRecipeFilter).selected(this.privateRecipeCategories().indexOf(this.privateRecipeFilter))
          .width('34%').height(46).fontColor($r('app.color.v4_ink')).backgroundColor($r('app.color.v4_surface'))
          .border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10).accessibilityText(`分类，${this.privateRecipeFilter}`)
          .onSelect((_index: number, value: string): void => { this.privateRecipeFilter = value; })
      }.width('100%').margin({ top: 8, bottom: 8 })
    }
    if (this.privateRecipeError && this.privateRecipes.length > 0) {
      Text(this.privateRecipeError).fontSize(13).lineHeight(20).fontColor($r('app.color.v4_warning')).width('100%')
    }
    if (!this.privateRecipes.length) {
      Column({ space: 10 }) {
        Image($r('app.media.v4_bookmark')).width(38).height(38)
        Text('存下第一道拿手菜').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
        Text('手动写下常做的菜，或从公开网页导入后核对保存。').fontSize(14).lineHeight(22)
          .fontColor($r('app.color.v4_muted')).textAlign(TextAlign.Center)
        Button('手动新增', { type: ButtonType.Normal }).eControl().constraintSize({ minHeight: 48 }).padding({ left: 18, right: 18 })
          .backgroundColor($r('app.color.v4_primary')).fontColor($r('app.color.v4_on_primary')).onClick((): void => { this.beginManualRecipe(); })
      }.width('100%').alignItems(HorizontalAlign.Center).padding({ top: 42, bottom: 24 })
    } else if (!this.filteredPrivateRecipes().length) {
      this.statusBlock('没有找到这道菜', '试试更短的菜名，或清除搜索条件。')
      Button('清除搜索和筛选', { type: ButtonType.Normal }).eControl().onClick((): void => {
        this.privateRecipeQuery = ''; this.privateRecipeFilter = '全部';
      })
    } else {
      Text(`${this.filteredPrivateRecipes().length} 道 · 按创建时间排序`).fontSize(12).fontColor($r('app.color.v4_muted')).padding({ top: 6, bottom: 2 })
      ForEach(this.filteredPrivateRecipes(), (recipe: PrivateRecipeRecord) => {
        Button({ type: ButtonType.Normal }) {
          Row({ space: 12 }) {
            if (recipe.photo) {
              RecipeThumbnail({ recipeId: recipe.id })
            } else {
              Text('暂无照片').width(72).height(72).textAlign(TextAlign.Center).fontSize(12).fontColor($r('app.color.v4_muted'))
                .backgroundColor($r('app.color.v4_warm')).borderRadius(10)
            }
            Column({ space: 4 }) {
              Text(recipe.name).fontSize(16).lineHeight(22).fontColor($r('app.color.v4_ink')).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
              Text(`${recipe.category ?? '未分类'} · ${recipe.servings === null ? '份数未填写' : `${recipe.servings} 人份`}`)
                .fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted'))
              Text(`${recipe.ingredients.length} 项食材 · ${recipe.steps.length} 步${recipe.ingredients.some((row: PrivateRecipeIngredient): boolean => row.pending || row.quantity === null || !row.unit) ? ' · 有待确认用量' : ''}`)
                .fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted'))
            }.alignItems(HorizontalAlign.Start).layoutWeight(1)
            Image($r('app.media.v4_right')).width(18).height(18)
          }.width('100%').padding({ top: 12, bottom: 12 })
        }.eControl().width('100%').padding(0).borderRadius(0).backgroundColor(Color.Transparent)
          .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
          .accessibilityText(`查看${recipe.name}`).onClick((): void => { this.openRecipe(recipe); })
      }, (recipe: PrivateRecipeRecord): string => `${recipe.id}:${recipe.updatedAt}:${recipe.photo?.updatedAt}`)
    }
    if (!this.privateRecipeLimitReached) {
      this.systemRow('从网址导入', '先检查草稿，再保存到当前账号', (): void => { this.beginImport(); })
    }
    this.systemRow('重新读取菜谱', this.privateRecipesLoading ? '正在读取…' : '列表读取失败或已过期时重试', (): void => { this.loadPrivateRecipes(); })
    Text('账号菜谱与照片只对你可见。公开网址导入先生成草稿，不会发布到公共食谱。')
      .fontSize(12).lineHeight(19).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 12 })
  }

  @Builder
  recipeDetailPage() {
    if (this.selectedPhoto) {
      Image(this.selectedPhoto).width('100%').height(210).borderRadius(12).objectFit(ImageFit.Cover)
    } else {
      Text(this.recipePhotoLoading ? '正在读取照片…' : '暂无照片')
        .width('100%').height(112).textAlign(TextAlign.Center).fontColor($r('app.color.v4_muted'))
        .backgroundColor($r('app.color.v4_warm')).borderRadius(12)
    }
    if (this.privateRecipePhotoError) { Text(this.privateRecipePhotoError).fontSize(13).lineHeight(20).fontColor($r('app.color.v4_warning')).width('100%') }
    if (this.privateRecipeError) { Text(this.privateRecipeError).fontSize(13).lineHeight(20).fontColor($r('app.color.v4_warning')).width('100%') }
    Text(this.selectedRecipe?.name ?? '').fontSize(26).lineHeight(34).fontWeight(FontWeight.Medium)
      .fontColor($r('app.color.v4_ink')).margin({ top: 14, bottom: 4 })
    Text(`${this.selectedRecipe?.category ?? '未分类'} · ${this.selectedRecipe?.servings === null ? '原方份数未填写' : `${this.selectedRecipe?.servings} 人份`}${this.selectedRecipe?.timeMinutes ? ` · 约 ${this.selectedRecipe?.timeMinutes} 分钟` : ''}`)
      .fontSize(14).lineHeight(22).fontColor($r('app.color.v4_muted')).width('100%')
    Text(`${(this.selectedRecipe?.mealSlots ?? []).map((slot: string): string => this.privateRecipeSlotLabel(slot)).filter((value: string): boolean => !!value).join('、') || '餐次未填写'} · ${this.privateRecipeDifficultyLabel(this.selectedRecipe?.difficulty)}`)
      .fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')).width('100%').margin({ bottom: 12 })
    if (this.selectedRecipe?.source?.url) {
      Text(`来源：${this.selectedRecipe.source.site ?? this.selectedRecipe.source.title ?? '公开网页'}`).fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted'))
      Hyperlink(this.selectedRecipe.source.url, '查看原文').color($r('app.color.v4_accent')).constraintSize({ minHeight: 44 })
    } else { Text('自己整理的做法').fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')) }
    this.groupTitle('食材')
    Text(this.selectedRecipe?.servings ? `原方 ${this.selectedRecipe.servings} 人份` : '原方份数未填写')
      .fontSize(12).fontColor($r('app.color.v4_muted'))
    ForEach(this.selectedRecipe?.ingredients ?? [], (row: PrivateRecipeIngredient, index: number) => {
      Row({ space: 12 }) {
        Text(row.name).fontSize(15).lineHeight(22).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        Text(row.pending ? (row.raw ?? '用量待确认') : row.quantity === null ? '用量未填写' : `${row.quantity} ${row.unit ?? ''}`)
          .fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')).textAlign(TextAlign.End).constraintSize({ maxWidth: '58%' })
      }.width('100%').padding({ top: 10, bottom: 10 }).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
    }, (row: PrivateRecipeIngredient, index: number): string => `${index}:${row.name}`)
    this.groupTitle('做法')
    ForEach(this.selectedRecipe?.steps ?? [], (step: PrivateRecipeStep, index: number) => {
      Row({ space: 10 }) {
        Text(`${index + 1}`).fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_accent')).width(24)
        Column({ space: 4 }) {
          if (step.section) { Text(step.section).fontSize(12).fontColor($r('app.color.v4_muted')) }
          Text(step.text).fontSize(15).lineHeight(26).fontColor($r('app.color.v4_ink')).width('100%')
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      }.width('100%').padding({ top: 8, bottom: 8 })
    }, (step: PrivateRecipeStep, index: number): string => `${index}:${step.section ?? ''}`)
    if (!this.selectedRecipe?.steps.length) { Text('做法还未填写。').fontSize(14).fontColor($r('app.color.v4_muted')) }
    if (this.selectedRecipe && privateShoppingIssue(this.selectedRecipe)) {
      this.statusBlock('暂不能用于采购', `${privateShoppingIssue(this.selectedRecipe)}。请在编辑中补齐后再选择采购。`)
    }
    this.groupTitle('照片与分享')
    this.systemRow('管理照片', '添加、替换或移除成品照片', (): void => { this.openRecipePhotoManager(); })
    if (this.selectedRecipe?.photo) {
      this.systemRow('分享照片', '使用系统分享面板', (): void => { this.sharePhoto(); })
    }
    this.systemRow('分享菜谱', '分享菜谱文字与来源', (): void => { this.requestShareRecipe(); })
  }

  @Builder
  shoppingPage() {
    this.sectionHeading('采购', '选择公共或个人菜谱，按目标份数合并食材')
    if (this.appContext) {
      Text('公共菜谱').fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
      ForEach(this.publicRecipes(), (recipe: CatalogRecipe) => {
        Row({ space: 10 }) {
          Checkbox().select(this.shoppingPublicSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id))
            .onChange((): void => { this.togglePublicRecipe(recipe); })
          Column({ space: 4 }) {
            Text(recipe.name).fontSize(15).fontColor($r('app.color.v4_ink'))
            Text(`原方 ${recipe.servings} 人份 · ${recipe.ingredients.length} 项食材`).fontSize(12).fontColor($r('app.color.v4_muted'))
          }.alignItems(HorizontalAlign.Start).layoutWeight(1)
          if (this.shoppingPublicSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id)) {
            Button({ type: ButtonType.Normal }) {
              Image($r('app.media.v4_minus')).width(16).height(16)
            }
            .width(44).height(44).padding(0).borderRadius(22).backgroundColor($r('app.color.v4_tint'))
            .onClick((): void => { this.setShoppingServings(false, recipe.id, -1); })
            Text(`本餐 ${this.shoppingPublicSelections.find((selection: RecipeSelection): boolean => selection.recipeId === recipe.id)?.servings ?? recipe.servings} 人份`)
              .fontSize(12).fontColor($r('app.color.v4_ink'))
            Button({ type: ButtonType.Normal }) {
              Image($r('app.media.v4_plus')).width(16).height(16)
            }
            .width(44).height(44).padding(0).borderRadius(22).backgroundColor($r('app.color.v4_tint'))
            .onClick((): void => { this.setShoppingServings(false, recipe.id, 1); })
          }
        }.width('100%').padding(12).backgroundColor($r('app.color.v4_surface')).borderRadius(14)
        if (recipe.ingredientNotes?.length && this.shoppingPublicSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id)) {
          Text(`原方基准 ${recipe.servings} 人份：${recipe.ingredientNotes!.join('、')}`)
            .fontSize(12).lineHeight(18).fontColor($r('app.color.v4_muted')).width('100%')
        }
      }, (recipe: CatalogRecipe): string => `${recipe.id}:${this.catalogVersion}`)
    }
    Text('个人菜谱').fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
    if (!this.privateRecipes.length) { Text('尚无个人菜谱').fontSize(14).fontColor($r('app.color.v4_muted')) }
    ForEach(this.privateRecipes, (recipe: PrivateRecipeRecord) => {
      Row({ space: 10 }) {
        Checkbox().select(this.shoppingSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id))
          .enabled(!privateShoppingIssue(recipe))
          .onChange((): void => { this.toggleShoppingRecipe(recipe); })
        Column({ space: 4 }) {
          Text(recipe.name).fontSize(15).fontColor($r('app.color.v4_ink'))
          Text(privateShoppingIssue(recipe) || `原方 ${recipe.servings} 人份 · ${recipe.ingredients.length} 项食材`)
            .fontSize(12).fontColor($r('app.color.v4_muted'))
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        if (!privateShoppingIssue(recipe) && this.shoppingSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id)) {
          Button({ type: ButtonType.Normal }) {
            Image($r('app.media.v4_minus')).width(16).height(16)
          }
          .width(44).height(44).padding(0).borderRadius(22).backgroundColor($r('app.color.v4_tint'))
          .onClick((): void => { this.setShoppingServings(true, recipe.id, -1); })
          Text(`本餐 ${this.shoppingSelections.find((selection: RecipeSelection): boolean => selection.recipeId === recipe.id)?.servings ?? recipe.servings ?? 1} 人份`)
            .fontSize(12).fontColor($r('app.color.v4_ink'))
          Button({ type: ButtonType.Normal }) {
            Image($r('app.media.v4_plus')).width(16).height(16)
          }
          .width(44).height(44).padding(0).borderRadius(22).backgroundColor($r('app.color.v4_tint'))
          .onClick((): void => { this.setShoppingServings(true, recipe.id, 1); })
        }
      }.width('100%').padding(12).backgroundColor($r('app.color.v4_surface')).borderRadius(14)
    }, (recipe: PrivateRecipeRecord): string => recipe.id)
    Button(this.busy ? '生成中…' : '合并生成采购清单', { type: ButtonType.Normal }).width('100%').height(46)
      .borderRadius(23).backgroundColor($r('app.color.v4_primary')).fontColor($r('app.color.v4_on_primary'))
      .enabled(!this.busy).onClick((): void => { this.generatePrivateShopping(); })
    Text(this.shoppingNotice).fontSize(13).fontColor($r('app.color.v4_muted'))
  }

  private publicRecipes(): CatalogRecipe[] {
    return this.publicCatalog;
  }

  private parentSection(): string {
    if (this.activeSection === 'account' || this.activeSection === 'goals' || this.activeSection === 'about') { return 'settings'; }
    if (this.activeSection === 'backup' || this.activeSection === 'sync' || this.activeSection === 'reminders' || this.activeSection === 'health') { return 'settings'; }
    if (this.activeSection === 'service') { return 'sync'; }
    if (this.activeSection === 'shopping') { return 'settings'; }
    if (this.activeSection === 'recipes') { return 'account'; }
    if (this.activeSection === 'privacy' || this.activeSection === 'rules') { return 'about'; }
    if (this.activeSection === 'transfer') { return this.transferReturnSection; }
    if (this.activeSection === 'reminder-form') { return 'reminders'; }
    if (this.activeSection === 'recipe-detail') { return 'recipes'; }
    return 'settings';
  }

  private goBack(): void {
    if (this.busy) { return; }
    if (this.fileBusy || this.savingTransfer || this.confirmRestoreOpen || this.reminderBusy || this.healthBusy || this.savingServiceAddress) { return; }
    if ((this.activeSection === 'service' || this.activeSection === 'sync') && this.serviceAddressText !== this.serviceBase) { this.confirmLeave('sync', '地址尚未保存', '继续填写或放弃本次修改。'); return; }
    if (this.activeSection === 'goals' && this.goalDraftDirty()) { this.leaveGoals('settings'); return; }
    if (this.activeSection === 'reminder-form') { this.leaveReminder('reminders'); return; }
    if (this.activeSection === 'recipe-preview') {
      this.clearPhotoDraft(); this.selectedPhoto = undefined; this.draft = undefined;
      this.activeSection = 'recipe-import'; this.privateRecipeError = ''; this.noticeText = ''; return;
    }
    if (this.activeSection === 'recipe-import' || this.activeSection === 'recipe-limit') {
      this.activeSection = 'recipes'; this.privateRecipeError = ''; return;
    }
    if (this.activeSection === 'recipe-auth') {
      this.getUIContext().showAlertDialog({ title: '离开个人菜谱？', message: '未保存的内容将被清除。',
        primaryButton: { value: '继续登录', action: (): void => {} },
        secondaryButton: { value: '离开', action: (): void => {
          this.recipeAuthReturn = ''; this.activeSection = 'account'; this.refreshAccount();
        } } });
      return;
    }
    if (this.activeSection === 'photo-preview') { this.cancelPhoto(); return; }
    if (this.activeSection === 'recipe-edit') { this.askDiscardRecipeEdits(this.recipeReturnSection); return; }
    if (this.activeSection === 'recipe-detail') {
      this.photoRevision++; this.selectedRecipe = undefined; this.originalPhoto = undefined; this.selectedPhoto = undefined;
      this.activeSection = 'recipes'; this.privateRecipeError = ''; this.noticeText = ''; return;
    }
    if (this.restoreSheet) { this.clearRestore(); this.activeSection = 'backup'; this.noticeText = ''; return; }
    if (this.activeSection === 'settings') {
      this.getUIContext().getRouter().back();
      return;
    }
    if (this.entrySection.length > 0 && this.activeSection === this.entrySection) {
      this.entrySection = '';
      this.clearRestore();
      this.noticeText = '';
      this.getUIContext().getRouter().back();
      return;
    }
    this.clearRestore();
    this.activeSection = this.parentSection();
    this.noticeText = '';
  }

  onBackPress(): boolean {
    if (this.activeSection === 'settings' && !this.busy && !this.fileBusy && !this.savingTransfer && !this.confirmRestoreOpen &&
      !this.reminderBusy && !this.healthBusy && !this.savingServiceAddress) { return false; }
    this.goBack(); return true;
  }

  private pageTitle(): string {
    if (this.activeSection === 'settings') { return '设置'; }
    if (this.activeSection === 'account') { return '账号'; }
    if (this.activeSection === 'goals') { return '每日目标'; }
    if (this.activeSection === 'about') { return '关于'; }
    if (this.restoreSheet) { return '恢复备份预览'; }
    if (this.activeSection === 'backup') { return '备份与迁移'; }
    if (this.activeSection === 'transfer') { return '迁移生活资料'; }
    if (this.activeSection === 'sync') { return '数据与同步'; }
    if (this.activeSection === 'service') { return '服务地址'; }
    if (this.activeSection === 'health') { return '健康数据'; }
    if (this.activeSection === 'reminders') { return '提醒'; }
    if (this.activeSection === 'reminder-form') { return this.reminderEditing ? '编辑提醒' : '新增提醒'; }
    if (this.activeSection === 'recipes') { return '我的菜谱'; }
    if (this.activeSection === 'recipe-detail') { return this.selectedRecipe?.name ?? '菜谱详情'; }
    if (this.activeSection === 'recipe-edit') { return this.recipeEditMode === 'new' ? '新增菜谱' : this.recipeEditMode === 'import' ? '编辑导入草稿' : '编辑菜谱'; }
    if (this.activeSection === 'recipe-preview') { return '核对导入草稿'; }
    if (this.activeSection === 'recipe-limit') { return '菜谱数量已达上限'; }
    if (this.activeSection === 'recipe-auth') { return '登录状态失效'; }
    if (this.activeSection === 'recipe-import') { return '从网址导入'; }
    if (this.activeSection === 'photo-preview') { return '菜谱照片'; }
    if (this.activeSection === 'shopping') { return '采购'; }
    if (this.activeSection === 'privacy') { return '隐私与数据'; }
    if (this.activeSection === 'rules') { return '使用规则'; }
    return this.activeSection === 'import' ? '导入菜谱' : this.activeSection === 'recipe-detail' ? '菜谱详情' : '设置';
  }

  private hasTransferSelection(): boolean {
    const data = this.pendingTransfer?.data;
    const available: LifeTransferCategoryFlags | undefined = data ? { goals: data.goals !== undefined,
      health: data.health !== undefined, plans: data.plans !== undefined, series: data.series !== undefined,
      states: data.states !== undefined } : undefined;
    return hasSelectedLifeTransferCategories(this.transferCategories(), available);
  }
  private footerVisible(): boolean {
    return this.restoreSheet || this.activeSection === 'reminder-form' || this.activeSection === 'reminders' || this.activeSection === 'service' ||
      this.activeSection === 'goals' && this.goalDraftDirty() || this.activeSection === 'transfer' || this.activeSection === 'health' ||
      this.activeSection === 'sync' && this.serviceAddressText !== this.serviceBase ||
      this.isRecipeSection() && this.activeSection !== 'recipes';
  }
  private footerLabel(): string {
    if (this.restoreSheet) { return this.restoreStale ? '刷新比较并重新确认' : '覆盖并恢复'; }
    if (this.fileBusy || this.savingTransfer) { return '正在处理…'; }
    if (this.activeSection === 'goals') { return '保存每日目标'; }
    if (this.activeSection === 'reminders') { return '新增提醒'; }
    if (this.activeSection === 'service' || this.activeSection === 'sync' && this.serviceAddressText !== this.serviceBase) { return this.savingServiceAddress ? '正在保存…' : '保存地址'; }
    if (this.activeSection === 'transfer') { return this.transferStale ? '刷新预览' : this.transferPreview ? '确认合并所选类别' : '导出所选类别'; }
    if (this.activeSection === 'health') { return this.healthCandidates.length ? this.healthStale ? '刷新健康预览' : `确认导入 ${this.healthImportRows().length} 条` : this.healthPermissionFailed || this.healthReadCompleted ? '重新申请授权并读取' : '请求只读授权并读取'; }
    if (this.activeSection === 'recipe-edit') { return this.busy ? '正在保存…' : this.recipeEditMode === 'new' ? '保存菜谱' : this.recipeEditMode === 'import' ? '保存导入草稿修改' : '保存菜谱'; }
    if (this.activeSection === 'recipe-preview') { return this.busy ? '正在保存…' : '确认保存'; }
    if (this.activeSection === 'recipe-auth') { return '重新登录'; }
    if (this.activeSection === 'recipe-import') { return this.busy ? '正在获取草稿…' : '获取草稿'; }
    if (this.activeSection === 'recipe-limit') { return '返回我的菜谱'; }
    if (this.activeSection === 'recipe-detail') { return this.busy ? '处理中…' : '编辑菜谱'; }
    if (this.activeSection === 'photo-preview') {
      return this.busy ? '处理中…' : this.photoReturn === 'recipe-edit' ? '完成' : '保存照片修改';
    }
    return this.reminderBusy ? '正在保存提醒…' : this.reminderEditing ? '保存修改并更新排程' : '保存提醒';
  }
  private footerEnabled(): boolean {
    if (this.isRecipeSection()) {
      if (this.busy || this.privateRecipesLoading) { return false; }
      if (this.activeSection === 'photo-preview') { return !!this.candidateName || this.candidateRemoved; }
      if (this.activeSection === 'recipe-preview') { return !!this.draft; }
      return true;
    }
    if (this.restoreSheet) {
      return !!this.pendingJournal && (this.restoreStale || this.restoreChecked) && !this.fileBusy && !this.confirmRestoreOpen && !this.restoreRefreshBusy;
    }
    if (this.activeSection === 'goals' && !this.goalDraftDirty()) { return false; }
    if (this.fileBusy || this.savingTransfer || this.reminderBusy || this.healthBusy || this.savingServiceAddress || !this.loaded) { return false; }
    if (this.activeSection === 'transfer') {
      return canProceedWithLifeTransfer(this.hasTransferSelection(), !!this.pendingTransfer, !!this.transferPreview, this.transferStale,
        this.transferGoals && !!this.pendingTransfer?.data.goals, this.allowGoalReplacement);
    }
    if (this.activeSection === 'health') {
      if (!this.healthReadAvailable) { return false; }
      return this.healthCandidates.length > 0 ? this.healthStale || this.healthImportRows().length > 0 : true;
    }
    return true;
  }
  private footerAction(): void {
    if (this.restoreSheet) { if (this.restoreStale) { this.refreshRestoreComparison(); } else { this.confirmRestore(); } }
    else if (this.activeSection === 'goals') { this.saveGoals(); }
    else if (this.activeSection === 'reminder-form') { this.addReminder(); }
    else if (this.activeSection === 'reminders') { this.openReminderForm(); }
    else if (this.activeSection === 'service' || this.activeSection === 'sync') { this.confirmServiceAddress(); }
    else if (this.activeSection === 'health') {
      if (this.healthStale) { this.refreshHealthPreview(); }
      else if (this.healthCandidates.length) { this.confirmHealthImport(); }
      else { this.requestHealthRead(); }
    }
    else if (this.activeSection === 'recipe-edit') {
      if (this.recipeEditMode === 'import') { this.saveEditedImportPreview(); }
      else { this.savePrivateRecipe(); }
    }
    else if (this.activeSection === 'recipe-preview') { this.savePrivateRecipe(); }
    else if (this.activeSection === 'recipe-import') { this.requestImport(); }
    else if (this.activeSection === 'recipe-auth') { this.openAuth(); }
    else if (this.activeSection === 'recipe-limit') { this.goBack(); }
    else if (this.activeSection === 'recipe-detail') { this.beginRecipeEdit(); }
    else if (this.activeSection === 'photo-preview') { this.applyPhoto(); }
    else if (this.transferStale) { this.refreshTransferPreview(); }
    else if (this.transferPreview) { this.confirmTransferMerge(); }
    else { this.exportTransferFile(); }
  }
  private cancelTransfer(): void { this.pendingTransfer = undefined; this.transferPreview = undefined; this.transferStale = false; this.previewBase = ''; this.allowGoalReplacement = false; }
  private confirmServiceAddress(): void {
    let next = '';
    try { next = normalizeServiceAddress(this.serviceAddressText); } catch (error) { this.noticeText = error instanceof Error ? error.message : '请输入有效服务地址'; return; }
    if (next === this.serviceBase) { this.activeSection = 'sync'; return; }
    this.getUIContext().showAlertDialog({ title: '更换服务地址？', message: '会退出当前账号并使用新地址的独立菜谱缓存。已保存的餐食、健康和生活记录保留。',
      primaryButton: { value: '继续修改', action: (): void => {} }, secondaryButton: { value: '更换地址', action: (): void => { this.saveServiceAddress(); } } });
  }
  @Builder
  actionFooter() {
    Column({ space: 4 }) {
      if (this.activeSection === 'goals' && this.noticeText.includes('已在其他入口更新')) { Button('重新读取当前目标', { type: ButtonType.Normal }).eControl().fontSize(14).onClick((): void => { this.refreshGoalVersion(); }) }
      Row({ space: 10 }) {
        if (this.activeSection === 'recipe-detail') {
          Button('删除', { type: ButtonType.Normal }).eControl().enabled(!this.busy).fontColor($r('app.color.v4_warning'))
            .constraintSize({ minHeight: 50, minWidth: 80 }).onClick((): void => { this.deleteRecipe(); })
        } else if (['recipe-edit', 'recipe-preview', 'photo-preview'].includes(this.activeSection)) {
          Button(this.activeSection === 'recipe-preview' ? '修改网址' : '取消', { type: ButtonType.Normal }).eControl()
            .constraintSize({ minHeight: 50, minWidth: 80 }).enabled(!this.busy).onClick((): void => { this.goBack(); })
        }
        Button(this.footerLabel(), { type: ButtonType.Normal }).eControl().layoutWeight(1).constraintSize({ minHeight: 50 }).fontSize(16)
          .backgroundColor($r('app.color.v4_primary')).fontColor($r('app.color.v4_on_primary')).enabled(this.footerEnabled()).opacity(this.footerEnabled() ? 1 : 0.4)
          .onClick((): void => { this.footerAction(); })
      }.width('100%')
      if (this.activeSection === 'reminder-form') { Button('取消修改', { type: ButtonType.Normal }).eControl().width('100%').onClick((): void => { this.leaveReminder('reminders'); }) }
      if (this.restoreSheet) {
        Button('先导出当前本机备份', { type: ButtonType.Normal }).eControl().width('100%').fontSize(14).enabled(!this.fileBusy && !this.confirmRestoreOpen).onClick((): void => { this.exportBackup(); })
        Button('取消恢复', { type: ButtonType.Normal }).eControl().width('100%').enabled(!this.fileBusy && !this.confirmRestoreOpen).onClick((): void => { this.clearRestore(); this.activeSection = 'backup'; })
      }
      if (this.activeSection === 'transfer') {
        Button(this.transferPreview ? '取消导入' : '选择迁移文件', { type: ButtonType.Normal }).eControl().width('100%').enabled(!this.fileBusy && !this.savingTransfer)
          .onClick((): void => { if (this.transferPreview || this.transferStale) { this.cancelTransfer(); } else { this.selectTransferFile(); } })
      }
      if (this.activeSection === 'health' && this.healthCandidates.length) { Button('丢弃预览', { type: ButtonType.Normal }).eControl().width('100%').enabled(!this.savingTransfer).onClick((): void => { this.healthCandidates = []; this.chosenHealthConflicts = []; this.healthStale = false; }) }
    }.width('100%').padding({ left: 20, right: 20, top: 10, bottom: 14 }).border({ width: { top: 1 }, color: $r('app.color.v4_rule') })
  }

  build() {
    Column({ space: 0 }) {
      Row({ space: 8 }) {
        Button({ type: ButtonType.Normal }) { Image($r('app.media.v4_back')).width(22).height(22) }
          .eControl().width(44).padding(0).enabled(!this.fileBusy && !this.reminderBusy && !this.healthBusy && !this.savingTransfer && !this.savingServiceAddress).accessibilityText('返回上一页').onClick((): void => { this.goBack(); })
        Text(this.pageTitle()).fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink')).layoutWeight(1)
        if (this.activeSection === 'recipes' && this.signedIn) {
          Button({ type: ButtonType.Normal }) { Image($r('app.media.v4_plus')).width(22).height(22) }
            .eControl().width(44).padding(0).enabled(!this.privateRecipesLoading && !this.busy)
            .accessibilityText('新增菜谱').onClick((): void => { this.beginManualRecipe(); })
        } else if (this.activeSection === 'reminders') {
          Blank().layoutWeight(1)
        }
      }.width('100%').constraintSize({ minHeight: 56 }).padding({ left: 10, right: 20 })

      Scroll() {
        Column({ space: 12 }) {
          if (this.restoreSheet) { this.restorePanel() }
          else if (this.activeSection === 'settings') {
            this.mainSettings()
          } else if (this.activeSection === 'account') {
            this.accountPage()
          } else if (this.activeSection === 'goals') {
            this.goalsPage()
          } else if (this.activeSection === 'about') {
            this.aboutPage()
          } else if (this.activeSection === 'backup') {
            this.backupPage()
          } else if (this.activeSection === 'sync') {
            this.syncPage()
          } else if (this.activeSection === 'service') {
            this.servicePage()
          } else if (this.activeSection === 'health') {
            this.healthSettings()
          } else if (this.activeSection === 'reminders') {
            this.remindersSettings()
          } else if (this.activeSection === 'reminder-form') {
            this.reminderForm()
          } else if (this.activeSection === 'privacy') {
            this.sectionHeading('隐私与数据', '健康、心情、精力、短记、计划、餐食、采购和烹饪进度只保存在本机；个人菜谱与照片保存在你配置的账号服务。导出的备份可能包含私人资料，请妥善保存。')
          } else if (this.activeSection === 'rules') {
            this.sectionHeading('使用规则', '睡眠归入起床日。周回顾从周一开始。完成生活计划与习惯打卡后，可在对应日期撤销。')
          } else if (this.activeSection === 'recipes') {
            this.privateRecipeList()
          } else if (this.activeSection === 'recipe-import') {
            this.sectionHeading('导入菜谱', '确认前只保存为可编辑草稿')
            TextInput({ text: $$this.importUrl, placeholder: '粘贴菜谱链接' }).width('100%').height(46)
              .backgroundColor($r('app.color.v4_surface')).borderRadius(10).padding({ left: 12, right: 12 })
              .onChange((value: string): void => { this.importUrl = value; })
            this.systemRow('手动新增', '也可以自己写下做法', (): void => { this.beginManualRecipe(); })
          } else if (this.activeSection === 'recipe-preview') {
            if (this.draft) { this.importPreview(this.draft) }
          } else if (this.activeSection === 'recipe-edit') {
            this.recipeEditor()
          } else if (this.activeSection === 'recipe-auth') {
            this.statusBlock('请重新登录', '登录原账号后可以继续操作。生活与健康记录仍保存在本机。')
          } else if (this.activeSection === 'recipe-limit') {
            this.statusBlock('菜谱数量已达上限', '每个账号最多保存 500 道。编辑或删除已有菜谱后可以继续添加。')
          } else if (this.activeSection === 'photo-preview') {
            this.privateRecipePhotoView()
          } else if (this.activeSection === 'recipe-detail') {
            this.recipeDetailPage()
          } else if (this.activeSection === 'shopping') {
            this.shoppingPage()
          } else if (this.activeSection === 'transfer') {
            this.transferPage()
          }
          if (['recipe-import', 'recipe-preview', 'photo-preview'].includes(this.activeSection) && this.privateRecipeError) {
            Text(this.privateRecipeError).fontSize(14).lineHeight(22).fontColor($r('app.color.v4_warning')).width('100%')
          }
          if (!this.loaded) {
            Button('重新读取本机资料', { type: ButtonType.Normal }).eControl().width('100%').onClick((): void => { this.reloadLocal(this.activeSection === 'goals' && this.goalDraftDirty()); this.validatePreviews(); })
          }
          if (this.noticeText.length > 0) {
            Text(this.noticeText).width('100%').fontSize(14).lineHeight(24).fontColor(this.noticeText.includes('失败') || this.noticeText.includes('冲突') ? $r('app.color.v4_warning') : $r('app.color.v4_muted'))
          }
        }.width('100%').padding({ left: 20, right: 20, top: 8, bottom: 24 }).alignItems(HorizontalAlign.Start)
      }.layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
      if (this.footerVisible()) { this.actionFooter() }
    }.width('100%').height('100%').backgroundColor($r('app.color.v4_bg'))

  }
}
