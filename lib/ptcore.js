/**
 * MONO PLANNER — 상벌점 자동 판정 규칙 (순수 계산만, Firestore 없음 → 테스트 가능)
 * lib/pts.js 가 데이터를 읽어 이 함수들에 넘기고, 나온 결과를 기록한다.
 *
 * 원칙
 *  - 학생 기기가 쓴 값은 그대로 믿지 않는다. 순공은 서버 시각(createdAt·completedAt)으로 상한을 둔다.
 *  - 같은 항목·같은 기간은 한 번만: 문서 번호 = pointRid(학생, "v2|항목|기간")
 *  - 단계가 있는 항목은 달성한 가장 높은 단계 하나만
 */

// ---------- 기본 설정 (마스터가 상벌점 설정 화면에서 바꿈 → pointConfig/{지점}) ----------
const DEFAULTS = {
  startDate: "2026-12-28",
  offsetRatio: 2,          // 벌점 1점 상쇄에 드는 상점
  offsetMonthCap: 20,      // 한 달 상쇄 한도(벌점 점수)
  autoDailyCap: 3,         // 앱이 매기는 과제 벌점 하루 최대
  restSunday: true,        // 일요일엔 과제·순공 벌점 없음
  holidays: [],            // 휴무일 (YYYY-MM-DD)
  steps: [10, 25, 40, 50, 60],
  teamGoalHours: 0,        // 지점 공동 목표(주간 지점 전체 순공 합계, 시간). 0 = 꺼짐
  luckyDay: true,
  challenges: {},          // { "2027-01": { type: "long", n: 10, h: 9 } }
  items: {
    // 상점
    st_day:    { on: true, th: [6, 9, 12], pts: [1, 2, 3] },
    st_week:   { on: true, th: [30, 45, 60], pts: [3, 6, 10] },
    st_grow:   { on: true, th: [3, 5, 10], pts: [2, 3, 5], min: 20 },
    st_month:  { on: true, th: [50, 100, 150, 200, 250, 300], pts: [5, 10, 15, 25, 35, 50] },
    st_top:    { on: true, pts: [30, 20] },
    st_total:  { on: true, th: [100, 300, 500, 1000, 2000], pts: [10, 20, 30, 50, 100] },
    pl_morning:{ on: true, th: 5, pts: 3, before: 11 },
    pl_streak: { on: true, th: [7, 30, 100], pts: [5, 20, 50] },
    df_week:   { on: true, pts: 5 },
    df_acc:    { on: true, th: 90, pts: 3 },
    df_fix:    { on: true, pts: 2 },
    df_bg:     { on: true, pts: 3 },
    wd_first:  { on: true, pts: 1 },
    wd_perfect:{ on: true, pts: 1 },
    wd_week:   { on: true, pts: 3 },
    db_ontime: { on: true, pts: 2 },
    db_twin:   { on: true, pts: 2 },
    ex_refl:   { on: true, pts: 2 },
    lf_clean:  { on: true, pts: 5 },
    lf_noabs:  { on: true, pts: 5 },
    lf_month:  { on: true, pts: 15 },
    cm_reply:  { on: true, pts: 1 },
    ev_chal:   { on: true, pts: 15 },
    ev_team:   { on: true, pts: 3 },
    ev_lucky:  { on: true, pts: 2 },
    // 벌점 (자동)
    pl_miss:   { on: true, pts: 1 },
    pl_few:    { on: true, pts: 1, th: 3 },
    df_miss:   { on: true, pts: 1 },
    wd_miss:   { on: true, pts: 1 },
    wd_retry:  { on: true, pts: 1 },
    db_late:   { on: true, pts: 1 },
    ex_miss:   { on: true, pts: 3 },
    cm_unread: { on: true, pts: 1, th: 3 },
    st_low:    { on: true, pts: 2, th: 10 }
  }
};

// 항목 이름(학생·선생님에게 보이는 사유 앞부분)
const LABEL = {
  st_day: "하루 순공", st_week: "주간 순공", st_grow: "주간 순공 성장", st_month: "월간 순공", st_top: "월말 순공 TOP", st_total: "누적 순공",
  pl_morning: "오전 플래너 제출", pl_streak: "플래너 연속 제출",
  df_week: "Daily Finale 한 주 완주", df_acc: "Daily Finale 정답률", df_fix: "Daily Finale 오답 정정 완료", df_bg: "보강북 처방 지문 완료",
  wd_first: "단어 Test 한 번에 통과", wd_perfect: "단어 Test 만점", wd_week: "단어 Test 한 주 모두 한 번에 통과",
  db_ontime: "등불 복습지 기한 내 제출", db_twin: "등불 쌍둥이 문항 모두 정답", ex_refl: "오답 성찰 작성",
  lf_clean: "주 단위 생활관리 벌점 없음", lf_noabs: "주 단위 결석 없음", lf_month: "한 달 개근", cm_reply: "멘토 코멘트 답장",
  ev_chal: "이달의 챌린지 달성", ev_team: "지점 공동 목표 달성", ev_lucky: "행운의 날",
  pl_miss: "플래너 미제출", pl_few: "할 일 3개 미만 플래너", df_miss: "Daily Finale 기한 내 미제출", wd_miss: "단어 Test 기한 내 미응시",
  wd_retry: "단어 재시험 2번 연속 미통과", db_late: "등불 복습지 기한 초과", ex_miss: "배정된 앱 시험 미응시", cm_unread: "멘토 코멘트 미확인", st_low: "주간 순공 부족"
};

