/**
 * MONO PLANNER — 상벌점 자동 판정 서버 (/api/pts → api/card-archive.js?pts=1)
 *
 * 누가 부르나
 *  - Vercel 예약 실행 (Authorization: Bearer CRON_SECRET)
 *      GET ?job=daily    매일 00:20 KST — 어제(빠진 날이 있으면 최대 7일)를 판정. 일요일이면 그 주, 말일이면 그 달까지
 *      GET ?job=planner  매일 15:05 KST — 오늘 플래너 미제출·할 일 3개 미만 벌점
 *  - 마스터: POST { action:'preview', job, date }  → 기록하지 않고 결과만 보여 줌(미리보기·검증)
 *            POST { action:'run', job, date }      → 그 날짜를 지금 판정(빠진 날 수동 처리)
 *  - 선생님·마스터: POST { action:'config' } 설정 읽기 / { action:'saveConfig', cfg } (마스터만)
 *  - 학생: POST { action:'me' } → 연속 기록·이달 챌린지 진행·상쇄 가능 점수·순벌점 단계
 *
 * 기록: points/{고정 번호} = { type, points, reason(근거 포함), auto:'v2', item, pday? }
 *       같은 학생·항목·기간은 문서 번호가 같아 몇 번을 돌려도 1건만 생긴다(create는 이미 있으면 실패).
 */
const admin = require("firebase-admin");
const C = require("./ptcore.js");
const pointRid = require("./pointid.js");

function ensure() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT 환경변수가 없습니다.");
  let j; try { j = JSON.parse(Buffer.from(raw, "base64").toString("utf-8")); } catch (e) { j = JSON.parse(raw); }
  admin.initializeApp({ credential: admin.credential.cert(j) });
}
const TS = () => admin.firestore.FieldValue.serverTimestamp();
function kstToday() { return C.kstDateOfMs(Date.now()); }
function ms(x) { return x && x.toMillis ? x.toMillis() : (typeof x === "number" ? x : 0); }
function dayRangeMs(ds) { const a = Date.parse(ds + "T00:00:00+09:00"); return [a, a + 86400000]; }

async function loadConfig(db, branch) {
  const d = await db.collection("pointConfig").doc(branch || "_").get();
  return C.merge(d.exists ? d.data() : null);
}

// ---------- 공통 데이터 ----------
async function students(db, branch) {
  const s = await db.collection("users").where("role", "==", "student").get();
  return s.docs.map(function (d) { return Object.assign({ uid: d.id }, d.data()); })
    .filter(function (u) { return (u.branch || "") === (branch || "") && u.suspended !== true && u.graduated !== true && u.testAccount !== true; }); // 테스트 계정은 자동 상벌점·TOP·챌린지에서 제외
}
function createdDate(u) { const c = ms(u.createdAt); return c ? C.kstDateOfMs(c) : "2000-01-01"; }
async function todosRange(db, from, to) {
  const s = await db.collection("todos").where("date", ">=", from).where("date", "<=", to).get();
  return s.docs.map(function (d) {
    const t = d.data();
    return { id: d.id, uid: t.uid, date: t.date, status: t.status, studyTime: t.studyTime, examSec: t.examSec || 0, studyEditedBy: t.studyEditedBy || null,
      createdAtMs: ms(t.createdAt), completedAtMs: ms(t.completedAt), timerUpdatedAtMs: ms(t.timerUpdatedAt) };
  });
}
async function plannersRange(db, from, to) {
  const s = await db.collection("planners").where("date", ">=", from).where("date", "<=", to).get();
  return s.docs.map(function (d) { const p = d.data(); return { uid: p.uid, date: p.date, at: ms(p.submittedAt) }; }).filter(function (p) { return p.at > 0; });
}
async function absences(db, branch) {
  const s = await db.collection("outingRequests").where("kind", "==", "absent").get();
  const m = {};
  s.docs.forEach(function (d) { const r = d.data(); if (r.status !== "approved" || !r.startDate) return; (m[r.studentUid] || (m[r.studentUid] = [])).push([r.startDate, r.endDate || r.startDate]); });
  return function (uid, ds) { return (m[uid] || []).some(function (r) { return r[0] <= ds && ds <= r[1]; }); };
}

// ---------- 기록 모으기 ----------
function Out(cfg, dry) { return { cfg, dry, list: [], skipped: [] }; }
function add(O, u, item, type, pts, why, periodKey, extra) {
  if (!(pts > 0)) return;
  const it = O.cfg.items[item]; if (it && it.on === false) return;
  const reason = C.LABEL[item] + " (" + why + ") (자동)";
  O.list.push(Object.assign({ id: pointRid(u.uid, "v2|" + item + "|" + periodKey), uid: u.uid, name: u.name || "", branch: u.branch || "", item, type, pts, reason }, extra || {}));
}

