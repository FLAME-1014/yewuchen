#!/usr/bin/env node
/**
 * 菜谱导入样例生成：用 lib/recipe-import.cjs 的纯提取函数跑本地 HTML 夹具，
 * 产出 POST /recipes/import 的固定请求/响应样例。全程不联网、不起服务。
 *
 *   node scripts/import-samples.cjs
 *
 * 夹具在 samples/fixtures/。样例条目多了 fixture 字段：selftest.cjs 看到它就对夹具跑一次提取再比对，
 * 不再走 HTTP 回放（导入要联网，回放不能依赖真实站点）。
 * 不带夹具的两条（非法 url、内网地址）仍然走 HTTP 回放，因为它们在抓取前就被拒了。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { extractDraft } = require('../lib/recipe-import.cjs');
const { parseTarget, FetchFailure } = require('../lib/fetch-page.cjs');

const root = path.join(__dirname, '..');
const samplesDir = path.join(root, 'samples');
const indexPath = path.join(samplesDir, 'index.json');

const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));

// contentType 默认 text/html；显式传 null 表示"响应没有 Content-Type"，用来产出该边界的 422 样例。
function writeCase(id, url, expected, note, fixture, contentType = 'text/html') {
  const requestFile = id + '.request.json';
  const responseFile = id + '.response.json';
  let result;
  if (fixture) {
    const html = fs.readFileSync(path.join(samplesDir, fixture), 'utf8');
    result = extractDraft(html, { url, contentType });
  } else {
    try {
      parseTarget(url);
      throw new Error(id + ' 没有夹具，但地址居然通过了校验：' + url);
    } catch (error) {
      if (!(error instanceof FetchFailure)) throw error;
      result = { status: error.status, body: error.body };
    }
  }
  if (result.status !== expected) {
    throw new Error(id + ' 状态码 ' + result.status + ' 与预期 ' + expected + ' 不符：' + JSON.stringify(result.body));
  }
  fs.writeFileSync(path.join(samplesDir, requestFile),
    JSON.stringify({ method: 'POST', path: '/recipes/import', body: { url } }, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(samplesDir, responseFile),
    JSON.stringify({ status: result.status, body: result.body }, null, 2) + '\n', 'utf8');

  const entry = {
    id,
    method: 'POST',
    path: '/recipes/import',
    status: result.status,
    requestFile,
    responseFile,
    ...(fixture ? { fixture, contentType } : {}),
    note,
  };
  const at = index.samples.findIndex(sample => sample.id === id);
  if (at >= 0) index.samples[at] = entry;
  else index.samples.push(entry);
  console.log('已写 ' + id + ' -> ' + result.status + (fixture ? '（夹具 ' + fixture + '）' : '（无夹具，抓取前拒绝）'));
}

writeCase('35-recipe-import-jsonld', 'https://cook.example.com/tomato-egg', 200,
  '标准 Recipe JSON-LD：菜名、分类、2 人份、20 分钟、4 项配料、4 步，数量单位齐全', 'fixtures/recipe-jsonld.html');
writeCase('36-recipe-import-graph', 'https://cook.example.com/mushroom-chicken', 200,
  'JSON-LD 在 @graph 里，步骤是 HowToSection 套 HowToStep：保留小节名，1 小时 10 分 → 70 分钟', 'fixtures/recipe-graph.html');
writeCase('37-recipe-import-pending', 'https://cook.example.com/pork-pepper', 200,
  '用量待确认：适量/少许/2-3 勺留空并标 pending，猪里脊100克与两个、1/2 勺照抄，份数“2-3 人份”待确认', 'fixtures/recipe-pending.html');
writeCase('38-recipe-import-microdata', 'https://cook.example.com/garlic-greens', 200,
  '没有 JSON-LD，退回 schema.org 微数据提取，notes 注明来源方式，盐 适量仍待确认', 'fixtures/recipe-microdata.html');
writeCase('39-recipe-import-unsupported', 'https://cook.example.com/blog/what-to-eat', 422,
  '纯手写页面没有 JSON-LD 也没有微数据：422，不编造菜谱', 'fixtures/recipe-unsupported.html');
writeCase('40-recipe-import-empty-ingredients', 'https://cook.example.com/braised-pork', 422,
  '结构化数据只有菜名与份量、没有配料表：422，不补默认配料', 'fixtures/recipe-empty-ingredients.html');
writeCase('41-recipe-import-not-html', 'https://cook.example.com/cookbook.pdf', 422,
  'Content-Type 不是 HTML：422，不下载非网页内容', 'fixtures/recipe-jsonld.html', 'application/pdf');
writeCase('42-recipe-import-bad-url', 'cook.example.com/tomato-egg', 400,
  'url 不是绝对地址（缺协议）：400，抓取前就拒', null);
writeCase('43-recipe-import-blocked-url', 'http://127.0.0.1:3001/recipes', 400,
  'url 指向本机：400，私有/保留地址一律不连', null);
writeCase('44-recipe-import-missing-content-type', 'https://cook.example.com/no-content-type', 422,
  '响应没有 Content-Type：按非 HTML 拒绝并停止读取，错误里 contentType 为 null', 'fixtures/recipe-jsonld.html', null);

index.samples.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n', 'utf8');
console.log('样例索引已更新：samples/index.json（' + index.samples.length + ' 条）');
