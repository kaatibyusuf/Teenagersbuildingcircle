/* Last weekend's UTME mock top five, shown as "Our Top Performers for the week" (the score ladder).
   Mounts into #pmTop (homepage and the Academy page). Hidden until there is a result, unless the mount has data-always, when it says the list is coming.
   When the section scrolls into view the bars fill one by one from fifth place up to first. Flat colours. Reduced-motion users get the final result at once. */
(function () {
  var box = document.getElementById('pmTop'); if (!box) return;
  var API = 'https://script.google.com/macros/s/AKfycby0AsifBuB_Ad7g1SjDXCipaDU27-BrzYWf67muw5jeY_C0_0uz8AhQYYXdiNRQhvqX/exec';
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var F = "'Geist','Inter',system-ui,sans-serif", D = "'Bricolage Grotesque','Geist','Inter',system-ui,sans-serif";
  var STEP = 0.9, BAR = 1.5;            // seconds between rows, and how long one bar takes to fill
  var css =
    '.pmt{background:#fff;color:#13212B;padding:clamp(36px,5vw,64px) 0;font-family:' + F + '}.pmt *{box-sizing:border-box}' +
    '.pmt-in{max-width:1040px;margin:0 auto;padding:0 20px}' +
    '.pmt h2{margin:0 0 12px;font:600 clamp(32px,5.4vw,56px)/1.04 ' + D + ';letter-spacing:-.02em;color:#0A2B40;text-wrap:balance}' +
    '.pmt-sub{margin:0 0 clamp(22px,3.5vw,32px);max-width:560px;font-size:17px;line-height:1.6;color:#4A5B68}' +
    '.pmt-row{display:grid;grid-template-columns:34px 1fr;gap:14px;align-items:center;margin-bottom:14px}' +
    '.pmt-rk{font:600 18px/1 ' + D + ';color:#1B5A7B;opacity:0;transition:opacity .5s ease var(--d)}' +
    '.pmt-bar{position:relative;height:64px;border-radius:12px;background:#EDEBE5;overflow:hidden}' +
    '.pmt-fill{position:absolute;inset:0 auto 0 0;width:0;border-radius:12px;background:#1B5A7B;transition:width ' + BAR + 's cubic-bezier(.22,.7,.2,1) var(--d)}' +
    '.pmt-row.top .pmt-fill{background:#E4C4A2}' +
    '.pmt-line{position:relative;display:flex;align-items:center;justify-content:space-between;gap:12px;height:100%;padding:0 20px}' +
    '.pmt-nm{min-width:0;color:#fff;font:600 clamp(16px,2.4vw,22px)/1.1 ' + D + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0;transform:translateX(-10px);transition:opacity .6s ease var(--d2),transform .6s ease var(--d2)}' +
    '.pmt-row.top .pmt-nm{color:#0A2B40}.pmt-nm em{font:500 13px/1 ' + F + ';font-style:normal;opacity:.75;margin-left:10px}' +
    '.pmt-sc{flex:none;color:#0A2B40;font:600 clamp(20px,3vw,28px)/1 ' + D + ';font-variant-numeric:tabular-nums;opacity:0;transition:opacity .5s ease var(--d2)}' +
    '.pmt.go .pmt-rk,.pmt.go .pmt-nm,.pmt.go .pmt-sc{opacity:1}.pmt.go .pmt-nm{transform:none}.pmt.go .pmt-fill{width:var(--w)}' +
    '.pmt-note{margin:18px 0 0;font-size:14px;color:#5E6F7B}' +
    '.pmt-b{display:inline-flex;margin-top:clamp(26px,4vw,38px);padding:14px 26px;border-radius:999px;background:#0A2B40;color:#fff;font:600 16px/1 ' + F + ';text-decoration:none}.pmt-b:hover{background:#0F4460}.pmt-b:focus-visible{outline:3px solid #85CCFF;outline-offset:3px}' +
    '@media(max-width:640px){.pmt-bar{height:58px}.pmt-line{padding:0 14px}.pmt-nm em{display:none}}' +
    '@media(prefers-reduced-motion:reduce){.pmt-rk,.pmt-fill,.pmt-nm,.pmt-sc{transition:none!important}.pmt-nm{transform:none}}';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function build(list) {
    var n = list.length;
    return '<div class="pmt-list">' + list.map(function (x, i) {
      var w = Math.max(6, Math.round(100 * Number(x.total) / 400 * 0.84 * 100) / 100);   // 84% of the track at full marks, so the score sits clear of the bar
      var order = n - 1 - i;                                                                // the fifth place is revealed first, the winner last
      var d = (order * STEP + (i === 0 ? 0.5 : 0)).toFixed(2);
      return '<div class="pmt-row' + (i === 0 ? ' top' : '') + '" style="--d:' + d + 's;--d2:' + (Number(d) + 0.5).toFixed(2) + 's;--w:' + w + '%"><span class="pmt-rk">' + esc(x.rank) + '</span>' +
        '<div class="pmt-bar"><div class="pmt-fill"></div><div class="pmt-line"><span class="pmt-nm">' + esc(x.name) + '<em>' + esc(x.combo) + '</em></span><span class="pmt-sc" data-to="' + esc(x.total) + '" data-at="' + d + '">' + esc(x.total) + '</span></div></div></div>';
    }).join('') + '</div><p class="pmt-note">Bar length shows the score out of 400.</p>';
  }
  function countUp(el) {                       // scores count up from 0 as their bar fills
    var to = Number(el.getAttribute('data-to')), at = Number(el.getAttribute('data-at')) * 1000 + 500, t0 = null;
    if (!isFinite(to)) return; el.textContent = '0';
    function tick(ts) { if (t0 === null) t0 = ts; var p = Math.min(1, Math.max(0, (ts - t0 - at) / (BAR * 900)));
      el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(tick); else el.textContent = String(to); }
    requestAnimationFrame(tick);
  }
  function play(root) {
    if (root.classList.contains('go')) return;
    root.classList.add('go');
    if (!reduce) [].forEach.call(root.querySelectorAll('.pmt-sc'), countUp);
  }
  function watch(root) {
    var list = root.querySelector('.pmt-list');
    if (reduce || !('IntersectionObserver' in window)) { play(root); return; }
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); play(root); } }, { threshold: 0.4 });
    io.observe(list);
    setTimeout(function () { if (!root.classList.contains('go') && root.getBoundingClientRect().top < window.innerHeight) { io.disconnect(); play(root); } }, 1500);
  }

  function show(d) {
    var has = !!(d && d.ok && d.top && d.top.length);
    if (!has && !box.hasAttribute('data-always')) return;
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    box.className = 'pmt';
    var head = '<div class="pmt-in"><h2>Our Top Performers for the week</h2>';
    var btn = '<a class="pmt-b" href="utme-mock">Sit the next mock</a></div>';
    if (!has) { box.innerHTML = head + '<p class="pmt-sub">The five best scores from the weekend mock appear here after it closes. Sit the next one on Saturday.</p>' + btn; box.hidden = false; box.style.display = 'block'; return; }
    box.innerHTML = head + '<p class="pmt-sub">' + esc(d.label) + '. The best scores out of 400 in our free weekend mock.</p>' + build(d.top.slice(0, 5)) + btn;
    box.hidden = false; box.style.display = 'block'; watch(box);
  }
  fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'pmock', op: 'top' }) })
    .then(function (r) { return r.json(); })
    .then(show)
    .catch(function () { show(null); });   // if the server cannot be reached, a page with data-always still shows the heading and the "coming" note
})();
