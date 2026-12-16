/* admin-backend.js: lets admin.html (Madrasah admin) and tbc-admin.html (Teenagers Building Circle admin) show their first screen from the new database while Apps Script finishes.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/admin. If it answers first, the admin sees students, teachers, levels and recent payments at once; Apps Script's answer then replaces it.
 *                An admin whose code is not copied yet is not answered here: Apps Script handles them as before.
 *                Anything that changes data (confirming a payment, assigning students, changing a code) goes to Apps Script only.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('admin-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('admin-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/admin' : 'https://www.himaayahschools.com/api/admin';
  window.AdminBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* action is 'admin_login' (Madrasah) or 'tbca_login' (TBC). Resolves with the new database's answer, or null if it could not be reached. */
    login: function (id, code, action) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: action, id: id, code: code }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    }
  };
})();
