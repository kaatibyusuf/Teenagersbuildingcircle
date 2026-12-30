'use strict';
// Vercel function: POST /api/owner. The Owner dashboard numbers, read from the copy of the sheet in the new database (see portal-sync.js).
// This is a line-by-line port of ow_payload_ in Owner.gs for the parts that depend only on the copied tabs. The other parts of the dashboard
// (staff pay, sponsorships, testimonials, trials, placement tests, progress reports, the email allowance) are not here yet: the page keeps asking Apps Script for them.
// Bank details are not copied, so the referral payout rows come without them.
const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const { codeOk } = require('./_lib/codes');
const C = require('./_lib/config');

const key = (v) => String(v == null ? '' : v).trim().toUpperCase();
const str = (v) => String(v == null ? '' : v);
const WAT = C.WAT_MS, DAY = 86400000;
const OW_MONTHS = 6, DUE_SOON_DAYS = 7;

/* ---- the small helpers of Code.gs, ported ---- */
const fmtWat = (ms, withTime) => { const s = new Date(ms + WAT).toISOString(); return withTime ? s.slice(0, 10) + 'T' + s.slice(11, 16) : s.slice(0, 10); };
const todayOf = () => fmtWat(Date.now());
function iso(v, withTime) {
  if (v === '' || v == null) return '';
  if (typeof v === 'string') { const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/); if (m) return withTime ? m[1] + 'T' + (m[2] || '00:00') : m[1]; }
  const d = new Date(v); if (isNaN(d)) return String(v);
  return fmtWat(d.getTime(), withTime);
}
const dn = (day) => { const p = String(day).slice(0, 10).split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]) / DAY; };
function addMonths(day, m) {
  const p = String(day).slice(0, 10).split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1 + m, 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(p[2], last));
  return d.toISOString().slice(0, 10);
}
function nice(day) {
  const p = String(day).slice(0, 10).split('-').map(Number);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()];
  return wd + ' ' + p[2] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p[1] - 1] + ' ' + p[0];
}
function payStatus(st, today) {
  const raw = str(st.PaymentStatus).trim();
  if (raw.toLowerCase() === 'exempt') return 'Exempt';
  const nd = iso(st.NextDue); if (!nd) return raw || 'Due';
  const d = dn(nd) - dn(today);
  return d < 0 ? 'Overdue' : d <= DUE_SOON_DAYS ? 'Due' : 'Paid';
}
function phoneDigits(raw) {                                                   // phone_normalise_ in Phone.gs
  const s = str(raw).trim(); if (!s) return null;
  if (/[^0-9+\s().\-]/.test(s) || s.lastIndexOf('+') > 0) return null;
  let plus = s.charAt(0) === '+', d = s.replace(/\D/g, '');
  if (!plus && d.slice(0, 2) === '00') { plus = true; d = d.slice(2); }
  if (plus) { if (d.slice(0, 4) === '2340') d = '234' + d.slice(4); if (d.charAt(0) === '0') return null; }
  else if (/^0(70|80|81|90|91)\d{8}$/.test(d)) d = '234' + d.slice(1);
  else if (/^(70|80|81|90|91)\d{8}$/.test(d)) d = '234' + d;
  else if (!/^234\d{10}$/.test(d)) return null;
  return d.length < 8 || d.length > 15 ? null : d;
}
function waLink(num, msg) {
  let n = str(num).replace(/\D/g, ''); if (!n) return '';
  const ph = phoneDigits(num);
  if (ph) n = ph; else if (n.charAt(0) === '0' && n.length === 11) n = '234' + n.slice(1);
  return 'https://wa.me/' + n + '?text=' + encodeURIComponent(msg);
}
const payLink = (id) => 'https://www.himaayahschools.com/pay.html?id=' + encodeURIComponent(str(id).trim());

function schoolTerm() {
  const T = C.SCHOOL_TERM;
  return { Name: T.Name, Session: T.Session, Hijri: T.Hijri, Key: T.Session + ' ' + T.Name, Label: T.Name + ' · ' + T.Session + ' · ' + T.Hijri, LabelAr: T.NameAr + ' · ' + T.SessionAr + ' · ' + T.HijriAr };
}

