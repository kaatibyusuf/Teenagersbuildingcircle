/* exam-backend.js: one place that decides where the exam pages send their requests.
 *
 *   MODE 'old'    every request goes to Apps Script (today's behaviour).
 *   MODE 'reads'  lists, details, results and score books come from the new backend (/api/exam); everything that changes data still goes to Apps Script.
 *   MODE 'all'    reads and changes go to the new backend. Use this only after EXAM_API_WRITES=1 is set in Vercel and the sheet sync has been stopped.
 *
 * To go back at any time, set MODE to 'old' and push. Nothing else needs undoing.
 * Every level, Rabi'ah Ibtida'iyyah and the Shahaadah exam included, uses the new backend. If a level is ever kept on Apps Script (EX_PROTECTED_LEVELS in api/_lib/config.js), the new
 * backend answers "useOld" for it and this file asks Apps Script instead.
 * To try a mode in your own browser only, run this in the browser console, then reload:  localStorage.setItem('exam-backend', 'reads')   (remove it with localStorage.removeItem('exam-backend')).
 */
(function () {
  var MODE = 'reads';
  var OLD_URL = 'https://script.google.com/macros/s/AKfycby0AsifBuB_Ad7g1SjDXCipaDU27-BrzYWf67muw5jeY_C0_0uz8AhQYYXdiNRQhvqX/exec';
  var HOST = location.hostname, SAME = /(^|\.)himaayahschools\.com$/.test(HOST);
  var NEW_URL = SAME ? '/api/exam' : 'https://www.himaayahschools.com/api/exam';      // from localhost the live API is used (it allows localhost)

  var READS = {
    examt: { list: 1, detail: 1, exam: 1, sitting: 1, snaps: 1, book: 1 },
    exams: { list: 1, result: 1, report: 1 }
  };
  try { var o = localStorage.getItem('exam-backend'); if (o === 'old' || o === 'reads' || o === 'all') MODE = o; } catch (e) {}

  function post(url, body) {
    return fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function isRead(body) { var t = READS[body.action]; return !!(t && t[String(body.op || 'list')]); }
  /* The sheet is copied to the new backend about once a minute. So for two minutes after this browser changed something on Apps Script, reads go to Apps Script too,
     and the page never shows its own change as missing. */
  var FRESH_MS = 120000;
  function wroteRecently() { try { return Date.now() - Number(sessionStorage.getItem('eb-w') || 0) < FRESH_MS; } catch (e) { return false; } }
  function markWrite() { try { sessionStorage.setItem('eb-w', String(Date.now())); } catch (e) {} }
  function wantsNew(body) {
    if (MODE === 'old') return false;
    if (!READS[body.action]) return false;                      // anything else (pings, other portals) stays on Apps Script
    if (MODE === 'all') return true;
    return isRead(body) && !wroteRecently();
  }
  /* Answers from the new backend that mean "ask Apps Script instead". */
  function sendOld(d) {
    return !d || typeof d !== 'object' || d.useOld === true ||
      (d.ok === false && /not on the new backend yet|switched off on the new backend/i.test(String(d.error || '')));
  }

  /* call(body) takes the same body the pages used to send to Apps Script and returns the parsed answer. */
  function call(body) {
    if (!wantsNew(body)) {
      var p = post(OLD_URL, body);
      if (MODE === 'reads' && READS[body.action] && !isRead(body)) p.then(markWrite, markWrite);
      return p;
    }
    var read = isRead(body);
    return post(NEW_URL, body).then(function (d) {
      if (sendOld(d)) return post(OLD_URL, body);
      if (read && d && d.ok === false) return post(OLD_URL, body).catch(function () { return d; });   // for reads, Apps Script has the final say
      return d;
    }, function (err) {
      if (read) return post(OLD_URL, body);                       // the new backend could not be reached: reads fall back
      throw err;                                                  // a change may or may not have arrived, so it is not repeated blindly
    });
  }
  window.ExamBackend = { call: call, mode: function () { return MODE; }, oldUrl: OLD_URL };
})();
