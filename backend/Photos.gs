/** Photos.gs: a profile photo for every student, in any programme.
 *
 *  Sheet tab (made automatically): StudentPhotos
 *    Programme, StudentID, Photo, Updated
 *
 *  The photo is a small square JPEG (about 240 px) sent as a data URL by the dashboard. It is shown on the student's own
 *  portal, and to teachers and the Owner beside the exam camera photos so they can match the two.
 *
 *  Actions (student, with ID + access code, the same login as the dashboard):
 *    photo_get    -> { ok, photo }
 *    photo_set    -> { ok, photo }      photo = "data:image/jpeg;base64,..."
 *    photo_clear  -> { ok }
 */
const PH_TAB = 'StudentPhotos', PH_HEAD = ['Programme', 'StudentID', 'Photo', 'Updated'], PH_MAX_CHARS = 42000;

function ph_table_() { tchEnsure_(ss_(), PH_TAB, PH_HEAD); return table_(PH_TAB); }

/* Who is asking? Madrasah and TBC students sign in through auth_, Academy and Skills students through acd_auth_. */
function ph_who_(p) {
  const prog = String(p.programme || 'madrasah').toLowerCase();
  if (prog === 'academy' || prog === 'skills') {
    const a = acd_auth_(prog === 'academy' ? 'AcademyStudents' : 'SkillsStudents', 'StudentID', { id: p.id, code: p.code });
    return a.error ? { error: a.error } : { id: String(a.row.StudentID).trim(), prog: prog };
  }
  const a = auth_(p.id, p.code);
  return a.error ? { error: a.error } : { id: String(a.st.StudentID).trim(), prog: 'madrasah' };
}
function ph_row_(t, id) { return t.rows.filter(function (r) { return key_(r.StudentID) === key_(id); })[0]; }

/* for staff screens: the profile photo of one student, or '' */
function ph_photoOf_(id) {
  try { const r = ph_row_(ph_table_(), id); return r ? String(r.Photo || '') : ''; } catch (e) { return ''; }
}

function photoRequest(p) {
  try {
    const w = ph_who_(p);
    if (w.error) return { ok: false, error: w.error };
    const act = String(p.action || '');
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      const t = ph_table_(), row = ph_row_(t, w.id);
      if (act === 'photo_get') return { ok: true, photo: row ? String(row.Photo || '') : '' };
      if (act === 'photo_clear') { if (row) put_(t, row._row, 'Photo', '', true); return { ok: true, photo: '' }; }
      if (act !== 'photo_set') return { ok: false, error: 'Unknown action.' };
      const img = String(p.photo || '');
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(img)) return { ok: false, error: 'Please choose a photo (JPEG or PNG).' };
      if (img.length > PH_MAX_CHARS) return { ok: false, error: 'That photo is too large. Please choose a smaller one.' };
      const now = ex_fmt_(ex_now_(), true);
      if (row) { put_(t, row._row, 'Photo', img, true); put_(t, row._row, 'Updated', now, true); put_(t, row._row, 'Programme', w.prog, true); }
      else append_(t, { Programme: w.prog, StudentID: w.id, Photo: img, Updated: now }, ['Programme', 'StudentID', 'Photo', 'Updated']);
      return { ok: true, photo: img };
    } finally { lock.releaseLock(); }
  } catch (err) {
    console.error(err);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}
