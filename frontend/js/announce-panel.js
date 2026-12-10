/* Announcements panel for the Dean and Owner portals.
 * Use:  AnnPanel.init({ prefix: 'dean_' (or 'ow_'), api, toast, root: document.getElementById('app') });
 *       VIEWS gets   announce: () => AnnPanel.view()   and TABS gets   ['announce', 'Announcements'].
 * A notice goes to every Madrasah student, or only to the levels ticked. It shows on the student's dashboard straight away. */
(function () {
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { items: null, levels: [], busy: false, title: '', body: '', picked: [], msg: '', bad: false };
  let cfg = null;
  function paint() { const el = document.getElementById('annp'); if (el) el.innerHTML = inner(); }
  async function load() {
    try { const d = await cfg.api(cfg.prefix + 'annlist'); if (d.ok) { S.items = d.items; S.levels = d.levels; } else { S.items = []; cfg.toast(d.error || 'Could not load announcements.', true); } }
    catch (e) { S.items = []; cfg.toast('Could not reach the school server. Please try again.', true); }
    paint();
  }
  function nice(d) { const m = String(d).split('-'); return m.length === 3 ? Number(m[2]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[1]) - 1] + ' ' + m[0] : esc(d); }
  function inner() {
    const lv = S.levels.map((l) => `<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 14px 4px 0;font-size:14px"><input type="checkbox" data-an="lv" value="${esc(l)}"${S.picked.indexOf(l) >= 0 ? ' checked' : ''}> ${esc(l)}</label>`).join('');
    const list = S.items === null ? '<p class="sub">Loading…</p>' : S.items.length ? S.items.map((x) => `<div style="padding:12px 14px;background:var(--wash,#f3f6f8);border-radius:12px;margin:8px 0">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>${esc(x.Title)}</b><span class="sub">${nice(x.Date)}</span></div>
      <p style="margin:6px 0;white-space:pre-wrap;font-size:14px">${esc(x.Body)}</p>
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><span class="sub">For: ${esc(x.Audience === 'MADRASAH' ? 'Every Madrasah student' : x.Audience)}${x.By ? ' · by ' + esc(x.By) : ''}</span>
      <button class="btn btn-line btn-sm" type="button" data-an="del" data-row="${x.Row}" data-title="${esc(x.Title)}">Remove</button></div></div>`).join('') : '<p class="sub">Nothing posted yet.</p>';
    return `<article class="c w12"><h2>Announce to students</h2><p class="sub">Students see it on their dashboard (and their parents on the parent page). Leave every level unticked to send it to all Madrasah students.</p>
      <form id="annf" novalidate>
        <label for="anT">Title</label><input id="anT" maxlength="100" value="${esc(S.title)}" placeholder="For example: Exam timetable">
        <label for="anB">Message</label><textarea id="anB" rows="5" maxlength="1500" placeholder="Write the announcement">${esc(S.body)}</textarea>
        <label>Who is it for?</label><div>${lv || '<span class="sub">Loading levels…</span>'}</div>
        <div class="msg${S.msg ? (S.bad ? ' bad' : ' good') : ''}" role="status">${esc(S.msg)}</div>
        <button class="btn btn-ink" type="submit"${S.busy ? ' disabled' : ''}>${S.busy ? 'Posting…' : 'Post announcement'}</button>
      </form></article>
      <article class="c w12"><h2>Recent announcements</h2>${list}</article>`;
  }
  function wire() {
    const root = cfg.root;
    root.addEventListener('input', (e) => { if (e.target.id === 'anT') S.title = e.target.value; else if (e.target.id === 'anB') S.body = e.target.value; });
    root.addEventListener('change', (e) => {
      if (e.target.dataset && e.target.dataset.an === 'lv') { const v = e.target.value, i = S.picked.indexOf(v); if (e.target.checked && i < 0) S.picked.push(v); else if (!e.target.checked && i >= 0) S.picked.splice(i, 1); }
    });
    root.addEventListener('submit', async (e) => {
      if (e.target.id !== 'annf') return; e.preventDefault(); if (S.busy) return;
      S.busy = true; S.msg = ''; paint();
      try {
        const d = await cfg.api(cfg.prefix + 'annpost', { title: S.title, body: S.body, levels: S.picked });
        S.bad = !d.ok; S.msg = d.ok ? d.message : (d.error || 'Could not post that.');
        if (d.ok) { S.title = ''; S.body = ''; S.picked = []; S.items = null; load(); }
      } catch (er) { S.bad = true; S.msg = 'Could not reach the school server. Please try again.'; }
      S.busy = false; paint();
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-an="del"]'); if (!b) return;
      if (!confirm('Remove “' + b.dataset.title + '”? Students will no longer see it.')) return;
      b.disabled = true;
      try { const d = await cfg.api(cfg.prefix + 'anndel', { row: Number(b.dataset.row), title: b.dataset.title }); cfg.toast(d.ok ? d.message : (d.error || 'Could not remove it.'), !d.ok); S.items = null; load(); }
      catch (er) { b.disabled = false; cfg.toast('Could not reach the school server. Please try again.', true); }
    });
  }
  window.AnnPanel = {
    init: function (c) { cfg = c; wire(); },
    view: function () { if (S.items === null && !S.loading) { S.loading = true; load().then(() => { S.loading = false; }); } return '<div class="grid" id="annp">' + inner() + '</div>'; }
  };
})();
