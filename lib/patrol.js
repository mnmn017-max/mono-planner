/**
 * MONO PLANNER — 순찰 알림 서버 (/api/patrol → api/card-archive.js?patrol=1 로 연결)
 * Vercel 함수 개수 제한 때문에 card-archive 함수 안에서 처리한다.
 *
 * 하는 일 (tick, 1분마다 불려도 같은 일을 두 번 하지 않음)
 *  1) 지점별 오늘 순찰 계획을 서버에서만 만든다 (patrolPlans/{지점}_{날짜}) — 수업 교시마다 1~2번, 무작위 시각
 *     계획 문서는 학생·선생님이 읽을 수 없다(보안 규칙). 시각은 알림이 갈 때 처음 공개된다.
 *  2) 시각이 되면 patrols/{지점}_{날짜}_{번호} 문서를 만들고 그 지점 선생님·마스터 전원에게 푸시
 *  3) 10분 지나도 아무도 시작 안 하면 다시 푸시, 20분 지나면 놓침 처리 + 마스터에게 푸시
 *
 * 누가 부르나
 *  - 외부 예약 서비스(1분마다): GET /api/patrol?key=<키>   (키는 서버 비밀값에서 만들어짐, 마스터 화면에서 주소 확인)
 *  - 앱을 켜 둔 선생님·마스터 기기(1분마다): POST { action:'tick' } + ID 토큰
 *  - 마스터: POST { action:'info' } → 외부 예약 주소 / { action:'remind', id } → 지금 다시 알림 / { action:'config', off }
 */
const admin = require("firebase-admin");
const crypto = require("crypto");

let SA = null;
function ensure() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT 환경변수가 없습니다.");
  try { SA = JSON.parse(Buffer.from(raw, "base64").toString("utf-8")); } catch (e) { SA = JSON.parse(raw); }
  admin.initializeApp({ credential: admin.credential.cert(SA) });
}
function saJson() {
  if (SA) return SA;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  try { SA = JSON.parse(Buffer.from(raw, "base64").toString("utf-8")); } catch (e) { try { SA = JSON.parse(raw); } catch (e2) { SA = {}; } }
  return SA;
}
// 외부 예약용 키: 서버 비밀값(서비스 계정 개인키)에서 만든다 → 따로 저장할 필요 없고, 비밀값 없이는 알 수 없음
function tickKey() {
  const j = saJson();
  return crypto.createHmac("sha256", String(j.private_key || "") + "|" + String(j.private_key_id || "")).update("mono-patrol-tick-v1").digest("hex").slice(0, 32);
}
function safeEq(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const TT_DEFAULT = [
  { s: '08:40', e: '10:00', label: '1교시', type: 'class' }, { s: '10:15', e: '11:55', label: '2교시', type: 'class' },
  { s: '13:10', e: '14:30', label: '3교시', type: 'class' }, { s: '14:45', e: '16:05', label: '4교시', type: 'class' },
  { s: '16:20', e: '18:00', label: '5교시', type: 'class' }, { s: '19:15', e: '20:35', label: '6교시', type: 'class' },
  { s: '20:50', e: '22:00', label: '7교시', type: 'class' }, { s: '22:10', e: '23:00', label: '8교시', type: 'class' }
];
const REMIND_MIN = 10, MISS_MIN = 20;
function toM(t) { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ""); return m ? (+m[1]) * 60 + (+m[2]) : null; }
function hm(m) { return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); }
function kst() { return new Date(Date.now() + 9 * 3600000); }
function kstDate() { return kst().toISOString().slice(0, 10); }
function kstMin() { const k = kst(); return k.getUTCHours() * 60 + k.getUTCMinutes(); }
// 날짜 + 분 → 실제 시각(ms)
function atMs(date, m) { return Date.parse(date + "T00:00:00+09:00") + m * 60000; }
function rnd(a, b) { return a + Math.floor(crypto.randomInt(0, Math.max(1, b - a + 1))); }

// 교시별 순찰 시각 만들기 — 교시 시작 8분 뒤 ~ 끝나기 12분 전, 2번이면 앞·뒤 반으로 나눠 최소 20분 간격
function makePlan(blocks) {
  const slots = [];
  blocks.filter(function (b) { return (b.type || "class") === "class"; }).forEach(function (b) {
    const s = toM(b.s), e = toM(b.e); if (s == null || e == null) return;
    const lo = s + 8, hi = e - 12; if (hi - lo < 5) return;
    const two = (hi - lo) >= 45 && crypto.randomInt(0, 100) < 55;
    if (!two) { slots.push({ period: b.label || "교시", m: rnd(lo, hi) }); return; }
    const mid = Math.floor((lo + hi) / 2);
    const a = rnd(lo, mid - 10), c = rnd(Math.max(mid + 10, a + 20), hi);
    slots.push({ period: b.label || "교시", m: a }); if (c <= hi) slots.push({ period: b.label || "교시", m: c });
  });
  slots.sort(function (x, y) { return x.m - y.m; });
  return slots.map(function (x, i) { return { k: i, period: x.period, m: x.m, issued: false }; });
}

