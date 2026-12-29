/* ==========================================================================
 * SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2
 * Modul Ruang Pustaka (window.PustakaPage)
 * File: js/pages/pustaka.js
 *
 * Tanggung Jawab (Langkah 25 / Sesi 24):
 * 1. Login Seragam Pengurus Berizin (scope: "pustaka", includeBootstrap: true,
 *    rate-limit 2-lapis, wall-clock idle lock 5 menit via sessionStorage).
 * 2. Navigasi 4 slot responsif: Perangkat Ajar, Bank Soal, + Upload, Home.
 * 3. Pengelolaan Dokumen Pustaka:
 *    - Upload langsung ke Google Drive (guard <= 3 MB ketat pra-FileReader,
 *      bersihkan Base64 segera pasca-fetch, tanpa blind-retry).
 *    - Link Google Drive dengan auto-parser wajib non-null (parseDriveFileId).
 *    - Otomatis Tampil_Portal = TRUE, wajib Nama Pembuat & No. WA (auto-fill
 *      dari proyeksi Data_Guru terautentikasi urut A-Z + pencarian cepat).
 * 4. Dual aksi Pratinjau & Unduh Drive (tautan eksplisit <a target="_blank"
 *    rel="noopener noreferrer"> patuh iOS User-Gesture Rule).
 * 5. Edit Metadata & Hapus (deleteDokumen) khusus baris Sumber_Modul === "pustaka"
 *    dan Ref_ID kosong (tidak menyentuh arsip Sekretaris & tidak men-trash LINK_DRIVE).
 * ========================================================================== */

