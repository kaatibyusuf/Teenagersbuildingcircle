/**
 * Waitlist for closed plans
 *
 * The website page waitlist.html sends action "waitlist" here. Each family is saved once per plan
 * on a "Waitlist" tab (created automatically) and gets a short confirmation email.
 *
 * When a plan reopens:
 *   1. Remove it from EN_CLOSED_PLANS in Enrol.gs (and open it on the website).
 *   2. Sheet menu Himaayah → "Email the waitlist (reopened plans)".
 *      Everyone still "Waiting" for a plan that is no longer closed gets an email with an
 *      enrolment link for that plan, and their Status changes to "Notified".
 * You can also change Status by hand: Waiting, Notified, Enrolled, Removed.
 *
 * KEEPING IN TOUCH (so nobody is lost while they wait):
 *   - The confirmation page and email carry the waitlist WhatsApp group link (WL_GROUP_LINK).
 *   - Every WL_CHECK_DAYS days, families still waiting for a closed plan get a short email with two links: "I am still waiting" and
 *     "Remove us". Their answers are saved on the sheet (Confirmed, Status). Install it from the menu: Himaayah → "Waitlist: check in with families every day".
 *   - The daily Haaris digest (WhatsApp.gs) reports how many are waiting, how many confirmed, and who has not answered.
 *
 * SETUP: add this file to the Apps Script project, then Deploy → Manage deployments → New version.
 */

const WL_TAB = 'Waitlist';
const WL_HEAD = ['Joined', 'Ref', 'Plan', 'StudentName', 'StudentAge', 'ParentName', 'Email', 'WhatsApp', 'PreferredTimes', 'Note', 'Status', 'Notified', 'CheckIn', 'Confirmed', 'CheckIns', 'GroupSent'];
const WL_GROUP_LINK = 'https://chat.whatsapp.com/CBadXPIL1oZ726COU4GSlE';   // the waitlist group on WhatsApp
const WL_CHECK_DAYS = 14;       // ask families still waiting whether they still want the place, this often
const WL_MAX_CHECKS = 3;        // and stop asking after this many unanswered check-ins
const WL_JOINS_PER_HOUR = 60;   // simple protection against spam
const WL_NOTIFY_STAFF = true;   // email the school account about each new waitlist entry
const WL_PLAN_SLUGS = {         // plan → link slug for enroll.html (keep in step with enroll.html PLAN_SLUGS)
  'Madrasah — Hifdh Only (Group)': 'hifdh-group',
  'Madrasah — Full Madrasah (Group)': 'full-group',
  'Madrasah — Full Madrasah (Group, hifdh completed elsewhere)': 'full-group-completed',
  'Madrasah — One-Year Hifdh': 'one-year'
};

