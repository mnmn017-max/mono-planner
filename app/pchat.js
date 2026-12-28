/* ============================================================
 * MONO PLANNER — 학부모 소통 (4단계)
 *  - 학부모 채팅: parentChats/{학부모uid} (+ messages) — 학생 채팅과 따로
 *    · 선생님: '메시지' 메뉴 위 [학생 채팅 | 학부모 채팅] 전환
 *    · 학부모: parent.js 의 '소통' 탭 (MP_PCHAT.parentThread 사용)
 *  - 학부모 공지: '공지' 작성 창의 받는 사람에 '학부모 전체' · '학생과 학부모 전체'
 *  - 학부모 알림 설정: users/{학부모}.notifPrefs  (prefOk 로 확인)
 * ============================================================ */
(function () {
  'use strict';
  var F = function () { return window.MP_FB; };
  var PC = { rooms: [], parents: [], sel: null, unsubRooms: null, unsubMsgs: null, msgs: [], mode: 'student', q: '' };
  window.MP_PCHAT = PC;
  var PREF_KEYS = ['outing', 'points', 'comment', 'grade', 'notice', 'chat'];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function me() { return F().me(); }
  function role() { return (me().profile || {}).role; }
  function isStaff() { var r = role(); return r === 'teacher' || r === 'master'; }
  function ms(v) { return v && v.toMillis ? v.toMillis() : (typeof v === 'number' ? v : 0); }
  function hm(t) { var d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function dayLbl(t) { var d = new Date(t), n = new Date(); var diff = Math.floor((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5); return diff === 0 ? '오늘' : diff === 1 ? '어제' : (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  function ago(t) { if (!t) return ''; var d = Math.floor((Date.now() - t) / 60000); if (d < 1) return '방금'; if (d < 60) return d + '분 전'; if (d < 1440) return Math.floor(d / 60) + '시간 전'; return dayLbl(t); }
  function prefOk(u, key) { var p = (u && u.notifPrefs) || {}; return p[key] !== false; }
  PC.prefOk = prefOk; PC.PREF_KEYS = PREF_KEYS;
  function push(uids, t, b) { try { if (uids.length) F().push(uids, t, b, { type: 'parent' }); } catch (e) { } }
  function staffUids() {
    var f = F(), br = me().branch;
    return f.getDocs(f.query(f.collection(f.db, 'users'), f.where('role', 'in', ['teacher', 'master']))).then(function (s) {
      return s.docs.filter(function (d) { var b = d.data().branch; return (!b || b === br) && d.data().suspended !== true && d.id !== me().uid; }).map(function (d) { return d.id; });
    }).catch(function () { return []; });
  }

  /* ---------- 스타일 ---------- */
  function css() {
    if (document.getElementById('pc-css')) return;
    var s = document.createElement('style'); s.id = 'pc-css';
    s.textContent = [
      '.pc-switch{display:flex;gap:4px;padding:4px;background:var(--surface3);border-radius:12px;margin:10px 16px 0;align-self:flex-start;flex:none}',
      '.pc-switch button{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 16px;border:none;border-radius:9px;background:transparent;font:inherit;font-size:13px;font-weight:600;color:var(--tx3);cursor:pointer}',
      '.pc-switch button.on{background:var(--surface);color:var(--burg);box-shadow:0 1px 3px rgba(110,45,45,.15)}',
      '.pc-badge{min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--red);color:#fff;font-size:10.5px;font-weight:800;display:inline-flex;align-items:center;justify-content:center}',
      '.pc-wrap{flex:1;min-height:0;display:grid;grid-template-columns:300px minmax(0,1fr);gap:0;margin:10px 16px 16px;background:var(--surface);border-radius:16px;box-shadow:0 0 0 1px rgba(123,29,29,.08);overflow:hidden}',
      '.pc-list{border-right:1px solid var(--border);display:flex;flex-direction:column;min-height:0}',
      '.pc-search{margin:12px;display:flex;align-items:center;gap:6px;height:38px;padding:0 12px;border:1px solid var(--border);border-radius:10px;color:var(--tx3)}',
      '.pc-search input{border:none;outline:none;background:none;font:inherit;font-size:13px;flex:1;min-width:0;color:var(--tx1)}',
      '.pc-items{overflow-y:auto;flex:1}',
      '.pc-it{display:flex;gap:10px;align-items:center;padding:11px 14px;cursor:pointer;border:none;background:none;width:100%;text-align:left;font:inherit;border-top:1px solid var(--border2)}',
      '.pc-it.on{background:var(--burg-l)}.pc-it:focus-visible{outline:2px solid var(--gold);outline-offset:-2px}',
      '.pc-av{width:38px;height:38px;border-radius:50%;flex:none;background:linear-gradient(135deg,#3D2B2B,#7A6060);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px}',
      '.pc-it .t{flex:1;min-width:0}.pc-it b{font-size:13.5px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pc-it small{display:block;font-size:11.5px;color:var(--tx3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.pc-it .r{display:flex;flex-direction:column;align-items:flex-end;gap:4px;font-size:10.5px;color:var(--tx4)}',
      '.pc-th{display:flex;flex-direction:column;min-height:0}',
      '.pc-th-h{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--border)}.pc-th-h b{font-size:15px}.pc-th-h small{display:block;font-size:11.5px;color:var(--tx3)}',
      '.pc-back{display:none;width:34px;height:34px;border:none;border-radius:10px;background:var(--surface3);cursor:pointer;color:var(--tx1);align-items:center;justify-content:center}',
      '.pc-msgs{flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:6px;background:var(--bg)}',
      '.pc-day{align-self:center;font-size:11px;color:var(--tx3);background:var(--surface3);padding:3px 10px;border-radius:10px;margin:8px 0}',
      '.pc-m{max-width:74%;display:flex;flex-direction:column;gap:2px}.pc-m.me{align-self:flex-end;align-items:flex-end}',
      '.pc-m .who{font-size:11px;color:var(--tx3);padding:0 4px}',
      '.pc-m .bb{display:flex;align-items:flex-end;gap:6px}.pc-m.me .bb{flex-direction:row-reverse}',
      '.pc-m p{margin:0;padding:9px 12px;border-radius:14px;background:var(--surface);font-size:14px;line-height:1.5;white-space:pre-wrap;word-break:keep-all;overflow-wrap:anywhere;box-shadow:0 0 0 1px rgba(123,29,29,.07)}',
      '.pc-m.me p{background:var(--burg);color:#fff;box-shadow:none}',
      '.pc-m time{font-size:10.5px;color:var(--tx4);white-space:nowrap}',
      '.pc-in{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--border);background:var(--surface)}',
      '.pc-in textarea{flex:1;min-width:0;resize:none;overflow:hidden;height:42px;max-height:120px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;font:inherit;font-size:14px;line-height:1.4;color:var(--tx1);background:var(--surface)}',
      '.pc-in button{height:42px;padding:0 16px;border:none;border-radius:12px;background:var(--burg);color:#fff;font:inherit;font-weight:700;cursor:pointer}',
      '.pc-in button:disabled{opacity:.5}',
      '.pc-empty{margin:auto;text-align:center;color:var(--tx3);font-size:13px;line-height:1.7;padding:30px}',
      '@media (max-width:820px){.pc-wrap{grid-template-columns:1fr;margin:8px}.pc-wrap.thread .pc-list{display:none}.pc-wrap:not(.thread) .pc-th{display:none}.pc-back{display:flex}}'
    ].join('\n');
    document.head.appendChild(s);
  }
  var IC = {
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
    back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>'
  };

  /* ---------- 메시지 공통 ---------- */
  function msgsHtml(list, myRole) {
    var out = '', last = '';
    list.forEach(function (m) {
      var t = ms(m.at) || Date.now(), d = dayLbl(t);
      if (d !== last) { out += '<div class="pc-day">' + d + '</div>'; last = d; }
      var mine = myRole === 'parent' ? m.senderRole === 'parent' : m.senderRole !== 'parent';
      out += '<div class="pc-m' + (mine ? ' me' : '') + '">' + (mine ? '' : '<span class="who">' + esc(m.senderRole === 'parent' ? m.senderName : (m.senderName || '선생님')) + '</span>') + '<div class="bb"><p>' + esc(m.text) + '</p><time>' + hm(t) + '</time></div></div>';
    });
    return out;
  }
  function sendMsg(pid, text, meta) {
    var f = F(), p = me().profile || {}, r = role() === 'parent' ? 'parent' : 'staff';
    text = String(text || '').trim().slice(0, 1000); if (!text) return Promise.resolve();
    var room = f.doc(f.db, 'parentChats', pid);
    var upd = { lastText: text.slice(0, 80), lastAt: Date.now(), lastRole: r, branch: me().branch || (meta && meta.branch) || '' };
    if (r === 'parent') { upd.unreadStaff = (meta && meta.unreadStaff || 0) + 1; upd.parentUid = pid; upd.parentName = p.name || ''; upd.childNames = (meta && meta.childNames) || []; }
    else upd.unreadParent = (meta && meta.unreadParent || 0) + 1;
    return f.addDoc(f.collection(f.db, 'parentChats', pid, 'messages'), { text: text, senderUid: me().uid, senderName: p.name || '', senderRole: r, at: Date.now() })
      .then(function () { return f.setDoc(room, upd, { merge: true }); })
      .then(function () {
        if (r === 'parent') staffUids().then(function (u) { push(u, '학부모 메시지 · ' + (p.name || ''), text.slice(0, 80)); });
        else f.getDoc(f.doc(f.db, 'users', pid)).then(function (d) { if (d.exists() && prefOk(d.data(), 'chat')) push([pid], '선생님 메시지 · ' + (p.name || ''), text.slice(0, 80)); }).catch(function () { });
      });
  }
  PC.sendMsg = sendMsg; PC.msgsHtml = msgsHtml; PC.css = css;

  /* =====================================================
   *  선생님: 메시지 메뉴의 [학생 채팅 | 학부모 채팅]
   * ===================================================== */
  function listenRooms() {
    if (PC.unsubRooms) return;
    var f = F(), br = me().branch;
    PC.unsubRooms = f.onSnapshot(f.query(f.collection(f.db, 'parentChats'), f.where('branch', '==', br)), function (s) {
      PC.rooms = s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
      // 대화를 열어 둔 채 받은 메시지: 학부모 쪽에서 '안 읽음 +1'이 메시지보다 늦게 저장되므로 방 정보가 바뀔 때도 0으로 되돌림
      var op = PC.sel && document.getElementById('pc-msgs') && PC.rooms.filter(function (r) { return r.id === PC.sel; })[0];
      if (op && op.unreadStaff) { op.unreadStaff = 0; f.updateDoc(f.doc(f.db, 'parentChats', PC.sel), { unreadStaff: 0 }).catch(function () { }); }
      badge(); if (PC.mode === 'parent' && document.getElementById('pc-wrap')) drawList();
    }, function () { });
  }
  function unreadTotal() { return PC.rooms.reduce(function (n, r) { return n + (r.unreadStaff || 0); }, 0); }
  function badge() {
    var n = unreadTotal(), b = document.querySelector('.pc-switch [data-pc="parent"] .pc-badge');
    if (b) { b.textContent = n; b.style.display = n ? '' : 'none'; }
  }
  function loadParents() {
    var f = F(), br = me().branch;
    return f.getDocs(f.query(f.collection(f.db, 'users'), f.where('role', '==', 'parent'))).then(function (s) {
      PC.parents = s.docs.filter(function (d) { var b = d.data().branch; return !b || b === br; }).map(function (d) { return Object.assign({ uid: d.id }, d.data()); });
      return F().loadStudents();
    }).then(function (st) { var nm = {}; (st || []).forEach(function (x) { nm[x.uid] = x.name; }); PC.parents.forEach(function (p) { p.kidNames = (p.children || []).map(function (k) { return nm[k] || ''; }).filter(Boolean); }); }).catch(function () { });
  }
  function addSwitch() {
    var c = document.getElementById('teacher-content'); if (!c || c.querySelector('.pc-switch')) return;
    css();
    var bar = document.createElement('div'); bar.className = 'pc-switch'; bar.setAttribute('role', 'tablist');
    bar.innerHTML = '<button type="button" role="tab" data-pc="student" class="on">학생 채팅</button><button type="button" role="tab" data-pc="parent">학부모 채팅 <span class="pc-badge" style="display:none"></span></button>';
    var hd = c.querySelector('.dt-header');
    if (hd && hd.nextSibling) c.insertBefore(bar, hd.nextSibling); else c.insertBefore(bar, c.firstChild);
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pc]'); if (!b) return;
      var m = b.getAttribute('data-pc'); if (m === PC.mode) return;
      PC.mode = m;
      if (m === 'student') { window.renderTeacher(4); return; }
      bar.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
      var sib = bar.nextElementSibling; while (sib) { var nx = sib.nextElementSibling; sib.remove(); sib = nx; }
      var w = document.createElement('div'); w.className = 'pc-wrap'; w.id = 'pc-wrap';
      w.innerHTML = '<div class="pc-list"><div class="pc-search">' + IC.search + '<input id="pc-q" placeholder="학부모·학생 이름" aria-label="학부모 검색"></div><div class="pc-items" id="pc-items"></div></div><div class="pc-th" id="pc-th"><div class="pc-empty">왼쪽에서 학부모를 고르면 대화가 열려요.<br>학생 채팅과는 따로 보관돼요.</div></div>';
      c.appendChild(w);
      w.querySelector('#pc-q').addEventListener('input', function () { PC.q = this.value; drawList(); });
      w.addEventListener('click', onWrapClick);
      loadParents().then(drawList); drawList();
    });
    badge();
  }
  function drawList() {
    var el = document.getElementById('pc-items'); if (!el) return;
    var byId = {}; PC.rooms.forEach(function (r) { byId[r.id] = r; });
    var list = PC.parents.map(function (p) { var rm = byId[p.uid]; return { uid: p.uid, name: p.name, kids: (p.kidNames && p.kidNames.length ? p.kidNames : (rm && rm.childNames)) || [], room: rm }; });
    PC.rooms.forEach(function (r) { if (!list.some(function (x) { return x.uid === r.id; })) list.push({ uid: r.id, name: r.parentName || '학부모', kids: r.childNames || [], room: r }); });
    var q = PC.q.trim();
    if (q) list = list.filter(function (x) { return (x.name || '').indexOf(q) >= 0 || x.kids.join(' ').indexOf(q) >= 0; });
    list.sort(function (a, b) { return ((b.room && b.room.lastAt) || 0) - ((a.room && a.room.lastAt) || 0) || (a.name || '').localeCompare(b.name || '', 'ko'); });
    el.innerHTML = list.length ? list.map(function (x) {
      var r = x.room || {}, un = r.unreadStaff || 0;
      return '<button type="button" class="pc-it' + (PC.sel === x.uid ? ' on' : '') + '" data-pid="' + x.uid + '"><span class="pc-av">' + esc((x.name || '?').slice(0, 1)) + '</span><span class="t"><b>' + esc(x.name) + '</b><small>' + (r.lastText ? esc((r.lastRole === 'parent' ? '' : '나: ') + r.lastText) : '자녀 · ' + esc(x.kids.join(', ') || '연결 없음')) + '</small></span><span class="r">' + (r.lastAt ? ago(r.lastAt) : '') + (un ? '<span class="pc-badge">' + un + '</span>' : '') + '</span></button>';
    }).join('') : '<div class="pc-empty">학부모 계정이 없어요.<br>\'계정\' 메뉴에서 만들 수 있어요.</div>';
  }
  function onWrapClick(e) {
    var it = e.target.closest('[data-pid]'); if (it) { openThread(it.getAttribute('data-pid')); return; }
    if (e.target.closest('.pc-back')) { document.getElementById('pc-wrap').classList.remove('thread'); PC.sel = null; if (PC.unsubMsgs) { PC.unsubMsgs(); PC.unsubMsgs = null; } drawList(); }
  }
  function openThread(pid) {
    var f = F(); PC.sel = pid; drawList();
    var w = document.getElementById('pc-wrap'); w.classList.add('thread');
    var p = PC.parents.filter(function (x) { return x.uid === pid; })[0] || {}, room = PC.rooms.filter(function (r) { return r.id === pid; })[0] || {};
    var th = document.getElementById('pc-th');
    th.innerHTML = '<div class="pc-th-h"><button type="button" class="pc-back" aria-label="목록으로">' + IC.back + '</button><span class="pc-av">' + esc((p.name || room.parentName || '?').slice(0, 1)) + '</span><div><b>' + esc(p.name || room.parentName || '학부모') + '</b><small>자녀 · ' + esc((p.kidNames || room.childNames || []).join(', ')) + '</small></div></div>'
      + '<div class="pc-msgs" id="pc-msgs"><div class="pc-empty">불러오는 중…</div></div>'
      + '<div class="pc-in"><textarea id="pc-text" placeholder="학부모님께 보낼 메시지" aria-label="메시지"></textarea><button type="button" id="pc-send">보내기</button></div>';
    if (PC.unsubMsgs) PC.unsubMsgs();
    PC.unsubMsgs = f.onSnapshot(f.query(f.collection(f.db, 'parentChats', pid, 'messages'), f.orderBy('at', 'asc')), function (s) {
      var box = document.getElementById('pc-msgs'); if (!box || PC.sel !== pid) return;
      var list = s.docs.map(function (d) { return d.data(); });
      box.innerHTML = list.length ? msgsHtml(list, 'staff') : '<div class="pc-empty">아직 나눈 대화가 없어요. 먼저 인사를 건네 보세요.</div>';
      box.scrollTop = box.scrollHeight;
      var rm = PC.rooms.filter(function (r) { return r.id === pid; })[0];
      if (rm && rm.unreadStaff) f.updateDoc(f.doc(f.db, 'parentChats', pid), { unreadStaff: 0 }).catch(function () { });
    }, function () { });
    var ta = document.getElementById('pc-text'), bt = document.getElementById('pc-send');
    function go() {
      var v = ta.value; if (!v.trim()) return; bt.disabled = true;
      var rm = PC.rooms.filter(function (r) { return r.id === pid; })[0] || {};
      var meta = { unreadParent: rm.unreadParent || 0 };
      var first = !rm.parentUid ? { parentUid: pid, parentName: p.name || '', childNames: p.kidNames || [] } : null;
      (first ? f.setDoc(f.doc(f.db, 'parentChats', pid), Object.assign(first, { branch: me().branch }), { merge: true }) : Promise.resolve())
        .then(function () { return sendMsg(pid, v, meta); }).then(function () { ta.value = ''; bt.disabled = false; ta.focus(); }, function (e) { bt.disabled = false; alert('보내지 못했어요: ' + e.message); });
    }
    bt.onclick = go;
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } });
  }

  /* 소통 › 모아보기(talk2.js)에서 학부모 대화를 바로 열 때 */
  window.PCX = {
    open: function (pid) {
      window.teacherTab(4);
      (function w(n) { var b = document.querySelector('.pc-switch [data-pc="parent"]'); if (b) { b.click(); (function w2(m) { if (document.getElementById('pc-th')) openThread(pid); else if (m < 40) setTimeout(function () { w2(m + 1); }, 100); })(0); } else if (n < 60) setTimeout(function () { w(n + 1); }, 100); })(0);
    }
  };
  function hook() {
    if (!window.renderTeacher || !window.sendNotice || !window.openModal || window.renderTeacher._pc) return false;
    var _rt = window.renderTeacher;
    window.renderTeacher = function (i) {
      if (PC.unsubMsgs && i !== 4) { PC.unsubMsgs(); PC.unsubMsgs = null; }
      var r = _rt.apply(this, arguments);
      if (i === 4 && isStaff()) { PC.mode = 'student'; PC.sel = null; listenRooms(); (function add(n) { var c = document.getElementById('teacher-content'); if (c && c.querySelector('.dt-header')) addSwitch(); else if (n < 40) setTimeout(function () { add(n + 1); }, 100); })(0); }
      return r;
    };
    window.renderTeacher._pc = true;
    /* 공지: 받는 사람에 학부모 */
    var _om = window.openModal;
    window.openModal = function (id) {
      var r = _om.apply(this, arguments);
      if (id === 'modal-notice' && isStaff()) {
        var sel = document.getElementById('notice-target');
        if (sel && !sel.querySelector('option[value="__parents"]')) {
          var o1 = document.createElement('option'); o1.value = '__both'; o1.textContent = '학생과 학부모 전체';
          var o2 = document.createElement('option'); o2.value = '__parents'; o2.textContent = '학부모 전체';
          sel.insertBefore(o2, sel.options[1] || null); sel.insertBefore(o1, o2);
        }
      }
      return r;
    };
    var _sn = window.sendNotice;
    window.sendNotice = function () {
      var sel = document.getElementById('notice-target'), v = sel && sel.value;
      if (v !== '__both' && v !== '__parents') return _sn.apply(this, arguments);
      var title = document.getElementById('notice-title-input').value.trim(), content = document.getElementById('notice-body-input').value.trim();
      if (!title || !content) { alert('제목과 내용을 입력해주세요.'); return; }
      var f = F(), p = me().profile || {};
      f.addDoc(f.collection(f.db, 'notices'), { branch: me().branch, target: v === '__both' ? 'all' : '__parents', parents: true, title: title, content: content, senderUid: me().uid, senderName: p.name || '', readBy: [], createdAt: f.serverTimestamp() })
        .then(function () {
          window.closeModal('modal-notice');
          document.getElementById('notice-title-input').value = ''; document.getElementById('notice-body-input').value = '';
          return f.getDocs(f.query(f.collection(f.db, 'users'), f.where('role', '==', 'parent')));
        }).then(function (s) {
          var br = me().branch, pu = s.docs.filter(function (d) { var x = d.data(); return (!x.branch || x.branch === br) && prefOk(x, 'notice') && x.suspended !== true; }).map(function (d) { return d.id; });
          push(pu, '공지 · ' + title, content.slice(0, 80));
          if (v === '__both') F().loadStudents().then(function (st) { push((st || []).map(function (x) { return x.uid; }), '📢 ' + title, content.slice(0, 80)); });
          alert('공지를 보냈어요' + (v === '__both' ? ' (학생·학부모)' : ' (학부모)'));
          try { window.invalidateTeacherTabCache && window.invalidateTeacherTabCache(5); window.renderTeacher(5); } catch (e) { }
        }).catch(function (e) { alert('보내지 못했어요: ' + e.message); });
    };
    return true;
  }
  (function wait(n) { if (!hook() && n < 300) setTimeout(function () { wait(n + 1); }, 50); })(0);
})();
