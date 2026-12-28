'use strict';
// Fees without Apps Script: finds a student in the Supabase copy of the sheet (sheet_mirror), quotes the fee, and applies a confirmed card payment to the
// records the student, parent, dean and owner pages read (the Payments tabs and the student's NextDue / PaymentStatus). Same rules as Fees.gs, Code.gs (payBase_, addMonths_, payStatus_) and CardPayments.gs.
// The sheet itself is updated later, when card_events are replayed to Apps Script (api/payments-replay); after that, run the sheet sync so the copy matches the sheet again.
const WAT_MS = 3600000, DAY = 86400000;
const DUE_SOON_DAYS = 7, LATE_RESTART_DAYS = 60, FEE_MAX_PERIODS = 12, LOOKUPS_PER_HOUR = 300;
const PAID_STATUS = /^(SUCCEEDED|ACCEPTED|OVERPAID)$/;

const str = (v) => String(v == null ? '' : v);
const key = (v) => str(v).trim().toUpperCase();
const isoDay = (v) => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(str(v).trim()); return m ? m[1] : ''; };
const dn = (d) => { const p = String(d).slice(0, 10).split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]) / DAY; };
const todayWat = (now) => new Date(now + WAT_MS).toISOString().slice(0, 10);
function addMonths(day, m) {
  const p = String(day).slice(0, 10).split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1 + m, 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(p[2], last));
  return d.toISOString().slice(0, 10);
}
function payBase(curDue, payDate) {          // a payment extends from the OLD due date unless the student lapsed for more than 60 days
  const cur = isoDay(curDue), date = isoDay(payDate);
  if (!cur) return date;
  if (cur >= date) return cur;
  return (dn(date) - dn(cur)) > LATE_RESTART_DAYS ? date : cur;
}
function payStatus(st, today) {
  const raw = str(st.PaymentStatus).trim();
  if (raw.toLowerCase() === 'exempt') return 'Exempt';
  const nd = isoDay(st.NextDue); if (!nd) return raw || 'Due';
  const d = dn(nd) - dn(today);
  return d < 0 ? 'Overdue' : d <= DUE_SOON_DAYS ? 'Due' : 'Paid';
}
const naira = (n) => '\u20A6' + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const mask = (name) => { const p = str(name).trim().split(/\s+/).filter(Boolean); return p.length ? p[0] + (p.length > 1 ? ' ' + p[p.length - 1].charAt(0).toUpperCase() + '.' : '') : ''; };

const TABS = [
  { tab: 'Students', pay: 'Payments', programme: (s) => (/tbc|teen/i.test(str(s.Plan) + ' ' + str(s.Level)) ? 'Teenagers Building Circle' : 'Madrasah'), fee: (s) => ({ amount: Number(s.MonthlyFee) || 0, months: 1 }) },
  { tab: 'AcademyStudents', pay: 'AcademyPayments', programme: () => 'Academy', fee: (s) => ({ amount: Number(s.MonthlyFee) || 0, months: 1 }) },
  { tab: 'SkillsStudents', pay: 'SkillsPayments', programme: () => 'Skills School', fee: (s) => { const m = /(\d+)/.exec(str(s.Period)); return { amount: Number(s.Fee) || 0, months: /one-time/i.test(str(s.Period)) ? 0 : (m ? Number(m[1]) : 1) }; } },
];

