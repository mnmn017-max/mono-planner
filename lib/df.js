/**
 * MONO PLANNER - Daily Finale 독서 (Vercel Serverless Function)
 * 정답·근거 줄·문단 역할 정답은 학생 기기로 내려보내지 않고, 이 함수가 서버에서 채점한다.
 * 저장 위치
 *   dfKeys/{grade}_{week}    권별 채점 키(df-keys-v1 원본) · 서버/교사 전용
 *   dfBooks/{grade}_{week}   권 구조(요일별 지문·문항 번호·문단 수) · 정답 없음
 *   dfSubs/{uid}_{grade}_{week}_{d}  학생 제출(1 Day = 1문서) · 교정·서술형 결과 포함
 *   dfConfig/main            시작일 등 운영 설정
 * POST body: { action, ... }  Authorization: Bearer <Firebase ID token>
 * 환경변수: FIREBASE_SERVICE_ACCOUNT (다른 API와 같음)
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
const GRADES = ["고1", "고2", "고3"];
const DEFAULT_START = "2026-12-14"; // W01 월요일

function kstNow() { return new Date(Date.now() + 9 * 3600 * 1000); }
function kstDateStr(d) { d = d || kstNow(); return d.toISOString().slice(0, 10); }
function addDays(ds, n) { const p = ds.split("-").map(Number); const d = new Date(Date.UTC(p[0], p[1] - 1, p[2])); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function daysBetween(a, b) { const pa = a.split("-").map(Number), pb = b.split("-").map(Number); return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000); }
function wk(n) { n = Number(String(n).replace(/^W/i, "")); return "W" + (n < 10 ? "0" : "") + n; }
function normTpl(s) { return String(s || "").replace(/\s+/g, "").replace(/[:：]/g, ":").replace(/↔|<->/g, "↔").replace(/←|<-/g, "←").replace(/→|->/g, "→"); }

/* 학년 판정: 이번 겨울(3월 학년 전환 전)에는 예비 학년으로 본다. 교사가 dfGrade를 정하면 그 값을 쓴다. */
function dfGradeOf(user, today) {
  if (user && user.dfOff === true) return null;
  if (user && GRADES.indexOf(user.dfGrade) >= 0) return user.dfGrade;
  const g = (user && user.grade) || "";
  // 3월 학년 전환 전(12~2월)에는 예비 학년: 중3→고1, 고1→고2, 고2·고3·N수→고3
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

function dayDate(start, week, dIdx) { return addDays(start, (Number(week) - 1) * 7 + dIdx); }
function currentWeekDay(start, today) {
  const diff = daysBetween(start, today);
  if (diff < 0) return { week: 1, dIdx: -1, before: true };
  return { week: Math.floor(diff / 7) + 1, dIdx: diff % 7 }; // dIdx 6 = 일요일(주간 리뷰)
}

/* 채점 키 → 학생에게 보내도 되는 권 구조 (정답·근거·역할 정답 제외) */
function bookFromKeys(k) {
  const days = {};
  (k.passages || []).forEach(function (p) {
    const d = p.day;
    if (!days[d]) days[d] = { passages: [] };
    days[d].passages.push({
      pid: p.pid, rcode: p.rcode || null,
      nos: (p.questions || []).map(function (q) { return q.day_no; }),
      paras: Object.keys(p.roles || {}).length
    });
  });
  Object.keys(days).forEach(function (d) {
    days[d].passages.sort(function (a, b) { return (a.nos[0] || 0) - (b.nos[0] || 0); });
    days[d].qcount = days[d].passages.reduce(function (s, p) { return s + p.nos.length; }, 0);
  });
  return { grade: k.grade, week: k.week, days: days };
}

function clean(s, max) { return String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max || 300); }

