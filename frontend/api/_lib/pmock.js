'use strict';
// The free public UTME weekend mock (page: utme-mock), moved from Apps Script (PublicMock.gs) to Vercel + Supabase.
// Same rules as before: register with name, phone and email; open Saturday 9:00 to Sunday 21:00 (Lagos) for starting;
// 120 minutes from Start, timed on the server; English 60 + three subjects of 40; marked out of 400; one frozen paper a weekend;
// answers open when the weekend is over. Run pmock-schema.sql in Supabase first.
const WAT_MS = 3600000;                                   // West Africa Time, UTC+1, no daylight saving
const OPEN_HOUR = 9, LAST_START_HOUR = 21, MINUTES = 120, GRACE_SEC = 45, BOARD_SIZE = 50, TOP_SIZE = 5, SETTEXT_MAX = 5;
const ENGLISH_Q = 60, OTHER_Q = 40;
const COMBOS = [
  { key: 'sci', name: 'Sciences and Medicine', group: 'Sciences', subjects: ['English', 'Biology', 'Chemistry', 'Physics'] },
  { key: 'eng', name: 'Engineering and Technology', group: 'Sciences', subjects: ['English', 'Mathematics', 'Physics', 'Chemistry'] },
  { key: 'art', name: 'Arts, Law and Humanities', group: 'Arts', subjects: ['English', 'Literature', 'Government', 'Islamic Studies'] },
  { key: 'soc', name: 'Social Sciences and Management', group: 'Arts', subjects: ['English', 'Mathematics', 'Economics', 'Government'] }
];
const FAKE_NAMES = ['anonymous', 'anon', 'test', 'tester', 'testing', 'admin', 'user', 'candidate', 'student', 'name', 'fake', 'nil', 'none', 'null', 'nobody', 'unknown', 'guest', 'asdf', 'qwerty', 'abc', 'xyz', 'john doe', 'jane doe', 'first last', 'firstname lastname', 'full name'];
const FAKE_MAIL = ['mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', '10minutemail.com', '10minutemail.net', 'tempmail.com', 'temp-mail.org', 'tempmail.net', 'yopmail.com', 'trashmail.com', 'throwawaymail.com', 'getnada.com', 'maildrop.cc', 'dispostable.com', 'fakeinbox.com', 'mailnesia.com', 'mohmal.com', 'emailondeck.com', 'burnermail.io'];

class UserError extends Error {}
const fail = (m) => { throw new UserError(m); };
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 200);

/* ---------- the same seeded shuffle the Apps Script used (AcademyMocks.gs), so papers are built the same way ---------- */
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = hash(seed); return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffle(arr, rnd) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
const isSetText = (r) => /^\s*Prescribed text/i.test(String(r.p || ''));

/* ---------- dates: everything is school time (Africa/Lagos = UTC+1) ---------- */
const epoch = (local) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local); return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - WAT_MS; };
const dayOf = (ms) => new Date(ms + WAT_MS).toISOString().slice(0, 10);
const nice = (day) => { const p = String(day).slice(0, 10).split('-').map(Number); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()] + ' ' + p[2] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p[1] - 1] + ' ' + p[0]; };
function weekend(sat) {
  const sun = dayOf(epoch(sat + 'T12:00') + 86400000);
  const opens = epoch(sat + 'T' + ('0' + OPEN_HOUR).slice(-2) + ':00'), latest = epoch(sun + 'T' + ('0' + LAST_START_HOUR).slice(-2) + ':00');
  return { sat, sun, opens, latest, end: latest + MINUTES * 60000 + GRACE_SEC * 1000 };
}
function currentSat(now) {            // Saturday of this weekend (Sat or Sun), or of the coming one (Mon to Fri)
  const d = new Date(now + WAT_MS).getUTCDay(), dow = d === 0 ? 7 : d;       // 1 Monday ... 7 Sunday
  const back = dow === 7 ? 1 : 0, ahead = dow === 6 || dow === 7 ? 0 : 6 - dow;
  return dayOf(now + (ahead - back) * 86400000);
}
const prevSat = (sat) => dayOf(epoch(sat + 'T12:00') - 7 * 86400000);
const nextSat = (sat) => dayOf(epoch(sat + 'T12:00') + 7 * 86400000);
const comboOf = (key) => COMBOS.filter((c) => c.key === key)[0];
const combosOut = () => COMBOS.map((c) => ({ key: c.key, name: c.name, subjects: c.subjects }));
const allSubjects = () => { const s = []; COMBOS.forEach((c) => c.subjects.forEach((x) => { if (s.indexOf(x) < 0) s.push(x); })); return s; };
const need = (sub) => (sub === 'English' ? ENGLISH_Q : OTHER_Q);

