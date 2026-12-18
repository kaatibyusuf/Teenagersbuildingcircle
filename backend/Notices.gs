/**
 * Notices.gs - who sees a portal announcement, and the exam-dates notice.
 *
 * Announcements tab: Date, Title, Body, Audience.
 *   Students: MADRASAH (everyone), a StudentID, or a level name. Put a minus sign before a level to leave it out,
 *             e.g.  MADRASAH, -Rābiʿah Ibtidāʾiyyah   (everyone except that level).
 *   Teachers: TEACHERS, ALL, or a TeacherID. A blank audience is for students only.
 *
 * Run once from the editor:  postExamNotice   (it will not post twice).
 */
const NOTICE_RABIAH_ = 'Rābiʿah Ibtidā’iyyah';

/* Extra audience names a student belongs to besides the level: the one-year hifdh programme is picked by plan, not by level. */
function ann_extra_(st) { return /one[- ]year/i.test(String((st && st.Plan) || '')) ? ['ONE-YEAR HIFDH'] : []; }

function ann_ok_(cell, allowed) {
  const parts = String(cell == null ? '' : cell).split(/[,;]+/).map(key_).filter(Boolean);
  const out = parts.filter(function (p) { return p.charAt(0) === '-'; }).map(function (p) { return key_(p.slice(1)); });
  if (out.some(function (n) { return allowed.indexOf(n) >= 0; })) return false;
  const pos = parts.filter(function (p) { return p.charAt(0) !== '-'; });
  if (!pos.length) return true;
  return pos.some(function (p) { return p === 'ALL' || allowed.indexOf(p) >= 0; });
}

function tchNotices_(me) {
  const mine = ['TEACHERS', key_(me.TeacherID)];
  return table_('Announcements').rows.filter(function (r) {
    return r.Title && String(r.Audience || '').trim() && ann_ok_(r.Audience, mine);
  }).map(function (r) { return { Date: iso_(r.Date), Title: r.Title, Body: r.Body }; })
    .sort(function (a, b) { return a.Date < b.Date ? 1 : -1; }).slice(0, 20);
}

function postExamNotice() {
  const t = table_('Announcements'), have = {};
  t.rows.forEach(function (r) { have[String(r.Title)] = true; });
  const d = today_();
  const list = [
    { Title: 'Madrasah examinations: 20 to 24 January 2027',
      Body: 'Bismillah. The Madrasah examinations will hold from 20 to 24 January 2027, in shāʾ Allāh. Keep those days free and revise what you have been taught this term. If anything is unclear, ask your teacher early. The timetable for each paper will follow.',
      Audience: 'MADRASAH, -' + NOTICE_RABIAH_ },
    { Title: 'Final examinations: 1 to 12 December 2026',
      Body: 'Bismillah. Your final examinations begin on 1 December and end on 12 December 2026, in shāʾ Allāh. These dates are for Rābiʿah Ibtidāʾiyyah only and come before the rest of the Madrasah. Revise steadily, rest well before each paper, and ask your teacher about anything you are unsure of.',
      Audience: NOTICE_RABIAH_ },
    { Title: 'Madrasah examination dates',
      Body: 'The Madrasah examinations hold from 20 to 24 January 2027. The one exception is Rābiʿah Ibtidāʾiyyah, whose final examinations run from 1 to 12 December 2026. Please plan your syllabus and revision so that each class is ready by its date, and make sure your students know which dates apply to them.',
      Audience: 'TEACHERS' }
  ];
  let n = 0;
  list.forEach(function (x) {
    if (have[x.Title]) return;
    append_(t, { Date: d, Title: x.Title, Body: x.Body, Audience: x.Audience }, ['Date']);
    n++;
  });
  return n + ' notice(s) posted.';
}

/* ===== POSTING ANNOUNCEMENTS FROM THE DEAN AND OWNER PORTALS =====
   Actions (the router adds the dean_ or ow_ prefix): annlist, annpost, anndel. The notice goes to the Announcements tab, so every
   Madrasah student (and their parent's view) sees it on the dashboard at once. Audience: everyone, or one or more levels. */
