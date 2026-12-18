/**
 * StudentChats.gs : group chats for Madrasah and Academy students, like a WhatsApp group, for a class or for hifdh. ONLY THE DEAN makes groups and chooses who is in them.
 *
 * Add this file to the Apps Script project next to Code.gs. The tabs ChatGroups, ChatMembers and ChatMessages are created the first time they are needed.
 *
 * RULES
 *  - Students cannot make groups or add people. They see the groups the Dean put them in, read, and write. Students only: SC_MAX_CHARS characters a message, text only,
 *    links refused, at most SC_RATE messages a minute. A student can delete their own messages.
 *  - A student whose fee is overdue (the day after the due date) cannot open, read or write in any group until the payment is applied.
 *  - The Dean makes a group (class or hifdh), adds and removes students, renames it, closes or reopens it. A hifdh group takes only students who take hifdh.
 *  - The Dean and the Owner can read every group and remove (or restore) a message. Only the Dean changes groups and members.
 *
 * ACTIONS (student, with id and code):  sc_list | sc_open | sc_poll | sc_send | sc_delmsg
 * ACTIONS (Dean as dean_sc..., Owner as ow_sc...):  scgroups | scread | scdelmsg   (both)    scpeople | scnew | scadd | scremove | screname | scclose   (Dean only)
 */
const SC_TABS = {
  ChatGroups: ['GroupID', 'Kind', 'Name', 'Level', 'Teacher', 'CreatorID', 'CreatorName', 'Active', 'Created', 'ClosedBy'],
  ChatMembers: ['GroupID', 'StudentID', 'Role', 'Joined'],
  ChatMessages: ['MsgID', 'GroupID', 'StudentID', 'Name', 'Body', 'Created', 'Removed', 'RemovedBy']
};
const SC_MAX_MEMBERS = 60;
const SC_MAX_CHARS = 600;
const SC_RATE = 20;
const SC_FEED = 150;

function sc_fail_(m) { throw new Error('USER:' + m); }
function sc_tab_(name) {
  let sh = ss_().getSheetByName(name);
  if (!sh) { sh = ss_().insertSheet(name); sh.getRange(1, 1, 1, SC_TABS[name].length).setValues([SC_TABS[name]]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return table_(name);
}
function sc_txt_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, n); }
function sc_id_(prefix) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(); }
function sc_kind_(v) { return String(v) === 'hifdh' ? 'hifdh' : 'class'; }
function sc_bump_(gid) { try { CacheService.getScriptCache().put('scv:' + key_(gid), String(Date.now()), 21600); } catch (e) {} }
function sc_ver_(gid) { try { return CacheService.getScriptCache().get('scv:' + key_(gid)) || '0'; } catch (e) { return '0'; } }

/* Everyone who may be in a chat group: active Madrasah students (not the TBC programme) and active Academy students.
   An Academy row is a copy marked  _acd: true  (the sheet row is not changed). */
function sc_students_() {
  const map = {};
  table_('Students').rows.forEach(function (r) { if (r.StudentID && key_(r.Active) !== 'FALSE' && !tbcIs_(r)) map[key_(r.StudentID)] = r; });
  try {
    acd_t_(ACD.Students).rows.forEach(function (r) {
      if (r.StudentID && key_(r.Active) !== 'FALSE' && !map[key_(r.StudentID)]) map[key_(r.StudentID)] = Object.assign({}, r, { _acd: true });
    });
  } catch (e) { console.error(e); }
  return map;
}
function sc_membersBy_() {
  const by = {};
  sc_tab_('ChatMembers').rows.forEach(function (m) { if (m.GroupID && m.StudentID) (by[key_(m.GroupID)] = by[key_(m.GroupID)] || []).push(m); });
  return by;
}
function sc_group_(gid) {
  const g = sc_tab_('ChatGroups').rows.filter(function (x) { return key_(x.GroupID) === key_(gid); })[0];
  if (!g) sc_fail_('That group was not found.');
  return g;
}
function sc_member_(gid, sid) { return sc_tab_('ChatMembers').rows.filter(function (m) { return key_(m.GroupID) === key_(gid) && key_(m.StudentID) === key_(sid); })[0]; }
/* The student must be a member of an open group. Returns { g, m }. */
function sc_mine_(me, gid) {
  const g = sc_group_(gid), m = sc_member_(gid, me.StudentID);
  if (!m) sc_fail_('You are not in that group.');
  if (key_(g.Active) === 'FALSE') sc_fail_('This group has been closed.');
  return { g: g, m: m };
}
function sc_msgOut_(r, forStaff) {
  const gone = key_(r.Removed) === 'TRUE';
  return { MsgID: String(r.MsgID), StudentID: String(r.StudentID), Name: String(r.Name || ''), Body: gone && !forStaff ? '' : String(r.Body || ''), Removed: gone, Created: iso_(r.Created, true) };
}
function sc_feed_(gid, forStaff) {
  const rows = sc_tab_('ChatMessages').rows.filter(function (r) { return r.MsgID && key_(r.GroupID) === key_(gid); });
  return rows.slice(-SC_FEED).map(function (r) { return sc_msgOut_(r, forStaff); });
}
function sc_groupOut_(g, members) {
  const ms = members || [];
  return { GroupID: String(g.GroupID), Kind: String(g.Kind || 'class'), Name: String(g.Name), Level: String(g.Level || ''), Creator: String(g.CreatorName || ''), Members: ms.length };
}