// 선생님 사유 버튼 (원탭). w: 같은 달 3번째부터 두 배
const TEACHER_ITEMS = [
  { k: "t_abs", type: "minus", label: "무단 결석", pts: 20, w: true },
  { k: "t_late10", type: "minus", label: "무단 지각 10분 이상", pts: 3, w: true },
  { k: "t_late30", type: "minus", label: "무단 지각 30분 이상", pts: 7, w: true },
  { k: "t_late60", type: "minus", label: "무단 지각 1시간 이상", pts: 10, w: true },
  { k: "t_out", type: "minus", label: "무단 외출", pts: 10, w: true },
  { k: "t_ret15", type: "minus", label: "외출 복귀 지각 15분 이상", pts: 1, w: false },
  { k: "t_ret30", type: "minus", label: "외출 복귀 지각 30분 이상", pts: 3, w: false },
  { k: "t_phone", type: "minus", label: "핸드폰 미제출", pts: 15, w: true },
  { k: "t_sns", type: "minus", label: "학습 시간 중 인터넷·SNS", pts: 10, w: true },
  { k: "t_patrol", type: "minus", label: "순찰 중 딴짓 적발", pts: 3, w: true },
  { k: "t_inout", type: "minus", label: "교시 중 입퇴실", pts: 2, w: true },
  { k: "t_noise", type: "minus", label: "소음 발생", pts: 2, w: true },
  { k: "t_sleep", type: "minus", label: "수면 경고 3회 이상", pts: 2, w: true },
  { k: "t_card", type: "minus", label: "출입카드 미지참", pts: 1, w: true },
  { k: "t_ping", type: "minus", label: "학습 확인 알림 하루 3번 이상 미응답", pts: 3, w: true },
  { k: "t_timer", type: "minus", label: "타이머 부정 사용", pts: 5, w: true },
  { k: "t_praise2", type: "plus", label: "선생님 칭찬", pts: 2 },
  { k: "t_praise5", type: "plus", label: "선생님 칭찬 (특별)", pts: 5 },
  { k: "t_help", type: "plus", label: "자리 정리·봉사·행사 참여", pts: 3 },
  { k: "t_appeal", type: "plus", label: "칭찬 어필 승인", pts: 3 }
];

// 이달의 챌린지 종류 (판정은 모두 서버 기록으로)
const CHALLENGES = {
  long:    { label: "긴 호흡", desc: function (c) { return "하루 순공 " + c.h + "시간 이상인 날 " + c.n + "일"; }, def: { n: 10, h: 9 } },
  morning: { label: "아침형 인간", desc: function (c) { return "오전 " + c.hh + "시 전에 플래너 제출한 날 " + c.n + "일"; }, def: { n: 20, hh: 9 } },
  words:   { label: "단어왕", desc: function () { return "그달 단어 Test를 모두 한 번에 통과 (3회 이상)"; }, def: {} },
  planner: { label: "플래너 완주", desc: function (c) { return "할 일 6개 이상 100% 완료한 날 " + c.n + "일"; }, def: { n: 15 } },
  fix:     { label: "오답 정복", desc: function () { return "그달 등불 복습지·Daily Finale 오답 정정을 모두 기한 안에"; }, def: {} },
  growth:  { label: "성장 곡선", desc: function () { return "그달 4주 연속 지난주보다 순공 증가"; }, def: {} }
};

function merge(cfg) {
  const c = JSON.parse(JSON.stringify(DEFAULTS));
  if (!cfg || typeof cfg !== "object") return c;
  ["startDate", "offsetRatio", "offsetMonthCap", "autoDailyCap", "restSunday", "holidays", "steps", "teamGoalHours", "luckyDay", "challenges"].forEach(function (k) { if (cfg[k] != null) c[k] = cfg[k]; });
  Object.keys(cfg.items || {}).forEach(function (k) { if (c.items[k]) c.items[k] = Object.assign({}, c.items[k], cfg.items[k]); });
  return c;
}

