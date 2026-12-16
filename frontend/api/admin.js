'use strict';
// Vercel function: POST /api/admin. The Madrasah admin portal (admin.html) and the Teenagers Building Circle admin portal (tbc-admin.html), read from the copy of the sheet in the new database (see portal-sync.js).
// A port of adm_state_ in Admin.gs. Only sign-in (admin_login and tbca_login) is answered here. Payments, assigning students and code changes change data, so they stay on Apps Script and its answer replaces what is shown.
// Both portals sign in on the Admins tab and share the same lockout, as they do in Apps Script. An admin whose code was not copied (not protected) is answered by Apps Script.
// If ADMIN_LEVELS in Admin.gs or TBC_COHORTS in TBC.gs is edited, change LEVELS or COHORTS below as well.
const { getDb } = require('./_lib/db');
const { lib } = require('./owner');
const { tab, authTab, key, str, iso, payStatus, schoolTerm, todayOf, safeEq } = lib;

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const LEVELS = ['Rawdah', 'Tamheedi', 'Awwal Ibtidā’iyyah', 'Thāniyah Ibtidā’iyyah', 'Thālithah Ibtidā’iyyah', 'Rābiʿah Ibtidā’iyyah', 'Awwal Iʿdādiyyah', 'Hifdh', 'Muraajah'];   // ADMIN_LEVELS in Admin.gs
const COHORTS = ['Cohort 1'];                                                          // TBC_COHORTS in TBC.gs
const RECENT = 8;                                                                      // ADMIN_RECENT_PAYMENTS

const split = (cell) => str(cell).split(/\s*(?:[,;/&\n]|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);   // tchSplit_
const isTbc = (s) => { const p = key(s.Programme); return p ? p === 'TBC' : /TEENAGER/.test(key(s.Level)) || /TEENAGER/.test(key(s.Plan)); };   // tbcIs_
const cell = (v) => (v == null ? '' : v);

async function state(db, ad, tbc) {                                                    // adm_state_
  const today = todayOf();
  const teachers = (await tab(db, 'Teachers')).filter((t) => t.Name && key(t.Active) !== 'FALSE' && key(t.Role) !== 'ADMIN')
    .map((t) => ({ TeacherID: str(t.TeacherID).trim(), Name: str(t.Name).trim() }));
  const find = (v) => { const k = key(v); if (!k) return null; return teachers.filter((t) => key(t.Name) === k || (t.TeacherID && key(t.TeacherID) === k))[0] || null; };
  const rows = (await tab(db, 'Students')).filter((s) => s.StudentID && key(s.Active) !== 'FALSE' && isTbc(s) === !!tbc);
  const levels = (tbc ? COHORTS : LEVELS).slice();
  const students = rows.map((s) => {
    const found = split(s.Teacher).map(find).filter(Boolean), t = found[0];
    const lv = tbc && /teenager/i.test(str(s.Level)) ? '' : str(s.Level).trim();
    if (lv && levels.indexOf(lv) < 0) levels.push(lv);
    return {
      StudentID: str(s.StudentID).trim(), Name: cell(s.Name), Level: lv, Plan: cell(s.Plan),
      Teacher: found.length ? found.map((x) => x.Name).join(', ') : str(s.Teacher).trim(), TeacherID: t ? t.TeacherID || t.Name : '',
      TeacherIDs: found.map((x) => x.TeacherID || x.Name),
      PaymentStatus: payStatus(s, today), NextDue: iso(s.NextDue), MonthlyFee: Number(s.MonthlyFee) || 0,
      NextClass: iso(s.NextClass, true), ClassLink: cell(s.ClassLink)
    };
  });
  const names = {}; rows.forEach((s) => { names[key(s.StudentID)] = s.Name; });
  const payments = (await tab(db, 'Payments')).filter((p) => str(p.Status).trim().toLowerCase() === 'confirmed')
    .sort((a, b) => (iso(a.Date) < iso(b.Date) ? 1 : iso(a.Date) > iso(b.Date) ? -1 : (Number(b._row) || 0) - (Number(a._row) || 0)))
    .slice(0, RECENT).map((p) => ({ Date: iso(p.Date), StudentID: cell(p.StudentID), Name: names[key(p.StudentID)] || '', Amount: Number(p.Amount) || 0, Months: Number(p.Months) || 1, Reference: cell(p.Reference) }));
  return {
    ok: true, today, term: schoolTerm(), admin: { AdminID: str(ad.AdminID).trim(), Name: ad.Name || ad.AdminID },
    students, teachers: teachers.map((t) => ({ TeacherID: t.TeacherID || t.Name, Name: t.Name })), levels, payments
  };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  const a = str(body && body.action);
  if (body && body.part === 'check') {                                                 // server to server, for PortalParity.gs: one admin's page, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const ad = (await tab(db, 'Admins')).filter((r) => key(r.AdminID) === key(body.id))[0];
    if (!ad) return { ok: false, error: 'No such admin.' };
    return state(db, ad, !!body.tbc);
  }
  if (a !== 'admin_login' && a !== 'tbca_login') return USE_OLD;                       // everything that changes data stays on Apps Script
  const id = key(body.id).slice(0, 40), code = str(body.code).trim();
  if (id && code) {                                                                    // an admin with no protected copy of the code is answered by Apps Script, without counting a wrong try
    const row = (await tab(db, 'Admins')).filter((r) => key(r.AdminID) === id)[0];
    if (!row || str(row.AccessCode).trim() === '') return USE_OLD;
  }
  const au = await authTab(db, 'Admins', 'AdminID', 'AD:', body.id, body.code, pepper);
  if (au.error) return { ok: false, error: au.error };
  return state(db, au.row, a === 'tbca_login');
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
module.exports.state = state;
module.exports.LEVELS = LEVELS;
