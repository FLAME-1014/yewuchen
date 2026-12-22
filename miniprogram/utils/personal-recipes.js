// 本机个人菜谱与尚未提交的编辑内容，完全独立于生活 Journal。
// 照片只保存为小程序 USER_DATA_PATH 下的路径；账号未配置服务时不会上传或删除服务器照片。
var storage = require('./storage');
var journal = require('./journal');
var RECIPE_KEY = 'personal-recipes.v1';
var DRAFT_KEY = 'personal-recipe-drafts.v1';
var TRANSFER_PENDING_KEY = 'transfer.commit-pending';
var PHOTO_LIMIT = 5 * 1024 * 1024;
var difficulties = ['', 'easy', 'medium', 'hard'];
var slots = ['breakfast', 'lunch', 'dinner'];

function isObject(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
function hasText(value, limit) { return typeof value === 'string' && !!value.trim() && value.trim().length <= limit; }
function optionalText(value, limit) { return value === null || value === undefined || (typeof value === 'string' && value.trim().length <= limit); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function validIngredient(row) {
  return isObject(row) && hasText(row.name, 60) && optionalText(row.unit, 12) &&
    (row.quantity === null || (typeof row.quantity === 'number' && isFinite(row.quantity) && row.quantity > 0)) &&
    typeof row.pending === 'boolean' && (!row.pending || row.quantity === null) &&
    optionalText(row.raw, 200) && optionalText(row.reason, 120);
}
function localPhotoPath(path) {
  if (typeof path !== 'string' || !path || /[\s?#]/.test(path)) { return false; }
  var base = typeof wx !== 'undefined' && wx && wx.env && typeof wx.env.USER_DATA_PATH === 'string' ? wx.env.USER_DATA_PATH : '';
  if (base) {
    var normalizedBase = base.replace(/\/$/, '');
    if (path.indexOf(normalizedBase + '/') === 0) { return true; }
    var baseTail = normalizedBase.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
    return path.indexOf('wxfile://' + baseTail + '/') === 0 || path.indexOf('http://' + baseTail + '/') === 0;
  }
  return path.indexOf('wxfile://') === 0;
}
function validSource(source) {
  if (source === null) { return true; }
  return isObject(source) && optionalText(source.url, 2048) && optionalText(source.site, 120) &&
    optionalText(source.title, 120) && optionalText(source.via, 20) && optionalText(source.publishedAt, 40) &&
    (source.url === null || source.url === '' || /^https?:\/\//i.test(source.url));
}
function validRecipe(recipe) {
  if (!isObject(recipe) || typeof recipe.id !== 'string' || !/^[A-Za-z0-9._-]{6,100}$/.test(recipe.id) ||
    !hasText(recipe.name, 120) || !optionalText(recipe.category, 60) || difficulties.indexOf(recipe.difficulty || '') < 0 ||
    !Array.isArray(recipe.mealSlots) || recipe.mealSlots.some(function (slot) { return slots.indexOf(slot) < 0; }) ||
    recipe.mealSlots.some(function (slot, i) { return recipe.mealSlots.indexOf(slot) !== i; }) ||
    (recipe.servings !== null && (!Number.isInteger(recipe.servings) || recipe.servings < 1 || recipe.servings > 12)) ||
    (recipe.timeMinutes !== null && (!Number.isInteger(recipe.timeMinutes) || recipe.timeMinutes < 1 || recipe.timeMinutes > 600)) ||
    !Array.isArray(recipe.ingredients) || recipe.ingredients.length < 1 || recipe.ingredients.length > 60 ||
    !recipe.ingredients.every(validIngredient) || !Array.isArray(recipe.steps) || recipe.steps.length > 60 ||
    !recipe.steps.every(function (step) { return isObject(step) && hasText(step.text, 400) && optionalText(step.section, 60); }) ||
    !validSource(recipe.source) || !(recipe.photoPath === null || localPhotoPath(recipe.photoPath)) ||
    !hasText(recipe.createdAt, 64) || !hasText(recipe.updatedAt, 64)) { return false; }
  var seen = Object.create(null);
  return recipe.ingredients.every(function (row) {
    var key = row.name.trim() + '\u0000' + (row.unit || '').trim();
    if (seen[key]) { return false; }
    seen[key] = true;
    return true;
  });
}
function validDraft(draft) {
  return isObject(draft) && typeof draft.id === 'string' && /^[A-Za-z0-9._-]{6,100}$/.test(draft.id) &&
    typeof draft.name === 'string' && draft.name.length <= 120 && optionalText(draft.category, 60) &&
    difficulties.indexOf(draft.difficulty || '') >= 0 && Array.isArray(draft.mealSlots) &&
    draft.mealSlots.every(function (slot) { return slots.indexOf(slot) >= 0; }) &&
    draft.mealSlots.every(function (slot, index) { return draft.mealSlots.indexOf(slot) === index; }) &&
    (draft.servings === null || (typeof draft.servings === 'number' && isFinite(draft.servings))) &&
    (draft.timeMinutes === null || (typeof draft.timeMinutes === 'number' && isFinite(draft.timeMinutes))) &&
    Array.isArray(draft.ingredients) && draft.ingredients.length >= 1 && draft.ingredients.length <= 60 &&
    draft.ingredients.every(function (row) { return isObject(row) && typeof row.name === 'string' && row.name.length <= 60 &&
      (row.quantity === null || (typeof row.quantity === 'number' && isFinite(row.quantity))) && typeof row.unit === 'string' && row.unit.length <= 12 &&
      typeof row.pending === 'boolean' && optionalText(row.raw, 200) && optionalText(row.reason, 120); }) &&
    Array.isArray(draft.steps) && draft.steps.length <= 60 && draft.steps.every(function (step) {
      return isObject(step) && typeof step.text === 'string' && step.text.length <= 400 && optionalText(step.section, 60);
    }) && validSource(draft.source) &&
    (draft.photoPath === null || localPhotoPath(draft.photoPath)) &&
    hasText(draft.createdAt, 64) && hasText(draft.updatedAt, 64);
}
function validateDraft(draft) {
  if (!draft || typeof draft !== 'object') { return '菜谱内容无效，请重试'; }
  if (!hasText(draft.name, 120)) { return '请填写菜名（最多 120 字）'; }
  if (!optionalText(draft.category, 60)) { return '分类不能超过 60 字'; }
  if (difficulties.indexOf(draft.difficulty || '') < 0) { return '请选择有效的难度'; }
  if (!Array.isArray(draft.mealSlots) || draft.mealSlots.some(function (slot) { return slots.indexOf(slot) < 0; }) ||
    draft.mealSlots.some(function (slot, index) { return draft.mealSlots.indexOf(slot) !== index; })) { return '用餐时段不正确'; }
  if (draft.servings !== null && (!Number.isInteger(draft.servings) || draft.servings < 1 || draft.servings > 12)) { return '基准份数须为 1–12 的整数'; }
  if (draft.timeMinutes !== null && (!Number.isInteger(draft.timeMinutes) || draft.timeMinutes < 1 || draft.timeMinutes > 600)) { return '用时须为 1–600 分钟的整数'; }
  if (!Array.isArray(draft.ingredients) || draft.ingredients.length < 1 || draft.ingredients.length > 60 || !draft.ingredients.every(validIngredient)) {
    return '请填写 1–60 项配料；待确认用量可先留空';
  }
  if (!Array.isArray(draft.steps) || draft.steps.length > 60 || !draft.steps.every(function (step) {
    return isObject(step) && hasText(step.text, 400) && optionalText(step.section, 60);
  })) { return '步骤须为不超过 60 条、每条不超过 400 字的内容'; }
  if (!validSource(draft.source)) { return '来源格式无效'; }
  if (!(draft.photoPath === null || localPhotoPath(draft.photoPath))) { return '照片文件路径无效'; }
  if (!validRecipe(Object.assign({}, draft, { id: draft.id || journal.uniqueId(), createdAt: draft.createdAt || new Date().toISOString(), updatedAt: draft.updatedAt || new Date().toISOString() }))) {
    return '菜谱包含重复配料或无效内容';
  }
  return '';
}
function readCollection(key, validate) {
  var raw;
  try {
    var pending = storage.readStrict(TRANSFER_PENDING_KEY, null);
    if (pending !== null && (!pending || pending.phase !== 'committed')) {
      return { ok: false, error: '本机菜谱或草稿正等待迁移恢复，请先打开数据工具完成恢复', value: null };
    }
    raw = storage.readStrict(key, null);
  }
  catch (error) { return { ok: false, error: '本机菜谱读取失败，请重试', value: null }; }
  if (raw === null) { return { ok: true, error: null, value: key === RECIPE_KEY ? [] : Object.create(null) }; }
  var value;
  try { value = typeof raw === 'string' ? JSON.parse(raw) : clone(raw); }
  catch (error) { return { ok: false, error: '本机草稿格式损坏，原资料已保留', value: null }; }
  if (!validate(value)) { return { ok: false, error: '本机菜谱内容无效，原资料已保留', value: null }; }
  return { ok: true, error: null, value: value };
}
function checkedWrite(key, value) {
  try { storage.writeChecked(key, value); return { ok: true, error: null }; }
  catch (error) { return { ok: false, error: '本机菜谱保存失败，原资料和草稿已保留，请重试' }; }
}
function recipesValid(value) { return Array.isArray(value) && value.every(validRecipe) && value.every(function (row, index) {
  return value.findIndex(function (other) { return other.id === row.id; }) === index;
}); }
function draftsValid(value) {
  return isObject(value) && Object.keys(value).every(function (key) {
    return (key === 'new' || /^[A-Za-z0-9._-]{6,100}$/.test(key)) && validDraft(value[key]);
  });
}
function withoutPhotoBytes(value) {
  return value.map(exportRecipe);
}
function draftsWithoutPhotoBytes(value) {
  var result = Object.create(null);
  Object.keys(value).forEach(function (key) { result[key] = exportRecipe(value[key]); });
  return result;
}

// Backups contain the documented recipe shape only.  Keep this projection at
// the export boundary so older local data with harmless extensions cannot leak
// credentials, photo bytes, or nested file paths into a backup.
var RECIPE_EXPORT_KEYS = ['id', 'name', 'category', 'difficulty', 'mealSlots', 'servings', 'timeMinutes',
  'ingredients', 'steps', 'source', 'photoPath', 'createdAt', 'updatedAt'];
var INGREDIENT_EXPORT_KEYS = ['name', 'quantity', 'unit', 'pending', 'raw', 'reason'];
var STEP_EXPORT_KEYS = ['text', 'section'];
var SOURCE_EXPORT_KEYS = ['url', 'site', 'title', 'via', 'publishedAt'];
function pick(value, keys) {
  var result = {};
  keys.forEach(function (key) {
    if (Object.prototype.hasOwnProperty.call(value, key)) { result[key] = value[key] === undefined ? undefined : clone(value[key]); }
  });
  return result;
}
function exportIngredient(value) { return pick(value, INGREDIENT_EXPORT_KEYS); }
function exportStep(value) { return pick(value, STEP_EXPORT_KEYS); }
function exportSource(value) { return value === null ? null : pick(value, SOURCE_EXPORT_KEYS); }
function exportRecipe(value) {
  var result = pick(value, RECIPE_EXPORT_KEYS);
  result.ingredients = value.ingredients.map(exportIngredient);
  result.steps = value.steps.map(exportStep);
  result.source = exportSource(value.source);
  result.photoPath = null;
  return result;
}
function exportTransferState(recipes, drafts) {
  return { recipes: withoutPhotoBytes(recipes), drafts: draftsWithoutPhotoBytes(drafts) };
}
function readTransferState(ignorePending) {
  if (ignorePending) {
    var recipesRaw;
    var draftsRaw;
    var recipeValue;
    var draftValue;
    try {
      recipesRaw = storage.readStrict(RECIPE_KEY, null);
      draftsRaw = storage.readStrict(DRAFT_KEY, null);
      recipeValue = recipesRaw === null ? [] : (typeof recipesRaw === 'string' ? JSON.parse(recipesRaw) : clone(recipesRaw));
      draftValue = draftsRaw === null ? Object.create(null) : (typeof draftsRaw === 'string' ? JSON.parse(draftsRaw) : clone(draftsRaw));
    } catch (error) { return { ok: false, error: '本机菜谱或草稿读取失败，未执行备份或迁移' }; }
    if (!recipesValid(recipeValue) || !draftsValid(draftValue)) { return { ok: false, error: '本机菜谱或草稿无效，原资料已保留' }; }
    var exported = exportTransferState(recipeValue, draftValue);
    return { ok: true, error: null, recipes: exported.recipes, drafts: exported.drafts,
      rawRecipes: recipesRaw === null ? null : clone(recipesRaw), rawDrafts: draftsRaw === null ? null : clone(draftsRaw) };
  }
  var recipes = readCollection(RECIPE_KEY, recipesValid);
  if (!recipes.ok) { return { ok: false, error: recipes.error }; }
  var drafts = readCollection(DRAFT_KEY, draftsValid);
  if (!drafts.ok) { return { ok: false, error: drafts.error }; }
  var rawRecipes;
  var rawDrafts;
  try { rawRecipes = storage.readStrict(RECIPE_KEY, null); rawDrafts = storage.readStrict(DRAFT_KEY, null); }
  catch (error) { return { ok: false, error: '本机菜谱或草稿读取失败，未执行备份或迁移' }; }
  var exported = exportTransferState(recipes.value, drafts.value);
  return { ok: true, error: null, recipes: exported.recipes, drafts: exported.drafts,
    rawRecipes: rawRecipes === null ? null : clone(rawRecipes), rawDrafts: rawDrafts === null ? null : clone(rawDrafts) };
}
function validTransferCollections(recipes, drafts) {
  return recipesValid(recipes) && draftsValid(drafts);
}
function writeTransferState(recipes, drafts) {
  if (recipes !== null && !recipesValid(recipes)) { return { ok: false, error: '备份中的个人菜谱无效，原资料未更改' }; }
  if (drafts !== null && !draftsValid(drafts)) { return { ok: false, error: '备份中的菜谱草稿无效，原资料未更改' }; }
  var beforeRecipes;
  var beforeDrafts;
  try { beforeRecipes = storage.readStrict(RECIPE_KEY, null); beforeDrafts = storage.readStrict(DRAFT_KEY, null); }
  catch (error) { return { ok: false, error: '本机菜谱或草稿读取失败，原资料未更改' }; }
  try {
    storage.writeChecked(RECIPE_KEY, recipes === null ? [] : recipes);
    storage.writeChecked(DRAFT_KEY, drafts === null ? Object.create(null) : drafts);
    return { ok: true, error: null };
  } catch (error) {
    var rollback = restoreTransferState(beforeRecipes, beforeDrafts);
    var rollbackFailed = !rollback.ok;
    return { ok: false, rollbackFailed: rollbackFailed, error: rollbackFailed ?
      '个人菜谱或草稿写入失败且本机回滚未能确认，需通过恢复标记重试' : '个人菜谱或草稿保存失败，原资料已恢复' };
  }
}
function restoreTransferState(rawRecipes, rawDrafts) {
  var errors = [];
  [[RECIPE_KEY, rawRecipes], [DRAFT_KEY, rawDrafts]].forEach(function (entry) {
    try {
      if (entry[1] === null) {
        if (storage.readStrict(entry[0], null) !== null) { storage.remove(entry[0]); }
      } else { storage.writeChecked(entry[0], entry[1]); }
    } catch (error) { errors.push(error); }
  });
  return errors.length ? { ok: false, error: errors[0] } : { ok: true, error: null };
}
function listRecipes() {
  var result = readCollection(RECIPE_KEY, recipesValid);
  return result.ok ? { recipes: result.value.slice().sort(function (a, b) { return b.updatedAt.localeCompare(a.updatedAt); }), error: null } : { recipes: [], error: result.error };
}
function getRecipe(id) {
  var result = readCollection(RECIPE_KEY, recipesValid);
  return result.ok ? { recipe: result.value.filter(function (row) { return row.id === id; })[0] || null, error: null } : { recipe: null, error: result.error };
}
function draftKey(id) { return id || 'new'; }
function readDraft(id) {
  var result = readCollection(DRAFT_KEY, draftsValid);
  return result.ok ? { draft: result.value[draftKey(id)] ? clone(result.value[draftKey(id)]) : null, error: null } : { draft: null, error: result.error };
}
function saveDraft(id, draft) {
  var value = Object.assign({}, clone(draft), { id: id || draft.id || journal.uniqueId() });
  if (!validDraft(value)) { return { ok: false, error: validateDraft(value) || '菜谱草稿格式不正确' }; }
  var current = readCollection(DRAFT_KEY, draftsValid);
  if (!current.ok) { return { ok: false, error: current.error }; }
  current.value[draftKey(id)] = value;
  return checkedWrite(DRAFT_KEY, current.value);
}
function removeDraft(id) {
  var current = readCollection(DRAFT_KEY, draftsValid);
  if (!current.ok) { return { ok: false, error: current.error }; }
  delete current.value[draftKey(id)];
  return checkedWrite(DRAFT_KEY, current.value);
}
function saveRecipe(draft) {
  var message = validateDraft(draft);
  if (message) { return { ok: false, error: message }; }
  var current = readCollection(RECIPE_KEY, recipesValid);
  if (!current.ok) { return { ok: false, error: current.error }; }
  var previous = current.value.filter(function (row) { return row.id === draft.id; })[0];
  var now = new Date().toISOString();
  var saved = Object.assign({}, clone(draft), { id: draft.id || journal.uniqueId(),
    createdAt: previous ? previous.createdAt : now, updatedAt: now });
  var index = current.value.findIndex(function (row) { return row.id === saved.id; });
  if (index < 0 && current.value.length >= 500) { return { ok: false, error: '本机菜谱已达 500 道上限，请先整理旧菜谱' }; }
  if (index < 0) { current.value.push(saved); } else { current.value[index] = saved; }
  var written = checkedWrite(RECIPE_KEY, current.value);
  return written.ok ? { ok: true, error: null, recipe: clone(saved), previous: previous ? clone(previous) : null } : written;
}
function deleteRecipe(id) {
  var current = readCollection(RECIPE_KEY, recipesValid);
  if (!current.ok) { return { ok: false, error: current.error }; }
  var recipe = current.value.filter(function (row) { return row.id === id; })[0];
  if (!recipe) { return { ok: false, error: '菜谱已不存在，请刷新列表' }; }
  var next = current.value.filter(function (row) { return row.id !== id; });
  var written = checkedWrite(RECIPE_KEY, next);
  return written.ok ? { ok: true, error: null, recipe: recipe } : written;
}
function imageMime(bytes) {
  if (!(bytes instanceof ArrayBuffer)) { return ''; }
  var a = new Uint8Array(bytes);
  if (a.length >= 8 && a[0] === 137 && a[1] === 80 && a[2] === 78 && a[3] === 71 && a[4] === 13 && a[5] === 10 && a[6] === 26 && a[7] === 10) { return 'image/png'; }
  if (a.length >= 3 && a[0] === 255 && a[1] === 216 && a[2] === 255) { return 'image/jpeg'; }
  if (a.length >= 12 && String.fromCharCode.apply(null, a.slice(0, 4)) === 'RIFF' && String.fromCharCode.apply(null, a.slice(8, 12)) === 'WEBP') { return 'image/webp'; }
  return '';
}
function photoError(size, bytes) {
  if (typeof size !== 'number' || size < 1 || size > PHOTO_LIMIT) { return '照片须为 1 字节到 5 MiB'; }
  var mime = imageMime(bytes);
  return mime ? '' : '照片文件头无效，仅支持 JPEG、PNG、WebP 图片';
}

module.exports = { PHOTO_LIMIT: PHOTO_LIMIT, listRecipes: listRecipes, getRecipe: getRecipe, readDraft: readDraft,
  saveDraft: saveDraft, removeDraft: removeDraft, saveRecipe: saveRecipe, deleteRecipe: deleteRecipe,
  validRecipe: validRecipe, validDraft: validDraft, validTransferCollections: validTransferCollections,
  readTransferState: readTransferState, exportTransferState: exportTransferState, writeTransferState: writeTransferState, restoreTransferState: restoreTransferState, validateDraft: validateDraft,
  imageMime: imageMime, photoError: photoError, localPhotoPath: localPhotoPath };
