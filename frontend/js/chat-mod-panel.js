/* Student group chats: the Dean's and Owner's screen (chat-mod-panel.js).
 * Use:  ChatMod.init({ prefix: 'dean_' (or 'ow_'), api, toast, root: document.getElementById('app') });
 *       VIEWS gets  chats: () => ChatMod.view()   and TABS gets  ['chats', 'Student groups'].
 * Both can read every group and remove (or restore) a message. Only the Dean (the server decides, and sends canEdit) makes groups, chooses who is in them,
 * renames, removes students, and closes or reopens a group. */
(function () {
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { list: null, open: null, loading: false, can: false, form: null, people: null, levels: [], q: '', lvl: '', prog: '', err: '', shown: [] };
  let cfg = null;
  const when = (t) => String(t || '').slice(0, 16).replace('T', ' ');
  function paint() { const el = document.getElementById('chmod'); if (el) el.innerHTML = inner(); }
  async function loadList() {
    try { const d = await cfg.api(cfg.prefix + 'scgroups'); S.list = d.ok ? d.groups : []; S.can = !!d.canEdit; if (!d.ok) cfg.toast(d.error || 'Could not load the groups.', true); }
    catch (e) { S.list = []; cfg.toast('Could not reach the school server. Please try again.', true); }
    paint();
  }
  async function loadPeople() {
    if (S.people) return;
    try { const d = await cfg.api(cfg.prefix + 'scpeople'); if (d.ok) { S.people = d.people; S.levels = d.levels; } else cfg.toast(d.error || 'Could not load the students.', true); }
    catch (e) { cfg.toast('Could not reach the school server. Please try again.', true); }
  }
  async function openGroup(id) {
    try { const d = await cfg.api(cfg.prefix + 'scread', { groupId: id }); if (d.ok) { S.open = d; S.can = !!d.canEdit; S.form = null; paint(); } else cfg.toast(d.error || 'Could not open that group.', true); }
    catch (e) { cfg.toast('Could not reach the school server. Please try again.', true); }
  }
  /* the list of students to tick, shared by "new group" and "add students" */
  function picker(kind, have) {
    const f = S.form, q = String(S.q || '').toLowerCase();
    const list = (S.people || []).filter((p) => have.indexOf(p.id) < 0 && (kind !== 'hifdh' || p.hifdh) && (!S.prog || p.prog === S.prog) && (!S.lvl || p.level === S.lvl) && (!q || (p.name + ' ' + p.id).toLowerCase().indexOf(q) >= 0));
    S.shown = list.map((p) => p.id);
    return `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0"><select data-cm="prog" aria-label="Programme"><option value="">Madrasah and Academy</option><option value="Madrasah"${S.prog === 'Madrasah' ? ' selected' : ''}>Madrasah only</option><option value="Academy"${S.prog === 'Academy' ? ' selected' : ''}>Academy only</option></select><select data-cm="lvl"><option value="">All levels</option>${S.levels.map((l) => `<option value="${esc(l)}"${S.lvl === l ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <input data-cm="q" type="text" placeholder="Search by name or ID" value="${esc(S.q)}" style="flex:1;min-width:160px"><button class="btn btn-line btn-sm" type="button" data-cm="all">Tick everyone shown</button></div>
      <div style="max-height:280px;overflow:auto;border:1px solid #c6d6e4;border-radius:10px;padding:6px 10px">${list.length ? list.map((p) => `<label style="display:flex;gap:8px;align-items:center;margin:6px 0;font-weight:400"><input type="checkbox" data-cm="pick" value="${esc(p.id)}"${f.pick.indexOf(p.id) >= 0 ? ' checked' : ''}> ${esc(p.name)} <span class="sub">${esc(p.level)}${p.teacher ? ' · ' + esc(p.teacher) : ''}</span></label>`).join('') : '<span class="sub">No students match.</span>'}</div>
      <p class="sub">${f.pick.length} ticked</p>`;
  }
  function inner() {
    if (S.form && S.form.mode === 'new') {
      const f = S.form;
      return `<article class="c w12"><button class="btn btn-line btn-sm" type="button" data-cm="back">← All groups</button><h2 style="margin-top:12px">New group</h2>
        <label for="cmN">Group name</label><input id="cmN" data-cm="name" type="text" maxlength="50" value="${esc(f.name)}" placeholder="For example: Rābiʿah class">
        <label>Type</label><div><label style="display:inline-flex;gap:6px;margin-right:16px;font-weight:400"><input type="radio" name="cmk" data-cm="kind" value="class"${f.kind === 'class' ? ' checked' : ''}> Class group</label>
        <label style="display:inline-flex;gap:6px;font-weight:400"><input type="radio" name="cmk" data-cm="kind" value="hifdh"${f.kind === 'hifdh' ? ' checked' : ''}> Hifdh group (hifdh students only)</label></div>
        <label for="cmL">Level shown on the group (optional)</label><select id="cmL" data-cm="glevel"><option value="">None</option>${S.levels.map((l) => `<option value="${esc(l)}"${f.level === l ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <label>Choose the students</label>${S.people ? picker(f.kind, []) : '<p class="sub">Loading the students…</p>'}
        ${S.err ? `<div class="msg bad">${esc(S.err)}</div>` : ''}<div style="margin-top:12px"><button class="btn btn-ink" type="button" data-cm="create">Create group</button></div></article>`;
    }
    if (S.open) {
      const g = S.open.group, can = S.can;
      const mem = S.open.members.map((m) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #e3ecf3"><span>${esc(m.name)} <span class="sub" translate="no">${esc(m.id)}</span></span>${can ? `<button class="btn btn-line btn-sm" type="button" data-cm="rm" data-sid="${esc(m.id)}" data-name="${esc(m.name)}">Remove</button>` : ''}</div>`).join('');
      const msgs = S.open.messages.length ? S.open.messages.map((m) => `<div style="padding:8px 0;border-top:1px solid #e3ecf3"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(m.Name)}</b><span class="sub">${esc(when(m.Created))}</span></div>
        <div style="white-space:pre-wrap;${m.Removed ? 'color:#9b1c1c;text-decoration:line-through' : ''}">${esc(m.Body)}</div>
        <button class="btn btn-line btn-sm" type="button" data-cm="msg" data-id="${esc(m.MsgID)}">${m.Removed ? 'Restore message' : 'Remove message'}</button></div>`).join('') : '<p class="sub">No messages yet.</p>';
      const add = S.form && S.form.mode === 'add' ? `<article class="c w12"><h2>Add students</h2>${S.people ? picker(g.Kind, S.open.members.map((m) => m.id)) : '<p class="sub">Loading the students…</p>'}
        ${S.err ? `<div class="msg bad">${esc(S.err)}</div>` : ''}<div style="margin-top:12px"><button class="btn btn-ink btn-sm" type="button" data-cm="addgo">Add ticked students</button> <button class="btn btn-line btn-sm" type="button" data-cm="addno">Cancel</button></div></article>` : '';
      return `<article class="c w12"><button class="btn btn-line btn-sm" type="button" data-cm="back">← All groups</button>
        <h2 style="margin-top:12px">${esc(g.Name)} <span class="pill ${g.Open ? 'p-sky' : 'p-ink'}">${g.Open ? 'Open' : 'Closed'}</span></h2>
        <p class="sub">${g.Kind === 'hifdh' ? 'Hifdh group' : 'Class group'}${g.Level ? ' · ' + esc(g.Level) : ''} · made by ${esc(g.Creator)}</p>
        ${can ? `<button class="btn btn-line btn-sm" type="button" data-cm="rename" data-name="${esc(g.Name)}">Rename</button> <button class="btn btn-line btn-sm" type="button" data-cm="addopen">Add students</button> <button class="btn ${g.Open ? 'btn-line' : 'btn-ink'} btn-sm" type="button" data-cm="close" data-open="${g.Open ? 'false' : 'true'}" data-id="${esc(g.GroupID)}">${g.Open ? 'Close this group' : 'Reopen this group'}</button>` : '<p class="sub">Only the Dean changes groups and members. You can read and remove messages.</p>'}</article>
        ${add}<article class="c w12"><h2>Students (${S.open.members.length})</h2>${mem}</article>
        <article class="c w12"><h2>Messages</h2><p class="sub">Removed messages are hidden from students but stay visible here, struck through.</p>${msgs}</article>`;
    }
    if (S.list === null) return '<article class="c w12"><p class="sub">Loading…</p></article>';
    const rows = S.list.map((g) => `<tr><td><b>${esc(g.Name)}</b><br><span class="sub">${g.Kind === 'hifdh' ? 'Hifdh' : 'Class'}${g.Level ? ' · ' + esc(g.Level) : ''}</span></td><td>${g.Members}</td><td>${g.Messages}${g.Last ? '<br><span class="sub">' + esc(when(g.Last)) + '</span>' : ''}</td><td><span class="pill ${g.Open ? 'p-sky' : 'p-ink'}">${g.Open ? 'Open' : 'Closed'}</span></td><td><button class="btn btn-ink btn-sm" type="button" data-cm="open" data-id="${esc(g.GroupID)}">Open</button></td></tr>`).join('');
    return `<article class="c w12"><h2>Student groups</h2><p class="sub">Group chats for Madrasah and Academy classes, and for hifdh. ${S.can ? 'You make the groups and choose who is in them; students read and write.' : 'The Dean makes the groups. You can read every group and remove messages.'} Students cannot post links, and they are told staff can read their groups.</p>
      ${S.can ? '<button class="btn btn-ink" type="button" data-cm="new">New group</button>' : ''}
      ${S.list.length ? `<div class="acx-scroll"><table><thead><tr><th>Group</th><th>Students</th><th>Messages</th><th>State</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="sub">No groups yet.</p>'}</article>`;
  }
  function wire() {
    const root = cfg.root;
    root.addEventListener('input', (e) => {
      const k = e.target.dataset && e.target.dataset.cm;
      if (k === 'name' && S.form) S.form.name = e.target.value;
      else if (k === 'q') { S.q = e.target.value; const pos = e.target.selectionStart; paint(); const n = document.querySelector('[data-cm="q"]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
    });
    root.addEventListener('change', (e) => {
      const k = e.target.dataset && e.target.dataset.cm; if (!k || !S.form) return;
      if (k === 'pick') { const v = e.target.value, i = S.form.pick.indexOf(v); if (e.target.checked && i < 0) S.form.pick.push(v); else if (!e.target.checked && i >= 0) S.form.pick.splice(i, 1); paint(); }
      else if (k === 'kind') { S.form.kind = e.target.value; S.form.pick = []; paint(); }
      else if (k === 'glevel') S.form.level = e.target.value;
      else if (k === 'lvl') { S.lvl = e.target.value; paint(); }
      else if (k === 'prog') { S.prog = e.target.value; S.lvl = ''; paint(); }
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-cm]'); if (!b || b.tagName === 'INPUT' || b.tagName === 'SELECT') return; const a = b.dataset.cm;
      try {
        if (a === 'open') openGroup(b.dataset.id);
        else if (a === 'back') { S.open = null; S.form = null; S.list = null; S.err = ''; paint(); loadList(); }
        else if (a === 'new') { S.form = { mode: 'new', name: '', kind: 'class', level: '', pick: [] }; S.q = ''; S.lvl = ''; S.prog = ''; S.err = ''; paint(); await loadPeople(); paint(); }
        else if (a === 'all') { S.shown.forEach((id) => { if (S.form.pick.indexOf(id) < 0) S.form.pick.push(id); }); paint(); }
        else if (a === 'create') {
          b.disabled = true; const f = S.form;
          const d = await cfg.api(cfg.prefix + 'scnew', { name: f.name, kind: f.kind, level: f.level, memberIds: f.pick });
          if (d.ok) { cfg.toast('Group created.'); S.form = null; openGroup(d.groupId); } else { S.err = d.error || 'Could not create the group.'; b.disabled = false; paint(); }
        }
        else if (a === 'addopen') { S.form = { mode: 'add', pick: [] }; S.q = ''; S.lvl = ''; S.prog = ''; S.err = ''; paint(); await loadPeople(); paint(); }
        else if (a === 'addno') { S.form = null; S.err = ''; paint(); }
        else if (a === 'addgo') {
          if (!S.form.pick.length) return; b.disabled = true;
          const d = await cfg.api(cfg.prefix + 'scadd', { groupId: S.open.group.GroupID, memberIds: S.form.pick });
          if (d.ok) { S.open = d; S.form = null; S.err = ''; paint(); } else { S.err = d.error || 'Could not add them.'; b.disabled = false; paint(); }
        }
        else if (a === 'rename') { const n = prompt('New name for this group', b.dataset.name); if (n === null) return; const d = await cfg.api(cfg.prefix + 'screname', { groupId: S.open.group.GroupID, name: n }); if (d.ok) { S.open = d; paint(); } else cfg.toast(d.error || 'Could not rename it.', true); }
        else if (a === 'msg') { b.disabled = true; const d = await cfg.api(cfg.prefix + 'scdelmsg', { msgId: b.dataset.id, groupId: S.open.group.GroupID }); if (!d.ok) cfg.toast(d.error || 'Could not do that.', true); openGroup(S.open.group.GroupID); }
        else if (a === 'rm') { if (!confirm('Remove ' + b.dataset.name + ' from this group?')) return; const d = await cfg.api(cfg.prefix + 'scremove', { groupId: S.open.group.GroupID, studentId: b.dataset.sid }); cfg.toast(d.ok ? 'Student removed.' : (d.error || 'Could not remove.'), !d.ok); openGroup(S.open.group.GroupID); }
        else if (a === 'close') { const open = b.dataset.open === 'true'; if (!open && !confirm('Close this group? Students will not be able to write in it.')) return; const d = await cfg.api(cfg.prefix + 'scclose', { groupId: b.dataset.id, open }); cfg.toast(d.ok ? (open ? 'Group reopened.' : 'Group closed.') : (d.error || 'Could not do that.'), !d.ok); openGroup(b.dataset.id); }
      } catch (er) { cfg.toast('Could not reach the school server. Please try again.', true); }
    });
  }
  window.ChatMod = {
    init: function (c) { cfg = c; wire(); },
    view: function () { if (S.list === null && !S.loading && !S.open && !S.form) { S.loading = true; loadList().then(() => { S.loading = false; }); } return '<div class="grid" id="chmod">' + inner() + '</div>'; }
  };
})();
