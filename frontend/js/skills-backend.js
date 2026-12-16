/* skills-backend.js: lets skills-dashboard.html (students), skills-tutor.html (tutors) and skills-admin.html (admins) show their first screen from the new database while Apps Script finishes the rest.
 *
 *   MODE 'old'   every request goes to Apps Script (today's behaviour).
 *   MODE 'fast'  at sign-in the page also asks /api/skills. If it answers first, the person sees their page at once; Apps Script's answer (with the personal note for students) replaces it.
 *                A student whose fee is overdue, or anyone whose code is not copied yet, is not answered here: Apps Script handles them as before.
 *                Anything that changes data (project submissions, marking, attendance, classes, payments, assigning, curriculum, code changes) goes to Apps Script only.
 * To go back at any time, set MODE to 'old' and push. A browser can override with  localStorage.setItem('skills-backend', 'fast')  (or 'old').
 */
(function () {
  var MODE = 'fast';
  try { var o = localStorage.getItem('skills-backend'); if (o === 'old' || o === 'fast') MODE = o; } catch (e) {}
  var URL_NEW = /(^|\.)himaayahschools\.com$/.test(location.hostname) ? '/api/skills' : 'https://www.himaayahschools.com/api/skills';
  var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  function ask(action, id, code) {
    return fetch(URL_NEW, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: action, id: id, code: code, tz: tz }) })
      .then(function (r) { return r.json(); }).catch(function () { return null; });
  }
  window.SkillsBackend = {
    mode: function () { return MODE; },
    on: function () { return MODE === 'fast'; },
    /* each resolves with the new database's answer, or null if it could not be reached or does not handle this person */
    login: function (id, code) { return ask('sk_login', id, code); },
    tutorLogin: function (id, code) { return ask('skt_login', id, code); },
    adminLogin: function (id, code) { return ask('ska_login', id, code); }
  };
})();
