// แถบ "ติดตั้งแอป" สำหรับโทรศัพท์
(function () {
  if ('serviceWorker' in navigator) {
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (hadController && !reloaded) { reloaded = true; location.reload(); } // อัปเดตเป็นเวอร์ชันใหม่อัตโนมัติ
    });
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  var standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  var ua = navigator.userAgent;
  var ios = /iPhone|iPad|iPod/.test(ua);
  var mobile = ios || /Android/.test(ua);
  var inApp = /Line\/|FBAN|FBAV|Instagram/.test(ua);
  if (standalone || !mobile) return;
  try { if (sessionStorage.getItem('lfa_install_closed')) return; } catch (e) {}

  var deferred = null;
  var bar = document.createElement('div');
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'ติดตั้งแอป');
  bar.style.cssText = 'display:flex;gap:8px;align-items:center;padding:10px 12px;background:#5b21b6;color:#fff;';
  var text = document.createElement('span');
  text.style.cssText = 'flex:1;';
  text.setAttribute('aria-live', 'polite');
  text.textContent = 'ติดตั้ง LIFE FOR ALL ไว้บนหน้าจอโทรศัพท์';
  function button(label) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.style.cssText = 'min-height:44px;padding:8px 14px;border:0;border-radius:10px;background:#fff;color:#3b0d8c;font-weight:700;';
    return b;
  }
  var install = button('ติดตั้งแอป');
  var close = button('ปิด');
  install.onclick = function () {
    if (deferred) {
      deferred.prompt();
      deferred.userChoice.then(function (c) { if (c.outcome === 'accepted') bar.remove(); });
      deferred = null;
    } else if (inApp) {
      text.textContent = 'กรุณาเปิดลิงก์นี้ใน ' + (ios ? 'Safari' : 'Chrome') + ' ก่อน แล้วจึงติดตั้ง';
    } else if (ios) {
      text.textContent = 'กดปุ่มแชร์ของเบราว์เซอร์ แล้วเลือก "เพิ่มไปยังหน้าจอโฮม"';
    } else {
      text.textContent = 'กดเมนู ⋮ ของ Chrome แล้วเลือก "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก"';
    }
  };
  close.onclick = function () {
    try { sessionStorage.setItem('lfa_install_closed', '1'); } catch (e) {}
    bar.remove();
  };
  bar.append(text, install, close);
  var skip = document.getElementById('skipLink');
  if (skip) skip.after(bar); else document.body.prepend(bar);

  addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; });
  addEventListener('appinstalled', function () { bar.remove(); });
})();
