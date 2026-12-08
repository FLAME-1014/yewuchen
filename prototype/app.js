/* 一人食 · 采购清单原型 —— 交互逻辑（无依赖） */
(function () {
  'use strict';

  /* ---------- 菜谱数据：一人份用量 ---------- */
  var DISHES = [
    {
      id: 'tomato-egg',
      name: '番茄炒蛋',
      desc: '酸甜下饭，10 分钟出锅',
      initial: '炒',
      ingredients: [
        { name: '番茄', amount: 2, unit: '个' },
        { name: '鸡蛋', amount: 2, unit: '个' }
      ]
    },
    {
      id: 'tomato-tofu',
      name: '番茄豆腐汤',
      desc: '清淡暖胃，15 分钟出锅',
      initial: '汤',
      ingredients: [
        { name: '番茄', amount: 1, unit: '个' },
        { name: '豆腐', amount: 1, unit: '块' }
      ]
    }
  ];

  /* ---------- 状态 ---------- */
  var state = {
    view: 'pick',            // 'pick' | 'list'
    selected: {},            // 菜 id -> 是否勾选
    bought: {},              // "食材|单位" -> 是否已买
    lastGenerated: []        // 当前清单；只在生成时写入
  };

  /* ---------- 合并：同名同单位相加 ---------- */
  function mergeIngredients(dishes) {
    var order = [];
    var map = {};
    dishes.forEach(function (dish) {
      dish.ingredients.forEach(function (ing) {
        var key = ing.name + '|' + ing.unit;
        if (!map[key]) {
          map[key] = { key: key, name: ing.name, amount: 0, unit: ing.unit, from: [] };
          order.push(key);
        }
        map[key].amount += ing.amount;
        map[key].from.push(dish.name);
      });
    });
    return order.map(function (key) { return map[key]; });
  }

  function selectedDishes() {
    return DISHES.filter(function (d) { return state.selected[d.id] === true; });
  }

  /* ---------- 取元素 ---------- */
  var $ = function (id) { return document.getElementById(id); };
  var screen = $('screen');
  var titlebar = $('titlebar');
  var statusbar = titlebar.querySelector('.harmony-statusbar');
  var btnBack = $('btn-back');
  var pageTitle = $('page-title');
  var pageSubtitle = $('page-subtitle');
  var content = $('content');
  var pagePick = $('page-pick');
  var pageList = $('page-list');
  var dishList = $('dish-list');
  var pickCount = $('pick-count');
  var groceryList = $('grocery-list');
  var listProgress = $('list-progress');
  var btnPrimary = $('btn-primary');
  var btnPrimaryText = $('btn-primary-text');
  var toast = $('toast');
  var toastTimer = null;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function glyph(code) {
    var span = el('span', 'hm');
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = '&#x' + code + ';';
    return span;
  }

  /* ---------- 提示条 ---------- */
  function showToast(text) {
    toast.textContent = text;
    toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 1800);
  }

  /* ---------- 渲染：选菜页 ---------- */
  function renderDishes() {
    dishList.textContent = '';
    DISHES.forEach(function (dish) {
      var row = el('button', 'harmony-list harmony-list-icon2lines dish-row');
      row.type = 'button';
      row.id = 'dish-' + dish.id;
      row.setAttribute('data-dish', dish.id);
      row.setAttribute('aria-pressed', state.selected[dish.id] ? 'true' : 'false');

      var left = el('div', 'harmony-list__left harmony-list__left--horizontal');
      left.appendChild(el('div', 'harmony-list__appicon', dish.initial));
      var group = el('div', 'harmony-list__text-group');
      group.appendChild(el('span', 'harmony-list__title', dish.name));
      group.appendChild(el('span', 'harmony-list__aux', dish.desc));
      left.appendChild(group);
      left.appendChild(el('div', 'harmony-list__divider--left'));

      var right = el('div', 'harmony-list__right');
      var check = el('span', 'pick-check');
      var on = glyph('F000F'); on.classList.add('hm-on');
      var off = glyph('F0007'); off.classList.add('hm-off');
      check.appendChild(on);
      check.appendChild(off);
      right.appendChild(check);
      right.appendChild(el('div', 'harmony-list__divider--right'));

      row.appendChild(left);
      row.appendChild(right);
      dishList.appendChild(row);
    });
  }

  function renderPickMeta() {
    var n = selectedDishes().length;
    pickCount.textContent = n > 0 ? '一人份 · 已选 ' + n + ' 道' : '一人份 · 未选择';
    btnPrimaryText.textContent = n > 0 ? '生成采购清单（' + n + ' 道菜）' : '生成采购清单';
  }

  /* ---------- 渲染：清单页 ---------- */
  function renderGrocery(items) {
    groceryList.textContent = '';
    var boughtCount = 0;
    items.forEach(function (item, i) {
      var bought = state.bought[item.key] === true;
      if (bought) boughtCount++;

      var row = el('button', 'harmony-list harmony-list-2lines grocery-row');
      row.type = 'button';
      row.id = 'grocery-' + item.name + '-' + item.unit;
      row.setAttribute('data-key', item.key);
      row.setAttribute('aria-pressed', bought ? 'true' : 'false');
      row.setAttribute('aria-label', item.name + ' ' + item.amount + item.unit + (bought ? '，已买' : '，未买'));
      if (i === items.length - 1) row.classList.add('is-last');

      var left = el('div', 'harmony-list__left harmony-list__left--vertical');
      left.appendChild(el('span', 'harmony-list__title', item.name));
      left.appendChild(el('span', 'harmony-list__aux', item.from.join('、')));
      left.appendChild(el('div', 'harmony-list__divider--left'));

      var right = el('div', 'harmony-list__right');
      right.appendChild(el('span', 'grocery-amount', item.amount + item.unit));
      var check = el('span', 'pick-check');
      var on = glyph('F000F'); on.classList.add('hm-on');
      var off = glyph('F0007'); off.classList.add('hm-off');
      check.appendChild(on);
      check.appendChild(off);
      right.appendChild(check);
      right.appendChild(el('div', 'harmony-list__divider--right'));

      row.appendChild(left);
      row.appendChild(right);
      groceryList.appendChild(row);
    });

    var total = items.length;
    listProgress.textContent = total > 0 ? '已买 ' + boughtCount + ' / ' + total : '';
  }

  /* ---------- 切换页面 ---------- */
  function setView(view) {
    state.view = view;
    screen.setAttribute('data-view', view);
    var isList = view === 'list';

    pagePick.hidden = isList;
    pageList.hidden = !isList;

    // 标题栏变体：选菜页 normal（只有标题），清单页 secondary（有返回键 + 副标题）
    titlebar.classList.toggle('harmony-titlebar--normal', !isList);
    titlebar.classList.toggle('harmony-titlebar--secondary', isList);
    btnBack.hidden = !isList;

    if (isList) {
      pageTitle.textContent = '采购清单';
      pageSubtitle.textContent = selectedDishes().length + ' 道菜 · 一人份';
      setPrimaryState('enabled');
      btnPrimaryText.textContent = '返回修改选菜';
    } else {
      pageTitle.textContent = '今天吃什么';
      pageSubtitle.textContent = '';
      renderPickMeta();
    }
    content.scrollTop = 0;
  }

  function setPrimaryState(s) {
    btnPrimary.setAttribute('data-state', s);
  }

  /* ---------- 动作 ---------- */
  function toggleDish(id) {
    state.selected[id] = !state.selected[id];
    var row = $('dish-' + id);
    row.setAttribute('aria-pressed', state.selected[id] ? 'true' : 'false');
    renderPickMeta();
  }

  function generate() {
    var dishes = selectedDishes();
    if (dishes.length === 0) {
      showToast('先选一道菜，再生成清单');
      return;
    }
    var next = mergeIngredients(dishes);
    var prev = {};
    state.lastGenerated.forEach(function (item) { prev[item.key] = item.amount; });
    // 已买规则：清单里没有的食材，勾选清掉；用量比上次多的，改回未买；其余保留
    var keys = {};
    var reset = [];
    next.forEach(function (item) {
      keys[item.key] = true;
      var before = prev[item.key];
      if (before === undefined || item.amount > before) {
        if (state.bought[item.key]) reset.push(item.name);
        delete state.bought[item.key];
      }
    });
    Object.keys(state.bought).forEach(function (k) {
      if (!keys[k]) delete state.bought[k];
    });
    state.lastGenerated = next;
    renderGrocery(next);
    showList();
    showToast(reset.length
      ? reset.join('、') + '用量增加，已改回未买'
      : '已按 ' + dishes.length + ' 道菜合并生成');
  }

  function backToPick() {
    setView('pick');
  }

  // 清单页只在生成后进入；万一状态被外部改乱，直接回到选菜页而不是显示空清单
  function showList() {
    if (state.lastGenerated.length === 0) {
      backToPick();
      return;
    }
    setView('list');
  }

  function toggleBought(key) {
    state.bought[key] = !state.bought[key];
    renderGrocery(state.lastGenerated);
  }

  /* ---------- 事件 ---------- */
  dishList.addEventListener('click', function (e) {
    var row = e.target.closest('[data-dish]');
    if (row) toggleDish(row.getAttribute('data-dish'));
  });

  groceryList.addEventListener('click', function (e) {
    var row = e.target.closest('[data-key]');
    if (row) toggleBought(row.getAttribute('data-key'));
  });

  btnPrimary.addEventListener('click', function () {
    if (state.view === 'pick') generate(); else backToPick();
  });

  btnBack.addEventListener('click', backToPick);

  // 按钮状态层：hover / pressed / focus
  function bindButtonStates(btn) {
    btn.addEventListener('pointerenter', function () {
      if (btn.getAttribute('data-state') === 'enabled') btn.setAttribute('data-state', 'hover');
    });
    btn.addEventListener('pointerleave', function () {
      var s = btn.getAttribute('data-state');
      if (s === 'hover' || s === 'pressed') btn.setAttribute('data-state', 'enabled');
    });
    btn.addEventListener('pointerdown', function () {
      if (btn.getAttribute('data-state') === 'enabled' || btn.getAttribute('data-state') === 'hover') {
        btn.setAttribute('data-state', 'pressed');
      }
    });
    btn.addEventListener('pointerup', function () {
      if (btn.getAttribute('data-state') === 'pressed') btn.setAttribute('data-state', 'hover');
    });
    btn.addEventListener('focus', function () {
      if (btn.matches(':focus-visible') && btn.getAttribute('data-state') !== 'disabled') {
        btn.setAttribute('data-state', 'focus');
      }
    });
    btn.addEventListener('blur', function () {
      if (btn.getAttribute('data-state') === 'focus') btn.setAttribute('data-state', 'enabled');
    });
  }
  bindButtonStates(btnPrimary);

  /* ---------- 主题：状态栏图标随深浅色切换 ---------- */
  function syncStatusbarTheme() {
    var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    statusbar.classList.toggle('harmony-statusbar-dark', dark);
    statusbar.classList.toggle('harmony-statusbar-light', !dark);
  }
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', syncStatusbarTheme);
    else if (mq.addListener) mq.addListener(syncStatusbarTheme);
  }

  /* ---------- 启动 ---------- */
  renderDishes();
  syncStatusbarTheme();
  setView('pick');
})();
