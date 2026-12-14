/**
 * MONO PLANNER - Daily Finale 독서 서버 (/api/df → api/card-archive.js 에서 호출)
 * 정답·근거 줄·문단 역할 정답·보강북 키는 학생 기기로 내려보내지 않고, 이 함수가 채점한다.
 * 컬렉션
 *   dfKeys/{grade}_{week}        본책 채점 키(df-keys-v1)              서버·교사 전용
 *   dfBooks/{grade}_{week}       본책 구조(요일별 지문·문항 번호·문단 수)  정답 없음
 *   dfBgKeys/{grade}_{season}    보강북 키(보강북 앱정답키 원본)          서버·교사 전용
 *   dfSubs/{id}                  제출 1건 = 본책 1 Day(kind day) / 지정 복습 1지문(kind rv) / 보강북 1지문(kind bg)
 *   dfExposure/{uid}_{pid}       지문 노출 기록(제출에서 자동)
 *   dfAlerts/{uid}_{week}        수요일 점검 항목 처리(확인·피드백)
 *   dfRx/{uid}_{week}            그 주 처방(지정 복습 + 보강북) · 교사 승인 · 주간 코멘트
 *   dfReports/{uid}_{week}       서술형 채점 시스템이 만든 주간 리포트
 *   dfConfig/main                시작일
 */
const admin = require("firebase-admin");
function ensure() {
  if (admin.apps.length) return;
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!b64) throw new Error("FIREBASE_SERVICE_ACCOUNT 환경변수가 없습니다.");
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(Buffer.from(b64, "base64").toString("utf-8"))) });
}

const DAYS = ["월", "화", "수", "목", "금", "토"];
const ROLES = ["도입", "정의", "분류", "비교", "과정", "인과", "예시", "평가"];
const TEMPLATES = ["주장 ← 근거", "변수 → 결과", "기준 : 차이", "입장 A ↔ B"];
const CODES = ["E1", "E2", "E3", "E4", "E5", "E6"];
const CODE_NAME = { E1: "중심·구조", E2: "조건·범위", E3: "관계 혼동", E4: "개념·어휘", E5: "선지 적용", E6: "시간" };
const GRADES = ["고1", "고2", "고3"];
const DEFAULT_START = "2026-12-14"; // W01 월요일

function kstNow() { return new Date(Date.now() + 9 * 3600 * 1000); }
function kstDateStr(d) { d = d || kstNow(); return d.toISOString().slice(0, 10); }
function addDays(ds, n) { const p = ds.split("-").map(Number); const d = new Date(Date.UTC(p[0], p[1] - 1, p[2])); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function daysBetween(a, b) { const pa = a.split("-").map(Number), pb = b.split("-").map(Number); return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000); }
function wk(n) { n = Number(String(n).replace(/^W/i, "")); return "W" + (n < 10 ? "0" : "") + n; }
function wn(w) { return Number(String(w).replace(/^W/i, "")); }
function normTpl(s) { return String(s || "").replace(/\s+/g, "").replace(/[:：]/g, ":").replace(/↔|<->/g, "↔").replace(/←|<-/g, "←").replace(/→|->/g, "→"); }
function clean(s, max) { return String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max || 300); }
function ms(x) { return x && x.toMillis ? x.toMillis() : (x || null); }

/* 학년 판정: 12~2월은 예비 학년(중3→고1, 고1→고2, 고2·고3·N수→고3). 교사가 dfGrade를 정하면 그 값. */
function dfGradeOf(user, today) {
  if (user && user.dfOff === true) return null;
  if (user && GRADES.indexOf(user.dfGrade) >= 0) return user.dfGrade;
  const g = (user && user.grade) || "";
  const month = Number(today.slice(5, 7));
  const shift = (month >= 3 && month <= 11) ? 0 : 1;
  let n;
  if (g.indexOf("중학교 3") === 0) n = 0;
  else if (g.indexOf("고등학교 1") === 0) n = 1;
  else if (g.indexOf("고등학교 2") === 0) n = 2;
  else if (g.indexOf("고등학교 3") === 0 || g === "N수" || g === "성인") return "고3";
  else return null;
  n += shift;
  return n >= 1 ? "고" + Math.min(3, n) : null;
}
function dayDate(start, week, dIdx) { return addDays(start, (wn(week) - 1) * 7 + dIdx); }
function currentWeekDay(start, today) {
  const diff = daysBetween(start, today);
  if (diff < 0) return { week: 1, dIdx: -1, before: true };
  return { week: Math.floor(diff / 7) + 1, dIdx: diff % 7 }; // dIdx 6 = 일요일(주간 리뷰)
}
function srcLabel(pid) { const m = String(pid || "").match(/-(\d{4})(\d\d)-/); return m ? m[1] + "." + m[2] : ""; }

function bookFromKeys(k) {
  const days = {};
  (k.passages || []).forEach(function (p) {
    const d = p.day;
    if (!days[d]) days[d] = { passages: [] };
    days[d].passages.push({ pid: p.pid, rcode: p.rcode || null, nos: (p.questions || []).map(function (q) { return q.day_no; }), paras: Object.keys(p.roles || {}).length });
  });
  Object.keys(days).forEach(function (d) {
    days[d].passages.sort(function (a, b) { return (a.nos[0] || 0) - (b.nos[0] || 0); });
    days[d].qcount = days[d].passages.reduce(function (s, p) { return s + p.nos.length; }, 0);
  });
  return { grade: k.grade, week: k.week, days: days };
}
/* 보강북 항목 → 본책 지문과 같은 키 모양 */
function bgPassage(item) {
  return {
    pid: "BG-" + item.local, rcode: item.R, day: "BG", local: item.local, tier: item.tier || null, time_min: item.time_min || null,
    questions: (item.questions || []).map(function (q) { return { day_no: q.no, answer: q.answer, evidence_lines: q.evidence_lines || [] }; }),
    roles: item.roles || {}, core_templates: item.core && item.core.template ? [item.core.template] : []
  };
}

async function authUser(req) {
  const h = req.headers["authorization"] || "";
  if (!h.startsWith("Bearer ")) throw { code: 401, msg: "로그인이 필요해요" };
  let uid;
  try { uid = (await admin.auth().verifyIdToken(h.substring(7))).uid; } catch (e) { throw { code: 401, msg: "로그인 정보가 만료됐어요. 다시 로그인해 주세요" }; }
  const u = await admin.firestore().collection("users").doc(uid).get();
  if (!u.exists) throw { code: 403, msg: "계정 정보를 찾을 수 없어요" };
  return Object.assign({ uid: uid }, u.data());
}
function isStaff(u) { return u.role === "teacher" || u.role === "master"; }

