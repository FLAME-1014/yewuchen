'use strict';

/**
 * 账号私有菜谱：创建、列表、详情、修改、删除，以及照片挂载。
 *
 * 数据按账号分文件（data/my-recipes/<userId>.json），所有入口都先由服务端校验会话，
 * 再只在该账号自己的文件里找条目；找不到一律 404，不区分「不存在」与「别人的」。
 *
 * 字段与导入草稿对齐：name、category、difficulty、mealSlots、servings、timeMinutes、
 * ingredients（保留 raw/pending，供确认与回查）、steps（text + section）、source。
 * 健康日志不在这里：那是手机本地数据，服务端不接收、不同步。
 */

const crypto = require('node:crypto');
const store = require('./store.cjs');
const photos = require('./photos.cjs');

const MAX_RECIPES = 500;
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner'];
const ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

function bad(message) {
  const error = new Error(message);
  error.status = 400;
  error.body = { error: message };
  return error;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value, max, label, required) {
  if (value === undefined || value === null || value === '') {
    if (required) throw bad(label + '不能为空');
    return null;
  }
  if (typeof value !== 'string') throw bad(label + '须为字符串');
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) throw bad(label + '不能为空');
    return null;
  }
  if (trimmed.length > max) throw bad(label + '不能超过 ' + max + ' 个字符');
  return trimmed;
}

function integerIn(value, min, max, label) {
  if (value === undefined || value === null) return null;
  if (!Number.isInteger(value) || value < min || value > max) throw bad(label + '须为 ' + min + ' 到 ' + max + ' 的整数');
  return value;
}

function normalizeIngredients(value) {
  if (!Array.isArray(value) || value.length < 1) throw bad('ingredients 至少 1 项');
  if (value.length > 60) throw bad('ingredients 最多 60 项');
  const seen = new Set();
  return value.map((row, index) => {
    if (!isPlainObject(row)) throw bad('ingredients[' + index + '] 须为对象');
    const name = text(row.name, 60, 'ingredients[' + index + '].name', true);
    const key = name + '|' + (row.unit || '');
    if (seen.has(key)) throw bad('ingredients 里同名同单位重复：' + key);
    seen.add(key);
    let quantity = null;
    if (row.quantity !== undefined && row.quantity !== null) {
      if (typeof row.quantity !== 'number' || !Number.isFinite(row.quantity) || row.quantity <= 0) {
        throw bad('ingredients[' + index + '].quantity 须为正数或 null');
      }
      quantity = Math.round(row.quantity * 100) / 100;
    }
    const pending = row.pending === true;
    if (pending && quantity !== null) throw bad('ingredients[' + index + '] 待确认时 quantity 须为 null');
    const item = {
      name,
      quantity,
      unit: text(row.unit, 12, 'ingredients[' + index + '].unit', false),
      pending,
    };
    if (typeof row.raw === 'string' && row.raw.trim()) item.raw = text(row.raw, 200, 'ingredients[' + index + '].raw', false);
    if (typeof row.reason === 'string' && row.reason.trim()) item.reason = text(row.reason, 120, 'ingredients[' + index + '].reason', false);
    return item;
  });
}

function normalizeSteps(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw bad('steps 须为数组');
  if (value.length > 60) throw bad('steps 最多 60 步');
  return value.map((step, index) => {
    if (typeof step === 'string') {
      const stepText = text(step, 400, 'steps[' + index + ']', true);
      return { text: stepText, section: null };
    }
    if (!isPlainObject(step)) throw bad('steps[' + index + '] 须为字符串或对象');
    return {
      text: text(step.text, 400, 'steps[' + index + '].text', true),
      section: text(step.section, 60, 'steps[' + index + '].section', false),
    };
  });
}

