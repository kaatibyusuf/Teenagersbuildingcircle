/* staff-backend.js: lets staff-portal.html and staff-admin.html show their first screen from the new database while Apps Script answers.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/staff. The first good answer is shown at once. Apps Script still answers too (it stamps "last seen" and
 *                makes the ID card check code), and the ID card appears when it does. Anything that changes data goes to Apps Script only.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('staff-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('staff-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/staff' : 'https://www.himaayahschools.com/api/staff';
  window.StaffBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* resolves with the new database's answer to  action  (st_me, st_admin_list), or null if it could not be reached */
    ask: function (action, id, code) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: action, id: id, code: code }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    }
  };
})();
