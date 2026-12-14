/* Shared by the staff pages. Same Apps Script web app as the other portals. */
(function (root) {
  var API_URL = 'https://script.google.com/macros/s/AKfycby0AsifBuB_Ad7g1SjDXCipaDU27-BrzYWf67muw5jeY_C0_0uz8AhQYYXdiNRQhvqX/exec';
  root.$ = function (id) { return document.getElementById(id); };
  root.esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  root.stApi = function (body) {
    return fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, error: 'Could not reach the school server. Check your connection and try again.' }; });
  };
  root.stSave = function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} };
  root.stLoad = function (k) { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } };
  root.stDrop = function (k) { try { sessionStorage.removeItem(k); } catch (e) {} };
  root.stDate = function (iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? Number(m[3]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1] + ' ' + m[1] : ''; };
})(window);
