/*!
 * LIFE FOR ALL — Voice Navigation add-on v1.0
 * ไฟล์เดียว ไม่พึ่งไลบรารีอื่น วางไว้โฟลเดอร์เดียวกับ index.html แล้วเพิ่ม
 *   <script src="voice-navigation.js" defer></script>
 * ก่อนปิด </body>
 *
 * ทำอะไรบ้าง
 *  - นำทางด้วยเสียงแบบเลี้ยวต่อเลี้ยว (ใช้ GPS ต่อเนื่อง เฉพาะตอนกดเริ่มนำทาง)
 *  - ขอความยินยอมก่อนติดตามตำแหน่ง (ติ๊กช่อง หรือพูดว่า "ยินยอม")
 *  - คำเตือนความปลอดภัย (แสดงและพูดตอนเริ่ม)
 *  - คำสั่งเสียงในหน้านำทาง
 *  - แจ้งข้อจำกัดบนมือถือ + กันหน้าจอดับ (Wake Lock) + สั่นเตือน
 *  - ปรับการออกเสียงชื่อถนน/คำย่อภาษาไทย และอ่านชื่อภาษาอังกฤษด้วยเสียงอังกฤษ
 *
 * ใช้เสียงของเครื่อง (speechSynthesis) เสมอ ไม่ผ่านเสียง Gemini
 */
