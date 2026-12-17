import { HabitEntry, Journal, LifeReminder, dayKey, validEntry } from '../model/Journal';
import { updateJournal } from './JournalFile';

export interface HealthReminderContext { id: string; snapshot: string; }
export interface HealthUndoState { visible: boolean; text: string; until: number; }
interface ReminderFields { handledDay?: string; snoozeUntil?: number; }
interface HealthUndoAction {
  folder: string;
  id: string;
  before: string;
  after: string;
  reminderId: string;
  reminderBefore: string;
  reminderAfter: string;
  text: string;
  until: number;
}

// One most recent successful health operation, shared across the records/statistics route.
// Shopping and life-task undo have their own state and are not changed here.
let pending: HealthUndoAction | undefined = undefined;
let timer: number = -1;
let generation: number = 0;
const listeners: Set<() => void> = new Set<() => void>();
function notify(): void { for (const listener of listeners) { try { listener(); } catch { /* UI feedback cannot turn a saved record into a reported failure. */ } } }
function clear(): void {
  if (timer >= 0) { clearTimeout(timer); timer = -1; }
  pending = undefined; notify();
}
export function invalidateHealthUndo(): void { generation++; clear(); }
export function healthUndoDeadline(folder: string): number { return pending?.folder === folder && pending.until > Date.now() ? pending.until : 0; }
function arm(action: HealthUndoAction, expectedGeneration: number): void {
  if (expectedGeneration !== generation) { return; }
  if (timer >= 0) { clearTimeout(timer); }
  pending = action;
  timer = setTimeout((): void => { clear(); }, Math.max(1, action.until - Date.now()));
  notify();
}
export function watchHealthUndo(listener: () => void): () => void {
  listeners.add(listener);
  return (): void => { listeners.delete(listener); };
}
export function healthUndoState(folder: string): HealthUndoState {
  const action = pending;
  return action && action.folder === folder && action.until > Date.now() ?
    { visible: true, text: action.text, until: action.until } : { visible: false, text: '', until: 0 };
}
function fields(rule: LifeReminder): string {
  const value: ReminderFields = { handledDay: rule.handledDay, snoozeUntil: rule.snoozeUntil };
  return JSON.stringify(value);
}
export function saveHealthRecord(folder: string, entry: HabitEntry, expected: string = '',
  reminder?: HealthReminderContext): Journal {
  if (!validEntry(entry) || entry.day > dayKey(new Date())) { throw new Error('请核对日期、时间、正整数用量和运动名称'); }
  const actionGeneration = generation;
  let reminderBefore = '';
  let reminderAfter = '';
  let reminderId = '';
  const result = updateJournal(folder, (journal: Journal): void => {
    const current = journal.entries.find((row: HabitEntry): boolean => row.id === entry.id);
    if ((current ? JSON.stringify(current) : '') !== expected) { throw new Error('这条记录已更新，请重新打开后保存'); }
    journal.entries = journal.entries.filter((row: HabitEntry): boolean => row.id !== entry.id).concat(entry);
    if (!expected && reminder?.id && entry.day === dayKey(new Date())) {
      const rule = journal.life?.reminders.find((row: LifeReminder): boolean => row.id === reminder.id);
      if (rule && JSON.stringify(rule) === reminder.snapshot &&
        (rule.kind === entry.kind || (rule.kind === 'activity' && entry.kind === 'sport'))) {
        reminderId = rule.id; reminderBefore = fields(rule);
        rule.handledDay = entry.day; rule.snoozeUntil = undefined;
        reminderAfter = fields(rule);
      }
    }
  });
  const saved = result.entries.find((row: HabitEntry): boolean => row.id === entry.id);
  if (!saved) { throw new Error('未能重新读取保存结果'); }
  arm({ folder: folder, id: entry.id, before: expected, after: JSON.stringify(saved), reminderId: reminderId,
    reminderBefore: reminderBefore, reminderAfter: reminderAfter, text: expected ? '已保存修改' :
      entry.kind === 'water' ? `已记 ${entry.amount} mL` : entry.kind === 'sleep' ? '已记睡眠' : '已记运动', until: Date.now() + 8000 }, actionGeneration);
  return result;
}
export function deleteHealthRecord(folder: string, id: string, expected: string): Journal {
  if (!expected) { throw new Error('请重新打开要删除的记录'); }
  const actionGeneration = generation;
  const result = updateJournal(folder, (journal: Journal): void => {
    const current = journal.entries.find((row: HabitEntry): boolean => row.id === id);
    if (!current || JSON.stringify(current) !== expected) { throw new Error('这条记录已更新，未删除，请重新打开'); }
    journal.entries = journal.entries.filter((row: HabitEntry): boolean => row.id !== id);
  });
  arm({ folder: folder, id: id, before: expected, after: '', reminderId: '', reminderBefore: '', reminderAfter: '',
    text: '已删除这条记录', until: Date.now() + 8000 }, actionGeneration);
  return result;
}
export function undoHealthRecord(folder: string): Journal {
  const action = pending;
  if (!action || action.folder !== folder || action.until <= Date.now()) {
    throw new Error('撤销时间已过');
  }
  // A rejected transaction leaves the same action available until its original deadline.
  const result = updateJournal(folder, (journal: Journal): void => {
    const row = journal.entries.find((entry: HabitEntry): boolean => entry.id === action.id);
    if ((row ? JSON.stringify(row) : '') !== action.after) { throw new Error('该记录已被其他入口更新，保留当前数据'); }
    journal.entries = journal.entries.filter((entry: HabitEntry): boolean => entry.id !== action.id);
    if (action.before) { journal.entries.push(JSON.parse(action.before) as HabitEntry); }
    if (action.reminderId) {
      const rule = journal.life?.reminders.find((item: LifeReminder): boolean => item.id === action.reminderId);
      // Other reminder settings and system scheduling metadata are kept intact.
      if (rule && fields(rule) === action.reminderAfter) {
        const before = JSON.parse(action.reminderBefore) as ReminderFields;
        rule.handledDay = before.handledDay; rule.snoozeUntil = before.snoozeUntil;
      }
    }
  });
  clear();
  return result;
}
