/**
 * MONO PLANNER — 시험 응시 보안 (lib/sec.js 가 불러 씀)
 *  - 학생은 시험 문서(exams)를 직접 읽지 못함 → 정답을 뺀 시험 정보를 서버가 전달 ('examGet')
 *  - 과목 제출 시 채점·결과 기록·성적 저장·시험 상점·시험 묶음 합치기를 서버가 처리 ('examSubmit')
 * 채점·성적 변환 규칙은 앱(app/main.js)의 gradeExamAnswers / _buildGradesScoresFromResults /
 * _tryMergeGradesForUid 와 같게 맞춰 둠.
 */
const admin = require("firebase-admin");
const TS = () => admin.firestore.FieldValue.serverTimestamp();
const pointRid = require("./pointid.js");

const EXAM_SOURCE_LABELS = { practice: "연습용", daesung: "대성", megastudy: "메가스터디", etoos: "이투스", pyeongga: "평가원", office: "교육청", etc: "기타" };
function examSourceLabel(v) { return EXAM_SOURCE_LABELS[v] || v || null; }
const DEFAULT_NAMES = { ko: "국어", en: "영어", ma: "수학", hi: "한국사", sc: "과학탐구", so: "사회탐구", ex1: "탐구1", ex2: "탐구2" };
const GRADE_REWARD_START_DATE = "2026-08-22";

function r2(x) { return Math.round((+x || 0) * 100) / 100; }
function kstDate() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }

// 정답을 뺀 시험 (학생에게 보내는 형태)
function stripExam(id, ex) {
  const out = JSON.parse(JSON.stringify(ex));
  out.id = id;
  (out.subjects || []).forEach(function (s) {
    (s.questions || []).forEach(function (q) { delete q.answer; delete q.explanation; });
    if (s.questionsByElective) Object.keys(s.questionsByElective).forEach(function (k) {
      (s.questionsByElective[k] || []).forEach(function (q) { delete q.answer; delete q.explanation; });
    });
  });
  delete out.answerKey; delete out.memo; delete out.teacherNote;
  return out;
}

function resolveSubj(subj, el) {
  if (!subj) return subj;
  const patch = {};
  if (subj.questionsByElective && el && subj.questionsByElective[el] && subj.questionsByElective[el].length) patch.questions = subj.questionsByElective[el];
  if (subj.gradeCutoffsByElective && el && subj.gradeCutoffsByElective[el] && subj.gradeCutoffsByElective[el].length) patch.gradeCutoffs = subj.gradeCutoffsByElective[el];
  return Object.keys(patch).length ? Object.assign({}, subj, patch) : subj;
}

function grade(subj, answers) {
  const details = []; let score = 0, totalScore = 0, correctCount = 0; const wrongNumbers = [];
  let mcTotal = 0, mcCorrect = 0, shortTotal = 0, shortCorrect = 0;
  (subj.questions || []).forEach(function (q) {
    totalScore += q.point;
    const studentRaw = answers ? answers[q.no] : undefined;
    let disp, ok;
    if (q.type === "mc") {
      mcTotal++;
      disp = studentRaw != null ? String(studentRaw) : null;
      ok = disp != null && parseInt(disp, 10) === parseInt(q.answer, 10);
      if (ok) mcCorrect++;
    } else if (q.shortMode === "digit") {
      shortTotal++;
      const digits = (studentRaw && studentRaw.digits) ? studentRaw.digits : [0, 0, 0];
      disp = digits.map(function (d) { return String(d); }).join("");
      ok = disp === q.answer;
      if (ok) shortCorrect++;
    } else {
      shortTotal++;
      // 앱(gradeExamAnswers)과 똑같이 맞춤 — 앱 코드의 정규식이 /\\s+/ 라서 실제로는 앞뒤 공백·대소문자만 무시함
      const raw = (studentRaw || "").toString().trim().toLowerCase().replace(/\\s+/g, "");
      const cn = (q.answer || "").toString().trim().toLowerCase().replace(/\\s+/g, "");
      disp = studentRaw || "";
      ok = raw === cn && raw !== "";
      if (ok) shortCorrect++;
    }
    const earned = ok ? q.point : 0;
    score += earned;
    if (ok) correctCount++; else wrongNumbers.push(q.no);
    details.push({ no: q.no, type: q.type, shortMode: q.shortMode || null, studentAnswer: disp, correctAnswer: q.answer, isCorrect: ok, point: q.point, earned: earned, choices: q.type === "mc" ? (q.choices || 5) : null, gradingMode: "auto" });
  });
  return { score: r2(score), totalScore: r2(totalScore), correctCount, wrongNumbers, details, mcAccuracy: mcTotal ? Math.round(mcCorrect / mcTotal * 100) : null, shortAccuracy: shortTotal ? Math.round(shortCorrect / shortTotal * 100) : null };
}

