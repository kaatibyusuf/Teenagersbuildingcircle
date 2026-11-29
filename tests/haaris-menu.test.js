'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const API = path.join(__dirname, '..', 'frontend', 'api');
const load = (f) => import('file://' + path.join(API, f).replace(/\\/g, '/'));

const account = { name: 'Amina Yusuf', studentId: 'HM-0001', fee: { status: 'Due soon', nextDue: '2099-01-01', monthly: 15000 }, nextClass: '2099-01-02T16:00', classLink: 'https://meet.example/x',
  assignments: [{ title: 'Recite Hadith 1', status: 'To do', due: '2099-01-05' }], results: [{ date: '2099-01-01', subject: 'Tajweed', type: 'Test', score: '8/10' }], payments: [], announcements: [{ date: '2099-01-01', title: 'Eid break' }] };

test('topics answer from the school information, by button or by words', async () => {
  const { menuReply } = await load('_wa/menu.mjs');
  assert.match(menuReply('what are the fees?').text, /Muraajah \(Personal\): ₦20,000/);
  assert.match(menuReply('topic:fees').text, /₦3,000 registration fee/);
  assert.match(menuReply('how do I pay by transfer').text, /Wema Bank/);
  assert.match(menuReply('I want a refund').text, /first two weeks/);
  assert.match(menuReply('i want to join').text, /two minutes/);
  assert.match(menuReply('talk to a person').text, /Madrasah line: \+234 702 584 2849/);
  assert.ok(menuReply('hi').chips.length >= 6);
  assert.match(menuReply('qwerty').text, /choose a topic/);
});

test('account topics need a signed-in student and show only that student\'s record', async () => {
  const { menuReply } = await load('_wa/menu.mjs');
  assert.match(menuReply('my fees').text, /sign in/);
  assert.match(menuReply('my fees', account).text, /Next due: 1 January 2099/);
  assert.match(menuReply('when is my next class', account).text, /2 January 2099 at 16:00/);
  assert.match(menuReply('assignments', account).text, /Recite Hadith 1: To do, due 5 January 2099/);
  assert.match(menuReply('results', account).text, /Tajweed/);
  assert.match(menuReply('hello', account).text, /Amina/);
  assert.ok(menuReply('hello', account).chips.some((c) => c.label === 'My fees'));
});

