# Public UTME weekend mock: setup

Page: `utme-mock` (frontend/utme-mock.html). Backend: `PublicMock.gs`.

1. Apps Script: add `PublicMock.gs` as a **new file**, replace `Code.gs`, Deploy > Manage deployments > New version.
2. The mock uses the same `AcademyMockBank` tab as the Academy Sunday mock (the 12 question packs). Check it has questions:
   menu "Academy mock: question bank status". Each weekend needs English 60 and 40 for each other subject.
3. Optional: run `publicMockSweepSetup` once (editor Run button). It marks, every hour, anyone who left without submitting.
4. Push `utme-mock.html` and `sitemap.xml` to Vercel.

How it runs
- Open from Saturday 9:00 to Sunday 21:00 (Africa/Lagos, set `PM_OPEN_HOUR` and `PM_LAST_START_HOUR` at the top of PublicMock.gs). 120 minutes once started.
- Nothing to build each week: the first person to start builds the weekend's paper (frozen in `PublicMockQs`), taking the least-used questions.
- Tabs created for you: `PublicMockPeople` (every registrant: name, phone, email, a ready list of admission leads), `PublicMockAttempts` (scores, tab switches), `PublicMockWeeks`, `PublicMockQs`.
- Answers and explanations open to each candidate after Sunday night. The score shows at once.
- Limits: 600 registrations per 10 minutes, 8 per phone per 10 minutes, 300 result emails a day.
