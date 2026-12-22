/**
 * Dean of Students Affairs panel (dean.html)
 *
 * The same people-side view as the Owner dashboard, without the school's finances. The Dean can see and do:
 *   - who has just enrolled, who is waiting to be confirmed, who has paid and who is overdue (each payment with its amount),
 *   - confirm or reject enrolments, record a fee payment for a student, handle enquiries, free class bookings and stories,
 *   - find any student, see the waitlist, placement tests, progress reports and newsletter numbers,
 *   - reset a student's, teacher's or parent's access code (Resets.gs, role "dean").
 * The Dean can NOT see or do: staff salaries and bank details, income charts and totals, the revenue projection,
 * referral payouts, the Sponsorship Fund, or anything about the Owner and admin logins. Those routes simply do not exist in this file.
 * The page's data is picked from an allow-list below, so a new Owner figure never reaches the Dean by accident.
 *
 * He is also emailed. mail_ (Mail.gs) adds the Dean's address as a blind copy on any staff email sent with  dean: true,
 * and deanDigest sends a short summary each morning.
 *
 * SETUP
 *   1. Add this file, then run Himaayah → Set up the Dean of Students panel. It creates a "Deans" tab with one login (DN-001, "DSA")
 *      and shows the access code once.
 *   2. Type his email address in the Email column of the Deans tab (without it he gets no emails).
 *   3. Run Himaayah → Email the Dean a summary every morning (once).
 *   4. Deploy → Manage deployments → New version.
 *   5. He opens https://www.himaayahschools.com/dean.html and signs in. He should change the code in Account.
 */

const DN_TAB = 'Deans';
const DN_HEAD = ['DeanID', 'Name', 'AccessCode', 'Email', 'Active', 'Telegram'];
const DN_RECENT_DAYS = 30;     // enrolments and payments shown
const DN_MAX_PAYMENTS = 150;
const DN_MAX_STUDENTS = 800;

function deanSetup() {
  const ss = ss_();
  let sh = ss.getSheetByName(DN_TAB), msg;
  if (!sh) { sh = ss.insertSheet(DN_TAB); sh.getRange(1, 1, 1, DN_HEAD.length).setValues([DN_HEAD]).setFontWeight('bold'); sh.setFrozenRows(1); }
  const t = table_(DN_TAB);
  if (!t.rows.some(function (r) { return r.DeanID; })) {
    const code = Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
    append_(t, { DeanID: 'DN-001', Name: 'DSA', AccessCode: code, Email: '', Active: 'TRUE', Telegram: '1411831250' }, ['DeanID', 'AccessCode', 'Telegram']);
    try { rs_mcAdd_('dean', 'DN-001'); } catch (e) { console.error(e); }   // he is asked to choose his own code the first time he signs in (Resets.gs)
    msg = 'Dean of Students panel ready.\n\nOpen https://www.himaayahschools.com/dean.html\nDean ID: DN-001\nAccess code: ' + code +
      '\n\nNow type his email address in the Email column of the Deans tab, so he gets the emails. On his first sign-in he is asked to choose his own code.';
  } else msg = 'The Deans tab already has a login. Add a row there for another person.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { console.log(msg); }
}

/* The Dean emails (active rows with a valid address). */
function dean_emails_() {
  let rows;
  try { rows = table_(DN_TAB).rows; } catch (e) { return []; }
  const out = [];
  rows.forEach(function (r) {
    const e = String(r.Email || '').trim();
    if (r.DeanID && key_(r.Active) !== 'FALSE' && validEmail_(e) && out.indexOf(e) < 0) out.push(e);
  });
  return out;
}
/* An email only for the Dean (for events that have no staff email yet). Never throws. */
function dean_notify_(subject, body) {
  try {
    const to = dean_emails_();
    if (!to.length || MailApp.getRemainingDailyQuota() < 2) return;
    to.forEach(function (e) { mail_({ to: e, name: SCHOOL_NAME, subject: subject, body: body }); });
  } catch (err) { console.error(err); }
}

