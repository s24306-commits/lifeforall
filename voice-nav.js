/*!
 * LIFE FOR ALL - Voice Navigation + Live Obstacle Camera  v1.0
 * วิธีติดตั้ง: ใส่บรรทัดนี้ก่อน </body> ของ index.html
 *   <script src="voice-nav.js" defer></script>
 *
 * ทำอะไรได้:
 *  - ค้นหาสถานที่ (พิมพ์/พูด) -> คำนวณเส้นทาง -> พูดนำทางทีละช็อตตาม GPS จริง
 *  - คำนวณเส้นทางใหม่อัตโนมัติเมื่อออกนอกเส้นทาง
 *  - เปิดกล้องตรวจจับคน/รถ/สิ่งของบนเครื่อง (ไม่ส่งภาพออกนอกเครื่อง) แล้วพูดเตือน ซ้าย/กลาง/ขวา
 *  - กด Esc หรือปุ่ม "หยุด" เพื่อหยุดทุกอย่าง
 *
 * เรียกจากโค้ดเดิม (เช่น ปุ่ม "เส้นทาง" ในผลค้นหา):
 *   LFAVoiceNav.start({ name: 'โรงพยาบาล...', lat: 6.54, lng: 101.28 });
 *
 * ตั้งค่า (ไม่บังคับ) ก่อนโหลดสคริปต์:
 *   window.LFA_VOICE_NAV_CONFIG = { showLauncher: true, detectIntervalMs: 700 };
 */
