/**
 * WaitlistGroup.gs : a WhatsApp message link for everyone still waiting, so the group link can reach people the email did not.
 *
 * The waitlist already emails the group link once to each family (Waitlist.gs, column GroupSent). Email does not always arrive, so this adds
 * a one-tap WhatsApp link per family. Run waitlistGroupLinks, open the Waitlist tab, and tap the link in the GroupWhatsApp column on each row.
 * The message is already written: it greets the parent, names the student and carries the group link.
 */
function waitlistGroupLinks() {
  const sh = wl_sheet_(), last = sh.getLastRow();
  if (last < 2) return wlg_say_('The waitlist is empty.');
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  let c = head.indexOf('GroupWhatsApp') + 1;
  if (!c) { c = head.length + 1; sh.getRange(1, c).setValue('GroupWhatsApp').setFontWeight('bold'); }
  const rows = sh.getRange(2, 1, last - 1, WL_HEAD.length).getValues(), col = function (h) { return WL_HEAD.indexOf(h); };
  const out = [];
  let made = 0, nophone = 0;
  rows.forEach(function (r) {
    if (String(r[col('Status')]) !== 'Waiting') { out.push(['']); return; }
    const phone = String(r[col('WhatsApp')] || '').trim();
    if (phone.replace(/\D/g, '').length < 10) { out.push(['No WhatsApp number']); nophone++; return; }
    const msg = 'Assalaamu alaykum ' + String(r[col('ParentName')] || '').trim().split(' ')[0] + '. This is ' + SCHOOL_NAME + '. ' + String(r[col('StudentName')] || 'Your child') +
      ' is on our Madrasah waitlist. Please join our waitlist group on WhatsApp, where we share updates about places: ' + WL_GROUP_LINK + ' . Jazakumullahu khayran.';
    out.push([waLink_(phone, msg)]); made++;
  });
  sh.getRange(2, c, out.length, 1).setNumberFormat('@').setValues(out);
  return wlg_say_('Made ' + made + ' WhatsApp link' + (made === 1 ? '' : 's') + ' in the GroupWhatsApp column of the Waitlist tab.' + (nophone ? ' ' + nophone + ' row' + (nophone === 1 ? ' has' : 's have') + ' no usable number.' : ''));
}
function wlg_say_(m) { console.log(m); try { ss_().toast(m, 'Waitlist', 10); } catch (e) {} return m; }

// ===== END OF WaitlistGroup.gs =====
