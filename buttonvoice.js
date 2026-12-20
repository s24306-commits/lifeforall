/* ==========================================================================
   LIFE FOR ALL — ButtonVoice.html
   เสียงเมื่อกดปุ่ม: เล่นเสียงคลิกสั้น ๆ + พูดชื่อปุ่มที่กด
   เลือกภาษาได้ที่ ตั้งค่า > การเข้าถึง (การ์ด "เสียงเมื่อกดปุ่ม")
   - ไม่ต้องแก้ JavaScript.html (ไฟล์นี้ทำงานแยกเอง)
   - เก็บค่าตั้งไว้ในเครื่อง (localStorage) ไม่ส่งไปเซิร์ฟเวอร์
   - ขยายคำแปลเองได้: window.LFA_BUTTON_DICT = { ja: { 'บันทึก': '保存' } }
   ========================================================================== */
(function () {
  'use strict';

  const KEY = 'lfa_btnvoice';
  const CACHE_KEY = 'lfa_btnvoice_cache';
  const $ = (s, r) => (r || document).querySelector(s);
  const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;

  /* ---------- คำแปลชื่อปุ่ม (ไทย → ภาษาอื่น) ---------- */
  const DICT = {
    en: {
      'เข้าสู่ระบบ': 'Log in', 'สมัครสมาชิก': 'Sign up', 'ออกจากระบบ': 'Log out',
      'ยืนยัน': 'Confirm', 'ยกเลิก': 'Cancel', 'ตกลง': 'OK', 'บันทึก': 'Save', 'ลบ': 'Delete',
      'แก้ไข': 'Edit', 'ปิด': 'Close', 'เปิด': 'Open', 'ถัดไป': 'Next', 'ก่อนหน้า': 'Previous',
      'เพิ่ม': 'Add', 'ส่ง': 'Send', 'ค้นหา': 'Search', 'คัดลอก': 'Copy', 'แผนที่': 'Map',
      'เส้นทาง': 'Directions', 'หน้าแรก': 'Home', 'ตั้งค่า': 'Settings', 'การแจ้งเตือน': 'Notifications',
      'อ่านออกเสียง': 'Read aloud', 'หยุดอ่าน': 'Stop reading', 'อ่านหน้านี้': 'Read this page',
      'เปิดกล้อง': 'Open camera', 'ถ่ายภาพ': 'Take photo', 'วิเคราะห์ภาพ': 'Analyze image',
      'เริ่มฟัง': 'Start listening', 'หยุดฟัง': 'Stop listening',
      'เริ่มคุยกับแอป': 'Start talking to the app', 'หยุดคุย': 'Stop talking',
      'เริ่มบรรยายต่อเนื่อง': 'Start continuous narration', 'หยุดบรรยาย': 'Stop narration',
      'แสดงรหัสผ่าน': 'Show password', 'ซ่อนรหัสผ่าน': 'Hide password',
      'เพิ่มขนาดตัวอักษร': 'Increase font size', 'ลดขนาดตัวอักษร': 'Decrease font size',
      'โหมดสีตัดกันสูง': 'High contrast mode', 'โหมดมืด': 'Dark mode',
      'ปลอดภัยแล้ว': 'I am safe', 'โทรออกทันที': 'Call now', 'รับคำขอ': 'Accept request',
      'ขอความช่วยเหลือ': 'Ask for help', 'ทดสอบเสียงปุ่ม': 'Button voice test',
      'พูดชื่อปุ่มที่กด': 'Speak button names', 'ทดสอบเสียง': 'Test sound'
    }
  };
  if (window.LFA_BUTTON_DICT) {
    Object.keys(window.LFA_BUTTON_DICT).forEach((k) => { DICT[k] = Object.assign(DICT[k] || {}, window.LFA_BUTTON_DICT[k]); });
  }
  const STATE_WORDS = { th: ['เปิด', 'ปิด'], en: ['on', 'off'], ja: ['オン', 'オフ'], zh: ['开', '关'], ko: ['켜짐', '꺼짐'] };
  const PREFIX = { th: 'กดปุ่ม ', en: 'Pressed ' };
  const BASE_LANGS = ['th-TH', 'en-US', 'en-GB', 'ja-JP', 'zh-CN', 'zh-TW', 'ko-KR', 'vi-VN', 'id-ID', 'ms-MY', 'hi-IN',
    'ar-SA', 'fr-FR', 'de-DE', 'es-ES', 'pt-BR', 'ru-RU', 'it-IT', 'lo-LA', 'my-MM', 'km-KH'];

  /* ---------- ค่าที่ผู้ใช้ตั้ง ---------- */
  const DEFAULTS = { speak: true, tick: true, lang: 'app' };
  let prefs = Object.assign({}, DEFAULTS);
  try { prefs = Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* ใช้ค่าเริ่มต้น */ }
  const savePrefs = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ } };

  const norm = (c) => String(c || '').replace('_', '-');
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').replace(/\s*\*$/, '').trim();

  function targetLang() {
    if (prefs.lang !== 'app') return norm(prefs.lang);
    const s = $('#a11yForm [name="ttsLang"]');
    return norm((s && s.value) || 'th-TH');
  }

  /* ---------- เสียงพูดของเครื่อง ---------- */
  let voices = [];
  function findVoice(lang) {
    const l = norm(lang).toLowerCase(), p = l.slice(0, 2);
    const list = voices.map((v) => [v, norm(v.lang).toLowerCase()]);
    const hit = list.find((x) => x[1] === l) || list.find((x) => x[1].slice(0, 2) === p);
    return hit ? hit[0] : null;
  }
  /* ---------- ให้เสียงอื่นของแอปรอจนพูดชื่อปุ่มจบ (ไม่ตัดกัน) ---------- */
  let held = [], holding = false, turn = 0, poll = null;
  function beginHold() {
    turn++; held = []; holding = true;
    clearInterval(poll);
  }
  function endHold() {
    if (!holding) return;
    holding = false;
    clearInterval(poll);
    const list = held; held = [];
    list.forEach((fn) => fn());
  }
  function endWhenQuiet(isBusy) {
    const mine = turn, start = Date.now();
    clearInterval(poll);
    poll = setInterval(() => {
      const ms = Date.now() - start;
      if (mine === turn && ms > 400 && (!isBusy() || ms > 6000)) endHold();
    }, 150);
  }
  /** แอปเรียกก่อนพูด: ถ้ากำลังพูดชื่อปุ่มอยู่จะเก็บไว้พูดต่อทีหลัง (คืน true) */
  window.LFA_ButtonVoice = { hold: (fn) => { if (holding) held.push(fn); return holding; } };

  let current = null; // เก็บอ้างอิงไว้ ไม่ให้ Chrome เก็บกวาดทิ้งก่อนพูดจบ
  function say(text, lang) {
    if (!text) return endHold();
    const v = findVoice(lang);
    // เครื่องไม่มีเสียงภาษานี้ → ใช้ระบบเสียงของแอป (เป็นเสียง Gemini ถ้าผู้ใช้เลือกไว้ในตั้งค่า)
    const app = window.LFA_TTS;
    if (!v && app) {
      app.speak(text, { lang, fromButton: true });
      endWhenQuiet(() => app.isBusy());
      return;
    }
    if (!synth) return endHold();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    if (v) u.voice = v;
    const r = $('#a11yForm [name="ttsRate"]');
    u.rate = Math.min(2, Math.max(0.6, (Number(r && r.value) || 1) * 1.1));
    current = u;
    if (app) app.stop(); else synth.cancel(); // กดรัว ๆ ไม่ให้คิวสะสม
    // Chrome บางรุ่นทิ้งเสียงที่สั่งพูดทันทีหลัง cancel() จึงหน่วงเล็กน้อย
    setTimeout(() => {
      if (u !== current) return; // มีการกดใหม่แล้ว
      try { synth.resume(); } catch (e) { /* ignore */ }
      synth.speak(u);
      endWhenQuiet(() => synth.speaking || synth.pending);
    }, 80);
  }

  /* ---------- เสียงคลิก ---------- */
  let ac = null;
  function tick() {
    if (!prefs.tick) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ac) ac = new AC();
      if (ac.state === 'suspended') ac.resume();
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = 'sine'; o.frequency.value = 1000;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + 0.08);
    } catch (e) { /* ไม่มีเสียงก็ทำงานต่อได้ */ }
  }

  /* ---------- แปลชื่อปุ่ม ---------- */
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch (e) { cache = {}; }
  const saveCache = () => {
    try {
      const k = Object.keys(cache);
      if (k.length > 400) k.slice(0, 100).forEach((x) => { delete cache[x]; });
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch (e) { /* ignore */ }
  };
  const translators = {};
  /** ตัวแปลในเบราว์เซอร์ (Chrome รุ่นใหม่) — ถ้าไม่มีจะคืน null */
  async function getTranslator(p) {
    if (translators[p]) return translators[p];
    if (!('Translator' in self)) return null;
    try {
      const o = { sourceLanguage: 'th', targetLanguage: p };
      if ((await self.Translator.availability(o)) === 'unavailable') return null;
      translators[p] = await self.Translator.create(o);
      return translators[p];
    } catch (e) { return null; }
  }
  async function translate(text, lang) {
    const p = lang.slice(0, 2).toLowerCase();
    if (p === 'th') return { text, lang: 'th-TH' };
    if (DICT[p] && DICT[p][text]) return { text: DICT[p][text], lang };
    const ck = p + '|' + text;
    if (cache[ck]) return { text: cache[ck], lang };
    const tr = await getTranslator(p);
    if (tr) {
      try {
        const out = clean(await tr.translate(text));
        if (out) { cache[ck] = out; saveCache(); return { text: out, lang }; }
      } catch (e) { /* ใช้ทางสำรอง */ }
    }
    return { text, lang: 'th-TH', untranslated: true }; // ไม่มีคำแปล → อ่านภาษาไทยด้วยเสียงไทย
  }

  /* ---------- หาชื่อปุ่ม ---------- */
  const SEL = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], input[type="button"], ' +
    'input[type="submit"], input[type="checkbox"], input[type="radio"], summary, [data-view], [data-tab]';

  function labelOf(el) {
    if (el.dataset && el.dataset.voiceLabel) return clean(el.dataset.voiceLabel);
    const a = el.getAttribute('aria-label');
    if (a) return clean(a);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by.split(/\s+/).map((id) => { const n = document.getElementById(id); return n ? n.textContent : ''; }).join(' ');
      if (clean(t)) return clean(t);
    }
    if (el.labels && el.labels.length) { const t = clean(el.labels[0].textContent); if (t) return t; }
    if (el.tagName === 'INPUT' && /button|submit/.test(el.type) && el.value) return clean(el.value);
    const title = el.querySelector && el.querySelector('.menu-title, .mc-title, .li-title');
    if (title && clean(title.textContent)) return clean(title.textContent);
    return clean(el.innerText || el.textContent) || clean(el.getAttribute('title'));
  }
  function stateOf(el) {
    if (el.type === 'checkbox' || el.getAttribute('role') === 'switch') return el.checked ? 0 : 1;
    const p = el.getAttribute('aria-pressed');
    if (p === 'true') return 0;
    if (p === 'false') return 1;
    return -1;
  }

  /* ---------- ตรวจว่าไมค์เปิดอยู่หรือไม่ (กันเสียงพูดย้อนเข้าไมค์ / กันเรียก SOS ผิดพลาด) ---------- */
  function micBusy() {
    if ($('#talkToggle[aria-pressed="true"], #liveToggle[aria-pressed="true"], #commListenBtn.listening, #bridgeMic.listening, [data-mic-target].listening')) return true;
    const g = $('#sosVoiceGuardToggle');
    return !!(g && g.checked);
  }

  /* ---------- พูดชื่อปุ่ม ---------- */
  let seq = 0, last = { k: '', t: 0 };
  async function announce(el, label, pressed, extra) {
    const my = ++seq;
    const lang = targetLang();
    const r = await translate(label.length > 80 ? label.slice(0, 80) : label, lang);
    if (my !== seq) return; // มีการกดใหม่แล้ว
    let out = r.text;
    const st = el ? stateOf(el) : -1;
    const words = STATE_WORDS[r.lang.slice(0, 2).toLowerCase()];
    if (st >= 0 && words) out += ', ' + words[st];
    const prefix = pressed && PREFIX[r.lang.slice(0, 2).toLowerCase()];
    if (prefix && !/^(กด|press)/i.test(out)) out = prefix + out;
    if (extra && r.lang.slice(0, 2).toLowerCase() === 'th') out += ', ' + extra; // รายละเอียดเสริมภาษาไทย (บทบาท/ค่าปัจจุบัน)
    say(out, r.lang);
  }

  /** ทำงานเหมือนตอนผู้ใช้กดปุ่ม: เสียงคลิก + พูดชื่อปุ่ม (ใช้ร่วมกับ touch-explore.js) */
  function press(el, opts) {
    opts = opts || {};
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    if (el.dataset && el.dataset.voiceSkip) return;
    tick();
    if (!prefs.speak || (!synth && !window.LFA_TTS) || micBusy()) return;
    const label = labelOf(el);
    if (!label) return;
    const now = Date.now();
    if (label === last.k && now - last.t < 350) return; // กันซ้ำจาก label + input
    last = { k: label, t: now };
    beginHold(); // ตัวดักนี้ทำงานก่อนโค้ดของปุ่ม เสียงอื่นที่ปุ่มสั่งพูดจะรอคิว
    const pressed = !/^(checkbox|radio)$/.test(el.type || '');
    setTimeout(() => announce(el, label, pressed), opts.delay == null ? 30 : opts.delay); // รอให้ปุ่มสลับสถานะ (เปิด/ปิด) ก่อนอ่าน
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest(SEL);
    if (!el) return;
    if (e.isTrusted === false) return;                 // ข้ามการ .click() ที่โค้ดสั่งเอง (เช่น โทรอัตโนมัติ)
    press(el);
  }, true);

  /* ---------- ให้โมดูลอื่น (touch-explore.js) ใช้ระบบพูดเดียวกัน ---------- */
  /** อ่านข้อความโดยไม่ถือว่าเป็นการกด: แปลภาษา/เลือกเสียง/ตัดเสียงเก่า ตามตั้งค่าเดิม (ไม่สนสวิตช์ "พูดชื่อปุ่ม") */
  window.LFA_ButtonVoice.speakLabel = (el, text, extra) => {
    const label = clean(text);
    if (label) announce(el || null, label, false, extra);
  };
  window.LFA_ButtonVoice.press = press;
  window.LFA_ButtonVoice.micBusy = micBusy;
  window.LFA_ButtonVoice.cancel = () => {
    seq++; // ยกเลิกคำแปลที่ค้างอยู่
    current = null;
    if (window.LFA_TTS && window.LFA_TTS.stop) window.LFA_TTS.stop(); else if (synth) synth.cancel();
  };

  /* ---------- การ์ดตั้งค่า ---------- */
  function buildLangOptions() {
    const sel = $('#bvLang');
    if (!sel) return;
    let dn = null;
    try { dn = new Intl.DisplayNames(['th'], { type: 'language' }); } catch (e) { dn = null; }
    const nameOf = (c) => { try { return dn ? dn.of(c) : c; } catch (e) { return c; } };
    const codes = Array.from(new Set(BASE_LANGS.concat(voices.map((v) => norm(v.lang)).filter(Boolean))));
    codes.sort((a, b) => (findVoice(b) ? 1 : 0) - (findVoice(a) ? 1 : 0) || a.localeCompare(b));
    sel.innerHTML = '';
    const add = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; sel.appendChild(o); };
    add('app', 'ตามภาษาเสียงอ่านของแอป (ตั้งไว้ด้านบน)');
    codes.forEach((c) => add(c, nameOf(c) + ' (' + c + ')' + (findVoice(c) ? '' : ' — เครื่องนี้ยังไม่มีเสียง')));
    sel.value = Array.from(sel.options).some((o) => o.value === prefs.lang) ? prefs.lang : 'app';
  }

  async function refreshInfo() {
    const info = $('#bvInfo');
    if (!info) return;
    const lang = targetLang(), p = lang.slice(0, 2).toLowerCase(), v = findVoice(lang);
    let msg = !synth ? 'เบราว์เซอร์นี้ไม่รองรับเสียงพูด'
      : v ? 'เสียงที่ใช้: ' + v.name
      : 'เครื่องนี้ไม่มีเสียงภาษานี้ — ติดตั้งเสียง Text-to-Speech ของภาษานี้ในการตั้งค่าระบบของเครื่อง';
    if (p !== 'th') {
      const tr = await getTranslator(p);
      msg += tr ? ' · ชื่อปุ่มที่ไม่มีในพจนานุกรมจะแปลด้วยตัวแปลของเบราว์เซอร์'
        : DICT[p] ? ' · ปุ่มหลักมีคำแปลในแอป ปุ่มอื่นจะอ่านเป็นภาษาไทย'
        : ' · ภาษานี้ยังไม่มีคำแปลชื่อปุ่ม จะอ่านเป็นภาษาไทยแทน';
    }
    info.textContent = msg;
  }

  function buildUI() {
    if ($('#bvBox')) return;
    const anchor = $('#a11yForm') || $('#view-settings');
    if (!anchor) return;
    const box = document.createElement('section');
    box.id = 'bvBox';
    box.className = 'card-lfa mt-3';
    box.setAttribute('aria-labelledby', 'bvTitle');
    box.innerHTML =
      '<h2 class="card-lfa-title" id="bvTitle"><i class="bi bi-hand-index-thumb" aria-hidden="true"></i>เสียงเมื่อกดปุ่ม</h2>' +
      '<div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="bvSpeak">' +
      '<label class="form-check-label" for="bvSpeak">พูดชื่อปุ่มที่กด</label></div>' +
      '<div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" role="switch" id="bvTick">' +
      '<label class="form-check-label" for="bvTick">เสียงคลิกสั้น ๆ ทุกครั้งที่กดปุ่ม</label></div>' +
      '<label for="bvLang" class="form-label fw-semibold">ภาษาของเสียงพูด</label>' +
      '<select id="bvLang" class="form-select form-select-lg mb-2"></select>' +
      '<p id="bvInfo" class="small text-muted-lfa" aria-live="polite"></p>' +
      '<button type="button" class="btn btn-lfa-outline" id="bvTest" data-voice-skip="1"><i class="bi bi-volume-up me-1" aria-hidden="true"></i>ทดสอบเสียง</button>' +
      '<p class="small text-muted-lfa mt-2 mb-0">ค่านี้บันทึกในเครื่องที่ใช้อยู่ ระบบจะไม่พูดขณะที่ไมโครโฟนเปิดอยู่ (เช่น โหมดคุยสดหรือเฝ้าระวังเสียง SOS)</p>';
    if (anchor.id === 'a11yForm') anchor.insertAdjacentElement('afterend', box); else anchor.appendChild(box);

    $('#bvSpeak').checked = !!prefs.speak;
    $('#bvTick').checked = !!prefs.tick;
    buildLangOptions();
    refreshInfo();

    $('#bvSpeak').addEventListener('change', (e) => { prefs.speak = e.target.checked; savePrefs(); });
    $('#bvTick').addEventListener('change', (e) => { prefs.tick = e.target.checked; savePrefs(); });
    $('#bvLang').addEventListener('change', (e) => { prefs.lang = e.target.value; savePrefs(); refreshInfo(); });
    $('#bvTest').addEventListener('click', () => { tick(); announce(null, 'ทดสอบเสียงปุ่ม'); });
    // ถ้าเลือก "ตามภาษาแอป" แล้วผู้ใช้เปลี่ยนภาษาเสียงอ่านด้านบน ให้ข้อความอัปเดตตาม
    document.addEventListener('change', (e) => { if (e.target && e.target.name === 'ttsLang') refreshInfo(); });
  }

  function init() {
    if (synth) {
      voices = synth.getVoices();
      synth.addEventListener('voiceschanged', () => { voices = synth.getVoices(); buildLangOptions(); refreshInfo(); });
    }
    buildUI();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
