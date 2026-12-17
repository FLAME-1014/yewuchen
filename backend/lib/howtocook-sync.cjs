'use strict';

const path = require('node:path');
const { REPOSITORY, digest, rawUrl, sourceUrl, readJson, writeAtomic, snapshot, blob } = require('./howtocook-source.cjs');
const { parseMarkdown, validDraft } = require('./howtocook-markdown.cjs');
const { loadRights, selectApproval, canKeepText } = require('./howtocook-rights.cjs');

const MAX_MARKDOWN = 512 * 1024;
const MAX_JPEG = 2 * 1024 * 1024;
const PARSER = '3';
const docPath = p => /^dishes\/.+\.md$/i.test(p) && !/(?:^|\/)readme\.md$/i.test(p);
const text = v => typeof v === 'string' && !!v.trim();

function recipeOrigin(r) {
  if (!text(r?.sourceUrl)) return null;
  const prefix = `https://github.com/${REPOSITORY}/blob/`;
  if (!r.sourceUrl.startsWith(prefix)) return null;
  const m = /^([0-9a-f]{40})\/(dishes\/.+\.md)$/.exec(r.sourceUrl.slice(prefix.length));
  return m ? { commit: m[1], path: decodeURIComponent(m[2]) } : null;
}

function treeChanges(last, current) {
  const before = new Map(last), after = new Map(current);
  const added = [], modified = [], deleted = [];
  for (const [p, sha] of after) {
    if (!before.has(p)) added.push(p);
    else if (before.get(p) !== sha) modified.push(p);
  }
  for (const p of before.keys()) if (!after.has(p)) deleted.push(p);
  return { added, modified, deleted };
}

// Validate frame and scan markers; publish only the JPEG through EOI. Some cameras append trailers.
function jpegPayload(b) {
  if (b.length < 12 || b.length > MAX_JPEG || b.readUInt16BE(0) !== 0xffd8) return null;
  let at = 2, frame = false, scan = false, inScan = false;
  while (at < b.length) {
    if (inScan) { at = b.indexOf(0xff, at); if (at < 0) return null; }
    if (b[at++] !== 0xff) return null;
    while (b[at] === 0xff) at++;
    const marker = b[at++];
    if (inScan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    inScan = false;
    if (marker === 0xd9) return frame && scan ? b.subarray(0, at) : null;
    if (marker === 0 || marker === 0xd8 || at + 2 > b.length) return null;
    const size = b.readUInt16BE(at);
    if (size < 2 || at + size > b.length) return null;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (size < 11 || !b.readUInt16BE(at + 3) || !b.readUInt16BE(at + 5)) return null;
      frame = true;
    }
    if (marker === 0xda) { if (!frame || size < 8) return null; scan = true; inScan = true; }
    at += size;
  }
  return null;
}

async function parsedRecipe(root, commit, entry) {
  const file = path.join(root, 'parsed', PARSER, `${digest(entry.path)}-${entry.sha}.json`);
  const cached = readJson(file, null);
  if (cached) return cached;
  const bytes = await blob(root, commit, entry, MAX_MARKDOWN);
  let markdown;
  try { markdown = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return { issues: ['原文不是有效 UTF-8'], images: [], dish: {} }; }
  const parsed = parseMarkdown(markdown, entry.path);
  writeAtomic(file, JSON.stringify(parsed));
  return parsed;
}

function withMetadata(dish, reviewed) {
  const result = { ...dish };
  for (const key of ['category', 'servings', 'timeMinutes', 'difficulty', 'mealSlots']) {
    if (Object.hasOwn(reviewed || {}, key)) result[key] = reviewed[key];
  }
  return result;
}

