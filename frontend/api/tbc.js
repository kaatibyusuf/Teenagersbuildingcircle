'use strict';
// Vercel function: POST /api/tbc. The Teenagers Building Circle student page (tbc-dashboard.html), read from the copy of the sheet in the new database (see portal-sync.js).
// A port of tbcPayloadBase_ in TBC.gs for the parts that depend only on the copied tabs: the student card, the four pillars, sessions, attendance, assignments, announcements and payments.
// The session guides (signed download links, Guides.gs) and the personal note (ProgrammeNotes.gs) stay on Apps Script: the first answer from here has guides null and no note, and the page fills them in when Apps Script answers.
// Only tbc_login is answered here (submitting an assignment changes data). A student whose fee is overdue is never answered here (useOld): Apps Script shows the pay-now screen. A student whose code was not copied is answered by Apps Script.
// Wrong tries share the Madrasah student key (M:), as in Apps Script, where both pages use the same lockout. If TBC_PILLARS or TBC_START in TBC.gs change, change them below.
const { getDb } = require('./_lib/db');
const { codeOk } = require('./_lib/codes');
const C = require('./_lib/config');
const { lib } = require('./owner');
const { tab, key, str, iso, dn, payStatus, schoolTerm, safeEq } = lib;
const { assignments, matches, validTz, todayIn } = Object.assign({}, require('./student').parts, require('./student'));

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const PILLARS = ['Deen', 'Educational Development', 'Skills', 'Personal Development'];   // TBC_PILLARS
const START = '2026-12-01';                                                          // TBC_START
const isTbc = (s) => { const p = key(s.Programme); return p ? p === 'TBC' : /TEENAGER/.test(key(s.Level)) || /TEENAGER/.test(key(s.Plan)); };   // tbcIs_
const cohortOf = (s) => { const l = str(s.Level).trim(); return /teenager/i.test(l) ? '' : l; };                                                   // tbcCohort_
const audOk = (cell, allowed) => str(cell).split(/[,;]+/).map(key).filter(Boolean).some((p) => p === 'ALL' || allowed.indexOf(p) >= 0);        // tbcAud_
const newest = (a, b) => { const x = iso(a.Date), y = iso(b.Date); return x < y ? 1 : x > y ? -1 : (Number(b._row) || 0) - (Number(a._row) || 0); };   // tbcNewest_

function guideMonth(today) {                                                         // tbcGuideMonth_
  if (!START) return 0;
  const a = START.slice(0, 7), b = today.slice(0, 7);
  const n = (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + 1;
  return n < 1 ? 0 : Math.min(n, 12);
}

async function payload(db, st, tz, now) {                                            // tbcPayloadBase_
  const today = todayIn(tz, now), id = key(st.StudentID), cohort = cohortOf(st), locked = payStatus(st, today) === 'Overdue';
  const T = { Teachers: [], Pillars: [], TBCSessions: [], Attendance: [], Assignments: [], Submissions: [], Announcements: [], Payments: [] };
  (await db.query('select tab, data from sheet_mirror where tab = any($1::text[]) order by tab, row_no', [Object.keys(T)])).forEach((r) => T[r.tab].push(typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  const mine = (n) => T[n].filter((r) => key(r.StudentID) === id);
  const names = str(st.Teacher).split(/[,;]+/).map((x) => { const k = key(x); if (!k) return ''; const t = T.Teachers.filter((r) => key(r.Name) === k || key(r.TeacherID) === k)[0]; return t ? str(t.Name).trim() : str(x).trim(); }).filter(Boolean).join(', ');
  const rows = mine('Pillars').filter((r) => PILLARS.indexOf(str(r.Pillar)) >= 0 && Number(r.Rating) >= 1).sort(newest);
  const pillars = PILLARS.map((name) => {
    const m = rows.filter((r) => r.Pillar === name), last = m[0];
    return { Pillar: name, Rating: last ? Number(last.Rating) : 0, Note: last ? str(last.Note) : '', Date: last ? iso(last.Date) : '', History: m.slice(0, 8).reverse().map((r) => ({ Date: iso(r.Date), Rating: Number(r.Rating) })) };
  });
  const all = T.TBCSessions.filter((r) => r.SessionID && r.Title && iso(r.Start)).filter((r) => matches(r.Audience, [key(cohort), key(st.StudentID)]))
    .map((r) => ({ SessionID: str(r.SessionID), Start: iso(r.Start, true), Title: r.Title, Pillar: r.Pillar || '', Link: r.Link || '', Notes: r.Notes || '', Audience: r.Audience || '', CreatedBy: r.CreatedBy || '' }))
    .sort((a, b) => (a.Start < b.Start ? -1 : 1));
  const sessions = all.filter((x) => x.Start.slice(0, 10) >= today).slice(0, 12).concat(all.filter((x) => x.Start.slice(0, 10) < today).slice(-4));
  return {
    ok: true,
    student: {
      StudentID: str(st.StudentID).trim(), Name: st.Name, Cohort: cohort, Plan: st.Plan, Facilitator: names,
      PaymentStatus: payStatus(st, today), NextDue: iso(st.NextDue), MonthlyFee: Number(st.MonthlyFee) || 0,
      AttendancePresent: Number(st.AttendancePresent) || 0, AttendanceTotal: Number(st.AttendanceTotal) || 0
    },
    guides: null, guideMonth: guideMonth(today),
    pillars, sessions: sessions.map((x) => (locked ? Object.assign({}, x, { Link: '' }) : x)), classLocked: locked,
    attendance: mine('Attendance').map((r) => ({ Date: iso(r.Date), Status: r.Status })).sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 12),
    assignments: assignments(st, T.Assignments, T.Submissions, today),
    announcements: T.Announcements.filter((r) => r.Title && audOk(r.Audience, ['TBC', id, key(cohort)])).map((r) => ({ Date: iso(r.Date), Title: r.Title, Body: r.Body })).sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 20),
    payments: mine('Payments').filter((p) => str(p.Status).trim().toLowerCase() === 'confirmed').map((p) => ({ Date: iso(p.Date), Amount: Number(p.Amount) || 0, Months: Number(p.Months) || 1, Reference: p.Reference })).sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 12)
  };
}

