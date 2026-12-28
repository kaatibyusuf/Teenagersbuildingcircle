'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const imp = require('../scripts/import-sheet-export');

test('bank details are never copied, and only protected access codes are', () => {
  assert.deepStrictEqual(imp.clean('Referrers', { Code: 'R1', BankName: 'X', AccountNumber: '1', AccountName: 'Y', AccessCode: 'h1$a$b' }), { Code: 'R1' });
  assert.deepStrictEqual(imp.clean('Students', { StudentID: 'HM-1', AccessCode: 'h1$a$b' }), { StudentID: 'HM-1', AccessCode: 'h1$a$b' });
  assert.deepStrictEqual(imp.clean('Students', { StudentID: 'HM-1', AccessCode: 'plain123' }), { StudentID: 'HM-1' });
  assert.deepStrictEqual(imp.clean('Deans', { DeanID: 'D1', Email: 'a@b.c', Telegram: '1' }), { DeanID: 'D1' });
});

let PGlite = null, XLSX = null; try { PGlite = require('@electric-sql/pglite').PGlite; XLSX = require('xlsx'); } catch (e) { /* not installed */ }
const dbTest = PGlite && XLSX ? test : test.skip;
const adapter = (pg) => { const q = (c) => async (sql, p) => (await c.query(sql, p)).rows; return { query: q(pg), tx: (fn) => pg.transaction((t) => fn({ query: q(t) })) }; };
const strip = (s) => s.replace(/alter table .* enable row level security;/g, '');

