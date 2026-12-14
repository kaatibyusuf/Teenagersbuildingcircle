'use strict';
// Port of ex_tList_ (Exams.gs) with the teacher-side helpers from Teacher.gs. Read-only.
const K = require('./core'), C = require('./config');
const key = K.key;
const tchAdmin = (me) => key(me.Role) === 'ADMIN';
const tchSplit = (cell) => String(cell || '').split(/\s*(?:[,;\/&\n]|\band\b)\s*/i).map((x) => String(x).trim()).filter(Boolean);
const tchOwns = (me, s) => { if (tchAdmin(me)) return true; const mine = [key(me.Name), key(me.TeacherID)]; return tchSplit(s.Teacher).some((p) => mine.indexOf(key(p)) >= 0); };
const canEdit = (me, e) => { const by = key(e.CreatedBy); return tchAdmin(me) || (by !== '' && (by === key(me.TeacherID) || by === key(me.Name))); };   // ID or name, as in the fix-teacher-drafts patch

async function load(db) {
  const [ex, qs, sit, oral, st, gb] = await Promise.all([
    db.query('select * from exams order by exam_id'), db.query('select * from exam_questions order by exam_id, qid'),
    db.query('select * from exam_sittings'), db.query('select * from exam_oral'), db.query('select * from students order by student_id'),
    db.query('select distinct term from gradebook')]);
  const ms = (v) => (v == null ? null : new Date(v).getTime());
  return {
    exams: ex.map((r) => ({ ExamID: r.exam_id, Title: r.title, Subject: r.subject, Level: r.level, StartMs: ms(r.start_at), Minutes: r.minutes, PassMark: r.pass_mark, OralMarks: r.oral_marks, Instructions: r.instructions,
      Shuffle: r.shuffle, State: r.state, CreatedBy: r.created_by, Kind: r.kind, Term: r.term, Instant: r.instant, Window: r.window_hours == null ? '' : r.window_hours, Camera: r.camera == null ? '' : r.camera ? 'TRUE' : 'FALSE', Draw: r.draw })),
    questions: qs.map((r, i) => ({ ExamID: r.exam_id, QID: r.qid, _row: i + 2, Type: r.type, Question: r.question, A: r.option_a, B: r.option_b, C: r.option_c, D: r.option_d, Correct: r.correct, Marks: r.marks, Penalty: r.penalty })),
    sittings: sit.map((r) => ({ ExamID: r.exam_id, StudentID: r.student_id, Submitted: r.submitted_at != null, McqScore: r.mcq_score, WrittenScores: r.written_scores || {}, WrittenMarked: !!r.written_marked })),
    oral: oral.map((r) => ({ ExamID: r.exam_id, StudentID: r.student_id, Score: r.score })),
    students: st.map((r) => ({ StudentID: r.student_id, Name: r.name, Level: r.level, Teacher: r.teacher, Active: r.active ? 'TRUE' : 'FALSE' })),
    gradebookTerms: gb.map((r) => r.term)
  };
}

async function list(db, me) {
  const D = await load(db), now = Date.now();
  const exams = D.exams.filter((e) => e.ExamID && e.Title);
  const allStudents = D.students;
  const mine = allStudents.filter((r) => r.StudentID && key(r.Active) !== 'FALSE' && tchOwns(me, r));
  const levels = {}; (tchAdmin(me) ? allStudents : mine).forEach((r) => { if (String(r.Level || '').trim()) levels[String(r.Level).trim()] = true; });
  const studsOf = (e) => { const wide = canEdit(me, e); return allStudents.filter((r) => r.StudentID && key(r.Active) !== 'FALSE' && K.matches(e.Level, [key(r.Level), key(r.StudentID)])).filter((r) => wide || tchOwns(me, r)); };
  const sitOf = (eid, sid) => D.sittings.find((r) => key(r.ExamID) === key(eid) && key(r.StudentID) === key(sid)) || null;
  const oralOf = (eid, sid) => D.oral.find((r) => key(r.ExamID) === key(eid) && key(r.StudentID) === key(sid)) || null;
  const out = [];
  exams.forEach((e) => {
    const studs = studsOf(e);
    if (!canEdit(me, e) && !studs.length) return;
    const qs = D.questions.filter((q) => key(q.ExamID) === key(e.ExamID) && String(q.Question || '').trim() && (K.isWritten(q) || K.options(q).length >= 2));
    const t = K.totals(e, qs), start = K.start(e);
    let sat = 0, toMark = 0, oralLeft = 0;
    studs.forEach((s) => {
      const sit = sitOf(e.ExamID, s.StudentID), or = oralOf(e.ExamID, s.StudentID), c = K.compute(e, qs, sit, or);
      if (c.submitted) sat++;
      if (t.written > 0 && c.submitted && !(sit && sit.WrittenMarked)) toMark++;
      if (t.oral > 0 && !c.oralDone) oralLeft++;
    });
    out.push({ ExamID: String(e.ExamID).trim(), Title: String(e.Title), Subject: String(e.Subject || ''), Level: String(e.Level || ''), Start: isNaN(start) ? '' : K.fmt(start), Minutes: K.num(e.Minutes),
      Kind: K.kind(e), Term: String(e.Term || ''), State: K.state(e), Questions: qs.length, Marks: t.all, OralMarks: t.oral, Students: studs.length, Sat: sat, ToMark: toMark, OralLeft: oralLeft,
      Camera: K.camera(e), Draw: K.draw(e), CanEdit: canEdit(me, e), Ended: !isNaN(start) && now > K.end(e) + C.EX_GRACE_SECONDS * 1000, Started: !isNaN(start) && now >= start, CreatedBy: String(e.CreatedBy || '') });
  });
  out.sort((x, y) => (x.Start < y.Start ? 1 : -1));
  const seen = {}; exams.forEach((e) => { if (String(e.Term || '').trim()) seen[String(e.Term).trim()] = true; }); D.gradebookTerms.forEach((t) => { if (String(t || '').trim()) seen[String(t).trim()] = true; });
  return { ok: true, teacher: { name: me.Name, admin: tchAdmin(me) }, exams: out, levels: Object.keys(levels).sort(), now: K.fmt(now), terms: Object.keys(seen).sort().reverse(), term: K.schoolTerm(),
    weights: C.EX_WEIGHTS, examsFrom: C.EX_EXAMS_FROM, examsFromText: K.nice(C.EX_EXAMS_FROM), bands: C.BANDS };
}
module.exports = { list, canEdit, tchAdmin, tchOwns };
