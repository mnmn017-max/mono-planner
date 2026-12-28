/* =========================================================
 *  선생님 메뉴 리뉴얼 (1단계) — 오늘 · 학생 · 학습 · 소통 + 설정
 *  기존 탭(teacherTab 번호)은 그대로 두고, 위에 "묶음 메뉴 + 하위 탭"을 얹는다.
 *  기존 사이드바/하단 탭은 숨겨만 두어서(배지·다른 코드가 계속 동작) 안전하게 바꾼다.
 * ========================================================= */
(function () {
  'use strict';
  var SVG = function (d, s) { return '<svg width="' + (s || 20) + '" height="' + (s || 20) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; };
  var IC = {
    today: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
    stu: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.3c1.6.6 2.7 2.2 3 4.7"/>',
    learn: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v15H6.5A1.5 1.5 0 0 0 5 20.5zM5 20.5V5.5M9 8h6"/>',
    talk: '<path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4.5 3.5v-3.5a2 2 0 0 1-1-1.7z"/>',
    set: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
    out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'
  };
  /* 묶음 → 하위 탭(기존 teacherTab 번호, 이름, 마스터 전용 여부) */
  var HUBS = [
    { k: 'today', label: '오늘', tabs: [[0, '오늘'], [17, '외출 관리'], [11, '주의 학생'], [18, '순찰', true]] },
    { k: 'stu', label: '학생', tabs: [[21, '학생별'], [1, '플래너'], [2, '성적'], [3, '상벌점'], [23, '등대매점'], [12, '리포트']] },
    { k: 'learn', label: '학습', tabs: [[20, '제출 현황'], [7, '시험'], [16, 'Daily Finale'], [14, '암기 Test'], [9, '모의고사 일정표'], [10, '시험 현황판']] },
    { k: 'talk', label: '소통', tabs: [[22, '모아보기'], [4, '메시지'], [15, '코멘트'], [5, '공지'], [8, '전체채팅', true]] },
    { k: 'set', label: '설정', tabs: [[6, '계정'], [13, '시간표'], [24, '상벌점 설정', true]] }
  ];
  var S = { hub: 'today', last: { today: 0 }, master: false, on: false };
  function hubOf(idx) { for (var h = 0; h < HUBS.length; h++) for (var t = 0; t < HUBS[h].tabs.length; t++) if (HUBS[h].tabs[t][0] === idx) return HUBS[h]; return null; }
  function hubByKey(k) { for (var h = 0; h < HUBS.length; h++) if (HUBS[h].k === k) return HUBS[h]; return HUBS[0]; }
  function tabsOf(hub) { return hub.tabs.filter(function (t) { return !t[2] || S.master; }); }

  function css() {
    if (document.getElementById('n2-css')) return;
    var st = document.createElement('style'); st.id = 'n2-css';
    st.textContent = [
      '#screen-teacher.n2 #teacher-sb-items,#screen-teacher.n2 #teacher-tabs{display:none!important}',
      '#screen-teacher.n2 .dfx-sw{display:none!important}',
      /* 하위 탭 막대 */
      '.n2-sub{display:flex;align-items:flex-end;gap:2px;border-bottom:1px solid rgba(123,29,29,.10);margin:0 0 4px;overflow-x:auto;scrollbar-width:none;flex-shrink:0}',
      '.n2-sub::-webkit-scrollbar{display:none}',
      '.n2-sub .n2-hub{font-size:12px;font-weight:800;color:#B8892F;letter-spacing:.02em;padding:0 12px 11px 2px;white-space:nowrap;display:flex;align-items:center;gap:6px}',
      '.n2-sub .n2-hub svg{width:15px;height:15px}',
      '.n2-sub button{appearance:none;border:0;background:none;font:inherit;font-size:13.5px;font-weight:700;color:#8E8486;padding:10px 13px 11px;position:relative;white-space:nowrap;cursor:pointer;border-radius:10px 10px 0 0}',
      '.n2-sub button:hover{color:#1C1617;background:rgba(123,29,29,.04)}',
      '.n2-sub button.on{color:#1C1617}',
      '.n2-sub button.on:after{content:"";position:absolute;left:10px;right:10px;bottom:-1px;height:3px;border-radius:3px 3px 0 0;background:#7B1D1D}',
      '.n2-sub button em{font:700 10px/16px Inter,sans-serif;font-style:normal;background:#7B1D1D;color:#fff;border-radius:8px;padding:0 5px;margin-left:5px;vertical-align:1px}',
      '.n2-sub .n2-out{margin-left:auto;color:#B0A0A0}',
      '#teacher-content>.n2-sub{margin-top:2px}',
      /* 데스크탑 사이드바 묶음 메뉴 */
      '#n2-sb{display:flex;flex-direction:column;gap:4px;width:100%;align-items:stretch}',
      '#n2-sb .n2-it{display:flex;align-items:center;gap:12px;height:48px;padding:0 14px;border-radius:13px;font-size:14px;font-weight:700;color:#8E8486;cursor:pointer;position:relative;transition:background .15s,color .15s}',
      '#n2-sb .n2-it:hover{background:rgba(123,29,29,.05);color:#4A4042}',
      '#n2-sb .n2-it svg{width:20px;height:20px;flex:none}',
      '#n2-sb .n2-it.on{background:#1C1617;color:#fff}',
      '#n2-sb .n2-it em{margin-left:auto;font:700 11px/20px Inter,sans-serif;font-style:normal;min-width:22px;height:20px;border-radius:10px;background:#7B1D1D;color:#fff;text-align:center;padding:0 6px}',
      '#n2-sb .n2-it.on em{background:#E9CC92;color:#1C1617}',
      '#n2-sb-bot{display:flex;flex-direction:column;gap:4px;width:100%}',
      '#n2-sb-bot .n2-it{display:flex;align-items:center;gap:12px;height:42px;padding:0 14px;border-radius:12px;font-size:13px;font-weight:700;color:#8E8486;cursor:pointer}',
      '#n2-sb-bot .n2-it:hover{background:rgba(123,29,29,.05)}',
      '#n2-sb-bot .n2-it.on{background:#1C1617;color:#fff}',
      '#n2-sb-bot svg{width:18px;height:18px}',
      '@media(min-width:1024px) and (orientation:landscape){#screen-teacher.n2 .dt-sidebar#teacher-sidebar{align-items:stretch;padding-left:12px;padding-right:12px}#screen-teacher.n2 .dt-sidebar#teacher-sidebar .dt-sb-logo{align-self:center}#screen-teacher.n2 #teacher-sidebar>.dt-sb-item{width:auto;flex-direction:row;justify-content:flex-start;min-height:42px!important;padding:0 14px!important;gap:12px!important}#screen-teacher.n2 #teacher-sidebar>.dt-sb-item .dt-sb-item-label{font-size:13px;font-weight:700}#screen-teacher.n2 #teacher-sidebar .dt-sb-avatar{align-self:center}}',
      /* 태블릿 가로(좁은 사이드바): 아이콘 위 · 이름 아래 */
      '@media(min-width:600px) and (max-width:1023px) and (orientation:landscape){#n2-sb .n2-it,#n2-sb-bot .n2-it{flex-direction:column;height:auto;min-height:56px;padding:8px 2px;gap:3px;font-size:11px;justify-content:center}#n2-sb .n2-it em{position:absolute;top:4px;right:8px;margin:0;min-width:16px;height:16px;font-size:9.5px;line-height:16px;padding:0 4px}}',
      /* 휴대폰·세로 태블릿 하단 메뉴 */
      '#n2-tabs{display:flex;width:100%;padding:6px 8px 4px;gap:4px}',
      '#n2-tabs .n2-bt{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:7px 2px 5px;border-radius:14px;font-size:10.5px;font-weight:700;color:#8E8486;position:relative;cursor:pointer;min-width:0}',
      '#n2-tabs .n2-bt svg{width:21px;height:21px}',
      '#n2-tabs .n2-bt.on{color:#7B1D1D;background:rgba(123,29,29,.07)}',
      '#n2-tabs .n2-bt em{position:absolute;top:2px;left:calc(50% + 6px);font:700 9.5px/15px Inter,sans-serif;font-style:normal;min-width:16px;height:16px;border-radius:8px;background:#C2392B;color:#fff;text-align:center;padding:0 4px;border:1.5px solid #fff}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function sbHtml() {
    return HUBS.filter(function (h) { return h.k !== 'set'; }).map(function (h) {
      return '<div class="n2-it" data-hub="' + h.k + '" onclick="n2Go(\'' + h.k + '\')">' + SVG(IC[h.k]) + '<span>' + h.label + '</span><em style="display:none"></em></div>';
    }).join('');
  }
  function build() {
    css();
    var scr = document.getElementById('screen-teacher'); if (!scr) return;
    scr.classList.add('n2'); S.on = true;
    var legacy = document.getElementById('teacher-sb-items');
    if (legacy && !document.getElementById('n2-sb')) {
      var d = document.createElement('div'); d.id = 'n2-sb'; legacy.parentNode.insertBefore(d, legacy);
      var sp = legacy.parentNode.querySelector('.dt-sb-spacer');
      var bot = document.createElement('div'); bot.id = 'n2-sb-bot';
      bot.innerHTML = '<div class="n2-it" data-hub="set" onclick="n2Go(\'set\')">' + SVG(IC.set) + '<span>설정</span></div>'
        + '<div class="n2-it" onclick="doLogout()">' + SVG(IC.out) + '<span>로그아웃</span></div>';
      if (sp && sp.nextSibling) sp.parentNode.insertBefore(bot, sp.nextSibling); else legacy.parentNode.appendChild(bot);
    }
    var sb = document.getElementById('n2-sb'); if (sb) sb.innerHTML = sbHtml();
    var lt = document.getElementById('teacher-tabs');
    if (lt && !document.getElementById('n2-tabs')) { var t = document.createElement('div'); t.id = 'n2-tabs'; lt.parentNode.insertBefore(t, lt); }
    var tb = document.getElementById('n2-tabs');
    if (tb) tb.innerHTML = HUBS.map(function (h) { return '<div class="n2-bt" data-hub="' + h.k + '" onclick="n2Go(\'' + h.k + '\')">' + SVG(IC[h.k]) + '<span>' + h.label + '</span><em style="display:none"></em></div>'; }).join('');
    mark();
  }
  function mark() {
    document.querySelectorAll('#n2-sb .n2-it,#n2-sb-bot .n2-it[data-hub],#n2-tabs .n2-bt').forEach(function (e) { e.classList.toggle('on', e.dataset.hub === S.hub); });
  }
  /* 하위 탭 막대: 탭 내용이 다시 그려질 때마다 맨 위에 붙인다 */
  function subHtml() {
    var h = hubByKey(S.hub), cur = S.last[S.hub];
    var b = '<div class="n2-hub">' + SVG(IC[h.k], 15) + h.label + '</div>';
    tabsOf(h).forEach(function (t) { b += '<button type="button" class="' + (t[0] === cur ? 'on' : '') + '" data-idx="' + t[0] + '" onclick="teacherTab(' + t[0] + ')">' + t[1] + '<em style="display:none"></em></button>'; });
    if (h.k === 'set') b += '<button type="button" class="n2-out" onclick="doLogout()">로그아웃</button>';
    return b;
  }
  function ensureSub() {
    if (!S.on) return;
    var c = document.getElementById('teacher-content'); if (!c) return;
    var first = c.firstElementChild;
    var bar = c.querySelector(':scope > .n2-sub');
    if (!bar) { bar = document.createElement('div'); bar.className = 'n2-sub'; bar.setAttribute('role', 'tablist'); c.insertBefore(bar, first); }
    else if (bar !== first) c.insertBefore(bar, first);
    var html = subHtml();
    if (bar._h !== html) { bar.innerHTML = html; bar._h = html; }
    badges();
  }
  /* 배지: 기존(숨긴) 메뉴의 배지 숫자를 읽어서 묶음 메뉴·하위 탭에 합쳐 보여 준다 */
  function legacyCount(idx) {
    var n = 0;
    ['tsb-' + idx, 'tnav-' + idx].some(function (id) {
      var el = document.getElementById(id); if (!el) return false;
      var b = el.querySelector('.tcm-badge,.notif-badge');
      if (b && b.style.display !== 'none') { n = parseInt(b.textContent, 10) || 0; }
      return true;
    });
    return n;
  }
  function setEm(em, n) { if (!em) return; em.textContent = n > 99 ? '99+' : n; em.style.display = n ? '' : 'none'; }
  function badges() {
    if (!S.on) return;
    HUBS.forEach(function (h) {
      var sum = 0;
      tabsOf(h).forEach(function (t) { var n = legacyCount(t[0]); sum += n; document.querySelectorAll('.n2-sub button[data-idx="' + t[0] + '"] em').forEach(function (em) { setEm(em, n); }); });
      document.querySelectorAll('[data-hub="' + h.k + '"] em').forEach(function (em) { setEm(em, sum); });
    });
  }
  window.n2Go = function (k) {
    var h = hubByKey(k); var tabs = tabsOf(h);
    var idx = S.last[k]; if (idx == null || !tabs.some(function (t) { return t[0] === idx; })) idx = tabs[0][0];
    window.teacherTab(idx);
  };

  function hook() {
    if (!window.buildTeacherTabs || !window.teacherTab || window.buildTeacherTabs._n2) return false;
    var _bt = window.buildTeacherTabs;
    window.buildTeacherTabs = function (isMaster) {
      var r = _bt.apply(this, arguments);
      S.master = !!isMaster;
      try { build(); } catch (e) { console.warn('[nav2]', e); }
      return r;
    };
    window.buildTeacherTabs._n2 = true;
    var _tt = window.teacherTab;
    window.teacherTab = function (i) {
      var h = hubOf(+i);
      if (h) { S.hub = h.k; S.last[h.k] = +i; }
      var r = _tt.apply(this, arguments);
      mark(); ensureSub();
      return r;
    };
    /* 다른 코드가 renderTeacher(번호)를 직접 부르는 경우에도 묶음 메뉴를 맞춘다 */
    if (window.renderTeacher && !window.renderTeacher._n2) {
      var _rt = window.renderTeacher;
      window.renderTeacher = function (i) {
        var h = hubOf(+i);
        if (h) { S.hub = h.k; S.last[h.k] = +i; }
        var r = _rt.apply(this, arguments);
        if (h) { mark(); ensureSub(); }
        return r;
      };
      window.renderTeacher._n2 = true;
    }
    /* 탭 내용이 비동기로 다시 그려지면 하위 탭 막대가 사라지므로 다시 붙인다 */
    var c = document.getElementById('teacher-content');
    if (c && window.MutationObserver) new MutationObserver(function () { if (S.on && !c.querySelector(':scope > .n2-sub')) ensureSub(); }).observe(c, { childList: true });
    setInterval(badges, 2000);
    /* 이미 선생님 화면이 그려진 뒤에 붙었다면 바로 적용 */
    if (document.getElementById('teacher-sb-items') && document.getElementById('teacher-sb-items').children.length) { S.master = !!(document.getElementById('tsb-8')); build(); ensureSub(); }
    return true;
  }
  (function wait(n) { if (!hook() && n < 400) setTimeout(function () { wait(n + 1); }, 50); })(0);
})();