let WL_CHECKED_ = false;
function wl_sheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(WL_TAB);
  if (!sh) {
    sh = ss.insertSheet(WL_TAB);
    sh.getRange(1, 1, 1, WL_HEAD.length).setValues([WL_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(['Waiting', 'Notified', 'Enrolled', 'Removed'], true).setAllowInvalid(false).build();
    sh.getRange(2, WL_HEAD.indexOf('Status') + 1, 1000, 1).setDataValidation(rule);
  } else if (!WL_CHECKED_) {                                       // a tab made earlier gets the new columns added on the right
    const have = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
    WL_HEAD.forEach(function (h) { if (have.indexOf(h) < 0) { have.push(h); sh.getRange(1, have.length).setValue(h).setFontWeight('bold'); } });
  }
  WL_CHECKED_ = true;
  return sh;
}

function waitlistFromRequest(p) {
  try {
    if (String(p.website || '')) return { ok: true, ref: 'WL-OK' };   // honeypot field filled: a bot, pretend it worked
    const clean = function (v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); };
    const d = {
      plan: clean(p.plan, 120), student: clean(p.studentName, 100), age: clean(p.studentAge, 10), parent: clean(p.parentName, 100),
      email: clean(p.email, 200).toLowerCase(), phone: clean(p.whatsapp, 30), times: clean(p.preferredTimes, 200), note: clean(p.note, 500)
    };
    if (!WL_PLAN_SLUGS[d.plan]) return { ok: false, error: 'Choose a plan.' };
    if (EN_CLOSED_PLANS.indexOf(d.plan) < 0) return { ok: false, open: true, error: 'Good news: this plan is open now. You can enrol straight away.' };
    if (!d.student || !d.parent) return { ok: false, error: 'Enter the student’s and parent’s names.' };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return { ok: false, error: 'Enter a valid email address.' };
    if (d.phone.replace(/\D/g, '').length < 10) return { ok: false, error: 'Enter a WhatsApp number we can reach.' };

    const cache = CacheService.getScriptCache(), n = Number(cache.get('wljoins') || 0);
    if (n >= WL_JOINS_PER_HOUR) return { ok: false, error: 'Too many requests right now. Please try again later.' };
    cache.put('wljoins', String(n + 1), 3600);

    let ref = '', place = 0, isNew = true, rowNo = 0;
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      const sh = wl_sheet_(), last = sh.getLastRow();
      const rows = last > 1 ? sh.getRange(2, 1, last - 1, WL_HEAD.length).getValues() : [];
      const col = function (h) { return WL_HEAD.indexOf(h); };
      let found = -1;
      rows.forEach(function (r, i) {
        if (String(r[col('Plan')]) !== d.plan || String(r[col('Status')]) !== 'Waiting') return;
        place++;
        if (found < 0 && String(r[col('Email')]).toLowerCase() === d.email && key_(r[col('StudentName')]) === key_(d.student)) found = i;
      });
      const values = function (refVal, joined, keep) {
        keep = keep || ['', '', '', ''];
        return [joined, refVal, d.plan, d.student, d.age, d.parent, d.email, d.phone, d.times, d.note, 'Waiting', '', keep[0], keep[1], keep[2], keep[3]];
      };
      if (found >= 0) {   // already waiting: update their details, keep their place
        isNew = false; ref = String(rows[found][col('Ref')]); rowNo = found + 2;
        place = 0;
        for (let i = 0; i <= found; i++) if (String(rows[i][col('Plan')]) === d.plan && String(rows[i][col('Status')]) === 'Waiting') place++;
        sh.getRange(found + 2, 1, 1, WL_HEAD.length).setNumberFormat('@').setValues([values(ref, String(rows[found][col('Joined')]), [rows[found][col('CheckIn')], rows[found][col('Confirmed')], rows[found][col('CheckIns')], rows[found][col('GroupSent')]])]);
      } else {
        ref = 'WL-' + Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
        place++; rowNo = last + 1;
        sh.getRange(last + 1, 1, 1, WL_HEAD.length).setNumberFormat('@').setValues([values(ref, iso_(new Date(), true))]);
      }
    } finally { lock.releaseLock(); }

    const short = d.plan.replace(/^Madrasah — /, '');
    if (isNew) {
      try {
        if (MailApp.getRemainingDailyQuota() > 1) {
          mail_({ to: d.email, name: SCHOOL_NAME, subject: SCHOOL_NAME + ': you are on the waitlist for ' + short,
            body: 'Assalaamu alaykum ' + d.parent.split(' ')[0] + ',\n\n' + d.student + ' is on the waitlist for Madrasah ' + short + ' (number ' + place + ' in line). ' +
                  'We will email you as soon as a place opens, with a link to enrol.\n\nYour reference: ' + ref + '\n\n' +
                  'Join our waitlist group on WhatsApp for updates: ' + WL_GROUP_LINK + '\n\n' +
                  'While you wait, private (one-on-one) classes are open now: https://www.himaayahschools.com/madrasah.html#plans\n\nJazakumullahu khayran,\n' + SCHOOL_NAME });
          try { wl_sheet_().getRange(rowNo, WL_HEAD.indexOf('GroupSent') + 1).setNumberFormat('@').setValue(iso_(new Date(), true)); } catch (e) { console.error(e); }   // the link is in this email
          if (WL_NOTIFY_STAFF) {
            const to = Session.getEffectiveUser().getEmail();
            if (to) mail_({ to: to, dean: true, name: SCHOOL_NAME, subject: SCHOOL_NAME + ': new waitlist entry (' + short + ')',
              body: d.student + ' joined the waitlist for ' + d.plan + ' (number ' + place + ').\nParent: ' + d.parent + '\nEmail: ' + d.email + '\nWhatsApp: ' + d.phone +
                    (d.times ? '\nPreferred times: ' + d.times : '') + (d.note ? '\nNote: ' + d.note : '') + '\nReference: ' + ref });
          }
        }
      } catch (err) { console.error(err); }
    }
    return { ok: true, ref: ref, place: place, updated: !isNew, group: WL_GROUP_LINK };
  } catch (err) {
    console.error(err);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

/* Menu: email everyone waiting for a plan that is open again */
function emailWaitlist() {
  const sh = wl_sheet_(), last = sh.getLastRow();
  if (last < 2) { wl_say_('The waitlist is empty.'); return; }
  const rows = sh.getRange(2, 1, last - 1, WL_HEAD.length).getValues();
  const col = function (h) { return WL_HEAD.indexOf(h); };
  let sent = 0, skipped = 0;
  rows.forEach(function (r, i) {
    const plan = String(r[col('Plan')]);
    if (String(r[col('Status')]) !== 'Waiting' || EN_CLOSED_PLANS.indexOf(plan) >= 0) return;
    if (MailApp.getRemainingDailyQuota() < 1) { skipped++; return; }
    const short = plan.replace(/^Madrasah — /, ''), link = 'https://www.himaayahschools.com/enroll.html?programme=madrasah&plan=' + (WL_PLAN_SLUGS[plan] || '');
    try {
      mail_({ to: String(r[col('Email')]), name: SCHOOL_NAME, subject: SCHOOL_NAME + ': ' + short + ' is open, enrol now',
        body: 'Assalaamu alaykum ' + String(r[col('ParentName')]).split(' ')[0] + ',\n\nGood news: Madrasah ' + short + ' is taking new students again, and ' + r[col('StudentName')] +
              ' was on our waitlist. Places are limited and go in order of enrolment.\n\nEnrol here: ' + link + '\n\nYour waitlist reference: ' + r[col('Ref')] + '\n\nJazakumullahu khayran,\n' + SCHOOL_NAME });
      sh.getRange(i + 2, col('Status') + 1).setValue('Notified');
      sh.getRange(i + 2, col('Notified') + 1).setNumberFormat('@').setValue(iso_(new Date(), true));
      sent++;
    } catch (err) { console.error(err); skipped++; }
  });
  wl_say_(sent ? 'Emailed ' + sent + ' famil' + (sent === 1 ? 'y' : 'ies') + ' about reopened plans.' + (skipped ? ' ' + skipped + ' could not be sent (daily email limit); run it again tomorrow.' : '')
               : 'Nobody to email. Only people still "Waiting" for a plan that is no longer in EN_CLOSED_PLANS (Enrol.gs) are emailed.');
}
function wl_say_(msg) {
  console.log(msg);
  try { ss_().toast(msg, 'Waitlist', 10); } catch (e) {}
}


/* Automatic: emails the waitlist once a day for any plan that is no longer in EN_CLOSED_PLANS.
   Install it once from the sheet menu: Himaayah → "Email the waitlist automatically every day". */
function waitlistAuto() { try { emailWaitlist(); } catch (e) { console.error(e); } }
function setupWaitlistAuto() {
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'waitlistAuto'; });
  if (!has) ScriptApp.newTrigger('waitlistAuto').timeBased().everyDays(1).atHour(9).create();
  wl_say_(has ? 'The daily waitlist email is already switched on.' : 'Done. Every morning, families waiting for a plan that has reopened are emailed automatically.');
}
/* ===== KEEPING IN TOUCH ===== */
const WL_SITE = 'https://www.himaayahschools.com/waitlist.html';
function wl_days_(v) {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return Math.floor((Date.now() - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86400000);
}
function wl_link_(kind, ref, email) { return WL_SITE + '?' + kind + '=' + encodeURIComponent(ref) + '&e=' + encodeURIComponent(email); }

/* Families confirm they still want a place, or ask to be removed. The link in the email carries their reference and email. */
function wl_answer_(p, leave) {
  try {
    const ref = String(p.ref || '').trim().toUpperCase().slice(0, 20), email = String(p.email || '').trim().toLowerCase().slice(0, 200);
    if (!ref || !email) return { ok: false, error: 'This link is not complete.' };
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      const sh = wl_sheet_(), last = sh.getLastRow();
      if (last < 2) return { ok: false, error: 'We could not find this entry.' };
      const rows = sh.getRange(2, 1, last - 1, WL_HEAD.length).getValues(), col = function (h) { return WL_HEAD.indexOf(h); };
      let idx = -1, place = 0;
      rows.forEach(function (r, i) { if (idx < 0 && String(r[col('Ref')]).toUpperCase() === ref && String(r[col('Email')]).toLowerCase() === email) idx = i; });
      if (idx < 0) return { ok: false, error: 'We could not find this entry.' };
      const row = rows[idx], plan = String(row[col('Plan')]);
      rows.forEach(function (r, i) { if (i <= idx && String(r[col('Plan')]) === plan && String(r[col('Status')]) === 'Waiting') place++; });
      if (leave) {
        sh.getRange(idx + 2, col('Status') + 1).setValue('Removed');
        return { ok: true, left: true, student: String(row[col('StudentName')]) };
      }
      if (String(row[col('Status')]) !== 'Waiting') return { ok: true, student: String(row[col('StudentName')]), status: String(row[col('Status')]), place: 0, group: WL_GROUP_LINK };
      sh.getRange(idx + 2, col('Confirmed') + 1).setNumberFormat('@').setValue(iso_(new Date(), true));
      return { ok: true, student: String(row[col('StudentName')]), plan: plan, place: place, group: WL_GROUP_LINK };
    } finally { lock.releaseLock(); }
  } catch (err) { console.error(err); return { ok: false, error: 'Something went wrong. Please try again.' }; }
}

