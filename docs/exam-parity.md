# Checking the new exam database against the sheet

1. In Apps Script add the file `ExamParity.gs` (new file, paste the contents).
2. Run `examParityCheck`. It first refreshes the copy (`examSyncNow`), then compares, for the sheet and the new database:
   the exam list, every exam's detail, every score book (term x level) and every student's term report.
3. Read the log:
   - `Differences: 0` and "All the same": the new database agrees with the sheet.
   - `DIFF  ...` lines: the first place each pair differs (what the sheet says, what the new database says).
   - "paused at": it ran out of time. Run it again and it carries on. `examParityReset` starts over.
4. A difference right after someone edited the sheet is normal (the copy lags about a minute). Run `examSyncNow`, then `examParityReset`, then check again.

It only reads. It changes nothing in the sheet or in the new database.
Needs `ExamSource.gs` (already added) and the patched `Exams.gs`.
