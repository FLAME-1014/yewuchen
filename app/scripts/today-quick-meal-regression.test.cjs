// Node regression checks execute the production ArkTS quick-meal functions.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '../entry/src/main/ets/model/Cooking.ets'), 'utf8')
  .replace(/^import\s+.*?;\r?\n/gm, '')
  .replace(/\bexport\s+(?=(?:interface|function|class|const|type)\b)/g, '');
const runnable = stripTypeScriptTypes(`${source}\nglobalThis.__testExports = { mealSlotOccupied, quickMealForSlot, saveQuickMeal, cookedMeals, slotAt, deleteManualMeal, validateManualMealRestore, restoreManualMeal };`);
let sequence = 0;
const context = {
  JSON, Number, String, Math, Array, Map, Set, Date, RegExp, Error,
  mealSlot: slot => ['breakfast', 'lunch', 'dinner'].includes(slot),
  validDay: day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day),
  localData: journal => journal.local ?? (journal.local = { recipes: [], cooking: [], waterGoalMl: 0 }),
  uniqueId: () => `quick-${++sequence}`,
  validCookingLog: row => !!row && !!row.id && !!row.day && ['breakfast', 'lunch', 'dinner'].includes(row.slot) &&
    Array.isArray(row.recipeIds) && row.recipeIds.length > 0 && new Set(row.recipeIds).size === row.recipeIds.length &&
    (row.selfCooked === undefined || typeof row.selfCooked === 'boolean') &&
    (row.manualMealName === undefined || !!row.manualMealName && row.manualMealName.length <= 80 && row.selfCooked === false),
};
runInNewContext(runnable, context);
const cooking = context.__testExports;
const journal = () => ({ version: 3, meals: [], local: { recipes: [], cooking: [], waterGoalMl: 0 },
  life: { series: [], occurrences: [], states: [], reminders: [] } });
const journalFileSource = readFileSync(join(__dirname, '../entry/src/main/ets/data/JournalFile.ets'), 'utf8');
const updateStart = journalFileSource.indexOf('export function updateJournal');
const updateEnd = journalFileSource.indexOf(String.fromCharCode(10) + '}', updateStart) + 2;
const updateJournalSource = journalFileSource.slice(updateStart, updateEnd).replace(/^export /, '');
const createJournalWriter = initial => {
  let stored = JSON.stringify(initial);
  let failWrite = false;
  const runnableUpdate = stripTypeScriptTypes(updateJournalSource + String.fromCharCode(10) +
    'globalThis.__updateJournal = updateJournal;');
  const writerContext = {
    loadJournal: () => JSON.parse(stored),
    saveJournal: (_folder, value) => {
      if (failWrite) { throw new Error('本机写入失败，请重试'); }
      stored = JSON.stringify(value);
    },
  };
  runInNewContext(runnableUpdate, writerContext);
  return {
    read: () => JSON.parse(stored),
    setFailWrite: value => { failWrite = value; },
    update: writerContext.__updateJournal,
  };
};

test('a meal-slot-only quick entry saves as non-self-cooked and creates no empty DailyState', () => {
  const data = journal();
  const record = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'breakfast', name: '' });
  assert.equal(record.selfCooked, false);
  assert.equal(record.manualMealName, undefined);
  assert.equal(data.local.cooking.length, 1);
  assert.equal(cooking.cookedMeals(data).length, 0);
  assert.equal(data.life.states.length, 0);
  const edited = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'breakfast', name: '',
    recordId: record.id, snapshot: JSON.stringify(record) });
  assert.equal(edited.id, record.id);
  assert.equal(data.local.cooking.length, 1);
});

test('reopening an unnamed lunch and adding a name keeps its original ID and slot', () => {
  const data = journal();
  const first = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '' });
  const reopened = JSON.parse(JSON.stringify(data));
  const existing = cooking.quickMealForSlot(reopened, '2026-12-19', 'lunch');
  assert.equal(existing.id, first.id);
  const supplemented = cooking.saveQuickMeal(reopened, { day: existing.day, slot: existing.slot, name: '午饭',
    recordId: existing.id, snapshot: JSON.stringify(existing) });
  assert.equal(supplemented.id, first.id);
  assert.equal(supplemented.day, '2026-12-19');
  assert.equal(supplemented.slot, 'lunch');
  assert.equal(supplemented.manualMealName, '午饭');
  assert.equal(reopened.local.cooking.length, 1);
});

