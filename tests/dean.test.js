'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv } = require('./helpers/gas');

function tabs(env) {
  [['SHEETS'], ['SK_SHEETS'], ['ACD_SHEETS']].forEach(function (c) {
    const defs = env.run('JSON.parse(JSON.stringify(' + c[0] + '))');
    Object.keys(defs).forEach(function (n) { if (!env.sheets[n]) { env.run('ss_().insertSheet(' + JSON.stringify(n) + ')'); env.sheets[n].data = [defs[n]]; } });
  });
}
function add(env, tab, obj) {
  if (!env.sheets[tab]) { env.run('ss_().insertSheet(' + JSON.stringify(tab) + ')'); env.sheets[tab].data = [Object.keys(obj)]; }
  const sh = env.sheets[tab], head = sh.data[0];
  sh.data.push(head.map(function (h) { return obj[h] === undefined ? '' : obj[h]; }));
}
function world() {
  const env = createEnv();
  tabs(env);
  env.run("SHEETS.Students && 0");
  env.sheets.Deans = undefined;
  env.run("ss_().insertSheet('Deans')"); env.sheets.Deans.data = [env.run('DN_HEAD')];
  add(env, 'Deans', { DeanID: 'DN-001', Name: 'DSA', AccessCode: 'dean-code-1', Email: 'dsa@example.com', Active: 'TRUE', Telegram: '1411831250' });
  env.run("ss_().insertSheet('Owners')"); env.sheets.Owners.data = [env.run('OW_HEAD')];
  add(env, 'Owners', { OwnerID: 'OW-001', Name: 'Owner', AccessCode: 'owner-code-1', Email: 'owner@example.com', Active: 'TRUE' });
  add(env, 'Students', { StudentID: 'HM-0001', Name: 'Aminah Yusuf', AccessCode: 'child-code-1', Level: 'Hifdh', Plan: 'Standard', Teacher: 'Ustadh Ali', NextDue: '2000-01-01', Active: 'TRUE', Email: 'a@x.com', MonthlyFee: 20000 });
  add(env, 'AcademyStudents', { StudentID: 'AC-0001', Name: 'Ibrahim Musa', AccessCode: 'child-code-4', Track: 'UTME', NextDue: '2099-01-01', Active: 'TRUE' });
  return env;
}
const call = (env, p) => env.call('deanFromRequest', Object.assign({ id: 'DN-001', code: 'dean-code-1' }, p));

