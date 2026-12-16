/* parents-backend.js: lets parent.html show a child's page from the new database while Apps Script finishes.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/parents. If it answers first, the parent sees fees, attendance, progress, work and announcements at once; Apps Script's answer then replaces it.
 *                Children of Teenagers Building Circle and Skills School, and parents whose code is not copied yet, are answered by Apps Script as before.
 *                Changing the parent code goes to Apps Script only.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('parents-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('parents-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/parents' : 'https://www.himaayahschools.com/api/parents';
  window.ParentsBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* Resolves with the new database's answer, or null if it could not be reached. */
    view: function (id, code) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'par_view', id: id, code: code }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    }
  };
})();
