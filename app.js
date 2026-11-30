/* ==========================================================================
   Clover Office — app.js
   cream/pastel dashboard · 일정 / 프로젝트 / 자동 감시 / 회고 · 체크
   localStorage 저장 + 공개 MQTT 릴레이(동기화 코드) 실시간 공유
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------- constants */
  var STORE_KEY = 'clover-office:v1';
  var SETTINGS_KEY = 'clover-office:v1:settings';
  var CLIENT = 'co' + Math.random().toString(36).slice(2, 9);
  var KINDS = ['schedules', 'projects', 'watchers', 'memos', 'checks'];
  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];

  /* ---------------------------------------------------------------- dates */
  function pad(n) { return String(n).padStart(2, '0'); }
  function isoOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayISO() { return isoOf(new Date()); }
  function addDays(iso, n) {
    var p = iso.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    d.setDate(d.getDate() + n);
    return isoOf(d);
  }
  function dayLabel(iso) {
    var t = todayISO();
    if (iso === t) return '오늘';
    if (iso === addDays(t, 1)) return '내일';
    if (iso === addDays(t, -1)) return '어제';
    var p = iso.split('-').map(Number);
    var w = new Date(p[0], p[1] - 1, p[2]).getDay();
    return (p[1]) + '/' + p[2] + ' (' + WEEK[w] + ')';
  }
  function shortDate(iso) {
    var p = iso.split('-').map(Number);
    return p[1] + '/' + p[2];
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  /* ---------------------------------------------------------------- state */
  var state = null;
  var settings = null;
  var bus = null;
  var syncState = 'connecting';
  var sayIndex = 0;
  var editing = null;
  var detailKind = null;
  var toastTimer = null;

  function seedState() {
    var now = Date.now();
    var t = todayISO();
    var tm = addDays(t, 1);
    return {
      schedules: {
        s1: { id: 's1', date: tm, time: '08:25', title: '수원페이', done: false, updatedAt: now },
        s2: { id: 's2', date: tm, time: '10:00', title: '피아노결제', done: false, updatedAt: now },
        s3: { id: 's3', date: tm, time: '11:00', title: '라오스 프로젝트', done: false, updatedAt: now }
      },
      projects: {
        p1: {
          id: 'p1', title: '라오스 프로젝트', updatedAt: now,
          tasks: [
            { id: 'p1t1', text: '시스템 사용자 정보 등록', done: false },
            { id: 'p1t2', text: '그룹 정보 등록', done: false },
            { id: 'p1t3', text: '권한 점검', done: false }
          ]
        }
      },
      watchers: {
        w1: { id: 'w1', title: '크레마클럽 반값 핫딜', interval: '6h', note: '예스24', active: true, updatedAt: now }
      },
      memos: {
        m1: { id: 'm1', date: t, text: '라오스 프로젝트 시작', updatedAt: now }
      },
      checks: {
        c1: { id: 'c1', text: '수원페이 잔액 확인', done: false, doneAt: '', updatedAt: now },
        c2: { id: 'c2', text: '피아노 결제 카드 확인', done: false, doneAt: '', updatedAt: now },
        c3: { id: 'c3', text: '라오스 프로젝트 자료 정리', done: true, doneAt: t, updatedAt: now }
      }
    };
  }

  function normalize(s) {
    var base = { schedules: {}, projects: {}, watchers: {}, memos: {}, checks: {} };
    if (!s || typeof s !== 'object') return base;
    KINDS.forEach(function (k) {
      var src = s[k];
      if (!src || typeof src !== 'object') return;
      Object.keys(src).forEach(function (id) {
        var it = src[id];
        if (!it || typeof it !== 'object') return;
        it.id = it.id || id;
        if (!it.updatedAt) it.updatedAt = Date.now();
        if (k === 'projects' && !Array.isArray(it.tasks)) it.tasks = [];
        if (k === 'projects') {
          it.tasks.forEach(function (t) { if (!t.id) t.id = uid('t'); });
        }
        base[k][id] = it;
      });
    });
    return base;
  }

  function loadState() {
    var raw = null;
    try { raw = localStorage.getItem(STORE_KEY); } catch (e) {}
    if (!raw) return seedState();
    try {
      var parsed = JSON.parse(raw);
      var s = normalize(parsed);
      if (!Object.keys(s.schedules).length && !Object.keys(s.checks).length &&
          !Object.keys(s.projects).length && !Object.keys(s.memos).length &&
          !Object.keys(s.watchers).length) return seedState();
      return s;
    } catch (e) { return seedState(); }
  }

  function saveLocal() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function loadSettings() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); } catch (e) {}
    var room = (s && s.room) || '0501';
    var mode = (s && s.mode) || 'relay';
    var h = (location.hash || '').match(/r=([A-Za-z0-9_-]{1,8})/);
    if (h) room = h[1];
    return { room: room, mode: mode };
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
  }

  /* --------------------------------------------------------------- helpers */
  function live(kind) {
    var out = [];
    var src = state[kind] || {};
    Object.keys(src).forEach(function (id) {
      var it = src[id];
      if (it && !it.deleted) out.push(it);
    });
    return out;
  }
  function byDateTime(a, b) {
    return (a.date + a.time).localeCompare(b.date + b.time);
  }
  function upcomingSchedules() {
    var t = todayISO();
    return live('schedules').filter(function (s) { return !s.done && s.date >= t; }).sort(byDateTime);
  }
  function openTasks() {
    var n = 0;
    live('projects').forEach(function (p) {
      p.tasks.forEach(function (t) { if (!t.done) n++; });
    });
    return n;
  }
  function doneToday() {
    var t = todayISO();
    var n = live('schedules').filter(function (s) { return s.done && s.date === t; }).length;
    n += live('checks').filter(function (c) { return c.done && c.doneAt === t; }).length;
    return n;
  }

  /* ---------------------------------------------------------------- toast */
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  /* -------------------------------------------------------------- mutation */
  function touch(kind, id, fn) {
    var item = state[kind][id];
    if (!item) return;
    fn(item);
    item.updatedAt = Date.now();
    saveLocal();
    publishItems(kind, [id]);
    renderAll();
  }
  function removeItem(kind, id) {
    var item = state[kind][id];
    if (!item) return;
    item.deleted = true;
    item.updatedAt = Date.now();
    saveLocal();
    publishItems(kind, [id]);
    renderAll();
  }
  function addItem(kind, item) {
    state[kind][item.id] = item;
    saveLocal();
    publishItems(kind, [item.id]);
    renderAll();
  }

  /* ----------------------------------------------------------------- sync */
  function publishItems(kind, ids) {
    if (!bus) return;
    var d = {};
    var any = false;
    ids.forEach(function (id) {
      if (state[kind] && state[kind][id]) { d[id] = state[kind][id]; any = true; }
    });
    if (any) bus.send({ t: 's', f: CLIENT, k: kind, d: d });
  }
  function publishAll() {
    if (!bus) return;
    KINDS.forEach(function (k) {
      bus.send({ t: 's', f: CLIENT, k: k, d: state[k] });
    });
  }

  function mergeOne(kind, item) {
    if (!item || !item.id) return false;
    var cur = state[kind][item.id];
    if (!cur || (item.updatedAt || 0) > (cur.updatedAt || 0)) {
      state[kind][item.id] = item;
      return true;
    }
    return false;
  }
  function onMessage(m) {
    if (!m || m.f === CLIENT) return;
    if (m.t === 'q') { publishAll(); return; }
    if (m.t !== 's') return;
    var changed = false;
    if (m.all) {
      KINDS.forEach(function (k) {
        var d = m.all[k] || {};
        Object.keys(d).forEach(function (id) { if (mergeOne(k, d[id])) changed = true; });
      });
    } else if (m.k && m.d && state[m.k]) {
      Object.keys(m.d).forEach(function (id) { if (mergeOne(m.k, m.d[id])) changed = true; });
    }
    if (changed) { saveLocal(); renderAll(); }
  }

  function setSyncState(st) {
    syncState = st;
    var badge = document.getElementById('liveBadge');
    badge.dataset.sync = st;
    var el = document.getElementById('syncStatus');
    if (el) {
      el.dataset.sync = st;
      el.textContent =
        st === 'on' ? '실시간 연결됨 · 코드 ' + settings.room :
        st === 'off' ? '연결이 끊겼어요. 다시 연결을 시도합니다.' :
        '연결 중… (코드 ' + settings.room + ')';
    }
  }

  function connectSync() {
    if (bus) { try { bus.close(); } catch (e) {} bus = null; }
    setSyncState('connecting');
    if (typeof window.SYNC === 'undefined') { setSyncState('off'); return; }
    bus = window.SYNC.create(settings.mode, {
      room: settings.room,
      topicRoot: 'clover-office/v1',
      onStatus: function (st) {
        setSyncState(st);
        if (st === 'on') {
          bus.send({ t: 'q', f: CLIENT });
          setTimeout(publishAll, 500);
        }
      },
      onMessage: onMessage
    });
    bus.connect();
  }

  /* -------------------------------------------------------------- metrics */
  function renderMetrics() {
    var mods = live('watchers').filter(function (w) { return w.active; }).length + live('projects').length;
    var vals = [
      { k: 'mod', label: '가동 모듈', n: mods },
      { k: 'done', label: '오늘 완료', n: doneToday() },
      { k: 'run', label: '진행 중', n: upcomingSchedules().length + openTasks() },
      { k: 'memo', label: '대기 메모', n: live('memos').length }
    ];
    document.getElementById('metrics').innerHTML = vals.map(function (v) {
      return '<button class="metric" type="button" data-k="' + v.k + '" aria-label="' + v.label + ' ' + v.n + '">' +
        '<b>' + v.n + '</b><small>' + v.label + '</small></button>';
    }).join('');
  }

  /* ---------------------------------------------------------------- cards */
  var CARDS = [
    { kind: 'schedules', cls: 'pink', emo: '📅', title: '일정' },
    { kind: 'projects', cls: 'blue', emo: '🚀', title: '프로젝트' },
    { kind: 'watchers', cls: 'green', emo: '🔍', title: '자동 감시' },
    { kind: 'memos', cls: 'amber', emo: '📝', title: '회고 · 메모' }
  ];

  function cardContent(kind) {
    var lines = [], badge = '';
    if (kind === 'schedules') {
      var up = upcomingSchedules();
      var t = todayISO();
      var todayUp = up.filter(function (s) { return s.date === t; });
      var sameDay = up.length && up.every(function (s) { return s.date === up[0].date; });
      badge = sameDay ? dayLabel(up[0].date) + ' ' + up.length : '예약 ' + up.length;
      (todayUp.length ? todayUp : up).slice(0, 3).forEach(function (s) {
        lines.push('<div class="card-line"><span class="t">' + esc(s.time) + '</span><span class="x">' +
          esc(s.title) + '</span></div>');
      });
      if (!up.length) lines.push('<div class="card-empty">잡힌 일정이 없어요. 여유로운 하루!</div>');
      else if (up.length > 3) lines.push('<div class="card-more">외 ' + (up.length - 3) + '건 더</div>');
    }
    if (kind === 'projects') {
      var ps = live('projects');
      var remaining = openTasks();
      badge = remaining ? remaining + '개 남음' : '완료';
      ps.slice(0, 1).forEach(function (p) {
        var d = p.tasks.filter(function (x) { return x.done; }).length;
        lines.push('<div class="card-line"><span class="t">' + d + '/' + p.tasks.length + '</span><span class="x">' + esc(p.title) + '</span></div>');
        p.tasks.filter(function (x) { return !x.done; }).slice(0, 2).forEach(function (x) {
          lines.push('<div class="card-line sub"><span class="x">' + esc(x.text) + '</span></div>');
        });
      });
      if (!ps.length) lines.push('<div class="card-empty">진행 중인 프로젝트를 추가해 보세요.</div>');
      else if (ps.length > 1) lines.push('<div class="card-more">프로젝트 ' + ps.length + '개</div>');
    }
    if (kind === 'watchers') {
      var ws = live('watchers');
      var on = ws.filter(function (w) { return w.active; }).length;
      badge = on + '개 감시';
      ws.slice(0, 3).forEach(function (w) {
        lines.push('<div class="card-line"><span class="t">' + esc(w.interval) + '</span><span class="x">' +
          esc(w.title) + '</span></div>');
      });
      if (!ws.length) lines.push('<div class="card-empty">지켜볼 핫딜·공지를 등록해 두세요.</div>');
      else if (ws.length < 2) lines.push('<div class="card-more">클로버가 주기마다 확인해요</div>');
    }
    if (kind === 'memos') {
      var ms = live('memos').slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
      badge = ms.length + '개';
      ms.slice(0, 3).forEach(function (m) {
        lines.push('<div class="card-line"><span class="t">' + shortDate(m.date) + '</span><span class="x">' + esc(m.text) + '</span></div>');
      });
      if (!ms.length) lines.push('<div class="card-empty">오늘의 한 줄을 남겨 보세요.</div>');
      else if (ms.length < 2) lines.push('<div class="card-more">짧아도 괜찮아요, 한 줄이면 충분해요</div>');
    }
    return { lines: lines.join(''), badge: badge };
  }

  function renderCards() {
    document.getElementById('cards').innerHTML = CARDS.map(function (c) {
      var info = cardContent(c.kind);
      return '<article class="card is-' + c.cls + '">' +
        '<div class="card-head">' +
          '<div class="card-title"><span class="emo" aria-hidden="true">' + c.emo + '</span>' + c.title + '</div>' +
          '<span class="card-badge">' + info.badge + '</span>' +
        '</div>' +
        '<div class="card-body">' + info.lines + '</div>' +
        '<button class="card-btn" type="button" data-open="' + c.kind + '">상세 보기 <span class="arw" aria-hidden="true">→</span></button>' +
      '</article>';
    }).join('');
  }

  /* ------------------------------------------------------------------ say */
  function sayLines() {
    var t = todayISO();
    var up = upcomingSchedules();
    var remain = live('checks').filter(function (c) { return !c.done; }).length;
    var prj = live('projects')[0];
    var task = prj && prj.tasks.filter(function (x) { return !x.done; })[0];
    var w = live('watchers').filter(function (x) { return x.active; })[0];
    var done = doneToday();
    var out = [];
    if (up.length) {
      out.push('일정 <b class="hl">' + up.length + '건</b> 남았고, 체크 <b class="hl">' + remain + '개</b> 남았어!');
    } else {
      out.push('오늘 남은 일정은 없어. 체크 <b class="hl">' + remain + '개</b>만 마저 하자!');
    }
    if (prj && task) out.push('「' + esc(prj.title) + '」 진행 중 — 다음은 <b class="hl">' + esc(task.text) + '</b>!');
    else if (prj) out.push('「' + esc(prj.title) + '」 작업이 모두 끝났어. 멋져!');
    if (w) out.push(esc(w.title) + ', <b class="hl">' + esc(w.interval) + '</b>마다 지켜보는 중이야.');
    out.push('오늘 <b class="hl">' + done + '개</b> 완료. 천천히 가도 괜찮아!');
    return out;
  }

  function renderSay() {
    var lines = sayLines();
    sayIndex = sayIndex % lines.length;
    document.getElementById('sayText').innerHTML = lines[sayIndex];
  }

  /* ------------------------------------------------------------- schedule */
  function scheduleRow(s, opts) {
    opts = opts || {};
    var isEditing = editing && editing.kind === 'schedules' && editing.id === s.id;
    if (isEditing) {
      return '<form class="row form-row" data-kind="schedules" data-id="' + s.id + '">' +
        '<div class="form-grid">' +
          '<input class="wide" name="title" value="' + esc(s.title) + '" maxlength="40" required aria-label="일정 이름">' +
          '<input type="date" name="date" value="' + s.date + '" required aria-label="날짜">' +
          '<input type="time" name="time" value="' + s.time + '" required aria-label="시간">' +
        '</div>' +
        '<div class="mini-acts"><button class="mini-btn" type="button" data-act="cancel">취소</button>' +
        '<button class="mini-btn primary" type="submit">저장</button></div>' +
      '</form>';
    }
    var meta = opts.dateLabel === false ? s.time : s.time + ' · ' + dayLabel(s.date);
    return '<div class="row' + (s.done ? ' done' : '') + '" data-kind="schedules" data-id="' + s.id + '">' +
      '<button class="tick" type="button" data-act="tick" aria-label="완료 표시" aria-pressed="' + (!!s.done) + '">✓</button>' +
      '<div class="row-main"><div class="row-title">' + esc(s.title) + '</div>' +
      '<div class="row-meta">' + esc(meta) + '</div></div>' +
      '<div class="row-acts">' +
        '<button class="icon-act" type="button" data-act="edit" aria-label="수정">✎</button>' +
        '<button class="icon-act" type="button" data-act="del" aria-label="삭제">🗑</button>' +
      '</div></div>';
  }

  function sortedSchedules() {
    var t = todayISO();
    return live('schedules').slice().sort(function (a, b) {
      var ra = (!a.done && a.date >= t) ? 0 : 1;
      var rb = (!b.done && b.date >= t) ? 0 : 1;
      if (ra !== rb) return ra - rb;
      return byDateTime(a, b);
    });
  }

  function renderSchedule() {
    var all = sortedSchedules();
    var up = upcomingSchedules();
    document.getElementById('scheduleBadge').textContent = '예약 ' + up.length;
    var list = document.getElementById('scheduleList');
    if (!all.length) {
      list.innerHTML = '<div class="empty">아직 일정이 없어요.<br>위에서 첫 일정을 추가해 보세요.</div>';
      return;
    }
    var html = '';
    var lastLabel = null;
    all.forEach(function (s) {
      var label = dayLabel(s.date);
      var isGrouped = all.length > 6;
      if (isGrouped && label !== lastLabel) {
        html += '<div class="row-meta" style="padding:6px 4px 0;font-weight:800;color:#A2927C">' + esc(label) + '</div>';
        lastLabel = label;
      }
      html += scheduleRow(s, { dateLabel: !isGrouped });
    });
    list.innerHTML = html;
  }

  /* ---------------------------------------------------------------- checks */
  function renderChecks() {
    var items = live('checks').slice().sort(function (a, b) {
      if (!!a.done !== !!b.done) return a.done ? 1 : -1;
      return (a.updatedAt || 0) - (b.updatedAt || 0);
    });
    var done = items.filter(function (c) { return c.done; }).length;
    document.getElementById('checkBadge').textContent = done + '/' + items.length;
    var bar = document.getElementById('checkProgress');
    bar.style.width = items.length ? Math.round(done / items.length * 100) + '%' : '0%';
    document.getElementById('clearDoneChecks').hidden = done === 0;
    var list = document.getElementById('checkList');
    if (!items.length) {
      list.innerHTML = '<div class="empty">체크할 일을 추가해 보세요.</div>';
      return;
    }
    list.innerHTML = items.map(function (c) {
      return '<div class="row' + (c.done ? ' done' : '') + '" data-kind="checks" data-id="' + c.id + '">' +
        '<button class="tick" type="button" data-act="tick" aria-label="체크" aria-pressed="' + (!!c.done) + '">✓</button>' +
        '<div class="row-main"><div class="row-title">' + esc(c.text) + '</div>' +
        (c.done && c.doneAt ? '<div class="row-meta">' + dayLabel(c.doneAt) + ' 완료</div>' : '') + '</div>' +
        '<div class="row-acts"><button class="icon-act" type="button" data-act="del" aria-label="삭제">🗑</button></div>' +
      '</div>';
    }).join('');
  }

  /* ---------------------------------------------------------------- detail */
  var DETAIL_TITLES = {
    schedules: '📅 일정', projects: '🚀 프로젝트',
    watchers: '🔍 자동 감시', memos: '📝 회고 · 메모'
  };
  var DETAIL_FOOT = {
    schedules: '일정은 이 기기에 저장되고, 같은 동기화 코드를 쓰는 기기와 실시간으로 함께 바뀝니다.',
    projects: '프로젝트 작업을 눌러 완료 표시할 수 있어요. 진행률이 카드와 요약에 바로 반영됩니다.',
    watchers: '감시 항목은 기록용이에요. 실제 확인은 클로버의 예약 작업이 맡고, 여기서 결과를 함께 봅니다.',
    memos: '짧아도 괜찮아요. 오늘의 한 줄이 쌓이면 회고가 됩니다.'
  };

  function detailFormHTML(kind) {
    if (kind === 'schedules') {
      return '<input class="wide" name="title" maxlength="40" placeholder="일정 이름 (예: 수원페이)" required>' +
        '<input type="date" name="date" value="' + todayISO() + '" required aria-label="날짜">' +
        '<input type="time" name="time" value="09:00" required aria-label="시간">' +
        '<button class="add-btn" type="submit">일정 추가</button>';
    }
    if (kind === 'projects') {
      return '<input class="wide" name="title" maxlength="40" placeholder="프로젝트 이름" required>' +
        '<button class="add-btn" type="submit">프로젝트 추가</button>';
    }
    if (kind === 'watchers') {
      return '<input class="wide" name="title" maxlength="40" placeholder="감시할 것 (예: 크레마클럽 반값 핫딜)" required>' +
        '<input name="interval" maxlength="10" placeholder="주기 (예: 6h)" value="6h">' +
        '<input name="note" maxlength="24" placeholder="메모 (예: 예스24)">' +
        '<button class="add-btn" type="submit">감시 추가</button>';
    }
    return '<textarea class="wide" name="text" maxlength="160" placeholder="오늘의 회고 한 줄" required></textarea>' +
      '<button class="add-btn" type="submit">메모 추가</button>';
  }

  function projectBlock(p) {
    var d = p.tasks.filter(function (t) { return t.done; }).length;
    var tasks = p.tasks.map(function (t) {
      return '<button class="task' + (t.done ? ' done' : '') + '" type="button" data-act="task" data-pid="' + p.id + '" data-tid="' + t.id + '">' +
        '<i aria-hidden="true">✓</i><span>' + esc(t.text) + '</span></button>';
    }).join('') || '<div class="card-empty">작업을 추가해 보세요.</div>';
    return '<div class="proj" data-kind="projects" data-id="' + p.id + '">' +
      '<div class="proj-head">' +
        '<div class="proj-title">' + esc(p.title) + '</div>' +
        '<span class="proj-meta">' + d + '/' + p.tasks.length + '</span>' +
        '<button class="icon-act" type="button" data-act="del" aria-label="삭제">🗑</button>' +
      '</div>' +
      '<div class="proj-tasks">' + tasks + '</div>' +
      '<form class="task-add" data-pid="' + p.id + '">' +
        '<input name="text" maxlength="40" placeholder="작업 추가" aria-label="작업 추가">' +
        '<button type="submit" aria-label="작업 추가">+</button>' +
      '</form>' +
    '</div>';
  }

  function detailRow(kind, item) {
    var isEditing = editing && editing.kind === kind && editing.id === item.id;
    if (isEditing) {
      if (kind === 'schedules') return scheduleRow(item);
      var fields = '';
      if (kind === 'memos') {
        fields = '<textarea class="wide" name="text" maxlength="160" required aria-label="메모">' + esc(item.text) + '</textarea>';
      } else if (kind === 'watchers') {
        fields = '<input class="wide" name="title" maxlength="40" value="' + esc(item.title) + '" required aria-label="이름">' +
          '<input name="interval" maxlength="10" value="' + esc(item.interval) + '" aria-label="주기">' +
          '<input name="note" maxlength="24" value="' + esc(item.note || '') + '" aria-label="메모">';
      } else {
        fields = '<input class="wide" name="title" maxlength="40" value="' + esc(item.title) + '" required aria-label="이름">';
      }
      return '<form class="row form-row" data-kind="' + kind + '" data-id="' + item.id + '">' +
        '<div class="form-grid">' + fields + '</div>' +
        '<div class="mini-acts"><button class="mini-btn" type="button" data-act="cancel">취소</button>' +
        '<button class="mini-btn primary" type="submit">저장</button></div></form>';
    }
    if (kind === 'memos') {
      return '<div class="row" data-kind="memos" data-id="' + item.id + '">' +
        '<div class="row-main"><div class="row-title wrap">' + esc(item.text) + '</div>' +
        '<div class="row-meta">' + esc(dayLabel(item.date)) + '</div></div>' +
        '<div class="row-acts">' +
          '<button class="icon-act" type="button" data-act="edit" aria-label="수정">✎</button>' +
          '<button class="icon-act" type="button" data-act="del" aria-label="삭제">🗑</button>' +
        '</div></div>';
    }
    if (kind === 'watchers') {
      return '<div class="row" data-kind="watchers" data-id="' + item.id + '">' +
        '<button class="switch' + (item.active ? ' on' : '') + '" type="button" data-act="toggle" role="switch" aria-checked="' + (!!item.active) + '" aria-label="감시 켜기/끄기"><i></i></button>' +
        '<div class="row-main"><div class="row-title">' + esc(item.title) + '</div>' +
        '<div class="row-meta">' + esc(item.interval) + ' 주기' + (item.note ? ' · ' + esc(item.note) : '') + '</div></div>' +
        '<div class="row-acts">' +
          '<button class="icon-act" type="button" data-act="edit" aria-label="수정">✎</button>' +
          '<button class="icon-act" type="button" data-act="del" aria-label="삭제">🗑</button>' +
        '</div></div>';
    }
    return '';
  }

  function renderDetail() {
    if (!detailKind) return;
    document.getElementById('detailTitle').textContent = DETAIL_TITLES[detailKind];
    document.getElementById('detailForm').innerHTML = detailFormHTML(detailKind);
    var list = document.getElementById('detailList');
    var html = '';
    if (detailKind === 'schedules') {
      var all = sortedSchedules();
      html = all.length ? all.map(function (s) { return scheduleRow(s, { dateLabel: true }); }).join('')
        : '<div class="empty">아직 일정이 없어요.</div>';
    } else if (detailKind === 'projects') {
      var ps = live('projects');
      html = ps.length ? ps.map(projectBlock).join('') : '<div class="empty">진행 중인 프로젝트가 없어요.</div>';
    } else if (detailKind === 'watchers') {
      var ws = live('watchers');
      html = ws.length ? ws.map(function (w) { return detailRow('watchers', w); }).join('')
        : '<div class="empty">감시 중인 항목이 없어요.</div>';
    } else {
      var ms = live('memos').slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
      html = ms.length ? ms.map(function (m) { return detailRow('memos', m); }).join('')
        : '<div class="empty">아직 메모가 없어요.</div>';
    }
    list.innerHTML = html;
    document.getElementById('detailFoot').textContent = DETAIL_FOOT[detailKind];
  }

  function openDetail(kind) {
    detailKind = kind;
    editing = null;
    renderDetail();
    openModal('detailModal');
  }

  /* ---------------------------------------------------------------- modals */
  function openModal(id) {
    var m = document.getElementById(id);
    m.classList.add('is-open');
    m.setAttribute('aria-hidden', 'false');
    document.documentElement.style.overflow = 'hidden';
  }
  function closeModal(id) {
    var m = document.getElementById(id);
    m.classList.remove('is-open');
    m.setAttribute('aria-hidden', 'true');
    if (id === 'detailModal') { detailKind = null; editing = null; }
    if (!document.querySelector('.modal.is-open')) document.documentElement.style.overflow = '';
  }

  /* ----------------------------------------------------------------- tabs */
  function switchTab(tab) {
    document.querySelectorAll('.screen').forEach(function (s) {
      s.hidden = s.dataset.screen !== tab;
    });
    document.querySelectorAll('.tab').forEach(function (b) {
      var on = b.dataset.tab === tab;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------------------------------------------------------- render */
  function renderAll() {
    renderMetrics();
    renderCards();
    renderSay();
    renderSchedule();
    renderChecks();
    if (detailKind) renderDetail();
  }

  /* ------------------------------------------------------------- act events */
  function handleAct(el) {
    var act = el.dataset.act;
    var row = el.closest('[data-kind]');
    var kind = row && row.dataset.kind;
    var id = row && row.dataset.id;

    if (act === 'task') {
      var pid = el.dataset.pid, tid = el.dataset.tid;
      touch('projects', pid, function (p) {
        var t = p.tasks.filter(function (x) { return x.id === tid; })[0];
        if (t) t.done = !t.done;
      });
      return;
    }
    if (!kind || !id) return;

    if (act === 'tick') {
      touch(kind, id, function (it) {
        it.done = !it.done;
        if (kind === 'checks') it.doneAt = it.done ? todayISO() : '';
      });
      return;
    }
    if (act === 'toggle') {
      touch(kind, id, function (it) { it.active = !it.active; });
      return;
    }
    if (act === 'del') {
      removeItem(kind, id);
      toast('삭제했어요');
      return;
    }
    if (act === 'edit') {
      editing = { kind: kind, id: id };
      renderAll();
      return;
    }
    if (act === 'cancel') {
      editing = null;
      renderAll();
      return;
    }
  }

  /* ----------------------------------------------------------- form events */
  function handleSubmit(form) {
    var now = Date.now();

    if (form.id === 'scheduleForm') {
      var f = form.elements;
      var item = { id: uid('s'), date: f.date.value || todayISO(), time: f.time.value || '09:00', title: f.title.value.trim(), done: false, updatedAt: now };
      if (!item.title) return true;
      addItem('schedules', item);
      form.reset();
      form.elements.date.value = addDays(todayISO(), 1);
      toast('일정을 추가했어요');
      return true;
    }

    if (form.id === 'checkForm') {
      var text = form.elements.title.value.trim();
      if (!text) return true;
      addItem('checks', { id: uid('c'), text: text, done: false, doneAt: '', updatedAt: now });
      form.reset();
      return true;
    }

    if (form.id === 'detailForm') {
      var kind = detailKind;
      var g = form.elements;
      if (kind === 'schedules') {
        var ti = (g.title.value || '').trim();
        if (!ti) return true;
        addItem('schedules', { id: uid('s'), date: g.date.value || todayISO(), time: g.time.value || '09:00', title: ti, done: false, updatedAt: now });
      } else if (kind === 'projects') {
        var pt = (g.title.value || '').trim();
        if (!pt) return true;
        addItem('projects', { id: uid('p'), title: pt, tasks: [], updatedAt: now });
      } else if (kind === 'watchers') {
        var wt = (g.title.value || '').trim();
        if (!wt) return true;
        addItem('watchers', { id: uid('w'), title: wt, interval: (g.interval.value || '6h').trim() || '6h', note: (g.note.value || '').trim(), active: true, updatedAt: now });
      } else if (kind === 'memos') {
        var mt = (g.text.value || '').trim();
        if (!mt) return true;
        addItem('memos', { id: uid('m'), date: todayISO(), text: mt, updatedAt: now });
      }
      form.reset();
      if (detailKind) renderDetail();
      toast('추가했어요');
      return true;
    }

    if (form.matches('.task-add')) {
      var pid = form.dataset.pid;
      var val = (form.elements.text.value || '').trim();
      if (!val) return true;
      touch('projects', pid, function (p) {
        p.tasks.push({ id: uid('t'), text: val, done: false });
      });
      return true;
    }

    if (form.matches('.row.form-row')) {
      var k = form.dataset.kind, id2 = form.dataset.id;
      var el = form.elements;
      touch(k, id2, function (it) {
        if (k === 'schedules') {
          it.title = (el.title.value || it.title).trim() || it.title;
          it.date = el.date.value || it.date;
          it.time = el.time.value || it.time;
        } else if (k === 'memos') {
          it.text = (el.text.value || it.text).trim() || it.text;
        } else if (k === 'watchers') {
          it.title = (el.title.value || it.title).trim() || it.title;
          it.interval = (el.interval.value || it.interval).trim() || it.interval;
          it.note = (el.note.value || '').trim();
        } else {
          it.title = (el.title.value || it.title).trim() || it.title;
        }
      });
      editing = null;
      renderAll();
      toast('저장했어요');
      return true;
    }
    return false;
  }

  /* ---------------------------------------------------------------- events */
  function bindEvents() {
    document.addEventListener('click', function (e) {
      var actEl = e.target.closest('[data-act]');
      if (actEl) { handleAct(actEl); return; }

      var tab = e.target.closest('.tab');
      if (tab) { switchTab(tab.dataset.tab); return; }

      var openBtn = e.target.closest('[data-open]');
      if (openBtn) { openDetail(openBtn.dataset.open); return; }

      var metric = e.target.closest('.metric');
      if (metric) {
        var k = metric.dataset.k;
        if (k === 'mod') openDetail('watchers');
        else if (k === 'done') switchTab('check');
        else if (k === 'run') switchTab('schedule');
        else openDetail('memos');
        return;
      }
    });

    document.addEventListener('submit', function (e) {
      if (handleSubmit(e.target)) e.preventDefault();
    });

    document.getElementById('sayBubble').addEventListener('click', function () {
      sayIndex++;
      renderSay();
    });

    document.getElementById('liveBadge').addEventListener('click', function () {
      var room = document.getElementById('roomInput');
      room.value = settings.room;
      document.querySelectorAll('#modeSeg button').forEach(function (b) {
        b.classList.toggle('is-on', b.dataset.mode === settings.mode);
      });
      setSyncState(syncState);
      openModal('settingsModal');
    });

    document.getElementById('clearDoneChecks').addEventListener('click', function () {
      live('checks').forEach(function (c) { if (c.done) removeItem('checks', c.id); });
      toast('완료한 항목을 지웠어요');
    });

    document.querySelectorAll('#modeSeg button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#modeSeg button').forEach(function (x) { x.classList.remove('is-on'); });
        b.classList.add('is-on');
      });
    });

    document.getElementById('settingsSave').addEventListener('click', function () {
      var room = (document.getElementById('roomInput').value || '0501').trim().replace(/[^A-Za-z0-9_-]/g, '') || '0501';
      var modeBtn = document.querySelector('#modeSeg button.is-on');
      var mode = modeBtn ? modeBtn.dataset.mode : 'relay';
      var changed = room !== settings.room || mode !== settings.mode;
      settings = { room: room, mode: mode };
      saveSettings();
      closeModal('settingsModal');
      if (changed) {
        connectSync();
        toast('동기화 설정을 적용했어요 · 코드 ' + room);
      } else {
        toast('설정을 확인했어요');
      }
    });

    document.getElementById('copyLink').addEventListener('click', function () {
      var link = location.origin + location.pathname + '#r=' + settings.room;
      var done = function () { toast('초대 링크를 복사했어요'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(done, function () { toast(link); });
      } else { toast(link); }
    })

    document.getElementById('resetData').addEventListener('click', function () {
      if (!window.confirm('이 기기에 저장된 일정·체크를 모두 지울까요? (다른 기기 데이터는 그대로)')) return;
      try { localStorage.removeItem(STORE_KEY); localStorage.removeItem(SETTINGS_KEY); } catch (e) {}
      location.reload();
    });

    document.getElementById('detailClose').addEventListener('click', function () { closeModal('detailModal'); });
    document.getElementById('settingsClose').addEventListener('click', function () { closeModal('settingsModal'); });

    ['detailModal', 'settingsModal'].forEach(function (id) {
      var m = document.getElementById(id);
      m.addEventListener('click', function (e) { if (e.target === m) closeModal(id); });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        closeModal('detailModal');
        closeModal('settingsModal');
      }
    });

    window.addEventListener('hashchange', function () {
      var h = (location.hash || '').match(/r=([A-Za-z0-9_-]{1,8})/);
      if (h && h[1] !== settings.room) {
        settings.room = h[1];
        saveSettings();
        connectSync();
      }
    });
  }

  /* ------------------------------------------------------------------ boot */
  function boot() {
    settings = loadSettings();
    state = loadState();
    saveLocal();

    var now = new Date();
    document.getElementById('liveDate').textContent = pad(now.getMonth() + 1) + '.' + pad(now.getDate());

    var dateInput = document.getElementById('schDate');
    if (dateInput) dateInput.value = addDays(todayISO(), 1);

    renderAll();
    bindEvents();
    connectSync();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
