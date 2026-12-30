'use strict';
// Vercel function: POST /api/student. The Madrasah student dashboard, read from the copy of the sheet in the new database (see portal-sync.js).
// A port of payloadRaw_ / payloadBase_ in Code.gs for the parts that depend only on the copied tabs: the student card, hifdh, murajaah, results, materials,
// assignments (without voice answers), payments, announcements, the plan track, the weekly timetable (Timetable.gs), the recitation recordings list (Recordings.gs), the daily routine (Routine.gs) and the student shelf (action 'library', Library.gs).
// Only the personal note (StudentNote.gs) stays on Apps Script: the page keeps asking it and fills it in when it answers.
// A student whose fee is overdue is never answered here (useOld): Apps Script shows the pay-now screen.
// Handing in work (action 'submit', a note and/or a link) is saved here first and sent to the sheet after (api/_lib/outbox.js), so it is kept even if Google is down.
// A file upload (photo, Word, PDF) and everything else that changes data stays on Apps Script.
const { getDb } = require('./_lib/db');
const { codeOk } = require('./_lib/codes');
const C = require('./_lib/config');
const { lib } = require('./owner');
const outbox = require('./_lib/outbox');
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

/* weekly timetable (Timetable.gs: tt_rows_ and tt_forGroup_) */
const TT_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ttNorm = (v) => str(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
function ttTime(v) {                                                                   // a time typed as text, or a time cell (copied as a date and time in the school's zone)
  const raw = String(v || '').trim(), d = raw.match(/^\d{4}-\d\d-\d\dT(\d\d):(\d\d)/); if (d) return d[1] + ':' + d[2];
  const m = raw.toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/);
  if (!m) return '';
  let h = Number(m[1]); const min = m[2] || '00';
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  return h > 23 ? '' : ('0' + h).slice(-2) + ':' + min;
}
const ttDay = (v) => { const x = String(v || '').trim().toLowerCase(); return TT_DAYS.filter((d) => x && d.toLowerCase().indexOf(x.slice(0, 3)) === 0)[0] || ''; };
function timetable(rows, level) {
  const g = ttNorm(level); if (!g) return [];
  const t = (v) => String(v || '').trim();
  return rows.filter((r) => r.Group && key(r.Active) !== 'FALSE').map((r) => ({ Group: t(r.Group), Day: ttDay(r.Day), Start: ttTime(r.Start), End: ttTime(r.End), Subject: t(r.Subject), Teacher: t(r.Teacher), Link: t(r.Link), Notes: t(r.Notes) }))
    .filter((r) => r.Day && r.Start).sort((a, b) => TT_DAYS.indexOf(a.Day) - TT_DAYS.indexOf(b.Day) || (a.Start < b.Start ? -1 : a.Start > b.Start ? 1 : 0))
    .filter((r) => ttNorm(r.Group) === g).map((r) => ({ Day: r.Day, Start: r.Start, End: r.End, Subject: r.Subject, Teacher: r.Teacher, Link: r.Link, Notes: r.Notes, Group: r.Group }));
}

/* recitation recordings (Recordings.gs: rec_eligible_, rec_view_ and rec_forStudent_; recordings handed in for an assignment are left out) */
const REC_NOT_MADRASAH = /teenagers|building circle|\btbc\b|academy|skills school/i, REC_SCALE = { Memorisation: 10, Tajwid: 10, Fluency: 5 };
const recEligible = (st) => !REC_NOT_MADRASAH.test(String(st.Plan || '') + ' ' + String(st.Level || ''));      // REC_ALL_MADRASAH is true
const recNum = (v) => (v === '' || v == null ? null : Number(v));
function recView(r) {
  const marked = !!str(r.Result).trim();
  let got = 0, out = 0; Object.keys(REC_SCALE).forEach((k) => { const n = recNum(r[k]); if (n !== null && isFinite(n)) { got += n; out += REC_SCALE[k]; } });
  return {
    RecID: str(r.RecID), StudentID: str(r.StudentID).trim(), Submitted: iso(r.Submitted, true), Type: str(r.Type),
    Surah: str(r.Surah), FromAyah: recNum(r.FromAyah), ToAyah: recNum(r.ToAyah), Portion: str(r.Portion), Note: str(r.Note),
    Seconds: Number(r.Seconds) || 0, SizeKB: Number(r.SizeKB) || 0, Status: marked ? 'Marked' : 'Waiting',
    Memorisation: recNum(r.Memorisation), Tajwid: recNum(r.Tajwid), Fluency: recNum(r.Fluency), Total: marked && out ? { Score: got, OutOf: out } : null,
    Result: str(r.Result), Feedback: str(r.Feedback), Marked: iso(r.Marked, true), AssignmentID: str(r.AssignmentID)
  };
}
function recordings(st, rows, exists) {
  if (!recEligible(st) || !exists) return { enabled: recEligible(st), items: [] };
  const id = key(st.StudentID);
  return { enabled: true, maxSeconds: 60 * 60, maxMB: 30, items: rows.filter((r) => r.RecID && key(r.StudentID) === id && !str(r.AssignmentID).trim()).map(recView).sort((a, b) => (str(a.Submitted) < str(b.Submitted) ? 1 : -1)).slice(0, 30) };
}

