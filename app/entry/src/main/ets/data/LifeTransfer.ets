import { common } from '@kit.AbilityKit';
import { fileIo as fs, picker } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { DailyState, HabitOccurrence, HabitSeries, HabitEntry, LifeJournalData, Journal, WeekPlan, emptyLife, seriesIncludesDay, validDay } from '../model/Journal';

interface TransferGoals { waterMl: number; sleepMinutes: number; workoutMinutes: number; }
interface TransferOccurrence { seriesId: string; day: string; status: string; }
interface MergeRows<T> { rows: T[]; added: number; duplicates: number; conflicts: number; }

export interface LifeTransferData {
  goals?: TransferGoals;
  health?: HabitEntry[];
  plans?: WeekPlan[];
  series?: HabitSeries[];
  occurrences?: TransferOccurrence[];
  states?: LifeTransferState[];
}

export interface LifeTransferState { day: string; mood: number | null; energy: number | null; note: string; }

export interface LifeTransferDocument { kind: string; version: number; data: LifeTransferData; }

export interface LifeTransferCategories {
  goals: boolean;
  health: boolean;
  plans: boolean;
  series: boolean;
  states: boolean;
}

export interface LifeTransferPreview {
  journal: Journal;
  added: number;
  duplicates: number;
  conflicts: number;
  conflictDays: string[];
}

function isObject(value: Object): boolean { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function hasOnlyKeys(value: Object, allowed: string[]): boolean {
  return Object.keys(value).every((key: string): boolean => allowed.includes(key));
}
function text(value: string): boolean { return typeof value === 'string' && value.trim().length > 0; }
function integer(value: number, min: number, max: number): boolean { return Number.isInteger(value) && value >= min && value <= max; }
function validGoals(value: TransferGoals): boolean {
  return !!value && hasOnlyKeys(value, ['waterMl', 'sleepMinutes', 'workoutMinutes']) &&
    integer(value.waterMl, 500, 5000) && value.waterMl % 250 === 0 &&
    integer(value.sleepMinutes, 240, 720) && value.sleepMinutes % 30 === 0 &&
    integer(value.workoutMinutes, 10, 120) && value.workoutMinutes % 5 === 0;
}
function validHealth(value: HabitEntry[]): boolean {
  return Array.isArray(value) && value.every((row: HabitEntry): boolean => {
    if (!row || !hasOnlyKeys(row, ['id', 'kind', 'day', 'amount', 'label', 'start', 'end', 'zoneId', 'source', 'sourceId']) ||
      !text(row.id) || !validDay(row.day) || !integer(row.amount, 1, 1000000) || typeof row.label !== 'string' ||
      typeof row.start !== 'string' || typeof row.end !== 'string' || ((row.source === undefined) !== (row.sourceId === undefined)) ||
      (row.zoneId !== undefined && !text(row.zoneId)) || (row.source !== undefined && (!text(row.source) || !text(row.sourceId ?? '')))) { return false; }
    if (row.kind === 'water') { return row.amount <= 2000 && row.label === '' && row.start === '' && row.end === ''; }
    if (row.kind === 'workout') { return row.amount <= 300 && text(row.label) && row.start === '' && row.end === ''; }
    if (row.kind === 'sleep') {
      return row.amount >= 30 && row.amount <= 840 && row.label === '' && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.start) &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(row.end) && row.start !== row.end;
    }
    return false;
  });
}
function validPlans(value: WeekPlan[]): boolean {
  return Array.isArray(value) && value.every((row: WeekPlan): boolean => !!row && hasOnlyKeys(row, ['id', 'day', 'title', 'done']) &&
    text(row.id) && validDay(row.day) && text(row.title) && typeof row.done === 'boolean');
}
function validSeries(value: HabitSeries[]): boolean {
  return Array.isArray(value) && value.every((row: HabitSeries): boolean => !!row && hasOnlyKeys(row, ['id', 'title', 'kind', 'startDay', 'endDay', 'weekdays']) &&
    text(row.id) && text(row.title) && (row.kind === 'plan' || row.kind === 'habit') && validDay(row.startDay) &&
    (row.endDay === '' || (validDay(row.endDay) && row.endDay >= row.startDay)) && Array.isArray(row.weekdays) && row.weekdays.length > 0 &&
    new Set<number>(row.weekdays).size === row.weekdays.length && row.weekdays.every((day: number): boolean => integer(day, 1, 7)));
}
function validOccurrences(value: TransferOccurrence[]): boolean {
  return Array.isArray(value) && value.every((row: TransferOccurrence): boolean => !!row && hasOnlyKeys(row, ['seriesId', 'day', 'status']) &&
    text(row.seriesId) && validDay(row.day) && (row.status === 'done' || row.status === 'skipped'));
}
function validStates(value: LifeTransferState[]): boolean {
  return Array.isArray(value) && value.every((row: LifeTransferState): boolean => !!row && hasOnlyKeys(row, ['day', 'mood', 'energy', 'note']) &&
    validDay(row.day) && (row.mood === null || integer(row.mood, 1, 5)) &&
    (row.energy === null || integer(row.energy, 1, 5)) && typeof row.note === 'string' &&
    (row.mood !== null || row.energy !== null || row.note.trim().length > 0));
}