/* Emails families still waiting for a closed plan, every WL_CHECK_DAYS days, up to WL_MAX_CHECKS times. Returns how many were emailed. */
function waitlistCheckin() {
  const sh = wl_sheet_(), last = sh.getLastRow();
  if (last < 2) return 0;
  const rows = sh.getRange(2, 1, last - 1, WL_HEAD.length).getValues(), col = function (h) { return WL_HEAD.indexOf(h); };
  const place = {};
  let sent = 0;
  rows.forEach(function (r, i) {
    const plan = String(r[col('Plan')]);
    if (String(r[col('Status')]) !== 'Waiting') return;
    place[plan] = (place[plan] || 0) + 1;
    if (EN_CLOSED_PLANS.indexOf(plan) < 0) return;                          // a reopened plan is handled by emailWaitlist
    const lastAsk = wl_days_(r[col('CheckIn')]), since = lastAsk != null ? lastAsk : wl_days_(r[col('Joined')]), checks = Number(r[col('CheckIns')]) || 0;
    if (since == null || since < WL_CHECK_DAYS || checks >= WL_MAX_CHECKS) return;
    const answered = wl_days_(r[col('Confirmed')]);
    if (answered != null && answered < WL_CHECK_DAYS) return;               // they confirmed in the last two weeks
    if (MailApp.getRemainingDailyQuota() < 3) return;
    const short = plan.replace(/^Madrasah — /, ''), email = String(r[col('Email')]), ref = String(r[col('Ref')]);
    try {
      mail_({ to: email, name: SCHOOL_NAME, subject: SCHOOL_NAME + ': are you still waiting for a place?',
        body: 'Assalaamu alaykum ' + String(r[col('ParentName')]).split(' ')[0] + ',\n\n' + r[col('StudentName')] + ' is on the waitlist for Madrasah ' + short + ' (number ' + place[plan] + ' in line). ' +
              'Places have not opened yet. Please tell us whether you still want one, so we keep it for you.\n\n' +
              'Yes, we are still waiting: ' + wl_link_('confirm', ref, email) + '\n' +
              'No, please remove us: ' + wl_link_('leave', ref, email) + '\n\n' +
              'Our waitlist group on WhatsApp shares waitlist updates: ' + WL_GROUP_LINK + '\n\n' +
              'Private (one-on-one) classes are open now if you would rather start sooner: https://www.himaayahschools.com/madrasah.html#plans\n\nJazakumullahu khayran,\n' + SCHOOL_NAME });
      sh.getRange(i + 2, col('CheckIn') + 1).setNumberFormat('@').setValue(iso_(new Date(), true));
      sh.getRange(i + 2, col('CheckIns') + 1).setNumberFormat('@').setValue(String(checks + 1));
      if (!String(r[col('GroupSent')] || '')) sh.getRange(i + 2, col('GroupSent') + 1).setNumberFormat('@').setValue(iso_(new Date(), true));
      sent++;
    } catch (err) { console.error(err); }
  });
  return sent;
}
function waitlistCheckinNow() { const n = waitlistCheckin(); wl_say_(n ? 'Asked ' + n + ' famil' + (n === 1 ? 'y' : 'ies') + ' whether they are still waiting.' : 'Nobody is due a check-in yet.'); }
function setupWaitlistCheckin() {
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'waitlistCheckinAuto'; });
  if (!has) ScriptApp.newTrigger('waitlistCheckinAuto').timeBased().everyDays(1).atHour(10).create();
  wl_say_(has ? 'The daily waitlist check-in is already switched on.' : 'Done. Every morning, families who have waited ' + WL_CHECK_DAYS + ' days are asked whether they still want their place.');
}
function waitlistCheckinAuto() {
  try { waitlistCheckin(); } catch (e) { console.error(e); }
  try { waitlistSendGroupLink(); } catch (e) { console.error(e); }       // anyone waiting who has not had the group link yet gets it
}

