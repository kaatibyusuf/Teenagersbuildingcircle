'use strict';
// Vercel function: POST /api/portal-sync. Receives copies of chosen sheet tabs from Apps Script (PortalSync.gs).
// Needs the secret EXAM_SYNC_SECRET (the same one the exam sync uses). Bank details are never stored: those columns are dropped here even if they are sent.
// Access codes are kept only for the Owners, Deans, StaffRegistry, Students, AcademyStudents, AcademyTutors, AcademyAdmins, Admins, Parents, Teachers, Librarians, SkillsStudents, SkillsTutors and SkillsAdmins tabs, and only in their protected form (h1$...).
const crypto = require('crypto');
const { getDb } = require('./_lib/db');

const TABS = ['Students', 'Announcements', 'AcademyStudents', 'SkillsStudents', 'Payments', 'AcademyPayments', 'SkillsPayments', 'Enrolments', 'Referrers', 'Referral earnings',
  'Waitlist', 'Subscribers', 'Newsletter', 'Card payments', 'WhatsApp enquiries', 'Owners', 'Deans', 'StaffRegistry', 'StaffLog',
  'Hifdh', 'Murajaah', 'Results', 'Materials', 'Assignments', 'Submissions', 'Library',
  'AcademyTutors', 'AcademyAdmins', 'Admins', 'Teachers', 'AcademyMocks', 'AcademyReading', 'AcademyAnnouncements', 'AcademyAttendance', 'AcademyTasks', 'AcademyTaskSubmissions', 'AcademyTests',
  'AcademyAttempts', 'AcademyGroups', 'AcademyFamilies', 'AcademyFamilyPosts', 'AcademySessions', 'Parents', 'Attendance', 'Timetable', 'Routine', 'Recordings', 'Pillars', 'TBCSessions', 'Librarians',
  'SkillsTutors', 'SkillsAdmins', 'SkillsProjects', 'SkillsSubmissions', 'SkillsAttendance', 'SkillsAnnouncements', 'SkillsCurriculum'];
const SIGN_IN_TABS = ['Owners', 'Deans', 'StaffRegistry', 'Students', 'AcademyStudents', 'AcademyTutors', 'AcademyAdmins', 'Admins', 'Parents', 'Teachers', 'Librarians', 'SkillsStudents', 'SkillsTutors', 'SkillsAdmins'];                                    // the only tabs whose (protected) access codes are kept, for signing in on the new backend
const DEAN_DROP = /^(Email|Telegram)$/i;                                   // the Dean panel does not need these
const TAB_DROP = { Deans: DEAN_DROP, AcademyAdmins: /^Email$/i, Admins: /^Email$/i, Teachers: /^Email$/i, Parents: /^(Email|WhatsApp)$/i, Recordings: /^(FileID|Mime)$/i, AcademyAttempts: /^Answers$/i, SkillsTutors: /^(Email|WhatsApp)$/i, SkillsAdmins: /^Email$/i };   // columns a tab never sends: contacts the portals do not show (the admin's own email; mentor and student contacts are copied because the admin forms show them); a student's answers
const BANK = /^(BankName|AccountNumber|AccountName|Account Details)$/i;
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };

function clean(tab, row) {
  const o = {};
  Object.keys(row || {}).forEach((k) => {
    if (BANK.test(k)) return;
    if (TAB_DROP[tab] && TAB_DROP[tab].test(k)) return;
    if (/^AccessCode$/i.test(k)) { if (SIGN_IN_TABS.indexOf(tab) >= 0 && /^h1\$/.test(String(row[k]))) o[k] = row[k]; return; }
    o[k] = row[k];
  });
  return o;
}

async function handleSync(body, deps) {
  deps = deps || {};
  const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
  if (!secret || String(secret).length < 24) return { ok: false, error: 'Sync is not set up (EXAM_SYNC_SECRET is missing or too short).' };
  if (!safeEq(body && body.secret, secret)) return { ok: false, error: 'Not allowed.' };
  const writesOn = deps.writes !== undefined ? deps.writes : process.env.PORTAL_WRITES === '1';
  if (writesOn) return { ok: false, stop: true, error: 'Sync is off: the new backend is the master copy now.' };
  const db = deps.db || getDb(), tab = String(body.tab || '');
  if (TABS.indexOf(tab) < 0) return { ok: false, error: 'That tab is not copied.' };
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length > 20000) return { ok: false, error: 'Too many rows.' };
  const data = rows.filter((r) => r && Number(r._row) >= 2).map((r) => Object.assign(clean(tab, r), { _row: Math.round(Number(r._row)) }));
  const tx = (fn) => (db.tx ? db.tx(fn) : fn(db));
  await tx(async (d) => {
    await d.query('delete from sheet_mirror where tab = $1', [tab]);
    if (data.length) await d.query('insert into sheet_mirror (tab, row_no, data) select $1, (v->>\'_row\')::int, v from jsonb_array_elements($2::jsonb) as t(v)', [tab, JSON.stringify(data)]);
    await d.query(`insert into mirror_tabs (tab, rows, hash, synced_at) values ($1, $2, $3, now())
      on conflict (tab) do update set rows = $2, hash = $3, synced_at = now()`, [tab, data.length, String(body.hash || '')]);
  });
  return { ok: true, tab, rows: data.length };
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  try {
    let body = req.body; if (typeof body === 'string') body = JSON.parse(body || '{}');
    res.statusCode = 200; res.end(JSON.stringify(await handleSync(body || {})));
  } catch (e) { console.error(e); res.statusCode = 200; res.end(JSON.stringify({ ok: false, error: 'The sync failed.' })); }
};
module.exports.handleSync = handleSync;
module.exports.TABS = TABS;