test('blank input on an existing named quick meal preserves its name', () => {
  const data = journal();
  const first = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '牛肉饭' });
  const edited = cooking.saveQuickMeal(data, { day: first.day, slot: first.slot, name: '   ',
    recordId: first.id, snapshot: JSON.stringify(first) });
  assert.equal(edited.id, first.id);
  assert.equal(edited.manualMealName, '牛肉饭');
  assert.equal(data.local.cooking.length, 1);
});

test('default meal slot follows current time and each state field can stand alone', () => {
  assert.equal(cooking.slotAt(9), 'breakfast');
  assert.equal(cooking.slotAt(10), 'lunch');
  assert.equal(cooking.slotAt(15), 'lunch');
  assert.equal(cooking.slotAt(16), 'dinner');
  const mood = journal();
  cooking.saveQuickMeal(mood, { day: '2026-12-19', slot: 'breakfast', name: '', mood: 2 });
  assert.deepEqual({ ...mood.life.states[0] }, { id: '2026-12-19', day: '2026-12-19', mood: 2, energy: null, note: '' });
  const energy = journal();
  cooking.saveQuickMeal(energy, { day: '2026-12-19', slot: 'lunch', name: '', energy: 4 });
  assert.equal(energy.life.states[0].mood, null);
  assert.equal(energy.life.states[0].energy, 4);
  const note = journal();
  cooking.saveQuickMeal(note, { day: '2026-12-19', slot: 'dinner', name: '', note: '今天慢慢来' });
  assert.equal(note.life.states[0].mood, null);
  assert.equal(note.life.states[0].energy, null);
  assert.equal(note.life.states[0].note, '今天慢慢来');
});

test('repeat quick entry edits its stable ID and preserves omitted state values', () => {
  const data = journal();
  const first = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '外食', mood: 2, energy: 4, note: '今天有点累' });
  const edited = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '牛肉饭', mood: 3,
    recordId: first.id, snapshot: JSON.stringify(first) });
  assert.equal(edited.id, first.id);
  assert.equal(data.local.cooking.length, 1);
  assert.deepEqual({ mood: data.life.states[0].mood, energy: data.life.states[0].energy, note: data.life.states[0].note },
    { mood: 3, energy: 4, note: '今天有点累' });
  assert.equal(data.life.states.length, 1);
});

test('local photo reference is kept on an unchanged edit and removed only when requested', () => {
  const data = journal();
  const first = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'dinner', name: '',
    photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
  assert.equal(first.photoId, '1798099999999-abc123');
  const edited = cooking.saveQuickMeal(data, { day: first.day, slot: first.slot, name: '米饭', recordId: first.id,
    snapshot: JSON.stringify(first) });
  assert.equal(edited.photoId, first.photoId);
  assert.equal(edited.photoMime, 'image/jpeg');
  const cleared = cooking.saveQuickMeal(data, { day: first.day, slot: first.slot, name: '米饭', recordId: first.id,
    snapshot: JSON.stringify(edited), clearPhoto: true });
  assert.equal(cleared.photoId, undefined);
  assert.equal(cleared.photoMime, undefined);
});

test('self-cooked and completed-plan slots are blocked without rotation or mutation', () => {
  const data = journal();
  const existing = { id: 'cooked', day: '2026-12-19', slot: 'lunch', recipeIds: ['dish'], selfCooked: true };
  data.local.cooking.push(existing);
  assert.equal(cooking.mealSlotOccupied(data, existing.day, existing.slot), true);
  assert.throws(() => cooking.saveQuickMeal(data, { day: existing.day, slot: existing.slot, name: '' }), /不会覆盖/);
  assert.equal(data.local.cooking.length, 1);
  assert.equal(data.local.cooking[0].id, existing.id);
  data.local.cooking = [];
  data.meals.push({ id: 'completed', day: '2026-12-19', phase: 'done', mealSlot: 'dinner' });
  assert.throws(() => cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'dinner', name: '' }), /不会覆盖/);
  assert.equal(data.local.cooking.length, 0);
});

