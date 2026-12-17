'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const REPOSITORY = 'Anduin2017/HowToCook';
const API = `https://api.github.com/repos/${REPOSITORY}`;
const SHA = /^[a-f0-9]{40}$/;
const encodePath = p => p.split('/').map(encodeURIComponent).join('/');
const rawUrl = (commit, p) => `https://raw.githubusercontent.com/${REPOSITORY}/${commit}/${encodePath(p)}`;
const sourceUrl = (commit, p) => `https://github.com/${REPOSITORY}/blob/${commit}/${encodePath(p)}`;
const digest = b => crypto.createHash('sha256').update(b).digest('hex');
const gitBlob = b => crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT' && arguments.length === 2) return fallback; throw e; }
}

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    if (process.platform !== 'win32') {
      const directory = fs.openSync(path.dirname(file), 'r');
      try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
    }
  }
  finally { fs.rmSync(tmp, { force: true }); }
}

async function request(url, limit) {
  const headers = { 'User-Agent': 'yewuchen-howtocook-sync' };
  if (url.startsWith(API + '/')) {
    headers.Accept = 'application/vnd.github+json';
    const token = process.env.MEAL_HOWTOCOOK_TOKEN || process.env.GITHUB_TOKEN;
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  for (let attempt = 0; ; attempt++) {
    let retry = true, wait = 500 * 2 ** attempt;
    try {
      const res = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(30000) });
      if (!res.ok) {
        await res.body?.cancel();
        const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
        const exhausted = res.headers.get('x-ratelimit-remaining') === '0';
        retry = res.status >= 500 || res.status === 429 || (res.status === 403 && (exhausted || res.headers.has('retry-after')));
        const after = res.headers.get('retry-after');
        if (after) wait = Math.max(wait, Number.isFinite(Number(after)) ? Number(after) * 1000 : Date.parse(after) - Date.now());
        if (exhausted) wait = Math.max(wait, reset - Date.now());
        throw new Error(`HowToCook HTTP ${res.status}${retry && wait > 10000 ? '；请在上游限流解除后重试' : ''}`);
      }
      if (Number(res.headers.get('content-length')) > limit) {
        retry = false; await res.body?.cancel(); throw new Error('HowToCook 响应超过限额');
      }
      const chunks = []; let size = 0;
      for await (const part of res.body) {
        size += part.length;
        if (size > limit) { retry = false; throw new Error('HowToCook 响应超过限额'); }
        chunks.push(part);
      }
      return Buffer.concat(chunks, size);
    } catch (error) {
      if (!retry || attempt >= 2 || wait > 10000) throw error;
      await delay(wait);
    }
  }
}

async function snapshot(root) {
  const head = JSON.parse(await request(`${API}/commits/HEAD`, 12 * 1024 * 1024));
  const commit = head.sha, tree = head.commit?.tree?.sha;
  if (!SHA.test(commit) || !SHA.test(tree)) throw new Error('HowToCook HEAD 缺少提交或文件树 SHA');
  const file = path.join(root, 'trees', tree + '.json');
  let entries = readJson(file, null);
  if (!entries) {
    const data = JSON.parse(await request(`${API}/git/trees/${tree}?recursive=1`, 12 * 1024 * 1024));
    if (data.sha !== tree || data.truncated !== false || !Array.isArray(data.tree)) throw new Error('HowToCook 文件树不完整，停止发布');
    entries = data.tree.filter(e => e.type === 'blob' && /^100(?:644|755)$/.test(e.mode) && (e.path.startsWith('dishes/') || e.path === 'LICENSE'))
      .map(({ path, sha, size }) => ({ path, sha, size }));
    if (!entries.some(e => /^dishes\/.+\.md$/i.test(e.path))) throw new Error('文件树缺少菜谱目录，停止发布');
    writeAtomic(file, JSON.stringify(entries));
  }
  const files = new Map();
  for (const e of entries) {
    if (!SHA.test(e.sha) || !Number.isSafeInteger(e.size) || e.size < 0 || files.has(e.path) ||
        e.path.split('/').some(s => !s || s === '.' || s === '..') || /[\\\x00-\x1f]/.test(e.path)) throw new Error('HowToCook 文件树条目无效');
    files.set(e.path, e);
  }
  return { commit, tree, files };
}

async function blob(root, commit, entry, limit) {
  if (entry.size > limit) throw new Error('HowToCook blob 超出限额');
  const file = path.join(root, 'blobs', entry.sha);
  let bytes;
  try { bytes = fs.readFileSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (bytes && bytes.length === entry.size && gitBlob(bytes) === entry.sha) return bytes;
  bytes = await request(rawUrl(commit, entry.path), limit);
  if (bytes.length !== entry.size || gitBlob(bytes) !== entry.sha) throw new Error(`上游文件与固定树不符：${entry.path}`);
  writeAtomic(file, bytes);
  return bytes;
}

module.exports = { REPOSITORY, SHA, digest, rawUrl, sourceUrl, readJson, writeAtomic, snapshot, blob };
