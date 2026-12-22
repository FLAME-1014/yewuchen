'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const FLAG = 'flame.wx.onboarding-complete';
const stored = new Map();
const events = [];
const routes = [];
const toasts = [];
const clocks = new Map();
const originalGlobals = { wx: global.wx, Page: global.Page, Component: global.Component,
  setInterval: global.setInterval, clearInterval: global.clearInterval };
let readFailure = false;
let writeFailure = '';
let readbackPending = false;
let navigationFailure = false;
let clockId = 0;
let pageDefinition;
let tabDefinition;

function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
function forbidden() { throw new Error('欢迎流程不得请求网络、登录、权限或订阅'); }

global.wx = {
  getStorageSync: function (key) {
    if (key === FLAG && (readFailure || (writeFailure === 'readback' && readbackPending))) {
      readbackPending = false;
      events.push({ type: 'read-failed', key: key });
      throw new Error('injected read failure');
    }
    const value = stored.has(key) ? clone(stored.get(key)) : '';
    events.push({ type: 'read', key: key, value: value });
    return value;
  },
  setStorageSync: function (key, value) {
    events.push({ type: 'write', key: key, value: clone(value) });
    if (key === FLAG && writeFailure === 'throw') { throw new Error('injected write failure'); }
    if (key === FLAG && writeFailure === 'discard') { return; }
    stored.set(key, clone(value));
    if (key === FLAG) { readbackPending = true; }
  },
  removeStorageSync: function (key) { stored.delete(key); events.push({ type: 'remove', key: key }); },
  showToast: function (options) { toasts.push(options); },
  navigateTo: function (options) {
    routes.push({ type: 'push', url: options.url });
    if (navigationFailure && options.fail) { options.fail(); }
  },
  switchTab: function (options) { routes.push({ type: 'tab', url: options.url }); },
  request: forbidden, uploadFile: forbidden, login: forbidden, authorize: forbidden,
  requestSubscribeMessage: forbidden, getUserProfile: forbidden
};
global.Page = function (definition) { pageDefinition = definition; };
global.Component = function (definition) { tabDefinition = definition; };
global.setInterval = function (callback, delay) { clocks.set(++clockId, { callback: callback, delay: delay }); return clockId; };
global.clearInterval = function (id) { clocks.delete(id); };

function loadDefinitions() {
  const utilsRoot = path.resolve(__dirname, '../utils') + path.sep;
  Object.keys(require.cache).forEach(function (file) {
    if (file.indexOf(utilsRoot) === 0) { delete require.cache[file]; }
  });
  ['../pages/today/index', '../custom-tab-bar/index'].forEach(function (file) {
    delete require.cache[require.resolve(file)];
    require(file);
  });
}

function makeTab() {
  const tab = Object.assign({}, tabDefinition.methods);
  tab.data = clone(tabDefinition.data);
  tab.setData = function (values) {
    events.push({ type: 'tab-data', values: clone(values) });
    Object.assign(tab.data, values);
  };
  return tab;
}

function makeScreen() {
  const tab = makeTab();
  const page = Object.create(pageDefinition);
  page.data = clone(pageDefinition.data);
  page.setData = function (values) {
    events.push({ type: 'page-data', values: clone(values) });
    Object.assign(page.data, values);
  };
  page.getTabBar = function () { return tab; };
  tabDefinition.lifetimes.attached.call(tab);
  tabDefinition.pageLifetimes.show.call(tab);
  return { page: page, tab: tab };
}

function reset() {
  stored.clear(); events.length = 0; routes.length = 0; toasts.length = 0; clocks.clear();
  readFailure = false; writeFailure = ''; readbackPending = false; navigationFailure = false;
  loadDefinitions();
}
function flagWrites() { return events.filter(function (event) { return event.type === 'write' && event.key === FLAG; }); }
function assertWelcome(screen) {
  assert.equal(screen.page.data.showWelcome, true);
  assert.equal(screen.tab.data.visible, false);
  assert.equal(clocks.size, 0, '欢迎期间不启动今日业务时钟');
}

