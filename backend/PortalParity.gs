/* PortalParity.gs: compares the Owner dashboard (Owner.gs) and the Dean dashboard (Dean.gs) from the sheet with the same pages from the new database. Read only.
 * Run  portalParityCheck  (Owner) or  deanParityCheck  (Dean) from the Apps Script editor after  portalSyncNow. Needs ExamParity.gs (for the comparison) and EXAM_SYNC_SECRET.
 * The parts of the dashboard that are not on the new database yet (staff pay, sponsorships, testimonials, trials, placement tests, progress reports,
 * the email allowance) and bank details are left out of the comparison. */
const PPA_URL = 'https://www.himaayahschools.com/api/owner';
function portalParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const r = UrlFetchApp.fetch(PPA_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'dashboard', secret: secret }), muteHttpExceptions: true });
  let mine; try { mine = JSON.parse(r.getContentText()); } catch (e) { throw new Error('The new database did not answer properly (HTTP ' + r.getResponseCode() + ').'); }
  if (!mine || mine.ok === false) throw new Error((mine && mine.error) || 'The new database could not build the dashboard.');
  const sheet = JSON.parse(JSON.stringify(ow_payload_({ OwnerID: 'PARITY', Name: 'Parity check' })));
  ['mail', 'reports', 'sponsors', 'testimonials', 'trials', 'placement', 'salaries', 'projection'].forEach(function (k) { delete sheet[k]; });
  sheet.referrals.due.forEach(function (d) { delete d.Bank; delete d.AccountNumber; delete d.AccountName; });
  const parts = ['today', 'term', 'kpi', 'months', 'resits', 'sources', 'enquiries', 'active', 'enrol', 'overdue', 'referrals', 'waitlist', 'newsletter', 'attention'], bad = [];
  parts.forEach(function (k) { const d = exp_diff_(JSON.parse(JSON.stringify(sheet[k])), JSON.parse(JSON.stringify(mine[k])), k); if (d) bad.push(d); });
  console.log('Owner dashboard parity: ' + parts.length + ' sections compared. Differences: ' + bad.length + '.');
  bad.forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Dean dashboard (dean.html). Same idea; free class bookings, placement tests, stories and progress reports are not on the new database yet and are left out. */
