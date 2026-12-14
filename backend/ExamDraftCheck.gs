/* ExamDraftCheck.gs — READ-ONLY. Finds out why a teacher's saved draft test is not showing.
 * It changes nothing and does not touch any exam, student or level.
 *
 * Run examDraftCheck() in Apps Script. Before running, put the teacher's ID in TEACHER_ID below
 * (the TeacherID in the Teachers sheet, for example TCH-003). Then open View > Logs / Execution log.
 */
var TEACHER_ID = 'PUT-THE-TEACHER-ID-HERE';

function examDraftCheck() {
  const id = key_(TEACHER_ID);
  const me = table_('Teachers').rows.filter(function (r) { return key_(r.TeacherID) === id; })[0];
  if (!me) { console.log('No teacher with ID ' + TEACHER_ID + ' in the Teachers sheet. Check the ID.'); return; }
  console.log('Teacher: ' + me.Name + ' | ' + me.TeacherID + ' | Role: ' + (me.Role || '(none)') + ' | Active: ' + (me.Active || '(blank)'));

  const exams = table_('Exams').rows.filter(function (e) { return e.ExamID || e.Title; });
  const drafts = exams.filter(function (e) { return String(e.State || 'Draft').trim().toUpperCase() === 'DRAFT'; });
  console.log('Exams in the sheet: ' + exams.length + ' | drafts: ' + drafts.length);
  console.log('--- Drafts made by this teacher (CreatedBy = her ID) ---');
  let mine = 0;
  drafts.forEach(function (e) {
    if (key_(e.CreatedBy) === id) { mine++; console.log(e.ExamID + ' | ' + e.Title + ' | level: ' + e.Level + ' | start: ' + e.Start + ' | created: ' + e.Created); }
  });
  if (!mine) console.log('(none). If her draft is in the list below with a different CreatedBy, that is why she cannot see it.');
  console.log('--- All drafts: ID | title | CreatedBy ---');
  drafts.forEach(function (e) { console.log(e.ExamID + ' | ' + e.Title + ' | CreatedBy: ' + (e.CreatedBy || '(blank)')); });

  console.log('--- What her Exams page would be sent ---');
  try {
    const out = ex_tList_(me);
    console.log('List built: ' + out.exams.length + ' exams, of which drafts: ' + out.exams.filter(function (x) { return x.State === 'Draft'; }).length);
    out.exams.filter(function (x) { return x.State === 'Draft'; }).forEach(function (x) { console.log('Shows: ' + x.ExamID + ' | ' + x.Title); });
  } catch (err) { console.log('The list FAILED for her with: ' + (err && err.message)); }

  console.log('--- Rows with a missing ID or title (these are skipped) ---');
  table_('Exams').rows.forEach(function (e) { if ((e.ExamID && !e.Title) || (!e.ExamID && e.Title)) console.log('Row ' + e._row + ': ID=' + (e.ExamID || '(blank)') + ' Title=' + (e.Title || '(blank)')); });
}
