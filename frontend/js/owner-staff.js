/* Owner portal: a "Staff" tab where the owner approves, declines and re-issues codes for staff registrations (Staff.gs, st_admin_*).
   Needs the portal's TABS, VIEWS, render, esc, empty, toast, creds and API_URL. Nothing else on the page is touched. */
(function () {
  if (typeof TABS === 'undefined' || typeof VIEWS === 'undefined') return;
  if (TABS.some(function (t) { return t[0] === 'staff'; })) return;
  var i = TABS.findIndex(function (t) { return t[0] === 'growth'; }); if (i < 0) i = TABS.length;
  TABS.splice(i, 0, ['staff', 'Staff']);

  var ST = { loaded: false, loading: false, err: '', people: [], dates: {}, note: null, busy: '' };
  function e(s) { return typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function nice(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? Number(m[3]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1] + ' ' + m[1] : ''; }
  function say(msg, bad) { try { toast(msg, bad); } catch (x) {} }
  function creds_() { try { if (typeof creds === 'function') return creds(); } catch (x) {} try { return JSON.parse(sessionStorage.getItem(KEY) || 'null') || {}; } catch (x) { return {}; } }
  function call(action, extra) {
    var c = creds_();
    return fetch(API_URL, { method: 'POST', body: JSON.stringify(Object.assign({ action: action, id: c.id, code: c.code }, extra || {})) }).then(function (r) { return r.json(); });
  }
  function load() {
    if (ST.loading) return; ST.loading = true; ST.err = '';
    call('st_admin_list').then(function (d) {
      ST.loading = false;
      if (d && d.ok) { ST.people = d.people || []; ST.loaded = true; } else { ST.err = (d && d.error) || 'Could not load the staff list.'; ST.loaded = true; }
      render();
    }).catch(function () { ST.loading = false; ST.loaded = true; ST.err = 'Could not reach the school server. Please try again.'; render(); });
  }
  function dateFor(p) { return ST.dates[p.staffId] || p.joined || today(); }
  function row(p, kind) {
    var wa = p.phone ? '<a class="btn btn-line btn-sm" href="https://wa.me/' + e(String(p.phone).replace(/\D/g, '')) + '" target="_blank" rel="noopener">WhatsApp</a>' : '';
    var who = '<b>' + e(p.name) + '</b><br><span class="sub" translate="no">' + e(p.staffId) + '</span>';
    var role = e(p.role) + '<br><span class="sub">' + e(p.dept) + '</span>';
    var contact = '<span class="sub" translate="no" style="overflow-wrap:anywhere">' + e(p.email) + '<br>' + e(p.phone) + '</span>';
    var joined = p.joined ? nice(p.joined) : '<span class="sub">New hire</span>';
    var acts;
    if (kind === 'pending') {
      acts = '<label class="sub" for="stdate-' + e(p.staffId) + '" style="display:block">Appointment date</label>' +
        '<input type="date" id="stdate-' + e(p.staffId) + '" data-stdate="' + e(p.staffId) + '" value="' + e(dateFor(p)) + '" max="' + today() + '" style="min-height:40px;padding:6px 8px;border:1.5px solid #B9CBDA;border-radius:8px;font:inherit;max-width:100%">' +
        '<div class="acts" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-ink btn-sm" data-stact="approve" data-id="' + e(p.staffId) + '"' + (ST.busy ? ' disabled' : '') + '>Approve</button>' +
        '<button type="button" class="btn btn-line btn-sm" data-stact="decline" data-id="' + e(p.staffId) + '" data-name="' + e(p.name) + '"' + (ST.busy ? ' disabled' : '') + '>Decline</button> ' + wa + '</div>';
    } else if (kind === 'active') {
      acts = '<span class="sub">Appointed ' + e(nice(p.appointed)) + '</span><div class="acts" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-line btn-sm" data-stact="code" data-id="' + e(p.staffId) + '" data-name="' + e(p.name) + '"' + (ST.busy ? ' disabled' : '') + '>New access code</button> ' + wa + '</div>';
    } else acts = '<span class="sub">Declined</span>';
    return '<tr><td>' + who + '</td><td>' + role + '</td><td>' + contact + '</td><td>' + joined + '</td><td>' + acts + '</td></tr>';
  }
  function table(list, kind) {
    return '<div class="acx-scroll" style="overflow-x:auto"><table><thead><tr><th>Name</th><th>Role</th><th>Contact</th><th>Joined</th><th></th></tr></thead><tbody>' + list.map(function (p) { return row(p, kind); }).join('') + '</tbody></table></div>';
  }
  VIEWS.staff = function () {
    if (!ST.loaded) { load(); return '<div class="grid"><article class="c w12"><h2>Staff</h2><p class="sub">Loading registrations…</p></article></div>'; }
    var pend = ST.people.filter(function (p) { return p.status === 'Pending'; }), act = ST.people.filter(function (p) { return p.status === 'Active'; }), dec = ST.people.filter(function (p) { return p.status === 'Declined'; });
    var note = ST.note ? '<article class="c w12" style="border:1.5px solid #C9A961"><h2>' + e(ST.note.title) + '</h2><p>' + e(ST.note.text) + '</p>' +
      (ST.note.code ? '<p>Access code: <code translate="no" style="font-size:20px"><b>' + e(ST.note.code) + '</b></code> <button type="button" class="btn btn-line btn-sm" data-stact="copy" data-v="' + e(ST.note.code) + '">Copy code</button></p><p class="sub">Shown only now. Send it to them on WhatsApp if the email does not arrive.</p>' : '') +
      '<button type="button" class="btn btn-line btn-sm" data-stact="dismiss">Close</button></article>' : '';
    return '<div class="grid">' + note +
      '<article class="c w12"><h2>Staff registrations</h2><p class="sub">People register at <b>staff-register</b>. Approve with their appointment date: their ID card shows that date, and expires one year later. They are emailed their access code.' +
      ' <button type="button" class="btn btn-line btn-sm" data-stact="reload">Refresh</button></p>' + (ST.err ? '<p class="bad" style="color:#a32">' + e(ST.err) + '</p>' : '') + '</article>' +
      '<article class="c w12"><h2>Waiting for approval (' + pend.length + ')</h2>' + (pend.length ? table(pend, 'pending') : empty('Nobody is waiting.')) + '</article>' +
      '<article class="c w12"><h2>Approved staff (' + act.length + ')</h2>' + (act.length ? table(act, 'active') : empty('No one approved yet.')) + '</article>' +
      (dec.length ? '<article class="c w12"><h2>Declined (' + dec.length + ')</h2>' + table(dec, 'declined') + '</article>' : '') + '</div>';
  };

  document.addEventListener('input', function (ev) { var t = ev.target; if (t && t.dataset && t.dataset.stdate) ST.dates[t.dataset.stdate] = t.value; });
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-stact]'); if (!b) return;
    var a = b.dataset.stact, id = b.dataset.id;
    if (a === 'copy') { try { navigator.clipboard.writeText(b.dataset.v); say('Code copied.'); } catch (x) { say(b.dataset.v); } return; }
    if (a === 'dismiss') { ST.note = null; render(); return; }
    if (a === 'reload') { ST.loaded = false; ST.note = null; render(); return; }
    if (ST.busy) return;
    var p = ST.people.filter(function (x) { return x.staffId === id; })[0] || {};
    if (a === 'approve') {
      var date = ST.dates[id] || p.joined || today();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { say('Choose the appointment date.', true); return; }
      ST.busy = id; b.disabled = true; b.textContent = 'Approving…';
      call('st_admin_approve', { staffId: id, appointed: date }).then(function (d) {
        ST.busy = '';
        if (d && d.ok) { ST.note = { title: (p.name || id) + ' approved', text: d.emailed ? 'Their access code was emailed to ' + (p.email || 'them') + '.' : 'The email could not be sent.', code: d.code }; ST.loaded = false; say('Approved.'); }
        else say((d && d.error) || 'Could not approve.', true);
        render();
      }).catch(function () { ST.busy = ''; say('Could not reach the school server.', true); render(); });
    } else if (a === 'code') {
      if (!window.confirm('Make a new access code for ' + (b.dataset.name || id) + '? Their old code stops working.')) return;
      ST.busy = id;
      call('st_admin_code', { staffId: id }).then(function (d) {
        ST.busy = '';
        if (d && d.ok) { ST.note = { title: 'New code for ' + (p.name || id), text: d.emailed ? 'It was emailed to them.' : 'The email could not be sent.', code: d.code }; }
        else say((d && d.error) || 'Could not make a new code.', true);
        render();
      }).catch(function () { ST.busy = ''; say('Could not reach the school server.', true); render(); });
    } else if (a === 'decline') {
      if (!window.confirm('Decline the registration of ' + (b.dataset.name || id) + '?')) return;
      ST.busy = id;
      call('st_admin_decline', { staffId: id }).then(function (d) {
        ST.busy = '';
        if (d && d.ok) { ST.loaded = false; say('Declined.'); } else say((d && d.error) || 'Could not decline.', true);
        render();
      }).catch(function () { ST.busy = ''; say('Could not reach the school server.', true); render(); });
    }
  });
})();
