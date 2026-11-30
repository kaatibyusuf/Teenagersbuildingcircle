/**
 * Haaris assistant records (website chat and Telegram; the name WhatsApp stays because the tabs and action are already in use)
 *
 * The website (api/chat) and the Telegram bot (api/telegram) ask Claude for an answer, and use this file to
 *   - log every message on the "WhatsApp chats" tab (so the bot remembers the last few turns),
 *   - skip messages that arrive twice,
 *   - save enrolment enquiries on the "WhatsApp enquiries" tab and email the school,
 *   - email the school when a person needs a human (handover).
 * Both tabs are created automatically.
 *
 * SETUP (once)
 *   1. Add this as a new script file named WhatsApp (Code.gs already routes to it).
 *   2. The same CARD_SECRET you already set for card payments is used here. Nothing new to add.
 *   3. Deploy → Manage deployments → edit (pencil) → Version: New version → Deploy.
 */
const WA_CHAT_TAB = 'WhatsApp chats', WA_CHAT_HEAD = ['Time', 'Phone', 'Name', 'From', 'Text', 'MsgID'];
const WA_LEAD_TAB = 'WhatsApp enquiries', WA_LEAD_HEAD = ['Time', 'Phone', 'Name', 'Programme', 'Detail', 'Status'];
const WA_UNANS_TAB = 'Haaris unanswered', WA_UNANS_HEAD = ['Time', 'Channel', 'Who', 'Chat', 'Question', 'Status'];
const WA_HISTORY = 8;          // how many recent messages the bot sees
const WA_STAFF = [];           // extra emails to alert; the script owner is always alerted

function wa_tab_(name, head) {
  const ss = ss_(); let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); sh.getRange(1, 2, 1000, 1).setNumberFormat('@'); }
  return sh;
}
function wa_clean_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); }
function wa_mail_(subject, body) {
  try {
    const to = [Session.getEffectiveUser().getEmail()].concat(WA_STAFF).filter(String).join(',');
    if (to && MailApp.getRemainingDailyQuota() > 2) mail_({ to: to, dean: true, name: 'Himaayah Schools', subject: subject, body: body });
  } catch (e) {}
}
function wa_row_(sh, row) { sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]); }