const tests = [
  { name: '首次进入默认欢迎且不写任何资料，隐藏的导航不可跳转', run: function () {
    const screen = makeScreen();
    assertWelcome(screen);
    screen.page.onShow();
    assertWelcome(screen);
    assert.equal(screen.page.data.hero, null, '开始前不加载今日菜谱');
    assert.equal(events.filter(function (event) { return event.type === 'write'; }).length, 0);
    screen.tab.switchTab({ currentTarget: { dataset: { index: 1 } } });
    assert.equal(routes.length, 0);
  } },
  { name: '开始使用通过 writeChecked 回读后才退出欢迎并显示导航', run: function () {
    const screen = makeScreen();
    screen.page.onShow();
    const storageApi = require('../utils/storage');
    const originalWrite = storageApi.writeChecked;
    let checkedCalls = 0;
    storageApi.writeChecked = function (key, value) {
      checkedCalls += 1;
      assert.equal(key, 'onboarding-complete');
      assert.equal(value, true);
      return originalWrite.apply(this, arguments);
    };
    events.length = 0;
    screen.page.completeWelcome();
    assert.equal(checkedCalls, 1);
    assert.equal(stored.get(FLAG), true);
    const verified = events.findIndex(function (event) { return event.type === 'read' && event.key === FLAG && event.value === true; });
    const dismissed = events.findIndex(function (event) { return event.type === 'page-data' && event.values.showWelcome === false; });
    const visible = events.findIndex(function (event) { return event.type === 'tab-data' && event.values.visible === true; });
    assert.ok(verified >= 0 && dismissed > verified && visible > verified, '界面切换必须晚于严格回读成功');
    assert.equal(screen.page.data.showWelcome, false);
    assert.equal(screen.tab.data.visible, true);
    assert.equal(screen.tab.data.selected, 0);
    assert.ok(screen.page.data.hero);
    assert.equal(clocks.size, 1);
    screen.page.completeWelcome();
    assert.equal(checkedCalls, 1, '重复事件不重复保存');
    screen.tab.switchTab({ currentTarget: { dataset: { index: 1 } } });
    assert.deepEqual(routes.pop(), { type: 'tab', url: '/pages/recipes/index' });
    screen.page.onHide();
    assert.equal(clocks.size, 0);
    screen.page.onShow();
    assert.equal(clocks.size, 1);
    screen.page.onUnload();
    assert.equal(clocks.size, 0);
  } },
  { name: '已完成标记在模块重载后的冷启动仍生效，不依赖账号', run: function () {
    stored.set(FLAG, true);
    loadDefinitions();
    const screen = makeScreen();
    screen.page.onShow();
    assert.equal(screen.page.data.showWelcome, false);
    assert.equal(screen.tab.data.visible, true);
    assert.equal(flagWrites().length, 0);
    assert.equal(routes.length, 0);
  } },
  { name: '标记移除后回到引导，停止旧时钟并隐藏导航', run: function () {
    stored.set(FLAG, true);
    const screen = makeScreen();
    screen.page.onShow();
    stored.delete(FLAG);
    events.length = 0;
    screen.page.onShow();
    assertWelcome(screen);
    assert.equal(flagWrites().length, 0);
    screen.page.completeWelcome();
    assert.equal(screen.page.data.showWelcome, false);
    assert.equal(screen.tab.data.visible, true);
  } },
  { name: '读取异常提供重试且禁止盲写，读回未完成后仍需主动开始', run: function () {
    readFailure = true;
    const screen = makeScreen();
    screen.page.onShow();
    assertWelcome(screen);
    assert.equal(screen.page.data.welcomeReadError, true);
    assert.match(screen.page.data.welcomeError, /读取失败.*重新读取/);
    screen.page.completeWelcome();
    screen.page.readWelcome();
    assert.equal(flagWrites().length, 0);
    readFailure = false;
    screen.page.readWelcome();
    assertWelcome(screen);
    assert.equal(screen.page.data.welcomeReadError, false);
    assert.equal(screen.page.data.welcomeError, '');
    assert.equal(flagWrites().length, 0);
    screen.page.completeWelcome();
    assert.equal(screen.page.data.showWelcome, false);
  } },
  { name: '已完成标记读取异常也不覆盖原值，重试后恢复今日', run: function () {
    stored.set(FLAG, true);
    readFailure = true;
    const screen = makeScreen();
    screen.page.onShow();
    screen.page.completeWelcome();
    assertWelcome(screen);
    assert.equal(stored.get(FLAG), true);
    assert.equal(flagWrites().length, 0);
    readFailure = false;
    screen.page.readWelcome();
    assert.equal(screen.page.data.showWelcome, false);
    assert.equal(screen.tab.data.visible, true);
    assert.equal(flagWrites().length, 0);
  } },
  { name: '账号入口 navigateTo 且不完成引导，返回仍可开始使用', run: function () {
    const screen = makeScreen();
    screen.page.onShow();
    screen.page.openWelcomeAccount();
    assert.deepEqual(routes, [{ type: 'push', url: '/pages/account/index' }]);
    assert.equal(flagWrites().length, 0);
    screen.page.onHide();
    screen.page.onShow();
    assertWelcome(screen);
    navigationFailure = true;
    screen.page.openWelcomeAccount();
    assert.match(toasts[toasts.length - 1].title, /无法打开.*重试/);
    assertWelcome(screen);
    assert.equal(flagWrites().length, 0);
    screen.page.completeWelcome();
    assert.equal(screen.page.data.showWelcome, false);
  } },
  { name: '延后挂载和其他 tab 实例独立读取完成标记，异常时收起', run: function () {
    const screen = makeScreen();
    screen.page.getTabBar = function () { return null; };
    screen.page.onShow();
    screen.page.completeWelcome();
    const otherTab = makeTab();
    otherTab.data.selected = 3;
    assert.equal(otherTab.data.visible, false);
    tabDefinition.lifetimes.attached.call(otherTab);
    assert.equal(otherTab.data.visible, true);
    readFailure = true;
    tabDefinition.pageLifetimes.show.call(otherTab);
    assert.equal(otherTab.data.visible, false);
    readFailure = false;
    tabDefinition.pageLifetimes.show.call(otherTab);
    assert.equal(otherTab.data.visible, true);
    assert.equal(otherTab.data.selected, 3, '可见性同步不改变其他 tab 选中态');
    stored.delete(FLAG);
    tabDefinition.pageLifetimes.show.call(otherTab);
    assert.equal(otherTab.data.visible, false);
  } },
  { name: '欢迎完成保留已有生活记录，只在本机保存标记', run: function () {
    const state = require('../utils/state');
    const journalApi = require('../utils/journal');
    const journal = journalApi.newJournal();
    journal.entries.push({ id: 'existing-water', kind: 'water', day: journalApi.dayKey(new Date()),
      amount: 250, label: '饮水', start: '', end: '' });
    assert.equal(state.writeJournal(journal).ok, true);
    const before = state.readJournal().journal;
    const screen = makeScreen();
    screen.page.onShow();
    screen.page.completeWelcome();
    assert.deepEqual(state.readJournal().journal, before);
    assert.equal(flagWrites().length, 1);
    assert.equal(stored.get(FLAG), true);
  } }
];

