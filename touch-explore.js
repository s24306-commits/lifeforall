/* ==========================================================================
   LIFE FOR ALL — touch-explore.js  (v5)
   โหมด "ลากนิ้วเพื่ออ่าน" (Touch-to-Read / Explore by Touch)

   วิธีใช้เมื่อเปิดโหมด
   • แตะหรือลากนิ้วเดียว → อ่านชื่อปุ่ม/หัวข้อ/ช่องกรอกใต้นิ้ว + กรอบไฮไลต์ + สั่นเบา ๆ (ยังไม่กด)
   • ลากนิ้วเดียวขึ้น-ลง → กรอบเหลืองตามนิ้ว อ่านบล็อกที่อยู่ใต้นิ้ว ถ้านิ้วเข้าใกล้ขอบบน/ล่างของจอ หน้าจอจะเลื่อนตามนุ่ม ๆ
     ลากลง = ไปข้างหน้า, ลากขึ้น = ย้อนกลับ หน้าจอเลื่อนตามไปพร้อมกันแบบนุ่ม ๆ สัดส่วนตามนิ้ว (ไม่กระโดด/ไม่สวนทาง)
     ปิดได้ใน ตั้งค่า (smoothScrub)
   • ลากสองนิ้ว → เลื่อนหน้าจอ (หยุดอ่านเสียงชั่วคราวจนกว่าจะยกนิ้ว)
   • แตะสองครั้งที่ใดก็ได้ → กดปุ่มที่เพิ่งอ่านล่าสุด (หรือเลือก "แช่นิ้ว"/"ยกนิ้วเพื่อกด" ในตั้งค่า)

   ค่าหลักของแอป
   • สถานะเปิด/ปิดเก็บใน localStorage['lifeforall_touch_explore_enabled'] ('true' | 'false')
   • ถ้า body มีคลาส ui-mode-blind (โหมดตาบอดของแอป) → เปิดอัตโนมัติ + พูดแจ้ง (ไม่เขียนทับค่าที่ผู้ใช้ตั้งไว้)
     ออกจากโหมดตาบอด → กลับไปใช้ค่าที่ผู้ใช้เคยตั้ง

   การเชื่อมกับระบบเสียงเดิม
   • ใช้ window.LFA_ButtonVoice (buttonvoice.js) → ภาษา/การแปล/เสียงที่ผู้ใช้เลือกไว้ใช้ตามเดิม
     และตัดเสียงเก่าก่อนอ่านปุ่มใหม่ทุกครั้ง (เสียงไม่ซ้อนกัน)
   • ถ้าไม่มี buttonvoice.js จะใช้ window.LFA_TTS แล้วค่อย fallback เป็น speechSynthesis (th-TH)

   ปรับแต่งจากโค้ดภายนอก
     window.LFA_TouchExplore.config({ dwellMs: 1500, anywhere: false })
     <div data-touch-read data-speak="ข้อความที่ต้องการให้อ่าน">…</div>   // ทำให้ div ใดก็ได้อ่านได้
   ========================================================================== */
