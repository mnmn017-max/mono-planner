/**
 * MONO PLANNER — 단어 Test 응시 보안 (lib/sec.js 가 불러 씀)
 *  학생은 단어 시험지(wordTests: 단어 뜻 = 정답)를 직접 읽지 못함.
 *  - 'wordMeta'   배정된 시험의 이름·폴더·문항 수만
 *  - 'wordStart'  문제(영단어 + 객관식 보기)를 서버가 만들어 주고, 정답은 서버(wordSessions)에만 보관
 *  - 'wordSubmit' 채점·결과 기록·통과 처리·재시험 배정·선생님 알림을 서버가 함
 *  채점·재시험 규칙은 앱의 wordtest.js 를 그대로 불러 써서 앱과 항상 같음.
 */
const admin = require("firebase-admin");
const vm = require("vm");
const fs = require("fs");
const path = require("path");
const TS = () => admin.firestore.FieldValue.serverTimestamp();

function plannerDate() { // 앱과 같게: KST, 새벽 4시 전은 전날
  const d = new Date(Date.now() + 9 * 3600000 - 4 * 3600000);
  return d.toISOString().slice(0, 10);
}
let WT = null;
function core() {
  if (WT) return WT;
  const noop = function () { };
  const el = function () { return { style: {}, appendChild: noop, setAttribute: noop, addEventListener: noop, classList: { add: noop, remove: noop }, querySelector: function () { return null; }, querySelectorAll: function () { return []; } }; };
  const doc = { createElement: el, head: el(), body: el(), addEventListener: noop, querySelector: function () { return null; }, querySelectorAll: function () { return []; }, getElementById: function () { return null; } };
  const win = { addEventListener: noop, document: doc, matchMedia: function () { return { matches: false }; }, innerWidth: 1200, MP_FB: { plannerDate: plannerDate, me: function () { return {}; } } };
  const sb = { window: win, document: doc, localStorage: { getItem: function () { return null; }, setItem: noop, removeItem: noop }, navigator: { userAgent: "" }, setTimeout, clearTimeout, setInterval, clearInterval, console, history: {}, location: { search: "", pathname: "/" } };
  sb.self = win;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "wordtest.js"), "utf8"), sb, { filename: "wordtest.js" });
  WT = win.WT;
  return WT;
}

async function loadAssign(db, uid, id) {
  const d = await db.collection("wordAssign").doc(String(id || "")).get();
  if (!d.exists) return null;
  const a = Object.assign({ id: d.id }, d.data());
  return a.studentUid === uid ? a : null;
}
async function myResults(db, uid) {
  const s = await db.collection("wordResults").where("studentUid", "==", uid).get();
  return s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
}

async function wordMeta(db, me, uid, b) {
  const ids = (Array.isArray(b.testIds) ? b.testIds : []).slice(0, 60).map(String);
  // 본인에게 배정된 시험만
  const as = await db.collection("wordAssign").where("studentUid", "==", uid).get();
  const mine = {}; as.docs.forEach(function (d) { if (d.data().testId) mine[d.data().testId] = 1; });
  const out = {};
  for (const id of ids) {
    if (!mine[id]) continue;
    const t = await db.collection("wordTests").doc(id).get();
    if (!t.exists) continue;
    const x = t.data();
    out[id] = { id, title: x.title || "", folderId: x.folderId || null, type: x.type || null, n: (x.words || []).length, order: x.order || 0 };
  }
  return { status: 200, body: { tests: out } };
}

async function resolveWords(db, uid, a) {
  if (a.words && a.words.length) return a.words;
  if (a.testId) { const t = await db.collection("wordTests").doc(a.testId).get(); return t.exists ? (t.data().words || []) : []; }
  if (a.sourceTestIds && a.sourceTestIds.length) {
    const rs = await myResults(db, uid);
    const seen = {}, out = [];
    rs.filter(function (r) { return a.sourceTestIds.indexOf(r.testId) >= 0; }).forEach(function (r) { (r.answers || []).forEach(function (x) { if (!x.ok && !seen[x.en]) { seen[x.en] = 1; out.push({ en: x.en, ko: x.ko }); } }); });
    return out;
  }
  return [];
}

