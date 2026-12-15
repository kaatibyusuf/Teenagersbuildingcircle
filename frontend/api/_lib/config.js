'use strict';
// Constants copied from Exams.gs and Code.gs. If one of them changes in Apps Script before the switch, change it here too.
const WAT_MS = 3600000;                                         // West Africa Time = UTC+1, no daylight saving
const at = (text) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text); return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - WAT_MS; };
module.exports = {
  WAT_MS, at,
  EX_LATE_MINUTES: 15, EX_DEFAULT_WINDOW_HOURS: 24, EX_MAX_STRIKES: 3, EX_GRACE_SECONDS: 45, EX_DEFAULT_PASS: 50,
  EX_MAX_QUESTIONS: 300, EX_OPEN_UNTIL_TEXT: '22 December 2026', EX_MAX_WRITTEN_CHARS: 3000, EX_DEVICE_IDLE_SECONDS: 120, EX_BLOCK_OVERDUE: true, EX_RESIT_MAX_CHARS: 300,
  EX_REMARK: { A: 'Excellent', B: 'Very good', C: 'Good', D: 'Fair', E: 'Weak', F: 'Fail' }, EX_OPEN_LEVELS: ['rabiahibtidaiyah'], EX_PROTECTED_LEVELS: [],           // levels that always stay on Apps Script (their requests get useOld). Empty: every level uses the new backend. Example: ['rabiahibtidaiyah']
   EX_OPEN_UNTIL: '2026-12-23T00:00',
  EX_HARD_STOP: '2026-12-22T23:59', EX_EXAMS_FROM: '2026-12-01',
  EX_WEIGHTS: { CA1: 20, CA2: 20, Exam: 60 },
  LOCKOUT_TRIES: 5, LOCKOUT_SECONDS: 900,
  SCHOOL_TERM: { Name: 'Second Semester', Session: '2026/2027', Hijri: '1448/1449 AH',
    NameAr: 'الفصل الدراسي الثاني', SessionAr: '٢٠٢٦/٢٠٢٧', HijriAr: '١٤٤٨/١٤٤٩ هـ' },
  BANDS: [['A', '90-100'], ['B', '79-89'], ['C', '60-78'], ['D', '50-59'], ['E', '49'], ['F', '0-48']]
};
