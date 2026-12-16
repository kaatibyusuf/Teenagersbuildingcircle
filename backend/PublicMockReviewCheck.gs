/* ============================================================================
 *  PublicMockReviewCheck.gs  -  finds why a weekend review says
 *  "That paper is no longer available."  Read-only. Run publicMockReviewCheck()
 *  and read the log. publicMockFixWeekendCells() is the repair if the log asks for it.
 * ========================================================================== */
function pmx_day_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  return String(v == null ? '' : v).trim();
}
function publicMockReviewCheck() {
  const out = [], comboKeys = ACM_COMBOS.map(function (c) { return c.key; });
  const weeks = pm_rows_('Weeks'), att = pm_rows_('Attempts');
  out.push('Subject combinations known to the code: ' + comboKeys.join(', '));
  out.push('PublicMockWeeks rows: ' + weeks.length);
  weeks.forEach(function (w) {
    const raw = w.Weekend, isDate = Object.prototype.toString.call(raw) === '[object Date]';
    out.push('  weekend ' + pmx_day_(raw) + ' | stored as ' + (isDate ? 'a DATE (this breaks the lookup)' : 'text (good)') + ' | first row ' + w.FirstRow + ', ' + w.Count + ' questions');
  });
  const seen = {}, bad = [];
  att.forEach(function (a) {
    const wk = pmx_day_(a.Weekend), combo = String(a.Combo || '');
    const k = wk + '|' + combo; if (seen[k]) return; seen[k] = 1;
    const weekOk = weeks.some(function (w) { return String(w.Weekend) === wk; });
    const comboOk = comboKeys.indexOf(combo) >= 0;
    let paperOk = false; try { paperOk = !!pm_paper_('check', wk, combo); } catch (e) {}
    out.push('Attempts, weekend ' + wk + ', combo "' + combo + '": week row found = ' + weekOk + ', combo known = ' + comboOk + ', paper loads = ' + paperOk);
    if (!paperOk) bad.push(wk + ' / ' + combo + (comboOk ? ' (week row not matched)' : ' (combo name not recognised)'));
  });
  out.push(bad.length ? 'PROBLEM: ' + bad.join('; ') : 'Every weekend and combination on record loads its paper.');
  const text = out.join('\n'); Logger.log(text); return text;
}
/* Rewrites any Date-typed weekend cell in column A of the three tabs back to plain text yyyy-MM-dd,
 * and makes column A text-only so new rows stay text. Changes nothing else. Safe to run twice. */
function publicMockFixWeekendCells() {
  const res = {};
  ['Weeks', 'Attempts', 'Qs'].forEach(function (k) {
    const sh = pm_sheet_(k), last = sh.getLastRow(); let fixed = 0;
    sh.getRange(1, 1, Math.max(sh.getMaxRows(), last), 1).setNumberFormat('@');
    if (last >= 2) {
      const r = sh.getRange(2, 1, last - 1, 1), v = r.getValues();
      const out = v.map(function (row) { if (Object.prototype.toString.call(row[0]) === '[object Date]') { fixed++; return [pmx_day_(row[0])]; } return [row[0]]; });
      if (fixed) r.setValues(out);
    }
    res[k] = fixed;
  });
  try { const cache = CacheService.getScriptCache(); pm_rows_('Weeks').forEach(function (w) { pm_subjects_().forEach(function (s) { cache.remove('pmq' + pmx_day_(w.Weekend) + s); }); }); } catch (e) {}
  Logger.log('Weekend cells fixed: ' + JSON.stringify(res));
  return res;
}
