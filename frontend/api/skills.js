'use strict';
// Vercel function: POST /api/skills. The three Skills School portals (skills-dashboard.html, skills-tutor.html, skills-admin.html), read from the copy of the sheet in the new database (see portal-sync.js).
// A port of skStudentPayloadBase_, sk_tutorPayload_ and sk_adminPayload_ in Skills.gs. Only sign-in is answered here (sk_login, skt_login, ska_login). Everything that changes data
// (project submissions, marking, attendance, classes, completions, payments, assigning, curriculum, code changes) stays on Apps Script, and Apps Script's answer to it replaces what is shown.
// The personal note (ProgrammeNotes.gs) stays on Apps Script: the page fills it in when Apps Script answers. A student whose fee is overdue is never answered here (useOld): Apps Script shows the pay-now screen (FeeLock.gs).
// A tutor, admin or student whose code was not copied (not protected) is answered by Apps Script. Tutor and admin email and WhatsApp are never copied. A student's WhatsApp is shown to their tutor (as on Apps Script).
// Keep in step with Skills.gs: SK_COURSES <-> COURSES, SK_COHORTS <-> COHORTS below, and the payload fields.
const { getDb } = require('./_lib/db');
const { codeOk } = require('./_lib/codes');
const C = require('./_lib/config');
const { lib } = require('./owner');
const { key, str, iso, dn, safeEq, payStatus } = lib;
const { todayIn, validTz } = require('./student');

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const COURSES = { 'Public Speaking': 4, 'Graphic Design': 6, 'Data Analysis': 8, 'Cybersecurity (18 months)': 78, 'Web Development (18 months)': 78, 'Software Engineering (18 months)': 78,
  'Product Management (18 months)': 78, 'Product Design (18 months)': 78, 'Graphic Design (18 months)': 78, 'UI/UX (18 months)': 78, 'Video Creation (18 months)': 78 };   // course -> length in weeks
const COHORTS = ['Cohort 1', 'Cohort 2'];
const T = { Students: 'SkillsStudents', Tutors: 'SkillsTutors', Admins: 'SkillsAdmins', Projects: 'SkillsProjects', Submissions: 'SkillsSubmissions', Attendance: 'SkillsAttendance',
  Payments: 'SkillsPayments', Announcements: 'SkillsAnnouncements', Curriculum: 'SkillsCurriculum' };
const TZ = 'Africa/Lagos';
const raw = (v) => (v == null ? '' : v);
const matches = (cell, allowed) => {                                                    // matches_
  const parts = str(cell).split(/[,;]+/).map(key).filter(Boolean);
  return !parts.length || parts.some((p) => p === 'ALL' || allowed.indexOf(p) >= 0);
};
const wa = (n) => { const d = str(n).replace(/\D/g, ''); return d.charAt(0) === '0' && d.length === 11 ? '234' + d.slice(1) : d; };      // acd_wa_

