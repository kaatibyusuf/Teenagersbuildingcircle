/**
 * AcademyResend.gs : gives chosen Academy students a NEW access code and sends it again.
 *
 * Why a new code: access codes are stored protected, so the old one can never be read back. Sending a login again always means
 * making a new code, and the student's old code stops working.
 *
 * How to use
 *  1. Type the student IDs inside the brackets of ACD_RESEND_IDS below, for example ['AC-0007', 'AC-0012'].
 *  2. Pick acdResendLogins in the function dropdown and click Run.
 *  3. Open View > Logs (or the Execution log) to see who was emailed. Codes are never written to the log.
 *  4. For anyone the email may not reach, the AcademyStudents tab now has a WhatsApp link in the LoginWhatsApp column:
 *     tap it to send the login by WhatsApp. When you have sent them, run acdClearResendLinks to blank that column.
 */
const ACD_RESEND_IDS = [];   // <- the students who need a new code, for example ['AC-0007', 'AC-0012']

function acdResendLogins() {
  const ids = ACD_RESEND_IDS.map(function (x) { return String(x).trim(); }).filter(Boolean);
  if (!ids.length) return acdr_say_('Nothing to do. Type the student IDs into ACD_RESEND_IDS at the top of AcademyResend.gs, save, and run again.');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  const out = [];
  try {
    cr_ensureCols_(ss_().getSheetByName(ACD.Students));
    const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    ids.forEach(function (id) {
      const T = acd_t_(ACD.Students), r = T.rows.filter(function (x) { return key_(x.StudentID) === key_(id); })[0];
      if (!r) { out.push(id + ': not found, skipped'); return; }
      const name = String(r.Name || '').trim();
      if (key_(r.Active) === 'FALSE') { out.push(id + ' ' + name + ': removed student, skipped'); return; }
      const res = acd_resetCode_(ACD.Students, 'StudentID', id, true), c = res.created;
      cr_mark_(ACD.Students, id, 'Re-sent ' + stamp + ' (' + c.emailed + ')');
      const phone = acd_wa_(r.WhatsApp);
      if (phone) {
        const msg = cr_message_(name, id, c.code, ACD_DASHBOARD_URL);
        put_(acd_t_(ACD.Students), acd_t_(ACD.Students).rows.filter(function (x) { return key_(x.StudentID) === key_(id); })[0]._row, 'LoginWhatsApp', 'https://wa.me/' + phone + '?text=' + encodeURIComponent(msg.text));
      }
      out.push(id + ' ' + name + ': new code made, email ' + c.emailed.toLowerCase() + (phone ? ', WhatsApp link ready' : ', no WhatsApp number'));
    });
  } finally { lock.releaseLock(); }
  return acdr_say_(out.join('\n'));
}

/** Blank the WhatsApp login links (they contain the new codes) once you have sent them. */
function acdClearResendLinks() {
  const T = acd_t_(ACD.Students);
  if (T.head.indexOf('LoginWhatsApp') < 0) return acdr_say_('Nothing to clear.');
  let n = 0;
  T.rows.forEach(function (r) { if (String(r.LoginWhatsApp || '').trim()) { put_(T, r._row, 'LoginWhatsApp', ''); n++; } });
  return acdr_say_('Cleared ' + n + ' link' + (n === 1 ? '' : 's') + '.');
}
function acdr_say_(m) { console.log(m); try { ss_().toast(String(m).split('\n')[0], 'Academy logins', 10); } catch (e) {} return m; }

// ===== END OF AcademyResend.gs =====
