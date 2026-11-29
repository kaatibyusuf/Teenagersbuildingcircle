'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv } = require('./helpers/gas');

function setup() {
  const env = createEnv();
  env.run("SHEETS.Students && ['Students','Assignments','Submissions','Payments','Hifdh','Murajaah','Results','Announcements','Materials','Reminders'].forEach(function (n) { tchEnsure_(ss_(), n, SHEETS[n] || ['StudentID']); })");
  env.run("append_(table_('Students'), { StudentID: 'HM-0001', Name: 'Amina Yusuf', Level: 'Beginner', Plan: 'Full Madrasah', Active: 'TRUE', AccessCode: 'secret-code-1', NextDue: '2099-01-01', MonthlyFee: 15000, PaymentStatus: 'Paid' }, [])");
  env.run("append_(table_('Students'), { StudentID: 'HM-0002', Name: 'Bilal Musa', Level: 'Beginner', Plan: 'Full Madrasah', Active: 'TRUE', AccessCode: 'other-code-22' }, [])");
  env.run("append_(table_('Assignments'), { AssignmentID: 'A-1', Title: 'Recite Hadith 1', Level: 'All', Audience: 'All', Active: 'TRUE', Due: '2099-01-01' }, [])");
  env.props.CARD_SECRET = 's3cret'; env.props.TELEGRAM_BOT_USERNAME = 'HimaayahBot'; env.props.TELEGRAM_BOT_TOKEN = 'TOK';
  return env;
}
const call = (env, p) => env.call('haarisFromRequest', p);

