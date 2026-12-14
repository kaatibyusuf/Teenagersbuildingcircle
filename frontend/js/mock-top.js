/* Homepage: last weekend's UTME mock top five. Mounts into #pmTop and stays hidden until there is a result. */
(function () {
  var box = document.getElementById('pmTop'); if (!box) return;
  var API = 'https://script.google.com/macros/s/AKfycby0AsifBuB_Ad7g1SjDXCipaDU27-BrzYWf67muw5jeY_C0_0uz8AhQYYXdiNRQhvqX/exec';
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var css = '.pmt{padding:80px 0;background:#fff;color:#14202B}.pmt .pmt-in{max-width:760px;margin:0 auto}.pmt-eye{margin:0 0 12px;font:600 12px Inter,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#094570}.pmt h2{margin:0 0 10px;font:400 clamp(30px,4.6vw,44px)/1.1 "Newsreader",Georgia,serif;color:#14202B}.pmt-sub{margin:0 0 26px;color:#55626E;font-size:16px;line-height:1.6}.pmt ol{list-style:none;margin:0 0 26px;padding:0;border-top:1.5px solid #14202B}.pmt li{display:grid;grid-template-columns:44px 1fr auto;gap:14px;align-items:center;padding:14px 0;border-bottom:1px solid #D5E0E8}.pmt li b.r{font:600 20px Inter,sans-serif;color:#094570}.pmt li .n{font:600 17px Inter,sans-serif;min-width:0;overflow-wrap:anywhere}.pmt li .n small{display:block;margin-top:2px;font:400 13px Inter,sans-serif;color:#55626E}.pmt li .t{font:600 18px Inter,sans-serif;white-space:nowrap}.pmt li .t small{font:400 13px Inter,sans-serif;color:#55626E}.pmt-b{display:inline-block;padding:13px 22px;border-radius:999px;background:#14202B;color:#fff;font:600 15px Inter,sans-serif;text-decoration:none;border:1.5px solid #14202B}.pmt-b:hover,.pmt-b:focus-visible{background:#094570;border-color:#094570}@media(max-width:520px){.pmt{padding:56px 0}.pmt li{grid-template-columns:34px 1fr auto;gap:10px}}';
  fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'pmock', op: 'top' }) })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (!d || !d.ok || !d.top || !d.top.length) return;
      var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
      box.className = 'pmt';
      box.innerHTML = '<div class="h-wrap"><div class="pmt-in"><p class="pmt-eye">UTME weekend mock</p><h2>Top five for ' + esc(d.label) + '</h2><p class="pmt-sub">Our best scores out of 400 from last weekend’s free mock. Sit the next one on Saturday and see where you land.</p><ol>' +
        d.top.map(function (x) { return '<li><b class="r">' + esc(x.rank) + '</b><span class="n">' + esc(x.name) + '<small>' + esc(x.combo) + '</small></span><span class="t">' + esc(x.total) + ' <small>/ 400</small></span></li>'; }).join('') +
        '</ol><a class="pmt-b" href="utme-mock">Sit the next mock</a></div></div>';
      box.hidden = false;
    }).catch(function () {});
})();
