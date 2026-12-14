// Run from the project root:  node apply-academy-top.js
// Puts "Our Top Performers for the week" on the Academy page (frontend/academy.html). Skips what is already there; writes nothing if it cannot find the spot.
const fs = require('fs'), f = 'frontend/academy.html';
if (!fs.existsSync(f)) { console.log(f + ': not found. Run this from the project root.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8'), changed = false;
if (!s.includes('id="pmTop"')) {
  const a = '<footer class="h-foot"', i = s.indexOf(a);
  if (i < 0) { console.log('Could not find <footer class="h-foot"> in academy.html. Nothing was written.'); process.exit(1); }
  s = s.slice(0, i) + '<div id="pmTop" data-always="1" hidden></div>\n' + s.slice(i); changed = true; console.log('Top performers block added above the footer');
} else console.log('Block: already there');
if (!s.includes('js/mock-top.js')) {
  const j = s.lastIndexOf('</body>'); if (j < 0) { console.log('No </body> found. Nothing written.'); process.exit(1); }
  s = s.slice(0, j) + '<script src="js/mock-top.js" defer></script>\n' + s.slice(j); changed = true; console.log('Script tag added');
} else console.log('Script tag: already there');
if (changed) fs.writeFileSync(f, s);
