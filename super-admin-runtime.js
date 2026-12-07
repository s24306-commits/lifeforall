/**
 * LIFE FOR ALL — Super Admin Dynamic UI Runtime (v3.0)
 * โหลดการตั้งค่าจาก localStorage ทันที (ป้องกันหน้าจอกระพริบ) และซิงก์ค่าล่าสุดจาก Apps Script API
 */
(function () {
  const CACHE_KEY = 'lfa_superadmin_published_v3';

  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    const root = document.documentElement;

    // 1. Theme & Appearance
    if (cfg.theme) {
      if (cfg.theme.mode) root.setAttribute('data-theme', cfg.theme.mode);
      if (cfg.theme.primaryColor) root.style.setProperty('--primary', cfg.theme.primaryColor);
      if (cfg.theme.bgColor) root.style.setProperty('--bg', cfg.theme.bgColor);
      if (cfg.theme.fontFamily && document.body) document.body.style.fontFamily = cfg.theme.fontFamily;
      if (cfg.theme.fontSize) root.style.fontSize = cfg.theme.fontSize + 'px';
      if (cfg.theme.siteName) document.title = cfg.theme.siteName;
      if (cfg.theme.favicon) {
        let link = document.querySelector("link[rel~='icon']");
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.href = cfg.theme.favicon;
      }
    }

    // 2. Layout Visibility (Header / Sidebar / Footer)
    if (cfg.layout) {
      toggleEl('header, .app-header, .navbar', cfg.layout.showHeader !== false);
      toggleEl('aside, .sidebar, #sidebar', cfg.layout.showSidebar !== false);
      toggleEl('footer, .app-footer', cfg.layout.showFooter !== false);
      if (cfg.layout.maxWidth) {
        document.querySelectorAll('.container, main').forEach(function (el) {
          el.style.maxWidth = cfg.layout.maxWidth + 'px';
        });
      }
    }

    // 3. Feature Flags (Search / Export / Popup / Notifications)
    if (cfg.features) {
      toggleEl('[data-feature="search"], .search-box, #searchInput', cfg.features.search !== false);
      toggleEl('[data-feature="export"], .btn-export', cfg.features.export !== false);
      toggleEl('[data-feature="import"], .btn-import', cfg.features.import !== false);
      toggleEl('[data-feature="notifications"], .notif-bell', cfg.features.notifications !== false);
    }

    // 4. Dynamic Buttons override
    if (Array.isArray(cfg.buttons)) {
      cfg.buttons.forEach(function (btn) {
        if (!btn.selector) return;
        document.querySelectorAll(btn.selector).forEach(function (el) {
          el.style.display = btn.visible === false ? 'none' : '';
          if (btn.label) el.textContent = btn.label;
          if (btn.bg) el.style.backgroundColor = btn.bg;
          if (btn.color) el.style.color = btn.color;
          if (btn.radius != null) el.style.borderRadius = btn.radius + 'px';
        });
      });
    }

    // 5. Maintenance Mode Gate (เฉพาะหน้าเว็บหลัก ไม่ล็อกหน้า admin)
    if (cfg.maintenance && cfg.maintenance.enabled && !/(^|\/)(super-)?admin(\.html)?$/.test(location.pathname)) {
      showMaintenanceOverlay(cfg.maintenance);
    } else {
      const old = document.getElementById('lfa-maintenance-lock');
      if (old) old.remove();
    }
  }

  function toggleEl(selector, visible) {
    document.querySelectorAll(selector).forEach(function (el) {
      el.style.display = visible ? '' : 'none';
    });
  }

  function showMaintenanceOverlay(m) {
    if (document.getElementById('lfa-maintenance-lock')) return;
    const div = document.createElement('div');
    div.id = 'lfa-maintenance-lock';
    div.style.cssText = 'position:fixed;inset:0;z-index:999999;background:#0f172a;color:#f8fafc;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:Prompt,Sarabun,sans-serif;';
    div.innerHTML =
      '<div style="font-size:64px;margin-bottom:14px">🛠️</div>' +
      '<h1 style="font-size:28px;margin:0 0 12px">' + escapeHtml(m.title || 'ระบบกำลังปิดปรับปรุงชั่วคราว') + '</h1>' +
      '<p style="max-width:540px;color:#cbd5e1;font-size:16px;line-height:1.7">' + escapeHtml(m.message || 'ขออภัยในความไม่สะดวก กรุณากลับมาใช้งานใหม่อีกครั้ง') + '</p>' +
      (m.schedule ? '<div style="margin-top:14px;padding:8px 16px;border-radius:999px;background:rgba(255,255,255,.1);font-size:14px">กำหนดการ: ' + escapeHtml(m.schedule) + '</div>' : '');
    document.body.appendChild(div);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  // ใช้ค่าจาก Cache ทันที
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) applyConfig(JSON.parse(cached));
  } catch (e) {}

  // ซิงก์ค่าล่าสุดจาก Apps Script API
  if (window.__API_URL__) {
    fetch(window.__API_URL__, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'superadmin.publicConfig' })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && res.ok && res.data && res.data.published) {
          try { localStorage.setItem(CACHE_KEY, JSON.stringify(res.data.published)); } catch (e) {}
          applyConfig(res.data.published);
        }
      })
      .catch(function () {});
  }
})();
