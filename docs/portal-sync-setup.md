# Portal copy: Owner dashboard numbers on the new database

What this adds (nothing changes for users yet):
- `supabase/portal-schema.sql`: two tables, `sheet_mirror` (a copy of chosen tabs) and `mirror_tabs`.
- `api/portal-sync.js`: receives the copies from Apps Script. Same secret as the exam sync (`EXAM_SYNC_SECRET`).
- `backend/PortalSync.gs`: sends the tabs (only the ones that changed) every minute.
- `api/owner.js`: the Owner dashboard numbers, built from the copy. Not used by owner.html yet.
- `backend/PortalParity.gs`: compares the sheet's dashboard with the new one.

Copied tabs: Students, AcademyStudents, SkillsStudents, Payments, AcademyPayments, SkillsPayments, Enrolments, Referrers, Referral earnings,
Waitlist, Subscribers, Newsletter, Card payments, WhatsApp enquiries, Owners.
Never copied: bank details (BankName, AccountNumber, AccountName), and access codes of anyone except the Owners (those only in protected form).

Steps
1. Supabase SQL editor: run `supabase/portal-schema.sql`.
2. Push the new files in `frontend/api/` and wait for the newest Vercel deployment to be Ready.
3. Apps Script: add `PortalSync.gs`, `PortalParity.gs` (it needs `ExamParity.gs`, already added). Run `portalSyncNow`, then `portalSyncSetup`.
4. Run `portalParityCheck`. The log should say `Differences: 0`.

Not on the new database yet (the page keeps getting these from Apps Script): staff pay, sponsorships, testimonials, trial classes, placement tests,
progress reports, the email allowance, referral bank details. All actions that change data (mark paid, confirm an enrolment, and so on).

## Dean panel (dean.html)
- `api/dean.js`: the Dean dashboard numbers (overview, enrolments, payments, who owes, students), built from the same copy. Sign-in uses the `Deans` tab.
- `js/dean-backend.js`: ships on `'old'` (nobody notices). Your own browser can try it with `localStorage.setItem('dean-backend','fast')` (undo with `'old'`).
- `PortalSync.gs` now also copies the `Deans` tab: only the protected access code (`h1$...`) is sent. The Dean's email and Telegram are not sent.
  After adding the file, run `portalSyncAll` once so the new tab goes across, then `deanParityCheck` (expect `Differences: 0`).
- A Dean whose code is not yet protected simply signs in through Apps Script as before.
- `api/owner.js` also changed: an enrolment that already has a Student ID or a confirmed payment no longer shows as waiting (this matches `Owner.gs`). Run `portalParityCheck` again.
Not on the new database yet for the Dean: free class bookings, placement tests, stories, progress reports, exams, and everything that changes data.

## Staff portal and Staff registrations page
- `api/staff.js`: the staff member's first screen (`st_me`) and the owner's two lists (`st_admin_list`, `st_admin_logs`). Staff sign in with a protected code; the owner with the Owner code.
- `js/staff-backend.js`: ships on `'old'`. Try it in your own browser: `localStorage.setItem('staff-backend','fast')` (undo with `'old'`).
- `PortalSync.gs` now also copies `StaffRegistry` (protected code only; the staff email and phone are copied, because the owner list shows them) and `StaffLog`
  (not in the sheet until the first work-log entry: "Tabs not found" for it is normal). Run `portalSyncAll` once, then `staffParityCheck`.
- Not on the new database: registering, adding a work-log entry, approve / decline / new code, the public ID check page (`staff-verify`), and the ID card itself
  (its check code is made with a secret that stays in Apps Script). In `fast` mode the card tab says "Loading your card…" until Apps Script answers.
- `api/staff.js` holds a copy of the role list (`ST_ROLES` in Staff.gs). When a role is added, change both; `staffParityCheck` shows a difference if they drift.

## Madrasah student dashboard (dashboard.html)

What the new database carries on the first screen: the student card, hifdh, murajaah, results, materials, assignments (without voice answers), payments and the plan track.
What still comes from Apps Script, and fills in a moment later: announcements, timetable (and so "next class" when none is set on the student), recordings, the daily routine, the personal note.

