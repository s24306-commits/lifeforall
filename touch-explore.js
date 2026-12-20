/* ==========================================================================
   LIFE FOR ALL — touch-explore.js
   โหมด "สัมผัสเพื่ออ่าน / Explore by Touch" (ลากนิ้วบนหน้าจอเพื่อฟังชื่อปุ่ม)

   วิธีทำงานโดยย่อ
   - แตะหรือลากนิ้วผ่านปุ่ม/หัวข้อ → อ่านออกเสียงทันที + กรอบ Highlight + สั่นเบา ๆ
   - การ "กด" ปุ่มจริงเปลี่ยนเป็น: แตะสองครั้งที่ใดก็ได้ (ปุ่มที่อ่านล่าสุด)
     หรือแช่นิ้ว / ยกนิ้วหลังแช่ (เลือกได้ในตั้งค่า)
   - ใช้สองนิ้วลากเพื่อเลื่อนหน้าจอ (หนึ่งนิ้วถูกใช้สำรวจ)
   - ใช้ระบบเสียงเดิมของแอป (window.LFA_TTS) ร่วมกับ buttonvoice.js จึงไม่ซ้อนกัน
   - ไม่ต้องแก้ไฟล์เดิม: เพิ่ม <script src="touch-explore.js"></script> หลัง buttonvoice.js

   ตั้งค่าเริ่มต้น/ควบคุมจากโค้ด: window.LFATouchExplore (ดูท้ายไฟล์)
   ข้ามบางพื้นที่ (เช่น แผนที่ กล้อง): ใส่ data-touch-explore-ignore ที่ element นั้น
   บังคับข้อความที่อ่าน: data-speak="..."   บังคับให้ element อ่านได้: data-touch-read
   ========================================================================== */
