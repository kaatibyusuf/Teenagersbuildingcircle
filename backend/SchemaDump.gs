/* SchemaDump.gs: lists every tab of the school sheet with its row count and its column NAMES (the header row only).
 * It reads no student, payment or bank data and writes nothing. Run  schemaDump  from the Apps Script editor, then copy the log.
 * Used to plan moving the Owner, Dean and staff portals to the new database. It can be deleted afterwards. */
function schemaDump() {
  const tabs = ss_().getSheets(), out = [];
  tabs.forEach(function (sh) {
    const n = sh.getLastRow(), c = sh.getLastColumn();
    const head = c > 0 && n > 0 ? sh.getRange(1, 1, 1, c).getDisplayValues()[0].map(function (h) { return String(h).trim(); }).filter(String) : [];
    out.push(sh.getName() + ' (' + Math.max(0, n - 1) + ' rows): ' + head.join(' | '));
  });
  console.log(tabs.length + ' tabs');
  for (let i = 0; i < out.length; i += 12) console.log(out.slice(i, i + 12).join('\n'));
}