(function (global) {
  'use strict';

  var SCOPE = 'pustaka';
  var IDLE_LIMIT_MS = 5 * 60 * 1000; // 5 menit wall-clock idle lock
  var CLOCK_SKEW_TOLERANCE_MS = 60 * 1000;
  var MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB ketat pra-FileReader
  var SESSION_KEY = 'sigma_session_' + SCOPE;
  var LAST_ACTIVE_KEY = 'sigma_last_active_' + SCOPE;
  var CACHE_PUBLIC_KEY = 'pustaka_public_boot';
  var CACHE_SCOPE_KEY = 'pustaka_scope_data';

  var ALLOWED_TABS = ['perangkat', 'bank-soal', 'upload'];
  var KATEGORI_LIST = ['Perangkat Ajar', 'Bank Soal'];

  var ALLOWED_UPLOAD_EXT = [
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
    'jpg', 'jpeg', 'png', 'webp', 'zip'
  ];
  var BLOCKED_EXT = [
    'exe', 'msi', 'bat', 'cmd', 'sh', 'js', 'mjs', 'html',
    'htm', 'svg', 'php', 'apk', 'scr', 'ps1', 'vbs', 'jar'
  ];

  var state = {
    initialized: false,
    systemActivated: true,
    syncing: false,
    activeTab: 'perangkat',
    session: null,
    idleLockedReason: '',
    versions: {
      syncVersion: 0,
      settingsVersion: 0,
      publicAssetVersion: 0
    },
    pengaturan: {},
    pengurusList: [], // dari getPublicBootstrap (khusus login dropdown)
    guruList: [],     // proyeksi terautentikasi { idGuru, namaGelar, noWa }
    dokumen: [],      // daftar Perangkat Ajar & Bank Soal
    filters: {
      perangkatSearch: '',
      perangkatSort: 'newest', // newest | az
      bankSoalSearch: '',
      bankSoalSort: 'newest',
      onlyMine: false
    },
    uploadForm: {
      kategori: 'Perangkat Ajar',
      judul: '',
      deskripsi: '',
      sumberFile: 'UPLOAD', // UPLOAD | LINK_DRIVE
      driveUrl: '',
      parsedFileId: '',
      selectedFile: null,
      guruSearch: '',
      idGuruPembuat: '',
      namaPembuat: '',
      noWaPembuat: ''
    },
    loginForm: {
      idGuru: '',
      search: ''
    }
  };

  /* ------------------------------------------------------------------------
   * 1. ADAPTER AMAN window.AppCore & window.AppLayout + UTILITAS
   * ------------------------------------------------------------------------ */
  function getCore() {
    return global.AppCore || {};
  }

  function getLayout() {
    return global.AppLayout || {};
  }

  function esc(val) {
    var Core = getCore();
    if (typeof Core.escapeHtml === 'function') return Core.escapeHtml(val);
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toBool(val) {
    var Core = getCore();
    if (typeof Core.toBool === 'function') return Core.toBool(val);
    return val === true || val === 'TRUE' || val === 'true' || val === '1' || val === 1;
  }

  function safeParse(str, fallback) {
    var Core = getCore();
    if (typeof Core.safeJsonParse === 'function') return Core.safeJsonParse(str, fallback);
    if (str && typeof str === 'object') return str;
    try {
      return JSON.parse(String(str));
    } catch (_) {
      return fallback;
    }
  }

  function toast(msg, type) {
    var Core = getCore();
    if (typeof Core.showToast === 'function') Core.showToast(msg, type || 'info');
  }

  function playSound(kind) {
    var Core = getCore();
    if (typeof Core.playSound === 'function') Core.playSound(kind);
  }

  function icon(name, size) {
    var Layout = getLayout();
    if (typeof Layout.getIcon === 'function') return Layout.getIcon(name, size || 18);
    return '';
  }

  function parseDriveFileId(url) {
    var Core = getCore();
    if (typeof Core.parseDriveFileId === 'function') {
      return Core.parseDriveFileId(url) || '';
    }
    var raw = String(url || '').trim();
    if (!raw) return '';
    var m1 = raw.match(/\/d\/([a-zA-Z0-9_-]{15,})/);
    if (m1 && m1[1]) return m1[1];
    var m2 = raw.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
    if (m2 && m2[1]) return m2[1];
    if (/^[a-zA-Z0-9_-]{20,}$/.test(raw)) return raw;
    return '';
  }

  function formatWaUrl(raw, text) {
    var Core = getCore();
    if (typeof Core.formatWhatsAppUrl === 'function') {
      return Core.formatWhatsAppUrl(raw, text || '');
    }
    var digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.charAt(0) === '0') digits = '62' + digits.slice(1);
    if (!/^62\d{8,13}$/.test(digits)) return '';
    return 'https://wa.me/' + digits + (text ? ('?text=' + encodeURIComponent(text)) : '');
  }

  function sanitizeFileName(name) {
    var Core = getCore();
    if (typeof Core.sanitizeFileName === 'function') return Core.sanitizeFileName(name);
    return String(name || 'dokumen')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 120);
  }

  function sortByNameAZ(list) {
    var Core = getCore();
    if (typeof Core.sortGuruAZ === 'function') return Core.sortGuruAZ(list.slice());
    return list.slice().sort(function (a, b) {
      var na = String(a.namaGelar || a.Nama_Gelar || '').trim();
      var nb = String(b.namaGelar || b.Nama_Gelar || '').trim();
      return na.localeCompare(nb, 'id', { sensitivity: 'base' });
    });
  }

  function formatTanggal(val) {
    var Core = getCore();
    if (!val) return '-';
    if (typeof Core.formatTanggalWIB === 'function') {
      return Core.formatTanggalWIB(val, { shortMonth: true });
    }
    return String(val).slice(0, 16).replace('T', ' ');
  }

  function formatBytes(bytes) {
    var n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return '-';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function generateRequestId(prefix) {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return (prefix || 'PST') + '-' + global.crypto.randomUUID();
    }
    return (prefix || 'PST') + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10).toUpperCase();
  }

  function getFileExtension(name) {
    var s = String(name || '').trim().toLowerCase();
    var idx = s.lastIndexOf('.');
    if (idx <= 0 || idx === s.length - 1) return '';
    return s.slice(idx + 1).replace(/[^a-z0-9]/g, '');
  }

  function validateUploadFile(file) {
    if (!file) return { ok: false, message: 'Pilih berkas terlebih dahulu.' };
    if (file.size <= 0) return { ok: false, message: 'Berkas kosong (0 B) tidak dapat diunggah.' };

    var ext = getFileExtension(file.name);
    if (ext && BLOCKED_EXT.indexOf(ext) !== -1) {
      return { ok: false, message: 'Format berkas .' + ext + ' diblokir demi keamanan sistem.' };
    }
    if (ext && ALLOWED_UPLOAD_EXT.indexOf(ext) === -1) {
      return {
        ok: false,
        message: 'Format .' + ext + ' belum didukung. Gunakan PDF, DOCX, XLSX, PPTX, JPG, PNG, WEBP, atau ZIP.'
      };
    }
    // Guard ketat <= 3 MB sebelum FileReader.readAsDataURL()
    if (file.size > MAX_UPLOAD_BYTES) {
      return {
        ok: false,
        tooLarge: true,
        message: 'Ukuran berkas ' + formatBytes(file.size) + ' melebihi batas unggah langsung 3 MB. Unggah ke Google Drive Anda terlebih dahulu lalu tempel tautannya pada mode Link Google Drive.'
      };
    }
    return { ok: true };
  }

  function withSubmitLock(lockKey, btnEl, fn) {
    var Core = getCore();
    if (typeof Core.withSubmitLock === 'function') {
      return Core.withSubmitLock(lockKey, btnEl, fn);
    }
    if (btnEl) btnEl.disabled = true;
    return Promise.resolve().then(fn).finally(function () {
      if (btnEl) btnEl.disabled = false;
    });
  }

  function buildDrivePreviewUrl(fileId) {
    if (!fileId) return '';
    return 'https://drive.google.com/file/d/' + encodeURIComponent(fileId) + '/view';
  }

  function buildDriveDownloadUrl(fileId) {
    if (!fileId) return '';
    return 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(fileId);
  }

  /* ------------------------------------------------------------------------
   * 2. MANAJEMEN SESI & WALL-CLOCK IDLE LOCK 5 MENIT (sessionStorage)
   * ------------------------------------------------------------------------ */
  function readStoredSession() {
    var Core = getCore();
    if (typeof Core.getSession === 'function') {
      var coreSes = Core.getSession(SCOPE);
      if (coreSes && coreSes.token) return coreSes;
    }
    try {
      var raw = global.sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var parsed = safeParse(raw, null);
      return (parsed && parsed.token) ? parsed : null;
    } catch (_) {
      return state.session;
    }
  }

  function writeStoredSession(sessionObj) {
    state.session = sessionObj;
    var Core = getCore();
    if (typeof Core.setSession === 'function') {
      Core.setSession(SCOPE, sessionObj);
    } else {
      try {
        global.sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionObj));
      } catch (_) {}
    }
    touchSessionActivity();
  }

  function touchSessionActivity() {
    if (!state.session || !state.session.token) return;
    var Core = getCore();
    if (typeof Core.touchActivity === 'function') {
      Core.touchActivity(SCOPE);
    }
    try {
      global.sessionStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
    } catch (_) {}
  }

  function clearStoredSession(reason) {
    var prevUid = state.session && (state.session.uid || state.session.idGuru || '');
    state.session = null;
    state.idleLockedReason = reason || '';

    var Core = getCore();
    if (typeof Core.logout === 'function') {
      try { Core.logout(SCOPE, { actorUid: prevUid }); } catch (_) {}
    } else if (typeof Core.clearSession === 'function') {
      try { Core.clearSession(SCOPE); } catch (_) {}
    }
    if (typeof Core.clearProtectedAssets === 'function') {
      try { Core.clearProtectedAssets(); } catch (_) {}
    }
    try {
      global.sessionStorage.removeItem(SESSION_KEY);
      global.sessionStorage.removeItem(LAST_ACTIVE_KEY);
    } catch (_) {}
  }

  function isSessionIdleExpired() {
    var ses = readStoredSession();
    if (!ses || !ses.token) return false;

    var Core = getCore();
    if (typeof Core.checkIdleLock === 'function') {
      var res = Core.checkIdleLock(SCOPE);
      if (res === true || (res && res.expired)) return true;
    }

    try {
      var rawTs = global.sessionStorage.getItem(LAST_ACTIVE_KEY);
      if (!rawTs) return false;
      var lastActivityAt = Number(rawTs);
      if (!Number.isFinite(lastActivityAt)) return false;
      var now = Date.now();
      return (now - lastActivityAt >= IDLE_LIMIT_MS) || (lastActivityAt - now > CLOCK_SKEW_TOLERANCE_MS);
    } catch (_) {
      return false;
    }
  }

  function enforceIdleCheck() {
    if (state.session && isSessionIdleExpired()) {
      clearStoredSession('Sesi Ruang Pustaka dikunci otomatis karena tidak ada aktivitas selama 5 menit.');
      closeAnyOpenModal();
      updateNavigationUi();
      renderMainView();
      toast('Sesi dikunci otomatis (idle 5 menit). Silakan masuk kembali.', 'warning');
      return true;
    }
    return false;
  }

  function closeAnyOpenModal() {
    var Layout = getLayout();
    if (typeof Layout.closeAllModals === 'function') {
      Layout.closeAllModals();
    } else if (typeof Layout.closeModal === 'function') {
      Layout.closeModal('pst-modal-edit');
      Layout.closeModal('pst-modal-delete');
      Layout.closeModal('pst-modal-detail');
    }
  }

  /* ------------------------------------------------------------------------
   * 3. NORMALISASI DATA KANONIS
   * ------------------------------------------------------------------------ */
  function normalizePengurus(raw) {
    var r = raw || {};
    var modsRaw = r.allowedModules !== undefined ? r.allowedModules : (r.Allowed_Modules !== undefined ? r.Allowed_Modules : []);
    var mods = Array.isArray(modsRaw) ? modsRaw : safeParse(modsRaw, []);
    if (!Array.isArray(mods)) mods = [];
    return {
      idGuru: String(r.idGuru || r.ID_Guru || '').trim(),
      namaGelar: String(r.namaGelar || r.Nama_Gelar || '').trim(),
      jabatan: String(r.jabatan || r.Jabatan || 'Pengurus').trim(),
      allowedModules: mods.map(function (m) { return String(m || '').trim().toLowerCase(); })
    };
  }

  function isPengurusEligibleForPustaka(p) {
    if (!p || !p.idGuru) return false;
    var jab = String(p.jabatan || '').trim().toLowerCase();
    if (jab === 'ketua') return true;
    if (jab === 'anggota') return false;
    return p.allowedModules.indexOf(SCOPE) !== -1;
  }

  function normalizeGuruProyeksi(raw) {
    var r = raw || {};
    return {
      idGuru: String(r.idGuru || r.ID_Guru || '').trim(),
      namaGelar: String(r.namaGelar || r.Nama_Gelar || '').trim(),
      noWa: String(r.noWa || r.No_WA || r.no_wa || '').trim()
    };
  }

  function normalizeDokumen(raw) {
    var r = raw || {};
    var kategoriRaw = String(r.Kategori || r.kategori || 'Perangkat Ajar').trim();
    var sumberFile = String(r.Sumber_File || r.sumberFile || 'UPLOAD').trim().toUpperCase();
    var sumberModul = String(r.Sumber_Modul || r.sumberModul || 'pustaka').trim().toLowerCase();
    return {
      ID_Dokumen: String(r.ID_Dokumen || r.idDokumen || r.id || '').trim(),
      Kategori: kategoriRaw,
      Judul: String(r.Judul || r.judul || '').trim(),
      Deskripsi: String(r.Deskripsi || r.deskripsi || '').trim(),
      Nama_Pembuat: String(r.Nama_Pembuat || r.namaPembuat || '').trim(),
      No_WA_Pembuat: String(r.No_WA_Pembuat || r.noWaPembuat || '').trim(),
      ID_Guru_Pembuat: String(r.ID_Guru_Pembuat || r.idGuruPembuat || '').trim(),
      Sumber_File: sumberFile,
      File_ID_Drive: String(r.File_ID_Drive || r.fileIdDrive || '').trim(),
      Ukuran_Byte: Number(r.Ukuran_Byte || r.ukuranByte || 0) || 0,
      Tampil_Portal: toBool(r.Tampil_Portal !== undefined ? r.Tampil_Portal : (r.tampilPortal !== undefined ? r.tampilPortal : true)),
      Sumber_Modul: sumberModul,
      Ref_ID: String(r.Ref_ID || r.refId || '').trim(),
      Actor_ID: String(r.Actor_ID || r.actorId || '').trim(),
      Created_At: String(r.Created_At || r.createdAt || '').trim(),
      Updated_At: String(r.Updated_At || r.updatedAt || r.Created_At || r.createdAt || '').trim()
    };
  }

  function isPustakaDoc(doc) {
    return doc && (doc.Kategori === 'Perangkat Ajar' || doc.Kategori === 'Bank Soal');
  }

  function canModifyDoc(doc) {
    if (!doc) return false;
    return doc.Sumber_Modul === 'pustaka' && !doc.Ref_ID;
  }

  function applyPublicData(data) {
    if (!data || typeof data !== 'object') return;
    var Core = getCore();
    var Layout = getLayout();

    if (data.systemActivated !== undefined) {
      state.systemActivated = toBool(data.systemActivated);
    }
    if (data.versions && typeof data.versions === 'object') {
      state.versions = Object.assign({}, state.versions, data.versions);
    }
    var rawPengurus = data.pengurusList || data.pengurus || [];
    if (Array.isArray(rawPengurus)) {
      state.pengurusList = sortByNameAZ(
        rawPengurus.map(normalizePengurus).filter(isPengurusEligibleForPustaka)
      );
    }
    if (data.publicAssets && typeof data.publicAssets === 'object') {
      if (typeof Core.savePublicAssets === 'function') {
        Core.savePublicAssets(data.publicAssets, state.versions.publicAssetVersion || 0);
      }
      if (data.publicAssets.logoSigma && typeof Layout.updateHeaderLogo === 'function') {
        Layout.updateHeaderLogo(data.publicAssets.logoSigma);
      }
    }
    if (typeof Core.cacheSet === 'function') {
      Core.cacheSet(CACHE_PUBLIC_KEY, {
        systemActivated: state.systemActivated,
        versions: state.versions,
        pengurusList: state.pengurusList,
        savedAt: Date.now()
      });
    }
  }

  function applyScopeData(data) {
    if (!data || typeof data !== 'object') return;
    var Core = getCore();

    if (data.versions && typeof data.versions === 'object') {
      state.versions = Object.assign({}, state.versions, data.versions);
    } else {
      if (data.syncVersion !== undefined) state.versions.syncVersion = Number(data.syncVersion) || state.versions.syncVersion;
      if (data.settingsVersion !== undefined) state.versions.settingsVersion = Number(data.settingsVersion) || state.versions.settingsVersion;
    }

    if (data.pengaturan && typeof data.pengaturan === 'object') {
      state.pengaturan = Object.assign({}, state.pengaturan, data.pengaturan);
    }

    var rawGuru = data.guruList || data.dataGuru || data.Data_Guru || data.guru;
    if (Array.isArray(rawGuru)) {
      state.guruList = sortByNameAZ(
        rawGuru.map(normalizeGuruProyeksi).filter(function (g) { return g.idGuru && g.namaGelar; })
      );
    }

    var rawDok = data.dokumen || data.Dokumen || data.dokumenList || data.pustakaList;
    if (Array.isArray(rawDok)) {
      state.dokumen = rawDok.map(normalizeDokumen).filter(function (d) {
        return d.ID_Dokumen && isPustakaDoc(d);
      });
    }

    // Auto-prefill pembuat saat login jika form masih kosong
    if (state.session && !state.uploadForm.idGuruPembuat && !state.uploadForm.namaPembuat) {
      var myId = state.session.uid || state.session.idGuru || '';
      var matched = findGuruById(myId);
      if (matched) {
        state.uploadForm.idGuruPembuat = matched.idGuru;
        state.uploadForm.namaPembuat = matched.namaGelar;
        state.uploadForm.noWaPembuat = matched.noWa;
      } else if (state.session.namaGelar) {
        state.uploadForm.namaPembuat = state.session.namaGelar;
      }
    }

    if (typeof Core.cacheSet === 'function') {
      Core.cacheSet(CACHE_SCOPE_KEY, {
        versions: state.versions,
        guruList: state.guruList,
        dokumen: state.dokumen,
        savedAt: Date.now()
      });
    }
  }

  function findGuruById(idGuru) {
    if (!idGuru) return null;
    for (var i = 0; i < state.guruList.length; i++) {
      if (state.guruList[i].idGuru === idGuru) return state.guruList[i];
    }
    return null;
  }

  function findDocById(idDokumen) {
    if (!idDokumen) return null;
    for (var i = 0; i < state.dokumen.length; i++) {
      if (state.dokumen[i].ID_Dokumen === idDokumen) return state.dokumen[i];
    }
    return null;
  }

  /* ------------------------------------------------------------------------
   * 4. KOMUNIKASI API (PUBLIC BOOTSTRAP, LOGIN, SCOPE BOOTSTRAP, SYNC DELTA)
   * ------------------------------------------------------------------------ */
  function handleApiErrorCode(errObj, fallbackMsg) {
    var code = errObj && errObj.code ? String(errObj.code) : '';
    var msg = (errObj && errObj.message) || fallbackMsg || 'Terjadi kesalahan saat menghubungi server.';

    if (code === 'AUTH_EXPIRED' || code === 'AUTH_INVALID' || code === 'FORBIDDEN_SCOPE' || code === 'FORBIDDEN_ROLE') {
      if (state.session) {
        clearStoredSession(msg);
        closeAnyOpenModal();
        updateNavigationUi();
        renderMainView();
      }
      toast(msg, 'warning');
      return true;
    }
    if (code === 'SYSTEM_NOT_ACTIVATED') {
      state.systemActivated = false;
      clearStoredSession('');
      updateNavigationUi();
      renderMainView();
      toast('Sistem belum diaktifkan oleh Ketua di menu Pengaturan.', 'warning');
      return true;
    }
    if (code === 'RATE_LIMITED') {
      var retrySec = errObj && Number(errObj.retryAfterSec || 0);
      var suffix = retrySec > 0 ? (' Coba lagi dalam ' + Math.ceil(retrySec / 60) + ' menit.') : '';
      toast(msg + suffix, 'error');
      return true;
    }
    toast(msg, 'error');
    return false;
  }

  function fetchPublicBootstrap(silent) {
    var Core = getCore();
    var req = typeof Core.bootPublic === 'function'
      ? Core.bootPublic()
      : Core.request('getPublicBootstrap', {
          publicAssetVersion: state.versions.publicAssetVersion || 0
        });

    return req.then(function (res) {
      if (res && res.ok && res.data) {
        applyPublicData(res.data);
        renderMainView();
      } else if (!silent && res && res.error) {
        handleApiErrorCode(res.error, 'Gagal memuat daftar pengurus.');
      }
      return res;
    }).catch(function () {
      if (!silent) toast('Koneksi terputus. Menampilkan data tersimpan.', 'warning');
      return { ok: false };
    });
  }

  function fetchScopeBootstrap(opts) {
    var o = opts || {};
    var Core = getCore();
    if (!state.session || !state.session.token) return Promise.resolve({ ok: false });
    if (state.syncing && !o.force) return Promise.resolve({ ok: true, skipped: true });

    state.syncing = true;
    var action = o.delta && state.versions.syncVersion > 0 ? 'syncDelta' : 'getScopeBootstrap';
    var payload = {
      scope: SCOPE,
      token: state.session.token,
      syncVersion: state.versions.syncVersion || 0,
      settingsVersion: state.versions.settingsVersion || 0,
      publicAssetVersion: state.versions.publicAssetVersion || 0
    };

    return Core.request(action, payload).then(function (res) {
      state.syncing = false;
      if (res && res.ok) {
        if (res.data) {
          if (res.data.changed === false && action === 'syncDelta') {
            if (!o.silent) toast('Data Ruang Pustaka sudah paling mutakhir.', 'success');
          } else {
            applyScopeData(res.data);
            renderMainView();
            if (!o.silent) toast('Data Ruang Pustaka berhasil disinkronkan.', 'success');
          }
        }
        return res;
      }
      if (!o.silent || (res && res.error && res.error.code === 'AUTH_EXPIRED')) {
        handleApiErrorCode(res && res.error, 'Gagal memuat data Ruang Pustaka.');
      }
      return res;
    }).catch(function () {
      state.syncing = false;
      if (!o.silent) toast('Gagal menyinkronkan data. Periksa koneksi internet Anda.', 'warning');
      return { ok: false };
    });
  }

  function performLogin(idGuru, password, btnEl) {
    var Core = getCore();
    if (!idGuru) {
      toast('Pilih nama pengurus yang berwenang terlebih dahulu.', 'warning');
      return;
    }
    if (!password || password.length < 4) {
      toast('Masukkan Kode Akses Pustaka terlebih dahulu.', 'warning');
      return;
    }

    withSubmitLock('pustaka-login', btnEl, function () {
      return Core.request('loginPengurus', {
        scope: SCOPE,
        idGuru: idGuru,
        ID_Guru: idGuru,
        password: password,
        includeBootstrap: true,
        publicAssetVersion: state.versions.publicAssetVersion || 0
      }, { noRetry: true }).then(function (res) {
        if (!res || !res.ok) {
          playSound('error');
          handleApiErrorCode(res && res.error, 'Kode Akses Pustaka salah atau tidak memiliki izin.');
          return;
        }

        var d = res.data || {};
        var token = d.token || d.sessionToken || '';
        if (!token) {
          toast('Token sesi tidak diterima dari server.', 'error');
          return;
        }

        var actor = d.actor || d.user || d.me || {};
        var matched = state.pengurusList.find(function (p) { return p.idGuru === idGuru; }) || {};
        writeStoredSession({
          scope: SCOPE,
          token: token,
          uid: actor.idGuru || actor.ID_Guru || idGuru,
          idGuru: actor.idGuru || actor.ID_Guru || idGuru,
          namaGelar: actor.namaGelar || actor.Nama_Gelar || matched.namaGelar || 'Pengurus Pustaka',
          jabatan: actor.jabatan || actor.Jabatan || matched.jabatan || 'Pengurus',
          exp: d.exp || 0
        });
        state.idleLockedReason = '';

        var bootPayload = d.bootstrap || d.scopeData || d;
        applyScopeData(bootPayload);

        playSound('success');
        toast('Selamat datang di Ruang Pustaka, ' + (state.session.namaGelar || '') + '.', 'success');
        updateNavigationUi();
        renderMainView();

        // Jika server belum menyertakan dokumen/guru pada login bootstrap, ambil langsung
        if (!Array.isArray(bootPayload.dokumen) && !Array.isArray(bootPayload.Dokumen)) {
          fetchScopeBootstrap({ silent: true, force: true });
        }
      }).catch(function () {
        playSound('error');
        toast('Tidak dapat terhubung ke server login. Periksa koneksi internet Anda.', 'error');
      });
    });
  }

  function handleLogout() {
    clearStoredSession('');
    closeAnyOpenModal();
    state.uploadForm.selectedFile = null;
    updateNavigationUi();
    renderMainView();
    toast('Anda telah keluar dari Ruang Pustaka.', 'info');
  }

  /* ------------------------------------------------------------------------
   * 5. SHELL, NAVIGASI 4 SLOT & ROUTER TAB
   * ------------------------------------------------------------------------ */
  function updateNavigationUi() {
    var Layout = getLayout();
    var isAuthed = !!(state.session && state.session.token);

    var navItems = isAuthed
      ? [
          {
            key: 'perangkat',
            label: 'Perangkat Ajar',
            mobileLabel: 'Perangkat',
            icon: 'book',
            onClick: function () { switchTab('perangkat'); }
          },
          {
            key: 'bank-soal',
            label: 'Bank Soal',
            mobileLabel: 'Bank Soal',
            icon: 'document',
            onClick: function () { switchTab('bank-soal'); }
          },
          {
            key: 'upload',
            label: '+ Upload Dokumen',
            mobileLabel: '+ Upload',
            icon: 'upload',
            onClick: function () { switchTab('upload'); }
          },
          {
            key: 'home',
            label: 'Beranda',
            mobileLabel: 'Home',
            icon: 'home',
            href: './index.html'
          }
        ]
      : [
          {
            key: 'home',
            label: 'Beranda',
            mobileLabel: 'Home',
            icon: 'home',
            href: './index.html'
          }
        ];

    if (typeof Layout.setHeaderConfig === 'function') {
      Layout.setHeaderConfig({
        headerAction: isAuthed
          ? {
              icon: 'logout',
              title: 'Keluar dari Ruang Pustaka',
              label: 'Keluar',
              onClick: handleLogout
            }
          : {
              icon: 'home',
              title: 'Kembali ke Beranda',
              label: 'Home',
              href: './index.html'
            },
        onManualSync: function () {
          if (isAuthed) {
            fetchScopeBootstrap({ force: true, delta: false, silent: false });
          } else {
            fetchPublicBootstrap(false);
          }
        }
      });
    }

    if (typeof Layout.setNavItems === 'function') {
      var footerHtml = isAuthed
        ? '<div style="padding:0.7rem 0.75rem;border-radius:0.95rem;background:rgba(255,255,255,0.07);margin-bottom:0.65rem;">' +
            '<div style="font-size:0.75rem;font-weight:700;color:#FFFFFF;" class="truncate">' + esc(state.session.namaGelar || 'Pengurus') + '</div>' +
            '<div style="font-size:0.68rem;color:#93C5FD;margin-top:2px;">' + esc(state.session.jabatan || 'Pustaka') + ' • Ruang Pustaka</div>' +
            '<button type="button" id="pst-sidebar-logout" style="margin-top:0.55rem;width:100%;padding:0.4rem 0.6rem;border-radius:0.65rem;background:rgba(244,63,94,0.18);color:#FDA4AF;font-size:0.72rem;font-weight:700;border:none;cursor:pointer;">Keluar Sesi</button>' +
          '</div>'
        : '<div style="padding:0.65rem 0.75rem;border-radius:0.9rem;background:rgba(255,255,255,0.06);margin-bottom:0.6rem;">' +
            '<div style="font-size:0.76rem;font-weight:700;color:#FFFFFF;">Ruang Pustaka</div>' +
            '<div style="font-size:0.68rem;color:#93C5FD;margin-top:2px;">Login Pengurus Berizin</div>' +
          '</div>';

      Layout.setNavItems(navItems, isAuthed ? state.activeTab : 'home', {
        sidebarFooterHtml: footerHtml
      });

      var sideLogout = document.getElementById('pst-sidebar-logout');
      if (sideLogout) {
        sideLogout.addEventListener('click', handleLogout);
      }
    }
  }

  function switchTab(tabKey) {
    if (enforceIdleCheck()) return;
    if (ALLOWED_TABS.indexOf(tabKey) === -1) tabKey = 'perangkat';
    state.activeTab = tabKey;
    touchSessionActivity();

    try {
      var url = new URL(global.location.href);
      url.searchParams.set('tab', tabKey);
      global.history.replaceState(null, '', url.pathname + url.search);
    } catch (_) {}

    updateNavigationUi();
    renderMainView();
  }

  function ensureWorkspaceContainer() {
    var mainEl = document.getElementById('app-main');
    if (!mainEl) return null;

    var banners = document.getElementById('system-banners-root');
    var ws = document.getElementById('pustaka-workspace');
    if (!ws) {
      mainEl.innerHTML = '';
      if (banners) mainEl.appendChild(banners);
      ws = document.createElement('div');
      ws.id = 'pustaka-workspace';
      ws.className = 'space-y-4';
      mainEl.appendChild(ws);
    }
    return ws;
  }

  function renderMainView() {
    var host = ensureWorkspaceContainer();
    if (!host) return;

    if (state.systemActivated === false) {
      host.innerHTML =
        '<div style="max-width:460px;margin:1.25rem auto 0;">' +
          '<div class="card-soft rounded-3xl bg-white border border-slate-200/80 p-6 text-center shadow-sm">' +
            '<div class="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 mx-auto mb-3 flex items-center justify-center">' +
              icon('lock', 24) +
            '</div>' +
            '<h1 class="text-base font-extrabold text-slate-900">Sistem Belum Diaktifkan</h1>' +
            '<p class="text-xs text-slate-500 mt-1.5 leading-relaxed">Ketua MGMP Matematika Rayon 2 belum menyelesaikan aktivasi awal di menu Pengaturan.</p>' +
            '<div class="flex items-center justify-center gap-2 mt-4 flex-wrap">' +
              '<a href="./index.html" class="btn-secondary text-xs">Beranda</a>' +
              '<a href="./pengaturan.html" class="btn-primary text-xs">Pengaturan</a>' +
            '</div>' +
          '</div>' +
        '</div>';
      return;
    }

    if (!state.session || !state.session.token) {
      renderLoginGate(host);
      return;
    }

    if (state.activeTab === 'upload') {
      renderUploadView(host);
      return;
    }

    var kategoriTarget = state.activeTab === 'bank-soal' ? 'Bank Soal' : 'Perangkat Ajar';
    renderCatalogView(host, kategoriTarget);
  }

  /* ------------------------------------------------------------------------
   * 6. TAMPILAN LOGIN SERAGAM PENGURUS BERIZIN
   * ------------------------------------------------------------------------ */
  function renderLoginGate(host) {
    var q = state.loginForm.search.trim().toLowerCase();
    var filtered = state.pengurusList.filter(function (p) {
      if (!q) return true;
      return (p.namaGelar + ' ' + p.jabatan).toLowerCase().indexOf(q) !== -1;
    });

    host.innerHTML =
      '<div style="max-width:460px;margin:1rem auto 0;">' +
        '<div class="card-soft rounded-3xl bg-white border border-slate-200/80 p-5 sm:p-6 shadow-sm space-y-4">' +
          '<div class="flex items-center gap-3">' +
            '<div class="w-12 h-12 rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">' +
              icon('book', 24) +
            '</div>' +
            '<div class="min-w-0">' +
              '<div class="text-[11px] font-bold text-blue-700 uppercase tracking-wide">Akses Pengurus</div>' +
              '<h1 class="text-lg font-extrabold text-slate-900 leading-tight">Ruang Pustaka SIGMA R-2</h1>' +
              '<p class="text-xs text-slate-500 mt-0.5">Kelola Perangkat Ajar &amp; Bank Soal Matematika Rayon 2.</p>' +
            '</div>' +
          '</div>' +

          (state.idleLockedReason
            ? '<div class="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-900 leading-relaxed">' +
                esc(state.idleLockedReason) +
              '</div>'
            : '') +

          '<form id="form-pst-login" class="space-y-3" novalidate>' +
            '<div>' +
              '<label class="form-label" for="pst-login-search">Cari Nama Pengurus</label>' +
              '<input id="pst-login-search" type="search" value="' + esc(state.loginForm.search) + '" placeholder="Ketik nama pengurus..." class="input-field text-xs">' +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="pst-login-guru">Pengurus Berizin (A–Z) <span class="text-rose-500">*</span></label>' +
              (state.pengurusList.length === 0
                ? '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">Daftar pengurus berizin Ruang Pustaka belum tersedia. Tekan tombol <strong>Sinkron</strong> atau atur izin modul di Pengaturan Ketua.</div>'
                : '<select id="pst-login-guru" class="select-field text-xs font-bold" required>' +
                    '<option value="">-- Pilih Nama Pengurus --</option>' +
                    filtered.map(function (p) {
                      var sel = p.idGuru === state.loginForm.idGuru ? ' selected' : '';
                      return '<option value="' + esc(p.idGuru) + '"' + sel + '>' + esc(p.namaGelar + ' — ' + p.jabatan) + '</option>';
                    }).join('') +
                  '</select>') +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="pst-login-pass">Kode Akses Pustaka <span class="text-rose-500">*</span></label>' +
              '<div class="relative">' +
                '<input id="pst-login-pass" type="password" autocomplete="current-password" placeholder="Masukkan Kode Akses Pustaka..." class="input-field text-xs pr-16" required>' +
                '<button type="button" id="btn-pst-toggle-pw" class="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg text-[11px] font-bold text-slate-500 hover:text-slate-800">Lihat</button>' +
              '</div>' +
            '</div>' +

            '<div class="flex items-center justify-between gap-2 pt-1">' +
              '<a href="./index.html" class="btn-secondary text-xs">Beranda</a>' +
              '<button type="submit" id="btn-pst-login" class="btn-primary text-xs"' + (state.pengurusList.length === 0 ? ' disabled' : '') + '>' +
                icon('lock', 15) + '<span>Masuk Ruang Pustaka</span>' +
              '</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</div>';

    var searchInp = host.querySelector('#pst-login-search');
    if (searchInp) {
      searchInp.addEventListener('input', function () {
        var pos = searchInp.selectionStart;
        state.loginForm.search = searchInp.value;
        renderLoginGate(host);
        var restored = host.querySelector('#pst-login-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var guruSel = host.querySelector('#pst-login-guru');
    if (guruSel) {
      guruSel.addEventListener('change', function () {
        state.loginForm.idGuru = guruSel.value;
      });
    }

    var togglePw = host.querySelector('#btn-pst-toggle-pw');
    var pwInp = host.querySelector('#pst-login-pass');
    if (togglePw && pwInp) {
      togglePw.addEventListener('click', function () {
        var isPwd = pwInp.type === 'password';
        pwInp.type = isPwd ? 'text' : 'password';
        togglePw.textContent = isPwd ? 'Sembunyi' : 'Lihat';
      });
    }

    var form = host.querySelector('#form-pst-login');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var idVal = guruSel ? guruSel.value : state.loginForm.idGuru;
        var pwVal = pwInp ? pwInp.value : '';
        performLogin(idVal, pwVal, host.querySelector('#btn-pst-login'));
      });
    }
  }

  /* ------------------------------------------------------------------------
   * 7. TAB KATALOG: PERANGKAT AJAR & BANK SOAL
   * ------------------------------------------------------------------------ */
  function getFilteredDocs(kategoriTarget) {
    var isBank = kategoriTarget === 'Bank Soal';
    var search = (isBank ? state.filters.bankSoalSearch : state.filters.perangkatSearch).trim().toLowerCase();
    var sortMode = isBank ? state.filters.bankSoalSort : state.filters.perangkatSort;
    var myUid = state.session ? (state.session.uid || state.session.idGuru || '') : '';

    var list = state.dokumen.filter(function (d) {
      if (d.Kategori !== kategoriTarget) return false;
      if (state.filters.onlyMine && myUid) {
        var matchCreator = (d.Actor_ID === myUid) || (d.ID_Guru_Pembuat === myUid);
        if (!matchCreator) return false;
      }
      if (!search) return true;
      var hay = (d.Judul + ' ' + d.Deskripsi + ' ' + d.Nama_Pembuat + ' ' + d.Sumber_File).toLowerCase();
      return hay.indexOf(search) !== -1;
    });

    list.sort(function (a, b) {
      if (sortMode === 'az') {
        return a.Judul.localeCompare(b.Judul, 'id', { sensitivity: 'base' });
      }
      var ta = String(a.Updated_At || a.Created_At || '');
      var tb = String(b.Updated_At || b.Created_At || '');
      return tb.localeCompare(ta);
    });
    return list;
  }

  function renderCatalogView(host, kategoriTarget) {
    var Layout = getLayout();
    var isBank = kategoriTarget === 'Bank Soal';
    var totalPerangkat = state.dokumen.filter(function (d) { return d.Kategori === 'Perangkat Ajar'; }).length;
    var totalBankSoal = state.dokumen.filter(function (d) { return d.Kategori === 'Bank Soal'; }).length;
    var docs = getFilteredDocs(kategoriTarget);
    var searchVal = isBank ? state.filters.bankSoalSearch : state.filters.perangkatSearch;
    var sortVal = isBank ? state.filters.bankSoalSort : state.filters.perangkatSort;

    host.innerHTML =
      '<div class="space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
            '<div class="min-w-0">' +
              '<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold mb-1.5">' +
                '<span>Ruang Pustaka • Tampil Otomatis di Portal SIGMA</span>' +
              '</div>' +
              '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">' + esc(kategoriTarget) + '</h1>' +
              '<p class="text-xs text-slate-500 mt-0.5">' +
                (isBank
                  ? 'Koleksi kisi-kisi, soal latihan, dan asesmen Matematika Rayon 2.'
                  : 'Koleksi modul ajar, ATP, LKPD, dan bahan tayang Matematika Rayon 2.') +
              '</p>' +
            '</div>' +
            '<div class="flex items-center gap-2 shrink-0 flex-wrap">' +
              '<button type="button" id="btn-pst-quick-upload" class="btn-primary text-xs">' +
                icon('upload', 15) + '<span>+ Upload ' + esc(kategoriTarget) + '</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mt-4">' +
            '<div class="rounded-2xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">' +
              '<div class="text-[11px] font-semibold text-slate-500">Perangkat Ajar</div>' +
              '<div class="text-lg font-extrabold text-slate-900 mt-0.5">' + totalPerangkat + '</div>' +
            '</div>' +
            '<div class="rounded-2xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">' +
              '<div class="text-[11px] font-semibold text-slate-500">Bank Soal</div>' +
              '<div class="text-lg font-extrabold text-slate-900 mt-0.5">' + totalBankSoal + '</div>' +
            '</div>' +
            '<div class="rounded-2xl bg-blue-50/70 border border-blue-200/80 px-3.5 py-2.5 col-span-2 sm:col-span-1">' +
              '<div class="text-[11px] font-semibold text-blue-700">Ditampilkan</div>' +
              '<div class="text-lg font-extrabold text-blue-900 mt-0.5">' + docs.length + ' Dokumen</div>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="rounded-3xl bg-white border border-slate-200/80 p-3.5 sm:p-4 shadow-sm">' +
          '<div class="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">' +
            '<div class="flex-1 min-w-0">' +
              '<input id="pst-cat-search" type="search" value="' + esc(searchVal) + '" placeholder="Cari judul, deskripsi, atau nama pembuat..." class="input-field text-xs">' +
            '</div>' +
            '<div class="flex items-center gap-2 flex-wrap">' +
              '<select id="pst-cat-sort" class="select-field text-xs font-bold" style="width:auto;min-width:130px;">' +
                '<option value="newest"' + (sortVal === 'newest' ? ' selected' : '') + '>Terbaru</option>' +
                '<option value="az"' + (sortVal === 'az' ? ' selected' : '') + '>Judul A–Z</option>' +
              '</select>' +
              '<label class="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer select-none">' +
                '<input id="pst-only-mine" type="checkbox"' + (state.filters.onlyMine ? ' checked' : '') + ' class="rounded">' +
                '<span>Unggahan Saya</span>' +
              '</label>' +
            '</div>' +
          '</div>' +
        '</div>' +

        (docs.length === 0
          ? (typeof Layout.renderEmptyState === 'function'
              ? Layout.renderEmptyState({
                  icon: isBank ? 'document' : 'book',
                  title: 'Belum Ada ' + kategoriTarget,
                  description: searchVal
                    ? 'Tidak ditemukan dokumen yang cocok dengan pencarian Anda.'
                    : 'Klik tombol + Upload untuk menambahkan ' + kategoriTarget + ' baru ke Ruang Pustaka & Portal SIGMA.'
                })
              : '<div class="rounded-3xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">Belum ada ' + esc(kategoriTarget) + '.</div>')
          : '<div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">' +
              docs.map(renderDocCard).join('') +
            '</div>') +
      '</div>';

    var btnQuickUp = host.querySelector('#btn-pst-quick-upload');
    if (btnQuickUp) {
      btnQuickUp.addEventListener('click', function () {
        state.uploadForm.kategori = kategoriTarget;
        switchTab('upload');
      });
    }

    var searchInp = host.querySelector('#pst-cat-search');
    if (searchInp) {
      searchInp.addEventListener('input', function () {
        var pos = searchInp.selectionStart;
        if (isBank) state.filters.bankSoalSearch = searchInp.value;
        else state.filters.perangkatSearch = searchInp.value;
        touchSessionActivity();
        renderCatalogView(host, kategoriTarget);
        var restored = host.querySelector('#pst-cat-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var sortSel = host.querySelector('#pst-cat-sort');
    if (sortSel) {
      sortSel.addEventListener('change', function () {
        if (isBank) state.filters.bankSoalSort = sortSel.value;
        else state.filters.perangkatSort = sortSel.value;
        touchSessionActivity();
        renderCatalogView(host, kategoriTarget);
      });
    }

    var mineChk = host.querySelector('#pst-only-mine');
    if (mineChk) {
      mineChk.addEventListener('change', function () {
        state.filters.onlyMine = mineChk.checked;
        touchSessionActivity();
        renderCatalogView(host, kategoriTarget);
      });
    }

    host.querySelectorAll('[data-pst-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (enforceIdleCheck()) return;
        touchSessionActivity();
        var doc = findDocById(btn.getAttribute('data-pst-edit'));
        if (doc) openEditDocModal(doc);
      });
    });

    host.querySelectorAll('[data-pst-delete]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (enforceIdleCheck()) return;
        touchSessionActivity();
        var doc = findDocById(btn.getAttribute('data-pst-delete'));
        if (doc) openDeleteConfirmModal(doc);
      });
    });
  }

  function renderDocCard(doc) {
    var previewUrl = buildDrivePreviewUrl(doc.File_ID_Drive);
    var downloadUrl = buildDriveDownloadUrl(doc.File_ID_Drive);
    var waUrl = formatWaUrl(doc.No_WA_Pembuat, 'Halo Bapak/Ibu ' + (doc.Nama_Pembuat || '') + ', izin bertanya mengenai dokumen "' + doc.Judul + '" di Ruang Pustaka SIGMA R-2.');
    var editable = canModifyDoc(doc);
    var isUpload = doc.Sumber_File === 'UPLOAD';

    return (
      '<article class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm flex flex-col justify-between gap-3 min-w-0">' +
        '<div class="space-y-2 min-w-0">' +
          '<div class="flex items-start justify-between gap-2">' +
            '<div class="flex items-center gap-1.5 flex-wrap">' +
              '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ' +
                (doc.Kategori === 'Bank Soal' ? 'bg-indigo-50 text-indigo-700' : 'bg-blue-50 text-blue-700') + '">' +
                esc(doc.Kategori) +
              '</span>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold ' +
                (isUpload ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700') + '">' +
                (isUpload ? ('Upload' + (doc.Ukuran_Byte > 0 ? ' • ' + esc(formatBytes(doc.Ukuran_Byte)) : '')) : 'Link Drive') +
              '</span>' +
              (!editable
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">Terkunci (' + esc(doc.Sumber_Modul) + ')</span>'
                : '') +
            '</div>' +
            '<span class="text-[10px] font-semibold text-slate-400 shrink-0">' + esc(formatTanggal(doc.Updated_At || doc.Created_At)) + '</span>' +
          '</div>' +

          '<h2 class="text-sm font-extrabold text-slate-900 leading-snug break-words">' + esc(doc.Judul) + '</h2>' +
          (doc.Deskripsi
            ? '<p class="text-xs text-slate-600 leading-relaxed break-words">' + esc(doc.Deskripsi) + '</p>'
            : '') +

          '<div class="rounded-2xl bg-slate-50 border border-slate-200/70 px-3 py-2 flex items-center justify-between gap-2">' +
            '<div class="min-w-0">' +
              '<div class="text-[10px] text-slate-400 font-semibold">Pembuat / Penyusun</div>' +
              '<div class="text-xs font-bold text-slate-800 truncate">' + esc(doc.Nama_Pembuat || '-') + '</div>' +
            '</div>' +
            (waUrl
              ? '<a href="' + esc(waUrl) + '" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition">' +
                  icon('whatsapp', 13) + '<span>WA</span>' +
                '</a>'
              : '') +
          '</div>' +
        '</div>' +

        '<div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">' +
          '<div class="flex items-center gap-1.5 flex-wrap">' +
            (previewUrl
              ? '<a href="' + esc(previewUrl) + '" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition">' +
                  icon('eye', 13) + '<span>Pratinjau</span>' +
                '</a>'
              : '') +
            (downloadUrl
              ? '<a href="' + esc(downloadUrl) + '" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 transition">' +
                  icon('download', 13) + '<span>Unduh</span>' +
                '</a>'
              : '') +
          '</div>' +

          (editable
            ? '<div class="flex items-center gap-1.5">' +
                '<button type="button" data-pst-edit="' + esc(doc.ID_Dokumen) + '" class="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold transition">Edit</button>' +
                '<button type="button" data-pst-delete="' + esc(doc.ID_Dokumen) + '" class="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold transition">Hapus</button>' +
              '</div>'
            : '') +
        '</div>' +
      '</article>'
    );
  }

  /* ------------------------------------------------------------------------
   * 8. TAB + UPLOAD DOKUMEN BARU (UPLOAD <= 3 MB / LINK GOOGLE DRIVE)
   * ------------------------------------------------------------------------ */
  function renderUploadView(host) {
    var f = state.uploadForm;
    var q = f.guruSearch.trim().toLowerCase();
    var guruFiltered = state.guruList.filter(function (g) {
      if (!q) return true;
      return (g.namaGelar + ' ' + g.noWa).toLowerCase().indexOf(q) !== -1;
    });
    var isUploadMode = f.sumberFile === 'UPLOAD';

    host.innerHTML =
      '<div class="max-w-3xl mx-auto space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold mb-1.5">' +
            '<span>Publikasi Langsung ke Portal SIGMA</span>' +
          '</div>' +
          '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Tambah Dokumen Pustaka</h1>' +
          '<p class="text-xs text-slate-500 mt-0.5">Unggah berkas langsung (&le; 3 MB) atau tautkan Link Google Drive untuk berkas berukuran lebih besar. Setiap dokumen Ruang Pustaka otomatis tampil di Portal SIGMA.</p>' +
        '</div>' +

        '<form id="form-pst-upload" class="space-y-4" novalidate>' +
          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-3">' +
            '<div class="text-xs font-extrabold text-slate-900">1. Detail Dokumen</div>' +

            '<div class="grid grid-cols-2 gap-2">' +
              KATEGORI_LIST.map(function (kat) {
                var active = f.kategori === kat;
                return (
                  '<button type="button" data-pst-kat="' + esc(kat) + '" class="rounded-2xl border p-3 text-center text-xs font-extrabold transition ' +
                    (active ? 'bg-blue-50 border-blue-500 text-blue-900 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50') + '">' +
                    esc(kat) +
                  '</button>'
                );
              }).join('') +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="pst-up-judul">Judul Dokumen <span class="text-rose-500">*</span></label>' +
              '<input id="pst-up-judul" type="text" maxlength="160" value="' + esc(f.judul) + '" placeholder="Contoh: Modul Ajar Teorema Pythagoras Kelas VIII" class="input-field text-xs" required>' +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="pst-up-desc">Deskripsi / Ringkasan Isi</label>' +
              '<textarea id="pst-up-desc" rows="3" maxlength="500" class="textarea-field text-xs" placeholder="Jelaskan jenjang kelas, semester, fase kurikulum, atau catatan penggunaan...">' + esc(f.deskripsi) + '</textarea>' +
            '</div>' +
          '</div>' +

          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-3">' +
            '<div class="text-xs font-extrabold text-slate-900">2. Metode Lampiran Berkas</div>' +

            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" data-pst-src="UPLOAD" class="rounded-2xl border p-3 text-left transition ' +
                (isUploadMode ? 'bg-emerald-50 border-emerald-500 text-emerald-900 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50') + '">' +
                '<div class="text-xs font-extrabold">Upload Langsung</div>' +
                '<div class="text-[11px] opacity-80 mt-0.5">Maks. 3 MB (PDF, Office, Gambar, ZIP)</div>' +
              '</button>' +
              '<button type="button" data-pst-src="LINK_DRIVE" class="rounded-2xl border p-3 text-left transition ' +
                (!isUploadMode ? 'bg-sky-50 border-sky-500 text-sky-900 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50') + '">' +
                '<div class="text-xs font-extrabold">Link Google Drive</div>' +
                '<div class="text-[11px] opacity-80 mt-0.5">Wajib untuk file &gt; 3 MB (pastikan akses publik/lihat)</div>' +
              '</button>' +
            '</div>' +

            (isUploadMode
              ? '<div class="space-y-2">' +
                  '<label class="form-label" for="pst-up-file">Pilih Berkas (&le; 3 MB) <span class="text-rose-500">*</span></label>' +
                  '<input id="pst-up-file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.zip" class="input-field text-xs">' +
                  '<p id="pst-up-file-hint" class="text-[11px] ' + (f.selectedFile ? 'font-bold text-emerald-700' : 'text-slate-500') + '">' +
                    (f.selectedFile
                      ? ('Siap diunggah: ' + esc(f.selectedFile.name) + ' (' + esc(formatBytes(f.selectedFile.size)) + ')')
                      : 'Pemeriksaan batas 3 MB dijalankan sebelum pembacaan file agar aman di HP.') +
                  '</p>' +
                '</div>'
              : '<div class="space-y-2">' +
                  '<label class="form-label" for="pst-up-drive-url">Tautan Google Drive <span class="text-rose-500">*</span></label>' +
                  '<input id="pst-up-drive-url" type="url" value="' + esc(f.driveUrl) + '" placeholder="https://drive.google.com/file/d/1AbC.../view?usp=sharing" class="input-field text-xs" required>' +
                  '<p id="pst-up-drive-hint" class="text-[11px] ' + (f.parsedFileId ? 'font-bold text-emerald-700' : 'text-slate-500') + '">' +
                    (f.parsedFileId
                      ? ('ID File Drive terdeteksi: ' + esc(f.parsedFileId))
                      : 'Pastikan berbagi tautan Google Drive diatur ke "Siapa saja yang memiliki link (Pelihat)".') +
                  '</p>' +
                '</div>') +
          '</div>' +

          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-3">' +
            '<div class="text-xs font-extrabold text-slate-900">3. Identitas Pembuat / Penyusun (Wajib)</div>' +

            '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
              '<div>' +
                '<label class="form-label" for="pst-guru-search">Cari Guru untuk Auto-Fill</label>' +
                '<input id="pst-guru-search" type="search" value="' + esc(f.guruSearch) + '" placeholder="Ketik nama guru..." class="input-field text-xs">' +
              '</div>' +
              '<div>' +
                '<label class="form-label" for="pst-guru-select">Pilih Guru (A–Z, Opsional)</label>' +
                '<select id="pst-guru-select" class="select-field text-xs font-bold">' +
                  '<option value="">-- Isi Manual / Pilih Guru --</option>' +
                  guruFiltered.map(function (g) {
                    var sel = g.idGuru === f.idGuruPembuat ? ' selected' : '';
                    return '<option value="' + esc(g.idGuru) + '"' + sel + '>' + esc(g.namaGelar) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
            '</div>' +

            '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
              '<div>' +
                '<label class="form-label" for="pst-up-nama">Nama Pembuat &amp; Gelar <span class="text-rose-500">*</span></label>' +
                '<input id="pst-up-nama" type="text" maxlength="120" value="' + esc(f.namaPembuat) + '" placeholder="Nama lengkap & gelar pembuat..." class="input-field text-xs" required>' +
              '</div>' +
              '<div>' +
                '<label class="form-label" for="pst-up-wa">Nomor WhatsApp Pembuat <span class="text-rose-500">*</span></label>' +
                '<input id="pst-up-wa" type="tel" maxlength="20" value="' + esc(f.noWaPembuat) + '" placeholder="Contoh: 081234567890" class="input-field text-xs font-mono" required>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
            '<div class="text-[11px] text-slate-500">Dokumen akan langsung dipublikasikan ke <strong>Portal SIGMA</strong> pada tab Dokumen.</div>' +
            '<div class="flex items-center gap-2 shrink-0">' +
              '<button type="button" id="btn-pst-reset-form" class="btn-secondary text-xs">Reset</button>' +
              '<button type="submit" id="btn-pst-submit-upload" class="btn-primary text-xs">' +
                icon('upload', 15) + '<span>Simpan &amp; Publikasikan</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</form>' +
      '</div>';

    bindUploadEvents(host);
  }

  function bindUploadEvents(host) {
    host.querySelectorAll('[data-pst-kat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.uploadForm.kategori = btn.getAttribute('data-pst-kat');
        touchSessionActivity();
        renderUploadView(host);
      });
    });

    host.querySelectorAll('[data-pst-src]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var nextSrc = btn.getAttribute('data-pst-src');
        if (nextSrc === state.uploadForm.sumberFile) return;
        state.uploadForm.sumberFile = nextSrc;
        touchSessionActivity();
        renderUploadView(host);
      });
    });

    var judulInp = host.querySelector('#pst-up-judul');
    if (judulInp) judulInp.addEventListener('input', function () { state.uploadForm.judul = judulInp.value; });

    var descInp = host.querySelector('#pst-up-desc');
    if (descInp) descInp.addEventListener('input', function () { state.uploadForm.deskripsi = descInp.value; });

    var fileInp = host.querySelector('#pst-up-file');
    var fileHint = host.querySelector('#pst-up-file-hint');
    if (fileInp) {
      fileInp.addEventListener('change', function () {
        touchSessionActivity();
        var file = fileInp.files && fileInp.files[0];
        if (!file) {
          state.uploadForm.selectedFile = null;
          return;
        }
        var check = validateUploadFile(file);
        if (!check.ok) {
          fileInp.value = '';
          state.uploadForm.selectedFile = null;
          toast(check.message, 'warning');
          if (fileHint) {
            fileHint.textContent = check.message;
            fileHint.className = 'text-[11px] font-bold text-rose-600';
          }
          if (check.tooLarge) {
            state.uploadForm.sumberFile = 'LINK_DRIVE';
            renderUploadView(host);
          }
          return;
        }
        state.uploadForm.selectedFile = file;
        if (fileHint) {
          fileHint.textContent = 'Siap diunggah: ' + file.name + ' (' + formatBytes(file.size) + ')';
          fileHint.className = 'text-[11px] font-bold text-emerald-700';
        }
      });
    }

    var driveInp = host.querySelector('#pst-up-drive-url');
    var driveHint = host.querySelector('#pst-up-drive-hint');
    if (driveInp) {
      driveInp.addEventListener('input', function () {
        state.uploadForm.driveUrl = driveInp.value;
        var parsedId = parseDriveFileId(driveInp.value);
        state.uploadForm.parsedFileId = parsedId;
        if (driveHint) {
          if (!driveInp.value.trim()) {
            driveHint.textContent = 'Pastikan berbagi tautan Google Drive diatur ke "Siapa saja yang memiliki link (Pelihat)".';
            driveHint.className = 'text-[11px] text-slate-500';
          } else if (parsedId) {
            driveHint.textContent = 'ID File Drive terdeteksi: ' + parsedId;
            driveHint.className = 'text-[11px] font-bold text-emerald-700';
          } else {
            driveHint.textContent = 'Tautan Google Drive tidak valid. Salin tautan dari tombol Bagikan Google Drive.';
            driveHint.className = 'text-[11px] font-bold text-rose-600';
          }
        }
      });
    }

    var guruSearch = host.querySelector('#pst-guru-search');
    if (guruSearch) {
      guruSearch.addEventListener('input', function () {
        var pos = guruSearch.selectionStart;
        state.uploadForm.guruSearch = guruSearch.value;
        renderUploadView(host);
        var restored = host.querySelector('#pst-guru-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var guruSel = host.querySelector('#pst-guru-select');
    if (guruSel) {
      guruSel.addEventListener('change', function () {
        var id = guruSel.value;
        state.uploadForm.idGuruPembuat = id;
        var matched = findGuruById(id);
        if (matched) {
          state.uploadForm.namaPembuat = matched.namaGelar;
          if (matched.noWa) state.uploadForm.noWaPembuat = matched.noWa;
        }
        renderUploadView(host);
      });
    }

    var namaInp = host.querySelector('#pst-up-nama');
    if (namaInp) namaInp.addEventListener('input', function () { state.uploadForm.namaPembuat = namaInp.value; });

    var waInp = host.querySelector('#pst-up-wa');
    if (waInp) waInp.addEventListener('input', function () { state.uploadForm.noWaPembuat = waInp.value; });

    var btnReset = host.querySelector('#btn-pst-reset-form');
    if (btnReset) {
      btnReset.addEventListener('click', function () {
        resetUploadForm(state.uploadForm.kategori);
        renderUploadView(host);
      });
    }

    var form = host.querySelector('#form-pst-upload');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (enforceIdleCheck()) return;
        touchSessionActivity();
        handleSubmitNewDoc(host.querySelector('#btn-pst-submit-upload'));
      });
    }
  }

  function resetUploadForm(keepKategori) {
    state.uploadForm = {
      kategori: keepKategori || 'Perangkat Ajar',
      judul: '',
      deskripsi: '',
      sumberFile: 'UPLOAD',
      driveUrl: '',
      parsedFileId: '',
      selectedFile: null,
      guruSearch: '',
      idGuruPembuat: state.uploadForm.idGuruPembuat || '',
      namaPembuat: state.uploadForm.namaPembuat || '',
      noWaPembuat: state.uploadForm.noWaPembuat || ''
    };
  }

  function readFileAsBase64Safe(file) {
    return new Promise(function (resolve, reject) {
      var check = validateUploadFile(file);
      if (!check.ok) {
        reject(new Error(check.message));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        var idx = dataUrl.indexOf(',');
        resolve({
          base64: idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl,
          fileName: sanitizeFileName(file.name || 'dokumen_pustaka'),
          mimeType: file.type || 'application/octet-stream',
          fileSize: file.size || 0
        });
      };
      reader.onerror = function () {
        reject(new Error('Gagal membaca berkas dari perangkat Anda.'));
      };
      reader.readAsDataURL(file);
    });
  }

  function handleSubmitNewDoc(submitBtn) {
    var Core = getCore();
    var f = state.uploadForm;

    var judul = f.judul.trim();
    var namaPembuat = f.namaPembuat.trim();
    var noWa = f.noWaPembuat.trim();

    if (judul.length < 3) {
      toast('Judul dokumen minimal 3 karakter.', 'warning');
      return;
    }
    if (!namaPembuat) {
      toast('Nama pembuat dokumen wajib diisi.', 'warning');
      return;
    }
    if (!formatWaUrl(noWa)) {
      toast('Nomor WhatsApp pembuat tidak valid (gunakan format 08... atau 628..., 10–15 digit).', 'warning');
      return;
    }

    var fileIdDrive = '';
    if (f.sumberFile === 'UPLOAD') {
      var check = validateUploadFile(f.selectedFile);
      if (!check.ok) {
        toast(check.message, 'warning');
        return;
      }
    } else {
      fileIdDrive = parseDriveFileId(f.driveUrl);
      if (!fileIdDrive) {
        toast('Tautan Google Drive tidak valid. Pastikan memuat ID berkas Drive yang sah.', 'warning');
        return;
      }
    }

    withSubmitLock('pst-save-new', submitBtn, function () {
      var fileReadPromise = f.sumberFile === 'UPLOAD'
        ? readFileAsBase64Safe(f.selectedFile)
        : Promise.resolve(null);

      return fileReadPromise.then(function (fileData) {
        var reqId = generateRequestId('PST');
        var payload = {
          scope: SCOPE,
          token: state.session.token,
          requestId: reqId,
          kategori: f.kategori,
          Kategori: f.kategori,
          judul: judul,
          Judul: judul,
          deskripsi: f.deskripsi.trim(),
          Deskripsi: f.deskripsi.trim(),
          namaPembuat: namaPembuat,
          Nama_Pembuat: namaPembuat,
          noWaPembuat: noWa,
          No_WA_Pembuat: noWa,
          idGuruPembuat: f.idGuruPembuat || '',
          ID_Guru_Pembuat: f.idGuruPembuat || '',
          sumberFile: f.sumberFile,
          Sumber_File: f.sumberFile,
          tampilPortal: true,
          Tampil_Portal: true,
          sumberModul: 'pustaka',
          Sumber_Modul: 'pustaka'
        };

        if (f.sumberFile === 'UPLOAD' && fileData) {
          payload.fileBase64 = fileData.base64;
          payload.fileName = fileData.fileName;
          payload.mimeType = fileData.mimeType;
          payload.ukuranByte = fileData.fileSize;
        } else {
          payload.driveUrl = f.driveUrl.trim();
          payload.fileIdDrive = fileIdDrive;
          payload.File_ID_Drive = fileIdDrive;
        }

        // Timeout 60 dtk & tanpa blind-retry untuk mencegah upload ganda
        return Core.request('saveDokumen', payload, { timeoutMs: 60000, noRetry: true }).then(function (res) {
          // Bersihkan string Base64 dari memori segera pasca-fetch
          payload.fileBase64 = null;
          if (fileData) fileData.base64 = null;

          if (!res || !res.ok) {
            playSound('error');
            handleApiErrorCode(res && res.error, 'Gagal menyimpan dokumen pustaka.');
            return;
          }

          var saved = res.data && (res.data.dokumen || res.data.record || res.data);
          if (saved && (saved.ID_Dokumen || saved.idDokumen)) {
            upsertLocalDoc(normalizeDokumen(saved));
          }

          var targetTab = f.kategori === 'Bank Soal' ? 'bank-soal' : 'perangkat';
          resetUploadForm(f.kategori);
          playSound('success');
          toast('Dokumen berhasil disimpan & dipublikasikan ke Portal SIGMA.', 'success');
          switchTab(targetTab);
          fetchScopeBootstrap({ silent: true, force: true });
        }).catch(function () {
          payload.fileBase64 = null;
          if (fileData) fileData.base64 = null;
          playSound('error');
          toast('Koneksi terputus saat mengunggah. Periksa daftar terlebih dahulu sebelum mengulang agar tidak ganda.', 'error');
        });
      }, function (err) {
        toast((err && err.message) || 'Berkas tidak dapat diproses.', 'warning');
      });
    });
  }

  function upsertLocalDoc(normDoc) {
    if (!normDoc || !normDoc.ID_Dokumen) return;
    var idx = -1;
    for (var i = 0; i < state.dokumen.length; i++) {
      if (state.dokumen[i].ID_Dokumen === normDoc.ID_Dokumen) {
        idx = i;
        break;
      }
    }
    if (idx >= 0) state.dokumen[idx] = normDoc;
    else state.dokumen.unshift(normDoc);

    var Core = getCore();
    if (typeof Core.cacheSet === 'function') {
      Core.cacheSet(CACHE_SCOPE_KEY, {
        versions: state.versions,
        guruList: state.guruList,
        dokumen: state.dokumen,
        savedAt: Date.now()
      });
    }
  }

  /* ------------------------------------------------------------------------
   * 9. MODAL EDIT METADATA & HAPUS DOKUMEN (KHUSUS Sumber_Modul === "pustaka")
   * ------------------------------------------------------------------------ */
  function openEditDocModal(doc) {
    if (!canModifyDoc(doc)) {
      toast('Dokumen ini dikunci karena berasal dari modul ' + doc.Sumber_Modul + '.', 'warning');
      return;
    }

    var Layout = getLayout();
    var editFile = null;
    var sumberMode = doc.Sumber_File === 'LINK_DRIVE' ? 'LINK_DRIVE' : 'UPLOAD';

    Layout.openModal({
      id: 'pst-modal-edit',
      title: 'Edit Dokumen Pustaka',
      subtitle: doc.ID_Dokumen,
      bodyHtml:
        '<form id="form-pst-edit" class="space-y-3" novalidate>' +
          '<div>' +
            '<label class="form-label" for="pst-ed-kat">Kategori</label>' +
            '<select id="pst-ed-kat" class="select-field text-xs font-bold">' +
              KATEGORI_LIST.map(function (kat) {
                return '<option value="' + esc(kat) + '"' + (doc.Kategori === kat ? ' selected' : '') + '>' + esc(kat) + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +

          '<div>' +
            '<label class="form-label" for="pst-ed-judul">Judul Dokumen <span class="text-rose-500">*</span></label>' +
            '<input id="pst-ed-judul" type="text" maxlength="160" value="' + esc(doc.Judul) + '" class="input-field text-xs" required>' +
          '</div>' +

          '<div>' +
            '<label class="form-label" for="pst-ed-desc">Deskripsi</label>' +
            '<textarea id="pst-ed-desc" rows="3" maxlength="500" class="textarea-field text-xs">' + esc(doc.Deskripsi) + '</textarea>' +
          '</div>' +

          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
            '<div>' +
              '<label class="form-label" for="pst-ed-nama">Nama Pembuat <span class="text-rose-500">*</span></label>' +
              '<input id="pst-ed-nama" type="text" maxlength="120" value="' + esc(doc.Nama_Pembuat) + '" class="input-field text-xs" required>' +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="pst-ed-wa">No. WA Pembuat <span class="text-rose-500">*</span></label>' +
              '<input id="pst-ed-wa" type="tel" maxlength="20" value="' + esc(doc.No_WA_Pembuat) + '" class="input-field text-xs font-mono" required>' +
            '</div>' +
          '</div>' +

          '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-2.5">' +
            '<div class="text-[11px] font-extrabold text-slate-700">Ganti Lampiran (Opsional)</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<label class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">' +
                '<input type="radio" name="pst-ed-src" value="UPLOAD"' + (sumberMode === 'UPLOAD' ? ' checked' : '') + '>' +
                '<span>Upload File (&le; 3 MB)</span>' +
              '</label>' +
              '<label class="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">' +
                '<input type="radio" name="pst-ed-src" value="LINK_DRIVE"' + (sumberMode === 'LINK_DRIVE' ? ' checked' : '') + '>' +
                '<span>Link Google Drive</span>' +
              '</label>' +
            '</div>' +

            '<div id="pst-ed-box-upload" class="' + (sumberMode === 'UPLOAD' ? '' : 'hidden') + '">' +
              '<input id="pst-ed-file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.zip" class="input-field text-xs">' +
              '<p id="pst-ed-file-hint" class="text-[11px] text-slate-500 mt-1">Biarkan kosong jika tidak ingin mengganti berkas saat ini.</p>' +
            '</div>' +

            '<div id="pst-ed-box-link" class="' + (sumberMode === 'LINK_DRIVE' ? '' : 'hidden') + '">' +
              '<input id="pst-ed-link" type="url" value="' + esc(doc.Sumber_File === 'LINK_DRIVE' && doc.File_ID_Drive ? buildDrivePreviewUrl(doc.File_ID_Drive) : '') + '" placeholder="https://drive.google.com/file/d/..." class="input-field text-xs">' +
              '<p class="text-[11px] text-slate-500 mt-1">Tempel tautan Google Drive baru jika ingin mengganti sumber berkas.</p>' +
            '</div>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary text-xs" data-modal-close="pst-modal-edit">Batal</button>' +
        '<button type="button" id="btn-pst-save-edit" class="btn-primary text-xs">Simpan Perubahan</button>',
      onMount: function (el, mid) {
        var boxUp = el.querySelector('#pst-ed-box-upload');
        var boxLink = el.querySelector('#pst-ed-box-link');
        var fileInp = el.querySelector('#pst-ed-file');
        var fileHint = el.querySelector('#pst-ed-file-hint');

        el.querySelectorAll('input[name="pst-ed-src"]').forEach(function (radio) {
          radio.addEventListener('change', function () {
            sumberMode = radio.value;
            if (boxUp) boxUp.classList.toggle('hidden', sumberMode !== 'UPLOAD');
            if (boxLink) boxLink.classList.toggle('hidden', sumberMode !== 'LINK_DRIVE');
          });
        });

        if (fileInp) {
          fileInp.addEventListener('change', function () {
            var f = fileInp.files && fileInp.files[0];
            if (!f) {
              editFile = null;
              return;
            }
            var check = validateUploadFile(f);
            if (!check.ok) {
              fileInp.value = '';
              editFile = null;
              toast(check.message, 'warning');
              if (fileHint) {
                fileHint.textContent = check.message;
                fileHint.className = 'text-[11px] font-bold text-rose-600 mt-1';
              }
              return;
            }
            editFile = f;
            if (fileHint) {
              fileHint.textContent = 'Berkas pengganti siap: ' + f.name + ' (' + formatBytes(f.size) + ')';
              fileHint.className = 'text-[11px] font-bold text-emerald-700 mt-1';
            }
          });
        }

        var btnSave = el.querySelector('#btn-pst-save-edit');
        if (btnSave) {
          btnSave.addEventListener('click', function () {
            if (enforceIdleCheck()) return;
            touchSessionActivity();

            var kat = el.querySelector('#pst-ed-kat').value;
            var judul = el.querySelector('#pst-ed-judul').value.trim();
            var desc = el.querySelector('#pst-ed-desc').value.trim();
            var nama = el.querySelector('#pst-ed-nama').value.trim();
            var wa = el.querySelector('#pst-ed-wa').value.trim();
            var linkVal = el.querySelector('#pst-ed-link').value.trim();

            if (judul.length < 3) {
              toast('Judul dokumen minimal 3 karakter.', 'warning');
              return;
            }
            if (!nama) {
              toast('Nama pembuat wajib diisi.', 'warning');
              return;
            }
            if (!formatWaUrl(wa)) {
              toast('Nomor WhatsApp pembuat tidak valid.', 'warning');
              return;
            }

            var newFileId = doc.File_ID_Drive;
            if (sumberMode === 'LINK_DRIVE') {
              var parsed = parseDriveFileId(linkVal);
              if (!parsed) {
                toast('Tautan Google Drive tidak valid.', 'warning');
                return;
              }
              newFileId = parsed;
            } else if (sumberMode === 'UPLOAD' && doc.Sumber_File === 'LINK_DRIVE' && !editFile) {
              toast('Pilih berkas unggahan baru (&le; 3 MB) jika mengubah mode dari Link Drive ke Upload.', 'warning');
              return;
            }

            withSubmitLock('pst-save-edit', btnSave, function () {
              var Core = getCore();
              var readProm = (sumberMode === 'UPLOAD' && editFile)
                ? readFileAsBase64Safe(editFile)
                : Promise.resolve(null);

              return readProm.then(function (fileData) {
                var payload = {
                  scope: SCOPE,
                  token: state.session.token,
                  requestId: generateRequestId('PST-ED'),
                  idDokumen: doc.ID_Dokumen,
                  ID_Dokumen: doc.ID_Dokumen,
                  kategori: kat,
                  Kategori: kat,
                  judul: judul,
                  Judul: judul,
                  deskripsi: desc,
                  Deskripsi: desc,
                  namaPembuat: nama,
                  Nama_Pembuat: nama,
                  noWaPembuat: wa,
                  No_WA_Pembuat: wa,
                  idGuruPembuat: doc.ID_Guru_Pembuat || '',
                  ID_Guru_Pembuat: doc.ID_Guru_Pembuat || '',
                  sumberFile: sumberMode,
                  Sumber_File: sumberMode,
                  tampilPortal: true,
                  Tampil_Portal: true,
                  sumberModul: 'pustaka',
                  Sumber_Modul: 'pustaka'
                };

                if (fileData) {
                  payload.fileBase64 = fileData.base64;
                  payload.fileName = fileData.fileName;
                  payload.mimeType = fileData.mimeType;
                  payload.ukuranByte = fileData.fileSize;
                } else {
                  payload.fileIdDrive = newFileId;
                  payload.File_ID_Drive = newFileId;
                  if (sumberMode === 'LINK_DRIVE') payload.driveUrl = linkVal;
                }

                return Core.request('saveDokumen', payload, { timeoutMs: 60000, noRetry: true }).then(function (res) {
                  payload.fileBase64 = null;
                  if (fileData) fileData.base64 = null;

                  if (!res || !res.ok) {
                    playSound('error');
                    handleApiErrorCode(res && res.error, 'Gagal menyimpan perubahan dokumen.');
                    return;
                  }

                  var updated = res.data && (res.data.dokumen || res.data.record || res.data);
                  if (updated && (updated.ID_Dokumen || updated.idDokumen)) {
                    upsertLocalDoc(normalizeDokumen(updated));
                  } else {
                    upsertLocalDoc(Object.assign({}, doc, {
                      Kategori: kat,
                      Judul: judul,
                      Deskripsi: desc,
                      Nama_Pembuat: nama,
                      No_WA_Pembuat: wa,
                      Sumber_File: sumberMode,
                      File_ID_Drive: newFileId
                    }));
                  }

                  Layout.closeModal(mid);
                  playSound('success');
                  toast('Perubahan dokumen berhasil disimpan.', 'success');
                  renderMainView();
                  fetchScopeBootstrap({ silent: true, force: true });
                }).catch(function () {
                  payload.fileBase64 = null;
                  if (fileData) fileData.base64 = null;
                  playSound('error');
                  toast('Koneksi terputus saat menyimpan perubahan.', 'error');
                });
              }, function (err) {
                toast((err && err.message) || 'Berkas pengganti tidak valid.', 'warning');
              });
            });
          });
        }
      }
    });
  }

  function openDeleteConfirmModal(doc) {
    if (!canModifyDoc(doc)) {
      toast('Dokumen dari modul ' + doc.Sumber_Modul + ' tidak dapat dihapus dari Ruang Pustaka.', 'warning');
      return;
    }

    var Layout = getLayout();
    var isUpload = doc.Sumber_File === 'UPLOAD';

    Layout.openModal({
      id: 'pst-modal-delete',
      title: 'Hapus Dokumen Pustaka?',
      subtitle: doc.Kategori,
      bodyHtml:
        '<div class="space-y-3">' +
          '<p class="text-xs text-slate-700 leading-relaxed">Anda akan menghapus dokumen berikut dari Ruang Pustaka dan Portal SIGMA:</p>' +
          '<div class="rounded-2xl bg-rose-50 border border-rose-200 p-3">' +
            '<div class="text-xs font-extrabold text-rose-900 break-words">' + esc(doc.Judul) + '</div>' +
            '<div class="text-[11px] text-rose-700 mt-1">Pembuat: ' + esc(doc.Nama_Pembuat || '-') + '</div>' +
          '</div>' +
          '<p class="text-[11px] text-slate-500 leading-relaxed">' +
            (isUpload
              ? 'Berkas yang diunggah langsung akan dipindahkan ke Sampah (Trash) Google Drive sistem.'
              : 'Karena dokumen ini berupa Link Google Drive, hanya catatan/tautan di SIGMA R-2 yang dihapus; berkas asli di Drive pemilik tidak tersentuh.') +
          '</p>' +
        '</div>',
      footerHtml:
        '<button type="button" class="btn-secondary text-xs" data-modal-close="pst-modal-delete">Batal</button>' +
        '<button type="button" id="btn-pst-confirm-delete" class="px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition">Ya, Hapus</button>',
      onMount: function (el, mid) {
        var btnDel = el.querySelector('#btn-pst-confirm-delete');
        if (!btnDel) return;
        btnDel.addEventListener('click', function () {
          if (enforceIdleCheck()) return;
          touchSessionActivity();

          withSubmitLock('pst-delete-doc', btnDel, function () {
            var Core = getCore();
            return Core.request('deleteDokumen', {
              scope: SCOPE,
              token: state.session.token,
              requestId: generateRequestId('PST-DEL'),
              idDokumen: doc.ID_Dokumen,
              ID_Dokumen: doc.ID_Dokumen
            }, { noRetry: true }).then(function (res) {
              if (!res || !res.ok) {
                playSound('error');
                handleApiErrorCode(res && res.error, 'Gagal menghapus dokumen.');
                return;
              }

              state.dokumen = state.dokumen.filter(function (d) { return d.ID_Dokumen !== doc.ID_Dokumen; });
              if (typeof Core.cacheSet === 'function') {
                Core.cacheSet(CACHE_SCOPE_KEY, {
                  versions: state.versions,
                  guruList: state.guruList,
                  dokumen: state.dokumen,
                  savedAt: Date.now()
                });
              }

              Layout.closeModal(mid);
              playSound('success');
              toast('Dokumen berhasil dihapus dari Ruang Pustaka.', 'success');
              renderMainView();
            }).catch(function () {
              playSound('error');
              toast('Koneksi terputus saat menghapus dokumen.', 'error');
            });
          });
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 10. HYDRATE CACHE & BOOTSTRAP DOMContentLoaded
   * ------------------------------------------------------------------------ */
  function readQueryParam(key) {
    try {
      var params = new URLSearchParams(global.location.search);
      return String(params.get(key) || '').trim().toLowerCase();
    } catch (_) {
      return '';
    }
  }

  function hydrateCaches() {
    var Core = getCore();
    if (typeof Core.cacheGet !== 'function') return Promise.resolve();
    return Promise.all([
      Core.cacheGet(CACHE_PUBLIC_KEY),
      Core.cacheGet(CACHE_SCOPE_KEY)
    ]).then(function (res) {
      if (res[0]) applyPublicData(res[0]);
      if (res[1] && state.session) applyScopeData(res[1]);
    }).catch(function () {});
  }

  function bindIdleListeners() {
    var onResume = function () {
      if (!document.hidden) enforceIdleCheck();
    };
    document.addEventListener('visibilitychange', onResume);
    global.addEventListener('focus', onResume);

    var lastTouch = 0;
    var onUserAct = function () {
      if (!state.session) return;
      var now = Date.now();
      if (now - lastTouch < 15000) return;
      lastTouch = now;
      if (!enforceIdleCheck()) touchSessionActivity();
    };
    ['click', 'keydown', 'touchstart'].forEach(function (ev) {
      document.addEventListener(ev, onUserAct, { passive: true });
    });
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;

    var Layout = getLayout();
    var tabParam = readQueryParam('tab');
    if (ALLOWED_TABS.indexOf(tabParam) !== -1) state.activeTab = tabParam;

    // Evaluasi sesi & wall-clock idle lock SEBELUM render pertama
    var existingSes = readStoredSession();
    if (existingSes && existingSes.token) {
      state.session = existingSes;
      if (isSessionIdleExpired()) {
        clearStoredSession('Sesi sebelumnya telah berakhir (idle > 5 menit). Silakan masuk kembali.');
      } else {
        touchSessionActivity();
      }
    }

    if (typeof Layout.initShell === 'function') {
      Layout.initShell({
        pageId: 'pustaka',
        scope: SCOPE,
        showSplash: false,
        headerAction: {
          icon: 'home',
          title: 'Beranda',
          href: './index.html'
        },
        navItems: [],
        onManualSync: function () {
          if (state.session) fetchScopeBootstrap({ force: true, delta: false, silent: false });
          else fetchPublicBootstrap(false);
        }
      });
    }

    bindIdleListeners();
    updateNavigationUi();

    hydrateCaches().then(function () {
      renderMainView();
      // Boot Request Coalescing: tepat 1 request inisialisasi sesuai status login
      if (state.session && state.session.token) {
        return fetchScopeBootstrap({ silent: true, force: true });
      }
      return fetchPublicBootstrap(true);
    });
  }

  document.addEventListener('DOMContentLoaded', init);

  global.PustakaPage = {
    init: init,
    switchTab: switchTab,
    syncNow: function (opts) {
      return state.session ? fetchScopeBootstrap(opts || { force: true }) : fetchPublicBootstrap(false);
    },
    logout: handleLogout,
    getState: function () { return state; }
  };
})(window);