async function staffOf(db, branch) {
  const us = await db.collection("users").where("role", "in", ["teacher", "master"]).get();
  return us.docs.map(function (d) { return Object.assign({ uid: d.id }, d.data()); })
    .filter(function (u) { return u.suspended !== true && (u.role === "master" || (u.branch || "") === branch); })
    .filter(function (u) { return u.role !== "master" || !u.branch || u.branch === branch; });
}
async function push(db, users, title, body, extra) {
  let n = 0;
  await Promise.all(users.map(async function (u) {
    if (!u.fcmToken) return;
    try {
      await admin.messaging().send({
        token: u.fcmToken,
        data: Object.assign({ title: String(title).slice(0, 80), body: String(body).slice(0, 200), type: "patrol" }, extra || {}),
        webpush: { headers: { Urgency: "high", TTL: "900" }, fcmOptions: { link: "/" } }
      });
      n++;
    } catch (e) {
      if (e.code === "messaging/registration-token-not-registered") await db.collection("users").doc(u.uid).update({ fcmToken: admin.firestore.FieldValue.delete() }).catch(function () { });
    }
  }));
  return n;
}

async function tickBranch(db, branch, out) {
  const cfg = await db.collection("patrolCfg").doc(branch || "_").get();
  if (cfg.exists && cfg.data().off === true) { out.push({ branch, off: true }); return; }
  const date = kstDate(), now = kstMin(), planRef = db.collection("patrolPlans").doc((branch || "_") + "_" + date);
  // 1) 계획 (없으면 만들기 — 동시에 불려도 하나만)
  let plan = await db.runTransaction(async function (tx) {
    const p = await tx.get(planRef);
    if (p.exists) return p.data();
    let blocks = TT_DEFAULT;
    try {
      const t = await db.collection("timetables").doc(branch).get();
      if (t.exists && Array.isArray(t.data().blocks) && t.data().blocks.length) blocks = t.data().blocks;
    } catch (e) { }
    const d = { branch, date, slots: makePlan(blocks), createdAt: admin.firestore.FieldValue.serverTimestamp() };
    tx.set(planRef, d); return d;
  });
  let staff = null;
  async function getStaff() { if (!staff) staff = await staffOf(db, branch); return staff; }
  // 2) 시각이 된 순찰 열기 (교시가 이미 끝났으면 열지 않고 건너뜀 — 서버가 오래 안 불린 경우)
  for (const sl of plan.slots || []) {
    if (sl.issued || sl.m > now) continue;
    const id = (branch || "_") + "_" + date + "_" + sl.k, ref = db.collection("patrols").doc(id);
    const stale = now - sl.m > 25;
    const made = await db.runTransaction(async function (tx) {
      const [pp, ex] = await Promise.all([tx.get(planRef), tx.get(ref)]);
      const slots = (pp.data().slots || []).slice(), me = slots.find(function (x) { return x.k === sl.k; });
      if (!me || me.issued) return false;
      me.issued = true; if (stale) me.skipped = true;
      tx.update(planRef, { slots });
      if (stale || ex.exists) return false;
      tx.set(ref, { branch, date, k: sl.k, period: sl.period, at: hm(sl.m), atMs: atMs(date, sl.m), status: "due",
        issuedAt: admin.firestore.FieldValue.serverTimestamp(), reminded: 0, missNotified: false, notes: [] });
      return true;
    });
    if (made) {
      const n = await push(db, await getStaff(), "🔔 순찰 시간이에요 (" + sl.period + ")", REMIND_MIN + "분 안에 한 바퀴 돌아봐 주세요 · 먼저 누른 선생님이 순찰해요", { patrolId: id });
      out.push({ branch, open: id, sent: n });
    }
  }
  // 3) 재알림·놓침
  const open = await db.collection("patrols").where("date", "==", date).get();
  for (const d of open.docs) {
    const p = d.data(); if ((p.branch || "") !== (branch || "") || p.status !== "due") continue;
    const late = Math.floor((Date.now() - p.atMs) / 60000);
    if (late >= MISS_MIN && !p.missNotified) {
      const ok = await db.runTransaction(async function (tx) { const x = await tx.get(d.ref); if (x.data().status !== "due" || x.data().missNotified) return false; tx.update(d.ref, { missNotified: true, missedAt: admin.firestore.FieldValue.serverTimestamp() }); return true; });
      if (ok) { const n = await push(db, (await getStaff()).filter(function (u) { return u.role === "master"; }), "⚠️ " + p.period + " 순찰을 놓쳤어요", p.at + " 알림 후 " + MISS_MIN + "분 동안 아무도 순찰을 시작하지 않았어요", { patrolId: d.id }); out.push({ branch, missed: d.id, sent: n }); }
    } else if (late >= REMIND_MIN && !(p.reminded > 0)) {
      const ok = await db.runTransaction(async function (tx) { const x = await tx.get(d.ref); if (x.data().status !== "due" || x.data().reminded > 0) return false; tx.update(d.ref, { reminded: 1, remindedAt: admin.firestore.FieldValue.serverTimestamp() }); return true; });
      if (ok) { const n = await push(db, await getStaff(), "🔔 순찰 아직이에요 (" + p.period + ")", p.at + " 순찰을 아무도 시작하지 않았어요 · " + (MISS_MIN - REMIND_MIN) + "분 뒤 원장님께 알림이 가요", { patrolId: d.id }); out.push({ branch, remind: d.id, sent: n }); }
    }
  }
}

