// Node regression checks run the production ArkTS v4 envelope and photo-reference rules.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '../entry/src/main/ets/model/JournalBackup.ets'), 'utf8')
  .replace(/^import\s+.*?;\r?\n/gm, '')
  .replace(/\bexport\s+(?=(?:interface|function|class|const|type)\b)/g, '');
const runnable = stripTypeScriptTypes(`${source}\nglobalThis.__testExports = { JOURNAL_V4_FORMAT, JOURNAL_V4_VERSION, JOURNAL_V4_MANIFEST_VERSION, journalPhotoIds, legacyJournalWithoutPhotos, markRestoredPhotoReferences, parseJournalBackup, recordsForPhoto };`);
const context = {
  JSON, Number, String, Math, Array, Map, Set, RegExp, Error,
  readJournal: text => JSON.parse(text),
};
runInNewContext(runnable, context);
const backup = context.__testExports;
const photoSource = readFileSync(join(__dirname, '../entry/src/main/ets/data/MealPhoto.ets'), 'utf8')
  .replace(/^import\s+.*?;\r?\n/gm, '')
  .replace(/\bexport\s+async\s+(?=function\b)/g, 'async ')
  .replace(/\bexport\s+(?=(?:interface|function|class|const|type)\b)/g, '');
const photoContext = { JSON, Number, String, Math, Array, Map, Set, RegExp, Error, Uint8Array, ArrayBuffer };
runInNewContext(stripTypeScriptTypes(`${photoSource}\nglobalThis.__testExports = { newMealPhotoId, validMealPhotoBytes, validMealPhotoId };`), photoContext);
const photo = photoContext.__testExports;
const meal = (photoId = '1798099999999-abc123') => ({ id: 'meal-a', day: '2026-12-19', slot: 'dinner',
  recipeIds: ['manual:meal'], selfCooked: false, photoId, photoMime: 'image/jpeg' });
const journal = () => ({ version: 3, entries: [], meals: [], favorites: [], plans: [],
  local: { recipes: [], cooking: [meal()], waterGoalMl: 0 },
  life: { series: [], occurrences: [], states: [{ id: '2026-12-19', day: '2026-12-19', mood: 3, energy: null, note: '' }], reminders: [] } });

test('legacy JSON strips photo references while preserving meal and daily state', () => {
  const data = journal();
  const old = backup.legacyJournalWithoutPhotos(data);
  assert.equal(old.local.cooking.length, 1);
  assert.equal(old.local.cooking[0].photoId, undefined);
  assert.equal(old.life.states[0].mood, 3);
  assert.equal(old.local.cooking[0].manualMealName, '未填写餐食');
  assert.equal(data.local.cooking[0].photoId, '1798099999999-abc123');
});

test('v4 package validates manifest-to-record references and keeps its source version', () => {
  const data = journal();
  const item = { photoId: '1798099999999-abc123', recordIds: ['meal-a'], mime: 'image/jpeg', byteLength: 1,
    sha256: '0'.repeat(64), included: true, data: 'AA==' };
  const parsed = backup.parseJournalBackup(JSON.stringify({ format: 'yewuchen-journal-backup', packageVersion: 4,
    journal: data, manifest: { schemaVersion: 1, media: [item] } }));
  assert.equal(parsed.sourceVersion, 4);
  assert.equal(parsed.v4.manifest.media[0].recordIds[0], 'meal-a');
  item.recordIds = ['other'];
  const damaged = backup.parseJournalBackup(JSON.stringify({ format: 'yewuchen-journal-backup', packageVersion: 4,
    journal: data, manifest: { schemaVersion: 1, media: [item] } }));
  assert.equal(backup.markRestoredPhotoReferences(damaged.journal, new Map()), 1);
});

test('v4 backup round trip preserves unnamed and named quick meal identity', () => {
  const data = journal();
  data.local.cooking = [
    { id: 'quick-empty', day: '2026-12-19', slot: 'lunch', recipeIds: ['manual:meal'], selfCooked: false },
    { id: 'quick-named', day: '2026-12-19', slot: 'dinner', recipeIds: ['manual:meal'],
      manualMealName: '牛肉饭', selfCooked: false },
  ];
  const text = JSON.stringify({ format: backup.JOURNAL_V4_FORMAT, packageVersion: backup.JOURNAL_V4_VERSION,
    journal: data, manifest: { schemaVersion: backup.JOURNAL_V4_MANIFEST_VERSION, media: [] } });
  const restored = backup.parseJournalBackup(text).journal;
  assert.deepEqual(restored.local.cooking.map(row => ({ id: row.id, day: row.day, slot: row.slot,
    manualMealName: row.manualMealName, selfCooked: row.selfCooked })), [
    { id: 'quick-empty', day: '2026-12-19', slot: 'lunch', manualMealName: undefined, selfCooked: false },
    { id: 'quick-named', day: '2026-12-19', slot: 'dinner', manualMealName: '牛肉饭', selfCooked: false },
  ]);
});

