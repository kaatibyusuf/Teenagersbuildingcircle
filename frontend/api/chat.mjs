// Website chat assistant ("Ask our assistant" in the green Chat with us menu).
// Same brain as the WhatsApp bot (api/_wa/core.mjs). Needs ANTHROPIC_API_KEY and APPS_SCRIPT_SECRET in Vercel.
import { LINES, converse } from './_wa/core.mjs';
import { menuReply } from './_wa/menu.mjs';
import { notifyStaff, alertText } from './_wa/staff.mjs';
// A signed-in student (their Student ID and access code, sent by the dashboard pages) lets Haaris answer about their own record.

const DEFAULT_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycby0AsifBuB_Ad7g1SjDXCipaDU27-BrzYWf67muw5jeY_C0_0uz8AhQYYXdiNRQhvqX/exec';
const hits = new Map();                                  // very small per-instance rate limit: 20 messages per 10 minutes per visitor
const limited = (ip) => {
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < 600000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 20;
};
const sheet = async (body) => {
  const r = await fetch(process.env.APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'waChat', secret: process.env.APPS_SCRIPT_SECRET || '', ...body }) });
  return r.json().catch(() => null);
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function POST(request) {
  const origin = request.headers.get('origin') || '';
  if (origin && !/^https:\/\/(www\.)?himaayahschools\.com$|^http:\/\/localhost(:\d+)?$/.test(origin)) return json({ error: 'Not allowed' }, 403);
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'anon';
  if (limited(ip)) return json({ error: 'You have sent a lot of messages. Please wait a few minutes, or message us on WhatsApp.' }, 429);

  let b; try { b = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const all = (Array.isArray(b.messages) ? b.messages : []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
    .map((m) => ({ role: m.role, text: m.text.slice(0, 1200) })).slice(-10);
  const last = all.pop();
  if (!last || last.role !== 'user' || !last.text.trim()) return json({ error: 'Type a question first.' }, 400);

  let account = null;
  const au = b.auth;
  if (au && typeof au.id === 'string' && typeof au.code === 'string' && au.id.trim() && au.code.trim()) {
    try {
      const r = await fetch(process.env.APPS_SCRIPT_URL || DEFAULT_APPS_SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'ha_me', id: au.id.slice(0, 40), code: au.code.slice(0, 80) }) }).then((x) => x.json()).catch(() => null);
      if (r && r.ok) account = r.summary;
    } catch { /* answer as a visitor */ }
  }
  // Without AI (no key, no credit, or HAARIS_MODE=menu) Haaris answers from fixed topics, so the chat keeps working.
  const menu = async () => {
    const m = menuReply(last.text, account);
    if (m.unmatched) {                                                 // keep the question so an answer can be added, and tell the team
      await sheet({ op: 'unanswered', channel: 'Website', text: last.text.slice(0, 500) }).catch(() => null);
      await notifyStaff(alertText('Haaris could not answer (website chat)', 'a website visitor', '', last.text));
    }
    return json({ signedIn: !!account, reply: m.text, chips: m.chips, mode: 'menu' });
  };
  if (process.env.HAARIS_MODE === 'menu' || !process.env.ANTHROPIC_API_KEY) return await menu();
  let handover = null;
  try {
    const reply = await converse({ channel: 'web', history: all, text: last.text, account, onTool: async (tool, input) => {
      if (tool === 'save_enquiry') {
        const r = await sheet({ op: 'weblead', name: input.name || '', programme: input.programme || '', contact: input.contact || '', detail: input.detail || '' });
        return r && r.ok ? 'Saved. Staff will follow up.' : 'Could not save; tell the person to use himaayahschools.com/enroll.html or message the General line.';
      }
      if (tool === 'handover') {
        const line = LINES[input.line] || LINES.general;
        handover = { name: line.name, url: 'https://wa.me/' + line.phone };
        await sheet({ op: 'webhandover', line: line.name, reason: input.reason || '' });
        return `Staff alerted. Tell the person a button to message the ${line.name} on WhatsApp is shown under your reply. Do not write the link yourself.`;
      }
      return 'Done.';
    } });
    return json({ signedIn: !!account, reply: reply || 'Sorry, I could not answer that. Please message the General line on WhatsApp.', handover });
  } catch (e) {
    console.error('chat error', e);
    return await menu();                                                  // Claude not reachable (for example no credit): answer from the topics instead
  }
}