function sc_list_(me) {
  const by = sc_membersBy_();
  const mine = sc_tab_('ChatGroups').rows.filter(function (g) {
    return g.GroupID && key_(g.Active) !== 'FALSE' && (by[key_(g.GroupID)] || []).some(function (m) { return key_(m.StudentID) === key_(me.StudentID); });
  });
  return { ok: true, groups: mine.map(function (g) { return sc_groupOut_(g, by[key_(g.GroupID)]); }), maxChars: SC_MAX_CHARS };
}
function sc_open_(me, p) {
  const x = sc_mine_(me, p.groupId), all = sc_students_(), by = sc_membersBy_()[key_(x.g.GroupID)] || [];
  return { ok: true, group: sc_groupOut_(x.g, by), v: sc_ver_(x.g.GroupID), me: String(me.StudentID).trim(),
    members: by.map(function (m) { const s = all[key_(m.StudentID)]; return { id: String(m.StudentID).trim(), name: s ? String(s.Name || '') : String(m.StudentID) }; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); }),
    messages: sc_feed_(x.g.GroupID, false) };
}
function sc_poll_(me, p) {
  const v = sc_ver_(p.groupId);
  if (v !== '0' && String(p.v || '') === v) return { ok: true, same: true, v: v };
  return sc_open_(me, p);
}
function sc_send_(me, p) {
  const x = sc_mine_(me, p.groupId), body = sc_txt_(p.body, SC_MAX_CHARS);
  if (!body) sc_fail_('Write a message first.');
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|ng|io|me|ly|co|app)\b/i.test(body)) sc_fail_('Links are not allowed in student groups.');
  const cache = CacheService.getScriptCache(), rk = 'scr:' + key_(me.StudentID), n = Number(cache.get(rk) || 0) + 1;
  if (n > SC_RATE) sc_fail_('You are sending too fast. Wait a minute and try again.');
  cache.put(rk, String(n), 60);
  append_(sc_tab_('ChatMessages'), { MsgID: sc_id_('M-'), GroupID: String(x.g.GroupID), StudentID: String(me.StudentID).trim(), Name: String(me.Name || ''), Body: body, Created: acd_now_(), Removed: 'FALSE' }, ['MsgID', 'GroupID', 'StudentID', 'Name', 'Body', 'Created']);
  sc_bump_(x.g.GroupID);
}
function sc_delmsg_(me, p) {
  const t = sc_tab_('ChatMessages'), r = t.rows.filter(function (m) { return key_(m.MsgID) === key_(p.msgId); })[0];
  if (!r) sc_fail_('That message was not found.');
  sc_mine_(me, r.GroupID);
  if (key_(r.StudentID) !== key_(me.StudentID)) sc_fail_('You can delete only your own messages.');
  put_(t, r._row, 'Removed', 'TRUE'); put_(t, r._row, 'RemovedBy', String(me.StudentID).trim(), true);
  sc_bump_(r.GroupID);
  return String(r.GroupID);
}
function sc_delMembers_(gid, ids) {
  const sh = ss_().getSheetByName('ChatMembers'), set = {}; ids.forEach(function (k) { set[key_(k)] = true; });
  sc_tab_('ChatMembers').rows.filter(function (m) { return key_(m.GroupID) === key_(gid) && set[key_(m.StudentID)]; })
    .map(function (m) { return m._row; }).sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRows(r, 1); });
  sc_bump_(gid);
}
/* ---------- router for students (called from doPost in Code.gs) ---------- */
function studentChatFromRequest(p) {
  try {
    const academy = String(p.programme || '').toLowerCase() === 'academy';
    let a;
    if (academy) { const au = acd_studentAuth_(p); a = au.error ? { error: au.error } : { st: au.row }; }   // an Academy student signs in with the Academy login
    else a = auth_(p.id, p.code);
    if (a.error) return { ok: false, error: a.error };
    const me = a.st, act = String(p.action || '');
    if (!academy && tbcIs_(me)) return { ok: false, error: 'Student groups are for Madrasah and Academy students.' };
    if (classLocked_(me)) return { ok: false, error: 'Your groups are paused because your fee is overdue. They come back as soon as the payment is applied.', locked: true };
    if (act === 'sc_list') return sc_list_(me);
    if (act === 'sc_open') return sc_open_(me, p);
    if (act === 'sc_poll') return sc_poll_(me, p);
    if (act !== 'sc_send' && act !== 'sc_delmsg') return { ok: false, error: 'Only the Dean can make groups and choose who is in them.' };
    const lock = LockService.getScriptLock(); lock.waitLock(15000);
    try {
      if (act === 'sc_send') sc_send_(me, p); else p.groupId = sc_delmsg_(me, p);
    } finally { lock.releaseLock(); }
    return sc_open_(me, p);
  } catch (err) {
    if (/^USER:/.test(String(err && err.message))) return { ok: false, error: String(err.message).slice(5) };
    console.error(err);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

/* ---------- Dean and Owner ---------- */
function sc_names_(ids) {
  const all = sc_students_(), out = [];
  (Array.isArray(ids) ? ids : []).forEach(function (x) {
    const k = key_(x); if (!k || out.indexOf(k) >= 0) return;
    if (!all[k]) sc_fail_('One of the students was not found, or has left.');
    out.push(k);
  });
  return out;
}
function sc_hifdhOnly_(kind, ids) {
  if (kind !== 'hifdh') return;
  const all = sc_students_();
  ids.forEach(function (k) { if (all[k]._acd || !st_track_(all[k]).hifdh) sc_fail_('A hifdh group takes only students who are registered for hifdh (' + String(all[k].Name || k) + ' is not).'); });
}
/* Everyone can read and remove messages. Only the Dean (p._panel === 'dean') makes groups and changes who is in them. */
function sc_mod_(who, a, p) {
  a = String(a).replace(/^(dean_|ow_)/, '');
  const dean = String(p._panel) === 'dean';
  try {
    const all = sc_students_();
    if (a === 'scpeople') {
      if (!dean) return { ok: false, error: 'Only the Dean can do that.' };
      const tutors = (function () { try { return acd_tutorNames_(); } catch (e) { return {}; } })();
      return { ok: true, levels: ANN_LEVELS_, people: Object.keys(all).map(function (k) { const s = all[k];
        if (s._acd) return { id: String(s.StudentID).trim(), name: String(s.Name || ''), prog: 'Academy', level: 'Academy' + (s.Track ? ' · ' + String(s.Track) : ''), teacher: tutors[key_(s.TutorID)] || '', hifdh: false };
        return { id: String(s.StudentID).trim(), name: String(s.Name || ''), prog: 'Madrasah', level: String(s.Level || ''), teacher: String(s.Teacher || ''), hifdh: st_track_(s).hifdh }; })
        .sort(function (x, y) { return x.name.localeCompare(y.name); }) };
    }
    if (a === 'scgroups') {
      const by = sc_membersBy_(), msgs = {};
      sc_tab_('ChatMessages').rows.forEach(function (r) { if (r.MsgID && key_(r.Removed) !== 'TRUE') { const k = key_(r.GroupID); const o = msgs[k] = msgs[k] || { n: 0, last: '' }; o.n++; const c = iso_(r.Created, true); if (c > o.last) o.last = c; } });
      return { ok: true, canEdit: dean, groups: sc_tab_('ChatGroups').rows.filter(function (g) { return g.GroupID; }).map(function (g) {
        const k = key_(g.GroupID), m = msgs[k] || { n: 0, last: '' };
        return { GroupID: String(g.GroupID), Kind: String(g.Kind || 'class'), Name: String(g.Name), Level: String(g.Level || ''), Creator: String(g.CreatorName || ''), Open: key_(g.Active) !== 'FALSE',
          Members: (by[k] || []).length, Messages: m.n, Last: m.last, Created: iso_(g.Created, true) };
      }).sort(function (x, y) { return (y.Last || y.Created) < (x.Last || x.Created) ? -1 : 1; }) };
    }
    if (a === 'scread') {
      const g = sc_group_(p.groupId), by = sc_membersBy_()[key_(g.GroupID)] || [];
      return { ok: true, canEdit: dean, group: { GroupID: String(g.GroupID), Name: String(g.Name), Kind: String(g.Kind), Level: String(g.Level || ''), Creator: String(g.CreatorName || ''), Open: key_(g.Active) !== 'FALSE' },
        members: by.map(function (m) { const s = all[key_(m.StudentID)]; return { id: String(m.StudentID).trim(), name: s ? String(s.Name || '') : String(m.StudentID) }; }),
        messages: sc_feed_(g.GroupID, true) };
    }
    if (a !== 'scdelmsg' && !dean) return { ok: false, error: 'Only the Dean can do that.' };
    const lock = LockService.getScriptLock(); lock.waitLock(15000);
    let created = '';
    try {
      if (a === 'scdelmsg') {
        const t = sc_tab_('ChatMessages'), r = t.rows.filter(function (m) { return key_(m.MsgID) === key_(p.msgId); })[0];
        if (!r) sc_fail_('That message was not found.');
        const gone = key_(r.Removed) === 'TRUE';
        put_(t, r._row, 'Removed', gone ? 'FALSE' : 'TRUE'); put_(t, r._row, 'RemovedBy', gone ? '' : String(who), true);
        sc_bump_(r.GroupID);
      } else if (a === 'scnew') {
        const kind = sc_kind_(p.kind), name = sc_txt_(p.name, 50), level = ANN_LEVELS_.indexOf(String(p.level)) >= 0 ? String(p.level) : '';
        if (name.length < 2) sc_fail_('Give the group a name.');
        const ids = sc_names_(p.memberIds); sc_hifdhOnly_(kind, ids);
        if (ids.length > SC_MAX_MEMBERS) sc_fail_('A group can have at most ' + SC_MAX_MEMBERS + ' students.');
        created = sc_id_('SG-'); const when = acd_now_();
        append_(sc_tab_('ChatGroups'), { GroupID: created, Kind: kind, Name: name, Level: level, CreatorID: String(p._panel), CreatorName: String(who), Active: 'TRUE', Created: when }, ['GroupID', 'Name', 'Level', 'CreatorID', 'CreatorName', 'Created']);
        const mt = sc_tab_('ChatMembers'); ids.forEach(function (k) { append_(mt, { GroupID: created, StudentID: k, Role: 'MEMBER', Joined: when }, ['GroupID', 'StudentID', 'Joined']); });
        sc_bump_(created);
      } else if (a === 'scadd') {
        const g = sc_group_(p.groupId), have = (sc_membersBy_()[key_(g.GroupID)] || []).map(function (m) { return key_(m.StudentID); });
        const ids = sc_names_(p.memberIds).filter(function (k) { return have.indexOf(k) < 0; }); sc_hifdhOnly_(sc_kind_(g.Kind), ids);
        if (have.length + ids.length > SC_MAX_MEMBERS) sc_fail_('A group can have at most ' + SC_MAX_MEMBERS + ' students.');
        const mt = sc_tab_('ChatMembers'), when = acd_now_();
        ids.forEach(function (k) { append_(mt, { GroupID: String(g.GroupID), StudentID: k, Role: 'MEMBER', Joined: when }, ['GroupID', 'StudentID', 'Joined']); });
        sc_bump_(g.GroupID);
      } else if (a === 'scremove') {
        sc_group_(p.groupId);
        if (!sc_member_(p.groupId, p.studentId)) sc_fail_('That student is not in the group.');
        sc_delMembers_(p.groupId, [p.studentId]);
      } else if (a === 'screname') {
        const g = sc_group_(p.groupId), n = sc_txt_(p.name, 50);
        if (n.length < 2) sc_fail_('Give the group a name.');
        put_(sc_tab_('ChatGroups'), g._row, 'Name', n, true); sc_bump_(g.GroupID);
      } else if (a === 'scclose') {
        const g = sc_group_(p.groupId), open = p.open === true || String(p.open) === 'true';
        put_(sc_tab_('ChatGroups'), g._row, 'Active', open ? 'TRUE' : 'FALSE'); put_(sc_tab_('ChatGroups'), g._row, 'ClosedBy', open ? '' : String(who), true);
        sc_bump_(g.GroupID);
      } else return { ok: false, error: 'Unknown action.' };
    } finally { lock.releaseLock(); }
    if (a === 'scnew') return { ok: true, groupId: created };
    return (a === 'scadd' || a === 'scremove' || a === 'screname' || a === 'scclose' || a === 'scdelmsg') && p.groupId ? sc_mod_(who, 'scread', p) : { ok: true };
  } catch (err) {
    if (/^USER:/.test(String(err && err.message))) return { ok: false, error: String(err.message).slice(5) };
    console.error(err);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}
