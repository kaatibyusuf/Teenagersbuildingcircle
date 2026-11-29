/**
 * Haaris.gs - lets the Haaris assistant see ONE signed-in student's own record, links a student to the Telegram bot, and sends staff announcements.
 *
 * WHAT IT DOES
 *  - ha_me: the student's Student ID and access code (the same ones the dashboard uses) return a short summary of their own
 *    record: fee status, next class, assignments, latest results, announcements. The website chat uses it after sign-in.
 *  - Telegram linking, for Madrasah, Academy and Skills School students: the dashboard asks for a one-time link (ha_tgtoken, valid
 *    15 minutes). The student taps it, Telegram opens the bot, and the bot sends the token back (ha_tgbind). From then on Haaris in
 *    Telegram knows who they are (ha_tgme), and Madrasah reminders are also pushed to their Telegram (tg_push_, called from runReminders_).
 *  - Staff announcements: a staff member sends /announce in the bot. ha_bcprep counts who would get it, ha_bcsend sends it.
 *  - Nothing here ever returns an access code. Calls that come from the website server also need the shared secret.
 *
 * SETUP (once)
 *  1. Add this file as a script file named Haaris. Code.gs already routes the ha_ actions to it.
 *  2. Script properties: TELEGRAM_BOT_TOKEN (from BotFather) and TELEGRAM_BOT_USERNAME (the bot's name without the @).
 *     CARD_SECRET is the same one already used for card payments and Haaris.
 *  3. Deploy, Manage deployments, New version.
 */
const HA_LINK_TAB = 'Telegram links', HA_LINK_HEAD = ['ChatID', 'StudentID', 'Name', 'Linked', 'Programme'];
const HA_TOKEN_SECONDS = 900;
const HA_PROG = {                                  // which sheet holds each programme's students
  madrasah: { label: 'Madrasah', tab: 'Students' },
  academy: { label: 'Academy', tab: 'AcademyStudents' },
  skills: { label: 'Skills School', tab: 'SkillsStudents' }
};
let HA_LINKS_CHECKED_ = false;

