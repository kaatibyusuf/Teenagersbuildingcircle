// Logic for the Bachs payment webhook (api/bachs-webhook.mjs) and the replay (api/payments-replay.mjs).
// A verified payment is stored in the Supabase table card_events FIRST. Only then is the sheet (Apps Script) tried,
// and if that fails the payment stays in card_events marked as not forwarded, and Bachs still gets a 200.
// If the database itself cannot be written, Bachs gets a 500 and retries, so nothing is silently dropped.
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycby0AsifBuB_Ad7g1SjDXCipaDU27-BrzYWf67muw5jeY_C0_0uz8AhQYYXdiNRQhvqX/exec';
const TOLERANCE = 300;          // seconds
const FORWARD_TIMEOUT_MS = 6000;

const same = (a, b) => {
  const x = Buffer.from(String(a), 'utf8'), y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// Accepts the V2 header (t=…,v1=…[,v1=…]) or the older timestamp + signature pair
export function verified(headers, raw, secret, nowMs) {
  let t, sigs = [];
  const v2 = headers.get('x-bachs-signature-v2');
  if (v2) {
    for (const part of v2.split(',')) {
      const i = part.indexOf('='); if (i < 0) continue;
      const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
      if (k === 't') t = v; else if (k === 'v1') sigs.push(v);
    }
  } else {
    t = headers.get('x-bachs-timestamp');
    const s = headers.get('x-bachs-signature'); if (s) sigs.push(s);
  }
  if (!t || !sigs.length || !/^\d+$/.test(t)) return false;
  if (Math.abs((nowMs == null ? Date.now() : nowMs) / 1000 - Number(t)) > TOLERANCE) return false;
  const expected = crypto.createHmac('sha256', secret).update(t + '.' + raw).digest('hex');
  return sigs.some((s) => same(expected, s));
}

export function buildRecord(evt, appsSecret) {
  const d = evt.data || {};
  const meta = d.metadata || {};
  const ref = meta.ref || String(d.reference || '').replace(/-[a-z0-9]+$/, '');
  return {
    action: 'cardPayment',
    secret: appsSecret || '',
    eventId: evt.id || '',
    ref,
    plan: meta.plan || '',
    student: meta.student || '',
    kind: meta.kind || '',
    studentId: meta.studentId || '',
    periods: meta.periods || '',
    payPlan: meta.payPlan || '',
    type: meta.type || '',
    requestId: meta.requestId || '',
    free: meta.free || '',
    guide: meta.guide || '',
    months: meta.months || '',
    donorName: meta.donorName || '',
    donorEmail: meta.donorEmail || '',
    donorPhone: meta.donorPhone || '',
    showName: meta.showName || '',
    message: meta.message || '',
    status: d.status || '',
    amount: d.amount || '',
    currency: d.currency || '',
    ngn: meta.ngn || '',
    checkoutId: d.checkout_id || '',
    chargeId: d.charge_id || '',
    email: (d.customer && d.customer.email) || '',
    paidAt: evt.created_at || new Date().toISOString(),
  };
}

function getDefaultDb() {
  const require = createRequire(import.meta.url);
  return require('./db.js').getDb();
}

/* Tries to record one stored payment in the sheet. Resolves { ok, result }. Never throws. */
export async function forwardToSheet(record, deps) {
  const url = deps.appsUrl || DEFAULT_APPS_SCRIPT_URL;
  const fetchFn = deps.fetch || fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deps.timeoutMs || FORWARD_TIMEOUT_MS);
  try {
    const r = await fetchFn(url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({}, record, { secret: deps.appsSecret })), signal: ctl.signal,
    });
    const j = await r.json().catch(() => null);          // Google's suspension page is HTML, so this is null
    if (j && j.ok) return { ok: true, result: j.duplicate ? 'duplicate' : String(j.result || 'recorded') };
    return { ok: false, result: 'Apps Script said no (HTTP ' + r.status + (j && j.error ? ': ' + String(j.error).slice(0, 120) : '') + ')' };
  } catch (e) {
    return { ok: false, result: 'Apps Script unreachable (' + (e && e.name === 'AbortError' ? 'timed out' : String((e && e.message) || e).slice(0, 80)) + ')' };
  } finally { clearTimeout(timer); }
}

