#!/usr/bin/env node
/**
 * 后端自测：默认自己起一个临时端口上的服务，跑完自动关掉。
 *
 *   node selftest.cjs                     # 纯 backend 自测：起临时服务（PORT=0），只跑样例与协议
 *   node selftest.cjs --base http://127.0.0.1:39117
 *                                         # 打已在运行的服务，不负责启动/关闭
 *   node selftest.cjs --qa ..\qa           # 额外回放 qa/expected-results.json（可选，目录必须存在）
 *
 * 三组必跑检查（只依赖本目录源码、samples/、data/ 与 dist/）：
 *   1. samples/index.json 的请求响应样例，逐条比对状态码与响应体（深比较）
 *   2. 内容源与详情：离线包与 data/recipes.json 同步、详情（含 difficulty/mealSlots）、首轮两道菜的食材数量不变
 *   3. 按食材发现与浏览筛选：排序、已齐/缺少、时间上限、难度与餐次筛选、零结果、参数校验与路由优先级
 * 另有一组协议补充（OPTIONS/CORS、405 的 Allow、未知路径 404、查询串忽略、items 无 purchased/key），
 * 一组采购清单份数缩放（recipeIds 兼容口径 + selections 按份数换算后同名同单位合并），
 * 一组菜谱导入（路由与入参、公开地址判定，全部不联网；带夹具的导入样例直接对 HTML 夹具跑提取）。
 * 可选一组：qa 的 api.assertions（TC-01…TC-07），只在显式给 --qa 时执行。
 *
 * 退出码 0 = 全过；1 = 有失败或服务起不来；2 = --qa 目录里没有 expected-results.json。
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createHash, randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');

// 自测用独立数据目录与固定邀请码：不碰本机真实账号，也让注册必须走邀请制。
const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'yewuchen-test-'));
const TEST_INVITE = 'TEST-INVITE-2026';
const testCatalogToken = randomBytes(32).toString('hex');
process.env.MEAL_DATA_DIR = TEST_DATA_DIR;
process.env.MEAL_INVITE_CODES = TEST_INVITE;

const { extractDraft } = require('./lib/recipe-import.cjs');
const invites = require('./lib/invites.cjs');
const auth = require('./lib/auth.cjs');
const store = require('./lib/store.cjs');
const rateLimit = require('./lib/rate-limit.cjs');
const privateRecipes = require('./lib/private-recipes.cjs');

const backendDir = __dirname;
const argv = process.argv.slice(2);
const flag = name => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const baseArg = flag('--base');
const qaFlag = flag('--qa');
const qaDir = qaFlag ? path.resolve(qaFlag) : null;
const samplesDir = path.join(backendDir, 'samples');

let pass = 0;
let fail = 0;
const failures = [];
const ok = message => { pass += 1; console.log('PASS  ' + message); };
const bad = (message, detail) => {
  fail += 1;
  failures.push(message + (detail ? ' -> ' + detail : ''));
  console.log('FAIL  ' + message + (detail ? ' | ' + detail : ''));
};

function request(base, method, urlPath, payload, headers) {
  const url = new URL(urlPath, base);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: payload === undefined
          ? headers || {}
          : { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(payload), ...(headers || {}) },
      },
      res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks);
          const text = raw.toString('utf8');
          let body;
          try { body = JSON.parse(text); } catch { body = text; }
          resolve({ status: res.statusCode, headers: res.headers, body, text, raw });
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function sameJson(a, b) {
  return stable(a) === stable(b);
}

async function waitForServer(base, child) {
  for (let i = 0; i < 80; i += 1) {
    if (child && child.exitCode !== null) throw new Error('服务进程提前退出，退出码 ' + child.exitCode);
    try {
      const res = await request(base, 'GET', '/recipes');
      if (res.status === 200) return;
    } catch { /* 还没起来 */ }
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('服务在 4 秒内没有响应 ' + base);
}

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(backendDir, 'server.cjs')], {
      cwd: backendDir,
      env: { ...process.env, PORT: '0', NODE_ENV: 'test', MEAL_CATALOG_REVIEWED_ONLY: '0', MEAL_CATALOG_SYNC: 'off', MEAL_CATALOG_ADMIN_TOKEN: testCatalogToken,
        MEAL_CATALOG_DIR: path.join(TEST_DATA_DIR, 'catalog') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => { stdout += String(d); });
    child.stderr.on('data', d => { stderr += String(d); });
    const timer = setTimeout(() => reject(new Error('启动超时：' + stderr)), 4000);
    const check = () => {
      const m = /127\.0\.0\.1:(\d+)/.exec(stdout);
      if (!m) return false;
      clearTimeout(timer);
      resolve({ child, base: 'http://127.0.0.1:' + m[1] });
      return true;
    };
    child.stdout.on('data', check);
    child.on('exit', code => {
      if (!check()) { clearTimeout(timer); reject(new Error('服务退出，退出码 ' + code + ' ' + stderr)); }
    });
  });
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  await new Promise(resolve => {
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* 已退出 */ } resolve(); }, 2000);
    child.on('exit', () => { clearTimeout(timer); resolve(); });
    child.kill('SIGTERM');
  });
}

/** 把占位符换成这次跑测生成的临时值（令牌、账号、菜谱 ID）。 */
function subst(text, vars) {
  let result = String(text);
  for (const [key, value] of Object.entries(vars)) {
    result = result.split(key).join(String(value));
  }
  return result;
}

function setPath(target, dotted, value) {
  const parts = dotted.split('.');
  let cursor = target;
  for (let index = 0; index < parts.length - 1; index += 1) {
    if (!cursor || typeof cursor !== 'object') return;
    cursor = cursor[parts[index]];
  }
  const last = parts[parts.length - 1];
  if (cursor && typeof cursor === 'object' && last in cursor) cursor[last] = value;
}

/** 比实际响应：先把 mask 里的易变字段置成 <masked>，再和期望深比较。 */
function matchesMasked(gotBody, wantBody, masks) {
  const actual = JSON.parse(JSON.stringify(gotBody === undefined ? null : gotBody));
  for (const dotted of masks || []) setPath(actual, dotted, '<masked>');
  return sameJson(actual, wantBody);
}

/** 建两个临时账号：A 由 45 号样例自己注册，这里只建 B 并给出占位符初值。 */
async function setupVars(base) {
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const usernameB = 'demo' + suffix + 'b';
  const res = await request(base, 'POST', '/auth/register',
    JSON.stringify({ username: usernameB, password: 'demo-pass-2026', inviteCode: TEST_INVITE }), { 'Content-Type': 'application/json' });
  if (res.status !== 201) throw new Error('建 B 账号失败：' + res.status + ' ' + res.text);
  return { '<username>': 'demo' + suffix + 'a', '<username-b>': usernameB, '<token-b>': res.body.token, '<invite-code>': TEST_INVITE };
}

/** 按样例 54 的请求底稿给 A 建一条菜谱，供后续详情/照片/跨账号用例使用。 */
async function seedRecipe(base, token) {
  const doc = JSON.parse(fs.readFileSync(path.join(samplesDir, '54-my-recipe-get.response.json'), 'utf8')).body.recipe;
  delete doc.id;
  delete doc.createdAt;
  delete doc.updatedAt;
  delete doc.photo;
  const res = await request(base, 'POST', '/my/recipes', JSON.stringify(doc),
    { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token });
  if (res.status !== 201) throw new Error('建初始菜谱失败：' + res.status + ' ' + res.text);
  return res.body.recipe.id;
}

/** 再建四条用途固定的私有菜谱，供采购清单样例引用：可采购、待确认、无份数、缺单位。 */
async function seedShoppingRecipes(base, token) {
  const cases = [
    ['<shop-recipe-id>', {
      name: '采购用番茄豆腐',
      servings: 2,
      ingredients: [
        { name: '番茄', quantity: 3, unit: '个', pending: false },
        { name: '豆腐', quantity: 1, unit: '块', pending: false },
      ],
      steps: [{ text: '切块下锅', section: null }],
    }],
    ['<pending-recipe-id>', {
      name: '待确认菜',
      servings: 1,
      ingredients: [{ name: '盐', quantity: null, unit: null, pending: true, raw: '盐 适量' }],
      steps: [],
    }],
    ['<noserv-recipe-id>', {
      name: '没有份数的菜',
      servings: null,
      ingredients: [{ name: '番茄', quantity: 1, unit: '个', pending: false }],
      steps: [],
    }],
    ['<nounit-recipe-id>', {
      name: '缺单位的菜',
      servings: 1,
      ingredients: [{ name: '番茄', quantity: 1, unit: null, pending: false }],
      steps: [],
    }],
  ];
  const vars = {};
  for (const [key, body] of cases) {
    const res = await request(base, 'POST', '/my/recipes', JSON.stringify(body),
      { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token });
    if (res.status !== 201) throw new Error('建采购样例菜谱失败（' + key + '）：' + res.status + ' ' + res.text);
    vars[key] = res.body.recipe.id;
  }
  return vars;
}

async function checkSamples(base) {
  const index = JSON.parse(fs.readFileSync(path.join(samplesDir, 'index.json'), 'utf8'));
  console.log('\n--- 样例回放（samples/index.json，' + index.samples.length + ' 条）');
  const vars = index.samples.some(entry => entry.auth) ? await setupVars(base) : {};
  for (const entry of index.samples) {
    const label = entry.id + ' ' + entry.method + ' ' + entry.path;
    const want = JSON.parse(subst(fs.readFileSync(path.join(samplesDir, entry.responseFile), 'utf8'), vars));
    // 导入样例带本地 HTML 夹具：直接对夹具跑一次提取再比对，不联网、不依赖真实站点。
    if (entry.fixture) {
      const html = fs.readFileSync(path.join(samplesDir, entry.fixture), 'utf8');
      const reqDoc = JSON.parse(fs.readFileSync(path.join(samplesDir, entry.requestFile), 'utf8'));
      // 索引里显式写 contentType: null 表示"响应没有 Content-Type"，别用默认值盖掉这个边界。
      const fixtureType = entry.contentType === undefined ? 'text/html' : entry.contentType;
      const got = extractDraft(html, { url: reqDoc.body.url, contentType: fixtureType });
      if (got.status !== want.status || !sameJson(got.body, want.body)) {
        bad(label + '（夹具 ' + entry.fixture + '）', JSON.stringify(got.body).slice(0, 160));
        continue;
      }
      ok(label + ' -> ' + got.status + '（夹具提取）');
      continue;
    }

    const reqText = subst(fs.readFileSync(path.join(samplesDir, entry.requestFile), 'utf8'), vars);
    const reqDoc = JSON.parse(reqText);
    const headers = reqDoc.headers
      ? Object.fromEntries(Object.entries(reqDoc.headers).map(([name, value]) => [name, subst(value, vars)]))
      : {};
    let payload;
    if (typeof reqDoc.bodyBase64 === 'string') payload = Buffer.from(reqDoc.bodyBase64, 'base64');
    else if (typeof reqDoc.rawBody === 'string') payload = reqDoc.rawBody;
    else if (entry.oversizeBytes) payload = JSON.stringify({ recipeIds: ['tomato-egg'], pad: 'x'.repeat(entry.oversizeBytes) });
    else if (entry.jsonOversizeBytes) {
      payload = JSON.stringify({
        name: '超大请求',
        ingredients: [{ name: '番茄', quantity: 1, unit: '个' }],
        pad: 'p'.repeat(entry.jsonOversizeBytes),
      });
    }
    else if (reqDoc.body !== undefined) payload = JSON.stringify(reqDoc.body);

    const got = await request(base, reqDoc.method, reqDoc.path, payload, headers);

    if (entry.id === '47-auth-login' && vars['<recipe-id>'] === undefined) {
      vars['<recipe-id>'] = await seedRecipe(base, vars['<token>']);
      Object.assign(vars, await seedShoppingRecipes(base, vars['<token>']));
    }

    if (entry.binaryResponse) {
      const type = String(got.headers['content-type'] || '').split(';')[0];
      const bodyOk = got.raw.toString('base64') === want.bodyBase64;
      if (got.status !== want.status || type !== want.contentType || !bodyOk) {
        bad(label, '状态 ' + got.status + ' 类型 ' + type + ' 字节一致 ' + bodyOk);
        continue;
      }
      ok(label + ' -> ' + got.status + '（' + type + '，' + got.raw.length + ' 字节）');
      continue;
    }

    if (got.status !== want.status) {
      bad(label + ' 状态码', '期望 ' + want.status + ' 实际 ' + got.status);
      continue;
    }
    if (want.body !== null && !matchesMasked(got.body, want.body, entry.mask)) {
      bad(label + ' 响应体', JSON.stringify(got.body));
      continue;
    }
    // 45、47 的令牌每次不同，回放时给后面的用例接上。
    if (got.body && typeof got.body.token === 'string') vars['<token>'] = got.body.token;
    ok(label + ' -> ' + got.status);
  }
}

