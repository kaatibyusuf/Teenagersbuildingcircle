'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');

const SECRET = 'whsec_test_secret_value';
const body = (over) => JSON.stringify(Object.assign({ id: 'evt_1', type: 'collection.succeeded', created_at: '2026-12-28T10:00:00Z',
  data: { status: 'SUCCEEDED', amount: '5000', currency: 'NGN', checkout_id: 'chk_1', charge_id: 'chg_1', reference: 'FEE-ABC-x1', metadata: { ref: 'FEE-ABC', kind: 'fee', studentId: 'HM-0001' }, customer: { email: 'p@example.com' } } }, over));
const req = (raw, nowSec, bad) => {
  const t = String(nowSec), sig = crypto.createHmac('sha256', SECRET).update(t + '.' + raw).digest('hex');
  return new Request('https://x/api/bachs-webhook', { method: 'POST', body: raw, headers: { 'x-bachs-signature-v2': 't=' + t + ',v1=' + (bad ? 'deadbeef' : sig) } });
};
function fakeDb(failInsert) {
  const rows = new Map();
  return { rows, async query(sql, p) {
    if (/^\s*insert into card_events/i.test(sql)) { if (failInsert) throw new Error('db down'); if (rows.has(p[0])) return []; rows.set(p[0], { event_id: p[0], record: JSON.parse(p[7]), forwarded_at: null, forward_result: '' }); return [{ event_id: p[0] }]; }
    if (/^\s*update card_events set forwarded_at/i.test(sql)) { const r = rows.get(p[0]); r.forwarded_at = new Date(); r.forward_result = p[1]; return []; }
    if (/^\s*update card_events set forward_result/i.test(sql)) { rows.get(p[0]).forward_result = p[1]; return []; }
    if (/select forwarded_at/i.test(sql)) { const r = rows.get(p[0]); return r ? [{ forwarded_at: r.forwarded_at }] : []; }
    if (/applied_at is null/i.test(sql)) return [];
    if (/forwarded_at is null/i.test(sql)) return [...rows.values()].filter((r) => !r.forwarded_at);
    throw new Error('unexpected sql ' + sql);
  } };
}
const NOW = 1798452000000, nowSec = Math.floor(NOW / 1000);
const down = async () => ({ status: 200, json: async () => { throw new Error('not json'); } });   // Google's suspension page
const up = async () => ({ status: 200, json: async () => ({ ok: true, result: 'Confirmed' }) });
let core;
test.before(async () => { core = await import('../frontend/api/_lib/bachs-core.mjs'); });

