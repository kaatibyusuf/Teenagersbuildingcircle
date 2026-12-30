/* student-backend.js: lets dashboard.html show the student's first screen from the new database while Apps Script finishes the rest.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/student. If it answers first, the student sees their progress, results, assignments, payments and
 *                materials at once; announcements, the timetable, recordings, the daily routine and the personal note fill in when Apps Script answers.
 *                A student whose fee is overdue, or whose code is not copied yet, is not answered here: Apps Script handles them as before.
 *                Ticking the daily routine and handing in a note or link are saved here first (api/_lib/outbox.js) and sent to the sheet after; files, changing the code and recordings go to Apps Script only.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('student-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('student-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/student' : 'https://www.himaayahschools.com/api/student';
  var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  window.StudentBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* resolves with the new database's answer, or null if it could not be reached or does not handle this student */
    login: function (id, code) { return this.ask('login', id, code); },
    /* the same, for another page of the student: 'library' (the student shelf) */
    ask: function (action, id, code) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: action, id: id, code: code, tz: tz }) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    },
    /* hands in a note and/or a link: saved on the new database first, then sent to the sheet. null if it could not be reached (the page then asks Apps Script) */
    /* a tick on the daily routine: saved on the new database first (the teacher sees it at once), then sent to the sheet. null if it could not be reached */
    routine: function (id, code, extra) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: 'rt_save', id: id, code: code, tz: tz }, extra || {})) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    },
    submit: function (id, code, extra) {
      return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: 'submit', id: id, code: code, tz: tz }, extra || {})) })
        .then(function (r) { return r.json(); }).catch(function () { return null; });
    }
  };
})();
