# Exam API, stage 2b (read-only)

Only the teacher sign-in and the exam list (`action: examt`, `op: list`) are on the new backend. Everything else answers
"This action is not on the new backend yet." No page calls it yet, so the live site is unchanged.

Vercel (Project > Settings > Environment Variables, tick Production, Preview and Development):
- `DATABASE_URL`  the Supabase Session pooler string, with the real password in place of [YOUR-PASSWORD]
- `CODE_PEPPER`   the same value as in Apps Script > Project Settings > Script properties

Never paste either value in chat, in a page, or in the repo.

Supabase SQL editor, run once each: `exam-schema.sql`, `identity-schema.sql`, `api-schema.sql`.

Rule values copied from Apps Script live in `api/_lib/config.js` (term, grade bands, weights). Change them in both places.
