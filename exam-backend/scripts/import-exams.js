// Copies the exam export (from examExport in Apps Script) into the new Supabase database.
//   node scripts/import-exams.js path\to\himaayah-exam-export-....json --dry-run     (reads the file, shows counts, writes nothing)
//   node scripts/import-exams.js path\to\himaayah-exam-export-....json               (writes; needs DATABASE_URL)
// DATABASE_URL = the Supabase "connection string" (Project settings > Database). Run it again at any time: it updates rows, it does not duplicate them.
const fs = require('fs');

const WAT = '+01:00';                                                    // West Africa Time, no daylight saving
const ts = (v) => { v = String(v == null ? '' : v).trim(); const m = v.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2}))?)?/); return m ? m[1] + 'T' + (m[2] || '00:00') + ':' + (m[3] || '00') + WAT : null; };
const bool = (v, d) => { const k = String(v == null ? '' : v).trim().toUpperCase(); return k === 'TRUE' ? true : k === 'FALSE' ? false : d; };
const int = (v) => { const n = Math.round(Number(v)); return v === '' || v == null || isNaN(n) ? null : n; };
const num = (v) => { const n = Number(v); return v === '' || v == null || isNaN(n) ? null : n; };
const str = (v) => String(v == null ? '' : v);
const json = (v, d) => { try { const j = JSON.parse(String(v || '')); return j == null ? d : j; } catch (e) { return d; } };
const kind = (v) => { const k = String(v || '').trim().toUpperCase(); return k === 'CA1' ? 'CA1' : k === 'CA2' ? 'CA2' : k === 'EXAM' ? 'Exam' : ''; };
const state = (v) => { const k = String(v || 'Draft').trim().toLowerCase(); return k === 'live' ? 'Live' : k === 'published' ? 'Published' : 'Draft'; };

