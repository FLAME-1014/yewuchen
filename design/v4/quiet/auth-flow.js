// F 批仅用于设计评审：全部状态为当前标签页样例，不联网、不读取真实账号或生活记录。
(() => {
  'use strict';
  const board = document.querySelector('#auth-review');
  const phones = [...document.querySelectorAll('[data-auth]')];
  const query = new URLSearchParams(location.search);
  const entry = query.get('from') === 'settings' ? 'settings' : 'welcome';
  let returnTo = entry;
  const media = matchMedia('(prefers-color-scheme: dark)');
  const scenes = ['welcome','settings','login','register','invalid','invite','taken','loading','failed','offline','unavailable','expired','rate','signed','signed-dark','keyboard','long'];
  let scene = scenes.includes(query.get('scene')) ? query.get('scene') : 'welcome';
  let theme = ['light','dark','system'].includes(query.get('theme')) ? query.get('theme') : (board ? 'light' : 'system');
  let width = ['360','390','420'].includes(query.get('width')) ? query.get('width') : '390';
  const state = { username:'yewuchen', password:'12345678', confirm:'12345678', invite:'', busy:false, signed:false, passwordVisible:false, confirmVisible:false, error:'', invalid:{} };
  const dark = () => theme === 'dark' || (theme === 'system' && media.matches);
  const icon = name => ({back:'‹',right:'›',eye:'显示',eyeOff:'隐藏',check:'✓',warn:'!'}[name] || '');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const button = (action, label, cls='', attrs='') => `<button type="button" data-action="${esc(action)}" class="${cls}" ${attrs}>${label}</button>`;
  const system = '<div class="system" aria-hidden="true"></div>';
  const bars = () => `<div class="status" aria-hidden="true"><span>9:41</span><div>${['wifi','single-card','dual-card','battery'].map(name => `<img src="assets/statusbar-${name}-${dark()?'dark':'light'}.png" alt="">`).join('')}</div></div>`;
  const header = (title, back=true, extra='') => `<header class="page-head">${back ? button('back', icon('back'), 'back', 'aria-label="返回上一页"') : ''}<h1 tabindex="-1">${title}</h1>${extra}</header>`;
  const primary = (action, label, extra='') => button(action, label, 'primary', extra);
  const field = (key, label, value, placeholder, type='text', help='') => {
    const invalid = Boolean(state.invalid[key]);
    const visible = key === 'password' ? state.passwordVisible : state.confirmVisible;
    const inputType = key === 'password' || key === 'confirm' ? (visible ? 'text' : 'password') : type;
    const auto = key === 'username' ? 'username' : key === 'invite' ? 'off' : 'new-password';
    return `<div class="field ${invalid ? 'invalid' : ''}" data-field="${key}"><label for="auth-${key}">${label}</label><div class="field-box"><input id="auth-${key}" data-field-input="${key}" type="${inputType}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="${auto}" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="${key==='username'?32:key==='invite'?80:128}" aria-invalid="${invalid}" enterkeyhint="${key==='username'?'next':'go'}">${key==='password'||key==='confirm' ? button(`toggle:${key}`, visible ? icon('eyeOff') : icon('eye'), 'field-toggle', `aria-label="${visible?'隐藏':'显示'}${label}" aria-pressed="${visible}"`) : ''}</div>${invalid ? `<p class="field-error" role="alert">${esc(state.invalid[key])}</p>` : `<p class="field-help">${help}</p>`}</div>`;
  };
  function welcome() {
    const photo = scene === 'keyboard' || scene === 'long' ? '<div class="empty-photo">没有菜谱封面时，仍可直接开始记录。</div>' : '<figure><img src="assets/dish-tomato-egg.jpg" alt="一盘番茄炒蛋"></figure>';
    return `${bars()}<div class="welcome-content"><div class="brand"><img src="assets/final-120.png" alt=""><strong>贪狼化忌</strong></div><h2 class="welcome-title">一个人，也要<br>好好吃饭。</h2><p class="welcome-sub">每天吃了什么、睡了多久，<br>买菜要带什么，都替你记着。</p><div class="welcome-photo">${photo}</div><div class="actions">${primary('start','开始使用')}${button('login','已有账号，登录','secondary')}</div><p class="subtle" style="margin-top:10px">记录优先保存在本机；账号只用于个人菜谱与照片。</p>${system}</div>`;
  }
  function notice() {
    if (state.error === 'expired') return `<div class="banner info" role="status">登录状态已过期，请重新登录。</div>`;
    if (state.error === 'offline') return `<div class="banner warning" role="status">连不上服务。本机记录照常可用；登录或注册需要网络。</div>`;
    if (state.error === 'unavailable') return `<div class="banner warning" role="alert">同步服务暂时不可用，请稍后重试。本机记录不受影响。</div>`;
    if (state.error === 'rate') return `<div class="banner warning" role="alert">尝试过于频繁，请稍后再试。</div>`;
    if (state.error === 'server') return `<div class="banner error" role="alert">服务地址无效，请到设置 › 账号 中修改。</div>`;
    if (state.error === 'failed') return `<div class="banner error" role="alert">用户名或密码不正确。</div>`;
    if (state.error === 'taken') return `<div class="banner error" role="alert">用户名已被占用，请换一个用户名。</div>`;
    if (state.error === 'invite') return `<div class="banner error" role="alert">邀请码无效或已使用。</div>`;
    if (state.error === 'success') return `<div class="banner success" role="status">账号已创建并登录。</div>`;
    return '';
  }
  function authForm(mode) {
    const register = mode === 'register';
    const title = register ? '创建账号' : '登录';
    const lede = register ? '登录后只同步你的个人菜谱与照片。生活和健康记录仍保存在本机。' : '登录用于个人菜谱与照片；不登录也能记录日常。';
    const error = notice();
    const disabled = state.busy ? 'disabled' : '';
    return `${bars()}${header(title,true)}<div class="auth-scroll" tabindex="0" aria-label="${title}表单"><div class="mode-tabs" role="tablist" aria-label="登录或注册">${button('mode:login','登录','',`role="tab" aria-selected="${!register}" ${disabled}`)}${button('mode:register','注册','',`role="tab" aria-selected="${register}" ${disabled}`)}</div><h2 class="auth-title">${title}</h2><p class="auth-lede">${lede}</p>${error}${field('username','用户名',state.username,'例如 yewuchen','text','3–32 位字母、数字、下划线、点或短横线，不区分大小写')}${field('password','密码',state.password,'8–128 位','password','8–128 位，区分大小写')}${register ? field('confirm','确认密码',state.confirm,'再次输入密码','password','需与上面的密码一致') : ''}${register ? field('invite','邀请码（如需要）',state.invite,'内测邀请码','text','当前服务启用邀请码时必填；未启用时可留空') : ''}<div class="form-actions">${primary('submit', state.busy ? `<span class="spinner" aria-hidden="true"></span> ${register?'正在注册':'正在登录'}` : register ? '注册并登录' : '登录', state.busy ? 'aria-busy="true" disabled' : '')}${button('start','先不登录，直接使用','quiet-link',disabled)}</div><p class="subtle" style="margin-top:14px">${button('settings','同步服务地址','quiet-link',disabled)}<br>从设置进入时，返回会回到设置；从欢迎进入时，返回会回到欢迎。</p>${system}</div>`;
  }
  function settingsAccountPage() {
    return `${bars()}${header('账号',true)}<div class="auth-scroll" tabindex="0" aria-label="账号设置"><div class="account-summary"><span class="subtle">当前状态</span><strong>未登录</strong><small>本机记录、计划、提醒和资料迁移可以直接使用。</small></div><p class="account-note">账号用于保存个人菜谱与照片。饮水、睡眠、运动、计划、短记和提醒仍保存在本机。</p><div class="status-list">${button('login',`<span><strong>账号与登录</strong><small>登录或创建账号</small></span><span class="value">前往 ›</span>`,'status-row')}${button('recipes',`<span><strong>我的菜谱</strong><small>登录后管理个人菜谱与照片</small></span><span class="value">去登录 ›</span>`,'status-row')}</div><div class="account-actions"><span class="subtle">同步服务状态：尚未登录</span></div>${system}</div>`;
  }
  function signedPage() {
    const name = scene === 'long' ? 'very-long-user.name_for_review_2026' : 'yewuchen';
    return `${bars()}${header('账号',true)}<div class="auth-scroll" tabindex="0" aria-label="账号状态"><div class="account-summary"><span class="subtle">已登录账号</span><strong>${esc(name)}</strong><small>会话有效至 2027-01-07<br>账号服务：已连接</small></div><h2 class="account-section-title">账号能力</h2><div class="status-list">${button('recipes',`<span><strong>我的菜谱</strong><small>管理个人菜谱与照片</small></span><span class="value">进入 ${icon('right')}</span>`,'status-row')}${button('service',`<span><strong>服务状态</strong><small>同步服务可用；本机生活记录不上传</small></span><span class="value ok">正常</span>`,'status-row')}</div><p class="account-note">账号只用于个人菜谱和照片。饮水、睡眠、运动、计划、短记及提醒仍保存在本机，不随账号同步。</p><div class="account-actions">${button('signout', state.busy ? '退出中…' : '退出登录','danger-link',state.busy?'disabled':'')}</div>${system}</div>`;
  }
  function renderPhone(phone) {
    const kind = phone.dataset.auth;
    phone.dataset.theme = dark() ? 'dark' : 'light';
    if (board) { phone.style.width = `${width}px`; phone.parentElement.style.width = `${width}px`; }
    let page;
    if (kind === 'welcome' && scene !== 'settings') page = welcome();
    else if (scene === 'settings') page = settingsAccountPage();
    else if (kind === 'signed' || scene === 'signed' || scene === 'signed-dark') page = signedPage();
    else page = authForm(kind === 'register' || scene === 'register' ? 'register' : 'login');
    phone.innerHTML = `<div class="auth-frame">${page}</div>`;
  }
  function applyScene(next) {
    scene = next; state.error = ''; state.busy = false; state.invalid = {};
    if (next === 'signed-dark') theme = 'dark';
    else if (next === 'signed' || next === 'settings') theme = 'light';
    const selector = document.querySelector('#auth-scene'); if (selector) selector.value = next;
    if (next === 'settings') { state.error=''; }
    if (next === 'invalid') { state.username = 'ye'; state.password = '1234567'; state.invalid = { username:'用户名需为 3–32 位字母、数字、_ . -', password:'密码需为 8–128 位' }; }
    if (next === 'taken') { state.username = 'yewuchen'; state.password = '12345678'; state.confirm = '12345678'; state.error='taken'; }
    if (next === 'invite') { state.username='new-user'; state.password='12345678'; state.confirm='12345678'; state.error='invite'; }
    if (next === 'failed') { state.username='yewuchen'; state.password='12345678'; state.error='failed'; }
    if (next === 'loading') { state.username='yewuchen'; state.password='12345678'; state.busy=true; }
    if (next === 'offline') { state.username='yewuchen'; state.password='12345678'; state.error='offline'; }
    if (next === 'unavailable') { state.username='yewuchen'; state.password='12345678'; state.error='unavailable'; }
    if (next === 'expired') { state.error='expired'; }
    if (next === 'rate') { state.username='new-user'; state.password='12345678'; state.confirm='12345678'; state.error='rate'; }
    if (next === 'long') { state.username='very-long-user.name_for_review_2026'; state.password='12345678'; state.confirm='12345678'; }
    if (board) document.querySelectorAll('.scene-btn').forEach(b => b.classList.toggle('is-on', b.dataset.scene === scene));
    phones.forEach(renderPhone); persist();
  }
  function persist() {
    const address = new URL(location.href); address.searchParams.set('scene',scene); address.searchParams.set('theme',dark()?'dark':'light'); address.searchParams.set('width',width); try { history.replaceState(null,'',address); } catch {}
    if (board) { document.querySelector('[data-width-label]').textContent = `${width}px`; document.querySelectorAll('[data-auth-open]').forEach(a => { const p=new URLSearchParams({scene,theme:dark()?'dark':'light',width,from:a.dataset.authOpen==='account'?'settings':'welcome'}); a.href=`${a.dataset.authOpen==='welcome'?'welcome':'account'}.html?${p}`; }); }
  }
  function setInput(key, value) { state[key] = value; if (state.invalid[key]) delete state.invalid[key]; if (state.error && !['expired'].includes(state.error)) state.error=''; }
  document.addEventListener('auth-scene', event => applyScene(event.detail));
  document.addEventListener('click', event => {
    const sceneButton = event.target.closest('.scene-btn'); if (sceneButton) { applyScene(sceneButton.dataset.scene); return; }
    const control = event.target.closest('[data-control]'); if (control) { const type=control.dataset.control; if(type==='theme') theme=theme==='dark'?'light':'dark'; if(type==='width') width=width==='360'?'390':width==='390'?'420':'360'; applyScene(scene); return; }
    const action = event.target.closest('[data-action]')?.dataset.action; if (!action) return;
    if (action === 'back') { applyScene(returnTo === 'settings' ? 'settings' : 'welcome'); return; }
    if (action === 'start') { returnTo = 'welcome'; applyScene('welcome'); return; }
    if (action === 'login') { returnTo = scene === 'settings' ? 'settings' : 'welcome'; applyScene('login'); return; }
    if (action === 'settings') { returnTo = 'settings'; applyScene('settings'); return; }
    if (action.startsWith('mode:')) { applyScene(action.slice(5)); return; }
    if (action.startsWith('toggle:')) { const key=action.slice(7); if(key==='password')state.passwordVisible=!state.passwordVisible; else state.confirmVisible=!state.confirmVisible; renderAll(); return; }
    if (action === 'submit') { const register = scene === 'register'; if (!state.username || state.username.length < 3) state.invalid.username='请输入 3–32 位有效用户名'; else if (!state.password || state.password.length < 8) state.invalid.password='密码需为 8–128 位'; else if(register && state.password!==state.confirm) state.invalid.confirm='两次输入的密码不一致'; else { state.busy=true; renderAll(); setTimeout(()=>{state.busy=false;applyScene('signed');},700); return;} renderAll(); return; }
    if (action === 'signout') { applyScene('login'); return; }
    if (action === 'recipes' || action === 'service') { applyScene('signed'); return; }
  });
  document.addEventListener('input', event => { const input=event.target.closest('[data-field-input]'); if(!input)return; const key=input.dataset.fieldInput; setInput(key,input.value); renderAll(); const same=document.querySelector(`[data-field-input="${key}"]`); if(same){same.focus(); try{same.setSelectionRange(input.selectionStart,input.selectionEnd);}catch{}} });
  document.addEventListener('keydown', event => { if(event.key==='Enter' && event.target.matches('[data-field-input]')) event.target.closest('.auth-scroll')?.querySelector('[data-action="submit"]')?.click(); });
  function renderAll() { phones.forEach(renderPhone); persist(); }
  phones.forEach(renderPhone); applyScene(scene);
})();