// ---------- 매일 판정 (날짜 D) ----------
async function judgeDay(db, branch, D, O, S, ctx) {
  const cfg = O.cfg, today = kstToday();
  const rest = C.restDay(cfg, D);
  const byUid = {}; S.forEach(function (u) { byUid[u.uid] = u; });
  const can = function (u) { return createdDate(u) < D; };             // 가입 당일·이후 날짜는 벌점 없음
  const pen = function (u) { return !rest && can(u) && !ctx.absent(u.uid, D); };

  // 1) 하루 순공
  const st = ctx.study;
  S.forEach(function (u) {
    const x = st[u.uid] && st[u.uid][D]; if (!x) return;
    const i = C.tierIdx(x.sec / 3600, cfg.items.st_day.th);
    if (i >= 0) add(O, u, "st_day", "plus", cfg.items.st_day.pts[i], C.md(D) + " · " + C.hm(x.sec), D);
    if (x.over18) O.skipped.push({ uid: u.uid, name: u.name, note: C.md(D) + " 기록 " + C.hm(x.raw) + " — 18시간 초과, 18시간까지만 인정 (타이머 확인 필요)" });
  });

  // 2) 플래너 목표 100% (할 일 6개 이상 모두 완료) — 앱 제출 때 주는 상점과 같은 문서 번호라 겹치지 않음
  const tdByUid = {}; ctx.todos.forEach(function (t) { if (t.date === D) (tdByUid[t.uid] || (tdByUid[t.uid] = [])).push(t); });
  S.forEach(function (u) {
    const ts = tdByUid[u.uid] || []; if (ts.length <= 5 || ts.some(function (t) { return t.status !== "done"; })) return;
    O.list.push({ id: "auto_" + u.uid + "_p100_" + D, uid: u.uid, name: u.name || "", branch: u.branch || "", item: "pl_goal", type: "plus", pts: 3, reason: "플래너 목표 100% 달성 (" + D + ", " + ts.length + "개) (자동)" });
  });

  // 3) 단어 Test
  const [wr, wa] = await Promise.all([
    db.collection("wordResults").where("date", "==", D).get(),
    db.collection("wordAssign").get()
  ]);
  wr.docs.forEach(function (d) {
    const r = d.data(), u = byUid[r.studentUid]; if (!u) return;
    if (r.passed && r.attempt === 1 && r.kind !== "retest") {
      add(O, u, "wd_first", "plus", cfg.items.wd_first.pts, r.title || "단어", "r:" + (r.assignId || d.id));
      if (r.total > 0 && r.score === r.total) add(O, u, "wd_perfect", "plus", cfg.items.wd_perfect.pts, (r.title || "단어") + " " + r.score + "/" + r.total, "r:" + (r.assignId || d.id));
    }
  });
  const [dA, dB] = dayRangeMs(D);
  wa.docs.forEach(function (d) {
    const a = d.data(), u = byUid[a.studentUid]; if (!u || !pen(u)) return;
    if (a.dueAt >= dA && a.dueAt < dB && a.status === "assigned" && !(a.attempts > 0) && Date.now() > a.dueAt)
      add(O, u, "wd_miss", "minus", cfg.items.wd_miss.pts, a.title || "단어", "a:" + d.id, { pday: D, autoPen: true });
    if (a.kind === "retest" && (a.round || 0) >= 2 && a.status === "failed" && a.doneAt && C.kstDateOfMs(a.doneAt) === D)
      add(O, u, "wd_retry", "minus", cfg.items.wd_retry.pts, a.title || "단어", "a:" + d.id, { pday: D, autoPen: true });
  });

  // 4) 등불 복습지
  const rs = await db.collection("reviewSheets").get();
  rs.docs.forEach(function (d) {
    const s = d.data(), u = byUid[s.uid]; if (!u || s.status === "pending") return;
    const title = s.examTitle || s.title || "등불 복습지";
    if (s.submittedAtMs && C.kstDateOfMs(s.submittedAtMs) === D) {
      if (!s.late) add(O, u, "db_ontime", "plus", cfg.items.db_ontime.pts, title, "s:" + d.id);
      if (s.twinTotal > 0 && s.twinCorrect === s.twinTotal) add(O, u, "db_twin", "plus", cfg.items.db_twin.pts, title + " " + s.twinCorrect + "/" + s.twinTotal, "s:" + d.id);
      if (s.late && pen(u)) add(O, u, "db_late", "minus", cfg.items.db_late.pts, title, "s:" + d.id, { pday: D, autoPen: true });
    } else if (s.status === "assigned" && s.dueAtMs && C.kstDateOfMs(s.dueAtMs) === D && Date.now() > s.dueAtMs && pen(u)) {
      add(O, u, "db_late", "minus", cfg.items.db_late.pts, title, "s:" + d.id, { pday: D, autoPen: true });
    }
  });

  // 5) Daily Finale — 학생별 일정(시작일·미루기·내신 휴식)을 그대로 따름
  const df = require("./df.js")._h;
  const dcfg = await df.getConfig(db);
  const subs = await db.collection("dfSubs").get();
  const subBy = {};
  subs.docs.forEach(function (d) { const x = Object.assign({ id: d.id }, d.data()); (subBy[x.uid] || (subBy[x.uid] = [])).push(x); });
  for (const u of S) {
    const mine = subBy[u.uid] || [];
    mine.forEach(function (x) {
      if (x.kind === "bg" && x.status === "corrected" && x.correctedAt && C.kstDateOfMs(ms(x.correctedAt)) === D)
        add(O, u, "df_bg", "plus", cfg.items.df_bg.pts, "보강북 " + (x.local || ""), "bg:" + x.id);
    });
    if (!pen(u)) continue;
    const exp = await df.expectedDay(db, u, dcfg, D);
    if (!exp) continue;
    const sub = mine.filter(function (x) { return (x.kind || "day") === "day" && x.grade === exp.grade && x.week === exp.week && x.day === exp.day; })[0];
    if (!sub || sub.late) add(O, u, "df_miss", "minus", cfg.items.df_miss.pts, exp.grade + " " + exp.week + " " + exp.day + "요일분", "d:" + exp.grade + exp.week + exp.day, { pday: D, autoPen: true });
  }

  // 6) 오답 성찰 (시험 끝나고 48시간 안) — 응시 1회에 한 번
  const refl = await db.collection("examReflections").get();
  const seenSess = {};
  for (const d of refl.docs) {
    const r = d.data(), u = byUid[r.uid]; if (!u || !r.sessionId || seenSess[r.sessionId]) continue;
    const at = ms(r.reflectionAt); if (!at || C.kstDateOfMs(at) !== D) continue;
    seenSess[r.sessionId] = 1;
    const se = await db.collection("examSessions").doc(r.sessionId).get();
    if (!se.exists || se.data().studentUid !== r.uid) continue;
    const ends = (se.data().subjectResults || []).map(function (x) { return x && x.submittedAtMs || 0; });
    const end = Math.max.apply(null, [0].concat(ends));
    if (end && at - end <= 48 * 3600000 && at >= end) add(O, u, "ex_refl", "plus", cfg.items.ex_refl.pts, r.examTitle || "시험", "sess:" + r.sessionId);
  }

  // 7) 배정된 앱 시험 미응시
  const sch = await db.collection("examSchedules").where("date", "==", D).get();
  for (const d of sch.docs) {
    // 일정의 status는 학생이 바꿀 수 있으므로 믿지 않고, 실제 응시 기록(서버가 쓰는 응시 세션)으로만 판단
    const s = d.data(), u = byUid[s.studentUid]; if (!u || !pen(u) || s.todoDismissed === true) continue;
    const ss = await db.collection("examSessions").where("studentUid", "==", s.studentUid).where("examId", "==", s.examId || "").get();
    if (ss.docs.some(function (x) { return ["submitted", "graded", "in_progress"].indexOf(x.data().status) >= 0; })) continue;
    add(O, u, "ex_miss", "minus", cfg.items.ex_miss.pts, s.examTitle || "시험", "sch:" + d.id, { pday: D, autoPen: true });
  }

  // 8) 멘토 코멘트: 어제 받은 코멘트에 오늘 밤까지 답장 +1(하루 1번) / 3일째(D-2에 받은 것) 안 읽음 -1
  const cm = await db.collection("comments").get();
  const D1 = C.addDays(D, -1), D2 = C.addDays(D, -2);
  cm.docs.forEach(function (d) {
    const c = d.data(), u = byUid[c.studentUid]; if (!u) return;
    const cd = C.kstDateOfMs(ms(c.createdAt));
    const reps = (Array.isArray(c.replies) ? c.replies : []).filter(function (r) { return r && r.from !== "t" && r.text; });
    if (cd === D1 && reps.length) add(O, u, "cm_reply", "plus", cfg.items.cm_reply.pts, C.md(D1) + " 코멘트", D1);
    if (cd === D2 && c.read !== true && pen(u)) add(O, u, "cm_unread", "minus", cfg.items.cm_unread.pts, C.md(D2) + " 코멘트", "c:" + d.id, { pday: D, autoPen: true });
  });

  // 9) 행운의 날 (그달 무작위 하루, 오전 11시 전 플래너 제출자) — 날짜는 지난 뒤에야 알려짐
  if (cfg.luckyDay) {
    const lk = await luckyOf(db, branch, D.slice(0, 7), cfg, O.dry);
    if (lk === D) ctx.planners.forEach(function (p) { const u = byUid[p.uid]; if (u && p.date === D && C.kstHourOfMs(p.at) < 11) add(O, u, "ev_lucky", "plus", cfg.items.ev_lucky.pts, C.md(D) + " 오전 제출", D); });
  }

  // 10) 누적 순공 (기준일 이전에 이미 넘은 단계는 점수 없이 달성만 표시)
  if (cfg.items.st_total.on !== false) {
    for (const u of S) {
      const x = st[u.uid] && st[u.uid][D];
      const ref = db.collection("pointStats").doc(u.uid);
      const sd = await ref.get();
      let s0 = sd.exists ? sd.data() : null;
      if (!s0) s0 = { totalStudySec: await baselineStudy(db, u.uid, D), lastStudyDate: C.addDays(D, -1), baselineAt: D };
      if (s0.lastStudyDate >= D) { ctx.total[u.uid] = s0.totalStudySec; continue; }
      const before = s0.totalStudySec || 0, after = before + (x ? x.sec : 0);
      const th = cfg.items.st_total.th;
      th.forEach(function (h, i) { if (before < h * 3600 && after >= h * 3600) add(O, u, "st_total", "plus", cfg.items.st_total.pts[i], h + "시간 돌파 · " + C.md(D), "h" + h); });
      ctx.total[u.uid] = after;
      if (!O.dry) await ref.set({ totalStudySec: after, lastStudyDate: D, baselineAt: s0.baselineAt || D, uid: u.uid }, { merge: true });
    }
  }
}

