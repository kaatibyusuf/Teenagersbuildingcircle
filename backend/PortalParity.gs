/* PortalParity.gs: compares the Owner dashboard (Owner.gs) and the Dean dashboard (Dean.gs) from the sheet with the same pages from the new database. Read only.
 * Run  portalParityCheck  (Owner) or  deanParityCheck  (Dean) from the Apps Script editor after  portalSyncNow. Needs ExamParity.gs (for the comparison) and EXAM_SYNC_SECRET.
 * The parts of the dashboard that are not on the new database yet (staff pay, sponsorships, testimonials, trials, placement tests, progress reports,
 * the email allowance) and bank details are left out of the comparison. */
const PPA_URL = 'https://www.himaayahschools.com/api/owner';
function portalParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const r = UrlFetchApp.fetch(PPA_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'dashboard', secret: secret }), muteHttpExceptions: true });
  let mine; try { mine = JSON.parse(r.getContentText()); } catch (e) { throw new Error('The new database did not answer properly (HTTP ' + r.getResponseCode() + ').'); }
  if (!mine || mine.ok === false) throw new Error((mine && mine.error) || 'The new database could not build the dashboard.');
  const sheet = JSON.parse(JSON.stringify(ow_payload_({ OwnerID: 'PARITY', Name: 'Parity check' })));
  ['mail', 'reports', 'sponsors', 'testimonials', 'trials', 'placement', 'salaries', 'projection'].forEach(function (k) { delete sheet[k]; });
  sheet.referrals.due.forEach(function (d) { delete d.Bank; delete d.AccountNumber; delete d.AccountName; });
  const parts = ['today', 'term', 'kpi', 'months', 'resits', 'sources', 'enquiries', 'active', 'enrol', 'overdue', 'referrals', 'waitlist', 'newsletter', 'attention'], bad = [];
  parts.forEach(function (k) { const d = exp_diff_(JSON.parse(JSON.stringify(sheet[k])), JSON.parse(JSON.stringify(mine[k])), k); if (d) bad.push(d); });
  console.log('Owner dashboard parity: ' + parts.length + ' sections compared. Differences: ' + bad.length + '.');
  bad.forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}

/* The Dean dashboard (dean.html). Same idea; free class bookings, placement tests, stories and progress reports are not on the new database yet and are left out. */
const PPA_DEAN_URL = 'https://www.himaayahschools.com/api/dean';
function deanParityCheck() {
  if (typeof portalSyncNow === 'function') { try { portalSyncNow(); } catch (e) { console.log('Could not refresh the copy first: ' + String(e && e.message || e)); } }
  const secret = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!secret || String(secret).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first.');
  const r = UrlFetchApp.fetch(PPA_DEAN_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ part: 'dashboard', secret: secret }), muteHttpExceptions: true });
  let mine; try { mine = JSON.parse(r.getContentText()); } catch (e) { throw new Error('The new database did not answer properly (HTTP ' + r.getResponseCode() + ').'); }
  if (!mine || mine.ok === false) throw new Error((mine && mine.error) || 'The new database could not build the dashboard.');
  const sheet = JSON.parse(JSON.stringify(dean_payload_({ DeanID: 'PARITY', Name: 'Parity check' })));
  const parts = ['today', 'term', 'me', 'kpi', 'active', 'enquiries', 'enrol', 'overdue', 'waitlist', 'newsletter', 'attention', 'recent', 'payments', 'students', 'owing'], bad = [];
  parts.forEach(function (k) { const d = exp_diff_(JSON.parse(JSON.stringify(sheet[k])), JSON.parse(JSON.stringify(mine[k])), k); if (d) bad.push(d); });
  console.log('Dean dashboard parity: ' + parts.length + ' sections compared. Differences: ' + bad.length + '.');
  bad.forEach(function (l) { console.log('DIFF  ' + l); });
  if (!bad.length) console.log('All the same.');
}