const PPA_DEAN_URL = 'https://www.himaayahschools.com/api/dean';
function deanParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const r = UrlFetchApp.fetch(PPA_DEAN_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'dashboard', secret: secret }), muteHttpExceptions: true });
  let mine; try { mine = JSON.parse(r.getContentText()); } catch (e) { throw new Error('The new database did not answer properly (HTTP ' + r.getResponseCode() + ').'); }
  if (!mine || mine.ok === false) throw new Error((mine && mine.error) || 'The new database could not build the dashboard.');
  const sheet = JSON.parse(JSON.stringify(dean_payload_({ DeanID: 'PARITY', Name: 'Parity check' })));
  const parts = ['today', 'term', 'me', 'kpi', 'active', 'enquiries', 'enrol', 'overdue', 'waitlist', 'newsletter', 'attention', 'recent', 'payments', 'students', 'owing'], bad = [];
  parts.forEach(function (k) { const d = exp_diff_(JSON.parse(JSON.stringify(sheet[k])), JSON.parse(JSON.stringify(mine[k])), k); if (d) bad.push(d); });
  console.log('Dean dashboard parity: ' + parts.length + ' sections compared. Differences: ' + bad.length + '.');
  bad.forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Madrasah student dashboard: the numbers of the first screen (progress, results, assignments, payments, materials) must be the same on both sides,
   for each of up to 30 active students (the school's day; the fee-locked ones too). The timetable, recordings and routine are compared too.
   The personal note stays on Apps Script, so it is not compared. */
const PPA_STUDENT_URL = 'https://www.himaayahschools.com/api/student';
function studentParityCheck(limit) {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const rows = table_('Students').rows.filter(function (r) { return r.StudentID && key_(r.Active) !== 'FALSE'; }).slice(0, Math.max(1, Number(limit) || 30));
  const ask = function (r) { return { url: PPA_STUDENT_URL, method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, id: String(r.StudentID).trim(), tz: '' }), muteHttpExceptions: true }; };
  const answers = [], bad = [];
  for (let i = 0; i < rows.length; i += 4) {   // a few at a time, so the check does not flood the database's connection limit
    const got = UrlFetchApp.fetchAll(rows.slice(i, i + 4).map(ask));
    got.forEach(function (g, j) {
      let t = g.getContentText(), ok; try { ok = JSON.parse(t).ok !== false; } catch (e) { ok = false; }
      if (!ok) { Utilities.sleep(800); t = UrlFetchApp.fetch(PPA_STUDENT_URL, ask(rows[i + j])).getContentText(); }   // one more try
      answers.push({ getContentText: function () { return t; }, getResponseCode: function () { return g.getResponseCode(); } });
    });
  }
  const was = REQ_TZ_; REQ_TZ_ = '';
  try {
    rows.forEach(function (r, i) {
      let mine; try { mine = JSON.parse(answers[i].getContentText()); } catch (e) { bad.push(r.StudentID + ': the new database did not answer properly (HTTP ' + answers[i].getResponseCode() + ')'); return; }
      if (!mine || mine.ok === false) { bad.push(r.StudentID + ': ' + ((mine && mine.error) || 'no answer')); return; }
      const sheet = JSON.parse(JSON.stringify(payloadBase_(r)));
      (sheet.assignments || []).forEach(function (x) { if (x.Submission) delete x.Submission.Rec; }); (mine.assignments || []).forEach(function (x) { if (x.Submission) delete x.Submission.Rec; });   // voice answers come from Apps Script
      ['note'].forEach(function (k) { delete sheet[k]; delete mine[k]; });
      const d = exp_diff_(sheet, mine, r.StudentID); if (d) bad.push(d);
    });
  } finally { REQ_TZ_ = was; }
  console.log('Student dashboard parity: ' + rows.length + ' students compared. Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Academy student dashboard: everything on the first screen (card, classes, mocks, reading, attendance, tasks, CBT list, leaderboard, family, Sunday mock board,
   announcements, payments) must be the same on both sides, for each of up to 30 active Academy students (the school's day; the fee-locked ones too).
   The personal note stays on Apps Script, so it is not compared. */
const PPA_ACADEMY_URL = 'https://www.himaayahschools.com/api/academy';
function academyParityCheck(limit) {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const rows = acd_t_(ACD.Students).rows.filter(function (r) { return r.StudentID && key_(r.Active) !== 'FALSE'; }).slice(0, Math.max(1, Number(limit) || 30));
  const ask = function (r) { return { url: PPA_ACADEMY_URL, method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, id: String(r.StudentID).trim(), tz: '' }), muteHttpExceptions: true }; };
  const answers = [], bad = [];
  for (let i = 0; i < rows.length; i += 4) {   // a few at a time, so the check does not flood the database's connection limit
    const got = UrlFetchApp.fetchAll(rows.slice(i, i + 4).map(ask));
    got.forEach(function (g, j) {
      let t = g.getContentText(), ok; try { ok = JSON.parse(t).ok !== false; } catch (e) { ok = false; }
      if (!ok) { Utilities.sleep(800); t = UrlFetchApp.fetch(PPA_ACADEMY_URL, ask(rows[i + j])).getContentText(); }   // one more try
      answers.push({ getContentText: function () { return t; }, getResponseCode: function () { return g.getResponseCode(); } });
    });
  }
  const was = REQ_TZ_; REQ_TZ_ = '';
  try {
    const cache = CacheService.getScriptCache();   // the old side keeps the leaderboards for a few minutes: clear them so both sides are worked out now
    cache.remove('acd_board'); try { acm_series_(acd_ctx_()).forEach(function (s) { cache.remove('acm_st_' + s.series); }); } catch (e) {}
    rows.forEach(function (r, i) {
      let mine; try { mine = JSON.parse(answers[i].getContentText()); } catch (e) { bad.push(r.StudentID + ': the new database did not answer properly (HTTP ' + answers[i].getResponseCode() + ')'); return; }
      if (!mine || mine.ok === false) { bad.push(r.StudentID + ': ' + ((mine && mine.error) || 'no answer')); return; }
      const sheet = JSON.parse(JSON.stringify(acdStudentPayloadBase_(r)));
      const d = exp_diff_(sheet, mine, r.StudentID); if (d) bad.push(d);
    });
  } finally { REQ_TZ_ = was; }
  console.log('Academy dashboard parity: ' + rows.length + ' students compared. Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Academy mentor portal (academy-tutor.html): the whole page for each active mentor, compared with the new database's answer. Same rules as the checks above. */
const PPA_TUTOR_URL = 'https://www.himaayahschools.com/api/academy-tutor';
function academyTutorParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const rows = acd_t_(ACD.Tutors).rows.filter(function (r) { return r.TutorID && key_(r.Active) !== 'FALSE'; });
  const ask = function (r) { return { url: PPA_TUTOR_URL, method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, id: String(r.TutorID).trim() }), muteHttpExceptions: true }; };
  const answers = [], bad = [];
  for (let i = 0; i < rows.length; i += 4) {
    const got = UrlFetchApp.fetchAll(rows.slice(i, i + 4).map(ask));
    got.forEach(function (g, j) {
      let t = g.getContentText(), ok; try { ok = JSON.parse(t).ok !== false; } catch (e) { ok = false; }
      if (!ok) { Utilities.sleep(800); t = UrlFetchApp.fetch(PPA_TUTOR_URL, ask(rows[i + j])).getContentText(); }
      answers.push({ getContentText: function () { return t; }, getResponseCode: function () { return g.getResponseCode(); } });
    });
  }
  const cache = CacheService.getScriptCache(); cache.remove('acd_board');
  rows.forEach(function (r, i) {
    let mine; try { mine = JSON.parse(answers[i].getContentText()); } catch (e) { bad.push(r.TutorID + ': the new database did not answer properly (HTTP ' + answers[i].getResponseCode() + ')'); return; }
    if (!mine || mine.ok === false) { bad.push(r.TutorID + ': ' + ((mine && mine.error) || 'no answer')); return; }
    const sheet = JSON.parse(JSON.stringify(acd_tutorPayload_(r)));
    const d = exp_diff_(sheet, mine, r.TutorID); if (d) bad.push(d);
  });
  console.log('Academy mentor parity: ' + rows.length + ' mentors compared. Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Academy admin portal (academy-admin.html): the whole page for each active admin, compared with the new database's answer. Same rules as the checks above. */
const PPA_ADMIN_URL = 'https://www.himaayahschools.com/api/academy-admin';
function academyAdminParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const rows = acd_t_(ACD.Admins).rows.filter(function (r) { return r.AdminID && key_(r.Active) !== 'FALSE'; });
  const ask = function (r) { return { url: PPA_ADMIN_URL, method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, id: String(r.AdminID).trim() }), muteHttpExceptions: true }; };
  const bad = [];
  CacheService.getScriptCache().remove('acd_board');
  rows.forEach(function (r) {
    let t = UrlFetchApp.fetch(PPA_ADMIN_URL, ask(r)).getContentText(), mine; try { mine = JSON.parse(t); } catch (e) { mine = null; }
    if (!mine || mine.ok === false) { Utilities.sleep(800); t = UrlFetchApp.fetch(PPA_ADMIN_URL, ask(r)).getContentText(); try { mine = JSON.parse(t); } catch (e) { mine = null; } }
    if (!mine || mine.ok === false) { bad.push(r.AdminID + ': ' + ((mine && mine.error) || 'the new database did not answer properly')); return; }
    const sheet = JSON.parse(JSON.stringify(acd_adminPayload_(r)));
    const d = exp_diff_(sheet, mine, r.AdminID); if (d) bad.push(d);
  });
  console.log('Academy admin parity: ' + rows.length + ' admins compared. Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Madrasah admin portal (admin.html) and the Teenagers Building Circle admin portal (tbc-admin.html): each active admin's page for both portals, compared with the new database's answer. Same rules as the checks above. */
const PPA_ADM_URL = 'https://www.himaayahschools.com/api/admin';
function adminParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const rows = table_('Admins').rows.filter(function (r) { return r.AdminID && key_(r.Active) !== 'FALSE'; });
  const bad = []; let n = 0;
  rows.forEach(function (r) {
    [false, true].forEach(function (tbc) {
      const ask = function () { return UrlFetchApp.fetch(PPA_ADM_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, id: String(r.AdminID).trim(), tbc: tbc }), muteHttpExceptions: true }).getContentText(); };
      let mine; try { mine = JSON.parse(ask()); } catch (e) { mine = null; }
      if (!mine || mine.ok === false) { Utilities.sleep(800); try { mine = JSON.parse(ask()); } catch (e) { mine = null; } }
      const label = r.AdminID + (tbc ? ' (TBC)' : ' (Madrasah)');
      if (!mine || mine.ok === false) { bad.push(label + ': ' + ((mine && mine.error) || 'the new database did not answer properly')); return; }
      const sheet = JSON.parse(JSON.stringify(adm_state_(r, tbc)));
      n++;
      const d = exp_diff_(sheet, mine, label); if (d) bad.push(d);
    });
  });
  console.log('Admin parity: ' + n + ' pages compared (' + rows.length + ' admins, Madrasah and TBC each). Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The parent view (parent.html): each active parent's page for Madrasah and Academy children, compared with the new database's answer. Teenagers Building Circle and Skills School children are not on the new backend yet and are skipped. Same rules as the checks above. */
const PPA_PAR_URL = 'https://www.himaayahschools.com/api/parents';
function parentsParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const rows = par_tab_().rows.filter(function (r) { return r.ParentID && key_(r.Active) !== 'FALSE'; });
  const bad = []; let n = 0, skipped = 0;
  rows.forEach(function (r) {
    const f = par_student_(r.ParentID);
    if (!f || f.prog === 'skills' || (f.prog === 'madrasah' && typeof tbcIs_ === 'function' && tbcIs_(f.st))) { skipped++; return; }
    const ask = function () { return UrlFetchApp.fetch(PPA_PAR_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, id: String(r.ParentID).trim() }), muteHttpExceptions: true }).getContentText(); };
    let mine; try { mine = JSON.parse(ask()); } catch (e) { mine = null; }
    if (!mine || mine.ok === false) { Utilities.sleep(800); try { mine = JSON.parse(ask()); } catch (e) { mine = null; } }
    if (!mine || mine.ok === false) { bad.push(r.ParentID + ': ' + ((mine && mine.error) || 'the new database did not answer properly')); return; }
    const out = par_payload_(f.prog, f.st);
    out.ok = true; out.programmeLabel = PAR_LABEL[out.programme]; out.parentName = String(r.Name || ''); out.today = today_();
    n++;
    const d = exp_diff_(JSON.parse(JSON.stringify(out)), mine, String(r.ParentID)); if (d) bad.push(d);
  });
  console.log('Parent parity: ' + n + ' parents compared (' + skipped + ' skipped: Teenagers Building Circle or Skills School). Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Teacher portal (teacher.html): each active teacher's page compared with the new database's answer. The recitations and voice answers are compared too. Same rules as the checks above. */
const PPA_TCH_URL = 'https://www.himaayahschools.com/api/teacher';
function teacherParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const rows = table_('Teachers').rows.filter(function (r) { return r.TeacherID && key_(r.Active) !== 'FALSE'; });
  const bad = []; let n = 0;
  rows.forEach(function (r) {
    const ask = function () { return UrlFetchApp.fetch(PPA_TCH_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, id: String(r.TeacherID).trim() }), muteHttpExceptions: true }).getContentText(); };
    let mine; try { mine = JSON.parse(ask()); } catch (e) { mine = null; }
    if (!mine || mine.ok === false) { Utilities.sleep(800); try { mine = JSON.parse(ask()); } catch (e) { mine = null; } }
    if (!mine || mine.ok === false) { bad.push(r.TeacherID + ': ' + ((mine && mine.error) || 'the new database did not answer properly')); return; }
    const sheet = JSON.parse(JSON.stringify(tchPayload_(r)));
    n++;
    const d = exp_diff_(sheet, mine, String(r.TeacherID)); if (d) bad.push(d);
  });
  console.log('Teacher parity: ' + n + ' teachers compared. Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Teenagers Building Circle student page (tbc-dashboard.html): up to 30 active TBC students (the school's day; the fee-locked ones are skipped, Apps Script answers those). The session guides (signed links) and the personal note stay on Apps Script, so they are not compared. Same rules as the checks above. */
