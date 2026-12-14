// Run from the project root:  node add-staff-tab.js
// Adds a "Staff" tab to the owner portal (approve staff, decline, new access codes) next to Growth.
// Adds the menu entry and the script tag to frontend/owner.html. Skips what is already there; writes nothing if it cannot find the spot.
const fs = require('fs');
const f = 'frontend/owner.html';
if (!fs.existsSync(f)) { console.log(f + ': not found. Run this from the project root.'); process.exit(1); }
if (!fs.existsSync('frontend/js/owner-staff.js')) { console.log('frontend/js/owner-staff.js is missing. Extract the zip first.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8'), changed = false;
if (!s.includes("tab: 'staff'")) {
  const m = /^([ \t]*)\{ label: 'Growth', icon: '([^']*)', tab: 'growth' \},?[ \t]*\r?$/m.exec(s);
  if (!m) { console.log("Could not find the Growth entry in the menu list. Send me the lines around  label: 'Exam results'  (lines 15 to 40 of frontend/owner.html). Nothing was written."); process.exit(1); }
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  s = s.replace(m[0], m[0] + nl + m[1] + "{ label: 'Staff', icon: '" + m[2] + "', tab: 'staff' },"); changed = true; console.log('Menu: added "Staff"');
} else console.log('Menu: already there');
if (!s.includes('owner-staff.js')) {
  const i = s.lastIndexOf('</body>'); if (i < 0) { console.log('No </body> found. Nothing written.'); process.exit(1); }
  s = s.slice(0, i) + '<script src="js/owner-staff.js"></script>\n' + s.slice(i); changed = true; console.log('Script tag added');
} else console.log('Script tag: already there');
if (changed) fs.writeFileSync(f, s);