test('stale edit and invalid score leave the in-memory journal unchanged', () => {
  const data = journal();
  const first = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'dinner', name: '面' });
  const before = JSON.stringify(data);
  assert.throws(() => cooking.saveQuickMeal(data, { day: first.day, slot: first.slot, name: '改名', mood: 6,
    recordId: first.id, snapshot: JSON.stringify(first) }), /心情精力/);
  assert.equal(JSON.stringify(data), before);
  assert.throws(() => cooking.saveQuickMeal(data, { day: first.day, slot: first.slot, name: '改名',
    recordId: first.id, snapshot: '{}' }), /已变化/);
  assert.equal(JSON.stringify(data), before);
});

test('delete then undo restores the same quick meal ID, photo reference and daily state', () => {
  const data = journal();
  const first = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'dinner', name: '外食',
    mood: 3, photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
  const snapshot = JSON.stringify(data.local.cooking[0]);
  cooking.deleteManualMeal(data, first.id, snapshot);
  assert.equal(data.local.cooking.length, 0);
  assert.equal(data.life.states.length, 1);
  assert.equal(data.life.states[0].mood, 3);
  const restored = cooking.restoreManualMeal(data, snapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(snapshot));
  assert.equal(restored.id, first.id);
  assert.equal(restored.day, '2026-12-19');
  assert.equal(restored.slot, 'dinner');
  assert.equal(restored.manualMealName, '外食');
  assert.equal(restored.selfCooked, false);
  assert.equal(restored.photoId, '1798099999999-abc123');
  assert.equal(restored.photoMime, 'image/jpeg');
  assert.equal(data.local.cooking.length, 1);
  assert.equal(cooking.cookedMeals(data).length, 0);
  assert.equal(data.life.states[0].mood, 3);
});

test('quick meals without photos support delete and undo while self-cooked records keep their rules', () => {
  const data = journal();
  const noPhoto = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'breakfast', name: '' });
  const snapshot = JSON.stringify(data.local.cooking[0]);
  cooking.deleteManualMeal(data, noPhoto.id, snapshot);
  assert.equal(data.local.cooking.length, 0);
  const restored = cooking.restoreManualMeal(data, snapshot);
  assert.equal(restored.id, noPhoto.id);
  assert.equal(restored.photoId, undefined);
  assert.equal(restored.manualMealName, undefined);
  assert.equal(restored.selfCooked, false);

  const legacy = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '米饭' });
  const selfCooked = { id: 'cooked-1', day: '2026-12-19', slot: 'dinner', recipeIds: ['dish'], selfCooked: true };
  data.local.cooking.push(selfCooked);
  const before = JSON.stringify(data);
  assert.throws(() => cooking.deleteManualMeal(data, selfCooked.id, JSON.stringify(selfCooked)), /已变化/);
  assert.equal(JSON.stringify(data), before);
  assert.throws(() => cooking.restoreManualMeal(data, JSON.stringify(selfCooked)), /撤销快照无效/);
  assert.equal(JSON.stringify(data), before);
  assert.equal(data.local.cooking.some(row => row.id === legacy.id), true);
  const legacySnapshot = JSON.stringify(data.local.cooking.find(row => row.id === legacy.id));
  cooking.deleteManualMeal(data, legacy.id, legacySnapshot);
  assert.equal(data.local.cooking.some(row => row.id === legacy.id), false);
  assert.equal(data.local.cooking.some(row => row.id === selfCooked.id), true);
});

