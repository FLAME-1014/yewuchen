'use strict';

/**
 * 账号与会话。
 *
 * - 口令：标准库 scrypt（N=16384, r=8, p=1, 64 字节），每账号 16 字节随机盐，校验用 timingSafeEqual；
 * - 会话：32 字节随机不透明 bearer 令牌（随机串），服务端只存令牌的哈希值与过期时间，30 天过期；
 * - 响应只给令牌与账号公开信息（id、用户名、创建时间），不返回盐与哈希。
 *
 * 依赖 store.cjs 的原子写与串行锁：注册时的唯一性检查与写入在同一把锁里。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store.cjs');
const invites = require('./invites.cjs');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,32}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const RECOVERY_CODE_COUNT = 8;

function fail(status, message) {
  return { status, body: { error: message } };
}

function hashPassword(password, saltHex) {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: SCRYPT.maxmem,
  }).toString('hex');
}

function verifyPassword(password, saltHex, expectedHex) {
  const actual = Buffer.from(hashPassword(password, saltHex), 'hex');
  const expected = Buffer.from(String(expectedHex || ''), 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function publicUser(user) {
  return { id: user.id, username: user.username, createdAt: user.createdAt };
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizeRecoveryCode(code) {
  return typeof code === 'string' ? code.toUpperCase().replace(/[\s-]/g, '') : '';
}

function recoveryCodeHash(code) {
  return crypto.createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}

function withUserSessionLocks(task) {
  return store.withLock('users', () => store.withLock('sessions', task));
}

function purgeExpired(sessions, now) {
  return sessions.filter(session => Date.parse(session.expiresAt) > now);
}

function createSessionRecord(userId, now) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  return {
    token,
    record: {
      tokenHash: tokenHash(token),
      userId,
      createdAt: new Date(now).toISOString(),
      expiresAt,
    },
  };
}

function validateCredentials(username, password) {
  if (typeof username !== 'string' || !USERNAME_PATTERN.test(username)) {
    return fail(400, '用户名须为 3 到 32 位字母、数字、下划线、点或连字符');
  }
  if (typeof password !== 'string' || password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
    return fail(400, '密码长度须为 8 到 128 位');
  }
  return null;
}

async function register(usernameInput, password, inviteCode) {
  const username = typeof usernameInput === 'string' ? usernameInput.trim() : usernameInput;
  const invalid = validateCredentials(username, password);
  if (invalid) return invalid;
  const now = Date.now();

  // 邀请制：有码就要求带码；码不认识直接拒，已用过的一律按无效处理。
  const inviteRequired = invites.isRequired();
  const found = inviteRequired ? invites.find(inviteCode) : null;
  if (inviteRequired && !found) return fail(400, '邀请码无效或已使用');

  return store.withLock('users', async () => {
    const doc = store.readUsers();
    const key = username.toLowerCase();
    // 先判重再判「码已使用」，这样同名重复注册仍然回 409，不会因为码被消耗变成邀请码错误。
    if (doc.users.some(user => user.usernameLower === key)) return fail(409, '用户名已被占用');
    if (inviteRequired && invites.isUsed(found)) return fail(400, '邀请码无效或已使用');

    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      id: crypto.randomUUID(),
      username,
      usernameLower: key,
      salt,
      hash: hashPassword(password, salt),
      createdAt: new Date(now).toISOString(),
    };
    doc.users.push(user);
    store.writeJsonAtomic(store.usersFile, doc);
    if (inviteRequired) await invites.consume(found, user.id);

    const { token, record } = createSessionRecord(user.id, now);
    return store.withLock('sessions', async () => {
      const sessions = store.readSessions();
      sessions.sessions = purgeExpired(sessions.sessions, now);
      sessions.sessions.push(record);
      store.writeSessions(sessions);
      return { status: 201, body: { user: publicUser(user), token, expiresAt: record.expiresAt } };
    });
  });
}

async function login(usernameInput, password) {
  const username = typeof usernameInput === 'string' ? usernameInput.trim() : usernameInput;
  if (typeof username !== 'string' || !username || typeof password !== 'string' || !password) {
    return fail(400, '须提供用户名与密码');
  }
  const now = Date.now();
  return store.withLock('users', async () => {
    const doc = store.readUsers();
    const user = doc.users.find(item => item.usernameLower === username.toLowerCase());
    // 账号不存在与密码错误给同一句，避免探测用户名是否存在。
    if (!user || !verifyPassword(password, user.salt, user.hash)) return fail(401, '用户名或密码不正确');
    const { token, record } = createSessionRecord(user.id, now);
    return store.withLock('sessions', async () => {
      const sessions = store.readSessions();
      sessions.sessions = purgeExpired(sessions.sessions, now);
      sessions.sessions.push(record);
      store.writeSessions(sessions);
      return { status: 200, body: { user: publicUser(user), token, expiresAt: record.expiresAt } };
    });
  });
}

/** 解析 Authorization: Bearer <token>。成功给 {user, session}，失败给 {status, body}。 */
function authenticate(headerValue) {
  const header = typeof headerValue === 'string' ? headerValue.trim() : '';
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/i.exec(header);
  if (!match) return fail(401, '缺少会话令牌');
  const now = Date.now();
  const digest = tokenHash(match[1]);
  const doc = store.readSessions();
  const session = doc.sessions.find(item => item.tokenHash === digest);
  if (!session || Date.parse(session.expiresAt) <= now) return fail(401, '会话无效或已过期');
  const users = store.readUsers();
  const user = users.users.find(item => item.id === session.userId);
  if (!user) return fail(401, '会话无效或已过期');
  return { user, session };
}

