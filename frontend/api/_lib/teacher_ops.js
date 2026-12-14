'use strict';
// Ports of the teacher actions in Exams.gs: exam, detail, sitting (read) and save, state, delete, mark, oral (write).
// Every rule and message is copied from the Apps Script function of the same name.
const K = require('./core'), C = require('./config'), T = require('./teacher');
const key = K.key, num = K.num;

class UserError extends Error { constructor(m) { super(m); this.user = true; } }
const fail = (m) => { throw new UserError(m); };
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, n || 500);
const ms = (v) => (v == null ? null : new Date(v).getTime());
const inTx = (db, fn) => (db.tx ? db.tx(fn) : fn(db));

const examOf = (r) => ({ ExamID: r.exam_id, Title: r.title, Subject: r.subject, Level: r.level, StartMs: ms(r.start_at), Minutes: r.minutes, PassMark: r.pass_mark, OralMarks: r.oral_marks,
  Instructions: r.instructions, Shuffle: r.shuffle, State: r.state, CreatedBy: r.created_by, Kind: r.kind, Term: r.term, Instant: r.instant,
  Window: r.window_hours == null ? '' : r.window_hours, Camera: r.camera == null ? '' : r.camera ? 'TRUE' : 'FALSE', Draw: r.draw });
const qOf = (r, i) => ({ ExamID: r.exam_id, QID: r.qid, _row: i + 2, Type: r.type, Question: r.question, A: r.option_a, B: r.option_b, C: r.option_c, D: r.option_d, Correct: r.correct, Marks: r.marks,
  Explanation: r.explanation, ModelAnswer: r.model_answer, Penalty: r.penalty });
const sitOf = (r) => ({ ExamID: r.exam_id, StudentID: r.student_id, StartedMs: ms(r.started_at), DeadlineMs: ms(r.deadline_at), Submitted: r.submitted_at != null, Answers: r.answers || {}, McqScore: r.mcq_score,
  WrittenScores: r.written_scores || {}, WrittenMarked: !!r.written_marked, Comment: r.comment, GrantUntil: r.grant_until, Strikes: r.strikes, FlagLog: r.flag_log, AutoSubmit: !!r.auto_submit });
const jsonOr = (s, d) => { try { const v = JSON.parse(String(s || '')); return v && typeof v === 'object' ? v : d; } catch (e) { return d; } };
const validQ = (q) => String(q.Question || '').trim() && (K.isWritten(q) || K.options(q).length >= 2);

async function getExam(db, id, forUpdate) { const r = (await db.query('select * from exams where upper(exam_id) = upper($1)' + (forUpdate ? ' for update' : ''), [String(id == null ? '' : id).trim()]))[0]; return r ? examOf(r) : null; }
async function getQs(db, id) { return (await db.query('select * from exam_questions where exam_id = $1 order by qid', [id])).map(qOf); }
async function studentsOf(db, me, e) {
  const all = (await db.query('select * from students order by student_id')).map((r) => ({ StudentID: r.student_id, Name: r.name, Level: r.level, Teacher: r.teacher, Active: r.active ? 'TRUE' : 'FALSE' }))
    .filter((r) => r.StudentID && key(r.Active) !== 'FALSE' && K.matches(e.Level, [key(r.Level), key(r.StudentID)]));
  const wide = T.canEdit(me, e);
  return all.filter((r) => wide || T.tchOwns(me, r));
}
async function examFor(db, me, id) {
  const e = await getExam(db, id);
  if (!e) fail('That exam was not found.');
  if (!T.canEdit(me, e) && !(await studentsOf(db, me, e)).length) fail('That exam is not yours.');
  return e;
}
const isLocked = async (db, id) => (await db.query('select 1 from exam_sittings where exam_id = $1 limit 1', [id])).length > 0 ||
  (await db.query('select 1 from exam_oral where exam_id = $1 and score is not null limit 1', [id])).length > 0;

/* Close every sitting of this exam whose deadline has passed without a submit (ex_sweep_). */
async function sweep(db, e, qs) {
  const now = Date.now(), rows = await db.query('select * from exam_sittings where exam_id = $1 and started_at is not null and submitted_at is null', [e.ExamID]);
  for (const r of rows) {
    const s = sitOf(r);
    if (now > (s.DeadlineMs == null ? NaN : s.DeadlineMs) + C.EX_GRACE_SECONDS * 1000) {
      await db.query('update exam_sittings set mcq_score = $3, submitted_at = coalesce(deadline_at, now()), updated_at = now() where exam_id = $1 and student_id = $2', [r.exam_id, r.student_id, K.mcqScore(qs, s.Answers)]);
    }
  }
}