const keyOf = item => item.name + '|' + item.unit;

async function runApiAssertions(base, scenario, res, post) {
  const items = Array.isArray(res.body && res.body.items) ? res.body.items : [];
  for (const assertion of scenario.api.assertions) {
    const id = scenario.id + ' ' + assertion.id;
    const selector = assertion.selector ? keyOf(assertion.selector) : null;
    const matched = selector ? items.filter(item => keyOf(item) === selector) : [];
    switch (assertion.kind) {
      case 'itemCountEquals':
        if (items.length !== assertion.expect) bad(id + ' 行数', '期望 ' + assertion.expect + ' 实际 ' + items.length);
        else ok(id + ' 行数 = ' + items.length);
        break;
      case 'itemQuantityEquals':
        if (!matched.length) bad(id + ' 缺物料 ' + selector);
        else if (Number(matched[0].quantity) !== Number(assertion.expect)) bad(id + ' ' + selector, '期望 ' + assertion.expect + ' 实际 ' + matched[0].quantity);
        else ok(id + ' ' + selector + ' = ' + matched[0].quantity);
        break;
      case 'itemAbsent':
        if (matched.length) bad(id + ' 不应出现 ' + selector);
        else ok(id + ' 无 ' + selector);
        break;
      case 'itemSetEquals': {
        const want = assertion.expect.map(keyOf).sort();
        const got = items.map(keyOf).sort();
        if (sameJson(want, got)) ok(id + ' 集合 = [' + got.join(', ') + ']');
        else bad(id + ' 集合', '期望 [' + want.join(', ') + '] 实际 [' + got.join(', ') + ']');
        break;
      }
      case 'statusOneOf':
        if (assertion.expect.includes(res.status)) ok(id + ' 状态 ' + res.status);
        else bad(id + ' 状态', res.status + ' 不在 ' + assertion.expect.join('/'));
        break;
      case 'emptyOrError':
        if (res.status === 200 && items.length === 0) ok(id + ' 200 且空清单');
        else if (res.status >= 400 && res.status < 500) ok(id + ' ' + res.status + ' 且给出错误说明');
        else bad(id + ' 意外状态', res.status + ' items=' + items.length);
        break;
      case 'itemsFieldAbsent': {
        const fields = items.length ? Object.keys(items[0]) : [];
        const present = assertion.expect.filter(name => fields.includes(name));
        if (present.length) bad(id + ' 响应出现字段 ' + present.join(','));
        else ok(id + ' 响应无 ' + assertion.expect.join('/') + ' 字段');
        break;
      }
      case 'duplicateIdsDeduped': {
        const dup = await post(scenario.api.request.path, JSON.stringify(assertion.request));
        const dupItems = Array.isArray(dup.body && dup.body.items) ? dup.body.items : [];
        const problems = [];
        for (const [key, quantity] of Object.entries(assertion.expect)) {
          const hit = dupItems.filter(item => keyOf(item) === key);
          if (!hit.length) problems.push(key + ' 缺失');
          else if (Number(hit[0].quantity) !== Number(quantity)) problems.push(key + ' 期望 ' + quantity + ' 实际 ' + hit[0].quantity);
        }
        if (problems.length) bad(id + ' 重复 ID 未去重', problems.join('; '));
        else ok(id + ' 重复 ID 只计一次');
        break;
      }
      default:
        if (assertion.kind === 'note') ok(id + ' 人工项：' + assertion.expect);
        else bad(id + ' 未知断言类型 ' + assertion.kind);
    }
  }
}

async function checkQaExpectations(base) {
  if (!qaDir) {
    console.log('\n--- 未给 --qa，本轮只跑 backend 内的样例与协议检查（纯 backend 自测）');
    return 0;
  }
  const file = path.join(qaDir, 'expected-results.json');
  if (!fs.existsSync(file)) {
    console.log('\n--- 找不到 ' + file);
    return 2;
  }
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  console.log('\n--- qa 预期回放（' + file + '，' + doc.scenarios.length + ' 个场景）');
  const post = (urlPath, payload) => request(base, 'POST', urlPath, payload);
  for (const scenario of doc.scenarios) {
    const req = scenario.api.request;
    const res = await request(base, req.method, req.path, JSON.stringify(req.body));
    console.log('  ' + scenario.id + ' ' + scenario.title + ' -> ' + res.status);
    if (res.status !== 200) {
      // TC-01 允许 200 或 400，交给 emptyOrError 判定；其余场景必须是 200
      if (scenario.id !== 'TC-01') bad(scenario.id + ' 状态码', '期望 200 实际 ' + res.status);
    }
    await runApiAssertions(base, scenario, res, post);
  }
  return 0;
}

async function checkProtocol(base) {
  console.log('\n--- 协议与错误边界');
  const csrf = await request(base, 'OPTIONS', '/shopping-list');
  if (csrf.status === 204 && csrf.headers['access-control-allow-methods'] === 'POST, OPTIONS') ok('OPTIONS /shopping-list -> 204 且 Allow-Methods 正确');
  else bad('OPTIONS /shopping-list', csrf.status + ' ' + JSON.stringify(csrf.headers));
  if (csrf.headers['access-control-allow-origin'] === '*') ok('CORS 允许任意来源');
  else bad('CORS 头缺失', JSON.stringify(csrf.headers));

  const method = await request(base, 'GET', '/shopping-list');
  if (method.status === 405 && /POST/.test(String(method.headers.allow))) ok('GET /shopping-list -> 405 且 Allow 含 POST');
  else bad('GET /shopping-list', method.status + ' Allow=' + method.headers.allow);

  const missing = await request(base, 'GET', '/nope');
  if (missing.status === 404) ok('GET /nope -> 404');
  else bad('GET /nope', String(missing.status));

  const query = await request(base, 'GET', '/recipes?x=1');
  if (query.status === 200 && Array.isArray(query.body.recipes)) ok('GET /recipes?x=1 -> 200（查询串被忽略）');
  else bad('GET /recipes?x=1', String(query.status));

  const recipes = await request(base, 'GET', '/recipes');
  const contractFields = ['id', 'name', 'ingredients'];
  const first = recipes.body && recipes.body.recipes && recipes.body.recipes[0];
  if (first && contractFields.every(k => k in first)) ok('GET /recipes 每项含 id/name/ingredients');
  else bad('GET /recipes 字段', JSON.stringify(first));

  const list = await request(base, 'POST', '/shopping-list', JSON.stringify({ recipeIds: ['tomato-egg'] }));
  const item = list.body && list.body.items && list.body.items[0];
  if (item && ['name', 'quantity', 'unit'].every(k => k in item) && !('purchased' in item) && !('key' in item)) {
    ok('items 仅含 name/quantity/unit，无 purchased/key');
  } else {
    bad('items 字段', JSON.stringify(item));
  }
  if (/application\/json/.test(String(list.headers['content-type']))) ok('Content-Type 为 application/json');
  else bad('Content-Type', String(list.headers['content-type']));

  const wrongType = await request(base, 'POST', '/shopping-list', JSON.stringify({ recipeIds: [1, 2] }));
  if (wrongType.status === 400) ok('recipeIds 非字符串元素 -> 400');
  else bad('recipeIds 元素类型', String(wrongType.status));

  const nullBody = await request(base, 'POST', '/shopping-list', 'null');
  if (nullBody.status === 400) ok('null 请求体 -> 400');
  else bad('null 请求体', String(nullBody.status));
}

// 首轮兼容硬线：这两道菜的 ID 与食材数量不能被内容扩充改掉。
const LOCKED_RECIPES = [
  { id: 'tomato-egg', ingredients: [{ name: '番茄', quantity: 2, unit: '个' }, { name: '鸡蛋', quantity: 2, unit: '个' }] },
  { id: 'tomato-tofu-soup', ingredients: [{ name: '番茄', quantity: 1, unit: '个' }, { name: '豆腐', quantity: 1, unit: '块' }] },
];

