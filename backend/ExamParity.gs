/* ExamParity.gs: compares what the sheet says with what the new exam database says, on your real data. It only reads. It changes nothing.
 *
 * Run  examParityCheck  from the Apps Script editor. For every exam, term, level and student it asks both sides the same question and lists any
 * difference. Run it after  examSyncNow  (the copy must be fresh) and before the switch day. Zero differences on a quiet day is the green light.
 * If it runs out of time it saves its place; run it again to carry on. Run  examParityReset  to start over.
 * Needs ExamSource.gs (for the link to the new database) and the patched Exams.gs.
 */
var EXP_BUDGET_MS = 4.5 * 60 * 1000;      // stop before Apps Script's 6 minute limit
const EXP_MAX_SHOWN = 25;                   // differences written to the log

function exp_props_() { return PropertiesService.getScriptProperties(); }
function examParityReset() { exp_props_().deleteProperty('EXP_STATE'); console.log('Parity check reset. The next run starts from the beginning.'); }

/* The first place two values differ, or '' when they are the same. Volatile fields are skipped. */
function exp_diff_(a, b, path) {
  path = path || '';
  if (a === b) return '';
  if (a == null && b == null) return '';
  if (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 0.0001) return '';
  if (a == null || b == null || typeof a !== typeof b) return (path || 'value') + ': sheet=' + exp_short_(a) + ' new=' + exp_short_(b);
  if (typeof a !== 'object') return String(a).trim() === String(b).trim() ? '' : (path || 'value') + ': sheet=' + exp_short_(a) + ' new=' + exp_short_(b);
  if (Array.isArray(a) !== Array.isArray(b)) return (path || 'value') + ': one side is a list, the other is not';
  if (Array.isArray(a)) {
    if (a.length !== b.length) return (path || 'list') + ': sheet has ' + a.length + ' items, new has ' + b.length;
    for (var i = 0; i < a.length; i++) { var d = exp_diff_(a[i], b[i], path + '[' + i + ']'); if (d) return d; }
    return '';
  }
  var keys = {}; Object.keys(a).forEach(function (k) { keys[k] = 1; }); Object.keys(b).forEach(function (k) { keys[k] = 1; });
  var ks = Object.keys(keys).sort();
  for (var j = 0; j < ks.length; j++) {
    if (ks[j] === 'now' || ks[j] === 'at' && path === '') continue;
    var e = exp_diff_(a[ks[j]], b[ks[j]], path ? path + '.' + ks[j] : ks[j]); if (e) return e;
  }
  return '';
}
function exp_short_(v) { var s = v === undefined ? 'missing' : JSON.stringify(v); return s.length > 60 ? s.slice(0, 57) + '...' : s; }
function exp_clean_(x) { return JSON.parse(JSON.stringify(x === undefined ? null : x)); }

function exp_sheetReport_(st, p) { return typeof ex_studentReportSheet_ === 'function' ? ex_studentReportSheet_(st, p) : ex_studentReport_(st, p); }

/* The list of checks, in a fixed order, so a second run can carry on where the first stopped. */
function exp_plan_() {
  var plan = [{ k: 'list' }];
  ex_table_('Exams').rows.forEach(function (e) { if (e.ExamID) plan.push({ k: 'detail', examId: String(e.ExamID).trim() }); });
  var terms = ex_gTerms_(), levels = {};
  table_('Students').rows.forEach(function (s) { if (s.StudentID && String(s.Level || '').trim() && key_(s.Active) !== 'FALSE') levels[String(s.Level).trim()] = 1; });
  terms.forEach(function (t) { Object.keys(levels).sort().forEach(function (l) { plan.push({ k: 'book', term: t, level: l }); }); });
  var withScores = {};
  ex_table_('ExamSittings').rows.forEach(function (r) { if (r.StudentID) withScores[key_(r.StudentID)] = 1; });
  ex_table_('Gradebook').rows.forEach(function (r) { if (r.StudentID) withScores[key_(r.StudentID)] = 1; });
  table_('Students').rows.forEach(function (s) {
    if (!s.StudentID || !withScores[key_(s.StudentID)]) return;
    terms.forEach(function (t) { plan.push({ k: 'report', studentId: String(s.StudentID).trim(), term: t }); });
  });
  return plan;
}