async function exam(db, me, p) {
  const e = await examFor(db, me, p.examId);
  if (!T.canEdit(me, e)) fail('Only the teacher who made this exam can open it for editing.');
  const qs = (await getQs(db, e.ExamID)).filter((q) => String(q.Question || '').trim());
  const locked = await isLocked(db, e.ExamID), start = K.start(e);
  return { ok: true, locked, exam: { ExamID: String(e.ExamID).trim(), Title: String(e.Title), Subject: String(e.Subject || ''), Level: String(e.Level || ''), Start: isNaN(start) ? '' : K.fmt(start),
    Minutes: num(e.Minutes), PassMark: K.pass(e), OralMarks: Math.round(num(e.OralMarks)), Instructions: String(e.Instructions || ''), Shuffle: String(e.Shuffle).toUpperCase() !== 'FALSE', State: K.state(e), Kind: K.kind(e), Term: String(e.Term || ''),
    Instant: String(e.Instant).trim().toUpperCase() === 'TRUE', Window: K.windowHours(e), Camera: K.camera(e), Draw: K.draw(e) },
  questions: qs.map((q) => ({ type: K.isWritten(q) ? 'written' : 'mcq', question: String(q.Question), A: String(q.A || ''), B: String(q.B || ''), C: String(q.C || ''), D: String(q.D || ''),
    correct: key(q.Correct), marks: K.marks(q), explanation: String(q.Explanation || ''), modelAnswer: String(q.ModelAnswer || ''), penalty: K.penalty(q) })) };
}

async function detail(db, me, p) {
  const e = await examFor(db, me, p.examId), qs = (await getQs(db, e.ExamID)).filter(validQ);
  await inTx(db, (d) => sweep(d, e, qs));
  const t = K.totals(e, qs), now = Date.now();
  const sits = (await db.query('select * from exam_sittings where exam_id = $1', [e.ExamID])).map(sitOf);
  const orals = await db.query('select * from exam_oral where exam_id = $1', [e.ExamID]);
  const rows = (await studentsOf(db, me, e)).map((s) => {
    const sit = sits.find((r) => key(r.StudentID) === key(s.StudentID)) || null, or = orals.find((r) => key(r.student_id) === key(s.StudentID));
    const orow = or ? { StudentID: or.student_id, Score: or.score } : null, c = K.compute(e, qs, sit, orow);
    const status = c.submitted ? (t.written > 0 && !sit.WrittenMarked ? 'To mark' : 'Marked') : sit && sit.StartedMs != null ? 'Writing' : sit && sit.GrantUntil ? 'Resit allowed' : qs.length ? (now > K.end(e) ? 'Absent' : 'Not yet') : 'Oral only';
    return { StudentID: String(s.StudentID).trim(), Name: String(s.Name || ''), Level: String(s.Level || ''), Status: status, Mcq: c.mcq, Written: c.written, Oral: c.oral,
      OralSlot: or ? String(or.slot || '') : '', OralScored: c.oralDone, OralComment: or ? String(or.comment || '') : '', Percent: c.percent, Grade: c.grade, Complete: c.complete, Submitted: c.submitted,
      Started: sit && sit.StartedMs != null ? K.fmtS(sit.StartedMs) : '', Strikes: sit ? num(sit.Strikes) : 0, Auto: !!sit && sit.AutoSubmit, Flags: sit ? jsonOr(sit.FlagLog, []) : [], Comment: sit ? String(sit.Comment || '') : '' };
  });
  rows.sort((a, b) => (a.Name < b.Name ? -1 : 1));
  const start = K.start(e);
  return { ok: true, exam: { ExamID: String(e.ExamID).trim(), Title: String(e.Title), Subject: String(e.Subject || ''), Level: String(e.Level || ''), Start: isNaN(start) ? '' : K.fmt(start), Minutes: num(e.Minutes),
    State: K.state(e), PassMark: K.pass(e), CanEdit: T.canEdit(me, e), Ended: now > K.end(e) + C.EX_GRACE_SECONDS * 1000 }, totals: t, students: rows,
  written: qs.filter(K.isWritten).map((q) => ({ id: K.qid(q), question: String(q.Question).trim(), marks: K.marks(q) })) };
}

