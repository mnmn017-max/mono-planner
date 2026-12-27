/**
 * MONO PLANNER - 채팅 푸시 알림 발송 (Vercel Serverless Function) v2
 * ============================================================
 * v1 대비 개선사항:
 *   - 수신자가 여러 명일 때 순차 처리 → 병렬 처리로 변경 (지연 감소)
 *   - webpush Urgency: high 헤더 추가 (전달 우선순위 상승)
 *   - TTL(유효시간) 명시 - 오래 지연된 알림이 뒤늦게 우르르 오는 것 방지
 *   - 상세 결과 로그 (어떤 대상이 실패했는지 응답에 포함)
 *
 * 필요한 환경변수 (cleanup.js, reset-password.js와 동일하게 재사용):
 *   - FIREBASE_SERVICE_ACCOUNT
 */

const admin = require("firebase-admin");

function ensureFirebaseAdmin() {
  if (admin.apps.length > 0) return;
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!b64) throw new Error("FIREBASE_SERVICE_ACCOUNT 환경변수가 설정되지 않았습니다.");
  const json = JSON.parse(Buffer.from(b64, "base64").toString("utf-8"));
  admin.initializeApp({
    credential: admin.credential.cert(json),
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST 요청만 허용됩니다." });
    return;
  }

  try {
    ensureFirebaseAdmin();
  } catch (e) {
    res.status(500).json({ error: "서버 설정 오류: " + e.message });
    return;
  }

  const authHeader = req.headers["authorization"] || "";
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "인증되지 않은 요청입니다." });
    return;
  }
  let callerUid;
  try {
    const idToken = authHeader.substring(7);
    const decoded = await admin.auth().verifyIdToken(idToken);
    callerUid = decoded.uid;
  } catch (e) {
    res.status(401).json({ error: "인증 토큰이 유효하지 않습니다." });
    return;
  }

  const { targetUids, title, body, data } = req.body || {};
  if (!Array.isArray(targetUids) || targetUids.length === 0) {
    res.status(400).json({ error: "알림을 받을 대상이 없습니다." });
    return;
  }
  if (!title || !body) {
    res.status(400).json({ error: "제목과 본문이 필요합니다." });
    return;
  }

  const db = admin.firestore();
  let uniqueTargets = Array.from(new Set(targetUids.map(String))).filter(function (uid) { return uid !== callerUid; }).slice(0, 300);

  // 보내는 사람 권한 확인 — 선생님·마스터는 자기 지점 사람에게(마스터는 전체),
  // 학생·학부모는 선생님에게, 또는 같은 채팅방 참여자에게만 보낼 수 있음 (사칭·스팸 알림 방지)
  const callerDoc = await db.collection("users").doc(callerUid).get();
  if (!callerDoc.exists || callerDoc.data().suspended === true) {
    res.status(403).json({ error: "권한이 없습니다." });
    return;
  }
  const caller = callerDoc.data();
  const isStaffCaller = caller.role === "teacher" || caller.role === "master";
  let roomMembers = null;
  if (!isStaffCaller && data && data.roomId) {
    try {
      const room = await db.collection("chatRooms").doc(String(data.roomId)).get();
      const parts = room.exists ? (room.data().participants || []) : [];
      if (parts.indexOf(callerUid) >= 0) roomMembers = parts;
    } catch (e) { }
  }

  if (uniqueTargets.length === 0) {
    res.status(200).json({ sent: 0, skipped: 0, failed: 0, details: [] });
    return;
  }

  // 대상 uid들의 fcmToken을 병렬로 조회
  const userDocs = await Promise.all(
    uniqueTargets.map(function (uid) {
      return db.collection("users").doc(uid).get().catch(function () { return null; });
    })
  );

  const sendJobs = [];
  const details = [];

  uniqueTargets.forEach(function (uid, i) {
    const userDoc = userDocs[i];
    const target = userDoc && userDoc.exists ? userDoc.data() : null;
    const allowed = target && (
      (isStaffCaller && (caller.role === "master" || !target.branch || !caller.branch || target.branch === caller.branch)) ||
      (!isStaffCaller && (target.role === "teacher" || target.role === "master")) ||
      (!isStaffCaller && roomMembers && roomMembers.indexOf(uid) >= 0)
    );
    if (!allowed) {
      details.push({ uid: uid, status: "skipped", reason: "not-allowed" });
      return;
    }
    const token = target.fcmToken || null;
    if (!token) {
      details.push({ uid: uid, status: "skipped", reason: "no-token" });
      return;
    }
    sendJobs.push(
      admin.messaging().send({
        token: token,
        // notification 필드(최상위, webpush 하위 둘 다)를 넣지 않는다 - 이게 있으면
        // 브라우저가 "알아서" 자동으로 알림을 띄우는 경로가 별도로 하나 더 생겨서,
        // 앱 코드가 직접 띄우는 알림(포그라운드/백그라운드)과 겹쳐 2~4개씩 중복으로
        // 뜨는 원인이 됐다. title/body를 data로만 보내고, 알림을 실제로 만드는 건
        // 오직 앱 코드(foreground onMessage / SW onBackgroundMessage) 한 곳으로 통일한다.
        data: Object.assign({}, data || {}, {
          title: String(title).slice(0, 80),
          body: String(body).slice(0, 200),
          click_action: "FLUTTER_NOTIFICATION_CLICK"
        }),
        android: { priority: "high" },
        apns: {
          headers: { "apns-priority": "10" },
          payload: { aps: { sound: "default", "content-available": 1 } }
        },
        webpush: {
          headers: { Urgency: "high", TTL: "300" }, // 5분 안에 전달 못하면 폐기 (오래된 알림 뒤늦게 몰아오는 것 방지)
          fcmOptions: { link: "/" }
        }
      })
        .then(function () {
          details.push({ uid: uid, status: "sent" });
        })
        .catch(function (e) {
          details.push({ uid: uid, status: "failed", reason: e.code || e.message });
          if (e && (e.code === "messaging/registration-token-not-registered" || e.code === "messaging/invalid-registration-token")) {
            db.collection("users").doc(uid).update({ fcmToken: admin.firestore.FieldValue.delete() }).catch(function () {});
          }
        })
    );
  });

  await Promise.all(sendJobs);

  const sent = details.filter(function (d) { return d.status === "sent"; }).length;
  const skipped = details.filter(function (d) { return d.status === "skipped"; }).length;
  const failed = details.filter(function (d) { return d.status === "failed"; }).length;

  res.status(200).json({ sent: sent, skipped: skipped, failed: failed, details: details });
};
