// Run from the project root:  node fix-level-key.js
// Makes the open-sitting level check ignore doubled letters, so "Raabiah Ibtidaaiyyah", "Rabiah Ibtidaiyyah",
// "Rābiʿah Ibtidāʾiyyah" and "RABI'AH IBTIDAIYYAH" all count as the same level.
const fs = require('fs'), f = 'backend/Exams.gs';
if (!fs.existsSync(f)) { console.log('backend/Exams.gs not found. Run this from the project root.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes("replace(/(.)\\1+/g, '$1')")) { console.log('already patched'); process.exit(0); }
const a = /function ex_levelKey_\(v\) \{[^\n]*\n/, b = /const EX_OPEN_LEVELS = \[[^\]]*\];/;
if (!a.test(s) || !b.test(s)) { console.log('could not find the spot. Nothing was written.'); process.exit(1); }
s = s.replace(a, "function ex_levelKey_(v) { return String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z]/g, '').replace(/(.)\\1+/g, '$1'); }\n");
s = s.replace(b, "const EX_OPEN_LEVELS = ['rabiahibtidaiyah'];   // doubled letters are ignored, see ex_levelKey_");
fs.writeFileSync(f, s); console.log('patched');
