/* ============================================================
 * MONO PLANNER — 학원·외출 관리 (2단계)
 *  - 데이터: outingRequests (신청서 1장 = 정기 학원 또는 하루 외출)
 *    status: parent(학부모 확인 대기) → pending(선생님 검토) → approved / rejected
 *            그 밖에 cancelled(학생 취소), ended(정기 학원 종료)
 *    slots: [{dow, s, e, outS, outE}]  (하루 외출은 date + slots[0])
 *  - 선생님: 사이드바 '외출 관리'(teacherTab 17) — 오늘 / 학생별 학원 시간표 / 신청 기록
 *  - 학생: 시간표 창의 [학원·외출] → 오늘 · 내 학원·신청, [+ 신청]
 *  - 학부모 쪽은 parent.js (서버 /api/login-lookup 경유)
 * ============================================================ */
(function () {
  'use strict';
  var F = function () { return window.MP_FB; };
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var ORDER = [1, 2, 3, 4, 5, 6, 0];
  var ST = {
    parent: ['학부모 확인 대기', 'gd'], pending: ['선생님 확인 중', 'mu'], approved: ['승인', 'ok'],
    rejected: ['반려', 'no'], cancelled: ['취소', 'mu'], ended: ['종료', 'mu']
  };
  var KIND = { regular: '정기 학원', once: '하루 외출', absent: '결석·여행' };
  var O = { outs: {}, outUnsub: null, myOuts: {}, myOutUnsub: null, reqs: [], unsub: null, tab: 'today', week: 0, q: '', grade: 'all', sel: null, students: [], mine: [], myUnsub: null, stab: 'today', tick: null };
  window.MP_OUT = O;

  /* ---------- 공통 ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function kst() { var n = new Date(); return new Date(n.getTime() + (9 * 60 + n.getTimezoneOffset()) * 60000); }
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function today() { return ymd(kst()); }
  function addD(ds, n) { var p = ds.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2] + n); return ymd(d); }
  function dowOf(ds) { var p = ds.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).getDay(); }
  function md(ds) { if (!ds) return ''; var p = ds.split('-'); return (+p[1]) + '/' + (+p[2]); }
  function mdDow(ds) { return md(ds) + '(' + DOW[dowOf(ds)] + ')'; }
  function toM(t) { if (!t) return null; var p = String(t).split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
  function fromM(m) { m = Math.max(0, Math.min(24 * 60 - 1, Math.round(m))); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
  function nowM() { var k = kst(); return k.getHours() * 60 + k.getMinutes(); }
  function ms(v) { return v && v.toMillis ? v.toMillis() : (typeof v === 'number' ? v : 0); }
  function ago(v) { var t = ms(v); if (!t) return ''; var d = Math.floor((Date.now() - t) / 60000); if (d < 1) return '방금'; if (d < 60) return d + '분 전'; if (d < 1440) return Math.floor(d / 60) + '시간 전'; return Math.floor(d / 1440) + '일 전'; }
  function me() { return F().me(); }
  function isStaff() { var r = (me().profile || {}).role; return r === 'teacher' || r === 'master'; }
  function weekStart(ds) { return addD(ds, -((dowOf(ds) + 6) % 7)); }
  function gradeShort(g) { g = String(g || ''); var m = g.match(/(중|고)등학교\s*(\d)/); if (m) return m[1] + m[2]; if (/N수/.test(g)) return 'N수'; return g.slice(0, 3); }
  function absDays(r) { if (!r.startDate) return 0; var n = 0; for (var d = r.startDate; d <= (r.endDate || r.startDate) && n < 400; d = addD(d, 1)) n++; return n; }
  function absTxt(r) { return r.endDate && r.endDate !== r.startDate ? mdDow(r.startDate) + ' ~ ' + mdDow(r.endDate) + ' · ' + absDays(r) + '일' : mdDow(r.startDate) + ' · 하루'; }
  /* 그 날짜에 결석(여행 등) 중인지 */
  function absOn(r, ds) { return r.kind === 'absent' && r.status === 'approved' && r.startDate && r.startDate <= ds && ds <= (r.endDate || r.startDate); }
  function daysTxt(r) { if (r.kind === 'absent') return absTxt(r); if (r.kind === 'once') return mdDow(r.date); var ds = (r.slots || []).map(function (s) { return s.dow; }); return ORDER.filter(function (d) { return ds.indexOf(d) >= 0; }).map(function (d) { return DOW[d]; }).join('·'); }
  function sameTimes(r) { var s = r.slots || []; return s.every(function (x) { return x.s === s[0].s && x.e === s[0].e && x.outS === s[0].outS && x.outE === s[0].outE; }); }
  /* 조퇴(일찍 하원): 하루 외출 + early — 나가는 시각만 있고 돌아오지 않음 */
  var EARLY_END = '23:59';
  function kindName(r) { return isEarly(r) ? '조퇴' : KIND[r.kind]; }
  function isEarly(r) { return !!(r && r.kind === 'once' && r.early); }
  function classTxt(r) { if (r.kind === 'absent') return '종일 결석'; if (isEarly(r)) return ((r.slots || [])[0] || {}).s + ' 조퇴 (복귀 없음)'; var s = r.slots || []; if (!s.length) return ''; if (sameTimes(r)) return s[0].s + '–' + s[0].e; return s.map(function (x) { return DOW[x.dow] + ' ' + x.s + '–' + x.e; }).join(', '); }
  function outTxt(r) { if (r.kind === 'absent') return '종일 결석'; if (isEarly(r)) return ((r.slots || [])[0] || {}).outS + ' 조퇴 (복귀 없음)'; var s = r.slots || []; if (!s.length || !s[0].outS) return ''; if (sameTimes(r)) return s[0].outS + '–' + s[0].outE; return s.map(function (x) { return DOW[x.dow] + ' ' + x.outS + '–' + x.outE; }).join(', '); }
  function tName(n) { n = String(n || '선생님'); return /님$/.test(n) ? n : n + ' 선생님'; }
  function dc(r) { if (r.kind === 'absent') return absTxt(r); return (r.kind === 'once' || sameTimes(r) ? daysTxt(r) + ' ' : '') + classTxt(r); }
  function tag(st) { var t = ST[st] || [st, 'mu']; return '<span class="og-tag ' + t[1] + '">' + t[0] + '</span>'; }
  function blocks() { var bl = ((window.MPCore || window.MPC || {}).TT_DEFAULT) || []; try { var b2 = F().ttBlocks && F().ttBlocks(); if (b2 && b2.length) bl = b2; } catch (e) { } return bl; }
  function missedClasses(outS, outE) {
    var a = toM(outS), b = toM(outE); if (a == null || b == null) return [];
    return blocks().filter(function (x) { return x.type === 'class' && toM(x.s) < b && toM(x.e) > a; }).map(function (x) {
      var full = toM(x.s) >= a && toM(x.e) <= b; return x.label + (full ? '' : ' 일부');
    });
  }
  /* 그 날짜에 실제로 나가는 일정 */
  function occOn(r, ds) {
    if (r.status !== 'approved' || r.kind === 'absent') return null;
    if (r.kind === 'once') { if (r.date !== ds) return null; var s0 = (r.slots || [])[0]; return s0 ? { r: r, s: s0.s, e: s0.e, outS: s0.outS || s0.s, outE: s0.outE || s0.e, early: isEarly(r) } : null; }
    if (r.startDate && ds < r.startDate) return null;
    if (r.endDate && ds > r.endDate) return null;
    var dw = dowOf(ds), sl = (r.slots || []).filter(function (x) { return x.dow === dw; })[0];
    return sl ? { r: r, s: sl.s, e: sl.e, outS: sl.outS || sl.s, outE: sl.outE || sl.e } : null;
  }
  /* 학원에서 학원으로 바로 이동: 같은 학생의 다음 외출이 이 외출 복귀 시각 후 CHAIN_GAP분 안에 시작하면
     이번 외출은 복귀를 기다리지 않고(미복귀 X) 다음 외출의 복귀로 이어서 본다 */
  var CHAIN_GAP = 60;
  function chainOccs(out) {
    var by = {};
    out.forEach(function (o) { (by[o.r.studentUid] = by[o.r.studentUid] || []).push(o); });
    Object.keys(by).forEach(function (k) {
      var l = by[k];
      for (var i = 0; i < l.length - 1; i++) {
        var a = l[i], n = l[i + 1];
        if (a.early) continue;
        var gap = toM(n.outS) - toM(a.outE);
        if (gap <= CHAIN_GAP && toM(n.outS) >= toM(a.outS)) { a.via = n; n.from = a; }
      }
    });
    return out;
  }
  function occsOn(list, ds) { var out = []; list.forEach(function (r) { var o = occOn(r, ds); if (o) out.push(o); }); return chainOccs(out.sort(function (a, b) { return toM(a.outS) - toM(b.outS); })); }
  function blockKey(kind, academy) { return kind + '|' + String(academy || '').replace(/\s+/g, '').toLowerCase(); }
  function hist(what) { var p = me().profile || {}; return { at: Date.now(), what: what, by: p.name || '', role: p.role || '' }; }
  function push(uids, title, body) { try { if (uids && uids.length) F().push(uids, title, body, { type: 'outing' }); } catch (e) { } }
  /* 학부모 알림 설정(notifPrefs.outing)을 지키며 학생+학부모 uid 목록 */
  function withParents(uid) {
    var f = F();
    return studentDoc(uid).then(function (u) {
      var ps = u.parents || []; if (!ps.length) return [uid];
      return Promise.all(ps.map(function (p) { return f.getDoc(f.doc(f.db, 'users', p)).then(function (d) { return d.exists() && (((d.data().notifPrefs || {}).outing) !== false) ? p : null; }).catch(function () { return null; }); }))
        .then(function (ok) { return [uid].concat(ok.filter(Boolean)); });
    });
  }
  function studentDoc(uid) { var f = F(); return f.getDoc(f.doc(f.db, 'users', uid)).then(function (d) { return d.exists() ? d.data() : {}; }).catch(function () { return {}; }); }
  function staffUids() {
    var f = F(), br = me().branch;
    return f.getDocs(f.query(f.collection(f.db, 'users'), f.where('role', 'in', ['teacher', 'master']))).then(function (s) {
      return s.docs.filter(function (d) { var b = d.data().branch; return (!b || b === br) && d.data().suspended !== true; }).map(function (d) { return d.id; });
    }).catch(function () { return []; });
  }
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'og-toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(function () { t.classList.add('on'); }, 10); setTimeout(function () { t.classList.remove('on'); setTimeout(function () { t.remove(); }, 300); }, 2600);
  }

  /* ---------- 실제 외출 기록 (outings/{신청서id}_{날짜}) ---------- */
  function outKey(reqId, ds) { return reqId + '_' + ds; }
  function outRec(map, o, ds) { return map[outKey(o.r.id, ds || today())] || null; }
  function retMin(rec) { if (!rec || !rec.returnedAt) return null; var d = new Date(rec.returnedAt + (9 * 60 + new Date().getTimezoneOffset()) * 60000); return d.getHours() * 60 + d.getMinutes(); }
  /* 지금 상태: before · out · back · late(복귀 시각 +15분 지남, 복귀 안 함) · lateBack(늦게 복귀) */
  function occState(o, rec) {
    var now = nowM(), a = toM(o.outS), b = toM(o.outE), rm = retMin(rec);
    if (o.early) return now < a ? 'before' : 'gone'; // 조퇴: 나간 뒤엔 하원 처리 (복귀·미복귀 없음)
    if (o.via && rm == null) return now < a ? 'before' : now < toM(o.via.outS) ? 'out' : 'moved'; // 바로 다음 학원으로 이동 — 복귀는 다음 외출에서 확인
    if (rm != null) return rm > b + 15 ? 'lateBack' : 'back';
    if (now < a) return 'before';
    if (now < b + 15) return now < b ? 'out' : 'due';
    return 'late';
  }
  function markReturn(o, by) {
    var f = F(), p = me().profile || {}, ds = today();
    var base = { reqId: o.r.id, date: ds, studentUid: o.r.studentUid, studentName: o.r.studentName || '', branch: o.r.branch || '', academy: o.r.academy || '', kind: o.r.kind, outS: o.outS, outE: o.outE };
    var data = by === 'student' ? { returnedAt: Date.now(), returnedBy: 'student', returnedByName: p.name || '' } : Object.assign(base, { returnedAt: Date.now(), returnedBy: 'teacher', returnedByName: p.name || '' });
    var ref = f.doc(f.db, 'outings', outKey(o.r.id, ds));
    if (by !== 'student') return f.setDoc(ref, data, { merge: true });
    // 학생은 아직 없는 기록 문서를 읽을 수 없어(보안 규칙: 내 기록만 읽기) getDoc이 권한 오류로 실패했음 → 먼저 만들고, 이미 있으면 복귀 칸만 고침
    var mine = (O.myOuts || {})[outKey(o.r.id, ds)];
    if (mine) return f.updateDoc(ref, data);
    return f.setDoc(ref, Object.assign(base, data)).catch(function () { return f.updateDoc(ref, data); });
  }
  function listenOuts() {
    if (O.outUnsub) return;
    var f = F(), br = me().branch, ds = today();
    O.outDay = ds;
    O.outUnsub = f.onSnapshot(f.query(f.collection(f.db, 'outings'), f.where('date', '==', ds)), function (s) {
      O.outs = {}; s.docs.forEach(function (d) { var x = d.data(); if (!x.branch || x.branch === br) O.outs[d.id] = Object.assign({ id: d.id }, x); });
      if (document.getElementById('og-teacher') && !document.getElementById('og-ov')) drawTeacher();
      decorateCards();
    }, function () { });
  }
  /* 학생현황 카드에 '외출 중 · 18:20 복귀' */
  /* 학생현황 위 '오늘 외출 · 결석' 요약 칸 */
  function statusCard() {
    var host = document.getElementById('og-status-host'); if (!host) return;
    // 외출 신청 목록이 아직 안 왔으면 같은 크기의 자리표시 카드를 먼저 보여 줌 (나중에 카드가 튀어나와 화면이 밀리지 않게)
    if (!O.reqsReady) {
      if (!host.innerHTML.trim()) host.innerHTML = '<div class="card og-sc-card"><div class="card-h"><div class="card-title">오늘 외출 · 결석</div></div><div class="og-sc-none" style="padding:6px 2px 2px">불러오는 중…</div></div>';
      return;
    }
    var td = today(), now = nowM();
    var g = { late: [], out: [], abs: [], next: [], gone: [], back: 0 };
    O.reqs.forEach(function (r) { if (absOn(r, td)) g.abs.push({ r: r }); });
    var absU = {}; g.abs.forEach(function (x) { absU[x.r.studentUid] = 1; });
    occsOn(O.reqs, td).forEach(function (o) {
      if (absU[o.r.studentUid]) return;
      var st = occState(o, outRec(O.outs, o));
      if (st === 'late') g.late.push(o); else if (st === 'out' || st === 'due') g.out.push(o); else if (st === 'before') g.next.push(o); else if (st === 'gone') g.gone.push(o); else g.back++;
    });
    var nm = function (a, b) { return (a.r.studentName || '').localeCompare(b.r.studentName || '', 'ko'); };
    g.late.sort(function (a, b) { return toM(a.outE) - toM(b.outE); });
    g.out.sort(function (a, b) { return toM(a.outE) - toM(b.outE); });
    g.next.sort(function (a, b) { return toM(a.outS) - toM(b.outS); });
    g.abs.sort(nm);
    var chip = function (x, meta, cls, btn) {
      return '<div class="og-sc-chip ' + cls + '"><button type="button" class="og-sc-nm" data-ogrev="' + x.r.id + '"><b>' + esc(x.r.studentName || '') + '</b><span>' + esc(meta) + '</span></button>'
        + (btn ? '<button type="button" class="og-sc-ret" data-ogret="' + x.r.id + '" title="복귀 확인">복귀</button>' : '') + '</div>';
    };
    var col = function (key, label, list, html, empty) {
      return '<div class="og-sc-col ' + key + (list.length ? '' : ' empty') + '"><div class="og-sc-h"><i></i>' + label + '<em>' + list.length + '</em></div>'
        + (list.length ? list.map(html).join('') : '<div class="og-sc-none">' + empty + '</div>') + '</div>';
    };
    var total = g.late.length + g.out.length + g.abs.length + g.next.length + g.gone.length;
    host.innerHTML = '<div class="card og-sc-card"><div class="card-h"><div class="card-title">오늘 외출 · 결석</div>'
      + '<div style="display:flex;align-items:center;gap:10px"><span style="font-size:11.5px;color:var(--tx3)">' + (g.back ? '복귀 완료 ' + g.back + '명' : '') + '</span><button type="button" class="og-sc-more" onclick="teacherTab(17)">외출 관리 ›</button></div></div>'
      + (total ? '<div class="og-sc-grid">'
        + (g.late.length ? col('late', '복귀 늦음', g.late, function (o) { return chip(o, o.outE + ' 복귀 예정 · ' + (now - toM(o.outE)) + '분 늦음', 'late', true); }, '') : '')
        + col('out', '지금 외출 중', g.out, function (o) { return chip(o, o.r.academy + ' · ' + o.outE + ' 복귀', 'out', true); }, '지금 나가 있는 학생이 없어요')
        + col('abs', '오늘 결석', g.abs, function (x) { return chip(x, x.r.academy + (x.r.endDate && x.r.endDate !== td ? ' · ' + md(x.r.endDate) + '까지' : ' · 오늘 하루'), 'abs'); }, '결석 일정이 없어요')
        + col('next', '이따 외출', g.next, function (o) { return chip(o, o.early ? o.outS + ' 조퇴 예정 · ' + o.r.academy : o.outS + ' 출발 · ' + o.r.academy, 'next'); }, '남은 외출이 없어요')
        + (g.gone.length ? col('gone', '조퇴 · 하원', g.gone, function (o) { return chip(o, o.outS + ' 조퇴 · ' + o.r.academy, 'gone'); }, '') : '')
        + '</div>' : '<div class="og-sc-none" style="padding:6px 2px 2px">오늘은 외출하거나 결석하는 학생이 없어요</div>')
      + '</div>';
    if (!host._og) {
      host._og = 1;
      host.addEventListener('click', function (e) {
        var r = e.target.closest('[data-ogret]');
        if (r) {
          var id = r.getAttribute('data-ogret'), o = occsOn(O.reqs, today()).filter(function (x) { return x.r.id === id; })[0];
          if (o) { r.disabled = true; r.textContent = '…'; markReturn(o, 'teacher').then(function () { toast('복귀 처리했어요'); statusCard(); }, function (er) { r.disabled = false; r.textContent = '복귀'; toast('복귀 처리 실패: ' + er.message); }); }
          return;
        }
        var v = e.target.closest('[data-ogrev]'); if (v) openReview(v.getAttribute('data-ogrev'));
      });
    }
  }
  /* 새 '오늘' 화면(today2.js)이 쓰는 읽기용 창구 */
  window.OGX = {
    subs: [],
    on: function (fn) { this.subs.push(fn); },
    ready: function () { return !!O.reqsReady; },
    groups: function () {
      var td = today(), now = nowM(), g = { late: [], out: [], abs: [], next: [], gone: [], back: 0 };
      if (!O.reqsReady) return g;
      var absU = {};
      O.reqs.forEach(function (r) { if (absOn(r, td)) { absU[r.studentUid] = 1; g.abs.push({ id: r.id, uid: r.studentUid, name: r.studentName || '', academy: r.academy || '', endDate: r.endDate || r.startDate || '' }); } });
      occsOn(O.reqs, td).forEach(function (o) {
        if (absU[o.r.studentUid]) return;
        var st = occState(o, outRec(O.outs, o));
        var x = { id: o.r.id, uid: o.r.studentUid, name: o.r.studentName || '', academy: o.r.academy || '', outS: o.outS, outE: o.outE, early: !!o.early, lateMin: st === 'late' ? now - toM(o.outE) : 0 };
        if (st === 'late') g.late.push(x); else if (st === 'out' || st === 'due') g.out.push(x); else if (st === 'before') g.next.push(x); else if (st === 'gone') g.gone.push(x); else g.back++;
      });
      return g;
    },
    pending: function () {
      return (O.reqs || []).filter(function (r) { return r.status === 'pending'; }).map(function (r) { return { id: r.id, uid: r.studentUid, name: r.studentName || '', kind: r.kind, academy: r.academy || '', desc: dc(r) }; });
    },
    ret: function (id) { var o = occsOn(O.reqs, today()).filter(function (x) { return x.r.id === id; })[0]; return o ? markReturn(o, 'teacher') : Promise.reject(new Error('오늘 일정을 찾지 못했어요')); },
    review: function (id) { openReview(id); },
    absent: function (stu) { absentQuick(stu); }
  };
  // 학생현황 화면에 '오늘 외출·결석' 자리(og-status-host)가 생기는 순간 바로 그림 — 예전엔 1.5초를 고정으로 기다렸고,
  // 학생 목록이 늦게 오면 다음 30초 갱신까지 비어 있을 수 있었음
  function watchStatusHost() {
    if (document.getElementById('og-status-host')) { decorateCards(); }
    if (O.hostObs) return;
    O.hostObs = new MutationObserver(function () {
      var h = document.getElementById('og-status-host');
      if (h && !h.innerHTML.trim()) decorateCards();
      if (h && document.querySelector('.s-card') && !h._decorated) { h._decorated = 1; decorateCards(); }
    });
    O.hostObs.observe(document.body, { childList: true, subtree: true });
  }
  function decorateCards() {
    if (!isStaff()) return;
    css(); statusCard();
    (window.OGX.subs || []).forEach(function (fn) { try { fn(); } catch (e) { } });
    var occ = occsOn(O.reqs, today()), by = {};
    var td0 = today();
    O.reqs.forEach(function (r) { if (absOn(r, td0)) by[r.studentUid] = { st: 'abs', r: r }; });
    occ.forEach(function (o) { var st = occState(o, outRec(O.outs, o)); if ((st === 'out' || st === 'due' || st === 'late' || st === 'gone' || (st === 'moved' && occState(o.via, outRec(O.outs, o.via)) === 'before')) && !by[o.r.studentUid]) by[o.r.studentUid] = { st: st, o: o }; });
    document.querySelectorAll('.s-card').forEach(function (c) {
      var m = (c.innerHTML.match(/goToStudentComment\(&#39;|goToStudentComment\('([^'&]+)'/) || []);
      var uid = m[1]; if (!uid) { var b = c.querySelector('[onclick*="goToStudentComment"]'); if (b) { var mm = b.getAttribute('onclick').match(/goToStudentComment\('([^']+)'/); uid = mm && mm[1]; } }
      var old = c.querySelector('.og-cbadge'); if (old) old.remove();
      var x = uid && by[uid]; if (!x) return;
      var box = c.querySelector('.s-card-badges'); if (!box) return;
      var sp = document.createElement('span'); sp.className = 'badge og-cbadge';
      sp.style.cssText = x.st === 'abs' || x.st === 'gone' ? 'background:#2F4B6E;color:#fff' : x.st === 'late' ? 'background:var(--red);color:#fff' : 'background:var(--burg);color:#fff';
      sp.textContent = x.st === 'moved' ? '이동 중 · ' + x.o.via.r.academy : x.st === 'gone' ? '조퇴 · ' + x.o.outS : x.st === 'abs' ? '결석 · ' + x.r.academy + (x.r.endDate && x.r.endDate !== td0 ? ' (~' + md(x.r.endDate) + ')' : '') : x.st === 'late' ? '미복귀 · ' + x.o.outE : '외출 중 · ' + x.o.outE + ' 복귀';
      box.insertBefore(sp, box.firstChild);
    });
  }

  /* ---------- 아이콘 ---------- */
  var IC = {
    door: '<path d="M13 4h5a1 1 0 0 1 1 1v15M13 4 6 6v14l7 1zM10 12.5v.01"/>',
    walk: '<circle cx="13" cy="4.5" r="1.6"/><path d="m9.5 21 2.2-6.2 2.8 2.4V21M11.7 14.8l.8-5.3-3.2 1.6-1 3M12.5 9.5l2.3 2.6 3 .7"/>',
    cal: '<rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    clip: '<path d="m20 11.5-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15 6.9"/>',
    chevL: '<path d="m15 18-6-6 6-6"/>', chevR: '<path d="m9 6 6 6-6 6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    print: '<path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z"/>',
    home: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z"/>',
    alert: '<path d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.2v.01"/>'
  };
  function ico(n, s, w) { return '<svg width="' + (s || 18) + '" height="' + (s || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[n] + '</svg>'; }
  window.MP_OUT_ICON = ico;

  /* ---------- 스타일 ---------- */
  function css() {
    if (document.getElementById('og-css')) return;
    var s = document.createElement('style'); s.id = 'og-css';
    s.textContent = [
      '.og{display:flex;flex-direction:column;gap:14px;color:var(--tx1)}',
      '.og-head{display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap}',
      '.og-head h2{margin:0;font-family:"Noto Serif KR",serif;font-size:26px;color:var(--burg);font-weight:700}',
      '.og-head .sub{font-size:12.5px;color:var(--tx3);margin-top:4px}',
      '.og-eyebrow{font-size:11px;font-weight:700;color:var(--gold);letter-spacing:.14em;margin-bottom:4px}',
      '.og-head .act{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}',
      '.og-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:38px;padding:0 14px;border-radius:10px;border:1px solid var(--border);background:var(--surface);color:var(--burg);font:inherit;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}',
      '.og-btn.pri{background:var(--burg);border-color:var(--burg);color:#fff}',
      '.og-btn.soft{background:var(--burg-l);border-color:transparent}',
      '.og-btn.ghost{background:transparent}',
      '.og-btn:disabled{opacity:.45;cursor:not-allowed}',
      '.og-btn:focus-visible,.og-seg button:focus-visible,.og-chip:focus-visible{outline:2px solid var(--gold);outline-offset:2px}',
      '.og-seg{display:flex;gap:4px;padding:4px;background:var(--surface3);border-radius:12px;overflow-x:auto}',
      '.og-seg button{flex:none;display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 16px;border:none;border-radius:9px;background:transparent;font:inherit;font-size:13px;font-weight:600;color:var(--tx3);cursor:pointer;white-space:nowrap}',
      '.og-seg button.on{background:var(--surface);color:var(--burg);box-shadow:0 1px 3px rgba(110,45,45,.15)}',
      '.og-badge{display:inline-flex;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--red);color:#fff;font-size:10.5px;font-weight:800;align-items:center;justify-content:center}',
      '.og-card{background:var(--surface);border-radius:16px;box-shadow:0 0 0 1px rgba(123,29,29,.08),0 8px 20px -14px rgba(110,45,45,.35);padding:16px 18px;min-width:0}',
      '.og-card h3{margin:0 0 12px;font-size:15px;display:flex;align-items:center;gap:8px}',
      '.og-card h3 .r{margin-left:auto;font-size:12px;font-weight:500;color:var(--tx3);display:flex;gap:10px;align-items:center}',
      '.og-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}',
      '.og-kpi{padding:14px 16px}.og-kpi span{font-size:12px;color:var(--tx3);font-weight:600}.og-kpi b{display:block;font-family:"Noto Serif KR",serif;font-size:28px;margin:4px 0 2px;color:var(--tx1)}.og-kpi b small{font-size:15px;margin-left:2px}.og-kpi em{font-style:normal;font-size:11.5px;color:var(--tx3);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.og-kpi.burg b{color:var(--burg)}.og-kpi.gold b{color:#9A6A10}',
      '.og-main{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:14px;align-items:start}',
      '.og-tl{overflow-x:auto}',
      '.og-tl-in{min-width:640px;position:relative}',
      '.og-tl-axis{display:grid;margin-left:110px;font-size:11px;color:var(--tx3);font-variant-numeric:tabular-nums;height:20px}',
      '.og-tl-row{display:flex;align-items:center;min-height:48px;border-top:1px solid var(--border)}',
      '.og-tl-who{width:110px;flex:none;display:flex;align-items:center;gap:8px;min-width:0}',
      '.og-tl-who b{font-size:13.5px;display:block}.og-tl-who small{font-size:11px;color:var(--tx3)}',
      '.og-av{width:28px;height:28px;border-radius:50%;flex:none;background:var(--burg);color:#fff;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700}',
      '.og-av.lg{width:42px;height:42px;font-size:16px}.og-av.mu{background:#8C7472}',
      '.og-tl-track{position:relative;flex:1;height:48px;background-image:linear-gradient(to right,var(--border) 1px,transparent 1px)}',
      '.og-bar{position:absolute;top:10px;height:28px;border-radius:7px;display:flex;align-items:center;padding:0 9px;font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border:1.5px solid #B9A6A1;background:var(--surface);color:var(--tx2);cursor:pointer;font:inherit;font-size:12px;font-weight:700}',
      '.og-bar.now{background:var(--burg);border-color:var(--burg);color:#fff}',
      '.og-bar.soon{background:#FBEFD9;border-color:#C9862A;color:#7A4E0B}',
      '.og-bar.past{background:var(--surface3);border-color:transparent;color:var(--tx4)}',
      '.og-now{position:absolute;top:20px;bottom:0;width:2px;background:var(--burg);pointer-events:none}',
      '.og-now i{position:absolute;bottom:-22px;left:50%;transform:translateX(-50%);background:var(--burg);color:#fff;font-style:normal;font-size:10.5px;font-weight:700;padding:2px 6px;border-radius:5px;white-space:nowrap}',
      '.og-legend{display:flex;gap:12px;font-size:11.5px;color:var(--tx3)}.og-legend span{display:flex;align-items:center;gap:4px}.og-legend i{width:10px;height:10px;border-radius:3px;display:inline-block;border:1.5px solid #B9A6A1}',
      '.og-empty{padding:28px 10px;text-align:center;color:var(--tx3);font-size:13px;line-height:1.7}',
      '.og-req{display:flex;gap:10px;align-items:flex-start;padding:12px 0;border-top:1px solid var(--border)}.og-req:first-child{border-top:none;padding-top:2px}',
      '.og-req .t{flex:1;min-width:0}.og-req .t b{font-size:14px}.og-req .t div{font-size:12.5px;color:var(--tx2);margin-top:2px}.og-req .t small{display:block;font-size:11.5px;color:var(--tx3);margin-top:2px}',
      '.og-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:6px;font-size:11px;font-weight:700;white-space:nowrap;vertical-align:middle}',
      '.og-tag.ok{background:rgba(27,107,58,.1);color:var(--green)}.og-tag.no{background:rgba(185,28,28,.09);color:var(--red)}.og-tag.mu{background:var(--surface3);color:var(--tx3)}.og-tag.gd{background:#FBEFD9;color:#7A4E0B}.og-tag.kd{background:var(--burg-l);color:var(--burg)}.og-tag.once{background:#FBEFD9;color:#7A4E0B}.og-tag.abs{background:#E8EEF6;color:#2F4B6E}.og-sc-card{margin:0}.og-sc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px}.og-sc-col{background:var(--surface2,#FAF6F3);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:6px;min-width:0}.og-sc-h{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:800;color:var(--tx2)}.og-sc-h i{width:8px;height:8px;border-radius:50%;flex:none}.og-sc-h em{font-style:normal;margin-left:auto;font-size:12px;font-weight:800;padding:1px 8px;border-radius:99px;background:#fff}.og-sc-col.late .og-sc-h i{background:var(--red,#C2392B)}.og-sc-col.late .og-sc-h em{color:var(--red,#C2392B)}.og-sc-col.late{background:#FCEDEA}.og-sc-col.out .og-sc-h i{background:var(--burg,#7B1D1D)}.og-sc-col.out .og-sc-h em{color:var(--burg,#7B1D1D)}.og-sc-col.abs .og-sc-h i{background:#2F4B6E}.og-sc-col.abs .og-sc-h em{color:#2F4B6E}.og-sc-col.next .og-sc-h i{background:#C99A3E}.og-sc-col.gone{background:#EEF2F7}.og-sc-col.gone .og-sc-h i{background:#2F4B6E}.og-sc-col.gone .og-sc-h em{color:#2F4B6E}.og-sc-col.next .og-sc-h em{color:#8A6418}.og-sc-chip{display:flex;align-items:center;gap:6px;background:#fff;border-radius:10px;box-shadow:0 0 0 1px var(--border,#ECE2DA);padding:2px 4px 2px 2px;min-width:0}.og-sc-nm{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;text-align:left;border:0;background:none;font:inherit;padding:6px 8px;cursor:pointer;border-radius:8px}.og-sc-nm:hover{background:var(--surface2,#FAF6F3)}.og-sc-nm b{font-size:13px;color:var(--tx1)}.og-sc-nm span{font-size:11.5px;color:var(--tx3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}.og-sc-chip.late .og-sc-nm span{color:var(--red,#C2392B);font-weight:600}.og-sc-ret{flex:none;border:0;border-radius:8px;height:30px;padding:0 11px;font:inherit;font-size:12px;font-weight:800;cursor:pointer;background:var(--burg,#7B1D1D);color:#fff}.og-sc-ret:disabled{opacity:.6}.og-sc-none{font-size:12px;color:var(--tx4,#AE9F99);padding:4px 2px}.og-sc-col.empty .og-sc-h em{opacity:.5}@media(max-width:600px){.og-sc-col.empty{display:none}}.og-sc-more{border:0;background:none;font:inherit;font-size:12px;font-weight:700;color:var(--burg,#7B1D1D);cursor:pointer;padding:4px 2px}.og-seg button:disabled{opacity:.35;cursor:default}',
      '.og-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}',
      /* 주간 보드 */
      '.og-tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
      '.og-search{display:flex;align-items:center;gap:6px;height:38px;padding:0 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--tx3);flex:1;min-width:180px;max-width:260px}',
      '.og-search input{border:none;outline:none;background:none;font:inherit;font-size:13px;color:var(--tx1);flex:1;min-width:0}',
      '.og-chip{height:34px;padding:0 13px;border-radius:17px;border:1px solid var(--border);background:var(--surface);font:inherit;font-size:12.5px;font-weight:600;color:var(--tx2);cursor:pointer}',
      '.og-chip.on{background:var(--burg);border-color:var(--burg);color:#fff}',
      '.og-wk{overflow-x:auto}',
      '.og-wk-in{min-width:700px;display:grid;grid-template-columns:44px repeat(7,minmax(0,1fr))}',
      '.og-wk-absl{font-size:10.5px;font-weight:700;color:#2F4B6E;display:flex;align-items:flex-start;justify-content:center;padding-top:6px}.og-wk-abs{display:flex;flex-wrap:wrap;gap:3px;padding:3px 3px 6px;border-bottom:1px solid var(--border);align-content:flex-start}.og-wk-ab{font:inherit;font-size:11px;font-weight:700;border:none;border-radius:6px;padding:3px 7px;background:#E8EEF6;color:#2F4B6E;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.og-wk-h{height:30px;display:flex;align-items:center;justify-content:center;font-size:12.5px;font-weight:700;color:var(--tx2)}.og-wk-h.today{color:var(--burg)}',
      '.og-wk-hours{position:relative}.og-wk-hours span{position:absolute;right:6px;font-size:10.5px;color:var(--tx3);transform:translateY(-50%);font-variant-numeric:tabular-nums}',
      '.og-wk-col{position:relative;border-left:1px solid var(--border);background-image:linear-gradient(to bottom,var(--border) 1px,transparent 1px)}',
      '.og-wk-col.today{background-color:rgba(123,29,29,.03)}',
      '.og-ev{position:absolute;left:3px;right:3px;border-radius:7px;padding:4px 6px;font-size:11px;line-height:1.3;overflow:hidden;cursor:pointer;border:1px solid #D8C9C5;border-left:3px solid var(--c,#7B1D1D);background:var(--surface);text-align:left;font-family:inherit;color:var(--tx1)}',
      '.og-ev b{display:block;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.og-ev small{color:var(--tx3);font-size:10.5px}',
      '.og-ev.sel{background:var(--burg);border-color:var(--burg);color:#fff}.og-ev.sel small{color:rgba(255,255,255,.8)}',
      '.og-side{display:flex;flex-direction:column;gap:14px}',
      '.og-sp-item{padding:12px 0;border-top:1px solid var(--border)}.og-sp-item:first-of-type{border-top:none}',
      '.og-sp-item .h{display:flex;align-items:center;gap:6px}.og-sp-item .h b{font-size:14px}.og-sp-item .h .d{margin-left:auto;font-size:12px;font-weight:700;color:var(--tx2)}',
      '.og-sp-item p{margin:4px 0 0;font-size:12.5px;color:var(--tx2);line-height:1.55}',
      '.og-sp-item .btns{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}.og-sp-item .btns .og-btn{height:30px;font-size:12px;padding:0 10px}',
      /* 모달 */
      '.og-ov{position:fixed;inset:0;z-index:600;background:rgba(26,16,16,.42);display:flex;align-items:center;justify-content:center;padding:16px}',
      '.og-modal{background:var(--surface);border-radius:18px;width:100%;max-width:680px;max-height:calc(100dvh - 32px);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 60px -20px rgba(40,10,10,.5)}',
      '.og-mh{display:flex;align-items:center;gap:12px;padding:18px 20px;border-bottom:1px solid var(--border)}',
      '.og-mh b{font-size:18px}.og-mh small{display:block;font-size:12px;color:var(--tx3);margin-top:2px}',
      '.og-x{margin-left:auto;width:34px;height:34px;border-radius:10px;border:none;background:var(--surface3);color:var(--tx2);display:flex;align-items:center;justify-content:center;cursor:pointer;flex:none}',
      '.og-mb{padding:18px 20px;overflow-y:auto;display:flex;flex-direction:column;gap:16px}',
      '.og-mf{display:flex;align-items:center;gap:10px;padding:14px 20px;border-top:1px solid var(--border);background:var(--bg);flex-wrap:wrap}',
      '.og-mf .note{flex:1;min-width:180px;font-size:12px;color:var(--tx3);line-height:1.5}',
      '.og-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}',
      '.og-f span{display:block;font-size:11.5px;color:var(--tx3);font-weight:600;margin-bottom:3px}.og-f b{font-size:14px}',
      '.og-box{background:var(--bg);border-radius:12px;padding:12px 14px;font-size:13.5px;line-height:1.6;color:var(--tx1);white-space:pre-wrap;word-break:keep-all;overflow-wrap:anywhere}',
      '.og-box span{display:block;font-size:11.5px;color:var(--tx3);font-weight:600;margin-bottom:3px;white-space:normal}',
      '.og-sec{font-size:14px;font-weight:700;display:flex;align-items:center;gap:8px}.og-sec small{margin-left:auto;font-size:11.5px;font-weight:500;color:var(--tx3)}',
      '.og-slot{display:grid;grid-template-columns:76px 1fr 1fr;gap:10px;align-items:end;padding:10px 0;border-top:1px solid var(--border)}.og-slot:first-child{border-top:none}',
      '.og-slot .d b{font-size:14px;display:block}.og-slot .d small{font-size:11.5px;color:var(--tx3)}',
      '.og-slot .miss{grid-column:2/4;font-size:11.5px;color:#7A4E0B;margin-top:-4px}',
      '.og-in{width:100%;box-sizing:border-box;height:42px;padding:0 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);font:inherit;font-size:15px;font-weight:600;color:var(--tx1);font-variant-numeric:tabular-nums}',
      '.og-in:focus{outline:2px solid var(--burg-l2);border-color:var(--burg)}',
      'textarea.og-in{height:auto;min-height:84px;padding:10px 12px;font-size:14px;font-weight:400;line-height:1.55;resize:vertical}',
      '.og-lab{display:block;font-size:12px;color:var(--tx3);font-weight:600;margin-bottom:4px}',
      '.og-row{display:flex;gap:10px;flex-wrap:wrap}.og-row>*{flex:1;min-width:120px}',
      '.og-radio{display:flex;flex-direction:column;gap:8px}',
      '.og-radio label{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border:1px solid var(--border);border-radius:12px;cursor:pointer;font-size:13.5px}',
      '.og-radio label.on{border-color:var(--burg);background:var(--burg-l)}',
      '.og-radio label small{display:block;font-size:12px;color:var(--tx3);margin-top:2px}',
      '.og-radio input{accent-color:var(--burg);margin-top:3px}',
      '.og-days{display:flex;gap:6px;flex-wrap:wrap}',
      '.og-day{width:38px;height:38px;border-radius:10px;border:1px solid var(--border);background:var(--surface);font:inherit;font-size:13.5px;font-weight:700;color:var(--tx2);cursor:pointer}',
      '.og-day.on{background:var(--burg);border-color:var(--burg);color:#fff}',
      '.og-day.sm{width:26px;height:26px;border-radius:7px;font-size:11.5px;cursor:default;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box}',
      '.og-day.sm.off{background:var(--surface3);border-color:transparent;color:var(--tx4)}',
      '.og-err{font-size:12.5px;color:var(--red);min-height:16px}',
      '.og-hist{font-size:12px;color:var(--tx3);line-height:1.7}',
      '.og-rej{display:flex;gap:10px;align-items:center;background:rgba(185,28,28,.05);border-radius:12px;padding:10px 12px;margin-top:10px;font-size:12.5px;line-height:1.55;color:var(--tx2)}',
      '.og-rej .t{flex:1;min-width:0}.og-rej b{color:var(--tx1)}',
      '.og-toast{position:fixed;left:50%;bottom:calc(90px + env(safe-area-inset-bottom,0px));transform:translate(-50%,20px);opacity:0;z-index:900;background:#2A1A1A;color:#fff;padding:10px 16px;border-radius:12px;font-size:13px;transition:.25s;pointer-events:none;max-width:90vw}',
      '.og-toast.on{opacity:1;transform:translate(-50%,0)}',
      /* 학생 창 */
      '.og-st{position:fixed;inset:0;z-index:550;background:var(--bg);overflow-y:auto}',
      '.og-st-in{max-width:560px;margin:0 auto;padding:calc(10px + env(safe-area-inset-top,0px)) max(16px,env(safe-area-inset-right,0px)) calc(110px + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px));display:flex;flex-direction:column;gap:14px}',
      '.og-st-top{display:flex;align-items:center;gap:8px;height:48px}',
      '.og-st-top h2{margin:0;font-size:19px;flex:1}',
      '.og-ib{width:40px;height:40px;border-radius:12px;border:none;background:transparent;color:var(--tx1);display:flex;align-items:center;justify-content:center;cursor:pointer}',
      '.og-hero{border-radius:20px;padding:18px;color:#fff;background:linear-gradient(150deg,#8E2424,#6A1616);box-shadow:0 14px 30px -16px rgba(106,22,22,.7);display:flex;gap:16px;align-items:center}',
      '.og-hero.next{background:var(--surface);color:var(--tx1);box-shadow:0 0 0 1px rgba(123,29,29,.1),0 8px 20px -14px rgba(110,45,45,.35)}',
      '.og-hero .ring{position:relative;width:88px;height:88px;flex:none}.og-hero .ring div{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}.og-hero .ring small{font-size:10.5px;opacity:.8}.og-hero .ring b{font-size:19px;font-variant-numeric:tabular-nums}',
      '.og-hero .k{font-size:11.5px;font-weight:700;color:#F3C987}.og-hero.next .k{color:#9A6A10}',
      '.og-hero h4{margin:3px 0;font-size:18px}.og-hero p{margin:0;font-size:12.5px;opacity:.88;line-height:1.5}',
      '.og-tlv{display:flex;flex-direction:column}',
      '.og-tlv-i{display:flex;gap:12px;position:relative;padding-bottom:10px}',
      '.og-tlv-i:before{content:"";position:absolute;left:7px;top:20px;bottom:-2px;width:2px;background:var(--surface3)}.og-tlv-i:last-child:before{display:none}',
      '.og-dot{width:16px;height:16px;border-radius:50%;border:2px solid #C9B9B5;background:var(--surface);flex:none;margin-top:14px;box-sizing:border-box;position:relative;z-index:1}',
      '.og-dot.done{background:var(--green);border-color:var(--green)}.og-dot.cur{background:var(--burg);border-color:var(--burg);box-shadow:0 0 0 4px var(--burg-l2)}.og-dot.out{border-color:var(--burg)}',
      '.og-tlv-c{flex:1;min-width:0;background:var(--surface);border-radius:12px;padding:10px 12px;box-shadow:0 0 0 1px rgba(123,29,29,.07)}',
      '.og-tlv-c.out{box-shadow:0 0 0 1.5px var(--burg)}.og-tlv-c.out b{color:var(--burg)}',
      '.og-tlv-c .h{display:flex;align-items:baseline;gap:8px}.og-tlv-c b{font-size:14px;flex:1;min-width:0}.og-tlv-c span{font-size:12px;color:var(--tx3);font-variant-numeric:tabular-nums}.og-tlv-c small{display:block;font-size:11.5px;color:var(--tx3);margin-top:2px}',
      '.og-sc{display:flex;flex-direction:column;gap:8px}',
      '.og-sc .top{display:flex;align-items:flex-start;gap:8px}.og-sc .top b{font-size:16px;flex:1;min-width:0}.og-sc .sub{font-size:12.5px;color:var(--tx3)}',
      '.og-sc .tm{display:flex;gap:22px}.og-sc .tm span{display:block;font-size:11px;color:var(--tx3)}.og-sc .tm b{font-size:14.5px;font-variant-numeric:tabular-nums}.og-sc .tm .o b{color:var(--burg)}',
      '.og-fab{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(18px + env(safe-area-inset-bottom,0px));width:min(528px,calc(100% - 32px));height:52px;border:none;border-radius:16px;background:var(--burg);color:#fff;font:inherit;font-size:15px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;box-shadow:0 12px 26px -12px rgba(106,22,22,.8);z-index:560}',
      '.og-bar.back{background:rgba(27,107,58,.1);border-color:rgba(27,107,58,.35);color:var(--green)}',
      '.og-bar.late{background:var(--red);border-color:var(--red);color:#fff}',
      '.og-kpi.red b{color:var(--red)}',
      '.og-alert{display:flex;gap:14px;align-items:center;flex-wrap:wrap;background:var(--surface);border-radius:16px;padding:14px 16px;box-shadow:0 0 0 1.5px rgba(185,28,28,.45),0 10px 24px -16px rgba(185,28,28,.6)}',
      '.og-alert .ic{width:40px;height:40px;border-radius:12px;background:rgba(185,28,28,.1);color:var(--red);display:flex;align-items:center;justify-content:center;flex:none}',
      '.og-alert .t{flex:1;min-width:200px}.og-alert .t b{font-size:15px}.og-alert .t div{font-size:12.5px;color:var(--tx2);margin-top:2px}',
      '.og-alert .b{display:flex;gap:6px;flex-wrap:wrap}.og-alert .og-btn{height:34px;font-size:12.5px;padding:0 12px}',
      '.og-alert .pen[hidden]{display:none}',
      '.og-alert .pen{display:flex;gap:6px;align-items:center;flex-basis:100%;flex-wrap:wrap;padding-top:4px}.og-alert .pen .og-in{width:auto;height:34px;font-size:13px}',
      '.og-float{position:fixed;left:50%;transform:translateX(-50%);top:calc(10px + env(safe-area-inset-top,0px));z-index:540;display:flex;align-items:center;gap:10px;background:var(--burg);color:#fff;padding:8px 8px 8px 14px;border-radius:16px;box-shadow:0 12px 26px -12px rgba(106,22,22,.8);width:max-content;max-width:calc(100% - 24px);font-size:13px}',
      '.og-float.late{background:var(--red)}',
      '.og-float b{font-weight:700}.og-float button{height:34px;padding:0 12px;border:none;border-radius:11px;background:#fff;color:var(--burg);font:inherit;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}',
      '.og-float .x{background:transparent;color:rgba(255,255,255,.8);padding:0 6px}',
      '.og-vrow .hv2-ck-idle{background:var(--burg-l);color:var(--burg);border-color:transparent}',
      '@media (max-width:1100px){.og-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.og-main{grid-template-columns:1fr}}',
      '@media (max-width:560px){.og-head h2{font-size:22px}.og-ov{padding:0;align-items:flex-end}.og-modal{border-radius:18px 18px 0 0;max-height:94dvh}.og-slot{grid-template-columns:60px 1fr 1fr}}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ---------- 모달 ---------- */
  function modal(html, onMount) {
    css(); closeModal();
    var ov = document.createElement('div'); ov.className = 'og-ov'; ov.id = 'og-ov';
    ov.innerHTML = '<div class="og-modal" role="dialog" aria-modal="true">' + html + '</div>';
    ov.addEventListener('click', function (e) { if (e.target === ov || e.target.closest('[data-og-close]')) closeModal(); });
    document.body.appendChild(ov);
    if (onMount) onMount(ov);
    return ov;
  }
  function closeModal() { var o = document.getElementById('og-ov'); if (o) o.remove(); }

  /* =====================================================
   *  신청서 (학생 · 선생님 대신 등록 공용)
   * ===================================================== */
  function openForm(opts) {
    opts = opts || {};
    var r = opts.req || null, asStaff = !!opts.staff, mode = opts.mode || (r ? 'resubmit' : 'new');
    var st = { kind: r ? r.kind : 'regular', days: {}, same: true, travel: r ? (r.travelMin != null ? r.travelMin : 20) : 20 };
    if (r) (r.slots || []).forEach(function (x) { st.days[x.dow] = { s: x.s, e: x.e }; });
    var s0 = r && r.slots && r.slots[0] || {};
    if (r && r.kind === 'regular' && !sameTimes(r)) st.same = false;
    var t = today();
    var title = mode === 'edit' ? (r.studentName || '') + ' · 일정 변경' : mode === 'change' ? '일정 변경 신청' : r ? '고쳐서 다시 신청' : (asStaff ? (opts.studentName + ' · 대신 등록') : '학원·외출 신청');
    var sub = mode === 'edit' ? '고친 내용이 바로 확정되고 학생·학부모에게 알려요' : mode === 'change' ? '선생님이 승인하면 지금 일정이 새 일정으로 바뀌어요' : asStaff ? '선생님이 등록하면 바로 승인돼요' : '선생님이 확인하고 외출 시간을 정해 줘요';
    var goTxt = mode === 'edit' ? '변경 저장' : mode === 'change' ? '변경 신청하기' : r ? '다시 신청하기' : (asStaff ? '등록하기' : '신청하기');
    var html = '<div class="og-mh"><div><b>' + esc(title) + '</b><small>' + sub + '</small></div><button class="og-x" data-og-close aria-label="닫기">' + ico('x', 18) + '</button></div>'
      + '<div class="og-mb">'
      + (r && r.reject && mode === 'resubmit' ? '<div class="og-rej"><div class="t"><b>' + esc(r.reject.by === 'parent' ? (r.reject.byName || '학부모님') : tName(r.reject.byName)) + ':</b> ' + esc(r.reject.reason) + '</div></div>' : '')
      + '<div><span class="og-lab">종류</span><div class="og-seg" id="ogf-kind" style="width:max-content"><button type="button" data-k="regular">정기 학원</button><button type="button" data-k="once">하루 외출·조퇴</button><button type="button" data-k="absent">결석·여행</button></div></div>'
      + '<div class="og-row"><div><label class="og-lab" for="ogf-ac" id="ogf-acl">학원 이름</label><input class="og-in" id="ogf-ac" maxlength="40" value="' + esc(r ? r.academy : '') + '" placeholder="예: 탑클래스학원" style="font-weight:500;font-size:14px"></div>'
      + '<div><label class="og-lab" for="ogf-sb" id="ogf-sbl">과목·내용</label><input class="og-in" id="ogf-sb" maxlength="40" value="' + esc(r ? r.subject : '') + '" placeholder="예: 수학 미적분 선행" style="font-weight:500;font-size:14px"></div></div>'
      + '<div id="ogf-reg"><span class="og-lab">요일</span><div class="og-days" id="ogf-days">' + ORDER.map(function (d) { return '<button type="button" class="og-day" data-d="' + d + '">' + DOW[d] + '</button>'; }).join('') + '</div>'
      + '<label style="display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--tx2);margin-top:10px;cursor:pointer"><input type="checkbox" id="ogf-same" ' + (st.same ? 'checked' : '') + ' style="accent-color:var(--burg)">요일마다 수업 시간이 같아요</label>'
      + '<div id="ogf-times" style="margin-top:8px"></div>'
      + '<div class="og-row" style="margin-top:10px"><div><label class="og-lab" for="ogf-sd">시작일</label><input type="date" class="og-in" id="ogf-sd" value="' + esc(mode === 'change' && r && r.startDate < t ? t : (r && r.startDate || t)) + '"></div><div><label class="og-lab" for="ogf-ed">종료일 (모르면 비워 두세요)</label><input type="date" class="og-in" id="ogf-ed" value="' + esc(r && r.endDate || '') + '"></div></div></div>'
      + '<div id="ogf-once"><div class="og-row"><div><label class="og-lab" for="ogf-dt">날짜</label><input type="date" class="og-in" id="ogf-dt" value="' + esc(r && r.date || t) + '" min="' + t + '"></div>'
      + '<div><label class="og-lab" for="ogf-os" id="ogf-osl">나가는 시각</label><input type="time" class="og-in" id="ogf-os" value="' + esc(s0.s || '') + '"></div><div id="ogf-oew"><label class="og-lab" for="ogf-oe">돌아오는 시각</label><input type="time" class="og-in" id="ogf-oe" value="' + esc(r && r.early ? '' : (s0.e || '')) + '"></div></div>'
      + '<label style="display:flex;align-items:center;gap:6px;font-size:13px;color:var(--tx2);margin-top:10px;cursor:pointer"><input type="checkbox" id="ogf-early" ' + (r && r.early ? 'checked' : '') + ' style="accent-color:var(--burg)">오늘은 돌아오지 않아요 <span style="color:var(--tx3)">(조퇴 · 일찍 하원)</span></label></div>'
      + '<div id="ogf-abs"><div class="og-row"><div><label class="og-lab" for="ogf-as">첫날</label><input type="date" class="og-in" id="ogf-as" value="' + esc(r && r.kind === 'absent' ? r.startDate : t) + '"></div><div><label class="og-lab" for="ogf-ae">마지막 날</label><input type="date" class="og-in" id="ogf-ae" value="' + esc(r && r.kind === 'absent' ? (r.endDate || r.startDate) : t) + '"></div></div><div style="font-size:12.5px;color:var(--tx3);margin-top:6px" id="ogf-absn"></div></div>'
      + '<div style="max-width:200px" id="ogf-trw"><label class="og-lab" for="ogf-tr">이동 시간 (편도, 분)</label><input type="number" class="og-in" id="ogf-tr" min="0" max="120" step="5" value="' + st.travel + '"></div>'
      + '<div><label class="og-lab" for="ogf-rs">사유</label><textarea class="og-in" id="ogf-rs" maxlength="400" placeholder="예: 겨울방학 동안 수학 선행 수업을 들어요. 학원까지 버스로 15분 걸려요.">' + esc(r ? r.reason : '') + '</textarea></div>'
      + '<div class="og-err" id="ogf-err" role="alert"></div>'
      + '</div><div class="og-mf"><div class="note" id="ogf-note"></div><button class="og-btn ghost" data-og-close>취소</button><button class="og-btn pri" id="ogf-go">' + goTxt + '</button></div>';
    modal(html, function (ov) {
      var $ = function (id) { return ov.querySelector('#' + id); };
      function timesRow(key, label, v) {
        return '<div class="og-row" style="align-items:center;margin-top:6px"><span style="flex:0 0 56px;min-width:0;font-size:13px;font-weight:700;color:var(--tx2)">' + label + '</span>'
          + '<input type="time" class="og-in" data-ts="' + key + '" value="' + esc(v.s || '') + '" aria-label="' + label + ' 수업 시작"><span style="flex:0 0 auto;min-width:0;color:var(--tx3)">–</span><input type="time" class="og-in" data-te="' + key + '" value="' + esc(v.e || '') + '" aria-label="' + label + ' 수업 끝"></div>';
      }
      function readTimes() {
        ov.querySelectorAll('[data-ts]').forEach(function (i) { var k = i.getAttribute('data-ts'); if (k === 'all') { Object.keys(st.days).forEach(function (d) { st.days[d].s = i.value; }); st.all = st.all || {}; st.all.s = i.value; } else if (st.days[k]) st.days[k].s = i.value; });
        ov.querySelectorAll('[data-te]').forEach(function (i) { var k = i.getAttribute('data-te'); if (k === 'all') { Object.keys(st.days).forEach(function (d) { st.days[d].e = i.value; }); st.all = st.all || {}; st.all.e = i.value; } else if (st.days[k]) st.days[k].e = i.value; });
      }
      function draw() {
        ov.querySelectorAll('#ogf-kind button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-k') === st.kind); });
        $('ogf-reg').style.display = st.kind === 'regular' ? '' : 'none';
        $('ogf-once').style.display = st.kind === 'once' ? '' : 'none';
        var early = st.kind === 'once' && $('ogf-early').checked;
        $('ogf-oew').style.display = early ? 'none' : '';
        $('ogf-osl').textContent = early ? '하원(나가는) 시각' : '나가는 시각';
        $('ogf-abs').style.display = st.kind === 'absent' ? '' : 'none';
        $('ogf-acl').textContent = st.kind === 'regular' ? '학원 이름' : st.kind === 'absent' ? '무슨 일정인가요' : '어디에 가나요';
        $('ogf-ac').placeholder = st.kind === 'regular' ? '예: 탑클래스학원' : st.kind === 'absent' ? '예: 가족 여행, 대회 참가' : early ? '예: 병원 진료, 집안 행사' : '예: 병원 진료, 가족 행사';
        $('ogf-sbl').textContent = st.kind === 'regular' ? '과목·내용' : st.kind === 'absent' ? '장소·자세한 내용 (선택)' : '자세한 내용 (선택)';
        $('ogf-sb').placeholder = st.kind === 'regular' ? '예: 수학 미적분 선행' : st.kind === 'absent' ? '예: 제주도 3박 4일' : '예: 진료 후 바로 복귀';
        $('ogf-rs').placeholder = early ? '예: 병원 진료가 있어 오늘은 4시에 먼저 하원해요.' : st.kind === 'absent' ? '예: 가족 여행으로 이 기간에는 스터디카페에 나오지 못해요.' : '예: 겨울방학 동안 수학 선행 수업을 들어요. 학원까지 버스로 15분 걸려요.';
        absN();
        $('ogf-trw').style.display = st.kind === 'regular' ? '' : 'none';
        ov.querySelectorAll('#ogf-days .og-day').forEach(function (b) { b.classList.toggle('on', !!st.days[b.getAttribute('data-d')]); b.setAttribute('aria-pressed', !!st.days[b.getAttribute('data-d')]); });
        var keys = ORDER.filter(function (d) { return st.days[d]; });
        var box = $('ogf-times');
        if (!keys.length) box.innerHTML = '<div style="font-size:12.5px;color:var(--tx3)">학원 가는 요일을 눌러 주세요</div>';
        else if (st.same) { var v = st.days[keys[0]]; box.innerHTML = timesRow('all', '수업', v); }
        else box.innerHTML = keys.map(function (d) { return timesRow(String(d), DOW[d] + '요일', st.days[d]); }).join('');
        var note = mode === 'edit' ? '' : (st.kind === 'once' || st.kind === 'absent') && !asStaff ? ((me().profile || {}).parents || []).length ? '하루 외출은 학부모님이 확인한 뒤 선생님이 승인해요' : '' : (st.kind === 'regular' && !asStaff ? '선생님이 승인하면 학부모님께도 알려요' : '');
        $('ogf-note').textContent = note;
      }
      function absN() { var a = $('ogf-as').value, b = $('ogf-ae').value; $('ogf-absn').textContent = a && b && b >= a ? '종일 결석 ' + absDays({ startDate: a, endDate: b }) + '일 · 이 기간엔 플래너 미제출 벌점이 없어요' : ''; }
      $('ogf-as').addEventListener('change', function () { if ($('ogf-ae').value < this.value) $('ogf-ae').value = this.value; absN(); });
      $('ogf-ae').addEventListener('change', absN);
      $('ogf-early').addEventListener('change', function () { draw(); });
      if (mode === 'edit' || mode === 'change') ov.querySelectorAll('#ogf-kind button').forEach(function (b) { if (b.getAttribute('data-k') !== st.kind) b.disabled = true; });
      ov.querySelector('#ogf-kind').addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (!b) return; readTimes(); st.kind = b.getAttribute('data-k'); draw(); });
      ov.querySelector('#ogf-days').addEventListener('click', function (e) {
        var b = e.target.closest('[data-d]'); if (!b) return; readTimes();
        var d = b.getAttribute('data-d');
        if (st.days[d]) delete st.days[d];
        else { var ks = Object.keys(st.days); var base = ks.length ? st.days[ks[0]] : (st.all || { s: '', e: '' }); st.days[d] = { s: base.s, e: base.e }; }
        draw();
      });
      $('ogf-same').addEventListener('change', function () { readTimes(); st.same = this.checked; if (st.same) { var ks = ORDER.filter(function (d) { return st.days[d]; }); if (ks.length) ks.forEach(function (d) { st.days[d] = { s: st.days[ks[0]].s, e: st.days[ks[0]].e }; }); } draw(); });
      draw();
      $('ogf-go').addEventListener('click', function () {
        readTimes();
        var err = $('ogf-err'); err.textContent = '';
        var ac = $('ogf-ac').value.trim(), sb = $('ogf-sb').value.trim(), rs = $('ogf-rs').value.trim();
        var travel = Math.max(0, Math.min(120, parseInt($('ogf-tr').value, 10) || 0));
        if (!ac) { err.textContent = st.kind === 'regular' ? '학원 이름을 적어 주세요.' : st.kind === 'absent' ? '무슨 일정인지 적어 주세요.' : '어디에 가는지 적어 주세요.'; return; }
        var slots = [], data;
        if (st.kind === 'regular') {
          var ks = ORDER.filter(function (d) { return st.days[d]; });
          if (!ks.length) { err.textContent = '요일을 하나 이상 골라 주세요.'; return; }
          for (var i = 0; i < ks.length; i++) { var v = st.days[ks[i]]; if (!v.s || !v.e || toM(v.e) <= toM(v.s)) { err.textContent = (st.same ? '' : DOW[ks[i]] + '요일 ') + '수업 시간을 확인해 주세요.'; return; } slots.push({ dow: +ks[i], s: v.s, e: v.e, outS: fromM(toM(v.s) - travel), outE: fromM(toM(v.e) + travel) }); }
          var sd = $('ogf-sd').value, ed = $('ogf-ed').value;
          if (!sd) { err.textContent = '시작일을 골라 주세요.'; return; }
          if (ed && ed < sd) { err.textContent = '종료일이 시작일보다 빨라요.'; return; }
          data = { kind: 'regular', academy: ac, subject: sb, slots: slots, startDate: sd, endDate: ed || null, date: null, travelMin: travel };
        } else if (st.kind === 'absent') {
          var as = $('ogf-as').value, ae = $('ogf-ae').value;
          if (!as || !ae) { err.textContent = '첫날과 마지막 날을 골라 주세요.'; return; }
          if (ae < as) { err.textContent = '마지막 날이 첫날보다 빨라요.'; return; }
          if (ae < today() && !asStaff) { err.textContent = '지난 날짜는 신청할 수 없어요.'; return; }
          if (absDays({ startDate: as, endDate: ae }) > 60) { err.textContent = '한 번에 60일까지 신청할 수 있어요.'; return; }
          data = { kind: 'absent', academy: ac, subject: sb, slots: [], startDate: as, endDate: ae, date: null, travelMin: 0 };
        } else {
          var dt = $('ogf-dt').value, os = $('ogf-os').value, oe = $('ogf-oe').value;
          var ea = $('ogf-early').checked;
          if (!dt) { err.textContent = '날짜를 골라 주세요.'; return; }
          if (ea) { if (!os) { err.textContent = '나가는(하원) 시각을 골라 주세요.'; return; } oe = EARLY_END; }
          else if (!os || !oe || toM(oe) <= toM(os)) { err.textContent = '나가는 시각과 돌아오는 시각을 확인해 주세요.'; return; }
          if (dt < today() && !asStaff) { err.textContent = '지난 날짜는 신청할 수 없어요.'; return; }
          data = { kind: 'once', academy: ac, subject: sb, slots: [{ dow: dowOf(dt), s: os, e: oe, outS: os, outE: oe }], startDate: null, endDate: null, date: dt, travelMin: 0, early: ea };
        }
        if (!rs) { err.textContent = '사유를 적어 주세요.'; return; }
        data.reason = rs;
        var btn = this; btn.disabled = true;
        (opts.onSubmit || submitStudent)(data, r, opts).then(function (msg) { closeModal(); if (msg) toast(msg); })
          .catch(function (e) { btn.disabled = false; err.textContent = e.message || String(e); });
      });
    });
  }

  /* 학생이 내는 신청 / 다시 신청 */
  function submitStudent(data, prev) {
    var f = F(), m = me(), p = m.profile || {};
    var parents = p.parents || [];
    var needParent = (data.kind === 'once' || data.kind === 'absent') && parents.length > 0;
    // 같은 사유 재신청 불가 확인
    var bk = blockKey(data.kind, data.academy);
    var blocked = (O.mine || []).filter(function (x) { return x.status === 'rejected' && x.reject && x.reject.mode === 'blocked' && !x.reject.unblocked && blockKey(x.kind, x.academy) === bk && (!prev || x.id !== prev.id); })[0];
    if (blocked) return Promise.reject(new Error('이 신청은 같은 내용으로 다시 낼 수 없어요. 선생님과 상담한 뒤 신청해 주세요.'));
    var doc = Object.assign({}, data, {
      status: needParent ? 'parent' : 'pending', needParent: needParent, parentOk: null, updatedAt: f.serverTimestamp()
    });
    var job;
    if (prev) {
      var h = (prev.history || []).concat([hist('고쳐서 다시 신청')]);
      job = f.updateDoc(f.doc(f.db, 'outingRequests', prev.id), Object.assign(doc, { history: h, prevReject: prev.reject || null, reject: null }));
    } else {
      job = f.addDoc(f.collection(f.db, 'outingRequests'), Object.assign(doc, {
        branch: m.branch, studentUid: m.uid, studentName: p.name || '', studentGrade: p.grade || '',
        by: { uid: m.uid, role: 'student', name: p.name || '' }, reject: null, history: [hist('신청')], createdAt: f.serverTimestamp()
      }));
    }
    return job.then(function () {
      var what = data.kind === 'once' ? mdDow(data.date) + ' ' + data.academy : data.academy + ' (' + daysTxt(data) + ')';
      if (needParent) { push(parents, data.kind === 'absent' ? '자녀 결석 일정 확인이 필요해요' : '자녀 외출 확인이 필요해요', (p.name || '자녀') + ' · ' + what + (data.kind === 'absent' ? ' 결석을 신청했어요' : ' 외출을 신청했어요')); return '학부모님 확인을 기다리고 있어요'; }
      if (data.kind === 'regular' && parents.length) push(parents, '자녀가 학원 일정을 신청했어요', (p.name || '자녀') + ' · ' + what);
      staffUids().then(function (u) { push(u, '외출 신청이 들어왔어요', (p.name || '학생') + ' · ' + what); });
      return '신청했어요. 선생님이 확인하면 알려 드려요';
    });
  }

  /* 학생: 승인된 일정 변경 신청 — 새 신청서(replaces)로 내고, 선생님이 승인하면 지금 일정이 새 일정으로 바뀜 */
  function submitChange(data, prev) {
    var f = F(), m = me(), p = m.profile || {};
    var parents = p.parents || [];
    var needParent = (data.kind === 'once' || data.kind === 'absent') && parents.length > 0;
    if ((O.mine || []).some(function (x) { return x.replaces === prev.id && (x.status === 'pending' || x.status === 'parent'); })) return Promise.reject(new Error('이 일정은 이미 변경 신청 중이에요. 선생님 확인을 기다려 주세요.'));
    var doc = Object.assign({}, data, {
      status: needParent ? 'parent' : 'pending', needParent: needParent, parentOk: null, replaces: prev.id,
      branch: m.branch, studentUid: m.uid, studentName: p.name || '', studentGrade: p.grade || '',
      by: { uid: m.uid, role: 'student', name: p.name || '' }, reject: null, history: [hist('일정 변경 신청')], createdAt: f.serverTimestamp(), updatedAt: f.serverTimestamp()
    });
    return f.addDoc(f.collection(f.db, 'outingRequests'), doc).then(function () {
      var what = data.academy + ' · ' + daysTxt(data);
      if (needParent) { push(parents, '자녀 일정 변경 확인이 필요해요', (p.name || '자녀') + ' · ' + what); return '학부모님 확인을 기다리고 있어요'; }
      staffUids().then(function (u) { push(u, '일정 변경 신청이 들어왔어요', (p.name || '학생') + ' · ' + what); });
      return '변경 신청했어요. 선생님이 승인하면 새 일정으로 바뀌어요';
    });
  }
  /* 선생님: 승인된 일정 바로 고치기 */
  function submitStaffEdit(data, prev) {
    var f = F(), m = me(), p = m.profile || {};
    var doc = Object.assign({}, data, { status: 'approved', decidedBy: m.uid, decidedByName: p.name || '', decidedAt: f.serverTimestamp(), updatedAt: f.serverTimestamp(),
      history: (prev.history || []).concat([hist('선생님이 일정 변경 (전: ' + dc(prev) + ')')]) });
    return f.updateDoc(f.doc(f.db, 'outingRequests', prev.id), doc).then(function () {
      withParents(prev.studentUid).then(function (us) { push(us, '학원·외출 일정이 바뀌었어요', data.academy + ' · ' + daysTxt(data) + (data.kind === 'absent' ? '' : ' ' + outTxt(data))); });
      return '일정을 바꿨어요';
    });
  }
  /* 변경 신청이 승인되면 이전 일정을 끝냄 */
  function retireOld(newReq) {
    var old = O.reqs.filter(function (x) { return x.id === newReq.replaces; })[0];
    if (!old || old.status !== 'approved') return Promise.resolve();
    var f = F(), upd = { updatedAt: f.serverTimestamp(), history: (old.history || []).concat([hist('변경 신청 승인 → 새 일정으로 바뀜')]) };
    var y = old.kind === 'regular' && newReq.startDate ? addD(newReq.startDate, -1) : null;
    if (y && old.startDate && y >= old.startDate) { upd.endDate = old.endDate && old.endDate < y ? old.endDate : y; if (upd.endDate < today()) upd.status = 'ended'; /* 새 일정이 나중에 시작하면 그 전날까지는 지금 일정 그대로 */ }
    else upd.status = 'cancelled';
    return f.updateDoc(f.doc(f.db, 'outingRequests', old.id), upd);
  }

  /* 선생님 '결석 처리' — 당일 아파서 못 온 학생 등. 바로 승인된 결석으로 등록(외출 알림·미복귀·자동 벌점에서 빠짐) */
  var ABS_WHY = ['아파서', '병원 진료', '집안 사정', '학교 행사', '기타'];
  function absentQuick(s) {
    if (!s || !s.uid) return;
    var td = today();
    var dup = (O.reqs || []).filter(function (r) { return r.studentUid === s.uid && absOn(r, td); })[0];
    var html = '<div class="og-mh"><div><b>' + esc(s.name || '') + ' · 결석 처리</b><small>선생님이 등록하면 바로 결석으로 처리돼요 · 학부모님께도 알려요</small></div><button class="og-x" data-og-close aria-label="닫기">' + ico('x', 18) + '</button></div>'
      + '<div class="og-mb">'
      + (dup ? '<div class="og-box" style="background:#FBF6EC">오늘은 이미 결석으로 등록돼 있어요 · ' + esc(dup.academy || '') + ' (' + esc(absTxt(dup)) + ')</div>' : '')
      + '<div><span class="og-lab">사유</span><div class="og-seg" id="oga-why" style="flex-wrap:wrap;width:auto">' + ABS_WHY.map(function (w, i) { return '<button type="button" data-w="' + esc(w) + '" class="' + (i === 0 ? 'on' : '') + '">' + esc(w) + '</button>'; }).join('') + '</div></div>'
      + '<div id="oga-etc" style="display:none"><label class="og-lab" for="oga-et">무슨 일인가요</label><input class="og-in" id="oga-et" maxlength="40" placeholder="예: 가족 행사" style="font-weight:500;font-size:14px"></div>'
      + '<div class="og-row"><div><label class="og-lab" for="oga-s">첫날</label><input type="date" class="og-in" id="oga-s" value="' + td + '"></div><div><label class="og-lab" for="oga-e">마지막 날</label><input type="date" class="og-in" id="oga-e" value="' + td + '"></div></div>'
      + '<div><label class="og-lab" for="oga-m">메모 (선택)</label><input class="og-in" id="oga-m" maxlength="80" placeholder="예: 어머님께 전화로 연락받음, 감기 몸살" style="font-weight:500;font-size:14px"></div>'
      + '<div id="oga-err" style="color:var(--red);font-size:12.5px;min-height:16px"></div></div>'
      + '<div class="og-mf"><div class="note">결석한 날은 외출·미복귀 알림이 가지 않고, 그날 과제 미제출 같은 자동 벌점도 빠져요(이미 붙은 것도 지워요)</div><button class="og-btn" data-og-close>닫기</button><button class="og-btn pri" id="oga-go">결석 처리</button></div>';
    modal(html, function (ov) {
      var $ = function (id) { return ov.querySelector('#' + id); }, why = ABS_WHY[0];
      ov.querySelectorAll('#oga-why button').forEach(function (b) { b.onclick = function () { why = b.getAttribute('data-w'); ov.querySelectorAll('#oga-why button').forEach(function (x) { x.classList.toggle('on', x === b); }); $('oga-etc').style.display = why === '기타' ? '' : 'none'; }; });
      $('oga-go').onclick = function () {
        var err = $('oga-err'), a = $('oga-s').value, e = $('oga-e').value, memo = $('oga-m').value.trim(), w = why === '기타' ? $('oga-et').value.trim() : why;
        err.textContent = '';
        if (!w) { err.textContent = '무슨 일인지 적어 주세요.'; return; }
        if (!a || !e) { err.textContent = '첫날과 마지막 날을 골라 주세요.'; return; }
        if (e < a) { err.textContent = '마지막 날이 첫날보다 빨라요.'; return; }
        if (absDays({ startDate: a, endDate: e }) > 60) { err.textContent = '한 번에 60일까지 등록할 수 있어요.'; return; }
        var btn = this; btn.disabled = true;
        var data = { kind: 'absent', academy: w, subject: memo, slots: [], startDate: a, endDate: e, date: null, travelMin: 0, reason: w + (memo ? ' · ' + memo : '') + ' (선생님 결석 처리)' };
        submitStaff(data, null, { studentUid: s.uid, studentName: s.name || '', studentGrade: s.grade || '' })
          .then(function () { return clearAutoPen(s.uid, a, e); })
          .then(function (n) { closeModal(); toast(n ? '결석으로 처리했어요 · 그날 자동 벌점 ' + n + '건도 지웠어요' : '결석으로 처리했어요'); })
          .catch(function (x) { btn.disabled = false; err.textContent = (x && x.message) || String(x); });
      };
    });
  }
  /* 결석으로 처리한 날에 이미 붙은 자동 벌점(과제 미제출 등)은 지움 — 선생님이 직접 준 벌점은 그대로 */
  function clearAutoPen(uid, a, e) {
    var f = F();
    return f.getDocs(f.query(f.collection(f.db, 'points'), f.where('studentUid', '==', uid))).then(function (sn) {
      var del = sn.docs.filter(function (d) {
        var x = d.data(); if (x.type !== 'minus') return false;
        var day = x.autoPen ? x.pday : (/^플래너 미제출 \((\d{4}-\d\d-\d\d)\) \(자동\)$/.exec(x.reason || '') || [])[1];
        return day && day >= a && day <= e;
      });
      return Promise.all(del.map(function (d) { return f.deleteDoc(d.ref); })).then(function () { return del.length; });
    }).catch(function () { return 0; });
  }
  /* 선생님 대신 등록 → 바로 승인 */
  function submitStaff(data, prev, opts) {
    var f = F(), m = me(), p = m.profile || {};
    var doc = Object.assign({}, data, {
      branch: m.branch, studentUid: opts.studentUid, studentName: opts.studentName, studentGrade: opts.studentGrade || '',
      status: 'approved', needParent: false, parentOk: null, reject: null,
      by: { uid: m.uid, role: p.role, name: p.name || '' }, decidedBy: m.uid, decidedByName: p.name || '', decidedAt: f.serverTimestamp(),
      history: [hist('선생님이 대신 등록·승인')], createdAt: f.serverTimestamp(), updatedAt: f.serverTimestamp()
    });
    return f.addDoc(f.collection(f.db, 'outingRequests'), doc).then(function () {
      withParents(opts.studentUid).then(function (us) { push(us, '학원·외출 일정이 등록됐어요', data.academy + ' · ' + (data.kind === 'once' ? mdDow(data.date) : daysTxt(data)) + ' ' + outTxt(data)); });
      return '등록하고 승인했어요';
    });
  }

  /* =====================================================
   *  선생님: 검토 (승인 · 반려)
   * ===================================================== */
  function openReview(id) {
    var r = O.reqs.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    var slots = (r.slots || []).map(function (x) { return Object.assign({}, x, { outS: x.outS || x.s, outE: x.outE || x.e }); });
    slots.sort(function (a, b) { return ORDER.indexOf(a.dow) - ORDER.indexOf(b.dow); });
    var canDecide = r.status === 'pending' || r.status === 'parent';
    var waitParent = r.status === 'parent';
    var who = r.by && r.by.role === 'parent' ? '학부모(' + esc(r.by.name) + ')' : r.by && (r.by.role === 'teacher' || r.by.role === 'master') ? esc(r.by.name) + ' 선생님' : '학생';
    var oldR = r.replaces ? O.reqs.filter(function (x) { return x.id === r.replaces; })[0] : null;
    var isAbs = r.kind === 'absent';
    var pState = r.kind === 'once' || isAbs ? (r.parentOk ? '학부모 확인 완료(' + esc(r.parentOk.name || '') + ')' : r.needParent ? '학부모 확인 대기 중' : (r.by && r.by.role === 'parent' ? '학부모 신청이라 확인 필요 없음' : '연결된 학부모 계정 없음')) : '정기 학원 · 학부모에게는 알림만';
    var html = '<div class="og-mh"><div class="og-av lg">' + esc((r.studentName || '?').slice(0, 1)) + '</div><div style="min-width:0"><b>' + esc(r.studentName) + '</b> <span style="font-size:12.5px;color:var(--tx3)">' + esc(gradeShort(r.studentGrade)) + '</span> <span class="og-tag ' + (r.kind === 'once' ? 'once' : isAbs ? 'abs' : 'kd') + '">' + kindName(r) + '</span> ' + (r.replaces ? '<span class="og-tag gd">변경 신청</span> ' : '') + tag(r.status)
      + '<small>' + who + ' 신청 · ' + ago(r.createdAt) + ' · ' + pState + '</small></div><button class="og-x" data-og-close aria-label="닫기">' + ico('x', 18) + '</button></div>'
      + '<div class="og-mb">'
      + (oldR ? '<div class="og-box" style="background:#FBF6EC"><span>지금 일정 (승인하면 이 일정이 새 일정으로 바뀌어요)</span>' + esc(oldR.academy) + ' · ' + esc(dc(oldR)) + (oldR.kind === 'absent' ? '' : ' · 외출 ' + esc(outTxt(oldR))) + '</div>' : '')
      + '<div class="og-grid"><div class="og-f"><span>' + (isAbs ? '일정' : r.kind === 'once' ? '장소' : '학원') + '</span><b>' + esc(r.academy) + '</b></div>'
      + (r.subject ? '<div class="og-f"><span>' + (r.kind === 'regular' ? '과목' : '내용') + '</span><b>' + esc(r.subject) + '</b></div>' : '')
      + '<div class="og-f"><span>' + (isAbs ? '결석 기간' : r.kind === 'once' ? '날짜 · 시간' : '요일 · 수업') + '</span><b>' + esc(dc(r)) + '</b></div>'
      + (r.kind === 'regular' ? '<div class="og-f"><span>기간</span><b>' + md(r.startDate) + ' ~ ' + (r.endDate ? md(r.endDate) : '종료일 없음') + '</b></div>' : '') + '</div>'
      + '<div class="og-box"><span>사유</span>' + esc(r.reason) + '</div>'
      + (r.prevReject ? '<div class="og-rej"><div class="t"><b>지난 반려 (' + esc(r.prevReject.byName || '') + '):</b> ' + esc(r.prevReject.reason) + '</div></div>' : '')
      + (canDecide && isAbs ? '<div class="og-box"><span>확인</span>종일 결석이라 정할 외출 시간이 없어요. 승인하면 이 기간 학생 현황·외출 관리에 결석으로 보이고, 플래너 미제출 벌점이 생기지 않아요.</div>' : '')
      + (canDecide && !isAbs ? '<div><div class="og-sec">외출 시간 정하기<small>' + (r.kind === 'regular' ? '수업 시간 + 이동 ' + (r.travelMin || 0) + '분으로 미리 채웠어요' : '신청한 시간 그대로 채웠어요') + '</small></div>'
        + '<div id="ogr-slots" style="margin-top:6px">' + slots.map(function (x, i) {
          return '<div class="og-slot"><div class="d"><b>' + (r.kind === 'once' ? md(r.date) : DOW[x.dow] + '요일') + '</b><small>수업 ' + x.s + '–' + x.e + '</small></div>'
            + '<div><label class="og-lab" for="ogr-s' + i + '">나가는 시각</label><input type="time" class="og-in" id="ogr-s' + i + '" data-i="' + i + '" data-k="outS" value="' + x.outS + '"></div>'
            + (isEarly(r) ? '<div><span class="og-lab">돌아오는 시각</span><div class="og-in" style="display:flex;align-items:center;color:var(--tx3)">복귀 없음 · 조퇴</div></div>' : '<div><label class="og-lab" for="ogr-e' + i + '">돌아오는 시각</label><input type="time" class="og-in" id="ogr-e' + i + '" data-i="' + i + '" data-k="outE" value="' + x.outE + '"></div>')
            + '<div class="miss" data-miss="' + i + '"></div></div>';
        }).join('') + '</div>'
        + (r.kind === 'regular' && slots.length > 1 ? '<button type="button" class="og-btn soft" id="ogr-copy" style="height:32px;font-size:12px;margin-top:4px">첫 요일 시간을 모든 요일에 똑같이</button>' : '') + '</div>' : '')
      + (canDecide ? '<div id="ogr-rej" hidden><div class="og-sec" style="margin-bottom:8px">반려하기</div>'
        + '<label class="og-lab" for="ogr-rs">반려 사유 (학생·학부모에게 보여요)</label><textarea class="og-in" id="ogr-rs" maxlength="300" placeholder="예: 금요일 7·8교시는 모의고사 풀이라 빠질 수 없어요. 다른 요일로 신청해 주세요."></textarea>'
        + '<div class="og-radio" style="margin-top:10px" id="ogr-mode"><label class="on"><input type="radio" name="ogr-mode" value="resubmit" checked><span>고쳐서 다시 신청할 수 있어요<small>학생·학부모가 내용을 고쳐 이 신청서를 다시 올려요</small></span></label>'
        + '<label><input type="radio" name="ogr-mode" value="blocked"><span>같은 내용으로는 다시 신청할 수 없어요<small>상담 후 선생님이 풀어 줄 때까지 같은 학원·외출은 신청이 막혀요</small></span></label></div></div>'
        : (r.status === 'approved' && !isAbs ? '<div class="og-grid"><div class="og-f"><span>확정된 외출 시간</span><b>' + esc(outTxt(r)) + '</b></div><div class="og-f"><span>승인</span><b>' + esc(r.decidedByName || '') + ' · ' + ago(r.decidedAt) + '</b></div></div>' : '')
        + (r.reject ? '<div class="og-rej"><div class="t"><b>반려 (' + esc(r.reject.byName || '') + ', ' + (r.reject.mode === 'blocked' ? '재신청 불가' + (r.reject.unblocked ? ' → 풀어 줌' : '') : '재신청 가능') + '):</b> ' + esc(r.reject.reason) + '</div></div>' : ''))
      + ((r.history || []).length ? '<div class="og-hist">' + r.history.slice(-6).map(function (h) { var d = new Date(h.at); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ' · ' + esc(h.what) + (h.by ? ' · ' + esc(h.by) : ''); }).join('<br>') + '</div>' : '')
      + '<div class="og-err" id="ogr-err" role="alert"></div></div>'
      + '<div class="og-mf"><div class="note" id="ogr-note">' + (canDecide ? (waitParent ? '학부모님이 아직 확인하지 않았어요. 확인 후에 승인할 수 있어요.' : '승인하면 학생' + (r.kind === 'regular' || isAbs ? '·학부모' : '') + '에게 알림이 가요') : (r.status === 'approved' ? '승인된 일정도 [일정 변경]으로 고칠 수 있어요' : '')) + '</div>'
      + (canDecide ? '<button class="og-btn" id="ogr-rejb">반려…</button><button class="og-btn pri" id="ogr-ok"' + (waitParent ? ' disabled' : '') + '>' + (isAbs ? '결석 승인' : r.replaces ? '이 시간으로 변경 승인' : '이 시간으로 승인') + '</button>'
        : (r.status === 'approved' && r.kind === 'regular' ? '<button class="og-btn" id="ogr-end">이 학원 그만 다녀요(종료)</button>' : '')
        + (r.status === 'approved' ? '<button class="og-btn" id="ogr-cancel">승인 취소</button><button class="og-btn pri" id="ogr-edit">' + ico('cal', 15) + '일정 변경</button>' : '')
        + (r.status === 'rejected' && r.reject && r.reject.mode === 'blocked' && !r.reject.unblocked ? '<button class="og-btn pri" id="ogr-unblock">다시 신청할 수 있게 풀어 주기</button>' : '')
        + '<button class="og-btn ghost" data-og-close>닫기</button>') + '</div>';
    modal(html, function (ov) {
      var $ = function (s) { return ov.querySelector(s); };
      function miss() { slots.forEach(function (x, i) { var el = ov.querySelector('[data-miss="' + i + '"]'); if (!el) return; var m = missedClasses(x.outS, x.outE); el.textContent = m.length ? m.join(' · ') + '을 빠져요' : '빠지는 교시 없음'; }); }
      ov.querySelectorAll('#ogr-slots input').forEach(function (inp) { inp.addEventListener('change', function () { slots[+inp.getAttribute('data-i')][inp.getAttribute('data-k')] = inp.value; miss(); }); });
      miss();
      if ($('#ogr-copy')) $('#ogr-copy').onclick = function () { slots.forEach(function (x, i) { x.outS = slots[0].outS; x.outE = slots[0].outE; var a = ov.querySelector('#ogr-s' + i), b = ov.querySelector('#ogr-e' + i); if (a) a.value = x.outS; if (b) b.value = x.outE; }); miss(); };
      if ($('#ogr-mode')) $('#ogr-mode').addEventListener('change', function () { ov.querySelectorAll('#ogr-mode label').forEach(function (l) { l.classList.toggle('on', l.querySelector('input').checked); }); });
      var f = F(), m = me(), p = m.profile || {}, ref = f.doc(f.db, 'outingRequests', r.id);
      function done(msg, notify) { closeModal(); toast(msg); if (notify) (notify.parents ? withParents(r.studentUid) : Promise.resolve([r.studentUid])).then(function (us) { push(us, notify.t, notify.b); }); }
      function fail(e) { var el = $('#ogr-err'); if (el) el.textContent = '저장하지 못했어요: ' + (e.message || e); }
      if ($('#ogr-ok')) $('#ogr-ok').onclick = function () {
        for (var i = 0; i < slots.length; i++) if (!slots[i].outS || !slots[i].outE || toM(slots[i].outE) <= toM(slots[i].outS)) { $('#ogr-err').textContent = '외출 시간을 확인해 주세요.'; return; }
        this.disabled = true;
        f.updateDoc(ref, { status: 'approved', slots: slots, reject: null, decidedBy: m.uid, decidedByName: p.name || '', decidedAt: f.serverTimestamp(), updatedAt: f.serverTimestamp(), history: (r.history || []).concat([hist((r.replaces ? '변경 승인 · ' : '승인 · ') + outTxt({ slots: slots, kind: r.kind, early: r.early }))]) })
          .then(function () { return r.replaces ? retireOld(r) : null; })
          .then(function () { done(r.replaces ? '변경을 승인했어요. 새 일정으로 바뀌었어요' : '승인했어요', { parents: true, t: isAbs ? '결석 일정이 승인됐어요' : r.replaces ? '일정 변경이 승인됐어요' : '외출이 승인됐어요', b: r.academy + ' · ' + (r.kind === 'once' ? mdDow(r.date) + ' ' : daysTxt(r) + ' ') + (isAbs ? '' : outTxt({ slots: slots, kind: r.kind })) }); }, fail);
      };
      if ($('#ogr-rejb')) $('#ogr-rejb').onclick = function () {
        var box = $('#ogr-rej');
        if (box.hidden) { box.hidden = false; this.textContent = '반려 보내기'; this.classList.add('pri'); if ($('#ogr-ok')) $('#ogr-ok').style.display = 'none'; $('#ogr-note').textContent = '반려 사유와 다시 신청 가능 여부를 정해 주세요'; $('#ogr-rs').focus(); box.scrollIntoView({ block: 'nearest' }); return; }
        var reason = $('#ogr-rs').value.trim(); if (!reason) { $('#ogr-err').textContent = '반려 사유를 적어 주세요.'; return; }
        var mode = ov.querySelector('input[name="ogr-mode"]:checked').value;
        this.disabled = true;
        f.updateDoc(ref, { status: 'rejected', reject: { reason: reason, mode: mode, by: m.uid, byName: p.name || '', at: Date.now(), unblocked: false }, decidedBy: m.uid, decidedByName: p.name || '', decidedAt: f.serverTimestamp(), updatedAt: f.serverTimestamp(), history: (r.history || []).concat([hist('반려(' + (mode === 'blocked' ? '재신청 불가' : '재신청 가능') + ')')]) })
          .then(function () { done('반려했어요', { parents: true, t: '외출 신청이 반려됐어요', b: r.academy + ' · ' + reason }); }, fail);
      };
      if ($('#ogr-end')) $('#ogr-end').onclick = function () {
        var y = addD(today(), -1);
        f.updateDoc(ref, { status: 'ended', endDate: r.startDate && y < r.startDate ? r.startDate : y, updatedAt: f.serverTimestamp(), history: (r.history || []).concat([hist('종료')]) })
          .then(function () { done('오늘부터 이 학원 일정은 빠져요', { parents: true, t: '학원 일정이 종료됐어요', b: r.academy }); }, fail);
      };
      if ($('#ogr-cancel')) $('#ogr-cancel').onclick = function () {
        f.updateDoc(ref, { status: 'pending', updatedAt: f.serverTimestamp(), history: (r.history || []).concat([hist('승인 취소 → 다시 검토')]) }).then(function () { done('승인을 취소했어요. 다시 검토할 수 있어요'); }, fail);
      };
      if ($('#ogr-edit')) $('#ogr-edit').onclick = function () { closeModal(); openForm({ req: r, staff: true, mode: 'edit', onSubmit: submitStaffEdit }); };
      if ($('#ogr-unblock')) $('#ogr-unblock').onclick = function () {
        f.updateDoc(ref, { 'reject.unblocked': true, 'reject.mode': 'resubmit', updatedAt: f.serverTimestamp(), history: (r.history || []).concat([hist('재신청 허용')]) })
          .then(function () { done('이제 고쳐서 다시 신청할 수 있어요', { t: '외출 다시 신청이 가능해졌어요', b: r.academy + ' · 선생님이 다시 신청할 수 있게 풀어 줬어요' }); }, fail);
      };
    });
  }

  /* =====================================================
   *  선생님 화면
   * ===================================================== */
  function pendingCount() { return O.reqs.filter(function (r) { return r.status === 'pending' || r.status === 'parent'; }).length; }
  function badge() {
    var n = O.reqs.filter(function (r) { return r.status === 'pending'; }).length;
    ['tsb-17', 'tnav-17'].forEach(function (id) { var el = document.getElementById(id); if (!el) return; var b = el.querySelector('.tcm-badge'); if (!b) { b = document.createElement('span'); b.className = 'tcm-badge'; el.appendChild(b); } b.textContent = n || ''; b.style.display = n ? '' : 'none'; });
  }
  function listen() {
    if (O.unsub) return;
    var f = F();
    O.unsub = f.onSnapshot(f.query(f.collection(f.db, 'outingRequests'), f.where('branch', '==', me().branch)), function (s) {
      O.reqs = s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
      O.reqsReady = true;
      badge(); decorateCards();
      var host = document.getElementById('og-teacher'); if (host && !document.getElementById('og-ov')) drawTeacher();
    }, function (e) { console.warn('[외출] 불러오기 실패', e); });
  }
  function listenOutsFresh() { if (O.outUnsub && O.outDay !== today()) { O.outUnsub(); O.outUnsub = null; } listenOuts(); }
  function teacherMount(host) {
    css(); host.innerHTML = '<div id="og-teacher" class="og"><div class="og-empty">불러오는 중…</div></div>';
    listen(); listenOutsFresh();
    F().loadStudents().then(function (st) { O.students = st || []; drawTeacher(); }).catch(function () { drawTeacher(); });
    if (O.tick) clearInterval(O.tick);
    O.tick = setInterval(function () { if (!document.getElementById('og-teacher')) { clearInterval(O.tick); O.tick = null; return; } if (O.tab === 'today' && !document.getElementById('og-ov')) drawTeacher(); }, 60000);
  }
  function stuOf(uid) { return O.students.filter(function (s) { return s.uid === uid; })[0] || null; }

  function drawTeacher() {
    var el = document.getElementById('og-teacher'); if (!el) return;
    var k = kst(), td = today(), pc = pendingCount();
    var head = '<div class="og-head"><div><div class="og-eyebrow">학원 · 외출</div><h2>외출 관리</h2><div class="sub">' + (k.getMonth() + 1) + '월 ' + k.getDate() + '일 ' + DOW[k.getDay()] + '요일 · 지금 ' + fromM(nowM()) + '</div></div>'
      + '<div class="act"><button class="og-btn" data-og="print">' + ico('print', 16) + '외출표 인쇄</button><button class="og-btn" data-og="new">' + ico('plus', 16) + '대신 등록</button></div></div>'
      + '<div class="og-seg" role="tablist" style="align-self:flex-start;max-width:100%">'
      + [['today', '오늘'], ['week', '학생별 학원 시간표'], ['log', '신청 기록']].map(function (t) { return '<button type="button" role="tab" aria-selected="' + (O.tab === t[0]) + '" class="' + (O.tab === t[0] ? 'on' : '') + '" data-tab="' + t[0] + '">' + t[1] + (t[0] === 'today' && pc ? ' <span class="og-badge">' + pc + '</span>' : '') + '</button>'; }).join('') + '</div>';
    var body = O.tab === 'week' ? vWeek() : O.tab === 'log' ? vLog() : vToday();
    el.innerHTML = head + body;
  }

  function vToday() {
    var td = today(), now = nowM();
    var occ = occsOn(O.reqs, td);
    var out = occ.filter(function (o) { return toM(o.outS) <= now && now < toM(o.outE); });
    var soon = occ.filter(function (o) { var a = toM(o.outS); return a > now && a - now <= 30; });
    var left = occ.filter(function (o) { return toM(o.outS) > now; });
    var pend = O.reqs.filter(function (r) { return r.status === 'pending' || r.status === 'parent'; }).sort(function (a, b) { return (a.status === 'parent') - (b.status === 'parent') || ms(a.createdAt) - ms(b.createdAt); });
    function names(a) { return a.length ? a.slice(0, 3).map(function (o) { return o.r.studentName; }).join(' · ') + (a.length > 3 ? ' 외 ' + (a.length - 3) + '명' : '') : '없음'; }
    var stOf = function (o) { return occState(o, outRec(O.outs, o)); };
    out = occ.filter(function (o) { var s2 = stOf(o); return s2 === 'out' || s2 === 'due'; });
    var late = occ.filter(function (o) { return stOf(o) === 'late'; });
    var alerts = occ.filter(function (o) { var s2 = stOf(o), rec = outRec(O.outs, o); return (s2 === 'late' || s2 === 'lateBack') && !(rec && rec.lateDecision); });
    var h = alerts.map(alertCard).join('') + '<div class="og-kpis">'
      + '<div class="og-card og-kpi burg"><span>지금 외출 중</span><b>' + out.length + '<small>명</small></b><em>' + esc(names(out)) + '</em></div>'
      + '<div class="og-card og-kpi gold"><span>30분 안에 나감</span><b>' + soon.length + '<small>명</small></b><em>' + esc(soon.length ? soon.map(function (o) { return o.r.studentName + ' ' + o.outS; }).join(' · ') : '없음') + '</em></div>'
      + '<div class="og-card og-kpi' + (late.length ? ' red' : '') + '"><span>복귀 늦음</span><b>' + late.length + '<small>명</small></b><em>' + esc(late.length ? names(late) : '오늘 외출 ' + occ.length + '건 · 남은 외출 ' + left.length + '건') + '</em></div>'
      + '<div class="og-card og-kpi' + (pend.length ? ' burg' : '') + '"><span>승인 대기</span><b>' + pend.filter(function (r) { return r.status === 'pending'; }).length + '<small>건</small></b><em>학부모 확인 대기 ' + pend.filter(function (r) { return r.status === 'parent'; }).length + '건</em></div></div>';
    // 타임라인
    var lo = 13 * 60, hi = 23 * 60;
    occ.forEach(function (o) { lo = Math.min(lo, Math.floor(toM(o.outS) / 60) * 60); hi = Math.max(hi, Math.ceil(toM(o.outE) / 60) * 60); });
    lo = Math.max(7 * 60, lo); hi = Math.min(24 * 60, hi);
    var span = hi - lo, hours = []; for (var t = lo; t < hi; t += 60) hours.push(t);
    var rows = {}; occ.forEach(function (o) { (rows[o.r.studentUid] = rows[o.r.studentUid] || { name: o.r.studentName, grade: o.r.studentGrade, list: [] }).list.push(o); });
    var keys = Object.keys(rows).sort(function (a, b) { return toM(rows[a].list[0].outS) - toM(rows[b].list[0].outS); });
    var pct = function (m) { return ((m - lo) / span * 100).toFixed(2) + '%'; };
    var tl = '<div class="og-card og-tl"><h3>오늘 외출 ' + occ.length + '건<span class="r og-legend"><span><i style="background:var(--burg);border-color:var(--burg)"></i>외출 중</span><span><i style="background:#FBEFD9;border-color:#C9862A"></i>30분 안</span><span><i></i>예정</span><span><i style="background:rgba(27,107,58,.1);border-color:rgba(27,107,58,.35)"></i>복귀</span><span><i style="background:var(--red);border-color:var(--red)"></i>미복귀</span></span></h3>';
    if (!keys.length) tl += '<div class="og-empty">오늘은 승인된 외출이 없어요</div>';
    else {
      tl += '<div class="og-tl-in"><div class="og-tl-axis" style="grid-template-columns:repeat(' + hours.length + ',1fr)">' + hours.map(function (x) { return '<span>' + fromM(x) + '</span>'; }).join('') + '</div>'
        + keys.map(function (u) {
          var R = rows[u];
          return '<div class="og-tl-row"><div class="og-tl-who"><span class="og-av' + (R.list.some(function (o) { return toM(o.outS) <= now && now < toM(o.outE); }) ? '' : ' mu') + '">' + esc(R.name.slice(0, 1)) + '</span><span style="min-width:0"><b>' + esc(R.name) + '</b><small>' + esc(gradeShort(R.grade)) + '</small></span></div>'
            + (function () { var lanes = []; R.list.forEach(function (o) { var a0 = toM(o.outS); for (var l = 0; l < lanes.length; l++) if (lanes[l] <= a0) break; lanes[l] = toM(o.outE); o._lane = l; }); R.nl = Math.max(1, lanes.length); return ''; })()
            + '<div class="og-tl-track" style="background-size:' + (100 / hours.length) + '% 100%;height:' + (R.nl * 32 + 16) + 'px">' + R.list.map(function (o) {
              var a = toM(o.outS), b = toM(o.outE), st2 = stOf(o), rec = outRec(O.outs, o);
              var cls = st2 === 'gone' || st2 === 'moved' ? 'back' : st2 === 'back' || st2 === 'lateBack' ? 'back' : st2 === 'late' ? 'late' : st2 === 'out' || st2 === 'due' ? 'now' : a - now <= 30 ? 'soon' : '';
              var lbl = st2 === 'moved' ? o.r.academy + ' → ' + o.via.r.academy + ' 바로 이동' : o.early ? (st2 === 'gone' ? o.outS + ' 조퇴 · 하원' : o.outS + ' 조퇴 예정 · ' + o.r.academy) : cls === 'back' ? o.r.academy + ' · ' + fromM(retMin(rec)) + ' 복귀' : cls === 'late' ? '미복귀 · ' + o.outE + ' 예정' : cls === 'now' ? o.r.academy + ' · ' + o.outE + ' 복귀' : cls === 'soon' ? o.outS + ' 출발 · ' + o.r.academy : o.r.academy + ' ' + o.outS + '–' + o.outE;
              return '<button type="button" class="og-bar ' + cls + '" data-occ="' + o.r.id + '" style="top:' + (8 + o._lane * 32) + 'px;left:' + pct(a) + ';width:calc(' + pct(b) + ' - ' + pct(a) + ')" title="' + esc(o.r.academy + ' ' + o.outS + '–' + o.outE) + '">' + esc(lbl) + '</button>';
            }).join('') + '</div></div>';
        }).join('')
        + (now >= lo && now <= hi ? '<div class="og-now" style="left:calc(110px + (100% - 110px) * ' + ((now - lo) / span).toFixed(4) + ')"><i>지금 ' + fromM(now) + '</i></div>' : '')
        + '</div><div style="height:22px"></div>';
    }
    tl += '</div>';
    var side = '<div class="og-card"><h3>승인 대기 <span class="og-tag no">' + pend.length + '건</span></h3>' + (pend.length ? pend.map(function (r) {
      return '<div class="og-req"><span class="og-av' + (r.status === 'parent' ? ' mu' : '') + '">' + esc((r.studentName || '?').slice(0, 1)) + '</span><div class="t"><b>' + esc(r.studentName) + '</b><div>' + kindName(r) + ' · ' + esc(r.academy) + '</div><div>' + esc(dc(r)) + '</div>'
        + '<small>' + (r.by && r.by.role === 'parent' ? '학부모 신청' : r.status === 'parent' ? '학생 신청 · 학부모 확인 대기' : r.parentOk ? '학생 신청 · 학부모 확인 완료' : '학생 신청') + ' · ' + ago(r.createdAt) + '</small></div>'
        + '<button class="og-btn ' + (r.status === 'parent' ? '' : 'pri') + '" data-rev="' + r.id + '" style="height:34px;padding:0 12px">검토</button></div>';
    }).join('') : '<div class="og-empty" style="padding:16px 4px">대기 중인 신청이 없어요</div>') + '</div>';
    var absL = O.reqs.filter(function (r) { return absOn(r, td); }).sort(function (a, b) { return (a.studentName || '').localeCompare(b.studentName || '', 'ko'); });
    var absNext = O.reqs.filter(function (r) { return r.kind === 'absent' && r.status === 'approved' && r.startDate > td && r.startDate <= addD(td, 7); }).sort(function (a, b) { return a.startDate < b.startDate ? -1 : 1; });
    var absCard = absL.length || absNext.length ? '<div class="og-card"><h3>결석 · 여행 <span class="og-tag abs">오늘 ' + absL.length + '명</span></h3>'
      + absL.concat(absNext).map(function (r) {
        var now0 = absOn(r, td);
        return '<div class="og-req"><span class="og-av' + (now0 ? '' : ' mu') + '" style="' + (now0 ? 'background:#E8EEF6;color:#2F4B6E' : '') + '">' + esc((r.studentName || '?').slice(0, 1)) + '</span><div class="t"><b>' + esc(r.studentName) + '</b><div>' + esc(r.academy) + '</div><div>' + esc(absTxt(r)) + '</div>' + (now0 ? '' : '<small>곧 시작</small>') + '</div><button class="og-btn" data-rev="' + r.id + '" style="height:34px;padding:0 12px">자세히</button></div>';
      }).join('') + '</div>' : '';
    return h + '<div class="og-main">' + tl + '<div class="og-side">' + side + absCard + '</div></div>';
  }

  function alertCard(o) {
    var rec = outRec(O.outs, o), st2 = occState(o, rec), now = nowM();
    var lateBy = st2 === 'late' ? now - toM(o.outE) : retMin(rec) - toM(o.outE);
    return '<div class="og-alert" data-alert="' + o.r.id + '"><span class="ic">' + ico('alert', 22) + '</span><div class="t"><b>' + esc(o.r.studentName) + ' ' + (st2 === 'late' ? '미복귀' : '늦게 복귀') + '</b>'
      + '<div>' + esc(o.r.academy) + ' · ' + o.outE + ' 복귀 예정 · ' + (st2 === 'late' ? lateBy + '분 지났어요' : fromM(retMin(rec)) + ' 복귀 (' + lateBy + '분 늦음)') + (rec && rec.parentNotified ? ' · 학부모 알림 보냄' : '') + '</div></div>'
      + '<div class="b">' + (st2 === 'late' ? '<button class="og-btn" data-dec="back">복귀 확인</button>' : '')
      + '<button class="og-btn" data-dec="pen">벌점 주기…</button>' + (rec && rec.parentNotified ? '' : '<button class="og-btn" data-dec="parent">학부모에게 알리기</button>') + '<button class="og-btn ghost" data-dec="none">넘어가기</button></div>'
      + '<div class="pen" hidden><label class="og-lab" style="margin:0" for="pen-' + o.r.id + '">벌점</label><input type="number" class="og-in" id="pen-' + o.r.id + '" value="2" min="1" max="20" style="width:70px">'
      + '<input class="og-in" data-pr value="외출 ' + (st2 === 'late' ? '미복귀' : '복귀 지각') + ' (' + md(today()) + ' ' + esc(o.r.academy) + ')" maxlength="60" style="flex:1;min-width:180px"><button class="og-btn pri" data-dec="penok">벌점 주기</button></div></div>';
  }
  function decide(reqId, act, card) {
    var o = occsOn(O.reqs, today()).filter(function (x) { return x.r.id === reqId; })[0]; if (!o) return;
    var f = F(), p = me().profile || {}, ref = f.doc(f.db, 'outings', outKey(reqId, today()));
    var base = { reqId: reqId, date: today(), studentUid: o.r.studentUid, studentName: o.r.studentName || '', branch: o.r.branch || '', academy: o.r.academy || '', kind: o.r.kind, outS: o.outS, outE: o.outE };
    var fail = function (e) { toast('저장하지 못했어요: ' + (e.message || e)); };
    if (act === 'back') { markReturn(o, 'teacher').then(function () { toast(o.r.studentName + ' 복귀를 확인했어요'); }, fail); return; }
    if (act === 'pen') { var pen = card.querySelector('.pen'); pen.hidden = !pen.hidden; if (!pen.hidden) pen.querySelector('input').focus(); return; }
    if (act === 'parent') {
      studentDoc(o.r.studentUid).then(function (u) {
        var ps = u.parents || [];
        if (!ps.length) { toast('연결된 학부모 계정이 없어요'); return; }
        push(ps, '자녀가 아직 돌아오지 않았어요', (o.r.studentName || '자녀') + ' · ' + o.r.academy + ' · ' + o.outE + ' 복귀 예정이었어요');
        return f.setDoc(ref, Object.assign(base, { parentNotified: Date.now(), parentNotifiedBy: p.name || '' }), { merge: true }).then(function () { toast('학부모님께 알렸어요'); });
      }).catch(fail);
      return;
    }
    if (act === 'none') { f.setDoc(ref, Object.assign(base, { lateDecision: { action: 'none', by: p.name || '', at: Date.now() } }), { merge: true }).then(function () { toast('넘어갔어요'); }, fail); return; }
    if (act === 'penok') {
      var pts = Math.max(1, Math.min(20, parseInt(card.querySelector('.pen input[type=number]').value, 10) || 0)), why = card.querySelector('[data-pr]').value.trim() || '외출 복귀 지각';
      // 외출 1건당 지각 벌점은 1건 — 두 번 누르거나 선생님 두 분이 동시에 처리해도 중복되지 않게 문서 번호 고정
      f.setDoc(f.doc(f.db, 'points', 'late_' + outKey(reqId, today())), { branch: o.r.branch || me().branch, studentUid: o.r.studentUid, type: 'minus', reason: why, points: pts, givenBy: me().uid, givenByName: p.name || '', createdAt: f.serverTimestamp(), outingId: outKey(reqId, today()) })
        .then(function () { return f.setDoc(ref, Object.assign(base, { lateDecision: { action: 'penalty', points: pts, by: p.name || '', at: Date.now() } }), { merge: true }); })
        .then(function () { push([o.r.studentUid], '벌점 ' + pts + '점', why); toast('벌점 ' + pts + '점을 줬어요'); }, fail);
    }
  }
  function openOcc(reqId) {
    var o = occsOn(O.reqs, today()).filter(function (x) { return x.r.id === reqId; })[0]; if (!o) return openReview(reqId);
    var rec = outRec(O.outs, o), st2 = occState(o, rec);
    var stTxt = { before: o.early ? '조퇴 전' : '나가기 전', out: '외출 중', due: '돌아올 시간', late: '미복귀', back: '복귀함', lateBack: '늦게 복귀', gone: '조퇴 · 하원', moved: '다음 학원으로 바로 이동' }[st2];
    modal('<div class="og-mh"><div class="og-av lg">' + esc((o.r.studentName || '?').slice(0, 1)) + '</div><div><b>' + esc(o.r.studentName) + '</b> ' + '<span class="og-tag ' + (st2 === 'late' ? 'no' : st2 === 'back' ? 'ok' : 'kd') + '">' + stTxt + '</span><small>' + esc(o.r.academy) + (o.r.subject ? ' · ' + esc(o.r.subject) : '') + '</small></div><button class="og-x" data-og-close aria-label="닫기">' + ico('x', 18) + '</button></div>'
      + '<div class="og-mb"><div class="og-grid"><div class="og-f"><span>나감</span><b>' + o.outS + '</b></div><div class="og-f"><span>돌아옴(예정)</span><b>' + (o.early ? '복귀 없음 (조퇴)' : o.via ? o.outE + ' → 바로 ' + esc(o.via.r.academy) + '(' + o.via.outS + ')' : o.outE) + '</b></div><div class="og-f"><span>복귀 체크</span><b>' + (rec && rec.returnedAt ? fromM(retMin(rec)) + ' · ' + esc(rec.returnedBy === 'student' ? '학생' : (rec.returnedByName || '선생님')) : '아직') + '</b></div>'
      + (rec && rec.lateDecision ? '<div class="og-f"><span>지각 처리</span><b>' + (rec.lateDecision.action === 'penalty' ? '벌점 ' + rec.lateDecision.points + '점' : '넘어감') + ' · ' + esc(rec.lateDecision.by || '') + '</b></div>' : '') + '</div>'
      + '<div class="og-hist">알림: 출발 ' + (rec && rec.sentLeave ? '보냄' : '아직') + ' · 복귀 ' + (rec && rec.sentReturn ? '보냄' : '아직') + (rec && rec.sentLate ? ' · 미복귀 알림 보냄' : '') + (rec && rec.parentNotified ? ' · 학부모 알림 보냄' : '') + '</div></div>'
      + '<div class="og-mf"><div class="note"></div><button class="og-btn" id="ogo-req">신청서 보기</button>' + (rec && rec.returnedAt ? '<button class="og-btn" id="ogo-undo">복귀 체크 취소</button>' : (st2 !== 'before' && !o.early ? '<button class="og-btn pri" id="ogo-back">복귀 확인</button>' : '')) + '</div>', function (ov) {
        var b1 = ov.querySelector('#ogo-req'); if (b1) b1.onclick = function () { openReview(reqId); };
        var b2 = ov.querySelector('#ogo-back'); if (b2) b2.onclick = function () { b2.disabled = true; markReturn(o, 'teacher').then(function () { closeModal(); toast('복귀를 확인했어요'); }, function (e) { b2.disabled = false; toast(e.message); }); };
        var b3 = ov.querySelector('#ogo-undo'); if (b3) b3.onclick = function () { var f = F(); f.updateDoc(f.doc(f.db, 'outings', outKey(reqId, today())), { returnedAt: null, returnedBy: null, returnedByName: null }).then(function () { closeModal(); toast('복귀 체크를 취소했어요'); }); };
      });
  }

  /* ---------- 인쇄 ---------- */
  function openPrint() {
    var ws = weekStart(today());
    modal('<div class="og-mh"><div><b>외출표 인쇄</b><small>기간을 고르면 A4로 인쇄할 수 있게 새 창이 열려요</small></div><button class="og-x" data-og-close aria-label="닫기">' + ico('x', 18) + '</button></div>'
      + '<div class="og-mb"><div class="og-row"><div><label class="og-lab" for="ogp-a">시작일</label><input type="date" class="og-in" id="ogp-a" value="' + ws + '"></div><div><label class="og-lab" for="ogp-b">종료일</label><input type="date" class="og-in" id="ogp-b" value="' + addD(ws, 6) + '"></div></div>'
      + '<div class="og-radio" id="ogp-mode"><label class="on"><input type="radio" name="ogp-m" value="day" checked><span>날짜별 · 외출·복귀 관리표<small>하루 한 장 · 왼쪽 타임라인 + 오른쪽 시각별 체크 (12명 넘으면 앞뒤 2장)</small></span></label>'
      + '<label><input type="radio" name="ogp-m" value="stu"><span>학생별<small>학생 한 명씩 기간 안의 학원·외출 일정 (학부모 안내·상담용)</small></span></label></div>'
      + '<div class="og-err" id="ogp-err" role="alert"></div></div>'
      + '<div class="og-mf"><div class="note"></div><button class="og-btn ghost" data-og-close>취소</button><button class="og-btn pri" id="ogp-go">' + ico('print', 16) + '인쇄 미리 보기</button></div>', function (ov) {
        ov.querySelector('#ogp-mode').addEventListener('change', function () { ov.querySelectorAll('#ogp-mode label').forEach(function (l) { l.classList.toggle('on', l.querySelector('input').checked); }); });
        ov.querySelector('#ogp-go').onclick = function () {
          var a = ov.querySelector('#ogp-a').value, b = ov.querySelector('#ogp-b').value, mode = ov.querySelector('input[name="ogp-m"]:checked').value;
          if (!a || !b || b < a) { ov.querySelector('#ogp-err').textContent = '기간을 확인해 주세요.'; return; }
          var n = 0; for (var d = a; d <= b && n < 62; d = addD(d, 1)) n++;
          if (n > 31) { ov.querySelector('#ogp-err').textContent = '한 번에 31일까지 인쇄할 수 있어요.'; return; }
          var w = window.open('', '_blank');
          if (!w) { ov.querySelector('#ogp-err').textContent = '새 창이 막혔어요. 팝업 허용 후 다시 눌러 주세요.'; return; }
          w.document.open(); w.document.write(printHtml(a, b, mode)); w.document.close();
          closeModal();
          setTimeout(function () { try { w.focus(); w.print(); } catch (e) { } }, 600);
        };
      });
  }
  /* 인쇄: 날짜별은 '외출·복귀 관리표' — 12명까지 가로 A4 한 장(왼쪽 타임라인 + 오른쪽 시각별 체크),
     넘으면 앞뒤 2장(1장 타임라인 · 2장 체크표). 미복귀 기준 = 복귀 시각 + 15분 */
  function printHtml(a, b, mode) {
    var days = []; for (var d = a; d <= b; d = addD(d, 1)) days.push(d);
    var br = me().branch || '', LOGO = location.origin + '/assets/hv2/mentors-logo.png';
    var warn = function (t) { return fromM(toM(t) + 15); };
    var css = '@page{size:A4;margin:0}@page land{size:A4 landscape;margin:0}*{box-sizing:border-box}html,body{margin:0}'
      + 'body{font-family:"Noto Sans KR",sans-serif;color:#1A1010;-webkit-print-color-adjust:exact;print-color-adjust:exact}'
      + '.pg{width:210mm;height:297mm;padding:11mm 11mm;position:relative;overflow:hidden;background:#fff;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}'
      + '.pg.land{page:land;width:297mm;height:210mm;padding:8.5mm 9mm}'
      + '.serif{font-family:"Noto Serif KR",serif}.num{font-variant-numeric:tabular-nums}'
      + '.hd{display:flex;align-items:center;gap:12px}.hd img{width:44px;height:44px}.hd h1{margin:0;font-size:26px;flex:1}.hd h1 small{font-size:13px;color:#7A6060;font-weight:500;margin-left:8px;font-family:"Noto Sans KR",sans-serif}'
      + '.hd .r{font-size:10.5px;color:#7A6060;text-align:right;line-height:1.6}.pn{position:absolute;top:5mm;right:11mm;font-size:10px;font-weight:700;color:#B8841A;letter-spacing:.14em}'
      + '.ft{position:absolute;left:11mm;right:11mm;bottom:7mm;font-size:10px;color:#7A6060;display:flex;justify-content:space-between;gap:20px}.land .ft{left:9mm;right:9mm;bottom:5mm}'
      + '.box{display:inline-block;width:16px;height:16px;border:1.6px solid currentColor;border-radius:4px}'
      + '.empty{margin-top:40px;padding:40px;text-align:center;color:#7A6060;border:1px dashed #D9CFC6;border-radius:12px}'
      /* 타임라인 */
      + '.axis{position:relative;height:18px;font-size:10px;color:#7A6060}.axis span{position:absolute;transform:translateX(-50%)}'
      + '.row{display:flex;align-items:center;border-top:1px solid #EDE4DD}.who{flex:none;min-width:0}.who b{font-size:13px;display:block}.who span{font-size:9.5px;color:#7A6060;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}'
      + '.trk{position:relative;flex:1;height:100%}.g{position:absolute;top:0;bottom:0;width:1px;background:#F3ECE6}'
      + '.bar{position:absolute;height:8px;border-radius:4px;background:repeating-linear-gradient(90deg,#E9D9D6 0 6px,#F4EAE8 6px 10px)}'
      + '.st{position:absolute;transform:translateX(-50%);text-align:center}.st i{display:block;margin:0 auto;border:1.5px solid #7A6060;border-radius:50%;background:#fff}.st span{color:#3D2B2B;font-weight:700;display:block}'
      + '.fl{position:absolute;transform:translateX(calc(-100% + 10px));background:#7B1D1D;color:#fff;border-radius:7px;box-shadow:0 2px 0 #4A0F0F}.fl.o{background:#9A6A10;box-shadow:0 2px 0 #5E400A}.fl.rt{transform:translateX(-10px)}'
      + '.fl b{display:block;line-height:1.1}.fl span{opacity:.85}.fl .ck{position:absolute;border:1.6px solid #fff;border-radius:4px}'
      + '.wn{position:absolute;transform:translateX(-100%);color:#B91C1C;font-weight:700;white-space:nowrap}'
      /* 체크표 */
      + '.hr{display:flex;align-items:center;gap:8px;margin:7px 0 1px;font-size:10px;font-weight:700;color:#B8841A}.hr:after{content:"";flex:1;height:1px;background:#E5DAD2}'
      + '.ev{display:grid;align-items:center;gap:7px;border-bottom:1px solid #EDE4DD}.ev .t{font-weight:800}.ev .nm{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ev small{color:#7A6060;margin-left:5px}'
      + '.ic{border-radius:5px;display:flex;align-items:center;justify-content:center;font-weight:800}.ev.o .ic{background:#F2EDE6;color:#3D2B2B}.ev.r .ic{background:#7B1D1D;color:#fff}.ev.r .t{color:#7B1D1D}'
      + '.ev .x{color:#7A6060;border-bottom:1.3px solid #C9B9B5}.ev .bx{display:inline-block;border:1.6px solid #3D2B2B;border-radius:4px}.ev.r .bx{border-color:#7B1D1D}'
      /* 가로 한 장 */
      + '.wrap{display:grid;grid-template-columns:1.25fr 1fr;gap:20px;margin-top:10px}'
      + '.sec h2{margin:0 0 6px;font-size:13px;display:flex;align-items:center;gap:8px;color:#7B1D1D}.sec h2 small{font-size:10px;color:#7A6060;font-weight:500}'
      + '.lt .who{width:86px}.lt .bar{top:28px}.lt .st{top:21px}.lt .st i{width:18px;height:18px}.lt .st span{font-size:9px}'
      + '.lt .fl{top:2px;padding:3px 7px 4px;min-width:76px}.lt .fl b{font-size:14px}.lt .fl span{font-size:8.5px}.lt .fl .ck{right:6px;top:6px;width:15px;height:15px}.lt .wn{top:50px;font-size:8.5px}.lt .axis{margin-left:86px}'
      + '.lt.tight .fl{top:6px;padding:4px 28px 4px 8px;min-width:0}.lt.tight .fl span{display:none}.lt.tight .fl b{font-size:14px}.lt.tight .fl .ck{top:5px;right:6px}.lt.tight .wn{top:34px}.lt.tight .bar{top:15px}.lt.tight .st{top:8px}'
      + '.rtc{border-left:1.5px dashed #D9CFC6;padding-left:18px}'
      + '.rtc .ev{grid-template-columns:46px 30px 1fr 60px 16px;padding:2px 2px;font-size:10.5px;min-height:22px}.rtc .ev .t{font-size:13.5px}.rtc .ev b{font-size:11.5px}.rtc .ev small{font-size:9px}'
      + '.rtc .ic{width:28px;height:19px;font-size:9.5px}.rtc .ev .x{font-size:9px;height:15px;line-height:19px}.rtc .hr{margin:3px 0 0;font-size:9px}.rtc .bx{width:14px;height:14px}'
      /* 2장 세트 */
      + '.p1 .who{width:108px}.p1 .bar{top:30px}.p1 .st{top:22px}.p1 .st i{width:22px;height:22px}.p1 .st span{font-size:10px;margin-top:1px}'
      + '.p1 .fl{top:4px;padding:4px 8px 5px;min-width:92px}.p1 .fl b{font-size:16px}.p1 .fl span{font-size:9px}.p1 .fl .ck{right:7px;top:7px;width:18px;height:18px}.p1 .wn{top:56px;font-size:9.5px}.p1 .axis{margin:14px 0 0 108px}'
      + '.p2 .ev{grid-template-columns:62px 34px 1fr 104px 22px;padding:4px 4px;font-size:12px}.p2 .ev .t{font-size:17px}.p2 .ev b{font-size:13.5px}.p2 .ev small{font-size:10.5px}.p2 .ic{width:32px;height:24px;font-size:10.5px}.p2 .ev .x{font-size:10.5px;height:20px;line-height:26px}.p2 .bx{width:18px;height:18px}'
      + '.bar2{display:none}@media screen{body{background:#EDE8E0}.pg{margin:12px auto;box-shadow:0 4px 16px rgba(0,0,0,.12)}.bar2{display:flex;position:sticky;top:0;z-index:5;justify-content:center;gap:8px;padding:10px;background:#7B1D1D}.bar2 button{font:inherit;font-weight:700;border:none;border-radius:8px;padding:8px 16px;cursor:pointer;background:#fff;color:#7B1D1D}}'
      /* 학생별 */
      + '.stbl{width:100%;border-collapse:collapse;margin-top:14px;font-size:12.5px}.stbl th{background:#7B1D1D;color:#fff;font-size:11px;text-align:left;padding:8px 7px}.stbl td{padding:10px 7px;border-bottom:1px solid #E5DAD2}.stbl .rt{color:#7B1D1D;font-weight:800;font-size:15px}.stbl .wv{color:#B91C1C;font-weight:700;font-size:11px}'
      + '.kd{font-size:9px;font-weight:700;padding:1px 5px;border-radius:4px;background:#FBEFD9;color:#7A4E0B;margin-left:4px}h2.s{font-size:14px;margin:18px 0 0;color:#7B1D1D}';
    var head = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>외출표 ' + md(a) + (a !== b ? '~' + md(b) : '') + '</title>'
      + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;800&family=Noto+Serif+KR:wght@700&display=swap"><style>' + css + '</style></head><body>'
      + '<div class="bar2"><button onclick="window.print()">인쇄하기</button><button onclick="window.close()">닫기</button></div>';
    var stamp = '출력 ' + md(today()) + ' · 담당 ______';
    function HD(title, sub, extra) { return '<div class="hd"><img src="' + LOGO + '" alt=""><h1 class="serif">' + title + '<small>' + sub + '</small></h1><div class="r">' + esc(br) + '<br>' + (extra || stamp) + '</div></div>'; }
    function tl(occ, W, rowh, flagw) {
      var lo = 24 * 60, hi = 0;
      occ.forEach(function (o) { lo = Math.min(lo, Math.floor(toM(o.outS) / 60) * 60); hi = Math.max(hi, Math.ceil((toM(o.outE) + 20) / 60) * 60); });
      if (hi - lo < 240) hi = Math.min(24 * 60, lo + 240);
      var x = function (t) { return (toM(t) - lo) / (hi - lo) * W; };
      var hrs = []; for (var h = lo; h <= hi; h += 60) hrs.push(h);
      var axis = hrs.map(function (h) { return '<span style="left:' + ((h - lo) / (hi - lo) * W) + 'px">' + fromM(h) + '</span>'; }).join('');
      var rows = occ.slice().sort(function (p, q) { return toM(p.outS) - toM(q.outS); }).map(function (o) {
        var ax = x(o.outS), bx = x(o.outE), right = bx - ax <= flagw + 14, once = o.r.kind === 'once';
        return '<div class="row" style="height:' + rowh + 'px"><div class="who"><b>' + esc(o.r.studentName) + '</b><span>' + esc(gradeShort(o.r.studentGrade)) + ' · ' + esc(o.r.academy) + '</span></div><div class="trk">'
          + hrs.map(function (h) { return '<div class="g" style="left:' + ((h - lo) / (hi - lo) * W) + 'px"></div>'; }).join('')
          + '<div class="bar" style="left:' + ax + 'px;width:' + (bx - ax) + 'px"></div><div class="st" style="left:' + ax + 'px"><i></i><span class="num">' + o.outS + '</span></div>'
          + '<div class="fl' + (once ? ' o' : '') + (right ? ' rt' : '') + '" style="left:' + bx + 'px"><span>복귀</span><b class="num">' + o.outE + '</b><div class="ck"></div></div>'
          + '<div class="wn" style="left:' + (right ? bx + flagw - 10 : bx + 10) + 'px">' + warn(o.outE) + ' 넘으면 미복귀</div></div></div>';
      }).join('');
      return '<div class="axis">' + axis + '</div>' + rows;
    }
    function checks(occ, compact, asList) {
      var ev = []; occ.forEach(function (o) { ev.push({ t: toM(o.outS), k: 'o', o: o }); ev.push({ t: toM(o.outE), k: 'r', o: o }); });
      ev.sort(function (p, q) { return p.t - q.t || (p.k === 'o' ? -1 : 1); });
      var last = null;
      var rows = ev.map(function (e) {
        var h = Math.floor(e.t / 60), hdr = h !== last ? '<div class="hr">' + h + '시</div>' : ''; last = h;
        var o = e.o;
        if (e.k === 'o') return hdr + '<div class="ev o"><span class="t num">' + o.outS + '</span><span class="ic">나감</span><span class="nm"><b>' + esc(o.r.studentName) + '</b><small>' + esc(o.r.academy) + ' · ' + o.outE + ' 복귀</small></span><span class="x">' + (compact ? '' : '내보낸 사람') + '</span><span class="bx"></span></div>';
        return hdr + '<div class="ev r"><span class="t num">' + o.outE + '</span><span class="ic">복귀</span><span class="nm"><b>' + esc(o.r.studentName) + '</b><small>' + esc(o.r.academy) + ' · <b style="color:#B91C1C;font-size:inherit">' + warn(o.outE) + '</b> 넘으면 미복귀</small></span><span class="x">실제 __:__</span><span class="bx"></span></div>';
      });
      return asList ? rows : rows.join('');
    }
    var FOOT = '미복귀 기준 시각까지 복귀 체크가 없으면 연락하고 앱 [외출 관리]에서 처리해 주세요.';
    var body = '';
    if (mode === 'day') {
      days.forEach(function (ds) {
        var occ = occsOn(O.reqs, ds);
        if (!occ.length) { body += '<div class="pg land">' + HD(mdDow(ds) + ' 외출 · 복귀 관리표', '') + '<div class="empty">이날은 승인된 외출이 없어요</div></div>'; return; }
        // 가로 한 장에 들어가는지 (체크표 줄 수 · 시간 구분선 수로 높이 어림) — 안 들어가면 앞뒤 2장
        var hrsN = {}; occ.forEach(function (o) { hrsN[Math.floor(toM(o.outS) / 60)] = 1; hrsN[Math.floor(toM(o.outE) / 60)] = 1; });
        var fits = occ.length * 2 * 22 + Object.keys(hrsN).length * 17 <= 590 && occ.length <= 11;
        if (fits) {
          var rowh = Math.min(66, Math.floor(580 / occ.length));
          body += '<div class="pg land">' + HD(mdDow(ds) + ' 외출 · 복귀 관리표', '외출 ' + occ.length + '명') + '<div class="wrap">'
            + '<div class="sec lt' + (rowh < 62 ? ' tight' : '') + '"><h2>오늘 흐름<small>막대 끝 깃발 = 복귀 · 금색은 하루 외출</small></h2>' + tl(occ, 480, rowh, 76) + '</div>'
            + '<div class="sec rtc"><h2>시각별 체크<small>위에서부터 한 줄씩</small></h2>' + checks(occ, true) + '</div></div>'
            + '<div class="ft"><span>' + FOOT + '</span><span>MONO PLANNER</span></div></div>';
        } else {
          // 앞장: 타임라인 (한 장에 12명씩) · 뒷장: 체크표 (한 장에 22줄씩)
          var sorted = occ.slice().sort(function (p, q) { return toM(p.outS) - toM(q.outS); });
          var tlPages = []; for (var i = 0; i < sorted.length; i += 12) tlPages.push(sorted.slice(i, i + 12));
          var rowsAll = checks(occ, false, true), ckPages = []; var cur = [], hgt = 0;
          rowsAll.forEach(function (r) { var h = 36 + (r.indexOf('class="hr"') >= 0 ? 22 : 0); if (hgt + h > 1030 && cur.length) { ckPages.push(cur); cur = []; hgt = 0; } cur.push(r); hgt += h; });
          if (cur.length) ckPages.push(cur);
          var tot = tlPages.length + ckPages.length, n = 0;
          tlPages.forEach(function (grp) {
            n++;
            body += '<div class="pg p1"><span class="pn">' + n + ' / ' + tot + ' · 한눈에 보기</span>' + HD(mdDow(ds) + ' 외출 타임라인', '외출 ' + occ.length + '명' + (tlPages.length > 1 ? ' · ' + (tlPages.indexOf(grp) + 1) + '/' + tlPages.length : '')) + tl(grp, 794 - 84 - 108, 74, 92)
              + '<div class="ft"><span>체크표에서 시각마다 나감·복귀를 체크해요.</span><span>MONO PLANNER</span></div></div>';
          });
          ckPages.forEach(function (rs) {
            n++;
            body += '<div class="pg p2"><span class="pn">' + n + ' / ' + tot + ' · 시각별 체크</span>' + HD(mdDow(ds) + ' 시간 순서 체크표', '위에서부터 한 줄씩') + '<div style="margin-top:8px">' + rs.join('') + '</div>'
              + '<div class="ft"><span>' + FOOT + '</span><span>MONO PLANNER</span></div></div>';
          });
        }
      });
    } else {
      var by = {};
      days.forEach(function (ds) { occsOn(O.reqs, ds).forEach(function (o) { (by[o.r.studentUid] = by[o.r.studentUid] || { r: o.r, list: [] }).list.push({ d: ds, o: o }); }); });
      var ks = Object.keys(by).sort(function (x, y) { return (by[x].r.studentName || '').localeCompare(by[y].r.studentName || '', 'ko'); });
      if (!ks.length) body = '<div class="pg">' + HD('학생별 외출 일정', md(a) + ' ~ ' + md(b)) + '<div class="empty">이 기간에는 승인된 외출이 없어요</div></div>';
      ks.forEach(function (k) {
        var X = by[k];
        var regs = O.reqs.filter(function (r) { return r.studentUid === k && r.status === 'approved' && r.kind === 'regular'; });
        body += '<div class="pg">' + HD(esc(X.r.studentName) + ' 학생 외출 일정', esc(gradeShort(X.r.studentGrade)) + ' · ' + md(a) + ' ~ ' + md(b), esc(br) === '' ? stamp : '출력 ' + md(today()))
          + (regs.length ? '<h2 class="s">다니는 학원</h2><table class="stbl"><tr><th>학원</th><th>요일</th><th>수업</th><th>멘토즈에서 나감 → 복귀</th></tr>' + regs.map(function (r) { return '<tr><td><b>' + esc(r.academy) + '</b>' + (r.subject ? ' <span style="color:#7A6060;font-size:11px">' + esc(r.subject) + '</span>' : '') + '</td><td>' + esc(daysTxt(r)) + '</td><td class="num">' + esc(classTxt(r)) + '</td><td class="num"><b>' + esc(outTxt(r)) + '</b></td></tr>'; }).join('') + '</table>' : '')
          + '<h2 class="s">날짜별 외출</h2><table class="stbl"><tr><th style="width:18%">날짜</th><th>학원 · 장소</th><th style="width:13%">나감</th><th style="width:15%">복귀</th><th style="width:22%">미복귀 기준</th></tr>'
          + X.list.map(function (x) { return '<tr><td><b>' + mdDow(x.d) + '</b></td><td>' + esc(x.o.r.academy) + (x.o.r.kind === 'once' ? '<span class="kd">하루</span>' : '') + '</td><td class="num">' + x.o.outS + '</td><td class="num rt">' + x.o.outE + '</td><td class="num wv">' + warn(x.o.outE) + ' 넘으면 연락</td></tr>'; }).join('') + '</table>'
          + '<div class="ft"><span>외출 ' + X.list.length + '회 · 복귀 시각을 꼭 지켜 주세요. 일정이 바뀌면 앱에서 다시 신청해 주세요.</span><span>' + esc(br) + '</span></div></div>';
      });
    }
    return head + body + '</body></html>';
  }

  function vWeek() {
    var ws = addD(weekStart(today()), 7 * O.week), td = today();
    var days = []; for (var i = 0; i < 7; i++) days.push(addD(ws, i));
    var q = O.q.trim().toLowerCase();
    var pass = function (r) {
      if (q && String(r.studentName || '').toLowerCase().indexOf(q) < 0) return false;
      if (O.grade !== 'all' && gradeShort(r.studentGrade) !== O.grade) return false;
      return true;
    };
    var list = O.reqs.filter(pass);
    var lo = 14 * 60, hi = 22 * 60, ev = [];
    days.forEach(function (d, di) { occsOn(list, d).forEach(function (o) { ev.push({ di: di, o: o }); lo = Math.min(lo, Math.floor(toM(o.r.slots[0] && o.s) / 60) * 60, Math.floor(toM(o.outS) / 60) * 60); hi = Math.max(hi, Math.ceil(toM(o.outE) / 60) * 60); }); });
    lo = Math.max(6 * 60, lo); hi = Math.min(24 * 60, hi);
    var PX = 46, H = (hi - lo) / 60 * PX;
    var studs = {}; ev.forEach(function (x) { studs[x.o.r.studentUid] = 1; });
    var e1 = days[0], e7 = days[6];
    var h = '<div class="og-tools"><div class="og-search">' + ico('search', 16) + '<input id="og-q" placeholder="학생 이름" value="' + esc(O.q) + '" aria-label="학생 이름 검색"></div>'
      + ['all', '중1', '중2', '중3', '고1', '고2', '고3', 'N수'].map(function (g) { return '<button type="button" class="og-chip' + (O.grade === g ? ' on' : '') + '" data-grade="' + g + '">' + (g === 'all' ? '전체' : g) + '</button>'; }).join('')
      + '<span style="margin-left:auto;display:flex;align-items:center;gap:6px"><button class="og-btn" data-wk="-1" aria-label="지난주" style="width:38px;padding:0">' + ico('chevL', 16) + '</button><b style="font-size:13.5px;min-width:120px;text-align:center">' + md(e1) + ' ~ ' + md(e7) + '</b><button class="og-btn" data-wk="1" aria-label="다음 주" style="width:38px;padding:0">' + ico('chevR', 16) + '</button>' + (O.week ? '<button class="og-btn soft" data-wk="0">이번 주</button>' : '') + '</span></div>';
    var grid = '<div class="og-card og-wk"><h3>주간 학원 시간표<span class="r">학원 다니는 학생 ' + Object.keys(studs).length + '명 · 외출 시간 기준</span></h3><div class="og-wk-in"><div></div>'
      + days.map(function (d) { return '<div class="og-wk-h' + (d === td ? ' today' : '') + '">' + DOW[dowOf(d)] + ' ' + (+d.split('-')[2]) + '</div>'; }).join('')
      + (function () {
        var any = false, cells = days.map(function (d) {
          var a = list.filter(function (r) { return absOn(r, d); }); if (a.length) any = true;
          return '<div class="og-wk-abs">' + a.map(function (r) { return '<button type="button" class="og-wk-ab" data-rev="' + r.id + '" title="' + esc(r.studentName + ' · ' + r.academy + ' · ' + absTxt(r)) + '">' + esc(r.studentName) + '</button>'; }).join('') + '</div>';
        });
        return any ? '<div class="og-wk-absl">결석</div>' + cells.join('') : '';
      })()
      + '<div class="og-wk-hours" style="height:' + H + 'px">' + (function () { var s = ''; for (var t = lo; t <= hi; t += 60) s += '<span style="top:' + ((t - lo) / 60 * PX) + 'px">' + fromM(t) + '</span>'; return s; })() + '</div>'
      + days.map(function (d, di) {
        var mine = ev.filter(function (x) { return x.di === di; }).sort(function (a, b) { return toM(a.o.outS) - toM(b.o.outS); });
        // 겹치면 옆으로 나눔
        var lanes = []; mine.forEach(function (x) { var a = toM(x.o.outS); for (var l = 0; l < lanes.length; l++) if (lanes[l] <= a) break; lanes[l] = toM(x.o.outE); x.lane = l; });
        var nl = Math.max(1, lanes.length);
        return '<div class="og-wk-col' + (d === td ? ' today' : '') + '" style="height:' + H + 'px;background-size:100% ' + PX + 'px">' + mine.map(function (x) {
          var a = toM(x.o.outS), b = toM(x.o.outE), sel = O.sel === x.o.r.studentUid;
          return '<button type="button" class="og-ev' + (sel ? ' sel' : '') + '" data-stu="' + x.o.r.studentUid + '" style="top:' + ((a - lo) / 60 * PX + 1) + 'px;height:' + Math.max(22, (b - a) / 60 * PX - 2) + 'px;left:calc(' + (x.lane / nl * 100) + '% + 3px);right:auto;width:calc(' + (100 / nl) + '% - 6px);--c:' + (x.o.r.kind === 'once' ? '#C9862A' : '#7B1D1D') + '" title="' + esc(x.o.r.studentName + ' · ' + x.o.r.academy + ' ' + x.o.outS + '–' + x.o.outE) + '"><b>' + esc(x.o.r.studentName) + ' ' + esc(x.o.r.subject || x.o.r.academy) + '</b><small>' + x.o.outS + '–' + x.o.outE + '</small></button>';
        }).join('') + '</div>';
      }).join('') + '</div>' + (ev.length ? '' : '<div class="og-empty">이 주에는 학원·외출 일정이 없어요</div>') + '</div>';
    return h + '<div class="og-main">' + grid + '<div class="og-side">' + studentPanel() + '</div></div>';
  }

  function studentPanel() {
    if (!O.sel) return '<div class="og-card"><h3>학생별 일정</h3><div class="og-empty" style="padding:14px 4px">시간표에서 일정을 누르면 그 학생의 학원·외출이 여기에 보여요.<br><br><button class="og-btn soft" data-og="new">' + ico('plus', 15) + '학생 골라 대신 등록</button></div></div>';
    var s = stuOf(O.sel) || {}, list = O.reqs.filter(function (r) { return r.studentUid === O.sel; });
    var name = s.name || (list[0] && list[0].studentName) || '';
    var order = { approved: 1, pending: 2, parent: 2, rejected: 3, ended: 4, cancelled: 5 };
    list.sort(function (a, b) { return (order[a.status] || 9) - (order[b.status] || 9) || ms(b.createdAt) - ms(a.createdAt); });
    return '<div class="og-card"><h3><span class="og-av lg">' + esc(name.slice(0, 1)) + '</span><span style="min-width:0">' + esc(name) + '<small style="display:block;font-size:12px;font-weight:500;color:var(--tx3)">' + esc(gradeShort(s.grade)) + ((s.parents || []).length ? ' · 학부모 ' + s.parents.length + '명 연결' : '') + '</small></span><span class="r"><button class="og-x" data-og="unsel" aria-label="닫기">' + ico('x', 16) + '</button></span></h3>'
      + (list.length ? list.slice(0, 12).map(function (r) {
        return '<div class="og-sp-item"><div class="h"><b>' + esc(r.academy) + '</b>' + tag(r.status) + '<span class="d">' + esc(daysTxt(r)) + '</span></div>'
          + '<p>' + (r.subject ? esc(r.subject) + '<br>' : '') + esc(classTxt(r)) + (r.status === 'approved' ? ' · 외출 ' + esc(outTxt(r)) : '') + (r.kind === 'regular' ? '<br>' + md(r.startDate) + ' ~ ' + (r.endDate ? md(r.endDate) : '') : '') + '</p>'
          + (r.reject && r.status === 'rejected' ? '<p style="color:var(--red)">반려: ' + esc(r.reject.reason) + (r.reject.mode === 'blocked' && !r.reject.unblocked ? ' (재신청 불가)' : '') + '</p>' : '')
          + '<div class="btns"><button class="og-btn" data-rev="' + r.id + '">' + (r.status === 'pending' || r.status === 'parent' ? '검토' : '자세히') + '</button></div></div>';
      }).join('') : '<div class="og-empty" style="padding:12px">신청 내역이 없어요</div>')
      + '<div style="display:flex;gap:8px;margin-top:10px"><button class="og-btn soft" data-og="new-sel" style="flex:1">' + ico('plus', 15) + '이 학생 일정 대신 등록</button><button class="og-btn" data-og="abs-sel" style="flex:none">결석 처리</button></div></div>';
  }

  function vLog() {
    var list = O.reqs.slice().sort(function (a, b) { return ms(b.updatedAt || b.createdAt) - ms(a.updatedAt || a.createdAt); });
    var f = O.logF || 'all';
    if (f !== 'all') list = list.filter(function (r) { return f === 'wait' ? (r.status === 'pending' || r.status === 'parent') : r.status === f; });
    var h = '<div class="og-tools">' + [['all', '전체'], ['wait', '대기'], ['approved', '승인'], ['rejected', '반려'], ['ended', '종료'], ['cancelled', '취소']].map(function (x) { return '<button type="button" class="og-chip' + (f === x[0] ? ' on' : '') + '" data-logf="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
    return h + (list.length ? '<div class="og-list">' + list.slice(0, 120).map(function (r) {
      return '<div class="og-card" style="padding:14px 16px"><div class="og-req" style="padding:0;border:none"><span class="og-av">' + esc((r.studentName || '?').slice(0, 1)) + '</span><div class="t"><b>' + esc(r.studentName) + '</b> ' + tag(r.status) + '<div>' + kindName(r) + ' · ' + esc(r.academy) + '</div><div>' + esc(daysTxt(r)) + ' ' + esc(r.status === 'approved' ? '외출 ' + outTxt(r) : classTxt(r)) + '</div><small>' + (r.decidedByName ? '처리 ' + esc(r.decidedByName) + ' · ' : '') + ago(r.updatedAt || r.createdAt) + '</small></div><button class="og-btn" data-rev="' + r.id + '" style="height:32px;padding:0 10px;font-size:12px">' + (r.status === 'pending' || r.status === 'parent' ? '검토' : '자세히') + '</button></div></div>';
    }).join('') + '</div>' : '<div class="og-card"><div class="og-empty">신청 기록이 없어요</div></div>');
  }

  function pickStudent(cb) {
    var st = O.students.slice().sort(function (a, b) { return (a.name || '').localeCompare(b.name || '', 'ko'); });
    modal('<div class="og-mh"><div><b>학생 고르기</b><small>이 학생의 학원·외출을 대신 등록해요</small></div><button class="og-x" data-og-close aria-label="닫기">' + ico('x', 18) + '</button></div>'
      + '<div class="og-mb"><div class="og-search" style="max-width:none">' + ico('search', 16) + '<input id="og-pq" placeholder="이름 검색" aria-label="학생 검색"></div><div id="og-pl" style="display:flex;flex-direction:column"></div></div>', function (ov) {
        function draw(v) {
          v = (v || '').trim();
          ov.querySelector('#og-pl').innerHTML = st.filter(function (s) { return !v || (s.name || '').indexOf(v) >= 0; }).slice(0, 60).map(function (s) {
            return '<button type="button" data-pick="' + s.uid + '" style="display:flex;align-items:center;gap:10px;padding:10px 4px;border:none;border-top:1px solid var(--border);background:none;font:inherit;cursor:pointer;text-align:left"><span class="og-av">' + esc((s.name || '?').slice(0, 1)) + '</span><b style="font-size:14px;flex:1">' + esc(s.name) + '</b><small style="color:var(--tx3)">' + esc(gradeShort(s.grade)) + '</small></button>';
          }).join('');
        }
        draw(''); ov.querySelector('#og-pq').addEventListener('input', function () { draw(this.value); }); ov.querySelector('#og-pq').focus();
        ov.querySelector('#og-pl').addEventListener('click', function (e) { var b = e.target.closest('[data-pick]'); if (!b) return; var s = stuOf(b.getAttribute('data-pick')); closeModal(); cb(s); });
      });
  }
  function staffNew(s) { if (!s) return; openForm({ staff: true, studentUid: s.uid, studentName: s.name, studentGrade: s.grade, onSubmit: submitStaff }); }

  document.addEventListener('click', function (e) {
    var root = document.getElementById('og-teacher'); if (!root || !root.contains(e.target)) return;
    var t = e.target.closest('[data-tab],[data-rev],[data-occ],[data-dec],[data-og],[data-stu],[data-wk],[data-grade],[data-logf]'); if (!t) return;
    if (t.hasAttribute('data-occ')) { openOcc(t.getAttribute('data-occ')); return; }
    if (t.hasAttribute('data-dec')) { var card = t.closest('[data-alert]'); decide(card.getAttribute('data-alert'), t.getAttribute('data-dec'), card); return; }
    if (t.hasAttribute('data-tab')) { O.tab = t.getAttribute('data-tab'); drawTeacher(); }
    else if (t.hasAttribute('data-rev')) openReview(t.getAttribute('data-rev'));
    else if (t.hasAttribute('data-stu')) { O.sel = t.getAttribute('data-stu'); drawTeacher(); }
    else if (t.hasAttribute('data-wk')) { var v = +t.getAttribute('data-wk'); O.week = v === 0 ? 0 : O.week + v; drawTeacher(); }
    else if (t.hasAttribute('data-grade')) { O.grade = t.getAttribute('data-grade'); drawTeacher(); }
    else if (t.hasAttribute('data-logf')) { O.logF = t.getAttribute('data-logf'); drawTeacher(); }
    else { var a = t.getAttribute('data-og'); if (a === 'print') openPrint(); else if (a === 'new') pickStudent(staffNew); else if (a === 'new-sel') staffNew(stuOf(O.sel) || { uid: O.sel, name: (O.reqs.filter(function (r) { return r.studentUid === O.sel; })[0] || {}).studentName }); else if (a === 'abs-sel') absentQuick(stuOf(O.sel) || { uid: O.sel, name: (O.reqs.filter(function (r) { return r.studentUid === O.sel; })[0] || {}).studentName }); else if (a === 'unsel') { O.sel = null; drawTeacher(); } }
  });
  // 한글 입력 중(조합 중)에 화면을 다시 그리면 'ㄱ ㅣ ㅁ'처럼 낱자로 쪼개짐 → 조합이 끝난 뒤에만 다시 그림
  function ogQ(e) { O.q = e.target.value; var pos = e.target.selectionStart; drawTeacher(); var i = document.getElementById('og-q'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (x) { } } }
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'og-q') { if (e.isComposing || e.target._ogComp) return; ogQ(e); }
  });
  document.addEventListener('compositionstart', function (e) { if (e.target && e.target.id === 'og-q') e.target._ogComp = true; });
  document.addEventListener('compositionend', function (e) { if (e.target && e.target.id === 'og-q') { e.target._ogComp = false; ogQ(e); } });

  /* 사이드바에 '외출 관리'(17) 넣기 — 시간표 바로 위 */
  var ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + IC.door + '</svg>';
  function hookTeacher() {
    if (!window.buildTeacherTabs || !window.renderTeacher || window.buildTeacherTabs._og) return false;
    var _bt = window.buildTeacherTabs;
    window.buildTeacherTabs = function () {
      var r = _bt.apply(this, arguments);
      [['tnav-13', 'tnav-17', 'teacher-nav-item', '<span>외출 관리</span>'], ['tsb-13', 'tsb-17', 'dt-sb-item', '<span class="dt-sb-item-label">외출 관리</span>']].forEach(function (x) {
        var ref = document.getElementById(x[0]); if (!ref || document.getElementById(x[1])) return;
        var a = document.createElement('div'); a.className = x[2]; a.id = x[1]; a.dataset.idx = '17'; a.setAttribute('onclick', 'teacherTab(17)'); a.innerHTML = ICON + x[3];
        ref.parentNode.insertBefore(a, ref);
      });
      setTimeout(function () { css(); listen(); listenOutsFresh(); }, 0); // 기다리지 않고 바로 구독 시작
      if (!O.decTick) O.decTick = setInterval(function () { if (!isStaff()) return; listenOutsFresh(); decorateCards(); }, 30000);
      return r;
    };
    window.buildTeacherTabs._og = true;
    var _rt = window.renderTeacher;
    window.renderTeacher = function (i) {
      if (i === 0) watchStatusHost();
      if (i !== 17) return _rt.apply(this, arguments);
      try { _rt.call(this, -1); } catch (e) { }
      var c = document.getElementById('teacher-content');
      c.innerHTML = '<div class="teacher-content-inner" style="padding-top:22px"><div id="og-host"></div></div>';
      teacherMount(document.getElementById('og-host'));
    };
    return true;
  }
  (function wait(n) { if (!hookTeacher() && n < 200) setTimeout(function () { wait(n + 1); }, 50); })(0);

  /* =====================================================
   *  학생 화면
   * ===================================================== */
  function listenMine() {
    var f = F(), m = me(); if (!m.uid) return;
    if (!O.myOutUnsub) O.myOutUnsub = f.onSnapshot(f.query(f.collection(f.db, 'outings'), f.where('studentUid', '==', m.uid)), function (s) {
      O.myOuts = {}; s.docs.forEach(function (d) { O.myOuts[d.id] = Object.assign({ id: d.id }, d.data()); });
      stuTick(); if (document.getElementById('og-st')) drawStudent();
    }, function () { });
    if (O.myUnsub) return;
    O.myUnsub = f.onSnapshot(f.query(f.collection(f.db, 'outingRequests'), f.where('studentUid', '==', m.uid)), function (s) {
      O.mine = s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
      stuTick(); if (document.getElementById('og-st')) drawStudent();
    }, function () { });
  }
  function openStudent(tab) {
    css(); listenMine();
    if (window.mpCloseSheets) try { window.mpCloseSheets(); } catch (e) { }
    O.stab = tab || 'today';
    var el = document.getElementById('og-st');
    if (!el) { el = document.createElement('div'); el.id = 'og-st'; el.className = 'og-st'; document.body.appendChild(el); }
    drawStudent();
    if (O.stTick) clearInterval(O.stTick);
    O.stTick = setInterval(function () { if (!document.getElementById('og-st')) { clearInterval(O.stTick); return; } if (O.stab === 'today') drawStudent(); }, 30000);
  }
  window.mpOpenOuting = openStudent;
  function closeStudent() { var el = document.getElementById('og-st'); if (el) el.remove(); }

  function drawStudent() {
    var el = document.getElementById('og-st'); if (!el) return;
    var h = '<div class="og-st-in"><div class="og-st-top"><button class="og-ib" data-s="close" aria-label="닫기">' + ico('back', 22, 2) + '</button><h2>학원 · 외출</h2></div>'
      + '<div class="og-seg" role="tablist"><button type="button" role="tab" data-stab="today" class="' + (O.stab === 'today' ? 'on' : '') + '" style="flex:1;justify-content:center">오늘</button><button type="button" role="tab" data-stab="mine" class="' + (O.stab === 'mine' ? 'on' : '') + '" style="flex:1;justify-content:center">내 학원·신청</button></div>'
      + (O.stab === 'mine' ? vMine() : vStuToday()) + '</div>'
      + '<button class="og-fab" data-s="new">' + ico('plus', 18, 2.2) + '학원 · 외출 신청</button>';
    el.innerHTML = h;
  }
  function vStuToday() {
    var td = today(), now = nowM(), occ = occsOn(O.mine, td);
    var stOf = function (o) { return occState(o, outRec(O.myOuts, o)); };
    var cur = occ.filter(function (o) { var x = stOf(o); return x === 'out' || x === 'due' || x === 'late'; })[0];
    var next = occ.filter(function (o) { return stOf(o) === 'before'; })[0];
    var h = '';
    var ab = O.mine.filter(function (r) { return absOn(r, td); })[0];
    if (ab) h += '<div class="og-hero next"><div style="width:52px;height:52px;border-radius:14px;background:#E8EEF6;color:#2F4B6E;display:flex;align-items:center;justify-content:center;flex:none">' + ico('cal', 26) + '</div><div style="min-width:0"><div class="k" style="color:#2F4B6E">오늘은 결석 일정이에요</div><h4>' + esc(ab.academy) + (ab.subject ? ' ' + esc(ab.subject) : '') + '</h4><p style="color:var(--tx3)">' + esc(absTxt(ab)) + ' · 플래너 미제출 벌점 없음</p></div></div>';
    if (cur && stOf(cur) !== 'out') {
      var over = now - toM(cur.outE);
      h += '<div class="og-hero" style="' + (over >= 15 ? 'background:linear-gradient(150deg,#C62828,#8E1B1B)' : '') + '"><div style="min-width:0;flex:1"><div class="k">' + (over > 0 ? '복귀 시각이 ' + over + '분 지났어요' : '돌아올 시간이에요') + '</div><h4>' + esc(cur.r.academy) + '</h4><p>' + cur.outE + '까지 돌아오기로 했어요. 도착하면 눌러 주세요.</p>'
        + '<button class="og-btn" data-s="back" data-id="' + cur.r.id + '" style="margin-top:10px;background:#fff;color:var(--burg);border:none;height:42px;padding:0 18px">' + ico('home', 18) + '복귀했어요</button></div></div>';
    } else if (cur) {
      var a = toM(cur.outS), b = toM(cur.outE), left = b - now, C = 2 * Math.PI * 38, frac = Math.max(0, Math.min(1, left / (b - a)));
      h += '<div class="og-hero"><div class="ring"><svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true"><circle cx="44" cy="44" r="38" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="8"/><circle cx="44" cy="44" r="38" fill="none" stroke="#F3C987" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + (C * frac).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 44 44)"/></svg><div><small>남은 시간</small><b>' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + '</b></div></div>'
        + '<div style="min-width:0"><div class="k">외출 중 · 공부 타이머는 멈춰요</div><h4>' + esc(cur.r.academy) + (cur.r.subject ? ' ' + esc(cur.r.subject) : '') + '</h4><p>' + cur.outE + '까지 돌아와요</p>'
        + '<button class="og-btn" data-s="back" data-id="' + cur.r.id + '" style="margin-top:10px;background:rgba(255,255,255,.16);color:#fff;border:1px solid rgba(255,255,255,.35);height:38px">' + ico('home', 17) + '일찍 돌아왔어요</button></div></div>';
    } else if (next) {
      var m = toM(next.outS) - now;
      h += '<div class="og-hero next"><div style="width:52px;height:52px;border-radius:14px;background:var(--burg-l);color:var(--burg);display:flex;align-items:center;justify-content:center;flex:none">' + ico('walk', 26) + '</div><div style="min-width:0"><div class="k">' + (m < 60 ? m + '분 뒤 외출' : '오늘 ' + next.outS + ' 외출') + '</div><h4>' + esc(next.r.academy) + (next.r.subject ? ' ' + esc(next.r.subject) : '') + '</h4><p style="color:var(--tx3)">' + next.outS + ' 나감 · ' + next.outE + ' 복귀 · 수업 ' + next.s + '–' + next.e + '</p></div></div>';
    }
    // 교시 + 외출 타임라인
    var items = blocks().filter(function (x) { return x.type === 'class'; }).map(function (x) { return { k: 'c', a: toM(x.s), b: toM(x.e), t: x.label, s: x.s, e: x.e }; });
    occ.forEach(function (o) { var rec = outRec(O.myOuts, o); items.push({ k: 'o', a: toM(o.outS), b: toM(o.outE), t: '외출 · ' + o.r.academy + (o.r.subject ? ' ' + o.r.subject : ''), s: o.outS, e: o.outE, back: rec && rec.returnedAt ? fromM(retMin(rec)) : null }); });
    items.sort(function (x, y) { return x.a - y.a || (x.k === 'o' ? -1 : 1); });
    var k = kst();
    h += '<div style="display:flex;align-items:baseline;justify-content:space-between"><b style="font-size:14.5px">오늘 · ' + (k.getMonth() + 1) + '월 ' + k.getDate() + '일 ' + DOW[k.getDay()] + '요일</b><span style="font-size:12px;color:var(--tx3)">' + (occ.length ? '외출 ' + occ.length + '건' : '외출 없는 날') + '</span></div>';
    h += '<div class="og-tlv">' + items.map(function (x) {
      var st = now >= x.b ? 'done' : now >= x.a ? 'cur' : '';
      var overl = x.k === 'c' && occ.some(function (o) { return toM(o.outS) < x.b && toM(o.outE) > x.a; });
      return '<div class="og-tlv-i"><span class="og-dot ' + (x.k === 'o' && !st ? 'out' : st) + '"></span><div class="og-tlv-c' + (x.k === 'o' ? ' out' : '') + '"><div class="h"><b>' + esc(x.t) + '</b><span>' + x.s + '–' + x.e + '</span></div>'
        + (x.k === 'o' && x.back ? '<small style="color:var(--green)">' + x.back + ' 복귀 체크</small>' : x.k === 'o' && st === 'cur' ? '<small>지금 외출 중</small>' : overl ? '<small style="color:#7A4E0B">외출로 일부 빠져요</small>' : '') + '</div></div>';
    }).join('') + '</div>';
    if (!occ.length && !O.mine.length) h += '<div class="og-empty">학원에 다니거나 외출할 일이 있으면 아래 [학원 · 외출 신청]을 눌러 주세요.</div>';
    return h;
  }
  function vMine() {
    var order = { approved: 1, parent: 2, pending: 2, rejected: 3, ended: 4, cancelled: 5 };
    var list = O.mine.filter(function (r) { return r.status !== 'cancelled' || (Date.now() - ms(r.updatedAt)) < 7 * 864e5; }).sort(function (a, b) { return (order[a.status] || 9) - (order[b.status] || 9) || ms(b.createdAt) - ms(a.createdAt); });
    var td = today();
    list = list.filter(function (r) { return !(r.kind === 'once' && r.status === 'approved' && r.date < addD(td, -7)); });
    if (!list.length) return '<div class="og-empty">아직 신청한 학원·외출이 없어요</div>';
    var reg = list.filter(function (r) { return r.kind === 'regular' && r.status === 'approved'; }).length;
    return '<div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:14px">다니는 학원 ' + reg + '곳</b><span style="font-size:12px;color:var(--tx3)">신청 ' + list.length + '건</span></div>'
      + list.map(function (r) {
        var ds = (r.slots || []).map(function (x) { return x.dow; });
        var rej = r.status === 'rejected' && r.reject;
        var canRe = rej && (r.reject.mode === 'resubmit' || r.reject.unblocked);
        var chg = O.mine.filter(function (x) { return x.replaces === r.id && (x.status === 'pending' || x.status === 'parent'); })[0];
        if (r.kind === 'absent') return '<div class="og-card og-sc"><div class="top"><b>' + esc(r.academy) + '</b><span class="og-tag abs">결석·여행</span>' + (r.replaces && r.status !== 'approved' ? '<span class="og-tag gd">변경 신청</span>' : '') + tag(r.status) + '</div>'
          + (r.subject ? '<div class="sub">' + esc(r.subject) + '</div>' : '')
          + '<div class="tm"><div><span>기간</span><b>' + esc(absTxt(r)) + '</b></div></div>'
          + (rej ? '<div class="og-rej"><div class="t"><b>' + esc(r.reject.by === 'parent' ? (r.reject.byName || '학부모님') : tName(r.reject.byName)) + ':</b> ' + esc(r.reject.reason) + (canRe ? '' : '<br><span style="color:var(--red)">같은 내용으로는 다시 신청할 수 없어요. 선생님과 상담해 주세요.</span>') + '</div>' + (canRe ? '<button class="og-btn pri" data-re="' + r.id + '" style="height:36px;font-size:12.5px">고쳐서 다시 신청</button>' : '') + '</div>' : '')
          + chgRow(r, chg) + waitRow(r) + '</div>';
        return '<div class="og-card og-sc"><div class="top"><b>' + esc(r.academy) + '</b>' + (r.kind === 'once' ? '<span class="og-tag once">하루 외출</span>' : '') + (r.replaces && r.status !== 'approved' ? '<span class="og-tag gd">변경 신청</span>' : '') + tag(r.status) + '</div>'
          + (r.subject ? '<div class="sub">' + esc(r.subject) + '</div>' : '')
          + (r.kind === 'regular' ? '<div class="og-days">' + ORDER.map(function (d) { return '<span class="og-day sm' + (ds.indexOf(d) >= 0 ? ' on' : ' off') + '">' + DOW[d] + '</span>'; }).join('') + '</div>' : '<div class="sub">' + esc(mdDow(r.date)) + '</div>')
          + '<div class="tm"><div><span>' + (r.kind === 'once' ? '신청 시간' : '수업') + '</span><b>' + esc(classTxt(r)) + '</b></div>' + (r.status === 'approved' ? '<div class="o"><span>외출</span><b>' + esc(outTxt(r)) + '</b></div>' : '') + '</div>'
          + (r.kind === 'regular' ? '<div class="sub">' + md(r.startDate) + ' ~ ' + (r.endDate ? md(r.endDate) : '') + '</div>' : '')
          + (rej ? '<div class="og-rej"><div class="t"><b>' + esc(r.reject.by === 'parent' ? (r.reject.byName || '학부모님') : tName(r.reject.byName)) + ':</b> ' + esc(r.reject.reason) + (canRe ? '' : '<br><span style="color:var(--red)">같은 내용으로는 다시 신청할 수 없어요. 선생님과 상담해 주세요.</span>') + '</div>' + (canRe ? '<button class="og-btn pri" data-re="' + r.id + '" style="height:36px;font-size:12.5px">고쳐서 다시 신청</button>' : '') + '</div>' : '')
          + chgRow(r, chg) + waitRow(r)
          + '</div>';
      }).join('');
  }
  function waitRow(r) {
    return r.status === 'parent' || r.status === 'pending' ? '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="sub">' + (r.status === 'parent' ? '학부모님이 확인하면 선생님께 넘어가요' : '선생님이 확인하고 있어요') + '</span><button class="og-btn" data-cancel="' + r.id + '" style="height:32px;font-size:12px">신청 취소</button></div>' : '';
  }
  /* 승인된 일정: [일정 변경 신청] — 이미 신청 중이면 안내만 */
  function chgRow(r, chg) {
    if (r.status !== 'approved') return '';
    var past = r.kind === 'once' ? r.date < today() : r.kind === 'absent' ? (r.endDate || r.startDate) < today() : false;
    if (past) return '';
    if (chg) return '<div class="sub" style="color:#7A4E0B">변경 신청 중 · ' + esc(daysTxt(chg)) + (chg.kind === 'absent' ? '' : ' ' + esc(classTxt(chg))) + ' — 선생님이 승인하면 바뀌어요</div>';
    return '<div style="display:flex;justify-content:flex-end"><button class="og-btn" data-chg="' + r.id + '" style="height:34px;font-size:12.5px">' + ico('cal', 15) + '일정 변경 신청</button></div>';
  }
  document.addEventListener('click', function (e) {
    var root = document.getElementById('og-st'); if (!root || !root.contains(e.target)) return;
    var t = e.target.closest('[data-s],[data-stab],[data-re],[data-cancel],[data-chg]'); if (!t) return;
    if (t.hasAttribute('data-chg')) { var rc = O.mine.filter(function (x) { return x.id === t.getAttribute('data-chg'); })[0]; if (rc) openForm({ req: rc, mode: 'change', onSubmit: submitChange }); return; }
    if (t.hasAttribute('data-stab')) { O.stab = t.getAttribute('data-stab'); drawStudent(); return; }
    if (t.hasAttribute('data-re')) { var r = O.mine.filter(function (x) { return x.id === t.getAttribute('data-re'); })[0]; if (r) openForm({ req: r }); return; }
    if (t.hasAttribute('data-cancel')) {
      var id = t.getAttribute('data-cancel'), rq = O.mine.filter(function (x) { return x.id === id; })[0];
      if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = '정말 취소할까요?'; t.classList.add('pri'); return; }
      var f = F(); f.updateDoc(f.doc(f.db, 'outingRequests', id), { status: 'cancelled', parentOk: null, updatedAt: f.serverTimestamp(), history: (rq.history || []).concat([hist('학생이 취소')]) }).then(function () { toast('신청을 취소했어요'); }, function (er) { toast('취소하지 못했어요: ' + er.message); });
      return;
    }
    var a = t.getAttribute('data-s');
    if (a === 'back') { doReturn(t.getAttribute('data-id'), t); return; }
    if (a === 'close') closeStudent();
    else if (a === 'new') openForm({});
  });

  function doReturn(reqId, btn) {
    var o = occsOn(O.mine, today()).filter(function (x) { return x.r.id === reqId; })[0]; if (!o) return;
    if (btn) btn.disabled = true;
    markReturn(o, 'student').then(function () { toast('복귀 체크했어요. 다시 공부를 시작해 볼까요?'); }, function (e) { if (btn) btn.disabled = false; toast('저장하지 못했어요: ' + (e.message || e)); });
  }
  /* 학생: 30초마다 — 외출 중 타이머 멈춤 · 상단 알림 띠 · 오늘 할 일 한 줄 */
  function stuTick() {
    var p = me().profile || {}; if (p.role !== 'student') return;
    css();
    var td = today(), now = nowM(), occ = occsOn(O.mine, td);
    var live = occ.map(function (o) { return { o: o, st: occState(o, outRec(O.myOuts, o)) }; });
    // 1) 외출 시작 → 타이머 멈춤 (외출마다 한 번)
    live.forEach(function (x) {
      if (x.st !== 'out' && x.st !== 'gone' && x.st !== 'moved') return;
      var k = 'og_pause_' + outKey(x.o.r.id, td);
      try { if (sessionStorage.getItem(k)) return; } catch (e) { }
      try { if (F().timerRunning && F().timerRunning() && window.togglePause) { window.togglePause(); toast('외출 시간이라 공부 타이머를 멈췄어요'); } sessionStorage.setItem(k, '1'); } catch (e) { }
    });
    // 2) 상단 띠: 외출 중 / 돌아올 시간 / 미복귀
    var cur = live.filter(function (x) { return x.st === 'out' || x.st === 'due' || x.st === 'late'; })[0];
    var fl = document.getElementById('og-float'), onStu = document.getElementById('screen-student') && document.getElementById('screen-student').classList.contains('active');
    var hide = false; try { hide = sessionStorage.getItem('og_float_hide') === (cur ? outKey(cur.o.r.id, td) + cur.st : ''); } catch (e) { }
    if (!cur || !onStu || document.getElementById('og-st') || hide) { if (fl) fl.remove(); }
    else {
      if (!fl) { fl = document.createElement('div'); fl.id = 'og-float'; document.body.appendChild(fl); }
      var over = now - toM(cur.o.outE);
      fl.className = 'og-float' + (cur.st === 'late' ? ' late' : '');
      fl.innerHTML = ico('walk', 18) + '<span>' + (cur.st === 'out' ? '<b>외출 중</b> · ' + cur.o.outE + '까지 복귀' : cur.st === 'due' ? '<b>돌아올 시간</b> · ' + cur.o.outE : '<b>복귀 ' + over + '분 늦음</b>') + '</span>'
        + '<button type="button" data-fl="back">복귀했어요</button><button type="button" class="x" data-fl="x" aria-label="띠 숨기기">' + ico('x', 16) + '</button>';
      fl.onclick = function (e) {
        var b = e.target.closest('[data-fl]'); if (!b) return;
        if (b.getAttribute('data-fl') === 'x') { try { sessionStorage.setItem('og_float_hide', outKey(cur.o.r.id, td) + cur.st); } catch (er) { } fl.remove(); return; }
        doReturn(cur.o.r.id, b);
      };
    }
    // 3) 오늘 할 일 목록에 외출 한 줄 (기록에는 넣지 않고 화면에만)
    O.todayOcc = live;
    paintTodoRows();
  }
  function paintTodoRows() {
    var list = document.getElementById('todo-list'); if (!list) return;
    var live = O.todayOcc || [];
    var sig = live.map(function (x) { return x.o.r.id + x.st; }).join('|');
    var have = list.querySelectorAll('.og-vrow');
    if (have.length === live.length && list.getAttribute('data-og') === sig && (!live.length || list.firstElementChild && list.firstElementChild.classList.contains('og-vrow'))) return;
    have.forEach(function (n) { n.remove(); });
    list.setAttribute('data-og', sig);
    if (!live.length) return;
    var html = live.map(function (x) {
      var done = x.st === 'back' || x.st === 'lateBack' || x.st === 'gone' || x.st === 'moved', o = x.o, rec = outRec(O.myOuts, o);
      var meta = o.via && !rec ? (x.st === 'moved' ? '<span class="hv2-m-done">' + esc(o.via.r.academy) + '(으)로 바로 이동</span>' : '<span>' + o.outS + ' 출발 · 끝나면 바로 ' + esc(o.via.r.academy) + '(으)로 가요</span>') : o.early ? (x.st === 'gone' ? '<span class="hv2-m-done">' + o.outS + ' 조퇴 · 오늘 하원</span>' : '<span>' + o.outS + ' 조퇴 · 오늘은 돌아오지 않아요</span>') : done ? '<span class="hv2-m-done">' + fromM(retMin(rec)) + ' 복귀</span>' : x.st === 'out' ? '<span class="hv2-m-run">● 외출 중 · ' + o.outE + '까지 복귀</span>' : x.st === 'before' ? '<span>' + o.outS + ' 나감 · ' + o.outE + ' 복귀</span>' : '<span style="color:var(--red);font-weight:700">복귀 체크가 필요해요</span>';
      return '<div class="todo-item hv2-row og-vrow' + (done ? ' done' : x.st === 'out' ? ' progressing' : '') + '" role="button" tabindex="0" onclick="mpOpenOuting(\'today\')" style="cursor:pointer">'
        + '<span class="todo-check-hit hv2-ck hv2-ck-' + (done ? 'done' : 'idle') + '" aria-hidden="true"><span class="hv2-ckc">' + (done ? ico('check', 13, 3.2) : ico('walk', 13, 2.2)) + '</span></span>'
        + '<span class="hv2-chip" style="--c:#7B1D1D">' + (o.early ? '조퇴' : '외출') + '</span>'
        + '<div class="hv2-rt"><div class="hv2-rtt">' + esc(o.outS + ' ' + o.r.academy + (o.early ? ' 조퇴' : ' 외출')) + '</div><div class="hv2-rtm">' + meta + '</div></div>'
        + '<span class="hv2-edit hv2-open" aria-hidden="true">' + ico('chevR', 15, 2.4) + '</span></div>';
    }).join('');
    list.insertAdjacentHTML('afterbegin', html);
  }
  O._tick = function () { stuTick(); };
  (function watchTodos() {
    function loop() {
      try {
        if (!F() || !F().me) return;
        var p = me().profile || {}; if (p.role !== 'student') return;
        var list = document.getElementById('todo-list');
        if (list && !list._ogObs && window.MutationObserver) { list._ogObs = true; new MutationObserver(function () { if (!list.querySelector('.og-vrow') && (O.todayOcc || []).length) { list.removeAttribute('data-og'); paintTodoRows(); } }).observe(list, { childList: true }); }
        listenMine(); stuTick();
      } catch (e) { }
    }
    setInterval(loop, 30000);
    [3000, 8000, 15000].forEach(function (t) { setTimeout(loop, t); });
  })();

  /* 학생 시간표 창에 [학원·외출] 버튼 */
  (function hookTT(n) {
    if (!window.mpOpenTimetable) { if (n < 200) setTimeout(function () { hookTT(n + 1); }, 50); return; }
    var _o = window.mpOpenTimetable;
    window.mpOpenTimetable = function () {
      var r = _o.apply(this, arguments);
      if (isStaff()) return r;
      (function add(k) {
        var h = document.querySelector('.mp-sheet h3, .mp-ov h3');
        var hs = Array.prototype.slice.call(document.querySelectorAll('h3')).filter(function (x) { return /시간표/.test(x.textContent) && x.offsetParent; });
        h = hs[hs.length - 1];
        if (!h) { if (k < 40) setTimeout(function () { add(k + 1); }, 60); return; }
        if (h.parentNode.querySelector('.og-ttbtn')) return;
        var b = document.createElement('button'); b.className = 'og-btn pri og-ttbtn'; b.type = 'button';
        b.style.cssText = 'width:100%;height:46px;margin:4px 0 10px;font-size:14px';
        b.innerHTML = ico('walk', 18) + '학원 · 외출 (신청·오늘 일정)';
        b.onclick = function () { openStudent('today'); };
        css(); h.parentNode.insertBefore(b, h.nextSibling);
      })(0);
      return r;
    };
  })(0);
})();
