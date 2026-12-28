/**
 * MONO PLANNER — 등대매점 서버 (/api/shop → api/card-archive.js?shop=1)
 * 상점으로 상품을 교환한다. 학생이 신청 → 선생님이 승인(이때 상점 차감) → 물건을 주면 '지급 완료'.
 *
 * 컬렉션 (모두 서버만 씀 — 규칙에서 학생·선생님 직접 쓰기 막음)
 *   shopItems/{id}   { branch, name, desc, cat, price, stock(null=무제한), on, order, createdAt }
 *   shopOrders/{id}  { branch, studentUid, studentName, itemId, itemName, cat, price, qty, total,
 *                      status: requested|approved|delivered|rejected|cancelled, spendId, ... }
 *   shopConfig/{지점} { monthCap(0=제한 없음), lockNet(순벌점 잠금 기준, 기본 10), open }
 *   shopWish/{uid}   { ids[] }  — 학생이 직접 씀(찜)
 *
 * 부정 방지
 *  - 잔액·잠금·재고·월 한도는 모두 서버가 확인, 학생별 잠금 문서로 신청·승인을 한 줄로 처리(동시에 눌러도 초과 없음)
 *  - 신청 중인 금액은 '예약'으로 보고 잔액에서 미리 빼서 계산 → 여러 개를 한꺼번에 신청해 잔액을 넘길 수 없음
 *  - 승인 순간 다시 잔액 확인 후 차감 기록(points type 'spend', 문서 번호 = 'shop_'+주문번호 → 두 번 차감 불가)
 *  - 졸업생·정지 계정은 이용 불가
 */
const admin = require("firebase-admin");
const C = require("./ptcore.js");
function ensure() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT 환경변수가 없습니다.");
  let j; try { j = JSON.parse(Buffer.from(raw, "base64").toString("utf-8")); } catch (e) { j = JSON.parse(raw); }
  admin.initializeApp({ credential: admin.credential.cert(j) });
}
const TS = () => admin.firestore.FieldValue.serverTimestamp();
function ms(x) { return x && x.toMillis ? x.toMillis() : (typeof x === "number" ? x : 0); }
function clean(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n || 100); }
const CATS = ["간식", "음료", "문구", "상품권", "이용권", "특별"];

