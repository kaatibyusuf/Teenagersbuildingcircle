'use strict';
// Ports of the scores book (Exams.gs): ex_gbCompute_, ex_tBook_, ex_tGscore_, ex_tUnits_, ex_tGrant_ and ex_studentReport_.
const K = require('./core'), C = require('./config'), T = require('./teacher'), O = require('./teacher_ops'), S = require('./student_ops');
const key = K.key, num = K.num, fail = O.fail, str = O.str, inTx = O.inTx;
const EX_PARTS = ['CA1', 'CA2', 'Exam'], EX_DEFAULT_UNITS = 2, EX_MAX_UNITS = 6, EX_POINTS = { A: 5, B: 4, C: 3, D: 2, E: 1, F: 0 };
const EX_UNIT_RULES = [[3, ['hadith', 'hadeeth', 'hadis', 'fiqh', 'fiqhi', 'tawheed', 'tawhid', 'tawhead']], [1, ['adhkaar', 'adhkar', 'athkar', 'athkaar', 'azkar', 'azkaar', 'dhikr']], [2, ['sarf', 'sarfu', 'nahw', 'nahu', 'nahwu']]];
const r1 = (n) => Math.round(n * 10) / 10;
const secs = (t) => new Date(Math.floor(t / 1000) * 1000).toISOString();

async function unitsMap(db) {
  const m = {};
  (await db.query('select subject, units from subject_units')).forEach((r) => { const u = Math.round(num(r.units)); if (String(r.subject || '').trim() && u >= 1) m[key(r.subject)] = Math.min(EX_MAX_UNITS, u); });
  return m;
}
function unitOf(map, subject) {
  if (map[key(subject)]) return map[key(subject)];
  const letters = String(subject || '').toLowerCase().replace(/[^a-z]/g, '');
  for (let i = 0; i < EX_UNIT_RULES.length; i++) if (EX_UNIT_RULES[i][1].indexOf(letters) >= 0) return EX_UNIT_RULES[i][0];
  return EX_DEFAULT_UNITS;
}
async function allTerms(db) {
  const seen = {};
  (await db.query('select term from exams')).forEach((e) => { if (String(e.term || '').trim()) seen[String(e.term).trim()] = true; });
  (await db.query('select distinct term from gradebook')).forEach((r) => { if (String(r.term || '').trim()) seen[String(r.term).trim()] = true; });
  return Object.keys(seen).sort().reverse();
}
const studentRow = (r) => ({ StudentID: r.student_id, Name: r.name, Level: r.level, Teacher: r.teacher, Active: r.active ? 'TRUE' : 'FALSE' });

