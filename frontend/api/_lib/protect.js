'use strict';
// Levels and exams that always stay on Apps Script (Rābiʿah Ibtidāʾiyyah and its Shahaadah exam, which has its own open-sitting rules).
// The new backend answers { useOld: true } for them, and the page then asks Apps Script instead.
const K = require('./core'), C = require('./config');
const hit = (v) => String(v == null ? '' : v).split(/[,;|]/).some((l) => C.EX_PROTECTED_LEVELS.indexOf(K.levelKey(l)) >= 0);
const USE_OLD = { ok: false, useOld: true, error: 'This part is still on the main system.' };

async function studentLevel(db, id) {
  const r = (await db.query('select level from students where upper(btrim(student_id)) = upper(btrim($1))', [String(id == null ? '' : id)]))[0];
  return r ? r.level : '';
}
/* true when a teacher request touches a protected exam, level or student */
async function teacherProtected(db, p) {
  if (p.examId && hit(((await db.query('select level from exams where upper(exam_id) = upper($1)', [String(p.examId).trim()]))[0] || {}).level)) return true;
  if (p.exam && typeof p.exam === 'object') {
    if (hit(p.exam.Level)) return true;
    if (p.exam.ExamID && hit(((await db.query('select level from exams where upper(exam_id) = upper($1)', [String(p.exam.ExamID).trim()]))[0] || {}).level)) return true;
  }
  if (p.level && hit(p.level)) return true;
  if (p.studentId && hit(await studentLevel(db, p.studentId))) return true;
  return false;
}
const studentProtected = (st) => hit(st && st.Level);
module.exports = { hit, USE_OLD, teacherProtected, studentProtected };
