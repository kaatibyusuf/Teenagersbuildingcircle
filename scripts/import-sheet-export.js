'use strict';
// One-off: loads a fresh Google Sheet export (.xlsx) into Supabase while Google is down. Dry run by default; add --apply to write.
//   npm install --no-save --prefix frontend xlsx
//   $env:NODE_PATH = "$PWD\frontend\node_modules"; $env:DATABASE_URL = Read-Host "Paste DATABASE_URL"
//   node scripts/import-sheet-export.js "C:\path\Export.xlsx"           (dry run)
//   node scripts/import-sheet-export.js "C:\path\Export.xlsx" --apply
// Parts (default all):  --only=mirror,identity,payments,mock
//  mirror    the copy of the sheet the dashboards read (same rules as the old sync: bank details never, access codes only if protected, h1$...)
//  identity  the students and teachers tables the exam side reads
//  payments  card fee payments the sheet does not have yet are put on the records again; the ones it has are marked as already in the sheet
//  mock      the old UTME mock registrants, weeks, questions, attempts and leaderboard go into the pmock_ tables
// The export holds access codes and bank details. Keep it out of git, email and chat.

const crypto = require('node:crypto');
const WAT = '+01:00';
const TABS = ['Students', 'Announcements', 'AcademyStudents', 'SkillsStudents', 'Payments', 'AcademyPayments', 'SkillsPayments', 'Enrolments', 'Referrers', 'Referral earnings',
  'Waitlist', 'Subscribers', 'Newsletter', 'Card payments', 'WhatsApp enquiries', 'Owners', 'Deans', 'StaffRegistry', 'StaffLog',
  'Hifdh', 'Murajaah', 'Results', 'Materials', 'Assignments', 'Submissions', 'Library',
  'AcademyTutors', 'AcademyAdmins', 'Admins', 'Teachers', 'AcademyMocks', 'AcademyReading', 'AcademyAnnouncements', 'AcademyAttendance', 'AcademyTasks', 'AcademyTaskSubmissions', 'AcademyTests',
  'AcademyAttempts', 'AcademyGroups', 'AcademyFamilies', 'AcademyFamilyPosts', 'AcademySessions', 'Parents', 'Attendance', 'Timetable', 'Routine', 'Recordings', 'Pillars', 'TBCSessions', 'Librarians',
  'SkillsTutors', 'SkillsAdmins', 'SkillsProjects', 'SkillsSubmissions', 'SkillsAttendance', 'SkillsAnnouncements', 'SkillsCurriculum'];
const SIGN_IN_TABS = ['Owners', 'Deans', 'StaffRegistry', 'Students', 'AcademyStudents', 'AcademyTutors', 'AcademyAdmins', 'Admins', 'Parents', 'Teachers', 'Librarians', 'SkillsStudents', 'SkillsTutors', 'SkillsAdmins'];
const TAB_DROP = { Deans: /^(Email|Telegram)$/i, AcademyAdmins: /^Email$/i, Admins: /^Email$/i, Teachers: /^Email$/i, Parents: /^(Email|WhatsApp)$/i, Recordings: /^(FileID|Mime)$/i, AcademyAttempts: /^Answers$/i, SkillsTutors: /^(Email|WhatsApp)$/i, SkillsAdmins: /^Email$/i };
const BANK = /^(BankName|AccountNumber|AccountName|Account Details)$/i;
const str = (v) => (v == null ? '' : String(v)).trim();
const pad = (n, w) => String(n).padStart(w || 2, '0');

/* ---------- reading the workbook ---------- */
function readWorkbook(file) {
  const XLSX = require('xlsx');
  const wb = XLSX.readFile(file, { cellDates: false, cellNF: true, cellText: false });
  const cell = (c) => {
    if (!c || c.v === undefined || c.v === null) return '';
    if (c.t === 'e') return '';
    if (c.t === 'n' && c.z && XLSX.SSF.is_date(c.z)) {
      const p = XLSX.SSF.parse_date_code(c.v); if (!p) return c.v;
      let S = Math.round(p.S || 0), M = p.M, H = p.H; if (S === 60) { S = 0; M++; } if (M === 60) { M = 0; H++; }
      return p.y + '-' + pad(p.m) + '-' + pad(p.d) + 'T' + pad(H) + ':' + pad(M) + ':' + pad(S);       // the same form the old sync sent for a date cell
    }
    return c.v;
  };
  const tabs = {};
  wb.SheetNames.forEach((name) => {
    const ws = wb.Sheets[name]; if (!ws || !ws['!ref']) { tabs[name] = { head: [], rows: [] }; return; }
    const R = XLSX.utils.decode_range(ws['!ref']), head = [];
    for (let c = R.s.c; c <= R.e.c; c++) head.push(str(cell(ws[XLSX.utils.encode_cell({ r: R.s.r, c })])));
    const rows = [];
    for (let r = R.s.r + 1; r <= R.e.r; r++) {
      const o = { _row: r + 1 }; let any = false;
      for (let c = R.s.c; c <= R.e.c; c++) {
        const h = head[c - R.s.c]; if (!h) continue;
        const v = cell(ws[XLSX.utils.encode_cell({ r, c })]);
        if (v !== '' && v != null) any = true; o[h] = v;
      }
      if (any) rows.push(o);
    }
    tabs[name] = { head, rows };
  });
  return tabs;
}