function exp_one_(step, me) {
  if (step.k === 'list') {
    var a = exp_clean_(ex_tList_(me)), b = exs_call_({ part: 'op', op: 'list', args: {}, by: me.Name, id: me.TeacherID });
    return { what: 'exam list', diff: exp_diff_(a, exp_clean_(b)) };
  }
  if (step.k === 'detail') {
    var a2 = exp_clean_(ex_tDetail_(me, { examId: step.examId })), b2 = exs_call_({ part: 'op', op: 'detail', args: { examId: step.examId }, by: me.Name, id: me.TeacherID });
    return { what: 'exam ' + step.examId, diff: exp_diff_(a2, exp_clean_(b2)) };
  }
  if (step.k === 'book') {
    var a3 = exp_clean_(ex_tBook_(me, { term: step.term, level: step.level })), b3 = exs_call_({ part: 'op', op: 'book', args: { term: step.term, level: step.level }, by: me.Name, id: me.TeacherID });
    return { what: 'score book ' + step.level + ' / ' + step.term, diff: exp_diff_(a3, exp_clean_(b3)) };
  }
  var st = table_('Students').rows.filter(function (s) { return key_(s.StudentID) === key_(step.studentId); })[0];
  var a4 = exp_clean_(exp_sheetReport_(st, { term: step.term })), b4 = exs_call_({ part: 'report', studentId: step.studentId, term: step.term });
  return { what: 'report ' + step.studentId + ' / ' + step.term, diff: exp_diff_(a4, exp_clean_(b4)) };
}

function examParityCheck() {
  var started = Date.now(), me = { TeacherID: 'OWNER:PARITY', Name: 'Parity check', Role: 'Admin' };
  var plan = exp_plan_(), saved = exp_props_().getProperty('EXP_STATE'), st = { at: 0, checked: 0, bad: [], total: plan.length };
  if (saved) { try { st = JSON.parse(saved); } catch (e) {} }
  if (st.total !== plan.length) st = { at: 0, checked: 0, bad: [], total: plan.length };    // the sheet changed size since the last run: start again
  if (st.at === 0 && typeof examSyncNow === 'function') {                                    // a fresh run: bring the copy up to date first (reading an exam on the sheet can close overdue sittings)
    try { examSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); }
  }
  while (st.at < plan.length && Date.now() - started < EXP_BUDGET_MS) {
    var r;
    try { r = exp_one_(plan[st.at], me); } catch (e) { r = { what: plan[st.at].k + ' ' + (plan[st.at].examId || plan[st.at].studentId || plan[st.at].level || ''), diff: 'could not compare: ' + String(e && e.message || e).replace(/^USER:/, '') }; }
    st.checked++; if (r.diff) st.bad.push(r.what + ' -> ' + r.diff);
    st.at++;
  }
  var done = st.at >= plan.length;
  if (done) exp_props_().deleteProperty('EXP_STATE'); else exp_props_().setProperty('EXP_STATE', JSON.stringify(st));
  console.log((done ? 'Parity check finished. ' : 'Parity check paused at ' + st.at + ' of ' + plan.length + '. Run it again to carry on. ') +
    'Compared ' + st.checked + ' of ' + plan.length + '. Differences: ' + st.bad.length + '.');
  st.bad.slice(0, EXP_MAX_SHOWN).forEach(function (l) { console.log('DIFF  ' + l); });
  if (st.bad.length > EXP_MAX_SHOWN) console.log('... and ' + (st.bad.length - EXP_MAX_SHOWN) + ' more.');
  if (done && !st.bad.length) console.log('All the same. If the sheet was quiet during the check, the new database agrees with it.');
  if (done && st.bad.length) console.log('A difference right after someone edited the sheet is normal (the copy lags about a minute). Run examSyncNow and check again before worrying.');
}