async function baselineStudy(db, uid, D) {
  const s = await db.collection("todos").where("uid", "==", uid).get();
  const ts = s.docs.map(function (d) { const t = d.data(); return { uid, date: t.date, studyTime: t.studyTime, examSec: t.examSec || 0, studyEditedBy: t.studyEditedBy || null, createdAtMs: ms(t.createdAt), completedAtMs: ms(t.completedAt), timerUpdatedAtMs: ms(t.timerUpdatedAt) }; })
    .filter(function (t) { return t.date && t.date < D; });
  const st = C.dayStudy(ts)[uid] || {};
  return Object.keys(st).reduce(function (a, k) { return a + st[k].sec; }, 0);
}

// 행운의 날: 그달 처음 판정할 때 서버가 무작위로 정해 둠(학생·선생님은 볼 수 없음)
async function luckyOf(db, branch, month, cfg, dry) {
  const ref = db.collection("pointSecret").doc((branch || "_") + "_" + month);
  const d = await ref.get();
  if (d.exists) return d.data().lucky;
  const days = []; let x = month + "-01";
  while (x.slice(0, 7) === month) { if (!C.restDay(cfg, x)) days.push(x); x = C.addDays(x, 1); }
  const pick = days[require("crypto").randomInt(0, days.length)];
  if (!dry) await ref.create({ lucky: pick, at: TS() }).catch(function () { });
  return dry ? null : pick;
}

