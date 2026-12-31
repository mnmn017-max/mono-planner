/* =========================================================
 *  새 '오늘' 화면 (선생님/마스터) — 2단계
 *  밤하늘 상단(별 반짝임·빛줄기·별똥별) + 골드 링 + 처리할 일 + 하루 시간 축 + 학생 상태 + 순공 TOP
 *  데이터는 읽기만 한다 (외출 처리·검토는 외출 모듈의 기존 함수를 그대로 부른다)
 * ========================================================= */
(function () {
  'use strict';
  var F = function () { return window.MP_FB; };
  var T = { data: null, loading: false, at: 0, top: null, topAt: 0, tt: null, timer: null };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function kst() { var n = new Date(); return new Date(n.getTime() + (9 * 60 + n.getTimezoneOffset()) * 60000); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function toM(t) { if (!t) return null; var a = String(t).split(':'); return (+a[0]) * 60 + (+a[1] || 0); }
  function nowM() { var k = kst(); return k.getHours() * 60 + k.getMinutes(); }
  function hms(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 3600) + ':' + p2(Math.floor(sec % 3600 / 60)); }
  function parseHMS(s) { if (!s) return 0; var a = String(s).split(':'); return (+a[0] || 0) * 3600 + (+a[1] || 0) * 60 + (+a[2] || 0); }
  var SVG = function (d, s, sw) { return '<svg width="' + (s || 18) + '" height="' + (s || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.9) + '" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; };
  var IC = {
    door: '<path d="M13 4h5a1 1 0 0 1 1 1v15M13 4 6 6v14l7 1zM10 12.5v.01"/>',
    alert: '<path d="M12 4 3 19.5h18zM12 10v4.5M12 17v.01"/>',
    book: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v15H6.5A1.5 1.5 0 0 0 5 20.5zM5 20.5V5.5M9 8h6"/>',
    abc: '<path d="M4 17 7 7l3 10M5 14h4M13 7v10h3a2.5 2.5 0 0 0 0-5h-3 2.5a2.5 2.5 0 0 0 0-5z"/>',
    reply: '<path d="M10 8 5 12.5 10 17M5.5 12.5H14a5 5 0 0 1 5 5V19"/>',
    doc: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5A.5.5 0 0 1 6.5 20V4a.5.5 0 0 1 .5-.5zM14 3.5V8h4"/>',
    flame: '<path d="M12 21c3.6 0 6-2.4 6-5.6 0-3.4-2.6-5.4-3.6-8.4-.8 1.8-1.8 2.6-2.8 3-.2-2.6-1.4-4.6-3-6 .2 3.4-2.6 5.6-2.6 9.6C6 18.6 8.4 21 12 21z"/>',
    trophy: '<path d="M8 4.5h8v5a4 4 0 0 1-8 0zM8 6H5v1.5A3 3 0 0 0 8 10.5M16 6h3v1.5a3 3 0 0 1-3 3M12 13.5V17M8.5 20h7M10 17h4"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>'
  };
  var AVC = ['#8C2A2A', '#B07A2A', '#2F4B6E', '#3E6B4F', '#6B3E5E', '#7A5A3A', '#4A5A7A', '#9A4A3A'];
  function av(name, size, ring) {
    name = name || '?'; var c = AVC[Array.from(name).reduce(function (a, ch) { return a + ch.charCodeAt(0); }, 0) % AVC.length];
    var txt = size > 26 ? name.slice(1, 3) || name : name.slice(1, 2) || name;
    return '<span class="t2-av" style="width:' + size + 'px;height:' + size + 'px;background:' + c + ';font-size:' + Math.round(size * (size > 26 ? .36 : .46)) + 'px;' + (ring ? 'box-shadow:0 0 0 2px #fff,0 0 0 3.5px ' + ring + ';' : '') + '">' + esc(txt) + '</span>';
  }
  /* ---------- 수능 D-day (선생님은 고3 기준 = 다가오는 수능) ---------- */
  var CSAT = { 2026: '2026-11-19', 2027: '2027-11-18', 2028: '2028-11-16' };
  function csatOf(y) { if (CSAT[y]) return CSAT[y]; var d = new Date(y, 10, 1), f = 1 + ((4 - d.getDay() + 7) % 7); return y + '-11-' + p2(f + 14); }
  function dday() {
    var td = ymd(kst()), y = +td.slice(0, 4), ds = csatOf(y); if (ds < td) { y++; ds = csatOf(y); }
    var n = Math.round((new Date(ds + 'T00:00:00+09:00') - new Date(td + 'T00:00:00+09:00')) / 864e5);
    var pp = ds.split('-'), wd = ['일', '월', '화', '수', '목', '금', '토'][new Date(+pp[0], +pp[1] - 1, +pp[2]).getDay()];
    return { n: n, label: (y + 1) + '학년도 수능', date: pp[0] + '. ' + (+pp[1]) + '. ' + (+pp[2]) + ' (' + wd + ')', confirmed: !!CSAT[y] };
  }
  /* ---------- 시간표 ---------- */
  function loadTT() {
    if (T.tt && Date.now() - T.tt.at < 600000) return Promise.resolve(T.tt.blocks);
    var f = F(), def = (window.MPCore && window.MPCore.TT_DEFAULT) || [];
    return f.getDoc(f.doc(f.db, 'timetables', f.me().branch)).then(function (d) {
      var b = d.exists() && Array.isArray(d.data().blocks) && d.data().blocks.length ? d.data().blocks : def;
      T.tt = { at: Date.now(), blocks: b }; return b;
    }).catch(function () { T.tt = { at: Date.now(), blocks: def }; return def; });
  }
  function nowBlock(blocks) {
    var m = nowM(), cur = null, next = null;
    (blocks || []).forEach(function (b) { var s = toM(b.s), e = toM(b.e); if (s <= m && m < e) cur = b; if (s > m && (!next || s < toM(next.s))) next = b; });
    return { cur: cur, next: next };
  }
  /* ---------- 데이터 ---------- */
  function load(force) {
    if (T.loading) return T.loading;
    if (!force && T.data && Date.now() - T.at < 60000) return Promise.resolve(T.data);
    var f = F(), me = f.me(), br = me.branch, k = kst(), td = ymd(k), pd = f.plannerDate ? f.plannerDate() : td;
    var mine = function (x) { return !x.branch || x.branch === br; };
    T.loading = Promise.all([
      f.loadStudents(),
      f.getDocs(f.query(f.collection(f.db, 'planners'), f.where('date', '==', pd))),
      f.getDocs(f.query(f.collection(f.db, 'todos'), f.where('date', '==', td))),
      f.getDocs(f.query(f.collection(f.db, 'wordAssign'), f.where('date', '==', td))).catch(function () { return null; }),
      (window.dfApi ? window.dfApi('status', {}).catch(function () { return null; }) : Promise.resolve(null)),
      loadTT(),
      f.getDocs(f.query(f.collection(f.db, 'examSessions'), f.where('status', 'in', ['waiting', 'in_progress', 'break']))).catch(function () { return null; })
    ]).then(function (r) {
      var students = (r[0] || []).filter(function (s) { return !s.graduated && !s.suspended; });
      var byUid = {}; students.forEach(function (s) { byUid[s.uid] = s; });
      var planned = {}; r[1].docs.forEach(function (d) { var x = d.data(); if (!mine(x) || !x.submittedAt) return; var u = x.uid || d.id.split('_')[0]; if (byUid[u]) planned[u] = 1; });
      var now = Date.now(), secs = {}, run = {};
      r[2].docs.forEach(function (d) {
        var t = d.data(); if (!t.uid || !byUid[t.uid]) return;
        var s = t.studyTime ? parseHMS(t.studyTime) : ((t.timerAccumMs || 0) + (t.timerRunning && typeof t.timerStartedAtMs === 'number' && now - t.timerStartedAtMs < 16 * 3600e3 ? now - t.timerStartedAtMs : 0)) / 1000;
        if (s > 0) secs[t.uid] = (secs[t.uid] || 0) + s;
        if (t.timerRunning && typeof t.timerStartedAtMs === 'number' && now - t.timerStartedAtMs < 16 * 3600e3) run[t.uid] = 1;
      });
      /* 시험·평가 응시 중인 학생은 타이머를 안 켜도 '공부 중' (선생님 홈에서 빠지던 문제) */
      var testing = {};
      if (r[6]) r[6].docs.forEach(function (d) { var x = d.data(); if (!mine(x) || !byUid[x.studentUid]) return; if (typeof x.deadlineMs === 'number' && x.deadlineMs < now) return; testing[x.studentUid] = x.status === 'waiting' ? '시험 대기' : '시험 응시 중'; });
      if (r[4] && r[4].testing) Object.keys(r[4].testing).forEach(function (u) { if (byUid[u]) testing[u] = '평가 응시 중'; });
      Object.keys(testing).forEach(function (u) { run[u] = 1; });
      /* 단어 Test (오늘 배정분) */
      var w = { total: 0, done: 0, re: [], miss: [] };
      if (r[3]) {
        var per = {};
        r[3].docs.forEach(function (d) { var a = d.data(); if (!mine(a) || !byUid[a.studentUid]) return; if (a.kind === 'retest') { if (a.status === 'assigned') w.re.push(a.studentUid); return; } var p = per[a.studentUid] || (per[a.studentUid] = { n: 0, d: 0 }); p.n++; if (a.status === 'passed' || a.status === 'failed') p.d++; });
        Object.keys(per).forEach(function (u) { w.total++; if (per[u].d >= per[u].n) w.done++; else w.miss.push(u); });
        w.re = w.re.filter(function (u, i, a) { return a.indexOf(u) === i; });
      }
      /* Daily Finale (학생별 오늘 요일 기준) */
      var df = { total: 0, done: 0, miss: [] };
      var j = r[4];
      if (j && j.students) {
        var DAYS = ['월', '화', '수', '목', '금', '토'];
        j.students.forEach(function (s) {
          if (s.dfOff || !s.dfGrade || !byUid[s.uid]) return;
          var pw = s.pweek || {}; if (pw.before || pw.week !== j.curWeek || pw.dIdx == null || pw.dIdx < 0 || pw.dIdx > 5) return;
          df.total++; if ((j.subs[s.uid] || {})[DAYS[pw.dIdx]]) df.done++; else df.miss.push(s.uid);
        });
      }
      T.data = { students: students, byUid: byUid, planned: planned, secs: secs, run: run, testing: testing, word: w, df: df, blocks: r[5] || [] };
      T.at = Date.now(); T.loading = false; return T.data;
    }).catch(function (e) { T.loading = false; throw e; });
    return T.loading;
  }
  function loadTop() {
    if (T.top && Date.now() - T.topAt < 600000) return Promise.resolve(T.top);
    var f = F(), k = kst(), m = k.getFullYear() + '-' + p2(k.getMonth() + 1), last = new Date(k.getFullYear(), k.getMonth() + 1, 0).getDate();
    return f.getDocs(f.query(f.collection(f.db, 'todos'), f.where('date', '>=', m + '-01'), f.where('date', '<=', m + '-' + p2(last)))).then(function (snap) {
      var by = (T.data && T.data.byUid) || {}, sum = {};
      snap.docs.forEach(function (d) { var t = d.data(); if (!t.uid || !by[t.uid] || !t.studyTime) return; sum[t.uid] = (sum[t.uid] || 0) + parseHMS(t.studyTime); });
      T.top = Object.keys(sum).sort(function (a, b) { return sum[b] - sum[a]; }).slice(0, 5).map(function (u) { return { uid: u, name: by[u].name, secs: sum[u] }; });
      T.topAt = Date.now(); return T.top;
    }).catch(function () { return []; });
  }
  /* ---------- 화면 ---------- */
  function css() {
    if (document.getElementById('t2-css')) return;
    var st = document.createElement('style'); st.id = 't2-css';
    st.textContent = [
      '.t2{display:flex;flex-direction:column;gap:16px;padding-bottom:28px;--ink:#1C1617;--ink2:#4A4042;--ink3:#8E8486;--line:#ECE6E0;--soft:#F4EFEA;--gold:#B8892F;--burg:#7B1D1D;--red:#C0353B;--green:#2D6B4A;--navy:#24405F}',
      '.t2-av{display:inline-grid;place-items:center;border-radius:50%;color:#fff;font-weight:700;flex:none;letter-spacing:-.04em}',
      '.t2-top{display:grid;grid-template-columns:1fr 430px;gap:16px}',
      /* 밤하늘 */
      '.t2-hero{position:relative;min-height:190px;border-radius:24px;overflow:hidden;background:linear-gradient(180deg,#2B0A12 0%,#4A0F1B 55%,#6E1A26 100%);color:#FFF1DE;box-shadow:0 20px 40px -24px rgba(43,10,18,.8)}',
      '.t2-beam{position:absolute;right:-40px;top:-90px;width:720px;height:440px;background:conic-gradient(from 210deg at 85% 8%,transparent 0deg,rgba(255,214,150,.24) 10deg,rgba(255,214,150,.04) 30deg,transparent 40deg);filter:blur(2px);transform-origin:85% 8%;animation:t2bm 7s ease-in-out infinite}',
      '@keyframes t2bm{0%,100%{opacity:.75;transform:rotate(-1.5deg)}50%{opacity:1;transform:rotate(1.5deg)}}',
      '.t2-hz{position:absolute;left:-10%;right:-10%;bottom:-130px;height:200px;border-radius:50%;background:radial-gradient(closest-side,rgba(233,170,120,.3),transparent)}',
      '.t2-st{position:absolute;border-radius:50%;background:#FFE9C4;animation:t2tw ease-in-out infinite}',
      '@keyframes t2tw{0%,100%{opacity:calc(var(--o)*.25)}50%{opacity:var(--o)}}',
      '.t2-sp{position:absolute;width:14px;height:14px;animation:t2sp ease-in-out infinite}',
      '.t2-sp:before,.t2-sp:after{content:"";position:absolute;background:linear-gradient(180deg,transparent,#FFE9C4,transparent)}',
      '.t2-sp:before{left:6.5px;top:0;width:1px;height:14px}.t2-sp:after{top:6.5px;left:0;height:1px;width:14px;background:linear-gradient(90deg,transparent,#FFE9C4,transparent)}',
      '.t2-sp i{position:absolute;left:5px;top:5px;width:4px;height:4px;border-radius:50%;background:#FFF4DE;box-shadow:0 0 8px 2px rgba(255,220,160,.7)}',
      '@keyframes t2sp{0%,100%{opacity:.25;transform:scale(.6) rotate(0)}50%{opacity:1;transform:scale(1.15) rotate(45deg)}}',
      '.t2-shoot{position:absolute;width:90px;height:1.5px;border-radius:1px;background:linear-gradient(90deg,rgba(255,236,200,0),rgba(255,236,200,.95));opacity:0;animation:t2sh 9s cubic-bezier(.25,.6,.4,1) infinite}',
      '@keyframes t2sh{0%{opacity:0;transform:rotate(166deg) translateX(0)}3%{opacity:1}13%{opacity:.9}16%{opacity:0;transform:rotate(166deg) translateX(190px)}100%{opacity:0;transform:rotate(166deg) translateX(190px)}}',
      '@media (prefers-reduced-motion:reduce){.t2-beam,.t2-st,.t2-sp,.t2-shoot{animation:none}.t2-shoot{display:none}}',
      '.t2-in{position:relative;z-index:2;display:flex;align-items:center;gap:28px;padding:24px 28px;min-height:190px}',
      '.t2-msg{flex:1;min-width:0}',
      '.t2-msg .d{font-size:12.5px;opacity:.72;font-weight:600}',
      '.t2-msg h2{font-size:24px;font-weight:800;letter-spacing:-.05em;line-height:1.32;margin:8px 0 0;color:#FFF1DE}',
      '.t2-msg h2 em{font-style:normal;color:#9FE0B8}.t2-msg h2 i{font-style:normal;color:#FFB4A8}',
      '.t2-dd{padding-left:28px;border-left:1px solid rgba(255,241,222,.16)}',
      '.t2-dd .k{font-size:12px;color:#E9CC92;font-weight:700;display:flex;align-items:center;gap:6px;white-space:nowrap}',
      '.t2-dd .n{font:700 48px/1 Inter,system-ui,sans-serif;letter-spacing:-.05em;margin-top:6px;background:linear-gradient(180deg,#FFF6E6,#E9C98E);-webkit-background-clip:text;background-clip:text;color:transparent}',
      '.t2-dd .s{font-size:12px;opacity:.7;margin-top:5px;white-space:nowrap}',
      '.t2-nw{text-align:right;padding-left:26px;border-left:1px solid rgba(255,241,222,.16);min-width:120px}',
      '.t2-nw .a{font-size:11px;opacity:.65}.t2-nw .b{font-size:20px;font-weight:800;margin-top:2px;white-space:nowrap}',
      '.t2-nw .bar{width:96px;height:6px;border-radius:3px;background:rgba(255,255,255,.18);margin:9px 0 0 auto;overflow:hidden}.t2-nw .bar u{display:block;height:100%;background:#E9CC92;border-radius:3px}',
      '.t2-nw .c{font:600 11.5px Inter,system-ui,sans-serif;color:#E9CC92;margin-top:6px}',
      /* 골드 링 카드 */
      '.t2-rings{display:flex;align-items:center;padding:18px 16px;border-radius:24px;background:linear-gradient(180deg,#FFFDF9,#FFF8EE);box-shadow:0 18px 34px -22px rgba(70,20,20,.55),inset 0 1px 0 #fff,0 0 0 1px rgba(184,137,47,.18)}',
      '.t2-att{width:112px;padding:0 12px 0 6px;border-right:1px dashed rgba(184,137,47,.35);flex:none}',
      '.t2-att .a{font-size:11.5px;color:var(--ink3);font-weight:700}',
      '.t2-att .b{font:600 32px/1 Inter,system-ui,sans-serif;letter-spacing:-.05em;margin-top:5px;color:var(--ink)}.t2-att .b small{font-size:14px;color:var(--ink3);font-weight:500}',
      '.t2-att .c{font-size:11px;color:var(--green);font-weight:700;margin-top:7px;line-height:1.4}',
      '.t2-rs{flex:1;display:flex;justify-content:space-around}',
      '.t2-r{display:flex;flex-direction:column;align-items:center;gap:6px;background:none;border:0;cursor:pointer;padding:0;font:inherit}',
      '.t2-r .w{position:relative;width:76px;height:76px}','.t2-r .w svg{width:100%;height:100%}',
      '.t2-r .w .v{position:absolute;inset:0;display:grid;place-items:center;text-align:center;line-height:1.05}',
      '.t2-r .w .v b{font:600 20px Inter,system-ui,sans-serif;color:var(--ink)}.t2-r .w .v small{display:block;font:500 10px Inter,system-ui,sans-serif;color:var(--ink3)}',
      '.t2-r span{font-size:11.5px;font-weight:700;color:var(--ink2);white-space:nowrap}',
      /* 공통 상자 */
      '.t2-box{background:#fff;border:1px solid var(--line);border-radius:22px;padding:18px 20px}',
      '.t2-bh{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:800;color:var(--ink);margin-bottom:8px}',
      '.t2-bh svg{width:17px;height:17px;color:var(--gold)}',
      '.t2-bh .c{font:700 11px/1 Inter,system-ui,sans-serif;color:#fff;background:var(--burg);border-radius:9px;padding:3px 7px}',
      '.t2-bh .r{margin-left:auto;font-size:12px;color:var(--ink3);font-weight:600}',
      '.t2-bh button.r{background:none;border:0;cursor:pointer;font:inherit;font-size:12px;color:var(--ink3);font-weight:700;display:flex;align-items:center;gap:2px}',
      '.t2-bh button.r svg{width:13px;height:13px;color:inherit}',
      /* 하루 시간 축 */
      '.t2-day{padding:16px 24px 8px}',
      '.t2-lgd{margin-left:auto;display:flex;gap:14px;font-size:11.5px;color:var(--ink3);font-weight:600}.t2-lgd i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}',
      '.t2-track{position:relative;height:96px;margin:0 14px}',
      '.t2-rail{position:absolute;left:0;right:0;top:56px;height:10px;border-radius:5px;background:var(--soft)}',
      '.t2-seg{position:absolute;top:56px;height:10px;border-radius:5px;background:#E4DBD2}',
      '.t2-done{position:absolute;left:0;top:56px;height:10px;border-radius:5px;background:linear-gradient(90deg,#D9BF8C,var(--gold))}',
      '.t2-now{position:absolute;top:50px;width:2px;height:22px;background:var(--gold)}',
      '.t2-now:before{content:"";position:absolute;top:2px;left:-5px;width:12px;height:12px;border-radius:50%;background:var(--gold);box-shadow:0 0 0 4px rgba(184,137,47,.2)}',
      '.t2-nowt{position:absolute;top:24px;transform:translateX(-50%);font:700 11px Inter,system-ui,sans-serif;color:#fff;background:var(--gold);border-radius:8px;padding:3px 7px;white-space:nowrap}',
      '.t2-pin{position:absolute;top:0;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;cursor:pointer;background:none;border:0;padding:0}',
      '.t2-pin u{display:block;width:2px;height:20px}',
      '.t2-ticks{position:absolute;left:0;right:0;top:74px;font:500 10.5px Inter,system-ui,sans-serif;color:var(--ink3)}.t2-ticks span{position:absolute;transform:translateX(-50%)}',
      '.t2-evs{display:none;gap:6px;overflow-x:auto;padding:2px 0 8px;scrollbar-width:none}',
      /* 아래 세 칸 */
      '.t2-cols{display:grid;grid-template-columns:1.1fr 1.05fr .75fr;gap:16px;align-items:start}',
      '.t2-stack{position:relative;margin-bottom:22px}',
      '.t2-front{position:relative;z-index:3;background:#fff;border:1px solid var(--line);border-radius:20px;padding:16px;box-shadow:0 16px 30px -18px rgba(60,20,20,.45)}',
      '.t2-ghost{position:absolute;left:12px;right:12px;height:30px;border-radius:0 0 18px 18px;background:#fff;border:1px solid var(--line);border-top:0}',
      '.t2-ql{font-size:11px;font-weight:800;letter-spacing:.02em;display:flex;align-items:center;gap:6px}.t2-ql svg{width:14px;height:14px}',
      '.t2-qt{font-size:16px;font-weight:800;letter-spacing:-.04em;margin-top:8px;display:flex;align-items:center;gap:8px;color:var(--ink)}',
      '.t2-qm{font-size:12.5px;color:var(--ink3);margin-top:4px;line-height:1.5}',
      '.t2-qa{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px}',
      '.t2-b{height:42px;border-radius:13px;display:flex;align-items:center;justify-content:center;gap:6px;font-size:13.5px;font-weight:800;background:var(--soft);color:var(--ink2);border:0;cursor:pointer;font-family:inherit}',
      '.t2-b svg{width:16px;height:16px}.t2-b.pri{background:var(--red);color:#fff;box-shadow:0 8px 16px -8px rgba(192,53,59,.7)}.t2-b.dk{background:var(--ink);color:#fff}',
      '.t2-b:disabled{opacity:.5}',
      '.t2-mini{display:flex;align-items:center;gap:10px;padding:11px 2px;border-top:1px solid var(--line)}.t2-mini:first-child{border-top:0}',
      '.t2-mini .ic{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;flex:none}.t2-mini .ic svg{width:16px;height:16px}',
      '.t2-mini .x{flex:1;min-width:0}.t2-mini .x b{font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink)}.t2-mini .x span{font-size:11.5px;color:var(--ink3);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.t2-go{height:30px;padding:0 12px;border-radius:10px;font-size:12px;font-weight:800;display:flex;align-items:center;background:var(--soft);color:var(--ink2);white-space:nowrap;border:0;cursor:pointer;font-family:inherit}.t2-go.dk{background:var(--ink);color:#fff}',
      '.t2-empty{font-size:13px;color:var(--ink3);padding:14px 4px;text-align:center}',
      '.t2-lane{display:flex;align-items:flex-start;gap:12px;padding:12px 0;border-top:1px solid var(--line)}.t2-lane:first-of-type{border-top:0}',
      '.t2-lane .lb{width:64px;flex:none}.t2-lane .lb b{font:700 20px/1 Inter,system-ui,sans-serif;letter-spacing:-.03em;display:block}.t2-lane .lb span{font-size:11.5px;font-weight:700}',
      '.t2-ppl{display:flex;flex-wrap:wrap;gap:6px;flex:1;min-width:0}',
      '.t2-pc{display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 3px;border-radius:20px;background:var(--soft);font-size:12px;font-weight:700;color:var(--ink);border:0;cursor:pointer;font-family:inherit;max-width:100%}',
      '.t2-pc small{font-weight:600;color:var(--ink3);font-size:11px;white-space:nowrap}',
      '.t2-pc.more{padding:3px 10px;color:var(--ink3)}',
      '.t2-t5{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--line);font-size:12.5px;font-weight:700;color:var(--ink)}',
      '.t2-t5 .rk{width:22px;height:22px;border-radius:7px;display:grid;place-items:center;font:700 11px Inter,system-ui,sans-serif;background:var(--soft);color:var(--ink3)}',
      '.t2-t5 .rk.g{background:var(--gold);color:#fff}.t2-t5 b{margin-left:auto;font:700 12.5px Inter,system-ui,sans-serif}',
      '.t2-legacy{align-self:flex-start;background:none;border:0;color:var(--ink3);font-size:12px;font-weight:700;cursor:pointer;text-decoration:underline;text-underline-offset:3px;font-family:inherit}',
      /* 태블릿·휴대폰 */
      '@media(max-width:1280px){.t2-top{grid-template-columns:1fr}.t2-cols{grid-template-columns:1fr 1fr}.t2-cols>:last-child{grid-column:1/3}}',
      '@media(max-width:820px){.t2-in{flex-wrap:wrap;gap:16px;padding:20px}.t2-msg{flex-basis:100%}.t2-msg h2{font-size:21px}.t2-dd{padding-left:0;border-left:0}.t2-dd .n{font-size:40px}.t2-nw{margin-left:auto}.t2-cols{grid-template-columns:1fr}.t2-cols>:last-child{grid-column:auto}.t2-lgd{display:none}.t2-pin{display:none}.t2-evs{display:flex}.t2-track{height:80px}.t2-rail,.t2-seg,.t2-done{top:42px}.t2-now{top:36px}.t2-nowt{top:10px}.t2-ticks{top:60px}.t2-r .w{width:60px;height:60px}.t2-r .w .v b{font-size:16px}.t2-r span{font-size:10.5px}.t2-att{width:84px;padding-right:8px}.t2-att .b{font-size:26px}.t2-rings{padding:14px 8px}.t2-rs{gap:4px}}'
    ].join('\n');
    document.head.appendChild(st);
  }
  function stars(n, glow) {
    var h = '', r = function (a, b) { return a + Math.random() * (b - a); };
    for (var i = 0; i < n; i++) {
      var sz = [1, 1, 1.2, 1.5, 1.5, 2, 2.4][Math.floor(Math.random() * 7)];
      h += '<i class="t2-st" style="left:' + r(0, 100).toFixed(1) + '%;top:' + r(3, 96).toFixed(1) + '%;width:' + sz + 'px;height:' + sz + 'px;--o:' + r(.45, 1).toFixed(2) + ';animation-duration:' + r(2.2, 5.5).toFixed(2) + 's;animation-delay:-' + r(0, 5).toFixed(2) + 's;' + (sz >= 2 ? 'box-shadow:0 0 ' + Math.round(sz * 3) + 'px ' + (sz * .8).toFixed(1) + 'px rgba(255,226,170,.55)' : '') + '"></i>';
    }
    for (var j = 0; j < glow; j++) h += '<span class="t2-sp" style="left:' + r(4, 92).toFixed(1) + '%;top:' + r(8, 80).toFixed(1) + '%;animation-duration:' + r(3, 6).toFixed(2) + 's;animation-delay:-' + r(0, 5).toFixed(2) + 's"><i></i></span>';
    h += '<span class="t2-shoot" style="top:6px;left:62%"></span><span class="t2-shoot" style="top:2px;left:30%;animation-duration:11s;animation-delay:-4.5s"></span>';
    return h;
  }
  function ring(v, t, c1, c2, id, size) {
    size = size || 76; var sw = 6.5, r = (size - sw) / 2 - 2, C = 2 * Math.PI * r, p = t ? Math.min(1, v / t) : 0;
    var ang = -Math.PI / 2 + 2 * Math.PI * p, ex = size / 2 + r * Math.cos(ang), ey = size / 2 + r * Math.sin(ang), c = size / 2;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true"><defs><linearGradient id="t2g' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + c1 + '"/><stop offset="1" stop-color="' + c2 + '"/></linearGradient></defs>'
      + '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="#F2E9DD" stroke-width="' + sw + '"/>'
      + '<circle cx="' + c + '" cy="' + c + '" r="' + (r - 6.5) + '" fill="none" stroke="rgba(184,137,47,.25)" stroke-width=".8" stroke-dasharray="1 3"/>'
      + (p > 0 ? '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="url(#t2g' + id + ')" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + (C * p).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 ' + c + ' ' + c + ')"/>' : '')
      + '<circle cx="' + ex.toFixed(1) + '" cy="' + ey.toFixed(1) + '" r="4.2" fill="#fff" stroke="' + c2 + '" stroke-width="2"/></svg>';
  }
  function names(uids, by, n) { var a = uids.map(function (u) { return (by[u] || {}).name || ''; }).filter(Boolean); return a.slice(0, n || 3).join(' · ') + (a.length > (n || 3) ? ' 외 ' + (a.length - (n || 3)) + '명' : ''); }
  function commentBadge() { var el = document.querySelector('#tsb-15 .tcm-badge,#tnav-15 .tcm-badge'); return el && el.style.display !== 'none' ? (parseInt(el.textContent, 10) || 0) : 0; }

  function queue(D, g, pend) {
    var by = D.byUid, q = [];
    g.late.forEach(function (x) { q.push({ lv: 'late', name: x.name, title: x.name + ' 학생이 ' + x.lateMin + '분째 안 왔어요', meta: x.academy + ' · ' + x.outE + ' 복귀 예정이었어요', acts: [['ret', x.id, '복귀 처리', 'pri', 'door'], ['rev', x.id, '자세히 보기', '', 'eye']] }); });
    pend.forEach(function (x) { q.push({ lv: 'appr', name: x.name, title: x.name + ' · ' + (x.kind === 'absent' ? '결석 신청' : x.kind === 'regular' ? '학원 일정 신청' : '외출 신청'), meta: x.academy + (x.desc ? ' · ' + x.desc : ''), acts: [['rev', x.id, '검토하기', 'dk', 'check']] }); });
    var cb = commentBadge(); if (cb) q.push({ lv: 'reply', title: '코멘트 답장 ' + cb + '건', meta: '학생이 코멘트에 답장했어요', acts: [['tab', 15, '답장 보기', 'dk', 'reply']] });
    if (D.word.re.length) q.push({ lv: 'word', title: '단어 재시험 대기 ' + D.word.re.length + '명', meta: names(D.word.re, by), acts: [['tab', 14, '보기', '', 'abc']] });
    var noPlan = D.students.filter(function (s) { return !D.planned[s.uid] && !isAbs(g, s.uid); }).map(function (s) { return s.uid; });
    if (noPlan.length) q.push({ lv: 'plan', title: '오늘 플래너 아직 안 낸 학생 ' + noPlan.length + '명', meta: names(noPlan, by), acts: [['tab', 1, '플래너 보기', '', 'doc']] });
    if (D.df.miss.length) q.push({ lv: 'df', title: 'Daily Finale 오늘 아직 안 낸 학생 ' + D.df.miss.length + '명', meta: names(D.df.miss, by), acts: [['tab', 20, '제출 현황', '', 'book']] });
    return q;
  }
  function isAbs(g, uid) { return g.abs.some(function (x) { return x.uid === uid; }); }
  var LV = { late: ['급함 · 복귀 늦음', 'var(--red)', '#FBE5E3', 'alert'], appr: ['승인 · 외출·결석 신청', 'var(--burg)', '#F6E6E3', 'door'], reply: ['답장 · 코멘트', 'var(--ink2)', '#EEE8E2', 'reply'], df: ['확인 · Daily Finale', 'var(--navy)', '#E4EBF3', 'book'], word: ['확인 · 단어 Test', 'var(--navy)', '#E4EBF3', 'abc'], plan: ['확인 · 플래너', '#8A6418', '#F7EDD8', 'doc'] };
  function actBtn(a, cls) { return '<button type="button" class="' + cls + ' ' + (a[3] || '') + '" data-t2="' + a[0] + '" data-v="' + esc(a[1]) + '">' + SVG(IC[a[4]] || IC.chev, 16, 2.1) + esc(a[2]) + '</button>'; }

  function render() {
    var c = document.getElementById('t2'); if (!c) return;
    var D = T.data; if (!D) return;
    var g = window.OGX && OGX.ready() ? OGX.groups() : { late: [], out: [], abs: [], next: [], gone: [], back: 0 };
    var pend = window.OGX && OGX.ready() ? OGX.pending() : [];
    var by = D.byUid, N = D.students.length, k = kst(), m = nowM();
    var outU = {}; g.late.concat(g.out).forEach(function (x) { outU[x.uid] = x; });
    var goneU = {}; g.gone.forEach(function (x) { goneU[x.uid] = x; });
    var absU = {}; g.abs.forEach(function (x) { absU[x.uid] = x; });
    var started = D.students.filter(function (s) { return D.planned[s.uid] || D.secs[s.uid] > 0 || D.run[s.uid]; });
    var running = D.students.filter(function (s) { return D.run[s.uid] && !outU[s.uid]; });
    /* 상단 문장 */
    var h2 = '지금 <em>' + running.length + '명</em>이 공부 중';
    if (g.late.length) h2 += ',<br><i>' + esc(g.late[0].name) + '</i> 학생 ' + g.late[0].lateMin + '분째 복귀 전' + (g.late.length > 1 ? ' 외 ' + (g.late.length - 1) + '명' : '');
    else if (g.out.length) h2 += ',<br><i>' + g.out.length + '명</i> 외출 중';
    else if (g.abs.length) h2 += ',<br>오늘 결석 <i>' + g.abs.length + '명</i>';
    else h2 += '이에요';
    var dd = dday(), nb = nowBlock(D.blocks), nw = '';
    if (nb.cur) { var s0 = toM(nb.cur.s), e0 = toM(nb.cur.e), pct = Math.round((m - s0) / Math.max(1, e0 - s0) * 100); nw = '<div class="a">지금</div><div class="b">' + esc(nb.cur.label || '') + '</div><div class="bar"><u style="width:' + pct + '%"></u></div><div class="c">' + (e0 - m) + '분 남음</div>'; }
    else if (nb.next) nw = '<div class="a">다음</div><div class="b">' + esc(nb.next.label || '') + '</div><div class="c">' + esc(nb.next.s) + ' 시작</div>';
    else nw = '<div class="a">오늘 일정</div><div class="b">끝</div>';
    var wd = ['일', '월', '화', '수', '목', '금', '토'][k.getDay()];
    var hero = '<section class="t2-hero" aria-label="오늘 요약"><div class="t2-beam"></div>' + (T.starHtml || (T.starHtml = stars(170, 6))) + '<div class="t2-hz"></div><div class="t2-in">'
      + '<div class="t2-msg"><div class="d">' + (k.getMonth() + 1) + '월 ' + k.getDate() + '일 ' + wd + '요일</div><h2>' + h2 + '</h2></div>'
      + '<div class="t2-dd"><div class="k">' + SVG(IC.flame, 14, 2) + esc(dd.label) + '까지</div><div class="n">' + (dd.n > 0 ? 'D-' + dd.n : 'D-DAY') + '</div><div class="s">' + esc(dd.date) + (dd.confirmed ? '' : ' 예정') + '</div></div>'
      + '<div class="t2-nw">' + nw + '</div></div></section>';
    /* 골드 링 */
    var GC = [['#7FC49A', '#2D6B4A'], ['#D7737A', '#7B1D1D'], ['#EDD39C', '#B8892F']];
    var rs = [['플래너', Object.keys(D.planned).filter(function (u) { return by[u]; }).length, N, 1], ['Daily Finale', D.df.done, D.df.total, 20], ['단어 Test', D.word.done, D.word.total, 20]];
    var rings = '<section class="t2-rings" aria-label="오늘 제출"><div class="t2-att"><div class="a">오늘 시작</div><div class="b">' + started.length + '<small>/' + N + '</small></div><div class="c">' + (g.abs.length ? '결석 ' + g.abs.length : '결석 0') + ' · 외출 ' + (g.out.length + g.late.length) + '</div></div><div class="t2-rs">'
      + rs.map(function (x, i) { return '<button type="button" class="t2-r" data-t2="tab" data-v="' + x[3] + '" title="' + x[0] + ' 보기"><div class="w">' + ring(x[1], x[2], GC[i][0], GC[i][1], i) + '<div class="v"><div><b>' + x[1] + '</b><small>/ ' + x[2] + '</small></div></div></div><span>' + x[0] + '</span></button>'; }).join('') + '</div></section>';
    /* 하루 시간 축 */
    var blocks = D.blocks || [], t0 = blocks.length ? Math.min.apply(null, blocks.map(function (b) { return toM(b.s); })) : 8 * 60 + 40, t1 = blocks.length ? Math.max.apply(null, blocks.map(function (b) { return toM(b.e); })) : 22 * 60;
    var X = function (t) { var v = (toM(t) - t0) / Math.max(1, t1 - t0) * 100; return Math.max(0, Math.min(100, v)); };
    var segs = blocks.filter(function (b) { return (b.type || 'class') === 'class'; }).map(function (b) { return '<i class="t2-seg" style="left:' + X(b.s).toFixed(2) + '%;width:' + (X(b.e) - X(b.s)).toFixed(2) + '%"></i>'; }).join('');
    var nowP = Math.max(0, Math.min(100, (m - t0) / Math.max(1, t1 - t0) * 100));
    var ev = [];
    g.next.forEach(function (x) { ev.push({ t: x.outS, n: x.name, c: 'var(--gold)', l: x.early ? '조퇴' : '외출', id: x.id }); });
    g.out.forEach(function (x) { if (!x.early) ev.push({ t: x.outE, n: x.name, c: 'var(--burg)', l: '복귀', id: x.id }); });
    g.late.forEach(function (x) { ev.push({ t: x.outE, n: x.name, c: 'var(--red)', l: '복귀 늦음', id: x.id }); });
    ev.sort(function (a, b) { return toM(a.t) - toM(b.t); });
    var tk = []; var step = 3 * 60; for (var tt = Math.ceil(t0 / 60) * 60; tt < t1; tt += step) tk.push(tt); tk = [t0].concat(tk.filter(function (x) { return x - t0 > 50 && t1 - x > 50; })).concat([t1]);
    var day = '<section class="t2-box t2-day" aria-label="오늘 하루"><div class="t2-bh">오늘 하루<span style="font-size:12px;color:var(--ink3);font-weight:600">· 외출·복귀 일정 ' + ev.length + '</span><div class="t2-lgd"><span><i style="background:var(--red)"></i>복귀 늦음</span><span><i style="background:var(--burg)"></i>복귀 예정</span><span><i style="background:var(--gold)"></i>외출·조퇴 예정</span></div></div>'
      + '<div class="t2-track"><div class="t2-rail"></div>' + segs + '<div class="t2-done" style="width:' + nowP.toFixed(2) + '%"></div><div class="t2-now" style="left:' + nowP.toFixed(2) + '%"></div><div class="t2-nowt" style="left:' + Math.max(4, nowP).toFixed(2) + '%">지금 ' + p2(k.getHours()) + ':' + p2(k.getMinutes()) + '</div>'
      + ev.map(function (e) { return '<button type="button" class="t2-pin" style="left:' + X(e.t).toFixed(2) + '%" data-t2="rev" data-v="' + esc(e.id) + '" title="' + esc(e.t + ' ' + e.n + ' ' + e.l) + '">' + av(e.n, 30, e.c) + '<u style="background:' + e.c + '"></u></button>'; }).join('')
      + '<div class="t2-ticks">' + tk.map(function (t) { return '<span style="left:' + ((t - t0) / Math.max(1, t1 - t0) * 100).toFixed(2) + '%">' + p2(Math.floor(t / 60)) + ':' + p2(t % 60) + '</span>'; }).join('') + '</div></div>'
      + '<div class="t2-evs">' + ev.map(function (e) { return '<button type="button" class="t2-pc" style="background:#fff;border:1px solid var(--line);flex:none" data-t2="rev" data-v="' + esc(e.id) + '"><span style="width:8px;height:8px;border-radius:50%;background:' + e.c + ';margin-left:7px"></span><b style="font:700 11.5px Inter,system-ui,sans-serif">' + esc(e.t) + '</b>' + esc(e.n) + '<small style="' + (e.l === '복귀 늦음' ? 'color:var(--red)' : '') + '">' + e.l + '</small></button>'; }).join('') + '</div></section>';
    /* 처리할 일 */
    var q = queue(D, g, pend), qh;
    if (!q.length) qh = '<div class="t2-box"><div class="t2-empty">지금 처리할 일이 없어요 ✨</div></div>';
    else {
      var f0 = q[0], L = LV[f0.lv];
      qh = '<div class="t2-stack"><div class="t2-front"><div class="t2-ql" style="color:' + L[1] + '">' + SVG(IC[L[3]], 14, 2.2) + L[0] + '<span style="margin-left:auto;color:var(--ink3);font-weight:600">1 / ' + q.length + '</span></div>'
        + '<div class="t2-qt">' + (f0.name ? av(f0.name, 30) : '') + esc(f0.title) + '</div><div class="t2-qm">' + esc(f0.meta) + '</div>'
        + '<div class="t2-qa" style="' + (f0.acts.length < 2 ? 'grid-template-columns:1fr' : '') + '">' + f0.acts.map(function (a) { return actBtn(a, 't2-b'); }).join('') + '</div></div>'
        + (q.length > 1 ? '<div class="t2-ghost" style="bottom:-10px;z-index:2"></div><div class="t2-ghost" style="bottom:-19px;left:24px;right:24px;z-index:1;opacity:.7"></div>' : '') + '</div>'
        + (q.length > 1 ? '<div class="t2-box" style="padding-top:8px;padding-bottom:8px">' + q.slice(1).map(function (x) { var l = LV[x.lv], a = x.acts[0]; return '<div class="t2-mini"><span class="ic" style="background:' + l[2] + ';color:' + l[1] + '">' + SVG(IC[l[3]], 16) + '</span><div class="x"><b>' + esc(x.title) + '</b><span>' + esc(x.meta) + '</span></div><button type="button" class="t2-go ' + (x.lv === 'appr' || x.lv === 'late' ? 'dk' : '') + '" data-t2="' + a[0] + '" data-v="' + esc(a[1]) + '">' + esc(a[2]) + '</button></div>'; }).join('') + '</div>' : '');
    }
    /* 학생 상태 */
    var lanes = [
      ['공부 중', 'var(--green)', running.map(function (s) { return [s, (D.testing || {})[s.uid] || hms(D.secs[s.uid] || 0)]; })],
      ['외출', 'var(--burg)', g.late.map(function (x) { return [by[x.uid] || { name: x.name, uid: x.uid }, x.lateMin + '분 늦음', 1]; }).concat(g.out.map(function (x) { return [by[x.uid] || { name: x.name, uid: x.uid }, x.early ? '조퇴' : '~' + x.outE]; }))],
      ['결석', 'var(--navy)', g.abs.map(function (x) { return [by[x.uid] || { name: x.name, uid: x.uid }, x.academy]; })],
      ['쉬는 중', 'var(--gold)', D.students.filter(function (s) { return !D.run[s.uid] && !outU[s.uid] && !absU[s.uid] && !goneU[s.uid] && (D.secs[s.uid] > 0); }).map(function (s) { return [s, hms(D.secs[s.uid] || 0)]; })],
      ['아직', 'var(--ink3)', D.students.filter(function (s) { return !D.run[s.uid] && !outU[s.uid] && !absU[s.uid] && !goneU[s.uid] && !(D.secs[s.uid] > 0); }).map(function (s) { return [s, D.planned[s.uid] ? '플래너 제출' : '']; })],
      ['조퇴', '#6B5E60', g.gone.map(function (x) { return [by[x.uid] || { name: x.name, uid: x.uid }, x.outS]; })]
    ].filter(function (l) { return l[2].length; });
    var LIM = 9;
    var st = '<section class="t2-box" aria-label="학생 상태"><div class="t2-bh">학생 상태<span class="r">' + N + '명</span></div>' + lanes.map(function (l) {
      return '<div class="t2-lane"><div class="lb"><b style="color:' + l[1] + '">' + l[2].length + '</b><span style="color:' + l[1] + '">' + l[0] + '</span></div><div class="t2-ppl">'
        + l[2].slice(0, LIM).map(function (p) { return '<button type="button" class="t2-pc" data-t2="stu" data-v="' + esc(p[0].uid) + '" title="' + esc(p[0].name) + ' 학생 페이지 열기">' + av(p[0].name, 24) + esc(p[0].name) + (p[1] ? '<small style="' + (p[2] ? 'color:var(--red)' : '') + '">' + esc(p[1]) + '</small>' : '') + '</button>'; }).join('')
        + (l[2].length > LIM ? '<span class="t2-pc more">+' + (l[2].length - LIM) + '</span>' : '') + '</div></div>';
    }).join('') + '</section>';
    var top = '<section class="t2-box" aria-label="이달 순공"><div class="t2-bh">' + SVG(IC.trophy, 17) + '이달 순공 TOP 5</div>' + (T.top ? (T.top.length ? T.top.map(function (x, i) { return '<div class="t2-t5"><span class="rk' + (i ? '' : ' g') + '">' + (i + 1) + '</span>' + av(x.name, 24) + esc(x.name) + '<b>' + Math.floor(x.secs / 3600) + 'h ' + p2(Math.floor(x.secs % 3600 / 60)) + 'm</b></div>'; }).join('') : '<div class="t2-empty">이번 달 기록이 아직 없어요</div>') : '<div class="t2-empty">불러오는 중…</div>') + '</section>';
    c.innerHTML = '<div class="t2-top">' + hero + rings + '</div>' + day
      + '<div class="t2-cols"><div><div class="t2-bh" style="margin:2px 4px 12px">처리할 일' + (q.length ? '<span class="c">' + q.length + '</span>' : '') + '<span class="r">급한 것부터</span></div>' + qh + '</div>' + st + top + '</div>'
      + '<button type="button" class="t2-legacy" data-t2="legacy">예전 학생현황 카드 보기</button>';
  }
  function onClick(e) {
    var b = e.target.closest('[data-t2]'); if (!b) return;
    var a = b.getAttribute('data-t2'), v = b.getAttribute('data-v');
    if (a === 'tab') window.teacherTab(+v);
    else if (a === 'rev') { if (window.OGX) OGX.review(v); }
    else if (a === 'ret') { b.disabled = true; OGX.ret(v).then(function () { render(); }, function (er) { b.disabled = false; alert('복귀 처리 실패: ' + er.message); }); }
    else if (a === 'stu') { if (window.openStudentPage) window.openStudentPage(v); else if (window.goToStudentComment) window.goToStudentComment(v); }
    else if (a === 'legacy') { T.legacy = true; window.teacherTab(0); }
  }
  function mount(c) {
    css();
    c.innerHTML = '<div class="dt-header dt-only" style="display:none"></div><div class="teacher-content-inner" style="padding-top:18px"><div class="t2" id="t2"><div class="t2-empty">오늘 현황을 불러오는 중…</div></div></div>';
    var host = document.getElementById('t2');
    host.addEventListener('click', onClick);
    if (T.data) render();
    load(!T.data).then(function () { render(); return loadTop(); }).then(function () { render(); }).catch(function (e) { if (host) host.innerHTML = '<div class="t2-empty">불러오지 못했어요: ' + esc(e.message) + ' <button class="t2-go dk" onclick="teacherTab(0)">다시</button></div>'; });
    if (T.timer) clearInterval(T.timer);
    T.timer = setInterval(function () {
      if (!document.getElementById('t2')) { clearInterval(T.timer); T.timer = null; return; }
      load(true).then(render).catch(function () { });
    }, 60000);
  }
  function hook() {
    if (!window.renderTeacher || !window.MP_FB || window.renderTeacher._t2) return false;
    var _rt = window.renderTeacher;
    window.renderTeacher = function (i) {
      if (i !== 0 || T.legacy) { T.legacy = false; return _rt.apply(this, arguments); }
      try { _rt.call(this, -1); } catch (e) { }
      var c = document.getElementById('teacher-content'); if (!c) return;
      mount(c);
    };
    window.renderTeacher._t2 = true;
    if (window.OGX) OGX.on(function () { if (document.getElementById('t2') && T.data) render(); });
    return true;
  }
  window.T2 = { load: load, get: function () { return T.data; }, av: av, ring: ring, dday: dday };
  (function wait(n) { if (!hook() && n < 400) setTimeout(function () { wait(n + 1); }, 50); })(0);
})();
