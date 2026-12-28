'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const fees = require('../frontend/api/_lib/fees');

/* ---------- pure rules: always run ---------- */
test('a payment extends from the old due date; a long lapse starts again from the payment day', () => {
  assert.strictEqual(fees.payBase('2026-12-20', '2026-12-28'), '2026-12-20');     // 8 days late: no free time
  assert.strictEqual(fees.payBase('2027-01-10', '2026-12-28'), '2027-01-10');     // early: from the old due date
  assert.strictEqual(fees.payBase('2026-09-01', '2026-12-28'), '2026-12-28');     // lapsed more than 60 days
  assert.strictEqual(fees.payBase('', '2026-12-28'), '2026-12-28');
  assert.strictEqual(fees.addMonths('2026-12-31', 2), '2027-02-28');
  assert.strictEqual(fees.addMonths('2026-12-20', 1), '2027-01-20');
});
test('status is worked out from the due date', () => {
  assert.strictEqual(fees.payStatus({ NextDue: '2026-12-20' }, '2026-12-28'), 'Overdue');
  assert.strictEqual(fees.payStatus({ NextDue: '2027-01-02' }, '2026-12-28'), 'Due');
  assert.strictEqual(fees.payStatus({ NextDue: '2027-01-28' }, '2026-12-28'), 'Paid');
  assert.strictEqual(fees.payStatus({ NextDue: '2020-01-01', PaymentStatus: 'Exempt' }, '2026-12-28'), 'Exempt');
});
test('names are masked on the public page', () => { assert.strictEqual(fees.mask('Aisha Bello Yusuf'), 'Aisha Y.'); });

/* ---------- with a real database: runs when @electric-sql/pglite is installed ---------- */
let PGlite = null; try { PGlite = require('@electric-sql/pglite').PGlite; } catch (e) { /* not installed */ }
const dbTest = PGlite ? test : test.skip;
const adapter = (pg) => { const q = (c) => async (sql, p) => (await c.query(sql, p)).rows; return { query: q(pg), tx: (fn) => pg.transaction((t) => fn({ query: q(t) })) }; };
const NOW = Date.UTC(2026, 11, 28, 10, 0);               // 28 Dec 2026, 11:00 Lagos