async function checkContent(base) {
  console.log('\n--- 内容源、离线包与详情接口');
  const data = JSON.parse(fs.readFileSync(path.join(backendDir, 'data', 'recipes.json'), 'utf8'));
  const offline = JSON.parse(fs.readFileSync(path.join(backendDir, 'dist', 'recipes.offline.json'), 'utf8'));
  if (offline.contentVersion === data.contentVersion) ok('离线包版本 = 内容源版本 ' + data.contentVersion);
  else bad('离线包版本', offline.contentVersion + ' != ' + data.contentVersion);
  if (sameJson(offline.recipes, data.recipes) && sameJson(offline.legacyRecipes, data.legacyRecipes)) ok('离线包内容与 data/recipes.json 一致（' + data.recipes.length + ' 道）');
  else bad('离线包内容与内容源不一致', '跑 npm run content:build');
  const requiredRecipeIngredients = [
    ['tomato-noodle', '鸡蛋', 1, '个'],
    ['mapo-duck-egg', '五花肉', 20, '克'],
    ['corn-ribs-soup', '排骨', 500, '克'],
  ];
  const requiredIngredientsOk = requiredRecipeIngredients.every(([id, name, quantity, unit]) => {
    const recipe = data.recipes.find(item => item.id === id);
    return !!recipe && recipe.ingredients.some(item => item.name === name && item.quantity === quantity && item.unit === unit) &&
      !(recipe.extraIngredientNames || []).includes(name);
  });
  if (requiredIngredientsOk) ok('三道菜的主料已列入精确食材并从另需核对中移除');
  else bad('三道菜主料内容', JSON.stringify(requiredRecipeIngredients));

  const list = await request(base, 'GET', '/recipes');
  const items = Array.isArray(list.body && list.body.recipes) ? list.body.recipes : [];
  if (items.length === data.recipes.length) ok('GET /recipes 返回 ' + items.length + ' 道');
  else bad('GET /recipes 道数', '期望 ' + data.recipes.length + ' 实际 ' + items.length);
  const shapeOk = items.every(item => sameJson(Object.keys(item).sort(), ['id', 'ingredients', 'name']));
  if (shapeOk) ok('GET /recipes 列表字段仍只有 id/name/ingredients');
  else bad('GET /recipes 列表字段', JSON.stringify(items[0]));
  if (list.headers['x-content-version'] === data.contentVersion) ok('X-Content-Version = ' + data.contentVersion);
  else bad('X-Content-Version', String(list.headers['x-content-version']));

  for (const locked of LOCKED_RECIPES) {
    const listed = data.legacyRecipes.find(item => item.id === locked.id);
    if (listed && !items.some(item => item.id === locked.id) && sameJson(listed.ingredients, locked.ingredients)) ok('首轮菜谱 ' + locked.id + ' 食材与数量未变');
    else bad('首轮菜谱 ' + locked.id + ' 被改动', JSON.stringify(listed && listed.ingredients));
  }

  for (const recipe of data.recipes.concat(data.legacyRecipes)) {
    const res = await request(base, 'GET', '/recipes/' + encodeURIComponent(recipe.id));
    const expected = recipe;
    if (res.status === 200 && sameJson(res.body && res.body.recipe, expected)) ok('详情 ' + recipe.id + '（' + recipe.steps.length + ' 步）');
    else bad('详情 ' + recipe.id, res.status + ' ' + JSON.stringify(res.body).slice(0, 120));
  }

  const difficultyVocabulary = ['easy', 'medium', 'hard'];
  const slotVocabulary = ['breakfast', 'lunch', 'dinner'];
  const badDifficulty = data.recipes.filter(recipe => !difficultyVocabulary.includes(recipe.difficulty));
  if (badDifficulty.length === 0) ok('每道菜 difficulty 都在 easy/medium/hard 内');
  else bad('difficulty 取值', JSON.stringify(badDifficulty.map(recipe => recipe.id)));
  const badSlot = data.recipes.filter(recipe => !Array.isArray(recipe.mealSlots) || recipe.mealSlots.length === 0
    || recipe.mealSlots.some(slot => !slotVocabulary.includes(slot)));
  if (badSlot.length === 0) ok('每道菜 mealSlots 非空且都在 breakfast/lunch/dinner 内');
  else bad('mealSlots 取值', JSON.stringify(badSlot.map(recipe => recipe.id)));

  const unknown = await request(base, 'GET', '/recipes/unknown-dish');
  if (unknown.status === 404 && String(unknown.body && unknown.body.error).includes('菜谱不存在')) ok('未知菜谱详情 -> 404 菜谱不存在');
  else bad('未知菜谱详情', unknown.status + ' ' + JSON.stringify(unknown.body));

  const wrongMethod = await request(base, 'POST', '/recipes/tomato-egg', JSON.stringify({}));
  if (wrongMethod.status === 405) ok('详情路径方法不符 -> 405');
  else bad('详情路径方法', String(wrongMethod.status));

  const noId = await request(base, 'GET', '/recipes/');
  if (noId.status === 404) ok('/recipes/ 空 ID -> 404');
  else bad('/recipes/ 空 ID', String(noId.status));
}

async function checkDiscover(base) {
  console.log('\n--- 按食材发现接口');
  const difficultyVocabulary = ['easy', 'medium', 'hard'];
  const data = JSON.parse(fs.readFileSync(path.join(backendDir, 'data', 'recipes.json'), 'utf8'));
  const offline = JSON.parse(fs.readFileSync(path.join(backendDir, 'dist', 'recipes.offline.json'), 'utf8'));
  const vocabulary = [...new Set(data.recipes.flatMap(recipe => recipe.ingredients.map(item => item.name).concat(recipe.extraIngredientNames || [])))].sort();
  if (sameJson(offline.ingredients, vocabulary)) ok('离线包含 ' + vocabulary.length + ' 个规范食材名');
  else bad('离线包 ingredients 与内容源不一致', JSON.stringify(offline.ingredients));
  if (data.recipes.length >= 14) ok('内容源至少 14 道（' + data.recipes.length + '）');
  else bad('内容源道数', data.recipes.length + ' < 14');
  if (!data.recipes.some(recipe => ['discover', 'import'].includes(recipe.id))) ok('没有与路由保留字冲突的菜谱 ID');
  else bad('存在菜谱 ID = discover/import');

  const browse = await request(base, 'GET', '/recipes/discover');
  if (browse.status === 200 && browse.body.count === data.recipes.length) ok('无食材浏览返回全部 ' + browse.body.count + ' 道');
  else bad('无食材浏览', browse.status + ' count=' + (browse.body && browse.body.count));
  const browseIds = (browse.body.recipes || []).map(row => row.id);
  const expectedBrowse = [...data.recipes].sort((a, b) => a.timeMinutes - b.timeMinutes || (a.id < b.id ? -1 : 1)).map(row => row.id);
  if (sameJson(browseIds, expectedBrowse)) ok('无食材浏览按用时、ID 排序');
  else bad('无食材浏览排序', JSON.stringify(browseIds));
  if ((browse.body.recipes || []).every(row => row.matched.length === 0 && row.missing.length === 0 && row.ready === false)) {
    ok('无食材时 matched/missing 为空且不标已齐');
  } else {
    bad('无食材字段', JSON.stringify(browse.body.recipes && browse.body.recipes[0]));
  }

  const full = await request(base, 'GET', '/recipes/discover?ingredient=%E7%95%AA%E8%8C%84&ingredient=%E9%B8%A1%E8%9B%8B');
  const expectedFull = ['sweet-tomato', 'microwave-egg-custard', 'zucchini-egg', 'spinach-egg', 'onion-egg', 'tomato-noodle'];
  const fullIds = (full.body.recipes || []).map(row => row.id);
  if (full.status === 200 && sameJson(fullIds, expectedFull)) ok('番茄+鸡蛋：已齐在前，其余按缺数、用时、ID');
  else bad('番茄+鸡蛋 排序', full.status + ' ' + JSON.stringify(fullIds));
  const noodle = (full.body.recipes || []).find(row => row.id === 'tomato-noodle');
  if (noodle && sameJson(noodle.matched, ['番茄', '鸡蛋']) && noodle.missing.includes('挂面') && !noodle.ready) {
    ok('非定量的鸡蛋也参与发现，缺挂面时不能标记为已齐');
  } else bad('挂面配方匹配', JSON.stringify(noodle));
  const ready = await request(base, 'GET', '/recipes/discover?' + new URLSearchParams([['ingredient', '番茄'], ['ingredient', '白砂糖']]));
  if (ready.body.recipes?.[0]?.id === 'sweet-tomato' && ready.body.recipes[0].ready) ok('糖拌西红柿食材已齐，排在最前');
  else bad('食材已齐', JSON.stringify(ready.body));

  const capped = await request(base, 'GET', '/recipes/discover?ingredient=%E7%95%AA%E8%8C%84&ingredient=%E9%B8%A1%E8%9B%8B&maxMinutes=10');
  const cappedIds = (capped.body.recipes || []).map(row => row.id);
  if (sameJson(cappedIds, ['microwave-egg-custard', 'onion-egg'])) ok('10 分钟上限排除挂面');
  else bad('10 分钟上限', JSON.stringify(cappedIds));

  const zero = await request(base, 'GET', '/recipes/discover?ingredient=%E5%B7%A7%E5%85%8B%E5%8A%9B');
  if (zero.status === 200 && zero.body.count === 0 && Array.isArray(zero.body.recipes) && zero.body.recipes.length === 0) ok('未知食材 -> 200 零结果');
  else bad('未知食材', zero.status + ' count=' + (zero.body && zero.body.count));

  const badMax = await request(base, 'GET', '/recipes/discover?maxMinutes=abc');
  if (badMax.status === 400) ok('maxMinutes 非整数 -> 400');
  else bad('maxMinutes 非整数', String(badMax.status));

  const wrongMethod = await request(base, 'POST', '/recipes/discover', JSON.stringify({}));
  if (wrongMethod.status === 405) ok('POST /recipes/discover -> 405');
  else bad('POST /recipes/discover', String(wrongMethod.status));

  const detail = await request(base, 'GET', '/recipes/tomato-egg');
  if (detail.status === 200 && detail.body.recipe && detail.body.recipe.id === 'tomato-egg') ok('discover 未抢占详情路由');
  else bad('详情路由', String(detail.status));

  const rowShape = (browse.body.recipes || []).every(row =>
    difficultyVocabulary.includes(row.difficulty) && Array.isArray(row.mealSlots) && row.mealSlots.length > 0);
  if (rowShape) ok('发现结果逐行带 difficulty 与 mealSlots');
  else bad('发现结果字段', JSON.stringify(browse.body.recipes && browse.body.recipes[0]));

  const timeIdSort = rows => [...rows].sort((a, b) => a.timeMinutes - b.timeMinutes || (a.id < b.id ? -1 : 1)).map(row => row.id);
  const easy = await request(base, 'GET', '/recipes/discover?difficulty=easy');
  const easyIds = (easy.body.recipes || []).map(row => row.id);
  const expectedEasy = timeIdSort(data.recipes.filter(recipe => recipe.difficulty === 'easy'));
  if (easy.status === 200 && sameJson(easyIds, expectedEasy)) ok('difficulty=easy 浏览 ' + easyIds.length + ' 道，按用时、ID 排');
  else bad('difficulty=easy', easy.status + ' ' + JSON.stringify(easyIds));

  const breakfast = await request(base, 'GET', '/recipes/discover?mealSlot=breakfast');
  const breakfastIds = (breakfast.body.recipes || []).map(row => row.id);
  const expectedBreakfast = timeIdSort(data.recipes.filter(recipe => recipe.mealSlots.includes('breakfast')));
  if (breakfast.status === 200 && sameJson(breakfastIds, expectedBreakfast)) ok('mealSlot=breakfast 浏览 ' + breakfastIds.length + ' 道');
  else bad('mealSlot=breakfast', breakfast.status + ' ' + JSON.stringify(breakfastIds));

  const bothFilters = await request(base, 'GET', '/recipes/discover?difficulty=easy&mealSlot=dinner');
  const expectedBoth = timeIdSort(data.recipes.filter(recipe => recipe.difficulty === 'easy' && recipe.mealSlots.includes('dinner')));
  if (bothFilters.status === 200 && sameJson((bothFilters.body.recipes || []).map(row => row.id), expectedBoth)) {
    ok('difficulty 与 mealSlot 之间取且（' + expectedBoth.length + ' 道）');
  } else {
    bad('难度 + 餐次组合筛选', JSON.stringify((bothFilters.body.recipes || []).map(row => row.id)));
  }

  const filteredTerms = await request(base, 'GET', '/recipes/discover?ingredient=%E7%95%AA%E8%8C%84&ingredient=%E9%B8%A1%E8%9B%8B&mealSlot=breakfast');
  const filteredIds = (filteredTerms.body.recipes || []).map(row => row.id);
  if (sameJson(filteredIds, ['microwave-egg-custard', 'tomato-noodle'])) {
    ok('食材匹配叠加餐次筛选：只留早餐候选，缺料排序不变');
  } else {
    bad('食材 + 餐次筛选', JSON.stringify(filteredIds));
  }

  const badDifficulty = await request(base, 'GET', '/recipes/discover?difficulty=%E7%AE%80%E5%8D%95');
  if (badDifficulty.status === 400) ok('未知 difficulty -> 400');
  else bad('未知 difficulty', String(badDifficulty.status));

  const badSlot = await request(base, 'GET', '/recipes/discover?mealSlot=supper');
  if (badSlot.status === 400) ok('未知 mealSlot -> 400');
  else bad('未知 mealSlot', String(badSlot.status));
}

