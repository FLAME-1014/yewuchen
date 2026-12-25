import { fileIo as fs, picker } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { UIUtils } from '@kit.ArkUI';
import { util } from '@kit.ArkTS';
import { CookingCard, CookingLog, HabitEntry, Journal, LifeReminder, MealPlan, newJournal, readJournal, uniqueId } from '../model/Journal';
import { mergeJournal } from '../model/JournalMerge';
import { journalCsv } from '../model/JournalCsv';
import { bundledRecipes } from './Catalog';
import { CatalogRecipe } from './Recipes';
import { bindListPortions } from '../model/ShoppingList';
import { JOURNAL_V4_FORMAT, JOURNAL_V4_MANIFEST_VERSION, JOURNAL_V4_VERSION, JournalBackupMedia, JournalV4Backup, journalPhotoIds, legacyJournalWithoutPhotos, markRestoredPhotoReferences, parseJournalBackup, recordsForPhoto } from '../model/JournalBackup';
import { discardStagedMealPhoto, installStagedMealPhoto, mealPhotoSha256, newMealPhotoId, stageMealPhoto, storedMealPhotoBytes, validMealPhotoBytes } from './MealPhoto';

// Keep the original path so existing installations reach readJournal's migration.
const NAME = '/daily-journal-v1.json';
// Old pages replace the top-level object but reuse at least one collection from their last read.
const origins = new WeakMap<object, string>();
const generations = new WeakMap<object, number>();
let generation = 0;
const restorePreviews = new WeakMap<object, string>();
const restoreDetails = new WeakMap<object, RestoreComparison>();
const restoreSources = new WeakMap<object, string>();
interface StagedRestoreMedia { photoId: string; mime: string; path: string; }
const restoreMedia = new WeakMap<object, Map<string, StagedRestoreMedia>>();
const MAX_BACKUP_FILE_BYTES: number = 128 * 1024 * 1024;
const MAX_BACKUP_MEDIA_BYTES: number = 64 * 1024 * 1024;

export function restoreComparison(journal: Journal): RestoreComparison {
  return restoreDetails.get(UIUtils.getTarget(journal)) ?? { summary: '', details: '', rows: [], sourceVersion: 3, photosAvailable: 0, photosUnavailable: 0 };
}

export function restorePreviewIsCurrent(folder: string, journal: Journal): boolean {
  const key = UIUtils.getTarget(journal);
  return restorePreviews.has(key) && restorePreviews.get(key) === currentBytes(folder);
}

export function validateRestorePreview(folder: string, journal: Journal): Journal {
  const key = UIUtils.getTarget(journal);
  const source = restoreSources.get(key);
  if (source === undefined || !restorePreviews.has(key)) { throw new Error('备份原文件已不可用，请重新选择'); }
  if (restorePreviews.get(key) !== currentBytes(folder)) { throw new Error('预览后本机资料有更改，请重新刷新比较'); }
  return prepareRestore(folder, source, restoreMedia.get(key));
}

export interface RestoreRow { label: string; before: string; after: string; note: string; reduced: boolean; }
export interface RestoreComparison { summary: string; details: string; rows: RestoreRow[]; sourceVersion: number; photosAvailable: number; photosUnavailable: number; }

