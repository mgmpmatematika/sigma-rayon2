/* ==========================================================================
 * SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2
 * Modul Kerangka UI & Navigasi Global (window.AppLayout)
 * 0% Path Diawali '/' | 100% Ikon SVG Offline | Aman 320px & iOS Safari
 * ========================================================================== */

(function (global) {
  'use strict';

  var Core = global.AppCore;

  /* ------------------------------------------------------------------------
   * 1. STATE INTERNAL LAYOUT
   * ------------------------------------------------------------------------ */
  var _shellConfig = {
    pageId: 'index',
    scope: '',
    logoSrc: '',
    headerAction: null,
    navItems: [],
    activeNavKey: '',
    sidebarFooterHtml: '',
    onManualSync: null
  };

  var _deferredInstallPrompt = null;
  var _openModals = [];
  var _modalSeq = 0;
  var _dismissedInAppBanner = false;
  var _updateBannerInfo = null;
  var _listenersBound = false;

  /* ------------------------------------------------------------------------
   * 2. PUSTAKA IKON SVG RINGAN (100% OFFLINE TANPA CDN ICON FONT)
   * ------------------------------------------------------------------------ */
  var ICON_PATHS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5"/>',
    download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
    fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
    sync: '<path d="M21 12a9 9 0 0 0-15.5-6.3L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.3L21 16"/><path d="M16 16h5v5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
    portal: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 9h8"/><path d="M8 13h5"/><circle cx="16.5" cy="14.5" r="1.5"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h6"/>',
    wallet: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M16 12h4"/><circle cx="16" cy="12" r="1"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
    camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z"/><circle cx="12" cy="13" r="4"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    chart: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    more: '<circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="5" cy="12" r="1.5"/>',
    list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a18.3 18.3 0 0 1-2.16 3.19"/><path d="M1 1l22 22"/>',
    message: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8Z"/>',
    upload: '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 20h14"/>',
    idCard: '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="12" r="2"/><path d="M14 10h4"/><path d="M14 14h4"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    whatsapp: '<path d="M20.5 11.8a8.5 8.5 0 0 1-12.5 7.5L3.5 20.5l1.3-4.3a8.5 8.5 0 1 1 15.7-4.4Z"/><path d="M9.5 8.8c.2-.4.4-.4.7-.4h.5c.2 0 .4.1.5.4l.7 1.6c.1.2.1.4 0 .6l-.4.6c-.1.2-.1.4 0 .6.4.8 1.2 1.5 2 1.9.2.1.4.1.6 0l.6-.5c.2-.1.4-.1.6 0l1.5.8c.3.1.4.3.4.5v.5c0 .5-.4 1-1 1.2-.6.2-1.8.2-3.4-.5-1.6-.8-2.9-2.2-3.6-3.7-.7-1.4-.6-2.5-.1-3.6Z"/>'
  };

  function getIcon(name, size) {
    var sz = size || 20;
    var path = ICON_PATHS[name] || ICON_PATHS.file;
    return (
      '<svg width="' + sz + '" height="' + sz + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      path +
      '</svg>'
    );
  }

  /* ------------------------------------------------------------------------
   * 3. HEADER GLOBAL KONSISTEN (AMAN 320px)
   * ------------------------------------------------------------------------ */
  function renderHeader() {
    var headerEl = document.getElementById('app-header');
    if (!headerEl) return;

    var logoSrc = _shellConfig.logoSrc || Core.DEFAULT_ASSETS.logoSigma;
    var sig = Core.getSignalStatus();
    var dotClass = sig.state === 'offline' ? 'is-offline' : (sig.state === 'syncing' ? 'is-syncing' : 'is-online');
    var sigTitle = sig.state === 'offline'
      ? 'Offline — ketuk untuk detail'
      : (sig.state === 'syncing' ? 'Sedang sinkronisasi...' : 'Terhubung — ketuk untuk detail');

    var actionBtnHtml = '';
    if (_shellConfig.headerAction) {
      var act = _shellConfig.headerAction;
      if (act.href) {
        actionBtnHtml =
          '<a href="' + Core.escapeHtml(act.href) + '" class="btn-icon" ' +
          'title="' + Core.escapeHtml(act.title || act.label || '') + '" ' +
          'aria-label="' + Core.escapeHtml(act.title || act.label || 'Aksi') + '">' +
          getIcon(act.icon || 'home', 19) +
          '</a>';
      } else {
        actionBtnHtml =
          '<button type="button" id="hdr-context-btn" class="btn-icon" ' +
          'title="' + Core.escapeHtml(act.title || act.label || '') + '" ' +
          'aria-label="' + Core.escapeHtml(act.title || act.label || 'Aksi') + '">' +
          getIcon(act.icon || 'sync', 19) +
          '</button>';
      }
    }

    headerEl.className = 'app-header no-print';
    headerEl.innerHTML =
      '<div class="app-header-inner">' +
        '<a href="./index.html" class="app-header-brand" aria-label="Beranda SIGMA R-2">' +
          '<img id="hdr-logo-img" class="app-header-logo" src="' + Core.escapeHtml(logoSrc) + '" alt="Logo SIGMA R-2" width="32" height="32">' +
          '<div class="app-header-titles">' +
            '<span class="app-header-title">SIGMA R-2</span>' +
            '<span class="app-header-subtitle" title="Sistem Integrasi Guru Matematika">Sistem Integrasi Guru Matematika</span>' +
          '</div>' +
        '</a>' +
        '<div class="app-header-actions">' +
          '<button type="button" id="hdr-signal-btn" class="signal-btn" title="' + Core.escapeHtml(sigTitle) + '" aria-label="' + Core.escapeHtml(sigTitle) + '">' +
            '<span id="hdr-signal-dot" class="signal-dot ' + dotClass + '"></span>' +
          '</button>' +
          actionBtnHtml +
        '</div>' +
      '</div>';

    var logoImg = document.getElementById('hdr-logo-img');
    if (logoImg) {
      logoImg.onerror = function () {
        if (logoImg.src !== Core.DEFAULT_ASSETS.logoSigma) {
          logoImg.src = Core.DEFAULT_ASSETS.logoSigma;
        }
      };
    }

    var sigBtn = document.getElementById('hdr-signal-btn');
    if (sigBtn) {
      sigBtn.addEventListener('click', function () {
        openSignalModal();
      });
    }

    var ctxBtn = document.getElementById('hdr-context-btn');
    if (ctxBtn && _shellConfig.headerAction && typeof _shellConfig.headerAction.onClick === 'function') {
      ctxBtn.addEventListener('click', function (ev) {
        _shellConfig.headerAction.onClick(ev);
      });
    }
  }

  function updateSignalDotUi(status) {
    var dot = document.getElementById('hdr-signal-dot');
    var btn = document.getElementById('hdr-signal-btn');
    if (!dot || !btn) return;
    var st = status || Core.getSignalStatus();
    dot.className = 'signal-dot ' + (
      st.state === 'offline' ? 'is-offline' : (st.state === 'syncing' ? 'is-syncing' : 'is-online')
    );
    var label = st.state === 'offline'
      ? 'Offline — ketuk untuk detail'
      : (st.state === 'syncing' ? 'Sedang menyinkronkan data...' : 'Terhubung — ketuk untuk detail');
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }

  function updateHeaderLogo(src) {
    _shellConfig.logoSrc = src || Core.DEFAULT_ASSETS.logoSigma;
    var img = document.getElementById('hdr-logo-img');
    if (img) {
      img.src = _shellConfig.logoSrc;
    }
    var sbLogo = document.getElementById('sb-logo-img');
    if (sbLogo) {
      sbLogo.src = _shellConfig.logoSrc;
    }
  }

  function setHeaderConfig(config) {
    if (!config) return;
    if (config.logoSrc !== undefined) _shellConfig.logoSrc = config.logoSrc;
    if (config.headerAction !== undefined) _shellConfig.headerAction = config.headerAction;
    if (config.onManualSync !== undefined) _shellConfig.onManualSync = config.onManualSync;
    renderHeader();
  }

  /* ------------------------------------------------------------------------
   * 4. DARK NAVY SIDEBAR DESKTOP & BOTTOM NAV MOBILE (MAKS. 5 SLOT)
   * ------------------------------------------------------------------------ */
  function renderNavigation() {
    var items = Array.isArray(_shellConfig.navItems) ? _shellConfig.navItems : [];
    var activeKey = _shellConfig.activeNavKey || '';
    var logoSrc = _shellConfig.logoSrc || Core.DEFAULT_ASSETS.logoSigma;

    // A. Sidebar Desktop (>= 1024px)
    var sidebarEl = document.getElementById('app-sidebar');
    if (sidebarEl) {
      sidebarEl.className = 'app-sidebar no-print';
      var desktopItems = items.filter(function (it) { return it && it.mobileOnly !== true; });

      var sbNavHtml = desktopItems.map(function (it, idx) {
        var isActive = it.key === activeKey;
        var badgeHtml = (it.badge && Number(it.badge) > 0)
          ? '<span class="badge badge-rose" style="margin-left:auto;">' + Core.escapeHtml(String(it.badge)) + '</span>'
          : '';
        if (it.href) {
          return (
            '<a href="' + Core.escapeHtml(it.href) + '" class="sidebar-nav-item' + (isActive ? ' active' : '') + '" data-nav-key="' + Core.escapeHtml(it.key || '') + '">' +
              getIcon(it.icon || 'home', 19) +
              '<span class="truncate-line">' + Core.escapeHtml(it.label || '') + '</span>' +
              badgeHtml +
            '</a>'
          );
        }
        return (
          '<button type="button" class="sidebar-nav-item' + (isActive ? ' active' : '') + '" data-sb-idx="' + idx + '" data-nav-key="' + Core.escapeHtml(it.key || '') + '">' +
            getIcon(it.icon || 'home', 19) +
            '<span class="truncate-line">' + Core.escapeHtml(it.label || '') + '</span>' +
            badgeHtml +
          '</button>'
        );
      }).join('');

      sidebarEl.innerHTML =
        '<a href="./index.html" style="display:flex;align-items:center;gap:0.65rem;padding:0.25rem 0.4rem;">' +
          '<img id="sb-logo-img" src="' + Core.escapeHtml(logoSrc) + '" alt="SIGMA R-2" width="38" height="38" style="width:38px;height:38px;border-radius:0.75rem;object-fit:contain;background:#FFFFFF;padding:3px;flex-shrink:0;">' +
          '<div class="min-w-0">' +
            '<div style="font-size:1rem;font-weight:800;color:#FFFFFF;line-height:1.15;">SIGMA R-2</div>' +
            '<div style="font-size:0.7rem;color:#94A3B8;line-height:1.2;" class="truncate-line">Guru Matematika Rayon 2</div>' +
          '</div>' +
        '</a>' +
        '<nav class="sidebar-nav-list" aria-label="Menu Utama Desktop">' + sbNavHtml + '</nav>' +
        '<div class="sidebar-footer">' +
          (_shellConfig.sidebarFooterHtml || '') +
          '<div style="font-size:0.7rem;color:#94A3B8;line-height:1.35;">SIGMA R-2 - Sistem Integrasi Guru Matematika v.' + Core.escapeHtml(Core.APP_CLIENT_VERSION) + '</div>' +
        '</div>';

      var sbLogo = document.getElementById('sb-logo-img');
      if (sbLogo) {
        sbLogo.onerror = function () {
          if (sbLogo.src !== Core.DEFAULT_ASSETS.logoSigma) {
            sbLogo.src = Core.DEFAULT_ASSETS.logoSigma;
          }
        };
      }

      sidebarEl.querySelectorAll('button[data-sb-idx]').forEach(function (btn) {
        btn.addEventListener('click', function (ev) {
          var idx = parseInt(btn.getAttribute('data-sb-idx'), 10);
          var item = desktopItems[idx];
          if (item && typeof item.onClick === 'function') {
            item.onClick(ev);
          }
        });
      });
    }

    // B. Bottom Nav Mobile (< 1024px, Maks. 5 Slot)
    var bottomEl = document.getElementById('app-bottom-nav');
    if (bottomEl) {
      var mobileItems = items.filter(function (it) { return it && it.desktopOnly !== true; }).slice(0, 5);
      if (mobileItems.length === 0) {
        bottomEl.className = 'is-hidden no-print';
        bottomEl.innerHTML = '';
        return;
      }

      bottomEl.className = 'bottom-nav no-print';
      var bnHtml = mobileItems.map(function (it, idx) {
        var isActive = it.key === activeKey;
        var badgeHtml = (it.badge && Number(it.badge) > 0)
          ? '<span class="bottom-nav-badge">' + Core.escapeHtml(String(it.badge > 99 ? '99+' : it.badge)) + '</span>'
          : '';
        var shortLabel = it.mobileLabel || it.label || '';
        if (it.href) {
          return (
            '<a href="' + Core.escapeHtml(it.href) + '" class="bottom-nav-item' + (isActive ? ' active' : '') + '" data-nav-key="' + Core.escapeHtml(it.key || '') + '">' +
              badgeHtml +
              getIcon(it.icon || 'home', 19) +
              '<span class="nav-label">' + Core.escapeHtml(shortLabel) + '</span>' +
            '</a>'
          );
        }
        return (
          '<button type="button" class="bottom-nav-item' + (isActive ? ' active' : '') + '" data-bn-idx="' + idx + '" data-nav-key="' + Core.escapeHtml(it.key || '') + '">' +
            badgeHtml +
            getIcon(it.icon || 'home', 19) +
            '<span class="nav-label">' + Core.escapeHtml(shortLabel) + '</span>' +
          '</button>'
        );
      }).join('');

      bottomEl.innerHTML = '<nav class="bottom-nav-list" aria-label="Menu Bawah Mobile">' + bnHtml + '</nav>';

      bottomEl.querySelectorAll('button[data-bn-idx]').forEach(function (btn) {
        btn.addEventListener('click', function (ev) {
          var idx = parseInt(btn.getAttribute('data-bn-idx'), 10);
          var item = mobileItems[idx];
          if (item && typeof item.onClick === 'function') {
            item.onClick(ev);
          }
        });
      });
    }
  }

  function setNavItems(items, activeKey, opts) {
    var options = opts || {};
    _shellConfig.navItems = Array.isArray(items) ? items : [];
    if (activeKey !== undefined) _shellConfig.activeNavKey = activeKey;
    if (options.sidebarFooterHtml !== undefined) {
      _shellConfig.sidebarFooterHtml = options.sidebarFooterHtml;
    }
    renderNavigation();
  }

  /* ------------------------------------------------------------------------
   * 5. SYSTEM BANNERS (GAS_URL Setup, In-App Browser, Pembaruan Versi)
   * ------------------------------------------------------------------------ */
  function ensureBannerHost() {
    var existing = document.getElementById('system-banners-root');
    if (existing) return existing;
    var mainEl = document.getElementById('app-main');
    if (!mainEl) return null;
    var host = document.createElement('div');
    host.id = 'system-banners-root';
    host.className = 'no-print';
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    host.style.gap = '0.5rem';
    host.style.marginBottom = '0.5rem';
    mainEl.insertBefore(host, mainEl.firstChild);
    return host;
  }

  function renderSystemBanners() {
    var host = ensureBannerHost();
    if (!host) return;

    var banners = [];
    var gasCheck = Core.validateGasUrl();

    if (!gasCheck.ok) {
      banners.push(
        '<div class="system-banner system-banner-rose">' +
          '<div class="min-w-0" style="flex:1 1 200px;">' +
            '<strong>Setup Backend Belum Selesai:</strong> ' + Core.escapeHtml(gasCheck.reason) +
          '</div>' +
          '<button type="button" id="btn-open-gas-setup" class="btn-secondary" style="padding:0.38rem 0.75rem;font-size:0.78rem;">Panduan Setup</button>' +
        '</div>'
      );
    }

    if (Core.isInAppBrowser() && !_dismissedInAppBanner) {
      banners.push(
        '<div class="system-banner system-banner-amber">' +
          '<div class="min-w-0" style="flex:1 1 200px;">' +
            '<strong>Mode Browser Dalam Aplikasi:</strong> Untuk kamera presensi, cetak PDF, &amp; instalasi penuh, buka tautan ini di <strong>Chrome</strong> atau <strong>Safari</strong>.' +
          '</div>' +
          '<div style="display:flex;gap:0.4rem;flex-shrink:0;">' +
            '<button type="button" id="btn-copy-app-url" class="btn-secondary" style="padding:0.35rem 0.7rem;font-size:0.76rem;">Salin Link</button>' +
            '<button type="button" id="btn-dismiss-inapp" class="btn-ghost" style="padding:0.35rem 0.5rem;font-size:0.76rem;" aria-label="Tutup">✕</button>' +
          '</div>' +
        '</div>'
      );
    }

    if (_updateBannerInfo) {
      banners.push(
        '<div class="system-banner system-banner-blue">' +
          '<div class="min-w-0" style="flex:1 1 200px;">' +
            '<strong>Pembaruan Tersedia:</strong> Versi terbaru SIGMA R-2 siap digunakan.' +
          '</div>' +
          '<button type="button" id="btn-apply-app-update" class="btn-primary" style="padding:0.38rem 0.8rem;font-size:0.78rem;">Muat Ulang</button>' +
        '</div>'
      );
    }

    host.innerHTML = banners.join('');
    host.style.display = banners.length > 0 ? 'flex' : 'none';

    // Izinkan scroll aman di Beranda saat ada banner aktif
    var shell = document.getElementById('app-shell');
    if (shell && shell.classList.contains('home-viewport')) {
      shell.classList.toggle('allow-scroll', banners.length > 0);
    }

    var setupBtn = document.getElementById('btn-open-gas-setup');
    if (setupBtn) {
      setupBtn.addEventListener('click', openGasSetupModal);
    }

    var copyBtn = document.getElementById('btn-copy-app-url');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var url = global.location.href;
        if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
          global.navigator.clipboard.writeText(url)
            .then(function () { Core.showToast('Tautan disalin. Tempel di Chrome atau Safari.', 'success'); })
            .catch(function () { Core.showToast('Salin tautan dari bilah alamat browser.', 'info'); });
        } else {
          Core.showToast('Salin tautan dari bilah alamat lalu buka di Chrome / Safari.', 'info');
        }
      });
    }

    var dismissBtn = document.getElementById('btn-dismiss-inapp');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () {
        _dismissedInAppBanner = true;
        renderSystemBanners();
      });
    }

    var updBtn = document.getElementById('btn-apply-app-update');
    if (updBtn) {
      updBtn.addEventListener('click', function () {
        Core.applyAppUpdate();
      });
    }
  }

  /* ------------------------------------------------------------------------
   * 6. MODAL / BOTTOM SHEET RAMAH KEYBOARD HP (#modal-root)
   * ------------------------------------------------------------------------ */
  function syncBodyModalLock() {
    var hasModal = _openModals.length > 0;
    document.body.classList.toggle('overflow-hidden', hasModal);
    document.body.classList.toggle('modal-open', hasModal);
  }

  function openModal(opts) {
    var options = opts || {};
    var root = document.getElementById('modal-root');
    if (!root) return '';

    var id = options.id || ('sigma-modal-' + (++_modalSeq));
    closeModal(id);

    var dismissible = options.dismissible !== false;
    var sizeClass = options.size === 'lg' ? ' modal-lg' : '';

    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop no-print';
    backdrop.id = id;
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    var subtitleHtml = options.subtitle
      ? '<div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px;">' + Core.escapeHtml(options.subtitle) + '</div>'
      : '';

    var closeBtnHtml = dismissible
      ? '<button type="button" class="btn-icon" data-modal-close="' + Core.escapeHtml(id) + '" aria-label="Tutup modal" style="width:36px;height:36px;">' + getIcon('close', 18) + '</button>'
      : '';

    var footerSection = options.footerHtml
      ? '<div class="modal-footer">' + options.footerHtml + '</div>'
      : '';

    backdrop.innerHTML =
      '<div class="modal-sheet' + sizeClass + '">' +
        '<div class="modal-header">' +
          '<div class="min-w-0">' +
            '<h3 style="margin:0;font-size:1rem;font-weight:800;line-height:1.25;color:var(--text-main);">' + Core.escapeHtml(options.title || 'Informasi') + '</h3>' +
            subtitleHtml +
          '</div>' +
          closeBtnHtml +
        '</div>' +
        '<div class="modal-body">' + (options.bodyHtml || '') + '</div>' +
        footerSection +
      '</div>';

    backdrop.addEventListener('click', function (ev) {
      if (dismissible && ev.target === backdrop) {
        closeModal(id);
      }
    });

    backdrop.querySelectorAll('[data-modal-close]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(id);
      });
    });

    root.appendChild(backdrop);
    _openModals.push({
      id: id,
      el: backdrop,
      dismissible: dismissible,
      onClose: typeof options.onClose === 'function' ? options.onClose : null
    });
    syncBodyModalLock();

    if (typeof options.onMount === 'function') {
      try { options.onMount(backdrop, id); } catch (_) {}
    }

    return id;
  }

  function closeModal(id) {
    var idx = -1;
    for (var i = _openModals.length - 1; i >= 0; i--) {
      if (!id || _openModals[i].id === id) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return;
    var entry = _openModals.splice(idx, 1)[0];
    if (entry.el && entry.el.parentNode) {
      entry.el.parentNode.removeChild(entry.el);
    }
    syncBodyModalLock();
    if (entry.onClose) {
      try { entry.onClose(); } catch (_) {}
    }
  }

  function closeAllModals() {
    while (_openModals.length > 0) {
      closeModal(_openModals[_openModals.length - 1].id);
    }
  }

  function confirmModal(opts) {
    var options = opts || {};
    return new Promise(function (resolve) {
      var settled = false;
      var finish = function (val) {
        if (settled) return;
        settled = true;
        resolve(val);
      };

      var reqText = options.requireText ? String(options.requireText) : '';
      var inputBlock = reqText
        ? '<div style="margin-top:0.85rem;">' +
            '<label class="form-label" for="confirm-req-input">Ketik <strong>' + Core.escapeHtml(reqText) + '</strong> untuk melanjutkan:</label>' +
            '<input id="confirm-req-input" class="input-field" type="text" autocomplete="off" placeholder="' + Core.escapeHtml(reqText) + '">' +
          '</div>'
        : '';

      var btnClass = options.danger ? 'btn-danger' : 'btn-primary';
      var modalId = openModal({
        title: options.title || 'Konfirmasi Tindakan',
        bodyHtml:
          '<p style="margin:0;font-size:0.9rem;color:var(--text-secondary);">' +
            Core.escapeHtml(options.message || 'Apakah Anda yakin ingin melanjutkan?') +
          '</p>' +
          inputBlock,
        footerHtml:
          '<button type="button" id="confirm-cancel-btn" class="btn-secondary">' + Core.escapeHtml(options.cancelText || 'Batal') + '</button>' +
          '<button type="button" id="confirm-ok-btn" class="' + btnClass + '"' + (reqText ? ' disabled' : '') + '>' + Core.escapeHtml(options.confirmText || 'Ya, Lanjutkan') + '</button>',
        onClose: function () {
          finish(false);
        },
        onMount: function (el, mid) {
          var okBtn = el.querySelector('#confirm-ok-btn');
          var cancelBtn = el.querySelector('#confirm-cancel-btn');
          var reqInput = el.querySelector('#confirm-req-input');

          if (reqInput && okBtn) {
            reqInput.addEventListener('input', function () {
              okBtn.disabled = reqInput.value.trim() !== reqText;
            });
          }
          if (cancelBtn) {
            cancelBtn.addEventListener('click', function () {
              finish(false);
              closeModal(mid);
            });
          }
          if (okBtn) {
            okBtn.addEventListener('click', function () {
              if (reqText && reqInput && reqInput.value.trim() !== reqText) return;
              finish(true);
              closeModal(mid);
            });
          }
        }
      });

      if (!modalId) finish(false);
    });
  }

  /* ------------------------------------------------------------------------
   * 7. MODAL DETAIL SINYAL & PANDUAN SETUP GAS_URL
   * ------------------------------------------------------------------------ */
  function openSignalModal() {
    var st = Core.getSignalStatus();
    var scope = _shellConfig.scope || '';
    var sess = scope ? Core.getSession(scope) : null;

    Core.getPendingSyncCount(scope || undefined, sess ? sess.uid : undefined).then(function (pendingCount) {
      var badgeCls = st.state === 'offline' ? 'badge-rose' : (st.state === 'syncing' ? 'badge-amber' : 'badge-emerald');
      var badgeTxt = st.state === 'offline' ? 'Offline' : (st.state === 'syncing' ? 'Menyinkronkan' : 'Online');
      var lastSyncLabel = st.lastSyncAt
        ? new Date(st.lastSyncAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        : 'Belum tersinkron sesi ini';

      openModal({
        title: 'Status Koneksi & Aplikasi',
        subtitle: 'SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2',
        bodyHtml:
          '<div style="display:flex;flex-direction:column;gap:0.75rem;font-size:0.86rem;">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;padding:0.65rem 0.85rem;border-radius:0.875rem;background:#F8FAFC;border:1px solid var(--border-soft);">' +
              '<span style="color:var(--text-muted);">Status Jaringan</span>' +
              '<span class="badge ' + badgeCls + '">' + Core.escapeHtml(badgeTxt) + '</span>' +
            '</div>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;">' +
              '<div style="padding:0.65rem 0.8rem;border-radius:0.875rem;background:#F8FAFC;border:1px solid var(--border-soft);">' +
                '<div style="font-size:0.72rem;color:var(--text-muted);">Versi Klien</div>' +
                '<div style="font-weight:700;">v.' + Core.escapeHtml(st.appVersion) + '</div>' +
              '</div>' +
              '<div style="padding:0.65rem 0.8rem;border-radius:0.875rem;background:#F8FAFC;border:1px solid var(--border-soft);">' +
                '<div style="font-size:0.72rem;color:var(--text-muted);">Versi Service Worker</div>' +
                '<div style="font-weight:700;">v.' + Core.escapeHtml(st.swVersion) + '</div>' +
              '</div>' +
              '<div style="padding:0.65rem 0.8rem;border-radius:0.875rem;background:#F8FAFC;border:1px solid var(--border-soft);">' +
                '<div style="font-size:0.72rem;color:var(--text-muted);">Sinkron Terakhir</div>' +
                '<div style="font-weight:700;">' + Core.escapeHtml(lastSyncLabel) + '</div>' +
              '</div>' +
              '<div style="padding:0.65rem 0.8rem;border-radius:0.875rem;background:#F8FAFC;border:1px solid var(--border-soft);">' +
                '<div style="font-size:0.72rem;color:var(--text-muted);">Antrean Offline</div>' +
                '<div style="font-weight:700;">' + pendingCount + ' item</div>' +
              '</div>' +
            '</div>' +
            '<div style="padding:0.65rem 0.85rem;border-radius:0.875rem;background:#F8FAFC;border:1px solid var(--border-soft);">' +
              '<div style="font-size:0.72rem;color:var(--text-muted);">Koneksi API Google Apps Script</div>' +
              '<div style="font-weight:600;color:' + (st.gasStatus.ok ? '#065F46' : '#9F1239') + ';">' +
                (st.gasStatus.ok ? 'URL /exec valid & siap digunakan' : Core.escapeHtml(st.gasStatus.reason)) +
              '</div>' +
            '</div>' +
            (st.lastSyncError
              ? '<div class="system-banner system-banner-rose"><div><strong>Catatan Terakhir:</strong> ' + Core.escapeHtml(st.lastSyncError) + '</div></div>'
              : '') +
          '</div>',
        footerHtml:
          '<button type="button" id="sig-modal-reload" class="btn-secondary">Muat Ulang</button>' +
          '<button type="button" id="sig-modal-sync" class="btn-primary">' + getIcon('sync', 16) + '<span>Sinkronkan Sekarang</span></button>',
        onMount: function (el, mid) {
          var reloadBtn = el.querySelector('#sig-modal-reload');
          var syncBtn = el.querySelector('#sig-modal-sync');
          if (reloadBtn) {
            reloadBtn.addEventListener('click', function () {
              Core.applyAppUpdate();
            });
          }
          if (syncBtn) {
            syncBtn.addEventListener('click', function () {
              closeModal(mid);
              if (typeof _shellConfig.onManualSync === 'function') {
                _shellConfig.onManualSync();
              } else if (scope) {
                Core.flushSyncQueue(scope).then(function () {
                  Core.showToast('Sinkronisasi selesai diperiksa.', 'success');
                });
              } else {
                Core.bootPublic({ force: true }).then(function (r) {
                  Core.showToast(r.ok ? 'Data berhasil disinkronkan.' : (r.error && r.error.message) || 'Gagal sinkronisasi.', r.ok ? 'success' : 'error');
                });
              }
            });
          }
        }
      });
    });
  }

  function openGasSetupModal() {
    var check = Core.validateGasUrl();
    openModal({
      title: 'Panduan Menghubungkan Backend GAS',
      subtitle: 'Langkah wajib Hari ke-1 sebelum aplikasi digunakan',
      bodyHtml:
        '<div style="display:flex;flex-direction:column;gap:0.75rem;font-size:0.86rem;color:var(--text-secondary);">' +
          '<div class="system-banner system-banner-rose"><div>' + Core.escapeHtml(check.reason || 'URL Web App GAS belum dikonfigurasi.') + '</div></div>' +
          '<ol style="margin:0;padding-left:1.25rem;display:flex;flex-direction:column;gap:0.5rem;">' +
            '<li>Buka Google Sheets SIGMA R-2 Anda lalu masuk ke menu <strong>Extensions → Apps Script</strong>.</li>' +
            '<li>Pastikan fungsi <code>initSystem()</code> sudah pernah dijalankan sampai selesai.</li>' +
            '<li>Klik <strong>Deploy → New deployment → Web app</strong>, atur <em>Execute as: Me</em> dan <em>Who has access: Anyone</em>.</li>' +
            '<li>Salin URL Web App yang berakhiran <strong>/exec</strong> (BUKAN <code>/dev</code>).</li>' +
            '<li>Buka file <code>js/core.js</code> di repositori GitHub Anda, lalu ganti nilai <code>GAS_URL</code> dengan URL <code>/exec</code> tersebut.</li>' +
          '</ol>' +
        '</div>',
      footerHtml: '<button type="button" class="btn-primary" data-modal-close="gas-setup-close">Mengerti</button>'
    });
  }

  /* ------------------------------------------------------------------------
   * 8. SPLASH SCREEN (SEKALI PER SESI BROWSER, z-70)
   * ------------------------------------------------------------------------ */
  function showSplashOnce(assetsMap) {
    var root = document.getElementById('splash-root');
    if (!root) return;
    if (Core.safeSessionGet('sigma_r2_splash_shown') === '1') return;
    Core.safeSessionSet('sigma_r2_splash_shown', '1');

    var maskotSrc = Core.getAssetOrDefault(assetsMap, 'maskot');
    var overlay = document.createElement('div');
    overlay.className = 'splash-overlay z-splash no-print';
    overlay.innerHTML =
      '<img id="splash-maskot-img" src="' + Core.escapeHtml(maskotSrc) + '" alt="Maskot SIGMA R-2" style="width:min(94vw,64vh);height:min(94vw,64vh);object-fit:contain;filter:drop-shadow(0 22px 30px rgba(2,6,23,0.45));">' +
      '<div style="text-align:center;width:100%;">' +
        '<div style="font-size:min(17vw,11vh);font-weight:800;letter-spacing:-0.03em;line-height:1.05;white-space:nowrap;text-shadow:0 2px 0 #1e3a8a,0 5px 0 #172554,0 12px 22px rgba(0,0,0,.35);">SIGMA R-2</div>' +
        '<div style="font-size:min(4.7vw,3.2vh);font-weight:600;color:#DBEAFE;margin-top:14px;white-space:nowrap;">Sistem Integrasi Guru Matematika</div>' +
      '</div>';

    root.innerHTML = '';
    root.appendChild(overlay);

    var img = document.getElementById('splash-maskot-img');
    if (img) {
      img.onerror = function () {
        if (img.src !== Core.DEFAULT_ASSETS.maskot) {
          img.src = Core.DEFAULT_ASSETS.maskot;
        }
      };
    }

    setTimeout(function () {
      overlay.classList.add('is-fading');
      setTimeout(function () {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      }, 380);
    }, 1600);
  }

  /* ------------------------------------------------------------------------
   * 9. PWA INSTAL & MODE LAYAR PENUH (STANDALONE MOBILE / FULLSCREEN PC)
   * ------------------------------------------------------------------------ */
  function canInstallPwa() {
    return !!_deferredInstallPrompt && !Core.isStandaloneMode();
  }

  function triggerInstall() {
    if (Core.isStandaloneMode()) {
      Core.showToast('Aplikasi SIGMA R-2 sudah terpasang dan berjalan dalam mode aplikasi.', 'success');
      return;
    }

    if (_deferredInstallPrompt) {
      var promptEv = _deferredInstallPrompt;
      _deferredInstallPrompt = null;
      promptEv.prompt();
      promptEv.userChoice.then(function (choice) {
        if (choice && choice.outcome === 'accepted') {
          Core.showToast('Instalasi SIGMA R-2 sedang diproses...', 'success');
        }
      }).catch(function () {});
      return;
    }

    if (Core.isIosDevice()) {
      openModal({
        title: 'Pasang SIGMA R-2 di iPhone / iPad',
        subtitle: '2 langkah mudah di Safari iOS (Status Bar tetap tampil)',
        bodyHtml:
          '<ol style="margin:0;padding-left:1.25rem;display:flex;flex-direction:column;gap:0.65rem;font-size:0.88rem;color:var(--text-secondary);">' +
            '<li>Pastikan halaman ini dibuka di browser <strong>Safari</strong>, lalu ketuk tombol <strong>Bagikan (Share)</strong> di bagian bawah layar.</li>' +
            '<li>Gulir ke bawah dan pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>, lalu ketuk <strong>Tambah</strong>.</li>' +
          '</ol>',
        footerHtml: '<button type="button" class="btn-primary" data-modal-close="ios-install-close">Tutup</button>'
      });
      return;
    }

    openModal({
      title: 'Pasang Aplikasi SIGMA R-2',
      subtitle: 'Panduan instalasi PWA',
      bodyHtml:
        '<p style="margin:0;font-size:0.88rem;color:var(--text-secondary);">' +
          'Buka menu browser (ikon titik tiga <strong>⋮</strong> di pojok kanan atas Chrome/Edge), lalu pilih <strong>Tambahkan ke Layar Utama / Instal Aplikasi</strong> agar SIGMA R-2 berjalan rapi dalam mode aplikasi.' +
        '</p>',
      footerHtml: '<button type="button" class="btn-primary" data-modal-close="gen-install-close">Mengerti</button>'
    });
  }

  function toggleFullscreen() {
    var isDesktop = global.innerWidth >= 1024 && !Core.isIosDevice();
    if (!isDesktop) {
      if (Core.isStandaloneMode()) {
        Core.showToast('Mode Layar Penuh Aplikasi (Standalone) sudah aktif dengan status bar tetap terlihat.', 'success');
      } else {
        openModal({
          title: 'Mode Layar Penuh Aplikasi (HP)',
          subtitle: 'Status bar baterai, jam & sinyal tetap tampil rapi',
          bodyHtml:
            '<p style="margin:0 0 0.75rem;font-size:0.88rem;color:var(--text-secondary);">' +
              'Di ponsel Android dan iPhone, mode layar penuh terbaik adalah <strong>Standalone PWA</strong> sehingga bilah alamat browser hilang namun status bar HP (jam, baterai, sinyal) tetap terlihat.' +
            '</p>' +
            '<p style="margin:0;font-size:0.85rem;color:var(--text-muted);">Ketuk tombol di bawah untuk memasang SIGMA R-2 ke layar utama Anda.</p>',
          footerHtml:
            '<button type="button" class="btn-secondary" data-modal-close="fs-cancel">Tutup</button>' +
            '<button type="button" id="fs-trigger-install" class="btn-primary">Pasang Sekarang</button>',
          onMount: function (el, mid) {
            var btn = el.querySelector('#fs-trigger-install');
            if (btn) {
              btn.addEventListener('click', function () {
                closeModal(mid);
                triggerInstall();
              });
            }
          }
        });
      }
      return;
    }

    var docEl = document.documentElement;
    if (!document.fullscreenElement) {
      if (docEl.requestFullscreen) {
        docEl.requestFullscreen().catch(function () {
          Core.showToast('Browser menolak mode layar penuh.', 'warning');
        });
      }
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
  }

  /* ------------------------------------------------------------------------
   * 10. KOMPONEN BERSAMA: LOGIN GATE, PROGRESS RING, EMPTY STATE & FOOTER PJ
   * ------------------------------------------------------------------------ */
  function renderLoginGate(targetEl, opts) {
    if (!targetEl) return;
    var options = opts || {};
    var scope = options.scope || '';
    var title = options.title || 'Masuk Modul';
    var subtitle = options.subtitle || 'Masukkan identitas dan kode akses Anda.';
    var userLabel = options.userLabel || 'Pilih Pengurus';
    var secretLabel = options.secretLabel || 'Kode Akses';
    var secretPlaceholder = options.secretPlaceholder || 'Masukkan kode akses...';
    var secretInputMode = options.numericOnly ? 'numeric' : 'text';
    var maxLenAttr = options.maxLength ? (' maxlength="' + parseInt(options.maxLength, 10) + '"') : '';
    var hideUserSelect = !!options.hideUserSelect;
    var users = Core.sortGuruAZ(Array.isArray(options.users) ? options.users : []);
    var idleReason = !!options.idleLocked;

    var userOptionsHtml = '<option value="">-- ' + Core.escapeHtml(userLabel) + ' --</option>';
    for (var i = 0; i < users.length; i++) {
      var u = users[i];
      var uid = u.idGuru || u.ID_Guru || '';
      var nama = u.namaGelar || u.Nama_Gelar || '';
      var jab = u.jabatan || u.Jabatan || '';
      var display = options.showJabatan && jab ? (nama + ' (' + jab + ')') : nama;
      userOptionsHtml += '<option value="' + Core.escapeHtml(uid) + '">' + Core.escapeHtml(display) + '</option>';
    }

    var selectBlock = hideUserSelect
      ? ''
      : '<div style="margin-bottom:0.85rem;">' +
          '<label class="form-label" for="login-user-select">' + Core.escapeHtml(userLabel) + '</label>' +
          (users.length > 8
            ? '<input id="login-user-search" type="search" class="input-field" placeholder="Ketik nama untuk menyaring cepat..." style="margin-bottom:0.45rem;">'
            : '') +
          '<select id="login-user-select" class="select-field" required>' + userOptionsHtml + '</select>' +
        '</div>';

    var helperNoteHtml = options.helperNote
      ? '<div class="system-banner system-banner-blue" style="margin-bottom:0.85rem;"><div>' + Core.escapeHtml(options.helperNote) + '</div></div>'
      : '';

    var idleAlertHtml = idleReason
      ? '<div class="system-banner system-banner-amber" style="margin-bottom:0.85rem;"><div><strong>Sesi Terkunci Otomatis:</strong> Tidak ada aktivitas selama 5 menit. Silakan masuk kembali demi keamanan data.</div></div>'
      : '';

    targetEl.innerHTML =
      '<div style="max-width:440px;margin:1rem auto 0;">' +
        '<div class="card-soft">' +
          '<div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:1rem;">' +
            '<div style="width:44px;height:44px;border-radius:1rem;background:var(--blue-50);color:var(--blue-600);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">' +
              getIcon(options.icon || 'lock', 22) +
            '</div>' +
            '<div class="min-w-0">' +
              '<h1 style="margin:0;font-size:1.1rem;font-weight:800;line-height:1.25;">' + Core.escapeHtml(title) + '</h1>' +
              '<p style="margin:2px 0 0;font-size:0.8rem;color:var(--text-muted);">' + Core.escapeHtml(subtitle) + '</p>' +
            '</div>' +
          '</div>' +
          idleAlertHtml +
          helperNoteHtml +
          '<div id="login-inline-error" class="system-banner system-banner-rose is-hidden" style="margin-bottom:0.85rem;"></div>' +
          '<form id="sigma-login-form" novalidate>' +
            selectBlock +
            '<div style="margin-bottom:1rem;">' +
              '<label class="form-label" for="login-secret-input">' + Core.escapeHtml(secretLabel) + '</label>' +
              '<div style="position:relative;display:flex;align-items:center;">' +
                '<input id="login-secret-input" class="input-field" type="password" inputmode="' + secretInputMode + '" autocomplete="current-password" placeholder="' + Core.escapeHtml(secretPlaceholder) + '"' + maxLenAttr + ' style="padding-right:2.75rem;" required>' +
                '<button type="button" id="login-toggle-eye" aria-label="Tampilkan atau sembunyikan kode" style="position:absolute;right:0.5rem;border:0;background:transparent;color:var(--text-muted);padding:0.35rem;">' +
                  getIcon('eye', 18) +
                '</button>' +
              '</div>' +
            '</div>' +
            '<button type="submit" id="login-submit-btn" class="btn-primary" style="width:100%;padding:0.75rem 1rem;">' +
              getIcon('shield', 18) +
              '<span>' + Core.escapeHtml(options.submitLabel || 'Masuk Sekarang') + '</span>' +
            '</button>' +
          '</form>' +
          '<div style="margin-top:0.85rem;text-align:center;">' +
            '<a href="./index.html" style="font-size:0.8rem;font-weight:600;color:var(--blue-600);">← Kembali ke Beranda</a>' +
          '</div>' +
        '</div>' +
      '</div>';

    var searchEl = targetEl.querySelector('#login-user-search');
    var selectEl = targetEl.querySelector('#login-user-select');
    var secretEl = targetEl.querySelector('#login-secret-input');
    var eyeBtn = targetEl.querySelector('#login-toggle-eye');
    var formEl = targetEl.querySelector('#sigma-login-form');
    var submitBtn = targetEl.querySelector('#login-submit-btn');
    var errBox = targetEl.querySelector('#login-inline-error');

    if (searchEl && selectEl) {
      searchEl.addEventListener('input', function () {
        var q = searchEl.value.trim().toLowerCase();
        var filtered = q
          ? users.filter(function (u) {
              var n = String(u.namaGelar || u.Nama_Gelar || '').toLowerCase();
              var j = String(u.jabatan || u.Jabatan || '').toLowerCase();
              return n.indexOf(q) !== -1 || j.indexOf(q) !== -1;
            })
          : users;
        var html = '<option value="">-- ' + Core.escapeHtml(userLabel) + ' (' + filtered.length + ') --</option>';
        for (var k = 0; k < filtered.length; k++) {
          var item = filtered[k];
          var uid = item.idGuru || item.ID_Guru || '';
          var nama = item.namaGelar || item.Nama_Gelar || '';
          var jab = item.jabatan || item.Jabatan || '';
          var disp = options.showJabatan && jab ? (nama + ' (' + jab + ')') : nama;
          html += '<option value="' + Core.escapeHtml(uid) + '">' + Core.escapeHtml(disp) + '</option>';
        }
        selectEl.innerHTML = html;
        if (filtered.length === 1) {
          selectEl.value = filtered[0].idGuru || filtered[0].ID_Guru || '';
        }
      });
    }

    if (eyeBtn && secretEl) {
      eyeBtn.addEventListener('click', function () {
        var isPass = secretEl.type === 'password';
        secretEl.type = isPass ? 'text' : 'password';
        eyeBtn.innerHTML = getIcon(isPass ? 'eyeOff' : 'eye', 18);
      });
    }

    if (formEl) {
      formEl.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (errBox) {
          errBox.classList.add('is-hidden');
          errBox.textContent = '';
        }

        var idGuru = hideUserSelect ? '' : (selectEl ? selectEl.value.trim() : '');
        var secret = secretEl ? secretEl.value.trim() : '';

        if (!hideUserSelect && !idGuru) {
          if (errBox) {
            errBox.textContent = 'Silakan pilih nama terlebih dahulu.';
            errBox.classList.remove('is-hidden');
          }
          return;
        }
        if (!secret) {
          if (errBox) {
            errBox.textContent = 'Silakan masukkan ' + secretLabel.toLowerCase() + '.';
            errBox.classList.remove('is-hidden');
          }
          return;
        }

        Core.withSubmitLock('login:' + scope, submitBtn, function () {
          if (typeof options.onSubmit !== 'function') return Promise.resolve();
          return Promise.resolve(options.onSubmit({
            idGuru: idGuru,
            secret: secret,
            showError: function (msg) {
              if (errBox) {
                errBox.textContent = msg;
                errBox.classList.remove('is-hidden');
              }
              Core.playSound('error');
            }
          }));
        });
      });
    }
  }

  function renderProgressRing(percent, opts) {
    var options = opts || {};
    var pct = Core.clamp(Math.round(Number(percent) || 0), 0, 100);
    var size = options.size || 72;
    var stroke = options.stroke || 7;
    var radius = (size - stroke) / 2;
    var circumference = 2 * Math.PI * radius;
    var offset = circumference * (1 - pct / 100);
    var color = options.color || (pct >= 80 ? '#10B981' : (pct >= 50 ? '#2563EB' : '#F59E0B'));
    var subText = options.subLabel
      ? '<span style="font-size:9px;font-weight:600;color:var(--text-muted);margin-top:2px;">' + Core.escapeHtml(options.subLabel) + '</span>'
      : '';

    return (
      '<div class="progress-ring-wrap" style="width:' + size + 'px;height:' + size + 'px;" aria-label="' + pct + '%">' +
        '<svg class="progress-ring-svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
          '<circle class="progress-ring-track" cx="' + (size / 2) + '" cy="' + (size / 2) + '" r="' + radius + '" stroke-width="' + stroke + '"></circle>' +
          '<circle class="progress-ring-fill" cx="' + (size / 2) + '" cy="' + (size / 2) + '" r="' + radius + '" stroke-width="' + stroke + '" stroke="' + color + '" stroke-dasharray="' + circumference.toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '"></circle>' +
        '</svg>' +
        '<div class="progress-ring-label">' +
          '<span style="font-size:' + Math.round(size * 0.21) + 'px;color:var(--text-main);">' + pct + '%</span>' +
          subText +
        '</div>' +
      '</div>'
    );
  }

  function renderEmptyState(opts) {
    var options = opts || {};
    return (
      '<div class="card-soft" style="text-align:center;padding:2rem 1.25rem;">' +
        '<div style="width:48px;height:48px;margin:0 auto 0.75rem;border-radius:1rem;background:#F1F5F9;color:var(--text-muted);display:inline-flex;align-items:center;justify-content:center;">' +
          getIcon(options.icon || 'file', 24) +
        '</div>' +
        '<div style="font-size:0.95rem;font-weight:700;color:var(--text-main);">' + Core.escapeHtml(options.title || 'Belum Ada Data') + '</div>' +
        '<p style="margin:0.35rem auto 0;max-width:360px;font-size:0.82rem;color:var(--text-muted);">' + Core.escapeHtml(options.description || 'Data akan tampil di sini setelah tersedia.') + '</p>' +
      '</div>'
    );
  }

  /**
   * Footer Penanggung Jawab (PJ) 1 Baris di Portal SIGMA.
   * Patuh iOS User-Gesture Rule: ikon WA berupa tautan <a> eksplisit hanya jika WA valid.
   */
  function renderPjFooter(opts) {
    var options = opts || {};
    var nama = String(options.nama || '').trim() || 'Pengurus SIGMA R-2';
    var waUrl = Core.formatWhatsAppUrl(options.wa || '', options.waText || '');
    var label = options.label || 'Penanggung Jawab';

    var waLinkHtml = waUrl
      ? '<a href="' + Core.escapeHtml(waUrl) + '" target="_blank" rel="noopener noreferrer" ' +
        'style="display:inline-flex;align-items:center;gap:0.3rem;padding:0.25rem 0.65rem;border-radius:999px;background:#D1FAE5;color:#065F46;font-size:0.74rem;font-weight:700;flex-shrink:0;" ' +
        'title="Hubungi ' + Core.escapeHtml(nama) + ' via WhatsApp">' +
          getIcon('whatsapp', 14) +
          '<span>WhatsApp</span>' +
        '</a>'
      : '';

    return (
      '<footer style="margin-top:1.25rem;padding:0.65rem 0.9rem;border-radius:1rem;background:#FFFFFF;border:1px solid var(--border-soft);display:flex;align-items:center;justify-content:space-between;gap:0.5rem;font-size:0.76rem;color:var(--text-muted);">' +
        '<div class="truncate-line min-w-0">' +
          '<span>' + Core.escapeHtml(label) + ': </span>' +
          '<strong style="color:var(--text-main);">' + Core.escapeHtml(nama) + '</strong>' +
        '</div>' +
        waLinkHtml +
      '</footer>'
    );
  }

  /* ------------------------------------------------------------------------
   * 11. INISIALISASI SHELL GLOBAL
   * ------------------------------------------------------------------------ */
  function bindGlobalEventsOnce() {
    if (_listenersBound) return;
    _listenersBound = true;

    global.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      _deferredInstallPrompt = ev;
    });

    global.addEventListener('appinstalled', function () {
      _deferredInstallPrompt = null;
      Core.showToast('SIGMA R-2 berhasil dipasang di perangkat Anda.', 'success');
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && _openModals.length > 0) {
        var top = _openModals[_openModals.length - 1];
        if (top && top.dismissible) {
          closeModal(top.id);
        }
      }
    });

    Core.onSignalChange(function (status) {
      updateSignalDotUi(status);
    });

    Core.onUpdateAvailable(function (info) {
      _updateBannerInfo = info;
      renderSystemBanners();
    });
  }

  function initShell(config) {
    var cfg = config || {};
    _shellConfig.pageId = cfg.pageId || 'index';
    _shellConfig.scope = cfg.scope || '';
    _shellConfig.logoSrc = cfg.logoSrc || Core.DEFAULT_ASSETS.logoSigma;
    _shellConfig.headerAction = cfg.headerAction || null;
    _shellConfig.navItems = Array.isArray(cfg.navItems) ? cfg.navItems : [];
    _shellConfig.activeNavKey = cfg.activeNavKey || '';
    _shellConfig.sidebarFooterHtml = cfg.sidebarFooterHtml || '';
    _shellConfig.onManualSync = typeof cfg.onManualSync === 'function' ? cfg.onManualSync : null;

    bindGlobalEventsOnce();
    renderHeader();
    renderNavigation();
    renderSystemBanners();

    // Daftarkan Service Worker di seluruh halaman MPA
    Core.registerServiceWorker();

    // Muat logo publik tersimpan dari IndexedDB bila ada
    Core.getPublicAssets().then(function (pubAssets) {
      if (pubAssets && pubAssets.logoSigma) {
        updateHeaderLogo(pubAssets.logoSigma);
      }
      if (cfg.showSplash) {
        showSplashOnce(pubAssets);
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 12. EKSPOR GLOBAL window.AppLayout
   * ------------------------------------------------------------------------ */
  global.AppLayout = {
    initShell: initShell,
    setHeaderConfig: setHeaderConfig,
    updateHeaderLogo: updateHeaderLogo,
    setNavItems: setNavItems,
    renderSystemBanners: renderSystemBanners,
    openModal: openModal,
    closeModal: closeModal,
    closeAllModals: closeAllModals,
    confirmModal: confirmModal,
    openSignalModal: openSignalModal,
    openGasSetupModal: openGasSetupModal,
    showSplashOnce: showSplashOnce,
    triggerInstall: triggerInstall,
    toggleFullscreen: toggleFullscreen,
    canInstallPwa: canInstallPwa,
    renderLoginGate: renderLoginGate,
    renderProgressRing: renderProgressRing,
    renderEmptyState: renderEmptyState,
    renderPjFooter: renderPjFooter,
    getIcon: getIcon
  };
})(window);
