const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { discover, parseFilters, DIFFICULTIES, MEAL_SLOTS } = require('./lib/discover.cjs');
const { normalizeSelections, normalizePrivateSelections, entriesFromRecipeIds, shoppingResult } = require('./lib/shopping-list.cjs');
const { importRecipe } = require('./lib/recipe-import.cjs');
const auth = require('./lib/auth.cjs');
const privateRecipes = require('./lib/private-recipes.cjs');
const photos = require('./lib/photos.cjs');
const rateLimit = require('./lib/rate-limit.cjs');
const { MAX_PHOTO_BYTES } = privateRecipes;

const crypto = require('node:crypto');
const { openCatalog, releasePath, photoPath } = require('./lib/catalog-release.cjs');
const catalog = openCatalog();
const contentVersion = require('./data/recipes.json').contentVersion;

function json(res, status, body, extraHeaders) {
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'X-Content-Version': contentVersion,
    'X-Catalog-Revision': catalog.current.manifest.version,
    ...(extraHeaders || {}),
  });
  res.end(payload);
}

function sendBytes(res, status, buffer, contentType, extraHeaders) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': buffer.length,
    'X-Content-Version': contentVersion,
    'X-Catalog-Revision': catalog.current.manifest.version,
    ...(extraHeaders || {}),
  });
  res.end(buffer);
}

/** 读请求体：超过 limit 立即停止并返回 {tooLarge:true}，不把超限内容读进内存。 */
function readBody(req, limit) {
  return new Promise(resolve => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        // 不在这里断连接：把剩余请求体读空（丢弃），让 413 能正常写回。
        finish({ tooLarge: true });
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => finish({ buffer: Buffer.concat(chunks) }));
    req.on('error', () => finish({ error: true }));
  });
}

// JSON 请求体上限：小接口维持 16 KiB；私有菜谱要能放下契约允许的最大内容（60 项配料 + 60 步、长文本），
// 单独放宽到 128 KiB。照片走二进制上传，另有 5 MiB 上限，不受这里影响。
const JSON_LIMIT = 16384;
const MAX_RECIPE_BODY = 128 * 1024;

async function readJsonBody(req, res, limit) {
  const max = limit || JSON_LIMIT;
  const label = Math.round(max / 1024);
  const result = await readBody(req, max);
  if (result.tooLarge) {
    json(res, 413, { error: '请求体超过 ' + label + ' KiB' });
    return undefined;
  }
  if (result.error) {
    json(res, 400, { error: '请求体须为有效 JSON' });
    return undefined;
  }
  try {
    return JSON.parse(result.buffer.toString('utf8'));
  } catch {
    json(res, 400, { error: '请求体须为有效 JSON' });
    return undefined;
  }
}

function fail(res, error) {
  if (error && error.status) {
    json(res, error.status, error.body || { error: error.message },
      error.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : undefined);
    return;
  }
  console.error('[500]', error && error.stack ? error.stack : error);
  json(res, 500, { error: '服务内部错误' });
}

/** 校验会话；失败时已经写好 401，返回 null。 */
function requireUser(req, res) {
  const result = auth.authenticate(req.headers.authorization);
  if (result.status) {
    json(res, result.status, result.body, { 'WWW-Authenticate': 'Bearer' });
    return null;
  }
  return result;
}

function notFound(res, message) {
  json(res, 404, { error: message || '接口不存在' });
}

