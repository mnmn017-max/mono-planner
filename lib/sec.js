/**
 * MONO PLANNER — 보안 서버 기능 (/api/sec → api/card-archive.js?sec=1 로 연결)
 * Vercel 함수 개수 제한 때문에 card-archive 함수 안에서 처리한다.
 *
 * 학생 기기가 직접 쓰면 조작할 수 있는 기록(상점·벌점 상쇄 등)을 서버가 조건을 직접 확인하고 기록한다.
 * 모든 요청: Authorization: Bearer <Firebase ID 토큰>, POST { action, ... }
 *
 *  action 'auto'    학생 자동 상점 { kind: 'plannerGoal' | 'streak' | 'weekly' | 'top5entry', date? }
 *  action 'offset'  상점으로 벌점 상쇄 { amount, targetUid? }  (학생=본인, 선생님=지정 학생)
 *  action 'gradeReward' 성적 등급 상점 { gradeId }  (선생님만 — 학생이 직접 입력한 성적은 자동 지급하지 않음)
 *
 * 자동 상점 기록은 문서 번호를 'auto_<학생>_<종류>_<기간>'으로 고정해서 같은 상점이 두 번 생기지 않는다.
 */
const admin = require("firebase-admin");

function ensure() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT 환경변수가 없습니다.");
  let j;
  try { j = JSON.parse(Buffer.from(raw, "base64").toString("utf-8")); } catch (e) { j = JSON.parse(raw); }
  admin.initializeApp({ credential: admin.credential.cert(j) });
}
const TS = () => admin.firestore.FieldValue.serverTimestamp();
const pointRid = require("./pointid.js");

// KST 기준 날짜 (오프셋 일수)
function kstNow() { return new Date(Date.now() + 9 * 3600000); }
function kstDate(offsetDays) {
  const d = new Date(Date.now() + 9 * 3600000 + (offsetDays || 0) * 86400000);
  return d.toISOString().slice(0, 10);
}
function kstMonth() { return kstDate(0).slice(0, 7); }
function hms2s(t) {
  if (!t || typeof t !== "string") return 0;
  const p = t.split(":");
  return (parseInt(p[0], 10) || 0) * 3600 + (parseInt(p[1], 10) || 0) * 60 + (parseInt(p[2], 10) || 0);
}

// 학생별 공부 시간 합계 — 하루 18시간을 넘는 기록은 비정상으로 보고 하루 18시간까지만 인정
function studyTotals(docs, ok) {
  const day = {};
  docs.forEach(function (d) {
    const t = d.data(); if (!t.uid || !ok(t.uid)) return;
    const sec = hms2s(t.studyTime); if (!(sec > 0)) return;
    const k = t.uid + "|" + (t.date || "");
    day[k] = (day[k] || 0) + sec;
  });
  const tm = {};
  Object.keys(day).forEach(function (k) { const u = k.split("|")[0]; tm[u] = (tm[u] || 0) + Math.min(day[k], 18 * 3600); });
  return tm;
}

// 같은 문서 번호로 한 번만 기록 (이미 있으면 false)
async function grantOnce(db, id, data) {
  try {
    await db.collection("points").doc(id).create(Object.assign({}, data, { createdAt: TS() }));
    return true;
  } catch (e) {
    if (e && (e.code === 6 || /already exists/i.test(e.message || ""))) return false;
    throw e;
  }
}
// 예전(앱이 직접 기록하던 시절)에 같은 사유로 이미 받은 상점이 있는지
async function hadReason(db, uid, reason) {
  const s = await db.collection("points").where("studentUid", "==", uid).where("reason", "==", reason).limit(1).get();
  return !s.empty;
}

