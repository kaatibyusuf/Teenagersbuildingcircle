/* teacher-backend.js: lets teacher.html show its first screen from the new database while Apps Script finishes.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/teacher. If it answers first, the teacher sees students, assignments, results, attendance and notices at once; Apps Script's answer then replaces it
 *                and adds the recitations and voice answers, which the new database does not hold. A teacher whose code is not copied yet is answered by Apps Script as before.
 *                Anything that changes data (attendance, results, assignments, marking, recitations, code changes) goes to Apps Script only.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('teacher-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('teacher-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/teacher' : 'https://www.himaayahschools.com/api/teacher';
  window.TeacherBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* Resolves with the new database's answer, or null if it could not be reached. */
    login: function (id, code) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'teacher_login', id: id, code: code }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    }
  };
})();
