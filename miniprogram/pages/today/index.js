var journalApi = require('../../utils/journal');
var state = require('../../utils/state');
var catalogApi = require('../../utils/catalog');
var cooking = require('../../utils/cooking');
var todayApi = require('../../utils/today');
var lifeApi = require('../../utils/life');
var storage = require('../../utils/storage');
var mealMedia = require('../../utils/meal-media');
var ONBOARDING_KEY = 'onboarding-complete';

function showError(error, fallback) {
  wx.showToast({ title: error && error.message ? error.message : fallback, icon: 'none' });
}

function coverFor(recipe) {
  var cover = recipe && recipe.cover ? recipe.cover : '';
  return cover.indexOf('http://') === 0 || cover.indexOf('https://') === 0 ? '' : cover;
}

function pendingItems(meal) {
  return meal ? meal.items.filter(function (item) { return meal.bought.indexOf(item.key) < 0; }) : [];
}

function mealById(journal, id) {
  return journal.meals.filter(function (meal) { return meal.id === id; })[0];
}

function goalDetail(value, goal, unit) {
  if (!goal || goal <= 0) { return '未设目标'; }
  return value >= goal ? '已达标' : '还差 ' + Math.max(0, Math.round((goal - value) * 10) / 10) + ' ' + unit;
}

