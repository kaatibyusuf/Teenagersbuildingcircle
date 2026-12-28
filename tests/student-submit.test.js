'use strict';
const test = require('node:test');
const assert = require('node:assert');
const student = require('../frontend/api/student');
const outbox = require('../frontend/api/_lib/outbox');

let PGlite = null; try { PGlite = require('@electric-sql/pglite').PGlite; } catch (e) { /* not installed */ }
const dbTest = PGlite ? test : test.skip;
const adapter = (pg) => { const q = (c) => async (sql, p) => (await c.query(sql, p)).rows; return { query: q(pg), tx: (fn) => pg.transaction((t) => fn({ query: q(t) })) }; };
const NOW = Date.UTC(2026, 11, 28, 20, 0);                 // 28 Dec 2026, 21:00 Lagos

async function setup(over) {
  const pg = new PGlite();
  await pg.exec(`create table sheet_mirror (tab text not null, row_no int not null, data jsonb not null, primary key (tab,row_no));
    create table mirror_tabs (tab text primary key, rows int not null default 0, hash text, synced_at timestamptz not null default now());
    create table login_attempts (key text primary key, fails int not null default 0, updated_at timestamptz not null default now(), locked_until timestamptz);`);
  await pg.exec(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'portal-outbox-schema.sql'), 'utf8').replace(/alter table .* enable row level security;/g, ''));
  const put = (tab, n, d) => pg.query('insert into sheet_mirror values ($1, $2, $3::jsonb)', [tab, n, JSON.stringify(Object.assign({ _row: n }, d))]);
  await put('Students', 2, Object.assign({ StudentID: 'HM-0001', Name: 'Aisha Bello', AccessCode: 'secret-code', Level: 'Thaalith', Plan: 'Group', Active: 'TRUE', PaymentStatus: 'Paid', NextDue: '2027-01-20' }, over || {}));
  await put('Assignments', 2, { AssignmentID: 'A-1', Title: 'Write a page', Instructions: 'x', Subject: 'Arabic', Level: 'All', Audience: '', Due: '2027-01-05', MaxScore: 10, Active: 'TRUE' });
  await put('Assignments', 3, { AssignmentID: 'A-2', Title: 'Marked one', Level: 'All', Due: '2026-12-01', MaxScore: 10, Active: 'TRUE' });
  await put('Assignments', 4, { AssignmentID: 'A-3', Title: 'Other level', Level: 'Awwal', Due: '2027-01-05', Active: 'TRUE' });
  await put('Submissions', 2, { SubmissionID: 'S-OLD00001', AssignmentID: 'A-2', StudentID: 'HM-0001', Submitted: '2026-11-30T10:00:00', Note: 'done', Score: 8, Feedback: 'good' });
  return { pg, db: adapter(pg) };
}
const up = () => ({ fetch: async () => ({ status: 200, json: async () => ({ ok: true }) }), appsSecret: 'sec', appsUrl: 'https://x' });
const down = () => ({ fetch: async () => { throw new Error('fetch failed'); }, appsSecret: 'sec', appsUrl: 'https://x' });
const call = (db, extra, deps) => student.handle(Object.assign({ action: 'submit', id: 'hm-0001', code: 'secret-code', assignmentId: 'A-1', note: 'My answer', link: '', tz: '' }, extra || {}), Object.assign({ db, pepper: 'p', now: NOW }, deps || up()));
const rows = async (pg, tab) => (await pg.query('select data from sheet_mirror where tab = $1 order by row_no', [tab])).rows.map((r) => r.data);

