'use strict';
// Vercel function: POST /api/academy-tutor. The Academy mentor portal (academy-tutor.html), read from the copy of the sheet in the new database (see portal-sync.js).
// A port of acd_tutorPayload_ in Academy.gs. Only sign-in (acdt_login) is answered here. Every action that changes data (registers, marks, tasks, tests, posts, classes, goals,
// code change) stays on Apps Script, and Apps Script's answer to it replaces what is shown. A mentor whose code was not copied (not protected) is answered by Apps Script.
// Tutor email and WhatsApp are never copied; the page does not show them. A student's WhatsApp number is shown to their mentor (as on Apps Script).
const { getDb } = require('./_lib/db');
const { codeOk } = require('./_lib/codes');
const C = require('./_lib/config');
const { lib } = require('./owner');
const { key, str, iso, dn, fmtWat, safeEq, payStatus } = lib;
const { todayIn } = require('./student');
const { h } = require('./academy');
const { T, context, sittings, readingOf, metrics, board, familyPosts, sessionList, keys, matches, shift, monday, r1, num } = h;

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const TYPES = ['Daily mock', 'Weekly mock', 'Sunday mock'];
const SUBJECTS = ['English', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'Economics', 'Government', 'Literature', 'CRS/IRS', 'Geography', 'Commerce', 'Accounting', 'Further Mathematics', 'Agricultural Science'];
const STATUSES = ['Present', 'Late', 'Absent', 'Excused'], KINDS = ['Practice', 'Sunday mock'], GROUPS = ['Batch 1', 'Batch 2'], UNIT = 'pages';
const wa = (n) => { const d = str(n).replace(/\D/g, ''); return d.charAt(0) === '0' && d.length === 11 ? '234' + d.slice(1) : d; };      // acd_wa_
const isLead = (tu) => str(tu.Role).trim().toLowerCase() === 'admin';
const TZ = 'Africa/Lagos';