function compareRestore(file: Journal, local: Journal | undefined, source: Journal): RestoreComparison {
  const lines: string[] = [];
  const rows: RestoreRow[] = [];
  let smaller = 0;
  let larger = 0;
  let unchanged = 0;
  const pair = (label: string, incoming: number, current: number, supplied: boolean = true,
    resultNote: string = '', unit: string = ''): void => {
    const restored = supplied || !local ? incoming : current;
    const change = restored - current;
    if (supplied && local && !unit) {
      if (change < 0) { smaller++; }
      if (change > 0) { larger++; }
      if (change === 0) { unchanged++; }
    }
    const action = !supplied ? (local ? '旧备份未包含，保留本机' : '旧备份未包含，采用默认值') : !local ? '按备份恢复' :
      change < 0 ? `减少 ${-change}${unit}` : change > 0 ? `增加 ${change}${unit}` : unit ? '不变' : '数量相同，内容仍按备份覆盖';
    lines.push(`${label}　${local ? current + unit : '无法读取'} → ${restored}${unit} · ${action}${resultNote ? '；' + resultNote : ''}`);
    rows.push({ label: label, before: local ? `${current}${unit}` : '无法读取', after: `${restored}${unit}`,
      note: action + (resultNote ? `；${resultNote}` : ''), reduced: !!local && change < 0 });
  };
  for (const kind of ['water', 'sleep', 'sport']) {
    pair(kind === 'water' ? '饮水记录' : kind === 'sleep' ? '睡眠记录' : '运动记录', file.entries.filter((e: HabitEntry): boolean => e.kind === kind).length,
      local?.entries.filter((e: HabitEntry): boolean => e.kind === kind).length ?? 0);
  }
  pair('餐食与做菜进度', file.meals.length, local?.meals.length ?? 0);
  pair('餐食选菜项', file.meals.reduce((n: number, m: MealPlan): number => n + m.selected.length, 0), local?.meals.reduce((n: number, m: MealPlan): number => n + m.selected.length, 0) ?? 0);
  pair('烹饪步骤卡', file.meals.reduce((n: number, m: MealPlan): number => n + m.cards.length, 0), local?.meals.reduce((n: number, m: MealPlan): number => n + m.cards.length, 0) ?? 0);
  pair('采购清单行', file.meals.reduce((n: number, m: MealPlan): number => n + m.items.length, 0), local?.meals.reduce((n: number, m: MealPlan): number => n + m.items.length, 0) ?? 0);
  pair('已买清单行', file.meals.reduce((n: number, m: MealPlan): number => n + m.bought.length, 0), local?.meals.reduce((n: number, m: MealPlan): number => n + m.bought.length, 0) ?? 0);
  pair('烹饪中餐食', file.meals.filter((m: MealPlan): boolean => m.phase === 'cook').length, local?.meals.filter((m: MealPlan): boolean => m.phase === 'cook').length ?? 0);
  pair('已完成餐食', file.meals.filter((m: MealPlan): boolean => m.phase === 'done').length, local?.meals.filter((m: MealPlan): boolean => m.phase === 'done').length ?? 0);
  pair('烹饪步骤进度合计', file.meals.reduce((n: number, m: MealPlan): number => n + m.step, 0), local?.meals.reduce((n: number, m: MealPlan): number => n + m.step, 0) ?? 0);
  pair('收藏', file.favorites.length, local?.favorites.length ?? 0);
  pair('单次计划', file.plans.length, local?.plans.length ?? 0, source.version >= 2);
  pair('本机菜谱', file.local?.recipes.length ?? 0, local?.local?.recipes.length ?? 0, source.version >= 3);
  pair('餐食记录', file.local?.cooking.length ?? 0, local?.local?.cooking.length ?? 0, source.version >= 3);
  pair('重复事项', file.life?.series.length ?? 0, local?.life?.series.length ?? 0, !!source.life);
  pair('习惯打卡与跳过', file.life?.occurrences.length ?? 0, local?.life?.occurrences.length ?? 0, !!source.life);
  pair('每日状态短记', file.life?.states.length ?? 0, local?.life?.states.length ?? 0, !!source.life);
  pair('提醒规则', file.life?.reminders.length ?? 0, local?.life?.reminders.length ?? 0, !!source.life,
    source.life && file.life?.reminders.length ? '清除系统排程、暂缓和本次处理状态' : '');
  const waterSupplied = source.version >= 3;
  const sleepSupplied = waterSupplied && source.local?.sleepGoalMinutes !== undefined;
  const workoutSupplied = waterSupplied && source.local?.workoutGoalMinutes !== undefined;
  const waterCurrent = local?.local?.waterGoalMl || 2000;
  const sleepCurrent = local?.local?.sleepGoalMinutes ?? 480;
  const workoutCurrent = local?.local?.workoutGoalMinutes ?? 30;
  const water = waterSupplied || !local ? file.local?.waterGoalMl || 2000 : waterCurrent;
  const sleep = sleepSupplied || !local ? file.local?.sleepGoalMinutes ?? 480 : sleepCurrent;
  const workout = workoutSupplied || !local ? file.local?.workoutGoalMinutes ?? 30 : workoutCurrent;
  const sameGoals = (water === waterCurrent ? 1 : 0) + (sleep === sleepCurrent ? 1 : 0) + (workout === workoutCurrent ? 1 : 0);
  const counts = !local ? '无法读取本机资料，以下为恢复后的数量。' : smaller + larger > 0 ?
    `恢复后 ${smaller} 类数量减少，${larger} 类数量增加${unchanged ? `；另有 ${unchanged} 类数量相同但内容仍会覆盖` : ''}。` :
    `${unchanged} 类数量不变，内容仍按备份覆盖。`;
  const goalSummary = `${!local ? '恢复后目标' : sameGoals === 3 ? '3 项目标不变' : `${3 - sameGoals} 项目标有变化`}：饮水 ${water / 1000} L、睡眠 ${sleep / 60} 小时、运动 ${workout} 分钟。`;
  const reminder = source.life ? (file.life?.reminders.length ? '提醒恢复后全部暂停，需逐条重新启用。' : '备份没有提醒规则，恢复后无提醒。') :
    local ? '旧备份未包含提醒，保留本机启停状态。' : '旧备份未包含提醒，恢复后无提醒。';
  if (local?.life) {
    const enabled = local.life.reminders.filter((rule: LifeReminder): boolean => rule.enabled).length;
    const total = local.life.reminders.length;
    const supplied = !!source.life;
    const restored = supplied ? (file.life?.reminders.filter((rule: LifeReminder): boolean => rule.enabled).length ?? 0) : enabled;
    const action = supplied ? '备份提供提醒，恢复后全部暂停' : '备份未提供提醒，保留本机设置';
    rows.push({ label: '提醒启用状态', before: `${total} 项规则，${enabled} 条启用`, after: `${supplied ? file.life?.reminders.length ?? 0 : total} 项规则，${restored} 条启用`, note: action, reduced: supplied && enabled > restored });
    lines.push(`提醒启用状态　${total} 项规则，${enabled} 条启用 → ${supplied ? file.life?.reminders.length ?? 0 : total} 项规则，${restored} 条启用 · ${action}`);
  }
  pair('饮水目标', water / 1000, waterCurrent / 1000, waterSupplied, '', ' L');
  pair('睡眠目标', sleep / 60, sleepCurrent / 60, sleepSupplied, '', ' 小时');
  pair('运动目标', workout, workoutCurrent, workoutSupplied, '', ' 分钟');
  lines.push('备份提供的数据会逐类覆盖，不合并记录。账号与服务地址保留，恢复后不可撤销。');
  return { summary: `${counts}\n${goalSummary}\n${reminder}`, details: lines.join('\n'), rows: rows, sourceVersion: source.version,
    photosAvailable: 0, photosUnavailable: 0 };
}

