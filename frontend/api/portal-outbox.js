'use strict';
// Vercel function: POST /api/portal-outbox. Sends the saved-but-not-yet-sent writes (assignment submissions) to the sheet, and lists what is still waiting.
// Header x-replay-secret = APPS_SCRIPT_SECRET (the same value as CARD_SECRET in Apps Script). Run it from your own PowerShell window.
const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const { flush, pending } = require('./_lib/outbox');
const same = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  const secret = process.env.APPS_SCRIPT_SECRET || '';
  if (!secret || !same(req.headers['x-replay-secret'] || '', secret)) { res.statusCode = 403; return res.end(JSON.stringify({ ok: false, error: 'Not allowed.' })); }
  try {
    const db = getDb(), sent = await flush(db, {}, 50);
    res.statusCode = 200; res.end(JSON.stringify({ ok: true, flush: sent, stillWaiting: await pending(db) }));
  } catch (e) { console.error(e); res.statusCode = 500; res.end(JSON.stringify({ ok: false, error: 'Could not read the queue.' })); }
};
