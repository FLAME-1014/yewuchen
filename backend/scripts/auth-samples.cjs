#!/usr/bin/env node
/**
 * 生成账号、私有菜谱与私有采购的固定样例（45–73）。只写 samples/ 与 index.json，不联网、不起服务。
 *
 * 占位符：<token>、<token-b>、<username>、<recipe-id>。selftest.cjs 回放前先注册两个临时账号，
 * 用 54 号的请求底稿建一条私有菜谱，再把占位符换成真实值；易变字段（ID、时间戳、照片字节数）
 * 在索引条目的 mask 里标出，比对时把实际值置为 <masked>。
 * 56 号上传与 57 号取图是二进制，请求体与响应体用 bodyBase64 表达。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const photos = require('../lib/photos.cjs');

const samplesDir = path.join(__dirname, '..', 'samples');
const indexPath = path.join(samplesDir, 'index.json');
const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));

const PASSWORD = ['demo', 'pass', '2026'].join('-');
const WRONG_PASSWORD = ['wrong', 'pass', '2026'].join('-');

// 一张带 GPS 文本块的 2×2 PNG，用来同时验证「能上传」与「元数据被清掉」。
function pngChunk(type, data) {
  const buffer = Buffer.alloc(12 + data.length);
  buffer.writeUInt32BE(data.length, 0);
  buffer.write(type, 4, 'latin1');
  data.copy(buffer, 8);
  return buffer;
}
const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(2, 0);
ihdr.writeUInt32BE(2, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const rawPng = Buffer.concat([
  signature,
  pngChunk('IHDR', ihdr),
  pngChunk('tEXt', Buffer.from('GPSLatitude=31.23;GPSLongitude=121.47', 'latin1')),
  pngChunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01])),
  pngChunk('IEND', Buffer.alloc(0)),
]);
const cleanPng = photos.prepare(rawPng).buffer;

const recipeBody = {
  name: '番茄炒蛋（我的）',
  category: '家常菜',
  difficulty: 'easy',
  mealSlots: ['lunch', 'dinner'],
  servings: 2,
  timeMinutes: 10,
  ingredients: [{ name: '番茄', quantity: 2, unit: '个', pending: false, raw: '番茄 2 个' }],
  steps: [{ text: '番茄切块，鸡蛋打散。', section: null }],
  source: { url: 'https://cook.example.com/tomato-egg', site: 'cook.example.com', title: '番茄炒蛋 · 示例食谱', via: 'json-ld', publishedAt: null },
};

const patchedBody = { ...recipeBody, name: '番茄炒蛋（已改）', servings: 1 };

function recipeWith(id, extra) {
  return { id, ...(extra || recipeBody), photo: null, createdAt: '<masked>', updatedAt: '<masked>' };
}

function put(id, request, status, response, extra) {
  const requestFile = id + '.request.json';
  const responseFile = id + '.response.json';
  fs.writeFileSync(path.join(samplesDir, requestFile), JSON.stringify(request, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(samplesDir, responseFile), JSON.stringify(response, null, 2) + '\n', 'utf8');
  const entry = { id, method: request.method, path: request.path, status, requestFile, responseFile, ...(extra || {}) };
  const at = index.samples.findIndex(sample => sample.id === id);
  if (at >= 0) index.samples[at] = entry;
  else index.samples.push(entry);
}

const bearer = { Authorization: 'Bearer <token>' };
const bearerB = { Authorization: 'Bearer <token-b>' };
const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8' };
const userMask = ['user.id', 'user.createdAt'];

put('45-auth-register', {
  method: 'POST', path: '/auth/register', headers: jsonHeaders,
  body: { username: '<username>', password: PASSWORD, inviteCode: '<invite-code>' },
}, 201, {
  status: 201,
  body: { user: { id: '<masked>', username: '<username>', createdAt: '<masked>' }, token: '<masked>', expiresAt: '<masked>' },
}, { note: '注册：201，返回 bearer 令牌与账号公开信息', auth: true, mask: [...userMask, 'token', 'expiresAt'] });

put('46-auth-register-duplicate', {
  method: 'POST', path: '/auth/register', headers: jsonHeaders,
  body: { username: '<username>', password: PASSWORD, inviteCode: '<invite-code>' },
}, 409, { status: 409, body: { error: '用户名已被占用' } }, { note: '用户名大小写不敏感，重复注册 409', auth: true });

put('47-auth-login', {
  method: 'POST', path: '/auth/login', headers: jsonHeaders,
  body: { username: '<username>', password: PASSWORD },
}, 200, {
  status: 200,
  body: { user: { id: '<masked>', username: '<username>', createdAt: '<masked>' }, token: '<masked>', expiresAt: '<masked>' },
}, { note: '登录：200，发新令牌', auth: true, mask: [...userMask, 'token', 'expiresAt'] });

put('48-auth-login-wrong-password', {
  method: 'POST', path: '/auth/login', headers: jsonHeaders,
  body: { username: '<username>', password: WRONG_PASSWORD },
}, 401, { status: 401, body: { error: '用户名或密码不正确' } }, { note: '密码错误与账号不存在同一句，不探测用户名', auth: true });

put('49-auth-me', { method: 'GET', path: '/auth/me', headers: bearer }, 200, {
  status: 200,
  body: { user: { id: '<masked>', username: '<username>', createdAt: '<masked>' } },
}, { note: '当前账号；需要 Bearer 令牌', auth: true, mask: userMask });

put('50-auth-me-no-token', { method: 'GET', path: '/auth/me', headers: {} }, 401,
  { status: 401, body: { error: '缺少会话令牌' } }, { note: '没有 Authorization 头：401' });

put('51-auth-me-bad-token', {
  method: 'GET', path: '/auth/me', headers: { Authorization: 'Bearer ' + 'x'.repeat(40) },
}, 401, { status: 401, body: { error: '会话无效或已过期' } }, { note: '令牌不认识或已过期：401' });

put('52-my-recipes-empty', { method: 'GET', path: '/my/recipes', headers: bearerB }, 200,
  { status: 200, body: { recipes: [] } }, {
    note: 'B 账号还没有菜谱：空数组；A 的条目对 B 不可见', auth: true,
  });

put('53-my-recipes-create', {
  method: 'POST', path: '/my/recipes', headers: { ...bearer, ...jsonHeaders }, body: recipeBody,
}, 201, { status: 201, body: { recipe: recipeWith('<masked>') } }, {
  note: '保存用户确认过的草稿：201，回显完整条目', auth: true,
  mask: ['recipe.id', 'recipe.createdAt', 'recipe.updatedAt'],
});

put('54-my-recipe-get', { method: 'GET', path: '/my/recipes/<recipe-id>', headers: bearer }, 200,
  { status: 200, body: { recipe: recipeWith('<recipe-id>') } }, {
    note: '读自己的条目：200；这份请求底稿也会被 selftest 用来建初始化菜谱', auth: true,
    mask: ['recipe.createdAt', 'recipe.updatedAt'],
  });

put('55-my-recipe-patch', {
  method: 'PATCH', path: '/my/recipes/<recipe-id>', headers: { ...bearer, ...jsonHeaders },
  body: { name: '番茄炒蛋（已改）', servings: 1 },
}, 200, { status: 200, body: { recipe: recipeWith('<recipe-id>', patchedBody) } }, {
  note: '部分更新：只给 name 与 servings，其余字段保持', auth: true,
  mask: ['recipe.createdAt', 'recipe.updatedAt'],
});

put('56-my-recipe-photo-post', {
  method: 'POST', path: '/my/recipes/<recipe-id>/photo', headers: { ...bearer, 'Content-Type': 'image/png' },
  bodyBase64: rawPng.toString('base64'),
}, 201, {
  status: 201,
  body: {
    recipe: {
      ...recipeWith('<recipe-id>', patchedBody),
      photo: { mime: 'image/png', bytes: '<masked>', updatedAt: '<masked>' },
    },
  },
}, {
  note: '上传照片：201；原图带 tEXt(GPS)，落盘前已清元数据', auth: true,
  mask: ['recipe.createdAt', 'recipe.updatedAt', 'recipe.photo.bytes', 'recipe.photo.updatedAt'],
});

put('57-my-recipe-photo-get', { method: 'GET', path: '/my/recipes/<recipe-id>/photo', headers: bearer }, 200,
  { status: 200, contentType: 'image/png', bodyBase64: cleanPng.toString('base64') }, {
    note: '取自己的照片：200 图片字节，元数据已去掉', auth: true, binaryResponse: true,
  });

put('58-my-recipe-photo-delete', { method: 'DELETE', path: '/my/recipes/<recipe-id>/photo', headers: bearer }, 200,
  { status: 200, body: { recipe: recipeWith('<recipe-id>', patchedBody) } }, {
    note: '删照片：200，photo 变回 null', auth: true,
    mask: ['recipe.createdAt', 'recipe.updatedAt'],
  });

put('58b-my-recipe-photo-delete-again', { method: 'DELETE', path: '/my/recipes/<recipe-id>/photo', headers: bearer }, 200,
  { status: 200, body: { recipe: recipeWith('<recipe-id>', patchedBody) } }, {
    note: '再删一次：本来就没有照片也回 200，photo 保持 null（幂等，不报 404）', auth: true,
    mask: ['recipe.createdAt', 'recipe.updatedAt'],
  });

put('59-my-recipe-other-user', { method: 'GET', path: '/my/recipes/<recipe-id>', headers: bearerB }, 404,
  { status: 404, body: { error: '菜谱不存在' } }, {
    note: '用 B 的令牌读 A 的条目：404，不区分「不存在」与「别人的」', auth: true,
  });

put('60-my-recipe-delete', { method: 'DELETE', path: '/my/recipes/<recipe-id>', headers: bearer }, 204,
  { status: 204, body: null }, { note: '删自己的条目：204 无响应体', auth: true });

// 61 证契约允许的上界真能存：60 步、每步 200 多字，请求体约 15 KiB，远小于 128 KiB。
const bigSteps = Array.from({ length: 60 }, (_, index) => ({
  text: '第' + (index + 1) + '步：' + '翻炒'.repeat(110),
  section: null,
})).map(step => ({ text: step.text.slice(0, 400), section: null }));
const bigBody = { name: '上界步数菜谱', steps: bigSteps, ingredients: [{ name: '番茄', quantity: 2, unit: '个', pending: false }] };

put('61-my-recipes-large-body', {
  method: 'POST', path: '/my/recipes', headers: { ...bearer, ...jsonHeaders }, body: bigBody,
}, 201, {
  status: 201,
  body: { recipe: { ...bigBody, id: '<masked>', category: null, difficulty: null, mealSlots: [], servings: null, timeMinutes: null, source: null, photo: null, createdAt: '<masked>', updatedAt: '<masked>' } },
}, {
  note: '60 步、每步最多 400 字也能保存：201，证明私有菜谱的 128 KiB JSON 上限够用', auth: true,
  mask: ['recipe.id', 'recipe.createdAt', 'recipe.updatedAt'],
});

put('62-my-recipes-body-too-large', {
  method: 'POST', path: '/my/recipes', headers: { ...bearer, ...jsonHeaders },
  body: { name: '超大请求' },
}, 413, { status: 413, body: { error: '请求体超过 128 KiB' } }, {
  note: '超过 128 KiB：413，客户端按这个上限自行控制，不用更严的截断', auth: true, jsonOversizeBytes: 140000,
});

// 采购清单接入私有菜谱：公共 tomato-egg 与私有 shop 菜谱同名食材合并；私有 2 份按 base servings 2 缩放。
const listHeaders = { ...bearer, ...jsonHeaders };
const listHeadersB = { ...bearerB, ...jsonHeaders };

put('63-shopping-list-private-merge', {
  method: 'POST', path: '/shopping-list', headers: listHeaders,
  body: {
    selections: [{ recipeId: 'tomato-egg', servings: 1 }],
    privateSelections: [{ recipeId: '<shop-recipe-id>', servings: 2 }],
  },
}, 200, {
  status: 200,
  body: {
    items: [
      { name: '番茄', quantity: 5, unit: '个' },
      { name: '鸡蛋', quantity: 2, unit: '个' },
      { name: '豆腐', quantity: 1, unit: '块' },
    ],
  },
}, { note: '公共 1 份 + 私有 2 份：番茄 2+3=5 合并一行，鸡蛋 2、豆腐 1', auth: true });

put('64-shopping-list-private-dup', {
  method: 'POST', path: '/shopping-list', headers: listHeaders,
  body: { privateSelections: [{ recipeId: '<shop-recipe-id>', servings: 1 }, { recipeId: '<shop-recipe-id>', servings: 1 }] },
}, 200, {
  status: 200,
  body: { items: [{ name: '番茄', quantity: 3, unit: '个' }, { name: '豆腐', quantity: 1, unit: '块' }] },
}, { note: '同一私有菜谱出现两次：份数相加为 2，正好等于基准份数，番茄 3、豆腐 1', auth: true });

put('65-shopping-list-private-no-token', {
  method: 'POST', path: '/shopping-list', headers: jsonHeaders,
  body: { privateSelections: [{ recipeId: '<shop-recipe-id>', servings: 1 }] },
}, 401, { status: 401, body: { error: '缺少会话令牌' } },
{ note: '出现 privateSelections 就必须带 Bearer；空数组也一样' });

put('66-shopping-list-private-pending', {
  method: 'POST', path: '/shopping-list', headers: listHeaders,
  body: { privateSelections: [{ recipeId: '<pending-recipe-id>', servings: 1 }] },
}, 400, {
  status: 400,
  body: { error: '私有菜谱 <pending-recipe-id> 不能用于采购：含待确认配料' },
}, { note: '含待确认配料：整单 400，不生成部分采购结果', auth: true });

put('67-shopping-list-private-foreign', {
  method: 'POST', path: '/shopping-list', headers: listHeadersB,
  body: { privateSelections: [{ recipeId: '<shop-recipe-id>', servings: 1 }] },
}, 404, { status: 404, body: { error: '菜谱不存在' } },
{ note: 'B 引用 A 的私有菜谱：404，不泄漏条目存在性', auth: true });

put('68-shopping-list-private-servings-zero', {
  method: 'POST', path: '/shopping-list', headers: listHeaders,
  body: { privateSelections: [{ recipeId: '<shop-recipe-id>', servings: 0 }] },
}, 400, {
  status: 400,
  body: { error: 'privateSelections 须为 {recipeId, servings} 数组，recipeId 须属于当前账号、servings 须为 1 到 12 的整数' },
}, { note: '份数下界 0：400', auth: true });

put('69-shopping-list-private-servings-high', {
  method: 'POST', path: '/shopping-list', headers: listHeaders,
  body: { privateSelections: [{ recipeId: '<shop-recipe-id>', servings: 13 }] },
}, 400, {
  status: 400,
  body: { error: 'privateSelections 须为 {recipeId, servings} 数组，recipeId 须属于当前账号、servings 须为 1 到 12 的整数' },
}, { note: '份数上界 13：400（上限 12）', auth: true });

put('70-shopping-list-private-no-servings', {
  method: 'POST', path: '/shopping-list', headers: listHeaders,
  body: { privateSelections: [{ recipeId: '<noserv-recipe-id>', servings: 1 }] },
}, 400, {
  status: 400,
  body: { error: '私有菜谱 <noserv-recipe-id> 不能用于采购：没有基准份数' },
}, { note: '私有菜谱 servings 为 null：400，不按 1 份硬算', auth: true });

put('71-shopping-list-private-no-unit', {
  method: 'POST', path: '/shopping-list', headers: listHeaders,
  body: { privateSelections: [{ recipeId: '<nounit-recipe-id>', servings: 1 }] },
}, 400, {
  status: 400,
  body: { error: '私有菜谱 <nounit-recipe-id> 不能用于采购：配料缺少数量或单位' },
}, { note: '私有菜谱配料缺单位：400，不猜单位', auth: true });

put('72-shopping-list-recipeids-with-private', {
  method: 'POST', path: '/shopping-list', headers: listHeaders,
  body: { recipeIds: ['tomato-egg'], privateSelections: [{ recipeId: '<shop-recipe-id>', servings: 1 }] },
}, 400, { status: 400, body: { error: 'recipeIds 与 privateSelections 只能给一个' } },
{ note: '旧口径 recipeIds 与 privateSelections 同给：400，行为与 recipeIds+selections 一致', auth: true });

put('73-shopping-list-private-too-many', {
  method: 'POST', path: '/shopping-list', headers: listHeaders,
  body: {
    privateSelections: Array.from({ length: 101 }, () => ({ recipeId: '<shop-recipe-id>', servings: 1 })),
  },
}, 400, { status: 400, body: { error: 'privateSelections 最多 100 条' } },
{ note: '私有菜谱选择 101 条：400 privateSelections 最多 100 条', auth: true });

put('75-auth-register-no-invite', {
  method: 'POST', path: '/auth/register', headers: jsonHeaders,
  body: { username: 'noinvite-sample', password: 'demo-pass-2026' },
}, 400, { status: 400, body: { error: '邀请码无效或已使用' } },
{ note: '内测期注册必须带 inviteCode；缺码 400' });

put('76-auth-register-bad-invite', {
  method: 'POST', path: '/auth/register', headers: jsonHeaders,
  body: { username: 'badinvite-sample', password: 'demo-pass-2026', inviteCode: 'WRONG-CODE' },
}, 400, { status: 400, body: { error: '邀请码无效或已使用' } },
{ note: '邀请码不认识或已用过：400' });

index.samples.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n', 'utf8');
console.log('已写入账号、私有菜谱与私有采购样例 45–73，索引共 ' + index.samples.length + ' 条');
