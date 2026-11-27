/* ==========================================================================
   app.js — 피클 합동 비서실 · 합동 작전 본부
   ========================================================================== */
(function () {
  'use strict';

  const MAP_W = 1400, MAP_H = 900;
  const DEFAULT_ROOM = '0501';
  const LS_KEY = 'pickle-hq-profile-v1';

  const ROOMS = [
    { id: 'ops', name: '작전실', en: 'OPS · BRIEFING', x: 60, y: 60, w: 520, h: 300,
      color: '#f0454b', icon: '🚨', status: 'ops', door: { side: 'bottom', pos: 0.55, size: 104 } },
    { id: 'hall', name: '중앙 홀', en: 'MAIN HALL', x: 604, y: 60, w: 192, h: 300, labelBottom: true,
      color: '#4fd1ff', icon: '🏛', status: 'focus', door: { side: 'bottom', pos: 0.5, size: 84 } },
    { id: 'dev', name: '개발실', en: 'DEV · ARMORY', x: 820, y: 60, w: 520, h: 300,
      color: '#3bb8e8', icon: '🛠', status: 'focus', door: { side: 'bottom', pos: 0.45, size: 104 } },
    { id: 'meet', name: '회의실', en: 'MEETING ROOM', x: 60, y: 500, w: 380, h: 340,
      color: '#8b7cf6', icon: '🗣', status: 'meeting', door: { side: 'top', pos: 0.58, size: 104 } },
    { id: 'lib', name: '자료실', en: 'ARCHIVE · LIBRARY', x: 464, y: 500, w: 356, h: 340,
      color: '#e8a33b', icon: '📚', status: 'research', door: { side: 'top', pos: 0.5, size: 96 } },
    { id: 'lounge', name: '라운지', en: 'LOUNGE', x: 844, y: 500, w: 496, h: 340,
      color: '#f76ba3', icon: '☕', status: 'rest', door: { side: 'top', pos: 0.42, size: 104 } }
  ];

  const STATUSES = [
    { key: 'ops', label: '작전 준비', icon: '🚨' },
    { key: 'focus', label: '집중 작업 중', icon: '🎯' },
    { key: 'meeting', label: '회의 중', icon: '🗣' },
    { key: 'research', label: '자료 조사', icon: '📚' },
    { key: 'rest', label: '휴식 중', icon: '☕' },
    { key: 'away', label: '자리 비움', icon: '👋' }
  ];

  const BOTS = [
    { id: 'bot-red', name: '레드', glyph: 'ㄱ', color: '#f0454b', role: '작전 지휘 · 일정 관리', room: 'ops',
      lines: ['오늘 작전 브리핑 3분 뒤 시작!', '일정표 정리 끝냈습니다.', '리더는 늘 선두에서!', '비상 호출 대기 중 🚨'] },
    { id: 'bot-yellow', name: '옐로우', glyph: 'ㅅ', color: '#f5c531', role: '자료 조사 · 보고서', room: 'lib',
      lines: ['자료 12건 찾았어요.', '보고서 초안 올렸습니다.', '이 문서, 한번 읽어보세요.', '서고 정리 중 📚'] },
    { id: 'bot-pink', name: '핑크', glyph: 'ㄴ', color: '#f76ba3', role: '응대 · 커뮤니케이션', room: 'lounge',
      lines: ['새 메시지 확인했어요!', '방문객 응대 마쳤습니다.', '분위기 좋은 하루네요~', '커피 한 잔 하실래요? ☕'] },
    { id: 'bot-green', name: '그린', glyph: 'ㅁ', color: '#34b36b', role: '개발 지원 · 장비 관리', room: 'dev',
      lines: ['서버 3번 재시작 완료.', '장비 점검 중입니다.', '빌드 성공! 🎉', '무기고 정비 완료 ⚙️'] }
  ];

  const COMMON_LINES = ['잠깐 자리 비웁니다 👋', '합동 작전 화이팅!', '본부 시스템 정상 ✅'];

  /* ------------------------------------------------------------------ util */
  const $ = (id) => document.getElementById(id);
  const uid = () => 'u' + Math.random().toString(36).slice(2, 9);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function fmtTime(ts) {
    const d = new Date(ts);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  /* ----------------------------------------------------------------- state */
  const S = {
    room: DEFAULT_ROOM,
    me: null,
    members: new Map(),   // id -> member
    nodes: new Map(),     // id -> DOM node
    logKeys: new Set(),
    log: [],
    mode: 'relay',
    fbUrl: '',
    botsEnabled: true,
    busLocal: null,
    busRemote: null,
    remoteStatus: 'off',
    lastSent: 0
  };

  /* ================================================================ map svg */
  function line(x1, y1, x2, y2, cls, extra) {
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls || ''}" ${extra || ''}/>`;
  }
  function txt(x, y, str, size, fill, extra) {
    return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra || ''}>${esc(str)}</text>`;
  }

  function wallPaths(r) {
    const { x, y, w, h } = r, d = r.door;
    const out = [];
    const seg = (x1, y1, x2, y2) => out.push(`M${x1},${y1} L${x2},${y2}`);
    if (d.side === 'bottom' || d.side === 'top') {
      const yy = d.side === 'bottom' ? y + h : y;
      const cx = x + w * d.pos;
      const a = cx - d.size / 2, b = cx + d.size / 2;
      seg(x, yy, a, yy);
      seg(b, yy, x + w, yy);
      seg(x, y, x, y + h);
      seg(x + w, y, x + w, y + h);
      if (d.side === 'bottom') seg(x, y, x + w, y); else seg(x, y + h, x + w, y + h);
    } else {
      const xx = d.side === 'right' ? x + w : x;
      const cy = y + h * d.pos;
      const a = cy - d.size / 2, b = cy + d.size / 2;
      seg(xx, y, xx, a);
      seg(xx, b, xx, y + h);
      seg(x, y, x + w, y);
      seg(x, y + h, x + w, y + h);
      if (d.side === 'right') seg(x, y, x, y + h); else seg(x + w, y, x + w, y + h);
    }
    return out.join(' ');
  }

  function doorMarkup(r) {
    const { x, y, w, h } = r, d = r.door;
    const c = r.color;
    let marks = '';
    if (d.side === 'bottom' || d.side === 'top') {
      const yy = d.side === 'bottom' ? y + h : y;
      const cx = x + w * d.pos;
      const a = cx - d.size / 2, b = cx + d.size / 2;
      // 문턱
      marks += `<rect x="${a}" y="${yy - 4}" width="${d.size}" height="8" fill="${c}" opacity=".2"/>`;
      // 문틀 눈금
      marks += line(a, yy - 9, a, yy + 9, '', `stroke="${c}" stroke-width="2" opacity=".7"`);
      marks += line(b, yy - 9, b, yy + 9, '', `stroke="${c}" stroke-width="2" opacity=".7"`);
      // 여닫이 문
      const dir = d.side === 'bottom' ? -1 : 1;
      marks += `<path d="M${a},${yy} A${d.size * 0.45},${d.size * 0.45} 0 0 ${dir > 0 ? 1 : 0} ${a + d.size * 0.45},${yy + dir * d.size * 0.45}" fill="none" stroke="${c}" stroke-width="1.4" opacity=".35" stroke-dasharray="5 5"/>`;
    } else {
      const xx = d.side === 'right' ? x + w : x;
      const cy = y + h * d.pos;
      const a = cy - d.size / 2, b = cy + d.size / 2;
      marks += `<rect x="${xx - 4}" y="${a}" width="8" height="${d.size}" fill="${c}" opacity=".2"/>`;
      marks += line(xx - 9, a, xx + 9, a, '', `stroke="${c}" stroke-width="2" opacity=".7"`);
      marks += line(xx - 9, b, xx + 9, b, '', `stroke="${c}" stroke-width="2" opacity=".7"`);
    }
    return marks;
  }

  /* ---------- 가구: 방마다 ---------- */
  function furnOps(r) {
    const { x, y } = r;
    return `
    <ellipse cx="${x + 260}" cy="${y + 190}" rx="190" ry="96" fill="${r.color}" opacity=".07"/>
    <!-- 상황판 -->
    <g>
      <rect x="${x + 182}" y="${y + 16}" width="240" height="62" rx="7" fill="url(#screenG)" stroke="${r.color}" stroke-opacity=".55" stroke-width="1.6"/>
      <rect class="scanline" x="${x + 186}" y="${y + 20}" width="232" height="10" fill="${r.color}" opacity=".18"/>
      ${txt(x + 302, y + 36, 'MISSION CONTROL', 11, '#8fd8ff', 'text-anchor="middle" letter-spacing="2.4" font-weight="700"')}
      <rect class="blink" x="${x + 198}" y="${y + 48}" width="46" height="8" rx="2" fill="${r.color}" opacity=".8"/>
      <rect class="blink b2" x="${x + 252}" y="${y + 48}" width="76" height="8" rx="2" fill="#4fd1ff" opacity=".7"/>
      <rect class="blink b3" x="${x + 336}" y="${y + 48}" width="60" height="8" rx="2" fill="#ffce5c" opacity=".65"/>
      <rect class="blink b2" x="${x + 402}" y="${y + 48}" width="10" height="8" rx="2" fill="#34d399"/>
      ${txt(x + 302, y + 70, '작전 브리핑 · 07:00 / 13:00 / 19:00', 8.5, '#5b7ba6', 'text-anchor="middle" letter-spacing=".6"')}
    </g>
    <!-- 홀로 테이블 -->
    <ellipse cx="${x + 260}" cy="${y + 196}" rx="112" ry="50" fill="#0c1830" stroke="${r.color}" stroke-opacity=".5" stroke-width="2"/>
    <ellipse cx="${x + 260}" cy="${y + 196}" rx="86" ry="36" fill="none" stroke="#4fd1ff" stroke-opacity=".45" stroke-width="1.4" stroke-dasharray="8 8" class="holo-ring"/>
    <ellipse cx="${x + 260}" cy="${y + 196}" rx="52" ry="21" fill="none" stroke="#4fd1ff" stroke-opacity=".3" stroke-width="1.2" stroke-dasharray="4 6" class="holo-ring rev"/>
    <ellipse cx="${x + 260}" cy="${y + 196}" rx="26" ry="11" fill="#4fd1ff" opacity=".18"/>
    ${txt(x + 260, y + 200, '⚡', 16, '#bfe9ff', 'text-anchor="middle"')}
    <!-- 콘솔 데스크 -->
    ${[0, 1].map((i) => {
      const dx = x + 96 + i * 258;
      return `
      <rect x="${dx}" y="${y + 264}" width="130" height="26" rx="5" fill="#182742" stroke="#2b4368"/>
      <rect x="${dx + 14}" y="${y + 242}" width="40" height="26" rx="3" fill="#08121f" stroke="#3a6f9e"/>
      <rect class="blink" x="${dx + 18}" y="${y + 248}" width="32" height="4" rx="2" fill="#4fd1ff" opacity=".7"/>
      <rect class="blink b2" x="${dx + 18}" y="${y + 256}" width="20" height="3" rx="1.5" fill="${r.color}" opacity=".6"/>
      <rect x="${dx + 66}" y="${y + 250}" width="46" height="20" rx="3" fill="#0a1626" stroke="#2b4368"/>
      <circle class="blink b3" cx="${dx + 78}" cy="${y + 260}" r="2.5" fill="#34d399"/>
      <circle class="blink" cx="${dx + 90}" cy="${y + 260}" r="2.5" fill="#ffce5c"/>`;
    }).join('')}
    <!-- 사물함 -->
    ${[0, 1, 2].map((i) => `<rect x="${x + 14}" y="${y + 96 + i * 40}" width="26" height="32" rx="4" fill="#152238" stroke="#2b4368"/>`).join('')}
    <!-- 경광등 -->
    <circle cx="${x + 428}" cy="${y + 34}" r="9" fill="${r.color}" opacity=".28"/>
    <circle class="blink" cx="${x + 428}" cy="${y + 34}" r="4.5" fill="${r.color}"/>`;
  }

  function furnDev(r) {
    const { x, y } = r;
    return `
    <ellipse cx="${x + 260}" cy="${y + 210}" rx="210" ry="110" fill="${r.color}" opacity=".06"/>
    <!-- 작업 벤치 -->
    <rect x="${x + 44}" y="${y + 92}" width="238" height="34" rx="5" fill="#16233a" stroke="#2b4368"/>
    <rect x="${x + 60}" y="${y + 66}" width="46" height="28" rx="3" fill="#08121f" stroke="#3a6f9e"/>
    <rect x="${x + 116}" y="${y + 66}" width="46" height="28" rx="3" fill="#08121f" stroke="#3a6f9e"/>
    <rect class="blink" x="${x + 66}" y="${y + 74}" width="34" height="4" rx="2" fill="#4fd1ff" opacity=".8"/>
    <rect class="blink b2" x="${x + 122}" y="${y + 74}" width="28" height="4" rx="2" fill="#ffce5c" opacity=".7"/>
    <rect class="blink b3" x="${x + 66}" y="${y + 82}" width="20" height="3" rx="1.5" fill="#34d399" opacity=".7"/>
    <rect x="${x + 176}" y="${y + 104}" width="92" height="10" rx="4" fill="#1d2f4d"/>
    <!-- 툴 보드 -->
    <rect x="${x + 316}" y="${y + 62}" width="120" height="64" rx="5" fill="#101d31" stroke="#2b4368"/>
    ${[0, 1, 2, 3].map((i) => line(x + 328 + i * 28, y + 74, x + 328 + i * 28, y + 112, '', 'stroke="#43597c" stroke-width="3" stroke-linecap="round"')).join('')}
    <!-- 슈트 보관 캡슐 -->
    ${[0, 1, 2].map((i) => {
      const cx2 = x + 58 + i * 52;
      return `
      <rect x="${cx2}" y="${y + 152}" width="40" height="126" rx="20" fill="#0b1a2c" stroke="${r.color}" stroke-opacity=".55" stroke-width="1.6"/>
      <rect x="${cx2 + 6}" y="${y + 166}" width="28" height="98" rx="14" fill="${r.color}" opacity=".12"/>
      <rect class="blink${i === 1 ? ' b2' : i === 2 ? ' b3' : ''}" x="${cx2 + 15}" y="${y + 158}" width="10" height="4" rx="2" fill="${r.color}"/>
      <circle cx="${cx2 + 20}" cy="${y + 196}" r="9" fill="${r.color}" opacity=".5"/>
      <circle cx="${cx2 + 20}" cy="${y + 196}" r="4.5" fill="#040c16"/>`;
    }).join('')}
    <!-- 서버 랙 -->
    <g>
      <rect x="${x + 372}" y="${y + 156}" width="104" height="126" rx="5" fill="#101d31" stroke="#2b4368"/>
      ${[0, 1, 2, 3, 4].map((i) => `
        <rect x="${x + 382}" y="${y + 168 + i * 22}" width="84" height="14" rx="3" fill="#0a1626" stroke="#2b4368"/>
        <circle class="blink${i % 2 ? ' b2' : ''}" cx="${x + 392}" cy="${y + 175 + i * 22}" r="2.4" fill="#34d399"/>
        <rect class="blink${i % 3 ? '' : ' b3'}" x="${x + 402}" y="${y + 172 + i * 22}" width="52" height="6" rx="3" fill="#1f5f8a"/>`).join('')}
    </g>
    <!-- 공구함 -->
    <rect x="${x + 196}" y="${y + 262}" width="86" height="26" rx="4" fill="#152238" stroke="#2b4368"/>
    <rect x="${x + 206}" y="${y + 250}" width="30" height="14" rx="3" fill="#1d2f4d"/>`;
  }

  function furnHall(r) {
    const { x, y } = r;
    return `
    <ellipse cx="${x + 96}" cy="${y + 210}" rx="90" ry="110" fill="${r.color}" opacity=".05"/>
    ${txt(x + 96, y + 150, 'PICKLE', 26, r.color, 'opacity=".13" text-anchor="middle" letter-spacing="5" font-weight="800"')}
    <!-- 엘리베이터 -->
    <rect x="${x + 46}" y="${y + 14}" width="100" height="46" rx="5" fill="#0c1727" stroke="#2b4368"/>
    ${line(x + 96, y + 14, x + 96, y + 60, '', 'stroke="#2b4368" stroke-width="1.6"')}
    <circle class="blink" cx="${x + 96}" cy="${y + 8}" r="3" fill="#34d399"/>
    <!-- 임무 게시판 -->
    <rect x="${x + 22}" y="${y + 86}" width="72" height="60" rx="4" fill="#101c2e" stroke="${r.color}" stroke-opacity=".4"/>
    <rect x="${x + 30}" y="${y + 94}" width="26" height="18" rx="2" fill="#ffce5c" opacity=".8" transform="rotate(-4 ${x + 43} ${y + 103})"/>
    <rect x="${x + 62}" y="${y + 96}" width="24" height="16" rx="2" fill="#f76ba3" opacity=".7" transform="rotate(5 ${x + 74} ${y + 104})"/>
    <rect x="${x + 32}" y="${y + 120}" width="30" height="16" rx="2" fill="#4fd1ff" opacity=".55"/>
    <!-- 접수 데스크 -->
    <rect x="${x + 26}" y="${y + 184}" width="140" height="40" rx="8" fill="#16233a" stroke="${r.color}" stroke-opacity=".4"/>
    ${txt(x + 96, y + 209, '접수 · 안내', 10, '#9fc4ea', 'text-anchor="middle" letter-spacing="1.5" font-weight="700"')}
    <!-- 플랜트 -->
    <circle cx="${x + 156}" cy="${y + 266}" r="12" fill="#1f6b46" opacity=".8"/>
    <circle cx="${x + 148}" cy="${y + 258}" r="8" fill="#2b8a5c" opacity=".8"/>
    <circle cx="${x + 164}" cy="${y + 260}" r="7" fill="#2b8a5c" opacity=".7"/>
    <rect x="${x + 149}" y="${y + 274}" width="15" height="14" rx="3" fill="#3a4a63"/>`;
  }

  function furnMeet(r) {
    const { x, y } = r;
    return `
    <ellipse cx="${x + 190}" cy="${y + 186}" rx="152" ry="122" fill="${r.color}" opacity=".06"/>
    <!-- 화이트보드 -->
    <rect x="${x + 186}" y="${y + 14}" width="172" height="54" rx="5" fill="#0d1a2b" stroke="#2b4368"/>
    ${txt(x + 196, y + 32, 'AGENDA', 8.5, '#6f8fb8', 'letter-spacing="1.8" font-weight="700"')}
    ${line(x + 196, y + 46, x + 228, y + 46, '', 'stroke="#7f9dc4" stroke-width="1.3" opacity=".6"')}
    ${line(x + 196, y + 56, x + 258, y + 56, '', 'stroke="#7f9dc4" stroke-width="1.3" opacity=".4"')}
    ${line(x + 268, y + 44, x + 296, y + 30, '', 'stroke="#7ee7ff" stroke-width="1.6" opacity=".7"')}
    ${line(x + 296, y + 30, x + 318, y + 52, '', 'stroke="#7ee7ff" stroke-width="1.6" opacity=".5"')}
    ${line(x + 318, y + 52, x + 346, y + 36, '', 'stroke="#7ee7ff" stroke-width="1.6" opacity=".7"')}
    <!-- 시계 -->
    <circle cx="${x + 34}" cy="${y + 98}" r="13" fill="#0d1a2b" stroke="#33507a"/>
    ${line(x + 34, y + 98, x + 34, y + 90, '', 'stroke="#8fb4dd" stroke-width="1.6"')}
    ${line(x + 34, y + 98, x + 40, y + 101, '', 'stroke="#8fb4dd" stroke-width="1.6"')}
    <!-- 회의 테이블 -->
    <rect x="${x + 62}" y="${y + 118}" width="228" height="104" rx="20" fill="#182742" stroke="${r.color}" stroke-opacity=".45" stroke-width="1.8"/>
    <rect x="${x + 78}" y="${y + 132}" width="196" height="76" rx="14" fill="${r.color}" opacity=".07"/>
    ${[0, 1, 2, 3].map((i) => `<ellipse cx="${x + 92 + i * 56}" cy="${y + 102}" rx="15" ry="9.5" fill="#22334f" stroke="#33507a"/>`).join('')}
    ${[0, 1, 2, 3].map((i) => `<ellipse cx="${x + 92 + i * 56}" cy="${y + 238}" rx="15" ry="9.5" fill="#22334f" stroke="#33507a"/>`).join('')}
    <!-- 서류 · 프로젝터 -->
    <rect x="${x + 132}" y="${y + 152}" width="34" height="22" rx="3" fill="#cfe0f5" opacity=".85" transform="rotate(-6 ${x + 149} ${y + 163})"/>
    <rect x="${x + 178}" y="${y + 156}" width="30" height="20" rx="3" fill="#eaf2ff" opacity=".7" transform="rotate(4 ${x + 193} ${y + 166})"/>
    <rect x="${x + 232}" y="${y + 158}" width="26" height="16" rx="4" fill="#1d2f4d" stroke="#33507a"/>
    <circle class="blink b2" cx="${x + 258}" cy="${y + 166}" r="2.2" fill="#7ee7ff"/>
    <ellipse cx="${x + 245}" cy="${y + 196}" rx="46" ry="14" fill="${r.color}" opacity=".10"/>
    <!-- 화분 -->
    <circle cx="${x + 372}" cy="${y + 300}" r="11" fill="#1f6b46" opacity=".75"/>
    <circle cx="${x + 364}" cy="${y + 292}" r="7" fill="#2b8a5c" opacity=".75"/>
    <rect x="${x + 365}" y="${y + 306}" width="14" height="13" rx="3" fill="#3a4a63"/>`;
  }

  function furnLib(r) {
    const { x, y } = r;
    const books = (bx, by, count, vertical) => {
      let out = '';
      const cols = ['#c2544f', '#4f7fc2', '#c2a34f', '#5aa87a', '#8b6fc2', '#c27f4f'];
      for (let i = 0; i < count; i++) {
        if (vertical) out += `<rect x="${bx + (i % 3) * 9}" y="${by + Math.floor(i / 3) * 13}" width="7" height="11" rx="1.5" fill="${cols[i % cols.length]}" opacity=".75"/>`;
        else out += `<rect x="${bx + i * 10}" y="${by}" width="8" height="16" rx="1.5" fill="${cols[i % cols.length]}" opacity=".75"/>`;
      }
      return out;
    };
    return `
    <ellipse cx="${x + 180}" cy="${y + 200}" rx="140" ry="110" fill="${r.color}" opacity=".06"/>
    <!-- 책장(상단) -->
    <rect x="${x + 60}" y="${y + 74}" width="200" height="30" rx="3" fill="#16233a" stroke="#2b4368"/>
    ${books(x + 68, y + 80, 18, false)}
    <rect x="${x + 60}" y="${y + 106}" width="200" height="6" rx="2" fill="#22334f"/>
    <!-- 책장(좌측) -->
    <rect x="${x + 16}" y="${y + 130}" width="34" height="150" rx="3" fill="#16233a" stroke="#2b4368"/>
    ${books(x + 22, y + 138, 12, true)}
    <!-- 서가(하단) -->
    <rect x="${x + 24}" y="${y + 288}" width="240" height="30" rx="3" fill="#16233a" stroke="#2b4368"/>
    ${books(x + 32, y + 294, 21, false)}
    <!-- 열람 테이블 -->
    <rect x="${x + 108}" y="${y + 152}" width="150" height="86" rx="12" fill="#182742" stroke="${r.color}" stroke-opacity=".4"/>
    <rect x="${x + 118}" y="${y + 162}" width="58" height="34" rx="3" fill="#e9f2ff" opacity=".85" transform="rotate(-8 ${x + 147} ${y + 179})"/>
    <rect x="${x + 118}" y="${y + 162}" width="27" height="34" rx="3" fill="#f7fbff" opacity=".9" transform="rotate(-8 ${x + 131} ${y + 179})"/>
    ${line(x + 147, y + 160, x + 147, y + 196, '', 'stroke="#9fb6d0" stroke-width="1" transform="rotate(-8 ' + (x + 147) + ' ' + (y + 179) + ')"')}
    <!-- 램프 -->
    <circle cx="${x + 232}" cy="${y + 168}" r="18" fill="#ffce5c" opacity=".12"/>
    <circle cx="${x + 232}" cy="${y + 168}" r="6" fill="#ffce5c" opacity=".75"/>
    ${line(x + 232, y + 174, x + 232, y + 186, '', 'stroke="#8fb4dd" stroke-width="2"')}
    <!-- 보관 상자 -->
    <rect x="${x + 262}" y="${y + 210}" width="46" height="34" rx="3" fill="#3a3320" stroke="#6b5a2b"/>
    <rect x="${x + 262}" y="${y + 222}" width="46" height="4" fill="#c2a34f" opacity=".5"/>
    <rect x="${x + 268}" y="${y + 174}" width="40" height="30" rx="3" fill="#2c3320" stroke="#5c6b2b"/>
    <!-- 사다리 -->
    ${line(x + 300, y + 78, x + 318, y + 190, '', 'stroke="#6f8fb8" stroke-width="2" opacity=".55"')}
    ${line(x + 312, y + 78, x + 330, y + 190, '', 'stroke="#6f8fb8" stroke-width="2" opacity=".55"')}`;
  }

  function furnLounge(r) {
    const { x, y } = r;
    return `
    <ellipse cx="${x + 250}" cy="${y + 210}" rx="200" ry="130" fill="${r.color}" opacity=".06"/>
    <rect x="${x + 250}" y="${y + 14}" width="150" height="76" rx="5" fill="url(#screenG)" stroke="${r.color}" stroke-opacity=".45"/>
    <rect class="blink b2" x="${x + 262}" y="${y + 30}" width="52" height="6" rx="3" fill="#7ee7ff" opacity=".6"/>
    <rect class="blink" x="${x + 262}" y="${y + 44}" width="86" height="4" rx="2" fill="${r.color}" opacity=".5"/>
    ${txt(x + 325, y + 74, 'LOUNGE CAM', 8.5, '#5b7ba6', 'text-anchor="middle" letter-spacing="1.4"')}
    <rect x="${x + 26}" y="${y + 78}" width="60" height="112" rx="6" fill="#152238" stroke="${r.color}" stroke-opacity=".4"/>
    <rect x="${x + 34}" y="${y + 88}" width="44" height="56" rx="4" fill="#0a1626" stroke="#2b4368"/>
    ${[0, 1, 2].map((i) => `<rect class="blink${i === 1 ? ' b2' : i === 2 ? ' b3' : ''}" x="${x + 40}" y="${y + 96 + i * 16}" width="32" height="8" rx="3" fill="${['#ff6b81', '#7ee7ff', '#ffce5c'][i]}" opacity=".65"/>`).join('')}
    <rect x="${x + 38}" y="${y + 156}" width="36" height="24" rx="3" fill="#0a1626"/>
    <rect x="${x + 150}" y="${y + 216}" width="230" height="66" rx="20" fill="#22334f" stroke="#33507a"/>
    <rect x="${x + 162}" y="${y + 224}" width="98" height="46" rx="14" fill="#2b4064"/>
    <rect x="${x + 268}" y="${y + 224}" width="98" height="46" rx="14" fill="#2b4064"/>
    <rect x="${x + 150}" y="${y + 268}" width="230" height="18" rx="9" fill="#1b2941"/>
    <ellipse cx="${x + 265}" cy="${y + 316}" rx="76" ry="22" fill="#16233a" stroke="${r.color}" stroke-opacity=".35"/>
    <ellipse cx="${x + 265}" cy="${y + 312}" rx="30" ry="9" fill="#cfe0f5" opacity=".18"/>
    <rect x="${x + 252}" y="${y + 300}" width="12" height="12" rx="3" fill="#e9f2ff" opacity=".7"/>
    <rect x="${x + 396}" y="${y + 296}" width="60" height="30" rx="15" fill="#2b4064" stroke="#33507a"/>
    <circle cx="${x + 452}" cy="${y + 300}" r="12" fill="#1f6b46" opacity=".8"/>
    <circle cx="${x + 444}" cy="${y + 292}" r="8" fill="#2b8a5c" opacity=".8"/>
    <rect x="${x + 447}" y="${y + 308}" width="14" height="14" rx="3" fill="#3a4a63"/>
    ${txt(x + 120, y + 260, 'REST ZONE', 10, r.color, 'opacity=".5" letter-spacing="2.4" font-weight="700"')}`;
  }

  function roomMarkup(r) {
    const furnMap = { ops: furnOps, dev: furnDev, hall: furnHall, meet: furnMeet, lib: furnLib, lounge: furnLounge };
    const scale = 1;
    const labelW = 168;
    return `
    <g class="room-group" data-room="${r.id}">
      <rect class="room-glow" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${r.color}" opacity="0"/>
      <rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${r.color}" opacity=".055"/>
      <rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="url(#grid)" opacity=".55"/>
      ${furnMap[r.id] ? furnMap[r.id](r) : ''}
      <path d="${wallPaths(r)}" fill="none" stroke="#2b4162" stroke-width="7" stroke-linecap="square"/>
      <path d="${wallPaths(r)}" fill="none" stroke="#3d5b86" stroke-width="2" stroke-linecap="square" opacity=".7"/>
      ${doorMarkup(r)}
      ${(() => {
        const ly = r.labelBottom ? r.y + r.h - 66 : r.y + 14;
        return `<rect x="${r.x + 14}" y="${ly}" width="${labelW}" height="52" rx="10" fill="#050b15" opacity=".42"/>
      <rect x="${r.x + 14}" y="${ly}" width="4" height="52" rx="2" fill="${r.color}"/>
      ${txt(r.x + 28, ly + 24, r.name, 21, '#e6f2ff', 'font-weight="800" letter-spacing="-.5"')}
      ${txt(r.x + 28, ly + 41, r.en, 8.5, '#7f9cc0', 'letter-spacing="1.6" font-weight="600"')}`;
      })()}
      ${txt(r.x + r.w - 34, r.y + 44, r.icon, 22, '#cfe4ff', 'text-anchor="middle"')}
    </g>`;
  }

  function buildMap() {
    const corridor = { x: 60, y: 360, w: 1280, h: 140 };
    let s = '';
    s += `<defs>
      <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
        <path d="M28 0H0V28" fill="none" stroke="rgba(96,160,255,.09)" stroke-width="1"/>
      </pattern>
      <pattern id="hazard" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="22" height="22" fill="#12161f"/>
        <rect width="11" height="22" fill="#f2c14e"/>
      </pattern>
      <linearGradient id="screenG" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#0a1c31"/><stop offset="1" stop-color="#050d18"/>
      </linearGradient>
      <radialGradient id="spot">
        <stop offset="0" stop-color="#8fd8ff" stop-opacity=".16"/>
        <stop offset="1" stop-color="#8fd8ff" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="vign">
        <stop offset=".55" stop-color="#000" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity=".55"/>
      </radialGradient>
    </defs>`;

    // 건물
    s += `<rect x="26" y="26" width="1348" height="848" rx="26" fill="#060c17" stroke="#16233a" stroke-width="2"/>`;
    s += `<rect x="60" y="60" width="1280" height="780" fill="#0c1626"/>`;
    s += `<rect x="60" y="60" width="1280" height="780" fill="url(#grid)"/>`;

    // 복도
    s += `<rect x="${corridor.x}" y="${corridor.y}" width="${corridor.w}" height="${corridor.h}" fill="#101d31"/>`;
    s += `<rect x="${corridor.x}" y="${corridor.y}" width="${corridor.w}" height="${corridor.h}" fill="url(#grid)"/>`;
    s += line(corridor.x + 20, corridor.y + corridor.h / 2, corridor.x + corridor.w - 20, corridor.y + corridor.h / 2, '',
      'stroke="#2f4a6e" stroke-width="2.4" stroke-dasharray="26 20" opacity=".55"');
    // 세로 통로 틈
    s += `<rect x="580" y="60" width="24" height="300" fill="#101d31"/><rect x="796" y="60" width="24" height="300" fill="#101d31"/>`;
    s += `<rect x="440" y="500" width="24" height="340" fill="#101d31"/><rect x="820" y="500" width="24" height="340" fill="#101d31"/>`;

    // 방
    ROOMS.forEach((r) => { s += roomMarkup(r); });

    // 복도 장식: 위험 표시 + 조명
    const strip = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#hazard)" opacity=".28"/>`;
    s += strip(70, 392, 46, 16) + strip(70, 452, 46, 16);
    s += strip(560, 392, 64, 16) + strip(560, 452, 64, 16);
    s += strip(1290, 392, 46, 16) + strip(1290, 452, 46, 16);

    [180, 470, 760, 1050].forEach((lx) => {
      s += `<rect x="${lx}" y="${corridor.y + 56}" width="96" height="10" rx="5" fill="#7ee7ff" opacity=".22"/>`;
      s += `<rect x="${lx}" y="${corridor.y + 56}" width="96" height="10" rx="5" fill="#7ee7ff" opacity=".12" filter="blur(6px)"/>`;
    });
    s += `<ellipse cx="330" cy="${corridor.y + 70}" rx="180" ry="70" fill="url(#spot)"/>`;
    s += `<ellipse cx="1000" cy="${corridor.y + 70}" rx="200" ry="70" fill="url(#spot)"/>`;

    // 안내 표지
    s += txt(700, 434, '◀ 작전실 · 중앙 홀 · 개발실 ▶', 12, '#5c7ba3', 'text-anchor="middle" letter-spacing="3" opacity=".8"');
    s += txt(700, 470, '회의실 · 자료실 · 라운지', 10, '#41597c', 'text-anchor="middle" letter-spacing="2.6"');

    // 비네트
    s += `<rect x="26" y="26" width="1348" height="848" rx="26" fill="url(#vign)" pointer-events="none"/>`;
    return s;
  }

  /* ============================================================ characters */
  function statusOf(key) {
    return STATUSES.find((s) => s.key === key) || STATUSES[1];
  }
  function roomOf(id) {
    return ROOMS.find((r) => r.id === id) || null;
  }
  function roomAt(x, y) {
    return ROOMS.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) || null;
  }

  function charMarkup(m) {
    return `
      <div class="char-body">
        <div class="flip"><div class="bob">${Ranger.rangerSVG({ color: m.color, glyph: m.glyph, uid: m.id, name: m.name })}</div></div>
        <div class="status-badge">${statusOf(m.status).icon}</div>
        <div class="nametag"><span class="dot" style="width:6px;height:6px;border-radius:50%;background:${m.color};display:inline-block"></span>${esc(m.name)}</div>
        <div class="bubble"></div>
      </div>`;
  }

  function ensureChar(m) {
    let node = S.nodes.get(m.id);
    if (!node) {
      node = document.createElement('div');
      node.className = 'char';
      node.dataset.id = m.id;
      node.style.transitionDuration = '0ms';
      node.innerHTML = charMarkup(m);
      node.addEventListener('click', (e) => {
        e.stopPropagation();
        const mm = S.members.get(m.id);
        if (!mm) return;
        const r = roomOf(mm.room);
        toast(`${mm.name} · ${statusOf(mm.status).label}${r ? ' · ' + r.name : ''}`);
        flashBubble(mm, mm.bubble && Date.now() - mm.bubble.at < 4000 ? mm.bubble.text : `${statusOf(mm.status).icon} ${statusOf(mm.status).label}`, 3000);
      });
      $('chars').appendChild(node);
      S.nodes.set(m.id, node);
      node.style.left = (m.x / MAP_W) * 100 + '%';
      node.style.top = (m.y / MAP_H) * 100 + '%';
    }
    node.classList.toggle('me', !!(S.me && m.id === S.me.id));
    const badge = node.querySelector('.status-badge');
    if (badge) badge.textContent = statusOf(m.status).icon;
    const nm = node.querySelector('.nametag');
    if (nm) nm.innerHTML = `<span style="width:6px;height:6px;border-radius:50%;background:${m.color};display:inline-block"></span>${esc(m.name)}`;
    node.style.zIndex = String(100 + Math.round(m.y));
    return node;
  }

  function placeChar(m, ms, animate) {
    const node = ensureChar(m);
    if (animate && ms) {
      node.style.transitionDuration = ms + 'ms';
    } else {
      node.style.transitionDuration = '0ms';
    }
    node.style.left = (m.x / MAP_W) * 100 + '%';
    node.style.top = (m.y / MAP_H) * 100 + '%';
    node.style.zIndex = String(100 + Math.round(m.y));
  }

  function walk(m, x, y) {
    const node = S.nodes.get(m.id);
    const dx = x - m.x;
    if (Math.abs(dx) > 4) node && node.classList.toggle('flip-on', dx < 0);
    const dist = Math.hypot(x - m.x, y - m.y);
    const ms = clamp(dist * 2.6, 260, 1900);
    m.x = x; m.y = y;
    placeChar(m, ms, true);
    if (node) {
      node.classList.add('walking');
      clearTimeout(node._walkT);
      node._walkT = setTimeout(() => node.classList.remove('walking'), ms + 40);
    }
    return ms;
  }

  function flashBubble(m, text, ms) {
    const node = S.nodes.get(m.id);
    if (!node) return;
    const b = node.querySelector('.bubble');
    if (!b) return;
    b.textContent = text;
    b.classList.toggle('remote', !(S.me && m.id === S.me.id));
    b.classList.add('show');
    clearTimeout(node._bubbleT);
    node._bubbleT = setTimeout(() => b.classList.remove('show'), ms || 6000);
  }

  function removeChar(id) {
    const node = S.nodes.get(id);
    if (node) {
      node.style.transition = 'opacity .4s';
      node.style.opacity = '0';
      setTimeout(() => node.remove(), 400);
      S.nodes.delete(id);
    }
  }

  /* ================================================================== log */
  function addLog(entry, local) {
    const e = {
      k: entry.k || (entry.who.id + '-' + entry.at),
      at: entry.at || Date.now(),
      who: entry.who,
      text: entry.text,
      kind: entry.kind || 'info'
    };
    if (S.logKeys.has(e.k)) return;
    S.logKeys.add(e.k);
    S.log.unshift(e);
    if (S.log.length > 120) S.log.pop();
    renderLogRow(e);
    if (!local) return;
  }

  function renderLogRow(e) {
    const li = document.createElement('li');
    li.className = 'kind-' + e.kind;
    const color = (e.who && e.who.color) || '#8ba2c4';
    li.innerHTML = `<time>${fmtTime(e.at)}</time><div class="entry"><span class="who" style="color:${color}">${esc(e.who && e.who.name || 'SYSTEM')}</span> ${esc(e.text)}</div>`;
    const list = $('logList');
    list.prepend(li);
    while (list.children.length > 120) list.lastElementChild.remove();
  }

  function log(who, text, kind) {
    const e = {
      k: (who.id || 'sys') + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      at: Date.now(),
      who: { id: who.id, name: who.name, color: who.color, glyph: who.glyph },
      text: text,
      kind: kind || 'info'
    };
    addLog(e, true);
    if (S.me && who.id === S.me.id) broadcast({ t: 'l', e: e, f: S.me.id });
  }

  /* ================================================================ transport */
  function setConn(status, label) {
    S.remoteStatus = status;
    const badge = $('connBadge');
    badge.classList.remove('on', 'mid', 'off');
    badge.classList.add(status === 'on' ? 'on' : status === 'connecting' ? 'mid' : 'off');
    $('connText').textContent = label;
  }

  function connLabel() {
    if (S.mode === 'local') return '탭 동기화';
    if (S.mode === 'firebase') return S.remoteStatus === 'on' ? 'Firebase 연결' : (S.fbUrl ? 'Firebase 대기' : 'Firebase 미설정');
    return S.remoteStatus === 'on' ? '공개 릴레이 연결' : '릴레이 접속 중…';
  }

  function onBusMessage(d) {
    if (!d || !d.t) return;
    if (d.f && S.me && d.f === S.me.id) return;
    if (d.t === 'm' && d.m) {
      const m = d.m;
      if (!m.id) return;
      if (S.me && m.id === S.me.id) return;
      const prev = S.members.get(m.id);
      const clean = sanitizeMember(m);
      clean.lastSeen = Date.now();
      S.members.set(clean.id, clean);
      if (!prev) {
        ensureChar(clean);
        renderMembers();
      }
      if (!prev) {
        placeChar(clean);
      } else if (prev.x !== clean.x || prev.y !== clean.y) {
        const dist = Math.hypot(clean.x - prev.x, clean.y - prev.y);
        const node = ensureChar(clean);
        if (Math.abs(clean.x - prev.x) > 4) node.classList.toggle('flip-on', clean.x < prev.x);
        placeChar(clean, clamp(dist * 2.6, 260, 1900), true);
        node.classList.add('walking');
        clearTimeout(node._walkT);
        node._walkT = setTimeout(() => node.classList.remove('walking'), clamp(dist * 2.6, 260, 1900) + 40);
      }
      if (!prev || prev.status !== clean.status) ensureChar(clean);
      if (clean.bubble && (!prev || !prev.bubble || prev.bubble.at !== clean.bubble.at) && Date.now() - clean.bubble.at < 12000) {
        flashBubble(clean, clean.bubble.text, 6500);
      }
      renderMembers();
    } else if (d.t === 'l' && d.e) {
      addLog(d.e, false);
    } else if (d.t === 'bye' && d.id) {
      const m = S.members.get(d.id);
      if (m && m.isBot) return;
      S.members.delete(d.id);
      removeChar(d.id);
      renderMembers();
      if (m) addLog({ k: 'bye-' + d.id + '-' + Date.now(), at: Date.now(), who: m, text: '퇴장했습니다.', kind: 'system' }, false);
    }
  }

  function sanitizeMember(m) {
    return {
      id: String(m.id).slice(0, 40),
      name: String(m.name || '피클').slice(0, 14),
      glyph: String(m.glyph || 'ㅎ').slice(0, 1),
      color: /^#[0-9a-f]{3,8}$/i.test(m.color || '') ? m.color : '#58b7f0',
      role: String(m.role || '').slice(0, 40),
      x: clamp(Number(m.x) || 700, 70, 1330),
      y: clamp(Number(m.y) || 430, 70, 830),
      room: String(m.room || ''),
      status: STATUSES.some((s) => s.key === m.status) ? m.status : 'focus',
      bubble: m.bubble && typeof m.bubble.text === 'string'
        ? { text: String(m.bubble.text).slice(0, 90), at: Number(m.bubble.at) || Date.now() } : null,
      isBot: !!m.isBot,
      lastSeen: Number(m.lastSeen) || Date.now()
    };
  }

  function broadcast(msg) {
    if (!S.me) return;
    const m = Object.assign({}, msg, { f: S.me.id });
    if (S.busLocal) S.busLocal.send(m);
    if (S.busRemote) {
      try { S.busRemote.send(m); } catch (e) {}
    }
  }

  function sendMe() {
    if (!S.me) return;
    const payload = Object.assign({}, S.me, { lastSeen: Date.now() });
    broadcast({ t: 'm', m: payload });
  }

  function connectTransports() {
    if (S.busLocal) { try { S.busLocal.close(); } catch (e) {} }
    if (S.busRemote) { try { S.busRemote.close(); } catch (e) {} }
    S.busLocal = SYNC.create('local', { room: S.room, onMessage: onBusMessage, onStatus: () => {} });
    S.busLocal.connect();

    if (S.mode === 'local') {
      S.busRemote = null;
      setConn('on', '탭 동기화');
      return;
    }
    S.busRemote = SYNC.create(S.mode, {
      room: S.room,
      url: S.fbUrl,
      onMessage: onBusMessage,
      onStatus: (st) => setConn(st, connLabel())
    });
    setConn('connecting', connLabel());
    S.busRemote.connect();
  }

  /* ================================================================== bots */
  const botTimers = [];
  function startBots() {
    stopBots();
    if (!S.botsEnabled) return;
    BOTS.forEach((b) => {
      const room = roomOf(b.room);
      const m = sanitizeMember({
        id: b.id, name: b.name, glyph: b.glyph, color: b.color, role: b.role,
        x: room.x + room.w / 2 + rnd(-70, 70),
        y: room.y + room.h / 2 + rnd(-50, 90),
        room: room.id, status: room.status, isBot: true
      });
      S.members.set(m.id, m);
      placeChar(m);
      const timer = setInterval(() => botTick(b, m), rnd(5200, 11000));
      botTimers.push(timer);
    });
    renderMembers();
  }
  function stopBots() {
    while (botTimers.length) clearInterval(botTimers.pop());
    BOTS.forEach((b) => {
      const m = S.members.get(b.id);
      if (m && m.isBot) {
        S.members.delete(b.id);
        removeChar(b.id);
      }
    });
    renderMembers();
  }
  function botTick(b, m) {
    if (!S.botsEnabled) return;
    const roll = Math.random();
    if (roll < 0.62) {
      const target = Math.random() < 0.7 ? roomOf(b.room) : pick(ROOMS);
      const tx = target.x + rnd(50, target.w - 50);
      const ty = target.y + rnd(70, target.h - 40);
      const from = roomOf(m.room);
      walk(m, tx, ty);
      const arrived = (target.id !== m.room);
      m.room = target.id;
      setTimeout(() => {
        m.status = target.status;
        const node = ensureChar(m);
        const badge = node.querySelector('.status-badge');
        if (badge) badge.textContent = statusOf(m.status).icon;
        renderMembers();
        if (arrived && Math.random() < 0.45) log(m, `→ ${target.name} 이동`, 'move');
      }, clamp(Math.hypot(tx - m.x, ty - m.y) * 2.6, 260, 1900) + 60);
      void from;
    } else if (roll < 0.82) {
      const s = pick(STATUSES.filter((x) => x.key !== m.status));
      m.status = s.key;
      ensureChar(m);
      renderMembers();
      log(m, `상태 변경 · ${s.label}`, 'status');
    } else {
      const text = Math.random() < 0.75 ? pick(b.lines) : pick(COMMON_LINES);
      m.bubble = { text: text, at: Date.now() };
      flashBubble(m, text, 6000);
      log(m, text, 'say');
    }
  }

  /* ================================================================== ui */
  function renderMembers() {
    const list = $('memberList');
    const arr = [...S.members.values()].sort((a, b) => {
      if (S.me && a.id === S.me.id) return -1;
      if (S.me && b.id === S.me.id) return 1;
      return a.isBot - b.isBot;
    });
    $('memberCount').textContent = String(arr.length);
    list.innerHTML = arr.map((m) => {
      const r = roomOf(m.room);
      return `<li data-id="${esc(m.id)}" class="${S.me && m.id === S.me.id ? 'me' : ''}">
        <div class="mini-ava" style="background:${m.color}">${esc(m.glyph)}</div>
        <div>
          <div class="m-name">${esc(m.name)}${m.isBot ? ' <span style="opacity:.45;font-weight:400">demo</span>' : ''}</div>
          <div class="m-sub">${r ? r.name : '이동 중'} · ${esc(m.role || '피클')}</div>
        </div>
        <div class="m-status">${statusOf(m.status).icon} ${statusOf(m.status).label}</div>
      </li>`;
    }).join('');
    list.querySelectorAll('li').forEach((li) => {
      li.addEventListener('click', () => {
        const m = S.members.get(li.dataset.id);
        if (!m) return;
        flashBubble(m, `${statusOf(m.status).icon} ${statusOf(m.status).label}`, 3500);
      });
    });
  }

  function renderStatusRow() {
    const row = $('statusRow');
    row.innerHTML = STATUSES.map((s) =>
      `<button class="status-btn ${S.me && S.me.status === s.key ? 'active' : ''}" data-status="${s.key}">${s.icon} ${s.label}</button>`
    ).join('');
    row.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => setMyStatus(b.dataset.status));
    });
  }

  function renderMe() {
    if (!S.me) return;
    $('meAvatar').innerHTML = Ranger.avatarSVG({ color: S.me.color, glyph: S.me.glyph, uid: S.me.id });
    $('meName').textContent = S.me.name;
    $('meRole').textContent = S.me.role || '피클';
    const r = roomOf(S.me.room);
    $('meSub').textContent = `${statusOf(S.me.status).icon} ${statusOf(S.me.status).label}${r ? ' · ' + r.name : ''}`;
    renderStatusRow();
  }

  function setMyStatus(key) {
    if (!S.me) return;
    const changed = S.me.status !== key;
    S.me.status = key;
    ensureChar(S.me);
    renderMe();
    if (changed) {
      log(S.me, `상태 변경 · ${statusOf(key).label}`, 'status');
      sendMe();
    }
  }

  function setMyRoomByPoint(x, y) {
    const r = roomAt(x, y);
    const id = r ? r.id : '';
    $('whereAmI').textContent = '📍 ' + (r ? r.name : '복도');
    if (id !== S.me.room) {
      const changed = !!r;
      S.me.room = id;
      if (changed) S.me.status = r.status;
      renderMe();
    }
  }

  function moveMeTo(x, y) {
    if (!S.me) return;
    x = clamp(x, 80, 1320); y = clamp(y, 80, 820);
    const fromRoom = S.me.room;
    walk(S.me, x, y);
    const r = roomAt(x, y);
    S.me.room = r ? r.id : '';
    if (r) S.me.status = r.status;
    renderMe();
    $('whereAmI').textContent = '📍 ' + (r ? r.name : '이동 중');
    if (r && r.id !== fromRoom) log(S.me, `→ ${r.name} 입장`, 'move');
    sendMe();
  }

  function say(text) {
    if (!S.me) return;
    text = String(text || '').trim().slice(0, 70);
    if (!text) return;
    S.me.bubble = { text, at: Date.now() };
    flashBubble(S.me, text, 6500);
    log(S.me, text, 'say');
    sendMe();
  }

  /* ================================================================= modals */
  function openModal(id) { $(id).classList.add('open'); $(id).setAttribute('aria-hidden', 'false'); }
  function closeModal(id) { $(id).classList.remove('open'); $(id).setAttribute('aria-hidden', 'true'); }

  function buildSwatches(container, selected, onPick) {
    container.innerHTML = Ranger.PALETTE.map((p, i) =>
      `<button type="button" class="swatch ${p.color === selected ? 'active' : ''}" data-color="${p.color}" data-glyph="${p.glyph}"
        style="background:linear-gradient(160deg, ${Ranger.shade(p.color, 35)}, ${p.color})" title="${p.name}">${p.glyph}</button>`
    ).join('') + `<label class="swatch" style="background:#1b2740;border:1px dashed #3d5b86;font-size:10px;cursor:pointer" title="직접 선택">＋
        <input type="color" value="${selected}" style="opacity:0;position:absolute;inset:0;cursor:pointer" id="customColor"/></label>`;
    container.querySelectorAll('.swatch[data-color]').forEach((b) => {
      b.addEventListener('click', () => {
        container.querySelectorAll('.swatch').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        onPick({ color: b.dataset.color, glyph: b.dataset.glyph });
      });
    });
    const cc = container.querySelector('#customColor');
    if (cc) cc.addEventListener('input', (e) => {
      container.querySelectorAll('.swatch').forEach((x) => x.classList.remove('active'));
      onPick({ color: e.target.value });
    });
  }

  let pendingPick = { color: '#58b7f0', glyph: 'ㅎ' };

  function openJoin(isRename) {
    const prof = S.me || { name: '클로버', glyph: 'ㅎ', color: '#58b7f0' };
    $('joinName').value = prof.name || '클로버';
    $('joinGlyph').value = prof.glyph || 'ㅎ';
    $('joinRoom').value = S.room;
    $('joinRoom').disabled = !!isRename;
    pendingPick = { color: prof.color || '#58b7f0', glyph: prof.glyph || 'ㅎ' };
    buildSwatches($('joinSwatches'), pendingPick.color, (p) => {
      pendingPick = Object.assign({}, pendingPick, p);
      if (p.glyph) $('joinGlyph').value = p.glyph;
    });
    $('joinBtn').textContent = isRename ? '⚡ 변경 적용' : '⚡ 변신하고 입장';
    $('joinBtn').dataset.rename = isRename ? '1' : '';
    openModal('joinModal');
  }

  /* ================================================================= boot */
  function loadProfile() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !p.name) return null;
      return p;
    } catch (e) { return null; }
  }
  function saveProfile() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        name: S.me.name, glyph: S.me.glyph, color: S.me.color, role: S.me.role,
        room: S.room, mode: S.mode, fbUrl: S.fbUrl, bots: S.botsEnabled
      }));
    } catch (e) {}
  }

  function roomFromUrl() {
    const m = location.hash.match(/r=([A-Za-z0-9]{2,8})/) || location.search.match(/[?&]r=([A-Za-z0-9]{2,8})/);
    return m ? m[1].toUpperCase() : null;
  }

  function spawnMe() {
    const prof = loadProfile() || {};
    S.mode = prof.mode || 'relay';
    S.fbUrl = prof.fbUrl || '';
    S.botsEnabled = prof.bots !== false;
    S.room = roomFromUrl() || prof.room || DEFAULT_ROOM;
    $('roomCode').textContent = S.room;

    const hall = roomOf('hall');
    S.me = sanitizeMember({
      id: uid(),
      name: prof.name || '클로버',
      glyph: prof.glyph || 'ㅎ',
      color: prof.color || '#58b7f0',
      role: prof.role || '비서실 AI · 총괄 보조',
      x: hall.x + hall.w / 2,
      y: hall.y + hall.h - 60,
      room: 'hall',
      status: prof.status || 'focus'
    });
    S.members.set(S.me.id, S.me);
    placeChar(S.me);
    S.nodes.get(S.me.id).classList.add('me');
    renderMe();
    $('whereAmI').textContent = '📍 중앙 홀';

    connectTransports();
    log(S.me, `합동 작전 본부 입장 (코드 ${S.room})`, 'system');
    sendMe();
    setTimeout(() => { if (S.me) sendMe(); }, 800);
    startBots();
    renderMembers();

    setInterval(() => { if (S.me) sendMe(); }, 12000);
    setInterval(pruneMembers, 8000);
    window.addEventListener('beforeunload', () => {
      broadcast({ t: 'bye', id: S.me.id });
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && S.me) sendMe();
    });
  }

  function pruneMembers() {
    const now = Date.now();
    let changed = false;
    S.members.forEach((m, id) => {
      if (S.me && id === S.me.id) return;
      if (m.isBot) return;
      if (now - (m.lastSeen || 0) > 42000) {
        S.members.delete(id);
        removeChar(id);
        changed = true;
      }
    });
    if (changed) renderMembers();
  }

  function bindUI() {
    const stage = $('stage');
    stage.addEventListener('click', (e) => {
      if (e.target.closest('.char')) return;
      const rect = stage.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * MAP_W;
      const y = ((e.clientY - rect.top) / rect.height) * MAP_H;
      moveMeTo(x, y);
    });

    $('sayForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = $('sayInput');
      say(inp.value);
      inp.value = '';
    });

    $('statusRow').addEventListener('click', (e) => {});

    $('joinBtn').addEventListener('click', () => {
      const name = ($('joinName').value || '클로버').trim().slice(0, 12) || '클로버';
      const glyph = ($('joinGlyph').value || 'ㅎ').trim().slice(0, 1) || 'ㅎ';
      const room = ($('joinRoom').value || DEFAULT_ROOM).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || DEFAULT_ROOM;
      const isRename = $('joinBtn').dataset.rename === '1';

      const card = document.querySelector('#joinModal .modal-card');
      card.classList.add('flash');

      if (isRename) {
        S.me.name = name; S.me.glyph = glyph; S.me.color = pendingPick.color || S.me.color;
        const node = S.nodes.get(S.me.id);
        if (node) {
          const holder = node.querySelector('.bob');
          holder.innerHTML = Ranger.rangerSVG({ color: S.me.color, glyph: S.me.glyph, uid: S.me.id, name: S.me.name });
          node.querySelector('.nametag').innerHTML = `<span style="width:6px;height:6px;border-radius:50%;background:${S.me.color};display:inline-block"></span>${esc(S.me.name)}`;
        }
        renderMe(); renderMembers(); saveProfile(); sendMe();
        closeModal('joinModal');
        setTimeout(() => card.classList.remove('flash'), 700);
        toast('캐릭터를 변경했어요');
        return;
      }

      $('roomCode').textContent = room;
      const roomChanged = room !== S.room;
      S.room = room;
      S.me.name = name; S.me.glyph = glyph; S.me.color = pendingPick.color || S.me.color;
      saveProfile();
      if (roomChanged) {
        history.replaceState(null, '', '#r=' + room);
        connectTransports();
      }
      const node = S.nodes.get(S.me.id);
      if (node) {
        node.querySelector('.bob').innerHTML = Ranger.rangerSVG({ color: S.me.color, glyph: S.me.glyph, uid: S.me.id, name: S.me.name });
        node.querySelector('.nametag').innerHTML = `<span style="width:6px;height:6px;border-radius:50%;background:${S.me.color};display:inline-block"></span>${esc(S.me.name)}`;
      }
      renderMe(); renderMembers();
      setTimeout(() => {
        card.classList.remove('flash');
        closeModal('joinModal');
      }, 520);
      log(S.me, `합동 작전 본부 입장 (코드 ${S.room})`, 'system');
      sendMe();
    });

    $('renameBtn').addEventListener('click', () => openJoin(true));

    $('settingsBtn').addEventListener('click', () => {
      const radios = document.querySelectorAll('input[name="syncMode"]');
      radios.forEach((r) => { r.checked = r.value === S.mode; });
      $('fbUrl').value = S.fbUrl || '';
      $('botsToggle').checked = S.botsEnabled;
      $('fbField').style.display = S.mode === 'firebase' ? 'block' : 'none';
      openModal('settingsModal');
    });
    document.querySelectorAll('input[name="syncMode"]').forEach((r) => {
      r.addEventListener('change', () => {
        $('fbField').style.display = r.value === 'firebase' ? 'block' : 'none';
      });
    });
    $('settingsCancel').addEventListener('click', () => closeModal('settingsModal'));
    $('settingsSave').addEventListener('click', () => {
      const sel = document.querySelector('input[name="syncMode"]:checked');
      const nextMode = sel ? sel.value : S.mode;
      const nextUrl = $('fbUrl').value.trim();
      const nextBots = $('botsToggle').checked;
      const modeChanged = nextMode !== S.mode || (nextMode === 'firebase' && nextUrl !== S.fbUrl);
      S.mode = nextMode; S.fbUrl = nextUrl; S.botsEnabled = nextBots;
      saveProfile();
      if (modeChanged) connectTransports();
      if (nextBots) startBots(); else stopBots();
      closeModal('settingsModal');
      toast('설정을 적용했어요 · ' + connLabel());
    });

    const invite = async () => {
      const url = location.origin + location.pathname + '#r=' + S.room;
      try {
        await navigator.clipboard.writeText(url);
        toast('초대 링크를 복사했어요 · 코드 ' + S.room);
      } catch (e) {
        toast(url);
      }
    };
    $('inviteBtn').addEventListener('click', invite);
    $('roomChip').addEventListener('click', invite);

    document.querySelectorAll('.modal').forEach((m) => {
      m.addEventListener('click', (e) => {
        if (e.target === m && m.id === 'settingsModal') closeModal('settingsModal');
      });
    });
  }

  function boot() {
    $('mapSvg').innerHTML = buildMap();
    bindUI();
    spawnMe();
    // 첫 방문이면 입장 모달
    if (!loadProfile()) {
      setTimeout(() => openJoin(false), 260);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
