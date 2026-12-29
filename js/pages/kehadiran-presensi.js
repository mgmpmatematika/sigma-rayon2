/* ==========================================================================
 * SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2
 * Modul Router & Formulir Presensi Operator (window.KehadiranPresensi)
 * File: js/pages/kehadiran-presensi.js
 *
 * Tanggung Jawab (Langkah 26 / Sesi 25):
 * 1. Login Operator Berizin (scope: "kehadiran", includeBootstrap: true,
 *    rate-limit 2-lapis, wall-clock idle lock 5 menit via sessionStorage,
 *    pembersihan protectedAssets saat logout).
 * 2. Router modul kehadiran.html: tab 'presensi' (lokal) serta delegasi
 *    tab 'galeri' dan 'rekap' ke window.KehadiranGaleri (Sesi 26).
 * 3. Matriks Kombinasi Eksklusif Dua Arah (DATANG / PULANG / SAKIT / IZIN)
 *    untuk record AKTIF pada kegiatan aktif (Is_Current=TRUE & Status=AKTIF).
 * 4. GPS 2-tahap + parseCoord negatif + Haversine (R = 6371000 m) +
 *    peringatan akurasi > maxGpsAccuracyMeter + bypass GPS untuk SAKIT/IZIN.
 * 5. Kamera Live 9:16 portrait (720x1280 center-crop, readyState >= 2,
 *    ganti kamera tanpa membalik teks watermark, track.stop() saat hidden/
 *    pagehide/pindah tab, tanpa listener Volume) + fallback <input capture>
 *    dengan createImageBitmap/Image + bitmap.close() + URL.revokeObjectURL()
 *    + penanganan ramah berkas HEIC.
 * 6. Baked Watermark 2-Zona (< 300 KB JPEG, loadImageElement Data URI):
 *    - Atas Kiri: Logo SIGMA + "SIGMA" dominan + "Sistem Integrasi Guru Matematika"
 *      (Atas kanan bersih).
 *    - Bawah Kiri: Nama Guru tebal dominan; Keterangan kegiatan;
 *      "[Tempat Kegiatan] • [DD MMM YYYY, HH:mm WIB]" 1 baris auto-shrink
 *      maks 648px, min 14px (fallback ellipsis).
 * 7. Kirim savePresensi wajib online (requestId UUID v4, noRetry, timeout
 *    60 dtk, pembersihan fotoBase64 = null segera pasca-fetch).
 * ========================================================================== */

