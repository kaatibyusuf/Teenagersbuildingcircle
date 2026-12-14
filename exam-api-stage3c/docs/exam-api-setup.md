# Exam API, stage 3c (teacher and student sides, scores book)

Teacher sign-in and these actions are on the new backend (`action: examt`):
- read: `list`, `exam`, `detail`, `sitting`, `book`
- change: `save`, `state`, `delete`, `mark`, `oral`, `gscore`, `units`, `grant`

Student side (`action: exams`), same sign-in as the portal, same fee lock:
- read: `list`, `result`, `report`
- change: `start`, `save`, `submit`, `flag` (three strikes), `snap` (camera photos), `resit`

Run `supabase/student-schema.sql` once in the Supabase SQL editor (it adds the camera photo table).

Still on Apps Script only: the teacher's camera-photo view (`snaps`) and the Owner's resit approval.
Reading `detail` and `book` also closes sittings whose time has run out, exactly as the old code does.

Changes are OFF by default, for teachers and students alike. They only work when the Vercel variable `EXAM_API_WRITES` is `1`.
Leave it unset until you switch exams over. Until then the sheet is the master copy and the pages do not call this.

Vercel variables (Settings > Environment Variables, all environments):
- `DATABASE_URL`  Supabase Session pooler string, letters-and-numbers password, no quote marks
- `CODE_PEPPER`   same value as in Apps Script Script properties
- `EXAM_API_WRITES`  leave unset for now

Rule values copied from Apps Script live in `api/_lib/config.js`. Change them in both places.

Refreshing the copy from the sheet: run `examExport`, then `node scripts/import-exams.js <file>`.
The import adds and updates rows. It does not remove an exam or question you deleted in the sheet.
