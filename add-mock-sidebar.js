// Run from the project root:  node add-mock-sidebar.js
// Your owner page draws the left menu from its own list (the line with  label: 'Exam results', tab: 'exams' ),
// so the Mock tab has to be added there too. This adds "Mock top five" beside Growth, and makes sure the script tag is in owner.html.
// Writes nothing if it cannot find the spot, and says what it saw instead.
const fs = require('fs');
const f = 'frontend/owner.html';
if (!fs.existsSync(f)) { console.log(f + ': not found. Run this from the project root.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8'), changed = false;
if (!s.includes("tab: 'mocktop'")) {
  const re = /^([ \t]*)\{ label: 'Growth', icon: '([^']*)', tab: 'growth' \},?[ \t]*\r?$/m;
  const m = re.exec(s);
  if (!m) { console.log("Could not find the Growth entry in the menu list. Send me the lines around  label: 'Exam results'  (lines 15 to 40 of frontend/owner.html). Nothing was written."); process.exit(1); }
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  s = s.replace(m[0], m[0] + nl + m[1] + "{ label: 'Mock top five', icon: '" + m[2] + "', tab: 'mocktop' },");
  changed = true; console.log('Menu: added "Mock top five" beside Growth');
} else console.log('Menu: already there');
if (!s.includes('owner-mocktop.js')) {
  const i = s.lastIndexOf('</body>');
  if (i < 0) { console.log('No </body> found. Nothing written.'); process.exit(1); }
  s = s.slice(0, i) + '<script src="js/owner-mocktop.js"></script>\n' + s.slice(i); changed = true; console.log('Script tag added');
} else console.log('Script tag: already there');
if (changed) fs.writeFileSync(f, s);
