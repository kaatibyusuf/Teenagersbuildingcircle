/* PortalWrites.gs: receives work that the new backend (Vercel and Supabase) saved first, and records it in the sheet.
 *
 * Today this carries one kind of write:
 *   submission   a student's note and/or link for an assignment (the same row submit_ in Code.gs writes).
 * It is called only by the website's server, with the same secret as card payments (script property CARD_SECRET = APPS_SCRIPT_SECRET in Vercel).
 * It is safe to receive the same write twice: it updates the student's row for that assignment instead of adding another.
 *
 * Setup:
 *   1. Add this as a new script file named PortalWrites (Code.gs routes the action portalWrite to it).
 *   2. Deploy → Manage deployments → edit (pencil) → Version: New version → Deploy. The web app URL stays the same.
 */
function portalWriteFromRequest(p) {
  const secret = PropertiesService.getScriptProperties().getProperty('CARD_SECRET');
  if (!secret || !same_(String(p.secret || ''), secret)) return { ok: false, error: 'Not allowed' };
  if (String(p.kind || '') === 'submission') return pw_submission_(p);
  return { ok: false, error: 'Unknown kind.' };
}

function pw_submission_(p) {
  const aid = String(p.assignmentId || '').trim(), id = key_(p.studentId);
  if (!aid || !id) return { ok: false, error: 'Missing assignment or student.' };
  const note = String(p.note || '').trim().slice(0, 2000), link = String(p.link || '').trim().slice(0, 500);
  if (!note && !link) return { ok: false, error: 'Nothing to record.' };
  if (link && !/^https?:\/\//i.test(link)) return { ok: false, error: 'The link must start with http:// or https://' };
  const when = p.submittedAt ? new Date(p.submittedAt) : new Date();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (!table_('Students').rows.some(function (r) { return key_(r.StudentID) === id; })) return { ok: false, error: 'No such student.' };
    if (!table_('Assignments').rows.some(function (r) { return String(r.AssignmentID).trim() === aid; })) return { ok: false, error: 'No such assignment.' };
    const t = table_('Submissions');
    const ex = t.rows.filter(function (r) { return String(r.AssignmentID).trim() === aid && key_(r.StudentID) === id; })[0];
    if (ex) {
      if (ex.Score !== '' && ex.Score != null) return { ok: true, duplicate: true };   // already marked: the mark is not undone
      put_(t, ex._row, 'Submitted', isNaN(when.getTime()) ? new Date() : when); put_(t, ex._row, 'Note', note, true); put_(t, ex._row, 'Link', link, true);
      return { ok: true, duplicate: String(ex.SubmissionID) === String(p.submissionId || '') };
    }
    append_(t, { SubmissionID: String(p.submissionId || '').trim() || 'S-' + Utilities.getUuid().slice(0, 8).toUpperCase(), AssignmentID: aid, StudentID: id, Submitted: isNaN(when.getTime()) ? new Date() : when, Note: note, Link: link }, ['Note', 'Link']);
  } finally { lock.releaseLock(); }
  return { ok: true };
}

/* end of PortalWrites.gs */
