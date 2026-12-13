/**
 * ExamSeedShahaadah.gs - the Ibtidaaiyyah Certificate (Shahaadah) exam for R\u0101bi\u02BFah Ibtid\u0101\u2019iyyah: 10 essay questions, 10 marks each (100 marks), all marked by a teacher.
 *
 * Run once from the Apps Script editor: choose  examSeedShahaadah  and press Run. Add this as a NEW file next to Exams.gs (replace the earlier version of this file).
 * The exam is created LIVE. If the first version already exists as a Draft, run  examShahaadahGoLive  to make it Live (the questions are updated by examSeedShahaadah first).
 * If the earlier version was already run (an exam called "Shahaadah Exam"), that Draft is renamed and its questions are replaced with these; a Live exam is never touched.
 *   - Subject "Shahaadah" is the tag, so it is listed apart from the Hadeeth and Tawheed finals.
 *   - Kind is left blank on purpose: it is NOT part of the semester report card and adds no row to the Gradebook.
 *   - 180 minutes from when each student presses Start; pass mark 50; the camera stays on; the exam is open for 7 days from its start time.
 * Each question's "model answer" is a marking guide for the teacher; students never see it. Running this twice does nothing the second time.
 */
const EXS_LEVEL = 'R\u0101bi\u02BFah Ibtid\u0101\u2019iyyah';
const EXS_TITLE = 'Ibtidaaiyyah Certificate Exam';
const EXS_OLD_TITLE = 'Shahaadah Exam (Rabi\u02BFah Ibtida\u2019iyyah)';
const EXS_START = '2026-12-14T09:00';
const EXS_INSTR = 'Answer all questions. Your answers should demonstrate a sound understanding of the relevant Islamic sciences, supported with appropriate textual evidence, grammatical analysis, derivations and scholarly explanations where necessary. Each question is worth 10 marks. A teacher marks your answers.';
const EXS_Q = [
 {
  "sec": "Tawheed (التوحيد)",
  "q": "Explain the relationship between Tawheed al-Rubūbiyyah and Tawheed al-Ulūhiyyah as demonstrated in the statements:\n\n«إِذَا سَأَلْتَ فَاسْأَلِ اللهَ، وَإِذَا اسْتَعَنْتَ فَاسْتَعِنْ بِاللهِ»\n\nDiscuss the implications of these statements for a Muslim's understanding of duʿā', istiʿānah, reliance upon Allāh and the limits of seeking assistance from creation. Support your answer with a verse from the holy Qur'an and Hadeeth of the prophet.",
  "guide": "Marking guide: Rubūbiyyah (Allāh alone creates, owns, sustains and controls) is the ground for Ulūhiyyah (He alone is worshipped): because the giver and withholder is Allāh, the request (su'āl) and the seeking of help (istiʿānah) are directed to Him alone. Duʿā' is worship. Istiʿānah in what only Allāh can do is for Him alone. Seeking help from creatures in what they are able to do is permitted, and it does not remove tawakkul. Look for the evidence and a clear link between the two categories. The answer must include a verse (for example Sūratul-Fātiḥah 1:5) and a hadith (this hadith or another)."
 },
 {
  "sec": "Tawheed (التوحيد)",
  "q": "Critically examine the statement:\n\n«وَاعْلَمْ أَنَّ الأُمَّةَ لَوِ اجْتَمَعَتْ عَلَى أَنْ يَنْفَعُوكَ بِشَيْءٍ لَمْ يَنْفَعُوكَ إِلَّا بِشَيْءٍ قَدْ كَتَبَهُ اللهُ لَكَ»\n\nExplain how this statement establishes belief in Qadar, including its good and evil, and discuss how a Muslim reconciles this belief with taking the necessary means to achieve desired outcomes.",
  "guide": "Marking guide: benefit and harm happen only by what Allāh has written; the four levels of Qadar (knowledge, writing, will, creation); good and evil are within His decree. Taking the means is commanded and does not contradict Qadar; the means themselves are part of the decree, and reliance is on Allāh, not on the means. Credit a balanced answer that avoids both fatalism and dependence on means."
 },
 {
  "sec": "Fiqh (الفقه)",
  "q": "Discuss the jurisprudential implications of the instruction «احْفَظِ اللهَ يَحْفَظْكَ». Explain what it means to preserve the rights of Allāh and examine the obligations of a Muslim concerning the preservation of Ṣalāh, fasting, chastity, trusts and the rights of other people.",
  "guide": "Marking guide: preserving Allāh means keeping His commands and prohibitions and His limits. Ṣalāh: its times, conditions and obligations. Fasting: its conditions and what breaks it. Chastity: guarding the private parts and the gaze. Trusts: returning them to their people. Rights of people: justice and avoiding oppression. Allāh's protection (in religion and in worldly affairs) is the reward. Credit relevant evidences and rulings."
 },
 {
  "sec": "Fiqh (الفقه)",
  "q": "Examine the ruling on seeking assistance from other than Allāh in light of the statement «وَإِذَا اسْتَعَنْتَ فَاسْتَعِنْ بِاللهِ». Differentiate between permissible assistance from created beings and assistance that constitutes Shirk. Provide relevant examples and explain the legal principles governing each category. Your examples should include relevant verses from the holy Qur'an",
  "guide": "Marking guide: permissible: asking a living, present person for something within his ability (carrying, teaching, lending, treating), with the heart relying on Allāh. Shirk: asking the dead or the absent for what only Allāh can give (healing, provision, forgiveness, relief of distress) or relying on a creature as the source of benefit and harm. Principles: the object of the request, whether it is within the person's ability, and the state of the heart. Credit clear examples. The examples must include Qur'anic verses (for example Sūratu Yūnus 10:106 on calling on what neither benefits nor harms)."
 },
 {
  "sec": "Sarf (الصرف)",
  "q": "Perform a comprehensive morphological analysis of the following words extracted from the Hadith:\n\n* احْفَظْ\n* يَحْفَظْكَ\n* تَجِدْهُ\n* اسْتَعَنْتَ\n* اجْتَمَعَتْ\n* يَنْفَعُوكَ\n* يَضُرُّوكَ\n\nFor each word, identify its root letters, original verb form, morphological pattern (الوزن الصرفي), category, and any morphological changes that have occurred.",
  "guide": "Marking guide (check against the Madrasah Edition notes): احْفَظْ: ح-ف-ظ, imperative of حَفِظَ, sound. يَحْفَظْكَ: ح-ف-ظ, present jussive (جواب الأمر), sound. تَجِدْهُ: و-ج-د, assimilated (مثال), the wāw drops in the present, jussive. اسْتَعَنْتَ: ع-و-ن, hollow (أجوف), form X (استفعل), original اسْتَعْوَنَ became اسْتَعَانَ (the wāw turns to alif), then the alif drops before the sākin nūn when the lām takes sukūn with the subject tā'. اجْتَمَعَتْ: ج-م-ع, form VIII (افتعل), sound, feminine tā'. يَنْفَعُوكَ: ن-ف-ع, sound, present with the nūn dropped after أنْ. يَضُرُّوكَ: ض-ر-ر, doubled (مضاعف), idghām of the two rā', nūn dropped after أنْ. One mark for each word's root, pattern, category and change, in proportion."
 },
 {
  "sec": "Sarf (الصرف)",
  "q": "Derive the relevant verb forms from the root letters of حَفِظَ، نَفَعَ، ضَرَّ and جَمَعَ. For each, provide the following where applicable:\n\n* الماضي (Past tense).\n* المضارع (Present tense).\n* الأمر (Imperative).\n* المصدر (Verbal noun).\n* اسم الفاعل (Active participle).\n* اسم المفعول (Passive participle).\n\nExplain the morphological differences between the derived forms and how those differences affect their meanings.",
  "guide": "Marking guide: حَفِظَ: يَحْفَظُ، احْفَظْ، حِفْظ، حَافِظ، مَحْفُوظ. نَفَعَ: يَنْفَعُ، انْفَعْ، نَفْع، نَافِع، مَنْفُوع (rare in use). ضَرَّ: يَضُرُّ، ضُرَّ / اضْرُرْ، ضَرّ، ضَارّ، مَضْرُور. جَمَعَ: يَجْمَعُ، اجْمَعْ، جَمْع، جَامِع، مَجْمُوع. Explanation: the active participle names the doer and the passive participle the one acted upon; the verbal noun names the action; the imperative commands; the present is ongoing or future. Credit correct patterns and the change in meaning."
 },
 {
  "sec": "Nahw (النحو)",
  "q": "Provide a detailed grammatical parsing (إعراب) of the following passage, identifying the grammatical position, case or mood, governing factors and relevant grammatical rules:\n\n«إِذَا سَأَلْتَ فَاسْأَلِ اللهَ، وَإِذَا اسْتَعَنْتَ فَاسْتَعِنْ بِاللهِ»\n\nYour answer should particularly examine the grammatical function of إذا, the relationship between the conditional clause and its response, and the grammatical status of the verbs and their objects.",
  "guide": "Marking guide: إذا is an adverb of future time carrying the sense of a condition (ظرف لما يستقبل من الزمان، متضمن معنى الشرط), in the position of nasb, governed by its response. سألتَ: past verb, built on sukūn, the tā' is the subject (فاعل), the clause is the condition (فعل الشرط), no position in إعراب. الفاء: connects the response. فاسألِ: imperative built on the dropped vowel (sukūn), kasra for the two sukūns, the subject is an implied pronoun (أنتَ). اللهَ: object (مفعول به) in nasb. The same for the second sentence; بالله: جار ومجرور connected to فاستعن. Credit correct case, mood and governor."
 },
 {
  "sec": "Nahw (النحو)",
  "q": "Analyse the grammatical structure of the following passage:\n\n«وَاعْلَمْ أَنَّ الأُمَّةَ لَوِ اجْتَمَعَتْ عَلَى أَنْ يَنْفَعُوكَ بِشَيْءٍ لَمْ يَنْفَعُوكَ إِلَّا بِشَيْءٍ قَدْ كَتَبَهُ اللهُ لَكَ»\n\nIdentify and explain the grammatical functions of أنَّ, لو, أنْ, لم, إلا and قد. Furthermore, discuss the grammatical relationship between the conditional construction and its جواب, with a full إعراب of the passage.",
  "guide": "Marking guide: أنَّ: particle that governs the subject in nasb and the predicate in rafʿ; here with its noun and predicate it is in the position of the object of اعلم. لو: a conditional particle (حرف شرط غير جازم, for a matter that did not happen); its response is لم ينفعوك إلا بشيء. أنْ: a particle of nasb with the present verb, together it forms a verbal noun in the position of jarr by عَلَى. لم: particle of jazm, negation and turning the present to the past; the nūn of the verb is dropped. إلا: a particle of exception; here the sentence is an exclusive restriction after a negation. قد: particle of tahqīq (certainty) with the past verb. Credit a full parsing of the remaining words."
 },
 {
  "sec": "Dīwān of Imām ash-Shāfiʿī (ديوان الإمام الشافعي)",
  "q": "Imām ash-Shāfiʿī رحمه الله said:\n\nدعِ الأَيَّامَ تَفْعَلُ مَا تَشَاءُ\nوَطِبْ نَفْسًا إِذَا حَكَمَ الْقَضَاءُ\n\nExplain the relationship between the meaning of these verses and the statement of the Prophet ﷺ:\n\n«رُفِعَتِ الأَقْلَامُ وَجَفَّتِ الصُّحُفُ»\n\nDiscuss the concepts of contentment with divine decree, patience during trials, emotional resilience and the distinction between accepting Allāh's decree and abandoning personal responsibility. Kindly back each with verses from the Qur'an.",
  "guide": "Marking guide: the decree is written and settled (the pens are lifted, the pages are dry), so the believer is content and patient when it comes. The verse calls to a calm heart, not to idleness. Accepting the decree concerns what has happened and what is outside one's control; responsibility remains for the means, the obedience and the choices a person is commanded to make. Credit evidence from the Qur'an and Sunnah and a clear distinction. Each concept must be backed by a verse (for example Sūratut-Tawbah 9:51, Sūratul-Ḥadīd 57:22-23, Sūratul-Baqarah 2:155-156)."
 },
 {
  "sec": "Dīwān of Imām ash-Shāfiʿī (ديوان الإمام الشافعي)",
  "q": "Imām ash-Shāfiʿī رحمه الله also said:\n\nوَمَا مِنْ كَسْرَةٍ إِلَّا سَيَأْتِي بَعْدَهَا\nفَرَجٌ وَمَا مِنْ عُسْرٍ إِلَّا وَيُسْرُ\n\nDiscuss the relationship between the lessons contained in these verses and the Prophetic instruction to preserve one's relationship with Allāh, seek His assistance and trust His decree. How should a student of knowledge apply these lessons when confronted with academic failure, personal difficulties, delayed achievements and uncertainty about the future?",
  "guide": "Marking guide: ease follows hardship (إنَّ مع العسر يسرًا); protecting one's relationship with Allāh brings His protection; seeking His help and relying on Him in difficulty; for the student: patience, repeating effort, learning from failure, du'ā', and good thoughts about Allāh. Ease follows hardship also in Sūratul-Inshirāḥ 94:5-6. NOTE FOR THE EXAMINER: the wording of these two verses is not confirmed against the Dīwān. Check it before this exam goes Live."
 }
];
function exsQuestion_(q) { return '[' + q.sec + ']\n\n' + q.q; }
function examSeedShahaadah() {
  const t = ex_table_('Exams');
  function done(m) { try { ss_().toast(m, SCHOOL_NAME, 20); } catch (e) {} console.log(m); return [m]; }
  if (t.rows.some(function (r) { return String(r.Title).trim() === EXS_TITLE; })) return done('Ibtidaaiyyah Certificate Exam: already there');
  const old = t.rows.filter(function (r) { return String(r.Title).trim() === EXS_OLD_TITLE; })[0];
  const qt = ex_table_('ExamQuestions');
  if (old) {                                                   // the first version was run: update that Draft in place
    if (ex_state_(old) !== 'Draft') return done('The earlier Shahaadah exam is already Live, so it was not changed. Edit its questions in exam-teacher.');
    put_(t, old._row, 'Title', EXS_TITLE); put_(t, old._row, 'Instructions', EXS_INSTR);
    EXS_Q.forEach(function (q, i) {
      const row = qt.rows.filter(function (r) { return key_(r.ExamID) === key_(old.ExamID) && String(r.QID).trim() === String(i + 1); })[0];
      if (row) { put_(qt, row._row, 'Question', exsQuestion_(q)); put_(qt, row._row, 'ModelAnswer', q.guide); }
      else append_(qt, { ExamID: old.ExamID, QID: String(i + 1), Type: 'Written', Question: exsQuestion_(q), A: '', B: '', C: '', D: '', Correct: '', Marks: 10, Explanation: '', ModelAnswer: q.guide, Penalty: '' }, ['ExamID', 'QID', 'Question', 'ModelAnswer']);
    });
    return done('The earlier Shahaadah Draft ' + old.ExamID + ' was renamed "' + EXS_TITLE + '" and its questions updated. Check it in exam-teacher, then press Make live.');
  }
  let n = 0;
  t.rows.forEach(function (r) { const m = /^EX-(\d+)$/.exec(String(r.ExamID).trim().toUpperCase()); if (m) n = Math.max(n, Number(m[1])); });
  const examId = 'EX-' + ('000' + (n + 1)).slice(-3);
  append_(t, { ExamID: examId, Title: EXS_TITLE, Subject: 'Shahaadah', Level: EXS_LEVEL, Start: EXS_START, Minutes: 180, PassMark: 50, OralMarks: 0,
    Instructions: EXS_INSTR, Shuffle: 'FALSE', State: 'Live', CreatedBy: 'SYSTEM', Created: ex_fmt_(ex_now_(), false), Kind: '', Term: schoolTerm_().Key, Instant: 'FALSE', Window: 168, Camera: 'TRUE' },
    ['ExamID', 'Title', 'Subject', 'Level', 'Start', 'Instructions', 'CreatedBy', 'Created', 'Kind', 'Term']);
  EXS_Q.forEach(function (q, i) {
    append_(qt, { ExamID: examId, QID: String(i + 1), Type: 'Written', Question: exsQuestion_(q), A: '', B: '', C: '', D: '', Correct: '', Marks: 10, Explanation: '', ModelAnswer: q.guide, Penalty: '' },
      ['ExamID', 'QID', 'Question', 'ModelAnswer']);
  });
  return done('Ibtidaaiyyah Certificate Exam ' + examId + ' created and LIVE with ' + EXS_Q.length + ' questions.');
}

/* Makes the Ibtidaaiyyah Certificate exam Live (for the copy already created as a Draft). Run examSeedShahaadah first so the questions are the latest. */
function examShahaadahGoLive() {
  const t = ex_table_('Exams'), e = t.rows.filter(function (r) { return String(r.Title).trim() === EXS_TITLE; })[0];
  const m = !e ? 'The Ibtidaaiyyah Certificate exam was not found. Run examSeedShahaadah first.' : ex_state_(e) === 'Live' ? e.ExamID + ' is already Live.' : ex_state_(e) === 'Published' ? e.ExamID + ' is already Published.' : (put_(t, e._row, 'State', 'Live', true), e.ExamID + ' is now Live.');
  try { ss_().toast(m, SCHOOL_NAME, 15); } catch (x) {} console.log(m); return [m];
}