(function (global) {
  'use strict';

  var SCOPE = 'kehadiran';
  var IDLE_LIMIT_MS = 5 * 60 * 1000;
  var CLOCK_SKEW_TOLERANCE_MS = 60 * 1000;
  var SESSION_KEY = 'sigma_session_' + SCOPE;
  var LAST_ACTIVE_KEY = 'sigma_last_active_' + SCOPE;
  var CACHE_PUBLIC_KEY = 'kehadiran_public_boot';
  var CACHE_SCOPE_KEY = 'kehadiran_scope_data';

  var ALLOWED_TABS = ['presensi', 'galeri', 'rekap'];
  var EARTH_RADIUS_M = 6371000;
  var TARGET_W = 720;
  var TARGET_H = 1280; // Rasio 9:16 portrait
  var MAX_PHOTO_BYTES = 300 * 1024; // Wajib < 300 KB sesuai kontrak GAS
  var MAX_RAW_PHOTO_BYTES = 15 * 1024 * 1024;

  var BULAN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

  var TIPE_DEFS = [
    {
      key: 'DATANG',
      label: 'Datang',
      desc: 'Wajib GPS & foto 9:16',
      activeCls: 'bg-emerald-50 border-emerald-500 text-emerald-900',
      badgeCls: 'bg-emerald-100 text-emerald-800'
    },
    {
      key: 'PULANG',
      label: 'Pulang',
      desc: 'Boleh tanpa Datang',
      activeCls: 'bg-blue-50 border-blue-500 text-blue-900',
      badgeCls: 'bg-blue-100 text-blue-800'
    },
    {
      key: 'SAKIT',
      label: 'Sakit',
      desc: 'Bebas GPS, foto opsional',
      activeCls: 'bg-rose-50 border-rose-500 text-rose-900',
      badgeCls: 'bg-rose-100 text-rose-800'
    },
    {
      key: 'IZIN',
      label: 'Izin',
      desc: 'Bebas GPS, foto opsional',
      activeCls: 'bg-amber-50 border-amber-500 text-amber-900',
      badgeCls: 'bg-amber-100 text-amber-800'
    }
  ];

  var state = {
    initialized: false,
    systemActivated: true,
    syncing: false,
    activeTab: 'presensi',
    session: null,
    idleLockedReason: '',
    clockTimerId: null,
    versions: {
      syncVersion: 0,
      settingsVersion: 0,
      publicAssetVersion: 0,
      protectedAssetVersion: 0
    },
    pengaturan: {},
    pengurusList: [], // dari getPublicBootstrap untuk dropdown login operator
    kegiatan: [],     // seluruh kegiatan (termasuk Lat_Teks, Lng_Teks, Radius_Meter)
    guru: [],         // proyeksi { idGuru, namaGelar, jabatan, statusAktif }
    guruStatusKasMap: {}, // proyeksi minimal kas { [idGuru]: statusKas }
    presensi: [],     // daftar record presensi
    publicAssets: {},
    protectedAssets: {}, // logoPemkab, ttdKetua, ttdSekretaris (dihapus saat logout)
    loginForm: {
      idGuru: '',
      search: ''
    },
    form: {
      idGuru: '',
      guruSearch: '',
      tipePresensi: 'DATANG',
      keterangan: '',
      requestId: '',
      gps: {
        status: 'IDLE', // IDLE | LOADING | OK | DENIED | UNAVAILABLE | ERROR
        lat: null,
        lng: null,
        accuracy: null,
        distanceM: null,
        withinRadius: null,
        hasTarget: false,
        radiusM: 0,
        lowAccuracy: false,
        timestamp: 0,
        message: ''
      },
      photo: {
        dataUrl: '',
        source: '', // LIVE | FALLBACK
        sizeBytes: 0,
        capturedStamp: ''
      }
    },
    camera: {
      stream: null,
      facingMode: 'environment',
      active: false,
      pausedBySystem: false,
      error: ''
    }
  };

  /* ------------------------------------------------------------------------
   * 1. ADAPTER AMAN window.AppCore & window.AppLayout + HELPER KANONIS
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

  function sortByNameAZ(list) {
    var Core = getCore();
    if (typeof Core.sortGuruAZ === 'function') return Core.sortGuruAZ(list.slice());
    return list.slice().sort(function (a, b) {
      var na = String(a.namaGelar || a.Nama_Gelar || '').trim();
      var nb = String(b.namaGelar || b.Nama_Gelar || '').trim();
      return na.localeCompare(nb, 'id', { sensitivity: 'base' });
    });
  }

  function sanitizeFileName(name) {
    var Core = getCore();
    if (typeof Core.sanitizeFileName === 'function') return Core.sanitizeFileName(name);
    return String(name || 'presensi')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 120);
  }

  function parseCoord(val, kind) {
    var Core = getCore();
    var num = null;
    if (typeof Core.parseCoord === 'function') {
      num = Core.parseCoord(val);
    } else if (val !== null && val !== undefined && String(val).trim() !== '') {
      var cleaned = String(val).trim().replace(',', '.');
      if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
        var parsed = Number(cleaned);
        if (Number.isFinite(parsed)) num = parsed;
      }
    }
    if (num === null || !Number.isFinite(num)) return null;
    if (kind === 'lat' && (num < -90 || num > 90)) return null;
    if (kind === 'lng' && (num < -180 || num > 180)) return null;
    return Number(num.toFixed(6));
  }

  function getClockOffsetMs() {
    var Core = getCore();
    if (typeof Core.getClockOffsetMs === 'function') {
      var v = Number(Core.getClockOffsetMs());
      return Number.isFinite(v) ? v : 0;
    }
    if (Number.isFinite(Number(Core.clockOffsetMs))) return Number(Core.clockOffsetMs);
    return 0;
  }

  function getWibNow() {
    var Core = getCore();
    var offset = getClockOffsetMs();
    var p = typeof Core.getWibNowParts === 'function' ? Core.getWibNowParts(offset) : null;

    var d = new Date(Date.now() + offset + 7 * 3600000);
    var year = (p && p.year) || d.getUTCFullYear();
    var month = (p && p.month) || (d.getUTCMonth() + 1);
    var day = (p && p.day) || d.getUTCDate();
    var hour = (p && p.hour !== undefined) ? p.hour : d.getUTCHours();
    var minute = (p && p.minute !== undefined) ? p.minute : d.getUTCMinutes();
    var second = (p && p.second !== undefined) ? p.second : d.getUTCSeconds();

    var mm = String(month).padStart(2, '0');
    var dd = String(day).padStart(2, '0');
    var hh = String(hour).padStart(2, '0');
    var mi = String(minute).padStart(2, '0');
    var ss = String(second).padStart(2, '0');
    var bulanLabel = BULAN_SHORT[Math.max(0, Math.min(11, month - 1))] || mm;
    var hariLabel = HARI_ID[d.getUTCDay()] || '';

    return {
      year: year,
      month: month,
      day: day,
      dateStr: year + '-' + mm + '-' + dd,
      dateTimeStr: year + '-' + mm + '-' + dd + ' ' + hh + ':' + mi + ':' + ss,
      timeStr: hh + ':' + mi,
      timeSecStr: hh + ':' + mi + ':' + ss,
      watermarkTime: dd + ' ' + bulanLabel + ' ' + year + ', ' + hh + ':' + mi + ' WIB',
      fullHeaderLabel: hariLabel + ', ' + dd + ' ' + bulanLabel + ' ' + year + ' • ' + hh + ':' + mi + ':' + ss + ' WIB'
    };
  }

  function formatTanggal(val) {
    var Core = getCore();
    if (!val) return '-';
    if (typeof Core.formatTanggalWIB === 'function') {
      return Core.formatTanggalWIB(val, { shortMonth: true });
    }
    return String(val).slice(0, 16).replace('T', ' ');
  }

  function formatDistance(meters) {
    var m = Number(meters);
    if (!Number.isFinite(m) || m < 0) return '-';
    if (m < 1000) return Math.round(m) + ' m';
    return (m / 1000).toFixed(2) + ' km';
  }

  function formatBytes(bytes) {
    var n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return '-';
    if (n < 1024) return n + ' B';
    return (n / 1024).toFixed(0) + ' KB';
  }

  function estimateDataUrlBytes(dataUrl) {
    var s = String(dataUrl || '');
    var idx = s.indexOf(',');
    var b64 = idx >= 0 ? s.slice(idx + 1) : s;
    var pad = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
    return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
  }

  function generateUuidV4() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === 'x' ? r : ((r & 0x3) | 0x8);
      return v.toString(16);
    });
  }

  function ensureRequestId() {
    if (!state.form.requestId) {
      state.form.requestId = generateUuidV4();
    }
    return state.form.requestId;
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

  function getMaxGpsAccuracyMeter() {
    var raw = Number(state.pengaturan.maxGpsAccuracyMeter || 150);
    if (!Number.isFinite(raw)) return 150;
    return Math.max(10, Math.min(1000, Math.round(raw)));
  }

  /* ------------------------------------------------------------------------
   * 2. MANAJEMEN SESI & WALL-CLOCK IDLE LOCK 5 MENIT (sessionStorage)
   * ------------------------------------------------------------------------ */
  function readStoredSession() {
    var Core = getCore();
    if (typeof Core.getSession === 'function') {
      var s = Core.getSession(SCOPE);
      if (s && s.token) return s;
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

  function writeStoredSession(sesObj) {
    state.session = sesObj;
    var Core = getCore();
    if (typeof Core.setSession === 'function') {
      Core.setSession(SCOPE, sesObj);
    } else {
      try {
        global.sessionStorage.setItem(SESSION_KEY, JSON.stringify(sesObj));
      } catch (_) {}
    }
    touchSessionActivity();
  }

  function touchSessionActivity() {
    if (!state.session || !state.session.token) return;
    var Core = getCore();
    if (typeof Core.touchActivity === 'function') Core.touchActivity(SCOPE);
    try {
      global.sessionStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
    } catch (_) {}
  }

  function clearStoredSession(reason) {
    var prevUid = state.session && (state.session.uid || state.session.idGuru || '');
    stopCameraStream(false);
    stopClockTimer();
    state.session = null;
    state.protectedAssets = {};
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
      var r = Core.checkIdleLock(SCOPE);
      if (r === true || (r && r.expired)) return true;
    }
    try {
      var rawTs = global.sessionStorage.getItem(LAST_ACTIVE_KEY);
      if (!rawTs) return false;
      var last = Number(rawTs);
      if (!Number.isFinite(last)) return false;
      var now = Date.now();
      return (now - last >= IDLE_LIMIT_MS) || (last - now > CLOCK_SKEW_TOLERANCE_MS);
    } catch (_) {
      return false;
    }
  }

  function enforceIdleCheck() {
    if (state.session && isSessionIdleExpired()) {
      clearStoredSession('Sesi Jejak Kehadiran dikunci otomatis karena tidak ada aktivitas selama 5 menit.');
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
      Layout.closeModal('keh-modal-receipt');
    }
  }

  /* ------------------------------------------------------------------------
   * 3. NORMALISASI DATA KANONIS & MATRIKS EKSKLUSIF DUA ARAH
   * ------------------------------------------------------------------------ */
  function normalizePengaturanMap(raw) {
    var map = {};
    if (Array.isArray(raw)) {
      for (var i = 0; i < raw.length; i++) {
        var row = raw[i];
        if (!row) continue;
        var k = row.Key || row.key;
        if (k) map[String(k)] = row.Value !== undefined ? row.Value : row.value;
      }
    } else if (raw && typeof raw === 'object') {
      Object.keys(raw).forEach(function (k) { map[k] = raw[k]; });
    }
    return map;
  }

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

  function isPengurusEligibleForKehadiran(p) {
    if (!p || !p.idGuru) return false;
    var jab = String(p.jabatan || '').trim().toLowerCase();
    if (jab === 'ketua') return true;
    if (jab === 'anggota') return false;
    return p.allowedModules.indexOf(SCOPE) !== -1;
  }

  function normalizeKegiatan(raw) {
    var r = raw || {};
    var lat = parseCoord(r.Lat_Teks !== undefined ? r.Lat_Teks : (r.latTeks !== undefined ? r.latTeks : r.Latitude), 'lat');
    var lng = parseCoord(r.Lng_Teks !== undefined ? r.Lng_Teks : (r.lngTeks !== undefined ? r.lngTeks : r.Longitude), 'lng');
    var radRaw = Number(r.Radius_Meter || r.radiusMeter || 150);
    var rad = Number.isFinite(radRaw) ? Math.max(10, Math.min(50000, Math.round(radRaw))) : 150;
    var st = String(r.Status_Kegiatan || r.statusKegiatan || 'AKTIF').trim().toUpperCase();

    return {
      ID_Kegiatan: String(r.ID_Kegiatan || r.idKegiatan || r.id || '').trim(),
      Nama_Kegiatan: String(r.Nama_Kegiatan || r.namaKegiatan || '').trim(),
      Mulai_WIB: String(r.Mulai_WIB || r.mulaiWib || '').trim(),
      Selesai_WIB: String(r.Selesai_WIB || r.selesaiWib || '').trim(),
      Tempat: String(r.Tempat || r.tempat || r.Lokasi_Nama || '').trim(),
      Deskripsi: String(r.Deskripsi || r.deskripsi || '').trim(),
      Peserta: String(r.Peserta || r.peserta || '').trim(),
      Lat_Teks: lat !== null ? String(lat) : '',
      Lng_Teks: lng !== null ? String(lng) : '',
      latNum: lat,
      lngNum: lng,
      Radius_Meter: rad,
      Is_Current: toBool(r.Is_Current !== undefined ? r.Is_Current : r.isCurrent),
      Status_Kegiatan: st
    };
  }

  function normalizeGuru(raw) {
    var r = raw || {};
    return {
      idGuru: String(r.idGuru || r.ID_Guru || '').trim(),
      ID_Guru: String(r.idGuru || r.ID_Guru || '').trim(),
      namaGelar: String(r.namaGelar || r.Nama_Gelar || '').trim(),
      Nama_Gelar: String(r.namaGelar || r.Nama_Gelar || '').trim(),
      jabatan: String(r.jabatan || r.Jabatan || 'Anggota').trim(),
      Jabatan: String(r.jabatan || r.Jabatan || 'Anggota').trim(),
      statusAktif: String(r.statusAktif || r.Status_Aktif || 'AKTIF').trim().toUpperCase() === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
      Status_Aktif: String(r.statusAktif || r.Status_Aktif || 'AKTIF').trim().toUpperCase() === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF'
    };
  }

  function normalizePresensi(raw) {
    var r = raw || {};
    var tipe = String(r.Tipe_Presensi || r.tipePresensi || 'DATANG').trim().toUpperCase();
    var statusRec = String(r.Status_Record || r.statusRecord || 'AKTIF').trim().toUpperCase();
    return {
      ID_Presensi: String(r.ID_Presensi || r.idPresensi || r.id || '').trim(),
      Request_ID: String(r.Request_ID || r.requestId || '').trim(),
      ID_Kegiatan: String(r.ID_Kegiatan || r.idKegiatan || '').trim(),
      ID_Guru: String(r.ID_Guru || r.idGuru || '').trim(),
      Tanggal_WIB: String(r.Tanggal_WIB || r.tanggalWib || '').trim(),
      Tipe_Presensi: tipe,
      Waktu_WIB: String(r.Waktu_WIB || r.waktuWib || '').trim(),
      Keterangan: String(r.Keterangan || r.keterangan || '').trim(),
      Lat_Teks: String(r.Lat_Teks !== undefined ? r.Lat_Teks : (r.latTeks !== undefined ? r.latTeks : '')).trim(),
      Lng_Teks: String(r.Lng_Teks !== undefined ? r.Lng_Teks : (r.lngTeks !== undefined ? r.lngTeks : '')).trim(),
      Jarak_Meter: r.Jarak_Meter !== '' && r.Jarak_Meter !== null && r.Jarak_Meter !== undefined ? Number(r.Jarak_Meter) : (r.jarakMeter !== undefined ? Number(r.jarakMeter) : null),
      Akurasi_Meter: r.Akurasi_Meter !== '' && r.Akurasi_Meter !== null && r.Akurasi_Meter !== undefined ? Number(r.Akurasi_Meter) : (r.akurasiMeter !== undefined ? Number(r.akurasiMeter) : null),
      File_ID_Drive: String(r.File_ID_Drive || r.fileIdDrive || '').trim(),
      Operator_ID: String(r.Operator_ID || r.operatorId || '').trim(),
      Status_Record: statusRec === 'VOID' ? 'VOID' : 'AKTIF',
      Alasan_Void: String(r.Alasan_Void || r.alasanVoid || '').trim(),
      Void_At: String(r.Void_At || r.voidAt || '').trim(),
      Void_By: String(r.Void_By || r.voidBy || '').trim(),
      Created_At: String(r.Created_At || r.createdAt || '').trim(),
      Updated_At: String(r.Updated_At || r.updatedAt || '').trim()
    };
  }

  function getActiveKegiatan() {
    for (var i = 0; i < state.kegiatan.length; i++) {
      var k = state.kegiatan[i];
      if (k.Is_Current && k.Status_Kegiatan === 'AKTIF') return k;
    }
    return null;
  }

  function getLatestKegiatan() {
    var current = state.kegiatan.find(function (k) { return k.Is_Current && k.Status_Kegiatan !== 'ARSIP'; });
    if (current) return current;
    var nonArsip = state.kegiatan.filter(function (k) { return k.Status_Kegiatan !== 'ARSIP'; });
    if (nonArsip.length === 0) return state.kegiatan[0] || null;
    nonArsip.sort(function (a, b) {
      return String(b.Mulai_WIB || '').localeCompare(String(a.Mulai_WIB || ''));
    });
    return nonArsip[0];
  }

  function getKegiatanById(id) {
    if (!id) return null;
    for (var i = 0; i < state.kegiatan.length; i++) {
      if (state.kegiatan[i].ID_Kegiatan === id) return state.kegiatan[i];
    }
    return null;
  }

  function getGuruById(id) {
    if (!id) return null;
    for (var i = 0; i < state.guru.length; i++) {
      if (state.guru[i].ID_Guru === id) return state.guru[i];
    }
    return null;
  }

  function getGuruStatusKas(idGuru) {
    return state.guruStatusKasMap[idGuru] || '';
  }

  function getActivePresensiForGuru(idKegiatan, idGuru) {
    if (!idKegiatan || !idGuru) return [];
    return state.presensi.filter(function (p) {
      return p.ID_Kegiatan === idKegiatan && p.ID_Guru === idGuru && p.Status_Record === 'AKTIF';
    });
  }

  /**
   * Matriks Kombinasi Eksklusif Dua Arah:
   * - DATANG: maks 1x AKTIF; ditolak jika sudah ada DATANG, SAKIT, atau IZIN.
   * - PULANG: maks 1x AKTIF (tetap boleh tanpa DATANG); ditolak jika sudah ada PULANG, SAKIT, atau IZIN.
   * - SAKIT / IZIN: ditolak jika sudah ada DATANG, PULANG, SAKIT, atau IZIN.
   */
  function evaluateTipeMatrix(idKegiatan, idGuru) {
    var existing = getActivePresensiForGuru(idKegiatan, idGuru);
    var has = { DATANG: false, PULANG: false, SAKIT: false, IZIN: false };
    existing.forEach(function (p) {
      if (has[p.Tipe_Presensi] !== undefined) has[p.Tipe_Presensi] = true;
    });
    var hasSakitIzin = has.SAKIT || has.IZIN;
    var hasDatangPulang = has.DATANG || has.PULANG;

    var allowed = {
      DATANG: !has.DATANG && !hasSakitIzin,
      PULANG: !has.PULANG && !hasSakitIzin,
      SAKIT: !hasDatangPulang && !hasSakitIzin,
      IZIN: !hasDatangPulang && !hasSakitIzin
    };

    var reason = {
      DATANG: has.DATANG ? 'Sudah tercatat DATANG.' : (hasSakitIzin ? 'Terkunci karena sudah tercatat SAKIT/IZIN.' : ''),
      PULANG: has.PULANG ? 'Sudah tercatat PULANG.' : (hasSakitIzin ? 'Terkunci karena sudah tercatat SAKIT/IZIN.' : ''),
      SAKIT: hasDatangPulang ? 'Terkunci karena sudah tercatat DATANG/PULANG.' : (hasSakitIzin ? 'Sudah tercatat SAKIT/IZIN.' : ''),
      IZIN: hasDatangPulang ? 'Terkunci karena sudah tercatat DATANG/PULANG.' : (hasSakitIzin ? 'Sudah tercatat SAKIT/IZIN.' : '')
    };

    return {
      existing: existing,
      has: has,
      allowed: allowed,
      reason: reason,
      anyAllowed: allowed.DATANG || allowed.PULANG || allowed.SAKIT || allowed.IZIN
    };
  }

  function autoAdjustTipeForGuru(idKegiatan, idGuru) {
    if (!idKegiatan || !idGuru) return;
    var m = evaluateTipeMatrix(idKegiatan, idGuru);
    if (m.allowed[state.form.tipePresensi]) return;
    var order = ['DATANG', 'PULANG', 'SAKIT', 'IZIN'];
    for (var i = 0; i < order.length; i++) {
      if (m.allowed[order[i]]) {
        state.form.tipePresensi = order[i];
        return;
      }
    }
  }

  /* ------------------------------------------------------------------------
   * 4. KALKULASI HAVERSINE & GPS 2-TAHAP
   * ------------------------------------------------------------------------ */
  function calculateHaversineMeters(lat1, lng1, lat2, lng2) {
    var a1 = Number(lat1);
    var o1 = Number(lng1);
    var a2 = Number(lat2);
    var o2 = Number(lng2);
    if (![a1, o1, a2, o2].every(Number.isFinite)) return null;

    var toRad = Math.PI / 180;
    var dLat = (a2 - a1) * toRad;
    var dLng = (o2 - o1) * toRad;
    var sinLat = Math.sin(dLat / 2);
    var sinLng = Math.sin(dLng / 2);
    var h = sinLat * sinLat + Math.cos(a1 * toRad) * Math.cos(a2 * toRad) * sinLng * sinLng;
    var c = 2 * Math.asin(Math.min(1, Math.sqrt(Math.max(0, h))));
    return EARTH_RADIUS_M * c;
  }

  function evaluateGpsAgainstActiveKegiatan() {
    var g = state.form.gps;
    var keg = getActiveKegiatan();
    var hasTarget = !!(keg && keg.latNum !== null && keg.lngNum !== null && !(keg.latNum === 0 && keg.lngNum === 0));
    var radiusM = hasTarget ? keg.Radius_Meter : 0;

    g.hasTarget = hasTarget;
    g.radiusM = radiusM;
    g.lowAccuracy = Number.isFinite(g.accuracy) && g.accuracy > getMaxGpsAccuracyMeter();

    if (g.lat === null || g.lng === null) {
      g.distanceM = null;
      g.withinRadius = null;
      return;
    }

    if (hasTarget) {
      var dist = calculateHaversineMeters(g.lat, g.lng, keg.latNum, keg.lngNum);
      g.distanceM = dist !== null ? Math.round(dist) : null;
      g.withinRadius = dist !== null ? (dist <= radiusM) : null;
    } else {
      g.distanceM = 0;
      g.withinRadius = true;
    }
  }

  function acquireGpsLocation() {
    var g = state.form.gps;
    if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
      g.status = 'UNAVAILABLE';
      g.message = 'Peramban atau perangkat ini tidak mendukung layanan GPS.';
      renderGpsCardOnly();
      return;
    }

    g.status = 'LOADING';
    g.message = 'Mengambil sinyal GPS akurasi tinggi...';
    renderGpsCardOnly();

    var onPosSuccess = function (pos) {
      var c = pos.coords || {};
      g.lat = parseCoord(c.latitude, 'lat');
      g.lng = parseCoord(c.longitude, 'lng');
      g.accuracy = Number.isFinite(Number(c.accuracy)) ? Math.round(Number(c.accuracy)) : null;
      g.timestamp = pos.timestamp || Date.now();
      g.status = 'OK';
      evaluateGpsAgainstActiveKegiatan();

      if (g.hasTarget) {
        g.message = g.withinRadius
          ? ('DALAM RADIUS — jarak ' + formatDistance(g.distanceM) + ' dari batas ' + formatDistance(g.radiusM) + '.')
          : ('DI LUAR RADIUS — jarak ' + formatDistance(g.distanceM) + ' melebihi batas ' + formatDistance(g.radiusM) + '.');
      } else {
        g.message = 'Koordinat lokasi tercatat (titik koordinat kegiatan belum dipatok).';
      }
      renderGpsCardOnly();
    };

    var onFinalError = function (err) {
      var code = err && err.code;
      if (code === 1) {
        g.status = 'DENIED';
        g.message = 'Izin lokasi ditolak. Aktifkan izin GPS pada setelan situs peramban lalu tekan Refresh GPS.';
      } else if (code === 2) {
        g.status = 'ERROR';
        g.message = 'Sinyal GPS tidak tersedia. Aktifkan Lokasi HP dan coba di ruang terbuka.';
      } else {
        g.status = 'ERROR';
        g.message = 'Pengambilan lokasi melewati batas waktu. Tekan Refresh GPS untuk mencoba lagi.';
      }
      renderGpsCardOnly();
    };

    // GPS 2-tahap: coba highAccuracy dulu, fallback akurasi standar bila timeout
    navigator.geolocation.getCurrentPosition(
      onPosSuccess,
      function (err) {
        if (err && err.code === 1) {
          onFinalError(err);
          return;
        }
        navigator.geolocation.getCurrentPosition(
          onPosSuccess,
          onFinalError,
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 15000 }
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  /* ------------------------------------------------------------------------
   * 5. KAMERA LIVE 9:16, FALLBACK <input capture> & BAKED WATERMARK 2-ZONA
   * ------------------------------------------------------------------------ */
  function stopCameraStream(markPausedBySystem) {
    var stream = state.camera.stream;
    if (stream && typeof stream.getTracks === 'function') {
      stream.getTracks().forEach(function (track) {
        try { track.stop(); } catch (_) {}
      });
    }
    state.camera.stream = null;
    var wasActive = state.camera.active;
    state.camera.active = false;
    state.camera.pausedBySystem = !!(markPausedBySystem && wasActive);
  }

  function startCameraStream(videoEl) {
    stopCameraStream(false);
    state.camera.error = '';

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      state.camera.error = 'Kamera langsung tidak didukung peramban ini. Gunakan tombol Ambil via Kamera HP di bawah.';
      updateCameraUiState();
      return Promise.resolve(false);
    }

    var constraints = {
      audio: false,
      video: {
        facingMode: { ideal: state.camera.facingMode },
        width: { ideal: TARGET_W },
        height: { ideal: TARGET_H },
        aspectRatio: { ideal: 9 / 16 }
      }
    };

    return navigator.mediaDevices.getUserMedia(constraints).then(function (stream) {
      state.camera.stream = stream;
      state.camera.active = true;
      state.camera.pausedBySystem = false;
      state.camera.error = '';

      if (videoEl) {
        videoEl.srcObject = stream;
        // Preview kamera depan di-mirror agar natural; teks watermark tetap tidak terbalik
        videoEl.style.transform = state.camera.facingMode === 'user' ? 'scaleX(-1)' : 'none';
        var playP = videoEl.play();
        if (playP && typeof playP.catch === 'function') playP.catch(function () {});
      }
      updateCameraUiState();
      return true;
    }).catch(function (err) {
      var name = err && err.name ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        state.camera.error = 'Izin kamera ditolak. Aktifkan izin kamera di peramban atau gunakan tombol Ambil via Kamera HP.';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        state.camera.error = 'Kamera tidak ditemukan pada perangkat ini. Gunakan tombol Ambil via Kamera HP.';
      } else {
        state.camera.error = 'Gagal membuka kamera langsung. Gunakan tombol Ambil via Kamera HP di bawah.';
      }
      state.camera.active = false;
      updateCameraUiState();
      return false;
    });
  }

  function switchCameraFacing(videoEl) {
    state.camera.facingMode = state.camera.facingMode === 'environment' ? 'user' : 'environment';
    return startCameraStream(videoEl);
  }

  function updateCameraUiState() {
    var panel = document.getElementById('keh-camera-panel');
    if (!panel) return;
    var errEl = panel.querySelector('#keh-cam-error');
    var pausedEl = panel.querySelector('#keh-cam-paused');
    var placeholder = panel.querySelector('#keh-cam-placeholder');
    var videoEl = panel.querySelector('#keh-cam-video');
    var liveCtrls = panel.querySelector('#keh-cam-live-controls');
    var btnStart = panel.querySelector('#btn-cam-start');

    if (errEl) {
      errEl.textContent = state.camera.error || '';
      errEl.classList.toggle('hidden', !state.camera.error);
    }
    if (pausedEl) {
      pausedEl.classList.toggle('hidden', !state.camera.pausedBySystem || state.camera.active);
    }
    if (videoEl) videoEl.classList.toggle('hidden', !state.camera.active);
    if (placeholder) placeholder.classList.toggle('hidden', state.camera.active);
    if (liveCtrls) liveCtrls.classList.toggle('hidden', !state.camera.active);
    if (btnStart) btnStart.classList.toggle('hidden', state.camera.active);
  }

  function loadLogoElementSafe() {
    var Core = getCore();
    var defaultLogo = (Core.DEFAULT_ASSETS && (Core.DEFAULT_ASSETS.logoSigma || Core.DEFAULT_ASSETS.logo)) || '';
    var src = (state.publicAssets && state.publicAssets.logoSigma) || defaultLogo;
    if (!src) return Promise.resolve(null);

    if (typeof Core.loadImageElement === 'function') {
      return Core.loadImageElement(src).catch(function () { return null; });
    }
    // Hanya terima Data URI / same-origin agar kanvas tidak pernah tainted
    var isData = src.indexOf('data:image/') === 0;
    var isSameOrigin = src.indexOf('./') === 0 || (global.location && src.indexOf(global.location.origin) === 0);
    if (!isData && !isSameOrigin) return Promise.resolve(null);

    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  function drawCoverImage(ctx, sourceEl, srcW, srcH, dstW, dstH, mirrorHorizontal) {
    var srcRatio = srcW / Math.max(1, srcH);
    var dstRatio = dstW / dstH;
    var sx = 0, sy = 0, sw = srcW, sh = srcH;

    if (srcRatio > dstRatio) {
      sw = srcH * dstRatio;
      sx = (srcW - sw) / 2;
    } else {
      sh = srcW / dstRatio;
      sy = (srcH - sh) / 2;
    }

    ctx.save();
    if (mirrorHorizontal) {
      ctx.translate(dstW, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(sourceEl, sx, sy, sw, sh, 0, 0, dstW, dstH);
    ctx.restore();
  }

  function wrapLines(ctx, text, maxW, maxLines) {
    var words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    var lines = [];
    var cur = words[0];
    for (var i = 1; i < words.length; i++) {
      var test = cur + ' ' + words[i];
      if (ctx.measureText(test).width <= maxW) {
        cur = test;
      } else {
        lines.push(cur);
        cur = words[i];
        if (maxLines && lines.length >= maxLines - 1) {
          var rest = words.slice(i + 1).join(' ');
          cur = rest ? (cur + ' ' + rest) : cur;
          break;
        }
      }
    }
    lines.push(cur);
    return maxLines ? lines.slice(0, maxLines) : lines;
  }

  function fitSingleLineWithEllipsis(ctx, text, maxW, startPx, minPx, fontWeight) {
    var raw = String(text || '').trim();
    var weight = fontWeight || '400';
    var size = startPx;

    while (size >= minPx) {
      ctx.font = weight + ' ' + size + 'px Inter, system-ui, -apple-system, sans-serif';
      if (ctx.measureText(raw).width <= maxW) {
        return { text: raw, size: size };
      }
      size -= 1;
    }

    ctx.font = weight + ' ' + minPx + 'px Inter, system-ui, -apple-system, sans-serif';
    var out = raw;
    while (out.length > 3 && ctx.measureText(out + '…').width > maxW) {
      out = out.slice(0, -1);
    }
    return { text: out + '…', size: minPx };
  }

  /**
   * Baked Watermark 2-Zona Kanonis (720x1280 JPEG < 300 KB):
   * - Atas Kiri: Logo SIGMA + "SIGMA" paling dominan + subjudul "Sistem Integrasi Guru Matematika"
   *   (Atas kanan dibiarkan bersih 100%).
   * - Bawah Kiri:
   *   (1) Nama Guru dominan besar & tebal;
   *   (2) Keterangan kegiatan;
   *   (3) "[Tempat Kegiatan] • [DD MMM YYYY, HH:mm WIB]" 1 baris, ukuran sama dgn (2),
   *       regular, auto-shrink measureText maks 648px, min 14px (fallback ellipsis).
   */
  function drawBakedWatermark(sourceEl, srcW, srcH, meta) {
    var m = meta || {};
    var canvas = document.createElement('canvas');
    canvas.width = TARGET_W;
    canvas.height = TARGET_H;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, TARGET_W, TARGET_H);
    drawCoverImage(ctx, sourceEl, srcW, srcH, TARGET_W, TARGET_H, !!m.mirror);

    return loadLogoElementSafe().then(function (logoImg) {
      // Vignette atas halus (Atas Kiri saja; Atas Kanan bersih)
      var topGrad = ctx.createLinearGradient(0, 0, 0, 175);
      topGrad.addColorStop(0, 'rgba(15, 23, 42, 0.72)');
      topGrad.addColorStop(0.65, 'rgba(15, 23, 42, 0.30)');
      topGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = topGrad;
      ctx.fillRect(0, 0, TARGET_W, 175);

      var padX = 36;
      var maxTextW = 648; // 720 - (36 * 2) = 648 px persis sesuai spesifikasi
      var textStartX = padX;

      if (logoImg) {
        try {
          ctx.drawImage(logoImg, padX, 30, 62, 62);
          textStartX = padX + 74;
        } catch (_) {}
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;

      // Atas Kiri: "SIGMA" paling dominan + subjudul "Sistem Integrasi Guru Matematika"
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 34px Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText('SIGMA', textStartX, 28);

      ctx.fillStyle = '#E2E8F0';
      ctx.font = '500 17px Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText('Sistem Integrasi Guru Matematika', textStartX, 68);

      // Vignette bawah halus
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      var botGrad = ctx.createLinearGradient(0, TARGET_H - 360, 0, TARGET_H);
      botGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
      botGrad.addColorStop(0.35, 'rgba(15, 23, 42, 0.62)');
      botGrad.addColorStop(1, 'rgba(15, 23, 42, 0.88)');
      ctx.fillStyle = botGrad;
      ctx.fillRect(0, TARGET_H - 360, TARGET_W, 360);

      // Hitung blok teks Bawah Kiri dari bawah ke atas agar rapi
      var line3Raw = (m.tempatKegiatan || 'Lokasi Kegiatan') + ' • ' + (m.watermarkTime || getWibNow().watermarkTime);
      var line2Raw = (m.namaKegiatan || 'Kegiatan MGMP Matematika Rayon 2') + (m.tipePresensi ? (' (' + m.tipePresensi + ')') : '');
      var line1Raw = m.namaGuru || 'Guru Matematika Rayon 2';

      // Baris 3: 1 baris, regular, ukuran dasar 22px (sama dgn baris 2), auto-shrink maks 648px min 14px
      var baseSubSize = 22;
      var line3Fit = fitSingleLineWithEllipsis(ctx, line3Raw, maxTextW, baseSubSize, 14, '400');

      // Baris 2: keterangan kegiatan, ukuran sama dengan baris 3 (atau 22px maks 2 baris)
      ctx.font = '500 ' + baseSubSize + 'px Inter, system-ui, -apple-system, sans-serif';
      var line2Lines = wrapLines(ctx, line2Raw, maxTextW, 2);

      // Baris 1: Nama Guru dominan besar & tebal (36px, maks 2 baris)
      ctx.font = '800 36px Inter, system-ui, -apple-system, sans-serif';
      var line1Lines = wrapLines(ctx, line1Raw, maxTextW, 2);

      var yBottom = TARGET_H - 38;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;

      // Render Baris 3 (paling bawah)
      yBottom -= (line3Fit.size + 4);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '400 ' + line3Fit.size + 'px Inter, system-ui, -apple-system, sans-serif';
      ctx.fillText(line3Fit.text, padX, yBottom);

      // Render Baris 2 (di atas baris 3)
      yBottom -= 8;
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '500 ' + baseSubSize + 'px Inter, system-ui, -apple-system, sans-serif';
      for (var i = line2Lines.length - 1; i >= 0; i--) {
        yBottom -= (baseSubSize + 6);
        ctx.fillText(line2Lines[i], padX, yBottom);
      }

      // Render Baris 1 (Nama Guru dominan)
      yBottom -= 10;
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 36px Inter, system-ui, -apple-system, sans-serif';
      for (var j = line1Lines.length - 1; j >= 0; j--) {
        yBottom -= 42;
        ctx.fillText(line1Lines[j], padX, yBottom);
      }

      // Kompresi adaptif ketat < 300 KB
      var qualities = [0.82, 0.74, 0.66, 0.58, 0.50, 0.42];
      var dataUrl = '';
      var bytes = 0;
      for (var qIdx = 0; qIdx < qualities.length; qIdx++) {
        dataUrl = canvas.toDataURL('image/jpeg', qualities[qIdx]);
        bytes = estimateDataUrlBytes(dataUrl);
        if (bytes < MAX_PHOTO_BYTES) break;
      }

      return {
        dataUrl: dataUrl,
        sizeBytes: bytes,
        capturedStamp: m.watermarkTime || getWibNow().watermarkTime
      };
    });
  }

  function buildWatermarkMeta() {
    var keg = getActiveKegiatan();
    var guru = getGuruById(state.form.idGuru);
    var now = getWibNow();
    return {
      namaGuru: guru ? guru.Nama_Gelar : 'Guru Matematika Rayon 2',
      namaKegiatan: keg ? keg.Nama_Kegiatan : 'Kegiatan MGMP Matematika Rayon 2',
      tempatKegiatan: (keg && keg.Tempat) ? keg.Tempat : 'Rayon 2 Kabupaten Pandeglang',
      tipePresensi: state.form.tipePresensi,
      watermarkTime: now.watermarkTime
    };
  }

  function captureLiveFrame(videoEl) {
    if (!videoEl || !state.camera.active || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
      toast('Kamera belum siap menangkap gambar. Tunggu sebentar atau gunakan tombol Ambil via Kamera HP.', 'warning');
      return;
    }

    var meta = buildWatermarkMeta();
    var isFront = state.camera.facingMode === 'user';

    drawBakedWatermark(videoEl, videoEl.videoWidth, videoEl.videoHeight, Object.assign({}, meta, {
      mirror: isFront
    })).then(function (res) {
      state.form.photo = {
        dataUrl: res.dataUrl,
        source: 'LIVE',
        sizeBytes: res.sizeBytes,
        capturedStamp: res.capturedStamp
      };
      stopCameraStream(false);
      playSound('success');
      toast('Foto 9:16 ber-watermark berhasil direkam (' + formatBytes(res.sizeBytes) + ').', 'success');
      renderActiveTabContent();
    }).catch(function () {
      toast('Gagal memproses foto dari kamera. Silakan ulangi atau gunakan Ambil via Kamera HP.', 'error');
    });
  }

  /**
   * Fallback <input type="file" accept="image/*" capture="environment">
   * Memakai createImageBitmap(file) -> fallback Image + URL.createObjectURL(file)
   * WAJIB memanggil bitmap.close() & URL.revokeObjectURL() di blok finally
   * (anti-crash RAM GPU iOS) serta memberi pesan ramah bila HEIC gagal dibaca.
   */
  function handleFallbackPhotoFile(file) {
    if (!file) return;
    if (file.size <= 0) {
      toast('Berkas foto kosong tidak dapat diproses.', 'warning');
      return;
    }
    if (file.size > MAX_RAW_PHOTO_BYTES) {
      toast('Ukuran foto mentah terlalu besar (> 15 MB). Ambil ulang dengan resolusi lebih rendah.', 'warning');
      return;
    }

    var lowerName = String(file.name || '').toLowerCase();
    var lowerType = String(file.type || '').toLowerCase();
    var isHeicSuspect = lowerName.endsWith('.heic') || lowerName.endsWith('.heif') || lowerType.indexOf('heic') !== -1 || lowerType.indexOf('heif') !== -1;

    var meta = buildWatermarkMeta();
    var bitmap = null;
    var objectUrl = null;

    var decodePromise = (typeof global.createImageBitmap === 'function')
      ? global.createImageBitmap(file).then(function (bmp) {
          bitmap = bmp;
          return { el: bmp, w: bmp.width, h: bmp.height };
        }).catch(function () {
          return decodeViaImageElement(file).then(function (res) {
            objectUrl = res.objectUrl;
            return { el: res.img, w: res.img.naturalWidth || res.img.width, h: res.img.naturalHeight || res.img.height };
          });
        })
      : decodeViaImageElement(file).then(function (res) {
          objectUrl = res.objectUrl;
          return { el: res.img, w: res.img.naturalWidth || res.img.width, h: res.img.naturalHeight || res.img.height };
        });

    decodePromise.then(function (decoded) {
      return drawBakedWatermark(decoded.el, decoded.w, decoded.h, Object.assign({}, meta, { mirror: false }));
    }).then(function (result) {
      state.form.photo = {
        dataUrl: result.dataUrl,
        source: 'FALLBACK',
        sizeBytes: result.sizeBytes,
        capturedStamp: result.capturedStamp
      };
      stopCameraStream(false);
      playSound('success');
      toast('Foto berhasil diproses ke 9:16 ber-watermark (' + formatBytes(result.sizeBytes) + ').', 'success');
      renderActiveTabContent();
    }).catch(function () {
      if (isHeicSuspect) {
        toast('Format foto HEIC/HEIF tidak dapat dibaca peramban ini. Ubah pengaturan kamera HP ke format "Paling Kompatibel (JPG)" atau gunakan Kamera Live.', 'warning');
      } else {
        toast('Berkas gambar gagal dibaca. Gunakan foto JPG, PNG, atau WEBP.', 'warning');
      }
    }).finally(function () {
      if (bitmap && typeof bitmap.close === 'function') {
        try { bitmap.close(); } catch (_) {}
      }
      if (objectUrl) {
        try { URL.revokeObjectURL(objectUrl); } catch (_) {}
      }
    });
  }

  function decodeViaImageElement(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ img: img, objectUrl: url }); };
      img.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (_) {}
        reject(new Error('IMAGE_DECODE_FAILED'));
      };
      img.src = url;
    });
  }

  /* ------------------------------------------------------------------------
   * 6. APPLY DATA, CACHE INDEXEDDB & KOMUNIKASI API
   * ------------------------------------------------------------------------ */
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
        rawPengurus.map(normalizePengurus).filter(isPengurusEligibleForKehadiran)
      );
    }
    if (data.publicAssets && typeof data.publicAssets === 'object') {
      state.publicAssets = Object.assign({}, state.publicAssets, data.publicAssets);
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
      if (data.protectedAssetVersion !== undefined) state.versions.protectedAssetVersion = Number(data.protectedAssetVersion) || state.versions.protectedAssetVersion;
    }

    if (data.pengaturan || data.Pengaturan) {
      state.pengaturan = Object.assign({}, state.pengaturan, normalizePengaturanMap(data.pengaturan || data.Pengaturan));
    }

    var rawKeg = data.kegiatan || data.Kegiatan || data.kegiatanList;
    if (Array.isArray(rawKeg)) {
      state.kegiatan = rawKeg.map(normalizeKegiatan).filter(function (k) { return k.ID_Kegiatan; });
    }

    var rawGuru = data.guruList || data.dataGuru || data.Data_Guru || data.guru;
    if (Array.isArray(rawGuru)) {
      state.guru = sortByNameAZ(
        rawGuru.map(normalizeGuru).filter(function (g) { return g.ID_Guru; })
      );
    }

    var rawKasMap = data.guruStatusKas || data.kasStatusList || data.statusKasList;
    if (Array.isArray(rawKasMap)) {
      var map = {};
      rawKasMap.forEach(function (item) {
        if (!item) return;
        var id = String(item.idGuru || item.ID_Guru || '').trim();
        var st = String(item.statusKas || item.status || '').trim().toUpperCase();
        if (id && st) map[id] = st;
      });
      state.guruStatusKasMap = map;
    } else if (rawKasMap && typeof rawKasMap === 'object') {
      state.guruStatusKasMap = Object.assign({}, state.guruStatusKasMap, rawKasMap);
    }

    var rawPres = data.presensi || data.Presensi || data.presensiList;
    if (Array.isArray(rawPres)) {
      state.presensi = rawPres.map(normalizePresensi).filter(function (p) { return p.ID_Presensi; });
    }

    if (data.publicAssets && typeof data.publicAssets === 'object') {
      state.publicAssets = Object.assign({}, state.publicAssets, data.publicAssets);
      if (typeof Core.savePublicAssets === 'function') {
        Core.savePublicAssets(data.publicAssets, state.versions.publicAssetVersion || 0);
      }
    }

    if (data.protectedAssets && typeof data.protectedAssets === 'object') {
      state.protectedAssets = Object.assign({}, state.protectedAssets, data.protectedAssets);
      if (typeof Core.saveProtectedAssets === 'function') {
        Core.saveProtectedAssets(SCOPE, data.protectedAssets, state.versions.protectedAssetVersion || 0);
      }
    }

    evaluateGpsAgainstActiveKegiatan();
    persistScopeCache();
  }

  function persistScopeCache() {
    var Core = getCore();
    if (typeof Core.cacheSet !== 'function') return;
    Core.cacheSet(CACHE_SCOPE_KEY, {
      versions: state.versions,
      pengaturan: state.pengaturan,
      kegiatan: state.kegiatan,
      guru: state.guru,
      guruStatusKasMap: state.guruStatusKasMap,
      presensi: state.presensi,
      savedAt: Date.now()
    });
  }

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
    var action = (o.delta && state.versions.syncVersion > 0) ? 'syncDelta' : 'getScopeBootstrap';
    var payload = {
      scope: SCOPE,
      token: state.session.token,
      syncVersion: state.versions.syncVersion || 0,
      settingsVersion: state.versions.settingsVersion || 0,
      publicAssetVersion: state.versions.publicAssetVersion || 0,
      protectedAssetVersion: state.versions.protectedAssetVersion || 0
    };

    return Core.request(action, payload).then(function (res) {
      state.syncing = false;
      if (res && res.ok) {
        if (res.data) {
          if (res.data.changed === false && action === 'syncDelta') {
            if (!o.silent) toast('Data Jejak Kehadiran sudah paling mutakhir.', 'success');
          } else {
            applyScopeData(res.data);
            renderActiveTabContent();
            if (!o.silent) toast('Data Jejak Kehadiran berhasil disinkronkan.', 'success');
          }
        }
        return res;
      }
      if (!o.silent || (res && res.error && res.error.code === 'AUTH_EXPIRED')) {
        handleApiErrorCode(res && res.error, 'Gagal memuat data Jejak Kehadiran.');
      }
      return res;
    }).catch(function () {
      state.syncing = false;
      if (!o.silent) toast('Koneksi tidak stabil. Menampilkan data tersimpan.', 'warning');
      return { ok: false };
    });
  }

  function performLogin(idGuru, pin, btnEl) {
    var Core = getCore();
    if (!idGuru) {
      toast('Pilih nama operator/pengurus terlebih dahulu.', 'warning');
      return;
    }
    if (!pin || pin.length < 4) {
      toast('Masukkan PIN Presensi terlebih dahulu.', 'warning');
      return;
    }

    withSubmitLock('kehadiran-login', btnEl, function () {
      return Core.request('loginPengurus', {
        scope: SCOPE,
        idGuru: idGuru,
        ID_Guru: idGuru,
        password: pin,
        includeBootstrap: true,
        publicAssetVersion: state.versions.publicAssetVersion || 0,
        protectedAssetVersion: state.versions.protectedAssetVersion || 0
      }, { noRetry: true }).then(function (res) {
        if (!res || !res.ok) {
          playSound('error');
          handleApiErrorCode(res && res.error, 'PIN Presensi salah atau akun tidak memiliki izin modul Kehadiran.');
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
          namaGelar: actor.namaGelar || actor.Nama_Gelar || matched.namaGelar || 'Operator Presensi',
          jabatan: actor.jabatan || actor.Jabatan || matched.jabatan || 'Pengurus',
          exp: d.exp || 0
        });
        state.idleLockedReason = '';

        var bootPayload = d.bootstrap || d.scopeData || d;
        applyScopeData(bootPayload);

        playSound('success');
        toast('Login berhasil. Operator aktif: ' + (state.session.namaGelar || ''), 'success');
        updateNavigationUi();
        renderMainView();

        if (!Array.isArray(bootPayload.kegiatan) && !Array.isArray(bootPayload.Kegiatan)) {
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
    state.form.photo = { dataUrl: '', source: '', sizeBytes: 0, capturedStamp: '' };
    updateNavigationUi();
    renderMainView();
    toast('Anda telah keluar dari Jejak Kehadiran.', 'info');
  }

  /* ------------------------------------------------------------------------
   * 7. SHELL, NAVIGASI 4 SLOT & ROUTER (presensi | galeri | rekap | home)
   * ------------------------------------------------------------------------ */
  function updateNavigationUi() {
    var Layout = getLayout();
    var isAuthed = !!(state.session && state.session.token);

    var navItems = isAuthed
      ? [
          {
            key: 'presensi',
            label: 'Presensi',
            mobileLabel: 'Presensi',
            icon: 'camera',
            onClick: function () { switchTab('presensi'); }
          },
          {
            key: 'galeri',
            label: 'Galeri Bukti',
            mobileLabel: 'Galeri',
            icon: 'image',
            onClick: function () { switchTab('galeri'); }
          },
          {
            key: 'rekap',
            label: 'Rekap Kehadiran',
            mobileLabel: 'Rekap',
            icon: 'chart',
            onClick: function () { switchTab('rekap'); }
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
              title: 'Keluar dari Jejak Kehadiran',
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
          if (isAuthed) fetchScopeBootstrap({ force: true, delta: false, silent: false });
          else fetchPublicBootstrap(false);
        }
      });
    }

    if (typeof Layout.setNavItems === 'function') {
      var footerHtml = isAuthed
        ? '<div style="padding:0.7rem 0.75rem;border-radius:0.95rem;background:rgba(255,255,255,0.07);margin-bottom:0.65rem;">' +
            '<div style="font-size:0.75rem;font-weight:700;color:#FFFFFF;" class="truncate">' + esc(state.session.namaGelar || 'Operator') + '</div>' +
            '<div style="font-size:0.68rem;color:#93C5FD;margin-top:2px;">' + esc(state.session.jabatan || 'Pengurus') + ' • Jejak Kehadiran</div>' +
            '<button type="button" id="keh-sidebar-logout" style="margin-top:0.55rem;width:100%;padding:0.4rem 0.6rem;border-radius:0.65rem;background:rgba(244,63,94,0.18);color:#FDA4AF;font-size:0.72rem;font-weight:700;border:none;cursor:pointer;">Keluar Sesi</button>' +
          '</div>'
        : '<div style="padding:0.65rem 0.75rem;border-radius:0.9rem;background:rgba(255,255,255,0.06);margin-bottom:0.6rem;">' +
            '<div style="font-size:0.76rem;font-weight:700;color:#FFFFFF;">Jejak Kehadiran</div>' +
            '<div style="font-size:0.68rem;color:#93C5FD;margin-top:2px;">Login Operator Presensi</div>' +
          '</div>';

      Layout.setNavItems(navItems, isAuthed ? state.activeTab : 'home', {
        sidebarFooterHtml: footerHtml
      });

      var sideLogout = document.getElementById('keh-sidebar-logout');
      if (sideLogout) sideLogout.addEventListener('click', handleLogout);
    }
  }

  function switchTab(tabKey) {
    if (enforceIdleCheck()) return;
    if (ALLOWED_TABS.indexOf(tabKey) === -1) tabKey = 'presensi';
    if (state.activeTab === 'presensi' && tabKey !== 'presensi') {
      stopCameraStream(false);
      stopClockTimer();
    }
    state.activeTab = tabKey;
    touchSessionActivity();

    try {
      var url = new URL(global.location.href);
      url.searchParams.set('tab', tabKey);
      global.history.replaceState(null, '', url.pathname + url.search);
    } catch (_) {}

    updateNavigationUi();
    renderActiveTabContent();
  }

  function buildContext() {
    return {
      scope: SCOPE,
      getState: function () { return state; },
      setState: function (patch) {
        if (!patch || typeof patch !== 'object') return;
        if (Array.isArray(patch.presensi)) {
          state.presensi = patch.presensi.map(normalizePresensi);
        }
        persistScopeCache();
      },
      syncAfterMutation: function () {
        return fetchScopeBootstrap({ silent: true, force: true });
      },
      syncNow: function (opts) {
        return fetchScopeBootstrap(opts || { force: true });
      },
      getSession: function () { return state.session; },
      getPengaturan: function () { return state.pengaturan; },
      getPublicAssets: function () { return state.publicAssets; },
      getProtectedAssets: function () { return state.protectedAssets; },
      getActiveKegiatan: getActiveKegiatan,
      getLatestKegiatan: getLatestKegiatan,
      getKegiatanById: getKegiatanById,
      getGuruById: getGuruById,
      getGuruStatusKas: getGuruStatusKas,
      switchTab: switchTab,
      stopCameraStream: function () { stopCameraStream(false); },
      enforceIdleCheck: enforceIdleCheck,
      touchActivity: touchSessionActivity,
      handleApiError: handleApiErrorCode,
      formatTanggal: formatTanggal,
      formatDistance: formatDistance,
      esc: esc,
      toast: toast,
      playSound: playSound
    };
  }

  function ensureWorkspaceContainer() {
    var mainEl = document.getElementById('app-main');
    if (!mainEl) return null;
    var banners = document.getElementById('system-banners-root');
    var ws = document.getElementById('kehadiran-workspace');
    if (!ws) {
      mainEl.innerHTML = '';
      if (banners) mainEl.appendChild(banners);
      ws = document.createElement('div');
      ws.id = 'kehadiran-workspace';
      ws.className = 'space-y-4';
      mainEl.appendChild(ws);
    }
    return ws;
  }

  function renderMainView() {
    var host = ensureWorkspaceContainer();
    if (!host) return;

    if (state.systemActivated === false) {
      stopCameraStream(false);
      stopClockTimer();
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
      stopCameraStream(false);
      stopClockTimer();
      renderLoginGate(host);
      return;
    }

    host.innerHTML = '<div id="keh-tab-content" class="min-w-0"></div>';
    renderActiveTabContent();
  }

  function renderActiveTabContent() {
    if (!state.session || !state.session.token) {
      renderMainView();
      return;
    }
    var host = document.getElementById('keh-tab-content');
    if (!host) {
      renderMainView();
      return;
    }

    var ctx = buildContext();
    if (global.KehadiranGaleri && typeof global.KehadiranGaleri.init === 'function') {
      global.KehadiranGaleri.init(ctx);
    }

    if (state.activeTab === 'galeri') {
      stopClockTimer();
      if (global.KehadiranGaleri && typeof global.KehadiranGaleri.renderGaleri === 'function') {
        global.KehadiranGaleri.renderGaleri(host, ctx);
      } else {
        renderModulePendingNotice(host, 'Galeri Bukti Presensi 9:16', 'js/pages/kehadiran-galeri.js');
      }
      return;
    }

    if (state.activeTab === 'rekap') {
      stopClockTimer();
      if (global.KehadiranGaleri && typeof global.KehadiranGaleri.renderRekap === 'function') {
        global.KehadiranGaleri.renderRekap(host, ctx);
      } else {
        renderModulePendingNotice(host, 'Rekap Kehadiran & Cetak Resmi', 'js/pages/kehadiran-galeri.js');
      }
      return;
    }

    renderPresensiView(host);
    startClockTimer();
  }

  function renderModulePendingNotice(host, title, fileName) {
    var Layout = getLayout();
    if (typeof Layout.renderEmptyState === 'function') {
      host.innerHTML = Layout.renderEmptyState({
        icon: 'image',
        title: title + ' Menunggu Modul',
        description: 'Pasang file ' + fileName + ' (Langkah 27 / Sesi 26) untuk mengaktifkan tab ini.'
      });
    } else {
      host.innerHTML = '<div class="rounded-3xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-600">' + esc(title) + ' menunggu ' + esc(fileName) + '.</div>';
    }
  }

  /* ------------------------------------------------------------------------
   * 8. TAMPILAN LOGIN OPERATOR PRESENSI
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
              icon('camera', 24) +
            '</div>' +
            '<div class="min-w-0">' +
              '<div class="text-[11px] font-bold text-blue-700 uppercase tracking-wide">Login Operator Presensi</div>' +
              '<h1 class="text-lg font-extrabold text-slate-900 leading-tight">Jejak Kehadiran SIGMA R-2</h1>' +
              '<p class="text-xs text-slate-500 mt-0.5">Catat presensi GPS &amp; kamera 9:16, kelola galeri bukti, dan cetak rekap resmi.</p>' +
            '</div>' +
          '</div>' +

          (state.idleLockedReason
            ? '<div class="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-900 leading-relaxed">' +
                esc(state.idleLockedReason) +
              '</div>'
            : '') +

          '<form id="form-keh-login" class="space-y-3" novalidate>' +
            '<div>' +
              '<label class="form-label" for="keh-login-search">Cari Nama Operator</label>' +
              '<input id="keh-login-search" type="search" value="' + esc(state.loginForm.search) + '" placeholder="Ketik nama pengurus..." class="input-field text-xs">' +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="keh-login-guru">Pengurus Berizin (A–Z) <span class="text-rose-500">*</span></label>' +
              (state.pengurusList.length === 0
                ? '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">Daftar pengurus berizin Jejak Kehadiran belum tersedia. Tekan <strong>Sinkron</strong> atau atur izin modul di Pengaturan Ketua.</div>'
                : '<select id="keh-login-guru" class="select-field text-xs font-bold" required>' +
                    '<option value="">-- Pilih Nama Operator --</option>' +
                    filtered.map(function (p) {
                      var sel = p.idGuru === state.loginForm.idGuru ? ' selected' : '';
                      return '<option value="' + esc(p.idGuru) + '"' + sel + '>' + esc(p.namaGelar + ' — ' + p.jabatan) + '</option>';
                    }).join('') +
                  '</select>') +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="keh-login-pin">PIN Presensi <span class="text-rose-500">*</span></label>' +
              '<div class="relative">' +
                '<input id="keh-login-pin" type="password" autocomplete="current-password" placeholder="Masukkan PIN Presensi..." class="input-field text-xs pr-16" required>' +
                '<button type="button" id="btn-keh-toggle-pin" class="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg text-[11px] font-bold text-slate-500 hover:text-slate-800">Lihat</button>' +
              '</div>' +
            '</div>' +

            '<div class="flex items-center justify-between gap-2 pt-1">' +
              '<a href="./index.html" class="btn-secondary text-xs">Beranda</a>' +
              '<button type="submit" id="btn-keh-login" class="btn-primary text-xs"' + (state.pengurusList.length === 0 ? ' disabled' : '') + '>' +
                icon('lock', 15) + '<span>Masuk Operator</span>' +
              '</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</div>';

    var searchInp = host.querySelector('#keh-login-search');
    if (searchInp) {
      searchInp.addEventListener('input', function () {
        var pos = searchInp.selectionStart;
        state.loginForm.search = searchInp.value;
        renderLoginGate(host);
        var restored = host.querySelector('#keh-login-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var guruSel = host.querySelector('#keh-login-guru');
    if (guruSel) {
      guruSel.addEventListener('change', function () {
        state.loginForm.idGuru = guruSel.value;
      });
    }

    var toggleBtn = host.querySelector('#btn-keh-toggle-pin');
    var pinInp = host.querySelector('#keh-login-pin');
    if (toggleBtn && pinInp) {
      toggleBtn.addEventListener('click', function () {
        var isPwd = pinInp.type === 'password';
        pinInp.type = isPwd ? 'text' : 'password';
        toggleBtn.textContent = isPwd ? 'Sembunyi' : 'Lihat';
      });
    }

    var form = host.querySelector('#form-keh-login');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var idVal = guruSel ? guruSel.value : state.loginForm.idGuru;
        var pinVal = pinInp ? pinInp.value : '';
        performLogin(idVal, pinVal, host.querySelector('#btn-keh-login'));
      });
    }
  }

  /* ------------------------------------------------------------------------
   * 9. JAM WIB REAL-TIME (DIBERSIHKAN DI pagehide & visibilitychange)
   * ------------------------------------------------------------------------ */
  function startClockTimer() {
    stopClockTimer();
    updateClockEl();
    state.clockTimerId = global.setInterval(updateClockEl, 1000);
  }

  function stopClockTimer() {
    if (state.clockTimerId !== null) {
      global.clearInterval(state.clockTimerId);
      state.clockTimerId = null;
    }
  }

  function updateClockEl() {
    var el = document.getElementById('keh-live-clock');
    if (el) el.textContent = getWibNow().fullHeaderLabel;
  }

  /* ------------------------------------------------------------------------
   * 10. RENDER TAB PRESENSI (GPS, KAMERA 9:16, MATRIKS 2 ARAH)
   * ------------------------------------------------------------------------ */
  function buildGpsCardInnerHtml() {
    var g = state.form.gps;
    var keg = getActiveKegiatan();
    evaluateGpsAgainstActiveKegiatan();

    var badgeCls = 'bg-slate-100 text-slate-600';
    var badgeTxt = 'Belum Dicek';
    if (g.status === 'LOADING') {
      badgeCls = 'bg-blue-50 text-blue-700';
      badgeTxt = 'Mencari GPS...';
    } else if (g.status === 'OK') {
      if (g.hasTarget && g.withinRadius === false) {
        badgeCls = 'bg-rose-100 text-rose-800';
        badgeTxt = 'DI LUAR RADIUS';
      } else {
        badgeCls = 'bg-emerald-100 text-emerald-800';
        badgeTxt = g.hasTarget ? 'DALAM RADIUS' : 'GPS TERCATAT';
      }
    } else if (g.status === 'DENIED' || g.status === 'UNAVAILABLE' || g.status === 'ERROR') {
      badgeCls = 'bg-rose-100 text-rose-800';
      badgeTxt = 'GPS BERMASALAH';
    }

    var venueMapsUrl = (keg && keg.latNum !== null && keg.lngNum !== null && !(keg.latNum === 0 && keg.lngNum === 0))
      ? ('https://www.google.com/maps?q=' + encodeURIComponent(keg.latNum + ',' + keg.lngNum))
      : '';

    return (
      '<div class="flex items-center justify-between gap-2 flex-wrap">' +
        '<div>' +
          '<div class="text-xs font-extrabold text-slate-900">2. Validasi Lokasi GPS (Haversine)</div>' +
          '<div class="text-[11px] text-slate-500 mt-0.5">' +
            (g.hasTarget
              ? ('Batas radius: <strong>' + esc(formatDistance(g.radiusM)) + '</strong> • Batas akurasi ideal: &le; ' + getMaxGpsAccuracyMeter() + ' m.')
              : 'Koordinat target kegiatan tidak dipatok; lokasi dicatat sebagai metadata presensi.') +
          '</div>' +
        '</div>' +
        '<span class="px-2.5 py-1 rounded-full text-[10px] font-extrabold ' + badgeCls + '">' + esc(badgeTxt) + '</span>' +
      '</div>' +

      (g.message
        ? '<p class="text-[11px] mt-2 leading-relaxed ' +
            (g.status === 'OK' && g.withinRadius !== false ? 'text-emerald-700 font-semibold' : (g.status === 'LOADING' ? 'text-blue-700' : 'text-rose-700 font-semibold')) + '">' +
            esc(g.message) +
          '</p>'
        : '') +

      (g.status === 'OK' && g.lowAccuracy
        ? '<div class="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-semibold text-amber-900 mt-2">' +
            'Peringatan Akurasi Rendah: ±' + g.accuracy + ' m (melebihi ambang ' + getMaxGpsAccuracyMeter() + ' m). Pindah ke area terbuka lalu tekan <strong>Refresh GPS</strong>.' +
          '</div>'
        : '') +

      (g.status === 'OK'
        ? '<div class="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2.5 text-[11px]">' +
            '<div class="rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-1.5">' +
              '<div class="text-slate-400 text-[10px]">Koordinat Operator</div>' +
              '<div class="font-mono font-bold text-slate-800">' + g.lat.toFixed(6) + ', ' + g.lng.toFixed(6) + '</div>' +
            '</div>' +
            '<div class="rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-1.5">' +
              '<div class="text-slate-400 text-[10px]">Akurasi GPS</div>' +
              '<div class="font-bold ' + (g.lowAccuracy ? 'text-amber-700' : 'text-slate-800') + '">± ' + (g.accuracy !== null ? g.accuracy : '-') + ' m</div>' +
            '</div>' +
            (g.hasTarget
              ? '<div class="rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-1.5 col-span-2 sm:col-span-1">' +
                  '<div class="text-slate-400 text-[10px]">Jarak Haversine</div>' +
                  '<div class="font-extrabold ' + (g.withinRadius ? 'text-emerald-700' : 'text-rose-700') + '">' + esc(formatDistance(g.distanceM)) + '</div>' +
                '</div>'
              : '') +
          '</div>'
        : '') +

      '<div class="flex items-center gap-2 flex-wrap mt-3">' +
        '<button type="button" id="btn-keh-gps" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"' + (g.status === 'LOADING' ? ' disabled' : '') + '>' +
          icon('location', 14) +
          '<span>' + (g.status === 'OK' ? 'Refresh GPS' : 'Ambil Lokasi GPS') + '</span>' +
        '</button>' +
        (venueMapsUrl
          ? '<a href="' + esc(venueMapsUrl) + '" target="_blank" rel="noopener noreferrer" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1 transition">' +
              icon('link', 13) + '<span>Titik Lokasi Kegiatan</span>' +
            '</a>'
          : '') +
      '</div>'
    );
  }

  function renderGpsCardOnly() {
    var box = document.getElementById('keh-gps-card');
    if (!box) return;
    box.innerHTML = buildGpsCardInnerHtml();
    var btn = box.querySelector('#btn-keh-gps');
    if (btn) btn.addEventListener('click', acquireGpsLocation);
  }

  function renderPresensiView(host) {
    var f = state.form;
    var keg = getActiveKegiatan();
    var guruAktif = sortByNameAZ(state.guru.filter(function (g) { return g.Status_Aktif === 'AKTIF'; }));

    var q = f.guruSearch.trim().toLowerCase();
    var guruFiltered = guruAktif.filter(function (g) {
      if (!q) return true;
      return (g.Nama_Gelar + ' ' + g.Jabatan).toLowerCase().indexOf(q) !== -1;
    });

    if (keg && f.idGuru) {
      autoAdjustTipeForGuru(keg.ID_Kegiatan, f.idGuru);
    }

    var matrix = (keg && f.idGuru) ? evaluateTipeMatrix(keg.ID_Kegiatan, f.idGuru) : null;
    var isSakitIzin = f.tipePresensi === 'SAKIT' || f.tipePresensi === 'IZIN';
    var canSubmit = !!(keg && (!matrix || matrix.allowed[f.tipePresensi]));

    host.innerHTML =
      '<div class="space-y-4 max-w-3xl mx-auto">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">' +
            '<div class="min-w-0">' +
              '<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold mb-1.5">' +
                '<span>Operator: ' + esc((state.session && state.session.namaGelar) || '-') + '</span>' +
              '</div>' +
              '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Catat Presensi Kegiatan</h1>' +
              '<div id="keh-live-clock" class="text-xs font-bold text-blue-700 mt-1">' + esc(getWibNow().fullHeaderLabel) + '</div>' +
            '</div>' +
            (keg
              ? '<span class="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold shrink-0">KEGIATAN AKTIF</span>'
              : '<span class="px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-extrabold shrink-0">TIDAK ADA KEGIATAN AKTIF</span>') +
          '</div>' +

          (keg
            ? '<div class="mt-3 rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1">' +
                '<div class="text-sm font-extrabold text-slate-900 break-words">' + esc(keg.Nama_Kegiatan) + '</div>' +
                '<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">' +
                  (keg.Tempat ? '<span><strong>Tempat:</strong> ' + esc(keg.Tempat) + '</span>' : '') +
                  (keg.Mulai_WIB ? '<span><strong>Mulai:</strong> ' + esc(formatTanggal(keg.Mulai_WIB)) + ' WIB</span>' : '') +
                  '<span><strong>Radius GPS:</strong> ' + esc(formatDistance(keg.Radius_Meter)) + '</span>' +
                '</div>' +
              '</div>'
            : '<div class="mt-3 rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 leading-relaxed">' +
                '<strong>Presensi Belum Dapat Dilakukan:</strong> Saat ini belum ada kegiatan berstatus <code>AKTIF</code> yang ditandai sebagai kegiatan berlangsung (<code>Is_Current = TRUE</code>). Minta Ketua mengaktifkan kegiatan di menu <strong>Pengaturan → Kegiatan &amp; Lokasi</strong>.' +
              '</div>') +
        '</div>' +

        '<form id="form-keh-presensi" class="space-y-4" novalidate>' +
          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-3">' +
            '<div class="text-xs font-extrabold text-slate-900">1. Pilih Guru Aktif (A–Z) &amp; Tipe Presensi</div>' +

            '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">' +
              '<div>' +
                '<label class="form-label" for="keh-guru-search">Pencarian Cepat Guru</label>' +
                '<input id="keh-guru-search" type="search" value="' + esc(f.guruSearch) + '" placeholder="Ketik nama guru..." class="input-field text-xs">' +
              '</div>' +
              '<div>' +
                '<label class="form-label" for="keh-guru-select">Nama Guru Aktif <span class="text-rose-500">*</span></label>' +
                '<select id="keh-guru-select" class="select-field text-xs font-bold" required' + (!keg ? ' disabled' : '') + '>' +
                  '<option value="">-- Pilih Nama Guru (' + guruFiltered.length + ') --</option>' +
                  guruFiltered.map(function (g) {
                    var sel = g.ID_Guru === f.idGuru ? ' selected' : '';
                    return '<option value="' + esc(g.ID_Guru) + '"' + sel + '>' + esc(g.Nama_Gelar) + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
            '</div>' +

            (matrix && matrix.existing.length > 0
              ? '<div class="rounded-2xl bg-blue-50/80 border border-blue-200 p-3 text-xs text-blue-950 space-y-1">' +
                  '<div class="font-extrabold">Riwayat Aktif Kegiatan Ini:</div>' +
                  '<div class="flex flex-wrap gap-1.5">' +
                    matrix.existing.map(function (r) {
                      return '<span class="px-2.5 py-0.5 rounded-full bg-white border border-blue-200 text-[11px] font-bold text-blue-900">' +
                        esc(r.Tipe_Presensi) + (r.Waktu_WIB ? (' • ' + esc(String(r.Waktu_WIB).slice(11, 16)) + ' WIB') : '') +
                      '</span>';
                    }).join('') +
                  '</div>' +
                  (!matrix.anyAllowed
                    ? '<div class="text-[11px] font-semibold text-amber-800 pt-1">Seluruh slot presensi untuk guru ini sudah terisi. Gunakan tab <strong>Galeri</strong> untuk membatalkan (Void) bila perlu koreksi.</div>'
                    : '') +
                '</div>'
              : '') +

            '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">' +
              TIPE_DEFS.map(function (td) {
                var active = f.tipePresensi === td.key;
                var disallowed = !!(matrix && !matrix.allowed[td.key]);
                return (
                  '<button type="button" data-keh-tipe="' + td.key + '"' + (disallowed ? ' disabled title="' + esc(matrix.reason[td.key]) + '"' : '') +
                    ' class="rounded-2xl border p-2.5 text-center transition ' +
                    (disallowed
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-70'
                      : (active ? td.activeCls + ' shadow-sm' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50')) + '">' +
                    '<div class="text-xs font-extrabold">' + esc(td.label) + '</div>' +
                    '<div class="text-[10px] leading-tight mt-0.5 opacity-80">' +
                      esc(disallowed ? 'Terkunci' : td.desc) +
                    '</div>' +
                  '</button>'
                );
              }).join('') +
            '</div>' +

            (isSakitIzin
              ? '<div>' +
                  '<label class="form-label" for="keh-keterangan">Keterangan ' + esc(f.tipePresensi) + ' <span class="text-rose-500">*</span></label>' +
                  '<textarea id="keh-keterangan" rows="3" maxlength="300" class="textarea-field text-xs" placeholder="Tuliskan alasan sakit atau izin secara singkat...">' + esc(f.keterangan) + '</textarea>' +
                '</div>'
              : '<div>' +
                  '<label class="form-label" for="keh-keterangan">Catatan Tambahan (Opsional)</label>' +
                  '<input id="keh-keterangan" type="text" maxlength="200" value="' + esc(f.keterangan) + '" placeholder="Opsional..." class="input-field text-xs">' +
                '</div>') +
          '</div>' +

          (!isSakitIzin
            ? '<div id="keh-gps-card" class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
                buildGpsCardInnerHtml() +
              '</div>'
            : '<div class="rounded-3xl bg-emerald-50/70 border border-emerald-200 px-4 py-3 text-xs text-emerald-900 font-semibold">' +
                'Status <strong>' + esc(f.tipePresensi) + '</strong> bebas validasi GPS dan foto bersifat opsional.' +
              '</div>') +

          '<div id="keh-camera-panel" class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-3">' +
            '<div class="flex items-center justify-between gap-2 flex-wrap">' +
              '<div>' +
                '<div class="text-xs font-extrabold text-slate-900">' +
                  (isSakitIzin ? '2.' : '3.') + ' Foto Bukti 9:16 Ber-Watermark ' +
                  (isSakitIzin ? '<span class="text-slate-400 font-semibold">(Opsional)</span>' : '<span class="text-rose-500">*</span>') +
                '</div>' +
                '<div class="text-[11px] text-slate-500 mt-0.5">Potret 9:16 (720×1280, &lt; 300 KB) dengan cap SIGMA, nama guru, kegiatan, tempat &amp; waktu WIB.</div>' +
              '</div>' +
              (f.photo.dataUrl
                ? '<span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">Siap (' + esc(formatBytes(f.photo.sizeBytes)) + ')</span>'
                : '') +
            '</div>' +

            '<div id="keh-cam-error" class="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-900 ' + (state.camera.error ? '' : 'hidden') + '">' +
              esc(state.camera.error || '') +
            '</div>' +

            '<div id="keh-cam-paused" class="rounded-2xl bg-blue-50 border border-blue-200 p-3 text-xs font-semibold text-blue-900 flex items-center justify-between gap-2 flex-wrap ' + (state.camera.pausedBySystem && !state.camera.active ? '' : 'hidden') + '">' +
              '<span>Kamera dijeda otomatis saat layar berpindah untuk menghemat baterai.</span>' +
              '<button type="button" id="btn-cam-resume" class="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-extrabold">Aktifkan Ulang Kamera</button>' +
            '</div>' +

            '<div class="mx-auto w-full rounded-2xl overflow-hidden bg-slate-900 relative border border-slate-200" style="max-width:290px;aspect-ratio:9/16;">' +
              (f.photo.dataUrl
                ? '<img src="' + f.photo.dataUrl + '" alt="Pratinjau foto presensi 9:16 ber-watermark" class="w-full h-full object-cover">'
                : '<video id="keh-cam-video" autoplay playsinline muted class="w-full h-full object-cover ' + (state.camera.active ? '' : 'hidden') + '"></video>' +
                  '<div id="keh-cam-placeholder" class="w-full h-full flex flex-col items-center justify-center text-center p-5 text-slate-300 ' + (state.camera.active ? 'hidden' : '') + '">' +
                    icon('camera', 36) +
                    '<p class="text-xs font-bold mt-2">Kamera 9:16 Belum Aktif</p>' +
                    '<p class="text-[11px] text-slate-400 mt-1">Tekan <strong>Buka Kamera Live</strong> atau <strong>Ambil via Kamera HP</strong> sebagai cadangan.</p>' +
                  '</div>') +
            '</div>' +

            '<div class="flex flex-col items-center gap-2">' +
              (f.photo.dataUrl
                ? '<div class="flex items-center justify-center gap-2 flex-wrap">' +
                    '<button type="button" id="btn-cam-retake" class="btn-secondary text-xs">Ambil Ulang</button>' +
                    '<label class="btn-secondary text-xs cursor-pointer">' +
                      '<input id="keh-photo-fallback" type="file" accept="image/*" capture="environment" class="hidden">' +
                      '<span>Ganti via Kamera HP</span>' +
                    '</label>' +
                    '<button type="button" id="btn-cam-clear" class="px-3 py-2 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold">Hapus Foto</button>' +
                  '</div>'
                : '<div class="flex items-center justify-center gap-2 flex-wrap">' +
                    '<button type="button" id="btn-cam-start" class="btn-primary text-xs ' + (state.camera.active ? 'hidden' : '') + '"' + (!keg ? ' disabled' : '') + '>' +
                      icon('camera', 15) + '<span>Buka Kamera Live</span>' +
                    '</button>' +
                    '<div id="keh-cam-live-controls" class="flex items-center gap-2 flex-wrap ' + (state.camera.active ? '' : 'hidden') + '">' +
                      '<button type="button" id="btn-cam-capture" class="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">Ambil Gambar</button>' +
                      '<button type="button" id="btn-cam-flip" class="btn-secondary text-xs">Ganti Kamera</button>' +
                      '<button type="button" id="btn-cam-stop" class="px-3 py-2.5 rounded-2xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold">Matikan</button>' +
                    '</div>' +
                    '<label class="btn-secondary text-xs cursor-pointer">' +
                      '<input id="keh-photo-fallback" type="file" accept="image/*" capture="environment" class="hidden">' +
                      '<span>Ambil via Kamera HP</span>' +
                    '</label>' +
                  '</div>') +
            '</div>' +
          '</div>' +

          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
            '<div class="text-[11px] text-slate-500 leading-relaxed">' +
              'Presensi tersimpan langsung ke server (wajib online) dengan kunci idempoten <span class="font-mono">' + esc(ensureRequestId().slice(0, 8)) + '</span>.' +
            '</div>' +
            '<button type="submit" id="btn-keh-submit" class="btn-primary text-xs shrink-0"' + (!canSubmit ? ' disabled' : '') + '>' +
              icon('check', 15) + '<span>Simpan Presensi ' + esc(f.tipePresensi) + '</span>' +
            '</button>' +
          '</div>' +
        '</form>' +
      '</div>';

    bindPresensiEvents(host);
  }

  function bindPresensiEvents(host) {
    var guruSearch = host.querySelector('#keh-guru-search');
    if (guruSearch) {
      guruSearch.addEventListener('input', function () {
        var pos = guruSearch.selectionStart;
        state.form.guruSearch = guruSearch.value;
        touchSessionActivity();
        renderPresensiView(host);
        var restored = host.querySelector('#keh-guru-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var guruSel = host.querySelector('#keh-guru-select');
    if (guruSel) {
      guruSel.addEventListener('change', function () {
        state.form.idGuru = guruSel.value;
        state.form.requestId = '';
        var keg = getActiveKegiatan();
        if (keg && state.form.idGuru) autoAdjustTipeForGuru(keg.ID_Kegiatan, state.form.idGuru);
        touchSessionActivity();
        renderPresensiView(host);
      });
    }

    host.querySelectorAll('[data-keh-tipe]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        var nextTipe = btn.getAttribute('data-keh-tipe');
        if (nextTipe === state.form.tipePresensi) return;
        state.form.tipePresensi = nextTipe;
        state.form.requestId = '';
        touchSessionActivity();
        renderPresensiView(host);
      });
    });

    var ketInp = host.querySelector('#keh-keterangan');
    if (ketInp) {
      ketInp.addEventListener('input', function () {
        state.form.keterangan = ketInp.value;
      });
    }

    var gpsBtn = host.querySelector('#btn-keh-gps');
    if (gpsBtn) gpsBtn.addEventListener('click', acquireGpsLocation);

    var videoEl = host.querySelector('#keh-cam-video');
    var btnStart = host.querySelector('#btn-cam-start');
    var btnResume = host.querySelector('#btn-cam-resume');
    var btnCapture = host.querySelector('#btn-cam-capture');
    var btnFlip = host.querySelector('#btn-cam-flip');
    var btnStop = host.querySelector('#btn-cam-stop');
    var btnRetake = host.querySelector('#btn-cam-retake');
    var btnClear = host.querySelector('#btn-cam-clear');
    var fallbackInput = host.querySelector('#keh-photo-fallback');

    if (btnStart) btnStart.addEventListener('click', function () { touchSessionActivity(); startCameraStream(videoEl); });
    if (btnResume) btnResume.addEventListener('click', function () { touchSessionActivity(); startCameraStream(videoEl); });
    if (btnCapture) btnCapture.addEventListener('click', function () { touchSessionActivity(); captureLiveFrame(videoEl); });
    if (btnFlip) btnFlip.addEventListener('click', function () { touchSessionActivity(); switchCameraFacing(videoEl); });
    if (btnStop) btnStop.addEventListener('click', function () { stopCameraStream(false); updateCameraUiState(); });

    if (btnRetake) {
      btnRetake.addEventListener('click', function () {
        state.form.photo = { dataUrl: '', source: '', sizeBytes: 0, capturedStamp: '' };
        renderPresensiView(host);
        var nextVideo = document.getElementById('keh-cam-video');
        if (nextVideo) startCameraStream(nextVideo);
      });
    }
    if (btnClear) {
      btnClear.addEventListener('click', function () {
        state.form.photo = { dataUrl: '', source: '', sizeBytes: 0, capturedStamp: '' };
        renderPresensiView(host);
      });
    }
    if (fallbackInput) {
      fallbackInput.addEventListener('change', function () {
        touchSessionActivity();
        var file = fallbackInput.files && fallbackInput.files[0];
        if (!file) return;
        handleFallbackPhotoFile(file);
        fallbackInput.value = '';
      });
    }

    var form = host.querySelector('#form-keh-presensi');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (enforceIdleCheck()) return;
        touchSessionActivity();
        handleSubmitPresensi(host.querySelector('#btn-keh-submit'));
      });
    }
  }

  /* ------------------------------------------------------------------------
   * 11. SUBMIT savePresensi (WAJIB ONLINE, IDEMPOTEN, PEMBERSIHAN BASE64)
   * ------------------------------------------------------------------------ */
  function handleSubmitPresensi(submitBtn) {
    var Core = getCore();
    var f = state.form;
    var keg = getActiveKegiatan();
    var guru = getGuruById(f.idGuru);

    if (!keg) {
      toast('Tidak ada kegiatan aktif yang terbuka untuk presensi.', 'warning');
      return;
    }
    if (!guru) {
      toast('Pilih nama guru aktif terlebih dahulu.', 'warning');
      return;
    }

    var matrix = evaluateTipeMatrix(keg.ID_Kegiatan, guru.ID_Guru);
    if (!matrix.allowed[f.tipePresensi]) {
      toast(matrix.reason[f.tipePresensi] || 'Tipe presensi ini tidak diizinkan untuk guru terpilih.', 'warning');
      return;
    }

    var isSakitIzin = f.tipePresensi === 'SAKIT' || f.tipePresensi === 'IZIN';
    if (isSakitIzin) {
      if (f.keterangan.trim().length < 3) {
        toast('Tuliskan keterangan singkat (minimal 3 karakter) untuk status ' + f.tipePresensi + '.', 'warning');
        return;
      }
    } else {
      evaluateGpsAgainstActiveKegiatan();
      if (f.gps.status !== 'OK' || f.gps.lat === null || f.gps.lng === null) {
        toast('Ambil lokasi GPS terlebih dahulu untuk presensi ' + f.tipePresensi + '.', 'warning');
        return;
      }
      if (f.gps.hasTarget && f.gps.withinRadius === false) {
        toast('Lokasi berada di luar radius kegiatan (' + formatDistance(f.gps.distanceM) + ' dari maks. ' + formatDistance(f.gps.radiusM) + ').', 'warning');
        return;
      }
      if (!f.photo.dataUrl) {
        toast('Ambil foto bukti 9:16 terlebih dahulu sebelum menyimpan presensi ' + f.tipePresensi + '.', 'warning');
        return;
      }
    }

    withSubmitLock('keh-save-presensi', submitBtn, function () {
      var reqId = ensureRequestId();
      var fotoBase64 = '';
      var fileName = '';
      if (f.photo.dataUrl) {
        var idx = f.photo.dataUrl.indexOf(',');
        fotoBase64 = idx >= 0 ? f.photo.dataUrl.slice(idx + 1) : f.photo.dataUrl;
        fileName = sanitizeFileName('presensi_' + keg.ID_Kegiatan + '_' + guru.ID_Guru + '_' + f.tipePresensi + '_' + Date.now() + '.jpg');
      }

      var payload = {
        scope: SCOPE,
        token: state.session.token,
        requestId: reqId,
        Request_ID: reqId,
        idKegiatan: keg.ID_Kegiatan,
        ID_Kegiatan: keg.ID_Kegiatan,
        idGuru: guru.ID_Guru,
        ID_Guru: guru.ID_Guru,
        tipePresensi: f.tipePresensi,
        Tipe_Presensi: f.tipePresensi,
        keterangan: f.keterangan.trim(),
        Keterangan: f.keterangan.trim(),
        latTeks: (!isSakitIzin && f.gps.lat !== null) ? String(f.gps.lat) : '',
        Lat_Teks: (!isSakitIzin && f.gps.lat !== null) ? String(f.gps.lat) : '',
        lngTeks: (!isSakitIzin && f.gps.lng !== null) ? String(f.gps.lng) : '',
        Lng_Teks: (!isSakitIzin && f.gps.lng !== null) ? String(f.gps.lng) : '',
        jarakMeter: (!isSakitIzin && f.gps.distanceM !== null) ? f.gps.distanceM : 0,
        Jarak_Meter: (!isSakitIzin && f.gps.distanceM !== null) ? f.gps.distanceM : 0,
        akurasiMeter: (!isSakitIzin && f.gps.accuracy !== null) ? f.gps.accuracy : 0,
        Akurasi_Meter: (!isSakitIzin && f.gps.accuracy !== null) ? f.gps.accuracy : 0
      };

      if (fotoBase64) {
        payload.fotoBase64 = fotoBase64;
        payload.fileBase64 = fotoBase64;
        payload.fileName = fileName;
        payload.mimeType = 'image/jpeg';
      }

      // Wajib online, timeout 60 dtk, dilarang blind-retry untuk upload Drive
      return Core.request('savePresensi', payload, { timeoutMs: 60000, noRetry: true }).then(function (res) {
        // Bersihkan Base64 dari memori segera pasca-fetch
        payload.fotoBase64 = null;
        payload.fileBase64 = null;
        fotoBase64 = null;

        if (!res || !res.ok) {
          playSound('error');
          handleApiErrorCode(res && res.error, 'Gagal menyimpan presensi. Periksa kembali data Anda.');
          return;
        }

        var savedRaw = (res.data && (res.data.presensi || res.data.record || res.data)) || {};
        var saved = normalizePresensi(Object.assign({
          ID_Presensi: savedRaw.ID_Presensi || savedRaw.idPresensi || reqId,
          Request_ID: reqId,
          ID_Kegiatan: keg.ID_Kegiatan,
          ID_Guru: guru.ID_Guru,
          Tipe_Presensi: f.tipePresensi,
          Waktu_WIB: getWibNow().dateTimeStr,
          Tanggal_WIB: getWibNow().dateStr,
          Keterangan: f.keterangan.trim(),
          Jarak_Meter: payload.Jarak_Meter,
          Operator_ID: state.session.uid || state.session.idGuru || '',
          Status_Record: 'AKTIF'
        }, savedRaw));

        state.presensi.unshift(saved);
        persistScopeCache();

        var thumbPreview = f.photo.dataUrl;
        stopCameraStream(false);
        state.form.photo = { dataUrl: '', source: '', sizeBytes: 0, capturedStamp: '' };
        state.form.keterangan = '';
        state.form.requestId = '';

        playSound('success');
        renderActiveTabContent();
        openReceiptModal(saved, keg, guru, thumbPreview);
        fetchScopeBootstrap({ silent: true, force: true });
      }).catch(function () {
        payload.fotoBase64 = null;
        payload.fileBase64 = null;
        fotoBase64 = null;
        playSound('error');
        toast('Koneksi terputus saat mengirim presensi. Cek tab Galeri terlebih dahulu sebelum mengirim ulang agar tidak ganda.', 'error');
      });
    });
  }

  function openReceiptModal(rec, keg, guru, thumbDataUrl) {
    var Layout = getLayout();
    Layout.openModal({
      id: 'keh-modal-receipt',
      title: 'Presensi Berhasil Disimpan',
      subtitle: keg ? keg.Nama_Kegiatan : 'SIGMA R-2',
      bodyHtml:
        '<div class="space-y-3 text-center">' +
          '<div class="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">' +
            icon('check', 26) +
          '</div>' +
          '<div>' +
            '<div class="text-base font-extrabold text-slate-900">' + esc((guru && guru.Nama_Gelar) || '-') + '</div>' +
            '<span class="inline-block mt-1 px-3 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">' + esc(rec.Tipe_Presensi) + '</span>' +
          '</div>' +
          (thumbDataUrl
            ? '<img src="' + thumbDataUrl + '" alt="Bukti presensi 9:16" class="mx-auto rounded-2xl border border-slate-200 shadow-sm" style="max-height:220px;aspect-ratio:9/16;object-fit:cover;">'
            : '') +
          '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-3 text-left text-[11px] text-slate-600 space-y-1">' +
            '<div><strong>Waktu WIB:</strong> ' + esc(rec.Waktu_WIB || getWibNow().dateTimeStr) + '</div>' +
            (rec.Jarak_Meter !== null && rec.Tipe_Presensi !== 'SAKIT' && rec.Tipe_Presensi !== 'IZIN'
              ? '<div><strong>Jarak Lokasi:</strong> ' + esc(formatDistance(rec.Jarak_Meter)) + '</div>'
              : '') +
            (rec.Keterangan ? '<div><strong>Keterangan:</strong> ' + esc(rec.Keterangan) + '</div>' : '') +
            '<div><strong>Operator:</strong> ' + esc((state.session && state.session.namaGelar) || '-') + '</div>' +
          '</div>' +
        '</div>',
      footerHtml:
        '<button type="button" class="btn-secondary text-xs" id="btn-rec-galeri">Buka Galeri</button>' +
        '<button type="button" class="btn-primary text-xs" data-modal-close="keh-modal-receipt">Selesai</button>',
      onMount: function (el, mid) {
        var btnGal = el.querySelector('#btn-rec-galeri');
        if (btnGal) {
          btnGal.addEventListener('click', function () {
            Layout.closeModal(mid);
            switchTab('galeri');
          });
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 12. HYDRATE CACHE, LIFECYCLE CLEANUP & BOOTSTRAP DOMContentLoaded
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
    var pPub = typeof Core.cacheGet === 'function' ? Core.cacheGet(CACHE_PUBLIC_KEY) : Promise.resolve(null);
    var pScope = (typeof Core.cacheGet === 'function' && state.session) ? Core.cacheGet(CACHE_SCOPE_KEY) : Promise.resolve(null);
    var pPubAssets = typeof Core.getPublicAssets === 'function' ? Promise.resolve(Core.getPublicAssets()) : Promise.resolve(null);
    var pProtAssets = (typeof Core.getProtectedAssets === 'function' && state.session) ? Promise.resolve(Core.getProtectedAssets(SCOPE)) : Promise.resolve(null);

    return Promise.all([pPub, pScope, pPubAssets, pProtAssets]).then(function (res) {
      if (res[0]) applyPublicData(res[0]);
      if (res[1] && state.session) applyScopeData(res[1]);
      if (res[2] && typeof res[2] === 'object') state.publicAssets = Object.assign({}, res[2], state.publicAssets);
      if (res[3] && typeof res[3] === 'object' && state.session) state.protectedAssets = Object.assign({}, res[3], state.protectedAssets);
    }).catch(function () {});
  }

  function bindLifecycleAndIdleListeners() {
    global.addEventListener('pagehide', function () {
      stopCameraStream(true);
      stopClockTimer();
    });
    global.addEventListener('beforeunload', function () {
      stopCameraStream(false);
      stopClockTimer();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopCameraStream(true);
        stopClockTimer();
        updateCameraUiState();
      } else {
        if (!enforceIdleCheck() && state.session && state.activeTab === 'presensi') {
          startClockTimer();
          updateCameraUiState();
        }
      }
    });

    global.addEventListener('focus', function () {
      enforceIdleCheck();
    });

    var lastTouch = 0;
    var onAct = function () {
      if (!state.session) return;
      var now = Date.now();
      if (now - lastTouch < 15000) return;
      lastTouch = now;
      if (!enforceIdleCheck()) touchSessionActivity();
    };
    ['click', 'keydown', 'touchstart'].forEach(function (ev) {
      document.addEventListener(ev, onAct, { passive: true });
    });
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;

    var Layout = getLayout();
    var tabParam = readQueryParam('tab');
    if (ALLOWED_TABS.indexOf(tabParam) !== -1) state.activeTab = tabParam;

    // Cek sesi & wall-clock idle lock SEBELUM render pertama
    var existing = readStoredSession();
    if (existing && existing.token) {
      state.session = existing;
      if (isSessionIdleExpired()) {
        clearStoredSession('Sesi sebelumnya telah berakhir (idle > 5 menit). Silakan masuk kembali.');
      } else {
        touchSessionActivity();
      }
    }

    if (typeof Layout.initShell === 'function') {
      Layout.initShell({
        pageId: 'kehadiran',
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

    bindLifecycleAndIdleListeners();
    updateNavigationUi();

    hydrateCaches().then(function () {
      renderMainView();
      // Boot Request Coalescing: 1 request inisialisasi sesuai status login
      if (state.session && state.session.token) {
        return fetchScopeBootstrap({ silent: true, force: true });
      }
      return fetchPublicBootstrap(true);
    });
  }

  document.addEventListener('DOMContentLoaded', init);

  global.KehadiranPresensi = {
    init: init,
    switchTab: switchTab,
    syncNow: function (opts) {
      return state.session ? fetchScopeBootstrap(opts || { force: true }) : fetchPublicBootstrap(false);
    },
    logout: handleLogout,
    getState: function () { return state; },
    getContext: buildContext,
    calculateHaversineMeters: calculateHaversineMeters,
    evaluateTipeMatrix: evaluateTipeMatrix,
    stopCameraStream: function () { stopCameraStream(false); },
    renderWatermarkCanvas: drawBakedWatermark
  };
})(window);