/**
 * PublicMock.gs - the free public UTME weekend mock (page: utme-mock).
 *
 * HOW IT WORKS
 *  - Anyone can register with a name, phone number and email address (no password). Signing in again uses the same phone and email.
 *  - Every weekend the mock is open from Saturday PM_OPEN_HOUR to Sunday PM_LAST_START_HOUR (school time, Africa/Lagos). Nobody can START after
 *    that. Once started, a person has PM_MINUTES; the timer is kept on the SERVER, so refreshing or switching device never gives extra time.
 *  - The paper is English (60) plus three subjects (40 each), scored out of 400 like the real UTME. The person chooses one of the four
 *    combinations in ACM_COMBOS (AcademyMocks.gs). Questions come from the same AcademyMockBank tab as the Academy Sunday mock, the least used first.
 *    The questions for a weekend are frozen into the PublicMockQs tab the first time anyone starts, so every candidate gets the same questions.
 *  - Options are shuffled per person. The correct answers never leave Apps Script until the weekend is over (then people can review their paper).
 *  - The score shows the moment a person submits. The leaderboard shows first name and last initial for everyone. Everyone registers with a real full name, phone number and email; nobody is anonymous.
 *  - Tabs created for you: PublicMockPeople (every registrant is also an admission lead), PublicMockAttempts, PublicMockWeeks, PublicMockQs.
 *
 * SETUP: add this file, replace Code.gs, make sure the AcademyMockBank tab has questions (see SETUP-PUBLIC-MOCK.md), Deploy > New version.
 * Optional: run publicMockSweepSetup once. It adds a trigger that marks anyone who left without submitting.
 */
const PM_OPEN_HOUR = 9;            // Saturday, school time
const PM_LAST_START_HOUR = 21;     // Sunday, school time: nobody can start after this
const PM_MINUTES = 120;
const PM_GRACE_SEC = 45;
const PM_BOARD_SIZE = 50;
const PM_TOP_SIZE = 5;
const PM_SETTEXT_MAX = 5;          // at most this many questions on the prescribed English text in a public paper: most candidates have not read it, so the English paper is mainly comprehension, lexis, structure and oral English
const PM_SITE = 'https://www.himaayahschools.com';
const PM_TABS = {
  People: ['PID', 'Name', 'Phone', 'Email', 'Token', 'ShowName', 'Created', 'LastSeen'],
  Attempts: ['Weekend', 'PID', 'Name', 'Display', 'Combo', 'Started', 'Deadline', 'Answers', 'Switches', 'Submitted', 'How', 'S1', 'S2', 'S3', 'S4', 'Total'],
  Weeks: ['Weekend', 'FirstRow', 'Count', 'Built'],
  Qs: ['Weekend', 'Subject', 'BankID', 'Passage', 'Question', 'Right', 'Wrong1', 'Wrong2', 'Wrong3', 'Explanation'],
  Top: ['Weekend', 'Rank', 'PID', 'Name', 'Phone', 'Email', 'Combo', 'Total', 'Shown', 'Recorded']
};
const PM_TAB_NAMES = { People: 'PublicMockPeople', Attempts: 'PublicMockAttempts', Weeks: 'PublicMockWeeks', Qs: 'PublicMockQs', Top: 'PublicMockTop' };
var PM_NOW_OVERRIDE_ = 0;          // tests only
function pm_setNow_(ms) { PM_NOW_OVERRIDE_ = Number(ms) || 0; }
function pm_now_() { return PM_NOW_OVERRIDE_ || Date.now(); }

/* Google Sheets turns 2026-12-13 into a real date. Read a weekend back as the text yyyy-MM-dd, so it matches however it was stored. */
function pm_wk_(v) { return Object.prototype.toString.call(v) === '[object Date]' ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd') : String(v); }
function pm_sheet_(key) {
  const ss = ss_(), name = PM_TAB_NAMES[key], want = PM_TABS[key];
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, want.length).setValues([want]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
function pm_rows_(key) {            // [{ _row, ...columns }]
  const sh = pm_sheet_(key), last = sh.getLastRow(), head = PM_TABS[key];
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, head.length).getValues().map(function (r, i) { const o = { _row: i + 2 }; head.forEach(function (h, j) { o[h] = h === 'Weekend' ? pm_wk_(r[j]) : r[j]; }); return o; });
}
function pm_append_(key, row) { const sh = pm_sheet_(key), at = sh.getLastRow() + 1; if (PM_TABS[key][0] === 'Weekend') sh.getRange(at, 1).setNumberFormat('@'); sh.getRange(at, 1, 1, row.length).setValues([row]); }
function pm_fail_(m) { throw new Error('USER:' + m); }
function pm_str_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 200); }

