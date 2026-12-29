/* ==========================================================================
 * SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2
 * Router & Modul Administrasi Sekretaris (window.SekretarisAdmin)
 * File: js/pages/sekretaris-admin.js
 *
 * Tanggung Jawab:
 * 1. Bootstrap sesi scope 'sekretaris' (loginPengurus includeBootstrap:true,
 *    getScopeBootstrap, syncDelta, Wall-Clock Idle Lock 5 menit, Logout aman).
 * 2. Navigasi responsif: Desktop 6 menu & Mobile 5 slot (Bottom Sheet Lainnya).
 * 3. Integrasi penuh window.SekretarisSurat (Tab Surat & Notulensi).
 * 4. CRUD & Moderasi: Pesan/Saran (savePesan, moderatePesan), Data Guru
 *    (saveGuru RBAC Patch-Only & Anti-Self-Lockout), Arsip Dokumen
 *    (saveDokumen guard <= 3 MB pra-FileReader, deleteDokumen non-Ref_ID).
 * ========================================================================== */

(function (global) {
  'use strict';

  var SCOPE = 'sekretaris';
  var MAX_DOC_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB ketat pra-FileReader
  var ALLOWED_TABS = ['surat', 'notulensi', 'pesan', 'guru', 'dokumen'];
  var JABATAN_LIST = ['Anggota', 'Pengurus', 'Sekretaris', 'Bendahara', 'Wakil Ketua', 'Ketua'];
  var MODULE_OPTIONS = [
    { key: 'sekretaris', label: 'Administrasi Sekretaris' },
    { key: 'bendahara', label: 'Dompet Bendahara' },
    { key: 'pustaka', label: 'Ruang Pustaka' },
    { key: 'kehadiran', label: 'Jejak Kehadiran' },
    { key: 'pengaturan', label: 'Pengaturan (Ketua)' }
  ];
  var DOKUMEN_KATEGORI_LIST = ['Arsip Kesekretariatan', 'Perangkat Ajar', 'Bank Soal'];

  var state = {
    initialized: false,
    session: null,
    systemActivated: true,
    idleLocked: false,
    loading: false,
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
    surat: [],
    notulensi: [],
    pesan: [],
    dokumen: [],
    activeTab: 'surat',
    filters: {
      pesan: { search: '', tipe: 'ALL', status: 'ALL' },
      guru: { search: '', status: 'AKTIF', jabatan: 'ALL' },
      dokumen: { search: '', kategori: 'ALL', portal: 'ALL', sumber: 'ALL' }
    }
  };

  var _suratCtx = null;

  /* ------------------------------------------------------------------------
   * 1. ADAPTER AMAN KE Core, Layout & SekretarisSurat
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
    if (typeof Core.showToast === 'function') {
      Core.showToast(msg, type || 'info');
    }
  }

  function playSound(kind) {
    var Core = getCore();
    if (typeof Core.playSound === 'function') {
      Core.playSound(kind);
    }
  }

  function isKetuaActor() {
    return !!(state.session && String(state.session.jabatan || '').trim() === 'Ketua');
  }

  function countActiveKetua() {
    var count = 0;
    for (var i = 0; i < state.guru.length; i++) {
      var g = state.guru[i];
      if (g.Jabatan === 'Ketua' && g.Status_Aktif === 'AKTIF') count++;
    }
    return count;
  }

  function countNewSaran() {
    var count = 0;
    for (var i = 0; i < state.pesan.length; i++) {
      var p = state.pesan[i];
      if (p.Tipe === 'SARAN' && p.Status_Moderasi === 'BARU') count++;
    }
    return count;
  }

  function formatBytes(bytes) {
    var n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return '-';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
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

  /* ------------------------------------------------------------------------
   * 2. NORMALISASI DATA KANONIS 12 TAB <-> ALIAS MODUL SEKRETARIS-SURAT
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

    var Core = getCore();
    var nowParts = typeof Core.getWibNowParts === 'function' ? Core.getWibNowParts() : { year: new Date().getFullYear() };
    var currentYear = nowParts.year;
    var seqKey = 'lastSeq_' + currentYear;
    var templateStr = String(map.nomorSuratTemplate || '{NO3}/MGMP-MTK.R2/{BLN_ROM}/{THN}');
    var derivedPrefix = 'MGMP-MTK.R2';
    var tplMatch = templateStr.match(/\{NO3?\}[\s/]+([^/{}\s]+)/);
    if (tplMatch && tplMatch[1]) {
      derivedPrefix = tplMatch[1];
    }

    // Sertakan alias snake_case agar window.SekretarisSurat langsung membaca Kop/TTD/Counter
    map.nama_organisasi = map.nama_organisasi || map.kopBaris2 || map.kopBaris1 || 'MUSYAWARAH GURU MATA PELAJARAN (MGMP) MATEMATIKA';
    map.wilayah = map.wilayah || map.kopBaris3 || 'RAYON 2';
    map.sub_judul_kop = map.sub_judul_kop || map.kopBaris3 || 'RAYON 2';
    map.alamat_sekretariat = map.alamat_sekretariat || map.kopBaris4 || '';
    map.ketua_nama = map.ketua_nama || map.ketuaNama || '';
    map.ketua_nip = map.ketua_nip || map.ketuaNip || '';
    map.sekretaris_nama = map.sekretaris_nama || map.sekretarisNama || '';
    map.sekretaris_nip = map.sekretaris_nip || map.sekretarisNip || '';
    map.nomor_surat_prefix = map.nomor_surat_prefix || derivedPrefix;
    map.prefix_nomor_surat = map.prefix_nomor_surat || derivedPrefix;
    map.nomor_surat_tahun = map.nomor_surat_tahun || currentYear;
    map.nomor_surat_counter = Number(map[seqKey] || map.nomor_surat_counter || 0);
    map.counter_surat_keluar = map.nomor_surat_counter;
    map.kota_ttd = map.kota_ttd || 'Pandeglang';

    return map;
  }

  function normalizeKegiatan(raw) {
    var r = raw || {};
    var id = String(r.ID_Kegiatan || r.idKegiatan || r.id_kegiatan || r.id || '');
    var nama = String(r.Nama_Kegiatan || r.namaKegiatan || r.nama_kegiatan || r.judul || '');
    var mulai = String(r.Mulai_WIB || r.mulaiWib || r.tanggal || '');
    var tempat = String(r.Tempat || r.tempat || r.lokasi || '');
    var status = String(r.Status_Kegiatan || r.statusKegiatan || r.status || 'AKTIF').toUpperCase();
    return Object.assign({}, r, {
      ID_Kegiatan: id,
      Nama_Kegiatan: nama,
      Mulai_WIB: mulai,
      Selesai_WIB: String(r.Selesai_WIB || r.selesaiWib || ''),
      Tempat: tempat,
      Status_Kegiatan: status,
      Is_Current: toBool(r.Is_Current !== undefined ? r.Is_Current : r.isCurrent),
      id_kegiatan: id,
      nama_kegiatan: nama,
      tanggal: mulai.slice(0, 10),
      tempat: tempat
    });
  }

  function normalizeSurat(raw) {
    var r = raw || {};
    var Core = getCore();
    var id = String(r.ID_Surat || r.idSurat || r.id_surat || r.id || '');
    var jenis = String(r.Jenis_Surat || r.jenisSurat || r.jenis || 'KELUAR').toUpperCase() === 'MASUK' ? 'MASUK' : 'KELUAR';
    var nomor = String(r.Nomor_Surat || r.nomorSurat || r.nomor_surat || '');
    var tanggal = String(r.Tanggal_Surat || r.tanggalSurat || r.tanggal_surat || '').slice(0, 10);
    var perihal = String(r.Perihal || r.perihal || '');
    var tujuan = String(r.Tujuan_Pengirim || r.tujuanPengirim || r.tujuan_pengirim || '');
    var isi = String(r.Isi_Ringkas_HTML || r.isiRingkasHtml || r.isi_ringkas || '');
    var fileId = String(r.File_ID_Drive || r.fileIdDrive || '');
    var lampiranUrl = String(r.lampiran_url || (fileId && typeof Core.getDrivePreviewUrl === 'function' ? Core.getDrivePreviewUrl(fileId) : ''));
    var statusRaw = String(r.Status_Surat || r.statusSurat || r.status || (jenis === 'KELUAR' ? 'AKTIF' : 'DITERIMA')).toUpperCase();
    var statusUi = statusRaw === 'VOID' ? 'BATAL' : (statusRaw === 'AKTIF' ? (jenis === 'KELUAR' ? 'TERKIRIM' : 'DITERIMA') : statusRaw);

    return Object.assign({}, r, {
      ID_Surat: id,
      Jenis_Surat: jenis,
      Nomor_Surat: nomor,
      Tahun: String(r.Tahun || r.tahun || tanggal.slice(0, 4)),
      Perihal: perihal,
      Tanggal_Surat: tanggal,
      Tujuan_Pengirim: tujuan,
      Isi_Ringkas_HTML: isi,
      File_ID_Drive: fileId,
      Tampil_Portal: toBool(r.Tampil_Portal !== undefined ? r.Tampil_Portal : r.tampilPortal),
      Status_Surat: statusRaw,
      Actor_ID: String(r.Actor_ID || r.actorId || ''),
      Created_At: String(r.Created_At || r.createdAt || ''),
      Updated_At: String(r.Updated_At || r.updatedAt || r.updated_at || ''),
      // Alias untuk window.SekretarisSurat
      id_surat: id,
      jenis: jenis,
      nomor_surat: nomor,
      tanggal_surat: tanggal,
      sifat: String(r.sifat || 'Biasa'),
      perihal: perihal,
      tujuan_pengirim: tujuan,
      lampiran_ket: String(r.lampiran_ket || '-'),
      isi_ringkas: isi,
      tembusan: String(r.tembusan || ''),
      id_kegiatan: String(r.id_kegiatan || r.ID_Kegiatan || ''),
      lampiran_url: lampiranUrl,
      status: statusUi
    });
  }

  function normalizeNotulensi(raw) {
    var r = raw || {};
    var Core = getCore();
    var id = String(r.ID_Notulensi || r.idNotulensi || r.id_notulensi || r.id || '');
    var idKeg = String(r.ID_Kegiatan || r.idKegiatan || r.id_kegiatan || '');
    var judul = String(r.Judul || r.judul || r.judul_rapat || '');
    var tglWib = String(r.Tanggal_WIB || r.tanggalWib || r.tanggal_rapat || '');
    var pimpinan = String(r.Pimpinan_Rapat || r.pimpinanRapat || r.pemimpin_rapat || '');
    var isi = String(r.Isi_Notulensi || r.isiNotulensi || r.pembahasan || '');
    var fileId = String(r.File_ID_Drive || r.fileIdDrive || '');
    var lampiranUrl = String(r.lampiran_url || (fileId && typeof Core.getDrivePreviewUrl === 'function' ? Core.getDrivePreviewUrl(fileId) : ''));
    var statusRaw = String(r.Status_Notulensi || r.statusNotulensi || r.status || 'AKTIF').toUpperCase();
    var statusUi = statusRaw === 'AKTIF' ? 'FINAL' : statusRaw;

    return Object.assign({}, r, {
      ID_Notulensi: id,
      ID_Kegiatan: idKeg,
      Judul: judul,
      Tanggal_WIB: tglWib,
      Pimpinan_Rapat: pimpinan,
      Isi_Notulensi: isi,
      File_ID_Drive: fileId,
      Tampil_Portal: toBool(r.Tampil_Portal !== undefined ? r.Tampil_Portal : r.tampilPortal),
      Status_Notulensi: statusRaw,
      Actor_ID: String(r.Actor_ID || r.actorId || ''),
      Created_At: String(r.Created_At || r.createdAt || ''),
      Updated_At: String(r.Updated_At || r.updatedAt || r.updated_at || ''),
      // Alias untuk window.SekretarisSurat
      id_notulensi: id,
      id_kegiatan: idKeg,
      judul_rapat: judul,
      tanggal_rapat: tglWib.slice(0, 10),
      waktu_rapat: String(r.waktu_rapat || ''),
      tempat_rapat: String(r.tempat_rapat || ''),
      pemimpin_rapat: pimpinan,
      notulis: String(r.notulis || ''),
      jumlah_hadir: r.jumlah_hadir !== undefined ? r.jumlah_hadir : '',
      peserta_ringkas: String(r.peserta_ringkas || ''),
      agenda: String(r.agenda || ''),
      pembahasan: isi,
      keputusan: String(r.keputusan || ''),
      tindak_lanjut: r.tindak_lanjut || [],
      lampiran_url: lampiranUrl,
      status: statusUi
    });
  }

  function normalizeGuru(raw) {
    var r = raw || {};
    var id = String(r.ID_Guru || r.idGuru || r.id || '').trim();
    var nama = String(r.Nama_Gelar || r.namaGelar || r.nama || '').trim();
    var jk = String(r.Jenis_Kelamin || r.jenisKelamin || 'L').trim().toUpperCase();
    if (jk !== 'L' && jk !== 'P') jk = 'L';
    var jab = String(r.Jabatan || r.jabatan || 'Anggota').trim() || 'Anggota';
    var status = String(r.Status_Aktif || r.statusAktif || 'AKTIF').trim().toUpperCase() === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF';
    var mods = parseAllowedModules(r.Allowed_Modules !== undefined ? r.Allowed_Modules : r.allowedModules);

    return {
      ID_Guru: id,
      Nama_Gelar: nama,
      Jenis_Kelamin: jk,
      NIP_NUPTK: String(r.NIP_NUPTK || r.nipNuptk || '').trim(),
      Asal_Sekolah: String(r.Asal_Sekolah || r.asalSekolah || '').trim(),
      No_WA: String(r.No_WA || r.noWa || '').trim(),
      Jabatan: jab,
      Bidang_Pengurus: String(r.Bidang_Pengurus || r.bidangPengurus || '').trim(),
      Status_Aktif: status,
      Mulai_Kas: String(r.Mulai_Kas || r.mulaiKas || '').trim(),
      Allowed_Modules: mods,
      Token_Version: Number(r.Token_Version || r.tokenVersion || 1)
    };
  }

  function normalizePesan(raw) {
    var r = raw || {};
    var tipe = String(r.Tipe || r.tipe || 'INFO').trim().toUpperCase() === 'SARAN' ? 'SARAN' : 'INFO';
    var status = String(r.Status_Moderasi || r.statusModerasi || (tipe === 'SARAN' ? 'BARU' : 'DIPUBLIKASI')).trim().toUpperCase();
    if (status !== 'BARU' && status !== 'DIPUBLIKASI' && status !== 'DIARSIPKAN') {
      status = tipe === 'SARAN' ? 'BARU' : 'DIPUBLIKASI';
    }
    return {
      ID_Pesan: String(r.ID_Pesan || r.idPesan || r.id || '').trim(),
      Request_ID: String(r.Request_ID || r.requestId || '').trim(),
      Tipe: tipe,
      Judul: String(r.Judul || r.judul || '').trim(),
      Isi_Pesan: String(r.Isi_Pesan || r.isiPesan || '').trim(),
      ID_Guru_Pengirim: String(r.ID_Guru_Pengirim || r.idGuruPengirim || '').trim(),
      Nama_Pengirim: String(r.Nama_Pengirim || r.namaPengirim || '').trim(),
      Status_Moderasi: status,
      Tampil_Portal: toBool(r.Tampil_Portal !== undefined ? r.Tampil_Portal : r.tampilPortal),
      Created_At: String(r.Created_At || r.createdAt || '').trim(),
      Updated_At: String(r.Updated_At || r.updatedAt || '').trim()
    };
  }

  function normalizeDokumen(raw) {
    var r = raw || {};
    var sumberFile = String(r.Sumber_File || r.sumberFile || 'UPLOAD').trim().toUpperCase();
    if (sumberFile !== 'UPLOAD' && sumberFile !== 'LINK_DRIVE' && sumberFile !== 'TEKS_ARSIP') {
      sumberFile = 'UPLOAD';
    }
    return {
      ID_Dokumen: String(r.ID_Dokumen || r.idDokumen || r.id || '').trim(),
      Kategori: String(r.Kategori || r.kategori || 'Arsip Kesekretariatan').trim(),
      Judul: String(r.Judul || r.judul || '').trim(),
      Deskripsi: String(r.Deskripsi || r.deskripsi || '').trim(),
      Nama_Pembuat: String(r.Nama_Pembuat || r.namaPembuat || '').trim(),
      No_WA_Pembuat: String(r.No_WA_Pembuat || r.noWaPembuat || '').trim(),
      ID_Guru_Pembuat: String(r.ID_Guru_Pembuat || r.idGuruPembuat || '').trim(),
      Sumber_File: sumberFile,
      File_ID_Drive: String(r.File_ID_Drive || r.fileIdDrive || '').trim(),
      Ukuran_Byte: Number(r.Ukuran_Byte || r.ukuranByte || 0),
      Tampil_Portal: toBool(r.Tampil_Portal !== undefined ? r.Tampil_Portal : r.tampilPortal),
      Sumber_Modul: String(r.Sumber_Modul || r.sumberModul || 'sekretaris').trim().toLowerCase(),
      Ref_ID: String(r.Ref_ID || r.refId || '').trim(),
      Actor_ID: String(r.Actor_ID || r.actorId || '').trim(),
      Created_At: String(r.Created_At || r.createdAt || '').trim(),
      Updated_At: String(r.Updated_At || r.updatedAt || '').trim()
    };
  }

  /* ------------------------------------------------------------------------
   * 3. PEMUATAN DATA BOOTSTRAP, DELTA SYNC & CACHE INDEXEDDB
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
    }
    if (Array.isArray(data.guru || data.dataGuru || data.Data_Guru)) {
      state.guru = (data.guru || data.dataGuru || data.Data_Guru).map(normalizeGuru);
    }
    if (Array.isArray(data.surat || data.Surat)) {
      state.surat = (data.surat || data.Surat).map(normalizeSurat);
    }
    if (Array.isArray(data.notulensi || data.Notulensi)) {
      state.notulensi = (data.notulensi || data.Notulensi).map(normalizeNotulensi);
    }
    if (Array.isArray(data.pesan || data.informasiPesan || data.Informasi_Pesan)) {
      state.pesan = (data.pesan || data.informasiPesan || data.Informasi_Pesan).map(normalizePesan);
    }
    if (Array.isArray(data.dokumen || data.Dokumen)) {
      state.dokumen = (data.dokumen || data.Dokumen).map(normalizeDokumen);
    }

    if (data.publicAssets && typeof Core.savePublicAssets === 'function') {
      Core.savePublicAssets(data.publicAssets, state.versions.publicAssetVersion);
      if (data.publicAssets.logoSigma && typeof Layout.updateHeaderLogo === 'function') {
        Layout.updateHeaderLogo(data.publicAssets.logoSigma);
      }
    }
    if (data.protectedAssets && typeof Core.saveProtectedAssets === 'function') {
      Core.saveProtectedAssets(SCOPE, data.protectedAssets, state.versions.protectedAssetVersion);
    }

    persistScopeCache();
  }

  function persistScopeCache() {
    var Core = getCore();
    if (typeof Core.cacheSet !== 'function') return;
    Core.cacheSet('scope_bootstrap:' + SCOPE, {
      versions: state.versions,
      pengaturan: state.pengaturan,
      kegiatan: state.kegiatan,
      guru: state.guru,
      surat: state.surat,
      notulensi: state.notulensi,
      pesan: state.pesan,
      dokumen: state.dokumen,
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
        toast(res.error.message || 'Sesi berakhir. Silakan masuk kembali.', 'warning');
        renderShellForLoggedOut();
        loadPublicAndRenderLogin();
      });
      return true;
    }
    return false;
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
    if (pub.publicAssets && typeof Core.savePublicAssets === 'function') {
      Core.savePublicAssets(pub.publicAssets, pub.publicAssetVersion || 0);
      if (pub.publicAssets.logoSigma && typeof Layout.updateHeaderLogo === 'function') {
        Layout.updateHeaderLogo(pub.publicAssets.logoSigma);
      }
    }
  }

  function getEligibleSekretarisPengurus() {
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
          toast((res && res.error && res.error.message) || 'Gagal menyinkronkan data Sekretaris.', 'error');
        }
        return res;
      }
      if (res.data) {
        applyScopeData(res.data);
      }
      updateNavigationUi();
      renderActiveTabContent();
      if (!options.silent) {
        toast('Data Administrasi Sekretaris berhasil disinkronkan.', 'success');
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
   * 4. SHELL, NAVIGASI (DESKTOP 6 MENU & MOBILE 5 SLOT) & LOGIN GATE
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

    var saranBaru = countNewSaran();
    var isLainnyaActive = state.activeTab === 'pesan' || state.activeTab === 'dokumen';
    var navItems = [
      {
        key: 'surat',
        label: 'Surat',
        mobileLabel: 'Surat',
        icon: 'mail',
        onClick: function () { switchTab('surat'); }
      },
      {
        key: 'notulensi',
        label: 'Notulensi',
        mobileLabel: 'Notulensi',
        icon: 'file',
        onClick: function () { switchTab('notulensi'); }
      },
      {
        key: 'pesan',
        label: 'Pesan & Saran',
        icon: 'message',
        badge: saranBaru,
        desktopOnly: true,
        onClick: function () { switchTab('pesan'); }
      },
      {
        key: 'guru',
        label: 'Data Guru',
        mobileLabel: 'Guru',
        icon: 'users',
        onClick: function () { switchTab('guru'); }
      },
      {
        key: 'dokumen',
        label: 'Arsip Dokumen',
        icon: 'book',
        desktopOnly: true,
        onClick: function () { switchTab('dokumen'); }
      },
      {
        key: 'lainnya',
        label: 'Lainnya',
        mobileLabel: 'Lainnya',
        icon: 'more',
        badge: saranBaru,
        mobileOnly: true,
        onClick: function () { openLainnyaSheet(); }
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
    var actorJab = esc(state.session.jabatan || 'Sekretaris');
    var sidebarFooter =
      '<div style="padding:0.65rem 0.75rem;border-radius:0.9rem;background:rgba(255,255,255,0.06);margin-bottom:0.6rem;">' +
        '<div style="font-size:0.78rem;font-weight:700;color:#FFFFFF;" class="truncate-line">' + actorName + '</div>' +
        '<div style="font-size:0.68rem;color:#93C5FD;margin-top:1px;" class="truncate-line">' + actorJab + ' &bull; Sekretaris</div>' +
        '<div style="display:flex;gap:0.4rem;margin-top:0.55rem;">' +
          '<button type="button" id="sb-sek-sync-btn" style="flex:1;padding:0.35rem 0.5rem;border-radius:0.6rem;border:1px solid rgba(255,255,255,0.16);background:rgba(37,99,235,0.28);color:#EFF6FF;font-size:0.7rem;font-weight:700;">Sinkron</button>' +
          '<button type="button" id="sb-sek-logout-btn" style="flex:1;padding:0.35rem 0.5rem;border-radius:0.6rem;border:1px solid rgba(244,63,94,0.35);background:rgba(244,63,94,0.18);color:#FFE4E6;font-size:0.7rem;font-weight:700;">Keluar</button>' +
        '</div>' +
      '</div>';

    if (typeof Layout.setHeaderConfig === 'function') {
      Layout.setHeaderConfig({
        headerAction: {
          icon: 'logout',
          title: 'Keluar Sesi Sekretaris',
          label: 'Keluar',
          onClick: function () { logout(); }
        },
        onManualSync: function () { syncNow({ force: true }); }
      });
    }

    if (typeof Layout.setNavItems === 'function') {
      Layout.setNavItems(navItems, state.activeTab, { sidebarFooterHtml: sidebarFooter });
    }

    // Tandai tombol 'Lainnya' aktif pada mobile saat tab Pesan/Dokumen dibuka
    var mobileMoreBtn = document.querySelector('#app-bottom-nav [data-nav-key="lainnya"]');
    if (mobileMoreBtn) {
      mobileMoreBtn.classList.toggle('active', isLainnyaActive);
    }

    var sbSync = document.getElementById('sb-sek-sync-btn');
    if (sbSync) sbSync.addEventListener('click', function () { syncNow({ force: true }); });
    var sbLogout = document.getElementById('sb-sek-logout-btn');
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

    var users = getEligibleSekretarisPengurus();
    Layout.renderLoginGate(mainEl, {
      scope: SCOPE,
      icon: 'mail',
      title: 'Administrasi Sekretaris',
      subtitle: 'Masuk sebagai pengurus berizin dengan Kode Akses Sekretaris.',
      userLabel: 'Pilih Pengurus Berizin',
      secretLabel: 'Kode Akses Sekretaris',
      secretPlaceholder: 'Masukkan kode akses Sekretaris...',
      showJabatan: true,
      users: users,
      idleLocked: state.idleLocked,
      helperNote: users.length === 0
        ? 'Daftar pengurus berizin belum ditemukan. Pastikan Ketua telah memberi izin modul Sekretaris di menu Pengaturan.'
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
          toast('Selamat datang, ' + (state.session.namaGelar || 'Pengurus') + '.', 'success');
          enterWorkspace({ skipInitialFetch: !!d.bootstrap });
        });
      }
    });
  }

  function logout() {
    var Layout = getLayout();
    var Core = getCore();
    Layout.confirmModal({
      title: 'Keluar dari Administrasi Sekretaris?',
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
        state.surat = [];
        state.notulensi = [];
        state.pesan = [];
        state.guru = [];
        state.dokumen = [];
        toast('Anda telah keluar dengan aman.', 'info');
        renderShellForLoggedOut();
        loadPublicAndRenderLogin();
      });
    });
  }

  /* ------------------------------------------------------------------------
   * 5. WORKSPACE UTAMA & INTEGRASI window.SekretarisSurat
   * ------------------------------------------------------------------------ */
  function buildSuratBridgeContext() {
    _suratCtx = {
      getState: function () {
        return {
          pengaturan: state.pengaturan,
          kegiatan: state.kegiatan,
          guru: state.guru,
          surat: state.surat,
          notulensi: state.notulensi,
          pesan: state.pesan,
          dokumen: state.dokumen
        };
      },
      setState: function (patch) {
        if (!patch || typeof patch !== 'object') return;
        if (Array.isArray(patch.surat)) state.surat = patch.surat.map(normalizeSurat);
        if (Array.isArray(patch.notulensi)) state.notulensi = patch.notulensi.map(normalizeNotulensi);
        if (Array.isArray(patch.kegiatan)) state.kegiatan = patch.kegiatan.map(normalizeKegiatan);
        if (patch.pengaturan) state.pengaturan = normalizePengaturanMap(patch.pengaturan);
        persistScopeCache();
      },
      syncAfterMutation: function () {
        return syncNow({ silent: true, force: true });
      },
      canEdit: function () {
        return !!state.session;
      },
      getPengaturan: function () {
        return state.pengaturan;
      },
      getKegiatan: function () {
        return state.kegiatan;
      }
    };

    if (global.SekretarisSurat && typeof global.SekretarisSurat.init === 'function') {
      global.SekretarisSurat.init(_suratCtx);
    }
    return _suratCtx;
  }

  function enterWorkspace(opts) {
    var options = opts || {};
    var Core = getCore();
    buildSuratBridgeContext();
    updateNavigationUi();
    renderWorkspaceShell();

    if (options.skipInitialFetch) {
      renderActiveTabContent();
      return;
    }

    // Stale-while-revalidate: sajikan cache IndexedDB dulu lalu 1 request syncDelta/getScopeBootstrap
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
  }

  function renderWorkspaceShell() {
    var mainEl = document.getElementById('app-main');
    if (!mainEl) return;

    // Pertahankan banner sistem bila ada di #app-main
    var existingBanners = document.getElementById('system-banners-root');
    var container = document.getElementById('sekretaris-workspace');
    if (!container) {
      mainEl.innerHTML = '';
      if (existingBanners) mainEl.appendChild(existingBanners);
      container = document.createElement('div');
      container.id = 'sekretaris-workspace';
      container.className = 'space-y-4';
      mainEl.appendChild(container);
    }

    container.innerHTML =
      '<div id="sek-mobile-subbar" class="lg:hidden"></div>' +
      '<div id="sek-tab-content" class="min-w-0"></div>';
  }

  function renderMobileSubbarIfNeeded() {
    var bar = document.getElementById('sek-mobile-subbar');
    if (!bar) return;

    if (state.activeTab !== 'pesan' && state.activeTab !== 'dokumen') {
      bar.innerHTML = '';
      return;
    }

    var saranBaru = countNewSaran();
    bar.innerHTML =
      '<div class="rounded-2xl bg-white border border-slate-200/80 p-1.5 shadow-sm flex items-center gap-1.5">' +
        '<button type="button" data-subtab="pesan" class="flex-1 py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ' +
          (state.activeTab === 'pesan' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100') + '">' +
          '<span>Pesan &amp; Moderasi</span>' +
          (saranBaru > 0 ? '<span class="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ' + (state.activeTab === 'pesan' ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700') + '">' + saranBaru + '</span>' : '') +
        '</button>' +
        '<button type="button" data-subtab="dokumen" class="flex-1 py-2 px-3 rounded-xl text-xs font-bold transition ' +
          (state.activeTab === 'dokumen' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100') + '">' +
          'Arsip Dokumen' +
        '</button>' +
      '</div>';

    bar.querySelectorAll('[data-subtab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-subtab'));
      });
    });
  }

  function switchTab(tabKey) {
    if (ALLOWED_TABS.indexOf(tabKey) === -1) tabKey = 'surat';
    state.activeTab = tabKey;

    try {
      var url = new URL(global.location.href);
      url.searchParams.set('tab', tabKey);
      global.history.replaceState(null, '', url.pathname + url.search);
    } catch (_) {}

    updateNavigationUi();
    renderActiveTabContent();
  }

  function renderActiveTabContent() {
    if (!state.session) return;
    if (!document.getElementById('sek-tab-content')) {
      renderWorkspaceShell();
    }
    renderMobileSubbarIfNeeded();

    var host = document.getElementById('sek-tab-content');
    if (!host) return;

    if (state.activeTab === 'surat') {
      if (global.SekretarisSurat && typeof global.SekretarisSurat.renderSuratView === 'function') {
        global.SekretarisSurat.renderSuratView(host, _suratCtx || buildSuratBridgeContext());
      } else {
        host.innerHTML = getLayout().renderEmptyState({
          icon: 'mail',
          title: 'Modul Surat Belum Termuat',
          description: 'Pastikan file js/pages/sekretaris-surat.js tersedia dan termuat dengan benar.'
        });
      }
      return;
    }

    if (state.activeTab === 'notulensi') {
      if (global.SekretarisSurat && typeof global.SekretarisSurat.renderNotulensiView === 'function') {
        global.SekretarisSurat.renderNotulensiView(host, _suratCtx || buildSuratBridgeContext());
      } else {
        host.innerHTML = getLayout().renderEmptyState({
          icon: 'file',
          title: 'Modul Notulensi Belum Termuat',
          description: 'Pastikan file js/pages/sekretaris-surat.js tersedia dan termuat dengan benar.'
        });
      }
      return;
    }

    if (state.activeTab === 'pesan') {
      renderPesanView(host);
    } else if (state.activeTab === 'guru') {
      renderGuruView(host);
    } else if (state.activeTab === 'dokumen') {
      renderDokumenView(host);
    }
  }

  function openLainnyaSheet() {
    var Layout = getLayout();
    var saranBaru = countNewSaran();
    var totalDokPortal = state.dokumen.filter(function (d) { return d.Tampil_Portal; }).length;

    Layout.openModal({
      id: 'sek-lainnya-sheet',
      title: 'Menu Sekretaris Lainnya',
      subtitle: 'Pilih modul administrasi atau tindakan sesi',
      bodyHtml:
        '<div class="space-y-2.5">' +
          '<button type="button" id="sheet-go-pesan" class="w-full p-3.5 rounded-2xl border border-slate-200 bg-white hover:bg-blue-50/50 flex items-center justify-between gap-3 text-left transition">' +
            '<div class="flex items-center gap-3 min-w-0">' +
              '<div class="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">' + Layout.getIcon('message', 20) + '</div>' +
              '<div class="min-w-0">' +
                '<div class="text-sm font-extrabold text-slate-900">Pesan &amp; Moderasi</div>' +
                '<div class="text-xs text-slate-500">Pengumuman Portal &amp; moderasi Kotak Saran guru</div>' +
              '</div>' +
            '</div>' +
            (saranBaru > 0
              ? '<span class="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[11px] font-extrabold shrink-0">' + saranBaru + ' Baru</span>'
              : '<span class="text-xs font-bold text-slate-400 shrink-0">&rsaquo;</span>') +
          '</button>' +

          '<button type="button" id="sheet-go-dokumen" class="w-full p-3.5 rounded-2xl border border-slate-200 bg-white hover:bg-blue-50/50 flex items-center justify-between gap-3 text-left transition">' +
            '<div class="flex items-center gap-3 min-w-0">' +
              '<div class="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">' + Layout.getIcon('book', 20) + '</div>' +
              '<div class="min-w-0">' +
                '<div class="text-sm font-extrabold text-slate-900">Arsip Dokumen</div>' +
                '<div class="text-xs text-slate-500">' + state.dokumen.length + ' arsip total &bull; ' + totalDokPortal + ' tampil di Portal</div>' +
              '</div>' +
            '</div>' +
            '<span class="text-xs font-bold text-slate-400 shrink-0">&rsaquo;</span>' +
          '</button>' +

          '<div class="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">' +
            '<button type="button" id="sheet-sync-btn" class="btn-secondary text-xs py-2.5">' + Layout.getIcon('sync', 15) + '<span>Sinkron Data</span></button>' +
            '<button type="button" id="sheet-logout-btn" class="btn-danger text-xs py-2.5">' + Layout.getIcon('logout', 15) + '<span>Keluar Sesi</span></button>' +
          '</div>' +
        '</div>',
      onMount: function (el, mid) {
        var btnPesan = el.querySelector('#sheet-go-pesan');
        var btnDok = el.querySelector('#sheet-go-dokumen');
        var btnSync = el.querySelector('#sheet-sync-btn');
        var btnLogout = el.querySelector('#sheet-logout-btn');

        if (btnPesan) btnPesan.addEventListener('click', function () { Layout.closeModal(mid); switchTab('pesan'); });
        if (btnDok) btnDok.addEventListener('click', function () { Layout.closeModal(mid); switchTab('dokumen'); });
        if (btnSync) btnSync.addEventListener('click', function () { Layout.closeModal(mid); syncNow({ force: true }); });
        if (btnLogout) btnLogout.addEventListener('click', function () { Layout.closeModal(mid); logout(); });
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 6. TAB 3: PESAN & MODERASI (Informasi_Pesan — savePesan & moderatePesan)
   * ------------------------------------------------------------------------ */
  function renderPesanView(host) {
    var Core = getCore();
    var Layout = getLayout();
    var all = state.pesan.slice().sort(function (a, b) {
      var ta = String(a.Created_At || a.Updated_At || '');
      var tb = String(b.Created_At || b.Updated_At || '');
      return tb.localeCompare(ta);
    });

    var totalInfo = all.filter(function (p) { return p.Tipe === 'INFO'; }).length;
    var totalSaranBaru = all.filter(function (p) { return p.Tipe === 'SARAN' && p.Status_Moderasi === 'BARU'; }).length;
    var totalTayang = all.filter(function (p) { return p.Tampil_Portal && p.Status_Moderasi === 'DIPUBLIKASI'; }).length;

    var f = state.filters.pesan;
    var q = f.search.trim().toLowerCase();
    var filtered = all.filter(function (p) {
      if (f.tipe !== 'ALL' && p.Tipe !== f.tipe) return false;
      if (f.status !== 'ALL' && p.Status_Moderasi !== f.status) return false;
      if (q) {
        var hay = [p.Judul, p.Isi_Pesan, p.Nama_Pengirim, p.Tipe].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    host.innerHTML =
      '<div class="space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
            '<div>' +
              '<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold mb-1.5">' +
                '<span>Papan Informasi &amp; Kotak Saran</span>' +
              '</div>' +
              '<h2 class="text-lg sm:text-xl font-extrabold text-slate-900">Pesan &amp; Moderasi Portal</h2>' +
              '<p class="text-xs text-slate-500 mt-0.5">Kelola pengumuman resmi (INFO) dan moderasi masukan guru (SARAN) sebelum tayang di Portal SIGMA.</p>' +
            '</div>' +
            '<button type="button" id="btn-new-pesan" class="btn-primary text-xs self-start sm:self-auto">' +
              Layout.getIcon('plus', 16) +
              '<span>Buat Pengumuman</span>' +
            '</button>' +
          '</div>' +
          '<div class="grid grid-cols-3 gap-2.5 mt-4">' +
            '<div class="rounded-2xl bg-blue-50/70 border border-blue-100 p-3">' +
              '<p class="text-[11px] font-semibold text-blue-700">Pengumuman</p>' +
              '<p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalInfo + '</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-amber-50/70 border border-amber-100 p-3">' +
              '<p class="text-[11px] font-semibold text-amber-700">Saran Baru</p>' +
              '<p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalSaranBaru + '</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-3">' +
              '<p class="text-[11px] font-semibold text-emerald-700">Tayang Portal</p>' +
              '<p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalTayang + '</p>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="rounded-3xl bg-white border border-slate-200/80 p-3.5 shadow-sm flex flex-col sm:flex-row gap-2.5">' +
          '<input type="search" id="filter-pesan-search" value="' + esc(f.search) + '" placeholder="Cari judul, isi pesan, atau nama pengirim..." class="input-field flex-1 text-xs">' +
          '<div class="flex items-center gap-2">' +
            '<select id="filter-pesan-tipe" class="select-field text-xs" style="width:auto;">' +
              '<option value="ALL"' + (f.tipe === 'ALL' ? ' selected' : '') + '>Semua Tipe</option>' +
              '<option value="INFO"' + (f.tipe === 'INFO' ? ' selected' : '') + '>INFO (Pengumuman)</option>' +
              '<option value="SARAN"' + (f.tipe === 'SARAN' ? ' selected' : '') + '>SARAN (Guru)</option>' +
            '</select>' +
            '<select id="filter-pesan-status" class="select-field text-xs" style="width:auto;">' +
              '<option value="ALL"' + (f.status === 'ALL' ? ' selected' : '') + '>Semua Status</option>' +
              '<option value="BARU"' + (f.status === 'BARU' ? ' selected' : '') + '>Baru</option>' +
              '<option value="DIPUBLIKASI"' + (f.status === 'DIPUBLIKASI' ? ' selected' : '') + '>Dipublikasi</option>' +
              '<option value="DIARSIPKAN"' + (f.status === 'DIARSIPKAN' ? ' selected' : '') + '>Diarsipkan</option>' +
            '</select>' +
          '</div>' +
        '</div>' +

        (filtered.length === 0
          ? Layout.renderEmptyState({
              icon: 'message',
              title: 'Belum Ada Pesan atau Saran',
              description: all.length === 0
                ? 'Buat pengumuman pertama untuk Papan Informasi Portal, atau tunggu masukan Kotak Saran dari guru.'
                : 'Tidak ada pesan yang cocok dengan pencarian atau filter saat ini.'
            })
          : '<div class="space-y-2.5" id="pesan-list-wrap">' + filtered.map(function (p) {
              return renderPesanCard(p, Core);
            }).join('') + '</div>') +
      '</div>';

    bindPesanEvents(host);
  }

  function renderPesanCard(p, Core) {
    var isSaran = p.Tipe === 'SARAN';
    var tipeCls = isSaran ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-blue-50 text-blue-700 border-blue-200';
    var stCls = p.Status_Moderasi === 'DIPUBLIKASI'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : (p.Status_Moderasi === 'BARU'
          ? 'bg-amber-50 text-amber-800 border-amber-200'
          : 'bg-slate-100 text-slate-600 border-slate-200');
    var waktuStr = p.Created_At && typeof Core.formatTanggalWIB === 'function'
      ? Core.formatTanggalWIB(p.Created_At, { shortMonth: true, withTime: true })
      : (p.Created_At || '-');
    var isPublished = p.Status_Moderasi === 'DIPUBLIKASI' && p.Tampil_Portal;

    return (
      '<article class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
        '<div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">' +
          '<div class="min-w-0 flex-1">' +
            '<div class="flex items-center gap-1.5 flex-wrap mb-1.5">' +
              '<span class="px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold ' + tipeCls + '">' + (isSaran ? 'SARAN GURU' : 'INFO RESMI') + '</span>' +
              '<span class="px-2.5 py-0.5 rounded-full border text-[10px] font-bold ' + stCls + '">' + esc(p.Status_Moderasi) + '</span>' +
              (isPublished ? '<span class="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">Tayang di Portal</span>' : '') +
            '</div>' +
            '<h3 class="text-sm sm:text-base font-extrabold text-slate-900 break-words">' + esc(p.Judul || (isSaran ? 'Saran / Masukan Guru' : 'Pengumuman')) + '</h3>' +
            '<p class="text-xs text-slate-600 mt-1.5 whitespace-pre-wrap break-words leading-relaxed">' + esc(p.Isi_Pesan) + '</p>' +
            '<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 mt-2.5">' +
              '<span><strong class="text-slate-700">Pengirim:</strong> ' + esc(p.Nama_Pengirim || 'Sekretaris SIGMA R-2') + '</span>' +
              '<span><strong class="text-slate-700">Waktu:</strong> ' + esc(waktuStr) + '</span>' +
            '</div>' +
          '</div>' +

          '<div class="flex items-center gap-1.5 flex-wrap sm:flex-nowrap shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">' +
            (!isPublished
              ? '<button type="button" data-pesan-action="publish" data-id="' + esc(p.ID_Pesan) + '" class="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition">Publikasi</button>'
              : '<button type="button" data-pesan-action="unpublish" data-id="' + esc(p.ID_Pesan) + '" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">Sembunyikan</button>') +
            (p.Status_Moderasi !== 'DIARSIPKAN'
              ? '<button type="button" data-pesan-action="archive" data-id="' + esc(p.ID_Pesan) + '" class="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition">Arsipkan</button>'
              : '') +
            (!isSaran
              ? '<button type="button" data-pesan-action="edit" data-id="' + esc(p.ID_Pesan) + '" class="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition">Edit</button>'
              : '') +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function bindPesanEvents(host) {
    var btnNew = host.querySelector('#btn-new-pesan');
    if (btnNew) btnNew.addEventListener('click', function () { openPesanModal(null); });

    var searchEl = host.querySelector('#filter-pesan-search');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        var pos = searchEl.selectionStart;
        state.filters.pesan.search = searchEl.value;
        renderPesanView(host);
        var restored = host.querySelector('#filter-pesan-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var tipeEl = host.querySelector('#filter-pesan-tipe');
    if (tipeEl) {
      tipeEl.addEventListener('change', function () {
        state.filters.pesan.tipe = tipeEl.value;
        renderPesanView(host);
      });
    }

    var statusEl = host.querySelector('#filter-pesan-status');
    if (statusEl) {
      statusEl.addEventListener('change', function () {
        state.filters.pesan.status = statusEl.value;
        renderPesanView(host);
      });
    }

    var listWrap = host.querySelector('#pesan-list-wrap');
    if (listWrap) {
      listWrap.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-pesan-action]');
        if (!btn) return;
        var act = btn.getAttribute('data-pesan-action');
        var id = btn.getAttribute('data-id');
        var found = state.pesan.find(function (x) { return x.ID_Pesan === id; });
        if (!found) return;

        if (act === 'edit') {
          openPesanModal(found);
        } else if (act === 'publish') {
          moderatePesanItem(found, 'DIPUBLIKASI', true, btn);
        } else if (act === 'unpublish') {
          moderatePesanItem(found, 'DIPUBLIKASI', false, btn);
        } else if (act === 'archive') {
          moderatePesanItem(found, 'DIARSIPKAN', false, btn);
        }
      });
    }
  }

  function moderatePesanItem(item, statusModerasi, tampilPortal, btnEl) {
    var Core = getCore();
    Core.withSubmitLock('mod-pesan:' + item.ID_Pesan, btnEl, function () {
      return Core.request('moderatePesan', {
        idPesan: item.ID_Pesan,
        ID_Pesan: item.ID_Pesan,
        statusModerasi: statusModerasi,
        Status_Moderasi: statusModerasi,
        tampilPortal: !!tampilPortal,
        Tampil_Portal: !!tampilPortal
      }, { scope: SCOPE }).then(function (res) {
        if (handleAuthErrorIfNeeded(res)) return;
        if (!res || !res.ok) {
          toast((res && res.error && res.error.message) || 'Gagal memoderasi pesan.', 'error');
          playSound('error');
          return;
        }
        item.Status_Moderasi = statusModerasi;
        item.Tampil_Portal = !!tampilPortal;
        persistScopeCache();
        updateNavigationUi();
        renderActiveTabContent();
        playSound('success');
        toast(
          tampilPortal && statusModerasi === 'DIPUBLIKASI'
            ? 'Pesan berhasil dipublikasikan ke Papan Informasi Portal.'
            : (statusModerasi === 'DIARSIPKAN' ? 'Pesan dipindahkan ke Arsip.' : 'Pesan disembunyikan dari Portal.'),
          'success'
        );
        syncNow({ silent: true, force: true });
      });
    });
  }

  function openPesanModal(pesanOrNull) {
    var Core = getCore();
    var Layout = getLayout();
    var isEdit = !!(pesanOrNull && pesanOrNull.ID_Pesan);
    var p = isEdit ? pesanOrNull : {
      ID_Pesan: '',
      Tipe: 'INFO',
      Judul: '',
      Isi_Pesan: '',
      Status_Moderasi: 'DIPUBLIKASI',
      Tampil_Portal: true
    };

    Layout.openModal({
      id: 'sek-modal-pesan',
      title: isEdit ? 'Edit Pengumuman' : 'Buat Pengumuman Baru',
      subtitle: 'Pengumuman resmi yang dipublikasikan akan tampil di Papan Informasi Portal SIGMA.',
      bodyHtml:
        '<form id="sek-form-pesan" class="space-y-3.5" novalidate>' +
          '<div>' +
            '<label class="form-label" for="pesan-judul">Judul Pengumuman <span class="text-rose-500">*</span></label>' +
            '<input id="pesan-judul" type="text" class="input-field" maxlength="160" required value="' + esc(p.Judul) + '" placeholder="Contoh: Jadwal Pertemuan MGMP Bulan Ini">' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="pesan-isi">Isi Pengumuman <span class="text-rose-500">*</span></label>' +
            '<textarea id="pesan-isi" rows="5" class="textarea-field" maxlength="2000" required placeholder="Tuliskan informasi penting untuk seluruh guru Matematika Rayon 2...">' + esc(p.Isi_Pesan) + '</textarea>' +
          '</div>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
            '<div>' +
              '<label class="form-label" for="pesan-status">Status</label>' +
              '<select id="pesan-status" class="select-field">' +
                '<option value="DIPUBLIKASI"' + (p.Status_Moderasi === 'DIPUBLIKASI' ? ' selected' : '') + '>DIPUBLIKASI</option>' +
                '<option value="DIARSIPKAN"' + (p.Status_Moderasi === 'DIARSIPKAN' ? ' selected' : '') + '>DIARSIPKAN</option>' +
              '</select>' +
            '</div>' +
            '<div class="flex items-end">' +
              '<label class="w-full flex items-center gap-2.5 p-2.5 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">' +
                '<input id="pesan-tampil" type="checkbox" class="w-4 h-4 accent-blue-600"' + (p.Tampil_Portal ? ' checked' : '') + '>' +
                '<span class="text-xs font-bold text-slate-700">Tampilkan di Portal SIGMA</span>' +
              '</label>' +
            '</div>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="sek-modal-pesan">Batal</button>' +
        '<button type="submit" form="sek-form-pesan" id="btn-save-pesan" class="btn-primary">' + (isEdit ? 'Simpan Perubahan' : 'Simpan & Publikasikan') + '</button>',
      onMount: function (el, mid) {
        var form = el.querySelector('#sek-form-pesan');
        var saveBtn = el.querySelector('#btn-save-pesan');
        if (!form) return;

        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var judul = el.querySelector('#pesan-judul').value.trim();
          var isi = el.querySelector('#pesan-isi').value.trim();
          var statusMod = el.querySelector('#pesan-status').value;
          var tampil = !!el.querySelector('#pesan-tampil').checked;

          if (!judul || !isi) {
            toast('Judul dan Isi Pengumuman wajib diisi.', 'warning');
            return;
          }

          Core.withSubmitLock('save-pesan', saveBtn, function () {
            var payload = {
              idPesan: p.ID_Pesan || '',
              ID_Pesan: p.ID_Pesan || '',
              tipe: 'INFO',
              Tipe: 'INFO',
              judul: judul,
              Judul: judul,
              isiPesan: isi,
              Isi_Pesan: isi,
              statusModerasi: statusMod,
              Status_Moderasi: statusMod,
              tampilPortal: statusMod === 'DIARSIPKAN' ? false : tampil,
              Tampil_Portal: statusMod === 'DIARSIPKAN' ? false : tampil
            };

            return Core.request('savePesan', payload, { scope: SCOPE }).then(function (res) {
              if (handleAuthErrorIfNeeded(res)) return;
              if (!res || !res.ok) {
                toast((res && res.error && res.error.message) || 'Gagal menyimpan pengumuman.', 'error');
                playSound('error');
                return;
              }
              var savedRaw = (res.data && (res.data.pesan || res.data.record || res.data)) || payload;
              var saved = normalizePesan(savedRaw);
              if (!saved.ID_Pesan) saved.ID_Pesan = p.ID_Pesan || ('PS-' + Date.now());
              if (!saved.Nama_Pengirim) saved.Nama_Pengirim = (state.session && state.session.namaGelar) || 'Sekretaris';

              var idx = state.pesan.findIndex(function (x) { return x.ID_Pesan === saved.ID_Pesan; });
              if (idx >= 0) state.pesan[idx] = saved;
              else state.pesan.unshift(saved);

              persistScopeCache();
              Layout.closeModal(mid);
              updateNavigationUi();
              renderActiveTabContent();
              playSound('success');
              toast(isEdit ? 'Pengumuman diperbarui.' : 'Pengumuman berhasil disimpan.', 'success');
              syncNow({ silent: true, force: true });
            });
          });
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 7. TAB 4: DATA GURU (Data_Guru — saveGuru, RBAC Patch-Only & Soft-Delete)
   * ------------------------------------------------------------------------ */
  function renderGuruView(host) {
    var Core = getCore();
    var Layout = getLayout();
    var isKetua = isKetuaActor();
    var sortedAll = typeof Core.sortGuruAZ === 'function' ? Core.sortGuruAZ(state.guru) : state.guru.slice();

    var totalAktif = sortedAll.filter(function (g) { return g.Status_Aktif === 'AKTIF'; }).length;
    var totalPengurus = sortedAll.filter(function (g) { return g.Status_Aktif === 'AKTIF' && g.Jabatan !== 'Anggota'; }).length;
    var totalNonaktif = sortedAll.filter(function (g) { return g.Status_Aktif !== 'AKTIF'; }).length;

    var f = state.filters.guru;
    var q = f.search.trim().toLowerCase();
    var filtered = sortedAll.filter(function (g) {
      if (f.status !== 'ALL' && g.Status_Aktif !== f.status) return false;
      if (f.jabatan !== 'ALL' && g.Jabatan !== f.jabatan) return false;
      if (q) {
        var hay = [g.Nama_Gelar, g.NIP_NUPTK, g.Asal_Sekolah, g.Jabatan, g.Bidang_Pengurus, g.No_WA].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    host.innerHTML =
      '<div class="space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
            '<div>' +
              '<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold mb-1.5">' +
                '<span>Direktori Anggota A–Z</span>' +
                '<span class="text-blue-300">&bull;</span>' +
                '<span>' + (isKetua ? 'Mode Ketua (Akses Penuh)' : 'Mode Sekretaris (Biodata Anggota)') + '</span>' +
              '</div>' +
              '<h2 class="text-lg sm:text-xl font-extrabold text-slate-900">Data Guru Matematika Rayon 2</h2>' +
              '<p class="text-xs text-slate-500 mt-0.5">Pengelolaan biodata berbasis ID Guru tanpa hapus permanen (soft-delete) demi integritas riwayat kas &amp; presensi.</p>' +
            '</div>' +
            '<button type="button" id="btn-new-guru" class="btn-primary text-xs self-start sm:self-auto">' +
              Layout.getIcon('plus', 16) +
              '<span>Tambah Guru</span>' +
            '</button>' +
          '</div>' +
          '<div class="grid grid-cols-3 gap-2.5 mt-4">' +
            '<div class="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-3">' +
              '<p class="text-[11px] font-semibold text-emerald-700">Guru Aktif</p>' +
              '<p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalAktif + '</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-blue-50/70 border border-blue-100 p-3">' +
              '<p class="text-[11px] font-semibold text-blue-700">Pengurus</p>' +
              '<p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalPengurus + '</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-3">' +
              '<p class="text-[11px] font-semibold text-slate-600">Nonaktif</p>' +
              '<p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalNonaktif + '</p>' +
            '</div>' +
          '</div>' +
        '</div>' +

        (!isKetua
          ? '<div class="system-banner system-banner-blue">' +
              '<div><strong>Batas Wewenang Jabatan:</strong> Anda dapat menambah &amp; mengubah biodata guru berstatus <strong>Anggota</strong>. Pengubahan jabatan/status <strong>Pengurus &amp; Ketua</strong> hanya dapat dilakukan oleh akun <strong>Ketua</strong>.</div>' +
            '</div>'
          : '') +

        '<div class="rounded-3xl bg-white border border-slate-200/80 p-3.5 shadow-sm flex flex-col sm:flex-row gap-2.5">' +
          '<input type="search" id="filter-guru-search" value="' + esc(f.search) + '" placeholder="Cari nama guru, NIP/NUPTK, sekolah, atau no. WA..." class="input-field flex-1 text-xs">' +
          '<div class="flex items-center gap-2">' +
            '<select id="filter-guru-status" class="select-field text-xs" style="width:auto;">' +
              '<option value="AKTIF"' + (f.status === 'AKTIF' ? ' selected' : '') + '>Aktif</option>' +
              '<option value="NONAKTIF"' + (f.status === 'NONAKTIF' ? ' selected' : '') + '>Nonaktif</option>' +
              '<option value="ALL"' + (f.status === 'ALL' ? ' selected' : '') + '>Semua Status</option>' +
            '</select>' +
            '<select id="filter-guru-jabatan" class="select-field text-xs" style="width:auto;">' +
              '<option value="ALL"' + (f.jabatan === 'ALL' ? ' selected' : '') + '>Semua Jabatan</option>' +
              JABATAN_LIST.map(function (jb) {
                return '<option value="' + esc(jb) + '"' + (f.jabatan === jb ? ' selected' : '') + '>' + esc(jb) + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
        '</div>' +

        (filtered.length === 0
          ? Layout.renderEmptyState({
              icon: 'users',
              title: 'Tidak Ada Data Guru yang Cocok',
              description: sortedAll.length === 0
                ? 'Tambahkan data guru pertama untuk memulai administrasi Rayon 2.'
                : 'Coba ubah kata kunci pencarian atau filter status/jabatan.'
            })
          : '<div class="space-y-2.5" id="guru-list-wrap">' + filtered.map(function (g) {
              return renderGuruCard(g, isKetua, Core, Layout);
            }).join('') + '</div>') +
      '</div>';

    bindGuruEvents(host);
  }

  function renderGuruCard(g, isKetua, Core, Layout) {
    var isAktif = g.Status_Aktif === 'AKTIF';
    var isPengurusRow = g.Jabatan !== 'Anggota';
    var canModifyRow = isKetua || !isPengurusRow;
    var waUrl = typeof Core.formatWhatsAppUrl === 'function' ? Core.formatWhatsAppUrl(g.No_WA) : '';
    var jabCls = g.Jabatan === 'Ketua'
      ? 'bg-indigo-600 text-white'
      : (isPengurusRow ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-slate-100 text-slate-700');

    return (
      '<article class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm ' + (!isAktif ? 'opacity-70' : '') + '">' +
        '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
          '<div class="min-w-0 flex-1">' +
            '<div class="flex items-center gap-1.5 flex-wrap mb-1">' +
              '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ' + jabCls + '">' + esc(g.Jabatan) + '</span>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold ' + (isAktif ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700') + '">' + esc(g.Status_Aktif) + '</span>' +
              '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">' + (g.Jenis_Kelamin === 'P' ? 'Ibu (P)' : 'Bapak (L)') + '</span>' +
              (g.Bidang_Pengurus ? '<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-semibold">' + esc(g.Bidang_Pengurus) + '</span>' : '') +
            '</div>' +
            '<h3 class="text-sm sm:text-base font-extrabold text-slate-900 break-words">' + esc(g.Nama_Gelar) + '</h3>' +
            '<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">' +
              '<span><strong class="text-slate-700">Sekolah:</strong> ' + esc(g.Asal_Sekolah || '-') + '</span>' +
              (g.NIP_NUPTK ? '<span><strong class="text-slate-700">NIP/NUPTK:</strong> <span class="font-mono">' + esc(g.NIP_NUPTK) + '</span></span>' : '') +
              (g.Mulai_Kas ? '<span><strong class="text-slate-700">Mulai Kas:</strong> ' + esc(g.Mulai_Kas) + '</span>' : '') +
            '</div>' +
          '</div>' +

          '<div class="flex items-center gap-1.5 flex-wrap sm:flex-nowrap shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">' +
            (waUrl
              ? '<a href="' + esc(waUrl) + '" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition">' +
                  Layout.getIcon('whatsapp', 14) + '<span>WA</span>' +
                '</a>'
              : '') +
            (canModifyRow
              ? '<button type="button" data-guru-action="edit" data-id="' + esc(g.ID_Guru) + '" class="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition">Edit</button>' +
                '<button type="button" data-guru-action="toggle-status" data-id="' + esc(g.ID_Guru) + '" class="px-3 py-2 rounded-xl ' +
                  (isAktif ? 'bg-rose-50 hover:bg-rose-100 text-rose-700' : 'bg-blue-50 hover:bg-blue-100 text-blue-700') + ' text-xs font-bold transition">' +
                  (isAktif ? 'Nonaktifkan' : 'Aktifkan') +
                '</button>'
              : '<span class="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-500 text-[11px] font-bold">Khusus Ketua</span>') +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function bindGuruEvents(host) {
    var btnNew = host.querySelector('#btn-new-guru');
    if (btnNew) btnNew.addEventListener('click', function () { openGuruModal(null); });

    var searchEl = host.querySelector('#filter-guru-search');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        var pos = searchEl.selectionStart;
        state.filters.guru.search = searchEl.value;
        renderGuruView(host);
        var restored = host.querySelector('#filter-guru-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var statusEl = host.querySelector('#filter-guru-status');
    if (statusEl) {
      statusEl.addEventListener('change', function () {
        state.filters.guru.status = statusEl.value;
        renderGuruView(host);
      });
    }

    var jabEl = host.querySelector('#filter-guru-jabatan');
    if (jabEl) {
      jabEl.addEventListener('change', function () {
        state.filters.guru.jabatan = jabEl.value;
        renderGuruView(host);
      });
    }

    var listWrap = host.querySelector('#guru-list-wrap');
    if (listWrap) {
      listWrap.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-guru-action]');
        if (!btn) return;
        var act = btn.getAttribute('data-guru-action');
        var id = btn.getAttribute('data-id');
        var found = state.guru.find(function (x) { return x.ID_Guru === id; });
        if (!found) return;

        if (act === 'edit') {
          openGuruModal(found);
        } else if (act === 'toggle-status') {
          toggleGuruStatus(found, btn);
        }
      });
    }
  }

  function toggleGuruStatus(guru, btnEl) {
    var Core = getCore();
    var Layout = getLayout();
    var isKetua = isKetuaActor();
    var targetStatus = guru.Status_Aktif === 'AKTIF' ? 'NONAKTIF' : 'AKTIF';

    if (!isKetua && guru.Jabatan !== 'Anggota') {
      toast('Hanya Ketua yang berwenang mengubah status Pengurus atau Ketua.', 'warning');
      return;
    }

    if (targetStatus === 'NONAKTIF' && guru.Jabatan === 'Ketua' && countActiveKetua() <= 1) {
      toast('Ditolak (Anti-Self-Lockout): Tidak dapat menonaktifkan satu-satunya Ketua aktif.', 'error');
      return;
    }

    Layout.confirmModal({
      title: targetStatus === 'NONAKTIF' ? 'Nonaktifkan Guru?' : 'Aktifkan Kembali Guru?',
      message: targetStatus === 'NONAKTIF'
        ? (guru.Nama_Gelar + ' akan berstatus NONAKTIF (tidak dihapus permanen agar riwayat kas & presensi utuh). Sesi login aktifnya akan langsung dicabut.')
        : (guru.Nama_Gelar + ' akan diaktifkan kembali dalam daftar guru Rayon 2.'),
      confirmText: targetStatus === 'NONAKTIF' ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan',
      danger: targetStatus === 'NONAKTIF'
    }).then(function (ok) {
      if (!ok) return;
      Core.withSubmitLock('toggle-guru:' + guru.ID_Guru, btnEl, function () {
        // Patch-Only: hanya kirim ID_Guru + Status_Aktif agar kolom lain tetap utuh di server
        return Core.request('saveGuru', {
          idGuru: guru.ID_Guru,
          ID_Guru: guru.ID_Guru,
          statusAktif: targetStatus,
          Status_Aktif: targetStatus
        }, { scope: SCOPE }).then(function (res) {
          if (handleAuthErrorIfNeeded(res)) return;
          if (!res || !res.ok) {
            toast((res && res.error && res.error.message) || 'Gagal memperbarui status guru.', 'error');
            playSound('error');
            return;
          }
          guru.Status_Aktif = targetStatus;
          persistScopeCache();
          renderActiveTabContent();
          playSound('success');
          toast('Status ' + guru.Nama_Gelar + ' diperbarui menjadi ' + targetStatus + '.', 'success');
          syncNow({ silent: true, force: true });
        });
      });
    });
  }

  function openGuruModal(guruOrNull) {
    var Core = getCore();
    var Layout = getLayout();
    var isKetua = isKetuaActor();
    var isEdit = !!(guruOrNull && guruOrNull.ID_Guru);
    var g = isEdit ? guruOrNull : {
      ID_Guru: '',
      Nama_Gelar: '',
      Jenis_Kelamin: 'L',
      NIP_NUPTK: '',
      Asal_Sekolah: '',
      No_WA: '',
      Jabatan: 'Anggota',
      Bidang_Pengurus: '',
      Status_Aktif: 'AKTIF',
      Mulai_Kas: state.pengaturan.globalMulaiKas || '',
      Allowed_Modules: []
    };

    if (isEdit && !isKetua && g.Jabatan !== 'Anggota') {
      toast('Hanya Ketua yang dapat mengubah biodata atau hak akses Pengurus.', 'warning');
      return;
    }

    var isLastActiveKetua = isEdit && g.Jabatan === 'Ketua' && g.Status_Aktif === 'AKTIF' && countActiveKetua() <= 1;
    var hasExtraFilled = !!(g.Asal_Sekolah || g.No_WA || g.Mulai_Kas || g.Bidang_Pengurus);

    var ketuaControlsHtml = isKetua
      ? '<div class="rounded-2xl bg-indigo-50/60 border border-indigo-200/80 p-3.5 space-y-3">' +
          '<div class="text-xs font-extrabold text-indigo-900">Pengaturan Jabatan &amp; Akses Modul (Khusus Ketua)</div>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
            '<div>' +
              '<label class="form-label" for="guru-jabatan">Jabatan</label>' +
              '<select id="guru-jabatan" class="select-field"' + (isLastActiveKetua ? ' disabled' : '') + '>' +
                JABATAN_LIST.map(function (jb) {
                  return '<option value="' + esc(jb) + '"' + (g.Jabatan === jb ? ' selected' : '') + '>' + esc(jb) + '</option>';
                }).join('') +
              '</select>' +
              (isLastActiveKetua ? '<p class="text-[11px] text-amber-700 mt-1">Terkunci: satu-satunya Ketua aktif.</p>' : '') +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="guru-status">Status Keaktifan</label>' +
              '<select id="guru-status" class="select-field"' + (isLastActiveKetua ? ' disabled' : '') + '>' +
                '<option value="AKTIF"' + (g.Status_Aktif === 'AKTIF' ? ' selected' : '') + '>AKTIF</option>' +
                '<option value="NONAKTIF"' + (g.Status_Aktif === 'NONAKTIF' ? ' selected' : '') + '>NONAKTIF</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="guru-bidang">Bidang Pengurus (Opsional)</label>' +
            '<input id="guru-bidang" type="text" class="input-field" value="' + esc(g.Bidang_Pengurus) + '" placeholder="Contoh: Kurikulum / Humas / Publikasi">' +
          '</div>' +
          '<div id="guru-modules-box">' +
            '<div class="form-label">Izin Modul Pengurus (Allowed_Modules)</div>' +
            '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">' +
              MODULE_OPTIONS.map(function (m) {
                var checked = g.Jabatan === 'Ketua' || (Array.isArray(g.Allowed_Modules) && g.Allowed_Modules.indexOf(m.key) !== -1);
                return (
                  '<label class="flex items-center gap-2 p-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">' +
                    '<input type="checkbox" data-guru-mod="' + esc(m.key) + '" class="w-4 h-4 accent-blue-600"' + (checked ? ' checked' : '') + '>' +
                    '<span>' + esc(m.label) + '</span>' +
                  '</label>'
                );
              }).join('') +
            '</div>' +
          '</div>' +
        '</div>'
      : '';

    Layout.openModal({
      id: 'sek-modal-guru',
      title: isEdit ? 'Edit Biodata Guru' : 'Tambah Guru Baru',
      subtitle: isEdit ? ('ID Guru: ' + g.ID_Guru) : 'Guru baru akan tersimpan dengan ID unik otomatis.',
      size: 'lg',
      bodyHtml:
        '<form id="sek-form-guru" class="space-y-3.5" novalidate>' +
          '<div>' +
            '<label class="form-label" for="guru-nama">Nama Lengkap &amp; Gelar <span class="text-rose-500">*</span></label>' +
            '<input id="guru-nama" type="text" class="input-field" required value="' + esc(g.Nama_Gelar) + '" placeholder="Contoh: Dra. Siti Aminah, M.Pd.">' +
          '</div>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
            '<div>' +
              '<label class="form-label" for="guru-jk">Jenis Kelamin <span class="text-rose-500">*</span></label>' +
              '<select id="guru-jk" class="select-field">' +
                '<option value="L"' + (g.Jenis_Kelamin === 'L' ? ' selected' : '') + '>Laki-laki (Sapaan: Bapak)</option>' +
                '<option value="P"' + (g.Jenis_Kelamin === 'P' ? ' selected' : '') + '>Perempuan (Sapaan: Ibu)</option>' +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="guru-nip">NIP / NUPTK (Teks)</label>' +
              '<input id="guru-nip" type="text" inputmode="numeric" class="input-field font-mono" value="' + esc(g.NIP_NUPTK) + '" placeholder="Opsional">' +
            '</div>' +
          '</div>' +

          '<details class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5"' + (hasExtraFilled ? ' open' : '') + '>' +
            '<summary class="text-xs font-extrabold text-slate-800 cursor-pointer select-none">Opsi Tambahan (Sekolah, WhatsApp, Mulai Kas)</summary>' +
            '<div class="space-y-3 mt-3">' +
              '<div>' +
                '<label class="form-label" for="guru-sekolah">Asal Sekolah</label>' +
                '<input id="guru-sekolah" type="text" class="input-field" value="' + esc(g.Asal_Sekolah) + '" placeholder="Contoh: SMPN 1 Pandeglang">' +
              '</div>' +
              '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
                '<div>' +
                  '<label class="form-label" for="guru-wa">Nomor WhatsApp</label>' +
                  '<input id="guru-wa" type="tel" class="input-field" value="' + esc(g.No_WA) + '" placeholder="08xxxxxxxxxx / 628xxxxxxxxxx">' +
                '</div>' +
                '<div>' +
                  '<label class="form-label" for="guru-mulai-kas">Mulai Wajib Kas (YYYY-MM)</label>' +
                  '<input id="guru-mulai-kas" type="month" class="input-field" value="' + esc(g.Mulai_Kas) + '">' +
                  '<p class="text-[11px] text-slate-500 mt-1">Kosongkan untuk mengikuti Mulai Kas Global. Perubahan dicatat di Audit Trail.</p>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</details>' +

          ketuaControlsHtml +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="sek-modal-guru">Batal</button>' +
        '<button type="submit" form="sek-form-guru" id="btn-save-guru" class="btn-primary">' + (isEdit ? 'Simpan Perubahan' : 'Simpan Guru') + '</button>',
      onMount: function (el, mid) {
        var form = el.querySelector('#sek-form-guru');
        var saveBtn = el.querySelector('#btn-save-guru');
        var jabSel = el.querySelector('#guru-jabatan');
        var modBox = el.querySelector('#guru-modules-box');

        function syncModulesVisibility() {
          if (!jabSel || !modBox) return;
          var jb = jabSel.value;
          modBox.style.display = jb === 'Anggota' ? 'none' : 'block';
          if (jb === 'Ketua') {
            modBox.querySelectorAll('[data-guru-mod]').forEach(function (cb) { cb.checked = true; });
          }
        }
        if (jabSel) {
          syncModulesVisibility();
          jabSel.addEventListener('change', syncModulesVisibility);
        }

        if (!form) return;
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nama = el.querySelector('#guru-nama').value.trim();
          var jk = el.querySelector('#guru-jk').value;
          var nip = el.querySelector('#guru-nip').value.trim();
          var sekolah = el.querySelector('#guru-sekolah').value.trim();
          var wa = el.querySelector('#guru-wa').value.trim();
          var mulaiKas = el.querySelector('#guru-mulai-kas').value.trim();

          if (!nama) {
            toast('Nama Lengkap & Gelar wajib diisi.', 'warning');
            return;
          }
          if (wa && typeof Core.formatWhatsAppUrl === 'function' && !Core.formatWhatsAppUrl(wa)) {
            toast('Format nomor WhatsApp tidak valid (gunakan 08... atau 628..., 10–15 digit).', 'warning');
            return;
          }

          // Patch-Only Payload: non-Ketua tidak pernah mengirim kolom hak akses / jabatan pengurus
          var payload = {
            idGuru: g.ID_Guru || '',
            ID_Guru: g.ID_Guru || '',
            namaGelar: nama,
            Nama_Gelar: nama,
            jenisKelamin: jk,
            Jenis_Kelamin: jk,
            nipNuptk: nip,
            NIP_NUPTK: nip,
            asalSekolah: sekolah,
            Asal_Sekolah: sekolah,
            noWa: wa,
            No_WA: wa,
            mulaiKas: mulaiKas,
            Mulai_Kas: mulaiKas
          };

          if (!isEdit && !isKetua) {
            payload.jabatan = 'Anggota';
            payload.Jabatan = 'Anggota';
            payload.statusAktif = 'AKTIF';
            payload.Status_Aktif = 'AKTIF';
          }

          if (isKetua) {
            var newJab = isLastActiveKetua ? 'Ketua' : (jabSel ? jabSel.value : g.Jabatan);
            var statusSel = el.querySelector('#guru-status');
            var newStatus = isLastActiveKetua ? 'AKTIF' : (statusSel ? statusSel.value : g.Status_Aktif);
            var bidangEl = el.querySelector('#guru-bidang');
            var mods = [];
            if (newJab === 'Ketua') {
              mods = ['pengaturan', 'sekretaris', 'bendahara', 'pustaka', 'kehadiran'];
            } else if (newJab !== 'Anggota' && modBox) {
              modBox.querySelectorAll('[data-guru-mod]:checked').forEach(function (cb) {
                mods.push(cb.getAttribute('data-guru-mod'));
              });
            }
            payload.jabatan = newJab;
            payload.Jabatan = newJab;
            payload.statusAktif = newStatus;
            payload.Status_Aktif = newStatus;
            payload.bidangPengurus = bidangEl ? bidangEl.value.trim() : '';
            payload.Bidang_Pengurus = payload.bidangPengurus;
            payload.allowedModules = mods;
            payload.Allowed_Modules = JSON.stringify(mods);
          }

          Core.withSubmitLock('save-guru', saveBtn, function () {
            return Core.request('saveGuru', payload, { scope: SCOPE }).then(function (res) {
              if (handleAuthErrorIfNeeded(res)) return;
              if (!res || !res.ok) {
                toast((res && res.error && res.error.message) || 'Gagal menyimpan data guru.', 'error');
                playSound('error');
                return;
              }
              var savedRaw = (res.data && (res.data.guru || res.data.record || res.data)) || Object.assign({}, g, payload);
              var saved = normalizeGuru(savedRaw);
              if (!saved.ID_Guru) saved.ID_Guru = g.ID_Guru || ('GR-' + Date.now());

              var idx = state.guru.findIndex(function (x) { return x.ID_Guru === saved.ID_Guru; });
              if (idx >= 0) state.guru[idx] = saved;
              else state.guru.push(saved);

              persistScopeCache();
              Layout.closeModal(mid);
              renderActiveTabContent();
              playSound('success');
              toast(isEdit ? 'Biodata guru berhasil diperbarui.' : 'Guru baru berhasil ditambahkan.', 'success');
              syncNow({ silent: true, force: true });
            });
          });
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 8. TAB 5: ARSIP DOKUMEN (Dokumen — saveDokumen & deleteDokumen)
   * ------------------------------------------------------------------------ */
  function renderDokumenView(host) {
    var Core = getCore();
    var Layout = getLayout();
    var all = state.dokumen.slice().sort(function (a, b) {
      var ta = String(a.Updated_At || a.Created_At || '');
      var tb = String(b.Updated_At || b.Created_At || '');
      return tb.localeCompare(ta);
    });

    var totalPortal = all.filter(function (d) { return d.Tampil_Portal; }).length;
    var totalSyncRef = all.filter(function (d) { return !!d.Ref_ID; }).length;

    var f = state.filters.dokumen;
    var q = f.search.trim().toLowerCase();
    var filtered = all.filter(function (d) {
      if (f.kategori !== 'ALL' && d.Kategori !== f.kategori) return false;
      if (f.portal === 'TRUE' && !d.Tampil_Portal) return false;
      if (f.portal === 'FALSE' && d.Tampil_Portal) return false;
      if (f.sumber !== 'ALL' && d.Sumber_Modul !== f.sumber) return false;
      if (q) {
        var hay = [d.Judul, d.Deskripsi, d.Nama_Pembuat, d.Kategori, d.Sumber_Modul].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    host.innerHTML =
      '<div class="space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">' +
            '<div>' +
              '<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold mb-1.5">' +
                '<span>Single Source of Truth Portal</span>' +
                '<span class="text-blue-300">&bull;</span>' +
                '<span>Upload &le; 3 MB / Link Drive</span>' +
              '</div>' +
              '<h2 class="text-lg sm:text-xl font-extrabold text-slate-900">Arsip Dokumen SIGMA R-2</h2>' +
              '<p class="text-xs text-slate-500 mt-0.5">Kelola publikasi arsip kesekretariatan, perangkat ajar, dan bank soal ke halaman Dokumen Portal SIGMA.</p>' +
            '</div>' +
            '<button type="button" id="btn-new-dokumen" class="btn-primary text-xs self-start sm:self-auto">' +
              Layout.getIcon('upload', 16) +
              '<span>Tambah Dokumen</span>' +
            '</button>' +
          '</div>' +
          '<div class="grid grid-cols-3 gap-2.5 mt-4">' +
            '<div class="rounded-2xl bg-blue-50/70 border border-blue-100 p-3">' +
              '<p class="text-[11px] font-semibold text-blue-700">Total Arsip</p>' +
              '<p class="text-xl font-extrabold text-slate-900 mt-0.5">' + all.length + '</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-3">' +
              '<p class="text-[11px] font-semibold text-emerald-700">Tampil Portal</p>' +
              '<p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalPortal + '</p>' +
            '</div>' +
            '<div class="rounded-2xl bg-indigo-50/70 border border-indigo-100 p-3">' +
              '<p class="text-[11px] font-semibold text-indigo-700">Sinkron Surat/Not.</p>' +
              '<p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalSyncRef + '</p>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="rounded-3xl bg-white border border-slate-200/80 p-3.5 shadow-sm flex flex-col sm:flex-row gap-2.5">' +
          '<input type="search" id="filter-dok-search" value="' + esc(f.search) + '" placeholder="Cari judul dokumen, deskripsi, atau pembuat..." class="input-field flex-1 text-xs">' +
          '<div class="flex items-center gap-2 overflow-x-auto">' +
            '<select id="filter-dok-kategori" class="select-field text-xs" style="width:auto;">' +
              '<option value="ALL"' + (f.kategori === 'ALL' ? ' selected' : '') + '>Semua Kategori</option>' +
              DOKUMEN_KATEGORI_LIST.map(function (kat) {
                return '<option value="' + esc(kat) + '"' + (f.kategori === kat ? ' selected' : '') + '>' + esc(kat) + '</option>';
              }).join('') +
            '</select>' +
            '<select id="filter-dok-portal" class="select-field text-xs" style="width:auto;">' +
              '<option value="ALL"' + (f.portal === 'ALL' ? ' selected' : '') + '>Semua Visibilitas</option>' +
              '<option value="TRUE"' + (f.portal === 'TRUE' ? ' selected' : '') + '>Tampil Portal</option>' +
              '<option value="FALSE"' + (f.portal === 'FALSE' ? ' selected' : '') + '>Internal Saja</option>' +
            '</select>' +
            '<select id="filter-dok-sumber" class="select-field text-xs" style="width:auto;">' +
              '<option value="ALL"' + (f.sumber === 'ALL' ? ' selected' : '') + '>Semua Sumber</option>' +
              '<option value="sekretaris"' + (f.sumber === 'sekretaris' ? ' selected' : '') + '>Sekretaris</option>' +
              '<option value="surat"' + (f.sumber === 'surat' ? ' selected' : '') + '>Surat</option>' +
              '<option value="notulensi"' + (f.sumber === 'notulensi' ? ' selected' : '') + '>Notulensi</option>' +
              '<option value="pustaka"' + (f.sumber === 'pustaka' ? ' selected' : '') + '>Pustaka</option>' +
            '</select>' +
          '</div>' +
        '</div>' +

        (filtered.length === 0
          ? Layout.renderEmptyState({
              icon: 'book',
              title: 'Belum Ada Arsip Dokumen',
              description: all.length === 0
                ? 'Unggah dokumen (maks. 3 MB) atau tautkan Link Google Drive agar dapat diakses guru di Portal SIGMA.'
                : 'Tidak ada dokumen yang sesuai dengan filter Anda.'
            })
          : '<div class="space-y-2.5" id="dokumen-list-wrap">' + filtered.map(function (d) {
              return renderDokumenCard(d, Core, Layout);
            }).join('') + '</div>') +
      '</div>';

    bindDokumenEvents(host);
  }

  function renderDokumenCard(d, Core, Layout) {
    var hasRef = !!d.Ref_ID;
    var isTextOnly = d.Sumber_File === 'TEKS_ARSIP';
    var hasDriveFile = !isTextOnly && !!d.File_ID_Drive;
    var previewUrl = hasDriveFile && typeof Core.getDrivePreviewUrl === 'function' ? Core.getDrivePreviewUrl(d.File_ID_Drive) : '';
    var downloadUrl = hasDriveFile && typeof Core.getDriveDownloadUrl === 'function' ? Core.getDriveDownloadUrl(d.File_ID_Drive) : '';
    var waUrl = typeof Core.formatWhatsAppUrl === 'function' ? Core.formatWhatsAppUrl(d.No_WA_Pembuat) : '';

    var katCls = d.Kategori === 'Perangkat Ajar'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : (d.Kategori === 'Bank Soal'
          ? 'bg-amber-50 text-amber-800 border-amber-200'
          : 'bg-blue-50 text-blue-700 border-blue-200');

    return (
      '<article class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
        '<div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">' +
          '<div class="min-w-0 flex-1">' +
            '<div class="flex items-center gap-1.5 flex-wrap mb-1.5">' +
              '<span class="px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold ' + katCls + '">' + esc(d.Kategori) + '</span>' +
              '<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">' + esc(d.Sumber_File) + '</span>' +
              (hasRef ? '<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">Sinkron ' + esc(d.Sumber_Modul.toUpperCase()) + '</span>' : '') +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold ' + (d.Tampil_Portal ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600') + '">' + (d.Tampil_Portal ? 'Tampil Portal' : 'Internal') + '</span>' +
            '</div>' +
            '<h3 class="text-sm sm:text-base font-extrabold text-slate-900 break-words">' + esc(d.Judul) + '</h3>' +
            (d.Deskripsi && !isTextOnly
              ? '<p class="text-xs text-slate-600 mt-1 line-clamp-2 break-words">' + esc(d.Deskripsi) + '</p>'
              : '') +
            '<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 mt-2">' +
              '<span><strong class="text-slate-700">Pembuat:</strong> ' + esc(d.Nama_Pembuat || '-') + '</span>' +
              (waUrl
                ? '<a href="' + esc(waUrl) + '" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline">' + Layout.getIcon('whatsapp', 12) + '<span>Hubungi</span></a>'
                : '') +
              (d.Ukuran_Byte > 0 ? '<span><strong class="text-slate-700">Ukuran:</strong> ' + esc(formatBytes(d.Ukuran_Byte)) + '</span>' : '') +
              (hasRef ? '<span class="text-indigo-700 font-semibold">Metadata dikunci sumber (' + esc(d.Ref_ID) + ')</span>' : '') +
            '</div>' +
          '</div>' +

          '<div class="flex items-center gap-1.5 flex-wrap shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">' +
            (isTextOnly
              ? '<button type="button" data-dok-action="read-summary" data-id="' + esc(d.ID_Dokumen) + '" class="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition">Baca Ringkasan</button>'
              : '') +
            (previewUrl
              ? '<a href="' + esc(previewUrl) + '" target="_blank" rel="noopener noreferrer" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">Pratinjau</a>'
              : '') +
            (downloadUrl
              ? '<a href="' + esc(downloadUrl) + '" target="_blank" rel="noopener noreferrer" class="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition">Unduh</a>'
              : '') +
            '<button type="button" data-dok-action="toggle-portal" data-id="' + esc(d.ID_Dokumen) + '" class="px-3 py-2 rounded-xl ' +
              (d.Tampil_Portal ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-emerald-600 hover:bg-emerald-700 text-white') +
              ' text-xs font-bold transition">' + (d.Tampil_Portal ? 'Sembunyikan' : 'Tayangkan') + '</button>' +
            (!hasRef
              ? '<button type="button" data-dok-action="edit" data-id="' + esc(d.ID_Dokumen) + '" class="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition">Edit</button>' +
                '<button type="button" data-dok-action="delete" data-id="' + esc(d.ID_Dokumen) + '" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition">Hapus</button>'
              : '') +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function bindDokumenEvents(host) {
    var btnNew = host.querySelector('#btn-new-dokumen');
    if (btnNew) btnNew.addEventListener('click', function () { openDokumenModal(null); });

    var searchEl = host.querySelector('#filter-dok-search');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        var pos = searchEl.selectionStart;
        state.filters.dokumen.search = searchEl.value;
        renderDokumenView(host);
        var restored = host.querySelector('#filter-dok-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var katEl = host.querySelector('#filter-dok-kategori');
    if (katEl) {
      katEl.addEventListener('change', function () {
        state.filters.dokumen.kategori = katEl.value;
        renderDokumenView(host);
      });
    }

    var porEl = host.querySelector('#filter-dok-portal');
    if (porEl) {
      porEl.addEventListener('change', function () {
        state.filters.dokumen.portal = porEl.value;
        renderDokumenView(host);
      });
    }

    var sumEl = host.querySelector('#filter-dok-sumber');
    if (sumEl) {
      sumEl.addEventListener('change', function () {
        state.filters.dokumen.sumber = sumEl.value;
        renderDokumenView(host);
      });
    }

    var listWrap = host.querySelector('#dokumen-list-wrap');
    if (listWrap) {
      listWrap.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-dok-action]');
        if (!btn) return;
        var act = btn.getAttribute('data-dok-action');
        var id = btn.getAttribute('data-id');
        var found = state.dokumen.find(function (x) { return x.ID_Dokumen === id; });
        if (!found) return;

        if (act === 'read-summary') {
          openDokumenSummaryModal(found);
        } else if (act === 'toggle-portal') {
          toggleDokumenPortal(found, btn);
        } else if (act === 'edit') {
          if (found.Ref_ID) {
            toast('Metadata arsip sinkronisasi dikelola melalui tab Surat atau Notulensi.', 'info');
            return;
          }
          openDokumenModal(found);
        } else if (act === 'delete') {
          deleteDokumenItem(found, btn);
        }
      });
    }
  }

  function openDokumenSummaryModal(doc) {
    var Core = getCore();
    var Layout = getLayout();
    var safeHtml = typeof Core.sanitizeRichHtml === 'function'
      ? Core.sanitizeRichHtml(doc.Deskripsi || 'Belum ada ringkasan teks.')
      : esc(doc.Deskripsi || 'Belum ada ringkasan teks.');

    Layout.openModal({
      id: 'sek-modal-dok-summary',
      title: doc.Judul || 'Ringkasan Arsip',
      subtitle: doc.Kategori + ' • Pembuat: ' + (doc.Nama_Pembuat || '-'),
      bodyHtml:
        '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs sm:text-sm leading-relaxed text-slate-800 break-words">' +
          safeHtml +
        '</div>',
      footerHtml: '<button type="button" class="btn-primary" data-modal-close="sek-modal-dok-summary">Tutup</button>'
    });
  }

  function toggleDokumenPortal(doc, btnEl) {
    var Core = getCore();
    var nextVal = !doc.Tampil_Portal;

    Core.withSubmitLock('toggle-dok:' + doc.ID_Dokumen, btnEl, function () {
      return Core.request('saveDokumen', {
        idDokumen: doc.ID_Dokumen,
        ID_Dokumen: doc.ID_Dokumen,
        tampilPortal: nextVal,
        Tampil_Portal: nextVal,
        togglePortalOnly: true
      }, { scope: SCOPE }).then(function (res) {
        if (handleAuthErrorIfNeeded(res)) return;
        if (!res || !res.ok) {
          toast((res && res.error && res.error.message) || 'Gagal mengubah status tayang Portal.', 'error');
          playSound('error');
          return;
        }
        doc.Tampil_Portal = nextVal;
        persistScopeCache();
        renderActiveTabContent();
        playSound('success');
        toast(nextVal ? 'Dokumen ditayangkan di Portal SIGMA.' : 'Dokumen disembunyikan dari Portal.', 'success');
        syncNow({ silent: true, force: true });
      });
    });
  }

  function deleteDokumenItem(doc, btnEl) {
    var Core = getCore();
    var Layout = getLayout();
    if (doc.Ref_ID) {
      toast('Dokumen hasil sinkronisasi Surat/Notulensi tidak dapat dihapus langsung dari sini.', 'warning');
      return;
    }

    Layout.confirmModal({
      title: 'Hapus Arsip Dokumen?',
      message: 'Dokumen "' + doc.Judul + '" akan dihapus dari daftar arsip. ' +
        (doc.Sumber_File === 'UPLOAD'
          ? 'Berkas unggahan di Google Drive akan dipindahkan ke Sampah.'
          : 'Tautan Google Drive eksternal tidak akan dihapus.'),
      confirmText: 'Ya, Hapus',
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      Core.withSubmitLock('del-dok:' + doc.ID_Dokumen, btnEl, function () {
        return Core.request('deleteDokumen', {
          idDokumen: doc.ID_Dokumen,
          ID_Dokumen: doc.ID_Dokumen
        }, { scope: SCOPE }).then(function (res) {
          if (handleAuthErrorIfNeeded(res)) return;
          if (!res || !res.ok) {
            toast((res && res.error && res.error.message) || 'Gagal menghapus dokumen.', 'error');
            playSound('error');
            return;
          }
          state.dokumen = state.dokumen.filter(function (x) { return x.ID_Dokumen !== doc.ID_Dokumen; });
          persistScopeCache();
          renderActiveTabContent();
          playSound('success');
          toast('Arsip dokumen berhasil dihapus.', 'success');
          syncNow({ silent: true, force: true });
        });
      });
    });
  }

  function readFileAsBase64Safe(file) {
    return new Promise(function (resolve, reject) {
      // Guard <= 3 MB ketat SEBELUM FileReader.readAsDataURL()
      if (!file) {
        reject(new Error('Berkas belum dipilih.'));
        return;
      }
      if (file.size > MAX_DOC_UPLOAD_BYTES) {
        reject(new Error('Ukuran berkas melebihi 3 MB (' + formatBytes(file.size) + '). Unggah ke Google Drive lalu gunakan mode Link Drive.'));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || '');
        var commaIdx = dataUrl.indexOf(',');
        var pureBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        resolve({
          base64: pureBase64,
          fileName: file.name || 'dokumen',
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

  function openDokumenModal(docOrNull) {
    var Core = getCore();
    var Layout = getLayout();
    var isEdit = !!(docOrNull && docOrNull.ID_Dokumen);
    var d = isEdit ? docOrNull : {
      ID_Dokumen: '',
      Kategori: 'Arsip Kesekretariatan',
      Judul: '',
      Deskripsi: '',
      Nama_Pembuat: (state.session && state.session.namaGelar) || '',
      No_WA_Pembuat: state.pengaturan.pjDokumenWa || '',
      ID_Guru_Pembuat: (state.session && state.session.uid) || '',
      Sumber_File: 'UPLOAD',
      File_ID_Drive: '',
      Tampil_Portal: true,
      Sumber_Modul: 'sekretaris'
    };

    var guruAktif = typeof Core.sortGuruAZ === 'function'
      ? Core.sortGuruAZ(state.guru.filter(function (g) { return g.Status_Aktif === 'AKTIF'; }))
      : state.guru.slice();

    var driveInitialUrl = d.Sumber_File === 'LINK_DRIVE' && d.File_ID_Drive && typeof Core.getDrivePreviewUrl === 'function'
      ? Core.getDrivePreviewUrl(d.File_ID_Drive)
      : '';

    Layout.openModal({
      id: 'sek-modal-dokumen',
      title: isEdit ? 'Edit Arsip Dokumen' : 'Tambah Arsip Dokumen',
      subtitle: 'Unggah berkas langsung (maks. 3 MB) atau tempel Link Google Drive untuk berkas besar.',
      size: 'lg',
      bodyHtml:
        '<form id="sek-form-dokumen" class="space-y-3.5" novalidate>' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
            '<div>' +
              '<label class="form-label" for="dok-kategori">Kategori <span class="text-rose-500">*</span></label>' +
              '<select id="dok-kategori" class="select-field">' +
                DOKUMEN_KATEGORI_LIST.map(function (kat) {
                  return '<option value="' + esc(kat) + '"' + (d.Kategori === kat ? ' selected' : '') + '>' + esc(kat) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label class="form-label" for="dok-sumber">Sumber Berkas <span class="text-rose-500">*</span></label>' +
              '<select id="dok-sumber" class="select-field">' +
                '<option value="UPLOAD"' + (d.Sumber_File === 'UPLOAD' ? ' selected' : '') + '>Upload File Langsung (&le; 3 MB)</option>' +
                '<option value="LINK_DRIVE"' + (d.Sumber_File === 'LINK_DRIVE' ? ' selected' : '') + '>Link Google Drive (&gt; 3 MB)</option>' +
                '<option value="TEKS_ARSIP"' + (d.Sumber_File === 'TEKS_ARSIP' ? ' selected' : '') + '>Ringkasan Teks Saja</option>' +
              '</select>' +
            '</div>' +
          '</div>' +

          '<div>' +
            '<label class="form-label" for="dok-judul">Judul Dokumen <span class="text-rose-500">*</span></label>' +
            '<input id="dok-judul" type="text" class="input-field" required maxlength="180" value="' + esc(d.Judul) + '" placeholder="Contoh: Program Kerja MGMP Matematika Rayon 2 Tahun 2026">' +
          '</div>' +

          '<div>' +
            '<label class="form-label" for="dok-deskripsi">Deskripsi / Ringkasan</label>' +
            '<textarea id="dok-deskripsi" rows="3" class="textarea-field" maxlength="3000" placeholder="Keterangan singkat isi dokumen (wajib diisi jika memilih Ringkasan Teks Saja)...">' + esc(d.Deskripsi) + '</textarea>' +
          '</div>' +

          '<div id="dok-upload-wrap" class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">' +
            '<label class="form-label" for="dok-file">Pilih Berkas (PDF, DOCX, XLSX, PPTX, Gambar — Maks. 3 MB)</label>' +
            '<input id="dok-file" type="file" class="input-field text-xs bg-white">' +
            '<p id="dok-file-hint" class="text-[11px] text-slate-500">' +
              (isEdit && d.File_ID_Drive ? 'Berkas lama sudah tersimpan di Drive. Biarkan kosong jika tidak ingin mengganti berkas.' : 'Berkas di atas 3 MB otomatis ditolak demi kuota gratis; gunakan opsi Link Google Drive.') +
            '</p>' +
          '</div>' +

          '<div id="dok-link-wrap" class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2 is-hidden">' +
            '<label class="form-label" for="dok-drive-url">Tautan Google Drive <span class="text-rose-500">*</span></label>' +
            '<input id="dok-drive-url" type="url" class="input-field bg-white" value="' + esc(driveInitialUrl) + '" placeholder="https://drive.google.com/file/d/.../view">' +
            '<p id="dok-drive-parsed" class="text-[11px] text-slate-500">Pastikan akses berbagi file di Google Drive diatur ke "Siapa saja yang memiliki link dapat melihat".</p>' +
          '</div>' +

          '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-3">' +
            '<div>' +
              '<label class="form-label" for="dok-guru-pick">Pilih Guru Pembuat (Isi Otomatis Nama &amp; WA)</label>' +
              '<select id="dok-guru-pick" class="select-field bg-white">' +
                '<option value="">-- Isi Manual / Pilih dari Daftar Guru --</option>' +
                guruAktif.map(function (g) {
                  return '<option value="' + esc(g.ID_Guru) + '"' + (d.ID_Guru_Pembuat === g.ID_Guru ? ' selected' : '') + '>' + esc(g.Nama_Gelar) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +
            '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
              '<div>' +
                '<label class="form-label" for="dok-pembuat-nama">Nama Pembuat <span class="text-rose-500">*</span></label>' +
                '<input id="dok-pembuat-nama" type="text" class="input-field bg-white" required value="' + esc(d.Nama_Pembuat) + '" placeholder="Nama Guru / Sekretaris">' +
              '</div>' +
              '<div>' +
                '<label class="form-label" for="dok-pembuat-wa">No. WhatsApp Pembuat <span class="text-rose-500">*</span></label>' +
                '<input id="dok-pembuat-wa" type="tel" class="input-field bg-white" required value="' + esc(d.No_WA_Pembuat) + '" placeholder="08xxxxxxxxxx">' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<label class="flex items-center gap-2.5 p-3 rounded-2xl bg-blue-50/70 border border-blue-200/80 cursor-pointer">' +
            '<input id="dok-tampil-portal" type="checkbox" class="w-4 h-4 accent-blue-600"' + (d.Tampil_Portal ? ' checked' : '') + '>' +
            '<span class="text-xs font-bold text-slate-800">Tampilkan langsung di halaman Dokumen Portal SIGMA</span>' +
          '</label>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="sek-modal-dokumen">Batal</button>' +
        '<button type="submit" form="sek-form-dokumen" id="btn-save-dokumen" class="btn-primary">' + (isEdit ? 'Simpan Perubahan' : 'Simpan Dokumen') + '</button>',
      onMount: function (el, mid) {
        var form = el.querySelector('#sek-form-dokumen');
        var saveBtn = el.querySelector('#btn-save-dokumen');
        var sumberSel = el.querySelector('#dok-sumber');
        var uploadWrap = el.querySelector('#dok-upload-wrap');
        var linkWrap = el.querySelector('#dok-link-wrap');
        var fileInput = el.querySelector('#dok-file');
        var fileHint = el.querySelector('#dok-file-hint');
        var driveUrlInput = el.querySelector('#dok-drive-url');
        var driveParsedHint = el.querySelector('#dok-drive-parsed');
        var guruPick = el.querySelector('#dok-guru-pick');
        var namaInput = el.querySelector('#dok-pembuat-nama');
        var waInput = el.querySelector('#dok-pembuat-wa');

        function syncSourceUI() {
          var mode = sumberSel.value;
          uploadWrap.classList.toggle('is-hidden', mode !== 'UPLOAD');
          linkWrap.classList.toggle('is-hidden', mode !== 'LINK_DRIVE');
        }
        syncSourceUI();
        sumberSel.addEventListener('change', syncSourceUI);

        // Validasi ukuran <= 3 MB seketika saat file dipilih (pra-FileReader)
        fileInput.addEventListener('change', function () {
          var file = fileInput.files && fileInput.files[0];
          if (!file) return;
          if (file.size > MAX_DOC_UPLOAD_BYTES) {
            toast('Ukuran berkas ' + formatBytes(file.size) + ' melebihi batas 3 MB. Gunakan mode Link Google Drive.', 'warning');
            fileInput.value = '';
            fileHint.textContent = 'Berkas ditolak (> 3 MB). Silakan pilih berkas <= 3 MB atau alihkan ke Link Google Drive.';
            fileHint.className = 'text-[11px] font-bold text-rose-600';
            return;
          }
          fileHint.textContent = 'Siap diunggah: ' + file.name + ' (' + formatBytes(file.size) + ')';
          fileHint.className = 'text-[11px] font-bold text-emerald-700';
        });

        driveUrlInput.addEventListener('input', function () {
          var fid = typeof Core.parseDriveFileId === 'function' ? Core.parseDriveFileId(driveUrlInput.value) : null;
          if (!driveUrlInput.value.trim()) {
            driveParsedHint.textContent = 'Tempel tautan berbagi Google Drive.';
            driveParsedHint.className = 'text-[11px] text-slate-500';
          } else if (fid) {
            driveParsedHint.textContent = 'ID Google Drive terdeteksi valid: ' + fid;
            driveParsedHint.className = 'text-[11px] font-bold text-emerald-700';
          } else {
            driveParsedHint.textContent = 'Format tautan Google Drive tidak valid. Pastikan memuat /d/FILE_ID atau ?id=FILE_ID.';
            driveParsedHint.className = 'text-[11px] font-bold text-rose-600';
          }
        });

        guruPick.addEventListener('change', function () {
          var gid = guruPick.value;
          var found = state.guru.find(function (x) { return x.ID_Guru === gid; });
          if (found) {
            namaInput.value = found.Nama_Gelar || '';
            if (found.No_WA) waInput.value = found.No_WA;
          }
        });

        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var kategori = el.querySelector('#dok-kategori').value;
          var sumberFile = sumberSel.value;
          var judul = el.querySelector('#dok-judul').value.trim();
          var deskripsi = el.querySelector('#dok-deskripsi').value.trim();
          var namaPembuat = namaInput.value.trim();
          var waPembuat = waInput.value.trim();
          var idGuruPembuat = guruPick.value.trim();
          var tampilPortal = !!el.querySelector('#dok-tampil-portal').checked;

          if (!judul) {
            toast('Judul dokumen wajib diisi.', 'warning');
            return;
          }
          if (!namaPembuat || !waPembuat) {
            toast('Nama Pembuat dan No. WhatsApp Pembuat wajib diisi.', 'warning');
            return;
          }
          if (typeof Core.formatWhatsAppUrl === 'function' && !Core.formatWhatsAppUrl(waPembuat)) {
            toast('Format No. WhatsApp Pembuat tidak valid (gunakan 08... atau 628...).', 'warning');
            return;
          }

          var fileIdDrive = d.File_ID_Drive || '';
          var selectedFile = fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;

          if (sumberFile === 'LINK_DRIVE') {
            var parsedId = typeof Core.parseDriveFileId === 'function' ? Core.parseDriveFileId(driveUrlInput.value) : null;
            if (!parsedId) {
              toast('Tautan Google Drive tidak valid. Pastikan URL memuat ID berkas Drive.', 'warning');
              return;
            }
            fileIdDrive = parsedId;
          } else if (sumberFile === 'UPLOAD') {
            if (!isEdit && !selectedFile) {
              toast('Silakan pilih berkas untuk diunggah (maks. 3 MB).', 'warning');
              return;
            }
            if (selectedFile && selectedFile.size > MAX_DOC_UPLOAD_BYTES) {
              toast('Ukuran berkas melebihi 3 MB. Gunakan mode Link Google Drive.', 'warning');
              return;
            }
          } else if (sumberFile === 'TEKS_ARSIP') {
            if (!deskripsi) {
              toast('Isi ringkasan teks pada kolom Deskripsi wajib diisi untuk arsip teks.', 'warning');
              return;
            }
            fileIdDrive = '';
          }

          Core.withSubmitLock('save-dokumen', saveBtn, function () {
            var readPromise = (sumberFile === 'UPLOAD' && selectedFile)
              ? readFileAsBase64Safe(selectedFile)
              : Promise.resolve(null);

            return readPromise.then(function (fileObj) {
              var payload = {
                idDokumen: d.ID_Dokumen || '',
                ID_Dokumen: d.ID_Dokumen || '',
                kategori: kategori,
                Kategori: kategori,
                judul: judul,
                Judul: judul,
                deskripsi: deskripsi,
                Deskripsi: deskripsi,
                namaPembuat: namaPembuat,
                Nama_Pembuat: namaPembuat,
                noWaPembuat: waPembuat,
                No_WA_Pembuat: waPembuat,
                idGuruPembuat: idGuruPembuat,
                ID_Guru_Pembuat: idGuruPembuat,
                sumberFile: sumberFile,
                Sumber_File: sumberFile,
                fileIdDrive: fileIdDrive,
                File_ID_Drive: fileIdDrive,
                tampilPortal: tampilPortal,
                Tampil_Portal: tampilPortal,
                sumberModul: d.Sumber_Modul || 'sekretaris',
                Sumber_Modul: d.Sumber_Modul || 'sekretaris'
              };

              if (fileObj) {
                payload.fileBase64 = fileObj.base64;
                payload.fileName = typeof Core.sanitizeFileName === 'function'
                  ? Core.sanitizeFileName(fileObj.fileName)
                  : fileObj.fileName;
                payload.mimeType = fileObj.mimeType;
                payload.fileSize = fileObj.fileSize;
              }

              return Core.request('saveDokumen', payload, { scope: SCOPE, noRetry: !!fileObj })
                .then(function (res) {
                  // Bersihkan referensi Base64 segera pasca-fetch agar hemat RAM HP
                  payload.fileBase64 = null;
                  if (fileObj) fileObj.base64 = null;

                  if (handleAuthErrorIfNeeded(res)) return;
                  if (!res || !res.ok) {
                    toast((res && res.error && res.error.message) || 'Gagal menyimpan arsip dokumen.', 'error');
                    playSound('error');
                    return;
                  }

                  var savedRaw = (res.data && (res.data.dokumen || res.data.record || res.data)) || payload;
                  var saved = normalizeDokumen(savedRaw);
                  if (!saved.ID_Dokumen) saved.ID_Dokumen = d.ID_Dokumen || ('DK-' + Date.now());

                  var idx = state.dokumen.findIndex(function (x) { return x.ID_Dokumen === saved.ID_Dokumen; });
                  if (idx >= 0) state.dokumen[idx] = saved;
                  else state.dokumen.unshift(saved);

                  persistScopeCache();
                  Layout.closeModal(mid);
                  renderActiveTabContent();
                  playSound('success');
                  toast(isEdit ? 'Arsip dokumen diperbarui.' : 'Arsip dokumen berhasil disimpan.', 'success');
                  syncNow({ silent: true, force: true });
                })
                .catch(function (err) {
                  payload.fileBase64 = null;
                  if (fileObj) fileObj.base64 = null;
                  toast((err && err.message) || 'Gagal mengunggah dokumen.', 'error');
                  playSound('error');
                });
            }, function (fileErr) {
              toast((fileErr && fileErr.message) || 'Gagal membaca berkas.', 'warning');
            });
          });
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 9. BOOTSTRAP HALAMAN (DOMContentLoaded) & CLEANUP pagehide
   * ------------------------------------------------------------------------ */
  function readInitialTabFromUrl() {
    try {
      var params = new URLSearchParams(global.location.search);
      var t = String(params.get('tab') || '').toLowerCase();
      if (ALLOWED_TABS.indexOf(t) !== -1) return t;
    } catch (_) {}
    return 'surat';
  }

  function cleanupResources() {
    var overlay = document.getElementById('ss-scanner-overlay');
    if (overlay) {
      var closeBtn = overlay.querySelector('[data-scan-close]');
      if (closeBtn) closeBtn.click();
    }
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;

    var Core = getCore();
    var Layout = getLayout();

    state.activeTab = readInitialTabFromUrl();

    if (typeof Layout.initShell === 'function') {
      Layout.initShell({
        pageId: 'sekretaris',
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

    // Monitor Wall-Clock Idle Lock 5 menit sebelum render
    if (typeof Core.onIdleLock === 'function') {
      Core.onIdleLock(function (info) {
        if (!info || info.scope !== SCOPE) return;
        cleanupResources();
        if (typeof Layout.closeAllModals === 'function') Layout.closeAllModals();
        state.session = null;
        state.idleLocked = true;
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

    global.addEventListener('pagehide', cleanupResources);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') cleanupResources();
    });

    state.session = typeof Core.getSession === 'function' ? Core.getSession(SCOPE) : null;

    if (state.session && state.session.token) {
      enterWorkspace({ skipInitialFetch: false });
    } else {
      renderShellForLoggedOut();
      loadPublicAndRenderLogin();
    }
  }

  document.addEventListener('DOMContentLoaded', init);

  global.SekretarisAdmin = {
    init: init,
    switchTab: switchTab,
    syncNow: syncNow,
    logout: logout,
    getState: function () { return state; },
    openPesanModal: openPesanModal,
    openGuruModal: openGuruModal,
    openDokumenModal: openDokumenModal,
    openLainnyaSheet: openLainnyaSheet
  };
})(window);