async function checkShoppingList(base) {
  console.log('\n--- 采购清单：份数缩放与旧口径');
  const keyOfRow = row => row.name + '|' + row.unit;
  const post = payload => request(base, 'POST', '/shopping-list', JSON.stringify(payload));
  const expectItems = (res, want, label) => {
    const items = Array.isArray(res.body && res.body.items) ? res.body.items : [];
    const got = items.map(row => keyOfRow(row) + '=' + row.quantity).sort();
    const goal = want.map(row => keyOfRow(row) + '=' + row.quantity).sort();
    if (res.status === 200 && sameJson(got, goal)) ok(label + '：' + got.join('、'));
    else bad(label, res.status + ' ' + JSON.stringify(items));
  };

  // 旧口径：recipeIds 每个只计一次、按基准份数原量，双选仍是 3/2/1。
  expectItems(await post({ recipeIds: ['tomato-egg', 'tomato-tofu-soup'] }),
    [{ name: '番茄', quantity: 3, unit: '个' }, { name: '鸡蛋', quantity: 2, unit: '个' }, { name: '豆腐', quantity: 1, unit: '块' }],
    '旧双选不变（番茄 3、鸡蛋 2、豆腐 1）');

  // 新口径：番茄炒蛋 2 份 + 番茄豆腐汤 1 份。
  expectItems(await post({
    selections: [{ recipeId: 'tomato-egg', servings: 2 }, { recipeId: 'tomato-tofu-soup', servings: 1 }],
  }), [
    { name: '番茄', quantity: 5, unit: '个' },
    { name: '鸡蛋', quantity: 4, unit: '个' },
    { name: '豆腐', quantity: 1, unit: '块' },
  ], '按 2 份 / 1 份缩放（番茄 5、鸡蛋 4、豆腐 1）');

  // 目标份数 = 基准份数时与旧口径逐值相同。
  const base1 = await post({ selections: [{ recipeId: 'tomato-tofu-soup', servings: 1 }] });
  const base1Legacy = await post({ recipeIds: ['tomato-tofu-soup'] });
  if (sameJson(base1.body, base1Legacy.body)) ok('selections 目标份数 = 基准份数时与旧口径一致');
  else bad('份数 1 与旧口径不一致', JSON.stringify(base1.body));

  // 克、瓣、根同样按份数放大。
  expectItems(await post({ selections: [{ recipeId: 'garlic-greens', servings: 2 }, { recipeId: 'corn-peas', servings: 1 }] }), [
    { name: '上海青', quantity: 600, unit: '克' },
    { name: '大蒜', quantity: 4, unit: '瓣' },
    { name: '玉米粒', quantity: 100, unit: '克' },
    { name: '豌豆', quantity: 100, unit: '克' },
    { name: '胡萝卜', quantity: 1, unit: '根' },
  ], '克/瓣/根按份数放大');

  // 同一 recipeId 出现两次：份数相加。
  expectItems(await post({ selections: [{ recipeId: 'tomato-egg', servings: 1 }, { recipeId: 'tomato-egg', servings: 1 }] }),
    [{ name: '番茄', quantity: 4, unit: '个' }, { name: '鸡蛋', quantity: 4, unit: '个' }],
    '重复 recipeId 份数相加');

  const emptySelections = await post({ selections: [] });
  if (emptySelections.status === 200 && sameJson(emptySelections.body, { items: [] })) ok('空 selections -> 200 空清单');
  else bad('空 selections', emptySelections.status + ' ' + JSON.stringify(emptySelections.body));

  for (const [label, payload] of [
    ['未知 recipeId', { selections: [{ recipeId: 'tomato-unknown', servings: 1 }] }],
    ['份数为 0', { selections: [{ recipeId: 'tomato-egg', servings: 0 }] }],
    ['份数超过 12', { selections: [{ recipeId: 'tomato-egg', servings: 13 }] }],
    ['份数非整数', { selections: [{ recipeId: 'tomato-egg', servings: 1.5 }] }],
    ['selections 非数组', { selections: { recipeId: 'tomato-egg', servings: 1 } }],
    ['两种口径同时给', { recipeIds: ['tomato-egg'], selections: [{ recipeId: 'tomato-egg', servings: 2 }] }],
    ['两种口径都没给', {}],
  ]) {
    const res = await post(payload);
    if (res.status === 400) ok(label + ' -> 400');
    else bad(label, String(res.status));
  }

  // 缩放后仍按同名同单位合并：番茄炒蛋 2 份 + 番茄豆腐汤 2 份 = 番茄 6 个一行。
  expectItems(await post({
    selections: [{ recipeId: 'tomato-egg', servings: 2 }, { recipeId: 'tomato-tofu-soup', servings: 2 }],
  }), [
    { name: '番茄', quantity: 6, unit: '个' },
    { name: '鸡蛋', quantity: 4, unit: '个' },
    { name: '豆腐', quantity: 2, unit: '块' },
  ], '缩放后同名同单位仍合并成一行');
}

async function checkImport(base) {
  console.log('\n--- 菜谱链接导入：路由、入参与访问限制（不联网）');
  const post = body => request(base, 'POST', '/recipes/import', JSON.stringify(body));
  const options = await request(base, 'OPTIONS', '/recipes/import');
  if (options.status === 204 && /POST/.test(String(options.headers['access-control-allow-methods']))) {
    ok('OPTIONS /recipes/import -> 204 且 Allow-Methods 含 POST');
  } else {
    bad('OPTIONS /recipes/import', options.status + ' ' + JSON.stringify(options.headers));
  }
  const wrongMethod = await request(base, 'GET', '/recipes/import');
  if (wrongMethod.status === 405 && /POST/.test(String(wrongMethod.headers.allow))) ok('GET /recipes/import -> 405 且 Allow 含 POST');
  else bad('GET /recipes/import', wrongMethod.status + ' Allow=' + wrongMethod.headers.allow);

  for (const [label, payload] of [
    ['缺 url', {}],
    ['url 不是字符串', { url: 123 }],
    ['url 为空串', { url: '   ' }],
  ]) {
    const res = await post(payload);
    if (res.status === 400 && /url/.test(String(res.body && res.body.error))) ok(label + ' -> 400');
    else bad(label, res.status + ' ' + JSON.stringify(res.body));
  }

  for (const [label, url] of [
    ['非 http(s) 协议', 'ftp://cook.example.com/a'],
    ['带用户名或密码（抓取前拒绝）', 'https://user:secret@cook.example.com/a'],
    ['相对地址', 'cook.example.com/a'],
    ['指向 localhost', 'http://localhost/a'],
    ['内网 IPv4', 'https://10.0.0.5/a'],
    ['回环 IPv6', 'https://[::1]/a'],
    ['IPv4 映射回环（十六进制写法）', 'http://[::ffff:7f00:1]/'],
    ['IPv4 映射内网（完整展开写法）', 'http://[0:0:0:0:0:ffff:192.168.1.10]/'],
    ['IPv4 兼容段', 'http://[::127.0.0.1]/'],
    ['IPv6 文档段', 'http://[2001:db8::1]/'],
    ['内网 IPv4 映射', 'http://192.168.1.10/a'],
  ]) {
    const res = await post({ url });
    if (res.status === 400 && typeof res.body.error === 'string') ok(label + ' -> 400（抓取前拒绝）');
    else bad(label, res.status + ' ' + JSON.stringify(res.body));
  }

  const close = await request(base, 'GET', '/recipes/imports');
  if (close.status === 404 && String(close.body && close.body.error).includes('菜谱不存在')) {
    ok('/recipes/imports 不被当成导入路由（按详情 404）');
  } else {
    bad('/recipes/imports', close.status + ' ' + JSON.stringify(close.body));
  }

  // 草稿字段与详情对齐：拿 35 号样例的草稿逐键核对，避免 App 接口对不上。
  const draftCase = JSON.parse(fs.readFileSync(path.join(samplesDir, '35-recipe-import-jsonld.response.json'), 'utf8'));
  const draft = draftCase.body && draftCase.body.draft;
  const required = ['name', 'category', 'difficulty', 'mealSlots', 'servings', 'timeMinutes', 'ingredients', 'steps', 'source', 'pendingFields', 'notes'];
  if (draft && required.every(key => key in draft)) ok('导入草稿字段与详情对齐（' + required.length + ' 项）');
  else bad('导入草稿字段', JSON.stringify(draft && Object.keys(draft)));
}

