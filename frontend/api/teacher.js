'use strict';
// Vercel function: POST /api/teacher. The Teacher portal (teacher.html), read from the copy of the sheet in the new database (see portal-sync.js).
// A port of tchPayload_ in Teacher.gs for the parts that depend only on the copied tabs: the teacher's students, hifdh, murajaah, results, attendance, assignments with each student's submission, and notices.
// Recitations and the voice answers on submissions come from the copied Recordings tab (never the audio: FileID and Mime are not copied). Listening to a recording stays on Apps Script.
// Only teacher_login is answered here. Marking attendance, results, assignments, recitations and changing the code change data (and listening to a recording needs Drive), so they stay on Apps Script.
// A teacher whose code was not copied (not protected) is answered by Apps Script, without counting a wrong try. Wrong tries are counted under their own key (TC:), 5 tries then 15 minutes.
const { getDb } = require('./_lib/db');
const { lib } = require('./owner');
const { tab, authTab, key, str, iso, payStatus, schoolTerm, fmtWat, safeEq } = lib;
const { annOk, matches, recView } = require('./student').parts;

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const todayOf = (now) => fmtWat(now === undefined ? Date.now() : now);                // the school's day
const split = (cell) => str(cell).split(/\s*(?:[,;/&\n]|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);   // tchSplit_
const wa = (num) => { let n = str(num).replace(/\D/g, ''); if (n.charAt(0) === '0' && n.length === 11) n = '234' + n.slice(1); return n; };   // tchWa_
const newest = (a, b) => (a.Date < b.Date ? 1 : -1);

function recitations(rows, students) {                                                  // rec_forTeacher_ in Recordings.gs
  const names = {}; students.forEach((x) => { names[key(x.StudentID)] = x.Name; });
  const w = (x) => x.Status === 'Waiting';
  return rows.filter((r) => r.RecID && names[key(r.StudentID)] && !str(r.AssignmentID).trim()).map((r) => Object.assign(recView(r), { Name: names[key(r.StudentID)] }))
    .sort((a, b) => { if (w(a) !== w(b)) return w(a) ? -1 : 1; return w(a) ? (a.Submitted < b.Submitted ? -1 : 1) : (str(a.Submitted) < str(b.Submitted) ? 1 : -1); }).slice(0, 300);
}

async function payload(db, me, now) {                                                   // tchPayload_
  const admin = key(me.Role) === 'ADMIN', today = todayOf(now), sid = (r) => str(r.StudentID).trim();
  const T = { Students: [], Hifdh: [], Murajaah: [], Results: [], Attendance: [], Assignments: [], Submissions: [], Announcements: [], Recordings: [] };   // one query for all tabs
  (await db.query('select tab, data from sheet_mirror where tab = any($1::text[]) order by tab, row_no', [Object.keys(T)])).forEach((r) => T[r.tab].push(typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  const names = [key(me.Name), key(me.TeacherID)];
  const owns = (s) => admin || split(s.Teacher).some((p) => names.indexOf(key(p)) >= 0);
  const mineRows = T.Students.filter((r) => r.StudentID && key(r.Active) !== 'FALSE' && owns(r)), ids = {};
  mineRows.forEach((r) => { ids[key(r.StudentID)] = true; });
  const mine = (n) => T[n].filter((r) => ids[key(r.StudentID)]);
  const students = mineRows.map((r) => ({
    StudentID: sid(r), Name: r.Name, Level: r.Level, Plan: r.Plan, Teacher: r.Teacher, PaymentStatus: payStatus(r, today),
    NextDue: admin ? iso(r.NextDue) : '', AttendancePresent: Number(r.AttendancePresent) || 0, AttendanceTotal: Number(r.AttendanceTotal) || 0,
    NextClass: iso(r.NextClass, true), ClassLink: r.ClassLink, Juz: Number(r.Juz) || 0, CurrentSurah: r.CurrentSurah, CurrentAyah: r.CurrentAyah, Wa: wa(r.WhatsApp)
  })).sort((a, b) => (str(a.Name).toLowerCase() < str(b.Name).toLowerCase() ? -1 : 1));
  const RM = {};                                                                           // rec_assignMapAll_: the newest voice answer for each assignment and student
  T.Recordings.forEach((r) => {
    if (!r.RecID || !str(r.AssignmentID).trim()) return;
    const k = str(r.AssignmentID).trim() + '|' + key(r.StudentID), cur = RM[k];
    if (!cur || str(iso(r.Submitted, true)) > cur.Submitted) RM[k] = { RecID: str(r.RecID), Seconds: Number(r.Seconds) || 0, Submitted: iso(r.Submitted, true) };
  });
  const sub = {}; T.Submissions.forEach((s) => { sub[str(s.AssignmentID) + '|' + key(s.StudentID)] = s; });
  const assignments = [];
  T.Assignments.forEach((a) => {
    if (!a.AssignmentID || !a.Title) return;
    const assigned = mineRows.filter((s) => matches(a.Level, [key(s.Level)]) && matches(a.Audience, [key(s.StudentID)]));
    const own = admin || key(a.CreatedBy) === key(me.TeacherID);
    if (!own && !(key(a.CreatedBy) === '' && assigned.length)) return;
    const due = iso(a.Due);
    const rows = assigned.map((s) => {
      const x = sub[str(a.AssignmentID) + '|' + key(s.StudentID)], scored = x && x.Score !== '' && x.Score != null;
      return {
        StudentID: sid(s), Name: s.Name,
        Status: scored ? 'Marked' : x ? 'Submitted' : (due && due < today) ? 'Overdue' : 'To do',
        Submission: x ? { Submitted: iso(x.Submitted, true), Note: x.Note, Link: x.Link, Score: scored ? x.Score : '', Feedback: x.Feedback, Late: !!(due && iso(x.Submitted) > due), Rec: RM[str(a.AssignmentID) + '|' + key(s.StudentID)] || null } : null
      };
    });
    assignments.push({
      AssignmentID: str(a.AssignmentID), Title: a.Title, Subject: a.Subject, Instructions: a.Instructions, Level: a.Level || 'All', Audience: a.Audience || 'All',
      Assigned: iso(a.Assigned), Due: due, Link: a.Link, MaxScore: a.MaxScore, Active: key(a.Active) !== 'FALSE', CreatedBy: a.CreatedBy || '', Rows: rows,
      Counts: { assigned: rows.length, submitted: rows.filter((r) => r.Submission).length, marked: rows.filter((r) => r.Status === 'Marked').length }
    });
  });
  assignments.sort((a, b) => { if (a.Active !== b.Active) return a.Active ? -1 : 1; return (a.Due || '9999') < (b.Due || '9999') ? -1 : 1; });
  const levels = {}; mineRows.forEach((r) => { if (str(r.Level).trim()) levels[str(r.Level).trim()] = true; });
  const who = ['TEACHERS', key(me.TeacherID)];                                           // tchNotices_ in Notices.gs
  const notices = T.Announcements.filter((r) => r.Title && str(r.Audience).trim() && annOk(r.Audience, who)).map((r) => ({ Date: iso(r.Date), Title: r.Title, Body: r.Body })).sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 20);
  return {
    ok: true, today, term: schoolTerm(), notices,
    teacher: { TeacherID: str(me.TeacherID).trim(), Name: me.Name, Role: admin ? 'Admin' : 'Teacher' },
    students,
    hifdh: mine('Hifdh').filter((r) => r.Surah).map((r) => ({ StudentID: sid(r), Surah: r.Surah, Status: r.Status })),
    murajaah: mine('Murajaah').filter((r) => r.Day).map((r) => ({ StudentID: sid(r), Day: r.Day, Portion: r.Portion })),
    results: mine('Results').filter((r) => r.Subject).map((r) => ({ StudentID: sid(r), Date: iso(r.Date), Type: r.Type, Subject: r.Subject, Score: r.Score, OutOf: r.OutOf })).sort(newest).slice(0, 300),
    attendance: mine('Attendance').map((r) => ({ StudentID: sid(r), Date: iso(r.Date), Status: r.Status })).sort(newest).slice(0, 800),
    assignments,
    recordings: recitations(T.Recordings, mineRows),
    levels: Object.keys(levels).sort()
  };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  const now = deps.now, a = str(body && body.action);
  if (body && body.part === 'check') {                                                 // server to server, for PortalParity.gs: one teacher's page, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const me = (await tab(db, 'Teachers')).filter((r) => key(r.TeacherID) === key(body.id))[0];
    if (!me) return { ok: false, error: 'No such teacher.' };
    return payload(db, me, now);
  }
  if (a !== 'teacher_login') return USE_OLD;                                           // everything that changes data, and the recording audio, stays on Apps Script
  const id = key(body.id).slice(0, 40), code = str(body.code).trim();
  if (id && code) {                                                                    // a teacher with no protected copy of the code is answered by Apps Script, without counting a wrong try
    const row = (await tab(db, 'Teachers')).filter((r) => key(r.TeacherID) === id)[0];
    if (!row || str(row.AccessCode).trim() === '') return USE_OLD;
  }
  const au = await authTab(db, 'Teachers', 'TeacherID', 'TC:', body.id, body.code, pepper);
  if (au.error) return { ok: false, error: au.error === 'Enter your ID and access code.' ? 'Enter your Teacher ID and access code.' : au.error };
  return payload(db, au.row, now);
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
