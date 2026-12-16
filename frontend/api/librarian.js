'use strict';
// Vercel function: POST /api/librarian. The Librarian portal (librarian.html), read from the copy of the sheet in the new database (see portal-sync.js).
// A port of lb_state_ in Librarian.gs: every library item (hidden ones too), the levels, the subjects and the types.
// Only lb_login is answered here. Saving, showing or hiding an item, the link check, the library card check and changing the code stay on Apps Script.
// Rows added by hand in the Library tab get their ItemID from Apps Script the first time the page loads (lb_ensureIds_). While any item still has none, Apps Script answers.
// A librarian whose code was not copied (not protected) is answered by Apps Script, without counting a wrong try. Wrong tries are counted under their own key (LB:), 5 tries then 15 minutes.
// If ADMIN_LEVELS in Admin.gs changes, change LEVELS in api/admin.js too: the levels shown here come from there.
const { getDb } = require('./_lib/db');
const { lib } = require('./owner');
const { tab, authTab, key, str, iso, fmtWat, safeEq } = lib;

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const TYPES = ['PDF', 'Book', 'Link'];                                                  // LB_TYPES
const todayOf = (now) => fmtWat(now === undefined ? Date.now() : now);

function item(r) {                                                                       // lb_item_
  const type = str(r.Type).trim().toLowerCase();
  return {
    ItemID: str(r.ItemID).trim(), Title: str(r.Title), Author: str(r.Author),
    Type: type === 'link' ? 'Link' : type === 'book' ? 'Book' : 'PDF', Subject: str(r.Subject).trim(),
    Level: str(r.Level).trim() || 'All', Url: str(r.URL).trim(), Description: str(r.Description),
    Added: iso(r.Added), Active: key(r.Active) !== 'FALSE', UpdatedBy: str(r.UpdatedBy), Updated: iso(r.Updated, true)
  };
}
async function state(db, me, now) {                                                      // lb_state_
  const rows = (await tab(db, 'Library')).filter((r) => r.Title);
  if (rows.some((r) => !str(r.ItemID).trim())) return USE_OLD;                           // Apps Script gives these rows an ID
  const items = rows.map(item), subjects = {}; items.forEach((i) => { if (i.Subject) subjects[i.Subject] = 1; });
  const levels = require('./admin').LEVELS.slice();
  return { ok: true, today: todayOf(now), librarian: { LibrarianID: str(me.LibrarianID).trim(), Name: me.Name }, items, levels, subjects: Object.keys(subjects).sort(), types: TYPES };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  const now = deps.now, a = str(body && body.action);
  if (body && body.part === 'check') {                                                 // server to server, for PortalParity.gs: one librarian's page, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const me = (await tab(db, 'Librarians')).filter((r) => key(r.LibrarianID) === key(body.id))[0];
    if (!me) return { ok: false, error: 'No such librarian.' };
    return state(db, me, now);
  }
  if (a !== 'lb_login') return USE_OLD;                                                // everything that changes data stays on Apps Script
  const id = key(body.id).slice(0, 40), code = str(body.code).trim();
  if (id && code) {
    const row = (await tab(db, 'Librarians')).filter((r) => key(r.LibrarianID) === id)[0];
    if (!row || str(row.AccessCode).trim() === '') return USE_OLD;
  }
  const au = await authTab(db, 'Librarians', 'LibrarianID', 'LB:', body.id, body.code, pepper);
  if (au.error) return { ok: false, error: au.error === 'Enter your ID and access code.' ? 'Enter your Librarian ID and access code.' : au.error };
  return state(db, au.row, now);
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
