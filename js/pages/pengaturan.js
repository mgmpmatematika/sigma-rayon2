/* ==========================================================================
 * SIGMA R-2 — Pengendali Halaman Pengaturan Terpusat (pengaturan.html)
 * Eksklusif Jabatan Ketua | Kontrak: window.AppCore & window.AppLayout
 * Fitur:
 * 1. Bootstrap Anti-Deadlock (SYSTEM_ACTIVATED = FALSE -> token baru mulus)
 * 2. Mode Recovery Live-Safe (KETUA_FORCE_CHANGE_PW = TRUE)
 * 3. Akses & Keamanan (5 Kredensial, Whitelist Allowed_Modules, Syarat Portal,
 *    Reset Rate-Limit, forceLogoutAll, Backup, Log Arsip, Restore, Scoped Reset)
 * 4. Kegiatan & Lokasi GPS (CRUD Soft-Delete + Uji Lokasi Haversine Live)
 * 5. Identitas, Cetak, Pejabat TTD, PJ Portal, Upload Aset & Canvas Pad TTD
 * 6. Log Aktivitas (Tail-Read) & Analitik Kunjungan Portal + Sinkron Global
 * ========================================================================== */

(function (global) {
  'use strict';

  var SCOPE = 'pengaturan';
  var MAX_RESTORE_BYTES = 4 * 1024 * 1024; // 4 MB guard pra-FileReader

  var ASSET_SPECS = [
    { key: 'logoSigma', label: 'Logo SIGMA R-2', group: 'Publik', maxWidth: 400, maxHeight: 400, maxBytes: 80 * 1024, mimeType: 'image/png', canDraw: false },
    { key: 'maskot', label: 'Maskot SIGMA R-2', group: 'Publik', maxWidth: 640, maxHeight: 640, maxBytes: 120 * 1024, mimeType: 'image/png', canDraw: false },
    { key: 'logoPemkab', label: 'Logo Pemkab (Kop Surat)', group: 'Terproteksi', maxWidth: 400, maxHeight: 400, maxBytes: 80 * 1024, mimeType: 'image/png', canDraw: false },
    { key: 'ttdKetua', label: 'TTD Digital Ketua', group: 'Terproteksi', maxWidth: 600, maxHeight: 240, maxBytes: 60 * 1024, mimeType: 'image/png', canDraw: true },
    { key: 'ttdSekretaris', label: 'TTD Digital Sekretaris', group: 'Terproteksi', maxWidth: 600, maxHeight: 240, maxBytes: 60 * 1024, mimeType: 'image/png', canDraw: true },
    { key: 'ttdBendahara', label: 'TTD Digital Bendahara', group: 'Terproteksi', maxWidth: 600, maxHeight: 240, maxBytes: 60 * 1024, mimeType: 'image/png', canDraw: true }
  ];

  var MODUL_OPTIONS = [
    { key: 'pengaturan', label: 'Pengaturan' },
    { key: 'sekretaris', label: 'Sekretaris' },
    { key: 'bendahara', label: 'Bendahara' },
    { key: 'pustaka', label: 'Pustaka' },
    { key: 'kehadiran', label: 'Kehadiran' }
  ];

  var state = {
    activeTab: 'akses',
    systemActivated: true,
    forceChangePw: false,
    session: null,
    isSyncing: false,
    isLogsLoading: false,
    logsLoadedOnce: false,

    publicAssets: {},
    protectedAssets: {},
    settings: {},
    pengurusPublicList: [],
    guruList: [],
    kegiatanList: [],
    logsList: [],
    kunjunganList: [],
    kunjunganStats: null,

    // Filter UI
    pengurusSearch: '',
    kegiatanStatusFilter: 'ALL',
    logSearch: '',
    logModulFilter: 'ALL',
    gpsTestResult: null,
    gpsTestSelectedKegiatanId: '',
    restoreFileSnapshot: null,
    restoreFileName: ''
  };

  function Core() { return global.AppCore; }
  function Layout() { return global.AppLayout; }

  /* ------------------------------------------------------------------------
   * 1. HELPER UMUM & NORMALISASI FIELD KANONIS
   * ------------------------------------------------------------------------ */
  function getField(obj, keys, fallback) {
    if (!obj || typeof obj !== 'object') return fallback !== undefined ? fallback : '';
    for (var i = 0; i < keys.length; i++) {
      var val = obj[keys[i]];
      if (val !== undefined && val !== null && String(val).trim() !== '') return val;
    }
    return fallback !== undefined ? fallback : '';
  }

  function getSetting(key, fallback) {
    if (state.settings && state.settings[key] !== undefined && state.settings[key] !== null && state.settings[key] !== '') {
      return state.settings[key];
    }
    return fallback !== undefined ? fallback : '';
  }

  function getMergedAssets() {
    return Object.assign({}, state.publicAssets || {}, state.protectedAssets || {});
  }

  function isBootstrapKetuaSession() {
    var s = state.session;
    if (!s) return false;
    var uid = String(s.uid || (s.user && (s.user.idGuru || s.user.ID_Guru)) || '').trim();
    return uid === 'BOOTSTRAP_KETUA';
  }

  function getActiveKetuaListFromDataGuru() {
    var c = Core();
    return c.sortGuruAZ(state.guruList.filter(function (g) {
      var st = String(getField(g, ['Status_Aktif', 'statusAktif'], 'AKTIF')).toUpperCase();
      var jab = String(getField(g, ['Jabatan', 'jabatan'], '')).trim();
      return st === 'AKTIF' && jab === 'Ketua';
    }));
  }

  function parseAllowedModules(raw) {
    var c = Core();
    if (Array.isArray(raw)) return raw.map(String);
    var parsed = c.safeJsonParse(String(raw || '[]'), []);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  }

  function splitWibToInputs(wibStr) {
    var raw = String(wibStr || '').trim();
    var m = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/);
    if (!m) {
      var now = Core().getWibNowParts();
      return { date: now.dateStr, time: '08:00' };
    }
    return { date: m[1], time: m[2] || '08:00' };
  }

  function joinInputsToWib(dateVal, timeVal) {
    var d = String(dateVal || '').trim();
    var t = String(timeVal || '08:00').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
    if (!/^\d{2}:\d{2}$/.test(t)) t = '08:00';
    return d + ' ' + t + ':00';
  }

  function buildDownloadModal(title, subtitle, fileName, jsonData) {
    var c = Core();
    var l = Layout();
    var text = typeof jsonData === 'string' ? jsonData : JSON.stringify(jsonData, null, 2);
    var sizeKb = Math.max(1, Math.round(new Blob([text]).size / 1024));
    var blobUrl = '';

    l.openModal({
      id: 'modal-json-download',
      title: title,
      subtitle: subtitle,
      size: 'sm',
      bodyHtml:
        '<div class="flex flex-col gap-3">' +
          '<div class="rounded-2xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900">' +
            '<div class="font-bold">Berkas Siap Diunduh</div>' +
            '<div class="mt-1 break-all">Nama: <strong>' + c.escapeHtml(fileName) + '</strong></div>' +
            '<div class="mt-0.5">Ukuran: <strong>' + sizeKb + ' KB</strong></div>' +
          '</div>' +
          '<p class="text-xs text-slate-600 leading-relaxed">Ketuk tombol di bawah untuk menyimpan berkas ke perangkat Anda. Simpan di tempat aman dan jangan unggah ke repositori publik.</p>' +
        '</div>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-json-download">Tutup</button>' +
        '<a id="btn-trigger-json-dl" class="btn-primary inline-flex items-center justify-center gap-1.5" download="' + c.escapeHtml(fileName) + '" href="#">' +
          l.getIcon('download', 16) +
          '<span>Unduh Berkas</span>' +
        '</a>',
      onMount: function () {
        try {
          var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
          blobUrl = URL.createObjectURL(blob);
          var link = document.getElementById('btn-trigger-json-dl');
          if (link) link.href = blobUrl;
        } catch (_) {}
      },
      onClose: function () {
        if (blobUrl) {
          try { URL.revokeObjectURL(blobUrl); } catch (_) {}
          blobUrl = '';
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 2. MANAJEMEN SESI, SHELL & NAVIGASI
   * ------------------------------------------------------------------------ */
  function getNavItems() {
    if (!state.session) {
      return [
        { key: 'akses', label: 'Akses', icon: 'shield', onClick: function () { renderLoginView(); } },
        { key: 'home', label: 'Home', icon: 'home', href: './index.html' }
      ];
    }
    return [
      { key: 'akses', label: 'Akses', icon: 'shield', onClick: function () { switchTab('akses'); } },
      { key: 'kegiatan', label: 'Kegiatan', icon: 'calendar', onClick: function () { switchTab('kegiatan'); } },
      { key: 'identitas', label: 'Identitas', icon: 'idCard', onClick: function () { switchTab('identitas'); } },
      { key: 'log', label: 'Log', icon: 'history', onClick: function () { switchTab('log'); } },
      { key: 'home', label: 'Home', icon: 'home', href: './index.html' }
    ];
  }

  function buildSidebarFooterHtml() {
    var c = Core();
    var l = Layout();
    if (!state.session) {
      return '<div class="px-3 py-2 text-[11px] text-slate-400 border-t border-slate-800/80">SIGMA R-2 v.' + c.escapeHtml(c.APP_CLIENT_VERSION) + '</div>';
    }
    var nama = getField(state.session.user || state.session, ['namaGelar', 'Nama_Gelar', 'nama'], 'Ketua SIGMA R-2');
    return (
      '<div class="flex flex-col gap-2 pt-2 border-t border-slate-800/80">' +
        '<div class="px-2 text-[11px] text-slate-300 truncate" title="' + c.escapeHtml(nama) + '">' + c.escapeHtml(nama) + '</div>' +
        '<button type="button" id="sidebar-sync-global-btn" class="w-full btn-primary py-2 text-xs inline-flex items-center justify-center gap-1.5">' +
          l.getIcon('sync', 15) + '<span>Sinkron Global</span>' +
        '</button>' +
        '<button type="button" id="sidebar-logout-btn" class="w-full btn-ghost text-slate-300 hover:text-white py-2 text-xs inline-flex items-center justify-center gap-1.5">' +
          l.getIcon('logout', 15) + '<span>Keluar Sesi</span>' +
        '</button>' +
      '</div>'
    );
  }

  function syncShellUi() {
    var c = Core();
    var l = Layout();
    var logoSrc = c.getAssetOrDefault(getMergedAssets(), 'logoSigma');

    l.initShell({
      pageId: 'pengaturan',
      scope: SCOPE,
      logoSrc: logoSrc,
      headerAction: state.session
        ? { icon: 'sync', label: 'Sinkron Global', onClick: handleSinkronGlobal }
        : { icon: 'home', label: 'Beranda', href: './index.html' },
      navItems: getNavItems(),
      activeNavKey: state.activeTab,
      sidebarFooterHtml: buildSidebarFooterHtml(),
      onManualSync: handleSinkronGlobal,
      showSplash: false
    });

    if (typeof l.renderSystemBanners === 'function') {
      l.renderSystemBanners();
    }

    var syncBtn = document.getElementById('sidebar-sync-global-btn');
    if (syncBtn) syncBtn.addEventListener('click', handleSinkronGlobal);
    var outBtn = document.getElementById('sidebar-logout-btn');
    if (outBtn) outBtn.addEventListener('click', handleLogout);
  }

  function handleLogout() {
    var c = Core();
    c.clearSession(SCOPE);
    state.session = null;
    state.forceChangePw = false;
    state.protectedAssets = {};
    state.logsLoadedOnce = false;
    c.showToast('Sesi Ketua berhasil ditutup dan aset terproteksi dibersihkan.', 'info', 2800);
    syncShellUi();
    renderLoginView(false);
  }

  function switchTab(tabKey) {
    if (state.forceChangePw) {
      openForceChangePasswordModal();
      return;
    }
    var allowed = { akses: true, kegiatan: true, identitas: true, log: true };
    state.activeTab = allowed[tabKey] ? tabKey : 'akses';
    Layout().setNavItems(getNavItems(), state.activeTab);
    renderActiveTab();
    if (state.activeTab === 'log' && !state.logsLoadedOnce) {
      loadLogsAndAnalytics(false);
    }
  }

  /* ------------------------------------------------------------------------
   * 3. APPLY DATA BOOTSTRAP & LOGIN GATE + RECOVERY FORCE CHANGE PASSWORD
   * ------------------------------------------------------------------------ */
  function normalizeSettingsMap(rawSettings) {
    if (!rawSettings) return {};
    if (Array.isArray(rawSettings)) {
      var map = {};
      for (var i = 0; i < rawSettings.length; i++) {
        var row = rawSettings[i];
        var k = getField(row, ['Key', 'key'], '');
        if (k) map[k] = row.Value !== undefined ? row.Value : row.value;
      }
      return map;
    }
    return Object.assign({}, rawSettings);
  }

  function applyPublicBootstrap(res) {
    var c = Core();
    var data = (res && res.data && typeof res.data === 'object') ? res.data : (res || {});
    if (data.systemActivated !== undefined) state.systemActivated = c.toBool(data.systemActivated);
    else if (data.SYSTEM_ACTIVATED !== undefined) state.systemActivated = c.toBool(data.SYSTEM_ACTIVATED);

    if (data.publicAssets && typeof data.publicAssets === 'object') {
      state.publicAssets = Object.assign({}, state.publicAssets, data.publicAssets);
    }
    if (Array.isArray(data.pengurusList)) {
      state.pengurusPublicList = data.pengurusList;
    }
  }

  function applyScopeBootstrap(res) {
    var c = Core();
    var data = (res && res.data && typeof res.data === 'object') ? res.data : (res || {});

    if (data.systemActivated !== undefined) state.systemActivated = c.toBool(data.systemActivated);
    else if (data.SYSTEM_ACTIVATED !== undefined) state.systemActivated = c.toBool(data.SYSTEM_ACTIVATED);

    if (data.forceChangePassword !== undefined) state.forceChangePw = c.toBool(data.forceChangePassword);
    else if (data.ketuaForceChangePw !== undefined) state.forceChangePw = c.toBool(data.ketuaForceChangePw);

    if (data.publicAssets && typeof data.publicAssets === 'object') {
      state.publicAssets = Object.assign({}, state.publicAssets, data.publicAssets);
    }
    if (data.protectedAssets && typeof data.protectedAssets === 'object') {
      state.protectedAssets = Object.assign({}, state.protectedAssets, data.protectedAssets);
    }
    if (data.settings || data.pengaturan) {
      state.settings = Object.assign({}, state.settings, normalizeSettingsMap(data.settings || data.pengaturan));
    }
    if (Array.isArray(data.guru) || Array.isArray(data.dataGuru) || Array.isArray(data.guruList)) {
      state.guruList = c.sortGuruAZ(data.guru || data.dataGuru || data.guruList || []);
    }
    if (Array.isArray(data.kegiatan) || Array.isArray(data.kegiatanList)) {
      state.kegiatanList = data.kegiatan || data.kegiatanList || [];
    }
    if (Array.isArray(data.logs) || Array.isArray(data.logAktivitas)) {
      state.logsList = data.logs || data.logAktivitas || [];
      state.logsLoadedOnce = true;
    }
    if (Array.isArray(data.kunjungan) || Array.isArray(data.kunjunganList)) {
      state.kunjunganList = data.kunjungan || data.kunjunganList || [];
    }

    Layout().updateHeaderLogo(c.getAssetOrDefault(getMergedAssets(), 'logoSigma'));
  }

  function renderLoginView(idleLocked) {
    var c = Core();
    var l = Layout();
    var main = document.getElementById('app-main');
    if (!main) return;

    var ketuaUsers = c.sortGuruAZ(state.pengurusPublicList.filter(function (u) {
      return String(getField(u, ['jabatan', 'Jabatan'], '')).trim() === 'Ketua';
    }));

    var isInitialBootstrap = !state.systemActivated && ketuaUsers.length === 0;
    var helperNote = !state.systemActivated
      ? 'Sistem belum diaktifkan. Masuk memakai kata sandi awal Ketua dari server GAS untuk menjalankan Aktivasi Sistem Anti-Deadlock.'
      : 'Hanya Ketua aktif yang berwenang mengakses panel Pengaturan Terpusat.';

    l.renderLoginGate(main, {
      scope: SCOPE,
      title: !state.systemActivated ? 'Aktivasi Awal Ketua SIGMA R-2' : 'Pengaturan Terpusat (Ketua)',
      subtitle: 'Keamanan, Kegiatan & GPS, Identitas Cetak, serta Audit Trail',
      userLabel: 'Akun Ketua Aktif',
      secretLabel: 'Kata Sandi Ketua',
      secretPlaceholder: 'Masukkan kata sandi Ketua...',
      numericOnly: false,
      maxLength: 64,
      hideUserSelect: isInitialBootstrap,
      users: ketuaUsers,
      showJabatan: true,
      helperNote: helperNote,
      idleLocked: !!idleLocked,
      icon: 'shield',
      submitLabel: !state.systemActivated ? 'Masuk Mode Aktivasi' : 'Buka Panel Pengaturan',
      onSubmit: function (creds) {
        var idGuru = creds && (creds.idGuru || creds.uid || '');
        var password = creds && (creds.secret || creds.password || '');

        if (!isInitialBootstrap && !idGuru) {
          c.showToast('Pilih nama Ketua terlebih dahulu.', 'warning');
          return Promise.resolve(false);
        }
        if (!password) {
          c.showToast('Masukkan kata sandi Ketua.', 'warning');
          return Promise.resolve(false);
        }

        return c.request('loginPengurus', {
          scope: SCOPE,
          idGuru: idGuru || '',
          password: password,
          includeBootstrap: true
        }, {
          scope: 'public',
          timeoutMs: 35000,
          noRetry: true
        }).then(function (res) {
          if (!res || !res.ok || !res.data) {
            var errMsg = (res && res.error && res.error.message) || 'Login gagal. Periksa kata sandi Ketua Anda.';
            c.showToast(errMsg, 'error', 4200);
            return false;
          }

          var d = res.data;
          var token = d.token || d.sessionToken || '';
          var userObj = d.user || {
            idGuru: d.uid || idGuru || 'BOOTSTRAP_KETUA',
            namaGelar: d.namaGelar || 'Ketua SIGMA R-2',
            jabatan: d.jabatan || 'Ketua'
          };

          var sess = {
            token: token,
            uid: d.uid || userObj.idGuru || 'BOOTSTRAP_KETUA',
            scope: SCOPE,
            user: userObj,
            exp: d.exp || 0,
            forceChangePassword: c.toBool(d.forceChangePassword || d.ketuaForceChangePw)
          };

          c.setSession(SCOPE, sess);
          state.session = sess;
          state.forceChangePw = sess.forceChangePassword;
          if (d.systemActivated !== undefined) state.systemActivated = c.toBool(d.systemActivated);

          if (d.bootstrap) {
            applyScopeBootstrap({ data: d.bootstrap });
          } else {
            applyScopeBootstrap(res);
          }

          c.startIdleMonitor(SCOPE);
          syncShellUi();

          if (state.forceChangePw) {
            renderActiveTab();
            openForceChangePasswordModal();
            return true;
          }

          c.showToast('Selamat datang di Pengaturan Terpusat SIGMA R-2.', 'success', 2500);
          renderActiveTab();

          if (!d.bootstrap) {
            loadScopeData(false, false);
          }
          return true;
        });
      }
    });
  }

  function openForceChangePasswordModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-force-change-pw',
      title: 'Wajib Ganti Kata Sandi Ketua (Mode Recovery)',
      subtitle: 'Akses pengaturan lain dikunci sementara demi keamanan hingga sandi diganti',
      size: 'sm',
      dismissible: false,
      bodyHtml:
        '<form id="form-force-pw" class="flex flex-col gap-3">' +
          '<div class="system-banner system-banner-amber text-xs">' +
            'Akun Ketua sedang dalam Mode Recovery Live-Safe. Buat kata sandi baru minimal 8 karakter agar seluruh menu Pengaturan terbuka kembali.' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="force-pw-old">Kata Sandi Saat Ini</label>' +
            '<input id="force-pw-old" type="password" class="input-field" required autocomplete="current-password">' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="force-pw-new">Kata Sandi Baru (min. 8 karakter)</label>' +
            '<input id="force-pw-new" type="password" class="input-field" minlength="8" required autocomplete="new-password">' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="force-pw-confirm">Ulangi Kata Sandi Baru</label>' +
            '<input id="force-pw-confirm" type="password" class="input-field" minlength="8" required autocomplete="new-password">' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" id="btn-force-pw-logout" class="btn-secondary">Keluar</button>' +
        '<button type="button" id="btn-force-pw-submit" class="btn-primary">Simpan Sandi Baru</button>',
      onMount: function () {
        var outBtn = document.getElementById('btn-force-pw-logout');
        if (outBtn) outBtn.addEventListener('click', function () { l.closeAllModals(); handleLogout(); });

        var subBtn = document.getElementById('btn-force-pw-submit');
        if (subBtn) {
          subBtn.addEventListener('click', function () {
            var oldPw = (document.getElementById('force-pw-old') || {}).value || '';
            var newPw = (document.getElementById('force-pw-new') || {}).value || '';
            var confPw = (document.getElementById('force-pw-confirm') || {}).value || '';
            if (newPw.length < 8) {
              c.showToast('Kata sandi baru minimal 8 karakter.', 'warning');
              return;
            }
            if (newPw !== confPw) {
              c.showToast('Konfirmasi kata sandi baru tidak cocok.', 'warning');
              return;
            }
            c.withSubmitLock('force-pw', subBtn, function () {
              return c.request('changeKetuaPassword', {
                currentPassword: oldPw,
                oldPassword: oldPw,
                newPassword: newPw
              }, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
                if (!res || !res.ok) {
                  c.showToast((res && res.error && res.error.message) || 'Gagal mengganti kata sandi.', 'error', 4200);
                  return;
                }
                var d = res.data || {};
                var newToken = d.sessionToken || d.token || '';
                state.forceChangePw = false;
                l.closeModal('modal-force-change-pw');
                if (newToken && state.session) {
                  state.session.token = newToken;
                  state.session.forceChangePassword = false;
                  c.setSession(SCOPE, state.session);
                  c.showToast('Kata sandi Ketua diperbarui! Mode Recovery selesai.', 'success', 3200);
                  loadScopeData(true, false);
                } else {
                  c.showToast('Kata sandi Ketua diperbarui! Silakan login ulang dengan sandi baru.', 'success', 3600);
                  handleLogout();
                }
              });
            });
          });
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 4. DATA SYNC & SINKRON GLOBAL
   * ------------------------------------------------------------------------ */
  function loadScopeData(forceNetwork, showToastOnDone) {
    var c = Core();
    if (!state.session || state.isSyncing) return Promise.resolve();
    state.isSyncing = true;

    return c.bootScope(SCOPE, { force: !!forceNetwork })
      .then(function (res) {
        if (res && res.ok !== false) {
          applyScopeBootstrap(res);
          syncShellUi();
          renderActiveTab();
          if (showToastOnDone) {
            c.showToast('Sinkronisasi data Pengaturan selesai.', 'success', 2500);
          }
        } else if (res && res.error) {
          if (res.error.code === 'AUTH_EXPIRED' || res.error.code === 'AUTH_INVALID') {
            handleLogout();
          } else if (showToastOnDone) {
            c.showToast(res.error.message || 'Gagal menyinkronkan data.', 'warning');
          }
        }
      })
      .finally(function () {
        state.isSyncing = false;
      });
  }

  function handleSinkronGlobal() {
    var c = Core();
    if (!state.session) {
      c.showToast('Silakan masuk sebagai Ketua terlebih dahulu.', 'warning');
      return;
    }
    if (state.forceChangePw) {
      openForceChangePasswordModal();
      return;
    }

    var reqPromise = typeof c.syncDelta === 'function'
      ? c.syncDelta(SCOPE, { force: true })
      : c.bootScope(SCOPE, { force: true });

    c.showToast('Menyinkronkan delta global SIGMA R-2...', 'info', 1800);
    Promise.resolve(reqPromise)
      .then(function (res) {
        if (res && res.ok !== false && res.data) {
          applyScopeBootstrap(res);
        }
        return loadScopeData(true, true);
      })
      .catch(function () {
        loadScopeData(true, true);
      });
  }

  /* ------------------------------------------------------------------------
   * 5. RENDER ROUTER 4 TAB PENGATURAN
   * ------------------------------------------------------------------------ */
  function renderActiveTab() {
    var main = document.getElementById('app-main');
    if (!main || !state.session) return;

    if (state.activeTab === 'akses') renderTabAkses(main);
    else if (state.activeTab === 'kegiatan') renderTabKegiatan(main);
    else if (state.activeTab === 'identitas') renderTabIdentitas(main);
    else if (state.activeTab === 'log') renderTabLog(main);
  }

  /* ========================================================================
   * TAB 1: AKSES & KEAMANAN (ACTIVATION, CREDENTIALS, RBAC, BACKUP/RESTORE)
   * ======================================================================== */
  function renderActivationWizardCard() {
    var c = Core();
    var existingKetua = getActiveKetuaListFromDataGuru();
    var needNewKetua = existingKetua.length === 0;
    var defaultMulaiKas = getSetting('globalMulaiKas', c.getWibNowParts().ym);

    var ketuaSectionHtml = needNewKetua
      ? (
        '<div class="rounded-2xl bg-white border border-amber-200 p-3.5 flex flex-col gap-2.5">' +
          '<div class="text-xs font-extrabold text-amber-900 uppercase tracking-wide">3. Buat Akun Ketua Aktif Pertama (Anti-Deadlock)</div>' +
          '<p class="text-[11px] text-slate-600">Belum ada akun Ketua aktif di Data Guru. Baris ini akan dibuat otomatis dengan hak akses penuh seluruh modul.</p>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            '<div><label class="form-label" for="act-ketua-nama">Nama Lengkap &amp; Gelar *</label><input id="act-ketua-nama" class="input-field" required value="' + c.escapeHtml(getSetting('ketuaNama', '')) + '" placeholder="Contoh: ADE HIDAYATULLAH, M.Pd"></div>' +
            '<div><label class="form-label" for="act-ketua-jk">Jenis Kelamin *</label><select id="act-ketua-jk" class="select-field"><option value="L">Laki-laki (L)</option><option value="P">Perempuan (P)</option></select></div>' +
            '<div><label class="form-label" for="act-ketua-nip">NIP / NUPTK</label><input id="act-ketua-nip" class="input-field" value="' + c.escapeHtml(getSetting('ketuaNip', '')) + '" placeholder="Opsional"></div>' +
            '<div><label class="form-label" for="act-ketua-sekolah">Asal Sekolah</label><input id="act-ketua-sekolah" class="input-field" placeholder="Nama SMP Rayon 2"></div>' +
            '<div><label class="form-label" for="act-ketua-wa">No. WhatsApp</label><input id="act-ketua-wa" class="input-field" placeholder="08xxxxxxxxxx"></div>' +
            '<div><label class="form-label" for="act-ketua-mulai-kas">Mulai Wajib Kas (YYYY-MM)</label><input id="act-ketua-mulai-kas" type="month" class="input-field" value="' + c.escapeHtml(defaultMulaiKas) + '"></div>' +
          '</div>' +
        '</div>'
      )
      : (
        '<div class="rounded-2xl bg-white border border-emerald-200 p-3.5">' +
          '<div class="text-xs font-extrabold text-emerald-900 uppercase tracking-wide mb-1.5">3. Akun Ketua Aktif Terdeteksi</div>' +
          '<label class="form-label" for="act-ketua-existing">Pilih Akun Ketua Pemilik Sesi Pasca-Aktivasi</label>' +
          '<select id="act-ketua-existing" class="select-field">' +
            existingKetua.map(function (g) {
              var id = getField(g, ['ID_Guru', 'idGuru'], '');
              var nm = getField(g, ['Nama_Gelar', 'namaGelar'], 'Ketua');
              return '<option value="' + c.escapeHtml(id) + '">' + c.escapeHtml(nm) + ' (' + c.escapeHtml(id) + ')</option>';
            }).join('') +
          '</select>' +
        '</div>'
      );

    return (
      '<section class="card-soft rounded-3xl bg-amber-50/80 border-2 border-amber-300 p-4 sm:p-5 shadow-sm">' +
        '<div class="flex items-start justify-between gap-2 flex-wrap mb-3">' +
          '<div>' +
            '<span class="badge badge-amber text-[11px] font-bold">SYSTEM_ACTIVATED = FALSE</span>' +
            '<h2 class="text-base sm:text-lg font-extrabold text-slate-900 mt-1">Aktivasi Sistem SIGMA R-2 (Anti-Deadlock)</h2>' +
            '<p class="text-xs text-slate-700 mt-0.5">Sebelum membuka Portal SIGMA dan 4 modul pengurus di Beranda, lengkapi kata sandi baru Ketua, 4 kredensial modul, dan akun Ketua aktif.</p>' +
          '</div>' +
        '</div>' +
        '<form id="form-activate-system" class="flex flex-col gap-3">' +
          '<div class="rounded-2xl bg-white border border-amber-200 p-3.5 flex flex-col gap-2.5">' +
            '<div class="text-xs font-extrabold text-slate-800 uppercase tracking-wide">1. Kata Sandi Baru Ketua (min. 8 karakter)</div>' +
            '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
              '<div><label class="form-label" for="act-pw-ketua">Kata Sandi Baru Ketua *</label><input id="act-pw-ketua" type="password" class="input-field" minlength="8" required placeholder="Min. 8 karakter unik"></div>' +
              '<div><label class="form-label" for="act-pw-ketua-conf">Ulangi Kata Sandi Ketua *</label><input id="act-pw-ketua-conf" type="password" class="input-field" minlength="8" required placeholder="Ketik ulang sandi"></div>' +
            '</div>' +
          '</div>' +

          '<div class="rounded-2xl bg-white border border-amber-200 p-3.5 flex flex-col gap-2.5">' +
            '<div class="text-xs font-extrabold text-slate-800 uppercase tracking-wide">2. Kode Akses 4 Modul Pengurus (Wajib Diisi Semua)</div>' +
            '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
              '<div><label class="form-label" for="act-cred-sekretaris">Kode Akses Sekretaris *</label><input id="act-cred-sekretaris" type="password" class="input-field" minlength="4" required placeholder="Min. 4 karakter"></div>' +
              '<div><label class="form-label" for="act-cred-bendahara">Kode Akses Bendahara *</label><input id="act-cred-bendahara" type="password" class="input-field" minlength="4" required placeholder="Min. 4 karakter"></div>' +
              '<div><label class="form-label" for="act-cred-pustaka">Kode Akses Ruang Pustaka *</label><input id="act-cred-pustaka" type="password" class="input-field" minlength="4" required placeholder="Min. 4 karakter"></div>' +
              '<div><label class="form-label" for="act-cred-kehadiran">PIN Presensi Kehadiran *</label><input id="act-cred-kehadiran" type="password" class="input-field" minlength="4" required placeholder="Min. 4 karakter/digit"></div>' +
            '</div>' +
          '</div>' +

          ketuaSectionHtml +

          '<div class="flex justify-end">' +
            '<button type="submit" id="btn-activate-system" class="btn-primary px-5 py-2.5 text-sm font-bold">Aktifkan Sistem Sekarang</button>' +
          '</div>' +
        '</form>' +
      '</section>'
    );
  }

  function renderPengurusRbacRows() {
    var c = Core();
    var q = state.pengurusSearch.trim().toLowerCase();
    var pengurus = state.guruList.filter(function (g) {
      var jab = String(getField(g, ['Jabatan', 'jabatan'], 'Anggota')).trim();
      if (jab === 'Anggota') return false;
      if (!q) return true;
      var nm = String(getField(g, ['Nama_Gelar', 'namaGelar'], '')).toLowerCase();
      var sk = String(getField(g, ['Asal_Sekolah', 'asalSekolah'], '')).toLowerCase();
      return nm.indexOf(q) !== -1 || sk.indexOf(q) !== -1 || jab.toLowerCase().indexOf(q) !== -1;
    });

    if (pengurus.length === 0) {
      return Layout().renderEmptyState({
        title: 'Belum Ada Pengurus yang Cocok',
        description: 'Tambahkan guru berjabatan pengurus di menu Administrasi Sekretaris lalu atur modul aksesnya di sini.'
      });
    }

    var activeKetuaCount = getActiveKetuaListFromDataGuru().length;

    return pengurus.map(function (g) {
      var idGuru = getField(g, ['ID_Guru', 'idGuru'], '');
      var nama = getField(g, ['Nama_Gelar', 'namaGelar'], 'Guru');
      var jabatan = getField(g, ['Jabatan', 'jabatan'], 'Pengurus');
      var sekolah = getField(g, ['Asal_Sekolah', 'asalSekolah'], '');
      var status = String(getField(g, ['Status_Aktif', 'statusAktif'], 'AKTIF')).toUpperCase();
      var isAktif = status === 'AKTIF';
      var isKetua = jabatan === 'Ketua';
      var isLastKetua = isKetua && isAktif && activeKetuaCount <= 1;
      var allowed = isKetua ? MODUL_OPTIONS.map(function (m) { return m.key; }) : parseAllowedModules(getField(g, ['Allowed_Modules', 'allowedModules'], '[]'));

      var checkboxesHtml = MODUL_OPTIONS.map(function (m) {
        var checked = allowed.indexOf(m.key) !== -1;
        var disabled = isKetua || !isAktif;
        return (
          '<label class="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-xl border ' +
            (checked ? 'bg-blue-50 border-blue-200 text-blue-900 font-semibold' : 'bg-slate-50 border-slate-200 text-slate-600') +
            (disabled ? ' opacity-70 cursor-not-allowed' : ' cursor-pointer') + '">' +
            '<input type="checkbox" class="rbac-mod-cb rounded" data-guru-id="' + c.escapeHtml(idGuru) + '" value="' + c.escapeHtml(m.key) + '"' +
              (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' +
            '<span>' + c.escapeHtml(m.label) + '</span>' +
          '</label>'
        );
      }).join('');

      return (
        '<div class="rounded-2xl bg-slate-50/80 border border-slate-200/80 p-3.5 flex flex-col gap-2.5" data-rbac-card="' + c.escapeHtml(idGuru) + '">' +
          '<div class="flex items-start justify-between gap-2 flex-wrap">' +
            '<div class="min-w-0">' +
              '<div class="flex items-center gap-1.5 flex-wrap">' +
                '<span class="text-sm font-extrabold text-slate-900 break-words">' + c.escapeHtml(nama) + '</span>' +
                '<span class="badge ' + (isKetua ? 'badge-blue' : 'badge-slate') + ' text-[10px]">' + c.escapeHtml(jabatan) + '</span>' +
                '<span class="badge ' + (isAktif ? 'badge-emerald' : 'badge-rose') + ' text-[10px]">' + c.escapeHtml(status) + '</span>' +
              '</div>' +
              (sekolah ? '<div class="text-xs text-slate-500 mt-0.5">' + c.escapeHtml(sekolah) + '</div>' : '') +
            '</div>' +
            '<div class="flex items-center gap-1.5 shrink-0">' +
              (!isKetua
                ? '<button type="button" class="btn-primary text-xs px-3 py-1.5 btn-save-rbac" data-guru-id="' + c.escapeHtml(idGuru) + '">Simpan Modul</button>'
                : '<span class="text-[11px] font-semibold text-blue-700">Akses Penuh Otomatis</span>') +
              '<button type="button" class="btn-secondary text-xs px-2.5 py-1.5 btn-toggle-status-pengurus" data-guru-id="' + c.escapeHtml(idGuru) + '" data-next-status="' + (isAktif ? 'NONAKTIF' : 'AKTIF') + '"' +
                (isLastKetua ? ' disabled title="Tidak dapat menonaktifkan Ketua aktif terakhir"' : '') + '>' +
                (isAktif ? 'Nonaktifkan' : 'Aktifkan') +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div class="flex flex-wrap gap-1.5">' + checkboxesHtml + '</div>' +
        '</div>'
      );
    }).join('');
  }

  /* Kartu tombol ringkas Tab Akses: hanya ikon + judul + 1 baris status;
   * seluruh form/konten detail disembunyikan di balik modal saat tombol dipilih. */
  function renderAksesActionButton(l, opts) {
    return (
      '<button type="button" id="' + opts.id + '" class="rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 p-3.5 flex items-center gap-3 text-left transition">' +
        '<span class="shrink-0 w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-600">' + l.getIcon(opts.icon, 18) + '</span>' +
        '<span class="min-w-0 flex-1">' +
          '<span class="block text-xs sm:text-sm font-extrabold text-slate-900">' + opts.title + '</span>' +
          '<span class="block text-[11px] text-slate-500 mt-0.5 truncate">' + opts.subtitle + '</span>' +
        '</span>' +
        '<span class="shrink-0 text-slate-400 text-lg leading-none">&rsaquo;</span>' +
      '</button>'
    );
  }

  function renderTabAkses(main) {
    var c = Core();
    var l = Layout();

    var pengurusCount = state.guruList.filter(function (g) {
      return String(getField(g, ['Jabatan', 'jabatan'], '')).toUpperCase() !== 'ANGGOTA' &&
        String(getField(g, ['Status_Aktif', 'statusAktif'], 'AKTIF')).toUpperCase() === 'AKTIF';
    }).length;

    main.innerHTML =
      '<div class="flex flex-col gap-4">' +
        '<div class="flex items-center justify-between gap-2 flex-wrap">' +
          '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Akses &amp; Keamanan Sistem</h1>' +
          '<div class="flex items-center gap-2">' +
            '<span class="badge ' + (state.systemActivated ? 'badge-emerald' : 'badge-amber') + ' text-xs font-bold">' +
              (state.systemActivated ? 'Sistem Aktif' : 'Belum Aktif') +
            '</span>' +
            '<button type="button" id="btn-top-logout" class="btn-secondary text-xs px-3 py-1.5 lg:hidden inline-flex items-center gap-1">' +
              l.getIcon('logout', 14) + '<span>Keluar</span>' +
            '</button>' +
          '</div>' +
        '</div>' +

        (!state.systemActivated ? renderActivationWizardCard() : '') +

        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<h2 class="text-sm sm:text-base font-extrabold text-slate-900 mb-3">Kredensial &amp; Kebijakan Akses</h2>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            renderAksesActionButton(l, { id: 'btn-open-pw-ketua', icon: 'lock', title: 'Ganti Kata Sandi Ketua', subtitle: 'Perbarui sandi login akun Ketua' }) +
            renderAksesActionButton(l, { id: 'btn-open-credentials', icon: 'idCard', title: 'Kredensial 4 Modul Pengurus', subtitle: 'Sekretaris, Bendahara, Pustaka, Presensi' }) +
            renderAksesActionButton(l, { id: 'btn-open-whitelist', icon: 'users', title: 'Whitelist Hak Akses Pengurus', subtitle: pengurusCount + ' pengurus aktif terdaftar' }) +
            renderAksesActionButton(l, { id: 'btn-open-portal-policy', icon: 'settings', title: 'Syarat Akses Portal &amp; Preferensi', subtitle: 'Masa tenggang, toleransi kas, suara' }) +
          '</div>' +
        '</section>' +

        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<h2 class="text-sm sm:text-base font-extrabold text-slate-900 mb-3">Keamanan Darurat</h2>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            renderAksesActionButton(l, { id: 'btn-open-rate-limit', icon: 'shield', title: 'Buka Kunci Rate-Limit', subtitle: 'Buka blokir login 15 menit per-guru' }) +
            renderAksesActionButton(l, { id: 'btn-open-force-logout', icon: 'logout', title: 'Logout Semua Perangkat', subtitle: 'Cabut seluruh sesi pengurus & Portal' }) +
          '</div>' +
        '</section>' +

        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<h2 class="text-sm sm:text-base font-extrabold text-slate-900 mb-3">Backup, Restore &amp; Reset Data</h2>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">' +
            renderAksesActionButton(l, { id: 'btn-open-backup', icon: 'download', title: 'Backup &amp; Ekspor Log', subtitle: 'Snapshot .json & arsip log terpisah' }) +
            renderAksesActionButton(l, { id: 'btn-open-restore', icon: 'upload', title: 'Restore Snapshot', subtitle: 'Pulihkan dari file backup (maks. 4 MB)' }) +
            renderAksesActionButton(l, { id: 'btn-open-reset', icon: 'history', title: 'Safe Scoped Reset', subtitle: 'Kosongkan data operasional periode baru' }) +
          '</div>' +
        '</section>' +
      '</div>';

    bindTabAksesEvents();
  }

  function openGantiPasswordKetuaModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-pw-ketua',
      title: 'Ganti Kata Sandi Ketua',
      subtitle: 'Minimal 8 karakter. Mengganti sandi otomatis memperbarui versi token sesi Ketua.',
      size: 'md',
      bodyHtml:
        '<form id="form-change-ketua-pw" class="flex flex-col gap-2.5">' +
          '<div><label class="form-label" for="pw-ketua-old">Kata Sandi Lama</label><input id="pw-ketua-old" type="password" class="input-field" required autocomplete="current-password"></div>' +
          '<div><label class="form-label" for="pw-ketua-new">Kata Sandi Baru (min. 8 karakter)</label><input id="pw-ketua-new" type="password" class="input-field" minlength="8" required autocomplete="new-password"></div>' +
          '<div><label class="form-label" for="pw-ketua-conf">Konfirmasi Sandi Baru</label><input id="pw-ketua-conf" type="password" class="input-field" minlength="8" required autocomplete="new-password"></div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-pw-ketua">Batal</button>' +
        '<button type="submit" form="form-change-ketua-pw" id="btn-save-ketua-pw" class="btn-primary">Perbarui Sandi Ketua</button>',
      onMount: function () {
        var pwForm = document.getElementById('form-change-ketua-pw');
        if (!pwForm) return;
        pwForm.addEventListener('submit', function (evt) {
          evt.preventDefault();
          var oldPw = (document.getElementById('pw-ketua-old') || {}).value || '';
          var newPw = (document.getElementById('pw-ketua-new') || {}).value || '';
          var confPw = (document.getElementById('pw-ketua-conf') || {}).value || '';
          if (newPw.length < 8) { c.showToast('Kata sandi baru minimal 8 karakter.', 'warning'); return; }
          if (newPw !== confPw) { c.showToast('Konfirmasi sandi baru tidak cocok.', 'warning'); return; }
          var btn = document.getElementById('btn-save-ketua-pw');
          c.withSubmitLock('change-ketua-pw', btn, function () {
            return c.request('changeKetuaPassword', {
              currentPassword: oldPw,
              oldPassword: oldPw,
              newPassword: newPw
            }, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
              if (!res || !res.ok) {
                c.showToast((res && res.error && res.error.message) || 'Gagal mengganti kata sandi Ketua.', 'error', 4200);
                return;
              }
              var d = res.data || {};
              pwForm.reset();
              l.closeModal('modal-pw-ketua');
              if (d.sessionToken || d.token) {
                state.session.token = d.sessionToken || d.token;
                c.setSession(SCOPE, state.session);
                c.showToast('Kata sandi Ketua berhasil diperbarui.', 'success', 3000);
              } else {
                c.showToast('Kata sandi Ketua diperbarui. Silakan masuk ulang.', 'success', 3500);
                handleLogout();
              }
            });
          });
        });
      }
    });
  }

  function openKredensialModulModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-credentials',
      title: 'Kredensial 4 Modul Pengurus',
      subtitle: 'Isi hanya modul yang ingin diganti kode aksesnya; biarkan kosong jika tetap memakai kode lama.',
      size: 'md',
      bodyHtml:
        '<form id="form-save-credentials" class="flex flex-col gap-2.5">' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            '<div><label class="form-label" for="cred-sekretaris">Kode Sekretaris</label><input id="cred-sekretaris" type="password" class="input-field" placeholder="Kosongkan jika tetap"></div>' +
            '<div><label class="form-label" for="cred-bendahara">Kode Bendahara</label><input id="cred-bendahara" type="password" class="input-field" placeholder="Kosongkan jika tetap"></div>' +
            '<div><label class="form-label" for="cred-pustaka">Kode Pustaka</label><input id="cred-pustaka" type="password" class="input-field" placeholder="Kosongkan jika tetap"></div>' +
            '<div><label class="form-label" for="cred-kehadiran">PIN Presensi</label><input id="cred-kehadiran" type="password" class="input-field" placeholder="Kosongkan jika tetap"></div>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-credentials">Batal</button>' +
        '<button type="submit" form="form-save-credentials" id="btn-save-credentials" class="btn-primary">Simpan Kredensial Modul</button>',
      onMount: function () {
        var credForm = document.getElementById('form-save-credentials');
        if (!credForm) return;
        credForm.addEventListener('submit', function (evt) {
          evt.preventDefault();
          var creds = {};
          var map = [
            ['sekretaris', 'cred-sekretaris'],
            ['bendahara', 'cred-bendahara'],
            ['pustaka', 'cred-pustaka'],
            ['kehadiran', 'cred-kehadiran']
          ];
          for (var i = 0; i < map.length; i++) {
            var val = ((document.getElementById(map[i][1]) || {}).value || '').trim();
            if (val) creds[map[i][0]] = val;
          }
          if (Object.keys(creds).length === 0) {
            c.showToast('Isi minimal satu kode akses modul yang ingin diubah.', 'warning');
            return;
          }
          var btn = document.getElementById('btn-save-credentials');
          c.withSubmitLock('save-creds', btn, function () {
            return c.request('saveCredentials', { credentials: creds }, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
              if (!res || !res.ok) {
                c.showToast((res && res.error && res.error.message) || 'Gagal menyimpan kredensial modul.', 'error', 4000);
                return;
              }
              credForm.reset();
              l.closeModal('modal-credentials');
              c.showToast('Kredensial modul pengurus berhasil diperbarui.', 'success', 3000);
            });
          });
        });
      }
    });
  }

  function openWhitelistModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-whitelist',
      title: 'Whitelist Hak Akses Pengurus',
      subtitle: 'Hanya guru berjabatan pengurus aktif yang diizinkan mengakses modul. Anggota diblokir otomatis.',
      size: 'lg',
      bodyHtml:
        '<div class="flex flex-col gap-3">' +
          '<a href="./sekretaris.html" class="btn-secondary text-xs px-3 py-1.5 inline-flex items-center gap-1.5 self-start">' +
            l.getIcon('users', 14) + '<span>Kelola Data Guru di Administrasi Sekretaris</span>' +
          '</a>' +
          '<input id="rbac-search-input" type="search" class="input-field" value="' + c.escapeHtml(state.pengurusSearch) + '" placeholder="Cari nama pengurus, jabatan, atau sekolah...">' +
          '<div id="rbac-list-wrap" class="flex flex-col gap-2.5 max-h-[55vh] overflow-y-auto">' + renderPengurusRbacRows() + '</div>' +
        '</div>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-whitelist">Tutup</button>',
      onMount: function () {
        var rbacSearch = document.getElementById('rbac-search-input');
        if (rbacSearch) {
          rbacSearch.addEventListener('input', function () {
            state.pengurusSearch = this.value;
            var wrap = document.getElementById('rbac-list-wrap');
            if (wrap) {
              wrap.innerHTML = renderPengurusRbacRows();
              bindRbacCardActions();
            }
          });
        }
        bindRbacCardActions();
      }
    });
  }

  function openPortalPolicyModal() {
    var c = Core();
    var l = Layout();
    var masaTenggang = c.parseSheetNumber(getSetting('masaTenggangTanggal', 10), 10);
    var toleransiBulan = c.parseSheetNumber(getSetting('toleransiBulan', 0), 0);
    var allowBelumWajib = c.toBool(getSetting('allowPortalForBelumWajib', true));
    var soundMuted = c.isSoundMuted();

    l.openModal({
      id: 'modal-portal-policy',
      title: 'Syarat Akses Portal & Preferensi',
      subtitle: 'Mengatur kelayakan kode 4 digit Portal SIGMA berdasarkan pelunasan iuran kas.',
      size: 'md',
      bodyHtml:
        '<form id="form-portal-policy" class="flex flex-col gap-3">' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            '<div><label class="form-label" for="set-masa-tenggang">Masa Tenggang Tanggal (0\u201328)</label><input id="set-masa-tenggang" type="number" min="0" max="28" class="input-field" value="' + masaTenggang + '"></div>' +
            '<div><label class="form-label" for="set-toleransi-bulan">Toleransi Tunggakan Bulan</label><select id="set-toleransi-bulan" class="select-field"><option value="0"' + (toleransiBulan === 0 ? ' selected' : '') + '>0 Bulan (Harus Lunas)</option><option value="1"' + (toleransiBulan === 1 ? ' selected' : '') + '>1 Bulan Toleransi</option></select></div>' +
          '</div>' +
          '<label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">' +
            '<input id="set-allow-belum-wajib" type="checkbox" class="rounded"' + (allowBelumWajib ? ' checked' : '') + '>' +
            '<span>Izinkan akses Portal bagi guru berstatus Belum Wajib Kas</span>' +
          '</label>' +
          '<label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-2 border-t border-slate-100">' +
            '<input id="toggle-sound-muted" type="checkbox" class="rounded"' + (soundMuted ? ' checked' : '') + '>' +
            '<span>Bisukan Efek Suara Aplikasi (Mute)</span>' +
          '</label>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-portal-policy">Batal</button>' +
        '<button type="submit" form="form-portal-policy" id="btn-save-portal-policy" class="btn-primary">Simpan Aturan</button>',
      onMount: function () {
        var soundToggle = document.getElementById('toggle-sound-muted');
        if (soundToggle) {
          soundToggle.addEventListener('change', function () {
            c.setSoundMuted(this.checked);
            c.showToast(this.checked ? 'Efek suara dimatikan.' : 'Efek suara diaktifkan.', 'info', 2000);
          });
        }
        var policyForm = document.getElementById('form-portal-policy');
        if (policyForm) {
          policyForm.addEventListener('submit', function (evt) {
            evt.preventDefault();
            var mt = c.clamp(c.parseSheetNumber((document.getElementById('set-masa-tenggang') || {}).value, 10), 0, 28);
            var tb = c.clamp(c.parseSheetNumber((document.getElementById('set-toleransi-bulan') || {}).value, 0), 0, 1);
            var abw = !!(document.getElementById('set-allow-belum-wajib') || {}).checked;
            var btn = document.getElementById('btn-save-portal-policy');
            savePengaturanEntries([
              { key: 'masaTenggangTanggal', value: String(mt), tipe: 'number' },
              { key: 'toleransiBulan', value: String(tb), tipe: 'number' },
              { key: 'allowPortalForBelumWajib', value: abw ? 'TRUE' : 'FALSE', tipe: 'boolean' }
            ], btn, 'Aturan syarat kode Portal berhasil disimpan.');
          });
        }
      }
    });
  }

  function openRateLimitModal() {
    var c = Core();
    var l = Layout();
    var guruAktifOptions = state.guruList.filter(function (g) {
      return String(getField(g, ['Status_Aktif', 'statusAktif'], 'AKTIF')).toUpperCase() === 'AKTIF';
    }).map(function (g) {
      var id = getField(g, ['ID_Guru', 'idGuru'], '');
      var nm = getField(g, ['Nama_Gelar', 'namaGelar'], 'Guru');
      return '<option value="' + c.escapeHtml(id) + '">' + c.escapeHtml(nm) + '</option>';
    }).join('');

    l.openModal({
      id: 'modal-rate-limit',
      title: 'Buka Kunci Rate-Limit',
      subtitle: 'Buka blokir login 15 menit bagi guru yang salah memasukkan PIN Portal.',
      size: 'md',
      bodyHtml:
        '<div class="flex gap-2 flex-wrap sm:flex-nowrap">' +
          '<select id="rl-guru-select" class="select-field flex-1"><option value="">-- Pilih Guru Aktif --</option>' + guruAktifOptions + '</select>' +
        '</div>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-rate-limit">Tutup</button>' +
        '<button type="button" id="btn-reset-rate-limit" class="btn-primary">Buka Kunci</button>',
      onMount: function () {
        var rlBtn = document.getElementById('btn-reset-rate-limit');
        if (rlBtn) {
          rlBtn.addEventListener('click', function () {
            var idGuru = (document.getElementById('rl-guru-select') || {}).value || '';
            if (!idGuru) { c.showToast('Pilih guru yang ingin dibuka kunci rate-limit-nya.', 'warning'); return; }
            c.withSubmitLock('reset-rl', rlBtn, function () {
              return c.request('resetPortalRateLimit', { idGuru: idGuru }, { scope: SCOPE, timeoutMs: 30000, noRetry: true }).then(function (res) {
                if (!res || !res.ok) {
                  c.showToast((res && res.error && res.error.message) || 'Gagal membuka kunci rate-limit.', 'error');
                  return;
                }
                c.showToast('Rate-limit login Portal guru berhasil dibuka.', 'success', 3000);
                l.closeModal('modal-rate-limit');
              });
            });
          });
        }
      }
    });
  }

  function openBackupModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-backup',
      title: 'Backup & Ekspor Log',
      subtitle: 'Snapshot standar (skema v1.0.0) mencakup 11 tab operasional tanpa Log Arsip & tanpa kunci rahasia PropertiesService.',
      size: 'md',
      bodyHtml:
        '<div class="flex flex-col gap-2">' +
          '<button type="button" id="btn-backup-snapshot" class="btn-primary text-xs py-2.5 w-full">Backup Snapshot 1-Klik (.json)</button>' +
          '<button type="button" id="btn-export-log-arsip" class="btn-secondary text-xs py-2.5 w-full">Ekspor Log Arsip (.json)</button>' +
        '</div>',
      onMount: function () {
        var bkpBtn = document.getElementById('btn-backup-snapshot');
        if (bkpBtn) {
          bkpBtn.addEventListener('click', function () {
            c.withSubmitLock('backup-snap', bkpBtn, function () {
              return c.request('backupSnapshot', {}, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
                if (!res || !res.ok || !res.data) {
                  c.showToast((res && res.error && res.error.message) || 'Gagal membuat backup snapshot.', 'error', 4200);
                  return;
                }
                var snap = res.data.snapshot || res.data;
                var stamp = c.getWibNowParts().dateStr;
                var fname = c.sanitizeFileName('SIGMA_R2_BACKUP_' + stamp) + '.json';
                buildDownloadModal('Backup Snapshot Siap', 'Skema v1.0.0 \u2014 11 Tab Operasional', fname, snap);
              });
            });
          });
        }
        var logArsipBtn = document.getElementById('btn-export-log-arsip');
        if (logArsipBtn) {
          logArsipBtn.addEventListener('click', function () {
            c.withSubmitLock('export-log-arsip', logArsipBtn, function () {
              return c.request('exportLogArsip', {}, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
                if (!res || !res.ok || !res.data) {
                  c.showToast((res && res.error && res.error.message) || 'Gagal mengekspor log arsip.', 'error', 4200);
                  return;
                }
                var stamp = c.getWibNowParts().dateStr;
                var fname = c.sanitizeFileName('SIGMA_R2_LOG_ARSIP_' + stamp) + '.json';
                buildDownloadModal('Ekspor Log Arsip Siap', 'Tab Log_Aktivitas_Arsip (Terpisah dari Snapshot)', fname, res.data);
              });
            });
          });
        }
      }
    });
  }

  function openRestoreUploadModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-restore-upload',
      title: 'Restore Snapshot Aman',
      subtitle: 'Maks. 4 MB. Divalidasi penuh di memori sebelum ditulis ulang ke sistem.',
      size: 'md',
      bodyHtml:
        '<div class="flex flex-col gap-2">' +
          '<input id="input-restore-file" type="file" accept=".json,application/json" class="text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-blue-700 hover:file:bg-blue-50">' +
          '<button type="button" id="btn-open-restore-modal" class="btn-secondary text-xs py-2.5 w-full" disabled>Lanjutkan Restore Snapshot</button>' +
        '</div>',
      onMount: function () {
        var restoreInput = document.getElementById('input-restore-file');
        var restoreOpenBtn = document.getElementById('btn-open-restore-modal');
        if (restoreInput && restoreOpenBtn) {
          restoreInput.addEventListener('change', function () {
            state.restoreFileSnapshot = null;
            state.restoreFileName = '';
            restoreOpenBtn.disabled = true;

            var file = this.files && this.files[0];
            if (!file) return;
            if (file.size > MAX_RESTORE_BYTES) {
              c.showToast('Ukuran file backup melebihi batas aman 4 MB.', 'error', 4200);
              this.value = '';
              return;
            }
            var reader = new FileReader();
            reader.onload = function () {
              var parsed = c.safeJsonParse(String(reader.result || ''), null);
              if (!parsed || parsed.backupSchemaVersion !== '1.0.0' || !parsed.tabs || typeof parsed.tabs !== 'object') {
                c.showToast('Format JSON tidak valid atau backupSchemaVersion bukan 1.0.0.', 'error', 4500);
                restoreInput.value = '';
                return;
              }
              state.restoreFileSnapshot = parsed;
              state.restoreFileName = file.name;
              restoreOpenBtn.disabled = false;
              c.showToast('File backup valid (v1.0.0). Siap direstore.', 'success', 2600);
            };
            reader.onerror = function () {
              c.showToast('Gagal membaca file backup dari perangkat.', 'error');
            };
            reader.readAsText(file);
          });

          restoreOpenBtn.addEventListener('click', function () {
            l.closeModal('modal-restore-upload');
            openRestoreConfirmModal();
          });
        }
      }
    });
  }

  function bindTabAksesEvents() {
    var c = Core();
    var l = Layout();

    var topOut = document.getElementById('btn-top-logout');
    if (topOut) topOut.addEventListener('click', handleLogout);

    // Aktivasi Sistem Anti-Deadlock (tetap inline, hanya tampil saat belum aktif)
    var actForm = document.getElementById('form-activate-system');
    if (actForm) {
      actForm.addEventListener('submit', function (evt) {
        evt.preventDefault();
        var pw1 = (document.getElementById('act-pw-ketua') || {}).value || '';
        var pw2 = (document.getElementById('act-pw-ketua-conf') || {}).value || '';
        var credSek = (document.getElementById('act-cred-sekretaris') || {}).value || '';
        var credBen = (document.getElementById('act-cred-bendahara') || {}).value || '';
        var credPus = (document.getElementById('act-cred-pustaka') || {}).value || '';
        var credKeh = (document.getElementById('act-cred-kehadiran') || {}).value || '';

        if (pw1.length < 8) { c.showToast('Kata sandi baru Ketua minimal 8 karakter.', 'warning'); return; }
        if (pw1 !== pw2) { c.showToast('Konfirmasi kata sandi Ketua tidak cocok.', 'warning'); return; }
        if (!credSek || !credBen || !credPus || !credKeh) {
          c.showToast('Seluruh 4 kredensial modul pengurus wajib diisi.', 'warning');
          return;
        }

        var payload = {
          newKetuaPassword: pw1,
          ketuaPassword: pw1,
          credentials: {
            sekretaris: credSek,
            bendahara: credBen,
            pustaka: credPus,
            kehadiran: credKeh
          }
        };

        var existSel = document.getElementById('act-ketua-existing');
        if (existSel) {
          payload.ketuaGuruId = existSel.value;
          payload.idGuruKetua = existSel.value;
        } else {
          var kNama = ((document.getElementById('act-ketua-nama') || {}).value || '').trim();
          if (!kNama) { c.showToast('Nama Lengkap & Gelar Ketua wajib diisi.', 'warning'); return; }
          payload.ketuaGuru = {
            namaGelar: kNama,
            jenisKelamin: (document.getElementById('act-ketua-jk') || {}).value || 'L',
            nipNuptk: ((document.getElementById('act-ketua-nip') || {}).value || '').trim(),
            asalSekolah: ((document.getElementById('act-ketua-sekolah') || {}).value || '').trim(),
            noWa: ((document.getElementById('act-ketua-wa') || {}).value || '').trim(),
            mulaiKas: ((document.getElementById('act-ketua-mulai-kas') || {}).value || '').trim()
          };
        }

        var btn = document.getElementById('btn-activate-system');
        c.withSubmitLock('activate-system', btn, function () {
          return c.request('activateSystem', payload, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
            if (!res || !res.ok || !res.data) {
              c.showToast((res && res.error && res.error.message) || 'Gagal mengaktifkan sistem.', 'error', 4500);
              return;
            }
            var d = res.data;
            state.systemActivated = true;
            var newToken = d.sessionToken || d.token || '';
            if (newToken) {
              var newSess = {
                token: newToken,
                uid: d.uid || (d.user && d.user.idGuru) || (state.session && state.session.uid) || '',
                scope: SCOPE,
                user: d.user || (state.session && state.session.user) || { namaGelar: 'Ketua SIGMA R-2', jabatan: 'Ketua' },
                exp: d.exp || 0,
                forceChangePassword: false
              };
              c.setSession(SCOPE, newSess);
              state.session = newSess;
            }
            c.showToast('Sistem SIGMA R-2 berhasil diaktifkan! Seluruh modul kini terbuka.', 'success', 4000);
            loadScopeData(true, false);
          });
        });
      });
    }

    // Tombol-tombol Tab Akses: setiap tombol membuka modalnya masing-masing
    var btnPwKetua = document.getElementById('btn-open-pw-ketua');
    if (btnPwKetua) btnPwKetua.addEventListener('click', openGantiPasswordKetuaModal);

    var btnCreds = document.getElementById('btn-open-credentials');
    if (btnCreds) btnCreds.addEventListener('click', openKredensialModulModal);

    var btnWhitelist = document.getElementById('btn-open-whitelist');
    if (btnWhitelist) btnWhitelist.addEventListener('click', openWhitelistModal);

    var btnPortalPolicy = document.getElementById('btn-open-portal-policy');
    if (btnPortalPolicy) btnPortalPolicy.addEventListener('click', openPortalPolicyModal);

    var btnRateLimit = document.getElementById('btn-open-rate-limit');
    if (btnRateLimit) btnRateLimit.addEventListener('click', openRateLimitModal);

    // Logout Semua Perangkat (Darurat) \u2014 langsung memicu konfirmasi, tanpa modal antara
    var btnForceLogout = document.getElementById('btn-open-force-logout');
    if (btnForceLogout) {
      btnForceLogout.addEventListener('click', function () {
        l.confirmModal({
          title: 'Logout Semua Perangkat (Darurat)',
          message: 'Tindakan ini menaikkan GLOBAL_TOKEN_VERSION sehingga seluruh sesi pengurus dan Portal SIGMA di semua HP/Laptop akan langsung keluar. Lanjutkan?',
          danger: true,
          confirmText: 'Ya, Cabut Semua Sesi',
          cancelText: 'Batal'
        }).then(function (ok) {
          if (!ok) return;
          c.withSubmitLock('force-logout-all', btnForceLogout, function () {
            return c.request('forceLogoutAll', { confirm: true }, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
              if (!res || !res.ok) {
                c.showToast((res && res.error && res.error.message) || 'Gagal mencabut sesi global.', 'error');
                return;
              }
              c.showToast('Seluruh sesi global telah dicabut. Silakan masuk ulang.', 'success', 3500);
              handleLogout();
            });
          });
        });
      });
    }

    var btnBackup = document.getElementById('btn-open-backup');
    if (btnBackup) btnBackup.addEventListener('click', openBackupModal);

    var btnRestore = document.getElementById('btn-open-restore');
    if (btnRestore) btnRestore.addEventListener('click', openRestoreUploadModal);

    var btnReset = document.getElementById('btn-open-reset');
    if (btnReset) btnReset.addEventListener('click', openScopedResetModal);
  }

  function bindRbacCardActions() {
    var c = Core();
    var saveBtns = document.querySelectorAll('.btn-save-rbac');
    for (var i = 0; i < saveBtns.length; i++) {
      saveBtns[i].addEventListener('click', function () {
        var btn = this;
        var idGuru = btn.getAttribute('data-guru-id');
        var cbs = document.querySelectorAll('.rbac-mod-cb[data-guru-id="' + idGuru + '"]');
        var selected = [];
        for (var k = 0; k < cbs.length; k++) {
          if (cbs[k].checked) selected.push(cbs[k].value);
        }
        c.withSubmitLock('rbac-' + idGuru, btn, function () {
          return c.request('saveGuru', {
            idGuru: idGuru,
            allowedModules: selected
          }, { scope: SCOPE, timeoutMs: 45000, noRetry: true }).then(function (res) {
            if (!res || !res.ok) {
              c.showToast((res && res.error && res.error.message) || 'Gagal menyimpan hak akses pengurus.', 'error', 4000);
              return;
            }
            c.showToast('Whitelist modul pengurus berhasil diperbarui.', 'success', 2600);
            loadScopeData(true, false);
          });
        });
      });
    }

    var toggleBtns = document.querySelectorAll('.btn-toggle-status-pengurus');
    for (var j = 0; j < toggleBtns.length; j++) {
      toggleBtns[j].addEventListener('click', function () {
        var btn = this;
        var idGuru = btn.getAttribute('data-guru-id');
        var nextStatus = btn.getAttribute('data-next-status');
        Layout().confirmModal({
          title: nextStatus === 'NONAKTIF' ? 'Nonaktifkan Pengurus?' : 'Aktifkan Kembali Pengurus?',
          message: nextStatus === 'NONAKTIF'
            ? 'Menonaktifkan pengurus akan mencabut sesi aktifnya seketika tanpa menghapus data historis.'
            : 'Pengurus akan dapat mengakses modul sesuai whitelist setelah diaktifkan.',
          danger: nextStatus === 'NONAKTIF',
          confirmText: nextStatus === 'NONAKTIF' ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan'
        }).then(function (ok) {
          if (!ok) return;
          c.withSubmitLock('st-' + idGuru, btn, function () {
            return c.request('saveGuru', {
              idGuru: idGuru,
              statusAktif: nextStatus
            }, { scope: SCOPE, timeoutMs: 45000, noRetry: true }).then(function (res) {
              if (!res || !res.ok) {
                c.showToast((res && res.error && res.error.message) || 'Gagal mengubah status pengurus.', 'error', 4000);
                return;
              }
              c.showToast('Status pengurus berhasil diperbarui.', 'success', 2600);
              loadScopeData(true, false);
            });
          });
        });
      });
    }
  }

  function openRestoreConfirmModal() {
    var c = Core();
    var l = Layout();
    if (!state.restoreFileSnapshot) return;

    l.openModal({
      id: 'modal-restore-snap',
      title: 'Konfirmasi Restore Snapshot',
      subtitle: 'Berkas: ' + state.restoreFileName,
      size: 'sm',
      bodyHtml:
        '<div class="flex flex-col gap-3">' +
          '<div class="system-banner system-banner-amber text-xs">' +
            'Server akan menyimpan cadangan otomatis ke folder <strong>Backup_Private</strong> sebelum menimpa 11 tab operasional dan menaikkan versi token global.' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="restore-confirm-text">Ketik persis: <strong>RESTORE SIGMA</strong></label>' +
            '<input id="restore-confirm-text" class="input-field" placeholder="RESTORE SIGMA" autocomplete="off">' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="restore-confirm-pw">Re-Autentikasi Kata Sandi Ketua</label>' +
            '<input id="restore-confirm-pw" type="password" class="input-field" placeholder="Masukkan kata sandi Ketua">' +
          '</div>' +
        '</div>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-restore-snap">Batal</button>' +
        '<button type="button" id="btn-exec-restore" class="btn-danger">Restore Sekarang</button>',
      onMount: function () {
        var btn = document.getElementById('btn-exec-restore');
        if (!btn) return;
        btn.addEventListener('click', function () {
          var txt = ((document.getElementById('restore-confirm-text') || {}).value || '').trim();
          var pw = (document.getElementById('restore-confirm-pw') || {}).value || '';
          if (txt !== 'RESTORE SIGMA') { c.showToast('Ketik tepat "RESTORE SIGMA" untuk melanjutkan.', 'warning'); return; }
          if (!pw) { c.showToast('Masukkan kata sandi Ketua untuk otorisasi restore.', 'warning'); return; }

          c.withSubmitLock('exec-restore', btn, function () {
            return c.request('restoreSnapshot', {
              confirmText: txt,
              password: pw,
              snapshot: state.restoreFileSnapshot
            }, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
              var backupId = (res && res.data && res.data.preRestoreBackupFileId) || (res && res.error && res.error.details && res.error.details.preRestoreBackupFileId) || '';
              if (!res || !res.ok) {
                var msg = (res && res.error && res.error.message) || 'Restore gagal diproses.';
                if (backupId) msg += ' (ID Cadangan Pra-Restore: ' + backupId + ')';
                c.showToast(msg, 'error', 6000);
                return;
              }
              l.closeModal('modal-restore-snap');
              state.restoreFileSnapshot = null;
              c.showToast('Restore sukses! Cadangan Pra-Restore ID: ' + (backupId || '-') + '. Silakan login ulang.', 'success', 5500);
              handleLogout();
            });
          });
        });
      }
    });
  }

  function openScopedResetModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-scoped-reset',
      title: 'Safe Scoped Reset Data Operasional',
      subtitle: 'Bersihkan transaksi/presensi/arsip untuk periode baru',
      size: 'sm',
      bodyHtml:
        '<div class="flex flex-col gap-3">' +
          '<div class="system-banner system-banner-rose text-xs">' +
            'Disarankan mengunduh <strong>Backup Snapshot</strong> terlebih dahulu. Aksi ini tidak menghapus akun Ketua aktif.' +
          '</div>' +
          '<label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">' +
            '<input id="reset-keep-guru" type="checkbox" class="rounded" checked>' +
            '<span>Pertahankan seluruh Data Guru (disarankan)</span>' +
          '</label>' +
          '<label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">' +
            '<input id="reset-trash-files" type="checkbox" class="rounded">' +
            '<span>Pindahkan file operasional Drive ke Sampah (default: nonaktif)</span>' +
          '</label>' +
          '<div>' +
            '<label class="form-label" for="reset-confirm-text">Ketik persis: <strong>RESET SIGMA</strong></label>' +
            '<input id="reset-confirm-text" class="input-field" placeholder="RESET SIGMA" autocomplete="off">' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="reset-confirm-pw">Re-Autentikasi Kata Sandi Ketua</label>' +
            '<input id="reset-confirm-pw" type="password" class="input-field" placeholder="Masukkan kata sandi Ketua">' +
          '</div>' +
        '</div>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-scoped-reset">Batal</button>' +
        '<button type="button" id="btn-exec-reset" class="btn-danger">Jalankan Reset</button>',
      onMount: function () {
        var btn = document.getElementById('btn-exec-reset');
        if (!btn) return;
        btn.addEventListener('click', function () {
          var txt = ((document.getElementById('reset-confirm-text') || {}).value || '').trim();
          var pw = (document.getElementById('reset-confirm-pw') || {}).value || '';
          var keepGuru = !!(document.getElementById('reset-keep-guru') || {}).checked;
          var trashFiles = !!(document.getElementById('reset-trash-files') || {}).checked;
          if (txt !== 'RESET SIGMA') { c.showToast('Ketik tepat "RESET SIGMA" untuk melanjutkan.', 'warning'); return; }
          if (!pw) { c.showToast('Masukkan kata sandi Ketua.', 'warning'); return; }

          c.withSubmitLock('exec-reset', btn, function () {
            return c.request('safeScopedReset', {
              confirmText: txt,
              password: pw,
              keepDataGuru: keepGuru,
              trashOperationalFiles: trashFiles
            }, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
              if (!res || !res.ok) {
                c.showToast((res && res.error && res.error.message) || 'Safe Scoped Reset gagal.', 'error', 4500);
                return;
              }
              l.closeModal('modal-scoped-reset');
              c.showToast('Safe Scoped Reset berhasil. Seluruh sesi dicabut — silakan masuk ulang.', 'success', 4500);
              handleLogout();
            });
          });
        });
      }
    });
  }

  /* ========================================================================
   * TAB 2: KEGIATAN & LOKASI GPS (CRUD SOFT-DELETE + UJI LOKASI HAVERSINE)
   * ======================================================================== */
  function renderTabKegiatan(main) {
    var c = Core();
    var l = Layout();
    var maxAcc = c.parseSheetNumber(getSetting('maxGpsAccuracyMeter', 150), 150);

    var filtered = state.kegiatanList.filter(function (k) {
      if (state.kegiatanStatusFilter === 'ALL') return true;
      return String(getField(k, ['Status_Kegiatan', 'statusKegiatan'], 'AKTIF')).toUpperCase() === state.kegiatanStatusFilter;
    }).slice().sort(function (a, b) {
      var ca = c.toBool(getField(a, ['Is_Current', 'isCurrent'], false)) ? 1 : 0;
      var cb = c.toBool(getField(b, ['Is_Current', 'isCurrent'], false)) ? 1 : 0;
      if (ca !== cb) return cb - ca;
      return String(getField(b, ['Mulai_WIB', 'mulaiWIB'], '')).localeCompare(String(getField(a, ['Mulai_WIB', 'mulaiWIB'], '')));
    });

    var activeChoices = state.kegiatanList.filter(function (k) {
      return String(getField(k, ['Status_Kegiatan', 'statusKegiatan'], 'AKTIF')).toUpperCase() !== 'ARSIP';
    });
    if (!state.gpsTestSelectedKegiatanId && activeChoices.length > 0) {
      var cur = activeChoices.find(function (k) { return c.toBool(getField(k, ['Is_Current', 'isCurrent'], false)); });
      state.gpsTestSelectedKegiatanId = getField(cur || activeChoices[0], ['ID_Kegiatan', 'idKegiatan'], '');
    }

    var cardsHtml = filtered.length === 0
      ? l.renderEmptyState({ title: 'Belum Ada Data Kegiatan', description: 'Klik "+ Tambah Kegiatan" untuk membuat jadwal kegiatan MGMP baru.' })
      : filtered.map(function (k) {
          var id = getField(k, ['ID_Kegiatan', 'idKegiatan'], '');
          var nama = getField(k, ['Nama_Kegiatan', 'namaKegiatan'], 'Kegiatan');
          var mulai = c.formatTanggalWIB(getField(k, ['Mulai_WIB', 'mulaiWIB'], ''), { shortMonth: true, withTime: true });
          var selesai = c.formatTanggalWIB(getField(k, ['Selesai_WIB', 'selesaiWIB'], ''), { shortMonth: true, withTime: true });
          var tempat = getField(k, ['Tempat', 'tempat'], '-');
          var lat = getField(k, ['Lat_Teks', 'latTeks'], '');
          var lng = getField(k, ['Lng_Teks', 'lngTeks'], '');
          var rad = c.parseSheetNumber(getField(k, ['Radius_Meter', 'radiusMeter'], 100), 100);
          var isCur = c.toBool(getField(k, ['Is_Current', 'isCurrent'], false));
          var st = String(getField(k, ['Status_Kegiatan', 'statusKegiatan'], 'AKTIF')).toUpperCase();
          var badgeCls = st === 'AKTIF' ? 'badge-emerald' : (st === 'SELESAI' ? 'badge-blue' : 'badge-slate');

          return (
            '<div class="rounded-2xl bg-slate-50/90 border ' + (isCur ? 'border-blue-300 ring-1 ring-blue-200' : 'border-slate-200/80') + ' p-3.5 flex flex-col gap-2">' +
              '<div class="flex items-start justify-between gap-2 flex-wrap">' +
                '<div class="min-w-0">' +
                  '<div class="flex items-center gap-1.5 flex-wrap">' +
                    '<span class="text-sm font-extrabold text-slate-900 break-words">' + c.escapeHtml(nama) + '</span>' +
                    '<span class="badge ' + badgeCls + ' text-[10px]">' + c.escapeHtml(st) + '</span>' +
                    (isCur ? '<span class="badge badge-blue text-[10px]">Kegiatan Berjalan</span>' : '') +
                  '</div>' +
                  '<div class="text-xs text-slate-600 mt-1">📅 ' + c.escapeHtml(mulai) + ' s.d. ' + c.escapeHtml(selesai) + '</div>' +
                  '<div class="text-xs text-slate-500 mt-0.5">📍 ' + c.escapeHtml(tempat) + ' • Radius ' + rad + ' m' +
                    (lat && lng ? ' • GPS (' + c.escapeHtml(lat) + ', ' + c.escapeHtml(lng) + ')' : ' • Koordinat belum diisi') +
                  '</div>' +
                '</div>' +
                '<div class="flex items-center gap-1.5 shrink-0">' +
                  '<button type="button" class="btn-secondary text-xs px-3 py-1.5 btn-edit-kegiatan" data-keg-id="' + c.escapeHtml(id) + '">Edit</button>' +
                '</div>' +
              '</div>' +
            '</div>'
          );
        }).join('');

    main.innerHTML =
      '<div class="flex flex-col gap-4">' +
        '<div class="flex items-center justify-between gap-2 flex-wrap">' +
          '<div>' +
            '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Kegiatan &amp; Lokasi GPS Presensi</h1>' +
            '<p class="text-xs text-slate-500">1 baris kegiatan = 1 sesi/hari presensi. Maksimal 1 kegiatan berstatus Berjalan (Is_Current).</p>' +
          '</div>' +
          '<button type="button" id="btn-add-kegiatan" class="btn-primary text-xs px-4 py-2 inline-flex items-center gap-1.5">' +
            l.getIcon('plus', 15) + '<span>Tambah Kegiatan</span>' +
          '</button>' +
        '</div>' +

        // Panel Uji Lokasi Live Haversine & Batas Akurasi GPS
        '<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">' +
          '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
            '<h2 class="text-sm sm:text-base font-extrabold text-slate-900">Uji Lokasi Presensi Sekarang (Haversine)</h2>' +
            '<p class="text-xs text-slate-500 mt-0.5 mb-3">Pastikan titik koordinat &amp; radius kegiatan sudah akurat sebelum presensi dimulai.</p>' +
            '<div class="flex gap-2 flex-wrap mb-3">' +
              '<select id="gps-test-keg-select" class="select-field flex-1">' +
                (activeChoices.length === 0
                  ? '<option value="">Belum ada kegiatan aktif</option>'
                  : activeChoices.map(function (k) {
                      var id = getField(k, ['ID_Kegiatan', 'idKegiatan'], '');
                      var nm = getField(k, ['Nama_Kegiatan', 'namaKegiatan'], 'Kegiatan');
                      return '<option value="' + c.escapeHtml(id) + '"' + (id === state.gpsTestSelectedKegiatanId ? ' selected' : '') + '>' + c.escapeHtml(nm) + '</option>';
                    }).join('')) +
              '</select>' +
              '<button type="button" id="btn-run-gps-test" class="btn-primary text-xs px-4 py-2 shrink-0">Uji Lokasi Sekarang</button>' +
            '</div>' +
            '<div id="gps-test-result-box">' + renderGpsTestResultHtml() + '</div>' +
          '</section>' +

          '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
            '<h2 class="text-sm sm:text-base font-extrabold text-slate-900">Batas Akurasi GPS Presensi</h2>' +
            '<p class="text-xs text-slate-500 mt-0.5 mb-3">Peringatan akurasi GPS rendah akan tampil di perangkat operator bila melebihi batas ini (10–1000 meter).</p>' +
            '<form id="form-gps-accuracy" class="flex items-end gap-2.5 flex-wrap">' +
              '<div class="flex-1 min-w-[160px]">' +
                '<label class="form-label" for="input-max-gps-acc">Maks. Akurasi GPS (meter)</label>' +
                '<input id="input-max-gps-acc" type="number" min="10" max="1000" class="input-field" value="' + maxAcc + '">' +
              '</div>' +
              '<button type="submit" id="btn-save-gps-acc" class="btn-primary text-xs px-4 py-2.5">Simpan Batas</button>' +
            '</form>' +
          '</section>' +
        '</div>' +

        // Daftar Kegiatan
        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex items-center justify-between gap-2 flex-wrap mb-3">' +
            '<h2 class="text-sm sm:text-base font-extrabold text-slate-900">Daftar Kegiatan (' + filtered.length + ')</h2>' +
            '<select id="filter-kegiatan-status" class="select-field w-auto text-xs py-1.5">' +
              '<option value="ALL"' + (state.kegiatanStatusFilter === 'ALL' ? ' selected' : '') + '>Semua Status</option>' +
              '<option value="AKTIF"' + (state.kegiatanStatusFilter === 'AKTIF' ? ' selected' : '') + '>AKTIF</option>' +
              '<option value="SELESAI"' + (state.kegiatanStatusFilter === 'SELESAI' ? ' selected' : '') + '>SELESAI</option>' +
              '<option value="ARSIP"' + (state.kegiatanStatusFilter === 'ARSIP' ? ' selected' : '') + '>ARSIP</option>' +
            '</select>' +
          '</div>' +
          '<div class="flex flex-col gap-2.5">' + cardsHtml + '</div>' +
        '</section>' +
      '</div>';

    var addBtn = document.getElementById('btn-add-kegiatan');
    if (addBtn) addBtn.addEventListener('click', function () { openKegiatanFormModal(null); });

    var filterEl = document.getElementById('filter-kegiatan-status');
    if (filterEl) {
      filterEl.addEventListener('change', function () {
        state.kegiatanStatusFilter = this.value;
        renderTabKegiatan(main);
      });
    }

    var editBtns = main.querySelectorAll('.btn-edit-kegiatan');
    for (var i = 0; i < editBtns.length; i++) {
      editBtns[i].addEventListener('click', function () {
        var kid = this.getAttribute('data-keg-id');
        var found = state.kegiatanList.find(function (k) { return getField(k, ['ID_Kegiatan', 'idKegiatan'], '') === kid; });
        openKegiatanFormModal(found || null);
      });
    }

    var gpsSel = document.getElementById('gps-test-keg-select');
    if (gpsSel) gpsSel.addEventListener('change', function () { state.gpsTestSelectedKegiatanId = this.value; });

    var gpsBtn = document.getElementById('btn-run-gps-test');
    if (gpsBtn) gpsBtn.addEventListener('click', runLiveGpsTest);

    var accForm = document.getElementById('form-gps-accuracy');
    if (accForm) {
      accForm.addEventListener('submit', function (evt) {
        evt.preventDefault();
        var v = c.clamp(c.parseSheetNumber((document.getElementById('input-max-gps-acc') || {}).value, 150), 10, 1000);
        savePengaturanEntries([{ key: 'maxGpsAccuracyMeter', value: String(v), tipe: 'number' }], document.getElementById('btn-save-gps-acc'), 'Batas akurasi GPS disimpan (' + v + ' m).');
      });
    }
  }

  function renderGpsTestResultHtml() {
    var c = Core();
    var r = state.gpsTestResult;
    if (!r) {
      return '<div class="rounded-2xl bg-slate-50 border border-dashed border-slate-300 p-3 text-xs text-slate-500 text-center">Ketuk "Uji Lokasi Sekarang" untuk memeriksa jarak Haversine &amp; akurasi GPS perangkat ini.</div>';
    }
    if (r.error) {
      return '<div class="system-banner system-banner-rose text-xs">' + c.escapeHtml(r.error) + '</div>';
    }
    var mapsUrl = 'https://www.google.com/maps?q=' + encodeURIComponent(r.lat + ',' + r.lng);
    return (
      '<div class="rounded-2xl border p-3.5 text-xs ' + (r.inRadius ? 'bg-emerald-50 border-emerald-200 text-emerald-950' : 'bg-rose-50 border-rose-200 text-rose-950') + '">' +
        '<div class="flex items-center justify-between gap-2 flex-wrap">' +
          '<span class="badge ' + (r.inRadius ? 'badge-emerald' : 'badge-rose') + ' font-extrabold">' + (r.inRadius ? 'DALAM RADIUS' : 'DI LUAR RADIUS') + '</span>' +
          '<span class="font-bold">Jarak: ' + r.distanceMeters + ' m (Radius: ' + r.radiusMeters + ' m)</span>' +
        '</div>' +
        '<div class="mt-2 text-slate-700">Koordinat Anda: <strong>' + c.escapeHtml(r.lat + ', ' + r.lng) + '</strong> • Akurasi <strong>±' + r.accuracyMeters + ' m</strong></div>' +
        (r.lowAccuracy ? '<div class="mt-1.5 text-amber-800 font-semibold">⚠ Akurasi GPS lebih besar dari batas ' + r.maxAcc + ' m. Coba geser ke area terbuka.</div>' : '') +
        '<div class="mt-2">' +
          '<a href="' + c.escapeHtml(mapsUrl) + '" target="_blank" rel="noopener noreferrer" class="underline font-bold text-blue-700">Lihat Titik Anda di Google Maps →</a>' +
        '</div>' +
      '</div>'
    );
  }

  function runLiveGpsTest() {
    var c = Core();
    var box = document.getElementById('gps-test-result-box');
    var keg = state.kegiatanList.find(function (k) {
      return getField(k, ['ID_Kegiatan', 'idKegiatan'], '') === state.gpsTestSelectedKegiatanId;
    });

    if (!keg) {
      c.showToast('Pilih kegiatan terlebih dahulu.', 'warning');
      return;
    }

    var targetLat = c.parseCoord(getField(keg, ['Lat_Teks', 'latTeks'], ''), 'lat');
    var targetLng = c.parseCoord(getField(keg, ['Lng_Teks', 'lngTeks'], ''), 'lng');
    var radius = c.parseSheetNumber(getField(keg, ['Radius_Meter', 'radiusMeter'], 100), 100);
    if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng)) {
      state.gpsTestResult = { error: 'Koordinat kegiatan ini belum diisi atau tidak valid. Edit kegiatan terlebih dahulu.' };
      if (box) box.innerHTML = renderGpsTestResultHtml();
      return;
    }

    if (!global.navigator || !global.navigator.geolocation) {
      state.gpsTestResult = { error: 'Perangkat/browser ini tidak mendukung Geolocation GPS.' };
      if (box) box.innerHTML = renderGpsTestResultHtml();
      return;
    }

    if (box) box.innerHTML = '<div class="rounded-2xl bg-blue-50 border border-blue-200 p-3 text-xs text-blue-800 text-center">Mengambil koordinat GPS presisi tinggi...</div>';

    function onSuccess(pos) {
      var lat = Number(pos.coords.latitude);
      var lng = Number(pos.coords.longitude);
      var acc = Math.round(Number(pos.coords.accuracy || 0));
      var dist = Math.round(c.haversineMeters(lat, lng, targetLat, targetLng));
      var maxAcc = c.parseSheetNumber(getSetting('maxGpsAccuracyMeter', 150), 150);

      state.gpsTestResult = {
        lat: c.formatCoord(lat, 'lat'),
        lng: c.formatCoord(lng, 'lng'),
        accuracyMeters: acc,
        distanceMeters: dist,
        radiusMeters: radius,
        maxAcc: maxAcc,
        lowAccuracy: acc > maxAcc,
        inRadius: dist <= radius
      };
      if (box) box.innerHTML = renderGpsTestResultHtml();
    }

    function onFinalError(err) {
      state.gpsTestResult = { error: 'Gagal membaca GPS (' + (err && err.message ? err.message : 'izin ditolak/timeout') + '). Pastikan HTTPS & izin lokasi aktif.' };
      if (box) box.innerHTML = renderGpsTestResultHtml();
    }

    // GPS 2-Tahap: High Accuracy dulu, fallback jaringan bila timeout
    global.navigator.geolocation.getCurrentPosition(onSuccess, function () {
      global.navigator.geolocation.getCurrentPosition(onSuccess, onFinalError, { enableHighAccuracy: false, timeout: 12000, maximumAge: 10000 });
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  }

  function openKegiatanFormModal(keg) {
    var c = Core();
    var l = Layout();
    var isEdit = !!keg;
    var id = isEdit ? getField(keg, ['ID_Kegiatan', 'idKegiatan'], '') : '';
    var mulaiParts = splitWibToInputs(isEdit ? getField(keg, ['Mulai_WIB', 'mulaiWIB'], '') : '');
    var selesaiParts = splitWibToInputs(isEdit ? getField(keg, ['Selesai_WIB', 'selesaiWIB'], '') : '');
    if (!isEdit) selesaiParts.time = '15:00';

    var st = isEdit ? String(getField(keg, ['Status_Kegiatan', 'statusKegiatan'], 'AKTIF')).toUpperCase() : 'AKTIF';
    var isCur = isEdit ? c.toBool(getField(keg, ['Is_Current', 'isCurrent'], false)) : false;

    l.openModal({
      id: 'modal-kegiatan-form',
      title: isEdit ? 'Edit Kegiatan SIGMA R-2' : 'Tambah Kegiatan Baru',
      subtitle: '1 baris kegiatan = 1 sesi/hari presensi',
      size: 'lg',
      bodyHtml:
        '<form id="form-kegiatan-modal" class="flex flex-col gap-3">' +
          '<div><label class="form-label" for="kf-nama">Nama Kegiatan *</label><input id="kf-nama" class="input-field" required value="' + c.escapeHtml(isEdit ? getField(keg, ['Nama_Kegiatan', 'namaKegiatan'], '') : '') + '" placeholder="Contoh: Pertemuan Rutin MGMP Matematika Rayon 2"></div>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            '<div><label class="form-label" for="kf-mulai-tgl">Tanggal Mulai (WIB) *</label><input id="kf-mulai-tgl" type="date" class="input-field" required value="' + c.escapeHtml(mulaiParts.date) + '"></div>' +
            '<div><label class="form-label" for="kf-mulai-jam">Jam Mulai (WIB) *</label><input id="kf-mulai-jam" type="time" class="input-field" required value="' + c.escapeHtml(mulaiParts.time) + '"></div>' +
            '<div><label class="form-label" for="kf-selesai-tgl">Tanggal Selesai (WIB) *</label><input id="kf-selesai-tgl" type="date" class="input-field" required value="' + c.escapeHtml(selesaiParts.date) + '"></div>' +
            '<div><label class="form-label" for="kf-selesai-jam">Jam Selesai (WIB) *</label><input id="kf-selesai-jam" type="time" class="input-field" required value="' + c.escapeHtml(selesaiParts.time) + '"></div>' +
          '</div>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            '<div><label class="form-label" for="kf-tempat">Tempat *</label><input id="kf-tempat" class="input-field" required value="' + c.escapeHtml(isEdit ? getField(keg, ['Tempat', 'tempat'], '') : '') + '" placeholder="Contoh: SMPN 1 Labuan"></div>' +
            '<div><label class="form-label" for="kf-peserta">Peserta</label><input id="kf-peserta" class="input-field" value="' + c.escapeHtml(isEdit ? getField(keg, ['Peserta', 'peserta'], '') : 'Seluruh Guru Matematika Rayon 2') + '"></div>' +
          '</div>' +
          '<div><label class="form-label" for="kf-deskripsi">Deskripsi Kegiatan</label><textarea id="kf-deskripsi" class="textarea-field" rows="2">' + c.escapeHtml(isEdit ? getField(keg, ['Deskripsi', 'deskripsi'], '') : '') + '</textarea></div>' +
          '<div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-3 flex flex-col gap-2.5">' +
            '<div class="flex items-center justify-between gap-2 flex-wrap">' +
              '<span class="text-xs font-extrabold text-slate-800">Koordinat GPS &amp; Radius Presensi</span>' +
              '<button type="button" id="btn-kf-my-gps" class="btn-secondary text-[11px] px-2.5 py-1">Ambil Koordinat Saya</button>' +
            '</div>' +
            '<div class="grid grid-cols-1 sm:grid-cols-3 gap-2">' +
              '<div><label class="form-label" for="kf-lat">Latitude (contoh -6.308123)</label><input id="kf-lat" class="input-field" value="' + c.escapeHtml(isEdit ? getField(keg, ['Lat_Teks', 'latTeks'], '') : '') + '" placeholder="-6.308123"></div>' +
              '<div><label class="form-label" for="kf-lng">Longitude (contoh 105.826451)</label><input id="kf-lng" class="input-field" value="' + c.escapeHtml(isEdit ? getField(keg, ['Lng_Teks', 'lngTeks'], '') : '') + '" placeholder="105.826451"></div>' +
              '<div><label class="form-label" for="kf-radius">Radius (10–50000 m)</label><input id="kf-radius" type="number" min="10" max="50000" class="input-field" value="' + (isEdit ? c.parseSheetNumber(getField(keg, ['Radius_Meter', 'radiusMeter'], 150), 150) : 150) + '"></div>' +
            '</div>' +
          '</div>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">' +
            '<div>' +
              '<label class="form-label" for="kf-status">Status Kegiatan (Soft-Delete)</label>' +
              '<select id="kf-status" class="select-field">' +
                '<option value="AKTIF"' + (st === 'AKTIF' ? ' selected' : '') + '>AKTIF</option>' +
                '<option value="SELESAI"' + (st === 'SELESAI' ? ' selected' : '') + '>SELESAI</option>' +
                '<option value="ARSIP"' + (st === 'ARSIP' ? ' selected' : '') + '>ARSIP (Sembunyikan dari input)</option>' +
              '</select>' +
            '</div>' +
            '<label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer pt-4">' +
              '<input id="kf-current" type="checkbox" class="rounded"' + (isCur ? ' checked' : '') + '>' +
              '<span>Jadikan Kegiatan Berjalan (Is_Current)</span>' +
            '</label>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-kegiatan-form">Batal</button>' +
        '<button type="button" id="btn-kf-save" class="btn-primary">Simpan Kegiatan</button>',
      onMount: function () {
        var gpsBtn = document.getElementById('btn-kf-my-gps');
        if (gpsBtn) {
          gpsBtn.addEventListener('click', function () {
            if (!global.navigator || !global.navigator.geolocation) {
              c.showToast('GPS tidak didukung browser ini.', 'warning');
              return;
            }
            gpsBtn.disabled = true;
            gpsBtn.textContent = 'Membaca GPS...';
            global.navigator.geolocation.getCurrentPosition(function (pos) {
              var latEl = document.getElementById('kf-lat');
              var lngEl = document.getElementById('kf-lng');
              if (latEl) latEl.value = c.formatCoord(pos.coords.latitude, 'lat');
              if (lngEl) lngEl.value = c.formatCoord(pos.coords.longitude, 'lng');
              c.showToast('Koordinat GPS berhasil diisi (±' + Math.round(pos.coords.accuracy || 0) + ' m).', 'success', 2500);
              gpsBtn.disabled = false;
              gpsBtn.textContent = 'Ambil Koordinat Saya';
            }, function () {
              c.showToast('Gagal mengambil lokasi GPS.', 'warning');
              gpsBtn.disabled = false;
              gpsBtn.textContent = 'Ambil Koordinat Saya';
            }, { enableHighAccuracy: true, timeout: 10000 });
          });
        }

        var saveBtn = document.getElementById('btn-kf-save');
        if (!saveBtn) return;
        saveBtn.addEventListener('click', function () {
          var nama = ((document.getElementById('kf-nama') || {}).value || '').trim();
          var mulaiWIB = joinInputsToWib((document.getElementById('kf-mulai-tgl') || {}).value, (document.getElementById('kf-mulai-jam') || {}).value);
          var selesaiWIB = joinInputsToWib((document.getElementById('kf-selesai-tgl') || {}).value, (document.getElementById('kf-selesai-jam') || {}).value);
          var tempat = ((document.getElementById('kf-tempat') || {}).value || '').trim();
          var peserta = ((document.getElementById('kf-peserta') || {}).value || '').trim();
          var deskripsi = ((document.getElementById('kf-deskripsi') || {}).value || '').trim();
          var latRaw = ((document.getElementById('kf-lat') || {}).value || '').trim();
          var lngRaw = ((document.getElementById('kf-lng') || {}).value || '').trim();
          var radius = c.clamp(c.parseSheetNumber((document.getElementById('kf-radius') || {}).value, 150), 10, 50000);
          var status = (document.getElementById('kf-status') || {}).value || 'AKTIF';
          var isCurrent = status === 'AKTIF' && !!(document.getElementById('kf-current') || {}).checked;

          if (!nama || !mulaiWIB || !selesaiWIB || !tempat) {
            c.showToast('Nama kegiatan, waktu mulai/selesai, dan tempat wajib diisi.', 'warning');
            return;
          }
          if (c.parseWibDateTimeToMs(selesaiWIB) < c.parseWibDateTimeToMs(mulaiWIB)) {
            c.showToast('Waktu selesai tidak boleh lebih awal dari waktu mulai.', 'warning');
            return;
          }
          var latFormatted = '';
          var lngFormatted = '';
          if (latRaw || lngRaw) {
            var pLat = c.parseCoord(latRaw, 'lat');
            var pLng = c.parseCoord(lngRaw, 'lng');
            if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) {
              c.showToast('Format Latitude/Longitude tidak valid (gunakan titik desimal, mis. -6.308123).', 'warning', 4000);
              return;
            }
            latFormatted = c.formatCoord(pLat, 'lat');
            lngFormatted = c.formatCoord(pLng, 'lng');
          }

          c.withSubmitLock('save-keg', saveBtn, function () {
            return c.request('saveKegiatan', {
              idKegiatan: id,
              namaKegiatan: nama,
              mulaiWIB: mulaiWIB,
              selesaiWIB: selesaiWIB,
              tempat: tempat,
              deskripsi: deskripsi,
              peserta: peserta,
              latTeks: latFormatted,
              lngTeks: lngFormatted,
              radiusMeter: radius,
              isCurrent: isCurrent,
              statusKegiatan: status
            }, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
              if (!res || !res.ok) {
                c.showToast((res && res.error && res.error.message) || 'Gagal menyimpan kegiatan.', 'error', 4200);
                return;
              }
              l.closeModal('modal-kegiatan-form');
              c.showToast('Data kegiatan berhasil disimpan.', 'success', 2800);
              loadScopeData(true, false);
            });
          });
        });
      }
    });
  }

  /* ========================================================================
   * TAB 3: IDENTITAS, CETAK, PEJABAT TTD, PJ PORTAL & ASET SISTEM
   * ======================================================================== */
  function renderTabIdentitas(main) {
    var c = Core();
    var l = Layout();

    var mergedAssets = getMergedAssets();
    var uploadedCount = ASSET_SPECS.filter(function (spec) { return !!mergedAssets[spec.key]; }).length;

    main.innerHTML =
      '<div class="flex flex-col gap-4">' +
        '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Identitas, Tata Naskah Cetak &amp; Aset Sistem</h1>' +

        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            renderAksesActionButton(l, { id: 'btn-open-kop-surat', icon: 'file', title: 'Kop Surat &amp; Format Cetak', subtitle: 'Kop, kertas, font, margin, nomor surat' }) +
            renderAksesActionButton(l, { id: 'btn-open-pejabat', icon: 'idCard', title: 'Pejabat Penandatangan', subtitle: 'Ketua, Sekretaris, Bendahara &amp; TTD' }) +
            renderAksesActionButton(l, { id: 'btn-open-pj-portal', icon: 'users', title: 'PJ 4 Halaman Portal', subtitle: 'Kontak penanggung jawab per halaman' }) +
            renderAksesActionButton(l, { id: 'btn-open-aset', icon: 'image', title: 'Aset Logo, Maskot &amp; TTD Digital', subtitle: uploadedCount + '/' + ASSET_SPECS.length + ' aset terunggah' }) +
          '</div>' +
        '</section>' +
      '</div>';

    bindTabIdentitasEvents();
  }

  function renderPejabatBox(prefix, title, namaKey, nipKey, showKey) {
    var c = Core();
    var showVal = c.toBool(getSetting(showKey, true));
    return (
      '<div class="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3 flex flex-col gap-2">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="text-xs font-extrabold text-slate-900">' + c.escapeHtml(title) + '</span>' +
          '<button type="button" class="btn-ghost text-[11px] text-blue-700 px-2 py-0.5 btn-pick-pejabat" data-prefix="' + prefix + '">Ambil dari Data Guru</button>' +
        '</div>' +
        '<div><label class="form-label" for="pej-' + prefix + '-nama">Nama &amp; Gelar</label><input id="pej-' + prefix + '-nama" class="input-field text-xs" value="' + c.escapeHtml(getSetting(namaKey, '')) + '"></div>' +
        '<div><label class="form-label" for="pej-' + prefix + '-nip">NIP</label><input id="pej-' + prefix + '-nip" class="input-field text-xs" value="' + c.escapeHtml(getSetting(nipKey, '')) + '"></div>' +
        '<label class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer pt-1">' +
          '<input id="pej-' + prefix + '-show" type="checkbox" class="rounded"' + (showVal ? ' checked' : '') + '>' +
          '<span>Tampilkan TTD Digital saat cetak</span>' +
        '</label>' +
      '</div>'
    );
  }

  function renderPjInputs(prefix, label, namaKey, waKey) {
    var c = Core();
    return (
      '<div class="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3 flex flex-col gap-2">' +
        '<div class="text-xs font-extrabold text-slate-800">' + c.escapeHtml(label) + '</div>' +
        '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">' +
          '<input id="' + prefix + '-nama" class="input-field text-xs" value="' + c.escapeHtml(getSetting(namaKey, '')) + '" placeholder="Nama PJ">' +
          '<input id="' + prefix + '-wa" class="input-field text-xs" value="' + c.escapeHtml(getSetting(waKey, '')) + '" placeholder="No. WA (08xxxx)">' +
        '</div>' +
      '</div>'
    );
  }

  /* --------------------------------------------------------------------
   * Modal: Kop Surat, Kertas & Template Nomor Surat
   * -------------------------------------------------------------------- */
  function openKopSuratModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-kop-surat',
      title: 'Kop Surat & Format Cetak',
      size: 'lg',
      bodyHtml:
        '<form id="form-kop-surat" class="flex flex-col gap-3">' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            '<div><label class="form-label" for="id-kop1">Kop Baris 1</label><input id="id-kop1" class="input-field" value="' + c.escapeHtml(getSetting('kopBaris1', '')) + '"></div>' +
            '<div><label class="form-label" for="id-kop2">Kop Baris 2</label><input id="id-kop2" class="input-field" value="' + c.escapeHtml(getSetting('kopBaris2', '')) + '"></div>' +
            '<div><label class="form-label" for="id-kop3">Kop Baris 3</label><input id="id-kop3" class="input-field" value="' + c.escapeHtml(getSetting('kopBaris3', '')) + '"></div>' +
            '<div><label class="form-label" for="id-kop4">Kop Baris 4 (Alamat / Kontak)</label><input id="id-kop4" class="input-field" value="' + c.escapeHtml(getSetting('kopBaris4', '')) + '"></div>' +
          '</div>' +
          '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">' +
            '<div><label class="form-label" for="id-paper">Kertas</label><select id="id-paper" class="select-field"><option value="A4"' + (getSetting('paperSize', 'A4') === 'A4' ? ' selected' : '') + '>A4 (210\u00d7297mm)</option><option value="F4"' + (getSetting('paperSize', 'A4') === 'F4' ? ' selected' : '') + '>F4 (215\u00d7330mm)</option></select></div>' +
            '<div><label class="form-label" for="id-font">Font Cetak</label><select id="id-font" class="select-field"><option value="Arial"' + (getSetting('printFont', 'Arial') === 'Arial' ? ' selected' : '') + '>Arial</option><option value="Times New Roman"' + (getSetting('printFont', 'Arial') === 'Times New Roman' ? ' selected' : '') + '>Times New Roman</option></select></div>' +
            '<div><label class="form-label" for="id-fontsize">Ukuran Font (pt)</label><select id="id-fontsize" class="select-field"><option value="10"' + (String(getSetting('printFontSizePt', '11')) === '10' ? ' selected' : '') + '>10 pt</option><option value="11"' + (String(getSetting('printFontSizePt', '11')) === '11' ? ' selected' : '') + '>11 pt</option><option value="12"' + (String(getSetting('printFontSizePt', '11')) === '12' ? ' selected' : '') + '>12 pt</option></select></div>' +
            '<div><label class="form-label" for="id-nomor-tpl">Template Nomor Surat *</label><input id="id-nomor-tpl" class="input-field" value="' + c.escapeHtml(getSetting('nomorSuratTemplate', '{NO3}/MGMP-MTK.R2/{BLN_ROM}/{THN}')) + '" required></div>' +
          '</div>' +
          '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">' +
            '<div><label class="form-label" for="id-mt">Margin Atas (mm)</label><input id="id-mt" type="number" min="5" max="50" class="input-field" value="' + c.parseSheetNumber(getSetting('marginTopMm', 20), 20) + '"></div>' +
            '<div><label class="form-label" for="id-mb">Margin Bawah (mm)</label><input id="id-mb" type="number" min="5" max="50" class="input-field" value="' + c.parseSheetNumber(getSetting('marginBottomMm', 20), 20) + '"></div>' +
            '<div><label class="form-label" for="id-ml">Margin Kiri (mm)</label><input id="id-ml" type="number" min="5" max="50" class="input-field" value="' + c.parseSheetNumber(getSetting('marginLeftMm', 25), 25) + '"></div>' +
            '<div><label class="form-label" for="id-mr">Margin Kanan (mm)</label><input id="id-mr" type="number" min="5" max="50" class="input-field" value="' + c.parseSheetNumber(getSetting('marginRightMm', 20), 20) + '"></div>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-kop-surat">Batal</button>' +
        '<button type="submit" form="form-kop-surat" id="btn-save-kop-surat" class="btn-primary">Simpan Kop &amp; Format</button>',
      onMount: function () {
        var form = document.getElementById('form-kop-surat');
        if (!form) return;
        form.addEventListener('submit', function (evt) {
          evt.preventDefault();
          var tpl = ((document.getElementById('id-nomor-tpl') || {}).value || '').trim();
          if (tpl.indexOf('{NO3}') === -1 && tpl.indexOf('{NO}') === -1) {
            c.showToast('Template Nomor Surat wajib memuat token {NO3} atau {NO}.', 'warning', 4200);
            return;
          }
          var entries = [
            { key: 'kopBaris1', value: ((document.getElementById('id-kop1') || {}).value || '').trim(), tipe: 'string' },
            { key: 'kopBaris2', value: ((document.getElementById('id-kop2') || {}).value || '').trim(), tipe: 'string' },
            { key: 'kopBaris3', value: ((document.getElementById('id-kop3') || {}).value || '').trim(), tipe: 'string' },
            { key: 'kopBaris4', value: ((document.getElementById('id-kop4') || {}).value || '').trim(), tipe: 'string' },
            { key: 'paperSize', value: (document.getElementById('id-paper') || {}).value || 'A4', tipe: 'string' },
            { key: 'printFont', value: (document.getElementById('id-font') || {}).value || 'Arial', tipe: 'string' },
            { key: 'printFontSizePt', value: String(c.clamp(c.parseSheetNumber((document.getElementById('id-fontsize') || {}).value, 11), 10, 12)), tipe: 'number' },
            { key: 'marginTopMm', value: String(c.clamp(c.parseSheetNumber((document.getElementById('id-mt') || {}).value, 20), 5, 50)), tipe: 'number' },
            { key: 'marginBottomMm', value: String(c.clamp(c.parseSheetNumber((document.getElementById('id-mb') || {}).value, 20), 5, 50)), tipe: 'number' },
            { key: 'marginLeftMm', value: String(c.clamp(c.parseSheetNumber((document.getElementById('id-ml') || {}).value, 25), 5, 50)), tipe: 'number' },
            { key: 'marginRightMm', value: String(c.clamp(c.parseSheetNumber((document.getElementById('id-mr') || {}).value, 20), 5, 50)), tipe: 'number' },
            { key: 'nomorSuratTemplate', value: tpl, tipe: 'string' }
          ];
          savePengaturanEntries(entries, document.getElementById('btn-save-kop-surat'), 'Kop surat & format cetak berhasil disimpan.');
        });
      }
    });
  }

  /* --------------------------------------------------------------------
   * Modal: Pejabat Penandatangan Dokumen Resmi
   * -------------------------------------------------------------------- */
  function openPejabatModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-pejabat',
      title: 'Pejabat Penandatangan Dokumen Resmi',
      size: 'lg',
      bodyHtml:
        '<form id="form-pejabat" class="grid grid-cols-1 md:grid-cols-3 gap-3">' +
          renderPejabatBox('ketua', 'Ketua', 'ketuaNama', 'ketuaNip', 'showTtdKetua') +
          renderPejabatBox('sekretaris', 'Sekretaris', 'sekretarisNama', 'sekretarisNip', 'showTtdSekretaris') +
          renderPejabatBox('bendahara', 'Bendahara', 'bendaharaNama', 'bendaharaNip', 'showTtdBendahara') +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-pejabat">Batal</button>' +
        '<button type="submit" form="form-pejabat" id="btn-save-pejabat" class="btn-primary">Simpan Pejabat</button>',
      onMount: function (el) {
        var pickBtns = el.querySelectorAll('.btn-pick-pejabat');
        for (var i = 0; i < pickBtns.length; i++) {
          pickBtns[i].addEventListener('click', function () {
            var prefix = this.getAttribute('data-prefix');
            var aktifGuru = state.guruList.filter(function (g) {
              return String(getField(g, ['Status_Aktif', 'statusAktif'], 'AKTIF')).toUpperCase() === 'AKTIF';
            });
            l.openModal({
              id: 'modal-pick-guru-pejabat',
              title: 'Ambil Nama & NIP dari Data Guru',
              subtitle: 'Pilih guru untuk mengisi kolom penandatangan',
              size: 'sm',
              bodyHtml:
                '<select id="pick-guru-sel" class="select-field">' +
                  '<option value="">-- Pilih Guru --</option>' +
                  aktifGuru.map(function (g) {
                    var id = getField(g, ['ID_Guru', 'idGuru'], '');
                    var nm = getField(g, ['Nama_Gelar', 'namaGelar'], 'Guru');
                    var jb = getField(g, ['Jabatan', 'jabatan'], '');
                    return '<option value="' + c.escapeHtml(id) + '">' + c.escapeHtml(nm + (jb ? ' (' + jb + ')' : '')) + '</option>';
                  }).join('') +
                '</select>',
              footerHtml:
                '<button type="button" class="btn-secondary" data-modal-close="modal-pick-guru-pejabat">Batal</button>' +
                '<button type="button" id="btn-apply-pick-guru" class="btn-primary">Gunakan</button>',
              onMount: function () {
                var applyBtn = document.getElementById('btn-apply-pick-guru');
                if (!applyBtn) return;
                applyBtn.addEventListener('click', function () {
                  var gid = (document.getElementById('pick-guru-sel') || {}).value || '';
                  var guru = aktifGuru.find(function (g) { return getField(g, ['ID_Guru', 'idGuru'], '') === gid; });
                  if (!guru) return;
                  var nmEl = document.getElementById('pej-' + prefix + '-nama');
                  var nipEl = document.getElementById('pej-' + prefix + '-nip');
                  if (nmEl) nmEl.value = getField(guru, ['Nama_Gelar', 'namaGelar'], '');
                  if (nipEl) nipEl.value = getField(guru, ['NIP_NUPTK', 'nipNuptk'], '');
                  l.closeModal('modal-pick-guru-pejabat');
                  c.showToast('Nama & NIP disalin ke formulir. Klik Simpan untuk menyimpan permanen.', 'info', 2800);
                });
              }
            });
          });
        }

        var form = el.querySelector('#form-pejabat');
        if (!form) return;
        form.addEventListener('submit', function (evt) {
          evt.preventDefault();
          var entries = [
            { key: 'ketuaNama', value: ((document.getElementById('pej-ketua-nama') || {}).value || '').trim(), tipe: 'string' },
            { key: 'ketuaNip', value: ((document.getElementById('pej-ketua-nip') || {}).value || '').trim(), tipe: 'string' },
            { key: 'showTtdKetua', value: (document.getElementById('pej-ketua-show') || {}).checked ? 'TRUE' : 'FALSE', tipe: 'boolean' },
            { key: 'sekretarisNama', value: ((document.getElementById('pej-sekretaris-nama') || {}).value || '').trim(), tipe: 'string' },
            { key: 'sekretarisNip', value: ((document.getElementById('pej-sekretaris-nip') || {}).value || '').trim(), tipe: 'string' },
            { key: 'showTtdSekretaris', value: (document.getElementById('pej-sekretaris-show') || {}).checked ? 'TRUE' : 'FALSE', tipe: 'boolean' },
            { key: 'bendaharaNama', value: ((document.getElementById('pej-bendahara-nama') || {}).value || '').trim(), tipe: 'string' },
            { key: 'bendaharaNip', value: ((document.getElementById('pej-bendahara-nip') || {}).value || '').trim(), tipe: 'string' },
            { key: 'showTtdBendahara', value: (document.getElementById('pej-bendahara-show') || {}).checked ? 'TRUE' : 'FALSE', tipe: 'boolean' }
          ];
          savePengaturanEntries(entries, document.getElementById('btn-save-pejabat'), 'Pejabat penandatangan berhasil disimpan.');
        });
      }
    });
  }

  /* --------------------------------------------------------------------
   * Modal: PJ 4 Halaman Portal
   * -------------------------------------------------------------------- */
  function openPjPortalModal() {
    var c = Core();
    var l = Layout();
    l.openModal({
      id: 'modal-pj-portal',
      title: 'Penanggung Jawab (PJ) 4 Halaman Portal',
      size: 'lg',
      bodyHtml:
        '<form id="form-pj-portal" class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
          renderPjInputs('pjPortal', 'PJ Halaman Portal', 'pjPortalNama', 'pjPortalWa') +
          renderPjInputs('pjDokumen', 'PJ Halaman Dokumen', 'pjDokumenNama', 'pjDokumenWa') +
          renderPjInputs('pjKeuangan', 'PJ Halaman Keuangan', 'pjKeuanganNama', 'pjKeuanganWa') +
          renderPjInputs('pjKehadiran', 'PJ Halaman Kehadiran', 'pjKehadiranNama', 'pjKehadiranWa') +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-pj-portal">Batal</button>' +
        '<button type="submit" form="form-pj-portal" id="btn-save-pj-portal" class="btn-primary">Simpan PJ Portal</button>',
      onMount: function (el) {
        var form = el.querySelector('#form-pj-portal');
        if (!form) return;
        form.addEventListener('submit', function (evt) {
          evt.preventDefault();
          var entries = [
            { key: 'pjPortalNama', value: ((document.getElementById('pjPortal-nama') || {}).value || '').trim(), tipe: 'string' },
            { key: 'pjPortalWa', value: ((document.getElementById('pjPortal-wa') || {}).value || '').trim(), tipe: 'string' },
            { key: 'pjDokumenNama', value: ((document.getElementById('pjDokumen-nama') || {}).value || '').trim(), tipe: 'string' },
            { key: 'pjDokumenWa', value: ((document.getElementById('pjDokumen-wa') || {}).value || '').trim(), tipe: 'string' },
            { key: 'pjKeuanganNama', value: ((document.getElementById('pjKeuangan-nama') || {}).value || '').trim(), tipe: 'string' },
            { key: 'pjKeuanganWa', value: ((document.getElementById('pjKeuangan-wa') || {}).value || '').trim(), tipe: 'string' },
            { key: 'pjKehadiranNama', value: ((document.getElementById('pjKehadiran-nama') || {}).value || '').trim(), tipe: 'string' },
            { key: 'pjKehadiranWa', value: ((document.getElementById('pjKehadiran-wa') || {}).value || '').trim(), tipe: 'string' }
          ];
          savePengaturanEntries(entries, document.getElementById('btn-save-pj-portal'), 'PJ 4 halaman Portal berhasil disimpan.');
        });
      }
    });
  }

  /* --------------------------------------------------------------------
   * Modal: Aset Logo, Maskot & TTD Digital
   * -------------------------------------------------------------------- */
  function openAsetModal() {
    var c = Core();
    var l = Layout();
    var mergedAssets = getMergedAssets();

    var assetsCardsHtml = ASSET_SPECS.map(function (spec) {
      var src = mergedAssets[spec.key] || c.getAssetOrDefault(mergedAssets, spec.key) || '';
      var maxKb = Math.round(spec.maxBytes / 1024);
      return (
        '<div class="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3.5 flex flex-col justify-between gap-2.5">' +
          '<div>' +
            '<div class="flex items-center justify-between gap-1.5">' +
              '<span class="text-xs font-extrabold text-slate-900">' + c.escapeHtml(spec.label) + '</span>' +
              '<span class="badge ' + (spec.group === 'Publik' ? 'badge-blue' : 'badge-amber') + ' text-[10px]">' + c.escapeHtml(spec.group) + '</span>' +
            '</div>' +
            '<div class="text-[11px] text-slate-500 mt-0.5">Maks. ' + spec.maxWidth + '\u00d7' + spec.maxHeight + ' px \u2022 \u2264 ' + maxKb + ' KB</div>' +
            '<div class="mt-2 h-24 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center p-2 overflow-hidden">' +
              (src
                ? '<img src="' + c.escapeHtml(src) + '" alt="' + c.escapeHtml(spec.label) + '" class="max-h-full max-w-full object-contain">'
                : '<span class="text-[11px] text-slate-400">Belum diunggah</span>') +
            '</div>' +
          '</div>' +
          '<div class="flex items-center gap-1.5 flex-wrap">' +
            '<label class="btn-secondary text-[11px] px-2.5 py-1.5 cursor-pointer flex-1 text-center">' +
              '<span>Unggah Gambar</span>' +
              '<input type="file" accept="image/png,image/jpeg,image/webp" class="is-hidden input-asset-upload" data-asset-key="' + c.escapeHtml(spec.key) + '">' +
            '</label>' +
            (spec.canDraw
              ? '<button type="button" class="btn-primary text-[11px] px-2.5 py-1.5 btn-open-ttd-pad" data-asset-key="' + c.escapeHtml(spec.key) + '" data-asset-label="' + c.escapeHtml(spec.label) + '">Gambar TTD</button>'
              : '') +
          '</div>' +
        '</div>'
      );
    }).join('');

    l.openModal({
      id: 'modal-aset-sistem',
      title: 'Aset Logo, Maskot & TTD Digital',
      subtitle: 'Gambar dikompres otomatis di perangkat. File aset lama otomatis dibersihkan pasca-simpan.',
      size: 'lg',
      bodyHtml: '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">' + assetsCardsHtml + '</div>',
      footerHtml: '<button type="button" class="btn-secondary" data-modal-close="modal-aset-sistem">Tutup</button>',
      onMount: function (el) {
        var uploadInputs = el.querySelectorAll('.input-asset-upload');
        for (var u = 0; u < uploadInputs.length; u++) {
          uploadInputs[u].addEventListener('change', function () {
            var file = this.files && this.files[0];
            var assetKey = this.getAttribute('data-asset-key');
            this.value = '';
            if (!file || !assetKey) return;
            handleAssetFileUpload(assetKey, file);
          });
        }
        var padBtns = el.querySelectorAll('.btn-open-ttd-pad');
        for (var p = 0; p < padBtns.length; p++) {
          padBtns[p].addEventListener('click', function () {
            openTtdCanvasPadModal(this.getAttribute('data-asset-key'), this.getAttribute('data-asset-label'));
          });
        }
      }
    });
  }

  function bindTabIdentitasEvents() {
    var btnKop = document.getElementById('btn-open-kop-surat');
    if (btnKop) btnKop.addEventListener('click', openKopSuratModal);

    var btnPejabat = document.getElementById('btn-open-pejabat');
    if (btnPejabat) btnPejabat.addEventListener('click', openPejabatModal);

    var btnPjPortal = document.getElementById('btn-open-pj-portal');
    if (btnPjPortal) btnPjPortal.addEventListener('click', openPjPortalModal);

    var btnAset = document.getElementById('btn-open-aset');
    if (btnAset) btnAset.addEventListener('click', openAsetModal);
  }

  function handleAssetFileUpload(assetKey, file) {
    var c = Core();
    var spec = ASSET_SPECS.find(function (s) { return s.key === assetKey; });
    if (!spec) return;
    if (file.size > 10 * 1024 * 1024) {
      c.showToast('Ukuran gambar mentah terlalu besar (> 10 MB). Pilih gambar lebih kecil.', 'warning');
      return;
    }

    c.showToast('Mengompresi & mengunggah ' + spec.label + '...', 'info', 2400);
    c.compressImageToTarget(file, {
      maxWidth: spec.maxWidth,
      maxHeight: spec.maxHeight,
      maxBytes: spec.maxBytes,
      mimeType: spec.mimeType,
      qualityStart: 0.9,
      qualityMin: 0.45,
      fillWhiteBg: false
    }).then(function (out) {
      var dataUrl = typeof out === 'string' ? out : (out && (out.dataUrl || out.dataUri) || '');
      var base64 = (out && out.base64) || (dataUrl.indexOf(',') !== -1 ? dataUrl.split(',')[1] : '');
      var mimeType = (out && out.mimeType) || spec.mimeType;
      if (!base64) {
        c.showToast('Gagal memproses gambar aset.', 'error');
        return;
      }
      return uploadAssetBase64(spec, base64, dataUrl, mimeType);
    }).catch(function () {
      c.showToast('Gagal membaca/mengompresi gambar (hindari format HEIC tidak standar).', 'error', 4200);
    });
  }

  function uploadAssetBase64(spec, base64, dataUrl, mimeType) {
    var c = Core();
    var approxBytes = Math.round((base64.length * 3) / 4);
    if (approxBytes > 200 * 1024) {
      c.showToast('Hasil kompresi masih melebihi batas 200 KB server. Coba gambar lebih sederhana.', 'error', 4200);
      return Promise.resolve();
    }

    return c.request('uploadAsset', {
      assetKey: spec.key,
      mimeType: mimeType || 'image/png',
      base64: base64,
      dataUrl: dataUrl,
      fileName: c.sanitizeFileName(spec.key) + '.png'
    }, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
      // Kosongkan referensi Base64 sesegera mungkin
      base64 = null;
      if (!res || !res.ok) {
        c.showToast((res && res.error && res.error.message) || 'Gagal mengunggah aset ke Drive.', 'error', 4200);
        return;
      }
      if (spec.group === 'Publik') state.publicAssets[spec.key] = dataUrl;
      else state.protectedAssets[spec.key] = dataUrl;
      c.showToast(spec.label + ' berhasil diperbarui!', 'success', 2800);
      loadScopeData(true, false);
    });
  }

  function openTtdCanvasPadModal(assetKey, assetLabel) {
    var c = Core();
    var l = Layout();
    var spec = ASSET_SPECS.find(function (s) { return s.key === assetKey; });
    if (!spec) return;

    var hasStroke = false;
    var drawing = false;
    var canvasEl = null;
    var ctx = null;

    l.openModal({
      id: 'modal-ttd-pad',
      title: 'Canvas Pad ' + assetLabel,
      subtitle: 'Goreskan tanda tangan dengan jari atau mouse (PNG transparan 600×240)',
      size: 'md',
      bodyHtml:
        '<div class="flex flex-col gap-2.5">' +
          '<div class="rounded-2xl border-2 border-dashed border-slate-300 bg-white overflow-hidden touch-none">' +
            '<canvas id="ttd-pad-canvas" width="600" height="240" class="w-full h-44 sm:h-52 block cursor-crosshair"></canvas>' +
          '</div>' +
          '<div class="flex items-center justify-between text-[11px] text-slate-500">' +
            '<span>Latar otomatis transparan agar rapi di dokumen cetak.</span>' +
            '<button type="button" id="btn-ttd-clear" class="text-rose-600 font-bold hover:underline">Bersihkan</button>' +
          '</div>' +
        '</div>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-ttd-pad">Batal</button>' +
        '<button type="button" id="btn-ttd-save" class="btn-primary">Simpan TTD Digital</button>',
      onMount: function () {
        canvasEl = document.getElementById('ttd-pad-canvas');
        if (!canvasEl) return;
        ctx = canvasEl.getContext('2d');
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        function getPoint(ev) {
          var rect = canvasEl.getBoundingClientRect();
          return {
            x: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * canvasEl.width,
            y: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * canvasEl.height
          };
        }

        canvasEl.addEventListener('pointerdown', function (ev) {
          ev.preventDefault();
          drawing = true;
          hasStroke = true;
          var pt = getPoint(ev);
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y);
          if (canvasEl.setPointerCapture) canvasEl.setPointerCapture(ev.pointerId);
        });

        canvasEl.addEventListener('pointermove', function (ev) {
          if (!drawing) return;
          ev.preventDefault();
          var pt = getPoint(ev);
          ctx.lineTo(pt.x, pt.y);
          ctx.stroke();
        });

        function endDraw() { drawing = false; }
        canvasEl.addEventListener('pointerup', endDraw);
        canvasEl.addEventListener('pointercancel', endDraw);

        var clearBtn = document.getElementById('btn-ttd-clear');
        if (clearBtn) {
          clearBtn.addEventListener('click', function () {
            ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
            hasStroke = false;
          });
        }

        /* Potong kanvas 600x240 ke batas tinta tanda tangan saja (+ margin kecil
         * simetris). Tanpa ini, tanda tangan yang digoreskan tidak pas di tengah
         * kanvas akan tampak TIDAK center saat dicetak/di-export, walau kode
         * cetak & DOCX sudah men-center bingkai gambarnya. */
        function cropToInkBounds(sourceCanvas) {
          var sw = sourceCanvas.width, sh = sourceCanvas.height;
          var sctx = sourceCanvas.getContext('2d');
          var imgData;
          try {
            imgData = sctx.getImageData(0, 0, sw, sh).data;
          } catch (e) {
            return sourceCanvas;
          }
          var minX = sw, minY = sh, maxX = -1, maxY = -1;
          for (var y = 0; y < sh; y++) {
            for (var x = 0; x < sw; x++) {
              var alpha = imgData[(y * sw + x) * 4 + 3];
              if (alpha > 10) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
              }
            }
          }
          if (maxX < minX || maxY < minY) return sourceCanvas;

          var pad = 14;
          minX = Math.max(0, minX - pad);
          minY = Math.max(0, minY - pad);
          maxX = Math.min(sw - 1, maxX + pad);
          maxY = Math.min(sh - 1, maxY + pad);

          var cropW = maxX - minX + 1;
          var cropH = maxY - minY + 1;
          var out = document.createElement('canvas');
          out.width = cropW;
          out.height = cropH;
          var octx = out.getContext('2d');
          octx.drawImage(sourceCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
          return out;
        }

        var saveBtn = document.getElementById('btn-ttd-save');
        if (saveBtn) {
          saveBtn.addEventListener('click', function () {
            if (!hasStroke) {
              c.showToast('Silakan goreskan tanda tangan terlebih dahulu.', 'warning');
              return;
            }
            var finalCanvas = cropToInkBounds(canvasEl);
            var dataUrl = finalCanvas.toDataURL('image/png');
            var base64 = dataUrl.split(',')[1] || '';
            c.withSubmitLock('save-ttd-' + assetKey, saveBtn, function () {
              return uploadAssetBase64(spec, base64, dataUrl, 'image/png').then(function () {
                l.closeModal('modal-ttd-pad');
              });
            });
          });
        }
      },
      onClose: function () {
        if (canvasEl) {
          canvasEl.width = 1;
          canvasEl.height = 1;
          canvasEl = null;
          ctx = null;
        }
      }
    });
  }

  function savePengaturanEntries(entries, btnEl, successMsg) {
    var c = Core();
    var settingsObj = {};
    for (var i = 0; i < entries.length; i++) {
      settingsObj[entries[i].key] = entries[i].value;
    }
    return c.withSubmitLock('save-pengaturan', btnEl, function () {
      return c.request('savePengaturan', {
        entries: entries,
        settings: settingsObj
      }, { scope: SCOPE, timeoutMs: 60000, noRetry: true }).then(function (res) {
        if (!res || !res.ok) {
          c.showToast((res && res.error && res.error.message) || 'Gagal menyimpan pengaturan.', 'error', 4200);
          return;
        }
        state.settings = Object.assign({}, state.settings, settingsObj);
        c.showToast(successMsg || 'Pengaturan berhasil disimpan.', 'success', 2800);
      });
    });
  }

  /* ========================================================================
   * TAB 4: LOG AKTIVITAS & ANALITIK KUNJUNGAN PORTAL
   * ======================================================================== */
  function loadLogsAndAnalytics(showToastOnDone) {
    var c = Core();
    if (!state.session || state.isLogsLoading) return Promise.resolve();
    state.isLogsLoading = true;
    // limit: 10 => Tab Log hanya menampilkan 10 log aktivitas terbaru (sesuai kebijakan).
    // includeKunjunganStats: true => backend WAJIB diminta mengirim analitik kunjungan;
    // tanpa flag ini backend TIDAK PERNAH mengembalikan kunjunganStats (lihat handleGetLogs),
    // sehingga panel Analitik Kunjungan sebelumnya tidak pernah terisi data yang benar.
    return c.request('getLogs', { limit: 10, includeKunjunganStats: true }, { scope: SCOPE, timeoutMs: 30000 })
      .then(function (res) {
        if (res && res.ok && res.data) {
          state.logsList = res.data.logs || res.data.logAktivitas || [];
          state.kunjunganStats = res.data.kunjunganStats || state.kunjunganStats || null;
          state.logsLoadedOnce = true;
          if (state.activeTab === 'log') renderActiveTab();
          if (showToastOnDone) c.showToast('Log aktivitas berhasil diperbarui.', 'success', 2200);
        }
      })
      .finally(function () {
        state.isLogsLoading = false;
      });
  }

  /* Log_Aktivitas hanya menyimpan Actor_ID (kode guru), bukan nama \u2014 sebelumnya
   * kolom "Aktor" di tabel log menampilkan kode ID mentah. Fungsi ini menelusuri
   * state.guruList untuk menampilkan NAMA GURU, dengan fallback ke ID jika guru
   * tidak ditemukan (mis. akun sudah dihapus) atau aktor adalah sistem. */
  function resolveActorName(actorId) {
    var id = String(actorId || '').trim();
    if (!id) return '-';
    if (id.toUpperCase() === 'SYSTEM' || id.toUpperCase() === 'KETUA') return id;
    var guru = state.guruList.find(function (g) {
      return String(getField(g, ['ID_Guru', 'idGuru'], '')) === id;
    });
    if (!guru) return id;
    return getField(guru, ['Nama_Gelar', 'namaGelar'], id);
  }

  function renderTabLog(main) {
    var c = Core();
    var l = Layout();

    var modulsSet = {};
    for (var m = 0; m < state.logsList.length; m++) {
      var mod = getField(state.logsList[m], ['Modul', 'modul'], '');
      if (mod) modulsSet[mod] = true;
    }
    var modulKeys = Object.keys(modulsSet).sort();

    var q = state.logSearch.trim().toLowerCase();
    var filteredLogs = state.logsList.filter(function (row) {
      var mod = getField(row, ['Modul', 'modul'], '');
      if (state.logModulFilter !== 'ALL' && mod !== state.logModulFilter) return false;
      if (!q) return true;
      var hay = (
        mod + ' ' +
        getField(row, ['Aksi', 'aksi'], '') + ' ' +
        getField(row, ['Ringkasan', 'ringkasan'], '') + ' ' +
        resolveActorName(getField(row, ['Actor_ID', 'actorId'], '')) + ' ' +
        getField(row, ['Target_ID', 'targetId'], '')
      ).toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    // Analitik Kunjungan: 5 kunjungan terbaru PER halaman/modul (dari kunjunganStats
    // backend; jika backend lama belum mengirimnya, dikelompokkan ulang di sini
    // sebagai pengaman agar tampilan tetap benar).
    var kStats = state.kunjunganStats || { totalKunjungan: 0, uniquePengunjung: 0, perModul: {}, terbaru: [] };
    var visitByModGrouped = {};
    for (var v = 0; v < (kStats.terbaru || []).length; v++) {
      var row0 = kStats.terbaru[v];
      var hm = getField(row0, ['Halaman_Modul', 'halamanModul'], 'portal');
      if (!visitByModGrouped[hm]) visitByModGrouped[hm] = [];
      if (visitByModGrouped[hm].length < 5) visitByModGrouped[hm].push(row0);
    }
    var modulGroupKeys = Object.keys(visitByModGrouped).sort();
    var kunjunganPanelHtml = modulGroupKeys.length === 0
      ? '<div class="text-xs text-slate-400 py-2">Belum ada kunjungan tercatat.</div>'
      : '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">' +
        modulGroupKeys.map(function (modKey) {
          var rowsForMod = visitByModGrouped[modKey];
          var totalForMod = (kStats.perModul && kStats.perModul[modKey]) || rowsForMod.length;
          var itemsHtml = rowsForMod.map(function (r) {
            var nmv = getField(r, ['Nama_Gelar', 'namaGelar', 'Nama_Guru', 'namaGuru'], 'Guru');
            var wktv = c.formatTanggalWIB(getField(r, ['Waktu_WIB', 'waktuWIB'], ''), { shortMonth: true, withTime: true });
            return '<div class="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-100 last:border-0">' +
              '<span class="truncate text-slate-700">' + c.escapeHtml(nmv) + '</span>' +
              '<span class="shrink-0 text-slate-400">' + c.escapeHtml(wktv) + '</span>' +
            '</div>';
          }).join('');
          return '<div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-3">' +
            '<div class="flex items-center justify-between mb-1.5">' +
              '<span class="badge badge-blue text-[10px]">' + c.escapeHtml(modKey) + '</span>' +
              '<span class="text-[10px] text-slate-400">' + totalForMod + ' total</span>' +
            '</div>' +
            itemsHtml +
          '</div>';
        }).join('') +
        '</div>';

    var rowsHtml = filteredLogs.length === 0
      ? '<tr><td colspan="5" class="text-center py-6 text-xs text-slate-500">' + (state.isLogsLoading ? 'Memuat log aktivitas...' : 'Belum ada data log aktivitas yang cocok.') + '</td></tr>'
      : filteredLogs.slice(0, 10).map(function (row) {
          var wkt = c.formatTanggalWIB(getField(row, ['Waktu_WIB', 'waktuWIB'], ''), { shortMonth: true, withTime: true });
          var mod = getField(row, ['Modul', 'modul'], '-');
          var aksi = getField(row, ['Aksi', 'aksi'], '-');
          var actor = resolveActorName(getField(row, ['Actor_ID', 'actorId'], '-'));
          var ringkas = getField(row, ['Ringkasan', 'ringkasan'], '-');
          return (
            '<tr>' +
              '<td class="whitespace-nowrap text-[11px] text-slate-600">' + c.escapeHtml(wkt) + '</td>' +
              '<td><span class="badge badge-slate text-[10px]">' + c.escapeHtml(mod) + '</span></td>' +
              '<td class="text-xs font-bold text-slate-800 whitespace-nowrap">' + c.escapeHtml(aksi) + '</td>' +
              '<td class="text-xs text-slate-600 whitespace-nowrap">' + c.escapeHtml(actor) + '</td>' +
              '<td class="text-xs text-slate-700 break-words min-w-[200px]">' + c.escapeHtml(ringkas) + '</td>' +
            '</tr>'
          );
        }).join('');

    main.innerHTML =
      '<div class="flex flex-col gap-4">' +
        '<div class="flex items-center justify-between gap-2 flex-wrap">' +
          '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Log Aktivitas &amp; Analitik Kunjungan</h1>' +
          '<button type="button" id="btn-reload-logs" class="btn-secondary text-xs px-3.5 py-2 inline-flex items-center gap-1.5">' +
            l.getIcon('sync', 14) + '<span>Muat Ulang</span>' +
          '</button>' +
        '</div>' +

        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex items-center justify-between gap-2 flex-wrap mb-2">' +
            '<h2 class="text-sm font-extrabold text-slate-900">Analitik Kunjungan (5 Terbaru / Halaman)</h2>' +
            '<span class="badge badge-blue text-[11px]">' + kStats.totalKunjungan + ' Total • ' + kStats.uniquePengunjung + ' Guru Unik</span>' +
          '</div>' +
          kunjunganPanelHtml +
        '</section>' +

        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex items-center justify-between gap-2 flex-wrap mb-3">' +
            '<h2 class="text-sm font-extrabold text-slate-900">10 Log Aktivitas Terbaru</h2>' +
          '</div>' +
          '<div class="flex gap-2 flex-wrap mb-3">' +
            '<input id="log-search-input" type="search" class="input-field flex-1 min-w-[180px]" value="' + c.escapeHtml(state.logSearch) + '" placeholder="Cari aksi, aktor, target, atau ringkasan...">' +
            '<select id="log-modul-filter" class="select-field w-auto text-xs">' +
              '<option value="ALL">Semua Modul</option>' +
              modulKeys.map(function (k) {
                return '<option value="' + c.escapeHtml(k) + '"' + (state.logModulFilter === k ? ' selected' : '') + '>' + c.escapeHtml(k) + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
          '<div class="table-wrap overflow-x-auto">' +
            '<table class="data-table w-full">' +
              '<thead><tr><th>Waktu WIB</th><th>Modul</th><th>Aksi</th><th>Aktor</th><th>Ringkasan</th></tr></thead>' +
              '<tbody>' + rowsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</section>' +
      '</div>';

    var reloadBtn = document.getElementById('btn-reload-logs');
    if (reloadBtn) reloadBtn.addEventListener('click', function () { loadLogsAndAnalytics(true); });

    var searchEl = document.getElementById('log-search-input');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        state.logSearch = this.value;
        renderTabLog(main);
      });
    }

    var modEl = document.getElementById('log-modul-filter');
    if (modEl) {
      modEl.addEventListener('change', function () {
        state.logModulFilter = this.value;
        renderTabLog(main);
      });
    }
  }

  /* ------------------------------------------------------------------------
   * 6. BOOTSTRAP UTAMA HALAMAN (DOMContentLoaded)
   * ------------------------------------------------------------------------ */
  function initPengaturan() {
    var c = Core();
    var l = Layout();
    if (!c || !l) return;

    if (typeof c.registerServiceWorker === 'function') {
      c.registerServiceWorker();
    }

    // Cek Wall-Clock Idle Lock 5 menit sebelum render
    var existingSess = c.getSession(SCOPE);
    var wasIdleLocked = false;
    if (existingSess && c.isSessionIdleLocked(SCOPE)) {
      c.clearSession(SCOPE, { keepKunjungan: false });
      existingSess = null;
      wasIdleLocked = true;
    }
    state.session = existingSess;
    state.forceChangePw = !!(existingSess && existingSess.forceChangePassword);

    if (typeof c.onIdleLock === 'function') {
      c.onIdleLock(function (lockedScope) {
        if (lockedScope === SCOPE && state.session) {
          state.session = null;
          state.protectedAssets = {};
          l.closeAllModals();
          syncShellUi();
          renderLoginView(true);
        }
      });
    }

    syncShellUi();

    // Muat cache aset lokal cepat
    Promise.all([
      Promise.resolve(c.getPublicAssets ? c.getPublicAssets() : {}).catch(function () { return {}; }),
      Promise.resolve(c.getProtectedAssets ? c.getProtectedAssets(SCOPE) : {}).catch(function () { return {}; })
    ]).then(function (pair) {
      if (pair[0]) state.publicAssets = Object.assign({}, state.publicAssets, pair[0]);
      if (pair[1]) state.protectedAssets = Object.assign({}, state.protectedAssets, pair[1]);
      l.updateHeaderLogo(c.getAssetOrDefault(getMergedAssets(), 'logoSigma'));
    });

    if (!c.validateGasUrl().ok) {
      renderLoginView(false);
      return;
    }

    if (state.session) {
      c.startIdleMonitor(SCOPE);
      renderActiveTab();
      if (state.forceChangePw) {
        openForceChangePasswordModal();
      } else {
        loadScopeData(false, false);
      }
      return;
    }

    // Belum login -> ambil bootstrap publik (status aktivasi & daftar Ketua aktif)
    c.bootPublic({ force: false })
      .then(function (res) {
        applyPublicBootstrap(res);
      })
      .finally(function () {
        syncShellUi();
        renderLoginView(wasIdleLocked);
      });
  }

  document.addEventListener('DOMContentLoaded', initPengaturan);
})(window);
