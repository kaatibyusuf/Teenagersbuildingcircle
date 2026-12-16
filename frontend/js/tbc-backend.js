/* tbc-backend.js: lets tbc-dashboard.html show a student's first screen from the new database while Apps Script finishes.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/tbc. If it answers first, the student sees pillars, sessions, attendance, assignments, announcements and payments at once; Apps Script's answer then replaces it
 *                and adds the session guides and the personal note, which the new database does not hold. A student whose fee is overdue, or whose code is not copied yet, is answered by Apps Script as before.
 *                Submitting an assignment goes to Apps Script only.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('tbc-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('tbc-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/tbc' : 'https://www.himaayahschools.com/api/tbc';
  window.TbcBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* Resolves with the new database's answer, or null if it could not be reached. */
    login: function (id, code) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'tbc_login', id: id, code: code }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    }
  };
})();