async function sitting(db, me, p) {
  const e = await examFor(db, me, p.examId), qs = (await getQs(db, e.ExamID)).filter(validQ);
  const s = (await studentsOf(db, me, e)).find((r) => key(r.StudentID) === key(p.studentId));
  if (!s) fail('That student is not yours.');
  const row = (await db.query('select * from exam_sittings where exam_id = $1 and upper(student_id) = upper($2)', [e.ExamID, s.StudentID]))[0], sit = row ? sitOf(row) : null;
  if (!sit || !sit.Submitted) fail('This student has not submitted yet.');
  const answers = sit.Answers, scores = sit.WrittenScores;
  return { ok: true, student: { StudentID: String(s.StudentID).trim(), Name: String(s.Name || '') }, comment: String(sit.Comment || ''), marked: sit.WrittenMarked,
    questions: qs.map((q) => {
      const id = K.qid(q), written = K.isWritten(q), yours = answers[id] == null ? '' : String(answers[id]);
      const r = { id, type: written ? 'written' : 'mcq', question: String(q.Question).trim(), marks: K.marks(q), yours };
      if (written) { r.modelAnswer = String(q.ModelAnswer || ''); r.score = scores[id] == null ? '' : scores[id]; }
      else { r.options = K.options(q); r.correct = key(q.Correct); r.ok = key(yours).slice(0, 1) === key(q.Correct); }
      return r;
    }) };
}

async function mark(db, me, p) {
  const e = await examFor(db, me, p.examId), qs = (await getQs(db, e.ExamID)).filter(validQ);
  const s = (await studentsOf(db, me, e)).find((r) => key(r.StudentID) === key(p.studentId));
  if (!s) fail('That student is not yours.');
  const row = (await db.query('select * from exam_sittings where exam_id = $1 and upper(student_id) = upper($2)', [e.ExamID, s.StudentID]))[0], sit = row ? sitOf(row) : null;
  if (!sit || !sit.Submitted) fail('This student has not submitted yet.');
  const raw = p.scores && typeof p.scores === 'object' ? p.scores : {}, out = {};
  qs.filter(K.isWritten).forEach((q) => {
    const id = K.qid(q), v = raw[id];
    if (v === '' || v == null) fail('Give a mark for every written question (0 if it is wrong).');
    const n = Number(v);
    if (!isFinite(n) || n < 0 || n > K.marks(q)) fail('A mark must be between 0 and ' + K.marks(q) + ' for that question.');
    out[id] = Math.round(n * 2) / 2;
  });
  await db.query('update exam_sittings set written_scores = $3::jsonb, written_marked = true, comment = $4, marked_by = $5, updated_at = now() where exam_id = $1 and student_id = $2',
    [row.exam_id, row.student_id, JSON.stringify(out), str(p.comment, 600), String(me.TeacherID).trim()]);
  return { ok: true };
}

async function oral(db, me, p) {
  const e = await examFor(db, me, p.examId), t = K.totals(e, (await getQs(db, e.ExamID)).filter(validQ));
  if (t.oral <= 0) fail('This exam has no oral part.');
  const s = (await studentsOf(db, me, e)).find((r) => key(r.StudentID) === key(p.studentId));
  if (!s) fail('That student is not yours.');
  const slot = str(p.slot, 80), comment = str(p.comment, 600), raw = p.score;
  let score = null;
  if (raw !== '' && raw != null) {
    const n = Number(raw);
    if (!isFinite(n) || n < 0 || n > t.oral) fail('The oral mark must be between 0 and ' + t.oral + '.');
    score = Math.round(n * 2) / 2;
  }
  await db.query(`insert into exam_oral (exam_id, student_id, slot, score, comment, marked_by) values ($1,$2,$3,$4,$5,$6)
    on conflict (exam_id, student_id) do update set slot = $3, score = $4, comment = $5, marked_by = $6`, [String(e.ExamID).trim(), String(s.StudentID).trim(), slot, score, comment, String(me.TeacherID).trim()]);
  return { ok: true };
}

