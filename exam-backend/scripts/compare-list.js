'use strict';
// Asks the OLD backend (Apps Script) and the NEW one (/api/exam) for the same teacher's exam list and shows any difference.
// Reads everything from environment variables, so no secret is written in a file:
//   $env:OLD_URL='https://script.google.com/macros/s/.../exec'
//   $env:NEW_URL='https://<your-site>/api/exam'
//   $env:T_ID='T-001'; $env:T_CODE='<your access code>'
// Run:  node scripts/compare-list.js
const { OLD_URL, NEW_URL, T_ID, T_CODE } = process.env;
if (!OLD_URL || !NEW_URL || !T_ID || !T_CODE) { console.error('Set OLD_URL, NEW_URL, T_ID and T_CODE first (see the top of this file).'); process.exit(1); }
const body = JSON.stringify({ action: 'examt', op: 'list', id: T_ID, code: T_CODE });
const post = (u, ct) => fetch(u, { method: 'POST', headers: { 'Content-Type': ct }, body }).then((r) => r.json());
const walk = (a, b, path, out) => {
  if (a && b && typeof a === 'object' && typeof b === 'object') { new Set([...Object.keys(a), ...Object.keys(b)]).forEach((k) => walk(a[k], b[k], path + '.' + k, out)); return; }
  if (JSON.stringify(a) !== JSON.stringify(b)) out.push(path + ':  old=' + JSON.stringify(a) + '  new=' + JSON.stringify(b));
};
(async () => {
  const [o, n] = await Promise.all([post(OLD_URL, 'text/plain;charset=utf-8'), post(NEW_URL, 'application/json')]);
  delete o.now; delete n.now;
  if (!o.ok || !n.ok) { console.log('old:', o.ok ? 'ok' : o.error, '| new:', n.ok ? 'ok' : n.error); process.exit(2); }
  const diffs = []; walk(o, n, '', diffs);
  if (!diffs.length) console.log('SAME. ' + (o.exams || []).length + ' exams, identical in old and new.');
  else { console.log(diffs.length + ' difference(s):'); diffs.slice(0, 40).forEach((d) => console.log(' ' + d)); process.exit(3); }
})().catch((e) => { console.error(e.message); process.exit(1); });
