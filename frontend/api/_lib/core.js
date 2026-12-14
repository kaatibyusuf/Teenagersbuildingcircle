'use strict';
// Faithful ports of the pure exam rules in Exams.gs. An "exam" here is the database row turned into the sheet's field names
// (Title, Level, Start as epoch milliseconds in StartMs, ...), so each function reads like the original.
const C = require('./config');
const key = (v) => String(v == null ? '' : v).trim().toUpperCase();
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const HARD_STOP_MS = C.at(C.EX_HARD_STOP + ':59');

const grade = (percent) => { const n = Math.round(Number(percent) || 0); return n >= 90 ? 'A' : n >= 79 ? 'B' : n >= 60 ? 'C' : n >= 50 ? 'D' : n === 49 ? 'E' : 'F'; };
const kind = (e) => { const k = String(e.Kind || '').trim().toUpperCase(); return k === 'CA1' ? 'CA1' : k === 'CA2' ? 'CA2' : k === 'EXAM' ? 'Exam' : ''; };
const isWritten = (q) => String(q.Type || '').trim().toLowerCase() === 'written';
const marks = (q) => { const n = Math.round(Number(q.Marks)); return n > 0 ? n : 1; };
const options = (q) => ['A', 'B', 'C', 'D'].filter((k) => String(q[k] == null ? '' : q[k]).trim() !== '').map((k) => ({ k, t: String(q[k]).trim() }));
const qid = (q) => String(q.QID === '' || q.QID == null ? 'R' + q._row : q.QID).trim();
const camera = (e) => String(e.Camera).trim().toUpperCase() !== 'FALSE';        // null (blank) counts as on, as in the sheet
const draw = (e) => { const n = Math.floor(num(e.Draw)); return n > 0 ? n : 0; };
const state = (e) => { const s = String(e.State || '').trim(); return s === 'Live' || s === 'Published' ? s : 'Draft'; };
const mins = (e) => Math.max(1, num(e.Minutes));
const pass = (e) => { const n = Number(e.PassMark); return n > 0 && n <= 100 ? n : C.EX_DEFAULT_PASS; };
const start = (e) => (e.StartMs == null ? NaN : e.StartMs);
function windowHours(e) { const raw = String(e.Window == null ? '' : e.Window).trim(); if (raw === '') return C.EX_DEFAULT_WINDOW_HOURS; const n = Number(raw); return isNaN(n) ? C.EX_DEFAULT_WINDOW_HOURS : Math.max(0, Math.min(168, n)); }
function beginBy(e) { const w = windowHours(e), s = start(e); return Math.min(HARD_STOP_MS, w > 0 ? s + w * 3600000 : Math.min(s + mins(e) * 60000, s + C.EX_LATE_MINUTES * 60000)); }
function end(e) { return Math.min(HARD_STOP_MS, windowHours(e) > 0 ? beginBy(e) + mins(e) * 60000 : start(e) + mins(e) * 60000); }

function rng(seedText) {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) { h ^= seedText.charCodeAt(i); h = Math.imul(h, 16777619); }
  return function () { h += 0x6D2B79F5; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function drawn(e, qs, sid) {
  const n = draw(e); if (!n || !sid) return qs;
  const mcq = qs.filter((q) => !isWritten(q)); if (mcq.length <= n) return qs;
  const ids = {}; shuffle(mcq, rng(key(sid) + '|' + key(e.ExamID) + '|draw')).slice(0, n).forEach((q) => { ids[qid(q)] = 1; });
  return qs.filter((q) => isWritten(q) || ids[qid(q)]);
}
function totals(e, qs) {
  let mcq = 0, written = 0, pool = 0;
  qs.forEach((q) => { if (isWritten(q)) written += marks(q); else { mcq += marks(q); pool++; } });
  const dn = draw(e); if (dn && pool > dn) mcq = Math.round(mcq / pool * dn * 100) / 100;
  const oral = Math.max(0, Math.round(num(e.OralMarks)));
  return { mcq, written, oral, all: mcq + written + oral };
}
/* The marks for one student in one exam. sitting = { StudentID, Submitted (true/false), McqScore, WrittenScores (object), WrittenMarked (true/false) }; oralRow = { StudentID, Score } */
function compute(e, qs, sitting, oralRow) {
  qs = drawn(e, qs, sitting ? String(sitting.StudentID || '').trim() : (oralRow ? String(oralRow.StudentID || '').trim() : ''));
  const t = totals(e, qs), hasQs = qs.length > 0, submitted = !!(sitting && sitting.Submitted);
  const wScores = (sitting && sitting.WrittenScores) || {};
  let written = 0; qs.forEach((q) => { if (isWritten(q)) written += Math.min(marks(q), Math.max(0, num(wScores[qid(q)]))); });
  const mcq = submitted ? num(sitting.McqScore) : 0;
  const oralDone = t.oral > 0 && !!oralRow && oralRow.Score !== '' && oralRow.Score != null;
  const oral = oralDone ? Math.min(t.oral, Math.max(0, num(oralRow.Score))) : 0;
  const absent = hasQs && !submitted, writtenDone = t.written === 0 || (submitted && !!sitting.WrittenMarked), oralOk = t.oral === 0 || oralDone;
  const complete = (hasQs ? (absent || writtenDone) : true) && oralOk, score = mcq + written + oral;
  const percent = t.all > 0 ? Math.round(score / t.all * 100) : 0;
  return { totals: t, mcq, written, oral, score, outOf: t.all, percent, grade: grade(percent), passed: percent >= pass(e), complete, absent, submitted, oralDone: !!oralDone };
}
/* The students' level cell: empty = everyone; otherwise a list separated by , or ; (see matches_ in Code.gs) */
function matches(cell, allowed) { const parts = String(cell == null ? '' : cell).split(/[,;]+/).map(key).filter(Boolean); if (!parts.length) return true; return parts.some((p) => p === 'ALL' || allowed.indexOf(p) >= 0); }
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const nice = (day) => { const m = String(day).split('-'); return Number(m[2]) + ' ' + MONTHS[Number(m[1]) - 1] + ' ' + m[0]; };
const fmt = (ms) => new Date(ms + C.WAT_MS).toISOString().slice(0, 16);          // "2026-12-01T09:00" in West Africa time
const schoolTerm = () => { const T = C.SCHOOL_TERM; return { Name: T.Name, Session: T.Session, Hijri: T.Hijri, Key: T.Session + ' ' + T.Name, Label: T.Name + ' · ' + T.Session + ' · ' + T.Hijri, LabelAr: T.NameAr + ' · ' + T.SessionAr + ' · ' + T.HijriAr }; };
const fmtS = (ms) => new Date(ms + C.WAT_MS).toISOString().slice(0, 19);       // "2026-12-01T09:00:05"
const penalty = (q) => { const n = Number(q.Penalty); return n > 0 && n <= 1 ? n : 0; };
const levelKey = (v) => String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1');
function mcqScore(qs, answers) {
  let n = 0;
  qs.forEach((q) => { if (isWritten(q)) return; const y = key(answers[qid(q)]).slice(0, 1); if (y === '') return; if (y === key(q.Correct)) n += marks(q); else n -= penalty(q) * marks(q); });
  return Math.max(0, Math.round(n * 100) / 100);
}
module.exports = { fmtS, penalty, levelKey, mcqScore, key, num, grade, kind, isWritten, marks, options, qid, camera, draw, state, mins, pass, start, windowHours, beginBy, end, rng, shuffle, drawn, totals, compute, matches, nice, fmt, schoolTerm, HARD_STOP_MS };