async function state(db, me, p) {
  return inTx(db, async (d) => {
    const e = await getExam(d, p.examId, true);
    if (!e) fail('That exam was not found.');
    if (!T.canEdit(me, e)) fail('Only the teacher who made this exam can change it.');
    const to = String(p.state || ''), cur = K.state(e), now = Date.now();
    const qs = (await getQs(d, e.ExamID)).filter(validQ), tot = K.totals(e, qs);
    const set = (v) => d.query('update exams set state = $2 where exam_id = $1', [e.ExamID, v]);
    if (to === 'Live') {
      if (cur === 'Published') fail('Results are already published.');
      if (!qs.length && tot.oral === 0) fail('Add questions or oral marks first.');
      const open = C.EX_OPEN_LEVELS.length && now < C.at(C.EX_OPEN_UNTIL) && String(e.Level || '').split(/[,;|]/).some((l) => C.EX_OPEN_LEVELS.indexOf(K.levelKey(l)) >= 0);
      if (cur === 'Draft' && now >= K.start(e) && !open) fail('The start time has already passed. Change the start time to a future time first.');
      await set('Live');
    } else if (to === 'Draft') {
      if ((await d.query('select 1 from exam_sittings where exam_id = $1 limit 1', [e.ExamID])).length) fail('Students have already started this exam, so it cannot go back to draft.');
      await set('Draft');
    } else if (to === 'Published') {
      if (cur === 'Draft') fail('Make the exam live before publishing results.');
      if (qs.length && now < K.end(e) + C.EX_GRACE_SECONDS * 1000) fail('The exam is still running. Publish results after it has ended.');
      await sweep(d, e, qs);
      await set('Published');
    } else fail('Unknown state.');
    return { ok: true };
  });
}

async function del(db, me, p) {
  return inTx(db, async (d) => {
    const e = await getExam(d, p.examId, true);
    if (!e) fail('That exam was not found.');
    if (!T.canEdit(me, e)) fail('Only the teacher who made this exam can delete it.');
    if (K.state(e) !== 'Draft') fail('Only a draft exam can be deleted.');
    await d.query('delete from exams where exam_id = $1', [e.ExamID]);      // its questions go with it
    return { ok: true };
  });
}

