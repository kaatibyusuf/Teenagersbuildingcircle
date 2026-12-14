// Run from the project root:  node fix-expired-grant.js
// Fixes: a student on an OPEN exam (Rābiʿah) who still carries an old, expired resit permission was told
// "Your teacher's permission to sit this exam has run out". Now an open exam ignores an expired permission and starts normally.
// Other exams behave as before. Writes nothing if the anchor is missing.
const fs = require('fs'), f = 'backend/Exams.gs';
if (!fs.existsSync(f)) { console.log(f + ': not found. Run this from the project root.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes('/*EXPIRED_GRANT_OPEN*/')) { console.log('Already patched.'); process.exit(0); }
const a = "if (sit && !sit.Started && String(sit.GrantUntil || '').trim()) {";
const n = s.split(a).length - 1;
if (n !== 1) { console.log('Anchor found ' + n + ' times (expected 1). Nothing was written.'); process.exit(1); }
const b = "if (sit && !sit.Started && String(sit.GrantUntil || '').trim() && !(/*EXPIRED_GRANT_OPEN*/ ex_openAnytime_(st, e) && now > ex_epoch_(String(sit.GrantUntil)))) {";
fs.writeFileSync(f, s.replace(a, b)); console.log('Patched backend/Exams.gs');
