/* Owner portal: adds a "Mock top five" tab. Needs the portal's TABS, VIEWS, D, esc and empty. */
(function () {
  if (typeof TABS === 'undefined' || typeof VIEWS === 'undefined') return;
  if (TABS.some(function (t) { return t[0] === 'mocktop'; })) return;
  var i = TABS.findIndex(function (t) { return t[0] === 'growth'; }); if (i < 0) i = TABS.length;
  TABS.splice(i, 0, ['mocktop', 'Mock top five']);
  VIEWS.mocktop = function () {
    var w = (typeof D !== 'undefined' && D && D.mockTop) || [];
    if (!w.length) return '<div class="grid"><article class="c w12"><h2>UTME weekend mock: top five</h2>' + empty('No weekend has finished yet. Each week’s top five appears here by itself after the Sunday session closes.') + '</article></div>';
    return '<div class="grid">' + w.map(function (x) {
      return '<article class="c w12"><h2>' + esc(x.label) + '</h2><p class="sub">Full name, phone and email as registered. The homepage shows the name and score only. Slide the table sideways to see every column.</p>' +
        '<div style="overflow-x:auto;-webkit-overflow-scrolling:touch"><table style="width:100%;min-width:640px;border-collapse:collapse;font-size:14px"><thead><tr style="text-align:left"><th style="padding:6px 8px">#</th><th style="padding:6px 8px">Name</th><th style="padding:6px 8px">Phone</th><th style="padding:6px 8px">Email</th><th style="padding:6px 8px">Combination</th><th style="padding:6px 8px">Score</th></tr></thead><tbody>' +
        x.top.map(function (r) { return '<tr style="border-top:1px solid rgba(128,128,128,.25)"><td style="padding:8px">' + esc(r.rank) + '</td><td style="padding:8px">' + esc(r.name) + '</td><td style="padding:8px;white-space:nowrap" translate="no">' + esc(r.phone) + '</td><td style="padding:8px;white-space:nowrap" translate="no">' + esc(r.email) + '</td><td style="padding:8px">' + esc(r.combo) + '</td><td style="padding:8px;white-space:nowrap"><b>' + esc(r.total) + '</b> / 400</td></tr>'; }).join('') +
        '</tbody></table></div></article>';
    }).join('') + '</div>';
  };
})();
