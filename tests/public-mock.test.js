'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { createEnv, BACKEND } = require('./helpers/gas');

const SHIM = "Utilities.parseDate = function (t) { var m = String(t).match(/(\\d{4})-(\\d\\d)-(\\d\\d)[T ](\\d\\d):(\\d\\d)(?::(\\d\\d))?/); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 1, +m[5], +(m[6] || 0))); }";   // Lagos is UTC+1
function fresh() {
  const env = createEnv(); env.run(SHIM);
  fs.readdirSync(BACKEND).filter(function (f) { return /^AcademyMockBankPack\d+\.gs$/.test(f); }).forEach(function (f) { env.call('academyMockSeedPack' + parseInt(f.match(/\d+/)[0], 10)); });
  return env;
}
const SAT = '2026-12-12', at = function (iso) { return Date.parse(iso + ':00+01:00'); };
function go(env, p) { return env.call('publicMockFromRequest', p); }
function reg(env, n, extra) { return go(env, Object.assign({ op: 'register', name: 'Ada Okafor', phone: '08031234567', email: 'ada' + (n || '') + '@example.com' }, extra || {})); }

test('registering needs a full name, a real phone and an email; the same details sign in again', () => {
  const env = fresh(); env.call('pm_setNow_', at(SAT + 'T10:00'));
  assert.match(go(env, { op: 'register', name: 'Ada', phone: '08031234567', email: 'a@b.com' }).error, /full name/i);
  assert.equal(go(env, { op: 'register', name: 'Ada Okafor', phone: '123', email: 'a@b.com' }).ok, false);
  assert.match(go(env, { op: 'register', name: 'Ada Okafor', phone: '08031234567', email: 'nope' }).error, /email/i);
  const a = reg(env, 1); assert.equal(a.ok, true); assert.match(a.token, /^PM\d{5}\.[0-9a-f]{32}$/);
  const b = go(env, { op: 'signin', phone: '+234 803 123 4567', email: 'ADA1@example.com' });
  assert.equal(b.ok, true); assert.equal(b.token, a.token);
  assert.match(go(env, { op: 'signin', phone: '08031234567', email: 'other@example.com' }).error, /could not find/i);
  assert.match(go(env, { op: 'register', name: 'Ada Okafor', phone: '08031234567', email: 'different@example.com' }).error, /already registered/i);
  assert.match(go(env, { op: 'register', name: 'Bola Ade', phone: '08099999999', email: 'ada1@example.com' }).error, /already registered/i);
  assert.equal(go(env, { op: 'me', token: 'PM00001.' + '0'.repeat(32) }).signin, true);
});

test('a bot that fills the hidden field gets no account', () => {
  const env = fresh(); env.call('pm_setNow_', at(SAT + 'T10:00'));
  const r = reg(env, 1, { website: 'http://spam' });
  assert.equal(go(env, { op: 'me', token: r.token }).ok, false);
  assert.equal(env.sheets.PublicMockPeople.data.length, 1);
});

test('before Saturday 9am it waits; after Sunday 9pm it is closed for new starts', () => {
  const env = fresh(); env.call('pm_setNow_', at(SAT + 'T08:00'));
  const t = reg(env, 1).token;
  let v = go(env, { op: 'me', token: t }); assert.equal(v.state, 'wait'); assert.equal(v.weekend.sat, SAT);
  assert.equal(go(env, { op: 'start', token: t, combo: 'sci' }).ok, false);
  env.call('pm_setNow_', at('2026-12-13T21:30')); v = go(env, { op: 'me', token: t }); assert.equal(v.state, 'closed');
  assert.equal(go(env, { op: 'start', token: t, combo: 'sci' }).ok, false);
  env.call('pm_setNow_', at('2026-12-09T12:00')); v = go(env, { op: 'info' }); assert.equal(v.weekend.sat, SAT);   // a Wednesday points at the coming Saturday
});