// ---------- 날짜 ----------
function addDays(ds, n) { const p = ds.split("-").map(Number); const d = new Date(Date.UTC(p[0], p[1] - 1, p[2])); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function dow(ds) { const p = ds.split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); } // 0=일
function kstDateOfMs(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 10); }
function kstHourOfMs(ms) { const d = new Date(ms + 9 * 3600000); return d.getUTCHours() + d.getUTCMinutes() / 60; }
function lastDayOfMonth(ds) { const y = +ds.slice(0, 4), m = +ds.slice(5, 7); return ds.slice(0, 8) + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0"); }
function mondayOf(ds) { const w = dow(ds); return addDays(ds, w === 0 ? -6 : 1 - w); }
function md(ds) { return (+ds.slice(5, 7)) + "/" + (+ds.slice(8, 10)); }
function hm(sec) { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h + "시간 " + m + "분"; }

// ---------- 순공 (서버 시각으로 상한) ----------
function hms(t) {
  if (!t || typeof t !== "string") return 0;
  const p = t.split(":");
  return (parseInt(p[0], 10) || 0) * 3600 + (parseInt(p[1], 10) || 0) * 60 + (parseInt(p[2], 10) || 0);
}
// 할 일 1건의 인정 순공(초). t: { studyTime, createdAtMs, completedAtMs, timerUpdatedAtMs, examSec, studyEditedBy }
function verifiedSec(t) {
  const st = hms(t.studyTime);
  if (!(st > 0)) return 0;
  if (t.studyEditedBy) return Math.min(st, 18 * 3600);           // 선생님이 고친 시간은 그대로
  const end = t.completedAtMs || t.timerUpdatedAtMs || 0;
  const span = t.createdAtMs && end ? Math.max(0, (end - t.createdAtMs) / 1000) + 120 : null; // 2분 여유
  if (t.examSec > 0) {
    const ex = Math.min(t.examSec, 5 * 3600);
    const extra = Math.max(0, st - t.examSec);
    return Math.round(ex + (span == null ? Math.min(extra, 12 * 3600) : Math.min(extra, span)));
  }
  if (span == null) return Math.min(st, 12 * 3600);               // 예전 기록(생성 시각 없음)
  return Math.round(Math.min(st, span));
}
// 학생·날짜별 인정 순공 — 하루 18시간 상한, 그날 첫 할 일 생성 ~ 마지막 완료 사이를 넘지 않게
function dayStudy(todos) {
  const g = {};
  todos.forEach(function (t) {
    if (!t.uid || !t.date) return;
    const k = t.uid + "|" + t.date; const x = g[k] || (g[k] = { sec: 0, first: Infinity, last: 0, raw: 0 });
    const v = verifiedSec(t); if (!(v > 0)) return;
    x.sec += v; x.raw += hms(t.studyTime);
    if (t.createdAtMs && !t.studyEditedBy && !(t.examSec > 0)) x.first = Math.min(x.first, t.createdAtMs);
    const end = t.completedAtMs || t.timerUpdatedAtMs || 0;
    if (end) x.last = Math.max(x.last, end);
  });
  const out = {};
  Object.keys(g).forEach(function (k) {
    const x = g[k], u = k.split("|")[0], d = k.split("|")[1];
    let sec = Math.min(x.sec, 18 * 3600);
    if (isFinite(x.first) && x.last > x.first) sec = Math.min(sec, (x.last - x.first) / 1000 + 600); // 그날 첫 할 일 생성 ~ 마지막 완료(+10분)
    (out[u] || (out[u] = {}))[d] = { sec: Math.round(sec), raw: x.raw, over18: x.raw > 18 * 3600 };
  });
  return out;
}

// 단계: 값이 넘은 가장 높은 단계 (없으면 -1)
function tierIdx(value, th) { let i = -1; (th || []).forEach(function (t, j) { if (value >= t) i = j; }); return i; }

// ---------- 오늘 벌점을 줄 수 있는 날인지 ----------
function restDay(cfg, ds) { return (cfg.restSunday && dow(ds) === 0) || (cfg.holidays || []).indexOf(ds) >= 0; }

// ---------- 순벌점 단계 ----------
function stepLevel(cfg, net) { let lv = 0; (cfg.steps || []).forEach(function (s, i) { if (net >= s) lv = i + 1; }); return lv; }
const STEP_ACTION = ["", "등대매점 교환 잠금 + 학생 경고", "담당 선생님 면담 알림", "학부모 알림", "학부모 면담 요청", "강제 퇴실 검토 (원장 결정)"];

// ---------- 상쇄 가능 점수 ----------
function offsetMax(cfg, bal, usedThisMonth) {
  const ratio = Math.max(1, parseInt(cfg.offsetRatio, 10) || 1);
  const capLeft = Math.max(0, (parseInt(cfg.offsetMonthCap, 10) || 0) - (usedThisMonth || 0));
  return Math.max(0, Math.min(Math.floor(bal.plus / ratio), bal.minus, capLeft));
}

// 학교급 (월말 TOP 시상을 중등·고등 따로)
function levelOf(user) { const g = String((user && user.grade) || ""); return g.indexOf("중학교") === 0 || /^중/.test(g) ? "중등" : "고등"; }

module.exports = { DEFAULTS, LABEL, TEACHER_ITEMS, CHALLENGES, STEP_ACTION, merge, addDays, dow, kstDateOfMs, kstHourOfMs, lastDayOfMonth, mondayOf, md, hm, hms, verifiedSec, dayStudy, tierIdx, restDay, stepLevel, offsetMax, levelOf };
