'use strict';
// Vercel function: POST /api/student. The Madrasah student dashboard, read from the copy of the sheet in the new database (see portal-sync.js).
// A port of payloadRaw_ / payloadBase_ in Code.gs for the parts that depend only on the copied tabs: the student card, hifdh, murajaah, results, materials,
// assignments (without voice answers), payments, announcements and the plan track, and the student shelf (action 'library', Library.gs). The rest (timetable, recordings, daily routine, personal note) stays on
// Apps Script: the page keeps asking it and fills those in when it answers.
// A student whose fee is overdue is never answered here (useOld): Apps Script shows the pay-now screen. Everything that changes data stays on Apps Script.
const { getDb } = require('./_lib/db');
const { codeOk } = require('./_lib/codes');
const C = require('./_lib/config');
const { lib } = require('./owner');
const { tab, key, str, iso, dn, schoolTerm, safeEq } = lib;

const DUE_SOON_DAYS = 7;
const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };

/* the student's own day (REQ_TZ_ / validTz_ / today_ in Code.gs): their browser's time zone, else the school's */
function validTz(v) {
  v = str(v).trim();
  if (!/^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+){0,2}$/.test(v) || v.length > 64) return '';
  try { new Intl.DateTimeFormat('en-CA', { timeZone: v }); return v; } catch (e) { return ''; }
}
function todayIn(tz, now) {
  const ms = now === undefined ? Date.now() : now;
  if (!tz) return new Date(ms + C.WAT_MS).toISOString().slice(0, 10);
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)), g = (t) => p.filter((x) => x.type === t)[0].value;
  return g('year') + '-' + g('month') + '-' + g('day');
}
function payStatus(st, today) {                                                        // payStatus_ with the student's day
  const raw = str(st.PaymentStatus).trim();
  if (raw.toLowerCase() === 'exempt') return 'Exempt';
  const nd = iso(st.NextDue); if (!nd) return raw || 'Due';
  const d = dn(nd) - dn(today);
  return d < 0 ? 'Overdue' : d <= DUE_SOON_DAYS ? 'Due' : 'Paid';
}
/* matches_: a cell may be empty, "All", one value, or a list */
function matches(cell, allowed) {
  const parts = str(cell).split(/[,;]+/).map(key).filter(Boolean);
  if (!parts.length) return true;
  return parts.some((p) => p === 'ALL' || allowed.indexOf(p) >= 0);
}
function track(st) {                                                                   // st_track_
  const plan = str(st.Plan), txt = plan + ' ' + str(st.Level);
  const noHifdh = /completed elsewhere/i.test(txt) || (/idaadiyyah|idaadiyah|idadiyyah/i.test(plan) && !/hif[dzẓ]/i.test(plan));
  return { hifdh: !noHifdh, mode: /personal|private|one-on-one/i.test(plan) ? 'private' : /group/i.test(plan) ? 'group' : '' };
}

function assignments(st, A, S, today) {                                                // assignmentsFor_ (voice answers: Rec stays null until Apps Script answers)
  const id = key(st.StudentID), lvl = key(st.Level), mine = {};
  S.forEach((s) => { if (key(s.StudentID) === id) mine[str(s.AssignmentID)] = s; });
  return A.filter((a) => a.AssignmentID && a.Title && key(a.Active) !== 'FALSE' && matches(a.Level, [lvl]) && matches(a.Audience, [id])).map((a) => {
    const s = mine[str(a.AssignmentID)], due = iso(a.Due), scored = s && s.Score !== '' && s.Score != null;
    const status = scored ? 'Marked' : s ? 'Submitted' : (due && due < today) ? 'Overdue' : 'To do';
    return {
      AssignmentID: str(a.AssignmentID), Title: a.Title, Instructions: a.Instructions, Subject: a.Subject,
      Assigned: iso(a.Assigned), Due: due, Link: a.Link, MaxScore: a.MaxScore, Status: status,
      Submission: s ? { Submitted: iso(s.Submitted, true), Note: s.Note, Link: s.Link, Score: scored ? s.Score : '', Feedback: s.Feedback, Late: !!(due && iso(s.Submitted) > due), Rec: null } : null
    };
  }).sort((x, y) => {
    const rx = x.Status === 'Marked' ? 1 : 0, ry = y.Status === 'Marked' ? 1 : 0;
    if (rx !== ry) return rx - ry;
    return (x.Due || '9999') < (y.Due || '9999') ? -1 : 1;
  });
}

/* Notices.gs ann_ok_: a cell may name who it is for, or who it is not for ("-ID"); empty or ALL means everyone */
function annOk(cell, allowed) {
  const parts = str(cell).split(/[,;]+/).map(key).filter(Boolean);
  const out = parts.filter((p) => p.charAt(0) === '-').map((p) => key(p.slice(1)));
  if (out.some((n) => allowed.indexOf(n) >= 0)) return false;
  const pos = parts.filter((p) => p.charAt(0) !== '-');
  if (!pos.length) return true;
  return pos.some((p) => p === 'ALL' || allowed.indexOf(p) >= 0);
}
const annExtra = (st) => (/one[- ]year/i.test(str((st && st.Plan) || '')) ? ['ONE-YEAR HIFDH'] : []);   // ann_extra_ in the live project