/* ---------- the weekend ---------- */
function pm_day_(ms, plusDays) { return Utilities.formatDate(new Date(ms + (plusDays || 0) * 86400000), tz_(), 'yyyy-MM-dd'); }
function pm_weekend_(satIso) {      // { sat, sun, opens, latest, end }
  const sat = satIso, sunMs = ex_epoch_(sat + 'T12:00') + 86400000, sun = Utilities.formatDate(new Date(sunMs), tz_(), 'yyyy-MM-dd');
  const opens = ex_epoch_(sat + 'T' + ('0' + PM_OPEN_HOUR).slice(-2) + ':00'), latest = ex_epoch_(sun + 'T' + ('0' + PM_LAST_START_HOUR).slice(-2) + ':00');
  return { sat: sat, sun: sun, opens: opens, latest: latest, end: latest + PM_MINUTES * 60000 + PM_GRACE_SEC * 1000 };
}
function pm_currentSat_(now) {       // Saturday of this weekend (Sat or Sun), or of the coming one (Mon to Fri)
  const dow = Number(Utilities.formatDate(new Date(now), tz_(), 'u'));   // 1 Monday ... 7 Sunday
  const back = dow === 6 ? 0 : dow === 7 ? 1 : 0, ahead = dow === 6 || dow === 7 ? 0 : 6 - dow;
  return pm_day_(now, ahead - back);
}
function pm_prevSat_(sat) { return Utilities.formatDate(new Date(ex_epoch_(sat + 'T12:00') - 7 * 86400000), tz_(), 'yyyy-MM-dd'); }
function pm_nextSat_(sat) { return Utilities.formatDate(new Date(ex_epoch_(sat + 'T12:00') + 7 * 86400000), tz_(), 'yyyy-MM-dd'); }
function pm_combos_() { return ACM_COMBOS.map(function (c) { return { key: c.key, name: c.name, subjects: c.subjects }; }); }
function pm_combo_(key) { return ACM_COMBOS.filter(function (c) { return c.key === key; })[0]; }
function pm_label_(sat) { return nice_(sat); }

