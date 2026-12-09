import { fileIo as fs, picker } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { UIUtils } from '@kit.ArkUI';
import { util } from '@kit.ArkTS';
import { Journal, newJournal, readJournal, uniqueId } from '../model/Journal';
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
    const journal = readJournal(fs.readTextSync(temp));
    for (const rule of journal.life?.reminders ?? []) {
      rule.enabled = false; rule.systemReminderId = undefined; rule.snoozeUntil = undefined; rule.handledDay = undefined;
    }
    restorePreviews.set(journal, currentBytes(context.filesDir));
    return journal;
  } finally { fs.unlinkSync(temp); }
}
