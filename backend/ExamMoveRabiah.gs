/**
 * ExamMoveRabiah.gs - opens the Rabi'ah Ibtida'iyyah finals (all except Hadeeth and Tawheed) on 7 December 2026.
 * Use it ONLY if those exams were already created with other dates. Run once: choose  examMoveRabiah  and press Run.
 * Each exam opens at 00:00 Lagos time on 7 Dec 2026 and stays open for 24 hours (students begin any time and get the full 75 minutes).
 * An exam that a student has already started is left alone. Hadeeth and Tawheed are never touched.
 */
function examMoveRabiah() {
  const SUBJECTS = ['Nahw', 'Sarf', 'Tajweed', 'Mahfuzah', 'Fiqh', 'Seerah', 'Arabiyyah'];
  const START = '2026-12-07T00:00';
  const t = ex_table_('Exams'), sit = ex_table_('ExamSittings');
  const msgs = [];
  t.rows.forEach(function (r) {
    const subject = String(r.Subject || '').trim();
    if (SUBJECTS.indexOf(subject) < 0 || String(r.Level || '').trim() !== EXR_LEVEL) return;
    const id = String(r.ExamID).trim();
    if (sit.rows.some(function (s) { return key_(s.ExamID) === key_(id); })) { msgs.push(subject + ': a student has started, left alone'); return; }
    put_(t, r._row, 'Start', START, true);
    put_(t, r._row, 'Window', 24);
    msgs.push(subject + ': now opens 7 Dec 2026, 24 hours');
  });
  if (!msgs.length) msgs.push('No Rabi\u02BFah exams found to move. Run the examSeedRabiah2 to examSeedRabiah5 functions first, or check the Level name.');
  console.log(msgs.join('\n'));
  try { SpreadsheetApp.getUi().alert(msgs.join('\n')); } catch (e) {}
}