async function tutorPayload(db, tu, nowMs) {                                            // acd_tutorPayload_
  const Cx = await context(db), lead = isLead(tu), today = todayIn(TZ, nowMs), week = monday(today), now = fmtWat(nowMs === undefined ? Date.now() : nowMs, true), tid = key(tu.TutorID);
  const mine = Cx.get(T.Students).filter((s) => s.StudentID && key(s.Active) !== 'FALSE' && (lead || key(s.TutorID) === tid));
  const rank = {}; board(Cx, today).forEach((x) => { rank[key(x.s.StudentID)] = x.rank; });
  const students = mine.map((s) => {
    const id = key(s.StudentID), sit = sittings(Cx.by(T.Mocks)[id] || [], id), l5 = sit.slice(0, 5), m = metrics(Cx, s, h.SETTINGS.LEADERBOARD_DAYS, today);
    return {
      StudentID: str(s.StudentID).trim(), Matric: str(s.Matric), Name: s.Name, Track: str(s.Track), Group: str(s.Group), Family: str(s.Family), IsUtme: key(s.Track) === 'UTME',
      ExamDate: iso(s.ExamDate), TargetPercent: Number(s.TargetPercent) || '', NextClass: iso(s.NextClass, true), ClassLink: str(s.ClassLink),
      Wa: wa(s.WhatsApp), PaymentStatus: payStatus(s, today),
      Sittings: sit.length, Last: sit[0] ? { Date: sit[0].Date, Type: sit[0].Type, Percent: sit[0].Percent } : null,
      Avg5: l5.length ? Math.round(10 * l5.reduce((a, x) => a + x.Percent, 0) / l5.length) / 10 : null,
      Reading: readingOf(Cx.get(T.Reading), id, week), Metrics: m, Rank: rank[id] || null
    };
  }).sort((a, b) => str(a.Name).localeCompare(str(b.Name)));
  const ids = {}; students.forEach((s) => { ids[key(s.StudentID)] = s; });
  const avg = (f) => { const v = students.map(f).filter((x) => x != null); return v.length ? r1(v.reduce((a, x) => a + x, 0) / v.length) : null; };
  const from60 = shift(today, -60);
  const attendance = Cx.get(T.Attendance).filter((r) => ids[key(r.StudentID)] && iso(r.Date) >= from60)
    .map((r) => ({ Date: iso(r.Date), Session: str(r.Session), StudentID: str(r.StudentID).trim(), Status: str(r.Status) }));
  const subsBy = {};
  Cx.get(T.TaskSubs).forEach((r) => { if (r.TaskID) (subsBy[str(r.TaskID)] = subsBy[str(r.TaskID)] || []).push(r); });
  const from45 = shift(today, -45);
  const tasks = Cx.get(T.Tasks).filter((t) => t.TaskID && (lead || key(t.TutorID) === tid) && (iso(t.Due) || iso(t.Created)) >= from45).map((t) => {
    const expected = mine.filter((s) => matches(t.Audience, keys(s))).length;
    const subs = (subsBy[str(t.TaskID)] || []).filter((r) => ids[key(r.StudentID)]).map((r) => ({
      SubmissionID: str(r.SubmissionID), StudentID: str(r.StudentID).trim(), Name: ids[key(r.StudentID)].Name, Submitted: iso(r.Submitted, true),
      Answer: str(r.Answer), Link: str(r.Link), Score: r.Score === '' ? null : Number(r.Score), Feedback: str(r.Feedback), Marked: r.Marked !== '' && r.Score !== '' }));
    return { TaskID: str(t.TaskID), Created: iso(t.Created), Title: str(t.Title), Instructions: str(t.Instructions), Subject: str(t.Subject), Audience: str(t.Audience),
      Due: iso(t.Due), MaxScore: num(t.MaxScore), Active: key(t.Active) !== 'FALSE', Expected: expected, Submissions: subs };
  }).sort((a, b) => (a.Created < b.Created ? 1 : -1));
  const atBy = {};
  Cx.get(T.Attempts).forEach((r) => { if (r.Submitted) (atBy[str(r.TestID)] = atBy[str(r.TestID)] || []).push(r); });
  const tests = Cx.get(T.Tests).filter((x) => x.TestID && (lead || key(x.TutorID) === tid)).map((x) => {
    const at = (atBy[str(x.TestID)] || []).filter((r) => lead || ids[key(r.StudentID)]), byStu = {};
    at.forEach((r) => { const k = key(r.StudentID); if (!byStu[k] || Number(r.Percent) > byStu[k].Percent) byStu[k] = { StudentID: str(r.StudentID).trim(), Name: (ids[k] || {}).Name || str(r.StudentID), Percent: num(r.Percent), Score: num(r.Score), OutOf: num(r.OutOf) }; });
    const best = Object.keys(byStu).map((k) => byStu[k]).sort((a, b) => b.Percent - a.Percent);
    return { TestID: str(x.TestID), Title: str(x.Title), Subject: str(x.Subject), Kind: str(x.Kind), Audience: str(x.Audience), Opens: iso(x.Opens, true), Closes: iso(x.Closes, true),
      Minutes: num(x.Minutes), Questions: num(x.Questions), Active: key(x.Active) !== 'FALSE', Created: iso(x.Created),
      Attempts: at.length, Students: best.length, Average: best.length ? r1(best.reduce((a, b) => a + b.Percent, 0) / best.length) : null, Results: best };
  }).sort((a, b) => (a.Created < b.Created ? 1 : -1));
  const groups = []; students.forEach((s) => { if (s.Group && groups.indexOf(s.Group) < 0) groups.push(s.Group); });
  const tnames = {}; Cx.get(T.Tutors).forEach((t) => { if (t.TutorID) tnames[key(t.TutorID)] = str(t.Name); });
  const rows = board(Cx, today), by = {}; rows.forEach((x) => { const f = key(x.s.Family); if (f) (by[f] = by[f] || []).push(x.m.overall); });
  const activeFams = Cx.get(T.Families).filter((f) => f.FamilyID && key(f.Active) !== 'FALSE');
  const famScores = activeFams.map((f) => { const v = by[key(f.FamilyID)] || []; return { FamilyID: str(f.FamilyID), Name: str(f.Name), Score: v.length ? r1(v.reduce((a, x) => a + x, 0) / v.length) : null }; })
    .sort((a, b) => (b.Score == null ? -1 : b.Score) - (a.Score == null ? -1 : a.Score) || a.Name.localeCompare(b.Name));
  const fs = {}; let rk = 0; famScores.forEach((x, i) => { x.Rank = x.Score == null ? null : (rk = i + 1); fs[key(x.FamilyID)] = x; });
  const families = activeFams.filter((fm) => lead || key(fm.MentorID) === tid).map((fm) => {
    const sc = fs[key(fm.FamilyID)] || {};
    return { FamilyID: str(fm.FamilyID), Name: str(fm.Name), Motto: str(fm.Motto), Mentor: tnames[key(fm.MentorID)] || '', Score: sc.Score == null ? null : sc.Score, Rank: sc.Rank || null,
      Members: Cx.get(T.Students).filter((m) => m.StudentID && key(m.Active) !== 'FALSE' && key(m.Family) === key(fm.FamilyID)).map((m) => ({ StudentID: str(m.StudentID).trim(), Name: str(m.Name) })),
      Posts: familyPosts(Cx, fm.FamilyID, true, str(tu.TutorID)) };
  });
  let sgroups;
  if (lead) { sgroups = ['ALL'].concat(GROUPS); const add = (n) => { n = str(n).trim(); if (n && sgroups.indexOf(n) < 0) sgroups.push(n); }; Cx.get(T.Groups).forEach((g) => add(g.Group)); Cx.get(T.Students).forEach((s) => add(s.Group)); }
  else { sgroups = []; mine.forEach((s) => { const g = str(s.Group).trim(); if (g && sgroups.indexOf(g) < 0) sgroups.push(g); }); }
  const sessions = sessionList(Cx, lead ? ['*'] : sgroups, tnames, shift(today, -30), shift(today, 60));
  sessions.forEach((x) => { x.Mine = key(x.TutorID) === tid || lead; });
  return {
    families, familyCount: activeFams.length, sessions, sessionGroups: sgroups,
    ok: true, today, now, teacher: { TeacherID: str(tu.TutorID).trim(), Name: tu.Name, Role: lead ? 'Admin' : 'Tutor' },
    students, types: TYPES, subjects: SUBJECTS, readingUnit: UNIT, week,
    overview: { students: students.length, mocks: avg((s) => s.Metrics.mocks), attendance: avg((s) => s.Metrics.attendance), tasks: avg((s) => s.Metrics.tasks), overall: avg((s) => s.Metrics.overall),
      atRisk: students.filter((s) => { const m = s.Metrics; return (m.overall != null && m.overall < 50) || (m.attendance != null && m.attendance < 60); }).map((s) => s.StudentID) },
    attendance, statuses: STATUSES, tasks, tests, kinds: KINDS, groups, tracks: ['UTME', 'Post-UTME', 'A-Levels', 'O-Levels']
  };
}