async function gbCompute(db, term, studs, publishedOnly, canWrite) {
  const exams = (await db.query('select * from exams order by exam_id')).map(O.examOf).filter((e) => e.ExamID && K.kind(e) && String(e.Term || '').trim() === term &&
    (publishedOnly ? (K.state(e) === 'Published' || (K.state(e) === 'Live' && String(e.Instant).trim().toUpperCase() === 'TRUE')) : K.state(e) !== 'Draft'));
  const qsBy = {};
  for (const e of exams) qsBy[key(e.ExamID)] = await O.getQs(db, e.ExamID);
  if (!publishedOnly) for (const e of exams) await O.sweep(db, e, qsBy[key(e.ExamID)]);        // finish any sitting whose time has run out
  const sittings = (await db.query('select * from exam_sittings')).map(O.sitOf), oral = await db.query('select * from exam_oral');
  const manual = (await db.query('select * from gradebook')).map((r) => ({ Term: r.term, Subject: r.subject, StudentID: r.student_id, Component: r.component, Score: r.score }));
  const now = Date.now(), unitMap = await unitsMap(db);
  const subjects = {}, subjOf = (e) => String(e.Subject || '').trim() || 'General';
  const studsIn = (e) => studs.filter((r) => K.matches(e.Level, [key(r.Level), key(r.StudentID)]));
  exams.forEach((e) => { if (studsIn(e).length) subjects[subjOf(e)] = true; });
  manual.forEach((r) => { if (String(r.Term || '').trim() === term && r.Score !== '' && r.Score != null && studs.some((s) => key(s.StudentID) === key(r.StudentID))) subjects[String(r.Subject || '').trim() || 'General'] = true; });
  const subjectList = Object.keys(subjects).sort();
  const students = [], cells = {};
  studs = studs.slice().sort((a, b) => (String(a.Name) < String(b.Name) ? -1 : 1));
  for (const s of studs) {
    const sid = String(s.StudentID).trim();
    students.push({ StudentID: sid, Name: String(s.Name || ''), Level: String(s.Level || '') });
    cells[sid] = {};
    let sum = 0, nDone = 0, pts = 0, uSum = 0;
    for (const sub of subjectList) {
      const cell = { CA1: null, CA2: null, Exam: null, src: {}, flag: {} };
      for (const part of EX_PARTS) {
        const man = manual.filter((r) => String(r.Term || '').trim() === term && key(r.Subject || 'General') === key(sub) && key(r.StudentID) === key(sid) && String(r.Component) === part && r.Score !== '' && r.Score != null)[0];
        if (man) { cell[part] = r1(Math.min(C.EX_WEIGHTS[part], Math.max(0, num(man.Score)))); cell.src[part] = 'typed'; continue; }
        const mine = exams.filter((e) => K.kind(e) === part && key(subjOf(e)) === key(sub) && K.matches(e.Level, [key(s.Level), key(sid)]));
        if (!mine.length) continue;
        const pcts = []; let waiting = false, absent = false;
        for (const e of mine) {
          const qs = qsBy[key(e.ExamID)];
          let sitX = sittings.find((r) => key(r.ExamID) === key(e.ExamID) && key(r.StudentID) === key(sid)) || null;
          if (publishedOnly && K.state(e) !== 'Published') {
            if (sitX && sitX.StartedMs != null) sitX = await S.ensureFinal(db, e, qs, sitX, canWrite);
            if (!sitX || !sitX.Submitted) { waiting = true; continue; }
          }
          const o = oral.find((r) => key(r.exam_id) === key(e.ExamID) && key(r.student_id) === key(sid));
          const c = K.compute(e, qs, sitX, o ? { StudentID: o.student_id, Score: o.score } : null);
          const over = !isNaN(K.start(e)) && now > K.end(e) + C.EX_GRACE_SECONDS * 1000;
          if (c.absent && !over) { waiting = true; continue; }
          if (!c.complete) { waiting = true; continue; }
          if (c.absent) absent = true;
          pcts.push(c.outOf > 0 ? c.score / c.outOf * 100 : 0);
        }
        if (pcts.length) { cell[part] = r1(pcts.reduce((a, b) => a + b, 0) / pcts.length * C.EX_WEIGHTS[part] / 100); cell.src[part] = 'exam'; if (absent) cell.flag[part] = 'absent'; }
        else if (waiting) cell.flag[part] = 'waiting';
      }
      const have = EX_PARTS.filter((k) => cell[k] != null);
      cell.ca = (cell.CA1 != null || cell.CA2 != null) ? r1((cell.CA1 || 0) + (cell.CA2 || 0)) : null;
      cell.total = have.length ? r1(have.reduce((a, k) => a + cell[k], 0)) : null;
      cell.complete = have.length === 3;
      cell.grade = cell.complete ? K.grade(Math.round(cell.total)) : '';
      cell.points = cell.complete ? EX_POINTS[cell.grade] : null;
      cell.units = unitOf(unitMap, sub);
      if (cell.complete) { sum += cell.total; nDone++; pts += cell.points * cell.units; uSum += cell.units; }
      cells[sid][sub] = cell;
    }
    const o = { subjects: subjectList.length, done: nDone, average: nDone ? r1(sum / nDone) : null, points: pts, units: uSum, gpa: uSum ? Math.round(pts / uSum * 100) / 100 : null };
    o.grade = nDone === subjectList.length && nDone > 0 ? K.grade(Math.round(o.average)) : '';
    cells[sid]._all = o;
  }
  const unitsOut = {}; subjectList.forEach((x) => { unitsOut[x] = unitOf(unitMap, x); });
  return { subjects: subjectList, students, cells, units: unitsOut };
}