const ROUTES = [
  { path: '/catalog/manifest', methods: ['GET'], name: 'catalog-manifest' },
  { path: '/catalog/health', methods: ['GET'], name: 'catalog-health' },
  { path: '/catalog/admin', methods: ['GET', 'POST'], name: 'catalog-admin' },
  { path: '/recipes', methods: ['GET'], name: 'recipes' },
  { path: '/recipes/discover', methods: ['GET'], name: 'discover' },
  { path: '/recipes/import', methods: ['POST'], name: 'import' },
  { path: '/shopping-list', methods: ['POST'], name: 'shopping-list' },
  { path: '/auth/register', methods: ['POST'], name: 'register' },
  { path: '/auth/login', methods: ['POST'], name: 'login' },
  { path: '/auth/logout', methods: ['POST'], name: 'logout' },
  { path: '/auth/me', methods: ['GET'], name: 'me' },
  { path: '/auth/recovery-codes', methods: ['POST'], name: 'recovery-codes' },
  { path: '/auth/password/recover', methods: ['POST'], name: 'password-recover' },
  { path: '/auth/password/change', methods: ['POST'], name: 'password-change' },
  { path: '/auth/sessions/revoke-others', methods: ['POST'], name: 'sessions-revoke-others' },
  { path: '/auth/account', methods: ['DELETE'], name: 'account-delete' },
  { path: '/my/recipes', methods: ['GET', 'POST'], name: 'my-recipes' },
];

function resolveRoute(pathname) {
  for (const route of ROUTES) {
    if (route.path === pathname) return route;
  }
  const file = /^\/catalog\/(releases|photos)\/([a-f0-9]{64})\.(json|jpg)$/.exec(pathname);
  if (file && (file[1] === 'photos') === (file[3] === 'jpg')) {
    return { methods: ['GET'], name: 'catalog-file', hash: file[2], photo: file[1] === 'photos' };
  }
  const photo = /^\/my\/recipes\/([^/]+)\/photo$/.exec(pathname);
  if (photo) return { methods: ['GET', 'POST', 'DELETE'], name: 'my-photo', recipeId: photo[1] };
  const one = /^\/my\/recipes\/([^/]+)$/.exec(pathname);
  if (one) return { methods: ['GET', 'PATCH', 'DELETE'], name: 'my-recipe', recipeId: one[1] };
  // 详情路由排在固定路由之后：discover / import 是保留字，不能当菜谱 ID。
  if (pathname.startsWith('/recipes/') && pathname.length > '/recipes/'.length) {
    return { methods: ['GET'], name: 'recipe-detail', recipeId: pathname.slice('/recipes/'.length) };
  }
  return null;
}

