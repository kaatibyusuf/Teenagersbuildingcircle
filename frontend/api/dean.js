'use strict';
// Vercel function: POST /api/dean. The Dean (Student Affairs) dashboard numbers, read from the copy of the sheet in the new database (see portal-sync.js).
// A port of dean_payload_ in Dean.gs for the parts that depend only on the copied tabs. The parts that are not here yet (free class bookings, placement tests,
// stories, progress reports) and everything that changes data stay on Apps Script: the page keeps asking it for those.
// The Dean sees no bank details and no staff pay, exactly as in Dean.gs.
const { getDb } = require('./_lib/db');
const { lib } = require('./owner');
const { payload, tab, authTab, key, str, iso, dn, nice, payStatus, waLink, payLink, todayOf, fmtWat, safeEq, DAY } = lib;

const RECENT_DAYS = 30, MAX_PAYMENTS = 150, MAX_STUDENTS = 800;
const daysAgo = (n) => fmtWat(Date.now() - n * DAY);                                  // dean_daysAgo_

const progOf = (s) => (/tbc|teen/i.test(str(s.Plan) + ' ' + str(s.Level)) ? 'Teenagers Building Circle' : 'Madrasah');
const STUDENT_TABS = [['Students', progOf], ['AcademyStudents', () => 'Academy'], ['SkillsStudents', () => 'Skills School']];

function recentEnrolments(T) {                                                         // dean_recentEnrolments_
  const cut = daysAgo(RECENT_DAYS), out = [];
  T.Enrolments.forEach((r) => {
    if (!r.Ref || iso(r.Submitted) < cut) return;
    out.push({ Ref: str(r.Ref), Submitted: iso(r.Submitted, true), Name: str(r.StudentName), Programme: str(r.Programme), Plan: str(r.Plan).split('—').pop().trim(),
      Status: str(r.Status), StudentID: str(r.StudentID), Amount: Number(r.Amount) || 0, Method: str(r.PayMethod) });
  });
  out.sort((a, b) => (a.Submitted < b.Submitted ? 1 : -1));
  return out.slice(0, 100);
}

function payments(T) {                                                                 // dean_payments_
  const cut = daysAgo(RECENT_DAYS), out = [], names = {};
  [['Students', 'Madrasah'], ['AcademyStudents', 'Academy'], ['SkillsStudents', 'Skills School']].forEach((x) => {
    T[x[0]].forEach((s) => { if (s.StudentID) names[key(s.StudentID)] = { Name: str(s.Name), Programme: x[1] }; });
  });
  const notes = {};
  T.Enrolments.forEach((e) => {
    const m = str(e.Notes).match(/Confirmed by (.+?) on (\d{4}-\d{2}-\d{2})/);
    if (m && e.Ref) notes[str(e.Ref).trim()] = { by: m[1], on: m[2] };
  });
  [['Payments', 'Madrasah'], ['AcademyPayments', 'Academy'], ['SkillsPayments', 'Skills School']].forEach((x) => {
    T[x[0]].forEach((p) => {
      const d = iso(p.Date), amt = Number(p.Amount) || 0;
      if (!d || d < cut || !(amt > 0)) return;
      if (x[0] === 'Payments' && str(p.Status).trim().toLowerCase() !== 'confirmed') return;
      const who = names[key(p.StudentID)] || {}, ref = str(p.Reference).trim();
      let by = str(p.ConfirmedBy).trim(), at = iso(p.Recorded, true) || str(p.Recorded).trim();
      if (!by && ref && notes[ref]) { by = notes[ref].by; at = at || notes[ref].on; }
      out.push({ Date: d, StudentID: str(p.StudentID), Name: who.Name || '', Programme: who.Programme || x[1], Amount: amt, Method: str(p.Method), Reference: ref, By: by, On: at });
    });
  });
  out.sort((a, b) => (a.Date < b.Date ? 1 : a.Date > b.Date ? -1 : 0));
  return out.slice(0, MAX_PAYMENTS);
}

