// POST /api/payments-report with header  x-replay-secret: <APPS_SCRIPT_SECRET>
// Lists the card payments stored since the webhook began saving them: which school fees are on a student's account, which are not (and why),
// which other payments (enrolment, sponsor, books, placement, bootcamp) still need following up, and what is not in the sheet yet.
import { report, same } from './_lib/bachs-core.mjs';

export async function POST(request) {
  const secret = process.env.APPS_SCRIPT_SECRET || '';
  const given = request.headers.get('x-replay-secret') || '';
  if (!secret || !same(given, secret)) return new Response(JSON.stringify({ ok: false, error: 'Not allowed.' }), { status: 403, headers: { 'Content-Type': 'application/json' } });
  try {
    return new Response(JSON.stringify(await report(), null, 2), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ ok: false, error: 'The report failed.' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