test('bad signature is refused', async () => {
  const r = await core.handleWebhook(req(body(), nowSec, true), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db: fakeDb(), now: NOW, appsSecret: 'a' });
  assert.equal(r.status, 400);
});
test('other event types are ignored with 200', async () => {
  const r = await core.handleWebhook(req(body({ type: 'collection.failed' }), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db: fakeDb(), now: NOW, appsSecret: 'a' });
  assert.equal(r.status, 200);
});
test('Apps Script down: payment is stored, Bachs still gets 200, not marked forwarded', async () => {
  const db = fakeDb();
  const r = await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: down });
  assert.equal(r.status, 200);
  assert.equal(db.rows.size, 1);
  assert.equal(db.rows.get('evt_1').forwarded_at, null);
  assert.match(db.rows.get('evt_1').forward_result, /said no|unreachable/);
});
test('Apps Script throws: still stored and 200', async () => {
  const db = fakeDb();
  const r = await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: async () => { throw new Error('boom'); } });
  assert.equal(r.status, 200); assert.equal(db.rows.size, 1);
});
test('Apps Script up: stored and marked forwarded; the secret is not stored in the record', async () => {
  const db = fakeDb();
  const r = await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: up });
  assert.equal(r.status, 200);
  assert.ok(db.rows.get('evt_1').forwarded_at);
  assert.equal(db.rows.get('evt_1').record.secret, '');
  assert.equal(db.rows.get('evt_1').record.ref, 'FEE-ABC');
});
test('the secret IS sent to Apps Script', async () => {
  let sent; const db = fakeDb();
  await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'shared', fetch: async (u, o) => { sent = JSON.parse(o.body); return up(); } });
  assert.equal(sent.secret, 'shared'); assert.equal(sent.action, 'cardPayment');
});
test('the same event twice is stored once, and a forwarded one is not sent again', async () => {
  const db = fakeDb(); let calls = 0; const f = async () => { calls++; return up(); };
  await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: f });
  await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: f });
  assert.equal(db.rows.size, 1); assert.equal(calls, 1);
});
test('a duplicate that was never forwarded is retried', async () => {
  const db = fakeDb(); let calls = 0;
  await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: down });
  await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: async () => { calls++; return up(); } });
  assert.equal(calls, 1); assert.ok(db.rows.get('evt_1').forwarded_at);
});
test('database failure returns 500 so Bachs retries', async () => {
  const r = await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db: fakeDb(true), now: NOW, appsSecret: 'a', fetch: up });
  assert.equal(r.status, 500);
});
test('no APPS_SCRIPT_SECRET: stored, 200', async () => {
  const db = fakeDb();
  const r = await core.handleWebhook(req(body(), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: '' });
  assert.equal(r.status, 200); assert.equal(db.rows.size, 1);
});
test('old signature header pair still works', async () => {
  const raw = body(), t = String(nowSec), sig = crypto.createHmac('sha256', SECRET).update(t + '.' + raw).digest('hex');
  const rq = new Request('https://x', { method: 'POST', body: raw, headers: { 'x-bachs-timestamp': t, 'x-bachs-signature': sig } });
  const r = await core.handleWebhook(rq, { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db: fakeDb(), now: NOW, appsSecret: '' });
  assert.equal(r.status, 200);
});
test('a stale timestamp is refused', async () => {
  const r = await core.handleWebhook(req(body(), nowSec - 4000), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db: fakeDb(), now: NOW, appsSecret: '' });
  assert.equal(r.status, 400);
});
test('replay sends stored payments once Google is back, and stops early while it is still down', async () => {
  const db = fakeDb();
  await core.handleWebhook(req(body({ id: 'evt_a' }), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: async () => { throw new Error('x'); } });
  await core.handleWebhook(req(body({ id: 'evt_b' }), nowSec), { applyFee: async () => ({ ok: true, result: 'x' }), secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: async () => { throw new Error('x'); } });
  let r = await core.replayPending({ db, appsSecret: 'a', fetch: async () => { throw new Error('x'); } });
  assert.equal(r.tried, 2); assert.equal(r.recorded, 0); assert.equal(r.results.length, 1);   // stopped after the first unreachable
  r = await core.replayPending({ db, appsSecret: 'a', fetch: up });
  assert.equal(r.recorded, 2);
  r = await core.replayPending({ db, appsSecret: 'a', fetch: up });
  assert.equal(r.tried, 0);
});
test('a Nuur payment on the same Bachs account is ignored: not stored, not sent to the sheet', async () => {
  const db = fakeDb(); let calls = 0;
  const raw = body({ data: { status: 'SUCCEEDED', amount: '3000', currency: 'NGN', checkout_id: 'chk_n', charge_id: 'ch_n', metadata: { app: 'nuur-reading', signup_id: '7', month: 'Month 3' }, customer: { email: 'r@example.com' } } });
  const r = await core.handleWebhook(req(raw, nowSec), { applyFee: async () => { calls++; return { ok: true, result: 'x' }; }, secret: SECRET, db, now: NOW, appsSecret: 'a', fetch: async () => { calls++; return up(); } });
  assert.equal(r.status, 200); assert.equal(db.rows.size, 0); assert.equal(calls, 0);
});
test('the bootcamp gender reaches the record', () => {
  assert.equal(core.buildRecord({ data: { metadata: { gender: 'f' } } }, '').gender, 'f');
  assert.equal(core.buildRecord({ data: {} }, '').gender, '');
});