async function book(db, me, p) {
  return inTx(db, async (d) => {
    const term = str(p.term, 40), level = str(p.level, 120), terms = await allTerms(d);
    const all = (await d.query('select * from students order by student_id')).map(studentRow);
    const levels = {};
    (T.tchAdmin(me) ? all : all.filter((r) => r.StudentID && key(r.Active) !== 'FALSE' && T.tchOwns(me, r))).forEach((r) => { if (String(r.Level || '').trim()) levels[String(r.Level).trim()] = true; });
    const base = { ok: true, term: K.schoolTerm(), terms, levels: Object.keys(levels).sort(), weights: C.EX_WEIGHTS, bands: C.BANDS };
    if (!term || !level) return Object.assign(base, { students: [], subjects: [], cells: {} });
    const studs = all.filter((r) => r.StudentID && key(r.Active) !== 'FALSE' && key(r.Level) === key(level) && T.tchOwns(me, r));
    const g = await gbCompute(d, term, studs, false, true);
    return Object.assign(base, { term: K.schoolTerm(), termKey: term, level, students: g.students, subjects: g.subjects, cells: g.cells, units: g.units, defaultUnits: EX_DEFAULT_UNITS, maxUnits: EX_MAX_UNITS, canSetUnits: T.tchAdmin(me) });
  });
}

async function gscore(db, me, p) {
  return inTx(db, async (d) => {
    const term = str(p.term, 40), sub = str(p.subject, 60) || 'General', part = String(p.component || '');
    if (!term) fail('Choose the semester first.');
    if (EX_PARTS.indexOf(part) < 0) fail('Unknown score type.');
    const s = (await d.query('select * from students order by student_id')).map(studentRow).filter((r) => key(r.StudentID) === key(p.studentId) && T.tchOwns(me, r))[0];
    if (!s) fail('That student is not yours.');
    let score = null;
    if (p.score !== '' && p.score != null) {
      const n = Number(p.score), max = C.EX_WEIGHTS[part];
      if (!isFinite(n) || n < 0 || n > max) fail('The ' + (part === 'Exam' ? 'exam' : part) + ' score must be between 0 and ' + max + '.');
      score = Math.round(n * 2) / 2;
    }
    const row = (await d.query('select * from gradebook where trim(term) = $1 and upper(trim(subject)) = upper($2) and upper(trim(student_id)) = upper($3) and component = $4', [term, sub, String(s.StudentID).trim(), part]))[0];
    const by = String(me.TeacherID).trim();
    if (row) await d.query('update gradebook set score = $5, entered_by = $6, updated_at = now() where term = $1 and subject = $2 and student_id = $3 and component = $4', [row.term, row.subject, row.student_id, row.component, score, by]);
    else if (score !== null) await d.query('insert into gradebook (term, subject, student_id, component, score, entered_by, updated_at) values ($1,$2,$3,$4,$5,$6,now())', [term, sub, String(s.StudentID).trim(), part, score, by]);
    return { ok: true };
  });
}

async function units(db, me, p) {
  if (!T.tchAdmin(me)) fail('Only an admin can set course units.');
  const sub = str(p.subject, 60);
  if (!sub) fail('Choose the course.');
  const u = Math.round(Number(p.units));
  if (!isFinite(u) || u < 1 || u > EX_MAX_UNITS) fail('Units must be a whole number from 1 to ' + EX_MAX_UNITS + '.');
  const row = (await db.query('select subject from subject_units where upper(trim(subject)) = upper($1)', [sub]))[0];
  if (row) await db.query('update subject_units set units = $2 where subject = $1', [row.subject, u]);
  else await db.query('insert into subject_units (subject, units) values ($1,$2)', [sub, u]);
  return { ok: true };
}

