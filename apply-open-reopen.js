// Run from the project root:  node apply-open-reopen.js
// For Rabi'ah Ibtida'iyyah until the open date: a student who was submitted automatically after three warnings can sit again by themselves
// (saved answers kept, warnings and device lock cleared), with no resit request and no approval.
// Works on your current Exams.gs (after fix-level-key and fix-make-live). Writes nothing if a spot is not found.
const fs = require('fs'), f = 'backend/Exams.gs';
if (!fs.existsSync(f)) { console.log('backend/Exams.gs not found. Run this from the project root.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes('sit again after an automatic submission')) { console.log('already patched'); process.exit(0); }
const steps = [
 [
  "    else if (sit && String(sit.Submitted || '').trim()) status = 'submitted';",
  "    else if (sit && String(sit.Submitted || '').trim() && key_(sit.AutoSubmit) === 'TRUE' && hasQs && ex_openAnytime_(st, e)) status = 'open';   // open sitting: sit again after an automatic submission\n    else if (sit && String(sit.Submitted || '').trim()) status = 'submitted';"
 ],
 [
  "  if (sit && String(sit.Submitted || '').trim()) ex_fail_('You have already submitted this exam.');",
  "  if (sit && String(sit.Submitted || '').trim()) {\n    if (key_(sit.AutoSubmit) === 'TRUE' && ex_openAnytime_(st, e)) {            // open sitting: reopen by themselves, saved answers are kept\n      put_(sittings, sit._row, 'Submitted', '', true); put_(sittings, sit._row, 'Deadline', ex_fmt_(Math.min(now + ex_mins_(e) * 60000, ex_stop_()), true), true);\n      put_(sittings, sit._row, 'Strikes', 0); put_(sittings, sit._row, 'AutoSubmit', '', true); put_(sittings, sit._row, 'Device', '', true);\n      if (key_(sit.WrittenMarked) === 'TRUE') put_(sittings, sit._row, 'WrittenMarked', 'FALSE', true);\n      sit = ex_sitting_(ex_table_('ExamSittings'), e.ExamID, sid);\n    } else ex_fail_('You have already submitted this exam.');\n  }"
 ]
];
for (const [a, b] of steps) {
  if (s.split(a).length !== 2) { console.log("could not find the spot for '" + a.slice(0, 60) + "' (" + (s.split(a).length - 1) + " matches). Nothing was written."); process.exit(1); }
  s = s.replace(a, () => b);
}
fs.writeFileSync(f, s); console.log('patched');
