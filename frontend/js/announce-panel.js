/* Announcements panel for the Dean and Owner portals.
 * Use:  AnnPanel.init({ prefix: 'dean_' (or 'ow_'), api, toast, root: document.getElementById('app') });
 *       VIEWS gets   announce: () => AnnPanel.view()   and TABS gets   ['announce', 'Announcements'].
 * A notice goes to every Madrasah or Academy student, or only to the levels, tracks or groups ticked. It shows on the student's dashboard straight away. */
(function () {
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { prog: 'madrasah', items: null, audiences: [], busy: false, title: '', body: '', picked: [], msg: '', bad: false };
  let cfg = null;
  const CSS = '.anp .f{margin:0 0 18px}.anp label.l{display:block!important;padding:0!important;min-height:0!important;font-weight:700;font-size:14px;margin:0 0 6px!important}.anp input[type=text],.anp textarea{display:block;width:100%;box-sizing:border-box;border:1px solid #c6d6e4;border-radius:12px;padding:12px 14px;font:inherit;background:#fff}' +
    '.anp textarea{min-height:150px;resize:vertical;line-height:1.5}.anp .cnt{font-size:12.5px;color:#5b7084;text-align:right;margin-top:4px}.anp .chips{display:flex;flex-wrap:wrap;gap:6px}' +
    '.anp label.chip{display:inline-flex!important;align-items:center;gap:6px;width:auto!important;min-height:0!important;margin:0!important;border:1px solid #c6d6e4;border-radius:999px;padding:5px 12px!important;font-size:13.5px!important;font-weight:500!important;line-height:1.2!important;cursor:pointer;background:#fff;user-select:none;white-space:nowrap}.anp label.chip input{width:15px!important;height:15px!important;min-height:0!important;padding:0!important;margin:0!important;flex:none;accent-color:#094570}.anp label.chip.on{background:#e9f2fa;border-color:#094570;font-weight:600!important}' +
    '.anp .to{margin:10px 0 0;padding:10px 14px;border-radius:12px;background:#f3f6f8;font-size:14px}.anp .acts{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.anp .item{padding:14px 16px;border:1px solid #e3ecf3;border-radius:14px;margin:10px 0}' +
    '.anp .item h3{margin:0;font-size:16px}.anp .item p{margin:8px 0;white-space:pre-wrap;font-size:14.5px}.anp .item .meta{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}';
  function style() { if (document.getElementById('anp-css')) return; const st = document.createElement('style'); st.id = 'anp-css'; st.textContent = CSS; document.head.appendChild(st); }
  function paint() { const el = document.getElementById('annp'); if (el) el.innerHTML = inner(); }
  async function load() {
    try { const d = await cfg.api(cfg.prefix + 'annlist', { programme: S.prog }); if (d.ok) { S.items = d.items; S.audiences = d.audiences || (d.levels || []).map((l) => [l, l]); } else { S.items = []; cfg.toast(d.error || 'Could not load announcements.', true); } }
    catch (e) { S.items = []; cfg.toast('Could not reach the school server. Please try again.', true); }
    paint();
  }
  function nice(d) { const m = String(d).split('-'); return m.length === 3 ? Number(m[2]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[1]) - 1] + ' ' + m[0] : esc(d); }
  const labelOf = (v) => { const a = S.audiences.find((x) => x[0] === v); return a ? a[1] : v; };
  const forText = (aud) => aud === 'MADRASAH' ? 'Every Madrasah student' : aud === 'ALL' ? 'Every Academy student' : String(aud).split(/[,;]+/).map((x) => labelOf(x.trim())).join(', ');
  function inner() {
    const chips = S.audiences.map((a) => `<label class="chip${S.picked.indexOf(a[0]) >= 0 ? ' on' : ''}"><input type="checkbox" data-an="lv" value="${esc(a[0])}"${S.picked.indexOf(a[0]) >= 0 ? ' checked' : ''}> ${esc(a[1])}</label>`).join('');
    const who = S.prog === 'academy' ? 'Academy' : 'Madrasah';
    const to = S.picked.length ? 'Going to: ' + S.picked.map(labelOf).map(esc).join(', ') : 'Going to: every ' + who + ' student';
    const list = S.items === null ? '<p class="sub">Loading…</p>' : S.items.length ? S.items.map((x) => `<div class="item"><div class="meta"><h3>${esc(x.Title)}</h3><span class="sub">${nice(x.Date)}</span></div>
      <p>${esc(x.Body)}</p><div class="meta"><span class="sub">For: ${esc(forText(x.Audience))}${x.By ? ' · by ' + esc(x.By) : ''}</span>
      <button class="btn btn-line btn-sm" type="button" data-an="del" data-row="${x.Row}" data-title="${esc(x.Title)}">Remove</button></div></div>`).join('') : '<p class="sub">Nothing posted yet.</p>';
    return `<article class="c w12"><h2>New announcement</h2><p class="sub">Choose the programme first. Students see it on their dashboard, and Madrasah parents on the parent page.</p>
      <form id="annf" novalidate>
        <div class="f"><label class="l" for="anT">Title</label><input id="anT" type="text" maxlength="100" value="${esc(S.title)}" placeholder="For example: Exam timetable"></div>
        <div class="f"><label class="l" for="anB">Message</label><textarea id="anB" maxlength="1500" placeholder="Write the announcement here">${esc(S.body)}</textarea><div class="cnt">${S.body.length} / 1500</div></div>
        <div class="f"><label class="l">Programme</label><div class="chips">${[['madrasah', 'Madrasah'], ['academy', 'Academy']].map((x) => `<label class="chip${S.prog === x[0] ? ' on' : ''}"><input type="radio" name="anprog" data-an="prog" value="${x[0]}"${S.prog === x[0] ? ' checked' : ''}> ${x[1]}</label>`).join('')}</div></div>
        <div class="f"><label class="l">Who is it for?</label><div class="chips">${chips || '<span class="sub">Loading…</span>'}</div><div class="to">${to}</div></div>
        <div class="msg${S.msg ? (S.bad ? ' bad' : ' good') : ''}" role="status">${esc(S.msg)}</div>
        <div class="acts"><button class="btn btn-ink" type="submit"${S.busy ? ' disabled' : ''}>${S.busy ? 'Posting…' : 'Post announcement'}</button>${S.picked.length ? '<button class="btn btn-line" type="button" data-an="clear">Send to everyone instead</button>' : ''}</div>
      </form></article>
      <article class="c w12"><h2>Recent announcements</h2>${list}</article>`;
  }
  function wire() {
    style();
    const root = cfg.root;
    root.addEventListener('input', (e) => {
      if (e.target.id === 'anT') S.title = e.target.value;
      else if (e.target.id === 'anB') { S.body = e.target.value; const c = root.querySelector('.anp .cnt'); if (c) c.textContent = S.body.length + ' / 1500'; }
    });
    root.addEventListener('change', (e) => {
      if (e.target.dataset && e.target.dataset.an === 'prog') { if (S.prog !== e.target.value) { S.prog = e.target.value; S.picked = []; S.items = null; S.audiences = []; S.msg = ''; paint(); load(); } return; }
      if (e.target.dataset && e.target.dataset.an === 'lv') { const v = e.target.value, i = S.picked.indexOf(v); if (e.target.checked && i < 0) S.picked.push(v); else if (!e.target.checked && i >= 0) S.picked.splice(i, 1); paint(); }
    });
    root.addEventListener('submit', async (e) => {
      if (e.target.id !== 'annf') return; e.preventDefault(); if (S.busy) return;
      S.busy = true; S.msg = ''; paint();
      try {
        const d = await cfg.api(cfg.prefix + 'annpost', { title: S.title, body: S.body, levels: S.picked, programme: S.prog });
        S.bad = !d.ok; S.msg = d.ok ? d.message : (d.error || 'Could not post that.');
        if (d.ok) { S.title = ''; S.body = ''; S.picked = []; S.items = null; load(); }
      } catch (er) { S.bad = true; S.msg = 'Could not reach the school server. Please try again.'; }
      S.busy = false; paint();
    });
    root.addEventListener('click', async (e) => {
      const c = e.target.closest('[data-an="clear"]'); if (c) { S.picked = []; paint(); return; }
      const b = e.target.closest('[data-an="del"]'); if (!b) return;
      if (!confirm('Remove “' + b.dataset.title + '”? Students will no longer see it.')) return;
      b.disabled = true;
      try { const d = await cfg.api(cfg.prefix + 'anndel', { row: Number(b.dataset.row), title: b.dataset.title, programme: S.prog }); cfg.toast(d.ok ? d.message : (d.error || 'Could not remove it.'), !d.ok); S.items = null; load(); }
      catch (er) { b.disabled = false; cfg.toast('Could not reach the school server. Please try again.', true); }
    });
  }
  window.AnnPanel = {
    init: function (c) { cfg = c; wire(); },
    view: function () { if (S.items === null && !S.loading) { S.loading = true; load().then(() => { S.loading = false; }); } return '<div class="grid anp" id="annp">' + inner() + '</div>'; }
  };
})();
