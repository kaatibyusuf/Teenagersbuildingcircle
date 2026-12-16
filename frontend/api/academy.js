'use strict';
// Vercel function: POST /api/academy. The Academy student dashboard, read from the copy of the sheet in the new database (see portal-sync.js).
// A port of acdStudentPayloadBase_ in Academy.gs (and acm_board_ / acm_standings_ in AcademyMocks.gs). Everything on the first screen comes from the copied tabs:
// the student card, class links and classes, mocks, reading, attendance, tasks, CBT list, leaderboard, family, Sunday mock board, announcements and payments.
// The personal note (ProgrammeNotes.gs) stays on Apps Script: the page fills it in when Apps Script answers.
// Only sign-in and the dashboard are answered here (acd_login). Reading target, task answers, CBT and family posts change data, so they stay on Apps Script.
// A student whose fee is overdue is never answered here (useOld): Apps Script shows the pay-now screen (FeeLock.gs).
const { getDb } = require('./_lib/db');
const { codeOk } = require('./_lib/codes');
const C = require('./_lib/config');
const { lib } = require('./owner');
const { key, str, iso, dn, fmtWat, safeEq, payStatus } = lib;
const { todayIn, validTz } = require('./student');

const USE_OLD = { ok: false, useOld: true, error: 'This action is not on the new backend yet.' };
const T = {
  Students: 'AcademyStudents', Tutors: 'AcademyTutors', Mocks: 'AcademyMocks', Reading: 'AcademyReading', Payments: 'AcademyPayments',
  Announcements: 'AcademyAnnouncements', Attendance: 'AcademyAttendance', Tasks: 'AcademyTasks', TaskSubs: 'AcademyTaskSubmissions', Tests: 'AcademyTests',
  Attempts: 'AcademyAttempts', Groups: 'AcademyGroups', Families: 'AcademyFamilies', Posts: 'AcademyFamilyPosts', Sessions: 'AcademySessions'
};
const SETTINGS = { READING_UNIT: 'pages', LEADERBOARD_DAYS: 30, LEADERBOARD_SIZE: 10, WEIGHTS: { mocks: 35, tasks: 25, attendance: 20, cbt: 10, reading: 10 } };
const num = (v) => Number(v) || 0;
const r1 = (x) => (x == null ? null : Math.round(10 * x) / 10);
const shift = (day, n) => new Date((dn(day) + n) * 86400000).toISOString().slice(0, 10);
const monday = (day) => { const n = dn(day), dow = new Date(n * 86400000).getUTCDay(); return new Date((n - (dow + 6) % 7) * 86400000).toISOString().slice(0, 10); };
const matches = (cell, allowed) => {                                                    // matches_
  const parts = str(cell).split(/[,;]+/).map(key).filter(Boolean);
  return !parts.length || parts.some((p) => p === 'ALL' || allowed.indexOf(p) >= 0);
};
function short(name) {                                                                   // acd_short_: "Fatima Yusuf" -> "Fatima Y."
  const p = str(name).trim().split(/\s+/).filter(Boolean);
  return p.length ? p[0] + (p.length > 1 ? ' ' + p[p.length - 1].charAt(0).toUpperCase() + '.' : '') : '';
}
const keys = (s) => ['ALL', 'ACADEMY', key(s.Track), key(s.Group), key(s.StudentID), s.TutorID ? 'TUTOR:' + key(s.TutorID) : ''].filter(Boolean);   // acd_keys_

/* all tabs in ONE query (fewer database connections), then the helpers of acd_ctx_ */
async function context(db) {
  const rows = {}; Object.keys(T).forEach((k) => { rows[T[k]] = []; });
  (await db.query('select tab, data from sheet_mirror where tab = any($1::text[]) order by tab, row_no', [Object.values(T)])).forEach((r) => rows[r.tab].push(typeof r.data === 'string' ? JSON.parse(r.data) : r.data));
  const idx = {};
  return {
    get: (name) => rows[name],
    by: (name) => {
      if (idx[name]) return idx[name];
      const m = {}; rows[name].forEach((r) => { const k = key(r.StudentID); if (k) (m[k] = m[k] || []).push(r); });
      return (idx[name] = m);
    }
  };
}