/* ---------- mirror ---------- */
function clean(tab, row) {
  const o = {};
  Object.keys(row).forEach((k) => {
    if (BANK.test(k)) return;
    if (TAB_DROP[tab] && TAB_DROP[tab].test(k)) return;
    if (/^AccessCode$/i.test(k)) { if (SIGN_IN_TABS.indexOf(tab) >= 0 && /^h1\$/.test(String(row[k]))) o[k] = row[k]; return; }
    o[k] = row[k];
  });
  return o;
}
async function refreshMirror(db, tabs, apply) {
  const out = [];
  for (const tab of TABS) {
    if (!tabs[tab]) { out.push({ tab, was: '-', now: 'not in export, left as is' }); continue; }
    const key = tabs[tab].head[0];
    const old = await db.query('select row_no, data from sheet_mirror where tab = $1', [tab]);
    const oldCodes = {};
    old.forEach((r) => { const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; if (d && d.AccessCode && d[key] != null) oldCodes[str(d[key])] = d.AccessCode; });
    let kept = 0;
    const rows = tabs[tab].rows.map((r) => {
      const o = clean(tab, r);
      if (SIGN_IN_TABS.indexOf(tab) >= 0 && !o.AccessCode && oldCodes[str(r[key])]) { o.AccessCode = oldCodes[str(r[key])]; kept++; }   // a protected code already in Supabase stays
      return o;
    });
    out.push({ tab, was: old.length, now: rows.length, codesKept: kept || '' });
    if (!apply) continue;
    const text = JSON.stringify(rows), hash = crypto.createHash('md5').update(text).digest('hex');
    await db.tx(async (d) => {
      await d.query('delete from sheet_mirror where tab = $1', [tab]);
      if (rows.length) await d.query("insert into sheet_mirror (tab, row_no, data) select $1, (v->>'_row')::int, v from jsonb_array_elements($2::jsonb) as t(v)", [tab, text]);
      await d.query(`insert into mirror_tabs (tab, rows, hash, synced_at) values ($1, $2, $3, now()) on conflict (tab) do update set rows = $2, hash = $3, synced_at = now()`, [tab, rows.length, 'export:' + hash]);
    });
  }
  return out;
}

