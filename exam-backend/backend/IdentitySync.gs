/* IdentitySync.gs — copies the Teachers and Students sheets to Supabase, so the new exam backend knows who people are.
 * The sheet stays the master. This only READS the sheet; it never changes it. Add it as a NEW file next to Exams.gs.
 *
 * One-time setup (Apps Script > Project Settings > Script properties > Add script property):
 *   SUPABASE_URL          e.g. https://abcdxyz.supabase.co        (Supabase > Project settings > API > Project URL)
 *   SUPABASE_SERVICE_KEY  the service_role key (Project settings > API Keys). Keep it ONLY here and in Vercel settings. Never in a page, never in chat.
 * Then run identitySyncNow() once (it asks to allow external requests), and identitySyncSetup() once to repeat it every 5 minutes.
 */
const IS_BATCH = 400;

function is_conf_() {
  const p = PropertiesService.getScriptProperties(), url = String(p.getProperty('SUPABASE_URL') || '').replace(/\/+$/, ''), key = String(p.getProperty('SUPABASE_SERVICE_KEY') || '').trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_KEY in Project Settings > Script properties.');
  return { url: url, key: key };
}
function is_req_(c, method, path, body, extra) {
  const res = UrlFetchApp.fetch(c.url + '/rest/v1/' + path, {
    method: method, contentType: 'application/json', muteHttpExceptions: true, payload: body == null ? undefined : JSON.stringify(body),
    headers: Object.assign({ apikey: c.key, Authorization: 'Bearer ' + c.key }, extra || {})
  });
  const code = res.getResponseCode();
  if (code >= 300) throw new Error('Supabase ' + method + ' ' + path.split('?')[0] + ' failed (' + code + '): ' + String(res.getContentText()).slice(0, 300));
}
function is_bool_(v) { return String(v == null ? '' : v).trim().toUpperCase() !== 'FALSE'; }
function is_date_(v) { const s = iso_(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; }
function is_push_(c, table, conflict, rows, stamp) {
  for (let i = 0; i < rows.length; i += IS_BATCH) is_req_(c, 'post', table + '?on_conflict=' + conflict, rows.slice(i, i + IS_BATCH), { Prefer: 'resolution=merge-duplicates,return=minimal' });
  // anything not seen in this run has been removed from the sheet: switch it off rather than delete it
  is_req_(c, 'patch', table + '?synced_at=lt.' + encodeURIComponent(stamp), { active: false }, { Prefer: 'return=minimal' });
}

function identitySyncNow() {
  const c = is_conf_(), stamp = new Date().toISOString();
  const teachers = table_('Teachers').rows.filter(function (r) { return String(r.TeacherID || '').trim(); }).map(function (r) {
    return { teacher_id: key_(r.TeacherID), name: String(r.Name || '').trim(), access_code: String(r.AccessCode || '').trim(), email: String(r.Email || '').trim(),
      role: key_(r.Role) === 'ADMIN' ? 'Admin' : 'Teacher', active: is_bool_(r.Active), synced_at: stamp };
  });
  const students = table_('Students').rows.filter(function (r) { return String(r.StudentID || '').trim(); }).map(function (r) {
    return { student_id: key_(r.StudentID), name: String(r.Name || '').trim(), level: String(r.Level || '').trim(), teacher: String(r.Teacher || '').trim(),
      active: is_bool_(r.Active), access_code: String(r.AccessCode || '').trim(), payment_status: String(r.PaymentStatus || '').trim(), next_due: is_date_(r.NextDue), synced_at: stamp };
  });
  is_push_(c, 'teachers', 'teacher_id', teachers, stamp);
  is_push_(c, 'students', 'student_id', students, stamp);
  console.log('Synced ' + teachers.length + ' teachers and ' + students.length + ' students.');
}

/* Run once: repeat the copy every 5 minutes. Safe to run again (it replaces its own trigger). */
function identitySyncSetup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'identitySyncNow') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('identitySyncNow').timeBased().everyMinutes(5).create();
  console.log('Identity copy will now run every 5 minutes.');
}
