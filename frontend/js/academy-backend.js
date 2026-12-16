/* academy-backend.js: lets academy-dashboard.html (students) and academy-tutor.html (mentors) show their first screen from the new database while Apps Script finishes the rest.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/academy. If it answers first, the student sees their card, classes, mocks, reading, attendance, tasks,
 *                CBT list, leaderboard, family, Sunday mock board, announcements and payments at once; the personal note fills in when Apps Script answers.
 *                A student whose fee is overdue, or whose code is not copied yet, is not answered here: Apps Script handles them as before.
 *                Anything that changes data (reading target, task answers, CBT, family posts) goes to Apps Script only.
 *                Mentors: at sign-in the page also asks /api/academy-tutor, with the same rules (a mentor whose code is not copied is answered by Apps Script only).
 *                Admins: the same, through /api/academy-admin (reports, students, mentors, families, groups, payments). Analytics and the student view stay on Apps Script.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('academy-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('academy-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/academy' : 'https://www.himaayahschools.com/api/academy';
  var URL_TUTOR = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/academy-tutor' : 'https://www.himaayahschools.com/api/academy-tutor';
  var URL_ADMIN = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/academy-admin' : 'https://www.himaayahschools.com/api/academy-admin';
  var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  window.AcademyBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* resolves with the new database's answer, or null if it could not be reached or does not handle this student */
    login: function (id, code) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'acd_login', id: id, code: code, tz: tz }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    },
    adminLogin: function (id, code) {
      return fetch(URL_ADMIN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'acda_login', id: id, code: code }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    },
    tutorLogin: function (id, code) {
      return fetch(URL_TUTOR, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'acdt_login', id: id, code: code }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    }
  };
})();