export function validateLifeTransfer(textValue: string): LifeTransferDocument {
  const parsed = JSON.parse(textValue) as LifeTransferDocument;
  if (!isObject(parsed) || !hasOnlyKeys(parsed, ['kind', 'version', 'data']) || parsed.kind !== 'yewuchen-life-transfer' ||
    parsed.version !== 1 || !isObject(parsed.data) || !hasOnlyKeys(parsed.data, ['goals', 'health', 'plans', 'series', 'occurrences', 'states']) ||
    Object.keys(parsed.data).length === 0) { throw new Error('文件类型或版本不受支持'); }
  const data = parsed.data;
  if ((data.goals !== undefined && !validGoals(data.goals)) || (data.health !== undefined && !validHealth(data.health)) ||
    (data.plans !== undefined && !validPlans(data.plans)) || (data.series !== undefined && !validSeries(data.series)) ||
    (data.occurrences !== undefined && !validOccurrences(data.occurrences)) ||
    (data.states !== undefined && !validStates(data.states)) || ((data.series === undefined) !== (data.occurrences === undefined))) {
    throw new Error('文件字段无效或循环计划与发生记录不完整');
  }
  const seriesById = new Map<string, HabitSeries>();
  for (const series of data.series ?? []) {
    if (seriesById.has(series.id)) { throw new Error('文件中系列 ID 重复，无法确定发生记录所属系列'); }
    seriesById.set(series.id, series);
  }
  const occurrenceIds = new Set<string>();
  for (const occurrence of data.occurrences ?? []) {
    const series = seriesById.get(occurrence.seriesId);
    if (!series) { throw new Error('发生记录引用了不存在的系列'); }
    if (!seriesIncludesDay(series, occurrence.day)) {
      throw new Error(`「${series.title}」的 ${occurrence.day} 不在系列有效日期或重复星期内`);
    }
    const key = `${series.id}:${occurrence.day}`;
    if (occurrenceIds.has(key)) { throw new Error(`「${series.title}」在 ${occurrence.day} 有重复的发生记录`); }
    occurrenceIds.add(key);
  }
  return parsed;
}

