// Run from the project root:  node fix-teacher-drafts.js
// A teacher's own exam (including drafts) is now recognised by her Teacher ID OR her name, ignoring spaces and capitals.
// Before, only an exact ID match counted, so a draft saved under her name or a slightly different ID was hidden from her.
// Does not touch the open-level (Rābiʿah Ibtidāʾiyyah / Shahaadah) logic. Writes nothing if the anchor is missing.
const fs = require('fs'), f = 'backend/Exams.gs';
if (!fs.existsSync(f)) { console.log(f + ': not found. Run this from the project root.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
if (s.includes('/*OWN_DRAFTS*/')) { console.log('Already patched.'); process.exit(0); }
const a = "function ex_tCanEdit_(me, e) { return tchAdmin_(me) || key_(e.CreatedBy) === key_(me.TeacherID); }";
const n = s.split(a).length - 1;
if (n !== 1) { console.log('Anchor found ' + n + ' times (expected 1). Nothing was written.'); process.exit(1); }
const b = "function ex_tCanEdit_(me, e) { /*OWN_DRAFTS*/ const by = key_(e.CreatedBy); return tchAdmin_(me) || (by !== '' && (by === key_(me.TeacherID) || by === key_(me.Name))); }";
fs.writeFileSync(f, s.replace(a, b)); console.log('Patched backend/Exams.gs');
