// /api/force-submit-exams.js
// 마감시각이 지났는데도 waiting / in_progress / break 상태로 남아있는 시험 세션을
// 서버가 직접 채점·제출 처리하는 안전장치.
//
// 완료된 시험은 클라이언트와 동일하게 기존 성적탭(모의고사/내신)의 grades
// 컬렉션에도 자동으로 저장됩니다.

const admin = require('firebase-admin');
const pointRid = require('../lib/pointid.js');
var EXAM_SOURCE_LABELS = { practice:'연습용', daesung:'대성', megastudy:'메가스터디', etoos:'이투스', pyeongga:'평가원', office:'교육청', etc:'기타' };
function examSourceLabel(v){ return EXAM_SOURCE_LABELS[v] || v || null; }

function parseServiceAccountJson(raw) {
  // FIREBASE_SERVICE_ACCOUNT는 base64로 인코딩되어 저장된 경우가 많다 (줄바꿈/따옴표 이스케이프 문제 회피용).
  // 1) base64로 우선 디코딩 시도 -> JSON.parse
  try {
    var decoded = Buffer.from(raw, 'base64').toString('utf8');
    return JSON.parse(decoded);
  } catch (e) {
    // 2) base64가 아니라 순수 JSON 텍스트로 저장된 경우 그대로 파싱
    return JSON.parse(raw);
  }
}

function buildCredential() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    var parsed;
    try {
      parsed = parseServiceAccountJson(process.env.FIREBASE_SERVICE_ACCOUNT);
    } catch (e) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT 환경변수가 올바른 JSON 형식이 아닙니다 (base64 디코딩도 시도했지만 실패): ' + e.message);
    }
    return admin.credential.cert({
      projectId: parsed.project_id,
      clientEmail: parsed.client_email,
      privateKey: (parsed.private_key || '').replace(/\\n/g, '\n'),
    });
  }
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    });
  }
  throw new Error('Firebase Admin 환경변수를 찾을 수 없습니다. FIREBASE_SERVICE_ACCOUNT 또는 (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY) 중 하나가 Vercel에 설정되어 있어야 합니다.');
}

function ensureAdminInitialized() {
  if (!admin.apps.length) {
    admin.initializeApp({ credential: buildCredential() });
  }
  return admin.firestore();
}

let db; // 핸들러 첫 호출 시 지연 초기화됨
const DEFAULT_SUBJECT_NAMES = { ko: '국어', en: '영어', ma: '수학', hi: '한국사', sc: '과학탐구', so: '사회탐구' };

// 선택과목별로 문항/정답이 따로 설정되어 있으면(questionsByElective), 학생이 실제로
// 고른 선택과목 기준으로 문항을 바꿔치기해서 채점 대상 subj를 만들어줌.
function resolveSubjForGrading(subj, electiveChoice) {
  if (subj && subj.questionsByElective && electiveChoice && subj.questionsByElective[electiveChoice] && subj.questionsByElective[electiveChoice].length) {
    return Object.assign({}, subj, { questions: subj.questionsByElective[electiveChoice] });
  }
  return subj;
}

function gradeExamAnswers(subj, answers) {
  var details = [];
  var score = 0, totalScore = 0, correctCount = 0;
  var wrongNumbers = [];
  var mcTotal = 0, mcCorrect = 0, shortTotal = 0, shortCorrect = 0;

  (subj.questions || []).forEach(function (q) {
    totalScore += q.point;
    var studentRaw = answers ? answers[q.no] : undefined;
    var studentAnswerDisplay, isCorrect, normalizedStudent;

    if (q.type === 'mc') {
      mcTotal++;
      studentAnswerDisplay = studentRaw != null ? String(studentRaw) : null;
      isCorrect = studentAnswerDisplay != null && parseInt(studentAnswerDisplay, 10) === parseInt(q.answer, 10);
      if (isCorrect) mcCorrect++;
    } else if (q.shortMode === 'digit') {
      shortTotal++;
      var digits = (studentRaw && studentRaw.digits) ? studentRaw.digits : [0, 0, 0];
      normalizedStudent = digits.map(function (d) { return String(d); }).join('');
      studentAnswerDisplay = normalizedStudent;
      isCorrect = normalizedStudent === q.answer;
      if (isCorrect) shortCorrect++;
    } else {
      shortTotal++;
      var raw = (studentRaw || '').toString().trim().toLowerCase().replace(/\s+/g, '');
      var correctNorm = (q.answer || '').toString().trim().toLowerCase().replace(/\s+/g, '');
      studentAnswerDisplay = studentRaw || '';
      isCorrect = raw === correctNorm && raw !== '';
      if (isCorrect) shortCorrect++;
    }

    var earned = isCorrect ? q.point : 0;
    score += earned;
    if (isCorrect) correctCount++; else wrongNumbers.push(q.no);

    details.push({
      no: q.no, type: q.type, shortMode: q.shortMode || null,
      studentAnswer: studentAnswerDisplay, correctAnswer: q.answer,
      isCorrect: isCorrect, point: q.point, earned: earned,
      gradingMode: 'auto_server_forced'
    });
  });

  return {
    score: score, totalScore: totalScore, correctCount: correctCount,
    wrongNumbers: wrongNumbers, details: details,
    mcAccuracy: mcTotal ? Math.round(mcCorrect / mcTotal * 100) : null,
    shortAccuracy: shortTotal ? Math.round(shortCorrect / shortTotal * 100) : null
  };
}

