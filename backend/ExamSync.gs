/* ExamSync.gs: keeps the new exam database (Supabase) in step with the exam tabs in this sheet.
 * It only READS the sheet and sends copies to https://www.himaayahschools.com/api/exam-sync. It changes nothing here.
 * Add this as a NEW file next to Exams.gs. Then:
 *   1. Project Settings > Script properties > add  EXAM_SYNC_SECRET  (the same long random value you put in Vercel as EXAM_SYNC_SECRET).
 *   2. Run  examSyncNow  once (choose it in the function list). Check the log says "Sync done".
 *   3. Run  examSyncSetup  once. It makes a trigger that runs every minute. A run does almost nothing when the sheet has not changed.
 * When the day comes to switch writes to the new backend, the server answers "stop" and this file removes its own trigger.
 * Run  examSyncStop  at any time to stop it by hand, and  examSyncStatus  to see where it is.
 */
const EXS_URL = 'https://www.himaayahschools.com/api/exam-sync';
const EXS_CHUNK_CHARS = 2500000;          // each request stays under Vercel's 4.5 MB limit
const EXS_MAX_CHUNKS_PER_RUN = 12;        // camera photos catch up over several runs if there are many

function exs_secret_() {
  const s = PropertiesService.getScriptProperties().getProperty('EXAM_SYNC_SECRET');
  if (!s || String(s).length < 24) throw new Error('Add the script property EXAM_SYNC_SECRET first (at least 24 characters).');
  return s;
}
function exs_post_(body) {
  body.secret = exs_secret_();
  const r = UrlFetchApp.fetch(EXS_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
  let d; try { d = JSON.parse(r.getContentText()); } catch (e) { throw new Error('The server did not answer properly (HTTP ' + r.getResponseCode() + ').'); }
  if (d && d.stop) { examSyncStop(); throw new Error(d.error); }
  if (!d || !d.ok) throw new Error((d && d.error) || 'The server refused the data.');
  return d;
}
function exs_rows_(name) {
  const t = name === 'StudentPhotos' ? ph_table_() : ex_table_(name);        // both make the tab if it is missing
  return t.rows.map(function (r) {
    const o = {};
    Object.keys(r).forEach(function (f) {
      if (f === '_row') return;
      const v = r[f];
      o[f] = v instanceof Date ? Utilities.formatDate(v, tz_(), "yyyy-MM-dd'T'HH:mm:ss") : v == null ? '' : v;
    });
    return o;
  });
}
function exs_send_in_chunks_(listName, rows, base, maxChunks) {
  let chunk = [], size = 0, sent = 0, chunks = 0;
  const flush = function () {
    if (!chunk.length) return;
    const data = Object.assign({ examIds: base.examIds }, {}); data[listName] = chunk;
    exs_post_({ part: 'rows', data: data });
    sent += chunk.length; chunks++; chunk = []; size = 0;
  };
  rows.forEach(function (r) {
    const n = JSON.stringify(r).length;
    if (size + n > EXS_CHUNK_CHARS) flush();
    chunk.push(r); size += n;
  });
  flush();
  return sent;
}

function examSyncNow(force) {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) { console.log('Another sync is running.'); return; }
  try {
    const props = PropertiesService.getScriptProperties();
    exs_secret_();
    const upd = DriveApp.getFileById(ss_().getId()).getLastUpdated().getTime();
    const changed = !!force || String(upd) !== String(props.getProperty('EXS_LAST') || '');
    const pendingSnaps = props.getProperty('EXS_SNAPS_PENDING') === '1';
    if (!changed && !pendingSnaps) return;                                   // nothing new: cost is one small call
    const t0 = Date.now();

    if (changed) {
      const exams = exs_rows_('Exams'), examIds = exams.map(function (r) { return String(r.ExamID || '').trim().toUpperCase(); }).filter(String);
      if (!examIds.length) throw new Error('The Exams tab has no exams, so nothing was sent.');
      const questions = exs_rows_('ExamQuestions'), sittings = exs_rows_('ExamSittings'), oral = exs_rows_('ExamOral'), resits = exs_rows_('ExamResits'),
        gradebook = exs_rows_('Gradebook'), units = exs_rows_('SubjectUnits');
      exs_post_({ part: 'rows', data: { exams: exams, examIds: examIds, oral: oral, resits: resits, gradebook: gradebook, units: units } });
      exs_send_in_chunks_('questions', questions, { examIds: examIds });
      exs_send_in_chunks_('sittings', sittings, { examIds: examIds });
      const s = function (v) { return String(v == null ? '' : v).trim(); };
      exs_post_({ part: 'prune', keys: {
        exams: examIds,
        questions: questions.map(function (r) { return [s(r.ExamID), s(r.QID)]; }),
        sittings: sittings.map(function (r) { return [s(r.ExamID), s(r.StudentID)]; }),
        oral: oral.map(function (r) { return [s(r.ExamID), s(r.StudentID)]; }),
        resits: resits.map(function (r) { return [s(r.ExamID), s(r.StudentID)]; }),
        gradebook: gradebook.map(function (r) { return [s(r.Term), s(r.Subject), s(r.StudentID), s(r.Component)]; }),
        units: units.map(function (r) { return s(r.Subject); }) } });

      // profile photos: the ones changed since last time, and every cleared one (so a removed photo is removed there too)
      const mark = props.getProperty('EXS_PHOTO_MARK') || '', photos = exs_rows_('StudentPhotos');
      const fresh = photos.filter(function (r) { return !String(r.Photo || '') || String(r.Updated || '') > mark; });
      if (fresh.length) {
        let top = mark, batch = [], size = 0;
        const flushP = function () { if (batch.length) { exs_post_({ part: 'photos', rows: batch }); batch = []; size = 0; } };
        fresh.forEach(function (r) {
          const n = String(r.Photo || '').length + 200;
          if (size + n > EXS_CHUNK_CHARS) flushP();
          batch.push(r); size += n; if (String(r.Updated || '') > top) top = String(r.Updated);
        });
        flushP();
        props.setProperty('EXS_PHOTO_MARK', top);
      }
      props.setProperty('EXS_LAST', String(upd));
    }

    // camera photos: the tab only grows, so send the rows added since last time
    const snapRows = exs_rows_('ExamSnaps');
    let done = Number(props.getProperty('EXS_SNAP_ROWS') || 0);
    if (done > snapRows.length) done = 0;                                    // rows were removed by hand: send again, the server ignores repeats
    let chunks = 0;
    while (done < snapRows.length && chunks < EXS_MAX_CHUNKS_PER_RUN) {
      const batch = []; let size = 0;
      while (done + batch.length < snapRows.length) {
        const r = snapRows[done + batch.length], n = String(r.Img || '').length + 200;
        if (batch.length && size + n > EXS_CHUNK_CHARS) break;
        batch.push(r); size += n;
      }
      exs_post_({ part: 'snaps', rows: batch });
      done += batch.length; chunks++;
      props.setProperty('EXS_SNAP_ROWS', String(done));
    }
    props.setProperty('EXS_SNAPS_PENDING', done < snapRows.length ? '1' : '0');
    console.log('Sync done in ' + Math.round((Date.now() - t0) / 1000) + 's.' + (done < snapRows.length ? ' Camera photos continue on the next run.' : ''));
  } finally { lock.releaseLock(); }
}

function examSyncSetup() {
  examSyncStop();
  ScriptApp.newTrigger('examSyncRun_').timeBased().everyMinutes(1).create();
  console.log('Sync trigger made: every minute.');
}
function examSyncRun_() { try { examSyncNow(false); } catch (e) { console.error('Exam sync: ' + e.message); } }
function examSyncStop() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'examSyncRun_') ScriptApp.deleteTrigger(t); });
}
function examSyncStatus() {
  const p = PropertiesService.getScriptProperties();
  const on = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'examSyncRun_'; });
  console.log('Trigger: ' + (on ? 'on' : 'off') + ' | last sheet change sent: ' + (p.getProperty('EXS_LAST') ? new Date(Number(p.getProperty('EXS_LAST'))).toString() : 'never') +
    ' | camera photos sent: ' + (p.getProperty('EXS_SNAP_ROWS') || 0) + ' | profile photo mark: ' + (p.getProperty('EXS_PHOTO_MARK') || 'none'));
}
