'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv } = require('./helpers/gas');

const at = (iso) => Date.parse(iso + ':00+01:00');
function world() {
  const env = createEnv();
  ['SHEETS', 'SK_SHEETS', 'ACD_SHEETS'].forEach(function (c) {
    const defs = env.run('JSON.parse(JSON.stringify(' + c + '))');
    Object.keys(defs).forEach(function (name) { if (!env.sheets[name]) { env.run('ss_().insertSheet(' + JSON.stringify(name) + ')'); env.sheets[name].data = [defs[name]]; } });
  });
  env.run('Utilities.parseDate = function (t) { var m = String(t).match(/(\\d{4})-(\\d\\d)-(\\d\\d)[T ](\\d\\d):(\\d\\d)(?::(\\d\\d))?/); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 1, +m[5], +(m[6] || 0))); }');
  return env;
}
function add(env, tab, obj) { env.run('ex_table_(' + JSON.stringify(tab) + ')'); const sh = env.sheets[tab], head = sh.data[0]; sh.data.push(head.map((h) => (obj[h] === undefined ? '' : obj[h]))); }
const setNow = (env, ms) => env.run('ex_now_ = function () { return ' + ms + '; }');
const list = (env, st) => env.run('JSON.parse(JSON.stringify(ex_studentList_(' + JSON.stringify(st) + ')))');
const start = (env, st, id) => { try { return env.run('JSON.parse(JSON.stringify(ex_studentStart_(' + JSON.stringify(st) + ', { examId: ' + JSON.stringify(id) + ' })))'); } catch (e) { return { error: String(e.message || e) }; } };

const RAB = { StudentID: 'HM-R', Name: 'Rabi Child', Level: 'Rābiʿah Ibtidā’iyyah', NextDue: '2099-01-01', Active: 'TRUE' };
const OTH = { StudentID: 'HM-T', Name: 'Other Child', Level: 'Thāniyah Ibtidā’iyyah', NextDue: '2099-01-01', Active: 'TRUE' };

function setup(level) {
  const env = world();
  ['Rābiʿah Ibtidā’iyyah', 'Thāniyah Ibtidā’iyyah'].forEach((lv, i) => {
    add(env, 'Exams', { ExamID: 'E' + i, Title: 'Fiqh', Subject: 'Fiqh', Level: lv, Start: '2026-12-03T20:00', Minutes: 40, State: 'Live', Kind: 'Exam' });
    add(env, 'ExamQuestions', { ExamID: 'E' + i, QID: 'q1', Type: 'mcq', Question: 'Q?', A: 'a', B: 'b', Correct: 'A', Marks: 1 });
  });
  return env;
}

test('Rābiʿah Ibtidāʾiyyah can start an exam they missed, any time before 22 December, with no approval', () => {
  const env = setup(); setNow(env, at('2026-12-13T09:30'));
  const x = list(env, RAB).exams[0];
  assert.equal(x.Status, 'open'); assert.equal(x.Anytime, true);
  const r = start(env, RAB, 'E0');
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.remainingSec - 40 * 60) <= 2, 'full 40 minutes from pressing Start');
  const sit = env.sheets.ExamSittings.data[1], h = env.sheets.ExamSittings.data[0];
  assert.equal(sit[h.indexOf('StudentID')], 'HM-R');
});

test('the last day, 21 December, is still open; 22 December is closed again', () => {
  const env = setup(); setNow(env, at('2026-12-21T23:50'));
  assert.equal(list(env, RAB).exams[0].Status, 'open');
  setNow(env, at('2026-12-22T00:00'));
  assert.equal(list(env, RAB).exams[0].Status, 'missed');
  assert.match(String(start(env, RAB, 'E0').error), /passed/i);
});

test('other levels are unchanged: they still miss the exam without a resit', () => {
  const env = setup(); setNow(env, at('2026-12-13T09:30'));
  assert.equal(list(env, OTH).exams[0].Status, 'missed');
  assert.match(String(start(env, OTH, 'E1').error), /passed/i);
});

test('a Published exam stays closed; a started exam resumes; a submitted one cannot be sat again', () => {
  const env = setup(); setNow(env, at('2026-12-13T09:30'));
  assert.equal(start(env, RAB, 'E0').ok, true);
  const h = env.sheets.ExamSittings.data[0], row = env.sheets.ExamSittings.data[1], started = row[h.indexOf('Started')];
  setNow(env, at('2026-12-13T09:40'));
  assert.equal(start(env, RAB, 'E0').ok, true);                       // reloading resumes the same sitting
  assert.equal(env.sheets.ExamSittings.data.length, 2); assert.equal(row[h.indexOf('Started')], started);
  row[h.indexOf('Submitted')] = '2026-12-13T09:41:00';
  assert.match(String(start(env, RAB, 'E0').error), /already submitted/i);
  const env2 = setup(); setNow(env2, at('2026-12-13T09:30'));
  env2.sheets.Exams.data[1][env2.sheets.Exams.data[0].indexOf('State')] = 'Published';
  const x = list(env2, RAB).exams.filter((e) => e.ExamID === 'E0')[0];
  assert.equal(x.Status, 'published'); assert.notEqual(x.Anytime, true);
  assert.match(String(start(env2, RAB, 'E0').error), /closed/i);
});