test('the Dean signs in with his own login and the Owner code does not work for him', () => {
  const env = world();
  const r = call(env, { action: 'dean_login' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.me.Name, 'DSA');
  assert.equal(call(env, { action: 'dean_login', code: 'owner-code-1' }).ok, false);
  assert.equal(env.call('deanFromRequest', { action: 'dean_login', id: 'OW-001', code: 'owner-code-1' }).ok, false);
  assert.equal(env.call('ownerFromRequest', { action: 'ow_login', id: 'DN-001', code: 'dean-code-1' }).ok, false);
});

test('what the Dean receives holds no salary, income, projection, referral or sponsorship data, and no access codes', () => {
  const env = world();
  const r = call(env, { action: 'dean_login' });
  ['salaries', 'projection', 'months', 'referrals', 'sponsors', 'mail'].forEach((k) => assert.equal(r[k], undefined, k));
  ['moneyMonth', 'moneyLast', 'cardShare', 'overdueAmount', 'referralDue'].forEach((k) => assert.equal(r.kpi[k], undefined, k));
  const text = JSON.stringify(r);
  assert.ok(!/child-code|dean-code|owner-code/.test(text));
  assert.ok(!/AccountNumber|BankName/.test(text));
  assert.ok(r.students.some((s) => s.StudentID === 'HM-0001') && r.students.some((s) => s.StudentID === 'AC-0001'));
});

test('the Dean cannot reach salary, projection, payout or sponsorship actions', () => {
  const env = world();
  ['ow_salpay', 'ow_salbank', 'ow_projsave', 'ow_payout', 'ow_allocate', 'ow_request', 'dean_salpay', 'dean_payout'].forEach((a) => {
    const r = call(env, { action: a });
    assert.equal(r.ok, false, a);
    assert.equal(r.error, 'Unknown action.', a);
  });
  assert.equal(env.call('ownerFromRequest', { action: 'ow_salpay', id: 'DN-001', code: 'dean-code-1' }).ok, false);
});

test('the Dean records a payment for a Madrasah student and it shows under payments', () => {
  const env = world();
  const r = call(env, { action: 'dean_payment', studentId: 'HM-0001', amount: 20000, months: 1, date: env.run('today_()'), reference: 'TRF1' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.payments.some((p) => p.StudentID === 'HM-0001' && p.Amount === 20000));
  assert.equal(call(env, { action: 'dean_payment', studentId: 'ZZ-9999', amount: 1000, months: 1, date: env.run('today_()') }).ok, false);
});

test('mail_ copies the Dean only when an email is marked dean: true, and never twice', () => {
  const env = world();
  env.run("mail_({ to: 'owner@example.com', dean: true, subject: 'New paid student', body: 'x' })");
  env.run("mail_({ to: 'owner@example.com', subject: 'Referral payout due \\u20A65,000', body: 'x' })");
  env.run("mail_({ to: 'dsa@example.com', dean: true, subject: 'Same person', body: 'x' })");
  assert.equal(env.mail[0].bcc, 'dsa@example.com');
  assert.ok(!env.mail[1].bcc);
  assert.ok(!env.mail[2].bcc);
  assert.equal(env.mail[0].dean, undefined);
});

test('no email goes to the Dean from a switched-off or addressless login', () => {
  const env = world();
  env.sheets.Deans.data[1][env.sheets.Deans.data[0].indexOf('Active')] = 'FALSE';
  assert.deepEqual(env.run('dean_emails_()'), []);
});

test('the Dean can reset a student, teacher or parent code, never an admin, owner or another Dean', () => {
  const env = world();
  const who = env.run("(function(){ var w = { role: 'dean', id: 'DN-001', name: 'DSA', kinds: RS_SCOPE.dean }; return w; })()");
  const kinds = who.kinds;
  assert.ok(kinds.includes('student') && kinds.includes('teacher') && kinds.includes('parent'));
  ['owner', 'admin', 'academyAdmin', 'skillsAdmin', 'dean'].forEach((k) => assert.ok(!kinds.includes(k), k));
  assert.ok(env.run('RS_SCOPE.owner').includes('dean'));
  assert.equal(env.run("rs_auth_({ as: 'dean', id: 'DN-001', code: 'dean-code-1' }).role"), 'dean');
});

test('a new enrolment emails the Dean, and the morning summary is sent to him', () => {
  const env = world();
  env.run("dean_notify_('Himaayah Schools: new enrolment, Test', 'body')");
  assert.equal(env.mail[env.mail.length - 1].to, 'dsa@example.com');
  assert.equal(env.run('deanDigest()'), 1);
  const m = env.mail[env.mail.length - 1];
  assert.match(m.subject, /Student Affairs summary/);
  assert.match(m.body, /Students with overdue fees: 1/);
});

test('the Dean page asks the server for Dean actions only', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'frontend', 'dean.html'), 'utf8');
  assert.ok(!/['"]ow_/.test(html));
  assert.ok(/dean_login/.test(html) && /dean_payment/.test(html));
  assert.ok(!/Staff pay|Projection|Sponsors|Referrals/.test(html.replace(/<svg[\s\S]*?<\/svg>/g, '')));
});

test('a new Idaadiyyah enrolment is saved and the Dean is emailed about it', () => {
  const env = world();
  env.run("ss_().insertSheet('Enrolments')"); env.sheets.Enrolments.data = [env.run('EN_HEADERS')];
  const r = env.call('enrolFromRequest', { ref: 'ENR-ABCD12', studentName: 'Maryam Bello', dob: '2015-01-01', gradeLevel: 'Primary 3', programme: 'Madrasah', plan: 'Madrasah — Idaadiyyah',
    kinName: 'Mr Bello', kinRelationship: 'Father', kinPhone: '08031234567', kinEmail: 'bello@example.com', payMethod: 'Bank transfer', periods: 1 });
  assert.equal(r.ok, true, JSON.stringify(r));
  const m = env.mail.filter((x) => x.to === 'dsa@example.com');
  assert.equal(m.length, 1);
  assert.match(m[0].subject, /new enrolment, Maryam Bello/);
  assert.match(m[0].body, /Idaadiyyah/);
});

test('the Dean sees everyone who owes across all programmes, overdue first', () => {
  const env = world();
  add(env, 'AcademyStudents', { StudentID: 'AC-0002', Name: 'Late Academy', AccessCode: 'x', Track: 'UTME', NextDue: '2001-01-01', Active: 'TRUE', MonthlyFee: 10000 });
  add(env, 'SkillsStudents', { StudentID: 'SK-0001', Name: 'Late Skills', AccessCode: 'x', Course: 'Web Design', NextDue: '2002-01-01', Active: 'TRUE', Fee: 20000 });
  add(env, 'AcademyStudents', { StudentID: 'AC-0003', Name: 'No Date', AccessCode: 'x', Track: 'UTME', Active: 'TRUE', PaymentStatus: 'Paid' });
  add(env, 'Students', { StudentID: 'HM-0009', Name: 'Gone', AccessCode: 'x', NextDue: '2000-01-01', Active: 'FALSE' });
  const r = call(env, { action: 'dean_login' });
  const ids = r.owing.map((s) => s.StudentID);
  assert.deepEqual(ids.slice(0, 3).sort(), ['AC-0002', 'HM-0001', 'SK-0001']);
  assert.ok(r.owing.find((s) => s.StudentID === 'AC-0003').Status === 'No due date');
  assert.ok(!ids.includes('AC-0001') && !ids.includes('HM-0009'));
  assert.equal(r.owing[0].Status, 'Overdue');
  assert.ok(r.owing.every((s) => s.Programme));
});

test('the Dean marks a student as left and can bring them back, and it is logged', () => {
  const env = world();
  const left = call(env, { action: 'dean_setactive', studentId: 'HM-0001', active: false, reason: 'Moved away' });
  assert.equal(left.ok, true, JSON.stringify(left));
  assert.ok(!left.owing.some((s) => s.StudentID === 'HM-0001'));
  assert.equal(left.students.find((s) => s.StudentID === 'HM-0001').Active, false);
  assert.equal(env.call('auth_', 'HM-0001', 'child-code-1').error, 'Wrong ID or access code.');
  const log = env.sheets['Status changes'].data;
  assert.equal(log[1][5], 'Marked as left'); assert.equal(log[1][6], 'Moved away'); assert.equal(log[1][1], 'DSA');
  const back = call(env, { action: 'dean_setactive', studentId: 'HM-0001', active: true });
  assert.equal(back.ok, true);
  assert.ok(back.owing.some((s) => s.StudentID === 'HM-0001'));
  assert.equal(call(env, { action: 'dean_setactive', studentId: 'ZZ-1', active: false }).ok, false);
  const ac = call(env, { action: 'dean_setactive', studentId: 'AC-0001', active: false });
  assert.equal(ac.students.find((s) => s.StudentID === 'AC-0001').Active, false);
});

test('the Dean sees who missed an exam and allows a resit, and the student can then start', () => {
  const env = world();
  env.run("Utilities.parseDate = function (t) { var m = String(t).match(/(\\d{4})-(\\d\\d)-(\\d\\d)[T ](\\d\\d):(\\d\\d)(?::(\\d\\d))?/); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 1, +m[5], +(m[6] || 0))); }");   // Lagos is UTC+1
  env.run("Object.keys(EX_TABS).forEach(ex_table_)");
  const tz = env.run('today_()');
  add(env, 'Exams', { ExamID: 'EX1', Title: 'Hadeeth - Final Exam', Subject: 'Hadeeth', Level: 'Hifdh', Start: tz + 'T00:01', Minutes: 75, State: 'Live', Kind: 'CA1', CreatedBy: 'T-1' });
  add(env, 'ExamQuestions', { ExamID: 'EX1', QID: 1, Type: 'mcq', Question: 'Q?', A: 'a', B: 'b', Correct: 'A', Marks: 1 });
  const list = call(env, { action: 'dean_exams' });
  assert.equal(list.ok, true, JSON.stringify(list));
  assert.ok(list.exams.some((e) => e.ExamID === 'EX1'));
  const d1 = call(env, { action: 'dean_examdetail', examId: 'EX1' });
  const row = d1.students.find((s) => s.StudentID === 'HM-0001');
  assert.ok(row, JSON.stringify(d1));
  assert.ok(['Absent', 'Not yet'].includes(row.Status), row.Status);
  const g = call(env, { action: 'dean_examgrant', examId: 'EX1', studentId: 'HM-0001', hours: 4, minutes: 75 });
  assert.equal(g.ok, true, JSON.stringify(g));
  assert.match(g.message, /75 minutes/);
  const d2 = call(env, { action: 'dean_examdetail', examId: 'EX1' });
  assert.equal(d2.students.find((s) => s.StudentID === 'HM-0001').Status, 'Resit allowed');
  const bad = call(env, { action: 'dean_examgrant', examId: 'EX1', studentId: 'ZZ-1', hours: 4, minutes: 75 });
  assert.equal(bad.ok, false);
  assert.equal(env.call('examtRequest', { id: 'DN-001', code: 'dean-code-1', op: 'list' }).ok, false);
});

function examWorld() {
  const env = world();
  env.run("Utilities.parseDate = function (t) { var m = String(t).match(/(\\d{4})-(\\d\\d)-(\\d\\d)[T ](\\d\\d):(\\d\\d)(?::(\\d\\d))?/); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 1, +m[5], +(m[6] || 0))); }");
  env.run("Object.keys(EX_TABS).forEach(ex_table_)");
  const tz = env.run('today_()');
  add(env, 'Students', { StudentID: 'HM-0002', Name: 'Bilal Sani', AccessCode: 'x', Level: 'Hifdh', Teacher: 'Ustadh Ali', NextDue: '2099-01-01', Active: 'TRUE' });
  add(env, 'Exams', { ExamID: 'EX1', Title: 'Hadeeth - Final Exam', Subject: 'Hadeeth', Level: 'Hifdh', Start: tz + 'T00:01', Minutes: 75, State: 'Live', Kind: 'CA1', CreatedBy: 'T-1', PassMark: 50 });
  add(env, 'ExamQuestions', { ExamID: 'EX1', QID: 1, Type: 'mcq', Question: 'Q1?', A: 'a', B: 'b', Correct: 'A', Marks: 5 });
  add(env, 'ExamQuestions', { ExamID: 'EX1', QID: 2, Type: 'mcq', Question: 'Q2?', A: 'a', B: 'b', Correct: 'B', Marks: 5 });
  add(env, 'ExamSittings', { ExamID: 'EX1', StudentID: 'HM-0001', Started: tz + ' 00:05:00', Deadline: tz + ' 01:20:00', Submitted: tz + ' 00:40:00', McqScore: 8, Answers: '{}' });
  return env;
}
test('the Owner sees every student\'s score, the class average and who passed', () => {
  const env = examWorld();
  const oc = (p) => env.call('ownerFromRequest', Object.assign({ id: 'OW-001', code: 'owner-code-1' }, p));
  const l = oc({ action: 'ow_exams' });
  assert.equal(l.ok, true, JSON.stringify(l));
  const e = l.exams.find((x) => x.ExamID === 'EX1');
  assert.equal(e.Sat, 1); assert.equal(e.Students, 2);
  const d = oc({ action: 'ow_examdetail', examId: 'EX1' });
  assert.equal(d.ok, true, JSON.stringify(d));
  const a = d.students.find((s) => s.StudentID === 'HM-0001'), b = d.students.find((s) => s.StudentID === 'HM-0002');
  assert.equal(a.Submitted, true); assert.equal(a.Complete, true); assert.equal(a.Percent, 80); assert.equal(a.Mcq, 8); assert.ok(a.Grade);
  assert.equal(b.Submitted, false); assert.ok(['Absent', 'Not yet'].includes(b.Status));
  assert.equal(d.totals.all, 10); assert.equal(d.exam.PassMark, 50);
  const g = oc({ action: 'ow_examgrant', examId: 'EX1', studentId: 'HM-0002', hours: 4, minutes: 75 });
  assert.equal(g.ok, true, JSON.stringify(g));
  assert.equal(oc({ action: 'ow_examdetail', examId: 'EX1' }).students.find((s) => s.StudentID === 'HM-0002').Status, 'Resit allowed');
});
test('the Dean never sees scores, and the Owner exam routes reject a Dean login', () => {
  const env = examWorld();
  const d = call(env, { action: 'dean_examdetail', examId: 'EX1' });
  const ds = d.students.find((s) => s.StudentID === 'HM-0001');
  assert.equal(ds.Percent, undefined); assert.equal(ds.Grade, undefined); assert.equal(ds.Mcq, undefined); assert.equal(d.totals, undefined);
  assert.equal(env.call('ownerFromRequest', { action: 'ow_exams', id: 'DN-001', code: 'dean-code-1' }).ok, false);
});

/* ===== exam window: open for 24 hours, full time from the moment the student presses Start ===== */
// The exam code stops every exam at EX_HARD_STOP (22 December 2026). These tests are about windows, warnings and resits, not about that stop, so they run on a
// fixed clock (15 December 2026, 12:00 in Lagos) and give the same result on any day.
const WINDOW_TEST_NOW = Date.UTC(2026, 11, 15, 11, 0, 0);
function windowWorld(startHoursAgo, windowCol) {
  const env = world();
  env.run('ex_now_ = function () { return ' + WINDOW_TEST_NOW + '; }');
  env.sheets.Students.data[1][env.sheets.Students.data[0].indexOf('NextDue')] = '2099-01-01';   // fees paid up, so the portal is not locked
  env.run("Utilities.parseDate = function (t) { var m = String(t).match(/(\\d{4})-(\\d\\d)-(\\d\\d)[T ](\\d\\d):(\\d\\d)(?::(\\d\\d))?/); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 1, +m[5], +(m[6] || 0))); }");
  env.run("Object.keys(EX_TABS).forEach(ex_table_)");
  const d = env.run("ex_fmt_(ex_now_() - " + startHoursAgo + " * 3600000, true)");
  add(env, 'Exams', { ExamID: 'EXW', Title: 'Fiqh quiz', Subject: 'Fiqh', Level: 'Hifdh', Start: d, Minutes: 45, State: 'Live', Kind: 'CA1', CreatedBy: 'T-1', Window: windowCol });
  add(env, 'ExamQuestions', { ExamID: 'EXW', QID: 1, Type: 'mcq', Question: 'Q?', A: 'a', B: 'b', Correct: 'A', Marks: 1 });
  return env;
}
const stu = (env, op, extra) => env.call('examsRequest', Object.assign({ id: 'HM-0001', code: 'child-code-1', op: op }, extra || {}));

test('an exam is open all day by default, and the student gets the full time from pressing Start', () => {
  const env = windowWorld(10, '');                       // started 10 hours ago, Window left blank = 24 hours
  const l = stu(env, 'list'); assert.equal(l.ok, true, JSON.stringify(l)); const x = l.exams.find((e) => e.ExamID === 'EXW');
  assert.equal(x.Status, 'open', JSON.stringify(l));
  assert.equal(x.Window, 24);
  const s = stu(env, 'start', { examId: 'EXW' });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.ok(s.remainingSec > 44 * 60 && s.remainingSec <= 45 * 60, 'remaining ' + s.remainingSec);
});

test('an exam closes when the 24 hours are over, and Window 0 keeps the old strict start', () => {
  const late = windowWorld(25, '');
  assert.equal(stu(late, 'list').exams.find((e) => e.ExamID === 'EXW').Status, 'missed');
  assert.equal(stu(late, 'start', { examId: 'EXW' }).ok, false);
  const strict = windowWorld(10, 0);
  assert.equal(strict.run("ex_window_({ Window: 0 })"), 0);
  assert.equal(stu(strict, 'list').exams.find((e) => e.ExamID === 'EXW').Status, 'missed');
});

/* ===== proctoring: activity monitoring, three strikes, one device ===== */
test('leaving the exam gives warnings, and the third submits it with the saved answers', () => {
  const env = windowWorld(10, '');
  assert.equal(stu(env, 'start', { examId: 'EXW', device: 'dA' }).ok, true);
  stu(env, 'save', { examId: 'EXW', answers: { 1: 'A' }, device: 'dA' });
  const f1 = stu(env, 'flag', { examId: 'EXW', kind: 'tab', answers: { 1: 'A' }, device: 'dA' });
  assert.equal(f1.strikes, 1); assert.equal(f1.left, 2); assert.equal(f1.submitted, false);
  const c = stu(env, 'flag', { examId: 'EXW', kind: 'copy', device: 'dA' });
  assert.equal(c.strikes, 1, 'copy is logged but is not a strike');
  assert.equal(stu(env, 'flag', { examId: 'EXW', kind: 'app', device: 'dA' }).strikes, 2);
  assert.equal(stu(env, 'start', { examId: 'EXW', device: 'dA' }).strikes, 2, 'strikes survive a reload');
  const f3 = stu(env, 'flag', { examId: 'EXW', kind: 'fullscreen', answers: { 1: 'A' }, device: 'dA' });
  assert.equal(f3.submitted, true); assert.equal(f3.auto, true);
  assert.equal(stu(env, 'start', { examId: 'EXW', device: 'dA' }).ok, false);
  const sit = env.sheets.ExamSittings, h = sit.data[0], r = sit.data[1];
  assert.equal(r[h.indexOf('AutoSubmit')], 'TRUE'); assert.ok(String(r[h.indexOf('Submitted')]).length > 0);
  assert.equal(JSON.parse(r[h.indexOf('Answers')])['1'], 'A');
  assert.equal(stu(env, 'flag', { examId: 'EXW', kind: 'bogus', device: 'dA' }).ok, true);
});

test('a second device is refused while the first is active', () => {
  const env = windowWorld(10, '');
  assert.equal(stu(env, 'start', { examId: 'EXW', device: 'dA' }).ok, true);
  const b = stu(env, 'start', { examId: 'EXW', device: 'dB' });
  assert.equal(b.ok, false); assert.match(b.error, /another device/);
  assert.equal(stu(env, 'save', { examId: 'EXW', answers: {}, device: 'dB' }).ok, false);
  assert.equal(stu(env, 'save', { examId: 'EXW', answers: {}, device: 'dA' }).ok, true);
});

test('camera exams save small photos for the teacher, and only when the exam asks for the camera', () => {
  const env = windowWorld(10, '');
  const jpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  stu(env, 'start', { examId: 'EXW', device: 'dA' });
  env.sheets.Exams.data[1][env.sheets.Exams.data[0].indexOf('Camera')] = 'FALSE';
  assert.equal(stu(env, 'snap', { examId: 'EXW', img: jpg, device: 'dA' }).saved, false, 'teacher turned the camera off, nothing stored');
  env.sheets.Exams.data[1][env.sheets.Exams.data[0].indexOf('Camera')] = '';
  assert.equal(stu(env, 'snap', { examId: 'EXW', img: jpg, device: 'dA' }).saved, true, 'blank means on');
  assert.equal(stu(env, 'snap', { examId: 'EXW', img: 'data:text/html;base64,AAAA' }).ok, false);
  assert.equal(env.sheets.ExamSnaps.data.length, 2);
  assert.equal(stu(env, 'flag', { examId: 'EXW', kind: 'camera', device: 'dA' }).strikes, 1);
});

test('a question bank gives each student a different fixed set, scored out of that set', () => {
  const env = windowWorld(10, '');
  for (let i = 2; i <= 10; i++) add(env, 'ExamQuestions', { ExamID: 'EXW', QID: i, Type: 'mcq', Question: 'Q' + i + '?', A: 'a', B: 'b', Correct: 'A', Marks: 1 });
  env.sheets.Exams.data[1][env.sheets.Exams.data[0].indexOf('Draw')] = 4;
  const s1 = stu(env, 'start', { examId: 'EXW', device: 'dA' });
  assert.equal(s1.questions.length, 4); assert.equal(s1.exam.Marks, 4);
  const again = stu(env, 'start', { examId: 'EXW', device: 'dA' });
  assert.deepEqual(again.questions.map((q) => q.id), s1.questions.map((q) => q.id), 'same set after a reload');
  const ans = {}; s1.questions.forEach((q) => { ans[q.id] = 'a'; });
  ans.zzz = 'a';
  assert.equal(stu(env, 'submit', { examId: 'EXW', answers: ans, device: 'dA' }).submitted, true);
  const sit = env.sheets.ExamSittings, h = sit.data[0], r = sit.data[sit.data.length - 1];
  assert.ok(Object.keys(JSON.parse(r[h.indexOf('Answers')])).length <= 4);
  const id = env.run("key_('HM-0002')"); 
  const a = env.run("ex_drawn_({ Draw: 4, ExamID: 'X' }, ex_questions_('EXW'), 'HM-0001').map(ex_qid_).join()");
  const b = env.run("ex_drawn_({ Draw: 4, ExamID: 'X' }, ex_questions_('EXW'), 'HM-0002').map(ex_qid_).join()");
  assert.notEqual(a, b, 'different students get different sets');
  assert.equal(env.run("ex_drawn_({ Draw: 0, ExamID: 'X' }, ex_questions_('EXW'), 'HM-0001').length"), 10);
});

test('a student can save a profile photo, and teachers see it with the exam camera photos', () => {
  const env = windowWorld(10, '');
  const jpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  const ph = (act, extra) => env.call('photoRequest', Object.assign({ action: act, id: 'HM-0001', code: 'child-code-1', programme: 'madrasah' }, extra || {}));
  assert.equal(ph('photo_get').photo, '');
  assert.equal(ph('photo_set', { photo: 'data:text/html;base64,AAAA' }).ok, false);
  assert.equal(ph('photo_set', { photo: jpg }).ok, true);
  assert.equal(ph('photo_get').photo, jpg);
  assert.equal(env.call('photoRequest', { action: 'photo_get', id: 'HM-0001', code: 'wrong', programme: 'madrasah' }).ok, false);
  assert.equal(env.run("ph_photoOf_('HM-0001')"), jpg);
  assert.equal(ph('photo_clear').ok, true); assert.equal(ph('photo_get').photo, '');
});

test('staff see the warning count, and the Dean still sees no scores', () => {
  const env = examWorld();
  const sh = env.sheets.ExamSittings; env.run("ex_table_('ExamSittings')"); const hh = env.sheets.ExamSittings.data[0];
  env.sheets.ExamSittings.data[1][hh.indexOf('Strikes')] = 2; env.sheets.ExamSittings.data[1][hh.indexOf('FlagLog')] = '[{"t":"10:01:00","k":"tab","s":1}]';
  const d = call(env, { action: 'dean_examdetail', examId: 'EX1' }).students.find((s) => s.StudentID === 'HM-0001');
  assert.equal(d.Strikes, 2); assert.equal(d.Percent, undefined); assert.equal(d.Mcq, undefined);
});

test('results cannot be published while someone can still be writing a windowed exam', () => {
  const env = windowWorld(10, '');
  assert.ok(env.run("ex_end_({ Start: ex_fmt_(ex_now_() - 10 * 3600000, true), Minutes: 45 })") > env.run('ex_now_()'));
});

/* ===== owner: students tab, mark as left, where enrolments come from, first-login code change ===== */
const ocall = (env, p) => env.call('ownerFromRequest', Object.assign({ id: 'OW-001', code: 'owner-code-1' }, p));

test('the Owner sees every student and can mark one as left and bring them back', () => {
  const env = world();
  const login = ocall(env, { action: 'ow_login' });
  assert.equal(login.ok, true, JSON.stringify(login).slice(0, 200));
  assert.ok(login.students.some((s) => s.StudentID === 'HM-0001' && s.Active === true));
  const left = ocall(env, { action: 'ow_setactive', studentId: 'HM-0001', active: false, reason: 'Moved away' });
  assert.equal(left.ok, true);
  assert.equal(left.students.find((s) => s.StudentID === 'HM-0001').Active, false);
  assert.ok(env.sheets['Status changes'].data.some((r) => r.includes('HM-0001') && r.includes('Marked as left') && r.includes('Owner')));
  const back = ocall(env, { action: 'ow_setactive', studentId: 'HM-0001', active: true });
  assert.equal(back.students.find((s) => s.StudentID === 'HM-0001').Active, true);
  assert.equal(env.call('deanFromRequest', { id: 'DN-001', code: 'dean-code-1', action: 'ow_setactive', studentId: 'HM-0001', active: false }).ok, false);
});

test('an enrolment keeps where the visitor came from, and the Owner sees it by source', () => {
  const env = world();
  env.run("ss_().insertSheet('Enrolments')"); env.sheets.Enrolments.data = [env.run('EN_HEADERS')];
  const base = { studentName: 'Maryam Bello', dob: '2015-01-01', gradeLevel: 'Primary 3', programme: 'Madrasah', plan: 'Madrasah — Idaadiyyah', kinName: 'Mr Bello', kinRelationship: 'Father', kinPhone: '08031234567', kinEmail: 'bello@example.com', payMethod: 'Bank transfer', periods: 1 };
  assert.equal(env.call('enrolFromRequest', Object.assign({ ref: 'ENR-AAAA11', source: 'instagram / bio / dec-launch' }, base)).ok, true);
  assert.equal(env.call('enrolFromRequest', Object.assign({ ref: 'ENR-BBBB22', studentName: 'Yusuf Bello', kinEmail: 'bello2@example.com' }, base, { studentName: 'Yusuf Bello', kinEmail: 'bello2@example.com' })).ok, true);
  const head = env.sheets.Enrolments.data[0];
  assert.ok(head.includes('Source'));
  const row = env.sheets.Enrolments.data.find((r) => r.includes('ENR-AAAA11'));
  assert.equal(row[head.indexOf('Source')], 'instagram / bio / dec-launch');
  const s = ocall(env, { action: 'ow_login' }).sources;
  assert.equal(s.total, 2); assert.equal(s.tagged, 1);
  assert.ok(s.list.some((x) => x.Source === 'instagram / bio / dec-launch' && x.Enquiries === 1));
  assert.ok(s.list.some((x) => /Direct/.test(x.Source)));
});

test('the source script remembers a tagged link and the enrol page sends it', () => {
  const fs = require('fs'), path = require('path');
  const js = fs.readFileSync(path.join(__dirname, '../frontend/js/source-track.js'), 'utf8');
  const store = {};
  const win = {}; const loc = { search: '?programme=academy&utm_source=Instagram&utm_medium=bio&utm_campaign=dec-launch' };
  new Function('window', 'location', 'localStorage', 'document', 'URLSearchParams', 'URL', js)(win, loc, { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } }, { referrer: '' }, URLSearchParams, URL);
  assert.equal(win.HSSource.get(), 'instagram / bio / dec-launch');
  const win2 = {};   // a later visit without tags keeps the first tag
  new Function('window', 'location', 'localStorage', 'document', 'URLSearchParams', 'URL', js)(win2, { search: '' }, { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; } }, { referrer: 'https://google.com/' }, URLSearchParams, URL);
  assert.equal(win2.HSSource.get(), 'instagram / bio / dec-launch');
  assert.match(fs.readFileSync(path.join(__dirname, '../frontend/enroll.html'), 'utf8'), /source: \(window\.HSSource/);
});