async function tickAll(db, onlyBranch) {
  const out = [];
  let branches;
  if (onlyBranch != null) branches = [onlyBranch];
  else {
    const us = await db.collection("users").where("role", "in", ["teacher", "master"]).get();
    const set = {}; us.docs.forEach(function (d) { const b = d.data().branch; if (b && d.data().suspended !== true) set[b] = 1; });
    branches = Object.keys(set);
  }
  for (const b of branches) { try { await tickBranch(db, b, out); } catch (e) { out.push({ branch: b, error: e.message }); } }
  return out;
}

const TAGS = ["phone", "sleep", "talk", "away", "etc"];
function ms(t) { return t && t.toMillis ? t.toMillis() : null; }
function pub(d) {
  const p = d.data();
  return { id: d.id, branch: p.branch || "", date: p.date, k: p.k, period: p.period, at: p.at, atMs: p.atMs, status: p.status,
    reminded: p.reminded || 0, missNotified: !!p.missNotified, startedBy: p.startedBy || null, startedByName: p.startedByName || "",
    startedAt: ms(p.startedAt), doneBy: p.doneBy || null, doneByName: p.doneByName || "", doneAt: ms(p.doneAt), notes: p.notes || [] };
}
async function dayList(db, branch, date) {
  const q = await db.collection("patrols").where("date", "==", date).get();
  return q.docs.map(pub).filter(function (p) { return p.branch === branch; }).sort(function (a, b) { return a.atMs - b.atMs; });
}

