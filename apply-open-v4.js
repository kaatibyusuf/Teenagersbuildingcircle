// Run from the project root:  node apply-open-v4.js
// For Rabiah Ibtidaaiyyah, until the open-sittings date:
//   1. an exam can be made Live even though its start time has passed;
//   2. a student who was submitted automatically after three warnings can sit again by themselves
//      (warnings and device lock are cleared), with no resit request and no approval.
// Each step is skipped if already done. If a spot is not found, nothing is written.
const fs = require('fs'), f = 'backend/Exams.gs';
if (!fs.existsSync(f)) { console.log('backend/Exams.gs not found. Run this from the project root.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes('ex_openExam_')) { console.log('already patched'); process.exit(0); }
const steps = [
  ['function ex_openAnytime_(st, e) {',
   "function ex_openExam_(e) {          // an exam set for an open level, while the open window lasts\n  if (!EX_OPEN_LEVELS.length || ex_now_() >= ex_epoch_(EX_OPEN_UNTIL)) return false;\n  return String(e.Level || '').split(/[,;|]/).some(function (l) { return EX_OPEN_LEVELS.indexOf(ex_levelKey_(l)) >= 0; });\n}\nfunction ex_openAnytime_(st, e) {"],
  ["if (cur === 'Draft' && now >= ex_start_(e)) ex_fail_(",
   "if (cur === 'Draft' && now >= ex_start_(e) && !ex_openExam_(e)) ex_fail_("],
  ["    else if (sit && String(sit.Submitted || '').trim()) status = 'submitted';",
   "    else if (sit && String(sit.Submitted || '').trim() && key_(sit.AutoSubmit) === 'TRUE' && hasQs && ex_openAnytime_(st, e)) status = 'open';   // open sitting: sit again after an automatic submission\n    else if (sit && String(sit.Submitted || '').trim()) status = 'submitted';"],
  ["  if (sit && String(sit.Submitted || '').trim()) ex_fail_('You have already submitted this exam.');",
   "  if (sit && String(sit.Submitted || '').trim()) {\n    if (key_(sit.AutoSubmit) === 'TRUE' && ex_openAnytime_(st, e)) {            // open sitting: reopen by themselves, saved answers are kept\n      put_(sittings, sit._row, 'Submitted', '', true); put_(sittings, sit._row, 'Deadline', ex_fmt_(Math.min(now + ex_mins_(e) * 60000, ex_stop_()), true), true);\n      put_(sittings, sit._row, 'Strikes', 0); put_(sittings, sit._row, 'AutoSubmit', '', true); put_(sittings, sit._row, 'Device', '', true);\n      if (key_(sit.WrittenMarked) === 'TRUE') put_(sittings, sit._row, 'WrittenMarked', 'FALSE', true);\n      sit = ex_sitting_(ex_table_('ExamSittings'), e.ExamID, sid);\n    } else ex_fail_('You have already submitted this exam.');\n  }"],
];
for (const [a, b] of steps) {
  if (s.split(a).length !== 2) { console.log("could not find the spot for '" + a.slice(0, 60) + "' (" + (s.split(a).length - 1) + " matches). Nothing was written."); process.exit(1); }
  s = s.replace(a, () => b);
}
fs.writeFileSync(f, s); console.log('patched');
