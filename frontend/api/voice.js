'use strict';
// Vercel function: POST /api/voice. Two things for the Madrasah portal, both on the new database:
//   1. Voice messages. A teacher records a correction (a Hifdh or Muraja'ah mistake is hard to explain in text) and sends it to one of THEIR OWN students; the student plays it on the dashboard.
//   2. Routine progress. A teacher sees how each of their students keeps the daily routine (ticks come from the copied Routine tab).
// Actions: voice_send, voice_sent, voice_audio (teacher: id + code of the teacher) / voice_inbox, voice_audio (student: id + code of the student) / routine_progress (teacher).
// A teacher can only send to a student whose Teacher column names them (the Admin teacher can send to anyone). No one else can send, and a student cannot reply. A student with an overdue fee gets nothing (the pay-now screen is shown instead).
// A teacher or student whose access code was not copied (not protected) is answered with useOld, without counting a wrong try.
const { getDb } = require('./_lib/db');
const { lib } = require('./owner');
const { tab, authTab, key, str, iso, dn, payStatus, fmtWat } = lib;
const todayOf = (now) => fmtWat(now === undefined ? Date.now() : now);                 // the school's day

const MAX_BYTES = 2.5 * 1024 * 1024, MAX_SECONDS = 180, MAX_PER_DAY = 10, KEEP_DAYS = 90, LIST_MAX = 40;
const USE_OLD = { ok: false, useOld: true, error: 'Please use the dashboard.' };
const split = (cell) => str(cell).split(/\s*(?:[,;/&\n]|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);
const MIMES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4', 'audio/mpeg': 'mp3' };
const REC_NOT_MADRASAH = /teenagers|building circle|\btbc\b|academy|skills school/i;
const RT_MURAAJAH = /mur[aā]+ja|revision/i;

/* what the bytes really are, whatever the sender says they are */
function sniff(b) {
  if (b.length < 12) return '';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (b.toString('latin1', 0, 4) === 'OggS') return 'ogg';
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'mp4';
  if (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  return '';
}
const mimeOf = (m) => str(m).split(';')[0].trim().toLowerCase();

async function teacherAuth(db, body, pepper) {
  const row = (await tab(db, 'Teachers')).filter((r) => key(r.TeacherID) === key(body.id).slice(0, 40))[0];
  if (row && str(row.AccessCode).trim() === '') return { useOld: true };               // an unprotected code is answered by Apps Script, without counting a wrong try
  const au = await authTab(db, 'Teachers', 'TeacherID', 'TC:', body.id, body.code, pepper);
  if (au.error) return { error: au.error === 'Enter your ID and access code.' ? 'Enter your Teacher ID and access code.' : au.error };
  return { me: au.row, admin: key(au.row.Role) === 'ADMIN' };
}
async function studentAuth(db, body, pepper, now) {
  const row = (await tab(db, 'Students')).filter((r) => key(r.StudentID) === key(body.id).slice(0, 40))[0];
  if (row && str(row.AccessCode).trim() === '') return { useOld: true };
  const au = await authTab(db, 'Students', 'StudentID', 'M:', body.id, body.code, pepper);
  if (au.error) return { error: au.error };
  if (payStatus(au.row, todayOf(now)) === 'Overdue') return { useOld: true };
  return { st: au.row };
}
const ownsFn = (me, admin) => { const names = [key(me.Name), key(me.TeacherID)]; return (s) => admin || split(s.Teacher).some((p) => names.indexOf(key(p)) >= 0); };
const noteView = (r) => ({ id: Number(r.id), from: str(r.teacher_name), at: new Date(r.created_at).toISOString(), seconds: Number(r.seconds) || 0, recId: str(r.rec_id), heard: !!r.heard_at, studentId: str(r.student_id) });

/* ---- sending ---- */
async function send(db, t, body, now) {
  const sid = key(body.studentId).slice(0, 40);
  const st = (await tab(db, 'Students')).filter((r) => key(r.StudentID) === sid && key(r.Active) !== 'FALSE')[0];
  if (!st || !ownsFn(t.me, t.admin)(st)) return { ok: false, error: 'You can send voice messages only to your own students.' };
  const mime = mimeOf(body.mime), ext = MIMES[mime];
  if (!ext) return { ok: false, error: 'That recording type is not supported.' };
  const b64 = str(body.audio).replace(/^data:[^,]*,/, '');
  if (!b64 || b64.length > Math.ceil(MAX_BYTES * 4 / 3) + 8) return { ok: false, error: 'The recording is empty or too long. Keep it under 3 minutes.' };
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length || buf.length > MAX_BYTES) return { ok: false, error: 'The recording is empty or too long. Keep it under 3 minutes.' };
  if (sniff(buf) !== ext) return { ok: false, error: 'That does not look like an audio recording.' };
  const secs = Math.max(0, Math.min(MAX_SECONDS, Math.round(Number(body.seconds) || 0)));
  if (Number(body.seconds) > MAX_SECONDS + 5) return { ok: false, error: 'Keep the recording under 3 minutes.' };
  const tid = str(t.me.TeacherID).trim(), rid = str(body.recId).trim();
  if (rid && !/^[A-Za-z0-9_-]{1,40}$/.test(rid)) return { ok: false, error: 'That recitation was not found.' };   // the copy of the sheet can be a few minutes behind, so a new recitation is not checked against it
  const today = (await db.query("select count(*)::int as n from voice_notes where teacher_id = $1 and student_id = $2 and created_at > now() - interval '24 hours'", [tid, str(st.StudentID).trim()]))[0];
  if (today.n >= MAX_PER_DAY) return { ok: false, error: 'You have sent ' + MAX_PER_DAY + ' voice messages to this student today. Please try again tomorrow.' };
  const row = (await db.query('insert into voice_notes (student_id, teacher_id, teacher_name, rec_id, seconds, mime, bytes, audio) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id, student_id, teacher_name, rec_id, seconds, created_at, heard_at',
    [str(st.StudentID).trim(), tid, str(t.me.Name).trim(), rid, secs, mime, buf.length, buf]))[0];
  try { await db.query("delete from voice_notes where created_at < now() - ($1 || ' days')::interval", [String(KEEP_DAYS)]); } catch (e) { console.error(e); }
  return { ok: true, note: noteView(row) };
}

/* ---- the routine, as a teacher sees it (Routine.gs: rt_forStudent_, for each of their students) ---- */
const rtIds = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
const rtFull = (r) => { const n = Number(r.Steps) || 0; return n > 0 && rtIds(r.Done).length >= n; };
function progress(st, rows, today) {
  const id = key(st.StudentID), byDay = {};
  rows.filter((r) => key(r.StudentID) === id && r.Date).forEach((r) => { byDay[iso(r.Date)] = r; });
  const isoOf = (n) => new Date(n * 86400000).toISOString().slice(0, 10), t0 = dn(today);
  const strip = []; for (let i = 13; i >= 0; i--) { const k = isoOf(t0 - i), r = byDay[k]; strip.push({ date: k, done: r ? rtIds(r.Done).length : 0, steps: r ? Number(r.Steps) || 0 : 0, full: !!(r && rtFull(r)) }); }
  let streak = 0, day = t0; if (!(byDay[today] && rtFull(byDay[today]))) day -= 1;
  while (byDay[isoOf(day)] && rtFull(byDay[isoOf(day)])) { streak++; day--; }
  let missed = 0;                                                                      // days in a row, ending yesterday, with nothing finished (today is still open)
  for (let d = t0 - 1; d > t0 - 15; d--) { const r = byDay[isoOf(d)]; if (r && rtFull(r)) break; missed++; }
  const fullDays = strip.filter((x) => x.full).length, started = strip.filter((x) => x.done > 0).length;
  const lvl = str(st.Level), plan = str(st.Plan);
  return { StudentID: str(st.StudentID).trim(), Name: str(st.Name), Level: lvl, Plan: plan, kind: RT_MURAAJAH.test(lvl) ? 'muraajah' : /hif[dzẓ]|tahf/i.test(lvl) ? 'hifdh' : RT_MURAAJAH.test(plan) ? 'muraajah' : 'hifdh',
    today: strip[strip.length - 1], streak, missed, fullDays14: fullDays, startedDays14: started, strip,
    flag: missed >= 3 ? 'No routine finished for ' + missed + ' days' : '' };
}
async function routineProgress(db, t, now) {
  const today = todayOf(now), owns = ownsFn(t.me, t.admin);
  const mine = (await tab(db, 'Students')).filter((r) => r.StudentID && key(r.Active) !== 'FALSE' && !REC_NOT_MADRASAH.test(str(r.Plan) + ' ' + str(r.Level)) && owns(r));
  const rows = await tab(db, 'Routine');
  const list = mine.map((s) => progress(s, rows, today)).sort((a, b) => (b.missed - a.missed) || (str(a.Name).toLowerCase() < str(b.Name).toLowerCase() ? -1 : 1));
  const stamp = (await db.query("select max(synced_at) as t from mirror_tabs where tab = 'Routine'"))[0];
  return { ok: true, today, students: list, syncedAt: stamp && stamp.t ? new Date(stamp.t).toISOString() : '' };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER, now = deps.now;
  const a = str(body && body.action);
  if (a === 'voice_send' || a === 'voice_sent' || a === 'routine_progress' || (a === 'voice_audio' && str(body.as) === 'teacher')) {
    const t = await teacherAuth(db, body, pepper);
    if (t.useOld) return USE_OLD;
    if (t.error) return { ok: false, error: t.error };
    if (a === 'voice_send') return send(db, t, body, now);
    if (a === 'routine_progress') return routineProgress(db, t, now);
    if (a === 'voice_sent') {
      const sid = key(body.studentId).slice(0, 40);
      const rows = await db.query(`select id, student_id, teacher_name, rec_id, seconds, created_at, heard_at from voice_notes where ($1::boolean or teacher_id = $2) and ($3 = '' or upper(student_id) = $3) order by id desc limit ${LIST_MAX}`, [t.admin, str(t.me.TeacherID).trim(), sid]);
      return { ok: true, notes: rows.map(noteView) };
    }
    const r = (await db.query('select id, mime, audio, teacher_id from voice_notes where id = $1', [Math.floor(Number(body.noteId)) || 0]))[0];
    if (!r || (!t.admin && str(r.teacher_id).trim() !== str(t.me.TeacherID).trim())) return { ok: false, error: 'Voice message not found.' };
    return { ok: true, mime: r.mime, audio: Buffer.from(r.audio).toString('base64') };
  }
  if (a === 'voice_inbox' || a === 'voice_audio') {
    const s = await studentAuth(db, body, pepper, now);
    if (s.useOld) return USE_OLD;
    if (s.error) return { ok: false, error: s.error };
    const sid = str(s.st.StudentID).trim();
    if (a === 'voice_inbox') {
      const rows = await db.query(`select id, student_id, teacher_name, rec_id, seconds, created_at, heard_at from voice_notes where student_id = $1 order by id desc limit ${LIST_MAX}`, [sid]);
      return { ok: true, notes: rows.map(noteView) };
    }
    const r = (await db.query('select id, mime, audio from voice_notes where id = $1 and student_id = $2', [Math.floor(Number(body.noteId)) || 0, sid]))[0];
    if (!r) return { ok: false, error: 'Voice message not found.' };
    await db.query('update voice_notes set heard_at = coalesce(heard_at, now()) where id = $1', [r.id]);
    return { ok: true, mime: r.mime, audio: Buffer.from(r.audio).toString('base64') };
  }
  return USE_OLD;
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
module.exports.sniff = sniff;