dbTest('handing in work is kept in the dashboard copy and the queue, and sent to the sheet', async () => {
  const { pg, db } = await setup(); let sent = null;
  const r = await call(db, {}, { fetch: async (u, o) => { sent = JSON.parse(o.body); return { status: 200, json: async () => ({ ok: true }) }; }, appsSecret: 'sec', appsUrl: 'https://x' });
  assert.strictEqual(r.ok, true);
  const a = r.assignments.find((x) => x.AssignmentID === 'A-1'); assert.strictEqual(a.Status, 'Submitted'); assert.strictEqual(a.Submission.Note, 'My answer');
  const s = (await rows(pg, 'Submissions')).filter((x) => x.AssignmentID === 'A-1'); assert.strictEqual(s.length, 1);
  assert.match(s[0].SubmissionID, /^S-[0-9A-F]{8}$/); assert.strictEqual(s[0].Submitted, '2026-12-28T21:00:00'); assert.strictEqual(s[0].StudentID, 'HM-0001');
  assert.deepStrictEqual([sent.action, sent.kind, sent.secret, sent.assignmentId, sent.studentId, sent.note, sent.submissionId], ['portalWrite', 'submission', 'sec', 'A-1', 'HM-0001', 'My answer', s[0].SubmissionID]);
  const q = (await pg.query('select sent_at is not null as sent, attempts from portal_outbox')).rows; assert.deepStrictEqual(q, [{ sent: true, attempts: 1 }]);
});
dbTest('Google down: the work is still kept, the student sees it as handed in, and it is sent later', async () => {
  const { pg, db } = await setup();
  const r = await call(db, { link: 'https://example.com/work' }, down()); assert.strictEqual(r.ok, true);
  assert.strictEqual(r.assignments.find((x) => x.AssignmentID === 'A-1').Submission.Link, 'https://example.com/work');
  assert.deepStrictEqual((await pg.query('select sent_at is not null as sent, attempts from portal_outbox')).rows, [{ sent: false, attempts: 1 }]);
  assert.strictEqual((await outbox.pending(db)).length, 1);
  const f1 = await outbox.flush(db, down()); assert.deepStrictEqual([f1.tried, f1.sent, f1.failed], [1, 0, 1]);
  const f2 = await outbox.flush(db, up()); assert.deepStrictEqual([f2.tried, f2.sent], [1, 1]);
  assert.strictEqual((await outbox.pending(db)).length, 0);
});
dbTest('handing in again updates the same row, and a marked assignment cannot be changed', async () => {
  const { pg, db } = await setup();
  await call(db, {}); await call(db, { note: 'Better answer' });
  const s = (await rows(pg, 'Submissions')).filter((x) => x.AssignmentID === 'A-1'); assert.strictEqual(s.length, 1); assert.strictEqual(s[0].Note, 'Better answer');
  const m = await call(db, { assignmentId: 'A-2' }); assert.deepStrictEqual([m.ok, m.error], [false, 'This assignment has already been marked.']);
  assert.strictEqual((await rows(pg, 'Submissions')).find((x) => x.AssignmentID === 'A-2').Score, 8);
});
dbTest('the same checks as the sheet, and nothing is queued for a refused request', async () => {
  const { pg, db } = await setup();
  assert.strictEqual((await call(db, { assignmentId: 'A-9' })).error, 'Assignment not found.');
  assert.strictEqual((await call(db, { assignmentId: 'A-3' })).error, 'Assignment not found.');            // another level's assignment
  assert.strictEqual((await call(db, { note: '', link: '' })).error, 'Add a note, a file or a link to your work.');
  assert.strictEqual((await call(db, { note: '', link: 'ftp://x' })).error, 'The link must start with http:// or https://');
  assert.strictEqual((await call(db, { code: 'wrong' })).error, 'Wrong ID or access code.');
  assert.strictEqual((await pg.query('select count(*)::int as n from portal_outbox')).rows[0].n, 0);
});
dbTest('a file upload and an overdue fee still go to Apps Script', async () => {
  const { db } = await setup();
  assert.strictEqual((await call(db, { file: 'AAAA', ext: 'pdf' })).useOld, true);
  const od = await setup({ NextDue: '2026-12-01', PaymentStatus: 'Due' }); assert.strictEqual((await call(od.db, {})).useOld, true);
  assert.strictEqual((await student.handle({ action: 'password', id: 'HM-0001', code: 'secret-code' }, { db, pepper: 'p', now: NOW })).useOld, true);
});