/* ---- the copied tabs ---- */
async function tab(db, name) {
  return (await db.query('select data from sheet_mirror where tab = $1 order by row_no', [name])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
}

/* ---- sign in (acd_auth_ for the Owners tab, and for the Deans tab: only the tab, the id column and the lockout prefix differ) ---- */
async function authTab(db, tabName, idField, prefix, id, code, pepper) {
  id = key(id).slice(0, 40); code = str(code).trim();
  if (!id || !code) return { error: 'Enter your ID and access code.' };
  const lk = prefix + id;
  const a = (await db.query('select fails, updated_at, locked_until from login_attempts where key = $1', [lk]))[0];
  if (a && a.locked_until && new Date(a.locked_until).getTime() > Date.now()) return { error: 'Too many attempts. Please try again in 15 minutes.' };
  const row = (await tab(db, tabName)).filter((r) => key(r[idField]) === id)[0];
  const ok = !!row && key(row.Active) !== 'FALSE' && str(row.AccessCode).trim() !== '' && codeOk(row.AccessCode, code, pepper);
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
const ownerAuth = (db, id, code, pepper) => authTab(db, 'Owners', 'OwnerID', 'O:', id, code, pepper);

/* ---- the numbers (ow_payload_) ---- */
/* several copied tabs in ONE query (one trip to the database instead of one per tab) */
async function loadTabs(db, names) {
  const out = {}; names.forEach((n) => { out[n] = []; });
  (await db.query('select tab, data from sheet_mirror where tab = any($1::text[]) order by tab, row_no', [names])).forEach((r) => { out[r.tab].push(typeof r.data === 'string' ? JSON.parse(r.data) : r.data); });
  return out;
}
async function payload(db, me) {
  const today = todayOf(), month = today.slice(0, 7), last = addMonths(month + '-01', -1).slice(0, 7);
  const months = []; for (let i = OW_MONTHS - 1; i >= 0; i--) months.push(addMonths(month + '-01', -i).slice(0, 7));
  const T = await loadTabs(db, ['Students', 'AcademyStudents', 'SkillsStudents', 'Payments', 'AcademyPayments', 'SkillsPayments', 'Enrolments', 'Referrers', 'Referral earnings', 'Waitlist', 'Subscribers', 'Newsletter', 'Card payments', 'WhatsApp enquiries']);

  const progOf = (s) => (/tbc|teen/i.test(str(s.Plan) + ' ' + str(s.Level)) ? 'Teenagers Building Circle' : 'Madrasah');
  const tabs = [['Students', progOf], ['AcademyStudents', () => 'Academy'], ['SkillsStudents', () => 'Skills School']];
  const byId = {}, active = {}, overdue = []; let dueSoon = 0, paidUp = 0;
  tabs.forEach((tb) => {
    T[tb[0]].forEach((s) => {
      if (!s.StudentID) return;
      const prog = tb[1](s); byId[key(s.StudentID)] = prog;
      if (key(s.Active) === 'FALSE') return;
      active[prog] = (active[prog] || 0) + 1;
      const st = payStatus(s, today), nd = iso(s.NextDue), fee = tb[0] === 'SkillsStudents' ? Number(s.Fee) || 0 : Number(s.MonthlyFee) || 0;
      if (st === 'Overdue') {
        const first = str(s.Name).split(' ')[0];
        overdue.push({ StudentID: str(s.StudentID), Name: str(s.Name), Programme: prog, NextDue: nd, Days: nd ? dn(today) - dn(nd) : 0, Fee: fee,
          WhatsApp: waLink(s.WhatsApp, 'Assalaamu alaykum. A gentle reminder that ' + first + "'s Himaayah Schools fees were due on " + (nd ? nice(nd) : 'the due date') +
            '. You can pay online here: ' + payLink(s.StudentID) + ' . Jazakumullahu khayran.') });
      } else if (st === 'Due') dueSoon++; else if (st === 'Paid') paidUp++;
    });
  });
  overdue.sort((a, b) => b.Days - a.Days);

  const money = {}; months.forEach((m) => { money[m] = { total: 0, card: 0, byProg: {} }; });
  const addPay = (date, amount, method, prog) => {
    const m = iso(date).slice(0, 7); if (!money[m] || !(amount > 0)) return;
    money[m].total += amount; if (/card|sponsor/i.test(str(method))) money[m].card += amount;
    money[m].byProg[prog] = (money[m].byProg[prog] || 0) + amount;
  };
  T.Payments.forEach((p) => { if (str(p.Status).trim().toLowerCase() === 'confirmed') addPay(p.Date, Number(p.Amount) || 0, p.Method, byId[key(p.StudentID)] || 'Madrasah'); });
  T.AcademyPayments.forEach((p) => addPay(p.Date, Number(p.Amount) || 0, p.Method, 'Academy'));
  T.SkillsPayments.forEach((p) => addPay(p.Date, Number(p.Amount) || 0, p.Method, 'Skills School'));

  const enr = { month: 0, last: 0, byProg: {}, pending: [] };
  const paidRefs = {};                                                         // an enrolment whose payment is already confirmed anywhere is not waiting any more
  [['Payments', true], ['AcademyPayments', false], ['SkillsPayments', false]].forEach((x) => {
    T[x[0]].forEach((p) => { const ok = !x[1] || str(p.Status).trim().toLowerCase() === 'confirmed'; if (ok && p.Reference) paidRefs[str(p.Reference).trim()] = true; });
  });
  T.Enrolments.forEach((r) => {
    if (!r.Ref) return;
    const m = iso(r.Submitted).slice(0, 7), st = str(r.Status);
    if (m === month) { enr.month++; enr.byProg[r.Programme || 'Other'] = (enr.byProg[r.Programme || 'Other'] || 0) + 1; }
    if (m === last) enr.last++;
    if (str(r.StudentID).trim() || paidRefs[str(r.Ref).trim()]) return;           // already confirmed or has an account
    if (['Receipt sent', 'Card paid'].indexOf(st) >= 0 || (st === 'Awaiting card payment' && dn(today) - dn(iso(r.Submitted) || today) <= 7)) {
      enr.pending.push({ Ref: str(r.Ref), Submitted: iso(r.Submitted, true), Name: str(r.StudentName), Programme: str(r.Programme), Plan: str(r.Plan), Status: st,
        Amount: Number(r.Amount) || 0, Phone: str(r.KinPhone), WhatsApp: waLink(r.KinPhone, 'Assalaamu alaykum. This is Himaayah Schools about the enrolment for ' + str(r.StudentName).split(' ')[0] + ' (' + r.Ref + ').') });
    }
  });
  enr.pending.sort((a, b) => (a.Submitted < b.Submitted ? 1 : -1));

  const ref = { due: [], dueTotal: 0, paidMonth: 0, referrers: 0 }, rby = {};
  T.Referrers.forEach((r) => { if (r.Code) { rby[key(r.Code)] = r; ref.referrers++; } });
  T['Referral earnings'].forEach((e) => {
    const st = str(e.Status);
    if (st === 'Paid' && iso(e.PaidDate).slice(0, 7) === month) ref.paidMonth += Number(e.Amount) || 0;
    if (st !== 'Due') return;
    const r = rby[key(e.Code)] || {};
    ref.dueTotal += Number(e.Amount) || 0;
    ref.due.push({ EarningID: str(e.EarningID), Created: iso(e.Created), Referrer: str(e.Referrer || r.Name), Code: str(e.Code), Student: str(e.Student), Plan: str(e.Plan), Amount: Number(e.Amount) || 0, WhatsApp: str(r.WhatsApp) });
  });

  const wl = { total: 0, byPlan: {} };
  T.Waitlist.forEach((w) => { if ((str(w.Status) || 'Waiting') === 'Waiting' && w.Plan) { wl.total++; wl.byPlan[w.Plan] = (wl.byPlan[w.Plan] || 0) + 1; } });

  const nl = { active: 0, month: 0, last: 0, lastCampaign: null, byInterest: {}, bySource: {} };
  T.Subscribers.forEach((s) => {
    if (!s.Email) return; const m = iso(s.Joined).slice(0, 7);
    if (str(s.Status) !== 'Unsubscribed') {
      nl.active++;
      str(s.Interests).split(',').forEach((x) => { x = x.trim(); if (x) nl.byInterest[x] = (nl.byInterest[x] || 0) + 1; });
      const src = str(s.Source).trim() || 'Not recorded'; nl.bySource[src] = (nl.bySource[src] || 0) + 1;
    }
    if (m === month) nl.month++; if (m === last) nl.last++;
  });
  T.Newsletter.forEach((c) => {
    if (str(c.Status) === 'Sent' && (!nl.lastCampaign || iso(c.Finished || c.Started) > nl.lastCampaign.Date)) nl.lastCampaign = { Subject: str(c.Subject), Date: iso(c.Finished || c.Started) };
  });

  const attention = [], since = addMonths(today, -2);
  T['Card payments'].forEach((c) => {
    const res = str(c.Result);
    if (iso(c.Received) < since || !/No enrolment|did not match|Waiting for staff|not found|below the fee|could not be created|by hand/i.test(res) || /matched later/.test(res)) return;
    attention.push({ Received: iso(c.Received, true), Reference: str(c.Reference), Student: str(c.Student), Amount: str(c.Amount), Result: res });
  });

  const list = T['WhatsApp enquiries'].filter((r) => r.Name || r.Phone).map((r) => {
    const contact = str(r.Phone), digits = contact.replace(/\D/g, ''), st = str(r.Status || 'New') || 'New';
    return { Row: r._row, Time: str(r.Time), Name: str(r.Name), Programme: str(r.Programme), Detail: str(r.Detail), Contact: contact, Status: st,
      WhatsApp: digits.length >= 10 && contact.indexOf('@') < 0 ? waLink(digits, 'Assalaamu alaykum ' + str(r.Name).split(' ')[0] + ', this is Himaayah Schools. Thank you for your enquiry about ' + (str(r.Programme) || 'our programmes') + '.') : '' };
  });
  const enquiries = { open: list.filter((x) => x.Status === 'New').length, items: list.reverse().slice(0, 60) };

  const srcOut = {}; let srcTotal = 0, srcTagged = 0;                       // ow_sources_
  T.Enrolments.forEach((r) => {
    if (!r.Ref || /^(rejected|cancelled)/i.test(str(r.Status))) return;
    const src = str(r.Source).trim() || 'Direct or not recorded';
    const o = srcOut[src] || (srcOut[src] = { Source: src, Enquiries: 0, Paid: 0, ThisMonth: 0 });
    o.Enquiries++; srcTotal++; if (str(r.Source).trim()) srcTagged++;
    if (/^(confirmed|account created|card paid)/i.test(str(r.Status))) o.Paid++;
    if (iso(r.Submitted).slice(0, 7) === month) o.ThisMonth++;
  });
  const sources = { list: Object.keys(srcOut).map((k) => srcOut[k]).sort((a, b) => b.Paid - a.Paid || b.Enquiries - a.Enquiries).slice(0, 25), total: srcTotal, tagged: srcTagged };
  const resits = Number((await db.query("select count(*)::int as n from exam_resits where coalesce(nullif(btrim(status), ''), 'Pending') = 'Pending'"))[0].n);   // ex_resitPending_

  const thisM = money[month];
  return {
    ok: true, today, term: schoolTerm(), me: { OwnerID: str(me.OwnerID), Name: str(me.Name) },
    kpi: { enrolMonth: enr.month, enrolLast: enr.last, moneyMonth: thisM.total, moneyLast: (money[last] || { total: 0 }).total, cardShare: thisM.total ? Math.round(100 * thisM.card / thisM.total) : 0,
      active: Object.keys(active).reduce((t, k) => t + active[k], 0), overdue: overdue.length, overdueAmount: overdue.reduce((t, o) => t + o.Fee, 0),
      dueSoon, paidUp, referralDue: ref.dueTotal, waitlist: wl.total, subscribers: nl.active },
    months: months.map((m) => ({ Month: m, Total: money[m].total, Card: money[m].card, ByProg: money[m].byProg })),
    resits, enquiries, active, enrol: enr, overdue, referrals: ref, waitlist: wl, newsletter: nl, attention, sources
  };
}

const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  const a = str(body && body.action);
  if (body && body.part === 'dashboard') {                                    // server to server, for PortalParity.gs: the same numbers, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    return payload(db, { OwnerID: 'PARITY', Name: 'Parity check' });
  }
  if (a !== 'ow_login' && a !== 'ow_dashboard') return USE_OLD;                // everything that changes data stays on Apps Script
  const au = await ownerAuth(db, body.id, body.code, pepper);
  if (au.error) return { ok: false, error: au.error };
  return Object.assign(await payload(db, au.row), { message: '' });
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
// shared with dean.js (the Dean panel reads the same copied tabs)
module.exports.lib = { payload, tab, loadTabs, authTab, key, str, iso, dn, nice, payStatus, waLink, payLink, todayOf, fmtWat, schoolTerm, safeEq, DAY };
