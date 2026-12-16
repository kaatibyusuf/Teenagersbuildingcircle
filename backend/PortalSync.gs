/* PortalSync.gs: keeps a read-only copy of the tabs the Owner, Dean and staff portals need in the new database (Supabase).
 *
 * Run  portalSyncNow  once (the first copy), then  portalSyncSetup  (repeats every minute). It sends a tab only when its contents changed,
 * and does nothing at all when the sheet has not changed. Bank details (BankName, AccountNumber, AccountName) are NEVER sent. Access codes are
 * sent only for the Owners, Deans, StaffRegistry, Students and AcademyStudents tabs, and only in their protected form (h1$...).
 * Uses the script property EXAM_SYNC_SECRET (the same one ExamSync.gs uses).
 *  portalSyncStatus  shows when it last ran.  portalSyncStop  removes the trigger.
 */
const PSY_URL = 'https://www.himaayahschools.com/api/portal-sync';
const PSY_TABS = ['Students', 'Announcements', 'AcademyStudents', 'SkillsStudents', 'Payments', 'AcademyPayments', 'SkillsPayments', 'Enrolments', 'Referrers', 'Referral earnings',
  'Waitlist', 'Subscribers', 'Newsletter', 'Card payments', 'WhatsApp enquiries', 'Owners', 'Deans', 'StaffRegistry', 'StaffLog',
  'Hifdh', 'Murajaah', 'Results', 'Materials', 'Assignments', 'Submissions', 'Library',
  'AcademyTutors', 'AcademyAdmins', 'Admins', 'Teachers', 'AcademyMocks', 'AcademyReading', 'AcademyAnnouncements', 'AcademyAttendance', 'AcademyTasks', 'AcademyTaskSubmissions', 'AcademyTests',
  'AcademyAttempts', 'AcademyGroups', 'AcademyFamilies', 'AcademyFamilyPosts', 'AcademySessions', 'Parents', 'Attendance', 'Timetable', 'Routine', 'Recordings', 'Pillars', 'TBCSessions', 'Librarians',
  'SkillsTutors', 'SkillsAdmins', 'SkillsProjects', 'SkillsSubmissions', 'SkillsAttendance', 'SkillsAnnouncements', 'SkillsCurriculum'];
const PSY_SIGN_IN_TABS = ['Owners', 'Deans', 'StaffRegistry', 'Students', 'AcademyStudents', 'AcademyTutors', 'AcademyAdmins', 'Admins', 'Parents', 'Teachers', 'Librarians', 'SkillsStudents', 'SkillsTutors', 'SkillsAdmins'];            // only these send an access code, and only a protected one (h1$...)
const PSY_TAB_SKIP = { Deans: /^(Email|Telegram)$/i, AcademyAdmins: /^Email$/i, Admins: /^Email$/i, Teachers: /^Email$/i, Parents: /^(Email|WhatsApp)$/i, Recordings: /^(FileID|Mime)$/i, AcademyAttempts: /^Answers$/i, SkillsTutors: /^(Email|WhatsApp)$/i, SkillsAdmins: /^Email$/i };   // columns a tab never sends
const PSY_SKIP_COLS = /^(BankName|AccountNumber|AccountName|Account Details)$/i;
const PSY_MAX_CHARS = 3000000;

function psy_props_() { return PropertiesService.getScriptProperties(); }
function psy_cell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), "yyyy-MM-dd'T'HH:mm:ss");
  return v;
}
function psy_rows_(name) {
  const sh = ss_().getSheetByName(name); if (!sh) return null;
  const v = sh.getDataRange().getValues(); if (!v.length) return [];
  const head = v[0].map(function (h) { return String(h).trim(); }), out = [];
  for (let i = 1; i < v.length; i++) {
    const o = { _row: i + 1 }; let any = false;
    for (let c = 0; c < head.length; c++) {
      if (!head[c] || PSY_SKIP_COLS.test(head[c])) continue;
      if (PSY_TAB_SKIP[name] && PSY_TAB_SKIP[name].test(head[c])) continue;
      if (/^AccessCode$/i.test(head[c]) && (PSY_SIGN_IN_TABS.indexOf(name) < 0 || !/^h1\$/.test(String(v[i][c])))) continue;   // codes of other people, and unprotected codes, never leave the sheet
      const x = psy_cell_(v[i][c]); if (x !== '' && x != null) any = true; o[head[c]] = x;
    }
    if (any) out.push(o);
  }
  return out;
}
function psy_hash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function psy_post_(body) {
  const secret = psy_props_().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  body.secret = secret;
  const r = UrlFetchApp.fetch(PSY_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
  let d; try { d = JSON.parse(r.getContentText()); } catch (e) { throw new Error('The new database did not answer properly (HTTP ' + r.getResponseCode() + ').'); }
  return d;
}

function portalSyncNow(force) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { console.log('Another portal sync is running.'); return; }
  try {
    const modified = DriveApp.getFileById(ss_().getId()).getLastUpdated().getTime();
    if (!force && Number(psy_props_().getProperty('PSY_LAST') || 0) >= modified) return;           // the sheet has not changed
    const marks = JSON.parse(psy_props_().getProperty('PSY_HASHES') || '{}'), sent = [], missing = [];
    for (let i = 0; i < PSY_TABS.length; i++) {
      const name = PSY_TABS[i], rows = psy_rows_(name);
      if (rows === null) { missing.push(name); continue; }
      const text = JSON.stringify(rows), hash = psy_hash_(text);
      if (!force && marks[name] === hash) continue;
      if (text.length > PSY_MAX_CHARS) { console.log(name + ' is too large to copy in one piece (' + rows.length + ' rows).'); continue; }
      const d = psy_post_({ tab: name, rows: rows, hash: hash });
      if (d && d.stop) { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'portalSyncNow') ScriptApp.deleteTrigger(t); }); console.log(d.error); return; }
      if (!d || d.ok === false) throw new Error(name + ': ' + ((d && d.error) || 'the copy was refused.'));
      marks[name] = hash; sent.push(name + ' (' + rows.length + ')');
    }
    psy_props_().setProperty('PSY_HASHES', JSON.stringify(marks));
    psy_props_().setProperty('PSY_LAST', String(modified));
    if (sent.length || missing.length) console.log('Portal sync: sent ' + (sent.join(', ') || 'nothing') + (missing.length ? '. Tabs not found: ' + missing.join(', ') : '') + '.');
  } finally { lock.releaseLock(); }
}
/* Sends every tab again, even if nothing changed. Run it once after a new tab (such as Deans) is added to the list. */
function portalSyncAll() { portalSyncNow(true); }
function portalSyncSetup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'portalSyncNow') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('portalSyncNow').timeBased().everyMinutes(1).create();
  console.log('Portal sync trigger made: every minute.');
}
function portalSyncStop() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'portalSyncNow') ScriptApp.deleteTrigger(t); });
  console.log('Portal sync stopped.');
}
function portalSyncStatus() {
  const on = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'portalSyncNow'; });
  const last = Number(psy_props_().getProperty('PSY_LAST') || 0), marks = JSON.parse(psy_props_().getProperty('PSY_HASHES') || '{}');
  console.log('Trigger: ' + (on ? 'on' : 'off') + ' | last sheet change copied: ' + (last ? new Date(last) : 'never') + ' | tabs copied: ' + Object.keys(marks).length + ' of ' + PSY_TABS.length);
}

/* end of PortalSync.gs */
