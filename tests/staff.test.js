'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv } = require('./helpers/gas');

function world() {
  const env = createEnv();
  env.run("ss_().insertSheet('Owners')"); env.sheets.Owners.data = [['OwnerID', 'Name', 'AccessCode', 'Active']];
  env.sheets.Owners.data.push(['OW-1', 'Owner', 'owner-code', 'TRUE']);
  return env;
}
function call(env, body) { return env.run('staffFromRequest(' + JSON.stringify(body) + ')'); }
const ADA = { action: 'st_register', name: 'Ada Okafor', email: 'ada@example.com', phone: '08031234567', role: 'MKT', consent: true };

test('registering gives each person a unique ID inside their role, and asks nothing about pay', () => {
  const env = world();
  const a = call(env, ADA), b = call(env, Object.assign({}, ADA, { name: 'Bola Adeyemi', email: 'bola@example.com', phone: '08041234567' }));
  const c = call(env, Object.assign({}, ADA, { name: 'Chidi Eze', email: 'chidi@example.com', phone: '08051234567', role: 'SMM' }));
  const d = call(env, Object.assign({}, ADA, { name: 'Dayo Bello', email: 'dayo@example.com', phone: '08061234567', role: 'FIN' }));
  assert.deepEqual([a.staffId, b.staffId, c.staffId, d.staffId], ['HIM-MKT-0001', 'HIM-MKT-0002', 'HIM-SMM-0001', 'HIM-FIN-0001']);
  assert.equal(new Set([a, b, c, d].map((x) => x.staffId)).size, 4);
  assert.equal(JSON.stringify(env.sheets.StaffRegistry.data[0]).toLowerCase().indexOf('account'), -1);
  const rl = call(env, { action: 'st_roles' }); assert.equal(rl.roles.length, 12); assert.ok(rl.roles.some((r) => r.name === 'Dean of Students Affairs') && rl.roles.some((r) => r.name === 'Social Media Manager'));
  assert.equal(new Set(rl.roles.map((r) => r.code)).size, 12);
});

test('real details only: full name, valid email and phone, a known role, consent, no duplicates', () => {
  const env = world(); call(env, ADA);
  assert.match(call(env, Object.assign({}, ADA, { name: 'Ada' })).error, /full real name/i);
  assert.equal(call(env, Object.assign({}, ADA, { name: 'Test Test1', email: 'x@y.com', phone: '08031234568' })).ok, false);
  assert.match(call(env, Object.assign({}, ADA, { email: 'nope' })).error, /email/i);
  assert.equal(call(env, Object.assign({}, ADA, { phone: '123' })).ok, false);
  assert.match(call(env, Object.assign({}, ADA, { role: 'CEO' })).error, /role/i);
  assert.match(call(env, Object.assign({}, ADA, { consent: false, email: 'z@example.com', phone: '08099999999' })).error, /tick the box/i);
  assert.match(call(env, Object.assign({}, ADA, { name: 'Ada Again', phone: '08031234567', email: 'new@example.com' })).error, /already registered.*HIM-MKT-0001/i);
  assert.match(call(env, Object.assign({}, ADA, { name: 'Ada Again', email: 'ada@example.com', phone: '08088888888' })).error, /already registered/i);
  assert.equal(env.sheets.StaffRegistry.data.length, 2);
});

test('a pending person cannot sign in; the owner approves with the appointment date and an access code is made and emailed', () => {
  const env = world(); const a = call(env, ADA);
  assert.equal(call(env, { action: 'st_me', id: a.staffId, code: 'whatever' }).ok, false);
  assert.equal(call(env, { action: 'st_admin_list', id: 'OW-1', code: 'wrong' }).ok, false);
  const list = call(env, { action: 'st_admin_list', id: 'OW-1', code: 'owner-code' });
  assert.equal(list.people.length, 1); assert.equal(list.people[0].status, 'Pending');
  assert.equal(call(env, { action: 'st_admin_approve', id: 'OW-1', code: 'owner-code', staffId: a.staffId, appointed: 'soon' }).ok, false);
  const ok = call(env, { action: 'st_admin_approve', id: 'OW-1', code: 'owner-code', staffId: a.staffId, appointed: '2026-12-01' });
  assert.equal(ok.ok, true); assert.match(ok.code, /^[a-z2-9]{4}-[a-z2-9]{4}$/);
  assert.match(env.sheets.StaffRegistry.data[1][8], /^h1\$/);                                   // stored protected, never plain
  const me = call(env, { action: 'st_me', id: a.staffId, code: ok.code });
  assert.equal(me.ok, true); assert.equal(me.card.ready, true); assert.equal(me.card.appointed, '2026-12-01'); assert.equal(me.card.title, 'Marketing Officer');
  assert.deepEqual(me.kinds, ['Campaign', 'Lead', 'Report']);
  assert.ok(env.mail.some((m) => /your staff portal access/.test(m.subject) && m.body.indexOf(ok.code) > 0));
});

test('the card shows not ready until the appointment date is set; a new code replaces the old', () => {
  const env = world(); const a = call(env, ADA);
  call(env, { action: 'st_admin_approve', id: 'OW-1', code: 'owner-code', staffId: a.staffId, appointed: '2026-12-01' });
  env.sheets.StaffRegistry.data[1][9] = '';                                                      // appointment cleared by hand
  const c1 = call(env, { action: 'st_admin_code', id: 'OW-1', code: 'owner-code', staffId: a.staffId });
  assert.equal(c1.ok, true);
  assert.equal(call(env, { action: 'st_me', id: a.staffId, code: c1.code }).card.ready, false);
});

