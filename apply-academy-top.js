// Run from the project root:  node apply-academy-top.js
// Puts "Our Top Performers for the week" on the Academy page (frontend/academy.html), straight under the FAQ.
// If the block was added earlier somewhere else, it is moved. Writes nothing if it cannot find the spot.
const fs = require('fs'), f = 'frontend/academy.html';
if (!fs.existsSync(f)) { console.log(f + ': not found. Run this from the project root.'); process.exit(1); }
let s = fs.readFileSync(f, 'utf8');
const BLOCK = '<div id="pmTop" data-always="1" hidden></div>\n';
let t = s.replace(/<div id="pmTop"[^>]*><\/div>\s*\n?/g, '');
const m = /<section class="sec when" id="class-times"/.exec(t);
let at = m ? m.index : -1, where = 'before "When classes happen"';
if (at < 0) { const e = t.indexOf('id="faq"'); const c = e < 0 ? -1 : t.indexOf('</section>', e); if (c >= 0) { at = c + '</section>'.length; t = t.slice(0, at) + '\n' + t.slice(at); at += 1; where = 'after the FAQ'; } }
if (at < 0) { console.log('Could not find the FAQ or "When classes happen" section. Nothing was written.'); process.exit(1); }
t = t.slice(0, at) + BLOCK + '\n' + t.slice(at);
if (!t.includes('js/mock-top.js')) {
  const j = t.lastIndexOf('</body>'); if (j < 0) { console.log('No </body> found. Nothing written.'); process.exit(1); }
  t = t.slice(0, j) + '<script src="js/mock-top.js" defer></script>\n' + t.slice(j); console.log('Script tag added');
} else console.log('Script tag: already there');
fs.writeFileSync(f, t); console.log('Top performers block placed ' + where);