// ---------- 주간 판정 (월~일, D = 일요일) ----------
async function judgeWeek(db, branch, D, O, S, ctx) {
  const cfg = O.cfg, mon = C.addDays(D, -6), pmon = C.addDays(mon, -7), wkKey = "w" + mon;
  const days = []; for (let i = 0; i < 7; i++) days.push(C.addDays(mon, i));
  const sum = function (uid, list) { return list.reduce(function (a, ds) { const x = ctx.study[uid] && ctx.study[uid][ds]; return a + (x ? x.sec : 0); }, 0); };
  const pdays = []; for (let i = 0; i < 7; i++) pdays.push(C.addDays(pmon, i));
  const nextMon = C.addDays(D, 1);
  let team = 0;
  const pts = await db.collection("points").where("type", "==", "minus").get();
  const minusIn = {};
  // 벌점이 '어느 날 일'인지는 pday(자동 벌점의 해당 날짜)가 있으면 그 날, 없으면 기록 시각
  pts.docs.forEach(function (d) { const p = d.data(); if (p.type !== "minus") return; const ds = p.pday || (ms(p.createdAt) ? C.kstDateOfMs(ms(p.createdAt)) : ""); if (ds >= mon && ds <= D) (minusIn[p.studentUid] || (minusIn[p.studentUid] = [])).push(p); });
  // 이번 실행에서 막 매긴 그 주 벌점도 포함 (아직 기록 전)
  O.list.forEach(function (g) { if (g.type === "minus" && g.pday && g.pday >= mon && g.pday <= D) (minusIn[g.uid] || (minusIn[g.uid] = [])).push({ reason: g.reason }); });
  const wsubs = await db.collection("dfSubs").get();
  const wa = await db.collection("wordAssign").get();
  S.forEach(function (u) {
    const cur = sum(u.uid, days), prev = sum(u.uid, pdays);
    team += cur;
    const range = C.md(mon) + "~" + C.md(D);
    const i = C.tierIdx(cur / 3600, cfg.items.st_week.th);
    if (i >= 0) add(O, u, "st_week", "plus", cfg.items.st_week.pts[i], range + " · " + C.hm(cur), wkKey);
    if (cur >= (cfg.items.st_grow.min || 0) * 3600 && createdDate(u) < pmon) {
      const g = C.tierIdx((cur - prev) / 3600, cfg.items.st_grow.th);
      if (g >= 0) add(O, u, "st_grow", "plus", cfg.items.st_grow.pts[g], range + " · 지난주보다 +" + C.hm(cur - prev), wkKey);
    }
    // 주간 순공 부족: 그 주 내내 다닌 학생만(가입 후, 결석 승인 3일 미만)
    const absN = days.filter(function (ds) { return ctx.absent(u.uid, ds); }).length;
    if (createdDate(u) < mon && absN < 3 && cur < cfg.items.st_low.th * 3600)
      add(O, u, "st_low", "minus", cfg.items.st_low.pts, range + " · " + C.hm(cur), wkKey, { pday: D });
    // 오전 플래너 제출
    const morn = ctx.planners.filter(function (p) { return p.uid === u.uid && p.date >= mon && p.date <= D && C.kstHourOfMs(p.at) < cfg.items.pl_morning.before; }).length;
    if (morn >= cfg.items.pl_morning.th) add(O, u, "pl_morning", "plus", cfg.items.pl_morning.pts, range + " · " + morn + "일", wkKey);
    // 벌점 없음·결석 없음 (예전 앱 지급분과 같은 문서 번호) — 그 주에 실제로 다닌 학생만(주간 순공 부족 기준 이상)
    const mi = (minusIn[u.uid] || []).concat(O.list.filter(function (g) { return g.uid === u.uid && g.type === "minus" && g.item === "st_low"; }));
    if (createdDate(u) < mon && cur >= cfg.items.st_low.th * 3600) {
      if (!mi.length && cfg.items.lf_clean.on !== false) O.list.push({ id: "auto_" + u.uid + "_wkclean_" + nextMon, uid: u.uid, name: u.name || "", branch: u.branch || "", item: "lf_clean", type: "plus", pts: cfg.items.lf_clean.pts, reason: "주 단위 생활관리 벌점 없음 (" + range + ") (자동)" });
      if (!mi.some(function (p) { return String(p.reason || "").indexOf("결석") >= 0; }) && cfg.items.lf_noabs.on !== false) O.list.push({ id: "auto_" + u.uid + "_wknoabs_" + nextMon, uid: u.uid, name: u.name || "", branch: u.branch || "", item: "lf_noabs", type: "plus", pts: cfg.items.lf_noabs.pts, reason: "주 단위 결석 없음 (" + range + ") (자동)" });
    }
    // Daily Finale 한 주 (그 주에 받은 6일분)
    const dsubs = wsubs.docs.map(function (d) { return d.data(); }).filter(function (x) { return x.uid === u.uid && (x.kind || "day") === "day" && x.date >= mon && x.date <= D; });
    if (dsubs.length >= 6) {
      if (dsubs.every(function (x) { return !x.late; })) add(O, u, "df_week", "plus", cfg.items.df_week.pts, range + " · 6일 기한 내", wkKey);
      const sc = dsubs.reduce(function (a, x) { return a + (x.score || 0); }, 0), tt = dsubs.reduce(function (a, x) { return a + (x.total || 0); }, 0);
      if (tt > 0 && sc / tt * 100 >= cfg.items.df_acc.th) add(O, u, "df_acc", "plus", cfg.items.df_acc.pts, range + " · " + Math.round(sc / tt * 100) + "%", wkKey);
      if (dsubs.every(function (x) { return x.status === "corrected"; })) add(O, u, "df_fix", "plus", cfg.items.df_fix.pts, range, wkKey);
    }
    // 단어 한 주 모두 한 번에 통과 (그 주 날짜의 일반 시험, 1개 이상)
    const mine = wa.docs.map(function (d) { return d.data(); }).filter(function (a) { return a.studentUid === u.uid && a.kind !== "retest" && a.date >= mon && a.date <= D; });
    if (mine.length && mine.every(function (a) { return a.status === "passed" && a.attempts === 1; })) add(O, u, "wd_week", "plus", cfg.items.wd_week.pts, range + " · " + mine.length + "개", wkKey);
  });
  // 지점 공동 목표
  if (cfg.teamGoalHours > 0 && team >= cfg.teamGoalHours * 3600) {
    S.forEach(function (u) { if (sum(u.uid, days) > 0) add(O, u, "ev_team", "plus", cfg.items.ev_team.pts, C.md(mon) + "~" + C.md(D) + " 지점 " + Math.round(team / 3600) + "시간", wkKey); });
  }
  O.team = { from: mon, to: D, hours: Math.round(team / 3600), goal: cfg.teamGoalHours };
}

// ---------- 월간 판정 (D = 말일) ----------
async function judgeMonth(db, branch, D, O, S, ctx) {
  const cfg = O.cfg, month = D.slice(0, 7), first = month + "-01", mk = "m" + month;
  const tot = {}; S.forEach(function (u) { const st = ctx.study[u.uid] || {}; tot[u.uid] = Object.keys(st).filter(function (ds) { return ds.slice(0, 7) === month; }).reduce(function (a, ds) { return a + st[ds].sec; }, 0); });
  S.forEach(function (u) {
    const i = C.tierIdx(tot[u.uid] / 3600, cfg.items.st_month.th);
    if (i >= 0) add(O, u, "st_month", "plus", cfg.items.st_month.pts[i], month + " · " + C.hm(tot[u.uid]), mk);
  });
  // TOP 시상 (중등·고등 따로, 인원 10명 미만이면 TOP3) — 월간 순공 첫 단계(기본 50시간) 이상인 학생 중에서
  ["중등", "고등"].forEach(function (lv) {
    const g = S.filter(function (u) { return C.levelOf(u) === lv && tot[u.uid] >= (cfg.items.st_month.th[0] || 0) * 3600; }).sort(function (a, b) { return tot[b.uid] - tot[a.uid]; });
    const n = g.length >= 10 ? 5 : 3;
    g.slice(0, n).forEach(function (u, i) { add(O, u, "st_top", "plus", i === 0 ? cfg.items.st_top.pts[0] : cfg.items.st_top.pts[1], month + " " + lv + " " + (i + 1) + "위 · " + C.hm(tot[u.uid]), mk); });
  });
  // 한 달 개근: 그달 결석·지각 벌점 없음, 그달 1일 전에 가입
  const pts = await db.collection("points").where("type", "==", "minus").get();
  const bad = {};
  pts.docs.forEach(function (d) { const p = d.data(); if (p.type !== "minus") return; const ds = p.pday || (ms(p.createdAt) ? C.kstDateOfMs(ms(p.createdAt)) : ""); if (ds.slice(0, 7) !== month) return; if (/결석|지각/.test(p.reason || "")) bad[p.studentUid] = 1; });
  // 한 달 개근: 결석·지각 벌점 없고, 그달 순공이 월간 첫 단계(기본 50시간) 이상
  S.forEach(function (u) { if (createdDate(u) < first && !bad[u.uid] && tot[u.uid] >= (cfg.items.st_month.th[0] || 0) * 3600) add(O, u, "lf_month", "plus", cfg.items.lf_month.pts, month, mk); });
  // 이달의 챌린지
  const ch = cfg.challenges && cfg.challenges[month];
  if (ch && C.CHALLENGES[ch.type]) {
    const prog = await challengeProgress(db, branch, month, ch, S, ctx, D);
    S.forEach(function (u) { const p = prog[u.uid]; if (p && p.done) add(O, u, "ev_chal", "plus", cfg.items.ev_chal.pts, month + " " + C.CHALLENGES[ch.type].label + " · " + p.text, mk); });
  }
}

