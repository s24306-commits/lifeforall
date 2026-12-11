/**
 * LIFE FOR ALL — กล้องอ่านภาษามือ (สอนท่าเอง)
 * - ตรวจจับจุดบนมือด้วย MediaPipe Hand Landmarker ในเบราว์เซอร์ ภาพไม่ถูกส่งออกจากเครื่อง
 * - เทียบท่าที่ทำกับตัวอย่างที่ผู้ใช้บันทึกไว้ (DTW + ตัวอย่างใกล้ที่สุด)
 * - รู้จักเฉพาะคำที่สอนไว้ ไม่ใช่ล่ามภาษามือ
 */
(function () {
  'use strict';

  const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  const KEY = 'lfa_signs_v1';
  const KEY_TH = 'lfa_signs_threshold';
  const SEQ_LEN = 24;        // จำนวนเฟรมหลังปรับความยาว
  const MIN_SAMPLES = 3;     // ต้องมีตัวอย่างเท่านี้จึงนำคำไปแปล
  const MAX_SAMPLES = 10;
  const START_FRAMES = 3;    // เห็นมือติดกันกี่เฟรมจึงเริ่มจับท่า
  const END_GAP_MS = 500;    // ไม่เห็นมือนานเท่านี้ = จบท่า
  const MAX_SIGN_MS = 5000;
  const MIN_FRAMES = 6;

  /* ---------- ส่วนคำนวณ (ไม่ยุ่งกับหน้าจอ) ---------- */
  const round = (n) => Math.round(n * 1000) / 1000;

  // ผลจาก MediaPipe → [มือช่อง 0, มือช่อง 1] แต่ละช่องคือ null หรือ [x,y ของข้อมือ, จุด 21 จุดเทียบข้อมือ]
  function toFrame(result, aspect) {
    const hands = (result && result.landmarks) || [];
    if (!hands.length) return null;
    const labels = result.handednesses || result.handedness || [];
    const frame = [null, null];
    hands.slice(0, 2).forEach((pts, i) => {
      const name = labels[i] && labels[i][0] && labels[i][0].categoryName;
      let slot = name === 'Right' ? 1 : 0;
      if (frame[slot]) slot = 1 - slot;
      const w = pts[0], m = pts[9];
      const size = Math.hypot((m.x - w.x) * aspect, m.y - w.y) || 1e-3;
      const out = [round(w.x), round(w.y)];
      pts.forEach(p => out.push(round((p.x - w.x) * aspect / size), round((p.y - w.y) / size)));
      frame[slot] = out;
    });
    return frame;
  }

  function resample(seq, n) {
    return Array.from({ length: n }, (_, i) => seq[Math.round(i * (seq.length - 1) / (n - 1))]);
  }

  function frameDistance(a, b) {
    let sum = 0, used = 0;
    for (let s = 0; s < 2; s++) {
      const p = a[s], q = b[s];
      if (!p && !q) continue;
      used++;
      if (!p || !q) { sum += 1.5; continue; }  // จำนวนมือ/ข้างไม่ตรงกัน
      let shape = 0;
      for (let k = 2; k < 44; k += 2) shape += Math.hypot(p[k] - q[k], p[k + 1] - q[k + 1]);
      sum += shape / 21 + Math.hypot(p[0] - q[0], p[1] - q[1]); // รูปมือ + ตำแหน่งในภาพ
    }
    return used ? sum / used : 0;
  }

  // Dynamic Time Warping: เทียบท่าที่ทำช้า/เร็วต่างกันได้
  function dtw(a, b) {
    const n = a.length, m = b.length, band = Math.max(6, Math.abs(n - m));
    let prev = new Array(m + 1).fill(Infinity), cur;
    prev[0] = 0;
    for (let i = 1; i <= n; i++) {
      cur = new Array(m + 1).fill(Infinity);
      for (let j = Math.max(1, i - band); j <= Math.min(m, i + band); j++) {
        cur[j] = frameDistance(a[i - 1], b[j - 1]) + Math.min(prev[j], cur[j - 1], prev[j - 1]);
      }
      prev = cur;
    }
    return prev[m] / Math.max(n, m);
  }

  function classify(seq, words, threshold) {
    const scored = words
      .filter(w => w.samples.length >= MIN_SAMPLES)
      .map(w => {
        const d = w.samples.map(s => dtw(seq, s)).sort((x, y) => x - y);
        return { label: w.label, distance: (d[0] + d[1]) / 2 };
      })
      .sort((x, y) => x.distance - y.distance);
    if (!scored.length) return { match: null, best: null };
    const best = scored[0], second = scored[1];
    const ambiguous = second && best.distance > second.distance * 0.85;
    return { match: best.distance <= threshold && !ambiguous ? best : null, best, ambiguous: !!ambiguous };
  }

  // แบ่งช่วงท่า: ยกมือ = เริ่ม, เอามือลง (หรือครบเวลา) = จบ
  function createSegmenter(onSegment) {
    let frames = [], lastSeen = 0, startedAt = 0, waitClear = true, clearSince = 0;
    return {
      reset() { frames = []; waitClear = true; clearSince = 0; },
      push(frame, now) {
        if (waitClear) { // ต้องเอามือออกจากภาพก่อนเริ่มท่าใหม่
          if (frame) clearSince = 0;
          else if (!clearSince) clearSince = now;
          else if (now - clearSince >= END_GAP_MS) waitClear = false;
          return 'wait';
        }
        if (frame) {
          if (!frames.length) startedAt = now;
          frames.push(frame); lastSeen = now;
        } else if (frames.length && frames.length < START_FRAMES) {
          frames = [];
        }
        const ended = frames.length && ((!frame && now - lastSeen >= END_GAP_MS) || now - startedAt >= MAX_SIGN_MS);
        if (ended) {
          const seg = frames;
          this.reset();
          onSegment(seg.length >= MIN_FRAMES ? resample(seg, SEQ_LEN) : null);
          return 'done';
        }
        return frames.length >= START_FRAMES ? 'capturing' : 'ready';
      }
    };
  }

  function cleanWords(data) {
    const okHand = h => h === null || (Array.isArray(h) && h.length === 44 && h.every(Number.isFinite));
    const okSample = s => Array.isArray(s) && s.length === SEQ_LEN && s.every(f => Array.isArray(f) && f.length === 2 && f.every(okHand));
    if (!data || !Array.isArray(data.words)) return [];
    return data.words
      .filter(w => w && typeof w.label === 'string' && w.label.trim() && Array.isArray(w.samples))
      .map(w => ({ label: w.label.trim().slice(0, 60), samples: w.samples.filter(okSample).slice(0, MAX_SAMPLES) }));
  }

  /* ---------- หน้าจอ ---------- */
  let hooks = {}, root = null, landmarker = null, stream = null, raf = 0, segmenter = null;
  let mode = 'idle', recordLabel = null, sentence = [], words = [], threshold = 0.45, countdownTimer = 0, session = 0;

  const q = (name) => root.querySelector('[data-sl="' + name + '"]');
  const say = (text) => { const el = q('status'); if (el.textContent !== text) el.textContent = text; };

  function load() {
    try { words = cleanWords(JSON.parse(localStorage.getItem(KEY))); } catch (e) { words = []; }
    try { threshold = Number(localStorage.getItem(KEY_TH)) || 0.45; } catch (e) { /* ใช้ค่าเริ่มต้น */ }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ version: 1, words })); return true; }
    catch (e) { say('บันทึกไม่ได้ พื้นที่ในเบราว์เซอร์เต็มหรือถูกปิด ให้ส่งออกข้อมูลแล้วลบคำที่ไม่ใช้'); return false; }
  }

  function renderWords() {
    const list = q('words');
    list.textContent = '';
    if (!words.length) {
      const li = document.createElement('li');
      li.textContent = 'ยังไม่มีคำ — เพิ่มคำแรกด้านบน';
      list.appendChild(li);
      return;
    }
    words.forEach((w, i) => {
      const li = document.createElement('li');
      li.className = 'd-flex flex-wrap align-items-center gap-2 mb-2';
      const name = document.createElement('span');
      name.className = 'fw-bold me-auto';
      const n = w.samples.length;
      name.textContent = w.label + ' — ' + n + ' ตัวอย่าง' + (n < MIN_SAMPLES ? ' (ต้องอีก ' + (MIN_SAMPLES - n) + ')' : ' ✓');
      li.appendChild(name);
      [['rec', 'บันทึกท่า', 'btn-lfa'], ['del', 'ลบ', 'btn-lfa-outline']].forEach(([act, text, cls]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn btn-sm ' + cls; b.textContent = text;
        b.dataset.act = act; b.dataset.i = String(i);
        b.setAttribute('aria-label', text + ' คำว่า ' + w.label);
        if (act === 'rec' && n >= MAX_SAMPLES) b.disabled = true;
        li.appendChild(b);
      });
      list.appendChild(li);
    });
  }

  function renderSentence() {
    q('sentence').textContent = sentence.join(' ') || 'คำที่แปลได้จะขึ้นตรงนี้';
  }

  async function loadModel() {
    if (landmarker) return landmarker;
    const vision = await import(MP + '/vision_bundle.mjs');
    const files = await vision.FilesetResolver.forVisionTasks(MP + '/wasm');
    const options = (delegate) => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2 });
    try { landmarker = await vision.HandLandmarker.createFromOptions(files, options('GPU')); }
    catch (e) { landmarker = await vision.HandLandmarker.createFromOptions(files, options('CPU')); }
    return landmarker;
  }

  async function startCamera() {
    if (stream) return true;
    if (hooks.consent && !(await hooks.consent())) { say('ไม่ได้อนุญาตให้ใช้กล้อง'); return false; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say('อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับกล้องสด'); return false; }
    const mine = ++session;
    q('start').disabled = true;
    try {
      say('กำลังโหลดตัวตรวจจับมือ (ครั้งแรกต้องใช้อินเทอร์เน็ต)...');
      await loadModel();
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 } }, audio: false });
      if (mine !== session) { s.getTracks().forEach(t => t.stop()); return false; } // ออกจากหน้าไปแล้วระหว่างโหลด
      stream = s;
      const v = q('video');
      v.srcObject = s; await v.play();
      q('stage').hidden = false;
      q('stop').hidden = false;
      loop();
      return true;
    } catch (e) {
      stop();
      say(e && e.name === 'NotAllowedError' ? 'เบราว์เซอร์ไม่อนุญาตให้ใช้กล้อง กรุณาเปิดสิทธิ์กล้องแล้วลองใหม่'
        : e && e.name === 'NotFoundError' ? 'ไม่พบกล้องในอุปกรณ์นี้'
        : 'เปิดระบบไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่ (' + ((e && e.message) || e) + ')');
      return false;
    } finally {
      q('start').disabled = false;
    }
  }

  // ปุ่มแปลซ่อนเฉพาะตอนกำลังแปล เพื่อให้สลับจากการบันทึกท่ามาแปลได้
  function setTranslating(on) { q('start').hidden = on; }

  function stop() {
    session++;
    if (!root) return;
    cancelAnimationFrame(raf);
    clearInterval(countdownTimer);
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null; mode = 'idle'; recordLabel = null;
    q('video').srcObject = null;
    q('stage').hidden = true;
    q('stop').hidden = true; setTranslating(false);
    say('กล้องปิดอยู่');
  }

  function draw(result, v) {
    const c = q('overlay');
    if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#ffd400';
    ((result && result.landmarks) || []).forEach(h => h.forEach(p => {
      g.beginPath(); g.arc(p.x * c.width, p.y * c.height, 5, 0, 7); g.fill();
    }));
  }

  function loop() {
    let lastTime = -1;
    const tick = () => {
      if (!stream) return;
      const v = q('video');
      if (v.readyState >= 2 && v.currentTime !== lastTime) {
        lastTime = v.currentTime;
        const now = performance.now();
        let result;
        try { result = landmarker.detectForVideo(v, now); }
        catch (e) { stop(); say('ตัวตรวจจับมือหยุดทำงาน กรุณาเปิดกล้องใหม่'); return; }
        draw(result, v);
        if (mode === 'translate' || mode === 'record') {
          const state = segmenter.push(toFrame(result, v.videoWidth / v.videoHeight), now);
          const what = mode === 'record' ? 'บันทึกคำว่า "' + recordLabel + '"' : 'แปล';
          if (state === 'wait') say(what + ': เอามือออกจากภาพก่อน');
          else if (state === 'ready') say(what + ': พร้อมแล้ว ยกมือทำท่า แล้วเอามือลง');
          else if (state === 'capturing') say(what + ': กำลังจับท่า... เสร็จแล้วเอามือลง');
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function onSegment(seq) {
    if (!seq) { q('result').textContent = 'ท่าสั้นเกินไป ลองใหม่'; return; }
    q('result').textContent = '';
    if (mode === 'record') {
      const w = words.find(x => x.label === recordLabel);
      mode = 'idle';
      if (!w) return;
      w.samples.push(seq);
      if (!save()) { w.samples.pop(); return; }
      renderWords();
      say('บันทึกตัวอย่างที่ ' + w.samples.length + ' ของ "' + w.label + '" แล้ว');
      return;
    }
    const r = classify(seq, words, threshold);
    if (r.match) {
      sentence.push(r.match.label);
      renderSentence();
      q('result').textContent = 'ได้คำว่า: ' + r.match.label;
      if (q('autoSpeak').checked && hooks.speak) hooks.speak(r.match.label);
    } else {
      q('result').textContent = r.best ? 'ไม่แน่ใจ (ใกล้เคียงที่สุด: ' + r.best.label + ') ลองทำท่าอีกครั้ง' : 'ยังไม่มีคำที่พร้อมแปล';
    }
  }

  async function beginRecord(label) {
    if (!(await startCamera())) return;
    mode = 'idle'; setTranslating(false);
    clearInterval(countdownTimer);
    let n = 3;
    say('เตรียมบันทึก "' + label + '" ใน ' + n);
    q('stage').scrollIntoView({ block: 'center' });
    countdownTimer = setInterval(() => {
      if (--n > 0) { say('เตรียมบันทึก "' + label + '" ใน ' + n); return; }
      clearInterval(countdownTimer);
      recordLabel = label; mode = 'record'; segmenter.reset();
    }, 1000);
  }

  async function beginTranslate() {
    if (!words.some(w => w.samples.length >= MIN_SAMPLES)) {
      say('ยังไม่มีคำที่พร้อมแปล สอนอย่างน้อย 1 คำ คำละ ' + MIN_SAMPLES + ' ตัวอย่าง (ดูส่วน "สอนท่า" ด้านล่าง)');
      return;
    }
    if (!(await startCamera())) return;
    clearInterval(countdownTimer);
    mode = 'translate'; segmenter.reset(); setTranslating(true);
  }

  function addWord() {
    const input = q('newWord');
    const label = input.value.trim().slice(0, 60);
    if (!label) { say('พิมพ์คำที่ต้องการสอนก่อน'); input.focus(); return; }
    if (!words.some(w => w.label === label)) {
      words.push({ label, samples: [] });
      if (!save()) { words.pop(); return; }
    }
    input.value = '';
    renderWords();
    say('เพิ่ม "' + label + '" แล้ว กด "บันทึกท่า" ให้ครบ ' + MIN_SAMPLES + ' ครั้ง');
  }

  function exportWords() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, words })], { type: 'application/json' }));
    a.download = 'lifeforall-signs.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importWords(file) {
    let incoming = [];
    try { incoming = cleanWords(JSON.parse(await file.text())); } catch (e) { /* ไฟล์เสีย */ }
    if (!incoming.length) { say('ไฟล์นี้ไม่ใช่ข้อมูลท่าภาษามือ'); return; }
    const before = JSON.stringify(words);
    incoming.forEach(w => {
      const old = words.find(x => x.label === w.label);
      if (!old) { words.push(w); return; }
      const have = new Set(old.samples.map(s => JSON.stringify(s)));
      old.samples = old.samples.concat(w.samples.filter(s => !have.has(JSON.stringify(s)))).slice(0, MAX_SAMPLES);
    });
    if (!save()) { words = JSON.parse(before); return; }
    renderWords();
    say('นำเข้าแล้ว ' + incoming.length + ' คำ');
  }

  function init(el, options) {
    root = el; hooks = options || {};
    segmenter = createSegmenter(onSegment);
    load();
    renderWords(); renderSentence();
    q('threshold').value = String(threshold);
    q('threshold').addEventListener('input', (e) => {
      threshold = Number(e.target.value);
      try { localStorage.setItem(KEY_TH, String(threshold)); } catch (err) { /* ไม่รองรับ */ }
    });
    q('start').addEventListener('click', beginTranslate);
    q('stop').addEventListener('click', stop);
    q('add').addEventListener('click', addWord);
    q('newWord').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addWord(); } });
    q('words').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const w = words[Number(b.dataset.i)];
      if (!w) return;
      if (b.dataset.act === 'rec') { beginRecord(w.label); return; }
      if (hooks.confirm && !(await hooks.confirm('ลบคำว่า "' + w.label.replace(/[<>&"]/g, '') + '" และตัวอย่างทั้งหมด?'))) return;
      words.splice(words.indexOf(w), 1);
      save(); renderWords();
    });
    q('speak').addEventListener('click', () => { if (sentence.length && hooks.speak) hooks.speak(sentence.join(' ')); });
    q('saveChat').addEventListener('click', () => {
      if (!sentence.length || !hooks.save) return;
      hooks.save(sentence.join(' '));
      sentence = []; renderSentence();
    });
    q('undo').addEventListener('click', () => { sentence.pop(); renderSentence(); });
    q('clear').addEventListener('click', () => { sentence = []; renderSentence(); q('result').textContent = ''; });
    q('export').addEventListener('click', exportWords);
    q('import').addEventListener('click', () => q('file').click());
    q('file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importWords(f); e.target.value = ''; });
    document.addEventListener('visibilitychange', () => { if (document.hidden && stream) stop(); });
  }

  window.LFASign = { init, stop: () => { if (stream || root) stop(); }, _core: { toFrame, resample, dtw, classify, createSegmenter, cleanWords, SEQ_LEN } };
})();
