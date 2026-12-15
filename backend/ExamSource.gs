/* ExamSource.gs: lets the old Apps Script screens (term report cards, the Owner's resit list, the Dean's and Owner's exam panels)
 * read from, and write to, the NEW exam database once it is the master copy.
 *
 * It does nothing until the script property  EXAM_SOURCE  is set to  new.  Leave it unset today and every function below hands straight
 * back to the sheet version, exactly as before. Set it on the switch day (the same day EXAM_API_WRITES=1 is set in Vercel). Delete it to go back.
 *
 * Rabi'ah Ibtida'iyyah students (and so the Shahaadah exam) always stay on the sheet.
 *
 * The patch script (scripts/patch-exam-source.js) renames four functions in Exams.gs to  ...Sheet_  and this file defines the new
 * ex_studentReport_, ex_resitList_, ex_resitPending_ and ex_resitDecide_ in their place.
 * Uses the script property EXAM_SYNC_SECRET (the same one ExamSync.gs uses).
 */
const EXS_ADMIN_URL = 'https://www.himaayahschools.com/api/exam-admin';
const EXS_PROTECTED_LEVELS = ['rabiahibtidaiyah'];            // same list as EX_PROTECTED_LEVELS in the new backend

function exs_new_() { return PropertiesService.getScriptProperties().getProperty('EXAM_SOURCE') === 'new'; }
function exs_protectedLevel_(level) {
  return String(level || '').split(/[,;|]/).some(function (l) { return EXS_PROTECTED_LEVELS.indexOf(ex_levelKey_(l)) >= 0; });
}
/* One request to the new backend. Returns the parsed answer, or throws if it could not be reached. */
function exs_call_(body) {
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  body.secret = secret;
  const r = UrlFetchApp.fetch(EXS_ADMIN_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
  let d; try { d = JSON.parse(r.getContentText()); } catch (e) { throw new Error('The new exam database did not answer properly (HTTP ' + r.getResponseCode() + ').'); }
  return d;
}

/* ===== a student's term report (used by Term report cards and the student's own report) ===== */
function ex_studentReport_(st, p) {
  if (!exs_new_() || exs_protectedLevel_(st && st.Level)) return ex_studentReportSheet_(st, p);
  const d = exs_call_({ part: 'report', studentId: String(st.StudentID).trim(), term: p && p.term });
  if (d && d.useOld) return ex_studentReportSheet_(st, p);
  if (!d || d.ok === false) throw new Error((d && d.error) || 'The new exam database could not make this report.');   // never fall back to the old sheet here: it would be out of date
  return d;
}

/* ===== the Owner's resit requests ===== */
function exs_resitCacheKey_() { return 'exs-resit-pending'; }
function ex_resitList_() {
  const sheet = ex_resitListSheet_();
  if (!exs_new_()) return sheet;
  const keep = sheet.filter(function (r) { return exs_protectedLevel_(r.Level); });
  const d = exs_call_({ part: 'resits' });
  if (!d || d.ok === false) throw new Error((d && d.error) || 'The new exam database could not list the resit requests.');
  return keep.concat(d.list).sort(function (a, b) { return a.At < b.At ? 1 : a.At > b.At ? -1 : 0; });
}
function ex_resitPending_() {
  if (!exs_new_()) return ex_resitPendingSheet_();
  const mine = ex_resitListSheet_().filter(function (r) { return exs_protectedLevel_(r.Level) && String(r.Status || 'Pending') === 'Pending'; }).length;
  const cache = CacheService.getScriptCache(), hit = cache.get(exs_resitCacheKey_());
  if (hit != null) return mine + Number(hit);
  try {
    const d = exs_call_({ part: 'resits' });
    if (!d || d.ok === false) return mine;
    cache.put(exs_resitCacheKey_(), String(d.pending), 60);
    return mine + d.pending;
  } catch (e) { console.error(e); return mine; }                          // the dashboard must still open
}
function ex_resitDecide_(me, p) {
  if (!exs_new_()) return ex_resitDecideSheet_(me, p);
  const stu = table_('Students').rows.filter(function (s) { return key_(s.StudentID) === key_(p.studentId); })[0];
  if (stu && exs_protectedLevel_(stu.Level)) return ex_resitDecideSheet_(me, p);
  const d = exs_call_({ part: 'resit-decide', examId: p.examId, studentId: p.studentId, decision: p.decision, minutes: p.minutes, hours: p.hours,
    by: String(me.Name || me.TeacherID || me.OwnerID || ''), id: String(me.OwnerID || me.TeacherID || '') });
  if (d && d.useOld) return ex_resitDecideSheet_(me, p);
  CacheService.getScriptCache().remove(exs_resitCacheKey_());
  if (!d || d.ok === false) ex_fail_((d && d.error) || 'The new exam database could not record this.');
  return { ok: true, message: d.message };
}

/* ===== any teacher action as an Admin (for the Owner/Dean exam panel: see Dean.gs) =====
   Returns the new backend's answer, or null when this one belongs on the sheet (not switched, or a Rabi'ah Ibtida'iyyah exam or student). */
function exs_adminOp_(who, op, args) {
  if (!exs_new_()) return null;
  const d = exs_call_({ part: 'op', op: op, args: args || {}, by: String(who && (who.Name || who.OwnerID) || ''), id: String(who && (who.OwnerID || who.TeacherID) || '') });
  if (d && d.useOld) return null;
  return d;
}

/* Run this once from the Apps Script editor to check the link to the new exam database (it reads only). */
function examSourceCheck() {
  const d = exs_call_({ part: 'resits' });
  if (!d || d.ok === false) throw new Error((d && d.error) || 'The new exam database did not accept the request.');
  console.log('Connected. Resit requests in the new database: ' + d.list.length + ' (' + d.pending + ' waiting). EXAM_SOURCE is ' + (exs_new_() ? 'new' : 'not set, so the sheet is still used') + '.');
}
