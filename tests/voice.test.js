'use strict';
const test = require('node:test');
const assert = require('node:assert');
const voice = require('../frontend/api/voice');

let PGlite = null; try { PGlite = require('@electric-sql/pglite').PGlite; } catch (e) { /* not installed */ }
const dbTest = PGlite ? test : test.skip;
const adapter = (pg) => { const q = (c) => async (sql, p) => (await c.query(sql, p)).rows; return { query: q(pg), tx: (fn) => pg.transaction((t) => fn({ query: q(t) })) }; };
const NOW = Date.UTC(2026, 11, 28, 20, 0);                 // 28 Dec 2026, 21:00 Lagos
const WEBM = (n) => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(n || 200, 7)]);
const b64 = (b) => b.toString('base64');

async function setup() {
  const pg = new PGlite();
  await pg.exec(`create table sheet_mirror (tab text not null, row_no int not null, data jsonb not null, primary key (tab,row_no));
    create table mirror_tabs (tab text primary key, rows int not null default 0, hash text, synced_at timestamptz not null default now());
    create table login_attempts (key text primary key, fails int not null default 0, updated_at timestamptz not null default now(), locked_until timestamptz);`);
  await pg.exec(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'voice-schema.sql'), 'utf8').replace(/alter table .* enable row level security;/g, ''));
  let n = 1; const put = (tab, d) => pg.query('insert into sheet_mirror values ($1, $2, $3::jsonb)', [tab, ++n, JSON.stringify(d)]);
  const stu = (id, name, teacher, extra) => put('Students', Object.assign({ StudentID: id, Name: name, AccessCode: 'code-' + id, Level: 'Hifdh', Plan: 'Hifdh Group', Teacher: teacher, Active: 'TRUE', PaymentStatus: 'Paid', NextDue: '2027-02-01' }, extra || {}));
  await stu('HM-0001', 'Aisha Bello', 'Ustadhah Maryam');
  await stu('HM-0002', 'Zainab Musa', 'Ustadhah Zainab');
  await stu('HM-0003', 'Khadijah Ali', 'Ustadhah Maryam', { Level: 'Muraja\'ah', Plan: 'Muraja\'ah' });
  await stu('HM-0004', 'Overdue Girl', 'Ustadhah Maryam', { PaymentStatus: 'Overdue', NextDue: '2026-11-01' });
  await stu('TBC-1', 'Circle Girl', 'Ustadhah Maryam', { Plan: 'Teenagers Building Circle', Level: 'TBC' });
  await stu('HM-0005', 'No Code', 'Ustadhah Maryam', { AccessCode: '' });
  await put('Teachers', { TeacherID: 'T-01', Name: 'Ustadhah Maryam', AccessCode: 'tcode-1', Active: 'TRUE', Role: 'Teacher' });
  await put('Teachers', { TeacherID: 'T-02', Name: 'Ustadhah Zainab', AccessCode: 'tcode-2', Active: 'TRUE', Role: 'Teacher' });
  await put('Teachers', { TeacherID: 'T-AD', Name: 'Ustadh Admin', AccessCode: 'tcode-ad', Active: 'TRUE', Role: 'Admin' });
  await pg.query("insert into mirror_tabs (tab, rows) values ('Routine', 0)");
  return { pg, db: adapter(pg), put };
}
const asT = (db, extra) => voice.handle(Object.assign({ action: 'voice_send', id: 'T-01', code: 'tcode-1', studentId: 'HM-0001', mime: 'audio/webm;codecs=opus', seconds: 20, audio: b64(WEBM()) }, extra || {}), { db, now: NOW });
const asS = (db, extra) => voice.handle(Object.assign({ action: 'voice_inbox', id: 'hm-0001', code: 'code-HM-0001' }, extra || {}), { db, now: NOW });
const count = async (pg) => Number((await pg.query('select count(*)::int as n from voice_notes')).rows[0].n);

