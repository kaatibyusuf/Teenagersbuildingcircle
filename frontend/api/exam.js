'use strict';
// Vercel function: POST /api/exam. Same request shape as the Apps Script web app: { action: 'examt', op, id, code, ... }.
// Stage 2b: teacher sign-in and the exam list only (read-only). Everything else answers "not on the new backend yet", so nothing can be changed here.
const { getDb } = require('./_lib/db');
const { teacherAuth } = require('./_lib/auth');
const T = require('./_lib/teacher');
const O = require('./_lib/teacher_ops');

// Write actions stay off until EXAM_API_WRITES=1 is set in Vercel. Until the day an exam is switched over, the sheet is the master copy.
const READ_OPS = { exam: 1, detail: 1, sitting: 1 }, WRITE_OPS = { save: 1, state: 1, delete: 1, mark: 1, oral: 1 };

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  if (!body || typeof body !== 'object') return { ok: false, error: 'Bad request.' };
  if (body.action === 'examt') {
    const a = await teacherAuth(db, body.id, body.code, pepper);
    if (a.error) return { ok: false, error: a.error };
    const op = String(body.op || 'list'), writesOn = deps.writes !== undefined ? deps.writes : process.env.EXAM_API_WRITES === '1';
    try {
      if (op === 'list') return await T.list(db, a.me);
      if (READ_OPS[op]) return await O[op](db, a.me, body);
      if (WRITE_OPS[op]) return writesOn ? await O[op](db, a.me, body) : { ok: false, error: 'Changes are switched off on the new backend.' };
    } catch (e) { if (e && e.user) return { ok: false, error: e.message }; throw e; }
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