// Rebuild from the selected file's original bytes, so legacy omissions use the latest local values.
function prepareRestore(folder: string, text: string,
  staged: Map<string, StagedRestoreMedia> = new Map<string, StagedRestoreMedia>()): Journal {
  const parsed = parseJournalBackup(text);
  const journal = parsed.journal;
  const source = parsed.v4?.journal ?? JSON.parse(text) as Journal;
  const current = currentBytes(folder);
  let local: Journal | undefined = undefined;
  try { local = current ? readJournal(current) : newJournal(); } catch { /* Valid backup recovery remains available. */ }
  for (const rule of journal.life?.reminders ?? []) {
    rule.enabled = false; rule.preferSystem = false; rule.systemReminderId = undefined;
    rule.snoozeUntil = undefined; rule.handledDay = undefined;
  }
  const comparison = compareRestore(journal, local, source);
  comparison.sourceVersion = parsed.sourceVersion;
  if (parsed.v4) {
    const available = new Map<string, string>();
    const placeholders = new Map<string, string>();
    for (const pair of staged.entries()) {
      if (pair[1].path) { available.set(pair[0], pair[1].photoId); }
      else { placeholders.set(pair[0], pair[1].photoId); }
    }
    const unavailable = markRestoredPhotoReferences(journal, available, placeholders);
    const availableCount = available.size;
    comparison.photosAvailable = availableCount; comparison.photosUnavailable = unavailable;
    comparison.summary += `\n餐次照片：可恢复 ${availableCount} 张；${unavailable} 张缺失或损坏，餐次和每日状态仍会保留。`;
    comparison.rows.push({ label: '餐次照片', before: `${parsed.v4.manifest.media.length} 个附件条目`,
      after: `${availableCount} 张可恢复`, note: `${unavailable} 张缺失或损坏，可在对应餐次重新选择照片`, reduced: unavailable > 0 });
  }
  restoreDetails.set(journal, comparison);
  if (local) {
    if (source.version < 2) { journal.plans = local.plans; }
    if (source.version < 3) { journal.local = local.local; }
    else if (journal.local) {
      if (source.local?.sleepGoalMinutes === undefined) { journal.local.sleepGoalMinutes = local.local?.sleepGoalMinutes ?? 480; }
      if (source.local?.workoutGoalMinutes === undefined) { journal.local.workoutGoalMinutes = local.local?.workoutGoalMinutes ?? 30; }
    }
    if (!source.life) { journal.life = local.life; }
  }
  restorePreviews.set(journal, current);
  restoreSources.set(journal, text);
  if (parsed.v4) { restoreMedia.set(journal, staged); }
  return journal;
}