/* ---------- 과제(본책 Day · 지정 복습 · 보강북) → 채점에 쓸 지문 목록 ---------- */
async function loadTask(db, cfg, uid, t) {
  const kind = t.kind || "day";
  const grade = GRADES.indexOf(t.grade) >= 0 ? t.grade : null;
  if (!grade) throw { code: 400, msg: "학년이 올바르지 않아요" };
  if (kind === "day") {
    const week = wk(t.week), dIdx = Number(t.dIdx);
    if (!(dIdx >= 0 && dIdx <= 5)) throw { code: 400, msg: "요일이 올바르지 않아요" };
    const kd = await db.collection("dfKeys").doc(grade + "_" + week).get();
    const day = DAYS[dIdx];
    return { kind: kind, grade: grade, week: week, dIdx: dIdx, day: day, date: dayDate(cfg.start, week, dIdx),
      subId: uid + "_" + grade + "_" + week + "_" + (dIdx + 1), keyOk: kd.exists, keyHash: kd.exists ? kd.data()._hash : null,
      passages: kd.exists ? (kd.data().passages || []).filter(function (p) { return p.day === day; }) : [],
      label: wn(week) + "주차 " + day + "요일", structure: true, core: true };
  }
  if (kind === "rv") {
    const week = wk(t.week);
    const kd = await db.collection("dfKeys").doc(grade + "_" + week).get();
    const p = kd.exists ? (kd.data().passages || []).filter(function (x) { return x.pid === t.pid; })[0] : null;
    if (!p) throw { code: 404, msg: "복습할 지문을 찾을 수 없어요" };
    return { kind: kind, grade: grade, week: week, dIdx: DAYS.indexOf(p.day), day: p.day, date: null,
      subId: uid + "_rv_" + grade + "_" + week + "_" + p.pid.replace(/[\/]/g, "-"), keyOk: true, keyHash: kd.data()._hash || null,
      passages: [p], label: wn(week) + "주차 " + p.day + "요일 지문 다시 풀기", structure: false, core: false };
  }
  if (kind === "bg") {
    const season = t.season || "S1";
    const kd = await db.collection("dfBgKeys").doc(grade + "_" + season).get();
    const item = kd.exists ? (kd.data().items || {})[t.local] : null;
    if (!item) throw { code: 404, msg: "보강북 " + (t.local || "") + " 정답이 아직 등록되지 않았어요" };
    return { kind: kind, grade: grade, week: null, dIdx: null, day: "보강", date: null, season: season, local: t.local,
      subId: uid + "_bg_" + grade + "_" + season + "_" + t.local, keyOk: true, keyHash: kd.data()._hash || null,
      passages: [bgPassage(item)], label: "보강북 " + season + " · " + t.local, structure: false, core: true, timeMin: item.time_min || null };
  }
  throw { code: 400, msg: "알 수 없는 과제예요" };
}
function bookOf(task) {
  const passages = task.passages.map(function (p) { return { pid: p.pid, rcode: p.rcode || null, nos: (p.questions || []).map(function (q) { return q.day_no; }), paras: Object.keys(p.roles || {}).length, local: p.local || null, tier: p.tier || null }; });
  return { passages: passages, qcount: passages.reduce(function (s, p) { return s + p.nos.length; }, 0) };
}
function studentView(id, sub) {
  if (!sub) return null;
  return {
    id: id, kind: sub.kind || "day", status: sub.status, week: sub.week, day: sub.day, grade: sub.grade, date: sub.date, local: sub.local || null,
    mcq: sub.mcq, score: sub.score, total: sub.total, late: !!sub.late,
    core: sub.core || [], structure: sub.structure || null, times: sub.times || {},
    submittedAt: ms(sub.submittedAt), correctedAt: ms(sub.correctedAt),
    corrections: sub.status === "corrected" ? (sub.corrections || []) : [], wrongRule: sub.wrongRule || null,
    graded: sub.graded || null, results: sub.results || null
  };
}

