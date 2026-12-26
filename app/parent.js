/* ============================================================
 * MONO PLANNER — 학부모 화면 (role: 'parent')
 *  - 데이터는 /api/login-lookup (action: parentData)이 연결된 자녀 것만 돌려줌
 *  - 탭: 홈 · 학습 · 성적 · 소통 · 더보기
 * ============================================================ */
(function () {
  'use strict';
  var P = { data: null, tab: 'home', child: null, loading: false, at: 0 };
  var SUBJ = { ko: '국어', en: '영어', ma: '수학', hi: '한국사', sc: '과학탐구', so: '사회탐구', ex1: '탐구1', ex2: '탐구2' };
  var SUBJ_COL = { ko: '#2F5D8C', en: '#1B6B3A', ma: '#C2611F', hi: '#B8841A', sc: '#6B3FA0', so: '#B91C1C' };
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function secOf(t) { if (!t) return 0; var p = String(t).split(':'); return (parseInt(p[0], 10) || 0) * 3600 + (parseInt(p[1], 10) || 0) * 60 + (parseInt(p[2], 10) || 0); }
  function hm(sec) { var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h + ':' + (m < 10 ? '0' : '') + m; }
  function hmK(sec) { var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return (h ? h + '시간 ' : '') + m + '분'; }
  function addDays(ds, n) { var d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function dowOf(ds) { return new Date(ds + 'T00:00:00Z').getUTCDay(); }
  function mdK(ds) { var p = String(ds).split('-'); return (+p[1]) + '월 ' + (+p[2]) + '일'; }
  function kst(ms) { return new Date((ms || Date.now()) + (9 * 60 + new Date().getTimezoneOffset()) * 60000); }
  function clock(ms) { var k = kst(ms); return (k.getHours() < 10 ? '0' : '') + k.getHours() + ':' + (k.getMinutes() < 10 ? '0' : '') + k.getMinutes(); }
  function ago(ms) {
    if (!ms) return '';
    var d = Math.floor((Date.now() - ms) / 60000);
    if (d < 1) return '방금'; if (d < 60) return d + '분 전';
    if (d < 1440) return Math.floor(d / 60) + '시간 전';
    if (d < 2880) return '어제';
    var k = kst(ms); return (k.getMonth() + 1) + '월 ' + k.getDate() + '일';
  }
  function subjName(k) { return SUBJ[k] || k || '기타'; }

  /* ---------- 아이콘 (선 아이콘, currentColor) ---------- */
  var IC = {
    home: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    chart: '<path d="M5 19V10M10 19V5M15 19v-7M20 19H4"/>',
    msg: '<path d="M5 6h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3v-3H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z"/>',
    more: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
    refresh: '<path d="M19 12a7 7 0 1 1-2.05-4.95M19 5v4h-4"/>',
    note: '<path d="M7 4h10a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 9h6M9 13h6M9 17h3"/>',
    star: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
    book: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v14H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19"/>',
    cal: '<rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    out: '<path d="M14 5h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h9"/>',
    user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c1.3-3.3 4-5 7-5s5.7 1.7 7 5"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2.2 2.2 0 0 0 4 0"/>',
    send: '<path d="M4 12 20 4l-6 16-2.5-6.5z"/>',
    walk: '<circle cx="13" cy="4.5" r="1.6"/><path d="m9.5 21 2.2-6.2 2.8 2.4V21M11.7 14.8l.8-5.3-3.2 1.6-1 3M12.5 9.5l2.3 2.6 3 .7"/>'
  };
  function ico(n, sz) { return '<svg width="' + (sz || 20) + '" height="' + (sz || 20) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[n] + '</svg>'; }

  /* ---------- 스타일 ---------- */
  function css() {
    if (document.getElementById('pa-css')) return;
    var st = document.createElement('style'); st.id = 'pa-css';
    st.textContent = [
      '#screen-parent{background:var(--bg);min-height:100vh;min-height:100dvh}',
      '#screen-parent.active{display:block}',
      '.pa-wrap{max-width:560px;margin:0 auto;padding:0 16px calc(96px + env(safe-area-inset-bottom,0px));box-sizing:border-box}',
      '.pa-top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:10px;padding:calc(10px + env(safe-area-inset-top,0px)) 0 10px;background:var(--bg)}',
      '.pa-logo{height:26px;width:auto;display:block}',
      '.pa-brand{font-family:"Noto Serif KR",serif;font-weight:700;font-size:15px;color:var(--burg);letter-spacing:.2px}',
      '.pa-kid{margin-left:auto;display:flex;align-items:center;gap:6px;height:34px;padding:0 12px 0 6px;border-radius:17px;border:1px solid var(--border);background:var(--surface);font:inherit;font-size:13px;font-weight:600;color:var(--tx1);cursor:pointer}',
      '.pa-kid i{width:24px;height:24px;border-radius:50%;background:linear-gradient(135deg,#D4A04A,#B8841A);color:#fff;font-style:normal;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center}',
      '.pa-ibtn{width:34px;height:34px;border-radius:50%;border:1px solid var(--border);background:var(--surface);color:var(--tx2);display:flex;align-items:center;justify-content:center;cursor:pointer;flex:none}',
      '.pa-ibtn.spin svg{animation:paspin .9s linear infinite}@keyframes paspin{to{transform:rotate(360deg)}}',
      '.pa-col{display:flex;flex-direction:column;gap:12px;padding-top:4px}',
      '.pa-hello{display:flex;flex-direction:column;gap:3px;padding:4px 2px 2px}',
      '.pa-hello span{font-size:12.5px;color:var(--tx3)}',
      '.pa-hello b{font-size:20px;line-height:1.4;color:var(--tx1);text-wrap:balance}',
      '.pa-card{background:var(--surface);border-radius:16px;box-shadow:0 0 0 1px rgba(123,29,29,.08),0 8px 20px -14px rgba(110,45,45,.35);padding:14px 16px}',
      '.pa-h{display:flex;align-items:center;gap:7px;margin-bottom:10px;color:var(--tx1)}',
      '.pa-h b{font-size:14px}.pa-h svg{color:var(--burg)}',
      '.pa-h .r{margin-left:auto;font-size:12px;color:var(--tx3);font-weight:500}',
      '.pa-ring{display:flex;align-items:center;gap:16px}',
      '.pa-ringbox{position:relative;width:108px;height:108px;flex:none}',
      '.pa-ringbox div{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}',
      '.pa-ringbox b{font-size:21px;color:var(--tx1);font-variant-numeric:tabular-nums}.pa-ringbox span{font-size:10.5px;color:var(--tx3)}',
      '.pa-facts{display:flex;flex-direction:column;gap:7px;min-width:0}',
      '.pa-facts span{font-size:13px;color:var(--tx2);line-height:1.45}',
      '.pa-up{color:var(--green)}.pa-down{color:var(--red)}',
      '.pa-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '.pa-mini{display:flex;flex-direction:column;gap:2px;padding:13px 14px;cursor:pointer;border:none;text-align:left;font:inherit}',
      '.pa-mini span{font-size:11.5px;color:var(--tx3);font-weight:600}.pa-mini b{font-size:19px;color:var(--tx1)}.pa-mini small{font-size:11px;color:var(--tx3)}',
      '.pa-com{display:flex;gap:12px;align-items:flex-start}',
      '.pa-av{width:34px;height:34px;border-radius:50%;flex:none;background:linear-gradient(135deg,#9B2D2D,#7B1D1D);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px}',
      '.pa-com p{margin:4px 0 0;font-size:13px;line-height:1.6;color:var(--tx2);white-space:pre-wrap;word-break:keep-all;overflow-wrap:anywhere}',
      '.pa-row{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--border)}',
      '.pa-row:first-of-type{border-top:none}',
      '.pa-row .t{flex:1;min-width:0;font-size:13.5px;color:var(--tx1)}.pa-row .t small{display:block;font-size:11.5px;color:var(--tx3);margin-top:1px}',
      '.pa-row .v{font-size:13.5px;font-weight:700;color:var(--tx1);font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.pa-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:11px;font-size:11px;font-weight:700;white-space:nowrap}',
      '.pa-tag.ok{background:rgba(27,107,58,.1);color:var(--green)}.pa-tag.no{background:rgba(185,28,28,.08);color:var(--red)}.pa-tag.mu{background:var(--surface2);color:var(--tx3)}.pa-tag.gd{background:rgba(184,132,26,.12);color:#8A6212}',
      '.pa-dot{width:8px;height:8px;border-radius:50%;flex:none}',
      '.pa-bars{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;align-items:end;height:132px;padding-top:6px}',
      '.pa-bar{display:flex;flex-direction:column;align-items:center;gap:5px;height:100%;justify-content:flex-end;cursor:pointer;background:none;border:none;font:inherit;padding:0}',
      '.pa-bar i{display:block;width:100%;max-width:30px;border-radius:7px 7px 3px 3px;background:var(--burg);min-height:3px}',
      '.pa-bar i.prev{background:rgba(123,29,29,.18)}',
      '.pa-bar .stack{display:flex;gap:3px;align-items:flex-end;width:100%;justify-content:center;flex:1}',
      '.pa-bar small{font-size:11px;color:var(--tx3)}.pa-bar.on small{color:var(--burg);font-weight:700}',
      '.pa-bar em{font-style:normal;font-size:10.5px;color:var(--tx2);font-variant-numeric:tabular-nums}',
      '.pa-legend{display:flex;gap:14px;font-size:11.5px;color:var(--tx3);margin-top:8px}.pa-legend span{display:flex;align-items:center;gap:5px}',
      '.pa-seg{display:flex;gap:6px;margin-bottom:2px;overflow-x:auto}',
      '.pa-seg button{height:32px;padding:0 14px;border-radius:16px;border:1px solid var(--border);background:var(--surface);font:inherit;font-size:12.5px;color:var(--tx2);cursor:pointer;white-space:nowrap}',
      '.pa-seg button.on{background:var(--burg);border-color:var(--burg);color:#fff;font-weight:600}',
      '.pa-sbar{height:10px;border-radius:5px;overflow:hidden;display:flex;background:var(--surface2);margin:4px 0 10px}',
      '.pa-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px}',
      '.pa-sc{background:var(--surface2);border-radius:10px;padding:8px 10px}.pa-sc span{display:block;font-size:11px;color:var(--tx3)}.pa-sc b{font-size:15px;color:var(--tx1)}.pa-sc b small{font-size:11px;color:var(--gold);margin-left:3px}',
      '.pa-empty{padding:22px 8px;text-align:center;color:var(--tx3);font-size:13px;line-height:1.6}',
      '.pa-note{font-size:12px;color:var(--tx3);line-height:1.6}',
      '.pa-nav{position:fixed;left:0;right:0;bottom:0;z-index:20;background:var(--surface);border-top:1px solid var(--border);padding:6px max(8px,env(safe-area-inset-left,0px)) calc(6px + env(safe-area-inset-bottom,0px)) max(8px,env(safe-area-inset-right,0px))}',
      '.pa-nav div{max-width:560px;margin:0 auto;display:grid;grid-template-columns:repeat(5,1fr)}',
      '.pa-nav button{display:flex;flex-direction:column;align-items:center;gap:3px;height:52px;justify-content:center;border:none;background:none;font:inherit;font-size:11px;color:var(--tx3);cursor:pointer;border-radius:12px}',
      '.pa-nav button.on{color:var(--burg);font-weight:700}',
      '.pa-nav button:focus-visible,.pa-card button:focus-visible,.pa-kid:focus-visible,.pa-ibtn:focus-visible{outline:2px solid var(--gold);outline-offset:2px}',
      '.pa-btn{display:flex;align-items:center;gap:10px;width:100%;padding:13px 4px;border:none;border-top:1px solid var(--border);background:none;font:inherit;font-size:14px;color:var(--tx1);cursor:pointer;text-align:left}',
      '.pa-btn:first-of-type{border-top:none}.pa-btn svg:last-child{margin-left:auto;color:var(--tx4)}',
      '.pa-tt{display:flex;align-items:center;gap:10px;padding:7px 0;font-size:13px;border-top:1px solid var(--border)}.pa-tt:first-of-type{border-top:none}',
      '.pa-tt .tm{width:96px;flex:none;color:var(--tx3);font-variant-numeric:tabular-nums}.pa-tt.now{color:var(--burg);font-weight:700}.pa-tt.now .tm{color:var(--burg)}',
      '.pa-sheet{position:fixed;inset:0;z-index:40;background:rgba(26,16,16,.38);display:flex;align-items:flex-end;justify-content:center}',
      '.pa-sheet>div{background:var(--surface);width:100%;max-width:560px;border-radius:18px 18px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));max-height:80vh;overflow:auto}',
      '.pa-bell{position:relative}.pa-dot2{position:absolute;top:6px;right:7px;width:8px;height:8px;border-radius:50%;background:var(--red);box-shadow:0 0 0 2px var(--surface)}',
      '.pa-chat{display:flex;flex-direction:column;padding-bottom:12px}',
      '.pa-msgs{display:flex;flex-direction:column;gap:6px;min-height:280px;max-height:calc(100dvh - 330px);overflow-y:auto;background:var(--bg);border-radius:12px;padding:12px}',
      '.pa-chatin{display:flex;gap:8px;margin-top:10px}.pa-chatin .pa-in{height:46px;min-height:46px;padding:12px;resize:none;flex:1;min-width:0;overflow:hidden}.pa-chatin .pa-b{width:48px;height:46px;flex:none;display:flex;align-items:center;justify-content:center}',
      '.pa-feed{display:flex;gap:10px;align-items:flex-start;width:100%;padding:12px 4px;border:none;border-top:1px solid var(--border);background:none;font:inherit;text-align:left;cursor:pointer;color:var(--tx1)}',
      '.pa-feed .ic{width:34px;height:34px;border-radius:10px;background:var(--surface2);color:var(--tx3);display:flex;align-items:center;justify-content:center;flex:none}',
      '.pa-feed.new .ic{background:var(--burg-l);color:var(--burg)}.pa-feed .t{flex:1;min-width:0}.pa-feed b{font-size:13.5px;display:block}.pa-feed small{display:block;font-size:12px;color:var(--tx3);margin-top:2px;line-height:1.45}',
      '.pa-feed .when{font-size:11px;color:var(--tx4);white-space:nowrap}.pa-feed.new b:after{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--red);margin-left:6px;vertical-align:middle}',
      '.pa-pref{display:flex;align-items:center;gap:12px;padding:11px 0;border-top:1px solid var(--border);cursor:pointer;position:relative}.pa-pref:first-of-type{border-top:none}',
      '.pa-pref .t{flex:1;font-size:14px}.pa-pref small{display:block;font-size:11.5px;color:var(--tx3);margin-top:1px}',
      '.pa-pref input{position:absolute;opacity:0;width:1px;height:1px}.pa-pref i{width:44px;height:26px;border-radius:13px;background:var(--surface3);position:relative;flex:none;transition:.2s}',
      '.pa-pref i:after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:.2s}',
      '.pa-pref input:checked+i{background:var(--burg)}.pa-pref input:checked+i:after{left:21px}.pa-pref input:focus-visible+i{outline:2px solid var(--gold);outline-offset:2px}',
      '.pa-ask{box-shadow:0 0 0 1.5px #D9B25E,0 10px 24px -14px rgba(150,100,20,.5)}',
      '.pa-btns{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}',
      '.pa-b{height:44px;border-radius:12px;border:none;background:var(--surface3);color:var(--tx1);font:inherit;font-size:14px;font-weight:700;cursor:pointer}',
      '.pa-b.pri{background:var(--burg);color:#fff}.pa-b:disabled{opacity:.5}',
      '.pa-b:focus-visible,.pa-in:focus-visible{outline:2px solid var(--gold);outline-offset:2px}',
      '.pa-err{font-size:12.5px;color:var(--red);min-height:14px;margin-top:6px}',
      '.pa-in{width:100%;box-sizing:border-box;height:44px;padding:0 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font:inherit;font-size:15px;color:var(--tx1)}',
      'textarea.pa-in{height:auto;min-height:80px;padding:10px 12px;line-height:1.5;resize:vertical}',
      '.pa-lab{display:block;font-size:12px;font-weight:600;color:var(--tx3);margin:12px 0 4px}',
      '.pa-2{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '.pa-segk{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;background:var(--surface3);border-radius:12px}',
      '.pa-segk button{height:38px;border:none;border-radius:9px;background:transparent;font:inherit;font-size:13.5px;font-weight:600;color:var(--tx3);cursor:pointer}.pa-segk button.on{background:var(--surface);color:var(--burg);box-shadow:0 1px 3px rgba(110,45,45,.15)}',
      '.pa-days{display:flex;gap:6px;flex-wrap:wrap}.pa-days button{width:38px;height:38px;border-radius:10px;border:1px solid var(--border);background:var(--surface);font:inherit;font-weight:700;color:var(--tx2);cursor:pointer}.pa-days button.on{background:var(--burg);border-color:var(--burg);color:#fff}',
      '@media (min-width:900px){.pa-wrap{max-width:620px}.pa-nav div{max-width:620px}}'
    ].join('\n');
    document.head.appendChild(st);
  }

  /* ---------- 데이터 ---------- */
  function load(force) {
    if (P.loading) return Promise.resolve();
    if (!force && P.data && Date.now() - P.at < 60000) return Promise.resolve();
    P.loading = true; spin(true);
    return window.MP_FB.idToken().then(function (tok) {
      return fetch('/api/login-lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'parentData', idToken: tok, childUid: P.child || '' }) });
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || ('오류 ' + r.status)); return j; }); })
      .then(function (j) { P.data = j; P.at = Date.now(); if (j.child) P.child = j.child.uid; try { localStorage.setItem('mp_pa_child', P.child || ''); } catch (e) { } })
      .catch(function (e) { P.err = e.message || String(e); })
      .then(function () { P.loading = false; spin(false); render(); });
  }
  function spin(on) { var b = document.getElementById('pa-refresh'); if (b) b.classList.toggle('spin', !!on); }

  /* 계산 */
  function dayMap() {
    var m = {};
    (P.data.todos || []).forEach(function (t) {
      var x = m[t.date] || (m[t.date] = { sec: 0, n: 0, done: 0, subj: {}, items: [], live: null });
      var s = secOf(t.studyTime) || (t.liveSec || 0); x.sec += s; x.n++;
      if (t.status === 'done' || t.status === 'graded' || (t.status !== 'progressing' && secOf(t.studyTime) > 0)) x.done++;
      if (s) x.subj[t.subject] = (x.subj[t.subject] || 0) + s;
      if (t.status === 'progressing') x.live = t;
      x.items.push(t);
    });
    return m;
  }
  function plannerMap() { var m = {}; (P.data.planners || []).forEach(function (p) { m[p.date] = p.submittedAt; }); return m; }
  function monthPoints() {
    var k = kst(P.data.now), y = k.getFullYear(), mo = k.getMonth();
    var plus = 0, minus = 0;
    (P.data.points || []).forEach(function (x) {
      if (!x.createdAt) return; var d = kst(x.createdAt);
      if (d.getFullYear() !== y || d.getMonth() !== mo) return;
      if (x.type === 'minus') minus += Math.abs(x.points); else plus += Math.abs(x.points);
    });
    return { plus: plus, minus: minus };
  }
  function weekStart(ds) { var w = dowOf(ds); return addDays(ds, -((w + 6) % 7)); } // 월요일 시작
  function weekWords() {
    var ws = weekStart(P.data.today), main = (P.data.words || []).filter(function (w) { return w.date >= ws && w.kind !== 'retest'; });
    return { n: main.length, pass: main.filter(function (w) { return w.passed; }).length };
  }
  function currentBlock() {
    var bl = P.data.timetable || ((window.MPCore || window.MPC || {}).TT_DEFAULT) || [];
    var k = kst(P.data.now), now = k.getHours() * 60 + k.getMinutes();
    function mm(s) { var p = String(s).split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
    for (var i = 0; i < bl.length; i++) if (now >= mm(bl[i].s) && now < mm(bl[i].e)) return bl[i];
    return null;
  }

  /* ---------- 외출 ---------- */
  var KST_ORDER = [1, 2, 3, 4, 5, 6, 0];
  function toM(t) { var p = String(t || '').split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
  function fromM(m) { m = Math.max(0, Math.min(1439, Math.round(m))); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
  function occToday(o, ds) {
    if (o.status !== 'approved' || o.kind === 'absent') return null;
    if (o.kind === 'once') { if (o.date !== ds) return null; var a = o.slots[0]; return a ? { o: o, outS: a.outS || a.s, outE: a.outE || a.e } : null; }
    if (o.startDate && ds < o.startDate) return null; if (o.endDate && ds > o.endDate) return null;
    var w = dowOf(ds), sl = (o.slots || []).filter(function (x) { return x.dow === w; })[0];
    return sl ? { o: o, outS: sl.outS || sl.s, outE: sl.outE || sl.e } : null;
  }
  function daysOf(o) { if (o.kind === 'absent') return mdK(o.startDate) + '(' + DOW[dowOf(o.startDate)] + ')' + (o.endDate && o.endDate !== o.startDate ? ' ~ ' + mdK(o.endDate) + '(' + DOW[dowOf(o.endDate)] + ')' : ''); if (o.kind === 'once') return mdK(o.date) + '(' + DOW[dowOf(o.date)] + ')'; var d = (o.slots || []).map(function (x) { return x.dow; }); return KST_ORDER.filter(function (x) { return d.indexOf(x) >= 0; }).map(function (x) { return DOW[x]; }).join('·'); }
  function timesOf(o, out) { if (o.kind === 'absent') return '종일 결석'; if (o.kind === 'once' && o.early) return ((o.slots || [])[0] || {}).s + ' 조퇴 (복귀 없음)'; var s = o.slots || []; if (!s.length) return ''; var a = s[0]; var same = s.every(function (x) { return x.s === a.s && x.e === a.e; }); var f = function (x) { return out ? (x.outS || x.s) + '–' + (x.outE || x.e) : x.s + '–' + x.e; }; return same ? f(a) : s.map(function (x) { return DOW[x.dow] + ' ' + f(x); }).join(', '); }
  var OST = { parent: ['확인이 필요해요', 'gd'], pending: ['선생님 확인 중', 'mu'], approved: ['승인', 'ok'], rejected: ['반려', 'no'], cancelled: ['취소', 'mu'], ended: ['종료', 'mu'] };
  function otag(st) { var t = OST[st] || [st, 'mu']; return '<span class="pa-tag ' + t[1] + '">' + t[0] + '</span>'; }
  function outingApi(op, extra) {
    return window.MP_FB.idToken().then(function (tok) {
      return fetch('/api/login-lookup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: 'parentOuting', idToken: tok, op: op }, extra)) });
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || ('오류 ' + r.status)); return j; }); });
  }
  function confirmCards() {
    var ch = P.data.child;
    return (P.data.outings || []).filter(function (o) { return o.status === 'parent'; }).map(function (o) {
      return '<section class="pa-card pa-ask" data-oid="' + esc(o.id) + '"><div class="pa-h" style="margin-bottom:8px"><span class="pa-tag gd">확인이 필요해요</span><span class="r">' + ago(o.createdAt) + '</span></div>'
        + '<b style="font-size:16px;line-height:1.45;display:block">' + esc(ch.name) + ' 학생이 ' + esc(daysOf(o)) + (o.kind === 'absent' ? ' 결석(' + esc(o.academy) + ')을' : o.replaces ? ' 일정 변경을' : ' 외출을') + ' 신청했어요</b>'
        + '<div class="pa-note" style="margin-top:6px;color:var(--tx2)">' + esc(o.academy) + (o.subject ? ' · ' + esc(o.subject) : '') + ' · ' + esc(timesOf(o)) + '</div>'
        + '<div class="pa-note" style="margin-top:4px">사유: ' + esc(o.reason) + '</div>'
        + '<div class="pa-note" style="margin-top:4px">확인하시면 선생님이 승인 여부를 정해요</div>'
        + '<div class="pa-askx" hidden><textarea class="pa-in" maxlength="200" placeholder="자녀에게 전할 말 (선택)" style="margin-top:10px"></textarea></div>'
        + '<div class="pa-btns"><button type="button" class="pa-b pri" data-act="ok">확인했어요</button><button type="button" class="pa-b" data-act="no">동의하지 않아요</button></div><div class="pa-err" role="alert"></div></section>';
    }).join('');
  }
  function todayOutCard() {
    var d = P.data, ds = d.today, k = kst(d.now), now = k.getHours() * 60 + k.getMinutes();
    var list = (d.outings || []).map(function (o) { return occToday(o, ds); }).filter(Boolean).sort(function (a, b) { return toM(a.outS) - toM(b.outS); });
    if (!list.length) return '';
    return '<section class="pa-card"><div class="pa-h">' + ico('walk', 17) + '<b>오늘 외출</b></div>' + list.map(function (x) {
      if (x.o.early) return '<div class="pa-row"><span class="t"><b style="font-size:15px;font-variant-numeric:tabular-nums">' + x.outS + ' 조퇴</b><small>' + esc(x.o.academy) + ' · 오늘은 돌아오지 않아요</small></span>' + (now >= toM(x.outS) ? '<span class="pa-tag mu">하원</span>' : '<span class="pa-tag gd">예정</span>') + '</div>';
      var a = toM(x.outS), b = toM(x.outE), st = now >= b ? '<span class="pa-tag mu">지남</span>' : now >= a ? '<span class="pa-tag no" style="background:var(--burg);color:#fff">외출 중</span>' : '<span class="pa-tag gd">예정</span>';
      var bar = now >= a && now < b ? '<div style="height:8px;border-radius:4px;background:var(--surface3);overflow:hidden;margin-top:8px"><div style="width:' + Math.round((now - a) / (b - a) * 100) + '%;height:8px;background:var(--burg);border-radius:4px"></div></div>' : '';
      return '<div class="pa-row" style="flex-wrap:wrap"><span class="t"><b style="font-size:15px;font-variant-numeric:tabular-nums">' + x.outS + ' → ' + x.outE + '</b><small>' + esc(x.o.academy) + (x.o.subject ? ' ' + esc(x.o.subject) : '') + '</small></span>' + st + (bar ? '<div style="flex-basis:100%">' + bar + '</div>' : '') + '</div>';
    }).join('') + '</section>';
  }
  function outingSection() {
    var os = (P.data.outings || []).filter(function (o) { return o.status !== 'cancelled'; });
    return '<section class="pa-card"><div class="pa-h">' + ico('walk', 17) + '<b>학원 · 외출</b><span class="r"><button type="button" class="pa-b pri" data-act="onew" style="height:32px;font-size:12.5px;padding:0 12px">+ 외출 신청</button></span></div>'
      + (os.length ? os.map(function (o) {
        return '<div class="pa-row" style="align-items:flex-start"><span class="t"><b style="font-size:14px">' + esc(o.academy) + '</b> ' + (o.kind === 'once' ? '<span class="pa-tag gd">하루 외출</span>' : o.kind === 'absent' ? '<span class="pa-tag gd">결석·여행</span>' : '')
          + '<small>' + esc(daysOf(o)) + ' · ' + (o.status === 'approved' ? '외출 ' + esc(timesOf(o, true)) : '수업 ' + esc(timesOf(o))) + (o.kind === 'regular' && o.startDate ? ' · ' + mdK(o.startDate) + ' ~ ' + (o.endDate ? mdK(o.endDate) : '') : '') + '</small>'
          + (o.status === 'rejected' && o.reject ? '<small style="color:var(--red)">반려: ' + esc(o.reject.reason) + '</small>' : '') + '</span>' + otag(o.status) + '</div>';
      }).join('') : '<div class="pa-empty">아직 학원·외출 일정이 없어요</div>') + '</section>';
  }
  function outingForm() {
    var ch = P.data.child, st = { kind: 'once', days: {} };
    var sh = document.createElement('div'); sh.className = 'pa-sheet';
    var t = P.data.today;
    sh.innerHTML = '<div role="dialog" aria-label="외출 신청"><div class="pa-h"><b>' + esc(ch.name) + ' 학생 외출 신청</b><span class="r"><button type="button" class="pa-ibtn" data-x aria-label="닫기">✕</button></span></div>'
      + '<div class="pa-segk"><button type="button" data-k="once" class="on">하루 외출</button><button type="button" data-k="regular">정기 학원</button></div>'
      + '<label class="pa-lab">장소·학원</label><input class="pa-in" data-f="ac" maxlength="40" placeholder="예: 병원 진료, 탑클래스학원">'
      + '<label class="pa-lab">내용 (선택)</label><input class="pa-in" data-f="sb" maxlength="40" placeholder="예: 치과, 수학">'
      + '<div data-once><div class="pa-2"><div><label class="pa-lab">날짜</label><input type="date" class="pa-in" data-f="dt" value="' + t + '" min="' + t + '"></div></div>'
      + '<div class="pa-2"><div><label class="pa-lab">나가는 시각</label><input type="time" class="pa-in" data-f="os"></div><div><label class="pa-lab">돌아오는 시각</label><input type="time" class="pa-in" data-f="oe"></div></div></div>'
      + '<div data-reg hidden><label class="pa-lab">요일</label><div class="pa-days">' + KST_ORDER.map(function (d) { return '<button type="button" data-d="' + d + '">' + DOW[d] + '</button>'; }).join('') + '</div>'
      + '<div class="pa-2"><div><label class="pa-lab">수업 시작</label><input type="time" class="pa-in" data-f="cs"></div><div><label class="pa-lab">수업 끝</label><input type="time" class="pa-in" data-f="ce"></div></div>'
      + '<div class="pa-2"><div><label class="pa-lab">시작일</label><input type="date" class="pa-in" data-f="sd" value="' + t + '"></div><div><label class="pa-lab">종료일 (선택)</label><input type="date" class="pa-in" data-f="ed"></div></div>'
      + '<label class="pa-lab">이동 시간 (편도, 분)</label><input type="number" class="pa-in" data-f="tr" value="20" min="0" max="120" step="5" style="max-width:140px"></div>'
      + '<label class="pa-lab">사유</label><textarea class="pa-in" data-f="rs" maxlength="400" placeholder="예: 치과 정기 검진이 있어요."></textarea>'
      + '<div class="pa-err" role="alert"></div><button type="button" class="pa-b pri" data-go style="width:100%;height:48px;margin-top:6px">신청하기</button>'
      + '<div class="pa-note" style="text-align:center;margin-top:8px">학부모님이 낸 신청은 바로 선생님께 전달돼요</div></div>';
    function v(f) { return sh.querySelector('[data-f="' + f + '"]').value.trim(); }
    sh.addEventListener('click', function (e) {
      if (e.target === sh || e.target.closest('[data-x]')) { sh.remove(); return; }
      var k = e.target.closest('[data-k]');
      if (k) { st.kind = k.getAttribute('data-k'); sh.querySelectorAll('[data-k]').forEach(function (b) { b.classList.toggle('on', b === k); }); sh.querySelector('[data-once]').hidden = st.kind !== 'once'; sh.querySelector('[data-reg]').hidden = st.kind !== 'regular'; return; }
      var d = e.target.closest('[data-d]');
      if (d) { var x = d.getAttribute('data-d'); if (st.days[x]) delete st.days[x]; else st.days[x] = 1; d.classList.toggle('on', !!st.days[x]); return; }
      if (e.target.closest('[data-go]')) {
        var err = sh.querySelector('.pa-err'); err.textContent = '';
        var ac = v('ac'), rs = v('rs'), data;
        if (!ac) { err.textContent = '장소나 학원 이름을 적어 주세요.'; return; }
        if (st.kind === 'once') {
          var dt = v('dt'), os = v('os'), oe = v('oe');
          if (!dt || !os || !oe || toM(oe) <= toM(os)) { err.textContent = '날짜와 시간을 확인해 주세요.'; return; }
          data = { kind: 'once', date: dt, slots: [{ dow: dowOf(dt), s: os, e: oe, outS: os, outE: oe }] };
        } else {
          var ds = Object.keys(st.days).map(Number), cs = v('cs'), ce = v('ce'), tr = Math.max(0, Math.min(120, parseInt(v('tr'), 10) || 0));
          if (!ds.length) { err.textContent = '요일을 골라 주세요.'; return; }
          if (!cs || !ce || toM(ce) <= toM(cs)) { err.textContent = '수업 시간을 확인해 주세요.'; return; }
          if (!v('sd')) { err.textContent = '시작일을 골라 주세요.'; return; }
          data = { kind: 'regular', startDate: v('sd'), endDate: v('ed') || null, travelMin: tr, slots: ds.map(function (w) { return { dow: w, s: cs, e: ce, outS: fromM(toM(cs) - tr), outE: fromM(toM(ce) + tr) }; }) };
        }
        if (!rs) { err.textContent = '사유를 적어 주세요.'; return; }
        data.academy = ac; data.subject = v('sb'); data.reason = rs; data.childUid = ch.uid;
        var b = e.target.closest('[data-go]'); b.disabled = true; b.textContent = '보내는 중…';
        outingApi('submit', { data: data }).then(function () { sh.remove(); load(true); }).catch(function (er) { b.disabled = false; b.textContent = '신청하기'; err.textContent = er.message; });
      }
    });
    document.body.appendChild(sh);
  }

  /* ---------- 화면 ---------- */
  function shell(body) {
    var d = P.data || {}, ch = d.child, many = (d.children || []).length > 1;
    var tabs = [['home', '홈'], ['study', '학습'], ['grade', '성적'], ['talk', '소통'], ['more', '더보기']];
    return '<div class="pa-wrap"><header class="pa-top">'
      + '<img class="pa-logo" src="/assets/hv2/mentors-logo.png" alt="멘토즈"/><span class="pa-brand">학부모</span>'
      + (ch ? '<button class="pa-kid" type="button" ' + (many ? 'data-act="kids"' : 'disabled') + ' aria-label="자녀 선택"><i>' + esc(ch.name.slice(0, 1)) + '</i>' + esc(ch.name) + (many ? ico('chev', 14) : '') + '</button>' : '<span style="margin-left:auto"></span>')
      + (ch ? '<button class="pa-ibtn pa-bell" type="button" data-act="feed" aria-label="알림' + (feedUnread() ? ' ' + feedUnread() + '개' : '') + '">' + ico('bell', 18) + (feedUnread() ? '<i class="pa-dot2"></i>' : '') + '</button>' : '')
      + '<button class="pa-ibtn" id="pa-refresh" type="button" data-act="refresh" aria-label="새로고침">' + ico('refresh', 17) + '</button>'
      + '</header><main class="pa-col">' + body + '</main></div>'
      + '<nav class="pa-nav" aria-label="학부모 메뉴"><div>' + tabs.map(function (t) {
        return '<button type="button" data-tab="' + t[0] + '" class="' + (P.tab === t[0] ? 'on' : '') + '">' + ico({ home: 'home', study: 'clock', grade: 'chart', talk: 'msg', more: 'more' }[t[0]], 22) + t[1] + '</button>';
      }).join('') + '</div></nav>';
  }

  function vHome() {
    var d = P.data, ch = d.child, today = d.today, dm = dayMap(), pm = plannerMap();
    var td = dm[today] || { sec: 0, n: 0, done: 0, subj: {}, items: [] };
    var lw = dm[addDays(today, -7)] || { sec: 0 };
    var k = kst(d.now);
    var blk = currentBlock();
    var head;
    var nowM = k.getHours() * 60 + k.getMinutes();
    var outNow = (d.outings || []).map(function (o) { return occToday(o, today); }).filter(function (x) { return x && toM(x.outS) <= nowM && nowM < toM(x.outE); })[0];
    if (outNow) head = outNow.o.early ? outNow.outS + '에 조퇴했어요 · ' + esc(outNow.o.academy) : '지금 ' + esc(outNow.o.academy) + '에 가 있어요';
    else if (td.live) head = '지금 ' + esc(subjName(td.live.subject)) + ' 공부 중이에요';
    else if (blk && blk.type === 'class') head = '지금은 ' + esc(blk.label) + ' 시간이에요';
    else if (blk && blk.type === 'meal') head = '지금은 ' + esc(blk.label) + '이에요';
    else if (pm[today]) head = '오늘 플래너를 ' + clock(pm[today]) + '에 제출했어요';
    else head = '오늘 기록을 모아 봤어요';
    var goal = Math.max(lw.sec, 4 * 3600), pct = Math.min(1, td.sec / goal), C = 2 * Math.PI * 45;
    var diff = td.sec - lw.sec, diffTxt = lw.sec ? ('지난주 ' + DOW[dowOf(today)] + '요일보다 <b class="' + (diff >= 0 ? 'pa-up' : 'pa-down') + '">' + (diff >= 0 ? '+' : '−') + hmK(Math.abs(diff)) + '</b>') : '지난주 같은 요일 기록 없음';
    var ring = '<svg width="108" height="108" viewBox="0 0 108 108" role="img" aria-label="오늘 순공 ' + hmK(td.sec) + '"><circle cx="54" cy="54" r="45" fill="none" stroke="var(--surface3)" stroke-width="11"/>'
      + (pct > 0 ? '<circle cx="54" cy="54" r="45" fill="none" stroke="var(--burg)" stroke-width="11" stroke-linecap="round" stroke-dasharray="' + (C * pct).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 54 54)"/>' : '') + '</svg>';
    var mp = monthPoints(), net = mp.plus - mp.minus, ww = weekWords();
    var com = (d.comments || [])[0];
    var gr = (d.grades || [])[0];
    var out = confirmCards();
    out += '<div class="pa-hello"><span>' + (k.getMonth() + 1) + '월 ' + k.getDate() + '일 ' + DOW[k.getDay()] + '요일 · ' + clock(d.now) + ' 기준</span><b>' + esc(ch.name) + ' 학생,<br>' + head + '</b></div>';
    out += '<section class="pa-card"><div class="pa-ring"><div class="pa-ringbox">' + ring + '<div><b>' + hm(td.sec) + '</b><span>오늘 순공</span></div></div>'
      + '<div class="pa-facts"><span>' + diffTxt + '</span><span>오늘 플래너 ' + (pm[today] ? '<b>' + clock(pm[today]) + ' 제출</b>' : '<b class="pa-down">아직 제출 전</b>') + '</span>'
      + '<span>할 일 ' + (td.n ? '<b>' + td.n + '개 중 ' + td.done + '개</b> 완료' : '<b>아직 없음</b>') + '</span></div></div></section>';
    out += todayOutCard();
    out += '<div class="pa-two"><button type="button" class="pa-card pa-mini" data-tab="grade" data-sub="points"><span>상벌점 · 이번 달</span><b style="color:' + (net >= 0 ? 'var(--green)' : 'var(--red)') + '">' + (net > 0 ? '+' : net < 0 ? '−' : '') + Math.abs(net) + '</b><small>상점 ' + mp.plus + ' · 벌점 ' + mp.minus + '</small></button>'
      + '<button type="button" class="pa-card pa-mini" data-tab="grade" data-sub="words"><span>단어 Test · 이번 주</span><b>' + (ww.n ? ww.pass + '/' + ww.n : '—') + '</b><small>' + (ww.n ? '통과 / 응시' : '이번 주 응시 없음') + '</small></button></div>';
    if (com) out += '<section class="pa-card"><div class="pa-com"><div class="pa-av">' + esc((com.teacherName || '선').slice(0, 1)) + '</div><div style="flex:1;min-width:0"><div class="pa-h" style="margin:0"><b style="font-size:13.5px">' + esc(com.teacherName) + ' 선생님 코멘트</b><span class="r">' + ago(com.createdAt) + '</span></div><p>' + esc(com.content) + '</p></div></div></section>';
    if (gr) out += '<section class="pa-card" data-tab="grade" style="cursor:pointer"><div class="pa-h">' + ico('chart', 17) + '<b>최근 성적</b><span class="r">' + esc(gr.examDate ? mdK(gr.examDate) : '') + '</span></div><div style="font-size:13px;color:var(--tx2);margin:-4px 0 10px">' + esc(gr.examName) + '</div>' + scoreGrid(gr.scores) + '</section>';
    // 이번 주 요약
    var ws = weekStart(today), wsec = 0, lsec = 0, sub = 0;
    for (var i = 0; i < 7; i++) { var a = addDays(ws, i); if (a > today) break; wsec += (dm[a] || { sec: 0 }).sec; lsec += (dm[addDays(a, -7)] || { sec: 0 }).sec; if (pm[a]) sub++; }
    out += '<section class="pa-card" data-tab="study" style="cursor:pointer"><div class="pa-h">' + ico('clock', 17) + '<b>이번 주 공부</b><span class="r">월요일부터</span></div>'
      + '<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><b style="font-size:22px;font-variant-numeric:tabular-nums">' + hmK(wsec) + '</b>'
      + (lsec ? '<span style="font-size:12.5px;color:var(--tx3)">지난주 같은 기간 ' + hmK(lsec) + '</span>' : '') + '</div>'
      + '<div class="pa-note" style="margin-top:4px">플래너 제출 ' + sub + '일</div></section>';
    return out;
  }

  function scoreGrid(scores) {
    var ks = Object.keys(scores || {});
    if (!ks.length) return '<div class="pa-note">과목 점수가 없어요</div>';
    var order = ['ko', 'ma', 'en', 'hi', 'sc', 'so', 'ex1', 'ex2'];
    ks.sort(function (a, b) { var x = order.indexOf(a), y = order.indexOf(b); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y); });
    return '<div class="pa-grid">' + ks.map(function (k) {
      var s = scores[k] || {};
      return '<div class="pa-sc"><span>' + esc(s.label || subjName(k)) + '</span><b>' + esc(s.score != null && s.score !== '' ? s.score : '—') + (s.grade ? '<small>' + esc(s.grade) + '등급</small>' : '') + '</b></div>';
    }).join('') + '</div>';
  }

  function vStudy() {
    var d = P.data, today = d.today, dm = dayMap(), pm = plannerMap();
    if (!P.day) P.day = today;
    var ws = weekStart(addDays(today, -7 * (P.wk || 0))), days = [], max = 1;
    for (var i = 0; i < 7; i++) { var a = addDays(ws, i); var cur = (dm[a] || { sec: 0 }).sec, prev = (dm[addDays(a, -7)] || { sec: 0 }).sec; days.push({ d: a, cur: cur, prev: prev }); max = Math.max(max, cur, prev); }
    var total = days.reduce(function (s, x) { return s + (x.d <= today ? x.cur : 0); }, 0);
    var out = '<div class="pa-seg" role="tablist"><button type="button" data-wk="0" class="' + (!P.wk ? 'on' : '') + '">이번 주</button><button type="button" data-wk="1" class="' + (P.wk === 1 ? 'on' : '') + '">지난주</button><button type="button" data-wk="2" class="' + (P.wk === 2 ? 'on' : '') + '">2주 전</button></div>';
    out += '<section class="pa-card"><div class="pa-h">' + ico('clock', 17) + '<b>요일별 순공</b><span class="r">합계 ' + hmK(total) + '</span></div><div class="pa-bars">'
      + days.map(function (x) {
        var fut = x.d > today;
        return '<button type="button" class="pa-bar' + (x.d === P.day ? ' on' : '') + '" data-day="' + x.d + '" ' + (fut ? 'disabled style="opacity:.35;cursor:default"' : '') + ' aria-label="' + mdK(x.d) + ' ' + hmK(x.cur) + '"><em>' + (x.cur ? hm(x.cur) : '') + '</em><span class="stack">'
          + '<i class="prev" style="height:' + Math.round(x.prev / max * 88) + 'px;max-width:10px"></i><i style="height:' + Math.round(x.cur / max * 88) + 'px;max-width:18px"></i></span><small>' + DOW[dowOf(x.d)] + '</small></button>';
      }).join('') + '</div><div class="pa-legend"><span><i class="pa-dot" style="background:var(--burg)"></i>선택한 주</span><span><i class="pa-dot" style="background:rgba(123,29,29,.18)"></i>그 전 주</span></div></section>';
    // 과목별
    var bys = {}, sum = 0;
    days.forEach(function (x) { var dd = dm[x.d]; if (!dd) return; Object.keys(dd.subj).forEach(function (k) { bys[k] = (bys[k] || 0) + dd.subj[k]; sum += dd.subj[k]; }); });
    var keys = Object.keys(bys).sort(function (a, b) { return bys[b] - bys[a]; });
    out += '<section class="pa-card"><div class="pa-h">' + ico('book', 17) + '<b>과목별</b></div>' + (sum ? '<div class="pa-sbar">' + keys.map(function (k) { return '<i style="width:' + (bys[k] / sum * 100) + '%;background:' + (SUBJ_COL[k] || 'var(--burg)') + '"></i>'; }).join('') + '</div>'
      + keys.map(function (k) { return '<div class="pa-row"><i class="pa-dot" style="background:' + (SUBJ_COL[k] || 'var(--burg)') + '"></i><span class="t">' + esc(subjName(k)) + '</span><span class="v">' + hmK(bys[k]) + '</span></div>'; }).join('') : '<div class="pa-empty">이 주에는 기록된 공부 시간이 없어요</div>') + '</section>';
    // 하루 상세
    var dd = dm[P.day] || { items: [], sec: 0 };
    out += '<section class="pa-card"><div class="pa-h">' + ico('note', 17) + '<b>' + mdK(P.day) + ' ' + DOW[dowOf(P.day)] + '요일 플래너</b><span class="r">' + (pm[P.day] ? clock(pm[P.day]) + ' 제출' : '제출 기록 없음') + '</span></div>'
      + (dd.items.length ? dd.items.map(function (t) {
        var s = secOf(t.studyTime) || (t.liveSec || 0), st = t.status === 'progressing' ? '<span class="pa-tag gd">진행 중</span>' : (t.status === 'done' || t.status === 'graded' || secOf(t.studyTime)) ? '<span class="pa-tag ok">완료</span>' : '<span class="pa-tag mu">미완료</span>';
        return '<div class="pa-row"><i class="pa-dot" style="background:' + (SUBJ_COL[t.subject] || 'var(--burg)') + '"></i><span class="t">' + esc(t.title || subjName(t.subject)) + '<small>' + esc(subjName(t.subject)) + (s ? ' · ' + hmK(s) : '') + '</small></span>' + st + '</div>';
      }).join('') : '<div class="pa-empty">이날 적은 할 일이 없어요</div>') + '</section>';
    return out;
  }

  function vGrade() {
    var d = P.data, sub = P.gsub || 'exam';
    var out = '<div class="pa-seg"><button type="button" data-gsub="exam" class="' + (sub === 'exam' ? 'on' : '') + '">시험 성적</button><button type="button" data-gsub="words" class="' + (sub === 'words' ? 'on' : '') + '">단어 Test</button><button type="button" data-gsub="points" class="' + (sub === 'points' ? 'on' : '') + '">상벌점</button></div>';
    if (sub === 'exam') {
      var gs = d.grades || [];
      out += gs.length ? gs.map(function (g) {
        return '<section class="pa-card"><div class="pa-h"><b>' + esc(g.examName || '시험') + '</b><span class="r">' + (g.type === 'school' || g.type === 'naesin' ? '내신 · ' : '') + esc(g.examDate ? mdK(g.examDate) : '') + '</span></div>' + scoreGrid(g.scores) + '</section>';
      }).join('') : '<section class="pa-card"><div class="pa-empty">아직 등록된 성적이 없어요</div></section>';
    } else if (sub === 'words') {
      var ws = d.words || [];
      out += '<section class="pa-card"><div class="pa-h">' + ico('book', 17) + '<b>단어 Test 기록</b><span class="r">최근 ' + ws.length + '회</span></div>'
        + (ws.length ? ws.map(function (w) {
          return '<div class="pa-row"><span class="t">' + esc(w.title) + '<small>' + esc(w.date ? mdK(w.date) : '') + (w.kind === 'retest' ? ' · 재시험' : '') + '</small></span><span class="v">' + (w.score != null ? w.score + '/' + w.total : '') + '</span>' + (w.passed ? '<span class="pa-tag ok">통과</span>' : '<span class="pa-tag no">미통과</span>') + '</div>';
        }).join('') : '<div class="pa-empty">아직 응시한 단어 Test가 없어요</div>') + '</section>';
    } else {
      var mp = monthPoints(), ps = (d.points || []).slice(0, 60);
      out += '<div class="pa-two"><div class="pa-card pa-mini" style="cursor:default"><span>이번 달 상점</span><b style="color:var(--green)">+' + mp.plus + '</b></div><div class="pa-card pa-mini" style="cursor:default"><span>이번 달 벌점</span><b style="color:var(--red)">−' + mp.minus + '</b></div></div>';
      out += '<section class="pa-card"><div class="pa-h">' + ico('star', 17) + '<b>상벌점 내역</b></div>' + (ps.length ? ps.map(function (x) {
        var minus = x.type === 'minus';
        return '<div class="pa-row"><span class="t">' + esc(String(x.reason).replace(/\s*\(자동\)\s*$/, '')) + '<small>' + ago(x.createdAt) + (x.by ? ' · ' + esc(x.by) : '') + '</small></span><span class="v" style="color:' + (minus ? 'var(--red)' : 'var(--green)') + '">' + (minus ? '−' : '+') + Math.abs(x.points) + '</span></div>';
      }).join('') : '<div class="pa-empty">아직 상벌점 내역이 없어요</div>') + '</section>';
    }
    return out;
  }

  function vTalk() {
    var sub = P.tsub || 'chat', cs = P.data.comments || [], ns = P.data.notices || [];
    var out = '<div class="pa-seg"><button type="button" data-tsub="chat" class="' + (sub === 'chat' ? 'on' : '') + '">선생님 채팅' + (P.room && P.room.unreadParent ? ' · ' + P.room.unreadParent : '') + '</button><button type="button" data-tsub="com" class="' + (sub === 'com' ? 'on' : '') + '">멘토 코멘트</button><button type="button" data-tsub="notice" class="' + (sub === 'notice' ? 'on' : '') + '">공지</button></div>';
    if (sub === 'chat') {
      return out + '<section class="pa-card pa-chat"><div class="pa-note" style="margin-bottom:8px">멘토즈 선생님들과 나누는 학부모 전용 대화예요. 자녀의 채팅과는 따로 보관돼요.</div><div class="pa-msgs" id="pa-msgs">' + (P.msgs ? (P.msgs.length ? window.MP_PCHAT.msgsHtml(P.msgs, 'parent') : '<div class="pa-empty">궁금한 점을 편하게 남겨 주세요.<br>선생님이 확인하고 답해 드려요.</div>') : '<div class="pa-empty">불러오는 중…</div>') + '</div>'
        + '<div class="pa-chatin"><textarea id="pa-text" class="pa-in" placeholder="선생님께 보낼 메시지" aria-label="메시지">' + esc(P.draft || '') + '</textarea><button type="button" class="pa-b pri" data-act="send" aria-label="보내기">' + ico('send', 18) + '</button></div></section>';
    }
    if (sub === 'notice') return out + (ns.length ? ns.map(function (n) {
      return '<section class="pa-card"><div class="pa-h" style="margin-bottom:6px"><b>' + esc(n.title) + '</b><span class="r">' + ago(n.createdAt) + '</span></div><div class="pa-note" style="color:var(--tx2);white-space:pre-wrap;font-size:13.5px">' + esc(n.content) + '</div><div class="pa-note" style="margin-top:6px">' + esc(n.senderName) + '</div></section>';
    }).join('') : '<section class="pa-card"><div class="pa-empty">학부모 공지가 아직 없어요</div></section>');
    out += cs.length ? cs.map(function (c) {
      return '<section class="pa-card"><div class="pa-com"><div class="pa-av">' + esc((c.teacherName || '선').slice(0, 1)) + '</div><div style="flex:1;min-width:0"><div class="pa-h" style="margin:0"><b style="font-size:13.5px">' + esc(/님$/.test(c.teacherName || '') ? c.teacherName : (c.teacherName || '') + ' 선생님') + '</b><span class="r">' + ago(c.createdAt) + '</span></div><p>' + esc(c.content) + '</p></div></div></section>';
    }).join('') : '<section class="pa-card"><div class="pa-empty">아직 받은 코멘트가 없어요</div></section>';
    return out;
  }

  /* ---------- 학부모 채팅 ---------- */
  function chatListen() {
    var f = window.MP_FB, uid = f.me().uid; if (!uid || P.chatUnsub) return;
    try { window.MP_PCHAT.css(); } catch (e) { }
    P.chatUnsub = f.onSnapshot(f.doc(f.db, 'parentChats', uid), function (d) { P.room = d.exists() ? d.data() : null; if (P.tab === 'talk' && P.tsub !== 'com' && P.tsub !== 'notice') markRead(); paintBell(); var sb = document.querySelector('[data-tsub="chat"]'); if (sb) sb.textContent = '선생님 채팅' + (P.room && P.room.unreadParent ? ' · ' + P.room.unreadParent : ''); }, function () { });
    P.msgUnsub = f.onSnapshot(f.query(f.collection(f.db, 'parentChats', uid, 'messages'), f.orderBy('at', 'asc')), function (s) {
      P.msgs = s.docs.map(function (d) { return d.data(); });
      var box = document.getElementById('pa-msgs');
      if (box) { box.innerHTML = P.msgs.length ? window.MP_PCHAT.msgsHtml(P.msgs, 'parent') : '<div class="pa-empty">궁금한 점을 편하게 남겨 주세요.<br>선생님이 확인하고 답해 드려요.</div>'; box.scrollTop = box.scrollHeight; }
      if (P.tab === 'talk' && (P.tsub || 'chat') === 'chat') markRead();
    }, function () { });
  }
  function markRead() { var f = window.MP_FB; if (P.room && P.room.unreadParent) f.updateDoc(f.doc(f.db, 'parentChats', f.me().uid), { unreadParent: 0 }).catch(function () { }); }
  function chatSend() {
    var ta = document.getElementById('pa-text'); if (!ta || !ta.value.trim()) return;
    var d = P.data, v = ta.value, b = document.querySelector('[data-act="send"]'); if (b) b.disabled = true;
    window.MP_PCHAT.sendMsg(window.MP_FB.me().uid, v, { unreadStaff: (P.room && P.room.unreadStaff) || 0, childNames: (d.children || []).map(function (c) { return c.name; }), branch: d.me && d.me.branch })
      .then(function () { P.draft = ''; var t2 = document.getElementById('pa-text'); if (t2) { t2.value = ''; t2.focus(); } if (b) b.disabled = false; }, function (e) { if (b) b.disabled = false; alert('보내지 못했어요: ' + e.message); });
  }

  /* ---------- 알림함 ---------- */
  var FEED_ICON = { outing: 'walk', points: 'star', comment: 'msg', grade: 'chart', notice: 'bell', chat: 'msg' };
  function feedItems() {
    var d = P.data; if (!d || !d.child) return [];
    var it = [], nm = d.child.name;
    (d.notices || []).forEach(function (n) { it.push({ k: 'notice', at: n.createdAt, t: '공지 · ' + n.title, b: n.content, tab: 'talk', sub: 'notice' }); });
    (d.comments || []).forEach(function (c) { it.push({ k: 'comment', at: c.createdAt, t: '멘토 코멘트 · ' + c.teacherName, b: c.content, tab: 'talk', sub: 'com' }); });
    (d.points || []).forEach(function (x) { it.push({ k: 'points', at: x.createdAt, t: (x.type === 'minus' ? '벌점 ' : '상점 ') + Math.abs(x.points) + '점', b: String(x.reason).replace(/\s*\(자동\)\s*$/, ''), tab: 'grade', sub: 'points' }); });
    (d.grades || []).forEach(function (g) { it.push({ k: 'grade', at: g.createdAt, t: '새 성적 · ' + (g.examName || '시험'), b: nm + ' 학생 성적이 올라왔어요', tab: 'grade', sub: 'exam' }); });
    (d.outings || []).forEach(function (o) {
      var w = o.status === 'approved' ? '승인됐어요' : o.status === 'rejected' ? '반려됐어요' : o.status === 'parent' ? '확인이 필요해요' : o.status === 'pending' ? '선생님이 확인 중이에요' : o.status === 'ended' ? '종료됐어요' : '';
      if (w) it.push({ k: 'outing', at: o.updatedAt || o.createdAt, t: '외출 · ' + o.academy, b: w + (o.status === 'rejected' && o.reject ? ' — ' + o.reject.reason : ''), tab: o.status === 'parent' ? 'home' : 'more' });
    });
    if (P.room && P.room.lastRole === 'staff' && P.room.lastAt) it.push({ k: 'chat', at: P.room.lastAt, t: '선생님 메시지', b: P.room.lastText || '', tab: 'talk', sub: 'chat' });
    var cut = Date.now() - 30 * 864e5;
    return it.filter(function (x) { return x.at && x.at > cut; }).sort(function (a, b) { return b.at - a.at; }).slice(0, 50);
  }
  function seenAt() { return Math.max((P.data && P.data.me && P.data.me.feedSeenAt) || 0, P.seenLocal || 0); }
  function feedUnread() { var s0 = seenAt(); return feedItems().filter(function (x) { return x.at > s0; }).length; }
  function paintBell() { var b = document.querySelector('.pa-bell'); if (!b) return; var n = feedUnread(); var dot = b.querySelector('.pa-dot2'); if (n && !dot) b.insertAdjacentHTML('beforeend', '<i class="pa-dot2"></i>'); if (!n && dot) dot.remove(); }
  function feedSheet() {
    var items = feedItems(), s0 = seenAt();
    var sh = document.createElement('div'); sh.className = 'pa-sheet';
    sh.innerHTML = '<div role="dialog" aria-label="알림"><div class="pa-h"><b>알림</b><span class="r"><button type="button" class="pa-ibtn" data-x aria-label="닫기">✕</button></span></div>'
      + (items.length ? items.map(function (x, i) {
        return '<button type="button" class="pa-feed' + (x.at > s0 ? ' new' : '') + '" data-i="' + i + '"><span class="ic">' + ico(FEED_ICON[x.k] || 'bell', 17) + '</span><span class="t"><b>' + esc(x.t) + '</b><small>' + esc(String(x.b || '').slice(0, 90)) + '</small></span><span class="when">' + ago(x.at) + '</span></button>';
      }).join('') : '<div class="pa-empty">최근 30일 동안 새 알림이 없어요</div>')
      + '<div class="pa-note" style="text-align:center;margin-top:10px">받을 알림은 더보기 › 알림 설정에서 고를 수 있어요</div></div>';
    sh.addEventListener('click', function (e) {
      if (e.target === sh || e.target.closest('[data-x]')) { sh.remove(); return; }
      var b = e.target.closest('[data-i]'); if (!b) return;
      var x = items[+b.getAttribute('data-i')]; sh.remove();
      P.tab = x.tab; if (x.tab === 'grade') P.gsub = x.sub; if (x.tab === 'talk') P.tsub = x.sub; render(); window.scrollTo(0, 0);
    });
    document.body.appendChild(sh);
    P.seenLocal = Date.now();
    var f = window.MP_FB; f.updateDoc(f.doc(f.db, 'users', f.me().uid), { parentFeedSeenAt: P.seenLocal }).catch(function () { });
    paintBell();
  }

  /* ---------- 알림 설정 ---------- */
  var PREF_LBL = [['outing', '학원 · 외출', '신청 확인 요청, 승인·반려, 미복귀'], ['points', '상벌점', '선생님이 상점·벌점을 줄 때'], ['comment', '멘토 코멘트', '학부모 공개 코멘트가 올라올 때'], ['grade', '성적', '새 시험 성적이 올라올 때'], ['notice', '학부모 공지', '멘토즈 공지'], ['chat', '선생님 채팅', '선생님이 메시지를 보낼 때']];
  function prefsCard() {
    var pr = (P.data.me && P.data.me.notifPrefs) || {};
    return '<section class="pa-card"><div class="pa-h">' + ico('bell', 17) + '<b>알림 설정</b><span class="r">휴대폰 푸시</span></div>' + PREF_LBL.map(function (x) {
      var on = pr[x[0]] !== false;
      return '<label class="pa-pref"><span class="t">' + x[1] + '<small>' + x[2] + '</small></span><input type="checkbox" role="switch" data-pref="' + x[0] + '"' + (on ? ' checked' : '') + '><i aria-hidden="true"></i></label>';
    }).join('') + '<div class="pa-note" style="margin-top:8px">푸시를 받으려면 앱을 홈 화면에 추가하고 알림을 허용해 주세요.</div></section>';
  }
  document.addEventListener('change', function (e) {
    var i = e.target.closest && e.target.closest('[data-pref]'); if (!i) return;
    var pr = Object.assign({}, (P.data.me && P.data.me.notifPrefs) || {}); pr[i.getAttribute('data-pref')] = i.checked;
    P.data.me.notifPrefs = pr;
    var f = window.MP_FB; f.updateDoc(f.doc(f.db, 'users', f.me().uid), { notifPrefs: pr }).catch(function (er) { alert('저장하지 못했어요: ' + er.message); });
  });

  function vMore() {
    var d = P.data, bl = d.timetable || ((window.MPCore || window.MPC || {}).TT_DEFAULT) || [], cur = currentBlock();
    var prof = (window.MP_FB.me().profile) || {};
    var out = outingSection() + '<section class="pa-card"><div class="pa-h">' + ico('cal', 17) + '<b>관리반 하루 시간표</b></div>'
      + (bl.length ? bl.map(function (b) { var on = cur && cur.s === b.s; return '<div class="pa-tt' + (on ? ' now' : '') + '"><span class="tm">' + esc(b.s) + ' – ' + esc(b.e) + '</span><span>' + esc(b.label) + (on ? ' · 지금' : '') + '</span></div>'; }).join('') : '<div class="pa-empty">시간표가 없어요</div>')
      + '</section>';
    out += prefsCard();
    out += '<section class="pa-card" style="padding-top:6px;padding-bottom:6px">'
      + ((d.children || []).length > 1 ? '<button type="button" class="pa-btn" data-act="kids">' + ico('user', 19) + '자녀 바꾸기' + ico('chev', 16) + '</button>' : '')
      + '<button type="button" class="pa-btn" data-act="logout">' + ico('out', 19) + '로그아웃' + ico('chev', 16) + '</button></section>';
    out += '<div class="pa-note" style="text-align:center;padding:4px 0 8px">' + esc(prof.name || '') + ' · 멘토즈 스터디카페 울산송정점</div>';
    return out;
  }

  function vEmpty() {
    if (P.err) return '<section class="pa-card"><div class="pa-empty">불러오지 못했어요: ' + esc(P.err) + '<br><button type="button" data-act="refresh" style="margin-top:12px;height:38px;padding:0 18px;border-radius:19px;border:none;background:var(--burg);color:#fff;font:inherit;font-weight:600;cursor:pointer">다시 불러오기</button></div></section>';
    if (!P.data) return '<section class="pa-card"><div class="pa-empty">불러오는 중…</div></section>';
    return '<section class="pa-card"><div class="pa-empty">아직 연결된 자녀가 없어요.<br>멘토즈 선생님께 자녀 연결을 요청해 주세요.</div></section>'
      + '<section class="pa-card" style="padding-top:6px;padding-bottom:6px"><button type="button" class="pa-btn" data-act="logout">' + ico('out', 19) + '로그아웃' + ico('chev', 16) + '</button></section>';
  }

  function render() {
    var el = document.getElementById('screen-parent'); if (!el) return;
    var body;
    if (!P.data || !P.data.child) body = vEmpty();
    else body = ({ home: vHome, study: vStudy, grade: vGrade, talk: vTalk, more: vMore }[P.tab] || vHome)();
    var ta = document.getElementById('pa-text'); if (ta) P.draft = ta.value;
    el.innerHTML = shell(body);
    var box = document.getElementById('pa-msgs'); if (box) { box.scrollTop = box.scrollHeight; markRead(); }
  }

  function kidsSheet() {
    var d = P.data; if (!d || !d.children) return;
    var sh = document.createElement('div'); sh.className = 'pa-sheet';
    sh.innerHTML = '<div role="dialog" aria-label="자녀 선택"><div class="pa-h"><b>자녀 선택</b></div>' + d.children.map(function (c) {
      return '<button type="button" class="pa-btn" data-kid="' + esc(c.uid) + '"><span class="pa-av" style="background:linear-gradient(135deg,#D4A04A,#B8841A)">' + esc(c.name.slice(0, 1)) + '</span><span>' + esc(c.name) + '<small style="display:block;font-size:11.5px;color:var(--tx3)">' + esc([c.school, c.grade].filter(Boolean).join(' · ')) + '</small></span>' + (c.uid === P.child ? '<span class="pa-tag ok" style="margin-left:auto">보는 중</span>' : ico('chev', 16)) + '</button>';
    }).join('') + '</div>';
    sh.addEventListener('click', function (e) {
      var b = e.target.closest('[data-kid]');
      if (b) { P.child = b.getAttribute('data-kid'); P.data = Object.assign({}, P.data, { child: null }); P.tab = 'home'; P.day = null; sh.remove(); render(); load(true); return; }
      if (e.target === sh) sh.remove();
    });
    document.body.appendChild(sh);
  }

  function onClick(e) {
    var t = e.target.closest('[data-tab],[data-act],[data-wk],[data-day],[data-gsub],[data-tsub]');
    if (!t || !document.getElementById('screen-parent').contains(t)) return;
    if (t.hasAttribute('data-tab')) { P.tab = t.getAttribute('data-tab'); if (t.getAttribute('data-sub')) P.gsub = t.getAttribute('data-sub'); render(); window.scrollTo(0, 0); load(false); return; }
    if (t.hasAttribute('data-wk')) { P.wk = +t.getAttribute('data-wk'); P.day = addDays(weekStart(P.data.today), -7 * P.wk); if (P.day > P.data.today) P.day = P.data.today; if (!P.wk) P.day = P.data.today; render(); return; }
    if (t.hasAttribute('data-day')) { P.day = t.getAttribute('data-day'); render(); return; }
    if (t.hasAttribute('data-gsub')) { P.gsub = t.getAttribute('data-gsub'); render(); return; }
    if (t.hasAttribute('data-tsub')) { P.tsub = t.getAttribute('data-tsub'); render(); return; }
    var a = t.getAttribute('data-act');
    var card = t.closest('.pa-ask');
    if (card && (a === 'ok' || a === 'no')) {
      var id = card.getAttribute('data-oid'), er = card.querySelector('.pa-err'), x = card.querySelector('.pa-askx');
      if (a === 'no' && x.hidden) { x.hidden = false; t.textContent = '동의 안 함 보내기'; card.querySelector('textarea').focus(); return; }
      card.querySelectorAll('.pa-b').forEach(function (b) { b.disabled = true; });
      outingApi(a === 'ok' ? 'confirm' : 'decline', { id: id, reason: a === 'no' ? card.querySelector('textarea').value : '' })
        .then(function () { load(true); }).catch(function (e2) { er.textContent = e2.message; card.querySelectorAll('.pa-b').forEach(function (b) { b.disabled = false; }); });
      return;
    }
    if (a === 'onew') { outingForm(); return; }
    if (a === 'send') { chatSend(); return; }
    if (a === 'feed') { feedSheet(); return; }
    if (a === 'refresh') { P.err = null; load(true); }
    else if (a === 'kids') kidsSheet();
    else if (a === 'logout') { if (window.doLogout) window.doLogout(); P.data = null; P.child = null; }
  }

  document.addEventListener('keydown', function (e) { if (e.target && e.target.id === 'pa-text' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); chatSend(); } });
  var bound = false;
  window.MP_PARENT = {
    start: function () {
      css();
      if (!bound) { document.addEventListener('click', onClick); bound = true;
        document.addEventListener('visibilitychange', function () { var s = document.getElementById('screen-parent'); if (!document.hidden && s && s.classList.contains('active')) load(false); }); }
      try { P.child = localStorage.getItem('mp_pa_child') || null; } catch (e) { }
      P.tab = 'home'; P.data = null; P.err = null; P.day = null; P.wk = 0; P.msgs = null;
      if (P.chatUnsub) { try { P.chatUnsub(); P.msgUnsub(); } catch (e) { } P.chatUnsub = null; }
      (function wait(n) { if (window.MP_PCHAT && window.MP_FB.me().uid) chatListen(); else if (n < 80) setTimeout(function () { wait(n + 1); }, 100); })(0);
      render(); load(true);
    }
  };
})();