test('stale or conflicting undo is rejected without overwriting a newer record or duplicating IDs', () => {
  const data = journal();
  const first = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '外食' });
  const snapshot = JSON.stringify(data.local.cooking[0]);
  cooking.deleteManualMeal(data, first.id, snapshot);
  const newer = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '新的午餐' });
  const before = JSON.stringify(data);
  assert.throws(() => cooking.restoreManualMeal(data, snapshot), /已有新的记录/);
  assert.equal(JSON.stringify(data), before);
  assert.equal(data.local.cooking.length, 1);
  assert.equal(data.local.cooking[0].id, newer.id);

  assert.throws(() => cooking.restoreManualMeal(data, JSON.stringify(data.local.cooking[0])), /其他入口更新/);
  assert.equal(data.local.cooking.length, 1);
  assert.throws(() => cooking.deleteManualMeal(data, first.id, snapshot), /已变化/);
  assert.equal(data.local.cooking[0].id, newer.id);
  assert.throws(() => cooking.restoreManualMeal(data, 'not-json'), /撤销快照无效/);
  assert.equal(data.local.cooking.length, 1);
});

const lifeSource = readFileSync(join(__dirname, '../entry/src/main/ets/data/LifeService.ets'), 'utf8')
  .replace(/^import\s+.*?;\r?\n/gm, '')
  .replace(/\bexport\s+(?=(?:interface|function|class|const|type)\b)/g, '');
const lifeRunnable = stripTypeScriptTypes(`${lifeSource}\nglobalThis.__testExports = { deleteQuickMeal, undoLifeChange, lifeUndoState, endQuickMealUndo, watchLifeUndo, invalidateLifeUndo };`);
const folder = 'mem://quick-meal';
const emptyJournal = () => ({ version: 3, entries: [], meals: [], favorites: [], plans: [],
  local: { recipes: [], cooking: [], waterGoalMl: 0 }, life: { series: [], occurrences: [], states: [], reminders: [] } });
let storedJournal = JSON.stringify(emptyJournal());
let failWrite = false;
let now = 1700000000000;
let nextTimerId = 1;
const timers = new Map();
const lifeContext = {
  JSON, Number, String, Math, Array, Map, Set, Error, Object,
  Date: { now: () => now },
  setTimeout: (callback, ms) => { const id = nextTimerId++; timers.set(id, { callback, at: now + ms }); return id; },
  clearTimeout: id => { timers.delete(id); },
  updateJournal: (_folder, edit) => {
    if (failWrite) { throw new Error('本机写入失败，请重试'); }
    const pendingJournal = JSON.parse(storedJournal);
    edit(pendingJournal);
    storedJournal = JSON.stringify(pendingJournal);
    return JSON.parse(storedJournal);
  },
  validateManualMealRestore: cooking.validateManualMealRestore,
  localData: data => data.local ?? (data.local = { recipes: [], cooking: [], waterGoalMl: 0 }),
  emptyLife: () => ({ series: [], occurrences: [], states: [], reminders: [] }),
  dayKey: date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
  validDay: day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day),
  seriesIncludesDay: () => false,
  uniqueId: () => 'unused',
};
runInNewContext(lifeRunnable, lifeContext);
const life = lifeContext.__testExports;
const mergeSource = readFileSync(join(__dirname, '../entry/src/main/ets/model/JournalMerge.ets'), 'utf8')
  .trimStart().replace(/^import\s+.*?;\r?\n/gm, '').replace(/^export /gm, '');
const mergeJournal = runInNewContext(stripTypeScriptTypes(mergeSource + '\nmergeJournal'), {
  ...lifeContext, readJournal: text => JSON.parse(text),
});
const resetLife = data => {
  life.invalidateLifeUndo();
  storedJournal = JSON.stringify(data);
  failWrite = false;
  timers.clear();
  now = 1700000000000;
};
const advance = ms => {
  now += ms;
  for (const [id, entry] of Array.from(timers.entries())) {
    if (entry.at <= now) { timers.delete(id); entry.callback(); }
  }
};

