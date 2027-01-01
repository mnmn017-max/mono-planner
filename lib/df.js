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
function kstOf(d) { return new Date(d.getTime() + 9 * 3600000).toISOString().slice(0, 10); }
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
async function loadTask(db, cfg, uid, t, user) {
  const kind = t.kind || "day";
  const grade = GRADES.indexOf(t.grade) >= 0 ? t.grade : null;
  if (!grade && kind !== "as" && kind !== "kc") throw { code: 400, msg: "학년이 올바르지 않아요" };
  if (kind === "day") {
    const week = wk(t.week), dIdx = Number(t.dIdx);
    if (!(dIdx >= 0 && dIdx <= 5)) throw { code: 400, msg: "요일이 올바르지 않아요" };
    const kd = await db.collection("dfKeys").doc(grade + "_" + week).get();
    const day = DAYS[dIdx];
    return { kind: kind, grade: grade, week: week, dIdx: dIdx, day: day, date: user ? pDate(ucfg(user, cfg), breakWeeksOf(user, cfg), week, dIdx) : dayDate(cfg.start, week, dIdx),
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
  if (kind === "kc") {
    const book = clean(t.book || "고3_권1", 30);
    const kd = await db.collection("dfKiceKeys").doc(book).get();
    const it = kd.exists ? (kd.data().items || []).filter(function (x) { return x.k === t.k; })[0] : null;
    if (!it) throw { code: 404, msg: "핵심 기출집 " + (t.k || "") + " 정답이 아직 등록되지 않았어요" };
    return { kind: kind, grade: kd.data().grade || grade, week: null, dIdx: null, day: "기출", date: null, book: book, local: it.k,
      subId: uid + "_kc_" + book + "_" + it.k, keyOk: true, keyHash: kd.data()._hash || null,
      passages: [{ pid: it.pid, rcode: it.R, local: it.k, tier: null, questions: (it.orig || []).map(function (o, i) { return { day_no: o, answer: it.answers[i], evidence_lines: [] }; }), roles: {}, core_templates: [] }],
      label: "평가원 핵심 기출집 · " + it.k, structure: false, core: false, page: it.page || null, source: it.source || "" };
  }
  if (kind === "as") {
    const ad = await db.collection("dfAssess").doc(String(t.id || "")).get();
    if (!ad.exists) throw { code: 404, msg: "평가를 찾을 수 없어요" };
    const a = Object.assign({ id: ad.id }, ad.data());
    const sub = await db.collection("dfSubs").doc(uid + "_as_" + a.id).get();
    const setName = sub.exists && sub.data().setName ? sub.data().setName : a.setA;
    const keys = await db.collection("dfAssessKeys").doc("main").get();
    const list = keys.exists ? (keys.data().sets || {})[setName] : null;
    if (!list) throw { code: 400, msg: "평가 정답이 아직 등록되지 않았어요" };
    return { kind: kind, grade: a.grade, week: null, dIdx: null, day: "평가", date: null, assess: a, setName: setName,
      subId: uid + "_as_" + a.id, keyOk: true, keyHash: keys.data()._hash || null, passages: setToPassages(list),
      label: a.name, structure: false, core: false, timeMin: a.minutes || 35 };
  }
  throw { code: 400, msg: "알 수 없는 과제예요" };
}
function bookOf(task) {
  const passages = task.passages.map(function (p) { return { pid: p.pid, rcode: p.rcode || null, nos: (p.questions || []).map(function (q) { return q.day_no; }), paras: Object.keys(p.roles || {}).length, local: p.local || null, tier: p.tier || null }; });
  return { passages: passages, qcount: passages.reduce(function (s, p) { return s + p.nos.length; }, 0) };
}
/* 평가 답 정리: {no:{c,u}} 또는 [{no,choice,unknown}] → [{no,choice,unknown}] (최대 80문항) */
function asAnswers(v) {
  const out = [];
  const push = function (no, c, u) { no = Number(no); if (!(no >= 1 && no <= 80)) return; const ch = Number(c) >= 1 && Number(c) <= 5 ? Number(c) : null; if (!ch && !u) return; out.push({ no: no, choice: u ? null : ch, unknown: !!u || !ch }); };
  if (Array.isArray(v)) v.slice(0, 80).forEach(function (m) { if (m) push(m.no, m.choice, m.unknown); });
  else if (v && typeof v === "object") Object.keys(v).slice(0, 80).forEach(function (k) { const m = v[k] || {}; push(k, m.c, m.u); });
  out.sort(function (a, c) { return a.no - c.no; });
  return out;
}
/* 입학 진단 숙련도: 입문 = 정답률 60% 미만 또는 절반 이상 틀린 지문 2개 이상 · 심화 = 87% 이상이고 모든 지문 75% 이상 · 그 밖은 표준 */
function asLevel(mcq) {
  const n = mcq.length || 1, ok = mcq.filter(function (m) { return m.correct; }).length, pct = ok / n;
  const by = {}; mcq.forEach(function (m) { const k = m.pid || "?"; (by[k] = by[k] || []).push(m); });
  let bad = 0, allp = true;
  Object.keys(by).forEach(function (k) { const g = by[k].filter(function (m) { return m.correct; }).length / by[k].length; if (g <= 0.5) bad++; if (g < 0.75) allp = false; });
  return { level: pct < 0.6 || bad >= 2 ? "입문" : pct >= 0.87 && allp ? "심화" : "표준", bad: bad, pct: pct };
}
function studentView(id, sub, hide) {
  if (!sub) return null;
  if (hide) return { id: id, kind: sub.kind, status: sub.status, startedAt: ms(sub.startedAt), deadline: sub.deadline || null, submittedAt: ms(sub.submittedAt), hidden: true,
    mcq: (sub.mcq || []).map(function (m) { return { no: m.no, pid: m.pid, choice: m.choice, unknown: m.unknown }; }), total: sub.total };
  return {
    id: id, kind: sub.kind || "day", status: sub.status, week: sub.week, day: sub.day, grade: sub.grade, date: sub.date, local: sub.local || null,
    mcq: sub.mcq, score: sub.score, total: sub.total, late: !!sub.late,
    core: sub.core || [], structure: sub.structure || null, times: sub.times || {},
    submittedAt: ms(sub.submittedAt), correctedAt: ms(sub.correctedAt),
    corrections: sub.status === "corrected" ? (sub.corrections || []) : [], wrongRule: sub.wrongRule || null, lab: sub.lab || null,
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
/* 학생의 W주차 처방(토요일 지정 복습·보강북) 확인·생성
   - 지난주 기록으로 만들고, 1주차(지난주 없음)는 이번 주 월~금 기록으로 만든다
   - '자동 적용' 처방은 아직 손대지 않았으면 볼 때마다 최신 기록으로 다시 만든다(예전에 빈 목록으로 먼저 만들어져 굳어 버린 문제 해결)
   - 선생님이 승인·수정한 처방은 그대로 둔다 */
async function ensureRx(db, me, grade, W, all) {
  const ref = db.collection("dfRx").doc(me.uid + "_" + W);
  let rx = await ref.get();
  const n = wn(W);
  const day = all.filter(function (x) { return (x.kind || "day") === "day" && x.grade === grade; });
  const done = {}; all.forEach(function (x) { if (x.kind === "rv") done["rv:" + x.week + ":" + (x.mcq && x.mcq[0] ? x.mcq[0].pid : "")] = x.status; if (x.kind === "bg") done["bg:" + x.local] = x.status; });
  const touched = rx.exists && (rx.data().items || []).some(function (it) { return it.kind === "rv" ? done["rv:" + it.week + ":" + it.pid] : it.kind === "bg" ? done["bg:" + it.local] : false; });
  if (!rx.exists || (rx.data().status === "auto" && !touched)) {
    const doneBg = {}; all.forEach(function (x) { if (x.kind === "bg") doneBg[x.local] = 1; });
    const cur = n > 1 ? day.filter(function (x) { return x.week === wk(n - 1); }) : day.filter(function (x) { return x.week === W && x.day !== "토"; });
    const prev = n > 1 ? day.filter(function (x) { return x.week === wk(n - 2); }) : [];
    const items = draftRx(grade, n > 1 ? wk(n - 1) : W, cur, prev, await bgItemsFor(db, grade), doneBg);
    const old = rx.exists ? JSON.stringify(rx.data().items || []) : null;
    if (old !== JSON.stringify(items)) {
      await ref.set({ uid: me.uid, week: W, branch: me.branch || "", items: items, comment: rx.exists ? (rx.data().comment || "") : "", status: "auto", by: null, byName: "자동 적용", at: admin.firestore.FieldValue.serverTimestamp(), basis: n > 1 ? "지난주" : "이번 주 월~금" }, { merge: true });
      rx = await ref.get();
    }
  }
  if (!rx.exists) return null;
  const r = rx.data();
  return { status: r.status, comment: r.comment || "", basis: r.basis || (n > 1 ? "지난주" : "이번 주 월~금"), items: (r.items || []).map(function (it) { return Object.assign({}, it, { done: it.kind === "rv" ? (done["rv:" + it.week + ":" + it.pid] || null) : it.kind === "bg" ? (done["bg:" + it.local] || null) : null }); }) };
}
async function subsOf(db, uid) {
  const s = await db.collection("dfSubs").where("uid", "==", uid).get();
  return s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
}

/* 학생별 일정 미루기(user.dfShift, 일 단위): 그 학생만 1주차 월요일이 그만큼 뒤로 밀린 것처럼 계산 */
function shiftOf(user) { const n = Number(user && user.dfShift); return n > 0 && n <= 120 ? Math.round(n) : 0; }
/* 학생별 1주차 시작일(user.dfStart): 윈터캠프처럼 학생마다 입실일이 다를 때 — 그 날이 그 학생의 '1주차 월요일분'.
   있으면 dfShift보다 우선. 요일은 자유(월요일이 아니면 그 학생의 주간 리뷰 요일이 함께 바뀜) */
function ownStartOf(user) { const v = user && user.dfStart; return typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) ? v : null; }
function ucfg(user, cfg) {
  if (cfg._u) return cfg;
  const own = ownStartOf(user); if (own) return Object.assign({}, cfg, { start: own, _u: 1 });
  const n = shiftOf(user); return n ? Object.assign({}, cfg, { start: addDays(cfg.start, n), _u: 1 }) : cfg;
}
/* 내신 휴식: 학교 시험 시작 2주 전 ~ 마지막 시험일. 겹치는 주는 새 권 없음, 주차 번호 멈춤 */
function breakWeeksOf(user, cfg) {
  cfg = ucfg(user, cfg);
  const ranges = ((cfg.exams || {})[(user && user.school) || ""] || []).concat((user && user.dfBreaks) || []);
  const set = {};
  ranges.forEach(function (r) {
    if (!r || !r.from || !r.to) return;
    const bFrom = addDays(r.from, -14);
    const g1 = Math.max(1, Math.floor(daysBetween(cfg.start, bFrom) / 7) + 1), g2 = Math.floor(daysBetween(cfg.start, r.to) / 7) + 1;
    for (let g = g1; g <= g2; g++) {
      const mon = addDays(cfg.start, (g - 1) * 7), sat = addDays(mon, 5);
      if (sat >= bFrom && mon <= r.to) set[g] = 1;
    }
  });
  return set;
}
function persona(user, cfg, today) {
  cfg = ucfg(user, cfg);
  const cw = currentWeekDay(cfg.start, today);
  const bw = breakWeeksOf(user, cfg);
  if (cw.before) return { week: 1, dIdx: -1, before: true, onBreak: false, returnWeek: false, gweek: 1, bw: bw };
  let pw = 0; for (let g = 1; g < cw.week; g++) if (!bw[g]) pw++;
  const onBreak = !!bw[cw.week];
  return { week: onBreak ? Math.max(1, pw) : pw + 1, dIdx: cw.dIdx, before: false, onBreak: onBreak, returnWeek: !onBreak && cw.week > 1 && !!bw[cw.week - 1], gweek: cw.week, bw: bw };
}
/* 개인 주차 pw 의 요일 날짜 (휴식 주를 건너뛴 달력) */
function pDate(cfg, bw, week, dIdx) {
  const pw = wn(week); let n = 0, g = 0;
  while (n < pw && g < 400) { g++; if (!bw[g]) n++; }
  return addDays(cfg.start, (g - 1) * 7 + dIdx);
}
function aliasPid(i) { return "평가 지문 " + (i + 1); }
function setToPassages(list) {
  const by = {}, order = [];
  (list || []).forEach(function (q) { if (!by[q.src_pid]) { by[q.src_pid] = []; order.push(q.src_pid); } by[q.src_pid].push(q); });
  return order.map(function (src, i) { return { pid: aliasPid(i), src: src, rcode: null, questions: by[src].map(function (q) { return { day_no: q.no, answer: q.answer, evidence_lines: [] }; }), roles: {}, core_templates: [] }; });
}
async function regrade(db, filter, passagesFor, by) {
  const subs = await db.collection("dfSubs").get();
  let n = 0;
  for (const d of subs.docs) {
    const x = d.data(); if (!filter(x)) continue;
    const ps = passagesFor(x); if (!ps) continue;
    const ans = {}; ps.forEach(function (p) { (p.questions || []).forEach(function (q) { ans[q.day_no] = q.answer; }); });
    let changed = false;
    const mcq = (x.mcq || []).map(function (m) {
      if (ans[m.no] == null || ans[m.no] === m.answer) return m;
      changed = true; return Object.assign({}, m, { answer: ans[m.no], correct: !m.unknown && m.choice === ans[m.no] });
    });
    if (!changed) continue;
    const score = mcq.filter(function (m) { return m.correct; }).length;
    await d.ref.update({ mcq: mcq, score: score, regradeLog: admin.firestore.FieldValue.arrayUnion({ at: Date.now(), from: x.score, to: score, by: by }) });
    n++;
  }
  return n;
}

async function getConfig(db) {
  const c = await db.collection("dfConfig").doc("main").get();
  const x = c.exists ? c.data() : {};
  return { start: x.start || DEFAULT_START, exams: x.exams || {} };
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
      const P = persona(me, cfg, today);
      const W = wk(P.week);
      const out = { grade: grade, start: ucfg(me, cfg).start, shift: shiftOf(me), today: today, week: P.week, dIdx: P.dIdx, before: !!P.before, onBreak: P.onBreak, returnWeek: P.returnWeek, days: [], rx: null, assess: [], kice: null };
      if (!grade) return res.json(out);
      const all = await subsOf(db, me.uid);
      // 열려 있는 평가(성과평가·입학 진단)
      const as = await db.collection("dfAssess").where("grade", "==", grade).get();
      as.docs.forEach(function (d) {
        const a = d.data(); if (a.branch && me.branch && a.branch !== me.branch) return;
        if (a.uids && a.uids.length && a.uids.indexOf(me.uid) < 0) return;
        if (Date.now() > a.end + 3 * 86400000) return;
        const sub = all.filter(function (x) { return x.kind === "as" && x.assessId === d.id; })[0];
        out.assess.push({ id: d.id, name: a.name, type: a.type, minutes: a.minutes, start: a.start, end: a.end, open: Date.now() >= a.start && Date.now() <= a.end, status: sub ? sub.status : "none", published: !!a.published,
          score: a.published && sub && sub.status !== "started" ? sub.score : null, total: sub ? sub.total : null });
      });
      // 평가원 핵심 기출집 (교사가 배정한 학생)
      if (me.dfKice) {
        const kd = await db.collection("dfKiceKeys").doc(me.dfKice).get();
        if (kd.exists) {
          const done = {}; all.forEach(function (x) { if (x.kind === "kc" && x.book === me.dfKice) done[x.local] = x.status; });
          const items = kd.data().items || [];
          out.kice = { book: me.dfKice, title: kd.data().title || "평가원 핵심 기출집", total: items.length, done: Object.keys(done).length,
            next: items.filter(function (it) { return done[it.k] !== "corrected"; }).slice(0, 3).map(function (it) { return { k: it.k, R: it.R, star: !!it.star, page: it.page || null, source: it.source || "", status: done[it.k] || null }; }) };
        }
      }
      if (P.before) return res.json(out);
      const bk = await db.collection("dfBooks").doc(grade + "_" + W).get();
      out.hasBook = bk.exists;
      const book = bk.exists ? bk.data() : null;
      const byDay = {};
      all.forEach(function (x) { if ((x.kind || "day") === "day" && x.grade === grade && x.week === W) byDay[x.day] = x; });
      out.days = DAYS.map(function (d, i) {
        const s2 = byDay[d]; const bd = book && book.days[d];
        return { day: d, dIdx: i, date: pDate(ucfg(me, cfg), P.bw, W, i), qcount: bd ? bd.qcount : 0, passages: bd ? bd.passages.length : 0, status: s2 ? s2.status : "none", score: s2 ? s2.score : null, total: s2 ? s2.total : null };
      });
      // 밀린 과제: 지난 2주(개인 주차) 중 안 낸 요일 — 학생이 직접 늦게 제출(기록에 '늦음')
      try {
        const ca = me.createdAt, joinDay = ca && ca.toDate ? kstOf(ca.toDate()) : (typeof ca === "number" ? kstOf(new Date(ca)) : null);
        const missed = [];
        // 이 학생이 실제로 시작한 주부터만: 본책 제출이 있는 가장 이른 주(중간 입학생은 앞 요일을 채우지 않음) · 교사가 정한 dfJoin(날짜)이 있으면 그날부터
        let firstW = 99; all.forEach(function (x) { if ((x.kind || "day") === "day" && x.grade === grade) firstW = Math.min(firstW, wn(x.week)); });
        const joinSet = typeof me.dfJoin === "string" && /^\d{4}-\d\d-\d\d$/.test(me.dfJoin) ? me.dfJoin : null;
        for (let pw = Math.max(1, P.week - 2); pw < P.week; pw++) {
          const Wp = wk(pw);
          if (!joinSet && pw < firstW) continue;
          const bp = await db.collection("dfBooks").doc(grade + "_" + Wp).get(); if (!bp.exists) continue;
          const bdays = bp.data().days || {};
          const doneP = {}; all.forEach(function (x) { if ((x.kind || "day") === "day" && x.grade === grade && x.week === Wp) doneP[x.day] = 1; });
          DAYS.forEach(function (d, i) {
            if (doneP[d] || !bdays[d]) return;
            const dt = pDate(ucfg(me, cfg), P.bw, Wp, i);
            if (dt > today || (joinDay && dt < joinDay) || (joinSet && dt < joinSet)) return;
            missed.push({ week: pw, dIdx: i, day: d, date: dt, qcount: bdays[d].qcount || 0 });
          });
        }
        out.missed = missed;
      } catch (e) { out.missed = []; }
      if (P.onBreak) return res.json(out);
      // 이번 주 처방(지난주 기록 — 1주차는 이번 주 기록 — 으로 만든 지정 복습·보강북)
      if (P.week > 1 || P.dIdx >= 5) { const rxo = await ensureRx(db, me, grade, W, all); if (rxo) out.rx = rxo; }
      return res.json(out);
    }

    /* ---------- 학생: 평가 답 중간 저장 (기기에만 남던 답을 서버에도) ---------- */
    if (act === "asSave") {
      if (me.role !== "student") return res.status(403).json({ error: "학생만 저장할 수 있어요" });
      const ref = db.collection("dfSubs").doc(me.uid + "_as_" + String(b.id || "").replace(/[^A-Za-z0-9_-]/g, ""));
      const sd = await ref.get();
      if (!sd.exists || sd.data().status !== "started") return res.json({ ok: false });
      const m = asAnswers(b.mcq);
      const x = sd.data(), late = !!(x.deadline && Date.now() > x.deadline + 120000);
      await ref.update(late ? { lateDraft: m, lateDraftAt: Date.now() } : { draft: m, draftAt: Date.now() });
      return res.json({ ok: true, late: late });
    }

    /* ---------- 학생: 평가 시작 (시간 기록) ---------- */
    if (act === "asStart") {
      const task = await loadTask(db, cfg, me.uid, { kind: "as", id: b.id }, me);
      const a = task.assess;
      if (a.uids && a.uids.length && a.uids.indexOf(me.uid) < 0) return res.status(403).json({ error: "응시 대상이 아니에요" });
      if (dfGradeOf(me, today) !== a.grade) return res.status(403).json({ error: "응시 학년이 아니에요" });
      if (Date.now() < a.start) return res.status(400).json({ error: "아직 시작 전이에요" });
      if (Date.now() > a.end) return res.status(400).json({ error: "응시 기간이 끝났어요" });
      const ref = db.collection("dfSubs").doc(task.subId);
      const cur = await ref.get();
      if (!cur.exists) {
        // A형 지문을 이미 본 학생은 B형으로 (노출 기록 확인)
        let setName = a.setA, swapped = false;
        if (a.setB) {
          const keys = (await db.collection("dfAssessKeys").doc("main").get()).data().sets || {};
          const srcs = (keys[a.setA] || []).map(function (q) { return q.src_pid; }).filter(function (v, i, x) { return x.indexOf(v) === i; });
          for (const sp of srcs) { const ex = await db.collection("dfExposure").doc(me.uid + "_" + sp).get(); if (ex.exists) { setName = a.setB; swapped = true; break; } }
        }
        await ref.set({ uid: me.uid, name: me.name || "", branch: me.branch || "", kind: "as", grade: a.grade, assessId: a.id, setName: setName, swapped: swapped, status: "started",
          startedAt: admin.firestore.FieldValue.serverTimestamp(), deadline: Math.min(a.end, Date.now() + (a.minutes || 35) * 60000), date: today });
      }
      return res.json({ ok: true });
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
        const day = DAYS[dIdx]; const date = pDate(ucfg(me, cfg), breakWeeksOf(me, cfg), week, dIdx);
        const subId = me.uid + "_" + grade + "_" + week + "_" + (dIdx + 1);
        const sd = await db.collection("dfSubs").doc(subId).get();
        // 이번 주 고칠 규칙(지난주 일요일에 쓴 것) · 이번 주 기록 · 토요일 지정 복습
        const prevW = wn(week) > 1 ? await db.collection("dfWeekly").doc(me.uid + "_" + wk(wn(week) - 1)).get() : null;
        const curW = await db.collection("dfWeekly").doc(me.uid + "_" + week).get();
        let rx = null;
        if (dIdx === 5) rx = await ensureRx(db, me, grade, week, await subsOf(db, me.uid));
        return res.json({ kind: kind, grade: grade, week: week, dIdx: dIdx, day: day, date: date, ready: true, future: date > today, myGrade: dfGradeOf(me, today),
          book: bk.data().days[day] || null, roleSet: ROLES, templates: TEMPLATES, codes: CODES, structure: true, core: true,
          thisRule: prevW && prevW.exists ? (prevW.data().nextRule || "") : "", weekly: curW.exists ? curW.data() : null, rx: rx,
          sub: sd.exists ? studentView(sd.id, sd.data()) : null });
      }
      const task = await loadTask(db, cfg, me.uid, Object.assign({}, b, { grade: grade }), me);
      const sd = await db.collection("dfSubs").doc(task.subId).get();
      const hide = kind === "as" && !(task.assess && task.assess.published);
      const extra = kind === "as" ? { assess: { id: task.assess.id, name: task.assess.name, type: task.assess.type, minutes: task.assess.minutes, end: task.assess.end, published: !!task.assess.published },
        started: sd.exists, deadline: sd.exists ? sd.data().deadline : null, now: Date.now() } : {};
      const bookOut = bookOf(task);
      if (kind === "as" && !sd.exists) bookOut.passages = []; // 시작 전에는 문항 번호도 열지 않음
      return res.json(Object.assign({ kind: kind, grade: task.grade, week: task.week, dIdx: task.dIdx, day: task.day, date: today, ready: true, future: false, label: task.label,
        local: task.local || null, season: task.season || null, pid: b.pid || null, id: b.id || null, k: b.k || null, timeMin: task.timeMin || null, page: task.page || null, source: task.source || null,
        roleSet: ROLES, templates: TEMPLATES, codes: CODES, structure: task.structure, core: task.core,
        sub: sd.exists ? studentView(sd.id, sd.data(), hide) : null }, extra, { book: bookOut, bookName: task.book || null }));
    }

    /* ---------- 학생: 답 제출 → 즉시 채점 ---------- */
    if (act === "submit" || act === "proxySubmit" || act === "asGrade") {
      if (me.role !== "student" && !isStaff(me)) return res.status(403).json({ error: "권한이 없어요" });
      let tgt = me, proxy = false, autoFrom = null;
      if (act === "asGrade") {
        // 선생님: 제출 못 한 학생의 저장된 답(시간 안 저장분 또는 마감 뒤 기기에서 올라온 답)으로 채점
        if (!isStaff(me)) return res.status(403).json({ error: "선생님만 할 수 있어요" });
        const ud = await db.collection("users").doc(String(b.uid || "")).get();
        if (!ud.exists || (me.role !== "master" && me.branch && ud.data().branch && ud.data().branch !== me.branch)) return res.status(404).json({ error: "학생을 찾을 수 없어요" });
        const sd0 = await db.collection("dfSubs").doc(ud.id + "_as_" + String(b.id || "")).get();
        if (!sd0.exists || sd0.data().status !== "started") return res.status(400).json({ error: "채점할 응시 기록이 없어요" });
        const x0 = sd0.data(); autoFrom = b.use === "late" ? "late" : "draft";
        const src = autoFrom === "late" ? x0.lateDraft : x0.draft;
        if (!Array.isArray(src)) return res.status(400).json({ error: "저장된 답이 없어요" });
        tgt = Object.assign({ uid: ud.id }, ud.data()); proxy = true;
        b.kind = "as"; b.id = String(b.id || ""); b.mcq = src;
      }
      if (act === "proxySubmit") {
        // 교사 대리 입력: 숫자열(1~5, 0=모름)로 학생 대신 제출. 학생이 이미 냈으면 거부
        if (!isStaff(me)) return res.status(403).json({ error: "선생님만 대리 입력할 수 있어요" });
        const ud = await db.collection("users").doc(String(b.uid || "")).get();
        if (!ud.exists || (me.role !== "master" && me.branch && ud.data().branch && ud.data().branch !== me.branch)) return res.status(404).json({ error: "학생을 찾을 수 없어요" });
        tgt = Object.assign({ uid: ud.id }, ud.data()); proxy = true;
        const digits = String(b.digits || "").replace(/[^0-5]/g, "");
        b.mcq = digits.split("").map(function (c, i) { return c === "0" ? { no: i + 1, unknown: true } : { no: i + 1, choice: Number(c) }; });
      }
      const task = await loadTask(db, cfg, tgt.uid, b, tgt);
      if (task.kind === "day" && task.date > today) return res.status(400).json({ error: task.date + "(" + task.day + ") 과제는 그날부터 제출할 수 있어요" });
      if (proxy && !autoFrom && b.mcq.length !== task.passages.reduce(function (s2, p) { return s2 + p.questions.length; }, 0)) return res.status(400).json({ error: "문항 수와 숫자 개수가 달라요 (" + task.passages.reduce(function (s2, p) { return s2 + p.questions.length; }, 0) + "문항)" });
      if (task.kind === "as") {
        const cur0 = await db.collection("dfSubs").doc(task.subId).get();
        if (!cur0.exists && !proxy) return res.status(400).json({ error: "시작하기를 먼저 눌러 주세요" });
        if (cur0.exists && cur0.data().status !== "started") return res.json({ already: true, sub: studentView(cur0.id, cur0.data(), true) });
        if (!proxy && cur0.data().deadline && Date.now() > cur0.data().deadline + 120000) {
          // 마감 뒤 제출: 점수로 바로 반영하지 않고 고른 답을 선생님께 넘김(선생님이 보고 채점 여부 결정)
          await cur0.ref.update({ lateDraft: asAnswers(b.mcq), lateDraftAt: Date.now() });
          return res.status(400).json({ error: "응시 시간이 끝나 제출 대신 고른 답을 선생님께 전달했어요" });
        }
      }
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
        uid: tgt.uid, name: tgt.name || "", branch: tgt.branch || "", kind: task.kind, grade: task.grade, week: task.week, day: task.day, dIdx: task.dIdx, date: task.date || today,
        local: task.local || null, season: task.season || null, book: task.book || null, assessId: task.assess ? task.assess.id : null, setName: task.setName || null,
        late: task.kind === "day" ? today > task.date : false, status: "submitted", mcq: mcq, score: score, total: mcq.length, core: core, structure: structure,
        times: times, keysHash: task.keyHash || null, clientSubId: clean(b.clientSubId, 60) || null,
        lab: ["good", "some", "many"].indexOf(b.lab) >= 0 ? b.lab : null, timedMs: Number(b.timedMs) > 0 ? Math.round(Number(b.timedMs)) : null,
        graded: { templates: core.map(function (c) { return { pid: c.pid, ok: c.templateOk }; }), roles: structure ? { correct: structure.correct, total: structure.total } : null },
        submittedAt: admin.firestore.FieldValue.serverTimestamp(), submittedBy: me.uid, proxy: autoFrom ? null : (proxy || null), autoFrom: autoFrom
      };
      let already = false;
      const purpose = task.kind === "day" ? (task.dIdx === 4 ? "형성평가" : "최초 학습") : task.kind === "rv" ? "구조 복습" : task.kind === "as" ? "평가" : task.kind === "kc" ? "기출 보강" : "보강";
      await db.runTransaction(async function (tx) {
        const cur = await tx.get(ref);
        if (cur.exists && !(task.kind === "as" && cur.data().status === "started")) { already = true; return; }
        if (cur.exists) { doc.startedAt = cur.data().startedAt || null; doc.deadline = cur.data().deadline || null; doc.swapped = !!cur.data().swapped; }
        tx.set(ref, doc);
        ps.forEach(function (p) {
          const rp = p.src || p.pid;
          tx.set(db.collection("dfExposure").doc(tgt.uid + "_" + rp.replace(/[\/]/g, "-")), {
            uid: tgt.uid, pid: rp, grade: task.grade, week: task.week || null, day: task.day, purpose: purpose, date: task.date || today,
            at: admin.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
        });
      });
      if (autoFrom && !already && task.assess && task.assess.published) await publishAssess(task.assess.id, task.assess); // 이미 결과 공개된 평가면 성적에도 바로 반영
      const sd = await ref.get();
      return res.json({ already: already, sub: studentView(sd.id, sd.data(), task.kind === "as" && !(task.assess && task.assess.published)) });
    }

    /* ---------- 학생: 교정(오류 코드·근거 줄·핵심 오답) ---------- */
    if (act === "correct") {
      const ref = db.collection("dfSubs").doc(String(b.id || ""));
      const sd = await ref.get();
      if (!sd.exists) return res.status(404).json({ error: "제출 기록을 찾을 수 없어요" });
      const sub = sd.data();
      if (sub.uid !== me.uid && !isStaff(me)) return res.status(403).json({ error: "권한이 없어요" });
      if (sub.status === "corrected") return res.json({ sub: studentView(sd.id, sub) });
      const task = await loadTask(db, cfg, sub.uid, { kind: sub.kind || "day", grade: sub.grade, week: sub.week, dIdx: sub.dIdx, pid: (sub.mcq && sub.mcq[0]) ? sub.mcq[0].pid : null, local: sub.local, season: sub.season, k: sub.local, book: sub.book, id: sub.assessId }, sub);
      if (sub.kind === "as") return res.status(400).json({ error: "평가는 교정하지 않아요" });
      const evByNo = {};
      task.passages.forEach(function (p) { (p.questions || []).forEach(function (q) { evByNo[q.day_no] = q.evidence_lines || []; }); });
      const wrong = (sub.mcq || []).filter(function (m) { return !m.correct; }).map(function (m) { return m.no; });
      const items = Array.isArray(b.items) ? b.items : [];
      const corrections = wrong.map(function (no) {
        const it = items.filter(function (x) { return Number(x.no) === no; })[0] || {};
        const code = CODES.indexOf(it.code) >= 0 ? it.code : null;
        const lines = (Array.isArray(it.lines) ? it.lines : []).map(Number).filter(function (n) { return n > 0 && n < 400; }).slice(0, 8);
        const ev = evByNo[no] || [];
        if (!ev.length) return { no: no, code: code, lines: lines, evidenceOk: null, wide: false, evidence: [] };
        const hit = lines.length > 0 && ev.length > 0 && lines.some(function (l) { return ev.some(function (e) { return Math.abs(e - l) <= 1; }); });
        const wide = lines.length > Math.max(4, ev.length + 3);
        return { no: no, code: code, lines: lines, evidenceOk: hit && !wide, wide: wide, evidence: ev };
      });
      const missing = corrections.filter(function (c) { return !c.code || (c.evidenceOk !== null && !c.lines.length); }).map(function (c) { return c.no; });
      if (missing.length && !b.force) return res.status(400).json({ error: missing.join(", ") + "번 문항의 오류 코드와 근거 줄을 넣어 주세요", missing: missing });
      let wr = null;
      if (b.wrongRule && wrong.indexOf(Number(b.wrongRule.no)) >= 0) {
        wr = { no: Number(b.wrongRule.no), judge: clean(b.wrongRule.judge, 200), evidence: clean(b.wrongRule.evidence, 200), rule: clean(b.wrongRule.rule, 200) };
        wr.text = [wr.judge, wr.evidence, wr.rule].join(" → ");
      }
      await ref.update({ corrections: corrections, wrongRule: wr, status: "corrected",
        "graded.evidence": { correct: corrections.filter(function (c) { return c.evidenceOk; }).length, total: corrections.filter(function (c) { return c.evidenceOk !== null; }).length },
        correctedAt: admin.firestore.FieldValue.serverTimestamp() });
      const nd = await ref.get();
      return res.json({ sub: studentView(nd.id, nd.data()) });
    }

    /* ---------- 학생: 구조 정리 · 핵심 오답 (책 NOTE 쪽) — 채점 뒤에 따로 저장 ---------- */
    if (act === "note") {
      const ref = db.collection("dfSubs").doc(String(b.id || ""));
      const sd = await ref.get();
      if (!sd.exists) return res.status(404).json({ error: "제출 기록을 찾을 수 없어요" });
      const sub = sd.data();
      if (sub.uid !== me.uid && !isStaff(me)) return res.status(403).json({ error: "권한이 없어요" });
      const patch = {};
      if (b.structure && b.structure.pid) {
        const task = await loadTask(db, cfg, sub.uid, { kind: "day", grade: sub.grade, week: sub.week, dIdx: sub.dIdx }, null);
        const sp = task.passages.filter(function (p) { return p.pid === b.structure.pid; })[0];
        if (!sp) return res.status(400).json({ error: "구조 정리 지문을 찾을 수 없어요" });
        const roles = {}, rr = {}, sums = {}; let rc = 0, rt = 0;
        Object.keys(sp.roles || {}).forEach(function (k) {
          const v = b.structure.roles && b.structure.roles[k];
          const pick = ROLES.indexOf(v) >= 0 ? v : null; roles[k] = pick; rt++;
          const ok = !!pick && (sp.roles[k] || []).indexOf(pick) >= 0; if (ok) rc++;
          rr[k] = { pick: pick, ok: ok, accept: sp.roles[k] || [] };
          const sm = b.structure.summaries && b.structure.summaries[k]; if (sm) sums[k] = clean(sm, 120);
        });
        patch.structure = { pid: sp.pid, roles: roles, summaries: sums, topic: clean(b.structure.topic, 60), correct: rc, total: rt, detail: rr };
        patch["graded.roles"] = { correct: rc, total: rt };
      }
      if (b.wrongRule && b.wrongRule.no) {
        const wrong = (sub.mcq || []).filter(function (m) { return !m.correct; }).map(function (m) { return m.no; });
        if (wrong.indexOf(Number(b.wrongRule.no)) >= 0) {
          const wr = { no: Number(b.wrongRule.no), judge: clean(b.wrongRule.judge, 200), evidence: clean(b.wrongRule.evidence, 200), rule: clean(b.wrongRule.rule, 200) };
          wr.text = [wr.judge, wr.evidence, wr.rule].join(" → ");
          patch.wrongRule = wr;
        }
      }
      if (!Object.keys(patch).length) return res.status(400).json({ error: "저장할 내용이 없어요" });
      patch.noteAt = admin.firestore.FieldValue.serverTimestamp();
      await ref.update(patch);
      const nd = await ref.get();
      return res.json({ sub: studentView(nd.id, nd.data()) });
    }

    /* ---------- 학생: 토요일 규칙 점검 · 일요일 다음 주 고칠 규칙 ---------- */
    if (act === "weekly") {
      const uid = me.uid; const week = wk(b.week || cw0.week);
      const ref = db.collection("dfWeekly").doc(uid + "_" + week);
      const patch = { uid: uid, week: week, branch: me.branch || "", grade: dfGradeOf(me, today), updatedAt: admin.firestore.FieldValue.serverTimestamp() };
      if ("ruleCheck" in b) patch.ruleCheck = ["all", "half", "few"].indexOf(b.ruleCheck) >= 0 ? b.ruleCheck : null;
      if ("learned" in b) patch.learned = clean(b.learned, 300);
      if ("nextRule" in b) patch.nextRule = clean(b.nextRule, 160);
      if ("reviews" in b && Array.isArray(b.reviews)) patch.reviews = b.reviews.slice(0, 8).map(function (x) { return { key: clean(x.key, 80), label: clean(x.label, 80), purpose: ["구조", "전이", "재노출"].indexOf(x.purpose) >= 0 ? x.purpose : null, lines: clean(x.lines, 40), result: ["o", "t", "x"].indexOf(x.result) >= 0 ? x.result : null, memo: clean(x.memo, 80) }; });
      await ref.set(patch, { merge: true });
      return res.json({ ok: true, weekly: (await ref.get()).data() });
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
      const wkd = await db.collection("dfWeekly").doc(uid + "_" + week).get();
      return res.json({ grade: grade, week: week, name: u.name || "", weekly: wkd.exists ? { nextRule: wkd.data().nextRule || "", ruleCheck: wkd.data().ruleCheck || null, learned: wkd.data().learned || "" } : null,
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
        .filter(function (x) { return branchOk(x) && x.suspended !== true && x.graduated !== true; })
        .map(function (x) { return { uid: x.uid, name: x.name || "", grade: x.grade || "", branch: x.branch || "", dfGrade: dfGradeOf(x, today), dfGradeSet: GRADES.indexOf(x.dfGrade) >= 0, dfOff: x.dfOff === true, dfTeacher: x.dfTeacher || null, dfKice: x.dfKice || null, school: x.school || "",
          dfLevel: x.dfLevel || null, dfShift: ownStartOf(x) ? 0 : shiftOf(x), dfStart: ownStartOf(x), ownStart: ucfg(x, cfg).start, pweek: (function (P) { return { week: P.week, dIdx: P.dIdx, before: !!P.before, onBreak: !!P.onBreak, returnWeek: !!P.returnWeek }; })(persona(x, cfg, today)) }; });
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
        // 영단어 배치 테스트(레벨 Test) 문항 정보: 단어·뜻·레벨·교재 DAY·문맥 여부 (교사·서버 전용)
        if (k && Array.isArray(k.vocabLevel) && k.vocabLevel.length >= 10 && k.vocabLevel.length <= 200) {
          const items = k.vocabLevel.map(function (q) { return { n: Number(q.n), lv: Number(q.lv), w: clean(q.w, 40), m: clean(q.m, 40), ctx: !!q.ctx, day: Number(q.day) || null }; }).filter(function (q) { return q.n >= 1 && q.lv >= 1 && q.lv <= 4 && q.w; });
          await db.collection("dfAssessKeys").doc("vocabLevel").set({ items: items, title: clean(k.title || "멘토즈 영단어 레벨 Test", 60), pass: Number(k.pass) || 12, _hash: hash, _uploadedBy: me.uid, _uploadedAt: admin.firestore.FieldValue.serverTimestamp() });
          done.push({ id: "영단어 레벨 Test " + items.length + "문항", passages: 1, changed: true, regraded: 0 });
          continue;
        }
        // 입학 진단 결과지용 해설 데이터 (교사·서버 전용)
        if (k && k.meta && typeof k.meta === "object" && Object.keys(k.meta).every(function (n) { return /^입학진단_고[123]_\d회$/.test(n); })) {
          await db.collection("dfAssessKeys").doc("meta").set({ sets: k.meta, _hash: hash, _uploadedBy: me.uid, _uploadedAt: admin.firestore.FieldValue.serverTimestamp() });
          done.push({ id: "입학 진단 해설 " + Object.keys(k.meta).length + "종", passages: Object.keys(k.meta).length, changed: true, regraded: 0 });
          continue;
        }
        // 성과평가·입학 진단 세트 정답
        if (k && k.sets && typeof k.sets === "object" && Object.keys(k.sets).some(function (n) { return /성과평가|입학진단/.test(n); })) {
          const prev = await db.collection("dfAssessKeys").doc("main").get();
          await db.collection("dfAssessKeys").doc("main").set({ sets: k.sets, _hash: hash, _uploadedBy: me.uid, _uploadedAt: admin.firestore.FieldValue.serverTimestamp() });
          let rg = 0;
          if (prev.exists && prev.data()._hash !== hash) rg = await regrade(db, function (x) { return x.kind === "as" && x.status !== "started"; }, function (x) { return setToPassages(k.sets[x.setName]); }, me.uid);
          done.push({ id: "평가 세트 " + Object.keys(k.sets).length + "종", passages: Object.keys(k.sets).length, changed: !!rg, regraded: rg });
          continue;
        }
        // 평가원 핵심 기출집
        if (k && k.book && Array.isArray(k.items) && k.items.length && k.items[0].k) {
          const id = (k.grade || "고3") + "_권" + ((String(k.book).match(/권\s*(\d+)/) || [0, 1])[1]);
          const prev = await db.collection("dfKiceKeys").doc(id).get();
          await db.collection("dfKiceKeys").doc(id).set({ title: k.book, version: k.version || null, grade: k.grade || "고3", items: k.items, _hash: hash, _uploadedBy: me.uid, _uploadedAt: admin.firestore.FieldValue.serverTimestamp() });
          let rg = 0;
          if (prev.exists && prev.data()._hash !== hash) rg = await regrade(db, function (x) { return x.kind === "kc" && x.book === id; }, function (x) { const it = k.items.filter(function (i2) { return i2.k === x.local; })[0]; return it ? [{ questions: it.orig.map(function (o, i) { return { day_no: o, answer: it.answers[i] }; }) }] : null; }, me.uid);
          done.push({ id: k.book + (k.version ? " " + k.version : ""), passages: k.items.length, changed: !!rg, regraded: rg });
          continue;
        }
        // 보강북 앱정답키 (BG-S1-고1-R1-01 형식의 사전)
        const bgIds = k && typeof k === "object" && !k.format ? Object.keys(k).filter(function (x) { return /^BG-S\d-고[123]-/.test(x); }) : [];
        if (bgIds.length) {
          const first = k[bgIds[0]]; const m = bgIds[0].match(/^BG-(S\d)-(고[123])-/);
          const items = {}; bgIds.forEach(function (id) { const it = k[id]; items[it.local] = it; });
          const prevBg = await db.collection("dfBgKeys").doc(m[2] + "_" + m[1]).get();
          let rgb = 0;
          if (prevBg.exists && prevBg.data()._hash !== hash) rgb = await regrade(db, function (x) { return x.kind === "bg" && x.grade === m[2] && (x.season || "S1") === m[1]; }, function (x) { const it = items[x.local]; return it ? [bgPassage(it)] : null; }, me.uid);
          await db.collection("dfBgKeys").doc(m[2] + "_" + m[1]).set({ grade: m[2], season: m[1], items: items, _hash: hash, _uploadedBy: me.uid, _uploadedAt: admin.firestore.FieldValue.serverTimestamp() });
          done.push({ id: "보강북 " + m[2] + " " + m[1], passages: bgIds.length, changed: !!rgb, regraded: rgb, grade: first.grade });
          continue;
        }
        if (!k || k.format !== "df-keys-v1" || GRADES.indexOf(k.grade) < 0 || !/^W\d\d$/.test(k.week || "")) throw { code: 400, msg: "df-keys-v1 본책 키나 보강북 앱정답키 파일이 아니에요" };
        const id = k.grade + "_" + k.week;
        const prev = await db.collection("dfKeys").doc(id).get();
        await db.collection("dfKeys").doc(id).set(Object.assign({}, k, { _hash: hash, _uploadedBy: me.uid, _uploadedAt: admin.firestore.FieldValue.serverTimestamp(), _prevHash: prev.exists ? (prev.data()._hash || null) : null }));
        await db.collection("dfBooks").doc(id).set(Object.assign(bookFromKeys(k), { hash: hash, updatedAt: admin.firestore.FieldValue.serverTimestamp() }));
        let rgd = 0;
        if (prev.exists && prev.data()._hash !== hash) {
          // 정오표: 정답이 바뀐 문항은 이미 제출한 학생 모두 자동 재채점 (지난 버전 기록 보관)
          await db.collection("dfKeyLog").add({ id: id, from: prev.data()._hash || null, to: hash, by: me.uid, byName: me.name || "", at: admin.firestore.FieldValue.serverTimestamp() });
          rgd = await regrade(db, function (x) { return (x.kind === "day" || x.kind === "rv") && x.grade === k.grade && x.week === k.week; }, function (x) {
            if (x.kind === "rv") { const pid = x.mcq && x.mcq[0] ? x.mcq[0].pid : null; return (k.passages || []).filter(function (p2) { return p2.pid === pid; }); }
            return (k.passages || []).filter(function (p2) { return p2.day === x.day; });
          }, me.uid);
        }
        done.push({ id: id, passages: (k.passages || []).length, changed: prev.exists && prev.data()._hash !== hash, regraded: rgd });
      }
      return res.json({ ok: true, done: done });
    }

    if (act === "keysList") {
      const s = await db.collection("dfBooks").get();
      const bg = await db.collection("dfBgKeys").get();
      return res.json({ books: s.docs.map(function (d) { const x = d.data(); return { id: d.id, grade: x.grade, week: x.week, hash: x.hash, updatedAt: ms(x.updatedAt) || 0 }; }),
        bg: bg.docs.map(function (d) { const x = d.data(); return { id: d.id, grade: x.grade, season: x.season, count: Object.keys(x.items || {}).length }; }),
        kice: (await db.collection("dfKiceKeys").get()).docs.map(function (d) { return { id: d.id, title: d.data().title, count: (d.data().items || []).length }; }),
        sets: (function (x) { return x.exists ? Object.keys(x.data().sets || {}) : []; })(await db.collection("dfAssessKeys").doc("main").get()) });
    }

    /* 진도 한눈에(선생님·마스터): 학생마다 지금 몇 주차 무슨 요일인지, 이번 주 제출, 밀린 요일(최근 4주), 마지막 제출 */
    if (act === "progress") {
      const raw = await db.collection("users").where("role", "==", "student").get();
      const stu = [];
      raw.docs.forEach(function (d) {
        const u = Object.assign({ uid: d.id }, d.data());
        if (!branchOk(u) || u.suspended === true || u.graduated === true || u.testAccount === true || u.dfOff === true) return;
        const g = dfGradeOf(u, today); if (!g) return;
        stu.push({ u: u, g: g, P: persona(u, cfg, today) });
      });
      const needW = {};
      stu.forEach(function (x) { for (let w = Math.max(1, x.P.week - 3); w <= x.P.week; w++) needW[wk(w)] = 1; });
      const wl = Object.keys(needW), subs = {}, books = {};
      for (let i = 0; i < wl.length; i += 10) {
        const q = await db.collection("dfSubs").where("week", "in", wl.slice(i, i + 10)).get();
        q.docs.forEach(function (d) { const x = d.data(); if ((x.kind || "day") !== "day") return; const k = x.uid + "|" + x.grade + "|" + x.week;
          (subs[k] = subs[k] || {})[x.day] = { st: x.status, sc: x.score, t: x.total, late: !!x.late, at: ms(x.submittedAt) }; });
      }
      for (const g of GRADES) for (const w of wl) { const b2 = await db.collection("dfBooks").doc(g + "_" + w).get(); books[g + "_" + w] = b2.exists ? b2.data().days || {} : null; }
      // 승인된 결석(여행·아파서 등) 날은 '결석'으로 — 밀린 요일에서 뺌
      const absBy = {};
      try { const ar = await db.collection("outingRequests").where("kind", "==", "absent").get();
        ar.docs.forEach(function (d) { const o = d.data(); if (o.status !== "approved" || !o.startDate) return; (absBy[o.studentUid] = absBy[o.studentUid] || []).push([o.startDate, o.endDate || o.startDate]); }); } catch (e) { }
      const lastBy = {};
      Object.keys(subs).forEach(function (k) { const uid = k.split("|")[0]; Object.keys(subs[k]).forEach(function (d) { const a2 = subs[k][d].at || 0; if (a2 > (lastBy[uid] || 0)) lastBy[uid] = a2; }); });
      const rows = stu.map(function (x) {
        const u = x.u, P = x.P, c = ucfg(u, cfg), bw = P.bw;
        const ca = u.createdAt, joinDay = ca && ca.toDate ? kstDateStr(new Date(ca.toDate().getTime() + 9 * 3600000)) : (typeof ca === "number" ? kstDateStr(new Date(ca + 9 * 3600000)) : null);
        const joinSet = typeof u.dfJoin === "string" && /^\d{4}-\d\d-\d\d$/.test(u.dfJoin) ? u.dfJoin : null;
        let firstW = 99; Object.keys(subs).forEach(function (k) { const p = k.split("|"); if (p[0] === u.uid && p[1] === x.g) firstW = Math.min(firstW, wn(p[2])); });
        const week = [], missed = [];
        for (let w = Math.max(1, P.week - 3); w <= P.week; w++) {
          const W2 = wk(w), bk = books[x.g + "_" + W2], sd = subs[u.uid + "|" + x.g + "|" + W2] || {};
          DAYS.forEach(function (d, i) {
            const dt = pDate(c, bw, W2, i), s2 = sd[d];
            let k = s2 ? (s2.st === "corrected" ? "ok" : "sub") : "";
            if (!s2) {
              if (P.before || !bk || !bk[d]) k = "nobook";
              else if (dt > today) k = "future";
              else if ((joinDay && dt < joinDay && !joinSet) || (joinSet && dt < joinSet) || (!joinSet && w < firstW && w < P.week)) k = "pre";
              else if ((absBy[u.uid] || []).some(function (r) { return r[0] <= dt && dt <= r[1]; })) k = "abs";
              else if (dt === today) k = "today";
              else { k = "miss"; missed.push({ week: w, day: d, date: dt }); }
            }
            if (w === P.week) week.push({ day: d, date: dt, k: k, sc: s2 ? s2.sc : null, t: s2 ? s2.t : null, late: s2 ? s2.late : false });
          });
        }
        const todayDay = P.before || P.onBreak || P.dIdx > 5 ? null : DAYS[P.dIdx];
        return { uid: u.uid, name: u.name || "", grade: x.g, schoolGrade: u.grade || "", start: c.start, own: !!ownStartOf(u) || !!shiftOf(u),
          week: P.week, dIdx: P.dIdx, before: !!P.before, onBreak: !!P.onBreak, todayDay: todayDay,
          todayK: todayDay ? (week[P.dIdx] || {}).k : null, days: week, missed: missed, last: lastBy[u.uid] || null };
      });
      rows.sort(function (a, b) { return b.missed.length - a.missed.length || GRADES.indexOf(a.grade) - GRADES.indexOf(b.grade) || a.name.localeCompare(b.name); });
      return res.json({ today: today, rows: rows });
    }

    if (act === "status") {
      const week = wk(b.week || cw0.week);
      // 학년 정보가 없는 학생도 내려보내 선생님 화면에서 학년을 고를 수 있게 (그대로면 학생 홈에 Daily Finale가 안 뜸)
      const students = (await studentsOf()).filter(function (x) { return x.dfGrade || x.dfOff || !/^중학교 [12]|^초등/.test(x.grade || ""); });
      const subs = await db.collection("dfSubs").where("week", "==", week).get();
      const by = {};
      subs.docs.forEach(function (d) { const x = d.data(); if (!branchOk(x) || (x.kind || "day") !== "day") return; (by[x.uid] = by[x.uid] || {})[x.day] = {
        id: d.id, status: x.status, score: x.score, total: x.total, late: !!x.late, grade: x.grade,
        evidence: x.graded && x.graded.evidence ? x.graded.evidence : null, roles: x.graded && x.graded.roles ? x.graded.roles : null,
        time: Object.keys(x.times || {}).reduce(function (s, k) { return s + x.times[k]; }, 0),
        unknown: (x.mcq || []).filter(function (m) { return m.unknown; }).length,
        codes: (x.corrections || []).map(function (c) { return c.code; }).filter(Boolean),
        core: x.results && x.results.core_line ? x.results.core_line : null, at: ms(x.submittedAt) || 0 }; });
      // 날짜 기준 칸(제출 현황 표용): 학생마다 그 날짜가 자기 몇 주차 무슨 요일인지(개인 시작일·일정 미루기·내신 휴식 반영)로 제출을 찾음
      const byDate = {};
      try {
        const dates = DAYS.map(function (d, i) { return dayDate(cfg.start, week, i); });
        const raw = await db.collection("users").where("role", "==", "student").get();
        const need = {}, pos = {};
        raw.docs.forEach(function (d) {
          const u = Object.assign({ uid: d.id }, d.data()); if (!branchOk(u) || u.suspended === true || u.graduated === true) return;
          const g = dfGradeOf(u, today); if (!g) return;
          pos[u.uid] = { g: g, at: dates.map(function (dt) { const P = persona(u, cfg, dt); if (P.before) return { pre: true }; if (P.onBreak || P.dIdx > 5) return { off: true }; const W2 = wk(P.week); need[W2] = 1; return { w: W2, day: DAYS[P.dIdx] }; }) };
        });
        const subsBy = {};
        for (const W2 of Object.keys(need)) {
          const q = W2 === week ? subs : await db.collection("dfSubs").where("week", "==", W2).get();
          q.docs.forEach(function (d) { const x = d.data(); if ((x.kind || "day") !== "day") return; subsBy[x.uid + "|" + x.grade + "|" + x.week + "|" + x.day] = { id: d.id, status: x.status, score: x.score, total: x.total, late: !!x.late, grade: x.grade, week: x.week, day: x.day }; });
        }
        Object.keys(pos).forEach(function (uid) {
          const o = byDate[uid] = {};
          pos[uid].at.forEach(function (a, i) { if (a.pre) o[dates[i]] = { pre: true }; else if (a.off) o[dates[i]] = { brk: true }; else { const x = subsBy[uid + "|" + pos[uid].g + "|" + a.w + "|" + a.day]; if (x) o[dates[i]] = x; } });
        });
      } catch (e) { console.error("byDate", e); }
      // 지금 Daily Finale 평가를 보고 있는 학생 (선생님 홈 '공부 중'에 '평가 응시 중'으로)
      const testing = {};
      try { const ts = await db.collection("dfSubs").where("status", "==", "started").get();
        ts.docs.forEach(function (d) { const x = d.data(); if (x.kind !== "as" || !branchOk(x)) return; if (!(x.deadline > Date.now())) return; testing[x.uid] = { deadline: x.deadline, label: "Daily Finale 평가" }; }); } catch (e) { }
      return res.json({ testing: testing, week: week, start: cfg.start, today: today, exams: cfg.exams, curWeek: cw0.week, curDIdx: cw0.dIdx, byDate: byDate, days: DAYS.map(function (d, i) { return { day: d, date: dayDate(cfg.start, week, i) }; }), students: students, staff: await staffOf(), subs: by });
    }

    if (act === "subDetail") {
      const sd = await db.collection("dfSubs").doc(String(b.id || "")).get();
      if (!sd.exists || !branchOk(sd.data())) return res.status(404).json({ error: "기록이 없어요" });
      const x = sd.data();
      return res.json({ sub: Object.assign({ id: sd.id }, x, { submittedAt: ms(x.submittedAt), correctedAt: ms(x.correctedAt) }) });
    }

    /* 제출 취소(선생님): 다른 주차·요일 칸에 잘못 낸 제출을 지움 — 지운 기록은 dfSubsTrash에 그대로 보관 */
    if (act === "unsubmit") {
      const ref = db.collection("dfSubs").doc(String(b.id || ""));
      const sd = await ref.get();
      if (!sd.exists || !branchOk(sd.data())) return res.status(404).json({ error: "기록이 없어요" });
      const x = sd.data();
      await db.collection("dfSubsTrash").doc(sd.id).set(Object.assign({}, x, { _trashedAt: admin.firestore.FieldValue.serverTimestamp(), _trashedBy: me.uid, _trashedByName: me.name || "", _reason: String(b.reason || "").slice(0, 80) || "선생님 제출 취소" }));
      await ref.delete();
      return res.json({ ok: true, name: x.name || "", week: x.week || null, day: x.day || null });
    }

    /* 학생 한 명의 Daily Finale 제출 전체 (본책·지정 복습·보강북·핵심 기출집·평가) + 주간 리뷰 */
    if (act === "studentSubs") {
      const uid = String(b.uid || "");
      const ud = await db.collection("users").doc(uid).get();
      if (!ud.exists || !branchOk(ud.data())) return res.status(404).json({ error: "학생을 찾을 수 없어요" });
      const u = Object.assign({ uid: uid }, ud.data());
      const subs = await subsOf(db, uid);
      const wk2 = await db.collection("dfWeekly").where("uid", "==", uid).get();
      const P = persona(u, cfg, today);
      return res.json({ name: u.name || "", grade: dfGradeOf(u, today), shift: ownStartOf(u) ? 0 : shiftOf(u), ownStart: ownStartOf(u), start: ucfg(u, cfg).start, week: P.week, dIdx: P.dIdx, onBreak: !!P.onBreak,
        subs: subs.map(function (x) { return { id: x.id, kind: x.kind || "day", grade: x.grade || null, week: x.week || null, day: x.day || null, dIdx: x.dIdx != null ? x.dIdx : null, local: x.local || null, book: x.book || null, season: x.season || null,
          status: x.status, score: x.score, total: x.total, late: !!x.late, proxy: !!x.proxy, date: x.date || null, at: ms(x.submittedAt) || 0, codes: (x.corrections || []).map(function (c) { return c.code; }).filter(Boolean), core: x.results && x.results.core_line ? x.results.core_line : null }; })
          .sort(function (a, c) { return c.at - a.at; }),
        weekly: wk2.docs.map(function (d) { const x = d.data(); return { week: x.week, learned: x.learned || "", nextRule: x.nextRule || "", ruleCheck: x.ruleCheck || null }; }).sort(function (a, c) { return a.week < c.week ? 1 : -1; }) });
    }

    if (act === "setGrade") {
      const ref = db.collection("users").doc(String(b.uid || ""));
      const u = await ref.get(); if (!u.exists || !branchOk(u.data())) return res.status(404).json({ error: "학생을 찾을 수 없어요" });
      if ("dfKice" in b) { await ref.update({ dfKice: b.dfKice ? clean(b.dfKice, 30) : admin.firestore.FieldValue.delete() }); return res.json({ ok: true }); }
      if ("dfStart" in b) {
        const v = b.dfStart ? String(b.dfStart) : "";
        if (v && !/^\d{4}-\d\d-\d\d$/.test(v)) return res.status(400).json({ error: "날짜를 골라 주세요" });
        if (v) { const gap = daysBetween(cfg.start, v); if (gap < -60 || gap > 365) return res.status(400).json({ error: "전체 시작일 앞뒤 1년 안에서 골라 주세요" }); }
        await ref.update(v ? { dfStart: v, dfShift: admin.firestore.FieldValue.delete() } : { dfStart: admin.firestore.FieldValue.delete(), dfShift: admin.firestore.FieldValue.delete() });
        return res.json({ ok: true, dfStart: v || null });
      }
      if ("dfShift" in b) {
        const n = Math.round(Number(b.dfShift) || 0);
        if (n < 0 || n > 120) return res.status(400).json({ error: "0~120일 사이로 정해 주세요" });
        await ref.update({ dfShift: n ? n : admin.firestore.FieldValue.delete() });
        return res.json({ ok: true, dfShift: n });
      }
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
      const out = students.filter(function (s) { return !s.pweek.onBreak; }).map(function (s) {
        const mine = byU[s.uid] || [];
        const cur = mine.filter(function (x) { return x.week === week; });
        const prev2 = mine.filter(function (x) { const n = wn(x.week); return n < wnum && n >= wnum - 2; });
        const fr = mine.filter(function (x) { return x.dIdx === 4 && wn(x.week) <= wnum; });
        const pc = s.pweek.week > wnum ? 6 : s.pweek.week === wnum ? Math.max(0, s.pweek.dIdx) : 0;
        const c = buildChecks(cur, prev2, fr, today, pc, cfg.start, week);
        if (s.pweek.returnWeek) c.items.push({ k: "return", p: 9, level: "일반", title: "복귀 주", detail: "내신 휴식 뒤 첫 주 · 새 지문 약 70%로 줄이고 복습 비중을 높여요", draft: "시험 수고했어요! 이번 주는 복귀 주라 새 지문을 조금 줄이고 복습 위주로 가요." });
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

    /* ---------- 평가(성과평가·입학 진단) ---------- */
    if (act === "asCreate") {
      const keys = await db.collection("dfAssessKeys").doc("main").get();
      const sets = keys.exists ? keys.data().sets || {} : {};
      if (!sets[b.setA]) return res.status(400).json({ error: "평가 세트 정답이 아직 등록되지 않았어요 (" + (b.setA || "") + ")" });
      const grade = GRADES.indexOf(b.grade) >= 0 ? b.grade : null; if (!grade) return res.status(400).json({ error: "학년을 골라 주세요" });
      const start = Number(b.start), end = Number(b.end);
      if (!(start > 0 && end > start)) return res.status(400).json({ error: "응시 기간을 확인해 주세요" });
      // 직접 고른 학생: Daily Finale 학년이 비어 있으면 이 평가 학년으로 등록(본교재는 다음 주 월요일부터), 다른 학년으로 정해진 학생은 막음
      const pick = Array.isArray(b.uids) ? b.uids.slice(0, 200).map(String) : [];
      const fresh = [], clash = [];
      for (const u of pick) {
        const ud = await db.collection("users").doc(u).get(); if (!ud.exists) continue;
        const x = ud.data(); if (!branchOk(x) || x.role !== "student") return res.status(403).json({ error: "다른 지점 학생은 고를 수 없어요" });
        if (GRADES.indexOf(x.dfGrade) >= 0) { if (x.dfGrade !== grade) clash.push((x.name || "학생") + "(" + x.dfGrade + ")"); }
        else fresh.push({ ref: ud.ref, x: x });
      }
      if (clash.length) return res.status(400).json({ error: clash.join(", ") + "은(는) Daily Finale 학년이 달라요. 학생 관리에서 학년을 바꾼 뒤 다시 열어 주세요" });
      const nm = (function () { const d = new Date(Date.now() + 9 * 3600000); const dow = d.getUTCDay(); d.setUTCDate(d.getUTCDate() + ((8 - dow) % 7 || 7)); return d.toISOString().slice(0, 10); })();
      for (const f of fresh) { const upd = { dfGrade: grade }; if (!f.x.dfStart && !f.x.dfShift) upd.dfStart = nm; delete upd.dfOff; await f.ref.update(Object.assign(upd, f.x.dfOff === true ? { dfOff: false } : {})); }
      const ref = await db.collection("dfAssess").add({ name: clean(b.name, 60) || b.setA, type: /입학진단/.test(b.setA) ? "입학 진단" : "성과평가", grade: grade, setA: b.setA, setB: sets[b.setB] ? b.setB : null,
        minutes: Math.max(10, Math.min(120, Number(b.minutes) || 35)), start: start, end: end, uids: pick, branch: me.branch || "", published: false,
        by: me.uid, byName: me.name || "", at: admin.firestore.FieldValue.serverTimestamp() });
      return res.json({ ok: true, id: ref.id, registered: fresh.map(function (f) { return f.x.name || ""; }), startFrom: nm });
    }
    async function publishAssess(id, a) {
      const subs = await db.collection("dfSubs").where("assessId", "==", id).get();
      let n = 0;
      for (const d of subs.docs) {
        const x = d.data(); if (x.status === "started" || x.gradeId) continue;
        const rate = x.total ? x.score / x.total : 0;
        const level = asLevel(x.mcq || []).level; // 결과지와 같은 기준 (정답률 + 지문별 정답)
        const unk = (x.mcq || []).filter(function (m) { return m.unknown; }).map(function (m) { return m.no; });
        const wrong = (x.mcq || []).filter(function (m) { return !m.correct && !m.unknown; }).map(function (m) { return m.no; });
        const g = await db.collection("grades").add({ uid: x.uid, type: "mock", examName: "Daily Finale " + a.name, examDate: kstDateStr(new Date(ms(x.submittedAt) + 9 * 3600000 || Date.now())),
          scores: { df_read: { score: Math.round(rate * 1000) / 10, label: "독서 " + x.score + "/" + x.total, group: "국어", correct: x.score, total: x.total } },
          wrongBySubj: wrong.length ? { df_read: wrong.join(", ") } : {}, unknownBySubj: unk.length ? { df_read: unk.join(", ") } : {},
          examSource: "자동채점", source: "df_assess", dfAssessId: id, createdAt: admin.firestore.FieldValue.serverTimestamp() });
        await d.ref.update({ gradeId: g.id, level: level });
        if (a.type === "입학 진단") await db.collection("users").doc(x.uid).update({ dfLevel: level });
        n++;
      }
      await db.collection("dfAssess").doc(id).update({ published: true, publishedAt: admin.firestore.FieldValue.serverTimestamp() });
      return n;
    }
    if (act === "asList") {
      const q = await db.collection("dfAssess").get();
      const list = q.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); }).filter(branchOk).sort(function (x, y) { return y.start - x.start; });
      for (const a of list) if (!a.published && Date.now() > a.end) { await publishAssess(a.id, a); a.published = true; } // 응시 종료 → 결과 공개 · 성적 탭 저장
      const keys = await db.collection("dfAssessKeys").doc("main").get();
      const out = [];
      for (const a of list.slice(0, 30)) {
        const subs = await db.collection("dfSubs").where("assessId", "==", a.id).get();
        out.push({ id: a.id, name: a.name, type: a.type, grade: a.grade, setA: a.setA, setB: a.setB, minutes: a.minutes, start: a.start, end: a.end, published: !!a.published, uids: a.uids || [], byName: a.byName,
          subs: subs.docs.map(function (d) { const x = d.data(); return { uid: x.uid, name: x.name, status: x.status, expired: x.status === "started" && x.deadline && Date.now() > x.deadline, draftN: Array.isArray(x.draft) ? x.draft.length : 0, lateN: Array.isArray(x.lateDraft) ? x.lateDraft.length : 0, autoFrom: x.autoFrom || null, deadline: x.deadline || null, submittedAt: ms(x.submittedAt), score: x.score, total: x.total, setName: x.setName, swapped: !!x.swapped, level: x.level || null, proxy: !!x.proxy,
            time: x.startedAt && x.submittedAt ? Math.round((ms(x.submittedAt) - ms(x.startedAt)) / 60000) : null }; }) });
      }
      return res.json({ list: out, sets: keys.exists ? Object.keys(keys.data().sets || {}) : [], students: await studentsOf(), now: Date.now() });
    }
    if (act === "asPublish") {
      const ad = await db.collection("dfAssess").doc(String(b.id || "")).get(); if (!ad.exists || !branchOk(ad.data())) return res.status(404).json({ error: "평가를 찾을 수 없어요" });
      if (b.close) await ad.ref.update({ end: Math.min(ad.data().end, Date.now()) });
      return res.json({ ok: true, n: await publishAssess(ad.id, ad.data()) });
    }
    if (act === "vtReport") {
      // 영단어 레벨 Test 결과지: 시험 응시 기록 + 문항 정보
      const sd = await db.collection("examSessions").doc(String(b.sessionId || "")).get();
      if (!sd.exists) return res.status(404).json({ error: "응시 기록이 없어요" });
      const x = sd.data();
      if (me.role !== "master" && me.branch && x.branch && x.branch !== me.branch) return res.status(403).json({ error: "다른 지점 기록이에요" });
      const ed = await db.collection("exams").doc(String(x.examId || "")).get();
      const ud = await db.collection("users").doc(String(x.studentUid || "")).get(); const u = ud.exists ? ud.data() : {};
      const vm = await db.collection("dfAssessKeys").doc("vocabLevel").get();
      const r0 = (x.subjectResults || [])[0] || {};
      const pd = await db.collection("vtPlacement").doc(sd.id).get(); const pl = pd.exists ? pd.data() : null;
      return res.json({ name: u.name || "", school: u.school || "", grade: u.grade || "", title: ed.exists ? ed.data().title : "", status: x.status,
        start: pl && pl.start >= 1 && pl.start <= 4 ? pl.start : null, startBy: pl ? pl.byName || "" : "",
        submittedAt: r0.submittedAtMs || ms(x.updatedAt) || null,
        answers: (r0.answers || []).map(function (a) { return { no: Number(a.no), s: a.studentAnswer == null || a.studentAnswer === "" ? null : Number(a.studentAnswer), c: Number(a.correctAnswer), ok: !!a.isCorrect }; }),
        meta: vm.exists ? { items: vm.data().items || [], pass: vm.data().pass || 12 } : null });
    }
    if (act === "vtSetStart") {
      // 영단어 배치 테스트 시작 레벨을 선생님이 정함(0 = 시험 결과대로 자동)
      const sd = await db.collection("examSessions").doc(String(b.sessionId || "")).get();
      if (!sd.exists) return res.status(404).json({ error: "응시 기록이 없어요" });
      const x = sd.data();
      if (me.role !== "master" && me.branch && x.branch && x.branch !== me.branch) return res.status(403).json({ error: "다른 지점 기록이에요" });
      const ed = await db.collection("exams").doc(String(x.examId || "")).get();
      if (!ed.exists || !/영단어 레벨 Test/.test(ed.data().title || "")) return res.status(400).json({ error: "영단어 레벨 Test 기록이 아니에요" });
      const st = Number(b.start);
      if (!(st >= 0 && st <= 4 && Math.floor(st) === st)) return res.status(400).json({ error: "시작 레벨이 올바르지 않아요" });
      const ref = db.collection("vtPlacement").doc(sd.id);
      if (st === 0) await ref.delete();
      else await ref.set({ start: st, uid: String(x.studentUid || ""), branch: x.branch || me.branch || "", by: me.uid, byName: String(me.name || "").slice(0, 20), at: admin.firestore.FieldValue.serverTimestamp() });
      return res.json({ ok: true, start: st || null });
    }
    if (act === "asReport") {
      const ad = await db.collection("dfAssess").doc(String(b.id || "")).get(); if (!ad.exists || !branchOk(ad.data())) return res.status(404).json({ error: "평가를 찾을 수 없어요" });
      const sd = await db.collection("dfSubs").doc(String(b.uid || "") + "_as_" + ad.id).get();
      if (!sd.exists || !branchOk(sd.data())) return res.status(404).json({ error: "응시 기록이 없어요" });
      const x = sd.data(), a = ad.data();
      if (x.status === "started") return res.status(400).json({ error: "제출(또는 저장된 답으로 채점)한 뒤에 결과지를 만들 수 있어요" });
      const ud = await db.collection("users").doc(x.uid).get(); const u = ud.exists ? ud.data() : {};
      const mt = await db.collection("dfAssessKeys").doc("meta").get();
      const meta = mt.exists ? ((mt.data().sets || {})[x.setName] || null) : null;
      const lv = asLevel(x.mcq || []);
      return res.json({ name: x.name || u.name || "", school: u.school || "", schoolGrade: u.grade || "", grade: x.grade, setName: x.setName, assessName: a.name, type: a.type,
        submittedAt: ms(x.submittedAt), startedAt: ms(x.startedAt), minutes: a.minutes, level: lv.level, bad: lv.bad, autoFrom: x.autoFrom || null, proxy: !!x.proxy,
        mcq: (x.mcq || []).map(function (m) { return { no: m.no, pid: m.pid, choice: m.choice, unknown: !!m.unknown, answer: m.answer, correct: !!m.correct }; }), meta: meta });
    }
    if (act === "asResult") {
      const ad = await db.collection("dfAssess").doc(String(b.id || "")).get(); if (!ad.exists || !branchOk(ad.data())) return res.status(404).json({ error: "평가를 찾을 수 없어요" });
      const sd = await db.collection("dfSubs").doc(String(b.uid || "") + "_as_" + ad.id).get();
      if (!sd.exists || !branchOk(sd.data())) return res.status(404).json({ error: "응시 기록이 없어요" });
      const x = sd.data(), a = ad.data();
      const keys = await db.collection("dfAssessKeys").doc("main").get();
      const list = keys.exists ? ((keys.data().sets || {})[x.setName] || []) : [];
      const srcOf = {}; list.forEach(function (q) { srcOf[q.no] = { src: q.src_pid, orig: q.orig_no }; });
      // 제출 전(응시 중·시간 종료): 저장된 답을 보여 줌 (기본은 시간 안에 저장된 답, 없으면 마감 뒤 올라온 답)
      const pendUse = x.status === "started" ? (b.use === "late" && Array.isArray(x.lateDraft) ? "late" : Array.isArray(x.draft) ? "draft" : Array.isArray(x.lateDraft) ? "late" : null) : null;
      const pendSrc = pendUse === "late" ? x.lateDraft : pendUse === "draft" ? x.draft : null;
      return res.json({ name: x.name, assess: { name: a.name, type: a.type, grade: a.grade, minutes: a.minutes, published: !!a.published }, setName: x.setName, swapped: !!x.swapped, status: x.status,
        score: x.score, total: x.total, level: x.level || null, startedAt: ms(x.startedAt), submittedAt: ms(x.submittedAt), gradeId: x.gradeId || null,
        autoFrom: x.autoFrom || null, deadline: x.deadline || null,
        saved: x.status === "started" ? { draft: Array.isArray(x.draft) ? { n: x.draft.length, at: x.draftAt || null } : null, late: Array.isArray(x.lateDraft) ? { n: x.lateDraft.length, at: x.lateDraftAt || null } : null } : null,
        use: pendUse,
        mcq: x.status === "started"
          ? list.map(function (q) { const m = (pendSrc || []).filter(function (y) { return y.no === q.no; })[0] || {}; const ch = m.unknown ? null : (m.choice || null); return { no: q.no, choice: ch, answer: q.answer, correct: !!ch && ch === q.answer, unknown: !ch, src: q.src_pid || "", orig: q.orig_no || null, pending: true }; })
          : (x.mcq || []).map(function (m) { const sr = srcOf[m.no] || {}; return { no: m.no, choice: m.choice, answer: m.answer, correct: !!m.correct, unknown: !!m.unknown, src: sr.src || m.pid || "", orig: sr.orig || null }; }) });
    }
    if (act === "asDelete") {
      const ad = await db.collection("dfAssess").doc(String(b.id || "")).get(); if (!ad.exists || !branchOk(ad.data())) return res.status(404).json({ error: "평가를 찾을 수 없어요" });
      const subs = await db.collection("dfSubs").where("assessId", "==", ad.id).get();
      if (subs.docs.some(function (d) { return d.data().status !== "started"; })) return res.status(400).json({ error: "이미 제출한 학생이 있어 지울 수 없어요" });
      for (const d of subs.docs) await d.ref.delete();
      await ad.ref.delete();
      return res.json({ ok: true });
    }

    /* ---------- 학교 시험 일정 (내신 휴식) ---------- */
    if (act === "exams") {
      const school = clean(b.school, 40); if (!school) return res.status(400).json({ error: "학교 이름이 없어요" });
      const ranges = (Array.isArray(b.ranges) ? b.ranges : []).filter(function (r) { return /^\d{4}-\d\d-\d\d$/.test(r.from) && /^\d{4}-\d\d-\d\d$/.test(r.to) && r.to >= r.from; }).slice(0, 6)
        .map(function (r) { return { from: r.from, to: r.to, label: clean(r.label, 20) }; });
      const ex = Object.assign({}, cfg.exams); if (ranges.length) ex[school] = ranges; else delete ex[school];
      await db.collection("dfConfig").doc("main").set({ start: cfg.start }, { merge: true });
      await db.collection("dfConfig").doc("main").update({ exams: ex }); // 학교 목록 전체 교체
      return res.json({ ok: true, exams: ex });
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
          if (x.structure && x.structure.pid === pid) { sub.roles = x.structure.roles; if (x.structure.summaries) sub.para_summaries = x.structure.summaries; if (x.structure.topic) sub.topic = x.structure.topic; }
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

/* 상벌점 자동 판정(lib/pts.js)용: 그 학생이 날짜 ds에 풀어야 했던 본책 Day (없으면 null) */
const _bookSeen = {};
async function expectedDay(db, user, cfg, ds) {
  const grade = dfGradeOf(user, ds);
  if (!grade) return null;
  const P = persona(user, cfg, ds);
  if (P.before || P.onBreak || P.dIdx < 0 || P.dIdx > 5) return null;
  const W = wk(P.week), key = grade + "_" + W;
  if (!(key in _bookSeen)) _bookSeen[key] = (await db.collection("dfBooks").doc(key).get()).exists;
  if (!_bookSeen[key]) return null;
  return { grade: grade, week: W, day: DAYS[P.dIdx] };
}
module.exports._h = { getConfig, expectedDay, persona, dfGradeOf };
