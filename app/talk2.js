/* =========================================================
 *  소통 › 모아보기 (선생님) — 학생 채팅 · 학부모 채팅 · 코멘트 답장 · 공지를 한 목록에
 *  왼쪽 받은 목록 | 가운데 미리보기(최근 대화) | 오른쪽 학생 정보.  탭 번호 22.
 *  읽기만 한다 — 답장은 기존 대화창을 그 대화가 열린 채로 띄운다 (읽음 처리·알림 로직을 그대로 쓰기 위해)
 * ========================================================= */
(function () {
  'use strict';
  var F = function () { return window.MP_FB; };
  var S = { f: '전체', q: '', sel: null, rooms: [], prooms: [], notices: [], unsubA: null, unsubB: null, prev: null };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function ms(t) { return t && t.toMillis ? t.toMillis() : (typeof t === 'number' ? t : 0); }
  function when(m) { if (!m) return ''; var d = new Date(m), n = new Date(); if (d.toDateString() === n.toDateString()) return p2(d.getHours()) + ':' + p2(d.getMinutes()); var diff = Math.floor((n - d) / 864e5); if (diff < 1) return '어제'; if (diff < 7) return ['일', '월', '화', '수', '목', '금', '토'][d.getDay()] + '요일'; return (d.getMonth() + 1) + '/' + d.getDate(); }
  var SVG = function (d, s, sw) { return '<svg width="' + (s || 16) + '" height="' + (s || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; };
  var IC = { search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4"/>', msg: '<path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4.5 3.5v-3.5a2 2 0 0 1-1-1.7z"/>', reply: '<path d="M10 8 5 12.5 10 17M5.5 12.5H14a5 5 0 0 1 5 5V19"/>', send: '<path d="M4 11.5 20 4l-6.5 16-2.5-6.5z"/>', plus: '<path d="M12 5v14M5 12h14"/>', star: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z"/>', user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>', users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5M15.5 5.6a3 3 0 0 1 0 5.8M17.5 14.3c1.6.6 2.7 2.2 3 4.7"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>', back: '<path d="m15 18-6-6 6-6"/>' };
  function av(n, s, ring) { return window.T2 ? T2.av(n, s, ring) : ''; }
  function me() { return F().me(); }
  function commentBadge() { var el = document.querySelector('#tsb-15 .tcm-badge,#tnav-15 .tcm-badge'); return el && el.style.display !== 'none' ? (parseInt(el.textContent, 10) || 0) : 0; }

  function listen() {
    var f = F(), m = me();
    if (!S.unsubA) S.unsubA = f.onSnapshot(f.query(f.collection(f.db, 'chatRooms'), f.where('participants', 'array-contains', m.uid)), function (s) {
      S.rooms = s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); }).filter(function (r) { return !(r.hiddenFor && r.hiddenFor.indexOf(m.uid) >= 0); });
      draw();
    }, function () { });
    if (!S.unsubB) S.unsubB = f.onSnapshot(f.query(f.collection(f.db, 'parentChats'), f.where('branch', '==', m.branch)), function (s) {
      S.prooms = s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); }); draw();
    }, function () { });
    f.getDocs(f.query(f.collection(f.db, 'notices'), f.where('branch', '==', m.branch))).then(function (s) {
      S.notices = s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); }).sort(function (a, b) { return ms(b.createdAt) - ms(a.createdAt); }).slice(0, 8); draw();
    }).catch(function () { });
  }
  function stop() { if (S.unsubA) { S.unsubA(); S.unsubA = null; } if (S.unsubB) { S.unsubB(); S.unsubB = null; } }
  function items() {
    var m = me(), D = window.T2 && T2.get(), by = (D && D.byUid) || {}, out = [];
    S.rooms.forEach(function (r) {
      var other = r.isGroup ? null : (r.participants || []).filter(function (u) { return u !== m.uid; })[0];
      var role = other && r.participantRoles ? r.participantRoles[other] : null;
      var name = r.isGroup ? (r.groupName || '단톡방') : ((r.participantNames && r.participantNames[other]) || '알 수 없음');
      var lm = r.lastMessage || {}, txt = lm.fileUrl ? '📎 ' + (lm.fileName || '파일') : (lm.text || '대화를 시작해 보세요');
      if (lm.senderUid === m.uid) txt = '나: ' + txt;
      out.push({ k: 'chat', id: r.id, uid: other, name: name, tag: r.isGroup ? '단톡' : role === 'student' ? '학생' : role === 'master' || role === 'teacher' ? '선생님' : '대화', kind: r.isGroup ? 'group' : role === 'student' ? 'stu' : 'staff', txt: txt, t: ms(lm.createdAt) || ms(r.createdAt), un: (r.unread && r.unread[m.uid]) || 0, stu: role === 'student' ? by[other] : null });
    });
    S.prooms.forEach(function (r) { out.push({ k: 'parent', id: r.id, name: (r.parentName || '학부모'), tag: '학부모', kind: 'parent', txt: r.lastText || '', t: r.lastAt || 0, un: r.unreadStaff || 0, kids: r.childNames || [] }); });
    var cb = commentBadge(); if (cb) out.push({ k: 'cmt', id: 'cmt', name: '코멘트 답장', tag: '답장', kind: 'cmt', txt: '학생이 코멘트에 답장했어요 · ' + cb + '건', t: Date.now(), un: cb });
    S.notices.forEach(function (n) { out.push({ k: 'notice', id: n.id, name: n.title || '공지', tag: '공지', kind: 'notice', txt: (n.target === 'all' ? '전체' : n.target === '__parents' ? '학부모' : n.target) + ' · 읽음 ' + ((n.readBy || []).length), t: ms(n.createdAt), un: 0, n: n }); });
    var f = S.f, q = S.q.trim();
    out = out.filter(function (x) { return (f === '전체' || (f === '학생' && x.kind === 'stu') || (f === '선생님·단톡' && (x.kind === 'group' || x.kind === 'staff')) || (f === '학부모' && x.kind === 'parent') || (f === '답장' && x.kind === 'cmt') || (f === '공지' && x.kind === 'notice')) && (!q || (x.name + ' ' + (x.kids || []).join(' ') + ' ' + x.txt).indexOf(q) >= 0); });
    return out.sort(function (a, b) { return (b.un ? 1 : 0) - (a.un ? 1 : 0) || b.t - a.t; });
  }
  var TAG = { stu: ['#E4EBF3', 'var(--navy)'], staff: ['#EEE8E2', 'var(--ink2)'], group: ['#F7EDD8', '#8A6418'], parent: ['#F6E6E3', 'var(--burg)'], cmt: ['#FFF1D9', '#8A6418'], notice: ['#EEE8E2', 'var(--ink2)'] };
  function css() {
    if (document.getElementById('k2-css')) return;
    var st = document.createElement('style'); st.id = 'k2-css';
    st.textContent = [
      '.k2{--ink:#1C1617;--ink2:#4A4042;--ink3:#8E8486;--line:#ECE6E0;--soft:#F4EFEA;--gold:#B8892F;--burg:#7B1D1D;--red:#C0353B;--green:#2D6B4A;--navy:#24405F;display:flex;flex-direction:column;gap:14px;padding:14px 0 24px;min-height:0}',
      '.t2-av{display:inline-grid;place-items:center;border-radius:50%;color:#fff;font-weight:700;flex:none;letter-spacing:-.04em}',
      '.k2-hd{display:flex;align-items:center;gap:20px;padding:14px 22px 14px 26px;border-radius:20px;background:#fff;border:1px solid var(--line);position:relative;box-shadow:0 10px 24px -20px rgba(60,20,20,.5);flex-wrap:wrap}',
      '.k2-hd:before{content:"";position:absolute;left:0;top:16px;bottom:16px;width:4px;border-radius:0 4px 4px 0;background:linear-gradient(180deg,#9B2433,#6A1520)}',
      '.k2-hd h2{margin:0;font-size:21px;font-weight:800;letter-spacing:-.04em;color:var(--ink)}.k2-hd .sub{font-size:12px;color:var(--ink3);margin-top:3px}',
      '.k2-k{padding-left:18px;border-left:1px solid var(--line)}.k2-k span{font-size:11.5px;color:var(--ink3);display:block}.k2-k b{font:700 22px/1.1 Inter,system-ui,sans-serif;color:var(--ink)}',
      '.k2-act{margin-left:auto;display:flex;gap:8px}',
      '.k2-btn{height:36px;padding:0 14px;border-radius:12px;font-size:12.5px;font-weight:800;display:inline-flex;align-items:center;gap:6px;background:#fff;border:1px solid var(--line);color:var(--ink2);white-space:nowrap;cursor:pointer;font-family:inherit}.k2-btn.dk{background:var(--ink);color:#fff;border-color:var(--ink)}',
      '.k2-3{display:grid;grid-template-columns:330px 1fr 270px;gap:16px;align-items:start}',
      '.k2-pane{background:#fff;border:1px solid var(--line);border-radius:22px;overflow:hidden}',
      '.k2-lh{padding:14px 14px 8px}.k2-srch{display:flex;align-items:center;gap:8px;height:38px;border-radius:12px;background:var(--soft);padding:0 12px;color:var(--ink3)}.k2-srch input{border:0;background:none;outline:none;flex:1;font:inherit;font-size:13px;color:var(--ink);min-width:0}',
      '.k2-fil{display:flex;gap:5px;flex-wrap:wrap;margin-top:10px}.k2-fil button{height:28px;padding:0 10px;border-radius:14px;font-size:12px;font-weight:700;border:0;background:var(--soft);color:var(--ink3);cursor:pointer;font-family:inherit}.k2-fil button.on{background:var(--ink);color:#fff}',
      '.k2-list{max-height:calc(100vh - 290px);overflow-y:auto}',
      '.k2-it{display:flex;gap:10px;padding:12px 14px;border-top:1px solid #F3EEE8;position:relative;width:100%;border-left:0;border-right:0;border-bottom:0;background:none;text-align:left;cursor:pointer;font-family:inherit}',
      '.k2-it:hover{background:#FBF7F3}.k2-it.on{background:#F7EFEA}.k2-it.on:before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:3px;border-radius:0 3px 3px 0;background:var(--burg)}',
      '.k2-it .x{flex:1;min-width:0}.k2-it .t{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:800;color:var(--ink)}.k2-it .t .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.k2-it .t time{margin-left:auto;font:500 10.5px Inter,system-ui,sans-serif;color:var(--ink3);white-space:nowrap}',
      '.k2-it p{margin:3px 0 0;font-size:12px;color:var(--ink3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.k2-it.un p{color:var(--ink2);font-weight:600}',
      '.k2-tag{font-size:10px;font-weight:800;border-radius:6px;padding:2px 6px;white-space:nowrap;flex:none}',
      '.k2-dot{position:absolute;right:14px;bottom:13px;min-width:18px;height:18px;border-radius:9px;background:var(--burg);color:#fff;font:700 10px/18px Inter,system-ui,sans-serif;text-align:center;padding:0 5px}',
      '.k2-ic{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;flex:none;background:#2A1316;color:#E9CC92}',
      '.k2-cv{display:flex;flex-direction:column;min-height:420px}',
      '.k2-cvh{display:flex;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid var(--line)}.k2-cvh b{font-size:15px;font-weight:800;display:block;color:var(--ink)}.k2-cvh span{font-size:11.5px;color:var(--ink3)}.k2-cvh .r{margin-left:auto;display:flex;gap:6px}',
      '.k2-msgs{flex:1;padding:18px 22px;display:flex;flex-direction:column;gap:10px;background:linear-gradient(180deg,#FFFDFB,#FBF7F2);max-height:calc(100vh - 380px);overflow-y:auto}',
      '.k2-bub{max-width:70%;padding:10px 14px;border-radius:18px;font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word}',
      '.k2-bub.l{background:#fff;border:1px solid var(--line);border-top-left-radius:6px;align-self:flex-start;color:var(--ink)}',
      '.k2-bub.r{background:linear-gradient(135deg,#8E2430,#6A1520);color:#FFF4E6;border-top-right-radius:6px;align-self:flex-end}',
      '.k2-meta{font:500 10.5px Inter,system-ui,sans-serif;color:var(--ink3);margin-top:-6px}.k2-meta.r{align-self:flex-end}',
      '.k2-foot{display:flex;align-items:center;gap:10px;padding:12px 16px;border-top:1px solid var(--line);background:#fff}',
      '.k2-foot .hint{flex:1;font-size:12.5px;color:var(--ink3)}',
      '.k2-empty{font-size:13px;color:var(--ink3);padding:30px 16px;text-align:center}',
      '.k2-inf{padding:18px}.k2-pv{display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;padding-bottom:14px;border-bottom:1px solid var(--line)}.k2-pv b{font-size:16px;font-weight:800;color:var(--ink)}.k2-pv span{font-size:12px;color:var(--ink3)}',
      '.k2-dd{display:inline-flex;align-items:center;gap:8px;border-radius:12px;padding:5px 10px 5px 5px;background:linear-gradient(180deg,#2B0A12,#4A0F1B);color:#FFF1DE;font-size:11.5px;margin-top:4px}.k2-dd b{font:700 13px Inter,system-ui,sans-serif;background:#E9CC92;color:#4E0F15;border-radius:8px;padding:3px 7px}',
      '.k2-row{display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--line);font-size:12.5px;color:var(--ink2)}.k2-row svg{color:var(--gold)}.k2-row b{margin-left:auto;font-weight:800;color:var(--ink)}',
      '.k2-qb{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px}.k2-qb button{height:40px;border-radius:12px;background:var(--soft);display:flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;font-weight:800;color:var(--ink2);border:0;cursor:pointer;font-family:inherit}.k2-qb button svg{color:var(--burg)}',
      '.k2-back{display:none}',
      '@media(max-width:1200px){.k2-3{grid-template-columns:300px 1fr}.k2-inf-p{display:none}}',
      '@media(max-width:820px){.k2-3{grid-template-columns:1fr}.k2.has .k2-lp{display:none}.k2:not(.has) .k2-cvp{display:none}.k2-back{display:inline-flex}.k2-list{max-height:none}.k2-msgs{max-height:none}.k2-act{margin-left:0}}'
    ].join('\n');
    document.head.appendChild(st);
  }
  function draw() {
    var el = document.getElementById('k2-list'); if (!el) return;
    var L = items(), m = me();
    el.innerHTML = L.length ? L.map(function (x) {
      var tg = TAG[x.kind] || TAG.staff;
      var a = x.kind === 'notice' ? '<span class="k2-ic">' + SVG(IC.bell, 17) + '</span>' : x.kind === 'cmt' ? '<span class="k2-ic" style="background:#FFF1D9;color:#8A6418">' + SVG(IC.reply, 17) + '</span>' : av(x.name.replace(/ 학부모$/, ''), 38);
      return '<button type="button" class="k2-it' + (x.un ? ' un' : '') + (S.sel && S.sel.k === x.k && S.sel.id === x.id ? ' on' : '') + '" data-k2="sel" data-k="' + x.k + '" data-v="' + esc(x.id) + '">' + a + '<div class="x"><div class="t"><span class="nm">' + esc(x.name) + '</span><span class="k2-tag" style="background:' + tg[0] + ';color:' + tg[1] + '">' + esc(x.tag) + '</span><time>' + when(x.t) + '</time></div><p>' + esc(x.txt) + '</p></div>' + (x.un ? '<span class="k2-dot">' + (x.un > 99 ? '99+' : x.un) + '</span>' : '') + '</button>';
    }).join('') : '<div class="k2-empty">해당하는 대화가 없어요</div>';
    var unread = S.rooms.reduce(function (n, r) { return n + ((r.unread && r.unread[m.uid]) || 0); }, 0) + S.prooms.reduce(function (n, r) { return n + (r.unreadStaff || 0); }, 0);
    var k1 = document.getElementById('k2-k1'), k2 = document.getElementById('k2-k2'), k3 = document.getElementById('k2-k3');
    if (k1) k1.textContent = unread; if (k2) k2.textContent = commentBadge();
    if (k3) { var n0 = S.notices[0], D = window.T2 && T2.get(); k3.textContent = n0 ? (n0.readBy || []).length + (n0.target === 'all' && D ? '/' + D.students.length : '') : '—'; }
  }
  function preview() {
    var el = document.getElementById('k2-cv'), inf = document.getElementById('k2-inf'); if (!el) return;
    var x = S.sel && items().concat([]).filter(function (i) { return i.k === S.sel.k && i.id === S.sel.id; })[0];
    if (!x) { el.innerHTML = '<div class="k2-empty">왼쪽에서 대화를 고르면 최근 대화가 여기에 보여요</div>'; if (inf) inf.innerHTML = '<div class="k2-empty">학생 정보</div>'; return; }
    var head = '<div class="k2-cvh"><button type="button" class="k2-btn k2-back" data-k2="back">' + SVG(IC.back, 14) + '</button>' + (x.kind === 'notice' ? '<span class="k2-ic">' + SVG(IC.bell, 17) + '</span>' : av(x.name.replace(/ 학부모$/, ''), 40)) + '<div><b>' + esc(x.name) + '</b><span>' + esc(x.tag + (x.kids && x.kids.length ? ' · ' + x.kids.join(', ') : '')) + '</span></div><div class="r">' + (x.stu ? '<button type="button" class="k2-btn" data-k2="stu" data-v="' + esc(x.uid) + '">' + SVG(IC.user) + '학생 페이지</button>' : '') + '</div></div>';
    var foot = x.k === 'notice' ? '<div class="k2-foot"><span class="hint">공지는 공지 화면에서 고치거나 새로 쓸 수 있어요</span><button type="button" class="k2-btn dk" data-k2="tab" data-v="5">' + SVG(IC.bell) + '공지 화면</button></div>'
      : x.k === 'cmt' ? '<div class="k2-foot"><span class="hint">답장은 코멘트 화면에서 학생별로 이어서 볼 수 있어요</span><button type="button" class="k2-btn dk" data-k2="tab" data-v="15">' + SVG(IC.reply) + '코멘트 화면</button></div>'
        : '<div class="k2-foot"><span class="hint">답장하면 이 대화가 읽음으로 바뀌어요</span><button type="button" class="k2-btn dk" data-k2="open">' + SVG(IC.send) + '대화창에서 답장</button></div>';
    var body = '<div class="k2-msgs" id="k2-msgs"><div class="k2-empty">불러오는 중…</div></div>';
    if (x.k === 'notice') body = '<div class="k2-msgs"><div class="k2-bub l" style="max-width:100%"><b style="display:block;margin-bottom:6px">' + esc(x.n.title || '') + '</b>' + esc(x.n.content || '') + '</div><span class="k2-meta">' + when(ms(x.n.createdAt)) + ' · ' + esc(x.n.senderName || '') + ' · 읽음 ' + (x.n.readBy || []).length + '명</span></div>';
    if (x.k === 'cmt') body = '<div class="k2-msgs"><div class="k2-empty">학생이 코멘트에 답장한 게 ' + x.un + '건 있어요</div></div>';
    el.innerHTML = head + body + foot;
    /* 오른쪽 학생 정보 */
    if (inf) {
      var s = x.stu, D = window.T2 && T2.get();
      if (s && D) {
        var g = window.OGX && OGX.ready() ? OGX.groups() : { late: [], out: [], abs: [], gone: [] };
        var o = g.late.concat(g.out).filter(function (y) { return y.uid === s.uid; })[0], ab = g.abs.filter(function (y) { return y.uid === s.uid; })[0];
        var st = ab ? '결석' : o ? '외출 중' : D.run[s.uid] ? '공부 중' : D.secs[s.uid] > 0 ? '쉬는 중' : '아직';
        inf.innerHTML = '<div class="k2-pv">' + av(s.name, 58) + '<b>' + esc(s.name) + '</b><span>' + esc([s.school, s.grade].filter(Boolean).join(' · ')) + '</span></div>'
          + '<div class="k2-row">' + SVG(IC.clock, 15) + '오늘 순공<b>' + Math.floor((D.secs[s.uid] || 0) / 3600) + ':' + p2(Math.floor((D.secs[s.uid] || 0) % 3600 / 60)) + '</b></div>'
          + '<div class="k2-row">' + SVG(IC.user, 15) + '지금<b>' + st + '</b></div>'
          + '<div class="k2-row">' + SVG(IC.msg, 15) + '오늘 플래너<b style="color:' + (D.planned[s.uid] ? 'var(--green)' : 'var(--red)') + '">' + (D.planned[s.uid] ? '제출' : '아직') + '</b></div>'
          + '<div class="k2-qb"><button type="button" data-k2="cmtStu" data-v="' + esc(s.uid) + '">' + SVG(IC.msg, 15) + '코멘트</button><button type="button" data-k2="stu" data-v="' + esc(s.uid) + '">' + SVG(IC.user, 15) + '학생 페이지</button></div>';
      } else if (x.k === 'parent') inf.innerHTML = '<div class="k2-pv">' + av(x.name, 58) + '<b>' + esc(x.name) + '</b><span>' + (x.kids.length ? '자녀 ' + esc(x.kids.join(', ')) : '학부모') + '</span></div><div class="k2-empty" style="padding:14px 0">학부모는 학생과 선생님의 채팅을 볼 수 없어요</div>';
      else if (x.k === 'notice' && D) {
        var rb = x.n.readBy || [], tg = x.n.target, aud = tg === 'all' ? D.students : tg === '__parents' ? [] : D.students.filter(function (s2) { return s2.name === tg; });
        var unr = aud.filter(function (s2) { return rb.indexOf(s2.uid) < 0; });
        inf.innerHTML = '<div class="k2-pv"><span class="k2-ic">' + SVG(IC.bell, 22) + '</span><b>' + (aud.length ? (aud.length - unr.length) + ' / ' + aud.length + '명 읽음' : '읽음 ' + rb.length + '명') + '</b><span>' + esc(tg === 'all' ? '전체 학생' : tg === '__parents' ? '학부모' : tg) + '</span></div>'
          + (unr.length ? '<div style="font-size:12px;font-weight:800;color:var(--ink2);margin:12px 0 6px">아직 안 읽은 학생</div><div style="display:flex;flex-wrap:wrap;gap:6px">' + unr.map(function (s2) { return '<span style="display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 3px;border-radius:20px;background:var(--soft);font-size:12px;font-weight:700">' + av(s2.name, 22) + esc(s2.name) + '</span>'; }).join('') + '</div>' : (aud.length ? '<div class="k2-empty" style="padding:14px 0">모두 읽었어요 ✨</div>' : ''));
      }
      else if (x.k === 'chat' && x.kind === 'stu') inf.innerHTML = '<div class="k2-empty">졸업생이거나 정지된 학생과의 대화예요</div>';
      else inf.innerHTML = '<div class="k2-empty">학생 정보가 없는 대화예요</div>';
    }
    /* 최근 대화 (읽기만) */
    var f = F(), myUid = me().uid;
    if (x.k === 'chat') f.getDocs(f.query(f.collection(f.db, 'chatRooms', x.id, 'messages'), f.orderBy('createdAt', 'desc'), f.limit(20))).then(function (s) {
      var b = document.getElementById('k2-msgs'); if (!b || !S.sel || S.sel.id !== x.id) return;
      var M = s.docs.map(function (d) { return d.data(); }).reverse();
      b.innerHTML = M.length ? M.map(function (m) { var mine = m.senderUid === myUid; return '<div class="k2-bub ' + (mine ? 'r' : 'l') + '">' + esc(m.fileUrl ? '📎 ' + (m.fileName || '파일') : (m.text || '')) + '</div><span class="k2-meta' + (mine ? ' r' : '') + '">' + (!mine && m.senderName && x.kind === 'group' ? esc(m.senderName) + ' · ' : '') + when(ms(m.createdAt)) + '</span>'; }).join('') : '<div class="k2-empty">아직 대화가 없어요</div>';
      b.scrollTop = b.scrollHeight;
    }).catch(function (e) { var b = document.getElementById('k2-msgs'); if (b) b.innerHTML = '<div class="k2-empty">불러오지 못했어요</div>'; });
    if (x.k === 'parent') f.getDocs(f.query(f.collection(f.db, 'parentChats', x.id, 'messages'), f.orderBy('at', 'desc'), f.limit(20))).then(function (s) {
      var b = document.getElementById('k2-msgs'); if (!b || !S.sel || S.sel.id !== x.id) return;
      var M = s.docs.map(function (d) { return d.data(); }).reverse();
      b.innerHTML = M.length ? M.map(function (m) { var mine = m.senderRole !== 'parent'; return '<div class="k2-bub ' + (mine ? 'r' : 'l') + '">' + esc(m.text || '') + '</div><span class="k2-meta' + (mine ? ' r' : '') + '">' + (mine && m.senderName ? esc(m.senderName) + ' · ' : '') + when(m.at) + '</span>'; }).join('') : '<div class="k2-empty">아직 대화가 없어요</div>';
      b.scrollTop = b.scrollHeight;
    }).catch(function () { var b = document.getElementById('k2-msgs'); if (b) b.innerHTML = '<div class="k2-empty">불러오지 못했어요</div>'; });
  }
  function onClick(e) {
    var b = e.target.closest('[data-k2]'); if (!b) return;
    var a = b.getAttribute('data-k2'), v = b.getAttribute('data-v');
    if (a === 'sel') { S.sel = { k: b.getAttribute('data-k'), id: v }; document.getElementById('k2').classList.add('has'); draw(); preview(); }
    else if (a === 'f') { S.f = v; document.querySelectorAll('.k2-fil button').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-v') === v); }); draw(); }
    else if (a === 'back') { S.sel = null; document.getElementById('k2').classList.remove('has'); draw(); }
    else if (a === 'open') { var x = S.sel; if (!x) return; if (x.k === 'chat') { window.teacherTab(4); var n = 0; (function w() { if (document.getElementById('kchat-area') && window.openKChatRoom) window.openKChatRoom(x.id); else if (n++ < 40) setTimeout(w, 120); })(); } else if (x.k === 'parent' && window.PCX) PCX.open(x.id); }
    else if (a === 'tab') window.teacherTab(+v);
    else if (a === 'stu') { if (window.openStudentPage) openStudentPage(v); }
    else if (a === 'cmtStu') { if (window.goToStudentComment) goToStudentComment(v); }
    else if (a === 'notice') { if (window.openModal) openModal('modal-notice'); }
    else if (a === 'new') window.teacherTab(4);
  }
  function mount(c) {
    css();
    c.innerHTML = '<div class="teacher-content-inner"><div class="k2" id="k2"><div class="k2-hd"><div><h2>모아보기</h2><div class="sub">학생 · 학부모 채팅 · 코멘트 답장 · 공지</div></div>'
      + '<div class="k2-k"><span>안 읽은 메시지</span><b id="k2-k1">–</b></div><div class="k2-k"><span>답장 기다리는 코멘트</span><b id="k2-k2">–</b></div><div class="k2-k"><span>최근 공지 읽음</span><b id="k2-k3">–</b></div>'
      + '<div class="k2-act"><button type="button" class="k2-btn" data-k2="notice">' + SVG(IC.bell) + '공지 쓰기</button><button type="button" class="k2-btn dk" data-k2="new">' + SVG(IC.plus) + '새 메시지</button></div></div>'
      + '<div class="k2-3"><div class="k2-pane k2-lp"><div class="k2-lh"><label class="k2-srch">' + SVG(IC.search, 15) + '<input type="search" id="k2-q" placeholder="이름·내용 찾기" aria-label="대화 찾기"></label><div class="k2-fil">' + ['전체', '학생', '학부모', '선생님·단톡', '답장', '공지'].map(function (f) { return '<button type="button" class="' + (f === S.f ? 'on' : '') + '" data-k2="f" data-v="' + f + '">' + f + '</button>'; }).join('') + '</div></div><div class="k2-list" id="k2-list"><div class="k2-empty">불러오는 중…</div></div></div>'
      + '<div class="k2-pane k2-cv k2-cvp" id="k2-cv"></div><div class="k2-pane k2-inf k2-inf-p" id="k2-inf"></div></div></div></div>';
    var root = document.getElementById('k2'); root.addEventListener('click', onClick);
    document.getElementById('k2-q').addEventListener('input', function (e) { S.q = e.target.value; draw(); });
    S.sel = null; listen(); draw(); preview();
    if (window.T2) T2.load(false).then(function () { draw(); preview(); }).catch(function () { });
  }
  function hook() {
    if (!window.renderTeacher || !window.MP_FB || !window.T2 || window.renderTeacher._k2) return false;
    var _rt = window.renderTeacher;
    window.renderTeacher = function (i) {
      if (i !== 22) { stop(); return _rt.apply(this, arguments); }
      try { _rt.call(this, -1); } catch (e) { }
      var c = document.getElementById('teacher-content'); if (!c) return;
      mount(c);
    };
    window.renderTeacher._k2 = true;
    return true;
  }
  (function wait(n) { if (!hook() && n < 400) setTimeout(function () { wait(n + 1); }, 50); })(0);
})();