(function () {
  'use strict';
  if (window.LFATouchExplore) return;

  /* ------------------------------------------------------------------ ค่าตั้ง */
  var KEY = 'lfa_touchexplore';
  var DEFAULTS = {
    on: false,               // เปิดโหมดอยู่หรือไม่ (จำค่าไว้ในเครื่อง)
    activation: 'double',    // 'double' | 'dwell' | 'lift' | 'double+dwell'
    dwellMs: 1200,           // เวลาแช่นิ้วก่อนกดอัตโนมัติ (โหมด dwell)
    vibrate: true,           // สั่นเบา ๆ เมื่อนิ้วโดนปุ่มใหม่
    desktop: false           // โหมดทดสอบบนคอมพิวเตอร์ (เมาส์: เลื่อนเมาส์=อ่าน, ดับเบิลคลิก=กด)
  };
  var cfg = Object.assign({}, DEFAULTS);
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ใช้ค่าเริ่มต้น */ }
  if (/[?&]touchexplore=desktop\b/.test(location.search)) cfg.desktop = true;
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* ignore */ } }

  var TAP_MS = 350;          // แตะสั้นกว่านี้ถือเป็น "แตะ"
  var DOUBLE_MS = 450;       // ช่วงเวลาระหว่างแตะ 2 ครั้ง
  var MOVE_TOL = 12;         // px ที่ขยับได้โดยยังนับว่า "นิ่ง"
  var LIFT_MS = 600;         // แช่นิ้วนานเท่านี้ก่อนยกจึงนับเป็น Lift-to-Select
  var LEAVE_MS = 150;        // ออกนอกปุ่มนานเท่านี้จึงนับว่า "ออกแล้ว" (กันสั่นตรงช่องว่าง)
  var MAX_LABEL = 160;

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var clean = function (t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').replace(/\s*\*$/, '').trim(); };
  var useDouble = function () { return cfg.activation.indexOf('double') > -1; };
  var useDwell = function () { return cfg.activation.indexOf('dwell') > -1; };
  var useLift = function () { return cfg.activation === 'lift'; };

  /* -------------------------------------------------------------- ตัวเลือก element */
  var INTERACTIVE = 'button, a[href], [role="button"], [role="link"], [role="tab"], [role="menuitem"], ' +
    '[role="switch"], [role="checkbox"], [role="radio"], summary, select, textarea, ' +
    'input:not([type="hidden"]), [data-view], [data-tab], [data-touch-activate]';
  var READABLE = 'h1, h2, h3, h4, h5, h6, [data-touch-read], img[alt]';
  var IGNORE = '[data-touch-explore-ignore]';

  /* ------------------------------------------------------------ ข้อความที่จะอ่าน */
  function visible(el) {
    if (!el || !el.isConnected) return false;
    if (!el.getClientRects().length) return false;                         // display:none / ไม่มีกล่อง
    if (el.closest('[aria-hidden="true"], [inert], [hidden]')) return false;
    var cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  function textOf(el) {
    var tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return '';
    return clean(el.innerText || el.textContent);
  }

  /** ลำดับ: data-speak/aria-label → ป้ายกำกับที่ผูกไว้ → ข้อความในปุ่ม → alt/placeholder/title */
  function labelOf(el) {
    var v = el.getAttribute('data-speak') || el.getAttribute('aria-label') || el.getAttribute('data-voice-label');
    if (clean(v)) return clean(v);

    var by = el.getAttribute('aria-labelledby');
    if (by) {
      var t = by.split(/\s+/).map(function (id) { var n = document.getElementById(id); return n ? n.textContent : ''; }).join(' ');
      if (clean(t)) return clean(t);
    }
    if (el.labels && el.labels.length) {
      var lt = clean(Array.prototype.map.call(el.labels, function (l) { return l.textContent; }).join(' '));
      if (lt) return lt;
    }
    if (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type) && clean(el.value)) return clean(el.value);

    var txt = textOf(el);
    if (txt) return txt;

    return clean(el.getAttribute('alt')) || clean(el.getAttribute('placeholder')) || clean(el.getAttribute('title'));
  }

  function stateText(el) {
    var parts = [];
    var role = el.getAttribute('role');
    var isSwitch = role === 'switch';
    if (el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) {
      parts.push(isSwitch ? (el.checked ? 'เปิดอยู่' : 'ปิดอยู่') : (el.checked ? 'เลือกอยู่' : 'ยังไม่ได้เลือก'));
    } else if (el.getAttribute('aria-checked')) {
      var c = el.getAttribute('aria-checked') === 'true';
      parts.push(isSwitch ? (c ? 'เปิดอยู่' : 'ปิดอยู่') : (c ? 'เลือกอยู่' : 'ยังไม่ได้เลือก'));
    } else if (el.getAttribute('aria-pressed')) {
      parts.push(el.getAttribute('aria-pressed') === 'true' ? 'เปิดอยู่' : 'ปิดอยู่');
    }
    if (el.getAttribute('aria-current') === 'page') parts.push('หน้าปัจจุบัน');
    if (el.tagName === 'SELECT' && el.selectedOptions && el.selectedOptions[0]) parts.push('ค่าที่เลือก ' + clean(el.selectedOptions[0].textContent));
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && /^(text|search|email|tel|url|number|)$/i.test(el.type || '') && clean(el.value)) {
      parts.push('ค่า ' + clean(el.value).slice(0, 60));
    }
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') parts.push('ใช้งานไม่ได้');
    return parts.length ? ', ' + parts.join(', ') : '';
  }

  function speakText(item) {
    var l = item.label.length > MAX_LABEL ? item.label.slice(0, MAX_LABEL) : item.label;
    return l + stateText(item.el);
  }

  /** หา Element ที่จะอ่านใต้พิกัดนิ้ว (คืน null ถ้าไม่มี/ซ่อนอยู่/ไม่มีข้อความ) */
  function resolve(x, y) {
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return null;
    var hit = document.elementFromPoint(x, y);
    if (!hit || !hit.closest) return null;
    var el = hit.closest(INTERACTIVE), box = null;
    if (!el) {
      var lb = hit.closest('label');
      if (lb && lb.control) { el = lb.control; box = lb; }            // แตะข้อความของสวิตช์/ตัวเลือก
    }
    if (!el) el = hit.closest(READABLE);
    if (!el) return null;
    if (!visible(box || el)) return null;
    if (el.closest('#lfaTeRing')) return null;
    var label = labelOf(el);
    if (!label) return null;
    if (!box) box = (el.type === 'checkbox' || el.type === 'radio') ? (el.closest('.form-check, .chip-check, label') || el) : el;
    if (!visible(box)) box = hit;                                    // ช่อง checkbox ที่ซ่อนด้วย CSS
    return { el: el, box: box, label: label };
  }

  /* ----------------------------------------------------------------- เสียงอ่าน */
  var nativeTok = 0, nativeU = null;
  function micBusy() { // เหมือน buttonvoice.js: ไม่พูดทับตอนไมค์เปิดอยู่ (กันเสียงเข้าไมค์/กันเรียก SOS ผิด)
    try {
      if ($('#talkToggle[aria-pressed="true"], #liveToggle[aria-pressed="true"], #commListenBtn.listening, #bridgeMic.listening, [data-mic-target].listening')) return true;
      var g = $('#sosVoiceGuardToggle');
      return !!(g && g.checked);
    } catch (e) { return false; }
  }
  function appBusy() {
    var t = window.LFA_TTS;
    try { if (t && typeof t.isBusy === 'function') return !!t.isBusy(); } catch (e) { /* ignore */ }
    var ss = window.speechSynthesis;
    return !!(ss && (ss.speaking || ss.pending));
  }
  function stopSpeech() {
    nativeTok++;
    var t = window.LFA_TTS;
    try { if (t && typeof t.stop === 'function') { t.stop(); return; } } catch (e) { /* ignore */ }
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }
  /** พูดข้อความ โดยตัดเสียงเก่าทันที (ไม่ซ้อนกัน) */
  function speak(text) {
    if (!text || micBusy()) return;
    var t = window.LFA_TTS;
    if (t && typeof t.speak === 'function') {
      try {
        // fromButton: ไม่ต้องรอคิวเสียง "กดปุ่ม..." ของ buttonvoice.js
        // device: ใช้เสียงเครื่องเพื่อความเร็วตอนลากนิ้ว (ถ้าเครื่องมีเสียงไทย) ไม่ต้องรอเสียง Gemini จากเน็ต
        t.speak(text, { interrupt: true, fromButton: true, device: !!t.voice });
        return;
      } catch (e) { /* ใช้ทางสำรอง */ }
    }
    var ss = window.speechSynthesis;
    if (!ss || !window.SpeechSynthesisUtterance) return;
    var my = ++nativeTok;
    try { ss.cancel(); } catch (e) { /* ignore */ }
    var u = new SpeechSynthesisUtterance(text);
    u.lang = 'th-TH';
    var vs = ss.getVoices();
    for (var i = 0; i < vs.length; i++) { if (/^th/i.test(vs[i].lang)) { u.voice = vs[i]; break; } }
    nativeU = u; // กันถูกเก็บกวาดก่อนพูดจบ
    setTimeout(function () { if (my !== nativeTok) return; try { ss.resume(); } catch (e) { /* ignore */ } ss.speak(u); }, 80);
  }
  function buzz(p) {
    if (!cfg.vibrate) return;
    try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------ กรอบ Highlight */
  var CSS =
    'html.lfa-te-on, html.lfa-te-on body, html.lfa-te-on *{touch-action:none!important;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}' +
    'html.lfa-te-on [data-touch-explore-ignore], html.lfa-te-on [data-touch-explore-ignore] *{touch-action:auto!important;-webkit-user-select:auto;user-select:auto}' +
    '#lfaTeRing{position:fixed;z-index:2147483000;pointer-events:none;display:none;box-sizing:border-box;border:4px solid #ffd400;border-radius:12px;' +
    'background:rgba(255,212,0,.16);box-shadow:0 0 0 3px #000,0 0 0 7px rgba(255,212,0,.45),inset 0 0 0 2px #000;transition:left .07s,top .07s,width .07s,height .07s}' +
    '@media (prefers-reduced-motion:reduce){#lfaTeRing{transition:none}}' +
    '#lfaTeToggle{position:fixed;left:12px;bottom:calc(var(--bottomnav-h,76px) + env(safe-area-inset-bottom,0px) + 14px);z-index:1036;min-width:56px;height:56px;' +
    'padding:0 16px 0 14px;display:flex;align-items:center;gap:8px;border-radius:28px;border:3px solid #fff;background:var(--lfa-violet,#7c3aed);color:#fff;' +
    'font:700 .95rem/1 inherit;font-family:inherit;box-shadow:0 4px 14px rgba(0,0,0,.35);cursor:pointer}' +
    '#lfaTeToggle i{font-size:1.5rem;line-height:1}' +
    '#lfaTeToggle[aria-pressed="true"]{background:#ffd400;color:#000;border-color:#000}' +
    '#lfaTeToggle:focus-visible{outline:4px solid #000;outline-offset:3px;box-shadow:0 0 0 7px #ffd400}' +
    '@media (min-width:992px){#lfaTeToggle{bottom:18px}}';

  var ring = null, ringBox = null, ringTimer = null;
  function injectUI() {
    if (!$('#lfaTeStyle')) {
      var st = document.createElement('style');
      st.id = 'lfaTeStyle';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    if (!ring) {
      ring = document.createElement('div');
      ring.id = 'lfaTeRing';
      ring.setAttribute('aria-hidden', 'true');
      document.body.appendChild(ring);
    }
    if (!$('#lfaTeToggle')) {
      var b = document.createElement('button');
      b.type = 'button';
      b.id = 'lfaTeToggle';
      b.setAttribute('aria-label', 'โหมดลากนิ้วเพื่ออ่าน');
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('data-te-selfspeak', '1'); // โหมดนี้พูดยืนยันเอง ไม่ต้องพูด "กดปุ่ม..." ซ้ำ
      b.setAttribute('data-voice-skip', '1');   // ไม่ให้ buttonvoice.js พูดซ้ำกับเสียงของโมดูลนี้
      b.innerHTML = '<i class="bi bi-hand-index-thumb" aria-hidden="true"></i><span aria-hidden="true">สัมผัสอ่าน</span>';
      b.addEventListener('click', function () { toggle(); });
      document.body.appendChild(b);
    }
  }
  function placeRing() {
    if (!ring) return;
    if (!ringBox || !ringBox.isConnected || !visible(ringBox)) { ring.style.display = 'none'; return; }
    var r = ringBox.getBoundingClientRect(), pad = 3;
    ring.style.display = 'block';
    ring.style.left = Math.max(0, r.left - pad) + 'px';
    ring.style.top = Math.max(0, r.top - pad) + 'px';
    ring.style.width = Math.min(window.innerWidth, r.width + pad * 2) + 'px';
    ring.style.height = Math.min(window.innerHeight, r.height + pad * 2) + 'px';
  }
  function setRing(box) {
    ringBox = box || null;
    placeRing();
    clearInterval(ringTimer);
    if (ringBox) ringTimer = setInterval(placeRing, 400);   // ตามตำแหน่งเมื่อหน้าเปลี่ยน/เลื่อน/หายไป
  }

  /* --------------------------------------------------------------- สถานะการสัมผัส */
  var on = false;
  var S = {
    selected: null,    // {el, box, label} ปุ่มที่อ่านล่าสุด = เป้าหมายของ Double-Tap
    last: null,        // lastSpokenElement (ใช้กันอ่านซ้ำ)
    outsideSince: 0,
    startX: 0, startY: 0, startT: 0, moved: false,
    anchorX: 0, anchorY: 0, anchorT: 0,
    dwellTimer: 0, dwellFired: false,
    pendingTap: false, lastTapEnd: 0, secondTap: false,
    multi: false, midX: 0, midY: 0,
    ignored: false, edge: false
  };
  function cancelDwell() { clearTimeout(S.dwellTimer); S.dwellTimer = 0; }
  function resetTouch() {
    cancelDwell();
    S.multi = false; S.ignored = false; S.secondTap = false; S.dwellFired = false; S.edge = false; S.outsideSince = 0;
  }
  function dist(x1, y1, x2, y2) { return Math.sqrt((x1 - x2) * (x1 - x2) + (y1 - y2) * (y1 - y2)); }
  function ignoreAt(t) { return !!(t && t.closest && t.closest(IGNORE)); }

  function startDwell(x, y) {
    S.anchorX = x; S.anchorY = y; S.anchorT = Date.now();
    cancelDwell();
    if (!useDwell() || !S.selected) return;
    S.dwellTimer = setTimeout(function () {
      S.dwellTimer = 0;
      S.dwellFired = true;
      activate(S.selected);
    }, cfg.dwellMs);
  }

  /** นิ้วอยู่ที่ (x,y): หา element, อ่าน, ไฮไลต์ */
  function track(x, y) {
    var now = Date.now();

    // ลากออกนอกขอบจอ → แจ้งครั้งเดียว
    var out = x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight;
    if (out || x <= 1 || y <= 1 || x >= window.innerWidth - 2 || y >= window.innerHeight - 2) {
      if (!S.edge) { S.edge = true; buzz([20, 40, 20]); speak('ขอบหน้าจอ'); S.last = null; }
    } else {
      S.edge = false;
    }

    var item = resolve(x, y);
    if (!item) {
      if (!S.outsideSince) S.outsideSince = now;
      else if (now - S.outsideSince > LEAVE_MS) S.last = null;   // ออกจากปุ่มแล้ว: กลับมาใหม่จึงอ่านอีก
      cancelDwell();
      return;
    }
    S.outsideSince = 0;
    S.edge = false;

    if (item.el !== S.last) {                    // เข้าปุ่มใหม่
      S.last = item.el;
      S.selected = item;
      S.dwellFired = false;
      setRing(item.box);
      buzz(25);
      speak(speakText(item));
      startDwell(x, y);
    } else if (dist(x, y, S.anchorX, S.anchorY) > MOVE_TOL) {   // อยู่ปุ่มเดิมแต่ขยับ: ห้ามอ่านซ้ำ แค่เริ่มนับแช่ใหม่
      S.selected = item;
      startDwell(x, y);
    }
  }

  /* ------------------------------------------------------------------- กดปุ่มจริง */
  function activate(item) {
    cancelDwell();
    S.pendingTap = false;
    if (!item) { speak('ยังไม่ได้เลือกปุ่ม ลากนิ้วเพื่อเลือกปุ่มก่อน แล้วแตะสองครั้ง'); return; }
    var el = item.el;
    if (!el.isConnected || !visible(item.box && item.box.isConnected ? item.box : el)) {
      S.selected = null; S.last = null; setRing(null);
      speak('ปุ่มนี้ไม่อยู่บนหน้าจอแล้ว');
      return;
    }
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') { buzz([60]); speak(speakText(item)); return; }

    buzz([30, 40, 30]);
    stopSpeech();                                 // ให้เสียงของปุ่มที่กดเองเป็นผู้พูดต่อ
    var tag = el.tagName, type = (el.type || '').toLowerCase();
    var textLike = tag === 'TEXTAREA' || (tag === 'INPUT' && !/^(button|submit|reset|checkbox|radio|file|color|range|image)$/.test(type));
    var kind = 'press';
    try {
      if (textLike) { el.focus(); kind = 'field'; }
      else if (tag === 'SELECT') { el.focus(); kind = 'field'; if (el.showPicker) { try { el.showPicker(); } catch (e) { /* ต้องมี user gesture */ } } }
      else if (tag === 'INPUT' && type === 'range') { el.focus(); kind = 'field'; }
      else if (el.matches(INTERACTIVE)) { el.click(); }   // click จากโค้ด (isTrusted=false) จึงผ่านตัวบล็อก และ buttonvoice.js ข้ามเอง
      else { kind = 'read'; }
    } catch (e) { /* ปุ่มของแอปโยน error ก็ไม่ให้โหมดนี้พัง */ }

    // ยืนยันด้วยเสียง ถ้าแอปไม่ได้พูดอะไรต่อเอง
    setTimeout(function () {
      if (appBusy() || el.hasAttribute('data-te-selfspeak')) return;
      var msg = kind === 'field' ? 'ช่อง ' + item.label + ' พร้อมใช้งาน'
        : kind === 'read' ? speakText(item)
        : (/^(checkbox|radio)$/.test(type) || el.getAttribute('role') === 'switch' ? speakText(item) : 'กดปุ่ม ' + item.label);
      speak(msg);
    }, 160);
    setTimeout(placeRing, 200);
  }

  /* -------------------------------------------------------------- ตัวจัดการ touch */
  function scrollerAt(x, y) {
    var el = document.elementFromPoint(Math.max(0, Math.min(window.innerWidth - 1, x)), Math.max(0, Math.min(window.innerHeight - 1, y)));
    while (el && el !== document.body && el !== document.documentElement) {
      var cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) return el;
      el = el.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }
  function mid(e) {
    var a = e.touches[0], b = e.touches[1];
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  }

  function onStart(e) {
    if (!on) return;
    if (e.touches.length === 1 && ignoreAt(e.target)) { S.ignored = true; return; }
    if (S.ignored) return;
    if (e.cancelable) e.preventDefault();                 // กันเลื่อนจอ/กันเกิด click ตามมา

    if (e.touches.length >= 2) {                          // สองนิ้ว = เลื่อนหน้าจอ
      S.multi = true; S.pendingTap = false; cancelDwell();
      var m = mid(e); S.midX = m.x; S.midY = m.y;
      return;
    }
    var t = e.touches[0], now = Date.now();
    S.startX = t.clientX; S.startY = t.clientY; S.startT = now; S.moved = false; S.dwellFired = false;

    S.secondTap = useDouble() && S.pendingTap && (now - S.lastTapEnd) < DOUBLE_MS;
    if (S.secondTap) return;                              // แตะครั้งที่ 2: ยังไม่อ่านใหม่ รอดูตอนยกนิ้วว่าเป็นการแตะหรือไม่
    S.pendingTap = false;
    S.last = null;                                        // สัมผัสใหม่ = ให้อ่านได้อีก
    track(t.clientX, t.clientY);
  }

  function onMove(e) {
    if (!on || S.ignored) return;
    if (e.cancelable) e.preventDefault();

    if (S.multi || e.touches.length >= 2) {
      if (e.touches.length >= 2) {
        S.multi = true; cancelDwell();
        var m = mid(e);
        var sc = scrollerAt(m.x, m.y);
        sc.scrollBy({ top: S.midY - m.y, left: 0, behavior: 'instant' });   // 'instant' เพราะ html ตั้ง scroll-behavior:smooth ไว้
        S.midX = m.x; S.midY = m.y;
        placeRing();
      }
      return;
    }
    var t = e.touches[0];
    if (!S.moved && dist(t.clientX, t.clientY, S.startX, S.startY) > MOVE_TOL) {
      S.moved = true;
      if (S.secondTap) { S.secondTap = false; S.last = null; }   // แตะครั้งที่ 2 ที่กลายเป็นการลาก = สำรวจต่อ
      S.pendingTap = false;
    }
    if (S.secondTap) return;
    track(t.clientX, t.clientY);
  }

  function onEnd(e) {
    if (!on) return;
    if (S.ignored) { if (e.touches.length === 0) S.ignored = false; return; }
    if (e.cancelable) e.preventDefault();
    if (e.touches.length > 0) return;                     // ยังมีนิ้วอื่นอยู่

    cancelDwell();
    var now = Date.now(), dur = now - S.startT;
    if (S.multi) { S.multi = false; S.pendingTap = false; return; }
    S.edge = false;

    if (S.dwellFired) { S.dwellFired = false; S.pendingTap = false; return; }   // กดไปแล้วจากการแช่นิ้ว

    var isTap = dur < TAP_MS && !S.moved;
    if (S.secondTap) {                                    // Double-Tap: กดปุ่มที่อ่านล่าสุด
      S.secondTap = false; S.pendingTap = false;
      if (isTap) activate(S.selected);
      return;
    }
    if (useLift() && S.selected && S.last === S.selected.el && now - S.anchorT >= LIFT_MS) {   // Lift-to-Select
      activate(S.selected);
      return;
    }
    if (useDouble() && isTap) { S.pendingTap = true; S.lastTapEnd = now; } else S.pendingTap = false;
  }

  function onCancel() {            // ระบบแย่งการสัมผัส (เช่น ปัดจากขอบจอ/สายเข้า)
    if (!on) return;
    resetTouch();
    S.pendingTap = false; S.last = null;
  }

  /** บล็อก click ที่มาจากการสัมผัส/เมาส์ ขณะเปิดโหมด (click จาก keyboard, TalkBack/VoiceOver, หรือโค้ดของแอปยังผ่าน) */
  function onClick(e) {
    if (!on) return;
    if (!e.isTrusted) return;                // .click() จากโค้ด รวมถึงที่โหมดนี้สั่งเองตอน Double-Tap
    if (e.detail === 0) return;              // keyboard Enter/Space และ Screen Reader ส่ง click แบบ detail=0
    if (ignoreAt(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  /* โหมดทดสอบบนคอมพิวเตอร์: เลื่อนเมาส์ = อ่าน, ดับเบิลคลิก = กด */
  function onPointerMove(e) {
    if (!on || !cfg.desktop || e.pointerType !== 'mouse') return;
    if (ignoreAt(e.target)) return;
    S.startT = Date.now(); S.moved = true;
    track(e.clientX, e.clientY);
  }
  function onDblClick(e) {
    if (!on || !cfg.desktop || ignoreAt(e.target)) return;
    e.preventDefault();
    activate(S.selected);
  }
  function onMouseLeave() { S.last = null; }

  /* ------------------------------------------------------------- เปิด/ปิดโหมด */
  var bound = false;
  var optsPassive = { capture: true, passive: false };
  function bind(v) {
    if (v === bound) return;
    bound = v;
    var f = v ? 'addEventListener' : 'removeEventListener';
    document[f]('touchstart', onStart, optsPassive);
    document[f]('touchmove', onMove, optsPassive);
    document[f]('touchend', onEnd, optsPassive);
    document[f]('touchcancel', onCancel, optsPassive);
    window[f]('click', onClick, true);                 // capture ที่ window = ทำงานก่อน handler ทุกตัวของแอปและ buttonvoice.js
    window[f]('blur', onCancel);
    window[f]('orientationchange', onCancel);
    window[f]('scroll', placeRing, true);
    window[f]('resize', placeRing);
    document[f]('pointermove', onPointerMove, true);     // ตัวฟังเมาส์เช็ก cfg.desktop เองทุกครั้ง
    document[f]('dblclick', onDblClick, true);
    document.documentElement[f]('mouseleave', onMouseLeave);
  }

  function intro() {
    var how = cfg.activation === 'dwell' ? 'แช่นิ้วไว้ ' + (cfg.dwellMs / 1000) + ' วินาทีเพื่อกด'
      : cfg.activation === 'lift' ? 'แช่นิ้วแล้วยกขึ้นเพื่อกด'
      : cfg.activation === 'double+dwell' ? 'แตะสองครั้ง หรือแช่นิ้วไว้เพื่อกด'
      : 'แตะสองครั้งเพื่อกด';
    return 'เปิดโหมดสัมผัสเพื่ออ่านแล้ว ลากนิ้วบนหน้าจอเพื่อฟังชื่อปุ่ม และ' + how + ' ใช้สองนิ้วลากเพื่อเลื่อนหน้าจอ';
  }

  function syncToggle() {
    var b = $('#lfaTeToggle');
    if (b) b.setAttribute('aria-pressed', on ? 'true' : 'false');
    var sw = $('#teOn');
    if (sw) sw.checked = on;
  }

  function setOn(v, silent) {
    v = !!v;
    injectUI();
    var changed = v !== on;
    on = v;
    cfg.on = v; save();
    document.documentElement.classList.toggle('lfa-te-on', v);
    bind(v);
    resetTouch();
    S.selected = null; S.last = null; S.pendingTap = false;
    setRing(null);
    syncToggle();
    if (changed && !silent) {
      buzz(v ? [40, 60, 40] : 40);
      speak(v ? intro() : 'ปิดโหมดสัมผัสเพื่ออ่านแล้ว กลับไปกดปุ่มตามปกติ');
    }
    if (changed) {
      try { document.dispatchEvent(new CustomEvent('lfa:touchexplore', { detail: { on: v } })); } catch (e) { /* ignore */ }
    }
  }
  function toggle() { setOn(!on); }

  /* ------------------------------------------------------------ การ์ดในหน้าตั้งค่า */
  function buildSettings() {
    if ($('#teBox')) return;
    var anchor = $('#bvBox') || $('#a11yForm');
    if (!anchor) return;
    var box = document.createElement('section');
    box.id = 'teBox';
    box.className = 'card-lfa mt-3';
    box.setAttribute('aria-labelledby', 'teTitle');
    box.innerHTML =
      '<h2 class="card-lfa-title" id="teTitle"><i class="bi bi-hand-index-thumb" aria-hidden="true"></i>สัมผัสเพื่ออ่าน (ลากนิ้วฟังชื่อปุ่ม)</h2>' +
      '<div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" role="switch" id="teOn">' +
      '<label class="form-check-label" for="teOn">เปิดโหมดลากนิ้วเพื่ออ่าน</label></div>' +
      '<label for="teAct" class="form-label fw-semibold">วิธียืนยันเพื่อกดปุ่ม</label>' +
      '<select id="teAct" class="form-select form-select-lg mb-3">' +
      '<option value="double">แตะสองครั้งที่ใดก็ได้ (แนะนำ)</option>' +
      '<option value="dwell">แช่นิ้วไว้บนปุ่ม</option>' +
      '<option value="double+dwell">แตะสองครั้ง หรือแช่นิ้วไว้</option>' +
      '<option value="lift">แช่นิ้วแล้วยกนิ้วขึ้น</option></select>' +
      '<label for="teDwell" class="form-label fw-semibold">เวลาแช่นิ้วก่อนกด</label>' +
      '<select id="teDwell" class="form-select form-select-lg mb-3">' +
      '<option value="800">0.8 วินาที</option><option value="1200">1.2 วินาที</option>' +
      '<option value="2000">2 วินาที</option><option value="3000">3 วินาที</option></select>' +
      '<div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="teVib">' +
      '<label class="form-check-label" for="teVib">สั่นเบา ๆ เมื่อนิ้วโดนปุ่มใหม่</label></div>' +
      '<div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" role="switch" id="teDesk">' +
      '<label class="form-check-label" for="teDesk">โหมดทดสอบบนคอมพิวเตอร์ (เลื่อนเมาส์เพื่ออ่าน ดับเบิลคลิกเพื่อกด)</label></div>' +
      '<p class="small text-muted-lfa mb-0">ใช้นิ้วเดียวสำรวจหน้าจอ ใช้สองนิ้วลากเพื่อเลื่อนหน้า ลากไปถึงขอบจอจะมีเสียงแจ้งว่า "ขอบหน้าจอ" ' +
      'ปุ่มวงกลมมุมซ้ายล่างใช้เปิด/ปิดโหมดได้ทุกหน้า (หรือกด Alt+Shift+T บนคีย์บอร์ด)</p>';
    anchor.insertAdjacentElement('afterend', box);

    $('#teOn').checked = on;
    $('#teAct').value = cfg.activation;
    $('#teDwell').value = String(cfg.dwellMs);
    $('#teVib').checked = !!cfg.vibrate;
    $('#teDesk').checked = !!cfg.desktop;
    $('#teOn').addEventListener('change', function (e) { setOn(e.target.checked); });
    $('#teAct').addEventListener('change', function (e) { cfg.activation = e.target.value; save(); });
    $('#teDwell').addEventListener('change', function (e) { cfg.dwellMs = Number(e.target.value) || 1200; save(); });
    $('#teVib').addEventListener('change', function (e) { cfg.vibrate = e.target.checked; save(); });
    $('#teDesk').addEventListener('change', function (e) { cfg.desktop = e.target.checked; save(); });
  }

  /* --------------------------------------------------------------------- เริ่มทำงาน */
  function init() {
    injectUI();
    buildSettings();
    document.addEventListener('keydown', function (e) {
      if (e.altKey && e.shiftKey && (e.key === 'T' || e.key === 't')) { e.preventDefault(); toggle(); }
    });
    // เปิดค้างไว้จากครั้งก่อน: เปิดเงียบ ๆ (เบราว์เซอร์ไม่อนุญาตให้พูดก่อนผู้ใช้แตะ)
    setOn(cfg.on, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  /* ------------------------------------------------------------------- API สาธารณะ */
  window.LFATouchExplore = {
    enable: function () { setOn(true); },
    disable: function () { setOn(false); },
    toggle: toggle,
    isOn: function () { return on; },
    /** 'double' | 'dwell' | 'lift' | 'double+dwell' */
    setActivation: function (m) { if (/^(double|dwell|lift|double\+dwell)$/.test(m)) { cfg.activation = m; save(); } },
    setDwellMs: function (ms) { cfg.dwellMs = Math.max(500, Number(ms) || 1200); save(); },
    setVibrate: function (v) { cfg.vibrate = !!v; save(); },
    setDesktopTest: function (v) { cfg.desktop = !!v; save(); },
    getConfig: function () { return Object.assign({}, cfg); },
    getSelected: function () { return S.selected && S.selected.el; },
    /** กดปุ่มที่เลือกอยู่ (สำหรับเรียกจากโค้ดอื่น/ทดสอบ) */
    activateSelected: function () { activate(S.selected); }
  };
})();