async function setup() {
  const pg = new PGlite();
  await pg.exec(`create table sheet_mirror (tab text not null, row_no int not null, data jsonb not null, primary key (tab, row_no));
    create table mirror_tabs (tab text primary key, rows int not null default 0, hash text, synced_at timestamptz not null default now());
    create table students (student_id text primary key, name text not null default '', level text not null default '', teacher text not null default '', active boolean not null default true,
      access_code text not null default '', payment_status text not null default '', next_due date, synced_at timestamptz not null default now());`);
  await pg.exec(fs.readFileSync(path.join(__dirname, '..', 'payments-schema.sql'), 'utf8').replace(/alter table .* enable row level security;/g, ''));
  const put = (tab, n, data) => pg.query('insert into sheet_mirror (tab, row_no, data) values ($1, $2, $3::jsonb)', [tab, n, JSON.stringify(Object.assign({ _row: n }, data))]);
  await put('Students', 2, { StudentID: 'HM-0001', Name: 'Aisha Bello Yusuf', Level: 'Thaalith', MonthlyFee: 15000, NextDue: '2026-12-20', PaymentStatus: 'Overdue', Active: 'TRUE', Email: 'p@example.com' });
  await put('Students', 3, { StudentID: 'HM-0002', Name: 'Bilal Musa', MonthlyFee: 15000, NextDue: '2026-09-01', PaymentStatus: 'Overdue', Active: 'TRUE' });
  await put('Students', 4, { StudentID: 'HM-0003', Name: 'Chidi Okafor', MonthlyFee: 15000, NextDue: '', PaymentStatus: 'Exempt', Active: 'TRUE' });
  await put('Payments', 2, { PaymentID: 'P-OLD001', StudentID: 'HM-0009', Date: '2026-12-10', Amount: 10000, Months: 1, Method: 'Transfer', Status: 'Confirmed' });
  await put('AcademyStudents', 2, { StudentID: 'AC-0001', Name: 'Dayo Ade', MonthlyFee: 20000, NextDue: '2026-12-25', Active: 'TRUE' });
  await put('SkillsStudents', 2, { StudentID: 'SK-0001', Name: 'Eze Obi', Fee: 50000, Period: 'One-time', PaymentStatus: 'Due', Active: 'TRUE' });
  await pg.query("insert into students (student_id, name, next_due, payment_status) values ('HM-0001', 'Aisha Bello Yusuf', '2026-12-20', 'Overdue')");
  return { pg, db: adapter(pg) };
}
const SECRET = 'whsec_test_secret_value';
let n = 0;
function event(meta, over) {
  n++;
  return JSON.stringify(Object.assign({ id: 'evt_' + n, type: 'collection.succeeded', created_at: '2026-12-28T10:00:00Z',
    data: { status: 'SUCCEEDED', amount: '15000', currency: 'NGN', checkout_id: 'chk_' + n, charge_id: 'chg_' + n, reference: 'FEE-HM-0001-x' + n, metadata: Object.assign({ ref: 'FEE-HM-0001', kind: 'fee', studentId: 'HM-0001', periods: '1' }, meta), customer: { email: 'p@example.com' } } }, over || {}));
}
const send = async (core, db, raw, extra) => {
  const t = String(Math.floor(NOW / 1000)), sig = crypto.createHmac('sha256', SECRET).update(t + '.' + raw).digest('hex');
  return core.handleWebhook(new Request('https://x', { method: 'POST', body: raw, headers: { 'x-bachs-signature-v2': 't=' + t + ',v1=' + sig } }), Object.assign({ secret: SECRET, db, now: NOW, appsSecret: '' }, extra || {}));
};
const mirror = async (pg, tab, id) => (await pg.query('select data from sheet_mirror where tab = $1 and data->>\'StudentID\' = $2 order by row_no', [tab, id])).rows.map((r) => r.data);
let core;
test.before(async () => { core = await import('../frontend/api/_lib/bachs-core.mjs'); });