function cutGrade(cutoffs, score) {
  if (!cutoffs || !cutoffs.length) return "";
  const s = cutoffs.slice().sort(function (a, b) { return b.min - a.min; });
  for (let i = 0; i < s.length; i++) if (score >= s[i].min) return String(s[i].grade);
  return "";
}

function namesOf(user) {
  const m = Object.assign({}, DEFAULT_NAMES);
  if (user && Array.isArray(user.subjects)) user.subjects.forEach(function (s) { if (s && s.key) m[s.key] = s.name; });
  return m;
}

function buildScores(exam, results, choices, unknownBy, names) {
  const scores = {}, wrongBySubj = {}, unknownBySubj = {}; const used = [];
  results.forEach(function (r) {
    if (!r) return;
    const sd = (exam.subjects && exam.subjects[r.subjectIndex]) || null;
    const isEx = sd && (sd.subject === "ex1" || sd.subject === "ex2");
    const el = choices && (choices[r.subjectIndex] || choices[String(r.subjectIndex)]);
    const src = (sd && el && sd.gradeCutoffsByElective && sd.gradeCutoffsByElective[el]) ? sd.gradeCutoffsByElective[el] : (sd ? sd.gradeCutoffs : null);
    const g = (sd && sd.gradeCutoffsEnabled && src) ? cutGrade(src, r.score) : "";
    let key, label, group, option;
    if (isEx) {
      group = sd.exCategory || "sc";
      const n = used.filter(function (x) { return x === group; }).length;
      key = group + (n === 0 ? "1" : "3"); used.push(group);
      label = el || (group === "sc" ? "과학탐구" : "사회탐구");
    } else {
      key = r.subject; group = key; label = names[key] || key;
      if (el) { option = el; label = label + " (" + el + ")"; }
    }
    scores[key] = { score: r.score, grade: g, label: label, group: group };
    if (option) scores[key].option = option;
    if (r.wrongNumbers && r.wrongNumbers.length) wrongBySubj[key] = r.wrongNumbers.join(", ");
    const unk = unknownBy && (unknownBy[r.subjectIndex] || unknownBy[String(r.subjectIndex)]);
    if (unk && unk.length) unknownBySubj[key] = unk.slice().sort(function (a, b) { return a - b; }).join(", ");
  });
  return { scores, wrongBySubj, unknownBySubj };
}

function subjName(r, exam, choices, names) {
  const sd = exam.subjects && exam.subjects[r.subjectIndex];
  const el = choices && (choices[r.subjectIndex] || choices[String(r.subjectIndex)]);
  const code = (sd && sd.subject) || r.subject;
  if (/^ex\d+$/.test(code || "")) return el || ((sd && sd.exCategory) === "so" ? "사회탐구" : "과학탐구"); // 성적표 칸 이름과 같게
  const base = names[code] || code;
  return el ? base + " (" + el + ")" : base;
}