async function collect({ base, previous = null, stateDir, putPhoto }) {
  if (!Array.isArray(base?.recipes) || !text(stateDir) || typeof putPhoto !== 'function') throw new Error('collect 需要基线、状态目录与同步照片存储函数');
  const root = path.resolve(stateDir, 'howtocook');
  const approvals = loadRights();
  const { commit, tree, files } = await snapshot(root);
  const upstream = { repository: REPOSITORY, commit, tree };
  const lastFile = path.join(root, 'last-scan.json');
  const last = readJson(lastFile, { entries: [] });
  const entries = [...files.values()].map(e => [e.path, e.sha]);
  const changes = treeChanges(last.entries, entries);
  const review = [], active = new Map(), takenIds = new Set(), takenNames = new Map(), byPath = new Map();
  const managedPaths = new Set(last.managedPaths || []);
  const previousRows = [...(previous?.recipes || []), ...(previous?.legacyRecipes || [])];
  const prior = new Map();
  for (const r of previousRows) {
    const origin = recipeOrigin(r);
    if (origin) { prior.set(origin.path, r); if (r.recipeBlob) managedPaths.add(origin.path); }
  }
  const nameKey = s => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  for (const r of base.recipes) {
    if (!validDraft(r) || !text(r.source) || !text(r.id) || takenIds.has(r.id) || !recipeOrigin(r)) throw new Error(`打包基线或 ID 映射无效：${r.id}`);
    const p = recipeOrigin(r).path;
    if (byPath.has(p)) throw new Error(`打包基线来源重复：${p}`);
    byPath.set(p, r); takenIds.add(r.id); takenNames.set(nameKey(r.name), r.id);
    const denied = (approvals.get(p) || []).some(row => row.status === 'denied');
    if (denied || !files.has(p)) managedPaths.add(p);
    // Only the packaged bytes can be used without a new grant. Once managed or withdrawn,
    // an ID can return to the active catalog only through a matching approval.
    if (!managedPaths.has(p)) active.set(r.id, { ...r });
  }
  const legacyRecipes = (base.legacyRecipes || []).map(r => ({ ...r }));
  for (const r of legacyRecipes) {
    if (!validDraft(r) || !text(r.id) || !text(r.source) || takenIds.has(r.id)) throw new Error(`历史基线或 ID 无效：${r.id}`);
    takenIds.add(r.id);
  }
  for (const entry of [...files.values()].filter(e => docPath(e.path)).sort((a,b) => a.path < b.path ? -1 : 1)) {
    const records = approvals.get(entry.path) || [];
    const mapped = byPath.get(entry.path);
    const id = mapped?.id || prior.get(entry.path)?.id || `htc-${digest(entry.path).slice(0, 24)}`;
    const audit = { id, status: mapped && active.has(id) ? 'bundled' : 'review', recipePath: entry.path, recipeBlob: entry.sha, sourceUrl: sourceUrl(commit, entry.path), records, issues: [] };
    review.push(audit);
    const versionRecords = records.filter(r => r.recipeBlob === entry.sha);
    if (versionRecords.some(r => r.status === 'denied')) { audit.issues.push('此版本有拒绝发布记录'); continue; }
    if (!versionRecords.some(r => r.status === 'approved')) {
      audit.issues.push('此原文版本缺少批准记录');
      continue;
    }
    if (entry.size > MAX_MARKDOWN) { audit.issues.push('原文超过 512 KiB'); continue; }
    const parsed = await parsedRecipe(root, commit, entry);
    const selection = selectApproval(records, entry, files, parsed.images);
    const { record, image } = selection;
    const dish = withMetadata(parsed.dish, record?.metadata);
    Object.assign(audit, { candidate: dish, rightsHints: parsed.rightsHints || [],
      images: parsed.images.map(i => ({ ...i, blob: files.get(i.path)?.sha || null, bytes: files.get(i.path)?.size ?? null })),
      materials: parsed.materials, amounts: parsed.amounts });
    audit.issues.push(...parsed.issues, ...selection.issues);
    if (record?.imagePath && (!/\.jpe?g$/i.test(record.imagePath) || !image?.size || image.size > MAX_JPEG)) audit.issues.push('所选成品图须为限额内的 JPEG');
    if (!validDraft(dish)) audit.issues.push('缺少符合 App validDraft 的配方字段');
    const nameOwner = text(dish.name) ? takenNames.get(nameKey(dish.name)) : null;
    if ((!mapped && takenIds.has(id)) || (nameOwner && nameOwner !== id)) audit.issues.push('已收录同 ID 或同名菜谱');
    if (audit.issues.length) continue;
    const bytes = await blob(root, commit, image, MAX_JPEG);
    const photo = jpegPayload(bytes);
    if (!photo) { audit.issues.push('JPEG 内容或结构无效'); continue; }
    const stored = putPhoto(photo);
    if (!stored || stored.photoSha256 !== digest(photo) || stored.photoBytes !== photo.length) throw new Error('照片存储回执与审核过的 JPEG 不符');
    const old = prior.get(entry.path), oldOrigin = recipeOrigin(old);
    // Keep pinned public URLs stable on unrelated upstream commits.
    const unchanged = oldOrigin && old?.recipeBlob === entry.sha && old.imageBlob === image.sha && old.imagePath === image.path;
    const pinned = unchanged ? oldOrigin.commit : commit;
    active.set(id, { ...dish, id, source: `HowToCook · ${record.recipeRights.attribution}（${record.recipeRights.license}） · 照片 ${record.imageRights.attribution}（${record.imageRights.license}）`,
      sourceUrl: sourceUrl(pinned, entry.path), imageUrl: rawUrl(pinned, image.path), cover: `recipe-photos/${id}.jpg`,
      recipeBlob: entry.sha, imageBlob: image.sha, imagePath: image.path, photoSha256: stored.photoSha256, photoBytes: stored.photoBytes });
    takenIds.add(id); takenNames.set(nameKey(dish.name), id); managedPaths.add(entry.path); audit.status = 'published';
  }
  for (const p of new Set([...changes.deleted.filter(docPath), ...byPath.keys(), ...prior.keys(), ...approvals.keys()])) {
    if (!files.has(p)) review.push({ recipePath: p, status: 'deleted', id: byPath.get(p)?.id || prior.get(p)?.id,
      records: approvals.get(p) || [], issues: ['上游已删除或不再是普通文件'], previousSourceUrl: prior.get(p)?.sourceUrl || byPath.get(p)?.sourceUrl });
  }
  // Removed recipes may remain addressable as text only while the original text grant is valid.
  // A rejected or revoked text grant leaves the old revision in the private release archive.
  const legacyIds = new Set(legacyRecipes.map(r => r.id));
  for (const [p, r] of prior) {
    if (!r.recipeBlob || active.has(r.id) || legacyIds.has(r.id)) continue;
    const records = approvals.get(p) || [];
    if (!canKeepText(records, r.recipeBlob, files)) continue;
    const { cover, imageUrl, photoSha256, photoBytes, ...history } = r;
    legacyRecipes.push(history); legacyIds.add(r.id);
  }
  const recipes = [...active.values()];
  const evidence = JSON.stringify({ upstream, changes, review });
  const reviewFile = path.join(root, 'reviews', `${commit}-${digest(evidence)}.json`);
  writeAtomic(reviewFile, evidence);
  writeAtomic(lastFile, JSON.stringify({ commit, tree, entries, managedPaths: [...managedPaths] }));
  return { recipes, legacyRecipes, upstream, review, changes, reviewFile };
}

module.exports = { collect };
