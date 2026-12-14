'use strict';
// Vercel function: POST /api/exam-sync. Receives copies of the exam tabs from Apps Script (ExamSync.gs) so the new database follows the sheet.
// Needs the header x-sync-secret to equal EXAM_SYNC_SECRET (set in Vercel). It refuses to run once EXAM_API_WRITES=1, because from then on the new database is the master copy.
const crypto = require('crypto');
const { getDb } = require('./_lib/db');
const { importAll, ts } = require('./_lib/importer');

const str = (v) => String(v == null ? '' : v);
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const E = (v) => str(v).trim().toUpperCase();

async function prune(db, k) {
  k = k || {};
  const ids = (k.exams || []).map(E).filter(Boolean);
  const have = Number((await db.query('select count(*)::int as n from exams'))[0].n);
  if (!ids.length && have) throw Object.assign(new Error('The sheet sent no exams, so nothing was removed.'), { user: true });
  const out = {};
  const del = async (name, sql, ...arrs) => { const r = await db.query(sql + ' returning 1', arrs); out[name] = r.length; };
  await del('exams', 'delete from exams where exam_id <> all($1::text[])', ids);
  const pairs = (list) => { const a = [], b = []; (list || []).forEach((x) => { a.push(E(x[0])); b.push(str(x[1]).trim()); }); return [a, b]; };
  for (const [name, tbl] of [['sittings', 'exam_sittings'], ['oral', 'exam_oral'], ['resits', 'exam_resits']]) {
    const [a, b] = pairs(k[name]);
    await del(name, `delete from ${tbl} t where not exists (select 1 from unnest($1::text[], $2::text[]) as k(e, s) where k.e = t.exam_id and k.s = t.student_id)`, a, b);
  }
  const qa = [], qb = []; (k.questions || []).forEach((x) => { qa.push(E(x[0])); qb.push(Math.round(Number(x[1]))); });
  await del('questions', 'delete from exam_questions t where not exists (select 1 from unnest($1::text[], $2::int[]) as k(e, q) where k.e = t.exam_id and k.q = t.qid)', qa, qb);
  const g = [[], [], [], []]; (k.gradebook || []).forEach((x) => { for (let i = 0; i < 4; i++) g[i].push(str(x[i]).trim()); });
  await del('gradebook', 'delete from gradebook t where not exists (select 1 from unnest($1::text[], $2::text[], $3::text[], $4::text[]) as k(a, b, c, d) where k.a = t.term and k.b = t.subject and k.c = t.student_id and k.d = t.component)', ...g);
  await del('units', 'delete from subject_units where subject <> all($1::text[])', (k.units || []).map((x) => str(x).trim()));
  return out;
}

async function handleSync(body, deps) {
  deps = deps || {};
  const secret = deps.secret !== undefined ? deps.secret : process.env.EXAM_SYNC_SECRET;
  if (!secret || String(secret).length < 24) return { ok: false, error: 'Sync is not set up (EXAM_SYNC_SECRET is missing or too short).' };
  if (!safeEq(body && body.secret, secret)) return { ok: false, error: 'Not allowed.' };
  const writesOn = deps.writes !== undefined ? deps.writes : process.env.EXAM_API_WRITES === '1';
  if (writesOn) return { ok: false, stop: true, error: 'Sync is off: the new backend is the master copy now.' };
  const db = deps.db || getDb(), part = String(body.part || '');
  const tx = (fn) => (db.tx ? db.tx(fn) : fn(db));
  if (part === 'rows') return tx(async (d) => ({ ok: true, n: (await importAll(d, body.data || {})).n }));
  if (part === 'prune') return tx(async (d) => ({ ok: true, removed: await prune(d, body.keys) }));
  if (part === 'photos') return tx(async (d) => {
    let n = 0;
    for (const r of body.rows || []) {
      const id = str(r.StudentID).trim(); if (!id) continue;
      await d.query(`insert into student_photos (student_id, programme, photo, updated_at) values ($1,$2,$3,$4)
        on conflict (student_id) do update set programme = $2, photo = $3, updated_at = $4`, [id, str(r.Programme) || 'madrasah', str(r.Photo), ts(r.Updated)]); n++;
    }
    return { ok: true, n };
  });
  if (part === 'snaps') return tx(async (d) => {
    let n = 0;
    for (const r of body.rows || []) {
      const e = E(r.ExamID), s = str(r.StudentID).trim(), at = ts(r.At), img = str(r.Img);
      if (!e || !s || !at || !/^data:image\/jpeg;base64,/.test(img)) continue;
      if (!(await d.query('select 1 from exams where exam_id = $1', [e])).length) continue;
      await d.query('insert into exam_snaps (exam_id, student_id, at, img) values ($1,$2,$3::timestamptz,$4) on conflict do nothing', [e, s, at, img]); n++;
    }
    return { ok: true, n };
  });
  return { ok: false, error: 'Unknown part.' };
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({ ok: false, error: 'Use POST.' })); }
  try {
    let body = req.body; if (typeof body === 'string') body = JSON.parse(body || '{}');
    res.statusCode = 200; res.end(JSON.stringify(await handleSync(body)));
  } catch (e) {
    console.error(e); res.statusCode = 200;
    res.end(JSON.stringify({ ok: false, error: e && e.user ? e.message : 'Something went wrong.' }));
  }
};
module.exports.handleSync = handleSync;
