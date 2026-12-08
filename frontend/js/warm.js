/* Wakes the school's server while the person is still typing their ID, so the sign-in itself does not wait for a cold start.
   It sends a tiny "ping" that touches no sheet and ignores the answer. */
(function () {
  try {
    if (!window.fetch || sessionStorage.getItem('hs_warm') === '1') return;
    sessionStorage.setItem('hs_warm', '1');
    var m = document.documentElement.innerHTML.match(/https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/);
    if (!m) return;
    fetch(m[0], { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ action: 'ping' }), keepalive: true }).catch(function () {});
  } catch (e) {}
})();