(function () {
  'use strict';
  if (window.LFA_TouchExplore) return;

  /* ---------------------------------------------------------------- ค่าตั้ง */
  const KEY = 'lfa_touchexplore';
  const DEFAULTS = {
    activation: 'double', // 'double' แตะสองครั้ง | 'dwell' แช่นิ้วแล้วกดเลย | 'lift' แช่นิ้วแล้วยกนิ้วเพื่อกด
    vibrate: true,        // สั่นเบา ๆ เมื่อนิ้วโดนปุ่มใหม่
    desktopTest: false,   // โหมดทดสอบบนคอมพิวเตอร์: เมาส์ชี้เพื่ออ่าน / ดับเบิลคลิกเพื่อกด
    dwellMs: 1200,        // เวลาแช่นิ้ว (โหมด dwell / lift)
    doubleTapMs: 350,     // ระยะห่างสูงสุดระหว่างการแตะ 2 ครั้ง
    tapMaxMs: 350,        // แตะนานเกินนี้ไม่นับเป็น "แตะ"
    moveSlop: 12,         // นิ้วขยับเกินกี่พิกเซลถึงนับเป็น "ลาก"
    scrollSlop: 15,       // ลากแนวตั้งเกินกี่พิกเซลถึงนับว่ากำลังเลื่อนหน้า (เบราว์เซอร์เลื่อนเอง)
    scrollIntentMs: 120,  // ระหว่างเลื่อน ให้รอให้นิ้วอยู่บนปุ่มนานขึ้นอีกนิดก่อนอ่าน กันเสียงรัว
    intentMs: 70,         // ตอนลากเร็ว ๆ ให้รอให้นิ้วหยุดบนปุ่มนี้ก่อนอ่าน (กันอ่านรัวทุกปุ่มที่ผ่าน)
    anywhere: true,       // แตะสองครั้งที่ใดก็ได้ (false = ต้องแตะที่ปุ่มเดิมหรือที่ว่างเท่านั้น)
    respectMic: true,     // ไม่พูดตอนไมค์เปิดอยู่ (กันเสียงย้อนเข้าไมค์/เรียก SOS ผิด)
    smoothScrub: true,    // ลากนิ้วเดียวขึ้น-ลง = เลื่อนตัวอ่านทีละบล็อก + หน้าจอเลื่อนตามนุ่ม ๆ (false = ให้เบราว์เซอร์เลื่อนเอง)
    scrubGain: 1,         // หน้าจอเลื่อนกี่เท่าของระยะที่นิ้วลาก (1 = เท่ากัน, มากกว่า 1 = เลื่อนไวขึ้น)
    scrubMinGapPx: 20,    // ระยะนิ้วขั้นต่ำที่ใช้ผ่านหนึ่งบล็อก (กันข้ามบล็อกตอนลากเร็ว)
    scrubMaxSpanPx: 160,  // ระยะนิ้วสูงสุดที่ใช้กับบล็อกยาว ๆ (กันต้องลากนานเกินไป)
    scrubSmoothMs: 110,   // ความหน่วงนุ่มของการเลื่อนหน้า (มาก = นุ่มแต่ตามช้า, น้อย = ตามไว)
    scrubAnchor: 0.35,    // ค่อย ๆ ปรับให้บล็อกที่อ่านอยู่มาอยู่ตำแหน่งนี้ของจอ (0 = บนสุด, 1 = ล่างสุด)
    scrubEdge: 0.22,      // โซนขอบบน/ล่างของจอ (สัดส่วนความสูง) ที่นิ้วเข้าไปแล้วหน้าจอจะเลื่อนตาม
    scrubMaxSpeed: 520,   // ความเร็วเลื่อนหน้าสูงสุด (พิกเซล/วินาที) เมื่อนิ้วอยู่ชิดขอบจอ
    scrubReadMs: 150      // ลากเร็ว ๆ ให้รอให้ตัวอ่านหยุดก่อนค่อยพูด (กันเสียงรัว) กรอบไฮไลต์ยังเลื่อนทันที
  };
  let prefs = Object.assign({}, DEFAULTS);
  try { prefs = Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ใช้ค่าเริ่มต้น */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ } };

  /* ค่าเปิด/ปิดหลักของแอป (ค่าที่ "ผู้ใช้ตั้งเอง" เท่านั้น — การเปิดอัตโนมัติจากโหมดตาบอดไม่เขียนทับค่านี้) */
  const EN_KEY = 'lifeforall_touch_explore_enabled';
  const lsGet = () => { try { return localStorage.getItem(EN_KEY); } catch (e) { return null; } };
  const lsSet = (v) => { try { localStorage.setItem(EN_KEY, String(!!v)); } catch (e) { /* ignore */ } };
  if (prefs.on !== undefined) { // ย้ายค่าจากเวอร์ชัน 1 (เคยเก็บ on ไว้ในคีย์ lfa_touchexplore)
    if (prefs.on === true && lsGet() === null) lsSet(true);
    delete prefs.on; save();
  }
  const userWants = () => lsGet() === 'true';

  const $ = (s, r) => (r || document).querySelector(s);
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').replace(/\s*\*$/, '').trim();

  /* ---------------------------------------------------------------- CSS (ไฮไลต์ + ปุ่มลอย) */
  const CSS = `
.lfa-te-fab{position:fixed;left:14px;bottom:calc(var(--bottomnav-h,0px) + 14px);z-index:1036;width:56px;height:56px;
  border-radius:50%;border:3px solid #fff;background:#5b21b6;color:#fff;font-size:1.5rem;line-height:1;padding:0;
  display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(0,0,0,.35)}
.lfa-te-fab[aria-pressed="true"]{background:#047857}
.lfa-te-fab:focus-visible{outline:4px solid #ffd400;outline-offset:3px}
[data-contrast="high"] .lfa-te-fab{background:#000;color:#ffd400;border-color:#ffd400}
[data-contrast="high"] .lfa-te-fab[aria-pressed="true"]{background:#ffd400;color:#000;border-color:#000}

/* เฉพาะตอนเปิดโหมด: ไม่ใช้ touch-action:none จึงเลื่อนหน้า (pan) และซูมสองนิ้ว (pinch) ได้ตามปกติ
   manipulation = ตัดการซูมด้วยการแตะสองครั้ง เพื่อให้ "แตะสองครั้งเพื่อกด" ไม่ถูกเบราว์เซอร์แย่งไปซูม */
html.lfa-te-on,html.lfa-te-on *{touch-action:manipulation}
html.lfa-te-on,html.lfa-te-on body{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
html.lfa-te-on *{-webkit-tap-highlight-color:transparent}
html.lfa-te-on input,html.lfa-te-on textarea{-webkit-user-select:text;user-select:text}

/* กรอบไฮไลต์รอบ Element ที่นิ้วอยู่ (วางทับ ไม่แตะต้อง Element เดิม) */
#lfaTeRing{position:fixed;z-index:2147483000;pointer-events:none;box-sizing:border-box;opacity:0;
  border:4px solid #ffd400;border-radius:14px;outline:3px solid #111;
  background:rgba(255,212,0,.14);box-shadow:0 0 0 6px rgba(255,212,0,.35),0 0 18px rgba(0,0,0,.45);
  transition:opacity .12s,left .08s,top .08s,width .08s,height .08s}
#lfaTeRing.on{opacity:1}
#lfaTeRing.scrub{transition:opacity .12s}
#lfaTeRing.glide{transition:opacity .12s,left .12s ease-out,top .12s ease-out,width .12s ease-out,height .12s ease-out,border-radius .12s}
#lfaTeRing.free{border-radius:50%}
#lfaTeRing.press{background:rgba(4,120,87,.38);border-color:#7CFC00}
@media (prefers-reduced-motion:reduce){#lfaTeRing{transition:none}}
@media (forced-colors:active){#lfaTeRing{border-color:Highlight;outline-color:CanvasText;background:transparent}}
`;
  function injectCss() {
    if ($('#lfaTeStyle')) return;
    const st = document.createElement('style');
    st.id = 'lfaTeStyle';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------------------------------------------------------------- เสียง / สั่น */
  const bv = () => window.LFA_ButtonVoice;
  const hasSynth = 'speechSynthesis' in window;

  function micBusy() {
    const b = bv();
    return !!(prefs.respectMic && b && b.micBusy && b.micBusy());
  }
  /** หยุดเสียงเดิมทันที (ผ่าน buttonvoice → LFA_TTS → speechSynthesis) */
  function stopSpeech() {
    const b = bv();
    if (b && b.cancel) { b.cancel(); return; }
    if (window.LFA_TTS && window.LFA_TTS.stop) { try { window.LFA_TTS.stop(); } catch (e) { /* ignore */ } return; }
    if (hasSynth) speechSynthesis.cancel();
  }
  /** พูดข้อความตรง ๆ (ไม่แปล) ด้วยระบบเสียงของแอป; ไม่มีก็ใช้ th-TH ของเครื่อง */
  function speakRaw(text) {
    if (!text || micBusy()) return;
    if (window.LFA_TTS && window.LFA_TTS.speak) {
      try { window.LFA_TTS.speak(text, { interrupt: true, fromButton: true }); return; } catch (e) { /* ใช้ทางสำรอง */ }
    }
    if (!hasSynth) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'th-TH';
    setTimeout(() => { try { speechSynthesis.resume(); } catch (e) { /* ignore */ } speechSynthesis.speak(u); }, 80);
  }
  function speakLabel(el, label, extra) {
    if (micBusy()) return;
    const b = bv();
    if (b && b.speakLabel) b.speakLabel(el, label, extra);
    else speakRaw(extra ? label + ', ' + extra : label);
  }
  /* iPhone (Safari) ไม่มี navigator.vibrate → ใช้เทคนิคสวิตช์ <input type=checkbox switch> (iOS 17.4+)
     การสลับสวิตช์ด้วยโค้ดจะทำให้เครื่องสั่น "แตะเบา ๆ" 1 ที (ปรับความแรง/ความยาวไม่ได้) */
  let iosSw = null, iosLast = 0;
  function iosTick() {
    try {
      if (!iosSw) {
        const lab = document.createElement('label');
        lab.setAttribute('aria-hidden', 'true');
        lab.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;overflow:hidden;pointer-events:none;z-index:-1';
        const inp = document.createElement('input');
        inp.type = 'checkbox'; inp.setAttribute('switch', ''); inp.tabIndex = -1;
        lab.appendChild(inp); document.body.appendChild(lab);
        iosSw = lab;
      }
      iosSw.click();
    } catch (e) { /* ไม่รองรับ */ }
  }
  function buzz(pattern) {
    if (!prefs.vibrate) return;
    if (navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* ไม่รองรับ */ } return; }
    const now = Date.now();
    if (now - iosLast < 45) return; // กันสั่นรัวจนเป็นเสียงตึ่ง ๆ
    iosLast = now;
    const n = Array.isArray(pattern) ? Math.ceil(pattern.filter((_, i) => i % 2 === 0).length) : 1;
    iosTick();
    for (let i = 1; i < n; i++) setTimeout(iosTick, i * 90); // รูปแบบสั่นหลายครั้ง (เช่น ท้ายหน้า) = แตะหลายที
  }
  let ac = null;
  function tone(freq, ms) { // เสียงบี๊บสั้น ๆ (ใช้บอกขอบจอ / พร้อมกด)
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ac) ac = new AC();
      if (ac.state === 'suspended') ac.resume();
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + ms / 1000 + 0.02);
    } catch (e) { /* ไม่มีเสียงก็ทำงานต่อได้ */ }
  }

  /* ---------------------------------------------------------------- หา Element ที่อ่านได้ */
  const READ_SEL = 'button, a[href], a[role], [role="button"], [role="link"], [role="tab"], [role="menuitem"], ' +
    '[role="switch"], [role="checkbox"], [role="radio"], input:not([type="hidden"]), select, textarea, summary, ' +
    'h1, h2, h3, h4, h5, h6, [data-touch-read], [data-view], [data-tab], img[alt]';
  const INTERACTIVE = 'button, a[href], a[role], [role="button"], [role="link"], [role="tab"], [role="menuitem"], ' +
    '[role="switch"], [role="checkbox"], [role="radio"], input:not([type="hidden"]), select, textarea, summary, ' +
    '[data-touch-read], [data-view], [data-tab]';
  const TITLE_SEL = '.menu-title, .mc-title, .li-title'; // ชื่อหลักของการ์ดเมนู (ตรงกับ buttonvoice.js)

  function isHidden(el) {
    if (el.closest('[aria-hidden="true"], [inert], [hidden]')) return true;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return true;
    const r = el.getBoundingClientRect();
    return !r.width && !r.height;
  }
  const textOf = (n) => clean(n.innerText || n.textContent);

  /** ลำดับ: data-speak/aria-label → ข้อความในปุ่ม → alt/placeholder */
  function labelOf(el) {
    const ds = el.dataset || {};
    let t = clean(ds.speak) || clean(el.getAttribute('aria-label')) || clean(ds.voiceLabel);
    if (t) return t;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      t = clean(by.split(/\s+/).map((id) => { const n = document.getElementById(id); return n ? n.textContent : ''; }).join(' '));
      if (t) return t;
    }
    const tag = el.tagName;
    if (tag === 'IMG') return clean(el.getAttribute('alt'));
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      if (tag === 'INPUT' && /^(button|submit|reset)$/.test(el.type) && el.value) return clean(el.value);
      if (el.labels && el.labels.length) { t = clean(el.labels[0].textContent); if (t) return t; }
      return clean(el.getAttribute('placeholder')) || clean(el.getAttribute('title'));
    }
    const title = el.querySelector && el.querySelector(TITLE_SEL);
    if (title && textOf(title)) return textOf(title);
    t = textOf(el);
    if (t) return t.length > 160 ? t.slice(0, 160) : t;
    const img = el.querySelector && el.querySelector('img[alt]:not([alt=""])');
    if (img) return clean(img.getAttribute('alt'));
    const svgTitle = el.querySelector && el.querySelector('svg title');
    if (svgTitle && clean(svgTitle.textContent)) return clean(svgTitle.textContent);
    return clean(el.getAttribute('title'));
  }

  /** รายละเอียดเสริม (บทบาท/สถานะ/ค่า) — สถานะเปิด/ปิดของสวิตช์ buttonvoice.js พูดให้อยู่แล้ว จึงไม่ซ้ำ */
  function extraOf(el) {
    const p = [], tag = el.tagName, type = (el.type || '').toLowerCase();
    if (/^H[1-6]$/.test(tag)) p.push('หัวข้อ');
    if (tag === 'INPUT') {
      if (/^(text|search|email|tel|url|number|password|date|time)$/.test(type) || !type) {
        p.push('ช่องกรอกข้อความ');
        if (type !== 'password') p.push(el.value ? 'ค่า ' + clean(el.value).slice(0, 60) : 'ว่าง');
      } else if (type === 'radio') p.push(el.checked ? 'เลือกอยู่' : 'ไม่ได้เลือก');
    } else if (tag === 'TEXTAREA') {
      p.push('ช่องกรอกข้อความหลายบรรทัด');
      p.push(el.value ? 'ค่า ' + clean(el.value).slice(0, 60) : 'ว่าง');
    } else if (tag === 'SELECT') {
      const o = el.selectedOptions && el.selectedOptions[0];
      p.push('รายการให้เลือก' + (o ? ' ตอนนี้ ' + clean(o.textContent) : ''));
    }
    if (el.getAttribute('aria-selected') === 'true') p.push('เลือกอยู่');
    const ex = el.getAttribute('aria-expanded');
    if (ex === 'true') p.push('ขยายอยู่'); else if (ex === 'false') p.push('ย่ออยู่');
    if (el.getAttribute('aria-current') === 'page') p.push('หน้าปัจจุบัน');
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') p.push('ใช้งานไม่ได้');
    return p.join(', ');
  }

  /** จาก Element ใต้นิ้ว → Element ที่ควรอ่าน (ปุ่ม/ลิงก์ที่ครอบอยู่ได้ก่อนข้อความข้างใน) */
  function pick(hitEl) {
    if (!hitEl || hitEl === document.documentElement || hitEl === document.body) return null;
    if (hitEl.closest('#lfaTeRing')) return null;
    let start = hitEl;
    const lab = hitEl.closest('label');
    if (lab && lab.control) start = lab.control; // แตะข้อความของสวิตช์/เช็กบ็อกซ์ = แตะตัวควบคุม
    let first = null, inter = null;
    for (let n = start; n && n !== document.body; n = n.parentElement) {
      if (!n.matches(READ_SEL)) continue;
      if (!first) first = n;
      if (n.matches(INTERACTIVE)) { inter = n; break; }
    }
    const list = inter && inter !== first ? [inter, first] : [first];
    for (const el of list) if (el && !isHidden(el) && labelOf(el)) return el;
    return null; // ไม่มีข้อความ/ถูกซ่อน → ข้าม
  }

  /* ---------------------------------------------------------------- กรอบไฮไลต์ */
  let ring = null, ringTimer = 0, ringRaf = 0;
  function ensureRing() {
    if (ring) return ring;
    ring = document.createElement('div');
    ring.id = 'lfaTeRing';
    ring.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ring);
    return ring;
  }
  function placeRing(el) {
    const useRange = lastSpokenRange && el === lastSpokenElement && lastSpokenRange.startContainer.isConnected;
    const r = (useRange ? lastSpokenRange : el).getBoundingClientRect(), pad = 4;
    ensureRing();
    ring.style.left = (r.left - pad) + 'px';
    ring.style.top = (r.top - pad) + 'px';
    ring.style.width = (r.width + pad * 2) + 'px';
    ring.style.height = (r.height + pad * 2) + 'px';
    ring.classList.add('on');
  }
  function showRing(el) { clearTimeout(ringTimer); ensureRing().classList.remove('press'); placeRing(el); }
  function hideRing() { if (ring) ring.classList.remove('on', 'press'); }
  function ringLater() { clearTimeout(ringTimer); ringTimer = setTimeout(hideRing, 3000); } // เก็บกรอบไว้ให้เห็นว่าจะกดอะไร
  function flashPress() { if (ring) { ring.classList.add('press'); setTimeout(() => ring && ring.classList.remove('press'), 300); } }
  function followScroll() { // หน้าเลื่อน/ปรับขนาด → ให้กรอบตามปุ่ม
    if (ringRaf || !ring || !ring.classList.contains('on')) return;
    if (scrubS && scrubS.active && scrubS.cur < 0) return; // กรอบกำลังลอยตามนิ้ว
    ringRaf = requestAnimationFrame(() => {
      ringRaf = 0;
      if (lastSpokenElement && lastSpokenElement.isConnected && !isHidden(lastSpokenElement)) placeRing(lastSpokenElement); else hideRing();
    });
  }

  /* ---------------------------------------------------------------- สถานะ */
  let active = false;
  let cur = null;                  // Element ที่นิ้วอยู่ตอนนี้ (null = ที่ว่าง/นอกจอ)
  let lastSpokenElement = null;    // Element ที่อ่านล่าสุด (เป้าหมายของการกด)
  let lastSpokenRange = null;      // ช่วงข้อความ (กรณีบล็อกข้อความล้วน) ใช้วางกรอบไฮไลต์
  let g = null;                    // รอบการสัมผัสปัจจุบัน
  let pending = 0, dwellTimer = 0, armedEl = null;
  let lastTap = 0;
  let recentTouchAt = 0, synthetic = false, edgeOut = false;
  let rafPt = null, rafId = 0;

  function setCur(el) {
    cur = el;
    clearTimeout(pending); pending = 0;
    clearTimeout(dwellTimer); armedEl = null;
    if (el && g && !g.multi && !g.scrolling && (prefs.activation === 'dwell' || prefs.activation === 'lift')) {
      dwellTimer = setTimeout(() => dwellFire(el), prefs.dwellMs);
    }
  }
  /** อ่าน Element นี้ทันที: ตัดเสียงเก่า → ไฮไลต์ → สั่น → พูด */
  function readNow(el) {
    stopSpeech();
    lastSpokenElement = el; lastSpokenRange = null;
    showRing(el);
    buzz(60);
    speakLabel(el, labelOf(el), extraOf(el));
  }
  function flushPending() {
    if (!pending) return;
    clearTimeout(pending); pending = 0;
    if (cur) readNow(cur);
  }
  /** ประมวลผลตำแหน่งนิ้ว */
  function point(x, y, immediate) {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) { // ลากออกนอกขอบจอ
      if (!edgeOut) { edgeOut = true; tone(220, 80); buzz(40); }
      if (cur) setCur(null);
      return;
    }
    edgeOut = false;
    const el = pick(document.elementFromPoint(x, y));
    if (el === cur) return;           // ยังอยู่ในปุ่มเดิม → ไม่อ่านซ้ำ
    setCur(el);                       // el = null เมื่อเข้าที่ว่าง → กลับเข้าปุ่มเดิมจะอ่านใหม่
    if (!el) return;
    if (immediate) readNow(el);
    else pending = setTimeout(() => { pending = 0; if (cur === el) readNow(el); }, g && g.scrolling ? prefs.scrollIntentMs : prefs.intentMs);
  }
  function queuePoint(x, y) { // จำกัดให้ประมวลผลไม่เกิน 1 ครั้งต่อเฟรม
    rafPt = { x, y };
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      const p = rafPt; rafPt = null;
      if (p && g && !g.multi) point(p.x, p.y, false);
    });
  }

  /* ---------------------------------------------------------------- กดปุ่ม (Activation) */
  function activate(el) {
    if (!el || !el.isConnected || isHidden(el)) {
      lastSpokenElement = null;
      hideRing();
      speakRaw('ยังไม่ได้เลือกปุ่ม ลากนิ้วเพื่อฟังชื่อปุ่มก่อน แล้วแตะสองครั้งเพื่อกด');
      return;
    }
    if (!el.matches(INTERACTIVE) && !el.closest(INTERACTIVE)) { // บล็อกข้อความธรรมดา ไม่ใช่ปุ่ม
      speakRaw('ตรงนี้เป็นข้อความ ไม่ใช่ปุ่ม');
      return;
    }
    buzz([70, 30, 70]);
    flashPress();
    const b = bv();
    if (b && b.press) b.press(el, { delay: 60 }); // เสียงคลิก + "กดปุ่ม …" แบบเดียวกับการกดปกติ (ปุ่มที่ตั้ง data-voice-skip จะข้ามเอง)
    synthetic = true; // ให้ตัวบล็อก click ปล่อยผ่านคลิกที่เราสั่งเอง
    try {
      const tag = el.tagName, type = (el.type || '').toLowerCase();
      if (tag === 'SELECT') { el.focus(); try { if (el.showPicker) el.showPicker(); } catch (e) { /* ignore */ } }
      else if (tag === 'TEXTAREA' || (tag === 'INPUT' && /^(text|search|email|tel|url|number|password|date|time|)$/.test(type))) el.focus();
      else el.click();
    } finally { synthetic = false; }
  }
  function dwellFire(el) {
    dwellTimer = 0;
    if (!g || g.multi || g.scrolling || cur !== el) return;
    if (prefs.activation === 'dwell') { g.done = true; activate(el); }
    else if (prefs.activation === 'lift') { armedEl = el; buzz([60, 40, 60]); tone(880, 90); } // รู้สึกสั่น/ได้ยินเสียง = พร้อมกด ยกนิ้วเพื่อกด
  }

  /* ---------------------------------------------------------------- ลากนิ้วขึ้น-ลง = เลื่อนตัวอ่านต่อเนื่องตามนิ้ว
     ทำไม: ถ้าให้เบราว์เซอร์เลื่อนหน้าเอง เนื้อหาจะไหลสวนกับนิ้วและตัวอ่านเด้งมั่ว
     ที่ทำ: ลากลง = ไปข้างหน้า ลากขึ้น = ย้อนกลับ (ทางเดียวเสมอ) หน้าจอเลื่อนตามไปพร้อมกันแบบนุ่ม ๆ */
  const SKIP_TAG = /^(script|style|noscript|template|svg|canvas|video|audio|iframe|option|optgroup|datalist)$/i;
  const HEAD_RE = /^H[1-6]$/;
  const INLINEISH = /^(inline|inline-block|contents|ruby|ruby-text)$/;
  const ATOMIC_DESC = INTERACTIVE + ', h1, h2, h3, h4, h5, h6, img[alt]';

  const rectOf = (c) => (c.range && c.range.startContainer.isConnected ? c.range : c.el).getBoundingClientRect();

  function isOff(el, cs) {
    return SKIP_TAG.test(el.tagName) || el.hidden || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('inert') ||
      el.id === 'lfaTeRing' || el.id === 'lfaTeToggle' || cs.display === 'none' || cs.visibility === 'hidden';
  }
  function hasBlockChild(el) {
    for (const c of el.children) { const d = getComputedStyle(c).display; if (!INLINEISH.test(d) && d !== 'none') return true; }
    return false;
  }
  /** หน่วยที่อ่านทั้งก้อน: ปุ่ม/ลิงก์/ช่องกรอก/หัวข้อ/รูปที่มี alt (ไม่ลงไปอ่านข้างใน) */
  function atomicOf(el, cs) {
    if (HEAD_RE.test(el.tagName)) return true;
    if (el.tagName === 'IMG') return !!clean(el.getAttribute('alt'));
    if (!el.matches(INTERACTIVE)) return false;
    return cs.display !== 'inline' || hasBlockChild(el);
  }
  /** เก็บบล็อกตามลำดับบนหน้าจอ: ตัวอย่าง "ราคา <b>50</b> บาท" จะเป็นบล็อกเดียว ไม่แตกเป็นชิ้น ๆ */
  function collect(el, out) {
    const cs = getComputedStyle(el);
    if (isOff(el, cs)) return;
    if (atomicOf(el, cs)) { if (labelOf(el)) out.push({ el }); return; }
    let run = null;
    const flush = () => {
      if (!run) return;
      const tx = clean(run.range.toString());
      if (tx) {
        if (run.inter.length === 1 && clean(run.inter[0].textContent) === tx) out.push({ el: run.inter[0] }); // ลิงก์เดี่ยว ๆ ในบรรทัด → กดได้
        else out.push({ el, range: run.range, text: tx });
      }
      run = null;
    };
    const extend = (n) => {
      if (!run) { run = { range: document.createRange(), inter: [] }; run.range.setStartBefore(n); }
      run.range.setEndAfter(n);
    };
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { if (/\S/.test(n.nodeValue)) extend(n); else if (run) run.range.setEndAfter(n); continue; }
      if (n.nodeType !== 1) continue;
      const ccs = getComputedStyle(n);
      if (isOff(n, ccs)) continue;
      if (n.tagName === 'LABEL' && n.control) continue; // ช่องกรอกอ่านชื่อของตัวเองอยู่แล้ว
      if (n.tagName === 'BR') { if (run) run.range.setEndAfter(n); continue; }
      if (atomicOf(n, ccs)) { flush(); collect(n, out); continue; }
      if (INLINEISH.test(ccs.display) && !n.querySelector(ATOMIC_DESC)) {
        extend(n);
        if (n.matches(INTERACTIVE)) run.inter.push(n);
        continue;
      }
      flush(); collect(n, out);
    }
    flush();
  }
  function scrubRoot() { // มีหน้าต่างซ้อนอยู่ (เช่น popup) → อ่านเฉพาะในนั้น
    const ls = document.querySelectorAll('.swal2-container, .modal.show, dialog[open], [role="dialog"]');
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i], cs = getComputedStyle(l);
      if (!l.hidden && cs.display !== 'none' && cs.visibility !== 'hidden') return l;
    }
    return document.body;
  }
  function buildBlocks() {
    const out = [];
    try { collect(scrubRoot(), out); } catch (e) { return []; }
    return out.filter((c) => { const r = rectOf(c); return r.width > 0 || r.height > 0; });
  }

  /* ---------- เลื่อนตัวอ่านต่อเนื่องตามนิ้ว ----------
     หลักคิด: นิ้วที่ลากให้ระยะ "v" (เคอร์เซอร์การอ่าน) → v ไล่ผ่านบล็อกทีละบล็อกตามลำดับ
     ตำแหน่งจริงบนหน้า (ref) = ค่าระหว่างบล็อกปัจจุบันกับบล็อกถัดไปตามสัดส่วนของ v → หน้าจอเลื่อนต่อเนื่องไปกับนิ้ว
     เริ่มต้นไม่กระโดด (จุดยึดเริ่มที่ตำแหน่งปัจจุบันของบล็อก แล้วค่อย ๆ ไหลไปที่ scrubAnchor) */
  let scrubS = null, scrubRaf = 0;
  const docBox = () => document.scrollingElement || document.documentElement;
  const getTop = (box) => (box === docBox() ? window.scrollY : box.scrollTop);
  const setTop = (box, v) => { try { box.scrollTo({ top: v, left: box === docBox() ? window.scrollX : box.scrollLeft, behavior: 'instant' }); } catch (e) { box.scrollTop = v; } };
  const reduceMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  function refreshRing() { if (lastSpokenElement && lastSpokenElement.isConnected && !isHidden(lastSpokenElement)) placeRing(lastSpokenElement); }

  /** กล่องที่เลื่อนได้ของ Element นี้ + อยู่ในชั้นที่ติดจอ (fixed) เหนือกล่องนั้นไหม (แถบเมนู/หัวเว็บ เลื่อนตามไม่ได้) */
  function layerOf(n, memo) {
    if (!n || n === document.body || n === document.documentElement) return { box: docBox(), fixed: false };
    let m = memo.get(n);
    if (m) return m;
    const cs = getComputedStyle(n);
    if (/(auto|scroll|overlay)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 2) m = { box: n, fixed: false };
    else { const up = layerOf(n.parentElement, memo); m = { box: up.box, fixed: up.fixed || cs.position === 'fixed' }; }
    memo.set(n, m);
    return m;
  }
  function speakBlock(c) {
    stopSpeech();
    if (c.range) {
      const tx = c.text.length > 600 ? c.text.slice(0, 600) : c.text;
      // buttonvoice.js ตัดข้อความเหลือ 80 ตัวอักษรก่อนแปล → ย่อหน้ายาวใช้เสียงอ่านตรง ๆ จะได้ไม่ขาดท่อน
      if (tx.length > 80) speakRaw(tx); else speakLabel(c.el, tx, '');
    } else speakLabel(c.el, labelOf(c.el), extraOf(c.el));
  }
  function scrubShow(c) { // ย้ายกรอบไฮไลต์ไปที่บล็อกนี้ (ไม่พูด)
    lastSpokenElement = c.el; lastSpokenRange = c.range || null;
    showRing(c.el);
  }
  function scrubChange(s) { // เคอร์เซอร์ผ่านเข้าบล็อกใหม่: ไฮไลต์ทันที ส่วนเสียงรอให้นิ้วช้าลงก่อน
    const c = s.list[s.idx];
    s.shown = s.idx;
    scrubShow(c);
    buzz(60); // เปลี่ยนบล็อก: สั่นชัด (ปรับเลขนี้ได้ ยิ่งมากยิ่งสั่นนาน)
    clearTimeout(s.t);
    s.t = setTimeout(() => { s.t = 0; speakBlock(c); }, s.vel > 1.4 ? prefs.scrubReadMs * 2 : prefs.scrubReadMs);
  }
  /** บล็อกที่นิ้วแตะอยู่จริง (ทั้งแนวตั้งและแนวนอน) — ไม่ได้แตะบล็อกไหนเลย = -1 (กรอบลอยตามนิ้วอิสระ) */
  function scrubPick(s) {
    const st = s.box ? getTop(s.box) : 0, off = s.boxTop - st, pad = 6;
    let best = -1, ba = Infinity;
    for (let i = 0; i < s.list.length; i++) {
      const fx = i >= s.nItems; // บล็อกที่ติดจอ (แถบเมนูล่าง/หัวเว็บ): ตำแหน่งบนจอคงที่ ไม่เลื่อนตามหน้า
      const t = s.docTop[i] + (fx ? 0 : off) - pad, bt = s.docBot[i] + (fx ? 0 : off) + pad;
      if (s.y < t || s.y > bt || s.x < s.docL[i] - pad || s.x > s.docR[i] + pad) continue;
      const area = (bt - t) * (s.docR[i] - s.docL[i] + pad * 2) * (fx ? 0.001 : 1); // ติดจอซ้อนอยู่ด้านบน → ให้สิทธิ์ก่อน
      if (area < ba) { ba = area; best = i; }
    }
    return best;
  }
  let glideT = 0;
  function glideRing() { // ช่วงสั้น ๆ ตอนเปลี่ยน ล็อค/ปล่อย/เปลี่ยนบล็อก ให้กรอบไหลนุ่ม ๆ (ตอนเลื่อนหน้าจะไม่หน่วงตามเนื้อหา)
    if (!ring) return;
    ring.classList.add('glide'); clearTimeout(glideT);
    glideT = setTimeout(() => ring && ring.classList.remove('glide'), 160);
  }
  function placeFree(s) { // นิ้วไม่ได้แตะบล็อกไหน: กรอบวงกลมเล็กลอยตามนิ้วไปทุกทิศทาง
    ensureRing();
    ring.style.left = (s.x - 28) + 'px'; ring.style.top = (s.y - 28) + 'px';
    ring.style.width = '56px'; ring.style.height = '56px';
    ring.classList.add('on');
  }
  function scrubFrame(now) {
    scrubRaf = 0;
    const s = scrubS;
    if (!s) return;
    const dt = Math.min(64, Math.max(1, now - s.lastF)); s.lastF = now;
    let moving = false;
    if (s.box) {
      // กรอบเหลืองตามนิ้ว: หน้าจอเลื่อนเฉพาะตอนนิ้วเข้าใกล้ขอบบน/ล่าง ยิ่งใกล้ขอบยิ่งเลื่อนไว (ค่อย ๆ เร่ง/ค่อย ๆ ช้าลง)
      // ขอบของ "พื้นที่ที่มองเห็นเนื้อหาจริง" = ไม่นับแถบที่ติดจอ (เมนูล่าง/หัวเว็บ) → ใกล้แถบล่างแล้วเลื่อนได้เต็มที่ ไม่ค้างอยู่ที่แถบ
      const vt = s.visTop, vb = s.visBot, zone = Math.max(48, (vb - vt) * prefs.scrubEdge), fy = s.y;
      let target = 0;
      if (s.active && scrubPick(s) < s.nItems) { // นิ้วอยู่บนปุ่มของแถบที่ติดจอ → ไม่เลื่อนหน้า (อ่านปุ่มได้ตามปกติ)
        if (fy > vb - zone) target = prefs.scrubMaxSpeed * Math.pow(Math.min(1, (fy - (vb - zone)) / zone), 1.5);
        else if (fy < vt + zone) target = -prefs.scrubMaxSpeed * Math.pow(Math.min(1, (vt + zone - fy) / zone), 1.5);
      }
      s.sv += (target - s.sv) * (reduceMotion() ? 1 : 1 - Math.exp(-dt / 130));
      if (Math.abs(s.sv) > 0.5) {
        const max = Math.max(0, s.box.scrollHeight - s.h), cu = getTop(s.box);
        const nx = Math.max(0, Math.min(max, cu + s.sv * dt / 1000));
        if (nx === cu && target !== 0) { // สุดหน้าแล้ว
          if (!s.edge) { s.edge = true; tone(220, 90); buzz([90, 40, 90]); speakQueued(target > 0 ? 'ท้ายหน้าแล้ว' : 'ต้นหน้าแล้ว'); }
          s.sv = 0;
        } else { if (nx !== cu) {
            setTop(s.box, nx); s.edge = false;
            s.acc += Math.abs(nx - cu); // หน้าจอกำลังเลื่อน: สั่นเบา ๆ เป็นจังหวะทุก ๆ ~50px
            if (s.acc >= 50) { s.acc = 0; buzz(30); }
          }
          moving = true;
        }
      } else s.sv = 0;
    }
    const p = scrubPick(s);
    if (p !== s.cur) { // ล็อคเมื่อนิ้วแตะบล็อก ปล่อยเมื่อนิ้วออกจากบล็อก
      s.cur = p; glideRing();
      if (p >= 0) { s.idx = p; ensureRing().classList.remove('free'); scrubChange(s); }
      else ensureRing().classList.add('free');
    }
    if (s.cur >= 0) refreshRing(); else placeFree(s);
    if (s.active || moving) scrubRaf = requestAnimationFrame(scrubFrame);
    else if (ring) ring.classList.remove('scrub');
  }
  function startScrub(x, y) {
    const all = buildBlocks();
    if (!all.length) return false;
    const memo = new Map();
    const info = all.map((c) => {
      const L = layerOf(c.el.parentElement, memo);
      return { c, box: L.box, fixed: L.fixed || getComputedStyle(c.el).position === 'fixed', r: rectOf(c) };
    });
    const dist = (r) => {
      const gy = g.y0 < r.top ? r.top - g.y0 : g.y0 > r.bottom ? g.y0 - r.bottom : 0;
      const gx = g.x0 < r.left ? r.left - g.x0 : g.x0 > r.right ? g.x0 - r.right : 0;
      return gy * 2 + gx;
    };
    let box = null, items = info, bd = Infinity;
    info.forEach((o) => { if (!o.fixed) { const d = dist(o.r); if (d < bd) { bd = d; box = o.box; } } });
    if (box) items = info.filter((o) => !o.fixed && o.box === box); // เลื่อนเฉพาะเนื้อหาในกล่องเดียวกับที่นิ้วแตะ (ไม่รวมแถบที่ติดจอ)
    if (!items.length) return false;                                  // ทุกอย่างติดจอ (เช่น popup สั้น ๆ) → ไล่อ่านตามลำดับโดยไม่เลื่อนหน้า
    const isDoc = box === docBox();
    const boxTop = box ? (isDoc ? 0 : box.getBoundingClientRect().top) : 0;
    const st = box ? getTop(box) : 0;
    const h = box ? (isDoc ? innerHeight : box.clientHeight) : innerHeight;
    const docTop = items.map((o) => o.r.top - boxTop + st);
    const gap = Math.max(8, prefs.scrubMinGapPx), span = Math.max(gap, prefs.scrubMaxSpanPx);
    const vpos = [0];
    for (let i = 1; i < items.length; i++) vpos[i] = vpos[i - 1] + Math.min(span, Math.max(gap, docTop[i] - docTop[i - 1]));
    let idx = 0; bd = Infinity;
    items.forEach((o, i) => { const d = dist(o.r); if (d < bd) { bd = d; idx = i; } });
    const now = performance.now();
    const docBot = items.map((o) => o.r.bottom - boxTop + st);
    const fxItems = box ? info.filter((o) => o.fixed) : []; // แถบที่ติดจอ: อ่านได้ด้วยการลากนิ้วเหมือนกัน แต่ไม่เลื่อนหน้า
    const docL = items.concat(fxItems).map((o) => o.r.left), docR = items.concat(fxItems).map((o) => o.r.right);
    fxItems.forEach((o) => { docTop.push(o.r.top); docBot.push(o.r.bottom); });
    let visTop = boxTop, visBot = boxTop + h; // ตัดส่วนที่แถบติดจอบังออก
    fxItems.forEach((o) => {
      if (o.r.top > (boxTop + h / 2)) visBot = Math.min(visBot, Math.max(boxTop + h / 2, o.r.top - 4));
      else if (o.r.bottom < (boxTop + h / 2)) visTop = Math.max(visTop, Math.min(boxTop + h / 2, o.r.bottom + 4));
    });
    const s = {
      visTop, visBot, list: items.concat(fxItems).map((o) => o.c), nItems: items.length, docTop, docBot, docL, docR, box, h, boxTop, idx, shown: idx, cur: idx, x, y, vel: 0, sv: 0, acc: 0,
      lastT: now, lastF: now, t: 0, edge: false, active: true
    };
    clearTimeout(pending); pending = 0; clearTimeout(dwellTimer); dwellTimer = 0; armedEl = null;
    cancelAnimationFrame(rafId); rafId = 0;
    cancelAnimationFrame(scrubRaf);
    if (scrubS && scrubS.t) clearTimeout(scrubS.t);
    cur = null;
    scrubS = s; g.scrub = s;
    ensureRing().classList.add('scrub');
    scrubShow(s.list[idx]); // เริ่มโดยไม่พูดซ้ำ (บล็อกที่แตะไว้ถูกอ่านไปแล้ว)
    scrubRaf = requestAnimationFrame(scrubFrame);
    return true;
  }
  function scrubMove(x, y) {
    const s = scrubS;
    if (!s || !s.active) return;
    const dx = x - s.x, dy = y - s.y, d = Math.hypot(dx, dy);
    if (d < 1) return; // กันนิ้วสั่น
    const now = performance.now(), dt = Math.max(1, now - s.lastT);
    s.vel = s.vel * 0.7 + (d / dt) * 0.3; s.lastT = now; s.x = x; s.y = y;
    if (!scrubRaf) scrubRaf = requestAnimationFrame(scrubFrame);
  }
  function stopScrub() { // ปิดโหมด/ถูกขัดจังหวะ: เลิกควบคุมการเลื่อนทั้งหมด คืนให้เบราว์เซอร์
    cancelAnimationFrame(scrubRaf); scrubRaf = 0;
    if (scrubS && scrubS.t) clearTimeout(scrubS.t);
    if (scrubS) scrubS.active = false;
    scrubS = null;
    if (ring) ring.classList.remove('scrub', 'glide', 'free');
  }
  function endScrub(gg) { // ยกนิ้ว: พูดบล็อกที่ค้างอยู่ทันที แล้วปล่อยให้หน้าจอไหลไปหยุดนุ่ม ๆ
    const s = gg.scrub;
    if (!s) return;
    s.active = false;
    if (s.cur < 0 && lastSpokenElement && lastSpokenElement.isConnected) { // ยกนิ้วตอนกรอบลอยอยู่ → กลับไปล็อคบล็อกที่อ่านล่าสุด (เป้าหมายของการกด)
      glideRing(); ring.classList.remove('free'); placeRing(lastSpokenElement);
    }
    if (s.t) { clearTimeout(s.t); s.t = 0; speakBlock(s.list[s.idx]); }
    if (!scrubRaf) scrubRaf = requestAnimationFrame(scrubFrame);
  }

  /* ---------------------------------------------------------------- Touch events
     หลักการ: ไม่เรียก preventDefault ใน touchstart/touchmove เลย → เบราว์เซอร์เลื่อนหน้าให้เองตามปกติ
     (ผูกแบบ passive) เราแค่ "ฟัง" ตำแหน่งนิ้วเพื่ออ่านออกเสียง; preventDefault เฉพาะ touchend
     เพื่อไม่ให้เกิด click หลังแตะ (touchend ไม่กระทบการเลื่อน) */
  function startMulti() { // สองนิ้วขึ้นไป = เลื่อนหน้า: หยุดอ่านชั่วคราวจนกว่าจะยกนิ้วครบ
    if (g && g.scrub) { clearTimeout(g.scrub.t); g.scrub.active = false; }
    clearTimeout(pending); pending = 0; clearTimeout(dwellTimer); dwellTimer = 0; armedEl = null;
    cancelAnimationFrame(rafId); rafId = 0;
    g = { multi: true };
    cur = null; lastTap = 0; edgeOut = false;
    stopSpeech();
  }

  function onTouchStart(e) {
    recentTouchAt = Date.now();
    if (e.touches.length >= 2) { startMulti(); return; }
    if (g && g.multi) return; // ยังอยู่ในท่าสองนิ้ว รอยกนิ้วครบก่อน
    const t = e.touches[0], now = Date.now();
    clearTimeout(ringTimer);
    const nat = !!(e.target && e.target.closest && e.target.closest('textarea, select, input[type="range"], [data-te-native]'));
    g = { x0: t.clientX, y0: t.clientY, t0: now, moved: false, scrolling: false, second: false, done: false, multi: false, native: nat, scrub: null };
    if (prefs.activation === 'double' && lastSpokenElement && now - lastTap < prefs.doubleTapMs) {
      let ok = true;
      if (!prefs.anywhere) { const el = pick(document.elementFromPoint(t.clientX, t.clientY)); ok = !el || el === lastSpokenElement; }
      if (ok) { g.second = true; return; } // แตะครั้งที่ 2: รอดูตอนยกนิ้วว่าเป็นการ "แตะ" จริงไหม
    }
    point(t.clientX, t.clientY, true);
  }
  function onTouchMove(e) {
    recentTouchAt = Date.now();
    if (!g) return;
    if (e.touches.length >= 2) { if (!g.multi) startMulti(); return; }
    if (g.multi) return;
    const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
    // นิ้วเดียว: เราคุมการเลื่อนเอง (เบราว์เซอร์ไม่เลื่อนสวนกับนิ้ว) ส่วนสองนิ้วยังเลื่อนแบบปกติ
    if (!g.native && prefs.smoothScrub && e.cancelable) e.preventDefault();
    if (!g.moved && Math.hypot(dx, dy) > prefs.moveSlop) { g.moved = true; g.second = false; }
    if (g.scrub) { scrubMove(t.clientX, t.clientY); return; }
    if (!g.scrolling && Math.abs(dy) > prefs.scrollSlop && Math.abs(dy) > Math.abs(dx)) { // ลากแนวตั้งต่อเนื่อง
      g.scrolling = true;
      clearTimeout(dwellTimer); dwellTimer = 0; armedEl = null; // ไม่นับเป็นการ "แช่นิ้ว"
      if (!g.native && prefs.smoothScrub && startScrub(t.clientX, t.clientY)) { g.second = false; return; }
    }
    if (g.second) return;
    queuePoint(t.clientX, t.clientY); // ลากแนวนอน/เลื่อนแบบเดิม: อ่านสิ่งที่อยู่ใต้นิ้ว
  }
  function onTouchEnd(e) {
    recentTouchAt = Date.now();
    if (e.cancelable) e.preventDefault(); // ทำให้เบราว์เซอร์ไม่สร้าง click ตามมา (ถ้าเพิ่งเลื่อนหน้า touchend จะ cancel ไม่ได้ และก็ไม่มี click อยู่แล้ว)
    if (!g || e.touches.length > 0) return; // ยังมีนิ้วอื่นอยู่
    const gg = g; g = null;
    clearTimeout(dwellTimer); dwellTimer = 0;
    edgeOut = false;
    if (gg.multi) { cur = null; return; }
    if (gg.scrub) { endScrub(gg); lastTap = 0; cur = null; if (lastSpokenElement) ringLater(); return; }
    const now = Date.now();
    const isTap = !gg.moved && !gg.scrolling && now - gg.t0 < prefs.tapMaxMs;
    if (gg.second) {
      lastTap = 0;
      cur = null;
      if (isTap) activate(lastSpokenElement);
      return;
    }
    flushPending();
    const armed = armedEl; armedEl = null;
    if (armed && armed === cur && prefs.activation === 'lift') { cur = null; activate(armed); return; }
    lastTap = isTap && !gg.done ? now : 0;
    cur = null; // ยกนิ้วแล้วแตะใหม่ = อ่านใหม่
    if (lastSpokenElement) ringLater();
  }
  function onTouchCancel() { // ระบบขัดจังหวะ (แจ้งเตือน/ท่าทางของระบบ) → ล้างสถานะ ไม่กดอะไร
    if (g && g.scrub) { clearTimeout(g.scrub.t); g.scrub.active = false; }
    stopScrub();
    g = null; cur = null; armedEl = null; lastTap = 0; edgeOut = false;
    clearTimeout(pending); pending = 0; clearTimeout(dwellTimer); dwellTimer = 0;
    cancelAnimationFrame(rafId); rafId = 0;
    if (lastSpokenElement) ringLater();
  }

  /* ---------------------------------------------------------------- กันการกดปกติ + อีเวนต์ที่เหลือ */
  /** บล็อก click ที่มาจากการสัมผัสของเรา (ไม่บล็อกคีย์บอร์ด/TalkBack/VoiceOver ที่ส่ง click เองโดยไม่มี touch event) */
  function onClick(e) {
    if (synthetic || e.isTrusted === false) return;
    const fromTouch = Date.now() - recentTouchAt < 900;
    const fromMouseTest = prefs.desktopTest && e.detail > 0;
    if (fromTouch || fromMouseTest) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
  /** pointerdown/up ของนิ้วไม่ให้ถึงโค้ดของปุ่ม (เช่น ปุ่มกดค้าง SOS) ขณะสำรวจ — กันกดโดยไม่ตั้งใจ */
  function onPointer(e) {
    if (e.pointerType === 'touch') e.stopImmediatePropagation();
  }
  function onContextMenu(e) { // กดค้าง/แช่นิ้วนาน ๆ แล้วเมนูของเบราว์เซอร์เด้ง
    if (Date.now() - recentTouchAt < 1500) e.preventDefault();
  }
  /* โหมดทดสอบบนคอมพิวเตอร์ */
  function onMouseMove(e) {
    if (!prefs.desktopTest || Date.now() - recentTouchAt < 900) return;
    rafPt = { x: e.clientX, y: e.clientY };
    if (rafId) return;
    rafId = requestAnimationFrame(() => { rafId = 0; const p = rafPt; rafPt = null; if (p && !g) point(p.x, p.y, false); });
  }
  function onMouseLeave() { if (prefs.desktopTest && cur) setCur(null); }
  function onDblClick(e) {
    if (!prefs.desktopTest) return;
    e.preventDefault();
    activate(lastSpokenElement);
  }
  function onVisibility() { if (document.hidden) { onTouchCancel(); stopSpeech(); } }

  const OPT_P = { capture: true, passive: true };   // touchstart/cancel: passive
  const OPT_T = { capture: true, passive: false };  // touchmove (กันเบราว์เซอร์เลื่อนสวนกับตัวอ่าน) / touchend (กัน click)
  const OPT_C = { capture: true };
  const touchEvents = [['touchstart', onTouchStart, OPT_P], ['touchmove', onTouchMove, OPT_T], ['touchend', onTouchEnd, OPT_T], ['touchcancel', onTouchCancel, OPT_P]];
  const pointerEvents = ['pointerdown', 'pointerup', 'pointercancel'];
  function bind(on) {
    const m = on ? 'addEventListener' : 'removeEventListener';
    // ผูกกับ window (capture) เพื่อให้ทำงานก่อน listener ของ document/ปุ่ม/buttonvoice.js
    // และผูกเฉพาะตอนเปิดโหมด
    touchEvents.forEach((p) => window[m](p[0], p[1], p[2]));
    pointerEvents.forEach((n) => window[m](n, onPointer, OPT_C));
    window[m]('click', onClick, OPT_C);
    window[m]('contextmenu', onContextMenu, OPT_C);
    window[m]('mousemove', onMouseMove, OPT_C);
    window[m]('dblclick', onDblClick, OPT_C);
    document[m]('mouseleave', onMouseLeave, OPT_C);
    document[m]('visibilitychange', onVisibility);
    window[m]('scroll', followScroll, OPT_C);
    window[m]('resize', followScroll);
  }

  /* ---------------------------------------------------------------- ปุ่มเปิด/ปิด + ค่าหลัก + โหมดคนตาบอด */
  let fab = null, optOut = false, lastBlind = false;
  const BLIND_CLASS = 'ui-mode-blind'; // body.ui-mode-blind ถูกตั้งโดย UIX.apply() ใน index.html เมื่อเลือกโหมด "ตาบอด"
  const isBlindMode = () => !!(document.body && document.body.classList.contains(BLIND_CLASS));

  function howText() {
    return prefs.activation === 'dwell'
      ? 'แช่นิ้วบนปุ่มค้างไว้ ' + (prefs.dwellMs / 1000).toString().replace('.', ' จุด ') + ' วินาทีเพื่อกด'
      : prefs.activation === 'lift'
        ? 'แช่นิ้วค้างไว้จนรู้สึกสั่น แล้วยกนิ้วขึ้นเพื่อกด'
        : 'แตะสองครั้งเพื่อกด';
  }
  const onMessage = () => 'เปิดโหมดสัมผัสเพื่ออ่านแล้ว ลากนิ้วบนหน้าจอเพื่อฟังชื่อปุ่ม และ' + howText() + (prefs.smoothScrub ? ' กรอบเหลืองจะตามนิ้วไป ถ้าลากนิ้วไปใกล้ขอบบนหรือขอบล่างของจอ หน้าจอจะเลื่อนตามให้เอง หรือใช้สองนิ้วเลื่อนหน้าจอ' : ' ลากนิ้วขึ้นลงหรือสองนิ้วเพื่อเลื่อนหน้าจอได้ตามปกติ');
  const autoMessage = () => 'เปิดระบบลากนิ้วอ่านออกเสียงอัตโนมัติแล้ว ลากนิ้วเพื่อฟังชื่อปุ่ม และ' + howText();

  /** พูดต่อคิว ไม่ตัดเสียงอื่น (เช่น "เปลี่ยนเป็นโหมด ตาบอด แล้ว" ที่แอปพูดอยู่) */
  function speakQueued(text) {
    if (!text || micBusy()) return;
    if (window.LFA_TTS && window.LFA_TTS.speak) {
      try { window.LFA_TTS.speak(text, { interrupt: false }); return; } catch (e) { /* ใช้ทางสำรอง */ }
    }
    speakRaw(text);
  }

  /** เปิดแอปมาแล้วเบราว์เซอร์มักยังไม่ยอมให้พูด จนกว่าผู้ใช้จะแตะจอครั้งแรก → รอแตะครั้งแรกแล้วค่อยพูดแจ้ง */
  let pendingHello = null;
  function announceWhenAllowed(text) {
    const ua = navigator.userActivation;
    if (!ua || ua.hasBeenActive) { speakQueued(text); return; }
    const first = !pendingHello;
    pendingHello = text;
    if (!first) return;
    const fire = () => {
      ['touchstart', 'pointerdown', 'keydown', 'click'].forEach((n) => window.removeEventListener(n, fire, true));
      const t = pendingHello; pendingHello = null;
      if (t && active) setTimeout(() => speakQueued(t), 150);
    };
    ['touchstart', 'pointerdown', 'keydown', 'click'].forEach((n) => window.addEventListener(n, fire, { capture: true, passive: true }));
  }

  function syncUi() {
    if (fab) {
      fab.setAttribute('aria-pressed', active ? 'true' : 'false');
      fab.setAttribute('aria-label', 'โหมดลากนิ้วเพื่ออ่าน ' + (active ? 'เปิดอยู่' : 'ปิดอยู่'));
      fab.title = 'เปิด/ปิด โหมดลากนิ้วเพื่ออ่าน';
    }
    const sw = $('#teOn'); if (sw) sw.checked = active;
    const note = $('#teBlindNote'); if (note) note.hidden = !(active && isBlindMode());
  }
  /**
   * opt.manual   = ผู้ใช้สั่งเอง (สวิตช์/ปุ่มลอย/คำสั่ง) → บันทึกลง localStorage เป็นค่าหลัก
   * opt.auto     = เปิดอัตโนมัติจากโหมดตาบอด → ไม่บันทึก (ออกจากโหมดตาบอดแล้วจะคืนค่าเดิมของผู้ใช้)
   * opt.announce = false เพื่อไม่พูด
   */
  function setOn(v, opt) {
    opt = opt || {};
    v = !!v;
    if (opt.manual) {
      lsSet(v);
      optOut = !v && isBlindMode(); // ผู้ใช้ปิดเองระหว่างโหมดตาบอด → เคารพจนกว่าจะเข้าโหมดตาบอดใหม่ / เปิดแอปใหม่
    }
    if (v === active) { syncUi(); return; }
    active = v;
    document.documentElement.classList.toggle('lfa-te-on', v);
    bind(v);
    if (!v) {
      stopScrub();
      const de = document.documentElement; // เคลียร์ค่าที่อาจค้างจากการเลื่อน ให้กลับเป็นปกติ
      de.style.removeProperty('scroll-behavior'); de.style.removeProperty('overflow'); de.style.removeProperty('touch-action');
      document.body.style.removeProperty('overflow'); document.body.style.removeProperty('touch-action');
    }
    if (!v) { onTouchCancel(); lastSpokenElement = null; clearTimeout(ringTimer); hideRing(); }
    syncUi();
    if (opt.announce === false) return;
    if (opt.auto) { announceWhenAllowed(autoMessage()); return; }
    stopSpeech();
    speakRaw(v ? onMessage() : 'ปิดโหมดสัมผัสเพื่ออ่านแล้ว');
  }

  /** เข้า/ออกโหมดคนตาบอดของแอป */
  function onBlindChange(blind) {
    lastBlind = blind;
    if (blind) { optOut = false; if (!active) setOn(true, { auto: true }); else syncUi(); }
    else { optOut = false; setOn(userWants(), { announce: false }); } // คืนค่าที่ผู้ใช้เคยตั้ง
  }
  function watchBlindMode() {
    new MutationObserver(() => {
      const b = isBlindMode();
      if (b !== lastBlind) onBlindChange(b);
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  function buildFab() {
    if (fab || $('#lfaTeToggle')) return;
    fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'lfaTeToggle';
    fab.className = 'lfa-te-fab';
    fab.dataset.voiceSkip = '1'; // buttonvoice.js ไม่ต้องพูด "กดปุ่ม…" ทับ เพราะเราพูดแจ้งสถานะเอง
    fab.innerHTML = '<i class="bi bi-hand-index-thumb" aria-hidden="true"></i>';
    fab.addEventListener('click', () => setOn(!active, { manual: true }));
    document.body.appendChild(fab);
    syncUi();
  }

  function buildCard() {
    if ($('#teBox')) return;
    const anchor = $('#bvBox') || $('#a11yForm') || $('#view-settings');
    if (!anchor) return;
    const box = document.createElement('section');
    box.id = 'teBox';
    box.className = 'card-lfa mt-3';
    box.setAttribute('aria-labelledby', 'teTitle');
    box.innerHTML =
      '<h2 class="card-lfa-title" id="teTitle"><i class="bi bi-hand-index-thumb" aria-hidden="true"></i>ระบบลากนิ้วอ่านออกเสียง (Touch-to-Read)</h2>' +
      '<div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="teOn">' +
      '<label class="form-check-label" for="teOn">ระบบลากนิ้วอ่านออกเสียง (Touch-to-Read)</label></div>' +
      '<p id="teBlindNote" class="small text-muted-lfa" hidden>โหมดตาบอดเปิดอยู่ ระบบนี้จึงเปิดให้อัตโนมัติ (ถ้าปิดเอง จะปิดไว้จนกว่าจะเข้าโหมดตาบอดใหม่)</p>' +
      '<label for="teAct" class="form-label fw-semibold">วิธีกดปุ่มที่เลือกอยู่</label>' +
      '<select id="teAct" class="form-select form-select-lg mb-3">' +
      '<option value="double">แตะสองครั้งที่ใดก็ได้บนหน้าจอ (แนะนำ)</option>' +
      '<option value="dwell">แช่นิ้วบนปุ่มค้างไว้ 1.2 วินาที แล้วกดอัตโนมัติ</option>' +
      '<option value="lift">แช่นิ้วค้างไว้จนสั่น แล้วยกนิ้วขึ้นเพื่อกด</option></select>' +
      '<div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="teVib">' +
      '<label class="form-check-label" for="teVib">สั่นเบา ๆ เมื่อนิ้วโดนปุ่มใหม่</label></div>' +
      '<div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="teScrub">' +
      '<label class="form-check-label" for="teScrub">ลากนิ้วเดียวขึ้น-ลงเพื่ออ่านทีละบล็อก หน้าจอเลื่อนตามให้นุ่ม ๆ (ปิด = ให้เบราว์เซอร์เลื่อนเอง)</label></div>' +
      '<div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="teDesk">' +
      '<label class="form-check-label" for="teDesk">โหมดทดสอบบนคอมพิวเตอร์ (เมาส์ชี้เพื่ออ่าน ดับเบิลคลิกเพื่อกด)</label></div>' +
      '<p class="small text-muted-lfa mt-2 mb-0">ลากนิ้วลง = บล็อกถัดไป ลากขึ้น = ย้อนกลับ · สองนิ้วเลื่อนหน้าจอเองได้ · ปุ่มลอยสีม่วงมุมล่างซ้ายใช้เปิด/ปิดได้ทุกหน้า</p>';
    if (anchor.id === 'bvBox' || anchor.id === 'a11yForm') anchor.insertAdjacentElement('afterend', box); else anchor.appendChild(box);

    $('#teOn').checked = active;
    $('#teAct').value = prefs.activation;
    $('#teVib').checked = !!prefs.vibrate;
    $('#teDesk').checked = !!prefs.desktopTest;
    $('#teScrub').checked = !!prefs.smoothScrub;
    $('#teOn').addEventListener('change', (e) => setOn(e.target.checked, { manual: true }));
    $('#teAct').addEventListener('change', (e) => { prefs.activation = e.target.value; save(); });
    $('#teVib').addEventListener('change', (e) => { prefs.vibrate = e.target.checked; save(); });
    $('#teScrub').addEventListener('change', (e) => { prefs.smoothScrub = e.target.checked; save(); });
    $('#teDesk').addEventListener('change', (e) => { prefs.desktopTest = e.target.checked; save(); });
    syncUi();
  }

  /* ---------------------------------------------------------------- ต้อนรับผู้ใช้ใหม่ที่มองไม่เห็น
     เปิดแอปครั้งแรก (ยังไม่เคยเลือกโหมด + ยังไม่ล็อกอิน) → แตะจอครั้งแรกแล้วพูดบอกวิธี
     "แตะนิ้วเดียวค้างไว้ประมาณ 2 วินาที" = เลือกโหมดตาบอด (กดปุ่มโหมดตาบอดในหน้าเข้าสู่ระบบให้) */
  function setupWelcome() {
    const WK = 'lfa_te_welcome_n', HOLD_MS = 2000, MAX_SAY = 2;
    let saved = null, n = 0;
    try { saved = localStorage.getItem('lfa_ui'); n = +(localStorage.getItem(WK) || 0); } catch (e) { return; }
    if (saved || isBlindMode()) return;
    const authShown = () => { const a = document.getElementById('authScreen'); return !!a && !a.hidden; };
    let spoke = false, timer = 0, sx = 0, sy = 0;
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('touchstart', ts, true); window.removeEventListener('touchmove', tm, true);
      window.removeEventListener('touchend', te, true); window.removeEventListener('touchcancel', te, true);
    };
    function ts(e) {
      let s = null; try { s = localStorage.getItem('lfa_ui'); } catch (x) { /* ignore */ }
      if (s || isBlindMode() || !authShown()) { done(); return; }
      clearTimeout(timer);
      if (e.touches.length !== 1) return;
      if (!spoke && n < MAX_SAY) {
        spoke = true;
        try { localStorage.setItem(WK, String(n + 1)); } catch (x) { /* ignore */ }
        setTimeout(() => speakQueued('ยินดีต้อนรับสู่ LIFE FOR ALL ถ้าคุณมองไม่เห็น ให้แตะนิ้วเดียวค้างไว้บนหน้าจอประมาณ 2 วินาที เพื่อเปิดโหมดตาบอด'), 200);
      }
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      timer = setTimeout(() => {
        const chip = document.querySelector('#authModes [data-ui-mode="blind"]') || document.querySelector('[data-ui-mode="blind"]');
        if (chip) { buzz([40, 60, 40]); done(); chip.click(); }
      }, HOLD_MS);
    }
    function tm(e) {
      const t = e.touches[0]; if (!t) return;
      if (Math.hypot(t.clientX - sx, t.clientY - sy) > 14) clearTimeout(timer);
    }
    function te() { clearTimeout(timer); }
    window.addEventListener('touchstart', ts, { capture: true, passive: true });
    window.addEventListener('touchmove', tm, { capture: true, passive: true });
    window.addEventListener('touchend', te, { capture: true, passive: true });
    window.addEventListener('touchcancel', te, { capture: true, passive: true });
  }

  /* ---------------------------------------------------------------- เริ่มทำงาน + API */
  function init() {
    injectCss();
    buildFab();
    buildCard();
    lastBlind = isBlindMode();
    if (lastBlind) setOn(true, { auto: true });            // โหมดตาบอด → เปิดอัตโนมัติ
    else setOn(userWants(), { announce: false });          // โหมดอื่น → ใช้ค่าที่ผู้ใช้ตั้งไว้
    setupWelcome();                                        // ผู้ใช้ใหม่ที่มองไม่เห็น: พูดบอกวิธีเปิดโหมดตาบอด
    watchBlindMode();                                      // สลับโหมดระหว่างใช้งาน (UIX.apply() เปลี่ยนคลาสของ body)
  }
  window.LFA_TouchExplore = {
    enable: () => setOn(true, { manual: true }),
    disable: () => setOn(false, { manual: true }),
    toggle: () => setOn(!active, { manual: true }),
    isOn: () => active,
    isBlindMode,
    syncBlindMode: () => onBlindChange(isBlindMode()), // เรียกเองได้ถ้าเปลี่ยนโหมดโดยไม่เปลี่ยนคลาส body
    config: (o) => { Object.assign(prefs, o || {}); save(); syncUi(); return Object.assign({}, prefs); },
    labelOf, // เผื่อทดสอบ
    activate: () => activate(lastSpokenElement)
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
