'use strict';
// Vercel function: POST /api/exam. Same request shape as the Apps Script web app: { action: 'examt', op, id, code, ... }.
// Stage 2b: teacher sign-in and the exam list only (read-only). Everything else answers "not on the new backend yet", so nothing can be changed here.
const { getDb } = require('./_lib/db');
const { teacherAuth } = require('./_lib/auth');
const T = require('./_lib/teacher');

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  if (!body || typeof body !== 'object') return { ok: false, error: 'Bad request.' };
  if (body.action === 'examt') {
    const a = await teacherAuth(db, body.id, body.code, pepper);
    if (a.error) return { ok: false, error: a.error };
    if (String(body.op || 'list') === 'list') return T.list(db, a.me);
    return { ok: false, error: 'This action is not on the new backend yet.' };
  }
  return { ok: false, error: 'This action is not on the new backend yet.' };
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  try {
    let body = req.body; if (typeof body === 'string') body = JSON.parse(body || '{}');
    res.statusCode = 200; res.end(JSON.stringify(await handle(body)));
  } catch (e) { console.error(e); res.statusCode = 200; res.end(JSON.stringify({ ok: false, error: 'Something went wrong. Please try again.' })); }
};
module.exports.handle = handle;
