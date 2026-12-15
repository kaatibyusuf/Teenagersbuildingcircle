# Stage 5: report cards and the Owner's resits on the new database

Nothing here changes anything until the script property `EXAM_SOURCE` is set to `new`.

## What it does
- `/api/exam-admin` (Vercel): for Apps Script only. It needs the same `EXAM_SYNC_SECRET` as the sheet sync.
- `ExamSource.gs` (Apps Script): puts the new database in front of four old functions: the term report (so **Term report cards** use the new marks), the Owner's resit list, the resit count on the Owner dashboard, and resit approve/decline.
- `scripts/patch-exam-source.js`: renames those four functions in `Exams.gs` to `...Sheet_`. Safe to run twice.
- Rabi'ah Ibtida'iyyah students (and the Shahaadah exam) always use the sheet.
- A failed report is an error, never an old report from the sheet, so a parent never gets stale marks.

## Still to do (needs Dean.gs)
The Owner/Dean exam panel (`exam_panel_`: exam list, detail, allow a resit, state, camera photos) still uses the sheet. `/api/exam-admin` already has the part for it (`part: "op"`) and `exs_adminOp_` in ExamSource.gs calls it. Wiring it needs `Dean.gs`.

## Switch day (later), in this order
1. Stop the sheet sync: run `examSyncStop`.
2. Vercel: set `EXAM_API_WRITES` to `1`, push a new commit.
3. Apps Script: set the script property `EXAM_SOURCE` to `new`.
4. Set `MODE = 'all'` in `js/exam-backend.js`, push.
To go back: delete `EXAM_SOURCE`, set `MODE = 'old'`, remove `EXAM_API_WRITES`.