// 챌린지 진행 (학생 화면 진행률과 월말 판정이 같은 계산을 씀)
async function challengeProgress(db, branch, month, ch, S, ctx, upto) {
  const c = Object.assign({}, C.CHALLENGES[ch.type].def, ch), out = {};
  const inM = function (ds) { return ds && ds.slice(0, 7) === month && (!upto || ds <= upto); };
  if (ch.type === "long") S.forEach(function (u) { const st = ctx.study[u.uid] || {}; const n = Object.keys(st).filter(function (ds) { return inM(ds) && st[ds].sec >= c.h * 3600; }).length; out[u.uid] = { n, goal: c.n, done: n >= c.n, text: n + "/" + c.n + "일" }; });
  if (ch.type === "morning") S.forEach(function (u) { const n = ctx.planners.filter(function (p) { return p.uid === u.uid && inM(p.date) && C.kstHourOfMs(p.at) < c.hh; }).length; out[u.uid] = { n, goal: c.n, done: n >= c.n, text: n + "/" + c.n + "일" }; });
  if (ch.type === "planner") S.forEach(function (u) {
    const by = {}; ctx.todos.forEach(function (t) { if (t.uid === u.uid && inM(t.date)) (by[t.date] || (by[t.date] = [])).push(t); });
    const n = Object.keys(by).filter(function (ds) { return by[ds].length >= 6 && by[ds].every(function (t) { return t.status === "done"; }); }).length;
    out[u.uid] = { n, goal: c.n, done: n >= c.n, text: n + "/" + c.n + "일" };
  });
  if (ch.type === "words") {
    const wa = await db.collection("wordAssign").get();
    S.forEach(function (u) { const a = wa.docs.map(function (d) { return d.data(); }).filter(function (x) { return x.studentUid === u.uid && x.kind !== "retest" && inM(x.date); }); const ok = a.filter(function (x) { return x.status === "passed" && x.attempts === 1; }).length; out[u.uid] = { n: ok, goal: a.length, done: a.length >= 3 && ok === a.length, text: ok + "/" + a.length + "개" }; });
  }
  if (ch.type === "fix") {
    const [rs, ds] = await Promise.all([db.collection("reviewSheets").get(), db.collection("dfSubs").get()]);
    S.forEach(function (u) {
      const sh = rs.docs.map(function (d) { return d.data(); }).filter(function (s) { return s.uid === u.uid && s.dueAtMs && inM(C.kstDateOfMs(s.dueAtMs)); });
      const df = ds.docs.map(function (d) { return d.data(); }).filter(function (x) { return x.uid === u.uid && (x.kind || "day") === "day" && inM(x.date); });
      const all = sh.length + df.length, ok = sh.filter(function (s) { return s.submittedAtMs && !s.late; }).length + df.filter(function (x) { return x.status === "corrected" && !x.late; }).length;
      out[u.uid] = { n: ok, goal: all, done: all > 0 && ok === all, text: ok + "/" + all + "개" };
    });
  }
  if (ch.type === "growth") S.forEach(function (u) {
    const st = ctx.study[u.uid] || {}; let mon = C.mondayOf(month + "-01"); if (mon.slice(0, 7) !== month) mon = C.addDays(mon, 7);
    let run = 0, best = 0;
    for (let k = 0; k < 6; k++) {
      const m = C.addDays(mon, k * 7), e = C.addDays(m, 6); if (e.slice(0, 7) !== month || (upto && e > upto)) break;
      const w = [0, 1, 2, 3, 4, 5, 6].reduce(function (a, i) { const x = st[C.addDays(m, i)]; return a + (x ? x.sec : 0); }, 0);
      const p = [0, 1, 2, 3, 4, 5, 6].reduce(function (a, i) { const x = st[C.addDays(m, i - 7)]; return a + (x ? x.sec : 0); }, 0);
      run = w > p ? run + 1 : 0; best = Math.max(best, run);
    }
    out[u.uid] = { n: best, goal: 4, done: best >= 4, text: best + "/4주" };
  });
  return out;
}

// ---------- 플래너 판정 (오늘 15시) ----------
async function judgePlanner(db, branch, D, O, S, ctx) {
  const cfg = O.cfg; if (C.restDay(cfg, D)) return;
  const sub = {}; ctx.planners.forEach(function (p) { if (p.date === D) sub[p.uid] = p; });
  const cnt = {}; ctx.todos.forEach(function (t) { if (t.date === D) cnt[t.uid] = (cnt[t.uid] || 0) + 1; });
  S.forEach(function (u) {
    if (!(createdDate(u) < D) || ctx.absent(u.uid, D)) return;
    if (!sub[u.uid]) {
      // 예전 앱 기록과 같은 문서 번호·사유 → 학생 기기가 이미 남겼으면 겹치지 않음
      if (cfg.items.pl_miss.on !== false) O.list.push({ id: "auto_" + u.uid + "_nosubmit_" + D, uid: u.uid, name: u.name || "", branch: u.branch || "", item: "pl_miss", type: "minus", pts: cfg.items.pl_miss.pts, reason: "플래너 미제출 (" + D + ") (자동)", pday: D, autoPen: true });
    } else if ((cnt[u.uid] || 0) < cfg.items.pl_few.th && C.kstHourOfMs(sub[u.uid].at) < 15) {
      add(O, u, "pl_few", "minus", cfg.items.pl_few.pts, C.md(D) + " · " + (cnt[u.uid] || 0) + "개", D, { pday: D, autoPen: true });
    }
  });
}

