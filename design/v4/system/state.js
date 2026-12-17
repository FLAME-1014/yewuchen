/* 稿内状态夹具：按地址参数切换状态与主题。评审用，不是产品 UI。
   用法：today.html?state=top&theme=dark&scroll=bottom */
(function () {
  var q = new URLSearchParams(location.search);
  var screen = document.querySelector('.screen');
  if (q.get('theme') === 'dark') { screen.classList.add('dark'); document.documentElement.classList.add('dark'); }

  var api = {};
  var toast = screen.querySelector('.toast');
  var timer = 0;

  api.apply = function (state) {
    api.state = state;
    screen.dataset.state = state;
    screen.querySelectorAll('[data-when]').forEach(function (el) {
      el.hidden = el.dataset.when.split(' ').indexOf(state) < 0;
    });
    screen.dispatchEvent(new CustomEvent('statechange', { detail: state }));
  };

  api.toast = function (show) {
    if (!toast) return;
    toast.classList.toggle('show', !!show);
    clearTimeout(timer);
    if (show) timer = setTimeout(function () { toast.classList.remove('show'); }, 8000);
  };

  api.toBottom = function () {
    var s = screen.querySelector('.scroll');
    if (s) s.scrollTop = s.scrollHeight;
  };

  api.apply(q.get('state') || screen.dataset.state || 'top');

  // 墨圈的笔画：起笔在正上方偏右，顺时针画一圈后与起笔相叠
  var ringSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse class="guide" cx="12" cy="12" rx="8.3" ry="8.3"/><path class="stroke" pathLength="1" d="M12.8 3.5C17.2 3.6 20.6 6.9 20.7 11.6 20.8 16.6 17.1 20.6 12.1 20.6 7.1 20.6 3.4 16.9 3.4 12 3.4 7.4 7 3.9 11.4 3.6 13.6 3.4 15.9 4.3 17.4 5.9"/></svg>';
  api.paintRings = function (root) {
    (root || screen).querySelectorAll('.ring').forEach(function (r) { if (!r.firstChild) r.innerHTML = ringSvg; });
  };
  api.paintRings();
  screen.dispatchEvent(new CustomEvent('ringready'));

  if (q.get('scroll') === 'bottom') {
    requestAnimationFrame(api.toBottom);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(api.toBottom);
    window.addEventListener('load', api.toBottom);
  }

  window.draft = api;
})();