async function logout(userId, digest) {
  const now = Date.now();
  return store.withLock('sessions', async () => {
    const sessions = store.readSessions();
    sessions.sessions = purgeExpired(sessions.sessions, now)
      .filter(session => !(session.userId === userId && session.tokenHash === digest));
    store.writeSessions(sessions);
  });
}

/** 两项账号安全操作共用口令校验与锁顺序（users → sessions），锁内重新核验当前会话。 */
async function verifyAndRevokeOtherSessions(userId, digest, currentPassword, newPassword) {
  if (typeof currentPassword !== 'string' || !currentPassword) return fail(400, '须提供当前密码');
  return store.withLock('users', () => store.withLock('sessions', () => {
    const now = Date.now();
    const users = store.readUsers();
    const sessions = store.readSessions();
    const user = users.users.find(item => item.id === userId);
    const current = sessions.sessions.find(session => session.userId === userId && session.tokenHash === digest
      && Date.parse(session.expiresAt) > now);
    if (!user || !current) return fail(401, '会话无效或已过期');
    if (!verifyPassword(currentPassword, user.salt, user.hash)) return fail(403, '当前密码不正确');

    let revokedSessions = 0;
    sessions.sessions = sessions.sessions.filter(session => {
      if (session.userId !== userId || session.tokenHash === digest || !(Date.parse(session.expiresAt) > now)) return true;
      revokedSessions += 1;
      return false;
    });
    if (newPassword !== undefined) {
      const salt = crypto.randomBytes(16).toString('hex');
      user.hash = hashPassword(newPassword, salt);
      user.salt = salt;
    }
    // 先落盘会话撤销，避免会话文件写入失败后留下「已改密、旧会话仍有效」的状态。
    if (revokedSessions) store.writeSessions(sessions);
    if (newPassword !== undefined) store.writeJsonAtomic(store.usersFile, users);
    return { status: 200, body: { ok: true, revokedSessions } };
  }));
}

function changePassword(userId, digest, currentPassword, newPassword) {
  if (typeof newPassword !== 'string' || newPassword.length < PASSWORD_MIN || newPassword.length > PASSWORD_MAX) {
    return Promise.resolve(fail(400, '密码长度须为 8 到 128 位'));
  }
  return verifyAndRevokeOtherSessions(userId, digest, currentPassword, newPassword);
}

function revokeOtherSessions(userId, digest, currentPassword) {
  return verifyAndRevokeOtherSessions(userId, digest, currentPassword);
}

