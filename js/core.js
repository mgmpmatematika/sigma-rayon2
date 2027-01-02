/* ==========================================================================
 * SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2
 * Modul Inti Frontend (window.AppCore)
 * 0% Hardcoded Secret | 0% Path Diawali '/' | 100% Gratis Ekosistem Google
 * ========================================================================== */

(function (global) {
  'use strict';

  /* ------------------------------------------------------------------------
   * 1. KONSTANTA KANONIS & KONFIGURASI DEPLOYMENT
   * ------------------------------------------------------------------------ */
  var GAS_URL_PLACEHOLDER = 'PASTE_YOUR_GAS_EXEC_URL_HERE';

  /**
   * PENTING UNTUK PEMULA:
   * Ganti nilai di bawah ini dengan URL Web App Google Apps Script Anda
   * yang berakhiran /exec (BUKAN /dev).
   */
  var GAS_URL = 'https://script.google.com/macros/s/AKfycbx4ivyqCIq9E80z6uY3iIkYd-g2Pu48E6pFid2Ga3leziZWoaa3wjoR-rgbj3G2Uoc/exec';

  /**
   * WAJIB sinkron eksak dengan APP_VERSION di sw.js dan apiVersion di GAS.
   */
  var APP_CLIENT_VERSION = '5.1.6';

  var IDLE_LOCK_MS = 5 * 60 * 1000;        // 5 menit wall-clock idle lock
  var CLOCK_SKEW_BACKWARD_MS = 60 * 1000;  // Deteksi mundur jam > 60 detik
  var MAX_SYNC_QUEUE_ITEMS = 50;
  var KUNJUNGAN_DEBOUNCE_MS = 15 * 60 * 1000; // 15 menit / 1x per sesi

  var LIGHT_READ_ACTIONS = {
    getPublicBootstrap: true,
    getScopeBootstrap: true,
    syncDelta: true,
    getLogs: true,
    resetPortalRateLimit: true,
    logKunjungan: true
  };

  var ERR_MESSAGES = {
    AUTH_INVALID: 'Kredensial atau kode akses tidak cocok. Silakan periksa kembali.',
    AUTH_EXPIRED: 'Sesi Anda telah berakhir atau dicabut. Silakan masuk kembali.',
    FORBIDDEN_SCOPE: 'Akses ditolak untuk modul ini. Pastikan Anda masuk melalui pintu yang sesuai.',
    FORBIDDEN_ROLE: 'Jabatan atau hak akses Anda tidak diizinkan melakukan tindakan ini.',
    RATE_LIMITED: 'Terlalu banyak percobaan gagal. Silakan tunggu beberapa menit sebelum mencoba lagi.',
    SYSTEM_NOT_ACTIVATED: 'Sistem belum diaktifkan oleh Ketua di menu Pengaturan.',
    LOCK_BUSY: 'Server sedang memproses permintaan lain. Silakan coba beberapa saat lagi.',
    DUPLICATE_DATA: 'Data yang sama sudah tercatat sebelumnya.',
    OUT_OF_RADIUS: 'Posisi Anda berada di luar radius lokasi kegiatan yang ditentukan.',
    INVALID_INPUT: 'Data masukan tidak lengkap atau formatnya tidak valid.',
    FILE_TOO_LARGE: 'Ukuran berkas melebihi batas maksimal yang diizinkan.',
    PAYLOAD_ERROR: 'Format permintaan ke server tidak valid.',
    INTERNAL_ERROR: 'Terjadi gangguan pada server. Silakan coba lagi beberapa saat.',
    NOT_FOUND: 'Data yang dicari tidak ditemukan.',
    PORTAL_INELIGIBLE: 'Kode benar, namun status iuran kas Anda belum memenuhi syarat akses Portal SIGMA.'
  };

  var NAMA_HARI_ID = [
    'Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'
  ];

  var NAMA_BULAN_ID = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  var NAMA_BULAN_SINGKAT_ID = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
  ];

  /* ------------------------------------------------------------------------
   * 2. DEFAULT ASSETS (SVG Berdimensi Eksplisit — Anti-Blank Canvas Safari)
   * ------------------------------------------------------------------------ */
  function svgToDataUri(svgStr) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
  }

  var DEFAULT_ASSETS = {
    logoSigma: svgToDataUri(
      '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">' +
      '<defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#2563EB"/><stop offset="100%" stop-color="#3730A3"/>' +
      '</linearGradient></defs>' +
      '<rect width="128" height="128" rx="28" fill="url(#g1)"/>' +
      '<circle cx="64" cy="56" r="34" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.35)" stroke-width="2"/>' +
      '<path d="M78 38H50L67 56L50 74H78" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<text x="64" y="106" text-anchor="middle" fill="#FFFFFF" font-family="Arial,sans-serif" font-size="15" font-weight="800">SIGMA R-2</text>' +
      '</svg>'
    ),
    maskot: svgToDataUri(
      '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">' +
      '<defs><linearGradient id="mg" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#DBEAFE"/><stop offset="100%" stop-color="#93C5FD"/>' +
      '</linearGradient></defs>' +
      '<circle cx="120" cy="120" r="106" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.32)" stroke-width="3"/>' +
      '<rect x="66" y="128" width="108" height="74" rx="28" fill="#1E3A8A"/>' +
      '<rect x="82" y="140" width="76" height="44" rx="14" fill="#EFF6FF"/>' +
      '<path d="M133 151H107L121 162L107 173H133" fill="none" stroke="#1D4ED8" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="120" cy="86" r="46" fill="url(#mg)" stroke="#FFFFFF" stroke-width="4"/>' +
      '<circle cx="104" cy="82" r="6" fill="#0F172A"/>' +
      '<circle cx="136" cy="82" r="6" fill="#0F172A"/>' +
      '<circle cx="106" cy="80" r="2" fill="#FFFFFF"/>' +
      '<circle cx="138" cy="80" r="2" fill="#FFFFFF"/>' +
      '<path d="M104 102 Q120 116 136 102" fill="none" stroke="#0F172A" stroke-width="4.5" stroke-linecap="round"/>' +
      '<path d="M84 54 L120 34 L156 54 L120 70 Z" fill="#1E293B" stroke="#FFFFFF" stroke-width="2.5"/>' +
      '<line x1="156" y1="54" x2="156" y2="78" stroke="#FBBF24" stroke-width="3.5" stroke-linecap="round"/>' +
      '<circle cx="156" cy="81" r="4.5" fill="#FBBF24"/>' +
      '</svg>'
    ),
    logoPemkab: svgToDataUri(
      '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">' +
      '<path d="M64 10 L110 26 V64 C110 92 88 112 64 118 C40 112 18 92 18 64 V26 Z" fill="#1E3A8A" stroke="#0F172A" stroke-width="4"/>' +
      '<path d="M64 20 L100 33 V63 C100 85 83 102 64 108 C45 102 28 85 28 63 V33 Z" fill="#EFF6FF"/>' +
      '<circle cx="64" cy="56" r="18" fill="#2563EB"/>' +
      '<path d="M72 47H56L65 56L56 65H72" fill="none" stroke="#FFFFFF" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<text x="64" y="92" text-anchor="middle" fill="#1E3A8A" font-family="Arial,sans-serif" font-size="11" font-weight="800">RAYON 2</text>' +
      '</svg>'
    )
  };

  /* ------------------------------------------------------------------------
   * 3. STATE INTERNAL RUNTIME
   * ------------------------------------------------------------------------ */
  var _clockOffsetMs = 0;
  var _inFlightRequests = new Map();
  var _submitLocks = new Set();
  var _signalListeners = new Set();
  var _swUpdateListeners = new Set();
  var _idleLockListeners = new Set();
  var _activeSyncCount = 0;
  var _lastSyncAt = 0;
  var _lastSyncError = '';
  var _swRegistration = null;
  var _swWaiting = null;
  var _swVersion = '';
  var _minFrontendVersion = APP_CLIENT_VERSION;
  var _updateAvailable = false;
  var _audioCtx = null;
  var _memorySession = new Map();
  var _memoryStores = {
    cache: new Map(),
    assets: new Map(),
    drafts: new Map(),
    sync_queue: new Map()
  };
  var _idbPromise = null;
  var _idbUnavailable = false;
  var _syncQueueMemoryLock = Promise.resolve();
  var _kunjunganSessionTracker = new Map();
  var _idleCheckTimer = null;
  var _activityThrottleAt = 0;
  var _monitoredScope = '';
  var _externalScriptCache = new Map();

  /* ------------------------------------------------------------------------
   * 4. HELPER UTILITAS MURNI & SANITASI (IDENTIK FE <-> BE)
   * ------------------------------------------------------------------------ */
  function safeJsonParse(str, fallback) {
    if (str === null || str === undefined) return fallback;
    if (typeof str === 'object') return str;
    try {
      return JSON.parse(String(str));
    } catch (_) {
      return fallback;
    }
  }

  function parseSheetNumber(val, fallback) {
    var fb = fallback === undefined ? 0 : fallback;
    if (typeof val === 'number') {
      return Number.isFinite(val) ? val : fb;
    }
    if (val === null || val === undefined) return fb;
    var s = String(val).trim();
    if (!s) return fb;
    // Hapus pemisah ribuan koma jika pola angka valid (Locale US)
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
      s = s.replace(/,/g, '');
    } else if (/^-?\d+(\.\d+)?$/.test(s)) {
      // Sudah bersih
    } else {
      var cleaned = s.replace(/[^0-9.-]/g, '');
      s = cleaned;
    }
    var n = Number(s);
    return Number.isFinite(n) ? n : fb;
  }

  function toBool(val) {
    return val === true || val === 'TRUE' || val === 'true' || val === '1' || val === 1;
  }

  function clamp(num, min, max) {
    var n = Number(num);
    if (!Number.isFinite(n)) return min;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function compareSemver(a, b) {
    var pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(function (x) {
      return parseInt(x, 10) || 0;
    });
    var pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(function (x) {
      return parseInt(x, 10) || 0;
    });
    for (var i = 0; i < 3; i++) {
      var na = pa[i] || 0;
      var nb = pb[i] || 0;
      if (na > nb) return 1;
      if (na < nb) return -1;
    }
    return 0;
  }

  function generateUuidV4() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      var bytes = new Uint8Array(16);
      global.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      var hex = [];
      for (var i = 0; i < 16; i++) {
        hex.push(bytes[i].toString(16).padStart(2, '0'));
      }
      return (
        hex.slice(0, 4).join('') + '-' +
        hex.slice(4, 6).join('') + '-' +
        hex.slice(6, 8).join('') + '-' +
        hex.slice(8, 10).join('') + '-' +
        hex.slice(10, 16).join('')
      );
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Sanitasi HTML Ringkas IDENTIK FE <-> BE:
   * Escape semua HTML terlebih dulu, lalu kembalikan HANYA <br> dan tag polos
   * lowercase (p, b, strong, i, em, u, ul, ol, li) tanpa atribut apa pun.
   */
  function sanitizeRichHtml(html) {
    if (html === null || html === undefined) return '';
    var escaped = escapeHtml(String(html));
    escaped = escaped.replace(/&lt;br\s*\/?&gt;/gi, '<br>');
    escaped = escaped.replace(/&lt;(\/?)(p|b|strong|i|em|u|ul|ol|li)&gt;/gi, function (_, slash, tag) {
      return '<' + slash + tag.toLowerCase() + '>';
    });
    return escaped;
  }

  function sanitizeSheetText(val) {
    if (val === null || val === undefined) return '';
    var s = String(val);
    if (/^-?\d+(\.\d+)?$/.test(s.trim())) {
      return s;
    }
    if (/^[=+\-@\t\r]/.test(s) || /^\s+[=+\-@]/.test(s)) {
      return "'" + s;
    }
    return s;
  }

  function sanitizeSpreadsheetExportCell(val) {
    if (val === null || val === undefined) return '';
    var s = String(val);
    if (/^[=+\-@\t\r]/.test(s) || /^\s+[=+\-@]/.test(s)) {
      return "'" + s;
    }
    return s;
  }

  function sanitizeFileName(name) {
    var s = String(name || 'berkas').trim();
    s = s.replace(/[\\/:*?"<>|\x00-\x1F]/g, '_');
    s = s.replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
    if (!s) s = 'berkas';
    if (s.length > 96) s = s.slice(0, 96);
    return s;
  }

  function isInAppBrowser() {
    var ua = (global.navigator && global.navigator.userAgent) ? global.navigator.userAgent : '';
    return /WhatsApp|FBAN|FBAV|FB_IAB|Instagram|Line\/|Telegram|TikTok|BytedanceWebview|wv\)|; wv/i.test(ua);
  }

  function isIosDevice() {
    var ua = (global.navigator && global.navigator.userAgent) ? global.navigator.userAgent : '';
    var platform = (global.navigator && global.navigator.platform) ? global.navigator.platform : '';
    var maxTouch = (global.navigator && global.navigator.maxTouchPoints) ? global.navigator.maxTouchPoints : 0;
    return /iPad|iPhone|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouch > 1);
  }

  function isStandaloneMode() {
    var mq = global.matchMedia && global.matchMedia('(display-mode: standalone)').matches;
    var iosStandalone = !!(global.navigator && global.navigator.standalone === true);
    return !!(mq || iosStandalone);
  }

  /* ------------------------------------------------------------------------
   * 5. WAKTU WIB KEBAL ZONA WAKTU PERANGKAT & FORMATTER
   * ------------------------------------------------------------------------ */
  function getClockOffsetMs() {
    return _clockOffsetMs;
  }

  function setClockOffsetMs(offsetMs) {
    if (Number.isFinite(offsetMs)) {
      _clockOffsetMs = offsetMs;
    }
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getWibNowParts(clockOffsetMs) {
    var offset = typeof clockOffsetMs === 'number' && Number.isFinite(clockOffsetMs)
      ? clockOffsetMs
      : _clockOffsetMs;
    var nowMs = Date.now() + offset;
    var d = new Date(nowMs + 7 * 3600000);
    var year = d.getUTCFullYear();
    var month = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    var hour = d.getUTCHours();
    var minute = d.getUTCMinutes();
    var second = d.getUTCSeconds();
    var dayOfWeek = d.getUTCDay();
    var ym = year + '-' + pad2(month);
    var dateStr = ym + '-' + pad2(day);
    var timeStr = pad2(hour) + ':' + pad2(minute) + ':' + pad2(second);
    return {
      year: year,
      month: month,
      day: day,
      hour: hour,
      minute: minute,
      second: second,
      dayOfWeek: dayOfWeek,
      ym: ym,
      dateStr: dateStr,
      timeStr: timeStr,
      dateTimeStr: dateStr + ' ' + timeStr,
      ms: nowMs
    };
  }

  function parseWibDateTimeToMs(str) {
    if (!str || typeof str !== 'string') return NaN;
    var trimmed = str.trim();
    if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(trimmed)) {
      return NaN;
    }
    var iso;
    if (trimmed.length === 10) {
      iso = trimmed + 'T00:00:00+07:00';
    } else if (trimmed.length === 16) {
      iso = trimmed.replace(' ', 'T') + ':00+07:00';
    } else {
      iso = trimmed.replace(' ', 'T') + '+07:00';
    }
    var ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : NaN;
  }

  function normalizeYearMonth(val) {
    if (!val) return '';
    var s = String(val).trim();
    var m = s.match(/^(\d{4})-(\d{1,2})/);
    if (!m) return '';
    var year = parseInt(m[1], 10);
    var month = parseInt(m[2], 10);
    if (year < 1990 || year > 2199 || month < 1 || month > 12) return '';
    return year + '-' + pad2(month);
  }

  function addMonths(ym, delta) {
    var norm = normalizeYearMonth(ym);
    if (!norm) return '';
    var parts = norm.split('-');
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10) - 1;
    var total = y * 12 + m + parseInt(delta || 0, 10);
    var ny = Math.floor(total / 12);
    var nm = ((total % 12) + 12) % 12 + 1;
    return ny + '-' + pad2(nm);
  }

  function formatYearMonthLabel(ym, shortMonth) {
    var norm = normalizeYearMonth(ym);
    if (!norm) return '-';
    var parts = norm.split('-');
    var idx = parseInt(parts[1], 10) - 1;
    var nama = shortMonth ? NAMA_BULAN_SINGKAT_ID[idx] : NAMA_BULAN_ID[idx];
    return (nama || parts[1]) + ' ' + parts[0];
  }

  function formatRupiah(num, withPrefix) {
    var prefix = withPrefix === false ? '' : 'Rp ';
    var n = parseSheetNumber(num, 0);
    var isNeg = n < 0;
    var absInt = Math.round(Math.abs(n));
    var formatted = absInt.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (isNeg ? '-' : '') + prefix + formatted;
  }

  function formatTanggalWIB(str, opts) {
    var options = opts || {};
    if (!str) return '-';
    var ms = parseWibDateTimeToMs(String(str));
    if (!Number.isFinite(ms)) return String(str);
    var d = new Date(ms + 7 * 3600000);
    var dayName = NAMA_HARI_ID[d.getUTCDay()];
    var day = d.getUTCDate();
    var monthName = options.shortMonth
      ? NAMA_BULAN_SINGKAT_ID[d.getUTCMonth()]
      : NAMA_BULAN_ID[d.getUTCMonth()];
    var year = d.getUTCFullYear();
    var out = (options.withDay ? dayName + ', ' : '') + pad2(day) + ' ' + monthName + ' ' + year;
    if (options.withTime) {
      out += (options.timeSep || ', ') + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ' WIB';
    }
    return out;
  }

  function getTimeGreetingWIB(nowParts) {
    var p = nowParts || getWibNowParts();
    if (p.hour >= 4 && p.hour < 11) return 'Selamat Pagi';
    if (p.hour >= 11 && p.hour < 15) return 'Selamat Siang';
    if (p.hour >= 15 && p.hour < 18) return 'Selamat Sore';
    return 'Selamat Malam';
  }

  function getGreetingByGender(jenisKelamin, namaGelar) {
    var jk = String(jenisKelamin || '').trim().toUpperCase();
    var nama = String(namaGelar || '').trim();
    var sapaan = jk === 'L' ? 'Bapak' : (jk === 'P' ? 'Ibu' : 'Bapak/Ibu');
    return nama ? (sapaan + ' ' + nama) : sapaan;
  }

  function formatWhatsAppUrl(raw, text) {
    if (!raw) return '';
    var digits = String(raw).replace(/\D/g, '');
    if (!digits) return '';
    if (digits.charAt(0) === '0') {
      digits = '62' + digits.slice(1);
    } else if (digits.charAt(0) === '8') {
      digits = '62' + digits;
    }
    if (!/^62\d{8,13}$/.test(digits)) {
      return '';
    }
    var base = 'https://wa.me/' + digits;
    if (text) {
      return base + '?text=' + encodeURIComponent(String(text));
    }
    return base;
  }

  function sortGuruAZ(list) {
    if (!Array.isArray(list)) return [];
    return list.slice().sort(function (a, b) {
      var na = String((a && (a.Nama_Gelar || a.namaGelar || a.nama)) || '').trim();
      var nb = String((b && (b.Nama_Gelar || b.namaGelar || b.nama)) || '').trim();
      return na.localeCompare(nb, 'id', { sensitivity: 'base' });
    });
  }

  /* ------------------------------------------------------------------------
   * 6. KOORDINAT GPS, HAVERSINE & PARSER GOOGLE DRIVE
   * ------------------------------------------------------------------------ */
  function parseCoord(val, axis) {
    if (val === null || val === undefined || val === '') return NaN;
    var s = String(val).trim().replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
    var n = Number(s);
    if (!Number.isFinite(n)) return NaN;
    if (axis === 'lat' && (n < -90 || n > 90)) return NaN;
    if (axis === 'lng' && (n < -180 || n > 180)) return NaN;
    if (!axis && (n < -180 || n > 180)) return NaN;
    return Number(n.toFixed(6));
  }

  function formatCoord(val, axis) {
    var n = parseCoord(val, axis);
    return Number.isFinite(n) ? n.toFixed(6) : '';
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    var a1 = parseCoord(lat1, 'lat');
    var o1 = parseCoord(lng1, 'lng');
    var a2 = parseCoord(lat2, 'lat');
    var o2 = parseCoord(lng2, 'lng');
    if (!Number.isFinite(a1) || !Number.isFinite(o1) || !Number.isFinite(a2) || !Number.isFinite(o2)) {
      return NaN;
    }
    var R = 6371000;
    var toRad = Math.PI / 180;
    var dLat = (a2 - a1) * toRad;
    var dLng = (o2 - o1) * toRad;
    var sinLat = Math.sin(dLat / 2);
    var sinLng = Math.sin(dLng / 2);
    var h = sinLat * sinLat + Math.cos(a1 * toRad) * Math.cos(a2 * toRad) * sinLng * sinLng;
    var c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
    return Math.round(R * c);
  }

  function parseDriveFileId(url) {
    if (!url || typeof url !== 'string') return null;
    var s = url.trim();
    if (!s) return null;
    var m1 = s.match(/\/d\/([a-zA-Z0-9_-]{15,})/);
    if (m1 && m1[1]) return m1[1];
    var m2 = s.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
    if (m2 && m2[1]) return m2[1];
    if (/^[a-zA-Z0-9_-]{15,120}$/.test(s) && s.indexOf('http') !== 0) {
      return s;
    }
    return null;
  }

  function getDriveThumbUrl(fileId, width) {
    var id = String(fileId || '').trim();
    if (!id) return '';
    var w = parseInt(width, 10) || 540;
    return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + w;
  }

  function getDriveFallbackImgUrl(fileId, width) {
    var id = String(fileId || '').trim();
    if (!id) return '';
    var w = parseInt(width, 10) || 1080;
    return 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(id) + '=w' + w;
  }

  function getDrivePreviewUrl(fileId) {
    var id = String(fileId || '').trim();
    if (!id) return '';
    return 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view';
  }

  function getDriveDownloadUrl(fileId) {
    var id = String(fileId || '').trim();
    if (!id) return '';
    return 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(id);
  }

  /* ------------------------------------------------------------------------
   * 7. SINGLE SOURCE OF TRUTH: calculateKasStatus & calculateKasSummary
   *    (Identik 100% dengan Backend GAS 02_Utils_Auth.gs)
   * ------------------------------------------------------------------------ */
  function listMonthsRange(startYm, endYm) {
    var out = [];
    if (!startYm || !endYm || startYm > endYm) return out;
    var cur = startYm;
    var guard = 0;
    while (cur && cur <= endYm && guard < 600) {
      out.push(cur);
      cur = addMonths(cur, 1);
      guard++;
    }
    return out;
  }

  function calculateKasStatus(guru, transaksiKas, kasSettings, nowWibParts) {
    var nowParts = nowWibParts || getWibNowParts();
    var settings = kasSettings || {};
    var currentYM = nowParts.ym;
    var currentDayWIB = nowParts.day;

    var nominalBulanan = Math.max(0, parseSheetNumber(settings.nominalBulanan, 0));
    var globalMulai = normalizeYearMonth(settings.globalMulaiKas || currentYM) || currentYM;
    var guruMulaiRaw = guru ? (guru.Mulai_Kas || guru.mulaiKas || '') : '';
    var guruMulai = normalizeYearMonth(guruMulaiRaw || globalMulai) || globalMulai;
    var mulaiKas = guruMulai > globalMulai ? guruMulai : globalMulai;

    var periodeWajibDisplay = currentYM;
    var masaTenggang = clamp(parseSheetNumber(settings.masaTenggangTanggal, 0), 0, 28);
    var toleransiBulan = parseSheetNumber(settings.toleransiBulan, 0) === 1 ? 1 : 0;
    var tenggangAktif = masaTenggang > 0 && currentDayWIB <= masaTenggang;
    var periodeSyaratKode = addMonths(
      periodeWajibDisplay,
      -(tenggangAktif ? 1 : 0) - toleransiBulan
    );

    var guruId = guru ? String(guru.ID_Guru || guru.idGuru || '').trim() : '';
    var paidMonthsSet = new Set();

    if (guruId && Array.isArray(transaksiKas)) {
      for (var i = 0; i < transaksiKas.length; i++) {
        var tx = transaksiKas[i];
        if (!tx) continue;
        var txGuruId = String(tx.ID_Guru || tx.idGuru || '').trim();
        if (txGuruId !== guruId) continue;
        var status = String(tx.Status || tx.status || '').trim().toUpperCase();
        if (status !== 'AKTIF') continue;
        if (!toBool(tx.Is_Iuran_Kas !== undefined ? tx.Is_Iuran_Kas : tx.isIuranKas)) continue;

        var rincian = safeJsonParse(
          tx.Rincian_Bulan_JSON !== undefined ? tx.Rincian_Bulan_JSON : tx.rincianBulan,
          []
        );
        if (!Array.isArray(rincian)) continue;
        for (var j = 0; j < rincian.length; j++) {
          var item = rincian[j];
          var per = normalizeYearMonth(typeof item === 'string' ? item : (item && item.periode));
          if (per) paidMonthsSet.add(per);
        }
      }
    }

    var allPaidSorted = Array.from(paidMonthsSet).sort();
    var bulanMendatangLunasList = allPaidSorted.filter(function (ym) {
      return ym > periodeWajibDisplay;
    });

    // Cabang 1: Belum Wajib Bayar Kas
    if (mulaiKas > periodeWajibDisplay) {
      return {
        status: 'BELUM_WAJIB',
        mulaiKas: mulaiKas,
        periodeWajibDisplay: periodeWajibDisplay,
        periodeSyaratKode: periodeSyaratKode,
        tenggangAktif: tenggangAktif,
        totalBulanWajib: 0,
        bulanWajibList: [],
        bulanLunasList: [],
        bulanTertunggakList: [],
        nominalTertunggak: 0,
        bulanMendatangLunasList: bulanMendatangLunasList,
        allPaidMonthsList: allPaidSorted,
        eligibleKodePortal: toBool(settings.allowPortalForBelumWajib)
      };
    }

    // Cabang 2: Sudah Wajib Bayar Kas
    var bulanWajibList = listMonthsRange(mulaiKas, periodeWajibDisplay);
    var bulanLunasList = [];
    var bulanTertunggakList = [];
    for (var k = 0; k < bulanWajibList.length; k++) {
      var m = bulanWajibList[k];
      if (paidMonthsSet.has(m)) {
        bulanLunasList.push(m);
      } else {
        bulanTertunggakList.push(m);
      }
    }

    var nominalTertunggak = bulanTertunggakList.length * nominalBulanan;
    var statusKas = bulanTertunggakList.length === 0 ? 'LUNAS' : 'BELUM_LUNAS';

    var eligibleKodePortal = true;
    if (mulaiKas <= periodeSyaratKode) {
      var syaratMonths = listMonthsRange(mulaiKas, periodeSyaratKode);
      for (var s = 0; s < syaratMonths.length; s++) {
        if (!paidMonthsSet.has(syaratMonths[s])) {
          eligibleKodePortal = false;
          break;
        }
      }
    }

    return {
      status: statusKas,
      mulaiKas: mulaiKas,
      periodeWajibDisplay: periodeWajibDisplay,
      periodeSyaratKode: periodeSyaratKode,
      tenggangAktif: tenggangAktif,
      totalBulanWajib: bulanWajibList.length,
      bulanWajibList: bulanWajibList,
      bulanLunasList: bulanLunasList,
      bulanTertunggakList: bulanTertunggakList,
      nominalTertunggak: nominalTertunggak,
      bulanMendatangLunasList: bulanMendatangLunasList,
      allPaidMonthsList: allPaidSorted,
      eligibleKodePortal: eligibleKodePortal
    };
  }

  function calculateKasSummary(guruList, transaksiKas, kasSettings, nowWibParts) {
    var txs = Array.isArray(transaksiKas) ? transaksiKas : [];
    var totalMasuk = 0;
    var totalKeluar = 0;
    var totalIuranMasuk = 0;

    for (var i = 0; i < txs.length; i++) {
      var tx = txs[i];
      if (!tx) continue;
      if (String(tx.Status || tx.status || '').toUpperCase() !== 'AKTIF') continue;
      var nom = parseSheetNumber(tx.Nominal !== undefined ? tx.Nominal : tx.nominal, 0);
      var jenis = String(tx.Jenis || tx.jenis || '').toUpperCase();
      if (jenis === 'MASUK') {
        totalMasuk += nom;
        if (toBool(tx.Is_Iuran_Kas !== undefined ? tx.Is_Iuran_Kas : tx.isIuranKas)) {
          totalIuranMasuk += nom;
        }
      } else if (jenis === 'KELUAR') {
        totalKeluar += nom;
      }
    }

    var gurus = Array.isArray(guruList) ? guruList : [];
    var jumlahLunas = 0;
    var jumlahBelumLunas = 0;
    var jumlahBelumWajib = 0;
    var detailsById = {};

    for (var g = 0; g < gurus.length; g++) {
      var guru = gurus[g];
      if (!guru) continue;
      var stAktif = String(guru.Status_Aktif || guru.statusAktif || 'AKTIF').toUpperCase();
      if (stAktif !== 'AKTIF') continue;
      var info = calculateKasStatus(guru, txs, kasSettings, nowWibParts);
      var gid = String(guru.ID_Guru || guru.idGuru || '');
      if (gid) detailsById[gid] = info;
      if (info.status === 'LUNAS') jumlahLunas++;
      else if (info.status === 'BELUM_LUNAS') jumlahBelumLunas++;
      else jumlahBelumWajib++;
    }

    var jumlahWajib = jumlahLunas + jumlahBelumLunas;
    var persenLunas = jumlahWajib > 0 ? Math.round((jumlahLunas / jumlahWajib) * 100) : 0;

    return {
      saldoGlobal: totalMasuk - totalKeluar,
      totalMasuk: totalMasuk,
      totalKeluar: totalKeluar,
      totalIuranMasuk: totalIuranMasuk,
      jumlahLunas: jumlahLunas,
      jumlahBelumLunas: jumlahBelumLunas,
      jumlahBelumWajib: jumlahBelumWajib,
      jumlahWajib: jumlahWajib,
      persenLunas: clamp(persenLunas, 0, 100),
      detailsById: detailsById
    };
  }

  /* ------------------------------------------------------------------------
   * 8. STORAGE TAHAN QuotaExceededError & PRIVATE MODE (sessionStorage + IDB)
   * ------------------------------------------------------------------------ */
  function safeSessionGet(key) {
    try {
      var v = global.sessionStorage.getItem(key);
      if (v !== null) return v;
    } catch (_) {
      // Fallback in-memory
    }
    return _memorySession.has(key) ? _memorySession.get(key) : null;
  }

  function safeSessionSet(key, value) {
    var str = String(value);
    _memorySession.set(key, str);
    try {
      global.sessionStorage.setItem(key, str);
      return true;
    } catch (_) {
      return false;
    }
  }

  function safeSessionRemove(key) {
    _memorySession.delete(key);
    try {
      global.sessionStorage.removeItem(key);
    } catch (_) {
      // Abaikan
    }
  }

  function openDb() {
    if (_idbUnavailable || !global.indexedDB) {
      return Promise.resolve(null);
    }
    if (_idbPromise) return _idbPromise;

    _idbPromise = new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) {
          settled = true;
          _idbUnavailable = true;
          resolve(null);
        }
      }, 3000);

      try {
        var req = global.indexedDB.open('sigma_r2_db', 1);
        req.onupgradeneeded = function (ev) {
          var db = ev.target.result;
          if (!db.objectStoreNames.contains('cache')) {
            db.createObjectStore('cache', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('assets')) {
            db.createObjectStore('assets', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('drafts')) {
            db.createObjectStore('drafts', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('sync_queue')) {
            db.createObjectStore('sync_queue', { keyPath: 'id' });
          }
        };
        req.onsuccess = function (ev) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(ev.target.result);
          }
        };
        req.onerror = function () {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            _idbUnavailable = true;
            resolve(null);
          }
        };
        req.onblocked = function () {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(null);
          }
        };
      } catch (_) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          _idbUnavailable = true;
          resolve(null);
        }
      }
    });

    return _idbPromise;
  }

  function isQuotaError(err) {
    if (!err) return false;
    var name = String(err.name || '');
    var msg = String(err.message || '');
    return (
      name === 'QuotaExceededError' ||
      name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      /quota/i.test(msg)
    );
  }

  function idbGetAll(storeName) {
    return openDb().then(function (db) {
      if (!db) {
        return Array.from(_memoryStores[storeName].values());
      }
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(storeName, 'readonly');
          var req = tx.objectStore(storeName).getAll();
          req.onsuccess = function () {
            resolve(Array.isArray(req.result) ? req.result : []);
          };
          req.onerror = function () {
            resolve(Array.from(_memoryStores[storeName].values()));
          };
        } catch (_) {
          resolve(Array.from(_memoryStores[storeName].values()));
        }
      });
    });
  }

  function idbGet(storeName, key) {
    return openDb().then(function (db) {
      if (!db) {
        return _memoryStores[storeName].get(key) || null;
      }
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(storeName, 'readonly');
          var req = tx.objectStore(storeName).get(key);
          req.onsuccess = function () {
            resolve(req.result || _memoryStores[storeName].get(key) || null);
          };
          req.onerror = function () {
            resolve(_memoryStores[storeName].get(key) || null);
          };
        } catch (_) {
          resolve(_memoryStores[storeName].get(key) || null);
        }
      });
    });
  }

  function evictOldCacheRecords(db) {
    return new Promise(function (resolve) {
      try {
        var tx = db.transaction('cache', 'readwrite');
        var store = tx.objectStore('cache');
        var req = store.getAll();
        req.onsuccess = function () {
          var all = Array.isArray(req.result) ? req.result : [];
          all.sort(function (a, b) {
            return (a.updatedAt || 0) - (b.updatedAt || 0);
          });
          var dropCount = Math.max(1, Math.ceil(all.length * 0.5));
          for (var i = 0; i < dropCount && i < all.length; i++) {
            store.delete(all[i].key);
          }
          resolve();
        };
        req.onerror = function () { resolve(); };
      } catch (_) {
        resolve();
      }
    });
  }

  function idbPut(storeName, record, isRetry) {
    var keyProp = storeName === 'sync_queue' ? 'id' : 'key';
    _memoryStores[storeName].set(record[keyProp], record);

    return openDb().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(storeName, 'readwrite');
          var req = tx.objectStore(storeName).put(record);
          req.onsuccess = function () { resolve(true); };
          req.onerror = function () {
            var err = req.error || tx.error;
            if (!isRetry && isQuotaError(err)) {
              evictOldCacheRecords(db).then(function () {
                idbPut(storeName, record, true).then(resolve);
              });
            } else {
              resolve(false);
            }
          };
          tx.onerror = function () {
            var err = tx.error;
            if (!isRetry && isQuotaError(err)) {
              evictOldCacheRecords(db).then(function () {
                idbPut(storeName, record, true).then(resolve);
              });
            } else {
              resolve(false);
            }
          };
        } catch (err) {
          if (!isRetry && isQuotaError(err)) {
            evictOldCacheRecords(db).then(function () {
              idbPut(storeName, record, true).then(resolve);
            });
          } else {
            resolve(false);
          }
        }
      });
    });
  }

  function idbDelete(storeName, key) {
    _memoryStores[storeName].delete(key);
    return openDb().then(function (db) {
      if (!db) return true;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(storeName, 'readwrite');
          var req = tx.objectStore(storeName).delete(key);
          req.onsuccess = function () { resolve(true); };
          req.onerror = function () { resolve(false); };
        } catch (_) {
          resolve(false);
        }
      });
    });
  }

  /* Wrapper API Cache, Drafts, & Assets */
  function cacheSet(key, value) {
    return idbPut('cache', {
      key: String(key),
      value: value,
      updatedAt: Date.now()
    });
  }

  function cacheGet(key) {
    return idbGet('cache', String(key)).then(function (rec) {
      return rec ? rec.value : null;
    });
  }

  function cacheDelete(key) {
    return idbDelete('cache', String(key));
  }

  function saveDraft(key, data) {
    return idbPut('drafts', {
      key: String(key),
      data: data,
      updatedAt: Date.now()
    });
  }

  function getDraft(key) {
    return idbGet('drafts', String(key)).then(function (rec) {
      return rec ? rec.data : null;
    });
  }

  function deleteDraft(key) {
    return idbDelete('drafts', String(key));
  }

  function savePublicAssets(assetsObj, version) {
    global.SigmaPublicAssetCache = Object.assign({}, global.SigmaPublicAssetCache, assetsObj);
    if (!assetsObj || typeof assetsObj !== 'object') return Promise.resolve();
    var keys = Object.keys(assetsObj);
    var tasks = [];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (assetsObj[k]) {
        tasks.push(idbPut('assets', {
          key: 'public:' + k,
          bucket: 'public',
          name: k,
          dataUri: assetsObj[k],
          version: version || 0,
          updatedAt: Date.now()
        }));
      }
    }
    return Promise.all(tasks);
  }

  function getPublicAssets() {
    return idbGetAll('assets').then(function (items) {
      var map = {};
      for (var i = 0; i < items.length; i++) {
        if (items[i] && items[i].bucket === 'public') {
          map[items[i].name] = items[i].dataUri;
        }
      }
      /* Cache sinkron (mirip SigmaAssetCache untuk aset terproteksi) agar modul
       * yang tidak memiliki state.publicAssets sendiri (mis. sekretaris-surat.js,
       * yang berjalan sebagai modul IIFE terpisah) tetap bisa mengambil logo
       * publik (logoSigma/maskot) secara sinkron saat menyusun kop surat. */
      global.SigmaPublicAssetCache = Object.assign({}, map);
      return map;
    });
  }

  function saveProtectedAssets(scope, assetsObj, version) {
    global.SigmaAssetCache = Object.assign({}, global.SigmaAssetCache, assetsObj);
    if (!scope || !assetsObj || typeof assetsObj !== 'object') return Promise.resolve();
    var keys = Object.keys(assetsObj);
    var tasks = [];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (assetsObj[k]) {
        tasks.push(idbPut('assets', {
          key: 'protected:' + scope + ':' + k,
          bucket: 'protected',
          scope: scope,
          name: k,
          dataUri: assetsObj[k],
          version: version || 0,
          updatedAt: Date.now()
        }));
      }
    }
    return Promise.all(tasks);
  }

  function getProtectedAssets(scope) {
    return idbGetAll('assets').then(function (items) {
      var map = {};
      for (var i = 0; i < items.length; i++) {
        if (items[i] && items[i].bucket === 'protected' && items[i].scope === scope) {
          map[items[i].name] = items[i].dataUri;
        }
      }
      global.SigmaAssetCache = Object.assign({}, map);
      return map;
    });
  }

  /**
   * WAJIB dipanggil saat Logout eksplisit atau Idle Lock:
   * Menghapus SELURUH aset terproteksi (TTD/logoPemkab) dari IndexedDB & memori.
   */
  function clearProtectedAssets(optionalScope) {
    global.SigmaAssetCache = {};
    return idbGetAll('assets').then(function (items) {
      var tasks = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it || it.bucket !== 'protected') continue;
        if (optionalScope && it.scope !== optionalScope) continue;
        tasks.push(idbDelete('assets', it.key));
      }
      return Promise.all(tasks);
    });
  }

  function getAssetOrDefault(assetsMap, key) {
    if (assetsMap && assetsMap[key] && typeof assetsMap[key] === 'string') {
      return assetsMap[key];
    }
    return DEFAULT_ASSETS[key] || '';
  }

  /* ------------------------------------------------------------------------
   * 9. SESI PER SCOPE, WALL-CLOCK IDLE LOCK 5 MENIT & LOGOUT AMAN
   * ------------------------------------------------------------------------ */
  function sessionKey(scope) {
    return 'sigma_session_' + String(scope || '').trim();
  }

  function lastActiveKey(scope) {
    return 'sigma_last_active_' + String(scope || '').trim();
  }

  function isSessionIdleLocked(scope) {
    var rawSess = safeSessionGet(sessionKey(scope));
    if (!rawSess) return false;
    var rawLast = safeSessionGet(lastActiveKey(scope));
    if (!rawLast) return false;
    var lastActivityAt = parseInt(rawLast, 10);
    if (!Number.isFinite(lastActivityAt)) return true;
    var now = Date.now();
    return (now - lastActivityAt >= IDLE_LOCK_MS) || (lastActivityAt - now > CLOCK_SKEW_BACKWARD_MS);
  }

  function touchSessionActivity(scope) {
    var sc = scope || _monitoredScope;
    if (!sc) return;
    if (!safeSessionGet(sessionKey(sc))) return;
    safeSessionSet(lastActiveKey(sc), String(Date.now()));
  }

  function setSession(scope, sessionData) {
    if (!scope || !sessionData || !sessionData.token) return false;
    var normalized = {
      scope: scope,
      token: sessionData.token,
      uid: sessionData.uid || sessionData.idGuru || '',
      namaGelar: sessionData.namaGelar || sessionData.nama || '',
      jabatan: sessionData.jabatan || '',
      jenisKelamin: sessionData.jenisKelamin || '',
      allowedModules: Array.isArray(sessionData.allowedModules) ? sessionData.allowedModules : [],
      forceChangePassword: !!sessionData.forceChangePassword,
      isBootstrap: !!sessionData.isBootstrap,
      expiresAt: sessionData.expiresAt || (Date.now() + (scope === 'portal' ? 2 : 8) * 3600000),
      savedAt: Date.now()
    };
    safeSessionSet(sessionKey(scope), JSON.stringify(normalized));
    safeSessionSet(lastActiveKey(scope), String(Date.now()));
    return true;
  }

  function getSession(scope) {
    if (!scope) return null;
    var raw = safeSessionGet(sessionKey(scope));
    if (!raw) return null;
    var sess = safeJsonParse(raw, null);
    if (!sess || !sess.token) return null;

    if (sess.expiresAt && Date.now() > sess.expiresAt) {
      safeSessionRemove(sessionKey(scope));
      safeSessionRemove(lastActiveKey(scope));
      return null;
    }

    if (isSessionIdleLocked(scope)) {
      return null;
    }

    return sess;
  }

  function clearSession(scope, opts) {
    var options = opts || {};
    var prev = safeJsonParse(safeSessionGet(sessionKey(scope)), null);
    var prevUid = prev ? prev.uid : '';

    safeSessionRemove(sessionKey(scope));
    safeSessionRemove(lastActiveKey(scope));

    // Bersihkan seluruh protectedAssets di IndexedDB saat Logout
    var pAssets = clearProtectedAssets();

    // Bersihkan antrean Kunjungan milik actorUid, pertahankan SARAN dengan needsReauth
    var pQueue = cleanupQueueOnLogout(scope, prevUid);

    if (options.clearScopeCache) {
      cacheDelete('scope_bootstrap:' + scope);
    }

    return Promise.all([pAssets, pQueue]).then(function () {
      return true;
    });
  }

  function onIdleLock(cb) {
    if (typeof cb === 'function') {
      _idleLockListeners.add(cb);
    }
    return function () {
      _idleLockListeners.delete(cb);
    };
  }

  function checkAndTriggerIdleLock(scope) {
    var sc = scope || _monitoredScope;
    if (!sc) return false;
    if (isSessionIdleLocked(sc)) {
      var prev = safeJsonParse(safeSessionGet(sessionKey(sc)), null);
      safeSessionRemove(sessionKey(sc));
      safeSessionRemove(lastActiveKey(sc));
      clearProtectedAssets();
      _idleLockListeners.forEach(function (fn) {
        try { fn({ scope: sc, previousSession: prev }); } catch (_) {}
      });
      return true;
    }
    return false;
  }

  function startIdleMonitor(scope) {
    _monitoredScope = scope || '';
    if (!_monitoredScope) return;

    // Cek segera sebelum render
    checkAndTriggerIdleLock(_monitoredScope);

    var recordActivity = function () {
      var now = Date.now();
      if (now - _activityThrottleAt < 5000) return;
      _activityThrottleAt = now;
      if (!checkAndTriggerIdleLock(_monitoredScope)) {
        touchSessionActivity(_monitoredScope);
      }
    };

    if (!startIdleMonitor._bound) {
      startIdleMonitor._bound = true;
      ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(function (evName) {
        global.addEventListener(evName, recordActivity, { passive: true });
      });
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') {
          checkAndTriggerIdleLock(_monitoredScope);
          if (_monitoredScope && getSession(_monitoredScope)) {
            flushSyncQueue(_monitoredScope);
          }
        }
      });
      global.addEventListener('focus', function () {
        checkAndTriggerIdleLock(_monitoredScope);
      });
    }

    if (_idleCheckTimer) clearInterval(_idleCheckTimer);
    _idleCheckTimer = setInterval(function () {
      checkAndTriggerIdleLock(_monitoredScope);
    }, 15000);
  }

  /* ------------------------------------------------------------------------
   * 10. VALIDASI GAS_URL, KOMUNIKASI API & BOOT REQUEST COALESCING
   * ------------------------------------------------------------------------ */
  function getGasUrl() {
    return GAS_URL;
  }

  function validateGasUrl(customUrl) {
    var u = String(customUrl !== undefined ? customUrl : GAS_URL || '').trim();
    if (!u || u === GAS_URL_PLACEHOLDER) {
      return {
        ok: false,
        isPlaceholder: true,
        isDev: false,
        reason: 'URL Web App Google Apps Script (/exec) belum dipasang di js/core.js.'
      };
    }
    if (/\/dev(\?.*)?$/i.test(u)) {
      return {
        ok: false,
        isPlaceholder: false,
        isDev: true,
        reason: 'URL berakhiran /dev tidak dapat diakses pengguna. Gunakan URL Deploy Web App berakhiran /exec.'
      };
    }
    if (!/^https:\/\/script\.google\.com\/(a\/macros\/[^/]+\/|macros\/)s\/[a-zA-Z0-9_-]+\/exec(\?.*)?$/i.test(u)) {
      return {
        ok: false,
        isPlaceholder: false,
        isDev: false,
        reason: 'Format URL GAS tidak valid. Pastikan memakai URL resmi https://script.google.com/macros/s/.../exec.'
      };
    }
    return { ok: true, isPlaceholder: false, isDev: false, reason: '' };
  }

  function notifySignalChange() {
    var status = getSignalStatus();
    _signalListeners.forEach(function (fn) {
      try { fn(status); } catch (_) {}
    });
  }

  function getSignalStatus() {
    var online = global.navigator ? global.navigator.onLine !== false : true;
    var state = !online ? 'offline' : (_activeSyncCount > 0 ? 'syncing' : 'online');
    return {
      state: state,
      online: online,
      syncing: _activeSyncCount > 0,
      lastSyncAt: _lastSyncAt,
      lastSyncError: _lastSyncError,
      appVersion: APP_CLIENT_VERSION,
      swVersion: _swVersion || APP_CLIENT_VERSION,
      minFrontendVersion: _minFrontendVersion,
      updateAvailable: _updateAvailable,
      gasStatus: validateGasUrl()
    };
  }

  function onSignalChange(cb) {
    if (typeof cb === 'function') {
      _signalListeners.add(cb);
    }
    return function () {
      _signalListeners.delete(cb);
    };
  }

  function onUpdateAvailable(cb) {
    if (typeof cb === 'function') {
      _swUpdateListeners.add(cb);
      if (_updateAvailable || _swWaiting) {
        try {
          cb({
            reason: _swWaiting ? 'sw' : 'minVersion',
            appVersion: APP_CLIENT_VERSION,
            minFrontendVersion: _minFrontendVersion
          });
        } catch (_) {}
      }
    }
    return function () {
      _swUpdateListeners.delete(cb);
    };
  }

  function triggerUpdateBanner(reason) {
    _updateAvailable = true;
    notifySignalChange();
    _swUpdateListeners.forEach(function (fn) {
      try {
        fn({
          reason: reason,
          appVersion: APP_CLIENT_VERSION,
          minFrontendVersion: _minFrontendVersion
        });
      } catch (_) {}
    });
  }

  function applyMetaFromServer(meta) {
    if (!meta || typeof meta !== 'object') return;
    if (typeof meta.serverNowMs === 'number' && Number.isFinite(meta.serverNowMs)) {
      _clockOffsetMs = meta.serverNowMs - Date.now();
    } else if (meta.serverTimeWIB) {
      var parsed = parseWibDateTimeToMs(meta.serverTimeWIB);
      if (Number.isFinite(parsed)) {
        _clockOffsetMs = parsed - Date.now();
      }
    }
    if (meta.minFrontendVersion) {
      _minFrontendVersion = String(meta.minFrontendVersion);
      if (compareSemver(APP_CLIENT_VERSION, _minFrontendVersion) < 0) {
        triggerUpdateBanner('minVersion');
      }
    }
  }

  function getFriendlyErrorMessage(code, serverMsg, retryAfterSec) {
    if (code === 'RATE_LIMITED' && retryAfterSec) {
      var mnt = Math.max(1, Math.ceil(retryAfterSec / 60));
      return 'Terlalu banyak percobaan gagal. Coba lagi dalam sekitar ' + mnt + ' menit.';
    }
    if (serverMsg && typeof serverMsg === 'string') {
      return serverMsg;
    }
    return ERR_MESSAGES[code] || 'Terjadi kendala saat menghubungi server SIGMA R-2.';
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  /* ------------------------------------------------------------------------
   * PENERJEMAH KONTRAK API (nama field halaman <-> nama field server GAS)
   * ------------------------------------------------------------------------ */
  function first() {
    for (var i = 0; i < arguments.length; i++) {
      if (arguments[i] !== undefined && arguments[i] !== null) return arguments[i];
    }
    return '';
  }

  function copyOf(o) { return Object.assign({}, o || {}); }

  // Kolom tambahan Surat/Notulensi yang tidak punya kolom sendiri di Sheet
  // disimpan sebagai bagian berlabel di dalam isi teks.
  var SURAT_EXTRA = [['sifat', 'Sifat'], ['lampiran_ket', 'Lampiran'], ['tembusan', 'Tembusan']];
  var NOTULA_EXTRA = [
    ['waktu_rapat', 'Waktu'], ['tempat_rapat', 'Tempat'], ['notulis', 'Notulis'],
    ['jumlah_hadir', 'Jumlah Hadir'], ['peserta_ringkas', 'Peserta'], ['agenda', 'Agenda'],
    ['keputusan', 'Keputusan'], ['tindak_lanjut', 'Tindak Lanjut']
  ];

  function composeBody(main, src, spec) {
    var out = String(main || '').trim();
    spec.forEach(function (f) {
      var v = src[f[0]];
      if (v === undefined || v === null || v === '' || v === '-' || v === '[]') return;
      out += '\n\n[[' + f[1] + ']]\n' + String(v);
    });
    return out;
  }

  function splitBody(text, spec) {
    var parts = String(text || '').split(/(?:\r?\n|<br\s*\/?>)*\[\[([^\]\n<]+)\]\](?:\r?\n|<br\s*\/?>)*/);
    var out = { main: parts[0] || '', extra: {} };
    for (var i = 1; i < parts.length; i += 2) {
      for (var j = 0; j < spec.length; j++) {
        if (spec[j][1] === parts[i]) out.extra[spec[j][0]] = String(parts[i + 1] || '').replace(/&quot;/g, '"');
      }
    }
    return out;
  }

  function attachScan(out, p) {
    if (p.scan_base64) {
      out.fileDataUrl = p.scan_base64;
      out.fileName = p.scan_filename || 'scan.jpg';
      out.fileMimeType = 'image/jpeg';
    } else if (/(drive|docs)\.google\.com/.test(String(p.lampiran_url || ''))) {
      out.driveLink = p.lampiran_url;
    }
  }

  function adaptOutgoing(action, payload) {
    var p = payload || {};
    var out;
    var w = getWibNowParts(0);
    var now = w.dateTimeStr || '';

    if (action === 'saveTransaksi') {
      out = copyOf(p);
      out.waktuWIB = String(p.tanggal) + ' ' + (now.slice(11) || '12:00:00');
      out.isIuranKas = false;
      return { action: 'saveTransaksiKas', payload: out };
    }
    if (action === 'bayarIuran') {
      return {
        action: 'saveTransaksiKas',
        payload: {
          jenis: 'MASUK', isIuranKas: true, idGuru: p.idGuru, nominal: p.totalNominal,
          rincianBulan: (p.bulanList || []).map(function (b) { return { periode: b, nominal: p.nominalPerBulan }; }),
          waktuWIB: String(p.tanggalBayar) + ' ' + (now.slice(11) || '12:00:00'),
          kategori: 'Iuran Kas Bulanan', metode: p.metode, keterangan: p.keterangan, idKegiatan: p.idKegiatan
        }
      };
    }
    if (action === 'voidTransaksi' || action === 'voidIuran') {
      return { action: 'voidTransaksiKas', payload: p };
    }
    if (action === 'saveSurat' && p.jenis !== undefined) {
      var st = String(p.status || '').toUpperCase();
      out = {
        idSurat: p.id_surat, jenisSurat: p.jenis, tanggalSurat: p.tanggal_surat,
        perihal: p.perihal, tujuanPengirim: p.tujuan_pengirim, nomorSurat: p.nomor_surat,
        statusSurat: st === 'BATAL' || st === 'VOID' ? 'VOID' : (st === 'ARSIP' ? 'ARSIP' : 'AKTIF'),
        isiRingkasHtml: composeBody(p.isi_ringkas, p, SURAT_EXTRA)
      };
      attachScan(out, p);
      return { action: action, payload: out };
    }
    if (action === 'saveNotulensi' && p.judul_rapat !== undefined) {
      out = {
        idNotulensi: p.id_notulensi, idKegiatan: p.id_kegiatan, judul: p.judul_rapat,
        tanggalWIB: p.tanggal_rapat, pimpinanRapat: p.pemimpin_rapat || '-',
        isiNotulensi: composeBody(p.pembahasan, p, NOTULA_EXTRA),
        statusNotulensi: String(p.status || '').toUpperCase() === 'VOID' ? 'VOID' : 'AKTIF'
      };
      attachScan(out, p);
      return { action: action, payload: out };
    }
    if (action === 'activateSystem') {
      out = copyOf(p);
      out.ketuaProfile = p.ketuaGuru;
      out.ketuaIdGuru = p.ketuaGuruId;
      return { action: action, payload: out };
    }
    if (action === 'saveDokumen') {
      out = copyOf(p);
      if (p.mimeType) out.fileMimeType = p.mimeType;
      if (p.driveUrl) out.driveLink = p.driveUrl;
      return { action: action, payload: out };
    }
    if (action === 'savePresensi') {
      out = copyOf(p);
      if (p.fileBase64) out.photoBase64 = p.fileBase64;
      delete out.fotoBase64;
      delete out.fileBase64;
      return { action: action, payload: out };
    }
    return { action: action, payload: p };
  }

  function mapSurat(r) {
    var body = splitBody(r.Isi_Ringkas_HTML, SURAT_EXTRA);
    var jenis = String(r.Jenis_Surat || 'KELUAR');
    var st = String(r.Status_Surat || 'AKTIF');
    return Object.assign({}, r, {
      id_surat: r.ID_Surat, jenis: jenis, nomor_surat: r.Nomor_Surat,
      tanggal_surat: r.Tanggal_Surat, perihal: r.Perihal, tujuan_pengirim: r.Tujuan_Pengirim,
      isi_ringkas: body.main,
      status: st === 'VOID' ? 'BATAL' : (st === 'ARSIP' ? 'ARSIP' : (jenis === 'MASUK' ? 'DITERIMA' : 'TERKIRIM')),
      updated_at: r.Updated_At,
      lampiran_url: r.File_ID_Drive ? 'https://drive.google.com/file/d/' + r.File_ID_Drive + '/view' : ''
    }, body.extra, { Isi_Ringkas_HTML: body.main });
  }

  function mapNotulensi(r) {
    var body = splitBody(r.Isi_Notulensi, NOTULA_EXTRA);
    return Object.assign({}, r, {
      id_notulensi: r.ID_Notulensi, id_kegiatan: r.ID_Kegiatan, judul_rapat: r.Judul,
      tanggal_rapat: r.Tanggal_WIB, pemimpin_rapat: r.Pimpinan_Rapat, pembahasan: body.main,
      status: r.Status_Notulensi === 'VOID' ? 'VOID' : 'FINAL', updated_at: r.Updated_At,
      lampiran_url: r.File_ID_Drive ? 'https://drive.google.com/file/d/' + r.File_ID_Drive + '/view' : ''
    }, body.extra, { Isi_Notulensi: body.main });
  }

  function mapTransaksi(r) {
    return Object.assign({}, r, {
      Tanggal_WIB: first(r.Waktu_WIB, r.Tanggal_WIB),
      Metode_Bayar: first(r.Metode, r.Metode_Bayar)
    });
  }

  function iuranFromTransaksi(list) {
    var out = [];
    list.forEach(function (t) {
      if (String(t.Is_Iuran_Kas).toUpperCase() !== 'TRUE') return;
      safeJsonParse(t.Rincian_Bulan_JSON, []).forEach(function (it) {
        out.push({
          ID_Iuran: t.ID_Transaksi + '-' + it.periode, ID_Transaksi: t.ID_Transaksi,
          ID_Guru: t.ID_Guru, Bulan_Kas: it.periode, Nominal: it.nominal,
          Tanggal_Bayar: t.Waktu_WIB, Metode_Bayar: t.Metode, ID_Kegiatan: t.ID_Kegiatan,
          Keterangan: t.Keterangan, Status_Iuran: t.Status === 'VOID' ? 'VOID' : 'LUNAS'
        });
      });
    });
    return out;
  }

  function adaptIncoming(action, data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
    var d = copyOf(data);

    // Respons login
    if (d.sessionToken) {
      var a = d.actor || {};
      d.token = d.sessionToken;
      d.expiresAt = d.expiresAtMs;
      d.exp = Math.floor(Number(d.expiresAtMs || 0) / 1000);
      d.uid = a.idGuru;
      d.idGuru = a.idGuru;
      d.namaGelar = a.namaGelar;
      d.jabatan = a.jabatan;
      d.jenisKelamin = a.jenisKelamin;
      d.allowedModules = a.allowedModules || [];
      d.user = a;
    }
    if (d.bootstrap) d.bootstrap = adaptIncoming('getScopeBootstrap', d.bootstrap);

    if (Array.isArray(d.guruPortalList)) {
      d.guruPublicList = d.guruPortalList;
      if (!d.guruList) d.guruList = d.guruPortalList;
    }
    if (Array.isArray(d.guruList)) d.guru = d.guruList;
    if (Array.isArray(d.kegiatanList)) d.kegiatan = d.kegiatanList;
    if (Array.isArray(d.suratList)) d.surat = d.suratList.map(mapSurat);
    if (Array.isArray(d.notulensiList)) d.notulensi = d.notulensiList.map(mapNotulensi);
    if (Array.isArray(d.pesanList)) d.pesan = d.pesanList;
    if (Array.isArray(d.dokumenList)) d.dokumen = d.dokumenList;
    if (Array.isArray(d.presensiList)) d.presensi = d.presensiList;
    if (Array.isArray(d.transaksiKasList)) {
      d.transaksi = d.transaksiKasList.map(mapTransaksi);
      d.iuran = iuranFromTransaksi(d.transaksiKasList);
    }
    if (Array.isArray(d.kasStatusMinimal)) d.guruStatusKas = d.kasStatusMinimal;
    var cfg = Object.assign({}, d.printConfig || {}, d.pjConfig || {}, d.kasSettings || {});
    if (d.nomorSuratTemplate) cfg.nomorSuratTemplate = d.nomorSuratTemplate;
    if (d.globalMulaiKas) cfg.globalMulaiKas = d.globalMulaiKas;
    if (!d.settings && !d.pengaturan && Object.keys(cfg).length) d.pengaturan = cfg;

    // Nama kunci alternatif yang dipakai dokumen cetak
    ['pengaturan', 'settings'].forEach(function (key) {
      var m = d[key];
      if (!m || typeof m !== 'object' || Array.isArray(m)) return;
      [['ketua_nama', 'ketuaNama'], ['ketua_nip', 'ketuaNip'], ['sekretaris_nama', 'sekretarisNama'],
        ['sekretaris_nip', 'sekretarisNip']].forEach(function (pair) {
        if (!m[pair[0]] && m[pair[1]]) m[pair[0]] = m[pair[1]];
      });
    });

    // Portal
    if (d.kasRingkas) {
      d.keuanganSummary = {
        totalMasuk: d.kasRingkas.totalMasuk, totalKeluar: d.kasRingkas.totalKeluar,
        saldoAkhir: d.kasRingkas.saldoGlobal
      };
      d.transaksiList = (d.kasRingkas.transaksiTerakhir10 || []).map(function (t) {
        return Object.assign({}, t, {
          ID_Transaksi: t.idTransaksi, Waktu_WIB: t.waktuWIB, Tanggal_WIB: t.waktuWIB,
          Jenis: t.jenis, Kategori: t.kategori, Nominal: t.nominal,
          Keterangan: t.keterangan, Metode: t.metode
        });
      });
    }
    if (d.me && d.me.lunasBulan) {
      d.iuranBulanMap = {};
      d.me.lunasBulan.forEach(function (ym) { d.iuranBulanMap[ym] = true; });
      d.iuranStatus = d.me.statusKas;
    }
    if (d.kehadiranRingkas) {
      var kh = d.kehadiranRingkas;
      d.kehadiranList = (kh.presensiAktif || []).map(function (x) {
        return Object.assign({ statusHadir: x.tipePresensi }, x);
      });
      d.kegiatanList = kh.kegiatanList || [];
      d.leaderboardTop5 = kh.leaderboardTop5 || [];
      if (!d.guruList) d.guruList = kh.guruList || [];
    }
    if (Array.isArray(d.papanInfo)) {
      d.pesanList = d.papanInfo.map(function (x) {
        return Object.assign({ tampilPublik: true, waktuWIB: x.createdAt }, x);
      });
    }
    if (Array.isArray(d.dokumenPortal)) {
      d.dokumen = d.dokumenPortal.map(function (x) {
        return Object.assign({ fileId: x.fileIdDrive, waktuWIB: x.createdAt }, x);
      });
    }
    if (Array.isArray(d.kunjunganTerbaru10)) d.kunjunganList = d.kunjunganTerbaru10;

    // Respons simpan: angkat rekaman ke tingkat atas dengan nama field halaman
    if (action === 'saveSurat' && d.surat && !Array.isArray(d.surat)) Object.assign(d, mapSurat(d.surat));
    if (action === 'saveNotulensi' && d.notulensi && !Array.isArray(d.notulensi)) Object.assign(d, mapNotulensi(d.notulensi));
    if (action === 'saveTransaksiKas' && d.transaksi) {
      d.iuranRecords = iuranFromTransaksi([d.transaksi]);
      d.transaksi = mapTransaksi(d.transaksi);
    }
    return d;
  }

  function pageScope() {
    var m = String((global.location && global.location.pathname) || '')
      .match(/(pengaturan|portal|sekretaris|bendahara|pustaka|kehadiran)(\.html)?$/);
    return m ? m[1] : '';
  }

  function request(action, payload, opts) {
    var options = opts || {};
    var gasCheck = validateGasUrl();
    if (!gasCheck.ok) {
      return Promise.resolve({
        ok: false,
        data: null,
        error: {
          code: 'GAS_URL_INVALID',
          message: gasCheck.reason
        },
        meta: null
      });
    }

    if (global.navigator && global.navigator.onLine === false) {
      return Promise.resolve({
        ok: false,
        data: null,
        error: {
          code: 'NETWORK_OFFLINE',
          message: 'Perangkat sedang offline. Periksa koneksi internet Anda.'
        },
        meta: null
      });
    }

    var scope = action === 'getPublicBootstrap'
      ? 'public'
      : (options.scope || (payload && payload.scope) || _monitoredScope || pageScope() || 'public');
    var requestedAction = action;
    var adapted = adaptOutgoing(action, payload);
    action = adapted.action;
    payload = adapted.payload;
    var token = options.token;
    if (token === undefined && scope) {
      var sess = getSession(scope);
      if (sess && sess.token) token = sess.token;
    }

    var reqId = options.requestId || generateUuidV4();
    var isLightRead = !!LIGHT_READ_ACTIONS[action];
    var timeoutMs = options.timeoutMs || (isLightRead ? 25000 : 60000);
    var maxLockRetries = options.noRetry ? 0 : 2;

    var bodyObj = {
      action: action,
      scope: scope,
      requestId: reqId,
      clientVersion: APP_CLIENT_VERSION,
      payload: payload || {}
    };
    if (token) {
      bodyObj.token = token;
    }

    var bodyText = JSON.stringify(bodyObj);

    function executeAttempt(attemptIndex) {
      _activeSyncCount++;
      notifySignalChange();

      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timeoutTimer = setTimeout(function () {
        if (controller) controller.abort();
      }, timeoutMs);

      return fetch(GAS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: bodyText,
        redirect: 'follow',
        signal: controller ? controller.signal : undefined
      })
        .then(function (res) {
          clearTimeout(timeoutTimer);
          return res.text();
        })
        .then(function (rawText) {
          var json = safeJsonParse(rawText, null);
          if (!json || typeof json !== 'object' || typeof json.ok !== 'boolean') {
            _lastSyncError = 'Respons server bukan JSON valid.';
            return {
              ok: false,
              data: null,
              error: {
                code: 'PAYLOAD_ERROR',
                message: 'Server mengembalikan respons tidak valid. Pastikan Web App GAS di-deploy dengan akses "Anyone" dan URL berakhiran /exec.'
              },
              meta: null
            };
          }

          if (json.meta) {
            applyMetaFromServer(json.meta);
          }

          if (json.ok) {
            json.data = adaptIncoming(requestedAction === 'saveTransaksi' || requestedAction === 'bayarIuran' ? 'saveTransaksiKas' : requestedAction, json.data);
            _lastSyncAt = Date.now();
            _lastSyncError = '';
            if (scope && token) {
              touchSessionActivity(scope);
            }
            return json;
          }

          var errObj = json.error || {};
          var errCode = errObj.code || 'INTERNAL_ERROR';

          // Auto-retry HANYA untuk LOCK_BUSY (requestId sama, jittered backoff)
          if (errCode === 'LOCK_BUSY' && attemptIndex < maxLockRetries) {
            var waitSec = parseSheetNumber(errObj.retryAfterSec, 2);
            var jitterMs = Math.round((waitSec * 1000) * (0.8 + Math.random() * 0.5));
            return sleep(jitterMs).then(function () {
              return executeAttempt(attemptIndex + 1);
            });
          }

          // Bila token kedaluwarsa saat sesi aktif, bersihkan sesi lokal
          if (errCode === 'AUTH_EXPIRED' && scope && !options.skipAutoClearSession) {
            clearSession(scope);
          }

          var friendlyMsg = getFriendlyErrorMessage(errCode, errObj.message, errObj.retryAfterSec);
          _lastSyncError = friendlyMsg;

          return {
            ok: false,
            data: json.data || null,
            error: {
              code: errCode,
              message: friendlyMsg,
              retryAfterSec: errObj.retryAfterSec || null,
              details: errObj.details || null
            },
            meta: json.meta || null
          };
        })
        .catch(function (err) {
          clearTimeout(timeoutTimer);
          var isAbort = err && err.name === 'AbortError';
          var message = isAbort
            ? 'Waktu tunggu server habis (' + Math.round(timeoutMs / 1000) + ' detik). Jangan ulangi unggahan sebelum memeriksa apakah data sudah tersimpan.'
            : 'Gagal terhubung ke server GAS. Periksa koneksi internet Anda atau pastikan Deploy Web App GAS berstatus "Execute as: Me" & "Who has access: Anyone".';
          _lastSyncError = message;
          return {
            ok: false,
            data: null,
            error: {
              code: isAbort ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
              message: message
            },
            meta: null
          };
        })
        .finally(function () {
          _activeSyncCount = Math.max(0, _activeSyncCount - 1);
          notifySignalChange();
        });
    }

    return executeAttempt(0);
  }

  /**
   * Gabungkan respons aset dari server dengan IndexedDB & perbarui cache lokal.
   */
  function persistBootstrapBundle(cacheKey, scope, data) {
    if (!data || typeof data !== 'object') return Promise.resolve(data);
    var versions = data.versions || {};
    var tasks = [];

    if (data.publicAssets && Object.keys(data.publicAssets).length > 0) {
      tasks.push(savePublicAssets(data.publicAssets, versions.publicAssetVersion));
    }
    if (scope && data.protectedAssets && Object.keys(data.protectedAssets).length > 0) {
      tasks.push(saveProtectedAssets(scope, data.protectedAssets, versions.protectedAssetVersion));
    }

    // Simpan cache utama tanpa menggandakan base64 aset besar di store 'cache'
    var lightCopy = Object.assign({}, data);
    delete lightCopy.publicAssets;
    delete lightCopy.protectedAssets;
    tasks.push(cacheSet(cacheKey, lightCopy));

    return Promise.all(tasks).then(function () {
      return hydrateBundleWithAssets(lightCopy, scope);
    });
  }

  function hydrateBundleWithAssets(bundle, scope) {
    if (!bundle) return Promise.resolve(null);
    return Promise.all([
      getPublicAssets(),
      scope ? getProtectedAssets(scope) : Promise.resolve({})
    ]).then(function (res) {
      return Object.assign({}, bundle, {
        publicAssets: Object.assign({}, res[0], bundle.publicAssets || {}),
        protectedAssets: scope ? Object.assign({}, res[1], bundle.protectedAssets || {}) : {}
      });
    });
  }

  /**
   * Boot Request Coalescing untuk data Publik Beranda (maks. 1 request inisialisasi).
   */
  function bootPublic(opts) {
    var options = opts || {};
    var cacheKey = 'public_bootstrap';
    var coalescingKey = 'boot:public';

    if (_inFlightRequests.has(coalescingKey) && !options.force) {
      return _inFlightRequests.get(coalescingKey);
    }

    var promise = cacheGet(cacheKey)
      .then(function (cached) {
        return hydrateBundleWithAssets(cached, '').then(function (hydrated) {
          if (hydrated && typeof options.onCached === 'function') {
            try { options.onCached(hydrated); } catch (_) {}
          }
          var clientVersions = (hydrated && hydrated.versions) ? hydrated.versions : {};
          return request('getPublicBootstrap', {
            clientVersions: options.force ? {} : clientVersions
          }).then(function (res) {
            if (!res.ok) {
              return { ok: false, data: hydrated, error: res.error, fromCache: !!hydrated };
            }
            var merged = hydrated && res.data && res.data.notModified
              ? Object.assign({}, hydrated, res.data)
              : res.data;
            return persistBootstrapBundle(cacheKey, '', merged).then(function (finalData) {
              return { ok: true, data: finalData, error: null, fromCache: false };
            });
          });
        });
      })
      .finally(function () {
        _inFlightRequests.delete(coalescingKey);
      });

    _inFlightRequests.set(coalescingKey, promise);
    return promise;
  }

  /**
   * Boot Request Coalescing untuk data Scope Terautentikasi.
   */
  function bootScope(scope, opts) {
    var options = opts || {};
    var cacheKey = 'scope_bootstrap:' + scope;
    var coalescingKey = 'boot:scope:' + scope;

    if (_inFlightRequests.has(coalescingKey) && !options.force) {
      return _inFlightRequests.get(coalescingKey);
    }

    var promise = cacheGet(cacheKey)
      .then(function (cached) {
        return hydrateBundleWithAssets(cached, scope).then(function (hydrated) {
          if (hydrated && typeof options.onCached === 'function') {
            try { options.onCached(hydrated); } catch (_) {}
          }
          var clientVersions = (hydrated && hydrated.versions) ? hydrated.versions : {};
          return request('getScopeBootstrap', {
            scope: scope,
            filter: options.filter || {},
            clientVersions: options.force ? {} : clientVersions
          }, { scope: scope }).then(function (res) {
            if (!res.ok) {
              return { ok: false, data: hydrated, error: res.error, fromCache: !!hydrated };
            }
            var merged = hydrated && res.data && res.data.notModified
              ? Object.assign({}, hydrated, res.data)
              : res.data;
            return persistBootstrapBundle(cacheKey, scope, merged).then(function (finalData) {
              return { ok: true, data: finalData, error: null, fromCache: false };
            });
          });
        });
      })
      .finally(function () {
        _inFlightRequests.delete(coalescingKey);
      });

    _inFlightRequests.set(coalescingKey, promise);
    return promise;
  }

  function syncDelta(scope, opts) {
    var options = opts || {};
    var cacheKey = scope ? ('scope_bootstrap:' + scope) : 'public_bootstrap';
    return cacheGet(cacheKey).then(function (cached) {
      var clientVersions = (cached && cached.versions) ? cached.versions : {};
      return request('syncDelta', {
        scope: scope || 'public',
        clientVersions: options.force ? {} : clientVersions
      }, { scope: scope || '' });
    });
  }

  function withSubmitLock(lockKey, btnEl, asyncFn) {
    if (_submitLocks.has(lockKey)) {
      return Promise.resolve({ skipped: true });
    }
    _submitLocks.add(lockKey);
    var prevDisabled = false;
    var prevHtml = '';
    if (btnEl) {
      prevDisabled = !!btnEl.disabled;
      prevHtml = btnEl.innerHTML;
      btnEl.disabled = true;
      btnEl.setAttribute('aria-busy', 'true');
      btnEl.innerHTML = '<span class="spinner-sm" aria-hidden="true"></span> <span>Memproses...</span>';
    }
    return Promise.resolve()
      .then(asyncFn)
      .finally(function () {
        _submitLocks.delete(lockKey);
        if (btnEl) {
          btnEl.disabled = prevDisabled;
          btnEl.removeAttribute('aria-busy');
          btnEl.innerHTML = prevHtml;
        }
      });
  }

  /* ------------------------------------------------------------------------
   * 11. OFFLINE SYNC QUEUE AMAN PERANGKAT BERSAMA (Kunjungan & SARAN)
   * ------------------------------------------------------------------------ */
  function runWithQueueMutex(fn) {
    if (global.navigator && global.navigator.locks && typeof global.navigator.locks.request === 'function') {
      return global.navigator.locks.request('sigma_r2_sync_queue_mutex', function () {
        return fn();
      });
    }
    var next = _syncQueueMemoryLock.then(fn, fn);
    _syncQueueMemoryLock = next.catch(function () {});
    return next;
  }

  function enqueueSyncItem(entry) {
    if (!entry || !entry.action || !entry.requiredScope || !entry.actorUid) {
      return Promise.resolve(false);
    }
    return runWithQueueMutex(function () {
      return idbGetAll('sync_queue').then(function (items) {
        var dropTasks = [];
        if (items.length >= MAX_SYNC_QUEUE_ITEMS) {
          // Buang logKunjungan terlama dulu sebelum menolak
          var visits = items
            .filter(function (x) { return x.action === 'logKunjungan'; })
            .sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
          if (visits.length > 0) {
            dropTasks.push(idbDelete('sync_queue', visits[0].id));
          } else {
            return false;
          }
        }
        var reqId = entry.requestId || generateUuidV4();
        var rec = {
          id: reqId,
          requestId: reqId,
          action: entry.action,
          payload: entry.payload || {},
          requiredScope: entry.requiredScope,
          actorUid: entry.actorUid,
          createdAt: Date.now(),
          attempts: 0,
          nextAttemptAt: Date.now(),
          needsReauth: false,
          lastError: ''
        };
        return Promise.all(dropTasks).then(function () {
          return idbPut('sync_queue', rec);
        });
      });
    });
  }

  function cleanupQueueOnLogout(scope, actorUid) {
    if (!actorUid) return Promise.resolve();
    return runWithQueueMutex(function () {
      return idbGetAll('sync_queue').then(function (items) {
        var tasks = [];
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          if (!it || it.actorUid !== actorUid) continue;
          if (scope && it.requiredScope !== scope) continue;
          if (it.action === 'logKunjungan') {
            tasks.push(idbDelete('sync_queue', it.id));
          } else if (it.action === 'savePesan') {
            it.needsReauth = true;
            tasks.push(idbPut('sync_queue', it));
          }
        }
        return Promise.all(tasks);
      });
    });
  }

  /**
   * Catat kunjungan Portal dengan debounce 1x/sesi atau 15 menit + random jitter 2-8 dtk.
   */
  function enqueueKunjungan(halamanModul, scope) {
    var sc = scope || 'portal';
    var sess = getSession(sc);
    if (!sess || !sess.uid) return Promise.resolve(false);

    var modul = String(halamanModul || 'Portal').trim();
    var trackKey = sc + ':' + sess.uid + ':' + modul;
    var lastAt = _kunjunganSessionTracker.get(trackKey) || 0;
    if (Date.now() - lastAt < KUNJUNGAN_DEBOUNCE_MS) {
      return Promise.resolve(false);
    }
    _kunjunganSessionTracker.set(trackKey, Date.now());

    return enqueueSyncItem({
      action: 'logKunjungan',
      payload: { halamanModul: modul },
      requiredScope: sc,
      actorUid: sess.uid
    }).then(function (ok) {
      if (ok) {
        var jitterMs = 2000 + Math.floor(Math.random() * 6000);
        setTimeout(function () {
          flushSyncQueue(sc);
        }, jitterMs);
      }
      return ok;
    });
  }

  function flushSyncQueue(scope) {
    var sc = scope || _monitoredScope;
    if (!sc) return Promise.resolve({ processed: 0, remaining: 0 });
    if (global.navigator && global.navigator.onLine === false) {
      return Promise.resolve({ processed: 0, remaining: 0 });
    }
    var sess = getSession(sc);
    if (!sess || !sess.token || !sess.uid) {
      return Promise.resolve({ processed: 0, remaining: 0 });
    }

    return runWithQueueMutex(function () {
      return idbGetAll('sync_queue').then(function (items) {
        var now = Date.now();
        var eligible = items.filter(function (it) {
          return (
            it &&
            it.requiredScope === sc &&
            it.actorUid === sess.uid &&
            (!it.nextAttemptAt || it.nextAttemptAt <= now)
          );
        });
        eligible.sort(function (a, b) {
          return (a.createdAt || 0) - (b.createdAt || 0);
        });

        var processed = 0;

        function nextItem(idx) {
          if (idx >= eligible.length) {
            return idbGetAll('sync_queue').then(function (left) {
              return { processed: processed, remaining: left.length };
            });
          }
          var item = eligible[idx];
          return request(item.action, item.payload, {
            scope: sc,
            token: sess.token,
            requestId: item.requestId,
            skipAutoClearSession: true
          }).then(function (res) {
            if (res.ok) {
              processed++;
              return idbDelete('sync_queue', item.id).then(function () {
                return nextItem(idx + 1);
              });
            }
            var code = (res.error && res.error.code) || 'INTERNAL_ERROR';
            if (code === 'AUTH_EXPIRED' || code === 'AUTH_INVALID') {
              if (item.action === 'logKunjungan') {
                return idbDelete('sync_queue', item.id).then(function () {
                  return nextItem(idx + 1);
                });
              }
              item.needsReauth = true;
              item.lastError = res.error ? res.error.message : 'Sesi berakhir';
              return idbPut('sync_queue', item).then(function () {
                return nextItem(idx + 1);
              });
            }
            if (code === 'INVALID_INPUT' || code === 'FORBIDDEN_SCOPE' || code === 'FORBIDDEN_ROLE') {
              return idbDelete('sync_queue', item.id).then(function () {
                return nextItem(idx + 1);
              });
            }

            item.attempts = (item.attempts || 0) + 1;
            item.lastError = res.error ? res.error.message : 'Gagal sinkronisasi';
            if (item.action === 'logKunjungan' && item.attempts >= 6) {
              return idbDelete('sync_queue', item.id).then(function () {
                return nextItem(idx + 1);
              });
            }
            var backoffMs = Math.min(300000, 3000 * Math.pow(2, item.attempts));
            item.nextAttemptAt = Date.now() + backoffMs;
            return idbPut('sync_queue', item).then(function () {
              return nextItem(idx + 1);
            });
          });
        }

        return nextItem(0);
      });
    });
  }

  function getPendingSyncCount(scope, actorUid) {
    return idbGetAll('sync_queue').then(function (items) {
      return items.filter(function (it) {
        if (!it) return false;
        if (scope && it.requiredScope !== scope) return false;
        if (actorUid && it.actorUid !== actorUid) return false;
        return true;
      }).length;
    });
  }

  /* ------------------------------------------------------------------------
   * 12. PENGOLAHAN GAMBAR, ANTI-LEAK RAM iOS & LOADER CDN BER-FALLBACK
   * ------------------------------------------------------------------------ */
  function loadImageElement(src) {
    return new Promise(function (resolve, reject) {
      if (!src) {
        reject(new Error('Sumber gambar kosong.'));
        return;
      }
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('Gagal memuat gambar.')); };
      img.src = src;
    });
  }

  function decodeFileToDrawable(file) {
    var isHeic = /\.(heic|heif)$/i.test(file.name || '') || /image\/(heic|heif)/i.test(file.type || '');
    if (typeof global.createImageBitmap === 'function') {
      return global.createImageBitmap(file)
        .then(function (bitmap) {
          return {
            drawable: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            cleanup: function () {
              try { bitmap.close(); } catch (_) {}
            }
          };
        })
        .catch(function () {
          return fallbackDecodeViaObjectUrl(file, isHeic);
        });
    }
    return fallbackDecodeViaObjectUrl(file, isHeic);
  }

  function fallbackDecodeViaObjectUrl(file, isHeic) {
    return new Promise(function (resolve, reject) {
      var objUrl = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        resolve({
          drawable: img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          cleanup: function () {
            try { URL.revokeObjectURL(objUrl); } catch (_) {}
          }
        });
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(objUrl); } catch (_) {}
        reject(new Error(
          isHeic
            ? 'Format foto HEIC/HEIF tidak didukung browser ini. Ubah pengaturan kamera ke "Paling Kompatibel (JPG)" atau pilih foto JPG/PNG.'
            : 'Berkas gambar tidak dapat dibaca. Gunakan format JPG, PNG, atau WebP.'
        ));
      };
      img.src = objUrl;
    });
  }

  function canvasToBlobPromise(canvas, mimeType, quality) {
    return new Promise(function (resolve) {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(function (blob) { resolve(blob); }, mimeType, quality);
      } else {
        try {
          var dataUrl = canvas.toDataURL(mimeType, quality);
          var parts = dataUrl.split(',');
          var bin = atob(parts[1] || '');
          var arr = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          resolve(new Blob([arr], { type: mimeType }));
        } catch (_) {
          resolve(null);
        }
      }
    });
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('Gagal mengonversi hasil kompresi.')); };
      reader.readAsDataURL(blob);
    });
  }

  /**
   * Kompresi gambar aman RAM GPU iOS (selalu panggil bitmap.close() & URL.revokeObjectURL() di finally).
   */
  function compressImageToTarget(file, opts) {
    var options = opts || {};
    var maxWidth = options.maxWidth || 1280;
    var maxHeight = options.maxHeight || 1280;
    var maxBytes = options.maxBytes || 300 * 1024;
    var mimeType = options.mimeType || 'image/jpeg';
    var qualityStart = options.qualityStart || 0.88;
    var qualityMin = options.qualityMin || 0.42;
    var fillWhiteBg = options.fillWhiteBg !== undefined ? !!options.fillWhiteBg : (mimeType === 'image/jpeg');

    if (!file) {
      return Promise.reject(new Error('Tidak ada berkas gambar yang dipilih.'));
    }

    return decodeFileToDrawable(file).then(function (decoded) {
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d');

      var attemptScale = 1;
      var runAttempt = function () {
        var scale = Math.min(1, maxWidth / decoded.width, maxHeight / decoded.height) * attemptScale;
        var w = Math.max(32, Math.round(decoded.width * scale));
        var h = Math.max(32, Math.round(decoded.height * scale));
        canvas.width = w;
        canvas.height = h;
        ctx.clearRect(0, 0, w, h);
        if (fillWhiteBg) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(decoded.drawable, 0, 0, w, h);

        var q = qualityStart;
        var tryQuality = function () {
          return canvasToBlobPromise(canvas, mimeType, q).then(function (blob) {
            if (!blob) throw new Error('Gagal memproses gambar di canvas.');
            if (blob.size <= maxBytes) {
              return blobToDataUrl(blob).then(function (dataUrl) {
                return {
                  blob: blob,
                  dataUrl: dataUrl,
                  byteLength: blob.size,
                  width: w,
                  height: h,
                  mimeType: mimeType
                };
              });
            }
            if (mimeType !== 'image/png' && q > qualityMin) {
              q = Math.max(qualityMin, Number((q - 0.1).toFixed(2)));
              return tryQuality();
            }
            if (attemptScale > 0.45) {
              attemptScale = Number((attemptScale * 0.8).toFixed(2));
              return runAttempt();
            }
            throw new Error(
              'Ukuran gambar setelah dikompresi (' + Math.round(blob.size / 1024) + ' KB) masih melebihi batas ' + Math.round(maxBytes / 1024) + ' KB.'
            );
          });
        };

        return tryQuality();
      };

      return Promise.resolve()
        .then(runAttempt)
        .finally(function () {
          decoded.cleanup();
          canvas.width = 1;
          canvas.height = 1;
        });
    });
  }

  /**
   * Muat library eksternal dengan Multi-CDN Fallback + crossorigin="anonymous".
   */
  function loadExternalScriptWithFallback(urls, globalName) {
    if (globalName && global[globalName]) {
      return Promise.resolve(global[globalName]);
    }
    var cacheKey = (globalName || '') + '|' + (Array.isArray(urls) ? urls.join(',') : String(urls));
    if (_externalScriptCache.has(cacheKey)) {
      return _externalScriptCache.get(cacheKey);
    }

    var list = Array.isArray(urls) ? urls.slice() : [urls];

    var promise = new Promise(function (resolve, reject) {
      function tryIndex(idx) {
        if (idx >= list.length) {
          _externalScriptCache.delete(cacheKey);
          reject(new Error('Gagal memuat pustaka ' + (globalName || 'eksternal') + ' dari semua CDN.'));
          return;
        }
        var url = list[idx];
        var script = document.createElement('script');
        script.src = url;
        script.async = true;
        script.crossOrigin = 'anonymous';

        var done = false;
        var timer = setTimeout(function () {
          if (done) return;
          done = true;
          script.remove();
          tryIndex(idx + 1);
        }, 12000);

        script.onload = function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (!globalName || global[globalName]) {
            resolve(globalName ? global[globalName] : true);
          } else {
            script.remove();
            tryIndex(idx + 1);
          }
        };
        script.onerror = function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          script.remove();
          tryIndex(idx + 1);
        };
        document.head.appendChild(script);
      }

      tryIndex(0);
    });

    _externalScriptCache.set(cacheKey, promise);
    return promise;
  }

  /* ------------------------------------------------------------------------
   * 13. UI UTILITY: fitTextOneLine, TOAST (#toast-root) & WEB AUDIO iOS
   * ------------------------------------------------------------------------ */
  function fitTextOneLine(el, maxPx, minPx) {
    if (!el) return;
    var maxSize = typeof maxPx === 'number' ? maxPx : 22;
    var minSize = typeof minPx === 'number' ? minPx : 11;
    el.style.whiteSpace = 'nowrap';
    el.style.overflow = 'hidden';
    el.style.textOverflow = 'ellipsis';
    var size = maxSize;
    el.style.fontSize = size + 'px';
    var guard = 0;
    while (el.scrollWidth > el.clientWidth + 1 && size > minSize && guard < 40) {
      size = Math.max(minSize, size - 0.5);
      el.style.fontSize = size + 'px';
      guard++;
    }
  }

  function showToast(message, type, durationMs) {
    var root = document.getElementById('toast-root');
    if (!root) return;
    var kind = type || 'info';
    var duration = typeof durationMs === 'number' ? durationMs : 3600;

    var item = document.createElement('div');
    item.className = 'toast-item toast-' + kind;
    item.setAttribute('role', kind === 'error' ? 'alert' : 'status');

    var iconMap = {
      success: '✓',
      warning: '!',
      error: '✕',
      info: 'i'
    };

    item.innerHTML =
      '<span style="width:20px;height:20px;border-radius:999px;background:rgba(255,255,255,0.2);display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;flex-shrink:0;">' +
      escapeHtml(iconMap[kind] || 'i') +
      '</span>' +
      '<span class="min-w-0 break-words" style="flex:1 1 auto;">' + escapeHtml(message) + '</span>';

    root.appendChild(item);

    while (root.children.length > 4) {
      root.removeChild(root.firstChild);
    }

    setTimeout(function () {
      item.style.opacity = '0';
      item.style.transform = 'translateY(-6px)';
      item.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(function () {
        if (item.parentNode) item.parentNode.removeChild(item);
      }, 220);
    }, duration);
  }

  function isSoundMuted() {
    try {
      return global.localStorage.getItem('sigma_r2_sound_muted') === '1';
    } catch (_) {
      return false;
    }
  }

  function setSoundMuted(muted) {
    try {
      global.localStorage.setItem('sigma_r2_sound_muted', muted ? '1' : '0');
    } catch (_) {}
  }

  function playSound(type) {
    if (isSoundMuted()) return;
    try {
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      if (!_audioCtx) {
        _audioCtx = new AudioCtx();
      }
      if (_audioCtx.state === 'suspended') {
        _audioCtx.resume().catch(function () {});
      }
      var now = _audioCtx.currentTime;
      var osc = _audioCtx.createOscillator();
      var gain = _audioCtx.createGain();
      osc.connect(gain);
      gain.connect(_audioCtx.destination);

      if (type === 'success') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.setValueAtTime(880, now + 0.08);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.25);
      } else if (type === 'error') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(260, now);
        osc.frequency.setValueAtTime(195, now + 0.09);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.25);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.start(now);
        osc.stop(now + 0.12);
      }
    } catch (_) {
      // Abaikan jika browser memblokir audio sebelum interaksi user
    }
  }

  /* ------------------------------------------------------------------------
   * 14. SERVICE WORKER CONTROLLER & DETEKSI PEMBARUAN
   * ------------------------------------------------------------------------ */
  function querySwVersion(worker) {
    return new Promise(function (resolve) {
      if (!worker || typeof MessageChannel === 'undefined') {
        resolve('');
        return;
      }
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; resolve(''); }
      }, 2000);
      try {
        var ch = new MessageChannel();
        ch.port1.onmessage = function (ev) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve((ev.data && ev.data.version) ? String(ev.data.version) : '');
        };
        worker.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
      } catch (_) {
        if (!done) { done = true; clearTimeout(timer); resolve(''); }
      }
    });
  }

  function fetchSwVersionFallback() {
    return fetch('./sw.js', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (txt) {
        var m = txt.match(/APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
        return m && m[1] ? m[1] : APP_CLIENT_VERSION;
      })
      .catch(function () {
        return APP_CLIENT_VERSION;
      });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in global.navigator)) {
      return Promise.resolve(null);
    }

    var hadController = !!global.navigator.serviceWorker.controller;
    var refreshing = false;

    global.navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (hadController && !refreshing) {
        refreshing = true;
        global.location.reload();
      }
    });

    return global.navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then(function (reg) {
        _swRegistration = reg;

        if (reg.waiting) {
          _swWaiting = reg.waiting;
          triggerUpdateBanner('sw');
        }

        reg.addEventListener('updatefound', function () {
          var installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', function () {
            if (installing.state === 'installed' && global.navigator.serviceWorker.controller) {
              _swWaiting = installing;
              triggerUpdateBanner('sw');
            }
          });
        });

        var activeWorker = reg.active || global.navigator.serviceWorker.controller;
        return querySwVersion(activeWorker).then(function (ver) {
          if (ver) {
            _swVersion = ver;
            notifySignalChange();
            return reg;
          }
          return fetchSwVersionFallback().then(function (fbVer) {
            _swVersion = fbVer;
            notifySignalChange();
            return reg;
          });
        });
      })
      .catch(function () {
        return null;
      });
  }

  function applyAppUpdate() {
    if (_swWaiting) {
      try {
        _swWaiting.postMessage({ type: 'SKIP_WAITING' });
        return;
      } catch (_) {}
    }
    if (_swRegistration && _swRegistration.waiting) {
      try {
        _swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
        return;
      } catch (_) {}
    }
    global.location.reload();
  }

  /* ------------------------------------------------------------------------
   * 15. LISTENER JARINGAN GLOBAL
   * ------------------------------------------------------------------------ */
  global.addEventListener('online', function () {
    notifySignalChange();
    if (_monitoredScope && getSession(_monitoredScope)) {
      flushSyncQueue(_monitoredScope);
    }
  });

  global.addEventListener('offline', function () {
    notifySignalChange();
  });

  /* ------------------------------------------------------------------------
   * 16. EKSPOR GLOBAL window.AppCore
   * ------------------------------------------------------------------------ */
  global.AppCore = {
    // Konstanta
    GAS_URL: GAS_URL,
    GAS_URL_PLACEHOLDER: GAS_URL_PLACEHOLDER,
    APP_CLIENT_VERSION: APP_CLIENT_VERSION,
    DEFAULT_ASSETS: DEFAULT_ASSETS,
    ERR_MESSAGES: ERR_MESSAGES,

    // Validasi & Konfigurasi
    getGasUrl: getGasUrl,
    validateGasUrl: validateGasUrl,

    // Helper Umum & Sanitasi
    safeJsonParse: safeJsonParse,
    parseSheetNumber: parseSheetNumber,
    toBool: toBool,
    clamp: clamp,
    compareSemver: compareSemver,
    generateUuidV4: generateUuidV4,
    escapeHtml: escapeHtml,
    sanitizeRichHtml: sanitizeRichHtml,
    sanitizeSheetText: sanitizeSheetText,
    sanitizeSpreadsheetExportCell: sanitizeSpreadsheetExportCell,
    sanitizeFileName: sanitizeFileName,
    isInAppBrowser: isInAppBrowser,
    isIosDevice: isIosDevice,
    isStandaloneMode: isStandaloneMode,

    // Waktu WIB & Formatter
    getClockOffsetMs: getClockOffsetMs,
    setClockOffsetMs: setClockOffsetMs,
    getWibNowParts: getWibNowParts,
    parseWibDateTimeToMs: parseWibDateTimeToMs,
    normalizeYearMonth: normalizeYearMonth,
    addMonths: addMonths,
    formatYearMonthLabel: formatYearMonthLabel,
    formatRupiah: formatRupiah,
    formatTanggalWIB: formatTanggalWIB,
    getTimeGreetingWIB: getTimeGreetingWIB,
    getGreetingByGender: getGreetingByGender,
    formatWhatsAppUrl: formatWhatsAppUrl,
    sortGuruAZ: sortGuruAZ,

    // GPS & Drive
    parseCoord: parseCoord,
    formatCoord: formatCoord,
    haversineMeters: haversineMeters,
    parseDriveFileId: parseDriveFileId,
    getDriveThumbUrl: getDriveThumbUrl,
    getDriveFallbackImgUrl: getDriveFallbackImgUrl,
    getDrivePreviewUrl: getDrivePreviewUrl,
    getDriveDownloadUrl: getDriveDownloadUrl,

    // Keuangan (Single Source of Truth)
    calculateKasStatus: calculateKasStatus,
    calculateKasSummary: calculateKasSummary,

    // Storage, Assets & Drafts
    safeSessionGet: safeSessionGet,
    safeSessionSet: safeSessionSet,
    safeSessionRemove: safeSessionRemove,
    cacheSet: cacheSet,
    cacheGet: cacheGet,
    cacheDelete: cacheDelete,
    saveDraft: saveDraft,
    getDraft: getDraft,
    deleteDraft: deleteDraft,
    savePublicAssets: savePublicAssets,
    getPublicAssets: getPublicAssets,
    saveProtectedAssets: saveProtectedAssets,
    getProtectedAssets: getProtectedAssets,
    clearProtectedAssets: clearProtectedAssets,
    getAssetOrDefault: getAssetOrDefault,

    // Sesi & Idle Lock 5 Menit
    setSession: setSession,
    getSession: getSession,
    clearSession: clearSession,
    touchSessionActivity: touchSessionActivity,
    isSessionIdleLocked: isSessionIdleLocked,
    startIdleMonitor: startIdleMonitor,
    onIdleLock: onIdleLock,

    // Komunikasi API & Sinkronisasi
    request: request,
    bootPublic: bootPublic,
    bootScope: bootScope,
    syncDelta: syncDelta,
    persistBootstrapBundle: persistBootstrapBundle,
    withSubmitLock: withSubmitLock,
    getSignalStatus: getSignalStatus,
    onSignalChange: onSignalChange,
    onUpdateAvailable: onUpdateAvailable,

    // Offline Sync Queue (Kunjungan & SARAN)
    enqueueSyncItem: enqueueSyncItem,
    enqueueKunjungan: enqueueKunjungan,
    flushSyncQueue: flushSyncQueue,
    getPendingSyncCount: getPendingSyncCount,

    // Gambar & Multi-CDN Loader
    loadImageElement: loadImageElement,
    compressImageToTarget: compressImageToTarget,
    loadExternalScriptWithFallback: loadExternalScriptWithFallback,

    // UI, Toast, Suara & SW
    fitTextOneLine: fitTextOneLine,
    showToast: showToast,
    isSoundMuted: isSoundMuted,
    setSoundMuted: setSoundMuted,
    playSound: playSound,
    registerServiceWorker: registerServiceWorker,
    applyAppUpdate: applyAppUpdate
  };
})(window);