async function wordStart(db, me, uid, b) {
  const W = core();
  const a = await loadAssign(db, uid, b.assignId);
  if (!a) return { status: 404, body: { error: "시험을 찾지 못했어요" } };
  if (a.status === "passed") return { status: 409, body: { error: "이미 통과한 시험이에요." } };
  if (a.openAt && Date.now() < a.openAt - 60000) return { status: 403, body: { error: "아직 열리지 않은 시험이에요." } };
  const sref = db.collection("wordSessions").doc(a.id);
  const ex = await sref.get();
  if (ex.exists && ex.data().uid === uid && !ex.data().done && ex.data().attempt === (a.attempts || 0)) {
    const x = ex.data();
    return { status: 200, body: { qs: x.qs.map(function (q) { return { en: q.en, opts: q.opts || null, rv: !!q.rv }; }), start: x.start, type: x.type } };
  }
  let words = (await resolveWords(db, uid, a)).filter(function (w) { return w && w.en && w.ko; });
  if (!words.length) {
    if (a.kind === "review") {
      await db.collection("wordAssign").doc(a.id).update({ status: "passed", doneAt: Date.now(), note: "틀린 단어 없음" });
      return { status: 200, body: { empty: "review" } };
    }
    return { status: 200, body: { empty: "none" } };
  }
  // 객관식 보기 재료: 이 시험 단어 + (부족하면) 같은 폴더의 다른 시험 단어
  let pool = words.slice();
  if (pool.length < 8 && a.folderId) {
    const fs2 = await db.collection("wordTests").where("folderId", "==", a.folderId).get();
    fs2.docs.forEach(function (d) { pool = pool.concat(d.data().words || []); });
  }
  const seen = {}; pool = pool.filter(function (w) { if (!w.ko || seen[w.ko]) return false; seen[w.ko] = 1; return true; });
  let rv = [];
  if (a.kind !== "retest" && a.kind !== "review") {
    try {
      const have = {}; words.forEach(function (w) { have[w.en] = 1; });
      rv = W.reviewDue(await myResults(db, uid), plannerDate()).filter(function (x) { return !have[x.en]; }).slice(0, W.RE.reviewMax);
    } catch (e) { rv = []; }
  }
  const type = a.type === "sa" ? "sa" : "mc";
  const shuffle = W._u.shuffle;
  const main = shuffle(words).map(function (w) { return { en: w.en, ko: w.ko, opts: type === "sa" ? null : W._makeOptions(w, pool) }; });
  const extra = rv.map(function (w) { return { en: w.en, ko: w.ko, opts: type === "sa" ? null : W._makeOptions(w, pool.concat(words)), rv: true }; });
  extra.forEach(function (q, i) { const pos = Math.min(main.length, Math.round((i + 1) * main.length / (extra.length + 1)) + i); main.splice(pos, 0, q); });
  const start = Date.now();
  await sref.set({ uid, assignId: a.id, qs: JSON.parse(JSON.stringify(main)), start, type, attempt: a.attempts || 0, done: false, createdAt: TS() });
  return { status: 200, body: { qs: main.map(function (q) { return { en: q.en, opts: q.opts || null, rv: !!q.rv }; }), start, type } };
}

async function pushTo(db, uids, title, body) {
  for (const u of uids) {
    try {
      const d = await db.collection("users").doc(u).get();
      const tok = d.exists ? d.data().fcmToken : null;
      if (!tok) continue;
      await admin.messaging().send({ token: tok, data: { title: String(title).slice(0, 80), body: String(body).slice(0, 200), type: "wordtest" }, webpush: { headers: { Urgency: "high", TTL: "300" }, fcmOptions: { link: "/" } } });
    } catch (e) { }
  }
}

