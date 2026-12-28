// Receives Bachs payment events, checks they really came from Bachs, STORES every successful card payment in
// Supabase (table card_events), and then tries to record it in the Google Sheet through Apps Script.
// If Apps Script is down the payment is still safe in card_events and Bachs still gets a 200.
// Run payments-schema.sql once in Supabase first.
//
// Vercel → Settings → Environment Variables:
//   BACHS_WEBHOOK_SECRET   the signing secret from Bachs → Developers → Webhooks → your endpoint
//   DATABASE_URL           the Supabase connection string (already set for the other functions)
//   APPS_SCRIPT_SECRET     the same text as CARD_SECRET in Apps Script
//   APPS_SCRIPT_URL        optional; defaults to the web app URL the portals already use
import { handleWebhook } from './_lib/bachs-core.mjs';

export async function POST(request) {
  return handleWebhook(request);
}