async function find(db, rawId, now) {
  const id = key(rawId).slice(0, 20);
  if (!/^[A-Z]{1,4}-?\d{1,6}$/.test(id)) return null;
  for (const t of TABS) {
    const r = await db.query('select row_no, data from sheet_mirror where tab = $1 and upper(trim(data->>\'StudentID\')) = $2 limit 1', [t.tab, id]);
    if (!r[0]) continue;
    const s = typeof r[0].data === 'string' ? JSON.parse(r[0].data) : r[0].data, fee = t.fee(s), today = todayWat(now), status = payStatus(s, today);
    const active = key(s.Active) !== 'FALSE';
    let payable = active && fee.amount > 0, reason = '';
    if (!active) reason = 'This student account is not active. Please message the school.';
    else if (str(s.PaymentStatus).trim().toLowerCase() === 'exempt') { payable = false; reason = 'This student is exempt from fees.'; }
    else if (!fee.amount) reason = 'There is no fee set for this student yet. Please message the school.';
    else if (fee.months === 0 && status === 'Paid') { payable = false; reason = 'This course is paid in full. There is nothing to pay.'; }
    return { t, rowNo: Number(r[0].row_no), row: s, id: str(s.StudentID).trim(), name: str(s.Name), programme: t.programme(s), plan: str(s.Plan || s.Track || s.Course || ''),
      email: str(s.Email), amount: fee.amount, months: fee.months, nextDue: isoDay(s.NextDue), status, payable, reason, tab: t.tab };
  }
  return null;
}

/* What the Pay fees page shows (feeLookup) */
async function lookup(db, id, now) {
  if (!await bump(db, 'feelookups', LOOKUPS_PER_HOUR, 3600, now)) return { ok: false, error: 'Too many lookups right now. Please try again later.' };
  const f = await find(db, id, now);
  if (!f) return { ok: false, notFound: true, error: 'We could not find that Student ID. Check it on your login email, or message the school.' };
  return { ok: true, studentId: f.id, name: mask(f.name), programme: f.programme, plan: f.plan, amount: f.amount, months: f.months, nextDue: f.nextDue,
    payFrom: payBase(f.nextDue, todayWat(now)), status: f.status, payable: f.payable, reason: f.reason, maxPeriods: f.months ? FEE_MAX_PERIODS : 1, today: todayWat(now) };
}
/* The trusted price used by api/fees-checkout (feeQuote) */
async function quote(db, id, periods, now) {
  const f = await find(db, id, now);
  if (!f) return { ok: false, notFound: true, error: 'Student not found.' };
  if (!f.payable) return { ok: false, error: f.reason };
  const n = Math.max(1, Math.min(FEE_MAX_PERIODS, Math.round(Number(periods) || 1)));
  return { ok: true, studentId: f.id, name: f.name, programme: f.programme, plan: f.plan, email: f.email, periods: n, months: f.months * n, amount: f.amount * n, tab: f.tab };
}
async function bump(db, k, max, secs, now) {
  const r = await db.query(
    `insert into fee_limits (key, n, until_ms) values ($1, 1, $2)
     on conflict (key) do update set n = case when fee_limits.until_ms < $3 then 1 else fee_limits.n + 1 end,
                                      until_ms = case when fee_limits.until_ms < $3 then $2 else fee_limits.until_ms end returning n`, [k, now + secs * 1000, now]);
  return Number(r[0].n) <= max;
}

