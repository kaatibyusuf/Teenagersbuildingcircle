// Renames four functions in backend/Exams.gs so that ExamSource.gs can stand in front of them. Safe to run twice. Changes nothing else.
//   node scripts/patch-exam-source.js backend/Exams.gs
const fs = require('fs');
const file = process.argv[2] || 'backend/Exams.gs';
if (!fs.existsSync(file)) { console.log('Cannot find ' + file + '. Run this from the project root.'); process.exit(1); }
let src = fs.readFileSync(file, 'utf8');
const eol = src.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
const want = [
  ['function ex_resitList_() {', 'function ex_resitListSheet_() {'],
  ['function ex_resitPending_() {', 'function ex_resitPendingSheet_() {'],
  ['function ex_resitDecide_(me, p) {', 'function ex_resitDecideSheet_(me, p) {'],
  ['function ex_studentReport_(st, p) {', 'function ex_studentReportSheet_(st, p) {']];
const todo = [], done = [], missing = [];
want.forEach(([a, b]) => { const n = src.split(a).length - 1; if (n === 1) todo.push([a, b]); else if (src.indexOf(b) >= 0) done.push(b); else missing.push(a); });
if (missing.length) { console.log('Nothing was changed. These lines were not found exactly once in ' + file + ':\n  ' + missing.join('\n  ') + '\nSend me this file and I will fix the patch.'); process.exit(1); }
if (!todo.length) { console.log('Already patched. Nothing to do.'); process.exit(0); }
fs.copyFileSync(file, file + '.before-exam-source');
todo.forEach(([a, b]) => { src = src.replace(a, b); });
fs.writeFileSync(file, src);
console.log('Patched ' + todo.length + ' function name(s) in ' + file + (done.length ? ' (' + done.length + ' already done)' : '') + '. A copy of the old file is next to it as ' + file + '.before-exam-source');