- Extra tabs copied: Hifdh, Murajaah, Results, Materials, Assignments, Submissions. The Students tab now also sends each student's **protected** access code (`h1$...`). A plain, old-style code is never sent.
- A student whose fee is overdue, or whose code has not been copied (an old plain code), is not answered by the new database. Apps Script handles them exactly as before, including the pay-now screen.
- The student's own time zone is sent, so "overdue" and "due soon" follow their day, as in Apps Script.
- Router `js/student-backend.js` ships on `'old'`. Try it in one browser: `localStorage.setItem('student-backend','fast')`. Go back with `'old'`.
- The student shelf (student-library.html) uses the same router and sign-in; the Library tab is copied too.
- Check it on your real data: run `studentParityCheck` in Apps Script (compares up to 30 active students; pass a number for more, e.g. `studentParityCheck(60)`).

## Academy student dashboard (academy-dashboard.html)

`api/academy.js` answers the first screen from the copy: the student card, class links and classes, mocks, reading target, attendance, tasks, CBT list, 30-day leaderboard, family and families, the Sunday mock board, announcements and payments.
Still on Apps Script, filling in a moment later: the personal note. Everything that changes data (reading target, task answers, CBT start and submit, family posts) stays on Apps Script.

- Extra tabs copied: AcademyTutors, AcademyMocks, AcademyReading, AcademyAnnouncements, AcademyAttendance, AcademyTasks, AcademyTaskSubmissions, AcademyTests, AcademyAttempts, AcademyGroups, AcademyFamilies, AcademyFamilyPosts, AcademySessions.
- **AcademyStudents now sends each student's protected access code** (`h1$...`), like Students. A plain, old-style code is never sent; that student signs in through Apps Script as before.
- Never copied: each student's CBT answers (the `Answers` column), the question bank and question keys (AcademyQuestions, AcademyMockBank).
- A student whose fee is overdue, or whose code was not copied, is answered by Apps Script (including the pay-now screen).
- Students sign in with the Student ID or the matric number, as before. Wrong tries are counted separately on the new side (prefix `A:`), 5 tries then 15 minutes.
- After pasting `PortalSync.gs` and `PortalParity.gs`, run `portalSyncAll` once, then `academyParityCheck` (expect `Differences: 0`; pass a number for more students, e.g. `academyParityCheck(60)`).

## Academy mentor portal (academy-tutor.html)

- New function `/api/academy-tutor` answers the mentor's sign-in screen (students, tasks and submissions, tests, families and boards, classes, register). Everything that saves still goes to Apps Script.
- `AcademyTutors` is now a sign-in tab: a mentor's access code is copied only in its protected form (`h1$...`). A mentor whose code is not protected is answered by Apps Script. Mentor email and WhatsApp are now copied too (the admin forms show them); see the admin section below.
- After pasting `PortalSync.gs` and `PortalParity.gs`: run `portalSyncAll`, then `academyTutorParityCheck` (expect "Differences: 0").
- Rollback: set `MODE` to `'old'` in `js/academy-backend.js` and push, or in one browser `localStorage.setItem('academy-backend','old')`.

## Academy admin portal (academy-admin.html)

