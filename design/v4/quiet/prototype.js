// V4.1 设计样例。评审板和单屏稿共用同一套视图，不读写 App 的记录。
(() => {
  'use strict';
  const query = new URLSearchParams(location.search);
  const board = document.querySelector('#review');
  const screens = [...document.querySelectorAll('[data-phone]')];
  const titles = {today:'今日', shopping:'采购'};
  const media = matchMedia('(prefers-color-scheme: dark)');
  const recipes = {
    tomato: {
      name:'番茄炒蛋', photo:'dish-tomato-egg.jpg', time:10, level:'新手',
      // 与第一轮对照板同一张示例清单；附加调味品仅供核单体验。
      items:[['小葱',1,'把'], ['鸡蛋',4,'个'], ['番茄',4,'个'], ['大蒜',2,'头'], ['生姜',1,'块'], ['食用油',1,'瓶'], ['盐',1,'包'], ['白糖',1,'包']],
      steps:['番茄切滚刀块，鸡蛋打散加一小撮盐。','热锅下油，倒入蛋液炒到刚凝固就盛出。','用余油下番茄炒软出汁，倒回鸡蛋翻匀。','加盐调味，出锅装盘。']
    },
    cabbage: {
      name:'手撕包菜', photo:'shredded-cabbage.jpg', time:20, level:'进阶',
      items:[['包菜',1,'颗'], ['五花肉',200,'克'], ['小米辣',2,'根'], ['蒜苗',0.5,'根'], ['姜',2,'片'], ['大蒜',2,'瓣'], ['食用油',60,'毫升'], ['料酒',5,'毫升'], ['生抽',5,'毫升'], ['香醋',5,'毫升'], ['鸡精',2,'克'], ['盐',5,'克']],
      steps:['包菜去硬芯撕开，用 2 克盐清洗后沥干。姜蒜、辣椒、蒜苗切好，五花肉切薄片。','锅中倒一半油，大火炒包菜 1 分钟，加入剩下的 3 克盐再炒，盛出。','加余油炒五花肉，加姜蒜和辣椒，炒香后放蒜苗。','倒回包菜，加香醋、生抽、料酒和鸡精，大火炒匀，肉熟透后盛出。']
    }
  };
  const scenes = ['list','half','bought','empty','long','dozen'];
  const tasks = ['整理冰箱','饭后散步','准备明天的早餐'];
  const requested = query.get('fixture') || query.get('state');
  let scene = scenes.includes(requested) ? requested : 'list';
  const sessions = new Map();
  let theme = ['dark','light'].includes(query.get('theme')) ? query.get('theme') : board ? 'light' : 'system';
  let page = document.body.dataset.page || 'today';
  let mode = 'pair';
  let size = ['360','390','420'].includes(query.get('width')) ? query.get('width') : '360';
  let timer;
  const icons = {
    today:'M5 5H19Q21 5 21 7V19Q21 21 19 21H5Q3 21 3 19V7Q3 5 5 5ZM8 3V7M16 3V7M3 10H21M9 15L11 17L15 13',
    recipes:'M12 6Q7 2 2 5V20Q7 17 12 21Q17 17 22 20V5Q17 2 12 6V21',
    shopping:'M4 8H20L21 19Q21 21 19 21H5Q3 21 3 19ZM8 10V7A4 4 0 0 1 16 7V10',
    stats:'M5 20V13M12 20V4M19 20V9',
    water:'M12 2C9 7 5.5 10.8 5.5 15a6.5 6.5 0 0 0 13 0C18.5 10.8 15 7 12 2ZM9 15q0 2 2 2.5',
    gear:'M10 3h4l.6 2.4 2 .9L19 5l2 3.5-1.8 1.7v3.6l1.8 1.7-2 3.5-2.4-1.3-2 .9L14 21h-4l-.6-2.4-2-.9L5 19l-2-3.5 1.8-1.7v-3.6L3 8.5 5 5l2.4 1.3 2-.9ZM15.2 12a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 1 1 6.4 0',
    right:'M9 5l7 7-7 7', down:'M5 9l7 7 7-7', tick:'m5 12 4.5 4.5L19 7', close:'M6 6l12 12M18 6 6 18',
    list:'M10 6h10M10 12h10M10 18h10M3 5l1.5 1.5L7 4M3 11l1.5 1.5L7 10M3 17l1.5 1.5L7 16'
  };
  const icon = name => `<svg class="ic ${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
  const circle = checked => `<span class="circle${checked ? ' checked' : ''}" aria-hidden="true">${checked ? icon('tick') : ''}</span>`;
  const meta = dish => `${dish.time} 分钟　·　${dish.level}　·　2 人份`;
  function sample(which) {
    const dishes = which === 'empty' ? [] : which === 'long' ? ['tomato','cabbage'] : which === 'dozen' ? ['cabbage'] : ['tomato'];
    // 长清单沿用 16 项、11 项已买的对照条件，同名常备调料只列一次。
    const items = dishes.flatMap(key => recipes[key].items.filter(([name]) =>
      dishes.length === 1 || key === 'tomato' || !['姜','大蒜','食用油','盐'].includes(name)));
    const missing = which === 'long' ? ['小葱','鸡蛋','五花肉','小米辣','蒜苗'] :
      which === 'dozen' ? ['包菜','五花肉','蒜苗'] : which === 'half' ? ['鸡蛋'] : which === 'bought' ? [] : ['小葱','鸡蛋'];
    return {dishes, items, bought:items.map(([name]) => !missing.includes(name)), expanded:which !== 'bought',
      meals:[true,true,false], drinks:[500,750], tasks:tasks.map(()=>false), reminder:'due',
      undo:null, step:0, cooking:false, finished:false};
  }
  function current() {
    if (!sessions.has(scene)) sessions.set(scene, sample(scene));
    return sessions.get(scene);
  }
  const pending = () => current().items.map((_,i) => i).filter(i => !current().bought[i]);
  const sumWater = () => current().drinks.reduce((a,b) => a+b,0);
  const dishName = () => current().dishes.map(key => recipes[key].name).join('、');
  const recipeSteps = () => current().dishes.flatMap(key => recipes[key].steps.map(text => ({dish:recipes[key], text})));
  const night = () => theme === 'dark' || (theme === 'system' && media.matches);
  const bars = () => `<div class="status" aria-hidden="true"><span>9:41</span><div>${['wifi','single-card','dual-card','battery'].map(id => `<img src="assets/statusbar-${id}-${night()?'dark':'light'}.png" alt="">`).join('')}</div></div>`;
  function rows(indices, bought = false) {
    const locked = current().cooking || current().finished;
    return indices.map(i => {
      const [name, qty, unit] = current().items[i];
      return `<button class="item${bought?' purchased':''}" role="checkbox" aria-checked="${bought}" aria-label="${name}，${bought?'已买':'待买'}，${qty} ${unit}" ${locked ? 'disabled' : `data-act="item:${i}"`}>
        ${circle(bought)}<span class="food">${name}</span><span class="quantity"><b>${qty}</b>${unit}</span></button>`;
    }).join('');
  }
  function today() {
    const s = current(), missing = pending(), dinner = recipes[s.dishes[0]], water = sumWater();
    const cards = dinner ? `<button class="hero" data-act="detail" aria-label="查看晚餐食谱：${dishName()}">
      <img class="cover" src="assets/${dinner.photo}" alt="">
      <span class="dish-line"><strong class="brush">${dinner.name}</strong><span class="seal">晚餐</span>${icon('right')}</span>
      <span class="meta">${s.dishes.length > 1 ? '另有手撕包菜　·　共 2 道　·　2 人份' : meta(dinner)}</span></button>
      <section class="summary"><button class="section-title" data-act="shopping"><strong>采购清单</strong><span class="link${missing.length?'':' success'}">${missing.length ? `还差 ${missing.length} 样` : '已买齐'}${icon('right')}</span></button>
      ${rows(missing.slice(0,2))}</section>` : `<section class="empty-dinner"><h2 class="brush">今晚吃什么？</h2><p>选好菜，食材会列在采购清单里。</p></section>`;
    const reminders = {due:'15:00 到点',later:'已延后至 15:10', skip:'本次已忽略',recorded:'本次已记录'};
    const taskCount = s.tasks.filter(done=>!done).length;
    return `<header class="page-head"><h1>今日</h1><span class="date">12月12日 周六</span>
      <button class="quick" data-act="water" aria-label="饮水加 250 毫升">${icon('water')}+250 mL</button>
      <button class="bare" aria-label="设置" data-act="settings">${icon('gear')}</button></header>
      <div class="scroll" tabindex="0" aria-label="今日安排">${cards}
      <section class="habits"><div class="section-title"><h2>连续自炊 3 天</h2><span class="meta">今天 ${s.meals.filter(Boolean).length} 餐</span></div>
        <div class="meals">${['早餐','午餐','晚餐'].map((label,i) => s.meals[i] ? `<span class="meal">${circle(true)}${label}<span class="sr">已记录</span></span>` : `<button class="meal" data-act="meal:${i}" aria-label="记录${label}自炊">${circle(false)}${label}</button>`).join('')}</div></section>
      <section class="reminders"><div class="section-title"><h2>今日待办</h2><span class="meta">${taskCount ? `还剩 ${taskCount} 项` : '全部完成'}</span></div>
        <div class="task-list">${tasks.map((name,i)=>`<button class="task" role="checkbox" aria-checked="${s.tasks[i]}" aria-label="${name}，${s.tasks[i]?'已完成':'未完成'}" data-act="task:${i}">${circle(s.tasks[i])}<span>${name}</span></button>`).join('')}</div>
        <div class="reminder">${icon('water')}喝水<span class="meta">${reminders[s.reminder]}</span></div>
        ${s.reminder==='due' ? `<div class="remind-actions"><button data-act="remind">记 250 mL</button><button data-act="later">稍后 10 分钟</button><button data-act="skip">忽略本次</button></div>`:''}</section>
      <section class="body"><button class="section-title" data-act="records"><strong>身体</strong><span class="link">记录 ${s.drinks.length+2} 条${icon('right')}</span></button>
      ${[['饮水',water, 'mL',water>=2000?'已达标':'目标 2 L'], ['睡眠',7,'小时','目标 8 小时'], ['运动',30,'分钟','已达标']].map(([name,value,unit,goal])=>`<div class="record"><span>${name}</span><span class="meta${goal==='已达标'?' success':''}">${goal}</span><span class="quantity"><b>${value}</b>${unit}</span></div>`).join('')}</section></div>`;
  }
  function shopping() {
    const s = current(), missing = pending(), count = s.items.length;
    const done = s.bought.map((_,i) => i).filter(i => s.bought[i]);
    if (!count) return `<header class="page-head"><h1>采购</h1></header><div class="scroll vacant">${icon('list')}<h2>还没有采购清单</h2><p>选一道晚餐，按份量列出要买的食材。</p></div>`;
    return `<header class="page-head"><h1>采购</h1><span class="progress-label">已买 <b>${done.length}</b> / ${count}</span></header>
      <div class="track" role="progressbar" aria-label="采购进度" aria-valuenow="${done.length}" aria-valuemin="0" aria-valuemax="${count}" aria-valuetext="已买 ${done.length} 项，共 ${count} 项"><span style="width:${100*done.length/count}%"></span></div>
      <div class="scroll" tabindex="0" aria-label="采购清单">
      <button class="source" data-act="detail"><img src="assets/${recipes[s.dishes[0]].photo}" alt=""><span><strong>${dishName()}</strong><small>今晚　·　2 人份</small></span>${icon('right')}</button>
      ${missing.length ? `<section class="waiting"><div class="section-title"><h2>待买 ${missing.length}</h2><button class="link" data-act="all">全部买齐</button></div>${rows(missing)}</section>` : `<h2 class="ready">${circle(true)}${s.finished?'晚餐已完成':s.cooking?`正在烹饪 · 第 ${s.step+1} 步`:'食材已备齐'}</h2>`}
      ${done.length ? `<section class="bought"><button class="section-title fold" data-act="fold" aria-expanded="${s.expanded}"><strong>已买 ${done.length} 项</strong><span class="link">${s.expanded?'收起':'展开'}${icon('down')}</span></button>
      ${s.expanded ? rows(done,true) : ''}</section>` : ''}</div>`;
  }
  const navLabels = {today:'今日', recipes:'食谱', shopping:'采购', stats:'统计'};
  function footer(view) {
    const s = current();
    const action = !s.items.length ? ['pick','去选菜'] : pending().length ? (view==='today' ? ['shopping','去采购'] : null) :
      s.finished ? ['detail','查看晚餐食谱'] : ['cook',s.cooking ? '继续烹饪' : '开始做'];
    return `<div class="feedback" role="status" hidden></div>
      ${action ? `<div class="foot-action"><button class="primary" data-act="${action[0]}">${action[1]}</button></div>`:''}
      <nav class="tabs" aria-label="主导航">${Object.entries(navLabels).map(([id,name])=>
        `<button data-act="${id}" ${id===view ? 'aria-current="page"':''}>${icon(id)}${name}</button>`).join('')}</nav><div class="system" aria-hidden="true"></div>`;
  }
  function undoBar() {
    clearTimeout(timer);
    const s = current();
    if (s.undo && s.undo.until <= Date.now()) s.undo = null;
    for (const screen of screens) {
      const bar = screen.querySelector('.feedback');
      const hadFocus = bar.contains(document.activeElement);
      bar.hidden = !s.undo;
      bar.innerHTML = s.undo ? `<span>${s.undo.label}</span><button data-act="undo">撤销</button>` : '';
      if (hadFocus && !screen.hidden) (bar.querySelector('button') || screen.querySelector('.tabs [aria-current]')).focus({preventScroll:true});
    }
    if (s.undo) timer = setTimeout(undoBar, Math.max(1,s.undo.until - Date.now()));
  }
  // 一次操作只保留被修改字段的旧值。折叠、翻页、切主题不重置撤销期限。
  function remember(label, fields, key) {
    const s = current();
    s.undo = {label, key, until:Date.now()+8000, before:Object.fromEntries(fields.map(k => [k, Array.isArray(s[k]) ? [...s[k]] : s[k]]))};
  }
  function render(resetScroll = false) {
    for (const screen of screens) {
      const view = board ? screen.dataset.phone : page;
      const y = resetScroll ? 0 : (screen.querySelector('.scroll')?.scrollTop || 0);
      screen.dataset.phone = view;
      screen.dataset.theme = night() ? 'dark':'light';
      screen.setAttribute('aria-label',titles[view]);
      screen.innerHTML = `${bars()}${view==='today' ? today() : shopping()}${footer(view)}`;
      screen.querySelector('.scroll').scrollTop = y;
    }
    if (board) syncBoard();
    else document.title = `${titles[page]} · 贪狼化忌`;
    undoBar();
  }
  function moveTo(target) {
    page = target;
    if (board) {
      if (mode !== 'pair') mode = target;
      syncBoard();
    } else render(true);
    const screen = screens.find(node=>node.dataset.phone===target);
    screen.querySelector('.scroll').scrollTop = 0;
    screen.querySelector('h1').tabIndex = -1;
    screen.querySelector('h1').focus({preventScroll:true});
    screen.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function refocus(screen, key) {
    const buttons = [...screen.querySelectorAll('button')];
    const button = buttons.find(b=>b.dataset.act===key) || screen.querySelector('.item:not(.purchased), .primary, .fold, .tabs [aria-current]');
    if (button) {
      button.focus({preventScroll:true});
      button.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet';
  dialog.setAttribute('aria-labelledby','sheet-title');
  document.body.append(dialog);
  let owner, panel;
  function sheet(screen, title, html) {
    owner = screen;
    dialog.dataset.theme = screen.dataset.theme;
    dialog.innerHTML = `<header><h2 id="sheet-title">${title}</h2><button class="bare" aria-label="关闭" data-act="close" autofocus>${icon('close')}</button></header>${html}`;
    const rect = screen.getBoundingClientRect();
    const width = Math.min(rect.width - 16, innerWidth - 24, 416);
    dialog.style.width = `${width}px`;
    dialog.style.left = `${Math.max(12, Math.min(innerWidth-width-12,rect.left+(rect.width-width)/2))}px`;
    dialog.style.bottom = `${Math.max(12,Math.min(innerHeight*.22,innerHeight-rect.bottom+12))}px`;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  const choice = key => `<button class="source" data-act="choose:${key}"><img src="assets/${recipes[key].photo}" alt=""><span><strong>${recipes[key].name}</strong><small>${meta(recipes[key])}</small></span>${icon('right')}</button>`;
  function openPanel(screen, action) {
    const s = current();
    panel = action;
    switch (action) {
      case 'pick':
        return sheet(screen,'今晚吃什么？',`<p>选一道菜，生成 2 人份清单。</p>${Object.keys(recipes).map(choice).join('')}`);
      case 'recipes':
        return openPanel(screen, s.items.length ? 'detail' : 'pick');
      case 'detail':
        return sheet(screen,'今晚的食谱', s.dishes.map(key => {
          const d = recipes[key];
          return `<article><img class="cover" alt="${d.name}" src="assets/${d.photo}"><h3 class="brush">${d.name}</h3><p>${meta(d)}</p><ol>${d.steps.map(step=>`<li>${step}</li>`).join('')}</ol></article>`;
        }).join(''));
      case 'cook': {
        const steps = recipeSteps(), step = steps[s.step];
        return sheet(screen,step.dish.name,`<p>第 ${s.step+1} 步 / 共 ${steps.length} 步</p><p class="instruction">${step.text}</p>
          <div class="step-actions">${s.step ? '<button data-act="prev">上一步</button>' : ''}<button class="primary" data-act="next">${s.step===steps.length-1?'完成晚餐':'下一步'}</button></div>`);
      }
      case 'settings':
        return sheet(screen,'外观', ['light','dark','system'].map((id,i)=>`<button class="option" aria-pressed="${id===theme}" data-act="theme:${id}">${['浅色','深色','跟随系统'][i]}${circle(id===theme)}</button>`).join(''));
      case 'stats':
      case 'records':
        return sheet(screen, action==='records' ? '今日记录' : '今日统计',`<p>自炊 ${s.meals.filter(Boolean).length} 餐　·　饮水 ${sumWater()} mL</p>${[...s.drinks.map(amount=>['饮水',amount+' mL']),['睡眠','7 小时'],['运动','30 分钟']].map(([name,value])=>`<div class="option">${name}<b>${value}</b></div>`).join('')}`);
    }
  }
  function operate(screen, key) {
    const s = current();
    const [action, value] = key.split(':');
    const i = Number(value);
    let focus = key, top = false;
    switch (action) {
      case 'today': case 'shopping': return moveTo(action);
      case 'close': return dialog.close();
      case 'task':
        remember(`${s.tasks[i]?'已取消':'已完成'}：${tasks[i]}`, ['tasks'], key);
        s.tasks[i] = !s.tasks[i];
        break;
      case 'cook':
        if (s.finished || !s.items.length || pending().length) return;
        s.cooking = true;
        s.undo = null;
        undoBar();
        return openPanel(screen,'cook');
      case 'theme':
        theme = value;
        dialog.close();
        focus = 'settings';
        break;
      case 'choose': {
        const chosen = sample(value === 'tomato' ? 'list' : 'dozen');
        // 新建的清单从 0 开始，不能继承演示中已经买过的食材。
        Object.assign(s, {dishes:chosen.dishes, items:chosen.items, bought:chosen.bought.fill(false), expanded:true, undo:null});
        dialog.close();
        top = true;
        focus = 'item:0';
        break;
      }
      case 'item': case 'all': {
        if (s.cooking || s.finished) return;
        const indices = action==='all' ? pending() : [i];
        const marking = action==='all' || !s.bought[i];
        const label = action==='all' ? `已买齐 ${s.items.length} 项` : `${marking?'已买':'改回待买'}：${s.items[i][0]}`;
        remember(label, ['bought'],key);
        for (const index of indices) s.bought[index] = marking;
        const remaining = pending();
        focus = !remaining.length ? 'cook' : marking ? 'item:'+(remaining.find(index=>index>i) ?? remaining[0]) : 'item:'+i;
        if (action==='all' || !remaining.length) top = true;
        break;
      }
      case 'fold': s.expanded = !s.expanded; break;
      case 'undo': {
        if (!s.undo || s.undo.until <= Date.now()) return undoBar();
        focus = s.undo.key;
        Object.assign(s,s.undo.before);
        s.undo = null;
        break;
      }
      case 'meal':
        remember('已记录晚餐自炊',['meals'],key);
        s.meals[i] = true;
        focus = 'undo';
        break;
      case 'water': case 'remind':
        remember(`已记 250 mL，今天共 ${sumWater()+250} mL`, ['drinks','reminder'],key);
        s.drinks.push(250);
        if (s.reminder==='due' || s.reminder==='later') s.reminder = 'recorded';
        if (action==='remind') focus='undo';
        break;
      case 'skip': case 'later':
        remember(action==='later'?'提醒已延后 10 分钟':'已忽略本次提醒',['reminder'],key);
        s.reminder = action;
        focus = 'undo';
        break;
      case 'next': case 'prev': {
        if (action==='next' && s.step===recipeSteps().length-1) {
          remember('晚餐已完成',['meals','finished','cooking','step'],'cook');
          s.finished = true;
          s.cooking = false;
          s.meals[2] = true;
          dialog.close();
          focus = 'undo';
        } else {
          s.step += action==='next' ? 1 : -1;
          openPanel(screen,'cook');
          dialog.querySelector('.instruction').tabIndex = -1;
          dialog.querySelector('.instruction').focus();
          return;
        }
        break;
      }
      default: return openPanel(screen,action);
    }
    const keyboard = document.activeElement?.matches(':focus-visible');
    render(top);
    if (keyboard) refocus(screen,focus);
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-act]');
    if (button) operate(button.closest('.phone') || owner, button.dataset.act);
  });
  // 关闭烹饪步骤时更新两屏，包括按 Esc 退出的情况。
  dialog.addEventListener('close', () => {
    const key = panel;
    panel = null;
    if (key==='cook' && current().finished) return;
    if (key !== 'cook') return;
    render();
    refocus(owner,key);
  });

  // 评审工具和手机界面分离，同一场景的两屏始终引用同一份状态。
  function syncBoard() {
    board.style.setProperty('--width',`${size}px`);
    board.style.setProperty('--height',`${Math.round(Number(size)*13/6)}px`);
    board.dataset.mode = mode;
    board.dataset.dark = String(night());
    for (const screen of screens) screen.parentElement.hidden = mode!=='pair' && screen.dataset.phone!==mode;
    for (const button of board.querySelectorAll('button[data-mode]')) button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
    board.querySelector('#sample').value = scene;
    board.querySelector('#width').value = size;
    const themeButton = board.querySelector('#night');
    themeButton.setAttribute('aria-pressed',String(night()));
    themeButton.querySelector('span').textContent = night() ? '浅色' : '深色';
    const s = current(), left = pending().length;
    board.querySelector('#live').textContent = s.items.length ? `${dishName()} · 已买 ${s.items.length-left} / ${s.items.length}` : '未选菜 · 暂无清单';
    board.querySelector('#tip').textContent = !s.items.length ? '点「去选菜」，看看第一张清单是怎么生成的。' :
      s.finished ? '晚餐已完成，今日的晚餐打卡也已更新。' :
      s.cooking ? '点「继续烹饪」回到刚才那一步。清单仍能展开核对。' :
      !left ? '开做前，点已买行可改回待买。点「开始做」查看烹饪步骤。' :
      s.items.length > 8 ? '试试用一只手核对数量。滚动时，已买进度留在顶部。' :
      `勾选${s.items[pending()[0]][0]}，再到另一页撤销。两屏共用同一张清单。`;
    // 单独打开时传递一份当前样例快照，不共享可写存储。
    const params = new URLSearchParams({fixture:scene, theme:night()?'dark':'light', width:size,
      dishes:s.dishes.join(','), bought:s.bought.map(Number).join(''), expanded:Number(s.expanded),
      dinner:Number(s.meals[2]), tasks:s.tasks.map(Number).join(''), reminder:s.reminder, cups:s.drinks.length-2,
      phase:s.finished?'done':s.cooking?'cook':'list', step:s.step});
    for (const screen of screens) {
      screen.parentElement.querySelector('.caption a').href = `${screen.dataset.phone}.html?${params}`;
    }
  }
  if (board) {
    board.addEventListener('click', event => {
      const b = event.target.closest('button');
      if (!b || b.dataset.act) return;
      if (b.dataset.mode) { mode = b.dataset.mode; syncBoard(); }
      if (b.id==='night') { theme = night() ? 'light' : 'dark'; render(); }
      if (b.id==='reset') { sessions.delete(scene); render(true); }
      if (b.id==='bottom') {
        if (mode==='shopping') { mode='today'; syncBoard(); }
        const scroll = screens[0].querySelector('.scroll');
        scroll.scrollTop = scroll.scrollHeight;
        screens[0].scrollIntoView({block:'nearest'});
      }
    });
    board.querySelector('#sample').onchange = event => { scene = event.target.value; render(true); };
    board.querySelector('#width').onchange = event => { size = event.target.value; syncBoard(); };
    // 仅在支持批注的本机评审器内提供入口。打开编辑器不代表提交。
    window.claude?.use('comments').then(comments => {
      if (!comments) return;
      for (const button of board.querySelectorAll('[data-comment]')) {
        button.hidden = false;
        button.onclick = () => comments.openComposer({element:button.closest('article')});
      }
    }).catch(() => {});
  }
  if (!board && query.has('bought')) {
    const s = current();
    if (scene==='empty' && ['tomato','cabbage'].includes(query.get('dishes'))) {
      const chosen = sample(query.get('dishes')==='tomato' ? 'list' : 'dozen');
      Object.assign(s,{dishes:chosen.dishes,items:chosen.items,bought:chosen.bought.fill(false)});
    }
    const mask = query.get('bought');
    if (/^[01]+$/.test(mask) && mask.length===s.items.length) s.bought = [...mask].map(ch=>ch==='1');
    s.expanded = query.get('expanded')==='1';
    s.meals[2] = query.get('dinner')==='1';
    if (/^[01]{3}$/.test(query.get('tasks'))) s.tasks = [...query.get('tasks')].map(ch=>ch==='1');
    if (['due','recorded','later','skip'].includes(query.get('reminder'))) s.reminder = query.get('reminder');
    const cups = Number(query.get('cups'));
    if (Number.isInteger(cups) && cups>0 && cups<=100) s.drinks.push(...Array(cups).fill(250));
    if (s.items.length && !pending().length) {
      s.cooking = query.get('phase')==='cook';
      s.finished = query.get('phase')==='done';
      const step = Number(query.get('step'));
      if (Number.isInteger(step) && step>=0 && step<recipeSteps().length) s.step = step;
    }
    screens[0].style.maxWidth = size+'px';
  }
  media.addEventListener('change',()=>{ if (theme==='system') render(); });
  render();
  if (query.get('scroll')==='bottom') {
    const scroll = screens[0].querySelector('.scroll');
    scroll.scrollTop = scroll.scrollHeight;
  }
})();