['throw', 'discard', 'readback'].forEach(function (failure) {
  tests.push({ name: '存储故障 ' + failure + ' 保留欢迎和错误，恢复后可重试', run: function () {
    const screen = makeScreen();
    screen.page.onShow();
    writeFailure = failure;
    screen.page.completeWelcome();
    assertWelcome(screen);
    assert.equal(screen.page.data.welcomeBusy, false);
    assert.match(screen.page.data.welcomeError, /未能保存.*重试/);
    assert.equal(stored.has(FLAG), false, '写失败或回读失败不得留下已完成状态');
    writeFailure = '';
    screen.page.completeWelcome();
    assert.equal(screen.page.data.showWelcome, false);
    assert.equal(screen.tab.data.visible, true);
    assert.equal(screen.page.data.welcomeError, '');
    assert.equal(stored.get(FLAG), true);
  } });
});

let failed = 0;
try {
  tests.forEach(function (test) {
    reset();
    try { test.run(); console.log('[PASS] ' + test.name); }
    catch (error) { failed += 1; console.error('[FAIL] ' + test.name + '\n' + (error.stack || error)); }
  });
} finally {
  Object.keys(originalGlobals).forEach(function (key) {
    if (originalGlobals[key] === undefined) { delete global[key]; }
    else { global[key] = originalGlobals[key]; }
  });
}
console.log('RESULT ' + (tests.length - failed) + ' passed, ' + failed + ' failed (Node 模拟，不代表微信渲染或真实冷启动)');
if (failed) { process.exitCode = 1; }