module.exports = async function handler(req, res) {
  try { ensure(); } catch (e) { return res.status(500).json({ error: "서버 설정 오류: " + e.message }); }
  const db = admin.firestore();
  // 외부 예약 서비스: GET ?key=
  if (req.method === "GET") {
    const key = (req.query && req.query.key) || "";
    if (!key || !safeEq(key, tickKey())) return res.status(401).json({ error: "인증 실패" });
    const out = await tickAll(db, null);
    return res.status(200).json({ ok: true, at: hm(kstMin()), out });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "허용되지 않은 요청" });
  const h = req.headers["authorization"] || "";
  if (process.env.CRON_SECRET && h === "Bearer " + process.env.CRON_SECRET) { const out = await tickAll(db, null); return res.status(200).json({ ok: true, out }); }
  if (!h.startsWith("Bearer ")) return res.status(401).json({ error: "인증되지 않은 요청" });
  let uid;
  try { uid = (await admin.auth().verifyIdToken(h.substring(7))).uid; } catch (e) { return res.status(401).json({ error: "토큰이 유효하지 않음" }); }
  const me = await db.collection("users").doc(uid).get();
  const u = me.exists ? me.data() : {};
  if ((u.role !== "teacher" && u.role !== "master") || u.suspended === true) return res.status(403).json({ error: "선생님·마스터만 사용할 수 있어요." });
  const branch = u.branch || "";
  const b = req.body || {};
  try {
    if (b.action === "tick") {
      await tickAll(db, branch);
      return res.status(200).json({ ok: true, now: Date.now(), list: await dayList(db, branch, kstDate()) });
    }
    if (b.action === "start" || b.action === "done") {
      const ref = db.collection("patrols").doc(String(b.id || ""));
      let notes = [];
      if (b.action === "done") {
        if (!Array.isArray(b.notes) || b.notes.length > 80) return res.status(400).json({ error: "체크 목록 오류" });
        const uids = b.notes.map(function (n) { return String((n && n.uid) || ""); }).filter(Boolean);
        const valid = {};
        for (let i = 0; i < uids.length; i += 30) {
          const q = await db.collection("users").where(admin.firestore.FieldPath.documentId(), "in", uids.slice(i, i + 30)).get();
          q.docs.forEach(function (d) { const x = d.data(); if (x.role === "student" && (x.branch || "") === branch) valid[d.id] = x.name || ""; });
        }
        const seen = {};
        notes = b.notes.filter(function (n) { const id = String((n && n.uid) || ""); if (!valid[id] || seen[id]) return false; seen[id] = 1; return TAGS.indexOf(n.tag) >= 0; })
          .map(function (n) { return { uid: String(n.uid), name: valid[String(n.uid)], tag: n.tag, memo: String(n.memo || "").slice(0, 60) }; });
      }
      const r = await db.runTransaction(async function (tx) {
        const x = await tx.get(ref);
        if (!x.exists || (x.data().branch || "") !== branch) return { e: "순찰을 찾을 수 없어요" };
        const p = x.data(), now = admin.firestore.FieldValue.serverTimestamp();
        if (p.date !== kstDate() && u.role !== "master") return { e: "지난 순찰은 바꿀 수 없어요" };
        if (b.action === "start") {
          if (p.status !== "due") return { e: p.status === "active" ? (p.startedByName || "다른 선생님") + " 선생님이 순찰 중이에요" : "이미 끝난 순찰이에요" };
          tx.update(ref, { status: "active", startedBy: uid, startedByName: u.name || "", startedAt: now }); return { ok: 1 };
        }
        if (p.status === "done") return { e: "이미 끝난 순찰이에요" };
        const upd = { status: "done", doneBy: uid, doneByName: u.name || "", doneAt: now, notes };
        if (p.status === "due") { upd.startedBy = uid; upd.startedByName = u.name || ""; upd.startedAt = now; }
        tx.update(ref, upd); return { ok: 1 };
      });
      if (r.e) return res.status(409).json({ error: r.e, list: await dayList(db, branch, kstDate()) });
      return res.status(200).json({ ok: true, now: Date.now(), list: await dayList(db, branch, kstDate()) });
    }
    if (u.role !== "master") return res.status(403).json({ error: "마스터만 사용할 수 있어요." });
    if (b.action === "range") {
      const from = String(b.from || ""), to = String(b.to || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return res.status(400).json({ error: "기간 오류" });
      const q = await db.collection("patrols").where("date", ">=", from).where("date", "<=", to).get();
      const list = q.docs.map(function (d) { return pub(d); }).filter(function (p) { return (p.branch || "") === branch; });
      const staff = (await staffOf(db, branch)).map(function (s) { return { uid: s.uid, name: s.name || "", role: s.role }; });
      const plan = await db.collection("patrolPlans").doc((branch || "_") + "_" + kstDate()).get();
      const left = plan.exists ? (plan.data().slots || []).filter(function (x) { return !x.issued; }).map(function (x) { return x.period; }) : [];
      return res.status(200).json({ list, staff, left, now: Date.now() });
    }
    if (b.action === "info") {
      const host = (req.headers["x-forwarded-host"] || req.headers.host || "mono-planner.vercel.app");
      const cfg = await db.collection("patrolCfg").doc(branch || "_").get();
      return res.status(200).json({ url: "https://" + host + "/api/patrol?key=" + tickKey(), off: cfg.exists && cfg.data().off === true });
    }
    if (b.action === "config") {
      await db.collection("patrolCfg").doc(branch || "_").set({ off: b.off === true, updatedBy: uid, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      return res.status(200).json({ ok: true, off: b.off === true });
    }
    if (b.action === "remind") {
      const ref = db.collection("patrols").doc(String(b.id || ""));
      const ok = await db.runTransaction(async function (tx) {
        const x = await tx.get(ref); if (!x.exists || (x.data().branch || "") !== branch || x.data().status !== "due") return "no";
        const last = x.data().manualRemindAt ? x.data().manualRemindAt.toMillis() : 0;
        if (Date.now() - last < 120000) return "wait";
        tx.update(ref, { manualRemindAt: admin.firestore.Timestamp.now() }); return x.data();
      });
      if (ok === "no") return res.status(400).json({ error: "이미 시작했거나 끝난 순찰이에요" });
      if (ok === "wait") return res.status(429).json({ error: "2분 뒤에 다시 보낼 수 있어요" });
      const n = await push(db, (await staffOf(db, branch)).filter(function (s) { return s.uid !== uid; }), "🔔 순찰 부탁해요 (" + ok.period + ")", (u.name || "원장님") + "이 " + ok.at + " 순찰을 다시 요청했어요", { patrolId: ref.id });
      return res.status(200).json({ ok: true, sent: n });
    }
    return res.status(400).json({ error: "알 수 없는 요청" });
  } catch (e) { return res.status(500).json({ error: e.message }); }
};
