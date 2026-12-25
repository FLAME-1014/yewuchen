// Local file transfer helpers. User data stays in the mini-program's USER_DATA_PATH
// and the existing Journal v3 / shared life-v1 formats; this module never calls wx.request.
var state = require('./state');
var model = require('./journal');
var storage = require('./storage');
var personal = require('./personal-recipes');
var mealMedia = require('./meal-media');

var LIFE_KIND = 'yewuchen-life-transfer';
var MAX_IMPORT_BYTES = 16 * 1024 * 1024;
var JOURNAL_KEYS = ['version', 'entries', 'meals', 'favorites', 'plans', 'local', 'life'];
var PERSONAL_BACKUP_KEY = 'personal';
var TRANSFER_PENDING_KEY = 'transfer.commit-pending';
var LIFE_KEYS = ['goals', 'health', 'plans', 'series', 'occurrences', 'states'];

function record(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function hasOwn(value, key) { return Object.prototype.hasOwnProperty.call(value, key); }
function text(value) { return typeof value === 'string' && value.trim().length > 0; }
function integer(value, min, max) { return typeof value === 'number' && isFinite(value) && Math.floor(value) === value && value >= min && value <= max; }
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function onlyKeys(value, keys) { return record(value) && Object.keys(value).every(function (key) { return keys.indexOf(key) >= 0; }); }
function fail(message, code) {
  var error = new Error(message);
  error.code = code || 'invalid-file';
  return error;
}
function hash(value) {
  var first = 2166136261;
  var second = 5381;
  for (var i = 0; i < value.length; i++) {
    var code = value.charCodeAt(i);
    first = Math.imul(first ^ code, 16777619) >>> 0;
    second = (Math.imul(second, 33) ^ code) >>> 0;
  }
  return first.toString(16) + '-' + second.toString(16);
}
function snapshotPersonalRaw(personalState) {
  return { rawRecipes: personalState.rawRecipes, rawDrafts: personalState.rawDrafts };
}
function captureLocalSnapshot() {
  var recovery = recoverPendingTransaction();
  if (!recovery.ok) { throw fail(recovery.error.message, 'recovery-pending'); }
  var journalResult = state.readJournal();
  if (!journalResult || journalResult.error || !journalResult.journal) {
    throw journalResult && journalResult.error ? journalResult.error : fail('本机资料读取失败，未开始预览', 'read-failed');
  }
  var personalState = personal.readTransferState();
  if (!personalState.ok) { throw fail(personalState.error || '本机菜谱或草稿读取失败，未开始预览', 'read-failed'); }
  var journalSnapshot = JSON.stringify(journalResult.journal);
  return { journal: journalResult.journal, personal: { recipes: personalState.recipes, drafts: personalState.drafts },
    personalSnapshot: snapshotPersonalRaw(personalState), journalSnapshot: journalSnapshot, journalHash: hash(journalSnapshot) };
}

function canonical(value) {
  if (Array.isArray(value)) { return value.map(canonical); }
  if (!record(value)) { return value; }
  var result = {};
  Object.keys(value).sort().forEach(function (key) { result[key] = canonical(value[key]); });
  return result;
}
function same(left, right) { return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right)); }
function sameHealthExceptId(left, right) {
  var a = clone(left);
  var b = clone(right);
  delete a.id;
  delete b.id;
  return same(a, b);
}
function rejectConflictingDuplicates(rows, keyOf, equal, message) {
  var firstByKey = Object.create(null);
  (rows || []).forEach(function (row) {
    var key = keyOf(row);
    if (key === null || key === undefined) { return; }
    if (hasOwn(firstByKey, key) && !equal(firstByKey[key], row)) { throw fail(message, 'schema-invalid'); }
    if (!hasOwn(firstByKey, key)) { firstByKey[key] = row; }
  });
}

function parseJson(input, label) {
  try { return typeof input === 'string' ? JSON.parse(input) : clone(input); }
  catch (error) { throw fail((label || '文件') + '不是有效 JSON，原有资料未更改', 'corrupt'); }
}

