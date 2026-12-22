var state = require('../../utils/state');
var cookingApi = require('../../utils/cooking');

function toast(message) { wx.showToast({ title: message || '本机记录读取失败', icon: 'none' }); }

function findMeal(journal, mealId) {
  var meals = journal && Array.isArray(journal.meals) ? journal.meals : [];
  var i;
  for (i = 0; i < meals.length; i += 1) { if (meals[i] && meals[i].id === mealId) { return meals[i]; } }
  return null;
}

function flatten(cards) {
  var result = [];
  var i;
  var j;
  var steps;
  for (i = 0; i < (cards || []).length; i += 1) {
    steps = Array.isArray(cards[i].steps) ? cards[i].steps : [];
    for (j = 0; j < steps.length; j += 1) {
      result.push({ cardName: cards[i].name || '本餐', dishNumber: i + 1, dishStep: j + 1, dishStepTotal: steps.length, text: steps[j] });
    }
  }
  return result;
}

function pendingCount(meal) {
  var items = meal && Array.isArray(meal.items) ? meal.items : [];
  var bought = meal && Array.isArray(meal.bought) ? meal.bought : [];
  return items.filter(function (item) { return item && bought.indexOf(item.key) < 0; }).length;
}

Page({
  data: { mealId: '', phase: '', steps: [], stepIndex: 0, totalSteps: 0, dishCount: 0, current: null,
    progressText: '', notice: '', needsShopping: false, pendingCount: 0, savingStep: false },

  onLoad: function (options) { this.setData({ mealId: options && options.mealId ? options.mealId : '' }); },
  onShow: function () { this.refresh(); },

  refresh: function () {
    var result = state.readJournal();
    var meal;
    var steps;
    var step;
    var missingItems;
    var blockedPending = 0;
    if (!result || result.error || !result.journal) {
      var readMessage = result && result.error ? result.error.message : '本机记录读取失败';
      this.setData({ phase: 'error', steps: [], stepIndex: 0, totalSteps: 0, dishCount: 0, current: null, notice: readMessage, needsShopping: false });
      toast(readMessage); return;
    }
    meal = findMeal(result.journal, this.data.mealId);
    if (!meal) {
      this.setData({ phase: 'missing', steps: [], stepIndex: 0, totalSteps: 0, dishCount: 0, current: null,
        notice: '本餐记录已不存在，请返回今日重新打开。', needsShopping: false });
      toast('本餐记录已不存在'); return;
    }
    steps = flatten(meal.cards);
    if (meal.phase === 'list') {
      missingItems = pendingCount(meal);
      if (missingItems) {
        this.setData({ phase: meal.phase, steps: steps, stepIndex: 0, totalSteps: steps.length,
          dishCount: Array.isArray(meal.cards) ? meal.cards.length : 0, current: null, progressText: '', notice: '',
          needsShopping: true, pendingCount: missingItems });
        return;
      }
      if (!steps.length) {
        this.setData({ phase: meal.phase, steps: [], stepIndex: 0, totalSteps: 0,
          dishCount: Array.isArray(meal.cards) ? meal.cards.length : 0, current: null, progressText: '',
          notice: '这餐还没有有效烹饪步骤，请返回本餐检查菜谱。', needsShopping: false, pendingCount: 0 });
        return;
      }
      var mealId = this.data.mealId;
      var started = state.updateJournal(function (journal) {
        var current = findMeal(journal, mealId);
        var changed;
        if (!current) { throw new Error('本餐记录已不存在'); }
        blockedPending = pendingCount(current);
        if (blockedPending) { throw new Error('采购状态已变化'); }
        changed = cookingApi.startCooking(current);
        if (changed && typeof changed === 'object') {
          var i = journal.meals.indexOf(current);
          if (i >= 0) { journal.meals[i] = changed; }
        }
        return journal;
      });
      if (!started || !started.ok) {
        var startMessage = blockedPending ? '采购状态已变化，请先买齐食材。' : started && started.error ? started.error.message : '保存失败，可重试';
        this.setData({ phase: 'list', steps: steps, stepIndex: 0, totalSteps: steps.length,
          dishCount: Array.isArray(meal.cards) ? meal.cards.length : 0, current: null, progressText: '', notice: startMessage,
          needsShopping: !!blockedPending, pendingCount: blockedPending });
        toast(startMessage); return;
      }
      meal = findMeal(started.journal, mealId);
    }
    step = Math.max(0, Math.min(Number(meal.step) || 0, Math.max(steps.length - 1, 0)));
    this.setData({ phase: meal.phase, steps: steps, totalSteps: steps.length,
      dishCount: Array.isArray(meal.cards) ? meal.cards.length : 0, stepIndex: step,
      current: steps.length ? steps[step] : null, progressText: '进度已自动保存，离开后再来会从这一步继续。',
      notice: meal.phase === 'done' ? '本餐已完成。' : '', needsShopping: false, pendingCount: 0 });
  },

  moveStep: function (event) {
    var delta = Number(event.currentTarget.dataset.delta);
    var nextIndex = this.data.stepIndex + delta;
    var mealId = this.data.mealId;
    var result;
    if (nextIndex < 0 || nextIndex >= this.data.totalSteps || this.data.phase !== 'cook' || this.data.savingStep) { return; }
    this.setData({ savingStep: true });
    result = state.updateJournal(function (journal) {
      var meal = findMeal(journal, mealId);
      var changed;
      var index;
      if (!meal) { throw new Error('本餐记录已不存在'); }
      changed = cookingApi.nextCookingStep(meal, delta);
      meal.step = typeof changed === 'number' ? changed : meal.step;
      index = journal.meals.indexOf(meal);
      if (index >= 0) { journal.meals[index] = meal; }
      return journal;
    });
    this.setData({ savingStep: false });
    if (!result || !result.ok) { toast(result && result.error ? result.error.message : '进度保存失败，可重试'); return; }
    this.refresh();
  },

  finishCooking: function () {
    if (!this.data.mealId || this.data.phase !== 'cook' || !this.data.totalSteps || this.data.stepIndex !== this.data.totalSteps - 1) { return; }
    wx.navigateTo({ url: '/pages/done/index?mealId=' + encodeURIComponent(this.data.mealId) });
  },

  openShopping: function () {
    wx.switchTab({ url: '/pages/shopping/index', fail: function () { toast('暂时无法打开采购清单，请返回后重试'); } });
  }
});