async function checkPrivate(base) {
  console.log('\n--- 账号与私有菜谱：鉴权、所有权与照片边界');
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const jsonPost = (urlPath, payload, token) => request(base, 'POST', urlPath, JSON.stringify(payload),
    { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) });
  const call = (method, urlPath, token) => request(base, method, urlPath, undefined,
    token ? { Authorization: 'Bearer ' + token } : {});

  const regA = await jsonPost('/auth/register', { username: 'priv' + suffix + 'a', password: 'private-pass-1', inviteCode: TEST_INVITE });
  const regB = await jsonPost('/auth/register', { username: 'priv' + suffix + 'b', password: 'private-pass-2', inviteCode: TEST_INVITE });
  if (regA.status !== 201 || regB.status !== 201) {
    bad('临时账号注册', regA.status + '/' + regB.status + ' ' + regA.text.slice(0, 80));
    return;
  }
  ok('注册两个临时账号（201）');
  const tokenA = regA.body.token;
  const tokenB = regB.body.token;

  const noToken = await call('GET', '/my/recipes');
  if (noToken.status === 401 && String(noToken.body && noToken.body.error).includes('缺少会话令牌')) ok('无令牌访问私有接口 -> 401');
  else bad('无令牌访问', noToken.status + ' ' + JSON.stringify(noToken.body));

  const badToken = await call('GET', '/my/recipes', 'x'.repeat(40));
  if (badToken.status === 401) ok('无效令牌 -> 401');
  else bad('无效令牌', String(badToken.status));

  const shortName = await jsonPost('/auth/register', { username: 'ab', password: 'long-enough-pass' });
  const shortPass = await jsonPost('/auth/register', { username: 'ok' + suffix, password: 'short' });
  if (shortName.status === 400 && shortPass.status === 400) ok('用户名/密码不符合规则 -> 400');
  else bad('账号规则', shortName.status + '/' + shortPass.status);

  const created = await jsonPost('/my/recipes', { name: '私有测试菜', ingredients: [{ name: '番茄', quantity: 1, unit: '个' }] }, tokenA);
  if (created.status !== 201 || !created.body.recipe) {
    bad('建私有菜谱', created.status + ' ' + created.text.slice(0, 120));
    return;
  }
  ok('建私有菜谱（201）');
  const recipeId = created.body.recipe.id;

  // 上界内容：60 步、每步 200 字，PATCH 也要能收（128 KiB 上限）。
  const bigSteps = Array.from({ length: 60 }, (_, index) => ({ text: '第' + (index + 1) + '步：' + '切'.repeat(200), section: null }));
  const bigPatch = await request(base, 'PATCH', '/my/recipes/' + recipeId, JSON.stringify({ steps: bigSteps }),
    { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenA });
  if (bigPatch.status === 200 && bigPatch.body.recipe.steps.length === 60) ok('PATCH 60 步上界内容（200）');
  else bad('PATCH 上界内容', bigPatch.status + ' ' + bigPatch.text.slice(0, 100));

  // 来源字段要能完整往返：url、site、title、via、publishedAt 都保留。
  const withSource = await jsonPost('/my/recipes', {
    name: '带来源的菜',
    ingredients: [{ name: '番茄', quantity: 1, unit: '个' }],
    source: { url: 'https://cook.example.com/x', site: 'cook.example.com', title: '来源标题留档', via: 'json-ld', publishedAt: null },
  }, tokenA);
  const sourceOk = withSource.status === 201
    && withSource.body.recipe.source
    && withSource.body.recipe.source.title === '来源标题留档'
    && withSource.body.recipe.source.url === 'https://cook.example.com/x'
    && withSource.body.recipe.source.via === 'json-ld';
  if (sourceOk) ok('来源 url/site/title/via/publishedAt 保存后完整可读');
  else bad('来源字段往返', withSource.status + ' ' + JSON.stringify(withSource.body && withSource.body.recipe && withSource.body.recipe.source));

  const crossGet = await call('GET', '/my/recipes/' + recipeId, tokenB);
  const crossPatch = await request(base, 'PATCH', '/my/recipes/' + recipeId, JSON.stringify({ name: '改' }),
    { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenB });
  const crossDelete = await call('DELETE', '/my/recipes/' + recipeId, tokenB);
  const crossPhoto = await call('GET', '/my/recipes/' + recipeId + '/photo', tokenB);
  const crossErrors = [crossGet, crossPatch, crossDelete, crossPhoto].every(res => res.status === 404);
  if (crossErrors) ok('跨账号读/改/删/取图都 404，不泄漏条目存在性');
  else bad('跨账号访问', [crossGet, crossPatch, crossDelete, crossPhoto].map(res => res.status).join('/'));

  const ownEmptyPhoto = await call('GET', '/my/recipes/' + recipeId + '/photo', tokenA);
  if (ownEmptyPhoto.status === 404 && String(ownEmptyPhoto.body.error).includes('没有照片')) ok('自己的菜谱还没照片 -> 404 这篇菜谱没有照片');
  else bad('无照片', ownEmptyPhoto.status + ' ' + JSON.stringify(ownEmptyPhoto.body));

  const notImage = await request(base, 'POST', '/my/recipes/' + recipeId + '/photo', Buffer.from('hello, not an image'),
    { 'Content-Type': 'image/png', Authorization: 'Bearer ' + tokenA });
  if (notImage.status === 400) ok('伪装成 PNG 的文本 -> 400');
  else bad('非图片', notImage.status + ' ' + notImage.text.slice(0, 80));

  const tooBig = await request(base, 'POST', '/my/recipes/' + recipeId + '/photo', Buffer.alloc(5 * 1024 * 1024 + 1, 0x41),
    { 'Content-Type': 'image/png', Authorization: 'Bearer ' + tokenA });
  if (tooBig.status === 413) ok('超过 5 MiB -> 413');
  else bad('图片超限', tooBig.status + ' ' + tooBig.text.slice(0, 80));

  const pngWithMeta = buildPngWithGps();
  const upload = await request(base, 'POST', '/my/recipes/' + recipeId + '/photo', pngWithMeta,
    { 'Content-Type': 'image/png', Authorization: 'Bearer ' + tokenA });
  if (upload.status === 201 && upload.body.recipe.photo && upload.body.recipe.photo.mime === 'image/png') ok('上传合法 PNG（201）');
  else bad('上传 PNG', upload.status + ' ' + upload.text.slice(0, 120));

  // Android 侧习惯的 multipart/form-data：取第一个 image/* 部件，结果与原始字节上传等价。
  const boundary = '----meal' + Date.now().toString(36);
  const multipart = Buffer.concat([
    Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="photo"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n'),
    buildPngWithGps(),
    Buffer.from('\r\n--' + boundary + '--\r\n'),
  ]);
  const multi = await request(base, 'POST', '/my/recipes/' + recipeId + '/photo', multipart,
    { 'Content-Type': 'multipart/form-data; boundary=' + boundary, Authorization: 'Bearer ' + tokenA });
  if (multi.status === 201 && multi.body.recipe && multi.body.recipe.photo) ok('multipart 上传图片（201）');
  else bad('multipart 上传', multi.status + ' ' + multi.text.slice(0, 100));

  const noPart = Buffer.concat([
    Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="note"\r\n\r\nhello\r\n--' + boundary + '--\r\n'),
  ]);
  const multiNoImage = await request(base, 'POST', '/my/recipes/' + recipeId + '/photo', noPart,
    { 'Content-Type': 'multipart/form-data; boundary=' + boundary, Authorization: 'Bearer ' + tokenA });
  if (multiNoImage.status === 400) ok('multipart 里没有图片部件 -> 400');
  else bad('multipart 无图片', multiNoImage.status + ' ' + multiNoImage.text.slice(0, 100));

  const fetched = await call('GET', '/my/recipes/' + recipeId + '/photo', tokenA);
  const stripped = fetched.status === 200 && !fetched.raw.includes('GPSLatitude');
  if (stripped) ok('取图 200，且 GPS 文本块已被清掉（' + fetched.raw.length + ' 字节）');
  else bad('取图或去元数据', fetched.status + ' 含 GPS=' + fetched.raw.includes('GPSLatitude'));
  const removed = await call('DELETE', '/my/recipes/' + recipeId + '/photo', tokenA);
  if (removed.status === 200 && removed.body.recipe.photo === null) ok('删照片（200，photo=null）');
  else bad('删照片', removed.status + ' ' + JSON.stringify(removed.body));

  // 幂等：本来就没有照片时再删一次也回 200，不报 404。
  const removedAgain = await call('DELETE', '/my/recipes/' + recipeId + '/photo', tokenA);
  if (removedAgain.status === 200 && removedAgain.body.recipe.photo === null) ok('重复删照片仍 200（幂等）');
  else bad('重复删照片', removedAgain.status + ' ' + JSON.stringify(removedAgain.body));

  const afterDelete = await call('GET', '/my/recipes/' + recipeId + '/photo', tokenA);
  if (afterDelete.status === 404) ok('删后取图 404');
  else bad('删后取图', String(afterDelete.status));

  const deleted = await call('DELETE', '/my/recipes/' + recipeId, tokenA);
  if (deleted.status === 204) ok('删除私有菜谱（204）');
  else bad('删除私有菜谱', String(deleted.status));
  const gone = await call('GET', '/my/recipes/' + recipeId, tokenA);
  if (gone.status === 404) ok('删后读条目 404');
  else bad('删后读条目', String(gone.status));

  const logout = await request(base, 'POST', '/auth/logout', JSON.stringify({}), { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenA });
  const afterLogout = await call('GET', '/auth/me', tokenA);
  if (logout.status === 200 && afterLogout.status === 401) ok('登出后旧令牌立即失效（401）');
  else bad('登出', logout.status + '/' + afterLogout.status);

  // 邀请制：缺码/错码拒绝；文件里的码一次性，用掉后再注册失败。
  const noInvite = await jsonPost('/auth/register', { username: 'noinv' + suffix, password: 'invite-pass-123' });
  const badInvite = await jsonPost('/auth/register', { username: 'badinv' + suffix, password: 'invite-pass-123', inviteCode: 'WRONG-CODE' });
  if (noInvite.status === 400 && badInvite.status === 400) ok('注册缺邀请码 / 错邀请码 -> 400');
  else bad('邀请码校验', noInvite.status + '/' + badInvite.status);

  const fileCode = invites.generate(1, 'selftest 一次性校验')[0];
  const onceA = await jsonPost('/auth/register', { username: 'once' + suffix + 'a', password: 'invite-pass-123', inviteCode: fileCode });
  const onceB = await jsonPost('/auth/register', { username: 'once' + suffix + 'b', password: 'invite-pass-123', inviteCode: fileCode });
  if (onceA.status === 201 && onceB.status === 400) ok('邀请码一次性：第一次 201，复用 400');
  else bad('邀请码一次性', onceA.status + '/' + onceB.status);

  // 注册限流：同一 IP 每分钟够多条后必须 429，并带 Retry-After。
  let limited = null;
  for (let index = 0; index < 45 && !limited; index += 1) {
    const res = await jsonPost('/auth/register', { username: 'rate' + suffix + index, password: 'invite-pass-123', inviteCode: TEST_INVITE });
    if (res.status === 429) limited = res;
  }
  if (limited && limited.headers['retry-after']) ok('注册限流触发 429，带 Retry-After ' + limited.headers['retry-after'] + ' 秒');
  else bad('注册限流', limited ? '缺 Retry-After' : '45 次内未触发 429');
}

