// 仅用于E批设计评审，文件/授权均演示，不调用设备权限或真实资料。
(() => {
  'use strict';
  const sample=window.SettingsSample;
  const {clone,same,clock}=sample;
  const board=document.querySelector('#settings-review');
  const phones=[...document.querySelectorAll('[data-settings]')];
  const query=new URLSearchParams(location.search);
  const media=matchMedia('(prefers-color-scheme: dark)');
  const storeKey='v41-settings-review-v1';
  const scenes=['reminders','empty','denied','unsupported','schedule-fail','edit','backup','restore','legacy','transfer','merge','stale','invalid','error','health','health-empty','health-denied','health-error','health-unavailable','goals','long'];
  let scene=scenes.includes(query.get('scene'))?query.get('scene'):'reminders';
  let theme=['light','dark'].includes(query.get('theme'))?query.get('theme'):board?'light':'system';
  let width=['360','390','420'].includes(query.get('width'))?query.get('width'):'390';
  let mode='pair';
  const pendingTimers=new Map();
  const dark=()=>theme==='dark'||theme==='system'&&media.matches;
  const paths={back:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',plus:'M5 12h14M12 5v14',minus:'M5 12h14',check:'m5 12 4 4L19 6'};
  const icon=name=>`<svg class="ic ${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const button=(action,label,cls='',attrs='')=>`<button data-action="${escape(action)}" class="${cls}" ${attrs}>${label}</button>`;
  const system='<div class="system" aria-hidden="true"></div>';
  const content=(html,label)=>`<div class="scroll" tabindex="0" aria-label="${label}">${html}</div>`;
  const frequency=days=>days.length===7?'每天':`每周${days.map(n=>'一二三四五六日'[n-1]).join('、')}`;
  const kindNames={water:'喝水',activity:'活动',sleep:'睡前'};
  const categoryNames=sample.categoryNames;
  const selectedDefaults=()=>({goals:false,health:false,plans:false,series:false,states:false});
  function initial(){return {data:sample.local(),revision:0,notification:'granted',healthAvailable:true,healthAuthorized:false,
    views:{settings:'settings',tools:'reminders'},stacks:{settings:[],tools:[]},drafts:{settings:null,tools:null},bases:{settings:null,tools:null},
    pending:{settings:null,tools:null},selected:{settings:selectedDefaults(),tools:selectedDefaults()},preview:{settings:null,tools:null},
    checks:{settings:false,tools:false},goalAck:{settings:false,tools:false},healthChoices:{settings:{},tools:{}},
    notices:{settings:'',tools:''},noticeTypes:{settings:'',tools:''},confirm:null,discard:null,busy:{settings:false,tools:false},result:{settings:null,tools:null},failNext:scene==='error',address:'http://127.0.0.1:3001',catalogUpdated:false};}
  let state=initial();let restored=false;
  try {const stored=JSON.parse(sessionStorage.getItem(storeKey)||'{}')[scene];if(stored?.data&&stored.views){state=stored;restored=true;}}catch{}
  if(query.has('snapshot'))try{const saved=JSON.parse(query.get('snapshot'));if(saved?.data&&saved.views){state=saved;restored=true;}}catch{}
  function notify(owner,text,type='error'){state.notices[owner]=text;state.noticeTypes[owner]=type;}
  function clearNotice(owner){state.notices[owner]='';state.noticeTypes[owner]='';}
  function go(owner,view,push=true){clearNotice(owner);if(push&&state.views[owner]!==view)state.stacks[owner].push(state.views[owner]);state.views[owner]=view;state.confirm=null;}
  function target(owner){return board?'tools':owner;}
  function open(owner,view){const next=target(owner);go(next,view);return next;}
  function beginReminder(owner,id=''){
    const row=state.data.reminders.find(item=>item.id===id);
    state.drafts[owner]=row?clone(row):{id:'',title:'',kind:'water',time:'09:00',weekdays:[1,2,3,4,5,6,7],enabled:true,preferSystem:false,scheduled:false};
    state.bases[owner]=clone(state.drafts[owner]);go(owner,'reminder-form');
  }
  function setPreview(owner,kind,incoming){
    state.pending[owner]={kind,incoming:clone(incoming),revision:state.revision};state.checks[owner]=false;state.goalAck[owner]=false;state.healthChoices[owner]={};
    recompute(owner);go(owner,kind==='restore'?'restore-preview':kind==='health'?'health-preview':'merge-preview');
  }
  function recompute(owner){const pending=state.pending[owner];if(!pending)return;state.preview[owner]=pending.kind==='restore'?sample.restore(state.data,pending.incoming):pending.kind==='health'?sample.healthPreview(state.data,pending.incoming,state.healthChoices[owner]):sample.merge(state.data,pending.incoming,state.selected[owner]);}
  function applyScene(){
    for(const timer of pendingTimers.values())clearTimeout(timer);pendingTimers.clear();state=initial();
    if(scene==='empty')state.data.reminders=[];
    if(scene==='denied')state.notification='denied';
    if(scene==='unsupported')state.notification='unsupported';
    if(scene==='schedule-fail'){state.data.reminders.filter(row=>row.enabled).forEach(row=>{row.scheduled=false;});notify('tools','规则已保存，系统排程没有完成，当前使用今日页提醒。可以重试系统排程。');}
    if(['edit','error'].includes(scene))beginReminder('tools','r1');
    if(['backup','invalid','long'].includes(scene))state.views.tools='backup';
    if(['restore','legacy','long'].includes(scene))setPreview('tools','restore',sample.backup(scene==='legacy'));
    if(scene==='transfer')state.views.tools='transfer';
    if(['merge','stale'].includes(scene)){state.selected.tools={goals:true,health:true,plans:true,series:true,states:true};setPreview('tools','transfer',sample.transfer());if(scene==='stale'){state.revision++;state.data.plans.push({id:'recent-plan',day:'2026-12-12',title:'刚在今日页新增的计划',done:false});}}
    if(scene==='health'){state.healthAuthorized=true;setPreview('tools','health',sample.candidates());}
    if(scene==='health-empty'){state.healthAuthorized=true;state.views.tools='health-empty';}
    if(scene==='health-denied'){state.views.tools='health';notify('tools','没有取得睡眠或运动的只读权限。可以重新申请，或从兼容文件导入。');}
    if(scene==='health-error'){state.views.tools='health';notify('tools','系统健康读取失败，尚未导入任何记录。请稍后重试或从文件导入。');}
    if(scene==='health-unavailable'){state.healthAvailable=false;state.views.tools='health';}
    if(scene==='goals')state.views.tools='goals';
    if(scene==='long'){state.data.reminders[0].title='每天工作间隙记得起来喝一杯水，顺便活动一下肩颈';}
  }
  if(!restored)applyScene();
  state.busy={settings:false,tools:false};
  function persist(){
    try{const stored=JSON.parse(sessionStorage.getItem(storeKey)||'{}');stored[scene]=state;sessionStorage.setItem(storeKey,JSON.stringify(stored));}catch{}
    const address=new URL(location.href);address.searchParams.delete('snapshot');address.searchParams.set('scene',scene);address.searchParams.set('theme',dark()?'dark':'light');address.searchParams.set('width',width);try{history.replaceState(null,'',address);}catch{}
    if(board)for(const phone of phones){const owner=phone.dataset.settings;const params=new URLSearchParams({scene,theme:dark()?'dark':'light',width,snapshot:JSON.stringify(state)});board.querySelector(`[data-open="${owner}"]`).href=`${owner==='settings'?'settings.html':'data-tools.html'}?${params}`;}
  }
  function bars(){return `<div class="status" aria-hidden="true"><span>9:41</span><div>${['wifi','single-card','dual-card','battery'].map(name=>`<img src="assets/statusbar-${name}-${dark()?'dark':'light'}.png" alt="">`).join('')}</div></div>`;}
  function header(title,extra=''){return `<header class="page-head">${button('back',icon('back'),'back','aria-label="返回上一页"')}<h1 tabindex="-1">${title}</h1>${extra}</header>`;}
  function footer(action,label,secondary='',disabled=false,danger=false){return `<div class="action-footer">${button(action,label,`primary${danger?' danger':''}`,disabled?'disabled':'')}${secondary}</div>${system}`;}
  function link(action,label){return button(action,`${label}${icon('right')}`,'text-link');}
  function row(action,title,detail='',value='',cls=''){return button(action,`<span><strong>${title}</strong>${detail?`<small>${detail}</small>`:''}</span>${value?`<span class="value">${value}</span>`:''}${icon('right')}`,`setting-row ${cls}`);}
  const line=(label,value)=>`<div class="summary-line"><span>${label}</span><span>${value}</span></div>`;
  function check(action,label,detail,checked,cls='',count=''){return button(action,`<span class="check-box">${checked?icon('check'):''}</span><span class="check-copy">${label}${detail?`<small>${detail}</small>`:''}</span>${count?`<span class="count">${count}</span>`:''}`,`check-row ${cls}`,`role="checkbox" aria-checked="${checked}"`);}
  function status(title,text,warning=false){return `<section class="status-block${warning?' warning':''}"><strong>${title}</strong><p>${text}</p></section>`;}
  function notificationMode(rule){return !rule.enabled?'已暂停':state.notification==='granted'&&rule.preferSystem&&rule.scheduled?'系统提醒':'今日页提醒';}
  function mainSettings(){
    const active=state.data.reminders.filter(row=>row.enabled).length;
    const main=row('open:account','本机使用','账号用于个人菜谱与照片','未登录','account-entry')+
      `<h2 class="group-title">日常</h2><div class="group">${row('open:goals','每日目标',`饮水 ${state.data.goals.waterMl/1000} L · 睡眠 ${state.data.goals.sleepMinutes/60} 小时 · 运动 ${state.data.goals.workoutMinutes} 分钟`)}${row('open:reminders','提醒',`${active} 条已启用 · ${state.notification==='granted'?'可使用系统提醒':'今日页提醒'}`)}${row('open:health','健康数据','系统只读授权 · 导入前预览')}</div>`+
      `<h2 class="group-title">资料</h2><div class="group">${row('open:backup','备份与迁移','完整备份 · 恢复 · 分类换机')}${row('open:sync','数据与同步','公共菜谱 · 服务地址')}</div>`+
      `<h2 class="group-title">应用</h2><div class="group">${row('existing-plans','生活与计划','查看已确认的状态、日历和习惯页面')}${row('open:about','关于','隐私与数据 · 使用规则')}</div><p class="footnote">健康、计划和短记保存在本机。导出文件前可以查看包含的资料。</p>`;
    return header('设置')+content(main,'设置分组入口')+system;
  }
  function reminders(){
    const permission=state.notification==='granted'?status('系统通知已开启','支持系统排程的提醒可在应用外送达。每条提醒下方显示当前生效方式。'):state.notification==='unsupported'?status('使用今日页提醒','这台设备未提供系统提醒能力。到期后，打开今日页即可处理。'):status('系统通知未开启','已启用的规则仍在今日页显示；应用关闭时不会通过系统送达。',true);
    const rows=state.data.reminders.map(rule=>`<div class="reminder-row">${button(`edit-reminder:${rule.id}`,`<span><strong>${escape(rule.title)}</strong><small>${rule.time} · ${frequency(rule.weekdays)}<br>${notificationMode(rule)}</small></span>${icon('right')}`,'reminder-copy')}${button(`toggle-reminder:${rule.id}`,'<span class="switch-track" aria-hidden="true"></span>','switch',`role="switch" aria-checked="${rule.enabled}" aria-label="${escape(rule.title)}提醒"`)}</div>`).join('');
    return header('提醒',button('new-reminder','新增','head-action'))+content(permission+`<div class="group">${rows||'<div class="empty-state"><h2>还没有提醒</h2><p>选一个时间，提醒自己喝水、<br>活动或准备睡觉。</p></div>'}</div>`+(state.notification!=='unsupported'?link('notification-settings','系统通知设置'):'')+(state.notification==='granted'&&state.data.reminders.some(row=>row.enabled&&!row.scheduled)?link('retry-schedule','重新同步系统排程'):'')+'<p class="form-note">提醒时间按设备当地时间。进入记录、稍后 10 分钟和忽略本次，都不会自动新增健康记录。</p>','提醒规则与生效方式')+footer('new-reminder','新增提醒');
  }
  function reminderForm(owner){const draft=state.drafts[owner];
    const main=`<label class="field"><span>提醒名称</span><input data-field="title" type="text" value="${escape(draft.title)}" placeholder="例如：记得喝一杯水" aria-label="提醒名称"></label><label class="field"><span>类型</span><select data-field="kind" aria-label="提醒类型">${Object.entries(kindNames).map(([key,label])=>`<option value="${key}" ${key===draft.kind?'selected':''}>${label}</option>`).join('')}</select></label><label class="field"><span>当地时间</span><input data-field="time" class="time-input" type="time" value="${draft.time}" aria-label="提醒时间"></label><h2 class="group-title">重复日</h2><div class="weekday-picks" role="group" aria-label="提醒重复日">${[1,2,3,4,5,6,7].map(n=>button(`weekday:${n}`,'一二三四五六日'[n-1],'',`aria-pressed="${draft.weekdays.includes(n)}" aria-label="星期${'一二三四五六日'[n-1]}"`)).join('')}</div>${link('everyday','每天')}${status('保存后的提醒方式',!draft.enabled?'这条规则当前暂停，保存修改后仍为暂停。':state.notification==='granted'?'保存后更新系统排程，原时间与重复日的排程会被替换。':'先保存为今日页提醒。开启系统通知后可重新启用系统排程。')}<p class="form-note">至少选择一个重复日。修改规则只影响提醒，不改变已保存的饮水、睡眠或运动记录。</p>`;
    return header(draft.id?'编辑提醒':'新增提醒')+content(main,'提醒名称时间与频率')+footer('save-reminder',draft.id?'保存修改并更新排程':'保存提醒','',state.busy[owner]);
  }
  function goals(){const rules=[['waterMl','饮水',250,500,5000,'mL','500–5000 mL · 每次 250 mL'],['sleepMinutes','睡眠',30,240,720,'分钟','4–12 小时 · 每次 30 分钟'],['workoutMinutes','运动',5,10,120,'分钟','10–120 分钟 · 每次 5 分钟']];
    const main='<p class="intro">调整后即保存，只改变每日目标，已有记录保留。</p>'+rules.map(([key,label,step,min,max,unit,hint])=>`<section class="goal-row"><div class="goal-heading"><h2>${label}</h2><strong>${key==='sleepMinutes'?`${state.data.goals[key]/60} 小时`:`${state.data.goals[key]} ${unit}`}</strong></div><div class="goal-stepper">${button(`goal:${key}:${-step}`,icon('minus'),'',`aria-label="减少${label}目标" ${state.data.goals[key]<=min?'disabled':''}`)}<span>${hint}</span>${button(`goal:${key}:${step}`,icon('plus'),'',`aria-label="增加${label}目标" ${state.data.goals[key]>=max?'disabled':''}`)}</div></section>`).join('')+link('reset-goals','恢复默认目标');
    return header('每日目标')+content(main,'每日目标调整')+system;
  }
  function backupPage(){return header('备份与迁移')+content('<p class="intro">完整保存这台设备的资料，或选择部分生活资料带到另一台设备。</p><h2 class="group-title">本机完整备份</h2><div class="group">'+row('export:backup','导出备份文件','记录、餐食进度、收藏、本机菜谱、目标与生活资料')+row('choose:restore','从备份恢复','先对比，再整体替换备份提供的资料')+'</div><h2 class="group-title">迁移生活资料</h2><div class="group">'+row('open:transfer','按类别导出或导入','目标、健康、计划、习惯打卡、状态与短记')+'</div>'+status('两种操作的区别','恢复备份会覆盖；分类迁移会合并，冲突内容保留本机。账号、服务地址和系统权限不通过生活迁移文件带走。')+'<p class="footnote">文件可能包含健康记录与短记，请自行选择保存或分享的位置。</p>','完整备份与分类迁移入口')+system;}
  function fakePicker(owner){const kind=state.pending[owner]?.pickerKind||'restore';return header('选择文件')+content('<p class="intro">以下为设计样例文件，选择后先查看预览。</p><div class="fake-picker">'+row(`pick:${kind}:standard`,kind==='restore'?'贪狼化忌备份-2026-12-10.json':'一人食生活迁移-v1.json',kind==='restore'?'完整备份 · 版本 3':'分类生活资料 · 版本 1')+(kind==='restore'?row('pick:restore:legacy','旧设备备份-v2.json','未包含的生活类别将保留本机'):'')+row(`pick:${kind}:invalid`,'无法识别的文件.json','演练不兼容文件反馈')+'</div>','样例文件选择')+footer('cancel-picker','取消选择');}
  function restorePreview(owner){const preview=state.preview[owner];const incoming=state.pending[owner].incoming;const stale=state.pending[owner].revision!==state.revision;
    const file=scene==='long'?'贪狼化忌-旧手机全部资料与年末整理备份-2026年12月10日-最终保存版本.json':incoming.version===2?'旧设备备份-v2.json':'贪狼化忌备份-2026-12-10.json';
    const main=`<p class="file-name">${file}</p><p class="file-meta">样例文件 · 备份版本 ${incoming.version}</p>${stale?status('本机资料已更新','当前比较已过期，请刷新预览后重新核对并确认。',true):status(`${preview.reduced} 类资料数量减少`,`${preview.changedGoals} 项每日目标有变化。数量相同的类别，内容仍按备份替换。`,preview.reduced>0)}<table class="compare-table"><thead><tr><th>资料</th><th>本机</th><th>恢复后</th></tr></thead><tbody>${preview.rows.map(row=>`<tr><td>${row.label}</td><td>${row.before}</td><td class="${row.after<row.before?'reduced':''}">${row.after}${row.preserved?'<small>旧备份未含，保留本机</small>':''}</td></tr>`).join('')}</tbody></table><h2 class="group-title">恢复后的每日目标</h2><div class="summary-list">${line('饮水',`${preview.next.goals.waterMl} mL`)}${line('睡眠',`${preview.next.goals.sleepMinutes/60} 小时`)}${line('运动',`${preview.next.goals.workoutMinutes} 分钟`)}</div>${status('提醒与账号',preview.remindersSupplied?'备份内的提醒恢复后全部暂停，需要逐条重新启用。账号与服务地址保留。':'旧备份没有提醒规则，保留本机现有启停状态。账号与服务地址保留。')}${link('export:before-restore','先导出当前本机备份')}${check('restore-ack','我已了解恢复后不可撤销','本机资料将按以上结果替换，不与当前记录合并。',state.checks[owner],'ack')}${stale?link('refresh-preview','刷新比较并重新确认'):''}`;
    return header('恢复备份预览')+content(main,'完整恢复前后对比')+footer(stale?'refresh-preview':'confirm-restore',stale?'刷新比较':'覆盖并恢复',button('cancel-preview','取消恢复','secondary'),!stale&&!state.checks[owner],!stale);
  }
  function categoryCount(key,data=state.data){return key==='goals'?'1 组':key==='series'?`${data.series?.length||0} 个 · ${data.occurrences?.length||0} 次打卡`:`${data[key]?.length||0} ${key==='states'?'天':key==='plans'?'项':'条'}`;}
  function transferPage(owner){const selected=state.selected[owner];const names=Object.keys(categoryNames).filter(key=>selected[key]);
    const main='<p class="intro">选择要导出或接收的类别。重复事项与所属打卡一起迁移。</p><div class="group">'+Object.entries(categoryNames).map(([key,name])=>check(`category:${key}`,name,'',selected[key],'',categoryCount(key))).join('')+'</div>'+status('文件包含什么',names.length?`已选择：${names.map(key=>categoryNames[key]).join('、')}。`:'尚未选择类别。健康记录和短记由你自行决定是否带走。')+'<p class="form-note">迁移文件不包含账号令牌、服务地址、系统授权、提醒排程、私有照片链接或烹饪中的进度。需要完整保留本机资料时，请导出完整备份。</p>';
    return header('迁移生活资料')+content(main,'迁移类别选择')+footer('export:transfer','导出所选类别',button('choose:transfer','选择迁移文件','secondary'),!names.length);
  }
  function rowDescription(item){const row=item.row;const type=item.category;if(type==='health')return `${row.day} · ${row.kind==='water'?`饮水 ${row.amount} mL`:row.kind==='sleep'?`睡眠 ${row.amount} 分钟`:`${row.label} ${row.amount} 分钟`}`;if(type==='states')return `${row.day} · 状态与短记`;if(type==='occurrences')return `${row.day} · 习惯打卡`;return `${row.day?row.day+' · ':''}${row.title||''}`;}
  function mergePreview(owner){const pending=state.pending[owner];const preview=state.preview[owner];const selected=state.selected[owner];const data=pending.incoming.data;const stale=pending.revision!==state.revision;const any=Object.keys(categoryNames).some(key=>selected[key]&&data[key]!==undefined);
    const main='<p class="file-name">一人食生活迁移-v1.json</p><p class="file-meta">样例文件 · 生活迁移版本 1</p>'+status('按类别合并','相同内容跳过；相同 ID 的不同内容、同日起床的睡眠冲突均保留本机。未选择类别不改动。')+(stale?status('本机资料有新变化','请刷新预览，目标覆盖的确认也需重新勾选。',true):'')+'<div class="group">'+Object.entries(categoryNames).map(([key,name])=>data[key]!==undefined?check(`category:${key}`,name,'文件中包含',selected[key],'',categoryCount(key,data)):`<div class="summary-line"><span>${name}</span><span>文件未包含</span></div>`).join('')+'</div>'+`<div class="preview-counts"><div><b>${preview.added}</b><span>新增记录</span></div><div><b>${preview.duplicates}</b><span>相同跳过</span></div><div><b>${preview.conflicts}</b><span>冲突保留本机</span></div></div>`+
      (preview.detail.length?`<details open><summary>核对新增、重复与冲突</summary>${preview.detail.map(item=>`<div class="detail-block"><strong>${escape(rowDescription(item))}</strong><small>${item.status==='added'?'新增':item.status==='duplicate'?'重复':'冲突'} · ${item.reason}${item.row.source?`<br>来源 ${escape(item.row.source)}${item.row.zoneId?' · '+escape(item.row.zoneId):''}`:''}</small></div>`).join('')}</details>`:'<p class="form-note">尚未选择文件中包含的类别。</p>')+
      (selected.goals&&data.goals?`<h2 class="group-title">每日目标会被覆盖</h2><div class="summary-list">${line('饮水',`${state.data.goals.waterMl} → ${data.goals.waterMl} mL`)}${line('睡眠',`${state.data.goals.sleepMinutes/60} → ${data.goals.sleepMinutes/60} 小时`)}${line('运动',`${state.data.goals.workoutMinutes} → ${data.goals.workoutMinutes} 分钟`)}</div>${check('goal-ack','采用文件中的每日目标','只覆盖这三项目标，现有健康记录保留。',state.goalAck[owner],'ack')}`:'')+'<p class="form-note">合并成功后才更新本机资料。本次没有勾选的类别保留原样。</p>';
    return header('迁移导入预览')+content(main,'分类迁移合并预览')+footer(stale?'refresh-preview':'confirm-merge',stale?'刷新预览':`确认合并${preview.added?' '+preview.added+' 项':''}`,button('cancel-preview','取消导入','secondary'),!stale&&(!any||selected.goals&&data.goals&&!state.goalAck[owner]));
  }
  function healthPage(){return header('健康数据')+content('<p class="intro">从系统读取睡眠与运动，核对后再保存到本机。</p>'+status(state.healthAvailable?(state.healthAuthorized?'已取得只读授权':'尚未读取系统健康'):'设备未提供系统健康服务',state.healthAvailable?'读取近 31 天的睡眠和运动，每类最多 100 条；需要设备服务、应用资质和你的授权。':'可以手动记录，或选择兼容的生活迁移文件导入。')+link('read-health','请求只读授权并读取')+link('health-file','从兼容文件导入')+(state.healthAuthorized?link('revoke-health','撤销系统健康授权'):'')+'<p class="form-note">只读取，不写回系统健康。撤销授权后停止读取，已经确认保存的本机记录仍可查看。</p>','健康来源与授权')+system;}
  function healthPreview(owner){const pending=state.pending[owner];const preview=state.preview[owner];const stale=pending.revision!==state.revision;
    const main=status('系统健康读取结果','近 31 天 · 来源 HarmonyOS Health Service。睡眠按起床日归档，保留来源时区和实际分钟。')+(stale?status('本机健康记录已变化','请刷新预览后重新核对，同日冲突的选择会清空。',true):'')+`<div class="preview-counts"><div><b>${preview.added}</b><span>本次导入</span></div><div><b>${preview.duplicates}</b><span>来源重复</span></div><div><b>${preview.skipped}</b><span>暂不导入</span></div></div>`+preview.detail.map(item=>{const row=item.row;return `<section class="conflict-block"><h2>${row.day} · ${row.kind==='sleep'?'睡眠':'运动'}</h2><p>${row.kind==='sleep'?`${row.start} — ${row.end} · `:''}${row.amount} 分钟<br>${escape(row.source)} · ${escape(row.zoneId||'')}</p>${item.duplicate?'<p>同一来源已保存，这条会跳过。</p>':item.conflicts.length?`<p>本机已有：${item.conflicts.map(old=>`${old.kind==='sleep'?'睡眠':escape(old.label)} ${old.amount} 分钟 · ${escape(old.source||'手动记录')}`).join('；')}</p>${check(`health-choice:${row.id}`,row.kind==='sleep'?'采用这条设备睡眠':'另存这条设备运动',row.kind==='sleep'?`将替换当日起床日的 ${item.conflicts.length} 条本机睡眠。`:'保留手记，另加一条设备运动，两条都会计入当天合计。',!!state.healthChoices[owner][row.id],'ack')}`:'<p>没有同日冲突，将新增到本机。</p>'}</section>`;}).join('')+status('本次确认后的变化',`新增 ${preview.added} 条；替换本机睡眠 ${preview.replaced} 条；来源重复跳过 ${preview.duplicates} 条；未选择的冲突暂不导入。`);
    return header('健康导入预览')+content(main,'健康来源与冲突选择')+footer(stale?'refresh-preview':'confirm-health',stale?'刷新预览':`确认导入 ${preview.added} 条`,button('cancel-preview','丢弃预览','secondary'),!stale&&!preview.added);
  }
  function exportPage(owner){const result=state.result[owner];return header('文件已准备好')+content(`<div class="result-state"><h2>请选择保存位置</h2><p>当前为样例流程，尚未保存文件。</p></div><p class="file-name">${result.filename}</p><div class="summary-list">${result.lines.map(([label,value])=>line(label,value)).join('')}</div><p class="form-note">文件包含所选资料，请保存到你信任的位置。</p>`,'导出范围确认')+footer('save-file','选择位置并保存',button('cancel-export','取消导出','secondary'));}
  function resultPage(owner){const result=state.result[owner];return header('操作结果')+content(`<div class="result-state"><h2>${result.title}</h2><p>${result.text}</p></div>${result.lines?`<div class="summary-list">${result.lines.map(([label,value])=>line(label,value)).join('')}</div>`:''}`,'操作结果摘要')+footer(`result-back:${result.back||'backup'}`,'完成',result.repeat?button('repeat-transfer','再次导入同一文件','secondary'):'');}
  function simplePage(owner,view){
    if(view==='notification-settings')return header('系统通知设置')+content(status('系统授权步骤示意','实际 App 会打开系统通知设置。此处只改变设计样例的授权状态。')+line('当前通知状态',state.notification==='granted'?'已开启':'未开启')+'<p class="form-note">开启后仍需将已启用的规则同步到系统。若排程失败，规则会继续作为今日页提醒。</p>','通知设置示意')+footer('grant-notification','模拟开启并同步提醒',button('deny-notification','保持未开启','secondary'));
    if(view==='health-empty')return header('健康数据')+content('<div class="empty-state"><h2>这次没有可导入的记录</h2><p>系统没有返回近 31 天的睡眠或运动。<br>可以稍后重试，也可以从文件导入。</p></div>','健康空记录')+footer('read-health','重新读取',button('health-file','从兼容文件导入','secondary'));
    if(view==='sync')return header('数据与同步')+content(status('公共菜谱',state.catalogUpdated?'样例菜谱已刷新，缓存可离线使用。':'使用已保存的公共菜谱；刷新失败时继续使用缓存。')+link('refresh-catalog','立即刷新公共菜谱')+row('open:service','服务地址',escape(state.address))+'<p class="form-note">公共菜谱从这个地址更新。健康、计划与短记仍保存在本机。</p>','公共菜谱与服务地址')+system;
    if(view==='service')return header('服务地址')+content(`<label class="field"><span>服务地址</span><input data-field="address" type="url" value="${escape(state.drafts[owner].address)}" aria-label="服务地址"></label>${status('修改地址的影响','更换地址会清除当前登录状态，并切换到该地址自己的菜谱缓存。生活记录保留。')}`,'修改服务地址')+footer('save-service','保存地址');
    if(view==='account')return header('账号')+content(status('未登录','本机记录、计划、提醒和资料迁移可以直接使用。账号用于保存个人菜谱与照片。')+row('existing-login','账号与登录','打开现有登录／注册稿','未登录')+row('existing-login','我的菜谱','登录后管理个人菜谱与照片','去登录')+'<p class="form-note">这里接续现有账号预览，视觉将在后续批次统一。本轮不模拟真实登录。</p>','账号范围说明')+system;
    if(view==='about')return header('关于')+content('<h2 class="group-title">贪狼化忌</h2><p class="intro">一个人也要好好吃饭。</p>'+row('open:privacy','隐私与数据','查看本机资料与账号服务的范围')+row('open:rules','使用规则','记录、文件与设备能力')+line('视觉版本','V4.1'),'关于与数据说明')+system;
    return header(view==='privacy'?'隐私与数据':'使用规则')+content(status('本机生活资料','健康记录、计划、状态与短记保存在本机。导出文件由你选择位置；迁移不带走令牌和系统授权。')+status('账号与设备能力','个人菜谱与照片使用你配置的账号服务。系统通知和健康读取需要设备支持与授权。'),'资料范围说明')+system;
  }
  function renderView(owner){const view=state.views[owner];if(state.busy[owner])return header('正在处理')+content('<div class="busy-status" role="status"><h2>正在处理样例资料…</h2><p class="form-note">请稍候，完成后显示结果。</p></div>','处理进度')+system;
    const views={settings:mainSettings,reminders, 'reminder-form':()=>reminderForm(owner),goals,backup:backupPage,transfer:()=>transferPage(owner),picker:()=>fakePicker(owner),'restore-preview':()=>restorePreview(owner),'merge-preview':()=>mergePreview(owner),health:healthPage,'health-preview':()=>healthPreview(owner),export:()=>exportPage(owner),result:()=>resultPage(owner)};
    return (views[view]||(()=>simplePage(owner,view)))();}
  function mutated(owner,callback){if(state.failNext){state.failNext=false;notify(owner,'这次写入没有成功，内容和选择已保留，请重试。');return false;}callback();state.revision++;return true;}
  function startBusy(owner,callback){state.busy[owner]=true;render();const timer=setTimeout(()=>{pendingTimers.delete(owner);state.busy[owner]=false;callback();render();},450);pendingTimers.set(owner,timer);}
  function clearPending(owner){state.pending[owner]=null;state.preview[owner]=null;state.checks[owner]=false;state.goalAck[owner]=false;state.healthChoices[owner]={};}
  function staleCheck(owner){const pending=state.pending[owner];if(pending&&pending.revision!==state.revision){state.checks[owner]=false;state.goalAck[owner]=false;notify(owner,'本机资料在预览后发生变化，请刷新预览后重新确认。');return false;}return true;}
  function requestLeave(owner,key){const dirty=state.views[owner]==='reminder-form'||state.views[owner]==='service';if(dirty&&!same(state.drafts[owner],state.bases[owner])){state.discard={owner,key};render();phones.find(phone=>phone.dataset.settings===owner)?.querySelector('[data-action="keep-editing"]')?.focus({preventScroll:true});return true;}return false;}
  function act(owner,key,approved=false){
    const [action,...parts]=key.split(':');const id=parts.join(':');const oldView=state.views[owner];
    if(state.busy[owner])return;
    if(['back','open'].includes(action)&&!approved&&requestLeave(owner,key))return;
    if(action==='open'&&board&&owner==='settings'&&!approved&&requestLeave('tools',key))return;
    clearNotice(owner);
    switch(action){
      case 'back': {
        if(state.confirm?.owner===owner){state.confirm=null;break;}
        const parent={reminders:'settings',goals:'settings',backup:'settings',health:'settings',sync:'settings',account:'settings',about:'settings','reminder-form':'reminders',transfer:'backup','restore-preview':'backup','merge-preview':'transfer','health-preview':'health','health-empty':'health','notification-settings':'reminders',service:'sync',privacy:'about',rules:'about',picker:state.pending[owner]?.pickerKind==='restore'?'backup':'transfer',export:state.result[owner]?.exportBack||'backup',result:state.result[owner]?.back||'backup'};
        if(['restore-preview','merge-preview','health-preview','picker'].includes(oldView))clearPending(owner);
        if(oldView==='settings'){location.href='review.html';return;}
        state.views[owner]=parent[oldView]||'settings';state.stacks[owner]=[];state.drafts[owner]=null;state.bases[owner]=null;break;}
      case 'open':{const next=target(owner);if(id==='service'){state.drafts[next]={address:state.address};state.bases[next]=clone(state.drafts[next]);}go(next,id);break;}
      case 'new-reminder':beginReminder(owner);break;
      case 'edit-reminder':beginReminder(owner,id);break;
      case 'weekday':{const draft=state.drafts[owner];const n=Number(id);draft.weekdays=draft.weekdays.includes(n)?draft.weekdays.filter(day=>day!==n):draft.weekdays.concat(n).sort((a,b)=>a-b);break;}
      case 'everyday':state.drafts[owner].weekdays=[1,2,3,4,5,6,7];break;
      case 'save-reminder':{const draft=state.drafts[owner];if(!draft.title.trim()||!clock(draft.time)||!draft.weekdays.length){notify(owner,'请填写提醒名称、有效时间，并至少选择一个重复日。');break;}
        startBusy(owner,()=>{const old=state.data.reminders.find(row=>row.id===draft.id);if(draft.id&&!same(old,state.bases[owner])){notify(owner,'这条提醒已更新，请返回重新打开。填写内容已保留。');return;}
          if(mutated(owner,()=>{const rule={...clone(draft),id:draft.id||`reminder-${Date.now()}`,title:draft.title.trim(),preferSystem:draft.enabled&&state.notification==='granted',scheduled:draft.enabled&&state.notification==='granted'};state.data.reminders=state.data.reminders.filter(row=>row.id!==rule.id).concat(rule);})){state.drafts[owner]=null;state.bases[owner]=null;go(owner,'reminders',false);notify(owner,'提醒已保存，'+(draft.enabled?state.notification==='granted'?'系统排程已更新。':'当前使用今日页提醒。':'仍为暂停。'),'success');}});return;}
      case 'toggle-reminder':{const row=state.data.reminders.find(rule=>rule.id===id);if(!row)break;const before=clone(row);startBusy(owner,()=>{if(mutated(owner,()=>{row.enabled=!before.enabled;row.preferSystem=row.enabled&&state.notification==='granted';row.scheduled=row.preferSystem;}))notify(owner,row.enabled?`已启用${notificationMode(row)}。`:'已暂停，待发送排程已取消。','success');});return;}
      case 'notification-settings':go(owner,'notification-settings');break;
      case 'grant-notification':state.notification='granted';state.data.reminders.forEach(row=>{row.preferSystem=row.enabled;row.scheduled=row.enabled;});state.revision++;go(owner,'reminders',false);notify(owner,'样例通知已开启，已启用规则已同步系统排程。','success');break;
      case 'deny-notification':state.notification='denied';state.data.reminders.forEach(row=>{row.preferSystem=false;row.scheduled=false;});state.revision++;go(owner,'reminders',false);notify(owner,'保持今日页提醒。应用关闭时不会通过系统送达。','success');break;
      case 'goal':{const [goal,delta]=parts;const next={...state.data.goals,[goal]:state.data.goals[goal]+Number(delta)};if(!sample.validateGoals(next))break;if(mutated(owner,()=>{state.data.goals=next;}))notify(owner,'每日目标已保存。','success');break;}
      case 'reset-goals':state.confirm={owner,kind:'reset-goals'};break;
      case 'choose':state.pending[owner]={pickerKind:id};go(owner,'picker');break;
      case 'pick':{const [kind,variant]=parts;if(variant==='invalid'){clearPending(owner);go(owner,kind==='restore'?'backup':'transfer',false);notify(owner,'文件类型、版本或字段不兼容，原资料未改变。请选择有效文件。');break;}try{if(kind==='restore')setPreview(owner,'restore',sample.backup(variant==='legacy'));else setPreview(owner,'transfer',sample.transfer());}catch(error){notify(owner,error.message);}break;}
      case 'cancel-picker':{const kind=state.pending[owner]?.pickerKind;clearPending(owner);go(owner,kind==='restore'?'backup':'transfer',false);notify(owner,'已取消选择，资料未改变。','success');break;}
      case 'category':state.selected[owner][id]=!state.selected[owner][id];state.goalAck[owner]=false;if(state.pending[owner]?.kind==='transfer')recompute(owner);break;
      case 'restore-ack':state.checks[owner]=!state.checks[owner];break;
      case 'goal-ack':state.goalAck[owner]=!state.goalAck[owner];break;
      case 'refresh-preview':state.pending[owner].revision=state.revision;state.checks[owner]=false;state.goalAck[owner]=false;state.healthChoices[owner]={};recompute(owner);notify(owner,'预览已更新，请重新核对并确认。','success');break;
      case 'confirm-restore':if(!state.checks[owner]||!staleCheck(owner))break;startBusy(owner,()=>{if(!staleCheck(owner))return;const preview=sample.restore(state.data,state.pending[owner].incoming);if(mutated(owner,()=>{state.data=preview.next;})){clearPending(owner);state.result[owner]={title:'备份已恢复',text:'样例资料已按预览替换。账号与服务地址保留。请核对提醒的启停状态。',back:'backup'};go(owner,'result',false);}});return;
      case 'confirm-merge':{const pending=state.pending[owner];const categories=state.selected[owner];if(!pending||!Object.keys(categoryNames).some(cat=>categories[cat]&&pending.incoming.data[cat]!==undefined)||categories.goals&&pending.incoming.data.goals&&!state.goalAck[owner])break;if(!staleCheck(owner))break;startBusy(owner,()=>{if(!staleCheck(owner))return;const preview=sample.merge(state.data,pending.incoming,categories);if(mutated(owner,()=>{state.data=preview.next;})){const repeat=clone(pending.incoming);clearPending(owner);state.result[owner]={title:'迁移资料已合并',text:'样例结果：所选类别已处理，其他资料保留。',lines:[['新增',`${preview.added} 项`],['相同跳过',`${preview.duplicates} 项`],['冲突保留本机',`${preview.conflicts} 项`]],back:'transfer',repeat};go(owner,'result',false);}});return;}
      case 'repeat-transfer':{const repeat=state.result[owner].repeat;setPreview(owner,'transfer',repeat);break;}
      case 'cancel-preview':{const kind=state.pending[owner]?.kind;clearPending(owner);go(owner,kind==='restore'?'backup':kind==='health'?'health':'transfer',false);notify(owner,'已取消，资料未改变。','success');break;}
      case 'export':{const full=id!=='transfer';const names=Object.keys(categoryNames).filter(cat=>state.selected[owner][cat]);if(!full&&!names.length){notify(owner,'至少选择一类要导出的资料。');break;}state.checks[owner]=false;state.result[owner]={filename:full?'贪狼化忌备份.json':'一人食生活迁移-v1.json',lines:full?[['健康记录',`${state.data.health.length} 条`],['餐食与进度',`${state.data.meals.length} 餐`],['计划与重复事项',`${state.data.plans.length} 项 · ${state.data.series.length} 个系列`],['状态与短记',`${state.data.states.length} 天`],['提醒规则',`${state.data.reminders.length} 条`]]:names.map(cat=>[categoryNames[cat],categoryCount(cat)]),exportBack:id==='before-restore'?'restore-preview':full?'backup':'transfer'};go(owner,'export');break;}
      case 'save-file':startBusy(owner,()=>{if(state.failNext){state.failNext=false;notify(owner,'样例文件未能保存，请重试或取消；尚未完成导出。');return;}const prior=state.result[owner];state.result[owner]={title:'样例保存流程已完成',text:'实际 App 会将文件保存到你选择的位置。本评审没有生成真实备份文件。',back:prior.exportBack};go(owner,'result',false);});return;
      case 'cancel-export':{const next=state.result[owner].exportBack;go(owner,next,false);notify(owner,'已取消导出。','success');break;}
      case 'result-back':go(owner,id,false);if(['restore-preview','merge-preview','health-preview'].includes(id)){state.checks[owner]=false;state.goalAck[owner]=false;recompute(owner);}break;
      case 'read-health':if(!state.healthAvailable){notify(owner,'这台设备没有系统健康服务，可从兼容文件导入。');break;}startBusy(owner,()=>{state.healthAuthorized=true;scene==='health-empty'?go(owner,'health-empty'):setPreview(owner,'health',sample.candidates());});return;
      case 'health-file':state.selected[owner]={goals:false,health:true,plans:false,series:false,states:false};state.pending[owner]={pickerKind:'transfer'};go(owner,'picker');break;
      case 'revoke-health':state.confirm={owner,kind:'revoke-health'};break;
      case 'health-choice':state.healthChoices[owner][id]=!state.healthChoices[owner][id];recompute(owner);break;
      case 'confirm-health':if(!staleCheck(owner)||!state.preview[owner]?.added)break;startBusy(owner,()=>{if(!staleCheck(owner))return;const preview=sample.healthPreview(state.data,state.pending[owner].incoming,state.healthChoices[owner]);if(mutated(owner,()=>{state.data=preview.next;})){clearPending(owner);state.result[owner]={title:'健康记录已导入',text:'样例记录已加入当日明细与统计，保留设备来源及实际分钟。',lines:[['导入',`${preview.added} 条`],['替换睡眠',`${preview.replaced} 条`],['来源重复跳过',`${preview.duplicates} 条`]],back:'health'};go(owner,'result',false);}});return;
      case 'refresh-catalog':startBusy(owner,()=>{state.catalogUpdated=true;notify(owner,'样例菜谱已刷新。','success');});return;
      case 'retry-schedule':startBusy(owner,()=>{state.data.reminders.forEach(row=>{row.preferSystem=row.enabled;row.scheduled=row.enabled;});state.revision++;notify(owner,'样例系统排程已重新同步。','success');});return;
      case 'save-service':{const value=state.drafts[owner].address.trim();try{const address=new URL(value);if(!['http:','https:'].includes(address.protocol)||address.username||address.password)throw Error();}catch{notify(owner,'请输入以 http:// 或 https:// 开始的有效服务地址。');break;}state.confirm={owner,kind:'service'};break;}
      case 'existing-login':location.href='existing-auth.html';return;
      case 'existing-plans':location.href='life-review.html';return;
      case 'cancel-confirm':state.confirm=null;break;
      case 'accept-confirm':{const kind=state.confirm?.kind;state.confirm=null;if(kind==='reset-goals'){if(mutated(owner,()=>{state.data.goals={waterMl:2000,sleepMinutes:480,workoutMinutes:30};}))notify(owner,'已恢复默认目标。','success');}else if(kind==='revoke-health'){state.healthAuthorized=false;clearPending(owner);notify(owner,'已撤销样例授权，已保存的本机记录仍保留。','success');}else if(kind==='service'){if(mutated(owner,()=>{state.address=state.drafts[owner].address.trim();})){state.drafts[owner]=null;state.bases[owner]=null;go(owner,'sync',false);notify(owner,'服务地址已保存，账号需重新登录。','success');}}break;}
      case 'keep-editing':state.discard=null;break;
      case 'discard-edit':{const pending=state.discard;state.discard=null;state.drafts[owner]=clone(state.bases[owner]);act(owner,pending.key,true);return;}
    }
    render();const phone=phones.find(item=>item.dataset.settings===owner);const focus=state.confirm?.owner===owner?phone?.querySelector('[data-action="cancel-confirm"]'):state.views[owner]!==oldView?phone?.querySelector('h1'):phone?.querySelector(`[data-action="${CSS.escape(key)}"]`)||phone?.querySelector('h1');focus?.focus({preventScroll:true});
  }
  function confirmation(owner){if(state.discard?.owner===owner)return '<h2>还有未保存的修改</h2><p>继续填写，或放弃这次草稿。已经保存的资料不会改变。</p><div class="confirm-buttons">'+button('keep-editing','继续填写')+button('discard-edit','放弃修改')+'</div>';
    const kind=state.confirm?.kind;if(!kind||state.confirm.owner!==owner)return '';
    const title=kind==='reset-goals'?'恢复默认目标？':kind==='revoke-health'?'撤销健康读取授权？':'更换服务地址？';
    const text=kind==='reset-goals'?'目标改为饮水 2 L、睡眠 8 小时、运动 30 分钟，已有记录保留。':kind==='revoke-health'?'停止读取系统健康，已经确认导入的本机记录会保留。':'当前登录状态会清除，并切换到新地址的菜谱缓存。本机生活记录保留。';
    return `<h2>${title}</h2><p>${text}</p><div class="confirm-buttons">${button('cancel-confirm','取消')}${button('accept-confirm','确认')}</div>`;
  }
  function render(){const active=document.activeElement;const activeField=active?.dataset.field;const activeOwner=active?.closest('[data-settings]')?.dataset.settings;const selection=active?.selectionStart;
    for(const phone of phones){const owner=phone.dataset.settings;const view=state.views[owner];const scroll=phone.dataset.page===view?phone.querySelector('.scroll')?.scrollTop||0:0;phone.dataset.page=view;phone.dataset.theme=dark()?'dark':'light';phone.innerHTML=bars()+renderView(owner);phone.querySelector('.scroll').scrollTop=scroll;
      const html=confirmation(owner);if(html&&!state.busy[owner]){const panel=document.createElement('section');panel.className='inline-confirm';panel.setAttribute('role','region');panel.setAttribute('aria-label','操作确认');panel.innerHTML=html;phone.querySelector('.scroll').append(panel);phone.querySelector('.action-footer')?.remove();panel.scrollIntoView({block:'nearest'});}
      if(state.notices[owner]){const note=document.createElement('p');note.className='notice'+(state.noticeTypes[owner]==='success'?' success':'');note.setAttribute('role',state.noticeTypes[owner]==='success'?'status':'alert');note.textContent=state.notices[owner];phone.insertBefore(note,phone.querySelector('.action-footer,.system'));}
      if(owner===activeOwner&&activeField){const input=phone.querySelector(`[data-field="${activeField}"]`);input?.focus({preventScroll:true});if(input&&typeof selection==='number'&&['text','url'].includes(input.type))input.setSelectionRange(selection,selection);}
    }layout();persist();}
  function layout(){if(!board){phones[0].style.maxWidth=`${width}px`;return;}board.style.setProperty('--width',`${width}px`);board.style.setProperty('--height',`${Math.round(Number(width)*844/390)}px`);for(const phone of phones)phone.parentElement.hidden=mode!=='pair'&&mode!==phone.dataset.settings;for(const control of board.querySelectorAll('[data-view]'))control.setAttribute('aria-pressed',String(control.dataset.view===mode));board.querySelector('#settings-scene').value=scene;board.querySelector('#settings-width').value=width;board.querySelector('#settings-theme').textContent=dark()?'浅色':'深色';board.querySelector('#settings-theme').setAttribute('aria-pressed',String(dark()));}
  for(const phone of phones){phone.addEventListener('click',event=>{const control=event.target.closest('button[data-action]');if(control&&!control.disabled)act(phone.dataset.settings,control.dataset.action);});phone.addEventListener('input',event=>{const field=event.target.dataset.field;const owner=phone.dataset.settings;if(field&&state.drafts[owner]){state.drafts[owner][field]=event.target.value;persist();}});phone.addEventListener('change',event=>{const field=event.target.dataset.field;if(field&&state.drafts[phone.dataset.settings]){state.drafts[phone.dataset.settings][field]=event.target.value;persist();}});}
  if(board){board.addEventListener('click',event=>{const control=event.target.closest('button');if(!control||control.dataset.action)return;if(control.dataset.view){mode=control.dataset.view;layout();}if(control.id==='settings-theme'){theme=dark()?'light':'dark';render();}if(control.id==='settings-reset'){applyScene();render();}});board.querySelector('#settings-scene').addEventListener('change',event=>{scene=event.target.value;applyScene();render();});board.querySelector('#settings-width').addEventListener('change',event=>{width=event.target.value;layout();persist();});window.claude?.use('comments').then(comments=>{if(comments)for(const control of board.querySelectorAll('[data-comment]')){control.hidden=false;control.onclick=()=>comments.openComposer({element:control.closest('article')});}}).catch(()=>{});}
  media.addEventListener('change',()=>{if(theme==='system')render();});render();
})();
