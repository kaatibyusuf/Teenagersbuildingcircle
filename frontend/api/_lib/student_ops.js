'use strict';
// Ports of the student side of Exams.gs (action "exams"): list, start, save/submit, flag, snap, resit, result.
// A rule or message is never reworded here; each block names the Apps Script function it copies.
const K = require('./core'), C = require('./config');
const key = K.key, num = K.num;

class UserError extends Error { constructor(m) { super(m); this.user = true; } }
const fail = (m) => { throw new UserError(m); };
const ms = (v) => (v == null ? null : new Date(v).getTime());
const secs = (t) => new Date(Math.floor(t / 1000) * 1000).toISOString();      // the sheet kept whole seconds
const inTx = (db, fn) => (db.tx ? db.tx(fn) : fn(db));
const STOP = () => C.at(C.EX_HARD_STOP + ':59');
const todayLagos = () => new Date(Date.now() + C.WAT_MS).toISOString().slice(0, 10);
const dayNo = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : NaN; };

/* payStatus_ (Code.gs) */
function payStatus(st) {
  const raw = String(st.PaymentStatus || '').trim();
  if (raw.toLowerCase() === 'exempt') return 'Exempt';
  const nd = String(st.NextDue || '').slice(0, 10);
  if (!nd) return raw || 'Due';
  const d = dayNo(nd) - dayNo(todayLagos());
  return d < 0 ? 'Overdue' : d <= 3 ? 'Due' : 'Paid';          // only "Overdue" matters to exams
}
const classLocked = (st) => payStatus(st) === 'Overdue';
const feeLockRefuse = () => ({ ok: false, locked: true, error: 'Your fee is overdue. Pay it and your portal opens again straight away.' });

const examOf = (r) => ({ ExamID: r.exam_id, Title: r.title, Subject: r.subject, Level: r.level, StartMs: ms(r.start_at), Minutes: r.minutes, PassMark: r.pass_mark, OralMarks: r.oral_marks,
  Instructions: r.instructions, Shuffle: r.shuffle, State: r.state, CreatedBy: r.created_by, Kind: r.kind, Term: r.term, Instant: r.instant,
  Window: r.window_hours == null ? '' : r.window_hours, Camera: r.camera == null ? '' : r.camera ? 'TRUE' : 'FALSE', Draw: r.draw });
const qOf = (r, i) => ({ ExamID: r.exam_id, QID: r.qid, _row: i + 2, Type: r.type, Question: r.question, A: r.option_a, B: r.option_b, C: r.option_c, D: r.option_d, Correct: r.correct, Marks: r.marks,
  Explanation: r.explanation, ModelAnswer: r.model_answer, Penalty: r.penalty });
const sitOf = (r) => ({ ExamID: r.exam_id, StudentID: r.student_id, StartedMs: ms(r.started_at), DeadlineMs: ms(r.deadline_at), SubmittedMs: ms(r.submitted_at), Submitted: r.submitted_at != null,
  Answers: r.answers || {}, McqScore: r.mcq_score, WrittenScores: r.written_scores || {}, WrittenMarked: !!r.written_marked, Comment: r.comment, GrantUntilMs: ms(r.grant_until),
  GrantMinutes: r.grant_minutes, Device: r.device || '', SeenMs: parseSeen(r.seen), Strikes: r.strikes, FlagLog: r.flag_log, AutoSubmit: !!r.auto_submit });
const parseSeen = (v) => { v = String(v || '').trim(); if (!v) return 0; const t = /(Z|[+-]\d\d:?\d\d)$/.test(v) ? Date.parse(v) : (/^\d{4}-\d\d-\d\dT/.test(v) ? C.at(v) : NaN); return isNaN(t) ? 0 : t; };
const jsonOr = (s, d) => { try { const v = JSON.parse(String(s || '')); return v && typeof v === 'object' ? v : d; } catch (e) { return d; } };
const validQ = (q) => String(q.Question || '').trim() && (K.isWritten(q) || K.options(q).length >= 2);
const openAnytime = (st, e) => !(!C.EX_OPEN_LEVELS.length || Date.now() >= C.at(C.EX_OPEN_UNTIL)) && C.EX_OPEN_LEVELS.indexOf(K.levelKey(st.Level)) >= 0 && K.state(e) === 'Live';
const instant = (e) => String(e.Instant).trim().toUpperCase() === 'TRUE';