function examTodayDateStr() {
  var now = new Date();
  var kst = new Date(now.getTime() + (9 * 60 + now.getTimezoneOffset()) * 60000);
  var y = kst.getFullYear(), m = String(kst.getMonth() + 1).padStart(2, '0'), d = String(kst.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}

async function getSubjectLabel(studentUid, key, cache) {
  if (cache[studentUid] === undefined) {
    try {
      var uDoc = await db.collection('users').doc(studentUid).get();
      var subs = uDoc.exists && Array.isArray(uDoc.data().subjects) ? uDoc.data().subjects : null;
      var map = {};
      if (subs) subs.forEach(function (s) { map[s.key] = s.name; });
      cache[studentUid] = map;
    } catch (e) { cache[studentUid] = {}; }
  }
  return cache[studentUid][key] || DEFAULT_SUBJECT_NAMES[key] || key;
}

function computeGradeFromCutoffs(cutoffs, score) {
  if (!cutoffs || !cutoffs.length) return '';
  var sorted = cutoffs.slice().sort(function (a, b) { return b.min - a.min; });
  for (var i = 0; i < sorted.length; i++) {
    if (score >= sorted[i].min) return String(sorted[i].grade);
  }
  return '';
}

var GRADE_REWARD_START_DATE = '2026-08-22';

async function getPrevSubjectScores(studentUid, gradeType, examSource) {
  try {
    var snap = await db.collection('grades').where('uid', '==', studentUid).get();
    var docs = snap.docs.map(function (d) { return d.data(); })
      .filter(function (g) { return (g.type || 'mock') === (gradeType || 'mock') && (g.examSource || '') === (examSource || ''); });
    var maxBySubj = {};
    docs.forEach(function (g) {
      if (!g.scores) return;
      Object.keys(g.scores).forEach(function (key) {
        var s = (g.scores[key] && g.scores[key].score != null) ? parseInt(g.scores[key].score, 10) : null;
        if (s == null) return;
        if (maxBySubj[key] === undefined || s > maxBySubj[key]) maxBySubj[key] = s;
      });
    });
    return maxBySubj;
  } catch (e) { return {}; }
}

async function awardGradeLevelReward(studentUid, branch, subjectLabel, gradeValue, examName, examDateStr) {
  if (!examDateStr || examDateStr < GRADE_REWARD_START_DATE) return;
  var pts = gradeValue === '1' ? 10 : gradeValue === '2' ? 5 : 0;
  if (!pts) return;
  var reason = subjectLabel + ' ' + gradeValue + '등급 달성 (' + examName + ') (자동)';
  try {
    await addPointOnce({
      branch: branch, studentUid: studentUid, type: 'plus', reason: reason, points: pts,
      givenBy: 'system', givenByName: '자동지급'
    });
  } catch (e) {}
}

// 같은 학생·같은 사유 상점이 이미 있으면 다시 주지 않음 (중복 지급 방지)
async function addPointOnce(data) {
  try {
    var dup = await db.collection('points').where('studentUid', '==', data.studentUid).where('reason', '==', data.reason).limit(1).get();
    if (!dup.empty) return false;
    var row = Object.assign({}, data, { createdAt: admin.firestore.FieldValue.serverTimestamp() });
    // 문서 번호를 앱 제출(lib/exam.js)과 같게 고정 → 동시에 처리돼도 1건만 생김
    await db.collection('points').doc(pointRid(data.studentUid, data.reason)).create(row);
    return true;
  } catch (e) { return false; }
}

async function awardExamRewards(studentUid, branch, exam, results, prevScores, subjectNameCache, sessionId) {
  try { var su = await db.collection('users').doc(studentUid).get(); if (su.exists && su.data().graduated === true) return; } catch (e) {} // 졸업생은 상점 없음
  var todayStr = examTodayDateStr();

  await addPointOnce({
    branch: branch, studentUid: studentUid, type: 'plus',
    reason: '시험 응시 완료 (' + exam.title + ') (자동)', points: 3,
    givenBy: 'system', givenByName: '자동지급'
  }, true);

  for (var i = 0; i < results.length; i++) {
    var r = results[i];
    if (!r) continue;
    var subjName = await getSubjectLabel(studentUid, r.subject, subjectNameCache);
    var subjDef = (exam.subjects && exam.subjects[r.subjectIndex]) || null;

    // 같은 과목(r.subject 키)끼리만 비교되므로 이걸로 충분함 - 연습용 시험도 향상 판정에 포함
    if (prevScores && prevScores[r.subject] != null && r.score > prevScores[r.subject]) {
      await addPointOnce({
        branch: branch, studentUid: studentUid, type: 'plus',
        reason: subjName + ' 성적 향상 (' + prevScores[r.subject] + '점→' + r.score + '점, ' + exam.title + ') (자동)', points: 10,
        givenBy: 'system', givenByName: '자동지급'
      }, true);
    }

    if (subjDef && subjDef.gradeCutoffsEnabled && subjDef.gradeCutoffs) {
      var grade = computeGradeFromCutoffs(subjDef.gradeCutoffs, r.score);
      await awardGradeLevelReward(studentUid, branch, subjName, grade, exam.title, todayStr);
    }
  }
}

async function writeExamResultToGrades(studentUid, sessionId, examId, exam, results, subjectNameCache, electiveChoices) {
  var scores = {}, wrongBySubj = {};
  var usedExploreKeys = [];
  for (var i = 0; i < results.length; i++) {
    var r = results[i];
    if (!r) continue;
    var subjDef = (exam.subjects && exam.subjects[r.subjectIndex]) || null;
    var isExplore = subjDef && (subjDef.subject === 'ex1' || subjDef.subject === 'ex2');
    var chosenElective = electiveChoices && electiveChoices[r.subjectIndex];
    var grade = (subjDef && subjDef.gradeCutoffsEnabled && subjDef.gradeCutoffs) ? computeGradeFromCutoffs(subjDef.gradeCutoffs, r.score) : '';

    var key, label, group, option;
    if (isExplore) {
      group = (subjDef && subjDef.exCategory) || 'sc';
      var n = usedExploreKeys.filter(function (g) { return g === group; }).length;
      key = group + (n === 0 ? '1' : '3');
      usedExploreKeys.push(group);
      label = chosenElective || (group === 'sc' ? '과학탐구' : '사회탐구');
    } else {
      key = r.subject; group = key;
      label = await getSubjectLabel(studentUid, r.subject, subjectNameCache);
      if (chosenElective) { option = chosenElective; label = label + ' (' + chosenElective + ')'; }
    }

    scores[key] = { score: r.score, grade: grade, label: label, group: group };
    if (option) scores[key].option = option;
    if (r.wrongNumbers && r.wrongNumbers.length) wrongBySubj[key] = r.wrongNumbers.join(', ');
  }
  return db.collection('grades').add({
    uid: studentUid,
    type: exam.gradeType || 'mock',
    examName: exam.title,
    examDate: examTodayDateStr(),
    scores: scores,
    wrongBySubj: wrongBySubj,
    examSessionId: sessionId,
    examId: examId || null,
    examSource: examSourceLabel(exam.examSource),
    source: 'exam_auto_forced',
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  });
}


// ── 모의고사 일정 연동: 서버가 시험을 강제 제출했을 때, 학생의 "오늘 할 일"에 자동 추가된
// 시험 투두(sch_<일정ID>)도 완료로 맞춰 둠. 실패해도 기존 제출/채점 흐름에는 영향 없음(전부 try/catch).
function fmtHMSServer(sec) {
  sec = Math.max(0, Math.round(sec));
  var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}
function examSecFromResultsServer(results, exam) {
  var tot = 0;
  (results || []).forEach(function (r, i) {
    if (!r || typeof r.startedAtMs !== 'number' || typeof r.submittedAtMs !== 'number') return;
    var sec = Math.max(0, (r.submittedAtMs - r.startedAtMs) / 1000);
    var subj = exam && exam.subjects && exam.subjects[i];
    var cap = subj && subj.durationMin ? subj.durationMin * 60 : 4 * 3600;
    tot += Math.min(sec, cap);
  });
  return Math.round(tot);
}
async function syncScheduleTodoDone(studentUid, examId, exam, results) {
  try {
    var snap = await db.collection('examSchedules').where('studentUid', '==', studentUid).where('examId', '==', examId).get();
    if (snap.empty) return;
    var sec = examSecFromResultsServer(results, exam);
    for (var k = 0; k < snap.docs.length; k++) {
      var sch = snap.docs[k];
      await sch.ref.set({ status: 'done', doneAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }).catch(function () {});
      var tRef = db.collection('todos').doc('sch_' + sch.id);
      var tDoc = await tRef.get();
      if (!tDoc.exists) continue; // 학생이 아직 앱을 안 열었으면 학생 앱이 열릴 때 알아서 만들고 완료 처리함
      var td = tDoc.data();
      if (td.examSec > 0) continue; // 이미 시험 시간이 반영됨(중복 방지)
      var extra = td.extraSec || 0;
      await tRef.update({
        status: 'done', examSec: sec, extraSec: extra, studyTime: fmtHMSServer(sec + extra),
        completedAt: admin.firestore.FieldValue.serverTimestamp()
      });
    }
  } catch (e) { console.error('일정 투두 동기화 실패(무시)', studentUid, examId, e); }
}

module.exports = async function handler(req, res) {
  try {
    db = ensureAdminInitialized();
  } catch (e) {
    console.error('Firebase Admin 초기화 실패', e);
    return res.status(500).json({ error: 'Firebase Admin 초기화 실패: ' + e.message });
  }

  var authHeader = req.headers['authorization'] || '';
  var cronSecret = process.env.CRON_SECRET;
  var isCron = cronSecret && authHeader === 'Bearer ' + cronSecret;

  if (!isCron) {
    var idToken = authHeader.replace(/^Bearer\s+/i, '');
    if (!idToken) return res.status(401).json({ error: '인증 정보가 없습니다' });
    try {
      var decoded = await admin.auth().verifyIdToken(idToken);
      var userDoc = await db.collection('users').doc(decoded.uid).get();
      var role = userDoc.exists ? userDoc.data().role : null;
      if (role !== 'master') return res.status(403).json({ error: '마스터 계정만 실행할 수 있습니다' });
    } catch (e) {
      return res.status(401).json({ error: '인증 실패: ' + e.message });
    }
  }

  var now = Date.now();
  var scanned = 0, forceSubmittedSubjects = 0, movedToBreak = 0, fullyCompleted = 0, waitingStarted = 0, errors = 0;
  var subjectNameCache = {};

  try {
    var waitingSnap = await db.collection('examSessions').where('status', '==', 'waiting').get();
    for (var w = 0; w < waitingSnap.docs.length; w++) {
      var wDoc = waitingSnap.docs[w];
      var wSess = wDoc.data();
      scanned++;
      try {
        var wExamDoc = await db.collection('exams').doc(wSess.examId).get();
        if (!wExamDoc.exists) continue;
        var wExam = wExamDoc.data();
        if (!wExam.startAtMs || wExam.startAtMs > now) continue;
        var wSubjIdx = wSess.currentSubjectIndex || 0;
        var wSubj = wExam.subjects[wSubjIdx];
        if (!wSubj) continue;
        await wDoc.ref.update({
          status: 'in_progress',
          startedAtMs: wExam.startAtMs,
          deadlineMs: wExam.startAtMs + wSubj.durationMin * 60000,
          currentAnswers: {},
          listeningPlayed: false
        });
        waitingStarted++;
      } catch (e) {
        console.error('대기중 세션 시작 처리 실패', wDoc.id, e);
        errors++;
      }
    }

    var inProgressSnap = await db.collection('examSessions')
      .where('status', '==', 'in_progress')
      .get();

    for (var i = 0; i < inProgressSnap.docs.length; i++) {
      var sessDoc = inProgressSnap.docs[i];
      var sess = sessDoc.data();
      scanned++;
      if (!sess.deadlineMs || sess.deadlineMs > now) continue;

      try {
        var examDoc = await db.collection('exams').doc(sess.examId).get();
        if (!examDoc.exists) continue;
        var exam = examDoc.data();
        var subjIdx = sess.currentSubjectIndex || 0;
        // 항상 "현재" 시험 설정으로 채점 - 선생님이 배점/정답을 고치면 이미 응시중이던
        // 학생에게도 그대로 반영되도록 함 (요청사항)
        var subj = exam.subjects[subjIdx];
        if (!subj) continue;

        var graded = gradeExamAnswers(resolveSubjForGrading(subj, sess.electiveChoices && sess.electiveChoices[subjIdx]), sess.currentAnswers || {});
        var subjectResult = {
          subject: subj.subject,
          subjectIndex: subjIdx,
          startedAtMs: sess.deadlineMs - subj.durationMin * 60000,
          submittedAtMs: now,
          autoSubmitted: true,
          forcedByServer: true,
          score: graded.score,
          totalScore: graded.totalScore,
          correctCount: graded.correctCount,
          wrongNumbers: graded.wrongNumbers,
          mcAccuracy: graded.mcAccuracy,
          shortAccuracy: graded.shortAccuracy,
          answers: graded.details
        };

        var results = (sess.subjectResults || []).slice();
        results[subjIdx] = subjectResult;

        var isLastSubject = (subjIdx >= exam.subjects.length - 1);

        if (isLastSubject) {
          // 읽은 뒤 학생 제출이 먼저 처리됐으면 건너뜀 (중복 채점·중복 상점 방지)
          try {
            await sessDoc.ref.update({
              status: 'graded',
              subjectResults: results,
              currentAnswers: {}
            }, { lastUpdateTime: sessDoc.updateTime });
          } catch (e) { if (e && (e.code === 9 || /precondition/i.test(e.message || ''))) continue; throw e; }
          // "직전 최고점" 조회는 반드시 이번 성적을 저장하기 전에 해야 함 - 순서가 바뀌면
          // 방금 막 저장한 이번 점수 자신이 최고점 비교 대상에 섞여 들어가서, 진짜 신기록을
          // 세워도 "자기 자신보다 높지 않다"고 판정되어 상점이 안 나가는 버그가 생김
          var prevScores = await getPrevSubjectScores(sess.studentUid, exam.gradeType, examSourceLabel(exam.examSource));
          await writeExamResultToGrades(sess.studentUid, sessDoc.id, sess.examId, exam, results, subjectNameCache, sess.electiveChoices);
          await awardExamRewards(sess.studentUid, exam.branch, exam, results, prevScores, subjectNameCache, sessDoc.id);
          await syncScheduleTodoDone(sess.studentUid, sess.examId, exam, results);
          fullyCompleted++;
        } else {
          var breakMin = subj.breakAfterMin || 0;
          try {
            await sessDoc.ref.update({
              status: 'break',
              subjectResults: results,
              currentAnswers: {},
              currentSubjectIndex: subjIdx + 1,
              breakDeadlineMs: now + breakMin * 60000
            }, { lastUpdateTime: sessDoc.updateTime });
          } catch (e) { if (e && (e.code === 9 || /precondition/i.test(e.message || ''))) continue; throw e; }
          movedToBreak++;
        }
        forceSubmittedSubjects++;
      } catch (e) {
        console.error('세션 강제제출 실패', sessDoc.id, e);
        errors++;
      }
    }

    var breakSnap = await db.collection('examSessions')
      .where('status', '==', 'break')
      .get();

    for (var j = 0; j < breakSnap.docs.length; j++) {
      var bDoc = breakSnap.docs[j];
      var bSess = bDoc.data();
      scanned++;
      if (!bSess.breakDeadlineMs || bSess.breakDeadlineMs > now) continue;
      try {
        var examDoc2 = await db.collection('exams').doc(bSess.examId).get();
        if (!examDoc2.exists) continue;
        var exam2 = examDoc2.data();
        var nextIdx = bSess.currentSubjectIndex || 0;
        var nextSubj = exam2.subjects[nextIdx];
        if (!nextSubj) continue;
        await bDoc.ref.update({
          status: 'in_progress',
          startedAtMs: now,
          deadlineMs: now + nextSubj.durationMin * 60000,
          currentAnswers: {},
          listeningPlayed: false
        });
      } catch (e) {
        console.error('쉬는시간 전환 실패', bDoc.id, e);
        errors++;
      }
    }

    return res.status(200).json({
      scanned: scanned,
      waitingStarted: waitingStarted,
      forceSubmittedSubjects: forceSubmittedSubjects,
      movedToBreak: movedToBreak,
      fullyCompleted: fullyCompleted,
      errors: errors
    });
  } catch (e) {
    console.error('force-submit-exams 전체 실패', e);
    return res.status(500).json({ error: e.message });
  }
};
