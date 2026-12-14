/**
 * Himaayah staff registry, portals and ID cards (Staff.gs)
 * Add this file to the SAME Apps Script project as Code.gs. Nothing else needs setting up: the two tabs are created the first time they are used.
 *
 * Roles (edit ST_ROLES to add more). Every person gets a unique ID the moment they register: HIM-<role code>-<number>,
 * for example HIM-MKT-0001, HIM-SMM-0001, HIM-FIN-0001. The number counts up inside each role, so no two people ever share an ID.
 *
 * Tabs
 *   StaffRegistry  StaffID, Name, Email, Phone, Department, Role, Status, Active, AccessCode, Appointed, Created, LastSeen, Joined
 *   StaffLog       StaffID, Date, Kind, Title, Detail, Amount, Created
 *
 * Actions (all start with st_, routed from Code.gs by apply-staff.js)
 *   st_roles           public   the roles on the registration form
 *   st_register        public   a new staff member registers (name, email, phone, role). No bank or pay details are collected.
 *   st_me              staff    sign in with StaffID and access code: profile, ID card details, work log
 *   st_log_add         staff    add a work-log entry
 *   st_verify          public   anyone who scans the QR on a card (ID + check code) sees whether it is valid
 *   st_admin_list      owner    everyone who registered, newest first
 *   st_admin_approve   owner    set the appointment date, make the account active, create the access code and email it
 *   st_admin_decline   owner    decline a registration
 *   st_admin_code      owner    a new access code for someone who lost theirs
 *   st_admin_logs      owner    recent work-log entries of all staff
 * The owner signs in with the same Owner ID and access code as the owner dashboard.
 */

const ST_TAB = 'StaffRegistry', ST_LOGTAB = 'StaffLog', ST_SITE = 'https://www.himaayahschools.com';
const ST_HEAD = ['StaffID', 'Name', 'Email', 'Phone', 'Department', 'Role', 'Status', 'Active', 'AccessCode', 'Appointed', 'Created', 'LastSeen', 'Joined'];
const ST_LOGHEAD = ['StaffID', 'Date', 'Kind', 'Title', 'Detail', 'Amount', 'Created'];
const ST_WORK = ['Task', 'Report'];
const ST_DEPTS = ['Madrasah', 'Academy', 'Teenagers Circle', 'Skills School', 'Administration', 'Marketing', 'Finance', 'Student Affairs', 'Leadership'];
const ST_ROLES = [
  { code: 'MKT', name: 'Marketing Officer', dept: 'Marketing', kinds: ['Campaign', 'Lead', 'Report'] },
  { code: 'SMM', name: 'Social Media Manager', dept: 'Marketing', kinds: ['Post', 'Idea', 'Report'] },
  { code: 'FIN', name: 'Financial Operations Officer', dept: 'Finance', kinds: ['Income', 'Expense', 'Reconciliation note'] },
  { code: 'DSA', name: 'Dean of Students Affairs', dept: 'Student Affairs', kinds: ST_WORK },
  { code: 'DIR', name: 'Director', dept: 'Leadership', kinds: ST_WORK },
  { code: 'DDR', name: 'Deputy Director', dept: 'Leadership', kinds: ST_WORK },
  { code: 'ADM', name: 'Administrative Officer', dept: 'Administration', kinds: ST_WORK },
  { code: 'FSE', name: 'Financial Secretary', dept: 'Finance', kinds: ['Income', 'Expense', 'Reconciliation note'] },
  { code: 'TCH', name: 'Madrasah Teacher', dept: 'Madrasah', kinds: ST_WORK },
  { code: 'TUT', name: 'Academy Tutor', dept: 'Academy', kinds: ST_WORK },
  { code: 'MEN', name: 'Mentor', dept: 'Academy', kinds: ST_WORK },
  { code: 'GRD', name: 'Graphic Designer', dept: 'Marketing', kinds: ['Design', 'Idea', 'Report'] }
];
const ST_MONEY_KINDS = ['Income', 'Expense'];