async function wordSubmit(db, me, uid, b) {
  const W = core();
  const a = await loadAssign(db, uid, b.assignId);
  if (!a) return { status: 404, body: { error: "시험을 찾지 못했어요" } };
  const sref = db.collection("wordSessions").doc(a.id);
  const sd = await sref.get();
  if (!sd.exists || sd.data().uid !== uid) return { status: 400, body: { error: "응시 기록이 없어요. 다시 시작해 주세요." } };
  const S = sd.data();
  if (S.done) return { status: 409, body: { error: "이미 제출한 시험이에요." } };
  const given = Array.isArray(b.ans) ? b.ans : [];
  const qs = S.qs.map(function (q, i) { const g = given[i] || {}; return Object.assign({}, q, { ans: g.unknown ? null : (g.ans == null ? null : String(g.ans).slice(0, 200)), unknown: !!g.unknown }); });
  const type = S.type;
  const mainQs = qs.filter(function (q) { return !q.rv; }), n = mainQs.length, cut = W.cutCount(n, a);
  function grade(q) { const ok = !q.unknown && (type === "mc" ? q.ans === q.ko : W.gradeSA(q.ans, q.ko)); return { en: q.en, ko: q.ko, given: q.unknown ? "" : (q.ans || ""), ok: ok, unknown: !!q.unknown }; }
  const answers = mainQs.map(grade), review = qs.filter(function (q) { return q.rv; }).map(grade);
  const po = W.passOf(answers, cut, a.must), score = po.score, passed = po.passed;
  const sec = Math.max(0, Math.round((Date.now() - (S.start || Date.now())) / 1000));
  const today = plannerDate();
  const res = { assignId: a.id, testId: a.testId || null, title: a.title, kind: a.kind || "normal", type: type, folderId: a.folderId || null, studentUid: uid, studentName: me.name || a.studentName || "", score: score, total: n, cut: cut, passed: passed, timeSec: sec, answers: answers, date: today, must: a.must || null, missed: po.missed.length ? po.missed : null, review: review.length ? review : null, teacherUid: a.teacherUid || null, attempt: (a.attempts || 0) + 1, seen: passed, handled: passed, branch: a.branch || me.branch || "", createdAt: TS() };
  const rref = db.collection("wordResults").doc();
  // 한 트랜잭션으로 기록 — 같은 순간에 두 번 제출돼도 결과·재시험은 1개만 (먼저 들어온 제출만 성공)
  const writes = [];
  const batch = { set: function (r, d) { writes.push(["set", r, d]); }, update: function (r, d) { writes.push(["update", r, d]); } };
  batch.set(rref, res);
  batch.update(db.collection("wordAssign").doc(a.id), { status: passed ? "passed" : "failed", attempts: (a.attempts || 0) + 1, lastResultId: rref.id, doneAt: Date.now(), bestScore: Math.max(a.bestScore || 0, score) });
  let retest = null;
  if (!passed && (a.kind !== "retest" || a.autoNext !== false)) {
    const bb = W.buildRetest(answers), op = W.retestOpen(Date.now(), a.kind === "retest");
    retest = { studentUid: uid, studentName: res.studentName, testId: a.testId || null, title: String(a.title).replace(/\s*재시험$/, "") + " 재시험", folderId: a.folderId || null, words: bb.words, total: bb.words.length, must: bb.must, mixed: bb.words.length - bb.must.length, cutN: bb.cutN, cutPct: Math.round(bb.cutN / bb.words.length * 100), cutWrong: null, type: a.type || "mc", date: op.date, openAt: op.openAt, dueAt: W._u.kstMs(op.date, 23, 59), status: "assigned", kind: "retest", parentResultId: rref.id, parentAssignId: a.id, rootAssignId: a.rootAssignId || (a.kind === "retest" ? a.parentAssignId : a.id) || null, round: (a.round || 0) + 1, teacherUid: a.teacherUid || null, teacherName: a.teacherName || "", autoNext: true, auto: true, attempts: 0, branch: a.branch || me.branch || "", createdAt: TS() };
    const nref = db.collection("wordAssign").doc();
    batch.set(nref, retest);
    retest.id = nref.id;
  }
  batch.update(sref, { done: true, resultId: rref.id });
  const claimed = await db.runTransaction(async function (tx) {
    const cur = await tx.get(sref);
    if (!cur.exists || cur.data().done) return false;
    writes.forEach(function (w) { tx[w[0]](w[1], w[2]); });
    return true;
  });
  if (!claimed) return { status: 409, body: { error: "이미 제출한 시험이에요." } };
  if (!passed && a.teacherUid) await pushTo(db, [a.teacherUid], "🔔 단어 Test 미통과", res.studentName + " · " + a.title + " " + score + "/" + n + " (커트 " + cut + ")");
  const outRes = Object.assign({}, res, { id: rref.id }); delete outRes.createdAt;
  if (retest) delete retest.createdAt;
  return { status: 200, body: { res: outRes, retest } };
}

module.exports = { wordMeta, wordStart, wordSubmit, core };
