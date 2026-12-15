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