async function importAll(db, d, report) {
  const n = {};
  const run = async (name, rows, sql, map) => { let c = 0; for (const r of rows) { const p = map(r); if (!p) continue; await db.query(sql, p); c++; } n[name] = c; };
  const exams = (d.exams || []).filter((r) => str(r.ExamID).trim() && str(r.Title).trim());
  const ids = new Set(exams.map((r) => str(r.ExamID).trim().toUpperCase()));
  const keep = (r) => ids.has(str(r.ExamID).trim().toUpperCase());

  await run('exams', exams,
    `insert into exams (exam_id,title,subject,level,start_at,minutes,pass_mark,oral_marks,instructions,shuffle,state,created_by,created_at,kind,term,instant,window_hours,camera,draw)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
     on conflict (exam_id) do update set title=$2,subject=$3,level=$4,start_at=$5,minutes=$6,pass_mark=$7,oral_marks=$8,instructions=$9,shuffle=$10,state=$11,created_by=$12,created_at=$13,kind=$14,term=$15,instant=$16,window_hours=$17,camera=$18,draw=$19`,
    (r) => [str(r.ExamID).trim().toUpperCase(), str(r.Title).trim(), str(r.Subject), str(r.Level), ts(r.Start), int(r.Minutes), int(r.PassMark), int(r.OralMarks) || 0, str(r.Instructions), bool(r.Shuffle, true), state(r.State), str(r.CreatedBy).trim(), ts(r.Created), kind(r.Kind), str(r.Term), bool(r.Instant, false), int(r.Window), bool(r.Camera, null), int(r.Draw) || 0]);

  await run('questions', (d.questions || []).filter(keep),
    `insert into exam_questions (exam_id,qid,type,question,option_a,option_b,option_c,option_d,correct,marks,explanation,model_answer,penalty)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     on conflict (exam_id,qid) do update set type=$3,question=$4,option_a=$5,option_b=$6,option_c=$7,option_d=$8,correct=$9,marks=$10,explanation=$11,model_answer=$12,penalty=$13`,
    (r) => { const q = int(r.QID); if (q == null || !str(r.Question).trim()) return null;
      return [str(r.ExamID).trim().toUpperCase(), q, String(r.Type).trim().toLowerCase() === 'written' ? 'Written' : 'MCQ', str(r.Question), str(r.A), str(r.B), str(r.C), str(r.D), str(r.Correct).trim().toUpperCase().slice(0, 1), int(r.Marks) || 1, str(r.Explanation), str(r.ModelAnswer), num(r.Penalty) || 0]; });

  await run('sittings', (d.sittings || []).filter(keep).filter((r) => str(r.StudentID).trim()),
    `insert into exam_sittings (exam_id,student_id,started_at,deadline_at,submitted_at,answers,mcq_score,written_scores,written_marked,comment,marked_by,grant_until,grant_minutes,granted_by,device,seen,strikes,flag_log,auto_submit)
     values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
     on conflict (exam_id,student_id) do update set started_at=$3,deadline_at=$4,submitted_at=$5,answers=$6::jsonb,mcq_score=$7,written_scores=$8::jsonb,written_marked=$9,comment=$10,marked_by=$11,grant_until=$12,grant_minutes=$13,granted_by=$14,device=$15,seen=$16,strikes=$17,flag_log=$18,auto_submit=$19,updated_at=now()`,
    (r) => { const ws = str(r.WrittenScores).trim();
      return [str(r.ExamID).trim().toUpperCase(), str(r.StudentID).trim(), ts(r.Started), ts(r.Deadline), ts(r.Submitted), JSON.stringify(json(r.Answers, {})), num(r.McqScore), ws ? JSON.stringify(json(ws, null)) : null, bool(r.WrittenMarked, false), str(r.Comment), str(r.MarkedBy), ts(r.GrantUntil), int(r.GrantMinutes), str(r.GrantedBy), str(r.Device), str(r.Seen), int(r.Strikes) || 0, str(r.FlagLog), bool(r.AutoSubmit, false)]; });

  await run('oral', (d.oral || []).filter(keep).filter((r) => str(r.StudentID).trim()),
    `insert into exam_oral (exam_id,student_id,slot,score,comment,marked_by) values ($1,$2,$3,$4,$5,$6)
     on conflict (exam_id,student_id) do update set slot=$3,score=$4,comment=$5,marked_by=$6`,
    (r) => [str(r.ExamID).trim().toUpperCase(), str(r.StudentID).trim(), str(r.Slot), num(r.Score), str(r.Comment), str(r.MarkedBy)]);

  await run('resits', (d.resits || []).filter(keep).filter((r) => str(r.StudentID).trim()),
    `insert into exam_resits (exam_id,student_id,reason,requested_at,status,decided_by,decided_at) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (exam_id,student_id) do update set reason=$3,requested_at=$4,status=$5,decided_by=$6,decided_at=$7`,
    (r) => [str(r.ExamID).trim().toUpperCase(), str(r.StudentID).trim(), str(r.Reason), ts(r.At), str(r.Status) || 'Pending', str(r.DecidedBy), ts(r.DecidedAt)]);

  await run('gradebook', (d.gradebook || []).filter((r) => str(r.Term).trim() && str(r.Subject).trim() && str(r.StudentID).trim() && str(r.Component).trim()),
    `insert into gradebook (term,subject,student_id,component,score,entered_by,updated_at) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (term,subject,student_id,component) do update set score=$5,entered_by=$6,updated_at=$7`,
    (r) => [str(r.Term).trim(), str(r.Subject).trim(), str(r.StudentID).trim(), str(r.Component).trim(), num(r.Score), str(r.EnteredBy), ts(r.Updated)]);

  await run('units', (d.units || []).filter((r) => str(r.Subject).trim()),
    `insert into subject_units (subject,units) values ($1,$2) on conflict (subject) do update set units=$2`,
    (r) => [str(r.Subject).trim(), int(r.Units) || 2]);

  const skipped = {};
  ['questions', 'sittings', 'oral', 'resits'].forEach((k) => { const all = (d[k] || []).length; if (all !== n[k]) skipped[k] = all - n[k]; });
  if (report) report(n, skipped);
  return { n, skipped };
}
module.exports = { importAll, ts };

if (require.main === module) {
  (async () => {
    const file = process.argv[2], dry = process.argv.includes('--dry-run');
    if (!file || !fs.existsSync(file)) { console.log('Give the path to the exported .json file.'); process.exit(1); }
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const show = (n, sk) => { console.log('Rows ' + (dry ? 'read' : 'written') + ':', n); if (Object.keys(sk).length) console.log('Skipped (belong to an exam that is not in the list, or have no ID):', sk); };
    if (dry) { const log = { query: async () => {} }; await importAll(log, data, show); return; }
    if (!process.env.DATABASE_URL) { console.log('Set DATABASE_URL first (PowerShell:  $env:DATABASE_URL = "postgresql://..." ).'); process.exit(1); }
    const { Client } = require('pg'); const c = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
    await c.connect(); try { await c.query('begin'); await importAll(c, data, show); await c.query('commit'); console.log('Done.'); } catch (e) { await c.query('rollback'); console.log('Nothing was saved. ' + e.message); process.exit(1); } finally { await c.end(); }
  })();
}