// 只对默认自启服务的临时目录执行，不向 --base 指定的服务写入安全测试夹具。
async function checkAccountSecurity() {
  console.log('\n--- 账号安全：当前口令、凭据变更与会话撤销（临时目录）');
  const password = randomBytes(16).toString('hex');
  const newPassword = randomBytes(16).toString('hex');
  const wrongPassword = password + '-wrong';
  const expect = (condition, label) => condition ? ok(label) : bad(label);
  const expectResult = (result, status, body, label) => expect(result.status === status && sameJson(result.body, body), label);
  const snapshot = () => [store.usersFile, store.sessionsFile, invites.invitesFile].map(file => fs.readFileSync(file, 'utf8'));
  const valid = token => !auth.authenticate('Bearer ' + token).status;
  const fileInvite = invites.generate(1, 'selftest 账号安全')[0];
  const regA = await auth.register('security_a', password, fileInvite);
  const regB = await auth.register('security_b', password, TEST_INVITE);
  if (regA.status !== 201 || regB.status !== 201) throw new Error('账号安全临时夹具注册失败');
  const userId = regA.body.user.id;
  const token = regA.body.token;
  const digest = auth.tokenHash(token);
  const otherA = await auth.login('security_a', password);
  const otherA2 = await auth.login('security_a', password);
  const otherB = await auth.login('security_b', password);
  const expiredToken = randomBytes(32).toString('hex');
  const sessions = store.readSessions();
  const expired = { tokenHash: auth.tokenHash(expiredToken), userId,
    createdAt: new Date(Date.now() - auth.SESSION_TTL_MS - 1000).toISOString(), expiresAt: new Date(Date.now() - 1000).toISOString() };
  sessions.sessions.push(expired);
  store.writeSessions(sessions);
  const recipe = await privateRecipes.createRecipe(userId, { name: '账号安全保留菜谱', ingredients: [{ name: '番茄', quantity: 1, unit: '个' }] });
  await privateRecipes.setPhoto(userId, recipe.id, buildPngWithGps());
  const recipesBefore = fs.readFileSync(path.join(store.recipesDir, userId + '.json'), 'utf8');
  const recipeDoc = store.readUserRecipes(userId);
  const photoFile = store.photoPath(recipeDoc.recipes[0].photo.name);
  const photoBefore = fs.readFileSync(photoFile);
  const before = snapshot();
  const usersBefore = store.readUsers();
  const userBefore = usersBefore.users.find(user => user.id === userId);
  const currentBefore = sessions.sessions.find(session => session.tokenHash === digest);
  const foreignBefore = sessions.sessions.filter(session => session.userId !== userId);

  expectResult(await auth.changePassword(userId, digest, wrongPassword, newPassword), 403, { error: '当前密码不正确' }, '改密错误当前密码 -> 403');
  expectResult(await auth.revokeOtherSessions(userId, digest, wrongPassword), 403, { error: '当前密码不正确' }, '撤销错误当前密码 -> 403');
  expect(sameJson(snapshot(), before) && [token, otherA.body.token, otherA2.body.token, regB.body.token, otherB.body.token].every(valid),
    '错误当前密码不改凭据/会话/邀请文件，当前及其他会话全部保留');
  const invalid = [
    await auth.changePassword(userId, digest, password, 'x'.repeat(7)),
    await auth.changePassword(userId, digest, password, 'x'.repeat(129)),
    await auth.changePassword(userId, digest, password, 12345678),
    await auth.changePassword(userId, digest, undefined, newPassword),
    await auth.revokeOtherSessions(userId, digest, {}),
  ];
  expect(invalid.every(result => result.status === 400) && sameJson(snapshot(), before), '缺失/非字符串当前密码与不合法新密码 -> 400，文件不变');

  expectResult(await auth.changePassword(userId, digest, password, newPassword), 200, { ok: true, revokedSessions: 2 },
    '正确改密只返回 ok/revokedSessions，撤销数仅含有效其他会话');
  const usersAfter = store.readUsers();
  const userAfter = usersAfter.users.find(user => user.id === userId);
  expect(userAfter.salt !== userBefore.salt && userAfter.hash !== userBefore.hash
    && auth.verifyPassword(newPassword, userAfter.salt, userAfter.hash) && !auth.verifyPassword(password, userAfter.salt, userAfter.hash),
  '改密重新生成 scrypt 盐/哈希，新密码可验证、旧密码不可验证');
  const expectedUsers = JSON.parse(JSON.stringify(usersBefore));
  Object.assign(expectedUsers.users.find(user => user.id === userId), { salt: userAfter.salt, hash: userAfter.hash });
  expect(sameJson(usersAfter, expectedUsers), '改密仅修改当前账号 salt/hash，账号 ID/公开字段及其他用户不变');
  const afterSessions = store.readSessions().sessions;
  expect(valid(token) && sameJson(afterSessions.find(session => session.tokenHash === digest), currentBefore), '改密保留原 bearer、完整会话及原过期时间');
  expect(!valid(otherA.body.token) && !valid(otherA2.body.token) && !valid(expiredToken)
    && sameJson(afterSessions.find(session => session.tokenHash === expired.tokenHash), expired), '其他有效会话立即失效，已过期会话不计数、不改写');
  expect(sameJson(afterSessions.filter(session => session.userId !== userId), foreignBefore) && valid(regB.body.token) && valid(otherB.body.token),
    '改密不修改其他用户的会话');
  const oldLogin = await auth.login('security_a', password);
  const newLogin = await auth.login('security_a', newPassword);
  expect(oldLogin.status === 401 && newLogin.status === 200, '改密后旧密码登录失败，新密码登录成功');
  const usersAfterChange = fs.readFileSync(store.usersFile, 'utf8');
  expectResult(await auth.revokeOtherSessions(userId, digest, newPassword), 200, { ok: true, revokedSessions: 1 }, '撤销其他会话保留当前 bearer');
  expectResult(await auth.revokeOtherSessions(userId, digest, newPassword), 200, { ok: true, revokedSessions: 0 }, '重复撤销幂等，返回 0');
  expect(valid(token) && !valid(newLogin.body.token) && sameJson(store.readSessions().sessions.find(session => session.tokenHash === digest), currentBefore)
    && fs.readFileSync(store.usersFile, 'utf8') === usersAfterChange, '撤销不改凭据、当前会话或 expiry');
  expect(fs.readFileSync(invites.invitesFile, 'utf8') === before[2]
    && fs.readFileSync(path.join(store.recipesDir, userId + '.json'), 'utf8') === recipesBefore
    && fs.readFileSync(photoFile).equals(photoBefore), '账号安全操作保留原邀请码历史、私有菜谱及照片');
  expect([store.usersFile, store.sessionsFile, invites.invitesFile].every(file => path.dirname(file) === TEST_DATA_DIR && fs.existsSync(file)),
    '用户/会话/邀请文件仍位于原临时存储目录');

  const boundary = await auth.register('security_bounds', password, TEST_INVITE);
  const boundsId = boundary.body.user.id;
  const boundsDigest = auth.tokenHash(boundary.body.token);
  const minChange = await auth.changePassword(boundsId, boundsDigest, password, 'm'.repeat(8));
  const maxChange = await auth.changePassword(boundsId, boundsDigest, 'm'.repeat(8), 'M'.repeat(128));
  expect(minChange.status === 200 && maxChange.status === 200 && valid(boundary.body.token), '新密码 8 位和 128 位边界均可保存，当前会话保留');
  const raceOther = await auth.login('security_bounds', 'M'.repeat(128));
  const raced = await Promise.all([
    auth.changePassword(boundsId, boundsDigest, 'M'.repeat(128), newPassword),
    auth.changePassword(boundsId, auth.tokenHash(raceOther.body.token), 'M'.repeat(128), password),
    auth.login('security_bounds', 'M'.repeat(128)),
  ]);
  expect(sameJson(raced.map(result => result.status), [200, 401, 401]) && valid(boundary.body.token) && !valid(raceOther.body.token),
    '并发改密/旧会话改密/旧密码登录按锁串行，撤销后的会话不能再改密');

  checkAccountSecurityRateLimit();
  await checkAccountSecurityRoutes({ password, newPassword, wrongPassword, expiredToken, expect, expectResult, snapshot });
  await checkAccountLifecycle();
}

function checkAccountSecurityRateLimit() {
  console.log('\n--- 账号安全限流：IP/账号各 5 次固定 10 分钟窗口');
  const originalNow = Date.now;
  const start = originalNow();
  let time = start;
  const expect = (condition, label) => condition ? ok(label) : bad(label);
  try {
    Date.now = () => time;
    rateLimit.reset();
    const firstFive = Array.from({ length: 5 }, () => rateLimit.hitAccountSecurity('ip-a', 'user-a'));
    const sixth = rateLimit.hitAccountSecurity('ip-a', 'user-a');
    expect(firstFive.every(result => result.allowed) && !sixth.allowed && sixth.retryAfter === 600, '同 IP/账号前 5 次允许，第 6 次拒绝，Retry-After 为 600 秒');
    time = start + 1001;
    expect(rateLimit.hitAccountSecurity('ip-a', 'user-a').retryAfter === 599, 'Retry-After 随固定窗口剩余秒数向上取整');
    time = start + 590000;
    const nearEnd = rateLimit.hitAccountSecurity('ip-a', 'user-a');
    time = start + 600000;
    expect(nearEnd.retryAfter === 10 && rateLimit.hitAccountSecurity('ip-a', 'user-a').allowed, '被拒请求不延长窗口，10 分钟到期恢复');

    rateLimit.reset();
    const byAccount = Array.from({ length: 5 }, (_, index) => rateLimit.hitAccountSecurity('ip-' + index, 'target'));
    expect(byAccount.every(result => result.allowed) && !rateLimit.hitAccountSecurity('new-ip', 'target').allowed
      && rateLimit.hitAccountSecurity('other-ip', 'other-user').allowed, '换 IP 不能绕过账号窗口，独立账号/IP 不受影响');
    rateLimit.reset();
    const byIp = Array.from({ length: 5 }, (_, index) => rateLimit.hitAccountSecurity('same-ip', 'user-' + index));
    expect(byIp.every(result => result.allowed) && !rateLimit.hitAccountSecurity('same-ip', 'another-user').allowed
      && rateLimit.hitAccountSecurity('another-ip', 'another-user').allowed, '换账号不能绕过 IP 窗口，换到独立 IP 仍可尝试该账号');
  } finally {
    Date.now = originalNow;
    rateLimit.reset();
  }
}

async function checkAccountSecurityRoutes({ password, newPassword, wrongPassword, expiredToken, expect, expectResult, snapshot }) {
  console.log('\n--- 账号安全 HTTP：鉴权、路由、响应及共享限流');
  const changePath = '/auth/password/change';
  const revokePath = '/auth/sessions/revoke-others';
  const reg = await auth.register('security_http', password, TEST_INVITE);
  const other = await auth.login('security_http', password);
  const other2 = await auth.login('security_http', password);
  const foreign = await auth.login('security_b', password);
  const token = reg.body.token;
  const headers = { Authorization: 'Bearer ' + token };
  const currentBefore = auth.authenticate(headers.Authorization).session;
  let spawned;
  try {
    spawned = await startServer();
    const base = spawned.base;
    for (const urlPath of [changePath, revokePath]) {
      const options = await request(base, 'OPTIONS', urlPath);
      const method = await request(base, 'GET', urlPath);
      expect(options.status === 204 && options.headers['access-control-allow-methods'] === 'POST, OPTIONS'
        && method.status === 405 && method.headers.allow === 'POST, OPTIONS', urlPath + ' OPTIONS/405 与 Allow 正确');
      const noToken = await request(base, 'POST', urlPath, '{}');
      const badToken = await request(base, 'POST', urlPath, '{}', { Authorization: 'Bearer ' + 'x'.repeat(40) });
      const expired = await request(base, 'POST', urlPath, '{}', { Authorization: 'Bearer ' + expiredToken });
      expect([noToken, badToken, expired].every(result => result.status === 401 && result.headers['www-authenticate'] === 'Bearer'),
        urlPath + ' 缺失/无效/过期 bearer 均返回标准 401');
    }
    const routes = await Promise.all(['/auth/password/changes', '/auth/sessions/revoke-others/extra'].map(urlPath => request(base, 'POST', urlPath, '{}', headers)));
    expect(routes.every(result => result.status === 404), '账号安全路由只匹配完整路径');
    const before = snapshot();
    const invalid = [
      await request(base, 'POST', changePath, JSON.stringify({ newPassword }), headers),
      await request(base, 'POST', revokePath, 'null', headers),
      await request(base, 'POST', changePath, '{', headers),
      await request(base, 'POST', revokePath, JSON.stringify({ currentPassword: password, padding: 'x'.repeat(16384) }), headers),
      await request(base, 'POST', changePath, JSON.stringify({ currentPassword: password, newPassword: 'short' }), headers),
    ];
    expect(sameJson(invalid.map(result => result.status), [400, 400, 400, 413, 400]) && sameJson(snapshot(), before),
      '缺字段、null、非法 JSON、超 16 KiB 与短新密码被拒，凭据与会话均不变');
  } finally {
    await stopServer(spawned?.child);
  }

  try {
    spawned = await startServer();
    const base = spawned.base;
    const post = (urlPath, body, bearer = token) => request(base, 'POST', urlPath, JSON.stringify(body), { Authorization: 'Bearer ' + bearer });
    const me = bearer => request(base, 'GET', '/auth/me', undefined, { Authorization: 'Bearer ' + bearer });
    const before = snapshot();
    const wrongChange = await post(changePath, { currentPassword: wrongPassword, newPassword });
    const wrongRevoke = await post(revokePath, { currentPassword: wrongPassword });
    expect([wrongChange, wrongRevoke].every(result => result.status === 403 && result.body.error === '当前密码不正确'
      && !result.headers['www-authenticate']) && sameJson(snapshot(), before) && (await me(token)).status === 200,
      'HTTP 错密码 -> 403，不清除或修改会话及凭据');
    expectResult(await post(changePath, { currentPassword: password, newPassword }), 200, { ok: true, revokedSessions: 2 }, 'HTTP 改密成功仅返回 ok/revokedSessions');
    const currentMe = await me(token);
    const revokedMe = await me(other.body.token);
    const revokedMe2 = await me(other2.body.token);
    const foreignMe = await me(foreign.body.token);
    expect(currentMe.status === 200 && revokedMe.status === 401 && revokedMe2.status === 401 && foreignMe.status === 200
      && sameJson(auth.authenticate(headers.Authorization).session, currentBefore), 'HTTP 改密保留当前 expiry、撤销其他有效 bearer，其他用户仍有效');
    const oldLogin = await post('/auth/login', { username: 'security_http', password });
    const newLogin = await post('/auth/login', { username: 'security_http', password: newPassword });
    expect(oldLogin.status === 401 && newLogin.status === 200, 'HTTP 改密后旧密码无法登录，新密码可登录');
    expectResult(await post(revokePath, { currentPassword: newPassword }), 200, { ok: true, revokedSessions: 1 }, 'HTTP 撤销其他会话成功，仅返回数量');
    expectResult(await post(revokePath, { currentPassword: newPassword }), 200, { ok: true, revokedSessions: 0 }, 'HTTP 再次撤销返回 0');
    expect((await me(token)).status === 200 && (await me(newLogin.body.token)).status === 401 && (await me(foreign.body.token)).status === 200,
      'HTTP 撤销后当前会话及其他用户保留，其他 bearer 失效');
    const beforeLimit = snapshot();
    const limited = await post(changePath, { currentPassword: newPassword, newPassword: password });
    const limitedOtherAccount = await post(revokePath, { currentPassword: password }, foreign.body.token);
    expect([limited, limitedOtherAccount].every(result => result.status === 429 && /^\d+$/.test(result.headers['retry-after'])
      && Number(result.headers['retry-after']) > 0 && Number(result.headers['retry-after']) <= 600) && sameJson(snapshot(), beforeLimit),
      '两接口共同计入 IP/账号前 5 次，之后返回 429 + Retry-After，换账号仍受 IP 限制且不写文件');
    expect(String(limited.headers['access-control-expose-headers']).split(/,\s*/).includes('Retry-After'), 'CORS 向客户端暴露 Retry-After');
  } finally {
    await stopServer(spawned?.child);
  }
}

