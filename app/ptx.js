/* =========================================================
 *  상벌점 새 규정 · 등대매점 화면
 *   선생님  탭 23 등대매점(신청 처리·상품) / 탭 24 상벌점 설정(마스터: 항목·점수·챌린지·미리보기)
 *           탭 3 상벌점 부여 카드에 '사유 버튼'(원탭, 같은 달 3번째부터 두 배)
 *   학생    리워드 탭: 등대매점 입구 + 이달의 챌린지·연속 기록·상쇄 안내 → 등대매점 화면
 *  점수 판정·차감은 모두 서버(/api/pts, /api/shop)가 한다. 이 파일은 보여 주고 요청만 보낸다.
 * ========================================================= */
(function () {
  'use strict';
  var F = function () { return window.MP_FB; };
  var TAB_SHOP = 23, TAB_CFG = 24;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function role() { try { var m = F().me(); return (m && m.profile && m.profile.role) || ''; } catch (e) { return ''; } }
  function isStaff() { var r = role(); return r === 'teacher' || r === 'master'; }
  function call(path, action, body) {
    if (!F() || !F().idToken) return Promise.reject(new Error('앱을 새로고침해 주세요'));
    return F().idToken().then(function (t) {
      return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + t }, body: JSON.stringify(Object.assign({ action: action }, body || {})) });
    }).then(function (r) { return r.json().catch(function () { return { error: '서버 응답을 읽지 못했어요' }; }).then(function (j) { if (!r.ok || j.error) throw new Error(j.error || ('오류 ' + r.status)); return j; }); });
  }
  var pts = function (a, b) { return call('/api/pts', a, b); }, shop = function (a, b) { return call('/api/shop', a, b); };
  function toast(t) { var o = document.createElement('div'); o.className = 'px-toast'; o.textContent = t; document.body.appendChild(o); setTimeout(function () { o.remove(); }, 2600); }
  function kstToday() { var n = new Date(); return new Date(n.getTime() + (9 * 60 + n.getTimezoneOffset()) * 60000).toISOString().slice(0, 10); }
  function addDays(ds, k) { var d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); }
  function md(ds) { return (+ds.slice(5, 7)) + '/' + (+ds.slice(8, 10)); }
  var SVG = function (d, s, sw) { return '<svg width="' + (s || 16) + '" height="' + (s || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  var IC = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>', back: '<path d="M15 5l-7 7 7 7"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>', flame: '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6 0-4 3.5-5.5 4.5-9.5 2 1.5 3 3.5 3 5.5 1-.7 1.8-2 2-3.5 2 2 3.5 4.3 3.5 7.5 0 3.4-2.6 6-6.5 6z"/>',
    star: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>', clover: '<path d="M12 12c-2-4-6-4-6-1s4 3 6 1zm0 0c4-2 4-6 1-6s-3 4-1 6zm0 0c2 4 6 4 6 1s-4-3-6-1zm0 0c-4 2-4 6-1 6s3-4 1-6zM12 12l3 8"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>', bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>'
  };
  var LOGO = '/lighthouse-logo.png';

  function css() {
    if (document.getElementById('px-css')) return;
    var s = document.createElement('style'); s.id = 'px-css';
    s.textContent = [
      '.px{--ink:#1C1617;--ink2:#4A4042;--ink3:#8E8486;--line:#ECE6E0;--soft:#F4EFEA;--gold:#B8892F;--gold2:#E9CC92;--burg:#7B1D1D;--red:#C0353B;--green:#2D6B4A;font-family:inherit;color:var(--ink)}',
      '.px-n{font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:-.02em}',
      '.px-toast{position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom));transform:translateX(-50%);background:#1C1617;color:#fff;padding:11px 18px;border-radius:14px;font-size:13.5px;font-weight:700;z-index:10050;box-shadow:0 10px 24px -10px rgba(0,0,0,.5);max-width:86vw;text-align:center}',
      '.px-card{background:#fff;border:1px solid var(--line);border-radius:20px;padding:18px 20px;margin-bottom:14px}',
      '.px-h{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}.px-h b{font-size:15px;font-weight:900;letter-spacing:-.02em}.px-h small{font-size:12px;color:var(--ink3);font-weight:600}',
      '.px-btn{height:40px;border-radius:12px;border:1px solid var(--line);background:#fff;color:var(--ink2);font:inherit;font-size:13px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;padding:0 14px;white-space:nowrap}',
      '.px-btn:hover{background:var(--soft)}.px-btn:disabled{opacity:.5;cursor:default}',
      '.px-btn.dk{background:var(--ink);border-color:var(--ink);color:#fff}.px-btn.bg{background:var(--burg);border-color:var(--burg);color:#fff}.px-btn.gd{background:linear-gradient(180deg,#F3DDAE,#E2BD76);border-color:#E2BD76;color:#3A0D14}',
      '.px-btn.sm{height:32px;font-size:12px;border-radius:10px;padding:0 11px}.px-btn.rd{color:var(--red)}',
      '.px-in{height:38px;border-radius:11px;border:1px solid var(--line);background:#FBF9F6;padding:0 11px;font:inherit;font-size:13px;color:var(--ink);min-width:0}',
      '.px-in:focus{outline:2px solid rgba(184,137,47,.35);border-color:#E2BD76}',
      '.px-in.num{width:62px;text-align:center;font-family:Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:0 6px}',
      '.px-sw{width:42px;height:24px;border-radius:12px;background:#DCD3CB;position:relative;border:0;cursor:pointer;flex:none;transition:background .15s}.px-sw:after{content:"";position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:left .15s;box-shadow:0 1px 3px rgba(0,0,0,.25)}.px-sw.on{background:var(--green)}.px-sw.on:after{left:21px}',
      '.px-seg{display:inline-flex;background:var(--soft);border-radius:12px;padding:3px;gap:2px}.px-seg button{border:0;background:none;font:inherit;font-size:12.5px;font-weight:800;color:var(--ink3);padding:7px 12px;border-radius:9px;cursor:pointer;white-space:nowrap}.px-seg button.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.08)}',
      '.px-row{display:flex;align-items:center;gap:10px;padding:11px 0;border-top:1px solid #F3EEE9}.px-row:first-child{border-top:0}',
      '.px-row .lb{flex:1;min-width:0;font-size:13px;font-weight:700;color:var(--ink2)}.px-row .lb small{display:block;font-size:11.5px;color:var(--ink3);font-weight:600;margin-top:2px}',
      '.px-tiers{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end}.px-tier{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:var(--ink3);font-weight:700}',
      '.px-grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}@media(max-width:899px){.px-grid2{grid-template-columns:1fr}}',
      '.px-kv{display:grid;grid-template-columns:auto 1fr;gap:10px 14px;align-items:center;font-size:13px}.px-kv>span{color:var(--ink3);font-weight:700}',
      '.px-tbl{width:100%;border-collapse:collapse;font-size:12.5px}.px-tbl th{font-size:11.5px;color:var(--ink3);font-weight:800;text-align:left;padding:8px 8px;border-bottom:1px solid var(--line);white-space:nowrap}.px-tbl td{padding:9px 8px;border-bottom:1px solid #F3EEE9;vertical-align:top}.px-tbl td.r,.px-tbl th.r{text-align:right}',
      '.px-pill{display:inline-flex;align-items:center;gap:4px;height:22px;border-radius:11px;padding:0 9px;font-size:11px;font-weight:800;white-space:nowrap}',
      '.px-pill.p{background:#E3EFE7;color:var(--green)}.px-pill.m{background:#FBE5E3;color:var(--red)}.px-pill.g{background:#F6EBD3;color:#8A6417}.px-pill.k{background:var(--soft);color:var(--ink3)}.px-pill.b{background:#EFE4E4;color:var(--burg)}',
      '.px-empty{padding:26px 10px;text-align:center;color:var(--ink3);font-size:13px;line-height:1.6}',
      '.px-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}.px-chip{height:30px;border-radius:15px;border:1px solid var(--line);background:#fff;font:inherit;font-size:12px;font-weight:700;color:var(--ink2);padding:0 11px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}',
      '.px-chip i{font-style:normal;font-family:Inter,system-ui,sans-serif;font-size:11px;font-weight:800}.px-chip.m i{color:var(--red)}.px-chip.p i{color:var(--green)}',
      '.px-chip.on{border-color:var(--burg);background:#FBF3F3;color:var(--burg)}',
      '.px-chiph{font-size:11.5px;font-weight:800;color:var(--ink3);margin:2px 0 6px}',
      /* 학생: 리워드 입구 */
      '.px-gate{position:relative;overflow:hidden;border-radius:24px;padding:20px 20px 18px;color:#FFF1DE;background:linear-gradient(170deg,#0E1630 0%,#1C2346 45%,#3A1A2E 100%);margin-bottom:12px;cursor:pointer;box-shadow:0 18px 34px -22px rgba(10,14,40,.95)}',
      '.px-stars:before,.px-stars:after{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(1.3px 1.3px at 10% 20%,#FFF3D6,transparent),radial-gradient(1px 1px at 24% 64%,#FFF3D6,transparent),radial-gradient(1.5px 1.5px at 41% 14%,#FFF3D6,transparent),radial-gradient(1px 1px at 58% 46%,#FFF3D6,transparent),radial-gradient(1.2px 1.2px at 72% 12%,#FFF3D6,transparent),radial-gradient(1px 1px at 86% 38%,#FFF3D6,transparent),radial-gradient(1.4px 1.4px at 93% 70%,#FFF3D6,transparent),radial-gradient(1px 1px at 33% 86%,#FFF3D6,transparent)}',
      '.px-stars:after{opacity:.6;animation:pxTw 3.6s ease-in-out infinite alternate}@keyframes pxTw{from{opacity:.25}to{opacity:.85}}',
      '.px-gate>*{position:relative}.px-gate .k{font-size:12px;font-weight:800;color:var(--gold2);letter-spacing:.04em;display:flex;align-items:center;gap:6px}',
      '.px-gate h3{font-size:21px;font-weight:900;letter-spacing:-.03em;margin:6px 0 2px}.px-gate p{font-size:12.5px;opacity:.75;margin:0}',
      '.px-gate .w{display:flex;align-items:flex-end;justify-content:space-between;margin-top:16px;gap:10px}.px-gate .w b{font-size:30px;font-weight:900;color:#F3DDAE;line-height:1}.px-gate .w b small{font-size:13px;color:#E9CC92;margin-left:3px;font-weight:800}',
      '.px-gate .lh{position:absolute;right:10px;top:8px;width:96px;height:96px;object-fit:contain;opacity:.95;filter:drop-shadow(0 0 18px rgba(255,214,140,.55))}',
      '.px-gate .glow{position:absolute;right:38px;top:26px;width:44px;height:44px;border-radius:50%;background:radial-gradient(circle,rgba(255,220,150,.55),transparent 70%);animation:pxGl 2.8s ease-in-out infinite}@keyframes pxGl{0%,100%{opacity:.55;transform:scale(.9)}50%{opacity:1;transform:scale(1.15)}}',
      '.px-stat{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px}.px-st{background:#fff;border:1px solid var(--line);border-radius:16px;padding:12px 12px 11px;min-width:0}.px-st .t{font-size:11.5px;color:var(--ink3);font-weight:800;display:flex;align-items:center;gap:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.px-st .v{font-size:19px;font-weight:900;margin-top:6px}.px-st .s{font-size:11px;color:var(--ink3);font-weight:600;margin-top:3px;line-height:1.35}',
      '.px-bar{height:7px;border-radius:4px;background:var(--soft);overflow:hidden;margin-top:8px}.px-bar i{display:block;height:100%;border-radius:4px;background:linear-gradient(90deg,#E2BD76,#B8892F)}',
      '.px-warn{display:flex;gap:10px;align-items:flex-start;background:#FBEDEC;border:1px solid #F3D2CF;border-radius:16px;padding:12px 14px;margin-bottom:12px;font-size:12.5px;color:#7A2424;line-height:1.5}',
      /* 등대매점 화면 */
      '#px-shop{position:fixed;inset:0;z-index:9000;background:#F7F4F0;display:flex;flex-direction:column;overflow:hidden}',
      '#px-shop .sc{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch}',
      '.px-sky{position:relative;overflow:hidden;padding:calc(14px + env(safe-area-inset-top)) 20px 22px;color:#FFF1DE;background:linear-gradient(175deg,#0B1229 0%,#16203F 55%,#2E1A33 100%)}',
      '.px-sky .top{display:flex;align-items:center;justify-content:space-between;position:relative}.px-sky .top button{width:40px;height:40px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#FFF1DE;display:grid;place-items:center;cursor:pointer}',
      '.px-sky .ttl{font-size:13px;font-weight:800;color:var(--gold2);letter-spacing:.06em}',
      '.px-sky .hero{display:flex;align-items:flex-end;gap:16px;margin-top:10px;position:relative}.px-sky .hero .tx{flex:1;min-width:0}',
      '.px-sky h2{font-size:25px;font-weight:900;letter-spacing:-.03em;margin:0}.px-sky .sub{font-size:12.5px;opacity:.75;margin-top:4px}',
      '.px-sky .lhw{position:relative;width:110px;height:118px;flex:none}.px-sky .lhw img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 0 22px rgba(255,214,140,.5))}',
      '.px-sky .beam{position:absolute;left:50%;top:22%;width:260px;height:46px;transform-origin:0 50%;background:linear-gradient(90deg,rgba(255,226,160,.45),rgba(255,226,160,0));clip-path:polygon(0 42%,100% 0,100% 100%,0 58%);animation:pxBeam 7s ease-in-out infinite;pointer-events:none}@keyframes pxBeam{0%,100%{transform:rotate(-14deg);opacity:.7}50%{transform:rotate(-30deg);opacity:1}}',
      '.px-sky .sea{position:absolute;left:0;right:0;bottom:0;height:16px;background:linear-gradient(180deg,rgba(255,255,255,0),rgba(255,255,255,.05))}',
      '.px-wal{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:16px;position:relative}.px-wal>div{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:10px 12px}.px-wal span{font-size:11px;color:#E9CC92;font-weight:800}.px-wal b{display:block;font-size:20px;font-weight:900;color:#FFF1DE;margin-top:3px}',
      '.px-sticky{position:sticky;top:0;z-index:5;background:#F7F4F0;padding:12px 16px 8px;border-bottom:1px solid rgba(123,29,29,.06)}',
      '.px-srch{display:flex;align-items:center;gap:8px;height:44px;border-radius:14px;background:#fff;border:1px solid var(--line);padding:0 12px;color:var(--ink3)}.px-srch input{flex:1;border:0;outline:0;background:none;font:inherit;font-size:14px;color:var(--ink);min-width:0}',
      '.px-cats{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin-top:10px}.px-cats::-webkit-scrollbar{display:none}.px-cats button{flex:none;height:34px;border-radius:17px;border:1px solid var(--line);background:#fff;font:inherit;font-size:12.5px;font-weight:800;color:var(--ink3);padding:0 14px;cursor:pointer}.px-cats button.on{background:var(--ink);border-color:var(--ink);color:#fff}',
      '.px-items{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;padding:12px 16px 8px}@media(min-width:700px){.px-items{grid-template-columns:repeat(3,1fr)}}@media(min-width:1100px){.px-items{grid-template-columns:repeat(4,1fr);max-width:1100px;margin:0 auto}}',
      '.px-it{background:#fff;border:1px solid var(--line);border-radius:18px;padding:12px;display:flex;flex-direction:column;min-width:0;position:relative}',
      '.px-it .ph{height:92px;border-radius:13px;background:linear-gradient(160deg,#F6EEDF,#EFE3CF);display:grid;place-items:center;color:#B8892F;margin-bottom:10px}',
      '.px-it .cat{font-size:10.5px;font-weight:800;color:var(--gold)}.px-it .nm{font-size:14px;font-weight:800;line-height:1.3;margin-top:2px;min-height:36px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
      '.px-it .ds{font-size:11.5px;color:var(--ink3);margin-top:3px;line-height:1.35;min-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.px-it .pr{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:10px}.px-it .pr b{font-size:17px;font-weight:900;color:var(--burg)}.px-it .pr b small{font-size:11px;margin-left:2px;color:var(--ink3);font-weight:800}',
      '.px-it .wish{position:absolute;right:16px;top:16px;width:32px;height:32px;border-radius:50%;border:0;background:rgba(255,255,255,.92);color:#B0A0A0;display:grid;place-items:center;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.08)}.px-it .wish.on{color:#C0353B}.px-it .wish.on svg{fill:#C0353B}',
      '.px-it .goal{margin-top:8px}.px-it .goal .px-bar{margin-top:5px;height:5px}.px-it .goal small{font-size:10.5px;color:var(--ink3);font-weight:700}',
      '.px-it .so{position:absolute;inset:0;border-radius:18px;background:rgba(247,244,240,.72);display:grid;place-items:center;font-size:13px;font-weight:900;color:var(--ink3)}',
      '.px-sec{padding:14px 16px 4px;max-width:1100px;margin:0 auto}.px-sec h4{font-size:14px;font-weight:900;margin:0 0 8px;display:flex;align-items:center;justify-content:space-between}',
      '.px-ord{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:11px 12px;margin-bottom:8px}.px-ord .t{flex:1;min-width:0}.px-ord .t b{display:block;font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.px-ord .t small{font-size:11.5px;color:var(--ink3);font-weight:600}',
      '.px-lockb{margin:12px 16px 0;display:flex;gap:10px;align-items:flex-start;background:#2A1520;color:#FFE3DC;border-radius:16px;padding:12px 14px;font-size:12.5px;line-height:1.5}',
      '.px-sheet{position:fixed;inset:0;z-index:9100;background:rgba(20,12,14,.45);display:flex;align-items:flex-end;justify-content:center}@media(min-width:700px){.px-sheet{align-items:center}}',
      '.px-sheet .bx{background:#fff;width:100%;max-width:440px;border-radius:24px 24px 0 0;padding:20px 20px calc(18px + env(safe-area-inset-bottom))}@media(min-width:700px){.px-sheet .bx{border-radius:24px}}',
      '.px-sheet h3{font-size:18px;font-weight:900;margin:0 0 4px;letter-spacing:-.02em}.px-sheet p{font-size:13px;color:var(--ink3);margin:0 0 14px;line-height:1.5}',
      '.px-qty{display:flex;align-items:center;justify-content:space-between;background:var(--soft);border-radius:14px;padding:8px 10px;margin-bottom:12px}.px-qty button{width:36px;height:36px;border-radius:10px;border:1px solid var(--line);background:#fff;font-size:18px;font-weight:800;cursor:pointer}.px-qty b{font-size:18px}',
      '.px-sum{display:flex;justify-content:space-between;font-size:13px;margin:4px 0;color:var(--ink2)}.px-sum b{font-weight:900}',
      '.px-acts{display:flex;gap:8px;margin-top:16px}.px-acts .px-btn{flex:1;height:48px;font-size:14px;border-radius:14px}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ===================================================== *
   *  학생: 리워드 탭 — 등대매점 입구 + 진행 카드
   * ===================================================== */
  var ST = { me: null, shop: null, cat: '전체', q: '', open: false };
  function studentRewardPaint() {
    var host = document.getElementById('points-summary'); if (!host || role() !== 'student') return;
    var box = document.getElementById('px-stu'); if (!box) { box = document.createElement('div'); box.id = 'px-stu'; box.className = 'px'; host.parentNode.insertBefore(box, host); }
    var w = ST.shop && ST.shop.wallet, m = ST.me;
    var h = '<div class="px-gate px-stars" role="button" tabindex="0" data-px="openShop" aria-label="등대매점 열기"><div class="glow"></div><img class="lh" src="' + LOGO + '" alt="">'
      + '<div class="k">' + SVG(IC.star, 13) + 'LIGHTHOUSE SHOP</div><h3>등대매점</h3><p>모은 상점으로 간식·문구·상품권을 바꿔요</p>'
      + '<div class="w"><div><span style="font-size:11.5px;color:#E9CC92;font-weight:800">쓸 수 있는 상점</span><br><b class="px-n">' + (w ? w.usable : '–') + '<small>점</small></b></div><span class="px-btn gd sm" style="height:36px">매점 열기</span></div></div>';
    if (w && w.locked) h += '<div class="px-warn">' + SVG(IC.lock, 18) + '<div><b>교환이 잠겨 있어요</b><br>순벌점이 ' + w.net + '점이라 ' + w.lockNet + '점 아래로 내려가야 다시 열려요. 상점으로 벌점을 상쇄하면 순벌점이 줄어요.</div></div>';
    if (m) {
      var cells = [];
      cells.push('<div class="px-st"><div class="t">' + SVG(IC.flame, 13) + '플래너 연속</div><div class="v px-n">' + (m.streak || 0) + '<small style="font-size:12px">일</small></div><div class="s">' + nextStreak(m.streak || 0) + '</div></div>');
      if (m.challenge) {
        var p = m.challenge.progress || { n: 0, goal: 1 }, pc = Math.min(100, Math.round((p.n || 0) / Math.max(1, p.goal || 1) * 100));
        cells.push('<div class="px-st"><div class="t">' + SVG(IC.star, 13) + '이달의 챌린지</div><div class="v" style="font-size:15px">' + esc(m.challenge.label) + '</div><div class="s">' + esc(m.challenge.desc) + ' · ' + esc(p.text || '') + '</div><div class="px-bar"><i style="width:' + pc + '%"></i></div></div>');
      } else cells.push('<div class="px-st"><div class="t">' + SVG(IC.star, 13) + '이달의 챌린지</div><div class="v" style="font-size:14px;color:var(--ink3)">준비 중</div><div class="s">매달 1일에 새 주제가 열려요</div></div>');
      var lv = m.level || 0;
      cells.push('<div class="px-st"><div class="t">' + SVG(IC.bell, 13) + '순벌점</div><div class="v px-n" style="color:' + (lv ? 'var(--red)' : 'var(--ink)') + '">' + (m.net || 0) + '<small style="font-size:12px">점</small></div><div class="s">' + (m.steps ? (m.net >= m.steps[0] ? '매점 잠금 중' : m.steps[0] + '점부터 매점 잠금') : '') + '</div></div>');
      h += '<div class="px-stat">' + cells.join('') + '</div>';
      if (m.lucky) h += '<div class="px-warn" style="background:#F6F1E4;border-color:#EADFC4;color:#5E4813">' + SVG(IC.clover, 18) + '<div>이번 달 행운의 날은 <b>' + md(m.lucky) + '</b>이었어요. 그날 오전 11시 전에 플래너를 낸 친구는 상점 +2!</div></div>';
      if (m.offset && m.offset.ratio > 1) h += '<div style="font-size:11.5px;color:var(--ink3);margin:-4px 2px 12px;line-height:1.5">상쇄는 벌점 1점에 상점 ' + m.offset.ratio + '점 · 이번 달 벌점 ' + m.offset.cap + '점까지 (' + m.offset.used + '점 사용)</div>';
    }
    box.innerHTML = h;
  }
  function nextStreak(n) { var t = [7, 30, 100]; for (var i = 0; i < t.length; i++) if (n < t[i]) return t[i] + '일까지 ' + (t[i] - n) + '일'; return '100일마다 상점 +50'; }
  function loadStudent() {
    return Promise.all([pts('me').catch(function () { return null; }), shop('home').catch(function () { return null; })]).then(function (r) { ST.me = r[0]; ST.shop = r[1]; studentRewardPaint(); if (ST.open) drawShop(); });
  }

  /* ---------- 등대매점 화면 (학생) ---------- */
  function openShop() { ST.open = true; drawShop(); if (window.pushHistory) try { window.pushHistory(function () { closeShop(); }); } catch (e) { } loadStudent(); }
  function closeShop() { ST.open = false; var o = document.getElementById('px-shop'); if (o) o.remove(); }
  function drawShop() {
    var o = document.getElementById('px-shop'); var keepTop = o ? o.querySelector('.sc').scrollTop : 0;
    if (!o) { o = document.createElement('div'); o.id = 'px-shop'; o.className = 'px'; document.body.appendChild(o); }
    var S = ST.shop || { items: [], cats: [], wallet: null, orders: [], wish: [] }, w = S.wallet || { usable: 0, plus: 0, reserved: 0 };
    var cats = ['전체', '찜'].concat(S.cats || []);
    var q = ST.q.trim().toLowerCase();
    var list = (S.items || []).filter(function (it) { return (ST.cat === '전체' || (ST.cat === '찜' ? (S.wish || []).indexOf(it.id) >= 0 : it.cat === ST.cat)) && (!q || (it.name + ' ' + it.desc).toLowerCase().indexOf(q) >= 0); });
    var h = '<div class="sc"><div class="px-sky px-stars"><div class="top"><button type="button" data-px="closeShop" aria-label="닫기">' + SVG(IC.back, 20) + '</button><span class="ttl">LIGHTHOUSE SHOP</span><span style="width:40px"></span></div>'
      + '<div class="hero"><div class="tx"><h2>등대매점</h2><div class="sub">꾸준히 모은 상점이 불빛이 되는 곳</div></div><div class="lhw"><div class="beam"></div><img src="' + LOGO + '" alt="멘토즈 등대"></div></div>'
      + '<div class="px-wal"><div><span>쓸 수 있는 상점</span><b class="px-n">' + w.usable + '점</b></div><div><span>신청 중</span><b class="px-n">' + (w.reserved || 0) + '점</b></div></div><div class="sea"></div></div>';
    if (w.locked) h += '<div class="px-lockb">' + SVG(IC.lock, 18) + '<div><b>지금은 교환이 잠겨 있어요</b><br>순벌점 ' + w.net + '점 · ' + w.lockNet + '점 아래로 내려가면 다시 열려요.</div></div>';
    if (S.cfg && S.cfg.open === false) h += '<div class="px-lockb">' + SVG(IC.lock, 18) + '<div><b>등대매점이 잠시 문을 닫았어요</b><br>다시 열면 알려 드릴게요.</div></div>';
    h += '<div class="px-sticky"><label class="px-srch">' + SVG(IC.search, 18) + '<input id="px-q" type="search" placeholder="상품 검색" value="' + esc(ST.q) + '" aria-label="상품 검색"></label>'
      + '<div class="px-cats" role="tablist">' + cats.map(function (c) { return '<button type="button" role="tab" class="' + (ST.cat === c ? 'on' : '') + '" data-pxcat="' + esc(c) + '">' + (c === '찜' ? '♥ 찜' : esc(c)) + '</button>'; }).join('') + '</div></div>';
    if (!ST.shop) h += '<div class="px-empty">불러오는 중…</div>';
    else if (!(S.items || []).length) h += '<div class="px-empty" style="padding:44px 20px">' + SVG(IC.box, 34, 1.6) + '<br><b style="color:var(--ink2);font-size:14px">상품을 준비하고 있어요</b><br>상점은 그대로 모아 두세요. 상품이 들어오면 여기에서 바꿀 수 있어요.</div>';
    else if (!list.length) h += '<div class="px-empty">' + (ST.cat === '찜' ? '찜한 상품이 없어요. 상품의 ♥를 눌러 목표로 정해 보세요.' : '찾는 상품이 없어요.') + '</div>';
    else h += '<div class="px-items">' + list.map(function (it) {
      var wished = (S.wish || []).indexOf(it.id) >= 0, out = it.stock === 0;
      var pc = Math.min(100, Math.round(w.usable / it.price * 100));
      return '<div class="px-it"><button type="button" class="wish' + (wished ? ' on' : '') + '" data-pxwish="' + it.id + '" aria-label="' + (wished ? '찜 해제' : '찜하기') + '">' + SVG(IC.heart, 16) + '</button>'
        + '<div class="ph">' + SVG(IC.box, 30, 1.5) + '</div><div class="cat">' + esc(it.cat) + '</div><div class="nm">' + esc(it.name) + '</div><div class="ds">' + esc(it.desc || (it.stock != null ? '남은 수량 ' + it.stock + '개' : '')) + '</div>'
        + (wished && w.usable < it.price ? '<div class="goal"><small>목표까지 ' + (it.price - w.usable) + '점</small><div class="px-bar"><i style="width:' + pc + '%"></i></div></div>' : '')
        + '<div class="pr"><b class="px-n">' + it.price + '<small>점</small></b><button type="button" class="px-btn sm ' + (w.usable >= it.price && !w.locked ? 'bg' : '') + '" data-pxbuy="' + it.id + '"' + (out || w.locked || (S.cfg && S.cfg.open === false) ? ' disabled' : '') + '>' + (out ? '품절' : '신청') + '</button></div>'
        + (out ? '<div class="so">품절</div>' : '') + '</div>';
    }).join('') + '</div>';
    var ords = (S.orders || []);
    h += '<div class="px-sec"><h4>내 교환 신청<small style="font-size:11.5px;color:var(--ink3);font-weight:700">' + ords.filter(function (x) { return x.status === 'requested'; }).length + '건 처리 중</small></h4>'
      + (ords.length ? ords.slice(0, 20).map(function (x) {
        var st = { requested: ['k', '승인 대기'], approved: ['g', '승인 · 받으러 오세요'], delivered: ['p', '받음'], rejected: ['m', '반려'], cancelled: ['k', '취소'] }[x.status] || ['k', x.status];
        return '<div class="px-ord"><div class="t"><b>' + esc(x.itemName) + (x.qty > 1 ? ' × ' + x.qty : '') + '</b><small>' + new Date(x.createdAt).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) + ' · ' + x.total + '점' + (x.rejectReason ? ' · ' + esc(x.rejectReason) : '') + '</small></div><span class="px-pill ' + st[0] + '">' + st[1] + '</span>'
          + (x.status === 'requested' ? '<button type="button" class="px-btn sm" data-pxcancel="' + x.id + '">취소</button>' : '') + '</div>';
      }).join('') : '<div class="px-empty" style="padding:14px">아직 신청한 상품이 없어요</div>') + '</div><div style="height:calc(30px + env(safe-area-inset-bottom))"></div></div>';
    o.innerHTML = h;
    o.querySelector('.sc').scrollTop = keepTop;
    var qi = document.getElementById('px-q');
    if (qi) qi.addEventListener('input', function () { if (qi._c) return; ST.q = qi.value; var pos = qi.selectionStart; drawShop(); var n = document.getElementById('px-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { } } });
    if (qi) { qi.addEventListener('compositionstart', function () { qi._c = true; }); qi.addEventListener('compositionend', function () { qi._c = false; ST.q = qi.value; var pos = qi.selectionStart; drawShop(); var n = document.getElementById('px-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { } } }); }
  }
  function buySheet(id) {
    var S = ST.shop, it = (S.items || []).filter(function (x) { return x.id === id; })[0]; if (!it) return;
    var w = S.wallet, qty = 1;
    var el = document.createElement('div'); el.className = 'px-sheet px'; el.id = 'px-buy';
    function draw() {
      var tot = it.price * qty, after = w.usable - tot, max = Math.max(1, Math.min(10, it.stock == null ? 10 : it.stock));
      el.innerHTML = '<div class="bx" role="dialog" aria-modal="true" aria-label="교환 신청"><h3>' + esc(it.name) + '</h3><p>신청하면 선생님이 확인하고 승인해요. 승인될 때 상점이 빠지고, 승인 전에는 언제든 취소할 수 있어요.</p>'
        + '<div class="px-qty"><button type="button" data-q="-1" aria-label="수량 줄이기"' + (qty <= 1 ? ' disabled' : '') + '>−</button><b class="px-n">' + qty + '개</b><button type="button" data-q="1" aria-label="수량 늘리기"' + (qty >= max ? ' disabled' : '') + '>+</button></div>'
        + '<div class="px-sum"><span>필요한 상점</span><b class="px-n">' + tot + '점</b></div><div class="px-sum"><span>신청 후 남는 상점</span><b class="px-n" style="color:' + (after < 0 ? 'var(--red)' : 'var(--ink)') + '">' + after + '점</b></div>'
        + (after < 0 ? '<div style="font-size:12px;color:var(--red);margin-top:6px;font-weight:700">상점이 ' + (-after) + '점 모자라요</div>' : '')
        + '<div class="px-acts"><button type="button" class="px-btn" data-b="x">닫기</button><button type="button" class="px-btn bg" data-b="ok"' + (after < 0 ? ' disabled' : '') + '>교환 신청</button></div></div>';
    }
    draw(); document.body.appendChild(el);
    el.addEventListener('click', function (e) {
      if (e.target === el) { el.remove(); return; }
      var q = e.target.closest('[data-q]'); if (q) { qty = Math.max(1, Math.min(10, qty + (+q.getAttribute('data-q')))); draw(); return; }
      var b = e.target.closest('[data-b]'); if (!b) return;
      if (b.getAttribute('data-b') === 'x') { el.remove(); return; }
      b.disabled = true; b.textContent = '신청 중…';
      shop('request', { itemId: it.id, qty: qty }).then(function () { el.remove(); toast('신청했어요. 선생님이 승인하면 알려 드릴게요'); return loadStudent(); }).catch(function (er) { b.disabled = false; b.textContent = '교환 신청'; toast(er.message); });
    });
  }
  function toggleWish(id) {
    var S = ST.shop; if (!S) return; var ids = (S.wish || []).slice(), i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1); else { if (ids.length >= 30) { toast('찜은 30개까지예요'); return; } ids.push(id); }
    S.wish = ids; drawShop();
    var me = F().me(); F().setDoc(F().doc(F().db, 'shopWish', me.uid), { ids: ids, at: Date.now() }).catch(function () { toast('찜 저장에 실패했어요'); });
  }

  /* ===================================================== *
   *  선생님: 상벌점 부여 카드에 사유 버튼
   * ===================================================== */
  var TI = null, CFG = null;
  function loadCfg() { if (CFG) return Promise.resolve(CFG); return pts('config').then(function (j) { CFG = j; TI = j.teacherItems; window.__ptStart = j.cfg.startDate; return j; }); }
  function chipsPaint() {
    var inp = document.getElementById('reward-reason-input'); if (!inp || document.getElementById('px-chips')) return;
    loadCfg().then(function () {
      if (document.getElementById('px-chips') || !document.getElementById('reward-reason-input')) return;
      var w = document.createElement('div'); w.id = 'px-chips'; w.className = 'px';
      var minus = TI.filter(function (t) { return t.type === 'minus'; }), plus = TI.filter(function (t) { return t.type === 'plus'; });
      var chip = function (t) { return '<button type="button" class="px-chip ' + (t.type === 'plus' ? 'p' : 'm') + '" data-pxti="' + t.k + '">' + esc(t.label) + '<i class="px-n">' + (t.type === 'plus' ? '+' : '−') + t.pts + '</i></button>'; };
      w.innerHTML = '<div class="px-chiph">사유 버튼 — 누르면 사유·점수가 채워져요 (벌점은 같은 달 3번째부터 두 배)</div><div class="px-chips">' + minus.map(chip).join('') + '</div><div class="px-chips">' + plus.map(chip).join('') + '</div>';
      var sel = document.getElementById('reward-type-select'); sel.parentNode.insertBefore(w, sel);
    }).catch(function () { });
  }
  var curTI = null;
  function pickTI(k) {
    var t = (TI || []).filter(function (x) { return x.k === k; })[0]; if (!t) return;
    curTI = t;
    document.getElementById('reward-type-select').value = t.type;
    document.getElementById('reward-reason-input').value = t.label;
    document.getElementById('reward-points-input').value = t.pts;
    document.querySelectorAll('#px-chips .px-chip').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-pxti') === k); });
  }
  function hookGive() {
    if (!window.givePoints || window.givePoints._px) return;
    var orig = window.givePoints;
    var busy = false;
    window.givePoints = function () {
      var reason = (document.getElementById('reward-reason-input') || {}).value || '', type = (document.getElementById('reward-type-select') || {}).value;
      var t = curTI && curTI.label === reason.trim() && curTI.type === type ? curTI : null;
      if (!t || !t.w || type !== 'minus') return orig.apply(this, arguments);
      if (busy) return; busy = true;
      var f = F(), uids = Array.from(document.querySelectorAll('.reward-student-cb:checked')).map(function (cb) { return cb.value; });
      var base = parseInt(document.getElementById('reward-points-input').value, 10) || t.pts;
      if (!uids.length) { busy = false; alert('학생을 1명 이상 선택해 주세요.'); return; }
      var month = kstToday().slice(0, 7), me = f.me();
      (window._gradUids ? window._gradUids() : Promise.resolve({})).then(function (g) {
        uids = uids.filter(function (u) { return !g[u]; });
        return Promise.all(uids.map(function (u) {
          return f.getDocs(f.query(f.collection(f.db, 'points'), f.where('studentUid', '==', u))).then(function (s) {
            var n = s.docs.filter(function (d) { var x = d.data(), c = x.createdAt && x.createdAt.toMillis ? x.createdAt.toMillis() : 0; return x.type === 'minus' && String(x.reason || '').indexOf(t.label) === 0 && c && new Date(c + 9 * 3600000).toISOString().slice(0, 7) === month; }).length;
            var dbl = n >= 2, p = dbl ? base * 2 : base;
            return f.addDoc(f.collection(f.db, 'points'), { branch: me.branch, studentUid: u, type: 'minus', reason: t.label + (dbl ? ' (이번 달 ' + (n + 1) + '번째 · 2배)' : ''), points: p, item: t.k, givenBy: me.uid, givenByName: (me.profile && me.profile.name) || '', createdAt: f.serverTimestamp() }).then(function () { return dbl; });
          });
        }));
      }).then(function (r) {
        var d = (r || []).filter(Boolean).length;
        alert(r.length + '명에게 벌점을 부여했어요.' + (d ? '\n이번 달 3번째 이상이라 두 배로 매긴 학생: ' + d + '명' : ''));
        if (window.renderTeacher) window.renderTeacher(3);
      }).catch(function (e) { alert('부여 실패: ' + e.message); }).then(function () { busy = false; });
    };
    window.givePoints._px = true;
  }

  /* ===================================================== *
   *  선생님 탭 23: 등대매점 관리
   * ===================================================== */
  var SH = { view: 'req', data: null, home: null, edit: null };
  function shopTab() {
    var c = document.getElementById('teacher-content'); if (!c) return;
    var box = document.getElementById('px-shopt'); if (!box) { box = document.createElement('div'); box.id = 'px-shopt'; box.className = 'px'; c.appendChild(box); }
    var D = SH.data, H = SH.home;
    var nReq = D ? D.list.filter(function (o) { return o.status === 'requested'; }).length : 0, nApp = D ? D.list.filter(function (o) { return o.status === 'approved'; }).length : 0;
    var views = [['req', '신청 ' + nReq], ['app', '지급 대기 ' + nApp], ['log', '기록'], ['items', '상품']];
    if (D && D.canManage) views.push(['cfg', '설정']);
    var h = '<div class="px-h" style="margin:4px 0 14px"><div><b style="font-size:19px">등대매점</b><br><small>학생이 신청 → 선생님 승인(상점 차감) → 물건을 주면 지급 완료</small></div><div class="px-seg">' + views.map(function (v) { return '<button type="button" class="' + (SH.view === v[0] ? 'on' : '') + '" data-pxsv="' + v[0] + '">' + v[1] + '</button>'; }).join('') + '</div></div>';
    if (!D) h += '<div class="px-card"><div class="px-empty">불러오는 중…</div></div>';
    else if (SH.view === 'req' || SH.view === 'app' || SH.view === 'log') h += orderTable(D, SH.view);
    else if (SH.view === 'items') h += itemsView();
    else if (SH.view === 'cfg') h += shopCfgView(D);
    box.innerHTML = h;
  }
  function orderTable(D, v) {
    var L = D.list.filter(function (o) { return v === 'req' ? o.status === 'requested' : v === 'app' ? o.status === 'approved' : true; });
    if (!L.length) return '<div class="px-card"><div class="px-empty">' + (v === 'req' ? '처리할 신청이 없어요' : v === 'app' ? '지급을 기다리는 상품이 없어요' : '아직 기록이 없어요') + '</div></div>';
    var stName = { requested: ['k', '승인 대기'], approved: ['g', '지급 대기'], delivered: ['p', '지급 완료'], rejected: ['m', '반려'], cancelled: ['k', '학생 취소'] };
    return '<div class="px-card" style="padding:8px 14px"><table class="px-tbl"><thead><tr><th>신청</th><th>학생</th><th>상품</th><th class="r">상점</th>' + (v === 'req' ? '<th class="r">학생 잔액</th>' : '') + '<th>상태</th><th class="r"></th></tr></thead><tbody>'
      + L.map(function (o) {
        var b = D.bal[o.studentUid], st = stName[o.status] || ['k', o.status];
        var act = o.status === 'requested' ? '<button type="button" class="px-btn sm bg" data-pxapprove="' + o.id + '">승인</button> <button type="button" class="px-btn sm rd" data-pxreject="' + o.id + '">반려</button>'
          : o.status === 'approved' ? '<button type="button" class="px-btn sm dk" data-pxdeliver="' + o.id + '">지급 완료</button> <button type="button" class="px-btn sm" data-pxundo="' + o.id + '">승인 취소</button>' : '';
        var warn = b && (b.plus < o.total ? '<br><span style="color:var(--red);font-size:11px;font-weight:700">상점 부족</span>' : b.net >= D.cfg.lockNet ? '<br><span style="color:var(--red);font-size:11px;font-weight:700">순벌점 잠금</span>' : '');
        return '<tr><td style="white-space:nowrap">' + new Date(o.createdAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + '</td><td><b>' + esc(o.studentName) + '</b></td><td>' + esc(o.itemName) + (o.qty > 1 ? ' × ' + o.qty : '') + (o.rejectReason ? '<br><small style="color:var(--ink3)">' + esc(o.rejectReason) + '</small>' : '') + '</td><td class="r px-n"><b>' + o.total + '</b></td>'
          + (v === 'req' ? '<td class="r px-n">' + (b ? b.plus : '–') + warn + '</td>' : '') + '<td><span class="px-pill ' + st[0] + '">' + st[1] + '</span>' + (o.decidedByName ? '<br><small style="color:var(--ink3)">' + esc(o.decidedByName) + '</small>' : '') + '</td><td class="r" style="white-space:nowrap">' + act + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function itemsView() {
    var H = SH.home; if (!H) return '<div class="px-card"><div class="px-empty">불러오는 중…</div></div>';
    var can = H.canManage, E = SH.edit;
    var h = '';
    if (can) {
      var x = E || { name: '', desc: '', cat: H.cats[0], price: '', stock: '', on: true, order: 0 };
      h += '<div class="px-card"><div class="px-h"><b>' + (E && E.id ? '상품 고치기' : '상품 추가') + '</b>' + (E ? '<button type="button" class="px-btn sm" data-pxedit="">새로 추가</button>' : '') + '</div>'
        + '<div class="px-kv" style="grid-template-columns:auto 1fr auto 1fr"><span>이름</span><input class="px-in" id="pxi-name" maxlength="40" value="' + esc(x.name) + '" placeholder="예: 편의점 음료"><span>분류</span><select class="px-in" id="pxi-cat">' + H.cats.map(function (c) { return '<option' + (c === x.cat ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>'
        + '<span>가격(상점)</span><input class="px-in" id="pxi-price" type="number" min="1" value="' + esc(x.price) + '" placeholder="예: 60"><span>수량</span><input class="px-in" id="pxi-stock" type="number" min="0" value="' + (x.stock == null ? '' : x.stock) + '" placeholder="비우면 무제한">'
        + '<span>설명</span><input class="px-in" id="pxi-desc" maxlength="120" value="' + esc(x.desc) + '" placeholder="한 줄 설명 (선택)" style="grid-column:2/5"><span>순서</span><input class="px-in" id="pxi-order" type="number" value="' + (x.order || 0) + '"><span>판매</span><button type="button" class="px-sw ' + (x.on !== false ? 'on' : '') + '" id="pxi-on" aria-label="판매 켜기/끄기"></button></div>'
        + '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">' + (E && E.id ? '<button type="button" class="px-btn sm rd" data-pxdel="' + E.id + '">상품 삭제</button>' : '') + '<button type="button" class="px-btn bg" data-px="saveItem">' + (E && E.id ? '고친 내용 저장' : '상품 추가') + '</button></div></div>';
    } else h += '<div class="px-card" style="font-size:12.5px;color:var(--ink3)">상품·가격은 마스터와 허가된 선생님만 바꿀 수 있어요. 신청 처리는 모든 선생님이 할 수 있어요.</div>';
    h += '<div class="px-card" style="padding:8px 14px">' + (H.items.length ? '<table class="px-tbl"><thead><tr><th>분류</th><th>상품</th><th class="r">상점</th><th class="r">수량</th><th>판매</th><th></th></tr></thead><tbody>' + H.items.map(function (it) {
      return '<tr><td>' + esc(it.cat) + '</td><td><b>' + esc(it.name) + '</b>' + (it.desc ? '<br><small style="color:var(--ink3)">' + esc(it.desc) + '</small>' : '') + '</td><td class="r px-n">' + it.price + '</td><td class="r px-n">' + (it.stock == null ? '무제한' : it.stock) + '</td><td>' + (it.on ? '<span class="px-pill p">판매 중</span>' : '<span class="px-pill k">숨김</span>') + '</td><td class="r">' + (can ? '<button type="button" class="px-btn sm" data-pxedit="' + it.id + '">고치기</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table>' : '<div class="px-empty">아직 등록한 상품이 없어요' + (can ? ' — 위에서 추가해 주세요' : '') + '</div>') + '</div>';
    return h;
  }
  function shopCfgView(D) {
    var c = D.cfg;
    return '<div class="px-card"><div class="px-h"><b>등대매점 설정</b></div><div class="px-kv"><span>매점 열기</span><button type="button" class="px-sw ' + (c.open ? 'on' : '') + '" id="pxc-open" aria-label="매점 열기/닫기"></button>'
      + '<span>교환 잠금 순벌점</span><div><input class="px-in num" id="pxc-lock" type="number" min="1" value="' + c.lockNet + '"> 점 이상이면 신청 불가</div>'
      + '<span>학생 월 사용 한도</span><div><input class="px-in num" id="pxc-cap" type="number" min="0" value="' + c.monthCap + '"> 점 (0 = 제한 없음)</div></div>'
      + '<div style="display:flex;justify-content:flex-end;margin-top:14px"><button type="button" class="px-btn bg" data-px="saveShopCfg">설정 저장</button></div></div>'
      + (role() === 'master' ? '<div class="px-card"><div class="px-h"><b>상품·설정을 바꿀 수 있는 선생님</b><small>마스터는 항상 가능</small></div><div id="pxc-mgr"><div class="px-empty" style="padding:10px">불러오는 중…</div></div></div>' : '');
  }
  function loadShopTab() {
    return Promise.all([shop('orders'), shop('home')]).then(function (r) { SH.data = r[0]; SH.home = r[1]; if (window.__pxTab === TAB_SHOP) { shopTab(); if (SH.view === 'cfg') loadMgr(); } }).catch(function (e) { toast(e.message); });
  }
  function loadMgr() {
    var f = F(), me = f.me();
    f.getDocs(f.query(f.collection(f.db, 'users'), f.where('role', '==', 'teacher'))).then(function (s) {
      var el = document.getElementById('pxc-mgr'); if (!el) return;
      var L = s.docs.map(function (d) { return Object.assign({ uid: d.id }, d.data()); }).filter(function (u) { return (u.branch || '') === (me.branch || '') && u.suspended !== true; });
      el.innerHTML = L.length ? L.map(function (u) { return '<div class="px-row"><div class="lb">' + esc(u.name || '') + '</div><button type="button" class="px-sw ' + (u.shopAdmin ? 'on' : '') + '" data-pxmgr="' + u.uid + '" aria-label="' + esc(u.name || '') + ' 상품 관리 권한"></button></div>'; }).join('') : '<div class="px-empty" style="padding:10px">선생님 계정이 없어요</div>';
    });
  }

  /* ===================================================== *
   *  선생님 탭 24: 상벌점 설정 (마스터)
   * ===================================================== */
  var CF = { cfg: null, prev: null, prevBusy: false, alerts: null, date: null, job: 'daily', open: {} };
  var GROUPS = [
    ['순공', ['st_day', 'st_week', 'st_grow', 'st_month', 'st_top', 'st_total']],
    ['플래너', ['pl_morning', 'pl_streak']],
    ['Daily Finale', ['df_week', 'df_acc', 'df_fix', 'df_bg']],
    ['단어 Test', ['wd_first', 'wd_perfect', 'wd_week']],
    ['등불·시험', ['db_ontime', 'db_twin', 'ex_refl']],
    ['생활·코멘트', ['lf_clean', 'lf_noabs', 'lf_month', 'cm_reply']],
    ['이벤트', ['ev_chal', 'ev_team', 'ev_lucky']],
    ['자동 벌점', ['pl_miss', 'pl_few', 'df_miss', 'wd_miss', 'wd_retry', 'db_late', 'ex_miss', 'cm_unread', 'st_low']]
  ];
  var UNIT = { st_day: '시간', st_week: '시간', st_grow: '시간 증가', st_month: '시간', st_total: '시간', pl_morning: '일', pl_streak: '일', df_acc: '%', pl_few: '개 미만', cm_unread: '일째', st_low: '시간 미만' };
  var THLABEL = { st_top: ['1위', '2~5위'] };
  function cfgTab() {
    var c = document.getElementById('teacher-content'); if (!c) return;
    var box = document.getElementById('px-cfg'); if (!box) { box = document.createElement('div'); box.id = 'px-cfg'; box.className = 'px'; c.appendChild(box); }
    if (!CF.cfg) { box.innerHTML = '<div class="px-card"><div class="px-empty">불러오는 중…</div></div>'; return; }
    var K = CF.cfg.cfg, L = CF.cfg.labels, today = kstToday();
    var started = today >= K.startDate;
    var h = '<div class="px-h" style="margin:4px 0 14px"><div><b style="font-size:19px">상벌점 설정</b><br><small>' + (started ? '새 규정 적용 중 · ' + K.startDate + '부터' : '새 규정은 ' + K.startDate + '부터 적용돼요 (그 전엔 지금 규정 그대로)') + '</small></div><div style="display:flex;gap:8px"><button type="button" class="px-btn" data-px="rulesText">규정 글 만들기</button><button type="button" class="px-btn bg" data-px="saveCfg">설정 저장</button></div></div>';
    // 알림
    if (CF.alerts && CF.alerts.length) h += '<div class="px-card"><div class="px-h"><b>순벌점 단계 알림</b><small>처리하면 목록에서 빠져요</small></div>' + CF.alerts.map(function (a) { return '<div class="px-row"><div class="lb">' + esc(a.studentName) + ' · 순벌점 ' + a.net + '점<small>' + esc(a.action) + '</small></div><button type="button" class="px-btn sm" data-pxalert="' + a.id + '">처리함</button></div>'; }).join('') + '</div>';
    // 기본
    h += '<div class="px-grid2"><div class="px-card"><div class="px-h"><b>기본</b></div><div class="px-kv">'
      + '<span>시작일</span><input class="px-in" id="pxk-start" type="date" value="' + K.startDate + '">'
      + '<span>상쇄 비율</span><div>벌점 1점 = 상점 <input class="px-in num" id="pxk-ratio" type="number" min="1" max="10" value="' + K.offsetRatio + '"> 점</div>'
      + '<span>상쇄 월 한도</span><div>벌점 <input class="px-in num" id="pxk-ocap" type="number" min="0" value="' + K.offsetMonthCap + '"> 점까지</div>'
      + '<span>자동 벌점 하루 최대</span><div><input class="px-in num" id="pxk-dcap" type="number" min="0" value="' + K.autoDailyCap + '"> 점</div>'
      + '<span>일요일 벌점 쉬기</span><button type="button" class="px-sw ' + (K.restSunday ? 'on' : '') + '" id="pxk-sun" aria-label="일요일 벌점 쉬기"></button>'
      + '<span>휴무일</span><input class="px-in" id="pxk-hol" value="' + esc((K.holidays || []).join(', ')) + '" placeholder="2027-01-28, 2027-01-29">'
      + '</div></div><div class="px-card"><div class="px-h"><b>순벌점 단계 · 이벤트</b></div><div class="px-kv">'
      + '<span>단계 기준(점)</span><div class="px-tiers" style="justify-content:flex-start">' + K.steps.map(function (v, i) { return '<input class="px-in num" data-pxstep="' + i + '" type="number" min="1" value="' + v + '">'; }).join('') + '</div>'
      + '<span style="align-self:start">단계별 조치</span><div style="font-size:12px;color:var(--ink2);line-height:1.6">' + ['매점 잠금 + 학생 경고', '담당 선생님 면담 알림', '학부모 알림', '학부모 면담 요청', '강제 퇴실 검토(원장 결정)'].map(function (t, i) { return '<b class="px-n">' + K.steps[i] + '</b> ' + t; }).join('<br>') + '</div>'
      + '<span>지점 공동 목표</span><div>주간 지점 합계 <input class="px-in num" id="pxk-team" type="number" min="0" value="' + K.teamGoalHours + '" style="width:76px"> 시간 (0 = 끔)</div>'
      + '<span>행운의 날</span><button type="button" class="px-sw ' + (K.luckyDay ? 'on' : '') + '" id="pxk-lucky" aria-label="행운의 날"></button>'
      + '</div></div></div>';
    // 챌린지
    var months = [today.slice(0, 7), addMonth(today.slice(0, 7), 1), addMonth(today.slice(0, 7), 2)];
    h += '<div class="px-card"><div class="px-h"><b>이달의 챌린지</b><small>달성하면 월말에 상점 +' + K.items.ev_chal.pts + ' (서버가 기록으로 판정)</small></div>'
      + months.map(function (m) {
        var ch = (K.challenges || {})[m] || {};
        return '<div class="px-row"><div class="lb" style="flex:none;width:72px">' + (+m.slice(5, 7)) + '월</div><select class="px-in" data-pxch="' + m + '" style="flex:1;max-width:220px"><option value="">없음</option>' + CF.cfg.challenges.map(function (c) { return '<option value="' + c.k + '"' + (ch.type === c.k ? ' selected' : '') + '>' + c.label + '</option>'; }).join('') + '</select>'
          + '<div class="px-tiers" data-pxchp="' + m + '">' + chParams(ch) + '</div></div>';
      }).join('') + '</div>';
    // 항목
    GROUPS.forEach(function (g) {
      h += '<div class="px-card"><div class="px-h"><b>' + g[0] + '</b>' + (g[0] === '자동 벌점' ? '<small>일요일·휴무일·승인된 결석일은 매기지 않아요</small>' : '') + '</div>' + g[1].map(function (k) { return itemRow(k, K.items[k], L[k]); }).join('') + '</div>';
    });
    // 미리보기
    h += '<div class="px-card" id="px-prev"><div class="px-h"><b>자동 판정 미리보기</b><small>기록하지 않고, 그날 기록으로 누가 무엇을 받는지만 보여 줘요</small></div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input class="px-in" type="date" id="pxp-date" value="' + (CF.date || addDays(today, -1)) + '" max="' + today + '"><div class="px-seg"><button type="button" class="' + (CF.job === 'daily' ? 'on' : '') + '" data-pxjob="daily">하루 판정(새벽)</button><button type="button" class="' + (CF.job === 'planner' ? 'on' : '') + '" data-pxjob="planner">플래너(15시)</button></div>'
      + '<button type="button" class="px-btn dk" data-px="preview"' + (CF.prevBusy ? ' disabled' : '') + '>' + SVG(IC.eye, 15) + (CF.prevBusy ? '계산 중…' : '미리보기') + '</button>'
      + (started ? '<button type="button" class="px-btn" data-px="runNow">이 날짜 지금 기록</button>' : '') + '</div>'
      + '<div style="font-size:11.5px;color:var(--ink3);margin-top:8px;line-height:1.5">일요일을 고르면 그 주 판정, 말일을 고르면 그 달 판정까지 함께 보여 줘요.' + (started ? '' : ' 시작일 전 날짜도 새 규정을 적용했다고 가정해서 계산해요.') + '</div>'
      + prevHtml() + '</div>';
    box.innerHTML = h;
  }
  function addMonth(m, k) { var y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + k; y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12; return y + '-' + (mo < 9 ? '0' : '') + (mo + 1); }
  function chParams(ch) {
    if (!ch || !ch.type) return '';
    var d = (CF.cfg.challenges.filter(function (c) { return c.k === ch.type; })[0] || {}).def || {};
    var v = function (k) { return ch[k] != null ? ch[k] : d[k]; };
    var out = [];
    if ('h' in d) out.push('<span class="px-tier">하루 <input class="px-in num" data-pxcp="h" type="number" min="1" max="18" value="' + v('h') + '">시간</span>');
    if ('hh' in d) out.push('<span class="px-tier">오전 <input class="px-in num" data-pxcp="hh" type="number" min="5" max="12" value="' + v('hh') + '">시 전</span>');
    if ('n' in d) out.push('<span class="px-tier"><input class="px-in num" data-pxcp="n" type="number" min="1" max="31" value="' + v('n') + '">일</span>');
    return out.join('');
  }
  function itemRow(k, it, label) {
    var tiers = '';
    if (Array.isArray(it.th)) tiers = it.th.map(function (t, i) { return '<span class="px-tier"><input class="px-in num" data-pxth="' + k + '" data-i="' + i + '" type="number" value="' + t + '">' + (UNIT[k] || '') + ' → <input class="px-in num" data-pxpt="' + k + '" data-i="' + i + '" type="number" value="' + it.pts[i] + '">점</span>'; }).join('');
    else if (Array.isArray(it.pts)) tiers = it.pts.map(function (p, i) { return '<span class="px-tier">' + ((THLABEL[k] || [])[i] || '') + ' <input class="px-in num" data-pxpt="' + k + '" data-i="' + i + '" type="number" value="' + p + '">점</span>'; }).join('');
    else {
      tiers = (it.th != null ? '<span class="px-tier">기준 <input class="px-in num" data-pxth="' + k + '" type="number" value="' + it.th + '">' + (UNIT[k] || '') + '</span>' : '')
        + (it.min != null ? '<span class="px-tier">이번 주 <input class="px-in num" data-pxmin="' + k + '" type="number" value="' + it.min + '">시간 이상일 때</span>' : '')
        + (it.before != null ? '<span class="px-tier">오전 <input class="px-in num" data-pxbefore="' + k + '" type="number" value="' + it.before + '">시 전</span>' : '')
        + '<span class="px-tier">' + (k.indexOf('miss') >= 0 || ['pl_few', 'wd_retry', 'db_late', 'cm_unread', 'st_low'].indexOf(k) >= 0 ? '벌점' : '상점') + ' <input class="px-in num" data-pxpt="' + k + '" type="number" value="' + it.pts + '">점</span>';
    }
    return '<div class="px-row"><button type="button" class="px-sw ' + (it.on !== false ? 'on' : '') + '" data-pxon="' + k + '" aria-label="' + esc(label) + ' 켜기/끄기"></button><div class="lb">' + esc(label) + '</div><div class="px-tiers">' + tiers + '</div></div>';
  }
  function readCfg() {
    var K = JSON.parse(JSON.stringify(CF.cfg.cfg));
    var val = function (id) { var e = document.getElementById(id); return e ? e.value : null; };
    K.startDate = val('pxk-start') || K.startDate;
    K.offsetRatio = +val('pxk-ratio'); K.offsetMonthCap = +val('pxk-ocap'); K.autoDailyCap = +val('pxk-dcap'); K.teamGoalHours = +val('pxk-team');
    K.restSunday = document.getElementById('pxk-sun').classList.contains('on'); K.luckyDay = document.getElementById('pxk-lucky').classList.contains('on');
    K.holidays = (val('pxk-hol') || '').split(/[\s,]+/).filter(function (d) { return /^\d{4}-\d\d-\d\d$/.test(d); });
    K.steps = Array.from(document.querySelectorAll('[data-pxstep]')).map(function (e) { return +e.value; });
    document.querySelectorAll('[data-pxon]').forEach(function (e) { K.items[e.getAttribute('data-pxon')].on = e.classList.contains('on'); });
    document.querySelectorAll('[data-pxpt]').forEach(function (e) { var k = e.getAttribute('data-pxpt'), i = e.getAttribute('data-i'); if (i != null) K.items[k].pts[+i] = +e.value; else K.items[k].pts = +e.value; });
    document.querySelectorAll('[data-pxth]').forEach(function (e) { var k = e.getAttribute('data-pxth'), i = e.getAttribute('data-i'); if (i != null) K.items[k].th[+i] = +e.value; else K.items[k].th = +e.value; });
    document.querySelectorAll('[data-pxmin]').forEach(function (e) { K.items[e.getAttribute('data-pxmin')].min = +e.value; });
    document.querySelectorAll('[data-pxbefore]').forEach(function (e) { K.items[e.getAttribute('data-pxbefore')].before = +e.value; });
    var ch = {};
    Object.keys(K.challenges || {}).forEach(function (m) { if (m < kstToday().slice(0, 7)) ch[m] = K.challenges[m]; });
    document.querySelectorAll('[data-pxch]').forEach(function (s) {
      var m = s.getAttribute('data-pxch'); if (!s.value) return; var o = { type: s.value };
      document.querySelectorAll('[data-pxchp="' + m + '"] [data-pxcp]').forEach(function (e) { o[e.getAttribute('data-pxcp')] = +e.value; });
      ch[m] = o;
    });
    K.challenges = ch;
    return K;
  }
  function prevHtml() {
    var P = CF.prev; if (!P) return '';
    if (P.err) return '<div class="px-warn" style="margin-top:12px">' + esc(P.err) + '</div>';
    if (P.skipped) return '<div class="px-empty">' + esc(P.skipped) + '</div>';
    var L = P.list || [], by = {};
    L.forEach(function (g) { var k = g.item; (by[k] = by[k] || []).push(g); });
    var lab = (CF.cfg && CF.cfg.labels) || {};
    var keys = Object.keys(by).sort(function (a, b) { return (by[a][0].type === 'plus' ? 0 : 1) - (by[b][0].type === 'plus' ? 0 : 1); });
    var sumP = L.filter(function (g) { return g.type === 'plus' && g.status !== 'capped'; }).reduce(function (a, g) { return a + g.pts; }, 0);
    var sumM = L.filter(function (g) { return g.type === 'minus' && g.status !== 'capped'; }).reduce(function (a, g) { return a + g.pts; }, 0);
    var h = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 6px"><span class="px-pill k">' + esc(P.date) + ' · 학생 ' + P.students + '명</span><span class="px-pill p">상점 ' + L.filter(function (g) { return g.type === 'plus'; }).length + '건 · +' + sumP + '</span><span class="px-pill m">벌점 ' + L.filter(function (g) { return g.type === 'minus'; }).length + '건 · −' + sumM + '</span>' + (P.team ? '<span class="px-pill g">지점 주간 ' + P.team.hours + '시간' + (P.team.goal ? ' / 목표 ' + P.team.goal : '') + '</span>' : '') + '</div>';
    if (!L.length) h += '<div class="px-empty">이 날짜에는 줄 상벌점이 없어요</div>';
    h += keys.map(function (k) {
      var g = by[k], op = CF.open[k];
      var nNew = g.filter(function (x) { return x.status === 'new'; }).length, nEx = g.filter(function (x) { return x.status === 'exists'; }).length, nCap = g.filter(function (x) { return x.status === 'capped'; }).length;
      return '<div class="px-row" style="cursor:pointer" data-pxopen="' + k + '"><span class="px-pill ' + (g[0].type === 'plus' ? 'p' : 'm') + '">' + (g[0].type === 'plus' ? '상점' : '벌점') + '</span><div class="lb">' + esc(lab[k] || (k === 'pl_goal' ? '플래너 목표 100%' : k)) + '<small>' + g.length + '명' + (nEx ? ' · 이미 기록 ' + nEx : '') + (nCap ? ' · 하루 상한으로 제외 ' + nCap : '') + '</small></div><b class="px-n">' + (g[0].type === 'plus' ? '+' : '−') + g.reduce(function (a, x) { return a + (x.status === 'capped' ? 0 : x.pts); }, 0) + '</b></div>'
        + (op ? '<div style="padding:0 0 8px 54px">' + g.map(function (x) { return '<div style="font-size:12px;color:var(--ink2);padding:3px 0"><b>' + esc(x.name) + '</b> ' + (x.type === 'plus' ? '+' : '−') + x.pts + ' · ' + esc(x.reason.replace(/ \(자동\)$/, '')) + (x.status === 'exists' ? ' <span class="px-pill k">이미 있음</span>' : x.status === 'capped' ? ' <span class="px-pill k">상한 제외</span>' : '') + '</div>'; }).join('') + '</div>' : '');
    }).join('');
    if ((P.notes || []).length) h += '<div class="px-warn" style="margin-top:12px;background:#FFF7E6;border-color:#F1DFB5;color:#6B4D0E">' + SVG(IC.bell, 16) + '<div><b>확인 필요</b><br>' + P.notes.map(function (n) { return esc(n.name) + ' — ' + esc(n.note); }).join('<br>') + '</div></div>';
    if ((P.escalations || []).length) h += '<div class="px-warn" style="margin-top:8px">' + SVG(IC.bell, 16) + '<div><b>순벌점 단계 변화</b><br>' + P.escalations.map(function (e) { return esc(e.name) + ' 순벌점 ' + e.net + '점 → ' + esc(e.action); }).join('<br>') + '</div></div>';
    return h;
  }
  function loadCfgTab() {
    CF.cfg = null; CFG = null;
    var f = F();
    Promise.all([loadCfg(), f.getDocs(f.query(f.collection(f.db, 'pointAlerts'), f.where('done', '==', false))).catch(function () { return { docs: [] }; })]).then(function (r) {
      CF.cfg = r[0]; var me = f.me();
      CF.alerts = r[1].docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); }).filter(function (a) { return (a.branch || '') === (me.branch || ''); });
      if (window.__pxTab === TAB_CFG) cfgTab();
    }).catch(function (e) { toast(e.message); });
  }
  function rulesText(K) {
    var L = CF.cfg.labels, it = K.items, out = ['【 상점 】'];
    var tierTxt = function (k, unit) { return it[k].th.map(function (t, i) { return t + unit + ' +' + it[k].pts[i]; }).join(' / '); };
    var add = function (s) { out.push('• ' + s); };
    if (it.st_day.on !== false) add('하루 순공 ' + tierTxt('st_day', '시간') + ' (자동, 높은 단계 하나)');
    if (it.st_week.on !== false) add('주간 순공 ' + tierTxt('st_week', '시간') + ' (자동)');
    if (it.st_grow.on !== false) add('주간 순공이 지난주보다 ' + tierTxt('st_grow', '시간') + ' 늘면 (이번 주 ' + it.st_grow.min + '시간 이상일 때, 자동)');
    if (it.st_month.on !== false) add('월간 순공 ' + tierTxt('st_month', '시간') + ' (자동)');
    if (it.st_top.on !== false) add('월말 순공 TOP 시상 1위 +' + it.st_top.pts[0] + ' / 2~5위 +' + it.st_top.pts[1] + ' (중등·고등 따로, 자동)');
    if (it.st_total.on !== false) add('누적 순공 ' + tierTxt('st_total', '시간') + ' (자동)');
    add('플래너 목표 100% 달성 (할 일 6개 이상) +3 (자동)');
    if (it.pl_morning.on !== false) add('오전 ' + it.pl_morning.before + '시 전 플래너 제출 한 주 ' + it.pl_morning.th + '일 이상 +' + it.pl_morning.pts + ' (자동)');
    if (it.pl_streak.on !== false) add('플래너 연속 제출 ' + tierTxt('pl_streak', '일') + ' (자동)');
    add('시험 응시 완료 +3 / 성적 향상 과목당 +10 / 1등급 +10 · 2등급 +5 (자동)');
    ['ex_refl', 'df_week', 'df_acc', 'df_fix', 'df_bg', 'wd_first', 'wd_perfect', 'wd_week', 'db_ontime', 'db_twin', 'lf_clean', 'lf_noabs', 'lf_month', 'cm_reply', 'ev_chal', 'ev_team', 'ev_lucky'].forEach(function (k) {
      if (it[k].on === false) return; if (k === 'ev_team' && !K.teamGoalHours) return; if (k === 'ev_lucky' && !K.luckyDay) return;
      add(L[k] + (k === 'df_acc' ? ' ' + it[k].th + '% 이상' : '') + ' +' + it[k].pts + ' (자동)');
    });
    (CF.cfg.teacherItems || []).filter(function (t) { return t.type === 'plus'; }).forEach(function (t) { add(t.label + ' +' + t.pts); });
    out.push('', '【 벌점 】');
    (CF.cfg.teacherItems || []).filter(function (t) { return t.type === 'minus'; }).forEach(function (t) { add(t.label + ' ' + t.pts + '점'); });
    ['pl_miss', 'pl_few', 'df_miss', 'wd_miss', 'wd_retry', 'db_late', 'ex_miss', 'cm_unread', 'st_low'].forEach(function (k) { if (it[k].on !== false) add(L[k] + (k === 'st_low' ? ' (한 주 ' + it[k].th + '시간 미만)' : k === 'pl_few' ? ' (' + it[k].th + '개 미만)' : '') + ' ' + it[k].pts + '점 (자동)'); });
    out.push('', '【 운영 】');
    add('앱이 매기는 과제 벌점은 하루 최대 ' + K.autoDailyCap + '점' + (K.restSunday ? ', 일요일·휴무일 제외' : ''));
    add('같은 생활 벌점을 한 달에 세 번째 받으면 그때부터 두 배');
    add('상점으로 벌점 상쇄: 벌점 1점에 상점 ' + K.offsetRatio + '점, 한 달 벌점 ' + K.offsetMonthCap + '점까지');
    add('벌점 없는 한 주 상점 +' + it.lf_clean.pts);
    add('순벌점 ' + K.steps[0] + '점 등대매점 잠금 · ' + K.steps[1] + '점 담당 선생님 면담 · ' + K.steps[2] + '점 학부모 알림 · ' + K.steps[3] + '점 학부모 면담 · ' + K.steps[4] + '점 강제 퇴실 검토');
    add('자동 상벌점에는 근거(날짜·시간)가 함께 남아요. 이의가 있으면 칭찬 어필로 알려 주세요.');
    return out.join('\n');
  }

  /* ---------- 클릭 ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-px],[data-pxcat],[data-pxwish],[data-pxbuy],[data-pxcancel],[data-pxti],[data-pxsv],[data-pxapprove],[data-pxreject],[data-pxdeliver],[data-pxundo],[data-pxedit],[data-pxdel],[data-pxmgr],[data-pxon],[data-pxjob],[data-pxopen],[data-pxalert],#pxi-on,#pxc-open,#pxk-sun,#pxk-lucky');
    if (!t) return;
    var a = t.getAttribute('data-px');
    if (t.id === 'pxi-on' || t.id === 'pxc-open' || t.id === 'pxk-sun' || t.id === 'pxk-lucky' || t.hasAttribute('data-pxon')) { t.classList.toggle('on'); return; }
    if (a === 'openShop') return openShop();
    if (a === 'closeShop') { closeShop(); return; }
    if (t.hasAttribute('data-pxcat')) { ST.cat = t.getAttribute('data-pxcat'); drawShop(); return; }
    if (t.hasAttribute('data-pxwish')) return toggleWish(t.getAttribute('data-pxwish'));
    if (t.hasAttribute('data-pxbuy')) return buySheet(t.getAttribute('data-pxbuy'));
    if (t.hasAttribute('data-pxcancel')) { if (!confirm('이 신청을 취소할까요?')) return; t.disabled = true; shop('cancel', { id: t.getAttribute('data-pxcancel') }).then(function () { toast('신청을 취소했어요'); return loadStudent(); }).catch(function (er) { t.disabled = false; toast(er.message); }); return; }
    if (t.hasAttribute('data-pxti')) return pickTI(t.getAttribute('data-pxti'));
    if (t.hasAttribute('data-pxsv')) { SH.view = t.getAttribute('data-pxsv'); shopTab(); if (SH.view === 'cfg') loadMgr(); return; }
    var busyRun = function (p, ok) { t.disabled = true; p.then(function () { toast(ok); return loadShopTab(); }).catch(function (er) { t.disabled = false; toast(er.message); }); };
    if (t.hasAttribute('data-pxapprove')) return busyRun(shop('approve', { id: t.getAttribute('data-pxapprove') }), '승인했어요 · 상점을 차감했어요');
    if (t.hasAttribute('data-pxreject')) { var rs = prompt('반려 사유 (학생에게 보여요)', ''); if (rs === null) return; return busyRun(shop('reject', { id: t.getAttribute('data-pxreject'), reason: rs }), '반려했어요'); }
    if (t.hasAttribute('data-pxdeliver')) return busyRun(shop('deliver', { id: t.getAttribute('data-pxdeliver') }), '지급 완료로 바꿨어요');
    if (t.hasAttribute('data-pxundo')) { if (!confirm('승인을 취소하고 차감한 상점을 돌려줄까요?')) return; return busyRun(shop('undo', { id: t.getAttribute('data-pxundo') }), '승인을 취소했어요'); }
    if (t.hasAttribute('data-pxedit')) { var id = t.getAttribute('data-pxedit'); SH.edit = id ? (SH.home.items.filter(function (x) { return x.id === id; })[0] || null) : null; shopTab(); return; }
    if (t.hasAttribute('data-pxdel')) { if (!confirm('이 상품을 삭제할까요?')) return; return busyRun(shop('deleteItem', { id: t.getAttribute('data-pxdel') }).then(function () { SH.edit = null; }), '상품을 삭제했어요'); }
    if (t.hasAttribute('data-pxmgr')) { var on = !t.classList.contains('on'); t.disabled = true; shop('setManager', { uid: t.getAttribute('data-pxmgr'), on: on }).then(function () { t.classList.toggle('on', on); t.disabled = false; toast(on ? '상품 관리 권한을 줬어요' : '권한을 거뒀어요'); }).catch(function (er) { t.disabled = false; toast(er.message); }); return; }
    if (a === 'saveItem') {
      var item = { id: SH.edit && SH.edit.id, name: document.getElementById('pxi-name').value, cat: document.getElementById('pxi-cat').value, price: document.getElementById('pxi-price').value, stock: document.getElementById('pxi-stock').value, desc: document.getElementById('pxi-desc').value, order: document.getElementById('pxi-order').value, on: document.getElementById('pxi-on').classList.contains('on') };
      return busyRun(shop('saveItem', { item: item }).then(function () { SH.edit = null; }), '상품을 저장했어요');
    }
    if (a === 'saveShopCfg') return busyRun(shop('saveCfg', { open: document.getElementById('pxc-open').classList.contains('on'), lockNet: document.getElementById('pxc-lock').value, monthCap: document.getElementById('pxc-cap').value }), '설정을 저장했어요');
    if (t.hasAttribute('data-pxjob')) { CF.job = t.getAttribute('data-pxjob'); CF.date = document.getElementById('pxp-date').value; cfgTab(); return; }
    if (t.hasAttribute('data-pxopen')) { var k = t.getAttribute('data-pxopen'); CF.open[k] = !CF.open[k]; cfgTab(); return; }
    if (t.hasAttribute('data-pxalert')) { var f = F(), me = f.me(); t.disabled = true; f.updateDoc(f.doc(f.db, 'pointAlerts', t.getAttribute('data-pxalert')), { done: true, doneBy: me.uid, doneByName: (me.profile && me.profile.name) || '', doneAt: f.serverTimestamp() }).then(function () { CF.alerts = CF.alerts.filter(function (x) { return x.id !== t.getAttribute('data-pxalert'); }); cfgTab(); }).catch(function (er) { t.disabled = false; toast(er.message); }); return; }
    if (a === 'saveCfg') {
      var K = readCfg(); t.disabled = true;
      pts('saveConfig', { cfg: K }).then(function (j) { CF.cfg.cfg = j.cfg; window.__ptStart = j.cfg.startDate; CFG = CF.cfg; t.disabled = false; toast('설정을 저장했어요'); cfgTab(); }).catch(function (er) { t.disabled = false; toast(er.message); });
      return;
    }
    if (a === 'preview' || a === 'runNow') {
      var d = document.getElementById('pxp-date').value; if (!d) return;
      if (a === 'runNow' && !confirm(d + ' ' + (CF.job === 'planner' ? '플래너 판정' : '하루 판정') + '을 지금 기록할까요? 이미 있는 기록은 다시 만들지 않아요.')) return;
      CF.date = d; CF.prevBusy = true; cfgTab();
      pts(a === 'preview' ? 'preview' : 'run', { date: d, job: CF.job, ignoreStart: true }).then(function (j) { CF.prev = j; }).catch(function (er) { CF.prev = { err: er.message }; }).then(function () { CF.prevBusy = false; cfgTab(); var el = document.getElementById('px-prev'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
      return;
    }
    if (a === 'rulesText') {
      var txt = rulesText(readCfg());
      if (!confirm('지금 설정으로 상벌점 규정 글을 새로 만들어 학생 리워드 탭에 보여 줄까요?\n\n' + txt.slice(0, 600) + (txt.length > 600 ? '\n…' : ''))) return;
      var f2 = F(), me2 = f2.me();
      f2.getDocs(f2.query(f2.collection(f2.db, 'rules'), f2.where('branch', '==', me2.branch), f2.limit(1))).then(function (s) {
        return s.empty ? f2.addDoc(f2.collection(f2.db, 'rules'), { branch: me2.branch, content: txt, updatedAt: f2.serverTimestamp() }) : f2.updateDoc(f2.doc(f2.db, 'rules', s.docs[0].id), { content: txt, updatedAt: f2.serverTimestamp() });
      }).then(function () { toast('규정 글을 바꿨어요'); }).catch(function (er) { toast(er.message); });
      return;
    }
  });
  document.addEventListener('change', function (e) {
    var s = e.target.closest('[data-pxch]'); if (!s) return;
    var m = s.getAttribute('data-pxch'), box = document.querySelector('[data-pxchp="' + m + '"]');
    if (box) box.innerHTML = chParams(s.value ? { type: s.value } : null);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { var b = document.getElementById('px-buy'); if (b) { b.remove(); return; } if (ST.open) closeShop(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('.px-gate')) { e.preventDefault(); openShop(); }
  });

  /* ---------- 탭 연결 ---------- */
  function hook() {
    if (!window.renderTeacher || !window.MP_FB || window.renderTeacher._px) return false;
    var _rt = window.renderTeacher;
    window.renderTeacher = function (i) {
      if (i >= 0) window.__pxTab = i;
      if (i === TAB_SHOP || (i === TAB_CFG && role() === 'master')) {
        css(); _rt.call(this, -1); window.__pxTab = i;
        var c = document.getElementById('teacher-content'); if (c) c.innerHTML = '';
        if (i === TAB_SHOP) { shopTab(); loadShopTab(); } else { cfgTab(); loadCfgTab(); }
        return;
      }
      if (i === TAB_CFG) return _rt.call(this, 0);
      var r = _rt.apply(this, arguments);
      if (i === 3) setTimeout(function () { css(); chipsPaint(); hookGive(); }, 60);
      return r;
    };
    window.renderTeacher._px = true;
    if (window.teacherTab && !window.teacherTab._px) { var _tt = window.teacherTab; window.teacherTab = function (i) { if (i >= 0) window.__pxTab = i; return _tt.apply(this, arguments); }; window.teacherTab._px = true; }
    // 학생 리워드 탭
    if (window.studentTab && !window.studentTab._px) {
      var _st = window.studentTab;
      window.studentTab = function (i) { var r = _st.apply(this, arguments); if (i === 2) setTimeout(function () { css(); studentRewardPaint(); loadStudent(); }, 80); return r; };
      window.studentTab._px = true;
    }
    // 상쇄 등 다른 곳에서 리워드가 다시 그려질 때
    var c2 = document.getElementById('student-content');
    if (c2 && window.MutationObserver) new MutationObserver(function () { if (document.getElementById('points-summary') && !document.getElementById('px-stu') && role() === 'student') { css(); studentRewardPaint(); if (!ST.me) loadStudent(); } }).observe(c2, { childList: true, subtree: true });
    return true;
  }
  var tries = 0;
  (function wait() {
    if (hook()) {
      // 새 규정 시작일(플래너 미제출 벌점 기기 기록 중단 기준)
      try { var f = F(); f.getDoc(f.doc(f.db, 'pointConfig', (f.me().branch || '_'))).then(function (d) { if (d.exists() && d.data().startDate) window.__ptStart = d.data().startDate; }).catch(function () { }); } catch (e) { }
      return;
    }
    if (++tries < 200) setTimeout(wait, 150);
  })();
  window.PX = { openShop: openShop, load: loadStudent, cfgTab: cfgTab };
})();
