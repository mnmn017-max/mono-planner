/* =========================================================
 * MONO PLANNER — 순찰 (선생님 알림·체크 + 마스터 확인)
 *  - 순찰 시각은 서버가 교시마다 1~2번 무작위로 정하고, 알림이 갈 때 처음 공개됨 (/api/patrol)
 *  - 선생님: 오늘 화면 위 순찰 배너(남은 시간 링 · 이상 없음 완료 · 학생 체크), 다른 탭에서는 떠 있는 알림
 *  - 학생 체크: 학생 칸을 눌러 휴대폰·졸음·잡담·자리 비움·기타 표시 후 완료
 *  - 마스터: 오늘 > 순찰 탭(18) — 지금 상태, 오늘 기록, 선생님별, 이번 주 표, 알림 설정
 *  - 앱을 켜 둔 선생님 기기는 1분마다 서버를 깨워서(외부 예약이 없어도) 제때 알림이 가게 도움
 * ========================================================= */
(function () {
  'use strict';
  var TAB = 18, REMIND = 10, MISS = 20;
  var TAGS = { phone: ['휴대폰', '#C0353B', '#FBE5E3', 'phone'], sleep: ['졸음', '#8A6418', '#F7EDD8', 'zz'], talk: ['잡담', '#8A6418', '#F7EDD8', 'talk'], away: ['자리 비움', '#6B5E60', '#EEE8E2', 'seat'], etc: ['기타', '#24405F', '#E4EBF3', 'note'] };
  var IC = {
    walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M10.5 21l2-6.5 2.5 2.5V21M8 12.5l2.5-4 3 1 2 3.5 2.5 1M12.5 14.5 10 9"/>',
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', x: '<path d="M7 7l10 10M17 7 7 17"/>',
    users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.3c1.6.6 2.7 2.2 3 4.7"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>', zz: '<path d="M5 8h5l-5 6h5M13 5h6l-6 8h6"/>',
    talk: '<path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4.5 3.5v-3.5a2 2 0 0 1-1-1.7z"/>',
    seat: '<path d="M7 4v9h10V4M5 13h14v3H5zM7 16v4M17 16v4"/>', note: '<path d="M6 3.5h9l4 4V20.5H6zM14.5 3.5v4.5H19M9 12h7M9 15.5h5"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>', alert: '<path d="M12 4 3 19.5h18zM12 10v4.5M12 17v.01"/>',
    print: '<path d="M7 9V4h10v5M7 17H5v-7h14v7h-2M8 14h8v6H8z"/>', copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 15V5.5A1.5 1.5 0 0 1 6.5 4H15"/>',
    chevL: '<path d="m15 6-6 6 6 6"/>', chevR: '<path d="m9 6 6 6-6 6"/>'
  };
  function SVG(k, s, w) { s = s || 18; return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[k] + '</svg>'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function F() { return window.MP_FB; }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function kst(ms) { return new Date((ms || Date.now()) + 9 * 3600000); }
  function ymd(d) { return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
  function hhmm(ms) { var d = kst(ms); return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()); }
  function av(n, s) { return window.T2 && window.T2.av ? window.T2.av(n, s) : '<span class="pt-av" style="width:' + s + 'px;height:' + s + 'px">' + esc((n || '?').slice(1, 3)) + '</span>'; }
  function ring(p, size, sw, c1, c2, track, inner, id) {
    var r = (size - sw) / 2, C = 2 * Math.PI * r, d = Math.max(0, Math.min(1, p)) * C;
    return '<div class="pt-ring" style="width:' + size + 'px;height:' + size + 'px"><svg width="' + size + '" height="' + size + '" style="transform:rotate(-90deg)" aria-hidden="true"><defs><linearGradient id="ptg' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + c1 + '"/><stop offset="1" stop-color="' + c2 + '"/></linearGradient></defs>'
      + '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + track + '" stroke-width="' + sw + '"/>'
      + (d > 0 ? '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="url(#ptg' + id + ')" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + d.toFixed(1) + ' ' + C.toFixed(1) + '"/>' : '')
      + '</svg><div class="pt-ri">' + inner + '</div></div>';
  }
  function tn(n) { n = String(n || '').trim(); return /(님|쌤)$/.test(n) ? n : (n ? n + ' 선생님' : '다른 선생님'); }
  function api(action, body) {
    if (!window.ptApi) return Promise.reject(new Error('앱을 새로고침해 주세요'));
    return window.ptApi(action, body);
  }
  function role() { try { var m = F().me(); return (m && m.profile && m.profile.role) || ''; } catch (e) { return ''; } }
  function isStaff() { var r = role(); return r === 'teacher' || r === 'master'; }
  function myUid() { try { return F().me().uid; } catch (e) { return null; } }

  var P = { list: [], at: 0, skew: 0, busy: false, busyAt: 0, timer: null, sheet: null, seen: {}, week: null, view: 'today', wk: 0, info: null };
  function now() { return Date.now() + P.skew; }
  function openOne() { // 지금 처리할 순찰: 진행 중 > 대기(가장 최근)
    var a = P.list.filter(function (p) { return p.status === 'active'; }), d = P.list.filter(function (p) { return p.status === 'due'; });
    return a[a.length - 1] || d[d.length - 1] || null;
  }
  function state(p) {
    if (p.status === 'done') { var late = p.startedAt && p.startedAt - p.atMs > REMIND * 60000; return late ? 'late' : 'ok'; }
    if (p.status === 'active') return 'active';
    return now() - p.atMs >= MISS * 60000 ? 'miss' : 'due';
  }

  /* ---------- CSS ---------- */
  function css() {
    if (document.getElementById('pt-css')) return;
    var s = document.createElement('style'); s.id = 'pt-css';
    s.textContent = [
      '.pt{--ink:#1C1617;--ink2:#4A4042;--ink3:#8E8486;--line:#ECE6E0;--soft:#F4EFEA;--gold:#B8892F;--burg:#7B1D1D;--red:#C0353B;--green:#2D6B4A;--navy:#24405F;font-family:inherit;color:var(--ink)}',
      '.pt-av{display:inline-grid;place-items:center;border-radius:50%;background:#8C2A2A;color:#fff;font-weight:800;font-size:11px;flex:none}',
      '.pt-ring{position:relative;flex:none}.pt-ri{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.1}',
      '.pt-n{font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:-.02em}',
      /* 배너 */
      '#pt-ban{margin-bottom:16px}',
      '.pt-ban{position:relative;overflow:hidden;border-radius:24px;padding:18px 20px;color:#FFF1DE;background:linear-gradient(165deg,#2E0A12,#5A1420 60%,#7A2230);box-shadow:0 18px 34px -20px rgba(60,10,20,.9)}',
      '.pt-ban:before{content:"";position:absolute;inset:0;background:radial-gradient(1.2px 1.2px at 12% 30%,#FFE9C4,transparent),radial-gradient(1px 1px at 38% 70%,#FFE9C4,transparent),radial-gradient(1.4px 1.4px at 66% 22%,#FFE9C4,transparent),radial-gradient(1px 1px at 84% 64%,#FFE9C4,transparent),radial-gradient(1.2px 1.2px at 92% 14%,#FFE9C4,transparent),radial-gradient(1px 1px at 24% 86%,#FFE9C4,transparent),radial-gradient(1px 1px at 55% 45%,#FFE9C4,transparent);opacity:.8;pointer-events:none}',
      '.pt-ban>*{position:relative}',
      '.pt-bt{display:flex;gap:16px;align-items:center}',
      '.pt-bl{display:flex;gap:6px;align-items:center;font-size:12.5px;font-weight:800;color:#E9CC92}',
      '.pt-bh{font-size:21px;font-weight:900;line-height:1.3;letter-spacing:-.03em;margin-top:4px}',
      '.pt-bs{font-size:12px;opacity:.75;margin-top:5px;line-height:1.45}',
      '.pt-bb{display:flex;gap:8px;margin-top:16px}',
      '.pt-btn{height:46px;border-radius:14px;border:1px solid var(--line);background:#fff;color:var(--ink2);font:inherit;font-size:14px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;gap:7px;cursor:pointer;padding:0 16px;white-space:nowrap}',
      '.pt-btn:disabled{opacity:.55;cursor:default}',
      '.pt-btn.gd{flex:1.3;background:linear-gradient(180deg,#F3DDAE,#E2BD76);border-color:#E2BD76;color:#3A0D14}',
      '.pt-btn.gl{flex:1;background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.22);color:#FFF1DE}',
      '.pt-btn.dk{background:var(--ink);border-color:var(--ink);color:#fff}.pt-btn.bg{background:var(--burg);border-color:var(--burg);color:#fff}',
      '.pt-btn.sm{height:36px;font-size:12.5px;border-radius:11px;padding:0 12px}',
      '@media (min-width:900px){.pt-ban{display:flex;align-items:center;gap:24px;padding:20px 26px}.pt-ban .pt-bb{margin-top:0;flex-direction:column;min-width:210px}.pt-ban .pt-bb .pt-btn{flex:none;height:44px}.pt-ban .pt-bt{flex:1}}',
      '.pt-ban.slim{padding:14px 18px}.pt-ban.slim .pt-bh{font-size:16px}',
      /* 떠 있는 알림 (다른 탭) */
      '#pt-fab{position:fixed;right:20px;bottom:24px;z-index:900;display:flex;align-items:center;gap:10px;padding:10px 12px 10px 14px;border-radius:18px;background:linear-gradient(165deg,#3A0C16,#6E1A26);color:#FFF1DE;box-shadow:0 16px 30px -10px rgba(40,10,12,.6);font-size:13px;font-weight:800;cursor:pointer;border:0;font-family:inherit}',
      '#pt-fab .pt-n{color:#F3DDAE}',
      '@media (max-width:899px){#pt-fab{left:14px;right:14px;bottom:calc(86px + env(safe-area-inset-bottom));justify-content:space-between}}',
      '#pt-fab em{font-style:normal;background:#E9CC92;color:#3A0D14;border-radius:10px;padding:6px 10px;font-size:12px}',
      /* 학생 체크 시트 */
      '#pt-sheet{position:fixed;inset:0;z-index:2000;background:rgba(28,14,16,.45);display:flex;align-items:flex-end;justify-content:center}',
      '.pt-sh{width:100%;max-width:720px;max-height:94vh;background:#F7F4F0;border-radius:26px 26px 0 0;display:flex;flex-direction:column;overflow:hidden}',
      '@media (min-width:900px){#pt-sheet{align-items:center}.pt-sh{border-radius:26px;max-height:88vh}}',
      '.pt-shh{padding:18px 20px 16px;color:#FFF1DE;background:linear-gradient(170deg,#3A0C16,#6E1A26);display:flex;align-items:flex-end;justify-content:space-between;gap:12px}',
      '.pt-shh h3{font-size:20px;font-weight:900;letter-spacing:-.03em;line-height:1.3;margin:4px 0 0}',
      '.pt-shx{position:absolute;right:14px;top:14px;width:34px;height:34px;border-radius:50%;border:0;background:rgba(255,255,255,.12);color:#FFF1DE;display:grid;place-items:center;cursor:pointer}',
      '.pt-shb{padding:14px 18px;overflow:auto;flex:1}',
      '.pt-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(82px,1fr));gap:8px}',
      '.pt-tile{border-radius:16px;padding:10px 4px 8px;background:#fff;border:1px solid var(--line);display:flex;flex-direction:column;align-items:center;gap:5px;cursor:pointer;font:inherit;color:var(--ink);position:relative}',
      '.pt-tile b{font-size:12px;font-weight:800;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.pt-tile small{font-size:10px;font-weight:800;height:19px;line-height:19px}',
      '.pt-tag{display:inline-flex;align-items:center;gap:3px;height:19px;padding:0 6px;border-radius:6px;font-size:10px;font-weight:800;white-space:nowrap}',
      '.pt-sec{font-size:11.5px;font-weight:800;color:var(--ink3);margin:14px 2px 8px;display:flex;justify-content:space-between;align-items:center}',
      '.pt-shf{padding:12px 18px calc(16px + env(safe-area-inset-bottom));border-top:1px solid var(--line);background:#fff;display:flex;gap:8px}',
      '.pt-menu{position:fixed;z-index:2100;width:210px;background:#fff;border-radius:16px;padding:8px;box-shadow:0 20px 40px -12px rgba(40,10,10,.45);border:1px solid var(--line)}',
      '.pt-menu .h{font-size:11.5px;font-weight:800;color:var(--ink3);padding:6px 8px 8px}',
      '.pt-menu button{display:flex;align-items:center;gap:9px;width:100%;height:38px;padding:0 10px;border-radius:10px;border:0;background:none;font:inherit;font-size:13.5px;font-weight:700;color:var(--ink);cursor:pointer;text-align:left}',
      '.pt-menu button:hover,.pt-menu button.on{background:var(--soft)}',
      '.pt-menu input{width:100%;height:36px;border:1px solid var(--line);border-radius:10px;padding:0 10px;font:inherit;font-size:13px;margin-top:6px}',
      /* 마스터 탭 */
      '.pt-page{display:flex;flex-direction:column;gap:16px;padding-bottom:30px}',
      '.pt-cols{display:grid;grid-template-columns:1.7fr 1fr;gap:16px;align-items:start}',
      '@media (max-width:1100px){.pt-cols{grid-template-columns:1fr}}',
      '.pt-box{background:#fff;border:1px solid var(--line);border-radius:20px;padding:18px 20px;box-shadow:0 1px 2px rgba(60,20,20,.04),0 10px 24px -18px rgba(60,20,20,.25)}',
      '.pt-box.bar{position:relative}.pt-box.bar:before{content:"";position:absolute;left:0;top:18px;bottom:18px;width:4px;border-radius:0 4px 4px 0;background:var(--burg)}',
      '.pt-bxh{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:15px;font-weight:800;margin-bottom:6px}',
      '.pt-chip{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:7px;font-size:11px;font-weight:800;white-space:nowrap}',
      '.pt-cg{background:#E4F0E8;color:var(--green)}.pt-cr{background:#FBE5E3;color:var(--red)}.pt-ca{background:#F7EDD8;color:#8A6418}.pt-cn{background:var(--soft);color:var(--ink3)}',
      '.pt-row{display:flex;gap:14px;padding:13px 0;border-bottom:1px solid var(--line);align-items:flex-start}.pt-row:last-child{border-bottom:0}',
      '.pt-tm{width:44px;font-size:13px;font-weight:800;color:var(--ink3);padding-top:6px;flex:none}',
      '.pt-ic{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;flex:none}',
      '.pt-row b{font-size:14px}.pt-row .s{font-size:12px;color:var(--ink3);margin-top:3px;font-weight:600;line-height:1.5}',
      '.pt-seg{display:flex;background:#fff;border:1px solid var(--line);border-radius:12px;padding:3px}',
      '.pt-seg button{border:0;background:none;padding:7px 14px;border-radius:9px;font:inherit;font-size:13px;font-weight:800;color:var(--ink3);cursor:pointer}',
      '.pt-seg button.on{background:var(--ink);color:#fff}',
      '.pt-wk{display:grid;gap:6px;overflow-x:auto}',
      '.pt-wk .h{text-align:center;font-size:12px;font-weight:800;color:var(--ink3);padding-bottom:2px}',
      '.pt-wk .d{font-size:12.5px;font-weight:800;color:var(--ink2);display:flex;align-items:center;white-space:nowrap}',
      '.pt-cell{display:flex;gap:4px;padding:4px;border-radius:11px;background:#FBF9F6;border:1px solid var(--line);min-height:46px}',
      '.pt-cell span{flex:1;min-height:36px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;cursor:default}',
      '.pt-k-ok{background:#DCEFE2;color:#1B6B3A}.pt-k-late{background:#F8E8C4;color:#8A5F10}.pt-k-miss{background:#F6D3D3;color:#B91C1C}.pt-k-due,.pt-k-active{background:#EFE4E4;color:var(--burg)}',
      '.pt-lg{display:flex;flex-wrap:wrap;gap:14px;margin-top:14px;font-size:11.5px;font-weight:700;color:var(--ink3)}.pt-lg span{display:flex;gap:6px;align-items:center}.pt-lg i{width:14px;height:14px;border-radius:4px;display:inline-block}',
      '.pt-st{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid var(--line)}.pt-st:last-child{border-bottom:0}',
      '.pt-bar2{height:7px;border-radius:4px;background:var(--soft);margin:7px 0 5px;overflow:hidden}.pt-bar2 i{display:block;height:100%;border-radius:4px}',
      '.pt-url{display:flex;gap:6px;margin-top:8px}.pt-url input{flex:1;min-width:0;height:36px;border:1px solid var(--line);border-radius:10px;padding:0 10px;font:12px Inter,monospace;color:var(--ink2);background:var(--soft)}',
      '.pt-sw{position:relative;width:44px;height:26px;border-radius:13px;border:0;background:#D8CEC4;cursor:pointer;flex:none}.pt-sw:after{content:"";position:absolute;left:3px;top:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:left .15s}.pt-sw.on{background:var(--green)}.pt-sw.on:after{left:21px}',
      '.pt-empty{padding:26px 0;text-align:center;color:var(--ink3);font-size:13px;font-weight:600}',
      '.pt-toast{position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:3000;background:#2A1316;color:#FFF1DE;padding:11px 18px;border-radius:14px;font-size:13.5px;font-weight:700;box-shadow:0 14px 28px -10px rgba(0,0,0,.5)}'
    ].join('\n');
    document.head.appendChild(s);
  }
  function toast(t) { var o = document.createElement('div'); o.className = 'pt-toast'; o.textContent = t; document.body.appendChild(o); setTimeout(function () { o.remove(); }, 2600); }

  /* ---------- 서버와 맞추기 ---------- */
  function apply(j) {
    if (!j || !Array.isArray(j.list)) return;
    if (j.now) P.skew = j.now - Date.now();
    var before = P.seen, fresh = false, me = myUid();
    j.list.forEach(function (p) { if (p.status === 'due' && !before[p.id] && now() - p.atMs < REMIND * 60000) fresh = true; });
    P.seen = {}; j.list.forEach(function (p) { P.seen[p.id] = 1; });
    P.list = j.list; P.at = Date.now();
    if (fresh && P.first) { try { if (navigator.vibrate) navigator.vibrate([300, 120, 300]); } catch (e) { } }
    P.first = true;
    if (P.sheet && P.sheet.id) { var cur = P.list.filter(function (x) { return x.id === P.sheet.id; })[0]; if (cur && cur.status === 'done') closeSheet(); else if (cur && cur.status === 'active' && cur.startedBy !== me) { closeSheet(); toast(tn(cur.startedByName) + '이 순찰 중이에요'); } }
    paint();
  }
  function tick() {
    // 휴대폰에서 앱이 뒤로 가 있는 동안 멈춘 요청이 '진행 중'으로 남아 다음 확인을 계속 막던 문제 → 15초 넘으면 새로 확인
    if (!isStaff() || (P.busy && Date.now() - P.busyAt < 15000)) return;
    var my = P.busyAt = Date.now(); P.busy = true;
    var to = new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, 15000); });
    Promise.race([api('tick'), to]).then(function (j) { if (P.busyAt === my) apply(j); }).catch(function () { }).then(function () { if (P.busyAt === my) P.busy = false; });
  }
  // 앱으로 돌아오거나(알림을 눌러 들어온 경우 포함) 푸시가 오면 바로 다시 확인
  function wake() { if (!isStaff() || Date.now() - (P.wokeAt || 0) < 2000) return; P.wokeAt = Date.now(); tick(); loop(); }
  function loop() {
    clearTimeout(P.timer);
    var o = openOne(), wait = document.hidden ? 120000 : (o || P.sheet ? 20000 : 60000);
    P.timer = setTimeout(function () { tick(); loop(); }, wait);
  }

  /* ---------- 배너 (오늘 탭) + 떠 있는 알림 (다른 탭) ---------- */
  function curTab() { return window.__ptTab; }
  function bannerHtml(p) {
    var me = myUid(), st = state(p), mins = Math.floor((now() - p.atMs) / 60000);
    if (p.status === 'active') {
      var el = Math.max(0, Math.floor((now() - (p.startedAt || now())) / 60000));
      if (p.startedBy !== me) return '<div class="pt-ban slim"><div class="pt-bt"><span style="color:#E9CC92">' + SVG('walk', 26) + '</span><div><div class="pt-bl">' + esc(p.period) + ' 순찰 · ' + esc(p.at) + '</div><div class="pt-bh">' + esc(p.startedByName || '다른 선생님') + ' 선생님이 순찰 중이에요</div></div></div></div>';
      return '<div class="pt-ban"><div class="pt-bt">' + ring(Math.min(1, el / 10), 84, 7, '#FFF0CC', '#D4A04A', 'rgba(255,255,255,.12)', '<b class="pt-n" style="font-size:20px;color:#F7E3B8">' + el + '분</b><span style="font-size:10px;opacity:.7;font-weight:700">순찰 중</span>', 'b')
        + '<div><div class="pt-bl">' + SVG('walk', 14) + esc(p.period) + ' 순찰 중 · ' + esc(p.at) + ' 알림</div><div class="pt-bh">다 돌았으면<br>완료를 눌러 주세요</div><div class="pt-bs">문제 있는 학생은 \'학생 체크\'에서 표시해요</div></div></div>'
        + '<div class="pt-bb"><button type="button" class="pt-btn gd" data-pt="done" data-id="' + esc(p.id) + '">' + SVG('check', 18, 2.4) + '이상 없음, 완료</button><button type="button" class="pt-btn gl" data-pt="sheet" data-id="' + esc(p.id) + '">' + SVG('users', 17) + '학생 체크</button></div></div>';
    }
    var left = REMIND - mins, miss = st === 'miss';
    var inner = left > 0 ? '<b class="pt-n" style="font-size:20px;color:#F7E3B8">' + left + '분</b><span style="font-size:10px;opacity:.7;font-weight:700">남음</span>' : '<b class="pt-n" style="font-size:18px;color:#FFB4B4">' + mins + '분</b><span style="font-size:10px;opacity:.8;font-weight:700">지남</span>';
    var sub = left > 0 ? left + '분 안에 시작 안 하면 다시 알려 드려요' : (miss ? '원장님께 놓침 알림이 갔어요 · 지금이라도 돌아 주세요' : (MISS - mins) + '분 뒤 원장님께 알림이 가요');
    return '<div class="pt-ban"><div class="pt-bt">' + ring(left > 0 ? left / REMIND : 1, 84, 7, left > 0 ? '#FFF0CC' : '#FFB4B4', left > 0 ? '#D4A04A' : '#E04A4F', 'rgba(255,255,255,.12)', inner, 'b')
      + '<div><div class="pt-bl">' + SVG('bell', 14) + '순찰 시간 · ' + esc(p.period) + ' · ' + esc(p.at) + '</div><div class="pt-bh">지금 한 바퀴<br>돌아봐 주세요</div><div class="pt-bs">' + sub + '</div></div></div>'
      + '<div class="pt-bb"><button type="button" class="pt-btn gd" data-pt="done" data-id="' + esc(p.id) + '">' + SVG('check', 18, 2.4) + '이상 없음, 완료</button><button type="button" class="pt-btn gl" data-pt="sheet" data-id="' + esc(p.id) + '">' + SVG('users', 17) + '학생 체크</button></div></div>';
  }
  function paint() {
    css();
    var o = openOne(), t = curTab(), host = document.getElementById('t2');
    var ban = document.getElementById('pt-ban');
    if (t === 0 && host && o) {
      if (!ban) { ban = document.createElement('div'); ban.id = 'pt-ban'; ban.className = 'pt'; host.parentNode.insertBefore(ban, host); }
      ban.innerHTML = bannerHtml(o);
    } else if (ban) ban.remove();
    var fab = document.getElementById('pt-fab'), showFab = o && t !== 0 && t !== TAB && !(o.status === 'active' && o.startedBy !== myUid()) && !P.sheet;
    if (showFab) {
      if (!fab) { fab = document.createElement('button'); fab.type = 'button'; fab.id = 'pt-fab'; fab.className = 'pt'; document.body.appendChild(fab); }
      var mins = Math.floor((now() - o.atMs) / 60000);
      fab.setAttribute('data-pt', o.status === 'active' ? 'sheet' : 'goto'); fab.setAttribute('data-id', o.id);
      fab.innerHTML = '<span style="display:flex;gap:8px;align-items:center">' + SVG(o.status === 'active' ? 'walk' : 'bell', 17) + (o.status === 'active' ? '순찰 중 · ' + esc(o.period) : '순찰 시간 · ' + esc(o.period) + ' <span class="pt-n">' + (mins < REMIND ? (REMIND - mins) + '분 남음' : mins + '분 지남') + '</span>') + '</span><em>' + (o.status === 'active' ? '이어서 하기' : '확인') + '</em>';
    } else if (fab) fab.remove();
    if (t === TAB) renderMaster();
  }

  /* ---------- 시작·완료 ---------- */
  function act(action, id, notes) {
    if (P.acting) return Promise.resolve(); P.acting = true;
    document.querySelectorAll('[data-pt="done"],[data-pt="finish"],[data-pt="sheet"]').forEach(function (b) { b.disabled = true; });
    return api(action, { id: id, notes: notes }).then(function (j) { apply(j); return j; }).catch(function (e) {
      if (e.data && e.data.list) apply(e.data); toast(e.message || '처리하지 못했어요'); paint(); throw e;
    }).then(function (j) { P.acting = false; loop(); return j; }, function (e) { P.acting = false; throw e; });
  }
  function doneNow(id) { act('done', id, []).then(function () { toast('순찰 완료 — 수고하셨어요 ✨'); }).catch(function () { }); }
  function openSheet(id) {
    var p = P.list.filter(function (x) { return x.id === id; })[0]; if (!p) return;
    var pre = window.T2 && window.T2.load ? window.T2.load(false).catch(function () { }) : Promise.resolve();
    var go = pre.then(function () { return p.status === 'due' ? act('start', id) : null; });
    go.then(function () { P.sheet = { id: id, marks: {} }; drawSheet(); paint(); }).catch(function () { });
  }
  function closeSheet() { var s = document.getElementById('pt-sheet'); if (s) s.remove(); closeMenu(); P.sheet = null; paint(); }
  function people() {
    var D = window.T2 && window.T2.get && window.T2.get(), g = null;
    try { g = window.OGX && window.OGX.groups ? window.OGX.groups() : null; } catch (e) { }
    var away = {}; if (g) ['out', 'abs', 'gone', 'late'].forEach(function (k) { (g[k] || []).forEach(function (x) { away[x.uid] = k; }); });
    var studs = (D && D.students) || [];
    var A = [], B = [];
    studs.forEach(function (s) { if (away[s.uid]) return; if (D.run && D.run[s.uid]) A.push(s); else B.push(s); });
    return { run: A, rest: B, loaded: !!D };
  }
  function tileHtml(s, lab) {
    var m = P.sheet.marks[s.uid], t = m && TAGS[m.tag];
    if (t) return '<button type="button" class="pt-tile" data-pts="' + esc(s.uid) + '" style="background:' + t[2] + ';border:1.5px solid ' + t[1] + '55">' + av(s.name, 38) + '<b>' + esc(s.name) + '</b><span class="pt-tag" style="background:#fff;color:' + t[1] + '">' + SVG(t[3], 11, 2.2) + esc(m.tag === 'etc' && m.memo ? m.memo : t[0]) + '</span></button>';
    return '<button type="button" class="pt-tile" data-pts="' + esc(s.uid) + '">' + av(s.name, 38) + '<b>' + esc(s.name) + '</b><small style="color:' + (lab ? 'var(--ink3)' : 'var(--green)') + '">' + (lab ? esc(lab) : '● 공부 중') + '</small></button>';
  }
  function drawSheet() {
    css(); var p = P.list.filter(function (x) { return x.id === P.sheet.id; })[0]; if (!p) return closeSheet();
    var ppl = people(), marks = P.sheet.marks, cnt = {}; Object.keys(marks).forEach(function (u) { cnt[marks[u].tag] = (cnt[marks[u].tag] || 0) + 1; });
    var n = Object.keys(marks).length, el = Math.max(0, Math.floor((now() - (p.startedAt || now())) / 60000));
    var chips = Object.keys(TAGS).filter(function (k) { return cnt[k]; }).map(function (k) { return '<span class="pt-chip" style="background:' + TAGS[k][2] + ';color:' + TAGS[k][1] + '">' + TAGS[k][0] + ' ' + cnt[k] + '</span>'; }).join(' ');
    var h = '<div class="pt-sh pt" role="dialog" aria-label="순찰 학생 체크"><div class="pt-shh" style="position:relative"><div><div class="pt-bl">' + SVG('walk', 15) + esc(p.period) + ' 순찰 중 · ' + esc(p.at) + '</div><h3>학생을 살펴보고<br>이상 있는 학생만 눌러요</h3></div><div style="text-align:right;padding-right:40px"><div class="pt-n" style="font-size:26px;font-weight:800;color:#F3DDAE">' + el + '분</div><div style="font-size:11px;opacity:.7">순찰 경과</div></div><button type="button" class="pt-shx" data-pt="close" aria-label="닫기">' + SVG('x', 16, 2.2) + '</button></div>'
      + '<div class="pt-shb">'
      + (ppl.loaded ? '' : '<div class="pt-empty">학생 목록을 불러오는 중…</div>')
      + (ppl.run.length ? '<div class="pt-sec" style="margin-top:2px"><span>지금 공부 중 ' + ppl.run.length + '명</span><span>' + chips + '</span></div><div class="pt-grid">' + ppl.run.map(function (s) { return tileHtml(s); }).join('') + '</div>' : '')
      + (ppl.rest.length ? '<div class="pt-sec"><span>자리에 있지만 타이머 안 켠 학생 ' + ppl.rest.length + '명</span>' + (ppl.run.length ? '' : '<span>' + chips + '</span>') + '</div><div class="pt-grid">' + ppl.rest.map(function (s) { return tileHtml(s, '타이머 꺼짐'); }).join('') + '</div>' : '')
      + (ppl.loaded && !ppl.run.length && !ppl.rest.length ? '<div class="pt-empty">지금 자리에 있는 학생이 없어요</div>' : '')
      + '</div><div class="pt-shf"><button type="button" class="pt-btn" data-pt="close" style="flex:none">나중에</button><button type="button" class="pt-btn bg" data-pt="finish" style="flex:1;height:50px;font-size:15px">' + SVG('check', 19, 2.4) + (n ? '순찰 완료 · ' + n + '명 체크' : '이상 없음, 순찰 완료') + '</button></div></div>';
    var w = document.getElementById('pt-sheet');
    if (!w) { w = document.createElement('div'); w.id = 'pt-sheet'; document.body.appendChild(w); w.addEventListener('click', function (e) { if (e.target === w) closeSheet(); }); }
    var sc = w.querySelector('.pt-shb'), top = sc ? sc.scrollTop : 0;
    w.innerHTML = h; if (top) w.querySelector('.pt-shb').scrollTop = top;
  }
  function closeMenu() { var m = document.getElementById('pt-menu'); if (m) m.remove(); }
  function openMenu(uid, anchor) {
    closeMenu();
    var D = window.T2 && window.T2.get && window.T2.get(), s = D && D.byUid ? D.byUid[uid] : null; if (!s) return;
    var cur = P.sheet.marks[uid];
    var m = document.createElement('div'); m.id = 'pt-menu'; m.className = 'pt-menu pt';
    m.innerHTML = '<div class="h">' + esc(s.name) + ' · 어떤 상태예요?</div>' + Object.keys(TAGS).filter(function (k) { return k !== 'etc'; }).map(function (k) { return '<button type="button" data-ptm="' + k + '" class="' + (cur && cur.tag === k ? 'on' : '') + '" style="' + (cur && cur.tag === k ? 'color:' + TAGS[k][1] : '') + '">' + SVG(TAGS[k][3], 16) + TAGS[k][0] + '</button>'; }).join('')
      + '<div style="padding:4px 4px 2px"><input type="text" maxlength="30" placeholder="직접 쓰기 (예: 다른 과목 공부)" value="' + esc(cur && cur.tag === 'etc' ? cur.memo : '') + '"><div style="display:flex;gap:6px;margin-top:6px"><button type="button" data-ptm="etc" style="justify-content:center;background:var(--soft);height:34px">' + SVG('note', 15) + '메모로 체크</button>' + (cur ? '<button type="button" data-ptm="clear" style="justify-content:center;height:34px;color:var(--red)">해제</button>' : '') + '</div></div>';
    document.body.appendChild(m); m.setAttribute('data-uid', uid);
    var r = anchor.getBoundingClientRect(), W = 210, H = m.offsetHeight;
    var x = Math.min(window.innerWidth - W - 10, Math.max(10, r.left + r.width / 2 - W / 2)), y = r.bottom + 6; if (y + H > window.innerHeight - 10) y = Math.max(10, r.top - H - 6);
    m.style.left = x + 'px'; m.style.top = y + 'px';
    var inp = m.querySelector('input'); inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); pick('etc'); } });
    function pick(k) {
      if (k === 'clear') delete P.sheet.marks[uid];
      else if (k === 'etc') { var v = inp.value.trim(); if (!v) { inp.focus(); inp.style.borderColor = 'var(--red)'; return; } P.sheet.marks[uid] = { uid: uid, tag: 'etc', memo: v }; }
      else P.sheet.marks[uid] = { uid: uid, tag: k, memo: '' };
      closeMenu(); drawSheet();
    }
    m.addEventListener('click', function (e) { var b = e.target.closest('[data-ptm]'); if (b) pick(b.getAttribute('data-ptm')); });
  }
  function finish() {
    if (!P.sheet) return;
    var id = P.sheet.id, notes = Object.keys(P.sheet.marks).map(function (u) { return P.sheet.marks[u]; });
    act('done', id, notes).then(function () { closeSheet(); toast(notes.length ? '순찰 완료 · ' + notes.length + '명 체크했어요' : '순찰 완료 — 수고하셨어요 ✨'); }).catch(function () { });
  }

  /* ---------- 마스터: 순찰 탭 ---------- */
  function tagTxt(n) { var t = TAGS[n.tag]; return (t ? t[0] : n.tag) + (n.tag === 'etc' && n.memo ? '(' + n.memo + ')' : ''); }
  function weekRange(off) {
    var d = kst(), dow = (d.getUTCDay() + 6) % 7, mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow + off * 7));
    var days = []; for (var i = 0; i < 7; i++) { var x = new Date(mon.getTime() + i * 864e5); days.push(ymd(x)); }
    return days;
  }
  function loadWeek(force) {
    var days = weekRange(P.wk), key = days[0];
    if (!force && P.week && P.week.key === key && Date.now() - P.week.at < 60000) return Promise.resolve(P.week);
    return api('range', { from: days[0], to: days[6] }).then(function (j) { P.week = { key: key, days: days, list: j.list || [], staff: j.staff || [], left: j.left || [], at: Date.now() }; return P.week; });
  }
  function renderMaster() {
    var c = document.getElementById('teacher-content'); if (!c || curTab() !== TAB) return;
    var host = document.getElementById('pt-page');
    if (!host) { c.innerHTML = '<div class="dt-header dt-only" style="display:none"></div><div class="teacher-content-inner" style="padding-top:18px"><div class="pt pt-page" id="pt-page"><div class="pt-empty">순찰 기록을 불러오는 중…</div></div></div>'; host = document.getElementById('pt-page'); }
    if (!P.week) { loadWeek().then(renderMaster).catch(function (e) { host.innerHTML = '<div class="pt-empty">불러오지 못했어요: ' + esc(e.message) + '</div>'; }); return; }
    if (!P.info) { P.info = { loading: true }; api('info').then(function (j) { P.info = j; renderMaster(); }).catch(function () { P.info = { err: true }; }); }
    var td = ymd(kst()), today = P.list.length ? P.list : P.week.list.filter(function (p) { return p.date === td; });
    var o = openOne(), cnt = { ok: 0, late: 0, miss: 0 };
    today.forEach(function (p) { var s = state(p); if (cnt[s] != null) cnt[s]++; });
    /* 상단 */
    var hero;
    if (o && o.status === 'due') {
      var mins = Math.floor((now() - o.atMs) / 60000);
      hero = '<div class="pt-ban">' + '<div class="pt-bt">' + ring(Math.min(1, mins / MISS), 96, 8, '#FFF0CC', mins >= REMIND ? '#E04A4F' : '#D4A04A', 'rgba(255,255,255,.12)', '<b class="pt-n" style="font-size:22px;color:#F7E3B8">' + mins + '분</b><span style="font-size:10px;opacity:.7;font-weight:700">알림 후 경과</span>', 'm')
        + '<div><div class="pt-bl">' + SVG('bell', 15) + '지금 · ' + esc(o.period) + ' 순찰 대기 · ' + esc(o.at) + '</div><div class="pt-bh">선생님 전원에게 알림을 보냈어요</div><div class="pt-bs">' + (mins < REMIND ? (REMIND - mins) + '분 뒤 다시 알림 · ' + (MISS - mins) + '분 뒤에도 시작 안 하면 원장님께 알려 드려요' : mins < MISS ? '다시 알림을 보냈어요 · ' + (MISS - mins) + '분 뒤 놓침 처리' : '놓침 — 아무도 시작하지 않았어요') + '</div></div></div>'
        + '<div class="pt-bb"><button type="button" class="pt-btn gd" data-pt="sheet" data-id="' + esc(o.id) + '">' + SVG('walk', 17) + '내가 순찰하기</button><button type="button" class="pt-btn gl" data-pt="remind" data-id="' + esc(o.id) + '">' + SVG('bell', 16) + '다시 알림</button></div></div>';
    } else if (o) {
      var el = Math.max(0, Math.floor((now() - (o.startedAt || now())) / 60000));
      hero = '<div class="pt-ban slim"><div class="pt-bt"><span style="color:#E9CC92">' + SVG('walk', 28) + '</span><div><div class="pt-bl">' + esc(o.period) + ' 순찰 · ' + esc(o.at) + ' 알림</div><div class="pt-bh">' + esc(o.startedByName || '선생님') + ' 선생님이 순찰 중이에요 · ' + el + '분째</div></div></div>' + (o.startedBy === myUid() ? '<div class="pt-bb"><button type="button" class="pt-btn gd" data-pt="sheet" data-id="' + esc(o.id) + '">이어서 하기</button></div>' : '') + '</div>';
    } else {
      var left = P.week.left || [];
      hero = '<div class="pt-ban slim"><div class="pt-bt"><span style="color:#E9CC92">' + SVG('clock', 28) + '</span><div><div class="pt-bl">다음 순찰 대기 중</div><div class="pt-bh">' + (left.length ? '오늘 남은 순찰 ' + left.length + '번' : '오늘 순찰은 모두 끝났어요') + '</div><div class="pt-bs">' + (left.length ? '시각은 알림이 가기 전까지 원장님께도 비공개예요 · 남은 교시: ' + esc(Array.from(new Set(left)).join(', ')) : '') + '</div></div></div></div>';
    }
    /* 보기 전환 */
    var seg = '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div><div style="font-size:22px;font-weight:900;letter-spacing:-.03em">순찰</div><div style="font-size:12.5px;color:var(--ink3);margin-top:3px">교시마다 1~2번 무작위 · 알림은 선생님 전원에게</div></div><div style="display:flex;gap:8px;align-items:center"><div class="pt-seg">'
      + [['today', '오늘'], ['week', '주간 표']].map(function (x) { return '<button type="button" data-ptv="' + x[0] + '" class="' + (P.view === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>'
      + (P.view === 'week' ? '<button type="button" class="pt-btn sm" data-pt="print">' + SVG('print', 15) + '인쇄</button>' : '') + '</div></div>';
    var main = P.view === 'week' ? weekHtml() : feedHtml(today, cnt);
    host.innerHTML = seg + hero + '<div class="pt-cols"><div style="display:flex;flex-direction:column;gap:16px;min-width:0">' + main + '</div><div style="display:flex;flex-direction:column;gap:16px">' + staffHtml(today) + weekSumHtml() + cfgHtml() + '</div></div>';
  }
  function feedHtml(today, cnt) {
    var rows = today.slice().sort(function (a, b) { return b.atMs - a.atMs; }).map(function (p) {
      var s = state(p), col = { ok: '#2D6B4A', late: '#B8892F', miss: '#C0353B', due: '#7B1D1D', active: '#7B1D1D' }[s], ic = { ok: 'check', late: 'clock', miss: 'x', due: 'bell', active: 'walk' }[s];
      var start = p.startedAt ? Math.round((p.startedAt - p.atMs) / 60000) : null, dur = p.doneAt && p.startedAt ? Math.max(1, Math.round((p.doneAt - p.startedAt) / 60000)) : null;
      var t, sub;
      if (p.status === 'done') { t = esc(tn(p.doneByName || p.startedByName)) + ' 순찰 완료' + (dur ? ' · ' + dur + '분' : ''); sub = (s === 'late' ? '알림 ' + start + '분 뒤 시작' + (p.missNotified ? ' (원장님 알림 후)' : ' (재알림 후)') + ' · ' : '알림 ' + Math.max(0, start) + '분 뒤 시작 · ') + (p.notes.length ? p.notes.map(function (n) { return esc(n.name) + ' ' + esc(tagTxt(n)); }).join(' · ') : '이상 없음'); }
      else if (p.status === 'active') { t = esc(tn(p.startedByName)) + ' 순찰 중'; sub = '알림 ' + Math.max(0, start) + '분 뒤 시작'; }
      else if (s === 'miss') { t = esc(p.period) + ' 순찰 놓침'; sub = esc(p.at) + ' 알림 → ' + MISS + '분 동안 아무도 시작 안 함 · 원장님께 알림 보냄'; }
      else { t = esc(p.period) + ' 순찰 알림 · 선생님 전원에게 보냄'; sub = '아직 아무도 시작 안 함' + (p.reminded ? ' · 다시 알림 보냄' : ''); }
      return '<div class="pt-row"><span class="pt-tm pt-n">' + esc(p.at) + '</span><span class="pt-ic" style="background:' + col + '1A;color:' + col + '">' + SVG(ic, 16, 2.2) + '</span><div style="flex:1;min-width:0"><b>' + t + '</b><div class="s">' + sub + '</div></div></div>';
    }).join('');
    return '<div class="pt-box"><div class="pt-bxh">오늘 순찰 기록<span style="display:flex;gap:6px"><span class="pt-chip pt-cg">완료 ' + cnt.ok + '</span><span class="pt-chip pt-ca">늦게 ' + cnt.late + '</span><span class="pt-chip pt-cr">놓침 ' + cnt.miss + '</span></span></div>' + (rows || '<div class="pt-empty">아직 오늘 순찰 알림이 없어요</div>') + '</div>';
  }
  function staffHtml(today) {
    var by = {}; today.forEach(function (p) { if (p.status !== 'due' && p.startedBy) { var b = by[p.startedBy] = by[p.startedBy] || { n: 0, late: 0 }; b.n++; if (state(p) === 'late') b.late++; } });
    var st = (P.week.staff || []).slice().sort(function (a, b) { return ((by[b.uid] || {}).n || 0) - ((by[a.uid] || {}).n || 0); });
    return '<div class="pt-box bar"><div class="pt-bxh">오늘 순찰한 선생님<span style="font-size:11.5px;color:var(--ink3)">알림 받는 선생님 ' + st.length + '명</span></div>' + st.map(function (s) {
      var b = by[s.uid] || { n: 0, late: 0 };
      return '<div class="pt-st">' + av(s.name, 34) + '<div style="flex:1;min-width:0"><b style="font-size:13.5px">' + esc(s.name) + '</b><div style="font-size:11.5px;color:var(--ink3);font-weight:700;margin-top:2px">' + (s.role === 'master' ? '원장 · ' : '') + (b.n ? '오늘 ' + b.n + '번 순찰' + (b.late ? ' (늦게 ' + b.late + ')' : '') : '오늘 순찰 없음') + '</div></div><b class="pt-n" style="font-size:18px;color:' + (b.n ? 'var(--green)' : 'var(--ink3)') + '">' + b.n + '</b></div>';
    }).join('') + '</div>';
  }
  function weekStats() {
    var L = P.week.list.filter(function (p) { return p.status !== 'due' || state(p) === 'miss'; }), tot = L.length, ok = 0, late = 0, miss = 0, delays = [], flag = {}, per = {};
    L.forEach(function (p) {
      var s = state(p); if (s === 'ok') ok++; else if (s === 'late') late++; else if (s === 'miss') miss++;
      if (p.startedAt) delays.push(Math.max(0, (p.startedAt - p.atMs) / 60000));
      if (p.startedBy) { var x = per[p.startedBy] = per[p.startedBy] || { n: 0, d: [] }; x.n++; x.d.push(Math.max(0, (p.startedAt - p.atMs) / 60000)); }
      (p.notes || []).forEach(function (n) { var k = n.uid + '|' + n.tag; flag[k] = flag[k] || { name: n.name, tag: n.tag, n: 0, uid: n.uid }; flag[k].n++; });
    });
    var avg = delays.length ? delays.reduce(function (a, b) { return a + b; }, 0) / delays.length : 0;
    var nflag = Object.keys(flag).reduce(function (a, k) { return a + flag[k].n; }, 0);
    return { tot: tot, ok: ok, late: late, miss: miss, avg: avg, flag: Object.keys(flag).map(function (k) { return flag[k]; }).sort(function (a, b) { return b.n - a.n; }), nflag: nflag, per: per };
  }
  function weekSumHtml() {
    var w = weekStats(), rate = w.tot ? (w.ok + w.late) / w.tot : 0, days = P.week.days;
    var top = w.flag.filter(function (f) { return f.n >= 2; }).slice(0, 3);
    return '<div class="pt-box"><div class="pt-bxh">' + (P.wk ? '지난주' : '이번 주') + ' 한눈에<span style="font-size:11.5px;color:var(--ink3)">' + (+days[0].slice(5, 7)) + '/' + (+days[0].slice(8)) + ' ~ ' + (+days[6].slice(5, 7)) + '/' + (+days[6].slice(8)) + '</span></div>'
      + '<div style="display:flex;justify-content:space-around;gap:10px;margin-top:10px">'
      + [[rate, w.tot ? Math.round(rate * 100) + '%' : '—', '이행률', '#9AD3AE', '#2D6B4A'], [Math.min(1, w.avg / MISS), w.tot ? w.avg.toFixed(1) + '분' : '—', '평균 시작', '#F0D79E', '#B8892F'], [Math.min(1, w.nflag / 20), w.nflag + '건', '체크된 학생', '#F0B0B0', '#9B2D2D']].map(function (x, i) { return '<div style="text-align:center">' + ring(x[0], 66, 6, x[3], x[4], '#F2E9DD', '<b class="pt-n" style="font-size:14px">' + x[1] + '</b>', 'w' + i) + '<div style="font-size:11.5px;font-weight:800;color:var(--ink3);margin-top:6px">' + x[2] + '</div></div>'; }).join('') + '</div>'
      + '<div style="font-size:12px;color:var(--ink3);font-weight:700;margin-top:12px;text-align:center">순찰 ' + w.tot + '번 · 늦게 ' + w.late + ' · 놓침 ' + w.miss + '</div>'
      + top.map(function (f) { return '<div style="margin-top:10px;padding:11px 13px;border-radius:13px;background:#FBE5E3;color:var(--red);font-size:12.5px;font-weight:700;display:flex;gap:8px;align-items:center">' + SVG('alert', 15) + esc(f.name) + ' · ' + (P.wk ? '지난주' : '이번 주') + ' 순찰에서 ' + esc((TAGS[f.tag] || [f.tag])[0]) + ' ' + f.n + '번 체크됨</div>'; }).join('')
      + '</div>';
  }
  function periodsOf() {
    var bl = [];
    try { var D = window.T2 && window.T2.get && window.T2.get(); bl = (D && D.blocks) || []; } catch (e) { }
    if (!bl.length) bl = (window.MPCore && window.MPCore.TT_DEFAULT) || [];
    var out = []; bl.forEach(function (b) { if ((b.type || 'class') === 'class' && out.indexOf(b.label) < 0) out.push(b.label); });
    P.week.list.forEach(function (p) { if (out.indexOf(p.period) < 0) out.push(p.period); });
    return out;
  }
  function weekHtml() {
    var days = P.week.days, per = periodsOf(), td = ymd(kst()), WD = ['월', '화', '수', '목', '금', '토', '일'];
    var idx = {}; P.week.list.forEach(function (p) { (idx[p.date + '|' + p.period] = idx[p.date + '|' + p.period] || []).push(p); });
    var used = days.filter(function (d, i) { return i < 6 || P.week.list.some(function (p) { return p.date === d; }); });
    var h = '<div class="pt-wk" style="grid-template-columns:78px repeat(' + per.length + ',minmax(64px,1fr))"><div></div>' + per.map(function (x) { return '<div class="h">' + esc(x) + '</div>'; }).join('');
    used.forEach(function (d) {
      var i = days.indexOf(d);
      h += '<div class="d" style="' + (d === td ? 'color:var(--burg)' : '') + '">' + WD[i] + ' ' + (+d.slice(5, 7)) + '/' + (+d.slice(8)) + '</div>';
      per.forEach(function (x) {
        var L = (idx[d + '|' + x] || []).sort(function (a, b) { return a.atMs - b.atMs; });
        h += '<div class="pt-cell">' + (L.length ? L.map(function (p) { var s = state(p), who = (p.doneByName || p.startedByName || '').slice(1, 2) || (p.doneByName || p.startedByName || '').slice(0, 1); return '<span class="pt-k-' + s + '" title="' + esc(p.at + ' · ' + (p.doneByName || p.startedByName || '') + (p.notes && p.notes.length ? ' · ' + p.notes.map(function (n) { return n.name + ' ' + tagTxt(n); }).join(', ') : '')) + '">' + (s === 'miss' ? '놓침' : s === 'due' ? '대기' : esc(who)) + '</span>'; }).join('') : (d > td || (d === td) ? '' : '<span style="color:var(--ink3);font-weight:600">—</span>')) + '</div>';
      });
    });
    h += '</div>';
    var nav = '<div style="display:flex;align-items:center;gap:6px"><button type="button" class="pt-btn sm" data-ptw="-1" aria-label="지난주">' + SVG('chevL', 15) + '</button><b style="font-size:13px;min-width:62px;text-align:center">' + (P.wk ? (P.wk === -1 ? '지난주' : (-P.wk) + '주 전') : '이번 주') + '</b><button type="button" class="pt-btn sm" data-ptw="1" ' + (P.wk >= 0 ? 'disabled' : '') + ' aria-label="다음 주">' + SVG('chevR', 15) + '</button></div>';
    return '<div class="pt-box"><div class="pt-bxh">주간 순찰 표<span style="font-size:11.5px;color:var(--ink3);font-weight:700">칸 하나 = 순찰 한 번 · 글자 = 순찰한 선생님</span>' + nav + '</div><div style="margin-top:8px">' + h + '</div>'
      + '<div class="pt-lg"><span><i style="background:#DCEFE2"></i>' + REMIND + '분 안에 시작</span><span><i style="background:#F8E8C4"></i>늦게 시작</span><span><i style="background:#F6D3D3"></i>놓침</span><span><i style="background:#EFE4E4"></i>대기 중</span></div>'
      + '<div style="margin-top:14px">' + perTeacherHtml() + '</div></div>';
  }
  function perTeacherHtml() {
    var w = weekStats(), tot = w.tot || 0;
    return (P.week.staff || []).map(function (s) {
      var x = w.per[s.uid] || { n: 0, d: [] }, share = tot ? x.n / tot : 0, avg = x.d.length ? x.d.reduce(function (a, b) { return a + b; }, 0) / x.d.length : 0;
      return '<div class="pt-st">' + av(s.name, 36) + '<div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between"><b style="font-size:14px">' + esc(s.name) + '</b><b class="pt-n" style="font-size:14px;color:var(--ink2)">' + x.n + '번</b></div><div class="pt-bar2"><i style="width:' + Math.round(share * 100) + '%;background:linear-gradient(90deg,#F0D79E,#2D6B4A)"></i></div><div style="font-size:11.5px;color:var(--ink3);font-weight:700">전체 순찰의 ' + Math.round(share * 100) + '%' + (x.n ? ' · 알림 후 평균 ' + avg.toFixed(1) + '분 뒤 시작' : '') + '</div></div></div>';
    }).join('');
  }
  function cfgHtml() {
    var i = P.info || {};
    if (i.loading || (!i.url && !i.err)) return '<div class="pt-box"><div class="pt-bxh">알림 설정</div><div class="pt-empty" style="padding:10px 0">불러오는 중…</div></div>';
    if (i.err) return '';
    return '<div class="pt-box"><div class="pt-bxh">알림 설정<button type="button" class="pt-sw ' + (i.off ? '' : 'on') + '" data-pt="toggle" aria-label="순찰 알림 켜기/끄기"></button></div>'
      + '<div style="font-size:12.5px;color:var(--ink2);font-weight:700">' + (i.off ? '순찰 알림이 꺼져 있어요 (휴무일 등)' : '순찰 알림이 켜져 있어요') + '</div>'
      + '<div style="font-size:12px;color:var(--ink3);margin-top:12px;line-height:1.6">정확한 시각에 알림이 가도록 외부 예약 서비스(cron-job.org)에 아래 주소를 <b>1분마다</b> 부르게 등록해 주세요. 등록 전에는 선생님 앱이 켜져 있을 때만 제때 알림이 가요. 주소는 외부에 공유하지 마세요.</div>'
      + '<div class="pt-url"><input type="text" readonly value="' + esc(i.url) + '" aria-label="외부 예약 주소"><button type="button" class="pt-btn sm" data-pt="copy">' + SVG('copy', 15) + '복사</button></div></div>';
  }
  function printWeek() {
    var days = P.week.days, per = periodsOf(), WD = ['월', '화', '수', '목', '금', '토', '일'], idx = {};
    P.week.list.forEach(function (p) { (idx[p.date + '|' + p.period] = idx[p.date + '|' + p.period] || []).push(p); });
    var rows = days.filter(function (d, i) { return i < 6 || P.week.list.some(function (p) { return p.date === d; }); }).map(function (d) {
      return '<tr><th>' + WD[days.indexOf(d)] + ' ' + (+d.slice(5, 7)) + '/' + (+d.slice(8)) + '</th>' + per.map(function (x) { return '<td>' + (idx[d + '|' + x] || []).sort(function (a, b) { return a.atMs - b.atMs; }).map(function (p) { var s = state(p); return '<div class="c ' + s + '">' + esc(p.at) + ' ' + (s === 'miss' ? '놓침' : esc(p.doneByName || p.startedByName || '대기')) + (p.notes && p.notes.length ? '<small>' + p.notes.map(function (n) { return esc(n.name + ' ' + tagTxt(n)); }).join(', ') + '</small>' : '') + '</div>'; }).join('') + '</td>'; }).join('') + '</tr>';
    }).join('');
    var w = window.open('', '_blank'); if (!w) { toast('팝업이 막혀 있어요 — 팝업을 허용해 주세요'); return; }
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>순찰 기록 ' + days[0] + '</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:"Pretendard","Noto Sans KR",sans-serif;color:#1C1617}h1{font-size:18px;margin:0 0 4px}p{font-size:11px;color:#8E8486;margin:0 0 10px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #E3DAD2;padding:5px;font-size:10.5px;vertical-align:top}thead th{background:#F4EFEA}tbody th{width:70px;background:#FBF9F6}.c{border-radius:4px;padding:3px 5px;margin-bottom:3px;font-weight:700}.c small{display:block;font-weight:500;color:#4A4042}.ok{background:#DCEFE2}.late{background:#F8E8C4}.miss{background:#F6D3D3}.due,.active{background:#EFE4E4}tr{page-break-inside:avoid}</style></head><body><h1>순찰 기록 · ' + days[0] + ' ~ ' + days[6] + '</h1><p>초록=10분 안에 시작 · 노랑=늦게 시작 · 빨강=놓침 · 시각 뒤 이름=순찰한 선생님</p><table><thead><tr><th></th>' + per.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table><script>setTimeout(function(){print()},300)<\/script></body></html>');
    w.document.close();
  }

  /* ---------- 클릭 ---------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-pt],[data-pts],[data-ptv],[data-ptw]'); if (!b) { if (!e.target.closest('#pt-menu')) closeMenu(); return; }
    if (b.hasAttribute('data-pts')) { openMenu(b.getAttribute('data-pts'), b); return; }
    if (b.hasAttribute('data-ptv')) { P.view = b.getAttribute('data-ptv'); renderMaster(); return; }
    if (b.hasAttribute('data-ptw')) { P.wk = Math.min(0, P.wk + (+b.getAttribute('data-ptw'))); P.week = null; renderMaster(); return; }
    var a = b.getAttribute('data-pt'), id = b.getAttribute('data-id');
    if (a === 'done') doneNow(id);
    else if (a === 'sheet') openSheet(id);
    else if (a === 'goto') { if (window.teacherTab) window.teacherTab(0); }
    else if (a === 'close') closeSheet();
    else if (a === 'finish') finish();
    else if (a === 'remind') { b.disabled = true; api('remind', { id: id }).then(function (j) { toast('다시 알림을 보냈어요 (' + (j.sent || 0) + '명)'); }).catch(function (er) { toast(er.message); }).then(function () { b.disabled = false; }); }
    else if (a === 'print') printWeek();
    else if (a === 'copy') { var inp = b.parentNode.querySelector('input'); try { navigator.clipboard.writeText(inp.value).then(function () { toast('주소를 복사했어요'); }); } catch (er) { inp.select(); } }
    else if (a === 'toggle') { var off = !(P.info && P.info.off); b.disabled = true; api('config', { off: off }).then(function () { P.info.off = off; renderMaster(); toast(off ? '순찰 알림을 껐어요' : '순찰 알림을 켰어요'); }).catch(function (er) { toast(er.message); b.disabled = false; }); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (document.getElementById('pt-menu')) closeMenu(); else if (P.sheet) closeSheet(); } });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) wake(); });
  window.addEventListener('focus', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('online', wake);
  window.addEventListener('mp-push', function (e) { var d = (e && e.detail) || {}; if (!d.type || d.type === 'patrol') { setTimeout(wake, 300); setTimeout(wake, 3000); } });

  /* ---------- 탭 연결 ---------- */
  function hook() {
    if (!window.renderTeacher || !window.MP_FB || !window.T2 || window.renderTeacher._pt) return false;
    var _rt = window.renderTeacher;
    window.renderTeacher = function (i) {
      if (i >= 0) window.__ptTab = i;
      if (i !== TAB) { var r = _rt.apply(this, arguments); setTimeout(paint, 0); return r; }
      if (role() !== 'master') return _rt.call(this, 0);
      _rt.call(this, -1); window.__ptTab = TAB;
      var c = document.getElementById('teacher-content'); if (c) c.innerHTML = '';
      P.week = null; renderMaster(); loadWeek(true).then(renderMaster).catch(function () { });
    };
    window.renderTeacher._pt = true;
    if (window.teacherTab && !window.teacherTab._pt) { var _tt = window.teacherTab; window.teacherTab = function (i) { if (i >= 0) window.__ptTab = i; return _tt.apply(this, arguments); }; window.teacherTab._pt = true; }
    // 오늘 화면이 다시 그려질 때 배너가 사라지지 않게
    var c = document.getElementById('teacher-content');
    if (c && window.MutationObserver) new MutationObserver(function () { if (window.__ptTab === 0 && openOne() && document.getElementById('t2') && !document.getElementById('pt-ban')) paint(); }).observe(c, { childList: true, subtree: true });
    return true;
  }
  var tries = 0;
  (function wait() {
    if (hook()) { var go = function () { if (isStaff()) { css(); tick(); loop(); setInterval(function () { if (openOne()) { paint(); if (P.sheet) drawSheetTime(); } }, 30000); } else setTimeout(go, 2000); }; go(); return; }
    if (++tries < 200) setTimeout(wait, 150);
  })();
  function drawSheetTime() { var e = document.querySelector('#pt-sheet .pt-shh .pt-n'); var p = P.sheet && P.list.filter(function (x) { return x.id === P.sheet.id; })[0]; if (e && p) e.textContent = Math.max(0, Math.floor((now() - (p.startedAt || now())) / 60000)) + '분'; }
  window.PT = { tick: tick, get: function () { return P; }, paint: paint, preview: function (id) { P.sheet = { id: id, marks: {} }; drawSheet(); paint(); } };
})();
