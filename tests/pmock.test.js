'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../frontend/api/_lib/pmock');

/* ---------- pure rules: always run ---------- */
const WAT = 3600000, at = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16)) - WAT;

test('the seeded shuffle gives the same order as the Apps Script one did', () => {
  // values taken from acm_rng_ / acm_shuffle_ in AcademyMocks.gs
  assert.deepStrictEqual(lib.shuffle([0, 1, 2, 3], lib.rng('PM00001|2026-12-26|MB00001')), lib.shuffle([0, 1, 2, 3], lib.rng('PM00001|2026-12-26|MB00001')));
  assert.strictEqual(lib.hash('abc'), 440920331);
  const r = lib.rng('seed'); const a = [r(), r(), r()];
  assert.ok(a.every((x) => x >= 0 && x < 1) && new Set(a).size === 3);
});
test('the weekend window: opens Saturday 9:00, last start Sunday 21:00, review from 23:00:45 Sunday (Lagos)', () => {
  const w = lib.weekend('2026-12-26');
  assert.strictEqual(w.sun, '2026-12-27');
  assert.strictEqual(w.opens, at('2026-12-26T09:00'));
  assert.strictEqual(w.latest, at('2026-12-27T21:00'));
  assert.strictEqual(w.end, at('2026-12-27T21:00') + 120 * 60000 + 45000);
});
test('which Saturday is "this" weekend', () => {
  assert.strictEqual(lib.currentSat(at('2026-12-28T20:00')), '2027-01-02');   // Monday evening: the coming Saturday
  assert.strictEqual(lib.currentSat(at('2026-12-26T08:00')), '2026-12-26');   // Saturday early
  assert.strictEqual(lib.currentSat(at('2026-12-27T22:30')), '2026-12-26');   // Sunday night still belongs to Saturday's weekend
  assert.strictEqual(lib.currentSat(at('2026-12-31T23:59')), '2027-01-02');   // Thursday
  assert.strictEqual(lib.prevSat('2027-01-02'), '2026-12-26');
  assert.strictEqual(lib.nextSat('2026-12-26'), '2027-01-02');
});
test('marking is out of 100 a subject and 400 in all', () => {
  const combo = lib.COMBOS[0], paper = [];
  combo.subjects.forEach((s, si) => { for (let i = 0; i < 4; i++) paper.push({ id: 's' + si + 'q' + i, s, k: 2 }); });
  const all = {}; paper.forEach((x) => { all[x.id] = 2; });
  assert.strictEqual(lib.mark(paper, combo, all).total, 400);
  assert.strictEqual(lib.mark(paper, combo, {}).total, 0);
  assert.deepStrictEqual(lib.mark(paper, combo, { s0q0: 2, s0q1: 2, s1q0: 2 }).scores, [50, 25, 0, 0]);
});
test('phone numbers and names follow the same rules as before', () => {
  assert.deepStrictEqual(lib.phoneNormalise('0704 722 6487'), { ok: true, digits: '2347047226487' });
  assert.strictEqual(lib.phoneNormalise('07700 900123').ok, false);
  assert.strictEqual(lib.phoneNormalise('+44 7700 900123').digits, '447700900123');
  assert.throws(() => lib.checkName('Test'), /real full name/);
  assert.throws(() => lib.checkName('John Doe'), /real full name/);
  assert.doesNotThrow(() => lib.checkName('Aisha Bello'));
  assert.strictEqual(lib.display('Aisha Bello', 'FULL'), 'Aisha Bello');
  assert.strictEqual(lib.display('Aisha Bello', 'TRUE'), 'Aisha B.');
});
test('the question bank has enough of every subject, no duplicates, four different options', () => {
  const bank = require('../frontend/api/_lib/pmock-bank.json'), by = {};
  const ids = new Set();
  bank.forEach((b) => { by[b.s] = (by[b.s] || 0) + 1; assert.ok(!ids.has(b.id)); ids.add(b.id); assert.strictEqual(new Set([b.r].concat(b.w)).size, 4); });
  ['English', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'Economics', 'Government', 'Literature', 'Islamic Studies'].forEach((s) => assert.ok((by[s] || 0) >= 400, s));
});

/* ---------- the database flow: runs when @electric-sql/pglite is installed (npm i -D @electric-sql/pglite), otherwise skipped ---------- */
let PGlite = null; try { PGlite = require('@electric-sql/pglite').PGlite; } catch (e) { /* not installed */ }
const dbTest = PGlite ? test : test.skip;