test('the paper is 60 + 3x40, hides the answers, is the same for everyone, and shuffles options per person', () => {
  const env = fresh(); env.call('pm_setNow_', at(SAT + 'T10:00'));
  const t1 = reg(env, 1).token, t2 = reg(env, 2, { phone: '08041234567' }).token;
  const s = go(env, { op: 'start', token: t1, combo: 'eng' }); assert.equal(s.state, 'running');
  go(env, { op: 'start', token: t2, combo: 'eng' });
  const p1 = go(env, { op: 'paper', token: t1 }), p2 = go(env, { op: 'paper', token: t2 });
  assert.equal(p1.paper.length, 180);
  const by = {}; p1.paper.forEach(function (q) { by[q.s] = (by[q.s] || 0) + 1; assert.equal(q.k, undefined); assert.equal(q.e, undefined); assert.equal(q.o.length, 4); });
  assert.equal(by.English, 60); assert.equal(by.Mathematics, 40); assert.equal(by.Physics, 40); assert.equal(by.Chemistry, 40);
  assert.equal(JSON.stringify(Object.keys(by)), JSON.stringify(['English', 'Mathematics', 'Physics', 'Chemistry']));
  const setOf = function (p) { return p.paper.map(function (q) { return q.q; }).sort().join('|'); };
  assert.equal(setOf(p1), setOf(p2));
  assert.notEqual(JSON.stringify(p1.paper.map(function (q) { return q.o; })), JSON.stringify(p2.paper.map(function (q) { return q.o; })));
  assert.ok(Math.abs(p1.deadline - (at(SAT + 'T10:00') + 120 * 60000)) < 1000);
  assert.equal(env.sheets.PublicMockQs.data.length, 381);   // frozen once: English 60 + eight subjects of 40
});

test('submitting marks on the server, shows the score, ranks, mails, and blocks a second attempt', () => {
  const env = fresh(); env.call('pm_setNow_', at(SAT + 'T10:00'));
  const t1 = reg(env, 1).token, t2 = reg(env, 2, { phone: '08041234567', name: 'Bola Adeyemi', show: false }).token;
  go(env, { op: 'start', token: t1, combo: 'sci' }); go(env, { op: 'start', token: t2, combo: 'sci' });
  // read the right answers straight from the frozen sheet to build a perfect sitting for person 1
  const p1 = go(env, { op: 'paper', token: t1 });
  const rows = env.sheets.PublicMockQs.data.slice(1), right = {};
  rows.forEach(function (r) { right[r[1] + '|' + r[3] + '|' + r[4]] = r[5]; });
  const answers = {}; p1.paper.forEach(function (q) { answers[q.id] = q.o.indexOf(right[q.s + '|' + q.p + '|' + q.q]); });
  const r1 = go(env, { op: 'submit', token: t1, answers: answers, switches: 2 });
  assert.equal(r1.ok, true); assert.equal(r1.state, 'done');
  const v = go(env, { op: 'me', token: t1 }); assert.equal(v.state, 'done'); assert.equal(v.result.total, 400); assert.equal(v.result.rank, 1);
  assert.deepEqual(v.result.scores, [100, 100, 100, 100]);
  assert.equal(env.mail.length, 1); assert.match(env.mail[0].subject, /400 \/ 400/);
  const r2 = go(env, { op: 'submit', token: t2, answers: {} }); assert.equal(r2.ok, true);
  assert.equal(go(env, { op: 'me', token: t2 }).result.total, 0);
  assert.equal(go(env, { op: 'start', token: t1, combo: 'eng' }).state, 'done');          // no second sitting
  assert.equal(go(env, { op: 'paper', token: t1 }).ok, false);
  const b = go(env, { op: 'board', token: t2 });
  assert.equal(b.count, 2); assert.equal(b.top[0].name, 'Ada O.'); assert.equal(b.top[1].name, 'Anonymous'); assert.equal(b.mine.rank, 2);
  assert.equal(JSON.stringify(b).indexOf('@'), -1); assert.equal(JSON.stringify(b).indexOf('0803'), -1);
});

