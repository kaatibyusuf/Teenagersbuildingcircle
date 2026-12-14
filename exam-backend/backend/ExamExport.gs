/* ExamExport.gs — READ-ONLY. Copies the exam tabs into one JSON file in your Google Drive, for moving to the new database.
 * It changes nothing in the sheet. Run examExport() once; the log prints the file's link.
 * It leaves out ExamSnaps (the camera pictures), which are large and are not moved.
 * Add this as a new file next to Exams.gs.
 */
function examExport() {
  const names = { exams: 'Exams', questions: 'ExamQuestions', sittings: 'ExamSittings', oral: 'ExamOral', resits: 'ExamResits', gradebook: 'Gradebook', units: 'SubjectUnits' };
  const out = { exportedAt: new Date().toISOString(), tz: tz_() };
  Object.keys(names).forEach(function (k) {
    let t;
    try { t = table_(names[k]); } catch (e) { out[k] = []; console.log('Skipped ' + names[k] + ': ' + e.message); return; }
    out[k] = t.rows.map(function (r) {
      const o = {};
      Object.keys(r).forEach(function (f) {
        if (f === '_row') return;
        const v = r[f];
        o[f] = v instanceof Date ? Utilities.formatDate(v, tz_(), "yyyy-MM-dd'T'HH:mm:ss") : v == null ? '' : v;
      });
      return o;
    });
    console.log(names[k] + ': ' + out[k].length + ' rows');
  });
  const file = DriveApp.createFile('himaayah-exam-export-' + Utilities.formatDate(new Date(), tz_(), 'yyyyMMdd-HHmm') + '.json', JSON.stringify(out), 'application/json');
  console.log('Saved to Drive: ' + file.getName());
  console.log('Open it here and download it: ' + file.getUrl());
}
