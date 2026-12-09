import { fileIo as fs, picker } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { UIUtils } from '@kit.ArkUI';
import { util } from '@kit.ArkTS';
import { HabitEntry, Journal, MealPlan, newJournal, readJournal, uniqueId } from '../model/Journal';
import { mergeJournal } from '../model/JournalMerge';
import { journalCsv } from '../model/JournalCsv';
import { bundledRecipes } from './Catalog';
import { bindListPortions } from '../model/ShoppingList';

// Keep the original path so existing installations reach readJournal's migration.
const NAME = '/daily-journal-v1.json';
// Old pages replace the top-level object but reuse at least one collection from their last read.
const origins = new WeakMap<object, string>();
const generations = new WeakMap<object, number>();
let generation = 0;
const restorePreviews = new WeakMap<object, string>();
const restoreDetails = new WeakMap<object, string>();

export function restoreComparison(journal: Journal): string {
  return restoreDetails.get(UIUtils.getTarget(journal)) ?? '';
}

export function restorePreviewIsCurrent(folder: string, journal: Journal): boolean {
  const key = UIUtils.getTarget(journal);
  return restorePreviews.has(key) && restorePreviews.get(key) === currentBytes(folder);
}

function compareRestore(file: Journal, local: Journal | undefined, source: Journal): string {
  const lines: string[] = ['备份文件 → 当前本机'];
  const pair = (label: string, incoming: number, current: number, supplied: boolean = true, resultNote: string = ''): void => {
    const restored = supplied || !local ? incoming : current;
    const action = supplied ? '用备份覆盖此类本机数据' : local ? '旧备份未包含，保留此类本机数据' : '旧备份未包含，本机无法读取，采用默认值';
    lines.push(`${label}　${supplied ? incoming : '未包含'} → ${local ? current : '无法读取'}\n恢复后 ${restored}；${action}${resultNote ? '，' + resultNote : ''}。`);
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
  pair('做菜打卡', file.local?.cooking.length ?? 0, local?.local?.cooking.length ?? 0, source.version >= 3);
  pair('重复事项', file.life?.series.length ?? 0, local?.life?.series.length ?? 0, !!source.life);
  pair('习惯打卡与跳过', file.life?.occurrences.length ?? 0, local?.life?.occurrences.length ?? 0, !!source.life);
  pair('每日状态短记', file.life?.states.length ?? 0, local?.life?.states.length ?? 0, !!source.life);
  pair('提醒规则', file.life?.reminders.length ?? 0, local?.life?.reminders.length ?? 0, !!source.life,
    source.life ? '全部暂停并清除系统排程、稍后和本次处理状态，需逐条重新启用' : local ? '保持本机启停与排程状态' : '无提醒规则');
  pair('饮水目标（mL）', file.local?.waterGoalMl || 2000, local?.local?.waterGoalMl || 2000, source.version >= 3);
  pair('睡眠目标（分钟）', file.local?.sleepGoalMinutes ?? 480, local?.local?.sleepGoalMinutes ?? 480, source.version >= 3 && source.local?.sleepGoalMinutes !== undefined);
  pair('运动目标（分钟）', file.local?.workoutGoalMinutes ?? 30, local?.local?.workoutGoalMinutes ?? 30, source.version >= 3 && source.local?.workoutGoalMinutes !== undefined);
  lines.push('以上类别逐类覆盖或保留，不合并记录；覆盖会移除该类仅存在于本机的数据。账号与服务地址保留，恢复后不可撤销，请先导出当前本机备份。');
  return lines.join('\n');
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
}
// All local form/card actions can read, change and save in a single synchronous transaction.
export function updateJournal(folder: string, edit: (journal: Journal) => void): Journal {
  const journal = loadJournal(folder);
  edit(journal);
  saveJournal(folder, journal);
  return journal;
}

export async function exportJournal(context: common.UIAbilityContext, journal: Journal, suggestedName: string = '贪狼化忌备份.json'): Promise<boolean> {
  const document = new picker.DocumentViewPicker(context);
  const result = await document.save({ newFileNames: [suggestedName] });
  if (!result.length) { return false; }
  const data = fs.accessSync(context.filesDir + NAME) ? readCurrent(context.filesDir) : readJournal(JSON.stringify(journal));
  const out = fs.openSync(result[0],fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try { writeText(out.fd, JSON.stringify(data)); } finally { fs.closeSync(out); }
  return true;
}
export async function exportCsv(context: common.UIAbilityContext): Promise<boolean> {
  const result = await new picker.DocumentViewPicker(context).save({ newFileNames: ['一人食记录.csv'] });
  if (!result.length) { return false; }
  const text = journalCsv(readCurrent(context.filesDir), bundledRecipes(context.resourceManager));
  const out = fs.openSync(result[0], fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try { writeText(out.fd, text); } finally { fs.closeSync(out); }
  return true;
}
export async function chooseJournal(context: common.UIAbilityContext): Promise<Journal | undefined> {
  const result = await new picker.DocumentViewPicker(context).select({ maxSelectNumber: 1, fileSuffixFilters: ['.json'] });
  if (!result.length) { return undefined; }
  const temp = context.cacheDir+'/restore-'+uniqueId()+'.json';
  const file = fs.openSync(result[0],fs.OpenMode.READ_ONLY);
  try { fs.copyFileSync(file.fd,temp); } finally { fs.closeSync(file); }
  try {
    const text = fs.readTextSync(temp);
    const journal = readJournal(text);
    const source = JSON.parse(text) as Journal;
    const current = currentBytes(context.filesDir);
    let local: Journal | undefined = undefined;
    try { local = current ? readJournal(current) : newJournal(); } catch { /* Keep recovery available for unreadable journals. */ }
    for (const rule of journal.life?.reminders ?? []) {
      rule.enabled = false; rule.systemReminderId = undefined; rule.snoozeUntil = undefined; rule.handledDay = undefined;
    }
    restoreDetails.set(journal, compareRestore(journal, local, source));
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
    return journal;
  } finally { fs.unlinkSync(temp); }
}
