'use strict';
// Vercel function: POST /api/staff. The staff portal's first screen (st_me) and the owner's staff lists (st_admin_list, st_admin_logs), read from the copy of the sheet.
// A port of the read parts of Staff.gs. Not here, and still on Apps Script: registering, adding a work-log entry, approving, declining, new codes (all change data),
// and the ID card check code (it is made with a secret that stays in Apps Script). So the staff portal shows the ID card only once Apps Script has answered.
const { getDb } = require('./_lib/db');
const { lib } = require('./owner');
const { tab, authTab, key, str, todayOf, safeEq } = lib;

const WORK = ['Task', 'Report'], MONEY_KINDS = ['Income', 'Expense'];
const ROLES = [                                                        // ST_ROLES in Staff.gs: change both when a role is added
  { code: 'MKT', name: 'Marketing Officer', dept: 'Marketing', kinds: ['Campaign', 'Lead', 'Report'] },
  { code: 'SMM', name: 'Social Media Manager', dept: 'Marketing', kinds: ['Post', 'Idea', 'Report'] },
  { code: 'FIN', name: 'Financial Operations Officer', dept: 'Finance', kinds: ['Income', 'Expense', 'Reconciliation note'] },
  { code: 'DSA', name: 'Dean of Students Affairs', dept: 'Student Affairs', kinds: WORK },
  { code: 'DIR', name: 'Director', dept: 'Leadership', kinds: WORK },
  { code: 'DDR', name: 'Deputy Director', dept: 'Leadership', kinds: WORK },
  { code: 'ADM', name: 'Administrative Officer', dept: 'Administration', kinds: WORK },
  { code: 'FSE', name: 'Financial Secretary', dept: 'Finance', kinds: ['Income', 'Expense', 'Reconciliation note'] },
  { code: 'TCH', name: 'Madrasah Teacher', dept: 'Madrasah', kinds: WORK },
  { code: 'TUT', name: 'Academy Tutor', dept: 'Academy', kinds: WORK },
  { code: 'MEN', name: 'Mentor', dept: 'Academy', kinds: WORK },
  { code: 'GRD', name: 'Graphic Designer', dept: 'Marketing', kinds: ['Design', 'Idea', 'Report'] }
];
const role = (v) => { const k = key(v); return ROLES.filter((r) => r.code === k || r.name.toUpperCase() === k)[0] || null; };
const day10 = (v) => str(v).slice(0, 10);

const logOut = (l) => ({ date: day10(l.Date), kind: str(l.Kind), title: str(l.Title), detail: str(l.Detail), amount: l.Amount === '' || l.Amount == null ? '' : Number(l.Amount), staffId: str(l.StaffID) });
const adminRow = (r) => ({ staffId: str(r.StaffID).trim(), name: str(r.Name), email: str(r.Email), phone: str(r.Phone), dept: str(r.Department), role: str(r.Role), status: str(r.Status),
  appointed: day10(r.Appointed), joined: day10(r.Joined), created: str(r.Created), lastSeen: str(r.LastSeen) });

async function me(db, r) {                                              // st_me_ (without the LastSeen stamp: the Apps Script answer, asked at the same time, does that)
  const rl = role(r.Role) || { kinds: [] }, sid = key(r.StaffID);
  const logs = (await tab(db, 'StaffLog')).filter((l) => key(l.StaffID) === sid).slice(-60).reverse().map(logOut);
  return { ok: true, me: { staffId: str(r.StaffID).trim(), name: str(r.Name), email: str(r.Email), role: str(r.Role), dept: str(r.Department), appointed: day10(r.Appointed) },
    card: null, kinds: rl.kinds, money: MONEY_KINDS, logs, today: todayOf() };
}
async function adminList(db) {
  return { ok: true, people: (await tab(db, 'StaffRegistry')).filter((r) => r.StaffID).reverse().map(adminRow), roles: ROLES.map((r) => ({ code: r.code, name: r.name })), today: todayOf() };
}
async function adminLogs(db) {
  return { ok: true, logs: (await tab(db, 'StaffLog')).filter((l) => l.StaffID).slice(-200).reverse().map(logOut) };
}

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  const a = str(body && body.action);
  if (body && body.part === 'check') {                                  // server to server, for StaffParity.gs: every person's st_me answer, and the owner's two lists
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const people = {};
    for (const r of (await tab(db, 'StaffRegistry')).filter((x) => x.StaffID)) people[str(r.StaffID).trim()] = await me(db, r);
    return { ok: true, list: await adminList(db), logs: await adminLogs(db), people };
  }
  if (a === 'st_me') {
    const au = await authTab(db, 'StaffRegistry', 'StaffID', 'F:', body.id, body.code, pepper);
    if (au.error) return { ok: false, error: au.error };
    return me(db, au.row);
  }
  if (a === 'st_admin_list' || a === 'st_admin_logs') {
    const au = await authTab(db, 'Owners', 'OwnerID', 'O:', body.id, body.code, pepper);
    if (au.error) return { ok: false, error: au.error };
    return a === 'st_admin_list' ? adminList(db) : adminLogs(db);
  }
  return USE_OLD;                                                       // everything that changes data, and the card check code, stays on Apps Script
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