/* ===== ROUTER (called from doPost in Code.gs) ===== */
function deanFromRequest(p) {
  try {
    const au = acd_auth_(DN_TAB, 'DeanID', p);
    if (au.error) return { ok: false, error: au.error };
    const a = String(p.action || ''), who = String(au.row.Name || au.row.DeanID);
    p._panel = 'dean'; p._who = who;
    if (a === 'dean_exams' || a === 'dean_examdetail' || a === 'dean_examgrant' || a === 'dean_examresits' || a === 'dean_examresitdecide') return exam_panel_(au.row, a, p);   // exams: answers the exam page only, no dashboard payload
    if (a === 'dean_acdexams' || a === 'dean_acdexamdetail') return dean_acdExam_(a, p);   // Academy CBT tests: who sat and who did not, never the scores
    if (/^dean_sc(groups|read|delmsg|remove|close|people|new|add|rename)$/.test(a)) return sc_mod_(who, a, p);   // student groups: see and moderate (StudentChats.gs)
    if (a === 'dean_annlist' || a === 'dean_annpost' || a === 'dean_anndel') return ann_panel_(who, a, p);   // announcements to Madrasah or Academy students (Notices.gs)
    let r = { ok: true };
    if (a === 'dean_enrolconfirm') r = ow_enrolConfirm_(who, p);
    else if (a === 'dean_enrolreject') r = ow_enrolReject_(who, p);
    else if (a === 'dean_enquiry') r = ow_enquiry_(p);
    else if (a === 'dean_payment') r = dean_payment_(p);
    else if (a === 'dean_setactive') r = dean_setActive_(who, p);
    else if (a === 'dean_testimonial') r = typeof tm_save_ === 'function' ? tm_save_(p) : { ok: false, error: 'Testimonials are not set up yet.' };
    else if (a === 'dean_trial') r = typeof tr_save_ === 'function' ? tr_save_(p) : { ok: false, error: 'Trial classes are not set up yet.' };
    else if (a === 'dean_password') r = acd_setCode_(au.t, au.row, p.newCode);
    else if (a !== 'dean_login') r = { ok: false, error: 'Unknown action.' };
    if (!r.ok) return r;
    return Object.assign(dean_payload_(au.row), { message: r.message || '' });
  } catch (err) {
    console.error(err);
    return { ok: false, error: /Missing tab "Deans"/.test(String(err.message)) ? 'The Dean panel is not set up yet. Run Himaayah → Set up the Dean of Students panel.' : 'Something went wrong. Please try again.' };
  }
}

/* ===== what the Dean sees: an allow-list, never the whole Owner payload ===== */
function dean_payload_(me) {
  const o = ow_payload_({ OwnerID: me.DeanID, Name: me.Name }), k = o.kpi || {};
  return {
    ok: true, today: o.today, term: o.term, me: { DeanID: String(me.DeanID), Name: String(me.Name || '') },
    kpi: { enrolMonth: k.enrolMonth, enrolLast: k.enrolLast, active: k.active, overdue: k.overdue, dueSoon: k.dueSoon, paidUp: k.paidUp, waitlist: k.waitlist, subscribers: k.subscribers },
    active: o.active, enquiries: o.enquiries, enrol: o.enrol, overdue: o.overdue, waitlist: o.waitlist, newsletter: o.newsletter, attention: o.attention,
    reports: o.reports, testimonials: o.testimonials, trials: o.trials, placement: o.placement,
    recent: dean_recentEnrolments_(), payments: dean_payments_(), students: dean_students_(), owing: dean_owing_()
  };
}

function dean_recentEnrolments_() {
  const cut = dean_daysAgo_(DN_RECENT_DAYS), out = [];
  ow_try_(typeof EN_TAB === 'string' ? EN_TAB : 'Enrolments').rows.forEach(function (r) {
    if (!r.Ref || iso_(r.Submitted) < cut) return;
    out.push({ Ref: String(r.Ref), Submitted: iso_(r.Submitted, true), Name: String(r.StudentName || ''), Programme: String(r.Programme || ''), Plan: String(r.Plan || '').split('—').pop().trim(),
      Status: String(r.Status || ''), StudentID: String(r.StudentID || ''), Amount: Number(r.Amount) || 0, Method: String(r.PayMethod || '') });
  });
  out.sort(function (a, b) { return a.Submitted < b.Submitted ? 1 : -1; });
  return out.slice(0, 100);
}
function dean_daysAgo_(n) { return Utilities.formatDate(new Date(Date.now() - n * 86400000), 'Africa/Lagos', 'yyyy-MM-dd'); }