// ---------- 하루 벌점 상한 적용 + 기록 ----------
async function commit(db, O) {
  const cap = parseInt(O.cfg.autoDailyCap, 10) || 0;
  // 이미 기록된 같은 날 자동 과제 벌점
  const need = {}; O.list.forEach(function (g) { if (g.autoPen) need[g.uid + "|" + g.pday] = 1; });
  const used = {};
  for (const k of Object.keys(need)) {
    const [uid, pday] = k.split("|");
    const s = await db.collection("points").where("studentUid", "==", uid).where("pday", "==", pday).get();
    used[k] = { sum: 0, ids: {} };
    s.docs.forEach(function (d) { const p = d.data(); if (p.autoPen) { used[k].sum += p.points || 0; used[k].ids[d.id] = 1; } });
  }
  const out = [];
  const seen = {};
  for (const g of O.list) {
    if (seen[g.id]) continue; seen[g.id] = 1;
    if (g.autoPen && cap > 0) {
      const u = used[g.uid + "|" + g.pday];
      if (u.ids[g.id]) { g.status = "exists"; out.push(g); continue; }
      if (u.sum >= cap) { g.status = "capped"; out.push(g); continue; }
      if (u.sum + g.pts > cap) g.pts = cap - u.sum;
      u.sum += g.pts;
    }
    if (O.dry) {
      const ex = await db.collection("points").doc(g.id).get();
      g.status = ex.exists ? "exists" : "new"; out.push(g); continue;
    }
    try {
      const data = { branch: g.branch, studentUid: g.uid, type: g.type, reason: g.reason, points: g.pts, givenBy: "system", givenByName: "자동지급", auto: "v2", item: g.item, createdAt: TS() };
      if (g.pday) data.pday = g.pday; if (g.autoPen) data.autoPen = true;
      await db.collection("points").doc(g.id).create(data);
      g.status = "new";
    } catch (e) {
      if (e && (e.code === 6 || /already exists/i.test(e.message || ""))) g.status = "exists"; else { g.status = "error"; g.err = e.message; }
    }
    out.push(g);
  }
  return out;
}

// ---------- 순벌점 단계 알림 ----------
async function escalate(db, branch, cfg, S, dry) {
  const pts = await db.collection("points").where("type", "in", ["minus", "offset"]).get();
  const bal = {};
  pts.docs.forEach(function (d) { const p = d.data(), n = parseInt(p.points, 10) || 0, b = bal[p.studentUid] || (bal[p.studentUid] = { minus: 0, offset: 0 }); if (p.type === "minus") b.minus += n; else if (p.type === "offset") b.offset += n; });
  const res = [];
  for (const u of S) {
    const b = bal[u.uid] || { minus: 0, offset: 0 }, net = Math.max(0, b.minus - b.offset);
    const lv = C.stepLevel(cfg, net);
    const ref = db.collection("pointStats").doc(u.uid);
    const sd = await ref.get();
    // 처음 보는 학생은 지금 단계를 기준으로만 기록(예전 벌점으로 한꺼번에 알림이 가지 않게) — 이후 올라갈 때만 알림
    if (!sd.exists || sd.data().level == null) {
      if (lv > 0) res.push({ uid: u.uid, name: u.name, net, from: null, to: lv, action: "기준 단계로 기록 (알림 없음): " + C.STEP_ACTION[lv] });
      if (!dry) await ref.set({ level: lv, net, levelAt: TS(), uid: u.uid }, { merge: true });
      continue;
    }
    const prev = sd.data().level || 0;
    if (lv !== prev) {
      res.push({ uid: u.uid, name: u.name, net, from: prev, to: lv, action: lv > prev ? C.STEP_ACTION[lv] : "단계 내려감" });
      if (!dry) {
        await ref.set({ level: lv, net, levelAt: TS(), uid: u.uid }, { merge: true });
        if (lv > prev) await notifyLevel(db, branch, u, lv, net, cfg);
      }
    }
  }
  return res;
}
async function tokensOf(db, uids) { const out = []; for (const u of uids) { const d = await db.collection("users").doc(u).get(); if (d.exists && d.data().fcmToken) out.push(d.data().fcmToken); } return out; }
async function push(tokens, title, body) {
  for (const tok of tokens) { try { await admin.messaging().send({ token: tok, data: { title: String(title).slice(0, 80), body: String(body).slice(0, 200), type: "points" }, webpush: { headers: { Urgency: "high", TTL: "3600" }, fcmOptions: { link: "/" } } }); } catch (e) { } }
}
async function notifyLevel(db, branch, u, lv, net, cfg) {
  const staff = (await db.collection("users").where("role", "in", ["teacher", "master"]).get()).docs.filter(function (d) { return (d.data().branch || "") === (branch || ""); });
  const teachers = staff.filter(function (d) { return d.data().role === "teacher"; }).map(function (d) { return d.id; });
  const masters = staff.filter(function (d) { return d.data().role === "master"; }).map(function (d) { return d.id; });
  const parents = (await db.collection("users").where("children", "array-contains", u.uid).get()).docs.map(function (d) { return d.id; });
  const nm = u.name || "학생", step = cfg.steps[lv - 1];
  await db.collection("pointAlerts").add({ branch, studentUid: u.uid, studentName: nm, level: lv, net, step, action: C.STEP_ACTION[lv], at: TS(), done: false });
  if (lv >= 1) await push(await tokensOf(db, [u.uid]), "⚠️ 순벌점 " + net + "점", step + "점을 넘어 " + C.STEP_ACTION[lv] + " 단계예요. 벌점 관리에 신경 써 주세요.");
  if (lv >= 2) await push(await tokensOf(db, teachers.concat(masters)), "⚠️ " + nm + " 순벌점 " + net + "점", C.STEP_ACTION[lv]);
  if (lv >= 3 && parents.length) await push(await tokensOf(db, parents), "멘토즈 알림", nm + " 학생의 벌점이 " + net + "점이 되었어요. 앱에서 내역을 확인해 주세요.");
}