async function grant(db, me, p) {
  return inTx(db, async (d) => {
    const e = await O.examFor(d, me, p.examId);
    if (!T.canEdit(me, e)) fail('Only the teacher who made this exam can allow a resit.');
    if (K.state(e) !== 'Live') fail(K.state(e) === 'Published' ? 'Results are already published, so a resit can no longer be allowed.' : 'Make the exam live first.');
    const qs = await O.getQs(d, e.ExamID);
    if (!qs.length) fail('This exam has no written paper, so there is nothing to resit.');
    const s = (await O.studentsOf(d, me, e)).find((r) => key(r.StudentID) === key(p.studentId));
    if (!s) fail('That student is not yours.');
    const minutes = Math.round(num(p.minutes)) || Math.round(num(e.Minutes)), hours = Math.round(num(p.hours)) || 48;
    if (minutes < 5 || minutes > 300) fail('The time allowed must be between 5 and 300 minutes.');
    if (hours < 1 || hours > 168) fail('The student can be given between 1 and 168 hours to begin.');
    const row = (await d.query('select * from exam_sittings where exam_id = $1 and upper(student_id) = upper($2) for update', [e.ExamID, s.StudentID]))[0], sit = row ? O.sitOf(row) : null;
    const now = Date.now(), by = String(me.TeacherID).trim(), until = K.fmtS(now + hours * 3600000);
    if (sit && sit.StartedMs != null) {
      if (!sit.Submitted && now <= sit.DeadlineMs + C.EX_GRACE_SECONDS * 1000) fail('This student is still writing the exam.');
      await d.query('update exam_sittings set submitted_at = null, deadline_at = $3::timestamptz, written_marked = false, granted_by = $4, updated_at = now() where exam_id = $1 and student_id = $2', [row.exam_id, row.student_id, secs(now + minutes * 60000), by]);
      return { ok: true, mode: 'reopened', minutes };
    }
    if (sit) await d.query('update exam_sittings set grant_until = $3::timestamptz, grant_minutes = $4, granted_by = $5, updated_at = now() where exam_id = $1 and student_id = $2', [row.exam_id, row.student_id, secs(now + hours * 3600000), minutes, by]);
    else await d.query("insert into exam_sittings (exam_id, student_id, answers, grant_until, grant_minutes, granted_by) values ($1,$2,'{}'::jsonb,$3::timestamptz,$4,$5)", [String(e.ExamID).trim(), String(s.StudentID).trim(), secs(now + hours * 3600000), minutes, by]);
    return { ok: true, mode: 'granted', minutes, until };
  });
}

async function report(db, st, p, canWrite) {
  const cur = K.schoolTerm(), term = str(p.term, 40) || cur.Key, sid = String(st.StudentID).trim();
  const g = await gbCompute(db, term, [st], true, canWrite), cells = g.cells[sid] || {};
  const terms = {}; terms[cur.Key] = true;
  (await db.query('select * from exams')).map(O.examOf).forEach((e) => { if (K.kind(e) && String(e.Term || '').trim() && K.state(e) === 'Published' && K.matches(e.Level, [key(st.Level), key(sid)])) terms[String(e.Term).trim()] = true; });
  (await db.query('select * from gradebook')).forEach((r) => { if (key(r.student_id) === key(sid) && String(r.term || '').trim() && r.score !== '' && r.score != null) terms[String(r.term).trim()] = true; });
  const rows = g.subjects.map((sub) => {
    const c = cells[sub];
    return { points: c.points, units: c.units, subject: sub, CA1: c.CA1, CA2: c.CA2, ca: c.ca, Exam: c.Exam, total: c.total, complete: c.complete, grade: c.grade, remark: c.grade ? C.EX_REMARK[c.grade] : '', absent: !!(c.flag.CA1 === 'absent' || c.flag.CA2 === 'absent' || c.flag.Exam === 'absent') };
  }).filter((r) => r.total != null);
  const all = cells._all || {};
  let cp = 0, cn = 0;
  for (const tk of Object.keys(terms)) {
    const gg = tk === term ? g : await gbCompute(db, tk, [st], true, canWrite), a = (gg.cells[sid] || {})._all;
    if (a && a.units) { cp += a.points; cn += a.units; }
  }
  return { ok: true, gpa: all.gpa == null ? null : all.gpa, cgpa: cn ? Math.round(cp / cn * 100) / 100 : null, cgpaUnits: cn, units: rows.filter((r) => r.complete).reduce((n, r) => n + r.units, 0), maxPoints: 5, student: { name: String(st.Name || ''), id: sid, level: String(st.Level || '') },
    termKey: term, term: cur, terms: Object.keys(terms).sort().reverse(), weights: C.EX_WEIGHTS, subjects: rows, average: all.average == null ? null : all.average, grade: all.grade || '',
    complete: rows.length > 0 && rows.every((r) => r.complete) && all.grade !== '' };
}
module.exports = { book, gscore, units, grant, report };