async function checkAccountLifecycle() {
  console.log('\n--- 账号生命周期：恢复码、密码找回与账号删除（临时目录）');
  const expect = (condition, label) => condition ? ok(label) : bad(label);
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const username = 'life' + suffix;
  const password = randomBytes(16).toString('hex');
  const nextPassword = randomBytes(16).toString('hex');
  const finalPassword = randomBytes(16).toString('hex');
  const fileInvite = invites.generate(1, 'selftest 生命周期恢复码')[0];
  const registered = await auth.register(username, password, fileInvite);
  const otherSession = await auth.login(username, password);
  const thirdSession = await auth.login(username, password);
  const foreign = await auth.register('foreign' + suffix, password, TEST_INVITE);
  if (registered.status !== 201 || otherSession.status !== 200 || thirdSession.status !== 200 || foreign.status !== 201) {
    throw new Error('账号生命周期临时夹具注册失败');
  }

  let spawned;
  try {
    spawned = await startServer();
    const base = spawned.base;
    const token = registered.body.token;
    const post = (urlPath, body, bearer = token) => request(base, 'POST', urlPath, JSON.stringify(body),
      bearer ? { Authorization: 'Bearer ' + bearer } : {});
    const me = bearer => request(base, 'GET', '/auth/me', undefined, { Authorization: 'Bearer ' + bearer });
    const recoverPath = '/auth/password/recover';
    const codesPath = '/auth/recovery-codes';
    const codesOptions = await request(base, 'OPTIONS', codesPath);
    const codesWrongMethod = await request(base, 'GET', codesPath);
    const recoverOptions = await request(base, 'OPTIONS', recoverPath);
    expect(codesOptions.status === 204 && codesOptions.headers['access-control-allow-methods'] === 'POST, OPTIONS'
      && codesWrongMethod.status === 405 && codesWrongMethod.headers.allow === 'POST, OPTIONS'
      && recoverOptions.status === 204, '恢复码与找回路由 OPTIONS/405 方法列表正确');

    const missingBearer = await request(base, 'POST', codesPath, JSON.stringify({ currentPassword: password }));
    const invalidBearer = await request(base, 'POST', codesPath, JSON.stringify({ currentPassword: password }),
      { Authorization: 'Bearer ' + 'x'.repeat(40) });
    const beforeBadGenerate = fs.readFileSync(store.usersFile, 'utf8');
    const missingPassword = await post(codesPath, {});
    const wrongPassword = await post(codesPath, { currentPassword: password + '-wrong' });
    expect([missingBearer, invalidBearer].every(result => result.status === 401 && result.headers['www-authenticate'] === 'Bearer')
      && missingPassword.status === 400 && wrongPassword.status === 403
      && fs.readFileSync(store.usersFile, 'utf8') === beforeBadGenerate,
    '生成恢复码要求 bearer 和当前口令，缺口令 400、错口令 403 且不改存储');

    const generated = await post(codesPath, { currentPassword: password });
    const codes = generated.body && generated.body.codes;
    const userId = registered.body.user.id;
    const persisted = store.readUsers().users.find(user => user.id === userId);
    const serializedUsers = fs.readFileSync(store.usersFile, 'utf8');
    const codeHash = code => createHash('sha256').update(code.toUpperCase().replace(/[\s-]/g, '')).digest('hex');
    expect(generated.status === 200 && sameJson(Object.keys(generated.body).sort(), ['codes', 'ok'])
      && generated.body.ok === true && Array.isArray(codes) && codes.length === 8
      && new Set(codes).size === 8 && codes.every(code => /^[A-F0-9]{4}(?:-[A-F0-9]{4}){7}$/.test(code))
      && persisted.recoveryCodeHashes.length === 8 && codes.every(code => persisted.recoveryCodeHashes.includes(codeHash(code)))
      && codes.every(code => !serializedUsers.includes(code)),
    '生成八个一次性码，账号文件只保存 SHA-256 哈希');

    const regenerated = await post(codesPath, { currentPassword: password });
    const replacementCodes = regenerated.body && regenerated.body.codes;
    const replacedUser = store.readUsers().users.find(user => user.id === userId);
    const oldCodeAttempt = await auth.recoverPassword(username, codes[0], nextPassword);
    expect(regenerated.status === 200 && replacementCodes.length === 8
      && replacementCodes.every(code => !codes.includes(code)) && replacedUser.recoveryCodeHashes.length === 8
      && oldCodeAttempt.status === 401 && sameJson(oldCodeAttempt.body, { error: '用户名、恢复码或密码不正确' }),
    '重新生成会替换整个未用集合，旧恢复码失效');

    const genericUnknown = await post(recoverPath, { username: 'missing' + suffix, recoveryCode: replacementCodes[0], newPassword: nextPassword }, null);
    const genericInvalid = await post(recoverPath, { username, recoveryCode: 'invalid-code', newPassword: 'short' }, null);
    const invalidPassword = await post(recoverPath, { username, recoveryCode: replacementCodes[0], newPassword: 'short' }, null);
    const normalizedCode = replacementCodes[0].toLowerCase().replace(/-/g, ' ');
    const recovered = await post(recoverPath, { username, recoveryCode: normalizedCode, newPassword: nextPassword }, null);
    const genericRecoveryBody = { error: '用户名、恢复码或密码不正确' };
    expect(genericUnknown.status === 401 && genericInvalid.status === 401
      && sameJson(genericUnknown.body, genericRecoveryBody) && sameJson(genericInvalid.body, genericRecoveryBody)
      && invalidPassword.status === 400 && recovered.status === 200 && sameJson(recovered.body, { ok: true })
      && !Object.prototype.hasOwnProperty.call(recovered.body, 'token'),
    '找回用相同通用 401 隐藏用户状态，验证码忽略大小写/空格/连字符且成功不发令牌');

    const userAfterRecovery = store.readUsers().users.find(user => user.id === userId);
    const sessionsAfterRecovery = store.readSessions().sessions.filter(session => session.userId === userId);
    const originalSessions = await Promise.all([token, otherSession.body.token, thirdSession.body.token].map(me));
    const foreignStillValid = await me(foreign.body.token);
    const oldLogin = await post('/auth/login', { username, password }, null);
    const newLogin = await post('/auth/login', { username, password: nextPassword }, null);
    const usedCode = await post(recoverPath, { username, recoveryCode: replacementCodes[0], newPassword: finalPassword }, null);
    const rateLimited = await post(recoverPath, { username, recoveryCode: replacementCodes[1], newPassword: finalPassword }, null);
    expect(userAfterRecovery.recoveryCodeHashes.length === 7 && sessionsAfterRecovery.length === 0
      && originalSessions.every(result => result.status === 401) && foreignStillValid.status === 200
      && oldLogin.status === 401 && newLogin.status === 200
      && usedCode.status === 401 && sameJson(usedCode.body, genericRecoveryBody)
      && rateLimited.status === 429 && /^\d+$/.test(rateLimited.headers['retry-after'])
      && Number(rateLimited.headers['retry-after']) > 0 && Number(rateLimited.headers['retry-after']) <= 600,
    '找回只消耗一个码、撤销全部旧会话，旧口令失效，第六次尝试限流');
    const secondRecovery = await auth.recoverPassword(username, replacementCodes[1], finalPassword);
    expect(secondRecovery.status === 200
      && store.readUsers().users.find(user => user.id === userId).recoveryCodeHashes.length === 6
      && auth.authenticate('Bearer ' + newLogin.body.token).status === 401,
    '未使用的其他码仍可用，并再次撤销刚登录的会话');

    const raceUsername = 'race' + suffix;
    const racePassword = randomBytes(16).toString('hex');
    const raceUser = await auth.register(raceUsername, racePassword, TEST_INVITE);
    const raceCodes = await auth.generateRecoveryCodes(raceUser.body.user.id, auth.tokenHash(raceUser.body.token), racePassword);
    const racingResults = await Promise.all([
      auth.recoverPassword(raceUsername, raceCodes.body.codes[0], nextPassword),
      auth.recoverPassword(raceUsername, raceCodes.body.codes[0], finalPassword),
    ]);
    const raceDoc = store.readUsers().users.find(user => user.id === raceUser.body.user.id);
    expect(raceUser.status === 201 && raceCodes.status === 200
      && sameJson(racingResults.map(result => result.status).sort(), [200, 401])
      && raceDoc.recoveryCodeHashes.length === 7
      && store.readSessions().sessions.every(session => session.userId !== raceUser.body.user.id),
    '并发提交同一恢复码时恰有一个请求成功且只消费一次');
  } finally {
    await stopServer(spawned?.child);
  }

  checkPasswordRecoveryRateLimit();
  await checkAccountDeletion();
}

function checkPasswordRecoveryRateLimit() {
  console.log('\n--- 找回限流：IP 与用户名独立固定窗口');
  const originalNow = Date.now;
  const start = originalNow();
  let time = start;
  const expect = (condition, label) => condition ? ok(label) : bad(label);
  try {
    Date.now = () => time;
    rateLimit.reset();
    const byIp = Array.from({ length: 5 }, (_, index) => rateLimit.hitPasswordRecovery('recovery-ip', 'user-' + index));
    const ipBlocked = rateLimit.hitPasswordRecovery('recovery-ip', 'another-user');
    expect(byIp.every(result => result.allowed) && !ipBlocked.allowed && ipBlocked.retryAfter === 600
      && rateLimit.hitPasswordRecovery('other-ip', 'another-user').allowed,
    '同 IP 五次后限制不同用户名，独立 IP 仍可尝试');
    rateLimit.reset();
    const byUsername = Array.from({ length: 5 }, (_, index) => rateLimit.hitPasswordRecovery('ip-' + index, 'same-user'));
    const usernameBlocked = rateLimit.hitPasswordRecovery('new-ip', 'same-user');
    expect(byUsername.every(result => result.allowed) && !usernameBlocked.allowed && usernameBlocked.retryAfter === 600
      && rateLimit.hitPasswordRecovery('new-ip', 'other-user').allowed,
    '同用户名五次后限制不同 IP，独立用户名仍可尝试');
    time = start + 600000;
    expect(rateLimit.hitPasswordRecovery('new-ip', 'same-user').allowed, '固定窗口 10 分钟到期后恢复');
  } finally {
    Date.now = originalNow;
    rateLimit.reset();
  }
}

