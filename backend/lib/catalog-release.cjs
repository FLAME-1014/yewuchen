'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { digest, readJson, writeAtomic } = require('./howtocook-source.cjs');
const { validDraft } = require('./howtocook-markdown.cjs');
const { loadRights } = require('./howtocook-rights.cjs');

const HASH = /^[a-f0-9]{64}$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const base = require('../data/recipes.json');
const stateDir = path.resolve(process.env.MEAL_CATALOG_DIR || path.join(process.env.MEAL_DATA_DIR || path.join(__dirname, '../data/private'), 'catalog'));
const photoDir = path.resolve(process.env.MEAL_BUNDLED_PHOTOS || path.join(__dirname, '../../app/entry/src/main/resources/rawfile/recipe-photos'));
const pointer = path.join(stateDir, 'current.json');
const statusFile = path.join(stateDir, 'sync-status.json');
const timestamp = () => new Date().toISOString();
const releasePath = version => path.join(stateDir, 'releases', version + '.json');
const photoPath = hash => path.join(stateDir, 'photos', hash + '.jpg');

function putPhoto(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 4 || bytes.length > 2 * 1024 * 1024 || bytes.readUInt16BE(0) !== 0xffd8) throw new Error('菜图格式或大小无效');
  const hash = digest(bytes), file = photoPath(hash);
  if (!fs.existsSync(file) || digest(fs.readFileSync(file)) !== hash) writeAtomic(file, bytes);
  return { photoSha256: hash, photoBytes: bytes.length };
}

function loadRelease(version) {
  if (!HASH.test(version)) throw new Error('目录版本无效');
  const bytes = fs.readFileSync(releasePath(version));
  if (digest(bytes) !== version) throw new Error('目录快照摘要不匹配');
  return JSON.parse(bytes);
}