/* 제출 문서 → 학생에게 돌려줄 형태 (교정 전에는 근거 줄 정답을 숨김) */
function studentView(sub, key, dayKey) {
  if (!sub) return null;
  const out = {
    id: sub.id, status: sub.status, week: sub.week, day: sub.day, grade: sub.grade, date: sub.date,
    mcq: sub.mcq, score: sub.score, total: sub.total, late: !!sub.late,
    core: sub.core || [], structure: sub.structure || null, times: sub.times || {},
    submittedAt: sub.submittedAt ? sub.submittedAt.toMillis() : null,
    correctedAt: sub.correctedAt ? sub.correctedAt.toMillis() : null,
    corrections: sub.corrections || [], wrongRule: sub.wrongRule || null,
    graded: sub.graded || null, results: sub.results || null
  };
  if (sub.status !== "corrected" && out.graded) {
    out.graded = Object.assign({}, out.graded, { evidence: undefined, roles: out.graded.roles });
  }
  void key; void dayKey;
  return out;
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

    /* ---------- 학생: 홈 카드 ---------- */
    if (act === "home") {
      const grade = dfGradeOf(me, today);
      const cw = currentWeekDay(cfg.start, today);
      const out = { grade: grade, start: cfg.start, today: today, week: cw.week, dIdx: cw.dIdx, before: !!cw.before, days: [] };
      if (!grade || cw.before) return res.json(out);
      const bk = await db.collection("dfBooks").doc(grade + "_" + wk(cw.week)).get();
      out.hasBook = bk.exists;
      const book = bk.exists ? bk.data() : null;
      const subs = await db.collection("dfSubs").where("uid", "==", me.uid).where("week", "==", wk(cw.week)).get();
      const byDay = {};
      subs.docs.forEach(function (d) { const x = d.data(); if (x.grade === grade) byDay[x.day] = x; });
      out.days = DAYS.map(function (d, i) {
        const s = byDay[d]; const bd = book && book.days[d];
        return { day: d, dIdx: i, date: dayDate(cfg.start, cw.week, i), qcount: bd ? bd.qcount : 0, passages: bd ? bd.passages.length : 0,
          status: s ? s.status : "none", score: s ? s.score : null, total: s ? s.total : null };
      });
      return res.json(out);
    }

    /* ---------- 학생: Day 화면 열기 ---------- */
    if (act === "day") {
      const grade = GRADES.indexOf(b.grade) >= 0 ? b.grade : dfGradeOf(me, today);
      const week = wk(b.week), dIdx = Number(b.dIdx);
      if (!grade || !(dIdx >= 0 && dIdx <= 5)) return res.status(400).json({ error: "잘못된 주소예요" });
      const bk = await db.collection("dfBooks").doc(grade + "_" + week).get();
      if (!bk.exists) return res.json({ grade: grade, week: week, dIdx: dIdx, ready: false });
      const day = DAYS[dIdx];
      const date = dayDate(cfg.start, Number(week.slice(1)), dIdx);
      const subId = me.uid + "_" + grade + "_" + week + "_" + (dIdx + 1);
      const sd = await db.collection("dfSubs").doc(subId).get();
      const myGrade = dfGradeOf(me, today);
      return res.json({
        grade: grade, week: week, dIdx: dIdx, day: day, date: date, ready: true,
        future: date > today, myGrade: myGrade,
        book: bk.data().days[day] || null, roleSet: ROLES, templates: TEMPLATES, codes: CODES,
        sub: sd.exists ? studentView(Object.assign({ id: sd.id }, sd.data())) : null
      });
    }

    /* ---------- 학생: 답 제출 → 즉시 채점 ---------- */
    if (act === "submit") {
      if (me.role !== "student" && !isStaff(me)) return res.status(403).json({ error: "권한이 없어요" });
      const grade = GRADES.indexOf(b.grade) >= 0 ? b.grade : null;
      const week = wk(b.week), dIdx = Number(b.dIdx);
      if (!grade || !(dIdx >= 0 && dIdx <= 5)) return res.status(400).json({ error: "잘못된 요청이에요" });
      const day = DAYS[dIdx];
      const date = dayDate(cfg.start, Number(week.slice(1)), dIdx);
      if (date > today) return res.status(400).json({ error: date + "(" + day + ") 과제는 그날부터 제출할 수 있어요" });
      const kd = await db.collection("dfKeys").doc(grade + "_" + week).get();
      if (!kd.exists) return res.status(400).json({ error: "아직 이 권의 정답이 등록되지 않았어요. 선생님께 알려 주세요" });
      const key = kd.data();
      const ps = (key.passages || []).filter(function (p) { return p.day === day; });
      if (!ps.length) return res.status(400).json({ error: "이 요일에는 제출할 문항이 없어요" });
      const subId = me.uid + "_" + grade + "_" + week + "_" + (dIdx + 1);
      const ref = db.collection("dfSubs").doc(subId);
      const inMcq = Array.isArray(b.mcq) ? b.mcq : [];
      const ansByNo = {}; const pidByNo = {};
      ps.forEach(function (p) { (p.questions || []).forEach(function (q) { ansByNo[q.day_no] = q.answer; pidByNo[q.day_no] = p.pid; }); });
      const nos = Object.keys(ansByNo).map(Number).sort(function (a, c) { return a - c; });
      const mcq = nos.map(function (no) {
        const m = inMcq.filter(function (x) { return Number(x.no) === no; })[0] || {};
        const unknown = !!m.unknown;
        const choice = unknown ? null : (Number(m.choice) >= 1 && Number(m.choice) <= 5 ? Number(m.choice) : null);
        return { no: no, pid: pidByNo[no], choice: choice, unknown: unknown || choice == null, answer: ansByNo[no], correct: !unknown && choice === ansByNo[no] };
      });
      const score = mcq.filter(function (x) { return x.correct; }).length;
      // 핵심 한 줄: 양식 일치(즉시), 칸 내용은 서술형 채점으로
      const core = ps.map(function (p) {
        const c = (Array.isArray(b.core) ? b.core : []).filter(function (x) { return x && x.pid === p.pid; })[0] || {};
        const tpl = TEMPLATES.indexOf(c.template) >= 0 ? c.template : null;
        const ok = tpl ? (p.core_templates || []).some(function (t) { return normTpl(t) === normTpl(tpl); }) : false;
        return { pid: p.pid, template: tpl, text: clean(c.text, 200), templateOk: ok };
      });
      // 구조 정리: 고른 지문의 문단 역할
      let structure = null;
      if (b.structure && b.structure.pid) {
        const sp = ps.filter(function (p) { return p.pid === b.structure.pid; })[0];
        if (sp) {
          const roles = {}; const rr = {}; let rc = 0, rt = 0;
          Object.keys(sp.roles || {}).forEach(function (k) {
            const v = b.structure.roles && b.structure.roles[k];
            const pick = ROLES.indexOf(v) >= 0 ? v : null;
            roles[k] = pick; rt++;
            const ok = !!pick && (sp.roles[k] || []).indexOf(pick) >= 0; if (ok) rc++;
            rr[k] = { pick: pick, ok: ok, accept: sp.roles[k] || [] };
          });
          structure = { pid: sp.pid, roles: roles, correct: rc, total: rt, detail: rr };
        }
      }
      const times = {};
      if (b.times && typeof b.times === "object") Object.keys(b.times).forEach(function (k) { const v = Number(b.times[k]); if (v > 0 && v < 6 * 3600 * 1000) times[k] = Math.round(v); });
      const doc = {
        uid: me.uid, name: me.name || "", branch: me.branch || "", grade: grade, week: week, day: day, dIdx: dIdx, date: date,
        late: today > date, status: "submitted", mcq: mcq, score: score, total: mcq.length, core: core, structure: structure,
        times: times, keysHash: key._hash || null, clientSubId: clean(b.clientSubId, 60) || null,
        graded: { templates: core.map(function (c) { return { pid: c.pid, ok: c.templateOk }; }), roles: structure ? { correct: structure.correct, total: structure.total } : null },
        submittedAt: admin.firestore.FieldValue.serverTimestamp(), submittedBy: me.uid
      };
      let already = false;
      await db.runTransaction(async function (tx) {
        const cur = await tx.get(ref);
        if (cur.exists) { already = true; return; }
        tx.set(ref, doc);
        // 지문 노출 기록 (제출 기록에서 자동 생성)
        ps.forEach(function (p) {
          tx.set(db.collection("dfExposure").doc(me.uid + "_" + p.pid.replace(/[\/]/g, "-")), {
            uid: me.uid, pid: p.pid, grade: grade, week: week, day: day, purpose: "최초 학습", date: date,
            at: admin.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
        });
      });
      const sd = await ref.get();
      return res.json({ already: already, sub: studentView(Object.assign({ id: sd.id }, sd.data())) });
    }

    /* ---------- 학생: 교정(오류 코드·근거 줄·핵심 오답) ---------- */
    if (act === "correct") {
      const ref = db.collection("dfSubs").doc(String(b.id || ""));
      const sd = await ref.get();
      if (!sd.exists) return res.status(404).json({ error: "제출 기록을 찾을 수 없어요" });
      const sub = sd.data();
      if (sub.uid !== me.uid && !isStaff(me)) return res.status(403).json({ error: "권한이 없어요" });
      const kd = await db.collection("dfKeys").doc(sub.grade + "_" + sub.week).get();
      const key = kd.exists ? kd.data() : { passages: [] };
      const evByNo = {};
      (key.passages || []).filter(function (p) { return p.day === sub.day; }).forEach(function (p) { (p.questions || []).forEach(function (q) { evByNo[q.day_no] = q.evidence_lines || []; }); });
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
      await ref.update({
        corrections: corrections, wrongRule: wr, status: "corrected",
        "graded.evidence": { correct: corrections.filter(function (c) { return c.evidenceOk; }).length, total: corrections.length },
        correctedAt: admin.firestore.FieldValue.serverTimestamp()
      });
      const nd = await ref.get();
      return res.json({ sub: studentView(Object.assign({ id: nd.id }, nd.data())) });
    }

    /* ======================= 교사 · 마스터 ======================= */
    if (!isStaff(me)) return res.status(403).json({ error: "선생님만 쓸 수 있어요" });
    const isMaster = me.role === "master";
    const branchOk = function (x) { return isMaster || !me.branch || !x.branch || x.branch === me.branch; };

    if (act === "uploadKeys") {
      const files = Array.isArray(b.files) ? b.files : [b.keys];
      const done = [];
      for (const k of files) {
        if (!k || k.format !== "df-keys-v1" || GRADES.indexOf(k.grade) < 0 || !/^W\d\d$/.test(k.week || "")) throw { code: 400, msg: "df-keys-v1 형식의 키 파일이 아니에요" };
        const id = k.grade + "_" + k.week;
        const raw = JSON.stringify(k);
        let h = 0; for (let i = 0; i < raw.length; i++) { h = ((h << 5) - h + raw.charCodeAt(i)) | 0; }
        const hash = (h >>> 0).toString(16);
        const prev = await db.collection("dfKeys").doc(id).get();
        await db.collection("dfKeys").doc(id).set(Object.assign({}, k, { _hash: hash, _uploadedBy: me.uid, _uploadedAt: admin.firestore.FieldValue.serverTimestamp(), _prevHash: prev.exists ? (prev.data()._hash || null) : null }));
        await db.collection("dfBooks").doc(id).set(Object.assign(bookFromKeys(k), { hash: hash, updatedAt: admin.firestore.FieldValue.serverTimestamp() }));
        done.push({ id: id, passages: (k.passages || []).length, changed: prev.exists && prev.data()._hash !== hash });
      }
      return res.json({ ok: true, done: done });
    }

    if (act === "keysList") {
      const s = await db.collection("dfBooks").get();
      return res.json({ books: s.docs.map(function (d) { const x = d.data(); return { id: d.id, grade: x.grade, week: x.week, hash: x.hash, days: Object.keys(x.days || {}).length, updatedAt: x.updatedAt ? x.updatedAt.toMillis() : 0 }; }) });
    }

    if (act === "status") {
      const week = wk(b.week || currentWeekDay(cfg.start, today).week);
      const us = await db.collection("users").where("role", "==", "student").get();
      const students = us.docs.map(function (d) { return Object.assign({ uid: d.id }, d.data()); })
        .filter(function (x) { return branchOk(x) && x.suspended !== true; })
        .map(function (x) { return { uid: x.uid, name: x.name || "", grade: x.grade || "", dfGrade: dfGradeOf(x, today), dfGradeSet: GRADES.indexOf(x.dfGrade) >= 0, dfOff: x.dfOff === true }; })
        .filter(function (x) { return !!x.dfGrade; });
      const subs = await db.collection("dfSubs").where("week", "==", week).get();
      const by = {};
      subs.docs.forEach(function (d) { const x = d.data(); if (!branchOk(x)) return; (by[x.uid] = by[x.uid] || {})[x.day] = {
        id: d.id, status: x.status, score: x.score, total: x.total, late: !!x.late, grade: x.grade,
        evidence: x.graded && x.graded.evidence ? x.graded.evidence : null, roles: x.graded && x.graded.roles ? x.graded.roles : null,
        time: Object.keys(x.times || {}).reduce(function (s, k) { return s + x.times[k]; }, 0),
        unknown: (x.mcq || []).filter(function (m) { return m.unknown; }).length,
        codes: (x.corrections || []).map(function (c) { return c.code; }).filter(Boolean),
        core: x.results && x.results.core_line ? x.results.core_line : null,
        at: x.submittedAt ? x.submittedAt.toMillis() : 0 }; });
      const cw = currentWeekDay(cfg.start, today);
      return res.json({ week: week, start: cfg.start, today: today, curWeek: cw.week, curDIdx: cw.dIdx, days: DAYS.map(function (d, i) { return { day: d, date: dayDate(cfg.start, Number(week.slice(1)), i) }; }), students: students, subs: by });
    }

    if (act === "subDetail") {
      const sd = await db.collection("dfSubs").doc(String(b.id || "")).get();
      if (!sd.exists || !branchOk(sd.data())) return res.status(404).json({ error: "기록이 없어요" });
      const x = sd.data();
      return res.json({ sub: Object.assign({ id: sd.id }, x, { submittedAt: x.submittedAt ? x.submittedAt.toMillis() : null, correctedAt: x.correctedAt ? x.correctedAt.toMillis() : null }) });
    }

    if (act === "setGrade") {
      const g = b.dfGrade === "" || b.dfGrade == null ? null : b.dfGrade;
      if (g !== null && g !== "off" && GRADES.indexOf(g) < 0) return res.status(400).json({ error: "학년 값이 올바르지 않아요" });
      const ref = db.collection("users").doc(String(b.uid || ""));
      const u = await ref.get(); if (!u.exists || !branchOk(u.data())) return res.status(404).json({ error: "학생을 찾을 수 없어요" });
      await ref.update(g === "off" ? { dfOff: true } : { dfGrade: g ? g : admin.firestore.FieldValue.delete(), dfOff: admin.firestore.FieldValue.delete() });
      return res.json({ ok: true });
    }

    if (act === "proxySubmit") {
      // 앱 장애 시 교사 대리 입력 (권말 답 기록표)
      const su = await db.collection("users").doc(String(b.uid || "")).get();
      if (!su.exists || !branchOk(su.data())) return res.status(404).json({ error: "학생을 찾을 수 없어요" });
      return res.status(400).json({ error: "대리 입력은 다음 업데이트에서 열려요" });
    }

    if (act === "export") {
      const grade = GRADES.indexOf(b.grade) >= 0 ? b.grade : null;
      const from = String(b.from || today), to = String(b.to || today);
      if (!grade) return res.status(400).json({ error: "학년을 골라 주세요" });
      const s = await db.collection("dfSubs").where("grade", "==", grade).get();
      const list = s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); })
        .filter(function (x) { return branchOk(x) && x.date >= from && x.date <= to; });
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
            submitted_at: x.submittedAt ? new Date(x.submittedAt.toMillis() + 9 * 3600000).toISOString().replace("Z", "+09:00") : null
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
