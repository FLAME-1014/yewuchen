// V4.1 统计与健康记录的交互样例，仅保存到当前浏览器标签页。
(() => {
  'use strict';
  const board = document.querySelector('#records-review');
  const phones = [...document.querySelectorAll('[data-record]')];
  const query = new URLSearchParams(location.search);
  const media = matchMedia('(prefers-color-scheme: dark)');
  const today = '2026-12-12';
  const storeKey = 'v41-records-review-v1';
  const scenes = ['week','month','empty','water','sleep','sport','edit','error'];
  let scene = scenes.includes(query.get('scene')) ? query.get('scene') : 'week';
  let theme = ['light','dark'].includes(query.get('theme')) ? query.get('theme') : board ? 'light' : 'system';
  let width = ['360','390','420'].includes(query.get('width')) ? query.get('width') : '390';
  let mode = 'pair';
  let timer;
  const paths = {
    back:'m15 5-7 7 7 7', right:'m9 5 7 7-7 7', plus:'M5 12h14M12 5v14',
    today:'M5 5h14v16H5ZM8 3v4m8-4v4M5 10h14m-10 5 2 2 4-4',
    recipes:'M12 6Q7 2 2 5v15q5-3 10 1 5-4 10-1V5q-5-3-10 1v15',
    shopping:'M4 8h16l1 11q0 2-2 2H5q-2 0-2-2ZM8 10V7a4 4 0 0 1 8 0v3',
    stats:'M5 20v-7m7 7V4m7 16V9', water:'M12 2C9 7 5.5 11 5.5 15a6.5 6.5 0 0 0 13 0c0-4-3.5-8-6.5-13ZM9 15q0 2 2 2.5'
  };
  const icon = name => `<svg class="ic ${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const button = (action, label, classes = '', attrs = '') => `<button data-action="${action}" class="${classes}" ${attrs}>${label}</button>`;
  const dark = () => theme === 'dark' || theme === 'system' && media.matches;
  const system = '<div class="system" aria-hidden="true"></div>';
  const date = day => new Date(`${day}T12:00:00Z`);
  const dayKey = value => value.toISOString().slice(0, 10);
  const validDay = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(date(day).getTime()) && dayKey(date(day)) === day;
  const shift = (day, days) => { const result = date(day); result.setUTCDate(result.getUTCDate() + days); return dayKey(result); };
  const shortDate = day => `${Number(day.slice(5,7))} 月 ${Number(day.slice(8))} 日`;
  const weekday = day => ['日','一','二','三','四','五','六'][date(day).getUTCDay()];
  const duration = minutes => `${Math.floor(minutes / 60)} 小时${minutes % 60 ? ` ${minutes % 60} 分` : ''}`;
  const kinds = {water:'饮水',sleep:'睡眠',sport:'运动',meals:'自炊'};
  function initial() {
    const entries = [];
    const waters = [1750,2000,1500,2250,1800,1250];
    const sleeps = [440,480,420,450,470,420];
    for (let index = 0; index < 6; index++) {
      const day = `2026-12-${String(index + 7).padStart(2, '0')}`;
      entries.push({id:`water-${index}`,kind:'water',day,amount:waters[index] - 250,label:'',start:'',end:'',source:''});
      entries.push({id:`cup-${index}`,kind:'water',day,amount:250,label:'',start:'',end:'',source:''});
      entries.push({id:`sleep-${index}`,kind:'sleep',day,amount:sleeps[index],label:'',start:index === 5 ? '00:00' : '23:00',end:index === 5 ? '07:00' : `${String(Math.floor((sleeps[index] - 60) / 60)).padStart(2,'0')}:${String(sleeps[index] % 60).padStart(2,'0')}`,source:index === 5 ? '系统健康' : ''});
      if ([0,2,4,5].includes(index)) entries.push({id:`sport-${index}`,kind:'sport',day,amount:30,label:'步行',start:'',end:'',source:''});
    }
    const meals = [1,2,0,1,1,1].map((count,index) => ({day:shift('2026-12-07',index),count}));
    return {entries,meals,anchor:today,day:today,period:scene === 'month' ? 'month' : 'week',metric:'meals',
      views:{stats:'stats',records:'history'},draft:null,formOwner:'records',error:'',deleteConfirm:false,
      undo:null,notice:'',failNext:scene === 'error'};
  }
  let state = initial();
  let restored = false;
  try { const stored = JSON.parse(sessionStorage.getItem(storeKey) || '{}'); if (stored[scene]) { state = stored[scene]; restored = true; } } catch { /* 禁用存储时样例仍可操作。 */ }
  if (query.has('snapshot')) {
    try {
      const saved = JSON.parse(query.get('snapshot'));
      if (Array.isArray(saved.entries) && Array.isArray(saved.meals) && saved.views) { state = saved; restored = true; }
    } catch { /* 损坏的快照回到当前场景。 */ }
  }
  function save() {
    try {
      const stored = JSON.parse(sessionStorage.getItem(storeKey) || '{}');
      stored[scene] = state;
      sessionStorage.setItem(storeKey, JSON.stringify(stored));
    } catch { /* 沙箱可能禁用 sessionStorage。 */ }
    const address = new URL(location.href);
    address.searchParams.delete('snapshot');
    address.searchParams.set('scene',scene);
    address.searchParams.set('theme',dark() ? 'dark' : 'light');
    address.searchParams.set('width',width);
    try { history.replaceState(null,'',address); } catch { /* 沙箱预览仍保留内存状态。 */ }
    if (board) {
      for (const phone of phones) {
        const search = new URLSearchParams({scene,theme:dark() ? 'dark' : 'light',width,snapshot:JSON.stringify(state)});
        board.querySelector(`[data-open="${phone.dataset.record}"]`).href = `${phone.dataset.record}.html?${search}`;
      }
    }
  }
  function entries(day = state.day) { return state.entries.filter(row => row.day === day); }
  function total(kind, day) { return entries(day).filter(row => row.kind === kind).reduce((sum,row) => sum + row.amount,0); }
  function value(kind, day) { return kind === 'meals' ? state.meals.filter(row => row.day === day).reduce((sum,row) => sum + row.count,0) : total(kind, day); }
  function rangeDays() {
    if (state.period === 'week') {
      const monday = shift(state.anchor, -((date(state.anchor).getUTCDay() + 6) % 7));
      return Array.from({length:7},(_,index) => shift(monday,index));
    }
    const first = `${state.anchor.slice(0,7)}-01`;
    const count = new Date(Date.UTC(Number(first.slice(0,4)),Number(first.slice(5,7)),0)).getUTCDate();
    return Array.from({length:count},(_,index) => shift(first,index));
  }
  function summary(kind) {
    const days = rangeDays().filter(day => day <= today);
    const recorded = days.filter(day => kind === 'meals' ? value(kind,day) > 0 : entries(day).some(row => row.kind === kind));
    const sum = days.reduce((amount,day) => amount + value(kind,day),0);
    if (kind === 'water') return {amount:recorded.length ? (sum / recorded.length / 1000).toFixed(2).replace(/0$/,'').replace(/\.0$/,'') : '—',unit:'L',label:'有记录日均',detail:`饮水记录 ${recorded.length} 天`,sum};
    if (kind === 'sleep') return {amount:recorded.length ? duration(Math.round(sum / recorded.length)) : '—',unit:'',label:'有记录日均',detail:`睡眠记录 ${recorded.length} 天`,sum};
    return {amount:recorded.length ? String(sum) : '—',unit:kind === 'sport' ? '分钟' : '餐',label:'期间累计',detail:kind === 'meals' ? `自炊 ${recorded.length} 天` : `运动记录 ${recorded.length} 天`,sum};
  }
  function bars() {
    return `<div class="status" aria-hidden="true"><span>9:41</span><div>${['wifi','single-card','dual-card','battery'].map(name => `<img alt="" src="assets/statusbar-${name}-${dark() ? 'dark' : 'light'}.png">`).join('')}</div></div>`;
  }
  const content = (html, label) => `<div class="scroll" tabindex="0" aria-label="${label}">${html}</div>`;
  const footer = (action, label) => `<div class="form-footer">${button(action,label,'primary')}</div>`;
  function navigation(view) {
    const destinations = {today:'today.html',recipes:'recipes.html',shopping:'shopping.html'};
    return `<nav class="tabs" aria-label="主导航">${[['today','今日'],['recipes','食谱'],['shopping','采购'],['stats','统计']].map(([key,label]) => destinations[key] ? `<a href="${destinations[key]}">${icon(key)}${label}</a>` : button(`nav:${key}`,icon(key)+label,'',key === view ? 'aria-current="page"' : '')).join('')}</nav>${system}`;
  }
  function weekChart() {
    const days = rangeDays();
    const maximum = Math.max(1,...days.filter(day => day <= today).map(day => value(state.metric,day)));
    return `<div class="chart" role="group" aria-label="按天查看${kinds[state.metric]}">${days.map(day => {
      const amount = value(state.metric,day);
      const text = day > today ? '未到' : state.metric === 'water' ? `${(amount / 1000).toFixed(1)}` : state.metric === 'sleep' ? amount ? (amount/60).toFixed(1) : '—' : String(amount);
      return button(`day:${day}`,`<small class="value">${text}</small><span class="bar-well"><span class="bar${amount ? '' : ' empty'}" style="--bar-height:${amount ? Math.max(4,Math.round(amount / maximum * 86)) : 3}px"></span></span><small>${day === today ? '今天' : `周${weekday(day)}`}</small>`,'',`${day > today ? 'disabled' : ''} ${day === state.day ? 'aria-current="date"' : ''} aria-label="${shortDate(day)}，${day > today ? '日期未到' : `${kinds[state.metric]}${text}，查看记录`}"`);
    }).join('')}</div>`;
  }
  function monthChart() {
    const days = rangeDays();
    const max = Math.max(1,...days.filter(day => day <= today).map(day => value(state.metric,day)));
    const offset = (date(days[0]).getUTCDay()+6)%7;
    return `<div class="month-days" role="group" aria-label="按日期查看记录">${['一','二','三','四','五','六','日'].map(name => `<span class="weekday">${name}</span>`).join('')}${'<span></span>'.repeat(offset)}${days.map(day => {
      const amount = value(state.metric,day);
      const text = day > today ? '' : state.metric === 'water' ? amount ? `${(amount/1000).toFixed(1)} L` : '' : state.metric === 'sleep' ? amount ? `${(amount/60).toFixed(1)} h` : '' : amount ? `${amount}${state.metric === 'meals' ? '餐' : '分'}` : '';
      return button(`day:${day}`,`<span>${Number(day.slice(8))}</span><span class="day-dot${amount ? ' recorded' : ''}" aria-hidden="true"></span>`,'',`data-level="${amount ? amount/max > .65 ? 2 : 1 : 0}" ${day > today ? 'disabled' : ''} ${day === state.day ? 'aria-current="date"' : ''} aria-label="${shortDate(day)}，${day > today ? '日期未到' : text || '暂无记录'}"`);
    }).join('')}</div>`;
  }
  function stats() {
    const days = rangeDays();
    const last = days[days.length-1] > today ? today : days[days.length-1];
    const metric = summary(state.metric);
    const title = state.period === 'month' ? `${state.anchor.slice(0,4)} 年 ${Number(state.anchor.slice(5,7))} 月` : `${shortDate(days[0])} — ${shortDate(days[6])}`;
    const nextAllowed = state.period === 'month' ? state.anchor.slice(0,7) < today.slice(0,7) : days[6] < today;
    const main = `<div class="range">${button('range:-1',icon('back'),'','aria-label="上一期间"')}<strong>${title}</strong>${button('range:1',icon('right'),'',`aria-label="下一期间" ${nextAllowed ? '' : 'disabled'}`)}</div>
      <div class="metric-tabs" role="group" aria-label="统计指标">${['meals','water','sleep','sport'].map(kind => button(`metric:${kind}`,kinds[kind],'',`aria-pressed="${state.metric === kind}"`)).join('')}</div>
      <section class="overview"><div class="total-line"><b>${metric.amount}</b><span>${metric.unit}</span><span class="label">${metric.label}</span></div><p class="sample-detail">${metric.detail} · 截至 ${shortDate(last)}</p></section>
      ${state.period === 'week' ? weekChart() : monthChart()}
      <p class="chart-caption">${state.metric === 'water' ? '图中单位为 L，未记饮水的日期不计入日均。' : state.metric === 'sleep' ? '图中单位为小时，跨夜睡眠归起床日，未记录日不计入日均。' : state.metric === 'sport' ? '图中单位为分钟，期间多条运动按实际分钟累计。' : '按完成的整餐计数，同一餐中的多道菜记为一餐。'} 点日期查看明细。</p>
      ${['water','sleep','sport'].filter(kind => kind !== state.metric).map(kind => {
        const fact = summary(kind);
        return button(`metric:${kind}`,`<span><strong>${kinds[kind]}</strong><small>${fact.label} · ${fact.detail}</small></span><span class="metric-value">${fact.amount}<span class="unit">${fact.unit}</span></span>${icon('right')}`,'metric-row');
      }).join('')}
      <div class="daily-heading"><h2>逐日记录</h2><span class="meta">${state.period === 'month' ? '本月最近 7 天' : '本周'}</span></div>
      ${days.filter(day => day <= today).slice(-7).reverse().map(day => button(`day:${day}`,`<span>${shortDate(day)} 周${weekday(day)}</span><span class="meta">${entries(day).length || value('meals',day) ? `${entries(day).length} 条 · 自炊 ${value('meals',day)} 餐` : '未记录'}</span>${icon('right')}`,'day-line')).join('')}`;
    return `<header class="page-head"><h1>统计</h1><div class="period-switch" role="group" aria-label="统计周期">${['week','month'].map((period,index) => button(`period:${period}`,['周','月'][index],'',`aria-pressed="${state.period === period}"`)).join('')}</div></header>${content(main,'统计图表与明细')}${navigation('stats')}`;
  }
  function recordSummary(row) {
    if (row.kind === 'sleep') return `${row.start > row.end ? '前一晚 ' : ''}${row.start} — ${row.end}`;
    return row.kind === 'sport' ? row.label : '记一杯水';
  }
  function historyView() {
    const rows = entries();
    const sumWater = total('water',state.day);
    const sumSleep = total('sleep',state.day);
    const sumSport = total('sport',state.day);
    const dayControl = `<div class="date-control">${button('date:-1',icon('back'),'','aria-label="前一天"')}<label><span class="sr">记录日期</span><input data-field="historyDay" type="date" value="${state.day}" max="${today}" aria-label="记录日期"></label>${button('date:1',icon('right'),'',`aria-label="后一天" ${state.day >= today ? 'disabled' : ''}`)}</div>`;
    const facts = `<div class="day-facts"><div><span class="label">饮水</span><strong>${sumWater || '—'}</strong><small>mL</small></div><div><span class="label">睡眠</span><strong>${sumSleep ? (sumSleep/60).toFixed(1) : '—'}</strong><small>小时</small></div><div><span class="label">运动</span><strong>${sumSport || '—'}</strong><small>分钟</small></div></div>`;
    const main = dayControl + facts + `<div class="daily-heading"><h2>${shortDate(state.day)} 周${weekday(state.day)}</h2><span class="meta">${rows.length} 条记录</span></div>` +
      rows.map(row => button(`edit:${row.id}`,`<span class="record-copy"><strong>${kinds[row.kind]}${row.kind === 'sport' ? ` · ${escape(row.label)}` : ''}</strong><small>${escape(recordSummary(row))}${row.source ? ` · ${escape(row.source)}` : ' · 手动记录'}</small></span><span class="amount">${row.kind === 'sleep' ? Math.floor(row.amount / 60) : row.amount}<small>${row.kind === 'sleep' ? `小时${row.amount % 60 ? `${row.amount % 60}分` : ''}` : row.kind === 'water' ? 'mL' : '分钟'}</small></span>${icon('right')}`,'record-row')).join('') +
      (value('meals',state.day) ? `<div class="meal-record">自炊 ${value('meals',state.day)} 餐<span>餐食完成后记录，可从今日查看餐食。</span></div>` : '') +
      (!rows.length && !value('meals',state.day) ? '<div class="empty-state"><h2>这天还没有记录</h2><p>记下喝水、睡眠或运动，<br>以后可以回来看。</p></div>' : '') +
      button('show-stats',`查看这周的统计${icon('right')}`,'metric-stats-link');
    return `<header class="page-head">${button('show-stats',icon('back'),'back','aria-label="返回统计"')}<h1>日常记录</h1></header>${content(main,'按日查看与编辑记录')}<div class="action-menu">${button('quick-water',`${icon('water')}记 250 mL`,'quick-water')}<div class="other-actions">${button('new:water','自定饮水量')}${button('new:sleep','记睡眠')}${button('new:sport','记运动')}</div></div>${system}`;
  }
  function sleepMinutes(draft) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.end)) return 0;
    const start = Number(draft.start.slice(0,2))*60+Number(draft.start.slice(3));
    const end = Number(draft.end.slice(0,2))*60+Number(draft.end.slice(3));
    return end > start ? end-start : end < start ? end-start+1440 : 0;
  }
  function formPreview() {
    const draft = state.draft;
    if (!validDay(draft.day) || draft.day > today) return '<b>请选择有效日期</b>可以记录今天或之前的日期。';
    if (draft.kind === 'sleep') {
      const minutes = sleepMinutes(draft);
      const old = state.entries.find(row => row.id === draft.id);
      const retained = old && old.start === draft.start && old.end === draft.end && old.day === draft.day;
      return `<b>${minutes ? duration(retained ? old.amount : minutes) : '请核对起止时间'}</b>${draft.start > draft.end ? `入睡时间为 ${shortDate(shift(draft.day,-1))}，` : ''}记入 ${shortDate(draft.day)} 的睡眠。`;
    }
    if (!Number.isSafeInteger(Number(draft.amount)) || Number(draft.amount) <= 0) return '<b>请输入大于 0 的整数</b>填写后会显示这次保存的当日合计。';
    const prior = state.entries.find(row => row.id === draft.id && row.day === draft.day && row.kind === draft.kind);
    const other = total(draft.kind,draft.day) - (prior?.amount || 0);
    return `<b>${draft.kind === 'water' ? '当日合计' : '当日运动'} ${other + (Number(draft.amount) || 0)} ${draft.kind === 'water' ? 'mL' : '分钟'}</b>${draft.kind === 'water' ? '这次只增加当前填写的饮水量。' : '同一天的其他运动记录会一并保留。'}`;
  }
  function form() {
    const draft = state.draft;
    const editing = Boolean(draft.id);
    const amountField = `<label class="field"><span>${draft.kind === 'water' ? '这一杯' : '时长'}</span><span class="input-unit"><input data-field="amount" type="number" inputmode="numeric" min="1" step="1" value="${escape(draft.amount)}" aria-label="${draft.kind === 'water' ? '饮水量' : '运动时长'}"><span>${draft.kind === 'water' ? 'mL' : '分钟'}</span></span></label>`;
    let main = `<div class="entry-body"><label class="field"><span>${draft.kind === 'sleep' ? '起床日期' : '记录日期'}</span><input data-field="day" type="date" max="${today}" value="${draft.day}" aria-label="${draft.kind === 'sleep' ? '起床日期' : '记录日期'}"></label>`;
    if (draft.kind === 'sleep') main += `<div class="clock-fields"><label class="field"><span>入睡时间</span><input data-field="start" type="time" value="${draft.start}" aria-label="入睡时间"></label><label class="field"><span>起床时间</span><input data-field="end" type="time" value="${draft.end}" aria-label="起床时间"></label></div><p class="form-note">起床日保存这次睡眠。起床时间早于入睡时间时，入睡归前一晚。</p>`;
    else {
      if (draft.kind === 'sport') main += `<label class="field"><span>运动类型</span><input data-field="label" type="text" maxlength="40" value="${escape(draft.label)}" placeholder="例如步行、拉伸" aria-label="运动类型"></label>`;
      main += amountField;
      if (draft.kind === 'water') main += `<div class="preset-row" role="group" aria-label="常用杯量">${[150,250,350].map(amount => button(`preset:${amount}`,`${amount} mL`,'',`aria-pressed="${Number(draft.amount) === amount}"`)).join('')}</div>`;
    }
    main += `<div class="preview-result" aria-live="polite">${formPreview()}</div>`;
    if (draft.source) main += `<p class="source-line">来源 ${escape(draft.source)}。保存后保留来源标识${draft.kind === 'sleep' ? '，日期和时间不变时保留原有分钟数' : ''}。</p>`;
    if (state.deleteConfirm) main += `<section class="delete-confirm"><h2>删除这条${kinds[draft.kind]}记录？</h2><p>保存到本机的这一条会移除，可以在 8 秒内撤销。</p><div class="buttons">${button('cancel-delete','保留记录')}${button('delete','删除记录','danger')}</div></section>`;
    else if (editing) main += button('confirm-delete','删除这条记录','delete-button');
    main += '</div>';
    return `<header class="page-head">${button('cancel',icon('back'),'back','aria-label="返回记录"')}<h1>${editing ? '编辑' : '记'}${kinds[draft.kind]}</h1></header>${content(main,'记录表单')}${state.deleteConfirm ? '' : footer('save',editing ? '保存修改' : '保存记录')}${system}`;
  }
  function makeDraft(kind, row) {
    return row ? {...row,amount:String(row.amount)} : {id:'',kind,day:state.day,amount:kind === 'water' ? '250' : '30',label:kind === 'sport' ? '步行' : '',start:'23:00',end:'07:00',source:''};
  }
  function applyScene() {
    state = initial();
    if (scene === 'empty') { state.entries = []; state.meals = []; }
    if (scene === 'sleep') state.entries = state.entries.filter(row => row.kind !== 'sleep' || row.day !== today);
    if (['water','sleep','sport','error'].includes(scene)) {
      state.draft = makeDraft(scene === 'error' ? 'water' : scene);
      state.views.records = 'form';
    }
    if (scene === 'edit') { state.draft = makeDraft('sleep',state.entries.find(row => row.id === 'sleep-5')); state.views.records = 'form'; }
  }
  if (!restored) applyScene();
  function setUndo(before, after, text) {
    state.undo = {before,after,until:Date.now()+8000};
    state.notice = text;
  }
  function writeEntry(entry) {
    if (state.failNext) { state.failNext = false; state.error = '这次没有保存成功，已保留填写内容，请点保存重试。'; return false; }
    const previous = state.entries.find(row => row.id === entry.id);
    state.entries = state.entries.filter(row => row.id !== entry.id).concat(entry);
    setUndo(previous || null,entry,'记录已保存');
    return true;
  }
  function openDay(day, owner) {
    if (!validDay(day) || day > today) { state.error = '请选择有效的非未来日期。'; return; }
    state.day = day;
    state.views[board ? 'records' : owner] = 'history';
    state.draft = null;
    state.error = '';
  }
  function act(owner, key) {
    const previousView = state.views[owner];
    const [action,id] = key.split(':');
    state.error = '';
    switch (action) {
      case 'period': state.period = id; break;
      case 'metric': state.metric = id; break;
      case 'range':
        if (state.period === 'week') state.anchor = shift(state.anchor,Number(id)*7);
        else { const month = date(`${state.anchor.slice(0,7)}-01`); month.setUTCMonth(month.getUTCMonth()+Number(id)); state.anchor = dayKey(month); }
        break;
      case 'day': openDay(id,owner); break;
      case 'date': openDay(shift(state.day,Number(id)),owner); break;
      case 'show-stats': state.anchor = state.day; state.views[owner] = 'stats'; break;
      case 'nav':
        if (id === 'stats') state.views[owner] = 'stats';
        else { state.views[owner] = 'history'; state.day = today; }
        break;
      case 'new': state.draft = makeDraft(id); state.formOwner = owner; state.views[owner] = 'form'; state.deleteConfirm = false; break;
      case 'edit': state.draft = makeDraft('',state.entries.find(row => row.id === id)); state.formOwner = owner; state.views[owner] = 'form'; state.deleteConfirm = false; break;
      case 'cancel': state.views[owner] = 'history'; state.draft = null; state.deleteConfirm = false; break;
      case 'preset': state.draft.amount = id; break;
      case 'quick-water': {
        const entry = {...makeDraft('water'),id:`record-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,amount:250,start:'',end:''};
        writeEntry(entry);
        break;
      }
      case 'save': {
        const draft = state.draft;
        if (!validDay(draft.day) || draft.day > today) { state.error = '请选择有效的非未来日期。'; break; }
        const prior = state.entries.find(row => row.id === draft.id);
        const sameSleep = prior?.kind === 'sleep' && prior.day === draft.day && prior.start === draft.start && prior.end === draft.end;
        const amount = draft.kind === 'sleep' ? sameSleep ? prior.amount : sleepMinutes(draft) : Number(draft.amount);
        if (!Number.isSafeInteger(amount) || amount <= 0) { state.error = draft.kind === 'sleep' ? '请核对入睡和起床时间，两者需要不同。' : '请输入大于 0 的整数。'; break; }
        if (draft.kind === 'sport' && !draft.label.trim()) { state.error = '请填写运动类型。'; break; }
        const entry = {...draft,id:draft.id || `record-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,amount,label:draft.kind === 'sport' ? draft.label.trim() : '',start:draft.kind === 'sleep' ? draft.start : '',end:draft.kind === 'sleep' ? draft.end : ''};
        if (writeEntry(entry)) { state.day = entry.day; state.views[owner] = 'history'; state.draft = null; state.deleteConfirm = false; }
        break;
      }
      case 'confirm-delete': state.deleteConfirm = true; break;
      case 'cancel-delete': state.deleteConfirm = false; break;
      case 'delete': {
        const previous = state.entries.find(row => row.id === state.draft.id);
        if (previous) { state.entries = state.entries.filter(row => row.id !== previous.id); setUndo(previous,null,'记录已删除'); }
        state.draft = null; state.views[owner] = 'history'; state.deleteConfirm = false;
        break;
      }
      case 'undo':
        if (state.undo && state.undo.until > Date.now()) {
          const undo = state.undo;
          const touchedId = undo.before?.id || undo.after?.id;
          state.entries = state.entries.filter(row => row.id !== touchedId);
          if (undo.before) state.entries.push(undo.before);
          state.undo = null; state.notice = '';
        }
        break;
    }
    render();
    const phone = phones.find(item => item.dataset.record === owner);
    const focusTarget = action === 'confirm-delete' ? phone?.querySelector('[data-action="cancel-delete"]') :
      state.views[owner] !== previousView ? phone?.querySelector('h1') :
      phone?.querySelector(`[data-action="${CSS.escape(key)}"]`) || phone?.querySelector('h1');
    if (focusTarget) {
      if (focusTarget.tagName === 'H1') focusTarget.tabIndex = -1;
      focusTarget.focus({preventScroll:true});
    }
  }
  function render() {
    clearTimeout(timer);
    if (state.undo && state.undo.until <= Date.now()) { state.undo = null; state.notice = ''; }
    const active = document.activeElement;
    const field = active?.dataset.field;
    const activeOwner = active?.closest('[data-record]')?.dataset.record;
    for (const phone of phones) {
      const owner = phone.dataset.record;
      const previousScroll = phone.dataset.page === state.views[owner] ? phone.querySelector('.scroll')?.scrollTop || 0 : 0;
      phone.dataset.page = state.views[owner];
      phone.dataset.theme = dark() ? 'dark' : 'light';
      const view = state.views[owner];
      phone.innerHTML = bars() + (view === 'form' && state.draft ? form() : view === 'history' ? historyView() : stats());
      phone.querySelector('.scroll').scrollTop = previousScroll;
      if (state.error && (owner === state.formOwner || view === 'history')) {
        const error = document.createElement('p');
        error.className = 'error-message'; error.setAttribute('role','alert'); error.textContent = state.error;
        phone.insertBefore(error,phone.querySelector('.form-footer, .action-menu, .system'));
      }
      if (state.undo) {
        const undo = document.createElement('div');
        undo.className = 'undo-note'; undo.setAttribute('role','status');
        undo.innerHTML = `<span>${state.notice}</span>${button('undo','撤销')}`;
        phone.insertBefore(undo,phone.querySelector('.form-footer, .action-menu, .tabs, .system'));
      }
      if (field && owner === activeOwner) phone.querySelector(`[data-field="${field}"]`)?.focus({preventScroll:true});
    }
    if (state.undo) timer = setTimeout(render,Math.max(1,state.undo.until-Date.now()));
    layout();
    save();
  }
  function layout() {
    if (!board) { phones[0].style.maxWidth = `${width}px`; return; }
    board.style.setProperty('--width',`${width}px`);
    board.style.setProperty('--height',`${Math.round(Number(width)*844/390)}px`);
    for (const phone of phones) phone.parentElement.hidden = mode !== 'pair' && mode !== phone.dataset.record;
    for (const control of board.querySelectorAll('[data-view]')) control.setAttribute('aria-pressed',String(control.dataset.view === mode));
    board.querySelector('#record-scene').value = scene;
    board.querySelector('#record-width').value = width;
    board.querySelector('#record-theme').textContent = dark() ? '浅色' : '深色';
    board.querySelector('#record-theme').setAttribute('aria-pressed',String(dark()));
  }
  for (const phone of phones) {
    phone.addEventListener('click',event => {
      const target = event.target.closest('button[data-action]');
      if (target) act(phone.dataset.record,target.dataset.action);
    });
    phone.addEventListener('input',event => {
      const field = event.target.dataset.field;
      if (!field || field === 'historyDay' || !state.draft) return;
      state.draft[field] = event.target.value;
      const preview = phone.querySelector('.preview-result');
      if (preview) preview.innerHTML = formPreview();
      for (const preset of phone.querySelectorAll('[data-action^="preset:"]')) preset.setAttribute('aria-pressed',String(preset.dataset.action.split(':')[1] === state.draft.amount));
      save();
    });
    phone.addEventListener('change',event => {
      if (event.target.dataset.field === 'historyDay') { openDay(event.target.value,phone.dataset.record); render(); }
    });
  }
  if (board) {
    board.addEventListener('click',event => {
      const target = event.target.closest('button');
      if (!target || target.dataset.action) return;
      if (target.dataset.view) { mode = target.dataset.view; layout(); }
      if (target.id === 'record-theme') { theme = dark() ? 'light' : 'dark'; render(); }
      if (target.id === 'record-reset') { applyScene(); render(); }
    });
    board.querySelector('#record-scene').addEventListener('change',event => { scene = event.target.value; applyScene(); render(); });
    board.querySelector('#record-width').addEventListener('change',event => { width = event.target.value; layout(); save(); });
    window.claude?.use('comments').then(comments => {
      if (!comments) return;
      for (const control of board.querySelectorAll('[data-comment]')) { control.hidden = false; control.onclick = () => comments.openComposer({element:control.closest('article')}); }
    }).catch(() => {});
  }
  media.addEventListener('change',() => { if (theme === 'system') render(); });
  render();
})();