function ha_secretOk_(p) {
  const secret = PropertiesService.getScriptProperties().getProperty('CARD_SECRET');
  return !!secret && same_(String(p.secret || ''), secret);
}
function ha_prop_(k) { return String(PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }
function ha_progKey_(v) { v = String(v || '').toLowerCase().trim(); return HA_PROG[v] ? v : 'madrasah'; }
function ha_links_() {
  if (!ss_().getSheetByName(HA_LINK_TAB)) { tchEnsure_(ss_(), HA_LINK_TAB, HA_LINK_HEAD); const sh = ss_().getSheetByName(HA_LINK_TAB); sh.getRange(1, 1, 1000, 2).setNumberFormat('@'); HA_LINKS_CHECKED_ = true; }
  else if (!HA_LINKS_CHECKED_) { tchEnsure_(ss_(), HA_LINK_TAB, HA_LINK_HEAD); HA_LINKS_CHECKED_ = true; }   // adds the Programme column to a tab made earlier
  return table_(HA_LINK_TAB);
}
function ha_rows_(prog) {
  const tab = HA_PROG[prog].tab;
  try { return prog === 'madrasah' ? table_(tab).rows : acd_t_(tab).rows; } catch (e) { return []; }
}
function ha_student_(id, prog) {
  id = key_(id); prog = ha_progKey_(prog);
  return ha_rows_(prog).filter(function (r) { return key_(r.StudentID) === id && key_(r.Active) !== 'FALSE'; })[0] || null;
}
/* The student proves who they are with ID + access code, in whichever portal they belong to. */
function ha_login_(p, prog) {
  if (prog === 'madrasah') return auth_(p.id, p.code);
  const a = acd_auth_(HA_PROG[prog].tab, 'StudentID', { id: p.id, code: p.code });
  return a.error ? { error: a.error } : { st: a.row };
}
function ha_linkProg_(r) { return ha_progKey_(r.Programme); }

/* A short, safe summary of one student's own record. Never includes the access code. */
function ha_summary_(st, prog) {
  prog = ha_progKey_(prog);
  if (prog === 'academy') return ha_summaryAcademy_(st);
  if (prog === 'skills') return ha_summarySkills_(st);
  const d = payloadBase_(st), s = d.student;
  return {
    programme: 'Madrasah',
    name: s.Name, studentId: s.StudentID, level: s.Level, plan: s.Plan, teacher: s.Teacher,
    fee: { status: s.PaymentStatus, nextDue: s.NextDue, monthly: s.MonthlyFee, classesLocked: !!s.ClassLocked },
    attendance: s.AttendanceTotal ? s.AttendancePresent + ' of ' + s.AttendanceTotal + ' classes' : '',
    nextClass: s.NextClass, classLink: s.ClassLocked ? '' : (s.ClassLink || ''),
    progress: { juz: s.Juz, surah: s.CurrentSurah, ayah: s.CurrentAyah },
    assignments: (d.assignments || []).slice(0, 8).map(function (a) {
      return { title: a.Title, due: a.Due, status: a.Status, score: a.Submission && a.Submission.Score !== '' ? a.Submission.Score + '/' + (a.MaxScore || '') : '' };
    }),
    results: (d.results || []).slice(-5).map(function (r) { return { date: r.Date, subject: r.Subject, type: r.Type, score: r.Score + '/' + r.OutOf }; }),
    payments: (d.payments || []).slice(0, 3).map(function (p) { return { date: p.Date, amount: p.Amount, months: p.Months }; }),
    announcements: (d.announcements || []).slice(0, 3).map(function (a) { return { date: a.Date, title: a.Title }; }),
    timetable: d.timetable || []
  };
}
function ha_mine_(tab, id) { try { return acd_t_(tab).rows.filter(function (r) { return key_(r.StudentID) === key_(id); }); } catch (e) { return []; } }
function ha_news_(tab, audience) {
  try {
    return acd_t_(tab).rows.filter(function (a) { const au = key_(a.Audience); return !au || au === 'ALL' || au === key_(audience); })
      .sort(function (a, b) { return String(b.Date).localeCompare(String(a.Date)); }).slice(0, 3).map(function (a) { return { date: String(a.Date).slice(0, 10), title: a.Title }; });
  } catch (e) { return []; }
}
function ha_summaryAcademy_(r) {
  const locked = classLocked_(r);
  return {
    programme: 'Academy', track: r.Track, name: r.Name, studentId: r.StudentID,
    fee: { status: r.PaymentStatus, nextDue: r.NextDue, monthly: r.MonthlyFee, classesLocked: locked },
    nextClass: r.NextClass, classLink: locked ? '' : (r.ClassLink || ''),
    examDate: r.ExamDate || '',
    assignments: [], assignNote: 'Your daily tasks, CBT practice and mocks are on your dashboard.',
    results: ha_mine_('AcademyMocks', r.StudentID).slice(-5).map(function (m) { return { date: String(m.Date).slice(0, 10), subject: m.Subject, type: m.Type, score: m.Score + '/' + m.OutOf }; }),
    payments: ha_mine_('AcademyPayments', r.StudentID).slice(-3).reverse().map(function (p) { return { date: String(p.Date).slice(0, 10), amount: p.Amount, months: p.Months }; }),
    announcements: ha_news_('AcademyAnnouncements', r.Track)
  };
}
function ha_summarySkills_(r) {
  const locked = classLocked_(r);
  return {
    programme: 'Skills School', course: r.Course, name: r.Name, studentId: r.StudentID,
    fee: { status: r.PaymentStatus, nextDue: r.NextDue, classesLocked: locked },        // the amount is left out: Skills fees can be in naira or dollars
    nextClass: r.NextClass, classLink: locked ? '' : (r.ClassLink || ''),
    assignments: [], assignNote: 'Your projects and feedback are on your dashboard.',
    results: [], resultsNote: 'Your project scores and feedback are on your dashboard.',
    payments: [],
    announcements: ha_news_('SkillsAnnouncements', r.Course)
  };
}

function haarisFromRequest(p) {
  const act = String(p.action || '');
  if (act === 'ha_me' || act === 'ha_tgtoken') {
    const prog = ha_progKey_(p.programme), a = ha_login_(p, prog);
    if (a.error) return { ok: false, error: a.error };
    if (act === 'ha_me') return { ok: true, summary: ha_summary_(a.st, prog) };
    const user = ha_prop_('TELEGRAM_BOT_USERNAME');
    if (!user) return { ok: false, error: 'Telegram is not switched on yet.' };
    const token = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    CacheService.getScriptCache().put('hatg:' + token, prog + '|' + key_(a.st.StudentID), HA_TOKEN_SECONDS);
    const linked = ha_links_().rows.some(function (r) { return key_(r.StudentID) === key_(a.st.StudentID) && ha_linkProg_(r) === prog; });
    return { ok: true, url: 'https://t.me/' + user + '?start=' + token, linked: linked };
  }
  if (!ha_secretOk_(p)) return { ok: false, error: 'Not allowed' };      // the rest come from the website server only
  if (act === 'ha_bcprep' || act === 'ha_bcsend') return ha_broadcast_(act, p);
  const chat = String(p.chatId || '').replace(/\D/g, '');
  if (!chat) return { ok: false, error: 'No chat' };
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const T = ha_links_();
    const mine = T.rows.filter(function (r) { return String(r.ChatID) === chat; });
    if (act === 'ha_tgbind') {
      const token = String(p.token || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40), cache = CacheService.getScriptCache();
      const val = token ? String(cache.get('hatg:' + token) || '') : '';
      if (!val) return { ok: false, error: 'This link has expired. Open your dashboard and tap Connect Telegram again.' };
      const parts = val.indexOf('|') > 0 ? val.split('|') : ['madrasah', val], prog = ha_progKey_(parts[0]);
      const st = ha_student_(parts[1], prog);
      if (!st) return { ok: false, error: 'Account not found.' };
      cache.remove('hatg:' + token);
      mine.slice().reverse().forEach(function (r) { T.sh.deleteRow(r._row); });
      append_(T, { ChatID: chat, StudentID: String(st.StudentID).trim(), Name: st.Name, Linked: today_(), Programme: prog }, ['ChatID', 'StudentID', 'Name']);
      return { ok: true, name: st.Name, programme: HA_PROG[prog].label };
    }
    if (act === 'ha_tgme') {
      if (!mine.length) return { ok: true, linked: false };
      const prog = ha_linkProg_(mine[0]), st = ha_student_(mine[0].StudentID, prog);
      return st ? { ok: true, linked: true, summary: ha_summary_(st, prog) } : { ok: true, linked: false };
    }
    if (act === 'ha_tgunlink') {
      mine.slice().reverse().forEach(function (r) { T.sh.deleteRow(r._row); });
      return { ok: true, removed: mine.length };
    }
    return { ok: false, error: 'Unknown action' };
  } finally { lock.releaseLock(); }
}

