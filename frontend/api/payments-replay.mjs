// POST /api/payments-replay with header  x-replay-secret: <APPS_SCRIPT_SECRET>
// 1. puts every stored school-fee payment on the student's account in Supabase (the Payments tab and the next due date the portals show), and
// 2. records every stored card payment that the sheet has not confirmed yet (up to 50 at a time), once Apps Script works again.
// Safe to run again: a payment already applied or already in the sheet is skipped.
import { replayPending, same } from './_lib/bachs-core.mjs';

export async function POST(request) {
  const secret = process.env.APPS_SCRIPT_SECRET || '';
  const given = request.headers.get('x-replay-secret') || '';
  if (!secret || !same(given, secret)) return new Response(JSON.stringify({ ok: false, error: 'Not allowed.' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  try {
    return new Response(JSON.stringify(await replayPending()), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ ok: false, error: 'The replay failed.' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
