/* LIFE FOR ALL — นำทางด้วยกล้อง + ลูกศร AR + เสียงบอกทาง
 * ใช้งาน: window.LFA_AR.start({ lat, lng, name })
 * ต้องการ: กล้อง, ตำแหน่ง (GPS), เข็มทิศ (ถ้ามี) — ทำงานบน HTTPS เท่านั้น
 * เส้นทางเดินเท้าจาก routing.openstreetmap.de (OSRM foot) ไม่ต้องใช้ API key
 */
(function () {
  'use strict';

  var ROUTE_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/';
  var D2R = Math.PI / 180;

  /* ---------- ฟังก์ชันคำนวณพิกัด ---------- */
  function dist(a, b) { // เมตร (haversine) a,b = {lat,lng}
    var dLat = (b.lat - a.lat) * D2R, dLng = (b.lng - a.lng) * D2R;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 6371000 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }
  function bearing(a, b) { // 0-360 องศา จากเหนือตามเข็มนาฬิกา
    var y = Math.sin((b.lng - a.lng) * D2R) * Math.cos(b.lat * D2R);
    var x = Math.cos(a.lat * D2R) * Math.sin(b.lat * D2R) -
      Math.sin(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.cos((b.lng - a.lng) * D2R);
    return (Math.atan2(y, x) / D2R + 360) % 360;
  }
  function angDiff(to, from) { return ((to - from + 540) % 360) - 180; } // -180..180 (บวก = ขวา)
  function toXY(p, o) { // เมตรเทียบจุดอ้างอิง o
    return { x: (p.lng - o.lng) * D2R * 6371000 * Math.cos(o.lat * D2R), y: (p.lat - o.lat) * D2R * 6371000 };
  }

  /* ---------- ข้อความภาษาไทย ---------- */
  var MOD_TH = { 'left': 'ซ้าย', 'right': 'ขวา', 'slight left': 'เบี่ยงซ้าย', 'slight right': 'เบี่ยงขวา',
    'sharp left': 'ซ้ายหักศอก', 'sharp right': 'ขวาหักศอก', 'straight': 'ตรงไป', 'uturn': 'กลับรถ' };
  var DIR8 = ['เหนือ', 'ตะวันออกเฉียงเหนือ', 'ตะวันออก', 'ตะวันออกเฉียงใต้', 'ใต้', 'ตะวันตกเฉียงใต้', 'ตะวันตก', 'ตะวันตกเฉียงเหนือ'];

  function stepText(step) {
    var m = step.maneuver || {}, n = step.name || '';
    var name = n && n.length <= 24 ? ' เข้า' + n : '';
    var mod = MOD_TH[m.modifier] || '';
    var turn = /เบี่ยง/.test(mod) ? mod : 'เลี้ยว' + mod;
    var warn = '';
    if (/ทางม้าลาย|ทางข้าม/.test(n)) warn = 'ระวังทางม้าลาย ';
    else if (/สะพานลอย/.test(n)) warn = 'ระวังสะพานลอย ขึ้นบันได ';
    else if (/ทางลอด|อุโมงค์/.test(n)) warn = 'ระวังทางลอด ';
    else if (/บันได/.test(n)) warn = 'ระวังบันได ';
    else if (/ทางรถไฟ|ทางข้ามรถไฟ/.test(n)) warn = 'ระวังทางรถไฟ ';
    switch (m.type) {
      case 'depart': return 'เริ่มเดินไปทางทิศ' + DIR8[Math.round((m.bearing_after || 0) / 45) % 8];
      case 'arrive': return 'ถึงปลายทาง';
      case 'roundabout': case 'rotary': case 'roundabout turn':
        return 'ระวังรถ เข้าวงเวียน' + (m.exit ? ' ออกทางออกที่ ' + m.exit : '');
      case 'fork': return warn + 'ถึงทางแยก ชิด' + (mod || 'ตรงไป');
      case 'end of road': return warn + 'สุดทาง ' + turn;
      default:
        if (m.modifier === 'uturn') return 'กลับรถ';
        if (m.modifier === 'straight' || !mod) return warn + 'ตรงไป' + name;
        return warn + turn + name;
    }
  }
  function meters(n) {
    n = Math.round(n);
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + ' กิโลเมตร';
    return n + ' เมตร';
  }
  function relWords(rel) {
    var a = Math.abs(rel);
    if (a < 20) return 'ตรงไปข้างหน้า';
    var side = rel > 0 ? 'ขวา' : 'ซ้าย';
    if (a > 150) return 'หันกลับหลัง';
    if (a > 90) return 'หันไปทาง' + side + 'ให้สุด';
    if (a > 45) return 'หันไปทาง' + side;
    return 'หันไปทาง' + side + 'อีกนิด';
  }

  /* ---------- เสียงพูด ---------- */
  var muted = false, lastSayAt = 0, lastSayText = '';
  function say(text, o) {
    o = o || {};
    if (muted && !o.force) return;
    var now = Date.now();
    if (!o.force && text === lastSayText && now - lastSayAt < 8000) return;
    lastSayAt = now; lastSayText = text;
    if (navigator.vibrate && o.vibrate) navigator.vibrate(o.vibrate);
    try {
      if (window.LFA_TTS && window.LFA_TTS.speak) { window.LFA_TTS.speak(text, { interrupt: true }); return; }
      if ('speechSynthesis' in window) {
        speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(text); u.lang = 'th-TH'; u.rate = 1;
        speechSynthesis.speak(u);
      }
    } catch (e) { /* เงียบไว้ ใช้ข้อความบนจอแทน */ }
  }

  /* ---------- สถานะ ---------- */
  var S = null; // เซสชันนำทางที่กำลังทำงาน

  function newSession(dest) {
    return {
      dest: dest, stream: null, watchId: null, wake: null, route: null,
      pos: null, heading: null, headingSrc: '', hs: 0, hc: 0,
      progress: 0, idx: 0, offCount: 0, lastReroute: 0, rerouting: false,
      stepSpoken: {}, startedSpeech: false, arrived: false, lastAlignSay: 0, raf: 0, ui: null,
      onOri: null
    };
  }

  /* ---------- เส้นทาง ---------- */
  function fetchRoute(from, to) {
    var url = ROUTE_URL + from.lng + ',' + from.lat + ';' + to.lng + ',' + to.lat +
      '?overview=full&geometries=geojson&steps=true';
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('route http ' + r.status);
      return r.json();
    }).then(function (j) {
      if (!j.routes || !j.routes[0]) throw new Error('no route');
      var rt = j.routes[0];
      var pts = rt.geometry.coordinates.map(function (c) { return { lat: c[1], lng: c[0] }; });
      var cum = [0];
      for (var i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
      var steps = [], acc = 0;
      rt.legs.forEach(function (leg) {
        leg.steps.forEach(function (st) {
          steps.push({ at: acc, text: stepText(st), type: (st.maneuver || {}).type, mod: (st.maneuver || {}).modifier, len: st.distance });
          acc += st.distance;
        });
      });
      return { pts: pts, cum: cum, total: cum[cum.length - 1] || rt.distance, steps: steps };
    });
  }

  // หาตำแหน่งที่ใกล้ที่สุดบนเส้นทาง (ค้นเฉพาะช่วงใกล้ ๆ ก่อน เพื่อไม่ให้กระโดด)
  function project(route, p, startIdx) {
    var best = { d: Infinity, idx: 0, prog: 0 };
    function scan(from, to) {
      for (var i = from; i < to; i++) {
        var a = route.pts[i], b = route.pts[i + 1];
        var A = toXY(a, p), B = toXY(b, p); // p อยู่ที่จุดศูนย์กลาง (0,0)
        var dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy;
        var t = l2 ? Math.max(0, Math.min(1, -(A.x * dx + A.y * dy) / l2)) : 0;
        var cx = A.x + t * dx, cy = A.y + t * dy, d = Math.sqrt(cx * cx + cy * cy);
        if (d < best.d) best = { d: d, idx: i, prog: route.cum[i] + t * Math.sqrt(l2) };
      }
    }
    var n = route.pts.length - 1;
    scan(Math.max(0, startIdx - 3), Math.min(n, startIdx + 60));
    if (best.d > 40) scan(0, n); // หลุดช่วง ค้นทั้งเส้น
    return best;
  }

  function pointAt(route, prog) {
    var c = route.cum, i = 0;
    while (i < c.length - 2 && c[i + 1] < prog) i++;
    var seg = c[i + 1] - c[i], t = seg ? Math.max(0, Math.min(1, (prog - c[i]) / seg)) : 0;
    var a = route.pts[i], b = route.pts[i + 1];
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
  }

  /* ---------- เข็มทิศ ---------- */
  function screenAngle() { return (screen.orientation && screen.orientation.angle) || window.orientation || 0; }
  function pushHeading(h, src) {
    if (h == null || isNaN(h)) return;
    // low-pass บนเวกเตอร์ เพื่อไม่ให้ลูกศรสั่น
    var r = h * D2R, k = 0.2;
    S.hs = S.hs * (1 - k) + Math.sin(r) * k;
    S.hc = S.hc * (1 - k) + Math.cos(r) * k;
    S.heading = (Math.atan2(S.hs, S.hc) / D2R + 360) % 360;
    S.headingSrc = src;
  }
  function startCompass() {
    S.onOri = function (e) {
      var h = null;
      if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading; // iOS
      else if (e.absolute === true || e.type === 'deviceorientationabsolute') {
        if (typeof e.alpha === 'number') h = (360 - e.alpha) % 360;
      }
      if (h != null) pushHeading((h + screenAngle() + 360) % 360, 'compass');
    };
    window.addEventListener('deviceorientationabsolute', S.onOri, true);
    window.addEventListener('deviceorientation', S.onOri, true);
  }
  function askCompassPermission() {
    // iOS ต้องขอสิทธิ์ภายในการกดปุ่ม
    var D = window.DeviceOrientationEvent;
    if (D && typeof D.requestPermission === 'function') {
      return D.requestPermission().catch(function () { return 'denied'; });
    }
    return Promise.resolve('granted');
  }

  /* ---------- UI ---------- */
  function buildUI() {
    var el = document.createElement('div');
    el.id = 'lfaArOverlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'นำทางด้วยกล้อง');
    el.innerHTML =
      '<style>' +
      '#lfaArOverlay{position:fixed;inset:0;z-index:99999;background:#000;color:#fff;font-family:inherit;overflow:hidden}' +
      '#lfaArOverlay video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}' +
      '#lfaArTop{position:absolute;left:0;right:0;top:0;padding:calc(env(safe-area-inset-top) + 10px) 12px 14px;background:linear-gradient(#000c,#0000)}' +
      '#lfaArInstr{font-size:1.5rem;font-weight:800;line-height:1.3;text-shadow:0 2px 6px #000}' +
      '#lfaArSub{font-size:1.05rem;opacity:.92;margin-top:4px;text-shadow:0 1px 4px #000}' +
      '#lfaArStage{position:absolute;left:0;right:0;bottom:150px;top:30%;display:flex;align-items:flex-end;justify-content:center;perspective:520px;pointer-events:none}' +
      '#lfaArArrow{width:200px;height:200px;transform-origin:50% 60%;transition:transform .25s linear;filter:drop-shadow(0 6px 10px #000a)}' +
      '#lfaArHint{position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom) + 112px);text-align:center;font-size:1.2rem;font-weight:700;text-shadow:0 2px 6px #000;padding:0 12px}' +
      '#lfaArBar{position:absolute;left:0;right:0;bottom:0;display:flex;gap:10px;padding:12px 12px calc(env(safe-area-inset-bottom) + 12px);background:linear-gradient(#0000,#000d)}' +
      '#lfaArBar button{flex:1;min-height:60px;border:0;border-radius:16px;font-size:1.1rem;font-weight:800;color:#fff;background:#5b21b6}' +
      '#lfaArBar button.stop{background:#b91c1c}#lfaArBar button.alt{background:#334155}' +
      '#lfaArWarn{position:absolute;left:12px;right:12px;top:30%;background:#000c;border:2px solid #facc15;border-radius:14px;padding:10px 12px;font-size:1rem;display:none}' +
      '</style>' +
      '<video playsinline muted autoplay aria-hidden="true"></video>' +
      '<div id="lfaArTop"><div id="lfaArInstr" aria-live="assertive">กำลังเตรียมการนำทาง...</div><div id="lfaArSub" aria-live="polite"></div></div>' +
      '<div id="lfaArStage"><svg id="lfaArArrow" viewBox="0 0 200 200" aria-hidden="true">' +
      '<path d="M100 8 L178 120 L124 120 L124 190 L76 190 L76 120 L22 120 Z" fill="#22c55e" stroke="#fff" stroke-width="8" stroke-linejoin="round"/></svg></div>' +
      '<div id="lfaArHint" aria-live="polite"></div>' +
      '<div id="lfaArWarn"></div>' +
      '<div id="lfaArBar">' +
      '<button type="button" class="alt" id="lfaArRepeat">🔊 พูดซ้ำ</button>' +
      '<button type="button" class="alt" id="lfaArMute">🔔 เสียงเปิด</button>' +
      '<button type="button" class="stop" id="lfaArStop">✕ หยุดนำทาง</button>' +
      '</div>';
    document.body.appendChild(el);
    return {
      root: el, video: el.querySelector('video'), instr: el.querySelector('#lfaArInstr'), sub: el.querySelector('#lfaArSub'),
      arrow: el.querySelector('#lfaArArrow'), hint: el.querySelector('#lfaArHint'), warn: el.querySelector('#lfaArWarn'),
      repeat: el.querySelector('#lfaArRepeat'), mute: el.querySelector('#lfaArMute'), stop: el.querySelector('#lfaArStop')
    };
  }
  function showWarn(msg) {
    if (!S) return;
    S.ui.warn.textContent = msg; S.ui.warn.style.display = msg ? 'block' : 'none';
  }

  /* ---------- วงจรหลัก ---------- */
  function currentStepInfo() {
    var r = S.route, next = null;
    for (var i = 0; i < r.steps.length; i++) {
      if (r.steps[i].at > S.progress + 3) { next = r.steps[i]; break; }
    }
    return next;
  }

  function onPosition(pos) {
    if (!S) return;
    var c = pos.coords;
    S.pos = { lat: c.latitude, lng: c.longitude, acc: c.accuracy };
    if (S.headingSrc !== 'compass' && typeof c.heading === 'number' && !isNaN(c.heading) && (c.speed || 0) > 0.7) {
      pushHeading(c.heading, 'gps');
    }
    if (!S.route) {
      if (!S.rerouting) loadRoute(false);
      return;
    }
    var pr = project(S.route, S.pos, S.idx);
    S.idx = pr.idx; S.progress = pr.prog;

    // ถึงปลายทาง
    var toEnd = dist(S.pos, S.dest);
    if (!S.arrived && toEnd < 18) {
      S.arrived = true;
      S.ui.instr.textContent = 'ถึงปลายทางแล้ว';
      S.ui.sub.textContent = S.dest.name || '';
      say('ถึงปลายทางแล้ว ' + (S.dest.name || ''), { force: true, vibrate: [300, 100, 300] });
      return;
    }

    // ออกนอกเส้นทาง
    if (pr.d > 35) {
      S.offCount++;
      if (S.offCount >= 2 && Date.now() - S.lastReroute > 15000 && !S.rerouting) {
        S.lastReroute = Date.now();
        say('คุณออกนอกเส้นทาง กำลังหาเส้นทางใหม่', { force: true, vibrate: 200 });
        loadRoute(true);
      }
    } else S.offCount = 0;

    announceSteps();
  }

  function announceSteps() {
    var next = currentStepInfo();
    if (!next) return;
    var d = next.at - S.progress, key = next.at + '|' + next.text;
    var st = S.stepSpoken[key] || (S.stepSpoken[key] = {});
    var isArrive = next.type === 'arrive';
    if (d <= 20 && !st.near) {
      st.near = true;
      say(isArrive ? 'ถึงปลายทางแล้ว' : next.text + 'ตอนนี้', { vibrate: [200, 80, 200] });
    } else if (d <= 60 && !st.mid) {
      st.mid = true;
      say('อีก ' + meters(d) + ' ' + next.text, { vibrate: 120 });
    } else if (d > 60 && !st.far && next.len > 90) {
      st.far = true;
      say('อีก ' + meters(d) + ' ' + next.text);
    }
  }

  function loadRoute(isReroute) {
    S.rerouting = true;
    fetchRoute(S.pos, S.dest).then(function (rt) {
      if (!S) return;
      S.route = rt; S.idx = 0; S.progress = 0; S.stepSpoken = {}; S.rerouting = false; S.offCount = 0;
      showWarn('');
      if (!S.startedSpeech) {
        S.startedSpeech = true;
        say('เริ่มนำทางไป ' + (S.dest.name || 'ปลายทาง') + ' ระยะทาง ' + meters(rt.total) +
          ' ระบบนี้ไม่ตรวจจับสิ่งกีดขวาง โปรดใช้ไม้เท้าขาว และระวังรอบตัว', { force: true });
      } else if (isReroute) {
        say('ได้เส้นทางใหม่แล้ว ระยะทาง ' + meters(rt.total), { force: true });
      }
    }).catch(function () {
      if (!S) return;
      S.rerouting = false;
      showWarn('หาเส้นทางเดินเท้าไม่สำเร็จ ตรวจสอบอินเทอร์เน็ต แล้วระบบจะลองใหม่เอง');
      say('หาเส้นทางไม่สำเร็จ', { force: true });
      setTimeout(function () { if (S && !S.route && S.pos) loadRoute(isReroute); }, 8000);
    });
  }

  function frame() {
    if (!S) return;
    S.raf = requestAnimationFrame(frame);
    if (!S.route || !S.pos || S.arrived) return;
    var next = currentStepInfo();
    var look = pointAt(S.route, Math.min(S.route.total, S.progress + 10));
    var brg = bearing(S.pos, look);
    var remain = Math.max(0, S.route.total - S.progress);

    if (next) {
      S.ui.instr.textContent = next.type === 'arrive' ? 'ถึงปลายทาง' : next.text;
      S.ui.sub.textContent = 'อีก ' + meters(Math.max(0, next.at - S.progress)) + ' · เหลือทั้งหมด ' + meters(remain) +
        (S.dest.name ? ' · ' + S.dest.name : '');
    }

    if (S.heading == null) {
      S.ui.arrow.style.transform = 'rotateX(55deg) rotateZ(0deg)';
      S.ui.hint.textContent = 'เดินไปข้างหน้าสักครู่ เพื่อให้ระบบรู้ทิศที่คุณหันหน้าไป';
      return;
    }
    var rel = angDiff(brg, S.heading);
    S.ui.arrow.style.transform = 'rotateX(55deg) rotateZ(' + rel.toFixed(1) + 'deg)';
    var ok = Math.abs(rel) < 20;
    S.ui.arrow.querySelector('path').setAttribute('fill', ok ? '#22c55e' : '#f59e0b');
    S.ui.hint.textContent = ok ? 'ถูกทางแล้ว เดินตรงไปได้' : relWords(rel);

    // พูดบอกให้หันเมื่อหันผิดทาง (ไม่ถี่เกินไป)
    if (!ok && Math.abs(rel) > 45 && Date.now() - S.lastAlignSay > 6000 && Date.now() - lastSayAt > 3500) {
      S.lastAlignSay = Date.now();
      say(relWords(rel));
    }
  }

  /* ---------- เริ่ม / หยุด ---------- */
  function start(dest) {
    if (S) return;
    if (!dest || typeof dest.lat !== 'number' || typeof dest.lng !== 'number') {
      alert('ยังไม่ได้เลือกปลายทาง กรุณาค้นหาสถานที่แล้วกด "เส้นทาง" ก่อน');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !('geolocation' in navigator)) {
      alert('อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับกล้องหรือตำแหน่ง ลองใช้ Chrome (Android) หรือ Safari (iPhone) ผ่าน HTTPS');
      return;
    }
    S = newSession(dest);
    S.ui = buildUI();
    S.ui.stop.onclick = stop;
    S.ui.repeat.onclick = function () {
      var t = (S.ui.instr.textContent + ' ' + S.ui.sub.textContent).replace(/[·•|]/g, ' ').replace(/\s+/g, ' ');
      // คำเตือนสิ่งกีดขวางล่าสุดจากกล้อง (ถ้าเพิ่งเตือนไม่เกิน 20 วินาที) อ่านก่อนข้อความนำทาง
      var w = window.LFA_LAST_WARNING;
      if (w && Date.now() - w.at < 20000) t = w.text + ' ' + t;
      say(t, { force: true });
    };
    S.ui.mute.onclick = function () {
      muted = !muted;
      S.ui.mute.textContent = muted ? '🔕 เสียงปิด' : '🔔 เสียงเปิด';
      if (muted && 'speechSynthesis' in window) speechSynthesis.cancel();
    };
    document.body.style.overflow = 'hidden';

    // ต้องขอสิทธิ์เข็มทิศก่อน (iOS ต้องอยู่ในจังหวะที่ผู้ใช้เพิ่งกดปุ่ม)
    askCompassPermission().then(function (perm) {
      if (!S) return;
      if (perm === 'granted') startCompass();
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    }).then(function (stream) {
      if (!S || !stream) { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      S.stream = stream;
      S.ui.video.srcObject = stream;
      S.ui.video.play().catch(function () {});
    }).catch(function (e) {
      showWarn(e && e.name === 'NotAllowedError'
        ? 'ไม่ได้อนุญาตกล้อง ยังนำทางด้วยลูกศรและเสียงได้ แต่จะไม่เห็นภาพกล้อง'
        : 'เปิดกล้องไม่ได้ ยังนำทางด้วยลูกศรและเสียงได้');
    });

    S.watchId = navigator.geolocation.watchPosition(onPosition, function (err) {
      showWarn(err && err.code === 1 ? 'ไม่ได้อนุญาตตำแหน่ง ไม่สามารถนำทางได้ กรุณาอนุญาตตำแหน่งในเบราว์เซอร์'
        : 'ยังจับสัญญาณ GPS ไม่ได้ ลองออกไปที่โล่ง');
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });

    if (navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request('screen').then(function (w) { if (S) S.wake = w; else w.release(); }).catch(function () {});
    }
    document.addEventListener('keydown', onKey, true);
    S.raf = requestAnimationFrame(frame);
  }
  function onKey(e) { if (e.key === 'Escape') stop(); }

  function stop() {
    if (!S) return;
    var s = S; S = null;
    cancelAnimationFrame(s.raf);
    if (s.watchId != null) navigator.geolocation.clearWatch(s.watchId);
    if (s.stream) s.stream.getTracks().forEach(function (t) { t.stop(); });
    if (s.wake) { try { s.wake.release(); } catch (e) {} }
    if (s.onOri) {
      window.removeEventListener('deviceorientationabsolute', s.onOri, true);
      window.removeEventListener('deviceorientation', s.onOri, true);
    }
    document.removeEventListener('keydown', onKey, true);
    if (s.ui && s.ui.root) s.ui.root.remove();
    document.body.style.overflow = '';
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (window.LFA_TTS && window.LFA_TTS.stop) window.LFA_TTS.stop();
  }

  window.LFA_AR = { start: start, stop: stop };
})();