test('wrong, out-of-range and unknown answers are ignored; late answers are not saved', () => {
  const env = fresh(); env.call('pm_setNow_', at(SAT + 'T10:00'));
  const t = reg(env, 1).token; go(env, { op: 'start', token: t, combo: 'art' });
  assert.equal(go(env, { op: 'save', token: t, answers: { s0q0: 1, s0q1: 9, s9q1: 0, evil: 1, s1q2: -1, s2q3: 1.5 } }).ok, true);
  const saved = JSON.parse(env.sheets.PublicMockAttempts.data[1][7]); assert.deepEqual(saved, { s0q0: 1 });
  env.call('pm_setNow_', at(SAT + 'T12:05'));
  go(env, { op: 'save', token: t, answers: { s0q0: 2, s0q1: 2 } });
  assert.deepEqual(JSON.parse(env.sheets.PublicMockAttempts.data[1][7]), { s0q0: 1 });
});

test('when time runs out the saved answers are marked on the next request, and the sweep marks the rest', () => {
  const env = fresh(); env.call('pm_setNow_', at(SAT + 'T10:00'));
  const t = reg(env, 1).token; go(env, { op: 'start', token: t, combo: 'soc' });
  go(env, { op: 'save', token: t, answers: { s0q0: 0 } });
  env.call('pm_setNow_', at(SAT + 'T12:10'));
  assert.equal(env.call('publicMockSweep'), 1);
  assert.equal(go(env, { op: 'me', token: t }).state, 'done');
});

test('answer review opens only after the weekend is over, and shows the right answer and explanation', () => {
  const env = fresh(); env.call('pm_setNow_', at(SAT + 'T10:00'));
  const t = reg(env, 1).token; go(env, { op: 'start', token: t, combo: 'sci' }); go(env, { op: 'submit', token: t, answers: { s0q0: 0 } });
  assert.match(go(env, { op: 'review', token: t }).error, /weekend is over/i);
  env.call('pm_setNow_', at('2026-12-14T09:00'));
  const r = go(env, { op: 'review', token: t, weekend: SAT });
  assert.equal(r.ok, true); assert.equal(r.items.length, 180); assert.equal(typeof r.items[0].k, 'number');
  const v = go(env, { op: 'me', token: t }); assert.equal(v.state, 'wait'); assert.equal(v.weekend.sat, '2026-12-19'); assert.equal(v.history.length, 1); assert.equal(v.history[0].review, true);
  assert.equal(go(env, { op: 'board' }).weekend, SAT);   // Monday shows last weekend's board
});

test('an empty question bank gives a clear message and no sitting', () => {
  const env = createEnv(); env.run(SHIM); env.call('pm_setNow_', at(SAT + 'T10:00'));
  const t = reg(env, 1).token;
  const s = go(env, { op: 'start', token: t, combo: 'sci' });
  assert.equal(s.ok, false); assert.match(s.error, /not ready/i);
  assert.equal(env.sheets.PublicMockAttempts.data.length, 1);
});

test('real Google Sheets turns the weekend text into a date: the sitting must still be found', () => {
  const env = fresh(); env.call('pm_setNow_', at(SAT + 'T10:00'));
  const t = reg(env, 1).token; go(env, { op: 'start', token: t, combo: 'sci' });
  const asDate = function (sh) { sh.data.slice(1).forEach(function (r) { r[0] = new Date(Date.parse(r[0] + 'T00:00:00+01:00')); }); };
  asDate(env.sheets.PublicMockAttempts); asDate(env.sheets.PublicMockWeeks); asDate(env.sheets.PublicMockQs);
  env.run('CacheService.getScriptCache().removeAll && CacheService.getScriptCache().removeAll([])');
  const p = go(env, { op: 'paper', token: t }); assert.equal(p.ok, true); assert.equal(p.paper.length, 180);
  assert.equal(go(env, { op: 'me', token: t }).state, 'running');
  assert.equal(go(env, { op: 'submit', token: t, answers: { s0q0: 0 } }).ok, true);
  assert.equal(go(env, { op: 'me', token: t }).state, 'done');
  assert.equal(go(env, { op: 'board' }).count, 1);
});
