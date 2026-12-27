// 자동 상점 문서 번호 — "학생 + 사유"로 고정.
// 서버(앱 제출·강제 제출·월간 시상)와 선생님 기기(성적 복구·수정)가 같은 상점을 동시에 줘도
// 같은 문서 번호라 1건만 남음. 앱(app/main.js _pointRid)과 같은 계산식이어야 함.
const crypto = require("crypto");
module.exports = function pointRid(uid, reason) {
  return "auto_" + uid + "_r_" + crypto.createHash("sha1").update(String(reason), "utf8").digest("hex").slice(0, 24);
};
