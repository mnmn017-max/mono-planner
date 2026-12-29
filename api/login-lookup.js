/**
 * MONO PLANNER - 로그인용 아이디 조회 (Vercel Serverless Function)
 * ============================================================
 * 로그인 화면은 아직 로그인 전이라 Firestore users 컬렉션을 직접 읽을 수 없습니다
 * (보안 규칙에서 로그인 전 읽기를 막음). 그래서 아이디 → 로그인용 이메일만 서버에서 찾아 줍니다.
 *  - 비밀번호 확인은 여전히 Firebase Auth가 합니다 (이 API는 이메일만 알려 줌)
 *  - 이름·학교·성적 등 다른 정보는 절대 돌려주지 않음
 * 필요한 환경변수: FIREBASE_SERVICE_ACCOUNT (기존 API와 동일)
 */
const admin = require("firebase-admin");

function ensureFirebaseAdmin() {
  if (admin.apps.length > 0) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT 환경변수가 설정되지 않았습니다.");
  let json;
  try { json = JSON.parse(Buffer.from(raw, "base64").toString("utf-8")); } catch (e) { json = JSON.parse(raw); }
  admin.initializeApp({ credential: admin.credential.cert(json) });
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // 외출 알림 (외부 예약 서비스가 5분마다 호출) — 이미 보낸 알림은 기록해 두므로 여러 번 불러도 같은 알림이 두 번 가지 않음
  if (req.query && req.query.tick === "outing") return outingTick(req, res);
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  // 로그인 화면이 열리면 미리 불러 서버를 깨워 둠 (아무 정보도 돌려주지 않음)
  if (body && body.action === "warm") { try { ensureFirebaseAdmin(); } catch (e) { } return res.status(200).json({ ok: true }); }
  if (body && body.action === "parentData") return parentData(body, res);
  if (body && body.action === "parentOuting") return parentOuting(body, res);
  const username = String((body && body.username) || "").trim();
  const t = body && body.type;
  const type = t === "teacher" ? "teacher" : t === "parent" ? "parent" : "student";
  if (!username || username.length > 60) return res.status(400).json({ error: "아이디를 입력해 주세요." });
  try {
    ensureFirebaseAdmin();
    const snap = await admin.firestore().collection("users").where("username", "==", username).get();
    const accounts = snap.docs
      .map(d => d.data())
      .filter(u => u.email && (type === "teacher" ? (u.role === "teacher" || u.role === "master") : u.role === type))
      .map(u => ({ email: u.email, role: u.role }));
    return res.status(200).json({ found: !snap.empty, accounts });
  } catch (e) {
    return res.status(500).json({ error: "조회 실패" });
  }
};

/* ------------------------------------------------------------
 * 학부모 화면 데이터 (action: "parentData")
 *  - 학부모는 보안 규칙상 학생 데이터를 직접 읽지 못함 → 이 서버가 대신 읽어 줌
 *  - 로그인 토큰으로 본인 확인 → 학부모 계정 + 연결된 자녀인지 확인 후 그 자녀 것만 돌려줌
 *  - 채팅·다른 학생 정보·단어 답안 원문은 보내지 않음
 * ------------------------------------------------------------ */
