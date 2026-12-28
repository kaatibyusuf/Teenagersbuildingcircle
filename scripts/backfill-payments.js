'use strict';
// One-off: puts the successful school-fee card payments from a Bachs "Payments.csv" export onto the student records in Supabase.
// Dry run by default (prints what it would do). Add --apply to write. Needs DATABASE_URL in YOUR PowerShell window only.
//   $env:DATABASE_URL = Read-Host "Paste DATABASE_URL"
//   node scripts/backfill-payments.js "C:\path\Payments.csv"            (dry run)
//   node scripts/backfill-payments.js "C:\path\Payments.csv" --apply
// Only payments after SINCE (the last time the Supabase copy of the sheet was refreshed) are taken. Bank details are never read.
const fs = require('node:fs');

const SINCE = '2026-12-16T20:57:00Z';              // the one-off sync of the sheet into Supabase
const SHEET_DOWN_FROM = '2026-12-27T09:38:00Z';    // from here Bachs deliveries failed, so the sheet does NOT have these
const FEE_REF = /^FEE-([A-Z]{1,4}-?\d{1,6})-[a-z0-9]+$/i;

function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift().map((h) => h.trim());
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}

/* The payments to apply, oldest first. */
function plan(rows) {
  return rows.filter((r) => /^succeeded$/i.test(r.Status) && r.Currency === 'NGN' && FEE_REF.test(r.Reference) && r.Date > SINCE.replace('Z', ''))
    .map((r) => ({ chargeId: r['Payment ID'], reference: r.Reference, studentId: r.Reference.match(FEE_REF)[1].toUpperCase(), amount: Number(r.Amount), currency: r.Currency, email: r['Customer email'], paidAt: r.Date,
      inSheet: Date.parse(r.Date) < Date.parse(SHEET_DOWN_FROM) }))
    .sort((a, b) => Date.parse(a.paidAt) - Date.parse(b.paidAt));
}

async function run(db, rows, apply) {
  const fees = require('../frontend/api/_lib/fees');
  const out = [];
  for (const p of plan(rows)) {
    const at = Date.parse(p.paidAt);
    const f = await fees.find(db, p.studentId, at);
    const periods = f && f.amount > 0 ? Math.max(1, Math.round(p.amount / f.amount)) : 1;
    const line = { student: p.studentId, paid: p.paidAt.slice(0, 16), amount: p.amount, periods, found: !!f, inSheet: p.inSheet };
    if (apply) {
      const eventId = 'bachs-export:' + p.chargeId;
      const record = { action: 'cardPayment', eventId, ref: p.reference.replace(/-[a-z0-9]+$/i, ''), kind: 'fee', studentId: p.studentId, periods: String(periods), status: 'SUCCEEDED',
        amount: String(p.amount), currency: p.currency, checkoutId: '', chargeId: p.chargeId, email: p.email, paidAt: p.paidAt, reference: p.reference };
      await db.query(`insert into card_events (event_id, ref, kind, status, amount, currency, email, record, received_at, forwarded_at, forward_result)
        values ($1, $2, 'fee', 'SUCCEEDED', $3, $4, $5, $6::jsonb, $7::timestamptz, $8::timestamptz, $9) on conflict (event_id) do nothing`,
        [eventId, record.ref, record.amount, p.currency, p.email, JSON.stringify(record), p.paidAt, p.inSheet ? p.paidAt : null, p.inSheet ? 'In the sheet already (imported from the Bachs export)' : '']);
      const r = await fees.applyFee(db, eventId, at);
      line.result = r.result;
    }
    out.push(line);
  }
  return out;
}

module.exports = { parseCsv, plan, run, SINCE, SHEET_DOWN_FROM };

if (require.main === module) {
  const file = process.argv[2], apply = process.argv.includes('--apply');
  if (!file) { console.error('Usage: node scripts/backfill-payments.js "path\\Payments.csv" [--apply]'); process.exit(1); }
  if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL in this PowerShell window first.'); process.exit(1); }
  const db = require('../frontend/api/_lib/db').getDb();
  run(db, parseCsv(fs.readFileSync(file, 'utf8')), apply).then((out) => {
    console.table(out); console.log(apply ? 'Done.' : 'Dry run only. Nothing was written. Add --apply to write.'); process.exit(0);
  }).catch((e) => { console.error(e); process.exit(1); });
}