dbTest('a teacher sends a voice message and the student plays it; the bytes come back unchanged', async () => {
  const { pg, db } = await setup(); const src = WEBM(500);
  const r = await asT(db, { audio: b64(src), recId: 'REC-ABC12345', seconds: 31 });
  assert.strictEqual(r.ok, true); assert.deepStrictEqual([r.note.from, r.note.studentId, r.note.seconds, r.note.recId, r.note.heard], ['Ustadhah Maryam', 'HM-0001', 31, 'REC-ABC12345', false]);
  const inbox = await asS(db); assert.strictEqual(inbox.ok, true); assert.strictEqual(inbox.notes.length, 1); assert.strictEqual(inbox.notes[0].heard, false);
  assert.ok(!('audio' in inbox.notes[0]), 'the list carries no audio');
  const a = await asS(db, { action: 'voice_audio', noteId: inbox.notes[0].id });
  assert.strictEqual(a.ok, true); assert.strictEqual(a.mime, 'audio/webm;codecs=opus'.split(';')[0]); assert.ok(Buffer.from(a.audio, 'base64').equals(src));
  assert.strictEqual((await asS(db)).notes[0].heard, true);
  const sent = await voice.handle({ action: 'voice_sent', id: 'T-01', code: 'tcode-1' }, { db, now: NOW }); assert.strictEqual(sent.notes.length, 1);
  const own = await voice.handle({ action: 'voice_audio', as: 'teacher', id: 'T-01', code: 'tcode-1', noteId: inbox.notes[0].id }, { db, now: NOW }); assert.ok(Buffer.from(own.audio, 'base64').equals(src));
});
dbTest('a teacher can only send to their own students; a student cannot send or hear another student\'s message', async () => {
  const { pg, db } = await setup();
  const other = await asT(db, { studentId: 'HM-0002' }); assert.deepStrictEqual([other.ok, other.error], [false, 'You can send voice messages only to your own students.']);
  assert.strictEqual((await asT(db, { studentId: 'TBC-1' })).ok, true, 'a teacher\'s own student of any plan');   // ownership is by the Teacher column
  assert.strictEqual((await asT(db, { code: 'wrong' })).ok, false);
  const s = await voice.handle({ action: 'voice_send', id: 'HM-0001', code: 'code-HM-0001', studentId: 'HM-0001', mime: 'audio/webm', seconds: 5, audio: b64(WEBM()) }, { db, now: NOW });
  assert.strictEqual(s.ok, false, 'a student cannot send');
  const first = await asT(db); const id = first.note.id;
  const peek = await voice.handle({ action: 'voice_audio', id: 'HM-0002', code: 'code-HM-0002', noteId: id }, { db, now: NOW }); assert.deepStrictEqual([peek.ok, peek.error], [false, 'Voice message not found.']);
  const t2 = await voice.handle({ action: 'voice_audio', as: 'teacher', id: 'T-02', code: 'tcode-2', noteId: id }, { db, now: NOW }); assert.strictEqual(t2.ok, false);
  const sent2 = await voice.handle({ action: 'voice_sent', id: 'T-02', code: 'tcode-2' }, { db, now: NOW }); assert.strictEqual(sent2.notes.length, 0);
});
dbTest('the Admin teacher can send to any student', async () => {
  const { db } = await setup();
  assert.strictEqual((await asT(db, { id: 'T-AD', code: 'tcode-ad', studentId: 'HM-0002' })).ok, true);
});
dbTest('wrong, fake, empty or huge recordings are refused and nothing is saved', async () => {
  const { pg, db } = await setup();
  assert.strictEqual((await asT(db, { mime: 'video/mp4' })).error, 'That recording type is not supported.');
  assert.strictEqual((await asT(db, { audio: b64(Buffer.from('this is not audio at all, just text pretending')) })).error, 'That does not look like an audio recording.');
  assert.strictEqual((await asT(db, { mime: 'audio/ogg' })).ok, false, 'webm bytes sent as ogg');
  assert.strictEqual((await asT(db, { audio: '' })).ok, false);
  assert.strictEqual((await asT(db, { audio: b64(WEBM(3 * 1024 * 1024)) })).ok, false);
  assert.strictEqual((await asT(db, { seconds: 400 })).ok, false);
  assert.strictEqual(await count(pg), 0);
  for (const [m, b] of [['audio/ogg', Buffer.concat([Buffer.from('OggS'), Buffer.alloc(40)])], ['audio/mp4', Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(40)])], ['audio/mpeg', Buffer.concat([Buffer.from('ID3'), Buffer.alloc(40)])]]) assert.strictEqual((await asT(db, { mime: m, audio: b64(b) })).ok, true, m);
});
dbTest('ten a day to one student, and notes older than 90 days are removed', async () => {
  const { pg, db } = await setup();
  for (let i = 0; i < 10; i++) assert.strictEqual((await asT(db)).ok, true);
  assert.match((await asT(db)).error, /10 voice messages/);
  assert.strictEqual((await asT(db, { studentId: 'HM-0003' })).ok, true, 'another student is counted separately');
  await pg.query("update voice_notes set created_at = now() - interval '100 days' where id = (select min(id) from voice_notes)");
  await pg.query("update voice_notes set created_at = now() - interval '2 days'");  // the rest are older than a day, so the cap resets
  await pg.query("update voice_notes set created_at = now() - interval '100 days' where id = (select min(id) from voice_notes)");
  const before = await count(pg); assert.strictEqual((await asT(db)).ok, true);
  assert.strictEqual(await count(pg), before, 'one added, one old one removed');
});
dbTest('an overdue student gets nothing, and an unprotected code is answered by Apps Script without counting a wrong try', async () => {
  const { pg, db } = await setup();
  assert.strictEqual((await voice.handle({ action: 'voice_inbox', id: 'HM-0004', code: 'code-HM-0004' }, { db, now: NOW })).useOld, true);
  assert.strictEqual((await voice.handle({ action: 'voice_inbox', id: 'HM-0005', code: 'anything' }, { db, now: NOW })).useOld, true);
  assert.strictEqual(Number((await pg.query('select count(*)::int as n from login_attempts')).rows[0].n), 0);
  assert.strictEqual((await asS(db, { code: 'nope' })).error, 'Wrong ID or access code.');
  assert.strictEqual((await voice.handle({ action: 'something_else' }, { db })).useOld, true);
});
dbTest('routine progress: only their own Madrasah students, streaks, missed days and who needs a push', async () => {
  const { pg, db, put } = await setup();
  const day = (n) => new Date(NOW + 3600000 - n * 86400000).toISOString().slice(0, 10);   // n days before today (Lagos)
  const r = (id, n, done, steps) => put('Routine', { StudentID: id, Date: day(n), Done: done.join(','), Steps: steps, Complete: '' });
  for (const n of [0, 1, 2]) await r('HM-0001', n, ['a', 'b', 'c'], 3);               // finished today and the two days before: streak 3
  await r('HM-0003', 5, ['a'], 3);                                                      // nothing finished for days
  const p = await voice.handle({ action: 'routine_progress', id: 'T-01', code: 'tcode-1' }, { db, now: NOW });
  assert.strictEqual(p.ok, true); assert.strictEqual(p.today, '2026-12-28');
  const ids = p.students.map((s) => s.StudentID).sort(); assert.deepStrictEqual(ids, ['HM-0001', 'HM-0003', 'HM-0004', 'HM-0005'], 'not the other teacher\'s, not the Circle student');
  const a = p.students.find((s) => s.StudentID === 'HM-0001'), c = p.students.find((s) => s.StudentID === 'HM-0003');
  assert.deepStrictEqual([a.streak, a.missed, a.fullDays14, a.today.full, a.flag], [3, 0, 3, true, '']);
  assert.strictEqual(c.kind, 'muraajah'); assert.strictEqual(c.missed >= 3, true); assert.match(c.flag, /^No routine finished for \d+ days$/); assert.strictEqual(c.startedDays14, 1);
  assert.strictEqual(p.students[0].missed >= p.students[p.students.length - 1].missed, true, 'the ones who need a push come first');
  assert.strictEqual(a.strip.length, 14);
  const w = await voice.handle({ action: 'routine_progress', id: 'T-02', code: 'tcode-2' }, { db, now: NOW }); assert.deepStrictEqual(w.students.map((s) => s.StudentID), ['HM-0002']);
  assert.strictEqual((await voice.handle({ action: 'routine_progress', id: 'T-01', code: 'bad' }, { db, now: NOW })).ok, false);
});
