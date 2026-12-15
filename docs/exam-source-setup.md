# Stage 5: report cards, resits and the Owner/Dean exam panel on the new database

Nothing here changes anything until the script property `EXAM_SOURCE` is set to `new`.

## What it does
- `/api/exam-admin` (Vercel): for Apps Script only. It needs the same `EXAM_SYNC_SECRET` as the sheet sync.
- `ExamSource.gs` (Apps Script): puts the new database in front of: the term report (so **Term report cards** use the new marks), the Owner's resit list, the resit count on the Owner dashboard, resit approve/decline, and every exam action in the Owner and Dean exam panels (list, detail, allow a resit, make live or draft, camera photos).
- `Dean.gs`: the five calls in `exam_panel_` now go through ExamSource.gs. With `EXAM_SOURCE` unset they run the old sheet functions exactly as before.
- `scripts/patch-exam-source.js`: renames four functions in `Exams.gs` to `...Sheet_`. Safe to run twice.
- Every level uses the new database, Rabi'ah Ibtida'iyyah and the Shahaadah exam included. To keep a level on the sheet, add its key to `EXS_PROTECTED_LEVELS` (ExamSource.gs) and `EX_PROTECTED_LEVELS` (api/_lib/config.js).
- A failed report is an error, never an old report from the sheet, so a parent never gets stale marks.

## Switch day (later), in this order
1. Stop the sheet sync: run `examSyncStop`.
2. Vercel: set `EXAM_API_WRITES` to `1`, push a new commit.
3. Apps Script: set the script property `EXAM_SOURCE` to `new`.
4. Set `MODE = 'all'` in `js/exam-backend.js`, push.
To go back: delete `EXAM_SOURCE`, set `MODE = 'old'`, remove `EXAM_API_WRITES`.
