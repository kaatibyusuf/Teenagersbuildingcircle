// Run from the project root:  node fix-make-live.js
// Lets Make live work for open-level exams (Rabi'ah Ibtida'iyyah) after their start time, until the open window ends.
// Needs only EX_OPEN_LEVELS, EX_OPEN_UNTIL, ex_epoch_ and ex_levelKey_, which your Exams.gs already has. Writes nothing if the spot is not found.
const fs = require('fs');
const f = 'backend/Exams.gs';
if (!fs.existsSync(f)) { console.log(f + ': not found. Run this from the project root.'); process.exit(1); }
const s = fs.readFileSync(f, 'utf8');
if (s.includes('MAKELIVE_OPEN')) { console.log(f + ': already patched'); process.exit(0); }
const old = "if (cur === 'Draft' && now >= ex_start_(e)) ex_fail_(";
if (s.split(old).length !== 2) { console.log(f + ': could not find the line exactly once. Nothing was written. Send me the line that contains "start time has already passed".'); process.exit(1); }
const neu = "if (cur === 'Draft' && now >= ex_start_(e) && !(/*MAKELIVE_OPEN*/ EX_OPEN_LEVELS.length && now < ex_epoch_(EX_OPEN_UNTIL) && String(e.Level || '').split(/[,;|]/).some(function (l) { return EX_OPEN_LEVELS.indexOf(ex_levelKey_(l)) >= 0; }))) ex_fail_(";
fs.writeFileSync(f, s.replace(old, neu));
console.log(f + ': patched');