/* auth_: the same sign-in and lockout as the Madrasah student page */
async function signIn(db, id, code, pepper) {
  id = key(id).slice(0, 40); code = str(code).trim();
  if (!id || !code) return { error: 'Enter your Student ID and access code.' };
  const lk = 'M:' + id;
  const a = (await db.query('select fails, updated_at, locked_until from login_attempts where key = $1', [lk]))[0];
  if (a && a.locked_until && new Date(a.locked_until).getTime() > Date.now()) return { error: 'Too many attempts. Please try again in 15 minutes.' };
  const row = (await tab(db, 'Students')).filter((r) => key(r.StudentID) === id)[0];
  if (!row || str(row.AccessCode).trim() === '') return { useOld: true };
  const ok = key(row.Active) !== 'FALSE' && codeOk(row.AccessCode, code, pepper);
  if (!ok) {
    const stale = !a || Date.now() - new Date(a.updated_at).getTime() > C.LOCKOUT_SECONDS * 1000;
    const n = (stale ? 0 : Number(a.fails) || 0) + 1, lock = n >= C.LOCKOUT_TRIES;
    await db.query(`insert into login_attempts (key, fails, updated_at, locked_until) values ($1, $2, now(), $3)
      on conflict (key) do update set fails = $2, updated_at = now(), locked_until = $3`, [lk, lock ? 0 : n, lock ? new Date(Date.now() + C.LOCKOUT_SECONDS * 1000).toISOString() : null]);
    return { error: 'Wrong ID or access code.' };
  }
  if (a) await db.query('delete from login_attempts where key = $1', [lk]);
  return { row };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  const now = deps.now, a = str(body && body.action), tz = validTz(body && body.tz);
  if (body && body.part === 'check') {                                                 // server to server, for PortalParity.gs: one student's page, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const st = (await tab(db, 'Students')).filter((r) => key(r.StudentID) === key(body.id))[0];
    if (!st || !isTbc(st)) return { ok: false, error: 'No such TBC student.' };
    return payload(db, st, tz, now);
  }
  if (a !== 'tbc_login') return USE_OLD;                                               // submitting an assignment changes data
  const au = await signIn(db, body.id, body.code, pepper);
  if (au.useOld) return USE_OLD;
  if (au.error) return { ok: false, error: au.error };
  if (!isTbc(au.row)) return { ok: false, error: 'This login is for the Teenagers Building Circle. Madrasah students sign in on the student dashboard.' };
  if (payStatus(au.row, todayIn(tz, now)) === 'Overdue') return USE_OLD;              // the pay-now screen comes from Apps Script (FeeLock.gs)
  return payload(db, au.row, tz, now);
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  const origin = String((req.headers && req.headers.origin) || '');
  if (/^https:\/\/(www\.)?himaayahschools\.com$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  try {
    let body = req.body; if (typeof body === 'string') body = JSON.parse(body || '{}');
    res.statusCode = 200; res.end(JSON.stringify(await handle(body || {})));
  } catch (e) { console.error(e); res.statusCode = 200; res.end(JSON.stringify({ ok: false, error: 'Something went wrong. Please try again.' })); }
};
module.exports.handle = handle;
module.exports.payload = payload;
