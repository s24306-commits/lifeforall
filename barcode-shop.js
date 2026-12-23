/* สแกนบาร์โค้ดในหน้าช้อปปิ้ง (LIFE FOR ALL) */
(function () {
  'use strict';
  const view = document.getElementById('view-shopping');
  if (!view) return;
  const box = document.createElement('div');
  box.className = 'card-lfa mb-3';
  box.innerHTML =
    '<h2 class="card-lfa-title"><i class="bi bi-upc-scan" aria-hidden="true"></i>สแกนบาร์โค้ด</h2>' +
    '<button type="button" class="btn btn-lfa btn-xl w-100 mb-2" id="bcStart">เปิดกล้องสแกน</button>' +
    '<button type="button" class="btn btn-lfa-outline w-100 mb-2" id="bcStop" hidden>ปิดกล้อง</button>' +
    '<button type="button" class="btn btn-lfa-outline w-100 mb-2" id="bcPhoto">ถ่ายรูปบาร์โค้ด</button>' +
    '<input type="file" id="bcFile" accept="image/*" capture="environment" hidden>' +
    '<div id="bcReader"></div>' +
    '<p id="bcStatus" class="fw-bold mt-2" role="status"></p>';
  const ALLERGENS = ['นม', 'ไข่', 'ถั่วลิสง', 'ถั่วเปลือกแข็ง', 'ถั่วเหลือง', 'ข้าวสาลี', 'ปลา', 'กุ้ง', 'ปู', 'หอย', 'งา'];
  box.insertAdjacentHTML('beforeend',
    '<fieldset class="mt-2"><legend class="fs-6 fw-bold">สิ่งที่ฉันแพ้</legend>' +
    ALLERGENS.map((a) => '<label class="me-3"><input type="checkbox" class="bc-al" value="' + a + '"> ' + a + '</label>').join('') +
    '</fieldset>');
  view.querySelector('.page-header').after(box);
  const AL_KEY = 'lfa_allergies';
  let mine = [];
  try { mine = JSON.parse(localStorage.getItem(AL_KEY)) || []; } catch (e) {}
  box.querySelectorAll('.bc-al').forEach((c) => {
    c.checked = mine.includes(c.value);
    c.onchange = () => {
      mine = [...box.querySelectorAll('.bc-al:checked')].map((x) => x.value);
      try { localStorage.setItem(AL_KEY, JSON.stringify(mine)); } catch (e) {}
    };
  });
  function allergyWarning(text) {
    const found = mine.filter((a) => String(text || '').includes(a));
    return found.length ? 'คำเตือน พบสิ่งที่คุณแพ้ ' + found.join(' ') + '. ' : '';
  }
  async function fromAI(code) {
    if (!SHEET_URL) return {};
    try {
      const r = await fetch(SHEET_URL + '?ai=1&code=' + code, { signal: AbortSignal.timeout(45000) });
      const d = await r.json();
      return d.ok ? d : {};
    } catch (e) { return {}; }
  }

  const $ = (id) => document.getElementById(id);
  // วางลิงก์ Google Sheets (ลงท้าย /exec) ไว้ระหว่างเครื่องหมาย ' '
   const SHEET_URL = 'https://script.google.com/macros/s/AKfycbwAlvDdFGd4fbG4Xo--CUOV40i8CZZub-J066ZOTJehuKaxpSPeDA1blR-AB-K8pRm8Nw/exec';
  const KEY = 'lfa_barcodes';
  let scanner = null, pending = '', loading = null;

  function say(text) {
    $('bcStatus').textContent = text;
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'th-TH';
    speechSynthesis.speak(u);
  }
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };

  function loadLib() {
    if (window.Html5Qrcode) return Promise.resolve();
    return loading || (loading = new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js';
      s.onload = ok;
      s.onerror = () => { loading = null; s.remove(); fail(new Error('load')); };
      document.head.appendChild(s);
    }));
  }
  const allowed = async () => !window.LFA_SHOP_CONSENT || await window.LFA_SHOP_CONSENT();

  let busy = false;
  async function stop() {
    const s = scanner; scanner = null;
    $('bcStop').hidden = true; $('bcStart').hidden = false;
    if (!s) return;
    try { await s.stop(); } catch (e) {}
    try { s.clear(); } catch (e) {}
  }

  $('bcStart').onclick = async () => {
    if (scanner || busy) return;
    busy = true;
    try {
      if (!(await allowed())) return;
      await loadLib();
      scanner = new Html5Qrcode('bcReader');
      $('bcStart').hidden = true; $('bcStop').hidden = false;
      say('เปิดกล้องแล้ว ค่อย ๆ หมุนสินค้าให้บาร์โค้ดอยู่หน้ากล้อง');
      await scanner.start({ facingMode: 'environment' }, { fps: 10 }, async (code) => {
        if (!scanner) return;
        if (navigator.vibrate) navigator.vibrate(200);
        await stop();
        lookup(code);
      });
      if (!view.offsetParent) await stop();
      const current = scanner;
      setTimeout(async () => {
        if (!current || scanner !== current) return;
        await stop();
        pending = ''; $('shopDraftCard').hidden = true;
        needPhoto('สแกนบาร์โค้ดไม่ได้');
      }, 20000);
    } catch (e) {
      await stop();
      say('เปิดกล้องไม่ได้ ลองกดปุ่มถ่ายรูปบาร์โค้ดแทน');
    } finally { busy = false; }
  };
  $('bcStop').onclick = stop;

  $('bcPhoto').onclick = async () => { if (await allowed()) $('bcFile').click(); };
  $('bcFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    await stop();
    try {
      await loadLib();
      const reader = new Html5Qrcode('bcReader');
      const code = await reader.scanFile(file, false);
      reader.clear();
      lookup(code);
    } catch (err) {
      pending = ''; $('shopDraftCard').hidden = true;
      needPhoto('อ่านบาร์โค้ดจากรูปไม่ได้');
    }
  };

  // ค้นหลายฐานข้อมูล: อาหาร, เครื่องสำอาง, ของใช้ทั่วไป, อาหารสัตว์
  function needPhoto(reason) {
    waitAI = '';
    aiButton.hidden = false;
    say(reason + ' กรุณาถ่ายรูปสินค้าเต็ม ๆ ทั้งชิ้น โดยกดปุ่มถ่ายหน้าสินค้าให้ AI ดู');
  }

  const TAGS = { milk: 'นม', eggs: 'ไข่', peanuts: 'ถั่วลิสง', nuts: 'ถั่วเปลือกแข็ง', soybeans: 'ถั่วเหลือง',
    gluten: 'ข้าวสาลี', fish: 'ปลา', crustaceans: 'กุ้ง ปู', molluscs: 'หอย', 'sesame-seeds': 'งา' };
  let dbInfo = {};
  async function fromInternet(code) {
    dbInfo = {};
    let failed = 0;
    const sites = ['openfoodfacts', 'openbeautyfacts', 'openproductsfacts', 'openpetfoodfacts'];
    for (const site of sites) {
      try {
        const r = await fetch('https://world.' + site + '.org/api/v2/product/' + code +
          '.json?fields=product_name,product_name_th,brands,quantity,allergens_tags,ingredients_text_th,ingredients_text');
        if (r.status === 404) continue;
        if (!r.ok) throw new Error('network');
        const p = (await r.json()).product || {};
        const name = p.product_name_th || p.product_name;
        if (name) dbInfo = {
          allergens: (p.allergens_tags || []).map((t) => TAGS[t.split(':').pop()] || t.split(':').pop()).join(' '),
          ingredients: p.ingredients_text_th || p.ingredients_text || ''
        };
        if (name) return [name, p.brands, p.quantity].filter(Boolean).join(' ');
      } catch (e) { failed++; }
    }
    if (failed === sites.length) throw new Error('network');
    return '';
  }

  // ไม่พบในฐานข้อมูล → ถ่ายหน้าสินค้าให้ AI อ่าน
  const aiButton = document.createElement('button');
  aiButton.type = 'button';
  aiButton.className = 'btn btn-lfa btn-xl w-100';
  aiButton.textContent = 'ถ่ายหน้าสินค้าให้ AI ดู';
  aiButton.hidden = true;
  box.appendChild(aiButton);
  let waitPhoto = false, waitAI = '';
  aiButton.onclick = () => { waitPhoto = true; $('shopUploadBtn').click(); };
  $('shopPreview').addEventListener('load', () => {
    if (!waitPhoto) return;
    waitPhoto = false; waitAI = pending || 'photo'; aiButton.hidden = true;
    $('shopDraftCard').hidden = true;
    say('ได้รูปแล้ว กำลังให้ AI ดู');
    $('shopAnalyze').click();
  });
  new MutationObserver(() => {
    if (!waitAI || $('shopDraftCard').hidden) return;
    const d = $('shopDetails');
    const warn = allergyWarning(d.value);
    pending = waitAI === 'photo' ? '' : waitAI; waitAI = '';
    if (pending) d.value = (d.value ? d.value + '\n' : '') + 'บาร์โค้ด ' + pending;
    if (warn) say(warn + 'โปรดตรวจฉลากจริง');
    else $('bcStatus').textContent = 'AI อ่านแล้ว โปรดตรวจชื่อและส่วนผสมบนฉลากก่อนกดบันทึก';
  }).observe($('shopDraftCard'), { attributes: true, attributeFilter: ['hidden'] });

  async function fromSheet(code) {
    if (!SHEET_URL) return '';
    try {
      const r = await fetch(SHEET_URL + '?code=' + code, { signal: AbortSignal.timeout(8000) });
      return (await r.json()).name || '';
    } catch (e) { return ''; }
  }

  function fillDraft(name, code) {
    const form = $('shopDraftForm');
    form.reset();
    $('shopWarnings').innerHTML = '';
    $('shopName').value = name;
    $('shopQty').value = 1;
    $('shopDetails').value = 'บาร์โค้ด ' + code;
    $('shopDraftCard').hidden = false;
  }

  async function lookup(raw) {
    const code = String(raw).trim();
    pending = ''; waitPhoto = false; waitAI = ''; aiButton.hidden = true;
    $('shopDraftCard').hidden = true;
    if (!/^\d{8,14}$/.test(code)) return say('อันนี้ไม่ใช่บาร์โค้ดสินค้า ลองสแกนแท่งขีด ๆ อีกครั้ง');
    say('กำลังค้นหาหลายแหล่ง รอสักครู่');
    const [shared, db, ai] = await Promise.all([
      fromSheet(code), fromInternet(code).catch(() => ''), fromAI(code)
    ]);
    const name = shared || saved()[code] || db || ai.name || '';
    pending = code;
    fillDraft(name, code);
    if (!name) return needPhoto('ไม่พบสินค้านี้');
    aiButton.hidden = false;
    const allergens = [dbInfo.allergens, ai.allergens].filter(Boolean).join(' ');
    const ingredients = dbInfo.ingredients || ai.ingredients || '';
    const info = [
      ai.price ? 'ราคาโดยประมาณจากเว็บ ' + ai.price : '',
      allergens ? 'สารก่อภูมิแพ้ ' + allergens : '',
      ingredients ? 'ส่วนผสม ' + ingredients : ''
    ].filter(Boolean);
    $('shopDetails').value = ['บาร์โค้ด ' + code].concat(info).join('\n');
    const warn = allergyWarning(allergens + ' ' + ingredients);
    say(warn + 'สินค้านี้คือ ' + name + '. ' + info.slice(0, 2).join('. ') +
      (allergens || ingredients ? '' : '. ไม่มีข้อมูลส่วนผสม') + '. โปรดตรวจฉลากจริง');
    $('bcStatus').textContent += '\n' + (ingredients ? 'ส่วนผสม ' + ingredients : '');
  }

  // จำชื่อที่ผู้ใช้บันทึก ครั้งหน้าสแกนแล้วบอกได้ทันที
  $('shopDraftForm').addEventListener('submit', () => {
    const name = $('shopName').value.trim();
    if (!pending || !name || !$('shopDetails').value.includes(pending)) return;
    const all = saved(); all[pending] = name;
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {}
    if (SHEET_URL) fetch(SHEET_URL + '?code=' + pending + '&name=' + encodeURIComponent(name), { keepalive: true })
      .then((r) => r.json())
      .then((d) => { if (!d.ok) throw new Error('save'); })
      .catch(() => say('บันทึกชื่อลง Google Sheets ไม่สำเร็จ'));
  }, true);

  // ออกจากหน้าช้อปปิ้งแล้วปิดกล้อง
  setInterval(() => { if (scanner && !busy && !view.offsetParent) stop(); }, 1000);
})();
