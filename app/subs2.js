/* =========================================================
 *  학습 › 제출 현황 (선생님) — Daily Finale + 단어 Test를 학생 × 요일 표로 한눈에, 인쇄까지
 *  탭 번호 20. 흰 카드 + 골드 링 디자인.
 * ========================================================= */
(function () {
  'use strict';
  var F = function () { return window.MP_FB; };
  var DAYS = ['월', '화', '수', '목', '금', '토'];
  var S = { week: null, grade: '전체', data: null, loading: false };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function kst() { var n = new Date(); return new Date(n.getTime() + (9 * 60 + n.getTimezoneOffset()) * 60000); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  var SVG = function (d, s, sw) { return '<svg width="' + (s || 16) + '" height="' + (s || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; };
  var IC = { print: '<path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z"/>', send: '<path d="M4 11.5 20 4l-6.5 16-2.5-6.5z"/>', l: '<path d="m15 18-6-6 6-6"/>', r: '<path d="m9 6 6 6-6 6"/>', alert: '<path d="M12 4 3 19.5h18zM12 10v4.5M12 17v.01"/>', abc: '<path d="M4 17 7 7l3 10M5 14h4M13 7v10h3a2.5 2.5 0 0 0 0-5h-3 2.5a2.5 2.5 0 0 0 0-5z"/>' };
  var AVC = ['#8C2A2A', '#B07A2A', '#2F4B6E', '#3E6B4F', '#6B3E5E', '#7A5A3A', '#4A5A7A', '#9A4A3A'];
  function av(name, size) { name = name || '?'; var c = AVC[Array.from(name).reduce(function (a, ch) { return a + ch.charCodeAt(0); }, 0) % AVC.length]; return '<span class="s2-av" style="width:' + size + 'px;height:' + size + 'px;background:' + c + ';font-size:' + Math.round(size * .46) + 'px">' + esc(name.slice(1, 2) || name) + '</span>'; }
  function gradeShort(s) { var g = String(s.dfGrade || s.grade || ''), m = g.match(/([1-3])/); if (/고/.test(g) && m) return '고' + m[1]; if (/중/.test(g) && m) return '중' + m[1]; if (/N수/.test(g)) return 'N수'; return g.slice(0, 3); }

  function load() {
    var f = F(), br = f.me().branch;
    S.loading = true;
    return Promise.all([f.loadStudents(), window.dfApi('status', S.week ? { week: S.week } : {})]).then(function (r) {
      var j = r[1], studs = (r[0] || []).filter(function (s) { return !s.graduated && !s.suspended; });
      if (!S.week) S.week = j.curWeek;
      var dfBy = {}; (j.students || []).forEach(function (s) { dfBy[s.uid] = s; });
      var dates = j.days.map(function (d) { return d.date; });
      return f.getDocs(f.query(f.collection(f.db, 'wordAssign'), f.where('date', '>=', dates[0]), f.where('date', '<=', dates[5]))).catch(function () { return { docs: [] }; }).then(function (ws) {
        var w = {};
        ws.docs.forEach(function (d) { var a = d.data(); if (a.branch && a.branch !== br) return; var k = a.studentUid + '|' + a.date; (w[k] || (w[k] = [])).push(a); });
        // 학생별 Daily Finale 시작일: 개인 시작일(일정 미루기 포함)과 가입일(또는 교사가 정한 dfJoin) 중 늦은 날 — 그 전 칸은 '시작 전'
        var startOf = {};
        studs.forEach(function (s) {
          var own = (dfBy[s.uid] || {}).ownStart || j.start, ca = s.createdAt, cd = null;
          if (ca && ca.toDate) cd = ymd(new Date(ca.toDate().getTime() + (9 * 60 + new Date().getTimezoneOffset()) * 60000));
          else if (typeof ca === 'number') cd = ymd(new Date(ca + (9 * 60 + new Date().getTimezoneOffset()) * 60000));
          var jn = /^\d{4}-\d\d-\d\d$/.test(String(s.dfJoin || '')) ? s.dfJoin : cd;
          startOf[s.uid] = jn && jn > own ? jn : own;
        });
        S.data = { j: j, studs: studs, dfBy: dfBy, dates: dates, w: w, today: ymd(kst()), startOf: startOf };
        S.loading = false; return S.data;
      });
    }).catch(function (e) { S.loading = false; throw e; });
  }
  /* 한 칸의 상태 */
  function dfCell(D, uid, i) {
    var date = D.dates[i], td = D.today;
    var x = D.j.byDate ? ((D.j.byDate[uid] || {})[date]) : ((D.j.subs || {})[uid] || {})[DAYS[i]];
    if (x && x.brk) return { k: 'pre', t: '—', sub: '휴식' };
    if (x && x.pre) x = null;
    if (!x && D.startOf && D.startOf[uid] && date < D.startOf[uid]) return { k: 'pre', t: '—', sub: '시작 전' };
    if (x) return { k: x.status === 'corrected' ? 'ok' : 'late', t: x.score + '/' + x.total, sub: x.status === 'corrected' ? '' : '교정 전', id: x.id };
    if (date > td) return { k: 'off', t: '' };
    if (date === td) return { k: 'wait', t: '아직' };
    return { k: 'miss', t: '✕' };
  }
  function wdCell(D, uid, i) {
    var list = D.w[uid + '|' + D.dates[i]] || [], date = D.dates[i], td = D.today;
    var main = list.filter(function (a) { return a.kind !== 'retest'; }), re = list.filter(function (a) { return a.kind === 'retest'; });
    if (!main.length && !re.length) return { k: 'none', t: '' };
    if (date > td) return { k: 'off', t: '예정', sched: 1 };
    var all = main.length ? main : re;
    var passed = all.filter(function (a) { return a.status === 'passed'; }), failed = all.filter(function (a) { return a.status === 'failed'; }), open = all.filter(function (a) { return a.status === 'assigned'; });
    var best = all.reduce(function (m, a) { return a.bestScore != null ? Math.max(m, a.bestScore) : m; }, -1);
    if (open.length && !passed.length && !failed.length) return date < td ? { k: 'miss', t: '✕' } : { k: 'wait', t: '아직' };
    if (failed.length || re.some(function (a) { return a.status === 'assigned'; })) return { k: 'late', t: best >= 0 ? String(best) : '', sub: '재시험' };
    return { k: 'ok', t: best >= 0 ? String(best) : '✓' };
  }
  function rows(D) {
    var list = D.studs.map(function (s) { var d = D.dfBy[s.uid] || {}; return { uid: s.uid, name: s.name, g: gradeShort({ grade: s.grade }) || '-', df: !!(d.dfGrade && !d.dfOff) }; });
    if (S.grade !== '전체') list = list.filter(function (s) { return s.g === S.grade; });
    return list.sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
  }
  function stats(D, list) {
    var dfN = 0, dfD = 0, dfSum = 0, dfCnt = 0, wN = 0, wP = 0, missToday = [], retest = [];
    list.forEach(function (s) {
      DAYS.forEach(function (_, i) {
        if (s.df) { var c = dfCell(D, s.uid, i); if (c.k !== 'off' && c.k !== 'wait' && c.k !== 'pre') { dfN++; if (c.k === 'ok' || c.k === 'late') dfD++; } var x = D.j.byDate ? ((D.j.byDate[s.uid] || {})[D.dates[i]]) : ((D.j.subs || {})[s.uid] || {})[DAYS[i]]; if (x && x.total && !x.pre && !x.brk) { dfSum += x.score / x.total * 5; dfCnt++; } }
        var w = wdCell(D, s.uid, i); if (w.k !== 'none' && w.k !== 'wait' && !w.sched) { wN++; if (w.k === 'ok') wP++; } if (w.sub === '재시험') retest.push(s);
      });
      var ti = D.dates.indexOf(D.today);
      if (ti >= 0) { var a = s.df && dfCell(D, s.uid, ti).k === 'wait', b = wdCell(D, s.uid, ti).k === 'wait'; if (a || b) missToday.push({ s: s, df: a, wd: b }); }
    });
    retest = retest.filter(function (s, i, arr) { return arr.indexOf(s) === i; });
    return { df: dfN ? Math.round(dfD / dfN * 100) : null, wd: wN ? Math.round(wP / wN * 100) : null, avg: dfCnt ? Math.round(dfSum / dfCnt * 10) / 10 : null, missToday: missToday, retest: retest };
  }
  function ring(pct, c1, c2, id) {
    var size = 50, sw = 5.5, r = (size - sw) / 2 - 2, C = 2 * Math.PI * r, p = Math.max(0, Math.min(1, (pct || 0) / 100)), c = size / 2;
    var ang = -Math.PI / 2 + 2 * Math.PI * p, ex = c + r * Math.cos(ang), ey = c + r * Math.sin(ang);
    return '<svg width="' + size + '" height="' + size + '" aria-hidden="true"><defs><linearGradient id="s2g' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + c1 + '"/><stop offset="1" stop-color="' + c2 + '"/></linearGradient></defs><circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="#F2E9DD" stroke-width="' + sw + '"/>' + (p > 0 ? '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="url(#s2g' + id + ')" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + (C * p).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 ' + c + ' ' + c + ')"/>' : '') + '<circle cx="' + ex.toFixed(1) + '" cy="' + ey.toFixed(1) + '" r="3.6" fill="#fff" stroke="' + c2 + '" stroke-width="1.8"/></svg>';
  }
  function css() {
    if (document.getElementById('s2-css')) return;
    var st = document.createElement('style'); st.id = 's2-css';
    st.textContent = [
      '.s2{--ink:#1C1617;--ink2:#4A4042;--ink3:#8E8486;--line:#ECE6E0;--soft:#F4EFEA;--gold:#B8892F;--burg:#7B1D1D;--red:#C0353B;--green:#2D6B4A;display:flex;flex-direction:column;gap:14px;padding:16px 0 28px}',
      '.s2-av{display:inline-grid;place-items:center;border-radius:50%;color:#fff;font-weight:700;flex:none}',
      '.s2-hd{display:flex;align-items:center;gap:20px;padding:14px 22px 14px 26px;border-radius:20px;background:#fff;border:1px solid var(--line);position:relative;box-shadow:0 10px 24px -20px rgba(60,20,20,.5);flex-wrap:wrap}',
      '.s2-hd:before{content:"";position:absolute;left:0;top:16px;bottom:16px;width:4px;border-radius:0 4px 4px 0;background:linear-gradient(180deg,#9B2433,#6A1520)}',
      '.s2-hd h2{font-size:21px;font-weight:800;letter-spacing:-.04em;color:var(--ink);margin:0}',
      '.s2-wk{display:flex;align-items:center;gap:6px;margin-top:4px;font-size:12.5px;color:var(--ink3)}',
      '.s2-wk button{width:26px;height:26px;border-radius:8px;border:1px solid var(--line);background:#fff;display:grid;place-items:center;cursor:pointer;color:var(--ink2)}',
      '.s2-wk b{color:var(--ink);font-size:13px}',
      '.s2-kr{display:flex;align-items:center;gap:10px;padding-left:18px;border-left:1px solid var(--line)}',
      '.s2-kr span{font-size:11.5px;color:var(--ink3);display:block}.s2-kr b{font:700 20px/1.1 Inter,system-ui,sans-serif;letter-spacing:-.03em;color:var(--ink)}.s2-kr b small{font-size:12px;color:var(--ink3);font-weight:500}',
      '.s2-act{margin-left:auto;display:flex;gap:8px}',
      '.s2-btn{height:36px;padding:0 14px;border-radius:12px;font-size:12.5px;font-weight:800;display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid var(--line);color:var(--ink2);white-space:nowrap;cursor:pointer;font-family:inherit}',
      '.s2-btn.dk{background:var(--ink);color:#fff;border-color:var(--ink)}',
      '.s2-ctl{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.s2-seg{display:inline-flex;background:var(--soft);border-radius:12px;padding:3px;gap:2px}',
      '.s2-seg button{padding:7px 13px;border-radius:9px;font-size:12.5px;color:var(--ink3);font-weight:700;border:0;background:none;cursor:pointer;font-family:inherit}',
      '.s2-seg button.on{background:#fff;color:var(--burg);box-shadow:0 1px 3px rgba(60,20,20,.1)}',
      '.s2-lgd{margin-left:auto;display:flex;gap:10px;font-size:11.5px;color:var(--ink3);font-weight:600;align-items:center;flex-wrap:wrap}',
      '.s2-wrap{display:grid;grid-template-columns:1fr 270px;gap:16px;align-items:start}',
      '.s2-mx{background:#fff;border:1px solid var(--line);border-radius:20px;overflow:auto}',
      '.s2-mx table{width:100%;border-collapse:collapse;min-width:760px}',
      '.s2-mx th{font-size:11.5px;font-weight:800;color:var(--ink3);padding:10px 4px 8px;text-align:center;background:#FCFAF7;border-bottom:1px solid var(--line);position:sticky;top:0}',
      '.s2-mx th b{display:block;font:700 13px Inter,system-ui,sans-serif;color:var(--ink)}',
      '.s2-mx th.td{background:#FBF1DE}.s2-mx th.td b{color:var(--burg)}',
      '.s2-mx th .sb{display:flex;justify-content:center;gap:4px;margin-top:5px;font-size:9.5px;font-weight:700}.s2-mx th .sb span{width:42px}',
      '.s2-mx td{padding:6px 3px;border-bottom:1px solid #F3EEE8;text-align:center}.s2-mx td.td{background:#FFFAF0}',
      '.s2-mx td.nm{text-align:left;padding-left:16px;white-space:nowrap}.s2-mx td.nm div{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:800;color:var(--ink)}.s2-mx td.nm small{font-size:10.5px;color:var(--ink3);font-weight:700}',
      '.s2-pair{display:flex;justify-content:center;gap:4px}',
      '.s2-btnc{border:0;font:inherit;cursor:pointer}.s2-btnc:hover{box-shadow:0 0 0 1.5px rgba(123,29,29,.35) inset}',
      '.s2-c{width:42px;height:30px;border-radius:8px;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;font:700 12px/1 Inter,system-ui,sans-serif}',
      '.s2-c i{font-style:normal;font:700 8.5px/1 system-ui,sans-serif;margin-top:2px}',
      '.s2-c.ok{background:#E6F1EA;color:#2D6B4A}.s2-c.late{background:#FBF0DA;color:#9A6A15}.s2-c.miss{background:#FBE4E2;color:#C0353B}.s2-c.wait{background:#F3EFEA;color:#A79C98;font-size:10.5px}.s2-c.pre{background:repeating-linear-gradient(135deg,#F6F2ED 0 4px,#FBF8F4 4px 8px);color:#B8AEA8;font-size:11px}.s2-c.off{color:#B8AEA8;font-size:10px}.s2-c.off,.s2-c.none{background:repeating-linear-gradient(135deg,#F6F2ED 0 4px,#FBF9F6 4px 8px)}',
      '.s2-sum{width:104px;padding-right:14px!important}.s2-sum span{font:700 11px Inter,system-ui,sans-serif;display:flex;justify-content:space-between;margin-bottom:3px;color:var(--ink2)}.s2-sum .b{height:6px;border-radius:3px;background:var(--soft);overflow:hidden;margin-bottom:5px}.s2-sum .b u{display:block;height:100%}',
      '.s2-side .cd{background:#fff;border:1px solid var(--line);border-radius:20px;padding:16px;margin-bottom:14px}',
      '.s2-side .ch{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:800;margin-bottom:8px;color:var(--ink)}.s2-side .ch svg{color:var(--gold)}.s2-side .ch span{margin-left:auto;font-size:11px;color:var(--ink3);font-weight:600}',
      '.s2-mr{display:flex;align-items:center;gap:9px;padding:8px 0;border-top:1px solid var(--line);font-size:12.5px}.s2-mr .x{flex:1;min-width:0}.s2-mr .x b{display:block;color:var(--ink)}.s2-mr .x span{font-size:11px;color:var(--ink3)}',
      '.s2-go{height:30px;padding:0 11px;border-radius:10px;font-size:11.5px;font-weight:800;background:var(--ink);color:#fff;border:0;cursor:pointer;font-family:inherit}',
      '.s2-empty{font-size:12.5px;color:var(--ink3);padding:8px 0}',
      '@media(max-width:1100px){.s2-wrap{grid-template-columns:1fr}.s2-act{margin-left:0}}'
    ].join('\n');
    document.head.appendChild(st);
  }
  function render() {
    var el = document.getElementById('s2'); if (!el) return;
    var D = S.data; if (!D) return;
    var list = rows(D), st = stats(D, list), ti = D.dates.indexOf(D.today), wn = S.week;
    var th = '<th style="text-align:left;padding-left:16px">학생</th>' + D.dates.map(function (dt, i) { return '<th class="' + (i === ti ? 'td' : '') + '">' + DAYS[i] + '<b>' + (+dt.slice(5, 7)) + '/' + (+dt.slice(8)) + '</b><div class="sb"><span>DF</span><span>단어</span></div></th>'; }).join('') + '<th>이번 주</th>';
    var tr = list.map(function (s) {
      var dfn = 0, wdn = 0, dft = 0, wdt = 0;
      var tds = DAYS.map(function (_, i) {
        var a = s.df ? dfCell(D, s.uid, i) : { k: 'none', t: '' }, b = wdCell(D, s.uid, i);
        if (s.df && a.k !== 'off' && a.k !== 'wait' && a.k !== 'pre') { dft++; if (a.k === 'ok' || a.k === 'late') dfn++; }
        if (b.k !== 'none' && !b.sched && b.k !== 'wait') { wdt++; if (b.k === 'ok') wdn++; }
        var cel = function (c) { var inner = esc(c.t) + (c.sub ? '<i>' + esc(c.sub) + '</i>' : ''); return c.id ? '<button type="button" class="s2-c ' + c.k + ' s2-btnc" data-s2="sub" data-v="' + esc(c.id) + '" title="제출 자세히 · 제출 취소">' + inner + '</button>' : '<span class="s2-c ' + c.k + '">' + inner + '</span>'; };
        return '<td class="' + (i === ti ? 'td' : '') + '"><div class="s2-pair">' + cel(a) + cel(b) + '</div></td>';
      }).join('');
      return '<tr><td class="nm"><div>' + av(s.name, 26) + esc(s.name) + '<small>' + esc(s.g) + '</small></div></td>' + tds
        + '<td class="s2-sum"><span><em style="font-style:normal;color:var(--ink3)">DF</em>' + (s.df && dft ? dfn + '/' + dft : '—') + '</span><div class="b"><u style="width:' + (dft ? dfn / dft * 100 : 0) + '%;background:#2D6B4A"></u></div><span><em style="font-style:normal;color:var(--ink3)">단어</em>' + (wdt ? wdn + '/' + wdt : '—') + '</span><div class="b"><u style="width:' + (wdt ? wdn / wdt * 100 : 0) + '%;background:#B8892F"></u></div></td></tr>';
    }).join('');
    var kr = function (pct, lab, i, txt) { var c = [['#7FC49A', '#2D6B4A'], ['#EDD39C', '#B8892F'], ['#D7737A', '#7B1D1D']][i]; return '<div class="s2-kr">' + ring(pct, c[0], c[1], i) + '<div><span>' + lab + '</span><b>' + txt + '</b></div></div>'; };
    var mt = st.missToday.length ? st.missToday.slice(0, 8).map(function (m) { return '<div class="s2-mr">' + av(m.s.name, 30) + '<div class="x"><b>' + esc(m.s.name) + '</b><span>' + [m.df ? 'Daily Finale' : '', m.wd ? '단어 Test' : ''].filter(Boolean).join(' · ') + ' 아직 안 냄</span></div><button type="button" class="s2-go" data-s2="ping" data-v="' + esc(m.s.uid) + '">알림</button></div>'; }).join('') + (st.missToday.length > 8 ? '<div class="s2-empty">외 ' + (st.missToday.length - 8) + '명</div>' : '') : '<div class="s2-empty">' + (ti >= 0 ? '오늘 낼 것을 모두 냈어요 ✨' : '이 주에는 오늘이 없어요') + '</div>';
    var rt = st.retest.length ? st.retest.slice(0, 6).map(function (s) { return '<div class="s2-mr">' + av(s.name, 30) + '<div class="x"><b>' + esc(s.name) + '</b><span>단어 재시험</span></div><button type="button" class="s2-go" style="background:var(--soft);color:var(--ink2)" data-s2="tab" data-v="14">보기</button></div>'; }).join('') : '<div class="s2-empty">재시험 대기가 없어요</div>';
    el.innerHTML = '<div class="s2-hd"><div><h2>제출 현황</h2><div class="s2-wk"><button type="button" data-s2="wk" data-v="-1" aria-label="이전 주">' + SVG(IC.l, 14) + '</button><b>' + wn + '주차</b><span>' + (+D.dates[0].slice(5, 7)) + '/' + (+D.dates[0].slice(8)) + ' ~ ' + (+D.dates[5].slice(5, 7)) + '/' + (+D.dates[5].slice(8)) + '</span><button type="button" data-s2="wk" data-v="1" aria-label="다음 주">' + SVG(IC.r, 14) + '</button></div></div>'
      + kr(st.df, 'Daily Finale 제출률', 0, st.df == null ? '—' : st.df + '<small>%</small>') + kr(st.wd, '단어 Test 통과율', 1, st.wd == null ? '—' : st.wd + '<small>%</small>') + kr(st.avg == null ? 0 : st.avg / 5 * 100, 'DF 평균 점수', 2, st.avg == null ? '—' : st.avg + '<small>/5</small>')
      + '<div class="s2-act"><button type="button" class="s2-btn" data-s2="print">' + SVG(IC.print) + '인쇄</button>' + (st.missToday.length ? '<button type="button" class="s2-btn dk" data-s2="pingall">' + SVG(IC.send) + '아직 안 낸 학생에게 알림</button>' : '') + '</div></div>'
      + '<div class="s2-ctl"><div class="s2-seg">' + ['전체', '고1', '고2', '고3'].map(function (g) { return '<button type="button" class="' + (g === S.grade ? 'on' : '') + '" data-s2="grade" data-v="' + g + '">' + g + '</button>'; }).join('') + '</div>'
      + '<div class="s2-lgd"><span class="s2-c ok" style="height:22px">5/5</span>제출 <span class="s2-c late" style="height:22px">3<i>교정 전</i></span>교정 전·재시험 <span class="s2-c miss" style="height:22px">✕</span>미제출 <span class="s2-c pre" style="height:22px">—</span>시작 전 <span class="s2-c wait" style="height:22px">아직</span>오늘 아직</div></div>'
      + '<div class="s2-wrap"><div class="s2-mx"><table><thead><tr>' + th + '</tr></thead><tbody>' + (tr || '<tr><td colspan="8" class="s2-empty" style="padding:20px">학생이 없어요</td></tr>') + '</tbody></table></div>'
      + '<div class="s2-side"><div class="cd"><div class="ch">' + SVG(IC.alert) + '오늘 아직 안 낸 학생<span>' + st.missToday.length + '명</span></div>' + mt + '</div><div class="cd"><div class="ch">' + SVG(IC.abc) + '재시험 대기<span>' + st.retest.length + '명</span></div>' + rt + '</div></div></div>';
    S.last = { list: list, st: st };
  }
  function ping(uids) {
    var f = F(); if (!uids.length) return;
    if (!confirm(uids.length + '명에게 "오늘 Daily Finale·단어 Test 아직 안 냈어요" 알림을 보낼까요?')) return;
    try { f.push(uids, '오늘 과제를 아직 안 냈어요', 'Daily Finale·단어 Test를 확인하고 제출해 주세요.', { tab: 'exam' }); alert('알림을 보냈어요'); } catch (e) { alert('알림을 보내지 못했어요'); }
  }
  function printNow() {
    var D = S.data; if (!D) return; var list = rows(D);
    var head = '<tr><th class="n">학생</th>' + D.dates.map(function (dt, i) { return '<th colspan="2">' + DAYS[i] + ' ' + (+dt.slice(5, 7)) + '/' + (+dt.slice(8)) + '</th>'; }).join('') + '<th>DF</th><th>단어</th></tr><tr><th></th>' + DAYS.map(function () { return '<th class="s">DF</th><th class="s">단어</th>'; }).join('') + '<th></th><th></th></tr>';
    var body = list.map(function (s) {
      var dfn = 0, dft = 0, wdn = 0, wdt = 0;
      var tds = DAYS.map(function (_, i) { var a = s.df ? dfCell(D, s.uid, i) : { k: 'none', t: '' }, b = wdCell(D, s.uid, i); if (s.df && a.k !== 'off' && a.k !== 'wait' && a.k !== 'pre') { dft++; if (a.k === 'ok' || a.k === 'late') dfn++; } if (b.k !== 'none' && !b.sched && b.k !== 'wait') { wdt++; if (b.k === 'ok') wdn++; } var f = function (c) { return '<td class="' + c.k + '">' + esc(c.t) + (c.sub ? '<small>' + esc(c.sub) + '</small>' : '') + '</td>'; }; return f(a) + f(b); }).join('');
      return '<tr><td class="n">' + esc(s.name) + ' <small>' + esc(s.g) + '</small></td>' + tds + '<td><b>' + (s.df && dft ? dfn + '/' + dft : '—') + '</b></td><td><b>' + (wdt ? wdn + '/' + wdt : '—') + '</b></td></tr>';
    }).join('');
    var w = window.open('', '_blank'); if (!w) { alert('팝업이 막혀 있어요. 팝업을 허용해 주세요.'); return; }
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>제출 현황 ' + S.week + '주차</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Pretendard,"Noto Sans KR",sans-serif;color:#1C1617}h1{font-size:18px;margin:0 0 2px}p{margin:0 0 10px;font-size:11px;color:#7A6060}table{width:100%;border-collapse:collapse;font-size:10.5px}th,td{border:1px solid #E5DDD5;padding:4px 3px;text-align:center}th{background:#F7F1EA}th.s{font-size:9px;color:#8E8486}td.n,th.n{text-align:left;white-space:nowrap}td small{display:block;font-size:8px}.ok{background:#E6F1EA;color:#2D6B4A}.late{background:#FBF0DA;color:#9A6A15}.miss{background:#FBE4E2;color:#C0353B}.wait{color:#A79C98}.off,.none{background:#FAF8F5}.pre{background:#F4F1EC;color:#B8AEA8}tr{page-break-inside:avoid}.ft{margin-top:8px;font-size:9.5px;color:#8E8486}</style></head><body>'
      + '<h1>제출 현황 · ' + S.week + '주차 (' + D.dates[0] + ' ~ ' + D.dates[5] + ')</h1><p>멘토즈 스터디카페 울산송정점 · ' + (S.grade === '전체' ? '전체 학년' : S.grade) + ' · Daily Finale 점수 / 단어 Test 점수 · ✕ 미제출 · — 시작 전</p><table>' + head + body + '</table><div class="ft">출력 ' + ymd(kst()) + ' · MONO PLANNER</div><script>setTimeout(function(){print()},300)<\/script></body></html>');
    w.document.close();
  }
  function onClick(e) {
    var b = e.target.closest('[data-s2]'); if (!b) return;
    var a = b.getAttribute('data-s2'), v = b.getAttribute('data-v');
    if (a === 'grade') { S.grade = v; render(); }
    else if (a === 'wk') { S.week = Math.max(1, (S.week || 1) + (+v)); mountLoad(); }
    else if (a === 'print') printNow();
    else if (a === 'ping') ping([v]);
    else if (a === 'pingall') ping((S.last.st.missToday || []).map(function (m) { return m.s.uid; }));
    else if (a === 'tab') window.teacherTab(+v);
    else if (a === 'sub' && window.dftSub) window.dftSub(v);
  }
  window.S2X = { reload: function () { mountLoad(); } };
  function mountLoad() {
    var el = document.getElementById('s2'); if (!el) return;
    if (!S.data) el.innerHTML = '<div class="s2-empty">제출 현황을 불러오는 중…</div>'; else el.style.opacity = '.6';
    load().then(function () { var e2 = document.getElementById('s2'); if (e2) { e2.style.opacity = ''; render(); } }).catch(function (e) { var e2 = document.getElementById('s2'); if (e2) e2.innerHTML = '<div class="s2-empty">불러오지 못했어요: ' + esc(e.message) + '</div>'; });
  }
  function hook() {
    if (!window.renderTeacher || !window.MP_FB || !window.dfApi || window.renderTeacher._s2) return false;
    var _rt = window.renderTeacher;
    window.renderTeacher = function (i) {
      if (i !== 20) return _rt.apply(this, arguments);
      try { _rt.call(this, -1); } catch (e) { }
      var c = document.getElementById('teacher-content'); if (!c) return;
      css();
      c.innerHTML = '<div class="teacher-content-inner"><div class="s2" id="s2"></div></div>';
      document.getElementById('s2').addEventListener('click', onClick);
      mountLoad();
    };
    window.renderTeacher._s2 = true;
    return true;
  }
  (function wait(n) { if (!hook() && n < 400) setTimeout(function () { wait(n + 1); }, 50); })(0);
})();
