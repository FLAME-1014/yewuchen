// AccountAuth / AccountRepository 的小程序边界。生产实例没有 transport，也没有默认服务域名。
// 不调用 wx.login：当前 backend 合同是用户名认证，并未提供 code2session 接口。
// 口令、邀请码和 Bearer 只在调用期间/会话内存中存在，永不写 Journal 或 Storage。
var RECIPE_FIELDS = ['name', 'category', 'difficulty', 'mealSlots', 'servings', 'timeMinutes', 'ingredients', 'steps', 'source'];

function copy(value) { return JSON.parse(JSON.stringify(value)); }
function fail(code, message, field) {
  var error = new Error(message); error.code = code; error.field = field || ''; return error;
}
function accountFieldError(username, secret, confirm, register) {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    return { field: 'username', message: '用户名需为 3–32 位字母、数字、下划线、点或短横线' };
  }
  if (typeof secret !== 'string' || secret.length < 8 || secret.length > 128) {
    return { field: 'secret', message: '密码需为 8–128 位' };
  }
  if (register && confirm !== secret) { return { field: 'confirm', message: '两次输入的密码不一致' }; }
  return null;
}
function accountFailure(error) {
  var status = error && error.statusCode;
  if (error && ['service-unconfigured', 'service-unapproved', 'session-expired', 'session-changed', 'invalid-input'].indexOf(error.code) >= 0) {
    return { field: error.field || '', message: error.message };
  }
  if (status === 429) { return { field: '', message: '尝试过于频繁，请稍后再试' }; }
  if (status === 409) { return { field: 'username', message: '用户名已被占用，请换一个用户名' }; }
  if (status === 401) { return { field: 'secret', message: '用户名或密码不正确，请重新输入' }; }
  if (status === 400 && error.invite) { return { field: 'invite', message: '邀请码无效或已使用' }; }
  return { field: '', message: '账号服务暂时无法连接，请稍后重试。本机记录照常可用' };
}
function accountSecurityFailure(error) {
  if (error && error.code === 'unsupported') { return { field: '', message: error.message }; }
  if (error && error.code === 'session-expired') { return { field: '', message: '登录状态已过期，请重新登录' }; }
  if (error && error.code === 'session-changed') { return { field: '', message: '账号状态已变化，请重新开始操作' }; }
  if (error && error.code === 'account-busy') { return { field: '', message: '账号操作正在处理中，请稍候' }; }
  if (error && error.statusCode === 403) { return { field: 'currentPassword', message: '当前密码不正确，请重新输入' }; }
  if (error && error.statusCode === 401) { return { field: '', message: '登录状态已过期，请重新登录' }; }
  if (error && error.statusCode === 429) { return { field: '', message: '尝试过于频繁，请稍后再试' }; }
  return { field: '', message: '账号服务暂时无法连接，操作未确认成功；可重试。本机资料未更改' };
}
function normalizeServiceAddress(address) {
  var value = typeof address === 'string' ? address.trim().replace(/\/+$/, '') : '';
  // 小程序正式通信必须是已登记的 HTTPS 域名；不沿用原生端的 localhost 默认值。
  var match = /^https:\/\/([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::([0-9]{1,5}))?(\/[^?#\s]*)?$/i.exec(value);
  if (!match || match[1].indexOf('.') < 0 || /^[0-9.]+$/.test(match[1]) ||
    match[1].split('.').some(function (label) { return !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label); }) ||
    (match[2] && (Number(match[2]) < 1 || Number(match[2]) > 65535))) {
    throw fail('invalid-input', '服务地址需要已确认的 HTTPS 域名');
  }
  return value;
}
function cleanRecipePayload(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) { throw fail('invalid-input', '个人菜谱请求内容无效'); }
  if (Object.keys(data).some(function (key) { return RECIPE_FIELDS.indexOf(key) < 0; })) {
    throw fail('invalid-input', '账号请求只允许认证与个人菜谱资料');
  }
  var safe = {};
  RECIPE_FIELDS.forEach(function (key) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) { return; }
    var value = data[key];
    if (key === 'ingredients') {
      if (!Array.isArray(value) || value.length > 60) { throw fail('invalid-input', '菜谱配料内容无效'); }
      safe.ingredients = value.map(function (row) {
        if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.name !== 'string' ||
          !(row.quantity === null || typeof row.quantity === 'number') || !(row.unit === null || typeof row.unit === 'string')) {
          throw fail('invalid-input', '菜谱配料内容无效');
        }
        var part = { name: row.name, quantity: row.quantity, unit: row.unit, pending: row.pending === true };
        if (typeof row.raw === 'string') { part.raw = row.raw; }
        if (typeof row.reason === 'string') { part.reason = row.reason; }
        return part;
      });
    } else if (key === 'steps') {
      if (!Array.isArray(value) || value.length > 60) { throw fail('invalid-input', '菜谱步骤内容无效'); }
      safe.steps = value.map(function (step) {
        if (typeof step === 'string') { return step; }
        if (!step || typeof step !== 'object' || Array.isArray(step) || typeof step.text !== 'string') {
          throw fail('invalid-input', '菜谱步骤内容无效');
        }
        return { text: step.text, section: typeof step.section === 'string' ? step.section : null };
      });
    } else if (key === 'source') {
      if (value === null) { safe.source = null; return; }
      if (!value || typeof value !== 'object' || Array.isArray(value)) { throw fail('invalid-input', '菜谱来源内容无效'); }
      var source = {};
      ['url', 'site', 'title', 'via', 'publishedAt'].forEach(function (field) {
        source[field] = typeof value[field] === 'string' ? value[field] : null;
      });
      safe.source = source;
    } else if (key === 'mealSlots') {
      if (!Array.isArray(value) || value.some(function (slot) { return ['breakfast', 'lunch', 'dinner'].indexOf(slot) < 0; })) {
        throw fail('invalid-input', '菜谱用餐时段无效');
      }
      safe.mealSlots = value.slice();
    } else if (['name', 'category'].indexOf(key) >= 0) {
      if (!(value === null || typeof value === 'string')) { throw fail('invalid-input', '菜谱文字内容无效'); }
      safe[key] = value;
    } else if (key === 'difficulty') {
      if (!(value === null || ['easy', 'medium', 'hard'].indexOf(value) >= 0)) { throw fail('invalid-input', '菜谱难度无效'); }
      safe[key] = value;
    } else {
      if (!(value === null || (typeof value === 'number' && Number.isInteger(value)))) { throw fail('invalid-input', '菜谱数值内容无效'); }
      safe[key] = value;
    }
  });
  try {
    var encoded = encodeURIComponent(JSON.stringify(safe));
    var bytes = encoded.replace(/%[0-9a-f]{2}/gi, 'x').length;
    if (bytes > 128 * 1024) { throw fail('invalid-input', '个人菜谱内容超过服务端 128 KiB 限制'); }
  } catch (error) {
    if (error && error.code === 'invalid-input') { throw error; }
    throw fail('invalid-input', '个人菜谱内容无法编码');
  }
  return safe;
}
function createAccountRepository(options) {
  options = options || {};
  var serviceUrl = options.serviceUrl ? normalizeServiceAddress(options.serviceUrl) : '';
  var transport = typeof options.transport === 'function' ? options.transport : null;
  var approved = options.domainApproved === true && options.reviewApproved === true;
  var now = options.now || Date.now;
  var revision = 0;
  var bearer = '';
  var state = { phase: 'signed-out' };
  var securityPending = false;

  function serviceStatus() {
    if (!serviceUrl || !transport) {
      return { ready: false, code: 'service-unconfigured', message: '账号服务尚未开通。可以先使用本机菜谱，日常记录照常可用' };
    }
    if (!approved) { return { ready: false, code: 'service-unapproved', message: '账号服务尚未完成平台配置，暂时无法登录。可以先使用本机菜谱' }; }
    return { ready: true, code: '', message: '' };
  }
  function requireService() {
    var status = serviceStatus(); if (!status.ready) { throw fail(status.code, status.message); }
  }
  function clear(message) {
    revision++; bearer = ''; state = { phase: 'signed-out' }; if (message) { state.message = message; }
  }
  function sessionState() {
    if (state.phase === 'signed-in' && Date.parse(state.expiresAt) <= now()) { clear('登录状态已过期，请重新登录'); }
    return copy(state);
  }
  function ownerKey() {
    var current = sessionState();
    return current.phase === 'signed-in' ? JSON.stringify([serviceUrl, current.user.id]) : '';
  }
  function ticket() {
    var current = sessionState();
    if (current.phase !== 'signed-in' || !bearer) { throw fail('session-expired', '请先登录账号，本机草稿已保留'); }
    return { revision: revision, bearer: bearer, owner: ownerKey() };
  }
  function currentTicket(value) {
    return sessionState().phase === 'signed-in' && revision === value.revision && bearer === value.bearer && ownerKey() === value.owner;
  }
  function send(path, method, data, expected, token) {
    requireService();
    var request = { url: serviceUrl + path, method: method, header: {} };
    if (data !== undefined) { request.data = copy(data); request.header['Content-Type'] = 'application/json'; }
    if (token) { request.header.Authorization = 'Bearer ' + token; }
    return Promise.resolve().then(function () { return transport(request); }).then(function (response) {
      if (!response || response.statusCode !== expected) {
        var error = fail('service-error', '账号服务暂不可用');
        error.statusCode = response && response.statusCode;
        error.invite = !!(response && response.data && typeof response.data.error === 'string' && response.data.error.indexOf('邀请码') >= 0);
        throw error;
      }
      if (expected === 204) { return null; }
      try { return typeof response.data === 'string' ? JSON.parse(response.data) : copy(response.data); }
      catch (error) { throw fail('invalid-response', '账号服务返回的资料无效，请重试'); }
    });
  }
  function authenticate(register, username, secret, confirm, invite) {
    var invalid = accountFieldError(username, secret, confirm, register);
    if (invalid) { return Promise.reject(fail('invalid-input', invalid.message, invalid.field)); }
    try { requireService(); } catch (error) { return Promise.reject(error); }
    clear(); state = { phase: 'signing-in' };
    var requestRevision = revision;
    var requestToken = '';
    var data = { username: username, password: secret };
    if (register && typeof invite === 'string' && invite.trim()) { data.inviteCode = invite.trim(); }
    return send(register ? '/auth/register' : '/auth/login', 'POST', data, register ? 201 : 200).then(function (response) {
      if (revision !== requestRevision) { throw fail('session-changed', '登录请求已取消，请重新登录'); }
      if (!response || !response.user || typeof response.user.id !== 'string' || !response.user.id ||
        typeof response.user.username !== 'string' || !response.user.username || typeof response.user.createdAt !== 'string' ||
        typeof response.token !== 'string' || !response.token || typeof response.expiresAt !== 'string' ||
        !isFinite(Date.parse(response.expiresAt)) || Date.parse(response.expiresAt) <= now()) {
        throw fail('invalid-response', '账号会话信息无效');
      }
      bearer = response.token;
      requestToken = response.token;
      state = { phase: 'signed-in', user: { id: response.user.id, username: response.user.username, createdAt: response.user.createdAt }, expiresAt: response.expiresAt };
      return copy(state.user);
    }).catch(function (error) {
      if (revision === requestRevision && (state.phase === 'signing-in' || !requestToken || bearer === requestToken)) { clear(accountFailure(error).message); }
      throw error;
    });
  }
  function cancelPendingAuth() {
    if (state.phase !== 'signing-in') { return false; }
    // Invalidate the in-flight auth revision before its response can install a Bearer.
    clear('登录操作已取消，请重新开始');
    return true;
  }
  function privateRequest(method, path, data, expected) {
    var bound;
    try {
      bound = ticket();
      var pieces = path.split('/');
      var validRecipePath = path === '/my/recipes' || (pieces.length === 4 && pieces[1] === 'my' && pieces[2] === 'recipes' &&
        /^[A-Za-z0-9-]{8,64}$/.test(pieces[3]));
      if (!validRecipePath || ['GET', 'POST', 'PATCH', 'DELETE'].indexOf(method) < 0 ||
        (data !== undefined && (!['POST', 'PATCH'].includes(method) || !data || typeof data !== 'object' || Array.isArray(data) ||
        Object.keys(data).some(function (key) { return RECIPE_FIELDS.indexOf(key) < 0; })))) {
        throw fail('invalid-input', '账号请求只允许认证与个人菜谱资料');
      }
    } catch (error) { return Promise.reject(error); }
    var body;
    try { body = data === undefined ? undefined : cleanRecipePayload(data); }
    catch (error) { return Promise.reject(error); }
    return Promise.resolve().then(function () {
      if (!currentTicket(bound)) { throw fail('session-changed', '账号已切换，请返回菜谱列表'); }
      return send(path, method, body, expected, bound.bearer);
    }).then(function (response) {
      if (!currentTicket(bound)) { throw fail('session-changed', '账号已切换，请返回菜谱列表'); }
      return response;
    }).catch(function (error) {
      if (error.statusCode === 401 && currentTicket(bound)) { clear('登录状态已过期，请重新登录'); }
      throw error;
    });
  }
  function logout() {
    var token = bearer; clear();
    var logoutRevision = revision;
    if (!token || !serviceStatus().ready) { return Promise.resolve(); }
    // 先清本机会话；迟到的退出响应不能清除新登录。
    return Promise.resolve().then(function () {
      if (revision !== logoutRevision) { return null; }
      return send('/auth/logout', 'POST', undefined, 200, token);
    }).then(function () {}, function () {
      if (revision !== logoutRevision) { return; }
      throw fail('logout-offline', '本机已退出，服务端会话撤销尚未确认');
    });
  }
  function securityRequest(path, data) {
    var bound;
    try {
      if (securityPending) { throw fail('account-busy', '账号操作正在处理中'); }
      bound = ticket();
      requireService();
      securityPending = true;
    } catch (error) { return Promise.reject(error); }
    return Promise.resolve().then(function () {
      if (!currentTicket(bound)) { throw fail('session-changed', '账号状态已变化，请重新开始操作'); }
      return send(path, 'POST', data, 200, bound.bearer);
    }).then(function (response) {
      if (!currentTicket(bound)) { throw fail('session-changed', '账号状态已变化，请重新开始操作'); }
      if (!response || response.ok !== true || !Number.isSafeInteger(response.revokedSessions) || response.revokedSessions < 0) {
        throw fail('invalid-response', '账号安全操作响应格式无效，未确认成功');
      }
      return { ok: true, revokedSessions: response.revokedSessions };
    }).catch(function (error) {
      if (error && error.statusCode === 401 && currentTicket(bound)) { clear('登录状态已过期，请重新登录'); }
      throw error;
    }).then(function (result) {
      securityPending = false; return result;
    }, function (error) {
      securityPending = false; throw error;
    });
  }
  function changePassword(currentPassword, newPassword) {
    if (typeof currentPassword !== 'string' || currentPassword.length < 8 || currentPassword.length > 128) {
      return Promise.reject(fail('invalid-input', '当前密码需为 8–128 位', 'currentPassword'));
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      return Promise.reject(fail('invalid-input', '新密码需为 8–128 位', 'newPassword'));
    }
    return securityRequest('/auth/password/change', { currentPassword: currentPassword, newPassword: newPassword });
  }
  function revokeOtherSessions(currentPassword) {
    if (typeof currentPassword !== 'string' || currentPassword.length < 8 || currentPassword.length > 128) {
      return Promise.reject(fail('invalid-input', '当前密码需为 8–128 位', 'currentPassword'));
    }
    return securityRequest('/auth/sessions/revoke-others', { currentPassword: currentPassword });
  }
  function unsupported(action, message) {
    return Promise.reject(fail('unsupported', message, action));
  }
  function recoverAccount() {
    return unsupported('recovery', '恢复码或其他已验证的找回渠道尚未接入服务端；不会发送恢复请求');
  }
  function listSessions() {
    return unsupported('sessions', '服务端不提供会话或设备列表；只能撤销除当前会话外的全部会话');
  }
  function revokeSession() {
    return unsupported('session', '服务端不提供单个会话撤销；只能撤销除当前会话外的全部会话');
  }
  function deleteAccount() {
    return unsupported('delete-account', '账号删除接口尚未接入；账号与本机资料均未更改');
  }
  function importRecipe(url) {
    var value = typeof url === 'string' ? url.trim() : '';
    var httpUrl = value.indexOf('https://') === 0 || value.indexOf('http://') === 0;
    var authority = httpUrl ? value.slice(value.indexOf('://') + 3).split(/[/?#]/)[0] : '';
    if (!httpUrl || !authority || authority.indexOf('@') >= 0 || /[\s?#]/.test(value) || (typeof url === 'string' && url.length > 4096)) {
      return Promise.reject(fail('invalid-input', '请输入完整的公开菜谱网页地址'));
    }
    var requestRevision = revision;
    return Promise.resolve().then(function () {
      if (revision !== requestRevision) { throw fail('session-changed', '登录状态已变化，请重新开始导入'); }
      return send('/recipes/import', 'POST', { url: value }, 200);
    }).then(function (response) {
      if (revision !== requestRevision) { throw fail('session-changed', '登录状态已变化，请重新开始导入'); }
      return response;
    });
  }
  return { sessionState: sessionState, serviceStatus: serviceStatus, ownerKey: ownerKey,
    login: function (username, secret) { return authenticate(false, username, secret); },
    register: function (username, secret, confirm, invite) { return authenticate(true, username, secret, confirm, invite); },
    cancelPendingAuth: cancelPendingAuth,
    logout: logout, changePassword: changePassword, revokeOtherSessions: revokeOtherSessions,
    recoverAccount: recoverAccount, listSessions: listSessions, revokeSession: revokeSession, deleteAccount: deleteAccount,
    privateRequest: privateRequest, importRecipe: importRecipe };
}

var repository = createAccountRepository();
module.exports = { createAccountRepository: createAccountRepository, repository: repository,
  accountFieldError: accountFieldError, accountFailure: accountFailure, accountSecurityFailure: accountSecurityFailure,
  normalizeServiceAddress: normalizeServiceAddress };