function dean_payments_() {
  const cut = dean_daysAgo_(DN_RECENT_DAYS), out = [], names = {};
  [['Students', 'Madrasah'], ['AcademyStudents', 'Academy'], ['SkillsStudents', 'Skills School']].forEach(function (x) {
    ow_try_(x[0]).rows.forEach(function (s) { if (s.StudentID) names[key_(s.StudentID)] = { Name: String(s.Name || ''), Programme: x[1] }; });
  });
  const notes = {};
  ow_try_(typeof EN_TAB === 'string' ? EN_TAB : 'Enrolments').rows.forEach(function (e) {
    const m = String(e.Notes || '').match(/Confirmed by (.+?) on (\d{4}-\d{2}-\d{2})/);
    if (m && e.Ref) notes[String(e.Ref).trim()] = { by: m[1], on: m[2] };
  });
  [['Payments', 'Madrasah'], ['AcademyPayments', 'Academy'], ['SkillsPayments', 'Skills School']].forEach(function (x) {
    ow_try_(x[0]).rows.forEach(function (p) {
      const d = iso_(p.Date), amt = Number(p.Amount) || 0;
      if (!d || d < cut || !(amt > 0)) return;
      if (x[0] === 'Payments' && String(p.Status).trim().toLowerCase() !== 'confirmed') return;
      const who = names[key_(p.StudentID)] || {}, ref = String(p.Reference || '').trim();
      let by = String(p.ConfirmedBy || '').trim(), at = iso_(p.Recorded, true) || String(p.Recorded || '').trim();
      if (!by && ref && notes[ref]) { by = notes[ref].by; at = at || notes[ref].on; }       // enrolment payments: who confirmed is in the Enrolments notes
      out.push({ Date: d, StudentID: String(p.StudentID || ''), Name: who.Name || '', Programme: who.Programme || x[1], Amount: amt, Method: String(p.Method || ''), Reference: ref, By: by, On: at });
    });
  });
  out.sort(function (a, b) { return a.Date < b.Date ? 1 : a.Date > b.Date ? -1 : 0; });
  return out.slice(0, DN_MAX_PAYMENTS);
}

/* A plain directory of students for searching. No access codes. */
function dean_students_() {
  const out = [];
  [['Students', function (s) { return /tbc|teen/i.test(String(s.Plan) + ' ' + String(s.Level)) ? 'Teenagers Building Circle' : 'Madrasah'; }],
   ['AcademyStudents', function () { return 'Academy'; }], ['SkillsStudents', function () { return 'Skills School'; }]].forEach(function (x) {
    ow_try_(x[0]).rows.forEach(function (s) {
      if (!s.StudentID || out.length >= DN_MAX_STUDENTS) return;
      const nd = iso_(s.NextDue);
      out.push({ StudentID: String(s.StudentID), Name: String(s.Name || ''), Programme: x[1](s), Plan: String(s.Plan || s.Course || s.Track || ''), Level: String(s.Level || s.Cohort || ''),
        Teacher: String(s.Teacher || s.TutorID || ''), Status: payStatus_(s), NextDue: nd, Active: key_(s.Active) !== 'FALSE', Email: String(s.Email || ''),
        WhatsApp: waLink_(s.WhatsApp, 'Assalaamu alaykum. This is Himaayah Schools, Student Affairs. ') });
    });
  });
  return out;
}