function sittings(rows, id) {                                                            // acd_sittings_
  const g = {};
  rows.forEach((r) => {
    if (key(r.StudentID) !== id || !r.Subject) return;
    const d = iso(r.Date), k = d + '|' + r.Type;
    (g[k] = g[k] || { Date: d, Type: str(r.Type), Subjects: [] }).Subjects.push({ Subject: str(r.Subject), Score: num(r.Score), OutOf: num(r.OutOf) });
  });
  return Object.keys(g).map((k) => {
    const s = g[k], sc = s.Subjects.reduce((a, x) => a + x.Score, 0), out = s.Subjects.reduce((a, x) => a + x.OutOf, 0);
    s.Percent = out ? Math.round(1000 * sc / out) / 10 : 0;
    return s;
  }).sort((a, b) => (a.Date < b.Date ? 1 : a.Date > b.Date ? -1 : 0));
}
function readingOf(rows, id, week) {                                                     // acd_reading_
  const mine = rows.filter((r) => key(r.StudentID) === id && r.Week).map((r) => ({ Week: iso(r.Week), Target: num(r.Target), Done: num(r.Done) })).sort((a, b) => (a.Week < b.Week ? -1 : 1));
  const cur = mine.filter((r) => r.Week === week)[0] || { Week: week, Target: 0, Done: 0 };
  return { Week: week, Target: cur.Target, Done: cur.Done, History: mine.filter((r) => r.Week < week).slice(-7).concat([cur]) };
}

function metrics(Cx, s, days, today) {                                                   // acd_metrics_
  const id = key(s.StudentID), since = days ? new Date((dn(today) - days) * 86400000).toISOString().slice(0, 10) : '0000-00-00', ks = keys(s);
  const sit = sittings(Cx.by(T.Mocks)[id] || [], id).filter((x) => x.Date >= since);
  const mocks = sit.length ? sit.reduce((a, x) => a + x.Percent, 0) / sit.length : null;
  let pres = 0, tot = 0;
  (Cx.by(T.Attendance)[id] || []).forEach((r) => {
    if (iso(r.Date) < since) return;
    const st = str(r.Status); if (st === 'Excused' || !st) return;
    tot++; if (st === 'Present' || st === 'Late') pres++;
  });
  const attendance = tot ? 100 * pres / tot : null;
  const subs = {}; (Cx.by(T.TaskSubs)[id] || []).forEach((r) => { subs[str(r.TaskID)] = r; });
  let tSum = 0, tN = 0, tDone = 0, tSet = 0;
  Cx.get(T.Tasks).forEach((t) => {
    if (!t.TaskID || key(t.Active) === 'FALSE' || !matches(t.Audience, ks)) return;
    const due = iso(t.Due), created = iso(t.Created);
    if ((due || created) < since) return;
    const sb = subs[str(t.TaskID)];
    if (due && due > today && !sb) return;
    tSet++; if (sb) tDone++;
    if (sb && sb.Marked !== '' && sb.Score !== '' && num(t.MaxScore) > 0) { tSum += 100 * Number(sb.Score) / Number(t.MaxScore); tN++; }
    else if (!sb && due && due < today) tN++;
  });
  const tasks = tN ? tSum / tN : null;
  const kinds = {}; Cx.get(T.Tests).forEach((x) => { kinds[str(x.TestID)] = str(x.Kind); });
  let cSum = 0, cN = 0;
  (Cx.by(T.Attempts)[id] || []).forEach((r) => {
    if (!r.Submitted || iso(r.Submitted) < since || kinds[str(r.TestID)] === 'Sunday mock') return;
    cSum += num(r.Percent); cN++;
  });
  const cbt = cN ? cSum / cN : null;
  const rd = (Cx.by(T.Reading)[id] || []).filter((r) => num(r.Target) > 0 && iso(r.Week) >= since)
    .sort((a, b) => (iso(a.Week) < iso(b.Week) ? -1 : 1)).map((r) => Math.min(100, 100 * num(r.Done) / Number(r.Target))).slice(-4);
  const reading = rd.length ? rd.reduce((a, x) => a + x, 0) / rd.length : null;
  const parts = { mocks, tasks, attendance, cbt, reading };
  let w = 0, sum = 0;
  Object.keys(SETTINGS.WEIGHTS).forEach((k) => { if (parts[k] != null) { w += SETTINGS.WEIGHTS[k]; sum += SETTINGS.WEIGHTS[k] * parts[k]; } });
  return { mocks: r1(mocks), mockCount: sit.length, attendance: r1(attendance), present: pres, sessions: tot, tasks: r1(tasks),
    tasksDone: tDone, tasksSet: tSet, cbt: r1(cbt), cbtCount: cN, reading: r1(reading), overall: w ? r1(sum / w) : null };
}
function board(Cx, today) {                                                              // acd_board_
  const list = Cx.get(T.Students).filter((s) => s.StudentID && key(s.Active) !== 'FALSE').map((s) => ({ s, m: metrics(Cx, s, SETTINGS.LEADERBOARD_DAYS, today) }))
    .filter((x) => x.m.overall != null).sort((a, b) => b.m.overall - a.m.overall || str(a.s.Name).localeCompare(str(b.s.Name)));
  let rank = 0, last = null;
  list.forEach((x, i) => { if (x.m.overall !== last) { rank = i + 1; last = x.m.overall; } x.rank = rank; });
  return list;
}