dbTest('a fee paid by card goes onto the student account: new payment row, next due date moved, no longer overdue, exam copy updated', async () => {
  const { pg, db } = await setup();
  const r = await send(core, db, event({})); assert.strictEqual(r.status, 200);
  const [st] = await mirror(pg, 'Students', 'HM-0001');
  assert.strictEqual(st.NextDue, '2027-01-20'); assert.strictEqual(st.PaymentStatus, 'Paid');
  const pays = await mirror(pg, 'Payments', 'HM-0001'); assert.strictEqual(pays.length, 1);
  assert.deepStrictEqual([pays[0].Status, pays[0].Method, pays[0].Amount, pays[0].Months, pays[0].Date], ['Confirmed', 'Card', 15000, 1, '2026-12-28']);
  assert.match(pays[0].PaymentID, /^P-[0-9A-F]{6}$/);
  assert.strictEqual(pays[0]._row, 3, 'row number follows the existing Payments rows');
  assert.strictEqual((await pg.query("select to_char(next_due, 'YYYY-MM-DD') as d, payment_status from students where student_id = 'HM-0001'")).rows[0].d, '2027-01-20');
  const ev = (await pg.query('select applied_at, apply_result from card_events')).rows[0]; assert.ok(ev.applied_at); assert.match(ev.apply_result, /next due 2027-01-20/);
  // the same page the student sees: status derived from the new due date
  assert.strictEqual(fees.payStatus(st, '2026-12-28'), 'Paid');
});
dbTest('paying several periods, and a long-lapsed student starting again from the payment day', async () => {
  const { pg, db } = await setup();
  await send(core, db, event({ periods: '2' }, { data: { status: 'SUCCEEDED', amount: '30000', currency: 'NGN', checkout_id: 'c1', metadata: { ref: 'FEE-HM-0001', kind: 'fee', studentId: 'HM-0001', periods: '2' } } }));
  assert.strictEqual((await mirror(pg, 'Students', 'HM-0001'))[0].NextDue, '2027-02-20');
  await send(core, db, event({ studentId: 'HM-0002', ref: 'FEE-HM-0002' }));
  assert.strictEqual((await mirror(pg, 'Students', 'HM-0002'))[0].NextDue, '2027-01-28', 'more than 60 days late: counted from the payment day');
});
dbTest('the same Bachs event twice is applied once', async () => {
  const { pg, db } = await setup(); const raw = event({});
  await send(core, db, raw); await send(core, db, raw);
  assert.strictEqual((await mirror(pg, 'Payments', 'HM-0001')).length, 1);
  assert.strictEqual((await mirror(pg, 'Students', 'HM-0001'))[0].NextDue, '2027-01-20');
});
dbTest('underpayment, unknown student, unpaid status: stored, flagged, and nothing changes on the account', async () => {
  const { pg, db } = await setup();
  await send(core, db, event({}, { data: { status: 'SUCCEEDED', amount: '5000', currency: 'NGN', metadata: { ref: 'FEE-HM-0001', kind: 'fee', studentId: 'HM-0001', periods: '1' } } }));
  await send(core, db, event({ studentId: 'HM-9999', ref: 'FEE-HM-9999' }));
  await send(core, db, event({}, { data: { status: 'FAILED', amount: '15000', currency: 'NGN', metadata: { ref: 'FEE-HM-0001', kind: 'fee', studentId: 'HM-0001', periods: '1' } } }));
  assert.strictEqual((await mirror(pg, 'Students', 'HM-0001'))[0].NextDue, '2026-12-20');
  assert.strictEqual((await mirror(pg, 'Payments', 'HM-0001')).length, 0);
  const rs = (await pg.query('select apply_result from card_events order by received_at, event_id')).rows.map((r) => r.apply_result).sort();
  assert.ok(rs.some((x) => /Amount below the fee \(expected \u20A615,000\)/.test(x)) && rs.includes('Student not found') && rs.includes('Not a completed NGN payment'), JSON.stringify(rs));
  const rep = await core.report({ db }); assert.strictEqual(rep.feesNotOnAccount.length, 3);
});
dbTest('Academy students move their due date; a one-time Skills course records the payment without a date', async () => {
  const { pg, db } = await setup();
  await send(core, db, event({ studentId: 'AC-0001', ref: 'FEE-AC-0001' }, { data: { status: 'SUCCEEDED', amount: '20000', currency: 'NGN', metadata: { ref: 'FEE-AC-0001', kind: 'fee', studentId: 'AC-0001', periods: '1' } } }));
  assert.strictEqual((await mirror(pg, 'AcademyStudents', 'AC-0001'))[0].NextDue, '2026-01-25'.replace('2026', '2027'));
  assert.strictEqual((await mirror(pg, 'AcademyPayments', 'AC-0001')).length, 1);
  await send(core, db, event({ studentId: 'SK-0001', ref: 'FEE-SK-0001' }, { data: { status: 'SUCCEEDED', amount: '50000', currency: 'NGN', metadata: { ref: 'FEE-SK-0001', kind: 'fee', studentId: 'SK-0001', periods: '1' } } }));
  const sk = (await mirror(pg, 'SkillsStudents', 'SK-0001'))[0]; assert.ok(!sk.NextDue); assert.strictEqual((await mirror(pg, 'SkillsPayments', 'SK-0001')).length, 1);
});
dbTest('a card billed in another currency is credited at the naira price in the checkout, with a note to confirm in Bachs', async () => {
  const { pg, db } = await setup();
  await send(core, db, event({}, { data: { status: 'SUCCEEDED', amount: '12.5', currency: 'USD', metadata: { ref: 'FEE-HM-0001', kind: 'fee', studentId: 'HM-0001', periods: '1', ngn: '15000' } } }));
  assert.strictEqual((await mirror(pg, 'Payments', 'HM-0001'))[0].Amount, 15000);
  assert.match((await pg.query('select apply_result from card_events')).rows[0].apply_result, /paid USD 12\.5.*confirm in Bachs/);
});
dbTest('other kinds of payment are stored but not put on a fee account, and show up as follow-ups', async () => {
  const { pg, db } = await setup();
  await send(core, db, event({ kind: 'guide', ref: 'GDE-ABC', studentId: '' }));
  assert.strictEqual((await mirror(pg, 'Payments', 'HM-0001')).length, 0);
  const rep = await core.report({ db }); assert.strictEqual(rep.otherPaymentsToFollowUp.length, 1); assert.strictEqual(rep.feesNotOnAccount.length, 0);
});
dbTest('replay puts waiting fee payments on accounts later, and does not double up', async () => {
  const { pg, db } = await setup();
  await send(core, db, event({ studentId: 'HM-0100', ref: 'FEE-HM-0100' }, { data: { status: 'SUCCEEDED', amount: '15000', currency: 'NGN', metadata: { ref: 'FEE-HM-0100', kind: 'fee', studentId: 'HM-0100', periods: '1' } } }));
  assert.strictEqual((await pg.query('select count(*)::int as n from card_events where applied_at is null')).rows[0].n, 1);
  await pg.query("insert into sheet_mirror (tab, row_no, data) values ('Students', 5, $1::jsonb)", [JSON.stringify({ _row: 5, StudentID: 'HM-0100', Name: 'Late Arrival', MonthlyFee: 15000, NextDue: '2026-12-01', Active: 'TRUE' })]);
  const r1 = await core.applyPending({ db, nowMs: NOW }); assert.strictEqual(r1.applied, 1);
  const r2 = await core.applyPending({ db, nowMs: NOW }); assert.strictEqual(r2.tried, 0);
  assert.strictEqual((await mirror(pg, 'Payments', 'HM-0100')).length, 1);
});
dbTest('the Pay fees page: lookup and trusted quote come from Supabase', async () => {
  const { db } = await setup();
  const l = await fees.lookup(db, 'hm-0001', NOW);
  assert.ok(l.ok); assert.strictEqual(l.name, 'Aisha Y.'); assert.strictEqual(l.amount, 15000); assert.strictEqual(l.status, 'Overdue'); assert.strictEqual(l.payFrom, '2026-12-20'); assert.strictEqual(l.maxPeriods, 12);
  assert.strictEqual((await fees.lookup(db, 'HM-7777', NOW)).notFound, true);
  assert.strictEqual((await fees.lookup(db, '../etc', NOW)).ok, false);
  const q = await fees.quote(db, 'HM-0001', 3, NOW); assert.deepStrictEqual([q.ok, q.amount, q.months, q.periods], [true, 45000, 3, 3]);
  assert.strictEqual((await fees.quote(db, 'HM-0001', 99, NOW)).periods, 12, 'at most 12 periods');
  const ex = await fees.quote(db, 'HM-0003', 1, NOW); assert.strictEqual(ex.ok, false); assert.match(ex.error, /exempt/);
  assert.strictEqual((await fees.quote(db, 'HM-7777', 1, NOW)).notFound, true);
});
dbTest('lookups are rate limited', async () => {
  const { db } = await setup();
  for (let i = 0; i < 300; i++) await fees.lookup(db, 'HM-0001', NOW);
  assert.match((await fees.lookup(db, 'HM-0001', NOW)).error, /Too many lookups/);
  assert.ok((await fees.lookup(db, 'HM-0001', NOW + 3601000)).ok, 'the limit resets after an hour');
});

