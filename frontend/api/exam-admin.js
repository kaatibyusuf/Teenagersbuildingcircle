'use strict';
// Vercel function: POST /api/exam-admin. For Apps Script only, not for browsers. Apps Script has already signed the Owner, Dean or a staff member in,
// and calls this with the shared secret (EXAM_SYNC_SECRET) to read from, or change, the new exam database.
// Parts: report (a student's term report), resits (the Owner's list), resit-decide, op (any teacher action as an Admin, used by the Owner/Dean exam panel).
const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const K = require('./_lib/core');
const G = require('./_lib/gradebook');
const O = require('./_lib/teacher_ops');
const P = require('./_lib/protect');
const { teacherOp } = require('./exam');

const str = (v) => String(v == null ? '' : v);
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const adminMe = (b) => ({ TeacherID: str(b.id || b.by).trim(), Name: str(b.by || b.id).trim(), Role: 'Admin' });
const U = (m) => Object.assign(new Error(m), { user: true });

async function studentRow(db, id) {
  const r = (await db.query('select * from students where upper(btrim(student_id)) = upper(btrim($1))', [str(id)]))[0];
  return r ? { StudentID: r.student_id, Name: r.name, Level: r.level, PaymentStatus: r.payment_status, NextDue: '' } : null;
}

/* Port of ex_resitList_: the Owner's list of resit requests, newest first. */
async function resits(db) {
  const rows = await db.query(`select r.*, e.title, e.subject, e.state, e.level as elevel, s.name as sname, s.level as slevel
    from exam_resits r left join exams e on e.exam_id = r.exam_id left join students s on upper(btrim(s.student_id)) = upper(btrim(r.student_id)) order by r.requested_at desc`);
  const list = rows.filter((r) => !P.hit(r.slevel) && !P.hit(r.elevel)).map((r) => ({
    ExamID: str(r.exam_id), Exam: str(r.title), Subject: str(r.subject), StudentID: str(r.student_id), Name: str(r.sname || r.student_id), Level: str(r.slevel),
    Reason: str(r.reason), At: r.requested_at ? K.fmtS(new Date(r.requested_at).getTime()) : '', Status: str(r.status || 'Pending'), DecidedBy: str(r.decided_by), Live: K.state({ State: r.state }) === 'Live' }));
  list.sort((a, b) => (a.At < b.At ? 1 : a.At > b.At ? -1 : 0));
  return { ok: true, list, pending: list.filter((x) => x.Status === 'Pending').length };
}

/* Port of ex_resitDecide_. */
async function resitDecide(db, b) {
  const me = adminMe(b), eid = str(b.examId).trim(), sid = str(b.studentId).trim();
  const st = await studentRow(db, sid);
  if (st && P.hit(st.Level)) return P.USE_OLD;
  const run = async (d) => {
    const r = (await d.query('select * from exam_resits where upper(exam_id) = upper($1) and upper(btrim(student_id)) = upper($2) for update', [eid, sid]))[0];
    if (!r) throw U('That request was not found.');
    if (str(r.status || 'Pending') !== 'Pending') throw U('This request has already been answered.');
    const by = str(me.Name || me.TeacherID), at = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
    if (str(b.decision) === 'decline') {
      await d.query("update exam_resits set status = 'Declined', decided_by = $3, decided_at = $4::timestamptz where exam_id = $1 and student_id = $2", [r.exam_id, r.student_id, by, at]);
      return { ok: true, message: 'Request declined.' };
    }
    const g = await G.grant(d, me, { examId: eid, studentId: sid, minutes: b.minutes, hours: b.hours });
    await d.query("update exam_sittings set strikes = 0, auto_submit = false, device = '' where exam_id = $1 and upper(student_id) = upper($2) and auto_submit = true", [r.exam_id, sid]);
    await d.query("update exam_resits set status = 'Approved', decided_by = $3, decided_at = $4::timestamptz where exam_id = $1 and student_id = $2", [r.exam_id, r.student_id, by, at]);
    return { ok: true, message: 'Resit approved. The student has ' + g.minutes + ' minutes once they press Start.' };
  };
  return db.tx ? db.tx(run) : run(db);
}

async function handleAdmin(body, deps) {
  deps = deps || {};
  const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
  if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up (EXAM_SYNC_SECRET is missing or too short).' };
  if (!body || !safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
  const db = deps.db || getDb(), writesOn = deps.writes !== undefined ? deps.writes : process.env.EXAM_API_WRITES === '1', part = str(body.part);
  try {
    if (part === 'report') {
      const st = await studentRow(db, body.studentId);
      if (!st) return { ok: false, error: 'No such student.' };
      if (P.studentProtected(st)) return P.USE_OLD;
      return await G.report(db, st, { term: body.term }, writesOn);
    }
    if (part === 'resits') return await resits(db);
    if (part === 'resit-decide') return writesOn ? await resitDecide(db, body) : { ok: false, error: 'Changes are switched off on the new backend.' };
    if (part === 'op') return await teacherOp(db, adminMe(body), Object.assign({}, body.args || {}, { op: body.op }), Object.assign({}, deps, { writes: writesOn }));
  } catch (e) { if (e && e.user) return { ok: false, error: e.message }; throw e; }
  return { ok: false, error: 'Unknown part.' };
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  try {
    let body = req.body; if (typeof body === 'string') body = JSON.parse(body || '{}');
    res.statusCode = 200; res.end(JSON.stringify(await handleAdmin(body)));
  } catch (e) { console.error(e); res.statusCode = 200; res.end(JSON.stringify({ ok: false, error: 'Something went wrong.' })); }
};
module.exports.handleAdmin = handleAdmin;