export function refreshRestorePreview(folder: string, journal: Journal): Journal {
  const key = UIUtils.getTarget(journal);
  const source = restoreSources.get(key);
  if (source === undefined) { throw new Error('备份原文件已不可用，请重新选择'); }
  return prepareRestore(folder, source, restoreMedia.get(key));
}

function currentBytes(folder: string): string {
  return fs.accessSync(folder + NAME) ? fs.readTextSync(folder + NAME) : '';
}

function writeText(fd: number, text: string): void {
  const bytes = util.TextEncoder.create('utf-8').encodeInto(text);
  const count = fs.writeSync(fd, bytes.buffer);
  if (count !== bytes.byteLength) { throw new Error('文件写入不完整'); }
}

function remember(journal: Journal): void {
  const snapshot = JSON.stringify(journal);
  for (const key of originKeys(journal)) { origins.set(key, snapshot); generations.set(key, generation); }
  for (const meal of journal.meals) {
    if (meal.selections !== undefined) { bindListPortions(meal.items, meal.selections); }
  }
}

function originKeys(journal: Journal): object[] {
  return [UIUtils.getTarget(journal), UIUtils.getTarget(journal.entries), UIUtils.getTarget(journal.meals),
    UIUtils.getTarget(journal.plans), UIUtils.getTarget(journal.favorites)];
}

function readCurrent(folder: string): Journal {
  const filename = folder + NAME;
  return fs.accessSync(filename) ? readJournal(fs.readTextSync(filename)) : newJournal();
}
export function loadJournal(folder: string): Journal {
  const journal = readCurrent(folder);
  remember(journal);
  return journal;
}

