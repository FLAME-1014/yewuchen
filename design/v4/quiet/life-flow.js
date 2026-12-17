// V4.1 D批交互样例。只在当前标签页保存，日期与内容均为设计样例。
(() => {
  'use strict';
  const board = document.querySelector('#life-review');
  const phones = [...document.querySelectorAll('[data-life]')];
  const today = '2026-12-12';
  const storeKey = 'v41-life-review-v1';
  const query = new URLSearchParams(location.search);
  const media = matchMedia('(prefers-color-scheme: dark)');
  const scenes = ['daily','month','empty','future','note','series','move','review','error','long'];
  let scene = scenes.includes(query.get('scene')) ? query.get('scene') : 'daily';
  let theme = ['light','dark'].includes(query.get('theme')) ? query.get('theme') : board ? 'light' : 'system';
  let width = ['360','390','420'].includes(query.get('width')) ? query.get('width') : '390';
  let mode = 'pair';
  let timer;
  const paths = {back:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',check:'m5 12 4 4L19 6',minus:'M6 12h12',plus:'M5 12h14M12 5v14'};
  const icon = name => `<svg class="ic ${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const escape = value => String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const button = (key,label,cls='',attrs='') => `<button data-action="${escape(key)}" class="${cls}" ${attrs}>${label}</button>`;
  const date = day => new Date(`${day}T12:00:00Z`);
  const dayKey = value => value.toISOString().slice(0,10);
  const validDay = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(date(day).getTime()) && dayKey(date(day)) === day;
  const shift = (day,amount) => {const next = date(day); next.setUTCDate(next.getUTCDate()+amount); return dayKey(next);};
  const weekDay = day => (date(day).getUTCDay()+6)%7+1;
  const weekday = day => `周${'一二三四五六日'[weekDay(day)-1]}`;
  const shortDate = day => `${Number(day.slice(5,7))} 月 ${Number(day.slice(8))} 日`;
  const clone = value => JSON.parse(JSON.stringify(value));
  const dark = () => theme === 'dark' || theme === 'system' && media.matches;
  const system = '<div class="system" aria-hidden="true"></div>';
  function weekDays(day) {const monday=shift(day,-(weekDay(day)-1)); return Array.from({length:7},(_,i)=>shift(monday,i));}
  function monthDays(day) {const first=day.slice(0,7)+'-01'; const count=new Date(Date.UTC(Number(first.slice(0,4)),Number(first.slice(5,7)),0)).getUTCDate(); return Array.from({length:count},(_,i)=>shift(first,i));}
  const includes = (series,day) => day>=series.startDay && (!series.endDay || day<=series.endDay) && series.weekdays.includes(weekDay(day));
  function initial() {
    return {day:today,anchor:today,period:'week',reviewPeriod:'week',reviewAnchor:today,filter:'all',
      views:{life:'daily',plans:'plans'},drafts:{life:null,plans:null},baseDrafts:{life:null,plans:null},detail:{life:null,plans:null},confirm:{life:false,plans:false},discard:null,
      states:[
        {id:'2026-12-07',day:'2026-12-07',mood:3,energy:3,note:'下班后做了顿热饭。'},
        {id:'2026-12-08',day:'2026-12-08',mood:4,energy:4,note:'散步回来，睡得比昨天早。'},
        {id:'2026-12-09',day:'2026-12-09',mood:2,energy:null,note:'事情有点多，晚上留点时间给自己。'},
        {id:'2026-12-11',day:'2026-12-11',mood:4,energy:3,note:''},
        {id:today,day:today,mood:4,energy:3,note:'吃完晚饭出去走了一会儿。\n今天不用把每件事都做满。'}],
      plans:[{id:'p1',day:today,title:'买下周的食材',done:false},{id:'p2',day:today,title:'给家里打个电话',done:true},{id:'p3',day:'2026-12-13',title:'整理冰箱',done:false}],
      series:[{id:'s1',title:'午后散步 20 分钟',kind:'habit',startDay:'2026-12-07',endDay:'',weekdays:[1,2,3,4,5,6,7]},
        {id:'s2',title:'给绿植浇水',kind:'plan',startDay:'2026-12-07',endDay:'',weekdays:[3,6]}],
      occurrences:[{id:'s1:2026-12-07',seriesId:'s1',day:'2026-12-07',status:'done'},{id:'s1:2026-12-08',seriesId:'s1',day:'2026-12-08',status:'done'},
        {id:'s1:2026-12-09',seriesId:'s1',day:'2026-12-09',status:'skipped'},{id:'s1:2026-12-11',seriesId:'s1',day:'2026-12-11',status:'done'},
        {id:'s2:2026-12-09',seriesId:'s2',day:'2026-12-09',status:'done'}],
      error:'',errorOwner:'',notice:'',undo:null,failNext:scene==='error'};
  }
  let state = initial();
  let restored = false;
  try {const saved=JSON.parse(sessionStorage.getItem(storeKey)||'{}')[scene]; if(saved?.views && Array.isArray(saved.series)) {state=saved; restored=true;}} catch {}
  if(query.has('snapshot')) {try {const saved=JSON.parse(query.get('snapshot')); if(saved?.views && Array.isArray(saved.states)&&Array.isArray(saved.plans)&&Array.isArray(saved.series)&&Array.isArray(saved.occurrences)) {state=saved;restored=true;}} catch {}}
  function bars() {return `<div class="status" aria-hidden="true"><span>9:41</span><div>${['wifi','single-card','dual-card','battery'].map(name=>`<img src="assets/statusbar-${name}-${dark()?'dark':'light'}.png" alt="">`).join('')}</div></div>`;}
  const content = (html,label) => `<div class="scroll" tabindex="0" aria-label="${label}">${html}</div>`;
  function header(title,back,extra='') {return `<header class="page-head">${back?button(back,icon('back'),'back',`aria-label="${title.includes('回顾')?'返回生活状态':title==='计划'?'查看生活状态':'返回上一页'}"`):''}<h1 tabindex="-1">${title}</h1>${extra}</header>`;}
  function footer(key,label,extra='') {return `<div class="action-footer">${button(key,label,'primary')}${extra}</div>${system}`;}
  function dateLine(limited=false) {return `<div class="date-line">${button('day-step:-1',icon('back'),'','aria-label="前一天"')}<label><span class="sr">查看日期</span><input data-field="selectedDay" type="date" value="${state.day}" ${limited?`max="${today}"`:''} aria-label="查看日期"></label>${button('day-step:1',icon('right'),'',`aria-label="后一天" ${limited&&state.day>=today?'disabled':''}`)}</div>`;}
  function dayState(day=state.day) {return state.states.find(row=>row.day===day);}
  function tasks(day=state.day) {
    const result=state.plans.filter(row=>row.day===day).map(row=>({...row,type:'single',status:row.done?'done':'pending'}));
    for(const series of state.series) {
      const occurrence=state.occurrences.find(row=>row.seriesId===series.id&&row.day===day);
      if(includes(series,day)||occurrence) result.push({...series,type:'series',day,status:occurrence?.status||'pending'});
    }
    return result.sort((a,b)=>({pending:0,done:1,skipped:2}[a.status]-{pending:0,done:1,skipped:2}[b.status])||a.title.localeCompare(b.title,'zh-CN'));
  }
  const frequency = series => series.weekdays.length===7?'每天':`每周${series.weekdays.map(n=>'一二三四五六日'[n-1]).join('、')}`;
  const statusName = task => ({pending:'待办',done:'已完成',skipped:'已跳过'}[task.status]);
  const taskKey = task => `${task.type}:${task.id}`;
  function taskByKey(key,day=state.day) {return tasks(day).find(row=>taskKey(row)===key);}
  function openState(owner) {const current=dayState();state.drafts[owner]=current?clone(current):{id:state.day,day:state.day,mood:null,energy:null,note:''};state.baseDrafts[owner]=clone(state.drafts[owner]);state.views[owner]='state-form';state.confirm[owner]=false;}
  function openSeries(owner,series) {state.drafts[owner]=series?clone(series):{id:'',title:'',kind:'plan',startDay:state.day,endDay:'',weekdays:[weekDay(state.day)]};state.baseDrafts[owner]=clone(state.drafts[owner]);state.views[owner]='series-form';state.confirm[owner]=false;}
  function openSingle(owner,item) {state.drafts[owner]=item?{id:item.id,day:item.day,title:item.title,done:item.done}:{id:'',day:state.day,title:'',done:false};state.baseDrafts[owner]=clone(state.drafts[owner]);state.views[owner]='single-form';state.confirm[owner]=false;}
  function applyScene() {
    state=initial();
    if(scene==='month') state.period='month';
    if(scene==='empty') {state.states=[];state.plans=[];state.series=[];state.occurrences=[];}
    if(scene==='future') {state.day='2026-12-13';state.anchor=state.day;}
    if(scene==='note') {state.day='2026-12-10';state.anchor=state.day;openState('life');state.drafts.life.note='今天想早点休息，明天再继续。';}
    if(scene==='series') openSeries('plans',state.series[0]);
    if(scene==='move') {state.detail.plans='series:s1';state.views.plans='move';state.drafts.plans={key:'series:s1',from:today,day:'2026-12-13'};state.baseDrafts.plans=clone(state.drafts.plans);}
    if(scene==='review') state.views.life='review';
    if(scene==='error') openState('life');
    if(scene==='long') {state.plans[0].title='采购下周工作日的蔬菜、鸡蛋和早餐食材，顺便核对冰箱里还剩多少';state.states[state.states.length-1].note='早上出门前给自己做了早餐，晚上把冰箱里的剩菜搭成一顿热饭。\n\n有些事可以慢慢来。今天走得不快，但在做饭和散步的时候，还是找到了属于自己的节奏。\n\n明天想试一道新菜，也记得给自己留一点空闲。';}
  }
  if(!restored) applyScene();
  state.baseDrafts ||= {life:clone(state.drafts.life),plans:clone(state.drafts.plans)};
  function persist() {
    try {const saved=JSON.parse(sessionStorage.getItem(storeKey)||'{}');saved[scene]=state;sessionStorage.setItem(storeKey,JSON.stringify(saved));} catch {}
    const address=new URL(location.href);address.searchParams.delete('snapshot');address.searchParams.set('scene',scene);address.searchParams.set('theme',dark()?'dark':'light');address.searchParams.set('width',width);
    try {history.replaceState(null,'',address);} catch {}
    if(board) for(const phone of phones) {const params=new URLSearchParams({scene,theme:dark()?'dark':'light',width,snapshot:JSON.stringify(state)});board.querySelector(`[data-open="${phone.dataset.life}"]`).href=`${phone.dataset.life}.html?${params}`;}
  }
  function transaction(owner,text,change) {
    if(state.failNext) {state.failNext=false;state.error='这次没有保存成功，填写内容已保留，请重试。';state.errorOwner=owner;return false;}
    const before={states:clone(state.states),plans:clone(state.plans),series:clone(state.series),occurrences:clone(state.occurrences)};
    change();
    const patch=[];
    for(const collection of Object.keys(before)) {
      const ids=new Set([...before[collection],...state[collection]].map(row=>row.id));
      for(const id of ids) {const old=before[collection].find(row=>row.id===id)||null;const next=state[collection].find(row=>row.id===id)||null;if(JSON.stringify(old)!==JSON.stringify(next))patch.push({collection,id,before:old,after:clone(next)});}
    }
    if(patch.length) {state.undo={patch,until:Date.now()+8000};state.notice=text;}
    return true;
  }
  function undo(owner) {
    if(!state.undo||state.undo.until<=Date.now()) return;
    if(state.undo.patch.some(p=>JSON.stringify(state[p.collection].find(row=>row.id===p.id)||null)!==JSON.stringify(p.after))) {state.error='记录已发生变化，无法撤销这次操作，请重新查看。';state.errorOwner=owner;return;}
    for(const patch of state.undo.patch) {state[patch.collection]=state[patch.collection].filter(row=>row.id!==patch.id);if(patch.before)state[patch.collection].push(clone(patch.before));}
    state.undo=null;state.notice='';
    for(const phone of phones) if(state.views[phone.dataset.life]==='detail'&&!taskByKey(state.detail[phone.dataset.life]))state.views[phone.dataset.life]='plans';
  }
  function statePage() {
    const row=dayState();const items=tasks();const habits=items.filter(item=>item.type==='series'&&item.kind==='habit');
    const score=(value,kind)=>value?`<strong>${value}</strong><small>/ 5 · ${kind==='mood'?['很低落','有点低落','平平常常','还不错','很好'][value-1]:['很疲惫','有点累','一般','有精神','很充沛'][value-1]}</small>`:'<strong>—</strong><small>未记录</small>';
    const stateBlock=state.day>today?'<div class="empty-state"><h2>这天还没到</h2><p>可以先安排计划，<br>心情和精力等当天再记。</p></div>':row?`<div class="score-summary"><div><span>心情</span>${score(row.mood,'mood')}</div><div><span>精力</span>${score(row.energy,'energy')}</div></div><p class="state-note${row.note?'':' muted'}">${escape(row.note||'这天没有写短记。')}</p>`:'<div class="empty-state"><h2>这天感觉怎么样？</h2><p>记一个分数，或写一两句话。<br>心情、精力和短记都可以单独保存。</p></div>';
    const main=dateLine()+`<p class="day-caption">${shortDate(state.day)} ${weekday(state.day)}${state.day===today?' · 今天':''}</p><div class="section-heading"><h2>当天状态</h2></div>`+stateBlock+
      `<div class="section-heading"><h2>这天的安排</h2></div><div class="summary-row"><strong>${items.filter(item=>item.status==='done').length} / ${items.length} 项已完成</strong><span>${items.filter(item=>item.status==='skipped').length} 项跳过</span></div>${button('show-plans',`查看全部事项${icon('right')}`,'text-link')}`+
      (habits.length?`<div class="section-heading"><h2>习惯</h2><span class="meta">只记这一天</span></div>${habits.map(item=>`<div class="habit-item"><div class="habit-title">${escape(item.title)}<span class="meta">${frequency(item)} · ${statusName(item)}</span></div>${button(`toggle:${taskKey(item)}`,item.status==='done'?'撤销完成':item.status==='skipped'?'恢复待办':'打卡','mark',state.day>today?'disabled':'')}</div>`).join('')}`:'');
    return header('生活状态','exit',button('show-review','回顾','head-link'))+content(main,'生活状态与当天安排')+footer(state.day>today?'show-plans':'edit-state',state.day>today?'安排这一天':row?'修改状态':'记下当天状态');
  }
  function stateForm(owner) {
    const draft=state.drafts[owner];const editing=Boolean(dayState(draft.day));
    const scoreField=(kind,label,left,right)=>`<section class="score-field"><div class="score-label"><span>${label} · 选填</span>${button(`clear-score:${kind}`,'清空')}</div><div class="score-buttons" role="group" aria-label="${label}等级">${[1,2,3,4,5].map(score=>button(`score:${kind}:${score}`,String(score),'score-choice',`aria-pressed="${draft[kind]===score}" aria-label="${label} ${score} 分，${(kind==='mood'?['很低落','有点低落','平平常常','还不错','很好']:['很疲惫','有点累','一般','有精神','很充沛'])[score-1]}"`)).join('')}</div><div class="scale-ends"><span>1 · ${left}</span><span>5 · ${right}</span></div></section>`;
    let main=`<div class="form-body"><p class="day-caption">${shortDate(draft.day)} ${weekday(draft.day)} · ${editing?'修改这天的记录':'保存到这一天'}</p>${scoreField('mood','心情','很低落','很好')}${scoreField('energy','精力','很疲惫','很充沛')}<label class="field"><span>短记 · 选填</span><textarea data-field="note" aria-label="当天短记" placeholder="写一两句今天的感受">${escape(draft.note)}</textarea><span class="hint">至少留下一项。没有选择的分数不计入平均值。</span></label>`;
    if(editing) main+=state.confirm[owner]?deleteConfirm('删除当天状态？','只删除这天的心情、精力和短记。当天事项与健康记录会保留。','delete-state'):button('ask-delete','删除当天状态','danger-button');
    main+='</div>';
    return header(editing?'编辑状态':'记下状态','cancel-state')+content(main,'心情精力和短记录入')+(state.confirm[owner]?system:footer('save-state','保存当天状态'));
  }
  function deleteConfirm(title,description,key) {return `<section class="delete-confirm"><h2>${title}</h2><p>${description}</p><div class="confirm-buttons">${button('cancel-delete','保留')}${button(key,'确认删除','danger')}</div></section>`;}
  function calendar() {
    const days=state.period==='week'?weekDays(state.anchor):monthDays(state.anchor);
    const offset=state.period==='month'?weekDay(days[0])-1:0;
    return `<div class="calendar ${state.period==='week'?'week-calendar':''}" role="group" aria-label="选择计划日期">${state.period==='month'?'一二三四五六日'.split('').map(label=>`<span class="weekday">${label}</span>`).join(''):''}${'<span></span>'.repeat(offset)}${days.map(day=>{const count=tasks(day).length;return button(`select-day:${day}`,`${state.period==='week'?`<small>${weekday(day).slice(1)}</small>`:''}<span>${Number(day.slice(8))}</span><span class="day-dot${count||dayState(day)?' recorded':''}" aria-hidden="true"></span>`,`${day===today?'is-today ':''}${day>today?'future':''}`,`${day===state.day?'aria-current="date"':''} aria-label="${shortDate(day)} ${weekday(day)}，${count} 项安排${dayState(day)?'，有状态记录':''}"`);}).join('')}</div>`;
  }
  function plansPage() {
    const days=state.period==='week'?weekDays(state.anchor):monthDays(state.anchor);
    const title=state.period==='week'?`${shortDate(days[0])} — ${shortDate(days[6])}`:`${state.anchor.slice(0,4)} 年 ${Number(state.anchor.slice(5,7))} 月`;
    const items=tasks();const shown=items.filter(item=>state.filter==='all'||state.filter==='pending'&&item.status==='pending'||state.filter==='done'&&item.status==='done');
    const main=`<div class="range-line">${button('range:-1',icon('back'),'','aria-label="上一期间"')}<strong>${title}</strong>${button('range:1',icon('right'),'','aria-label="下一期间"')}</div>${calendar()}<div class="section-heading"><h2>${shortDate(state.day)} ${weekday(state.day)}</h2>${state.day!==today?button('go-today','回今天'):'<span class="meta">今天</span>'}</div><div class="task-filter" role="group" aria-label="事项筛选">${[['all','全部'],['pending','待办'],['done','已完成']].map(([key,label])=>button(`filter:${key}`,label,'',`aria-pressed="${state.filter===key}"`)).join('')}<span class="count">${items.filter(item=>item.status==='done').length}/${items.length} 完成</span></div><div class="task-list">${shown.length?shown.map(item=>`<div class="task-row ${item.status}">${button(`toggle:${taskKey(item)}`,`<span class="circle">${item.status==='done'?icon('check'):item.status==='skipped'?icon('minus'):''}</span>`,'task-toggle',`aria-pressed="${item.status==='done'}" aria-label="${escape(item.title)}，${item.status==='done'?'撤销完成':item.status==='skipped'?'恢复待办':'标为完成'}" ${state.day>today?'disabled':''}`)}${button(`detail:${taskKey(item)}`,`<span>${escape(item.title)}<small>${item.type==='single'?'单次计划':`${item.kind==='habit'?'习惯':'重复计划'} · ${frequency(item)}`} · ${statusName(item)}</small></span>${icon('right')}`,'task-title')}</div>`).join(''):`<div class="empty-state"><h2>${items.length?'这里没有符合的事项':'这天还没有安排'}</h2><p>${items.length?'试试切换“全部”，查看其他状态。':'先安排一件小事，按自己的节奏来。'}</p></div>`}</div>${state.day>today?'<p class="form-note">可以提前安排，日期到后再完成或打卡。</p>':''}${button('show-daily',`查看当天状态${icon('right')}`,'text-link')}`;
    return header('计划','show-daily',`<div class="period-switch" role="group" aria-label="计划日历周期">${['week','month'].map((period,i)=>button(`period:${period}`,['周','月'][i],'',`aria-pressed="${state.period===period}"`)).join('')}</div>`)+content(main,'周月日历与事项列表')+footer('new-single',`${icon('plus')}新增计划`,button('new-series','添加重复事项或习惯','secondary'));
  }
  function taskDetail(owner) {
    const item=taskByKey(state.detail[owner]);
    if(!item) return header('事项已变化','back-plans')+content('<div class="empty-state"><h2>这条事项已移除</h2><p>返回计划查看最新内容。</p></div>','事项变化')+footer('back-plans','返回计划');
    const repeated=item.type==='series';
    let main=`<h2 class="task-name">${escape(item.title)}</h2><div class="detail-row"><span>这一次</span><span>${shortDate(state.day)} ${weekday(state.day)}</span></div><div class="detail-row"><span>状态</span><span>${statusName(item)}</span></div><div class="detail-row"><span>安排</span><span>${repeated?`${item.kind==='habit'?'习惯':'重复计划'} · ${frequency(item)}`:'单次计划'}</span></div>`;
    if(repeated) {
      main+=`<div class="scope-note"><strong>先处理这一次</strong><p>完成、跳过或改期只影响 ${shortDate(state.day)}。其他日期继续按原规则安排。</p></div><div class="inline-actions">${button('skip',item.status==='skipped'?'恢复待办':'跳过这一次','',state.day>today?'disabled':'')}${button('move','这一次改期','',item.status!=='pending'?'disabled':'')}</div>${item.status!=='pending'?'<p class="form-note">改期前先恢复为待办，已完成或跳过的记录才不会被替换。</p>':''}${button('edit-series',`编辑整个系列${icon('right')}`,'text-link')}`;
      if(state.confirm[owner]) main+=deleteConfirm('删除整个系列？',`“${escape(item.title)}”的重复规则和 ${state.occurrences.filter(row=>row.seriesId===item.id).length} 条完成／跳过记录会一起删除。改期另建的单次计划会保留，可在 8 秒内撤销。`,'delete-series');
      else main+=button('ask-delete','删除整个系列','danger-button');
    } else main+=`<p class="form-note">编辑日期会移动这条计划。已完成计划若要移到未来，先撤销完成。</p>${button('edit-single',`修改内容或日期${icon('right')}`,'text-link')}`;
    return header('事项详情','back-plans')+content(main,'事项操作范围与详情')+(state.confirm[owner]?system:state.day>today?footer('back-plans','返回计划','<p class="form-note">日期到后再完成或打卡。</p>'):footer(`toggle:${taskKey(item)}`,item.status==='done'?'撤销这次完成':item.status==='skipped'?'恢复为待办':'完成这一次'));
  }
  function singleForm(owner) {
    const draft=state.drafts[owner];
    let main=`<div class="form-body"><label class="field"><span>要做的事</span><input data-field="title" type="text" value="${escape(draft.title)}" placeholder="例如：买下周的食材" aria-label="计划标题"></label><label class="field"><span>安排日期</span><input data-field="day" type="date" value="${draft.day}" aria-label="安排日期"></label><div class="scope-note"><strong>只安排这一次</strong><p>${draft.id?'修改日期会移动这条计划。已完成计划若要移到未来，需先返回撤销完成。':'可以选择今天、过去或未来的日期。'}需要固定重复时，使用“重复事项或习惯”。</p></div>`;
    if(draft.id) main+=state.confirm[owner]?deleteConfirm('删除这条计划？','只删除这条单次计划。可在 8 秒内撤销。','delete-single'):button('ask-delete','删除这条计划','danger-button');
    main+='</div>';
    return header(draft.id?'编辑计划':'新增计划','back-plans')+content(main,'单次计划内容与日期')+(state.confirm[owner]?system:footer('save-single','保存计划'));
  }
  function seriesPreview(draft) {
    if(!validDay(draft.startDay)||draft.endDay&&(!validDay(draft.endDay)||draft.endDay<draft.startDay)) return '请选择有效的开始日期和结束日期。';
    if(!draft.weekdays.length) return '至少选择一个重复的星期。';
    return `${frequency(draft)}，从 ${shortDate(draft.startDay)} 开始，${draft.endDay?`${shortDate(draft.endDay)} 结束`:'持续安排'}。`;
  }
  function seriesForm(owner) {
    const draft=state.drafts[owner];const count=state.occurrences.filter(row=>row.seriesId===draft.id).length;
    const main=`<div class="form-body">${draft.id?`<div class="scope-note"><strong>正在编辑整个系列</strong><p>标题、类型和重复规则会影响这个系列。已有 ${count} 条完成／跳过记录，日期仍需被新规则覆盖。</p></div>`:''}<label class="field"><span>事项名称</span><input data-field="title" type="text" value="${escape(draft.title)}" placeholder="例如：午后散步 20 分钟" aria-label="重复事项名称"></label><label class="field"><span>类型</span><select data-field="kind" aria-label="重复事项类型"><option value="plan" ${draft.kind==='plan'?'selected':''}>重复计划</option><option value="habit" ${draft.kind==='habit'?'selected':''}>习惯 · 计入习惯打卡</option></select></label><label class="field"><span>开始日期</span><input data-field="startDay" type="date" value="${draft.startDay}" ${draft.id?'disabled':''} aria-label="开始日期">${draft.id?'<span class="hint">保留原开始日期，调整频率时仍需覆盖已有打卡。</span>':''}</label><div class="field"><span>每周重复</span><div class="weekday-picks" role="group" aria-label="重复星期">${[1,2,3,4,5,6,7].map(n=>button(`weekday:${n}`,'一二三四五六日'[n-1],'',`aria-pressed="${draft.weekdays.includes(n)}" aria-label="星期${'一二三四五六日'[n-1]}"`)).join('')}</div>${button('everyday','每天','text-link')}</div><div class="field"><span>结束</span><div class="end-options">${button('end:none','不设结束日期','',`aria-pressed="${!draft.endDay}"`)}${button('end:date','指定日期','',`aria-pressed="${!!draft.endDay}"`)}</div>${draft.endDay?`<input data-field="endDay" type="date" value="${draft.endDay}" min="${draft.startDay}" aria-label="结束日期">`:''}</div><div class="scope-note"><strong>安排预览</strong><p class="series-preview" aria-live="polite">${seriesPreview(draft)}</p></div></div>`;
    return header(draft.id?'编辑整个系列':'重复事项或习惯','back-plans')+content(main,'重复规则与影响范围')+footer('save-series',draft.id?'保存整个系列':'建立重复事项');
  }
  function moveForm(owner) {
    const draft=state.drafts[owner];const item=taskByKey(draft.key,draft.from);
    const main=`<h2 class="task-name">${escape(item?.title||'这条事项')}</h2><div class="scope-note"><strong>只改 ${shortDate(draft.from)} 这一次</strong><p>原日期会标为“已跳过”。新日期建立一条独立的单次计划，其他重复日期照常。</p></div><label class="field"><span>改到哪一天</span><input data-field="day" type="date" value="${draft.day}" aria-label="改期日期"></label><p class="form-note">之后修改整个系列，不会自动修改这条独立计划。</p>`;
    return header('这一次改期','back-detail')+content(main,'单次改期范围与日期')+footer('save-move','确认这一次改期');
  }
  function reviewPage() {
    const days=(state.reviewPeriod==='week'?weekDays(state.reviewAnchor):monthDays(state.reviewAnchor)).filter(day=>day<=today);
    const rows=state.states.filter(row=>days.includes(row.day));const mood=rows.filter(row=>row.mood!==null);const energy=rows.filter(row=>row.energy!==null);
    const average=(items,key)=>items.length?(items.reduce((sum,row)=>sum+row[key],0)/items.length).toFixed(1):'—';
    const habits=state.occurrences.filter(row=>row.status==='done'&&days.includes(row.day)&&state.series.some(item=>item.id===row.seriesId&&item.kind==='habit')).length;
    const allDays=state.reviewPeriod==='week'?weekDays(state.reviewAnchor):monthDays(state.reviewAnchor);
    const title=state.reviewPeriod==='week'?`${shortDate(allDays[0])} — ${shortDate(allDays[6])}`:`${state.reviewAnchor.slice(0,4)} 年 ${Number(state.reviewAnchor.slice(5,7))} 月`;
    const main=`<div class="range-line">${button('review-range:-1',icon('back'),'','aria-label="上一回顾期间"')}<strong>${title}</strong>${button('review-range:1',icon('right'),'',`aria-label="下一回顾期间" ${allDays[allDays.length-1]>=today?'disabled':''}`)}</div><div class="review-summary"><div><span>平均心情</span><b>${average(mood,'mood')}</b><small>${mood.length} 天有分数</small></div><div><span>平均精力</span><b>${average(energy,'energy')}</b><small>${energy.length} 天有分数</small></div><div><span>状态记录</span><b>${rows.length} 天</b><small>包括只写短记的日期</small></div><div><span>习惯完成</span><b>${habits} 次</b><small>按习惯与日期计数</small></div></div><p class="form-note">心情和精力各按有分数的日期平均，未填项不按 0 分计算。</p><div class="section-heading"><h2>逐日回看</h2></div>${rows.length?rows.sort((a,b)=>b.day.localeCompare(a.day)).map(row=>button(`review-day:${row.day}`,`<span><strong>${shortDate(row.day)} ${weekday(row.day)}</strong><small>${escape(row.note?row.note.split('\n')[0].slice(0,42):'这天没有写短记')}</small></span><span class="scores">心情 ${row.mood??'—'}<small>精力 ${row.energy??'—'}</small></span>${icon('right')}`,'review-day')).join(''):'<div class="empty-state"><h2>这段时间还没有状态记录</h2><p>从一天、一句话开始，<br>以后就能回来看。</p></div>'}`;
    return header('生活回顾','show-daily',`<div class="period-switch" role="group" aria-label="回顾周期">${['week','month'].map((period,i)=>button(`review-period:${period}`,['周','月'][i],'',`aria-pressed="${state.reviewPeriod===period}"`)).join('')}</div>`)+content(main,'状态均值与逐日生活回顾')+footer('show-daily','回到当天状态');
  }
  function setDay(day,owner) {
    if(!validDay(day)||day<'1900-01-01'||day>'2099-12-31') {state.error='请选择 1900 至 2099 年之间的有效日期。';state.errorOwner=owner;return;}
    state.day=day;state.anchor=day;
    for(const key of Object.keys(state.views)) {
      if(['detail','move','single-form','series-form'].includes(state.views[key]))state.views[key]='plans';
      if(state.views[key]==='state-form')state.views[key]='daily';
      state.drafts[key]=null;state.baseDrafts[key]=null;
    }
  }
  function act(owner,key) {
    const [action,...parts]=key.split(':');const id=parts.join(':');const beforeView=state.views[owner];
    if(action==='discard-yes') {
      const next=state.discard;state.discard=null;
      for(const dirtyOwner of next.dirty) {state.drafts[dirtyOwner]=null;state.baseDrafts[dirtyOwner]=null;state.views[dirtyOwner]=dirtyOwner==='life'?'daily':'plans';}
      act(next.owner,next.key);return;
    }
    if(action==='discard-no') {state.discard=null;render();phones.find(phone=>phone.dataset.life===owner)?.querySelector('h1')?.focus({preventScroll:true});return;}
    if(['exit','show-plans','show-daily','show-review','review-day','day-step','select-day','go-today','range','cancel-state','back-plans','back-detail'].includes(action)) {
      const dirty=Object.keys(state.drafts).filter(item=>state.drafts[item]&&JSON.stringify(state.drafts[item])!==JSON.stringify(state.baseDrafts[item]));
      if(dirty.length) {state.discard={owner,key,dirty};render();phones.find(phone=>phone.dataset.life===owner)?.querySelector('[data-action="discard-no"]')?.focus({preventScroll:true});return;}
    }
    state.error='';state.errorOwner=owner;
    switch(action) {
      case 'exit': location.href='review.html';return;
      case 'show-plans': if(board){state.views.plans='plans';}else state.views[owner]='plans';break;
      case 'show-daily': state.views[owner]='daily';break;
      case 'show-review': state.reviewAnchor=state.day>today?today:state.day;state.views[owner]='review';break;
      case 'review-period': state.reviewPeriod=id;break;
      case 'review-range': {
        if(state.reviewPeriod==='week')state.reviewAnchor=shift(state.reviewAnchor,Number(id)*7);
        else {const next=date(state.reviewAnchor.slice(0,7)+'-01');next.setUTCMonth(next.getUTCMonth()+Number(id));state.reviewAnchor=dayKey(next);}
        break;
      }
      case 'review-day':setDay(id,owner);state.views[owner]='daily';break;
      case 'day-step':setDay(shift(state.day,Number(id)),owner);break;
      case 'select-day':setDay(id,owner);break;
      case 'go-today':setDay(today,owner);break;
      case 'period':state.period=id;break;
      case 'range': {
        let next;
        if(state.period==='week')next=shift(state.anchor,Number(id)*7);
        else {const d=date(state.anchor.slice(0,7)+'-01');d.setUTCMonth(d.getUTCMonth()+Number(id));next=dayKey(d);}
        setDay(next,owner);break;
      }
      case 'filter':state.filter=id;break;
      case 'edit-state':if(state.day<=today)openState(owner);else {state.error='未来日期可以先安排计划，状态等当天再记录。';}break;
      case 'score':state.drafts[owner][parts[0]]=Number(parts[1]);break;
      case 'clear-score':state.drafts[owner][id]=null;break;
      case 'cancel-state':state.views[owner]='daily';state.drafts[owner]=null;state.confirm[owner]=false;break;
      case 'save-state': {
        const draft=state.drafts[owner];
        if(!validDay(draft.day)||draft.day>today){state.error='请选择今天或之前的有效日期。';break;}
        if(draft.mood===null&&draft.energy===null&&!draft.note.trim()){state.error='至少填写心情、精力或短记中的一项。';break;}
        const row={...clone(draft),note:draft.note.trim()};
        if(transaction(owner,'当天状态已保存',()=>{state.states=state.states.filter(item=>item.day!==row.day).concat(row);})){state.day=row.day;state.views[owner]='daily';state.drafts[owner]=null;}
        break;
      }
      case 'ask-delete':state.confirm[owner]=true;break;
      case 'cancel-delete':state.confirm[owner]=false;break;
      case 'delete-state':if(transaction(owner,'当天状态已删除',()=>{state.states=state.states.filter(row=>row.day!==state.drafts[owner].day);})){state.views[owner]='daily';state.drafts[owner]=null;state.confirm[owner]=false;}break;
      case 'new-single':openSingle(owner);break;
      case 'new-series':openSeries(owner);break;
      case 'back-plans':state.views[owner]='plans';state.drafts[owner]=null;state.confirm[owner]=false;break;
      case 'detail':state.detail[owner]=id;state.views[owner]='detail';state.confirm[owner]=false;break;
      case 'back-detail':state.views[owner]='detail';state.drafts[owner]=null;break;
      case 'toggle': {
        const item=taskByKey(id);if(!item)break;
        if(state.day>today){state.error='已安排到未来，日期到后再完成或打卡。';break;}
        transaction(owner,item.status==='done'?'已撤销这次完成':item.status==='skipped'?'已恢复为待办':'已完成这一次',()=>{
          if(item.type==='single')state.plans=state.plans.map(row=>row.id===item.id?{...row,done:!row.done}:row);
          else {const occurrenceId=`${item.id}:${state.day}`;state.occurrences=state.occurrences.filter(row=>row.id!==occurrenceId);if(item.status==='pending')state.occurrences.push({id:occurrenceId,seriesId:item.id,day:state.day,status:'done'});}
        });break;
      }
      case 'skip': {
        const item=taskByKey(state.detail[owner]);if(!item||state.day>today)break;
        transaction(owner,item.status==='skipped'?'已恢复为待办':'已跳过这一次',()=>{const occurrenceId=`${item.id}:${state.day}`;state.occurrences=state.occurrences.filter(row=>row.id!==occurrenceId);if(item.status!=='skipped')state.occurrences.push({id:occurrenceId,seriesId:item.id,day:state.day,status:'skipped'});});break;
      }
      case 'move': {const item=taskByKey(state.detail[owner]);if(item?.status==='pending'){state.drafts[owner]={key:taskKey(item),from:state.day,day:shift(state.day,1)};state.baseDrafts[owner]=clone(state.drafts[owner]);state.views[owner]='move';}break;}
      case 'save-move': {
        const draft=state.drafts[owner];const item=taskByKey(draft.key,draft.from);
        if(!item){state.error='这条事项已发生变化，请返回重新打开。';break;}
        if(!validDay(draft.day)||draft.day===draft.from||draft.day<'1900-01-01'||draft.day>'2099-12-31'){state.error='请选择不同于原日期的有效改期日期。';break;}
        if(transaction(owner,'这一次已改期',()=>{const occurrenceId=`${item.id}:${draft.from}`;state.occurrences=state.occurrences.filter(row=>row.id!==occurrenceId).concat({id:occurrenceId,seriesId:item.id,day:draft.from,status:'skipped'});state.plans.push({id:`p-${Date.now()}`,day:draft.day,title:item.title,done:false});})){state.day=draft.day;state.anchor=draft.day;state.views[owner]='plans';state.drafts[owner]=null;}
        break;
      }
      case 'edit-single':openSingle(owner,taskByKey(state.detail[owner]));break;
      case 'save-single': {
        const draft=state.drafts[owner];if(!draft.title.trim()){state.error='请填写要做的事。';break;}
        if(!validDay(draft.day)||draft.day<'1900-01-01'||draft.day>'2099-12-31'){state.error='请选择有效的安排日期。';break;}
        if(draft.done&&draft.day>today){state.error='已完成的计划不能移到未来。请先返回撤销完成，再调整日期。';break;}
        const row={...clone(draft),id:draft.id||`p-${Date.now()}`,title:draft.title.trim()};
        if(transaction(owner,'计划已保存',()=>{state.plans=state.plans.filter(item=>item.id!==row.id).concat(row);})){state.day=row.day;state.anchor=row.day;state.views[owner]='plans';state.drafts[owner]=null;}
        break;
      }
      case 'delete-single':if(transaction(owner,'单次计划已删除',()=>{state.plans=state.plans.filter(row=>row.id!==state.drafts[owner].id);})){state.views[owner]='plans';state.drafts[owner]=null;state.confirm[owner]=false;}break;
      case 'edit-series': {const item=taskByKey(state.detail[owner]);openSeries(owner,state.series.find(row=>row.id===item?.id));break;}
      case 'weekday': {const draft=state.drafts[owner];const day=Number(id);draft.weekdays=draft.weekdays.includes(day)?draft.weekdays.filter(n=>n!==day):draft.weekdays.concat(day).sort((a,b)=>a-b);break;}
      case 'everyday':state.drafts[owner].weekdays=[1,2,3,4,5,6,7];break;
      case 'end':state.drafts[owner].endDay=id==='none'?'':shift(validDay(state.drafts[owner].startDay)?state.drafts[owner].startDay:state.day,30);break;
      case 'save-series': {
        const draft=state.drafts[owner];
        if(!draft.title.trim()||!draft.weekdays.length){state.error='请填写事项名称，并至少选择一个重复星期。';break;}
        if(!validDay(draft.startDay)||draft.startDay<'1900-01-01'||draft.startDay>'2099-12-31'||draft.endDay&&(!validDay(draft.endDay)||draft.endDay<draft.startDay||draft.endDay>'2099-12-31')){state.error='请使用 1900 至 2099 年的有效日期，结束日期不能早于开始日期。';break;}
        const excluded=state.occurrences.find(row=>row.seriesId===draft.id&&!includes(draft,row.day));
        if(excluded){state.error=`${shortDate(excluded.day)} 已有完成或跳过记录。请保留覆盖这一天的规则，或另建系列。`;break;}
        const row={...clone(draft),id:draft.id||`s-${Date.now()}`,title:draft.title.trim()};
        if(transaction(owner,'重复系列已保存',()=>{state.series=state.series.filter(item=>item.id!==row.id).concat(row);})){state.views[owner]='plans';state.drafts[owner]=null;}
        break;
      }
      case 'delete-series': {
        const item=taskByKey(state.detail[owner]);if(!item)break;
        if(transaction(owner,'系列与打卡已删除',()=>{state.series=state.series.filter(row=>row.id!==item.id);state.occurrences=state.occurrences.filter(row=>row.seriesId!==item.id);})){state.views[owner]='plans';state.confirm[owner]=false;}
        break;
      }
      case 'undo':undo(owner);break;
    }
    render();
    const phone=phones.find(item=>item.dataset.life===owner);
    const focus=action==='ask-delete'?phone?.querySelector('[data-action="cancel-delete"]'):state.views[owner]!==beforeView?phone?.querySelector('h1'):phone?.querySelector(`[data-action="${CSS.escape(key)}"]`)||phone?.querySelector('h1');
    focus?.focus({preventScroll:true});
  }
  function render() {
    clearTimeout(timer);
    if(state.undo&&state.undo.until<=Date.now()){state.undo=null;state.notice='';}
    const active=document.activeElement;const activeField=active?.dataset.field;const activeOwner=active?.closest('[data-life]')?.dataset.life;
    const selection=active?.selectionStart;
    for(const phone of phones) {
      const owner=phone.dataset.life;const view=state.views[owner]|| (owner==='life'?'daily':'plans');
      const previousScroll=phone.dataset.page===view?phone.querySelector('.scroll')?.scrollTop||0:0;
      phone.dataset.page=view;phone.dataset.theme=dark()?'dark':'light';
      const views={'daily':()=>statePage(),'plans':()=>plansPage(),'state-form':()=>stateForm(owner),'single-form':()=>singleForm(owner),'series-form':()=>seriesForm(owner),'detail':()=>taskDetail(owner),'move':()=>moveForm(owner),'review':()=>reviewPage()};
      phone.innerHTML=bars()+(views[view]||views.daily)();
      phone.querySelector('.scroll').scrollTop=previousScroll;
      if(state.discard?.owner===owner) {
        const confirmation=document.createElement('section');confirmation.className='delete-confirm';confirmation.setAttribute('aria-label','未保存内容确认');
        confirmation.innerHTML='<h2>有内容还没保存</h2><p>离开会放弃这次填写。已经保存的记录不受影响。</p><div class="confirm-buttons">'+button('discard-no','继续填写')+button('discard-yes','放弃并离开')+'</div>';
        phone.querySelector('.scroll').append(confirmation);phone.querySelector('.action-footer')?.remove();
        confirmation.scrollIntoView({block:'nearest'});
      }
      const before=phone.querySelector('.action-footer,.system');
      if(state.error&&state.errorOwner===owner){const p=document.createElement('p');p.className='error-message';p.setAttribute('role','alert');p.textContent=state.error;phone.insertBefore(p,before);}
      if(state.undo){const p=document.createElement('div');p.className='undo-note';p.setAttribute('role','status');p.innerHTML=`<span>${escape(state.notice)}</span>${button('undo','撤销')}`;phone.insertBefore(p,before);}
      if(owner===activeOwner&&activeField){const next=phone.querySelector(`[data-field="${activeField}"]`);next?.focus({preventScroll:true});if(next&&typeof selection==='number'&&['text','textarea'].includes(next.type))next.setSelectionRange(selection,selection);}
    }
    if(state.undo)timer=setTimeout(render,Math.max(1,state.undo.until-Date.now()));
    layout();persist();
  }
  function layout() {
    if(!board){phones[0].style.maxWidth=`${width}px`;return;}
    board.style.setProperty('--width',`${width}px`);board.style.setProperty('--height',`${Math.round(Number(width)*844/390)}px`);
    for(const phone of phones)phone.parentElement.hidden=mode!=='pair'&&mode!==phone.dataset.life;
    for(const control of board.querySelectorAll('[data-view]'))control.setAttribute('aria-pressed',String(control.dataset.view===mode));
    board.querySelector('#life-scene').value=scene;board.querySelector('#life-width').value=width;
    board.querySelector('#life-theme').textContent=dark()?'浅色':'深色';board.querySelector('#life-theme').setAttribute('aria-pressed',String(dark()));
  }
  for(const phone of phones) {
    phone.addEventListener('click',event=>{const control=event.target.closest('button[data-action]');if(control&&!control.disabled)act(phone.dataset.life,control.dataset.action);});
    phone.addEventListener('input',event=>{const field=event.target.dataset.field;const owner=phone.dataset.life;if(!field||field==='selectedDay'||!state.drafts[owner])return;state.drafts[owner][field]=event.target.value;const preview=phone.querySelector('.series-preview');if(preview)preview.textContent=seriesPreview(state.drafts[owner]);persist();});
    phone.addEventListener('change',event=>{if(event.target.dataset.field==='selectedDay')act(phone.dataset.life,`select-day:${event.target.value}`);});
  }
  if(board) {
    board.addEventListener('click',event=>{const target=event.target.closest('button');if(!target||target.dataset.action)return;if(target.dataset.view){mode=target.dataset.view;layout();}if(target.id==='life-theme'){theme=dark()?'light':'dark';render();}if(target.id==='life-reset'){applyScene();render();}});
    board.querySelector('#life-scene').addEventListener('change',event=>{scene=event.target.value;applyScene();render();});
    board.querySelector('#life-width').addEventListener('change',event=>{width=event.target.value;layout();persist();});
    window.claude?.use('comments').then(comments=>{if(comments)for(const control of board.querySelectorAll('[data-comment]')){control.hidden=false;control.onclick=()=>comments.openComposer({element:control.closest('article')});}}).catch(()=>{});
  }
  media.addEventListener('change',()=>{if(theme==='system')render();});
  render();
})();