function ms(v) {
  if (!v) return null;
  if (typeof v === "number") return v;
  if (v.toMillis) return v.toMillis();
  if (v._seconds) return v._seconds * 1000;
  return null;
}
function kstDate(offsetDays) {
  const d = new Date(Date.now() + 9 * 3600000 - 4 * 3600000 + (offsetDays || 0) * 86400000); // 새벽 4시 기준 하루
  return d.toISOString().slice(0, 10);
}
async function parentData(body, res) {
  try {
    ensureFirebaseAdmin();
    const token = String(body.idToken || "");
    if (!token) return res.status(401).json({ error: "로그인이 필요합니다." });
    const decoded = await admin.auth().verifyIdToken(token);
    const db = admin.firestore();
    const meSnap = await db.collection("users").doc(decoded.uid).get();
    const me = meSnap.exists ? meSnap.data() : null;
    if (!me || me.role !== "parent" || me.suspended === true) return res.status(403).json({ error: "학부모 계정이 아닙니다." });
    const kids = Array.isArray(me.children) ? me.children : [];
    if (!kids.length) return res.status(200).json({ children: [], child: null });
    const childSnaps = await Promise.all(kids.map(id => db.collection("users").doc(id).get()));
    const children = childSnaps.filter(d => d.exists).map(d => {
      const u = d.data();
      return { uid: d.id, name: u.name || "", school: u.school || "", grade: u.grade || "", branch: u.branch || "", graduated: u.graduated === true };
    });
    const want = String(body.childUid || "");
    const child = children.find(c => c.uid === want) || children[0];
    if (!child) return res.status(200).json({ children: [], child: null });
    const c = child.uid;
    const from = kstDate(-41); // 6주
    const [todoS, planS, comS, ptS, grS, wrS, ttS, orS, ntS] = await Promise.all([
      db.collection("todos").where("uid", "==", c).select("date", "title", "subject", "status", "studyTime", "timerAccumMs", "timerAccum", "timerStartedAtMs", "timerRunning").get(),
      db.collection("planners").where("uid", "==", c).select("date", "submittedAt").get(),
      db.collection("comments").where("studentUid", "==", c).get(),
      db.collection("points").where("studentUid", "==", c).select("type", "reason", "points", "createdAt", "givenByName").get(),
      db.collection("grades").where("uid", "==", c).select("type", "examName", "examDate", "scores", "createdAt").get(),
      db.collection("wordResults").where("studentUid", "==", c).select("title", "kind", "score", "total", "passed", "date", "createdAt", "attempt").get(),
      child.branch ? db.collection("timetables").doc(child.branch).get() : Promise.resolve(null),
      db.collection("outingRequests").where("studentUid", "==", c).get(),
      db.collection("notices").where("parents", "==", true).get().catch(() => ({ docs: [] }))
    ]);

    const todos = todoS.docs.map(d => d.data()).filter(t => t.date && t.date >= from)
      .map(t => {
        // 진행 중인 타이머(아직 studyTime이 안 적힌 것)도 지금까지 쌓인 시간으로 보여 줌
        let live = 0;
        if (!t.studyTime) {
          const acc = typeof t.timerAccumMs === "number" ? t.timerAccumMs : Number(t.timerAccum || 0) * 1000;
          const run = t.timerRunning && typeof t.timerStartedAtMs === "number" ? Math.max(0, Date.now() - t.timerStartedAtMs) : 0;
          live = Math.min(16 * 3600, Math.floor((acc + run) / 1000));
        }
        return { date: t.date, title: t.title || "", subject: t.subject || "", status: t.status || "none", studyTime: t.studyTime || null, liveSec: live || 0 };
      });
    const planners = planS.docs.map(d => d.data()).filter(p => p.date && p.date >= from && p.submittedAt)
      .map(p => ({ date: p.date, submittedAt: ms(p.submittedAt) }));
    const comments = comS.docs.map(d => Object.assign({ id: d.id }, d.data()))
      .filter(x => x.parentVisible !== false)
      .map(x => ({ id: x.id, teacherName: x.teacherName || "", content: x.content || "", createdAt: ms(x.createdAt) }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 40);
    // 졸업생은 상벌점 없음 — 학부모 화면에도 보여 주지 않음
    const points = child.graduated ? [] : ptS.docs.map(d => d.data())
      .map(x => ({ type: x.type, reason: x.reason || "", points: Number(x.points) || 0, by: x.givenByName || "", createdAt: ms(x.createdAt) }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const grades = grS.docs.map(d => d.data())
      .map(g => ({ type: g.type || "mock", examName: g.examName || "", examDate: g.examDate || "", scores: g.scores || {}, createdAt: ms(g.createdAt) }))
      .sort((a, b) => String(b.examDate).localeCompare(String(a.examDate)) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 30);
    const words = wrS.docs.map(d => d.data())
      .map(w => ({ title: w.title || "", kind: w.kind || "normal", score: w.score, total: w.total, passed: !!w.passed, date: w.date || "", attempt: w.attempt || 1, createdAt: ms(w.createdAt) }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 60);
    const timetable = ttS && ttS.exists ? (ttS.data().blocks || null) : null;
    const cut = kstDate(-30);
    const outings = orS.docs.map(d => outingOut(d))
      .filter(o => o.status === "approved" || o.status === "parent" || o.status === "pending" || ((o.date || o.endDate || "9999") >= cut))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 40);
    const notices = ntS.docs.map(d => Object.assign({ id: d.id }, d.data()))
      .filter(n => !n.branch || !me.branch || n.branch === me.branch)
      .map(n => ({ id: n.id, title: n.title || "", content: n.content || "", senderName: n.senderName || "", createdAt: ms(n.createdAt) }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 30);
    return res.status(200).json({ children, child, today: kstDate(0), todos, planners, comments, points, grades, words, timetable, outings, notices,
      me: { name: me.name || "", notifPrefs: me.notifPrefs || {}, feedSeenAt: me.parentFeedSeenAt || 0, branch: me.branch || "" }, now: Date.now() });
  } catch (e) {
    const code = String(e && e.code || "");
    if (code.indexOf("auth/") === 0) return res.status(401).json({ error: "다시 로그인해 주세요." });
    return res.status(500).json({ error: "불러오기 실패" });
  }
}

/* ------------------------------------------------------------
 * 학부모 외출 처리 (action: "parentOuting")
 *  op: confirm(자녀 신청 확인) · decline(동의 안 함) · submit(학부모가 직접 신청)
 * ------------------------------------------------------------ */
function outingOut(d) {
  const o = d.data();
  return {
    id: d.id, kind: o.kind, academy: o.academy || "", subject: o.subject || "", reason: o.reason || "",
    slots: o.slots || [], date: o.date || null, startDate: o.startDate || null, endDate: o.endDate || null, early: o.kind === "once" && !!o.early,
    status: o.status, needParent: !!o.needParent, parentOk: o.parentOk ? { name: o.parentOk.name || "", at: o.parentOk.at || null } : null,
    by: o.by ? { role: o.by.role, name: o.by.name || "" } : null,
    reject: o.reject ? { reason: o.reject.reason || "", mode: o.reject.mode, byName: o.reject.byName || "", unblocked: !!o.reject.unblocked } : null,
    replaces: o.replaces || null, decidedByName: o.decidedByName || "", createdAt: ms(o.createdAt), updatedAt: ms(o.updatedAt)
  };
}
function hhmm(t) { return /^\d{2}:\d{2}$/.test(String(t || "")); }
async function pushTo(db, uids, title, body) {
  try {
    const snaps = await Promise.all(uids.map(u => db.collection("users").doc(u).get()));
    const tokens = snaps.map(s => s.exists ? s.data().fcmToken : null).filter(Boolean);
    await Promise.all(tokens.map(token => admin.messaging().send({ token, data: { type: "outing", title: String(title).slice(0, 80), body: String(body).slice(0, 200), click_action: "FLUTTER_NOTIFICATION_CLICK" }, android: { priority: "high" }, webpush: { headers: { Urgency: "high", TTL: "300" }, fcmOptions: { link: "/" } } }).catch(() => null)));
  } catch (e) { /* 알림 실패는 무시 */ }
}
async function parentOuting(body, res) {
  try {
    ensureFirebaseAdmin();
    const decoded = await admin.auth().verifyIdToken(String(body.idToken || ""));
    const db = admin.firestore();
    const meSnap = await db.collection("users").doc(decoded.uid).get();
    const me = meSnap.exists ? meSnap.data() : null;
    if (!me || me.role !== "parent" || me.suspended === true) return res.status(403).json({ error: "학부모 계정이 아닙니다." });
    const kids = Array.isArray(me.children) ? me.children : [];
    const FV = admin.firestore.FieldValue;
    const histItem = (what) => ({ at: Date.now(), what, by: me.name || "학부모", role: "parent" });
    const staffOf = async (branch) => {
      const s = await db.collection("users").where("role", "in", ["teacher", "master"]).get();
      return s.docs.filter(d => { const b = d.data().branch; return (!b || b === branch) && d.data().suspended !== true; }).map(d => d.id);
    };
    if (body.op === "confirm" || body.op === "decline") {
      const ref = db.collection("outingRequests").doc(String(body.id || ""));
      const snap = await ref.get();
      if (!snap.exists) return res.status(404).json({ error: "신청서를 찾을 수 없어요." });
      const o = snap.data();
      if (kids.indexOf(o.studentUid) < 0) return res.status(403).json({ error: "자녀의 신청이 아니에요." });
      if (o.status !== "parent") return res.status(409).json({ error: "이미 처리된 신청이에요." });
      if (body.op === "confirm") {
        await ref.update({ status: "pending", parentOk: { uid: decoded.uid, name: me.name || "", at: Date.now() }, updatedAt: FV.serverTimestamp(), history: FV.arrayUnion(histItem("학부모 확인")) });
        const staff = await staffOf(o.branch);
        await Promise.all([pushTo(db, staff, "외출 신청 (학부모 확인 완료)", (o.studentName || "학생") + " · " + (o.academy || "")),
          pushTo(db, [o.studentUid], "학부모님이 외출 신청을 확인했어요", "이제 선생님이 승인 여부를 정해요")]);
      } else {
        const why = String(body.reason || "").trim().slice(0, 200) || "학부모님이 동의하지 않았어요";
        await ref.update({ status: "rejected", reject: { reason: why, mode: "resubmit", by: "parent", byName: (me.name || "학부모"), at: Date.now(), unblocked: false }, updatedAt: FV.serverTimestamp(), history: FV.arrayUnion(histItem("학부모 동의 안 함")) });
        await pushTo(db, [o.studentUid], "학부모님이 외출에 동의하지 않았어요", why);
      }
      return res.status(200).json({ ok: true });
    }
    if (body.op === "submit") {
      const d = body.data || {};
      const childUid = String(d.childUid || "");
      if (kids.indexOf(childUid) < 0) return res.status(403).json({ error: "연결된 자녀가 아니에요." });
      const kind = d.kind === "regular" ? "regular" : "once";
      const academy = String(d.academy || "").trim().slice(0, 40), subject = String(d.subject || "").trim().slice(0, 40), reason = String(d.reason || "").trim().slice(0, 400);
      if (!academy || !reason) return res.status(400).json({ error: "장소(학원)와 사유를 적어 주세요." });
      const slots = (Array.isArray(d.slots) ? d.slots : []).slice(0, 7).map(x => ({ dow: Math.max(0, Math.min(6, parseInt(x.dow, 10) || 0)), s: x.s, e: x.e, outS: x.outS || x.s, outE: x.outE || x.e }))
        .filter(x => hhmm(x.s) && hhmm(x.e) && x.e > x.s && hhmm(x.outS) && hhmm(x.outE));
      if (!slots.length) return res.status(400).json({ error: "시간을 확인해 주세요." });
      const dRe = /^\d{4}-\d{2}-\d{2}$/;
      if (kind === "once" && !dRe.test(String(d.date || ""))) return res.status(400).json({ error: "날짜를 골라 주세요." });
      if (kind === "regular" && !dRe.test(String(d.startDate || ""))) return res.status(400).json({ error: "시작일을 골라 주세요." });
      const kSnap = await db.collection("users").doc(childUid).get();
      const k = kSnap.exists ? kSnap.data() : {};
      const doc = {
        branch: k.branch || me.branch || "", studentUid: childUid, studentName: k.name || "", studentGrade: k.grade || "",
        kind, academy, subject, reason, slots, travelMin: Math.max(0, Math.min(120, parseInt(d.travelMin, 10) || 0)),
        date: kind === "once" ? d.date : null, startDate: kind === "regular" ? d.startDate : null, endDate: kind === "regular" && dRe.test(String(d.endDate || "")) ? d.endDate : null,
        status: "pending", needParent: false, parentOk: { uid: decoded.uid, name: me.name || "", at: Date.now() },
        by: { uid: decoded.uid, role: "parent", name: me.name || "" }, reject: null,
        history: [histItem("학부모 신청")], createdAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp()
      };
      await db.collection("outingRequests").add(doc);
      const staff = await staffOf(doc.branch);
      await pushTo(db, staff, "학부모 외출 신청이 들어왔어요", (doc.studentName || "학생") + " · " + academy);
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: "알 수 없는 요청" });
  } catch (e) {
    const code = String(e && e.code || "");
    if (code.indexOf("auth/") === 0) return res.status(401).json({ error: "다시 로그인해 주세요." });
    return res.status(500).json({ error: "처리 실패" });
  }
}

/* ------------------------------------------------------------
 * 외출 알림 틱 (GET /api/login-lookup?tick=outing, 5분마다)
 *  - 나가기 10분 전: 학생 '곧 학원 갈 시간' · 선생님 '16:00 외출: 김OO 외 2명'
 *  - 돌아올 시각: 학생 '돌아오면 복귀 체크'
 *  - 돌아올 시각 + 15분까지 복귀 체크 없음: 선생님 '김OO 미복귀' (outings.late = true → 선생님 화면에 처리 카드)
 *  - 상태는 outings/{신청서id}_{날짜} 에 기록
 * ------------------------------------------------------------ */
function kstNowParts() {
  const k = new Date(Date.now() + 9 * 3600000);
  return { date: k.toISOString().slice(0, 10), min: k.getUTCHours() * 60 + k.getUTCMinutes(), dow: k.getUTCDay() };
}
function toMin(t) { const p = String(t || "").split(":"); return (+p[0]) * 60 + (+p[1] || 0); }
function occOf(o, date, dow) {
  if (o.kind === "once") { if (o.date !== date) return null; const a = (o.slots || [])[0]; return a ? { outS: a.outS || a.s, outE: a.outE || a.e, early: !!o.early } : null; }
  if (o.startDate && date < o.startDate) return null;
  if (o.endDate && date > o.endDate) return null;
  const sl = (o.slots || []).filter(x => x.dow === dow)[0];
  return sl ? { outS: sl.outS || sl.s, outE: sl.outE || sl.e } : null;
}
async function outingTick(req, res) {
  try {
    ensureFirebaseAdmin();
    const db = admin.firestore();
    const n = kstNowParts();
    let feed = null;
    try { feed = await parentFeedTick(db); } catch (e) { feed = { error: String(e && e.message || e).slice(0, 120) }; }
    const reqs = await db.collection("outingRequests").where("status", "==", "approved").get();
    const occ = [];
    // 오늘 승인된 결석(아파서 결석 등)인 학생은 외출·복귀·미복귀 알림을 모두 건너뜀
    const absent = {};
    reqs.docs.forEach(d => { const o = d.data(); if (o.kind === "absent" && o.startDate && o.startDate <= n.date && n.date <= (o.endDate || o.startDate)) absent[o.studentUid] = 1; });
    reqs.docs.forEach(d => { const o = d.data(); if (o.kind === "absent" || absent[o.studentUid]) return; const x = occOf(o, n.date, n.dow); if (x) occ.push(Object.assign({ id: d.id, o }, x)); });
    if (!occ.length) return res.status(200).json({ ok: true, today: 0, feed });
    // 학원→학원 바로 이동: 같은 학생 다음 외출이 복귀 시각 후 60분 안에 시작하면 이번 외출은 복귀·미복귀 알림 없음
    const byStu = {};
    occ.forEach(x => { (byStu[x.o.studentUid] = byStu[x.o.studentUid] || []).push(x); });
    Object.keys(byStu).forEach(k => {
      const l = byStu[k].sort((p, q) => toMin(p.outS) - toMin(q.outS));
      for (let i = 0; i < l.length - 1; i++) { const a = l[i], nx = l[i + 1]; if (!a.early && toMin(nx.outS) - toMin(a.outE) <= 60 && toMin(nx.outS) >= toMin(a.outS)) { a.via = nx; nx.from = a; } }
    });
    const refs = occ.map(x => db.collection("outings").doc(x.id + "_" + n.date));
    const snaps = await db.getAll(...refs);
    const staffCache = {};
    const staffOf = async (branch) => {
      if (staffCache[branch]) return staffCache[branch];
      const s = await db.collection("users").where("role", "in", ["teacher", "master"]).get();
      staffCache[branch] = s.docs.filter(d => { const b = d.data().branch; return (!b || b === branch) && d.data().suspended !== true; }).map(d => d.id);
      return staffCache[branch];
    };
    const jobs = [], leaveGroups = {}, stats = { leave: 0, back: 0, late: 0 };
    occ.forEach((x, i) => {
      const cur = snaps[i].exists ? snaps[i].data() : {};
      const a = toMin(x.outS), b = toMin(x.outE), m = n.min, o = x.o;
      const base = { reqId: x.id, date: n.date, studentUid: o.studentUid, studentName: o.studentName || "", branch: o.branch || "", academy: o.academy || "", kind: o.kind, outS: x.outS, outE: x.outE };
      const upd = {};
      if (!cur.sentLeave && !x.from && m >= a - 10 && m <= a + 20) {
        upd.sentLeave = Date.now(); stats.leave++;
        jobs.push(pushTo(db, [o.studentUid], x.early ? "곧 조퇴 시간이에요" : "곧 외출 시간이에요", x.early ? x.outS + " 하원 · " + (o.academy || "") + " · 오늘은 돌아오지 않아도 돼요" : x.outS + " 출발 · " + (o.academy || "") + " · " + x.outE + "까지 돌아와요"));
        const g = (o.branch || "") + "|" + x.outS + (x.early ? "|e" : ""); (leaveGroups[g] = leaveGroups[g] || { branch: o.branch || "", outS: x.outS, early: !!x.early, names: [] }).names.push(o.studentName || "학생");
      }
      if (!x.early && !x.via && !cur.returnedAt && !cur.sentReturn && m >= b && m < b + 15) {
        upd.sentReturn = Date.now(); stats.back++;
        jobs.push(pushTo(db, [o.studentUid], "돌아올 시간이에요", "도착하면 앱에서 [복귀했어요]를 눌러 주세요"));
      }
      if (!x.early && !x.via && !cur.returnedAt && !cur.sentLate && m >= b + 15 && m <= b + 180) {
        upd.sentLate = Date.now(); upd.late = true; stats.late++;
        jobs.push(staffOf(o.branch || "").then(st => pushTo(db, st, "미복귀: " + (o.studentName || "학생"), x.outE + " 복귀 예정 · " + (o.academy || "") + " · 외출 관리에서 처리해 주세요")));
      }
      if (Object.keys(upd).length || !snaps[i].exists) jobs.push(refs[i].set(Object.assign(base, upd), { merge: true }));
    });
    Object.keys(leaveGroups).forEach(k => {
      const g = leaveGroups[k];
      const who = g.names.length > 1 ? g.names[0] + " 외 " + (g.names.length - 1) + "명" : g.names[0];
      jobs.push(staffOf(g.branch).then(st => pushTo(db, st, g.outS + (g.early ? " 조퇴: " : " 외출: ") + who, "외출 관리에서 확인할 수 있어요")));
    });
    await Promise.all(jobs);
    return res.status(200).json({ ok: true, today: occ.length, sent: stats, feed, at: n.date + " " + Math.floor(n.min / 60) + ":" + String(n.min % 60).padStart(2, "0") });
  } catch (e) {
    return res.status(500).json({ error: "tick 실패", detail: String(e && e.message || e).slice(0, 200) });
  }
}

/* ------------------------------------------------------------
 * 학부모 알림 (틱마다): 지난번 이후 새로 생긴 상벌점(선생님이 준 것)·코멘트(학부모 공개)·성적
 *  → 그 학생의 학부모에게 푸시 (학부모 알림 설정을 지킴). 마지막 확인 시각은 meta/parentFeedTick
 * ------------------------------------------------------------ */
async function parentFeedTick(db) {
  const metaRef = db.collection("meta").doc("parentFeedTick");
  const meta = await metaRef.get();
  const now = Date.now();
  const last = meta.exists && meta.data().lastMs ? meta.data().lastMs : now - 10 * 60000;
  const since = admin.firestore.Timestamp.fromMillis(Math.max(last, now - 6 * 3600000));
  await metaRef.set({ lastMs: now }, { merge: true });
  const [ptS, cmS, grS] = await Promise.all([
    db.collection("points").where("createdAt", ">", since).get(),
    db.collection("comments").where("createdAt", ">", since).get(),
    db.collection("grades").where("createdAt", ">", since).get().catch(() => ({ docs: [] }))
  ]);
  const ev = [];
  ptS.docs.forEach(d => { const x = d.data(); if (x.givenBy === "system") return; ev.push({ stu: x.studentUid, key: "points", t: (x.type === "minus" ? "벌점 " : "상점 ") + Math.abs(Number(x.points) || 0) + "점", b: String(x.reason || "").replace(/\s*\(자동\)\s*$/, "") }); });
  cmS.docs.forEach(d => { const x = d.data(); if (x.parentVisible === false) return; ev.push({ stu: x.studentUid, key: "comment", t: "멘토 코멘트 · " + (x.teacherName || "선생님"), b: String(x.content || "").slice(0, 80) }); });
  grS.docs.forEach(d => { const x = d.data(); ev.push({ stu: x.uid, key: "grade", t: "새 성적이 올라왔어요", b: x.examName || "시험 결과" }); });
  if (!ev.length) return { events: 0 };
  const stuIds = Array.from(new Set(ev.map(e => e.stu).filter(Boolean)));
  const stuSnaps = await Promise.all(stuIds.map(u => db.collection("users").doc(u).get()));
  const stuInfo = {}; stuSnaps.forEach(s => { if (s.exists) stuInfo[s.id] = s.data(); });
  const pIds = Array.from(new Set([].concat(...Object.values(stuInfo).map(u => u.parents || []))));
  if (!pIds.length) return { events: ev.length, sent: 0 };
  const pSnaps = await Promise.all(pIds.map(u => db.collection("users").doc(u).get()));
  const pInfo = {}; pSnaps.forEach(s => { if (s.exists) pInfo[s.id] = s.data(); });
  let sent = 0; const jobs = [];
  ev.forEach(e => {
    const u = stuInfo[e.stu]; if (!u) return;
    (u.parents || []).forEach(pid => {
      const p = pInfo[pid]; if (!p || p.role !== "parent" || p.suspended === true) return;
      if ((p.notifPrefs || {})[e.key] === false) return;
      sent++; jobs.push(pushTo(db, [pid], (u.name || "자녀") + " · " + e.t, e.b || ""));
    });
  });
  await Promise.all(jobs);
  return { events: ev.length, sent };
}