/* ---------- phone numbers (same rules as Phone.gs and the enrolment form) ---------- */
function phoneNormalise(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return { ok: false, why: 'Enter a phone number.' };
  if (/[^0-9+\s().\-]/.test(s) || s.lastIndexOf('+') > 0) return { ok: false, why: 'Use only digits, spaces and a leading +.' };
  let plus = s.charAt(0) === '+', d = s.replace(/\D/g, '');
  const NEED = 'Start with + and your country code, for example +44 7700 900123.';
  if (!plus && d.slice(0, 2) === '00') { plus = true; d = d.slice(2); }
  if (plus) {
    if (d.slice(0, 4) === '2340') d = '234' + d.slice(4);
    if (d.charAt(0) === '0') return { ok: false, why: NEED };
  } else if (/^0(70|80|81|90|91)\d{8}$/.test(d)) d = '234' + d.slice(1);
  else if (/^(70|80|81|90|91)\d{8}$/.test(d)) d = '234' + d;
  else if (!/^234\d{10}$/.test(d)) return { ok: false, why: NEED };
  if (d.length < 8 || d.length > 15) return { ok: false, why: 'That number is the wrong length. Check it and include your country code.' };
  return { ok: true, digits: d };
}
function checkName(name) {
  const parts = String(name).split(' ').filter(Boolean), low = String(name).toLowerCase().replace(/\s+/g, ' ');
  const bad = parts.length < 2 || parts.some((w) => w.replace(/[.\-\u2019']/g, '').length < 2 || !/^[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F.\-\u2019']*$/.test(w));
  if (bad) fail('Enter your real full name: first name and surname, using letters only.');
  if (FAKE_NAMES.indexOf(low) >= 0 || parts.some((w) => FAKE_NAMES.indexOf(w.toLowerCase()) >= 0 && parts.length < 3) || parts[0].toLowerCase() === parts[1].toLowerCase()) fail('Enter your real full name. Everyone on the leaderboard uses their real name.');
}
function display(name, showName) {
  if (String(showName) === 'FULL') return String(name);
  const parts = String(name).split(' ').filter(Boolean);
  return parts.length > 1 ? parts[0] + ' ' + parts[parts.length - 1].charAt(0).toUpperCase() + '.' : (parts[0] || 'Candidate');
}

/* ---------- marking ---------- */
function mark(paper, combo, answers) {
  const right = {}, count = {};
  combo.subjects.forEach((s) => { right[s] = 0; count[s] = 0; });
  paper.forEach((x) => { count[x.s]++; if (answers && answers[x.id] === x.k) right[x.s]++; });
  const sc = combo.subjects.map((s) => (count[s] ? Math.round(right[s] / count[s] * 10000) / 100 : 0));
  return { scores: sc, total: Math.round(sc.reduce((a, b) => a + b, 0) * 100) / 100 };
}

function makeMock(deps) {
  deps = deps || {};
  const getDb = () => deps.db || require('./db').getDb();
  const clock = () => (deps.now ? deps.now() : Date.now());
  const loadBank = () => deps.bank || require('./pmock-bank.json');
  const withDiagrams = () => (deps.diagrams !== undefined ? deps.diagrams : process.env.PMOCK_DIAGRAMS === '1');
  const weekCache = new Map(), boardCache = new Map(), topCache = { at: 0, v: null };

  /* rate limits kept in the database, so they hold across server instances */
  async function limit(db, key, max, secs, now) {
    const r = await db.query(
      `insert into pmock_limits (key, n, until_ms) values ($1, 1, $2)
       on conflict (key) do update set n = case when pmock_limits.until_ms < $3 then 1 else pmock_limits.n + 1 end,
                                        until_ms = case when pmock_limits.until_ms < $3 then $2 else pmock_limits.until_ms end
       returning n`, [key, now + secs * 1000, now]);
    if (Number(r[0].n) > max) fail('Too many attempts. Please wait a few minutes and try again.');
  }

  /* ---------- people ---------- */
  const session = (r) => ({ ok: true, token: r.pid + '.' + r.token, name: String(r.name) });
  const newToken = () => require('crypto').randomBytes(16).toString('hex');
  async function person(db, token) {
    const m = /^(PM\d{5,8})\.([0-9a-f]{32})$/.exec(String(token || '')); if (!m) return null;
    const r = await db.query('select pid, name, phone, email, show_name from pmock_people where pid = $1 and token = $2', [m[1], m[2]]);
    return r[0] ? { PID: r[0].pid, Name: r[0].name, Phone: r[0].phone, Email: r[0].email, ShowName: String(r[0].show_name) } : null;
  }
  async function register(db, p, now) {
    if (String(p.website || '')) return { ok: true, token: 'PM00000.' + '0'.repeat(32), name: 'Candidate' };   // a bot filled the hidden field
    const name = str(p.name, 60), email = str(p.email, 120).toLowerCase(), ph = phoneNormalise(p.phone);
    checkName(name);
    if (!(p.consent === true || p.consent === 'true' || p.consent === 'yes')) fail('Tick the box to agree that your name and score can be shown on the leaderboard and the school website.');
    if (!ph.ok) fail(ph.why);
    if (/(\d)\1{6,}/.test(ph.digits)) fail('Enter your real phone number.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail('Enter a valid email address.');
    if (FAKE_MAIL.indexOf(email.split('@')[1]) >= 0) fail('Use your real email address. Temporary email addresses are not accepted.');
    await limit(db, 'pmreg', 600, 600, now);
    await limit(db, 'pmregp' + ph.digits, 8, 600, now);
    for (let attempt = 0; attempt < 2; attempt++) {
      const rows = await db.query('select pid, name, phone, email, token from pmock_people where phone = $1 or lower(email) = $2 order by pid', [ph.digits, email]);
      for (const r of rows) {
        const samePhone = r.phone === ph.digits, sameEmail = String(r.email).toLowerCase() === email;
        if (samePhone && sameEmail) return session(r);
        if (samePhone) fail('This phone number is already registered with a different email address. Sign in with the email you used before.');
        if (sameEmail) fail('This email address is already registered with a different phone number. Sign in with the number you used before.');
      }
      try {
        const r = await db.query(
          `insert into pmock_people (pid, name, phone, email, token, show_name)
           values ('PM' || lpad(nextval('pmock_pid_seq')::text, 5, '0'), $1, $2, $3, $4, 'FULL') returning pid, token`, [name, ph.digits, email, newToken()]);
        return { ok: true, token: r[0].pid + '.' + r[0].token, name, isNew: true };
      } catch (e) { if (!(e && e.code === '23505')) throw e; }      // two people registering the same details at once: look again
    }
    fail('Something went wrong. Please try again.');
  }
  async function signin(db, p, now) {
    const ph = phoneNormalise(p.phone), email = str(p.email, 120).toLowerCase();
    if (!ph.ok) fail(ph.why);
    if (!email) fail('Enter the email address you registered with.');
    await limit(db, 'pmsi' + ph.digits, 15, 600, now);
    const r = await db.query('select pid, name, token from pmock_people where phone = $1 and lower(email) = $2', [ph.digits, email]);
    if (r[0]) return session(r[0]);
    fail('We could not find a registration with that phone number and email. Check them, or register as new.');
  }

  /* ---------- the frozen questions of a weekend ---------- */
  async function build(db, sat, now) {          // true when the weekend's questions exist
    if ((await db.query('select 1 from pmock_weeks where weekend = $1', [sat])).length) return true;
    const bank = loadBank().filter((b) => b.q && (withDiagrams() || !/^\s*\[img:/.test(b.p)));
    return db.tx(async (d) => {
      await d.query('select pg_advisory_xact_lock(hashtext($1))', ['pmock-build-' + sat]);
      if ((await d.query('select 1 from pmock_weeks where weekend = $1', [sat])).length) return true;
      const used = {}; (await d.query('select bank_id, count(*)::int as uses from pmock_qs group by bank_id', [])).forEach((r) => { used[r.bank_id] = Number(r.uses); });
      const picked = {}, short = [];
      for (const s of allSubjects()) {
        const pool = bank.filter((r) => r.s === s), rnd = rng(sat + '|public|' + s), n = need(s);
        const ranked = pool.map((r) => ({ r, k: (used[r.id] || 0) * 1e6 + (used[r.id] ? 5e5 : 0) + rnd() * 1000 })).sort((a, b) => a.k - b.k);
        if (ranked.length < n) { short.push(s + ' (' + ranked.length + ' of ' + n + ')'); continue; }
        const seen = {}, chosen = [], held = [], max = s === 'English' ? SETTEXT_MAX : n; let set = 0;
        ranked.forEach((x) => {
          const k = String(x.r.p) + '|' + String(x.r.q); if (chosen.length >= n || seen[k]) return; seen[k] = 1;
          if (isSetText(x.r)) { if (set < max) { chosen.push(x.r); set++; } else held.push(x.r); } else chosen.push(x.r);
        });
        for (let i = 0; i < held.length && chosen.length < n; i++) chosen.push(held[i]);
        if (chosen.length < n) { short.push(s + ' (' + chosen.length + ' of ' + n + ')'); continue; }
        picked[s] = chosen;
      }
      if (short.length) { console.error('The public UTME mock for ' + sat + ' could not be built. Add questions for: ' + short.join(', ')); return false; }
      const rows = [];
      allSubjects().forEach((s) => picked[s].forEach((r, i) => rows.push({ subject: s, ord: i, bank_id: r.id, passage: r.p || '', question: r.q, right_opt: r.r, wrong1: r.w[0], wrong2: r.w[1], wrong3: r.w[2], explanation: r.e || '' })));
      await d.query(
        `insert into pmock_qs (weekend, subject, ord, bank_id, passage, question, right_opt, wrong1, wrong2, wrong3, explanation)
         select $1, x.subject, x.ord, x.bank_id, x.passage, x.question, x.right_opt, x.wrong1, x.wrong2, x.wrong3, x.explanation
         from jsonb_to_recordset($2::jsonb) as x(subject text, ord int, bank_id text, passage text, question text, right_opt text, wrong1 text, wrong2 text, wrong3 text, explanation text)`, [sat, JSON.stringify(rows)]);
      await d.query('insert into pmock_weeks (weekend) values ($1)', [sat]);
      return true;
    });
  }
  async function weekSubject(db, sat, sub) {
    const ck = sat + '|' + sub; if (weekCache.has(ck)) return weekCache.get(ck);      // a frozen weekend never changes
    const r = await db.query('select bank_id, passage, question, right_opt, wrong1, wrong2, wrong3, explanation from pmock_qs where weekend = $1 and subject = $2 order by ord', [sat, sub]);
    if (!r.length) return null;
    const out = r.map((x) => ({ id: String(x.bank_id), p: String(x.passage), q: String(x.question), r: String(x.right_opt), w: [x.wrong1, x.wrong2, x.wrong3].map(String), e: String(x.explanation) }));
    weekCache.set(ck, out); return out;
  }
  async function paper(db, pid, sat, comboKey) {         // [{ id, s, p, q, o:[], k, e }]
    const c = comboOf(comboKey); if (!c) return null;
    const out = [];
    for (let si = 0; si < c.subjects.length; si++) {
      const sub = c.subjects[si], qs = await weekSubject(db, sat, sub); if (!qs) return null;
      const order = shuffle(qs.map((_, i) => i), rng(pid + '|' + sat + '|' + sub));
      order.forEach((qi) => {
        const b = qs[qi], id = 's' + si + 'q' + qi, opts = [b.r].concat(b.w), perm = shuffle([0, 1, 2, 3], rng(pid + '|' + sat + '|' + b.id));
        out.push({ id, s: sub, p: b.p, q: b.q, o: perm.map((oi) => opts[oi]), k: perm.indexOf(0), e: b.e });
      });
    }
    return out;
  }

  /* ---------- attempts ---------- */
  const attObj = (r) => ({
    weekend: String(r.weekend), pid: String(r.pid), name: String(r.name || ''), combo: String(r.combo), started: Number(r.started_ms), deadline: Number(r.deadline_ms),
    answers: (r.answers && typeof r.answers === 'object') ? r.answers : {}, switches: Number(r.switches || 0), submitted: r.submitted_at != null, how: String(r.how || ''),
    scores: [r.s1, r.s2, r.s3, r.s4].map(Number), total: r.total == null ? null : Number(r.total)
  });
  async function attempt(db, sat, pid) {
    const r = await db.query('select a.*, p.name from pmock_attempts a join pmock_people p using (pid) where a.weekend = $1 and a.pid = $2', [sat, pid]);
    return r[0] ? attObj(r[0]) : null;
  }
  async function finish(db, att, how, now) {        // mark what was saved
    const combo = comboOf(att.combo), pp = await paper(db, att.pid, att.weekend, att.combo);
    if (!combo || !pp) return null;
    const m = mark(pp, combo, att.answers), s = [0, 1, 2, 3].map((i) => (i < m.scores.length ? m.scores[i] : null));
    const r = await db.query(
      `update pmock_attempts set submitted_at = to_timestamp($3::double precision / 1000), how = $4, s1 = $5, s2 = $6, s3 = $7, s4 = $8, total = $9
       where weekend = $1 and pid = $2 and submitted_at is null returning pid`, [att.weekend, att.pid, now, how, s[0], s[1], s[2], s[3], m.total]);
    if (r.length) { att.submitted = true; att.how = how; att.scores = m.scores; att.total = m.total; boardCache.delete(att.weekend); }
    return m;
  }
  /* There is no hourly sweep any more: anyone who left without submitting is marked, from the answers saved, the next time the board or their result is read. */
  async function finishExpired(db, sat, now) {
    const rows = await db.query(
      `select a.*, p.name from pmock_attempts a join pmock_people p using (pid)
       where a.submitted_at is null and a.deadline_ms + $2 < $3 ${sat ? 'and a.weekend = $1' : 'and $1::text is null'} order by a.deadline_ms limit 100`, [sat || null, GRACE_SEC * 1000, now]);
    for (const r of rows) { try { await finish(db, attObj(r), 'auto', now); } catch (e) { console.error(e); } }
    return rows.length;
  }

  /* ---------- leaderboard ---------- */
  async function standings(db, sat, now) {          // [{ pid, display, combo, total, rank }] best first, finished attempts only
    const hit = boardCache.get(sat); if (hit && now - hit.at < 30000) return hit.v;
    await finishExpired(db, sat, now);
    const rows = await db.query(
      `select a.pid, a.combo, a.total, p.name, p.show_name from pmock_attempts a join pmock_people p using (pid)
       where a.weekend = $1 and a.submitted_at is not null and a.total is not null order by a.total desc, a.submitted_at asc`, [sat]);
    const list = rows.map((r) => ({ pid: String(r.pid), display: display(r.name, r.show_name), combo: String(r.combo), total: Number(r.total) }));
    list.forEach((x, i) => { x.rank = i && list[i - 1].total === x.total ? list[i - 1].rank : i + 1; });
    boardCache.set(sat, { at: now, v: list }); return list;
  }
  async function boardFor(db, sat, pid, now) {
    const all = await standings(db, sat, now), mine = pid ? all.filter((x) => x.pid === pid)[0] : null;
    const avg = all.length ? Math.round(all.reduce((a, b) => a + b.total, 0) / all.length * 10) / 10 : 0;
    const names = {}; COMBOS.forEach((c) => { names[c.key] = c.name; });
    return { weekend: sat, label: nice(sat), count: all.length, average: avg, top: all.slice(0, BOARD_SIZE).map((x) => ({ rank: x.rank, name: x.display, combo: names[x.combo] || '', total: x.total, me: x.pid === pid })), mine: mine ? { rank: mine.rank, total: mine.total } : null };
  }
  async function result(db, att, now) {
    const c = comboOf(att.combo), b = await standings(db, att.weekend, now), me = b.filter((x) => x.pid === att.pid)[0];
    return { weekend: att.weekend, label: nice(att.weekend), combo: c ? c.name : att.combo, subjects: c ? c.subjects : [], scores: att.scores, total: att.total, rank: me ? me.rank : null, of: b.length, review: now > weekend(att.weekend).end };
  }
  async function view(db, pe, now) {
    const sat = currentSat(now), w = weekend(sat), att = await attempt(db, sat, pe.PID);
    const out = { ok: true, now, name: String(pe.Name), weekend: { sat, label: nice(sat), opens: w.opens, latest: w.latest, minutes: MINUTES }, combos: combosOut() };
    if (att && !att.submitted && now > att.deadline + GRACE_SEC * 1000) { await finish(db, att, 'auto', now); }
    if (att && att.submitted) { out.state = 'done'; out.result = await result(db, att, now); }
    else if (att) { out.state = 'running'; out.combo = att.combo; out.deadline = att.deadline; }
    else if (now < w.opens) out.state = 'wait';
    else if (now > w.latest) { out.state = 'closed'; const nx = weekend(nextSat(sat)); out.next = { sat: nx.sat, label: nice(nx.sat), opens: nx.opens }; }
    else out.state = 'ready';
    const hist = await db.query('select weekend, total from pmock_attempts where pid = $1 and submitted_at is not null order by weekend desc limit 10', [pe.PID]);
    out.history = hist.map((r) => ({ weekend: String(r.weekend), label: nice(String(r.weekend)), total: Number(r.total), review: now > weekend(String(r.weekend)).end }));
    return out;
  }

  /* ---------- weekly top five, for the homepage ---------- */
  async function recordTop(db, sat, now) {
    if (now <= weekend(sat).end) return 0;
    if ((await db.query('select 1 from pmock_top where weekend = $1 limit 1', [sat])).length) return 0;
    await finishExpired(db, sat, now);
    const done = await db.query(
      `select a.pid, a.combo, a.total, p.name, p.phone, p.email, p.show_name from pmock_attempts a join pmock_people p using (pid)
       where a.weekend = $1 and a.submitted_at is not null and a.total is not null order by a.total desc, a.submitted_at asc limit $2`, [sat, TOP_SIZE]);
    if (!done.length) return 0;
    const names = {}; COMBOS.forEach((c) => { names[c.key] = c.name; });
    let prev = null, rank = 0;
    for (let i = 0; i < done.length; i++) {
      const r = done[i], total = Number(r.total); if (total !== prev) rank = i + 1; prev = total;
      await db.query('insert into pmock_top (weekend, rank, pid, name, phone, email, combo, total, shown) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing',
        [sat, rank, r.pid, r.name, r.phone, r.email, names[r.combo] || r.combo, total, display(r.name, r.show_name)]);
    }
    return done.length;
  }
  async function publicTop(db, now) {
    if (topCache.v && now - topCache.at < (topCache.v.top.length ? 300000 : 60000)) return topCache.v;
    const cur = currentSat(now);
    for (const s of [prevSat(cur), cur]) { try { await recordTop(db, s, now); } catch (e) { console.error(e); } }
    const last = await db.query('select max(weekend) as w from pmock_top', []);
    const sat = last[0] && last[0].w ? String(last[0].w) : '';
    const rows = sat ? await db.query('select rank, shown, combo, total from pmock_top where weekend = $1 order by rank, pid', [sat]) : [];
    const out = { ok: true, weekend: sat, label: sat ? nice(sat) : '', top: rows.map((r) => ({ rank: Number(r.rank), name: String(r.shown), combo: String(r.combo), total: Number(r.total) })) };
    topCache.at = now; topCache.v = out; return out;
  }

  /* ---------- the request ---------- */
  async function handle(p) {
    p = p || {};
    try {
      const db = getDb(), op = String(p.op || ''), now = clock();
      if (op === 'info') {
        const sat = currentSat(now), w = weekend(sat), prev = prevSat(sat);
        return { ok: true, now, minutes: MINUTES, weekend: { sat, label: nice(sat), opens: w.opens, latest: w.latest, end: w.end }, combos: combosOut(), sat: (await standings(db, sat, now)).length, last: { sat: prev, label: nice(prev), count: (await standings(db, prev, now)).length } };
      }
      if (op === 'top') { const t = Object.assign({}, await publicTop(db, now)); t.now = now; return t; }
      if (op === 'register') { const r = await register(db, p, now); r.now = now; return r; }
      if (op === 'signin') { const r = await signin(db, p, now); r.now = now; return r; }
      if (op === 'board') {
        const cur = currentSat(now), want = /^\d{4}-\d{2}-\d{2}$/.test(String(p.weekend || '')) ? String(p.weekend) : null;
        const sat = want && want <= cur ? want : (now >= weekend(cur).opens ? cur : prevSat(cur));
        const pe = p.token ? await person(db, p.token) : null;
        const b = await boardFor(db, sat, pe ? pe.PID : '', now); b.ok = true; b.now = now; return b;
      }

      const pe = await person(db, p.token); if (!pe) return { ok: false, error: 'Please sign in again.', signin: true };
      await limit(db, 'pmop' + pe.PID, 900, 600, now);
      if (op === 'me') return view(db, pe, now);

      const sat = currentSat(now), w = weekend(sat);
      if (op === 'start') {
        const att0 = await attempt(db, sat, pe.PID);
        if (att0) return view(db, pe, now);
        if (now < w.opens) return { ok: false, error: 'The mock has not opened yet.' };
        if (now > w.latest) return { ok: false, error: 'The time to start this weekend\'s mock has passed. See you next Saturday.' };
        const combo = comboOf(String(p.combo || '')); if (!combo) return { ok: false, error: 'Choose your subject combination.' };
        if (!(await build(db, sat, now))) return { ok: false, error: 'This weekend\'s paper is not ready yet. Please try again in a few minutes.' };
        await db.query('insert into pmock_attempts (weekend, pid, combo, started_ms, deadline_ms) values ($1, $2, $3, $4, $5) on conflict (weekend, pid) do nothing', [sat, pe.PID, combo.key, now, now + MINUTES * 60000]);
        return view(db, pe, now);
      }

      // everything below needs a sitting; the weekend may be a past one for review and result
      const satWanted = /^\d{4}-\d{2}-\d{2}$/.test(String(p.weekend || '')) ? String(p.weekend) : sat;
      if (op === 'result' || op === 'review') {
        const att = await attempt(db, satWanted, pe.PID);
        if (!att) return { ok: false, error: 'You did not sit the mock that weekend.' };
        if (!att.submitted && now > att.deadline + GRACE_SEC * 1000) await finish(db, att, 'auto', now);
        if (!att.submitted) return { ok: false, error: 'Submit your mock first.' };
        if (op === 'result') { const r = await result(db, att, now); r.ok = true; r.now = now; return r; }
        if (now <= weekend(satWanted).end) return { ok: false, error: 'The answer review opens when the weekend is over (Sunday night), so nobody can pass answers to someone still writing.' };
        const pp = await paper(db, att.pid, att.weekend, att.combo); if (!pp) return { ok: false, error: 'That paper is no longer available.' };
        return { ok: true, now, label: nice(att.weekend), total: att.total, items: pp.map((x) => ({ s: x.s, p: x.p, q: x.q, o: x.o, k: x.k, e: x.e, a: att.answers[x.id] === undefined ? null : att.answers[x.id] })) };
      }

      const att = await attempt(db, sat, pe.PID);
      if (!att) return { ok: false, error: 'Start the mock first.' };
      if (op === 'paper') {
        if (att.submitted) return { ok: false, error: 'You have already submitted this weekend\'s mock.', done: true };
        const pp = await paper(db, att.pid, sat, att.combo); if (!pp) return { ok: false, error: 'The paper could not be loaded. Please refresh.' };
        const c = comboOf(att.combo);
        return { ok: true, now, deadline: att.deadline, combo: att.combo, comboName: c.name, subjects: c.subjects, answers: att.answers, paper: pp.map((x) => ({ id: x.id, s: x.s, p: x.p, q: x.q, o: x.o })) };
      }
      if (op === 'save' || op === 'submit') {
        if (att.submitted) return { ok: true, state: 'done', now };
        const late = now > att.deadline + GRACE_SEC * 1000;
        if (!late && p.answers && typeof p.answers === 'object') {
          const clean = {};
          Object.keys(p.answers).forEach((id) => { const v = Number(p.answers[id]); if (/^s[0-3]q\d{1,3}$/.test(id) && v >= 0 && v <= 3 && Math.floor(v) === v) clean[id] = v; });
          att.answers = clean;
          await db.query('update pmock_attempts set answers = $3::jsonb, switches = $4 where weekend = $1 and pid = $2 and submitted_at is null', [sat, att.pid, JSON.stringify(clean), Math.min(999, Math.max(0, Number(p.switches) || 0))]);
        }
        if (op === 'save') return { ok: true, now, deadline: att.deadline, late };
        await finish(db, att, late ? 'late-auto' : 'student', now);
        return { ok: true, state: 'done', now };
      }
      return { ok: false, error: 'Unknown request.' };
    } catch (e) {
      if (e instanceof UserError) return { ok: false, error: e.message };
      console.error(e); return { ok: false, error: 'Something went wrong. Please try again.' };
    }
  }
  return { handle, build, paper, standings, finishExpired, recordTop };
}

module.exports = { makeMock, mark, rng, shuffle, hash, epoch, dayOf, weekend, currentSat, prevSat, nextSat, phoneNormalise, checkName, display, COMBOS, MINUTES, GRACE_SEC, UserError };
