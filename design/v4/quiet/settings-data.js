// 本批设计样例与预览计算，按现有 Journal 和 life-transfer v1 的口径展示。
(() => {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  const validDay = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)===value;
  const text = value => typeof value==='string' && value.trim().length>0;
  const int = (value,min,max) => Number.isSafeInteger(value)&&value>=min&&value<=max;
  const clock = value => typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  const includes = (rule,day) => day>=rule.startDay&&(!rule.endDay||day<=rule.endDay)&&rule.weekdays.includes((new Date(`${day}T12:00:00Z`).getUTCDay()+6)%7+1);
  const same = (a,b) => JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
  function canonical(value) {if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>[k,canonical(value[k])]));return value;}
  function local() {
    return {version:3,goals:{waterMl:2000,sleepMinutes:480,workoutMinutes:30},
      health:[{id:'water-1',kind:'water',day:'2026-12-12',amount:250,label:'',start:'',end:''},
        {id:'sleep-local',kind:'sleep',day:'2026-12-12',amount:420,label:'',start:'00:00',end:'07:00'},
        {id:'walk-local',kind:'workout',day:'2026-12-12',amount:30,label:'步行',start:'',end:''},
        {id:'health-old',kind:'workout',day:'2026-12-10',amount:20,label:'系统运动记录',start:'',end:'',source:'HarmonyOS Health Service',sourceId:'walk-1210',zoneId:'UTC+0800'}],
      plans:[{id:'plan-1',day:'2026-12-12',title:'买下周的食材',done:false},{id:'plan-2',day:'2026-12-13',title:'整理冰箱',done:false}],
      series:[{id:'walk-1',title:'午后散步',kind:'habit',startDay:'2026-12-01',endDay:'',weekdays:[2,4,6]}],
      occurrences:[{seriesId:'walk-1',day:'2026-12-08',status:'done'},{seriesId:'walk-1',day:'2026-12-10',status:'skipped'}],
      states:[{day:'2026-12-11',mood:4,energy:3,note:'晚饭后出去走了一会儿。'},{day:'2026-12-12',mood:4,energy:null,note:'今天留一点时间给自己。'}],
      reminders:[{id:'r1',title:'记得喝一杯水',kind:'water',time:'10:00',weekdays:[1,2,3,4,5,6,7],enabled:true,preferSystem:true,scheduled:true},
        {id:'r2',title:'起来活动一下',kind:'activity',time:'15:30',weekdays:[1,2,3,4,5],enabled:true,preferSystem:true,scheduled:true},
        {id:'r3',title:'准备睡觉',kind:'sleep',time:'23:00',weekdays:[1,2,3,4,5,6,7],enabled:false,preferSystem:false,scheduled:false}],
      meals:[{id:'meal-1',day:'2026-12-11',phase:'done',step:4,selected:['tomato-egg'],items:3,bought:3},{id:'meal-2',day:'2026-12-12',phase:'cook',step:2,selected:['cabbage','egg'],items:5,bought:5}],
      favorites:['tomato-egg','cabbage'],recipes:[{id:'local-soup',name:'我的蔬菜汤'}],cooking:[{id:'cook-1',day:'2026-12-11',mealId:'meal-1'}]};
  }
  function backup(legacy=false) {
    const data=local();data.health=data.health.slice(0,2);data.plans=data.plans.slice(0,1);data.meals=data.meals.slice(0,1);data.favorites=['tomato-egg'];
    data.goals={waterMl:1750,sleepMinutes:450,workoutMinutes:25};
    if(legacy) {data.version=2;for(const key of ['series','occurrences','states','reminders','recipes','cooking','goals'])delete data[key];}
    else {data.states=data.states.slice(0,1);data.occurrences=data.occurrences.slice(0,1);data.reminders.forEach(row=>{row.enabled=false;row.scheduled=false;row.preferSystem=false;});}
    return data;
  }
  function transfer() {
    const data=local();return {kind:'yewuchen-life-transfer',version:1,data:{
      goals:{waterMl:1750,sleepMinutes:450,workoutMinutes:25},
      health:[clone(data.health[0]),{id:'water-new',kind:'water',day:'2026-12-11',amount:350,label:'',start:'',end:''},
        {id:'sleep-new',kind:'sleep',day:'2026-12-12',amount:465,label:'',start:'23:00',end:'07:00',source:'sample-device',sourceId:'sleep-1212',zoneId:'Asia/Shanghai'}],
      plans:[clone(data.plans[0]),{...clone(data.plans[1]),title:'清理冰箱并整理橱柜'},{id:'plan-new',day:'2026-12-14',title:'买早餐食材',done:false}],
      series:[clone(data.series[0]),{id:'stretch-1',title:'晚间拉伸',kind:'habit',startDay:'2026-12-01',endDay:'',weekdays:[1,3,5]}],
      occurrences:[clone(data.occurrences[0]),{seriesId:'walk-1',day:'2026-12-10',status:'done'},{seriesId:'stretch-1',day:'2026-12-11',status:'done'}],
      states:[clone(data.states[0]),{...clone(data.states[1]),note:'文件里的另一段短记'},{day:'2026-12-09',mood:3,energy:null,note:'这天吃了顿热饭。'}]}};
  }
  const categoryNames={goals:'每日目标',health:'健康记录',plans:'单次计划',series:'重复事项与打卡',states:'每日状态与短记'};
  function validateGoals(value) {return !!value&&int(value.waterMl,500,5000)&&value.waterMl%250===0&&int(value.sleepMinutes,240,720)&&value.sleepMinutes%30===0&&int(value.workoutMinutes,10,120)&&value.workoutMinutes%5===0;}
  function validHealth(row) {
    if(!row||!text(row.id)||!validDay(row.day)||!int(row.amount,1,1000000)||typeof row.label!=='string'||typeof row.start!=='string'||typeof row.end!=='string'||((row.source===undefined)!==(row.sourceId===undefined))||row.source!==undefined&&(!text(row.source)||!text(row.sourceId))||row.zoneId!==undefined&&!text(row.zoneId))return false;
    return row.kind==='water'?row.amount<=2000&&!row.label&&!row.start&&!row.end:row.kind==='workout'?row.amount<=300&&text(row.label)&&!row.start&&!row.end:row.kind==='sleep'&&row.amount>=30&&row.amount<=840&&!row.label&&clock(row.start)&&clock(row.end)&&row.start!==row.end;
  }
  function validateTransfer(doc) {
    if(!doc||doc.kind!=='yewuchen-life-transfer'||doc.version!==1||!doc.data||typeof doc.data!=='object'||Array.isArray(doc.data))throw Error('文件类型或版本不兼容，请选择生活迁移 v1 文件。');
    const data=doc.data;const allowed=['goals','health','plans','series','occurrences','states'];
    if(!Object.keys(data).length||Object.keys(data).some(key=>!allowed.includes(key)))throw Error('迁移文件包含无法识别的类别。');
    if(data.goals!==undefined&&!validateGoals(data.goals))throw Error('文件中的每日目标无效。');
    for(const key of allowed.filter(key=>key!=='goals'))if(data[key]!==undefined&&!Array.isArray(data[key]))throw Error('文件字段不完整，无法预览。');
    if(data.health?.some(row=>!validHealth(row)))throw Error('健康记录的日期、用量或来源信息无效。');
    if(data.plans?.some(row=>!text(row.id)||!validDay(row.day)||!text(row.title)||typeof row.done!=='boolean'))throw Error('文件中有无效的单次计划。');
    if((data.series===undefined)!==(data.occurrences===undefined))throw Error('重复事项与打卡必须一起迁移。');
    if(data.series?.some(row=>!text(row.id)||!text(row.title)||!['habit','plan'].includes(row.kind)||!validDay(row.startDay)||row.endDay!==''&&(!validDay(row.endDay)||row.endDay<row.startDay)||!Array.isArray(row.weekdays)||!row.weekdays.length||new Set(row.weekdays).size!==row.weekdays.length||row.weekdays.some(n=>!int(n,1,7))))throw Error('文件中的重复规则无效。');
    if(new Set((data.series||[]).map(row=>row.id)).size!==(data.series||[]).length)throw Error('文件中的重复系列 ID 重复。');
    const seen=new Set();for(const occurrence of data.occurrences||[]){const rule=data.series.find(row=>row.id===occurrence.seriesId);const key=occurrence.seriesId+':'+occurrence.day;if(!rule||!validDay(occurrence.day)||!['done','skipped'].includes(occurrence.status)||!includes(rule,occurrence.day)||seen.has(key))throw Error('打卡缺少所属系列，或日期不在重复规则内。');seen.add(key);}
    if(data.states?.some(row=>!validDay(row.day)||!(row.mood===null||int(row.mood,1,5))||!(row.energy===null||int(row.energy,1,5))||typeof row.note!=='string'||row.mood===null&&row.energy===null&&!row.note.trim()))throw Error('文件中的每日状态无效。');
    return doc;
  }
  function merge(current,doc,selected) {
    validateTransfer(doc);const next=clone(current);const detail=[];const data=doc.data;const rejected=new Set();
    const add=(category,status,row,reason)=>detail.push({category,status,row:clone(row),reason});
    const mergeRows=(category,incoming,keyOf)=>{for(const row of incoming){const old=next[category].find(item=>keyOf(item)===keyOf(row));if(!old){next[category].push(clone(row));add(category,'added',row,'新增到本机');}else if(same(old,row))add(category,'duplicate',row,'内容相同，跳过');else{add(category,'conflict',row,'保留本机内容');if(category==='series')rejected.add(row.id);}}};
    if(selected.goals&&data.goals)next.goals=clone(data.goals);
    if(selected.health&&data.health)for(const row of data.health){const old=next.health.find(item=>item.id===row.id);const source=next.health.find(item=>row.source!==undefined&&row.source===item.source&&row.sourceId===item.sourceId);if(old)add('health',same(old,row)?'duplicate':'conflict',row,same(old,row)?'内容相同，跳过':'相同 ID，保留本机');else if(source)add('health','duplicate',row,'同一来源记录，跳过');else if(row.kind==='sleep'&&next.health.some(item=>item.kind==='sleep'&&item.day===row.day))add('health','conflict',row,'同日起床日已有睡眠，保留本机');else{next.health.push(clone(row));add('health','added',row,'新增到本机');}}
    if(selected.plans&&data.plans)mergeRows('plans',data.plans,row=>row.id);
    if(selected.series&&data.series){mergeRows('series',data.series,row=>row.id);for(const row of data.occurrences){if(rejected.has(row.seriesId)){add('occurrences','conflict',row,'所属系列冲突，保留本机');continue;}mergeRows('occurrences',[row],item=>item.seriesId+':'+item.day);}}
    if(selected.states&&data.states)mergeRows('states',data.states,row=>row.day);
    return {next,detail,added:detail.filter(row=>row.status==='added').length,duplicates:detail.filter(row=>row.status==='duplicate').length,conflicts:detail.filter(row=>row.status==='conflict').length};
  }
  function restore(current,incoming) {
    if(!incoming||![1,2,3].includes(incoming.version)||!Array.isArray(incoming.health)||!Array.isArray(incoming.meals)||!Array.isArray(incoming.favorites))throw Error('备份版本或内容不完整，无法恢复。');
    const next=clone(current);
    const supplied=key=>Array.isArray(incoming[key])&&(!['recipes','cooking'].includes(key)||incoming.version>=3)&&(key!=='plans'||incoming.version>=2);
    for(const key of ['health','meals','favorites','plans','series','occurrences','states','reminders','recipes','cooking'])if(supplied(key))next[key]=clone(incoming[key]);
    if(incoming.version>=3&&incoming.goals)next.goals={...next.goals,...clone(incoming.goals)};
    if(incoming.reminders)next.reminders.forEach(row=>{row.enabled=false;row.preferSystem=false;row.scheduled=false;});
    const labels={health:'健康记录',meals:'餐食与做菜进度',favorites:'收藏',plans:'单次计划',series:'重复事项',occurrences:'打卡与跳过',states:'每日状态与短记',reminders:'提醒规则',recipes:'本机菜谱',cooking:'做菜打卡'};
    const rows=Object.keys(labels).map(key=>({key,label:labels[key],before:current[key].length,after:next[key].length,preserved:!supplied(key)}));
    return {next,rows,reduced:rows.filter(row=>row.after<row.before).length,changedGoals:Object.keys(next.goals).filter(key=>next.goals[key]!==current.goals[key]).length,remindersSupplied:Array.isArray(incoming.reminders)};
  }
  function candidates() {return [{id:'health-sleep',kind:'sleep',day:'2026-12-12',amount:465,label:'',start:'23:00',end:'07:00',source:'HarmonyOS Health Service',sourceId:'sleep-1212',zoneId:'UTC+0800'},
    {id:'health-walk',kind:'workout',day:'2026-12-12',amount:35,label:'系统运动记录',start:'',end:'',source:'HarmonyOS Health Service',sourceId:'walk-1212',zoneId:'UTC+0800'},clone(local().health[3])];}
  function healthPreview(current,rows,choices={}) {
    const next=clone(current);const detail=[];let added=0,duplicates=0,replaced=0,skipped=0;
    for(const row of rows){const duplicate=current.health.some(item=>item.id===row.id||row.source!==undefined&&item.source===row.source&&item.sourceId===row.sourceId);const conflicts=current.health.filter(item=>item.day===row.day&&item.kind===row.kind&&(row.kind==='sleep'||!item.source));
      if(duplicate){duplicates++;detail.push({row,duplicate:true,conflicts:[],action:'来源重复，跳过'});continue;}
      const chosen=choices[row.id]===true;
      if(conflicts.length&&!chosen){skipped++;detail.push({row,conflicts,action:'保留本机，暂不导入'});continue;}
      if(row.kind==='sleep'&&chosen){const remove=new Set(conflicts.map(item=>item.id));next.health=next.health.filter(item=>!remove.has(item.id));replaced+=conflicts.length;}
      next.health.push(clone(row));added++;detail.push({row,conflicts,action:row.kind==='sleep'&&conflicts.length?'采用设备睡眠':conflicts.length?'另存设备运动':'新增到本机'});
    }
    return {next,detail,added,duplicates,replaced,skipped};
  }
  window.SettingsSample={clone,validDay,clock,same,local,backup,transfer,merge,restore,candidates,healthPreview,categoryNames,validateGoals};
})();
