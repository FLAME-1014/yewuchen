import { CookingLog, DailyState, HabitOccurrence, HabitSeries, Journal, WeekPlan, dayKey, emptyLife, localData, seriesIncludesDay, uniqueId, validDay } from '../model/Journal';
import { validateManualMealRestore } from '../model/Cooking';
import { updateJournal } from './JournalFile';

export interface LifeTask {
  id: string; day: string; title: string; status: string; seriesId: string; kind: string;
  snapshot: string; seriesSnapshot: string;
}
interface LifePatch { kind: string; id: string; before: string; after: string; index?: number; }
interface SeriesGuard { id: string; series: string; occurrences?: string; }
interface LifeAction { folder: string; patches: LifePatch[]; guards: SeriesGuard[]; text: string; until: number; quickMeal: boolean; }
export interface LifeUndoState { visible: boolean; text: string; until: number; }
let pending: LifeAction | undefined = undefined;
let timer: number = -1;
let generation: number = 0;
const listeners: Set<() => void> = new Set<() => void>();
function notify(): void { for (const callback of listeners) { try { callback(); } catch { /* Saving already succeeded. */ } } }
export function watchLifeUndo(callback: () => void): () => void {
  listeners.add(callback); return (): void => { listeners.delete(callback); };
}
export function lifeUndoState(folder: string): LifeUndoState {
  return pending && pending.folder === folder && pending.until > Date.now() ?
    { visible: true, text: pending.text, until: pending.until } : { visible: false, text: '', until: 0 };
}
function clear(): void { if (timer >= 0) { clearTimeout(timer); timer = -1; } pending = undefined; notify(); }
export function invalidateLifeUndo(): void { generation++; clear(); }
export function lifeUndoDeadline(folder: string): number { return pending?.folder === folder && pending.until > Date.now() ? pending.until : 0; }
function snapshot(journal: Journal, kind: string, id: string): string {
  if (kind === 'cooking') {
    const row = (journal.local?.cooking ?? []).find((item: CookingLog): boolean => item.id === id);
    return row ? JSON.stringify(row) : '';
  }
  const life = journal.life ?? emptyLife();
  if (kind === 'plan') { const row = journal.plans.find((item: WeekPlan): boolean => item.id === id); return row ? JSON.stringify(row) : ''; }
  if (kind === 'state') { const row = life.states.find((item: DailyState): boolean => item.id === id); return row ? JSON.stringify(row) : ''; }
  if (kind === 'series') { const row = life.series.find((item: HabitSeries): boolean => item.id === id); return row ? JSON.stringify(row) : ''; }
  const row = life.occurrences.find((item: HabitOccurrence): boolean => item.id === id); return row ? JSON.stringify(row) : '';
}
function occurrences(journal: Journal, id: string): string {
  return JSON.stringify((journal.life ?? emptyLife()).occurrences.filter((row: HabitOccurrence): boolean => row.seriesId === id)
    .sort((a: HabitOccurrence, b: HabitOccurrence): number => a.id.localeCompare(b.id)));
}
function put(journal: Journal, patch: LifePatch, value: string): void {
  if (patch.kind === 'cooking') {
    const records = localData(journal).cooking;
    const existing = records.findIndex((row: CookingLog): boolean => row.id === patch.id);
    if (existing >= 0) { records.splice(existing, 1); }
    if (value) {
      const row = JSON.parse(value) as CookingLog;
      const index = patch.index ?? records.length;
      if (Number.isInteger(index) && index >= 0 && index <= records.length) { records.splice(index, 0, row); }
      else { records.push(row); }
    }
    return;
  }
  const life = journal.life ?? emptyLife(); journal.life = life;
  if (patch.kind === 'plan') {
    journal.plans = journal.plans.filter((row: WeekPlan): boolean => row.id !== patch.id);
    if (value) { journal.plans.push(JSON.parse(value) as WeekPlan); }
  } else if (patch.kind === 'state') {
    life.states = life.states.filter((row: DailyState): boolean => row.id !== patch.id);
    if (value) { life.states.push(JSON.parse(value) as DailyState); }
  } else if (patch.kind === 'series') {
    life.series = life.series.filter((row: HabitSeries): boolean => row.id !== patch.id);
    if (value) { life.series.push(JSON.parse(value) as HabitSeries); }
  } else {
    life.occurrences = life.occurrences.filter((row: HabitOccurrence): boolean => row.id !== patch.id);
    if (value) { life.occurrences.push(JSON.parse(value) as HabitOccurrence); }
  }
}
function requireSnapshot(journal: Journal, kind: string, id: string, expected: string): void {
  if (snapshot(journal, kind, id) !== expected) { throw new Error('该记录已在其他入口更新，请返回重新打开；本次填写仍保留'); }
}
// Validation, all affected records and file replacement belong to one latest-journal transaction.
function commit(folder: string, text: string, patches: LifePatch[], seriesIds: string[],
  validate: (journal: Journal) => void, protectDependencies: boolean = false, quickMeal: boolean = false): Journal {
  const actionGeneration = generation;
  const result = updateJournal(folder, (journal: Journal): void => {
    validate(journal);
    for (const patch of patches) { requireSnapshot(journal, patch.kind, patch.id, patch.before); }
    for (const patch of patches) { put(journal, patch, patch.after); }
  });
  if (actionGeneration !== generation) { return result; }
  const guards = seriesIds.map((id: string): SeriesGuard => ({ id: id, series: snapshot(result, 'series', id), occurrences: protectDependencies ? occurrences(result, id) : undefined }));
  if (timer >= 0) { clearTimeout(timer); }
  pending = { folder: folder, patches: patches, guards: guards, text: text, until: Date.now() + 8000, quickMeal: quickMeal };
  timer = setTimeout((): void => { clear(); }, 8000); notify();
  return result;
}
function noExtraValidation(_journal: Journal): void {}
function supportedDay(day: string): boolean { return validDay(day) && day >= '1900-01-01' && day <= '2099-12-31'; }
function actualDay(day: string): void {
  if (!supportedDay(day) || day > dayKey(new Date())) { throw new Error('未来日期只可安排计划，不能写入实际状态、完成或跳过'); }
}
export function lifeTasks(journal: Journal, day: string): LifeTask[] {
  const life = journal.life ?? emptyLife();
  const tasks = journal.plans.filter((row: WeekPlan): boolean => row.day === day).map((row: WeekPlan): LifeTask =>
    ({ id: row.id, day: day, title: row.title, status: row.done ? 'done' : 'pending', seriesId: '', kind: 'single', snapshot: JSON.stringify(row), seriesSnapshot: '' }));
  for (const rule of life.series) {
    const occurrence = life.occurrences.find((row: HabitOccurrence): boolean => row.id === `${rule.id}:${day}`);
    if (!occurrence && !seriesIncludesDay(rule, day)) { continue; }
    tasks.push({ id: `${rule.id}:${day}`, day: day, title: rule.title, status: occurrence?.status ?? 'pending', seriesId: rule.id,
      kind: rule.kind, snapshot: occurrence ? JSON.stringify(occurrence) : '', seriesSnapshot: JSON.stringify(rule) });
  }
  const rank = (status: string): number => status === 'pending' ? 0 : status === 'done' ? 1 : 2;
  return tasks.sort((a: LifeTask, b: LifeTask): number => rank(a.status) - rank(b.status) || a.title.localeCompare(b.title));
}
export function saveLifeState(folder: string, row: DailyState, expected: string): Journal {
  actualDay(row.day);
  const score = (value: number | null): boolean => value === null || Number.isInteger(value) && value >= 1 && value <= 5;
  if (row.id !== row.day || !score(row.mood) || !score(row.energy) || (!row.note.trim() && row.mood === null && row.energy === null)) {
    throw new Error('心情、精力可分别留空（1–5分），或至少写一段短记');
  }
  return commit(folder, '已保存当天状态', [{ kind: 'state', id: row.id, before: expected, after: JSON.stringify(row) }], [], noExtraValidation);
}
export function deleteLifeState(folder: string, id: string, expected: string): Journal {
  actualDay(id); if (!expected) { throw new Error('请重新打开当天状态'); }
  return commit(folder, '已删除当天状态', [{ kind: 'state', id: id, before: expected, after: '' }], [], noExtraValidation);
}
// Quick-meal deletion keeps its memory snapshot for the same 8-second undo window;
// the caller cleans a retained photo only after this window ends or the page leaves.
export function deleteQuickMeal(folder: string, recordId: string, snapshotText: string): Journal {
  if (!recordId || !snapshotText) { throw new Error('请重新打开这条餐食补记'); }
  const patch: LifePatch = { kind: 'cooking', id: recordId, before: snapshotText, after: '' };
  return commit(folder, '已删除餐食补记', [patch], [], (journal: Journal): void => {
    const records = journal.local?.cooking ?? [];
    const index = records.findIndex((row: CookingLog): boolean => row.id === recordId);
    const current = index >= 0 ? records[index] : undefined;
    if (!current || current.selfCooked !== false || current.mealId !== undefined) {
      throw new Error('这条餐食记录已变化，请重新读取后删除');
    }
    patch.index = index;
  }, false, true);
}
export function endQuickMealUndo(folder: string): void {
  if (pending && pending.folder === folder && pending.quickMeal) { clear(); }
}
export function saveSinglePlan(folder: string, row: WeekPlan, expected: string): Journal {
  if (!supportedDay(row.day) || !row.title.trim()) { throw new Error('请填写计划标题和有效日期'); }
  if (row.done && row.day > dayKey(new Date())) { throw new Error('已完成计划不能移到未来，请先返回撤销完成'); }
  return commit(folder, expected ? '已保存这条单次计划' : '已添加单次计划',
    [{ kind: 'plan', id: row.id, before: expected, after: JSON.stringify(row) }], [], noExtraValidation);
}
export function deleteSinglePlan(folder: string, id: string, expected: string): Journal {
  if (!expected) { throw new Error('请重新打开这条计划'); }
  return commit(folder, '已删除这条单次计划', [{ kind: 'plan', id: id, before: expected, after: '' }], [], noExtraValidation);
}
function requireTaskSeries(journal: Journal, task: LifeTask): void {
  requireSnapshot(journal, 'series', task.seriesId, task.seriesSnapshot);
  if (!task.seriesSnapshot || task.id !== `${task.seriesId}:${task.day}`) { throw new Error('实例无效，请重新打开'); }
  const rule = JSON.parse(task.seriesSnapshot) as HabitSeries;
  if (!task.snapshot && !seriesIncludesDay(rule, task.day)) { throw new Error('重复规则已不包含这一天，请重新查看'); }
}
export function changeLifeTask(folder: string, task: LifeTask, status: string): Journal {
  actualDay(task.day);
  if (!['pending', 'done', 'skipped'].includes(status) || (!task.seriesId && status === 'skipped')) { throw new Error('无效的事项状态'); }
  if (task.status !== 'pending' && status !== 'pending') { throw new Error('已完成或已跳过的这一次，请先恢复待办'); }
  if (task.status === status) { throw new Error('这一次的状态已变化，请重新打开'); }
  if (!task.seriesId) {
    const row = JSON.parse(task.snapshot) as WeekPlan;
    row.done = status === 'done';
    return commit(folder, row.done ? '已完成这条单次计划' : '已撤销这条计划的完成',
      [{ kind: 'plan', id: task.id, before: task.snapshot, after: JSON.stringify(row) }], [], noExtraValidation);
  }
  const row: HabitOccurrence = { id: task.id, seriesId: task.seriesId, day: task.day, status: status };
  return commit(folder, status === 'done' ? '已完成这一次' : status === 'skipped' ? '已跳过这一次' : '已将这一次恢复待办',
    [{ kind: 'occurrence', id: task.id, before: task.snapshot, after: status === 'pending' ? '' : JSON.stringify(row) }], [task.seriesId],
    (journal: Journal): void => { requireTaskSeries(journal, task); });
}
export function saveLifeSeries(folder: string, row: HabitSeries, expected: string): Journal {
  if (!row.title.trim() || !supportedDay(row.startDay) || row.endDay !== '' && (!supportedDay(row.endDay) || row.endDay < row.startDay) ||
    !['habit', 'plan'].includes(row.kind) || !row.weekdays.length || new Set<number>(row.weekdays).size !== row.weekdays.length ||
    !row.weekdays.every((value: number): boolean => Number.isInteger(value) && value >= 1 && value <= 7)) { throw new Error('请核对标题、起止日期，并至少选择一个星期'); }
  if (expected && (JSON.parse(expected) as HabitSeries).startDay !== row.startDay) { throw new Error('编辑系列保留原开始日期，请另建新系列'); }
  return commit(folder, expected ? '已更新整个系列' : '已创建重复系列',
    [{ kind: 'series', id: row.id, before: expected, after: JSON.stringify(row) }], [row.id],
    (journal: Journal): void => {
      const excluded = (journal.life ?? emptyLife()).occurrences.find((item: HabitOccurrence): boolean => item.seriesId === row.id && !seriesIncludesDay(row, item.day));
      if (excluded) { throw new Error(`新规则排除了 ${excluded.day} 的${excluded.status === 'done' ? '完成' : '跳过'}记录，请保留该日期或另建系列`); }
    }, true);
}
export function deleteLifeSeries(folder: string, row: HabitSeries, expectedOccurrences: string): Journal {
  const rows = JSON.parse(expectedOccurrences) as HabitOccurrence[];
  const patches: LifePatch[] = [{ kind: 'series', id: row.id, before: JSON.stringify(row), after: '' }];
  for (const item of rows) { patches.push({ kind: 'occurrence', id: item.id, before: JSON.stringify(item), after: '' }); }
  return commit(folder, `已删除整个系列及 ${rows.length} 条打卡`, patches, [row.id], (journal: Journal): void => {
    if (occurrences(journal, row.id) !== expectedOccurrences) { throw new Error('此系列的打卡已变化，请重新打开并核对删除范围'); }
  }, true);
}
export function seriesOccurrencesSnapshot(journal: Journal, id: string): string { return occurrences(journal, id); }
export function moveLifeOccurrence(folder: string, task: LifeTask, day: string): Journal {
  if (!task.seriesId || task.status !== 'pending' || !supportedDay(day) || day === task.day) { throw new Error('仅待办实例可改期，请先恢复待办并选择另一天'); }
  const single: WeekPlan = { id: uniqueId(), day: day, title: task.title, done: false };
  const skipped: HabitOccurrence = { id: task.id, seriesId: task.seriesId, day: task.day, status: 'skipped' };
  return commit(folder, '已改期：原日跳过，另建独立单次计划', [
    { kind: 'occurrence', id: task.id, before: task.snapshot, after: JSON.stringify(skipped) },
    { kind: 'plan', id: single.id, before: '', after: JSON.stringify(single) }], [task.seriesId],
    (journal: Journal): void => { requireTaskSeries(journal, task); }, true);
}
export function undoLifeChange(folder: string): Journal {
  const action = pending;
  if (!action || action.folder !== folder || action.until <= Date.now()) { throw new Error('撤销时间已过'); }
  const result = updateJournal(folder, (journal: Journal): void => {
    // Rule edits, deletion and rescheduling guard their dependent scope; only touched IDs are restored.
    for (const guard of action.guards) {
      if (snapshot(journal, 'series', guard.id) !== guard.series || guard.occurrences !== undefined && occurrences(journal, guard.id) !== guard.occurrences) {
        throw new Error('该系列或打卡已有新更改，保留当前资料，请重新打开核对');
      }
    }
    for (const patch of action.patches) { requireSnapshot(journal, patch.kind, patch.id, patch.after); }
    if (action.quickMeal) {
      for (const patch of action.patches) {
        if (patch.kind === 'cooking' && patch.before) { validateManualMealRestore(journal, patch.before); }
      }
    }
    for (const patch of action.patches) { put(journal, patch, patch.before); }
  });
  clear(); return result;
}