/* Everyone who owes, in every programme: overdue first, then due in the next days, then active students with no due date on file. */
function dean_owing_() {
  const out = [], rank = { 'Overdue': 0, 'Due': 1, 'No due date': 2 };
  [['Students', function (s) { return /tbc|teen/i.test(String(s.Plan) + ' ' + String(s.Level)) ? 'Teenagers Building Circle' : 'Madrasah'; }],
   ['AcademyStudents', function () { return 'Academy'; }], ['SkillsStudents', function () { return 'Skills School'; }]].forEach(function (x) {
    ow_try_(x[0]).rows.forEach(function (s) {
      if (!s.StudentID || key_(s.Active) === 'FALSE') return;
      let st = payStatus_(s); const nd = iso_(s.NextDue);
      if (st === 'Exempt') return;
      if (!nd) st = 'No due date'; else if (st !== 'Overdue' && st !== 'Due') return;
      const first = String(s.Name || '').split(' ')[0], skills = x[0] === 'SkillsStudents';
      out.push({ StudentID: String(s.StudentID), Name: String(s.Name || ''), Programme: x[1](s), Plan: String(s.Plan || s.Course || s.Track || ''), Status: st, NextDue: nd,
        Days: nd ? dn_(today_()) - dn_(nd) : 0, Fee: Number(skills ? s.Fee : s.MonthlyFee) || 0, Currency: skills && /usd|\$/i.test(String(s.Currency || '')) ? 'USD' : 'NGN',
        Teacher: String(s.Teacher || s.TutorID || ''), Email: String(s.Email || ''),
        WhatsApp: waLink_(s.WhatsApp, 'Assalaamu alaykum. A gentle reminder from Himaayah Schools that ' + first + "'s fees " + (st === 'Overdue' ? 'were due on ' + (nd ? nice_(nd) : 'the due date') : 'fall due soon') +
          '. You can pay online here: ' + payLink_(s.StudentID) + ' . Jazakumullahu khayran.') });
    });
  });
  out.sort(function (a, b) { return rank[a.Status] - rank[b.Status] || b.Days - a.Days; });
  return out;
}

/* The exam list is the slow part of the Owner and Dean exam tabs (it checks every student of every exam), so the answer is kept for 10 seconds and shared by the Owner and the Dean.
   Making an exam live, allowing a resit and deciding a resit clear it at once. A student's new submission shows within 10 seconds. */
const EXP_LIST_KEY = 'exp_list', EXP_LIST_SECONDS = 10;
function exp_cachedList_(me) {
  const c = CacheService.getScriptCache();
  try { const hit = c.get(EXP_LIST_KEY); if (hit) return JSON.parse(hit); } catch (e) {}
  const l = exs_tList_(me);
  try { const s = JSON.stringify(l); if (s.length < 90000) c.put(EXP_LIST_KEY, s, EXP_LIST_SECONDS); } catch (e) {}
  return l;
}
function exp_clearList_() { try { CacheService.getScriptCache().remove(EXP_LIST_KEY); } catch (e) {} }