test('missing and available media change only attachment status and ID', () => {
  const missing = journal();
  assert.equal(backup.markRestoredPhotoReferences(missing, new Map()), 1);
  assert.equal(missing.local.cooking.length, 1);
  assert.equal(missing.local.cooking[0].photoUnavailable, true);
  assert.equal(missing.life.states[0].mood, 3);
  const available = journal();
  assert.equal(backup.markRestoredPhotoReferences(available, new Map([['1798099999999-abc123', '1798100000000-xyz789']])), 0);
  assert.equal(available.local.cooking[0].photoId, '1798100000000-xyz789');
  assert.equal(available.local.cooking[0].photoUnavailable, false);
});

test('photo headers require decoded pixels and release each acquired resource', async () => {
  assert.equal(photo.validMealPhotoId('1798099999999-abc123'), true);
  assert.equal(photo.validMealPhotoId('../outside'), false);
  const calls = [];
  let failDecode = true;
  photoContext.image = { createImageSource: () => ({
    getImageInfo: async () => ({ size: { width: 8, height: 6 } }),
    createPixelMap: async () => {
      calls.push('decode');
      if (failDecode) { throw Error('no pixels'); }
      return { release: async () => calls.push('pixel') };
    },
    release: async () => calls.push('source')
  }) };
  assert.equal(await photo.validMealPhotoBytes(new Uint8Array([0, 1, 2, 3]), 'image/jpeg'), false);
  assert.equal(await photo.validMealPhotoBytes(new Uint8Array([0x89, 0x50]), 'image/png'), false);
  assert.equal(await photo.validMealPhotoBytes(new Uint8Array([0xff, 0xd8, 0xff]), 'image/jpeg'), false);
  failDecode = false;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  assert.equal(await photo.validMealPhotoBytes(png, 'image/png'), true);
  assert.deepEqual(calls, ['decode', 'source', 'decode', 'pixel', 'source']);
});

test('unavailable references never export local bytes or rebind from stale v4; shared originals still work', async () => {
  const data = journal();
  const row = data.local.cooking[0];
  const sourceId = row.photoId;
  data.local.cooking.push({ ...row, id: 'meal-b', slot: 'lunch' });
  const original = JSON.stringify({ format: backup.JOURNAL_V4_FORMAT, packageVersion: 4, journal: data,
    manifest: { schemaVersion: 1, media: [{ photoId: sourceId, mime: row.photoMime, recordIds: ['meal-a', 'meal-b'],
      byteLength: 1, sha256: '0'.repeat(64), included: true, data: 'AA==' }] } });
  const placeholder = '1798100000000-xyz789';
  assert.equal(backup.markRestoredPhotoReferences(data, new Map(), new Map([[sourceId, placeholder]])), 1);
  assert.ok(data.local.cooking.every(item => item.photoUnavailable && item.photoId === placeholder));
  const stale = JSON.parse(original);
  stale.journal.local.cooking.forEach(item => { item.photoUnavailable = true; });
  assert.equal(backup.parseJournalBackup(JSON.stringify(stale)).v4.manifest.media[0].included, false);
  const retry = backup.parseJournalBackup(original);
  assert.equal(retry.v4.manifest.media[0].included, true);
  assert.equal(backup.markRestoredPhotoReferences(retry.journal, new Map([[sourceId, placeholder]])), 0);
  assert.ok(retry.journal.local.cooking.every(item => !item.photoUnavailable && item.photoId === placeholder));

  const fileSource = readFileSync(join(__dirname, '../entry/src/main/ets/data/JournalFile.ets'), 'utf8');
  const exporter = fileSource.slice(fileSource.indexOf('export async function exportJournalV4'),
    fileSource.indexOf('export async function exportCsv')).replace('export async', 'async');
  let reads = 0;
  let written;
  const env = { ...context, ...backup, NAME: '/journal', fs: { accessSync: () => false },
    util: { Base64Helper: class {} }, storedMealPhotoBytes() { reads++; throw Error('unexpected file access'); },
    writeBackupDocument: async (_ctx, _name, text) => { written = JSON.parse(text); return true; } };
  const exportV4 = runInNewContext(stripTypeScriptTypes(exporter + '\nexportJournalV4'), env);
  const result = await exportV4({ filesDir: 'test' }, stale.journal);
  assert.equal(reads, 0);
  assert.equal(result.photosUnavailable, 1);
  assert.equal(written.manifest.media[0].included, false);
  assert.equal(written.manifest.media[0].data, undefined);
});

