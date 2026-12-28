'use strict';
// Writes that are saved in Supabase first and sent to the sheet (Apps Script) after. If Google is down the student's work is still kept,
// and the queue is sent later: on the next submission, or by calling /api/portal-outbox. Table: portal_outbox (portal-outbox-schema.sql).
const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycby0AsifBuB_Ad7g1SjDXCipaDU27-BrzYWf67muw5jeY_C0_0uz8AhQYYXdiNRQhvqX/exec';
const TIMEOUT_MS = 6000, MAX_ATTEMPTS = 20;

async function send(kind, payload, deps) {
  deps = deps || {};
  const secret = deps.appsSecret !== undefined ? deps.appsSecret : (process.env.APPS_SCRIPT_SECRET || '');
  if (!secret) return { ok: false, result: 'APPS_SCRIPT_SECRET is not set' };
  const url = deps.appsUrl || process.env.APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL, fetchFn = deps.fetch || fetch;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), deps.timeoutMs || TIMEOUT_MS);
  try {
    const r = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({}, payload, { action: 'portalWrite', kind, secret })), signal: ctl.signal });
    const j = await r.json().catch(() => null);          // Google's error pages are HTML, so this is null
    if (j && j.ok) return { ok: true, result: j.duplicate ? 'duplicate' : 'recorded' };
    return { ok: false, result: 'Apps Script said no (HTTP ' + r.status + (j && j.error ? ': ' + String(j.error).slice(0, 120) : '') + ')', unreachable: !j };
  } catch (e) {
    return { ok: false, unreachable: true, result: 'Apps Script unreachable (' + (e && e.name === 'AbortError' ? 'timed out' : String((e && e.message) || e).slice(0, 80)) + ')' };
  } finally { clearTimeout(timer); }
}

async function enqueue(d, kind, payload) {
  const r = await d.query('insert into portal_outbox (kind, payload) values ($1, $2::jsonb) returning id', [kind, JSON.stringify(payload)]);
  return r[0].id;
}
async function mark(db, id, res) {
  if (res.ok) await db.query('update portal_outbox set sent_at = now(), attempts = attempts + 1, result = $2 where id = $1', [id, res.result]);
  else await db.query('update portal_outbox set attempts = attempts + 1, result = $2 where id = $1', [id, res.result]);
}
/* Sends what is waiting, oldest first. Stops at the first "unreachable" so a Google outage is not hammered. */
async function flush(db, deps, limit) {
  const rows = await db.query('select id, kind, payload from portal_outbox where sent_at is null and attempts < $2 order by id limit $1', [limit || 20, MAX_ATTEMPTS]);
  const out = { tried: 0, sent: 0, failed: 0, results: [] };
  for (const r of rows) {
    out.tried++;
    const res = await send(r.kind, typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload, deps);
    await mark(db, r.id, res);
    if (res.ok) out.sent++; else out.failed++;
    out.results.push({ id: Number(r.id), kind: r.kind, ok: res.ok, result: res.result });
    if (!res.ok && res.unreachable) break;
  }
  return out;
}
async function pending(db) {
  return (await db.query('select id, kind, attempts, result, created_at from portal_outbox where sent_at is null order by id limit 200', []))
    .map((r) => ({ id: Number(r.id), kind: r.kind, attempts: r.attempts, result: r.result, created: r.created_at }));
}
module.exports = { send, enqueue, flush, pending, mark };