export function makeLifeTransfer(journal: Journal, selected: LifeTransferCategories): LifeTransferDocument {
  const data: LifeTransferData = {};
  if (selected.goals) {
    const local = journal.local;
    data.goals = { waterMl: local?.waterGoalMl || 2000, sleepMinutes: local?.sleepGoalMinutes ?? 480,
      workoutMinutes: local?.workoutGoalMinutes ?? 30 };
  }
  if (selected.health) {
    data.health = journal.entries.filter((entry: HabitEntry): boolean => entry.kind === 'water' || entry.kind === 'sleep' || entry.kind === 'sport')
      .map((entry: HabitEntry): HabitEntry => ({ id: entry.id, kind: entry.kind === 'sport' ? 'workout' : entry.kind,
        day: entry.day, amount: entry.amount, label: entry.label, start: entry.start, end: entry.end,
        zoneId: entry.zoneId, source: entry.source, sourceId: entry.sourceId }));
    const invalid = data.health.filter((row: HabitEntry): boolean => !validHealth([row])).length;
    if (invalid) { throw new Error(`健康记录中有 ${invalid} 条超出 v1 的时长、用量或字段范围，请使用完整本机备份保存这些记录`); }
  }
  if (selected.plans) { data.plans = journal.plans.map((row: WeekPlan): WeekPlan => ({ id: row.id, day: row.day, title: row.title, done: row.done })); }
  if (selected.series) {
    data.series = (journal.life?.series ?? []).map((row: HabitSeries): HabitSeries => ({ id: row.id, title: row.title, kind: row.kind,
      startDay: row.startDay, endDay: row.endDay, weekdays: row.weekdays }));
    data.occurrences = (journal.life?.occurrences ?? []).map((row: HabitOccurrence): TransferOccurrence => ({ seriesId: row.seriesId, day: row.day, status: row.status }));
  }
  if (selected.states) {
    data.states = (journal.life?.states ?? []).map((row: DailyState): LifeTransferState => ({ day: row.day,
      mood: row.mood, energy: row.energy, note: row.note }));
  }
  if (!Object.keys(data).length) { throw new Error('至少选择一类要导出的资料'); }
  const document: LifeTransferDocument = { kind: 'yewuchen-life-transfer', version: 1, data: data };
  if (data.goals && !validGoals(data.goals)) { throw new Error('本机目标超出迁移 v1 的取值范围，请先调整目标或使用完整备份'); }
  return validateLifeTransfer(JSON.stringify(document));
}

function sameRow(left: Object, right: Object): boolean {
  const keys = Object.keys(left).concat(Object.keys(right)).sort();
  return JSON.stringify(left, keys) === JSON.stringify(right, keys);
}
function countMerge<T extends Object>(incoming: T[], current: T[], keyOf: (row: T) => string): MergeRows<T> {
  const rows = current.slice();
  let added = 0;
  let duplicates = 0;
  let conflicts = 0;
  for (const row of incoming) {
    const key = keyOf(row);
    const prior = rows.find((item: T): boolean => keyOf(item) === key);
    if (!prior) { rows.push(row); added++; }
    else if (sameRow(prior, row)) { duplicates++; }
    else { conflicts++; }
  }
  return { rows: rows, added: added, duplicates: duplicates, conflicts: conflicts };
}