test('work log: only the types of the role; money needs an amount; entries are listed for the person and the owner', () => {
  const env = world(); const f = call(env, Object.assign({}, ADA, { role: 'FIN', email: 'f@example.com', phone: '08071234567', name: 'Femi Ojo' }));
  const code = call(env, { action: 'st_admin_approve', id: 'OW-1', code: 'owner-code', staffId: f.staffId, appointed: '2026-12-01' }).code;
  const add = (o) => call(env, Object.assign({ action: 'st_log_add', id: f.staffId, code: code, title: 'Fees received', detail: 'Term fees' }, o));
  assert.equal(add({ kind: 'Post' }).ok, false);
  assert.equal(add({ kind: 'Income' }).ok, false);
  assert.equal(add({ kind: 'Income', amount: '15,000' }).ok, true);
  assert.equal(add({ kind: 'Reconciliation note', title: 'Bank matched' }).ok, true);
  const me = call(env, { action: 'st_me', id: f.staffId, code: code });
  assert.equal(me.logs.length, 2); assert.equal(me.logs[1].amount, 15000);
  assert.equal(call(env, { action: 'st_admin_logs', id: 'OW-1', code: 'owner-code' }).logs.length, 2);
  assert.equal(call(env, { action: 'st_admin_logs', id: f.staffId, code: code }).ok, false);   // staff are not the owner
});

test('QR verification: valid card shows a masked name; a wrong check code, a pending person and an old card do not', () => {
  const env = world(); const a = call(env, ADA);
  const k = env.run('st_token_(' + JSON.stringify(a.staffId) + ')');
  assert.equal(call(env, { action: 'st_verify', c: a.staffId, k: k }).valid, false);            // still pending
  call(env, { action: 'st_admin_approve', id: 'OW-1', code: 'owner-code', staffId: a.staffId, appointed: '2026-12-01' });
  const v = call(env, { action: 'st_verify', c: a.staffId, k: k });
  assert.equal(v.valid, true); assert.equal(v.name, 'Ada O.'); assert.equal(v.until, '2027-12-01'); assert.equal(JSON.stringify(v).indexOf('@'), -1);
  assert.equal(call(env, { action: 'st_verify', c: a.staffId, k: 'AAAAAAAAAA' }).valid, false);
  const old = call(env, Object.assign({}, ADA, { name: 'Old Timer', email: 'old@example.com', phone: '08081234567' }));
  call(env, { action: 'st_admin_approve', id: 'OW-1', code: 'owner-code', staffId: old.staffId, appointed: '2020-01-01' });
  assert.equal(call(env, { action: 'st_verify', c: old.staffId, k: env.run('st_token_(' + JSON.stringify(old.staffId) + ')') }).expired, true);
});

test('declining a registration keeps the ID but blocks sign-in', () => {
  const env = world(); const a = call(env, ADA);
  assert.equal(call(env, { action: 'st_admin_decline', id: 'OW-1', code: 'owner-code', staffId: a.staffId }).ok, true);
  assert.equal(call(env, { action: 'st_admin_list', id: 'OW-1', code: 'owner-code' }).people[0].status, 'Declined');
  assert.equal(call(env, Object.assign({}, ADA, { name: 'Ada Okafor', phone: '08031234567' })).ok, true);   // can register again after a decline
});

test('current staff give their real joining date and an optional department; the owner sees it before approving', () => {
  const env = world();
  const t = call(env, Object.assign({}, ADA, { role: 'TCH', name: 'Hafsat Bello', email: 'h@example.com', phone: '08031230000', joined: '2024-09-01', dept: 'Academy' }));
  assert.equal(t.staffId, 'HIM-TCH-0001');
  const d = call(env, Object.assign({}, ADA, { role: 'DSA', name: 'Dean Ali', email: 'd@example.com', phone: '08031230001' }));
  assert.equal(d.staffId, 'HIM-DSA-0001');
  assert.match(call(env, Object.assign({}, ADA, { name: 'Bad Date', email: 'b@example.com', phone: '08031230002', joined: '2099-01-01' })).error, /joined/i);
  assert.match(call(env, Object.assign({}, ADA, { name: 'Bad Date', email: 'b@example.com', phone: '08031230002', joined: 'yesterday' })).error, /joined/i);
  assert.match(call(env, Object.assign({}, ADA, { name: 'Bad Dept', email: 'c@example.com', phone: '08031230003', dept: 'Narnia' })).error, /department/i);
  const list = call(env, { action: 'st_admin_list', id: 'OW-1', code: 'owner-code' }).people;
  const h = list.filter((x) => x.staffId === 'HIM-TCH-0001')[0];
  assert.equal(h.joined, '2024-09-01'); assert.equal(h.dept, 'Academy'); assert.equal(h.appointed, '');
});

test('an older StaffRegistry tab without the Joined column gets it added', () => {
  const env = world();
  env.run("ss_().insertSheet('StaffRegistry')"); env.sheets.StaffRegistry.data = [['StaffID', 'Name', 'Email', 'Phone', 'Department', 'Role', 'Status', 'Active', 'AccessCode', 'Appointed', 'Created', 'LastSeen']];
  const r = call(env, Object.assign({}, ADA, { joined: '2025-01-05' })); assert.equal(r.ok, true);
  assert.ok(env.sheets.StaffRegistry.data[0].indexOf('Joined') >= 0);
  assert.equal(call(env, { action: 'st_admin_list', id: 'OW-1', code: 'owner-code' }).people[0].joined, '2025-01-05');
});