/* ===== exams: scores, who missed an exam, and resits (Exams.gs does the work, or ExamSource.gs when the new exam database is in use; the Dean and the Owner act as an admin teacher) ===== */
function exam_panel_(person, a, p) {
  const owner = String(p._panel) === 'owner', pid = String(person.OwnerID || person.DeanID);
  const me = { TeacherID: (owner ? 'OWNER:' : 'DEAN:') + pid, Name: String(person.Name || (owner ? 'Owner' : 'Dean')), Role: 'Admin' };
  a = String(a).replace(/^(dean_|ow_)/, '');
  try {
    if (a === 'exams') {
      const l = exp_cachedList_(me);
      return { ok: true, exams: l.exams.filter(function (e) { return e.Questions > 0 || e.OralMarks > 0; }).slice(0, 60).map(function (e) {
        return { ExamID: e.ExamID, Title: e.Title, Subject: e.Subject, Level: e.Level, Start: e.Start, Minutes: e.Minutes, Kind: e.Kind, State: e.State, Marks: e.Marks,
          Students: e.Students, Sat: e.Sat, ToMark: owner ? e.ToMark : 0, OralLeft: owner ? e.OralLeft : 0, Ended: e.Ended }; }) };
    }
    if (a === 'examdetail') {
      const d = exs_tDetail_(me, p);
      if (!owner) {   // the Dean sees attendance, allows and decides resits, but never scores, grades or marks
        return { ok: true, exam: d.exam, students: d.students.map(function (s) {
          const st = ['Absent', 'Resit allowed', 'Not yet'].indexOf(s.Status) >= 0 ? s.Status : 'Sat';
          return { StudentID: s.StudentID, Name: s.Name, Level: s.Level, Status: st, Submitted: !!s.Submitted, Strikes: s.Strikes, Auto: !!s.Auto, Flags: s.Flags }; }) };
      }
      return { ok: true, exam: d.exam, totals: d.totals, students: d.students.map(function (s) {
        return { StudentID: s.StudentID, Name: s.Name, Level: s.Level, Status: s.Status, Submitted: !!s.Submitted, Complete: !!s.Complete, Percent: s.Percent, Grade: s.Grade,
          Mcq: s.Mcq, Written: s.Written, Oral: s.Oral, Started: s.Started, Strikes: s.Strikes, Auto: !!s.Auto, Flags: s.Flags, OwnerRemark: s.OwnerRemark || '' }; }) };
    }
    if (a === 'examresits') { return { ok: true, requests: ex_resitList_() }; }
    if (a === 'examresitdecide') {   // the Dean and the Owner both answer resit requests
      const lk = LockService.getScriptLock(); lk.waitLock(20000);
      try { exp_clearList_(); return ex_resitDecide_(me, p); } finally { lk.releaseLock(); }
    }
    if (a === 'examremark') {       // the Owner's remark on one student's result (shown to the student once results are published)
      if (!owner) return { ok: false, error: 'Unknown action.' };
      const lkr = LockService.getScriptLock(); lkr.waitLock(20000);
      try { exp_clearList_(); return ex_ownerRemark_(me, p); } finally { lkr.releaseLock(); }
    }
    if (a === 'examstate') {        // the Owner can make an exam live (or take a live one with no sittings back to draft), as the teacher can, and publish the results of every student at once
      if (!owner) return { ok: false, error: 'Unknown action.' };
      if (['Live', 'Draft', 'Published'].indexOf(String(p.state)) < 0) return { ok: false, error: 'Unknown state.' };
      const lk2 = LockService.getScriptLock(); lk2.waitLock(20000);
      exp_clearList_();
      try { exs_tState_(me, { examId: p.examId, state: p.state }); }
      catch (er) { if (/start time has already passed/.test(String(er && er.message))) return { ok: false, error: 'The start time has already passed. Ask the teacher to set a new start time, then make it live.' }; throw er; }
      finally { lk2.releaseLock(); }
      return { ok: true, message: p.state === 'Live' ? 'The exam is live. Students at that level can see it now.' : p.state === 'Published' ? 'Results published. Every student of this exam can now see their result.' : 'The exam is back to draft.' };
    }
    if (a === 'examsnaps') { if (!owner) return { ok: false, error: 'Unknown action.' }; return exs_tSnaps_(me, p); }
    if (a !== 'examgrant') return { ok: false, error: 'Unknown action.' };
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      exp_clearList_();
      const r = exs_tGrant_(me, p);
      return { ok: true, message: 'Resit allowed. The student has ' + r.minutes + ' minutes once they press Start' + (r.until ? ', and can begin until ' + r.until.slice(0, 16).replace('T', ' ') : '') + '.' };
    } finally { lock.releaseLock(); }
  } catch (err) {
    if (/^USER:/.test(String(err && err.message))) return { ok: false, error: String(err.message).slice(5) };
    console.error(err);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

/* ===== Academy CBT tests (AcademyTests and AcademyAttempts): who sat, who is still to sit, who missed it. The Dean never sees scores, as with the Madrasah exams. ===== */
function dean_acdExam_(a, p) {
  try {
    const now = acd_now_();
    const tests = acd_t_(ACD.Tests).rows.filter(function (t) { return t.TestID && key_(t.Active) !== 'FALSE'; });
    const students = acd_t_(ACD.Students).rows.filter(function (s) { return s.StudentID && key_(s.Active) !== 'FALSE'; });
    const attempts = acd_t_(ACD.Attempts).rows;
    const stateOf = function (t) { const o = iso_(t.Opens, true), c = iso_(t.Closes, true); return o && now < o ? 'Upcoming' : c && now > c ? 'Closed' : 'Open'; };
    const eligible = function (t) { return students.filter(function (s) { return matches_(t.Audience, acd_keys_(s)); }); };
    const mine = function (t) { const m = {}; attempts.forEach(function (r) { if (String(r.TestID) === String(t.TestID)) (m[key_(r.StudentID)] = m[key_(r.StudentID)] || []).push(r); }); return m; };
    if (a === 'dean_acdexams') {
      return { ok: true, tests: tests.slice().sort(function (x, y) { return String(iso_(y.Opens, true) || '') < String(iso_(x.Opens, true) || '') ? -1 : 1; }).slice(0, 60).map(function (t) {
        const el = eligible(t), m = mine(t);
        return { TestID: String(t.TestID), Title: String(t.Title || ''), Subject: String(t.Subject || ''), Kind: String(t.Kind || ''), Opens: iso_(t.Opens, true), Closes: iso_(t.Closes, true),
          Minutes: Number(t.Minutes) || 0, Questions: Number(t.Questions) || 0, State: stateOf(t), Students: el.length,
          Sat: el.filter(function (s) { return (m[key_(s.StudentID)] || []).some(function (r) { return r.Submitted; }); }).length };
      }) };
    }
    const t = tests.filter(function (x) { return String(x.TestID) === String(p.testId); })[0];
    if (!t) return { ok: false, error: 'That test was not found.' };
    const m = mine(t), state = stateOf(t);
    return { ok: true, test: { TestID: String(t.TestID), Title: String(t.Title || ''), Subject: String(t.Subject || ''), Kind: String(t.Kind || ''), Opens: iso_(t.Opens, true), Closes: iso_(t.Closes, true), Minutes: Number(t.Minutes) || 0, State: state },
      students: eligible(t).map(function (s) {
        const list = m[key_(s.StudentID)] || [], done = list.filter(function (r) { return r.Submitted; }).sort(function (x, y) { return String(y.Submitted) < String(x.Submitted) ? -1 : 1; })[0];
        const status = done ? 'Sat' : list.length ? 'Started' : state === 'Closed' ? 'Absent' : 'Not yet';
        return { StudentID: String(s.StudentID).trim(), Name: String(s.Name || ''), Track: String(s.Track || ''), Group: String(s.Group || ''), Status: status, Submitted: done ? iso_(done.Submitted, true) : '' };
      }).sort(function (x, y) { return x.Name < y.Name ? -1 : 1; }) };
  } catch (err) {
    console.error(err);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

/* ===== mark a student as left (or bring them back) ===== */
const DN_LOG_TAB = 'Status changes';
function dean_setActive_(who, p) {
  const id = key_(p.studentId), on = p.active === true || String(p.active) === 'true';
  if (!id) return { ok: false, error: 'Choose a student.' };
  const reason = String(p.reason || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120);
  const progs = [['Students', null], ['AcademyStudents', 'Academy'], ['SkillsStudents', 'Skills School']];
  let hit = null;
  for (let i = 0; i < progs.length && !hit; i++) {
    let t; try { t = acd_t_(progs[i][0]); } catch (e) { continue; }
    const r = t.rows.filter(function (x) { return key_(x.StudentID) === id; })[0];
    if (r) hit = { t: t, r: r, prog: progs[i][1] || (adm_isTbc_(r) ? 'Teenagers Building Circle' : 'Madrasah') };
  }
  if (!hit) return { ok: false, error: 'No student has that ID.' };
  put_(hit.t, hit.r._row, 'Active', on ? 'TRUE' : 'FALSE');
  try { CacheService.getScriptCache().remove('acd_board'); } catch (e) {}
  try {                                                                           // a short log, so every change can be traced
    const ss = ss_(); let sh = ss.getSheetByName(DN_LOG_TAB);
    const head = ['When', 'By', 'StudentID', 'Name', 'Programme', 'Change', 'Reason'];
    if (!sh) { sh = ss.insertSheet(DN_LOG_TAB); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); }
    sh.getRange(sh.getLastRow() + 1, 1, 1, head.length).setNumberFormat('@').setValues([[iso_(new Date(), true), who, String(hit.r.StudentID), String(hit.r.Name || ''), hit.prog, on ? 'Restored' : 'Marked as left', reason]]);
  } catch (e) { console.error(e); }
  const nm = String(hit.r.Name || id);
  return { ok: true, message: on ? nm + ' is active again.' : nm + ' is marked as left. Their login is closed and they no longer appear under Who owes. You can bring them back from the Students tab.' };
}

/* ===== record a fee payment for an existing student, in whichever programme they are in ===== */
function dean_payment_(p) {
  const id = key_(p.studentId);
  if (!id) return { ok: false, error: 'Enter the Student ID.' };
  const find = function (tab) { return ow_try_(tab).rows.filter(function (r) { return key_(r.StudentID) === id; })[0]; };
  const m = find('Students'), a = find('AcademyStudents'), s = find('SkillsStudents');
  let r;
  if (m) r = adm_payment_(p, adm_isTbc_(m));
  else if (a) r = acd_confirmPayment_({ Name: 'Dean of Students Affairs', AdminID: 'Dean ' + String(p._who || '') }, p);
  else if (s && typeof sk_confirmPayment_ === 'function') r = sk_confirmPayment_({ Name: 'Dean of Students Affairs', AdminID: 'Dean ' + String(p._who || '') }, p);
  else return { ok: false, error: 'No student has that ID.' };
  if (r && r.ok && !r.message) r.message = 'Payment recorded for ' + String((m || a || s).Name || id) + '.';
  return r;
}

/* ===== morning summary ===== */
function deanDigest() {
  const to = dean_emails_();
  if (!to.length) return 0;
  const today = today_(), since = dean_daysAgo_(1);
  const enrolled = dean_recentEnrolments_().filter(function (e) { return iso_(e.Submitted) >= since; });
  const paid = dean_payments_().filter(function (x) { return x.Date >= since; });
  const o = ow_payload_({ OwnerID: 'DN', Name: 'Dean' }), pending = o.enrol.pending, overdue = o.overdue;
  const enq = o.enquiries ? o.enquiries.open : 0, wl = o.waitlist ? o.waitlist.total : 0;
  if (!enrolled.length && !paid.length && !pending.length && !overdue.length && !enq) return 0;
  const lines = ['Assalaamu alaykum. Student Affairs summary for ' + today + '.', ''];
  lines.push('New enrolments since yesterday: ' + enrolled.length);
  enrolled.slice(0, 15).forEach(function (e) { lines.push('  ' + e.Name + ' · ' + e.Programme + ' · ' + e.Plan + ' · ' + e.Status); });
  lines.push('', 'Payments recorded since yesterday: ' + paid.length);
  paid.slice(0, 15).forEach(function (x) { lines.push('  ' + (x.Name || x.StudentID) + ' (' + x.Programme + ') · ' + naira_(x.Amount) + ' · ' + x.Method); });
  lines.push('', 'Enrolments waiting to be confirmed: ' + pending.length);
  pending.slice(0, 10).forEach(function (e) { lines.push('  ' + e.Name + ' · ' + e.Plan.split('—').pop().trim() + ' · ' + e.Status); });
  lines.push('', 'Students with overdue fees: ' + overdue.length);
  overdue.slice(0, 10).forEach(function (x) { lines.push('  ' + x.Name + ' (' + x.StudentID + ') · ' + x.Days + ' days late'); });
  lines.push('', 'New enquiries to follow up: ' + enq, 'Families on the waitlist: ' + wl, '', 'Open the panel: https://www.himaayahschools.com/dean.html');
  to.forEach(function (e) { mail_({ to: e, name: SCHOOL_NAME, subject: SCHOOL_NAME + ': Student Affairs summary', body: lines.join('\n') }); });
  return to.length;
}
function setupDeanDigest() {
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'deanDigest'; });
  if (!has) ScriptApp.newTrigger('deanDigest').timeBased().everyDays(1).atHour(7).create();
  try { ss_().toast(has ? 'The Dean summary is already switched on.' : 'Done. Every morning the Dean is emailed a short summary.', 'Dean', 10); } catch (e) {}
}

// ===== END OF Dean.gs (if you can see this line, the whole file arrived) =====