const PPA_TBC_URL = 'https://www.himaayahschools.com/api/tbc';
function tbcParityCheck(limit) {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const was = REQ_TZ_; REQ_TZ_ = '';
  const rows = table_('Students').rows.filter(function (r) { return r.StudentID && key_(r.Active) !== 'FALSE' && tbcIs_(r) && payStatus_(r) !== 'Overdue'; }).slice(0, limit || 30);
  const bad = []; let n = 0;
  try {
    rows.forEach(function (r) {
      const ask = function () { return UrlFetchApp.fetch(PPA_TBC_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, id: String(r.StudentID).trim() }), muteHttpExceptions: true }).getContentText(); };
      let mine; try { mine = JSON.parse(ask()); } catch (e) { mine = null; }
      if (!mine || mine.ok === false) { Utilities.sleep(800); try { mine = JSON.parse(ask()); } catch (e) { mine = null; } }
      if (!mine || mine.ok === false) { bad.push(r.StudentID + ': ' + ((mine && mine.error) || 'the new database did not answer properly')); return; }
      const sheet = JSON.parse(JSON.stringify(tbcPayloadBase_(r)));
      (sheet.assignments || []).forEach(function (x) { if (x.Submission) delete x.Submission.Rec; }); (mine.assignments || []).forEach(function (x) { if (x.Submission) delete x.Submission.Rec; });   // voice answers come from Apps Script
      ['guides', 'note'].forEach(function (k) { delete sheet[k]; delete mine[k]; });
      n++;
      const d = exp_diff_(sheet, mine, r.StudentID); if (d) bad.push(d);
    });
  } finally { REQ_TZ_ = was; }
  console.log('TBC student parity: ' + n + ' students compared. Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Librarian portal (librarian.html): each active librarian's page compared with the new database's answer. Same rules as the checks above.
   Note: like signing in, this gives any library row without an ItemID its ID (lb_ensureIds_). */
const PPA_LB_URL = 'https://www.himaayahschools.com/api/librarian';
function librarianParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const rows = table_(LB_TAB).rows.filter(function (r) { return r.LibrarianID && key_(r.Active) !== 'FALSE'; });
  const bad = []; let n = 0;
  rows.forEach(function (r) {
    const sheet = JSON.parse(JSON.stringify(lb_state_(r)));
    const ask = function () { return UrlFetchApp.fetch(PPA_LB_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, id: String(r.LibrarianID).trim() }), muteHttpExceptions: true }).getContentText(); };
    let mine; try { mine = JSON.parse(ask()); } catch (e) { mine = null; }
    if (!mine || mine.ok === false) { Utilities.sleep(800); try { mine = JSON.parse(ask()); } catch (e) { mine = null; } }
    if (!mine || mine.ok === false) { bad.push(r.LibrarianID + ': ' + ((mine && mine.error) || 'the new database did not answer properly')); return; }
    n++;
    const d = exp_diff_(sheet, mine, String(r.LibrarianID)); if (d) bad.push(d);
  });
  console.log('Librarian parity: ' + n + ' librarians compared. Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The public enrolment status page (admission-status.html): for up to 60 of the newest enrolments that have an email or phone number on file, the sheet's answer compared with the new database's. */
const PPA_ENQ_URL = 'https://www.himaayahschools.com/api/admissions';
function admissionsParityCheck(limit) {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const rows = table_(EN_TAB).rows.filter(function (r) { return /^ENR-[A-Z0-9]{4,12}$/i.test(String(r.Ref || '').trim()); }).slice(-(Number(limit) || 60));
  const bad = []; let n = 0;
  rows.forEach(function (r) {
    const contact = ['KinEmail', 'StudentEmail', 'LoginEmail', 'KinPhone'].map(function (k) { return String(r[k] || '').trim(); }).filter(function (x) { return x && (x.indexOf('@') >= 0 || String(x).replace(/\D/g, '').length >= 9); })[0];
    if (!contact) return;
    const ref = String(r.Ref).trim().toUpperCase();
    const sheet = adm_status_({ ref: ref, contact: contact });
    if (!sheet || sheet.ok === false) { bad.push(ref + ': the sheet did not answer (' + (sheet && sheet.error) + ')'); return; }
    const ask = function () { return UrlFetchApp.fetch(PPA_ENQ_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, ref: ref }), muteHttpExceptions: true }).getContentText(); };
    let mine; try { mine = JSON.parse(ask()); } catch (e) { mine = null; }
    if (!mine || mine.ok === false) { Utilities.sleep(800); try { mine = JSON.parse(ask()); } catch (e) { mine = null; } }
    if (!mine || mine.ok === false) { bad.push(ref + ': ' + ((mine && mine.error) || 'the new database did not answer properly')); return; }
    n++;
    const d = exp_diff_(JSON.parse(JSON.stringify(sheet)), mine, ref); if (d) bad.push(d);
  });
  console.log('Enrolment status parity: ' + n + ' enrolments compared. Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Skills School portals (skills-dashboard.html, skills-tutor.html, skills-admin.html): each active student's, tutor's and admin's page compared with the new database's answer.
   The personal note stays on Apps Script, so it is not compared. A fee-locked student is compared on the base page (the pay-now screen is Apps Script's). Same rules as the checks above. */
const PPA_SKILLS_URL = 'https://www.himaayahschools.com/api/skills';
function skillsParityCheck(limit) {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const max = Math.max(1, Number(limit) || 30);
  const kinds = [
    { who: 'student', label: 'students', tab: SK.Students, id: 'StudentID', build: function (r) { return skStudentPayloadBase_(r); } },
    { who: 'tutor', label: 'tutors', tab: SK.Tutors, id: 'TutorID', build: function (r) { return sk_tutorPayload_(r); } },
    { who: 'admin', label: 'admins', tab: SK.Admins, id: 'AdminID', build: function (r) { return sk_adminPayload_(r); } }
  ];
  const bad = [], counts = [], was = REQ_TZ_; REQ_TZ_ = '';
  try {
    kinds.forEach(function (k) {
      let rows = []; try { rows = table_(k.tab).rows.filter(function (r) { return r[k.id] && key_(r.Active) !== 'FALSE'; }).slice(0, max); } catch (e) { counts.push(k.label + ' 0 (tab not set up)'); return; }
      const ask = function (r) { return { url: PPA_SKILLS_URL, method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret, who: k.who, id: String(r[k.id]).trim(), tz: '' }), muteHttpExceptions: true }; };
      const answers = [];
      for (let i = 0; i < rows.length; i += 4) {   // a few at a time, so the check does not flood the database's connection limit
        const got = UrlFetchApp.fetchAll(rows.slice(i, i + 4).map(ask));
        got.forEach(function (g, j) {
          let t = g.getContentText(), ok; try { ok = JSON.parse(t).ok !== false; } catch (e) { ok = false; }
          if (!ok) { Utilities.sleep(800); t = UrlFetchApp.fetch(PPA_SKILLS_URL, ask(rows[i + j])).getContentText(); }   // one more try
          answers.push({ getContentText: function () { return t; }, getResponseCode: function () { return g.getResponseCode(); } });
        });
      }
      rows.forEach(function (r, i) {
        const id = String(r[k.id]).trim();
        let mine; try { mine = JSON.parse(answers[i].getContentText()); } catch (e) { bad.push(id + ': the new database did not answer properly (HTTP ' + answers[i].getResponseCode() + ')'); return; }
        if (!mine || mine.ok === false) { bad.push(id + ': ' + ((mine && mine.error) || 'no answer')); return; }
        const sheet = JSON.parse(JSON.stringify(k.build(r)));
        ['note'].forEach(function (f) { delete sheet[f]; delete mine[f]; });
        const d = exp_diff_(sheet, mine, id); if (d) bad.push(d);
      });
      counts.push(k.label + ' ' + rows.length);
    });
  } finally { REQ_TZ_ = was; }
  console.log('Skills School parity: ' + counts.join(', ') + ' compared. Differences: ' + bad.length + '.');
  bad.slice(0, 30).forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}