test('photo IDs skip current, staged and reserved names and fail closed on exhausted retries', () => {
  const fixed = [0.25, 0.5, 0.75, 0.125];
  const id = value => '1798100000000-' + value.toString(36).slice(2, 8).padEnd(6, '0');
  const reserved = new Set([id(0.25)]);
  const existing = ['/files/meal-photos/' + id(0.5) + '.png', '/cache/restore-meal-' + id(0.75) + '.webp'];
  photoContext.Date = { now: () => 1798100000000 };
  photoContext.Math = { random: () => fixed.shift() ?? 0.125 };
  photoContext.fs = { accessSync: name => existing.includes(name) };
  assert.equal(photo.newMealPhotoId('/files', reserved, '/cache'), id(0.125));
  assert.throws(() => photo.newMealPhotoId('/files', reserved, '/cache'), /编号/);
});

test('replacing a stale reference never removes a foreign file; replacing an owned photo still cleans it', () => {
  const today = readFileSync(join(__dirname, '../entry/src/main/ets/pages/Today.ets'), 'utf8');
  const methods = ['openQuickMealForm', 'saveQuickMeal'].map(name => {
    const start = today.indexOf('  private ' + name + '(');
    assert.notEqual(start, -1);
    return today.slice(start, today.indexOf('\n  }', start) + 4);
  });
  const removed = [];
  const Page = runInNewContext(stripTypeScriptTypes('(class { ' + methods.join('\n') + ' })'), {
    mealSlot: () => true, validDay: () => true,
    updateJournal: () => ({ local: { cooking: [] } }),
    removeStoredMealPhoto: (_folder, id) => removed.push(id),
  });
  for (const unavailable of [true, false]) {
    const data = journal();
    const row = data.local.cooking[0];
    row.photoUnavailable = unavailable;
    const page = Object.assign(new Page(), { data, today: row.day, slotName: () => '晚餐' });
    page.openQuickMealForm(row);
    assert.equal(Boolean(page.quickMealPhotoMime), !unavailable);
    page.quickMealPhotoId = '1798100000000-new123';
    page.quickMealPhotoMime = row.photoMime;
    page.quickMealPhotoChanged = true;
    page.saveQuickMeal();
    assert.equal(page.page, 'history', page.message);
    assert.deepEqual(removed, unavailable ? [] : [row.photoId]);
  }
});

test('quick-meal delete and undo keeps photo cleanup references and v4/legacy compatibility', () => {
  const data = journal();
  const snapshot = JSON.stringify(data.local.cooking[0]);
  const deleted = JSON.parse(JSON.stringify(data));
  deleted.local.cooking = deleted.local.cooking.filter(row => row.id !== 'meal-a');
  assert.equal(deleted.local.cooking.length, 0);
  assert.equal(backup.recordsForPhoto(deleted, '1798099999999-abc123').length, 0);
  assert.equal(deleted.life.states[0].mood, 3);

  const restored = deleted;
  restored.local.cooking.push(JSON.parse(snapshot));
  assert.equal(backup.recordsForPhoto(restored, '1798099999999-abc123').length, 1);
  const row = restored.local.cooking[0];
  assert.equal(row.id, 'meal-a');
  assert.equal(row.photoId, '1798099999999-abc123');
  assert.equal(row.photoMime, 'image/jpeg');
  assert.equal(row.selfCooked, false);

  const legacy = backup.legacyJournalWithoutPhotos(restored);
  assert.equal(legacy.local.cooking.length, 1);
  assert.equal(legacy.local.cooking[0].id, 'meal-a');
  assert.equal(legacy.local.cooking[0].manualMealName, '未填写餐食');
  assert.equal(legacy.local.cooking[0].photoId, undefined);
  assert.equal(legacy.life.states[0].mood, 3);

  const item = { photoId: '1798099999999-abc123', recordIds: ['meal-a'], mime: 'image/jpeg', byteLength: 1,
    sha256: '0'.repeat(64), included: true, data: 'AA==' };
  const parsed = backup.parseJournalBackup(JSON.stringify({ format: 'yewuchen-journal-backup', packageVersion: 4,
    journal: restored, manifest: { schemaVersion: 1, media: [item] } }));
  assert.equal(parsed.v4.manifest.media.length, 1);
  assert.deepEqual(parsed.v4.manifest.media[0].recordIds, ['meal-a']);
  assert.equal(parsed.v4.manifest.media[0].included, true);

  const missing = backup.parseJournalBackup(JSON.stringify({ format: 'yewuchen-journal-backup', packageVersion: 4,
    journal: restored, manifest: { schemaVersion: 1, media: [item] } }));
  assert.equal(backup.markRestoredPhotoReferences(missing.journal, new Map()), 1);
  const missingRow = missing.journal.local.cooking[0];
  assert.equal(missingRow.photoUnavailable, true);
  assert.equal(missingRow.photoId, '1798099999999-abc123');
  assert.equal(missingRow.photoMime, 'image/jpeg');
  assert.equal(missingRow.id, 'meal-a');
  assert.equal(missingRow.manualMealName, undefined);
  assert.equal(missingRow.selfCooked, false);
  assert.equal(missing.journal.life.states[0].mood, 3);
});