/* A few lines for the daily digest: who is waiting, who confirmed, who has not answered. */
function wl_summary_() {
  const sh = wl_sheet_(), last = sh.getLastRow();
  if (last < 2) return '';
  const rows = sh.getRange(2, 1, last - 1, WL_HEAD.length).getValues(), col = function (h) { return WL_HEAD.indexOf(h); };
  const by = {}; let waiting = 0, confirmed = 0, silent = 0;
  rows.forEach(function (r) {
    if (String(r[col('Status')]) !== 'Waiting') return;
    waiting++; const plan = String(r[col('Plan')]).replace(/^Madrasah — /, ''); by[plan] = (by[plan] || 0) + 1;
    const c = wl_days_(r[col('Confirmed')]);
    if (c != null && c <= 30) confirmed++;
    if ((Number(r[col('CheckIns')]) || 0) >= WL_MAX_CHECKS && (c == null || c > 30)) silent++;
  });
  if (!waiting) return '';
  return 'Waitlist: ' + waiting + ' waiting (' + Object.keys(by).map(function (k) { return k + ' ' + by[k]; }).join(', ') + '). ' + confirmed + ' confirmed in the last 30 days. ' +
    silent + ' did not answer ' + WL_MAX_CHECKS + ' check-ins, so call or message them.';
}

