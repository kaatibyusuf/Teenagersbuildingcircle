/* dean-backend.js: lets dean.html show the dashboard from the new database first, while Apps Script finishes the rest.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/dean. Whichever answers first with the school numbers is shown at once (Overview, Enrolments, Payments,
 *                Who owes, Students); the other sections (free classes, placement tests, stories, growth) fill in when Apps Script answers.
 *                Anything that changes data still goes to Apps Script only.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('dean-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('dean-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/dean' : 'https://www.himaayahschools.com/api/dean';
  var FROM_APPS_SCRIPT = ['reports', 'testimonials', 'trials', 'placement'];
  window.DeanBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* resolves with the new database's answer, or null if it could not be reached */
    login: function (id, code) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'dean_login', id: id, code: code }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    },
    /* the new answer as the page expects it, with the parts it does not have yet left empty */
    partial: function (d) { FROM_APPS_SCRIPT.forEach(function (k) { if (!(k in d)) d[k] = null; }); return d; }
  };
})();
