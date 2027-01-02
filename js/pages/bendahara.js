/* ==========================================================================
 * SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2
 * Modul Dompet Bendahara (window.BendaharaApp)
 * File: js/pages/bendahara.js
 *
 * Tanggung Jawab:
 * 1. Bootstrap sesi scope 'bendahara' (loginPengurus includeBootstrap:true,
 *    getScopeBootstrap, syncDelta, Wall-Clock Idle Lock 5 menit, Logout aman).
 * 2. Catatan Transaksi Kas (Masuk/Keluar, Bukti Nota <= 3 MB pra-FileReader,
 *    Soft-Void wajib alasan) & Mode Kegiatan Berlangsung.
 * 3. Buku Kas Iuran Multi-Bulan (perhitungan Mulai_Kas per guru/global,
 *    bayar iuran multi-bulan idempoten, pengingat WA, & Void iuran).
 * 4. Generator Struk Pembayaran (.png) client-side via Canvas + pratinjau iOS.
 * 5. Rekap Keuangan, breakdown kategori/kegiatan, ekspor CSV, & cetak A4.
 * 6. Manajemen Kode 4 Digit Transparansi Kas untuk Portal SIGMA.
 * ========================================================================== */

(function (global) {
  'use strict';

  var SCOPE = 'bendahara';
  var MAX_BUKTI_BYTES = 3 * 1024 * 1024; // 3 MB ketat pra-FileReader
  var ALLOWED_TABS = ['transaksi', 'bukukas', 'rekap', 'kode'];
  var BULAN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var BULAN_FULL = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  var KATEGORI_MASUK = [
    'Iuran Kas Bulanan',
    'Donasi / Sponsorship',
    'Dana Bantuan Kegiatan',
    'Kontribusi Peserta',
    'Pemasukan Lainnya'
  ];

  var KATEGORI_KELUAR = [
    'Konsumsi Rapat / Kegiatan',
    'ATK & Cetak Dokumen',
    'Transport / Narasumber',
    'Sewa Tempat / Perlengkapan',
    'Santunan / Sosial Anggota',
    'Operasional Sekretariat',
    'Pengeluaran Lainnya'
  ];

  var METODE_LIST = ['TUNAI', 'TRANSFER', 'QRIS'];

  var nowInitial = new Date();
  var initYear = nowInitial.getFullYear();
  var initMonthStr = String(nowInitial.getMonth() + 1).padStart(2, '0');

  var state = {
    initialized: false,
    session: null,
    systemActivated: true,
    idleLocked: false,
    syncing: false,
    pengurusList: [],
    versions: {
      syncVersion: 0,
      settingsVersion: 0,
      publicAssetVersion: 0,
      protectedAssetVersion: 0
    },
    pengaturan: {},
    kegiatan: [],
    guru: [],
    transaksi: [],
    iuran: [],
    kodeKas: {
      kode4Digit: '',
      aktif: true,
      label: '',
      updatedAt: '',
      updatedBy: ''
    },
    publicAssets: {},
    protectedAssets: {},
    activeTab: 'transaksi',
    activeKegiatanMode: {
      enabled: true,
      idKegiatan: '' // otomatis diisi saat data kegiatan termuat
    },
    showKodePlain: false,
    filters: {
      transaksi: {
        search: '',
        jenis: 'ALL',
        status: 'AKTIF',
        kegiatan: 'ALL',
        bulan: ''
      },
      bukukas: {
        tahun: initYear,
        search: '',
        status: 'ALL'
      },
      rekap: {
        dariBulan: initYear + '-01',
        sampaiBulan: initYear + '-' + initMonthStr,
        kegiatan: 'ALL'
      }
    }
  };

  /* ------------------------------------------------------------------------
   * 1. ADAPTER AMAN KE AppCore & AppLayout + UTILITAS FORMAT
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

  function safeParse(val, fallback) {
    var Core = getCore();
    if (typeof Core.safeJsonParse === 'function') return Core.safeJsonParse(val, fallback);
    if (val && typeof val === 'object') return val;
    try {
      return JSON.parse(String(val));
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

  function getWibNow() {
    var Core = getCore();
    if (typeof Core.getWibNowParts === 'function') return Core.getWibNowParts();
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    var hh = String(d.getHours()).padStart(2, '0');
    var mm = String(d.getMinutes()).padStart(2, '0');
    return {
      year: y,
      month: d.getMonth() + 1,
      monthStr: m,
      day: d.getDate(),
      dayStr: day,
      dateStr: y + '-' + m + '-' + day,
      ym: y + '-' + m,
      timeStr: hh + ':' + mm
    };
  }

  function formatRp(num) {
    var Core = getCore();
    if (typeof Core.formatRupiah === 'function') return Core.formatRupiah(num);
    var n = Math.round(Number(num || 0));
    var sign = n < 0 ? '-' : '';
    var abs = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return sign + 'Rp ' + abs;
  }

  function formatBytes(bytes) {
    var n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return '-';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function formatYmLabel(ym, full) {
    if (!ym || !/^\d{4}-\d{2}$/.test(String(ym))) return String(ym || '-');
    var parts = String(ym).split('-');
    var idx = Number(parts[1]) - 1;
    var names = full ? BULAN_FULL : BULAN_SHORT;
    return (names[idx] || parts[1]) + ' ' + parts[0];
  }

  function formatDateDisplay(dateStr) {
    var Core = getCore();
    if (!dateStr) return '-';
    if (typeof Core.formatTanggalWIB === 'function') {
      return Core.formatTanggalWIB(dateStr, { shortMonth: true });
    }
    return String(dateStr).slice(0, 10);
  }

  function generateRequestId(prefix) {
    var rand = Math.random().toString(36).slice(2, 8).toUpperCase();
    return (prefix || 'REQ') + '-' + Date.now() + '-' + rand;
  }

  function parseAllowedModules(raw) {
    if (Array.isArray(raw)) {
      return raw.map(function (x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean);
    }
    var parsed = safeParse(raw, []);
    if (Array.isArray(parsed)) {
      return parsed.map(function (x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean);
    }
    return [];
  }

  function getNominalIuranDefault() {
    var raw = Number(
      state.pengaturan.nominalIuranBulanan ||
      state.pengaturan.nominalKasBulanan ||
      state.pengaturan.iuranBulanan ||
      20000
    );
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 20000;
  }

  function getGlobalMulaiKas() {
    var raw = String(
      state.pengaturan.globalMulaiKas ||
      state.pengaturan.mulaiKasGlobal ||
      ''
    ).trim();
    if (/^\d{4}-\d{2}$/.test(raw)) return raw;
    return getWibNow().year + '-01';
  }

  function getGuruById(id) {
    if (!id) return null;
    for (var i = 0; i < state.guru.length; i++) {
      if (state.guru[i].ID_Guru === id) return state.guru[i];
    }
    return null;
  }

  function getKegiatanById(id) {
    if (!id) return null;
    for (var i = 0; i < state.kegiatan.length; i++) {
      if (state.kegiatan[i].ID_Kegiatan === id) return state.kegiatan[i];
    }
    return null;
  }

  function getActiveModeKegiatan() {
    if (!state.activeKegiatanMode.enabled || !state.activeKegiatanMode.idKegiatan) return null;
    return getKegiatanById(state.activeKegiatanMode.idKegiatan);
  }

  /* ------------------------------------------------------------------------
   * 2. NORMALISASI DATA KANONIS 12 TAB
   * ------------------------------------------------------------------------ */
  function normalizePengaturanMap(raw) {
    var map = {};
    if (Array.isArray(raw)) {
      for (var i = 0; i < raw.length; i++) {
        var row = raw[i];
        if (!row) continue;
        var k = row.Key || row.key || row.kunci;
        if (k) map[String(k)] = row.Value !== undefined ? row.Value : (row.value !== undefined ? row.value : row.nilai);
      }
    } else if (raw && typeof raw === 'object') {
      Object.keys(raw).forEach(function (k) {
        map[k] = raw[k];
      });
    }
    return map;
  }

  function normalizeKegiatan(raw) {
    var r = raw || {};
    return {
      ID_Kegiatan: String(r.ID_Kegiatan || r.idKegiatan || r.id || '').trim(),
      Nama_Kegiatan: String(r.Nama_Kegiatan || r.namaKegiatan || r.judul || '').trim(),
      Mulai_WIB: String(r.Mulai_WIB || r.mulaiWib || r.tanggal || '').trim(),
      Selesai_WIB: String(r.Selesai_WIB || r.selesaiWib || '').trim(),
      Tempat: String(r.Tempat || r.tempat || '').trim(),
      Status_Kegiatan: String(r.Status_Kegiatan || r.statusKegiatan || 'AKTIF').trim().toUpperCase(),
      Is_Current: toBool(r.Is_Current !== undefined ? r.Is_Current : r.isCurrent)
    };
  }

  function normalizeGuru(raw) {
    var r = raw || {};
    var jk = String(r.Jenis_Kelamin || r.jenisKelamin || 'L').trim().toUpperCase();
    if (jk !== 'L' && jk !== 'P') jk = 'L';
    var status = String(r.Status_Aktif || r.statusAktif || 'AKTIF').trim().toUpperCase() === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF';
    return {
      ID_Guru: String(r.ID_Guru || r.idGuru || r.id || '').trim(),
      Nama_Gelar: String(r.Nama_Gelar || r.namaGelar || r.nama || '').trim(),
      Jenis_Kelamin: jk,
      NIP_NUPTK: String(r.NIP_NUPTK || r.nipNuptk || '').trim(),
      Asal_Sekolah: String(r.Asal_Sekolah || r.asalSekolah || '').trim(),
      No_WA: String(r.No_WA || r.noWa || '').trim(),
      Jabatan: String(r.Jabatan || r.jabatan || 'Anggota').trim() || 'Anggota',
      Status_Aktif: status,
      Mulai_Kas: String(r.Mulai_Kas || r.mulaiKas || '').trim(),
      Kode_Unik_Portal: String(r.Kode_Unik_Portal || '').trim(),
      Allowed_Modules: parseAllowedModules(r.Allowed_Modules !== undefined ? r.Allowed_Modules : r.allowedModules)
    };
  }

  function normalizeTransaksi(raw) {
    var r = raw || {};
    var jenisRaw = String(r.Jenis || r.Jenis_Transaksi || r.jenis || 'MASUK').trim().toUpperCase();
    var jenis = (jenisRaw === 'KELUAR' || jenisRaw === 'PENGELUARAN') ? 'KELUAR' : 'MASUK';
    var statusRaw = String(r.Status_Transaksi || r.Status || r.status || 'AKTIF').trim().toUpperCase();
    var status = statusRaw === 'VOID' ? 'VOID' : 'AKTIF';
    var nominal = Math.abs(Math.round(Number(r.Nominal !== undefined ? r.Nominal : (r.nominal || 0)) || 0));
    var tglRaw = String(r.Tanggal_WIB || r.Tanggal || r.tanggal || r.Created_At || '').trim();
    var tglIso = tglRaw.slice(0, 10);

    return {
      ID_Transaksi: String(r.ID_Transaksi || r.idTransaksi || r.id || '').trim(),
      Request_ID: String(r.Request_ID || r.requestId || '').trim(),
      Tanggal_WIB: tglRaw,
      Tanggal_ISO: /^\d{4}-\d{2}-\d{2}$/.test(tglIso) ? tglIso : getWibNow().dateStr,
      Jenis: jenis,
      Kategori: String(r.Kategori || r.kategori || (jenis === 'MASUK' ? 'Pemasukan Lainnya' : 'Pengeluaran Lainnya')).trim(),
      Nominal: nominal,
      Keterangan: String(r.Keterangan || r.keterangan || r.Uraian || '').trim(),
      Metode_Bayar: String(r.Metode_Bayar || r.metodeBayar || r.metode || 'TUNAI').trim().toUpperCase(),
      ID_Kegiatan: String(r.ID_Kegiatan || r.idKegiatan || '').trim(),
      ID_Guru: String(r.ID_Guru || r.idGuru || '').trim(),
      Ref_Iuran: String(r.Ref_Iuran || r.refIuran || '').trim(),
      Bukti_File_ID: String(r.Bukti_File_ID || r.File_ID_Drive || r.buktiFileId || '').trim(),
      Status_Transaksi: status,
      Alasan_Void: String(r.Alasan_Void || r.alasanVoid || '').trim(),
      Actor_ID: String(r.Actor_ID || r.actorId || '').trim(),
      Actor_Name: String(r.Actor_Name || r.actorName || '').trim(),
      Created_At: String(r.Created_At || r.createdAt || '').trim(),
      Updated_At: String(r.Updated_At || r.updatedAt || '').trim()
    };
  }

  function normalizeIuran(raw) {
    var r = raw || {};
    var statusRaw = String(r.Status_Iuran || r.Status || r.status || 'LUNAS').trim().toUpperCase();
    var status = statusRaw === 'VOID' ? 'VOID' : 'LUNAS';
    var bulan = String(r.Bulan_Kas || r.Periode_Bulan || r.bulanKas || r.bulan || '').trim().slice(0, 7);
    var nominal = Math.abs(Math.round(Number(r.Nominal !== undefined ? r.Nominal : (r.nominal || 0)) || 0));

    return {
      ID_Iuran: String(r.ID_Iuran || r.idIuran || r.id || '').trim(),
      ID_Transaksi: String(r.ID_Transaksi || r.idTransaksi || '').trim(),
      Request_ID: String(r.Request_ID || r.requestId || '').trim(),
      ID_Guru: String(r.ID_Guru || r.idGuru || '').trim(),
      Nama_Guru: String(r.Nama_Guru || r.namaGuru || '').trim(),
      Bulan_Kas: bulan,
      Nominal: nominal,
      Tanggal_Bayar: String(r.Tanggal_Bayar || r.Tanggal_WIB || r.tanggalBayar || r.Created_At || '').trim(),
      Metode_Bayar: String(r.Metode_Bayar || r.metodeBayar || r.metode || 'TUNAI').trim().toUpperCase(),
      ID_Kegiatan: String(r.ID_Kegiatan || r.idKegiatan || '').trim(),
      Keterangan: String(r.Keterangan || r.keterangan || '').trim(),
      Status_Iuran: status,
      Alasan_Void: String(r.Alasan_Void || r.alasanVoid || '').trim(),
      Actor_ID: String(r.Actor_ID || r.actorId || '').trim(),
      Actor_Name: String(r.Actor_Name || r.actorName || '').trim(),
      Created_At: String(r.Created_At || r.createdAt || '').trim()
    };
  }

  function syncDefaultActiveKegiatan() {
    var currentExists = state.activeKegiatanMode.idKegiatan && getKegiatanById(state.activeKegiatanMode.idKegiatan);
    if (currentExists) return;

    var currentEvent = null;
    for (var i = 0; i < state.kegiatan.length; i++) {
      if (state.kegiatan[i].Is_Current && state.kegiatan[i].Status_Kegiatan !== 'SELESAI' && state.kegiatan[i].Status_Kegiatan !== 'DIBATALKAN') {
        currentEvent = state.kegiatan[i];
        break;
      }
    }
    if (!currentEvent) {
      for (var j = 0; j < state.kegiatan.length; j++) {
        if (state.kegiatan[j].Status_Kegiatan === 'AKTIF' || state.kegiatan[j].Status_Kegiatan === 'BERLANGSUNG') {
          currentEvent = state.kegiatan[j];
          break;
        }
      }
    }

    if (currentEvent) {
      state.activeKegiatanMode.idKegiatan = currentEvent.ID_Kegiatan;
      state.activeKegiatanMode.enabled = true;
    } else {
      state.activeKegiatanMode.idKegiatan = '';
      state.activeKegiatanMode.enabled = false;
    }
  }

  /* ------------------------------------------------------------------------
   * 3. BOOTSTRAP, DELTA SYNC & CACHE INDEXEDDB
   * ------------------------------------------------------------------------ */
  function applyScopeData(data) {
    if (!data || typeof data !== 'object') return;
    var Core = getCore();
    var Layout = getLayout();

    if (data.versions && typeof data.versions === 'object') {
      state.versions = Object.assign({}, state.versions, data.versions);
    } else {
      if (data.syncVersion !== undefined) state.versions.syncVersion = Number(data.syncVersion) || state.versions.syncVersion;
      if (data.settingsVersion !== undefined) state.versions.settingsVersion = Number(data.settingsVersion) || state.versions.settingsVersion;
      if (data.publicAssetVersion !== undefined) state.versions.publicAssetVersion = Number(data.publicAssetVersion) || state.versions.publicAssetVersion;
      if (data.protectedAssetVersion !== undefined) state.versions.protectedAssetVersion = Number(data.protectedAssetVersion) || state.versions.protectedAssetVersion;
    }

    if (data.pengaturan || data.Pengaturan) {
      state.pengaturan = normalizePengaturanMap(data.pengaturan || data.Pengaturan);
    }
    if (Array.isArray(data.kegiatan || data.Kegiatan)) {
      state.kegiatan = (data.kegiatan || data.Kegiatan).map(normalizeKegiatan);
      syncDefaultActiveKegiatan();
    }
    if (Array.isArray(data.guru || data.dataGuru || data.Data_Guru)) {
      state.guru = (data.guru || data.dataGuru || data.Data_Guru).map(normalizeGuru);
    }
    if (Array.isArray(data.transaksi || data.transaksiKas || data.Transaksi_Kas)) {
      state.transaksi = (data.transaksi || data.transaksiKas || data.Transaksi_Kas).map(normalizeTransaksi);
    }
    if (Array.isArray(data.iuran || data.iuranBulanan || data.Iuran_Bulanan)) {
      state.iuran = (data.iuran || data.iuranBulanan || data.Iuran_Bulanan).map(normalizeIuran);
    }

    // Sinkronkan status Kode 4 Digit Portal dari data.kodeKas atau state.pengaturan
    if (data.kodeKas && typeof data.kodeKas === 'object') {
      state.kodeKas = {
        kode4Digit: String(data.kodeKas.kode4Digit || data.kodeKas.kode || '').trim(),
        aktif: data.kodeKas.aktif !== undefined ? toBool(data.kodeKas.aktif) : true,
        label: String(data.kodeKas.label || '').trim(),
        updatedAt: String(data.kodeKas.updatedAt || '').trim(),
        updatedBy: String(data.kodeKas.updatedBy || '').trim()
      };
    } else if (state.pengaturan) {
      var pKode = String(
        state.pengaturan.kodeTransparansiKas ||
        state.pengaturan.kodeKasPortal ||
        state.pengaturan.kode4DigitKas ||
        state.kodeKas.kode4Digit ||
        ''
      ).trim();
      var pAktifRaw = state.pengaturan.kodeKasAktif !== undefined
        ? state.pengaturan.kodeKasAktif
        : (state.pengaturan.transparansiKasAktif !== undefined ? state.pengaturan.transparansiKasAktif : state.kodeKas.aktif);
      state.kodeKas = {
        kode4Digit: pKode,
        aktif: toBool(pAktifRaw),
        label: String(state.pengaturan.kodeKasLabel || state.kodeKas.label || '').trim(),
        updatedAt: String(state.pengaturan.kodeKasUpdatedAt || state.kodeKas.updatedAt || '').trim(),
        updatedBy: String(state.pengaturan.kodeKasUpdatedBy || state.kodeKas.updatedBy || '').trim()
      };
    }

    if (data.publicAssets && typeof data.publicAssets === 'object') {
      state.publicAssets = Object.assign({}, state.publicAssets, data.publicAssets);
      if (typeof Core.savePublicAssets === 'function') {
        Core.savePublicAssets(data.publicAssets, state.versions.publicAssetVersion);
      }
      if (data.publicAssets.logoSigma && typeof Layout.updateHeaderLogo === 'function') {
        Layout.updateHeaderLogo(data.publicAssets.logoSigma);
      }
    }
    if (data.protectedAssets && typeof data.protectedAssets === 'object') {
      state.protectedAssets = Object.assign({}, state.protectedAssets, data.protectedAssets);
      if (typeof Core.saveProtectedAssets === 'function') {
        Core.saveProtectedAssets(SCOPE, data.protectedAssets, state.versions.protectedAssetVersion);
      }
    }

    persistScopeCache();
  }

  function hydrateAssetsFromStorage() {
    var Core = getCore();
    var pPub = typeof Core.getPublicAssets === 'function' ? Promise.resolve(Core.getPublicAssets()) : Promise.resolve(null);
    var pProt = typeof Core.getProtectedAssets === 'function' ? Promise.resolve(Core.getProtectedAssets(SCOPE)) : Promise.resolve(null);
    return Promise.all([pPub, pProt]).then(function (arr) {
      if (arr[0] && typeof arr[0] === 'object') {
        state.publicAssets = Object.assign({}, arr[0], state.publicAssets);
      }
      if (arr[1] && typeof arr[1] === 'object') {
        state.protectedAssets = Object.assign({}, arr[1], state.protectedAssets);
      }
    }).catch(function () {});
  }

  function persistScopeCache() {
    var Core = getCore();
    if (typeof Core.cacheSet !== 'function') return;
    Core.cacheSet('scope_bootstrap:' + SCOPE, {
      versions: state.versions,
      pengaturan: state.pengaturan,
      kegiatan: state.kegiatan,
      guru: state.guru,
      transaksi: state.transaksi,
      iuran: state.iuran,
      kodeKas: state.kodeKas,
      savedAt: Date.now()
    });
  }

  function handleAuthErrorIfNeeded(res) {
    if (!res || res.ok !== false || !res.error) return false;
    var code = res.error.code;
    if (code === 'AUTH_EXPIRED' || code === 'FORBIDDEN_SCOPE' || code === 'FORBIDDEN_ROLE') {
      var Core = getCore();
      var Layout = getLayout();
      if (typeof Layout.closeAllModals === 'function') Layout.closeAllModals();
      Promise.resolve(
        typeof Core.clearSession === 'function' ? Core.clearSession(SCOPE, { clearScopeCache: true }) : true
      ).then(function () {
        state.session = null;
        state.idleLocked = false;
        state.protectedAssets = {};
        toast(res.error.message || 'Sesi berakhir. Silakan masuk kembali.', 'warning');
        renderShellForLoggedOut();
        loadPublicAndRenderLogin();
      });
      return true;
    }
    return false;
  }

  function applyPublicBootstrapData(pub) {
    if (!pub || typeof pub !== 'object') return;
    var Core = getCore();
    var Layout = getLayout();
    if (pub.systemActivated !== undefined) {
      state.systemActivated = toBool(pub.systemActivated);
    }
    if (Array.isArray(pub.pengurusList)) {
      state.pengurusList = pub.pengurusList;
    }
    if (pub.publicAssets && typeof pub.publicAssets === 'object') {
      state.publicAssets = Object.assign({}, state.publicAssets, pub.publicAssets);
      if (typeof Core.savePublicAssets === 'function') {
        Core.savePublicAssets(pub.publicAssets, pub.publicAssetVersion || 0);
      }
      if (pub.publicAssets.logoSigma && typeof Layout.updateHeaderLogo === 'function') {
        Layout.updateHeaderLogo(pub.publicAssets.logoSigma);
      }
    }
  }

  function loadPublicBootstrapOnce() {
    var Core = getCore();
    var pCache = typeof Core.cacheGet === 'function'
      ? Core.cacheGet('public_bootstrap')
      : Promise.resolve(null);

    return pCache.then(function (cached) {
      if (cached && typeof cached === 'object') {
        applyPublicBootstrapData(cached);
      }
      var reqPromise = typeof Core.bootPublic === 'function'
        ? Core.bootPublic()
        : Core.request('getPublicBootstrap', {
            publicAssetVersion: state.versions.publicAssetVersion || 0
          });
      return reqPromise.then(function (res) {
        if (res && res.ok && res.data) {
          applyPublicBootstrapData(res.data);
          if (typeof Core.cacheSet === 'function') {
            Core.cacheSet('public_bootstrap', res.data);
          }
        }
        return res;
      });
    });
  }

  function getEligibleBendaharaPengurus() {
    var Core = getCore();
    var list = Array.isArray(state.pengurusList) ? state.pengurusList : [];
    var filtered = list.filter(function (u) {
      if (!u) return false;
      var jab = String(u.jabatan || u.Jabatan || '').trim();
      if (jab === 'Ketua') return true;
      var mods = parseAllowedModules(u.allowedModules !== undefined ? u.allowedModules : u.Allowed_Modules);
      return mods.indexOf(SCOPE) !== -1;
    });
    var finalList = filtered.length > 0 ? filtered : list;
    return typeof Core.sortGuruAZ === 'function' ? Core.sortGuruAZ(finalList) : finalList;
  }

  function syncNow(opts) {
    var options = opts || {};
    var Core = getCore();
    if (!state.session) return Promise.resolve({ ok: false });
    if (state.syncing && !options.force) return Promise.resolve({ ok: true, skipped: true });

    state.syncing = true;
    var action = options.full ? 'getScopeBootstrap' : 'syncDelta';
    var payload = {
      scope: SCOPE,
      syncVersion: options.full ? 0 : (state.versions.syncVersion || 0),
      settingsVersion: options.full ? 0 : (state.versions.settingsVersion || 0),
      publicAssetVersion: options.full ? 0 : (state.versions.publicAssetVersion || 0),
      protectedAssetVersion: options.full ? 0 : (state.versions.protectedAssetVersion || 0)
    };

    return Core.request(action, payload, { scope: SCOPE }).then(function (res) {
      state.syncing = false;
      if (handleAuthErrorIfNeeded(res)) return res;
      if (!res || !res.ok) {
        if (!options.silent) {
          toast((res && res.error && res.error.message) || 'Gagal menyinkronkan data Bendahara.', 'error');
        }
        return res;
      }
      if (res.data) {
        applyScopeData(res.data);
      }
      updateNavigationUi();
      renderActiveTabContent();
      if (!options.silent) {
        toast('Data Dompet Bendahara berhasil disinkronkan.', 'success');
      }
      return res;
    }).catch(function () {
      state.syncing = false;
      if (!options.silent) {
        toast('Koneksi sedang tidak stabil. Menampilkan data tersimpan.', 'warning');
      }
      return { ok: false };
    });
  }

  /* ------------------------------------------------------------------------
   * 4. SHELL, NAVIGASI (5 SLOT DESKTOP & MOBILE) & LOGIN GATE
   * ------------------------------------------------------------------------ */
  function renderShellForLoggedOut() {
    var Layout = getLayout();
    if (typeof Layout.setHeaderConfig === 'function') {
      Layout.setHeaderConfig({
        headerAction: {
          icon: 'home',
          title: 'Kembali ke Beranda',
          label: 'Home',
          href: './index.html'
        },
        onManualSync: function () {
          loadPublicAndRenderLogin();
        }
      });
    }
    if (typeof Layout.setNavItems === 'function') {
      Layout.setNavItems([
        { key: 'home', label: 'Beranda', mobileLabel: 'Home', icon: 'home', href: './index.html' }
      ], '', { sidebarFooterHtml: '' });
    }
  }

  function updateNavigationUi() {
    var Layout = getLayout();
    if (!state.session) {
      renderShellForLoggedOut();
      return;
    }

    var navItems = [
      {
        key: 'transaksi',
        label: 'Transaksi Kas',
        mobileLabel: 'Kas',
        icon: 'wallet',
        onClick: function () { switchTab('transaksi'); }
      },
      {
        key: 'bukukas',
        label: 'Buku Kas Iuran',
        mobileLabel: 'Iuran',
        icon: 'calendar',
        onClick: function () { switchTab('bukukas'); }
      },
      {
        key: 'rekap',
        label: 'Rekap & Cetak',
        mobileLabel: 'Rekap',
        icon: 'chart',
        onClick: function () { switchTab('rekap'); }
      },
      {
        key: 'kode',
        label: 'Kode Portal',
        mobileLabel: 'Kode',
        icon: 'lock',
        onClick: function () { switchTab('kode'); }
      },
      {
        key: 'home',
        label: 'Beranda',
        mobileLabel: 'Home',
        icon: 'home',
        href: './index.html'
      }
    ];

    var actorName = esc(state.session.namaGelar || 'Pengurus');
    var actorJab = esc(state.session.jabatan || 'Bendahara');
    var sidebarFooter =
      '<div style="padding:0.65rem 0.75rem;border-radius:0.9rem;background:rgba(255,255,255,0.06);margin-bottom:0.6rem;">' +
        '<div style="font-size:0.78rem;font-weight:700;color:#FFFFFF;" class="truncate-line">' + actorName + '</div>' +
        '<div style="font-size:0.68rem;color:#93C5FD;margin-top:1px;" class="truncate-line">' + actorJab + ' &bull; Bendahara</div>' +
        '<div style="display:flex;gap:0.4rem;margin-top:0.55rem;">' +
          '<button type="button" id="sb-ben-sync-btn" style="flex:1;padding:0.35rem 0.5rem;border-radius:0.6rem;border:1px solid rgba(255,255,255,0.16);background:rgba(37,99,235,0.28);color:#EFF6FF;font-size:0.7rem;font-weight:700;">Sinkron</button>' +
          '<button type="button" id="sb-ben-logout-btn" style="flex:1;padding:0.35rem 0.5rem;border-radius:0.6rem;border:1px solid rgba(244,63,94,0.35);background:rgba(244,63,94,0.18);color:#FFE4E6;font-size:0.7rem;font-weight:700;">Keluar</button>' +
        '</div>' +
      '</div>';

    if (typeof Layout.setHeaderConfig === 'function') {
      Layout.setHeaderConfig({
        headerAction: {
          icon: 'logout',
          title: 'Keluar Sesi Bendahara',
          label: 'Keluar',
          onClick: function () { logout(); }
        },
        onManualSync: function () { syncNow({ force: true }); }
      });
    }

    if (typeof Layout.setNavItems === 'function') {
      Layout.setNavItems(navItems, state.activeTab, { sidebarFooterHtml: sidebarFooter });
    }

    var sbSync = document.getElementById('sb-ben-sync-btn');
    if (sbSync) sbSync.addEventListener('click', function () { syncNow({ force: true }); });
    var sbLogout = document.getElementById('sb-ben-logout-btn');
    if (sbLogout) sbLogout.addEventListener('click', function () { logout(); });
  }

  function loadPublicAndRenderLogin() {
    var mainEl = document.getElementById('app-main');
    if (!mainEl) return;

    loadPublicBootstrapOnce().then(function () {
      if (state.session) return;
      renderLoginOrNotActivated(mainEl);
    });
  }

  function renderLoginOrNotActivated(mainEl) {
    var Layout = getLayout();
    var Core = getCore();

    if (state.systemActivated === false) {
      mainEl.innerHTML =
        '<div style="max-width:460px;margin:1.25rem auto 0;">' +
          '<div class="card-soft rounded-3xl bg-white border border-slate-200/80 p-6 text-center shadow-sm">' +
            '<div class="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 mx-auto mb-3 flex items-center justify-center">' +
              Layout.getIcon('lock', 24) +
            '</div>' +
            '<h1 class="text-base font-extrabold text-slate-900">Sistem Belum Diaktifkan</h1>' +
            '<p class="text-xs text-slate-500 mt-1.5 leading-relaxed">Sistem belum diaktifkan oleh Ketua di menu Pengaturan. Silakan hubungi Ketua MGMP Matematika Rayon 2 untuk menyelesaikan aktivasi awal.</p>' +
            '<div class="flex items-center justify-center gap-2 mt-4 flex-wrap">' +
              '<a href="./index.html" class="btn-secondary">Kembali ke Beranda</a>' +
              '<a href="./pengaturan.html" class="btn-primary">Buka Pengaturan</a>' +
            '</div>' +
          '</div>' +
        '</div>';
      return;
    }

    var users = getEligibleBendaharaPengurus();
    Layout.renderLoginGate(mainEl, {
      scope: SCOPE,
      icon: 'wallet',
      title: 'Dompet Bendahara',
      subtitle: 'Masuk sebagai pengurus berizin dengan Kode Akses Bendahara.',
      userLabel: 'Pilih Pengurus Berizin',
      secretLabel: 'Kode Akses Bendahara',
      secretPlaceholder: 'Masukkan kode akses Bendahara...',
      showJabatan: true,
      users: users,
      idleLocked: state.idleLocked,
      helperNote: users.length === 0
        ? 'Daftar pengurus berizin belum ditemukan. Pastikan Ketua telah memberi izin modul Bendahara di menu Pengaturan.'
        : '',
      onSubmit: function (form) {
        return Core.request('loginPengurus', {
          scope: SCOPE,
          idGuru: form.idGuru,
          secret: form.secret,
          includeBootstrap: true
        }, { scope: SCOPE, token: '' }).then(function (res) {
          if (!res || !res.ok || !res.data || !res.data.token) {
            var msg = (res && res.error && res.error.message) || 'Gagal masuk. Periksa pilihan pengurus dan kode akses.';
            form.showError(msg);
            return;
          }

          var d = res.data;
          var sessPayload = {
            token: d.token,
            uid: d.uid || d.idGuru || form.idGuru,
            namaGelar: d.namaGelar || (d.user && d.user.namaGelar) || '',
            jabatan: d.jabatan || (d.user && d.user.jabatan) || '',
            jenisKelamin: d.jenisKelamin || (d.user && d.user.jenisKelamin) || '',
            allowedModules: d.allowedModules || (d.user && d.user.allowedModules) || [],
            expiresAt: d.expiresAt
          };

          Core.setSession(SCOPE, sessPayload);
          state.session = Core.getSession(SCOPE) || sessPayload;
          state.idleLocked = false;

          if (d.bootstrap) {
            applyScopeData(d.bootstrap);
          } else {
            applyScopeData(d);
          }

          playSound('success');
          toast('Selamat datang, ' + (state.session.namaGelar || 'Bendahara') + '.', 'success');
          enterWorkspace({ skipInitialFetch: !!d.bootstrap });
        });
      }
    });
  }

  function logout() {
    var Layout = getLayout();
    var Core = getCore();
    Layout.confirmModal({
      title: 'Keluar dari Dompet Bendahara?',
      message: 'Sesi aktif dan salinan aset tanda tangan lokal di perangkat ini akan dihapus.',
      confirmText: 'Ya, Keluar',
      cancelText: 'Batal',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      if (typeof Layout.closeAllModals === 'function') Layout.closeAllModals();
      Promise.resolve(
        typeof Core.clearSession === 'function'
          ? Core.clearSession(SCOPE, { clearScopeCache: true })
          : true
      ).then(function () {
        state.session = null;
        state.idleLocked = false;
        state.transaksi = [];
        state.iuran = [];
        state.guru = [];
        state.kegiatan = [];
        state.protectedAssets = {};
        toast('Anda telah keluar dengan aman.', 'info');
        renderShellForLoggedOut();
        loadPublicAndRenderLogin();
      });
    });
  }

  /* ------------------------------------------------------------------------
   * 5. WORKSPACE UTAMA & BANNER MODE KEGIATAN BERLANGSUNG
   * ------------------------------------------------------------------------ */
  function enterWorkspace(opts) {
    var options = opts || {};
    var Core = getCore();
    updateNavigationUi();
    renderWorkspaceShell();

    hydrateAssetsFromStorage().then(function () {
      if (options.skipInitialFetch) {
        renderActiveTabContent();
        return;
      }

      var pCache = typeof Core.cacheGet === 'function'
        ? Core.cacheGet('scope_bootstrap:' + SCOPE)
        : Promise.resolve(null);

      pCache.then(function (cached) {
        if (cached && typeof cached === 'object') {
          applyScopeData(cached);
          updateNavigationUi();
          renderActiveTabContent();
          return syncNow({ silent: true, full: false });
        }
        renderActiveTabContent();
        return syncNow({ silent: true, full: true });
      });
    });
  }

  function renderWorkspaceShell() {
    var mainEl = document.getElementById('app-main');
    if (!mainEl) return;

    var existingBanners = document.getElementById('system-banners-root');
    var container = document.getElementById('bendahara-workspace');
    if (!container) {
      mainEl.innerHTML = '';
      if (existingBanners) mainEl.appendChild(existingBanners);
      container = document.createElement('div');
      container.id = 'bendahara-workspace';
      container.className = 'space-y-4';
      mainEl.appendChild(container);
    }

    container.innerHTML =
      '<div id="ben-event-mode-bar"></div>' +
      '<div id="ben-tab-content" class="min-w-0"></div>';
  }

  function switchTab(tabKey) {
    if (ALLOWED_TABS.indexOf(tabKey) === -1) tabKey = 'transaksi';
    state.activeTab = tabKey;

    try {
      var url = new URL(global.location.href);
      url.searchParams.set('tab', tabKey);
      global.history.replaceState(null, '', url.pathname + url.search);
    } catch (_) {}

    updateNavigationUi();
    renderActiveTabContent();
  }

  function renderEventModeBar() {
    var bar = document.getElementById('ben-event-mode-bar');
    if (!bar) return;

    if (state.activeTab !== 'transaksi' && state.activeTab !== 'bukukas') {
      bar.innerHTML = '';
      return;
    }

    var selectableEvents = state.kegiatan.filter(function (k) {
      return k.Status_Kegiatan !== 'DIBATALKAN';
    });

    if (selectableEvents.length === 0) {
      bar.innerHTML = '';
      return;
    }

    var activeEvent = getActiveModeKegiatan();
    var isOn = !!(state.activeKegiatanMode.enabled && activeEvent);
    var evMasuk = 0;
    var evKeluar = 0;
    if (isOn) {
      for (var i = 0; i < state.transaksi.length; i++) {
        var t = state.transaksi[i];
        if (t.Status_Transaksi === 'VOID' || t.ID_Kegiatan !== activeEvent.ID_Kegiatan) continue;
        if (t.Jenis === 'MASUK') evMasuk += t.Nominal;
        else evKeluar += t.Nominal;
      }
    }

    bar.innerHTML =
      '<div class="rounded-3xl border p-3.5 shadow-sm transition ' +
        (isOn ? 'bg-gradient-to-r from-blue-50 via-indigo-50/70 to-white border-blue-200' : 'bg-white border-slate-200/80') + '">' +
        '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
          '<div class="flex items-start gap-2.5 min-w-0">' +
            '<span class="mt-0.5 w-2.5 h-2.5 rounded-full shrink-0 ' + (isOn ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300') + '"></span>' +
            '<div class="min-w-0">' +
              '<div class="flex items-center gap-2 flex-wrap">' +
                '<span class="text-xs font-extrabold ' + (isOn ? 'text-blue-900' : 'text-slate-700') + '">Mode Kegiatan Berlangsung</span>' +
                (isOn ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">AKTIF</span>' : '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">UMUM</span>') +
              '</div>' +
              '<p class="text-[11px] text-slate-600 mt-0.5">' +
                (isOn
                  ? ('Transaksi &amp; iuran otomatis ditautkan ke <strong>' + esc(activeEvent.Nama_Kegiatan) + '</strong>. Kas Kegiatan: <strong class="text-emerald-700">+' + formatRp(evMasuk) + '</strong> / <strong class="text-rose-700">-' + formatRp(evKeluar) + '</strong>')
                  : 'Aktifkan saat rapat/MGMP berlangsung agar setiap transaksi &amp; pembayaran iuran otomatis tertaut ke agenda kegiatan.') +
              '</p>' +
            '</div>' +
          '</div>' +
          '<div class="flex items-center gap-2 shrink-0">' +
            '<select id="ben-event-mode-select" class="select-field text-xs py-2" style="width:auto;max-width:220px;">' +
              '<option value="">-- Mode Umum (Tanpa Kegiatan) --</option>' +
              selectableEvents.map(function (k) {
                var sel = isOn && activeEvent.ID_Kegiatan === k.ID_Kegiatan ? ' selected' : '';
                var mark = k.Is_Current ? ' ★' : '';
                return '<option value="' + esc(k.ID_Kegiatan) + '"' + sel + '>' + esc(k.Nama_Kegiatan + mark) + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
        '</div>' +
      '</div>';

    var selEl = bar.querySelector('#ben-event-mode-select');
    if (selEl) {
      selEl.addEventListener('change', function () {
        var val = selEl.value;
        if (val) {
          state.activeKegiatanMode.enabled = true;
          state.activeKegiatanMode.idKegiatan = val;
        } else {
          state.activeKegiatanMode.enabled = false;
          state.activeKegiatanMode.idKegiatan = '';
        }
        renderEventModeBar();
      });
    }
  }

  function renderActiveTabContent() {
    if (!state.session) return;
    if (!document.getElementById('ben-tab-content')) {
      renderWorkspaceShell();
    }
    renderEventModeBar();

    var host = document.getElementById('ben-tab-content');
    if (!host) return;

    if (state.activeTab === 'transaksi') {
      renderTransaksiView(host);
    } else if (state.activeTab === 'bukukas') {
      renderBukuKasView(host);
    } else if (state.activeTab === 'rekap') {
      renderRekapView(host);
    } else if (state.activeTab === 'kode') {
      renderKodePortalView(host);
    }
  }

  /* ------------------------------------------------------------------------
   * 6. TAB 1: CATATAN TRANSAKSI KAS (saveTransaksi & voidTransaksi)
   * ------------------------------------------------------------------------ */
  function computeOverallCashSummary() {
    var masuk = 0;
    var keluar = 0;
    var countAktif = 0;
    for (var i = 0; i < state.transaksi.length; i++) {
      var t = state.transaksi[i];
      if (t.Status_Transaksi === 'VOID') continue;
      countAktif++;
      if (t.Jenis === 'MASUK') masuk += t.Nominal;
      else keluar += t.Nominal;
    }
    return {
      masuk: masuk,
      keluar: keluar,
      saldo: masuk - keluar,
      countAktif: countAktif
    };
  }

  function renderTransaksiView(host) {
    var Core = getCore();
    var Layout = getLayout();
    var summary = computeOverallCashSummary();
    var f = state.filters.transaksi;
    var q = f.search.trim().toLowerCase();

    var sorted = state.transaksi.slice().sort(function (a, b) {
      var da = String(a.Tanggal_ISO || '') + '|' + String(a.Created_At || a.ID_Transaksi);
      var db = String(b.Tanggal_ISO || '') + '|' + String(b.Created_At || b.ID_Transaksi);
      return db.localeCompare(da);
    });

    var filtered = sorted.filter(function (t) {
      if (f.jenis !== 'ALL' && t.Jenis !== f.jenis) return false;
      if (f.status !== 'ALL' && t.Status_Transaksi !== f.status) return false;
      if (f.kegiatan === 'UMUM' && t.ID_Kegiatan) return false;
      if (f.kegiatan !== 'ALL' && f.kegiatan !== 'UMUM' && t.ID_Kegiatan !== f.kegiatan) return false;
      if (f.bulan && t.Tanggal_ISO.slice(0, 7) !== f.bulan) return false;
      if (q) {
        var kg = getKegiatanById(t.ID_Kegiatan);
        var hay = [
          t.ID_Transaksi, t.Kategori, t.Keterangan, t.Metode_Bayar,
          t.Actor_Name, kg ? kg.Nama_Kegiatan : ''
        ].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    host.innerHTML =
      '<div class="space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
            '<div>' +
              '<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold mb-1.5">' +
                '<span>Dompet Bendahara SIGMA R-2</span>' +
              '</div>' +
              '<h2 class="text-lg sm:text-xl font-extrabold text-slate-900">Catatan Transaksi Kas</h2>' +
              '<p class="text-xs text-slate-500 mt-0.5">Pencatatan kas masuk &amp; keluar real-time dengan jejak audit Soft-Void tanpa hapus permanen.</p>' +
            '</div>' +
            '<div class="flex items-center gap-2 flex-wrap">' +
              '<button type="button" id="btn-trx-masuk" class="px-3.5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition">' +
                Layout.getIcon('plus', 15) + '<span>Kas Masuk</span>' +
              '</button>' +
              '<button type="button" id="btn-trx-keluar" class="px-3.5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition">' +
                Layout.getIcon('plus', 15) + '<span>Kas Keluar</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-4">' +
            '<div class="rounded-2xl bg-slate-900 text-white p-3.5">' +
              '<p class="text-[11px] font-semibold text-blue-200">Saldo Kas Saat Ini</p>' +
              '<p class="text-xl sm:text-2xl font-extrabold mt-0.5">' + esc(formatRp(summary.saldo)) + '</p>' +
              '<p class="text-[10px] text-slate-300 mt-1">' + summary.countAktif + ' transaksi aktif tercatat</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-3.5">' +
              '<p class="text-[11px] font-semibold text-emerald-700">Total Pemasukan</p>' +
              '<p class="text-lg sm:text-xl font-extrabold text-emerald-900 mt-0.5">' + esc(formatRp(summary.masuk)) + '</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-rose-50/80 border border-rose-100 p-3.5">' +
              '<p class="text-[11px] font-semibold text-rose-700">Total Pengeluaran</p>' +
              '<p class="text-lg sm:text-xl font-extrabold text-rose-900 mt-0.5">' + esc(formatRp(summary.keluar)) + '</p>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="rounded-3xl bg-white border border-slate-200/80 p-3.5 shadow-sm space-y-2.5">' +
          '<div class="flex flex-col sm:flex-row gap-2.5">' +
            '<input type="search" id="filter-trx-search" value="' + esc(f.search) + '" placeholder="Cari uraian, kategori, metode, atau ID transaksi..." class="input-field flex-1 text-xs">' +
            '<input type="month" id="filter-trx-bulan" value="' + esc(f.bulan) + '" class="input-field text-xs" style="width:auto;" title="Filter Bulan">' +
          '</div>' +
          '<div class="flex items-center gap-2 overflow-x-auto pb-0.5">' +
            '<select id="filter-trx-jenis" class="select-field text-xs" style="width:auto;">' +
              '<option value="ALL"' + (f.jenis === 'ALL' ? ' selected' : '') + '>Semua Jenis</option>' +
              '<option value="MASUK"' + (f.jenis === 'MASUK' ? ' selected' : '') + '>Pemasukan</option>' +
              '<option value="KELUAR"' + (f.jenis === 'KELUAR' ? ' selected' : '') + '>Pengeluaran</option>' +
            '</select>' +
            '<select id="filter-trx-status" class="select-field text-xs" style="width:auto;">' +
              '<option value="AKTIF"' + (f.status === 'AKTIF' ? ' selected' : '') + '>Aktif</option>' +
              '<option value="VOID"' + (f.status === 'VOID' ? ' selected' : '') + '>Dibatalkan (VOID)</option>' +
              '<option value="ALL"' + (f.status === 'ALL' ? ' selected' : '') + '>Semua Status</option>' +
            '</select>' +
            '<select id="filter-trx-kegiatan" class="select-field text-xs" style="width:auto;max-width:220px;">' +
              '<option value="ALL"' + (f.kegiatan === 'ALL' ? ' selected' : '') + '>Semua Kegiatan</option>' +
              '<option value="UMUM"' + (f.kegiatan === 'UMUM' ? ' selected' : '') + '>Kas Umum (Non-Kegiatan)</option>' +
              state.kegiatan.map(function (k) {
                return '<option value="' + esc(k.ID_Kegiatan) + '"' + (f.kegiatan === k.ID_Kegiatan ? ' selected' : '') + '>' + esc(k.Nama_Kegiatan) + '</option>';
              }).join('') +
            '</select>' +
            (f.bulan || f.search || f.jenis !== 'ALL' || f.kegiatan !== 'ALL' || f.status !== 'AKTIF'
              ? '<button type="button" id="btn-trx-reset-filter" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold shrink-0">Reset</button>'
              : '') +
          '</div>' +
        '</div>' +

        (filtered.length === 0
          ? Layout.renderEmptyState({
              icon: 'wallet',
              title: 'Belum Ada Transaksi Kas',
              description: sorted.length === 0
                ? 'Catat pemasukan atau pengeluaran pertama menggunakan tombol Kas Masuk / Kas Keluar di atas.'
                : 'Tidak ada transaksi yang cocok dengan filter pencarian saat ini.'
            })
          : '<div class="space-y-2.5" id="trx-list-wrap">' + filtered.map(function (t) {
              return renderTransaksiCard(t, Core);
            }).join('') + '</div>') +
      '</div>';

    bindTransaksiEvents(host);
  }

  function renderTransaksiCard(t, Core) {
    var isMasuk = t.Jenis === 'MASUK';
    var isVoid = t.Status_Transaksi === 'VOID';
    var isFromIuran = !!t.Ref_Iuran || t.Kategori === 'Iuran Kas Bulanan';
    var kg = getKegiatanById(t.ID_Kegiatan);
    var buktiUrl = t.Bukti_File_ID && typeof Core.getDrivePreviewUrl === 'function'
      ? Core.getDrivePreviewUrl(t.Bukti_File_ID)
      : '';

    return (
      '<article class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm ' + (isVoid ? 'opacity-65 bg-slate-50/70' : '') + '">' +
        '<div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">' +
          '<div class="min-w-0 flex-1">' +
            '<div class="flex items-center gap-1.5 flex-wrap mb-1">' +
              '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ' +
                (isVoid
                  ? 'bg-slate-200 text-slate-600'
                  : (isMasuk ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200')) + '">' +
                (isVoid ? 'VOID' : (isMasuk ? 'MASUK' : 'KELUAR')) +
              '</span>' +
              '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">' + esc(t.Kategori) + '</span>' +
              '<span class="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">' + esc(t.Metode_Bayar) + '</span>' +
              (kg ? '<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-semibold">' + esc(kg.Nama_Kegiatan) + '</span>' : '') +
            '</div>' +
            '<h3 class="text-sm font-extrabold text-slate-900 break-words ' + (isVoid ? 'line-through text-slate-500' : '') + '">' + esc(t.Keterangan || t.Kategori) + '</h3>' +
            '<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 mt-1">' +
              '<span><strong class="text-slate-700">Tanggal:</strong> ' + esc(formatDateDisplay(t.Tanggal_ISO)) + '</span>' +
              '<span class="font-mono text-[10px]">' + esc(t.ID_Transaksi) + '</span>' +
              (t.Actor_Name ? '<span><strong class="text-slate-700">Dicatat:</strong> ' + esc(t.Actor_Name) + '</span>' : '') +
            '</div>' +
            (isVoid && t.Alasan_Void
              ? '<p class="text-[11px] text-rose-700 font-semibold mt-1.5">Alasan VOID: ' + esc(t.Alasan_Void) + '</p>'
              : '') +
          '</div>' +

          '<div class="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">' +
            '<div class="text-base sm:text-lg font-extrabold ' +
              (isVoid ? 'text-slate-400 line-through' : (isMasuk ? 'text-emerald-700' : 'text-rose-700')) + '">' +
              (isMasuk ? '+' : '-') + esc(formatRp(t.Nominal)) +
            '</div>' +
            '<div class="flex items-center gap-1.5 flex-wrap">' +
              (buktiUrl
                ? '<a href="' + esc(buktiUrl) + '" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition">Bukti</a>'
                : '') +
              (!isVoid && isFromIuran && t.ID_Guru
                ? '<button type="button" data-trx-action="struk" data-id="' + esc(t.ID_Transaksi) + '" class="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold transition">Struk</button>'
                : '') +
              (!isVoid && !isFromIuran
                ? '<button type="button" data-trx-action="edit" data-id="' + esc(t.ID_Transaksi) + '" class="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold transition">Edit</button>'
                : '') +
              (!isVoid
                ? '<button type="button" data-trx-action="void" data-id="' + esc(t.ID_Transaksi) + '" class="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold transition">Void</button>'
                : '') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function bindTransaksiEvents(host) {
    var btnMasuk = host.querySelector('#btn-trx-masuk');
    if (btnMasuk) btnMasuk.addEventListener('click', function () { openTransaksiModal(null, 'MASUK'); });
    var btnKeluar = host.querySelector('#btn-trx-keluar');
    if (btnKeluar) btnKeluar.addEventListener('click', function () { openTransaksiModal(null, 'KELUAR'); });

    var searchEl = host.querySelector('#filter-trx-search');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        var pos = searchEl.selectionStart;
        state.filters.transaksi.search = searchEl.value;
        renderTransaksiView(host);
        var restored = host.querySelector('#filter-trx-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var bulanEl = host.querySelector('#filter-trx-bulan');
    if (bulanEl) {
      bulanEl.addEventListener('change', function () {
        state.filters.transaksi.bulan = bulanEl.value;
        renderTransaksiView(host);
      });
    }

    var jenisEl = host.querySelector('#filter-trx-jenis');
    if (jenisEl) {
      jenisEl.addEventListener('change', function () {
        state.filters.transaksi.jenis = jenisEl.value;
        renderTransaksiView(host);
      });
    }

    var statusEl = host.querySelector('#filter-trx-status');
    if (statusEl) {
      statusEl.addEventListener('change', function () {
        state.filters.transaksi.status = statusEl.value;
        renderTransaksiView(host);
      });
    }

    var kegEl = host.querySelector('#filter-trx-kegiatan');
    if (kegEl) {
      kegEl.addEventListener('change', function () {
        state.filters.transaksi.kegiatan = kegEl.value;
        renderTransaksiView(host);
      });
    }

    var resetBtn = host.querySelector('#btn-trx-reset-filter');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state.filters.transaksi = { search: '', jenis: 'ALL', status: 'AKTIF', kegiatan: 'ALL', bulan: '' };
        renderTransaksiView(host);
      });
    }

    var listWrap = host.querySelector('#trx-list-wrap');
    if (listWrap) {
      listWrap.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-trx-action]');
        if (!btn) return;
        var act = btn.getAttribute('data-trx-action');
        var id = btn.getAttribute('data-id');
        var found = state.transaksi.find(function (x) { return x.ID_Transaksi === id; });
        if (!found) return;

        if (act === 'edit') {
          openTransaksiModal(found, found.Jenis);
        } else if (act === 'void') {
          openVoidTransaksiModal(found);
        } else if (act === 'struk') {
          openStrukByTransaksi(found);
        }
      });
    }
  }

  function readBuktiAsBase64Safe(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        resolve(null);
        return;
      }
      // Guard <= 3 MB ketat pra-FileReader
      if (file.size > MAX_BUKTI_BYTES) {
        reject(new Error('Ukuran bukti nota melebihi 3 MB (' + formatBytes(file.size) + '). Kompres foto/PDF terlebih dahulu.'));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        var idx = dataUrl.indexOf(',');
        resolve({
          base64: idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl,
          fileName: file.name || 'bukti-nota',
          mimeType: file.type || 'application/octet-stream',
          fileSize: file.size || 0
        });
      };
      reader.onerror = function () {
        reject(new Error('Gagal membaca berkas bukti nota dari perangkat Anda.'));
      };
      reader.readAsDataURL(file);
    });
  }

  function openTransaksiModal(trxOrNull, defaultJenis) {
    var Core = getCore();
    var Layout = getLayout();
    var isEdit = !!(trxOrNull && trxOrNull.ID_Transaksi);
    var activeEvent = getActiveModeKegiatan();
    var t = isEdit ? trxOrNull : {
      ID_Transaksi: '',
      Tanggal_ISO: getWibNow().dateStr,
      Jenis: defaultJenis === 'KELUAR' ? 'KELUAR' : 'MASUK',
      Kategori: defaultJenis === 'KELUAR' ? KATEGORI_KELUAR[0] : KATEGORI_MASUK[1],
      Nominal: '',
      Keterangan: '',
      Metode_Bayar: 'TUNAI',
      ID_Kegiatan: activeEvent ? activeEvent.ID_Kegiatan : '',
      Bukti_File_ID: ''
    };

    function buildKategoriOptions(jenisVal, selectedVal) {
      var list = jenisVal === 'KELUAR' ? KATEGORI_KELUAR : KATEGORI_MASUK;
      var opts = list.slice();
      if (selectedVal && opts.indexOf(selectedVal) === -1) opts.unshift(selectedVal);
      return opts.map(function (kat) {
        return '<option value="' + esc(kat) + '"' + (selectedVal === kat ? ' selected' : '') + '>' + esc(kat) + '</option>';
      }).join('');
    }

    Layout.openModal({
      id: 'ben-modal-transaksi',
      title: isEdit ? 'Edit Transaksi Kas' : (t.Jenis === 'MASUK' ? 'Catat Kas Masuk' : 'Catat Kas Keluar'),
      subtitle: 'Setiap perubahan tercatat dalam histori Dompet Bendahara.',
      size: 'lg',
      bodyHtml:
        '<form id="ben-form-trx" class="space-y-3.5" novalidate>' +
          '<div class="grid grid-cols-2 gap-2">' +
            '<label class="flex items-center justify-center gap-2 p-2.5 rounded-2xl border cursor-pointer font-bold text-xs ' +
              (t.Jenis === 'MASUK' ? 'bg-emerald-50 border-emerald-400 text-emerald-800' : 'bg-white border-slate-200 text-slate-600') + '" id="lbl-trx-masuk">' +
              '<input type="radio" name="trx-jenis" value="MASUK" class="accent-emerald-600"' + (t.Jenis === 'MASUK' ? ' checked' : '') + '>' +
              '<span>KAS MASUK</span>' +
            '</label>' +
            '<label class="flex items-center justify-center gap-2 p-2.5 rounded-2xl border cursor-pointer font-bold text-xs ' +
              (t.Jenis === 'KELUAR' ? 'bg-rose-50 border-rose-400 text-rose-800' : 'bg-white border-slate-200 text-slate-600') + '" id="lbl-trx-keluar">' +
              '<input type="radio" name="trx-jenis" value="KELUAR" class="accent-rose-600"' + (t.Jenis === 'KELUAR' ? ' checked' : '') + '>' +
              '<span>KAS KELUAR</span>' +
            '</label>' +
          '</div>' +

          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
            '<div>' +
              '<label class="form-label" for="trx-tanggal">Tanggal Transaksi <span class="text-rose-500">*</span></label>' +
              '<input id="trx-tanggal" type="date" class="input-field" required value="' + esc(t.Tanggal_ISO) + '">' +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="trx-nominal">Nominal (Rp) <span class="text-rose-500">*</span></label>' +
              '<input id="trx-nominal" type="number" min="100" step="100" inputmode="numeric" class="input-field font-bold" required value="' + esc(t.Nominal) + '" placeholder="Contoh: 150000">' +
              '<p id="trx-nominal-preview" class="text-[11px] font-bold text-blue-700 mt-1">' + (t.Nominal ? esc(formatRp(t.Nominal)) : 'Rp 0') + '</p>' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
            '<div>' +
              '<label class="form-label" for="trx-kategori">Kategori <span class="text-rose-500">*</span></label>' +
              '<select id="trx-kategori" class="select-field">' + buildKategoriOptions(t.Jenis, t.Kategori) + '</select>' +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="trx-metode">Metode Pembayaran</label>' +
              '<select id="trx-metode" class="select-field">' +
                METODE_LIST.map(function (m) {
                  return '<option value="' + esc(m) + '"' + (t.Metode_Bayar === m ? ' selected' : '') + '>' + esc(m) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
          '</div>' +

          '<div>' +
            '<label class="form-label" for="trx-keterangan">Uraian / Keterangan <span class="text-rose-500">*</span></label>' +
            '<textarea id="trx-keterangan" rows="3" class="textarea-field" maxlength="500" required placeholder="Contoh: Konsumsi rapat koordinasi MGMP Rayon 2 bulan ini">' + esc(t.Keterangan) + '</textarea>' +
          '</div>' +

          '<div>' +
            '<label class="form-label" for="trx-kegiatan">Tautkan ke Kegiatan (Opsional)</label>' +
            '<select id="trx-kegiatan" class="select-field">' +
              '<option value="">-- Kas Umum (Tidak Tertaut Kegiatan) --</option>' +
              state.kegiatan.map(function (k) {
                return '<option value="' + esc(k.ID_Kegiatan) + '"' + (t.ID_Kegiatan === k.ID_Kegiatan ? ' selected' : '') + '>' +
                  esc(k.Nama_Kegiatan + (k.Is_Current ? ' ★' : '')) +
                '</option>';
              }).join('') +
            '</select>' +
          '</div>' +

          '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5">' +
            '<label class="form-label" for="trx-bukti">Unggah Foto Nota / Bukti Transfer (Opsional, Maks. 3 MB)</label>' +
            '<input id="trx-bukti" type="file" accept="image/*,application/pdf" class="input-field text-xs bg-white">' +
            '<p id="trx-bukti-hint" class="text-[11px] text-slate-500">' +
              (t.Bukti_File_ID ? 'Bukti lama sudah tersimpan di Drive. Biarkan kosong jika tidak ingin mengganti.' : 'Berkas di atas 3 MB otomatis ditolak demi menjaga kecepatan unggah.') +
            '</p>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="ben-modal-transaksi">Batal</button>' +
        '<button type="submit" form="ben-form-trx" id="btn-save-trx" class="btn-primary">' + (isEdit ? 'Simpan Perubahan' : 'Simpan Transaksi') + '</button>',
      onMount: function (el, mid) {
        var form = el.querySelector('#ben-form-trx');
        var saveBtn = el.querySelector('#btn-save-trx');
        var katSel = el.querySelector('#trx-kategori');
        var nomInput = el.querySelector('#trx-nominal');
        var nomPreview = el.querySelector('#trx-nominal-preview');
        var buktiInput = el.querySelector('#trx-bukti');
        var buktiHint = el.querySelector('#trx-bukti-hint');
        var lblMasuk = el.querySelector('#lbl-trx-masuk');
        var lblKeluar = el.querySelector('#lbl-trx-keluar');

        el.querySelectorAll('input[name="trx-jenis"]').forEach(function (radio) {
          radio.addEventListener('change', function () {
            var val = radio.value;
            katSel.innerHTML = buildKategoriOptions(val, val === 'KELUAR' ? KATEGORI_KELUAR[0] : KATEGORI_MASUK[1]);
            lblMasuk.className = 'flex items-center justify-center gap-2 p-2.5 rounded-2xl border cursor-pointer font-bold text-xs ' +
              (val === 'MASUK' ? 'bg-emerald-50 border-emerald-400 text-emerald-800' : 'bg-white border-slate-200 text-slate-600');
            lblKeluar.className = 'flex items-center justify-center gap-2 p-2.5 rounded-2xl border cursor-pointer font-bold text-xs ' +
              (val === 'KELUAR' ? 'bg-rose-50 border-rose-400 text-rose-800' : 'bg-white border-slate-200 text-slate-600');
          });
        });

        nomInput.addEventListener('input', function () {
          var v = Math.round(Number(nomInput.value || 0));
          nomPreview.textContent = formatRp(Number.isFinite(v) && v > 0 ? v : 0);
        });

        buktiInput.addEventListener('change', function () {
          var file = buktiInput.files && buktiInput.files[0];
          if (!file) return;
          if (file.size > MAX_BUKTI_BYTES) {
            toast('Ukuran bukti nota ' + formatBytes(file.size) + ' melebihi batas 3 MB.', 'warning');
            buktiInput.value = '';
            buktiHint.textContent = 'Berkas ditolak (> 3 MB). Silakan pilih berkas yang lebih kecil.';
            buktiHint.className = 'text-[11px] font-bold text-rose-600';
            return;
          }
          buktiHint.textContent = 'Siap diunggah: ' + file.name + ' (' + formatBytes(file.size) + ')';
          buktiHint.className = 'text-[11px] font-bold text-emerald-700';
        });

        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var jenisChecked = el.querySelector('input[name="trx-jenis"]:checked');
          var jenis = jenisChecked ? jenisChecked.value : 'MASUK';
          var tanggal = el.querySelector('#trx-tanggal').value;
          var nominal = Math.round(Number(nomInput.value || 0));
          var kategori = katSel.value;
          var metode = el.querySelector('#trx-metode').value;
          var keterangan = el.querySelector('#trx-keterangan').value.trim();
          var idKegiatan = el.querySelector('#trx-kegiatan').value;
          var selectedFile = buktiInput.files && buktiInput.files[0] ? buktiInput.files[0] : null;

          if (!tanggal) {
            toast('Tanggal transaksi wajib diisi.', 'warning');
            return;
          }
          if (!Number.isFinite(nominal) || nominal <= 0) {
            toast('Nominal transaksi harus lebih dari Rp 0.', 'warning');
            return;
          }
          if (!keterangan) {
            toast('Uraian / Keterangan transaksi wajib diisi.', 'warning');
            return;
          }
          if (selectedFile && selectedFile.size > MAX_BUKTI_BYTES) {
            toast('Ukuran bukti nota melebihi 3 MB.', 'warning');
            return;
          }

          Core.withSubmitLock('save-trx', saveBtn, function () {
            var reqId = isEdit ? (t.Request_ID || '') : generateRequestId('TRX');
            return readBuktiAsBase64Safe(selectedFile).then(function (fileObj) {
              var payload = {
                idTransaksi: t.ID_Transaksi || '',
                ID_Transaksi: t.ID_Transaksi || '',
                requestId: reqId,
                Request_ID: reqId,
                jenis: jenis,
                Jenis: jenis,
                tanggal: tanggal,
                Tanggal_WIB: tanggal,
                nominal: nominal,
                Nominal: nominal,
                kategori: kategori,
                Kategori: kategori,
                metode: metode,
                Metode_Bayar: metode,
                keterangan: keterangan,
                Keterangan: keterangan,
                idKegiatan: idKegiatan,
                ID_Kegiatan: idKegiatan
              };

              if (fileObj) {
                payload.fileBase64 = fileObj.base64;
                payload.fileName = typeof Core.sanitizeFileName === 'function'
                  ? Core.sanitizeFileName(fileObj.fileName)
                  : fileObj.fileName;
                payload.mimeType = fileObj.mimeType;
                payload.fileSize = fileObj.fileSize;
              }

              return Core.request('saveTransaksi', payload, { scope: SCOPE, noRetry: true }).then(function (res) {
                // Bebaskan memori Base64 segera pasca-fetch
                payload.fileBase64 = null;
                if (fileObj) fileObj.base64 = null;

                if (handleAuthErrorIfNeeded(res)) return;
                if (!res || !res.ok) {
                  toast((res && res.error && res.error.message) || 'Gagal menyimpan transaksi kas.', 'error');
                  playSound('error');
                  return;
                }

                var savedRaw = (res.data && (res.data.transaksi || res.data.record || res.data)) || payload;
                var saved = normalizeTransaksi(savedRaw);
                if (!saved.ID_Transaksi) saved.ID_Transaksi = t.ID_Transaksi || ('TRX-' + Date.now());
                if (!saved.Actor_Name) saved.Actor_Name = (state.session && state.session.namaGelar) || 'Bendahara';

                var idx = state.transaksi.findIndex(function (x) { return x.ID_Transaksi === saved.ID_Transaksi; });
                if (idx >= 0) state.transaksi[idx] = saved;
                else state.transaksi.unshift(saved);

                persistScopeCache();
                Layout.closeModal(mid);
                renderActiveTabContent();
                playSound('success');
                toast(isEdit ? 'Transaksi kas diperbarui.' : 'Transaksi kas berhasil dicatat.', 'success');
                syncNow({ silent: true, force: true });
              }).catch(function (err) {
                payload.fileBase64 = null;
                if (fileObj) fileObj.base64 = null;
                toast((err && err.message) || 'Terjadi kesalahan saat menyimpan transaksi.', 'error');
                playSound('error');
              });
            }, function (fileErr) {
              toast((fileErr && fileErr.message) || 'Gagal membaca bukti nota.', 'warning');
            });
          });
        });
      }
    });
  }

  function openVoidTransaksiModal(trx) {
    var Core = getCore();
    var Layout = getLayout();
    var isFromIuran = !!trx.Ref_Iuran || trx.Kategori === 'Iuran Kas Bulanan';

    Layout.openModal({
      id: 'ben-modal-void-trx',
      title: 'Batalkan (VOID) Transaksi Kas?',
      subtitle: trx.ID_Transaksi + ' • ' + formatRp(trx.Nominal),
      bodyHtml:
        '<form id="ben-form-void" class="space-y-3" novalidate>' +
          '<div class="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 leading-relaxed">' +
            'Transaksi tidak akan dihapus permanen demi integritas audit. Statusnya berubah menjadi <strong>VOID</strong> dan tidak lagi dihitung dalam saldo kas.' +
            (isFromIuran ? ' <strong>Catatan:</strong> Status lunas pada Buku Kas Iuran yang terhubung juga akan ikut dibatalkan.' : '') +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="void-alasan">Alasan Pembatalan (Wajib) <span class="text-rose-500">*</span></label>' +
            '<textarea id="void-alasan" rows="3" class="textarea-field" required maxlength="300" placeholder="Contoh: Salah input nominal / duplikasi pencatatan"></textarea>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="ben-modal-void-trx">Batal</button>' +
        '<button type="submit" form="ben-form-void" id="btn-confirm-void" class="btn-danger">Ya, VOID Transaksi</button>',
      onMount: function (el, mid) {
        var form = el.querySelector('#ben-form-void');
        var btn = el.querySelector('#btn-confirm-void');

        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var alasan = el.querySelector('#void-alasan').value.trim();
          if (alasan.length < 4) {
            toast('Tuliskan alasan pembatalan minimal 4 karakter.', 'warning');
            return;
          }

          Core.withSubmitLock('void-trx:' + trx.ID_Transaksi, btn, function () {
            var action = isFromIuran ? 'voidIuran' : 'voidTransaksi';
            return Core.request(action, {
              idTransaksi: trx.ID_Transaksi,
              ID_Transaksi: trx.ID_Transaksi,
              alasanVoid: alasan,
              Alasan_Void: alasan
            }, { scope: SCOPE, noRetry: true }).then(function (res) {
              if (handleAuthErrorIfNeeded(res)) return;
              if (!res || !res.ok) {
                toast((res && res.error && res.error.message) || 'Gagal membatalkan transaksi.', 'error');
                playSound('error');
                return;
              }
              trx.Status_Transaksi = 'VOID';
              trx.Alasan_Void = alasan;
              if (isFromIuran) {
                state.iuran.forEach(function (iu) {
                  if (iu.ID_Transaksi === trx.ID_Transaksi) {
                    iu.Status_Iuran = 'VOID';
                    iu.Alasan_Void = alasan;
                  }
                });
              }
              persistScopeCache();
              Layout.closeModal(mid);
              renderActiveTabContent();
              playSound('success');
              toast('Transaksi berhasil diubah menjadi VOID.', 'success');
              syncNow({ silent: true, force: true });
            });
          });
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 7. TAB 2: BUKU KAS IURAN MULTI-BULAN (bayarIuran & Struk .png)
   * ------------------------------------------------------------------------ */
  function buildIuranMatrixForYear(tahun) {
    var Core = getCore();
    var nominalDefault = getNominalIuranDefault();
    var globalMulai = getGlobalMulaiKas();
    var nowWib = getWibNow();
    var currentYm = nowWib.ym;

    var paidMap = {}; // key: idGuru + '|' + YYYY-MM -> iuran record
    for (var i = 0; i < state.iuran.length; i++) {
      var iu = state.iuran[i];
      if (iu.Status_Iuran === 'VOID' || !iu.ID_Guru || !iu.Bulan_Kas) continue;
      paidMap[iu.ID_Guru + '|' + iu.Bulan_Kas] = iu;
    }

    var guruAktif = state.guru.filter(function (g) { return g.Status_Aktif === 'AKTIF'; });
    guruAktif = typeof Core.sortGuruAZ === 'function' ? Core.sortGuruAZ(guruAktif) : guruAktif;

    var rows = [];
    var totalTunggakanRp = 0;
    var totalGuruTunggakan = 0;
    var totalTerkumpulTahun = 0;
    var totalLunasBulanIni = 0;

    for (var gIdx = 0; gIdx < guruAktif.length; gIdx++) {
      var g = guruAktif[gIdx];
      var mulaiKas = /^\d{4}-\d{2}$/.test(g.Mulai_Kas) ? g.Mulai_Kas : globalMulai;
      var months = [];
      var unpaidTunggakan = [];
      var paidCountYear = 0;
      var paidTotalYear = 0;
      var lunasBulanIni = false;

      for (var m = 1; m <= 12; m++) {
        var mStr = String(m).padStart(2, '0');
        var ym = tahun + '-' + mStr;
        var rec = paidMap[g.ID_Guru + '|' + ym] || null;
        var st = 'BELUM';

        if (rec) {
          st = 'LUNAS';
          paidCountYear++;
          paidTotalYear += (rec.Nominal || nominalDefault);
          totalTerkumpulTahun += (rec.Nominal || nominalDefault);
          if (ym === currentYm) lunasBulanIni = true;
        } else if (ym < mulaiKas) {
          st = 'TIDAK_WAJIB';
        } else if (ym <= currentYm) {
          st = 'TUNGGAKAN';
          unpaidTunggakan.push(ym);
        }

        months.push({
          bulan: m,
          ym: ym,
          label: BULAN_SHORT[m - 1],
          status: st,
          record: rec
        });
      }

      if (lunasBulanIni) totalLunasBulanIni++;
      if (unpaidTunggakan.length > 0) {
        totalGuruTunggakan++;
        totalTunggakanRp += unpaidTunggakan.length * nominalDefault;
      }

      rows.push({
        guru: g,
        mulaiKas: mulaiKas,
        months: months,
        unpaidTunggakan: unpaidTunggakan,
        tunggakanRp: unpaidTunggakan.length * nominalDefault,
        paidCountYear: paidCountYear,
        paidTotalYear: paidTotalYear,
        lunasBulanIni: lunasBulanIni
      });
    }

    return {
      tahun: tahun,
      nominalDefault: nominalDefault,
      currentYm: currentYm,
      rows: rows,
      stats: {
        totalGuru: rows.length,
        totalLunasBulanIni: totalLunasBulanIni,
        totalGuruTunggakan: totalGuruTunggakan,
        totalTunggakanRp: totalTunggakanRp,
        totalTerkumpulTahun: totalTerkumpulTahun
      }
    };
  }

  function renderBukuKasView(host) {
    var Core = getCore();
    var Layout = getLayout();
    var f = state.filters.bukukas;
    var matrix = buildIuranMatrixForYear(Number(f.tahun) || getWibNow().year);
    var q = f.search.trim().toLowerCase();
    var nowYear = getWibNow().year;

    var yearOptions = [];
    for (var y = nowYear + 1; y >= nowYear - 3; y--) {
      yearOptions.push(y);
    }

    var filteredRows = matrix.rows.filter(function (r) {
      if (f.status === 'TUNGGAKAN' && r.unpaidTunggakan.length === 0) return false;
      if (f.status === 'LUNAS_BULAN_INI' && !r.lunasBulanIni) return false;
      if (f.status === 'BELUM_PERNAH' && r.paidCountYear > 0) return false;
      if (q) {
        var hay = [r.guru.Nama_Gelar, r.guru.Asal_Sekolah, r.guru.Jabatan].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    host.innerHTML =
      '<div class="space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
            '<div>' +
              '<button type="button" id="btn-open-kas-settings" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold mb-1.5 transition">' +
                '<span>Iuran Kas: ' + esc(formatRp(matrix.nominalDefault)) + ' / bulan</span>' +
                Layout.getIcon('settings', 11) +
              '</button>' +
              '<h2 class="text-lg sm:text-xl font-extrabold text-slate-900">Buku Kas Iuran Anggota</h2>' +
            '</div>' +
            '<div class="flex items-center gap-2">' +
              '<select id="filter-bk-tahun" class="select-field text-xs font-extrabold" style="width:auto;">' +
                yearOptions.map(function (yr) {
                  return '<option value="' + yr + '"' + (matrix.tahun === yr ? ' selected' : '') + '>Tahun ' + yr + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-4">' +
            '<div class="rounded-2xl bg-blue-50/70 border border-blue-100 p-3">' +
              '<p class="text-[11px] font-semibold text-blue-700">Guru Aktif</p>' +
              '<p class="text-lg font-extrabold text-slate-900 mt-0.5">' + matrix.stats.totalGuru + ' Guru</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-3">' +
              '<p class="text-[11px] font-semibold text-emerald-700">Terkumpul ' + matrix.tahun + '</p>' +
              '<p class="text-lg font-extrabold text-emerald-900 mt-0.5">' + esc(formatRp(matrix.stats.totalTerkumpulTahun)) + '</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-amber-50/70 border border-amber-100 p-3">' +
              '<p class="text-[11px] font-semibold text-amber-800">Ada Tunggakan</p>' +
              '<p class="text-lg font-extrabold text-amber-900 mt-0.5">' + matrix.stats.totalGuruTunggakan + ' Guru</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-rose-50/70 border border-rose-100 p-3">' +
              '<p class="text-[11px] font-semibold text-rose-700">Potensi Tunggakan</p>' +
              '<p class="text-lg font-extrabold text-rose-900 mt-0.5">' + esc(formatRp(matrix.stats.totalTunggakanRp)) + '</p>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="rounded-3xl bg-white border border-slate-200/80 p-3.5 shadow-sm flex flex-col sm:flex-row gap-2.5">' +
          '<input type="search" id="filter-bk-search" value="' + esc(f.search) + '" placeholder="Cari nama guru atau asal sekolah..." class="input-field flex-1 text-xs">' +
          '<div class="flex items-center gap-1 bg-slate-100 rounded-xl p-1 overflow-x-auto">' +
            [
              { key: 'ALL', label: 'Semua' },
              { key: 'TUNGGAKAN', label: 'Tunggakan' },
              { key: 'LUNAS_BULAN_INI', label: 'Lunas Bln Ini' },
              { key: 'BELUM_PERNAH', label: 'Belum Bayar' }
            ].map(function (o) {
              var active = f.status === o.key;
              return '<button type="button" class="btn-bk-status-filter shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ' +
                (active ? 'bg-blue-600 text-white shadow-sm' : 'bg-transparent text-slate-500 hover:text-slate-800') +
                '" data-status="' + o.key + '">' + o.label + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +

        '<div class="flex items-center gap-3 flex-wrap px-1 text-[11px] text-slate-600">' +
          '<span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-emerald-500 inline-block"></span>Lunas</span>' +
          '<span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-rose-100 border border-rose-300 inline-block"></span>Tunggakan</span>' +
          '<span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-white border border-slate-300 inline-block"></span>Bulan Mendatang</span>' +
          '<span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-slate-200 inline-block"></span>Pra Mulai Kas</span>' +
        '</div>' +

        (filteredRows.length === 0
          ? Layout.renderEmptyState({
              icon: 'calendar',
              title: 'Data Guru Tidak Ditemukan',
              description: matrix.rows.length === 0
                ? 'Belum ada data guru aktif. Tambahkan guru melalui modul Administrasi Sekretaris.'
                : 'Coba ubah kata kunci pencarian atau filter status iuran.'
            })
          : '<div class="space-y-2.5" id="bk-list-wrap">' + filteredRows.map(function (row) {
              return renderBukuKasGuruCard(row, matrix.tahun, Core, Layout);
            }).join('') + '</div>') +
      '</div>';

    bindBukuKasEvents(host, matrix);
  }

  function renderBukuKasGuruCard(row, tahun, Core, Layout) {
    var g = row.guru;
    var hasTunggakan = row.unpaidTunggakan.length > 0;
    var waReminderUrl = buildWhatsAppReminderUrl(row, Core);

    var monthPills = row.months.map(function (m) {
      var cls = 'bg-white border-slate-200 text-slate-500';
      if (m.status === 'LUNAS') cls = 'bg-emerald-600 border-emerald-600 text-white font-extrabold';
      else if (m.status === 'TUNGGAKAN') cls = 'bg-rose-50 border-rose-300 text-rose-700 font-bold';
      else if (m.status === 'TIDAK_WAJIB') cls = 'bg-slate-100 border-slate-200 text-slate-400';

      return (
        '<button type="button" data-bk-month-pay="' + esc(g.ID_Guru) + '" data-ym="' + esc(m.ym) + '" ' +
          'class="py-1.5 px-1 rounded-xl border text-[10px] text-center transition ' + cls + '" ' +
          'title="' + esc(formatYmLabel(m.ym, true) + ' — ' + m.status) + '">' +
          esc(m.label) +
        '</button>'
      );
    }).join('');

    return (
      '<article class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
        '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">' +
          '<div class="min-w-0">' +
            '<div class="flex items-center gap-1.5 flex-wrap">' +
              '<h3 class="text-sm font-extrabold text-slate-900 break-words">' + esc(g.Nama_Gelar) + '</h3>' +
              (hasTunggakan
                ? '<span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10px] font-extrabold">' + row.unpaidTunggakan.length + ' bln tertunggak (' + esc(formatRp(row.tunggakanRp)) + ')</span>'
                : '<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-extrabold">Tertib Kas</span>') +
            '</div>' +
            '<p class="text-[11px] text-slate-500 mt-0.5">' +
              esc(g.Asal_Sekolah || '-') + ' &bull; Mulai Kas: <strong>' + esc(formatYmLabel(row.mulaiKas, false)) + '</strong> &bull; Lunas ' + tahun + ': <strong>' + row.paidCountYear + ' bln</strong>' +
            '</p>' +
          '</div>' +

          '<div class="flex items-center gap-1.5 flex-wrap shrink-0">' +
            '<button type="button" data-bk-action="bayar" data-id="' + esc(g.ID_Guru) + '" class="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition">Bayar Kas</button>' +
            (row.paidCountYear > 0
              ? '<button type="button" data-bk-action="struk" data-id="' + esc(g.ID_Guru) + '" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">Struk (.png)</button>'
              : '') +
            (waReminderUrl && hasTunggakan
              ? '<a href="' + esc(waReminderUrl) + '" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition">' +
                  Layout.getIcon('whatsapp', 14) + '<span>Info WA</span>' +
                '</a>'
              : '') +
          '</div>' +
        '</div>' +

        '<div class="grid grid-cols-6 sm:grid-cols-12 gap-1.5 mt-3">' + monthPills + '</div>' +
      '</article>'
    );
  }

  function buildWhatsAppReminderUrl(row, Core) {
    if (!row || !row.guru || !row.guru.No_WA || typeof Core.formatWhatsAppUrl !== 'function') return '';
    var sapaan = row.guru.Jenis_Kelamin === 'P' ? 'Ibu' : 'Bapak';
    var bulanStr = row.unpaidTunggakan.map(function (ym) { return formatYmLabel(ym, false); }).join(', ');
    var pesan =
      'Assalamualaikum wr. wb. ' + sapaan + ' ' + row.guru.Nama_Gelar + '.\n' +
      'Izin menyampaikan informasi iuran kas MGMP Matematika Rayon 2 yang belum tercatat:\n' +
      '• Bulan: ' + bulanStr + '\n' +
      '• Total: ' + formatRp(row.tunggakanRp) + '\n' +
      'Pembayaran dapat dilakukan saat pertemuan MGMP atau melalui Bendahara. Terima kasih banyak atas partisipasinya.';
    return Core.formatWhatsAppUrl(row.guru.No_WA, pesan);
  }

  function bindBukuKasEvents(host, matrix) {
    var tahunSel = host.querySelector('#filter-bk-tahun');
    if (tahunSel) {
      tahunSel.addEventListener('change', function () {
        state.filters.bukukas.tahun = Number(tahunSel.value) || getWibNow().year;
        renderBukuKasView(host);
      });
    }

    var searchEl = host.querySelector('#filter-bk-search');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        var pos = searchEl.selectionStart;
        state.filters.bukukas.search = searchEl.value;
        renderBukuKasView(host);
        var restored = host.querySelector('#filter-bk-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var statusBtns = host.querySelectorAll('.btn-bk-status-filter');
    for (var sb = 0; sb < statusBtns.length; sb++) {
      statusBtns[sb].addEventListener('click', function () {
        state.filters.bukukas.status = this.getAttribute('data-status');
        renderBukuKasView(host);
      });
    }

    var kasSettingsBtn = host.querySelector('#btn-open-kas-settings');
    if (kasSettingsBtn) kasSettingsBtn.addEventListener('click', openKasSettingsModal);

    var listWrap = host.querySelector('#bk-list-wrap');
    if (listWrap) {
      listWrap.addEventListener('click', function (ev) {
        var monthBtn = ev.target.closest('[data-bk-month-pay]');
        if (monthBtn) {
          var gidM = monthBtn.getAttribute('data-bk-month-pay');
          var ym = monthBtn.getAttribute('data-ym');
          var rowM = matrix.rows.find(function (r) { return r.guru.ID_Guru === gidM; });
          if (rowM) openBayarIuranModal(rowM, matrix.tahun, ym);
          return;
        }

        var btn = ev.target.closest('[data-bk-action]');
        if (!btn) return;
        var act = btn.getAttribute('data-bk-action');
        var gid = btn.getAttribute('data-id');
        var row = matrix.rows.find(function (r) { return r.guru.ID_Guru === gid; });
        if (!row) return;

        if (act === 'bayar') {
          openBayarIuranModal(row, matrix.tahun, '');
        } else if (act === 'struk') {
          openLatestStrukForGuru(row.guru, matrix.tahun);
        }
      });
    }
  }

  /* Pengaturan Kas: nominal iuran bulanan & bulan mulai iuran global.
   * Memanggil action backend 'saveKasSettings' yang sudah ada & terdaftar di
   * router untuk scope bendahara/pengaturan, namun sebelumnya tidak pernah
   * dipanggil dari UI manapun. */
  function openKasSettingsModal() {
    var Core = getCore();
    var Layout = getLayout();
    var curNominal = getNominalIuranDefault();
    var curMulai = getGlobalMulaiKas();

    Layout.openModal({
      id: 'ben-modal-kas-settings',
      title: 'Pengaturan Iuran Kas',
      subtitle: 'Nominal & bulan mulai ini berlaku global untuk seluruh guru.',
      size: 'md',
      bodyHtml:
        '<form id="ben-form-kas-settings" class="flex flex-col gap-3">' +
          '<div>' +
            '<label class="form-label" for="kas-set-nominal">Nominal Iuran per Bulan (Rp)</label>' +
            '<input id="kas-set-nominal" type="number" min="1" step="500" class="input-field" value="' + curNominal + '" required>' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="kas-set-mulai">Bulan Mulai Iuran Global</label>' +
            '<input id="kas-set-mulai" type="month" class="input-field" value="' + esc(curMulai) + '" required>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="ben-modal-kas-settings">Batal</button>' +
        '<button type="submit" form="ben-form-kas-settings" id="btn-save-kas-settings" class="btn-primary">Simpan Pengaturan</button>',
      onMount: function () {
        var form = document.getElementById('ben-form-kas-settings');
        if (!form) return;
        form.addEventListener('submit', function (evt) {
          evt.preventDefault();
          var nomVal = Number((document.getElementById('kas-set-nominal') || {}).value);
          var mulaiVal = (document.getElementById('kas-set-mulai') || {}).value || '';
          if (!Number.isFinite(nomVal) || nomVal < 1) {
            Core.showToast('Nominal iuran wajib bilangan bulat positif.', 'warning');
            return;
          }
          if (!/^\d{4}-\d{2}$/.test(mulaiVal)) {
            Core.showToast('Pilih bulan mulai iuran yang valid.', 'warning');
            return;
          }
          var btn = document.getElementById('btn-save-kas-settings');
          Core.withSubmitLock('save-kas-settings', btn, function () {
            return Core.request('saveKasSettings', {
              nominalBulanan: Math.round(nomVal),
              globalMulaiKas: mulaiVal
            }, { scope: SCOPE, timeoutMs: 30000, noRetry: true }).then(function (res) {
              if (!res || !res.ok) {
                Core.showToast((res && res.error && res.error.message) || 'Gagal menyimpan pengaturan kas.', 'error', 4000);
                return;
              }
              state.pengaturan.nominalIuranBulanan = Math.round(nomVal);
              state.pengaturan.nominalKasBulanan = Math.round(nomVal);
              state.pengaturan.globalMulaiKas = mulaiVal;
              Layout.closeModal('ben-modal-kas-settings');
              Core.showToast('Pengaturan iuran kas berhasil disimpan.', 'success', 3000);
              renderActiveTabContent();
            });
          });
        });
      }
    });
  }

  function openBayarIuranModal(row, tahun, preselectYm) {
    var Core = getCore();
    var Layout = getLayout();
    var g = row.guru;
    var nominalPerBulan = getNominalIuranDefault();
    var activeEvent = getActiveModeKegiatan();

    // Tentukan bulan awal yang dicentang
    var prechecked = {};
    if (preselectYm) {
      var targetMonth = row.months.find(function (m) { return m.ym === preselectYm; });
      if (targetMonth && targetMonth.status !== 'LUNAS' && targetMonth.status !== 'TIDAK_WAJIB') {
        prechecked[preselectYm] = true;
      }
    } else if (row.unpaidTunggakan.length > 0) {
      prechecked[row.unpaidTunggakan[0]] = true;
    }

    var monthGridHtml = row.months.map(function (m) {
      var isDisabled = m.status === 'LUNAS' || m.status === 'TIDAK_WAJIB';
      var isChecked = !isDisabled && !!prechecked[m.ym];
      var badge = m.status === 'LUNAS'
        ? '<span class="text-[9px] font-extrabold text-emerald-700">LUNAS</span>'
        : (m.status === 'TIDAK_WAJIB'
            ? '<span class="text-[9px] text-slate-400">Pra Kas</span>'
            : (m.status === 'TUNGGAKAN' ? '<span class="text-[9px] font-bold text-rose-600">Tunggak</span>' : '<span class="text-[9px] text-slate-500">Pilih</span>'));

      return (
        '<label class="flex flex-col items-center justify-center p-2 rounded-2xl border text-center transition ' +
          (isDisabled
            ? 'bg-slate-100 border-slate-200 opacity-75 cursor-not-allowed'
            : 'bg-white border-slate-200 hover:border-blue-400 cursor-pointer') + '">' +
          '<input type="checkbox" data-iuran-ym="' + esc(m.ym) + '" data-iuran-status="' + esc(m.status) + '" class="w-4 h-4 accent-blue-600 mb-1"' +
            (isChecked ? ' checked' : '') + (isDisabled ? ' disabled' : '') + '>' +
          '<span class="text-xs font-extrabold text-slate-800">' + esc(m.label) + '</span>' +
          badge +
        '</label>'
      );
    }).join('');

    Layout.openModal({
      id: 'ben-modal-bayar-iuran',
      title: 'Bayar Iuran Kas Multi-Bulan',
      subtitle: g.Nama_Gelar + ' • Tahun ' + tahun,
      size: 'lg',
      bodyHtml:
        '<form id="ben-form-iuran" class="space-y-3.5" novalidate>' +
          '<div class="flex items-center justify-between gap-2 flex-wrap">' +
            '<span class="text-xs font-bold text-slate-700">Pilih Bulan Iuran (' + tahun + ')</span>' +
            '<div class="flex items-center gap-1.5 flex-wrap">' +
              '<button type="button" id="btn-pick-tunggakan" class="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold">Pilih Tunggakan</button>' +
              '<button type="button" id="btn-pick-3bln" class="px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold">3 Bulan</button>' +
              '<button type="button" id="btn-pick-all-unpaid" class="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold">Lunasi Sisa Tahun</button>' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-4 sm:grid-cols-6 gap-2" id="iuran-months-grid">' + monthGridHtml + '</div>' +

          '<div class="rounded-2xl bg-slate-900 text-white p-3.5 flex items-center justify-between gap-3">' +
            '<div>' +
              '<p class="text-[11px] text-blue-200">Total Pembayaran (<span id="iuran-count-lbl">0</span> bulan &times; ' + esc(formatRp(nominalPerBulan)) + ')</p>' +
              '<p id="iuran-total-lbl" class="text-xl font-extrabold mt-0.5">Rp 0</p>' +
            '</div>' +
            '<span class="px-2.5 py-1 rounded-xl bg-white/10 text-[11px] font-bold">Auto Struk .png</span>' +
          '</div>' +

          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
            '<div>' +
              '<label class="form-label" for="iuran-tanggal">Tanggal Bayar</label>' +
              '<input id="iuran-tanggal" type="date" class="input-field" required value="' + esc(getWibNow().dateStr) + '">' +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="iuran-metode">Metode Pembayaran</label>' +
              '<select id="iuran-metode" class="select-field">' +
                METODE_LIST.map(function (m) {
                  return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
            '<div>' +
              '<label class="form-label" for="iuran-kegiatan">Kegiatan Tertaut</label>' +
              '<select id="iuran-kegiatan" class="select-field">' +
                '<option value="">-- Kas Umum (Non-Kegiatan) --</option>' +
                state.kegiatan.map(function (k) {
                  var sel = activeEvent && activeEvent.ID_Kegiatan === k.ID_Kegiatan ? ' selected' : '';
                  return '<option value="' + esc(k.ID_Kegiatan) + '"' + sel + '>' + esc(k.Nama_Kegiatan) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="iuran-catatan">Catatan Tambahan (Opsional)</label>' +
              '<input id="iuran-catatan" type="text" class="input-field" maxlength="200" placeholder="Contoh: Titip rekan sejawat">' +
            '</div>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="ben-modal-bayar-iuran">Batal</button>' +
        '<button type="submit" form="ben-form-iuran" id="btn-save-iuran" class="btn-primary">Simpan &amp; Buat Struk</button>',
      onMount: function (el, mid) {
        var form = el.querySelector('#ben-form-iuran');
        var saveBtn = el.querySelector('#btn-save-iuran');
        var grid = el.querySelector('#iuran-months-grid');
        var countLbl = el.querySelector('#iuran-count-lbl');
        var totalLbl = el.querySelector('#iuran-total-lbl');

        function getSelectedYms() {
          var arr = [];
          grid.querySelectorAll('input[data-iuran-ym]:checked:not(:disabled)').forEach(function (cb) {
            arr.push(cb.getAttribute('data-iuran-ym'));
          });
          return arr.sort();
        }

        function refreshTotal() {
          var list = getSelectedYms();
          countLbl.textContent = String(list.length);
          totalLbl.textContent = formatRp(list.length * nominalPerBulan);
        }

        grid.addEventListener('change', refreshTotal);
        refreshTotal();

        var btnTunggak = el.querySelector('#btn-pick-tunggakan');
        if (btnTunggak) {
          btnTunggak.addEventListener('click', function () {
            grid.querySelectorAll('input[data-iuran-ym]:not(:disabled)').forEach(function (cb) {
              cb.checked = cb.getAttribute('data-iuran-status') === 'TUNGGAKAN';
            });
            refreshTotal();
          });
        }

        var btn3 = el.querySelector('#btn-pick-3bln');
        if (btn3) {
          btn3.addEventListener('click', function () {
            var picked = 0;
            grid.querySelectorAll('input[data-iuran-ym]:not(:disabled)').forEach(function (cb) {
              if (picked < 3) {
                cb.checked = true;
                picked++;
              } else {
                cb.checked = false;
              }
            });
            refreshTotal();
          });
        }

        var btnAll = el.querySelector('#btn-pick-all-unpaid');
        if (btnAll) {
          btnAll.addEventListener('click', function () {
            grid.querySelectorAll('input[data-iuran-ym]:not(:disabled)').forEach(function (cb) {
              cb.checked = true;
            });
            refreshTotal();
          });
        }

        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var bulanList = getSelectedYms();
          if (bulanList.length === 0) {
            toast('Pilih minimal 1 bulan iuran yang akan dibayar.', 'warning');
            return;
          }

          var tanggalBayar = el.querySelector('#iuran-tanggal').value || getWibNow().dateStr;
          var metode = el.querySelector('#iuran-metode').value;
          var idKegiatan = el.querySelector('#iuran-kegiatan').value;
          var catatan = el.querySelector('#iuran-catatan').value.trim();
          var totalNominal = bulanList.length * nominalPerBulan;
          var reqId = generateRequestId('IUR');

          Core.withSubmitLock('bayar-iuran:' + g.ID_Guru, saveBtn, function () {
            var payload = {
              requestId: reqId,
              Request_ID: reqId,
              idGuru: g.ID_Guru,
              ID_Guru: g.ID_Guru,
              namaGuru: g.Nama_Gelar,
              Nama_Guru: g.Nama_Gelar,
              bulanList: bulanList,
              nominalPerBulan: nominalPerBulan,
              totalNominal: totalNominal,
              tanggalBayar: tanggalBayar,
              Tanggal_Bayar: tanggalBayar,
              metode: metode,
              Metode_Bayar: metode,
              idKegiatan: idKegiatan,
              ID_Kegiatan: idKegiatan,
              keterangan: catatan,
              Keterangan: catatan
            };

            return Core.request('bayarIuran', payload, { scope: SCOPE, noRetry: true }).then(function (res) {
              if (handleAuthErrorIfNeeded(res)) return;
              if (!res || !res.ok) {
                toast((res && res.error && res.error.message) || 'Gagal mencatat pembayaran iuran.', 'error');
                playSound('error');
                return;
              }

              var d = res.data || {};
              var trxSaved = d.transaksi
                ? normalizeTransaksi(d.transaksi)
                : normalizeTransaksi({
                    ID_Transaksi: d.idTransaksi || ('TRX-' + Date.now()),
                    Request_ID: reqId,
                    Tanggal_WIB: tanggalBayar,
                    Jenis: 'MASUK',
                    Kategori: 'Iuran Kas Bulanan',
                    Nominal: totalNominal,
                    Keterangan: 'Iuran Kas ' + g.Nama_Gelar + ' (' + bulanList.map(function (b) { return formatYmLabel(b, false); }).join(', ') + ')' + (catatan ? ' - ' + catatan : ''),
                    Metode_Bayar: metode,
                    ID_Kegiatan: idKegiatan,
                    ID_Guru: g.ID_Guru,
                    Ref_Iuran: reqId,
                    Status_Transaksi: 'AKTIF',
                    Actor_Name: (state.session && state.session.namaGelar) || 'Bendahara'
                  });

              var trxIdx = state.transaksi.findIndex(function (x) { return x.ID_Transaksi === trxSaved.ID_Transaksi; });
              if (trxIdx >= 0) state.transaksi[trxIdx] = trxSaved;
              else state.transaksi.unshift(trxSaved);

              var iuranList = Array.isArray(d.iuranRecords) && d.iuranRecords.length > 0
                ? d.iuranRecords.map(normalizeIuran)
                : bulanList.map(function (ym, idxB) {
                    return normalizeIuran({
                      ID_Iuran: 'IUR-' + Date.now() + '-' + idxB,
                      ID_Transaksi: trxSaved.ID_Transaksi,
                      Request_ID: reqId,
                      ID_Guru: g.ID_Guru,
                      Nama_Guru: g.Nama_Gelar,
                      Bulan_Kas: ym,
                      Nominal: nominalPerBulan,
                      Tanggal_Bayar: tanggalBayar,
                      Metode_Bayar: metode,
                      ID_Kegiatan: idKegiatan,
                      Keterangan: catatan,
                      Status_Iuran: 'LUNAS',
                      Actor_Name: (state.session && state.session.namaGelar) || 'Bendahara'
                    });
                  });

              iuranList.forEach(function (rec) {
                var idxI = state.iuran.findIndex(function (x) { return x.ID_Iuran === rec.ID_Iuran; });
                if (idxI >= 0) state.iuran[idxI] = rec;
                else state.iuran.push(rec);
              });

              persistScopeCache();
              Layout.closeModal(mid);
              renderActiveTabContent();
              playSound('success');
              toast('Pembayaran iuran ' + bulanList.length + ' bulan berhasil disimpan.', 'success');

              // Langsung buka pratinjau Struk .png (unduh via tap tombol agar iOS safe)
              openStrukModal({
                idTransaksi: trxSaved.ID_Transaksi,
                tanggalBayar: tanggalBayar,
                guru: g,
                bulanList: bulanList,
                nominalPerBulan: nominalPerBulan,
                totalNominal: totalNominal,
                metode: metode,
                kegiatanNama: (getKegiatanById(idKegiatan) || {}).Nama_Kegiatan || '',
                bendaharaNama: (state.session && state.session.namaGelar) || state.pengaturan.bendaharaNama || 'Bendahara MGMP',
                catatan: catatan
              });

              syncNow({ silent: true, force: true });
            });
          });
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 8. GENERATOR STRUK PEMBAYARAN (.png) CLIENT-SIDE (CANVAS)
   * ------------------------------------------------------------------------ */
  function openStrukByTransaksi(trx) {
    var g = getGuruById(trx.ID_Guru) || {
      ID_Guru: trx.ID_Guru,
      Nama_Gelar: trx.Keterangan || 'Anggota MGMP',
      Asal_Sekolah: '-',
      Jenis_Kelamin: 'L',
      No_WA: ''
    };
    var related = state.iuran.filter(function (iu) {
      return iu.Status_Iuran !== 'VOID' && iu.ID_Transaksi === trx.ID_Transaksi;
    });
    var bulanList = related.map(function (r) { return r.Bulan_Kas; }).sort();
    var nomPerBulan = bulanList.length > 0 ? Math.round(trx.Nominal / bulanList.length) : trx.Nominal;

    openStrukModal({
      idTransaksi: trx.ID_Transaksi,
      tanggalBayar: trx.Tanggal_ISO,
      guru: g,
      bulanList: bulanList,
      nominalPerBulan: nomPerBulan,
      totalNominal: trx.Nominal,
      metode: trx.Metode_Bayar,
      kegiatanNama: (getKegiatanById(trx.ID_Kegiatan) || {}).Nama_Kegiatan || '',
      bendaharaNama: trx.Actor_Name || (state.session && state.session.namaGelar) || state.pengaturan.bendaharaNama || 'Bendahara MGMP',
      catatan: trx.Keterangan
    });
  }

  function openLatestStrukForGuru(guru, tahun) {
    var paid = state.iuran.filter(function (iu) {
      return iu.Status_Iuran !== 'VOID' && iu.ID_Guru === guru.ID_Guru && String(iu.Bulan_Kas).indexOf(String(tahun) + '-') === 0;
    }).sort(function (a, b) {
      return String(b.Tanggal_Bayar || b.Created_At || '').localeCompare(String(a.Tanggal_Bayar || a.Created_At || ''));
    });

    if (paid.length === 0) {
      toast('Belum ada catatan pembayaran lunas pada tahun ' + tahun + '.', 'info');
      return;
    }

    var latestTrxId = paid[0].ID_Transaksi;
    var group = latestTrxId
      ? paid.filter(function (x) { return x.ID_Transaksi === latestTrxId; })
      : [paid[0]];

    var bulanList = group.map(function (x) { return x.Bulan_Kas; }).sort();
    var totalNom = group.reduce(function (acc, x) { return acc + (x.Nominal || 0); }, 0);
    var first = group[0];

    openStrukModal({
      idTransaksi: latestTrxId || first.ID_Iuran,
      tanggalBayar: String(first.Tanggal_Bayar || '').slice(0, 10) || getWibNow().dateStr,
      guru: guru,
      bulanList: bulanList,
      nominalPerBulan: first.Nominal || getNominalIuranDefault(),
      totalNominal: totalNom,
      metode: first.Metode_Bayar || 'TUNAI',
      kegiatanNama: (getKegiatanById(first.ID_Kegiatan) || {}).Nama_Kegiatan || '',
      bendaharaNama: first.Actor_Name || (state.session && state.session.namaGelar) || state.pengaturan.bendaharaNama || 'Bendahara MGMP',
      catatan: first.Keterangan || ''
    });
  }

  function loadImageOptional(src) {
    return new Promise(function (resolve) {
      if (!src) { resolve(null); return; }
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    var words = String(text || '').split(/\s+/);
    var lines = [];
    var current = '';
    for (var i = 0; i < words.length; i++) {
      var test = current ? (current + ' ' + words[i]) : words[i];
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = words[i];
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function renderStrukToDataUrl(info) {
    var logoSrc = (state.publicAssets && state.publicAssets.logoSigma) || getCore().DEFAULT_ASSETS.logoSigma;
    var assets = state.protectedAssets || {};
    return Promise.all([loadImageOptional(logoSrc), loadImageOptional(assets.ttdBendahara || '')]).then(function (imgs) {
      var W = 576, P = 32, y = 40, ops = [];
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d');
      var guru = info.guru || {};
      function font(size, bold) { return (bold ? 'bold ' : '') + size + 'px "Courier New", monospace'; }
      function text(t, x, size, bold, align) {
        var yy = y;
        ops.push(function () { ctx.font = font(size, bold); ctx.textAlign = align || 'left'; ctx.fillStyle = '#111'; ctx.fillText(String(t), x, yy); });
      }
      function center(t, size, bold) { text(t, W / 2, size, bold, 'center'); y += size + 8; }
      function rule() {
        var yy = y - 8;
        ops.push(function () { ctx.strokeStyle = '#555'; ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.moveTo(P, yy); ctx.lineTo(W - P, yy); ctx.stroke(); });
        y += 22;
      }
      function row(k, v) {
        ctx.font = font(20);
        var lines = wrapCanvasText(ctx, String(v || '-'), 320);
        text(k, P, 20);
        lines.forEach(function (l) { text(l, W - P, 20, false, 'right'); y += 28; });
      }
      center('SIGMA R-2', 34, true);
      center('MGMP MATEMATIKA SMP', 20);
      center('RAYON 2 KAB. PANDEGLANG', 20);
      y += 10; rule();
      row('No', info.idTransaksi);
      row('Tanggal', formatDateDisplay(info.tanggalBayar));
      row('Nama', guru.Nama_Gelar);
      row('Sekolah', guru.Asal_Sekolah);
      row('Metode', info.metode || 'TUNAI');
      if (info.kegiatanNama) row('Kegiatan', info.kegiatanNama);
      rule();
      var items = info.bulanList && info.bulanList.length
        ? info.bulanList.map(function (ym) { return 'Iuran ' + formatYmLabel(ym, false); })
        : [info.catatan || 'Iuran Kas MGMP'];
      items.forEach(function (t) {
        ctx.font = font(20);
        wrapCanvasText(ctx, t, W - 2 * P).forEach(function (l) { text(l, P, 20); y += 28; });
      });
      rule();
      text('TOTAL', P, 28, true); text(formatRp(info.totalNominal), W - P, 28, true, 'right'); y += 36;
      center('** LUNAS **', 24, true);
      rule();
      center('KODE AKSES PORTAL', 18);
      center(/^\d{4}$/.test(guru.Kode_Unik_Portal) ? guru.Kode_Unik_Portal.split('').join(' ') : 'BELUM DIBUAT', 34, true);
      center('Rahasia, jangan dibagikan', 16);
      rule();
      center('Bendahara', 18);
      if (imgs[1]) {
        var ty = y - 12, th = 70, tw = Math.min(180, th * imgs[1].width / imgs[1].height);
        ops.push(function () { ctx.drawImage(imgs[1], (W - tw) / 2, ty, tw, th); });
      }
      y += 76;
      center(info.bendaharaNama || 'Bendahara MGMP', 19, true);
      if (state.pengaturan.bendaharaNip) center('NIP. ' + state.pengaturan.bendaharaNip, 16);
      y += 14;
      center('Terima kasih', 20);

      canvas.width = W; canvas.height = y + 24;
      ctx.fillStyle = '#FFF'; ctx.fillRect(0, 0, W, canvas.height);
      if (imgs[0]) {
        ctx.globalAlpha = 0.08;
        ctx.drawImage(imgs[0], 88, (canvas.height - 400) / 2, 400, 400);
        ctx.globalAlpha = 1;
      }
      ops.forEach(function (op) { op(); });
      return canvas.toDataURL('image/png');
    });
  }

  function openStrukModal(info) {
    var Core = getCore();
    var Layout = getLayout();
    var safeName = (info.guru && info.guru.Nama_Gelar ? info.guru.Nama_Gelar : 'Anggota')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .slice(0, 32);
    var fileName = 'Struk_Kas_' + safeName + '_' + (info.tanggalBayar || getWibNow().dateStr) + '.png';

    var waConfirmUrl = '';
    if (info.guru && info.guru.No_WA && typeof Core.formatWhatsAppUrl === 'function') {
      var sapaan = info.guru.Jenis_Kelamin === 'P' ? 'Ibu' : 'Bapak';
      var blnStr = info.bulanList && info.bulanList.length > 0
        ? info.bulanList.map(function (ym) { return formatYmLabel(ym, false); }).join(', ')
        : 'Iuran Kas';
      var msg =
        'Terima kasih ' + sapaan + ' ' + info.guru.Nama_Gelar + '.\n' +
        'Pembayaran iuran kas MGMP Matematika Rayon 2 telah diterima:\n' +
        '• Bulan: ' + blnStr + '\n' +
        '• Total: ' + formatRp(info.totalNominal) + ' (' + (info.metode || 'TUNAI') + ')\n' +
        '• No. Bukti: ' + (info.idTransaksi || '-') + '\n' +
        'Semoga berkah dan bermanfaat bagi kegiatan kita bersama.';
      waConfirmUrl = Core.formatWhatsAppUrl(info.guru.No_WA, msg);
    }

    Layout.openModal({
      id: 'ben-modal-struk',
      title: 'Struk Pembayaran Kas (.png)',
      subtitle: 'Tap Unduh PNG atau tekan lama gambar (iOS) untuk menyimpan ke galeri.',
      bodyHtml:
        '<div class="space-y-3">' +
          '<div id="struk-preview-wrap" class="rounded-2xl bg-slate-100 border border-slate-200 p-2 flex items-center justify-center min-h-[260px]">' +
            '<span class="text-xs font-semibold text-slate-500">Menyiapkan gambar struk...</span>' +
          '</div>' +
          '<div class="flex items-center gap-2 flex-wrap">' +
            '<a id="btn-download-struk-png" href="#" download="' + esc(fileName) + '" class="btn-primary flex-1 text-xs pointer-events-none opacity-50">' +
              Layout.getIcon('download', 15) + '<span>Unduh Struk (.png)</span>' +
            '</a>' +
            (waConfirmUrl
              ? '<a href="' + esc(waConfirmUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-secondary text-xs text-emerald-700">' +
                  Layout.getIcon('whatsapp', 15) + '<span>Kirim Info WA</span>' +
                '</a>'
              : '') +
          '</div>' +
        '</div>',
      footerHtml: '<button type="button" class="btn-secondary" data-modal-close="ben-modal-struk">Tutup</button>',
      onMount: function (el) {
        var wrap = el.querySelector('#struk-preview-wrap');
        var dlLink = el.querySelector('#btn-download-struk-png');

        renderStrukToDataUrl(info).then(function (dataUrl) {
          if (!wrap || !dlLink) return;
          wrap.innerHTML = '<img src="' + dataUrl + '" alt="Struk Pembayaran Kas" class="w-full max-w-[360px] rounded-xl shadow-sm border border-slate-200">';
          dlLink.href = dataUrl;
          dlLink.classList.remove('pointer-events-none', 'opacity-50');
        }).catch(function () {
          if (wrap) {
            wrap.innerHTML = '<span class="text-xs font-semibold text-rose-600">Gagal membuat gambar struk di perangkat ini.</span>';
          }
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 9. TAB 3: REKAP KEUANGAN, EKSPOR CSV & CETAK LAPORAN A4
   * ------------------------------------------------------------------------ */
  function computeRekapPeriod(dariYm, sampaiYm, filterKegiatan) {
    var dari = /^\d{4}-\d{2}$/.test(dariYm) ? dariYm : (getWibNow().year + '-01');
    var sampai = /^\d{4}-\d{2}$/.test(sampaiYm) ? sampaiYm : getWibNow().ym;
    if (sampai < dari) {
      var tmp = dari;
      dari = sampai;
      sampai = tmp;
    }

    var saldoAwal = 0;
    var masukPeriode = 0;
    var keluarPeriode = 0;
    var byKategoriMasuk = {};
    var byKategoriKeluar = {};
    var byKegiatan = {};
    var mutasi = [];

    var sortedAsc = state.transaksi
      .filter(function (t) { return t.Status_Transaksi !== 'VOID'; })
      .sort(function (a, b) {
        var da = String(a.Tanggal_ISO || '') + '|' + String(a.Created_At || a.ID_Transaksi);
        var db = String(b.Tanggal_ISO || '') + '|' + String(b.Created_At || b.ID_Transaksi);
        return da.localeCompare(db);
      });

    for (var i = 0; i < sortedAsc.length; i++) {
      var t = sortedAsc[i];
      if (filterKegiatan === 'UMUM' && t.ID_Kegiatan) continue;
      if (filterKegiatan !== 'ALL' && filterKegiatan !== 'UMUM' && t.ID_Kegiatan !== filterKegiatan) continue;

      var ym = t.Tanggal_ISO.slice(0, 7);
      if (ym < dari) {
        saldoAwal += t.Jenis === 'MASUK' ? t.Nominal : -t.Nominal;
      } else if (ym <= sampai) {
        if (t.Jenis === 'MASUK') {
          masukPeriode += t.Nominal;
          byKategoriMasuk[t.Kategori] = (byKategoriMasuk[t.Kategori] || 0) + t.Nominal;
        } else {
          keluarPeriode += t.Nominal;
          byKategoriKeluar[t.Kategori] = (byKategoriKeluar[t.Kategori] || 0) + t.Nominal;
        }

        var kgKey = t.ID_Kegiatan || 'UMUM';
        if (!byKegiatan[kgKey]) {
          var kgObj = getKegiatanById(t.ID_Kegiatan);
          byKegiatan[kgKey] = {
            nama: kgObj ? kgObj.Nama_Kegiatan : 'Kas Umum (Non-Kegiatan)',
            masuk: 0,
            keluar: 0
          };
        }
        if (t.Jenis === 'MASUK') byKegiatan[kgKey].masuk += t.Nominal;
        else byKegiatan[kgKey].keluar += t.Nominal;

        mutasi.push(t);
      }
    }

    var running = saldoAwal;
    var mutasiWithSaldo = mutasi.map(function (t) {
      running += t.Jenis === 'MASUK' ? t.Nominal : -t.Nominal;
      return Object.assign({}, t, { saldoBerjalan: running });
    });

    return {
      dari: dari,
      sampai: sampai,
      saldoAwal: saldoAwal,
      masukPeriode: masukPeriode,
      keluarPeriode: keluarPeriode,
      saldoAkhir: saldoAwal + masukPeriode - keluarPeriode,
      byKategoriMasuk: byKategoriMasuk,
      byKategoriKeluar: byKategoriKeluar,
      byKegiatan: byKegiatan,
      mutasi: mutasiWithSaldo
    };
  }

  function renderCategoryBars(mapObj, total, colorClass) {
    var keys = Object.keys(mapObj).sort(function (a, b) { return mapObj[b] - mapObj[a]; });
    if (keys.length === 0) {
      return '<p class="text-xs text-slate-400 italic py-2">Belum ada transaksi pada periode ini.</p>';
    }
    return '<div class="space-y-2.5">' + keys.map(function (k) {
      var val = mapObj[k];
      var pct = total > 0 ? Math.min(100, Math.round((val / total) * 100)) : 0;
      return (
        '<div>' +
          '<div class="flex items-center justify-between gap-2 text-xs mb-1">' +
            '<span class="font-bold text-slate-700 truncate">' + esc(k) + '</span>' +
            '<span class="font-extrabold text-slate-900 shrink-0">' + esc(formatRp(val)) + ' <span class="text-[10px] text-slate-500">(' + pct + '%)</span></span>' +
          '</div>' +
          '<div class="h-2 rounded-full bg-slate-100 overflow-hidden">' +
            '<div class="h-full rounded-full ' + colorClass + '" style="width:' + pct + '%;"></div>' +
          '</div>' +
        '</div>'
      );
    }).join('') + '</div>';
  }

  function renderRekapView(host) {
    var Layout = getLayout();
    var f = state.filters.rekap;
    var rekap = computeRekapPeriod(f.dariBulan, f.sampaiBulan, f.kegiatan);
    var kgList = Object.keys(rekap.byKegiatan).map(function (k) { return rekap.byKegiatan[k]; });

    host.innerHTML =
      '<div class="space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
            '<div>' +
              '<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold mb-1.5">' +
                '<span>Laporan Pertanggungjawaban Keuangan</span>' +
              '</div>' +
              '<h2 class="text-lg sm:text-xl font-extrabold text-slate-900">Rekap &amp; Cetak Keuangan</h2>' +
              '<p class="text-xs text-slate-500 mt-0.5">Periode ' + esc(formatYmLabel(rekap.dari, true)) + ' s.d. ' + esc(formatYmLabel(rekap.sampai, true)) + '.</p>' +
            '</div>' +
            '<div class="flex items-center gap-2 flex-wrap">' +
              '<button type="button" id="btn-rekap-csv" class="btn-secondary text-xs">' +
                Layout.getIcon('download', 15) + '<span>Ekspor CSV</span>' +
              '</button>' +
              '<button type="button" id="btn-rekap-print" class="btn-primary text-xs">' +
                Layout.getIcon('print', 15) + '<span>Cetak A4</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-4">' +
            '<div>' +
              '<label class="form-label" for="rekap-dari">Dari Bulan</label>' +
              '<input id="rekap-dari" type="month" class="input-field text-xs" value="' + esc(rekap.dari) + '">' +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="rekap-sampai">Sampai Bulan</label>' +
              '<input id="rekap-sampai" type="month" class="input-field text-xs" value="' + esc(rekap.sampai) + '">' +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="rekap-kegiatan">Filter Kegiatan</label>' +
              '<select id="rekap-kegiatan" class="select-field text-xs">' +
                '<option value="ALL"' + (f.kegiatan === 'ALL' ? ' selected' : '') + '>Semua Kegiatan &amp; Umum</option>' +
                '<option value="UMUM"' + (f.kegiatan === 'UMUM' ? ' selected' : '') + '>Kas Umum Saja</option>' +
                state.kegiatan.map(function (k) {
                  return '<option value="' + esc(k.ID_Kegiatan) + '"' + (f.kegiatan === k.ID_Kegiatan ? ' selected' : '') + '>' + esc(k.Nama_Kegiatan) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="grid grid-cols-2 lg:grid-cols-4 gap-2.5">' +
          '<div class="rounded-2xl bg-white border border-slate-200/80 p-3.5 shadow-sm">' +
            '<p class="text-[11px] font-semibold text-slate-500">Saldo Awal Periode</p>' +
            '<p class="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">' + esc(formatRp(rekap.saldoAwal)) + '</p>' +
          '</div>' +
          '<div class="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-3.5 shadow-sm">' +
            '<p class="text-[11px] font-semibold text-emerald-700">Pemasukan Periode</p>' +
            '<p class="text-base sm:text-lg font-extrabold text-emerald-900 mt-0.5">+' + esc(formatRp(rekap.masukPeriode)) + '</p>' +
          '</div>' +
          '<div class="rounded-2xl bg-rose-50/80 border border-rose-100 p-3.5 shadow-sm">' +
            '<p class="text-[11px] font-semibold text-rose-700">Pengeluaran Periode</p>' +
            '<p class="text-base sm:text-lg font-extrabold text-rose-900 mt-0.5">-' + esc(formatRp(rekap.keluarPeriode)) + '</p>' +
          '</div>' +
          '<div class="rounded-2xl bg-slate-900 text-white p-3.5 shadow-sm">' +
            '<p class="text-[11px] font-semibold text-blue-200">Saldo Akhir Periode</p>' +
            '<p class="text-base sm:text-lg font-extrabold mt-0.5">' + esc(formatRp(rekap.saldoAkhir)) + '</p>' +
          '</div>' +
        '</div>' +

        '<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">' +
          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
            '<h3 class="text-sm font-extrabold text-slate-900 mb-3">Rincian Pemasukan per Kategori</h3>' +
            renderCategoryBars(rekap.byKategoriMasuk, rekap.masukPeriode, 'bg-emerald-500') +
          '</div>' +
          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
            '<h3 class="text-sm font-extrabold text-slate-900 mb-3">Rincian Pengeluaran per Kategori</h3>' +
            renderCategoryBars(rekap.byKategoriKeluar, rekap.keluarPeriode, 'bg-rose-500') +
          '</div>' +
        '</div>' +

        (kgList.length > 0
          ? '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
              '<h3 class="text-sm font-extrabold text-slate-900 mb-3">Ringkasan Arus Kas per Kegiatan</h3>' +
              '<div class="overflow-x-auto">' +
                '<table class="w-full text-xs text-left border-collapse">' +
                  '<thead><tr class="border-b border-slate-200 text-slate-500">' +
                    '<th class="py-2 pr-3 font-bold">Kegiatan / Pos</th>' +
                    '<th class="py-2 px-3 font-bold text-right">Masuk</th>' +
                    '<th class="py-2 px-3 font-bold text-right">Keluar</th>' +
                    '<th class="py-2 pl-3 font-bold text-right">Selisih</th>' +
                  '</tr></thead>' +
                  '<tbody class="divide-y divide-slate-100">' +
                    kgList.map(function (row) {
                      var net = row.masuk - row.keluar;
                      return (
                        '<tr>' +
                          '<td class="py-2.5 pr-3 font-bold text-slate-800">' + esc(row.nama) + '</td>' +
                          '<td class="py-2.5 px-3 text-right font-semibold text-emerald-700">' + esc(formatRp(row.masuk)) + '</td>' +
                          '<td class="py-2.5 px-3 text-right font-semibold text-rose-700">' + esc(formatRp(row.keluar)) + '</td>' +
                          '<td class="py-2.5 pl-3 text-right font-extrabold ' + (net >= 0 ? 'text-slate-900' : 'text-rose-700') + '">' + esc(formatRp(net)) + '</td>' +
                        '</tr>'
                      );
                    }).join('') +
                  '</tbody>' +
                '</table>' +
              '</div>' +
            '</div>'
          : '') +

        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
          '<div class="flex items-center justify-between gap-2 mb-3">' +
            '<h3 class="text-sm font-extrabold text-slate-900">Buku Mutasi Kas (' + rekap.mutasi.length + ' baris)</h3>' +
          '</div>' +
          (rekap.mutasi.length === 0
            ? '<p class="text-xs text-slate-400 italic py-4 text-center">Tidak ada mutasi kas pada rentang periode yang dipilih.</p>'
            : '<div class="overflow-x-auto">' +
                '<table class="w-full text-xs text-left border-collapse">' +
                  '<thead><tr class="border-b border-slate-200 text-slate-500">' +
                    '<th class="py-2 pr-2 font-bold">Tanggal</th>' +
                    '<th class="py-2 px-2 font-bold">Uraian &amp; Kategori</th>' +
                    '<th class="py-2 px-2 font-bold text-right">Masuk</th>' +
                    '<th class="py-2 px-2 font-bold text-right">Keluar</th>' +
                    '<th class="py-2 pl-2 font-bold text-right">Saldo</th>' +
                  '</tr></thead>' +
                  '<tbody class="divide-y divide-slate-100">' +
                    rekap.mutasi.map(function (m) {
                      return (
                        '<tr>' +
                          '<td class="py-2 pr-2 whitespace-nowrap text-slate-600">' + esc(formatDateDisplay(m.Tanggal_ISO)) + '</td>' +
                          '<td class="py-2 px-2"><div class="font-bold text-slate-800">' + esc(m.Keterangan || m.Kategori) + '</div><div class="text-[10px] text-slate-500">' + esc(m.Kategori + ' • ' + m.Metode_Bayar) + '</div></td>' +
                          '<td class="py-2 px-2 text-right whitespace-nowrap font-semibold text-emerald-700">' + (m.Jenis === 'MASUK' ? esc(formatRp(m.Nominal)) : '-') + '</td>' +
                          '<td class="py-2 px-2 text-right whitespace-nowrap font-semibold text-rose-700">' + (m.Jenis === 'KELUAR' ? esc(formatRp(m.Nominal)) : '-') + '</td>' +
                          '<td class="py-2 pl-2 text-right whitespace-nowrap font-extrabold text-slate-900">' + esc(formatRp(m.saldoBerjalan)) + '</td>' +
                        '</tr>'
                      );
                    }).join('') +
                  '</tbody>' +
                '</table>' +
              '</div>') +
        '</div>' +
      '</div>';

    var dariEl = host.querySelector('#rekap-dari');
    var sampaiEl = host.querySelector('#rekap-sampai');
    var kegEl = host.querySelector('#rekap-kegiatan');
    var btnCsv = host.querySelector('#btn-rekap-csv');
    var btnPrint = host.querySelector('#btn-rekap-print');

    if (dariEl) dariEl.addEventListener('change', function () { state.filters.rekap.dariBulan = dariEl.value; renderRekapView(host); });
    if (sampaiEl) sampaiEl.addEventListener('change', function () { state.filters.rekap.sampaiBulan = sampaiEl.value; renderRekapView(host); });
    if (kegEl) kegEl.addEventListener('change', function () { state.filters.rekap.kegiatan = kegEl.value; renderRekapView(host); });
    if (btnCsv) btnCsv.addEventListener('click', function () { exportRekapCsv(rekap); });
    if (btnPrint) btnPrint.addEventListener('click', function () { printLaporanKeuanganA4(rekap); });
  }

  function exportRekapCsv(rekap) {
    function csvCell(v) {
      var s = String(v == null ? '' : v).replace(/"/g, '""');
      return '"' + s + '"';
    }
    var lines = [
      ['Tanggal', 'ID Transaksi', 'Jenis', 'Kategori', 'Uraian', 'Metode', 'Pemasukan', 'Pengeluaran', 'Saldo Berjalan'].map(csvCell).join(',')
    ];
    lines.push([
      rekap.dari + '-01', '', 'SALDO AWAL', '', 'Saldo Awal Periode', '', '', '', rekap.saldoAwal
    ].map(csvCell).join(','));

    rekap.mutasi.forEach(function (m) {
      lines.push([
        m.Tanggal_ISO,
        m.ID_Transaksi,
        m.Jenis,
        m.Kategori,
        m.Keterangan,
        m.Metode_Bayar,
        m.Jenis === 'MASUK' ? m.Nominal : 0,
        m.Jenis === 'KELUAR' ? m.Nominal : 0,
        m.saldoBerjalan
      ].map(csvCell).join(','));
    });

    // UTF-8 BOM agar Excel langsung membaca karakter & kolom dengan rapi
    var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'Laporan_Kas_SIGMA_R2_' + rekap.dari + '_sd_' + rekap.sampai + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('Berkas CSV laporan keuangan diunduh.', 'success');
  }

  function printLaporanKeuanganA4(rekap) {
    var printArea = document.getElementById('print-area');
    if (!printArea) {
      toast('Area cetak (#print-area) tidak ditemukan pada halaman.', 'error');
      return;
    }

    var p = state.pengaturan || {};
    var logoSrc = (state.publicAssets && state.publicAssets.logoSigma) || '';
    var ttdKetuaSrc = (state.protectedAssets && (state.protectedAssets.ttdKetua || state.protectedAssets.ttd_ketua)) || '';
    var ttdBenSrc = (state.protectedAssets && (state.protectedAssets.ttdBendahara || state.protectedAssets.ttd_bendahara)) || '';

    var rowsHtml = rekap.mutasi.map(function (m, idx) {
      return (
        '<tr>' +
          '<td style="border:1px solid #334155;padding:5px 6px;text-align:center;">' + (idx + 1) + '</td>' +
          '<td style="border:1px solid #334155;padding:5px 6px;white-space:nowrap;">' + esc(formatDateDisplay(m.Tanggal_ISO)) + '</td>' +
          '<td style="border:1px solid #334155;padding:5px 6px;">' + esc(m.Keterangan || m.Kategori) + '<br><span style="font-size:10px;color:#475569;">' + esc(m.Kategori) + '</span></td>' +
          '<td style="border:1px solid #334155;padding:5px 6px;text-align:right;white-space:nowrap;">' + (m.Jenis === 'MASUK' ? esc(formatRp(m.Nominal)) : '-') + '</td>' +
          '<td style="border:1px solid #334155;padding:5px 6px;text-align:right;white-space:nowrap;">' + (m.Jenis === 'KELUAR' ? esc(formatRp(m.Nominal)) : '-') + '</td>' +
          '<td style="border:1px solid #334155;padding:5px 6px;text-align:right;white-space:nowrap;font-weight:700;">' + esc(formatRp(m.saldoBerjalan)) + '</td>' +
        '</tr>'
      );
    }).join('');

    printArea.innerHTML =
      '<div style="font-family:\'Plus Jakarta Sans\',Arial,sans-serif;color:#0F172A;padding:12px;">' +
        global.AppExportDoc.buildKopHtml(p, Object.assign({}, state.publicAssets || {}, state.protectedAssets || {})) +

        '<div style="text-align:center;margin-bottom:14px;">' +
          '<div style="font-size:14px;font-weight:800;text-transform:uppercase;">LAPORAN REKAPITULASI KEUANGAN KAS</div>' +
          '<div style="font-size:11px;color:#334155;margin-top:2px;">Periode: ' + esc(formatYmLabel(rekap.dari, true)) + ' s.d. ' + esc(formatYmLabel(rekap.sampai, true)) + '</div>' +
        '</div>' +

        '<table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:14px;">' +
          '<tr>' +
            '<td style="border:1px solid #334155;padding:6px;background:#F8FAFC;"><strong>Saldo Awal:</strong> ' + esc(formatRp(rekap.saldoAwal)) + '</td>' +
            '<td style="border:1px solid #334155;padding:6px;background:#F0FDF4;"><strong>Total Masuk:</strong> ' + esc(formatRp(rekap.masukPeriode)) + '</td>' +
            '<td style="border:1px solid #334155;padding:6px;background:#FFF1F2;"><strong>Total Keluar:</strong> ' + esc(formatRp(rekap.keluarPeriode)) + '</td>' +
            '<td style="border:1px solid #334155;padding:6px;background:#EFF6FF;"><strong>Saldo Akhir:</strong> ' + esc(formatRp(rekap.saldoAkhir)) + '</td>' +
          '</tr>' +
        '</table>' +

        '<table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:22px;">' +
          '<thead>' +
            '<tr style="background:#E2E8F0;">' +
              '<th style="border:1px solid #334155;padding:6px;width:32px;">No</th>' +
              '<th style="border:1px solid #334155;padding:6px;width:90px;">Tanggal</th>' +
              '<th style="border:1px solid #334155;padding:6px;text-align:left;">Uraian Transaksi</th>' +
              '<th style="border:1px solid #334155;padding:6px;text-align:right;width:105px;">Masuk</th>' +
              '<th style="border:1px solid #334155;padding:6px;text-align:right;width:105px;">Keluar</th>' +
              '<th style="border:1px solid #334155;padding:6px;text-align:right;width:110px;">Saldo</th>' +
            '</tr>' +
          '</thead>' +
          '<tbody>' +
            '<tr>' +
              '<td colspan="5" style="border:1px solid #334155;padding:5px 6px;font-weight:700;background:#F8FAFC;">Saldo Awal Periode (' + esc(formatYmLabel(rekap.dari, false)) + ')</td>' +
              '<td style="border:1px solid #334155;padding:5px 6px;text-align:right;font-weight:700;background:#F8FAFC;">' + esc(formatRp(rekap.saldoAwal)) + '</td>' +
            '</tr>' +
            (rowsHtml || '<tr><td colspan="6" style="border:1px solid #334155;padding:10px;text-align:center;color:#64748B;">Tidak ada mutasi transaksi pada periode ini.</td></tr>') +
          '</tbody>' +
        '</table>' +

        '<div style="display:flex;justify-content:space-between;margin-top:24px;page-break-inside:avoid;font-size:11px;">' +
          '<div style="width:44%;text-align:center;">' +
            '<div>Mengetahui,</div>' +
            '<div style="font-weight:700;">Ketua MGMP Matematika Rayon 2</div>' +
            '<div style="height:64px;display:flex;align-items:center;justify-content:center;">' +
              (ttdKetuaSrc ? '<img src="' + ttdKetuaSrc + '" alt="TTD Ketua" style="max-height:60px;max-width:150px;object-fit:contain;">' : '') +
            '</div>' +
            '<div style="font-weight:700;text-decoration:underline;">' + esc(p.ketuaNama || '.................................') + '</div>' +
            (p.ketuaNip ? '<div>NIP. ' + esc(p.ketuaNip) + '</div>' : '') +
          '</div>' +
          '<div style="width:44%;text-align:center;">' +
            '<div>' + esc(p.kota_ttd || 'Rayon 2') + ', ' + esc(formatDateDisplay(getWibNow().dateStr)) + '</div>' +
            '<div style="font-weight:700;">Bendahara</div>' +
            '<div style="height:64px;display:flex;align-items:center;justify-content:center;">' +
              (ttdBenSrc ? '<img src="' + ttdBenSrc + '" alt="TTD Bendahara" style="max-height:60px;max-width:150px;object-fit:contain;">' : '') +
            '</div>' +
            '<div style="font-weight:700;text-decoration:underline;">' + esc(p.bendaharaNama || (state.session && state.session.namaGelar) || '.................................') + '</div>' +
            (p.bendaharaNip ? '<div>NIP. ' + esc(p.bendaharaNip) + '</div>' : '') +
          '</div>' +
        '</div>' +
      '</div>';

    // Sinkron di dalam user gesture agar iOS Safari / Chrome langsung membuka dialog cetak
    global.print();
  }

  /* ------------------------------------------------------------------------
   * 10. TAB 4: MANAJEMEN KODE 4 DIGIT TRANSPARANSI KAS PORTAL
   * ------------------------------------------------------------------------ */
  function renderKodePortalView(host) {
    var Core = getCore();
    var list = state.guru.filter(function (g) { return g.Status_Aktif === 'AKTIF'; });
    var rows = list.map(function (g) {
      var has = /^\d{4}$/.test(g.Kode_Unik_Portal);
      return '<div class="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">' +
        '<div class="min-w-0"><div class="text-sm font-bold text-slate-900 truncate">' + esc(g.Nama_Gelar) + '</div>' +
        '<div class="text-xs text-slate-500">Kode: <strong class="tracking-widest">' + (has ? esc(g.Kode_Unik_Portal) : 'belum ada') + '</strong></div></div>' +
        '<button type="button" class="' + (has ? 'btn-secondary' : 'btn-primary') + '" data-kode-guru="' + esc(g.ID_Guru) + '">' +
        (has ? 'Ganti Kode' : 'Buat Kode') + '</button></div>';
    }).join('');
    host.innerHTML = '<div class="flex flex-col gap-3">' +
      '<h2 class="text-base font-extrabold text-slate-900">Kode Portal 4 Digit per Guru</h2>' +
      '<p class="text-xs text-slate-500">Sampaikan kode hanya kepada guru yang bersangkutan.</p>' +
      (rows || '<p class="text-sm text-slate-500">Belum ada data guru aktif.</p>') + '</div>';
    host.querySelectorAll('[data-kode-guru]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var g = getGuruById(btn.getAttribute('data-kode-guru'));
        if (!g) return;
        var has = /^\d{4}$/.test(g.Kode_Unik_Portal);
        if (has && !window.confirm('Ganti kode ' + g.Nama_Gelar + '? Sesi Portal lamanya akan berakhir.')) return;
        Core.withSubmitLock('kode:' + g.ID_Guru, btn, function () {
          return Core.request(has ? 'resetPortalCode' : 'generatePortalCode', { idGuru: g.ID_Guru }, { scope: SCOPE, noRetry: true }).then(function (res) {
            if (handleAuthErrorIfNeeded(res)) return;
            if (!res || !res.ok) {
              toast((res && res.error && res.error.message) || 'Gagal membuat kode Portal.', 'error');
              return;
            }
            g.Kode_Unik_Portal = String(res.data.kodeUnikPortal || '');
            persistScopeCache();
            renderKodePortalView(host);
            toast('Kode Portal ' + g.Nama_Gelar + ': ' + g.Kode_Unik_Portal, 'success');
          });
        });
      });
    });
  }

  function fallbackCopyText(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      toast('Pesan kode akses berhasil disalin.', 'success');
    } catch (_) {
      toast('Gagal menyalin otomatis. Silakan catat kode secara manual.', 'warning');
    }
  }

  /* ------------------------------------------------------------------------
   * 11. BOOTSTRAP HALAMAN (DOMContentLoaded) & CLEANUP
   * ------------------------------------------------------------------------ */
  function readInitialTabFromUrl() {
    try {
      var params = new URLSearchParams(global.location.search);
      var t = String(params.get('tab') || '').toLowerCase();
      if (ALLOWED_TABS.indexOf(t) !== -1) return t;
    } catch (_) {}
    return 'transaksi';
  }

  function cleanupPrintArea() {
    var printArea = document.getElementById('print-area');
    if (printArea) printArea.innerHTML = '';
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;

    var Core = getCore();
    var Layout = getLayout();

    state.activeTab = readInitialTabFromUrl();

    if (typeof Layout.initShell === 'function') {
      Layout.initShell({
        pageId: 'bendahara',
        scope: SCOPE,
        showSplash: false,
        headerAction: {
          icon: 'home',
          title: 'Beranda',
          href: './index.html'
        },
        navItems: [],
        onManualSync: function () {
          if (state.session) syncNow({ force: true });
          else loadPublicAndRenderLogin();
        }
      });
    }

    // Monitor Wall-Clock Idle Lock 5 menit
    if (typeof Core.onIdleLock === 'function') {
      Core.onIdleLock(function (info) {
        if (!info || info.scope !== SCOPE) return;
        cleanupPrintArea();
        if (typeof Layout.closeAllModals === 'function') Layout.closeAllModals();
        state.session = null;
        state.idleLocked = true;
        state.protectedAssets = {};
        renderShellForLoggedOut();
        loadPublicAndRenderLogin();
        toast('Sesi terkunci otomatis setelah 5 menit tidak aktif.', 'warning');
      });
    }

    if (typeof Core.isSessionIdleLocked === 'function' && Core.isSessionIdleLocked(SCOPE)) {
      state.idleLocked = true;
    }
    if (typeof Core.startIdleMonitor === 'function') {
      Core.startIdleMonitor(SCOPE);
    }

    global.addEventListener('afterprint', cleanupPrintArea);
    global.addEventListener('pagehide', cleanupPrintArea);

    state.session = typeof Core.getSession === 'function' ? Core.getSession(SCOPE) : null;

    if (state.session && state.session.token) {
      enterWorkspace({ skipInitialFetch: false });
    } else {
      renderShellForLoggedOut();
      loadPublicAndRenderLogin();
    }
  }

  document.addEventListener('DOMContentLoaded', init);

  global.BendaharaApp = {
    init: init,
    switchTab: switchTab,
    syncNow: syncNow,
    logout: logout,
    getState: function () { return state; },
    openTransaksiModal: openTransaksiModal
  };
})(window);