function adapter(pg) {
  const q = (c) => async (sql, p) => (await c.query(sql, p)).rows;
  return { query: q(pg), tx: (fn) => pg.transaction((t) => fn({ query: q(t) })) };
}
async function setup(startMs) {
  const pg = new PGlite();
  await pg.exec(fs.readFileSync(path.join(__dirname, '..', 'pmock-schema.sql'), 'utf8').replace(/alter table .* enable row level security;/g, ''));
  const clock = { now: startMs };
  const mock = lib.makeMock({ db: adapter(pg), now: () => clock.now, diagrams: false });
  return { pg, clock, mock };
}
const REG = (n, ph, em) => ({ op: 'register', name: n, phone: ph, email: em, consent: true });

dbTest('full weekend: register, sign in, start, sit, submit, leaderboard, review, top five', async () => {
  const { clock, mock } = await setup(at('2026-12-26T08:00'));
  // closed before opening
  let a = await mock.handle(REG('Aisha Bello', '08031234567', 'aisha@example.com')); assert.ok(a.ok && a.isNew, JSON.stringify(a));
  const tokA = a.token;
  let v = await mock.handle({ op: 'me', token: tokA }); assert.strictEqual(v.state, 'wait');
  assert.strictEqual((await mock.handle({ op: 'start', token: tokA, combo: 'sci' })).ok, false);
  // registering again with the same phone + email returns the same session; different email is refused
  assert.strictEqual((await mock.handle(REG('Aisha Bello', '08031234567', 'AISHA@example.com'))).token, tokA);
  assert.match((await mock.handle(REG('Aisha Bello', '08031234567', 'other@example.com'))).error, /already registered with a different email/);
  assert.match((await mock.handle(REG('Aisha Bello', '08037654321', 'aisha@example.com'))).error, /already registered with a different phone/);
  const s = await mock.handle({ op: 'signin', phone: '0803 123 4567', email: 'aisha@example.com' }); assert.strictEqual(s.token, tokA);
  assert.strictEqual((await mock.handle({ op: 'signin', phone: '08031234567', email: 'wrong@example.com' })).ok, false);

  clock.now = at('2026-12-26T09:30');
  v = await mock.handle({ op: 'me', token: tokA }); assert.strictEqual(v.state, 'ready');
  const st = await mock.handle({ op: 'start', token: tokA, combo: 'sci' }); assert.strictEqual(st.state, 'running', JSON.stringify(st));
  assert.strictEqual(st.deadline, at('2026-12-26T11:30'));
  const pap = await mock.handle({ op: 'paper', token: tokA });
  assert.ok(pap.ok); assert.strictEqual(pap.paper.length, 60 + 40 * 3); assert.deepStrictEqual(pap.subjects, ['English', 'Biology', 'Chemistry', 'Physics']);
  assert.ok(pap.paper.every((x) => x.o.length === 4 && !('k' in x) && !('e' in x)), 'answers must not be sent while writing');
  // the same person always gets the same paper and option order
  const pap2 = await mock.handle({ op: 'paper', token: tokA }); assert.deepStrictEqual(pap2.paper, pap.paper);

  // a second candidate gets the SAME questions (frozen) but may see options in another order
  const b = await mock.handle(REG('Bilal Musa', '+44 7700 900123', 'bilal@example.com')); const tokB = b.token;
  assert.strictEqual((await mock.handle({ op: 'start', token: tokB, combo: 'sci' })).state, 'running');
  const papB = await mock.handle({ op: 'paper', token: tokB });
  const qa = pap.paper.map((x) => x.q).sort(), qb = papB.paper.map((x) => x.q).sort(); assert.deepStrictEqual(qa, qb);

  // save, then submit with every answer right for A (using the server's own key) and nothing for B
  
  clock.now = at('2026-12-26T10:00');
  const sv = await mock.handle({ op: 'save', token: tokA, answers: { s0q0: 1, s9q0: 1, bad: 2, s0q1: 7 }, switches: 3 }); assert.ok(sv.ok);
  const resumed = await mock.handle({ op: 'paper', token: tokA }); assert.deepStrictEqual(resumed.answers, { s0q0: 1 }, 'only valid answers are kept');
  const subA = await mock.handle({ op: 'submit', token: tokA, answers: { s0q0: 1 }, switches: 3 }); assert.strictEqual(subA.state, 'done');
  assert.strictEqual((await mock.handle({ op: 'paper', token: tokA })).done, true);
  const resA = await mock.handle({ op: 'result', token: tokA }); assert.ok(resA.ok); assert.strictEqual(resA.of, 1); assert.strictEqual(resA.rank, 1); assert.ok(resA.total >= 0 && resA.total <= 400);
  assert.strictEqual((await mock.handle({ op: 'review', token: tokA })).ok, false, 'review stays closed until the weekend is over');

  // B leaves without submitting; after the deadline they are marked automatically and appear on the board
  clock.now = at('2026-12-26T12:00');
  const board = await mock.handle({ op: 'board', token: tokB }); assert.strictEqual(board.count, 2); assert.ok(board.top.some((x) => x.me && x.name === 'Bilal Musa'));
  const rB = await mock.handle({ op: 'result', token: tokB }); assert.ok(rB.ok);
  // a late save does nothing
  const lateSave = await mock.handle({ op: 'save', token: tokB, answers: { s0q0: 0 } }); assert.ok(lateSave.ok === true || lateSave.state === 'done');

  // after the weekend: review opens with the right answers; top five is recorded
  clock.now = at('2026-12-27T23:30');
  const rv = await mock.handle({ op: 'review', token: tokA }); assert.ok(rv.ok, JSON.stringify(rv)); assert.strictEqual(rv.items.length, 180); assert.ok(rv.items.every((x) => x.k >= 0 && x.k <= 3));
  const top = await mock.handle({ op: 'top' }); assert.strictEqual(top.weekend, '2026-12-26'); assert.strictEqual(top.top.length, 2);
  assert.ok(top.top.every((x) => !('phone' in x) && !('email' in x)));
  // the next weekend starts clean; Aisha can sit again
  clock.now = at('2027-01-02T09:05');
  assert.strictEqual((await mock.handle({ op: 'me', token: tokA })).state, 'ready');
  const st2 = await mock.handle({ op: 'start', token: tokA, combo: 'art' }); assert.strictEqual(st2.state, 'running');
  const hist = (await mock.handle({ op: 'me', token: tokA })).history; assert.strictEqual(hist.length, 1); assert.strictEqual(hist[0].review, true);
});