async function studentPayload(db, st, tz, now) {
  const today = todayIn(tz, now), id = key(st.StudentID), lvl = key(st.Level);
  const T = { Hifdh: [], Murajaah: [], Results: [], Materials: [], Assignments: [], Submissions: [], Payments: [], Announcements: [] };   // one query for all tabs: fewer database connections at busy times
  (await db.query('select tab, data from sheet_mirror where tab = any($1::text[]) order by tab, row_no', [Object.keys(T)])).forEach((r) => T[r.tab].push(typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  const mine = (n) => T[n].filter((r) => key(r.StudentID) === id);
  const locked = payStatus(st, today) === 'Overdue', tr = track(st);
  const out = {
    ok: true, term: schoolTerm(),
    student: {
      StudentID: str(st.StudentID).trim(), Name: st.Name, Level: st.Level, Plan: st.Plan, Teacher: st.Teacher,
      PaymentStatus: payStatus(st, today), NextDue: iso(st.NextDue), MonthlyFee: Number(st.MonthlyFee) || 0,
      AttendancePresent: Number(st.AttendancePresent) || 0, AttendanceTotal: Number(st.AttendanceTotal) || 0,
      NextClass: iso(st.NextClass, true), ClassLink: locked ? '' : st.ClassLink, ClassLocked: locked,
      Juz: Number(st.Juz) || 0, CurrentSurah: st.CurrentSurah, CurrentAyah: st.CurrentAyah
    },
    hifdh: mine('Hifdh').filter((r) => r.Surah).map((r) => ({ Surah: r.Surah, Status: r.Status })),
    murajaah: mine('Murajaah').filter((r) => r.Day).map((r) => ({ Day: r.Day, Portion: r.Portion })),
    results: mine('Results').filter((r) => r.Subject).map((r) => ({ Date: iso(r.Date), Type: r.Type, Subject: r.Subject, Score: r.Score, OutOf: r.OutOf }))
      .sort((a, b) => (a.Date < b.Date ? -1 : 1)),
    announcements: T.Announcements.filter((r) => r.Title && annOk(r.Audience, ['MADRASAH', id, lvl].concat(annExtra(st)))).map((r) => ({ Date: iso(r.Date), Title: r.Title, Body: r.Body }))
      .sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 20),
    timetable: null,
    materials: T.Materials.filter((r) => r.Title && matches(r.Level, [lvl])).map((r) => ({ Title: r.Title, URL: r.URL })),
    assignments: assignments(st, T.Assignments, T.Submissions, today),
    payments: mine('Payments').filter((p) => str(p.Status).trim().toLowerCase() === 'confirmed')
      .map((p) => ({ Date: iso(p.Date), Amount: Number(p.Amount) || 0, Months: Number(p.Months) || 1, Reference: p.Reference }))
      .sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 12),
    recordings: null, routine: null,
    track: tr
  };
  if (!tr.hifdh) {                                                                      // a student who did not register for hifdh is sent nothing about it
    out.hifdh = []; out.murajaah = []; out.recordings = { enabled: false, items: [] }; out.routine = { enabled: false };
    out.student.Juz = 0; out.student.CurrentSurah = ''; out.student.CurrentAyah = '';
    out.results = out.results.filter((r) => !/hif[dzẓ]|mur[aā]+ja/i.test(str(r.Type) + ' ' + str(r.Subject)));
  }
  return out;
}

/* sign in (auth_). A student whose code was not copied (an old, unprotected code) is never counted as a wrong try here: Apps Script answers for them. */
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

async function library(db, st) {                                                       // libraryRequest in Library.gs
  const lvl = key(st.Level);
  const items = (await tab(db, 'Library')).filter((r) => r.Title && /^https?:\/\//i.test(str(r.URL).trim()) && key(r.Active) !== 'FALSE').map((r) => {
    const type = str(r.Type).trim().toLowerCase();
    return {
      Title: str(r.Title), Author: str(r.Author || ''), Type: type === 'link' ? 'Link' : type === 'book' ? 'Book' : 'PDF',
      Subject: str(r.Subject).trim() || 'General', Level: str(r.Level).trim() || 'All', Url: str(r.URL).trim(), Description: str(r.Description || ''),
      Added: iso(r.Added), forMe: matches(r.Level, [lvl])
    };
  });
  return { ok: true, student: { name: st.Name, level: st.Level }, items };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  const now = deps.now;
  const a = str(body && body.action), tz = validTz(body && body.tz);
  if (body && body.part === 'check') {                                                 // server to server, for PortalParity.gs: one student's numbers, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const st = (await tab(db, 'Students')).filter((r) => key(r.StudentID) === key(body.id))[0];
    if (!st) return { ok: false, error: 'No such student.' };
    return body.what === 'library' ? library(db, st) : studentPayload(db, st, tz, now);
  }
  if (a !== 'login' && a !== '' && a !== 'library') return USE_OLD;                                       // everything that changes data stays on Apps Script
  const au = await signIn(db, body.id, body.code, pepper);
  if (au.useOld) return USE_OLD;
  if (au.error) return { ok: false, error: au.error };
  if (payStatus(au.row, todayIn(tz, now)) === 'Overdue') return USE_OLD;              // the pay-now screen comes from Apps Script (FeeLock.gs)
  return a === 'library' ? library(db, au.row) : studentPayload(db, au.row, tz, now);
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
module.exports.todayIn = todayIn;
module.exports.parts = { assignments, annOk, annExtra, matches };   // shared with parents.js
module.exports.validTz = validTz;