/* AcademyMocks.gs: acm_series_, acm_standings_, acm_board_ */
function mockSeries(Cx, now) {
  const m = {};
  Cx.get(T.Tests).forEach((x) => {
    const s = str(x.Series); if (!s || key(x.Active) === 'FALSE') return;
    const e = m[s] || (m[s] = { series: s, opens: iso(x.Opens, true), closes: iso(x.Closes, true), testIds: [] }); e.testIds.push(str(x.TestID));
  });
  return Object.keys(m).map((k) => { const e = m[k]; e.closed = !!e.closes && now > e.closes; return e; }).sort((a, b) => (a.opens < b.opens ? 1 : -1));
}
function standings(Cx, ser) {
  const ids = {}; ser.testIds.forEach((t) => { ids[t] = 1; });
  const comboOf = {}; Cx.get(T.Tests).forEach((x) => { if (ids[str(x.TestID)]) comboOf[str(x.TestID)] = str(x.Combo); });
  const stu = {}; Cx.get(T.Students).forEach((s) => { if (s.StudentID) stu[key(s.StudentID)] = s; });
  const best = {};
  Cx.get(T.Attempts).forEach((a) => {
    if (!a.Submitted || !ids[str(a.TestID)]) return;
    const id = key(a.StudentID), tot = num(a.Score);
    if (!best[id] || tot > best[id].total) best[id] = { id, total: tot, combo: comboOf[str(a.TestID)], testId: str(a.TestID), attemptId: str(a.AttemptID), name: stu[id] ? str(stu[id].Name) : id };
  });
  const list = Object.keys(best).map((k) => best[k]).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  let rank = 0, last = null; list.forEach((x, i) => { if (x.total !== last) { rank = i + 1; last = x.total; } x.rank = rank; });
  return list;
}
function mockBoard(Cx, st, now) {
  try {
    const all = mockSeries(Cx, now); if (!all.length) return null;
    const closed = all.filter((s) => s.closed);
    if (!closed.length) return { Open: true, Title: '', Top: [], Total: 0, History: [] };
    const cur = closed[0], list = standings(Cx, cur), me = key(st.StudentID);
    const top = list.slice(0, 10).map((x) => ({ Rank: x.rank, Name: short(x.name), Score: x.total, Combo: x.combo, Me: x.id === me }));
    const mine = list.filter((x) => x.id === me)[0];
    const hist = closed.slice(0, 8).map((s) => {
      const l = s.series === cur.series ? list : standings(Cx, s), m = l.filter((x) => x.id === me)[0];
      return m ? { Date: s.series.replace('MOCK-', ''), Score: m.total, Rank: m.rank, Of: l.length } : null;
    }).filter(Boolean);
    return { Open: false, Date: cur.series.replace('MOCK-', ''), Top: top, Total: list.length, Me: mine ? { Rank: mine.rank, Score: mine.total, Combo: mine.combo } : null, History: hist };
  } catch (e) { console.error(e); return null; }
}

