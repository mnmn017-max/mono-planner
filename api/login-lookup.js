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
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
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
      return { uid: d.id, name: u.name || "", school: u.school || "", grade: u.grade || "", branch: u.branch || "" };
    });
    const want = String(body.childUid || "");
    const child = children.find(c => c.uid === want) || children[0];
    if (!child) return res.status(200).json({ children: [], child: null });
    const c = child.uid;
    const from = kstDate(-41); // 6주
    const [todoS, planS, comS, ptS, grS, wrS, ttS, orS] = await Promise.all([
      db.collection("todos").where("uid", "==", c).select("date", "title", "subject", "status", "studyTime", "timerAccumMs", "timerAccum", "timerStartedAtMs", "timerRunning").get(),
      db.collection("planners").where("uid", "==", c).select("date", "submittedAt").get(),
      db.collection("comments").where("studentUid", "==", c).get(),
      db.collection("points").where("studentUid", "==", c).select("type", "reason", "points", "createdAt", "givenByName").get(),
      db.collection("grades").where("uid", "==", c).select("type", "examName", "examDate", "scores", "createdAt").get(),
      db.collection("wordResults").where("studentUid", "==", c).select("title", "kind", "score", "total", "passed", "date", "createdAt", "attempt").get(),
      child.branch ? db.collection("timetables").doc(child.branch).get() : Promise.resolve(null),
      db.collection("outingRequests").where("studentUid", "==", c).get()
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
    const points = ptS.docs.map(d => d.data())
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
    return res.status(200).json({ children, child, today: kstDate(0), todos, planners, comments, points, grades, words, timetable, outings, me: { name: me.name || "" }, now: Date.now() });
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
    slots: o.slots || [], date: o.date || null, startDate: o.startDate || null, endDate: o.endDate || null,
    status: o.status, needParent: !!o.needParent, parentOk: o.parentOk ? { name: o.parentOk.name || "", at: o.parentOk.at || null } : null,
    by: o.by ? { role: o.by.role, name: o.by.name || "" } : null,
    reject: o.reject ? { reason: o.reject.reason || "", mode: o.reject.mode, byName: o.reject.byName || "", unblocked: !!o.reject.unblocked } : null,
    decidedByName: o.decidedByName || "", createdAt: ms(o.createdAt), updatedAt: ms(o.updatedAt)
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
