'use strict';
// Vercel function: POST /api/admissions. The public enrolment status page (admission-status.html), read from the copy of the Enrolments tab.
// A port of adm_status_ in Admissions.gs. It never writes to the sheet and shows only the first name, the plan and the dates.
// A reference that does not match is counted as a wrong try (5 per reference, and 80 across the site, per 15 minutes; keys ADM:<ref> and ADM:ALL) and then left to Apps Script, which holds the newest rows (the copy can be a minute behind).
// Only adm_status is answered here.
const { getDb } = require('./_lib/db');
const C = require('./_lib/config');
const { lib } = require('./owner');
const { tab, key, str, safeEq } = lib;

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const MAX_FAILS = 5, MAX_FAILS_ALL = 80, WINDOW_MS = 900 * 1000;
const STAGE2 = ['CARD PAID', 'CONFIRMED', 'ACCOUNT CREATED'];
const PROBLEM = /reject|declin|cancel|refund|fail|void/i;
const SCHOOL_WA = '2347047226487';                                                       // EN_SCHOOL_WA in Enrol.gs

const digits = (v) => String(v == null ? '' : v).replace(/\D/g, '');
function contactOk(row, typed) {                                                         // adm_contactOk_
  typed = str(typed).trim();
  if (!typed) return false;
  if (typed.indexOf('@') >= 0) {
    const t = typed.toLowerCase();
    return ['KinEmail', 'StudentEmail', 'LoginEmail'].some((k) => str(row[k]).trim().toLowerCase() === t);
  }
  const d = digits(typed);
  if (d.length < 9) return false;
  const have = digits(row.KinPhone);
  return have.length >= 9 && d.slice(-9) === have.slice(-9);
}

async function counter(db, k) {
  const a = (await db.query('select fails, updated_at, locked_until from login_attempts where key = $1', [k]))[0];
  return a;
}
async function bump(db, k, limit, lockMs) {
  const a = await counter(db, k);
  const stale = !a || Date.now() - new Date(a.updated_at).getTime() > WINDOW_MS;
  const n = (stale ? 0 : Number(a.fails) || 0) + 1, lock = lockMs && n >= limit;
  await db.query(`insert into login_attempts (key, fails, updated_at, locked_until) values ($1, $2, now(), $3)
    on conflict (key) do update set fails = $2, updated_at = now(), locked_until = $3`, [k, lock ? 0 : n, lock ? new Date(Date.now() + lockMs).toISOString() : null]);
}

async function status(db, p) {                                                           // adm_status_
  const ref = str(p.ref).trim().toUpperCase().slice(0, 20);
  if (!/^ENR-[A-Z0-9]{4,12}$/.test(ref) || !str(p.contact).trim()) return { ok: false, error: 'Enter your enrolment reference (it starts with ENR-) and the email address or phone number you enrolled with.' };
  const lk = 'ADM:' + ref, ak = 'ADM:ALL', l = await counter(db, lk), all = await counter(db, ak);
  const allN = all && Date.now() - new Date(all.updated_at).getTime() <= WINDOW_MS ? Number(all.fails) || 0 : 0;
  if ((l && l.locked_until && new Date(l.locked_until).getTime() > Date.now()) || allN >= MAX_FAILS_ALL) return { ok: false, error: 'Too many attempts. Please try again in 15 minutes, or message the school on WhatsApp.' };
  const row = (await tab(db, 'Enrolments')).filter((r) => str(r.Ref).trim().toUpperCase() === ref)[0];
  if (!row || !contactOk(row, p.contact)) {
    await bump(db, lk, MAX_FAILS, WINDOW_MS); await bump(db, ak, Infinity, 0);
    return USE_OLD;                                                                      // the newest enrolment may not be copied yet: Apps Script has the last word
  }
  if (l) await db.query('delete from login_attempts where key = $1', [lk]);
  return card(db, row, ref);
}
async function card(db, row, ref) {
  const stat = str(row.Status).trim(), up = stat.toUpperCase(), id = str(row.StudentID).trim();
  const confirmed = up === 'ACCOUNT CREATED' || !!id, assessed = confirmed || STAGE2.indexOf(up) >= 0;
  const programme = str(row.Programme).trim(), planShort = str(row.Plan).split('—').pop().trim();
  const attention = PROBLEM.test(stat) && !confirmed;
  let placement = '';
  if (confirmed && key(programme) === 'MADRASAH') {
    const s = (await tab(db, 'Students')).filter((r) => key(r.StudentID) === key(id))[0], lvl = s ? str(s.Level).trim() : '';
    placement = !lvl || /awaiting placement/i.test(lvl) ? 'A teacher will contact you for a short placement conversation to confirm the starting level, then share the class timetable.' : 'Starting level: ' + lvl + '. The class timetable will be shared with you.';
  }
  const m1 = up === 'AWAITING CARD PAYMENT' ? 'We have your enrolment and are waiting for your card payment to complete.' : up === 'ALREADY PAID (CHECK)' ? 'We have your details and will check the payment you made before the website.' : 'We have your enrolment. If you paid by bank transfer, send your receipt on WhatsApp so we can check it.';
  const steps = [
    { key: 'received', label: 'Received', done: true, note: m1 },
    { key: 'assessed', label: 'Assessed', done: assessed, note: assessed ? 'The payment and details have been checked.' : 'Staff are checking your payment and details. This usually happens within one working day.' },
    { key: 'confirmed', label: 'Confirmed', done: confirmed, note: confirmed ? 'Your place is confirmed. The login details were sent to the email address you gave.' + (placement ? ' ' + placement : '') : 'Your place is confirmed once the check is complete. The login details are then emailed to you.' }
  ];
  return { ok: true, ref, name: str(row.StudentName).trim().split(' ')[0], programme, plan: planShort, submitted: str(row.Submitted).slice(0, 10),
    stage: confirmed ? 3 : assessed ? 2 : 1, state: attention ? 'attention' : confirmed ? 'done' : 'progress', steps, schoolWa: SCHOOL_WA };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb();
  if (body && body.part === 'check') {                                                 // server to server, for PortalParity.gs: one enrolment's answer without the contact check, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const ref = str(body.ref).trim().toUpperCase(), row = (await tab(db, 'Enrolments')).filter((r) => str(r.Ref).trim().toUpperCase() === ref)[0];
    if (!row) return { ok: false, error: 'No such enrolment.' };
    return card(db, row, ref);
  }
  if (str(body && body.action) !== 'adm_status') return USE_OLD;
  return status(db, body);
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