test('the website chat falls back to topics when there is no AI key', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const { POST } = await load('chat.mjs');
  const r = await POST(new Request('https://www.himaayahschools.com/api/chat', { method: 'POST', headers: { origin: 'https://www.himaayahschools.com', 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', text: 'topic:fees' }] }) }));
  const j = await r.json();
  assert.equal(j.mode, 'menu'); assert.match(j.reply, /Fees/); assert.ok(j.chips.length);
});

test('the Telegram bot answers a button tap from topics and rejects calls without the secret', async () => {
  process.env.TELEGRAM_WEBHOOK_SECRET = 'wh'; process.env.TELEGRAM_BOT_TOKEN = 'TOK'; delete process.env.ANTHROPIC_API_KEY;
  const sent = [], realFetch = global.fetch;
  global.fetch = async (url, o) => {
    const u = String(url), body = o && o.body ? JSON.parse(o.body) : {};
    if (u.includes('api.telegram.org')) { sent.push({ u, body }); return { ok: true, text: async () => '' }; }
    if (body.action === 'ha_tgme') return { json: async () => ({ ok: true, linked: true, summary: account }) };
    return { json: async () => ({ ok: true, history: [] }) };
  };
  try {
    const { POST } = await load('telegram.mjs');
    const bad = await POST(new Request('https://x/api/telegram', { method: 'POST', body: '{}' }));
    assert.equal(bad.status, 403);
    const hdr = { 'x-telegram-bot-api-secret-token': 'wh' };
    await POST(new Request('https://x/api/telegram', { method: 'POST', headers: hdr, body: JSON.stringify({ update_id: 1, callback_query: { id: 'cb1', data: 'topic:myfees', from: { first_name: 'Amina' }, message: { chat: { id: 555, type: 'private' } } } }) }));
    const msg = sent.find((s) => s.u.includes('/sendMessage'));
    assert.match(msg.body.text, /Your fees, Amina Yusuf/);
    assert.ok(msg.body.reply_markup.inline_keyboard.length >= 3);
    assert.ok(sent.some((s) => s.u.includes('answerCallbackQuery')));
  } finally { global.fetch = realFetch; }
});

test('the 100+ question bank: unique ids, every question answers itself, common rewordings land on the right answer', async () => {
  const { FAQ } = await load('_wa/faq.mjs'), { menuReply } = await load('_wa/menu.mjs');
  assert.ok(FAQ.length >= 191, 'at least 191 questions, got ' + FAQ.length);
  assert.equal(new Set(FAQ.map((e) => e[0])).size, FAQ.length);
  for (const e of FAQ) { assert.ok(e[3] && e[3].length > 20, e[0] + ' has an answer'); assert.equal(menuReply(e[1]).text, e[3], 'question "' + e[1] + '" answers itself'); assert.equal(menuReply('faq:' + e[0]).text, e[3]); }
  const ans = (id) => FAQ.find((e) => e[0] === id)[3];
  const cases = { 'how much is utme prep': 'a_fees', 'what do i pay for jamb': 'a_fees', 'do you accept transfer': 'e_bank', 'can my 8 year old join': 'm_who', 'what if i miss a class': 'a_recorded',
    'how do i reset my password': 'p_lost', 'i want my money back': 'e_refund', 'is my child safe online': 'x_gender', 'when is jamb': 'a_dates', 'how do i stop the subscription': 'e_cancel', 'is there a hadith course': 'p_bootcamp' };
  for (const [q, id] of Object.entries(cases)) assert.equal(menuReply(q).text, ans(id), q);
});

test('fee totals: the two-year private question and its rewordings give the worked-out figures, for the public and for signed-in students', async () => {
  const { menuReply } = await load('_wa/menu.mjs');
  const must = (q, re, acct) => assert.match(menuReply(q, acct).text, re, q);
  for (const acct of [undefined, account]) {
    must('How much is my fee for two years as a private Madrasah student?', /₦35,000 × 24 = ₦840,000[\s\S]*₦843,000/, acct);
    must('how much for 2 years private madrasah', /₦840,000/, acct);
    must('fee for 24 months madrasah personal', /₦840,000/, acct);
    must('how much is full madrasah personal for 3 years', /₦1,260,000/, acct);
    must('what will i pay for a year of private madrasah', /₦420,000/, acct);
    must('cost of academy for one year', /₦120,000[\s\S]*₦123,000/, acct);
  }
  must('do you have sibling discount', /₦1,000 off/);
  must('can i pay in installments', /not split into parts/);
  must('i live in uk can i pay', /dollars or cedis/);
  must('is there a grace period', /portal closes as soon as a fee falls due/);
  must('can i pause my classes', /only for private/);
  must('how long is a class', /about an hour/);
  must('are your teachers ahlus sunnah', /Ahlus-Sunnah/);
  must('how much is academy for 18 months', /₦180,000[\s\S]*₦183,000/);
  must('circle for two years cost', /₦960,000/);
  must('is this a scam', /Himaayah Ltd, 0127584920/);
  must('i am a hafiz', /Muraajah/);
  must('how do i connect telegram', /HaarisHimaayahbot/);
  assert.match(menuReply('what is my fee status', account).text, /Your fees, Amina Yusuf/);   // a signed-in student still gets their own record
});

test('when it is unsure it offers choices, and a question it has no answer for goes to staff', async () => {
  const { menuReply } = await load('_wa/menu.mjs');
  const r = menuReply('do you have a swimming pool');
  assert.match(r.text, /could not match/); assert.match(r.text, /General line: \+234 704 722 6487/);
  const s = menuReply('timetable');
  assert.match(s.text, /one of these/); assert.ok(s.chips.every((c) => /^faq:/.test(c.text)));
});

test('a signed-in student asking about their own record still gets it before the general answers', async () => {
  const { menuReply } = await load('_wa/menu.mjs');
  assert.match(menuReply('what is my fee status', account).text, /Your fees, Amina Yusuf/);
  assert.match(menuReply('when is my next class', account).text, /2 January 2099/);
  assert.match(menuReply('what happens if my fee is overdue').text, /portal closes as soon as a fee falls due/);
});

test('staff tools: unanswered questions alert the team, a staff reply reaches the person, and only staff can announce', async () => {
  process.env.TELEGRAM_WEBHOOK_SECRET = 'wh'; process.env.TELEGRAM_BOT_TOKEN = 'TOK'; process.env.TELEGRAM_STAFF_CHATS = '999'; delete process.env.ANTHROPIC_API_KEY;
  const tgSent = [], calls = [], realFetch = global.fetch;
  global.fetch = async (url, o) => {
    const u = String(url), body = o && o.body ? JSON.parse(o.body) : {};
    if (u.includes('api.telegram.org')) { tgSent.push(body); return { ok: true, text: async () => '' }; }
    calls.push(body);
    if (body.action === 'ha_bcprep') return { json: async () => ({ ok: true, count: 4, audience: body.audience }) };
    if (body.action === 'ha_bcsend') return { json: async () => ({ ok: true, sent: 4, failed: 0 }) };
    if (body.action === 'ha_tgme') return { json: async () => ({ ok: true, linked: false }) };
    return { json: async () => ({ ok: true, history: [] }) };
  };
  const hdr = { 'x-telegram-bot-api-secret-token': 'wh' };
  let n = 100;
  const send = async (chat, text, extra) => { const { POST } = await load('telegram.mjs'); await POST(new Request('https://x/api/telegram', { method: 'POST', headers: hdr, body: JSON.stringify({ update_id: ++n, message: { text, from: { first_name: 'Ali' }, chat: { id: chat, type: 'private' }, ...(extra || {}) } }) })); };
  try {
    await send(555, 'do you have a swimming pool');
    assert.ok(calls.some((c) => c.op === 'unanswered' && c.channel === 'Telegram' && c.text === 'do you have a swimming pool'));
    const alert = tgSent.find((t) => String(t.chat_id) === '999');
    assert.match(alert.text, /could not answer/); assert.match(alert.text, /Chat: 555/);
    tgSent.length = 0;
    await send(999, 'Yes we do have one', { reply_to_message: { text: alert.text } });
    assert.equal(String(tgSent[0].chat_id), '555'); assert.match(tgSent[0].text, /Himaayah Schools team:\n\nYes we do have one/);
    assert.ok(calls.some((c) => c.op === 'reply' && c.phone === 'tg555' && /\[staff\]/.test(c.text)));
    tgSent.length = 0; calls.length = 0;
    await send(999, '/announce academy Mock exam tomorrow at 5pm');
    assert.ok(calls.some((c) => c.action === 'ha_bcprep' && c.staff === '999' && c.audience === 'academy' && c.text === 'Mock exam tomorrow at 5pm'));
    assert.match(tgSent[0].text, /goes to 4 connected academy students/);
    await send(999, '/confirm');
    assert.ok(calls.some((c) => c.action === 'ha_bcsend' && c.staff === '999'));
    assert.match(tgSent[tgSent.length - 1].text, /Sent to 4 students/);
    calls.length = 0;
    await send(555, '/announce all Free school for everyone');                      // not staff: treated as an ordinary message
    assert.ok(!calls.some((c) => c.action === 'ha_bcprep'));
    await send(555, '/myid');
    assert.match(tgSent[tgSent.length - 1].text, /chat ID is 555/);
  } finally { global.fetch = realFetch; delete process.env.TELEGRAM_STAFF_CHATS; }
});

test('Academy and Skills students get answers that fit their own portal', async () => {
  const { menuReply } = await load('_wa/menu.mjs');
  const ac = { programme: 'Academy', name: 'Zainab Ola', studentId: 'AC-0001', fee: { status: 'Paid', nextDue: '2099-01-01', monthly: 10000 }, nextClass: '2099-01-03T17:00', classLink: 'https://meet.example/ac', assignments: [], assignNote: 'Your daily tasks, CBT practice and mocks are on your dashboard.', results: [{ date: '2099-01-01', subject: 'Maths', type: 'Mock', score: '70/100' }], payments: [], announcements: [] };
  const sk = { programme: 'Skills School', name: 'Idris Bello', studentId: 'SK-0001', fee: { status: 'Due', nextDue: '2099-01-01', classesLocked: false }, nextClass: '', assignments: [], assignNote: 'Your projects and feedback are on your dashboard.', results: [], resultsNote: 'Your project scores and feedback are on your dashboard.', payments: [], announcements: [] };
  assert.match(menuReply('topic:myassign', ac).text, /daily tasks, CBT practice/);
  assert.match(menuReply('topic:myresults', ac).text, /Maths \(Mock\).*70\/100/);
  assert.match(menuReply('topic:myfees', ac).text, /Monthly fee: ₦10,000/);
  const fees = menuReply('topic:myfees', sk).text;
  assert.match(fees, /Status: Due/); assert.ok(!/₦0|Monthly fee/.test(fees));
  assert.match(menuReply('topic:myresults', sk).text, /project scores and feedback/);
  assert.match(menuReply('how do i connect telegram').text, /Madrasah, Academy and Skills School/);
  assert.match(menuReply('how long is the waitlist').text, /chat\.whatsapp\.com\/CBadXPIL1oZ726COU4GSlE/);
});