function familyPosts(Cx, famId, staff, viewerId) {                                       // acd_board__
  const rows = Cx.get(T.Posts).filter((r) => r.PostID && key(r.FamilyID) === key(famId));
  const vis = (r) => { const h = str(r.Hidden); return !h || (staff && h !== 'Deleted'); };
  const mk = (r) => ({ PostID: str(r.PostID), Kind: str(r.Kind || 'Post'), AuthorType: str(r.AuthorType), AuthorName: str(r.AuthorName), Mine: !!viewerId && key(r.AuthorID) === key(viewerId),
    Title: str(r.Title), Body: str(r.Body), Link: str(r.Link), Pinned: key(r.Pinned) === 'TRUE', Hidden: !!str(r.Hidden), Created: iso(r.Created, true) });
  const tops = rows.filter((r) => !r.ParentID && vis(r)).map(mk), replies = {};
  rows.filter((r) => r.ParentID && vis(r)).forEach((r) => { (replies[str(r.ParentID)] = replies[str(r.ParentID)] || []).push(mk(r)); });
  tops.forEach((t) => { t.Replies = (replies[t.PostID] || []).sort((a, b) => (a.Created < b.Created ? -1 : 1)); });
  tops.sort((a, b) => (b.Pinned - a.Pinned) || (a.Created < b.Created ? 1 : -1));
  return tops.slice(0, 60);
}
function sessionList(Cx, groups, tutors, from, to) {                                     // acd_sessionList_
  const ks = groups.map(key);
  return Cx.get(T.Sessions).filter((r) => {
    if (!r.SessionID) return false;
    const d = iso(r.Date); if (d < from || d > to) return false;
    return ks.indexOf('*') >= 0 || key(r.Group) === 'ALL' || ks.indexOf(key(r.Group)) >= 0;
  }).map((r) => ({ SessionID: str(r.SessionID), Group: str(r.Group), Date: iso(r.Date), Start: str(r.Start).slice(0, 5), End: str(r.End).slice(0, 5), Subject: str(r.Subject),
    Topic: str(r.Topic), Tutor: tutors[key(r.TutorID)] || '', TutorID: str(r.TutorID), MeetLink: str(r.MeetLink), Notes: str(r.Notes),
    MaterialLink: str(r.MaterialLink), RecordingLink: str(r.RecordingLink) })).sort((a, b) => ((a.Date + a.Start) < (b.Date + b.Start) ? -1 : 1));
}