/** Generate a replacement set; only hashes are persisted and plaintext leaves in this response. */
async function generateRecoveryCodes(userId, digest, currentPassword) {
  if (typeof currentPassword !== 'string' || !currentPassword) return fail(400, '须提供当前密码');
  return withUserSessionLocks(async () => {
    const now = Date.now();
    const users = store.readUsers();
    const sessions = store.readSessions();
    const user = users.users.find(item => item.id === userId);
    const current = sessions.sessions.find(session => session.userId === userId && session.tokenHash === digest
      && Date.parse(session.expiresAt) > now);
    if (!user || !current) return fail(401, '会话无效或已过期');
    if (!verifyPassword(currentPassword, user.salt, user.hash)) return fail(403, '当前密码不正确');

    const codes = [];
    const hashes = new Set();
    while (codes.length < RECOVERY_CODE_COUNT) {
      const raw = crypto.randomBytes(16).toString('hex').toUpperCase();
      const code = raw.match(/.{4}/g).join('-');
      const hash = recoveryCodeHash(code);
      if (hashes.has(hash)) continue;
      hashes.add(hash);
      codes.push(code);
    }
    user.recoveryCodeHashes = Array.from(hashes);
    store.writeJsonAtomic(store.usersFile, users);
    return { status: 200, body: { ok: true, codes } };
  });
}

function genericRecoveryFailure() {
  return fail(401, '用户名、恢复码或密码不正确');
}

/** Consume one code under the users → sessions locks, update the password, then revoke every bearer. */
async function recoverPassword(usernameInput, recoveryCode, newPassword) {
  const username = typeof usernameInput === 'string' ? usernameInput.trim() : '';
  const normalizedCode = normalizeRecoveryCode(recoveryCode);
  if (!USERNAME_PATTERN.test(username) || !normalizedCode) return genericRecoveryFailure();
  const suppliedHash = Buffer.from(recoveryCodeHash(normalizedCode), 'hex');

  return withUserSessionLocks(async () => {
    const users = store.readUsers();
    const user = users.users.find(item => item.usernameLower === username.toLowerCase());
    if (!user || !Array.isArray(user.recoveryCodeHashes)) return genericRecoveryFailure();

    let matchedIndex = -1;
    for (let index = 0; index < user.recoveryCodeHashes.length; index += 1) {
      const stored = Buffer.from(String(user.recoveryCodeHashes[index] || ''), 'hex');
      if (stored.length === suppliedHash.length && crypto.timingSafeEqual(stored, suppliedHash) && matchedIndex < 0) {
        matchedIndex = index;
      }
    }
    if (matchedIndex < 0) return genericRecoveryFailure();
    if (typeof newPassword !== 'string' || newPassword.length < PASSWORD_MIN || newPassword.length > PASSWORD_MAX) {
      return fail(400, '密码长度须为 8 到 128 位');
    }

    const beforeUsers = readSnapshot(store.usersFile);
    const beforeSessions = readSnapshot(store.sessionsFile);
    const salt = crypto.randomBytes(16).toString('hex');
    user.salt = salt;
    user.hash = hashPassword(newPassword, salt);
    user.recoveryCodeHashes.splice(matchedIndex, 1);

    const sessions = store.readSessions();
    const remaining = sessions.sessions.filter(session => session.userId !== user.id);
    try {
      if (remaining.length !== sessions.sessions.length) {
        sessions.sessions = remaining;
        store.writeSessions(sessions);
      }
      store.writeJsonAtomic(store.usersFile, users);
    } catch (error) {
      const rollbackErrors = [];
      for (const [file, snapshot] of [[store.sessionsFile, beforeSessions], [store.usersFile, beforeUsers]]) {
        try { restoreSnapshot(file, snapshot); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
      }
      if (rollbackErrors.length) {
        console.error('[password-recovery] rollback incomplete:', rollbackErrors.map(item => item.message).join('; '));
      }
      throw error;
    }
    return { status: 200, body: { ok: true } };
  });
}

function readSnapshot(file) {
  try {
    return { exists: true, contents: fs.readFileSync(file) };
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, contents: null };
    throw error;
  }
}

function restoreSnapshot(file, snapshot) {
  if (snapshot.exists) store.writeFileAtomic(file, snapshot.contents);
  else store.removeFileIfExists(file);
}