async function visibleExams(db, st) {
  const lvl = key(st.Level), sid = key(st.StudentID);
  return (await db.query('select * from exams order by exam_id')).map(examOf).filter((e) => e.ExamID && e.Title && K.state(e) !== 'Draft' && K.matches(e.Level, [lvl, sid]) && !isNaN(K.start(e)));
}
async function studentExam(db, st, id) {
  const e = (await visibleExams(db, st)).find((x) => key(x.ExamID) === key(id));
  if (!e) fail('That exam is not available.');
  return e;
}
const getQs = async (db, id) => (await db.query('select * from exam_questions where exam_id = $1 order by qid', [id])).map(qOf).filter(validQ);
const getSit = async (db, eid, sid, forUpdate) => { const r = (await db.query('select * from exam_sittings where exam_id = $1 and upper(student_id) = upper($2)' + (forUpdate ? ' for update' : ''), [eid, sid]))[0]; return r ? sitOf(r) : null; };

/* ex_finalize_: close a sitting whose time ran out; only written when canWrite */
async function finalize(db, e, qs, sit, canWrite) {
  const score = K.mcqScore(qs, sit.Answers);
  if (canWrite) await db.query('update exam_sittings set mcq_score = $3, submitted_at = coalesce(deadline_at, now()), updated_at = now() where exam_id = $1 and student_id = $2', [e.ExamID, sit.StudentID, score]);
  return Object.assign({}, sit, { McqScore: score, Submitted: true, SubmittedMs: sit.DeadlineMs });
}
async function ensureFinal(db, e, qs, sit, canWrite) {         // ex_ensureFinal_
  if (!sit || sit.StartedMs == null || sit.Submitted) return sit;
  if (Date.now() <= sit.DeadlineMs + C.EX_GRACE_SECONDS * 1000) return sit;
  return finalize(db, e, qs, sit, canWrite);
}

/* ex_resitInfo_ */
function resitInfo(e, sit, status, resit) {
  const auto = !!sit && sit.AutoSubmit, eligible = K.state(e) === 'Live' && (status === 'missed' || (status === 'submitted' && auto));
  return { CanAsk: eligible && !resit, Status: resit ? String(resit.status || 'Pending') : '', Auto: auto && status === 'submitted' };
}