export function previewLifeTransfer(current: Journal, document: LifeTransferDocument, selected: LifeTransferCategories): LifeTransferPreview {
  const data = document.data;
  const next: Journal = { version: current.version, entries: current.entries, meals: current.meals, favorites: current.favorites,
    plans: current.plans, local: current.local, life: current.life };
  let added = 0;
  let duplicates = 0;
  let conflicts = 0;
  const conflictDays: string[] = [];
  if (selected.goals && data.goals) {
    next.local = { recipes: current.local?.recipes ?? [], cooking: current.local?.cooking ?? [], waterGoalMl: data.goals.waterMl,
      sleepGoalMinutes: data.goals.sleepMinutes, workoutGoalMinutes: data.goals.workoutMinutes };
  }
  if (selected.health && data.health) {
    const entries: HabitEntry[] = data.health.map((row: HabitEntry): HabitEntry => ({ id: row.id, kind: row.kind === 'workout' ? 'sport' : row.kind,
      day: row.day, amount: row.amount, label: row.label, start: row.start, end: row.end,
      zoneId: row.zoneId, source: row.source, sourceId: row.sourceId }));
    next.entries = current.entries.slice();
    for (const row of entries) {
      const prior = next.entries.find((item: HabitEntry): boolean => item.id === row.id);
      const source = next.entries.find((item: HabitEntry): boolean => row.source !== undefined && item.source === row.source && item.sourceId === row.sourceId);
      if (prior) { if (sameRow(prior, row)) { duplicates++; } else { conflicts++; conflictDays.push(row.day); } }
      else if (source) { duplicates++; }
      else if (row.kind === 'sleep' && next.entries.some((item: HabitEntry): boolean => item.kind === 'sleep' && item.day === row.day)) {
        conflicts++; conflictDays.push(row.day);
      } else { next.entries.push(row); added++; }
    }
  }
  if (selected.plans && data.plans) {
    const result = countMerge(data.plans, current.plans, (row: WeekPlan): string => row.id);
    next.plans = result.rows;
    added += result.added; duplicates += result.duplicates; conflicts += result.conflicts;
  }
  const oldLife = current.life ?? emptyLife();
  const life: LifeJournalData = { series: oldLife.series, occurrences: oldLife.occurrences, states: oldLife.states, reminders: oldLife.reminders };
  if (selected.series && data.series && data.occurrences) {
    const seriesResult = countMerge(data.series, life.series, (row: HabitSeries): string => row.id);
    life.series = seriesResult.rows;
    const rejected = data.series.filter((incoming: HabitSeries): boolean => oldLife.series.some((old: HabitSeries): boolean =>
      old.id === incoming.id && !sameRow(old, incoming))).map((item: HabitSeries): string => item.id);
    const accepted = data.occurrences.filter((row: TransferOccurrence): boolean => !rejected.includes(row.seriesId));
    conflicts += data.occurrences.length - accepted.length;
    const occurrenceRows: HabitOccurrence[] = accepted.map((row: TransferOccurrence): HabitOccurrence => ({ id: `${row.seriesId}:${row.day}`,
      seriesId: row.seriesId, day: row.day, status: row.status }));
    const occurrenceResult = countMerge(occurrenceRows, life.occurrences, (row: HabitOccurrence): string => row.id);
    life.occurrences = occurrenceResult.rows;
    added += seriesResult.added + occurrenceResult.added;
    duplicates += seriesResult.duplicates + occurrenceResult.duplicates;
    conflicts += seriesResult.conflicts + occurrenceResult.conflicts;
  }
  if (selected.states && data.states) {
    const states: DailyState[] = data.states.map((row: LifeTransferState): DailyState => ({ id: row.day, day: row.day,
      mood: row.mood, energy: row.energy, note: row.note }));
    const result = countMerge(states, life.states, (row: DailyState): string => row.day);
    life.states = result.rows;
    added += result.added; duplicates += result.duplicates; conflicts += result.conflicts;
    for (const row of states) {
      const local = oldLife.states.find((item: DailyState): boolean => item.day === row.day);
      if (local && !sameRow(local, row)) { conflictDays.push(row.day); }
    }
  }
  next.life = life;
  return { journal: next, added: added, duplicates: duplicates, conflicts: conflicts, conflictDays: Array.from(new Set<string>(conflictDays)) };
}

export async function exportLifeTransfer(context: common.UIAbilityContext, document: LifeTransferDocument): Promise<boolean> {
  const selected = await new picker.DocumentViewPicker(context).save({ newFileNames: ['一人食生活迁移-v1.json'] });
  if (!selected.length) { return false; }
  const fd = fs.openSync(selected[0], fs.OpenMode.CREATE | fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
  try {
    const bytes = util.TextEncoder.create('utf-8').encodeInto(JSON.stringify(document));
    if (fs.writeSync(fd.fd, bytes.buffer) !== bytes.byteLength) { throw new Error('迁移文件写入不完整'); }
    fs.fsyncSync(fd.fd);
  } finally { fs.closeSync(fd); }
  return true;
}

export async function chooseLifeTransfer(context: common.UIAbilityContext): Promise<LifeTransferDocument | undefined> {
  const selected = await new picker.DocumentViewPicker(context).select({ maxSelectNumber: 1, fileSuffixFilters: ['.json'] });
  if (!selected.length) { return undefined; }
  const source = fs.openSync(selected[0], fs.OpenMode.READ_ONLY);
  const temp = `${context.cacheDir}/life-transfer-${Date.now()}.json`;
  try { fs.copyFileSync(source.fd, temp); } finally { fs.closeSync(source); }
  try { return validateLifeTransfer(fs.readTextSync(temp)); } finally { fs.unlinkSync(temp); }
}
