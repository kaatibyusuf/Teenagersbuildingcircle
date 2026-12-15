# Exam sync and the page switch (stage 4)

## What this adds
- **ExamSync.gs** (Apps Script): every minute, if the sheet changed, it copies the exam tabs, profile photos and camera photos to the new database. It only reads the sheet.
- **/api/exam-sync** (Vercel): receives those copies. It refuses to run once `EXAM_API_WRITES=1`, because from then on the new database is the master copy.
- **snaps** on the new backend: a student's profile photo and camera photos on the teacher page.
- **js/exam-backend.js**: the one place that decides old or new for the two exam pages. It starts on `'old'`, so pushing this changes nothing for anyone.
- **Every level moves**, Rābiʿah Ibtidāʾiyyah and the Shahaadah exam included (decision of 15 Dec). A level can be kept on Apps Script later by adding its key to `EX_PROTECTED_LEVELS` in `api/_lib/config.js` and `EXS_PROTECTED_LEVELS` in ExamSource.gs.

## Modes (in js/exam-backend.js)
| MODE | what happens |
|---|---|
| `'old'` | everything goes to Apps Script, as today |
| `'reads'` | lists, details, results and score books come from the new backend; every change still goes to Apps Script. For two minutes after this browser changes something, reads go to Apps Script too, so a page never shows its own change as missing |
| `'all'` | reads and changes go to the new backend. Only for the switch day (see below) |

Any read that the new backend cannot answer, or answers with an error, is asked again from Apps Script. To go back: set MODE to `'old'` and push.

## Switch day (not now)
1. Stop the sheet sync (run `examSyncStop` in Apps Script).
2. In Vercel set `EXAM_API_WRITES` to `1` and push a new commit so it deploys.
3. Set MODE to `'all'` and push.
After step 2 the sheet no longer receives the new exam changes, so `ReportCards.gs` and the Owner resit panel will not see them until they are moved too.

## What is still on Apps Script
Owner/Dean resit approval. Protected levels (above).
