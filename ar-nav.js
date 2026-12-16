/* LIFE FOR ALL — นำทางด้วยกล้อง + ลูกศร AR + เสียงบอกทางอัตโนมัติ  v2
 * ใช้งาน: window.LFA_AR.start({ lat, lng, name })
 * ต้องการ: กล้อง, ตำแหน่ง (GPS), เข็มทิศ (ถ้ามี) — ทำงานบน HTTPS เท่านั้น
 *
 * สิ่งที่ทำ
 *  - พูดบอกทางเองอัตโนมัติตามตำแหน่ง GPS (ไม่ต้องกดอะไร) ด้วยเสียงของเครื่อง จึงไม่มีดีเลย์จากเน็ต
 *  - ระบบเสียงแบบลำดับความสำคัญ: คำเตือนอันตรายตัดทุกเสียงทันที คำบอกทางจะไม่พูดทับคำเตือน
 *  - ตรวจจับ คน สัตว์ รถ ของมีคม สิ่งกีดขวาง จากกล้อง "บนเครื่อง" ทุก ~0.25 วินาที (ไม่ส่งภาพออกนอกเครื่อง)
 *    เห็นรถอยู่ตรงหน้า/กำลังเข้าใกล้ → สั่ง "หยุด" ทันที พร้อมเสียงบี๊บและสั่น
 *  - ตรวจข้อมูลถนนจาก OpenStreetMap: รู้ล่วงหน้าว่าเส้นทางต้องข้ามถนนตรงไหน
 *    สั่งหยุดก่อนถึงถนนทุกครั้ง ถ้าจุดข้ามไม่มีทางม้าลาย/สะพานลอย จะเปลี่ยนเส้นทางไปข้ามที่ที่ปลอดภัยกว่า
 *  - กล้องเห็นถนนที่มีรถ (จาก AI ใน index.html เรียก LFA_AR.cameraRoad()) → หยุด แล้วหาทางม้าลาย/สะพานลอยใกล้สุดให้
 * เส้นทางเดินเท้าจาก routing.openstreetmap.de (OSRM foot) ข้อมูลถนนจาก Overpass API — ไม่ต้องใช้ API key
 */