dbTest('a sheet export goes into the mirror, the identity tables, the card payments and the mock', async () => {
  const wb = XLSX.utils.book_new(), add = (n, rows) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n);
  add('Students', [['StudentID', 'Name', 'AccessCode', 'Level', 'Teacher', 'PaymentStatus', 'NextDue', 'Active'], ['HM-0001', 'Aisha B', 'h1$s$h', 'Thaalith', 'T1', 'Overdue', '2026-12-20', 'TRUE'], ['HM-0002', 'Bilal M', 'plain', 'Awwal', '', 'Paid', '2027-02-01', 'FALSE']]);
  add('Teachers', [['TeacherID', 'Name', 'AccessCode', 'Email', 'Role', 'Active'], ['T1', 'Tutor One', 'h1$t$t', 'x@y.z', 'Admin', 'TRUE']]);
  add('Payments', [['PaymentID', 'StudentID', 'Date', 'Amount', 'Months', 'Reference', 'Method', 'Status', 'Applied'], ['P-1', 'HM-0002', '2026-12-27', 12000, 1, 'FEE-HM-0002', 'Card', 'Confirmed', '2026-12-27']]);
  add('Referrers', [['Code', 'Name', 'BankName', 'AccountNumber', 'AccountName'], ['R1', 'Ref', 'Some Bank', '0123456789', 'Ref Name']]);
  add('PublicMockPeople', [['PID', 'Name', 'Phone', 'Email', 'Token', 'ShowName', 'Created', 'LastSeen'], ['PM00007', 'Ada Obi', 2348012345678, 'Ada@Example.com', 'a'.repeat(32), true, '2026-12-12T15:53:00', '']]);
  add('PublicMockWeeks', [['Weekend', 'FirstRow', 'Count', 'Built'], ['2026-12-12', 2, 2, '2026-12-12T16:29:00']]);
  add('PublicMockQs', [['Weekend', 'Subject', 'BankID', 'Passage', 'Question', 'Right', 'Wrong1', 'Wrong2', 'Wrong3', 'Explanation'], ['2026-12-12', 'English', 'MB1', '', 'Q1?', 'a', 'b', 'c', 'd', ''], ['2026-12-12', 'English', 'MB2', '', 'Q2?', 'a', 'b', 'c', 'd', '']]);
  add('PublicMockAttempts', [['Weekend', 'PID', 'Name', 'Display', 'Combo', 'Started', 'Deadline', 'Answers', 'Switches', 'Submitted', 'How', 'S1', 'S2', 'S3', 'S4', 'Total'], ['2026-12-12', 'PM00007', 'Ada Obi', 'Ada O.', 'sci', 1797089374606, 1797096574606, '{"s0q1":2}', 1, '2026-12-13T21:34:47', 'student', 10, 0, 0, 0, 10], ['2026-12-12', 'PM00007', 'Ada Obi', 'Ada O.', 'sci', 1797089374606, 1797096574606, '{}', 0, '', '', '', '', '', '', ''], ['2026-12-12', 'PM99999', 'Nobody', '', 'sci', 1, 2, '{}', 0, '', '', '', '', '', '', '']]);
  add('PublicMockTop', [['Weekend', 'Rank', 'PID', 'Name', 'Phone', 'Email', 'Combo', 'Total', 'Shown', 'Recorded'], ['2026-12-12', 1, 'PM00007', 'Ada Obi', 2348012345678, 'ada@example.com', 'Sciences and Medicine', 10, 'Obi A.', '2026-12-14T11:16:00']]);
  const file = path.join(os.tmpdir(), 'export-test-' + process.pid + '.xlsx'); XLSX.writeFile(wb, file);

  const pg = new PGlite();
  await pg.exec('create table sheet_mirror (tab text not null, row_no int not null, data jsonb not null, primary key (tab,row_no)); create table mirror_tabs (tab text primary key, rows int not null default 0, hash text, synced_at timestamptz not null default now());');
  for (const f of ['../identity-schema.sql', '../payments-schema.sql', '../pmock-schema.sql']) { const p = path.join(__dirname, f); if (fs.existsSync(p)) await pg.exec(strip(fs.readFileSync(p, 'utf8'))); }
  if (!(await pg.query("select to_regclass('students') as t")).rows[0].t) await pg.exec("create table students (student_id text primary key, name text not null default '', level text not null default '', teacher text not null default '', active boolean not null default true, access_code text not null default '', payment_status text not null default '', next_due date, synced_at timestamptz not null default now()); create table teachers (teacher_id text primary key, name text not null default '', access_code text not null default '', email text not null default '', role text not null default 'Teacher', active boolean not null default true, synced_at timestamptz not null default now());");
  const db = adapter(pg), q = async (s, p) => (await pg.query(s, p)).rows;
  // an old protected code already in Supabase for a student whose code is plain in the export
  await pg.query("insert into sheet_mirror values ('Students', 3, '{\"_row\":3,\"StudentID\":\"HM-0002\",\"AccessCode\":\"h1$old$code\"}')");
  // a card payment the sheet has (HM-0002, 27 Dec, 12000) and one it does not
  const evt = (id, sid, at, amt) => pg.query("insert into card_events (event_id, ref, kind, status, amount, currency, email, record, received_at) values ($1,$2,'fee','SUCCEEDED',$3,'NGN','',$4::jsonb,$5)", [id, 'FEE-' + sid, String(amt), JSON.stringify({ studentId: sid, periods: '1', status: 'SUCCEEDED', amount: String(amt), currency: 'NGN', ref: 'FEE-' + sid, paidAt: at }), at]);
  await evt('e1', 'HM-0002', '2026-12-27T09:35:00Z', 12000); await evt('e2', 'HM-0001', '2026-12-28T09:47:00Z', 12000);
  const tabs = imp.readWorkbook(file);

  const dry = await imp.run(db, tabs, ['mirror', 'identity', 'payments', 'mock'], false);
  assert.strictEqual((await q('select count(*)::int n from pmock_people'))[0].n, 0, 'a dry run writes nothing');
  assert.strictEqual(dry.payments.find((x) => x.student === 'HM-0002').sheetHasIt, true);
  assert.strictEqual(dry.payments.find((x) => x.student === 'HM-0001').sheetHasIt, false);

  await imp.run(db, tabs, ['mirror', 'identity', 'payments', 'mock'], true);
  const st = (await q("select data from sheet_mirror where tab = 'Students' order by row_no")).map((r) => r.data);
  assert.strictEqual(st[0].AccessCode, 'h1$s$h'); assert.strictEqual(st[1].AccessCode, 'h1$old$code', 'the old protected code stays'); 
  assert.strictEqual((await q("select count(*)::int n from sheet_mirror where data::text ~* 'AccountNumber|BankName|0123456789|Some Bank'"))[0].n, 0);
  assert.deepStrictEqual((await q("select student_id, active, access_code from students order by 1")).map((r) => [r.student_id, r.active, r.access_code]), [['HM-0001', true, 'h1$s$h'], ['HM-0002', false, 'h1$old$code']]);
  // the payment the sheet lacks is on the record again; the one it has is only marked
  const pays = (await q("select data from sheet_mirror where tab = 'Payments' order by row_no")).map((r) => r.data);
  assert.strictEqual(pays.length, 2); assert.strictEqual(pays[1].StudentID, 'HM-0001'); assert.strictEqual(pays[1].Date, '2026-12-28');
  assert.strictEqual((await q("select data->>'NextDue' as d from sheet_mirror where tab = 'Students' and data->>'StudentID' = 'HM-0001'"))[0].d, '2027-01-20');
  const ev = await q('select event_id, applied_at is not null as ap, forwarded_at is not null as fw from card_events order by 1');
  assert.deepStrictEqual(ev.map((e) => [e.event_id, e.fw]), [['e1', true], ['e2', false]]);
  // the mock
  const ppl = await q('select pid, phone, email, show_name from pmock_people'); assert.deepStrictEqual(ppl, [{ pid: 'PM00007', phone: '2348012345678', email: 'ada@example.com', show_name: 'SHORT' }]);
  assert.strictEqual((await q('select count(*)::int n from pmock_attempts'))[0].n, 1, 'one attempt kept; the repeat and the unknown person are skipped');
  const at = (await q('select answers, total, submitted_at is not null as s from pmock_attempts'))[0]; assert.deepStrictEqual([at.answers, Number(at.total), at.s], [{ s0q1: 2 }, 10, true]);
  assert.deepStrictEqual((await q("select subject, ord, bank_id from pmock_qs order by ord")).map((r) => r.ord + r.bank_id), ['0MB1', '1MB2']);
  assert.strictEqual((await q("select shown from pmock_top"))[0].shown, 'Obi A.');
  assert.strictEqual(Number((await q("select nextval('pmock_pid_seq') as n"))[0].n), 8, 'new registrations carry on after PM00007');
  // running it again changes nothing
  await imp.run(db, tabs, ['mock'], true); assert.strictEqual((await q('select count(*)::int n from pmock_people'))[0].n, 1);
  fs.unlinkSync(file);
});