async function save(db, me, p) {
  return inTx(db, async (d) => {
    const dd = p.exam || {}, id = str(dd.ExamID, 20).toUpperCase();
    await d.query('select pg_advisory_xact_lock(7001)');
    const e = id ? await getExam(d, id, true) : null;
    if (id && !e) fail('That exam was not found.');
    if (e && !T.canEdit(me, e)) fail('Only the teacher who made this exam can change it.');
    const locked = !!e && await isLocked(d, e.ExamID);

    const title = str(dd.Title, 120), subject = str(dd.Subject, 60), level = str(dd.Level, 120);
    const start = str(dd.Start, 16), minutes = Math.round(num(dd.Minutes)), pass = Math.round(num(dd.PassMark)) || C.EX_DEFAULT_PASS;
    const oralMarks = Math.max(0, Math.min(100, Math.round(num(dd.OralMarks))));
    const kindRaw = String(dd.Kind || '').trim().toUpperCase(), kind = kindRaw === 'CA1' ? 'CA1' : kindRaw === 'CA2' ? 'CA2' : kindRaw === 'EXAM' ? 'Exam' : '';
    if (kindRaw && !kind) fail('Choose CA 1, CA 2 or Exam.');
    const term = str(dd.Term, 40) || (kind ? K.schoolTerm().Key : '');
    if (kind === 'Exam' && (!e || locked === false) && start.slice(0, 10) < C.EX_EXAMS_FROM) fail('The exams begin on ' + K.nice(C.EX_EXAMS_FROM) + '. Choose that day or later.');
    if (!title) fail('Give the exam a title.');
    if (!level) fail('Choose the level (or levels) that sit this exam.');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start) || isNaN(C.at(start))) fail('Choose the start date and time.');
    if (minutes < 5 || minutes > 300) fail('The exam length must be between 5 and 300 minutes.');
    if (pass < 1 || pass > 100) fail('The pass mark must be between 1 and 100.');

    const draw = Math.max(0, Math.min(500, Math.floor(num(dd.Draw))));
    const questions = [];
    if (!locked) {
      const raw = Array.isArray(p.questions) ? p.questions : [];
      if (raw.length > C.EX_MAX_QUESTIONS) fail('An exam can have at most ' + C.EX_MAX_QUESTIONS + ' questions.');
      raw.forEach((q, i) => {
        const n = i + 1, type = String(q.type).toLowerCase() === 'written' ? 'Written' : 'MCQ', text = str(q.question, 1500);
        if (!text) fail('Question ' + n + ' is empty.');
        const marks = Math.round(num(q.marks)) || 1;
        if (marks < 1 || marks > 100) fail('Question ' + n + ': marks must be between 1 and 100.');
        const o = { type, question: text, marks, explanation: str(q.explanation, 600), modelAnswer: str(q.modelAnswer, 1500), A: '', B: '', C: '', D: '', correct: '', penalty: 0 };
        if (type === 'MCQ') {
          ['A', 'B', 'C', 'D'].forEach((k) => { o[k] = str(q[k], 300); });
          const filled = ['A', 'B', 'C', 'D'].filter((k) => o[k] !== '');
          if (filled.length < 2) fail('Question ' + n + ' needs at least two options.');
          o.penalty = Math.max(0, Math.min(1, Math.round(num(q.penalty) * 100) / 100));
          o.correct = key(q.correct).slice(0, 1);
          if (filled.indexOf(o.correct) < 0) fail('Question ' + n + ': choose which option is correct.');
        }
        questions.push(o);
      });
      if (!questions.length && oralMarks === 0) fail('Add at least one question, or give the exam oral marks.');
    } else {
      if (dd.Level != null && key(dd.Level) !== key(e.Level)) fail('Students have already started this exam, so its level cannot change.');
      if (key(dd.Start) !== key(K.fmt(K.start(e))) || minutes !== num(e.Minutes) || oralMarks !== Math.round(num(e.OralMarks))) fail('Students have already started this exam, so its time, length and oral marks are fixed now.');
    }

    const win = dd.Window == null || dd.Window === '' ? C.EX_DEFAULT_WINDOW_HOURS : Math.max(0, Math.min(168, Math.round(Number(dd.Window)) || 0));
    const startAt = start + ':00+01:00', instant = !!dd.Instant, camera = !!dd.Camera;
    let examId;
    if (e) {
      examId = String(e.ExamID).trim();
      await d.query('update exams set title=$2, subject=$3, pass_mark=$4, instructions=$5, kind=$6, term=$7, instant=$8, window_hours=$9, camera=$10 where exam_id=$1',
        [examId, title, subject, pass, str(dd.Instructions, 1500), kind, term, instant, win, camera]);
      if (!locked) await d.query('update exams set level=$2, start_at=$3::timestamptz, minutes=$4, oral_marks=$5, shuffle=$6, draw=$7 where exam_id=$1', [examId, level, startAt, minutes, oralMarks, dd.Shuffle !== false, draw]);
    } else {
      let n = 0;
      (await d.query('select exam_id from exams')).forEach((r) => { const m = /^EX-(\d+)$/.exec(String(r.exam_id).trim().toUpperCase()); if (m) n = Math.max(n, Number(m[1])); });
      examId = 'EX-' + ('000' + (n + 1)).slice(-3);
      await d.query(`insert into exams (exam_id,title,subject,level,start_at,minutes,pass_mark,oral_marks,instructions,shuffle,state,created_by,created_at,kind,term,instant,window_hours,camera,draw)
        values ($1,$2,$3,$4,$5::timestamptz,$6,$7,$8,$9,$10,'Draft',$11,now(),$12,$13,$14,$15,$16,$17)`,
      [examId, title, subject, level, startAt, minutes, pass, oralMarks, str(dd.Instructions, 1500), dd.Shuffle !== false, String(me.TeacherID).trim(), kind, term, instant, win, camera, draw]);
    }
    if (!locked) {
      await d.query('delete from exam_questions where exam_id = $1', [examId]);
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        await d.query(`insert into exam_questions (exam_id,qid,type,question,option_a,option_b,option_c,option_d,correct,marks,explanation,model_answer,penalty) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [examId, i + 1, q.type, q.question, q.A, q.B, q.C, q.D, q.correct, q.marks, q.explanation, q.modelAnswer, q.penalty || 0]);
      }
    }
    return { ok: true, examId };
  });
}

/* Port of ex_tSnaps_: the student's profile photo and the camera photos taken during this exam. */
async function snaps(db, me, p) {
  const e = await examFor(db, me, p.examId), sid = key(p.studentId);
  const s = (await studentsOf(db, me, e)).find((r) => key(r.StudentID) === sid);
  if (!s) fail('That student was not found.');
  const ph = (await db.query('select photo from student_photos where upper(btrim(student_id)) = upper($1) limit 1', [sid]))[0];
  const rows = await db.query('select at, img from exam_snaps where exam_id = $1 and upper(btrim(student_id)) = upper($2) order by id', [e.ExamID, sid]);
  return { ok: true, profile: ph ? String(ph.photo || '') : '', snaps: rows.map((r) => ({ At: K.fmtS(new Date(r.at).getTime()), Img: String(r.img || '') })) };
}

module.exports = { snaps, exam, detail, sitting, save, state, delete: del, mark, oral, UserError, examOf, qOf, sitOf, validQ, getQs, sweep, studentsOf, examFor, inTx, str, fail };
