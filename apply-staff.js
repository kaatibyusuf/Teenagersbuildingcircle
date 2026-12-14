// Run from the project root:  node apply-staff.js
// Adds one line to backend/Code.gs so the staff actions (st_...) reach Staff.gs. Skipped if already there.
// If the spot is not found, nothing is written.
const fs = require('fs'), f = 'backend/Code.gs';
if (!fs.existsSync(f)) { console.log('backend/Code.gs not found. Run this from the project root.'); process.exit(1); }
const s = fs.readFileSync(f, 'utf8');
if (s.includes('staffFromRequest')) { console.log('backend/Code.gs: already patched'); process.exit(0); }
const m = /^([ \t]*)if \(\/\^dean_\/\.test\(String\(p\.action \|\| ''\)\)\)[^\n]*\n/m.exec(s) || /^([ \t]*)if \(\/\^ow_\/\.test\(String\(p\.action \|\| ''\)\)\)[^\n]*\n/m.exec(s);
if (!m) { console.log('backend/Code.gs: could not find the spot. Nothing was written.'); process.exit(1); }
fs.writeFileSync(f, s.replace(m[0], m[1] + "if (/^st_/.test(String(p.action || ''))) return json_(staffFromRequest(p));            // staff registry, portals and ID cards (Staff.gs)\n" + m[0]));
console.log('backend/Code.gs: patched');