/* ---------- people ---------- */
// ShowName is 'FULL' for everyone who registered with the consent box ticked: the full real name is shown.
// Older rows hold 'TRUE' and keep the short form "First L.".
function pm_display_(name, showName) {
  if (String(showName) === 'FULL') return String(name);
  const parts = String(name).split(' ').filter(Boolean);
  return parts.length > 1 ? parts[0] + ' ' + parts[parts.length - 1].charAt(0).toUpperCase() + '.' : (parts[0] || 'Candidate');
}
function pm_token_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 32); }
function pm_person_(token) {
  token = String(token || '');
  const m = /^(PM\d{5})\.([0-9a-f]{32})$/.exec(token); if (!m) return null;
  const n = Number(m[1].slice(2)), sh = pm_sheet_('People'), head = PM_TABS.People;
  const test = function (row) { if (row < 2 || row > sh.getLastRow()) return null; const v = sh.getRange(row, 1, 1, head.length).getValues()[0]; return String(v[0]) === m[1] && String(v[4]) === m[2] ? { _row: row, PID: v[0], Name: v[1], Phone: v[2], Email: v[3], ShowName: String(v[5]) } : null; };
  const fast = test(n + 1); if (fast) return fast;
  const all = pm_rows_('People'); for (let i = 0; i < all.length; i++) if (String(all[i].PID) === m[1] && String(all[i].Token) === m[2]) return { _row: all[i]._row, PID: all[i].PID, Name: all[i].Name, Phone: all[i].Phone, Email: all[i].Email, ShowName: String(all[i].ShowName) };
  return null;
}
function pm_limit_(key, max, secs) {
  const c = CacheService.getScriptCache(), n = Number(c.get(key) || 0);
  if (n >= max) pm_fail_('Too many attempts. Please wait a few minutes and try again.');
  c.put(key, String(n + 1), secs);
}
/* Real names only: at least a first name and a surname, letters only, no placeholders. */
const PM_FAKE_NAMES = ['anonymous', 'anon', 'test', 'tester', 'testing', 'admin', 'user', 'candidate', 'student', 'name', 'fake', 'nil', 'none', 'null', 'nobody', 'unknown', 'guest', 'asdf', 'qwerty', 'abc', 'xyz', 'john doe', 'jane doe', 'first last', 'firstname lastname', 'full name'];
const PM_FAKE_MAIL = ['mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', '10minutemail.com', '10minutemail.net', 'tempmail.com', 'temp-mail.org', 'tempmail.net', 'yopmail.com', 'trashmail.com', 'throwawaymail.com', 'getnada.com', 'maildrop.cc', 'dispostable.com', 'fakeinbox.com', 'mailnesia.com', 'mohmal.com', 'emailondeck.com', 'burnermail.io'];
function pm_checkName_(name) {
  const parts = String(name).split(' ').filter(Boolean), low = String(name).toLowerCase().replace(/\s+/g, ' ');
  const bad = parts.length < 2 || parts.some(function (w) { return w.replace(/[.\-\u2019']/g, '').length < 2 || !/^[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F.\-\u2019']*$/.test(w); });
  if (bad) pm_fail_('Enter your real full name: first name and surname, using letters only.');
  if (PM_FAKE_NAMES.indexOf(low) >= 0 || parts.some(function (w) { return PM_FAKE_NAMES.indexOf(w.toLowerCase()) >= 0 && parts.length < 3; }) || parts[0].toLowerCase() === parts[1].toLowerCase()) pm_fail_('Enter your real full name. Everyone on the leaderboard uses their real name.');
}
function pm_register_(p) {
  if (String(p.website || '')) return { ok: true, token: 'PM00000.' + '0'.repeat(32), name: 'Candidate' };   // a bot filled the hidden field: pretend it worked
  const name = pm_str_(p.name, 60), email = pm_str_(p.email, 120).toLowerCase(), ph = phone_normalise_(p.phone);
  pm_checkName_(name);
  if (!(p.consent === true || p.consent === 'true' || p.consent === 'yes')) pm_fail_('Tick the box to agree that your name and score can be shown on the leaderboard and the school website.');
  if (!ph.ok) pm_fail_(ph.why);
  if (/(\d)\1{6,}/.test(ph.digits)) pm_fail_('Enter your real phone number.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) pm_fail_('Enter a valid email address.');
  if (PM_FAKE_MAIL.indexOf(email.split('@')[1]) >= 0) pm_fail_('Use your real email address. Temporary email addresses are not accepted.');
  pm_limit_('pmreg', 600, 600);
  pm_limit_('pmregp' + ph.digits, 8, 600);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const all = pm_rows_('People');
    for (let i = 0; i < all.length; i++) {
      const r = all[i], samePhone = String(r.Phone) === ph.digits, sameEmail = String(r.Email).toLowerCase() === email;
      if (samePhone && sameEmail) return pm_session_(r);
      if (samePhone) pm_fail_('This phone number is already registered with a different email address. Sign in with the email you used before.');
      if (sameEmail) pm_fail_('This email address is already registered with a different phone number. Sign in with the number you used before.');
    }
    const sh = pm_sheet_('People'), id = 'PM' + ('00000' + (sh.getLastRow())).slice(-5), token = pm_token_();
    pm_append_('People', [id, name, ph.digits, email, token, 'FULL', Utilities.formatDate(new Date(pm_now_()), tz_(), 'yyyy-MM-dd HH:mm'), '']);
    return { ok: true, token: id + '.' + token, name: name, isNew: true };
  } finally { lock.releaseLock(); }
}
function pm_session_(r) { return { ok: true, token: r.PID + '.' + r.Token, name: String(r.Name) }; }
function pm_signin_(p) {
  const ph = phone_normalise_(p.phone), email = pm_str_(p.email, 120).toLowerCase();
  if (!ph.ok) pm_fail_(ph.why);
  if (!email) pm_fail_('Enter the email address you registered with.');
  pm_limit_('pmsi' + ph.digits, 15, 600);
  const all = pm_rows_('People');
  for (let i = 0; i < all.length; i++) if (String(all[i].Phone) === ph.digits && String(all[i].Email).toLowerCase() === email) return pm_session_(all[i]);
  pm_fail_('We could not find a registration with that phone number and email. Check them, or register as new.');
}

/* ---------- the frozen questions of a weekend ---------- */
function pm_subjects_() { const s = []; ACM_COMBOS.forEach(function (c) { c.subjects.forEach(function (x) { if (s.indexOf(x) < 0) s.push(x); }); }); return s; }
function pm_need_(sub) { return sub === 'English' ? ACM_ENGLISH_Q : ACM_OTHER_Q; }
function pm_build_(sat) {            // call under the lock; returns true when the weekend's questions exist
  const weeks = pm_rows_('Weeks');
  if (weeks.some(function (w) { return String(w.Weekend) === sat; })) return true;
  const bank = acd_t_(ACD.MockBank), subs = pm_subjects_(), picked = {}, short = [];
  subs.forEach(function (s) {
    const pool = bank.rows.filter(function (r) { return String(r.Subject) === s && key_(r.Active) !== 'FALSE' && r.Question; });
    const rnd = acm_rng_(sat + '|public|' + s), need = pm_need_(s);
    const ranked = pool.map(function (r) { return { r: r, k: (Number(r.Uses) || 0) * 1e6 + (r.LastUsed ? 5e5 : 0) + rnd() * 1000 }; }).sort(function (a, b) { return a.k - b.k; });
    if (ranked.length < need) { short.push(s + ' (' + ranked.length + ' of ' + need + ')'); return; }
    const seen = {}, chosen = [], held = [], max = s === 'English' ? PM_SETTEXT_MAX : need; let set = 0;   // the bank holds a few look-alike questions (same wording, different answer): one per paper
    ranked.forEach(function (x) {
      const k = String(x.r.Passage) + '|' + String(x.r.Question); if (chosen.length >= need || seen[k]) return; seen[k] = 1;
      if (acm_isSetText_(x.r)) { if (set < max) { chosen.push(x.r); set++; } else held.push(x.r); } else chosen.push(x.r);
    });
    for (let i = 0; i < held.length && chosen.length < need; i++) chosen.push(held[i]);   // only if there are too few other questions
    if (chosen.length < need) { short.push(s + ' (' + chosen.length + ' of ' + need + ')'); return; }
    picked[s] = chosen;
  });
  if (short.length) {
    const m = 'The public UTME mock for ' + sat + ' could not be built. Add questions to the AcademyMockBank tab for: ' + short.join(', ');
    console.error(m); try { acm_alert_(m); } catch (e) {}
    return false;
  }
  const qs = pm_sheet_('Qs'), rows = [];
  subs.forEach(function (s) { picked[s].forEach(function (r) { rows.push([sat, s, r.BankID, r.Passage || '', r.Question, r.Right, r.Wrong1, r.Wrong2, r.Wrong3, r.Explanation || '']); }); });
  const first = qs.getLastRow() + 1;
  qs.getRange(first, 1, rows.length, PM_TABS.Qs.length).setNumberFormat('@').setValues(rows);
  pm_append_('Weeks', [sat, first, rows.length, Utilities.formatDate(new Date(pm_now_()), tz_(), 'yyyy-MM-dd HH:mm')]);
  const ids = {}; subs.forEach(function (s) { picked[s].forEach(function (r) { ids[String(r.BankID)] = 1; }); });   // count them as used, so the Academy mock moves on to other questions
  const uc = bank.head.indexOf('Uses') + 1, lc = bank.head.indexOf('LastUsed') + 1, n = bank.rows.length;
  if (n && uc > 0 && lc > 0) {
    const uses = bank.sh.getRange(2, uc, n, 1).getValues(), last = bank.sh.getRange(2, lc, n, 1).getValues();
    bank.rows.forEach(function (r, i) { if (ids[String(r.BankID)]) { uses[i][0] = (Number(uses[i][0]) || 0) + 1; last[i][0] = sat; } });
    bank.sh.getRange(2, uc, n, 1).setValues(uses); bank.sh.getRange(2, lc, n, 1).setValues(last);
  }
  return true;
}
function pm_weekSubject_(sat, sub) {   // frozen question rows of one subject
  const cache = CacheService.getScriptCache(), ck = 'pmq' + sat + sub;
  try { const hit = cache.get(ck); if (hit) return JSON.parse(hit); } catch (e) {}
  const w = pm_rows_('Weeks').filter(function (x) { return String(x.Weekend) === sat; })[0]; if (!w) return null;
  const rows = pm_sheet_('Qs').getRange(Number(w.FirstRow), 1, Number(w.Count), PM_TABS.Qs.length).getValues();
  const out = rows.filter(function (r) { return pm_wk_(r[0]) === sat && String(r[1]) === sub; }).map(function (r) { return { id: String(r[2]), p: String(r[3]), q: String(r[4]), r: String(r[5]), w: [String(r[6]), String(r[7]), String(r[8])], e: String(r[9]) }; });
  try { cache.put(ck, JSON.stringify(out), 21600); } catch (e) {}
  return out;
}
function pm_paper_(pid, sat, comboKey) {   // [{ id, s, p, q, o:[], k, e }]
  const c = pm_combo_(comboKey); if (!c) return null;
  const out = [];
  for (let si = 0; si < c.subjects.length; si++) {
    const sub = c.subjects[si], qs = pm_weekSubject_(sat, sub); if (!qs) return null;
    const order = acm_shuffle_(qs.map(function (_, i) { return i; }), acm_rng_(pid + '|' + sat + '|' + sub));
    order.forEach(function (qi) {
      const b = qs[qi], id = 's' + si + 'q' + qi, opts = [b.r].concat(b.w), perm = acm_shuffle_([0, 1, 2, 3], acm_rng_(pid + '|' + sat + '|' + b.id));
      out.push({ id: id, s: sub, p: b.p, q: b.q, o: perm.map(function (oi) { return opts[oi]; }), k: perm.indexOf(0), e: b.e });
    });
  }
  return out;
}
function pm_mark_(paper, combo, answers) {
  const right = {}, count = {};
  combo.subjects.forEach(function (s) { right[s] = 0; count[s] = 0; });
  paper.forEach(function (x) { count[x.s]++; if (answers && answers[x.id] === x.k) right[x.s]++; });
  const sc = combo.subjects.map(function (s) { return count[s] ? Math.round(right[s] / count[s] * 10000) / 100 : 0; });
  return { scores: sc, total: Math.round(sc.reduce(function (a, b) { return a + b; }, 0) * 100) / 100 };
}

/* ---------- attempts ---------- */
function pm_attempt_(sat, pid) {
  const cache = CacheService.getScriptCache(), ck = 'pmrow' + sat + pid, sh = pm_sheet_('Attempts'), head = PM_TABS.Attempts;
  const read = function (row) { if (row < 2 || row > sh.getLastRow()) return null; const v = sh.getRange(row, 1, 1, head.length).getValues()[0]; return pm_wk_(v[0]) === sat && String(v[1]) === pid ? pm_attObj_(row, v) : null; };
  const c = Number(cache.get(ck) || 0); if (c) { const hit = read(c); if (hit) return hit; }
  const last = sh.getLastRow(); if (last < 2) return null;
  const keys = sh.getRange(2, 1, last - 1, 2).getValues();
  for (let i = 0; i < keys.length; i++) if (pm_wk_(keys[i][0]) === sat && String(keys[i][1]) === pid) { try { cache.put(ck, String(i + 2), 21600); } catch (e) {} return read(i + 2); }
  return null;
}
function pm_attObj_(row, v) {
  let ans = {}; try { ans = JSON.parse(v[7] || '{}') || {}; } catch (e) {}
  return { row: row, weekend: pm_wk_(v[0]), pid: String(v[1]), name: String(v[2]), display: String(v[3]), combo: String(v[4]), started: Number(v[5]), deadline: Number(v[6]), answers: ans, switches: Number(v[8] || 0), submitted: v[9] !== '' && v[9] !== null && v[9] !== undefined, how: String(v[10] || ''), scores: [v[11], v[12], v[13], v[14]].map(Number), total: v[15] === '' ? null : Number(v[15]) };
}
function pm_finish_(att, how) {       // mark what was saved
  const combo = pm_combo_(att.combo), paper = pm_paper_(att.pid, att.weekend, att.combo);
  if (!combo || !paper) return null;
  const m = pm_mark_(paper, combo, att.answers), sh = pm_sheet_('Attempts');
  sh.getRange(att.row, 10, 1, 7).setValues([[Utilities.formatDate(new Date(pm_now_()), tz_(), 'yyyy-MM-dd HH:mm:ss'), how, m.scores[0], m.scores[1], m.scores[2], m.scores[3], m.total]]);
  att.submitted = true; att.how = how; att.scores = m.scores; att.total = m.total;
  try { CacheService.getScriptCache().remove('pmboard' + att.weekend); } catch (e) {}
  return m;
}

/* ---------- leaderboard ---------- */
function pm_standings_(sat) {          // [{ pid, display, combo, total, rank }] best first, finished attempts only
  const cache = CacheService.getScriptCache(), ck = 'pmboard' + sat;
  try { const hit = cache.get(ck); if (hit) return JSON.parse(hit); } catch (e) {}
  const show = {}; pm_rows_('People').forEach(function (x) { show[String(x.PID)] = String(x.ShowName); });
  const list = pm_rows_('Attempts').filter(function (r) { return String(r.Weekend) === sat && r.Submitted !== '' && r.Total !== ''; })
    .map(function (r) { return { pid: String(r.PID), display: pm_display_(r.Name, show[String(r.PID)]), combo: String(r.Combo), total: Number(r.Total) }; })
    .sort(function (a, b) { return b.total - a.total; });
  list.forEach(function (x, i) { x.rank = i && list[i - 1].total === x.total ? list[i - 1].rank : i + 1; });
  try { cache.put(ck, JSON.stringify(list), 45); } catch (e) {}
  return list;
}
function pm_boardFor_(sat, pid) {
  const all = pm_standings_(sat), mine = pid ? all.filter(function (x) { return x.pid === pid; })[0] : null;
  const avg = all.length ? Math.round(all.reduce(function (a, b) { return a + b.total; }, 0) / all.length * 10) / 10 : 0;
  const names = {}; ACM_COMBOS.forEach(function (c) { names[c.key] = c.name; });
  return { weekend: sat, label: pm_label_(sat), count: all.length, average: avg, top: all.slice(0, PM_BOARD_SIZE).map(function (x) { return { rank: x.rank, name: x.display, combo: names[x.combo] || '', total: x.total, me: x.pid === pid }; }), mine: mine ? { rank: mine.rank, total: mine.total } : null };
}

/* ---------- what a person sees ---------- */
function pm_atts_(pid) { return pm_rows_('Attempts').filter(function (r) { return String(r.PID) === pid; }); }
function pm_view_(person) {
  const now = pm_now_(), sat = pm_currentSat_(now), w = pm_weekend_(sat), att = pm_attempt_(sat, person.PID);
  const out = { ok: true, now: now, name: String(person.Name), weekend: { sat: sat, label: pm_label_(sat), opens: w.opens, latest: w.latest, minutes: PM_MINUTES }, combos: pm_combos_() };
  if (att && att.submitted) { out.state = 'done'; out.result = pm_result_(att); }
  else if (att) { out.state = 'running'; out.combo = att.combo; out.deadline = att.deadline; }
  else if (now < w.opens) { out.state = 'wait'; }
  else if (now > w.latest) { out.state = 'closed'; const nx = pm_weekend_(pm_nextSat_(sat)); out.next = { sat: nx.sat, label: pm_label_(nx.sat), opens: nx.opens }; }
  else out.state = 'ready';
  out.history = pm_atts_(person.PID).filter(function (r) { return r.Submitted !== ''; }).map(function (r) { return { weekend: String(r.Weekend), label: pm_label_(String(r.Weekend)), total: Number(r.Total), review: now > pm_weekend_(String(r.Weekend)).end }; }).sort(function (a, b) { return a.weekend < b.weekend ? 1 : -1; }).slice(0, 10);
  return out;
}
function pm_result_(att) {
  const c = pm_combo_(att.combo), b = pm_standings_(att.weekend), me = b.filter(function (x) { return x.pid === att.pid; })[0];
  return { weekend: att.weekend, label: pm_label_(att.weekend), combo: c ? c.name : att.combo, subjects: c ? c.subjects : [], scores: att.scores, total: att.total, rank: me ? me.rank : null, of: b.length, review: pm_now_() > pm_weekend_(att.weekend).end };
}
function pm_mailResult_(person, att) {
  try {
    const c = pm_cap_('pmmail', 300); if (!c) return;
    const r = pm_result_(att), lines = r.subjects.map(function (s, i) { return '  ' + s + ': ' + att.scores[i] + ' / 100'; }).join('\n');
    mail_({ to: String(person.Email), name: SCHOOL_NAME, subject: 'Your UTME weekend mock score: ' + att.total + ' / 400',
      body: 'Assalamu alaikum ' + String(person.Name).split(' ')[0] + ',\n\nThank you for sitting the Himaayah Schools UTME weekend mock (' + r.label + ').\n\nCombination: ' + r.combo + '\nTotal: ' + att.total + ' / 400\n' + lines + '\n\n' +
        'The leaderboard and your answer review are on the mock page: ' + PM_SITE + '/utme-mock\nThe answer review opens when the weekend is over.\n\nThe mock is open every Saturday and Sunday. Come back next weekend and beat this score.\n\nJoin our WhatsApp channel for the weekly reminder and UTME tips: https://whatsapp.com/channel/0029Vb9zteiFi8xd5lmsoH1i\n\nIf you would like a teacher to guide you through the UTME, see the Himaayah Academy: ' + PM_SITE + '/academy\n\nMay Allah make it easy for you.\n' + SCHOOL_NAME });
  } catch (e) { console.error(e); }
}
function pm_cap_(key, max) {          // daily cap on emails, so a busy weekend cannot use up the mail quota
  const c = CacheService.getScriptCache(), k = key + pm_day_(pm_now_()), n = Number(c.get(k) || 0);
  if (n >= max) return false; c.put(k, String(n + 1), 86400); return true;
}

/* ---------- the request ---------- */
function publicMockFromRequest(p) {
  try {
    const op = String(p.op || ''), now = pm_now_();
    if (op === 'info') {
      const sat = pm_currentSat_(now), w = pm_weekend_(sat), prev = pm_prevSat_(sat);
      return { ok: true, now: now, minutes: PM_MINUTES, weekend: { sat: sat, label: pm_label_(sat), opens: w.opens, latest: w.latest, end: w.end }, combos: pm_combos_(), sat: pm_standings_(sat).length, last: { sat: prev, label: pm_label_(prev), count: pm_standings_(prev).length } };
    }
    if (op === 'top') { const t = pm_publicTop_(); t.now = now; return t; }
    if (op === 'register') { const r = pm_register_(p); r.now = now; return r; }
    if (op === 'signin') { const r = pm_signin_(p); r.now = now; return r; }
    if (op === 'board') {
      const cur = pm_currentSat_(now), want = /^\d{4}-\d{2}-\d{2}$/.test(String(p.weekend || '')) ? String(p.weekend) : null;
      const sat = want && want <= cur ? want : (now >= pm_weekend_(cur).opens ? cur : pm_prevSat_(cur));
      const person = p.token ? pm_person_(p.token) : null;
      const b = pm_boardFor_(sat, person ? person.PID : ''); b.ok = true; b.now = now; return b;
    }

    const person = pm_person_(p.token); if (!person) return { ok: false, error: 'Please sign in again.', signin: true };
    pm_limit_('pmop' + person.PID, 900, 600);
    if (op === 'me') return pm_view_(person);

    const sat = pm_currentSat_(now), w = pm_weekend_(sat);
    if (op === 'start') {
      const lock = LockService.getScriptLock(); lock.waitLock(30000);
      try {
        let att = pm_attempt_(sat, person.PID);
        if (att) return pm_view_(person);
        if (now < w.opens) return { ok: false, error: 'The mock has not opened yet.' };
        if (now > w.latest) return { ok: false, error: 'The time to start this weekend\'s mock has passed. See you next Saturday.' };
        const combo = pm_combo_(String(p.combo || '')); if (!combo) return { ok: false, error: 'Choose your subject combination.' };
        if (!pm_build_(sat)) return { ok: false, error: 'This weekend\'s paper is not ready yet. Please try again in a few minutes.' };
        pm_append_('Attempts', [sat, person.PID, person.Name, pm_display_(person.Name, person.ShowName), combo.key, now, now + PM_MINUTES * 60000, '{}', 0, '', '', '', '', '', '', '']);
        return pm_view_(person);
      } finally { lock.releaseLock(); }
    }

    // everything below needs a sitting; the weekend may be a past one for review and result
    const satWanted = /^\d{4}-\d{2}-\d{2}$/.test(String(p.weekend || '')) ? String(p.weekend) : sat;
    if (op === 'result' || op === 'review') {
      const att = pm_attempt_(satWanted, person.PID);
      if (!att) return { ok: false, error: 'You did not sit the mock that weekend.' };
      if (!att.submitted && now > att.deadline + PM_GRACE_SEC * 1000) pm_finish_(att, 'auto');
      if (!att.submitted) return { ok: false, error: 'Submit your mock first.' };
      if (op === 'result') { const r = pm_result_(att); r.ok = true; r.now = now; return r; }
      if (now <= pm_weekend_(satWanted).end) return { ok: false, error: 'The answer review opens when the weekend is over (Sunday night), so nobody can pass answers to someone still writing.' };
      const paper = pm_paper_(att.pid, att.weekend, att.combo); if (!paper) return { ok: false, error: 'That paper is no longer available.' };
      return { ok: true, now: now, label: pm_label_(att.weekend), total: att.total, items: paper.map(function (x) { return { s: x.s, p: x.p, q: x.q, o: x.o, k: x.k, e: x.e, a: att.answers[x.id] === undefined ? null : att.answers[x.id] }; }) };
    }

    const att = pm_attempt_(sat, person.PID);
    if (!att) return { ok: false, error: 'Start the mock first.' };
    if (op === 'paper') {
      if (att.submitted) return { ok: false, error: 'You have already submitted this weekend\'s mock.', done: true };
      const paper = pm_paper_(att.pid, sat, att.combo); if (!paper) return { ok: false, error: 'The paper could not be loaded. Please refresh.' };
      const c = pm_combo_(att.combo);
      return { ok: true, now: now, deadline: att.deadline, combo: att.combo, comboName: c.name, subjects: c.subjects, answers: att.answers, paper: paper.map(function (x) { return { id: x.id, s: x.s, p: x.p, q: x.q, o: x.o }; }) };
    }
    if (op === 'save' || op === 'submit') {
      if (att.submitted) return { ok: true, state: 'done', now: now };
      const late = now > att.deadline + PM_GRACE_SEC * 1000, sh = pm_sheet_('Attempts');
      if (!late && p.answers && typeof p.answers === 'object') {
        const clean = {};
        Object.keys(p.answers).forEach(function (id) { const v = Number(p.answers[id]); if (/^s[0-3]q\d{1,3}$/.test(id) && v >= 0 && v <= 3 && Math.floor(v) === v) clean[id] = v; });
        att.answers = clean;
        sh.getRange(att.row, 8, 1, 2).setValues([[JSON.stringify(clean), Math.min(999, Math.max(0, Number(p.switches) || 0))]]);
      }
      if (op === 'save') return { ok: true, now: now, deadline: att.deadline, late: late };
      const lock = LockService.getScriptLock(); lock.waitLock(30000);
      try {
        const again = pm_attempt_(sat, person.PID);
        if (again && !again.submitted) { again.answers = att.answers; pm_finish_(again, late ? 'late-auto' : 'student'); pm_mailResult_(person, again); }
      } finally { lock.releaseLock(); }
      return { ok: true, state: 'done', now: now };
    }
    return { ok: false, error: 'Unknown request.' };
  } catch (e) {
    const m = String(e && e.message || e);
    if (m.indexOf('USER:') === 0) return { ok: false, error: m.slice(5) };
    console.error(e); return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}


/* ---------- weekly top five: kept for the owner portal and the homepage ---------- */
// Runs once a weekend is over. Safe to run many times: a weekend already recorded is left alone.
function pm_recordTop_(sat) {
  if (pm_now_() <= pm_weekend_(sat).end) return 0;
  if (pm_rows_('Top').some(function (r) { return String(r.Weekend) === sat; })) return 0;
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    if (pm_rows_('Top').some(function (r) { return String(r.Weekend) === sat; })) return 0;
    const people = {}; pm_rows_('People').forEach(function (x) { people[String(x.PID)] = x; });
    const names = {}; ACM_COMBOS.forEach(function (c) { names[c.key] = c.name; });
    const done = pm_rows_('Attempts').filter(function (r) { return String(r.Weekend) === sat && r.Submitted !== '' && r.Total !== ''; })
      .sort(function (a, b) { return Number(b.Total) - Number(a.Total) || (new Date(a.Submitted).getTime() || 0) - (new Date(b.Submitted).getTime() || 0); }).slice(0, PM_TOP_SIZE);
    if (!done.length) return 0;
    const stamp = Utilities.formatDate(new Date(pm_now_()), tz_(), 'yyyy-MM-dd HH:mm'); let prev = null, rank = 0;
    done.forEach(function (r, i) {
      const pe = people[String(r.PID)] || {}, total = Number(r.Total); if (total !== prev) rank = i + 1; prev = total;
      pm_append_('Top', [sat, rank, String(r.PID), String(r.Name), String(pe.Phone || ''), String(pe.Email || ''), names[String(r.Combo)] || String(r.Combo), total, pm_display_(r.Name, pe.ShowName), stamp]);
    });
    try { CacheService.getScriptCache().remove('pmtop'); } catch (e) {}
    return done.length;
  } finally { lock.releaseLock(); }
}
function pm_recordRecent_() { const cur = pm_currentSat_(pm_now_()); [pm_prevSat_(cur), cur].forEach(function (s) { try { pm_recordTop_(s); } catch (e) { console.error(e); } }); }
// Public: the latest recorded weekend, names and scores only (no phone or email).
function pm_publicTop_() {
  const cache = CacheService.getScriptCache();
  try { const hit = cache.get('pmtop'); if (hit) return JSON.parse(hit); } catch (e) {}
  pm_recordRecent_();
  const rows = pm_rows_('Top'); let sat = ''; rows.forEach(function (r) { if (String(r.Weekend) > sat) sat = String(r.Weekend); });
  const out = { ok: true, weekend: sat, label: sat ? pm_label_(sat) : '', top: rows.filter(function (r, i, all) { return String(r.Weekend) === sat && all.findIndex(function (q) { return String(q.Weekend) === sat && String(q.PID) === String(r.PID); }) === i; }).map(function (r) { return { rank: Number(r.Rank), name: String(r.Shown), combo: String(r.Combo), total: Number(r.Total) }; }) };
  try { cache.put('pmtop', JSON.stringify(out), out.top.length ? 300 : 60); } catch (e) {}
  return out;
}
// Owner portal: the last few weekends with full contact details.
function pm_ownerTop_() {
  pm_recordRecent_();
  const by = {};
  const seenTop = {};
  pm_rows_('Top').forEach(function (r) { const k = String(r.Weekend), d = k + '|' + String(r.PID); if (seenTop[d]) return; seenTop[d] = 1; (by[k] = by[k] || []).push({ rank: Number(r.Rank), name: String(r.Name), phone: String(r.Phone), email: String(r.Email), combo: String(r.Combo), total: Number(r.Total) }); });
  return Object.keys(by).sort().reverse().slice(0, 6).map(function (k) { return { weekend: k, label: pm_label_(k), top: by[k].sort(function (a, b) { return a.rank - b.rank; }) }; });
}

/* ---------- housekeeping ---------- */
// Marks everyone who left without submitting (from the answers saved). Run by a trigger, or from the editor.
function publicMockSweep() {
  const lock = LockService.getScriptLock(); lock.waitLock(30000); let n = 0;
  try {
    pm_rows_('Attempts').forEach(function (r) {
      if (r.Submitted !== '' || n >= 60) return;
      if (pm_now_() <= Number(r.Deadline) + PM_GRACE_SEC * 1000) return;
      const att = pm_attObj_(r._row, PM_TABS.Attempts.map(function (h) { return r[h]; }));
      if (pm_finish_(att, 'auto')) n++;
    });
  } finally { lock.releaseLock(); }
  pm_recordRecent_();
  return n;
}
function publicMockSweepSetup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'publicMockSweep') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('publicMockSweep').timeBased().everyHours(1).create();
  try { ss_().toast('Done. Unsubmitted public mocks will be marked every hour.', 'Public mock', 8); } catch (e) {}
}
