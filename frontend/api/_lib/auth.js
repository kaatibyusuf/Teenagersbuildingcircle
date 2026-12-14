'use strict';
const C = require('./config');
const { codeOk } = require('./codes');
const key = (v) => String(v == null ? '' : v).trim().toUpperCase();

/* Port of tchAuth_ (Teacher.gs). Returns { me } or { error }. Wrong codes are counted: 5 wrong in 15 minutes locks that ID for 15 minutes. */
async function teacherAuth(db, id, code, pepper) {
  id = key(id).slice(0, 40); code = String(code || '').trim();
  if (!id || !code) return { error: 'Enter your Teacher ID and access code.' };
  const lk = 'T:' + id;
  const a = (await db.query('select fails, updated_at, locked_until from login_attempts where key = $1', [lk]))[0];
  if (a && a.locked_until && new Date(a.locked_until).getTime() > Date.now()) return { error: 'Too many attempts. Please try again in 15 minutes.' };
  const t = (await db.query('select teacher_id, name, access_code, email, role, active from teachers where teacher_id = $1', [id]))[0];
  const ok = !!t && t.active !== false && String(t.access_code).trim() !== '' && codeOk(t.access_code, code, pepper);
  if (!ok) {
    const stale = !a || Date.now() - new Date(a.updated_at).getTime() > C.LOCKOUT_SECONDS * 1000;
    const n = (stale ? 0 : Number(a.fails) || 0) + 1, lock = n >= C.LOCKOUT_TRIES;
    await db.query(`insert into login_attempts (key, fails, updated_at, locked_until) values ($1, $2, now(), $3)
      on conflict (key) do update set fails = $2, updated_at = now(), locked_until = $3`, [lk, lock ? 0 : n, lock ? new Date(Date.now() + C.LOCKOUT_SECONDS * 1000).toISOString() : null]);
    return { error: 'Wrong ID or access code.' };
  }
  if (a) await db.query('delete from login_attempts where key = $1', [lk]);
  return { me: { TeacherID: t.teacher_id, Name: t.name, Role: t.role, Email: t.email } };
}
module.exports = { teacherAuth };