(function () {
  'use strict';
  if (window.LFA_AR && window.LFA_AR.version >= 2) return;

  var ROUTE_URL = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/';
  var OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  var TFJS = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
  var COCO = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js';
  var D2R = Math.PI / 180;
  var CFG = Object.assign({
    detectMs: 250,          // ตรวจภาพจากกล้องทุกกี่มิลลิวินาที
    roadWindow: 2500,       // ตรวจข้อมูลถนนล่วงหน้ากี่เมตร
    crossingSafeRadius: 25, // ทางม้าลายห่างจากจุดข้ามไม่เกินนี้ ถือว่าข้ามที่ทางม้าลาย
    altCrossingRadius: 300, // หาทางม้าลาย/สะพานลอยทดแทนในระยะนี้
    stopBeforeRoad: 15,     // สั่งหยุดก่อนถึงถนนกี่เมตร
    warnBeforeRoad: 60      // เตือนล่วงหน้าก่อนถึงถนนกี่เมตร
  }, window.LFA_AR_CONFIG || {});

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
  function segHit(a, b, c, d) { // จุดตัดของเส้น ab กับ cd (XY) → {t,u} หรือ null
    var rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
    var den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) return null;
    var qx = c.x - a.x, qy = c.y - a.y;
    var t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return { t: t, u: u };
  }
  function nearSeg(p, a, b) { // ระยะจากจุด p ถึงเส้น ab และด้าน (บวก/ลบ)
    var dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    var ex = p.x - (a.x + t * dx), ey = p.y - (a.y + t * dy);
    return { d: Math.sqrt(ex * ex + ey * ey), side: dx * (p.y - a.y) - dy * (p.x - a.x) };
  }
  function nearLine(p, xy) {
    var best = { d: Infinity, side: 0 };
    for (var i = 0; i < xy.length - 1; i++) { var r = nearSeg(p, xy[i], xy[i + 1]); if (r.d < best.d) best = r; }
    return best;
  }
  function polyDistLL(p, pts) { // เมตร จากจุด p ถึงเส้น pts (lat/lng)
    if (pts.length === 1) return dist(p, pts[0]);
    return nearLine({ x: 0, y: 0 }, pts.map(function (q) { return toXY(q, p); })).d;
  }
  function densify(pts, step) {
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], n = Math.floor(dist(a, b) / step);
      for (var k = 1; k <= n; k++) out.push({ lat: a.lat + (b.lat - a.lat) * k / (n + 1), lng: a.lng + (b.lng - a.lng) * k / (n + 1) });
      out.push(b);
    }
    return out;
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
        if (m.modifier === 'uturn') return 'กลับหลังหัน';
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
  function dirTo(t) { // บอกทิศของจุด t เทียบกับทิศที่ผู้ใช้หันอยู่ (แบบหน้าปัดนาฬิกา)
    if (!S || !S.pos) return '';
    var b = bearing(S.pos, t);
    if (S.heading == null) return 'ทางทิศ' + DIR8[Math.round(b / 45) % 8];
    var rel = angDiff(b, S.heading), clock = Math.round(((rel + 360) % 360) / 30) % 12 || 12;
    var w = Math.abs(rel) < 20 ? 'ข้างหน้า' : Math.abs(rel) > 150 ? 'ด้านหลัง' : rel > 0 ? 'ทางขวา' : 'ทางซ้าย';
    return w + ' ทิศ ' + clock + ' นาฬิกา';
  }

  /* =====================================================================
   * เสียงพูด — ใช้เสียงของเครื่องเสมอ (เร็ว ไม่ต้องรอเน็ต) + ลำดับความสำคัญ
   *  level 0 ข้อมูลทั่วไป, 1 บอกทาง, 2 ระวัง, 3 อันตราย/หยุด
   *  เสียงที่สำคัญกว่าตัดเสียงที่สำคัญน้อยกว่าทันที / เสียงที่สำคัญน้อยกว่าต้องรอคิว
   *  ปุ่มปิดเสียงปิดเฉพาะเสียงบอกทาง คำเตือนอันตรายยังพูดเสมอ
   * ===================================================================== */
  var V = { cur: null, queue: [], last: {}, muted: false, ac: null, gen: 0, keep: null, guard: 0, lastNavAt: 0 };

  function voiceTH() {
    try {
      if (window.LFA_TTS && window.LFA_TTS.voice && /^th/i.test(window.LFA_TTS.voice.lang)) return window.LFA_TTS.voice;
      var vs = speechSynthesis.getVoices();
      for (var i = 0; i < vs.length; i++) if (vs[i].lang === 'th-TH') return vs[i];
      for (i = 0; i < vs.length; i++) if (/^th/i.test(vs[i].lang)) return vs[i];
    } catch (e) { /* ignore */ }
    return null;
  }
  function speechRate() {
    var r = 1;
    try { if (window.LFA_TTS && window.LFA_TTS.rate) r = Number(window.LFA_TTS.rate()) || 1; } catch (e) { /* ignore */ }
    return Math.max(0.8, Math.min(1.6, r));
  }
  function unlockAudio() { // ต้องเรียกตอนผู้ใช้กดปุ่ม (iPhone ไม่ยอมให้เล่นเสียงถ้าไม่ได้กด)
    try {
      if (!V.ac) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) V.ac = new AC(); }
      if (V.ac && V.ac.state === 'suspended') V.ac.resume();
    } catch (e) { /* ignore */ }
    try {
      if (window.LFA_TTS && window.LFA_TTS.stop) window.LFA_TTS.stop();
      if ('speechSynthesis' in window) {
        speechSynthesis.cancel();
        var u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'th-TH';
        speechSynthesis.speak(u);
      }
    } catch (e) { /* ignore */ }
  }
  function beep(kind) { // เสียงบี๊บ ดังทันทีโดยไม่ต้องรอเสียงพูด
    var ac = V.ac; if (!ac) return;
    try {
      if (ac.state === 'suspended') ac.resume();
      var n = kind === 'danger' ? 3 : 1, f = kind === 'danger' ? 1046 : 784, t0 = ac.currentTime + 0.01;
      for (var i = 0; i < n; i++) {
        var o = ac.createOscillator(), g = ac.createGain(), t = t0 + i * 0.16;
        o.type = 'square'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
        o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.13);
      }
    } catch (e) { /* ignore */ }
  }

  function say(text, o) {
    o = o || {};
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (!text) return false;
    var lvl = o.level == null ? 1 : o.level, now = Date.now(), key = o.key || text;
    if (V.muted && lvl < 2 && !o.force) return false;
    var cd = o.cooldown == null ? 7000 : o.cooldown;
    if (!o.force && V.last[key] && now - V.last[key] < cd) return false;
    V.last[key] = now;
    if (lvl === 1) V.lastNavAt = now;
    if (lvl >= 2) window.LFA_LAST_WARNING = { text: text, at: now };
    if (o.vibrate && navigator.vibrate) { try { navigator.vibrate(o.vibrate); } catch (e) { /* ignore */ } }
    if (o.beep) beep(o.beep);
    if (S && S.ui) { S.ui.said.textContent = text; S.ui.said.className = 'l' + lvl; }
    var item = { text: text, level: lvl, at: now };
    // กำลังพูดเรื่องที่สำคัญกว่า หรือสำคัญเท่ากัน (ยกเว้นอันตราย) → เข้าคิว ไม่พูดทับ
    if (V.cur && (V.cur.level > lvl || (V.cur.level === lvl && lvl < 3 && !o.interrupt))) {
      var same = V.queue.filter(function (q) { return q.level === lvl; });
      if (same.length >= 2) V.queue.splice(V.queue.indexOf(same[0]), 1); // เก็บแต่ละระดับไม่เกิน 2 ข้อความล่าสุด
      V.queue.push(item);
      return true;
    }
    playItem(item);
    return true;
  }
  function playItem(item) {
    if (!('speechSynthesis' in window)) return;
    var ss = window.speechSynthesis;
    // ถ้าแอปกำลังอ่านด้วยเสียง Gemini อยู่ ให้หยุดก่อน
    try { if (!V.cur && window.LFA_TTS && window.LFA_TTS.isBusy && window.LFA_TTS.isBusy()) window.LFA_TTS.stop(); } catch (e) { /* ignore */ }
    var busy = ss.speaking || ss.pending, g = ++V.gen;
    V.cur = item; clearTimeout(V.guard);
    var u = new SpeechSynthesisUtterance(item.text);
    u.lang = 'th-TH';
    var v = voiceTH(); if (v) u.voice = v;
    u.rate = item.level >= 3 ? Math.max(1.1, speechRate()) : speechRate();
    u.volume = 1;
    function done() { if (g !== V.gen) return; clearTimeout(V.guard); V.cur = null; nextItem(); }
    u.onend = done; u.onerror = done;
    V.keep = u; // กัน utterance ถูกเก็บกวาดก่อนพูดจบ (บั๊ก Chrome)
    V.guard = setTimeout(done, 2500 + item.text.length * 110); // กันกรณีเบราว์เซอร์ไม่ส่ง onend
    function go() { if (g !== V.gen) return; try { ss.resume(); } catch (e) { /* ignore */ } ss.speak(u); }
    // Chrome Android ทิ้งเสียงที่สั่งทันทีหลัง cancel() จึงหน่วง 50ms เฉพาะตอนต้องตัดเสียงเก่า
    if (busy) { try { ss.cancel(); } catch (e) { /* ignore */ } setTimeout(go, 50); } else go();
  }
  function nextItem() {
    while (V.queue.length) {
      V.queue.sort(function (a, b) { return b.level - a.level || a.at - b.at; });
      var it = V.queue.shift();
      if (Date.now() - it.at < (it.level >= 2 ? 5000 : 12000)) { playItem(it); return; } // ข้อความเก่าเกินไปทิ้ง
    }
  }
  function silence() {
    V.gen++; V.queue = []; V.cur = null; clearTimeout(V.guard);
    try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }

  /* ---------- สถานะ ---------- */
  var S = null; // เซสชันนำทางที่กำลังทำงาน

  function newSession(dest) {
    return {
      dest: dest, stream: null, watchId: null, wake: null, route: null,
      pos: null, heading: null, headingSrc: '', hs: 0, hc: 0,
      progress: 0, idx: 0, offCount: 0, lastReroute: 0, rerouting: false,
      stepSpoken: {}, startedSpeech: false, arrived: false, lastAlignSay: 0, raf: 0, ui: null,
      onOri: null, vias: [], gpsWarned: false,
      // ข้อมูลถนน
      osm: null, osmBox: null, crossings: null, along: [], roadBusy: false, roadCoverTo: 0, roadRetryAt: 0,
      roadFail: 0, crossSpoken: {}, fixTried: {}, roadSummary: false, lastCamRoad: 0,
      // หยุดรอ / ตรวจจับ
      hold: null, det: { timer: 0, hits: {}, track: {}, lastVehAt: 0, multiVehAt: 0 }
    };
  }

  /* ---------- เส้นทาง ---------- */
  function fetchRoute(from, to, vias) {
    var pts = [from].concat(vias || [], [to]);
    var url = ROUTE_URL + pts.map(function (p) { return p.lng + ',' + p.lat; }).join(';') +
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
      var steps = [], acc = 0, last = rt.legs.length - 1;
      rt.legs.forEach(function (leg, li) {
        leg.steps.forEach(function (st) {
          var type = (st.maneuver || {}).type;
          // ช่วงที่ผ่านจุดแวะ (เช่น ทางม้าลาย) ไม่ต้องพูด "ถึงปลายทาง" / "เริ่มเดิน" ซ้ำ
          var skip = (type === 'arrive' && li < last) || (type === 'depart' && li > 0);
          if (!skip) steps.push({ at: acc, text: stepText(st), type: type, mod: (st.maneuver || {}).modifier, len: st.distance });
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

  function idxAt(route, prog) {
    var c = route.cum, i = 0;
    while (i < c.length - 2 && c[i + 1] < prog) i++;
    return i;
  }
  function pointAt(route, prog) {
    var c = route.cum, i = idxAt(route, prog);
    var seg = c[i + 1] - c[i], t = seg ? Math.max(0, Math.min(1, (prog - c[i]) / seg)) : 0;
    var a = route.pts[i], b = route.pts[i + 1] || a;
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
  }

  /* =====================================================================
   * ความปลอดภัยการข้ามถนน (ข้อมูล OpenStreetMap ผ่าน Overpass API)
   * ===================================================================== */
  var ROAD_RE = /^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|road)$/;
  var MAJOR_RE = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/;

  function overpass(q) {
    var i = 0;
    function attempt() {
      if (i >= OVERPASS.length) return Promise.reject(new Error('overpass'));
      var url = OVERPASS[i++], ctl = window.AbortController ? new AbortController() : null;
      var to = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
      return fetch(url, {
        method: 'POST', body: 'data=' + encodeURIComponent(q),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl ? ctl.signal : undefined
      }).then(function (r) {
        clearTimeout(to);
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
      }).catch(function () { clearTimeout(to); return attempt(); });
    }
    return attempt();
  }
  function bbStr(b) { return b.map(function (x) { return x.toFixed(6); }).join(','); } // s,w,n,e
  function osmQuery(b) {
    var bb = '(' + bbStr(b) + ');';
    return '[out:json][timeout:20];(' +
      'way["highway"~"' + ROAD_RE.source + '"]["area"!="yes"]' + bb +
      'node["highway"="crossing"]' + bb +
      'way["footway"="crossing"]' + bb +
      'way["highway"~"^(footway|path|steps|pedestrian|cycleway)$"]["bridge"]["bridge"!="no"]' + bb +
      'way["highway"~"^(footway|path|steps|pedestrian)$"]["tunnel"]["tunnel"!="no"]' + bb +
      ');out tags geom qt;';
  }
  function mkSafe(type, t, pts) {
    var cr = t.crossing || '', mk = t['crossing:markings'] || '';
    var dense = pts.length > 1 ? densify(pts, 4) : pts;
    var s = { type: type, pts: dense, ends: [pts[0], pts[pts.length - 1]],
      center: dense[Math.floor(dense.length / 2)], signals: false, q: 2 };
    if (type === 'crossing') {
      s.signals = cr === 'traffic_signals' || t['crossing:signals'] === 'yes' || t.crossing_ref === 'pelican' || t.crossing_ref === 'toucan';
      var unmarked = cr === 'unmarked' || mk === 'no';
      s.q = s.signals ? 3 : unmarked ? 1 : 2;
    } else s.q = 3; // สะพานลอย / ทางลอด ปลอดภัยที่สุด
    return s;
  }
  function parseOsm(j) {
    var roads = [], safe = [];
    (j.elements || []).forEach(function (el) {
      var t = el.tags || {};
      if (el.type === 'node') {
        if (t.highway === 'crossing' && t.crossing !== 'no') safe.push(mkSafe('crossing', t, [{ lat: el.lat, lng: el.lon }]));
        return;
      }
      if (!el.geometry || el.geometry.length < 2) return;
      var pts = el.geometry.map(function (g) { return { lat: g.lat, lng: g.lon }; });
      var hw = t.highway || '';
      var isBridge = t.bridge && t.bridge !== 'no', isTunnel = t.tunnel && t.tunnel !== 'no';
      if (t.footway === 'crossing') { if (t.crossing !== 'no') safe.push(mkSafe('crossing', t, pts)); return; }
      if (isBridge && /^(footway|path|steps|pedestrian|cycleway)$/.test(hw)) { safe.push(mkSafe('bridge', t, pts)); return; }
      if (isTunnel && /^(footway|path|steps|pedestrian)$/.test(hw)) { safe.push(mkSafe('tunnel', t, pts)); return; }
      if (ROAD_RE.test(hw)) {
        if (isBridge || isTunnel) return; // ถนนลอยฟ้า/อุโมงค์ ไม่ได้ข้ามที่ระดับพื้น
        if (hw === 'service' && /^(parking_aisle|driveway|drive-through)$/.test(t.service || '')) return;
        var lanes = parseInt(t.lanes, 10) || 0;
        roads.push({ id: el.id, name: t['name:th'] || t.name || t.ref || '', hw: hw,
          major: MAJOR_RE.test(hw) || lanes >= 3, pts: pts });
      }
    });
    return { roads: roads, safe: safe };
  }
  function bestSafe(list, p, radius, minQ) {
    var best = null;
    list.forEach(function (s) {
      if (s.q < minQ) return;
      var d = Infinity;
      for (var i = 0; i < s.pts.length; i++) d = Math.min(d, dist(p, s.pts[i]));
      if (d > radius) return;
      if (!best || s.q > best.q || (s.q === best.q && d < best.d)) best = { type: s.type, signals: s.signals, q: s.q, d: d, s: s };
    });
    return best;
  }

  // วิเคราะห์ว่าเส้นทางช่วง p0..p1 ข้ามถนนตรงไหนบ้าง และแต่ละจุดมีทางข้ามที่ปลอดภัยไหม
  function analyzeRoute(route, osm, p0, p1) {
    var o = route.pts[0], i0 = idxAt(route, p0), i1 = Math.min(route.pts.length - 1, idxAt(route, p1) + 1);
    var R = [];
    for (var i = i0; i <= i1; i++) R.push(toXY(route.pts[i], o));
    var rb = bbox(R, 30), hits = [];
    osm.roads.forEach(function (rd) {
      var X = rd.pts.map(function (p) { return toXY(p, o); });
      if (!overlap(bbox(X, 0), rb)) return;
      for (var a = 0; a < R.length - 1; a++) {
        for (var b = 0; b < X.length - 1; b++) {
          var h = segHit(R[a], R[a + 1], X[b], X[b + 1]);
          if (!h) continue;
          var gi = i0 + a, prog = route.cum[gi] + h.t * (route.cum[gi + 1] - route.cum[gi]);
          // ข้ามจริง = ก่อนและหลังจุดตัด 15 ม. อยู่คนละฝั่งถนน และไม่ได้เดินเลียบไปบนถนนเส้นนั้น
          var A = toXY(pointAt(route, Math.max(0, prog - 15)), o), B = toXY(pointAt(route, Math.min(route.total, prog + 15)), o);
          var na = nearLine(A, X), nb = nearLine(B, X);
          if (na.d > 3 && nb.d > 3 && (na.side > 0) !== (nb.side > 0)) hits.push({ prog: prog, road: rd });
        }
      }
    });
    hits.sort(function (a, b) { return a.prog - b.prog; });
    var out = [];
    hits.forEach(function (h) {
      var last = out[out.length - 1];
      // รวมจุดตัดที่ใกล้กัน (เช่น ถนนสองเลนแยกฝั่ง) เป็นการข้ามครั้งเดียว
      if (last && (h.prog - last.prog < 14 || (h.road.name && h.road.name === last.name && h.prog - last.prog < 40))) {
        if (h.road.major) last.major = true;
        if (last.roadIds.indexOf(h.road.id) < 0) last.roadIds.push(h.road.id);
        if (!last.name) last.name = h.road.name;
        return;
      }
      out.push({ prog: h.prog, major: h.road.major, name: h.road.name, roadIds: [h.road.id] });
    });
    out.forEach(function (c) {
      c.ll = pointAt(route, c.prog);
      c.key = c.ll.lat.toFixed(4) + ',' + c.ll.lng.toFixed(4);
      c.safe = bestSafe(osm.safe, c.ll, CFG.crossingSafeRadius, c.major ? 2 : 1);
    });
    // ช่วงที่เส้นทางเดินเลียบถนนใหญ่ (ไม่มีทางเท้าแยกในแผนที่)
    var along = [], majors = osm.roads.filter(function (r) { return r.major; }).map(function (r) {
      return { r: r, X: r.pts.map(function (p) { return toXY(p, o); }) };
    });
    for (var pg = p0; pg <= p1 && majors.length; pg += 10) {
      var P = toXY(pointAt(route, pg), o), hit = null;
      for (var m = 0; m < majors.length && !hit; m++) if (nearLine(P, majors[m].X).d < 6) hit = majors[m].r;
      var lastA = along[along.length - 1];
      if (hit) { if (lastA && pg - lastA.to <= 10) lastA.to = pg; else along.push({ from: pg, to: pg, name: hit.name }); }
    }
    return { crossings: out, along: along.filter(function (a) { return a.to - a.from >= 30; }) };
  }
  function bbox(xy, pad) {
    var b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    xy.forEach(function (p) { b.x0 = Math.min(b.x0, p.x); b.y0 = Math.min(b.y0, p.y); b.x1 = Math.max(b.x1, p.x); b.y1 = Math.max(b.y1, p.y); });
    b.x0 -= pad; b.y0 -= pad; b.x1 += pad; b.y1 += pad; return b;
  }
  function overlap(a, b) { return a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1; }
  function routeBox(route, p0, p1, pad) {
    var s = 90, w = 180, n = -90, e = -180;
    for (var i = 0; i < route.pts.length; i++) {
      if (route.cum[i] < p0 - 50 || route.cum[i] > p1 + 50) continue;
      var p = route.pts[i];
      s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lng); e = Math.max(e, p.lng);
    }
    if (s > n) { var q = pointAt(route, p0); s = n = q.lat; w = e = q.lng; }
    return [s - pad, w - pad, n + pad, e + pad];
  }
  function inBox(p, b, margin) { return p.lat > b[0] + margin && p.lat < b[2] - margin && p.lng > b[1] + margin && p.lng < b[3] - margin; }

  function roadName(c) {
    var n = (c && c.name) || '';
    if (!n) return c && c.major ? 'ถนนใหญ่' : 'ถนน';
    if (/^(ถนน|ถ\.|ซอย|ซ\.|ทาง|สะพาน|แยก)/.test(n)) return n;
    if (/^[0-9]+$/.test(n)) return 'ทางหลวงหมายเลข ' + n;
    if (/^[A-Za-z]/.test(n)) return 'ถนน ' + n;
    return 'ถนน' + n;
  }
  function safeTypeTH(s) {
    if (!s) return 'จุดข้ามถนน';
    if (s.type === 'bridge') return 'สะพานลอย';
    if (s.type === 'tunnel') return 'ทางลอด';
    if (s.signals) return 'ทางม้าลายที่มีไฟสัญญาณ';
    return s.q >= 2 ? 'ทางม้าลาย' : 'จุดข้ามถนน';
  }
  function stopMsg(c) {
    var nm = roadName(c), s = c.safe;
    if (s && (s.type === 'bridge' || s.type === 'tunnel'))
      return 'หยุดก่อน ข้างหน้าเป็น' + nm + ' ให้ข้ามโดยใช้' + safeTypeTH(s) + ' ระวังบันได เมื่อพร้อมแตะปุ่มไปต่อ';
    if (s && s.signals)
      return 'หยุด! ข้างหน้าเป็น' + nm + ' ตรงนี้มีทางม้าลายและไฟสัญญาณ รอไฟคนข้ามเป็นสีเขียว ฟังเสียงรถให้แน่ใจ แล้วแตะปุ่มไปต่อ';
    if (s && s.q >= 2)
      return 'หยุด! ข้างหน้าเป็น' + nm + ' ข้ามที่ทางม้าลายตรงนี้ ฟังเสียงรถให้แน่ใจว่ารถหยุดแล้ว จึงแตะปุ่มไปต่อ';
    if (c.major)
      return 'หยุด! ข้างหน้าเป็น' + nm + ' ไม่มีทางม้าลายหรือสะพานลอยใกล้ ๆ ห้ามข้ามเอง โปรดขอให้คนรอบข้างช่วยพาข้าม';
    return 'หยุด! ข้างหน้าเป็น' + nm + ' ไม่มีทางม้าลาย ฟังเสียงรถซ้ายขวาให้ดี ถ้าไม่แน่ใจ ขอให้คนรอบข้างช่วยพาข้าม แล้วแตะปุ่มไปต่อ';
  }

  function planRoads() {
    if (!S || !S.route || S.roadBusy) return;
    var me = S, route = S.route, p0 = Math.max(0, S.progress - 20), p1 = Math.min(route.total, p0 + CFG.roadWindow);
    var box = routeBox(route, p0, p1, 0.0015); // ขยายขอบ ~160 ม. ไว้หาทางม้าลายทดแทน
    me.roadBusy = true;
    overpass(osmQuery(box)).then(function (j) {
      if (S !== me || me.route !== route) { me.roadBusy = false; return; }
      var osm = parseOsm(j), res = analyzeRoute(route, osm, p0, p1);
      me.osm = osm; me.osmBox = box; me.roadBusy = false; me.roadFail = 0;
      me.crossings = res.crossings; me.along = res.along;
      me.roadCoverTo = p1 >= route.total - 1 ? Infinity : p1;
      if (fixUnsafe()) return; // กำลังเปลี่ยนเส้นทางไปทางข้ามที่ปลอดภัย สรุปหลังได้เส้นทางใหม่
      if (!me.roadSummary) {
        me.roadSummary = true;
        var n = res.crossings.length, ok = res.crossings.filter(function (c) { return c.safe && c.safe.q >= 2; }).length;
        say(n ? 'ตรวจเส้นทางแล้ว ช่วงนี้ต้องข้ามถนน ' + n + ' จุด' + (ok ? ' มีทางม้าลายหรือสะพานลอย ' + ok + ' จุด' : '') +
          ' ระบบจะสั่งหยุดก่อนถึงถนนทุกครั้ง' : 'ตรวจเส้นทางแล้ว ช่วงนี้ไม่ต้องข้ามถนน', { level: 1, cooldown: 0 });
      }
    }).catch(function () {
      if (S !== me) return;
      me.roadBusy = false; me.roadFail++; me.roadRetryAt = Date.now() + 30000;
      if (me.roadFail === 1) say('โหลดข้อมูลทางม้าลายไม่สำเร็จ ระบบจะเตือนจากกล้องแทน ระวังเวลาข้ามถนน', { level: 2, cooldown: 0 });
    });
  }

  // จุดข้ามถนนใหญ่ที่ไม่มีทางม้าลาย → หาทางม้าลาย/สะพานลอยของถนนเส้นเดียวกันที่ใกล้ที่สุด แล้วเปลี่ยนเส้นทางผ่านจุดนั้น
  function fixUnsafe() {
    if (!S || !S.crossings || !S.osm) return false;
    for (var i = 0; i < S.crossings.length; i++) {
      var c = S.crossings[i];
      if (!c.major || c.safe || c.prog < S.progress - 5) continue;
      if (S.fixTried[c.key] && Date.now() - S.fixTried[c.key] < 60000) continue;
      S.fixTried[c.key] = Date.now();
      var alt = findAlternative(c, S.osm, S.route);
      if (!alt) { c.noAlt = true; continue; }
      say('อีก ' + meters(Math.max(0, c.prog - S.progress)) + ' เส้นทางเดิมต้องข้าม' + roadName(c) + ' ตรงที่ไม่มีทางม้าลาย ' +
        'ระบบจะพาไปข้ามที่' + safeTypeTH(alt.s) + ' ห่างจากจุดเดิม ' + meters(alt.d) + ' แทน', { level: 2, cooldown: 0 });
      S.vias = alt.via;
      loadRoute(true);
      return true; // แก้ทีละจุด แล้ววิเคราะห์ใหม่หลังได้เส้นทางใหม่
    }
    return false;
  }
  function findAlternative(c, osm, route) {
    var roads = osm.roads.filter(function (r) { return c.roadIds.indexOf(r.id) > -1 || (c.name && r.name === c.name); });
    if (!roads.length) return null;
    var best = null;
    osm.safe.forEach(function (s) {
      if (s.q < 2) return;
      var d = Infinity;
      for (var i = 0; i < s.pts.length; i++) d = Math.min(d, dist(c.ll, s.pts[i]));
      if (d > CFG.altCrossingRadius) return;
      var onRoad = Infinity; // ต้องเป็นจุดที่ข้ามถนนเส้นเดียวกันจริง
      roads.forEach(function (r) { onRoad = Math.min(onRoad, polyDistLL(s.center, r.pts)); });
      if (onRoad > 15) return;
      var score = d - (s.q >= 3 ? 30 : 0);
      if (!best || score < best.score) best = { s: s, d: d, score: score };
    });
    if (!best) return null;
    best.via = viaPoints(best.s, roads[0], pointAt(route, Math.max(0, c.prog - 15)));
    return best;
  }
  function viaPoints(s, road, before) { // ปลายทางข้ามฝั่งเดียวกับผู้ใช้ก่อน แล้วค่อยอีกฝั่ง
    if (!road || s.ends[0] === s.ends[1] || dist(s.ends[0], s.ends[1]) < 4) return [s.center];
    var o = before, X = road.pts.map(function (p) { return toXY(p, o); });
    var me = nearLine({ x: 0, y: 0 }, X).side > 0;
    var e0 = nearLine(toXY(s.ends[0], o), X).side > 0;
    return e0 === me ? [s.ends[0], s.ends[1]] : [s.ends[1], s.ends[0]];
  }
  function upcomingCrossing(maxD) {
    if (!S || !S.crossings) return null;
    for (var i = 0; i < S.crossings.length; i++) {
      var d = S.crossings[i].prog - S.progress;
      if (d >= -5 && d <= maxD) return S.crossings[i];
    }
    return null;
  }
  function roadAnnounce() {
    if (!S.crossings) return;
    for (var i = 0; i < S.crossings.length; i++) {
      var c = S.crossings[i], d = c.prog - S.progress;
      if (d < -10) continue;
      if (d > CFG.warnBeforeRoad + 20) break;
      var st = S.crossSpoken[c.key] || (S.crossSpoken[c.key] = {});
      if (d <= CFG.stopBeforeRoad && !st.stop) {
        st.stop = true;
        engageHold('road', stopMsg(c), { crossing: c });
      } else if (d <= CFG.warnBeforeRoad && d > CFG.stopBeforeRoad && !st.warn) {
        st.warn = true;
        var how = c.safe ? 'ข้ามที่' + safeTypeTH(c.safe) : (c.major ? 'ไม่มีทางม้าลาย ห้ามข้ามเอง' : 'ไม่มีทางม้าลาย ระวังรถ');
        say('อีก ' + meters(d) + ' จะถึง' + roadName(c) + ' ' + how + ' เตรียมหยุด', { level: 2, vibrate: 150, cooldown: 0 });
      }
    }
    // เดินเลียบถนนใหญ่
    for (var k = 0; k < S.along.length; k++) {
      var a = S.along[k];
      if (S.progress >= a.from - 10 && S.progress <= a.to) {
        say('ช่วงนี้เส้นทางอยู่ริม' + roadName({ name: a.name, major: true }) + ' เดินชิดขอบทางด้านในให้ห่างจากรถ',
          { level: 2, key: 'along', cooldown: 120000 });
        break;
      }
    }
  }

  // กล้องเห็นถนนที่มีรถอยู่ข้างหน้า (เรียกจาก AI ใน index.html)
  function cameraRoad() {
    if (!S || !S.pos || S.arrived) return;
    if (S.hold && S.hold.reason === 'road') return;
    if (Date.now() - S.lastCamRoad < 25000) return;
    S.lastCamRoad = Date.now();
    var up = upcomingCrossing(50);
    if (up && up.safe && up.safe.q >= 2) { // เส้นทางพามาที่ทางม้าลายอยู่แล้ว
      (S.crossSpoken[up.key] || (S.crossSpoken[up.key] = {})).stop = true;
      engageHold('road', stopMsg(up), { crossing: up });
      return;
    }
    engageHold('road', 'หยุด! กล้องเห็นถนนที่มีรถอยู่ข้างหน้า หยุดอยู่กับที่ก่อน กำลังหาทางข้ามที่ปลอดภัย', { crossing: up, source: 'camera' });
    var me = S;
    osmAround(S.pos).then(function (osm) {
      if (S !== me || !S.hold) return;
      if (!up && S.crossings && S.route) { // เส้นทางไม่ได้ให้ข้ามตรงนี้ → พากลับเข้าเส้นทาง
        var look = pointAt(S.route, Math.min(S.route.total, S.progress + 12));
        say('เส้นทางไม่ได้ให้ข้ามถนนตรงนี้ ทางที่ถูกอยู่' + dirTo(look) + ' หันไปทางนั้นแล้วแตะปุ่มไปต่อ', { level: 3, cooldown: 0 });
        return;
      }
      var c = nearestSafe(osm, S.pos, CFG.altCrossingRadius);
      if (!c) {
        say('ไม่พบทางม้าลายหรือสะพานลอยในระยะ ' + CFG.altCrossingRadius + ' เมตร ห้ามข้ามเอง โปรดขอให้คนรอบข้างช่วยพาข้ามถนน', { level: 3, cooldown: 0 });
        return;
      }
      if (c.d < 15) {
        say('คุณอยู่ใกล้' + safeTypeTH(c.s) + 'แล้ว ' + (c.s.signals ? 'รอไฟคนข้ามเป็นสีเขียว ' : '') +
          'ฟังเสียงรถให้แน่ใจว่ารถหยุดแล้วจึงข้าม แล้วแตะปุ่มไปต่อ', { level: 3, cooldown: 0 });
        return;
      }
      say(safeTypeTH(c.s) + 'ที่ใกล้ที่สุดอยู่' + dirTo(c.s.center) + ' ห่าง ' + meters(c.d) +
        ' ระบบกำลังเปลี่ยนเส้นทางให้ไปข้ามที่นั่น แตะปุ่มไปต่อเมื่อพร้อมเดิน', { level: 3, cooldown: 0 });
      var ends = c.s.ends.slice().sort(function (a, b) { return dist(S.pos, a) - dist(S.pos, b); });
      S.vias = c.s.pts.length > 1 && dist(ends[0], ends[1]) > 4 ? ends : [c.s.center];
      loadRoute(true);
    }).catch(function () {
      if (S === me) say('ค้นหาทางม้าลายไม่ได้ตอนนี้ ห้ามข้ามเอง โปรดขอความช่วยเหลือจากคนรอบข้าง', { level: 3, cooldown: 0 });
    });
  }
  function osmAround(pos) {
    if (S.osm && S.osmBox && inBox(pos, S.osmBox, 0.0012)) return Promise.resolve(S.osm);
    var d = 0.0035;
    return overpass(osmQuery([pos.lat - d, pos.lng - d, pos.lat + d, pos.lng + d])).then(parseOsm);
  }
  function nearestSafe(osm, pos, R) {
    var best = null;
    osm.safe.forEach(function (s) {
      if (s.q < 2) return;
      var d = Infinity;
      for (var i = 0; i < s.pts.length; i++) d = Math.min(d, dist(pos, s.pts[i]));
      if (d <= R && (!best || d < best.d)) best = { s: s, d: d };
    });
    return best;
  }

  /* =====================================================================
   * ตรวจจับ คน / สัตว์ / รถ / สิ่งของ จากกล้อง บนเครื่อง (TensorFlow.js COCO-SSD)
   * ===================================================================== */
  var DET = { model: null, loading: null };
  var CLS = {
    car: ['รถยนต์', 'veh'], motorcycle: ['มอเตอร์ไซค์', 'veh'], bus: ['รถบัส', 'veh'], truck: ['รถบรรทุก', 'veh'],
    train: ['รถไฟ', 'veh'], bicycle: ['จักรยาน', 'veh'],
    dog: ['สุนัข', 'animal'], horse: ['ม้า', 'animal'], cow: ['วัว', 'animal'], sheep: ['แกะ', 'animal'],
    elephant: ['ช้าง', 'animal'], bear: ['หมี', 'animal'], cat: ['แมว', 'pet'], bird: ['นก', 'pet'],
    person: ['คน', 'person'],
    knife: ['มีด', 'sharp'], scissors: ['กรรไกร', 'sharp'], 'baseball bat': ['ไม้', 'sharp'],
    bench: ['ม้านั่ง', 'obj'], chair: ['เก้าอี้', 'obj'], 'fire hydrant': ['หัวดับเพลิง', 'obj'],
    'potted plant': ['กระถางต้นไม้', 'obj'], suitcase: ['กระเป๋าเดินทาง', 'obj'], 'parking meter': ['เสา', 'obj'],
    'dining table': ['โต๊ะ', 'obj'], couch: ['โซฟา', 'obj'], bed: ['เตียง', 'obj'], refrigerator: ['ตู้เย็น', 'obj'],
    toilet: ['โถส้วม', 'obj'], tv: ['จอโทรทัศน์', 'obj'], umbrella: ['ร่ม', 'obj'], skateboard: ['สเก็ตบอร์ด', 'obj'],
    'sports ball': ['ลูกบอล', 'obj'], backpack: ['กระเป๋า', 'obj'],
    'traffic light': ['ไฟจราจร', 'sign'], 'stop sign': ['ป้ายหยุด', 'sign']
  };
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = res; s.onerror = function () { rej(new Error('load ' + src)); };
      document.head.appendChild(s);
    });
  }
  function loadModel() {
    if (DET.model) return Promise.resolve(DET.model);
    if (DET.loading) return DET.loading;
    DET.loading = (window.tf ? Promise.resolve() : loadScript(TFJS))
      .then(function () { return window.cocoSsd ? null : loadScript(COCO); })
      .then(function () { return window.cocoSsd.load({ base: 'lite_mobilenet_v2' }); })
      .then(function (m) { DET.model = m; return m; })
      .catch(function (e) { DET.loading = null; throw e; });
    return DET.loading;
  }
  function startDetector() {
    if (!S) return;
    var me = S;
    me.ui.det.textContent = '⏳ กำลังโหลดระบบตรวจจับ...';
    loadModel().then(function () {
      if (S !== me) return;
      me.ui.det.textContent = '👁 ตรวจจับ คน สัตว์ รถ สิ่งกีดขวาง: ทำงาน';
      say('ระบบตรวจจับคน สัตว์ รถ และสิ่งกีดขวางพร้อมแล้ว', { level: 0, cooldown: 0 });
      loop();
    }).catch(function () {
      if (S !== me) return;
      me.ui.det.textContent = '⚠ ระบบตรวจจับบนเครื่องใช้ไม่ได้';
      say('ระบบตรวจจับบนเครื่องใช้ไม่ได้ โปรดใช้ไม้เท้าขาวและระวังรอบตัวเป็นพิเศษ', { level: 2, cooldown: 0 });
    });
    function loop() {
      if (S !== me) return;
      var v = me.ui.video;
      if (document.hidden || !v.videoWidth || v.readyState < 2) { me.det.timer = setTimeout(loop, 400); return; }
      var t0 = Date.now();
      DET.model.detect(v, 12, 0.4).then(function (preds) {
        if (S !== me) return;
        try { judge(preds, v.videoWidth, v.videoHeight); } catch (e) { /* ignore */ }
        me.det.timer = setTimeout(loop, Math.max(40, CFG.detectMs - (Date.now() - t0)));
      }, function () { if (S === me) me.det.timer = setTimeout(loop, 1000); });
    }
  }
  function zoneWord(z) { return z === 'center' ? 'อยู่ข้างหน้า' : z === 'left' ? 'อยู่ทางซ้าย' : 'อยู่ทางขวา'; }
  function dodge(occ) {
    if (occ.left > 0.2 && occ.right > 0.2) return 'หยุดแล้วหาทางอื่น';
    return occ.left <= occ.right ? 'หลบไปทางซ้าย' : 'หลบไปทางขวา';
  }
  // จำขนาดวัตถุย้อนหลัง 2 วินาที เพื่อรู้ว่ากำลังเข้ามาใกล้ หรือจอดนิ่ง
  function track(D, k, it, now) {
    var h = (D.track[k] || []).filter(function (x) { return now - x.t < 2000; });
    h.push({ t: now, a: it.area }); D.track[k] = h;
    var f = h[0];
    return {
      growing: h.length >= 3 && it.area > f.a * 1.25,
      still: h.length >= 5 && now - f.t > 1200 && Math.abs(it.area - f.a) < f.a * 0.12
    };
  }
  function biggest(list, kind) {
    var b = null;
    list.forEach(function (it) { if (it.kind === kind && (!b || it.area > b.area)) b = it; });
    return b;
  }
  function judge(preds, W, H) {
    if (!S) return;
    var now = Date.now(), D = S.det, occ = { left: 0, center: 0, right: 0 }, items = [], newHits = {};
    preds.forEach(function (p) {
      var c = CLS[p['class']]; if (!c) return;
      var x = p.bbox[0] / W, y = p.bbox[1] / H, w = p.bbox[2] / W, h = p.bbox[3] / H;
      var cx = x + w / 2, area = w * h, bottom = y + h;
      var zone = cx < 0.36 ? 'left' : cx > 0.64 ? 'right' : 'center';
      if (x < 0.4 && x + w > 0.6) zone = 'center'; // ของกว้างคร่อมกลางภาพ = อยู่ตรงหน้า
      occ[zone] += area;
      var k = p['class'] + '|' + zone;
      newHits[k] = (D.hits[k] || 0) + 1;
      items.push({ cls: p['class'], th: c[0], kind: c[1], score: p.score, zone: zone, area: area, bottom: bottom, hits: newHits[k] });
    });
    D.hits = newHits;

    // ---- รถ: อันตรายที่สุด ----
    var vehs = items.filter(function (it) { return it.kind === 'veh'; });
    var v = biggest(items, 'veh');
    if (v) {
      D.lastVehAt = now;
      var tv = track(D, 'veh', v, now);
      var near = v.zone === 'center' ? (v.area > 0.035 || v.bottom > 0.8) : v.area > 0.14;
      var sure = v.score > 0.6 || v.hits >= 2;
      if (sure && (near || (tv.growing && v.area > 0.015))) {
        if (tv.still && !tv.growing) { // รถจอดนิ่งขวางทาง → บอกให้หลบ ไม่ต้องหยุดค้าง
          if (S.hold && S.hold.reason === 'camera') releaseHold(null);
          say('มี' + v.th + 'จอดขวาง' + zoneWord(v.zone) + ' ' + dodge(occ), { level: 2, key: 'veh-still', cooldown: 8000, vibrate: 200 });
        } else {
          var msg = 'หยุด! ' + (tv.growing ? v.th + 'กำลังเข้ามาใกล้ ' + zoneWord(v.zone) : 'มี' + v.th + zoneWord(v.zone));
          if (!S.hold) engageHold('camera', msg, { sayKey: 'veh-danger' });
          else say(msg, { level: 3, beep: 'danger', vibrate: [500, 150, 500], key: 'veh-danger', cooldown: 4000 });
        }
      } else if (sure && v.hits >= 2 && v.area > 0.01) {
        say('ระวัง มี' + v.th + zoneWord(v.zone), { level: 2, key: 'veh-' + v.zone, cooldown: 9000, vibrate: 120 });
      }
      if (vehs.length >= 2 && now - D.multiVehAt > 45000 && !S.hold) {
        D.multiVehAt = now;
        say('เห็นรถหลายคัน น่าจะอยู่ใกล้ถนน เดินชิดด้านในและระวังรถ', { level: 2, cooldown: 0 });
      }
    }
    if (S.hold && S.hold.reason === 'camera' && now - D.lastVehAt > 2500 && now - S.hold.since > 2000) {
      releaseHold('ไม่เห็นรถในกล้องแล้ว ฟังเสียงรอบตัวให้แน่ใจก่อนเดินต่อ', 2);
    }

    // ---- สัตว์ที่อาจทำร้าย ----
    var a = biggest(items, 'animal');
    if (a && (a.hits >= 2 || a.score > 0.65)) {
      if (a.zone === 'center' && a.area > 0.05) {
        say('ระวัง! มี' + a.th + 'อยู่ข้างหน้าใกล้มาก หยุดก่อน อย่าเข้าใกล้', { level: 3, beep: 'danger', vibrate: [400, 120, 400], key: 'animal-near', cooldown: 6000 });
      } else if (a.area > 0.015) {
        say('ระวัง มี' + a.th + zoneWord(a.zone) + ' อย่าเข้าใกล้', { level: 2, key: 'animal-' + a.zone, cooldown: 12000, vibrate: 200 });
      }
    }
    var pet = biggest(items, 'pet');
    if (pet && pet.hits >= 2 && pet.zone === 'center' && pet.area > 0.06) {
      say('มี' + pet.th + 'อยู่ข้างหน้า ระวังสะดุด', { level: 2, key: 'pet', cooldown: 15000 });
    }

    // ---- ของมีคม ----
    var sh = biggest(items, 'sharp');
    if (sh && sh.hits >= 2) {
      say('ระวัง! มี' + sh.th + zoneWord(sh.zone) + ' อย่าเข้าใกล้', { level: 3, beep: 'danger', key: 'sharp', cooldown: 10000, vibrate: [300, 100, 300] });
    }

    // ---- คน ----
    var pp = biggest(items, 'person');
    if (pp && pp.zone === 'center' && (pp.hits >= 2 || pp.score > 0.7)) {
      var tp = track(D, 'person', pp, now);
      if (pp.area > 0.12 || (pp.bottom > 0.85 && pp.area > 0.06)) {
        say('มีคนอยู่ข้างหน้าใกล้มาก ชะลอ แล้ว' + dodge(occ), { level: 2, key: 'person-near', cooldown: 6000, vibrate: 150 });
      } else if (tp.growing && pp.area > 0.03) {
        say('มีคนเดินสวนมา ' + dodge(occ), { level: 2, key: 'person-come', cooldown: 10000 });
      }
    }

    // ---- สิ่งกีดขวาง ----
    items.forEach(function (it) {
      if (it.kind !== 'obj' || it.zone !== 'center' || it.hits < 2) return;
      if (it.bottom > 0.85 && it.area > 0.15) {
        say('หยุด! มี' + it.th + 'อยู่ตรงหน้า ' + dodge(occ), { level: 3, beep: 'danger', key: 'obj-near', cooldown: 5000, vibrate: [300, 100, 300] });
      } else if (it.bottom > 0.6 && it.area > 0.05) {
        say('มี' + it.th + 'ขวางอยู่ข้างหน้า ' + dodge(occ), { level: 2, key: 'obj-' + it.cls, cooldown: 8000, vibrate: 150 });
      }
    });

    // ---- ไฟจราจร / ป้ายหยุด = ใกล้ทางแยก ----
    var sg = biggest(items, 'sign');
    if (sg && sg.hits >= 2) {
      say('ข้างหน้ามี' + sg.th + ' แสดงว่าใกล้ถนนหรือทางแยก ระวังรถ', { level: 2, key: 'sign', cooldown: 45000 });
    }
  }

  /* ---------- หยุดรอ (สั่งหยุดเพราะรถ หรือถึงถนน) ---------- */
  function engageHold(reason, msg, extra) {
    if (!S) return;
    S.hold = Object.assign({ reason: reason, since: Date.now() }, extra || {});
    S.ui.stopMsg.textContent = msg;
    S.ui.go.style.display = reason === 'road' ? 'block' : 'none';
    S.ui.stopBox.style.display = 'flex';
    say(msg, { level: 3, beep: 'danger', vibrate: [500, 150, 500, 150, 500], cooldown: 0, key: (extra && extra.sayKey) || 'hold-' + reason });
  }
  function releaseHold(msg, lvl) {
    if (!S || !S.hold) return;
    S.hold = null;
    S.ui.stopBox.style.display = 'none';
    if (msg) say(msg, { level: lvl == null ? 2 : lvl, cooldown: 0 });
  }

  /* ---------- เข็มทิศ ---------- */
  function screenAngle() { return (screen.orientation && screen.orientation.angle) || window.orientation || 0; }
  function pushHeading(h, src) {
    if (h == null || isNaN(h)) return;
    var r = h * D2R, k = 0.2; // low-pass บนเวกเตอร์ เพื่อไม่ให้ลูกศรสั่น
    S.hs = S.hs * (1 - k) + Math.sin(r) * k;
    S.hc = S.hc * (1 - k) + Math.cos(r) * k;
    S.heading = (Math.atan2(S.hs, S.hc) / D2R + 360) % 360;
    S.headingSrc = src;
  }
  function startCompass() {
    S.onOri = function (e) {
      if (!S) return;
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
    var D = window.DeviceOrientationEvent; // iOS ต้องขอสิทธิ์ภายในการกดปุ่ม
    if (D && typeof D.requestPermission === 'function') return D.requestPermission().catch(function () { return 'denied'; });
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
      '#lfaArDet{font-size:.85rem;opacity:.85;margin-top:4px}' +
      '#lfaArStage{position:absolute;left:0;right:0;bottom:150px;top:30%;display:flex;align-items:flex-end;justify-content:center;perspective:520px;pointer-events:none}' +
      '#lfaArArrow{width:200px;height:200px;transform-origin:50% 60%;transition:transform .25s linear;filter:drop-shadow(0 6px 10px #000a)}' +
      '#lfaArHint{position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom) + 112px);text-align:center;font-size:1.2rem;font-weight:700;text-shadow:0 2px 6px #000;padding:0 12px}' +
      '#lfaArSaid{position:absolute;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom) + 150px);font-size:1rem;font-weight:700;padding:6px 10px;border-radius:10px;background:#000a;text-align:center}' +
      '#lfaArSaid:empty{display:none}#lfaArSaid.l2{background:#92400ee6}#lfaArSaid.l3{background:#b91c1ce6;font-size:1.2rem}' +
      '#lfaArBar{position:absolute;left:0;right:0;bottom:0;display:flex;gap:10px;padding:12px 12px calc(env(safe-area-inset-bottom) + 12px);background:linear-gradient(#0000,#000d)}' +
      '#lfaArBar button{flex:1;min-height:60px;border:0;border-radius:16px;font-size:1.05rem;font-weight:800;color:#fff;background:#5b21b6}' +
      '#lfaArBar button.stop{background:#b91c1c}#lfaArBar button.alt{background:#334155}' +
      '#lfaArWarn{position:absolute;left:12px;right:12px;top:30%;background:#000c;border:2px solid #facc15;border-radius:14px;padding:10px 12px;font-size:1rem;display:none}' +
      '#lfaArStopBox{position:absolute;left:10px;right:10px;top:24%;bottom:190px;z-index:6;display:none;flex-direction:column;align-items:center;justify-content:center;gap:12px;' +
      'background:#b91c1cf0;border:4px solid #fff;border-radius:22px;padding:16px;text-align:center}' +
      '#lfaArStopIcon{font-size:3.2rem;font-weight:900;line-height:1}' +
      '#lfaArStopMsg{font-size:1.25rem;font-weight:800;line-height:1.4}' +
      '#lfaArGo{width:100%;min-height:72px;border:0;border-radius:16px;font-size:1.3rem;font-weight:900;color:#052e16;background:#4ade80}' +
      '</style>' +
      '<video playsinline muted autoplay aria-hidden="true"></video>' +
      '<div id="lfaArTop"><div id="lfaArInstr">กำลังเตรียมการนำทาง...</div><div id="lfaArSub"></div><div id="lfaArDet"></div></div>' +
      '<div id="lfaArStage"><svg id="lfaArArrow" viewBox="0 0 200 200" aria-hidden="true">' +
      '<path d="M100 8 L178 120 L124 120 L124 190 L76 190 L76 120 L22 120 Z" fill="#22c55e" stroke="#fff" stroke-width="8" stroke-linejoin="round"/></svg></div>' +
      '<div id="lfaArSaid" aria-hidden="true"></div>' +
      '<div id="lfaArHint"></div>' +
      '<div id="lfaArWarn"></div>' +
      '<div id="lfaArStopBox"><div id="lfaArStopIcon">✋ หยุด</div><div id="lfaArStopMsg"></div>' +
      '<button type="button" id="lfaArGo">✅ ไปต่อ</button></div>' +
      '<div id="lfaArBar">' +
      '<button type="button" class="alt" id="lfaArRepeat">🔊 พูดซ้ำ</button>' +
      '<button type="button" class="alt" id="lfaArMute">🔔 เสียงบอกทาง: เปิด</button>' +
      '<button type="button" class="stop" id="lfaArStop">✕ หยุดนำทาง</button>' +
      '</div>';
    document.body.appendChild(el);
    var q = function (s) { return el.querySelector(s); };
    return {
      root: el, video: q('video'), instr: q('#lfaArInstr'), sub: q('#lfaArSub'), det: q('#lfaArDet'),
      arrow: q('#lfaArArrow'), hint: q('#lfaArHint'), warn: q('#lfaArWarn'), said: q('#lfaArSaid'),
      stopBox: q('#lfaArStopBox'), stopMsg: q('#lfaArStopMsg'), go: q('#lfaArGo'),
      repeat: q('#lfaArRepeat'), mute: q('#lfaArMute'), stop: q('#lfaArStop')
    };
  }
  function showWarn(msg) {
    if (!S) return;
    S.ui.warn.textContent = msg; S.ui.warn.style.display = msg ? 'block' : 'none';
  }

  /* ---------- วงจรหลัก ---------- */
  function currentStepInfo() {
    var r = S.route;
    for (var i = 0; i < r.steps.length; i++) if (r.steps[i].at > S.progress + 3) return r.steps[i];
    return null;
  }

  function onPosition(pos) {
    if (!S) return;
    var c = pos.coords;
    S.pos = { lat: c.latitude, lng: c.longitude, acc: c.accuracy };
    if (S.headingSrc !== 'compass' && typeof c.heading === 'number' && !isNaN(c.heading) && (c.speed || 0) > 0.7) {
      pushHeading(c.heading, 'gps');
    }
    if (!S.gpsWarned && c.accuracy > 35) {
      S.gpsWarned = true;
      say('สัญญาณ GPS ยังไม่แม่นยำ ระยะที่บอกอาจคลาดเคลื่อน ระวังเป็นพิเศษ', { level: 2, cooldown: 0 });
    }
    if (!S.route) {
      if (!S.rerouting) loadRoute(false);
      return;
    }
    var pr = project(S.route, S.pos, S.idx);
    S.idx = pr.idx; S.progress = pr.prog;

    // ผ่านจุดแวะ (ทางม้าลาย/สะพานลอย) แล้ว
    while (S.vias.length && dist(S.pos, S.vias[0]) < 20) S.vias.shift();

    // ถึงปลายทาง
    var toEnd = dist(S.pos, S.dest);
    if (!S.arrived && toEnd < 18) {
      S.arrived = true;
      releaseHold(null);
      S.ui.instr.textContent = 'ถึงปลายทางแล้ว';
      S.ui.sub.textContent = S.dest.name || '';
      say('ถึงปลายทางแล้ว ' + (S.dest.name || ''), { level: 2, force: true, vibrate: [300, 100, 300] });
      return;
    }

    // ข้ามถนนไปแล้ว → ปลดการหยุด
    if (S.hold && S.hold.reason === 'road' && S.hold.crossing && S.progress > S.hold.crossing.prog + 12) {
      releaseHold('ข้ามถนนแล้ว นำทางต่อ', 1);
    }

    // ออกนอกเส้นทาง (เผื่อความคลาดเคลื่อนของ GPS)
    var offLimit = Math.min(60, Math.max(35, (c.accuracy || 0) * 1.2));
    if (pr.d > offLimit) {
      S.offCount++;
      if (S.offCount >= 2 && Date.now() - S.lastReroute > 15000 && !S.rerouting) {
        S.lastReroute = Date.now();
        S.vias = [];
        say('คุณออกนอกเส้นทาง หยุดก่อน กำลังหาเส้นทางใหม่', { level: 2, cooldown: 0, vibrate: 200 });
        loadRoute(true);
      }
    } else S.offCount = 0;

    // โหลดข้อมูลถนนช่วงถัดไป
    if (!S.roadBusy && ((S.roadCoverTo && S.progress > S.roadCoverTo - 700) || (S.roadRetryAt && Date.now() > S.roadRetryAt))) {
      S.roadRetryAt = 0; planRoads();
    }

    roadAnnounce();
    if (!S.hold) announceSteps();
  }

  function announceSteps() {
    var next = currentStepInfo();
    if (!next) return;
    var d = next.at - S.progress, key = next.at + '|' + next.text;
    var st = S.stepSpoken[key] || (S.stepSpoken[key] = {});
    var isArrive = next.type === 'arrive';
    if (d <= 20 && !st.near) {
      st.near = st.mid = st.far = true;
      say(isArrive ? 'ใกล้ถึงปลายทางแล้ว' : next.text + ' ตอนนี้', { level: 1, cooldown: 0, interrupt: true, vibrate: [200, 80, 200] });
    } else if (d <= 60 && d > 20 && !st.mid) {
      st.mid = st.far = true;
      say('อีก ' + meters(d) + ' ' + next.text, { level: 1, cooldown: 0, vibrate: 120 });
    } else if (d > 60 && !st.far && next.len > 90) {
      st.far = true;
      say('อีก ' + meters(d) + ' ' + next.text, { level: 1, cooldown: 0 });
    } else if (d > 80 && Date.now() - V.lastNavAt > 45000) {
      // ทางตรงยาว ๆ บอกเป็นระยะว่ายังมาถูกทาง
      say('มาถูกทางแล้ว เดินตรงต่อไป อีก ' + meters(d) + ' ' + next.text, { level: 1, key: 'reassure', cooldown: 45000 });
    }
  }

  function loadRoute(isReroute) {
    if (!S || !S.pos) return;
    var me = S;
    me.rerouting = true;
    fetchRoute(me.pos, me.dest, me.vias).then(function (rt) {
      if (S !== me) return;
      me.route = rt; me.idx = 0; me.progress = 0; me.stepSpoken = {}; me.rerouting = false; me.offCount = 0;
      me.crossings = null; me.along = []; me.roadCoverTo = 0;
      showWarn('');
      if (!me.startedSpeech) {
        me.startedSpeech = true;
        var s1 = rt.steps[1];
        say('ได้เส้นทางแล้ว ระยะทาง ' + meters(rt.total) +
          (s1 && s1.type !== 'arrive' ? ' จากนั้นอีก ' + meters(s1.at) + ' ' + s1.text : ''), { level: 1, force: true });
      } else if (isReroute) {
        say('ได้เส้นทางใหม่แล้ว ระยะทาง ' + meters(rt.total), { level: 1, force: true });
      }
      planRoads();
    }).catch(function () {
      if (S !== me) return;
      me.rerouting = false;
      showWarn('หาเส้นทางเดินเท้าไม่สำเร็จ ตรวจสอบอินเทอร์เน็ต แล้วระบบจะลองใหม่เอง');
      say('หาเส้นทางไม่สำเร็จ กำลังลองใหม่', { level: 2, key: 'route-fail', cooldown: 20000 });
      if (me.vias.length) me.vias = []; // จุดแวะอาจเป็นต้นเหตุ ลองแบบไม่มีจุดแวะ
      setTimeout(function () { if (S === me && me.pos && !me.rerouting) loadRoute(isReroute); }, 8000);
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
      var t = next.type === 'arrive' ? 'ถึงปลายทาง' : next.text;
      if (S.ui.instr.textContent !== t) S.ui.instr.textContent = t;
      S.ui.sub.textContent = 'อีก ' + meters(Math.max(0, next.at - S.progress)) + ' · เหลือทั้งหมด ' + meters(remain) +
        (S.dest.name ? ' · ' + S.dest.name : '');
    }
    var path = S.ui.arrow.querySelector('path');
    if (S.hold) { path.setAttribute('fill', '#ef4444'); S.ui.hint.textContent = '✋ หยุดรอก่อน'; return; }

    if (S.heading == null) {
      S.ui.arrow.style.transform = 'rotateX(55deg) rotateZ(0deg)';
      S.ui.hint.textContent = 'เดินไปข้างหน้าสักครู่ เพื่อให้ระบบรู้ทิศที่คุณหันหน้าไป';
      return;
    }
    var rel = angDiff(brg, S.heading);
    S.ui.arrow.style.transform = 'rotateX(55deg) rotateZ(' + rel.toFixed(1) + 'deg)';
    var ok = Math.abs(rel) < 20;
    path.setAttribute('fill', ok ? '#22c55e' : '#f59e0b');
    S.ui.hint.textContent = ok ? 'ถูกทางแล้ว เดินตรงไปได้' : relWords(rel);

    // พูดบอกให้หันเมื่อหันผิดทาง (ไม่ถี่เกินไป และไม่พูดทับคำเตือน)
    if (!ok && Math.abs(rel) > 45 && Date.now() - S.lastAlignSay > 6000 && !V.cur) {
      S.lastAlignSay = Date.now();
      say(relWords(rel), { level: 1, key: 'align', cooldown: 6000 });
    }
  }

  /* ---------- เริ่ม / หยุด ---------- */
  function start(dest) {
    if (S) return;
    if (!dest || typeof dest.lat !== 'number' || typeof dest.lng !== 'number' || isNaN(dest.lat) || isNaN(dest.lng)) {
      alert('ยังไม่ได้เลือกปลายทาง กรุณาค้นหาสถานที่แล้วกด "เส้นทาง" ก่อน');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !('geolocation' in navigator)) {
      alert('อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับกล้องหรือตำแหน่ง ลองใช้ Chrome (Android) หรือ Safari (iPhone) ผ่าน HTTPS');
      return;
    }
    unlockAudio(); // ต้องอยู่ในจังหวะที่ผู้ใช้กดปุ่ม ไม่งั้น iPhone จะไม่ยอมพูดเองภายหลัง
    S = newSession(dest);
    S.ui = buildUI();
    S.ui.stop.onclick = stop;
    S.ui.go.onclick = function () {
      if (!S || !S.hold) return;
      var road = S.hold.reason === 'road';
      releaseHold(road ? 'ไปต่อได้ ข้ามอย่างระมัดระวัง ระบบยังคอยเตือนเรื่องรถให้อยู่' : 'ไปต่อ', 2);
    };
    S.ui.repeat.onclick = function () {
      var t = (S.hold ? S.ui.stopMsg.textContent + ' ' : '') +
        (S.ui.instr.textContent + ' ' + S.ui.sub.textContent).replace(/[·•|]/g, ' ');
      var w = window.LFA_LAST_WARNING; // คำเตือนล่าสุด (ไม่เกิน 20 วินาที) อ่านก่อนข้อความนำทาง
      if (w && Date.now() - w.at < 20000 && t.indexOf(w.text) < 0) t = w.text + ' ' + t;
      say(t, { level: 2, force: true, cooldown: 0 });
    };
    S.ui.mute.onclick = function () {
      V.muted = !V.muted;
      S.ui.mute.textContent = V.muted ? '🔕 เสียงบอกทาง: ปิด' : '🔔 เสียงบอกทาง: เปิด';
      if (V.muted && V.cur && V.cur.level < 2) silence();
      if (V.muted) say('ปิดเสียงบอกทาง แต่คำเตือนอันตรายยังพูดอยู่', { level: 2, force: true, cooldown: 0 });
    };
    document.body.style.overflow = 'hidden';
    say('เริ่มนำทางไป ' + (dest.name || 'ปลายทาง') + ' ระบบจะบอกทางและเตือนอันตรายให้เอง โปรดใช้ไม้เท้าขาวคู่กันเสมอ',
      { level: 1, force: true, cooldown: 0 });

    loadModel().catch(function () { /* แจ้งตอนเปิดกล้อง */ }); // เริ่มโหลดระบบตรวจจับคู่ขนาน

    askCompassPermission().then(function (perm) {
      if (!S) return;
      if (perm === 'granted') startCompass();
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    }).then(function (stream) {
      if (!S || !stream) { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      S.stream = stream;
      S.ui.video.srcObject = stream;
      S.ui.video.play().catch(function () { /* ignore */ });
      startDetector();
    }).catch(function (e) {
      if (!S) return;
      showWarn(e && e.name === 'NotAllowedError'
        ? 'ไม่ได้อนุญาตกล้อง ยังนำทางด้วยเสียงได้ แต่จะเตือนสิ่งกีดขวางไม่ได้'
        : 'เปิดกล้องไม่ได้ ยังนำทางด้วยเสียงได้ แต่จะเตือนสิ่งกีดขวางไม่ได้');
      say('เปิดกล้องไม่ได้ ระบบจะเตือนสิ่งกีดขวางไม่ได้ โปรดใช้ไม้เท้าขาวและระวังเป็นพิเศษ', { level: 2, cooldown: 0 });
    });

    S.watchId = navigator.geolocation.watchPosition(onPosition, function (err) {
      if (!S) return;
      var denied = err && err.code === 1;
      showWarn(denied ? 'ไม่ได้อนุญาตตำแหน่ง ไม่สามารถนำทางได้ กรุณาอนุญาตตำแหน่งในเบราว์เซอร์'
        : 'ยังจับสัญญาณ GPS ไม่ได้ ลองออกไปที่โล่ง');
      say(denied ? 'ไม่ได้อนุญาตตำแหน่ง ระบบนำทางไม่ได้' : 'ยังจับสัญญาณ GPS ไม่ได้', { level: 2, key: 'gps-err', cooldown: 30000 });
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });

    if (navigator.wakeLock && navigator.wakeLock.request) {
      navigator.wakeLock.request('screen').then(function (w) { if (S) S.wake = w; else w.release(); }).catch(function () { /* ignore */ });
    }
    document.addEventListener('keydown', onKey, true);
    S.raf = requestAnimationFrame(frame);
    try { window.dispatchEvent(new CustomEvent('lfa-ar-start')); } catch (e) { /* ignore */ }
  }
  function onKey(e) { if (e.key === 'Escape') stop(); }

  function stop() {
    if (!S) return;
    var s = S; S = null;
    cancelAnimationFrame(s.raf);
    clearTimeout(s.det.timer);
    if (s.watchId != null) navigator.geolocation.clearWatch(s.watchId);
    if (s.stream) s.stream.getTracks().forEach(function (t) { t.stop(); });
    if (s.wake) { try { s.wake.release(); } catch (e) { /* ignore */ } }
    if (s.onOri) {
      window.removeEventListener('deviceorientationabsolute', s.onOri, true);
      window.removeEventListener('deviceorientation', s.onOri, true);
    }
    document.removeEventListener('keydown', onKey, true);
    if (s.ui && s.ui.root) s.ui.root.remove();
    document.body.style.overflow = '';
    silence();
    if (window.LFA_TTS && window.LFA_TTS.stop) window.LFA_TTS.stop();
  }

  window.LFA_AR = {
    version: 2,
    start: start,
    stop: stop,
    say: say,                       // ให้สคริปต์อื่นพูดผ่านระบบลำดับความสำคัญเดียวกัน
    cameraRoad: cameraRoad,         // กล้องเห็นถนนที่มีรถ
    isActive: function () { return !!S; },
    preload: function () { return loadModel().catch(function () { /* ignore */ }); },
    _test: { segHit: segHit, parseOsm: parseOsm, analyzeRoute: analyzeRoute, findAlternative: findAlternative, stopMsg: stopMsg, judge: judge }
  };
})();