// 상점 잔액 계산 — 앱 화면과 같은 방식 (누적 상점·벌점에서 상쇄만큼 양쪽 차감, 사용(spend)은 상점에서 차감)
async function balanceOf(db, uid) {
  const u = await db.collection("users").doc(uid).get();
  if (u.exists && u.data().graduated === true) return { plus: 0, minus: 0, rawPlus: 0, rawMinus: 0, offset: 0, spend: 0, graduated: true }; // 졸업생: 기록은 보관, 잔액은 0
  const s = await db.collection("points").where("studentUid", "==", uid).get();
  let plus = 0, minus = 0, offset = 0, spend = 0;
  s.docs.forEach(function (d) {
    const p = d.data(), n = parseInt(p.points, 10) || 0;
    if (p.type === "plus") plus += n;
    else if (p.type === "minus") minus += n;
    else if (p.type === "offset") offset += n;
    else if (p.type === "spend") spend += n;
  });
  return { plus: Math.max(0, plus - offset - spend), minus: Math.max(0, minus - offset), rawPlus: plus, rawMinus: minus, offset, spend };
}

async function autoPoints(db, me, uid, b) {
  if (me.role !== "student") return { status: 403, body: { error: "학생 계정에서만 받을 수 있어요." } };
  if (me.suspended === true) return { status: 403, body: { error: "정지된 계정" } };
  if (me.graduated === true) return { status: 200, body: { granted: false, reason: "graduated" } }; // 졸업생은 상벌점 없음
  const branch = me.branch || "";
  const base = { branch, studentUid: uid, type: "plus", givenBy: "system", givenByName: "자동지급" };
  const kind = b.kind;

  if (kind === "plannerGoal") {
    // 오늘(또는 자정 직후 어제) 할 일이 6개 이상이고 모두 완료일 때 +3
    const date = String(b.date || "");
    if (date !== kstDate(0) && date !== kstDate(-1)) return { status: 400, body: { error: "날짜 오류" } };
    const s = await db.collection("todos").where("uid", "==", uid).where("date", "==", date).get();
    const todos = s.docs.map((d) => d.data());
    if (todos.length <= 5) return { status: 200, body: { granted: false, reason: "할 일 5개 이하" } };
    if (todos.some((t) => t.status !== "done")) return { status: 200, body: { granted: false, reason: "미완료 있음" } };
    const reason = "플래너 목표 100% 달성 (" + date + ", " + todos.length + "개) (자동)";
    if (await hadReason(db, uid, reason)) return { status: 200, body: { granted: false, reason: "이미 받음" } };
    const ok = await grantOnce(db, "auto_" + uid + "_p100_" + date, Object.assign({}, base, { reason, points: 3 }));
    return { status: 200, body: { granted: ok, points: ok ? 3 : 0 } };
  }

  if (kind === "streak") {
    // 플래너 제출 직후 호출. 제출 시각(서버 기록)으로 지연 여부를 판단하고 연속 일수는 서버가 계산
    const date = String(b.date || "");
    if (date !== kstDate(0) && date !== kstDate(-1)) return { status: 400, body: { error: "날짜 오류" } };
    const pd = await db.collection("planners").doc(uid + "_" + date).get();
    if (!pd.exists) return { status: 400, body: { error: "제출 기록 없음" } };
    const p = pd.data();
    const uref = db.collection("users").doc(uid);
    const result = await db.runTransaction(async function (tx) {
      const u = (await tx.get(uref)).data() || {};
      if (u.plannerStreakLastDate === date) return { streak: u.plannerStreak || 0, changed: false };
      const at = p.submittedAt && p.submittedAt.toMillis ? p.submittedAt.toMillis() : Date.now();
      const kh = new Date(at + 9 * 3600000).getUTCHours();
      const late = kh >= 14 || p.late === true;
      const y = new Date(Date.parse(date + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
      const streak = late ? 0 : (u.plannerStreakLastDate === y ? (u.plannerStreak || 0) + 1 : 1);
      tx.update(uref, { plannerStreak: streak, plannerStreakLastDate: date });
      return { streak, changed: true };
    });
    let granted = false, gp = 0;
    const pcfg = await require("./pts.js").loadConfig(db, branch);
    if (result.changed && result.streak > 0 && date >= pcfg.startDate) {
      // 새 규정: 7일 +5 · 30일 +20 · 100일 +50 (그 뒤 100일마다 +50)
      const it = pcfg.items.pl_streak, th = it.th, n = result.streak;
      let p = 0; th.forEach(function (t, i) { if (n === t) p = it.pts[i]; });
      if (!p && n > th[th.length - 1] && n % th[th.length - 1] === 0) p = it.pts[it.pts.length - 1];
      if (p && it.on !== false) { granted = await grantOnce(db, "auto_" + uid + "_streak_" + date, Object.assign({}, base, { reason: "플래너 " + n + "일 연속 제출 (자동)", points: p, auto: "v2", item: "pl_streak" })); gp = granted ? p : 0; }
    } else if (result.changed && result.streak > 0 && result.streak % 30 === 0) {
      granted = await grantOnce(db, "auto_" + uid + "_streak_" + date, Object.assign({}, base, { reason: "플래너 " + result.streak + "일 연속 제출 (자동)", points: 20 }));
      gp = granted ? 20 : 0;
    }
    return { status: 200, body: { streak: result.streak, granted, points: gp } };
  }

  if (kind === "weekly") {
    // 월요일(KST)에만: 지난 7일 벌점 없음 +5, 결석 벌점 없음 +5
    if (kstNow().getUTCDay() !== 1) return { status: 200, body: { granted: [] } };
    const wk = kstDate(0);
    // 새 규정 시작 뒤에는 서버 예약 실행(lib/pts.js)이 모든 학생에게 같은 문서 번호로 줌
    if (wk >= (await require("./pts.js").loadConfig(db, branch)).startDate) return { status: 200, body: { granted: [] } };
    const since = admin.firestore.Timestamp.fromMillis(Date.now() - 7 * 86400000);
    const s = await db.collection("points").where("studentUid", "==", uid).where("type", "==", "minus").where("createdAt", ">", since).get();
    const minus = s.docs.map((d) => d.data());
    const out = [];
    if (!minus.length && await grantOnce(db, "auto_" + uid + "_wkclean_" + wk, Object.assign({}, base, { reason: "주 단위 생활관리 벌점 없음 (자동)", points: 5 }))) out.push("주 단위 벌점 없음 +5점");
    if (!minus.some((p) => (p.reason || "").indexOf("결석") >= 0) && await grantOnce(db, "auto_" + uid + "_wknoabs_" + wk, Object.assign({}, base, { reason: "주 단위 결석 없음 (자동)", points: 5 }))) out.push("주 단위 결석 없음 +5점");
    return { status: 200, body: { granted: out } };
  }

  if (kind === "top5entry") {
    // 이번 달 순공시간 TOP5 진입 +5 (지점 안 이용 중인 학생 기준, 서버가 직접 집계)
    const month = kstMonth();
    const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
    const [ts, us] = await Promise.all([
      db.collection("todos").where("date", ">=", month + "-01").where("date", "<=", month + "-" + String(last).padStart(2, "0")).get(),
      db.collection("users").where("role", "==", "student").get()
    ]);
    const valid = {};
    us.docs.forEach(function (d) { const x = d.data(); if ((!x.branch || x.branch === branch) && x.suspended !== true && x.graduated !== true) valid[d.id] = true; });
    const tm = studyTotals(ts.docs, function (u) { return !!valid[u]; });
    const top = Object.keys(tm).sort((a, c) => tm[c] - tm[a]).slice(0, 5);
    if (top.indexOf(uid) < 0) return { status: 200, body: { granted: false } };
    const reason = month + " 순공시간 TOP5 진입 (자동)";
    if (await hadReason(db, uid, reason)) return { status: 200, body: { granted: false } };
    const ok = await grantOnce(db, "auto_" + uid + "_top5e_" + month, Object.assign({}, base, { reason, points: 5 }));
    return { status: 200, body: { granted: ok, points: ok ? 5 : 0 } };
  }
  return { status: 400, body: { error: "알 수 없는 종류" } };
}

async function offsetPoints(db, me, uid, b) {
  const amount = parseInt(b.amount, 10);
  if (!(amount > 0) || amount > 10000) return { status: 400, body: { error: "상쇄할 점수를 확인해 주세요." } };
  const staff = me.role === "teacher" || me.role === "master";
  const target = staff && b.targetUid ? String(b.targetUid) : uid;
  if (!staff && target !== uid) return { status: 403, body: { error: "권한 없음" } };
  const tu = await db.collection("users").doc(target).get();
  if (!tu.exists || tu.data().role !== "student") return { status: 400, body: { error: "학생을 찾을 수 없어요." } };
  if (me.role === "teacher" && (tu.data().branch || "") !== (me.branch || "")) return { status: 403, body: { error: "다른 지점 학생" } };
  if (tu.data().graduated === true) return { status: 400, body: { error: "졸업생은 상벌점을 쓰지 않아요." } };
  // 새 규정(시작일부터): 벌점 1점 상쇄에 상점 offsetRatio점, 한 달 offsetMonthCap점까지
  const P = require("./pts.js"), C = require("./ptcore.js");
  const pcfg = await P.loadConfig(db, tu.data().branch || "");
  const newRule = kstDate(0) >= pcfg.startDate;
  const ratio = newRule ? Math.max(1, parseInt(pcfg.offsetRatio, 10) || 1) : 1;
  // 동시에 두 번 눌러도 잔액·한도를 넘지 않도록 학생별 잠금 문서로 직렬화
  const lockRef = db.collection("pointLocks").doc(target);
  const out = await db.runTransaction(async function (tx) {
    await tx.get(lockRef);
    const bal = await balanceOf(db, target);
    const used = newRule ? await P.offsetUsed(db, target, kstMonth()) : 0;
    const max = newRule ? C.offsetMax(pcfg, bal, used) : Math.min(bal.plus, bal.minus);
    if (amount > max) {
      if (newRule && used >= pcfg.offsetMonthCap) return { err: "이번 달 상쇄 한도(벌점 " + pcfg.offsetMonthCap + "점)를 다 썼어요." };
      return { err: "최대 " + max + "점까지만 상쇄할 수 있어요" + (newRule ? " (벌점 1점에 상점 " + ratio + "점 · 이번 달 남은 한도 " + Math.max(0, pcfg.offsetMonthCap - used) + "점)" : " (보유 상점 또는 벌점 부족)") };
    }
    const ref = db.collection("points").doc();
    tx.set(ref, {
      branch: tu.data().branch || "", studentUid: target, type: "offset",
      reason: "상점으로 벌점 상쇄 (" + (me.name || "") + ")", points: amount, ratio: ratio,
      givenBy: uid, givenByName: me.name || "", createdAt: TS()
    });
    // 상쇄 비용 중 1:1을 넘는 부분은 '사용'으로 상점에서만 뺌 (잔액 계산식은 그대로)
    if (ratio > 1) tx.set(db.collection("points").doc(ref.id + "_fee"), {
      branch: tu.data().branch || "", studentUid: target, type: "spend",
      reason: "벌점 상쇄 비용 (벌점 " + amount + "점 × 상점 " + ratio + "점)", points: amount * (ratio - 1), offsetId: ref.id,
      givenBy: uid, givenByName: me.name || "", createdAt: TS()
    });
    tx.set(lockRef, { at: TS() });
    return { ok: true, cost: amount * ratio };
  });
  if (out.err) return { status: 400, body: { error: out.err } };
  return { status: 200, body: { ok: true, cost: out.cost } };
}

// 상쇄 화면 안내: 비율·이번 달 남은 한도·최대 상쇄 가능 점수
async function offsetInfo(db, me, uid, b) {
  const staff = me.role === "teacher" || me.role === "master";
  const target = staff && b.targetUid ? String(b.targetUid) : uid;
  if (!staff && target !== uid) return { status: 403, body: { error: "권한 없음" } };
  const tu = await db.collection("users").doc(target).get();
  if (!tu.exists) return { status: 404, body: { error: "학생 없음" } };
  const P = require("./pts.js"), C = require("./ptcore.js");
  const pcfg = await P.loadConfig(db, tu.data().branch || "");
  const bal = await balanceOf(db, target);
  const newRule = kstDate(0) >= pcfg.startDate;
  const used = newRule ? await P.offsetUsed(db, target, kstMonth()) : 0;
  return { status: 200, body: { newRule, ratio: newRule ? pcfg.offsetRatio : 1, cap: newRule ? pcfg.offsetMonthCap : null, used, plus: bal.plus, minus: bal.minus,
    max: newRule ? C.offsetMax(pcfg, bal, used) : Math.min(bal.plus, bal.minus), startDate: pcfg.startDate } };
}

var GRADE_REWARD_START_DATE = "2026-08-22";
async function gradeReward(db, me, uid, b) {
  if (me.role !== "teacher" && me.role !== "master") return { status: 403, body: { error: "선생님만" } };
  const g = await db.collection("grades").doc(String(b.gradeId || "")).get();
  if (!g.exists) return { status: 404, body: { error: "성적 없음" } };
  const x = g.data();
  const date = x.examDate || "";
  if (!date || date < GRADE_REWARD_START_DATE) return { status: 200, body: { granted: 0 } };
  const su = await db.collection("users").doc(x.uid).get();
  if (su.exists && su.data().graduated === true) return { status: 200, body: { granted: 0 } }; // 졸업생은 상점 없음
  const branch = (su.exists && su.data().branch) || "";
  let n = 0;
  for (const key of Object.keys(x.scores || {})) {
    const s = x.scores[key]; if (!s) continue;
    const gv = String(s.grade || "");
    const pts = gv === "1" ? 10 : gv === "2" ? 5 : 0;
    if (!pts) continue;
    const reason = (s.label || key) + " " + gv + "등급 달성 (" + (x.examName || "") + ") (자동)";
    if (await hadReason(db, x.uid, reason)) continue;
    const id = pointRid(x.uid, "grade|" + (x.examName || "") + "|" + key + "|" + gv); // lib/exam.js gradeRid 와 같은 번호
    if (await grantOnce(db, id, { branch, studentUid: x.uid, type: "plus", reason, points: pts, givenBy: "system", givenByName: "자동지급" })) n++;
  }
  return { status: 200, body: { granted: n } };
}


// ---------- 등불 복습지: 학생에게는 쌍둥이 정답을 뺀 팩을 주고, 제출 채점은 서버가 함 ----------
async function dbLoad(db, me, uid, sheetId) {
  const sd = await db.collection("reviewSheets").doc(String(sheetId || "")).get();
  if (!sd.exists) return { err: [404, "복습지를 찾을 수 없어요."] };
  const sh = sd.data();
  const staff = me.role === "teacher" || me.role === "master";
  if (!staff && sh.uid !== uid) return { err: [403, "본인 복습지만 볼 수 있어요."] };
  if (!staff && sh.status === "pending") return { err: [403, "아직 선생님이 발행하지 않은 복습지예요."] };
  const pid = sh.packId || sh.examId;
  const pm = await db.collection("deungbulPacks").doc(String(pid)).get();
  if (!pm.exists) return { err: [404, "등불 데이터가 아직 연결되지 않았어요."] };
  const us = await db.collection("deungbulPacks").doc(String(pid)).collection("units").get();
  const units = us.docs.map(function (d) { return d.data(); }).sort(function (a, b) { return (a._order || 0) - (b._order || 0); });
  return { sh, sref: sd.ref, meta: pm.data(), units };
}
async function dbPack(db, me, uid, b) {
  const x = await dbLoad(db, me, uid, b.sheetId);
  if (x.err) return { status: x.err[0], body: { error: x.err[1] } };
  const locked = x.sh.status === "submitted" && !x.sh.needsResubmit;
  const meta = Object.assign({}, x.meta); delete meta.answer_key; delete meta.answerKey;
  if (!meta.packId) meta.packId = x.sh.packId || x.sh.examId;
  const units = JSON.parse(JSON.stringify(x.units));
  // 제출 전에는 쌍둥이 정답을 보내지 않음
  if (!locked) units.forEach(function (u) { (u.items || []).forEach(function (it) { if (it.twin_a) delete it.twin_a.answer; }); });
  return { status: 200, body: { meta, units } };
}
async function dbSubmit(db, me, uid, b) {
  const x = await dbLoad(db, me, uid, b.sheetId);
  if (x.err) return { status: x.err[0], body: { error: x.err[1] } };
  const sh = x.sh;
  if (sh.uid !== uid) return { status: 403, body: { error: "본인 복습지만 제출할 수 있어요." } };
  if (!(sh.status === "assigned" || (sh.status === "submitted" && sh.needsResubmit))) return { status: 409, body: { error: "이미 제출된 복습지예요." } };
  const ans = (b.ans && typeof b.ans === "object") ? JSON.parse(JSON.stringify(b.ans)) : {};
  const idx = {};
  x.units.forEach(function (u) { (u.items || []).forEach(function (it) { idx[u.section + ":" + it.no] = it; }); });
  let ok = 0, nTw = 0;
  (sh.items || []).forEach(function (it) {
    const tw = idx[it.k] && idx[it.k].twin_a;
    const a = ans[it.k] || (ans[it.k] = {});
    if (!tw) { delete a.twinOk; return; }
    nTw++; a.twinOk = !!(a.twin != null && Number(a.twin) === Number(tw.answer)); if (a.twinOk) ok++;
  });
  const t = Date.now();
  const resubmit = sh.status === "submitted" && sh.submittedAtMs;
  const late = resubmit ? !!sh.late : t > (sh.dueAtMs || 0);
  const upd = { reviewAnswers: ans, status: "submitted", late: late, twinCorrect: ok, twinTotal: nTw, needsResubmit: false };
  if (resubmit) upd.resubmittedAtMs = t; else upd.submittedAtMs = t;
  // 같은 순간 두 번 제출돼도 한 번만 (트랜잭션 안에서 아직 제출 가능한 상태인지 다시 확인)
  const okSub = await db.runTransaction(async function (tx) {
    const cur = (await tx.get(x.sref)).data() || {};
    if (!(cur.status === "assigned" || (cur.status === "submitted" && cur.needsResubmit))) return false;
    tx.update(x.sref, upd);
    return true;
  });
  if (!okSub) return { status: 409, body: { error: "이미 제출된 복습지예요." } };
  return { status: 200, body: { upd } };
}

// ---------- 같은 시험 전체 통계 (학생용): 이름·학생 구분 없이 점수·오답만 보냄 ----------
async function examStats(db, me, uid, b) {
  const name = String(b.examName || "").slice(0, 200);
  if (!name) return { status: 400, body: { error: "시험 이름 없음" } };
  const norm = function (x) { return String(x || "").replace(/\s+/g, "").toLowerCase(); };
  let docs = (await db.collection("grades").where("examName", "==", name).get()).docs;
  if (!docs.length) docs = (await db.collection("grades").get()).docs.filter(function (d) { return norm(d.data().examName) === norm(name); });
  const us = await db.collection("users").where("role", "==", "student").get();
  const sameBranch = {};
  us.docs.forEach(function (d) { if ((d.data().branch || "") === (me.branch || "")) sameBranch[d.id] = 1; });
  const list = docs.map(function (d) { return d.data(); }).filter(function (g) { return sameBranch[g.uid]; })
    .map(function (g) {
      const sc = {};
      Object.keys(g.scores || {}).forEach(function (k) { sc[k] = { score: (g.scores[k] || {}).score, grade: (g.scores[k] || {}).grade }; });
      return { scores: sc, wrongBySubj: g.wrongBySubj || {} };
    });
  // 순서로 누구인지 짐작하지 못하게 섞어서 보냄
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = list[i]; list[i] = list[j]; list[j] = t; }
  return { status: 200, body: { list } };
}

// ---------- 순공시간 TOP5 (학생용): 이름과 시간만 ----------
async function ranking(db, me, uid, b) {
  const month = /^\d{4}-\d{2}$/.test(String(b.month || "")) ? b.month : kstMonth();
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const [ts, us, sc] = await Promise.all([
    db.collection("todos").where("date", ">=", month + "-01").where("date", "<=", month + "-" + String(last).padStart(2, "0")).get(),
    db.collection("users").where("role", "==", "student").get(),
    db.collection("scholars").doc(month).get()
  ]);
  const names = {};
  us.docs.forEach(function (d) { const x = d.data(); if ((!x.branch || x.branch === (me.branch || "")) && x.suspended !== true && x.graduated !== true) names[d.id] = x.name || ""; });
  const tm = studyTotals(ts.docs, function (u) { return u in names; });
  const top = Object.keys(tm).sort(function (a, c) { return tm[c] - tm[a]; }).slice(0, 5).map(function (u) { return { uid: u, name: names[u], secs: tm[u] }; });
  let scholar = null;
  if (sc.exists && sc.data().studentUid) scholar = { uid: sc.data().studentUid, name: names[sc.data().studentUid] || sc.data().studentName || "" };
  return { status: 200, body: { top, scholar } };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST만 허용" });
  try { ensure(); } catch (e) { return res.status(500).json({ error: "서버 설정 오류" }); }
  const h = req.headers["authorization"] || "";
  if (!h.startsWith("Bearer ")) return res.status(401).json({ error: "로그인이 필요해요." });
  let uid;
  try { uid = (await admin.auth().verifyIdToken(h.substring(7))).uid; } catch (e) { return res.status(401).json({ error: "로그인이 만료됐어요." }); }
  const db = admin.firestore();
  const ud = await db.collection("users").doc(uid).get();
  if (!ud.exists) return res.status(403).json({ error: "계정 없음" });
  const me = ud.data();
  let b = req.body || {};
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  try {
    let r;
    if (b.action === "auto") r = await autoPoints(db, me, uid, b);
    else if (b.action === "offset") r = await offsetPoints(db, me, uid, b);
    else if (b.action === "offsetInfo") r = await offsetInfo(db, me, uid, b);
    else if (b.action === "gradeReward") r = await gradeReward(db, me, uid, b);
    else if (b.action === "wordMeta") r = await require("./word.js").wordMeta(db, me, uid, b);
    else if (b.action === "wordStart") r = await require("./word.js").wordStart(db, me, uid, b);
    else if (b.action === "wordSubmit") r = await require("./word.js").wordSubmit(db, me, uid, b);
    else if (b.action === "ranking") r = await ranking(db, me, uid, b);
    else if (b.action === "examStats") r = await examStats(db, me, uid, b);
    else if (b.action === "dbPack") r = await dbPack(db, me, uid, b);
    else if (b.action === "dbSubmit") r = await dbSubmit(db, me, uid, b);
    else if (b.action === "examGet") r = await require("./exam.js").examGet(db, me, uid, b);
    else if (b.action === "examSubmit") r = await require("./exam.js").examSubmit(db, me, uid, b);
    else r = { status: 400, body: { error: "알 수 없는 요청" } };
    return res.status(r.status).json(r.body);
  } catch (e) {
    console.error("[sec]", b.action, e);
    return res.status(500).json({ error: "처리 실패" });
  }
};
module.exports.balanceOf = balanceOf;
module.exports.grantOnce = grantOnce;
module.exports._t = { offsetPoints, offsetInfo, autoPoints };
