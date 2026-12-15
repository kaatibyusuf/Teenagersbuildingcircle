'use strict';
// Vercel function: POST /api/exam. Same request shape as the Apps Script web app: { action: 'examt', op, id, code, ... }.
// Stage 2b: teacher sign-in and the exam list only (read-only). Everything else answers "not on the new backend yet", so nothing can be changed here.
const { getDb } = require('./_lib/db');
const { teacherAuth, studentAuth } = require('./_lib/auth');
const T = require('./_lib/teacher');
const O = require('./_lib/teacher_ops');
const S = require('./_lib/student_ops');
const G = require('./_lib/gradebook');
const P = require('./_lib/protect');

// Write actions stay off until EXAM_API_WRITES=1 is set in Vercel. Until the day an exam is switched over, the sheet is the master copy.
const STUDENT_WRITE = { start: 1, save: 1, submit: 1, flag: 1, snap: 1, resit: 1 };
const READ_OPS = { exam: 1, detail: 1, sitting: 1, snaps: 1 }, WRITE_OPS = { save: 1, state: 1, delete: 1, mark: 1, oral: 1 }, G_READ = { book: 1 }, G_WRITE = { gscore: 1, units: 1, grant: 1 };

/* Runs one teacher-side action for a signed-in teacher (or, from exam-admin.js, for the Owner/Dean with an Admin identity). */
async function teacherOp(db, me, body, deps) {
  deps = deps || {};
  const op = String(body.op || 'list'), writesOn = deps.writes !== undefined ? deps.writes : process.env.EXAM_API_WRITES === '1';
  try {
    if (deps.protect !== false && op !== 'list' && await P.teacherProtected(db, body)) return P.USE_OLD;
    if (op === 'list') return await T.list(db, me);
    if (READ_OPS[op]) return await O[op](db, me, body);
    if (G_READ[op]) return await G[op](db, me, body);
    if (G_WRITE[op]) return writesOn ? await G[op](db, me, body) : { ok: false, error: 'Changes are switched off on the new backend.' };
    if (WRITE_OPS[op]) return writesOn ? await O[op](db, me, body) : { ok: false, error: 'Changes are switched off on the new backend.' };
  } catch (e) { if (e && e.user) return { ok: false, error: e.message }; throw e; }
  return { ok: false, error: 'This action is not on the new backend yet.' };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER;
  if (!body || typeof body !== 'object') return { ok: false, error: 'Bad request.' };
  if (body.action === 'examt') {
    const a = await teacherAuth(db, body.id, body.code, pepper);
    if (a.error) return { ok: false, error: a.error };
    return await teacherOp(db, a.me, body, deps);
  }
  if (body.action === 'exams') {
    const a = await studentAuth(db, body.id, body.code, pepper);
    if (a.error) return { ok: false, error: a.error };
    if (deps.protect !== false && P.studentProtected(a.st)) return P.USE_OLD;
    if (S.classLocked(a.st)) return S.feeLockRefuse();
    const op = String(body.op || 'list'), writesOn = deps.writes !== undefined ? deps.writes : process.env.EXAM_API_WRITES === '1';
    try {
      if (op === 'list') return await S.list(db, a.st, writesOn);
      if (op === 'result') return await S.result(db, a.st, body, writesOn);
      if (op === 'report') return await G.report(db, a.st, body, writesOn);
      if (STUDENT_WRITE[op]) {
        if (!writesOn) return { ok: false, error: 'Changes are switched off on the new backend.' };
        return await (op === 'start' ? S.start(db, a.st, body) : op === 'save' || op === 'submit' ? S.save(db, a.st, body, op === 'submit') : S[op](db, a.st, body));
      }
    } catch (e) { if (e && e.user) return { ok: false, error: e.message }; throw e; }
    return { ok: false, error: 'This action is not on the new backend yet.' };
  }
  return { ok: false, error: 'This action is not on the new backend yet.' };
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  const origin = String((req.headers && req.headers.origin) || '');                  // lets the school's own pages (and localhost, for testing) read the answer
  if (/^https:\/\/(www\.)?himaayahschools\.com$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  try {
    let body = req.body; if (typeof body === 'string') body = JSON.parse(body || '{}');
    res.statusCode = 200; res.end(JSON.stringify(await handle(body)));
  } catch (e) { console.error(e); res.statusCode = 200; res.end(JSON.stringify({ ok: false, error: 'Something went wrong. Please try again.' })); }
};
module.exports.handle = handle;
module.exports.teacherOp = teacherOp;