Page({
  data: {
    showWelcome: true, welcomeReadError: false, welcomeError: '', welcomeBusy: false,
    day: '', dateLabel: '', error: '', busy: false,
    hero: null, hasShopping: false, shoppingPercent: 0, shoppingStatus: '', pending: [],
    streak: 0, mealCount: 0, mealViews: [], plans: [], taskCount: '', reminders: [], lifeState: null,
    health: [], entryCount: 0, actionLabel: '去选菜', actionDisabled: false
  },

  onShow: function () {
    this.readWelcome();
  },

  syncWelcomeTabBar: function () {
    var tabBar = typeof this.getTabBar === 'function' ? this.getTabBar() : null;
    if (tabBar) { tabBar.setData({ selected: 0, visible: !this.data.showWelcome }); }
  },

  readWelcome: function () {
    this.stopLifeClock();
    var complete;
    try {
      complete = storage.readStrict(ONBOARDING_KEY, null) === true;
    } catch (error) {
      this.setData({ showWelcome: true, welcomeReadError: true, welcomeBusy: false,
        welcomeError: '欢迎状态读取失败，请重新读取后再开始使用。' });
      this.syncWelcomeTabBar();
      return;
    }
    this.setData({ showWelcome: !complete, welcomeReadError: false, welcomeError: '', welcomeBusy: false });
    this.syncWelcomeTabBar();
    if (complete) { this.startToday(); }
  },

  completeWelcome: function () {
    if (!this.data.showWelcome || this.data.welcomeReadError || this.data.welcomeBusy) { return; }
    this.setData({ welcomeBusy: true, welcomeError: '' });
    try {
      if (storage.writeChecked(ONBOARDING_KEY, true) !== true) { throw new Error('欢迎状态回读失败'); }
    } catch (error) {
      this.setData({ welcomeBusy: false, welcomeError: '欢迎状态未能保存，请重试“开始使用”。' });
      this.syncWelcomeTabBar();
      return;
    }
    this.setData({ showWelcome: false, welcomeReadError: false, welcomeError: '', welcomeBusy: false });
    this.syncWelcomeTabBar();
    this.startToday();
  },

  openWelcomeAccount: function () {
    if (!this.data.welcomeBusy) { this.openPage('/pages/account/index'); }
  },

  startToday: function () {
    this.stopLifeClock();
    this.refresh();
    var page = this;
    this._lifeClock = setInterval(function () {
      if (!page.data.error && page._journal) { page.renderJournal(page._journal); }
    }, 60000);
  },
  stopLifeClock: function () { if (this._lifeClock !== undefined && this._lifeClock !== null) { clearInterval(this._lifeClock); this._lifeClock = null; } },
  onHide: function () { this.stopLifeClock(); },
  onUnload: function () { this.stopLifeClock(); },

  refresh: function () {
    var result = state.readJournal();
    if (result.error) {
      this.setData({ error: result.error.message });
      showError(result.error, '本机记录读取失败，请重试');
      return;
    }
    try {
      this._catalog = catalogApi.loadCatalog();
      this.renderJournal(result.journal);
    } catch (error) {
      this.setData({ error: error.message || '今日资料读取失败，请重试' });
      showError(error, '今日资料读取失败，请重试');
    }
  },

  renderJournal: function (journal) {
    var now = new Date();
    var day = journalApi.dayKey(now);
    var summary = todayApi.todayCardData(journal, this._catalog, now);
    var sameDayMeals = journal.meals.filter(function (meal) { return meal.day === day; });
    var meal = summary.activeMeal || sameDayMeals[sameDayMeals.length - 1] || null;
    var recommendation = summary.recommendation;
    if (recommendation && recommendation.recipe) { recommendation = recommendation.recipe; }
    var recipe = meal && meal.selected.length ? catalogApi.findRecipe(meal.selected[0], this._catalog) : recommendation;
    var names = meal ? meal.selected.map(function (id) {
      var card = meal.cards.filter(function (item) { return item.id === id; })[0];
      var found = catalogApi.findRecipe(id, this._catalog);
      return card ? card.name : found ? found.name : '已保存菜谱';
    }, this) : [];
    var totalSteps = meal ? meal.cards.reduce(function (total, card) { return total + card.steps.length; }, 0) : 0;
    var pending = pendingItems(meal);
    var hasShopping = !!(meal && meal.phase !== 'pick' && meal.items.length);
    var label = !meal || meal.phase === 'pick' ? '去选菜' : meal.phase === 'list' ? pending.length ? '去采购' : '开始做' : meal.phase === 'cook' ? '继续烹饪' : '查看本餐';
    var future = !!(meal && meal.phase === 'list' && !pending.length && meal.day > day);
    var meta = recipe ? '约 ' + recipe.timeMinutes + ' 分钟 · ' + ({ easy: '简单', medium: '适中', hard: '进阶' }[recipe.difficulty] || '家常') : '选一道想吃的菜';
    if (meal && meal.selected.length) {
      meta = meal.phase === 'cook' ? '烹饪中 · 第 ' + Math.min(meal.step + 1, totalSteps) + ' / ' + totalSteps + ' 步' : meal.phase === 'done' ? '这餐已完成，做得很好' : meal.phase === 'list' ? pending.length ? '还差 ' + pending.length + ' 样食材，买齐就能开做' : '食材已买齐，可以开始做了' : '已选 ' + meal.selected.length + ' 道，安排这餐的份数';
    }
    var logs = cooking.todayMeals(journal, day);
    var slots = [{ slot: 'breakfast', label: '早餐' }, { slot: 'lunch', label: '午餐' }, { slot: 'dinner', label: '晚餐' }];
    var mealViews = slots.map(function (slot, index) {
      var summarized = summary.mealViews[index];
      var log = logs.filter(function (row) { return row.slot === slot.slot; })[0];
      var view = { slot: slot.slot, label: slot.label, done: !!(summarized && summarized.cooked) || !!log,
        quick: !!(log && log.selfCooked === false), manualMealName: log && log.manualMealName || '', id: log && log.selfCooked === false ? log.id : '' };
      if (log && log.photoId) {
        view.photoPath = mealMedia.pathFor(log.photoId, log.photoMime);
        view.photoUnavailable = !!log.photoUnavailable;
      }
      return view;
    });
    var plans = lifeApi.tasksForDay(journal, day).map(function (task) {
      return { key: task.key, id: task.id, title: task.title, status: task.status, statusText: task.statusText,
        done: task.status === 'done', skipped: task.status === 'skipped', isLife: true, seriesId: task.seriesId,
        kind: task.kind, day: task.day, snapshot: task.snapshot, seriesSnapshot: task.seriesSnapshot };
    });
    var doneCount = plans.filter(function (plan) { return plan.done; }).length;
    var skippedCount = plans.filter(function (plan) { return plan.skipped; }).length;
    var entries = journal.entries.filter(function (entry) { return entry.day === day; });
    var totals = { water: 0, sleep: 0, sport: 0 };
    entries.forEach(function (entry) { totals[entry.kind] += entry.amount; });
    var waterGoal = journal.local.waterGoalMl;
    var sleepGoal = journal.local.sleepGoalMinutes;
    var sportGoal = journal.local.workoutGoalMinutes;
    var reminders = (journal.life.reminders || []).filter(function (reminder) { return reminder.enabled && reminder.title; }).map(function (reminder) {
      return lifeApi.reminderView(reminder, now);
    }).sort(function (a, b) { return Number(b.due) - Number(a.due) || a.time.localeCompare(b.time); });
    var lifeState = lifeApi.stateFor(journal, day) || null;
    this._journal = journal;
    this._meal = meal;
    this.setData({
      error: '', day: day,
      dateLabel: (now.getMonth() + 1) + '月' + now.getDate() + '日 · 周' + ['日', '一', '二', '三', '四', '五', '六'][now.getDay()],
      hero: { id: recipe ? recipe.id : '', name: names.length ? names.join('、') : recipe ? recipe.name : '今晚吃什么？', category: recipe ? recipe.category : '一人食', cover: coverFor(recipe), tag: meal && meal.selected.length ? '本餐' : '推荐', meta: meta },
      hasShopping: hasShopping, shoppingPercent: hasShopping ? Math.round((meal.items.length - pending.length) / meal.items.length * 100) : 0,
      shoppingStatus: pending.length ? '还差 ' + pending.length + ' 样' : '已买齐', pending: pending.slice(0, 2),
      streak: summary.streakDays || 0, mealCount: logs.length, mealViews: mealViews,
      plans: plans, taskCount: plans.length ? '已完成 ' + doneCount + ' / ' + plans.length + (skippedCount ? ' · 跳过 ' + skippedCount : '') : '今天还没有待办', reminders: reminders, lifeState: lifeState,
      entryCount: entries.length,
      health: [
        { kind: 'water', label: '饮水', action: '+250 mL', value: totals.water, unit: 'mL', detail: goalDetail(totals.water, waterGoal, 'mL') },
        { kind: 'sleep', label: '睡眠', action: '记睡眠', value: totals.sleep ? (totals.sleep / 60).toFixed(1) : '—', unit: '小时', detail: goalDetail(totals.sleep / 60, sleepGoal / 60, '小时') },
        { kind: 'sport', label: '运动', action: '记运动', value: totals.sport, unit: '分钟', detail: goalDetail(totals.sport, sportGoal, '分钟') }
      ],
      actionLabel: label, actionDisabled: future
    });
  },

  addWater: function () {
    if (this.data.busy) { return; }
    var page = this;
    var day = journalApi.dayKey(new Date());
    var result = state.updateJournal(function (journal) {
      journal.entries.push({ id: journalApi.uniqueId(), kind: 'water', day: day, amount: 250, label: '饮水', start: '', end: '' });
      return journal;
    });
    if (!result.ok) { showError(result.error, '饮水未保存，请重试'); return; }
    page.renderJournal(result.journal);
    wx.showToast({ title: '已记 250 mL 饮水', icon: 'none' });
  },

  togglePlan: function (event) {
    var now = new Date();
    if (this.data.day !== journalApi.dayKey(now)) {
      if (this._journal) { this.renderJournal(this._journal); }
      return;
    }
    var key = event.currentTarget.dataset.key;
    var day = this.data.day;
    var task = this.data.plans.filter(function (item) { return item.key === key; })[0];
    if (!task) { showError(null, '这条待办已变化，请刷新后重试'); return; }
    if (task.skipped) { this.openLife(); return; }
    var next = task.done ? 'pending' : 'done';
    var result = lifeApi.commit(function (journal) { lifeApi.changeTask(journal, task, next, now); });
    if (!result.ok) { showError(result.error, '待办未保存，请重试'); return; }
    this.renderJournal(result.journal);
  },

  reminderResponse: function (event) {
    var id = event.currentTarget.dataset.id; var action = event.currentTarget.dataset.action;
    var rule = (this._journal.life.reminders || []).filter(function (item) { return item.id === id; })[0];
    if (!rule) { showError(null, '提醒规则已变化，请刷新后重试'); return; }
    var now = new Date(); var expected = lifeApi.snapshot(rule); var page = this;
    var result = lifeApi.commit(function (journal) { lifeApi.respondReminder(journal, id, expected, action, now); });
    if (!result.ok) { showError(result.error, '提醒处理失败，请重试'); this.refresh(); return; }
    page.renderJournal(result.journal); wx.showToast({ title: action === 'later' ? '已延后 10 分钟' : '已忽略本次', icon: 'none' });
  },
  recordReminder: function (event) {
    var id = event.currentTarget.dataset.id; var rule = (this._journal.life.reminders || []).filter(function (item) { return item.id === id; })[0];
    if (!rule) { showError(null, '提醒规则已变化，请刷新后重试'); return; }
    if (rule.kind !== 'water') { this.openPage('/pages/reminders/index?record=' + encodeURIComponent(id)); return; }
    var now = new Date(); var day = journalApi.dayKey(now); var expected = lifeApi.snapshot(rule);
    var entry = { id: journalApi.uniqueId(), kind: 'water', day: day, amount: 250, label: '饮水', start: '', end: '' };
    var result = lifeApi.commit(function (journal) { lifeApi.saveHealthEntry(journal, entry, { id: id, snapshot: expected, day: day }, now); });
    if (!result.ok) { showError(result.error, '未能记录饮水，原资料已保留'); return; }
    this.renderJournal(result.journal); wx.showToast({ title: '已记 250 mL，提醒已处理', icon: 'none' });
  },

  openSlot: function (event) {
    var slot = event.currentTarget.dataset.slot;
    var done = event.currentTarget.dataset.done;
    var quick = event.currentTarget.dataset.quick;
    var id = event.currentTarget.dataset.id;
    if (quick === true || quick === 'true') { this.openQuickMeal({ slot: slot, id: id }); return; }
    if (done === true || done === 'true') { this.openHistory(); return; }
    if (['breakfast', 'lunch', 'dinner'].indexOf(slot) < 0) { return; }
    var day = journalApi.dayKey(new Date());
    var id = '';
    var result = state.updateJournal(function (journal) {
      var drafts = journal.meals.filter(function (meal) { return meal.phase === 'pick' && meal.day === day && meal.mealSlot === slot; });
      var meal = drafts[drafts.length - 1];
      if (!meal) { meal = cooking.newMeal(day, slot); journal.meals.push(meal); }
      id = meal.id;
      return journal;
    });
    if (!result.ok) { showError(result.error, '这餐未能创建，请重试'); return; }
    this.renderJournal(result.journal);
    this.openPage('/pages/select/index?mealId=' + encodeURIComponent(id) + '&mode=pick');
  },

  previewMealPhoto: function (event) {
    var photoPath = event.currentTarget.dataset.path;
    if (photoPath) { wx.previewImage({ urls: [photoPath] }); }
  },

  runMainAction: function () {
    if (this.data.actionDisabled || this.data.busy) { return; }
    var result = state.readJournal();
    if (result.error) { showError(result.error, '本机记录读取失败，请重试'); return; }
    var id = this._meal && this._meal.id;
    var meal = id ? mealById(result.journal, id) : null;
    if (!meal || meal.phase === 'pick') {
      this.openPage('/pages/select/index?mode=pick' + (meal ? '&mealId=' + encodeURIComponent(meal.id) : ''));
    } else if (meal.phase === 'list') {
      if (pendingItems(meal).length) { this.openShopping(); return; }
      var updated = state.updateJournal(function (journal) {
        var current = mealById(journal, id);
        if (!current || current.phase !== 'list' || pendingItems(current).length) { throw new Error('清单已更新，请刷新后重试'); }
        if (current.day > journalApi.dayKey(new Date())) { throw new Error('安排日期未到，暂时不能开始做'); }
        var started = cooking.startCooking(current);
        journal.meals[journal.meals.indexOf(current)] = started;
        return journal;
      });
      if (!updated.ok) { showError(updated.error, '烹饪进度未保存，请重试'); return; }
      this.renderJournal(updated.journal);
      this.openPage('/pages/cook/index?mealId=' + encodeURIComponent(id));
    } else {
      this.openPage('/pages/' + (meal.phase === 'cook' ? 'cook' : 'done') + '/index?mealId=' + encodeURIComponent(meal.id));
    }
  },

  openHero: function () {
    if (this.data.hero && this.data.hero.id) { this.openPage('/pages/recipe/index?id=' + encodeURIComponent(this.data.hero.id)); }
    else { this.openPage('/pages/select/index?mode=pick'); }
  },
  photoFailed: function () { this.setData({ 'hero.cover': '' }); },
  openHealthEntry: function (event) {
    var kind = event && event.currentTarget && event.currentTarget.dataset ? event.currentTarget.dataset.kind : '';
    var day = this.data.day || journalApi.dayKey(new Date());
    if (kind === 'water') { this.addWater(); return; }
    if (kind === 'sleep' || kind === 'sport') {
      this.openPage('/pages/history/index?day=' + encodeURIComponent(day) + '&newKind=' + encodeURIComponent(kind));
      return;
    }
    this.openPage('/pages/history/index?day=' + encodeURIComponent(day));
  },
  openHistory: function () { this.openPage('/pages/history/index?day=' + this.data.day); },
  openQuickMeal: function (event) {
    var day = journalApi.dayKey(new Date());
    var slot = event && event.slot || event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.slot || '';
    var id = event && event.id || event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.id || '';
    var query = '?day=' + encodeURIComponent(day);
    if (slot) { query += '&slot=' + encodeURIComponent(slot); }
    if (id) { query += '&id=' + encodeURIComponent(id); }
    this.openPage('/pages/quick-meal/index' + query);
  },
  openPlans: function () { this.openPage('/pages/plans/index?day=' + this.data.day); },
  openLife: function () { this.openPage('/pages/life/index?day=' + this.data.day); },
  openReminders: function () { this.openPage('/pages/reminders/index'); },
  openSettings: function () { this.openPage('/pages/settings/index'); },
  openShopping: function () { wx.switchTab({ url: '/pages/shopping/index', fail: function () { showError(null, '暂时无法打开采购页，请重试'); } }); },
  openPage: function (url) { wx.navigateTo({ url: url, fail: function () { showError(null, '暂时无法打开页面，请重试'); } }); }
});