async function list(db, st, canWrite) {
  return inTx(db, async (d) => {
    const sid = key(st.StudentID), now = Date.now();
    const sits = (await d.query('select * from exam_sittings where upper(student_id) = upper($1)', [st.StudentID])).map(sitOf);
    const orals = await d.query('select * from exam_oral where upper(student_id) = upper($1)', [st.StudentID]);
    const resits = await d.query('select * from exam_resits where upper(student_id) = upper($1)', [st.StudentID]);
    const allQs = (await d.query('select * from exam_questions order by exam_id, qid')).map(qOf);
    const exams = [];
    for (const e of await visibleExams(d, st)) {
      const qs = K.drawn(e, allQs.filter((q) => key(q.ExamID) === key(e.ExamID) && validQ(q)), sid);
      let sit = sits.find((r) => key(r.ExamID) === key(e.ExamID)) || null; const or = orals.find((r) => key(r.exam_id) === key(e.ExamID));
      const orow = or ? { StudentID: or.student_id, Score: or.score } : null;
      const start = K.start(e), t = K.totals(e, qs), hasQs = qs.length > 0;
      let status;
      const instantOut = instant(e) && !!sit && sit.StartedMs != null && (sit.Submitted || now > sit.DeadlineMs + C.EX_GRACE_SECONDS * 1000);
      if (instantOut) sit = await ensureFinal(d, e, qs, sit, canWrite);
      if (K.state(e) === 'Published' || instantOut) status = 'published';
      else if (sit && sit.Submitted && sit.AutoSubmit && hasQs && openAnytime(st, e)) status = 'open';
      else if (sit && sit.Submitted) status = 'submitted';
      else if (sit && sit.StartedMs != null) status = now <= sit.DeadlineMs + C.EX_GRACE_SECONDS * 1000 ? 'inprogress' : 'submitted';
      else if (sit && sit.StartedMs == null && sit.GrantUntilMs != null && now <= sit.GrantUntilMs) status = 'open';
      else if (hasQs && openAnytime(st, e)) status = 'open';
      else if (!hasQs) status = now < start ? 'upcoming' : 'oral';
      else if (now < start) status = 'upcoming';
      else if (now <= K.beginBy(e)) status = 'open';
      else status = 'missed';
      const out = { Kind: K.kind(e), ExamID: String(e.ExamID).trim(), Title: String(e.Title), Subject: String(e.Subject || 'General'), Start: K.fmt(start), Minutes: num(e.Minutes),
        Instructions: String(e.Instructions || ''), Questions: qs.length, Marks: t.all, PassMark: K.pass(e), HasOral: t.oral > 0, OralMarks: t.oral,
        OralSlot: or ? String(or.slot || '') : '', Status: status,
        StartsInSec: Math.max(0, Math.round((start - now) / 1000)), RemainingSec: sit && sit.StartedMs != null && status === 'inprogress' ? Math.max(0, Math.round((sit.DeadlineMs - now) / 1000)) : 0,
        LateSec: Math.max(0, Math.round((K.beginBy(e) - now) / 1000)), Window: K.windowHours(e), OpenUntil: K.fmtS(K.beginBy(e)) };
      if (sit && sit.StartedMs == null && sit.GrantUntilMs != null && now <= sit.GrantUntilMs) {
        out.Granted = true; out.LateSec = Math.max(0, Math.round((sit.GrantUntilMs - now) / 1000)); out.Minutes = Math.max(5, num(sit.GrantMinutes) || num(e.Minutes));
      }
      if (status === 'open' && !out.Granted && hasQs && openAnytime(st, e)) {
        out.Anytime = true; out.LateSec = Math.max(0, Math.round((C.at(C.EX_OPEN_UNTIL) - now) / 1000)); out.OpenUntilText = C.EX_OPEN_UNTIL_TEXT;
      }
      out.Instant = instant(e);
      out.Camera = K.camera(e);
      out.Resit = resitInfo(e, sit, status, resits.find((r) => key(r.exam_id) === key(e.ExamID)));
      if (status === 'published') {
        const c = K.compute(e, qs, sit, orow);
        out.Result = c.complete ? { percent: c.percent, grade: c.grade, remark: C.EX_REMARK[c.grade], passed: c.passed, score: c.score, outOf: c.outOf, absent: c.absent } : { pending: true };
      }
      exams.push(out);
    }
    exams.sort((x, y) => (x.Start < y.Start ? 1 : -1));
    const done = exams.filter((x) => x.Result && !x.Result.pending && !x.Result.absent);
    const avg = done.length ? Math.round(done.reduce((s, x) => s + x.Result.percent, 0) / done.length) : null;
    return { ok: true, term: K.schoolTerm(), student: { name: st.Name, level: st.Level }, exams, average: avg, averageGrade: avg == null ? '' : K.grade(avg),
      blocked: C.EX_BLOCK_OVERDUE && payStatus(st) === 'Overdue', examsFrom: C.EX_EXAMS_FROM, examsFromText: K.nice(C.EX_EXAMS_FROM) };
  });
}

