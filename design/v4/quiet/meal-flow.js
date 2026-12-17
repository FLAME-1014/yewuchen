// V4.1 设计交互。每部预览手机独立保存样例，不读写真实 App 数据。
(() => {
  'use strict';
  const recipes = window.V41_RECIPES;
  const board = document.querySelector('#meal-review');
  const phones = [...document.querySelectorAll('[data-flow]')];
  const params = new URLSearchParams(location.search);
  const widths = ['360', '390', '420'];
  const scenes = ['default', 'detail', 'plan', 'pantry', 'empty', 'offline', 'error'];
  const media = matchMedia('(prefers-color-scheme: dark)');
  const today = '2026-12-12';
  const storageKey = 'v41-recipe-cooking-v1';
  const memories = new Map();
  const undoTimers = new Map();
  let scene = scenes.includes(params.get('scene')) ? params.get('scene') : 'default';
  let theme = ['dark', 'light'].includes(params.get('theme')) ? params.get('theme') : board ? 'light' : 'system';
  let width = widths.includes(params.get('width')) ? params.get('width') : '390';
  let mode = 'pair';
  const paths = {
    back: 'm15 5-7 7 7 7', right: 'm9 5 7 7-7 7', down: 'm5 9 7 7 7-7', close: 'm6 6 12 12M18 6 6 18',
    search: 'M20.5 20.5 16 16M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
    bookmark: 'M6 3h12v18l-6-4-6 4Z', tick: 'm5 12 4.5 4.5L19 7', plus: 'M5 12h14M12 5v14', minus: 'M5 12h14',
    pantry: 'M4 5h16v16H4ZM8 2v6m8-6v6M8 12h3m3 0h3m-9 4h3',
    today: 'M5 5h14v16H5ZM8 3v4m8-4v4M5 10h14m-10 5 2 2 4-4',
    recipes: 'M12 6Q7 2 2 5v15q5-3 10 1 5-4 10-1V5q-5-3-10 1v15',
    shopping: 'M4 8h16l1 11q0 2-2 2H5q-2 0-2-2ZM8 10V7a4 4 0 0 1 8 0v3',
    stats: 'M5 20v-7m7 7V4m7 16V9', refresh: 'M4 4v6h6M4.5 9.5A8 8 0 1 1 5 16',
    clock: 'M12 8v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0'
  };
  const icon = name => `<svg class="ic ${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const circle = done => `<span class="circle${done ? ' checked' : ''}" aria-hidden="true">${done ? icon('tick') : ''}</span>`;
  const recipe = id => recipes.find(row => row.id === id);
  const activeRecipes = recipes.filter(row => !row.legacy);
  const allNames = row => [...new Set(row.ingredients.map(item => item.name).concat(row.extraIngredientNames || []))];
  const level = row => ({easy:'新手', medium:'进阶', hard:'挑战'}[row.difficulty]);
  const meta = row => `约 ${row.timeMinutes} 分钟 · ${level(row)}`;
  const dark = () => theme === 'dark' || (theme === 'system' && media.matches);
  const number = value => Number(value.toFixed(2)).toString();
  const button = (action, label, className = '', attrs = '') => `<button data-action="${action}" class="${className}" ${attrs}>${label}</button>`;
  const primary = (action, label, attrs = '') => button(action, label, 'primary', attrs);
  const system = '<div class="system" aria-hidden="true"></div>';
  function makeItems(selections) {
    const combined = new Map();
    for (const selection of selections) {
      const row = recipe(selection.id);
      for (const item of row.ingredients) {
        const key = `${item.name}:${item.unit}`;
        const quantity = item.quantity * selection.servings / row.servings;
        if (combined.has(key)) combined.get(key).quantity += quantity;
        else combined.set(key, {key, name:item.name, unit:item.unit, quantity});
      }
    }
    return [...combined.values()];
  }
  function mealFor(selections, step = 0) {
    const items = makeItems(selections);
    return {selections, items, bought:items.map(item => item.key), day:today, phase:'cook', step};
  }
  function initial(kind) {
    const state = {view:'browse', returnView:'browse', query:'', filter:'all', favorites:['shredded-cabbage'],
      pantry:[], limit:0, detail:'shredded-cabbage', servings:2, selections:[], day:today,
      meal:null, network:'ready', notice:'', noticeError:false, undo:null, finishedCount:0};
    if (kind === 'cooking') {
      state.meal = mealFor([{id:'tomato-egg', servings:2}], 1);
      state.view = 'cook';
    } else if (scene === 'detail') state.view = 'detail';
    else if (scene === 'plan') {
      state.view = 'plan';
      state.selections = [{id:'shredded-cabbage', servings:2}, {id:'spinach-egg', servings:1}];
    } else if (scene === 'pantry') {
      state.view = 'pantry';
      state.pantry = ['鸡蛋', '水', '盐'];
    } else if (scene === 'empty') { state.favorites = []; state.filter = 'favorites'; }
    else if (scene === 'offline') state.network = 'offline';
    else if (scene === 'error') state.network = 'error';
    return state;
  }
  function restore() {
    let saved = {};
    try { saved = JSON.parse(sessionStorage.getItem(storageKey) || '{}'); } catch { /* 样例存储不可用时使用初始状态。 */ }
    for (const phone of phones) {
      const key = phone.dataset.flow;
      const state = saved[scene]?.[key] || initial(key);
      memories.set(phone, state);
    }
    if (!board && params.has('snapshot')) {
      try {
        const state = JSON.parse(params.get('snapshot'));
        if (typeof state.view === 'string' && Array.isArray(state.selections) && Array.isArray(state.favorites)) {
          memories.set(phones[0], state);
        }
      } catch { /* 损坏快照回到默认样例。 */ }
      const cleanUrl = new URL(location.href);
      cleanUrl.searchParams.delete('snapshot');
      try { history.replaceState(null, '', cleanUrl); } catch { /* 沙箱预览可能禁止修改地址。 */ }
    }
  }
  function save() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || '{}');
      saved[scene] = {...saved[scene], ...Object.fromEntries(phones.map(phone => [phone.dataset.flow, memories.get(phone)]))};
      sessionStorage.setItem(storageKey, JSON.stringify(saved));
    } catch { /* 部分文件预览禁用存储，当前页仍可操作。 */ }
    if (board) {
      for (const phone of phones) {
        const search = new URLSearchParams({scene, theme:dark() ? 'dark' : 'light', width, snapshot:JSON.stringify(memories.get(phone))});
        board.querySelector(`[data-open="${phone.dataset.flow}"]`).href = `${phone.dataset.flow}.html?${search}`;
      }
    }
  }
  function bars() {
    return `<div class="status" aria-hidden="true"><span>9:41</span><div>${['wifi','single-card','dual-card','battery'].map(name => `<img alt="" src="assets/statusbar-${name}-${dark() ? 'dark' : 'light'}.png">`).join('')}</div></div>`;
  }
  function header(title, action = 'back', right = '') {
    return `<header class="page-head">${button(action, icon('back'), 'back', 'aria-label="返回"')}<span class="heading">${title}</span>${right}</header>`;
  }
  function navigation(current) {
    return `<nav class="tabs" aria-label="主导航">${Object.entries({today:'今日', recipes:'食谱', shopping:'采购', stats:'统计'}).map(([key, name]) =>
      button(`nav:${key}`, icon(key) + name, '', key === current ? 'aria-current="page"' : '')).join('')}</nav>${system}`;
  }
  const content = (html, label) => `<div class="scroll" tabindex="0" aria-label="${label}">${html}</div>`;
  const selectionTray = state => state.meal?.phase === 'cook' ? `<div class="tray">${primary('resume', '继续烹饪')}</div>` : state.selections.length ? `<div class="tray">${primary('plan', `<span>安排这餐</span><small>已选 ${state.selections.length} 道${icon('right')}</small>`)}</div>` : '';
  function portion(id, servings) {
    return `<div class="stepper" role="group" aria-label="${recipe(id).name}份数">${button(`portion:${id}:-1`, icon('minus'), '', `aria-label="减少${recipe(id).name}份数" ${servings <= 1 ? 'disabled' : ''}`)}<span>${servings} 人份</span>${button(`portion:${id}:1`, icon('plus'), '', `aria-label="增加${recipe(id).name}份数" ${servings >= 12 ? 'disabled' : ''}`)}</div>`;
  }
  function ingredientRows(row, servings) {
    return row.ingredients.map(item => `<div class="ingredient"><span>${item.name}</span><span class="quantity"><b>${number(item.quantity * servings / row.servings)}</b>${item.unit}</span></div>`).join('');
  }
  function notes(row) {
    return row.ingredientNotes?.length ? `<div class="note">${row.ingredientNotes.map(escape).join('<br>')}</div>` : '';
  }
  function visible(state) {
    const text = state.query.trim().toLowerCase();
    const rows = state.filter === 'favorites' ? recipes.filter(row => state.favorites.includes(row.id)) : activeRecipes;
    return rows.filter(row => (!text || row.name.toLowerCase().includes(text) || allNames(row).some(name => name.includes(text))) &&
      (state.filter !== 'quick' || row.timeMinutes <= 15) && (state.filter !== 'easy' || row.difficulty === 'easy'))
      .sort((a, b) => a.timeMinutes - b.timeMinutes);
  }
  function recipeRow(row, state, match = '') {
    const selected = state.selections.some(item => item.id === row.id);
    return button(`detail:${row.id}`, `<img src="assets/${row.photo}" alt=""><span class="row-copy"><strong>${row.name}</strong><small>${meta(row)}${row.legacy ? ' · 历史收藏' : ''}${selected ? ' · 已选' : ''}</small>${match ? `<small class="match">${match}</small>` : ''}</span>${icon('right')}`, 'recipe-row');
  }
  function emptyState(title, text, action = 'clear', label = '清除筛选', glyph = 'search') {
    return `<div class="state">${icon(glyph)}<h2>${title}</h2><p>${text}</p>${action ? button(action, label, 'text-button') : ''}</div>`;
  }
  function browse(state) {
    const rows = visible(state);
    const showFeature = !state.query && state.filter === 'all' && state.network !== 'loading' && state.network !== 'error';
    const featured = recipe('shredded-cabbage');
    const filters = [['all','全部'], ['quick','15 分钟内'], ['easy','新手'], ['favorites','收藏']];
    let body = `<div class="search-field">${icon('search')}<input data-input="query" type="search" value="${escape(state.query)}" placeholder="搜菜名、食材" aria-label="搜索菜名或食材">${state.query ? button('clear-query', icon('close'), '', 'aria-label="清除搜索"') : ''}</div>
      <div class="filters" role="group" aria-label="筛选食谱">${filters.map(([key, label]) => button(`filter:${key}`, label, '', `aria-pressed="${state.filter === key}"`)).join('')}</div>
      ${button('pantry', `${icon('pantry')}用手边食材找菜${icon('right')}`, 'pantry-entry')}`;
    if (state.meal?.phase === 'cook') body += button('resume', `<span><strong>继续做${recipe(state.meal.selections[0].id).name}</strong><small>已做到第 ${state.meal.step + 1} 步，接着来</small></span>${icon('right')}`, 'resume');
    if (state.network === 'loading') body += '<div role="status" aria-label="正在读取菜谱"><div class="skeleton"></div><div class="skeleton"></div><p class="meta">正在读取菜谱…</p></div>';
    else if (state.network === 'error') body += emptyState('菜谱暂时没读到', '请重新读取，已选的菜会保留。', 'retry', '重新读取', 'refresh');
    else {
      if (state.network === 'offline') body += `<div class="catalog-note" role="status">已离线，使用本机已存菜谱${button('retry', '重试', '')}</div>`;
      if (showFeature) body += button(`detail:${featured.id}`, `<img class="cover" src="assets/${featured.photo}" alt=""><span class="dish-line"><strong class="brush">${featured.name}</strong><span class="seal">晚餐</span>${icon('right')}</span><span class="meta">${meta(featured)} · 原方 ${featured.servings} 人份</span>`, 'featured');
      const listed = rows.filter(row => !showFeature || row.id !== featured.id);
      if (!rows.length) body += emptyState(state.filter === 'favorites' && !state.query ? '还没收藏食谱' : '没有找到这道菜', state.filter === 'favorites' && !state.query ? '在菜谱详情点收藏，喜欢的做法留在这里。' : '试试其他菜名或食材，也可以清除筛选。', 'clear', state.filter === 'favorites' ? '看看全部食谱' : '清除筛选', state.filter === 'favorites' ? 'bookmark' : 'search');
      else body += `<div class="section-title"><h2>${showFeature ? '再看看这些' : '找到的食谱'}</h2><span class="meta">${listed.length} 道</span></div>${listed.map(row => recipeRow(row, state)).join('')}`;
      if (rows.length && state.network !== 'offline') body += '<p class="catalog-note">已存本机 · 用时为估计值</p>';
    }
    return `<header class="page-head"><h1>食谱</h1><span class="meta">${state.network === 'error' ? '' : `${rows.length} 道`}</span></header>${content(body, '食谱列表')}${selectionTray(state)}${navigation('recipes')}`;
  }
  function detail(state) {
    const row = recipe(state.detail);
    const selected = state.selections.some(item => item.id === row.id);
    const locked = state.meal?.phase === 'cook';
    const favorite = state.favorites.includes(row.id);
    const main = `<img class="cover detail-cover" src="assets/${row.photo}" alt="${row.name}">
      <h1 class="brush detail-title">${row.name}</h1><p class="meta">${meta(row)} · ${row.category}</p>
      ${row.legacy ? '<p class="legacy-note">本餐保存的历史配方，可继续查看做法。</p>' : ''}
      <section class="portion"><div class="portion-head"><h2>食材用量</h2>${locked ? `<span class="meta">${state.servings} 人份</span>` : portion(row.id, state.servings)}</div><p>原方 ${row.servings} 人份${state.servings !== row.servings ? ` · 按 ${state.servings} 人份换算清单` : ''}</p></section>
      ${ingredientRows(row, state.servings)}${notes(row)}
      <div class="section-title"><h2>做法</h2><span class="meta">${row.steps.length} 步</span></div>
      <ol class="method">${row.steps.map(step => `<li>${escape(step)}</li>`).join('')}</ol>
      <div class="source-note"><p>${escape(row.source)}</p>${row.sourceUrl ? `<a href="${row.sourceUrl}" target="_blank" rel="noopener">查看原方${icon('right')}</a>` : ''}</div>`;
    const action = locked ? primary('resume', '继续这餐') : row.legacy ? primary('back', '返回这餐') : primary(selected ? 'plan' : 'add', selected ? '查看这餐' : '加入这餐');
    return `${header('菜谱', 'back', button('favorite', icon('bookmark'), 'bookmark', `aria-label="${favorite ? '取消收藏' : '收藏'}${row.name}" aria-pressed="${favorite}"`))}${content(main, '菜谱详情')}<div class="primary-row">${selected && !locked ? button('remove-detail', '移出这餐', 'secondary') : ''}${action}</div>${system}`;
  }
  function plan(state) {
    let main = '<h1 class="flow-title">安排这餐</h1><p class="meta">每道菜的份数可以分别调整。</p>';
    if (!state.selections.length) main += emptyState('这餐还没选菜', '先挑一道想吃的，再列采购清单。', 'browse', '去选菜', 'recipes');
    else {
      main += state.selections.map(item => `<div class="plan-row"><div class="plan-name"><strong>${recipe(item.id).name}</strong>${button(`remove:${item.id}`, '移出这餐', 'text-button')}</div>${portion(item.id, item.servings)}</div>`).join('');
      main += `<label class="date-field">安排日期<input data-input="day" type="date" value="${state.day}" min="${today}" aria-label="安排日期"></label>
      ${button('browse', `${icon('plus')}再加一道`, 'pantry-entry')}
      <p class="check-summary">${state.selections.length} 道菜 · ${makeItems(state.selections).length} 项食材<br>相同名称与单位合并，按各自份数计算。</p>`;
    }
    return `${header('食谱', 'browse')}${content(main, '本餐安排')}<div class="primary-row">${primary('generate', '生成采购清单', !state.selections.length ? 'disabled' : '')}</div>${system}`;
  }
  function pantry(state, matches = false) {
    let main = '';
    if (matches) {
      const rows = activeRecipes.map(row => ({row, matched:allNames(row).filter(name => state.pantry.includes(name)), missing:allNames(row).filter(name => !state.pantry.includes(name))}))
        .filter(item => (!state.limit || item.row.timeMinutes <= state.limit) && (!state.pantry.length || item.matched.length))
        .sort((a, b) => (state.pantry.length ? a.missing.length - b.missing.length : 0) || a.row.timeMinutes - b.row.timeMinutes);
      main = `<p class="note">${state.pantry.length ? state.pantry.join('、') : '未限定食材'} · ${state.limit ? `${state.limit} 分钟内` : '不限用时'}</p><div class="section-title"><h2>匹配食谱</h2><span class="meta">${rows.length} 道</span></div>`;
      main += rows.length ? rows.map(item => recipeRow(item.row, state, !state.pantry.length ? '查看所需食材' : item.missing.length ? `还缺 ${item.missing.length} 种 · ${escape(item.missing.slice(0, 3).join('、'))}${item.missing.length > 3 ? '等' : ''}` : '食材已齐')).join('') : emptyState('暂时没有合适的菜', '放宽用时，或再选几种手边的食材。', 'pantry', '调整条件');
    } else {
      const commonNames = ['鸡蛋','番茄','洋葱','菠菜','包菜','五花肉','挂面','盐','食用油','水','大蒜','生抽'];
      const moreNames = [...new Set(activeRecipes.flatMap(allNames))].filter(name => !commonNames.includes(name));
      main = `<h1 class="flow-title">手边有什么？</h1><p class="meta">选已有食材，看看还差什么。</p><div class="chips" role="group" aria-label="已有食材">${commonNames.map(name => button(`ingredient:${name}`, name, 'chip', `aria-pressed="${state.pantry.includes(name)}"`)).join('')}</div>
        <details><summary class="text-button">其他食材</summary><div class="chips">${moreNames.map(name => button(`ingredient:${name}`, name, 'chip', `aria-pressed="${state.pantry.includes(name)}"`)).join('')}</div></details>
        <h2>可用时间</h2><div class="chips" role="group" aria-label="可用时间">${[0, 10, 15].map(limit => button(`limit:${limit}`, limit ? `${limit} 分钟内` : '不限', 'chip', `aria-pressed="${state.limit === limit}"`)).join('')}</div>`;
    }
    return `${header(matches ? '手边食材' : '食谱', matches ? 'pantry' : 'browse')}${content(main, matches ? '匹配结果' : '食材选择')}<div class="primary-row">${primary(matches ? 'pantry' : 'matches', matches ? '调整食材与用时' : '查看匹配食谱')}</div>${system}`;
  }
  function shopping(state) {
    if (!state.meal) return `${header('采购', 'browse')}${content(emptyState('还没有采购清单', '从菜谱详情选好这餐，再生成清单。', 'browse', '去选菜', 'shopping'), '空清单')}${navigation('shopping')}`;
    const meal = state.meal;
    const done = meal.bought.length;
    const locked = meal.phase !== 'list';
    const pending = meal.items.filter(item => !meal.bought.includes(item.key));
    const bought = meal.items.filter(item => meal.bought.includes(item.key));
    const itemRow = (item, purchased) => button(`check:${item.key}`, `${circle(purchased)}<span class="food">${item.name}</span><span class="quantity"><b>${number(item.quantity)}</b>${item.unit}</span>`, `item${purchased ? ' purchased' : ''}`, `role="checkbox" aria-checked="${purchased}" aria-label="${item.name}，${purchased ? '已买' : '待买'}，${number(item.quantity)} ${item.unit}" ${locked ? 'disabled' : ''}`);
    let main = `<p class="check-summary">${meal.selections.map(item => `${recipe(item.id).name} ${item.servings} 人份`).join('<br>')}<br>${meal.day === today ? '今晚' : meal.day}</p>`;
    const originalNotes = meal.selections.filter(item => recipe(item.id).ingredientNotes?.length);
    if (originalNotes.length) main += `<details class="cooking-ingredients"><summary>原方范围与可选食材${icon('down')}</summary>${originalNotes.map(item => `<h2>${recipe(item.id).name} · 原方 ${recipe(item.id).servings} 人份</h2>${notes(recipe(item.id))}`).join('')}</details>`;
    if (pending.length) main += `<div class="section-title"><h2>待买 ${pending.length}</h2>${button('buy-all', '全部买齐', 'link')}</div>${pending.map(item => itemRow(item, false)).join('')}`;
    else main += `<h2 class="ready">${circle(true)}${meal.phase === 'cook' ? '烹饪中，清单可核对' : meal.phase === 'done' ? '这餐已完成' : '食材已备齐'}</h2>`;
    if (bought.length) main += `<details class="cooking-ingredients"><summary>已买 ${done} 项${icon('down')}</summary>${bought.map(item => itemRow(item, true)).join('')}</details>`;
    if (meal.phase === 'list') main += button('edit-plan', '调整选菜与份数', 'text-button');
    if (state.undo && state.undo.until > Date.now()) main += `<div class="check-summary" role="status">采购状态已更新${button('undo', '撤销', 'text-button')}</div>`;
    const future = meal.day > today;
    const cta = meal.phase === 'cook' ? primary('resume', '继续烹饪') : meal.phase === 'done' ? primary('done', '查看本餐记录') : !pending.length ? primary('start', future ? '安排日期未到' : '开始做', future ? 'disabled' : '') : '';
    return `<header class="page-head"><h1>采购</h1><span class="progress-label">已买 <b>${done}</b> / ${meal.items.length}</span></header><div class="track" role="progressbar" aria-label="采购进度" aria-valuenow="${done}" aria-valuemax="${meal.items.length}" aria-valuemin="0"><span style="width:${done / meal.items.length * 100}%"></span></div>${content(main, '采购清单')}${cta ? `<div class="primary-row">${cta}</div>` : ''}${navigation('shopping')}`;
  }
  function steps(meal) {
    return meal.selections.flatMap((selection, dishIndex) => recipe(selection.id).steps.map((text, index) => ({text, index, dishIndex, row:recipe(selection.id), servings:selection.servings})));
  }
  function cook(state) {
    const meal = state.meal;
    const all = steps(meal);
    const step = all[meal.step];
    const next = all[meal.step + 1];
    const count = meal.selections.length;
    const main = `<section class="cooking-meta"><h1 class="brush">${step.row.name}</h1><p>${count > 1 ? `第 ${step.dishIndex + 1} 道 / 共 ${count} 道 · ` : ''}${step.servings} 人份${step.row.legacy ? ' · 本餐保存的配方' : ''}</p></section>
      <div class="step-meter"><span>当前步骤 <b>${step.index + 1}</b> / ${step.row.steps.length}</span>${count > 1 ? `<span class="meta">整餐 ${meal.step + 1} / ${all.length}</span>` : ''}</div>
      <div class="step-progress" aria-label="本菜第 ${step.index + 1} 步，共 ${step.row.steps.length} 步">${step.row.steps.map((_, i) => `<span class="${i <= step.index ? 'visited' : ''}"></span>`).join('')}</div>
      ${step.servings !== step.row.servings && /\d/.test(step.text) ? `<p class="scaled-note">做法为原方 ${step.row.servings} 人份，当前 ${step.servings} 人份的用量见配料。</p>` : ''}
      <p class="instruction" tabindex="-1">${escape(step.text)}</p>
      ${next ? `<div class="next-preview"><strong>${next.row.id !== step.row.id ? `接着做 · ${next.row.name}` : '下一步'}</strong><p>${escape(next.text)}</p></div>` : '<div class="next-preview"><strong>最后一步</strong><p>做好后点「完成这餐」，记下本次自炊。</p></div>'}
      <details class="cooking-ingredients"><summary>查看本菜配料${icon('down')}</summary>${ingredientRows(step.row, step.servings)}${notes(step.row)}${step.servings !== step.row.servings ? `<p class="note">清单已按 ${step.servings} 人份换算，做法保留原方文字。具体用量请结合配料核对。</p>` : ''}</details>`;
    return `${header('烹饪中', 'pause', button('shopping', '核对清单', 'right-action'))}${content(main, '当前烹饪步骤')}<p class="save-caption">已记住进度，可返回后继续</p><div class="step-footer">${button('prev', '上一步', '', meal.step === 0 ? 'disabled' : '')}${primary('next', next ? next.row.id !== step.row.id ? '继续下一道' : '完成这步' : '完成这餐')}</div>${system}`;
  }
  function paused(state) {
    const meal = state.meal;
    const step = steps(meal)[meal.step];
    return `<header class="page-head"><h1>这餐</h1></header>${content(`<div class="today-preview"><p class="meta">${meal.day === today ? '今晚' : meal.day} · ${meal.selections.length} 道菜</p><img class="cover detail-cover" src="assets/${step.row.photo}" alt="${step.row.name}"><h1 class="brush detail-title">${step.row.name}</h1><p class="meta">已做到第 ${step.index + 1} 步 / 共 ${step.row.steps.length} 步</p><p class="locked-note">食材已经备齐，回来时接着这一部分做。</p>${button('shopping', `${icon('shopping')}核对已买清单${icon('right')}`, 'pantry-entry')}</div>`, '烹饪进度')}<div class="primary-row">${primary('resume', '继续烹饪')}</div>${navigation('today')}`;
  }
  function done(state) {
    const meal = state.meal;
    const main = `<section class="complete">${circle(true)}<h1>这餐做好了</h1><p>${meal.day === today ? '今日' : meal.day}晚餐 · 自炊已记录</p><img src="assets/${recipe(meal.selections[0].id).photo}" alt="${recipe(meal.selections[0].id).name}">${meal.selections.map(item => `<p class="done-dish">${recipe(item.id).name} · ${item.servings} 人份</p>`).join('')}<p class="note">完成 ${meal.selections.length} 道菜，本餐记录 1 次。</p></section>`;
    return `${header('本餐记录', 'today')}${content(main, '完成本餐')}<div class="primary-row">${primary('today', '回到今日')}</div>${system}`;
  }
  function todayView(state) {
    const doneMeal = state.meal?.phase === 'done';
    const main = `<div class="today-preview"><p class="meta">12 月 12 日 周六</p><h2>今晚这一餐</h2>${state.meal ? button(doneMeal ? 'done' : state.meal.phase === 'cook' ? 'resume' : 'shopping', `<img src="assets/${recipe(state.meal.selections[0].id).photo}" alt=""><span class="row-copy"><strong>${recipe(state.meal.selections[0].id).name}</strong><small>${doneMeal ? '已完成 · 自炊 1 餐' : state.meal.phase === 'cook' ? '烹饪中，可继续' : '采购清单已生成'}</small></span>${icon('right')}`, 'recipe-row') : '<p class="locked-note">还没选菜，去食谱挑一道。</p>'}</div>`;
    return `<header class="page-head"><h1>今日</h1></header>${content(main, '本餐今日摘要')}<div class="primary-row">${primary('browse', '去食谱看看')}</div>${navigation('today')}`;
  }
  const views = {browse, detail, plan, pantry, matches:state => pantry(state, true), shopping, cook, paused, done, today:todayView,
    stats:state => `<header class="page-head"><h1>本餐记录</h1></header>${content(`<div class="state"><h2>本次自炊 ${state.finishedCount} 餐</h2><p>${state.finishedCount ? '已完成记录可在今日查看。' : '完成整餐后记入自炊记录。'}</p></div>`, '本餐记录')}${navigation('stats')}`};
  function render(phone, resetScroll = false, focusAction = '') {
    const state = memories.get(phone);
    clearTimeout(undoTimers.get(phone));
    if (state.undo && state.undo.until <= Date.now()) state.undo = null;
    const scroller = phone.querySelector('.scroll');
    const scrollTop = resetScroll ? 0 : scroller?.scrollTop || 0;
    const active = document.activeElement;
    const inputKey = phone.contains(active) ? active?.dataset.input : '';
    const start = inputKey === 'query' ? active.selectionStart : null;
    const end = inputKey === 'query' ? active.selectionEnd : null;
    phone.dataset.theme = dark() ? 'dark' : 'light';
    phone.innerHTML = bars() + (views[state.view] || browse)(state);
    phone.querySelector('.scroll').scrollTop = scrollTop;
    if (state.notice) {
      const note = document.createElement('p');
      note.className = `notice${state.noticeError ? ' error' : ''}`;
      note.setAttribute('role', state.noticeError ? 'alert' : 'status');
      note.textContent = state.notice;
      phone.insertBefore(note, phone.querySelector('.primary-row, .step-footer, .tray, .tabs, .system'));
    }
    if (inputKey) {
      const input = phone.querySelector(`[data-input="${inputKey}"]`);
      input?.focus({preventScroll:true});
      if (inputKey === 'query') input?.setSelectionRange(start, end);
    } else if (focusAction) {
      const target = [...phone.querySelectorAll('button[data-action]')].find(item => item.dataset.action === focusAction);
      if (target) { target.focus({preventScroll:true}); target.scrollIntoView({block:'nearest'}); }
    }
    save();
    if (state.undo) undoTimers.set(phone, setTimeout(() => render(phone), Math.max(1, state.undo.until - Date.now())));
  }
  function navigate(phone, view) {
    const state = memories.get(phone);
    state.notice = '';
    state.noticeError = false;
    state.view = view;
    render(phone, true);
    const title = phone.querySelector('h1, .heading');
    if (title) { title.tabIndex = -1; title.focus({preventScroll:true}); }
  }
  function operate(phone, actionKey, keyboard) {
    const state = memories.get(phone);
    const [action, id, delta] = actionKey.split(':');
    state.notice = '';
    state.noticeError = false;
    switch (action) {
      case 'detail':
        state.returnView = state.view;
        state.detail = id;
        state.servings = state.selections.find(item => item.id === id)?.servings || state.meal?.selections.find(item => item.id === id)?.servings || recipe(id).servings;
        return navigate(phone, 'detail');
      case 'back': return navigate(phone, state.returnView === 'matches' ? 'matches' : state.meal?.phase === 'cook' ? 'paused' : 'browse');
      case 'favorite':
        state.favorites = state.favorites.includes(state.detail) ? state.favorites.filter(key => key !== state.detail) : state.favorites.concat(state.detail);
        state.notice = state.favorites.includes(state.detail) ? '已收藏这道菜' : '已取消收藏';
        break;
      case 'filter': state.filter = id; break;
      case 'clear': state.filter = 'all'; state.query = ''; break;
      case 'clear-query': state.query = ''; break;
      case 'plan':
        return navigate(phone, state.meal?.phase === 'cook' ? 'paused' : 'plan');
      case 'pantry': case 'matches': case 'browse': case 'shopping': case 'done': case 'today':
        return navigate(phone, action);
      case 'nav':
        if (id === 'today' && state.meal?.phase === 'cook') return navigate(phone, 'paused');
        return navigate(phone, id === 'recipes' ? 'browse' : id);
      case 'ingredient':
        state.pantry = state.pantry.includes(id) ? state.pantry.filter(name => name !== id) : state.pantry.concat(id);
        break;
      case 'limit': state.limit = Number(id); break;
      case 'portion': {
        const selection = state.selections.find(item => item.id === id);
        const value = state.view === 'detail' ? state.servings : selection?.servings;
        const next = Math.max(1, Math.min(12, value + Number(delta)));
        if (state.view === 'detail') state.servings = next;
        if (selection) selection.servings = next;
        break;
      }
      case 'add':
        if (!recipe(state.detail).legacy && !state.selections.some(item => item.id === state.detail)) state.selections.push({id:state.detail, servings:state.servings});
        return navigate(phone, 'plan');
      case 'remove': state.selections = state.selections.filter(item => item.id !== id); break;
      case 'remove-detail': state.selections = state.selections.filter(item => item.id !== state.detail); break;
      case 'edit-plan':
        if (state.meal?.phase !== 'list') return;
        state.selections = structuredClone(state.meal.selections);
        state.day = state.meal.day;
        return navigate(phone, 'plan');
      case 'generate': {
        if (state.meal?.phase === 'cook') return navigate(phone, 'paused');
        if (!state.selections.length) return;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(state.day) || state.day < today) {
          state.notice = '请选择今天或之后的安排日期。';
          state.noticeError = true;
          break;
        }
        const selections = structuredClone(state.selections);
        const items = makeItems(selections);
        const old = state.meal?.phase === 'list' ? state.meal : null;
        // 用量增加或单位变化时恢复待买，同名同单位且用量未增保留勾选。
        const bought = old ? items.filter(item => old.bought.includes(item.key) && old.items.some(previous => previous.key === item.key && previous.quantity >= item.quantity)).map(item => item.key) : [];
        state.meal = {selections, items, bought, day:state.day, phase:'list', step:0};
        state.undo = null;
        return navigate(phone, 'shopping');
      }
      case 'check': case 'buy-all': {
        if (state.meal?.phase !== 'list') return;
        state.undo = {bought:state.meal.bought.slice(), until:Date.now() + 8000};
        const key = actionKey.slice('check:'.length);
        state.meal.bought = action === 'buy-all' ? state.meal.items.map(item => item.key) : state.meal.bought.includes(key) ? state.meal.bought.filter(value => value !== key) : state.meal.bought.concat(key);
        break;
      }
      case 'undo':
        if (state.meal?.phase === 'list' && state.undo?.until > Date.now()) state.meal.bought = state.undo.bought.slice();
        state.undo = null;
        break;
      case 'start':
        if (!state.meal || state.meal.phase !== 'list' || state.meal.day > today || state.meal.bought.length !== state.meal.items.length) return;
        state.meal.phase = 'cook';
        state.undo = null;
        return navigate(phone, 'cook');
      case 'resume': return navigate(phone, 'cook');
      case 'pause': return navigate(phone, 'paused');
      case 'prev':
        if (state.meal.step > 0) state.meal.step--;
        return navigate(phone, 'cook');
      case 'next':
        if (state.meal.phase !== 'cook') return;
        if (state.meal.step < steps(state.meal).length - 1) {
          state.meal.step++;
          return navigate(phone, 'cook');
        }
        state.meal.phase = 'done';
        state.finishedCount++;
        state.selections = [];
        state.day = today;
        return navigate(phone, 'done');
      case 'retry':
        state.network = 'loading';
        render(phone);
        setTimeout(() => {
          state.network = 'ready';
          state.notice = '已重新读取本机菜谱';
          render(phone);
        }, 450);
        return;
    }
    render(phone, ['filter', 'clear', 'clear-query'].includes(action), keyboard ? actionKey : '');
  }
  for (const phone of phones) {
    phone.addEventListener('click', event => {
      const target = event.target.closest('button[data-action]');
      if (target) operate(phone, target.dataset.action, event.detail === 0);
    });
    phone.addEventListener('input', event => {
      const key = event.target.dataset.input;
      if (!key) return;
      memories.get(phone)[key] = event.target.value;
      if (key === 'query' && !event.isComposing) render(phone, true);
      else save();
    });
    phone.addEventListener('compositionend', event => {
      if (event.target.dataset.input !== 'query') return;
      memories.get(phone).query = event.target.value;
      render(phone, true);
    });
  }
  function layout() {
    if (!board) { phones[0].style.maxWidth = `${width}px`; return; }
    board.style.setProperty('--width', `${width}px`);
    board.style.setProperty('--height', `${Math.round(Number(width) * 844 / 390)}px`);
    board.dataset.dark = String(dark());
    for (const phone of phones) phone.parentElement.hidden = mode !== 'pair' && phone.dataset.flow !== mode;
    for (const control of board.querySelectorAll('[data-mode]')) control.setAttribute('aria-pressed', String(control.dataset.mode === mode));
    board.querySelector('#flow-scene').value = scene;
    board.querySelector('#flow-width').value = width;
    board.querySelector('#flow-theme').textContent = dark() ? '浅色' : '深色';
    board.querySelector('#flow-theme').setAttribute('aria-pressed', String(dark()));
    const currentUrl = new URL(location.href);
    currentUrl.searchParams.set('scene', scene);
    currentUrl.searchParams.set('theme', dark() ? 'dark' : 'light');
    currentUrl.searchParams.set('width', width);
    try { history.replaceState(null, '', currentUrl); } catch { /* 文件或沙箱预览仍保留当前页状态。 */ }
    save();
  }
  restore();
  layout();
  for (const phone of phones) render(phone);
  if (board) {
    board.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target || target.dataset.action) return;
      if (target.dataset.mode) { mode = target.dataset.mode; layout(); }
      if (target.id === 'flow-theme') {
        theme = dark() ? 'light' : 'dark';
        for (const phone of phones) render(phone);
        layout();
      }
      if (target.id === 'flow-reset') {
        for (const phone of phones) { memories.set(phone, initial(phone.dataset.flow)); render(phone, true); }
      }
    });
    board.querySelector('#flow-scene').addEventListener('change', event => {
      scene = event.target.value;
      for (const phone of phones) { memories.set(phone, initial(phone.dataset.flow)); render(phone, true); }
      layout();
    });
    board.querySelector('#flow-width').addEventListener('change', event => { width = event.target.value; layout(); });
    window.claude?.use('comments').then(comments => {
      if (!comments) return;
      for (const control of board.querySelectorAll('[data-comment]')) {
        control.hidden = false;
        control.onclick = () => comments.openComposer({element:control.closest('article')});
      }
    }).catch(() => {});
  }
  media.addEventListener('change', () => {
    if (theme === 'system') { for (const phone of phones) render(phone); layout(); }
  });
})();