- New function `/api/academy-admin` answers the admin's sign-in screen (reports, students, removed students, mentors, families and boards, class groups, payments). Everything that saves, the mock analytics tab and the read-only student view stay on Apps Script.
- `AcademyAdmins` is now a sign-in tab: an admin's access code is copied only in its protected form (`h1$...`); an admin whose code is not protected is answered by Apps Script. The admin's own email is never copied.
- Mentor email and WhatsApp are copied now (the admin's mentor form shows them). Student email and WhatsApp were already copied.
- Wrong tries are counted separately on the new side (prefix `AA:`), 5 tries then 15 minutes.
- After pasting `PortalSync.gs` and `PortalParity.gs`: run `portalSyncAll`, then `academyAdminParityCheck` (expect "Differences: 0").
- Rollback: set `MODE` to `'old'` in `js/academy-backend.js` and push, or in one browser `localStorage.setItem('academy-backend','old')`.

## Madrasah announcements

- The `Announcements` tab is now copied, and `/api/student` answers the student's notices (the same rules as `ann_ok_` and `ann_extra_`: All, Madrasah, level, student ID, "-ID" exclusions, and "One-Year Hifdh" for students on a one-year plan). Newest first, 20 at most.
- `studentParityCheck` now compares announcements too. After pasting `PortalSync.gs` and `PortalParity.gs`: run `portalSyncAll`, then `studentParityCheck` (expect "Differences: 0").
- If `ann_extra_` in Code.gs ever changes, change `annExtra` in `frontend/api/student.js` the same way.

## Madrasah admin and TBC admin portals

`admin.html` and `tbc-admin.html` now show their first screen from the new database (`/api/admin`), the same way the other portals do.

- Answered on the new side: sign-in only (`admin_login`, `tbca_login`). It returns students, teachers, levels and the 8 latest payments. Confirming a payment, assigning students and changing a code stay on Apps Script, and its answer replaces the first screen.
- Both portals sign in on the Admins tab and share one lockout (key `AD:`), as in Apps Script. An admin whose code is not protected yet is answered by Apps Script.
- New tabs copied: `Admins` (protected code only, email never) and `Teachers` (no email; its protected codes were added with the Teacher portal).
- If you edit `ADMIN_LEVELS` in Admin.gs or `TBC_COHORTS` in TBC.gs, change `LEVELS` or `COHORTS` at the top of `api/admin.js` too.
- Check: run `portalSyncAll`, then `adminParityCheck`. Expect "Differences: 0."
- Back out: set `MODE = 'old'` in `js/admin-backend.js` and push.

## Parent view

`parent.html` now shows its first screen from the new database (`/api/parents`), the same way the other portals do.

- Answered on the new side: sign-in and the child's page (`par_view`) for **Madrasah and Academy** children. Teenagers Building Circle and Skills School children are answered by Apps Script until those programmes move. Changing the parent code (`par_change`) stays on Apps Script.
- New tab copied: `Parents` (protected code only; the parent's email and WhatsApp are never copied). A parent whose code is not protected yet, or whose child is not found in the Madrasah or Academy tabs, is answered by Apps Script without counting a wrong try.
- Wrong tries are counted per child ID under the key `PA:` (5 tries, then 15 minutes).
- If `PAR_LABEL` or the page rules in Parents.gs change, change `api/parents.js` the same way. `api/student.js` and `api/academy.js` now export the pieces `parents.js` reuses.
- Check: run `portalSyncAll`, then `parentsParityCheck`. Expect "Differences: 0."
- Back out: set `MODE = 'old'` in `js/parents-backend.js` and push.

## Teacher portal

`teacher.html` now shows its first screen from the new database (`/api/teacher`), the same way the other portals do.

- Answered on the new side: sign-in only (`teacher_login`). It returns the teacher's students, hifdh, murajaah, results, attendance, assignments with each student's submission, and notices. Everything that changes data (attendance, results, assignments, marking, recitations, code changes) and listening to a recording stay on Apps Script.
- The recitation list and the voice answers on submissions now come from the copied `Recordings` tab (see Recordings.gs: `rec_forTeacher_`, `rec_assignMapAll_`). Listening to a recording stays on Apps Script.
- New tabs copied: `Attendance`, and the `Teachers` access codes (protected form only, no email). A teacher whose code is not protected yet is answered by Apps Script without counting a wrong try. Wrong tries are counted under the key `TC:` (5 tries, then 15 minutes).
- If the teacher rules in Teacher.gs or `tchNotices_` in Notices.gs change, change `api/teacher.js` the same way.
- Check: run `portalSyncAll`, then `teacherParityCheck`. Expect "Differences: 0."
- Back out: set `MODE = 'old'` in `js/teacher-backend.js` and push.

## Madrasah student page: timetable, recitations and routine

The Madrasah student dashboard now also gets the **timetable**, the **recitation list** and the **daily routine** from the new database. Only the personal note (StudentNote.gs) still comes from Apps Script.

- New tabs copied: `Timetable`, `Routine`, `Recordings` (the recording's `FileID` and `Mime` are never copied, so nobody can open a recording from the database).
- Rules ported into `api/student.js`: timetable by group and level, recitations (recordings handed in for an assignment are left out, as in `rec_forStudent_`) limited to 3600 seconds and 30 MB, newest first, 30 shown; routine with the 14-day strip, streak, best streak and full days.
- Check: run `portalSyncAll`, then `studentParityCheck`. Expect "Differences: 0." Only the note is left out of that comparison.
- Back out: set `MODE = 'old'` in `js/student-backend.js` and push.

## TBC student page (tbc-dashboard.html)

`tbc-dashboard.html` now shows its first screen from the new database (`/api/tbc`), the same way the other portals do.

- Answered on the new side: sign-in only (`tbc_login`). It returns sessions, pillars, results, attendance, announcements and the payment state. Guides (signed links) and the personal note load from Apps Script a moment later.
- TBC students share the lockout key `M:` with Madrasah students, as in Apps Script. A student whose fee is overdue, or whose code is not protected yet, is answered by Apps Script without counting a wrong try. A Madrasah student who signs in here gets the same message as before.
- New tabs copied: `Pillars`, `TBCSessions`.
- If `TBC_PILLARS` or `TBC_START` change in TBC.gs, change `api/tbc.js` the same way.
- Check: run `portalSyncAll`, then `tbcParityCheck`. Expect "Differences: 0." (students with an overdue fee are skipped; guides and note are left out).
- Back out: set `MODE = 'old'` in `js/tbc-backend.js` and push.

## Librarian portal (librarian.html)

`librarian.html` now shows its first screen from the new database (`/api/librarian`), the same way the other portals do.

- Answered on the new side: sign-in only (`lb_login`). It returns every library item (hidden ones too), the levels, the subjects and the types. Saving, showing or hiding an item, the link check, the library card check and changing the code stay on Apps Script, and its answer replaces the first screen.
- New tab copied: `Librarians` (protected code only). A librarian whose code is not protected yet is answered by Apps Script without counting a wrong try. Wrong tries are counted under the key `LB:` (5 tries, then 15 minutes).
- While any library row has no `ItemID` (rows added by hand), Apps Script answers, because it gives those rows their ID.
- The levels come from `LEVELS` in `api/admin.js`. If `ADMIN_LEVELS` in Admin.gs changes, change it there.
- Check: run `portalSyncAll`, then `librarianParityCheck`. Expect "Differences: 0." (it gives any row without an ID its ID, as signing in does).
- Back out: set `MODE = 'old'` in `js/librarian-backend.js` and push.

## Enrolment status page (admission-status.html)

The public enrolment status page now asks the new database first (`/api/admissions`).

- A matching reference and contact is answered at once from the copied `Enrolments` tab. Anything that does not match is asked of Apps Script, which has the last word, because the newest enrolment can be a minute behind.
- Wrong tries are counted here too: 5 per reference (key `ADM:<ref>`) and 80 across the site (key `ADM:ALL`), per 15 minutes, as in Apps Script. Format mistakes are not counted.
- Only the first name, the plan and the dates are returned. Notes, amounts, contacts and logins never leave the database.
- Check: run `portalSyncAll`, then `admissionsParityCheck`. It compares up to the 60 newest enrolments that have an email or phone on file. Expect "Differences: 0."
- Back out: set `MODE = 'old'` in `js/admissions-backend.js` and push.

## Skills School portals (skills-dashboard.html, skills-tutor.html, skills-admin.html)

- New function `/api/skills` answers sign-in (`sk_login`, `skt_login`, `ska_login`) for students, tutors and admins: the student's card, projects, attendance, announcements, curriculum and payments; the tutor's students and projects; the admin's students, tutors, payments and curriculum. Everything that saves (project submissions, marking, attendance, classes, completing a course, payments, assigning, curriculum, code changes) still goes to Apps Script.
- New copied tabs: SkillsTutors, SkillsAdmins, SkillsProjects, SkillsSubmissions, SkillsAttendance, SkillsAnnouncements, SkillsCurriculum. SkillsStudents, SkillsTutors and SkillsAdmins are sign-in tabs: a code is copied only in its protected form (`h1$...`). Tutor email and WhatsApp, and admin email, are never copied.
- A student whose fee is overdue, or anyone whose code was not copied, is answered by Apps Script (including the pay-now screen). The personal note stays on Apps Script.
- Wrong tries are counted separately on the new side (prefixes `SK:`, `SKT:`, `SKA:`), 5 tries then 15 minutes.
- Rules changed on the old side must be ported: `SK_COURSES` and `SK_COHORTS` in Skills.gs <-> `COURSES` and `COHORTS` at the top of `api/skills.js`.
- After pasting `PortalSync.gs` and `PortalParity.gs`: run `portalSyncAll`, then `skillsParityCheck` (expect "Differences: 0"; pass a number for more people).
- Rollback: set `MODE` to `'old'` in `js/skills-backend.js` and push, or in one browser `localStorage.setItem('skills-backend','old')`.
