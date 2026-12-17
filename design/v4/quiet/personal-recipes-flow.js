(() => {
  'use strict';
  const phone = document.querySelector('.private-flow');
  if (!phone) return;
  const board = document.querySelector('.personal-review');
  const samples = window.PersonalRecipeSamples;
  const copy = samples.copy;
  const query = new URLSearchParams(location.search);
  const media = matchMedia('(prefers-color-scheme: dark)');
  const scenes = {list:'我的菜谱',empty:'空列表',detail:'菜谱详情',edit:'编辑菜谱',import:'导入网址',preview:'确认导入草稿',unavailable:'来源无法解析',loading:'读取中',offline:'离线 / 列表错误','save-error':'保存失败','photo-error':'照片上传失败',auth:'登录已失效',long:'长清单 / 长菜名',limit:'账号菜谱已满'};
  const state = {scene:'list',view:'list',recipes:samples.initial(),selectedId:'private-egg',draft:null,original:null,returnView:'list',backView:'list',query:'',filter:'全部',url:'',urlError:'',notice:'',error:'',errorId:'',photoError:'',pendingPhoto:null,modal:null,busy:false,signed:true,failSave:false,failPhoto:false,theme:query.get('theme')==='dark'?'dark':board?'light':'system',width:['360','390','420'].includes(query.get('width'))?query.get('width'):'390',large:query.get('large')==='1'};
  const storageKey = 'v41-personal-recipes-v1';
  const paths = {back:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',plus:'M12 5v14M5 12h14',book:'M12 6Q7 3 3 5v15q5-2 9 1 4-3 9-1V5q-5-2-9 1v15',image:'M3 4h18v16H3Zm0 13 6-7 5 5 3-3 4 5M16 8h.01',link:'m10 14 4-4M8 16l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m4 0 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0',close:'m6 6 12 12M18 6 6 18',tick:'m5 12 4 4 10-10',trash:'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14m-7 3v7m4-7v7',home:'m3 11 9-8 9 8v9h-6v-6H9v6H3Z',chef:'M6 12a5 5 0 1 1 9.6-2H19a3 3 0 0 1 0 6h-1v4H6Z',person:'M20 21a8 8 0 0 0-16 0m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'};
  const icon = name => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]||paths.book}"/></svg>`;
  const esc = value => String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const button = (action,label,className='',attrs='') => `<button type="button" class="${className}" data-act="${action}" ${attrs}>${label}</button>`;
  const dark = () => state.theme==='dark'||state.theme==='system'&&media.matches;
  const selected = () => state.recipes.find(recipe=>recipe.id===state.selectedId);
  const photo = (url,name,className='cover') => url?`<img class="${className}" src="${esc(url)}" alt="${esc(name)}">`:`<div class="${className} no-photo" aria-label="暂无照片">${icon('image')}<span>暂无照片</span></div>`;
  const amount = item => item.pending?item.raw||'用量待确认':item.quantity===null?'用量未填写':`${item.quantity} ${item.unit}`;
  const slots = recipe => recipe.mealSlots.map(value=>({breakfast:'早餐',lunch:'午餐',dinner:'晚餐'}[value])).join('、')||'餐次未填写';
  const meta = recipe => [recipe.servings?`${recipe.servings} 人份`:'份数未填写',recipe.timeMinutes?`约 ${recipe.timeMinutes} 分钟`:null].filter(Boolean).join(' · ');
  const header = (title,action='back',trailing='') => `<header class="private-head">${action==='account'?'<a href="account.html?scene=signed" class="bare" aria-label="账号">'+icon('person')+'</a>':action?button(action,icon('back'),'bare','aria-label="返回"'):''}<h1 tabindex="-1">${esc(title)}</h1>${trailing}</header>`;
  const tabs = () => `<nav class="bottom-tabs" aria-label="主导航"><a href="today.html">${icon('home')}今天</a><a href="recipes.html" aria-current="page">${icon('chef')}菜谱</a><a href="shopping.html">${icon('book')}采购</a><a href="account.html?scene=signed">${icon('person')}我的</a></nav>`;
  const footer = content => `<footer class="sticky-actions">${content}</footer>`;
  const message = () => state.notice?`<p class="notice good" role="status">${esc(state.notice)}</p>`:'';
  function sourceBlock(recipe) {
    if (!recipe.source) return '<p class="source-line">自己整理的做法</p>';
    return `<div class="source-card"><span>来源 · ${esc(recipe.source.site||'公开网页')}</span><a href="${esc(recipe.source.url)}" target="_blank" rel="noopener">查看原文 ${icon('right')}</a><small>${esc(recipe.source.title||recipe.name)}</small></div>`;
  }
  function listView() {
    const rows = state.recipes.filter(recipe=>(state.filter==='全部'||recipe.category===state.filter)&&recipe.name.toLowerCase().includes(state.query.toLowerCase()));
    const empty = state.recipes.length===0;
    return `${header('我的菜谱','account',button('new',icon('plus'),'bare','aria-label="新增菜谱"'))}<section class="private-scroll">${message()}<p class="lead">保存自己的做法，下次照着做。<br>样例账号：厨房日常</p>${!empty?`<div class="list-tools"><label class="sr-only" for="pr-search">搜索我的菜谱</label><input id="pr-search" type="search" placeholder="搜索菜名" value="${esc(state.query)}"><label class="sr-only" for="pr-filter">分类</label><select id="pr-filter">${['全部',...new Set(state.recipes.map(recipe=>recipe.category).filter(Boolean))].map(value=>`<option ${state.filter===value?'selected':''}>${esc(value)}</option>`).join('')}</select></div>`:''}${state.view==='loading'?'<p class="notice" role="status">正在读取你的菜谱…</p>':state.view==='offline'?`<div class="empty-state"><h2>暂时无法读取菜谱</h2><p>请检查连接后重试。本机的生活与健康记录仍可使用。</p>${button('retry-list','重新读取','primary')}</div>`:rows.length?`<p class="count">${rows.length} 道 · 按创建时间排序</p>${rows.map(recipe=>`<button class="recipe-row" data-act="open" data-id="${esc(recipe.id)}">${photo(recipe.photo,recipe.name,'thumb')}<span><strong>${esc(recipe.name)}</strong><small>${esc(meta(recipe))}</small><small>${recipe.ingredients.some(item=>item.pending)?'有待确认用量':esc(recipe.category||'未分类')}</small></span>${icon('right')}</button>`).join('')}`:`<div class="empty-state">${icon('book')}<h2>${empty?'存下第一道拿手菜':'没有找到这道菜'}</h2><p>${empty?'手动写下常做的菜，或从公开网页导入后核对保存。':'试试更短的菜名，或清除搜索条件。'}</p>${button(empty?'new':'clear-search',empty?'手动新增':'清除筛选','primary')}</div>`}<button class="import-link" data-act="import">${icon('link')}从网址导入${icon('right')}</button><p class="source-note">${board?'账号菜谱与照片只对你可见。导入内容会先供你核对，不会发布到公共食谱。':'本预览使用合成数据，不连接账号或服务。'}</p></section>${tabs()}`;
  }
  function detailView() {
    const recipe=selected(); if(!recipe) return listView();
    const pending=recipe.ingredients.some(item=>item.pending||item.quantity===null||!item.unit)||!recipe.servings;
    return `${header(recipe.name,'detail-back')}<section class="private-scroll">${message()}${photo(recipe.photo,recipe.name)}<h2 class="detail-title">${esc(recipe.name)}</h2><p class="meta-line">${esc(meta(recipe))}</p><p class="meta-line">${esc(slots(recipe))} · ${{easy:'简单',medium:'适中',hard:'较难'}[recipe.difficulty]||'难度未填写'}</p>${sourceBlock(recipe)}<section class="section"><h2>食材 <small>${recipe.servings?`原方 ${recipe.servings} 人份`:'原方份数未填写'}</small></h2>${recipe.ingredients.map(item=>`<div class="ingredient"><span>${esc(item.name)}</span><small>${esc(amount(item))}${item.pending?' · 待确认':''}</small></div>`).join('')}</section><section class="section"><h2>做法</h2>${recipe.steps.length?recipe.steps.map((step,index)=>`<div class="step"><b>${index+1}</b><span>${step.section?`<small>${esc(step.section)}</small>`:''}${esc(step.text)}</span></div>`).join(''):'<p class="notice">做法还未填写。</p>'}</section>${pending?'<p class="notice">有待确认用量或缺少份数，暂不能生成采购清单。可在编辑中补齐。</p>':''}</section>${footer(button('delete','删除','secondary')+button('edit','编辑菜谱','primary'))}`;
  }
  function field(key,label,value,type='text',attrs='') {
    return `<div class="form-row"><label for="pr-${key}">${label}</label><input id="pr-${key}" data-field="${key}" type="${type}" value="${esc(value)}" ${attrs}></div>`;
  }
  function ingredientsForm(recipe) {
    return recipe.ingredients.map((item,index)=>`<fieldset class="ingredient-form" id="ingredient-${index}"><legend>食材 ${index+1}</legend><div class="row-head">${button('remove-ingredient',icon('close'),'bare',`data-index="${index}" aria-label="删除食材 ${index+1}" ${recipe.ingredients.length===1?'disabled':''}`)}</div><label class="sr-only" for="item-name-${index}">食材 ${index+1} 名称</label><input id="item-name-${index}" data-item="${index}" data-key="name" maxlength="60" value="${esc(item.name)}" placeholder="食材名称"><label class="pending-check"><input type="checkbox" data-item="${index}" data-key="pending" ${item.pending?'checked':''}>用量不确定，保留原文</label>${item.pending?`<label class="sr-only" for="item-raw-${index}">食材 ${index+1} 原文</label><input id="item-raw-${index}" data-item="${index}" data-key="raw" maxlength="200" value="${esc(item.raw)}" placeholder="例如：盐少许">`:`<div class="two-fields"><label>数量<input data-item="${index}" data-key="quantity" type="number" min="0.01" step="any" value="${esc(item.quantity)}" placeholder="例如 2"></label><label>单位<input data-item="${index}" data-key="unit" maxlength="12" value="${esc(item.unit)}" placeholder="个 / 克 / 勺"></label></div>`}${item.raw&&!item.pending?`<p class="raw-copy">原文：${esc(item.raw)}</p>`:''}</fieldset>`).join('');
  }
  function editView() {
    const recipe=state.draft;
    return `${header(recipe.id?'编辑菜谱':state.returnView==='preview'?'编辑导入草稿':'新增菜谱')}<form class="private-scroll" id="recipe-form">${state.error?`<p class="notice error" role="alert" id="form-error">${esc(state.error)}</p>`:''}${field('name','菜名',recipe.name,'text','maxlength="120"')}${field('category','分类（可选）',recipe.category,'text','maxlength="60" placeholder="例如：家常菜"')}<div class="two-fields">${field('servings','原方份数（可留空）',recipe.servings,'number','min="1" max="12" step="1" placeholder="1–12"')}${field('timeMinutes','用时 / 分钟（可留空）',recipe.timeMinutes,'number','min="1" max="600" step="1" placeholder="1–600"')}</div><div class="form-row"><label for="pr-difficulty">难度</label><select id="pr-difficulty" data-field="difficulty">${[[null,'未填写'],['easy','简单'],['medium','适中'],['hard','较难']].map(([value,label])=>`<option value="${value||''}" ${recipe.difficulty===value?'selected':''}>${label}</option>`).join('')}</select></div><fieldset class="meal-slots"><legend>适合餐次（可不选）</legend>${[['breakfast','早餐'],['lunch','午餐'],['dinner','晚餐']].map(([value,label])=>`<label><input type="checkbox" data-slot="${value}" ${recipe.mealSlots.includes(value)?'checked':''}>${label}</label>`).join('')}</fieldset><div class="photo-edit">${photo(state.pendingPhoto===null?recipe.photo:state.pendingPhoto,recipe.name,'thumb')}<div><p>可以稍后再加照片</p>${button('manage-photo',recipe.photo?'管理照片':'添加照片','text-action')}</div></div>${state.photoError?`<p class="notice error" role="alert">${esc(state.photoError)}</p>`:''}<section class="section"><h2 id="ingredients">食材 <small>${recipe.ingredients.length}/60</small></h2>${ingredientsForm(recipe)}${button('add-ingredient',icon('plus')+'添加食材','text-action',recipe.ingredients.length===60?'disabled':'')}</section><section class="section"><h2 id="steps">做法 <small>${recipe.steps.length}/60</small></h2>${recipe.steps.map((step,index)=>`<fieldset class="step-form" id="step-${index}"><legend>第 ${index+1} 步</legend><div class="row-head">${button('remove-step',icon('close'),'bare',`data-index="${index}" aria-label="删除第 ${index+1} 步"`)}</div><label class="sr-only" for="step-section-${index}">第 ${index+1} 步小节名</label><input id="step-section-${index}" data-step="${index}" data-key="section" maxlength="60" placeholder="小节名（可选）" value="${esc(step.section)}"><label class="sr-only" for="step-text-${index}">第 ${index+1} 步做法</label><textarea id="step-text-${index}" data-step="${index}" data-key="text" maxlength="400" placeholder="写下这一步的做法">${esc(step.text)}</textarea></fieldset>`).join('')}${button('add-step',icon('plus')+'添加一步','text-action',recipe.steps.length===60?'disabled':'')}</section>${sourceBlock(recipe)}<p class="notice">不确定的用量按原文保存，并标为待确认；补齐前不会用于采购计算。</p></form>${footer(button('cancel-edit','取消','secondary')+button('save',state.busy?'正在保存…':'保存菜谱','primary',state.busy?'disabled':''))}`;
  }
  function importView() {
    return `${header('从网址导入','import-back')}<section class="private-scroll"><h2 class="import-title">想留住的那道菜</h2><p class="lead">粘贴公开菜谱网址，先核对内容，<br>再存入你的私人菜谱。</p>${field('url','公开网页网址',state.url,'url','placeholder="https://…" inputmode="url" autocomplete="url"')}${state.urlError?`<p class="notice error" role="alert">${esc(state.urlError)}</p>`:''}<div class="source-card"><strong>先看草稿，再确认</strong><p>来源链接、配料原文与步骤会一起保留。页面未写清的份数与模糊用量，留给你来确认。</p></div><p class="notice">${board?'导入不会自动发布到公共食谱。只有点“确认保存”后，内容才写入当前账号。':'这是合成页面样例；保存只作用于本次评审样例，不会登录账号或调用服务。'}</p><p class="prototype-note">${board?'交互评审使用合成草稿，不会请求真实网页或服务。':'本地预览仅模拟抓取，不读取网页或账号。'}</p>${state.urlError?button('new','改为手动新增','text-action'):''}</section>${footer(button('back','取消','secondary')+button('parse',state.busy?'正在获取…':'获取草稿','primary',state.busy?'disabled':''))}`;
  }
  function previewView() {
    const recipe=state.draft;
    return `${header('核对导入草稿')}<section class="private-scroll"><h2 class="detail-title">${esc(recipe.name)}</h2><p class="meta-line">${esc(meta(recipe))}</p>${sourceBlock(recipe)}<p class="pending"><strong>尚未保存</strong>请核对菜名、份数和用量。难度与餐次未自动推断，可以在编辑中补充。</p><section class="section"><h2>食材 <small>原方 ${recipe.servings||'—'} 人份</small></h2>${recipe.ingredients.map(item=>`<div class="ingredient"><span>${esc(item.name)}</span><small>${esc(amount(item))}${item.pending?' · 待确认':''}</small></div>`).join('')}</section><section class="section"><h2>做法</h2>${recipe.steps.map((step,index)=>`<div class="step"><b>${index+1}</b><span>${step.section?`<small>${esc(step.section)}</small>`:''}${esc(step.text)}</span></div>`).join('')}</section><p class="notice">${board?'保留待确认用量也可以保存，但暂不能生成采购清单。草稿不含网页照片，你可以保存后自行添加。':'合成导入草稿不含网页照片；保存结果仅保留在当前评审样例中。'}</p>${button('edit-draft','编辑并补充信息','import-link')}</section>${footer(button('back-to-url','修改网址','secondary')+button('save-import',state.busy?'正在保存…':'确认保存','primary',state.busy?'disabled':''))}`;
  }
  function photoView() {
    const recipe=state.draft;
    const chosenPhoto=state.pendingPhoto===null?recipe.photo:state.pendingPhoto;
    return `${header('菜谱照片','photo-back')}<section class="private-scroll">${photo(chosenPhoto,recipe.name)}<h2 class="photo-title">${esc(recipe.name||'新的菜谱')}</h2><p class="lead">先选一张样例照片预览，保存菜谱时一并更新。</p>${state.photoError?`<p class="notice error" role="alert">${esc(state.photoError)}</p>`:''}<div class="photo-grid">${[['assets/dish-tomato-egg.jpg','番茄炒蛋'],['assets/shredded-cabbage.jpg','手撕包菜'],['assets/tomato-noodle.jpg','番茄鸡蛋面']].map(([src,label])=>`<button type="button" class="photo-choice" data-act="sample-photo" data-src="${src}" aria-pressed="${state.pendingPhoto===src}"><img src="${src}" alt=""><span>${label}</span></button>`).join('')}</div><div class="photo-actions">${recipe.photo?button('remove-photo',icon('trash')+'移除现有照片','import-link'):''}</div><p class="source-note">JPEG、PNG、WebP，每张最多 5 MiB。照片会随这份账号菜谱保存。</p><p class="prototype-note">评审使用仓库照片样例，不会读取你的相册。</p></section>${footer(button('photo-back','返回编辑','secondary')+button('apply-photo',state.busy?'处理中…':state.pendingPhoto!==null?'使用这张照片':'完成','primary',state.busy||state.pendingPhoto===null?'disabled':''))}`;
  }
  function render() {
    phone.dataset.theme=dark()?'dark':'light';
    phone.classList.toggle('large-type',state.large);
    const screen=state.view==='list'?listView():state.view==='detail'?detailView():state.view==='edit'?editView():state.view==='import'?importView():state.view==='preview'?previewView():state.view==='photo'?photoView():state.view==='loading'?`${header('我的菜谱')}<section class="private-scroll"><p class="notice" role="status">正在读取你的菜谱…</p></section>`:state.view==='offline'?`${header('暂时离线')}<section class="private-scroll"><div class="empty-state"><h2>无法读取账号菜谱</h2><p>检查网络并重试。健康、计划和生活记录仍保留在本机。</p>${button('retry-list','重新读取','primary')}</div></section>`:state.view==='limit'?`${header('我的菜谱')}<section class="private-scroll"><div class="empty-state"><h2>菜谱数量已达上限</h2><p>每个账号最多保存 500 道。你可以编辑或删除已有菜谱后再添加。</p>${button('back','返回列表','primary')}</div></section>`:`${header('登录状态失效')}<section class="private-scroll"><div class="empty-state"><h2>请重新登录</h2><p>登录已失效。你正在编辑的内容已保留在本页，登录后可以继续保存。</p>${button('retry-auth','重新登录','primary')}</div><p class="notice">个人菜谱与照片属于账号资料；生活与健康记录仍保存在本机。</p></section>`;
    phone.innerHTML=`<div class="status"><span>9:41</span><span>●●●　◒　▰</span></div>${screen}<div class="phone-system" aria-hidden="true"></div>${state.modal==='delete'?`<div class="confirm-layer"><section class="confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="delete-title"><h2 id="delete-title">删除这道菜谱？</h2><p>菜谱和关联照片会从当前账号移除。已经记录的餐食历史不会在此页更改。</p><div class="sticky-actions">${button('cancel-modal','取消','secondary')}${button('confirm-delete','确认删除','primary')}</div></section></div>`:state.modal==='leave'?`<div class="confirm-layer"><section class="confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="leave-title"><h2 id="leave-title">放弃未保存的修改？</h2><p>这次编辑尚未保存。继续编辑会保留输入；放弃后返回上一级。</p><div class="sticky-actions">${button('continue-edit','继续编辑','secondary')}${button('discard-edit','放弃修改','primary')}</div></section></div>`:''}`;
    const scene=document.querySelector('#pr-scene'); if(scene) scene.value=state.scene;
    const tip=document.querySelector('#pr-tip'); if(tip) tip.textContent=({list:'从列表进入详情，试试搜索、新增、公开网址导入和照片管理。',empty:'空列表可以直接新增菜谱，也可从公开网页导入草稿。',detail:'核对菜谱原方、待确认用量、来源链接，再进入编辑或删除。',edit:'修改后返回会询问是否放弃；待确认用量不会进入采购计算。',import:'输入公开网页网址获取草稿；解析不会自动保存。',preview:'检查导入来源与原文，确认后才保存到账号。',unavailable:'用无法解析的场景试试错误恢复，或改为手动新增。',loading:'当前展示菜谱读取中；其他场景可切换查看。',offline:'断网状态可重新读取；本机生活与健康记录照常保留。','save-error':'保存失败场景会保留表单输入，点击保存可重试。','photo-error':'照片失败后可以重试或返回编辑，其他草稿字段保持未保存。',auth:'登录过期时可跳转到账号页，登录样例不调用服务。',long:'长菜名与长列表用于检查换行和滚动。',limit:'账号最多 500 道；点新增并保存会展示上限反馈。'}[state.scene]||'所有内容均为合成样例，不访问真实账号或服务。');
    const width=document.querySelector('#pr-width'); if(width) width.value=state.width;
    const themeButton=document.querySelector('#pr-theme');if(themeButton)themeButton.setAttribute('aria-pressed',String(state.theme==='dark'));
    const largeButton=document.querySelector('#pr-large');if(largeButton)largeButton.setAttribute('aria-pressed',String(state.large));
    const search=phone.querySelector('#pr-search'); if(search) search.addEventListener('input',event=>{state.query=event.target.value;const start=event.target.selectionStart;render();const target=phone.querySelector('#pr-search');target.focus();target.setSelectionRange(start,start);});
    const filter=phone.querySelector('#pr-filter'); if(filter) filter.addEventListener('change',event=>{state.filter=event.target.value;render();});
    const url=phone.querySelector('#pr-url'); if(url) url.addEventListener('input',event=>{state.url=event.target.value;state.urlError='';});
    const form=phone.querySelector('#recipe-form'); if(form){form.addEventListener('input',captureForm);form.addEventListener('change',captureForm);}
    const focus=phone.querySelector('h1[tabindex="-1"]'); if(state.focusHeader&&focus){focus.focus({preventScroll:true});state.focusHeader=false;}
    if(state.notice){const text=state.notice;state.notice='';window.setTimeout(()=>{if(state.view==='detail'&&text)render();},1800);}
  }
  function captureForm() {
    const form=phone.querySelector('#recipe-form'); if(!form||!state.draft)return;
    for(const field of form.querySelectorAll('[data-field]')) {
      const key=field.dataset.field, raw=field.value;
      if(key==='servings'||key==='timeMinutes')state.draft[key]=raw===''?null:Number(raw);
      else if(key==='difficulty')state.draft.difficulty=raw||null;
      else if(key==='name'||key==='category')state.draft[key]=raw;
    }
    for(const field of form.querySelectorAll('[data-item]')) {
      const item=state.draft.ingredients[Number(field.dataset.item)], key=field.dataset.key;
      if(key==='pending'){item.pending=field.checked;if(item.pending){item.raw=item.raw||`${item.name} 用量待确认`;item.quantity=null;item.unit='';}else if(item.quantity===null){item.raw='';}}
      else if(key==='quantity')item.quantity=field.value===''?null:Number(field.value);
      else item[key]=field.value;
    }
    state.draft.mealSlots=[...form.querySelectorAll('[data-slot]:checked')].map(field=>field.dataset.slot);
    for(const field of form.querySelectorAll('[data-step]'))state.draft.steps[Number(field.dataset.step)][field.dataset.key]=field.value;
  }
  function changed() { return Boolean(state.original&&JSON.stringify(state.draft)!==JSON.stringify(state.original)||state.pendingPhoto!==null); }
  function goBack(destination='list') {
    if(state.view==='edit'&&changed()){state.modal='leave';state.leaveDestination=destination;render();return;}
    state.modal=null;state.view=destination;state.error='';state.photoError='';render();
  }
  function startEdit(isNew=false,fromPreview=false) {
    state.returnView=fromPreview?'preview':isNew?'list':'detail';
    state.original=null;
    state.draft=isNew?samples.blank():copy(fromPreview?state.draft:selected());
    state.original=copy(state.draft);state.pendingPhoto=null;state.error='';state.errorId='';state.photoError='';state.view='edit';render();
  }
  function readForm() { captureForm(); return state.draft; }
  function save() {
    const recipe=readForm(), failure=samples.validate(recipe);
    if(failure){state.error=failure[1];state.errorId=failure[0];render();const target=phone.querySelector(`[data-field="${failure[0]}"]`)||phone.querySelector(`#${CSS.escape(failure[0])}`);target?.focus();return;}
    state.busy=true;render();
    window.setTimeout(()=>{
      state.busy=false;
      if(state.failSave){state.failSave=false;state.view='edit';state.scene='save-error';state.error='暂时无法保存。已保留你的修改，请检查连接后重试。';render();return;}
      if(state.pendingPhoto!==null)state.draft.photo=state.pendingPhoto||null;
      if(state.draft.id){const index=state.recipes.findIndex(item=>item.id===state.draft.id);if(index>=0)state.recipes[index]=copy(state.draft);}
      else {if(state.recipes.length>=500){state.view='limit';state.scene='limit';render();return;}state.draft.id=`private-${Date.now()}`;state.recipes.unshift(copy(state.draft));state.selectedId=state.draft.id;}
      state.original=copy(state.draft);state.pendingPhoto=null;state.notice='样例菜谱已保存到当前评审页';
      state.view='detail';state.returnView='detail';state.error='';state.scene='detail';persist();render();
    },420);
  }
  function persist() {
    try{sessionStorage.setItem(storageKey,JSON.stringify({recipes:state.recipes,selectedId:state.selectedId}));}catch{}
    const address=new URL(location.href);address.searchParams.set('scene',state.scene);address.searchParams.set('theme',dark()?'dark':'light');address.searchParams.set('width',state.width);address.searchParams.set('large',state.large?'1':'0');
    try{history.replaceState(null,'',address);}catch{}
    const open=document.querySelector('#pr-open');if(open){const params=new URLSearchParams({scene:state.scene,theme:dark()?'dark':'light',width:state.width,large:state.large?'1':'0'});open.href=`personal-recipes.html?${params}`;}
  }
  function loadScene(scene) {
    state.scene=scene;state.modal=null;state.error='';state.photoError='';state.notice='';state.draft=null;state.original=null;state.returnView='list';state.leaveDestination='';state.pendingPhoto=null;state.url='';state.urlError='';state.busy=false;state.signed=scene!=='auth';state.failSave=false;state.failPhoto=false;
    state.recipes=samples.initial();state.selectedId='private-egg';state.query='';state.filter='全部';
    if(scene==='empty'){state.recipes=[];state.view='list';}
    else if(scene==='detail'){state.selectedId='private-egg';state.view='detail';}
    else if(scene==='edit'){state.selectedId='private-egg';state.view='edit';state.returnView='detail';state.draft=copy(selected());state.original=copy(state.draft);}
    else if(scene==='import'){state.view='import';}
    else if(scene==='preview'){state.view='preview';state.returnView='import';state.draft=samples.draft();state.original=copy(state.draft);}
    else if(scene==='unavailable'){state.view='import';state.urlError='这页没有可读取的配料或做法。试试其他网址，或手动新增。';}
    else if(scene==='loading'){state.view='loading';}
    else if(scene==='offline'){state.view='offline';state.returnView='list';}
    else if(scene==='save-error'){state.selectedId='private-egg';state.view='edit';state.draft=copy(selected());state.original=copy(state.draft);state.error='暂时无法保存。已保留你的修改，请检查连接后重试。';state.failSave=true;}
    else if(scene==='photo-error'){state.selectedId='private-egg';state.view='photo';state.returnView='detail';state.draft=copy(selected());state.original=copy(state.draft);state.photoError='照片上传失败，原照片与菜谱修改均保留。可以重试或稍后处理。';state.failPhoto=true;state.pendingPhoto='assets/tomato-noodle.jpg';}
    else if(scene==='auth'){state.view='auth';state.signed=false;state.returnView='edit';state.draft=copy(selected());state.original=copy(state.draft);}
    else if(scene==='long'){state.recipes=[...state.recipes,...Array.from({length:18},(_,index)=>({...copy(state.recipes[index%3]),id:`long-${index}`,name:`周末留存的家常菜做法与备忘记录 ${index+1}`}))];state.view='list';}
    else if(scene==='limit'){state.recipes=Array.from({length:500},(_,index)=>({...copy(state.recipes[index%3]),id:`private-${index}`}));state.view='limit';state.returnView='list';state.selectedId='private-0';}
    else {state.view='list';}
    persist();render();
  }
  function act(event) {
    const target=event.target.closest('[data-act]');if(!target)return;
    const action=target.dataset.act,index=Number(target.dataset.index);
    if(action==='open'){state.selectedId=target.dataset.id;state.scene='detail';state.view='detail';state.returnView='detail';state.notice='';}
    else if(action==='detail-back'){state.view='list';state.scene='list';state.query='';state.filter='全部';persist();render();}
    else if(action==='import-back'){state.view='list';state.scene='list';state.url='';state.urlError='';persist();render();}
    else if(action==='confirm-delete'&&state.modal==='delete'){const recipe=selected();state.recipes=state.recipes.filter(item=>item.id!==state.selectedId);state.selectedId=state.recipes[0]?.id||'';state.modal=null;state.scene=state.recipes.length?'list':'empty';state.view='list';state.notice=`已删除${recipe?.name||'菜谱'}及其照片`;persist();render();return;}
    else if(action==='settings'||action==='tab-account'||action==='retry-auth'){window.open('account.html?scene=login&from=welcome','_blank','noopener');return;}
    else if(action==='new')startEdit(true);
    else if(action==='edit')startEdit(false);
    else if(action==='import'){state.view='import';state.scene='import';state.returnView='list';state.url='';state.urlError='';render();}
    else if(action==='back'){if(state.view==='limit'){state.view='list';state.scene='list';persist();render();}else goBack(state.returnView);}
    else if(action==='cancel-edit')goBack(state.returnView);
    else if(action==='save'||action==='save-import')save();
    else if(action==='parse'){const url=phone.querySelector('#pr-url')?.value||'';state.url=url;try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw new Error();}catch{state.urlError='请输入完整的公开网址，例如 https://example.com/recipe';render();return;}state.busy=true;state.failParse=/unsupported|invalid|bad-url/i.test(url);render();window.setTimeout(()=>{state.busy=false;if(state.failParse){state.failParse=false;state.urlError='无法读取这页的菜谱结构。换一个公开网址重试，或手动新增。';state.view='import';state.scene='unavailable';}else{state.draft=samples.draft();state.original=copy(state.draft);state.view='preview';state.scene='preview';state.returnView='import';}persist();render();},400);}
    else if(action==='back-to-url'){state.view='import';state.scene='import';state.urlError='';render();}
    else if(action==='edit-draft')startEdit(false,true);
    else if(action==='delete'){state.modal='delete';render();phone.querySelector('[role="alertdialog"] button')?.focus();}
    else if(action==='cancel-modal'){state.modal=null;render();}
    else if(action==='add-ingredient'){readForm();if(state.draft.ingredients.length<60)state.draft.ingredients.push({name:'',quantity:null,unit:'',raw:'',pending:false});render();phone.querySelector(`#ingredient-${state.draft.ingredients.length-1} [data-key="name"]`)?.focus();}
    else if(action==='remove-ingredient'){readForm();state.draft.ingredients.splice(index,1);render();}
    else if(action==='add-step'){readForm();if(state.draft.steps.length<60)state.draft.steps.push({text:'',section:''});render();phone.querySelector(`#step-${state.draft.steps.length-1} textarea`)?.focus();}
    else if(action==='remove-step'){readForm();state.draft.steps.splice(index,1);render();}
    else if(action==='manage-photo'){captureForm();state.view='photo';state.photoError='';render();}
    else if(action==='photo-back'){state.view='edit';state.scene='edit';render();}
    else if(action==='sample-photo'){state.pendingPhoto=target.dataset.src;state.photoError='';render();}
    else if(action==='remove-photo'){state.pendingPhoto='';state.photoError='';render();}
    else if(action==='apply-photo'){state.busy=true;render();window.setTimeout(()=>{state.busy=false;if(state.failPhoto){state.failPhoto=false;state.photoError='上传未完成。现有照片未更改，请检查网络后重试。';render();return;}state.draft.photo=state.pendingPhoto;state.pendingPhoto=null;state.view='edit';state.scene='edit';persist();render();},350);}
    else if(action==='continue-edit'){state.modal=null;render();}
    else if(action==='discard-edit'){state.modal=null;state.draft=copy(state.original);state.pendingPhoto=null;state.view=state.leaveDestination||state.returnView;state.error='';state.photoError='';render();}
    else if(action==='retry-list'){state.view='loading';render();window.setTimeout(()=>{state.view='list';state.scene='list';persist();render();},350);}
    else if(action==='clear-search'){state.query='';state.filter='全部';state.view='list';state.scene='list';persist();render();}
    else if(action==='tab-today'||action==='tab-shopping'||action==='tab-recipes'){goBack('list');}
    else if(action==='toggle-large'){state.large=!state.large;persist();render();}
    if(action==='open'||action==='detail-back'||action==='confirm-delete'||action==='save')persist();
    if(action==='open'&&target.dataset.id){state.focusHeader=true;render();}
  }
  phone.addEventListener('click',act);
  phone.addEventListener('input',event=>{if(event.target.id==='pr-search'){state.query=event.target.value;return;}if(event.target.id==='pr-url'){state.url=event.target.value;return;}if(event.target.closest('#recipe-form')){captureForm();state.error='';state.errorId='';}});
  phone.addEventListener('change',event=>{
    const input=event.target;
    if(input.id==='pr-scene')loadScene(input.value);
    if(input.id==='pr-width'){state.width=input.value;phone.parentElement?.style.setProperty('--review-width',`${state.width}px`);persist();render();}
    if(input.dataset.slot)captureForm();
    if(input.dataset.key==='pending'){const row=Number(input.dataset.item);const item=state.draft?.ingredients[row];if(item){item.pending=input.checked;if(input.checked){item.raw=item.raw||`${item.name} 用量待确认`;item.quantity=null;item.unit='';}else{item.raw='';item.quantity=null;item.unit='';}}render();phone.querySelector(input.checked?`#item-raw-${row}`:`#ingredient-${row} [data-key="quantity"]`)?.focus();}
  });
  phone.addEventListener('keydown',event=>{if(event.key==='Escape'&&state.modal){state.modal=null;render();}if(event.key==='Escape'&&state.view==='edit'&&!state.modal){event.preventDefault();goBack(state.returnView);}});
  document.querySelector('#pr-theme')?.addEventListener('click',()=>{state.theme=dark()?'light':'dark';persist();render();});
  document.querySelector('#pr-large')?.addEventListener('click',()=>{state.large=!state.large;persist();render();});
  document.querySelector('#pr-reset')?.addEventListener('click',()=>{state.theme=board?'light':'system';state.large=false;state.width='390';state.recipes=samples.initial();state.selectedId='private-egg';if(board)phone.parentElement?.style.setProperty('--review-width','390px');loadScene('list');});
  if(board){phone.parentElement?.style.setProperty('--review-width',`${state.width}px`);document.querySelector('#pr-scene').addEventListener('change',event=>loadScene(event.target.value));document.querySelector('#pr-width').addEventListener('change',event=>{state.width=event.target.value;phone.parentElement?.style.setProperty('--review-width',`${state.width}px`);persist();render();});}
  media.addEventListener?.('change',()=>{if(state.theme==='system')render();});
  try{const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(saved?.recipes?.length){state.recipes=saved.recipes;state.selectedId=saved.selectedId||saved.recipes[0]?.id;}}catch{}
  if(query.has('scene')&&query.get('scene') in scenes)loadScene(query.get('scene'));else if(query.get('theme')==='dark')render();else render();
})();