/* every Skills tab except the sign-in tabs, in ONE query */
async function context(db) {
  const rows = {}; Object.keys(T).forEach((k) => { rows[T[k]] = []; });
  (await db.query('select tab, data from sheet_mirror where tab = any($1::text[]) order by tab, row_no', [Object.values(T)])).forEach((r) => rows[r.tab].push(typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  return { get: (name) => rows[name] };
}

const usd = (st) => str(st.Currency).trim().toUpperCase() === 'USD';                     // sk_usd_
const sched = (st) => str(st.Schedule).split(',').map((x) => Number(x)).filter((x) => x > 0);   // sk_sched_
const weeksOf = (course) => COURSES[str(course).trim()] || 0;                            // sk_weeks_
function weekOf(st, today) {                                                             // sk_week_: current course week, 0 = not started yet
  const start = iso(st.StartDate); if (!start) return 0;
  const d = dn(today) - dn(start);
  if (d < 0) return 0;
  return Math.min(weeksOf(st.Course) || 99, Math.floor(d / 7) + 1);
}
function statusOf(st, today) {                                                           // sk_status_
  const r = str(st.Status).trim();
  if (r) return r;
  const start = iso(st.StartDate), w = weeksOf(st.Course);
  if (start && w && dn(today) - dn(start) >= w * 7) return 'Finished';
  return start ? 'In progress' : 'Starting soon';
}
const tutorNames = (Cx) => { const m = {}; Cx.get(T.Tutors).forEach((t) => { if (t.TutorID) m[key(t.TutorID)] = str(t.Name); }); return m; };   // sk_tutorNames_
const projectsFor = (st, P) => {                                                         // sk_projectsFor_
  const course = key(st.Course), cohort = key(st.Cohort);
  return P.filter((p) => p.ProjectID && p.Title && key(p.Active) !== 'FALSE' && key(p.Course) === course && matches(p.Cohort, [cohort]));
};
function studentProjects(st, P, Sub, today) {                                            // sk_studentProjects_
  const id = key(st.StudentID), mine = {};
  Sub.forEach((s) => { if (key(s.StudentID) === id) mine[str(s.ProjectID)] = s; });
  return projectsFor(st, P).map((p) => {
    const s = mine[str(p.ProjectID)], due = iso(p.Due), scored = s && s.Score !== '' && s.Score != null;
    return {
      ProjectID: str(p.ProjectID), Title: p.Title, Brief: raw(p.Brief), Week: Number(p.Week) || '', Due: due, Link: str(p.Link), MaxScore: Number(p.MaxScore) || '',
      Status: scored ? 'Marked' : s ? 'Submitted' : (due && due < today) ? 'Overdue' : 'To do',
      Submission: s ? { Submitted: iso(s.Submitted, true), Link: str(s.Link), Note: raw(s.Note), Score: scored ? s.Score : '', Feedback: raw(s.Feedback), Late: !!(due && iso(s.Submitted) > due) } : null
    };
  }).sort((x, y) => {
    const rx = x.Status === 'Marked' ? 1 : 0, ry = y.Status === 'Marked' ? 1 : 0;
    if (rx !== ry) return rx - ry;
    return (x.Due || '9999') < (y.Due || '9999') ? -1 : 1;
  });
}
function attOf(A, id) {                                                                  // sk_att_
  const rows = A.filter((r) => key(r.StudentID) === id && r.Date)
    .map((r) => ({ Date: iso(r.Date), Present: key(r.Present) === 'YES' || key(r.Present) === 'TRUE' }))
    .sort((a, b) => (a.Date < b.Date ? 1 : -1));
  return { Present: rows.filter((r) => r.Present).length, Total: rows.length, Recent: rows.slice(0, 10) };
}
const curriculumFor = (Cx, course) => {                                                  // sk_curriculumFor_
  const c = key(course);
  return Cx.get(T.Curriculum).filter((r) => r.Title && key(r.Course) === c && key(r.Active) !== 'FALSE')
    .map((r) => ({ Week: Number(r.Week) || 0, Title: str(r.Title), Topics: str(r.Topics) })).sort((a, b) => a.Week - b.Week);
};
const curriculumAll = (Cx) => Cx.get(T.Curriculum).filter((r) => r.Title && r.Course && key(r.Active) !== 'FALSE')   // sk_curriculumAll_
  .map((r) => ({ Course: str(r.Course).trim(), Week: Number(r.Week) || 0, Title: str(r.Title), Topics: str(r.Topics) }))
  .sort((a, b) => (a.Course < b.Course ? -1 : a.Course > b.Course ? 1 : a.Week - b.Week));

/* ===== STUDENT ===== */
async function studentPayload(db, st, tz, nowMs) {                                       // skStudentPayloadBase_
  const Cx = await context(db), today = todayIn(tz, nowMs), id = key(st.StudentID), tutors = tutorNames(Cx), locked = payStatus(st, today) === 'Overdue';
  return {
    ok: true, today,
    student: {
      StudentID: str(st.StudentID).trim(), Name: st.Name, Course: str(st.Course), Cohort: str(st.Cohort), Tutor: tutors[key(st.TutorID)] || '',
      StartDate: iso(st.StartDate), Weeks: weeksOf(st.Course), Week: weekOf(st, today), Status: statusOf(st, today),
      PaymentStatus: payStatus(st, today), NextDue: iso(st.NextDue), Fee: Number(st.Fee) || 0, Period: str(st.Period), Currency: usd(st) ? 'USD' : 'NGN', InstPaid: Number(st.InstPaid) || 0, Instalments: sched(st).length,
      NextClass: iso(st.NextClass, true), ClassLink: locked ? '' : str(st.ClassLink), ClassLocked: locked, Certificate: str(st.Certificate)
    },
    projects: studentProjects(st, Cx.get(T.Projects), Cx.get(T.Submissions), today),
    attendance: attOf(Cx.get(T.Attendance), id),
    announcements: Cx.get(T.Announcements).filter((r) => r.Title && matches(r.Audience, ['SKILLS', key(st.Course), key(st.Cohort), id]))
      .map((r) => ({ Date: iso(r.Date), Title: r.Title, Body: raw(r.Body) }))
      .sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 20),
    curriculum: curriculumFor(Cx, st.Course),
    payments: Cx.get(T.Payments).filter((r) => key(r.StudentID) === id)
      .map((r) => ({ Date: iso(r.Date), Amount: Number(r.Amount) || 0, Months: Number(r.Months) || 0, Reference: raw(r.Reference), Currency: usd(st) ? 'USD' : 'NGN' }))
      .sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 12)
  };
}