test('ha_me returns the signed-in student\'s own summary and never the access code', () => {
  const env = setup();
  const r = call(env, { action: 'ha_me', id: 'HM-0001', code: 'secret-code-1' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.summary.name, 'Amina Yusuf');
  assert.equal(r.summary.assignments[0].title, 'Recite Hadith 1');
  assert.ok(!JSON.stringify(r).includes('secret-code-1'));
  assert.ok(!JSON.stringify(r).includes('Bilal'));
});

test('ha_me refuses a wrong code', () => {
  const env = setup();
  assert.equal(call(env, { action: 'ha_me', id: 'HM-0001', code: 'nope' }).ok, false);
});

test('Telegram link: token from the dashboard, bound once from the bot, then Haaris knows who it is', () => {
  const env = setup();
  const t = call(env, { action: 'ha_tgtoken', id: 'HM-0001', code: 'secret-code-1' });
  assert.equal(t.ok, true);
  const token = t.url.split('start=')[1];
  assert.match(t.url, /^https:\/\/t\.me\/HimaayahBot\?start=[a-f0-9]{24}$/);
  assert.equal(call(env, { action: 'ha_tgme', chatId: '555', secret: 's3cret' }).linked, false);
  assert.equal(call(env, { action: 'ha_tgbind', chatId: '555', token, secret: 's3cret' }).name, 'Amina Yusuf');
  assert.equal(call(env, { action: 'ha_tgbind', chatId: '556', token, secret: 's3cret' }).ok, false);   // single use
  const me = call(env, { action: 'ha_tgme', chatId: '555', secret: 's3cret' });
  assert.equal(me.linked, true); assert.equal(me.summary.studentId, 'HM-0001');
  assert.equal(call(env, { action: 'ha_tgme', chatId: '999', secret: 's3cret' }).linked, false);
  assert.equal(call(env, { action: 'ha_tgunlink', chatId: '555', secret: 's3cret' }).removed, 1);
  assert.equal(call(env, { action: 'ha_tgme', chatId: '555', secret: 's3cret' }).linked, false);
});

test('bot-side actions need the shared secret', () => {
  const env = setup();
  assert.equal(call(env, { action: 'ha_tgme', chatId: '555' }).ok, false);
  assert.equal(call(env, { action: 'ha_tgme', chatId: '555', secret: 'wrong' }).ok, false);
});

test('a reminder is also pushed to the linked Telegram chat', () => {
  const env = setup(), sent = [];
  env.ctx.UrlFetchApp = { fetch: (url, o) => { sent.push({ url, body: JSON.parse(o.payload) }); return { getResponseCode: () => 200 }; } };
  const token = call(env, { action: 'ha_tgtoken', id: 'HM-0001', code: 'secret-code-1' }).url.split('start=')[1];
  call(env, { action: 'ha_tgbind', chatId: '555', token, secret: 's3cret' });
  assert.equal(env.call('tg_push_', 'HM-0001', 'Your fee is due tomorrow'), 1);
  assert.equal(sent[0].body.chat_id, '555');
  assert.match(sent[0].url, /botTOK\/sendMessage$/);
  assert.equal(env.call('tg_push_', 'HM-0002', 'x'), 0);
});

test('Telegram history uses its own tg phone key', () => {
  const env = setup(); env.ctx.Session.getScriptTimeZone = () => 'Africa/Lagos';
  const r = env.call('waChatFromRequest', { secret: 's3cret', op: 'start', phone: 'tg555', name: 'A', msgId: 'tg1', text: 'hello' });
  assert.equal(r.ok, true);
  assert.equal(env.sheets['WhatsApp chats'].data[1][1], 'tg555');
});

/* ===== Academy and Skills students, announcements, unanswered questions, waitlist check-in ===== */
function withOthers(env) {
  env.run("append_(acd_t_('AcademyStudents'), { StudentID: 'AC-0001', Name: 'Zainab Ola', AccessCode: 'ac-code-123', Track: 'UTME', PaymentStatus: 'Paid', NextDue: '2099-01-01', MonthlyFee: 10000, NextClass: '2099-01-03T17:00', ClassLink: 'https://meet.example/ac', Active: 'TRUE' }, [])");
  env.run("tchEnsure_(ss_(), 'SkillsStudents', ['StudentID','Name','AccessCode','Course','PaymentStatus','NextDue','Fee','Period','NextClass','ClassLink','Active'])");
  env.run("append_(table_('SkillsStudents'), { StudentID: 'SK-0001', Name: 'Idris Bello', AccessCode: 'sk-code-123', Course: 'Graphic Design', PaymentStatus: 'Paid', NextDue: '2000-01-01', Fee: 35, Period: 'Once', NextClass: '2099-01-04T10:00', ClassLink: 'https://meet.example/sk', Active: 'TRUE' }, [])");
  return env;
}
const link = (env, id, code, programme, chat) => {
  const t = call(env, { action: 'ha_tgtoken', id, code, programme });
  assert.equal(t.ok, true, JSON.stringify(t));
  return call(env, { action: 'ha_tgbind', chatId: chat, token: t.url.split('start=')[1], secret: 's3cret' });
};

test('an Academy student connects Telegram and Haaris sees the Academy record, with no access code', () => {
  const env = withOthers(setup());
  assert.equal(call(env, { action: 'ha_tgtoken', id: 'AC-0001', code: 'wrong', programme: 'academy' }).ok, false);
  assert.equal(call(env, { action: 'ha_tgtoken', id: 'AC-0001', code: 'ac-code-123' }).ok, false);   // an Academy ID is not a Madrasah one
  const b = link(env, 'AC-0001', 'ac-code-123', 'academy', '700');
  assert.equal(b.name, 'Zainab Ola'); assert.equal(b.programme, 'Academy');
  const me = call(env, { action: 'ha_tgme', chatId: '700', secret: 's3cret' });
  assert.equal(me.linked, true); assert.equal(me.summary.programme, 'Academy'); assert.equal(me.summary.track, 'UTME');
  assert.equal(me.summary.fee.monthly, 10000); assert.equal(me.summary.classLink, 'https://meet.example/ac');
  assert.ok(!JSON.stringify(me).includes('ac-code-123'));
});

test('a Skills School student connects too, an overdue fee hides the class link, and the amount is not shown', () => {
  const env = withOthers(setup());
  link(env, 'SK-0001', 'sk-code-123', 'skills', '701');
  const me = call(env, { action: 'ha_tgme', chatId: '701', secret: 's3cret' });
  assert.equal(me.summary.programme, 'Skills School'); assert.equal(me.summary.course, 'Graphic Design');
  assert.equal(me.summary.fee.classesLocked, true); assert.equal(me.summary.classLink, '');
  assert.equal(me.summary.fee.amount, undefined);
});

test('connecting one chat again replaces its earlier link, and each programme keeps its own link', () => {
  const env = withOthers(setup());
  link(env, 'HM-0001', 'secret-code-1', 'madrasah', '800');
  link(env, 'AC-0001', 'ac-code-123', 'academy', '801');
  link(env, 'AC-0001', 'ac-code-123', 'academy', '800');                                   // chat 800 now belongs to the Academy student
  assert.equal(call(env, { action: 'ha_tgme', chatId: '800', secret: 's3cret' }).summary.programme, 'Academy');
  assert.equal(env.sheets['Telegram links'].data.length, 3);                                // header + chats 801 and 800
});

test('staff announcements: prepared first, sent to the chosen audience once, and can be cancelled', () => {
  const env = withOthers(setup()), sent = [];
  env.ctx.UrlFetchApp = { fetch: (url, o) => { sent.push(JSON.parse(o.payload)); return { getResponseCode: () => 200 }; } };
  link(env, 'HM-0001', 'secret-code-1', 'madrasah', '900'); link(env, 'AC-0001', 'ac-code-123', 'academy', '901');
  assert.equal(call(env, { action: 'ha_bcprep', staff: '1', audience: 'academy', text: 'Mock tomorrow' }).ok, false);   // needs the secret
  assert.equal(call(env, { action: 'ha_bcprep', staff: '1', audience: 'nobody', text: 'Mock tomorrow', secret: 's3cret' }).ok, false);
  assert.equal(call(env, { action: 'ha_bcsend', staff: '1', secret: 's3cret' }).ok, false);                                  // nothing prepared yet
  const prep = call(env, { action: 'ha_bcprep', staff: '1', audience: 'academy', text: 'Mock tomorrow at 5pm', secret: 's3cret' });
  assert.equal(prep.count, 1); assert.equal(sent.length, 0);
  const go = call(env, { action: 'ha_bcsend', staff: '1', secret: 's3cret' });
  assert.equal(go.sent, 1); assert.equal(sent[0].chat_id, '901'); assert.equal(sent[0].text, 'Mock tomorrow at 5pm');
  assert.equal(call(env, { action: 'ha_bcsend', staff: '1', secret: 's3cret' }).ok, false);                                  // cannot be sent twice
  assert.equal(call(env, { action: 'ha_bcprep', staff: '1', audience: 'all', text: 'Eid break', secret: 's3cret' }).count, 2);
  assert.equal(call(env, { action: 'ha_bcsend', staff: '1', cancel: true, secret: 's3cret' }).cancelled, true);
  assert.equal(call(env, { action: 'ha_bcsend', staff: '1', secret: 's3cret' }).ok, false);
  assert.equal(sent.length, 1);
});

test('a reminder for a Madrasah student is not sent to an Academy student with the same ID', () => {
  const env = withOthers(setup()), sent = [];
  env.ctx.UrlFetchApp = { fetch: (url, o) => { sent.push(JSON.parse(o.payload)); return { getResponseCode: () => 200 }; } };
  link(env, 'AC-0001', 'ac-code-123', 'academy', '950');
  assert.equal(env.call('tg_push_', 'AC-0001', 'x'), 0);                                   // defaults to Madrasah
  assert.equal(env.call('tg_push_', 'AC-0001', 'x', 'academy'), 1);
});

test('questions the bot could not answer are kept, and the daily digest emails them once', () => {
  const env = setup(); env.ctx.Session.getScriptTimeZone = () => 'Africa/Lagos'; env.ctx.Session.getEffectiveUser = () => ({ getEmail: () => 'owner@x.com' });
  assert.equal(env.call('waChatFromRequest', { secret: 'wrong', op: 'unanswered', text: 'x' }).ok, false);
  assert.equal(env.call('waChatFromRequest', { secret: 's3cret', op: 'unanswered', channel: 'Telegram', name: 'Ali', chat: '77', text: 'do you teach swimming' }).ok, true);
  const rows = env.sheets['Haaris unanswered'].data;
  assert.equal(rows[1][4], 'do you teach swimming'); assert.equal(rows[1][5], 'New');
  assert.equal(env.call('haarisDigest'), 1);
  assert.match(env.mail[0].body, /do you teach swimming/);
  assert.equal(env.sheets['Haaris unanswered'].data[1][5], 'Reported');
  assert.equal(env.call('haarisDigest'), 0);                                               // a quiet day sends nothing
});

test('waitlist: the group link is returned, families are asked after 14 days, and can confirm or leave from the email link', () => {
  const env = setup(); env.ctx.Session.getEffectiveUser = () => ({ getEmail: () => 'owner@x.com' });
  const plan = 'Madrasah — Hifdh Only (Group)';
  env.run("tchEnsure_(ss_(), 'Waitlist', WL_HEAD.slice(0, 12))");                    // a tab made before the check-in columns existed
  const j = env.call('waitlistFromRequest', { plan, studentName: 'Yusuf A', studentAge: '9', parentName: 'Hajara A', email: 'h@x.com', whatsapp: '08012345678' });
  assert.equal(j.ok, true); assert.match(j.group, /chat\.whatsapp\.com\/CBadXPIL1oZ726COU4GSlE$/);
  assert.match(env.mail[0].body, /chat\.whatsapp\.com\/CBadXPIL1oZ726COU4GSlE/);
  assert.equal(env.call('waitlistSendGroupLink'), 0);                                      // the confirmation email already had the link
  assert.equal(env.call('waitlistCheckin'), 0);                                            // joined today: nothing to ask yet
  const sheet = env.sheets['Waitlist'], head = sheet.data[0], col = (h) => head.indexOf(h);
  assert.ok(head.includes('CheckIn') && head.includes('Confirmed') && head.includes('CheckIns'));
  const old = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
  sheet.data[1][col('Joined')] = old;
  assert.equal(env.call('waitlistCheckin'), 1);
  const mail = env.mail[env.mail.length - 1];
  assert.match(mail.subject, /still waiting/); assert.match(mail.body, /waitlist\.html\?confirm=WL-[A-Z0-9]{6}&e=h%40x\.com/); assert.match(mail.body, /leave=WL-/);
  assert.equal(env.call('waitlistCheckin'), 0);                                            // asked today: not again
  const ref = sheet.data[1][col('Ref')];
  assert.equal(env.call('wl_answer_', { ref, email: 'wrong@x.com' }, false).ok, false);
  const ok = env.call('wl_answer_', { ref, email: 'H@x.com' }, false);
  assert.equal(ok.ok, true); assert.equal(ok.place, 1); assert.ok(sheet.data[1][col('Confirmed')]);
  assert.match(env.call('wl_summary_'), /1 waiting[\s\S]*1 confirmed/);
  const left = env.call('wl_answer_', { ref, email: 'h@x.com' }, true);
  assert.equal(left.left, true); assert.equal(sheet.data[1][col('Status')], 'Removed');
});

test('waitlist: families already waiting before the group link existed get it once, and only them', () => {
  const env = setup(); env.ctx.Session.getEffectiveUser = () => ({ getEmail: () => 'owner@x.com' });
  const plan = 'Madrasah \u2014 Hifdh Only (Group)';
  env.run("tchEnsure_(ss_(), 'Waitlist', WL_HEAD.slice(0, 12))");
  env.run("append_(table_('Waitlist'), { Joined: '2026-10-01', Ref: 'WL-AAA111', Plan: '" + plan + "', StudentName: 'Old Entry', ParentName: 'Hajara A', Email: 'old@x.com', WhatsApp: '08012345678', Status: 'Waiting' }, [])");
  env.run("append_(table_('Waitlist'), { Joined: '2026-10-02', Ref: 'WL-BBB222', Plan: '" + plan + "', StudentName: 'Gone Entry', ParentName: 'Z A', Email: 'gone@x.com', WhatsApp: '08012345678', Status: 'Removed' }, [])");
  assert.equal(env.call('waitlistSendGroupLink'), 1);
  assert.equal(env.mail.length, 1); assert.equal(env.mail[0].to, 'old@x.com'); assert.match(env.mail[0].body, /CBadXPIL1oZ726COU4GSlE/);
  assert.equal(env.call('waitlistSendGroupLink'), 0);                                      // never twice
});
