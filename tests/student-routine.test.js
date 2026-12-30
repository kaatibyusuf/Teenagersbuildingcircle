'use strict';
const test = require('node:test');
const assert = require('node:assert');
const student = require('../frontend/api/student');
const outbox = require('../frontend/api/_lib/outbox');

let PGlite = null; try { PGlite = require('@electric-sql/pglite').PGlite; } catch (e) { /* not installed */ }
const dbTest = PGlite ? test : test.skip;
const adapter = (pg) => { const q = (c) => async (sql, p) => (await c.query(sql, p)).rows; return { query: q(pg), tx: (fn) => pg.transaction((t) => fn({ query: q(t) })) }; };
const NOW = Date.UTC(2026, 11, 28, 20, 0);                 // 28 Dec 2026, 21:00 Lagos
const TODAY = '2026-12-28';

async function setup(over, routineRows) {
  const pg = new PGlite();
  await pg.exec(`create table sheet_mirror (tab text not null, row_no int not null, data jsonb not null, primary key (tab,row_no));
    create table mirror_tabs (tab text primary key, rows int not null default 0, hash text, synced_at timestamptz not null default now());
    create table login_attempts (key text primary key, fails int not null default 0, updated_at timestamptz not null default now(), locked_until timestamptz);`);
  await pg.exec(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'portal-outbox-schema.sql'), 'utf8').replace(/alter table .* enable row level security;/g, ''));
  const put = (tab, n, d) => pg.query('insert into sheet_mirror values ($1, $2, $3::jsonb)', [tab, n, JSON.stringify(Object.assign({ _row: n }, d))]);
  await put('Students', 2, Object.assign({ StudentID: 'HM-0001', Name: 'Aisha Bello', AccessCode: 'secret-code', Level: 'Thaalith', Plan: 'Group', Active: 'TRUE', PaymentStatus: 'Paid', NextDue: '2027-01-20' }, over || {}));
  await put('Students', 3, { StudentID: 'HM-0002', Name: 'Other', AccessCode: 'x-code', Level: 'Thaalith', Plan: 'Group', Active: 'TRUE', PaymentStatus: 'Paid', NextDue: '2027-01-20' });
  let n = 1; for (const r of routineRows || []) await put('Routine', ++n, r);
  return { pg, db: adapter(pg) };
}
const up = () => ({ fetch: async () => ({ status: 200, json: async () => ({ ok: true }) }), appsSecret: 'sec', appsUrl: 'https://x' });
const down = () => ({ fetch: async () => { throw new Error('fetch failed'); }, appsSecret: 'sec', appsUrl: 'https://x' });
const tick = (db, extra, deps) => student.handle(Object.assign({ action: 'rt_save', id: 'hm-0001', code: 'secret-code', date: TODAY, done: ['a', 'b'], counts: { b: 3 }, steps: 5, tz: '' }, extra || {}), Object.assign({ db, pepper: 'p', now: NOW }, deps || up()));
const routineRows = async (pg) => (await pg.query("select data from sheet_mirror where tab = 'Routine' order by row_no")).rows.map((r) => r.data);

dbTest('a tick is in the dashboard copy at once and is sent to the sheet with its time', async () => {
  const { pg, db } = await setup(); let sent = null;
  const r = await tick(db, {}, { fetch: async (u, o) => { sent = JSON.parse(o.body); return { status: 200, json: async () => ({ ok: true }) }; }, appsSecret: 'sec', appsUrl: 'https://x' });
  assert.strictEqual(r.ok, true); assert.deepStrictEqual(r.routine.done, ['a', 'b']); assert.deepStrictEqual(r.routine.counts, { b: 3 });
  const rows = await routineRows(pg); assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual([rows[0].StudentID, rows[0].Date, rows[0].Done, rows[0].Steps, rows[0].Complete, rows[0].Updated], ['HM-0001', TODAY + 'T00:00:00', 'a,b', 5, '', '2026-12-28T21:00:00']);
  assert.deepStrictEqual([sent.action, sent.kind, sent.studentId, sent.date, sent.steps, sent.done, sent.at], ['portalWrite', 'routine', 'HM-0001', TODAY, 5, ['a', 'b'], '2026-12-28T20:00:00.000Z']);
  assert.deepStrictEqual((await pg.query('select sent_at is not null as sent from portal_outbox')).rows, [{ sent: true }]);
});
dbTest('ticking again updates the same row; finishing every step marks the day complete', async () => {
  const { pg, db } = await setup();
  await tick(db, {}); const r = await tick(db, { done: ['a', 'b', 'c', 'd', 'e'] });
  const rows = await routineRows(pg); assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0].Complete, 'TRUE');
  assert.strictEqual(r.routine.strip[13].full, true); assert.strictEqual(r.routine.streak, 1);
});
dbTest('a student with an earlier row keeps it, and only the same student and day are changed', async () => {
  const { pg, db } = await setup({}, [{ StudentID: 'HM-0001', Date: '2026-12-27T00:00:00', Done: 'a,b,c,d,e', Counts: '{}', Steps: 5, Complete: 'TRUE', Updated: '2026-12-27T20:00:00' }, { StudentID: 'HM-0002', Date: TODAY + 'T00:00:00', Done: 'a', Counts: '{}', Steps: 5, Complete: '', Updated: '' }]);
  const r = await tick(db, {}); const rows = await routineRows(pg); assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[0].Done, 'a,b,c,d,e'); assert.strictEqual(rows[1].Done, 'a'); assert.strictEqual(rows[2].Done, 'a,b');
  assert.strictEqual(r.routine.streak, 1);
});
dbTest('Google down: the tick is still kept and shown, and is sent later', async () => {
  const { pg, db } = await setup();
  const r = await tick(db, {}, down()); assert.strictEqual(r.ok, true); assert.deepStrictEqual(r.routine.done, ['a', 'b']);
  assert.strictEqual((await outbox.pending(db)).length, 1);
  const f = await outbox.flush(db, up()); assert.deepStrictEqual([f.tried, f.sent], [1, 1]);
  assert.strictEqual((await routineRows(pg)).length, 1);
});
dbTest('a wrong day, bad steps, a wrong code and an overdue fee are refused or sent to Apps Script, and nothing is queued', async () => {
  const { pg, db } = await setup();
  const stale = await tick(db, { date: '2026-12-27' }); assert.deepStrictEqual([stale.ok, stale.stale], [false, true]);
  assert.strictEqual((await tick(db, { steps: 0 })).error, 'Bad routine.');
  assert.strictEqual((await tick(db, { steps: 99 })).error, 'Bad routine.');
  assert.strictEqual((await tick(db, { code: 'nope' })).error, 'Wrong ID or access code.');
  const od = await setup({ NextDue: '2026-10-01' }); assert.strictEqual((await tick(od.db)).useOld, true);
  assert.strictEqual((await routineRows(pg)).length, 0); assert.strictEqual((await outbox.pending(db)).length, 0);
});
dbTest('odd step names and counts are dropped, repeats are removed, and a student who is not on the Madrasah routine is refused', async () => {
  const { pg, db } = await setup();
  await tick(db, { done: ['a', 'a', 'B!', '<x>', 'b', 'c', 'd', 'e', 'f', 'g'], counts: { a: 9999, 'bad key': 3, b: -2 } });
  const row = (await routineRows(pg))[0]; assert.strictEqual(row.Done, 'a,b,c,d,e'); assert.strictEqual(row.Counts, '{"a":500}');
  const tbc = await setup({ Plan: 'Teenagers Building Circle', Level: 'TBC' });
  const r = await tick(tbc.db); assert.strictEqual(r.ok, false);
});