async function signIn(db, id, code, pepper) {                                           // acd_auth_ on AcademyTutors
  id = key(id).slice(0, 40); code = str(code).trim();
  if (!id || !code) return { error: 'Enter your ID and access code.' };
  const lk = 'AT:' + id;
  const a = (await db.query('select fails, updated_at, locked_until from login_attempts where key = $1', [lk]))[0];
  if (a && a.locked_until && new Date(a.locked_until).getTime() > Date.now()) return { error: 'Too many attempts. Please try again in 15 minutes.' };
  const row = (await db.query('select data from sheet_mirror where tab = $1 order by row_no', [T.Tutors])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data))
    .filter((r) => key(r.TutorID) === id)[0];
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
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER, now = deps.now;
  const a = str(body && body.action);
  if (body && body.part === 'check') {                                                  // server to server, for PortalParity.gs: one mentor's page, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const tu = (await db.query('select data from sheet_mirror where tab = $1 order by row_no', [T.Tutors])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data))
      .filter((r) => key(r.TutorID) === key(body.id))[0];
    if (!tu) return { ok: false, error: 'No such mentor.' };
    return tutorPayload(db, tu, now);
  }
  if (a !== 'acdt_login') return USE_OLD;                                               // everything that changes data stays on Apps Script
  const au = await signIn(db, body.id, body.code, pepper);
  if (au.useOld) return USE_OLD;
  if (au.error) return { ok: false, error: au.error };
  return tutorPayload(db, au.row, now);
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
module.exports.tutorPayload = tutorPayload;