(function (global) {
  'use strict';
  if (!global.document) return;

  /* =====================================================================
   * 1) CONFIG — แก้ส่วนนี้ให้ตรงกับ index.html ของคุณ
   *    วิธีหา id: คลิกขวาที่ช่องค้นหา > ตรวจสอบ (Inspect) > ดูค่า id="..."
   *    ถ้าเว้นว่างไว้ ฟีเจอร์นั้นจะไม่ทำงาน และแอปจะพูดบอกว่ายังไม่ได้ตั้งค่า
   * ===================================================================== */
  var CONFIG = {
    // กล่องของหน้า "นำทาง" ที่จะให้แผงนี้ไปอยู่ข้างใน เช่น '#page-nav'
    // เว้นว่าง = แผงลอยอยู่ล่างจอ (กดเปิด/ปิดได้)
    mountSelector: '',

    // ช่องพิมพ์ค้นหาสถานที่ และปุ่มค้นหา (ใช้กับคำสั่ง "ไปโรงพยาบาลใกล้ฉัน")
    searchInputSelector: '',
    searchButtonSelector: '',

    // กล่องผลการค้นหา (ให้แอปอ่านผลลัพธ์ให้ฟัง) และ "รายการแต่ละอัน" ถ้ามี
    resultsSelector: '',
    resultItemSelector: '',

    // ปุ่ม "เส้นทาง" ของแต่ละผลการค้นหา (ใช้กับคำสั่ง "เลือกอันดับหนึ่ง")
    routeButtonSelector: '',

    // ถ้าระบบ SOS ฟังเสียงตลอดเวลา ให้คืนค่า true เมื่อมันเปิดอยู่
    // เพราะเบราว์เซอร์ให้ฟังเสียงได้ทีละตัว เช่น: return !!window.sosListening;
    isSosListening: function () { return false; },

    speakOnRouteSet: true,   // พูดสรุปเมื่อเลือกเส้นทางแล้ว
    rate: 1,                 // ความเร็วเสียง 0.5–2
    maxAccuracy: 60,         // เมตร: ไม่ใช้ตำแหน่งที่คลาดเคลื่อนกว่านี้

    // ระยะ (เมตร) ที่จะประกาศ "อีก N เมตร ..." เรียงจากมากไปน้อย
    announceAt:   { walking: [50, 15], driving: [400, 150, 40], transit: [200, 60] },
    // ระยะที่ถือว่า "ถึงจุดเลี้ยวแล้ว"
    arriveRadius: { walking: 12, driving: 30, transit: 40 },
    // ระยะที่ห่างจุดเลี้ยวเพิ่มขึ้นแล้วถือว่าอาจหลงทาง
    offRoute:     { walking: 40, driving: 90, transit: 150 },

    // แก้การออกเสียงชื่อสถานที่ที่อ่านเพี้ยน: 'ข้อความเดิม': 'คำที่ต้องการให้อ่าน'
    pronunciation: {
      'Siam Paragon': 'สยามพารากอน',
      'Central World': 'เซ็นทรัลเวิลด์'
    },

    defaultLang: 'th-TH'     // ภาษาที่พูดสั่ง: th-TH หรือ en-US
  };

  var SAFETY_TEXT =
    'ข้อมูลเส้นทางและข้อมูลทางลาด ลิฟต์ ทางเท้า อาจไม่ตรงกับความจริงหรือไม่เป็นปัจจุบัน ' +
    'และระบบนี้ไม่สามารถตรวจจับสิ่งกีดขวางได้ ผู้พิการทางสายตาโปรดใช้ไม้เท้าขาวหรืออุปกรณ์ช่วยตามปกติ ' +
    'ผู้ใช้วีลแชร์โปรดสังเกตทางด้วยตนเองและโทรยืนยันกับสถานที่ก่อนเดินทาง';

  var LIMIT_TEXT =
    'ข้อจำกัดของเว็บบนมือถือ: ต้องเปิดหน้านี้ค้างไว้ ถ้าล็อกหน้าจอหรือสลับไปแอปอื่น ' +
    'ระบบปฏิบัติการอาจตัดเสียงนำทางและไมโครโฟน แอปจะพยายามกันหน้าจอดับให้ ' +
    'แต่ไม่ควรเก็บมือถือไว้ในกระเป๋าโดยไม่มีหูฟัง ควรเปิดเสียงเครื่องให้ดังพอ และเสียบหูฟังถ้าอยู่ในที่เสียงดัง';

  /* ---------- คำย่อภาษาไทยที่เครื่องอ่านเพี้ยน ---------- */
  var ABBR = [
    [/รพ\.สต\./g, 'โรงพยาบาลส่งเสริมสุขภาพตำบล'],
    [/รพ\./g, 'โรงพยาบาล'],
    [/กทม\./g, 'กรุงเทพมหานคร'],
    [/GPS/g, 'จีพีเอส'],
    [/ทล\.\s*(\d+)/g, 'ทางหลวงหมายเลข $1'],
    [/(\d+(?:[.,]\d+)?)\s*กม\./g, '$1 กิโลเมตร'],
    [/กม\./g, 'กิโลเมตร'],
    [/(\d+(?:[.,]\d+)?)\s*ม\.(?![ก-๙0-9])/g, '$1 เมตร'],
    [/(^|[\s(])ม\.\s*(\d+)/g, '$1หมู่ $2'],
    [/(^|[\s(])ถ\.\s*/g, '$1ถนน '],
    [/(^|[\s(])ซ\.\s*/g, '$1ซอย '],
    [/(^|[\s(])ต\.\s*/g, '$1ตำบล '],
    [/(^|[\s(])อ\.\s*/g, '$1อำเภอ '],
    [/(^|[\s(])จ\.\s*/g, '$1จังหวัด '],
    [/(^|[\s(])สน\.\s*/g, '$1สถานีตำรวจ '],
    [/(^|[\s(])รร\.\s*/g, '$1โรงเรียน ']
  ];

  var CATS = {
    'โรงพยาบาล': 'โรงพยาบาล',
    'ห้องน้ำผู้พิการ': 'ห้องน้ำผู้พิการ',
    'ห้องน้ำคนพิการ': 'ห้องน้ำผู้พิการ',
    'ทางลาด': 'ทางลาด',
    'ลิฟต์': 'ลิฟต์',
    'ลิฟท์': 'ลิฟต์',
    'ที่จอดรถผู้พิการ': 'ที่จอดรถผู้พิการ',
    'ที่จอดรถคนพิการ': 'ที่จอดรถผู้พิการ'
  };

  var S = {
    pending: null,      // เส้นทางที่เลือกไว้ รอเริ่มนำทาง
    steps: [],
    mode: 'walking',
    k: 0,               // ขั้นตอนที่กำลังเดินอยู่
    active: false,
    watchId: null,
    announced: {},
    fresh: false,
    lastD: null,
    minD: Infinity,
    offCount: 0,
    lastOffAt: 0,
    weak: 0,
    lastErrAt: 0,
    currentText: '',
    lang: CONFIG.defaultLang,
    wantListen: false,
    rec: null,
    wl: null,
    lastSpeechEnd: 0,
    awaitConsent: false,
    awaitResults: false,
    resultTimer: null,
    observer: null,
    obsTimer: null
  };

  var $ = function (id) { return global.document.getElementById(id); };

  /* =====================================================================
   * 2) เครื่องมือพื้นฐาน
   * ===================================================================== */
  function rad(x) { return x * Math.PI / 180; }

  function dist(a, b) {
    var R = 6371000, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function sayDist(m) {
    m = Math.max(0, m || 0);
    if (m < 1000) {
      var r = m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50;
      return r + ' เมตร';
    }
    return (m / 1000).toFixed(1).replace(/\.0$/, '') + ' กิโลเมตร';
  }

  function htmlToText(h) {
    var s = String(h || '').replace(/<\/?(?:div|br|wbr|p)[^>]*>/gi, ' ');
    var doc = new global.DOMParser().parseFromString(s, 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function pt(o) {
    if (!o) return null;
    if (typeof o.lat === 'function') return { lat: o.lat(), lng: o.lng() };
    if (o.latLng) return { lat: +o.latLng.latitude, lng: +o.latLng.longitude };
    if (o.lat != null) return { lat: +o.lat, lng: +(o.lng != null ? o.lng : o.lon) };
    if (o.latitude != null) return { lat: +o.latitude, lng: +o.longitude };
    return null;
  }

  // รับผลลัพธ์จาก Google Directions (JS API / REST) หรือ Routes API แล้วแปลงเป็น steps
  function normalizeSteps(res) {
    var out = [];
    if (!res) return out;
    var routes = res.routes || (res.legs ? [res] : null) || (Array.isArray(res) ? res : null);
    var route = routes && routes[0];
    if (!route) return out;
    (route.legs || []).forEach(function (leg) {
      (leg.steps || []).forEach(function (s) {
        var text = htmlToText(s.instructions || s.html_instructions ||
          (s.navigationInstruction && s.navigationInstruction.instructions) || '');
        var st = pt(s.start_location || s.startLocation);
        var en = pt(s.end_location || s.endLocation);
        var m = (s.distance && s.distance.value != null) ? s.distance.value :
          (s.distanceMeters != null ? s.distanceMeters : 0);
        if (!st || !en) return;
        out.push({ text: text || 'เดินทางต่อ', meters: m, start: st, end: en });
      });
    });
    return out;
  }

  function guessMode(res, opts) {
    var m = (opts && opts.mode) ||
      (res && res.request && res.request.travelMode) ||
      (res && res.travelMode) || '';
    m = String(m).toLowerCase();
    if (/driv/.test(m)) return 'driving';
    if (/transit/.test(m)) return 'transit';
    return 'walking';
  }

  /* ---------- ข้อ 7: ปรับข้อความก่อนอ่าน ---------- */
  function normalizeText(t) {
    t = String(t == null ? '' : t);
    Object.keys(CONFIG.pronunciation).forEach(function (k) {
      t = t.split(k).join(CONFIG.pronunciation[k]);
    });
    ABBR.forEach(function (r) { t = t.replace(r[0], r[1]); });
    return t.replace(/\s+/g, ' ').trim();
  }

  // แยกคำภาษาอังกฤษออกมาอ่านด้วยเสียงอังกฤษ ที่เหลืออ่านด้วยเสียงไทย
  function splitLang(text) {
    var parts = text.split(/([A-Za-z][A-Za-z0-9'’&.\-]*(?:\s+[A-Za-z][A-Za-z0-9'’&.\-]*)*)/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i];
      if (!t || !t.trim()) continue;
      out.push({ t: t.trim(), lang: (i % 2 === 1) ? 'en-US' : 'th-TH' });
    }
    return out;
  }

  /* =====================================================================
   * 3) เสียงพูด (ใช้เสียงเครื่อง speechSynthesis เท่านั้น)
   * ===================================================================== */
  var queue = [];
  var flushTimer = null;

  function normLang(l) { return String(l || '').toLowerCase().replace('_', '-'); }

  function voiceList() {
    try { return global.speechSynthesis.getVoices() || []; } catch (e) { return []; }
  }

  function pickVoice(lang) {
    var l = normLang(lang), vs = voiceList(), i;
    for (i = 0; i < vs.length; i++) if (normLang(vs[i].lang) === l) return vs[i];
    for (i = 0; i < vs.length; i++) if (normLang(vs[i].lang).split('-')[0] === l.split('-')[0]) return vs[i];
    return null;
  }

  function flush() {
    flushTimer = null;
    var ss = global.speechSynthesis, arr = queue;
    queue = [];
    arr.forEach(function (u) { try { ss.speak(u); } catch (e) {} });
  }

  function speak(text, opt) {
    opt = opt || {};
    var ss = global.speechSynthesis;
    if (!ss || !global.SpeechSynthesisUtterance) return;
    if (opt.urgent) {
      try { ss.cancel(); } catch (e) {}
      queue = [];
    }
    splitLang(normalizeText(text)).forEach(function (p) {
      var u = new global.SpeechSynthesisUtterance(p.t);
      u.lang = p.lang;
      var v = pickVoice(p.lang);
      if (v) u.voice = v;
      u.rate = CONFIG.rate;
      u.onend = u.onerror = function () { S.lastSpeechEnd = Date.now(); };
      queue.push(u);
    });
    if (!flushTimer) flushTimer = setTimeout(flush, opt.urgent ? 60 : 0);
  }

  function isSpeakingNow() {
    var ss = global.speechSynthesis;
    return !!(ss && (ss.speaking || ss.pending)) || (Date.now() - S.lastSpeechEnd < 700) || queue.length > 0;
  }

  function buzz(p) {
    try { if (global.navigator.vibrate) global.navigator.vibrate(p); } catch (e) {}
  }

  function setStatus(msg) { var e = $('vn-status'); if (e) e.textContent = msg; }
  function setStepText(msg) { var e = $('vn-step'); if (e) e.textContent = msg || ''; }
  function setHeard(msg) { var e = $('vn-heard'); if (e) e.textContent = msg ? ('ได้ยิน: ' + msg) : ''; }
  function tell(msg) { setStatus(msg); speak(msg, { urgent: true }); }

  /* =====================================================================
   * 4) หน้าจอ (แผงควบคุม + คำเตือน)
   * ===================================================================== */
  function injectCSS() {
    if ($('vn-css')) return;
    var st = global.document.createElement('style');
    st.id = 'vn-css';
    st.textContent =
      '.vn-panel{border:2px solid currentColor;border-radius:14px;padding:.6em .9em;margin:.8em 0;font:inherit}' +
      '.vn-panel>summary{font-weight:700;font-size:1.15em;cursor:pointer;min-height:44px;display:flex;align-items:center}' +
      '.vn-panel.vn-float{position:fixed;left:8px;right:8px;bottom:64px;max-height:70vh;overflow:auto;z-index:9000;background:Canvas;color:CanvasText;box-shadow:0 4px 18px rgba(0,0,0,.35)}' +
      '.vn-warn{border-left:6px solid currentColor;padding:.4em .7em;margin:.6em 0;font-weight:600}' +
      '.vn-note{font-size:.92em;margin:.5em 0;opacity:.9}' +
      '.vn-status{font-weight:700;margin:.6em 0}' +
      '.vn-step{font-size:1.45em;font-weight:800;line-height:1.35;margin:.4em 0;min-height:1.4em}' +
      '.vn-check{display:flex;gap:.6em;align-items:flex-start;margin:.7em 0}' +
      '.vn-check input{width:1.5em;height:1.5em;flex:none}' +
      '.vn-row{display:flex;flex-wrap:wrap;gap:.5em;margin:.6em 0}' +
      '.vn-panel button,.vn-panel select{min-height:48px;padding:.5em 1em;border:2px solid currentColor;border-radius:10px;background:transparent;color:inherit;font:inherit;cursor:pointer}' +
      '.vn-panel button[disabled]{opacity:.45;cursor:not-allowed}' +
      '.vn-panel button[aria-pressed="true"]{font-weight:800;text-decoration:underline}' +
      '.vn-panel :focus-visible{outline:3px solid currentColor;outline-offset:2px}' +
      '.vn-help ul{margin:.4em 0 .4em 1.2em;padding:0}';
    global.document.head.appendChild(st);
  }

  function buildUI() {
    injectCSS();
    var d = global.document.createElement('details');
    d.className = 'vn-panel';
    d.id = 'vn-panel';
    d.setAttribute('aria-label', 'นำทางด้วยเสียง');
    d.innerHTML =
      '<summary>🧭 นำทางด้วยเสียง</summary>' +
      '<div class="vn-body">' +
      '<p class="vn-warn" role="note"><strong>โปรดทราบ:</strong> <span id="vn-safety"></span></p>' +
      '<p class="vn-note" role="note" id="vn-limit"></p>' +
      '<p class="vn-warn" id="vn-voicewarn" hidden></p>' +
      '<p class="vn-status" id="vn-status" role="status" aria-live="polite">ยังไม่ได้เลือกเส้นทาง ค้นหาสถานที่แล้วกดปุ่ม "เส้นทาง" ก่อน</p>' +
      '<p class="vn-step" id="vn-step" aria-live="off"></p>' +
      '<p class="vn-note" id="vn-heard" aria-live="off"></p>' +
      '<label class="vn-check"><input type="checkbox" id="vn-consent">' +
      '<span>ฉันยินยอมให้แอปใช้ตำแหน่งของฉันต่อเนื่อง เฉพาะระหว่างนำทางด้วยเสียงเท่านั้น ' +
      'ตำแหน่งนี้ประมวลผลบนเครื่องของฉัน และหยุดใช้ทันทีเมื่อกดหยุดนำทาง</span></label>' +
      '<div class="vn-row">' +
      '<button type="button" id="vn-start">เริ่มนำทางด้วยเสียง</button>' +
      '<button type="button" id="vn-stop">หยุดนำทาง</button>' +
      '<button type="button" id="vn-repeat">พูดอีกครั้ง (Alt+N)</button>' +
      '<button type="button" id="vn-readall">อ่านเส้นทางทั้งหมด</button>' +
      '<button type="button" id="vn-mic" aria-pressed="false">เปิดสั่งด้วยเสียง</button>' +
      '<button type="button" id="vn-test">ทดสอบเสียงนำทาง</button>' +
      '</div>' +
      '<label>ภาษาที่พูดสั่ง <select id="vn-lang">' +
      '<option value="th-TH">ไทย</option><option value="en-US">English</option></select></label>' +
      '<details class="vn-help"><summary>คำสั่งเสียงที่ใช้ได้</summary><ul>' +
      '<li>"ไปโรงพยาบาลใกล้ฉัน", "ไป(ชื่อสถานที่)" — ค้นหาสถานที่</li>' +
      '<li>"เลือกอันดับหนึ่ง / สอง / สาม" — เลือกเส้นทางจากผลค้นหา</li>' +
      '<li>"เริ่มนำทาง" — เริ่มนำทาง (ต้องยินยอมใช้ตำแหน่งก่อน)</li>' +
      '<li>ระหว่างนำทาง: "พูดอีกครั้ง", "ขั้นต่อไป", "เหลืออีกเท่าไหร่", "หยุดนำทาง"</li>' +
      '<li>"อ่านเส้นทางทั้งหมด" — อ่านทุกขั้นตอนโดยไม่ใช้ GPS</li>' +
      '</ul></details>' +
      '</div>';

    var mount = CONFIG.mountSelector ? global.document.querySelector(CONFIG.mountSelector) : null;
    if (mount) {
      d.open = true;
      mount.insertBefore(d, mount.firstChild);
    } else {
      d.classList.add('vn-float');
      global.document.body.appendChild(d);
    }

    // ใส่ข้อความด้วย textContent (ไม่ใช้ innerHTML กับข้อความยาว)
    $('vn-safety').textContent = SAFETY_TEXT;
    $('vn-limit').textContent = LIMIT_TEXT;

    $('vn-lang').value = S.lang;
    $('vn-lang').addEventListener('change', function () {
      S.lang = this.value;
      if (S.rec) { try { S.rec.stop(); } catch (e) {} }
    });

    try { $('vn-consent').checked = global.sessionStorage.getItem('lfa_vn_consent') === '1'; } catch (e) {}
    $('vn-consent').addEventListener('change', function () {
      try { global.sessionStorage.setItem('lfa_vn_consent', this.checked ? '1' : '0'); } catch (e) {}
      if (this.checked && S.awaitConsent) start();
    });

    $('vn-start').addEventListener('click', function () { start(); });
    $('vn-stop').addEventListener('click', function () { stop(); });
    $('vn-repeat').addEventListener('click', function () { repeat(); });
    $('vn-readall').addEventListener('click', function () { readAll(); });
    $('vn-mic').addEventListener('click', function () { toggleMic(); });
    $('vn-test').addEventListener('click', function () {
      speak('ทดสอบเสียงนำทาง อีก 50 เมตร เลี้ยวซ้ายเข้า ถ. สุขุมวิท ใกล้ รพ. กรุงเทพ ระยะ 1.2 กม. ผ่าน Siam Paragon',
        { urgent: true });
    });

    ui();
  }

  function ui() {
    var set = function (id, dis) { var e = $(id); if (e) e.disabled = !!dis; };
    set('vn-start', S.active || !S.pending);
    set('vn-stop', !(S.active || S.pending));
    set('vn-repeat', !S.active);
    set('vn-readall', !S.pending);
  }

  function checkSupport() {
    var warn = [];
    if (!global.speechSynthesis || !global.SpeechSynthesisUtterance) {
      warn.push('เบราว์เซอร์นี้ไม่รองรับเสียงอ่าน จึงไม่สามารถนำทางด้วยเสียงได้');
    } else {
      var vs = voiceList();
      if (vs.length && !pickVoice('th-TH')) {
        warn.push('เครื่องนี้ยังไม่มีเสียงอ่านภาษาไทย คำสั่งนำทางภาษาไทยอาจอ่านไม่ออกหรืออ่านเพี้ยน ' +
          'ให้ติดตั้งเสียงไทยที่ ตั้งค่าเครื่อง > ภาษาและการป้อนข้อมูล > แปลงข้อความเป็นเสียง');
      }
    }
    if (!(global.SpeechRecognition || global.webkitSpeechRecognition)) {
      warn.push('เบราว์เซอร์นี้ไม่รองรับการสั่งด้วยเสียง (แนะนำ Chrome บน Android หรือ Safari ล่าสุดบน iOS) ยังใช้ปุ่มกดได้ตามปกติ');
      var mic = $('vn-mic'); if (mic) mic.disabled = true;
    }
    if (!global.navigator.geolocation) {
      warn.push('เบราว์เซอร์นี้ไม่รองรับการระบุตำแหน่ง จึงใช้ได้เฉพาะ "อ่านเส้นทางทั้งหมด"');
    }
    var w = $('vn-voicewarn');
    if (w) {
      if (warn.length) { w.hidden = false; w.textContent = warn.join(' / '); } else { w.hidden = true; w.textContent = ''; }
    }
  }

  /* =====================================================================
   * 5) ตั้งเส้นทาง + เริ่ม/หยุดนำทาง
   * ===================================================================== */
  function totalMeters(steps) {
    var t = 0; (steps || []).forEach(function (s) { t += s.meters || 0; }); return t;
  }

  // เรียกจากโค้ดเดิมของคุณทันทีที่ได้ผลเส้นทางจาก Google
  function setRoute(res, opts) {
    opts = opts || {};
    var steps = normalizeSteps(res);
    if (!steps.length) {
      setStatus('ไม่พบขั้นตอนเส้นทางในผลลัพธ์');
      return false;
    }
    var wasActive = S.active;
    if (wasActive) teardown();
    S.pending = steps;
    S.mode = guessMode(res, opts);
    setStatus('เส้นทางพร้อมแล้ว ' + steps.length + ' ขั้นตอน ระยะทางรวมประมาณ ' + sayDist(totalMeters(steps)) +
      ' กด "เริ่มนำทางด้วยเสียง" หรือพูดว่า เริ่มนำทาง');
    setStepText('');
    ui();
    if (wasActive || opts.autoStart) {
      start({ quiet: wasActive });
    } else if (CONFIG.speakOnRouteSet) {
      speak('เลือกเส้นทางแล้ว ' + steps.length + ' ขั้นตอน ระยะทางรวมประมาณ ' + sayDist(totalMeters(steps)) +
        ' พูดว่า เริ่มนำทาง หรือกดปุ่ม เริ่มนำทางด้วยเสียง', { urgent: true });
    }
    return true;
  }

  function hasConsent() { var c = $('vn-consent'); return !!(c && c.checked); }

  function start(opts) {
    opts = opts || {};
    if (S.active) return;
    if (!S.pending) { tell('ยังไม่ได้เลือกเส้นทาง ค้นหาสถานที่แล้วเลือกปุ่ม เส้นทาง ก่อน'); return; }
    if (!global.navigator.geolocation) { tell('เบราว์เซอร์นี้ไม่รองรับการระบุตำแหน่ง'); return; }
    if (!hasConsent()) {
      S.awaitConsent = true;
      tell('การนำทางต้องใช้ตำแหน่งของคุณต่อเนื่องระหว่างเดินทางเท่านั้น และประมวลผลบนเครื่องของคุณ ' +
        'ถ้ายินยอม ให้ติ๊กช่องยินยอม หรือพูดว่า ยินยอม');
      var c = $('vn-consent'); if (c) c.focus();
      return;
    }
    S.awaitConsent = false;
    S.steps = S.pending;
    S.k = 0;
    S.active = true;
    S.fresh = true;
    S.announced = {};
    S.minD = Infinity;
    S.offCount = 0;
    S.weak = 0;
    S.lastD = null;
    ui();
    lockScreen();
    if (!opts.quiet) speak(SAFETY_TEXT, { urgent: true });
    speak(opts.quiet ? 'คำนวณเส้นทางใหม่แล้ว' :
      'เริ่มนำทาง ระยะทางทั้งหมดประมาณ ' + sayDist(totalMeters(S.steps)));
    setStatus('กำลังนำทาง รอสัญญาณ GPS');
    announceStep(0);
    S.watchId = global.navigator.geolocation.watchPosition(onPos, onPosErr,
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  }

  function teardown() {
    S.active = false;
    S.awaitConsent = false;
    if (S.watchId != null) {
      try { global.navigator.geolocation.clearWatch(S.watchId); } catch (e) {}
      S.watchId = null;
    }
    unlockScreen();
    ui();
  }

  function stop() {
    var wasActive = S.active;
    teardown();
    try { global.speechSynthesis.cancel(); } catch (e) {}
    queue = [];
    setStepText('');
    if (wasActive) {
      setStatus('หยุดนำทางแล้ว');
      speak('หยุดนำทางแล้ว', { urgent: true });
    } else {
      setStatus('หยุดอ่านแล้ว');
    }
  }

  function finish() {
    teardown();
    setStatus('ถึงจุดหมายแล้ว');
    setStepText('ถึงจุดหมายแล้ว');
    speak('ถึงจุดหมายแล้ว', { urgent: true });
    buzz([400, 150, 400, 150, 400]);
  }

  function announceStep(k) {
    var s = S.steps[k];
    var line = s.text + (s.meters ? ' แล้วไปต่ออีก ' + sayDist(s.meters) : '');
    S.currentText = line;
    setStepText(s.text);
    speak(line);
    buzz([200, 100, 200]);
  }

  function upcomingText() {
    return (S.k >= S.steps.length - 1) ? 'ถึงจุดหมาย' : S.steps[S.k + 1].text;
  }

  function onPos(p) {
    if (!S.active) return;
    var acc = p.coords.accuracy;
    if (acc > CONFIG.maxAccuracy) {
      S.weak++;
      if (S.weak === 6) {
        speak('สัญญาณ GPS อ่อน ตำแหน่งอาจคลาดเคลื่อน ลองเดินไปที่โล่ง', { urgent: true });
        setStatus('สัญญาณ GPS อ่อน');
      }
      return;
    }
    S.weak = 0;
    var here = { lat: p.coords.latitude, lng: p.coords.longitude };
    var k = S.k, steps = S.steps;
    var isLast = k >= steps.length - 1;
    var target = isLast ? steps[k].end : steps[k + 1].start;
    var d = dist(here, target);
    S.lastD = d;

    var th = CONFIG.announceAt[S.mode] || CONFIG.announceAt.walking;
    if (S.fresh) {
      // เพิ่งเข้าขั้นตอนใหม่: ข้ามระยะที่เลยมาแล้ว ไม่ต้องพูดรัว
      th.forEach(function (t) { if (t >= d) S.announced[t] = true; });
      S.minD = d;
      S.fresh = false;
      setStatus('กำลังนำทาง อีก ' + sayDist(d) + ' ถึงจุดถัดไป');
    }

    var radius = Math.max(CONFIG.arriveRadius[S.mode] || 12, Math.min(acc * 0.5, 30));
    if (d <= radius) {
      if (isLast) { finish(); return; }
      S.k++;
      S.announced = {};
      S.fresh = true;
      S.minD = Infinity;
      S.offCount = 0;
      announceStep(S.k);
      return;
    }

    setStatus('กำลังนำทาง อีก ' + sayDist(d) + ' ถึงจุดถัดไป');

    for (var i = 0; i < th.length; i++) {
      var t = th[i];
      if (d <= t && !S.announced[t]) {
        th.forEach(function (x) { if (x >= t) S.announced[x] = true; });
        speak('อีก ' + sayDist(d) + ' ' + upcomingText(), { urgent: true });
        buzz([120]);
        break;
      }
    }

    // ตรวจหลงทางแบบคร่าว ๆ: ห่างจุดเลี้ยวมากขึ้นเรื่อย ๆ
    var margin = CONFIG.offRoute[S.mode] || 40;
    if (d < S.minD) { S.minD = d; S.offCount = 0; }
    else if (d > S.minD + margin) { S.offCount++; }
    else { S.offCount = 0; }
    if (S.offCount >= 3 && Date.now() - S.lastOffAt > 30000) {
      S.lastOffAt = Date.now();
      S.offCount = 0;
      speak('ดูเหมือนคุณออกนอกเส้นทาง กำลังขอเส้นทางใหม่', { urgent: true });
      buzz([300, 150, 300]);
      var dest = steps[steps.length - 1].end;
      global.dispatchEvent(new global.CustomEvent('lfa:reroute', { detail: { here: here, destination: dest, mode: S.mode } }));
    }
  }

  function onPosErr(err) {
    if (!S.active) return;
    if (err && err.code === 1) {
      tell('ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง กรุณาอนุญาตในเบราว์เซอร์แล้วลองใหม่');
      teardown();
      return;
    }
    if (Date.now() - S.lastErrAt > 30000) {
      S.lastErrAt = Date.now();
      speak('สัญญาณ GPS ไม่เสถียร', { urgent: true });
      setStatus('สัญญาณ GPS ไม่เสถียร');
    }
  }

  function repeat() {
    if (!S.active) { if (S.pending) readAll(); return; }
    var s = S.steps[S.k];
    var line = s.text;
    if (S.lastD != null) line += ' อีก ' + sayDist(S.lastD) + ' ' + upcomingText();
    speak(line, { urgent: true });
  }

  function sayNext() {
    if (!S.active) return;
    var line = (S.lastD != null ? 'อีก ' + sayDist(S.lastD) + ' ' : '') + upcomingText();
    speak(line, { urgent: true });
  }

  function sayRemaining() {
    if (!S.active) return;
    if (S.lastD == null) { speak('กำลังรอสัญญาณ GPS', { urgent: true }); return; }
    var rem = S.lastD;
    for (var j = S.k + 1; j < S.steps.length; j++) rem += S.steps[j].meters || 0;
    speak('เหลืออีกประมาณ ' + sayDist(rem) + ' ถึงจุดหมาย', { urgent: true });
  }

  function readAll() {
    if (!S.pending) { tell('ยังไม่ได้เลือกเส้นทาง'); return; }
    var steps = S.pending;
    speak('เส้นทางทั้งหมด ' + steps.length + ' ขั้นตอน ระยะทางรวมประมาณ ' + sayDist(totalMeters(steps)), { urgent: true });
    steps.forEach(function (s, i) {
      speak('ขั้นตอนที่ ' + (i + 1) + ' ' + s.text + (s.meters ? ' ระยะ ' + sayDist(s.meters) : ''));
    });
  }

  /* =====================================================================
   * 6) ข้อ 6: กันหน้าจอดับ + กลับมาทำงานต่อ
   * ===================================================================== */
  function lockScreen() {
    try {
      if (global.navigator.wakeLock && !S.wl) {
        global.navigator.wakeLock.request('screen').then(function (l) {
          S.wl = l;
          l.addEventListener('release', function () { S.wl = null; });
        }, function () {});
      }
    } catch (e) {}
  }

  function unlockScreen() {
    try { if (S.wl) { S.wl.release(); S.wl = null; } } catch (e) {}
  }

  global.document.addEventListener('visibilitychange', function () {
    if (!S.active) return;
    if (global.document.visibilityState === 'visible') {
      lockScreen();
      speak('กลับมานำทางต่อ ' + (S.steps[S.k] ? S.steps[S.k].text : ''), { urgent: true });
    }
  });

  global.document.addEventListener('keydown', function (e) {
    if (e.altKey && !e.ctrlKey && !e.metaKey && String(e.key).toLowerCase() === 'n') {
      e.preventDefault();
      repeat();
    }
  });

  /* =====================================================================
   * 7) ข้อ 5: คำสั่งเสียง
   * ===================================================================== */
  function toggleMic() {
    if (S.wantListen) { stopListening(); } else { startListening(); }
  }

  function startListening() {
    var SR = global.SpeechRecognition || global.webkitSpeechRecognition;
    if (!SR) { tell('เบราว์เซอร์นี้ไม่รองรับการสั่งด้วยเสียง'); return; }
    var sos = false;
    try { sos = !!CONFIG.isSosListening(); } catch (e) {}
    if (sos) {
      tell('ระบบตรวจจับเสียง SOS เปิดอยู่ เบราว์เซอร์ใช้ไมโครโฟนได้ทีละระบบ กรุณาปิด SOS ก่อนสั่งด้วยเสียง');
      return;
    }
    S.wantListen = true;
    var b = $('vn-mic');
    if (b) { b.setAttribute('aria-pressed', 'true'); b.textContent = 'ปิดสั่งด้วยเสียง'; }
    if (S.rec) return;
    var r = new SR();
    r.lang = S.lang;
    r.continuous = true;
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = function (e) {
      for (var i = e.resultIndex; i < e.results.length; i++) {
        if (!e.results[i].isFinal) continue;
        if (isSpeakingNow()) continue;     // กันไมค์ฟังเสียงตัวเอง
        var txt = e.results[i][0].transcript;
        setHeard(txt);
        handleCommand(txt);
      }
    };
    r.onerror = function (e) {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        S.wantListen = false;
        tell('ไม่ได้รับอนุญาตให้ใช้ไมโครโฟน');
        stopListening();
      }
    };
    r.onend = function () {
      S.rec = null;
      if (S.wantListen) setTimeout(function () { if (S.wantListen && !S.rec) startListening(); }, 300);
    };
    S.rec = r;
    try { r.start(); } catch (e) { S.rec = null; }
    speak('เปิดสั่งด้วยเสียงแล้ว', { urgent: true });
  }

  function stopListening() {
    S.wantListen = false;
    var b = $('vn-mic');
    if (b) { b.setAttribute('aria-pressed', 'false'); b.textContent = 'เปิดสั่งด้วยเสียง'; }
    if (S.rec) { try { S.rec.stop(); } catch (e) {} S.rec = null; }
  }

  function handleCommand(raw) {
    raw = String(raw || '').trim();
    var lower = raw.toLowerCase();
    var t = lower.replace(/\s+/g, '');
    var m;

    if (S.awaitConsent) {
      if (/ไม่ยินยอม|ไม่ตกลง|ไม่ยอม|^no\b|disagree/.test(t) || /^no\b|disagree/.test(lower)) {
        S.awaitConsent = false;
        tell('ไม่ได้เริ่มนำทาง คุณยังฟังเส้นทางทั้งหมดได้โดยพูดว่า อ่านเส้นทางทั้งหมด');
        return;
      }
      if (/ยินยอม|ตกลง|ยอมรับ|^yes\b|agree/.test(t) || /^yes\b|agree/.test(lower)) {
        var c = $('vn-consent'); if (c) c.checked = true;
        try { global.sessionStorage.setItem('lfa_vn_consent', '1'); } catch (e) {}
        start();
        return;
      }
    }

    if (/หยุดนำทาง|เลิกนำทาง|ยกเลิกนำทาง|หยุดการนำทาง/.test(t) || /stop navigation|cancel navigation/.test(lower)) {
      stop(); return;
    }
    if (/พูดอีกครั้ง|พูดซ้ำ|อ่านอีกครั้ง|อ่านซ้ำ|ซ้ำอีกที/.test(t) || /\brepeat\b/.test(lower)) {
      repeat(); return;
    }
    if (/ขั้นต่อไป|ต่อไปทำอะไร|เลี้ยวต่อไป|จุดต่อไป/.test(t) || /next (step|turn)/.test(lower)) {
      if (S.active) sayNext(); return;
    }
    if (/เหลืออีกเท่าไหร่|เหลืออีกเท่าไร|อีกไกลไหม|ระยะทางที่เหลือ|ถึงเมื่อไหร่/.test(t) || /how far|remaining/.test(lower)) {
      if (S.active) sayRemaining(); return;
    }
    if (/อ่านเส้นทางทั้งหมด|อ่านทุกขั้นตอน/.test(t) || /read (the )?(whole|all|full) route/.test(lower)) {
      readAll(); return;
    }
    if (/เริ่มนำทาง|เริ่มการนำทาง/.test(t) || /start navigation|begin navigation/.test(lower)) {
      start(); return;
    }

    // คำสั่งค้นหา/เลือกผลลัพธ์ ใช้เฉพาะตอนยังไม่ได้นำทาง กันเสียงรบกวนทำให้เปลี่ยนปลายทาง
    if (S.active) return;

    if ((m = t.match(/(?:เลือก|อันดับ)(?:ที่)?(หนึ่ง|แรก|1|สอง|2|สาม|3)/))) {
      var n = ({ 'หนึ่ง': 1, 'แรก': 1, '1': 1, 'สอง': 2, '2': 2, 'สาม': 3, '3': 3 })[m[1]];
      chooseResult(n); return;
    }
    var keys = Object.keys(CATS);
    for (var i = 0; i < keys.length; i++) {
      if (t.indexOf(keys[i]) >= 0 && /^(ไป|หา|นำทางไป|พาไป|ค้นหา|ขอ)/.test(t)) {
        searchPlace(CATS[keys[i]]); return;
      }
    }
    if ((m = raw.match(/^(?:นำทางไป|พาไป|ไปที่|ไป|หา|ค้นหา)\s*(.{2,})$/))) {
      var q = m[1].replace(/\s*ใกล้ฉัน$/, '').trim();
      if (q) searchPlace(q);
    }
  }

  /* ---------- ค้นหา/เลือกผลลัพธ์ผ่านองค์ประกอบเดิมของหน้า ---------- */
  function searchPlace(q) {
    if (!CONFIG.searchInputSelector) {
      global.dispatchEvent(new global.CustomEvent('lfa:nav-search', { detail: { query: q } }));
      tell('ยังไม่ได้ตั้งค่าช่องค้นหาในโมดูลนำทางเสียง จึงยังค้นหา ' + q + ' ด้วยเสียงไม่ได้');
      return;
    }
    var input = global.document.querySelector(CONFIG.searchInputSelector);
    if (!input) { tell('ไม่พบช่องค้นหาในหน้านี้ กรุณาเปิดหน้านำทางก่อน'); return; }
    input.value = q;
    input.dispatchEvent(new global.Event('input', { bubbles: true }));
    input.dispatchEvent(new global.Event('change', { bubbles: true }));
    var btn = CONFIG.searchButtonSelector ? global.document.querySelector(CONFIG.searchButtonSelector) : null;
    if (btn) btn.click();
    else if (input.form && input.form.requestSubmit) input.form.requestSubmit();
    S.awaitResults = true;
    clearTimeout(S.resultTimer);
    S.resultTimer = setTimeout(function () { S.awaitResults = false; }, 20000);
    watchResults();
    tell('กำลังค้นหา ' + q);
  }

  function resultItems() {
    var box = CONFIG.resultsSelector ? global.document.querySelector(CONFIG.resultsSelector) : null;
    if (!box) return [];
    var list = CONFIG.resultItemSelector ? box.querySelectorAll(CONFIG.resultItemSelector) : box.children;
    return Array.prototype.slice.call(list);
  }

  function watchResults() {
    if (S.observer || !CONFIG.resultsSelector) return;
    var box = global.document.querySelector(CONFIG.resultsSelector);
    if (!box || !global.MutationObserver) return;
    S.observer = new global.MutationObserver(function () {
      if (!S.awaitResults) return;
      clearTimeout(S.obsTimer);
      S.obsTimer = setTimeout(announceResults, 800);
    });
    S.observer.observe(box, { childList: true, subtree: true });
  }

  function announceResults() {
    var items = resultItems();
    if (!items.length || !S.awaitResults) return;
    S.awaitResults = false;
    var names = items.slice(0, 3).map(function (el) {
      var tx = (el.innerText || el.textContent || '').trim().split('\n')[0];
      return tx.slice(0, 60);
    });
    var ord = ['อันดับหนึ่ง', 'อันดับสอง', 'อันดับสาม'];
    var line = 'พบ ' + items.length + ' รายการ ' + names.map(function (n, i) { return ord[i] + ' ' + n; }).join(' ') +
      ' พูดว่า เลือกอันดับหนึ่ง เพื่อดูเส้นทาง';
    setStatus('พบ ' + items.length + ' รายการ');
    speak(line, { urgent: true });
  }

  function chooseResult(n) {
    if (!CONFIG.routeButtonSelector) {
      tell('ยังไม่ได้ตั้งค่าปุ่มเส้นทางในโมดูลนำทางเสียง จึงยังเลือกผลลัพธ์ด้วยเสียงไม่ได้');
      return;
    }
    var btns = global.document.querySelectorAll(CONFIG.routeButtonSelector);
    if (!btns.length || !btns[n - 1]) { tell('ไม่พบรายการที่ ' + n); return; }
    tell('กำลังขอเส้นทางไปรายการที่ ' + n);
    btns[n - 1].click();
  }

  /* =====================================================================
   * 8) เริ่มทำงาน + API สาธารณะ
   * ===================================================================== */
  var voicesBound = false;

  function init() {
    if ($('vn-panel')) return;
    buildUI();
    checkSupport();
    if (!voicesBound && global.speechSynthesis && global.speechSynthesis.addEventListener) {
      voicesBound = true;
      global.speechSynthesis.addEventListener('voiceschanged', checkSupport);
    }
    watchResults();
  }

  // ถ้าแก้ VoiceNav.config หลังสคริปต์โหลดแล้ว (เช่น mountSelector) ให้เรียก VoiceNav.rebuild()
  function rebuild() {
    var p = $('vn-panel');
    if (p && p.parentNode) p.parentNode.removeChild(p);
    if (S.observer) { try { S.observer.disconnect(); } catch (e) {} S.observer = null; }
    init();
  }

  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  global.VoiceNav = {
    setRoute: setRoute,          // VoiceNav.setRoute(ผลจาก Google Directions, {mode:'walking'})
    start: start,
    stop: stop,
    repeat: repeat,
    readAll: readAll,
    speak: speak,
    rebuild: rebuild,
    config: CONFIG,              // แก้ค่าได้ เช่น VoiceNav.config.rate = 0.9
    addPronunciation: function (from, to) { CONFIG.pronunciation[from] = to; },
    _util: { normalizeSteps: normalizeSteps, normalizeText: normalizeText, splitLang: splitLang, dist: dist, sayDist: sayDist, handleCommand: handleCommand, _S: S }
  };
})(typeof window !== 'undefined' ? window : this);
