/* ==========================================================================
   characters.js — 전대물 레인저 피클 캐릭터 (SVG 생성)
   ========================================================================== */
(function (global) {
  'use strict';

  // --- color helpers -------------------------------------------------------
  function hex2rgb(h) {
    h = String(h || '#58b7f0').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    if (isNaN(n)) return [88, 183, 240];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgb2hex(r, g, b) {
    const f = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return '#' + f(r) + f(g) + f(b);
  }
  function shade(hex, amt) {
    const [r, g, b] = hex2rgb(hex);
    if (amt >= 0) return rgb2hex(r + (255 - r) * amt / 100, g + (255 - g) * amt / 100, b + (255 - b) * amt / 100);
    const k = (100 + amt) / 100;
    return rgb2hex(r * k, g * k, b * k);
  }
  function rgba(hex, a) {
    const [r, g, b] = hex2rgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  }

  // --- palette -------------------------------------------------------------
  const PALETTE = [
    { key: 'blue',   name: '클로버 블루', color: '#58b7f0', glyph: 'ㅎ' },
    { key: 'red',    name: '레드',       color: '#f0454b', glyph: 'ㄱ' },
    { key: 'yellow', name: '옐로우',     color: '#f5c531', glyph: 'ㅅ' },
    { key: 'pink',   name: '핑크',       color: '#f76ba3', glyph: 'ㄴ' },
    { key: 'green',  name: '그린',       color: '#34b36b', glyph: 'ㅁ' },
    { key: 'black',  name: '블랙',       color: '#41506b', glyph: 'ㅂ' }
  ];

  // --- ranger svg ----------------------------------------------------------
  function rangerSVG(opts) {
    const color = opts.color || '#58b7f0';
    const glyph = opts.glyph || 'ㅎ';
    const uid = 'r' + String(opts.uid || Math.random().toString(36).slice(2, 8)).replace(/[^a-zA-Z0-9]/g, '');
    const light = shade(color, 34);
    const mid = shade(color, 6);
    const dark = shade(color, -30);
    const deep = shade(color, -52);

    return `
<svg viewBox="0 0 100 132" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeXml(opts.name || '')} 레인저">
  <defs>
    <linearGradient id="${uid}suit" x1="0.3" y1="0" x2="0.7" y2="1">
      <stop offset="0" stop-color="${light}"/>
      <stop offset="0.45" stop-color="${mid}"/>
      <stop offset="1" stop-color="${dark}"/>
    </linearGradient>
    <linearGradient id="${uid}helm" x1="0.2" y1="0" x2="0.85" y2="1">
      <stop offset="0" stop-color="${shade(color, 46)}"/>
      <stop offset="0.5" stop-color="${mid}"/>
      <stop offset="1" stop-color="${deep}"/>
    </linearGradient>
    <radialGradient id="${uid}visor" cx="0.5" cy="0.3" r="0.85">
      <stop offset="0" stop-color="#20365c"/>
      <stop offset="0.6" stop-color="#0a1424"/>
      <stop offset="1" stop-color="#04080f"/>
    </radialGradient>
    <linearGradient id="${uid}gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe6a3"/>
      <stop offset="1" stop-color="#d69b22"/>
    </linearGradient>
  </defs>

  <ellipse class="shadow" cx="50" cy="129" rx="25" ry="5.4" fill="rgba(2,6,14,.5)"/>

  <!-- 머플러(뒤) -->
  <g opacity=".95">
    <path d="M33 50 C15 51 3 62 -3 79 L8 82 C13 67 24 58 39 56 Z" fill="#f3f8ff"/>
    <path d="M33 55 C20 57 11 66 7 78 L15 80 C19 70 27 62 38 60 Z" fill="${rgba(color, .5)}"/>
    <path d="M67 50 C85 51 97 62 103 79 L92 82 C87 67 76 58 61 56 Z" fill="#f3f8ff"/>
    <path d="M67 55 C80 57 89 66 93 78 L85 80 C81 70 73 62 62 60 Z" fill="${rgba(color, .5)}"/>
  </g>

  <!-- 다리 -->
  <g class="limb-leg-l">
    <rect x="35" y="90" width="13" height="26" rx="6.5" fill="${dark}"/>
    <rect x="32" y="109" width="18" height="21" rx="8" fill="#eff5ff"/>
    <rect x="32" y="109" width="18" height="6.5" rx="3.2" fill="${mid}"/>
    <rect x="34" y="126" width="15" height="3.4" rx="1.7" fill="${deep}" opacity=".55"/>
  </g>
  <g class="limb-leg-r">
    <rect x="52" y="90" width="13" height="26" rx="6.5" fill="${dark}"/>
    <rect x="50" y="109" width="18" height="21" rx="8" fill="#eff5ff"/>
    <rect x="50" y="109" width="18" height="6.5" rx="3.2" fill="${mid}"/>
    <rect x="51" y="126" width="15" height="3.4" rx="1.7" fill="${deep}" opacity=".55"/>
  </g>

  <!-- 몸통 -->
  <path d="M50 46 C35 46 29 57 29 71 L29 88 C29 96 38 100 50 100 C62 100 71 96 71 88 L71 71 C71 57 65 46 50 46 Z"
        fill="url(#${uid}suit)" stroke="${deep}" stroke-width="1.6"/>
  <path d="M50 47 C41 47 35 53 33 62 C40 58 60 58 67 62 C65 53 59 47 50 47 Z" fill="${rgba('#ffffff', .18)}"/>

  <!-- 가슴 엠블럼 -->
  <circle cx="50" cy="70" r="11.4" fill="#0a1424" stroke="#dbeaff" stroke-width="1.8"/>
  <circle cx="50" cy="70" r="11.4" fill="none" stroke="${rgba(color, .55)}" stroke-width="3" opacity=".5"/>
  <text x="50" y="75.6" text-anchor="middle" font-size="13" font-weight="800"
        font-family="-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif"
        fill="#f4f9ff">${escapeXml(glyph)}</text>

  <!-- 팔 -->
  <g class="limb-arm-l">
    <rect x="15" y="52" width="12" height="30" rx="6" fill="${mid}" stroke="${deep}" stroke-width="1.2"/>
    <rect x="13.5" y="78" width="15" height="14" rx="7" fill="#eff5ff" stroke="${deep}" stroke-width="1"/>
    <rect x="13.5" y="78" width="15" height="4.6" rx="2.3" fill="${dark}"/>
  </g>
  <g class="limb-arm-r">
    <rect x="73" y="52" width="12" height="30" rx="6" fill="${mid}" stroke="${deep}" stroke-width="1.2"/>
    <rect x="71.5" y="78" width="15" height="14" rx="7" fill="#eff5ff" stroke="${deep}" stroke-width="1"/>
    <rect x="71.5" y="78" width="15" height="4.6" rx="2.3" fill="${dark}"/>
  </g>

  <!-- 벨트 -->
  <rect x="30" y="88" width="40" height="10" rx="3.4" fill="#161f31" stroke="#8fa7c8" stroke-width="1.2"/>
  <circle cx="50" cy="93" r="6.4" fill="url(#${uid}gold)" stroke="#8a6314" stroke-width="1"/>
  <path d="M50 89.6 L51.6 93 L50 96.2 L48.4 93 Z" fill="#3d2a05" opacity=".75"/>

  <!-- 어깨 -->
  <circle cx="31" cy="56" r="6.6" fill="${light}" stroke="${deep}" stroke-width="1.2"/>
  <circle cx="69" cy="56" r="6.6" fill="${light}" stroke="${deep}" stroke-width="1.2"/>

  <!-- 헬멧 -->
  <path d="M50 8 C34 8 25 19 25 34 L25 41 C25 45 28 47 32 47 L68 47 C72 47 75 45 75 41 L75 34 C75 19 66 8 50 8 Z"
        fill="url(#${uid}helm)" stroke="${deep}" stroke-width="1.8"/>
  <path d="M36 15 C41 10.5 46 9.5 50 9.5 C44 12 39 17 37 23 Z" fill="rgba(255,255,255,.5)"/>
  <!-- 크레스트 -->
  <path d="M50 1.5 L57.5 15 L42.5 15 Z" fill="#e7f0fb" stroke="#9fb4cf" stroke-width="1"/>
  <path d="M50 4 L53.6 12.6 L46.4 12.6 Z" fill="${mid}"/>
  <!-- 바이저 -->
  <rect x="31" y="21.5" width="38" height="16.5" rx="8.2" fill="url(#${uid}visor)" stroke="#cfe1f7" stroke-width="2"/>
  <rect x="34" y="24" width="32" height="5" rx="2.5" fill="rgba(180,225,255,.22)"/>
  <!-- 눈 -->
  <ellipse class="eye" cx="42" cy="30.4" rx="4.7" ry="5.5" fill="#f2fbff"/>
  <ellipse class="eye" cx="58" cy="30.4" rx="4.7" ry="5.5" fill="#f2fbff"/>
  <ellipse class="pupil" cx="43" cy="31.2" rx="2.1" ry="2.6" fill="#0a1524"/>
  <ellipse class="pupil" cx="59" cy="31.2" rx="2.1" ry="2.6" fill="#0a1524"/>
  <circle cx="41.4" cy="28.6" r="1.1" fill="#ffffff"/>
  <circle cx="57.4" cy="28.6" r="1.1" fill="#ffffff"/>
  <!-- 마우스 가드 -->
  <rect x="43" y="40.4" width="14" height="4.2" rx="2.1" fill="#050b15" opacity=".62"/>
  <!-- 사이드 포드 -->
  <circle cx="26" cy="34" r="5" fill="#d8e4f4" stroke="#8fa7c8" stroke-width="1"/>
  <circle cx="74" cy="34" r="5" fill="#d8e4f4" stroke="#8fa7c8" stroke-width="1"/>
  <circle cx="26" cy="34" r="2" fill="${mid}"/>
  <circle cx="74" cy="34" r="2" fill="${mid}"/>
</svg>`;
  }

  function escapeXml(s) {
    return String(s == null ? '' : s).replace(/[<>&"']/g, (c) => (
      { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]
    ));
  }

  // --- 작은 아바타 (헬멧만) -----------------------------------------------
  function avatarSVG(opts) {
    const color = opts.color || '#58b7f0';
    const glyph = opts.glyph || 'ㅎ';
    const uid = 'a' + String(opts.uid || Math.random().toString(36).slice(2, 8)).replace(/[^a-zA-Z0-9]/g, '');
    const dark = shade(color, -34);
    return `
<svg viewBox="0 0 100 110" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="${uid}h" x1="0.2" y1="0" x2="0.85" y2="1">
      <stop offset="0" stop-color="${shade(color, 46)}"/>
      <stop offset="0.55" stop-color="${color}"/>
      <stop offset="1" stop-color="${dark}"/>
    </linearGradient>
  </defs>
  <path d="M50 14 C26 14 14 30 14 50 L14 60 C14 66 18 69 24 69 L76 69 C82 69 86 66 86 60 L86 50 C86 30 74 14 50 14 Z"
        fill="url(#${uid}h)" stroke="${dark}" stroke-width="2"/>
  <path d="M50 4 L60 22 L40 22 Z" fill="#e7f0fb"/>
  <rect x="22" y="34" width="56" height="24" rx="12" fill="#0a1424" stroke="#cfe1f7" stroke-width="3"/>
  <ellipse cx="38" cy="46" rx="7" ry="8" fill="#f2fbff"/>
  <ellipse cx="62" cy="46" rx="7" ry="8" fill="#f2fbff"/>
  <ellipse cx="39.4" cy="47" rx="3.1" ry="3.8" fill="#0a1524"/>
  <ellipse cx="63.4" cy="47" rx="3.1" ry="3.8" fill="#0a1524"/>
  <rect x="37" y="70" width="26" height="16" rx="5" fill="${dark}"/>
  <text x="50" y="83" text-anchor="middle" font-size="13" font-weight="800"
        font-family="-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif" fill="#eef6ff">${escapeXml(glyph)}</text>
</svg>`;
  }

  global.Ranger = { rangerSVG, avatarSVG, PALETTE, shade, rgba };
})(window);