// 학생별 하루 요약 알림
async function notifySummary(db, list, label) {
  const by = {};
  list.forEach(function (g) { if (g.status !== "new") return; const b = by[g.uid] || (by[g.uid] = { plus: 0, minus: 0, items: [] }); if (g.type === "plus") b.plus += g.pts; else b.minus += g.pts; b.items.push((g.type === "plus" ? "+" : "−") + g.pts + " " + (C.LABEL[g.item] || "플래너 목표 100%")); });
  for (const uid of Object.keys(by)) {
    const b = by[uid];
    await push(await tokensOf(db, [uid]), (b.plus ? "🎉 상점 +" + b.plus : "") + (b.plus && b.minus ? " · " : "") + (b.minus ? "벌점 " + b.minus : ""), label + " " + b.items.slice(0, 4).join(", "));
  }
}

// ---------- 실행 ----------
async function runJob(db, branch, job, D, dry, ignoreStart) {
  const cfg = await loadConfig(db, branch);
  const O = Out(cfg, dry);
  if (D < cfg.startDate && !ignoreStart) return { skipped: "시작일(" + cfg.startDate + ") 전", list: [] };
  const S = await students(db, branch);
  const isSun = C.dow(D) === 0, isEnd = C.lastDayOfMonth(D) === D;
  let from = D, to = D;
  if (job === "daily") { from = C.addDays(D, -14); if (isEnd || (cfg.challenges && cfg.challenges[D.slice(0, 7)])) from = C.addDays(D.slice(0, 7) + "-01", -7); }
  const [todos, planners, absent] = await Promise.all([todosRange(db, from, to), plannersRange(db, from, to), absences(db, branch)]);
  const ok = {}; S.forEach(function (u) { ok[u.uid] = 1; });
  const ctx = { todos: todos.filter(function (t) { return ok[t.uid]; }), planners: planners.filter(function (p) { return ok[p.uid]; }), absent, study: null, total: {} };
  ctx.study = C.dayStudy(ctx.todos);
  if (job === "planner") await judgePlanner(db, branch, D, O, S, ctx);
  else {
    await judgeDay(db, branch, D, O, S, ctx);
    if (isSun) await judgeWeek(db, branch, D, O, S, ctx);
    if (isEnd && D.slice(0, 7) + "-01" >= cfg.startDate) await judgeMonth(db, branch, D, O, S, ctx); // 시작일이 낀 달(중간 시작)은 월간 판정 안 함
  }
  const list = await commit(db, O);
  const esc = await escalate(db, branch, cfg, S, dry);
  if (!dry) await notifySummary(db, list, job === "planner" ? "오늘 플래너" : C.md(D) + " 기록");
  return { date: D, job, students: S.length, list, notes: O.skipped, escalations: esc, team: O.team || null };
}

async function branches(db) {
  const s = await db.collection("users").where("role", "==", "master").get();
  const set = {}; s.docs.forEach(function (d) { set[d.data().branch || ""] = 1; });
  const t = await db.collection("users").where("role", "==", "student").get();
  t.docs.forEach(function (d) { if (d.data().suspended !== true) set[d.data().branch || ""] = 1; });
  return Object.keys(set);
}

// 예약 실행: 빠진 날 이어서(최대 7일)
async function cron(db, job) {
  const today = kstToday(), out = [];
  for (const br of await branches(db)) {
    const ref = db.collection("pointJobs").doc((br || "_") + "_" + job);
    const st = (await ref.get()).data() || {};
    if (job === "planner") {
      if (st.last === today) continue;
      out.push(await runJob(db, br, "planner", today, false));
      await ref.set({ last: today, at: TS() }, { merge: true });
      continue;
    }
    const y = C.addDays(today, -1);
    let d = st.last ? C.addDays(st.last, 1) : y;
    if (d < C.addDays(y, -6)) d = C.addDays(y, -6);
    for (; d <= y; d = C.addDays(d, 1)) {
      const r = await runJob(db, br, "daily", d, false);
      out.push({ branch: br, date: d, n: (r.list || []).filter(function (g) { return g.status === "new"; }).length, err: (r.list || []).filter(function (g) { return g.status === "error"; }).length });
      await ref.set({ last: d, at: TS() }, { merge: true });
    }
  }
  return out;
}

// 학생 화면용
async function meStatus(db, me, uid) {
  const cfg = await loadConfig(db, me.branch || "");
  const month = kstToday().slice(0, 7);
  const ch = cfg.challenges && cfg.challenges[month];
  const sec = require("./sec.js");
  const bal = await sec.balanceOf(db, uid);
  const used = await offsetUsed(db, uid, month);
  const out = { startDate: cfg.startDate, offset: { ratio: cfg.offsetRatio, cap: cfg.offsetMonthCap, used, max: C.offsetMax(cfg, bal, used) }, net: bal.minus, level: C.stepLevel(cfg, bal.minus), steps: cfg.steps, streak: me.plannerStreak || 0, challenge: null, lucky: null };
  if (ch && C.CHALLENGES[ch.type]) {
    const from = month + "-01", to = kstToday();
    const [todos, planners] = await Promise.all([db.collection("todos").where("uid", "==", uid).get(), db.collection("planners").where("uid", "==", uid).get()]);
    const ts = todos.docs.map(function (d) { const t = d.data(); return { uid, date: t.date, status: t.status, studyTime: t.studyTime, examSec: t.examSec || 0, studyEditedBy: t.studyEditedBy || null, createdAtMs: ms(t.createdAt), completedAtMs: ms(t.completedAt), timerUpdatedAtMs: ms(t.timerUpdatedAt) }; }).filter(function (t) { return t.date >= C.addDays(from, -7) && t.date <= to; });
    const ps = planners.docs.map(function (d) { const p = d.data(); return { uid, date: p.date, at: ms(p.submittedAt) }; }).filter(function (p) { return p.at > 0 && p.date >= from; });
    const ctx = { todos: ts, planners: ps, study: C.dayStudy(ts) };
    const p = (await challengeProgress(db, me.branch || "", month, ch, [{ uid }], ctx, null))[uid];
    out.challenge = { label: C.CHALLENGES[ch.type].label, desc: C.CHALLENGES[ch.type].desc(Object.assign({}, C.CHALLENGES[ch.type].def, ch)), pts: cfg.items.ev_chal.pts, progress: p };
  }
  const lk = await db.collection("pointSecret").doc((me.branch || "_") + "_" + month).get();
  if (lk.exists && lk.data().lucky < kstToday()) out.lucky = lk.data().lucky; // 지난 뒤에만 공개
  return out;
}
async function offsetUsed(db, uid, month) {
  const s = await db.collection("points").where("studentUid", "==", uid).where("type", "==", "offset").get();
  return s.docs.reduce(function (a, d) { const p = d.data(); const t = ms(p.createdAt); return a + (t && C.kstDateOfMs(t).slice(0, 7) === month ? (parseInt(p.points, 10) || 0) : 0); }, 0);
}