function waChatFromRequest(p) {
  const secret = PropertiesService.getScriptProperties().getProperty('CARD_SECRET');
  if (!secret || !same_(String(p.secret || ''), secret)) return { ok: false, error: 'Not allowed' };
  if (p.op === 'unanswered') {                                                // a question the answer bank could not match: kept so we can add an answer
    const lockU = LockService.getScriptLock(); lockU.waitLock(20000);
    try {
      const stU = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
      wa_row_(wa_tab_(WA_UNANS_TAB, WA_UNANS_HEAD), [stU, wa_clean_(p.channel, 20), wa_clean_(p.name, 80), wa_clean_(p.chat, 40), wa_clean_(p.text, 500), 'New']);
      return { ok: true };
    } finally { lockU.releaseLock(); }
  }
  const web = p.op === 'weblead' || p.op === 'webhandover';                  // from the website chat box: no phone number
  if (web) {
    const lock0 = LockService.getScriptLock(); lock0.waitLock(20000);
    try {
      const st = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
      if (p.op === 'weblead') {
        wa_row_(wa_tab_(WA_LEAD_TAB, WA_LEAD_HEAD), [st, wa_clean_(p.contact, 80), wa_clean_(p.name, 80), wa_clean_(p.programme, 60), wa_clean_(p.detail, 500) + ' (website chat)', 'New']);
        wa_mail_('Website chat enquiry: ' + wa_clean_(p.name, 60) + ' (' + wa_clean_(p.programme, 40) + ')', 'New enquiry from the website chat\n\nName: ' + wa_clean_(p.name, 80) + '\nProgramme: ' + wa_clean_(p.programme, 60) + '\nContact: ' + wa_clean_(p.contact, 80) + '\nDetail: ' + wa_clean_(p.detail, 500) + '\n\nIt is also on the "' + WA_LEAD_TAB + '" tab.');
      } else wa_mail_('Website chat: ' + wa_clean_(p.line, 30) + ' needed', 'A visitor to the website chat was sent to the ' + wa_clean_(p.line, 30) + '.\nReason: ' + wa_clean_(p.reason, 400));
      return { ok: true };
    } finally { lock0.releaseLock(); }
  }
  const phone = /^tg\d{1,20}$/.test(String(p.phone || '')) ? String(p.phone) : wa_clean_(p.phone, 20).replace(/\D/g, ''), now = new Date();   // "tg123" = a Telegram chat
  if (!phone) return { ok: false, error: 'No phone' };
  const stamp = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const chat = wa_tab_(WA_CHAT_TAB, WA_CHAT_HEAD), last = chat.getLastRow();
    if (p.op === 'start') {
      const from = Math.max(2, last - 399), n = last >= 2 ? last - from + 1 : 0;
      const rows = n ? chat.getRange(from, 1, n, 6).getValues() : [];
      const id = wa_clean_(p.msgId, 120);
      if (id && rows.some(r => String(r[5]) === id)) return { ok: true, dup: true };
      const history = rows.filter(r => String(r[1]) === phone).slice(-WA_HISTORY).map(r => ({ role: r[3] === 'bot' ? 'assistant' : 'user', text: String(r[4]) }));
      wa_row_(chat, [stamp, phone, wa_clean_(p.name, 80), 'user', wa_clean_(p.text, 2000), id]);
      return { ok: true, history: history };
    }
    if (p.op === 'reply') { wa_row_(chat, [stamp, phone, '', 'bot', wa_clean_(p.text, 3800), '']); return { ok: true }; }
    if (p.op === 'lead') {
      const lead = wa_tab_(WA_LEAD_TAB, WA_LEAD_HEAD);
      wa_row_(lead, [stamp, phone, wa_clean_(p.name, 80), wa_clean_(p.programme, 60), wa_clean_(p.detail, 500), 'New']);
      wa_mail_('WhatsApp enquiry: ' + wa_clean_(p.name, 60) + ' (' + wa_clean_(p.programme, 40) + ')', 'New WhatsApp enquiry\n\nName: ' + wa_clean_(p.name, 80) + '\nProgramme: ' + wa_clean_(p.programme, 60) + '\nDetail: ' + wa_clean_(p.detail, 500) + '\nWhatsApp: https://wa.me/' + phone + '\n\nIt is also on the "' + WA_LEAD_TAB + '" tab.');
      return { ok: true };
    }
    if (p.op === 'handover') {
      wa_mail_('WhatsApp: ' + wa_clean_(p.line, 30) + ' needed for ' + (wa_clean_(p.name, 60) || phone), 'A person needs a human on WhatsApp.\n\nLine: ' + wa_clean_(p.line, 30) + '\nReason: ' + wa_clean_(p.reason, 400) + '\nWhatsApp: https://wa.me/' + phone + '\nName: ' + wa_clean_(p.name, 80));
      return { ok: true };
    }
    return { ok: false, error: 'Unknown op' };
  } finally { lock.releaseLock(); }
}

/* DAILY DIGEST for staff: the questions Haaris could not answer since the last digest, plus where the waitlist stands.
   Install it once from the sheet menu: Himaayah → "Haaris: email me unanswered questions every day". Nothing is sent on a quiet day. */
function haarisDigest() {
  try {
    const sh = ss_().getSheetByName(WA_UNANS_TAB), lines = [], rowsToMark = [];
    if (sh && sh.getLastRow() > 1) {
      const vals = sh.getRange(2, 1, sh.getLastRow() - 1, WA_UNANS_HEAD.length).getValues();
      vals.forEach(function (r, i) { if (String(r[5]) === 'New') { lines.push('- [' + r[1] + '] ' + (r[2] ? r[2] + ': ' : '') + r[4]); rowsToMark.push(i + 2); } });
    }
    let wl = '';
    try { if (typeof wl_summary_ === 'function') wl = wl_summary_(); } catch (e) { console.error(e); }
    if (!lines.length && !wl) return 0;
    let body = '';
    if (lines.length) body += 'Questions Haaris could not answer (' + lines.length + '):\n\n' + lines.join('\n') + '\n\nOpen the "' + WA_UNANS_TAB + '" tab to see them all. Tell me the answers and they are added to the bot.\n\n';
    if (wl) body += wl + '\n';
    wa_mail_('Haaris daily digest' + (lines.length ? ': ' + lines.length + ' unanswered' : ''), body);
    rowsToMark.forEach(function (row) { sh.getRange(row, 6).setValue('Reported'); });
    return lines.length;
  } catch (e) { console.error(e); return 0; }
}
function setupHaarisDigest() {
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'haarisDigest'; });
  if (!has) ScriptApp.newTrigger('haarisDigest').timeBased().everyDays(1).atHour(8).create();
  try { ss_().toast(has ? 'The daily Haaris digest is already switched on.' : 'Done. Every morning you will get the questions Haaris could not answer, and the waitlist status.', 'Haaris', 10); } catch (e) {}
}