function st_role_(codeOrName) { const k = String(codeOrName || '').trim().toUpperCase(); return ST_ROLES.filter(function (r) { return r.code === k || r.name.toUpperCase() === k; })[0] || null; }
function st_fail_(m) { throw new Error('USER:' + m); }
function st_str_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 200); }
function st_tab_(name, head) {
  const ss = ss_(); let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); }
  else {                                                      // a column added in a later version is added to the end of an older tab
    const have = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(function (h) { return String(h).trim(); });
    head.forEach(function (h) { if (have.indexOf(h) < 0) { have.push(h); sh.getRange(1, have.length).setValue(h).setFontWeight('bold'); } });
  }
  return sh;
}
function st_reg_() { st_tab_(ST_TAB, ST_HEAD); return table_(ST_TAB); }
function st_log_() { st_tab_(ST_LOGTAB, ST_LOGHEAD); return table_(ST_LOGTAB); }
function st_today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function st_secret_() {
  const p = PropertiesService.getScriptProperties(); let s = p.getProperty('STAFF_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('STAFF_SECRET', s); }
  return s;
}
function st_token_(id) {
  return Utilities.computeHmacSha256Signature(String(id).toUpperCase(), st_secret_()).slice(0, 5).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('').toUpperCase();
}
function st_newCode_() {
  const alpha = 'abcdefghjkmnpqrstuvwxyz23456789', h = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); let s = '';
  for (let i = 0; i < 8; i++) s += alpha.charAt(parseInt(h.substr(i * 3, 3), 16) % alpha.length);
  return s.slice(0, 4) + '-' + s.slice(4);
}
function st_limit_(key, max, secs) {
  const c = CacheService.getScriptCache(), n = Number(c.get(key) || 0);
  if (n >= max) st_fail_('Too many attempts. Please wait a few minutes and try again.');
  c.put(key, String(n + 1), secs);
}
function st_checkName_(name) {
  const parts = name.split(' ').filter(Boolean), real = parts.filter(function (w) { return w.replace(/[^A-Za-z\u00C0-\u024F]/g, '').length >= 2; });
  if (parts.length < 2 || real.length < 2 || !/^[A-Za-z\u00C0-\u024F\u02BB\u02BC'.\- ]+$/.test(name)) st_fail_('Enter your full real name: first name and surname.');
}
function st_nextId_(role, rows) {           // call under the lock
  let max = 0; const re = new RegExp('^HIM-' + role.code + '-(\\d+)$');
  rows.forEach(function (r) { const m = re.exec(String(r.StaffID).trim().toUpperCase()); if (m) max = Math.max(max, Number(m[1])); });
  return 'HIM-' + role.code + '-' + ('0000' + (max + 1)).slice(-4);
}

/* ---------- registration ---------- */
function st_register_(p) {
  if (String(p.website || '')) return { ok: true, staffId: 'HIM-XXX-0000' };                 // a bot filled the hidden field
  const name = st_str_(p.name, 80), email = st_str_(p.email, 120).toLowerCase(), ph = phone_normalise_(p.phone), role = st_role_(p.role), deptIn = st_str_(p.dept, 40), joined = String(p.joined || '').trim();
  st_checkName_(name);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) st_fail_('Enter a valid email address.');
  if (!ph.ok) st_fail_(ph.why);
  if (!role) st_fail_('Choose your role.');
  if (deptIn && ST_DEPTS.indexOf(deptIn) < 0) st_fail_('Choose your department from the list.');
  if (joined && (!/^\d{4}-\d{2}-\d{2}$/.test(joined) || isNaN(Date.parse(joined)) || joined > st_today_() || joined < '2015-01-01')) st_fail_('Enter the real date you joined Himaayah Schools, or leave it blank if you are new.');
  if (!(p.consent === true || p.consent === 'true')) st_fail_('Tick the box to confirm that your details are correct and may be used for your staff record and ID card.');
  st_limit_('streg', 120, 600);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const t = st_reg_();
    t.rows.forEach(function (r) {
      if (String(r.Status) === 'Declined') return;
      if (String(r.Email).trim().toLowerCase() === email) st_fail_('This email address is already registered. Your ID is ' + String(r.StaffID) + '.');
      if (String(r.Phone).replace(/\D/g, '') === ph.digits) st_fail_('This phone number is already registered. Your ID is ' + String(r.StaffID) + '.');
    });
    const id = st_nextId_(role, t.rows);
    append_(t, { StaffID: id, Name: name, Email: email, Phone: ph.digits, Department: deptIn || role.dept, Role: role.name, Status: 'Pending', Active: 'FALSE', Joined: joined, Created: Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm') }, ['StaffID', 'Phone']);
    st_mail_(email, SCHOOL_NAME + ': we received your staff registration',
      'Assalamu alaikum ' + name.split(' ')[0] + ',\n\nThank you for registering as ' + role.name + ' at ' + SCHOOL_NAME + '.\n\nYour staff ID: ' + id + '\n\nThe school will confirm your appointment and then send your access code to this email address. Keep your staff ID safe.\n\n' + SCHOOL_NAME);
    return { ok: true, staffId: id, role: role.name };
  } finally { lock.releaseLock(); }
}
function st_mail_(to, subject, body) {
  try { if (MailApp.getRemainingDailyQuota() < 1) return false; MailApp.sendEmail({ to: to, subject: subject, body: body, name: SCHOOL_NAME }); return true; } catch (e) { console.error(e); return false; }
}

/* ---------- a signed-in staff member ---------- */
function st_find_(id) { return st_reg_().rows.filter(function (r) { return String(r.StaffID).trim().toUpperCase() === String(id).trim().toUpperCase(); })[0]; }
function st_card_(r) {
  const role = st_role_(r.Role) || { name: String(r.Role), dept: String(r.Department) }, appointed = String(r.Appointed || '').slice(0, 10), ok = /^\d{4}-\d{2}-\d{2}$/.test(appointed);
  return { ready: ok, why: ok ? '' : 'Your card will be ready once the school sets your appointment date.', name: String(r.Name), title: role.name, dept: String(r.Department || role.dept), staffId: String(r.StaffID).trim(),
    appointed: ok ? appointed : '', verifyUrl: ST_SITE + '/staff-verify?c=' + encodeURIComponent(String(r.StaffID).trim()) + '&k=' + st_token_(r.StaffID) };
}
function st_me_(p) {
  const au = acd_auth_(ST_TAB, 'StaffID', p); if (au.error) return { ok: false, error: au.error };
  const r = au.row, role = st_role_(r.Role) || { kinds: [] };
  try { put_(au.t, r._row, 'LastSeen', Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm'), true); } catch (e) {}
  const logs = st_log_().rows.filter(function (l) { return String(l.StaffID).trim().toUpperCase() === String(r.StaffID).trim().toUpperCase(); }).slice(-60).reverse().map(st_logOut_);
  return { ok: true, me: { staffId: String(r.StaffID).trim(), name: String(r.Name), email: String(r.Email), role: String(r.Role), dept: String(r.Department), appointed: String(r.Appointed || '').slice(0, 10) }, card: st_card_(r), kinds: role.kinds, money: ST_MONEY_KINDS, logs: logs, today: st_today_() };
}
function st_logOut_(l) { return { date: String(l.Date).slice(0, 10), kind: String(l.Kind), title: String(l.Title), detail: String(l.Detail), amount: l.Amount === '' ? '' : Number(l.Amount), staffId: String(l.StaffID) }; }
function st_logAdd_(p) {
  const au = acd_auth_(ST_TAB, 'StaffID', p); if (au.error) return { ok: false, error: au.error };
  const r = au.row, role = st_role_(r.Role); if (!role) return { ok: false, error: 'Your role is not set up for a work log yet.' };
  const kind = String(p.kind || ''); if (role.kinds.indexOf(kind) < 0) return { ok: false, error: 'Choose a type of entry.' };
  const title = st_str_(p.title, 120), detail = st_str_(p.detail, 600), date = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? String(p.date) : st_today_();
  if (title.length < 3) return { ok: false, error: 'Give the entry a short title.' };
  let amount = '';
  if (ST_MONEY_KINDS.indexOf(kind) >= 0) { amount = Math.round(Number(String(p.amount || '').replace(/,/g, '')) * 100) / 100; if (!(amount > 0) || amount > 1e10) return { ok: false, error: 'Enter the amount in naira, for example 15000.' }; }
  st_limit_('stlog' + String(r.StaffID), 200, 3600);
  append_(st_log_(), { StaffID: String(r.StaffID).trim(), Date: date, Kind: kind, Title: title, Detail: detail, Amount: amount, Created: Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm') }, ['StaffID', 'Date', 'Title', 'Detail']);
  return { ok: true };
}
function st_verify_(p) {
  const id = String(p.c || p.id || '').trim().toUpperCase(), k = String(p.k || '').trim().toUpperCase(); st_limit_('stver', 400, 600);
  const r = id && k && k === st_token_(id) ? st_find_(id) : null;
  if (!r || String(r.Active) !== 'TRUE' || !/^\d{4}-\d{2}-\d{2}/.test(String(r.Appointed || ''))) return { ok: true, valid: false };
  const a = String(r.Appointed).slice(0, 10), y = Number(a.slice(0, 4)) + 1, until = y + a.slice(4), expired = until < st_today_();
  const parts = String(r.Name).split(' ').filter(Boolean);
  return { ok: true, valid: !expired, expired: expired, name: parts[0] + ' ' + parts.slice(1).map(function (w) { return w.charAt(0) + '.'; }).join(' '), role: String(r.Role), staffId: String(r.StaffID).trim(), until: until };
}

/* ---------- the owner ---------- */
function st_owner_(p) { const au = acd_auth_(OW_TAB, 'OwnerID', p); return au.error ? { error: au.error } : { ok: true }; }
function st_adminRow_(r) { return { staffId: String(r.StaffID).trim(), name: String(r.Name), email: String(r.Email), phone: String(r.Phone), dept: String(r.Department), role: String(r.Role), status: String(r.Status), appointed: String(r.Appointed || '').slice(0, 10), joined: String(r.Joined || '').slice(0, 10), created: String(r.Created || ''), lastSeen: String(r.LastSeen || '') }; }
function st_admin_(p) {
  const o = st_owner_(p); if (o.error) return { ok: false, error: o.error };
  const op = String(p.op || '');
  if (op === 'st_admin_list') { return { ok: true, people: st_reg_().rows.filter(function (r) { return r.StaffID; }).reverse().map(st_adminRow_), roles: ST_ROLES.map(function (r) { return { code: r.code, name: r.name }; }), today: st_today_() }; }
  if (op === 'st_admin_logs') { return { ok: true, logs: st_log_().rows.filter(function (l) { return l.StaffID; }).slice(-200).reverse().map(st_logOut_) }; }
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const t = st_reg_(), r = t.rows.filter(function (x) { return String(x.StaffID).trim().toUpperCase() === String(p.staffId || '').trim().toUpperCase(); })[0];
    if (!r) return { ok: false, error: 'That staff ID was not found.' };
    if (op === 'st_admin_decline') { put_(t, r._row, 'Status', 'Declined', true); put_(t, r._row, 'Active', 'FALSE', true); return { ok: true }; }
    if (op === 'st_admin_approve' || op === 'st_admin_code') {
      let appointed = String(r.Appointed || '').slice(0, 10);
      if (op === 'st_admin_approve') { appointed = String(p.appointed || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(appointed) || isNaN(Date.parse(appointed))) return { ok: false, error: 'Enter the appointment date.' }; }
      else if (String(r.Active) !== 'TRUE') return { ok: false, error: 'Approve this person first.' };
      const code = st_newCode_();
      put_(t, r._row, 'AccessCode', code); if (op === 'st_admin_approve') { put_(t, r._row, 'Appointed', appointed, true); put_(t, r._row, 'Status', 'Active', true); put_(t, r._row, 'Active', 'TRUE', true); }
      const sent = st_mail_(String(r.Email), SCHOOL_NAME + ': your staff portal access',
        'Assalamu alaikum ' + String(r.Name).split(' ')[0] + ',\n\nYour staff account at ' + SCHOOL_NAME + ' is ready.\n\nStaff ID: ' + String(r.StaffID).trim() + '\nAccess code: ' + code + '\n\nSign in at ' + ST_SITE + '/staff-portal\nYour appointment date is ' + appointed + '. Your staff ID card is under "My ID card" in the portal.\n\nKeep your access code private.\n\n' + SCHOOL_NAME);
      return { ok: true, code: code, emailed: sent };           // shown to the owner once, in case the email does not arrive
    }
    return { ok: false, error: 'Unknown request.' };
  } finally { lock.releaseLock(); }
}

function staffFromRequest(p) {
  try {
    const op = String(p.action || ''); p.op = op;
    if (op === 'st_roles') return { ok: true, roles: ST_ROLES.map(function (r) { return { code: r.code, name: r.name, dept: r.dept }; }), depts: ST_DEPTS };
    if (op === 'st_register') return st_register_(p);
    if (op === 'st_verify') return st_verify_(p);
    if (op === 'st_me') return st_me_(p);
    if (op === 'st_log_add') return st_logAdd_(p);
    if (/^st_admin_/.test(op)) return st_admin_(p);
    return { ok: false, error: 'Unknown request.' };
  } catch (e) {
    const m = String(e && e.message || e);
    if (m.indexOf('USER:') === 0) return { ok: false, error: m.slice(5) };
    console.error(e); return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}