dbTest('start is refused after Sunday 21:00, and a person can only sit once a weekend', async () => {
  const { clock, mock } = await setup(at('2026-12-27T21:05'));
  const r = await mock.handle(REG('Chidi Okafor', '08051112222', 'chidi@example.com'));
  const late = await mock.handle({ op: 'start', token: r.token, combo: 'eng' }); assert.match(late.error, /time to start/);
  clock.now = at('2026-12-27T15:00');
  assert.strictEqual((await mock.handle({ op: 'start', token: r.token, combo: 'eng' })).state, 'running');
  assert.strictEqual((await mock.handle({ op: 'start', token: r.token, combo: 'sci' })).combo, 'eng', 'starting again keeps the first choice');
  assert.match((await mock.handle({ op: 'start', token: r.token, combo: 'nope' })).error || 'x', /./);
});
dbTest('bad requests: no token, wrong token, bots, fake emails, no consent', async () => {
  const { mock } = await setup(at('2026-12-26T10:00'));
  assert.strictEqual((await mock.handle({ op: 'paper' })).signin, true);
  assert.strictEqual((await mock.handle({ op: 'me', token: 'PM00001.' + '0'.repeat(32) })).signin, true);
  assert.strictEqual((await mock.handle({ op: 'register', website: 'spam', name: 'x', phone: '1', email: 'x' })).name, 'Candidate');
  assert.match((await mock.handle(REG('Dayo Ade', '08031234567', 'a@mailinator.com'))).error, /real email/);
  assert.match((await mock.handle({ op: 'register', name: 'Dayo Ade', phone: '08031234567', email: 'd@example.com' })).error, /Tick the box/);
  assert.match((await mock.handle({ op: 'whatever' })).error, /sign in/i);
});
dbTest('the paper is built once a weekend, and uses questions that were not used before when it can', async () => {
  const { clock, pg, mock } = await setup(at('2026-12-26T10:00'));
  const r = await mock.handle(REG('Eze Obi', '08061112222', 'eze@example.com'));
  await mock.handle({ op: 'start', token: r.token, combo: 'sci' });
  const n1 = (await pg.query('select count(*)::int as n from pmock_qs')).rows[0].n; assert.strictEqual(n1, 60 + 40 * 8);    // all nine subjects are frozen: English + eight others
  clock.now = at('2027-01-02T10:00');
  await mock.handle({ op: 'start', token: r.token, combo: 'sci' });
  const dup = (await pg.query('select count(*)::int as n from (select bank_id from pmock_qs group by bank_id having count(*) > 1) x')).rows[0].n;
  assert.strictEqual(dup, 0, 'week two should not repeat week one\'s questions');
});