async function prevScores(db, uid, gradeType, source) {
  const s = await db.collection("grades").where("uid", "==", uid).get();
  const max = {};
  s.docs.map(function (d) { return d.data(); })
    .filter(function (g) { return (g.type || "mock") === (gradeType || "mock") && (g.examSource || "") === (source || ""); })
    .forEach(function (g) {
      Object.keys(g.scores || {}).forEach(function (k) {
        const v = (g.scores[k] && g.scores[k].score != null) ? parseFloat(g.scores[k].score) : null;
        if (v == null) return;
        if (max[k] === undefined || v > max[k]) max[k] = v;
      });
    });
  return max;
}

async function grantOnce(db, id, data) {
  try { await db.collection("points").doc(id).create(Object.assign({}, data, { createdAt: TS() })); return true; }
  catch (e) { if (e && (e.code === 6 || /already exists/i.test(e.message || ""))) return false; throw e; }
}
async function hadReason(db, uid, reason) {
  const s = await db.collection("points").where("studentUid", "==", uid).where("reason", "==", reason).limit(1).get();
  return !s.empty;
}

// 상점 문서 번호는 "이름"이 아니라 과목 코드·세션 번호로 고정 → 서버·선생님 기기에서 과목 이름이 달라도 1건만
async function examRewards(db, uid, branch, sessionId, exam, results, prev, choices, names) {
  const su = await db.collection("users").doc(uid).get();
  if (su.exists && su.data().graduated === true) return; // 졸업생은 상점 없음
  const base = { branch, studentUid: uid, type: "plus", givenBy: "system", givenByName: "자동지급" };
  const today = kstDate();
  // 1) 응시 완료 +3 — 같은 시험(제목)은 한 번만
  const doneReason = "시험 응시 완료 (" + exam.title + ") (자동)";
  if (!(await hadReason(db, uid, doneReason))) await grantOnce(db, pointRid(uid, doneReason), Object.assign({}, base, { reason: doneReason, points: 3 }));
  // 2) 성적 향상 +10 — 응시 1회·과목 1개당 한 번
  for (const r of results) {
    if (!r) continue;
    if (prev && prev[r.subject] != null && r.score > prev[r.subject]) {
      const upReason = subjName(r, exam, choices, names) + " 성적 향상 (" + prev[r.subject] + "점→" + r.score + "점, " + exam.title + ") (자동)";
      if (!(await hadReason(db, uid, upReason))) await grantOnce(db, pointRid(uid, "up|" + sessionId + "|" + r.subjectIndex), Object.assign({}, base, { reason: upReason, points: 10 }));
    }
  }
  // 3) 등급 달성 1등급 +10 / 2등급 +5 — 성적표(grades)와 같은 과목 칸(key) 기준, 시험·과목·등급당 한 번
  if (today >= GRADE_REWARD_START_DATE) {
    const built = buildScores(exam, results, choices, {}, names);
    for (const key of Object.keys(built.scores)) {
      const sc = built.scores[key], g = String(sc.grade || "");
      const pts = g === "1" ? 10 : g === "2" ? 5 : 0;
      if (!pts) continue;
      const reason = sc.label + " " + g + "등급 달성 (" + exam.title + ") (자동)";
      if (!(await hadReason(db, uid, reason))) await grantOnce(db, gradeRid(uid, exam.title, key, g), Object.assign({}, base, { reason, points: pts }));
    }
  }
}
function gradeRid(uid, examName, key, g) { return pointRid(uid, "grade|" + examName + "|" + key + "|" + g); }