/* ===== TUTOR ===== */
const isAdminRole = (tu) => str(tu.Role).trim().toLowerCase() === 'admin';              // sk_isAdmin_
async function tutorPayload(db, tu, tz, nowMs) {                                         // sk_tutorPayload_
  const Cx = await context(db), today = todayIn(tz, nowMs), admin = isAdminRole(tu), P = Cx.get(T.Projects), Sub = Cx.get(T.Submissions), A = Cx.get(T.Attendance);
  const mine = Cx.get(T.Students).filter((s) => s.StudentID && key(s.Active) !== 'FALSE' && (admin || key(s.TutorID) === key(tu.TutorID)));
  const names = {}, courses = {}, cohorts = {};
  mine.forEach((s) => { names[key(s.StudentID)] = s.Name; if (s.Course) courses[str(s.Course).trim()] = 1; if (s.Cohort) cohorts[str(s.Cohort).trim()] = 1; });
  const students = mine.map((s) => {
    const id = key(s.StudentID), att = attOf(A, id), pr = studentProjects(s, P, Sub, today);
    return {
      StudentID: str(s.StudentID).trim(), Name: s.Name, Course: str(s.Course), Cohort: str(s.Cohort), StartDate: iso(s.StartDate),
      Week: weekOf(s, today), Weeks: weeksOf(s.Course), Status: statusOf(s, today), NextClass: iso(s.NextClass, true), ClassLink: str(s.ClassLink),
      Certificate: str(s.Certificate), Wa: wa(s.WhatsApp), PaymentStatus: admin ? payStatus(s, today) : '',
      Present: att.Present, Total: att.Total,
      Submitted: pr.filter((x) => x.Status === 'Submitted').length, Marked: pr.filter((x) => x.Status === 'Marked').length,
      Outstanding: pr.filter((x) => x.Status === 'To do' || x.Status === 'Overdue').length
    };
  }).sort((a, b) => String(a.Course + a.Name).localeCompare(String(b.Course + b.Name)));
  const projects = P.filter((p) => p.ProjectID && p.Title && key(p.Active) !== 'FALSE' && (admin || courses[str(p.Course).trim()] || key(p.CreatedBy) === key(tu.TutorID)))
    .map((p) => {
      const subs = Sub.filter((s) => str(s.ProjectID) === str(p.ProjectID) && names[key(s.StudentID)]).map((s) => {
        const scored = s.Score !== '' && s.Score != null;
        return { SubmissionID: str(s.SubmissionID), StudentID: str(s.StudentID).trim(), Name: names[key(s.StudentID)], Submitted: iso(s.Submitted, true), Link: str(s.Link), Note: raw(s.Note),
          Score: scored ? s.Score : '', Feedback: s.Feedback || '', Late: !!(iso(p.Due) && iso(s.Submitted) > iso(p.Due)) };
      });
      return {
        ProjectID: str(p.ProjectID), Course: str(p.Course), Cohort: str(p.Cohort), Week: Number(p.Week) || '', Title: p.Title, Brief: raw(p.Brief),
        Due: iso(p.Due), Link: str(p.Link), MaxScore: Number(p.MaxScore) || '', Submissions: subs, Pending: subs.filter((s) => s.Score === '').length
      };
    }).sort((a, b) => ((b.Due || '') < (a.Due || '') ? -1 : 1));
  const courseList = admin ? Object.keys(COURSES) : Object.keys(courses);
  const cohortList = COHORTS.slice(); Object.keys(cohorts).forEach((c) => { if (cohortList.indexOf(c) < 0) cohortList.push(c); });
  return {
    ok: true, today, teacher: { TeacherID: str(tu.TutorID).trim(), Name: tu.Name, Role: admin ? 'Admin' : 'Tutor' },
    students, projects, courses: courseList.length ? courseList : Object.keys(COURSES), cohorts: cohortList
  };
}