export function preserveMealRecipeSnapshots(folder: string, catalog: CatalogRecipe[]): Journal {
  const journal = loadJournal(folder);
  let changed = false;
  for (const meal of journal.meals) {
    if (!meal.selected.length) { continue; }
    const snapshots = (meal.recipeSnapshots ?? []).slice();
    for (const id of meal.selected) {
      if (snapshots.some((recipe: CatalogRecipe): boolean => recipe.id === id)) { continue; }
      const recipe = catalog.find((item: CatalogRecipe): boolean => item.id === id) ??
        journal.local?.recipes.find((item: CatalogRecipe): boolean => item.id === id);
      if (!recipe) { continue; }
      const card = meal.cards.find((item: CookingCard): boolean => item.id === id);
      const frozen = JSON.parse(JSON.stringify(recipe)) as CatalogRecipe;
      if (card) { frozen.name = card.name; frozen.steps = card.steps.slice(); }
      snapshots.push(frozen);
      changed = true;
    }
    if (snapshots.length) { meal.recipeSnapshots = snapshots; }
  }
  if (!changed) { return journal; }
  saveJournal(folder, journal);
  return loadJournal(folder);
}

export function saveJournal(folder: string, journal: Journal): void {
  const filename = folder + NAME;
  const restoring = restorePreviews.has(UIUtils.getTarget(journal));
  if (restoring && restorePreviews.get(UIUtils.getTarget(journal)) !== currentBytes(folder)) {
    throw new Error('预览后本机资料有更改，请重新选择备份');
  }
  let result = journal;
  if (!restoring) {
    const latest = readCurrent(folder);
    let origin: string | undefined = undefined;
    for (const key of originKeys(journal)) {
      origin = origins.get(key);
      if (origin !== undefined) {
        if (generations.get(key) !== generation) { throw new Error('本机资料已恢复，请重新读取后保存'); }
        break;
      }
    }
    if (origin === undefined && fs.accessSync(filename)) { throw new Error('请先重新读取本地资料再保存'); }
    result = mergeJournal(origin === undefined ? newJournal() : readJournal(origin), journal, latest);
  }
  if (restoring) {
    const media = restoreMedia.get(UIUtils.getTarget(journal));
    const reserved = journalPhotoIds(result);
    let failedCopies = 0;
    for (const item of media?.values() ?? []) {
      if (!item.path) { continue; }
      try {
        const installedId = installStagedMealPhoto(folder, item.photoId, item.mime, item.path, reserved);
        if (installedId !== item.photoId) {
          for (const row of recordsForPhoto(result, item.photoId)) { row.photoId = installedId; }
        }
      } catch {
        failedCopies++;
        for (const row of result.local?.cooking ?? []) { if (row.photoId === item.photoId) { row.photoUnavailable = true; } }
      }
    }
    const comparison = restoreDetails.get(UIUtils.getTarget(journal));
    if (comparison && failedCopies) {
      comparison.photosAvailable = Math.max(0, comparison.photosAvailable - failedCopies);
      comparison.photosUnavailable += failedCopies;
      comparison.summary += `\n${failedCopies} 张照片落盘失败，餐次和每日状态已保留，可重新选择附件。`;
    }
  }
  const snapshot = JSON.stringify(readJournal(JSON.stringify(result)));
  const file = fs.openSync(filename+'.tmp',fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try {
    writeText(file.fd, snapshot);
    fs.fsyncSync(file.fd);
  } finally { fs.closeSync(file); }
  fs.renameSync(filename+'.tmp',filename);
  if (restoring) { generation++; }
  restorePreviews.delete(UIUtils.getTarget(journal));
  journal.version = 3;
  journal.entries = result.entries;
  journal.meals = result.meals;
  journal.favorites = result.favorites;
  journal.plans = result.plans;
  journal.local = result.local;
  journal.life = result.life;
  remember(journal);
  if (restoring) { discardJournalRestoreMedia(undefined, journal); restoreMedia.delete(UIUtils.getTarget(journal)); }
}

export function discardJournalRestoreMedia(context: common.UIAbilityContext | undefined, journal: Journal | undefined): void {
  if (!journal) { return; }
  const media = restoreMedia.get(UIUtils.getTarget(journal));
  if (!media) { return; }
  for (const item of media.values()) {
    if (!item.path) { continue; }
    if (context) { discardStagedMealPhoto(context, item.path); }
    else { try { if (fs.accessSync(item.path)) { fs.unlinkSync(item.path); } } catch {} }
  }
}
// All local form/card actions can read, change and save in a single synchronous transaction.
export function updateJournal(folder: string, edit: (journal: Journal) => void): Journal {
  const journal = loadJournal(folder);
  edit(journal);
  saveJournal(folder, journal);
  return journal;
}

async function writeBackupDocument(context: common.UIAbilityContext, suggestedName: string, text: string): Promise<boolean> {
  const document = new picker.DocumentViewPicker(context);
  const result = await document.save({ newFileNames: [suggestedName] });
  if (!result.length) { return false; }
  let out: fs.File | undefined = undefined;
  try {
    out = fs.openSync(result[0], fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
    writeText(out.fd, text); fs.fsyncSync(out.fd);
    if (fs.statSync(out.fd).size !== util.TextEncoder.create('utf-8').encodeInto(text).byteLength) { throw new Error('备份文件写入不完整'); }
    fs.closeSync(out); out = undefined;
  } catch (error) {
    if (out) { try { fs.closeSync(out); } catch {} }
    throw new Error(error instanceof Error ? error.message : '备份写入失败');
  }
  return true;
}

export async function exportJournal(context: common.UIAbilityContext, journal: Journal, suggestedName: string = '贪狼化忌备份.json'): Promise<boolean> {
  const data = fs.accessSync(context.filesDir + NAME) ? readCurrent(context.filesDir) : readJournal(JSON.stringify(journal));
  return writeBackupDocument(context, suggestedName, JSON.stringify(legacyJournalWithoutPhotos(data)));
}

export interface JournalV4ExportResult { saved: boolean; photosUnavailable: number; }
export async function exportJournalV4(context: common.UIAbilityContext, journal: Journal): Promise<JournalV4ExportResult> {
  const data = fs.accessSync(context.filesDir + NAME) ? readCurrent(context.filesDir) : readJournal(JSON.stringify(journal));
  const ids = journalPhotoIds(data);
  const media: JournalBackupMedia[] = [];
  let includedBytes = 0;
  let photosUnavailable = 0;
  const base64 = new util.Base64Helper();
  for (const photoId of ids) {
    const rows = recordsForPhoto(data, photoId);
    const mime = rows[0]?.photoMime ?? '';
    const item: JournalBackupMedia = { photoId: photoId, recordIds: rows.map((row: CookingLog): string => row.id), mime: mime,
      byteLength: 0, sha256: '0'.repeat(64), included: false, unavailableReason: '' };
    try {
      if (rows.some((row: CookingLog): boolean => row.photoUnavailable === true || row.photoMime !== mime)) {
        throw new Error('餐次照片引用不可用');
      }
      const bytes = storedMealPhotoBytes(context.filesDir, photoId, mime);
      if (!await validMealPhotoBytes(bytes, mime)) { throw new Error('餐次照片无法解码'); }
      const sha = await mealPhotoSha256(bytes);
      if (includedBytes + bytes.byteLength > MAX_BACKUP_MEDIA_BYTES) {
        item.byteLength = bytes.byteLength; item.sha256 = sha; item.unavailableReason = '超出 v4 媒体包容量'; photosUnavailable++;
      } else {
        item.byteLength = bytes.byteLength; item.sha256 = sha; item.included = true;
        item.data = base64.encodeToStringSync(bytes, util.Type.BASIC); includedBytes += bytes.byteLength;
      }
    } catch {
      item.unavailableReason = '本机照片缺失或损坏'; photosUnavailable++;
    }
    media.push(item);
  }
  const backup: JournalV4Backup = { format: JOURNAL_V4_FORMAT, packageVersion: JOURNAL_V4_VERSION, journal: data,
    manifest: { schemaVersion: JOURNAL_V4_MANIFEST_VERSION, media: media } };
  const saved = await writeBackupDocument(context, '贪狼化忌备份-v4.json', JSON.stringify(backup));
  return { saved: saved, photosUnavailable: photosUnavailable };
}
export async function exportCsv(context: common.UIAbilityContext): Promise<boolean> {
  const result = await new picker.DocumentViewPicker(context).save({ newFileNames: ['一人食记录.csv'] });
  if (!result.length) { return false; }
  const text = journalCsv(readCurrent(context.filesDir), bundledRecipes(context.resourceManager));
  const out = fs.openSync(result[0], fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try { writeText(out.fd, text); } finally { fs.closeSync(out); }
  return true;
}

async function stageBackupMedia(context: common.UIAbilityContext, text: string): Promise<Map<string, StagedRestoreMedia>> {
  const parsed = parseJournalBackup(text);
  const staged = new Map<string, StagedRestoreMedia>();
  if (!parsed.v4) { return staged; }
  const reserved = journalPhotoIds(parsed.journal);
  let stagedBytes = 0;
  const decoder = new util.Base64Helper();
  for (const item of parsed.v4.manifest.media) {
    if (!item.included || item.data === undefined || stagedBytes + item.byteLength > MAX_BACKUP_MEDIA_BYTES) { continue; }
    try {
      const bytes = decoder.decodeSync(item.data, util.Type.BASIC);
      if (bytes.byteLength !== item.byteLength || await mealPhotoSha256(bytes) !== item.sha256 ||
        !await validMealPhotoBytes(bytes, item.mime)) { continue; }
      const localId = newMealPhotoId(context.filesDir, reserved, context.cacheDir);
      const path = stageMealPhoto(context, localId, item.mime, bytes);
      staged.set(item.photoId, { photoId: localId, mime: item.mime, path: path });
      stagedBytes += bytes.byteLength;
    } catch { /* Keep the meal/state data and mark only this photo unavailable in the preview. */ }
  }
  // A missing attachment is a placeholder, never a reference to an existing local file.
  for (const item of parsed.v4.manifest.media) {
    if (staged.has(item.photoId)) { continue; }
    try {
      const placeholder = newMealPhotoId(context.filesDir, reserved, context.cacheDir);
      staged.set(item.photoId, { photoId: placeholder, mime: item.mime, path: '' });
    } catch { /* Still unavailable: the source ID is metadata only if allocation fails. */ }
  }
  return staged;
}

export async function chooseJournal(context: common.UIAbilityContext): Promise<Journal | undefined> {
  const result = await new picker.DocumentViewPicker(context).select({ maxSelectNumber: 1, fileSuffixFilters: ['.json'] });
  if (!result.length) { return undefined; }
  const temp = context.cacheDir+'/restore-'+uniqueId()+'.json';
  let staged: Map<string, StagedRestoreMedia> | undefined = undefined;
  const file = fs.openSync(result[0],fs.OpenMode.READ_ONLY);
  try {
    const size = fs.statSync(file.fd).size;
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_BACKUP_FILE_BYTES) { throw new Error('备份文件为空或超过 128 MiB'); }
    fs.copyFileSync(file.fd,temp);
  } finally { fs.closeSync(file); }
  try {
    const text = fs.readTextSync(temp);
    staged = await stageBackupMedia(context, text);
    return prepareRestore(context.filesDir, text, staged);
  } catch (error) {
    for (const item of staged?.values() ?? []) { discardStagedMealPhoto(context, item.path); }
    throw new Error(error instanceof Error ? error.message : '备份解析失败');
  } finally { if (fs.accessSync(temp)) { fs.unlinkSync(temp); } }
}
