'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv } = require('./helpers/gas');

function world() {
  const env = createEnv();
  ['SHEETS', 'SK_SHEETS', 'ACD_SHEETS'].forEach(function (c) {
    const defs = env.run('JSON.parse(JSON.stringify(' + c + '))');
    Object.keys(defs).forEach(function (n) { if (!env.sheets[n]) { env.run('ss_().insertSheet(' + JSON.stringify(n) + ')'); env.sheets[n].data = [defs[n]]; } });
  });
  env.run("ss_().insertSheet('Deans')"); env.sheets.Deans.data = [env.run('DN_HEAD')];
  env.run("ss_().insertSheet('Owners')"); env.sheets.Owners.data = [env.run('OW_HEAD')];
  add(env, 'Deans', { DeanID: 'DN-001', Name: 'DSA', AccessCode: 'dean-code-1', Active: 'TRUE' });
  add(env, 'Owners', { OwnerID: 'OW-001', Name: 'Owner', AccessCode: 'owner-code-1', Active: 'TRUE' });
  const S = (id, name, level, teacher, extra) => add(env, 'Students', Object.assign({ StudentID: id, Name: name, AccessCode: 'code-' + id, Level: level, Plan: 'Standard', Teacher: teacher, NextDue: '2099-01-01', Active: 'TRUE' }, extra || {}));
  S('HM-0001', 'Aminah Yusuf', 'Rābiʿah Ibtidā’iyyah', 'Ustadh Ali');
  S('HM-0002', 'Bilal Musa', 'Rābiʿah Ibtidā’iyyah', 'Ustadh Ali');
  S('HM-0003', 'Chidi Okoro', 'Awwal Ibtidā’iyyah', 'Ustadh Bello');
  S('HM-0004', 'Dawud Lawal', 'Awwal Ibtidā’iyyah', 'Ustadh Ali');                            // other level, same teacher
  S('HM-0005', 'Late Child', 'Rābiʿah Ibtidā’iyyah', 'Ustadh Ali', { NextDue: '2020-01-01' });
  S('HM-0006', 'No Hifdh', 'Rābiʿah Ibtidā’iyyah', 'Ustadh Ali', { Plan: 'Idaadiyyah (Group)' });
  return env;
}
function add(env, tab, obj) { const sh = env.sheets[tab], head = sh.data[0]; sh.data.push(head.map((h) => obj[h] === undefined ? '' : obj[h])); }
const sc = (env, n, action, extra) => env.run('studentChatFromRequest(' + JSON.stringify(Object.assign({ action, id: 'HM-000' + n, code: 'code-HM-000' + n }, extra)) + ')');
const dean = (env, action, extra) => env.run('deanFromRequest(' + JSON.stringify(Object.assign({ action, id: 'DN-001', code: 'dean-code-1' }, extra)) + ')');
const own = (env, action, extra) => env.run('ownerFromRequest(' + JSON.stringify(Object.assign({ action, id: 'OW-001', code: 'owner-code-1' }, extra)) + ')');