/* ---------- 주간 통계 · 점검 · 처방 ---------- */
function targetMs(nq) { return Math.round((nq * 1.6 + 2) * 60000); }
function weekStats(subs) {
  let tot = 0, cor = 0, unk = 0; const codes = {}, byR = {}; let tp = 0, tms = 0;
  const days = {};
  subs.forEach(function (s) {
    days[s.day] = s.status;
    (s.mcq || []).forEach(function (m) {
      tot++; if (m.correct) cor++; if (m.unknown) unk++;
      const r = m.rcode || "?"; byR[r] = byR[r] || { c: 0, t: 0 }; byR[r].t++; if (m.correct) byR[r].c++;
    });
    (s.corrections || []).forEach(function (c) { if (c.code) codes[c.code] = (codes[c.code] || 0) + 1; });
    Object.keys(s.times || {}).forEach(function (k) { tp++; tms += s.times[k]; });
  });
  let top = null; Object.keys(codes).forEach(function (k) { if (!top || codes[k] > codes[top]) top = k; });
  return { total: tot, correct: cor, unknown: unk, rate: tot ? cor / tot : null, codes: codes, topCode: top, byR: byR,
    avgMin: tp ? Math.round(tms / tp / 6000) / 10 : null, submitted: Object.keys(days).length, days: days };
}
function buildChecks(cur, prev2, fridays, today, curDIdx, start, week) {
  const items = [];
  // 1 미제출 (오늘 이전 요일)
  const miss = DAYS.filter(function (d, i) { return i < Math.min(curDIdx, 6) && !cur.some(function (s) { return s.day === d; }); });
  if (miss.length) items.push({ k: "miss", p: 1, level: "일반", title: "미제출", detail: miss.join("·") + "요일 제출 없음",
    draft: miss.join("·") + "요일 Daily Finale가 아직 제출되지 않았어요. 오늘 안에 책을 마무리하고 앱에 답을 내 주세요." });
  // 2 교정 누락
  const nofix = cur.filter(function (s) { return s.status === "submitted" && (s.date || "") < today; });
  if (nofix.length) items.push({ k: "fix", p: 2, level: "일반", title: "교정 누락", detail: nofix.map(function (s) { return s.day; }).join("·") + "요일 오류 코드·근거 줄 미입력",
    draft: "틀린 문항의 오류 코드와 근거 줄을 넣어야 다음 주 처방이 정확해져요. " + nofix.map(function (s) { return s.day; }).join("·") + "요일 교정을 마쳐 주세요." });
  // 3 좋아진 점: 지난 기록에서 약했던 R코드를 이번 주에 모두 맞힘
  const prevR = weekStats(prev2).byR, curR = weekStats(cur).byR;
  const good = Object.keys(curR).filter(function (r) { return r !== "?" && curR[r].t >= 3 && curR[r].c === curR[r].t && prevR[r] && prevR[r].t >= 3 && prevR[r].c / prevR[r].t < 0.6; });
  if (good.length) items.push({ k: "good", p: 3, level: "일반", title: "좋아진 점", detail: good.join(", ") + " 처음 보는 지문 전부 정답 (지난 기록 60% 미만)",
    draft: good.join(", ") + "에서 처음 보는 지문을 모두 맞혔어요. 지난번보다 근거 찾기가 확실히 좋아졌어요!" });
  // 4 시간 이상
  const slow = [], fast = [];
  cur.forEach(function (s) {
    const nq = {}; (s.mcq || []).forEach(function (m) { nq[m.pid] = (nq[m.pid] || 0) + 1; });
    Object.keys(s.times || {}).forEach(function (pid) {
      const t = s.times[pid], tg = targetMs(nq[pid] || 3);
      if (t > tg * 1.5) slow.push(s.day); else if (t < tg * 0.4) fast.push(s.day);
    });
  });
  if (slow.length || fast.length) items.push({ k: "time", p: 4, level: "일반", title: "시간 이상",
    detail: (slow.length ? "목표의 150% 넘김 " + slow.length + "지문" : "") + (slow.length && fast.length ? " · " : "") + (fast.length ? "목표의 40% 미만 " + fast.length + "지문(찍기 의심)" : ""),
    draft: fast.length ? "지문 시간이 너무 짧아요. 근거 줄을 표시하며 풀어 보세요." : "지문 하나에 시간이 오래 걸렸어요. 첫 문단에서 중심 화제부터 잡고 읽어 보세요." });
  // 5 모름 과다
  const st = weekStats(cur);
  if (st.total >= 4 && st.unknown / st.total >= 0.3) items.push({ k: "unk", p: 5, level: "일반", title: "'모름' 과다", detail: "이번 주 " + st.total + "문항 중 모름 " + st.unknown, draft: "모름이 많았어요. 어느 부분에서 막혔는지 같이 볼까요?" });
  // 6 형성평가 하락 (금요일, 최근 3주 vs 그 전 3주)
  const fr = fridays.slice().sort(function (a, b) { return wn(a.week) - wn(b.week); });
  if (fr.length >= 4) {
    const rate = function (arr) { const t = arr.reduce(function (s, x) { return s + (x.total || 0); }, 0); return t ? arr.reduce(function (s, x) { return s + (x.score || 0); }, 0) / t : null; };
    const recent = fr.slice(-3), before = fr.slice(-6, -3);
    const a = rate(recent), b = rate(before);
    if (a != null && b != null && a < b) items.push({ k: "formative", p: 6, level: "일반", title: "형성평가 하락", detail: "최근 3주 " + Math.round(a * 100) + "% · 그 전 " + Math.round(b * 100) + "%", draft: "최근 금요일 형성평가 정답률이 조금 내려갔어요. 이번 주에 어떤 지문이 어려웠는지 이야기해 볼까요?" });
  }
  // 7 반복 오류 (2주, 응시량 대비 비율) → 심화 후보
  const two = prev2.filter(function (s) { return wn(s.week) === wn(week) - 1; }).concat(cur);
  const wrongs = []; two.forEach(function (s) { (s.corrections || []).forEach(function (c) { wrongs.push({ pid: (s.mcq || []).filter(function (m) { return m.no === c.no; })[0], code: c.code }); }); });
  const wpids = {}; wrongs.forEach(function (w) { if (w.pid) wpids[w.pid.pid] = 1; });
  let deep = null, note = null;
  if (wrongs.length >= 5 && Object.keys(wpids).length >= 3) {
    const cnt = {}; wrongs.forEach(function (w) { if (w.code) cnt[w.code] = (cnt[w.code] || 0) + 1; });
    const k = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; })[0];
    if (k && cnt[k] / wrongs.length >= 0.4) deep = { k: "repeat", p: 0, level: "심화 후보", title: "반복 오류 " + k, detail: "2주 오답 " + wrongs.length + "문항 중 " + k + "(" + CODE_NAME[k] + ") " + cnt[k] + "회 · " + Math.round(cnt[k] / wrongs.length * 100) + "%",
      draft: k + "(" + CODE_NAME[k] + ")가 반복돼요. 목요일에 지문 하나를 같이 소리 내어 풀어 보며 어디서 어긋나는지 확인할게요." };
  } else if (wrongs.length > 0) note = "확인 자료 부족 (2주 오답 " + wrongs.length + "문항)";
  // 학생당 일반 점검 최대 3개, 좋아진 점은 자리를 보장
  const general = items.sort(function (a, b) { return a.p - b.p; });
  let pick = general.slice(0, 3);
  const g = general.filter(function (x) { return x.k === "good"; })[0];
  if (g && pick.indexOf(g) < 0) pick = pick.slice(0, 2).concat([g]);
  return { items: deep ? [deep].concat(pick) : pick, note: note, stats: weekStats(cur) };
}
async function bgItemsFor(db, grade) {
  const d = await db.collection("dfBgKeys").doc(grade + "_S1").get();
  return d.exists ? (d.data().items || {}) : {};
}
function draftRx(grade, week, cur, prev, bgItems, doneBg) {
  const out = [];
  // 지정 복습: 틀리거나 모름이 있는 지문 중 최대 2개 (E5는 같은 지문 대신 새 문항으로)
  const cand = [];
  cur.forEach(function (s) {
    const byP = {};
    (s.mcq || []).forEach(function (m) { if (!m.correct) { byP[m.pid] = byP[m.pid] || { nos: [], codes: [] }; byP[m.pid].nos.push(m.no); } });
    (s.corrections || []).forEach(function (c) { const m = (s.mcq || []).filter(function (x) { return x.no === c.no; })[0]; if (m && byP[m.pid] && c.code) byP[m.pid].codes.push(c.code); });
    Object.keys(byP).forEach(function (pid) {
      const codes = byP[pid].codes; const onlyE5 = codes.length && codes.every(function (c) { return c === "E5"; });
      if (onlyE5) return;
      const allNos = (s.mcq || []).filter(function (m) { return m.pid === pid; }).map(function (m) { return m.no; });
      const w = (codes.indexOf("E1") >= 0 || codes.indexOf("E3") >= 0 ? 2 : 0) + byP[pid].nos.length;
      cand.push({ kind: "rv", grade: grade, week: s.week, day: s.day, pid: pid, nos: allNos, w: w,
        label: wn(s.week) + "주차 " + s.day + "요일 · " + allNos[0] + "~" + allNos[allNos.length - 1] + "번 (" + srcLabel(pid) + ")",
        why: codes.length ? codes.map(function (c) { return c + " " + CODE_NAME[c]; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(", ") : "모름",
        how: codes.indexOf("E2") >= 0 ? "조건 문장만 다시 해석" : "다시 읽고 구조 정리 양식으로 문단 관계 복원" });
    });
  });
  cand.sort(function (a, b) { return b.w - a.w; }).slice(0, 2).forEach(function (c) { delete c.w; out.push(c); });
  // 교정형 보강 1~2: 오류 원인 → 해당 단원, 없으면 최근 2주 가장 약한 R코드
  const all = prev.concat(cur); const st = weekStats(all);
  const wantR = [];
  const codes = st.codes;
  if (codes.E6) wantR.push("R8-B");
  if (codes.E5) wantR.push("R7");
  if (codes.E2) wantR.push("R4");
  const weak = Object.keys(st.byR).filter(function (r) { return r !== "?" && st.byR[r].t >= 3; }).sort(function (a, b) { return st.byR[a].c / st.byR[a].t - st.byR[b].c / st.byR[b].t; });
  if (weak.length && st.byR[weak[0]].c / st.byR[weak[0]].t < 0.8) wantR.unshift(weak[0]);
  const tierRank = { "하": 0, "중": 1, "상": 2 };
  const used = {};
  wantR.filter(function (r, i, a) { return a.indexOf(r) === i; }).slice(0, 2).forEach(function (R) {
    const pick = Object.keys(bgItems).map(function (k) { return bgItems[k]; }).filter(function (it) { return it.R === R && !doneBg[it.local] && !used[it.local]; })
      .sort(function (a, b) { return (tierRank[a.tier] || 0) - (tierRank[b.tier] || 0) || a.local.localeCompare(b.local); })[0];
    if (pick) { used[pick.local] = 1; out.push({ kind: "bg", grade: grade, season: "S1", local: pick.local, label: "보강북 " + pick.local, why: R + (st.byR[R] ? " 정답률 " + Math.round(st.byR[R].c / st.byR[R].t * 100) + "%" : " 오류 원인"), how: "교정형 · 수·목 지문 1개와 교체" }); }
  });
  if (codes.E4) out.push({ kind: "card", grade: grade, label: "보강북 E4 배경지식 카드", why: "E4 " + CODE_NAME.E4 + " " + codes.E4 + "회", how: "개념어 카드 학습 후 같은 분야 지문 1개" });
  return out;
}
async function subsOf(db, uid) {
  const s = await db.collection("dfSubs").where("uid", "==", uid).get();
  return s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
}

async function getConfig(db) {
  const c = await db.collection("dfConfig").doc("main").get();
  const x = c.exists ? c.data() : {};
  return { start: x.start || DEFAULT_START };
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  try {
    ensure();
    const db = admin.firestore();
    const me = await authUser(req);
    const b = (typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body) || {};
    const cfg = await getConfig(db);
    const today = kstDateStr();
    const act = b.action;
    const cw0 = currentWeekDay(cfg.start, today);

    /* ---------- 학생: 홈 카드 ---------- */
    if (act === "home") {
      const grade = dfGradeOf(me, today);
      const out = { grade: grade, start: cfg.start, today: today, week: cw0.week, dIdx: cw0.dIdx, before: !!cw0.before, days: [], rx: null };
      if (!grade || cw0.before) return res.json(out);
      const bk = await db.collection("dfBooks").doc(grade + "_" + wk(cw0.week)).get();
      out.hasBook = bk.exists;
      const book = bk.exists ? bk.data() : null;
      const all = await subsOf(db, me.uid);
      const byDay = {};
      all.forEach(function (x) { if ((x.kind || "day") === "day" && x.grade === grade && x.week === wk(cw0.week)) byDay[x.day] = x; });
      out.days = DAYS.map(function (d, i) {
        const s = byDay[d]; const bd = book && book.days[d];
        return { day: d, dIdx: i, date: dayDate(cfg.start, cw0.week, i), qcount: bd ? bd.qcount : 0, passages: bd ? bd.passages.length : 0, status: s ? s.status : "none", score: s ? s.score : null, total: s ? s.total : null };
      });
      // 이번 주 처방(지난주 기록으로 만든 지정 복습·보강북)
      let rx = await db.collection("dfRx").doc(me.uid + "_" + wk(cw0.week)).get();
      if (!rx.exists && cw0.week > 1) {
        // 일요일 21시까지 승인되지 않았으면 자동 초안을 그대로 이번 주 처방으로 (관리자 화면에 '자동 적용'으로 표시)
        const pw = wk(cw0.week - 1), ppw = wk(cw0.week - 2);
        const day = all.filter(function (x) { return (x.kind || "day") === "day" && x.grade === grade; });
        const doneBg = {}; all.forEach(function (x) { if (x.kind === "bg") doneBg[x.local] = 1; });
        const items = draftRx(grade, pw, day.filter(function (x) { return x.week === pw; }), day.filter(function (x) { return x.week === ppw; }), await bgItemsFor(db, grade), doneBg);
        await db.collection("dfRx").doc(me.uid + "_" + wk(cw0.week)).set({ uid: me.uid, week: wk(cw0.week), branch: me.branch || "", items: items, comment: "", status: "auto", by: null, byName: "자동 적용", at: admin.firestore.FieldValue.serverTimestamp() });
        rx = await db.collection("dfRx").doc(me.uid + "_" + wk(cw0.week)).get();
      }
      if (rx.exists) {
        const r = rx.data(); const done = {};
        all.forEach(function (x) { if (x.kind === "rv") done["rv:" + x.week + ":" + (x.mcq && x.mcq[0] ? x.mcq[0].pid : "")] = x.status; if (x.kind === "bg") done["bg:" + x.local] = x.status; });
        out.rx = { status: r.status, comment: r.comment || "", items: (r.items || []).map(function (it) { return Object.assign({}, it, { done: it.kind === "rv" ? (done["rv:" + it.week + ":" + it.pid] || null) : it.kind === "bg" ? (done["bg:" + it.local] || null) : null }); }) };
      }
      return res.json(out);
    }

    /* ---------- 학생: 과제 화면 열기 ---------- */
    if (act === "day") {
      const kind = b.kind || "day";
      const grade = GRADES.indexOf(b.grade) >= 0 ? b.grade : dfGradeOf(me, today);
      if (kind === "day") {
        const week = wk(b.week), dIdx = Number(b.dIdx);
        if (!grade || !(dIdx >= 0 && dIdx <= 5)) return res.status(400).json({ error: "잘못된 주소예요" });
        const bk = await db.collection("dfBooks").doc(grade + "_" + week).get();
        if (!bk.exists) return res.json({ kind: kind, grade: grade, week: week, dIdx: dIdx, ready: false });
        const day = DAYS[dIdx]; const date = dayDate(cfg.start, week, dIdx);
        const subId = me.uid + "_" + grade + "_" + week + "_" + (dIdx + 1);
        const sd = await db.collection("dfSubs").doc(subId).get();
        return res.json({ kind: kind, grade: grade, week: week, dIdx: dIdx, day: day, date: date, ready: true, future: date > today, myGrade: dfGradeOf(me, today),
          book: bk.data().days[day] || null, roleSet: ROLES, templates: TEMPLATES, codes: CODES, structure: true, core: true,
          sub: sd.exists ? studentView(sd.id, sd.data()) : null });
      }
      const task = await loadTask(db, cfg, me.uid, Object.assign({}, b, { grade: grade }));
      const sd = await db.collection("dfSubs").doc(task.subId).get();
      return res.json({ kind: kind, grade: grade, week: task.week, dIdx: task.dIdx, day: task.day, date: today, ready: true, future: false, label: task.label,
        local: task.local || null, season: task.season || null, pid: b.pid || null, timeMin: task.timeMin || null,
        book: bookOf(task), roleSet: ROLES, templates: TEMPLATES, codes: CODES, structure: task.structure, core: task.core,
        sub: sd.exists ? studentView(sd.id, sd.data()) : null });
    }

    /* ---------- 학생: 답 제출 → 즉시 채점 ---------- */
    if (act === "submit") {
      if (me.role !== "student" && !isStaff(me)) return res.status(403).json({ error: "권한이 없어요" });
      const task = await loadTask(db, cfg, me.uid, b);
      if (task.kind === "day" && task.date > today) return res.status(400).json({ error: task.date + "(" + task.day + ") 과제는 그날부터 제출할 수 있어요" });
      if (!task.keyOk) return res.status(400).json({ error: "아직 이 권의 정답이 등록되지 않았어요. 선생님께 알려 주세요" });
      const ps = task.passages;
      if (!ps.length) return res.status(400).json({ error: "제출할 문항이 없어요" });
      const ref = db.collection("dfSubs").doc(task.subId);
      const inMcq = Array.isArray(b.mcq) ? b.mcq : [];
      const ansByNo = {}, pidByNo = {}, rByNo = {};
      ps.forEach(function (p) { (p.questions || []).forEach(function (q) { ansByNo[q.day_no] = q.answer; pidByNo[q.day_no] = p.pid; rByNo[q.day_no] = p.rcode || null; }); });
      const nos = Object.keys(ansByNo).map(Number).sort(function (a, c) { return a - c; });
      const mcq = nos.map(function (no) {
        const m = inMcq.filter(function (x) { return Number(x.no) === no; })[0] || {};
        const unknown = !!m.unknown;
        const choice = unknown ? null : (Number(m.choice) >= 1 && Number(m.choice) <= 5 ? Number(m.choice) : null);
        return { no: no, pid: pidByNo[no], rcode: rByNo[no], choice: choice, unknown: unknown || choice == null, answer: ansByNo[no], correct: !unknown && choice === ansByNo[no] };
      });
      const score = mcq.filter(function (x) { return x.correct; }).length;
      const core = task.core ? ps.map(function (p) {
        const c = (Array.isArray(b.core) ? b.core : []).filter(function (x) { return x && x.pid === p.pid; })[0] || {};
        const tpl = TEMPLATES.indexOf(c.template) >= 0 ? c.template : null;
        const ok = tpl ? (p.core_templates || []).some(function (t) { return normTpl(t) === normTpl(tpl); }) : false;
        return { pid: p.pid, template: tpl, text: clean(c.text, 200), templateOk: ok };
      }) : [];
      let structure = null;
      if (task.structure && b.structure && b.structure.pid) {
        const sp = ps.filter(function (p) { return p.pid === b.structure.pid; })[0];
        if (sp) {
          const roles = {}, rr = {}; let rc = 0, rt = 0;
          Object.keys(sp.roles || {}).forEach(function (k) {
            const v = b.structure.roles && b.structure.roles[k];
            const pick = ROLES.indexOf(v) >= 0 ? v : null; roles[k] = pick; rt++;
            const ok = !!pick && (sp.roles[k] || []).indexOf(pick) >= 0; if (ok) rc++;
            rr[k] = { pick: pick, ok: ok, accept: sp.roles[k] || [] };
          });
          structure = { pid: sp.pid, roles: roles, correct: rc, total: rt, detail: rr };
        }
      }
      const times = {};
      if (b.times && typeof b.times === "object") Object.keys(b.times).forEach(function (k) { const v = Number(b.times[k]); if (v > 0 && v < 6 * 3600 * 1000) times[k] = Math.round(v); });
      const doc = {
        uid: me.uid, name: me.name || "", branch: me.branch || "", kind: task.kind, grade: task.grade, week: task.week, day: task.day, dIdx: task.dIdx, date: task.date || today,
        local: task.local || null, season: task.season || null,
        late: task.kind === "day" ? today > task.date : false, status: "submitted", mcq: mcq, score: score, total: mcq.length, core: core, structure: structure,
        times: times, keysHash: task.keyHash || null, clientSubId: clean(b.clientSubId, 60) || null,
        graded: { templates: core.map(function (c) { return { pid: c.pid, ok: c.templateOk }; }), roles: structure ? { correct: structure.correct, total: structure.total } : null },
        submittedAt: admin.firestore.FieldValue.serverTimestamp(), submittedBy: me.uid
      };
      let already = false;
      const purpose = task.kind === "day" ? (task.dIdx === 4 ? "형성평가" : "최초 학습") : task.kind === "rv" ? "구조 복습" : "보강";
      await db.runTransaction(async function (tx) {
        const cur = await tx.get(ref);
        if (cur.exists) { already = true; return; }
        tx.set(ref, doc);
        ps.forEach(function (p) {
          tx.set(db.collection("dfExposure").doc(me.uid + "_" + p.pid.replace(/[\/]/g, "-")), {
            uid: me.uid, pid: p.pid, grade: task.grade, week: task.week || null, day: task.day, purpose: purpose, date: task.date || today,
            at: admin.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
        });
      });
      const sd = await ref.get();
      return res.json({ already: already, sub: studentView(sd.id, sd.data()) });
    }

    /* ---------- 학생: 교정(오류 코드·근거 줄·핵심 오답) ---------- */
    if (act === "correct") {
      const ref = db.collection("dfSubs").doc(String(b.id || ""));
      const sd = await ref.get();
      if (!sd.exists) return res.status(404).json({ error: "제출 기록을 찾을 수 없어요" });
      const sub = sd.data();
      if (sub.uid !== me.uid && !isStaff(me)) return res.status(403).json({ error: "권한이 없어요" });
      if (sub.status === "corrected") return res.json({ sub: studentView(sd.id, sub) });
      const task = await loadTask(db, cfg, sub.uid, { kind: sub.kind || "day", grade: sub.grade, week: sub.week, dIdx: sub.dIdx, pid: (sub.mcq && sub.mcq[0]) ? sub.mcq[0].pid : null, local: sub.local, season: sub.season });
      const evByNo = {};
      task.passages.forEach(function (p) { (p.questions || []).forEach(function (q) { evByNo[q.day_no] = q.evidence_lines || []; }); });
      const wrong = (sub.mcq || []).filter(function (m) { return !m.correct; }).map(function (m) { return m.no; });
      const items = Array.isArray(b.items) ? b.items : [];
      const corrections = wrong.map(function (no) {
        const it = items.filter(function (x) { return Number(x.no) === no; })[0] || {};
        const code = CODES.indexOf(it.code) >= 0 ? it.code : null;
        const lines = (Array.isArray(it.lines) ? it.lines : []).map(Number).filter(function (n) { return n > 0 && n < 400; }).slice(0, 8);
        const ev = evByNo[no] || [];
        const hit = lines.length > 0 && ev.length > 0 && lines.some(function (l) { return ev.some(function (e) { return Math.abs(e - l) <= 1; }); });
        const wide = lines.length > Math.max(4, ev.length + 3);
        return { no: no, code: code, lines: lines, evidenceOk: hit && !wide, wide: wide, evidence: ev };
      });
      const missing = corrections.filter(function (c) { return !c.code || !c.lines.length; }).map(function (c) { return c.no; });
      if (missing.length && !b.force) return res.status(400).json({ error: missing.join(", ") + "번 문항의 오류 코드와 근거 줄을 넣어 주세요", missing: missing });
      let wr = null;
      if (b.wrongRule && wrong.indexOf(Number(b.wrongRule.no)) >= 0) {
        wr = { no: Number(b.wrongRule.no), judge: clean(b.wrongRule.judge, 200), evidence: clean(b.wrongRule.evidence, 200), rule: clean(b.wrongRule.rule, 200) };
        wr.text = [wr.judge, wr.evidence, wr.rule].join(" → ");
      }
      await ref.update({ corrections: corrections, wrongRule: wr, status: "corrected",
        "graded.evidence": { correct: corrections.filter(function (c) { return c.evidenceOk; }).length, total: corrections.length },
        correctedAt: admin.firestore.FieldValue.serverTimestamp() });
      const nd = await ref.get();
      return res.json({ sub: studentView(nd.id, nd.data()) });
    }

    /* ---------- 학생: 주간 리포트 (일요일 리뷰 · 책 39쪽 숫자 4개) ---------- */
    if (act === "report") {
      const uid = isStaff(me) && b.uid ? String(b.uid) : me.uid;
      const u = uid === me.uid ? me : Object.assign({ uid: uid }, (await db.collection("users").doc(uid).get()).data() || {});
      const grade = dfGradeOf(u, today);
      const week = wk(b.week || cw0.week);
      const all = await subsOf(db, uid);
      const day = all.filter(function (x) { return (x.kind || "day") === "day" && x.week === week; });
      const st = weekStats(day);
      const rep = await db.collection("dfReports").doc(uid + "_" + week).get();
      const next = wk(wn(week) + 1);
      const rx = await db.collection("dfRx").doc(uid + "_" + next).get();
      return res.json({ grade: grade, week: week, name: u.name || "",
        numbers: { rate: st.rate, topCode: st.topCode, avgMin: st.avgMin, submitted: st.submitted },
        days: DAYS.map(function (d) { const s = day.filter(function (x) { return x.day === d; })[0]; return { day: d, status: s ? s.status : "none", score: s ? s.score : null, total: s ? s.total : null }; }),
        byR: st.byR, codes: st.codes, graded: rep.exists ? { feedback: rep.data().feedback || "", focus: rep.data().focus || [], stats: rep.data().stats || {} } : null,
        rx: rx.exists ? { status: rx.data().status, comment: rx.data().comment || "", items: rx.data().items || [], by: rx.data().byName || null } : null,
        cores: day.map(function (s) { return { day: s.day, results: s.results || null }; }).filter(function (x) { return x.results; }) });
    }

    /* ======================= 교사 · 마스터 ======================= */
    if (!isStaff(me)) return res.status(403).json({ error: "선생님만 쓸 수 있어요" });
    const isMaster = me.role === "master";
    const branchOk = function (x) { return isMaster || !me.branch || !x.branch || x.branch === me.branch; };
    async function studentsOf() {
      const us = await db.collection("users").where("role", "==", "student").get();
      return us.docs.map(function (d) { return Object.assign({ uid: d.id }, d.data()); })
        .filter(function (x) { return branchOk(x) && x.suspended !== true; })
        .map(function (x) { return { uid: x.uid, name: x.name || "", grade: x.grade || "", branch: x.branch || "", dfGrade: dfGradeOf(x, today), dfGradeSet: GRADES.indexOf(x.dfGrade) >= 0, dfOff: x.dfOff === true, dfTeacher: x.dfTeacher || null }; });
    }
    async function staffOf() {
      const out = [];
      for (const r of ["teacher", "master"]) { const s = await db.collection("users").where("role", "==", r).get(); s.docs.forEach(function (d) { const x = d.data(); if (branchOk(x) || r === "master") out.push({ uid: d.id, name: x.name || "", role: r }); }); }
      return out;
    }

    if (act === "uploadKeys") {
      const files = Array.isArray(b.files) ? b.files : [b.keys];
      const done = [];
      for (const k of files) {
        const raw = JSON.stringify(k || {});
        let h = 0; for (let i = 0; i < raw.length; i++) { h = ((h << 5) - h + raw.charCodeAt(i)) | 0; }
        const hash = (h >>> 0).toString(16);
        // 보강북 앱정답키 (BG-S1-고1-R1-01 형식의 사전)
        const bgIds = k && typeof k === "object" && !k.format ? Object.keys(k).filter(function (x) { return /^BG-S\d-고[123]-/.test(x); }) : [];
        if (bgIds.length) {
          const first = k[bgIds[0]]; const m = bgIds[0].match(/^BG-(S\d)-(고[123])-/);
          const items = {}; bgIds.forEach(function (id) { const it = k[id]; items[it.local] = it; });
          await db.collection("dfBgKeys").doc(m[2] + "_" + m[1]).set({ grade: m[2], season: m[1], items: items, _hash: hash, _uploadedBy: me.uid, _uploadedAt: admin.firestore.FieldValue.serverTimestamp() });
          done.push({ id: "보강북 " + m[2] + " " + m[1], passages: bgIds.length, changed: false, grade: first.grade });
          continue;
        }
        if (!k || k.format !== "df-keys-v1" || GRADES.indexOf(k.grade) < 0 || !/^W\d\d$/.test(k.week || "")) throw { code: 400, msg: "df-keys-v1 본책 키나 보강북 앱정답키 파일이 아니에요" };
        const id = k.grade + "_" + k.week;
        const prev = await db.collection("dfKeys").doc(id).get();
        await db.collection("dfKeys").doc(id).set(Object.assign({}, k, { _hash: hash, _uploadedBy: me.uid, _uploadedAt: admin.firestore.FieldValue.serverTimestamp(), _prevHash: prev.exists ? (prev.data()._hash || null) : null }));
        await db.collection("dfBooks").doc(id).set(Object.assign(bookFromKeys(k), { hash: hash, updatedAt: admin.firestore.FieldValue.serverTimestamp() }));
        done.push({ id: id, passages: (k.passages || []).length, changed: prev.exists && prev.data()._hash !== hash });
      }
      return res.json({ ok: true, done: done });
    }

    if (act === "keysList") {
      const s = await db.collection("dfBooks").get();
      const bg = await db.collection("dfBgKeys").get();
      return res.json({ books: s.docs.map(function (d) { const x = d.data(); return { id: d.id, grade: x.grade, week: x.week, hash: x.hash, updatedAt: ms(x.updatedAt) || 0 }; }),
        bg: bg.docs.map(function (d) { const x = d.data(); return { id: d.id, grade: x.grade, season: x.season, count: Object.keys(x.items || {}).length }; }) });
    }

    if (act === "status") {
      const week = wk(b.week || cw0.week);
      const students = (await studentsOf()).filter(function (x) { return !!x.dfGrade || x.dfOff; });
      const subs = await db.collection("dfSubs").where("week", "==", week).get();
      const by = {};
      subs.docs.forEach(function (d) { const x = d.data(); if (!branchOk(x) || (x.kind || "day") !== "day") return; (by[x.uid] = by[x.uid] || {})[x.day] = {
        id: d.id, status: x.status, score: x.score, total: x.total, late: !!x.late, grade: x.grade,
        evidence: x.graded && x.graded.evidence ? x.graded.evidence : null, roles: x.graded && x.graded.roles ? x.graded.roles : null,
        time: Object.keys(x.times || {}).reduce(function (s, k) { return s + x.times[k]; }, 0),
        unknown: (x.mcq || []).filter(function (m) { return m.unknown; }).length,
        codes: (x.corrections || []).map(function (c) { return c.code; }).filter(Boolean),
        core: x.results && x.results.core_line ? x.results.core_line : null, at: ms(x.submittedAt) || 0 }; });
      return res.json({ week: week, start: cfg.start, today: today, curWeek: cw0.week, curDIdx: cw0.dIdx, days: DAYS.map(function (d, i) { return { day: d, date: dayDate(cfg.start, week, i) }; }), students: students, staff: await staffOf(), subs: by });
    }

    if (act === "subDetail") {
      const sd = await db.collection("dfSubs").doc(String(b.id || "")).get();
      if (!sd.exists || !branchOk(sd.data())) return res.status(404).json({ error: "기록이 없어요" });
      const x = sd.data();
      return res.json({ sub: Object.assign({ id: sd.id }, x, { submittedAt: ms(x.submittedAt), correctedAt: ms(x.correctedAt) }) });
    }

    if (act === "setGrade") {
      const ref = db.collection("users").doc(String(b.uid || ""));
      const u = await ref.get(); if (!u.exists || !branchOk(u.data())) return res.status(404).json({ error: "학생을 찾을 수 없어요" });
      if ("dfTeacher" in b) { await ref.update({ dfTeacher: b.dfTeacher ? String(b.dfTeacher) : admin.firestore.FieldValue.delete() }); return res.json({ ok: true }); }
      const g = b.dfGrade === "" || b.dfGrade == null ? null : b.dfGrade;
      if (g !== null && g !== "off" && GRADES.indexOf(g) < 0) return res.status(400).json({ error: "학년 값이 올바르지 않아요" });
      await ref.update(g === "off" ? { dfOff: true } : { dfGrade: g ? g : admin.firestore.FieldValue.delete(), dfOff: admin.firestore.FieldValue.delete() });
      return res.json({ ok: true });
    }

    /* ---------- 수요일 점검 (담당 교사) ---------- */
    if (act === "checks") {
      const week = wk(b.week || cw0.week);
      const wnum = wn(week);
      const curDIdx = wnum < cw0.week ? 6 : wnum === cw0.week ? Math.max(0, cw0.dIdx) : 0;
      const students = (await studentsOf()).filter(function (x) { return x.dfGrade && !x.dfOff && (b.mine ? x.dfTeacher === me.uid : true); });
      const all = await db.collection("dfSubs").get();
      const byU = {};
      all.docs.forEach(function (d) { const x = d.data(); if (!branchOk(x) || (x.kind || "day") !== "day") return; (byU[x.uid] = byU[x.uid] || []).push(Object.assign({ id: d.id }, x)); });
      const al = await db.collection("dfAlerts").where("week", "==", week).get();
      const alerts = {}; al.docs.forEach(function (d) { alerts[d.data().uid] = d.data(); });
      const out = students.map(function (s) {
        const mine = byU[s.uid] || [];
        const cur = mine.filter(function (x) { return x.week === week; });
        const prev2 = mine.filter(function (x) { const n = wn(x.week); return n < wnum && n >= wnum - 2; });
        const fr = mine.filter(function (x) { return x.dIdx === 4 && wn(x.week) <= wnum; });
        const c = buildChecks(cur, prev2, fr, today, curDIdx, cfg.start, week);
        const a = alerts[s.uid] || {};
        return { uid: s.uid, name: s.name, grade: s.dfGrade, teacher: s.dfTeacher, items: c.items.map(function (it) { const st = (a.items || {})[it.k] || {}; return Object.assign(it, { done: !!st.done, doneBy: st.byName || null, doneAt: ms(st.at), sent: !!st.sent }); }),
          note: c.note, deep: a.deep || null, stats: { rate: c.stats.rate, submitted: c.stats.submitted, topCode: c.stats.topCode } };
      });
      return res.json({ week: week, students: out, staff: await staffOf() });
    }
    if (act === "checkMark") {
      const uid = String(b.uid || ""); const week = wk(b.week || cw0.week);
      const u = await db.collection("users").doc(uid).get(); if (!u.exists || !branchOk(u.data())) return res.status(404).json({ error: "학생을 찾을 수 없어요" });
      const ref = db.collection("dfAlerts").doc(uid + "_" + week);
      const patch = { uid: uid, week: week, branch: u.data().branch || "", updatedAt: admin.firestore.FieldValue.serverTimestamp() };
      if (b.k) patch["items." + b.k] = { done: b.done !== false, sent: !!b.sent, by: me.uid, byName: me.name || "", at: admin.firestore.FieldValue.serverTimestamp() };
      if (b.deep) patch.deep = { picked: !!b.deep.picked, note: clean(b.deep.note, 300), by: me.uid, byName: me.name || "", at: admin.firestore.FieldValue.serverTimestamp() };
      const cur = await ref.get();
      if (cur.exists) { await ref.update(patch); } else { const init = { uid: uid, week: week, branch: patch.branch, items: {} }; if (b.k) init.items[b.k] = patch["items." + b.k]; if (b.deep) init.deep = patch.deep; await ref.set(init); }
      return res.json({ ok: true });
    }

    /* ---------- 처방 (토요일 밤 자동 초안 → 일요일 21시까지 교사 승인) ---------- */
    if (act === "rxList") {
      const week = wk(b.week || cw0.week);          // 기록 주
      const next = wk(wn(week) + 1);                // 처방이 적용되는 주
      const students = (await studentsOf()).filter(function (x) { return x.dfGrade && !x.dfOff && (b.mine ? x.dfTeacher === me.uid : true); });
      const all = await db.collection("dfSubs").get();
      const byU = {};
      all.docs.forEach(function (d) { const x = d.data(); if (!branchOk(x)) return; (byU[x.uid] = byU[x.uid] || []).push(x); });
      const rxs = await db.collection("dfRx").where("week", "==", next).get();
      const rxBy = {}; rxs.docs.forEach(function (d) { rxBy[d.data().uid] = d.data(); });
      const bgCache = {};
      const out = [];
      for (const s of students) {
        const mine = byU[s.uid] || [];
        const day = mine.filter(function (x) { return (x.kind || "day") === "day"; });
        const cur = day.filter(function (x) { return x.week === week; });
        const prev = day.filter(function (x) { return wn(x.week) === wn(week) - 1; });
        const doneBg = {}; mine.forEach(function (x) { if (x.kind === "bg") doneBg[x.local] = 1; });
        if (!bgCache[s.dfGrade]) bgCache[s.dfGrade] = await bgItemsFor(db, s.dfGrade);
        const draft = draftRx(s.dfGrade, week, cur, prev, bgCache[s.dfGrade], doneBg);
        const saved = rxBy[s.uid];
        out.push({ uid: s.uid, name: s.name, grade: s.dfGrade, teacher: s.dfTeacher, draft: draft, saved: saved ? { status: saved.status, items: saved.items || [], comment: saved.comment || "", byName: saved.byName || null, at: ms(saved.at) } : null,
          stats: (function () { const st = weekStats(cur); return { rate: st.rate, submitted: st.submitted, topCode: st.topCode }; })() });
      }
      const bgList = {}; Object.keys(bgCache).forEach(function (g) { bgList[g] = Object.keys(bgCache[g]).map(function (k) { const it = bgCache[g][k]; return { local: it.local, R: it.R, tier: it.tier }; }); });
      return res.json({ week: week, next: next, students: out, bg: bgList });
    }
    if (act === "rxSave") {
      const uid = String(b.uid || ""); const next = wk(b.next);
      const u = await db.collection("users").doc(uid).get(); if (!u.exists || !branchOk(u.data())) return res.status(404).json({ error: "학생을 찾을 수 없어요" });
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 6).map(function (it) {
        const o = { kind: ["rv", "bg", "card"].indexOf(it.kind) >= 0 ? it.kind : "bg", grade: GRADES.indexOf(it.grade) >= 0 ? it.grade : dfGradeOf(u.data(), today), label: clean(it.label, 80), why: clean(it.why, 80), how: clean(it.how, 80) };
        if (o.kind === "rv") { o.week = wk(it.week); o.day = clean(it.day, 2); o.pid = clean(it.pid, 60); o.nos = (it.nos || []).map(Number).filter(Boolean); }
        if (o.kind === "bg") { o.season = it.season || "S1"; o.local = clean(it.local, 20); }
        return o;
      });
      await db.collection("dfRx").doc(uid + "_" + next).set({ uid: uid, week: next, branch: u.data().branch || "", items: items, comment: clean(b.comment, 500),
        status: b.approve ? "approved" : "draft", by: me.uid, byName: me.name || "", at: admin.firestore.FieldValue.serverTimestamp() });
      return res.json({ ok: true });
    }

    /* ---------- 전체 관리자: 교사별 처리 현황 ---------- */
    if (act === "admin") {
      const week = wk(b.week || cw0.week); const next = wk(wn(week) + 1);
      const students = (await studentsOf()).filter(function (x) { return x.dfGrade && !x.dfOff; });
      const staff = await staffOf();
      const al = await db.collection("dfAlerts").where("week", "==", week).get();
      const rx = await db.collection("dfRx").where("week", "==", next).get();
      const A = {}; al.docs.forEach(function (d) { A[d.data().uid] = d.data(); });
      const R = {}; rx.docs.forEach(function (d) { R[d.data().uid] = d.data(); });
      const rows = staff.map(function (t) { return { uid: t.uid, name: t.name, students: 0, itemsDone: 0, sent: 0, deep: 0, rxApproved: 0, comment: 0 }; });
      const none = { uid: null, name: "담당 미지정", students: 0, itemsDone: 0, sent: 0, deep: 0, rxApproved: 0, comment: 0 };
      students.forEach(function (s) {
        const row = rows.filter(function (r) { return r.uid === s.dfTeacher; })[0] || none;
        row.students++;
        const a = A[s.uid] || {}; Object.keys(a.items || {}).forEach(function (k) { if (a.items[k].done) row.itemsDone++; if (a.items[k].sent) row.sent++; });
        if (a.deep && a.deep.picked) row.deep++;
        const r = R[s.uid]; if (r && r.status === "approved") row.rxApproved++; if (r && r.status === "auto") row.rxAuto = (row.rxAuto || 0) + 1; if (r && r.comment) row.comment++;
      });
      return res.json({ week: week, next: next, rows: rows.filter(function (r) { return r.students; }).concat(none.students ? [none] : []) });
    }

    if (act === "export") {
      const grade = GRADES.indexOf(b.grade) >= 0 ? b.grade : null;
      const from = String(b.from || today), to = String(b.to || today);
      if (!grade) return res.status(400).json({ error: "학년을 골라 주세요" });
      const s = await db.collection("dfSubs").where("grade", "==", grade).get();
      const list = s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); })
        .filter(function (x) { return branchOk(x) && (x.kind || "day") === "day" && x.date >= from && x.date <= to; });
      const out = [];
      list.forEach(function (x) {
        const ps = {};
        (x.mcq || []).forEach(function (m) { (ps[m.pid] = ps[m.pid] || []).push(m); });
        Object.keys(ps).forEach(function (pid) {
          const nos = ps[pid].map(function (m) { return m.no; });
          const core = (x.core || []).filter(function (c) { return c.pid === pid; })[0];
          const sub = {
            submission_id: x.id + "__" + pid, student_id: x.uid, week: x.week, day: x.day, date: x.date, pid: pid,
            mcq: ps[pid].map(function (m) { return { day_no: m.no, choice: m.choice, unknown: !!m.unknown }; }),
            error_codes: (x.corrections || []).filter(function (c) { return nos.indexOf(c.no) >= 0 && c.code; }).map(function (c) { return { day_no: c.no, code: c.code }; }),
            evidence: (x.corrections || []).filter(function (c) { return nos.indexOf(c.no) >= 0 && c.lines && c.lines.length; }).map(function (c) { return { day_no: c.no, lines: c.lines }; }),
            core_line: core ? { template: core.template || "", text: core.text || "" } : { template: "", text: "" },
            submitted_at: x.submittedAt ? new Date(ms(x.submittedAt) + 9 * 3600000).toISOString().replace("Z", "+09:00") : null
          };
          if (x.structure && x.structure.pid === pid) sub.roles = x.structure.roles;
          if (x.wrongRule && nos.indexOf(x.wrongRule.no) >= 0) sub.wrong_rule = { day_no: x.wrongRule.no, text: x.wrongRule.text };
          out.push(sub);
        });
      });
      return res.json({ format: "df-export-v1", exported_at: new Date(Date.now() + 9 * 3600000).toISOString().replace("Z", "+09:00"), range: { from: from, to: to }, grade: grade, submissions: out });
    }

    if (act === "results") {
      const r = b.results || {};
      if (r.format !== "df-results-v1" || !Array.isArray(r.results)) return res.status(400).json({ error: "df-results-v1 형식의 결과 파일이 아니에요" });
      let applied = 0, skipped = 0;
      const byDoc = {};
      r.results.forEach(function (x) { const parts = String(x.submission_id || "").split("__"); if (parts.length !== 2) { skipped++; return; } (byDoc[parts[0]] = byDoc[parts[0]] || []).push(x); });
      for (const id of Object.keys(byDoc)) {
        const ref = db.collection("dfSubs").doc(id); const sd = await ref.get();
        if (!sd.exists || !branchOk(sd.data())) { skipped += byDoc[id].length; continue; }
        const per = {}; byDoc[id].forEach(function (x) { per[x.pid] = { core_line: x.core_line || null, wrong_rule: x.wrong_rule || null }; applied++; });
        const cores = Object.keys(per).map(function (k) { return per[k].core_line; }).filter(Boolean);
        const summary = cores.length ? { score: cores.reduce(function (s, c) { return s + (c.score || 0); }, 0), max: cores.reduce(function (s, c) { return s + (c.max || 0); }, 0) } : null;
        await ref.update({ results: { byPid: per, core_line: summary, grader_version: r.grader_version || null, keys_version: r.keys_version || null, source: r.source_export || null }, resultsAt: admin.firestore.FieldValue.serverTimestamp() });
      }
      let reports = 0;
      if (Array.isArray(r.weekly_reports)) {
        for (const w of r.weekly_reports) {
          if (!w.student_id || !w.week) continue;
          await db.collection("dfReports").doc(w.student_id + "_" + w.week).set({ uid: w.student_id, week: w.week, stats: w.stats || {}, focus: w.focus || [], feedback: w.feedback || "", source: r.source_export || null, at: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
          reports++;
        }
      }
      return res.json({ ok: true, applied: applied, skipped: skipped, reports: reports });
    }

    if (act === "config") {
      if (!isMaster) return res.status(403).json({ error: "마스터만 바꿀 수 있어요" });
      if (b.start && /^\d{4}-\d\d-\d\d$/.test(b.start)) await db.collection("dfConfig").doc("main").set({ start: b.start }, { merge: true });
      return res.json({ ok: true });
    }

    return res.status(400).json({ error: "알 수 없는 요청" });
  } catch (e) {
    if (e && e.code && e.msg) return res.status(e.code).json({ error: e.msg });
    console.error("[df]", e);
    return res.status(500).json({ error: "서버 오류: " + (e && e.message ? e.message : e) });
  }
};