test('failed first quick-meal write retries without persisting a duplicate', () => {
  const writer = createJournalWriter(emptyJournal());
  const input = { day: '2026-12-19', slot: 'lunch', name: '' };
  const before = JSON.stringify(writer.read());
  writer.setFailWrite(true);
  assert.throws(() => writer.update(folder, pending => { cooking.saveQuickMeal(pending, input); }), /写入失败/);
  assert.equal(JSON.stringify(writer.read()), before);
  writer.setFailWrite(false);
  const retry = writer.update(folder, pending => { cooking.saveQuickMeal(pending, input); });
  const restored = writer.read();
  assert.equal(retry.local.cooking.length, 1);
  assert.equal(restored.local.cooking.length, 1);
  assert.equal(restored.local.cooking[0].id, retry.local.cooking[0].id);
  assert.equal(restored.local.cooking[0].day, '2026-12-19');
  assert.equal(restored.local.cooking[0].slot, 'lunch');
});

test('quick meal delete exposes an 8-second undo restoring the same record, photo and order', () => {
  const data = emptyJournal();
  const breakfast = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'breakfast', name: '豆浆' });
  const lunch = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '外食', mood: 2,
    photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
  const dinner = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'dinner', name: '面' });
  resetLife(data);
  const deleted = life.deleteQuickMeal(folder, lunch.id, JSON.stringify(lunch));
  assert.equal(deleted.local.cooking.length, 2);
  assert.equal(deleted.local.cooking.some(row => row.id === lunch.id), false);
  assert.equal(deleted.life.states[0].mood, 2);
  const state = life.lifeUndoState(folder);
  assert.equal(state.visible, true);
  assert.equal(state.text, '已删除餐食补记');
  assert.equal(state.until, now + 8000);
  const restored = life.undoLifeChange(folder);
  assert.deepEqual(restored.local.cooking.map(row => row.id), [breakfast.id, lunch.id, dinner.id]);
  // The real save path also merges the edited journal into the latest on-disk snapshot.
  const merged = mergeJournal(deleted, restored, structuredClone(deleted));
  assert.deepEqual(merged.local.cooking.map(row => row.id), [breakfast.id, lunch.id, dinner.id]);
  const changed = structuredClone(deleted);
  changed.local.cooking[0].manualMealName = '新早餐';
  const concurrent = mergeJournal(deleted, restored, changed);
  assert.equal(concurrent.local.cooking.find(row => row.id === breakfast.id).manualMealName, '新早餐');
  assert.equal(concurrent.local.cooking.find(row => row.id === lunch.id).photoId, lunch.photoId);
  const row = restored.local.cooking.find(item => item.id === lunch.id);
  assert.equal(row.day, '2026-12-19');
  assert.equal(row.slot, 'lunch');
  assert.equal(row.manualMealName, '外食');
  assert.equal(row.selfCooked, false);
  assert.equal(row.photoId, '1798099999999-abc123');
  assert.equal(row.photoMime, 'image/jpeg');
  assert.equal(restored.life.states[0].mood, 2);
  assert.equal(cooking.cookedMeals(restored).length, 0);
  assert.equal(life.lifeUndoState(folder).visible, false);
  assert.throws(() => life.undoLifeChange(folder), /撤销时间已过/);
});

test('quick meal undo expires after 8 seconds without restoring the deleted record', () => {
  const data = journal();
  const record = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '外食' });
  resetLife(data);
  life.deleteQuickMeal(folder, record.id, JSON.stringify(record));
  now += 7999;
  assert.equal(life.lifeUndoState(folder).visible, true);
  advance(2);
  assert.equal(life.lifeUndoState(folder).visible, false);
  assert.equal(JSON.parse(storedJournal).local.cooking.length, 0);
  assert.throws(() => life.undoLifeChange(folder), /撤销时间已过/);
  assert.equal(JSON.parse(storedJournal).local.cooking.length, 0);
});

