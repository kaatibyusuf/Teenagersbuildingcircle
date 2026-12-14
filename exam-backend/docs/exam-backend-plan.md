# Exam portal: new backend plan

Decisions (Abdulsamad, 14 Dec 2026): Supabase Postgres + Vercel functions. Run side by side with Google Sheets first. Rābiʿah Ibtidāʾiyyah and the Shahaadah exam stay on Apps Script until the very end.

## Stage 1 (this package): the database and the copy of the data
- `supabase/exam-schema.sql`: the tables for exams, questions, sittings, oral marks, resits, gradebook, credit units.
- `backend/ExamExport.gs`: read-only export of the exam tabs from the sheet into one JSON file in Drive (camera pictures are left out).
- `scripts/import-exams.js`: loads that file into Supabase. Safe to run again; it updates rows and never duplicates.
Nothing on the live site changes in this stage. Exams still run from Apps Script.

## Stage 2: the API (Vercel functions in `frontend/api/`)
Same actions as `examsRequest` and `examtRequest` today (student: list, start, save answers, submit; teacher: list, save, state, mark, resit, gradebook), with the same rules: server clock, one attempt, device lock, strikes, 45 s grace, fees check, hard stop.
- Sign-in: the same Teacher ID / Student ID and access code as now. Access codes are checked against the stored protected codes, so no one gets a new password.
- The database is reached only from the server, with the service key kept in Vercel's environment settings. The key is never put in a page.

## Stage 3: run side by side
- Copy the data again just before the test (the import is repeatable).
- A setting in the page chooses which backend the exam pages call, so it can be switched back at once.
- Teachers try it on a few exams first; compare results with Apps Script.

## Stage 4: switch and keep a view for teachers
- Switch all non-protected exams. Keep a simple admin screen so nothing has to be fixed by hand in a spreadsheet.

## Stage 5: last
- Move Rābiʿah Ibtidāʾiyyah and Shahaadah, including their open-sitting rules, after everything else is proven.
