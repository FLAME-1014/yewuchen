#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
let failures = 0;

function report(label, passed, detail) {
  const suffix = detail ? ': ' + detail : '';
  console.log('[' + (passed ? 'PASS' : 'FAIL') + '] ' + label + suffix);
  if (!passed) failures += 1;
}

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(function (entry) {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(fullPath) : [fullPath];
  });
}

function relative(filePath) {
  return path.relative(ROOT, filePath).split(path.sep).join('/');
}

function escaped(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const appJsonPath = path.join(ROOT, 'app.json');
let appConfig = null;
try {
  appConfig = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  report('app.json 可解析', true);
} catch (error) {
  report('app.json 可解析', false, error.message);
}

const pages = appConfig && Array.isArray(appConfig.pages) ? appConfig.pages : [];
if (appConfig && !Array.isArray(appConfig.pages)) {
  report('app.json pages 列表存在', false, 'pages 必须是数组');
} else if (appConfig) {
  report('app.json pages 列表存在', pages.length > 0, pages.length + ' 个页面');
}

for (const page of pages) {
  const missing = ['.js', '.json', '.wxml', '.wxss']
    .filter(function (extension) { return !fs.existsSync(path.join(ROOT, page + extension)); });
  report('页面资源 ' + page, missing.length === 0, missing.length ? '缺少 ' + missing.join(', ') : 'js/json/wxml/wxss 齐全');
}

if (appConfig) {
  const tabItems = appConfig.tabBar && Array.isArray(appConfig.tabBar.list) ? appConfig.tabBar.list : [];
  const tabPaths = tabItems.map(function (item) { return item && item.pagePath; });
  report('tabBar 恰有 4 项', tabItems.length === 4, '实际 ' + tabItems.length + ' 项');
  const absentTabs = tabPaths.filter(function (pagePath) { return !pages.includes(pagePath); });
  report('tabBar 页面均在 pages 列表', absentTabs.length === 0, absentTabs.length ? absentTabs.join(', ') : '4 项均存在');
  const firstFour = pages.slice(0, 4);
  const orderMatches = firstFour.length === 4 && firstFour.every(function (pagePath, index) { return pagePath === tabPaths[index]; });
  report('pages 前 4 项按顺序为 tab 页', orderMatches, orderMatches ? firstFour.join(', ') : '前 4 项与 tabBar.list 不一致');
}

const jsFiles = walk(ROOT).filter(function (filePath) { return path.extname(filePath) === '.js'; });
for (const filePath of jsFiles) {
  try {
    new vm.Script(fs.readFileSync(filePath, 'utf8'), { filename: filePath });
    report('JavaScript 语法 ' + relative(filePath), true);
  } catch (error) {
    const diagnostic = error.stack ? error.stack.split('\n').slice(0, 2).join(' | ') : error.message;
    report('JavaScript 语法 ' + relative(filePath), false, diagnostic);
  }
}

const networkMethods = ['request', 'upload' + 'File', 'download' + 'File'];
const networkCall = new RegExp('\\bwx\\s*\\.\\s*(?:' + networkMethods.join('|') + ')\\s*\\(', 'g');
const networkFindings = [];
const placeholderWords = [['TO', 'DO'], ['FIX', 'ME']].map(function (parts) { return parts.join(''); });
const placeholderPattern = new RegExp('\\b(?:' + placeholderWords.join('|') + ')\\b', 'g');
const placeholderFindings = [];

for (const filePath of jsFiles) {
  const source = fs.readFileSync(filePath, 'utf8');
  let match;
  while ((match = networkCall.exec(source)) !== null) {
    const line = source.slice(0, match.index).split('\n').length;
    networkFindings.push(relative(filePath) + ':' + line);
  }
  networkCall.lastIndex = 0;
  while ((match = placeholderPattern.exec(source)) !== null) {
    const line = source.slice(0, match.index).split('\n').length;
    placeholderFindings.push(relative(filePath) + ':' + line + ' (' + match[0] + ')');
  }
  placeholderPattern.lastIndex = 0;
}
report('禁止网络调用', networkFindings.length === 0, networkFindings.length ? networkFindings.join(', ') : '未发现 wx 网络 API');
report('占位标记扫描', placeholderFindings.length === 0, placeholderFindings.length ? placeholderFindings.join(', ') : '未发现占位标记');

const wxmlFiles = walk(path.join(ROOT, 'pages')).concat(walk(path.join(ROOT, 'custom-tab-bar')))
  .filter(function (filePath) { return path.extname(filePath) === '.wxml'; });
const handlerPattern = /\b(?:bindtap|bind:tap)\s*=\s*(["'])(.*?)\1/g;
const missingHandlers = [];
let checkedHandlers = 0;
for (const wxmlPath of wxmlFiles) {
  const jsPath = wxmlPath.slice(0, -'.wxml'.length) + '.js';
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  if (!fs.existsSync(jsPath)) {
    if (handlerPattern.test(wxml)) missingHandlers.push(relative(wxmlPath) + ': 缺少对应 JS 文件');
    handlerPattern.lastIndex = 0;
    continue;
  }
  const jsSource = fs.readFileSync(jsPath, 'utf8');
  let match;
  while ((match = handlerPattern.exec(wxml)) !== null) {
    const methodName = match[2].trim();
    if (!/^[A-Za-z_$][\w$]*$/.test(methodName)) continue;
    checkedHandlers += 1;
    if (!new RegExp('\\b' + escaped(methodName) + '\\b').test(jsSource)) {
      const line = wxml.slice(0, match.index).split('\n').length;
      missingHandlers.push(relative(wxmlPath) + ':' + line + ' → ' + methodName);
    }
  }
  handlerPattern.lastIndex = 0;
}
report('WXML bindtap 方法映射', missingHandlers.length === 0, missingHandlers.length ? missingHandlers.join(', ') : checkedHandlers + ' 个直接绑定均在 JS 中出现');

console.log((failures ? 'FAIL' : 'PASS') + ' 总结：' + (failures ? failures + ' 项失败' : '全部检查通过') + '；扫描 ' + jsFiles.length + ' 个 JS、' + wxmlFiles.length + ' 个 WXML。');
process.exitCode = failures ? 1 : 0;