async function studentPayload(db, st, tz, nowMs) {                                       // acdStudentPayloadBase_ (no viewer)
  const Cx = await context(db), id = key(st.StudentID), track = str(st.Track), group = str(st.Group), ks = keys(st);
  const tutors = {}; Cx.get(T.Tutors).forEach((t) => { if (t.TutorID) tutors[key(t.TutorID)] = str(t.Name); });
  const today = todayIn(tz, nowMs), now = fmtWat(nowMs === undefined ? Date.now() : nowMs, true), status = payStatus(st, today);
  const g = Cx.get(T.Groups).filter((r) => key(r.Group) === key(group) && key(r.Active) !== 'FALSE')[0] || {};
  const locked = status === 'Overdue', meet = str(st.ClassLink || g.MeetLink || ''), tg = str(g.TelegramLink || '');
  const att = Cx.get(T.Attendance).filter((r) => key(r.StudentID) === id && r.Date).map((r) => ({ Date: iso(r.Date), Session: str(r.Session), Status: str(r.Status) })).sort((a, b) => (a.Date < b.Date ? 1 : -1));
  const subs = {}; Cx.get(T.TaskSubs).forEach((r) => { if (key(r.StudentID) === id) subs[str(r.TaskID)] = r; });
  const from = new Date((dn(today) - 45) * 86400000).toISOString().slice(0, 10);
  const tasks = Cx.get(T.Tasks).filter((t) => t.TaskID && key(t.Active) !== 'FALSE' && matches(t.Audience, ks) && ((iso(t.Due) || iso(t.Created)) >= from)).map((t) => {
    const sb = subs[str(t.TaskID)], due = iso(t.Due), marked = sb && sb.Marked !== '' && sb.Score !== '';
    return { TaskID: str(t.TaskID), Title: str(t.Title), Instructions: str(t.Instructions), Subject: str(t.Subject), Due: due, MaxScore: num(t.MaxScore),
      Status: marked ? 'Marked' : sb ? 'Submitted' : (due && due < today ? 'Missed' : 'To do'),
      Answer: sb ? str(sb.Answer) : '', Link: sb ? str(sb.Link) : '', Submitted: sb ? iso(sb.Submitted, true) : '',
      Score: marked ? Number(sb.Score) : null, Feedback: sb ? str(sb.Feedback) : '' };
  }).sort((a, b) => { const o = { 'To do': 0, Submitted: 1, Missed: 2, Marked: 3 }; return (o[a.Status] - o[b.Status]) || str(a.Due).localeCompare(str(b.Due)); });
  const attempts = Cx.get(T.Attempts).filter((r) => key(r.StudentID) === id);
  const tests = Cx.get(T.Tests).filter((x) => x.TestID && key(x.Active) !== 'FALSE' && matches(x.Audience, ks)).map((x) => {
    const mine = attempts.filter((r) => str(r.TestID) === str(x.TestID)), done = mine.filter((r) => r.Submitted), open = mine.filter((r) => !r.Submitted)[0];
    const opens = iso(x.Opens, true), closes = iso(x.Closes, true), sunday = str(x.Kind) === 'Sunday mock';
    const sibIds = x.Series ? Cx.get(T.Tests).filter((r) => str(r.Series) === str(x.Series) && str(r.TestID) !== str(x.TestID)).map((r) => str(r.TestID)) : [];
    const lk = !!sibIds.length && attempts.some((r) => sibIds.indexOf(str(r.TestID)) >= 0);
    const state = opens && now < opens ? 'Upcoming' : closes && now > closes ? 'Closed' : (sunday && done.length ? 'Done' : 'Open');
    const best = done.reduce((b, r) => Math.max(b, num(r.Percent)), -1);
    return { TestID: str(x.TestID), Title: str(x.Title), Subject: str(x.Subject), Kind: str(x.Kind), Opens: opens, Closes: closes, Minutes: num(x.Minutes),
      Questions: num(x.Questions), State: state, InProgress: !!open, Attempts: done.length, Best: best >= 0 ? best : null, Series: str(x.Series), Combo: str(x.Combo), Locked: lk && !done.length,
      Last: done.length ? done.sort((a, b) => (str(a.Submitted) < str(b.Submitted) ? 1 : -1)).map((r) => ({ AttemptID: str(r.AttemptID), Percent: num(r.Percent), Score: num(r.Score), OutOf: num(r.OutOf),
        Submitted: iso(r.Submitted, true), Review: !sunday || (closes && now > closes) }))[0] : null };
  }).filter((x) => x.State !== 'Closed' || x.Attempts)
    .sort((a, b) => { const o = { Open: 0, Upcoming: 1, Done: 2, Closed: 3 }; return (o[a.State] - o[b.State]) || str(a.Closes || '9').localeCompare(str(b.Closes || '9')); });
  const rows = board(Cx, today).map((x) => ({ id: key(x.s.StudentID), n: short(x.s.Name), g: str(x.s.Group), t: str(x.s.Track), f: key(x.s.Family), o: x.m.overall, r: x.rank }));
  const me = rows.filter((x) => x.id === id)[0];
  const leaderboard = { days: SETTINGS.LEADERBOARD_DAYS, total: rows.length,
    top: rows.slice(0, SETTINGS.LEADERBOARD_SIZE).map((x) => ({ Rank: x.r, Name: x.n, Group: x.g, Track: x.t, Score: x.o, Me: x.id === id })), me: me ? { Rank: me.r, Score: me.o } : null };
  const famRow = st.Family ? (Cx.get(T.Families).filter((f) => f.FamilyID && key(f.FamilyID) === key(st.Family) && key(f.Active) !== 'FALSE')[0] || null) : null;
  const famAgg = {}; rows.forEach((x) => { if (x.f) (famAgg[x.f] = famAgg[x.f] || []).push(x.o); });
  const families = Cx.get(T.Families).filter((f) => f.FamilyID && key(f.Active) !== 'FALSE').map((f) => {
    const v = famAgg[key(f.FamilyID)] || [];
    return { FamilyID: str(f.FamilyID), Name: str(f.Name), Score: v.length ? r1(v.reduce((a, x) => a + x, 0) / v.length) : null, Ranked: v.length, Me: !!famRow && key(f.FamilyID) === key(famRow.FamilyID) };
  }).sort((a, b) => (b.Score == null ? -1 : b.Score) - (a.Score == null ? -1 : a.Score) || a.Name.localeCompare(b.Name));
  families.forEach((x, i) => { x.Rank = x.Score == null ? null : i + 1; });
  const scoreOf = {}; rows.forEach((x) => { scoreOf[x.id] = x.o; });
  const family = famRow ? {
    FamilyID: str(famRow.FamilyID), Name: str(famRow.Name), Motto: str(famRow.Motto), Mentor: tutors[key(famRow.MentorID)] || '',
    Members: Cx.get(T.Students).filter((m) => m.StudentID && key(m.Active) !== 'FALSE' && key(m.Family) === key(famRow.FamilyID))
      .map((m) => ({ Name: short(m.Name), Me: key(m.StudentID) === id, Score: scoreOf[key(m.StudentID)] == null ? null : scoreOf[key(m.StudentID)] }))
      .sort((a, b) => (b.Score == null ? -1 : b.Score) - (a.Score == null ? -1 : a.Score)),
    Posts: familyPosts(Cx, famRow.FamilyID, false, id)
  } : null;
  const groupMeet = str(g.MeetLink || '');
  const cls = sessionList(Cx, group ? [group] : [], tutors, shift(today, -30), shift(today, 30));
  cls.forEach((c) => { c.Join = locked ? '' : (c.MeetLink || str(st.ClassLink || '') || groupMeet); delete c.MeetLink; delete c.TutorID; });
  const upcoming = cls.filter((c) => c.Date >= today), past = cls.filter((c) => c.Date < today).reverse();
  const nextFromSessions = upcoming.filter((c) => c.Date > today || (c.End || c.Start) >= now.slice(11))[0];
  return {
    ok: true, today, view: '',
    family, families, classes: { upcoming: upcoming.slice(0, 20), past: past.slice(0, 20), locked },
    student: {
      StudentID: str(st.StudentID).trim(), Matric: str(st.Matric || ''), Name: st.Name, Track: track, Group: group, Tutor: tutors[key(st.TutorID)] || '',
      IsUtme: key(track) === 'UTME', PaymentStatus: status, NextDue: iso(st.NextDue), MonthlyFee: num(st.MonthlyFee),
      ExamDate: iso(st.ExamDate), TargetPercent: num(st.TargetPercent),
      NextClass: (() => { const nc = iso(st.NextClass, true); if (nc && nc >= now) return nc; return nextFromSessions ? nextFromSessions.Date + 'T' + nextFromSessions.Start : nc; })(),
      ClassLink: locked ? '' : meet
    },
    links: { locked: locked && !!(meet || tg), meet: locked ? '' : meet, telegram: locked ? '' : tg, timetable: str(g.Timetable || '') },
    readingUnit: SETTINGS.READING_UNIT,
    mocks: sittings(Cx.get(T.Mocks), id).slice(0, 30),
    reading: readingOf(Cx.get(T.Reading), id, monday(today)),
    metrics: metrics(Cx, st, SETTINGS.LEADERBOARD_DAYS, today),
    attendance: att.slice(0, 20),
    tasks, tests, leaderboard, mockBoard: mockBoard(Cx, st, now),
    announcements: Cx.get(T.Announcements).filter((r) => r.Title && matches(r.Audience, ks)).map((r) => ({ Date: iso(r.Date), Title: r.Title, Body: r.Body }))
      .sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 20),
    payments: Cx.get(T.Payments).filter((r) => key(r.StudentID) === id).map((r) => ({ Date: iso(r.Date), Amount: num(r.Amount), Months: num(r.Months) || 1, Reference: r.Reference }))
      .sort((a, b) => (a.Date < b.Date ? 1 : -1)).slice(0, 12)
  };
}