/* Applies one stored card_events payment of kind "fee" to the records the portals read. Safe to call twice: an applied event is skipped. */
async function applyFee(db, eventId, now) {
  return db.tx(async (d) => {
    await d.query('select pg_advisory_xact_lock(hashtext($1))', ['fees-apply']);
    const ev = await d.query('select applied_at, record from card_events where event_id = $1 for update', [eventId]);
    if (!ev.length) return { ok: false, result: 'No such payment' };
    if (ev[0].applied_at) return { ok: true, duplicate: true, result: 'Already recorded' };
    const p = typeof ev[0].record === 'string' ? JSON.parse(ev[0].record) : ev[0].record;
    const rec = { studentId: key(p.studentId), periods: Math.max(1, Math.round(Number(p.periods) || 1)), amount: Number(p.amount) || 0, currency: str(p.currency).toUpperCase(), status: str(p.status).toUpperCase(), ref: str(p.ref), checkoutId: str(p.checkoutId), eventId };
    if (str(p.chargeId)) {      // the same Bachs charge can arrive twice under different event ids (an import from the Bachs export, then a resend): count it once
      const dup = await d.query("select event_id from card_events where event_id <> $1 and record->>'chargeId' = $2 and applied_at is not null limit 1", [eventId, str(p.chargeId)]);
      if (dup.length) {
        await d.query("update card_events set applied_at = now(), apply_result = $2, forwarded_at = coalesce(forwarded_at, now()), forward_result = case when forwarded_at is null then $2 else forward_result end where event_id = $1", [eventId, 'Same charge already recorded as ' + dup[0].event_id]);
        return { ok: true, duplicate: true, result: 'Same charge already recorded' };
      }
    }
    const finish = async (ok, result) => {
      if (ok) await d.query('update card_events set applied_at = to_timestamp($2::double precision / 1000), apply_result = $3 where event_id = $1', [eventId, now, result]);
      else await d.query('update card_events set apply_result = $2 where event_id = $1', [eventId, result]);
      return { ok, result };
    };
    const f = await find(d, rec.studentId, now);
    const paid = PAID_STATUS.test(rec.status);
    let foreign = '';
    if (f && rec.currency && rec.currency !== 'NGN' && rec.amount > 0) {            // a card billed in another currency is credited at the naira price
      const ngn = Number(p.ngn), eff = ngn > 0 ? ngn : f.amount * rec.periods;
      if (eff > 0) { foreign = rec.currency + ' ' + rec.amount; rec.amount = eff; rec.currency = 'NGN'; }
    }
    const note = foreign ? ' [paid ' + foreign + ', credited as ' + naira(rec.amount) + ': confirm in Bachs]' : '';
    if (!f) return finish(false, 'Student not found');
    if (!paid || rec.currency !== 'NGN') return finish(false, 'Not a completed NGN payment');
    if (rec.amount + 0.001 < f.amount * rec.periods) return finish(false, 'Amount below the fee (expected ' + naira(f.amount * rec.periods) + ')');

    const today = todayWat(now), months = f.months * rec.periods, reference = rec.ref || rec.checkoutId || rec.eventId;
    const payId = 'P-' + require('crypto').randomBytes(3).toString('hex').toUpperCase();
    const row = { PaymentID: payId, StudentID: f.id, Date: today, Amount: rec.amount, Months: f.t.tab === 'Students' ? Math.max(1, months) : months, Reference: reference, Method: 'Card', Status: 'Confirmed', Applied: today };
    if (f.t.tab !== 'Students') row.ConfirmedBy = 'Card (automatic)';
    let nd = f.nextDue;
    if (row.Months > 0) nd = addMonths(payBase(f.row.NextDue, today), row.Months);
    const upd = { NextDue: nd };
    upd.PaymentStatus = payStatus(Object.assign({}, f.row, upd, { PaymentStatus: 'Paid' }), today);
    await d.query('update sheet_mirror set data = data || $3::jsonb where tab = $1 and row_no = $2', [f.t.tab, f.rowNo, JSON.stringify(upd)]);
    const nx = await d.query('select coalesce(max(row_no), 1) + 1 as n from sheet_mirror where tab = $1', [f.t.pay]);
    await d.query('insert into sheet_mirror (tab, row_no, data) values ($1, $2, $3::jsonb)', [f.t.pay, Number(nx[0].n), JSON.stringify(Object.assign({ _row: Number(nx[0].n) }, row))]);
    await d.query('insert into mirror_tabs (tab, rows, hash, synced_at) values ($1, 1, \'\', now()) on conflict (tab) do update set rows = mirror_tabs.rows + 1', [f.t.pay]);
    if (f.t.tab === 'Students' && (await d.query('select to_regclass(\'students\') as t', []))[0].t) {      // the exam side reads its own copy of the due date
      await d.query('update students set next_due = $2::date, payment_status = $3 where student_id = $1', [f.id, nd || null, upd.PaymentStatus]);
    }
    return finish(true, 'Recorded; next due ' + (nd || 'unchanged') + note);
  });
}

module.exports = { find, lookup, quote, applyFee, addMonths, payBase, payStatus, todayWat, FEE_MAX_PERIODS, mask };
