'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createEnv } = require('./helpers/gas');

test('Idaadiyyah plans are priced in the backend and match the checkout prices', () => {
  const env = createEnv();
  const plans = JSON.parse(env.run("JSON.stringify(EN_PLANS)"));
  const checkout = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'api', 'checkout.mjs'), 'utf8');
  for (const [name, amount] of [['Madrasah — Idaadiyyah (Personal)', 25000], ['Madrasah — Idaadiyyah + Hifdh (Personal)', 35000], ['Madrasah — Idaadiyyah (Group)', 20000], ['Madrasah — Idaadiyyah + Hifdh (Group)', 25000]]) {
    assert.deepEqual(plans[name], [amount, '/mo'], name);
    assert.ok(checkout.includes("'" + name + "':") && new RegExp(name.replace(/[+()]/g, '\\$&') + "'?:\\s*\\{ amount: " + amount).test(checkout), 'checkout.mjs ' + name);
  }
});

test('every plan in checkout.mjs is priced the same in the backend', () => {
  const env = createEnv();
  const plans = JSON.parse(env.run("JSON.stringify(EN_PLANS)"));
  const checkout = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'api', 'checkout.mjs'), 'utf8');
  const re = /'((?:Madrasah|Academy|Teenagers)[^']*)':\s*\{ amount: (\d+)/g; let m, n = 0;
  while ((m = re.exec(checkout))) { n++; assert.ok(plans[m[1]], 'missing in Enrol.gs: ' + m[1]); assert.equal(plans[m[1]][0], Number(m[2]), m[1]); }
  assert.ok(n >= 10);
});

test('the naira sign is written as NGN in an email subject but kept in the body', () => {
  const env = createEnv();
  env.run("mail_({ to: 'a@b.com', subject: 'Himaayah Schools: you earned \\u20A65,000', body: 'You earned \\u20A65,000' })");
  const m = env.mail[env.mail.length - 1];
  assert.equal(m.subject, 'Himaayah Schools: you earned NGN 5,000');
  assert.ok(String(m.body).includes('₦5,000'));
});

test('the registration fee is still 3,000 and the private and general Idaadiyyah plans are told apart', () => {
  const env = createEnv();
  assert.equal(env.run('EN_REG_FEE'), 3000);
  const tk = (plan) => JSON.parse(env.run('JSON.stringify(st_track_({ Plan: ' + JSON.stringify(plan) + ', Level: "Awwal" }))'));
  assert.deepEqual(tk('Madrasah \u2014 Idaadiyyah (Group)'), { hifdh: false, mode: 'group' });
  assert.deepEqual(tk('Madrasah \u2014 Idaadiyyah + Hifdh (Group)'), { hifdh: true, mode: 'group' });
  assert.deepEqual(tk('Madrasah \u2014 Idaadiyyah (Personal)'), { hifdh: false, mode: 'private' });
  assert.deepEqual(tk('Madrasah \u2014 Idaadiyyah + Hifdh (Personal)'), { hifdh: true, mode: 'private' });
  assert.deepEqual(tk('Madrasah \u2014 Full Madrasah (Group, hifdh completed elsewhere)'), { hifdh: false, mode: 'group' });
  assert.deepEqual(tk('Madrasah \u2014 Hifdh Only (Personal)'), { hifdh: true, mode: 'private' });
  assert.deepEqual(tk(''), { hifdh: true, mode: '' });   // no plan on record: nothing is hidden
});

test('a student who did not register for hifdh is sent nothing about hifdh', () => {
  const env = createEnv();
  const defs = env.run('JSON.parse(JSON.stringify(SHEETS))');
  Object.keys(defs).forEach((name) => { if (!env.sheets[name]) { env.run('ss_().insertSheet(' + JSON.stringify(name) + ')'); env.sheets[name].data = [defs[name]]; } });
  const add = (tab, obj) => { const sh = env.sheets[tab], head = sh.data[0]; sh.data.push(head.map((h) => (obj[h] === undefined ? '' : obj[h]))); };
  add('Students', { StudentID: 'HM-0101', Name: 'No Hifdh', AccessCode: 'c1', Level: 'Awwal', Plan: 'Madrasah — Idaadiyyah (Group)', Juz: 12, CurrentSurah: 'Al-Baqarah', Active: 'TRUE' });
  add('Students', { StudentID: 'HM-0102', Name: 'With Hifdh', AccessCode: 'c2', Level: 'Awwal', Plan: 'Madrasah — Idaadiyyah + Hifdh (Personal)', Juz: 12, CurrentSurah: 'Al-Baqarah', Active: 'TRUE' });
  add('Hifdh', { StudentID: 'HM-0101', Surah: 'An-Nas', Status: 'Memorised' });
  add('Hifdh', { StudentID: 'HM-0102', Surah: 'An-Nas', Status: 'Memorised' });
  add('Results', { StudentID: 'HM-0101', Date: '2026-11-01', Type: 'Hifdh test', Subject: 'Juz Amma', Score: 9, OutOf: 10 });
  add('Results', { StudentID: 'HM-0101', Date: '2026-11-02', Type: 'Test', Subject: 'Tajweed', Score: 8, OutOf: 10 });
  const get = (i) => env.run("payload_(table_('Students').rows[" + i + "])");
  const rows = JSON.parse(env.run("JSON.stringify(table_('Students').rows.map(function (r) { return String(r.StudentID); }))"));
  const no = get(rows.indexOf('HM-0101')), yes = get(rows.indexOf('HM-0102'));
  assert.deepEqual(no.track, { hifdh: false, mode: 'group' });
  assert.deepEqual(no.hifdh, []); assert.deepEqual(no.murajaah, []);
  assert.equal(no.student.Juz, 0); assert.equal(no.student.CurrentSurah, '');
  assert.equal(no.routine.enabled, false); assert.equal(no.recordings.enabled, false);
  assert.deepEqual(no.results.map((r) => r.Type), ['Test']);
  assert.equal(yes.track.mode, 'private');
  assert.equal(yes.hifdh.length, 1); assert.equal(yes.student.Juz, 12);
});