function students(T) {                                                                 // dean_students_ (never an access code)
  const out = [], today = todayOf();
  STUDENT_TABS.forEach((x) => {
    T[x[0]].forEach((s) => {
      if (!s.StudentID || out.length >= MAX_STUDENTS) return;
      out.push({ StudentID: str(s.StudentID), Name: str(s.Name), Programme: x[1](s), Plan: str(s.Plan || s.Course || s.Track || ''), Level: str(s.Level || s.Cohort || ''),
        Teacher: str(s.Teacher || s.TutorID || ''), Status: payStatus(s, today), NextDue: iso(s.NextDue), Active: key(s.Active) !== 'FALSE', Email: str(s.Email),
        WhatsApp: waLink(s.WhatsApp, 'Assalaamu alaykum. This is Himaayah Schools, Student Affairs. ') });
    });
  });
  return out;
}

function owing(T) {                                                                    // dean_owing_
  const out = [], rank = { Overdue: 0, Due: 1, 'No due date': 2 }, today = todayOf();
  STUDENT_TABS.forEach((x) => {
    T[x[0]].forEach((s) => {
      if (!s.StudentID || key(s.Active) === 'FALSE') return;
      let st = payStatus(s, today); const nd = iso(s.NextDue);
      if (st === 'Exempt') return;
      if (!nd) st = 'No due date'; else if (st !== 'Overdue' && st !== 'Due') return;
      const first = str(s.Name).split(' ')[0], skills = x[0] === 'SkillsStudents';
      out.push({ StudentID: str(s.StudentID), Name: str(s.Name), Programme: x[1](s), Plan: str(s.Plan || s.Course || s.Track || ''), Status: st, NextDue: nd,
        Days: nd ? dn(today) - dn(nd) : 0, Fee: Number(skills ? s.Fee : s.MonthlyFee) || 0, Currency: skills && /usd|\$/i.test(str(s.Currency)) ? 'USD' : 'NGN',
        Teacher: str(s.Teacher || s.TutorID || ''), Email: str(s.Email),
        WhatsApp: waLink(s.WhatsApp, 'Assalaamu alaykum. A gentle reminder from Himaayah Schools that ' + first + "'s fees " + (st === 'Overdue' ? 'were due on ' + (nd ? nice(nd) : 'the due date') : 'fall due soon') +
          '. You can pay online here: ' + payLink(s.StudentID) + ' . Jazakumullahu khayran.') });
    });
  });
  out.sort((a, b) => rank[a.Status] - rank[b.Status] || b.Days - a.Days);
  return out;
}

async function deanPayload(db, me) {                                                   // dean_payload_
  const o = await payload(db, { OwnerID: me.DeanID, Name: me.Name }), k = o.kpi || {};
  const T = {}; for (const n of ['Students', 'AcademyStudents', 'SkillsStudents', 'Payments', 'AcademyPayments', 'SkillsPayments', 'Enrolments']) T[n] = await tab(db, n);
  return {
    ok: true, today: o.today, term: o.term, me: { DeanID: str(me.DeanID), Name: str(me.Name) },
    kpi: { enrolMonth: k.enrolMonth, enrolLast: k.enrolLast, active: k.active, overdue: k.overdue, dueSoon: k.dueSoon, paidUp: k.paidUp, waitlist: k.waitlist, subscribers: k.subscribers },
    active: o.active, enquiries: o.enquiries, enrol: o.enrol, overdue: o.overdue, waitlist: o.waitlist, newsletter: o.newsletter, attention: o.attention,
    recent: recentEnrolments(T), payments: payments(T), students: students(T), owing: owing(T)
  };
}

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  const a = str(body && body.action);
  if (body && body.part === 'dashboard') {                                            // server to server, for PortalParity.gs: same numbers, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    return deanPayload(db, { DeanID: 'PARITY', Name: 'Parity check' });
  }
  if (a !== 'dean_login' && a !== 'dean_dashboard') return USE_OLD;                  // everything that changes data stays on Apps Script
  const au = await authTab(db, 'Deans', 'DeanID', 'D:', body.id, body.code, pepper);
  if (au.error) return { ok: false, error: au.error };
  return Object.assign(await deanPayload(db, au.row), { message: '' });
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
