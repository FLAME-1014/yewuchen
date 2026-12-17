'use strict';

const { readJson, SHA } = require('./howtocook-source.cjs');
const path = require('node:path');
const text = v => typeof v === 'string' && v.trim().length > 0;

function loadRights() {
  const file = process.env.MEAL_HOWTOCOOK_RIGHTS || path.join(__dirname, '../config/howtocook-rights.json');
  const config = readJson(file);
  if (config.version !== 1 || !Array.isArray(config.records)) throw new Error('授权文件需要 version:1 与 records 数组');
  const byPath = new Map();
  for (const record of config.records) {
    if (!record || !text(record.recipePath)) throw new Error('授权记录缺 recipePath');
    if (!byPath.has(record.recipePath)) byPath.set(record.recipePath, []);
    byPath.get(record.recipePath).push(record);
  }
  return byPath;
}

function evidence(grant) {
  return grant && text(grant.license) && text(grant.basis) && text(grant.attribution) && text(grant.reference);
}

function canKeepText(records, recipeBlob, files) {
  const revision = records.filter(r => r.recipeBlob === recipeBlob);
  if (revision.some(r => r.status === 'denied')) return false;
  const approved = revision.filter(r => r.status === 'approved');
  if (approved.length !== 1) return false;
  const grant = approved[0].recipeRights;
  return evidence(grant) && (!grant.licensePath || (SHA.test(grant.licenseBlob) && files.get(grant.licensePath)?.sha === grant.licenseBlob));
}

function selectApproval(records, markdown, files, images) {
  const issues = [];
  const candidates = records.filter(r => r.recipePath === markdown.path && r.recipeBlob === markdown.sha);
  // Keep superseded records as evidence, but never let a denied record for the same revision grant publication.
  if (candidates.some(r => r.status === 'denied')) issues.push('此版本有拒绝发布记录');
  const approved = candidates.filter(r => r.status === 'approved');
  if (approved.length !== 1) return { issues: [...issues, approved.length ? '本版本有多条批准记录，请明确选图' : '此原文版本缺少批准记录'] };
  const record = approved[0], image = files.get(record.imagePath);
  if (!text(record.reviewer) || !/^\d{4}-\d{2}-\d{2}$/.test(record.reviewedAt) || record.finishedDish !== true) issues.push('缺审核人、日期或成品图确认');
  if (!evidence(record.recipeRights) || !evidence(record.imageRights)) issues.push('缺原文或照片的许可、依据、凭据定位或署名');
  if (!SHA.test(record.imageBlob) || !image || image.sha !== record.imageBlob) issues.push('图片路径或 blob 已变更');
  const uses = images.filter(i => i.path === record.imagePath);
  if (!uses.length) issues.push('所选图片未在这篇原文中引用');
  else if (uses.every(i => ['materials', 'amounts'].includes(i.section) || /食材预处理|备料图|过程图|原料图|食材图/.test(i.alt))) issues.push('原文将所选图片标为食材或过程图');
  if (record.recipeRights?.licensePath) {
    const license = files.get(record.recipeRights.licensePath);
    if (!license || !SHA.test(record.recipeRights.licenseBlob) || record.recipeRights.licenseBlob !== license.sha) issues.push('原文所依赖的仓库许可已变化');
  }
  if (record.imageRights?.licensePath) {
    const license = files.get(record.imageRights.licensePath);
    if (!license || !SHA.test(record.imageRights.licenseBlob) || record.imageRights.licenseBlob !== license.sha) issues.push('照片所依赖的仓库许可已变化');
  }
  return { record, image, issues };
}

module.exports = { loadRights, selectApproval, canKeepText };