function validClock(value) { return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
function validLifeGoals(value) {
  return onlyKeys(value, ['waterMl', 'sleepMinutes', 'workoutMinutes']) &&
    integer(value.waterMl, 500, 5000) && value.waterMl % 250 === 0 &&
    integer(value.sleepMinutes, 240, 720) && value.sleepMinutes % 30 === 0 &&
    integer(value.workoutMinutes, 10, 120) && value.workoutMinutes % 5 === 0;
}
function validLifeHealth(value) {
  if (!onlyKeys(value, ['id', 'kind', 'day', 'amount', 'label', 'start', 'end', 'zoneId', 'source', 'sourceId']) ||
    !text(value.id) || !model.validDay(value.day) || !integer(value.amount, 1, 1000000) ||
    typeof value.label !== 'string' || typeof value.start !== 'string' || typeof value.end !== 'string' ||
    ((value.source === undefined) !== (value.sourceId === undefined)) ||
    (value.zoneId !== undefined && !text(value.zoneId)) ||
    (value.source !== undefined && (!text(value.source) || !text(value.sourceId)))) { return false; }
  if (value.kind === 'water') { return value.amount <= 2000 && value.label === '' && value.start === '' && value.end === ''; }
  if (value.kind === 'workout') { return value.amount <= 300 && text(value.label) && value.start === '' && value.end === ''; }
  return value.kind === 'sleep' && value.amount >= 30 && value.amount <= 840 && value.label === '' &&
    validClock(value.start) && validClock(value.end) && value.start !== value.end;
}
function validLifePlan(value) {
  return onlyKeys(value, ['id', 'day', 'title', 'done']) && text(value.id) && model.validDay(value.day) &&
    text(value.title) && typeof value.done === 'boolean';
}
function validWeekdays(value) {
  return Array.isArray(value) && value.length > 0 && value.every(function (day, index) {
    return integer(day, 1, 7) && value.indexOf(day) === index;
  });
}
function validLifeSeries(value) {
  return onlyKeys(value, ['id', 'title', 'kind', 'startDay', 'endDay', 'weekdays']) && text(value.id) && text(value.title) &&
    (value.kind === 'plan' || value.kind === 'habit') && model.validDay(value.startDay) &&
    (value.endDay === '' || (model.validDay(value.endDay) && value.endDay >= value.startDay)) && validWeekdays(value.weekdays);
}
function dayWeekday(day) {
  var date = new Date(day + 'T12:00:00');
  var weekday = date.getDay();
  return weekday === 0 ? 7 : weekday;
}
function seriesIncludesDay(series, day) {
  return day >= series.startDay && (series.endDay === '' || day <= series.endDay) && series.weekdays.indexOf(dayWeekday(day)) >= 0;
}
function validLifeOccurrence(value) {
  return onlyKeys(value, ['seriesId', 'day', 'status']) && text(value.seriesId) && model.validDay(value.day) &&
    (value.status === 'done' || value.status === 'skipped');
}
function validLifeState(value) {
  return onlyKeys(value, ['day', 'mood', 'energy', 'note']) && model.validDay(value.day) &&
    (value.mood === null || integer(value.mood, 1, 5)) && (value.energy === null || integer(value.energy, 1, 5)) &&
    typeof value.note === 'string' && (value.mood !== null || value.energy !== null || text(value.note));
}

// Validates the checked-in shared/transfer/life-v1.schema.json contract and
// HarmonyOS LifeTransfer's cross-record constraints before any preview or write.
function validateLifeTransfer(input, options) {
  var parsed = parseJson(input, '生活资料文件');
  if (!onlyKeys(parsed, ['kind', 'version', 'data']) || parsed.kind !== LIFE_KIND || parsed.version !== 1 ||
    !onlyKeys(parsed.data, LIFE_KEYS) || Object.keys(parsed.data).length === 0) {
    throw fail('生活资料文件类型、版本或字段不受支持，原有资料未更改', 'unsupported-version');
  }
  var data = parsed.data;
  if ((data.goals !== undefined && !validLifeGoals(data.goals)) ||
    (data.health !== undefined && (!Array.isArray(data.health) || !data.health.every(validLifeHealth))) ||
    (data.plans !== undefined && (!Array.isArray(data.plans) || !data.plans.every(validLifePlan))) ||
    (data.series !== undefined && (!Array.isArray(data.series) || !data.series.every(validLifeSeries))) ||
    (data.occurrences !== undefined && (!Array.isArray(data.occurrences) || !data.occurrences.every(validLifeOccurrence))) ||
    (data.states !== undefined && (!Array.isArray(data.states) || !data.states.every(validLifeState))) ||
    ((data.series === undefined) !== (data.occurrences === undefined))) {
    throw fail('生活资料字段不符合 life-v1 契约，原有资料未更改', 'schema-invalid');
  }
  if (!(options && options.allowConflictingSources)) {
    rejectConflictingDuplicates(data.health, function (row) { return row.id; }, same,
      '文件含同一健康记录 ID 的不同内容，原有资料未更改');
    rejectConflictingDuplicates(data.health, function (row) {
      return row.source === undefined ? null : JSON.stringify([row.source, row.sourceId]);
    }, sameHealthExceptId, '文件含同一来源 ID 的不同健康内容，原有资料未更改');
  }
  // The data-tools preview accepts health ID/source conflicts and resolves them
  // locally so users can see and review every preserved conflict.
  rejectConflictingDuplicates(data.plans, function (row) { return row.id; }, same,
    '文件含同一计划 ID 的不同内容，原有资料未更改');
  rejectConflictingDuplicates(data.states, function (row) { return row.day; }, same,
    '文件含同一天状态记录的不同内容，原有资料未更改');
  var seriesById = Object.create(null);
  (data.series || []).forEach(function (series) {
    if (hasOwn(seriesById, series.id) && !same(seriesById[series.id], series)) {
      throw fail('文件含重复的循环规则 ID，但内容不同，原有资料未更改', 'schema-invalid');
    }
    if (!hasOwn(seriesById, series.id)) { seriesById[series.id] = series; }
  });
  var occurrenceByKey = Object.create(null);
  (data.occurrences || []).forEach(function (occurrence) {
    var series = seriesById[occurrence.seriesId];
    if (!series) { throw fail('发生记录引用了文件中不存在的循环规则', 'schema-invalid'); }
    if (!seriesIncludesDay(series, occurrence.day)) { throw fail('发生记录日期不在对应规则的日期或重复星期内', 'schema-invalid'); }
    var key = occurrence.seriesId + ':' + occurrence.day;
    if (hasOwn(occurrenceByKey, key) && !same(occurrenceByKey[key], occurrence)) {
      throw fail('文件含重复的发生记录，但内容不同，原有资料未更改', 'schema-invalid');
    }
    if (!hasOwn(occurrenceByKey, key)) { occurrenceByKey[key] = occurrence; }
  });
  return parsed;
}

function lifeFlags(selected, key) { return !!selected && selected[key] === true; }
function copyHealth(row) {
  var result = { id: row.id, kind: row.kind === 'sport' ? 'workout' : row.kind, day: row.day,
    amount: row.amount, label: row.label, start: row.start, end: row.end };
  if (row.zoneId !== undefined) { result.zoneId = row.zoneId; }
  if (row.source !== undefined) { result.source = row.source; result.sourceId = row.sourceId; }
  return result;
}
function makeLifeTransfer(journal, selected) {
  if (!model.validate(journal)) { throw fail('本机资料无效，不能安全导出生活资料', 'corrupt'); }
  var flags = selected || {};
  var data = {};
  if (lifeFlags(flags, 'goals')) {
    data.goals = { waterMl: journal.local.waterGoalMl || 2000, sleepMinutes: journal.local.sleepGoalMinutes,
      workoutMinutes: journal.local.workoutGoalMinutes };
  }
  if (lifeFlags(flags, 'health')) {
    data.health = journal.entries.filter(function (row) { return row.kind === 'water' || row.kind === 'sleep' || row.kind === 'sport'; }).map(copyHealth);
  }
  if (lifeFlags(flags, 'plans')) {
    data.plans = journal.plans.map(function (row) { return { id: row.id, day: row.day, title: row.title, done: row.done }; });
  }
  if (lifeFlags(flags, 'series')) {
    data.series = journal.life.series.map(function (row) { return { id: row.id, title: row.title, kind: row.kind,
      startDay: row.startDay, endDay: row.endDay, weekdays: row.weekdays.slice() }; });
    data.occurrences = journal.life.occurrences.map(function (row) { return { seriesId: row.seriesId, day: row.day, status: row.status }; });
  }
  if (lifeFlags(flags, 'states')) {
    data.states = journal.life.states.map(function (row) { return { day: row.day, mood: row.mood, energy: row.energy, note: row.note }; });
  }
  if (Object.keys(data).length === 0) { throw fail('请至少选择一类生活资料', 'empty-selection'); }
  if (data.goals && !validLifeGoals(data.goals)) {
    throw fail('本机目标超出 life-v1 范围；请先调整目标，或导出完整本机备份', 'schema-invalid');
  }
  if (data.health && data.health.some(function (row) { return !validLifeHealth(row); })) {
    throw fail('部分健康记录超出 life-v1 范围；请使用完整本机备份保存这些记录', 'schema-invalid');
  }
  return validateLifeTransfer({ kind: LIFE_KIND, version: 1, data: data }, { allowConflictingSources: true });
}

function detail(category, id, day, title, status, reason) {
  return { key: category + ':' + (id || '') + ':' + (day || '') + ':' + status, category: category,
    id: id || '', day: day || '', title: title || '', status: status, reason: reason };
}
function mergeRows(incoming, existing, keyOf, category, describe, details) {
  var rows = existing.slice();
  var added = 0;
  var duplicates = 0;
  var conflicts = 0;
  incoming.forEach(function (row) {
    var prior = rows.filter(function (item) { return keyOf(item) === keyOf(row); })[0];
    if (!prior) {
      rows.push(row); added++;
      details.push(detail(category, keyOf(row), describe.day(row), describe.title(row), '新增', '添加到本机'));
    } else if (same(prior, row)) {
      duplicates++;
      details.push(detail(category, keyOf(row), describe.day(row), describe.title(row), '重复', '相同内容已存在，跳过'));
    } else {
      conflicts++;
      details.push(detail(category, keyOf(row), describe.day(row), describe.title(row), '冲突', '相同标识内容不同，保留本机'));
    }
  });
  return { rows: rows, added: added, duplicates: duplicates, conflicts: conflicts };
}
function previewLifeTransfer(current, document, selected, personalSnapshot) {
  if (!model.validate(current)) { throw fail('本机资料读取或校验失败，未应用导入', 'corrupt'); }
  var parsed = validateLifeTransfer(document, { allowConflictingSources: true });
  var flags = selected || {};
  var next = clone(current);
  var added = 0;
  var duplicates = 0;
  var conflicts = 0;
  var conflictDays = [];
  var details = [];
  var data = parsed.data;
  function accept(key) { return lifeFlags(flags, key) && hasOwn(data, key); }

  if (accept('goals')) {
    next.local.waterGoalMl = data.goals.waterMl;
    next.local.sleepGoalMinutes = data.goals.sleepMinutes;
    next.local.workoutGoalMinutes = data.goals.workoutMinutes;
    details.push(detail('每日目标', 'goals', '', '饮水、睡眠、运动目标', '覆盖', '所选目标会替换本机目标'));
  }
  if (accept('health')) {
    var incomingHealth = data.health.map(function (row) {
      var item = { id: row.id, kind: row.kind === 'workout' ? 'sport' : row.kind, day: row.day,
        amount: row.amount, label: row.label, start: row.start, end: row.end };
      if (row.zoneId !== undefined) { item.zoneId = row.zoneId; }
      if (row.source !== undefined) { item.source = row.source; item.sourceId = row.sourceId; }
      return item;
    });
    var healthRows = next.entries.slice();
    incomingHealth.forEach(function (row) {
      var prior = healthRows.filter(function (item) { return item.id === row.id; })[0];
      var source = row.source === undefined ? null : healthRows.filter(function (item) {
        return item.source === row.source && item.sourceId === row.sourceId;
      })[0];
      var title = row.kind === 'water' ? '饮水 ' + row.amount + ' mL' : row.kind === 'sleep' ?
        '睡眠 ' + row.start + '–' + row.end + ' · ' + row.amount + ' 分钟' : row.label + ' ' + row.amount + ' 分钟';
      if (prior) {
        if (same(prior, row)) { duplicates++; details.push(detail('健康记录', row.id, row.day, title, '重复', '相同 ID 与内容已存在，跳过')); }
        else { conflicts++; conflictDays.push(row.day); details.push(detail('健康记录', row.id, row.day, title, '冲突', '相同 ID 内容不同，保留本机')); }
      } else if (source) {
        if (sameHealthExceptId(source, row)) {
          duplicates++; details.push(detail('健康记录', row.id, row.day, title, '重复', '稳定来源 ID 与内容已存在，跳过'));
        } else {
          conflicts++; conflictDays.push(row.day);
          details.push(detail('健康记录', row.id, row.day, title, '冲突', '稳定来源 ID 内容不同，保留本机'));
        }
      } else if (row.kind === 'sleep' && healthRows.some(function (item) { return item.kind === 'sleep' && item.day === row.day; })) {
        conflicts++; conflictDays.push(row.day); details.push(detail('健康记录', row.id, row.day, title, '冲突', '同日起床日已有睡眠，保留本机'));
      } else {
        healthRows.push(row); added++; details.push(detail('健康记录', row.id, row.day, title, '新增', '添加到本机'));
      }
    });
    next.entries = healthRows;
  }
  if (accept('plans')) {
    var planDetailStart = details.length;
    var plans = mergeRows(data.plans, next.plans, function (row) { return row.id; }, '单次计划', {
      day: function (row) { return row.day; }, title: function (row) { return row.title; }
    }, details);
    next.plans = plans.rows; added += plans.added; duplicates += plans.duplicates; conflicts += plans.conflicts;
    details.slice(planDetailStart).forEach(function (row) { if (row.status === '冲突' && row.day) { conflictDays.push(row.day); } });
  }
  if (accept('series')) {
    var oldLife = next.life;
    var rejectedSeries = Object.create(null);
    var seriesRows = oldLife.series.slice();
    data.series.forEach(function (row) {
      var prior = seriesRows.filter(function (item) { return item.id === row.id; })[0];
      if (!prior) {
        seriesRows.push(row); added++; details.push(detail('重复规则', row.id, row.startDay, row.title, '新增', '规则添加到本机'));
      } else if (same(prior, row)) {
        duplicates++; details.push(detail('重复规则', row.id, row.startDay, row.title, '重复', '相同规则已存在，跳过'));
      } else {
        conflicts++; rejectedSeries[row.id] = true; details.push(detail('重复规则', row.id, row.startDay, row.title, '冲突', '相同 ID 内容不同，保留本机'));
      }
    });
    var occurrenceRows = oldLife.occurrences.slice();
    data.occurrences.forEach(function (row) {
      var key = row.seriesId + ':' + row.day;
      var occurrence = { id: key, seriesId: row.seriesId, day: row.day, status: row.status };
      var prior = occurrenceRows.filter(function (item) { return item.id === key; })[0];
      var seriesConflict = !!rejectedSeries[row.seriesId];
      if (seriesConflict) {
        conflicts++; conflictDays.push(row.day); details.push(detail('发生记录', key, row.day, row.seriesId, '冲突', '所属规则冲突，保留本机'));
      } else if (!prior) {
        occurrenceRows.push(occurrence); added++; details.push(detail('发生记录', key, row.day, row.seriesId, '新增', '添加到本机'));
      } else if (same(prior, occurrence)) {
        duplicates++; details.push(detail('发生记录', key, row.day, row.seriesId, '重复', '相同记录已存在，跳过'));
      } else {
        conflicts++; conflictDays.push(row.day); details.push(detail('发生记录', key, row.day, row.seriesId, '冲突', '相同日期状态不同，保留本机'));
      }
    });
    next.life.series = seriesRows;
    next.life.occurrences = occurrenceRows;
  }
  if (accept('states')) {
    var incomingStates = data.states.map(function (row) { return { id: row.day, day: row.day, mood: row.mood, energy: row.energy, note: row.note }; });
    var states = mergeRows(incomingStates, next.life.states, function (row) { return row.day; }, '每日状态', {
      day: function (row) { return row.day; }, title: function () { return '心情、精力与短记'; }
    }, details);
    next.life.states = states.rows; added += states.added; duplicates += states.duplicates; conflicts += states.conflicts;
    data.states.forEach(function (row) {
      var prior = current.life.states.filter(function (item) { return item.day === row.day; })[0];
      if (prior && !same(prior, { id: row.day, day: row.day, mood: row.mood, energy: row.energy, note: row.note })) { conflictDays.push(row.day); }
    });
  }
  details.forEach(function (row, index) { row.key = 'detail-' + index; });
  return { journal: next, added: added, duplicates: duplicates, conflicts: conflicts,
    conflictDays: conflictDays.filter(function (day, index, all) { return all.indexOf(day) === index; }), details: details,
    baseSnapshot: JSON.stringify(current), baseJournalHash: hash(JSON.stringify(current)),
    basePersonalSnapshot: personalSnapshot === undefined ? null : JSON.stringify(personalSnapshot),
    selected: clone(flags), document: parsed, payloadSnapshot: JSON.stringify(next) };
}

function validateBackup(input) {
  var raw = parseJson(input, '本机备份文件');
  if (!record(raw) || [1, 2, 3, 4].indexOf(raw.version) < 0 ||
    !onlyKeys(raw, JOURNAL_KEYS.concat([PERSONAL_BACKUP_KEY, 'media'])) ||
    (hasOwn(raw, 'media') && raw.version !== 4) ||
    (hasOwn(raw, 'media') && (!onlyKeys(raw.media, ['version', 'items']) || raw.media.version !== 1 || !Array.isArray(raw.media.items)))) {
    throw fail('完整备份版本或顶层字段不受支持，原有资料未更改', 'unsupported-version');
  }
  var hasPersonal = hasOwn(raw, PERSONAL_BACKUP_KEY);
  var personalBackup = null;
  if (hasPersonal) {
    var personalRaw = raw[PERSONAL_BACKUP_KEY];
    if (!onlyKeys(personalRaw, ['recipes', 'drafts']) || !Array.isArray(personalRaw.recipes) || !record(personalRaw.drafts) ||
      !personal.validTransferCollections(personalRaw.recipes, personalRaw.drafts) ||
      personalRaw.recipes.some(function (row) { return row.photoPath !== null; }) ||
      Object.keys(personalRaw.drafts).some(function (key) { return personalRaw.drafts[key].photoPath !== null; })) {
      throw fail('完整备份中的个人菜谱或草稿无效，照片图片不在备份范围内', 'schema-invalid');
    }
    personalBackup = personal.exportTransferState(personalRaw.recipes, personalRaw.drafts);
  }
  var sourceVersion = raw.version;
  var hasLife = hasOwn(raw, 'life');
  var journal = clone(raw);
  delete journal.personal;
  delete journal.media;
  if (journal.version === 1 && journal.plans === undefined) { journal.plans = []; }
  if (journal.version < 3) { journal.local = model.newJournal().local; }
  if (journal.life === undefined) { journal.life = model.newJournal().life; }
  journal.version = 3;
  if (!model.validate(journal)) { throw fail('完整备份不符合 Journal schema，原有资料未更改', 'schema-invalid'); }
  var source = clone(raw);
  if (sourceVersion === 4 && !hasOwn(source, 'media')) { source.media = { version: 1, items: [] }; }
  if (personalBackup) { source.personal = clone(personalBackup); }
  return { sourceVersion: sourceVersion, hasLife: hasLife, hasPersonal: hasPersonal, hasMedia: sourceVersion >= 4,
    source: source, journal: journal, personal: personalBackup, media: source.media || null };
}
function stripMealPhotos(journal) {
  var result = clone(journal);
  delete result.media;
  result.local.cooking.forEach(function (row) {
    delete row.photoId; delete row.photoMime; delete row.photoUnavailable;
  });
  return result;
}
function makeBackupDocument(journal, personalCollections) {
  if (!model.validate(journal) || !personalCollections ||
    !personal.validTransferCollections(personalCollections.recipes, personalCollections.drafts)) {
    throw fail('本机 Journal、个人菜谱或草稿读取失败，不能安全导出', 'corrupt');
  }
  var backup = stripMealPhotos(journal);
  backup.version = 3;
  backup.personal = personal.exportTransferState(personalCollections.recipes, personalCollections.drafts);
  return validateBackup(backup).source;
}
function makeFullBackupDocument(journal, personalCollections, options) {
  if (!model.validate(journal) || !personalCollections ||
    !personal.validTransferCollections(personalCollections.recipes, personalCollections.drafts)) {
    return Promise.reject(fail('本机 Journal、个人菜谱或草稿读取失败，不能安全导出', 'corrupt'));
  }
  return mealMedia.collectManifest(journal, options).then(function (collected) {
    var backup = collected.journal;
    backup.version = 4;
    backup.personal = personal.exportTransferState(personalCollections.recipes, personalCollections.drafts);
    backup.media = collected.media;
    return validateBackup(backup).source;
  });
}
function lifeCount(journal) {
  return { health: journal.entries.length, meals: journal.meals.length, favorites: journal.favorites.length,
    plans: journal.plans.length, recipes: journal.local.recipes.length, cooking: journal.local.cooking.length,
    series: journal.life.series.length, occurrences: journal.life.occurrences.length, states: journal.life.states.length,
    reminders: journal.life.reminders.length };
}
function goalText(journal) {
  return '饮水 ' + ((journal.local.waterGoalMl || 2000) / 1000) + ' L · 睡眠 ' + (journal.local.sleepGoalMinutes / 60) +
    ' 小时 · 运动 ' + journal.local.workoutGoalMinutes + ' 分钟';
}
function previewBackupRestore(current, backup, currentPersonal) {
  if (!model.validate(current)) { throw fail('当前本机资料损坏或无法读取；为保护旧资料，未开始恢复', 'corrupt'); }
  var checked = backup && backup.source ? validateBackup(backup.source) : validateBackup(backup);
  var restored = clone(checked.journal);
  if (checked.sourceVersion < 2) { restored.plans = clone(current.plans); }
  if (checked.sourceVersion < 3) { restored.local = clone(current.local); }
  var mediaStatus = { available: 0, missing: 0 };
  if (checked.sourceVersion >= 4) {
    mediaStatus = mealMedia.manifestAvailability(restored, checked.media);
  }
  restored.local.cooking.forEach(function (row) {
    if (row.photoId && checked.sourceVersion >= 3) {
      var available = checked.sourceVersion >= 4 && !!mediaStatus.validPhotoIds[row.photoId];
      row.photoUnavailable = !available;
    }
  });
  if (!checked.hasLife) { restored.life = clone(current.life); }
  else {
    restored.life.reminders = restored.life.reminders.map(function (rule) {
      var next = clone(rule);
      next.enabled = false;
      delete next.preferSystem;
      delete next.systemReminderId;
      delete next.snoozeUntil;
      delete next.handledDay;
      return next;
    });
  }
  if (!model.validate(restored)) { throw fail('备份恢复后的资料未通过本机 schema 校验，旧资料未更改', 'schema-invalid'); }
  var personalTarget = checked.hasPersonal ? clone(checked.personal) : null;
  var currentPersonalData = currentPersonal && currentPersonal.personal ? currentPersonal.personal : null;
  if (currentPersonalData && !personal.validTransferCollections(currentPersonalData.recipes, currentPersonalData.drafts)) {
    throw fail('本机菜谱或草稿无效，未开始恢复', 'corrupt');
  }
  if (personalTarget && !personal.validTransferCollections(personalTarget.recipes, personalTarget.drafts)) {
    throw fail('备份中的个人菜谱或草稿无效，未开始恢复', 'schema-invalid');
  }
  var before = lifeCount(current);
  var after = lifeCount(restored);
  var rows = [
    { label: '健康记录', before: before.health, after: after.health },
    { label: '餐食与进行中的烹饪', before: before.meals, after: after.meals },
    { label: '收藏菜谱', before: before.favorites, after: after.favorites },
    { label: '单次计划', before: before.plans, after: after.plans },
    { label: '本机菜谱', before: before.recipes, after: after.recipes },
    { label: '独立个人菜谱', before: currentPersonalData ? currentPersonalData.recipes.length : '未读取',
      after: personalTarget ? personalTarget.recipes.length : (currentPersonalData ? currentPersonalData.recipes.length : '保持不变') },
    { label: '菜谱草稿', before: currentPersonalData ? Object.keys(currentPersonalData.drafts).length : '未读取',
      after: personalTarget ? Object.keys(personalTarget.drafts).length : (currentPersonalData ? Object.keys(currentPersonalData.drafts).length : '保持不变') },
    { label: '做菜打卡', before: before.cooking, after: after.cooking },
    { label: '重复规则与发生记录', before: before.series + ' / ' + before.occurrences, after: after.series + ' / ' + after.occurrences },
    { label: '每日状态短记', before: before.states, after: after.states },
    { label: '提醒规则', before: before.reminders, after: after.reminders },
    { label: '每日目标', before: goalText(current), after: goalText(restored) }
  ];
  var journalSnapshot = JSON.stringify(current);
  var photoReferenceCount = restored.local.cooking.filter(function (row) { return !!row.photoId; }).length;
  var mediaSummary;
  if (checked.sourceVersion >= 4) {
    mediaSummary = '餐次照片按 v4 清单校验；缺失或损坏时保留餐次并标为附件不可用。';
  } else if (checked.sourceVersion === 3) {
    mediaSummary = 'v3 JSON-only 备份不含照片字节，照片图片文件不包含在该 JSON-only 导出或恢复文件中；' +
      (photoReferenceCount ? photoReferenceCount + ' 条带照片引用的餐次会保留记录并标为附件不可用。' :
        '本次没有餐次照片引用需要处理。');
  } else {
    mediaSummary = 'v1/v2 旧备份不含本机做菜打卡分类；本机现有做菜打卡及照片状态保持原样。';
  }
  if (checked.sourceVersion >= 4) { rows.push({ label: '餐次照片附件', before: '本机文件', after: mediaStatus.available + ' 可用 / ' + mediaStatus.missing + ' 不可用' }); }
  return { journal: restored, personalTarget: personalTarget, sourceVersion: checked.sourceVersion, rows: rows,
    mediaManifest: checked.media, mediaSnapshot: JSON.stringify(checked.media), mediaStatus: mediaStatus,
    summary: '完整备份 v' + checked.sourceVersion + ' 将覆盖预览所列本机资料；提交前会先保存当前 Journal 作为内部旧库备份。' +
      (checked.hasLife ? '备份中的提醒会暂停，需重新启用。' : '旧备份未包含生活规则，现有规则会保留。') +
      (checked.hasPersonal ? '个人菜谱与草稿一并恢复。' : '该旧备份未包含独立个人菜谱与草稿，现有内容会保留。') +
      mediaSummary,
    baseSnapshot: journalSnapshot, baseJournalHash: hash(journalSnapshot),
    basePersonalSnapshot: currentPersonal && currentPersonal.personalSnapshot ?
      JSON.stringify(currentPersonal.personalSnapshot) : null, payloadSnapshot: JSON.stringify({ journal: restored, personal: personalTarget }) };
}

function recoverPendingTransaction() {
  var marker;
  try { marker = storage.readStrict(TRANSFER_PENDING_KEY, null); }
  catch (error) { return { ok: false, error: fail('读取迁移恢复标记失败；请勿继续保存数据', 'recovery-pending') }; }
  if (marker === null) { return { ok: true, error: null }; }
  if (!record(marker) || marker.version !== 1 || !model.validate(marker.journal) || !model.validate(marker.nextJournal) ||
    !record(marker.personal) || !(marker.personal.rawRecipes === null || Array.isArray(marker.personal.rawRecipes) || typeof marker.personal.rawRecipes === 'string') ||
    !(marker.personal.rawDrafts === null || record(marker.personal.rawDrafts) || typeof marker.personal.rawDrafts === 'string') ||
    !(marker.nextPersonal === null || (record(marker.nextPersonal) &&
      personal.validTransferCollections(marker.nextPersonal.recipes, marker.nextPersonal.drafts))) ||
    ['pending', 'committed'].indexOf(marker.phase) < 0) {
    return { ok: false, error: fail('迁移恢复标记无效；数据写入已暂停，请保留当前资料并重试', 'recovery-pending') };
  }
  var transactionCommitted = marker.phase === 'committed';
  try {
    if (marker.phase === 'pending') {
      var journalNow = state.readJournal();
      if (journalNow.error) { throw journalNow.error; }
      var sameAsBefore = JSON.stringify(journalNow.journal) === JSON.stringify(marker.journal);
      var sameAsTarget = JSON.stringify(journalNow.journal) === JSON.stringify(marker.nextJournal);
      var personalMatchesTarget = true;
      if (marker.nextPersonal) {
        var personalNow = personal.readTransferState(true);
        personalMatchesTarget = !!personalNow.ok && JSON.stringify(personalNow.recipes) === JSON.stringify(marker.nextPersonal.recipes) &&
          JSON.stringify(personalNow.drafts) === JSON.stringify(marker.nextPersonal.drafts);
      }
      transactionCommitted = sameAsTarget && (!marker.nextPersonal || personalMatchesTarget);
      if (!transactionCommitted) {
        // Restore the prior Journal only when it still equals this transaction's
        // target; unrelated Journal edits made after interruption are left intact.
        if (sameAsTarget && !sameAsBefore) {
          var restoredJournal = state.writeJournal(marker.journal);
          if (!restoredJournal.ok) { throw restoredJournal.error || new Error('Journal 回滚失败'); }
        }
        var restoredPersonal = personal.restoreTransferState(marker.personal.rawRecipes, marker.personal.rawDrafts);
        if (!restoredPersonal.ok) { throw restoredPersonal.error || new Error('菜谱草稿回滚失败'); }
      }
    }
    storage.remove(TRANSFER_PENDING_KEY);
    return { ok: true, error: null, committed: transactionCommitted };
  } catch (error) {
    return { ok: false, committed: transactionCommitted, error: fail('部分提交尚未恢复，恢复标记仍保留；再次打开数据工具会重试恢复。' +
      (error && error.message ? ' ' + error.message : ''), 'recovery-pending') };
  }
}
function applyJournalPreview(preview, staleMessage) {
  if (!preview || !preview.journal || typeof preview.baseSnapshot !== 'string') {
    return { ok: false, error: { code: 'invalid-preview', message: '预览已失效，请重新选择文件' } };
  }
  if (preview.baseJournalHash && hash(preview.baseSnapshot) !== preview.baseJournalHash) {
    return { ok: false, error: { code: 'invalid-preview', message: '预览内容已变化，请重新选择文件并核对预览' } };
  }
  var simplePayload = JSON.stringify(preview.journal);
  var compositePayload = JSON.stringify({ journal: preview.journal, personal: preview.personalTarget || null });
  if (preview.payloadSnapshot && preview.payloadSnapshot !== simplePayload && preview.payloadSnapshot !== compositePayload) {
    return { ok: false, error: { code: 'invalid-preview', message: '预览内容已变化，请重新选择文件并核对预览' } };
  }
  var recovery = recoverPendingTransaction();
  if (!recovery.ok) { return { ok: false, error: recovery.error }; }
  var latest = state.readJournal();
  if (!latest || latest.error || !latest.journal) {
    return { ok: false, error: latest && latest.error ? latest.error : { code: 'read-failed', message: '本机资料读取失败，未执行导入' } };
  }
  if (hash(JSON.stringify(latest.journal)) !== (preview.baseJournalHash || hash(preview.baseSnapshot)) ||
    JSON.stringify(latest.journal) !== preview.baseSnapshot) {
    return { ok: false, error: { code: 'stale-preview', message: staleMessage || '本机资料在预览后已变化，请重新选择文件并核对预览' } };
  }
  return state.writeJournal(preview.journal);
}
function applyCompositeBackup(preview) {
  if (!preview || !preview.journal || !hasOwn(preview, 'personalTarget') || typeof preview.baseSnapshot !== 'string' ||
    typeof preview.basePersonalSnapshot !== 'string') {
    return { ok: false, error: fail('完整备份预览已失效，请重新选择文件', 'invalid-preview') };
  }
  if (preview.baseJournalHash && hash(preview.baseSnapshot) !== preview.baseJournalHash) {
    return { ok: false, error: fail('预览内容已变化，请重新选择文件并核对预览', 'invalid-preview') };
  }
  if (preview.payloadSnapshot !== JSON.stringify({ journal: preview.journal, personal: preview.personalTarget })) {
    return { ok: false, error: fail('预览内容已变化，请重新选择文件并核对预览', 'invalid-preview') };
  }
  var recovery = recoverPendingTransaction();
  if (!recovery.ok) { return { ok: false, error: recovery.error }; }
  var latest = state.readJournal();
  if (!latest || latest.error || !latest.journal) { return { ok: false, error: latest && latest.error || fail('本机 Journal 读取失败', 'read-failed') }; }
  var personalNow = personal.readTransferState(true);
  if (!personalNow.ok) { return { ok: false, error: fail(personalNow.error, 'read-failed') }; }
  if (JSON.stringify(latest.journal) !== preview.baseSnapshot ||
    JSON.stringify(snapshotPersonalRaw(personalNow)) !== preview.basePersonalSnapshot) {
    return { ok: false, error: fail('本机 Journal、菜谱或草稿在预览后已变化，请重新选择备份并核对预览', 'stale-preview') };
  }
  var marker = { version: 1, phase: 'pending', journal: clone(latest.journal), nextJournal: clone(preview.journal),
    personal: snapshotPersonalRaw(personalNow), nextPersonal: preview.personalTarget ?
      { recipes: clone(preview.personalTarget.recipes), drafts: clone(preview.personalTarget.drafts) } : null };
  try { storage.writeChecked(TRANSFER_PENDING_KEY, marker, null); }
  catch (error) { return { ok: false, error: fail('无法安全建立本机恢复标记，未写入备份内容', 'write-failed') }; }
  if (preview.personalTarget) {
    var personalResult = personal.writeTransferState(preview.personalTarget.recipes, preview.personalTarget.drafts);
    if (!personalResult.ok) {
      var personalRecovery = recoverPendingTransaction();
      return { ok: false, error: personalRecovery.ok ? fail(personalResult.error, 'write-failed') : personalRecovery.error };
    }
  }
  var journalResult = state.writeJournal(preview.journal);
  if (!journalResult.ok) {
    var rollback = recoverPendingTransaction();
    return { ok: false, error: rollback.ok ? journalResult.error : rollback.error };
  }
  try {
    var committed = Object.assign({}, marker, { phase: 'committed' });
    storage.writeChecked(TRANSFER_PENDING_KEY, committed, marker);
  } catch (error) {
    var committedDurable = false;
    try {
      var observedMarker = storage.readStrict(TRANSFER_PENDING_KEY, null);
      committedDurable = !!observedMarker && observedMarker.phase === 'committed';
    } catch (readMarkerError) {}
    var rollbackAfterMarker = recoverPendingTransaction();
    if (rollbackAfterMarker.committed || (rollbackAfterMarker.ok && committedDurable)) {
      return { ok: true, error: rollbackAfterMarker.error || null };
    }
    return { ok: false, error: rollbackAfterMarker.ok ? fail('提交完成标记写入失败，旧 Journal、菜谱和草稿已恢复', 'write-failed') : rollbackAfterMarker.error };
  }
  try { storage.remove(TRANSFER_PENDING_KEY); }
  catch (cleanupError) { return { ok: true, error: { code: 'recovery-pending', message: '资料已写入；恢复标记清理待重试，请先勿再次导入' } }; }
  return { ok: true, error: null };
}
function applyLifePreview(preview) { return applyJournalPreview(preview, '本机资料在预览后已变化，请重新导入并核对预览'); }
function applyBackupPreview(preview) {
  if (preview && preview.sourceVersion >= 4) { return applyMediaBackupPreview(preview); }
  if (preview && typeof preview.basePersonalSnapshot === 'string') { return applyCompositeBackup(preview); }
  return applyJournalPreview(preview, '本机资料在预览后已变化，请重新选择备份并核对预览');
}
function applyMediaBackupPreview(preview) {
  if (!preview || preview.mediaSnapshot !== JSON.stringify(preview.mediaManifest) || !preview.journal ||
    preview.payloadSnapshot !== JSON.stringify({ journal: preview.journal, personal: preview.personalTarget })) {
    return Promise.resolve({ ok: false, error: fail('完整备份预览已变化，请重新选择文件并核对预览', 'invalid-preview') });
  }
  var current = state.readJournal();
  if (!current || current.error || !current.journal || JSON.stringify(current.journal) !== preview.baseSnapshot) {
    return Promise.resolve({ ok: false, error: fail('本机 Journal 在预览后已变化，请重新选择备份并核对预览', 'stale-preview') });
  }
  var validPhotoIds = preview.mediaStatus && preview.mediaStatus.validPhotoIds || Object.create(null);
  var targets = Object.keys(validPhotoIds).map(function (photoId) { return validPhotoIds[photoId]; });
  var prior = [];
  targets.forEach(function (item) {
    prior.push(mealMedia.readRaw(item.photoId, item.mime).then(function (bytes) {
      return { photoId: item.photoId, mime: item.mime, exists: true, bytes: bytes };
    }).catch(function (error) {
      var code = error && (error.errCode !== undefined ? Number(error.errCode) : Number(error.code));
      if (code === 1300002) { return { photoId: item.photoId, mime: item.mime, exists: false, bytes: null }; }
      return mealMedia.readRaw(item.photoId, item.mime).then(function (bytes) {
        return { photoId: item.photoId, mime: item.mime, exists: true, bytes: bytes };
      }).catch(function () { return { photoId: item.photoId, mime: item.mime, unknown: true, bytes: null }; });
    }));
  });
  var nextJournal = JSON.parse(JSON.stringify(preview.journal));
  function rollbackMedia(snapshots) {
    return Promise.all(snapshots.map(function (snapshot) {
      return snapshot.exists ? mealMedia.restoreSnapshot(snapshot.photoId, snapshot.mime, snapshot.bytes) :
        mealMedia.remove(snapshot.photoId, snapshot.mime);
    }));
  }
  return Promise.all(prior).then(function (snapshots) {
    if (snapshots.some(function (snapshot) { return snapshot.unknown; })) {
      return { ok: false, error: fail('现有照片文件读取失败；照片与本机资料保持不变，请重试', 'media-read-failed') };
    }
    return mealMedia.restoreManifest(nextJournal, preview.mediaManifest).then(function () {
      var nextPreview = Object.assign({}, preview, { journal: nextJournal,
        payloadSnapshot: JSON.stringify({ journal: nextJournal, personal: preview.personalTarget }) });
      var applied = applyCompositeBackup(nextPreview);
      if (!applied.ok) {
        return rollbackMedia(snapshots).then(function () { return applied; }, function () {
          return { ok: false, error: fail('Journal 未更新；旧照片回滚未能确认，请保留当前资料并重试', 'media-rollback-failed') };
        });
      }
      var unavailable = nextJournal.local.cooking.filter(function (row) { return row.photoId && row.photoUnavailable; }).length;
      return mealMedia.cleanupRemoved(current.journal, nextJournal).then(function () {
        return Object.assign({}, applied, { mediaUnavailable: unavailable });
      });
    }, function (error) {
      return rollbackMedia(snapshots).then(function () {
        return { ok: false, error: fail(errorMessage(error), error && error.code || 'media-restore-failed') };
      }, function () {
        return { ok: false, error: fail('照片恢复失败且旧照片回滚未能确认，请保留当前资料并重试', 'media-rollback-failed') };
      });
    });
  }).catch(function (error) { return { ok: false, error: fail(errorMessage(error), error && error.code || 'media-restore-failed') }; });
}

function wxFileSystem() {
  if (typeof wx === 'undefined' || !wx || typeof wx.getFileSystemManager !== 'function') {
    throw fail('当前环境不支持小程序本机文件系统', 'file-unavailable');
  }
  return wx.getFileSystemManager();
}
function errorMessage(error, fallback) {
  var code = error && (error.errCode !== undefined ? Number(error.errCode) : Number(error.code));
  var detail = String(error && (error.errMsg || error.message || '') || '').toLowerCase();
  if (code === 1300202 || /no space|storage.*limit|maximum size|insufficient storage|空间不足/.test(detail)) {
    return '小程序本机文件空间不足或文件超过平台上限，请释放空间后重试';
  }
  if (code === 1300013 || code === 1300014 || code === 1301000 || /permission denied|path permission/.test(detail)) {
    return '小程序沙盒文件访问被拒绝，现有资料未更改';
  }
  if (code === 1300005 || /input\/output|read|write|file.*not exist|no such file/.test(detail)) {
    return '小程序沙盒文件读写失败，现有资料未更改，请重试';
  }
  if (error && error.code === 'corrupt') { return error.message; }
  return fallback || '小程序本机文件操作失败，现有资料未更改，请重试';
}
function utf8Length(value) {
  var bytes = 0;
  for (var i = 0; i < value.length; i++) {
    var code = value.charCodeAt(i);
    if (code <= 0x7f) { bytes++; }
    else if (code <= 0x7ff) { bytes += 2; }
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length &&
      value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) { bytes += 4; i++; }
    else { bytes += 3; }
  }
  return bytes;
}
function apiCall(manager, method, options) {
  return new Promise(function (resolve, reject) {
    if (!manager || typeof manager[method] !== 'function') { reject(fail('当前基础库缺少文件操作能力', 'file-unavailable')); return; }
    var request = {};
    Object.keys(options).forEach(function (key) { request[key] = options[key]; });
    request.success = function (result) { resolve(result); };
    request.fail = function (error) { reject(error); };
    try { manager[method](request); } catch (error) { reject(error); }
  });
}
function transferFilename(kind, version) {
  var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  var salt = Math.floor(Math.random() * 0x100000000).toString(36);
  return (kind === 'life' ? 'yewuchen-life-v1-' : 'yewuchen-backup-v' + version + '-') + stamp + '-' + salt + '.json';
}
function writeExportToSandbox(kind, document) {
  var validated;
  try { validated = kind === 'life' ? validateLifeTransfer(document, { allowConflictingSources: true }) : validateBackup(document).source; }
  catch (error) { return Promise.reject(error); }
  if (typeof wx === 'undefined' || !wx.env || !text(wx.env.USER_DATA_PATH)) {
    return Promise.reject(fail('无法定位小程序本机用户文件目录，未导出资料', 'file-unavailable'));
  }
  var manager;
  try { manager = wxFileSystem(); } catch (error) { return Promise.reject(error); }
  var userPath = wx.env.USER_DATA_PATH;
  var filePath = userPath + (userPath.charAt(userPath.length - 1) === '/' ? '' : '/') + transferFilename(kind, validated.version || 3);
  var content = JSON.stringify(validated, null, 2);
  if (utf8Length(content) > MAX_IMPORT_BYTES) { return Promise.reject(fail('导出文件超过本机工具支持的大小上限', 'file-too-large')); }
  return apiCall(manager, 'writeFile', { filePath: filePath, data: content, encoding: 'utf8' })
    .then(function () { return apiCall(manager, 'readFile', { filePath: filePath, encoding: 'utf8' }); })
    .then(function (result) {
      if (!result || typeof result.data !== 'string' || result.data !== content) {
        throw fail('导出文件回读不一致，未确认导出成功', 'file-verify-failed');
      }
      return filePath;
    })
    .catch(function (error) { throw fail(errorMessage(error), error && error.code || 'file-failed'); });
}
function readJsonFile(file) {
  if (!file || !text(file.path)) { return Promise.reject(fail('未取得所选文件路径', 'file-invalid')); }
  if (file.name && !/\.json$/i.test(file.name)) { return Promise.reject(fail('请选择 JSON 备份或 life-v1 文件', 'file-invalid')); }
  if (typeof file.size === 'number' && file.size > MAX_IMPORT_BYTES) {
    return Promise.reject(fail('所选 JSON 超过 16 MB 工具上限；原有资料未更改', 'file-too-large'));
  }
  var manager;
  try { manager = wxFileSystem(); } catch (error) { return Promise.reject(error); }
  return apiCall(manager, 'readFile', { filePath: file.path, encoding: 'utf8' }).then(function (result) {
    if (!result || typeof result.data !== 'string') { throw fail('所选文件无法按 UTF-8 JSON 读取，原有资料未更改', 'corrupt'); }
    if (utf8Length(result.data) > MAX_IMPORT_BYTES) { throw fail('所选 JSON 超过 16 MB 工具上限；原有资料未更改', 'file-too-large'); }
    return result.data;
  }).catch(function (error) {
    if (error && (error.code === 'corrupt' || error.code === 'file-too-large')) { throw error; }
    throw fail(errorMessage(error), error && error.code || 'file-failed');
  });
}

module.exports = {
  LIFE_KIND: LIFE_KIND,
  MAX_IMPORT_BYTES: MAX_IMPORT_BYTES,
  validateLifeTransfer: validateLifeTransfer,
  makeLifeTransfer: makeLifeTransfer,
  previewLifeTransfer: previewLifeTransfer,
  makeBackupDocument: makeBackupDocument,
  makeFullBackupDocument: makeFullBackupDocument,
  captureLocalSnapshot: captureLocalSnapshot,
  validateBackup: validateBackup,
  previewBackupRestore: previewBackupRestore,
  applyLifePreview: applyLifePreview,
  applyBackupPreview: applyBackupPreview,
  recoverPendingTransaction: recoverPendingTransaction,
  writeExportToSandbox: writeExportToSandbox,
  readJsonFile: readJsonFile,
  errorMessage: errorMessage
};
