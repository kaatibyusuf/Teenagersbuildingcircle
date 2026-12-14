// Run from the project root:  node apply-mock-top.js
// Patches Owner.gs, owner.html and index.html in place. Each step is skipped if already done,
// and if a spot cannot be found it says so and writes nothing for that file.
const fs = require('fs');
const edits = [
  ['backend/Owner.gs', 'mockTop', (s) => {
    const m = /^([ \t]*)try \{ out\.projection = [^\n]*\n/m.exec(s);
    if (!m) return null;
    return s.replace(m[0], m[0] + m[1] + "try { out.mockTop = typeof pm_ownerTop_ === 'function' ? pm_ownerTop_() : []; } catch (e) { console.error(e); out.mockTop = []; }\n");
  }],
  ['frontend/owner.html', 'owner-mocktop.js', (s) => {
    const i = s.lastIndexOf('</body>'); if (i < 0) return null;
    return s.slice(0, i) + '<script src="js/owner-mocktop.js"></script>\n' + s.slice(i);
  }],
  ['frontend/index.html', 'id="pmTop"', (s) => {
    const a = '<footer class="h-foot"'; const i = s.indexOf(a); if (i < 0) return null;
    const out = s.slice(0, i) + '<div id="pmTop" hidden></div>\n' + s.slice(i);
    const j = out.lastIndexOf('</body>'); if (j < 0) return null;
    return out.slice(0, j) + '<script src="js/mock-top.js" defer></script>\n' + out.slice(j);
  }],
];
let bad = 0;
for (const [f, mark, fn] of edits) {
  if (!fs.existsSync(f)) { console.log(f + ': not found. Run this from the project root.'); bad++; continue; }
  const s = fs.readFileSync(f, 'utf8');
  if (s.includes(mark)) { console.log(f + ': already patched'); continue; }
  const r = fn(s);
  if (r == null) { console.log(f + ': could not find the spot. Nothing was written.'); bad++; continue; }
  fs.writeFileSync(f, r); console.log(f + ': patched');
}
process.exit(bad ? 1 : 0);
