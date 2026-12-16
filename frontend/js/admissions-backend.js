/* admissions-backend.js: lets admission-status.html answer from the new database, and fall back to Apps Script.
 *
 *   MODE 'old'   every check goes to Apps Script (today's behaviour).
 *   MODE 'fast'  the page asks /api/admissions first. A match is shown at once. A reference that does not match there (the newest enrolments can be a minute behind) is asked of Apps Script, which has the last word.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('admissions-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('admissions-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/admissions' : 'https://www.himaayahschools.com/api/admissions';
  window.AdmissionsBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* Resolves with the new database's answer, or null if it could not be reached. */
    status: function (ref, contact) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'adm_status', ref: ref, contact: contact }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    }
  };
})();