/* Emails the WhatsApp group link, once, to every family still waiting who has not had it. Returns how many were emailed. */
function waitlistSendGroupLink() {
  const sh = wl_sheet_(), last = sh.getLastRow();
  if (last < 2) return 0;
  const rows = sh.getRange(2, 1, last - 1, WL_HEAD.length).getValues(), col = function (h) { return WL_HEAD.indexOf(h); };
  const place = {};
  let sent = 0;
  rows.forEach(function (r, i) {
    if (String(r[col('Status')]) !== 'Waiting') return;
    const plan = String(r[col('Plan')]); place[plan] = (place[plan] || 0) + 1;
    if (String(r[col('GroupSent')] || '') || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(r[col('Email')]))) return;
    if (MailApp.getRemainingDailyQuota() < 3) return;
    const short = plan.replace(/^Madrasah — /, '');
    try {
      mail_({ to: String(r[col('Email')]), name: SCHOOL_NAME, subject: SCHOOL_NAME + ': join our waitlist group on WhatsApp',
        body: 'Assalaamu alaykum ' + String(r[col('ParentName')]).split(' ')[0] + ',\n\n' + r[col('StudentName')] + ' is on the waitlist for Madrasah ' + short + ' (number ' + place[plan] + ' in line). ' +
              'We have a WhatsApp group for families on the waitlist, where we share updates. You are welcome to join:\n\n' + WL_GROUP_LINK + '\n\n' +
              'Your waitlist reference: ' + r[col('Ref')] + '\n\nJazakumullahu khayran,\n' + SCHOOL_NAME });
      sh.getRange(i + 2, col('GroupSent') + 1).setNumberFormat('@').setValue(iso_(new Date(), true));
      sent++;
    } catch (err) { console.error(err); }
  });
  return sent;
}
function waitlistSendGroupLinkNow() { const n = waitlistSendGroupLink(); wl_say_(n ? 'Sent the group link to ' + n + ' famil' + (n === 1 ? 'y' : 'ies') + '.' : 'Everyone waiting has already had the group link.'); }