// 시험 묶음 자동 합치기 (앱의 _tryMergeGradesForUid 와 같은 규칙)
async function mergeForStudent(db, examId, uid) {
  const gs = await db.collection("examMergeGroups").where("examIds", "array-contains", examId).get();
  for (const gd of gs.docs) {
    const group = gd.data(), groupId = gd.id, examIds = group.examIds || [];
    if (!examIds.length) continue;
    const s1 = await db.collection("grades").where("examId", "in", examIds.slice(0, 10)).where("uid", "==", uid).get();
    const s2 = await db.collection("grades").where("mergeGroupId", "==", groupId).where("uid", "==", uid).get();
    let list = s1.docs.map(function (d) { return Object.assign({ _id: d.id }, d.data()); }).filter(function (g) { return !g.mergedFrom; });
    list = list.concat(s2.docs.map(function (d) { return Object.assign({ _id: d.id }, d.data()); }));
    if (!list.length) continue;
    const existing = list.find(function (g) { return g.mergeGroupId === groupId; });
    const news = list.filter(function (g) { return g.mergeGroupId !== groupId; });
    if (!news.length) continue;
    const batch = db.batch();
    if (existing) {
      const ms = Object.assign({}, existing.scores), mw = Object.assign({}, existing.wrongBySubj), mu = Object.assign({}, existing.unknownBySubj);
      const mf = (existing.mergedFrom || []).slice(), se = (existing.sourceExamIds || []).slice(), ss = (existing.sourceExamSessionIds || []).slice();
      news.forEach(function (g) {
        const retake = g.examId && (existing.sourceExamIds || []).indexOf(g.examId) >= 0;
        if (retake) {
          const grpOf = function (sc, k) { return ((sc || {})[k] || {}).group || k; };
          const ng = {}; Object.keys(g.scores || {}).forEach(function (k) { ng[grpOf(g.scores, k)] = 1; });
          Object.keys(ms).forEach(function (k) { if (ng[grpOf(ms, k)]) { delete ms[k]; delete mw[k]; delete mu[k]; } });
          Object.keys(g.scores || {}).forEach(function (k) { ms[k] = g.scores[k]; delete mw[k]; delete mu[k]; });
          Object.keys(g.wrongBySubj || {}).forEach(function (k) { mw[k] = g.wrongBySubj[k]; });
          Object.keys(g.unknownBySubj || {}).forEach(function (k) { mu[k] = g.unknownBySubj[k]; });
        }
        Object.keys(g.scores || {}).forEach(function (k) { if (ms[k] === undefined) ms[k] = g.scores[k]; });
        Object.keys(g.wrongBySubj || {}).forEach(function (k) { if (mw[k] === undefined) mw[k] = g.wrongBySubj[k]; });
        Object.keys(g.unknownBySubj || {}).forEach(function (k) { if (mu[k] === undefined) mu[k] = g.unknownBySubj[k]; });
        mf.push(g._id);
        if (g.examId && se.indexOf(g.examId) === -1) se.push(g.examId);
        if (g.examSessionId && ss.indexOf(g.examSessionId) === -1) ss.push(g.examSessionId);
      });
      batch.update(db.collection("grades").doc(existing._id), { scores: ms, wrongBySubj: mw, unknownBySubj: mu, mergedFrom: mf, sourceExamIds: se, sourceExamSessionIds: ss });
    } else {
      if (news.length < 2) continue;
      const ms = {}, mw = {}, mu = {}, se = [], ss = [];
      news.forEach(function (g) {
        Object.keys(g.scores || {}).forEach(function (k) { if (ms[k] === undefined) ms[k] = g.scores[k]; });
        Object.keys(g.wrongBySubj || {}).forEach(function (k) { if (mw[k] === undefined) mw[k] = g.wrongBySubj[k]; });
        Object.keys(g.unknownBySubj || {}).forEach(function (k) { if (mu[k] === undefined) mu[k] = g.unknownBySubj[k]; });
        if (g.examId && se.indexOf(g.examId) === -1) se.push(g.examId);
        if (g.examSessionId && ss.indexOf(g.examSessionId) === -1) ss.push(g.examSessionId);
      });
      const b0 = news[0];
      batch.set(db.collection("grades").doc(), {
        uid, type: b0.type || "mock", examName: group.mergedTitle, examDate: news.map(function (g) { return g.examDate; }).sort()[0],
        scores: ms, wrongBySubj: mw, unknownBySubj: mu, examSource: b0.examSource || null,
        source: "merged_group", mergedFrom: news.map(function (g) { return g._id; }), mergeGroupId: groupId,
        sourceExamIds: se, sourceExamSessionIds: ss, createdAt: TS()
      });
    }
    news.forEach(function (g) { batch.delete(db.collection("grades").doc(g._id)); });
    await batch.commit();
  }
}

