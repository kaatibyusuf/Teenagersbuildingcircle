// Run from the project root:  node apply-open-live.js
// Adds examOpenLiveNow() to backend/Exams.gs. Writes nothing if the spot is not found, and skips if already added.
const fs = require('fs');
const f = 'backend/Exams.gs';
if (!fs.existsSync(f)) { console.log(f + ': not found. Run this from the project root.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes('function examOpenLiveNow')) { console.log(f + ': already patched'); process.exit(0); }
const anchor = 'function examSetup() {';
if (s.split(anchor).length !== 2) { console.log(f + ': could not find the spot (' + anchor + '). Nothing was written.'); process.exit(1); }
const fn = `/* Run once from the Apps Script editor (Run > examOpenLiveNow). Makes every Draft exam of an open level Live straight away, whatever its start time.
 * It skips exams that have no questions. Nothing else is touched. Safe to run again. */
function examOpenLiveNow() {
  const t = ex_table_('Exams'), notes = []; let made = 0;
  t.rows.forEach(function (e) {
    if (ex_state_(e) !== 'Draft') return;
    const open = String(e.Level || '').split(/[,;|]/).some(function (l) { return EX_OPEN_LEVELS.indexOf(ex_levelKey_(l)) >= 0; });
    if (!open) return;
    const qs = ex_questions_(e.ExamID), tot = ex_totals_(e, qs);
    if (!qs.length && tot.oral === 0) { notes.push(e.ExamID + ' (' + e.Title + '): skipped, it has no questions'); return; }
    put_(t, e._row, 'State', 'Live', true); made++; notes.push(e.ExamID + ' (' + e.Title + '): now Live');
  });
  notes.unshift(made + ' exam(s) made live');
  Logger.log(notes.join('\\n'));
  try { ss_().toast(notes[0], SCHOOL_NAME); } catch (err) {}
  return { ok: true, made: made, notes: notes };
}
`;
fs.writeFileSync(f, s.replace(anchor, fn + anchor));
console.log(f + ': patched');
