/* librarian-backend.js: lets librarian.html show its first screen from the new database while Apps Script finishes.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/librarian. If it answers first, the librarian sees the library items at once; Apps Script's answer then replaces it.
 *                A librarian whose code is not copied yet, or a library with rows still waiting for an ID, is answered by Apps Script as before.
 *                Saving, showing or hiding an item, the link check, the card check and changing the code go to Apps Script only.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('librarian-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('librarian-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/librarian' : 'https://www.himaayahschools.com/api/librarian';
  window.LibrarianBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* Resolves with the new database's answer, or null if it could not be reached. */
    login: function (id, code) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'lb_login', id: id, code: code }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    }
  };
})();