// 학생이 이 시험을 볼 수 있는지 (본인 응시 기록이 있어야 함)
async function mySession(db, uid, examId) {
  const s = await db.collection("examSessions").where("studentUid", "==", uid).where("examId", "==", examId).limit(1).get();
  return !s.empty;
}

async function examGet(db, me, uid, b) {
  const ids = Array.isArray(b.examIds) ? b.examIds.slice(0, 30).map(String) : [String(b.examId || "")];
  const staff = me.role === "teacher" || me.role === "master";
  const out = {};
  for (const id of ids) {
    if (!id) continue;
    const d = await db.collection("exams").doc(id).get();
    if (!d.exists) { out[id] = null; continue; }
    const ex = d.data();
    if (!staff) {
      if ((ex.branch || "") !== (me.branch || "")) { out[id] = null; continue; }
      const assigned = Array.isArray(ex.assignedTo) && ex.assignedTo.indexOf(uid) >= 0;
      if (!assigned && !(await mySession(db, uid, id))) { out[id] = null; continue; }
    }
    out[id] = stripExam(id, ex);
  }
  return { status: 200, body: { exams: out } };
}

// 과목 채점 결과를 "한 번만" 기록 — 트랜잭션 안에서 다시 읽어 아직 그 과목이 제출 전일 때만 씀.
// 두 번 누름·서버 강제 제출이 겹치면 먼저 들어온 하나만 성공(false 반환 → 중복 채점·중복 성적·중복 상점 없음).
// 답안 자동 저장(currentAnswers)이 같은 순간에 들어와도 실패하지 않음.
async function claimSubject(db, sref, subjIdx, result, extra) {
  return db.runTransaction(async function (tx) {
    const cur = await tx.get(sref);
    if (!cur.exists) return false;
    const x = cur.data();
    if (x.status === "graded") return false;
    if ((x.currentSubjectIndex || 0) !== subjIdx) return false;
    const rs = (x.subjectResults || []).slice();
    if (rs[subjIdx]) return false;
    rs[subjIdx] = result;
    tx.update(sref, Object.assign({ subjectResults: rs }, extra));
    return rs;
  });
}

