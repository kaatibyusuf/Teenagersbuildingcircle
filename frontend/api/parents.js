'use strict';
// Vercel function: POST /api/parents. The parent view (parent.html), read from the copy of the sheet in the new database (see portal-sync.js).
// A port of par_auth_ and par_payload_ in Parents.gs for Madrasah and Academy children. Teenagers Building Circle and Skills School children are answered by Apps Script until those two programmes
// are on the new backend (useOld). Only par_view is answered here. Changing the parent code (par_change) changes data, so it stays on Apps Script.
// A parent whose code was not copied (not protected) is answered by Apps Script, without counting a wrong try. Wrong tries are counted under their own key (PA:), 5 tries then 15 minutes.
// If PAR_LABEL, PAR_STUDENT_TABS or the page rules in Parents.gs are edited, change them here as well.
const { getDb } = require('./_lib/db');
const { codeOk } = require('./_lib/codes');
const C = require('./_lib/config');
const { lib } = require('./owner');
const { tab, key, str, iso, payStatus, payLink, fmtWat, safeEq } = lib;
const todayOf = (now) => fmtWat(now === undefined ? Date.now() : now);                // the school's day (a parent's day is never the browser's)
const { assignments, annOk, annExtra } = require('./student').parts;
const { studentPayload: academyPayload } = require('./academy');

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const LABEL = { madrasah: 'Madrasah', tbc: 'Teenagers Building Circle', academy: 'Himaayah Academy', skills: 'Skills School' };   // PAR_LABEL
const isTbc = (s) => { const p = key(s.Programme); return p ? p === 'TBC' : /TEENAGER/.test(key(s.Level)) || /TEENAGER/.test(key(s.Plan)); };   // tbcIs_
const pct = (a, b) => (b > 0 ? Math.round(1000 * a / b) / 10 : null);                  // par_pct_
const newer = (a, b) => (a.Date < b.Date ? 1 : -1);

function work(items) {                                                                 // par_work_
  const c = { todo: 0, submitted: 0, overdue: 0, marked: 0 };
  items.forEach((x) => { if (x.Status === 'Marked') c.marked++; else if (x.Status === 'Submitted') c.submitted++; else if (x.Status === 'Overdue' || x.Status === 'Missed') c.overdue++; else c.todo++; });
  const done = items.filter((x) => x.Status === 'Marked').sort((a, b) => (String(a.Due) < String(b.Due) ? 1 : -1)).slice(0, 8)
    .map((x) => ({ Title: String(x.Title || ''), Due: x.Due || '', Score: x.Score, OutOf: x.MaxScore || '', Feedback: String(x.Feedback || '') }));
  return { counts: c, marked: done };
}
const news = (rows) => rows.slice(0, 5).map((r) => ({ Date: r.Date, Title: r.Title, Body: r.Body }));   // par_news_

/* the child's row, Madrasah first, then Academy (par_student_). A child in neither may be a Skills School child: the caller leaves that to Apps Script. */
async function child(db, id) {
  const k = key(id); if (!k) return null;
  const m = (await tab(db, 'Students')).filter((r) => key(r.StudentID) === k)[0];
  if (m) return { prog: 'madrasah', st: m };
  const a = (await tab(db, 'AcademyStudents')).filter((r) => key(r.StudentID) === k)[0];
  return a ? { prog: 'academy', st: a } : null;
}