(function () {
  'use strict';
  if (window.LFAVoiceNav) return;

  var CFG = Object.assign({
    showLauncher: true,
    lang: 'th-TH',
    walk: { far: 50, near: 15, arrive: 20, offRoute: 40 },
    car: { far: 300, near: 60, arrive: 30, offRoute: 70 },
    detectIntervalMs: 700,
    minAreaToWarn: 0.06,   // สัดส่วนพื้นที่วัตถุในภาพที่เริ่มเตือน
    dangerArea: 0.25       // ใหญ่กว่านี้ = ใกล้มาก เตือนแทรกทันที
  }, window.LFA_VOICE_NAV_CONFIG || {});

  var TFJS = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
  var COCO = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js';

    var OBJ = {
    person: 'คน', bicycle: 'จักรยาน', car: 'รถยนต์', motorcycle: 'มอเตอร์ไซค์',
    bus: 'รถบัส', truck: 'รถบรรทุก', train: 'รถไฟ', boat: 'เรือ',
    'traffic light': 'ไฟจราจร', 'fire hydrant': 'ท่อดับเพลิง', 'stop sign': 'ป้ายหยุด', 'parking meter': 'เครื่องจอดรถ',
    bench: 'ม้านั่ง', bird: 'นก', cat: 'แมว', dog: 'สุนัข', horse: 'ม้า', sheep: 'แกะ', cow: 'วัว', elephant: 'ช้าง',
    backpack: 'กระเป๋าเป้', umbrella: 'ร่ม', handbag: 'กระเป๋าถือ', suitcase: 'กระเป๋าเดินทาง', skateboard: 'สเก็ตบอร์ด',
    'sports ball': 'ลูกบอล', bottle: 'ขวด', chair: 'เก้าอี้', couch: 'โซฟา', 'potted plant': 'กระถางต้นไม้',
    bed: 'เตียง', 'dining table': 'โต๊ะ', toilet: 'โถส้วม', tv: 'โทรทัศน์', laptop: 'โน้ตบุ๊ก',
    refrigerator: 'ตู้เย็น', oven: 'เตาอบ', microwave: 'ไมโครเวฟ', sink: 'อ่างล้างมือ', book: 'หนังสือ', vase: 'แจกัน'
  };

  var MOD = {
    left: 'เลี้ยวซ้าย', right: 'เลี้ยวขวา',
    'slight left': 'เบี่ยงซ้าย', 'slight right': 'เบี่ยงขวา',
    'sharp left': 'เลี้ยวซ้ายหักศอก', 'sharp right': 'เลี้ยวขวาหักศอก',
    straight: 'ตรงไป', uturn: 'กลับรถ'
  };

  var S = {
    active: false, mode: 'walk', dest: null, pos: null, route: null, line: [], steps: [], idx: 1,
    annFarIdx: -1, offCount: 0, lastReroute: 0, watchId: null, wl: null, autoT: null,
    cam: false, stream: null, model: null, detT: null, lastCam: 0, seen: {}, lastAcc: 0, results: []
  };
  var ui = {};

  /* ---------------- เสียงพูด ---------------- */
  var synth = window.speechSynthesis, voice = null, queue = [], cur = null, curU = null, rate = 1;
  function pickVoice() {
    if (!synth) return;
    var vs = synth.getVoices();
    voice = null;
    for (var i = 0; i < vs.length; i++) { if (/^th/i.test(vs[i].lang)) { voice = vs[i]; break; } }
  }
  if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }

  function pump() {
    if (!synth || curU || !queue.length) return;
    var item = queue.shift();
    cur = item;
    var u = new SpeechSynthesisUtterance(item.text);
    u.lang = CFG.lang; if (voice) u.voice = voice; u.rate = rate;
    var done = function () { if (curU !== u) return; curU = null; cur = null; pump(); };
    u.onend = done; u.onerror = done;
    curU = u;
    synth.speak(u);
  }
  // prio: 0 ข้อมูลทั่วไป, 1 นำทาง, 1.5 เตือนจากกล้อง, 2 อันตราย (แทรกทันที)
  function say(text, prio) {
    prio = prio || 0;
    if (ui.status) ui.status.textContent = text;
    var app = window.LFA_TTS;
    if (app && typeof app.speak === 'function') {
      try {
        // คำสั่งนำทางล่าสุดสำคัญที่สุด จึงตัดคำสั่งเก่าทิ้ง ส่วนข้อมูลทั่วไปต่อคิว
        app.speak(text, { interrupt: prio >= 1, rate: rate });
        return;
      } catch (e) { /* ใช้ระบบเสียงของ voice-nav เองแทน */ }
    }
    if (!synth) return;
    if (!voice && ui.status) ui.status.textContent = text + ' (เครื่องนี้ไม่มีเสียงภาษาไทย ติดตั้งเสียงไทยในการตั้งค่าเครื่อง)';
    if (prio === 1) queue = queue.filter(function (q) { return q.prio !== 1; });
    if (prio >= 2) {
      if (cur && cur.prio < 2) queue.unshift(cur);
      queue.unshift({ text: text, prio: prio });
      curU = null; cur = null;
      synth.cancel();
      setTimeout(pump, 60);
    } else {
      queue.push({ text: text, prio: prio });
      pump();
    }
  }
  function hush() {
    queue = []; curU = null; cur = null;
    if (window.LFA_TTS && typeof window.LFA_TTS.stop === 'function') { try { window.LFA_TTS.stop(); } catch (e) { /* ignore */ } }
    else if (synth) synth.cancel();
  }

  function beep() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext, c = new AC(), o = c.createOscillator();
      o.frequency.value = 880; o.connect(c.destination); o.start();
      setTimeout(function () { o.stop(); c.close(); }, 150);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- ตัวช่วยคำนวณ ---------------- */
  function hav(a, b) {
    var R = 6371000, t = Math.PI / 180, dLat = (b[0] - a[0]) * t, dLng = (b[1] - a[1]) * t;
    var x = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.pow(Math.sin(dLng / 2), 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function distToRoute(p, line) {
    var best = Infinity, kx = 111320 * Math.cos(p[0] * Math.PI / 180), ky = 110540;
    for (var i = 0; i < line.length - 1; i++) {
      var ax = (line[i][1] - p[1]) * kx, ay = (line[i][0] - p[0]) * ky;
      var bx = (line[i + 1][1] - p[1]) * kx, by = (line[i + 1][0] - p[0]) * ky;
      var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      var t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      var d = Math.sqrt(Math.pow(ax + t * dx, 2) + Math.pow(ay + t * dy, 2));
      if (d < best) best = d;
    }
    return best;
  }
  function fmt(m) {
    if (m >= 1000) return (m / 1000).toFixed(1).replace(/\.0$/, '') + ' กิโลเมตร';
    var r = m < 50 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10;
    return Math.max(5, r) + ' เมตร';
  }
  function verb() { return S.mode === 'car' ? 'ขับ' : 'เดิน'; }

  function maneuverText(st) {
    var m = st.maneuver, t = m.type, mod = m.modifier;
    if (t === 'arrive') return 'ถึงที่หมาย';
    if (t === 'roundabout' || t === 'rotary' || t === 'roundabout turn')
      return 'ระวังรถ เข้าวงเวียน ออกทางออกที่ ' + (m.exit || 1);
    if (t === 'exit roundabout' || t === 'exit rotary') return 'ออกจากวงเวียน';
    var base;
    if (t === 'depart' || t === 'continue' || t === 'new name' || !mod) base = (mod && mod !== 'straight' && MOD[mod]) || ('ตรงไป');
    else base = MOD[mod] || 'ไปต่อ';
    var nm = st.name && st.name.length <= 24 ? ' เข้า' + st.name : '';
    return hazard(st) + base + nm;
  }

  // เตือนล่วงหน้าเมื่อชื่อจุดในเส้นทางเป็นทางข้าม ทางต่างระดับ หรือจุดเสี่ยง
  function hazard(st) {
    var n = st && st.name ? st.name : '';
    if (/ทางม้าลาย|ทางข้าม/.test(n)) return 'ระวังทางม้าลาย ';
    if (/สะพานลอย/.test(n)) return 'ระวังสะพานลอย ขึ้นบันได ';
    if (/ทางลอด|อุโมงค์/.test(n)) return 'ระวังทางลอด ';
    if (/บันได/.test(n)) return 'ระวังบันได ';
    if (/ทางรถไฟ|ทางข้ามรถไฟ/.test(n)) return 'ระวังทางรถไฟ ';
    return '';
  }

  /* ---------------- ตำแหน่ง / เส้นทาง ---------------- */
  function getPos() {
    return new Promise(function (res, rej) {
      if (!navigator.geolocation) return rej(new Error('nogeo'));
      navigator.geolocation.getCurrentPosition(
        function (p) { res([p.coords.latitude, p.coords.longitude]); }, rej,
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
    });
  }
  function fetchRoute(from, to, mode) {
    var base = mode === 'car'
      ? 'https://routing.openstreetmap.de/routed-car/route/v1/driving/'
      : 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/';
    var url = base + from[1] + ',' + from[0] + ';' + to[1] + ',' + to[0] + '?steps=true&geometries=geojson&overview=full';
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('route ' + r.status);
      return r.json();
    }).then(function (j) {
      if (j.code !== 'Ok' || !j.routes || !j.routes.length) throw new Error('noroute');
      return j.routes[0];
    });
  }

  function beginRoute(route, isReroute) {
    S.route = route;
    S.line = route.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
    S.steps = route.legs[0].steps;
    S.idx = 1; S.annFarIdx = -1; S.offCount = 0;
    var first = S.steps[0], next = S.steps[1];
    var lead = 'อีก ' + fmt(first.distance) + ' ' + (next ? maneuverText(next) : 'ถึงที่หมาย');
    if (isReroute) {
      say('ได้เส้นทางใหม่แล้ว ' + lead, 1);
    } else {
      var mins = Math.max(1, Math.round(route.duration / 60));
      say('ระบบนี้เป็นตัวช่วยเสริม ไม่แทนไม้เท้าขาว โปรดระวังรอบตัว เริ่มนำทางไป ' + S.dest.name + ' ระยะทาง ' + fmt(route.distance) + ' ประมาณ ' + mins + ' นาที ' + lead, 1);
    }
  }

  function onPos(pos) {
    var c = pos.coords;
    if (c.accuracy > 100) {
      if (Date.now() - S.lastAcc > 60000) { S.lastAcc = Date.now(); say('สัญญาณระบุตำแหน่งไม่แม่นยำ', 0); }
      return;
    }
    var p = [c.latitude, c.longitude];
    S.pos = p;
    if (!S.active || !S.route) return;
    var t = S.mode === 'car' ? CFG.car : CFG.walk;

    // ออกนอกเส้นทางหรือไม่
    if (distToRoute(p, S.line) > t.offRoute) {
      S.offCount++;
      if (S.offCount >= 3 && Date.now() - S.lastReroute > 15000) reroute();
    } else { S.offCount = 0; }

    var st = S.steps[S.idx];
    if (!st) return;
    var d = hav(p, [st.maneuver.location[1], st.maneuver.location[0]]);
    var last = st.maneuver.type === 'arrive';

    if (d <= (last ? t.arrive : t.near)) {
      if (last) {
        say('ถึงที่หมายแล้ว ' + S.dest.name, 1);
        setTimeout(function () { stopNav(true); }, 5000);
        return;
      }
      var after = S.steps[S.idx + 1];
      say(maneuverText(st) + 'ตอนนี้' + (after ? ' จากนั้นอีก ' + fmt(st.distance) + ' ' + maneuverText(after) : ''), 1);
      S.idx++;
    } else if (d <= t.far && S.annFarIdx !== S.idx) {
      S.annFarIdx = S.idx;
      say('อีก ' + fmt(d) + ' ' + maneuverText(st), 1);
    }
  }

  function reroute() {
    S.lastReroute = Date.now(); S.offCount = 0;
    say('คุณออกนอกเส้นทาง กำลังคำนวณใหม่', 1);
    fetchRoute(S.pos, [S.dest.lat, S.dest.lng], S.mode)
      .then(function (r) { if (S.active) beginRoute(r, true); })
      .catch(function () { say('คำนวณเส้นทางใหม่ไม่สำเร็จ', 1); });
  }

  function lock() {
    try { if ('wakeLock' in navigator) navigator.wakeLock.request('screen').then(function (w) { S.wl = w; }, function () {}); } catch (e) { /* ignore */ }
  }
  document.addEventListener('visibilitychange', function () {
    if (S.active && document.visibilityState === 'visible') lock();
  });

  function startNav(dest) {
    stopNav(true);
    clearTimeout(S.autoT); S.autoT = null;
    S.mode = ui.mode.value;
    rate = parseFloat(ui.rate.value) || 1;
    S.dest = dest; S.active = true;
    ui.stop.hidden = false;
    say('กำลังหาเส้นทาง', 0);
    getPos().then(function (p) {
      S.pos = p;
      return fetchRoute(p, [dest.lat, dest.lng], S.mode);
    }).then(function (route) {
      if (!S.active) return;
      beginRoute(route, false);
      lock();
      S.watchId = navigator.geolocation.watchPosition(onPos, function () {
        say('รับสัญญาณตำแหน่งไม่ได้ ตรวจสอบการอนุญาตตำแหน่ง', 1);
      }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
      if (ui.autocam.checked) startCam();
    }).catch(function (e) {
      S.active = false; ui.stop.hidden = true;
      say(e && e.message === 'noroute' ? 'ไม่พบเส้นทางไปที่หมายนี้' : 'เริ่มนำทางไม่ได้ ตรวจสอบอินเทอร์เน็ตและการอนุญาตตำแหน่ง', 1);
    });
  }

  function stopNav(silent) {
    var was = S.active;
    S.active = false; S.route = null;
    if (S.watchId !== null) { navigator.geolocation.clearWatch(S.watchId); S.watchId = null; }
    if (S.wl) { try { S.wl.release(); } catch (e) { /* ignore */ } S.wl = null; }
    clearTimeout(S.autoT); S.autoT = null;
    stopCam();
    if (ui.stop) ui.stop.hidden = true;
    if (!silent && was) { hush(); say('หยุดการนำทางแล้ว', 1); }
  }

  /* ---------------- กล้องตรวจจับสิ่งกีดขวาง ---------------- */
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = function () { rej(new Error('load ' + src)); };
      document.head.appendChild(s);
    });
  }

  function startCam() {
    if (S.cam) return Promise.resolve();
    S.cam = true;
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false
    }).then(function (stream) {
      if (!S.cam) { stream.getTracks().forEach(function (t) { t.stop(); }); throw new Error('cancelled'); }
      S.stream = stream;
      ui.video.srcObject = stream;
      ui.videoWrap.hidden = false;
      ui.camBtn.textContent = 'ปิดกล้องตรวจสิ่งกีดขวาง';
      return ui.video.play();
    }).then(function () {
      if (S.model) return;
      say('กำลังโหลดระบบตรวจจับสิ่งกีดขวาง', 0);
      return (window.cocoSsd ? Promise.resolve() : loadScript(TFJS).then(function () { return loadScript(COCO); }))
        .then(function () { return window.cocoSsd.load({ base: 'lite_mobilenet_v2' }); })
        .then(function (m) { S.model = m; });
    }).then(function () {
      if (!S.cam) return;
      say('ระบบตรวจจับสิ่งกีดขวางพร้อมแล้ว', 0);
      detectLoop();
    }).catch(function (e) {
      if (e && e.message === 'cancelled') return;
      stopCam();
      say('เปิดกล้องไม่ได้ ใช้เสียงนำทางต่อไปได้ตามปกติ', 1);
    });
  }

  function stopCam() {
    S.cam = false;
    clearTimeout(S.detT); S.detT = null;
    if (S.stream) { S.stream.getTracks().forEach(function (t) { t.stop(); }); S.stream = null; }
    if (ui.video) ui.video.srcObject = null;
    if (ui.videoWrap) ui.videoWrap.hidden = true;
    if (ui.camBtn) ui.camBtn.textContent = 'เปิดกล้องตรวจสิ่งกีดขวาง';
  }

  function detectLoop() {
    if (!S.cam || !S.model) return;
    var v = ui.video;
    var job = (v.readyState >= 2 && v.videoWidth)
      ? S.model.detect(v, 12, 0.5).then(function (preds) { handle(preds, v.videoWidth, v.videoHeight); })
      : Promise.resolve();
    job.catch(function (e) { console.warn('detect', e); }).then(function () {
      if (S.cam) S.detT = setTimeout(detectLoop, CFG.detectIntervalMs);
    });
  }

   function handle(preds, w, h) {
    var best = null;
    preds.forEach(function (p) {
      var th = OBJ[p.class]; if (!th) return;
      var b = p.bbox, area = (b[2] * b[3]) / (w * h);
      if (area < CFG.minAreaToWarn) return;
      var cx = (b[0] + b[2] / 2) / w;
      var pos = cx < 0.35 ? 'ด้านซ้าย' : (cx > 0.65 ? 'ด้านขวา' : 'ข้างหน้า');
      if (!best || area > best.area) best = { th: th, pos: pos, area: area, cx: cx, key: p.class + pos };
    });
    if (!best) return;
    var now = Date.now(), danger = best.area >= CFG.dangerArea, near = best.area >= 0.12;
    if (now - S.lastCam < (danger ? 1500 : 3000)) return;
    if (S.seen[best.key] && now - S.seen[best.key] < 6000) return;
    S.seen[best.key] = now; S.lastCam = now;
    var msg = (danger ? 'ระวัง ' : '') + 'มี' + best.th + best.pos + (danger ? ' ใกล้มาก' : (near ? ' ใกล้' : ''));
    // วัตถุอยู่กลางทาง และใกล้ → บอกทางหลบด้านที่ว่างกว่า
    if (best.pos === 'ข้างหน้า' && near) msg += ' ให้หลบไปทาง' + (best.cx < 0.5 ? 'ขวา' : 'ซ้าย');
    // ใกล้มากแทรกทันที ส่วนเตือนทั่วไปรอให้เสียงนำทางพูดจบก่อน ไม่ตัดกลางประโยค
    say(msg, danger ? 2 : 0.5);
  }

  /* ---------------- ค้นหาสถานที่ ---------------- */
  function search(q, viaVoice) {
    q = (q || '').trim();
    if (!q) { say('กรุณาพิมพ์หรือพูดชื่อสถานที่', 0); return; }
    clearTimeout(S.autoT); S.autoT = null;
    say('กำลังค้นหา ' + q, 0);
    getPos().then(function (p) {
      var d = 0.5;
      var url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=th'
        + '&viewbox=' + (p[1] - d) + ',' + (p[0] + d) + ',' + (p[1] + d) + ',' + (p[0] - d)
        + '&q=' + encodeURIComponent(q);
      return fetch(url).then(function (r) { return r.json(); }).then(function (list) {
        return list.map(function (r) {
          return {
            name: r.name || String(r.display_name).split(',')[0], full: r.display_name,
            lat: parseFloat(r.lat), lng: parseFloat(r.lon), dist: hav(p, [parseFloat(r.lat), parseFloat(r.lon)])
          };
        }).sort(function (a, b) { return a.dist - b.dist; }).slice(0, 5);
      });
    }).then(function (res) {
      S.results = res; renderResults();
      if (!res.length) { say('ไม่พบสถานที่ ลองใช้คำอื่น', 0); return; }
      var top = res[0];
      if (viaVoice) {
        say('พบ ' + top.name + ' ห่างประมาณ ' + fmt(top.dist) + ' จะเริ่มนำทางใน 7 วินาที กดปุ่มหยุดเพื่อยกเลิก', 0);
        S.autoT = setTimeout(function () { startNav(top); }, 7000);
      } else {
        say('พบ ' + res.length + ' แห่ง แห่งแรกคือ ' + top.name + ' ห่างประมาณ ' + fmt(top.dist) + ' เลือกสถานที่เพื่อเริ่มนำทาง', 0);
      }
    }).catch(function () {
      say('ค้นหาไม่ได้ ตรวจสอบอินเทอร์เน็ตและการอนุญาตตำแหน่ง', 0);
    });
  }

  function renderResults() {
    ui.list.innerHTML = '';
    S.results.forEach(function (r) {
      var li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button';
      b.textContent = r.name + ' (' + fmt(r.dist) + ')';
      b.title = r.full;
      b.addEventListener('click', function () { startNav(r); });
      li.appendChild(b); ui.list.appendChild(li);
    });
  }

  function listen() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { say('เบราว์เซอร์นี้ไม่รองรับการสั่งงานด้วยเสียง ให้พิมพ์ชื่อสถานที่แทน', 0); return; }
    hush(); beep();
    var r = new SR();
    r.lang = CFG.lang; r.interimResults = false; r.maxAlternatives = 1;
    r.onresult = function (e) { var t = e.results[0][0].transcript; ui.q.value = t; search(t, true); };
    r.onerror = function () { say('ฟังไม่ชัด ลองอีกครั้ง', 0); };
    try { r.start(); } catch (e) { /* ignore */ }
  }

  /* ---------------- หน้าจอ ---------------- */
  function build() {
    var css = document.createElement('style');
    css.textContent =
      '#lfavn-launch{position:fixed;right:24px;bottom:130px;z-index:9000;background:#5b21b6;color:#fff;border:3px solid #fff;border-radius:999px;padding:14px 20px;font:700 18px/1 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.35);cursor:pointer}' +
      '#lfavn-panel{position:fixed;right:16px;bottom:16px;z-index:9500;width:min(94vw,390px);max-height:88vh;overflow:auto;background:#fff;color:#111;border:3px solid #5b21b6;border-radius:16px;padding:14px;font:16px/1.4 system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.4)}' +
      '#lfavn-panel[hidden],#lfavn-panel [hidden],#lfavn-launch[hidden]{display:none!important}' +
      '#lfavn-panel h2{margin:0 0 8px;font-size:20px;color:#5b21b6}' +
      '#lfavn-panel button,#lfavn-panel select,#lfavn-panel input[type=text]{font:inherit;min-height:48px;border-radius:10px;border:2px solid #5b21b6;padding:6px 12px}' +
      '#lfavn-panel button{background:#5b21b6;color:#fff;font-weight:700;cursor:pointer}' +
      '#lfavn-panel button.sec{background:#fff;color:#5b21b6}' +
      '#lfavn-panel .row{display:flex;gap:8px;margin:8px 0;flex-wrap:wrap;align-items:center}' +
      '#lfavn-panel input[type=text]{flex:1;min-width:0}' +
      '#lfavn-stop{width:100%;background:#b91c1c!important;border-color:#b91c1c!important;font-size:22px;min-height:64px!important}' +
      '#lfavn-list{list-style:none;margin:0;padding:0}#lfavn-list button{width:100%;text-align:left;margin:4px 0}' +
      '#lfavn-status{background:#f3e8ff;border-radius:10px;padding:10px;margin:8px 0;min-height:44px;font-weight:600}' +
      '#lfavn-vw video{width:100%;border-radius:10px;background:#000}' +
      '#lfavn-panel small{color:#444;display:block;margin-top:8px}';
    document.head.appendChild(css);

    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<button id="lfavn-launch" type="button" aria-label="เปิดระบบนำทางด้วยเสียง">🧭 นำทางด้วยเสียง</button>' +
      '<section id="lfavn-panel" role="dialog" aria-label="นำทางด้วยเสียง" hidden>' +
      '<div class="row" style="justify-content:space-between"><h2>นำทางด้วยเสียง</h2><button id="lfavn-close" class="sec" type="button" aria-label="ปิดหน้าต่าง">ปิด</button></div>' +
      '<div class="row"><input id="lfavn-q" type="text" placeholder="พิมพ์หรือพูดชื่อสถานที่" aria-label="ชื่อสถานที่ปลายทาง">' +
      '<button id="lfavn-mic" type="button" aria-label="พูดชื่อสถานที่">🎤</button>' +
      '<button id="lfavn-go" type="button">ค้นหา</button></div>' +
      '<ul id="lfavn-list" aria-label="ผลการค้นหา"></ul>' +
      '<button id="lfavn-stop" type="button" aria-label="หยุดนำทาง" hidden>⏹ หยุดนำทาง</button>' +
      '<div id="lfavn-status" role="status" aria-live="polite">พร้อมใช้งาน</div>' +
      '<div id="lfavn-vw" hidden><video id="lfavn-video" playsinline muted aria-label="ภาพจากกล้อง"></video></div>' +
      '<div class="row"><label>วิธีเดินทาง <select id="lfavn-mode"><option value="walk">เดิน / วีลแชร์</option><option value="car">ขับรถ</option></select></label>' +
      '<label>ความเร็วเสียง <select id="lfavn-rate"><option value="0.85">ช้า</option><option value="1" selected>ปกติ</option><option value="1.2">เร็ว</option></select></label></div>' +
      '<div class="row"><label><input id="lfavn-autocam" type="checkbox" checked> เปิดกล้องตรวจสิ่งกีดขวางอัตโนมัติเมื่อเริ่มนำทาง</label></div>' +
      '<button id="lfavn-cam" class="sec" type="button">เปิดกล้องตรวจสิ่งกีดขวาง</button>' +
      '<button id="lfavn-test" class="sec" type="button" style="margin-top:8px;width:100%">ทดสอบเสียง</button>' +
      '<small>เป็นตัวช่วยเสริมเท่านั้น ไม่สามารถรับประกันความปลอดภัย ใช้ไม้เท้าขาวหรืออุปกรณ์ช่วยตามปกติ · กด Esc เพื่อหยุดทุกอย่าง</small>' +
      '</section>';
    document.body.appendChild(wrap);

    var g = function (id) { return document.getElementById('lfavn-' + id); };
    ui = {
      launch: g('launch'), panel: g('panel'), close: g('close'), q: g('q'), mic: g('mic'), go: g('go'),
      list: g('list'), stop: g('stop'), status: g('status'), videoWrap: g('vw'), video: g('video'),
      mode: g('mode'), rate: g('rate'), autocam: g('autocam'), camBtn: g('cam'), test: g('test')
    };
    if (!CFG.showLauncher) ui.launch.hidden = true;

    ui.launch.addEventListener('click', open);
    ui.close.addEventListener('click', function () { ui.panel.hidden = true; if (CFG.showLauncher) ui.launch.hidden = false; });
    ui.go.addEventListener('click', function () { search(ui.q.value, false); });
    ui.q.addEventListener('keydown', function (e) { if (e.key === 'Enter') search(ui.q.value, false); });
    ui.mic.addEventListener('click', listen);
    ui.test.addEventListener('click', function () {
      rate = parseFloat(ui.rate.value) || 1;
      var vs = synth ? synth.getVoices() : [], th = 0;
      for (var i = 0; i < vs.length; i++) { if (/^th/i.test(vs[i].lang)) th++; }
      var info = 'ผลตรวจ ระบบเสียงของแอป ' + (window.LFA_TTS ? 'พบ' : 'ไม่พบ') +
        ' เสียงภาษาไทยในเครื่อง ' + th + ' เสียง' + (th ? '' : ' ต้องติดตั้งเสียงไทยหรือใช้เสียง Gemini');
      say('ทดสอบเสียงนำทาง อีก 100 เมตร เลี้ยวซ้าย', 1);
      setTimeout(function () { if (ui.status) ui.status.textContent = info; }, 80);
    });
    ui.stop.addEventListener('click', function () { stopNav(false); });
    ui.camBtn.addEventListener('click', function () { if (S.cam) stopCam(); else startCam(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && (S.active || S.autoT || S.cam)) {
        var wasAuto = !!S.autoT;
        stopNav(false);
        if (wasAuto) { hush(); say('ยกเลิกแล้ว', 0); }
      }
    });
  }

  function open() {
    ui.panel.hidden = false; ui.launch.hidden = true; ui.q.focus();
  }

  function init() { build(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  /* ---------------- API สาธารณะ ---------------- */
  window.LFAVoiceNav = {
    open: open,
    start: function (dest) { if (!ui.panel) return; startNav({ name: dest.name || 'ปลายทาง', lat: +dest.lat, lng: +dest.lng }); },
    stop: function () { stopNav(false); },
    say: function (t) { say(t, 0); },
    search: function (q) { search(q, false); }
  };
})();
