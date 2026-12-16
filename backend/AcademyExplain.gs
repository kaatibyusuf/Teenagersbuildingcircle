/* ============================================================================
 *  AcademyExplain.gs  -  fills the missing "why" under weekend-mock questions
 *  Packs 1 to 6 of the mock bank were stored with blank explanations. The text
 *  lives in AcademyExplain1..6.gs. Run academyExplainFill() once (safe to run again).
 *   - Only BLANK explanations are filled. Anything already written is never touched.
 *   - Fills three places: AcademyMockBank (future weeks), PublicMockQs (weekends
 *     already frozen) and AcademyQuestions (Sunday mock tests already created).
 *   - Clears the 6-hour question cache so the new text shows at once.
 * ========================================================================== */
function acx_n_(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
function acx_key_(s, q, r) { return acx_n_(s) + '|' + acx_n_(q) + '|' + acx_n_(r); }
function acx_map_() {
  const m = {};
  [ACX_PACK1, ACX_PACK2, ACX_PACK3, ACX_PACK4, ACX_PACK5, ACX_PACK6].forEach(function (p) {
    p.forEach(function (x) { m[acx_key_(x[0], x[1], x[2])] = x[3]; });
  });
  return m;
}
function acx_fillColumn_(sh, firstRow, count, colIdx, width, keyOf, map) {   // returns {filled, blank, unmatched}
  const res = { filled: 0, blank: 0, unmatched: 0 };
  if (count < 1) return res;
  const w = Math.max(colIdx, width), vals = sh.getRange(firstRow, 1, count, w).getValues(), out = [];
  let changed = false;
  vals.forEach(function (row, i) {
    const cur = row[colIdx - 1];
    if (acx_n_(cur) !== '') { out.push([cur]); return; }
    res.blank++;
    const k = keyOf(row, i), e = k ? map[k] : '';
    if (e) { out.push([e]); res.filled++; changed = true; } else { out.push([cur]); res.unmatched++; }
  });
  if (changed) sh.getRange(firstRow, colIdx, count, 1).setValues(out);
  return res;
}
function academyExplainFill() {
  const map = acx_map_(), report = {};
  // 1. the bank (Subject = col 2, Question = 4, Right = 5, Explanation = 9)
  const bank = acd_t_(ACD.MockBank);
  report.bank = acx_fillColumn_(bank.sh, 2, bank.sh.getLastRow() - 1, 9, 9, function (r) { return acx_key_(r[1], r[3], r[4]); }, map);
  // 2. weekends already frozen (Subject = col 2, Question = 5, Right = 6, Explanation = 10)
  const qs = pm_sheet_('Qs');
  report.weekendQuestions = acx_fillColumn_(qs, 2, qs.getLastRow() - 1, 10, 10, function (r) { return acx_key_(r[1], r[4], r[5]); }, map);
  // 3. Sunday mock tests already created (Question = 3, A-E = 4-8, Answer = 9, Explanation = 10, Subj = 11)
  const aq = acd_t_(ACD.Questions);
  report.sundayTests = acx_fillColumn_(aq.sh, 2, aq.sh.getLastRow() - 1, 10, 11, function (r) {
    const full = String(r[2] == null ? '' : r[2]), cut = full.lastIndexOf('\n\n'), q = cut >= 0 ? full.slice(cut + 2) : full;
    const letter = String(r[8] || '').trim().toUpperCase(), idx = 'ABCDE'.indexOf(letter);
    if (idx < 0) return '';
    return acx_key_(r[10], q, r[3 + idx]);
  }, map);
  // 4. clear the cached question lists of every frozen weekend
  let cleared = 0;
  try {
    const cache = CacheService.getScriptCache(), seen = {};
    pm_rows_('Weeks').forEach(function (w) {
      pm_rows_('Qs').forEach(function (r) { const k = 'pmq' + String(w.Weekend) + String(r.Subject); if (String(r.Weekend) === String(w.Weekend) && !seen[k]) { seen[k] = 1; cache.remove(k); cleared++; } });
    });
  } catch (e) {}
  report.cacheCleared = cleared;
  Logger.log('Explanations filled. ' + JSON.stringify(report));
  return report;
}
function academyExplainStatus() {   // how many questions still have no explanation
  const bank = acd_t_(ACD.MockBank), qs = pm_rows_('Qs');
  const b = bank.rows.filter(function (r) { return acx_n_(r.Explanation) === ''; }).length;
  const w = qs.filter(function (r) { return acx_n_(r.Explanation) === ''; }).length;
  const m = {}; bank.rows.forEach(function (r) { if (acx_n_(r.Explanation) === '') m[r.Subject] = (m[r.Subject] || 0) + 1; });
  Logger.log('Bank: ' + bank.rows.length + ' questions, ' + b + ' without explanation. Frozen weekend questions without explanation: ' + w + ' of ' + qs.length + '. ' + JSON.stringify(m));
}
