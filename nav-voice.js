(function () {
  let steps = [], idx = 0, endPt = null, path = [];
  let watchId = null, wakeLock = null, lastText = '';
  let offCount = 0, onOffRoute = null, said = {};

  // พูดออกเสียง (ใช้เสียงของเครื่อง ตอบทันที)
  function speak(text) {
    lastText = text;
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'th-TH';
    speechSynthesis.speak(u);
  }

  // วัดระยะห่างระหว่าง 2 จุด (หน่วยเมตร)
  function dist(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const x = Math.sin(dLat / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  // วัดว่าเราอยู่ห่างจากเส้นทางกี่เมตร
  function distToPath(p) {
    if (path.length < 2) return 0;
    const k = Math.cos(p.lat * Math.PI / 180);
    let best = Infinity;
    for (let i = 0; i < path.length - 1; i++) {
      const A = path[i], B = path[i + 1];
      const ax = (A.lng - p.lng) * k * 111320, ay = (A.lat - p.lat) * 111320;
      const bx = (B.lng - p.lng) * k * 111320, by = (B.lat - p.lat) * 111320;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  }

  // ทำงานทุกครั้งที่ตำแหน่งเปลี่ยน
  function onPos(pos) {
    if (pos.coords.accuracy > 50) return; // GPS ยังไม่แม่น ข้ามไปก่อน
    const me = { lat: pos.coords.latitude, lng: pos.coords.longitude };

    // ถึงที่หมายแล้ว
    if (dist(me, endPt) < 20) {
      speak('ถึงที่หมายแล้ว');
      stop(false);
      return;
    }

    // เดินออกนอกเส้นทาง (เช็ก 3 ครั้งติดกันกันพลาด)
    if (distToPath(me) > 40) {
      offCount++;
      if (offCount >= 3) {
        offCount = 0;
        speak('คุณเดินออกนอกเส้นทาง กำลังหาทางใหม่');
        if (onOffRoute) onOffRoute(me);
        return;
      }
    } else {
      offCount = 0;
    }

    // บอกขั้นตอนถัดไป
    const s = steps[idx];
    if (!s) return;
    const d = dist(me, s);
    if (d <= 15) {
      speak('ตอนนี้ ' + s.text);
      idx++;
    } else if (d <= 50 && !said[idx]) {
      said[idx] = true;
      speak('อีก 50 เมตร ' + s.text);
    }
  }

  async function start(opts) {
    stop(false);
    steps = opts.steps;
    endPt = opts.end;
    path = opts.path || [];
    onOffRoute = opts.onOffRoute || null;
    idx = 1; said = {}; offCount = 0;
    speak('เริ่มนำทาง ' + steps[0].text); // ต้องเริ่มจากการกดปุ่ม ไม่งั้นมือถือบางเครื่องไม่ยอมพูด
    watchId = navigator.geolocation.watchPosition(
      onPos,
      () => speak('หาตำแหน่งไม่ได้ กรุณาเปิดตำแหน่งในเครื่อง'),
      { enableHighAccuracy: true, maximumAge: 1000 }
    );
    try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  }

  function stop(say) {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
    if (say !== false) speak('หยุดนำทางแล้ว');
  }

  function repeat() { if (lastText) speak(lastText); }

  window.NavVoice = { start, stop, repeat };
})();