function decodeId(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

async function handleRecipes(req, res) {
  json(res, 200, { recipes: catalog.current.summary });
}

async function handleDiscover(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const terms = url.searchParams.getAll('ingredient');
  let maxMinutes = null;
  if (url.searchParams.has('maxMinutes')) {
    const raw = url.searchParams.get('maxMinutes');
    if (!/^\d+$/.test(String(raw)) || Number(raw) < 1) return json(res, 400, { error: 'maxMinutes 须为正整数' });
    maxMinutes = Number(raw);
  }
  const difficulty = parseFilters(url.searchParams.getAll('difficulty'), DIFFICULTIES, 'difficulty');
  if (difficulty.error) return json(res, 400, { error: difficulty.error });
  const mealSlot = parseFilters(url.searchParams.getAll('mealSlot'), MEAL_SLOTS, 'mealSlot');
  if (mealSlot.error) return json(res, 400, { error: mealSlot.error });
  return json(res, 200, discover(catalog.current.snapshot.recipes, {
    ingredients: terms,
    maxMinutes,
    difficulties: difficulty.values,
    mealSlots: mealSlot.values,
  }));
}

async function handleImport(req, res) {
  const body = await readJsonBody(req, res);
  if (body === undefined) return;
  const rawUrl = body?.url;
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return json(res, 400, { error: 'url 须为公开页面地址' });
  const result = await importRecipe(rawUrl);
  return json(res, result.status, result.body);
}

async function handleRecipeDetail(req, res, route) {
  const recipeId = decodeId(route.recipeId);
  if (recipeId === null) return json(res, 400, { error: '菜谱 ID 编码无效' });
  const recipe = catalog.current.byId.get(recipeId);
  if (!recipe) return json(res, 404, { error: '菜谱不存在' });
  const { photoBytes, photoSha256, ...detail } = recipe;
  return json(res, 200, { recipe: detail });
}

async function handleShoppingList(req, res) {
  const body = await readJsonBody(req, res);
  if (body === undefined) return;
  const recipesById = catalog.current.byId;
  const hasRecipeIds = body?.recipeIds !== undefined;
  const hasSelections = body?.selections !== undefined;
  const hasPrivate = body?.privateSelections !== undefined;

  // recipeIds 是旧兼容口径，不能和新口径混用；新旧两套同时出现时沿用首轮的错误文案。
  if (hasRecipeIds && (hasSelections || hasPrivate)) {
    return json(res, 400, {
      error: hasSelections ? 'recipeIds 与 selections 只能给一个' : 'recipeIds 与 privateSelections 只能给一个',
    });
  }
  if (!hasSelections && !hasPrivate) {
    if (!Array.isArray(body?.recipeIds) || !body.recipeIds.every(id => recipesById.has(id))) {
      return json(res, 400, { error: 'recipeIds 须为已知菜谱 ID 组成的数组' });
    }
    return json(res, 200, shoppingResult(recipesById, entriesFromRecipeIds(body.recipeIds, recipesById)));
  }

  // 只要出现 privateSelections（哪怕是空数组），都先认证，再读当前账号的私有菜谱。
  let privateById = null;
  if (hasPrivate) {
    const session = requireUser(req, res);
    if (!session) return;
    privateById = new Map(privateRecipes.listRecipes(session.user.id).map(recipe => [recipe.id, recipe]));
    if (Array.isArray(body.privateSelections)) {
      const foreign = body.privateSelections.find(item => item && typeof item.recipeId === 'string' && !privateById.has(item.recipeId));
      // 不属于当前账号（或根本不存在）一律 404，不区分两种情况。
      if (foreign) return json(res, 404, { error: '菜谱不存在' });
    }
  }

  const entries = [];
  if (hasSelections) {
    const normalized = normalizeSelections(body.selections, recipesById);
    if (normalized.error) return json(res, 400, { error: normalized.error });
    entries.push(...normalized.entries);
  }
  if (hasPrivate) {
    const normalized = normalizePrivateSelections(body.privateSelections, privateById);
    if (normalized.error) return json(res, 400, { error: normalized.error });
    entries.push(...normalized.entries);
  }
  if (!entries.length) return json(res, 200, { items: [] });

  // 公共与私有共用一个查表做缩放与合并，同名同单位跨来源合成一行。
  const lookup = new Map(recipesById);
  if (privateById) for (const [id, recipe] of privateById) lookup.set(id, recipe);
  return json(res, 200, shoppingResult(lookup, entries));
}

function clientIp(req) {
  return String(req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : 'unknown');
}

/** 限流命中就回 429 并带 Retry-After，返回 true 表示已经响应、调用方直接结束。 */
function limitExceeded(res, result) {
  if (result.allowed) return false;
  json(res, 429, { error: '尝试过于频繁，请稍后再试' }, { 'Retry-After': String(result.retryAfter) });
  return true;
}

async function handleRegister(req, res) {
  // 注册：每 IP 每小时 20 次；内测期还要邀请码。
  if (limitExceeded(res, rateLimit.hit('register:' + clientIp(req), 20, 60 * 60 * 1000))) return;
  const body = await readJsonBody(req, res);
  if (body === undefined) return;
  try {
    const result = await auth.register(body?.username, body?.password, body?.inviteCode);
    return json(res, result.status, result.body);
  } catch (error) {
    return fail(res, error);
  }
}

async function handleLogin(req, res) {
  const body = await readJsonBody(req, res);
  if (body === undefined) return;
  // 登录：同一 IP + 用户名 10 分钟内最多 10 次，防口令爆破。
  const who = String(body?.username || '').trim().toLowerCase();
  if (limitExceeded(res, rateLimit.hit('login:' + clientIp(req) + ':' + who, 10, 10 * 60 * 1000))) return;
  try {
    const result = await auth.login(body?.username, body?.password);
    return json(res, result.status, result.body);
  } catch (error) {
    return fail(res, error);
  }
}

async function handleLogout(req, res) {
  const session = requireUser(req, res);
  if (!session) return;
  try {
    await auth.logout(session.user.id, session.session.tokenHash);
    return json(res, 200, { ok: true });
  } catch (error) {
    return fail(res, error);
  }
}

async function handleMe(req, res) {
  const session = requireUser(req, res);
  if (!session) return;
  return json(res, 200, { user: auth.publicUser(session.user) });
}

async function handleAccountSecurity(req, res, route) {
  const current = requireUser(req, res);
  if (!current) return;
  if (limitExceeded(res, rateLimit.hitAccountSecurity(clientIp(req), current.user.id))) return;
  const body = await readJsonBody(req, res);
  if (body === undefined) return;
  const args = [current.user.id, current.session.tokenHash, body?.currentPassword];
  let result;
  if (route.name === 'password-change') result = await auth.changePassword(...args, body?.newPassword);
  else if (route.name === 'sessions-revoke-others') result = await auth.revokeOtherSessions(...args);
  else result = await auth.generateRecoveryCodes(...args);
  // 请求体读取与锁等待期间当前会话可能失效，仍按标准认证错误返回。
  return json(res, result.status, result.body, result.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : undefined);
}

async function handlePasswordRecovery(req, res) {
  const body = await readJsonBody(req, res);
  if (body === undefined) return;
  const supplied = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const username = auth.USERNAME_PATTERN.test(supplied) ? supplied : '<invalid>';
  if (limitExceeded(res, rateLimit.hitPasswordRecovery(clientIp(req), username))) return;
  const result = await auth.recoverPassword(body?.username, body?.recoveryCode, body?.newPassword);
  return json(res, result.status, result.body);
}

async function handleAccountDelete(req, res) {
  const current = requireUser(req, res);
  if (!current) return;
  if (limitExceeded(res, rateLimit.hitAccountSecurity(clientIp(req), current.user.id))) return;
  const body = await readJsonBody(req, res);
  if (body === undefined) return;
  const result = await auth.deleteAccount(
    current.user.id, current.session.tokenHash, body?.currentPassword, body?.confirmUsername);
  if (result.status === 204) {
    res.writeHead(204, { 'X-Content-Version': contentVersion, 'X-Catalog-Revision': catalog.current.manifest.version });
    return res.end();
  }
  return json(res, result.status, result.body, result.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : undefined);
}

async function handleMyRecipes(req, res) {
  const session = requireUser(req, res);
  if (!session) return;
  if (req.method === 'GET') return json(res, 200, { recipes: privateRecipes.listRecipes(session.user.id) });
  const body = await readJsonBody(req, res, MAX_RECIPE_BODY);
  if (body === undefined) return;
  try {
    const recipe = await privateRecipes.createRecipe(session.user.id, body);
    return json(res, 201, { recipe });
  } catch (error) {
    return fail(res, error);
  }
}

async function handleMyRecipe(req, res, route) {
  const session = requireUser(req, res);
  if (!session) return;
  const recipeId = decodeId(route.recipeId);
  if (recipeId === null) return json(res, 400, { error: '菜谱 ID 编码无效' });

  if (req.method === 'GET') {
    const recipe = await privateRecipes.getRecipe(session.user.id, recipeId);
    return recipe ? json(res, 200, { recipe }) : json(res, 404, { error: '菜谱不存在' });
  }
  if (req.method === 'PATCH') {
    const body = await readJsonBody(req, res, MAX_RECIPE_BODY);
    if (body === undefined) return;
    try {
      const recipe = await privateRecipes.updateRecipe(session.user.id, recipeId, body);
      return recipe ? json(res, 200, { recipe }) : json(res, 404, { error: '菜谱不存在' });
    } catch (error) {
      return fail(res, error);
    }
  }
  if (req.method === 'DELETE') {
    const removed = await privateRecipes.deleteRecipe(session.user.id, recipeId);
    if (!removed) return json(res, 404, { error: '菜谱不存在' });
    res.writeHead(204, { 'X-Content-Version': contentVersion });
    return res.end();
  }
  return json(res, 405, { error: '请求方法不支持' }, { Allow: 'GET, PATCH, DELETE, OPTIONS' });
}

async function handleMyPhoto(req, res, route) {
  const session = requireUser(req, res);
  if (!session) return;
  const recipeId = decodeId(route.recipeId);
  if (recipeId === null) return json(res, 400, { error: '菜谱 ID 编码无效' });

  // 先确认这份菜谱属于当前账号，再区分「没有照片」与「菜谱不存在」。
  const owned = await privateRecipes.getRecipe(session.user.id, recipeId);
  if (!owned) return json(res, 404, { error: '菜谱不存在' });

  if (req.method === 'GET') {
    const photo = await privateRecipes.getPhoto(session.user.id, recipeId);
    if (!photo) return json(res, 404, { error: '这篇菜谱没有照片' });
    return sendBytes(res, 200, photo.buffer, photo.mime, { 'Cache-Control': 'private, max-age=0, must-revalidate' });
  }

  if (req.method === 'POST') {
    const result = await readBody(req, MAX_PHOTO_BYTES);
    if (result.tooLarge) return json(res, 413, { error: '图片超过 5 MiB 上限' });
    if (result.error) return json(res, 400, { error: '图片上传中断' });
    // 两种上传格式：原始图片字节（Content-Type: image/*），或 multipart/form-data 里的图片部件。
    let buffer = result.buffer;
    const uploadType = String(req.headers['content-type'] || '').toLowerCase();
    if (uploadType.startsWith('multipart/form-data')) {
      const part = photos.fromMultipart(buffer, req.headers['content-type']);
      if (!part) return json(res, 400, { error: 'multipart 请求里没有图片部件' });
      buffer = part;
    }
    try {
      const recipe = await privateRecipes.setPhoto(session.user.id, recipeId, buffer);
      if (!recipe) return json(res, 404, { error: '菜谱不存在' });
      return json(res, 201, { recipe });
    } catch (error) {
      return fail(res, error);
    }
  }

  if (req.method === 'DELETE') {
    const result = await privateRecipes.deletePhoto(session.user.id, recipeId);
    if (result.status === 404) return json(res, 404, result.body || { error: '这篇菜谱没有照片' });
    return json(res, 200, { recipe: result.recipe });
  }
  return json(res, 405, { error: '请求方法不支持' }, { Allow: 'GET, POST, DELETE, OPTIONS' });
}

function handleManifest(req, res) {
  const manifest = catalog.current.manifest;
  const etag = `"${manifest.version}"`;
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('ETag', etag);
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
  return json(res, 200, manifest);
}

async function handleCatalogFile(req, res, route) {
  const { manifest, photos } = catalog.current;
  // Only current public content may be fetched. Superseded releases stay on disk for rollback.
  if (route.photo ? !photos.has(route.hash) : route.hash !== manifest.version) return notFound(res);
  const file = route.photo ? photoPath(route.hash) : releasePath(route.hash);
  const bytes = await fs.promises.readFile(file);
  return sendBytes(res, 200, bytes, route.photo ? 'image/jpeg' : 'application/json; charset=utf-8', { 'Cache-Control': 'no-cache', ETag: `"${route.hash}"` });
}

async function handleCatalogAdmin(req, res) {
  const secret = process.env.MEAL_CATALOG_ADMIN_TOKEN;
  if (!secret || secret.length < 32) return notFound(res);
  const hash = value => crypto.createHash('sha256').update(value).digest();
  if (!crypto.timingSafeEqual(hash(req.headers.authorization || ''), hash('Bearer ' + secret))) return json(res, 403, { error: '需要目录管理凭据' });
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return json(res, 200, { ...catalog.status, current: catalog.current.manifest });
  const body = await readJsonBody(req, res);
  if (body === undefined) return;
  if (!body || typeof body.action !== 'string' || !catalog.operate(body.action, body.value)) return json(res, 409, { error: '操作、版本、菜谱 ID 或同步状态不适用' });
  return json(res, body.action === 'sync' ? 202 : 200, { current: catalog.current.manifest, ...catalog.status });
}

const HANDLERS = {
  'catalog-health': (req, res) => {
    const { lastSuccess, consecutiveFailures = 0 } = catalog.status;
    const stale = !lastSuccess || Date.now() - Date.parse(lastSuccess) > 24 * 60 * 60 * 1000;
    const healthy = !stale && consecutiveFailures < 3;
    return json(res, healthy ? 200 : 503, { healthy, lastSuccess: lastSuccess || null, consecutiveFailures }, { 'Cache-Control': 'no-store' });
  },
  'catalog-admin': handleCatalogAdmin,
  'catalog-file': handleCatalogFile,
  'catalog-manifest': handleManifest,
  recipes: handleRecipes,
  discover: handleDiscover,
  import: handleImport,
  'shopping-list': handleShoppingList,
  'recipe-detail': handleRecipeDetail,
  register: handleRegister,
  login: handleLogin,
  logout: handleLogout,
  me: handleMe,
  'recovery-codes': handleAccountSecurity,
  'password-recover': handlePasswordRecovery,
  'password-change': handleAccountSecurity,
  'sessions-revoke-others': handleAccountSecurity,
  'account-delete': handleAccountDelete,
  'my-recipes': handleMyRecipes,
  'my-recipe': handleMyRecipe,
  'my-photo': handleMyPhoto,
};

const server = http.createServer(async (req, res) => {
  const pathname = req.url.split('?')[0];
  const route = resolveRoute(pathname);

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-None-Match');
  res.setHeader('Access-Control-Expose-Headers', 'X-Content-Version, X-Catalog-Revision, ETag, WWW-Authenticate, Retry-After');

  if (!route) {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return notFound(res);
  }

  const allowList = route.methods.concat('OPTIONS').join(', ');
  res.setHeader('Allow', allowList);
  res.setHeader('Access-Control-Allow-Methods', allowList);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  if (!route.methods.includes(req.method)) return json(res, 405, { error: '请求方法不支持' });

  try {
    await HANDLERS[route.name](req, res, route);
  } catch (error) {
    if (!res.headersSent) fail(res, error);
    else res.end();
  }
});

const port = Number(process.env.PORT ?? 3001);
const host = String(process.env.HOST || '127.0.0.1');
server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[EADDRINUSE] port ${port} already in use. 端口 ${port} 已被占用，可用 PORT=其它端口 重试`);
  } else {
    console.error(`[${error.code || 'ERROR'}] 服务启动失败：${error.message}`);
  }
  process.exit(1);
});
server.listen(port, host, () => {
  if (process.env.MEAL_CATALOG_SYNC !== 'off') {
    void catalog.sync();
    setInterval(() => { void catalog.sync(); }, 6 * 60 * 60 * 1000).unref();
  }
  const actual = server.address();
  console.log(`食谱服务已启动 http://${host}:${actual.port}${host === '127.0.0.1' || host === 'localhost' ? '（仅本机）' : '（监听 ' + host + '，局域网可访问）'}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    // App 侧脚本用 SIGTERM 收尾；keep-alive 空闲连接不主动断开会让 close() 卡住，先关掉。
    if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
