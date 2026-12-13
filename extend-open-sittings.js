// Keeps the open sittings for Rābiʿah Ibtidāʾiyyah running through the whole of 22 December (the hard stop at 23:59 still applies).
const fs = require('fs'), f = 'backend/Exams.gs';
let s = fs.readFileSync(f, 'utf8');
if (!s.includes("const EX_OPEN_UNTIL = ")) { console.error('The open sittings are not in Exams.gs yet. Run apply-open-sittings.js first.'); process.exit(1); }
if (s.includes("const EX_OPEN_UNTIL = '2026-12-23T00:00'")) { console.log('already extended'); process.exit(0); }
const a = "const EX_OPEN_UNTIL = '2026-12-22T00:00';", b = "const EX_OPEN_UNTIL_TEXT = '21 December 2026';";
if (!s.includes(a) || !s.includes(b)) { console.error('Could not find the two lines. Nothing was written.'); process.exit(1); }
s = s.replace(a, "const EX_OPEN_UNTIL = '2026-12-23T00:00';").replace(b, "const EX_OPEN_UNTIL_TEXT = '22 December 2026';").replace('(22 December 2026, 00:00)', '(23 December 2026, 00:00)');
fs.writeFileSync(f, s, 'utf8'); console.log('Exams.gs: open sittings now run through 22 December');
