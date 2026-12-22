'use strict';

/**
 * 邀请码：内测期控制谁能注册。
 *
 * 两个来源：
 * - 环境变量 MEAL_INVITE_CODES（逗号分隔，**可重复使用**，适合开发机固定码）；
 * - data/private/invite-codes.json（脚本生成，**一次性**，注册成功后标记 usedBy/usedAt）。
 *
 * 只要上面任一来源有码，注册就必须带 inviteCode；要强制关闭公开注册（即使一个码都没有），
 * 设 MEAL_INVITE_REQUIRED=1。码统一大写、去掉空格与连字符后再比较。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store.cjs');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_CODES = 500;
const invitesFile = path.join(store.dataDir, 'invite-codes.json');

function normalize(code) {
  return String(code || '').toUpperCase().replace(/[\s-]/g, '');
}

function envCodes() {
  return String(process.env.MEAL_INVITE_CODES || '')
    .split(',')
    .map(normalize)
    .filter(Boolean);
}

function readFileDoc() {
  try {
    const doc = JSON.parse(fs.readFileSync(invitesFile, 'utf8'));
    if (!doc || !Array.isArray(doc.codes)) return { version: 1, codes: [] };
    return doc;
  } catch {
    return { version: 1, codes: [] };
  }
}

function writeFileDoc(doc) {
  store.ensureDirs();
  store.writeJsonAtomic(invitesFile, doc);
}

function isRequired() {
  if (process.env.MEAL_INVITE_REQUIRED === '1') return true;
  if (envCodes().length) return true;
  return readFileDoc().codes.length > 0;
}

/** 找码：先环境变量（可重复），再文件（含已用，调用方再判 used）。找不到返回 null。 */
function find(code) {
  const key = normalize(code);
  if (!key) return null;
  if (envCodes().includes(key)) return { code: key, source: 'env', entry: null };
  const entry = readFileDoc().codes.find(item => normalize(item.code) === key);
  return entry ? { code: key, source: 'file', entry } : null;
}

function isUsed(found) {
  return Boolean(found && found.entry && found.entry.usedAt);
}

async function consume(found, userId) {
  if (!found || found.source !== 'file' || !found.entry) return;
  await store.withLock('invites', async () => {
    const doc = readFileDoc();
    const entry = doc.codes.find(item => normalize(item.code) === normalize(found.code));
    if (!entry || entry.usedAt) return;
    entry.usedAt = new Date().toISOString();
    entry.usedBy = userId;
    writeFileDoc(doc);
  });
}

function generate(count, note) {
  const doc = readFileDoc();
  const made = [];
  const total = Math.min(Math.max(1, Number(count) || 1), MAX_CODES - doc.codes.length);
  for (let index = 0; index < Math.max(0, total); index += 1) {
    const raw = Array.from(crypto.randomBytes(10)).map(byte => ALPHABET[byte % ALPHABET.length]).join('');
    const code = raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8, 10);
    doc.codes.push({ code, note: note || '', createdAt: new Date().toISOString(), usedAt: null, usedBy: null });
    made.push(code);
  }
  writeFileDoc(doc);
  return made;
}

function list() {
  return readFileDoc().codes;
}

function revoke(code) {
  const doc = readFileDoc();
  const before = doc.codes.length;
  doc.codes = doc.codes.filter(item => normalize(item.code) !== normalize(code));
  writeFileDoc(doc);
  return doc.codes.length !== before;
}

/** 删除账号时解除 usedBy 关联，保留 usedAt 作为一次性邀请码的使用历史。
 * 调用方应持有 store.withLock('invites')，与注册消费串行。
 */
function clearUsedBy(userId) {
  const doc = readFileDoc();
  let changed = false;
  for (const entry of doc.codes) {
    if (entry.usedBy === userId) {
      entry.usedBy = null;
      changed = true;
    }
  }
  if (changed) writeFileDoc(doc);
  return changed;
}

module.exports = {
  normalize,
  isRequired,
  find,
  isUsed,
  consume,
  generate,
  list,
  revoke,
  clearUsedBy,
  invitesFile,
  MAX_CODES,
};