/* ---------- import from the Bachs export, and the later resend of the same charge ---------- */
const backfill = require('../scripts/backfill-payments');
const CSV = [
  'Customer name,Customer email,Amount,Currency,Status,Reason,Payment method,Date,Reference,Payment ID',
  'A,p@example.com,15000.00,NGN,Succeeded,,Card 1234,2026-12-27T14:51:54.635783Z,FEE-HM-0001-my5yvflg,ch_aaa',
  'A,p@example.com,15000.00,NGN,Failed,"The payment wasn\'t approved, try again",Card,2026-12-27T14:40:00.000000Z,FEE-HM-0001-my5yv000,ch_bad',
  'B,b@example.com,15000.00,NGN,Succeeded,,Bank transfer,2026-12-10T10:00:00.000000Z,FEE-HM-0002-old,ch_old',
  'C,c@example.com,20.00,USD,Succeeded,,Card,2026-12-28T08:00:00.000000Z,FEE-HM-0001-usd,ch_usd',
  'D,d@example.com,2000.00,NGN,Succeeded,,Bank transfer,2026-12-24T15:48:35.672248Z,GDE-MY1QKRUS-gyd3k,ch_gde',
  'E,e@example.com,20000.00,NGN,Succeeded,,Ngn Opay,2026-12-21T13:23:24.720840Z,FEE-AC-0001-xx,ch_ac',
].join('\r\n');
test('the export: only successful NGN fee payments after the last sync, oldest first', () => {
  const p = backfill.plan(backfill.parseCsv(CSV));
  assert.deepStrictEqual(p.map((x) => x.chargeId), ['ch_ac', 'ch_aaa']);
  assert.deepStrictEqual([p[0].inSheet, p[1].inSheet], [true, false]);
});
dbTest('importing the export puts payments on records, marks earlier ones as already in the sheet, and a later resend of the same charge is not counted twice', async () => {
  const { pg, db } = await setup();
  const dry = await backfill.run(db, backfill.parseCsv(CSV), false);
  assert.strictEqual(dry.length, 2); assert.strictEqual((await mirror(pg, 'Payments', 'HM-0001')).length, 0, 'dry run writes nothing');
  const out = await backfill.run(db, backfill.parseCsv(CSV), true);
  assert.ok(out.every((x) => x.found && /^Recorded/.test(x.result)), JSON.stringify(out));
  const [st] = await mirror(pg, 'Students', 'HM-0001');
  assert.strictEqual(st.NextDue, '2027-01-20', 'old due date 20 Dec, one month on');
  const pays = await mirror(pg, 'Payments', 'HM-0001'); assert.strictEqual(pays.length, 1); assert.strictEqual(pays[0].Date, '2026-12-27', 'dated the day it was paid');
  const ev = (await pg.query("select event_id, forwarded_at is not null as fwd from card_events order by event_id")).rows;
  assert.deepStrictEqual(ev.map((e) => [e.event_id, e.fwd]), [['bachs-export:ch_aaa', false], ['bachs-export:ch_ac', true]]);
  // Bachs now resends the failed delivery, under its own event id but the same charge
  const raw = event({}, { data: { status: 'SUCCEEDED', amount: '15000', currency: 'NGN', checkout_id: 'chk_x', charge_id: 'ch_aaa', reference: 'FEE-HM-0001-my5yvflg', metadata: { ref: 'FEE-HM-0001', kind: 'fee', studentId: 'HM-0001', periods: '1' } } });
  let sent = 0; const r = await send(core, db, raw, { appsSecret: 's', appsUrl: 'https://x', fetch: async () => { sent++; return { status: 200, json: async () => ({ ok: true }) }; } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await mirror(pg, 'Payments', 'HM-0001')).length, 1, 'not applied twice');
  assert.strictEqual((await mirror(pg, 'Students', 'HM-0001'))[0].NextDue, st.NextDue);
});