/* daily hifdh routine (Routine.gs: rt_forStudent_) */
const RT_MURAAJAH = /mur[aā]+ja|revision/i;
const rtIds = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
const rtCounts = (v) => { try { const o = JSON.parse(String(v || '{}')); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
const rtFull = (r) => { const n = Number(r.Steps) || 0; return n > 0 && rtIds(r.Done).length >= n; };
function routine(st, rows, today) {
  if (!recEligible(st)) return { enabled: false };
  const id = key(st.StudentID), byDay = {};
  rows.filter((r) => key(r.StudentID) === id && r.Date).forEach((r) => { byDay[iso(r.Date)] = r; });
  const t = byDay[today], isoOf = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  let streak = 0, day = dn(today);
  if (!(t && rtFull(t))) day -= 1;
  while (byDay[isoOf(day)] && rtFull(byDay[isoOf(day)])) { streak++; day--; }
  const fullDays = Object.keys(byDay).filter((k) => rtFull(byDay[k])).sort();
  let best = 0, run = 0, prev = null;
  fullDays.forEach((k) => { const n = dn(k); run = prev !== null && n === prev + 1 ? run + 1 : 1; best = Math.max(best, run); prev = n; });
  const strip = [];
  for (let i = 13; i >= 0; i--) { const k = isoOf(dn(today) - i), r = byDay[k]; strip.push({ date: k, done: r ? rtIds(r.Done).length : 0, steps: r ? Number(r.Steps) || 0 : 0, full: !!(r && rtFull(r)) }); }
  const lvl = String(st.Level || ''), plan = String(st.Plan || '');
  const kind = RT_MURAAJAH.test(lvl) ? 'muraajah' : /hif[dzẓ]|tahf/i.test(lvl) ? 'hifdh' : RT_MURAAJAH.test(plan) ? 'muraajah' : 'hifdh';
  return { enabled: true, kind, today, done: t ? rtIds(t.Done) : [], counts: t ? rtCounts(t.Counts) : {}, streak, best: Math.max(best, streak), fullDays: fullDays.length, strip };
}

async function studentPayload(db, st, tz, now) {
  const today = todayIn(tz, now), id = key(st.StudentID), lvl = key(st.Level);
  const T = { Hifdh: [], Murajaah: [], Results: [], Materials: [], Assignments: [], Submissions: [], Payments: [], Announcements: [], Timetable: [], Routine: [], Recordings: [] };   // one query for all tabs: fewer database connections at busy times
  (await db.query('select tab, data from sheet_mirror where tab = any($1::text[]) order by tab, row_no', [Object.keys(T)])).forEach((r) => T[r.tab].push(typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  const hasRec = (await db.query("select 1 from mirror_tabs where tab = 'Recordings'")).length > 0;      // a tab the sheet does not have yet is not the same as an empty one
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
    timetable: timetable(T.Timetable, st.Level),
    materials: T.Materials.filter((r) => r.Title && matches(r.Level, [lvl])).map((r) => ({ Title: r.Title, URL: r.URL })),
    assignments: assignments(st, T.Assignments, T.Submissions, today),
    payments: mine('Payments').filter((p) => str(p.Status).trim().toLowerCase() === 'confirmed')
      .map((p) => ({ Date: iso(p.Date), Amount: Number(p.Amount) || 0, Months: Number(p.Months) || 1, Reference: p.Reference }))
      .sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 12),
    recordings: recordings(st, T.Recordings, hasRec), routine: routine(st, T.Routine, today),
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

/* submit_ (Code.gs) for a note and/or a link: kept in the copy the dashboards read AND in the outbox in one step, then sent to the sheet. The student gets the refreshed dashboard. */
async function submit(db, st, p, tz, now, deps) {
  const ms = now === undefined ? Date.now() : now, today = todayIn(tz, now), aid = str(p.assignmentId).trim(), id = key(st.StudentID);
  const [A, S] = [await tab(db, 'Assignments'), await tab(db, 'Submissions')];
  const a = assignments(st, A, S, today).filter((x) => x.AssignmentID === aid)[0];
  if (!a) return { ok: false, error: 'Assignment not found.' };
  if (a.Status === 'Marked') return { ok: false, error: 'This assignment has already been marked.' };
  const note = str(p.note).trim().slice(0, 2000), link = str(p.link).trim().slice(0, 500);
  if (!note && !link) return { ok: false, error: 'Add a note, a file or a link to your work.' };
  if (link && !/^https?:\/\//i.test(link)) return { ok: false, error: 'The link must start with http:// or https://' };
  const when = new Date(ms + C.WAT_MS).toISOString().slice(0, 19);                      // the sheet's own clock (Lagos), as the sync sends it
  const item = await db.tx(async (d) => {
    await d.query('select pg_advisory_xact_lock(hashtext($1))', ['submissions:' + id + ':' + aid]);
    const ex = (await d.query("select row_no, data from sheet_mirror where tab = 'Submissions' and data->>'AssignmentID' = $1 and upper(btrim(data->>'StudentID')) = $2 order by row_no limit 1", [aid, id]))[0];
    let sid;
    if (ex) {
      const old = typeof ex.data === 'string' ? JSON.parse(ex.data) : ex.data; sid = str(old.SubmissionID);
      await d.query("update sheet_mirror set data = data || $2::jsonb where tab = 'Submissions' and row_no = $1", [ex.row_no, JSON.stringify({ Submitted: when, Note: note, Link: link })]);
    } else {
      sid = 'S-' + require('crypto').randomBytes(4).toString('hex').toUpperCase();
      const nx = Number((await d.query("select coalesce(max(row_no), 1) + 1 as n from sheet_mirror where tab = 'Submissions'", []))[0].n);
      await d.query("insert into sheet_mirror (tab, row_no, data) values ('Submissions', $1, $2::jsonb)", [nx, JSON.stringify({ _row: nx, SubmissionID: sid, AssignmentID: aid, StudentID: id, Submitted: when, Note: note, Link: link })]);
      await d.query("insert into mirror_tabs (tab, rows, hash, synced_at) values ('Submissions', 1, '', now()) on conflict (tab) do update set rows = mirror_tabs.rows + 1", []);
    }
    const qid = await outbox.enqueue(d, 'submission', { submissionId: sid, assignmentId: aid, studentId: id, note, link, submittedAt: new Date(ms).toISOString() });
    return { qid, sid };
  });
  const sent = await outbox.send('submission', { submissionId: item.sid, assignmentId: aid, studentId: id, note, link, submittedAt: new Date(ms).toISOString() }, deps);   // the sheet, now
  await outbox.mark(db, item.qid, sent);
  if (sent.ok) { try { await outbox.flush(db, deps, 10); } catch (e) { console.error(e); } }                              // and anything that was waiting from an outage
  return studentPayload(db, st, tz, now);
}

/* rtStudentRequest (Routine.gs): a tick is kept in the copy the dashboards read AND in the outbox in one step, then sent to the sheet.
 * The teacher's view reads the same copy, so it is up to date at once. Each write carries its own time, so an older one sent late never undoes a newer one. */
async function routineSave(db, st, p, tz, now, deps) {
  const ms = now === undefined ? Date.now() : now, today = todayIn(tz, now), id = key(st.StudentID);
  if (!recEligible(st) || track(st).hifdh === false) return { ok: false, error: 'The daily routine is for Madrasah students.' };
  if (str(p.date) !== today) return { ok: false, error: 'A new day has started. Please refresh the page.', stale: true };
  const steps = Math.round(Number(p.steps) || 0);
  if (!(steps >= 1 && steps <= 20)) return { ok: false, error: 'Bad routine.' };
  const done = (Array.isArray(p.done) ? p.done : []).map((x) => String(x)).filter((x) => /^[a-z0-9-]{1,24}$/.test(x));
  const uniq = done.filter((x, i) => done.indexOf(x) === i).slice(0, steps), counts = {};
  Object.keys(p.counts && typeof p.counts === 'object' ? p.counts : {}).slice(0, 20).forEach((k) => { const n = Math.round(Number(p.counts[k]) || 0); if (/^[a-z0-9-]{1,24}$/.test(k) && n > 0) counts[k] = Math.min(n, 500); });
  const at = new Date(ms).toISOString(), stamp = new Date(ms + C.WAT_MS).toISOString().slice(0, 19);
  const vals = { Done: uniq.join(','), Counts: JSON.stringify(counts), Steps: steps, Complete: uniq.length >= steps ? 'TRUE' : '', Updated: stamp };
  const qid = await db.tx(async (d) => {
    await d.query('select pg_advisory_xact_lock(hashtext($1))', ['routine:' + id + ':' + today]);
    const ex = (await d.query("select row_no from sheet_mirror where tab = 'Routine' and upper(btrim(data->>'StudentID')) = $1 and left(data->>'Date', 10) = $2 order by row_no limit 1", [id, today]))[0];
    if (ex) await d.query("update sheet_mirror set data = data || $2::jsonb where tab = 'Routine' and row_no = $1", [ex.row_no, JSON.stringify(vals)]);
    else {
      const nx = Number((await d.query("select coalesce(max(row_no), 1) + 1 as n from sheet_mirror where tab = 'Routine'", []))[0].n);
      await d.query("insert into sheet_mirror (tab, row_no, data) values ('Routine', $1, $2::jsonb)", [nx, JSON.stringify(Object.assign({ _row: nx, StudentID: str(st.StudentID).trim(), Date: today + 'T00:00:00' }, vals))]);
      await d.query("insert into mirror_tabs (tab, rows, hash, synced_at) values ('Routine', 1, '', now()) on conflict (tab) do update set rows = mirror_tabs.rows + 1", []);
    }
    return outbox.enqueue(d, 'routine', { studentId: str(st.StudentID).trim(), date: today, done: uniq, counts, steps, at });
  });
  const sent = await outbox.send('routine', { studentId: str(st.StudentID).trim(), date: today, done: uniq, counts, steps, at }, deps);
  await outbox.mark(db, qid, sent);
  if (sent.ok) { try { await outbox.flush(db, deps, 10); } catch (e) { console.error(e); } }
  const rows = (await db.query("select data from sheet_mirror where tab = 'Routine' order by row_no", [])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  return { ok: true, routine: routine(st, rows, today) };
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
  if (a !== 'login' && a !== '' && a !== 'library' && a !== 'submit' && a !== 'rt_save') return USE_OLD;                      // everything else that changes data stays on Apps Script
  if (a === 'submit' && body.file) return USE_OLD;                                                         // photos, Word and PDF go to Drive through Apps Script
  const au = await signIn(db, body.id, body.code, pepper);
  if (au.useOld) return USE_OLD;
  if (au.error) return { ok: false, error: au.error };
  if (payStatus(au.row, todayIn(tz, now)) === 'Overdue') return USE_OLD;              // the pay-now screen comes from Apps Script (FeeLock.gs)
  if (a === 'submit') return submit(db, au.row, body, tz, now, deps);
  if (a === 'rt_save') return routineSave(db, au.row, body, tz, now, deps);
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
module.exports.parts = { assignments, annOk, annExtra, matches, recView };   // shared with parents.js
module.exports.validTz = validTz;