/* ---------- identity tables ---------- */
const truthy = (v) => !/^(false|no|0|inactive)$/i.test(str(v)) ;
const dateOnly = (v) => { const s = str(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
const protectedCode = (v) => (/^h1\$/.test(str(v)) ? str(v) : '');
async function syncIdentity(db, apply) {
  const get = async (tab) => (await db.query('select data from sheet_mirror where tab = $1 order by row_no', [tab])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  const st = await get('Students'), te = await get('Teachers');
  if (apply) {
    for (const s of st) {
      if (!str(s.StudentID)) continue;
      await db.query(`insert into students (student_id, name, level, teacher, active, access_code, payment_status, next_due, synced_at)
        values ($1, $2, $3, $4, $5, $6, $7, $8::date, now())
        on conflict (student_id) do update set name = $2, level = $3, teacher = $4, active = $5, access_code = case when $6 <> '' then $6 else students.access_code end, payment_status = $7, next_due = $8::date, synced_at = now()`,
      [str(s.StudentID), str(s.Name), str(s.Level), str(s.Teacher), truthy(s.Active), protectedCode(s.AccessCode), str(s.PaymentStatus), dateOnly(s.NextDue)]);
    }
    for (const t of te) {
      if (!str(t.TeacherID)) continue;
      await db.query(`insert into teachers (teacher_id, name, access_code, email, role, active, synced_at) values ($1, $2, $3, '', $4, $5, now())
        on conflict (teacher_id) do update set name = $2, access_code = case when $3 <> '' then $3 else teachers.access_code end, role = $4, active = $5, synced_at = now()`,
      [str(t.TeacherID), str(t.Name), protectedCode(t.AccessCode), str(t.Role) || 'Teacher', truthy(t.Active)]);
    }
  }
  return [{ students: st.length, teachers: te.length }];
}

/* ---------- card fee payments ---------- */
const watDate = (ms) => new Date(ms + 3600000).toISOString().slice(0, 10);
async function reconcilePayments(db, tabs, apply) {
  const fees = require('../frontend/api/_lib/fees');
  const ev = await db.query("select event_id, record, applied_at, forwarded_at, received_at from card_events where (kind = 'fee' or ref ilike 'FEE-%') order by received_at, event_id", []);
  const sheetPays = [].concat((tabs.Payments || { rows: [] }).rows, (tabs.AcademyPayments || { rows: [] }).rows, (tabs.SkillsPayments || { rows: [] }).rows);
  const out = [];
  for (const e of ev) {
    const rec = typeof e.record === 'string' ? JSON.parse(e.record) : e.record, id = str(rec.studentId).toUpperCase();
    const ms = Date.parse(rec.paidAt || e.received_at), day = watDate(ms), amt = Number(rec.amount);
    if (!/^(SUCCEEDED|ACCEPTED|OVERPAID)$/i.test(str(rec.status))) continue;
    const inSheet = sheetPays.some((p) => str(p.StudentID).toUpperCase() === id && str(p.Date).slice(0, 10) === day && (Number(p.Amount) === amt || str(p.Reference).toUpperCase().indexOf(str(rec.ref).toUpperCase()) === 0) && !/^(failed|cancel)/i.test(str(p.Status)));
    out.push({ student: id, paid: day, amount: amt, sheetHasIt: inSheet });
    if (!apply) continue;
    if (inSheet) {
      await db.query("update card_events set forwarded_at = coalesce(forwarded_at, now()), forward_result = case when forwarded_at is null then 'In the sheet already (checked against the export)' else forward_result end where event_id = $1", [e.event_id]);
    } else {
      await db.query("update card_events set forwarded_at = null, forward_result = 'Not in the sheet: send with the replay when Google is back', applied_at = null, apply_result = '' where event_id = $1", [e.event_id]);
      const r = await fees.applyFee(db, e.event_id, ms);
      out[out.length - 1].result = r.result;
    }
  }
  return out;
}

/* ---------- the UTME mock ---------- */
const digits = (v) => (typeof v === 'number' ? String(Math.round(v)) : str(v).replace(/\D/g, ''));
const ts = (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(str(v)) ? str(v) + WAT : null);
const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
async function importMock(db, tabs, apply) {
  const T = (n) => (tabs[n] || { rows: [] }).rows;
  const out = { people: { in: 0, added: 0, skipped: 0 }, weeks: { in: 0, added: 0 }, questions: 0, attempts: { in: 0, added: 0, skipped: 0 }, top: { in: 0, added: 0 } };
  const people = T('PublicMockPeople').filter((r) => /^PM\d+$/.test(str(r.PID)));
  out.people.in = people.length;
  const belongs = new Set();
  for (const p of people) {
    const phone = digits(p.Phone), email = str(p.Email).toLowerCase();
    if (!apply) { const x = await db.query('select pid, phone from pmock_people where pid = $1 or phone = $2 or lower(email) = $3', [str(p.PID), phone, email]); if (x.length) out.people.skipped++; else out.people.added++; if (!x.length || (x[0].pid === str(p.PID) && x[0].phone === phone)) belongs.add(str(p.PID)); continue; }
    const r = await db.query(`insert into pmock_people (pid, name, phone, email, token, show_name, created_at, last_seen) values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()), $8::timestamptz)
      on conflict do nothing returning pid`, [str(p.PID), str(p.Name), phone, email, str(p.Token), str(p.ShowName) === 'FULL' ? 'FULL' : 'SHORT', ts(p.Created), ts(p.LastSeen)]);
    if (r.length) out.people.added++; else out.people.skipped++;
    const own = await db.query('select 1 from pmock_people where pid = $1 and phone = $2', [str(p.PID), phone]); if (own.length) belongs.add(str(p.PID));   // the same person already there counts too
  }
  // weeks and their frozen questions: only weekends Supabase has not built itself
  const wk = {}; T('PublicMockWeeks').forEach((w) => { const k = str(w.Weekend).slice(0, 10); if (k && (!wk[k] || str(w.Built) < wk[k])) wk[k] = str(w.Built); });
  const qsBy = {}; T('PublicMockQs').forEach((q) => { const k = str(q.Weekend).slice(0, 10); (qsBy[k] = qsBy[k] || []).push(q); });
  out.weeks.in = Object.keys(wk).length;
  for (const k of Object.keys(wk).sort()) {
    const have = (await db.query('select 1 from pmock_weeks where weekend = $1', [k])).length;
    if (have) continue;
    out.weeks.added++; out.questions += (qsBy[k] || []).length;
    if (!apply) continue;
    await db.tx(async (d) => {
      await d.query('insert into pmock_weeks (weekend, built_at) values ($1, coalesce($2::timestamptz, now())) on conflict do nothing', [k, ts(wk[k])]);
      const ord = {};
      for (const q of qsBy[k] || []) {
        const s = str(q.Subject); ord[s] = ord[s] == null ? 0 : ord[s] + 1;
        await d.query(`insert into pmock_qs (weekend, subject, ord, bank_id, passage, question, right_opt, wrong1, wrong2, wrong3, explanation) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict do nothing`,
          [k, s, ord[s], str(q.BankID), str(q.Passage), str(q.Question), str(q.Right), str(q.Wrong1), str(q.Wrong2), str(q.Wrong3), str(q.Explanation)]);
      }
    });
  }
  // attempts and the leaderboard
  const atts = T('PublicMockAttempts'); out.attempts.in = atts.length;
  for (const a of atts) {
    const pid = str(a.PID), k = str(a.Weekend).slice(0, 10);
    if (!belongs.has(pid) || !k) { out.attempts.skipped++; continue; }
    let ans = {}; try { ans = typeof a.Answers === 'string' && a.Answers ? JSON.parse(a.Answers) : {}; } catch (e) { ans = {}; }
    if (!apply) { out.attempts.added++; continue; }
    const r = await db.query(`insert into pmock_attempts (weekend, pid, combo, started_ms, deadline_ms, answers, switches, submitted_at, how, s1, s2, s3, s4, total)
      values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8::timestamptz,$9,$10,$11,$12,$13,$14) on conflict do nothing returning pid`,
      [k, pid, str(a.Combo), Math.round(Number(a.Started) || 0), Math.round(Number(a.Deadline) || 0), JSON.stringify(ans), Math.round(Number(a.Switches) || 0), ts(a.Submitted), str(a.How), num(a.S1), num(a.S2), num(a.S3), num(a.S4), num(a.Total)]);
    if (r.length) out.attempts.added++; else out.attempts.skipped++;
  }
  const top = T('PublicMockTop').filter((r) => /^PM\d+$/.test(str(r.PID))); out.top.in = top.length;
  for (const t of top) {
    if (!apply) { out.top.added++; continue; }
    const r = await db.query(`insert into pmock_top (weekend, rank, pid, name, phone, email, combo, total, shown, recorded) values ($1,$2,$3,$4,$5,$6,$7,$8,$9, coalesce($10::timestamptz, now())) on conflict do nothing returning pid`,
      [str(t.Weekend).slice(0, 10), Math.round(Number(t.Rank) || 0), str(t.PID), str(t.Name), digits(t.Phone), str(t.Email).toLowerCase(), str(t.Combo), num(t.Total) || 0, str(t.Shown), ts(t.Recorded)]);
    if (r.length) out.top.added++;
  }
  if (apply && people.length) {
    const max = Math.max.apply(null, people.map((p) => Number(str(p.PID).slice(2))));
    await db.query("select setval('pmock_pid_seq', greatest($1::bigint, (select case when is_called then last_value else 0 end from pmock_pid_seq)))", [max]);   // new registrations carry on after the old numbers
  }
  return [out];
}

async function run(db, tabs, parts, apply) {
  const res = {};
  if (parts.includes('mirror')) res.mirror = await refreshMirror(db, tabs, apply);
  if (parts.includes('identity')) res.identity = await syncIdentity(db, apply);
  if (parts.includes('payments')) res.payments = await reconcilePayments(db, tabs, apply);
  if (parts.includes('mock')) res.mock = await importMock(db, tabs, apply);
  return res;
}

module.exports = { readWorkbook, clean, refreshMirror, syncIdentity, reconcilePayments, importMock, run };

if (require.main === module) {
  const file = process.argv[2], apply = process.argv.includes('--apply');
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);
  const parts = only ? only.split(',') : ['mirror', 'identity', 'payments', 'mock'];
  if (!file) { console.error('Usage: node scripts/import-sheet-export.js "path\\Export.xlsx" [--apply] [--only=mirror,identity,payments,mock]'); process.exit(1); }
  if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL in this PowerShell window first.'); process.exit(1); }
  if (process.env.PORTAL_WRITES === '1') { console.error('PORTAL_WRITES is on here. Stop: the new backend is the master copy.'); process.exit(1); }
  const db = require('../frontend/api/_lib/db').getDb();
  run(db, readWorkbook(file), parts, apply).then((r) => {
    Object.keys(r).forEach((k) => { console.log('\n== ' + k); console.table(Array.isArray(r[k]) && r[k].length === 1 && typeof r[k][0] === 'object' && !r[k][0].tab ? [flat(r[k][0])] : r[k]); });
    console.log(apply ? '\nDone.' : '\nDry run only. Nothing was written. Add --apply to write.'); process.exit(0);
  }).catch((e) => { console.error(e); process.exit(1); });
}
function flat(o) { const x = {}; Object.keys(o).forEach((k) => { if (o[k] && typeof o[k] === 'object') Object.keys(o[k]).forEach((j) => { x[k + '.' + j] = o[k][j]; }); else x[k] = o[k]; }); return x; }