async function cfgOf(db, branch) {
  const d = await db.collection("shopConfig").doc(branch || "_").get();
  const x = d.exists ? d.data() : {};
  return { monthCap: parseInt(x.monthCap, 10) || 0, lockNet: x.lockNet != null ? parseInt(x.lockNet, 10) : 10, open: x.open !== false };
}
async function balance(db, uid) { return require("./sec.js").balanceOf(db, uid); }
async function ordersOf(db, uid) {
  const s = await db.collection("shopOrders").where("studentUid", "==", uid).get();
  return s.docs.map(function (d) { const o = d.data(); return Object.assign({ id: d.id }, o, { createdAt: ms(o.createdAt), decidedAt: ms(o.decidedAt), deliveredAt: ms(o.deliveredAt) }); })
    .sort(function (a, b) { return b.createdAt - a.createdAt; });
}
function kstMonth() { return C.kstDateOfMs(Date.now()).slice(0, 7); }
// 학생이 지금 쓸 수 있는 상점 = 잔액 − 신청 중(예약) 금액
function wallet(bal, orders, cfg) {
  const reserved = orders.filter(function (o) { return o.status === "requested"; }).reduce(function (a, o) { return a + o.total; }, 0);
  const month = kstMonth();
  const monthUsed = orders.filter(function (o) { return (o.status === "requested" || o.status === "approved" || o.status === "delivered") && C.kstDateOfMs(o.createdAt || Date.now()).slice(0, 7) === month; }).reduce(function (a, o) { return a + o.total; }, 0);
  const net = bal.minus; // 상쇄 후 남은 벌점
  return { plus: bal.plus, reserved, usable: Math.max(0, bal.plus - reserved), net, locked: !bal.graduated && net >= cfg.lockNet, lockNet: cfg.lockNet, monthCap: cfg.monthCap, monthUsed, graduated: !!bal.graduated };
}
function canManage(me) { return me.role === "master" || (me.role === "teacher" && me.shopAdmin === true); }

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST만 허용" });
  try { ensure(); } catch (e) { return res.status(500).json({ error: "서버 설정 오류" }); }
  const h = req.headers["authorization"] || "";
  if (!h.startsWith("Bearer ")) return res.status(401).json({ error: "로그인이 필요해요." });
  let uid; try { uid = (await admin.auth().verifyIdToken(h.substring(7))).uid; } catch (e) { return res.status(401).json({ error: "로그인이 만료됐어요." }); }
  const db = admin.firestore();
  const ud = await db.collection("users").doc(uid).get(); if (!ud.exists) return res.status(403).json({ error: "계정 없음" });
  const me = ud.data(), staff = me.role === "teacher" || me.role === "master", branch = me.branch || "";
  let b = req.body || {}; if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  try {
    /* ---------- 학생 ---------- */
    if (b.action === "home") {
      const cfg = await cfgOf(db, branch);
      const its = await db.collection("shopItems").where("branch", "==", branch).get();
      const items = its.docs.map(function (d) { const x = d.data(); return { id: d.id, name: x.name, desc: x.desc || "", cat: x.cat || "특별", price: x.price, stock: x.stock == null ? null : x.stock, on: x.on !== false, order: x.order || 0 }; })
        .filter(function (x) { return staff || x.on; }).sort(function (a, c) { return a.order - c.order || a.price - c.price; });
      const out = { cats: CATS, items, cfg: { open: cfg.open, monthCap: cfg.monthCap, lockNet: cfg.lockNet }, canManage: canManage(me) };
      if (me.role === "student") {
        const [bal, orders, w] = await Promise.all([balance(db, uid), ordersOf(db, uid), db.collection("shopWish").doc(uid).get()]);
        out.wallet = wallet(bal, orders, cfg); out.orders = orders.slice(0, 50); out.wish = w.exists ? (w.data().ids || []) : [];
      }
      return res.json(out);
    }
    if (b.action === "request") {
      if (me.role !== "student") return res.status(403).json({ error: "학생만 신청할 수 있어요." });
      if (me.suspended === true || me.graduated === true) return res.status(403).json({ error: "지금은 등대매점을 이용할 수 없어요." });
      const qty = Math.max(1, Math.min(10, parseInt(b.qty, 10) || 1));
      const cfg = await cfgOf(db, branch);
      if (!cfg.open) return res.status(400).json({ error: "등대매점이 잠시 문을 닫았어요." });
      const lock = db.collection("pointLocks").doc(uid);
      const r = await db.runTransaction(async function (tx) {
        await tx.get(lock);
        const itRef = db.collection("shopItems").doc(String(b.itemId || ""));
        const it = await tx.get(itRef);
        if (!it.exists || it.data().branch !== branch || it.data().on === false) return { err: "상품을 찾을 수 없어요." };
        const item = it.data();
        if (item.stock != null && item.stock < qty) return { err: "재고가 부족해요." };
        const [bal, orders] = await Promise.all([balance(db, uid), ordersOf(db, uid)]);
        const w = wallet(bal, orders, cfg), total = item.price * qty;
        if (w.locked) return { err: "순벌점이 " + w.lockNet + "점 이상이라 교환이 잠겨 있어요. 벌점을 줄이면 다시 열려요." };
        if (total > w.usable) return { err: "상점이 부족해요. (쓸 수 있는 상점 " + w.usable + "점" + (w.reserved ? ", 신청 중 " + w.reserved + "점 제외" : "") + ")" };
        if (cfg.monthCap > 0 && w.monthUsed + total > cfg.monthCap) return { err: "이번 달 사용 한도(" + cfg.monthCap + "점)를 넘어요." };
        const oref = db.collection("shopOrders").doc();
        tx.set(oref, { branch, studentUid: uid, studentName: me.name || "", itemId: it.id, itemName: item.name, cat: item.cat || "", price: item.price, qty, total, status: "requested", createdAt: TS() });
        tx.set(lock, { at: TS() });
        return { ok: true, id: oref.id };
      });
      if (r.err) return res.status(400).json({ error: r.err });
      await notifyStaff(db, branch, "🏮 등대매점 신청", (me.name || "학생") + " · " + "상품 교환 신청이 들어왔어요");
      return res.json(r);
    }
    if (b.action === "cancel") {
      const ref = db.collection("shopOrders").doc(String(b.id || ""));
      const r = await db.runTransaction(async function (tx) {
        const o = await tx.get(ref); if (!o.exists) return { err: "신청을 찾을 수 없어요." };
        if (o.data().studentUid !== uid) return { err: "본인 신청만 취소할 수 있어요." };
        if (o.data().status !== "requested") return { err: "이미 처리된 신청이에요." };
        tx.update(ref, { status: "cancelled", decidedAt: TS() }); return { ok: true };
      });
      if (r.err) return res.status(400).json({ error: r.err });
      return res.json(r);
    }

    /* ---------- 선생님: 신청 처리 ---------- */
    if (!staff) return res.status(403).json({ error: "선생님만 할 수 있어요." });
    if (b.action === "orders") {
      const s = await db.collection("shopOrders").where("branch", "==", branch).get();
      const list = s.docs.map(function (d) { const o = d.data(); return Object.assign({ id: d.id }, o, { createdAt: ms(o.createdAt), decidedAt: ms(o.decidedAt), deliveredAt: ms(o.deliveredAt) }); })
        .sort(function (a, c) { return c.createdAt - a.createdAt; }).slice(0, 300);
      // 신청 중인 학생의 현재 잔액도 같이(승인 판단용)
      const uids = Array.from(new Set(list.filter(function (o) { return o.status === "requested"; }).map(function (o) { return o.studentUid; })));
      const bal = {}; for (const u of uids) { const x = await balance(db, u); bal[u] = { plus: x.plus, net: x.minus }; }
      return res.json({ list, bal, canManage: canManage(me), cfg: await cfgOf(db, branch) });
    }
    if (b.action === "approve") {
      const ref = db.collection("shopOrders").doc(String(b.id || ""));
      const o0 = await ref.get(); if (!o0.exists || o0.data().branch !== branch) return res.status(404).json({ error: "신청을 찾을 수 없어요." });
      const stu = o0.data().studentUid, cfg = await cfgOf(db, branch);
      const lock = db.collection("pointLocks").doc(stu);
      const r = await db.runTransaction(async function (tx) {
        await tx.get(lock);
        const o = await tx.get(ref); const x = o.data();
        if (x.status !== "requested") return { err: "이미 처리된 신청이에요." };
        const su = await tx.get(db.collection("users").doc(stu));
        if (!su.exists || su.data().graduated === true || su.data().suspended === true) return { err: "이용할 수 없는 계정이에요." };
        const itRef = db.collection("shopItems").doc(x.itemId); const it = await tx.get(itRef);
        if (it.exists && it.data().stock != null && it.data().stock < x.qty) return { err: "재고가 부족해요." };
        const bal = await balance(db, stu);
        // 다른 신청(이 건 제외)의 예약분은 빼지 않음 — 승인 순서대로 실제 잔액에서 차감
        if (bal.minus >= cfg.lockNet) return { err: "이 학생은 순벌점 " + bal.minus + "점이라 교환이 잠겨 있어요." };
        if (bal.plus < x.total) return { err: "학생 상점이 부족해요. (현재 " + bal.plus + "점)" };
        const sref = db.collection("points").doc("shop_" + o.id);
        tx.create(sref, { branch: x.branch, studentUid: stu, type: "spend", points: x.total, reason: "등대매점 · " + x.itemName + (x.qty > 1 ? " × " + x.qty : ""), orderId: o.id, givenBy: uid, givenByName: me.name || "", createdAt: TS() });
        if (it.exists && it.data().stock != null) tx.update(itRef, { stock: it.data().stock - x.qty });
        tx.update(ref, { status: "approved", spendId: sref.id, decidedBy: uid, decidedByName: me.name || "", decidedAt: TS() });
        tx.set(lock, { at: TS() });
        return { ok: true };
      });
      if (r.err) return res.status(400).json({ error: r.err });
      await pushTo(db, [stu], "🏮 등대매점", o0.data().itemName + " 교환이 승인됐어요. 선생님께 받아 가세요.");
      return res.json(r);
    }
    if (b.action === "reject") {
      const ref = db.collection("shopOrders").doc(String(b.id || ""));
      const reason = clean(b.reason, 120);
      const r = await db.runTransaction(async function (tx) {
        const o = await tx.get(ref); if (!o.exists || o.data().branch !== branch) return { err: "신청을 찾을 수 없어요." };
        if (o.data().status !== "requested") return { err: "이미 처리된 신청이에요." };
        tx.update(ref, { status: "rejected", rejectReason: reason, decidedBy: uid, decidedByName: me.name || "", decidedAt: TS() });
        return { ok: true, stu: o.data().studentUid, item: o.data().itemName };
      });
      if (r.err) return res.status(400).json({ error: r.err });
      await pushTo(db, [r.stu], "🏮 등대매점", r.item + " 신청이 반려됐어요" + (reason ? " · " + reason : ""));
      return res.json({ ok: true });
    }
    if (b.action === "deliver") {
      const ref = db.collection("shopOrders").doc(String(b.id || ""));
      const o = await ref.get(); if (!o.exists || o.data().branch !== branch) return res.status(404).json({ error: "신청을 찾을 수 없어요." });
      if (o.data().status !== "approved") return res.status(400).json({ error: "승인된 신청만 지급 완료로 바꿀 수 있어요." });
      await ref.update({ status: "delivered", deliveredBy: uid, deliveredByName: me.name || "", deliveredAt: TS() });
      return res.json({ ok: true });
    }
    // 승인 취소(잘못 승인): 차감 기록을 지우고 재고를 돌려놓음 — 지급 전만
    if (b.action === "undo") {
      const ref = db.collection("shopOrders").doc(String(b.id || ""));
      const r = await db.runTransaction(async function (tx) {
        const o = await tx.get(ref); if (!o.exists || o.data().branch !== branch) return { err: "신청을 찾을 수 없어요." };
        const x = o.data(); if (x.status !== "approved") return { err: "지급 전 승인 건만 되돌릴 수 있어요." };
        const itRef = db.collection("shopItems").doc(x.itemId); const it = await tx.get(itRef);
        if (x.spendId) tx.delete(db.collection("points").doc(x.spendId));
        if (it.exists && it.data().stock != null) tx.update(itRef, { stock: it.data().stock + x.qty });
        tx.update(ref, { status: "requested", spendId: null, undoBy: uid, undoByName: me.name || "", undoAt: TS() });
        return { ok: true };
      });
      if (r.err) return res.status(400).json({ error: r.err });
      return res.json(r);
    }

    /* ---------- 상품·설정 (마스터 + 허가된 선생님) ---------- */
    if (!canManage(me)) return res.status(403).json({ error: "상품·설정은 마스터와 허가된 선생님만 바꿀 수 있어요." });
    if (b.action === "saveItem") {
      const x = b.item || {};
      const name = clean(x.name, 40); if (!name) return res.status(400).json({ error: "상품 이름을 적어 주세요." });
      const price = parseInt(x.price, 10); if (!(price >= 1 && price <= 100000)) return res.status(400).json({ error: "가격(상점)을 1 이상으로 적어 주세요." });
      const stock = x.stock === "" || x.stock == null ? null : Math.max(0, Math.min(100000, parseInt(x.stock, 10) || 0));
      const data = { branch, name, desc: clean(x.desc, 120), cat: CATS.indexOf(x.cat) >= 0 ? x.cat : "특별", price, stock, on: x.on !== false, order: parseInt(x.order, 10) || 0, updatedBy: uid, updatedAt: TS() };
      if (x.id) {
        const ref = db.collection("shopItems").doc(String(x.id)); const d = await ref.get();
        if (!d.exists || d.data().branch !== branch) return res.status(404).json({ error: "상품을 찾을 수 없어요." });
        await ref.update(data); return res.json({ ok: true, id: ref.id });
      }
      data.createdAt = TS(); const ref = await db.collection("shopItems").add(data); return res.json({ ok: true, id: ref.id });
    }
    if (b.action === "deleteItem") {
      const ref = db.collection("shopItems").doc(String(b.id || "")); const d = await ref.get();
      if (!d.exists || d.data().branch !== branch) return res.status(404).json({ error: "상품을 찾을 수 없어요." });
      const pend = await db.collection("shopOrders").where("itemId", "==", ref.id).where("status", "==", "requested").get();
      if (!pend.empty) return res.status(400).json({ error: "처리 안 된 신청이 " + pend.size + "건 있어요. 먼저 처리해 주세요." });
      await ref.delete(); return res.json({ ok: true });
    }
    if (b.action === "saveCfg") {
      const monthCap = Math.max(0, Math.min(100000, parseInt(b.monthCap, 10) || 0));
      const lockNet = Math.max(1, Math.min(1000, parseInt(b.lockNet, 10) || 10));
      await db.collection("shopConfig").doc(branch || "_").set({ monthCap, lockNet, open: b.open !== false, updatedBy: uid, updatedAt: TS() }, { merge: true });
      return res.json({ ok: true });
    }
    if (b.action === "setManager") {
      if (me.role !== "master") return res.status(403).json({ error: "마스터만" });
      const t = await db.collection("users").doc(String(b.uid || "")).get();
      if (!t.exists || t.data().role !== "teacher" || (t.data().branch || "") !== branch) return res.status(400).json({ error: "선생님 계정이 아니에요." });
      await t.ref.update({ shopAdmin: b.on === true }); return res.json({ ok: true });
    }
    return res.status(400).json({ error: "알 수 없는 요청" });
  } catch (e) {
    console.error("[shop]", b.action, e);
    return res.status(500).json({ error: "처리 실패" });
  }
};

async function pushTo(db, uids, title, body) {
  for (const u of uids) {
    try {
      const d = await db.collection("users").doc(u).get(); const tok = d.exists ? d.data().fcmToken : null; if (!tok) continue;
      await admin.messaging().send({ token: tok, data: { title: String(title).slice(0, 80), body: String(body).slice(0, 200), type: "shop" }, webpush: { headers: { Urgency: "high", TTL: "3600" }, fcmOptions: { link: "/" } } });
    } catch (e) { }
  }
}
async function notifyStaff(db, branch, title, body) {
  const s = await db.collection("users").where("role", "in", ["teacher", "master"]).get();
  await pushTo(db, s.docs.filter(function (d) { return (d.data().branch || "") === (branch || ""); }).map(function (d) { return d.id; }), title, body);
}