const ANN_LEVELS_ = ['Rawdah', 'Tamheedi', 'Awwal Ibtidā’iyyah', 'Thāniyah Ibtidā’iyyah', 'Thālithah Ibtidā’iyyah', 'Rābiʿah Ibtidā’iyyah', 'Awwal Iʿdādiyyah', 'Thāniyah Iʿdādiyyah', 'Thālithah Iʿdādiyyah', 'Hifdh'];
/* What the Dean or Owner can aim an announcement at: [value written to the sheet, label shown]. */
const ANN_AUDIENCES_ = [['Rawdah', 'Rawdah'], ['Tamheedi', 'Tamheedi'], ['Awwal Ibtidā’iyyah', 'Awwal Ibtidā’iyyah'], ['Thāniyah Ibtidā’iyyah', 'Thāniyah Ibtidā’iyyah'], ['Thālithah Ibtidā’iyyah', 'Thālithah Ibtidā’iyyah'],
  ['Rābiʿah Ibtidā’iyyah', 'Rābiʿah Ibtidā’iyyah'], ['Awwal Iʿdādiyyah', 'Awwal Iʿdādiyyah'], ['Thāniyah Iʿdādiyyah', 'Thāniyah Iʿdādiyyah'], ['Thālithah Iʿdādiyyah', 'Thālithah Iʿdādiyyah'],
  ['Hifdh', 'Hifdh classes'], ['One-Year Hifdh', 'One-year hifdh programme']];
/* Academy announcements go to their own tab (AcademyAnnouncements). A student sees a notice meant for ALL, ACADEMY, their track, their class group, or them.
   What the Dean or Owner can aim an Academy announcement at: every track and class group in use. [value written to the sheet, label shown] */
function ann_acdAudiences_() {
  const seen = {}, out = [];
  const add = function (v) { v = String(v == null ? '' : v).trim(); if (!v || seen[key_(v)]) return; seen[key_(v)] = 1; out.push([v, v]); };
  try { acd_t_(ACD.Students).rows.forEach(function (s) { add(s.Track); }); } catch (e) { console.error(e); }
  try { acd_groups_().forEach(add); } catch (e) { console.error(e); }
  return out;
}
function ann_panel_(who, a, p) {
  a = String(a).replace(/^(dean_|ow_)/, '');
  const acd = String(p.programme || '').toLowerCase() === 'academy';
  const clean = function (v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, n); };
  const tabName = acd ? ACD.Announcements : 'Announcements';
  const getTab = function () { return acd ? acd_t_(tabName) : table_(tabName); };
  const audiences = acd ? ann_acdAudiences_() : ANN_AUDIENCES_;
  const everyone = acd ? 'ALL' : 'MADRASAH';
  if (a === 'annlist') {
    const t = getTab();
    return { ok: true, programme: acd ? 'academy' : 'madrasah', levels: audiences.map(function (x) { return x[0]; }), audiences: audiences,
      items: t.rows.filter(function (r) { return r.Title && (acd || !/^TEACHERS$/i.test(String(r.Audience || '').trim())); }).map(function (r) {
      return { Row: r._row, Date: iso_(r.Date), Title: String(r.Title), Body: String(r.Body || ''), Audience: String(r.Audience || '').trim() || everyone, By: String(r.PostedBy || '') };
    }).sort(function (x, y) { return x.Date < y.Date ? 1 : x.Date > y.Date ? -1 : y.Row - x.Row; }).slice(0, 40) };
  }
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const t = getTab();
    if (a === 'annpost') {
      const title = clean(p.title, 100), body = clean(p.body, 1500);
      if (title.length < 3) return { ok: false, error: 'Write a short title.' };
      if (body.length < 5) return { ok: false, error: 'Write the announcement.' };
      const lv = (Array.isArray(p.levels) ? p.levels : []).map(function (x) { return String(x); }).filter(function (x) { return audiences.some(function (a) { return a[0] === x; }); });
      const audience = lv.length ? lv.join(', ') : everyone;
      const row = { Date: today_(), Title: title, Body: body, Audience: audience };
      if (t.head.indexOf('PostedBy') >= 0) row.PostedBy = String(who || '');
      append_(t, row, ['Date']);
      return { ok: true, message: 'Posted. ' + (lv.length ? 'Students in: ' + lv.join(', ') : acd ? 'Every Academy student' : 'Every Madrasah student') + ' will see it on their dashboard.' };
    }
    if (a === 'anndel') {
      const r = t.rows.filter(function (x) { return x._row === Number(p.row); })[0];
      if (!r || String(r.Title) !== String(p.title)) return { ok: false, error: 'That announcement has changed. Refresh and try again.' };
      t.sh.deleteRow(r._row);
      return { ok: true, message: 'Announcement removed.' };
    }
    return { ok: false, error: 'Unknown action.' };
  } finally { lock.releaseLock(); }
}