test('stale undo after another slot write is rejected without duplicating or overwriting', () => {
  const data = journal();
  const record = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '外食', mood: 4,
    photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
  resetLife(data);
  life.deleteQuickMeal(folder, record.id, JSON.stringify(record));
  const latest = JSON.parse(storedJournal);
  const newer = cooking.saveQuickMeal(latest, { day: '2026-12-19', slot: 'lunch', name: '新的午餐' });
  storedJournal = JSON.stringify(latest);
  let message = '';
  try { life.undoLifeChange(folder); } catch (error) { message = error.message; }
  assert.match(message, /已有新的记录/);
  const after = JSON.parse(storedJournal);
  assert.equal(after.local.cooking.length, 1);
  assert.equal(after.local.cooking[0].id, newer.id);
  assert.equal(after.local.cooking[0].manualMealName, '新的午餐');
  assert.equal(after.life.states[0].mood, 4);
  assert.equal(life.lifeUndoState(folder).visible, true);
  advance(8001);
  assert.equal(life.lifeUndoState(folder).visible, false);
  assert.throws(() => life.undoLifeChange(folder), /撤销时间已过/);
  assert.equal(JSON.parse(storedJournal).local.cooking.length, 1);
});

test('failed or stale delete keeps the old journal and arms no undo', () => {
  const data = journal();
  const record = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'dinner', name: '面' });
  resetLife(data);
  const before = storedJournal;
  assert.throws(() => life.deleteQuickMeal(folder, record.id, JSON.stringify({ ...record, manualMealName: '旧值' })), /其他入口更新|已变化/);
  assert.equal(storedJournal, before);
  assert.equal(life.lifeUndoState(folder).visible, false);
  failWrite = true;
  assert.throws(() => life.deleteQuickMeal(folder, record.id, JSON.stringify(record)), /写入失败/);
  assert.equal(storedJournal, before);
  assert.equal(life.lifeUndoState(folder).visible, false);
  failWrite = false;
});

test('failed undo write keeps the deleted state and can be retried inside the window', () => {
  const data = journal();
  const record = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '外食',
    photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
  resetLife(data);
  life.deleteQuickMeal(folder, record.id, JSON.stringify(record));
  const deletedStore = storedJournal;
  failWrite = true;
  assert.throws(() => life.undoLifeChange(folder), /写入失败/);
  assert.equal(storedJournal, deletedStore);
  assert.equal(life.lifeUndoState(folder).visible, true);
  failWrite = false;
  const restored = life.undoLifeChange(folder);
  assert.equal(restored.local.cooking.length, 1);
  assert.equal(restored.local.cooking[0].id, record.id);
  assert.equal(restored.local.cooking[0].photoId, '1798099999999-abc123');
  assert.equal(restored.local.cooking[0].photoMime, 'image/jpeg');
  assert.equal(life.lifeUndoState(folder).visible, false);
});

test('leaving the page ends quick meal undo without restoring the deleted record', () => {
  const data = journal();
  const record = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '外食' });
  resetLife(data);
  life.deleteQuickMeal(folder, record.id, JSON.stringify(record));
  assert.equal(life.lifeUndoState(folder).visible, true);
  life.endQuickMealUndo(folder);
  assert.equal(life.lifeUndoState(folder).visible, false);
  assert.throws(() => life.undoLifeChange(folder), /撤销时间已过/);
  assert.equal(JSON.parse(storedJournal).local.cooking.length, 0);
});

test('undo listeners see quick meal delete, undo and timeout so the page can clean up the photo', () => {
  const data = journal();
  const record = cooking.saveQuickMeal(data, { day: '2026-12-19', slot: 'lunch', name: '外食',
    photoId: '1798099999999-abc123', photoMime: 'image/jpeg' });
  resetLife(data);
  const events = [];
  const stop = life.watchLifeUndo(() => {
    const state = life.lifeUndoState(folder);
    events.push({ visible: state.visible, until: state.until });
  });
  life.deleteQuickMeal(folder, record.id, JSON.stringify(record));
  assert.equal(events.length, 1);
  assert.equal(events[0].visible, true);
  assert.equal(events[0].until, now + 8000);
  life.undoLifeChange(folder);
  assert.equal(events.length, 2);
  assert.equal(events[1].visible, false);
  life.deleteQuickMeal(folder, record.id, JSON.stringify(record));
  assert.equal(events.length, 3);
  assert.equal(events[2].visible, true);
  advance(8001);
  assert.equal(events.length, 4);
  assert.equal(events[3].visible, false);
  stop();
  assert.equal(life.lifeUndoState(folder).visible, false);
});
