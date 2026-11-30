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
  for (const [name, amount] of [['Madrasah — Idaadiyyah', 18000], ['Madrasah — Idaadiyyah + Hifdh', 28000]]) {
    assert.deepEqual(plans[name], [amount, '/mo'], name);
    assert.ok(checkout.includes("'" + name + "':") && new RegExp(name.replace(/[+]/g, '\\+') + "'?:\\s*\\{ amount: " + amount).test(checkout), 'checkout.mjs ' + name);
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