async function markForwarded(db, id, res) {
  if (res.ok) await db.query('update card_events set forwarded_at = now(), forward_result = $2 where event_id = $1', [id, res.result]);
  else await db.query('update card_events set forward_result = $2 where event_id = $1', [id, res.result]);
}

export async function handleWebhook(request, deps) {
  deps = deps || {};
  const secret = deps.secret !== undefined ? deps.secret : process.env.BACHS_WEBHOOK_SECRET;
  if (!secret) return new Response('Webhook secret not set', { status: 500 });

  const raw = await request.text();            // raw body: the signature is over these exact bytes
  if (!verified(request.headers, raw, secret, deps.now)) return new Response('Bad signature', { status: 400 });

  let evt;
  try { evt = JSON.parse(raw); } catch { return new Response('Bad body', { status: 400 }); }
  if (evt.type !== 'collection.succeeded') return new Response('Ignored', { status: 200 });

  const appsSecret = deps.appsSecret !== undefined ? deps.appsSecret : (process.env.APPS_SCRIPT_SECRET || '');
  const record = buildRecord(evt, '');
  const eventId = String(evt.id || crypto.createHash('sha256').update(raw).digest('hex').slice(0, 40));
  console.log('Bachs payment', record.ref, record.amount, record.currency, record.status, eventId);

  // 1. Store it. This is the step that must not fail silently.
  let db, fresh;
  try {
    db = deps.db || getDefaultDb();
    const rows = await db.query(
      `insert into card_events (event_id, ref, kind, status, amount, currency, email, record)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) on conflict (event_id) do nothing returning event_id`,
      [eventId, record.ref, record.kind, record.status, String(record.amount), record.currency, record.email, JSON.stringify(record)]);
    fresh = rows.length > 0;
  } catch (e) {
    console.error('Could not store the payment', e);
    return new Response('Could not store payment', { status: 500 }); // Bachs retries
  }

  // 2. Try the sheet. A failure here is not Bachs' problem: the payment is safe in card_events.
  if (!appsSecret) return new Response('OK (stored; APPS_SCRIPT_SECRET not set, not forwarded)', { status: 200 });
  try {
    if (!fresh) {
      const done = await db.query('select forwarded_at from card_events where event_id = $1', [eventId]);
      if (done[0] && done[0].forwarded_at) return new Response('OK (duplicate)', { status: 200 });
    }
    const res = await forwardToSheet(record, { appsUrl: deps.appsUrl !== undefined ? deps.appsUrl : process.env.APPS_SCRIPT_URL, appsSecret, fetch: deps.fetch, timeoutMs: deps.timeoutMs });
    await markForwarded(db, eventId, res);
    if (!res.ok) console.error('Stored, but not recorded in the sheet yet:', res.result);
  } catch (e) { console.error('Forwarding step failed after storing', e); }
  return new Response('OK', { status: 200 });
}

/* Sends every stored-but-not-forwarded payment to the sheet. Run it once Apps Script works again. */
export async function replayPending(deps) {
  deps = deps || {};
  const db = deps.db || getDefaultDb();
  const appsSecret = deps.appsSecret !== undefined ? deps.appsSecret : (process.env.APPS_SCRIPT_SECRET || '');
  if (!appsSecret) return { ok: false, error: 'APPS_SCRIPT_SECRET is not set.' };
  const rows = await db.query('select event_id, record from card_events where forwarded_at is null order by received_at limit 50', []);
  const out = { ok: true, tried: rows.length, recorded: 0, failed: 0, results: [] };
  for (const r of rows) {
    const res = await forwardToSheet(typeof r.record === 'string' ? JSON.parse(r.record) : r.record,
      { appsUrl: deps.appsUrl !== undefined ? deps.appsUrl : process.env.APPS_SCRIPT_URL, appsSecret, fetch: deps.fetch, timeoutMs: deps.timeoutMs });
    await markForwarded(db, r.event_id, res);
    if (res.ok) out.recorded++; else out.failed++;
    out.results.push({ eventId: r.event_id, ok: res.ok, result: res.result });
    if (!res.ok && /unreachable/.test(res.result)) break;   // Google still down: stop early
  }
  return out;
}

export { same };
