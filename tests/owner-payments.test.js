'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv } = require('./helpers/gas');

function world() {
  const env = createEnv();
  const defs = env.run('JSON.parse(JSON.stringify(SHEETS))');
  Object.keys(defs).forEach((name) => { if (!env.sheets[name]) { env.run('ss_().insertSheet(' + JSON.stringify(name) + ')'); env.sheets[name].data = [defs[name]]; } });
  env.run("ss_().insertSheet('Enrolments')"); env.sheets.Enrolments.data = [env.run('EN_HEADERS.slice()')];
  return env;
}
function add(env, tab, obj) { const sh = env.sheets[tab], head = sh.data[0]; sh.data.push(head.map((h) => (obj[h] === undefined ? '' : obj[h]))); }
const pending = (env) => JSON.parse(env.run('JSON.stringify(ow_payload_({ OwnerID: "OW-1", Name: "Owner" }).enrol.pending.map(function (x) { return x.Ref; }))'));

test('an enrolment stops being "waiting" once its payment is confirmed or it has an account', () => {
  const env = world();
  const today = env.run('today_()');
  add(env, 'Enrolments', { Ref: 'E-1', Submitted: today, Status: 'Receipt sent', StudentName: 'Waiting Child', Plan: 'Madrasah — Hifdh Only (Personal)', Programme: 'Madrasah' });
  add(env, 'Enrolments', { Ref: 'E-2', Submitted: today, Status: 'Receipt sent', StudentName: 'Paid Child', Plan: 'Madrasah — Hifdh Only (Personal)', Programme: 'Madrasah' });
  add(env, 'Enrolments', { Ref: 'E-3', Submitted: today, Status: 'Receipt sent', StudentID: 'HM-0900', StudentName: 'Has Account', Plan: 'Madrasah — Hifdh Only (Personal)', Programme: 'Madrasah' });
  assert.deepEqual(pending(env).sort(), ['E-1', 'E-2']);   // E-3 already has an account
  add(env, 'Payments', { PaymentID: 'P-1', StudentID: 'HM-0901', Date: today, Amount: 20000, Reference: 'E-2', Status: 'Confirmed' });
  assert.deepEqual(pending(env), ['E-1']);
});

test('the Owner page cannot confirm or reject a payment', () => {
  const env = world();
  const r = env.run("ow_enrolConfirm_ ? { ok: false } : null");
  assert.ok(r);   // the helper stays for the Dean
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'backend', 'Owner.gs'), 'utf8');
  assert.match(src, /a === 'ow_enrolconfirm' \|\| a === 'ow_enrolreject'\) r = \{ ok: false/);
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'frontend', 'owner.html'), 'utf8');
  assert.ok(!/ow_enrolconfirm|Confirm payment/.test(html));
});