function normalizeSource(value) {
  if (value === undefined || value === null) return null;
  if (!isPlainObject(value)) throw bad('source 须为对象或 null');
  const url = text(value.url, 2048, 'source.url', false);
  if (url && !/^https?:\/\//i.test(url)) throw bad('source.url 须为 http(s) 地址');
  return {
    url,
    site: text(value.site, 120, 'source.site', false),
    title: text(value.title, 120, 'source.title', false),
    via: text(value.via, 20, 'source.via', false),
    publishedAt: text(value.publishedAt, 40, 'source.publishedAt', false),
  };
}

/** 校验创建/更新请求体，返回可直接落库的字段（不含 id、时间与照片）。 */
function normalizeRecipe(body) {
  if (!isPlainObject(body)) throw bad('请求体须为 JSON 对象');
  const difficulty = body.difficulty === undefined || body.difficulty === null ? null : String(body.difficulty);
  if (difficulty !== null && !DIFFICULTIES.includes(difficulty)) throw bad('difficulty 须为 easy、medium、hard 或 null');
  const slots = body.mealSlots === undefined || body.mealSlots === null ? [] : body.mealSlots;
  if (!Array.isArray(slots)) throw bad('mealSlots 须为数组');
  const mealSlots = [];
  for (const slot of slots) {
    if (!MEAL_SLOTS.includes(slot)) throw bad('mealSlots 只接受 breakfast、lunch、dinner');
    if (!mealSlots.includes(slot)) mealSlots.push(slot);
  }
  return {
    name: text(body.name, 120, 'name', true),
    category: text(body.category, 60, 'category', false),
    difficulty,
    mealSlots,
    servings: integerIn(body.servings, 1, 12, 'servings'),
    timeMinutes: integerIn(body.timeMinutes, 1, 600, 'timeMinutes'),
    ingredients: normalizeIngredients(body.ingredients),
    steps: normalizeSteps(body.steps),
    source: normalizeSource(body.source),
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function listRecipes(userId) {
  const doc = store.readUserRecipes(userId);
  const recipes = doc.recipes.slice().sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return a.id < b.id ? 1 : -1;
  });
  return recipes.map(recipe => publicRecipe(recipe));
}

function publicRecipe(recipe) {
  return {
    id: recipe.id,
    name: recipe.name,
    category: recipe.category,
    difficulty: recipe.difficulty,
    mealSlots: recipe.mealSlots,
    servings: recipe.servings,
    timeMinutes: recipe.timeMinutes,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    source: recipe.source,
    photo: recipe.photo ? { mime: recipe.photo.mime, bytes: recipe.photo.bytes, updatedAt: recipe.photo.updatedAt } : null,
    createdAt: recipe.createdAt,
    updatedAt: recipe.updatedAt,
  };
}

function findOwned(userId, recipeId) {
  if (!ID_PATTERN.test(String(recipeId || ''))) return null;
  const doc = store.readUserRecipes(userId);
  const recipe = doc.recipes.find(item => item.id === recipeId);
  return recipe ? { doc, recipe } : null;
}

async function createRecipe(userId, body) {
  const fields = normalizeRecipe(body);
  return store.withLock('recipes:' + userId, async () => {
    // 请求可能在鉴权后等待写锁，此时账号已被删除，不能重新创建私有文档。
    if (!store.readUsers().users.some(user => user.id === userId)) {
      const error = new Error('会话无效或已过期');
      error.status = 401;
      error.body = { error: error.message };
      throw error;
    }
    const doc = store.readUserRecipes(userId);
    if (doc.recipes.length >= MAX_RECIPES) {
      const error = new Error('私有菜谱超过 500 条上限');
      error.status = 409;
      error.body = { error: error.message };
      throw error;
    }
    const now = new Date().toISOString();
    const recipe = { id: crypto.randomUUID(), ...fields, photo: null, createdAt: now, updatedAt: now };
    doc.userId = userId;
    doc.recipes.push(recipe);
    store.writeUserRecipes(userId, doc);
    return publicRecipe(recipe);
  });
}

async function getRecipe(userId, recipeId) {
  const found = findOwned(userId, recipeId);
  return found ? publicRecipe(found.recipe) : null;
}

async function updateRecipe(userId, recipeId, body) {
  if (!isPlainObject(body)) throw bad('请求体须为 JSON 对象');
  return store.withLock('recipes:' + userId, async () => {
    const doc = store.readUserRecipes(userId);
    const recipe = doc.recipes.find(item => item.id === recipeId);
    if (!recipe) return null;
    // PATCH 是部分更新：以现有字段为底，再套请求里给的键，最后走同一套校验。
    const merged = {
      name: recipe.name,
      category: recipe.category,
      difficulty: recipe.difficulty,
      mealSlots: recipe.mealSlots,
      servings: recipe.servings,
      timeMinutes: recipe.timeMinutes,
      ingredients: recipe.ingredients,
      steps: recipe.steps,
      source: recipe.source,
      ...body,
    };
    const fields = normalizeRecipe(merged);
    Object.assign(recipe, fields, { updatedAt: new Date().toISOString() });
    store.writeUserRecipes(userId, doc);
    return publicRecipe(recipe);
  });
}

async function deleteRecipe(userId, recipeId) {
  return store.withLock('recipes:' + userId, async () => {
    const doc = store.readUserRecipes(userId);
    const index = doc.recipes.findIndex(item => item.id === recipeId);
    if (index < 0) return false;
    const [removed] = doc.recipes.splice(index, 1);
    store.writeUserRecipes(userId, doc);
    if (removed.photo && removed.photo.name) photos.remove(removed.photo.name);
    return true;
  });
}

async function setPhoto(userId, recipeId, buffer) {
  return store.withLock('photos:' + userId, async () => {
    const owned = findOwned(userId, recipeId);
    if (!owned) return null;
    const saved = photos.save(buffer); // 内部完成大小、签名校验与元数据清洗
    const previous = owned.recipe.photo;
    owned.recipe.photo = { name: saved.name, mime: saved.mime, bytes: saved.bytes, updatedAt: new Date().toISOString() };
    owned.recipe.updatedAt = owned.recipe.photo.updatedAt;
    store.writeUserRecipes(userId, owned.doc);
    if (previous && previous.name) photos.remove(previous.name);
    return publicRecipe(owned.recipe);
  });
}

async function getPhoto(userId, recipeId) {
  const found = findOwned(userId, recipeId);
  if (!found || !found.recipe.photo) return null;
  const buffer = photos.read(found.recipe.photo.name);
  if (!buffer) return null;
  return { buffer, mime: found.recipe.photo.mime };
}

async function deletePhoto(userId, recipeId) {
  return store.withLock('photos:' + userId, async () => {
    const owned = findOwned(userId, recipeId);
    if (!owned) return { status: 404 };
    // 幂等：本来就没有照片也回 200，带上当前菜谱（photo 为 null），重复删除不报错。
    if (!owned.recipe.photo) return { status: 200, recipe: publicRecipe(owned.recipe) };
    const previous = owned.recipe.photo;
    owned.recipe.photo = null;
    owned.recipe.updatedAt = new Date().toISOString();
    store.writeUserRecipes(userId, owned.doc);
    if (previous.name) photos.remove(previous.name);
    return { status: 200, recipe: publicRecipe(owned.recipe) };
  });
}

const NOT_FOUND = Object.freeze({ status: 404, body: { error: '菜谱不存在' } });

module.exports = {
  MAX_RECIPES,
  MAX_PHOTO_BYTES: photos.MAX_PHOTO_BYTES,
  normalizeRecipe,
  listRecipes,
  createRecipe,
  getRecipe,
  updateRecipe,
  deleteRecipe,
  setPhoto,
  getPhoto,
  deletePhoto,
  publicRecipe,
  NOT_FOUND,
};