/* sign in (acd_auth_): the Student ID or the matric number, plus the access code. A student whose code was not copied (an unprotected code) is never counted as a wrong try here: Apps Script answers for them. */
async function signIn(db, id, code, pepper) {
  id = key(id).slice(0, 40); code = str(code).trim();
  if (!id || !code) return { error: 'Enter your ID and access code.' };
  const lk = 'A:' + id;
  const a = (await db.query('select fails, updated_at, locked_until from login_attempts where key = $1', [lk]))[0];
  if (a && a.locked_until && new Date(a.locked_until).getTime() > Date.now()) return { error: 'Too many attempts. Please try again in 15 minutes.' };
  const row = (await db.query('select data from sheet_mirror where tab = $1 order by row_no', [T.Students])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data))
    .filter((r) => key(r.StudentID) === id || (r.Matric && key(r.Matric) === id))[0];
  if (!row || str(row.AccessCode).trim() === '') return { useOld: true };
  const ok = key(row.Active) !== 'FALSE' && codeOk(row.AccessCode, code, pepper);
  if (!ok) {
    const stale = !a || Date.now() - new Date(a.updated_at).getTime() > C.LOCKOUT_SECONDS * 1000;
    const n = (stale ? 0 : Number(a.fails) || 0) + 1, lock = n >= C.LOCKOUT_TRIES;
    await db.query(`insert into login_attempts (key, fails, updated_at, locked_until) values ($1, $2, now(), $3)
      on conflict (key) do update set fails = $2, updated_at = now(), locked_until = $3`, [lk, lock ? 0 : n, lock ? new Date(Date.now() + C.LOCKOUT_SECONDS * 1000).toISOString() : null]);
    return { error: 'Wrong ID or access code.' };
  }
  if (a) await db.query('delete from login_attempts where key = $1', [lk]);
  return { row };
}