function setupGroup(env, kind, ids, name) {
  const r = dean(env, 'dean_scnew', { name: name || 'Rabi class', kind: kind || 'class', level: 'Rābiʿah Ibtidā’iyyah', memberIds: ids || ['HM-0001', 'HM-0002'] });
  assert.equal(r.ok, true, JSON.stringify(r)); return r.groupId;
}
test('only the Dean makes groups and chooses who is in them', () => {
  const env = world();
  assert.equal(sc(env, 1, 'sc_create', { name: 'Mine', memberIds: [] }).ok, false, 'a student cannot make a group');
  assert.equal(own(env, 'ow_scnew', { name: 'Owner group', memberIds: [] }).ok, false, 'nor can the Owner');
  assert.equal(dean(env, 'dean_scnew', { name: 'x', memberIds: [] }).ok, false, 'a name is needed');
  const gid = setupGroup(env);
  assert.equal(sc(env, 1, 'sc_list').groups.length, 1);
  assert.equal(sc(env, 3, 'sc_list').groups.length, 0, 'a student who was not added sees nothing');
  assert.equal(sc(env, 1, 'sc_add', { groupId: gid, memberIds: ['HM-0003'] }).ok, false, 'a student cannot add');
  assert.equal(sc(env, 1, 'sc_close', { groupId: gid }).ok, false);
  assert.equal(sc(env, 1, 'sc_leave', { groupId: gid }).ok, false);
  assert.equal(own(env, 'ow_scadd', { groupId: gid, memberIds: ['HM-0003'] }).ok, false, 'the Owner does not change members');
  assert.equal(dean(env, 'dean_scadd', { groupId: gid, memberIds: ['HM-0003', 'HM-0003'] }).members.length, 3);
  assert.equal(dean(env, 'dean_scadd', { groupId: gid, memberIds: ['HM-9999'] }).ok, false, 'an unknown student is refused');
  assert.equal(dean(env, 'dean_screname', { groupId: gid, name: 'Rabi 2' }).group.Name, 'Rabi 2');
  assert.equal(dean(env, 'dean_scremove', { groupId: gid, studentId: 'HM-0003' }).members.length, 2);
});
test('the Dean lists the students and a hifdh group takes only hifdh students', () => {
  const env = world();
  const ppl = dean(env, 'dean_scpeople');
  assert.equal(ppl.ok, true); assert.equal(ppl.people.length, 6); assert.equal(ppl.people.find((x) => x.id === 'HM-0006').hifdh, false);
  assert.equal(own(env, 'ow_scpeople').ok, false);
  assert.equal(dean(env, 'dean_scnew', { name: 'Hifdh circle', kind: 'hifdh', memberIds: ['HM-0001', 'HM-0006'] }).ok, false);
  assert.equal(dean(env, 'dean_scnew', { name: 'Hifdh circle', kind: 'hifdh', memberIds: ['HM-0001', 'HM-0004'] }).ok, true);
});
test('members chat; links, blanks and strangers are refused; polling is quiet until something is new', () => {
  const env = world(), gid = setupGroup(env);
  assert.equal(sc(env, 3, 'sc_open', { groupId: gid }).ok, false, 'a non-member cannot read');
  assert.equal(sc(env, 3, 'sc_send', { groupId: gid, body: 'hi' }).ok, false);
  const first = sc(env, 2, 'sc_open', { groupId: gid });
  assert.equal(sc(env, 2, 'sc_poll', { groupId: gid, v: first.v }).same, true);
  assert.equal(sc(env, 2, 'sc_send', { groupId: gid, body: 'Assalaamu alaykum, is the test on Monday?' }).ok, true);
  const next = sc(env, 1, 'sc_poll', { groupId: gid, v: first.v });
  assert.equal(next.messages.length, 1); assert.equal(next.messages[0].Name, 'Bilal Musa');
  assert.equal(sc(env, 2, 'sc_send', { groupId: gid, body: 'see https://example.com now' }).ok, false);
  assert.equal(sc(env, 2, 'sc_send', { groupId: gid, body: 'visit mysite.com' }).ok, false);
  assert.equal(sc(env, 2, 'sc_send', { groupId: gid, body: '   ' }).ok, false);
});
test('a student deletes only their own message, the fee lock holds, and the rate limit holds', () => {
  const env = world(), gid = setupGroup(env, 'class', ['HM-0001', 'HM-0002', 'HM-0005']);
  sc(env, 1, 'sc_send', { groupId: gid, body: 'mine' }); sc(env, 2, 'sc_send', { groupId: gid, body: 'theirs' });
  const m = sc(env, 1, 'sc_open', { groupId: gid }).messages;
  assert.equal(sc(env, 1, 'sc_delmsg', { msgId: m[1].MsgID }).ok, false);
  assert.equal(sc(env, 1, 'sc_delmsg', { msgId: m[0].MsgID }).ok, true);
  assert.equal(sc(env, 2, 'sc_open', { groupId: gid }).messages[0].Body, '');
  const late = sc(env, 5, 'sc_list'); assert.equal(late.ok, false); assert.equal(late.locked, true);
  let ok = 0; for (let i = 0; i < 25; i++) if (sc(env, 2, 'sc_send', { groupId: gid, body: 'm' + i }).ok) ok++;
  assert.equal(ok, 19, 'twenty a minute, counting the one already sent');
});
test('the Dean and the Owner read every group, remove a message, and only the Dean closes a group', () => {
  const env = world(), gid = setupGroup(env);
  sc(env, 2, 'sc_send', { groupId: gid, body: 'something unkind' });
  assert.equal(dean(env, 'dean_scgroups').groups.length, 1); assert.equal(own(env, 'ow_scgroups').canEdit, false); assert.equal(dean(env, 'dean_scgroups').canEdit, true);
  const r = own(env, 'ow_scread', { groupId: gid });
  assert.equal(r.messages[0].Body, 'something unkind');
  assert.equal(own(env, 'ow_scdelmsg', { msgId: r.messages[0].MsgID }).ok, true);
  assert.equal(sc(env, 1, 'sc_open', { groupId: gid }).messages[0].Body, '', 'students no longer see the text');
  assert.equal(dean(env, 'dean_scread', { groupId: gid }).messages[0].Body, 'something unkind', 'staff still do');
  assert.equal(own(env, 'ow_scclose', { groupId: gid, open: false }).ok, false);
  assert.equal(dean(env, 'dean_scclose', { groupId: gid, open: false }).ok, true);
  assert.equal(sc(env, 1, 'sc_list').groups.length, 0);
  assert.equal(sc(env, 1, 'sc_send', { groupId: gid, body: 'x' }).ok, false);
  assert.equal(dean(env, 'dean_scclose', { groupId: gid, open: true }).ok, true);
  assert.equal(sc(env, 1, 'sc_list').groups.length, 1);
});