/* ===== ADMIN ===== */
async function adminPayload(db, ad, tz, nowMs) {                                         // sk_adminPayload_
  const Cx = await context(db), today = todayIn(tz, nowMs), tutors = tutorNames(Cx), names = {}, cur = {};
  const students = Cx.get(T.Students).filter((s) => s.StudentID && key(s.Active) !== 'FALSE').map((s) => {
    names[key(s.StudentID)] = s.Name; cur[key(s.StudentID)] = usd(s) ? 'USD' : 'NGN';
    return {
      StudentID: str(s.StudentID).trim(), Name: s.Name, Plan: str(s.Course), Level: str(s.Cohort), StartDate: iso(s.StartDate),
      Fee: Number(s.Fee) || 0, MonthlyFee: Number(s.Fee) || 0, Currency: usd(s) ? 'USD' : 'NGN', InstPaid: Number(s.InstPaid) || 0, Instalments: sched(s).length, Period: str(s.Period),
      PaymentStatus: payStatus(s, today), NextDue: iso(s.NextDue),
      TeacherID: str(s.TutorID).trim(), Teacher: tutors[key(s.TutorID)] || '', Status: statusOf(s, today)
    };
  });
  const levels = COHORTS.slice();
  students.forEach((s) => { if (s.Level && levels.indexOf(s.Level) < 0) levels.push(s.Level); });
  return {
    ok: true, today, admin: { AdminID: str(ad.AdminID).trim(), Name: ad.Name }, students,
    teachers: Cx.get(T.Tutors).filter((t) => t.TutorID && key(t.Active) !== 'FALSE').map((t) => ({ TeacherID: str(t.TutorID).trim(), Name: t.Name })),
    levels, courses: Object.keys(COURSES).map((c) => ({ Course: c, Weeks: COURSES[c] })), curriculum: curriculumAll(Cx),
    payments: Cx.get(T.Payments).filter((r) => r.StudentID).map((r) => ({
      Date: iso(r.Date), StudentID: str(r.StudentID).trim(), Name: names[key(r.StudentID)] || '', Amount: Number(r.Amount) || 0, Months: Number(r.Months) || 0, Reference: raw(r.Reference), Currency: cur[key(r.StudentID)] || 'NGN'
    })).sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 20)
  };
}

/* sign in (acd_auth_): the ID plus the access code, with the same 15-minute lockout as the Academy. A code that was not copied (not protected) is never counted as a wrong try here: Apps Script answers. */
async function signIn(db, tab, idField, prefix, id, code, pepper) {
  id = key(id).slice(0, 40); code = str(code).trim();
  if (!id || !code) return { error: 'Enter your ID and access code.' };
  const lk = prefix + id;
  const a = (await db.query('select fails, updated_at, locked_until from login_attempts where key = $1', [lk]))[0];
  if (a && a.locked_until && new Date(a.locked_until).getTime() > Date.now()) return { error: 'Too many attempts. Please try again in 15 minutes.' };
  const row = (await db.query('select data from sheet_mirror where tab = $1 order by row_no', [tab])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data))
    .filter((r) => key(r[idField]) === id)[0];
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

const KINDS = {
  sk_login: { tab: T.Students, id: 'StudentID', prefix: 'SK:', who: 'student' },
  skt_login: { tab: T.Tutors, id: 'TutorID', prefix: 'SKT:', who: 'tutor' },
  ska_login: { tab: T.Admins, id: 'AdminID', prefix: 'SKA:', who: 'admin' }
};
const build = (who, db, row, tz, now) => (who === 'student' ? studentPayload(db, row, tz, now) : who === 'tutor' ? tutorPayload(db, row, tz, now) : adminPayload(db, row, tz, now));

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER, now = deps.now;
  const a = str(body && body.action), tz = validTz(body && body.tz) || TZ;
  if (body && body.part === 'check') {                                                  // server to server, for PortalParity.gs: one person's page, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const k = Object.keys(KINDS).map((x) => KINDS[x]).filter((x) => x.who === str(body.who))[0];
    if (!k) return { ok: false, error: 'Say who: student, tutor or admin.' };
    const row = (await db.query('select data from sheet_mirror where tab = $1 order by row_no', [k.tab])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data))
      .filter((r) => key(r[k.id]) === key(body.id))[0];
    if (!row) return { ok: false, error: 'No such ' + k.who + '.' };
    return build(k.who, db, row, tz, now);
  }
  const k = KINDS[a];
  if (!k) return USE_OLD;                                                               // everything that changes data stays on Apps Script
  const au = await signIn(db, k.tab, k.id, k.prefix, body.id, body.code, pepper);
  if (au.useOld) return USE_OLD;
  if (au.error) return { ok: false, error: au.error };
  if (k.who === 'student' && payStatus(au.row, todayIn(tz, now)) === 'Overdue') return USE_OLD;   // the pay-now screen comes from Apps Script (FeeLock.gs)
  return build(k.who, db, au.row, tz, now);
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
module.exports.studentPayload = studentPayload;
module.exports.tutorPayload = tutorPayload;
module.exports.adminPayload = adminPayload;
module.exports.COURSES = COURSES;
module.exports.COHORTS = COHORTS;