async function checkAccountDeletion() {
  console.log('\n--- 账号删除：凭据确认、级联清理与失败回滚');
  const expect = (condition, label) => condition ? ok(label) : bad(label);
  const username = 'delete' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const password = randomBytes(16).toString('hex');
  const wrongPassword = password + '-wrong';
  const inviteCode = invites.generate(1, 'selftest 账号删除历史')[0];
  const victim = await auth.register(username, password, inviteCode);
  const victimOtherSession = await auth.login(username, password);
  const otherUsername = 'keep' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const other = await auth.register(otherUsername, password, TEST_INVITE);
  if (victim.status !== 201 || victimOtherSession.status !== 200 || other.status !== 201) {
    throw new Error('账号删除临时夹具注册失败');
  }
  const victimId = victim.body.user.id;
  const otherId = other.body.user.id;
  const recipeInput = name => ({ name, ingredients: [{ name: '番茄', quantity: 1, unit: '个' }] });
  const recipeA = await privateRecipes.createRecipe(victimId, recipeInput('待删私有菜'));
  const recipeB = await privateRecipes.createRecipe(victimId, recipeInput('另一道待删私有菜'));
  const keepRecipe = await privateRecipes.createRecipe(otherId, recipeInput('应保留私有菜'));
  await privateRecipes.setPhoto(victimId, recipeA.id, buildPngWithGps());
  await privateRecipes.setPhoto(victimId, recipeB.id, buildPngWithGps());
  await privateRecipes.setPhoto(otherId, keepRecipe.id, buildPngWithGps());
  const victimRecipeFile = path.join(store.recipesDir, victimId + '.json');
  const otherRecipeFile = path.join(store.recipesDir, otherId + '.json');
  const victimRecipeBefore = fs.readFileSync(victimRecipeFile);
  const otherRecipeBefore = fs.readFileSync(otherRecipeFile);
  const victimPhotoFiles = store.readUserRecipes(victimId).recipes.map(recipe => store.photoPath(recipe.photo.name));
  const victimPhotosBefore = victimPhotoFiles.map(file => fs.readFileSync(file));
  const otherPhotoFile = store.photoPath(store.readUserRecipes(otherId).recipes[0].photo.name);
  const otherPhotoBefore = fs.readFileSync(otherPhotoFile);
  const lifeRecordsFile = path.join(TEST_DATA_DIR, 'client-life-records.json');
  const lifeRecordsBefore = Buffer.from('{"water":[{"date":"2026-12-19","ml":250}]}\n');
  fs.writeFileSync(lifeRecordsFile, lifeRecordsBefore);
  const inviteBefore = invites.list().find(entry => entry.code === inviteCode);
  const allFilesBefore = [store.usersFile, store.sessionsFile, invites.invitesFile, victimRecipeFile]
    .map(file => fs.readFileSync(file));
  const originalRemove = store.removeFileIfExists;
  store.removeFileIfExists = file => {
    if (file === victimPhotoFiles[1]) {
      const error = new Error('simulated photo lock');
      error.code = 'EPERM';
      throw error;
    }
    return originalRemove(file);
  };
  let deleteError = null;
  try {
    await auth.deleteAccount(victimId, auth.tokenHash(victim.body.token), password, username);
  } catch (error) { deleteError = error; }
  finally { store.removeFileIfExists = originalRemove; }
  const allFilesAfterFailure = [store.usersFile, store.sessionsFile, invites.invitesFile, victimRecipeFile]
    .map(file => fs.readFileSync(file));
  expect(deleteError && sameJson(allFilesAfterFailure.map(bytes => bytes.toString('base64')),
    allFilesBefore.map(bytes => bytes.toString('base64')))
    && victimPhotoFiles.every((file, index) => fs.existsSync(file) && fs.readFileSync(file).equals(victimPhotosBefore[index]))
    && !auth.authenticate('Bearer ' + victim.body.token).status,
  '照片删除遇到文件锁时中止并恢复会话、账号及菜谱原文件');

  let spawned;
  try {
    spawned = await startServer();
    const base = spawned.base;
    const deleteReq = (body, bearer = victim.body.token) => request(base, 'DELETE', '/auth/account', JSON.stringify(body),
      bearer ? { Authorization: 'Bearer ' + bearer } : {});
    const options = await request(base, 'OPTIONS', '/auth/account');
    const wrongMethod = await request(base, 'GET', '/auth/account');
    const missingToken = await deleteReq({ currentPassword: password, confirmUsername: username }, null);
    const badToken = await deleteReq({ currentPassword: password, confirmUsername: username }, 'x'.repeat(40));
    expect(options.status === 204 && options.headers['access-control-allow-methods'] === 'DELETE, OPTIONS'
      && wrongMethod.status === 405 && wrongMethod.headers.allow === 'DELETE, OPTIONS'
      && [missingToken, badToken].every(result => result.status === 401 && result.headers['www-authenticate'] === 'Bearer'),
    '删除路由只接受 DELETE，要求有效 bearer 并返回标准 401');

    const wrongConfirm = await deleteReq({ currentPassword: password, confirmUsername: username.toUpperCase() });
    const wrongCurrent = await deleteReq({ currentPassword: wrongPassword, confirmUsername: username });
    const missingCurrent = await deleteReq({ confirmUsername: username });
    const filesBeforeConfirmation = [store.usersFile, store.sessionsFile, invites.invitesFile, victimRecipeFile]
      .map(file => fs.readFileSync(file));
    expect(wrongConfirm.status === 400 && wrongCurrent.status === 403 && missingCurrent.status === 400
      && sameJson(filesBeforeConfirmation.map(bytes => bytes.toString('base64')),
        allFilesBefore.map(bytes => bytes.toString('base64')))
      && victimPhotoFiles.every(file => fs.existsSync(file)),
    '确认用户名须逐字匹配，缺口令 400、错口令 403 且数据未变');

    const deleted = await deleteReq({ currentPassword: password, confirmUsername: username });
    const meVictim = await request(base, 'GET', '/auth/me', undefined, { Authorization: 'Bearer ' + victim.body.token });
    const meOtherSession = await request(base, 'GET', '/auth/me', undefined, { Authorization: 'Bearer ' + victimOtherSession.body.token });
    const meOtherAccount = await request(base, 'GET', '/auth/me', undefined, { Authorization: 'Bearer ' + other.body.token });
    const inviteAfter = invites.list().find(entry => entry.code === inviteCode);
    const sessionsAfter = store.readSessions().sessions;
    const usersAfter = store.readUsers().users;
    expect(deleted.status === 204 && deleted.raw.length === 0
      && meVictim.status === 401 && meOtherSession.status === 401 && meOtherAccount.status === 200
      && !usersAfter.some(user => user.id === victimId) && !sessionsAfter.some(session => session.userId === victimId)
      && !fs.existsSync(victimRecipeFile) && victimPhotoFiles.every(file => !fs.existsSync(file))
      && inviteAfter && inviteAfter.usedAt === inviteBefore.usedAt && inviteAfter.usedBy === null
      && fs.readFileSync(otherRecipeFile).equals(otherRecipeBefore) && fs.existsSync(otherPhotoFile)
      && fs.readFileSync(otherPhotoFile).equals(otherPhotoBefore)
      && fs.readFileSync(lifeRecordsFile).equals(lifeRecordsBefore)
      && !fs.readdirSync(store.dataDir).some(name => name.startsWith('.account-delete-')),
    '204 后在线账号/会话/私有菜谱/引用照片已删除，邀请码历史保留，其他账号与本机生活记录不变');
    const deletedLogin = await request(base, 'POST', '/auth/login', JSON.stringify({ username, password }));
    expect(deletedLogin.status === 401, '删除账号无法再次登录');
  } finally {
    await stopServer(spawned?.child);
  }
}

/** 造一张带 GPS tEXt 块的 2×2 PNG，用来验证上传后元数据被清掉。 */
function buildPngWithGps() {
  const chunk = (type, data) => {
    const buffer = Buffer.alloc(12 + data.length);
    buffer.writeUInt32BE(data.length, 0);
    buffer.write(type, 4, 'latin1');
    data.copy(buffer, 8);
    return buffer;
  };
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('tEXt', Buffer.from('GPSLatitude=31.23;GPSLongitude=121.47', 'latin1')),
    chunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01])),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}


async function checkCatalogRelease(base) {
  const manifest = await request(base, 'GET', '/catalog/manifest');
  const { version, snapshotUrl } = manifest.body;
  const snapshot = await request(base, 'GET', snapshotUrl);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const photoRow = snapshot.body.recipes[0];
  const picture = await request(base, 'GET', '/catalog/photos/' + photoRow.photoSha256 + '.jpg');
  if (snapshot.status === 200 && hash(snapshot.raw) === version && picture.raw.length === photoRow.photoBytes && hash(picture.raw) === photoRow.photoSha256) ok('手机可按清单验证快照和成品图原始字节');
  else bad('目录下载字节或摘要不一致');
  const unchanged = await request(base, 'GET', '/catalog/manifest', undefined, { 'If-None-Match': manifest.headers.etag });
  if (unchanged.status === 304 && unchanged.raw.length === 0) ok('当前版本不重复下载'); else bad('目录条件请求无效');

  // This is only called on the temporary server, after all other checks.
  const admin = (action, value) => request(base, 'POST', '/catalog/admin', JSON.stringify({ action, value }), { Authorization: `Bearer ${testCatalogToken}` });
  const withdrawn = await admin('withdraw', photoRow.id);
  const after = await request(base, 'GET', withdrawn.body.current.snapshotUrl);
  const retiredPhoto = await request(base, 'GET', '/catalog/photos/' + photoRow.photoSha256 + '.jpg');
  const rollback = await admin('rollback', version);
  const oldRelease = await request(base, 'GET', snapshotUrl);
  if (withdrawn.status === 200 && after.status === 200 && !after.body.recipes.some(row => row.id === photoRow.id) &&
      retiredPhoto.status === 404 && oldRelease.status === 404 && rollback.body.paused && rollback.body.current.version === withdrawn.body.current.version) ok('撤回立即生效，回滚也不会重新公开被撤回的图文');
  else bad('撤回及回滚策略不一致');
}

async function main() {
  console.log('后端自测 node ' + process.version);
  let child = null;
  let base = baseArg;
  let qaCode = 0;
  const started = Date.now();
  try {
    if (!base) {
      const spawned = await startServer();
      child = spawned.child;
      base = spawned.base;
      console.log('临时服务：' + base);
    } else {
      console.log('对已运行服务执行：' + base);
    }
    await waitForServer(base, child);
    await checkSamples(base);
    await checkContent(base);
    await checkDiscover(base);
    await checkShoppingList(base);
    await checkImport(base);
    await checkPrivate(base);
    qaCode = await checkQaExpectations(base);
    await checkProtocol(base);
    if (child) await checkCatalogRelease(base);
    if (child) await checkAccountSecurity();
    else console.log('\n跳过账号安全文件夹具与限流自测：仅默认自启的临时服务执行。');
  } catch (error) {
    bad('执行中断', error.message);
  } finally {
    await stopServer(child);
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(2);
  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项，用时 ' + seconds + 's');
  if (fail) {
    console.log('失败清单：\n  - ' + failures.join('\n  - '));
    process.exit(1);
  }
  if (qaCode === 2) {
    console.log('自测通过，但 --qa 指定的目录里没有 expected-results.json。');
    process.exit(2);
  }
  console.log('自测全绿。');
}

main();
