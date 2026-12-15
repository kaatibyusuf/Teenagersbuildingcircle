/* StaffParity.gs: compares the staff pages from the sheet (Staff.gs) with the new database. Read only. Run  staffParityCheck  after  portalSyncNow.
 * Compares: the owner's two lists (st_admin_list, st_admin_logs) and what each person gets at sign-in (st_me), without the ID card (its check code stays in Apps Script)
 * and without the Created and LastSeen stamps. Needs ExamParity.gs (for the comparison) and EXAM_SYNC_SECRET. */
const SPA_URL = 'https://www.himaayahschools.com/api/staff';
function spa_me_(id) {                       // st_me_ for one person, without the password and without writing LastSeen
  const realAuth = acd_auth_, realPut = put_;
  try {
    acd_auth_ = function (tab, idField, p) { const t = table_(tab); return { t: t, row: t.rows.filter(function (r) { return String(r.StaffID).trim() === String(p.id).trim(); })[0] }; };
    put_ = function () {};
    return JSON.parse(JSON.stringify(st_me_({ id: id, code: 'x' })));
  } finally { acd_auth_ = realAuth; put_ = realPut; }
}
function spa_strip_(o) {
  if (o && o.card !== undefined) delete o.card;
  if (o && o.people) o.people.forEach(function (p) { delete p.created; delete p.lastSeen; });
  return o;
}
function staffParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const r = UrlFetchApp.fetch(SPA_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'check', secret: secret }), muteHttpExceptions: true });
  let mine; try { mine = JSON.parse(r.getContentText()); } catch (e) { throw new Error('The new database did not answer properly (HTTP ' + r.getResponseCode() + ').'); }
  if (!mine || mine.ok === false) throw new Error((mine && mine.error) || 'The new database could not answer.');
  const reg = st_reg_().rows.filter(function (x) { return x.StaffID; });
  const sheet = {
    list: { ok: true, people: reg.slice().reverse().map(st_adminRow_), roles: ST_ROLES.map(function (x) { return { code: x.code, name: x.name }; }), today: st_today_() },
    logs: { ok: true, logs: st_log_().rows.filter(function (l) { return l.StaffID; }).slice(-200).reverse().map(st_logOut_) }
  };
  const bad = [];
  ['list', 'logs'].forEach(function (k) { const d = exp_diff_(spa_strip_(JSON.parse(JSON.stringify(sheet[k]))), spa_strip_(JSON.parse(JSON.stringify(mine[k]))), k); if (d) bad.push(d); });
  const ids = {}; reg.forEach(function (x) { ids[String(x.StaffID).trim()] = true; });
  Object.keys(mine.people || {}).forEach(function (k) { ids[k] = true; });
  Object.keys(ids).forEach(function (id) {
    if (!mine.people || !mine.people[id]) { bad.push('person ' + id + ': missing in the new database'); return; }
    const d = exp_diff_(spa_strip_(spa_me_(id)), spa_strip_(JSON.parse(JSON.stringify(mine.people[id]))), 'person ' + id); if (d) bad.push(d);
  });
  console.log('Staff parity: 2 lists and ' + Object.keys(ids).length + ' people compared. Differences: ' + bad.length + '.');
  bad.forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}
