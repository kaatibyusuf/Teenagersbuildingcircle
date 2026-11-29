// Telegram alerts for the school team. Set TELEGRAM_STAFF_CHATS (Vercel) to the chat IDs of the people who should be told, comma separated.
// A staff member answers by replying to the alert in Telegram; api/telegram.mjs sends the reply to the person.
const ids = () => String(process.env.TELEGRAM_STAFF_CHATS || '').split(/[\s,]+/).filter((x) => /^-?\d+$/.test(x));
export const isStaff = (chat) => ids().includes(String(chat));
export async function notifyStaff(text) {
  const list = ids();
  if (!list.length || !process.env.TELEGRAM_BOT_TOKEN) return 0;
  let n = 0;
  for (const chat of list) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: String(text).slice(0, 3900), disable_web_page_preview: true }) });
      if (r.ok) n++; else console.error('Staff alert failed', r.status);
    } catch (e) { console.error('Staff alert failed', e); }
  }
  return n;
}
/* The alert that goes to staff. The "Chat:" line is how a reply is routed back to the person. */
export const alertText = (kind, who, chat, body) => `${kind}\nFrom: ${who || 'a visitor'}${chat ? '\nChat: ' + chat : ''}\n\n${String(body || '').slice(0, 1200)}${chat ? '\n\nReply to this message to answer them from here.' : ''}`;