async function handle(body, deps) {
  deps = deps || {};
  const db = deps.db || getDb(), pepper = deps.pepper !== undefined ? deps.pepper : process.env.CODE_PEPPER, now = deps.now;
  const a = str(body && body.action), tz = validTz(body && body.tz);
  if (body && body.part === 'check') {                                                  // server to server, for PortalParity.gs: one student's numbers, no sign-in, behind the shared secret
    const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
    if (!secret || String(secret).length < 24) return { ok: false, error: 'Not set up.' };
    if (!safeEq(body.secret, secret)) return { ok: false, error: 'Not allowed.' };
    const st = (await db.query('select data from sheet_mirror where tab = $1 order by row_no', [T.Students])).map((r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data))
      .filter((r) => key(r.StudentID) === key(body.id))[0];
    if (!st) return { ok: false, error: 'No such student.' };
    return studentPayload(db, st, tz, now);
  }
  if (a !== 'acd_login' && a !== 'login' && a !== '') return USE_OLD;                    // everything that changes data stays on Apps Script
  const au = await signIn(db, body.id, body.code, pepper);
  if (au.useOld) return USE_OLD;
  if (au.error) return { ok: false, error: au.error };
  if (payStatus(au.row, todayIn(tz, now)) === 'Overdue') return USE_OLD;               // the pay-now screen comes from Apps Script (FeeLock.gs)
  return studentPayload(db, au.row, tz, now);
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  const origin = String((req.headers && req.headers.origin) || '');
  if (/^https:\/\/(www\.)?himaayahschools\.com$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); }
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  try {
    let body = req.body; if (typeof body === 'string') body = JSON.parse(body || '{}');
    res.statusCode = 200; res.end(JSON.stringify(await handle(body || {})));
  } catch (e) { console.error(e); res.statusCode = 200; res.end(JSON.stringify({ ok: false, error: 'Something went wrong. Please try again.' })); }
};
module.exports.handle = handle;
module.exports.studentPayload = studentPayload;   // shared with parents.js
module.exports.h = { T, context, sittings, readingOf, metrics, board, familyPosts, sessionList, keys, matches, shift, monday, r1, num, SETTINGS };   // shared with academy-tutor.js