/** Delete the account and its server-owned data while holding every relevant per-file lock. */
async function deleteAccount(userId, digest, currentPassword, confirmUsername) {
  if (typeof currentPassword !== 'string' || !currentPassword) return fail(400, '须提供当前密码');
  if (typeof confirmUsername !== 'string') return fail(400, '须提供 confirmUsername');

  return store.withLock('users', () => store.withLock('sessions', () => store.withLock('recipes:' + userId, () =>
    store.withLock('photos:' + userId, () => store.withLock('invites', async () => {
      const now = Date.now();
      const users = store.readUsers();
      const sessions = store.readSessions();
      const user = users.users.find(item => item.id === userId);
      const current = sessions.sessions.find(session => session.userId === userId && session.tokenHash === digest
        && Date.parse(session.expiresAt) > now);
      if (!user || !current) return fail(401, '会话无效或已过期');
      if (confirmUsername !== user.username) return fail(400, 'confirmUsername 与用户名不一致');
      if (!verifyPassword(currentPassword, user.salt, user.hash)) return fail(403, '当前密码不正确');

      const userRecipesFile = path.join(store.recipesDir, userId + '.json');
      const snapshots = {
        users: readSnapshot(store.usersFile),
        sessions: readSnapshot(store.sessionsFile),
        recipes: readSnapshot(userRecipesFile),
        invites: readSnapshot(invites.invitesFile),
      };
      const recipeDoc = store.readUserRecipes(userId);
      const photoFiles = Array.from(new Set(recipeDoc.recipes
        .map(recipe => recipe.photo && store.photoPath(recipe.photo.name))
        .filter(Boolean)));
      let backupDir = null;
      const backups = [];
      const changed = { users: false, sessions: false, recipes: false, invites: false };
      const deletedPhotos = [];
      try {
        if (photoFiles.length) {
          backupDir = fs.mkdtempSync(path.join(store.dataDir, '.account-delete-'));
          for (let index = 0; index < photoFiles.length; index += 1) {
            const file = photoFiles[index];
            const backup = path.join(backupDir, String(index) + '.photo');
            try {
              fs.copyFileSync(file, backup);
              backups.push({ file, backup });
            } catch (error) {
              if (error.code !== 'ENOENT') throw error;
            }
          }
        }

        const remainingSessions = sessions.sessions.filter(session => session.userId !== userId);
        if (remainingSessions.length !== sessions.sessions.length) {
          sessions.sessions = remainingSessions;
          changed.sessions = true;
          store.writeSessions(sessions);
        }
        for (const file of photoFiles) {
          store.removeFileIfExists(file);
          if (backups.some(item => item.file === file)) deletedPhotos.push(file);
        }
        if (snapshots.recipes.exists) {
          changed.recipes = true;
          store.removeFileIfExists(userRecipesFile);
        }
        changed.invites = true;
        invites.clearUsedBy(userId);
        users.users = users.users.filter(item => item.id !== userId);
        changed.users = true;
        store.writeJsonAtomic(store.usersFile, users);
        return { status: 204 };
      } catch (error) {
        const rollbackErrors = [];
        const rollback = (action) => {
          try { action(); } catch (rollbackError) { rollbackErrors.push(rollbackError); }
        };
        if (changed.users) rollback(() => restoreSnapshot(store.usersFile, snapshots.users));
        if (changed.invites) rollback(() => restoreSnapshot(invites.invitesFile, snapshots.invites));
        if (changed.recipes) rollback(() => restoreSnapshot(userRecipesFile, snapshots.recipes));
        if (changed.sessions) rollback(() => restoreSnapshot(store.sessionsFile, snapshots.sessions));
        for (const file of deletedPhotos) {
          const backup = backups.find(item => item.file === file);
          if (backup) rollback(() => fs.copyFileSync(backup.backup, file));
        }
        if (rollbackErrors.length) {
          console.error('[account-delete] rollback incomplete:', rollbackErrors.map(item => item.message).join('; '));
        }
        throw error;
      } finally {
        if (backupDir) fs.rmSync(backupDir, { recursive: true, force: true });
      }
    })))));
}

module.exports = {
  register,
  login,
  authenticate,
  logout,
  changePassword,
  revokeOtherSessions,
  generateRecoveryCodes,
  recoverPassword,
  deleteAccount,
  publicUser,
  tokenHash,
  verifyPassword,
  USERNAME_PATTERN,
  SESSION_TTL_MS,
};
