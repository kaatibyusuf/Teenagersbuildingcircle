'use strict';
// Vercel function: POST /api/academy-admin. The Academy admin portal (academy-admin.html), read from the copy of the sheet in the new database (see portal-sync.js).
// A port of acd_adminPayload_ in Academy.gs. Only sign-in (acda_login) is answered here. Every action that changes data (payments, students, mentors, families, groups, code changes) stays on Apps Script, and Apps Script's answer to it replaces what is shown. An admin whose code was not copied (not protected) is answered by Apps Script.
// The admin edit forms show mentor and student email and WhatsApp, so those are copied. The analytics view and the read-only student view stay on Apps Script.
const { getDb } = require('./_lib/db');
const { codeOk } = require('./_lib/codes');
const C = require('./_lib/config');
const { lib } = require('./owner');
const { key, str, iso, dn, safeEq, payStatus } = lib;
const { todayIn } = require('./student');
const { h } = require('./academy');
const { T, context, metrics, board, familyPosts, shift, monday, r1 } = h;

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const GROUPS = ['Batch 1', 'Batch 2'], TRACKS = ['UTME', 'Post-UTME', 'A-Levels', 'O-Levels'];
const TZ = 'Africa/Lagos';

async function adminPayload(db, ad, nowMs) {                                            // acd_adminPayload_
  const Cx = await context(db), today = todayIn(TZ, nowMs), S = Cx.get(T.Students), names = {};
  const tl = Cx.get(T.Tutors).filter((t) => t.TutorID), tutors = {}; tl.forEach((t) => { tutors[key(t.TutorID)] = str(t.Name); });
  const boardList = board(Cx, today), rank = {}; boardList.forEach((x) => { rank[key(x.s.StudentID)] = x.rank; });
  const all = S.filter((s) => s.StudentID).map((s) => {
    names[key(s.StudentID)] = s.Name;
    const active = key(s.Active) !== 'FALSE';
    return {
      StudentID: str(s.StudentID).trim(), Matric: str(s.Matric), Name: s.Name, Level: str(s.Group), Family: str(s.Family), Plan: str(s.Track), MonthlyFee: Number(s.MonthlyFee) || 0,
      PaymentStatus: payStatus(s, today), NextDue: iso(s.NextDue), TeacherID: str(s.TutorID).trim(), Teacher: tutors[key(s.TutorID)] || '',
      NextClass: iso(s.NextClass, true), ClassLink: str(s.ClassLink), Active: active, Email: str(s.Email), WhatsApp: str(s.WhatsApp),
      ExamDate: iso(s.ExamDate), Enrolled: iso(s.Enrolled), Metrics: active ? metrics(Cx, s, h.SETTINGS.LEADERBOARD_DAYS, today) : null, Rank: rank[key(s.StudentID)] || null
    };
  });
  const students = all.filter((s) => s.Active);
  const levels = GROUPS.slice();                                                        // acd_groups_
  Cx.get(T.Groups).forEach((g) => { const n = str(g.Group).trim(); if (n && levels.indexOf(n) < 0) levels.push(n); });
  S.forEach((s) => { const n = str(s.Group).trim(); if (n && levels.indexOf(n) < 0) levels.push(n); });
  const avg = (list, f) => { const v = list.map(f).filter((x) => x != null); return v.length ? r1(v.reduce((a, x) => a + x, 0) / v.length) : null; };
  const summarise = (list) => ({ students: list.length, overall: avg(list, (s) => s.Metrics.overall), mocks: avg(list, (s) => s.Metrics.mocks),
    attendance: avg(list, (s) => s.Metrics.attendance), tasks: avg(list, (s) => s.Metrics.tasks), reading: avg(list, (s) => s.Metrics.reading),
    overdue: list.filter((s) => s.PaymentStatus === 'Overdue').length });
  const byGroup = levels.map((g) => Object.assign({ name: g }, summarise(students.filter((s) => s.Level === g)))).filter((x) => x.students);
  const noGroup = students.filter((s) => !s.Level);
  if (noGroup.length) byGroup.push(Object.assign({ name: 'No class group' }, summarise(noGroup)));
  const byTutor = tl.filter((t) => key(t.Active) !== 'FALSE').map((t) => Object.assign({ name: str(t.Name), id: str(t.TutorID) }, summarise(students.filter((s) => key(s.TeacherID) === key(t.TutorID)))));
  const byTrack = TRACKS.map((k) => Object.assign({ name: k }, summarise(students.filter((s) => key(s.Plan) === key(k))))).filter((x) => x.students);
  const weeks = []; for (let i = 7; i >= 0; i--) weeks.push(new Date((dn(monday(today)) - 7 * i) * 86400000).toISOString().slice(0, 10));
  const activeIds = {}; students.forEach((s) => { activeIds[key(s.StudentID)] = true; });
  const mk = {}, at = {};
  Cx.get(T.Mocks).forEach((r) => { if (!activeIds[key(r.StudentID)] || !r.Date || !(Number(r.OutOf) > 0)) return; const w = monday(iso(r.Date)); (mk[w] = mk[w] || [0, 0]); mk[w][0] += Number(r.Score) || 0; mk[w][1] += Number(r.OutOf); });
  Cx.get(T.Attendance).forEach((r) => { if (!activeIds[key(r.StudentID)] || !r.Date || r.Status === 'Excused') return; const w = monday(iso(r.Date)); (at[w] = at[w] || [0, 0]); at[w][1]++; if (r.Status === 'Present' || r.Status === 'Late') at[w][0]++; });
  const trend = weeks.map((w) => ({ Week: w, Mocks: mk[w] ? r1(100 * mk[w][0] / mk[w][1]) : null, Attendance: at[w] ? r1(100 * at[w][0] / at[w][1]) : null }));
  const since30 = shift(today, -30);
  const reports = Object.assign(summarise(students), {
    days: h.SETTINGS.LEADERBOARD_DAYS, byGroup, byTutor, byTrack, trend,
    taskSubs30: Cx.get(T.TaskSubs).filter((r) => r.SubmissionID && iso(r.Submitted) >= since30).length,
    cbtAttempts30: Cx.get(T.Attempts).filter((r) => r.Submitted && iso(r.Submitted) >= since30).length,
    paid: students.filter((s) => s.PaymentStatus === 'Paid').length, due: students.filter((s) => s.PaymentStatus === 'Due').length,
    atRisk: students.filter((s) => { const m = s.Metrics; return (m.overall != null && m.overall < 50) || (m.attendance != null && m.attendance < 60); })
      .map((s) => ({ StudentID: s.StudentID, Name: s.Name, Group: s.Level, Teacher: s.Teacher, Overall: s.Metrics.overall, Attendance: s.Metrics.attendance }))
  });
  const gtab = Cx.get(T.Groups).filter((g) => g.Group).map((g) => ({ Group: str(g.Group), MeetLink: str(g.MeetLink), TelegramLink: str(g.TelegramLink), Timetable: str(g.Timetable), Active: key(g.Active) !== 'FALSE' }));
  levels.forEach((l) => { if (!gtab.some((g) => key(g.Group) === key(l))) gtab.push({ Group: l, MeetLink: '', TelegramLink: '', Timetable: '', Active: true }); });
  const by = {}; boardList.forEach((x) => { const f = key(x.s.Family); if (f) (by[f] = by[f] || []).push(x.m.overall); });
  const counts = {}; S.forEach((s) => { if (s.StudentID && key(s.Active) !== 'FALSE' && s.Family) counts[key(s.Family)] = (counts[key(s.Family)] || 0) + 1; });
  const fsList = Cx.get(T.Families).filter((f) => f.FamilyID && key(f.Active) !== 'FALSE').map((f) => { const v = by[key(f.FamilyID)] || []; return { FamilyID: str(f.FamilyID), Name: str(f.Name), Score: v.length ? r1(v.reduce((a, x) => a + x, 0) / v.length) : null }; })
    .sort((a, b) => (b.Score == null ? -1 : b.Score) - (a.Score == null ? -1 : a.Score) || a.Name.localeCompare(b.Name));
  const famScores = {}; let rk = 0; fsList.forEach((x, i) => { x.Rank = x.Score == null ? null : (rk = i + 1); famScores[key(x.FamilyID)] = x; });
  const families = Cx.get(T.Families).filter((fm) => fm.FamilyID).map((fm) => {
    const sc = famScores[key(fm.FamilyID)] || {}, active = key(fm.Active) !== 'FALSE';
    return { FamilyID: str(fm.FamilyID), Name: str(fm.Name), Motto: str(fm.Motto), MentorID: str(fm.MentorID), Mentor: tutors[key(fm.MentorID)] || '', Active: active,
      Score: sc.Score == null ? null : sc.Score, Rank: sc.Rank || null, Members: students.filter((st) => key(st.Family) === key(fm.FamilyID)).map((st) => ({ StudentID: st.StudentID, Name: st.Name })),
      Posts: active ? familyPosts(Cx, fm.FamilyID, true, str(ad.AdminID)) : [] };
  });
  return {
    families, ok: true, today, admin: { AdminID: str(ad.AdminID).trim(), Name: ad.Name },
    students, removed: all.filter((s) => !s.Active).map((s) => ({ StudentID: s.StudentID, Name: s.Name, Plan: s.Plan, Level: s.Level })),
    teachers: tl.filter((t) => key(t.Active) !== 'FALSE').map((t) => ({ TeacherID: str(t.TutorID).trim(), Name: t.Name })),
    tutors: tl.map((t) => ({ TutorID: str(t.TutorID).trim(), Name: str(t.Name), Role: str(t.Role || 'Tutor') || 'Tutor', Email: str(t.Email), WhatsApp: str(t.WhatsApp), Active: key(t.Active) !== 'FALSE',
      Students: students.filter((s) => key(s.TeacherID) === key(t.TutorID)).length })),
    levels, tracks: TRACKS.slice(), groups: gtab, reports,
    payments: Cx.get(T.Payments).filter((r) => r.StudentID).map((r) => ({ Date: iso(r.Date), StudentID: str(r.StudentID).trim(), Name: names[key(r.StudentID)] || '', Amount: Number(r.Amount) || 0, Months: Number(r.Months) || 1, Reference: r.Reference }))
      .sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 20)
  };
}