// 과목 제출 → 서버 채점
async function examSubmit(db, me, uid, b) {
  const sid = String(b.sessionId || "");
  const subjIdx = parseInt(b.subjIdx, 10);
  const sref = db.collection("examSessions").doc(sid);
  const sd = await sref.get();
  if (!sd.exists) return { status: 404, body: { error: "응시 기록을 찾을 수 없어요." } };
  const sess = sd.data();
  if (sess.studentUid !== uid) return { status: 403, body: { error: "본인 시험만 제출할 수 있어요." } };
  if (sess.status === "graded") return { status: 409, body: { error: "이미 제출된 시험이에요.", graded: true } };
  if ((sess.currentSubjectIndex || 0) !== subjIdx) return { status: 409, body: { error: "지금 응시 중인 과목이 아니에요." } };
  if (sess.subjectResults && sess.subjectResults[subjIdx]) return { status: 409, body: { error: "이미 제출한 과목이에요." } };
  const ed = await db.collection("exams").doc(sess.examId).get();
  if (!ed.exists) return { status: 404, body: { error: "시험을 찾을 수 없어요." } };
  const exam = Object.assign({ id: ed.id }, ed.data());
  const subj = exam.subjects && exam.subjects[subjIdx];
  if (!subj) return { status: 400, body: { error: "과목 정보 없음" } };

  // 마감 시각 확인: 시작 시각 + 시험 시간 + 3분 여유를 넘긴 답안은 받지 않고 저장된 답안으로 채점
  const now = Date.now();
  const startMs = typeof sess.startedAtMs === "number" ? sess.startedAtMs : now;
  const hardDeadline = startMs + (subj.durationMin || 0) * 60000 + 3 * 60000;
  const answers = (now <= hardDeadline && b.answers && typeof b.answers === "object") ? b.answers : (sess.currentAnswers || {});
  const choices = sess.electiveChoices || {};
  const graded = grade(resolveSubj(subj, choices[subjIdx] || choices[String(subjIdx)]), answers);
  const deadlineMs = typeof sess.deadlineMs === "number" ? Math.min(sess.deadlineMs, startMs + (subj.durationMin || 0) * 60000) : startMs + (subj.durationMin || 0) * 60000;
  const result = {
    subject: subj.subject, subjectIndex: subjIdx,
    startedAtMs: deadlineMs - (subj.durationMin || 0) * 60000,
    submittedAtMs: Math.min(now, hardDeadline), autoSubmitted: !!b.autoSubmitted,
    score: graded.score, totalScore: graded.totalScore, correctCount: graded.correctCount,
    wrongNumbers: graded.wrongNumbers, mcAccuracy: graded.mcAccuracy, shortAccuracy: graded.shortAccuracy,
    answers: graded.details
  };
  const results = (sess.subjectResults || []).slice();
  results[subjIdx] = result;
  const isLast = subjIdx >= exam.subjects.length - 1;

  if (!isLast) {
    // 쉬는 시간 마감은 앱이 계산해 보낸 값을 쓰되 1시간을 넘지 않게
    let bd = parseInt(b.breakDeadlineMs, 10);
    if (!(bd > 0)) bd = now;
    bd = Math.min(bd, now + 60 * 60000);
    const okB = await claimSubject(db, sref, subjIdx, result, { status: "break", currentAnswers: {}, currentSubjectIndex: subjIdx + 1, breakDeadlineMs: bd });
    if (!okB) return { status: 409, body: { error: "이미 제출한 과목이에요." } };
    results.splice(0, results.length, ...okB);
    return { status: 200, body: { isLast: false, result, results, breakDeadlineMs: bd } };
  }

  const okG = await claimSubject(db, sref, subjIdx, result, { status: "graded", currentAnswers: {} });
  if (!okG) return { status: 409, body: { error: "이미 제출된 시험이에요.", graded: true } };
  results.splice(0, results.length, ...okG); // 트랜잭션에서 실제로 기록된 결과로 성적·상점 계산
  const ud = await db.collection("users").doc(uid).get();
  const names = namesOf(ud.exists ? ud.data() : null);
  const branch = (ud.exists && ud.data().branch) || exam.branch || "";
  const source = examSourceLabel(exam.examSource) || null;
  let prev = {};
  try { prev = await prevScores(db, uid, exam.gradeType, source); } catch (e) { }
  const built = buildScores(exam, results, choices, sess.unknownBySubj, names);
  let gradeId = null;
  try {
    const gref = await db.collection("grades").add({
      uid, type: exam.gradeType || "mock", examName: exam.title, examDate: kstDate(),
      scores: built.scores, wrongBySubj: built.wrongBySubj, unknownBySubj: built.unknownBySubj,
      examSessionId: sid, examId: exam.id || null, examSource: source, source: "exam_auto", createdAt: TS()
    });
    gradeId = gref.id;
  } catch (e) { console.error("[examSubmit] 성적 저장 실패", e); }
  try { await examRewards(db, uid, branch, sid, exam, results, prev, choices, names); } catch (e) { console.error("[examSubmit] 상점 실패", e); }
  try { await mergeForStudent(db, exam.id, uid); } catch (e) { console.error("[examSubmit] 묶음 합치기 실패", e); }
  const total = r2(results.reduce(function (s, r) { return s + (r ? r.score : 0); }, 0));
  return { status: 200, body: { isLast: true, result, results, totalScore: total, gradeId } };
}

module.exports = { examGet, examSubmit, stripExam, grade, claimSubject, examRewards, namesOf, prevScores, gradeRid, examSourceLabel };