async function payload(db, prog, st, now) {                                            // par_payload_
  const id = key(st.StudentID), first = { id: str(st.StudentID).trim(), name: str(st.Name).trim() };
  const status = payStatus(st, todayOf(now));
  const fees = (amount, payments) => ({ status, nextDue: iso(st.NextDue), amount: Number(amount) || 0, payments: payments.slice(0, 6), payLink: payLink(st.StudentID) });
  if (prog === 'madrasah') {
    const today = todayOf(now);
    const T = { Hifdh: [], Results: [], Assignments: [], Submissions: [], Payments: [], Announcements: [] };   // one query for all tabs
    (await db.query('select tab, data from sheet_mirror where tab = any($1::text[]) order by tab, row_no', [Object.keys(T)])).forEach((r) => T[r.tab].push(typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
    const mine = (n) => T[n].filter((r) => key(r.StudentID) === id);
    const as = assignments(st, T.Assignments, T.Submissions, today).map((a) => ({ Title: a.Title, Status: a.Status, Due: a.Due, Score: a.Submission ? a.Submission.Score : '', MaxScore: a.MaxScore, Feedback: a.Submission ? a.Submission.Feedback : '' }));
    const present = Number(st.AttendancePresent) || 0, total = Number(st.AttendanceTotal) || 0;
    const pays = mine('Payments').filter((p) => str(p.Status).trim().toLowerCase() === 'confirmed')
      .map((r) => ({ Date: iso(r.Date), Amount: Number(r.Amount) || 0, Months: Number(r.Months) || 1, Reference: r.Reference })).sort(newer);
    return { programme: 'madrasah', child: { id: first.id, name: first.name, detail: [st.Level, st.Plan].filter(Boolean).join(' · '), teacher: str(st.Teacher) },
      fees: fees(st.MonthlyFee, pays),
      attendance: { present, total, percent: pct(present, total) },
      progress: { kind: 'madrasah', juz: Number(st.Juz) || 0, surah: str(st.CurrentSurah), ayah: str(st.CurrentAyah),
        hifdh: mine('Hifdh').filter((r) => r.Surah).map((r) => ({ Surah: r.Surah, Status: r.Status })),
        results: mine('Results').filter((r) => r.Subject).map((r) => ({ Date: iso(r.Date), Type: r.Type, Subject: r.Subject, Score: r.Score, OutOf: r.OutOf })).sort(newer).slice(0, 12) },
      work: work(as),
      announcements: news(T.Announcements.filter((r) => r.Title && annOk(r.Audience, ['MADRASAH', id, key(st.Level)].concat(annExtra(st)))).map((r) => ({ Date: iso(r.Date), Title: r.Title, Body: r.Body })).sort(newer)) };
  }
  const p = await academyPayload(db, st, '', now), m = p.metrics || {};                // academy (school day, no viewer)
  return { programme: 'academy', child: { id: first.id, name: first.name, detail: [p.student.Track, p.student.Group].filter(Boolean).join(' · '), teacher: p.student.Tutor },
    fees: fees(p.student.MonthlyFee, p.payments), attendance: { present: m.present || 0, total: m.sessions || 0, percent: pct(m.present || 0, m.sessions || 0) },
    progress: { kind: 'academy', track: p.student.Track, examDate: p.student.ExamDate, target: p.student.TargetPercent, overall: m.overall, mocks: m.mocks, mockCount: m.mockCount, tasks: m.tasks, cbt: m.cbt,
      mockResults: (p.mocks || []).slice(0, 6), sundayMocks: (p.tests || []).filter((t) => t.Kind === 'Sunday mock' && t.Last).slice(0, 6).map((t) => ({ Title: t.Title, Score: t.Last.Score, OutOf: t.Last.OutOf, Date: String(t.Last.Submitted).slice(0, 10) })) },
    work: work((p.tasks || []).map((t) => ({ Title: t.Title, Status: t.Status, Due: t.Due, Score: t.Score, MaxScore: t.MaxScore, Feedback: t.Feedback }))), announcements: news(p.announcements) };
}

async function view(db, row, f, now) {
  const out = await payload(db, f.prog, f.st, now);
  out.ok = true; out.programmeLabel = LABEL[out.programme]; out.parentName = str(row.Name); out.today = todayOf(now);
  return out;
}

/* par_auth_: the parent row, an active child, a copied code. Wrong tries are counted per child ID. */
async function signIn(db, id, code, pepper) {
  id = key(id).slice(0, 40); code = str(code).trim();
  if (!id || !code) return { error: 'Enter your child\'s Student ID and your parent code.' };
  const lk = 'PA:' + id;
  const a = (await db.query('select fails, updated_at, locked_until from login_attempts where key = $1', [lk]))[0];
  if (a && a.locked_until && new Date(a.locked_until).getTime() > Date.now()) return { error: 'Too many attempts. Please try again in 15 minutes.' };
  const row = (await tab(db, 'Parents')).filter((r) => key(r.ParentID) === id)[0];
  if (!row || str(row.AccessCode).trim() === '') return { useOld: true };            // no such parent, or a code that was not copied
  const f = await child(db, id);
  if (!f) return { useOld: true };                                                     // not a Madrasah or Academy child (Skills School, or gone)
  const ok = key(row.Active) !== 'FALSE' && key(f.st.Active) !== 'FALSE' && codeOk(row.AccessCode, code, pepper);
  if (!ok) {
    const stale = !a || Date.now() - new Date(a.updated_at).getTime() > C.LOCKOUT_SECONDS * 1000;
    const n = (stale ? 0 : Number(a.fails) || 0) + 1, lock = n >= C.LOCKOUT_TRIES;
    await db.query(`insert into login_attempts (key, fails, updated_at, locked_until) values ($1, $2, now(), $3)
      on conflict (key) do update set fails = $2, updated_at = now(), locked_until = $3`, [lk, lock ? 0 : n, lock ? new Date(Date.now() + C.LOCKOUT_SECONDS * 1000).toISOString() : null]);
    return { error: 'Wrong ID or parent code.' };
  }
  if (a) await db.query('delete from login_attempts where key = $1', [lk]);
  return { row, f };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  const now = deps.now;
  const a = str(body && body.action);
  if (body && body.part === 'check') {                                                 // server to server, for PortalParity.gs: one child's page, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const row = (await tab(db, 'Parents')).filter((r) => key(r.ParentID) === key(body.id))[0], f = row ? await child(db, body.id) : null;
    if (!row || !f) return { ok: false, error: 'No such parent.' };
    if (f.prog === 'madrasah' && isTbc(f.st)) return { ok: false, error: 'TBC child.' };
    return view(db, row, f, now);
  }
  if (a !== 'par_view') return USE_OLD;                                                // the code change stays on Apps Script
  const au = await signIn(db, body.id, body.code, pepper);
  if (au.useOld) return USE_OLD;
  if (au.error) return { ok: false, error: au.error };
  if (au.f.prog === 'madrasah' && isTbc(au.f.st)) return USE_OLD;                      // Teenagers Building Circle children: Apps Script
  return view(db, au.row, au.f, now);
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