async function signIn(db, id, code, pepper) {                                           // acd_auth_ on AcademyAdmins
  id = key(id).slice(0, 40); code = str(code).trim();
  if (!id || !code) return { error: 'Enter your ID and access code.' };
  const lk = 'AA:' + id;
  const a = (await db.query('select fails, updated_at, locked_until from login_attempts where key = $1', [lk]))[0];
  if (a && a.locked_until && new Date(a.locked_until).getTime() > Date.now()) return { error: 'Too many attempts. Please try again in 15 minutes.' };
  const row = (await db.query('select data from sheet_mirror where tab = $1 order by row_no', ['AcademyAdmins'])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data))
    .filter((r) => key(r.AdminID) === id)[0];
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
  if (body && body.part === 'check') {                                                  // server to server, for PortalParity.gs: one admin's page, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const ad = (await db.query('select data from sheet_mirror where tab = $1 order by row_no', ['AcademyAdmins'])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data))
      .filter((r) => key(r.AdminID) === key(body.id))[0];
    if (!ad) return { ok: false, error: 'No such admin.' };
    return adminPayload(db, ad, now);
  }
  if (a !== 'acda_login') return USE_OLD;                                               // everything that changes data stays on Apps Script
  const au = await signIn(db, body.id, body.code, pepper);
  if (au.useOld) return USE_OLD;
  if (au.error) return { ok: false, error: au.error };
  return adminPayload(db, au.row, now);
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
module.exports.adminPayload = adminPayload;