test('a new Dean login is asked to choose his own code, and a month-start owner page shows last month instead of a percentage', () => {
  const fs = require('fs'), path = require('path');
  const dean = fs.readFileSync(path.join(__dirname, '../backend/Dean.gs'), 'utf8'), owner = fs.readFileSync(path.join(__dirname, '../frontend/owner.html'), 'utf8');
  assert.match(dean, /rs_mcAdd_\('dean', 'DN-001'\)/);
  assert.match(owner, /getDate\(\) <= 10\) return b \? 'last month: '/);
  const env = world();
  env.run("rs_mcAdd_('dean', 'DN-001')");
  assert.equal(env.call('rs_mcCheck_', { kind: 'dean', id: 'DN-001', code: 'dean-code-1' }).mustChange, true);
});

const own = (env, p) => env.call('ownerFromRequest', Object.assign({ id: 'OW-001', code: 'owner-code-1' }, p));
function autoSubmitted() {
  const env = windowWorld(10, '');
  stu(env, 'start', { examId: 'EXW', device: 'dA' });
  stu(env, 'flag', { examId: 'EXW', kind: 'tab', device: 'dA' }); stu(env, 'flag', { examId: 'EXW', kind: 'app', device: 'dA' }); stu(env, 'flag', { examId: 'EXW', kind: 'fullscreen', device: 'dA' });
  return env;
}
test('a student submitted automatically can ask for a resit, once, and the Owner approves it', () => {
  const env = autoSubmitted();
  const ex = stu(env, 'list', {}).exams.find((x) => x.ExamID === 'EXW');
  assert.equal(ex.Resit.CanAsk, true); assert.equal(ex.Resit.Auto, true);
  assert.equal(stu(env, 'resit', { examId: 'EXW', reason: 'x' }).ok, false, 'a reason is needed');
  const r = stu(env, 'resit', { examId: 'EXW', reason: 'My phone lost the connection and the screen changed.' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(stu(env, 'resit', { examId: 'EXW', reason: 'Please, again.' }).ok, false, 'one request per exam');
  const after = stu(env, 'list', {}).exams.find((x) => x.ExamID === 'EXW');
  assert.equal(after.Resit.CanAsk, false); assert.equal(after.Resit.Status, 'Pending');
  assert.equal(own(env, { action: 'ow_login' }).resits, 1);
  const list = own(env, { action: 'ow_examresits' }).requests;
  assert.equal(list.length, 1); assert.match(list[0].Reason, /connection/); assert.equal(list[0].Status, 'Pending');
  assert.equal(call(env, { action: 'dean_examresits' }).requests.length, 1, 'the Dean sees the same resit requests');
  const d = own(env, { action: 'ow_examresitdecide', examId: 'EXW', studentId: 'HM-0001', decision: 'approve', hours: 24, minutes: 30 });
  assert.equal(d.ok, true, JSON.stringify(d));
  assert.equal(own(env, { action: 'ow_examresits' }).requests[0].Status, 'Approved');
  const h = env.sheets.ExamSittings.data[0], row = env.sheets.ExamSittings.data[1];
  assert.equal(Number(row[h.indexOf('Strikes')]), 0); assert.equal(row[h.indexOf('AutoSubmit')], '');
  const again = stu(env, 'start', { examId: 'EXW', device: 'dB' });
  assert.equal(again.ok, true, JSON.stringify(again)); assert.equal(again.strikes, 0);
  assert.equal(own(env, { action: 'ow_examresitdecide', examId: 'EXW', studentId: 'HM-0001', decision: 'decline' }).ok, false, 'already answered');
});
test('a declined resit request stays declined and cannot be asked again', () => {
  const env = autoSubmitted();
  stu(env, 'resit', { examId: 'EXW', reason: 'I would like to sit it again.' });
  assert.equal(own(env, { action: 'ow_examresitdecide', examId: 'EXW', studentId: 'HM-0001', decision: 'decline' }).ok, true);
  const ex = stu(env, 'list', {}).exams.find((x) => x.ExamID === 'EXW');
  assert.equal(ex.Resit.Status, 'Declined'); assert.equal(ex.Resit.CanAsk, false);
  assert.equal(stu(env, 'resit', { examId: 'EXW', reason: 'Please reconsider.' }).ok, false);
});
test('a student still writing cannot ask for a resit', () => {
  const env = windowWorld(10, '');
  stu(env, 'start', { examId: 'EXW', device: 'dA' });
  assert.equal(stu(env, 'resit', { examId: 'EXW', reason: 'Just in case I need it.' }).ok, false);
  assert.equal(stu(env, 'list', {}).exams.find((x) => x.ExamID === 'EXW').Resit.CanAsk, false);
});

test('the Dean payments list says who confirmed each payment and when', () => {
  const env = world();
  const today = env.run('today_()');
  const r = call(env, { action: 'dean_payment', studentId: 'HM-0001', amount: 25000, months: 1, date: today, reference: 'TRF2' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const mine = r.payments.find((p) => p.Reference === 'TRF2');
  assert.equal(mine.By, 'DSA');
  assert.match(mine.On, /^\d{4}-\d{2}-\d{2}/);
  const a = call(env, { action: 'dean_payment', studentId: 'AC-0001', amount: 30000, months: 1, date: today, reference: 'TRF3' });
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.match(a.payments.find((p) => p.Reference === 'TRF3').By, /DSA/);
  // an enrolment payment confirmed earlier: the name comes from the Enrolments notes
  add(env, 'Enrolments', { Ref: 'EN-77', StudentName: 'X', Notes: 'Confirmed by DSA on ' + today + ' from the dean dashboard' });
  add(env, 'Payments', { PaymentID: 'P-ZZ', StudentID: 'HM-0001', Date: today, Amount: 5000, Months: 1, Reference: 'EN-77', Method: 'Transfer', Status: 'Confirmed' });
  assert.equal(call(env, { action: 'dean_login' }).payments.find((p) => p.Reference === 'EN-77').By, 'DSA');
});

test('the Owner can make a draft exam live and students then see it, the Dean cannot', () => {
  const env = windowWorld(-2, '');                      // starts in two hours
  env.sheets.Exams.data[1][env.sheets.Exams.data[0].indexOf('State')] = 'Draft';
  assert.equal(stu(env, 'list').exams.length, 0, 'a draft is hidden from students');
  assert.equal(call(env, { action: 'dean_examstate', examId: 'EXW', state: 'Live' }).ok, false);
  const r = own(env, { action: 'ow_examstate', examId: 'EXW', state: 'Live' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const x = stu(env, 'list').exams.find((e) => e.ExamID === 'EXW');
  assert.equal(x.Status, 'upcoming');
  assert.equal(own(env, { action: 'ow_examstate', examId: 'EXW', state: 'Published' }).ok, false, 'only Live or Draft from here');
  // the start time has passed on a draft: refused with a clear reason
  const late = windowWorld(3, ''); late.sheets.Exams.data[1][late.sheets.Exams.data[0].indexOf('State')] = 'Draft';
  const bad = own(late, { action: 'ow_examstate', examId: 'EXW', state: 'Live' });
  assert.equal(bad.ok, false); assert.match(bad.error, /start time/i);
});

test('every exam closes by the stop time, whatever its window says', () => {
  // EX_HARD_STOP is kept far ahead (2099) so resits are never cut off, so the test sets its own stop time: the end of 22 December 2026.
  const env = windowWorld(10, 48);
  env.run("ex_stop_ = function () { return ex_epoch_('2026-12-22T23:59:59'); }");
  const stop = env.run('ex_stop_()');
  assert.equal(env.run('ex_fmt_(ex_stop_(), true)').slice(0, 10), '2026-12-22');
  const ex = { Start: '2026-12-22T20:00', Window: 48, Minutes: 75 };
  assert.equal(env.run('ex_beginBy_(' + JSON.stringify(ex) + ')'), stop, 'cannot begin after the stop');
  assert.equal(env.run('ex_end_(' + JSON.stringify(ex) + ')'), stop, 'nobody writes past the stop');
  const early = { Start: '2026-12-07T09:30', Window: 24, Minutes: 75 };
  assert.ok(env.run('ex_end_(' + JSON.stringify(early) + ')') < stop, 'earlier exams are unchanged');
  env.run('ex_now_ = function () { return ' + (stop + 3600000) + '; }');
  const r = stu(env, 'start', { examId: 'EXW' });
  assert.equal(r.ok, false, 'nobody can start after the stop');
});

test('the connection check on the exam page has a tiny ping that touches no sheet', () => {
  const env = world();
  const out = env.run('JSON.parse(doPost({ postData: { contents: ' + JSON.stringify(JSON.stringify({ action: 'ping' })) + ' } }).s)');
  assert.equal(out.ok, true);
});

test('the Dean and the Owner post announcements to all Madrasah students or chosen levels, and remove them', () => {
  const env = world();
  const post = (a, extra) => call(env, Object.assign({ action: a }, extra));
  const bad = post('dean_annpost', { title: 'x', body: 'short', levels: [] });
  assert.equal(bad.ok, false);
  const ok = post('dean_annpost', { title: 'Exam timetable', body: 'The timetable is on the Exams page.', levels: [] });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  const lv = post('dean_annpost', { title: 'Rābiʿah only', body: 'Bring your pen on Monday.', levels: ['Rābiʿah Ibtidā’iyyah', 'Not a level'] });
  assert.equal(lv.ok, true);
  const list = post('dean_annlist', {});
  const a = list.items.find((x) => x.Title === 'Exam timetable'), b = list.items.find((x) => x.Title === 'Rābiʿah only');
  assert.equal(a.Audience, 'MADRASAH'); assert.equal(b.Audience, 'Rābiʿah Ibtidā’iyyah');
  assert.equal(post('dean_anndel', { row: a.Row, title: 'wrong' }).ok, false);
  assert.equal(post('dean_anndel', { row: a.Row, title: 'Exam timetable' }).ok, true);
  assert.equal(post('dean_annlist', {}).items.some((x) => x.Title === 'Exam timetable'), false);
});

test('an announcement for the one-year hifdh programme or for Hifdh classes reaches only those students', () => {
  const env = world();
  const a = (title, levels) => assert.equal(call(env, { action: 'dean_annpost', title, body: 'Please read this notice.', levels }).ok, true);
  a('One-year only', ['One-Year Hifdh']); a('Hifdh classes only', ['Hifdh']); a('Thaaniy only', ['Thāniyah Iʿdādiyyah']);
  add(env, 'Students', { StudentID: 'HM-0090', Name: 'One Year', AccessCode: 'code-90', Level: 'Hifdh', Plan: 'Madrasah — One-Year Hifdh', NextDue: '2099-01-01', Active: 'TRUE' });
  add(env, 'Students', { StudentID: 'HM-0091', Name: 'Plain Hifdh', AccessCode: 'code-91', Level: 'Hifdh', Plan: 'Madrasah — Hifdh (Personal)', NextDue: '2099-01-01', Active: 'TRUE' });
  const titles = (id) => env.run('payload_(table_("Students").rows.filter(function (r) { return r.StudentID === "' + id + '"; })[0])').announcements.map((x) => x.Title).sort();
  assert.deepEqual(titles('HM-0090'), ['Hifdh classes only', 'One-year only']);
  assert.deepEqual(titles('HM-0091'), ['Hifdh classes only']);
  add(env, 'Students', { StudentID: 'HM-0092', Name: 'Rawdah Child', AccessCode: 'code-92', Level: 'Rawdah', Plan: 'Standard', NextDue: '2099-01-01', Active: 'TRUE' });
  assert.deepEqual(titles('HM-0092'), [], 'a student in another level sees none of them');
});