/* Telegram message to one chat. Returns true when Telegram accepted it. */
function ha_send_(tok, chat, text) {
  try {
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + tok + '/sendMessage', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ chat_id: String(chat), text: String(text).slice(0, 3500), disable_web_page_preview: true }) });
    return res.getResponseCode() === 200;
  } catch (e) { console.error('Telegram send failed: ' + e); return false; }
}

/* Sends a Telegram message to every chat linked to this student. Quiet when Telegram is not set up. Returns how many were sent. */
function tg_push_(studentId, text, programme) {
  const tok = ha_prop_('TELEGRAM_BOT_TOKEN');
  if (!tok || typeof UrlFetchApp === 'undefined') return 0;
  let n = 0;
  try {
    const id = key_(studentId), prog = ha_progKey_(programme);
    ha_links_().rows.filter(function (r) { return key_(r.StudentID) === id && ha_linkProg_(r) === prog && r.ChatID; }).forEach(function (r) {
      if (ha_send_(tok, r.ChatID, text)) n++;
    });
  } catch (e) { console.error(e); }
  return n;
}

/* STAFF ANNOUNCEMENT. Two steps so a typo never goes out by accident:
   ha_bcprep (staff chat, audience, text) counts the recipients and keeps the text for 15 minutes;
   ha_bcsend (staff chat) sends what was kept. Audience: all, madrasah, academy or skills. */
function ha_audience_(aud) {
  const rows = ha_links_().rows.filter(function (r) { return r.ChatID; });
  return aud === 'all' ? rows : rows.filter(function (r) { return ha_linkProg_(r) === aud; });
}
function ha_broadcast_(act, p) {
  const staff = String(p.staff || '').replace(/\D/g, '');
  if (!staff) return { ok: false, error: 'No staff chat' };
  const cache = CacheService.getScriptCache(), key = 'habc:' + staff;
  if (act === 'ha_bcprep') {
    const aud = String(p.audience || '').toLowerCase(), text = String(p.text || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, 3000);
    if (aud !== 'all' && !HA_PROG[aud]) return { ok: false, error: 'Audience must be all, madrasah, academy or skills.' };
    if (text.length < 3) return { ok: false, error: 'Write the announcement after the audience.' };
    const count = ha_audience_(aud).length;
    cache.put(key, JSON.stringify({ aud: aud, text: text }), 900);
    return { ok: true, count: count, audience: aud };
  }
  if (p.cancel) { cache.remove(key); return { ok: true, cancelled: true }; }
  const raw = cache.get(key);
  if (!raw) return { ok: false, error: 'Nothing is waiting to be sent. Start again with /announce.' };
  const tok = ha_prop_('TELEGRAM_BOT_TOKEN');
  if (!tok) return { ok: false, error: 'The bot token is not set.' };
  cache.remove(key);                                                    // one send per preparation
  const m = JSON.parse(raw);
  let sent = 0, failed = 0;
  ha_audience_(m.aud).forEach(function (r) { if (ha_send_(tok, r.ChatID, m.text)) sent++; else failed++; });
  return { ok: true, sent: sent, failed: failed };
}
