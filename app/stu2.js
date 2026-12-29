/* =========================================================
 *  학생 › 학생별 (선생님) — 왼쪽 학생 목록 + 학생 한 명 페이지 (흰 카드 + 골드 링)
 *  탭 번호 21. 다른 탭(성적·플래너·상벌점·코멘트·외출)은 그 학생이 선택된 채로 이어서 연다.
 * ========================================================= */
(function () {
  'use strict';
  var F = function () { return window.MP_FB; };
  var DAYS = ['월', '화', '수', '목', '금', '토'];
  var S = { sel: null, q: '', grade: '전체', cache: {}, df: null, dfAt: 0 };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function kst() { var n = new Date(); return new Date(n.getTime() + (9 * 60 + n.getTimezoneOffset()) * 60000); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function parseHMS(s) { if (!s) return 0; var a = String(s).split(':'); return (+a[0] || 0) * 3600 + (+a[1] || 0) * 60 + (+a[2] || 0); }
  function hm(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 3600) + ':' + p2(Math.floor(sec % 3600 / 60)); }
  var SVG = function (d, s, sw) { return '<svg width="' + (s || 16) + '" height="' + (s || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; };
  var IC = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', star: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>',
    msg: '<path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4.5 3.5v-3.5a2 2 0 0 1-1-1.7z"/>', chart: '<path d="M4 19h16M7 16v-5M12 16V7M17 16v-8"/>',
    doc: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5A.5.5 0 0 1 6.5 20V4a.5.5 0 0 1 .5-.5zM14 3.5V8h4"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    door: '<path d="M13 4h5a1 1 0 0 1 1 1v15M13 4 6 6v14l7 1zM10 12.5v.01"/>', book: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v15H6.5A1.5 1.5 0 0 0 5 20.5zM5 20.5V5.5M9 8h6"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', sun: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>'
  };
  var GC = [['#7FC49A', '#2D6B4A'], ['#D7737A', '#7B1D1D'], ['#EDD39C', '#B8892F']];
  var CSAT = { 2026: '2026-11-19', 2027: '2027-11-18', 2028: '2028-11-16' };
  function csatOf(y) { if (CSAT[y]) return CSAT[y]; var d = new Date(y, 10, 1), f = 1 + ((4 - d.getDay() + 7) % 7); return y + '-11-' + p2(f + 14); }
  /* 학생 학년 기준 수능 (앱 상단 D-day와 같은 규칙: 3월 새 학년) */
  function ddayFor(grade) {
    var td = ymd(kst()), Y = +td.slice(0, 4), M = +td.slice(5, 7), g = String(grade || ''), m, left = null;
    if ((m = g.match(/고등학교\s*([1-3])|^고\s*([1-3])/))) left = 3 - (+(m[1] || m[2]));
    else if ((m = g.match(/중학교\s*([1-3])|^중\s*([1-3])/))) left = 6 - (+(m[1] || m[2]));
    var y = left === null ? Y : (M >= 3 ? Y : Y - 1) + left, ds = csatOf(y);
    if (ds < td) { y = Y; ds = csatOf(y); if (ds < td) { y++; ds = csatOf(y); } }
    var n = Math.round((new Date(ds + 'T00:00:00+09:00') - new Date(td + 'T00:00:00+09:00')) / 864e5), pp = ds.split('-');
    return { n: n, label: (y + 1) + '학년도 수능', date: pp[0] + '. ' + (+pp[1]) + '. ' + (+pp[2]) };
  }
  function gShort(g) { g = String(g || ''); var m = g.match(/([1-3])/); if (/고/.test(g) && m) return '고' + m[1]; if (/중/.test(g) && m) return '중' + m[1]; return g.slice(0, 3); }
  function av(n, s, ring) { return window.T2 ? T2.av(n, s, ring) : ''; }

  function css() {
    if (document.getElementById('u2-css')) return;
    var st = document.createElement('style'); st.id = 'u2-css';
    st.textContent = [
      '.u2{--ink:#1C1617;--ink2:#4A4042;--ink3:#8E8486;--line:#ECE6E0;--soft:#F4EFEA;--gold:#B8892F;--burg:#7B1D1D;--red:#C0353B;--green:#2D6B4A;--navy:#24405F;display:grid;grid-template-columns:290px 1fr;gap:18px;padding:14px 0 28px;align-items:start}',
      '.t2-av{display:inline-grid;place-items:center;border-radius:50%;color:#fff;font-weight:700;flex:none;letter-spacing:-.04em}',
      '.u2-list{background:#fff;border:1px solid var(--line);border-radius:22px;overflow:hidden;position:sticky;top:0;max-height:calc(100vh - 120px);display:flex;flex-direction:column}',
      '.u2-lh{padding:16px 16px 8px}.u2-lh h3{margin:0;font-size:18px;font-weight:800;color:var(--ink);display:flex;align-items:baseline;gap:6px}.u2-lh h3 span{font:600 12px Inter,system-ui,sans-serif;color:var(--ink3)}',
      '.u2-srch{display:flex;align-items:center;gap:8px;height:38px;border-radius:12px;background:var(--soft);padding:0 12px;margin-top:10px;color:var(--ink3)}.u2-srch input{border:0;background:none;outline:none;flex:1;font:inherit;font-size:13px;color:var(--ink);min-width:0}',
      '.u2-fil{display:flex;gap:5px;flex-wrap:wrap;margin-top:10px}.u2-fil button{height:28px;padding:0 10px;border-radius:14px;font-size:12px;font-weight:700;border:0;background:var(--soft);color:var(--ink3);cursor:pointer;font-family:inherit}.u2-fil button.on{background:var(--ink);color:#fff}',
      '.u2-rows{overflow-y:auto;flex:1;padding-bottom:8px}',
      '.u2-sec{font-size:11px;font-weight:800;color:var(--ink3);letter-spacing:.04em;padding:12px 16px 4px}',
      '.u2-r{display:flex;align-items:center;gap:10px;padding:9px 16px;position:relative;cursor:pointer;width:100%;border:0;background:none;text-align:left;font-family:inherit}',
      '.u2-r:hover{background:#FBF7F3}.u2-r.on{background:#F7EFEA}.u2-r.on:before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:3px;border-radius:0 3px 3px 0;background:var(--burg)}',
      '.u2-r .x{flex:1;min-width:0}.u2-r .x b{font-size:13.5px;display:flex;align-items:center;gap:6px;color:var(--ink)}.u2-r .x b small{font-size:10.5px;color:var(--ink3);font-weight:700}.u2-r .x span{font-size:11.5px;font-weight:700}',
      '.u2-r .t{font:600 12px Inter,system-ui,sans-serif;color:var(--ink2);text-align:right}',
      '.u2-hd{display:flex;align-items:center;gap:18px;padding:18px 22px 18px 26px;border-radius:22px;background:#fff;border:1px solid var(--line);position:relative;box-shadow:0 10px 24px -20px rgba(60,20,20,.5);flex-wrap:wrap}',
      '.u2-hd:before{content:"";position:absolute;left:0;top:18px;bottom:18px;width:4px;border-radius:0 4px 4px 0;background:linear-gradient(180deg,#9B2433,#6A1520)}',
      '.u2-hd h2{margin:0;font-size:24px;font-weight:800;letter-spacing:-.04em;color:var(--ink);display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.u2-chip{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:7px;font-size:11px;font-weight:800;white-space:nowrap}',
      '.u2-sub{font-size:12.5px;color:var(--ink3);margin-top:4px}',
      '.u2-acts{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}',
      '.u2-btn{height:36px;padding:0 14px;border-radius:12px;font-size:12.5px;font-weight:800;display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid var(--line);color:var(--ink2);white-space:nowrap;cursor:pointer;font-family:inherit}',
      '.u2-btn.dk{background:var(--ink);color:#fff;border-color:var(--ink)}.u2-btn.dk svg{color:#E9CC92}',
      '.u2-dd{margin-left:auto;text-align:center;border-radius:16px;background:linear-gradient(180deg,#2B0A12,#4A0F1B);color:#FFF1DE;padding:12px 18px}',
      '.u2-dd .k{font-size:11px;color:#E9CC92;font-weight:700}.u2-dd .n{font:700 28px/1.1 Inter,system-ui,sans-serif;background:linear-gradient(180deg,#FFF6E6,#E9C98E);-webkit-background-clip:text;background-clip:text;color:transparent}.u2-dd .s{font-size:10.5px;opacity:.7}',
      '.u2-tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);margin:14px 0 16px;overflow-x:auto;scrollbar-width:none}',
      '.u2-tabs button{appearance:none;border:0;background:none;font:inherit;font-size:13.5px;font-weight:700;color:var(--ink3);padding:10px 13px 11px;position:relative;white-space:nowrap;cursor:pointer}',
      '.u2-tabs button.on{color:var(--ink)}.u2-tabs button.on:after{content:"";position:absolute;left:10px;right:10px;bottom:-1px;height:3px;border-radius:3px 3px 0 0;background:var(--burg)}',
      '.u2-g{display:grid;grid-template-columns:1.1fr 1fr 1fr;gap:16px}',
      '.u2-cd{background:#fff;border:1px solid var(--line);border-radius:20px;padding:16px 18px}',
      '.u2-ch{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:800;margin-bottom:12px;color:var(--ink)}.u2-ch svg{color:var(--gold)}.u2-ch span{margin-left:auto;font-size:11.5px;color:var(--ink3);font-weight:600}',
      '.u2-row{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line);font-size:12.5px;color:var(--ink2)}.u2-row:first-of-type{border-top:0}',
      '.u2-row .ic{width:30px;height:30px;border-radius:10px;display:grid;place-items:center;flex:none}.u2-row .r{margin-left:auto;font-weight:800}',
      '.u2-rings{background:linear-gradient(180deg,#FFFDF9,#FFF8EE);border-color:rgba(184,137,47,.2)}',
      '.u2-rg{display:flex;justify-content:space-around}.u2-rgi{display:flex;flex-direction:column;align-items:center;gap:6px}.u2-rgi .w{position:relative;width:70px;height:70px}.u2-rgi .w svg{width:100%;height:100%}.u2-rgi .w .v{position:absolute;inset:0;display:grid;place-items:center;text-align:center;line-height:1.05}.u2-rgi .w .v b{font:600 18px Inter,system-ui,sans-serif;color:var(--ink)}.u2-rgi .w .v small{display:block;font:500 9.5px Inter,system-ui,sans-serif;color:var(--ink3)}.u2-rgi span{font-size:11px;font-weight:700;color:var(--ink2)}',
      '.u2-bars{display:flex;align-items:flex-end;gap:10px;height:120px;padding:0 4px}.u2-bars div{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end}',
      '.u2-bars u{display:block;width:100%;border-radius:8px 8px 4px 4px;background:linear-gradient(180deg,#E3C68A,#B8892F);min-height:3px}.u2-bars .td u{background:linear-gradient(180deg,#B13A45,#7B1D1D)}.u2-bars em{font:600 10.5px Inter,system-ui,sans-serif;font-style:normal;color:var(--ink3)}.u2-bars b{font:700 10.5px Inter,system-ui,sans-serif;color:var(--ink2)}',
      '.u2-gr{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px}.u2-gr div{border-radius:14px;background:var(--soft);padding:10px 8px;text-align:center}.u2-gr span{font-size:11px;font-weight:700;color:var(--ink3);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.u2-gr b{display:block;font:700 22px/1.1 Inter,system-ui,sans-serif;margin-top:4px;color:var(--ink)}.u2-gr i{font-style:normal;font:700 10.5px Inter,system-ui,sans-serif}',
      '.u2-bal{font:700 30px/1 Inter,system-ui,sans-serif;letter-spacing:-.04em;color:var(--ink)}.u2-bal small{font-size:13px;color:var(--ink3);font-weight:600}',
      '.u2-pl{display:flex;align-items:center;gap:8px;font-size:12px;padding:7px 0;border-top:1px solid var(--line);color:var(--ink2)}.u2-pl b{margin-left:auto;font:700 12px Inter,system-ui,sans-serif}.u2-pl span:nth-child(2){flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.u2-empty{font-size:12.5px;color:var(--ink3);padding:10px 2px}',
      '.u2-back{display:none}','.u2>*,.u2-g>*,.u2-main{min-width:0}','.u2-hd>div{min-width:0}',
      '@media(max-width:1200px){.u2-g{grid-template-columns:1fr 1fr}}',
      '@media(max-width:820px){.u2{grid-template-columns:1fr}.u2-list{position:static;max-height:none}.u2.has .u2-list{display:none}.u2:not(.has) .u2-main{display:none}.u2-back{display:inline-flex}.u2-g{grid-template-columns:1fr}.u2-dd{margin-left:0}}'
    ].join('\n');
    document.head.appendChild(st);
  }
  var STC = { run: ['공부 중', 'var(--green)'], late: ['복귀 늦음', 'var(--red)'], out: ['외출', 'var(--burg)'], abs: ['결석', 'var(--navy)'], gone: ['조퇴', '#6B5E60'], rest: ['쉬는 중', 'var(--gold)'], none: ['아직', 'var(--ink3)'] };
  function statusOf(D, g, uid) {
    if (g.late.some(function (x) { return x.uid === uid; })) return 'late';
    if (g.out.some(function (x) { return x.uid === uid; })) return 'out';
    if (g.abs.some(function (x) { return x.uid === uid; })) return 'abs';
    if (g.gone.some(function (x) { return x.uid === uid; })) return 'gone';
    if (D.run[uid]) return 'run';
    if (D.secs[uid] > 0) return 'rest';
    return 'none';
  }
  function groups() { return window.OGX && OGX.ready() ? OGX.groups() : { late: [], out: [], abs: [], next: [], gone: [], back: 0 }; }
  function renderList() {
    var el = document.getElementById('u2-rows'); var D = window.T2 && T2.get(); if (!el || !D) return;
    var g = groups(), q = S.q.trim();
    var list = D.students.filter(function (s) { return (!q || (s.name || '').indexOf(q) >= 0) && (S.grade === '전체' || gShort(s.grade) === S.grade); }).map(function (s) { return { s: s, st: statusOf(D, g, s.uid) }; });
    list.sort(function (a, b) { return (a.s.name || '').localeCompare(b.s.name || '', 'ko'); });
    var attn = list.filter(function (x) { return x.st === 'late' || x.st === 'out' || x.st === 'abs' || x.st === 'none'; }), rest = list.filter(function (x) { return attn.indexOf(x) < 0; });
    var row = function (x) { var c = STC[x.st]; return '<button type="button" class="u2-r' + (S.sel === x.s.uid ? ' on' : '') + '" data-u2="sel" data-v="' + esc(x.s.uid) + '">' + av(x.s.name, 36, c[1]) + '<div class="x"><b>' + esc(x.s.name) + '<small>' + esc(gShort(x.s.grade)) + '</small></b><span style="color:' + c[1] + '">● ' + c[0] + '</span></div><div class="t">' + (D.secs[x.s.uid] ? hm(D.secs[x.s.uid]) : '') + '</div></button>'; };
    el.innerHTML = (attn.length ? '<div class="u2-sec">확인 필요 ' + attn.length + '</div>' + attn.map(row).join('') : '') + (rest.length ? '<div class="u2-sec">공부 중 · 쉬는 중 ' + rest.length + '</div>' + rest.map(row).join('') : '') + (!list.length ? '<div class="u2-empty" style="padding:16px">찾는 학생이 없어요</div>' : '');
    var cnt = document.getElementById('u2-cnt'); if (cnt) cnt.textContent = D.students.length + '명';
  }
  function weekDates() { var k = kst(), dow = (k.getDay() + 6) % 7, mon = new Date(k.getFullYear(), k.getMonth(), k.getDate() - dow); return DAYS.map(function (_, i) { return ymd(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i)); }); }
  function last7() { var k = kst(), a = []; for (var i = 6; i >= 0; i--) a.push(ymd(new Date(k.getFullYear(), k.getMonth(), k.getDate() - i))); return a; }
  function loadOne(uid) {
    if (S.cache[uid] && Date.now() - S.cache[uid].at < 60000) return Promise.resolve(S.cache[uid]);
    var f = F(), days = last7(), wk = weekDates(), all = days.concat(wk).filter(function (d, i, a) { return a.indexOf(d) === i; });
    var dfP = (S.df && Date.now() - S.dfAt < 120000) ? Promise.resolve(S.df) : (window.dfApi ? window.dfApi('status', {}).then(function (j) { S.df = j; S.dfAt = Date.now(); return j; }).catch(function () { return null; }) : Promise.resolve(null));
    return Promise.all([
      Promise.all(days.map(function (d) { return f.getDocs(f.query(f.collection(f.db, 'todos'), f.where('uid', '==', uid), f.where('date', '==', d))).catch(function () { return { docs: [] }; }); })),
      Promise.all(all.map(function (d) { return f.getDoc(f.doc(f.db, 'planners', uid + '_' + d)).catch(function () { return null; }); })),
      f.getDocs(f.query(f.collection(f.db, 'grades'), f.where('uid', '==', uid))).catch(function () { return { docs: [] }; }),
      f.getDocs(f.query(f.collection(f.db, 'points'), f.where('studentUid', '==', uid))).catch(function () { return { docs: [] }; }),
      f.getDocs(f.query(f.collection(f.db, 'wordAssign'), f.where('studentUid', '==', uid))).catch(function () { return { docs: [] }; }),
      dfP
    ]).then(function (r) {
      var now = Date.now(), study = days.map(function (d, i) { var s = 0; r[0][i].docs.forEach(function (x) { var t = x.data(); s += t.studyTime ? parseHMS(t.studyTime) : ((t.timerAccumMs || 0) + (t.timerRunning && typeof t.timerStartedAtMs === 'number' && now - t.timerStartedAtMs < 16 * 3600e3 ? now - t.timerStartedAtMs : 0)) / 1000; }); return { d: d, s: s }; });
      var plan = {}; all.forEach(function (d, i) { var x = r[1][i]; if (x && x.exists && x.exists() && x.data().submittedAt) { var t = x.data().submittedAt; plan[d] = t && t.toDate ? t.toDate() : true; } });
      var grades = r[2].docs.map(function (d) { return d.data(); }).filter(function (g) { return g.scores; }).sort(function (a, b) { return String(b.examDate || '').localeCompare(String(a.examDate || '')); });
      var plus = 0, minus = 0, off = 0, spend = 0, recent = [];
      r[3].docs.forEach(function (d) { var p = d.data(), n = parseInt(p.points, 10) || 0; if (p.type === 'plus') plus += n; else if (p.type === 'minus') minus += n; else if (p.type === 'offset') off += n; else if (p.type === 'spend') spend += n; recent.push(p); });
      recent.sort(function (a, b) { var ta = a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0, tb = b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0; return tb - ta; });
      var words = r[4].docs.map(function (d) { return d.data(); });
      var o = { at: Date.now(), study: study, plan: plan, grades: grades, pts: { plus: Math.max(0, plus - off - spend), minus: Math.max(0, minus - off), recent: recent.slice(0, 3) }, words: words, df: r[5], wk: wk };
      S.cache[uid] = o; return o;
    });
  }
  function ringH(v, t, k, id) { return window.T2 ? T2.ring(v, t, GC[k][0], GC[k][1], 'u' + id, 70) : ''; }
  function renderMain() {
    var el = document.getElementById('u2-main'); var D = window.T2 && T2.get(); if (!el || !D) return;
    var s = D.byUid[S.sel]; if (!s) { el.innerHTML = '<div class="u2-cd"><div class="u2-empty">왼쪽에서 학생을 고르세요</div></div>'; return; }
    var g = groups(), st = statusOf(D, g, s.uid), c = STC[st], dd = ddayFor(s.grade), td = ymd(kst());
    var head = '<div class="u2-hd"><button type="button" class="u2-btn u2-back" data-u2="back">‹ 목록</button>' + av(s.name, 60, '#B8892F') + '<div style="min-width:0"><h2>' + esc(s.name) + '<span class="u2-chip" style="background:#F6ECD7;color:#8A6418">' + esc(gShort(s.grade) || '학년 없음') + '</span><span class="u2-chip" style="background:' + (st === 'run' ? '#E3EFE7' : '#F4EFEA') + ';color:' + c[1] + '">● ' + c[0] + '</span></h2>'
      + '<div class="u2-sub">' + esc([s.school, s.univ ? '목표 ' + s.univ + (s.dept ? ' ' + s.dept : '') : ''].filter(Boolean).join(' · ') || '학교 정보 없음') + '</div>'
      + '<div class="u2-acts"><button type="button" class="u2-btn dk" data-u2="points">' + SVG(IC.star) + '상·벌점</button><button type="button" class="u2-btn" data-u2="comment">' + SVG(IC.msg) + '코멘트</button><button type="button" class="u2-btn" data-u2="grades">' + SVG(IC.chart) + '성적</button><button type="button" class="u2-btn" data-u2="planner">' + SVG(IC.doc) + '플래너</button>' + (st === 'abs' ? '' : '<button type="button" class="u2-btn" data-u2="absent">' + SVG('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M9.5 13.5l5 5M14.5 13.5l-5 5"/>') + '결석 처리</button>') + '</div></div>'
      + '<div class="u2-dd"><div class="k">' + esc(dd.label) + '까지</div><div class="n">' + (dd.n > 0 ? 'D-' + dd.n : 'D-DAY') + '</div><div class="s">' + esc(dd.date) + '</div></div></div>';
    var tabs = '<div class="u2-tabs"><button type="button" class="on">개요</button><button type="button" data-u2="planner">플래너</button><button type="button" data-u2="grades">성적</button><button type="button" data-u2="points">상벌점</button><button type="button" data-u2="comment">코멘트</button><button type="button" data-u2="tab" data-v="17">외출</button><button type="button" data-u2="tab" data-v="12">리포트</button></div>';
    var O = S.cache[s.uid];
    if (!O) { el.innerHTML = head + tabs + '<div class="u2-cd"><div class="u2-empty">불러오는 중…</div></div>'; return; }
    /* 오늘 */
    var outX = g.late.concat(g.out, g.next, g.gone).filter(function (x) { return x.uid === s.uid; })[0], absX = g.abs.filter(function (x) { return x.uid === s.uid; })[0];
    var pt = O.plan[td], ptTxt = pt ? (pt instanceof Date ? '제출 ' + p2(new Date(pt.getTime() + (9 * 60 + pt.getTimezoneOffset()) * 60000).getHours()) + ':' + p2(pt.getMinutes()) : '제출') : '아직';
    var j = O.df, dfS = j && j.students ? j.students.filter(function (x) { return x.uid === s.uid; })[0] : null, dfToday = '—', dfWeek = 0, dfTot = 0;
    if (dfS && !dfS.dfOff && dfS.dfGrade) { var pw = dfS.pweek || {}, sub = (j.subs || {})[s.uid] || {}; DAYS.forEach(function (d) { if (sub[d]) dfWeek++; }); dfTot = pw.week === j.curWeek && pw.dIdx >= 0 ? Math.min(6, pw.dIdx + 1) : 0; if (pw.week === j.curWeek && pw.dIdx >= 0 && pw.dIdx <= 5) { var x = sub[DAYS[pw.dIdx]]; dfToday = x ? x.score + '/' + x.total : '아직'; } }
    var row = function (ic, bg, fg, lab, r, rc) { return '<div class="u2-row"><span class="ic" style="background:' + bg + ';color:' + fg + '">' + SVG(IC[ic], 15) + '</span>' + lab + '<span class="r" style="' + (rc ? 'color:' + rc : '') + '">' + r + '</span></div>'; };
    var today = '<div class="u2-cd"><div class="u2-ch">' + SVG(IC.sun) + '오늘<span>' + (+td.slice(5, 7)) + '월 ' + (+td.slice(8)) + '일</span></div>'
      + row('doc', '#E3EFE7', 'var(--green)', '오늘의 플래너', ptTxt, pt ? 'var(--green)' : 'var(--red)')
      + row('clock', '#F6ECD7', 'var(--gold)', '오늘 순공', hm(D.secs[s.uid] || 0))
      + (absX ? row('door', '#E4EBF3', 'var(--navy)', '결석 · ' + esc(absX.academy), '종일', 'var(--navy)') : outX ? row('door', '#F6E6E3', 'var(--burg)', (outX.early ? '조퇴' : '외출') + ' · ' + esc(outX.academy), esc(outX.early ? outX.outS : outX.outS + '–' + outX.outE)) : row('door', '#F4EFEA', 'var(--ink3)', '외출 · 결석', '없음'))
      + row('book', '#E4EBF3', 'var(--navy)', 'Daily Finale 오늘', dfToday, dfToday === '아직' ? 'var(--red)' : 'var(--navy)') + '</div>';
    /* 이번 주 제출 */
    var wk = O.wk, passed = wk.filter(function (d) { return d <= td; });
    var planN = passed.filter(function (d) { return O.plan[d]; }).length;
    var wAs = O.words.filter(function (a) { return a.kind !== 'retest' && wk.indexOf(a.date) >= 0 && a.date <= td; }), wPass = wAs.filter(function (a) { return a.status === 'passed'; }).length;
    var reOpen = O.words.filter(function (a) { return a.kind === 'retest' && a.status === 'assigned'; });
    var rings = '<div class="u2-cd u2-rings"><div class="u2-ch">' + SVG(IC.check) + '이번 주 제출<span>월~토</span></div><div class="u2-rg">'
      + [['플래너', planN, passed.length], ['Daily Finale', dfWeek, dfTot], ['단어 Test', wPass, wAs.length]].map(function (x, k) { return '<div class="u2-rgi"><div class="w">' + ringH(x[1], x[2], k, k) + '<div class="v"><div><b>' + x[1] + '</b><small>/ ' + x[2] + '</small></div></div></div><span>' + x[0] + '</span></div>'; }).join('') + '</div>'
      + (reOpen.length ? '<div style="margin-top:14px;padding-top:10px;border-top:1px dashed rgba(184,137,47,.3);font-size:12px;color:var(--ink2)"><span class="u2-chip" style="background:#F7EDD8;color:#8A6418;margin-right:6px">재시험</span>단어 ' + esc(reOpen.map(function (a) { return a.title || ''; }).slice(0, 2).join(', ')) + '</div>' : '') + '</div>';
    /* 순공 7일 */
    var mx = Math.max.apply(null, O.study.map(function (x) { return x.s; }).concat([3600])), avg = O.study.reduce(function (a, x) { return a + x.s; }, 0) / 7;
    var bars = '<div class="u2-cd"><div class="u2-ch">' + SVG(IC.chart) + '순공 7일<span>하루 평균 ' + (avg / 3600).toFixed(1) + 'h</span></div><div class="u2-bars">' + O.study.map(function (x, i) { var dn = i === 6 ? '오늘' : ['일', '월', '화', '수', '목', '금', '토'][new Date(+x.d.slice(0, 4), +x.d.slice(5, 7) - 1, +x.d.slice(8)).getDay()]; return '<div class="' + (i === 6 ? 'td' : '') + '"><b>' + (x.s / 3600).toFixed(1) + '</b><u style="height:' + Math.round(x.s / mx * 80) + 'px"></u><em>' + dn + '</em></div>'; }).join('') + '</div></div>';
    /* 성적 */
    var gr = O.grades[0], prev = O.grades[1], grh;
    if (!gr) grh = '<div class="u2-empty">성적 기록이 없어요</div>';
    else grh = '<div class="u2-gr">' + Object.keys(gr.scores).map(function (k) { var x = gr.scores[k] || {}, pv = prev && prev.scores && prev.scores[k], gN = parseInt(x.grade, 10), pN = pv ? parseInt(pv.grade, 10) : NaN, dl = (!isNaN(gN) && !isNaN(pN)) ? pN - gN : null; return '<div><span>' + esc(x.label || k) + '</span><b>' + (x.grade ? esc(x.grade) : esc(x.score != null ? x.score : '—')) + '</b><i style="color:' + (dl > 0 ? 'var(--green)' : dl < 0 ? 'var(--red)' : 'var(--ink3)') + '">' + (dl > 0 ? '▲' + dl : dl < 0 ? '▼' + (-dl) : (x.grade ? '등급' : '점')) + '</i></div>'; }).join('') + '</div>';
    var grades = '<div class="u2-cd" style="grid-column:1/3"><div class="u2-ch">' + SVG(IC.chart) + '최근 성적' + (gr ? ' · ' + esc(gr.examName || '') : '') + '<span>' + (gr ? esc(gr.examDate || '') + (prev ? ' · 지난 시험 대비' : '') : '') + '</span></div>' + grh + '</div>';
    /* 상벌점 */
    var P = O.pts, grad = !!s.graduated;
    var pts = '<div class="u2-cd"><div class="u2-ch">' + SVG(IC.star) + '상벌점<span>' + (grad ? '졸업생 · 0으로 표시' : '순 ' + ((P.plus - P.minus) > 0 ? '+' : '') + (P.plus - P.minus) + '점') + '</span></div><div style="display:flex;align-items:flex-end;gap:22px"><div><div style="font-size:11px;color:var(--ink3);font-weight:700">상점</div><div class="u2-bal" style="color:var(--green)">' + (grad ? 0 : P.plus) + '<small>점</small></div></div><div><div style="font-size:11px;color:var(--ink3);font-weight:700">벌점</div><div class="u2-bal" style="color:var(--red)">' + (grad ? 0 : P.minus) + '<small>점</small></div></div></div>'
      + (P.recent.length ? P.recent.map(function (p) { var pl = p.type === 'plus'; return '<div class="u2-pl"><span class="u2-chip" style="background:' + (pl ? '#E3EFE7' : '#FBE5E3') + ';color:' + (pl ? 'var(--green)' : 'var(--red)') + '">' + (pl ? '상점' : p.type === 'minus' ? '벌점' : p.type === 'offset' ? '상쇄' : '사용') + '</span><span>' + esc(p.reason || '') + '</span><b style="color:' + (pl ? 'var(--green)' : 'var(--red)') + '">' + (pl ? '+' : '−') + (parseInt(p.points, 10) || 0) + '</b></div>'; }).join('') : '<div class="u2-empty">아직 기록이 없어요</div>') + '</div>';
    el.innerHTML = head + tabs + '<div class="u2-g">' + today + rings + bars + grades + pts + '</div>';
  }
  function select(uid) {
    S.sel = uid; var root = document.getElementById('u2'); if (root) root.classList.add('has');
    renderList(); renderMain();
    loadOne(uid).then(function () { if (S.sel === uid) renderMain(); }).catch(function (e) { var el = document.getElementById('u2-main'); if (el) el.insertAdjacentHTML('beforeend', '<div class="u2-empty">불러오지 못했어요: ' + esc(e.message) + '</div>'); });
  }
  function goGrades(uid) { window.teacherTab(2); var n = 0; (function w() { var sel = document.getElementById('t-grade-student'); if (sel && window.loadStudentGrades) { sel.value = uid; window.loadStudentGrades(uid); } else if (n++ < 40) setTimeout(w, 150); })(); }
  function goPoints(uid) { window.teacherTab(3); var n = 0; (function w() { var cb = document.querySelector('.reward-student-cb[value="' + uid + '"]'); if (cb) { if (!cb.checked) cb.click(); cb.scrollIntoView({ block: 'center' }); } else if (n++ < 40) setTimeout(w, 150); })(); }
  function onClick(e) {
    var b = e.target.closest('[data-u2]'); if (!b) return;
    var a = b.getAttribute('data-u2'), v = b.getAttribute('data-v');
    if (a === 'sel') select(v);
    else if (a === 'grade') { S.grade = v; document.querySelectorAll('.u2-fil button').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-v') === v); }); renderList(); }
    else if (a === 'back') { S.sel = null; document.getElementById('u2').classList.remove('has'); renderList(); }
    else if (a === 'comment') { if (window.goToStudentComment) window.goToStudentComment(S.sel); }
    else if (a === 'grades') goGrades(S.sel);
    else if (a === 'points') goPoints(S.sel);
    else if (a === 'absent') { var su = (window.T2 && T2.get() && (T2.get().byUid || {})[S.sel]) || null; if (window.OGX && OGX.absent) OGX.absent(su || { uid: S.sel, name: '' }); }
    else if (a === 'planner') window.teacherTab(1);
    else if (a === 'tab') window.teacherTab(+v);
  }
  function mount(c) {
    css();
    c.innerHTML = '<div class="teacher-content-inner"><div class="u2" id="u2"><aside class="u2-list"><div class="u2-lh"><h3>학생 <span id="u2-cnt"></span></h3><label class="u2-srch">' + SVG(IC.search, 15) + '<input type="search" id="u2-q" placeholder="이름으로 찾기" value="' + esc(S.q) + '" aria-label="학생 이름 찾기"></label>'
      + '<div class="u2-fil">' + ['전체', '고1', '고2', '고3'].map(function (g) { return '<button type="button" class="' + (g === S.grade ? 'on' : '') + '" data-u2="grade" data-v="' + g + '">' + g + '</button>'; }).join('') + '</div></div><div class="u2-rows" id="u2-rows"><div class="u2-empty" style="padding:16px">불러오는 중…</div></div></aside><div class="u2-main" id="u2-main"></div></div></div>';
    var root = document.getElementById('u2'); root.addEventListener('click', onClick);
    document.getElementById('u2-q').addEventListener('input', function (e) { S.q = e.target.value; renderList(); });
    if (S.sel) root.classList.add('has');
    var go = function () { renderList(); var D = T2.get(); if (!S.sel && D && D.students.length && window.innerWidth > 820) S.sel = D.students.slice().sort(function (a, b) { return (a.name || '').localeCompare(b.name || '', 'ko'); })[0].uid; if (S.sel) select(S.sel); else renderMain(); };
    if (T2.get()) go();
    T2.load(false).then(go).catch(function (e) { var r = document.getElementById('u2-rows'); if (r) r.innerHTML = '<div class="u2-empty" style="padding:16px">불러오지 못했어요: ' + esc(e.message) + '</div>'; });
  }
  window.openStudentPage = function (uid) { S.sel = uid; window.teacherTab(21); };
  function hook() {
    if (!window.renderTeacher || !window.MP_FB || !window.T2 || window.renderTeacher._u2) return false;
    var _rt = window.renderTeacher;
    window.renderTeacher = function (i) {
      if (i !== 21) return _rt.apply(this, arguments);
      try { _rt.call(this, -1); } catch (e) { }
      var c = document.getElementById('teacher-content'); if (!c) return;
      mount(c);
    };
    window.renderTeacher._u2 = true;
    return true;
  }
  (function wait(n) { if (!hook() && n < 400) setTimeout(function () { wait(n + 1); }, 50); })(0);
})();