function openCatalog() {
  let current, busy = false, generation = 0;
  let status = readJson(statusFile, {});
  const controls = readJson(pointer, { withdrawn: [], paused: false });
  const originals = new Map(base.recipes.map(r => [r.id, r]));
  // Bundled demo content has no per-image approval record. Production releases require one.
  const reviewedOnly = process.env.NODE_ENV === 'production' || process.env.MEAL_CATALOG_REVIEWED_ONLY === '1';
  function publicationPolicy() {
    const grants = loadRights();
    return recipe => {
      if (!recipe.recipeBlob) return !reviewedOnly;
      const location = /^https:\/\/github\.com\/Anduin2017\/HowToCook\/blob\/[a-f0-9]{40}\/(dishes\/.+)$/.exec(recipe.sourceUrl || '');
      if (!location) return false;
      const records = (grants.get(decodeURIComponent(location[1])) || []).filter(row => row.recipeBlob === recipe.recipeBlob);
      return !records.some(row => row.status === 'denied') && records.some(row => row.status === 'approved' &&
        (!recipe.photoSha256 || (row.imagePath === recipe.imagePath && row.imageBlob === recipe.imageBlob)));
    };
  }

  function buildView(snapshot, version, updatedAt) {
    const { recipes, legacyRecipes } = snapshot;
    const byId = new Map(), photos = new Set();
    if (snapshot.schemaVersion !== 1 || !Array.isArray(recipes) || !Array.isArray(legacyRecipes) || recipes.length + legacyRecipes.length > 300) throw new Error('目录格式或数量超过手机支持范围');
    for (const r of [...recipes, ...legacyRecipes]) {
      if (!ID.test(r.id) || byId.has(r.id) || !validDraft(r)) throw new Error(`菜谱字段重复或无效 ${r.id}`);
      byId.set(r.id, r);
    }
    let photoTotal = 0;
    for (const r of recipes) {
      if (!HASH.test(r.photoSha256) || !Number.isSafeInteger(r.photoBytes) || r.photoBytes < 1 || r.photoBytes > 2 * 1024 * 1024 ||
          r.cover !== `recipe-photos/${r.id}.jpg` || !r.sourceUrl?.startsWith('https://')) throw new Error(`缺少可发布图文 ${r.id}`);
      if (!photos.has(r.photoSha256)) {
        photoTotal += r.photoBytes;
        if (photoTotal > 64 * 1024 * 1024) throw new Error('完整目录的照片超过手机 64 MiB 限额');
        const bytes = fs.readFileSync(photoPath(r.photoSha256));
        if (bytes.length !== r.photoBytes || digest(bytes) !== r.photoSha256) throw new Error(`照片校验失败 ${r.id}`);
        photos.add(r.photoSha256);
      }
    }
    return { snapshot, photos, byId, summary: recipes.map(({ id, name, ingredients }) => ({ id, name, ingredients })),
      manifest: { schemaVersion: 1, version, updatedAt, snapshotUrl: `/catalog/releases/${version}.json` } };
  }

  function publish(input, action, options = {}) {
    const withdrawn = options.withdrawn ?? controls.withdrawn;
    const remove = new Set(withdrawn);
    const available = publicationPolicy();
    const recipes = input.recipes.filter(r => available(r) && !remove.has(r.id)).map(r => {
      if (r.photoSha256) return r;
      const original = originals.get(r.id);
      if (!original || r.sourceUrl !== original.sourceUrl || r.imageUrl !== original.imageUrl) throw new Error(`缺来源照片 ${r.id}`);
      return { ...r, ...putPhoto(fs.readFileSync(path.join(photoDir, r.id + '.jpg'))) };
    });
    const snapshot = { schemaVersion: 1, recipes, legacyRecipes: input.legacyRecipes.filter(r => available(r) && !remove.has(r.id)) };
    const bytes = Buffer.from(JSON.stringify(snapshot));
    if (bytes.length > 8 * 1024 * 1024) throw new Error('目录超过 8 MiB');
    const version = digest(bytes), same = version === current?.manifest.version;
    const updatedAt = same ? current.manifest.updatedAt : timestamp();
    const view = buildView(snapshot, version, updatedAt);
    if (!same) writeAtomic(releasePath(version), bytes);
    const next = { ...controls, ...options, withdrawn, version, updatedAt };
    // A single pointer commits the visible release, withdrawals and scheduler policy together.
    writeAtomic(pointer, JSON.stringify(next));
    Object.assign(controls, next);
    current = view;
    generation++;
    const event = { event: 'catalog.' + action, time: timestamp(), version, updatedAt, withdrawn, active: recipes.length };
    console.info(JSON.stringify(event));
    fs.appendFileSync(path.join(stateDir, 'operations.jsonl'), JSON.stringify(event) + '\n');
    return version;
  }

  if (controls.version) {
    const stored = loadRelease(controls.version);
    const available = publicationPolicy();
    if (stored.recipes.every(available) && stored.legacyRecipes.every(available)) current = buildView(stored, controls.version, controls.updatedAt);
    else publish(stored, 'apply-rights-policy');
  } else publish(base, 'bootstrap');

  function record(fields) {
    status = { ...status, ...fields };
    writeAtomic(statusFile, JSON.stringify(status));
  }

  async function sync() {
    if (busy || controls.paused) return false;
    busy = true;
    try {
      record({ lastAttempt: timestamp() });
      const before = current.snapshot;
      const startedAtGeneration = generation;
      const result = await require('./howtocook-sync.cjs').collect({ base, previous: before, stateDir, putPhoto });
      // A rollback during a network request always takes precedence.
      if (controls.paused || startedAtGeneration !== generation) return false;
      const version = publish(result, 'sync');
      const oldIds = new Set(before.recipes.map(r => r.id));
      record({ lastSuccess: timestamp(), consecutiveFailures: 0, lastError: null, version, upstream: result.upstream,
        added: current.snapshot.recipes.filter(r => !oldIds.has(r.id)).length,
        pending: result.review.filter(row => row.status === 'review').length, reviewFile: result.reviewFile });
      return true;
    } catch (error) {
      const consecutiveFailures = (status.consecutiveFailures || 0) + 1;
      record({ consecutiveFailures, lastError: error.message });
      console.error(JSON.stringify({ event: 'catalog.sync.failed', severity: consecutiveFailures >= 3 ? 'alert' : 'warning', consecutiveFailures, error: error.message }));
      return false;
    } finally { busy = false; }
  }

  function operate(action, value) {
    if (action === 'sync') { if (busy || controls.paused) return false; void sync(); return true; }
    if (action === 'rollback' && typeof value === 'string' && HASH.test(value) && fs.existsSync(releasePath(value))) {
      publish(loadRelease(value), 'rollback', { paused: true }); return true;
    }
    if (action === 'resume') { publish(current.snapshot, 'resume', { paused: false }); void sync(); return true; }
    if (action === 'withdraw' && ID.test(value) && current.byId.has(value)) {
      publish(current.snapshot, 'withdraw', { withdrawn: [...new Set([...controls.withdrawn, value])] }); return true;
    }
    return false;
  }
  return { get current() { return current; }, get status() { return { ...status, busy, paused: controls.paused }; }, sync, operate };
}

module.exports = { openCatalog, releasePath, photoPath };