function cleanCfg(x) {
  const c = C.merge(null), out = {};
  if (/^\d{4}-\d\d-\d\d$/.test(String(x.startDate || ""))) out.startDate = x.startDate;
  const num = function (v, lo, hi) { v = Number(v); return isFinite(v) && v >= lo && v <= hi ? v : null; };
  [["offsetRatio", 1, 10], ["offsetMonthCap", 0, 200], ["autoDailyCap", 0, 50], ["teamGoalHours", 0, 100000]].forEach(function (k) { const v = num(x[k[0]], k[1], k[2]); if (v != null) out[k[0]] = Math.round(v); });
  if (typeof x.restSunday === "boolean") out.restSunday = x.restSunday;
  if (typeof x.luckyDay === "boolean") out.luckyDay = x.luckyDay;
  if (Array.isArray(x.holidays)) out.holidays = x.holidays.filter(function (d) { return /^\d{4}-\d\d-\d\d$/.test(d); }).slice(0, 200);
  if (Array.isArray(x.steps) && x.steps.length === 5 && x.steps.every(function (v) { return num(v, 1, 1000) != null; })) out.steps = x.steps.map(Number).sort(function (a, b) { return a - b; });
  if (x.challenges && typeof x.challenges === "object") {
    out.challenges = {};
    Object.keys(x.challenges).forEach(function (m) { const v = x.challenges[m]; if (!/^\d{4}-\d\d$/.test(m) || !v || !C.CHALLENGES[v.type]) return; const o = { type: v.type }; ["n", "h", "hh"].forEach(function (k) { const n = num(v[k], 1, 31); if (n != null) o[k] = n; }); out.challenges[m] = o; });
  }
  if (x.items && typeof x.items === "object") {
    out.items = {};
    Object.keys(c.items).forEach(function (k) {
      const v = x.items[k]; if (!v) return; const o = {};
      if (typeof v.on === "boolean") o.on = v.on;
      const base = c.items[k];
      if (Array.isArray(base.pts)) { if (Array.isArray(v.pts) && v.pts.length === base.pts.length && v.pts.every(function (n) { return num(n, 0, 500) != null; })) o.pts = v.pts.map(Number); }
      else { const n = num(v.pts, 0, 500); if (n != null) o.pts = n; }
      if (Array.isArray(base.th)) { if (Array.isArray(v.th) && v.th.length === base.th.length && v.th.every(function (n) { return num(n, 0, 100000) != null; })) o.th = v.th.map(Number); }
      else if (base.th != null) { const n = num(v.th, 0, 100000); if (n != null) o.th = n; }
      if (base.min != null) { const n = num(v.min, 0, 200); if (n != null) o.min = n; }
      if (base.before != null) { const n = num(v.before, 1, 23); if (n != null) o.before = n; }
      out.items[k] = o;
    });
  }
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try { ensure(); } catch (e) { return res.status(500).json({ error: "서버 설정 오류" }); }
  const db = admin.firestore();
  const h = req.headers["authorization"] || "";
  try {
    if (req.method === "GET") {
      if (!(process.env.CRON_SECRET && h === "Bearer " + process.env.CRON_SECRET)) return res.status(401).json({ error: "권한 없음" });
      const job = req.query.job === "planner" ? "planner" : "daily";
      return res.status(200).json({ ok: true, out: await cron(db, job) });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "허용하지 않는 요청" });
    if (!h.startsWith("Bearer ")) return res.status(401).json({ error: "로그인이 필요해요." });
    let uid; try { uid = (await admin.auth().verifyIdToken(h.substring(7))).uid; } catch (e) { return res.status(401).json({ error: "로그인이 만료됐어요." }); }
    const ud = await db.collection("users").doc(uid).get(); if (!ud.exists) return res.status(403).json({ error: "계정 없음" });
    const me = ud.data(), staff = me.role === "teacher" || me.role === "master", master = me.role === "master";
    let b = req.body || {}; if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
    const branch = me.branch || "";
    if (b.action === "me") { if (me.role !== "student") return res.status(403).json({ error: "학생만" }); return res.json(await meStatus(db, me, uid)); }
    if (b.action === "config") {
      if (!staff) return res.status(403).json({ error: "선생님만" });
      const cfg = await loadConfig(db, branch);
      return res.json({ cfg, labels: C.LABEL, teacherItems: C.TEACHER_ITEMS, challenges: Object.keys(C.CHALLENGES).map(function (k) { return { k, label: C.CHALLENGES[k].label, def: C.CHALLENGES[k].def }; }), defaults: C.DEFAULTS });
    }
    if (!master) return res.status(403).json({ error: "마스터만 할 수 있어요." });
    if (b.action === "saveConfig") {
      const c = cleanCfg(b.cfg || {});
      await db.collection("pointConfig").doc(branch || "_").set(Object.assign(c, { updatedBy: uid, updatedByName: me.name || "", updatedAt: TS() }), { merge: false });
      return res.json({ ok: true, cfg: await loadConfig(db, branch) });
    }
    if (b.action === "preview" || b.action === "run") {
      const D = /^\d{4}-\d\d-\d\d$/.test(String(b.date || "")) ? b.date : C.addDays(kstToday(), -1);
      if (D > kstToday()) return res.status(400).json({ error: "미래 날짜는 판정할 수 없어요." });
      const job = b.job === "planner" ? "planner" : "daily";
      if (b.action === "run" && job === "daily" && D >= kstToday()) return res.status(400).json({ error: "오늘은 하루가 끝난 뒤에 판정해요." });
      const r = await runJob(db, branch, job, D, b.action === "preview", b.ignoreStart === true && b.action === "preview");
      return res.json(r);
    }
    return res.status(400).json({ error: "알 수 없는 요청" });
  } catch (e) {
    console.error("[pts]", e);
    return res.status(500).json({ error: "처리 실패: " + (e.message || "") });
  }
};
module.exports.runJob = runJob;
module.exports.offsetUsed = offsetUsed;
module.exports.loadConfig = loadConfig;
module.exports._t = { judgeDay, judgeWeek, judgeMonth, judgePlanner, commit, challengeProgress, cleanCfg };
