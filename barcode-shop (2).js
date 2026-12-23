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
  view.querySelector('.page-header').after(box);

  const $ = (id) => document.getElementById(id);
  // วางลิงก์ Google Sheets (ลงท้าย /exec) ไว้ระหว่างเครื่องหมาย ' '
  const SHEET_URL = '';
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
      say('อ่านบาร์โค้ดจากรูปไม่ได้ ลองถ่ายใหม่ให้ชัดและใกล้ขึ้น');
    }
  };

  // ค้นหลายฐานข้อมูล: อาหาร, เครื่องสำอาง, ของใช้ทั่วไป, อาหารสัตว์
  async function fromInternet(code) {
    let failed = 0;
    const sites = ['openfoodfacts', 'openbeautyfacts', 'openproductsfacts', 'openpetfoodfacts'];
    for (const site of sites) {
      try {
        const r = await fetch('https://world.' + site + '.org/api/v2/product/' + code +
          '.json?fields=product_name,product_name_th,brands,quantity');
        if (r.status === 404) continue;
        if (!r.ok) throw new Error('network');
        const p = (await r.json()).product || {};
        const name = p.product_name_th || p.product_name;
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
    waitPhoto = false; waitAI = pending; aiButton.hidden = true;
    $('shopDraftCard').hidden = true;
    say('ได้รูปแล้ว กำลังให้ AI ดู');
    $('shopAnalyze').click();
  });
  new MutationObserver(() => {
    if (!waitAI || $('shopDraftCard').hidden) return;
    const d = $('shopDetails');
    d.value = (d.value ? d.value + '\n' : '') + 'บาร์โค้ด ' + waitAI;
    pending = waitAI; waitAI = '';
    $('bcStatus').textContent = 'AI อ่านแล้ว ตรวจชื่อแล้วกดบันทึก ครั้งหน้าจะจำได้';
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
    say('กำลังค้นหาสินค้า');
    let name = await fromSheet(code) || saved()[code];
    try { if (!name) name = await fromInternet(code); }
    catch (e) { pending = code; aiButton.hidden = false; return say('ค้นหาไม่ได้ กดถ่ายหน้าสินค้าให้ AI ดู หรือตรวจอินเทอร์เน็ต'); }
    pending = code;
    fillDraft(name || '', code);
    aiButton.hidden = !!name;
    say(name ? 'สินค้านี้คือ ' + name
      : 'ยังไม่รู้จักสินค้านี้ กดปุ่มถ่ายหน้าสินค้าให้ AI ดู');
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
