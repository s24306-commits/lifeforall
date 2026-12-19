(function () {
  var FRAMES = 4;        // ถ่าย 4 ทิศ
  var GAP = 4500;        // เวลาให้หมุนตัวต่อทิศ (มิลลิวินาที)
  var running = false;

  var Q = 'คุณช่วยนำทางคนตาบอด ดูภาพจากกล้อง หาทางออกหรือช่องทางเดินใกล้ตัว ' +
    'ตอบเป็นบรรทัดเดียวในรูปแบบนี้เท่านั้น ห้ามมีข้อความอื่น: ' +
    'ทางออก=<ประตู|ทางเดิน|ทางลาด|บันได|ผนังตัน|ภาพไม่ชัด>; ทิศ=<ซ้าย|หน้า|ขวา|->; ระยะ=<ตัวเลขเมตร>';

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function say(t) {
    try {
      if (window.LFA_TTS && window.LFA_TTS.speak) { window.LFA_TTS.speak(t, { interrupt: true }); return; }
    } catch (e) {}
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(t); u.lang = 'th-TH';
      speechSynthesis.speak(u);
    } catch (e) {}
  }

  // รอให้พูดจบ (ถ้าไม่รู้สถานะ ให้รอตามความยาวข้อความ)
  async function sayWait(t) {
    say(t);
    await sleep(1500);
    var n = 0;
    while (window.LFA_TTS && window.LFA_TTS.isBusy && window.LFA_TTS.isBusy() && n < 60) {
      await sleep(250); n++;
    }
    if (!(window.LFA_TTS && window.LFA_TTS.isBusy)) await sleep(Math.min(9000, t.length * 90));
  }

  function beep() {
    try {
      var C = window.AudioContext || window.webkitAudioContext;
      var ctx = new C(), o = ctx.createOscillator();
      o.frequency.value = 880; o.connect(ctx.destination); o.start();
      setTimeout(function () { o.stop(); ctx.close(); }, 180);
    } catch (e) {}
    if (navigator.vibrate) navigator.vibrate(150);
  }

  function grab(video) {
    var w = 640, h = Math.round(w * (video.videoHeight || 480) / (video.videoWidth || 640));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(video, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.7).split(',')[1];
  }

  function pick(re, s) { var m = re.exec(s || ''); return m ? m[1].trim() : ''; }

  // แปลงมุมเป็นคำพูด (เทียบกับทิศที่ผู้ใช้หันอยู่ตอนนี้)
  function dirWord(k, within) {
    var w = within === 'ซ้าย' ? -35 : within === 'ขวา' ? 35 : 0;
    var off = ((90 * k + w) - 90 * (FRAMES - 1) + 720) % 360;
    if (off <= 45 || off >= 315) return 'ข้างหน้า';
    if (off < 135) return 'ทางขวา';
    if (off <= 225) return 'ด้านหลัง';
    return 'ทางซ้าย';
  }

  window.lfaLookAround = async function (dest) {
    if (running) return;
    running = true;
    var stream = null, video = null, jobs = [];
    try {
      await sayWait('ก่อนเริ่มเดิน กรุณายืนนิ่ง ยกโทรศัพท์ระดับอก แล้วหมุนตัวไปทางขวาช้า ๆ ทีละประมาณหนึ่งในสี่รอบ ได้ยินเสียงติ๊ดให้หยุดนิ่ง');

      if (!window.LFA_VISION_ASK) throw new Error('no vision');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      video = document.createElement('video');
      video.setAttribute('playsinline', ''); video.muted = true; video.srcObject = stream;
      await video.play();
      await sleep(800);

      for (var k = 0; k < FRAMES; k++) {
        beep();
        await sleep(1200);                       // ให้ถือนิ่งก่อนถ่าย
        (function (kk, img) {
          jobs.push(
            window.LFA_VISION_ASK(img, 'image/jpeg', Q)
              .then(function (res) { return { k: kk, text: String(res || '') }; })
              .catch(function () { return { k: kk, text: '' }; })
          );
        })(k, grab(video));
        if (k < FRAMES - 1) { say('หมุนตัวไปทางขวา'); await sleep(GAP); }
      }
      stream.getTracks().forEach(function (t) { t.stop() });
      stream = null;

      await sayWait('กำลังดูรอบตัว รอสักครู่');
      var results = await Promise.all(jobs);

      var best = null, stairs = null, rank = { 'ประตู': 1, 'ทางเดิน': 2, 'ทางลาด': 3 };
      results.forEach(function (r) {
        var kind = pick(/ทางออก=([^;]+)/, r.text), dir = pick(/ทิศ=([^;]+)/, r.text);
        var dist = parseFloat(pick(/ระยะ=([0-9.]+)/, r.text)) || 99;
        if (kind === 'บันได') stairs = stairs || dirWord(r.k, dir);
        if (rank[kind]) {
          var item = { kind: kind, where: dirWord(r.k, dir), dist: dist };
          if (!best || rank[kind] < rank[best.kind] || (rank[kind] === rank[best.kind] && dist < best.dist)) best = item;
        }
      });

      var msg;
      if (best && best.kind === 'ประตู') msg = 'ดูเหมือนมีประตูอยู่' + best.where + ' ให้ออกทางประตูก่อน';
      else if (best) msg = 'ดูเหมือนมี' + best.kind + 'อยู่' + best.where + ' ให้ไปทางนั้นก่อน';
      else msg = 'ยังไม่เห็นทางออกชัดเจน ให้เดินช้า ๆ และระวังกำแพงหรือสิ่งกีดขวาง';
      if (stairs) msg += ' ระวังบันไดอยู่' + stairs;
      msg += ' กรุณาใช้ไม้เท้าและฟังเสียงรอบตัวด้วย';
      await sayWait(msg);
    } catch (e) {
      await sayWait('มองรอบตัวด้วยกล้องไม่ได้ กรุณาระวังเป็นพิเศษ');
    } finally {
      if (stream) stream.getTracks().forEach(function (t) { t.stop() });
      running = false;
      if (window.LFA_AR && window.LFA_AR.start) window.LFA_AR.start(dest);
    }
  };
})();
