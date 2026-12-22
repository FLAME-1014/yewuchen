'use strict';

/**
 * 账号、会话与私有菜谱的 JSON 存储。
 *
 * 目录（默认 backend/data，可用 MEAL_DATA_DIR 改到别处）：
 *   users.json            账号：id、用户名（原样 + 小写唯一键）、scrypt 盐与哈希、创建时间
 *   sessions.json         会话：令牌的 sha256、userId、createdAt、expiresAt（不存明文令牌）
 *   my-recipes/<uid>.json 每个账号一份私有菜谱，文件内带 userId 便于校验
 *   photos/<random>.<ext> 私有菜谱照片，文件名随机，不按账号分目录
 *
 * 写入一律「临时文件 + rename」原子替换；同一文件的读改写走进程内串行锁，避免并发写互相覆盖。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const dataDir = process.env.MEAL_DATA_DIR
  ? path.resolve(process.env.MEAL_DATA_DIR)
  : path.join(__dirname, '..', 'data', 'private');
const usersFile = path.join(dataDir, 'users.json');
const sessionsFile = path.join(dataDir, 'sessions.json');
const recipesDir = path.join(dataDir, 'my-recipes');
const photosDir = path.join(dataDir, 'photos');

function ensureDirs() {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(recipesDir, { recursive: true });
  fs.mkdirSync(photosDir, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const locks = new Map();

/** 同一 key 上的任务串行执行；前一个失败不影响后一个。 */
function withLock(key, task) {
  const previous = locks.get(key) || Promise.resolve();
  const run = previous.then(task, task);
  locks.set(key, run.catch(() => {}));
  return run;
}

function writeJsonAtomic(file, value) {
  writeFileAtomic(file, JSON.stringify(value, null, 2) + '\n');
}

function writeFileAtomic(file, value) {
  ensureDirs();
  const tmp = file + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  try {
    fs.writeFileSync(tmp, value);
    fs.renameSync(tmp, file);
  } catch (error) {
    try { removeFileIfExists(tmp); } catch { /* 保留原始写入错误 */ }
    throw error;
  }
}

function readUsers() {
  const doc = readJson(usersFile, null);
  if (!doc || !Array.isArray(doc.users)) return { version: 1, users: [] };
  return doc;
}

function readSessions() {
  const doc = readJson(sessionsFile, null);
  if (!doc || !Array.isArray(doc.sessions)) return { version: 1, sessions: [] };
  return doc;
}

function writeSessions(doc) {
  writeJsonAtomic(sessionsFile, doc);
}

function recipesFile(userId) {
  return path.join(recipesDir, userId + '.json');
}

function readUserRecipes(userId) {
  const doc = readJson(recipesFile(userId), null);
  if (!doc || !Array.isArray(doc.recipes)) return { version: 1, userId, recipes: [] };
  return doc;
}

function writeUserRecipes(userId, doc) {
  writeJsonAtomic(recipesFile(userId), doc);
}

function uniqueName(prefix, ext) {
  return prefix + '-' + crypto.randomBytes(16).toString('hex') + ext;
}

function photoPath(name) {
  if (typeof name !== 'string' || !/^[a-z0-9-]+\.[a-z0-9]+$/i.test(name)) return null;
  return path.join(photosDir, name);
}

function removeFileIfExists(file) {
  try {
    fs.unlinkSync(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

module.exports = {
  dataDir,
  usersFile,
  sessionsFile,
  recipesDir,
  photosDir,
  ensureDirs,
  withLock,
  writeFileAtomic,
  writeJsonAtomic,
  readUsers,
  readSessions,
  writeSessions,
  readUserRecipes,
  writeUserRecipes,
  uniqueName,
  photoPath,
  removeFileIfExists,
};