/* ex_device_: one device at a time. Returns normally or throws the refusal; stamps device and last-seen. */
async function device(d, sit, p, now, claim) {
  const dev = String(p.device || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  if (!dev) return sit;
  const cur = String(sit.Device || '').trim(), seen = sit.SeenMs || 0;
  if (cur && cur !== dev) {
    if (now - seen < C.EX_DEVICE_IDLE_SECONDS * 1000) fail('This exam is open on another device. Close it there, wait two minutes, then try again.');
    if (!claim) fail('This exam was opened on another device.');
  }
  await d.query('update exam_sittings set device = $3, seen = $4 where exam_id = $1 and student_id = $2', [sit.ExamID, sit.StudentID, dev, secs(now)]);
  return Object.assign({}, sit, { Device: dev, SeenMs: Math.floor(now / 1000) * 1000 });
}

async function start(db, st, p) {
  return inTx(db, async (d) => {
    const e = await studentExam(d, st, p.examId);
    if (K.state(e) !== 'Live') fail('This exam is closed.');
    if (Date.now() > STOP()) fail('Exams closed on ' + K.nice(C.EX_HARD_STOP.slice(0, 10)) + '.');
    const day = K.fmt(K.start(e)).slice(0, 10);
    if ((K.kind(e) === 'Exam' && day < C.EX_EXAMS_FROM) || (K.kind(e) === 'Exam' && todayLagos() < C.EX_EXAMS_FROM)) fail('The exams begin on ' + K.nice(C.EX_EXAMS_FROM) + '.');
    if (C.EX_BLOCK_OVERDUE && payStatus(st) === 'Overdue') fail('Please pay your fees before you sit exams.');
    const qs = await getQs(d, e.ExamID);
    if (!qs.length) fail('This exam has no written paper. Your teacher will tell you about the oral part.');
    const sid = String(st.StudentID).trim();
    await d.query('select pg_advisory_xact_lock(hashtext($1))', ['sit:' + key(e.ExamID) + ':' + key(sid)]);
    let sit = await getSit(d, e.ExamID, sid, true);
    const now = Date.now(), begin = K.start(e), end = K.end(e), mins = K.mins(e), stop = STOP();
    if (sit && sit.Submitted) {
      if (sit.AutoSubmit && openAnytime(st, e)) {
        await d.query('update exam_sittings set submitted_at = null, deadline_at = $3::timestamptz, strikes = 0, auto_submit = false, device = \'\', written_marked = case when written_marked then false else written_marked end, updated_at = now() where exam_id = $1 and student_id = $2',
          [sit.ExamID, sit.StudentID, secs(Math.min(now + mins * 60000, stop))]);
        sit = await getSit(d, e.ExamID, sid, true);
      } else fail('You have already submitted this exam.');
    }
    if (sit && sit.StartedMs == null && sit.GrantUntilMs != null) {
      if (now > sit.GrantUntilMs) fail('Your teacher’s permission to sit this exam has run out. Please speak to your teacher.');
      const gm = Math.max(5, num(sit.GrantMinutes) || num(e.Minutes));
      await d.query('update exam_sittings set started_at = $3::timestamptz, deadline_at = $4::timestamptz, updated_at = now() where exam_id = $1 and student_id = $2', [sit.ExamID, sit.StudentID, secs(now), secs(Math.min(now + gm * 60000, stop))]);
      sit = await getSit(d, e.ExamID, sid, true);
    } else if ((!sit || sit.StartedMs == null) && openAnytime(st, e)) {
      const openEnd = Math.min(now + mins * 60000, stop);
      await d.query(`insert into exam_sittings (exam_id, student_id, started_at, deadline_at, answers) values ($1,$2,$3::timestamptz,$4::timestamptz,'{}'::jsonb)
        on conflict (exam_id, student_id) do update set started_at = $3::timestamptz, deadline_at = $4::timestamptz, updated_at = now()`, [String(e.ExamID).trim(), sit ? sit.StudentID : sid, secs(now), secs(openEnd)]);
      sit = await getSit(d, e.ExamID, sid, true);
    } else if (!sit) {
      if (now < begin) fail('This exam has not started yet.');
      if (now > K.beginBy(e)) fail('The time to begin this exam has passed. Please speak to your teacher.');
      await d.query(`insert into exam_sittings (exam_id, student_id, started_at, deadline_at, answers) values ($1,$2,$3::timestamptz,$4::timestamptz,'{}'::jsonb)`,
        [String(e.ExamID).trim(), sid, secs(now), secs(Math.min(stop, K.windowHours(e) > 0 ? now + mins * 60000 : end))]);
      sit = await getSit(d, e.ExamID, sid, true);
    } else if (now > sit.DeadlineMs + C.EX_GRACE_SECONDS * 1000) {
      await finalize(d, e, qs, sit, true);                          // the closing is kept even though the student is told no
      return { ok: false, error: 'The time for this exam has ended. Your answers were submitted automatically.' };
    }
    sit = await device(d, sit, p, now, true);
    const dq = K.drawn(e, qs, sid), noShuffle = String(e.Shuffle).toUpperCase() === 'FALSE';
    const rnd = K.rng(key(sid) + '|' + key(e.ExamID)), order = noShuffle ? dq : K.shuffle(dq, rnd);
    const questions = order.map((q) => {
      const written = K.isWritten(q), opts = written ? [] : (noShuffle ? K.options(q) : K.shuffle(K.options(q), rnd));
      return { id: K.qid(q), type: written ? 'written' : 'mcq', question: String(q.Question).trim(), marks: K.marks(q), penalty: written ? 0 : K.penalty(q), options: opts };
    });
    return { ok: true, exam: { ExamID: String(e.ExamID).trim(), Title: String(e.Title), Instructions: String(e.Instructions || ''), Minutes: num(e.Minutes), Marks: K.totals(e, dq).all, Instant: instant(e), Camera: K.camera(e) },
      questions, answers: sit.Answers, remainingSec: Math.max(0, Math.round((sit.DeadlineMs - now) / 1000)), maxChars: C.EX_MAX_WRITTEN_CHARS, strikes: num(sit.Strikes), maxStrikes: C.EX_MAX_STRIKES };
  });
}

function cleanAnswers(qs, raw) {
  const out = {}, src = raw && typeof raw === 'object' ? raw : {};
  qs.forEach((q) => {
    const id = K.qid(q), v = src[id];
    if (v == null || v === '') return;
    if (K.isWritten(q)) { const t = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').slice(0, C.EX_MAX_WRITTEN_CHARS); if (t.trim()) out[id] = t; }
    else { const k = key(v).slice(0, 1); if (K.options(q).some((o) => o.k === k)) out[id] = k; }
  });
  return out;
}

async function saveIn(d, st, p, finish) {
  const e = await studentExam(d, st, p.examId), qs = await getQs(d, e.ExamID);
  let sit = await getSit(d, e.ExamID, st.StudentID, true);
  if (!sit || sit.StartedMs == null) fail('Start the exam first.');
  if (sit.Submitted) return { ok: true, submitted: true, remainingSec: 0, instant: instant(e) };
  const now = Date.now(), deadline = sit.DeadlineMs, late = now > deadline + C.EX_GRACE_SECONDS * 1000;
  if (!late && !finish) sit = await device(d, sit, p, now, false);
  if (!late) {
    const ans = cleanAnswers(K.drawn(e, qs, String(st.StudentID).trim()), p.answers);
    await d.query('update exam_sittings set answers = $3::jsonb, updated_at = now() where exam_id = $1 and student_id = $2', [sit.ExamID, sit.StudentID, JSON.stringify(ans)]);
    sit = Object.assign({}, sit, { Answers: ans });
  }
  if (finish || late) {
    await d.query('update exam_sittings set mcq_score = $3, submitted_at = $4::timestamptz, updated_at = now() where exam_id = $1 and student_id = $2',
      [sit.ExamID, sit.StudentID, K.mcqScore(qs, sit.Answers), late ? new Date(deadline).toISOString() : secs(now)]);
    return { ok: true, submitted: true, late, remainingSec: 0, instant: instant(e) };
  }
  return { ok: true, submitted: false, remainingSec: Math.max(0, Math.round((deadline - now) / 1000)) };
}
const save = (db, st, p, finish) => inTx(db, (d) => saveIn(d, st, p, finish));

async function flag(db, st, p) {
  return inTx(db, async (d) => {
    const e = await studentExam(d, st, p.examId), sit = await getSit(d, e.ExamID, st.StudentID, true);
    if (!sit || sit.StartedMs == null) return { ok: true, strikes: 0, left: C.EX_MAX_STRIKES, submitted: false };
    if (sit.Submitted) return { ok: true, strikes: num(sit.Strikes), left: 0, submitted: true };
    const kind = String(p.kind || '').slice(0, 12), counts = { tab: 1, app: 1, fullscreen: 1, camera: 1 }, logged = { copy: 1, paste: 1, cut: 1, menu: 1, reload: 1 };
    if (!counts[kind] && !logged[kind]) return { ok: false, error: 'Unknown flag.' };
    const now = Date.now();
    if (now > sit.DeadlineMs + C.EX_GRACE_SECONDS * 1000) return { ok: true, strikes: num(sit.Strikes), left: 0, submitted: false };
    let strikes = num(sit.Strikes), log = jsonOr(sit.FlagLog, []);
    if (!Array.isArray(log)) log = [];
    if (counts[kind]) strikes++;
    log.push({ t: K.fmtS(now).slice(-8), k: kind, s: strikes });
    if (log.length > 40) log = log.slice(-40);
    await d.query('update exam_sittings set strikes = $3, flag_log = $4, updated_at = now() where exam_id = $1 and student_id = $2', [sit.ExamID, sit.StudentID, strikes, JSON.stringify(log)]);
    if (counts[kind] && strikes >= C.EX_MAX_STRIKES) {
      await d.query('update exam_sittings set auto_submit = true where exam_id = $1 and student_id = $2', [sit.ExamID, sit.StudentID]);
      await saveIn(d, st, { examId: p.examId, answers: p.answers, device: p.device }, true);
      return { ok: true, strikes, left: 0, submitted: true, auto: true };
    }
    return { ok: true, strikes, left: Math.max(0, C.EX_MAX_STRIKES - strikes), submitted: false };
  });
}

async function snap(db, st, p) {
  const e = await studentExam(db, st, p.examId);
  if (!K.camera(e)) return { ok: true, saved: false };
  const sit = await getSit(db, e.ExamID, st.StudentID);
  if (!sit || sit.StartedMs == null || sit.Submitted) return { ok: true, saved: false };
  const img = String(p.img || '');
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(img) || img.length > 14000) return { ok: false, error: 'Bad photo.' };
  const sid = String(st.StudentID).trim(), eid = String(e.ExamID).trim();
  if (Number((await db.query('select count(*)::int as n from exam_snaps where exam_id = $1 and upper(student_id) = upper($2)', [eid, sid]))[0].n) >= 40) return { ok: true, saved: false };
  await db.query('insert into exam_snaps (exam_id, student_id, at, img) values ($1,$2,$3::timestamptz,$4)', [eid, sid, secs(Date.now()), img]);
  return { ok: true, saved: true };
}

async function resit(db, st, p) {
  return inTx(db, async (d) => {
    const e = await studentExam(d, st, p.examId), sid = key(st.StudentID);
    const reason = String(p.reason || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, C.EX_RESIT_MAX_CHARS);
    if (reason.length < 5) fail('Please say briefly why you need a resit.');
    const sit = await getSit(d, e.ExamID, sid, true), now = Date.now();
    const auto = !!sit && sit.AutoSubmit, submitted = !!sit && sit.Submitted;
    const missed = !sit || sit.StartedMs == null ? (now > K.beginBy(e) && !(sit && sit.GrantUntilMs != null && now <= sit.GrantUntilMs)) : false;
    if (K.state(e) !== 'Live') fail('Results are already published, so a resit can no longer be requested.');
    if (!(missed || (submitted && auto))) fail('A resit can be requested only after you miss an exam or are submitted automatically.');
    if ((await d.query('select 1 from exam_resits where exam_id = $1 and upper(student_id) = upper($2)', [e.ExamID, sid])).length) fail('You have already asked for a resit for this exam.');
    await d.query("insert into exam_resits (exam_id, student_id, reason, requested_at, status) values ($1,$2,$3,$4::timestamptz,'Pending')", [String(e.ExamID).trim(), String(st.StudentID).trim(), reason, secs(now)]);
    return { ok: true, message: 'Your request has been sent. The school will reply here.' };
  });
}

async function result(db, st, p, canWrite) {
  const e = await studentExam(db, st, p.examId), sid = String(st.StudentID).trim();
  const allQs = await getQs(db, e.ExamID), qs = K.drawn(e, allQs, sid);
  let sit = await getSit(db, e.ExamID, sid);
  const published = K.state(e) === 'Published';
  if (!published) {
    if (!instant(e) || !sit || sit.StartedMs == null) return { ok: false, error: 'Results are not out yet.' };
    sit = await ensureFinal(db, e, qs, sit, canWrite);
    if (!sit.Submitted) return { ok: false, error: 'Submit the exam first.' };
  }
  const o = (await db.query('select * from exam_oral where exam_id = $1 and upper(student_id) = upper($2)', [e.ExamID, sid]))[0], orow = o ? { StudentID: o.student_id, Score: o.score } : null;
  const showKey = published || Date.now() > K.end(e) + C.EX_GRACE_SECONDS * 1000;
  const c = K.compute(e, qs, sit, orow);
  if (!c.complete) return { ok: true, pending: true, title: String(e.Title) };
  const answers = (sit && sit.Answers) || {}, wScores = (sit && sit.WrittenScores) || {};
  const review = (c.absent || !showKey) ? [] : qs.map((q) => {
    const id = K.qid(q), written = K.isWritten(q), yours = answers[id] == null ? '' : String(answers[id]);
    const r = { id, type: written ? 'written' : 'mcq', question: String(q.Question).trim(), marks: K.marks(q), yours, explanation: String(q.Explanation || '') };
    if (written) { r.score = Math.min(K.marks(q), Math.max(0, num(wScores[id]))); r.modelAnswer = String(q.ModelAnswer || ''); }
    else { r.options = K.options(q); r.correct = key(q.Correct); r.ok = key(yours).slice(0, 1) === key(q.Correct); r.got = r.ok ? K.marks(q) : (yours === '' ? 0 : -K.penalty(q) * K.marks(q)); r.penalty = K.penalty(q); }
    return r;
  });
  return { ok: true, title: String(e.Title), subject: String(e.Subject || ''), date: K.fmt(K.start(e)).slice(0, 10), student: String(st.Name), level: String(st.Level),
    percent: c.percent, grade: c.grade, remark: C.EX_REMARK[c.grade], passed: c.passed, passMark: K.pass(e), score: c.score, outOf: c.outOf, absent: c.absent,
    parts: { mcq: { score: c.mcq, outOf: c.totals.mcq }, written: { score: c.written, outOf: c.totals.written }, oral: { score: c.oral, outOf: c.totals.oral } },
    instant: !published, answersLater: !showKey, comment: String(sit && sit.Comment || ''), oralComment: String(o && o.comment || ''), oralSlot: String(o && o.slot || ''), review };
}

module.exports = { examOf, qOf, sitOf, ensureFinal, list, start, save, flag, snap, resit, result, classLocked, feeLockRefuse, payStatus, UserError };
