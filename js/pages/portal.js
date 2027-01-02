/* ==========================================================================
 * SIGMA R-2 — Pengendali Halaman Portal SIGMA (portal.html)
 * Layanan Guru Rayon 2 | Kontrak: AppCore, AppLayout & AppExportDoc
 * Fitur:
 * 1. Login 4 Digit Kode_Unik_Portal (includeBootstrap: true) + Idle Lock 5 mnt
 * 2. Tab Portal: Selamat Datang ! + 1 baris Bapak/Ibu [Nama] (fitTextOneLine),
 *    Progress Ring clamp [0,100], Papan Informasi (INFO + SARAN terpublikasi),
 *    Kotak Saran via sync_queue (requiredScope + actorUid), 10 Riwayat Kunjungan
 * 3. Tab Dokumen: 3 Filter + Dual Pratinjau/Unduh & Baca Ringkasan TEKS_ARSIP
 * 4. Tab Keuangan: Transparansi Saldo, Status Iuran Lunas/Belum Lunas, 10 Transaksi
 * 5. Tab Kehadiran: Riwayat Pribadi, Cetak .pdf/.docx Resmi & Leaderboard Top 5 (MENIT)
 * 6. Footer Penanggung Jawab (PJ) 1 Baris di seluruh 4 tab Portal
 * ========================================================================== */

(function (global) {
  'use strict';

  var SCOPE = 'portal';
  var MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  var state = {
    activeTab: 'portal',
    systemActivated: true,
    session: null,
    isSyncing: false,
    visitedTabs: {},

    publicAssets: {},
    protectedAssets: {},
    settings: {},

    guruPublicList: [],
    guruProfile: null,
    pesanList: [],
    kunjunganList: [],
    dokumenList: [],
    keuanganSummary: null,
    transaksiList: [],
    iuranStatus: null,
    iuranBulanMap: {},
    kegiatanList: [],
    kehadiranList: [],
    leaderboardServer: null,

    // Filter Tab Dokumen: pencarian bebas + slider 3 kategori (Perangkat Ajar/Bank Soal/Dokumen)
    dokSearch: '',
    dokKategori: 'ALL'
  };

  function Core() { return global.AppCore; }
  function Layout() { return global.AppLayout; }
  function ExportDoc() { return global.AppExportDoc; }

  /* ------------------------------------------------------------------------
   * 1. HELPER UMUM, FIELD KANONIS & NORMALISASI WA
   * ------------------------------------------------------------------------ */
  function getField(obj, keys, fallback) {
    if (!obj || typeof obj !== 'object') return fallback !== undefined ? fallback : '';
    for (var i = 0; i < keys.length; i++) {
      var val = obj[keys[i]];
      if (val !== undefined && val !== null && String(val).trim() !== '') return val;
    }
    return fallback !== undefined ? fallback : '';
  }

  /* Klasifikasi 3 kategori slider Tab Dokumen berdasarkan nilai Kategori bebas
   * yang diinput Sekretaris, agar filter tetap bermakna walau label aslinya beragam. */
  function classifyDokumenBucket(kategoriRaw) {
    var k = String(kategoriRaw || '').toLowerCase();
    if (k.indexOf('soal') !== -1 || k.indexOf('ujian') !== -1 || k.indexOf('tes') !== -1 || k.indexOf('evaluasi') !== -1) {
      return 'BANK_SOAL';
    }
    if (k.indexOf('ajar') !== -1 || k.indexOf('rpp') !== -1 || k.indexOf('modul') !== -1 || k.indexOf('silabus') !== -1 || k.indexOf('materi') !== -1 || k.indexOf('media') !== -1) {
      return 'PERANGKAT_AJAR';
    }
    return 'DOKUMEN';
  }

  function getSetting(key, fallback) {
    if (state.settings && state.settings[key] !== undefined && state.settings[key] !== null && state.settings[key] !== '') {
      return state.settings[key];
    }
    return fallback !== undefined ? fallback : '';
  }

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

  function getMergedAssets() {
    return Object.assign({}, state.publicAssets || {}, state.protectedAssets || {});
  }

  function getCurrentGuruId() {
    if (state.guruProfile) {
      var pid = getField(state.guruProfile, ['ID_Guru', 'idGuru', 'uid'], '');
      if (pid) return String(pid);
    }
    if (state.session) {
      return String(state.session.uid || (state.session.user && (state.session.user.idGuru || state.session.user.ID_Guru)) || '');
    }
    return '';
  }

  function getCurrentGuruName() {
    var src = state.guruProfile || (state.session && state.session.user) || {};
    return String(getField(src, ['Nama_Gelar', 'namaGelar', 'nama'], 'Guru SIGMA R-2')).trim();
  }

  function getCurrentGuruSapaan() {
    var src = state.guruProfile || (state.session && state.session.user) || {};
    var jk = String(getField(src, ['Jenis_Kelamin', 'jenisKelamin', 'jk'], '')).trim().toUpperCase();
    var prefix = jk === 'L' ? 'Bapak' : (jk === 'P' ? 'Ibu' : 'Bapak/Ibu');
    return prefix + ' ' + getCurrentGuruName();
  }

  function formatWaHref(rawPhone, text) {
    var digits = String(rawPhone || '').replace(/\D+/g, '');
    if (!digits) return '';
    if (digits.indexOf('0') === 0) digits = '62' + digits.slice(1);
    else if (digits.indexOf('8') === 0) digits = '62' + digits;
    var url = 'https://wa.me/' + digits;
    if (text) url += '?text=' + encodeURIComponent(text);
    return url;
  }

  function buildDrivePreviewUrl(doc) {
    var explicit = String(getField(doc, ['URL_Preview', 'urlPreview', 'previewUrl'], '')).trim();
    if (explicit) return explicit;
    var fid = String(getField(doc, ['File_ID', 'fileId', 'driveFileId'], '')).trim();
    if (fid) return 'https://drive.google.com/file/d/' + encodeURIComponent(fid) + '/preview';
    var url = String(getField(doc, ['URL_File', 'urlFile', 'link'], '')).trim();
    return url;
  }

  function buildDriveDownloadUrl(doc) {
    var explicit = String(getField(doc, ['URL_Download', 'urlDownload', 'downloadUrl'], '')).trim();
    if (explicit) return explicit;
    var fid = String(getField(doc, ['File_ID', 'fileId', 'driveFileId'], '')).trim();
    if (fid) return 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(fid);
    var url = String(getField(doc, ['URL_File', 'urlFile', 'link'], '')).trim();
    return url;
  }

  /* ------------------------------------------------------------------------
   * 2. HITUNG KEHADIRAN, PROGRESS RING, IURAN & LEADERBOARD TOP 5 (MENIT)
   * ------------------------------------------------------------------------ */
  function getPersonalAttendanceStats() {
    var c = Core();
    var myId = getCurrentGuruId();
    var kegMap = {};
    var validKegiatan = [];

    for (var i = 0; i < state.kegiatanList.length; i++) {
      var k = state.kegiatanList[i];
      var st = String(getField(k, ['Status_Kegiatan', 'statusKegiatan'], 'AKTIF')).toUpperCase();
      if (st === 'ARSIP') continue;
      var kid = String(getField(k, ['ID_Kegiatan', 'idKegiatan'], ''));
      if (kid) {
        kegMap[kid] = k;
        validKegiatan.push(k);
      }
    }

    var myRows = state.kehadiranList.filter(function (row) {
      var gid = String(getField(row, ['ID_Guru', 'idGuru'], ''));
      return !myId || gid === myId;
    });

    var hadirCount = 0;
    var izinSakitCount = 0;
    var byKegId = {};

    for (var j = 0; j < myRows.length; j++) {
      var r = myRows[j];
      var rkId = String(getField(r, ['ID_Kegiatan', 'idKegiatan'], ''));
      if (rkId) byKegId[rkId] = r;
      var status = String(getField(r, ['Status_Hadir', 'statusHadir', 'status'], 'HADIR')).toUpperCase();
      if (status === 'HADIR' || status === 'TEPAT WAKTU' || status === 'TERLAMBAT') hadirCount++;
      else if (status === 'IZIN' || status === 'SAKIT') izinSakitCount++;
    }

    var totalKegiatan = Math.max(validKegiatan.length, myRows.length);
    var rawPct = totalKegiatan > 0 ? Math.round((hadirCount / totalKegiatan) * 100) : 0;
    var pct = c.clamp(rawPct, 0, 100);

    // Susun riwayat gabungan urut terbaru
    var history = [];
    if (validKegiatan.length > 0) {
      var sortedKeg = validKegiatan.slice().sort(function (a, b) {
        return String(getField(b, ['Mulai_WIB', 'mulaiWIB'], '')).localeCompare(String(getField(a, ['Mulai_WIB', 'mulaiWIB'], '')));
      });
      for (var m = 0; m < sortedKeg.length; m++) {
        var kg = sortedKeg[m];
        var idK = String(getField(kg, ['ID_Kegiatan', 'idKegiatan'], ''));
        var rec = byKegId[idK] || null;
        history.push({
          idKegiatan: idK,
          namaKegiatan: getField(kg, ['Nama_Kegiatan', 'namaKegiatan'], 'Kegiatan'),
          mulaiWIB: getField(kg, ['Mulai_WIB', 'mulaiWIB'], ''),
          tempat: getField(kg, ['Tempat', 'tempat'], '-'),
          status: rec ? String(getField(rec, ['Status_Hadir', 'statusHadir', 'status'], 'HADIR')).toUpperCase() : 'TIDAK HADIR',
          waktuHadir: rec ? getField(rec, ['Waktu_WIB', 'waktuWIB', 'Waktu_Presensi_WIB'], '') : '',
          selisihMenit: rec ? computeDiffMinutes(rec, kg) : null,
          keterangan: rec ? getField(rec, ['Keterangan', 'keterangan'], '') : ''
        });
      }
    } else {
      history = myRows.map(function (rec) {
        return {
          idKegiatan: getField(rec, ['ID_Kegiatan', 'idKegiatan'], ''),
          namaKegiatan: getField(rec, ['Nama_Kegiatan', 'namaKegiatan'], 'Kegiatan MGMP'),
          mulaiWIB: getField(rec, ['Mulai_WIB', 'mulaiWIB'], ''),
          tempat: getField(rec, ['Tempat', 'tempat'], '-'),
          status: String(getField(rec, ['Status_Hadir', 'statusHadir', 'status'], 'HADIR')).toUpperCase(),
          waktuHadir: getField(rec, ['Waktu_WIB', 'waktuWIB', 'Waktu_Presensi_WIB'], ''),
          selisihMenit: computeDiffMinutes(rec, null),
          keterangan: getField(rec, ['Keterangan', 'keterangan'], '')
        };
      });
    }

    return {
      hadir: hadirCount,
      izinSakit: izinSakitCount,
      total: totalKegiatan,
      pct: pct,
      history: history
    };
  }

  function computeDiffMinutes(rec, keg) {
    var c = Core();
    var explicit = getField(rec, ['Selisih_Menit', 'selisihMenit', 'menitLebihAwal', 'Menit'], '');
    if (explicit !== '' && Number.isFinite(Number(explicit))) {
      return Math.round(Number(explicit));
    }
    var waktuStr = getField(rec, ['Waktu_WIB', 'waktuWIB', 'Waktu_Presensi_WIB'], '');
    var mulaiStr = keg ? getField(keg, ['Mulai_WIB', 'mulaiWIB'], '') : getField(rec, ['Mulai_WIB', 'mulaiWIB'], '');
    if (!waktuStr || !mulaiStr) return null;
    var tHadir = c.parseWibDateTimeToMs(waktuStr);
    var tMulai = c.parseWibDateTimeToMs(mulaiStr);
    if (!Number.isFinite(tHadir) || !Number.isFinite(tMulai)) return null;
    return Math.round((tHadir - tMulai) / 60000);
  }

  function getLeaderboardTop5() {
    var c = Core();
    // Prioritaskan data leaderboard matang dari server GAS jika tersedia
    if (Array.isArray(state.leaderboardServer) && state.leaderboardServer.length > 0) {
      return state.leaderboardServer.slice(0, 5).map(function (item, idx) {
        var menitVal = c.parseSheetNumber(
          getField(item, ['rataMenit', 'Rata_Menit', 'selisihMenit', 'totalMenit', 'skorMenit', 'menit'], 0),
          0
        );
        return {
          rank: idx + 1,
          nama: getField(item, ['namaGelar', 'Nama_Gelar', 'nama'], 'Guru'),
          sekolah: getField(item, ['asalSekolah', 'Asal_Sekolah', 'sekolah'], ''),
          hadirCount: c.parseSheetNumber(getField(item, ['jumlahHadir', 'hadirCount', 'totalHadir', 'hadir'], 0), 0),
          menit: Math.round(menitVal),
          labelMenit: formatMenitLabel(Math.round(menitVal))
        };
      });
    }

    // Fallback deterministik dari kehadiranList bila seluruh daftar tersedia
    var kegById = {};
    for (var k = 0; k < state.kegiatanList.length; k++) {
      var kid = String(getField(state.kegiatanList[k], ['ID_Kegiatan', 'idKegiatan'], ''));
      if (kid) kegById[kid] = state.kegiatanList[k];
    }

    var map = {};
    for (var i = 0; i < state.kehadiranList.length; i++) {
      var r = state.kehadiranList[i];
      var st = String(getField(r, ['Status_Hadir', 'statusHadir', 'status'], 'HADIR')).toUpperCase();
      if (st !== 'HADIR' && st !== 'TEPAT WAKTU' && st !== 'TERLAMBAT') continue;
      var gid = String(getField(r, ['ID_Guru', 'idGuru'], ''));
      var nm = getField(r, ['Nama_Gelar', 'namaGelar', 'Nama_Guru'], '');
      if (!gid && !nm) continue;
      var key = gid || nm;
      if (!map[key]) {
        map[key] = {
          nama: nm || 'Guru',
          sekolah: getField(r, ['Asal_Sekolah', 'asalSekolah'], ''),
          hadirCount: 0,
          sumMenit: 0,
          countedMenit: 0
        };
      }
      map[key].hadirCount += 1;
      var diff = computeDiffMinutes(r, kegById[String(getField(r, ['ID_Kegiatan', 'idKegiatan'], ''))] || null);
      if (diff !== null && Number.isFinite(diff)) {
        map[key].sumMenit += diff;
        map[key].countedMenit += 1;
      }
    }

    var arr = Object.keys(map).map(function (key) {
      var item = map[key];
      var avg = item.countedMenit > 0 ? Math.round(item.sumMenit / item.countedMenit) : 0;
      return {
        nama: item.nama,
        sekolah: item.sekolah,
        hadirCount: item.hadirCount,
        menit: avg,
        labelMenit: formatMenitLabel(avg)
      };
    });

    arr.sort(function (a, b) {
      if (b.hadirCount !== a.hadirCount) return b.hadirCount - a.hadirCount;
      return a.menit - b.menit; // Lebih kecil / lebih awal lebih unggul
    });

    return arr.slice(0, 5).map(function (it, idx) {
      it.rank = idx + 1;
      return it;
    });
  }

  function formatMenitLabel(menit) {
    if (!Number.isFinite(menit)) return '0 MENIT';
    if (menit < 0) return Math.abs(menit) + ' MENIT lebih awal';
    if (menit === 0) return '0 MENIT (Tepat Waktu)';
    return '+' + menit + ' MENIT';
  }

  function getPersonalIuranInfo() {
    var c = Core();
    var nowParts = c.getWibNowParts();
    var curYm = nowParts.ym;
    var status = '';
    var tunggakanBulan = 0;

    if (state.iuranStatus && typeof state.iuranStatus === 'object') {
      status = String(getField(state.iuranStatus, ['status', 'Status_Iuran', 'label'], '')).toUpperCase();
      tunggakanBulan = c.parseSheetNumber(getField(state.iuranStatus, ['tunggakanBulan', 'jumlahTunggakan'], 0), 0);
    } else if (typeof state.iuranStatus === 'string') {
      status = state.iuranStatus.toUpperCase();
    }

    if (!status) {
      var mulaiKas = String(getField(state.guruProfile || {}, ['Mulai_Kas', 'mulaiKas'], '')).trim();
      if (mulaiKas && curYm < mulaiKas) {
        status = 'BELUM WAJIB';
      } else if (state.iuranBulanMap && state.iuranBulanMap[curYm]) {
        status = 'LUNAS';
      } else {
        status = 'BELUM LUNAS';
      }
    }

    var badgeClass = status === 'LUNAS'
      ? 'badge-emerald'
      : (status === 'BELUM WAJIB' ? 'badge-blue' : 'badge-rose');

    return {
      status: status,
      badgeClass: badgeClass,
      tunggakanBulan: tunggakanBulan,
      nominalBulanan: c.parseSheetNumber(getSetting('nominalIuranKas', getSetting('nominalKasBulanan', 20000)), 20000),
      curYm: curYm
    };
  }

  /* ------------------------------------------------------------------------
   * 3. SHELL, NAVIGASI 5 SLOT & FOOTER PJ 1 BARIS
   * ------------------------------------------------------------------------ */
  function getNavItems() {
    if (!state.session) {
      return [
        { key: 'portal', label: 'Portal', icon: 'portal', onClick: function () { renderLoginView(false); } },
        { key: 'home', label: 'Home', icon: 'home', href: './index.html' }
      ];
    }
    return [
      { key: 'portal', label: 'Portal', icon: 'portal', onClick: function () { switchTab('portal'); } },
      { key: 'dokumen', label: 'Dokumen', icon: 'book', onClick: function () { switchTab('dokumen'); } },
      { key: 'keuangan', label: 'Keuangan', icon: 'wallet', onClick: function () { switchTab('keuangan'); } },
      { key: 'kehadiran', label: 'Kehadiran', icon: 'calendar', onClick: function () { switchTab('kehadiran'); } },
      { key: 'home', label: 'Home', icon: 'home', href: './index.html' }
    ];
  }

  function buildSidebarFooterHtml() {
    var c = Core();
    var l = Layout();
    if (!state.session) {
      return '<div class="px-3 py-2 text-[11px] text-slate-400 border-t border-slate-800/80">SIGMA R-2 v.' + c.escapeHtml(c.APP_CLIENT_VERSION) + '</div>';
    }
    var nama = getCurrentGuruName();
    return (
      '<div class="flex flex-col gap-2 pt-2 border-t border-slate-800/80">' +
        '<div class="px-2 text-[11px] text-slate-300 truncate" title="' + c.escapeHtml(nama) + '">' + c.escapeHtml(nama) + '</div>' +
        '<button type="button" id="sidebar-portal-sync" class="w-full btn-primary py-2 text-xs inline-flex items-center justify-center gap-1.5">' +
          l.getIcon('sync', 15) + '<span>Sinkron Data</span>' +
        '</button>' +
        '<button type="button" id="sidebar-portal-logout" class="w-full btn-ghost text-slate-300 hover:text-white py-2 text-xs inline-flex items-center justify-center gap-1.5">' +
          l.getIcon('logout', 15) + '<span>Keluar Portal</span>' +
        '</button>' +
      '</div>'
    );
  }

  function syncShellUi() {
    var c = Core();
    var l = Layout();
    var logoSrc = c.getAssetOrDefault(getMergedAssets(), 'logoSigma');

    l.initShell({
      pageId: 'portal',
      scope: SCOPE,
      logoSrc: logoSrc,
      headerAction: state.session
        ? { icon: 'sync', label: 'Sinkron Data', onClick: handleManualSync }
        : { icon: 'home', label: 'Beranda', href: './index.html' },
      navItems: getNavItems(),
      activeNavKey: state.activeTab,
      sidebarFooterHtml: buildSidebarFooterHtml(),
      onManualSync: handleManualSync,
      showSplash: false
    });

    if (typeof l.renderSystemBanners === 'function') {
      l.renderSystemBanners();
    }

    var syncBtn = document.getElementById('sidebar-portal-sync');
    if (syncBtn) syncBtn.addEventListener('click', handleManualSync);
    var outBtn = document.getElementById('sidebar-portal-logout');
    if (outBtn) outBtn.addEventListener('click', handleLogout);
  }

  function renderPjFooterBar(tabKey) {
    var c = Core();
    var map = {
      portal: { label: 'PJ Portal', namaKey: 'pjPortalNama', waKey: 'pjPortalWa' },
      dokumen: { label: 'PJ Dokumen', namaKey: 'pjDokumenNama', waKey: 'pjDokumenWa' },
      keuangan: { label: 'PJ Keuangan', namaKey: 'pjKeuanganNama', waKey: 'pjKeuanganWa' },
      kehadiran: { label: 'PJ Kehadiran', namaKey: 'pjKehadiranNama', waKey: 'pjKehadiranWa' }
    };
    var cfg = map[tabKey] || map.portal;
    var nama = String(getSetting(cfg.namaKey, 'Pengurus SIGMA R-2')).trim();
    var wa = String(getSetting(cfg.waKey, '')).trim();
    var waUrl = formatWaHref(wa, 'Halo ' + nama + ', saya ' + getCurrentGuruName() + ' dari Portal SIGMA R-2.');

    return (
      '<footer class="rounded-2xl bg-white border border-slate-200/80 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs shadow-sm">' +
        '<div class="min-w-0 truncate text-slate-600">' +
          '<span class="font-bold text-slate-800">' + c.escapeHtml(cfg.label) + ':</span> ' +
          '<span>' + c.escapeHtml(nama) + '</span>' +
        '</div>' +
        (waUrl
          ? '<a href="' + c.escapeHtml(waUrl) + '" target="_blank" rel="noopener noreferrer" class="shrink-0 inline-flex items-center gap-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-bold transition">Hubungi WA</a>'
          : '<span class="shrink-0 text-[11px] text-slate-400">Kontak belum diatur</span>') +
      '</footer>'
    );
  }

  /* ------------------------------------------------------------------------
   * 4. LOG KUNJUNGAN & OFFLINE SYNC QUEUE (requiredScope + actorUid)
   * ------------------------------------------------------------------------ */
  function recordPageVisit(tabKey) {
    var c = Core();
    if (!state.session || state.visitedTabs[tabKey]) return;
    state.visitedTabs[tabKey] = true;

    var payload = {
      halamanModul: tabKey,
      idGuru: getCurrentGuruId(),
      namaGelar: getCurrentGuruName()
    };

    if (global.navigator && global.navigator.onLine === false) {
      enqueuePortalAction('logKunjungan', payload);
      return;
    }

    c.request('logKunjungan', payload, { scope: SCOPE, timeoutMs: 15000, silent: true })
      .then(function (res) {
        if (res && res.ok && res.data && Array.isArray(res.data.kunjungan)) {
          state.kunjunganList = res.data.kunjungan;
        }
      })
      .catch(function () {
        enqueuePortalAction('logKunjungan', payload);
      });
  }

  function enqueuePortalAction(action, payload) {
    var c = Core();
    if (typeof c.enqueueSync !== 'function') return Promise.resolve(false);
    return c.enqueueSync({
      action: action,
      payload: payload,
      requiredScope: SCOPE,
      actorUid: getCurrentGuruId()
    });
  }

  function flushPortalQueue() {
    var c = Core();
    if (!state.session || typeof c.flushSyncQueue !== 'function') return Promise.resolve();
    return c.flushSyncQueue(SCOPE).catch(function () {});
  }

  function handleLogout() {
    var c = Core();
    c.clearSession(SCOPE);
    state.session = null;
    state.guruProfile = null;
    state.visitedTabs = {};
    state.protectedAssets = {};
    c.showToast('Anda telah keluar dari Portal SIGMA.', 'info', 2500);
    syncShellUi();
    renderLoginView(false);
  }

  function switchTab(tabKey) {
    var allowed = { portal: true, dokumen: true, keuangan: true, kehadiran: true };
    state.activeTab = allowed[tabKey] ? tabKey : 'portal';
    Layout().setNavItems(getNavItems(), state.activeTab);
    renderActiveTab();
    recordPageVisit(state.activeTab);
  }

  /* ------------------------------------------------------------------------
   * 5. BOOTSTRAP DATA & GERBANG LOGIN 4 DIGIT PORTAL
   * ------------------------------------------------------------------------ */
  function applyPublicBootstrap(res) {
    var c = Core();
    var d = (res && res.data && typeof res.data === 'object') ? res.data : (res || {});
    if (d.systemActivated !== undefined) state.systemActivated = c.toBool(d.systemActivated);
    else if (d.SYSTEM_ACTIVATED !== undefined) state.systemActivated = c.toBool(d.SYSTEM_ACTIVATED);

    if (d.publicAssets && typeof d.publicAssets === 'object') {
      state.publicAssets = Object.assign({}, state.publicAssets, d.publicAssets);
    }
    var gList = d.guruList || d.guruPublicList || d.dataGuru || [];
    if (Array.isArray(gList)) {
      state.guruPublicList = c.sortGuruAZ(gList);
    }
  }

  function applyScopeBootstrap(res) {
    var c = Core();
    var d = (res && res.data && typeof res.data === 'object') ? res.data : (res || {});
    if (d.systemActivated !== undefined) state.systemActivated = c.toBool(d.systemActivated);

    if (d.publicAssets && typeof d.publicAssets === 'object') {
      state.publicAssets = Object.assign({}, state.publicAssets, d.publicAssets);
    }
    if (d.protectedAssets && typeof d.protectedAssets === 'object') {
      state.protectedAssets = Object.assign({}, state.protectedAssets, d.protectedAssets);
    }
    if (d.settings || d.pengaturan) {
      state.settings = Object.assign({}, state.settings, normalizeSettingsMap(d.settings || d.pengaturan));
    }
    if (d.me || d.guruProfile || d.profile || d.user) {
      state.guruProfile = Object.assign({}, state.guruProfile || {}, d.me || d.guruProfile || d.profile || d.user);
    }
    if (Array.isArray(d.pesan) || Array.isArray(d.pesanList)) {
      state.pesanList = d.pesan || d.pesanList || [];
    }
    if (Array.isArray(d.kunjungan) || Array.isArray(d.kunjunganList)) {
      state.kunjunganList = d.kunjungan || d.kunjunganList || [];
    }
    if (Array.isArray(d.dokumen) || Array.isArray(d.pustaka) || Array.isArray(d.pustakaList)) {
      state.dokumenList = d.dokumen || d.pustaka || d.pustakaList || [];
    }
    if (d.keuanganSummary || d.ringkasanKas) {
      state.keuanganSummary = d.keuanganSummary || d.ringkasanKas;
    }
    if (Array.isArray(d.transaksi) || Array.isArray(d.keuangan) || Array.isArray(d.transaksiList)) {
      state.transaksiList = d.transaksi || d.keuangan || d.transaksiList || [];
    }
    if (d.iuranStatus !== undefined) state.iuranStatus = d.iuranStatus;
    if (d.iuranBulanMap && typeof d.iuranBulanMap === 'object') {
      state.iuranBulanMap = d.iuranBulanMap;
    } else if (Array.isArray(d.kasIuran)) {
      var bm = {};
      var myId = getCurrentGuruId();
      for (var i = 0; i < d.kasIuran.length; i++) {
        var row = d.kasIuran[i];
        var gid = String(getField(row, ['ID_Guru', 'idGuru'], ''));
        if (!myId || gid === myId) {
          var bln = String(getField(row, ['Periode_YM', 'periodeYm', 'Bulan_YM', 'bulan'], ''));
          var st = String(getField(row, ['Status', 'status'], 'LUNAS')).toUpperCase();
          if (bln && (st === 'LUNAS' || st === 'BAYAR' || st === 'PAID')) bm[bln] = true;
        }
      }
      state.iuranBulanMap = bm;
    }

    if (Array.isArray(d.kegiatan) || Array.isArray(d.kegiatanList)) {
      state.kegiatanList = d.kegiatan || d.kegiatanList || [];
    }
    if (Array.isArray(d.kehadiran) || Array.isArray(d.kehadiranList)) {
      state.kehadiranList = d.kehadiran || d.kehadiranList || [];
    }
    if (Array.isArray(d.leaderboard) || Array.isArray(d.leaderboardTop5)) {
      state.leaderboardServer = d.leaderboard || d.leaderboardTop5;
    }

    Layout().updateHeaderLogo(c.getAssetOrDefault(getMergedAssets(), 'logoSigma'));
  }

  function renderLockedSystemView() {
    var main = document.getElementById('app-main');
    if (!main) return;
    main.innerHTML =
      '<div class="max-w-lg mx-auto mt-6 card-soft rounded-3xl bg-white border border-amber-200 p-6 text-center shadow-sm">' +
        '<span class="badge badge-amber text-xs font-bold">Sistem Terkunci</span>' +
        '<h1 class="text-lg font-extrabold text-slate-900 mt-2">Portal SIGMA Belum Diaktifkan</h1>' +
        '<p class="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">Sistem belum diaktifkan oleh Ketua di menu Pengaturan. Silakan hubungi pengurus MGMP Matematika Rayon 2.</p>' +
        '<div class="mt-4"><a href="./index.html" class="btn-primary inline-flex items-center justify-center px-4 py-2 text-xs">Kembali ke Beranda</a></div>' +
      '</div>';
  }

  function renderLoginView(idleLocked) {
    var c = Core();
    var l = Layout();
    var main = document.getElementById('app-main');
    if (!main) return;

    if (!state.systemActivated) {
      renderLockedSystemView();
      return;
    }

    l.renderLoginGate(main, {
      scope: SCOPE,
      title: 'Portal SIGMA — Akses Guru',
      subtitle: 'Papan Informasi, Dokumen, Transparansi Keuangan & Rekap Kehadiran',
      userLabel: 'Pilih Nama Guru (A–Z)',
      secretLabel: 'Kode Unik Portal (4 Digit)',
      secretPlaceholder: 'Masukkan 4 digit kode unik...',
      numericOnly: true,
      maxLength: 4,
      hideUserSelect: state.guruPublicList.length === 0,
      users: state.guruPublicList,
      showJabatan: false,
      helperNote: 'Kode Unik 4 digit diperoleh dari Bendahara/Pengurus setelah memenuhi syarat iuran kas bulanan. Salah 5× akan mengunci akses sementara 15 menit.',
      idleLocked: !!idleLocked,
      icon: 'portal',
      submitLabel: 'Masuk Portal SIGMA',
      onSubmit: function (creds) {
        var idGuru = creds && (creds.idGuru || creds.uid || '');
        var kode = String((creds && (creds.secret || creds.kodePortal)) || '').replace(/\D+/g, '').slice(0, 4);

        if (state.guruPublicList.length > 0 && !idGuru) {
          c.showToast('Pilih nama Anda pada daftar guru terlebih dahulu.', 'warning');
          return Promise.resolve(false);
        }
        if (kode.length !== 4) {
          c.showToast('Masukkan tepat 4 digit Kode Unik Portal.', 'warning');
          return Promise.resolve(false);
        }

        return c.request('portalLogin', {
          scope: SCOPE,
          idGuru: idGuru,
          kodePortal: kode,
          kodeUnik: kode,
          includeBootstrap: true
        }, { scope: SCOPE, token: '', timeoutMs: 35000, noRetry: true }).then(function (res) {
          if (!res || !res.ok || !res.data) {
            var msg = (res && res.error && res.error.message) || 'Kode Unik Portal tidak sesuai atau akses belum memenuhi syarat kas.';
            c.showToast(msg, 'error', 4600);
            return false;
          }

          var d = res.data;
          var token = d.token || d.sessionToken || '';
          var actor = d.actor || {};
          var userObj = {
            idGuru: actor.idGuru || idGuru,
            namaGelar: actor.namaGelar || 'Guru SIGMA R-2',
            jenisKelamin: actor.jenisKelamin || '',
            jabatan: actor.jabatan || ''
          };

          var sess = {
            token: token,
            uid: userObj.idGuru,
            scope: SCOPE,
            namaGelar: userObj.namaGelar,
            jenisKelamin: userObj.jenisKelamin,
            jabatan: userObj.jabatan,
            user: userObj,
            expiresAt: d.expiresAtMs
          };

          c.setSession(SCOPE, sess);
          state.session = sess;
          state.guruProfile = userObj;

          if (d.bootstrap) applyScopeBootstrap({ data: d.bootstrap });
          else applyScopeBootstrap(res);

          c.startIdleMonitor(SCOPE);
          syncShellUi();
          renderActiveTab();
          recordPageVisit(state.activeTab);
          flushPortalQueue();

          if (!d.bootstrap) loadScopeData(false, false);
          return true;
        });
      }
    });
  }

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
          if (showToastOnDone) c.showToast('Data Portal SIGMA berhasil diperbarui.', 'success', 2400);
        } else if (res && res.error) {
          if (res.error.code === 'AUTH_EXPIRED' || res.error.code === 'AUTH_INVALID') {
            handleLogout();
          } else if (showToastOnDone) {
            c.showToast(res.error.message || 'Gagal menyinkronkan data Portal.', 'warning');
          }
        }
      })
      .finally(function () {
        state.isSyncing = false;
      });
  }

  function handleManualSync() {
    var c = Core();
    if (!state.session) return;
    flushPortalQueue();
    var p = typeof c.syncDelta === 'function' ? c.syncDelta(SCOPE, { force: true }) : c.bootScope(SCOPE, { force: true });
    Promise.resolve(p)
      .then(function (res) {
        if (res && res.ok !== false && res.data) applyScopeBootstrap(res);
        return loadScopeData(true, true);
      })
      .catch(function () {
        loadScopeData(true, true);
      });
  }

  /* ------------------------------------------------------------------------
   * 6. ROUTER RENDER 4 TAB PORTAL
   * ------------------------------------------------------------------------ */
  function renderActiveTab() {
    var main = document.getElementById('app-main');
    if (!main || !state.session) return;

    if (state.activeTab === 'portal') renderTabPortal(main);
    else if (state.activeTab === 'dokumen') renderTabDokumen(main);
    else if (state.activeTab === 'keuangan') renderTabKeuangan(main);
    else if (state.activeTab === 'kehadiran') renderTabKehadiran(main);
  }

  /* ========================================================================
   * TAB 1: PORTAL (SAPAAN, PROGRESS RING, PAPAN INFO, KOTAK SARAN, 10 RIWAYAT)
   * ======================================================================== */
  function renderProgressRingSvg(pct, compact) {
    var safePct = Core().clamp(Math.round(Number(pct) || 0), 0, 100);
    var r = 36;
    var circ = 2 * Math.PI * r;
    var offset = circ - (safePct / 100) * circ;
    var strokeColor = safePct >= 75 ? '#10B981' : (safePct >= 50 ? '#F59E0B' : '#2563EB');
    var boxCls = compact ? 'w-[64px] h-[64px] sm:w-24 sm:h-24' : 'w-24 h-24';
    var pctCls = compact ? 'text-sm sm:text-lg' : 'text-lg';

    return (
      '<div class="relative ' + boxCls + ' shrink-0 flex items-center justify-center mx-auto sm:mx-0">' +
        '<svg class="' + boxCls + ' -rotate-90" viewBox="0 0 88 88" aria-label="Persentase Kehadiran ' + safePct + '%">' +
          '<circle cx="44" cy="44" r="' + r + '" fill="none" stroke="#E2E8F0" stroke-width="8"></circle>' +
          '<circle cx="44" cy="44" r="' + r + '" fill="none" stroke="' + strokeColor + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '"></circle>' +
        '</svg>' +
        '<div class="absolute inset-0 flex flex-col items-center justify-center">' +
          '<span class="' + pctCls + ' font-extrabold text-slate-900 tabular-nums leading-none">' + safePct + '%</span>' +
          '<span class="text-[8px] sm:text-[9px] font-bold uppercase text-slate-400 mt-0.5">Hadir</span>' +
        '</div>' +
      '</div>'
    );
  }

  function renderTabPortal(main) {
    var c = Core();
    var l = Layout();
    var att = getPersonalAttendanceStats();
    var iuran = getPersonalIuranInfo();
    var sapaan = getCurrentGuruSapaan();
    var sekolah = getField(state.guruProfile || {}, ['Asal_Sekolah', 'asalSekolah'], '');

    // Papan Informasi: tipe INFO + SARAN yang sudah dipublikasikan
    var papanItems = state.pesanList.filter(function (p) {
      var tipe = String(getField(p, ['Tipe', 'tipe'], 'INFO')).toUpperCase();
      var pub = c.toBool(getField(p, ['Tampil_Publik', 'tampilPublik', 'Is_Published', 'isPublished'], tipe === 'INFO'));
      var st = String(getField(p, ['Status', 'status'], 'AKTIF')).toUpperCase();
      if (st === 'ARSIP' || st === 'HAPUS') return false;
      return tipe === 'INFO' || (tipe === 'SARAN' && pub);
    }).slice().sort(function (a, b) {
      return String(getField(b, ['Waktu_WIB', 'waktuWIB'], '')).localeCompare(String(getField(a, ['Waktu_WIB', 'waktuWIB'], '')));
    });

    var papanHtml = papanItems.length === 0
      ? l.renderEmptyState({ title: 'Belum Ada Pengumuman Terbaru', description: 'Informasi resmi dan tanggapan saran pengurus akan tampil di sini.' })
      : papanItems.slice(0, 12).map(function (p) {
          var tipe = String(getField(p, ['Tipe', 'tipe'], 'INFO')).toUpperCase();
          var judul = getField(p, ['Judul', 'judul'], tipe === 'INFO' ? 'Pengumuman SIGMA R-2' : 'Tanggapan Saran Guru');
          var isi = getField(p, ['Isi_Pesan', 'isiPesan', 'isi'], '');
          var balasan = getField(p, ['Balasan', 'balasan', 'Tanggapan'], '');
          var waktu = c.formatTanggalWIB(getField(p, ['Waktu_WIB', 'waktuWIB'], ''), { shortMonth: true, withTime: true });
          var pengirim = getField(p, ['Nama_Pengirim', 'namaPengirim', 'Pengirim'], tipe === 'INFO' ? 'Pengurus SIGMA R-2' : 'Guru Anggota');

          return (
            '<article class="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3.5 flex flex-col gap-1.5">' +
              '<div class="flex items-center justify-between gap-2 flex-wrap">' +
                '<div class="flex items-center gap-1.5">' +
                  '<span class="badge ' + (tipe === 'INFO' ? 'badge-blue' : 'badge-emerald') + ' text-[10px] font-bold">' + (tipe === 'INFO' ? 'INFO' : 'SARAN TERPUBLIKASI') + '</span>' +
                  '<span class="text-[11px] font-semibold text-slate-500">' + c.escapeHtml(pengirim) + '</span>' +
                '</div>' +
                '<span class="text-[11px] text-slate-400">' + c.escapeHtml(waktu) + '</span>' +
              '</div>' +
              '<h3 class="text-sm font-extrabold text-slate-900 break-words">' + c.escapeHtml(judul) + '</h3>' +
              '<p class="text-xs text-slate-700 leading-relaxed whitespace-pre-line break-words">' + c.escapeHtml(isi) + '</p>' +
              (balasan
                ? '<div class="mt-1 rounded-xl bg-blue-50/80 border border-blue-200/80 px-3 py-2 text-xs text-blue-950">' +
                    '<div class="text-[10px] font-extrabold uppercase text-blue-700">Tanggapan Pengurus</div>' +
                    '<div class="mt-0.5 whitespace-pre-line break-words">' + c.escapeHtml(balasan) + '</div>' +
                  '</div>'
                : '') +
            '</article>'
          );
        }).join('');

    // 10 Riwayat Kunjungan Terbaru
    var recentVisits = state.kunjunganList.slice().sort(function (a, b) {
      return String(getField(b, ['Waktu_WIB', 'waktuWIB'], '')).localeCompare(String(getField(a, ['Waktu_WIB', 'waktuWIB'], '')));
    }).slice(0, 10);

    var visitsHtml = recentVisits.length === 0
      ? '<div class="text-xs text-slate-500 py-4 text-center">Belum ada riwayat kunjungan tercatat.</div>'
      : recentVisits.map(function (v) {
          var nm = getField(v, ['Nama_Gelar', 'namaGelar', 'Nama_Guru', 'namaGuru'], 'Guru');
          var hm = getField(v, ['Halaman_Modul', 'halamanModul'], 'portal');
          var wkt = c.formatTanggalWIB(getField(v, ['Waktu_WIB', 'waktuWIB'], ''), { shortMonth: true, withTime: true });
          return (
            '<div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0 text-xs">' +
              '<div class="min-w-0">' +
                '<div class="font-bold text-slate-800 truncate">' + c.escapeHtml(nm) + '</div>' +
                '<div class="text-[11px] text-slate-400">' + c.escapeHtml(wkt) + '</div>' +
              '</div>' +
              '<span class="badge badge-slate text-[10px] uppercase shrink-0">' + c.escapeHtml(hm) + '</span>' +
            '</div>'
          );
        }).join('');

    var maskotSrc = c.getAssetOrDefault(getMergedAssets(), 'maskot');
    var nowParts0 = c.getWibNowParts();
    var waktuAwal = c.formatTanggalWIB(nowParts0.dateStr, { withDay: true }) + ' • ' + nowParts0.timeStr.slice(0, 5) + ' WIB';

    main.innerHTML =
      '<div class="flex flex-col gap-4">' +
        // Hero Sapaan: desain senada kartu "Portal SIGMA" di Beranda (gradasi biru lembut),
        // maskot terpisah di kolom kiri (proporsi sama persis dengan Beranda)
        '<section class="card-hero rounded-3xl bg-gradient-to-br from-blue-50 via-sky-50 to-indigo-100 border border-blue-200/90 p-3.5 sm:p-5 shadow-sm relative overflow-hidden">' +
          '<button type="button" id="btn-portal-top-logout" class="lg:hidden absolute top-3 right-3 z-20 shrink-0 rounded-xl bg-white/80 hover:bg-white border border-blue-200/80 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 inline-flex items-center gap-1">' +
            l.getIcon('logout', 13) + '<span>Keluar</span>' +
          '</button>' +
          /* flex-row (BUKAN grid, BUKAN flex-col) dipakai sengaja agar di semua
           * ukuran layar maskot selalu tetap di kolom kiri (lebar tetap) dan
           * seluruh teks (Selamat Datang! -> Nama -> Waktu) selalu satu blok di
           * kanannya -- Nama TIDAK PERNAH jatuh ke bawah maskot, melainkan
           * selalu tepat di bawah baris "Selamat Datang !". */
          '<div class="flex flex-row items-center gap-3 sm:gap-5 relative z-10">' +
            '<div class="w-16 h-16 sm:w-24 sm:h-24 lg:w-28 lg:h-28 rounded-2xl bg-white/80 border border-blue-200/80 backdrop-blur-sm flex items-center justify-center p-1.5 sm:p-2 shrink-0">' +
              '<img id="portal-maskot-img" src="' + c.escapeHtml(maskotSrc) + '" alt="Maskot SIGMA R-2" class="w-full h-full object-contain drop-shadow-md">' +
            '</div>' +
            '<div class="min-w-0 flex-1 pr-16 lg:pr-0">' +
              '<div class="text-xs sm:text-sm font-bold text-blue-700 tracking-wide">Selamat Datang !</div>' +
              '<h1 id="portal-welcome-name" class="font-extrabold text-blue-950 tracking-tight leading-tight mt-0.5 whitespace-nowrap overflow-hidden">' +
                c.escapeHtml(sapaan) +
              '</h1>' +
              '<p id="portal-welcome-waktu" class="text-[11px] sm:text-xs text-slate-500 mt-1">' + c.escapeHtml(waktuAwal) + '</p>' +
            '</div>' +
          '</div>' +
        '</section>' +

        // Kartu Ringkasan Kehadiran (Progress Ring) + Status Iuran Kas — berdampingan selaras dashboard
        '<div class="grid grid-cols-2 gap-2.5 sm:gap-3.5">' +
          '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-3 sm:p-4 shadow-sm flex flex-col sm:flex-row items-center gap-2 sm:gap-4 text-center sm:text-left">' +
            renderProgressRingSvg(att.pct, true) +
            '<div class="min-w-0 flex-1 w-full">' +
              '<div class="text-[10px] sm:text-xs font-bold uppercase text-slate-400">Kehadiran</div>' +
              '<div class="text-xs sm:text-base font-extrabold text-slate-900 mt-0.5">' + att.hadir + '/' + att.total + ' Kegiatan</div>' +
              '<button type="button" class="mt-1 sm:mt-2 text-[10px] sm:text-xs font-bold text-blue-600 hover:underline btn-jump-tab" data-tab="kehadiran">Rekap &amp; Leaderboard →</button>' +
            '</div>' +
          '</section>' +

          '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-3 sm:p-4 shadow-sm flex flex-col justify-between gap-2 text-center sm:text-left items-center sm:items-stretch">' +
            '<div>' +
              '<div class="text-[10px] sm:text-xs font-bold uppercase text-slate-400">Iuran Kas (' + c.escapeHtml(iuran.curYm) + ')</div>' +
              '<div class="mt-1.5"><span class="badge ' + iuran.badgeClass + ' text-[10px] sm:text-xs font-extrabold">' + c.escapeHtml(iuran.status) + '</span></div>' +
              '<div class="text-[10px] sm:text-xs text-slate-500 mt-1">' + c.escapeHtml(c.formatRupiah(iuran.nominalBulanan)) + '/bulan</div>' +
            '</div>' +
            '<button type="button" class="mt-1 sm:mt-2 text-[10px] sm:text-xs font-bold text-blue-600 hover:underline btn-jump-tab" data-tab="keuangan">Transparansi Kas →</button>' +
          '</section>' +
        '</div>' +

        // Papan Informasi (bertema senada header) + Tombol Kotak Saran kecil + 10 Riwayat Kunjungan
        '<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">' +
          '<section class="lg:col-span-2 rounded-3xl bg-gradient-to-br from-blue-50 via-sky-50 to-indigo-100 border border-blue-200/90 p-4 sm:p-5 shadow-sm flex flex-col gap-3">' +
            '<div class="flex items-center justify-between gap-2">' +
              '<h2 class="text-sm sm:text-base font-extrabold text-blue-950">Papan Informasi SIGMA R-2</h2>' +
              '<div class="flex items-center gap-1.5 shrink-0">' +
                '<span class="badge badge-blue text-[11px]">' + papanItems.length + ' Info</span>' +
                '<button type="button" id="btn-open-kotak-saran" class="rounded-xl bg-white/80 hover:bg-white border border-blue-200 text-blue-700 text-[11px] font-bold px-2.5 py-1.5 inline-flex items-center gap-1">' +
                  l.getIcon('message', 12) + '<span>Kirim Saran</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
            '<div class="flex flex-col gap-2.5">' + papanHtml + '</div>' +
          '</section>' +

          // 10 Riwayat Kunjungan Terbaru
          '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
            '<div class="flex items-center justify-between gap-2 mb-2">' +
              '<h2 class="text-sm font-extrabold text-slate-900">10 Riwayat Kunjungan</h2>' +
              '<span class="badge badge-slate text-[10px]">Terbaru</span>' +
            '</div>' +
            '<div class="flex flex-col">' + visitsHtml + '</div>' +
          '</section>' +
        '</div>' +

        renderPjFooterBar('portal') +
      '</div>';

    // Fit 1 baris nama guru agar tidak pecah di layar HP kecil
    var welcomeNameEl = document.getElementById('portal-welcome-name');
    if (welcomeNameEl && typeof c.fitTextOneLine === 'function') {
      c.fitTextOneLine(welcomeNameEl, { minPx: 14, maxPx: 24 });
    }

    var outBtn = document.getElementById('btn-portal-top-logout');
    if (outBtn) outBtn.addEventListener('click', handleLogout);

    var maskotEl = document.getElementById('portal-maskot-img');
    if (maskotEl) {
      maskotEl.onerror = function () {
        if (this.src !== c.DEFAULT_ASSETS.maskot) this.src = c.DEFAULT_ASSETS.maskot;
      };
    }

    // Sapaan baris-2 (Bapak/Ibu + Nama) mengisi 1 baris penuh: membesar untuk nama
    // pendek, mengecil otomatis (sampai batas minimum) agar nama panjang tetap utuh.
    var welcomeNameEl = document.getElementById('portal-welcome-name');
    if (welcomeNameEl && typeof c.fitTextOneLine === 'function') {
      c.fitTextOneLine(welcomeNameEl, 26, 13);
    }

    // Jam WIB kecil di bawah nama, diperbarui tiap 30 detik selama Tab Portal aktif
    if (state.portalClockTimerId) { clearInterval(state.portalClockTimerId); state.portalClockTimerId = null; }
    state.portalClockTimerId = setInterval(function () {
      var waktuEl = document.getElementById('portal-welcome-waktu');
      if (!waktuEl) { clearInterval(state.portalClockTimerId); state.portalClockTimerId = null; return; }
      var npNow = c.getWibNowParts();
      waktuEl.textContent = c.formatTanggalWIB(npNow.dateStr, { withDay: true }) + ' • ' + npNow.timeStr.slice(0, 5) + ' WIB';
    }, 30000);

    var jumpBtns = main.querySelectorAll('.btn-jump-tab');
    for (var j = 0; j < jumpBtns.length; j++) {
      jumpBtns[j].addEventListener('click', function () {
        switchTab(this.getAttribute('data-tab'));
      });
    }

    var saranBtn = document.getElementById('btn-open-kotak-saran');
    if (saranBtn) saranBtn.addEventListener('click', openKotakSaranModal);
  }

  /* Kotak Saran & Masukan — tombol kecil di Papan Informasi yang membuka
   * form penuh dalam modal, agar halaman utama Portal tetap ringkas. */
  function openKotakSaranModal() {
    var c = Core();
    var l = Layout();

    var modalId = l.openModal({
      id: 'modal-portal-saran',
      title: 'Kotak Saran & Masukan',
      subtitle: 'Sampaikan usulan bagi pengurus. Mendukung antrean offline.',
      size: 'md',
      bodyHtml:
        '<form id="form-portal-saran" class="flex flex-col gap-2.5">' +
          '<input id="saran-judul" class="input-field text-xs" maxlength="100" required placeholder="Judul singkat saran/masukan...">' +
          '<textarea id="saran-isi" class="textarea-field text-xs" rows="4" maxlength="600" required placeholder="Tulis saran atau masukan Anda di sini..."></textarea>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="modal-portal-saran">Batal</button>' +
        '<button type="submit" form="form-portal-saran" id="btn-kirim-saran" class="btn-primary">Kirim Saran</button>',
      onMount: function (el) {
        var saranForm = el.querySelector('#form-portal-saran');
        if (!saranForm) return;
        saranForm.addEventListener('submit', function (evt) {
          evt.preventDefault();
          var judul = ((el.querySelector('#saran-judul') || {}).value || '').trim();
          var isi = ((el.querySelector('#saran-isi') || {}).value || '').trim();
          if (!judul || !isi) {
            c.showToast('Judul dan isi saran wajib diisi.', 'warning');
            return;
          }
          var payload = {
            tipe: 'SARAN',
            judul: judul,
            isiPesan: isi,
            idGuru: getCurrentGuruId(),
            namaPengirim: getCurrentGuruName()
          };
          var btn = el.querySelector('#btn-kirim-saran');
          c.withSubmitLock('kirim-saran', btn, function () {
            if (global.navigator && global.navigator.onLine === false) {
              return enqueuePortalAction('savePesan', payload).then(function () {
                l.closeModal(modalId);
                c.showToast('Sedang offline. Saran dimasukkan ke antrean sinkronisasi perangkat.', 'info', 3600);
              });
            }
            return c.request('savePesan', payload, { scope: SCOPE, timeoutMs: 30000, noRetry: true }).then(function (res) {
              if (!res || !res.ok) {
                return enqueuePortalAction('savePesan', payload).then(function () {
                  l.closeModal(modalId);
                  c.showToast('Koneksi tidak stabil. Saran disimpan ke antrean kirim otomatis.', 'warning', 3800);
                });
              }
              l.closeModal(modalId);
              c.showToast('Terima kasih! Saran Anda berhasil dikirim ke pengurus.', 'success', 3000);
            });
          });
        });
      }
    });
  }

  /* ========================================================================
   * TAB 2: DOKUMEN (3 FILTER + DUAL PRATINJAU/UNDUH & BACA RINGKASAN)
   * ======================================================================== */
  function renderTabDokumen(main) {
    var c = Core();
    var l = Layout();

    var activeDocs = state.dokumenList.filter(function (d) {
      var st = String(getField(d, ['Status', 'status'], 'AKTIF')).toUpperCase();
      return st !== 'ARSIP' && st !== 'HAPUS';
    });

    var bucketCount = { ALL: activeDocs.length, PERANGKAT_AJAR: 0, BANK_SOAL: 0, DOKUMEN: 0 };
    for (var i = 0; i < activeDocs.length; i++) {
      var b = classifyDokumenBucket(getField(activeDocs[i], ['Kategori', 'kategori'], ''));
      bucketCount[b] = (bucketCount[b] || 0) + 1;
    }

    var q = state.dokSearch.trim().toLowerCase();
    var filtered = activeDocs.filter(function (d) {
      var kt = getField(d, ['Kategori', 'kategori'], 'Umum');
      if (state.dokKategori !== 'ALL' && classifyDokumenBucket(kt) !== state.dokKategori) return false;
      if (!q) return true;
      var hay = (
        getField(d, ['Judul', 'judul', 'Nama_Dokumen'], '') + ' ' +
        kt + ' ' +
        getField(d, ['Deskripsi', 'deskripsi', 'Ringkasan'], '') + ' ' +
        getField(d, ['Nama_Pembuat', 'namaPembuat', 'Pengunggah', 'pengunggah'], '')
      ).toLowerCase();
      return hay.indexOf(q) !== -1;
    }).slice().sort(function (a, b) {
      return String(getField(b, ['Waktu_WIB', 'waktuWIB', 'Tanggal_WIB'], '')).localeCompare(String(getField(a, ['Waktu_WIB', 'waktuWIB', 'Tanggal_WIB'], '')));
    });

    var sliderOpts = [
      { key: 'ALL', label: 'Semua' },
      { key: 'PERANGKAT_AJAR', label: 'Perangkat Ajar' },
      { key: 'BANK_SOAL', label: 'Bank Soal' },
      { key: 'DOKUMEN', label: 'Dokumen' }
    ];
    var sliderHtml = sliderOpts.map(function (o) {
      var active = state.dokKategori === o.key;
      return (
        '<button type="button" class="btn-dok-filter flex-1 rounded-xl px-2.5 py-2 text-[11px] sm:text-xs font-bold transition ' +
          (active ? 'bg-blue-600 text-white shadow-sm' : 'bg-transparent text-slate-500 hover:text-slate-800') +
          '" data-bucket="' + o.key + '">' + o.label + ' (' + (bucketCount[o.key] || 0) + ')' +
        '</button>'
      );
    }).join('');

    var cardsHtml = filtered.length === 0
      ? l.renderEmptyState({ title: 'Dokumen Tidak Ditemukan', description: 'Ubah kata kunci atau kategori untuk melihat dokumen lain.' })
      : filtered.map(function (d, idx) {
          var id = getField(d, ['ID_Pustaka', 'idPustaka', 'ID_Dokumen', 'id'], String(idx));
          var judul = getField(d, ['Judul', 'judul', 'Nama_Dokumen'], 'Dokumen SIGMA R-2');
          var kat = getField(d, ['Kategori', 'kategori'], 'Umum');
          var sumberFile = String(getField(d, ['Sumber_File', 'sumberFile'], 'FILE_DRIVE')).toUpperCase();
          var desk = getField(d, ['Deskripsi', 'deskripsi', 'Ringkasan'], '');
          var wkt = c.formatTanggalWIB(getField(d, ['Waktu_WIB', 'waktuWIB', 'Tanggal_WIB'], ''), { shortMonth: true });
          var namaPembuat = getField(d, ['Nama_Pembuat', 'namaPembuat'], '');
          var noWaPembuat = getField(d, ['No_WA_Pembuat', 'noWaPembuat'], '');
          var isTeksArsip = sumberFile === 'TEKS_ARSIP' || (!buildDrivePreviewUrl(d) && !!getField(d, ['Isi_Teks', 'isiTeks', 'Ringkasan', 'Deskripsi'], ''));

          var actionsHtml = isTeksArsip
            ? '<button type="button" class="btn-primary text-xs px-3.5 py-1.5 btn-read-arsip" data-doc-id="' + c.escapeHtml(id) + '">Baca Ringkasan</button>'
            : (
              '<a href="' + c.escapeHtml(buildDrivePreviewUrl(d) || '#') + '" target="_blank" rel="noopener noreferrer" class="btn-secondary text-xs px-3 py-1.5 inline-flex items-center gap-1">Pratinjau</a>' +
              '<a href="' + c.escapeHtml(buildDriveDownloadUrl(d) || '#') + '" target="_blank" rel="noopener noreferrer" class="btn-primary text-xs px-3 py-1.5 inline-flex items-center gap-1">' + l.getIcon('download', 13) + '<span>Unduh</span></a>'
            );

          var waUrl = noWaPembuat ? c.formatWhatsAppUrl(noWaPembuat, 'Halo Bapak/Ibu ' + namaPembuat + ', izin bertanya mengenai dokumen "' + judul + '" di Portal SIGMA R-2.') : '';
          var pembuatLine = namaPembuat
            ? (
              '<div class="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-slate-200/70">' +
                '<div class="text-[11px] text-slate-500 min-w-0 truncate"><span class="font-bold text-slate-700">' + c.escapeHtml(namaPembuat) + '</span></div>' +
                (waUrl
                  ? '<a href="' + c.escapeHtml(waUrl) + '" target="_blank" rel="noopener noreferrer" class="shrink-0 text-[11px] font-bold text-emerald-600 hover:underline inline-flex items-center gap-1">' + l.getIcon('whatsapp', 11) + '<span>WA</span></a>'
                  : '') +
              '</div>'
            )
            : '';

          return (
            '<article class="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3.5 flex flex-col justify-between gap-2.5">' +
              '<div>' +
                '<div class="flex items-center gap-1.5 flex-wrap">' +
                  '<span class="badge ' + (isTeksArsip ? 'badge-amber' : 'badge-blue') + ' text-[10px]">' + c.escapeHtml(kat) + '</span>' +
                  '<span class="text-[10px] text-slate-400 ml-auto">' + c.escapeHtml(wkt) + '</span>' +
                '</div>' +
                '<h3 class="text-sm font-extrabold text-slate-900 mt-1.5 break-words">' + c.escapeHtml(judul) + '</h3>' +
                (desk ? '<p class="text-xs text-slate-600 mt-1 line-clamp-2 break-words">' + c.escapeHtml(desk) + '</p>' : '') +
                pembuatLine +
              '</div>' +
              '<div class="flex items-center justify-end gap-2 pt-2 flex-wrap">' +
                actionsHtml +
              '</div>' +
            '</article>'
          );
        }).join('');

    main.innerHTML =
      '<div class="flex flex-col gap-4">' +
        '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Dokumen &amp; Ruang Pustaka</h1>' +

        // Filter: pencarian bebas + slider 3 kategori
        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-3 sm:p-4 shadow-sm flex flex-col gap-2.5">' +
          '<input id="dok-filter-search" type="search" class="input-field text-xs" value="' + c.escapeHtml(state.dokSearch) + '" placeholder="Cari judul, materi, atau pembuat dokumen...">' +
          '<div class="flex items-center gap-1 bg-slate-100 rounded-xl p-1 overflow-x-auto">' + sliderHtml + '</div>' +
        '</section>' +

        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex items-center justify-between mb-3">' +
            '<h2 class="text-sm font-extrabold text-slate-900">Daftar Dokumen (' + filtered.length + ')</h2>' +
          '</div>' +
          '<div class="grid grid-cols-1 md:grid-cols-2 gap-3">' + cardsHtml + '</div>' +
        '</section>' +

        renderPjFooterBar('dokumen') +
      '</div>';

    var searchEl = document.getElementById('dok-filter-search');
    if (searchEl) searchEl.addEventListener('input', function () { state.dokSearch = this.value; renderTabDokumen(main); });

    var bucketBtns = main.querySelectorAll('.btn-dok-filter');
    for (var bk = 0; bk < bucketBtns.length; bk++) {
      bucketBtns[bk].addEventListener('click', function () {
        state.dokKategori = this.getAttribute('data-bucket');
        renderTabDokumen(main);
      });
    }

    var readBtns = main.querySelectorAll('.btn-read-arsip');
    for (var r = 0; r < readBtns.length; r++) {
      readBtns[r].addEventListener('click', function () {
        var did = this.getAttribute('data-doc-id');
        var found = filtered.find(function (item, index) {
          return String(getField(item, ['ID_Pustaka', 'idPustaka', 'ID_Dokumen', 'id'], String(index))) === did;
        });
        if (!found) return;
        openTeksArsipModal(found);
      });
    }
  }

  function openTeksArsipModal(doc) {
    var c = Core();
    var l = Layout();
    var judul = getField(doc, ['Judul', 'judul', 'Nama_Dokumen'], 'Ringkasan Arsip');
    var kat = getField(doc, ['Kategori', 'kategori'], 'Arsip Teks');
    var isi = getField(doc, ['Isi_Teks', 'isiTeks', 'Ringkasan', 'Deskripsi', 'deskripsi'], 'Tidak ada rincian teks.');
    var wkt = c.formatTanggalWIB(getField(doc, ['Waktu_WIB', 'waktuWIB', 'Tanggal_WIB'], ''), { withDay: true, withTime: true });

    l.openModal({
      id: 'modal-portal-arsip',
      title: judul,
      subtitle: kat + (wkt ? ' • ' + wkt : ''),
      size: 'lg',
      bodyHtml:
        '<div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-line break-words max-h-[60vh] overflow-y-auto">' +
          c.escapeHtml(isi) +
        '</div>',
      footerHtml: '<button type="button" class="btn-secondary" data-modal-close="modal-portal-arsip">Tutup</button>'
    });
  }

  /* ========================================================================
   * TAB 3: KEUANGAN (TRANSPARANSI KAS, STATUS IURAN & 10 TRANSAKSI TERAKHIR)
   * ======================================================================== */
  function renderTabKeuangan(main) {
    var c = Core();
    var iuran = getPersonalIuranInfo();
    var tahunIni = c.getWibNowParts().year;

    // Hitung ringkasan kas dari server atau agregasi transaksiList
    var totalMasuk = 0;
    var totalKeluar = 0;
    var saldoAkhir = 0;

    if (state.keuanganSummary && typeof state.keuanganSummary === 'object') {
      totalMasuk = c.parseSheetNumber(getField(state.keuanganSummary, ['totalMasuk', 'Total_Masuk', 'pemasukan'], 0), 0);
      totalKeluar = c.parseSheetNumber(getField(state.keuanganSummary, ['totalKeluar', 'Total_Keluar', 'pengeluaran'], 0), 0);
      saldoAkhir = c.parseSheetNumber(getField(state.keuanganSummary, ['saldoAkhir', 'saldo', 'Saldo_Akhir'], totalMasuk - totalKeluar), totalMasuk - totalKeluar);
    } else {
      for (var i = 0; i < state.transaksiList.length; i++) {
        var tr = state.transaksiList[i];
        var jenis = String(getField(tr, ['Jenis', 'jenis', 'Tipe'], '')).toUpperCase();
        var nom = c.parseSheetNumber(getField(tr, ['Nominal', 'nominal', 'Jumlah'], 0), 0);
        if (jenis === 'MASUK' || jenis === 'PEMASUKAN' || jenis === 'DEBIT') totalMasuk += nom;
        else if (jenis === 'KELUAR' || jenis === 'PENGELUARAN' || jenis === 'KREDIT') totalKeluar += nom;
      }
      saldoAkhir = totalMasuk - totalKeluar;
    }

    // 10 Transaksi Terakhir
    var last10 = state.transaksiList.slice().sort(function (a, b) {
      return String(getField(b, ['Tanggal_WIB', 'tanggalWIB', 'Waktu_WIB'], '')).localeCompare(String(getField(a, ['Tanggal_WIB', 'tanggalWIB', 'Waktu_WIB'], '')));
    }).slice(0, 10);

    var txRowsHtml = last10.length === 0
      ? '<tr><td colspan="4" class="text-center py-6 text-xs text-slate-500">Belum ada transaksi kas tercatat.</td></tr>'
      : last10.map(function (t) {
          var tgl = c.formatTanggalWIB(getField(t, ['Tanggal_WIB', 'tanggalWIB', 'Waktu_WIB'], ''), { shortMonth: true });
          var uraian = getField(t, ['Uraian', 'uraian', 'Keterangan', 'Kategori'], 'Transaksi Kas');
          var jenis = String(getField(t, ['Jenis', 'jenis', 'Tipe'], 'MASUK')).toUpperCase();
          var isMasuk = jenis === 'MASUK' || jenis === 'PEMASUKAN' || jenis === 'DEBIT';
          var nom = c.parseSheetNumber(getField(t, ['Nominal', 'nominal', 'Jumlah'], 0), 0);
          return (
            '<tr>' +
              '<td class="whitespace-nowrap text-xs text-slate-600">' + c.escapeHtml(tgl) + '</td>' +
              '<td class="text-xs font-semibold text-slate-800 break-words min-w-[160px]">' + c.escapeHtml(uraian) + '</td>' +
              '<td><span class="badge ' + (isMasuk ? 'badge-emerald' : 'badge-rose') + ' text-[10px]">' + (isMasuk ? 'MASUK' : 'KELUAR') + '</span></td>' +
              '<td class="text-right whitespace-nowrap text-xs font-extrabold ' + (isMasuk ? 'text-emerald-700' : 'text-rose-700') + '">' +
                (isMasuk ? '+' : '-') + c.escapeHtml(c.formatRupiah(nom)) +
              '</td>' +
            '</tr>'
          );
        }).join('');

    // Grid 12 Bulan Iuran Tahun Berjalan
    var monthsGridHtml = MONTH_SHORT_ID.map(function (label, idx) {
      var mm = idx + 1 < 10 ? '0' + (idx + 1) : String(idx + 1);
      var ym = tahunIni + '-' + mm;
      var paid = !!state.iuranBulanMap[ym];
      var isFuture = ym > iuran.curYm;
      var cls = paid
        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
        : (isFuture ? 'bg-slate-50 border-slate-200 text-slate-400' : 'bg-rose-50 border-rose-200 text-rose-700');
      return (
        '<div class="rounded-xl border px-2 py-2 text-center ' + cls + '">' +
          '<div class="text-[11px] font-extrabold">' + label + '</div>' +
          '<div class="text-[9px] font-bold uppercase mt-0.5">' + (paid ? 'Lunas' : (isFuture ? '-' : 'Belum')) + '</div>' +
        '</div>'
      );
    }).join('');

    main.innerHTML =
      '<div class="flex flex-col gap-4">' +
        '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Transparansi Keuangan Rayon 2</h1>' +

        // 3 Kartu KPI Saldo
        '<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">' +
          '<div class="rounded-3xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-4 shadow-sm">' +
            '<div class="text-[11px] font-bold uppercase text-blue-100">Saldo Kas Saat Ini</div>' +
            '<div class="text-xl sm:text-2xl font-extrabold mt-1 tabular-nums">' + c.escapeHtml(c.formatRupiah(saldoAkhir)) + '</div>' +
          '</div>' +
          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
            '<div class="text-[11px] font-bold uppercase text-slate-400">Total Pemasukan</div>' +
            '<div class="text-lg sm:text-xl font-extrabold text-emerald-700 mt-1 tabular-nums">' + c.escapeHtml(c.formatRupiah(totalMasuk)) + '</div>' +
          '</div>' +
          '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm">' +
            '<div class="text-[11px] font-bold uppercase text-slate-400">Total Pengeluaran</div>' +
            '<div class="text-lg sm:text-xl font-extrabold text-rose-700 mt-1 tabular-nums">' + c.escapeHtml(c.formatRupiah(totalKeluar)) + '</div>' +
          '</div>' +
        '</div>' +

        // Status Iuran Pribadi 12 Bulan
        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<div class="flex items-center justify-between gap-2 flex-wrap mb-3">' +
            '<div>' +
              '<h2 class="text-sm sm:text-base font-extrabold text-slate-900">Status Iuran Pribadi Tahun ' + c.escapeHtml(String(tahunIni)) + '</h2>' +
            '</div>' +
            '<span class="badge ' + iuran.badgeClass + ' text-xs font-extrabold">' + c.escapeHtml(iuran.status) + '</span>' +
          '</div>' +
          '<div class="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-2">' + monthsGridHtml + '</div>' +
        '</section>' +

        // 10 Transaksi Terakhir
        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<h2 class="text-sm sm:text-base font-extrabold text-slate-900 mb-3">10 Transaksi Kas Terakhir</h2>' +
          '<div class="table-wrap overflow-x-auto">' +
            '<table class="data-table w-full">' +
              '<thead><tr><th>Tanggal</th><th>Uraian</th><th>Jenis</th><th class="text-right">Nominal</th></tr></thead>' +
              '<tbody>' + txRowsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</section>' +

        renderPjFooterBar('keuangan') +
      '</div>';
  }

  /* ========================================================================
   * TAB 4: KEHADIRAN (REKAP PRIBADI, CETAK .PDF/.DOCX & LEADERBOARD TOP 5)
   * ======================================================================== */
  function renderTabKehadiran(main) {
    var c = Core();
    var l = Layout();
    var att = getPersonalAttendanceStats();
    var top5 = getLeaderboardTop5();

    var lbHtml = top5.length === 0
      ? '<div class="text-xs text-slate-500 py-4 text-center">Belum ada data leaderboard kehadiran.</div>'
      : top5.map(function (item) {
          var medalCls = item.rank === 1
            ? 'bg-amber-100 text-amber-800 border-amber-300'
            : (item.rank === 2 ? 'bg-slate-200 text-slate-800 border-slate-300'
              : (item.rank === 3 ? 'bg-orange-100 text-orange-800 border-orange-300' : 'bg-blue-50 text-blue-700 border-blue-200'));
          return (
            '<div class="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-slate-50/90 border border-slate-200/80">' +
              '<div class="flex items-center gap-2.5 min-w-0">' +
                '<span class="w-7 h-7 rounded-xl border text-xs font-extrabold flex items-center justify-center shrink-0 ' + medalCls + '">#' + item.rank + '</span>' +
                '<div class="min-w-0">' +
                  '<div class="text-xs sm:text-sm font-extrabold text-slate-900 truncate">' + c.escapeHtml(item.nama) + '</div>' +
                  (item.sekolah ? '<div class="text-[11px] text-slate-500 truncate">' + c.escapeHtml(item.sekolah) + '</div>' : '') +
                '</div>' +
              '</div>' +
              '<div class="text-right shrink-0">' +
                '<div class="text-xs font-extrabold text-blue-700">' + item.hadirCount + '× Hadir</div>' +
                '<div class="text-[10.5px] font-bold text-slate-500">' + c.escapeHtml(item.labelMenit) + '</div>' +
              '</div>' +
            '</div>'
          );
        }).join('');

    var histRowsHtml = att.history.length === 0
      ? '<tr><td colspan="4" class="text-center py-6 text-xs text-slate-500">Belum ada riwayat presensi kegiatan.</td></tr>'
      : att.history.map(function (h) {
          var tgl = c.formatTanggalWIB(h.mulaiWIB || h.waktuHadir, { shortMonth: true });
          var badgeCls = h.status === 'HADIR' || h.status === 'TEPAT WAKTU'
            ? 'badge-emerald'
            : (h.status === 'IZIN' || h.status === 'SAKIT' ? 'badge-amber' : 'badge-rose');
          var menitTxt = h.selisihMenit !== null ? formatMenitLabel(h.selisihMenit) : '-';
          return (
            '<tr>' +
              '<td class="whitespace-nowrap text-xs text-slate-600">' + c.escapeHtml(tgl) + '</td>' +
              '<td class="text-xs font-bold text-slate-900 break-words min-w-[160px]">' +
                c.escapeHtml(h.namaKegiatan) +
                (h.tempat ? '<div class="text-[11px] font-normal text-slate-500">' + c.escapeHtml(h.tempat) + '</div>' : '') +
              '</td>' +
              '<td><span class="badge ' + badgeCls + ' text-[10px]">' + c.escapeHtml(h.status) + '</span></td>' +
              '<td class="whitespace-nowrap text-xs text-slate-600">' + c.escapeHtml(menitTxt) + '</td>' +
            '</tr>'
          );
        }).join('');

    main.innerHTML =
      '<div class="flex flex-col gap-4">' +
        '<div class="flex items-start justify-between gap-2 flex-wrap">' +
          '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Rekap Kehadiran &amp; Leaderboard</h1>' +
          '<button type="button" id="btn-portal-open-rekap" class="btn-primary text-xs px-3.5 py-2 inline-flex items-center gap-1.5">' +
            l.getIcon('print', 14) + '<span>Cetak / Unduh Rekap</span>' +
          '</button>' +
        '</div>' +

        // Ringkasan + Leaderboard Top 5 (MENIT)
        '<div class="grid grid-cols-1 lg:grid-cols-3 gap-4">' +
          '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm flex items-center gap-4">' +
            renderProgressRingSvg(att.pct) +
            '<div class="min-w-0">' +
              '<div class="text-xs font-bold uppercase text-slate-400">Capaian Presensi</div>' +
              '<div class="text-lg font-extrabold text-slate-900 mt-0.5">' + att.hadir + ' / ' + att.total + '</div>' +
              '<div class="text-xs text-slate-500 mt-0.5">Izin/Sakit: ' + att.izinSakit + '</div>' +
            '</div>' +
          '</section>' +

          '<section class="lg:col-span-2 card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
            '<div class="flex items-center justify-between gap-2 mb-3">' +
              '<div>' +
                '<h2 class="text-sm sm:text-base font-extrabold text-slate-900">Leaderboard Top 5 Kehadiran</h2>' +
              '</div>' +
              '<span class="badge badge-amber text-[10px] font-bold">TOP 5</span>' +
            '</div>' +
            '<div class="flex flex-col gap-2">' + lbHtml + '</div>' +
          '</section>' +
        '</div>' +

        // Tabel Riwayat Pribadi
        '<section class="card-soft rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">' +
          '<h2 class="text-sm sm:text-base font-extrabold text-slate-900 mb-3">Riwayat Kehadiran Pribadi (' + att.history.length + ')</h2>' +
          '<div class="table-wrap overflow-x-auto">' +
            '<table class="data-table w-full">' +
              '<thead><tr><th>Tanggal</th><th>Kegiatan</th><th>Status</th><th>Ketepatan (MENIT)</th></tr></thead>' +
              '<tbody>' + histRowsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</section>' +

        renderPjFooterBar('kehadiran') +
      '</div>';

    var openRekapBtn = document.getElementById('btn-portal-open-rekap');
    if (openRekapBtn) openRekapBtn.addEventListener('click', function () { openRekapKehadiranModal(att); });
  }

  /* Modal pilihan Rekap Kehadiran: Pribadi (riwayat guru yang login) atau
   * Per Kegiatan (seluruh guru yang HADIR pada 1 kegiatan terpilih). Keduanya
   * memakai AppExportDoc.printRekapKehadiran/downloadRekapKehadiranDocx yang
   * SUDAH benar menyusun kop logo (Pemkab & SIGMA) dan tanda tangan, dengan
   * assets gabungan (publicAssets + protectedAssets) yang benar \u2014 menggantikan
   * jalur lama yang memanggil nama fungsi ExportDoc yang TIDAK PERNAH ada
   * (exportTableDocx/printTableDocument), sehingga selalu jatuh ke fallback
   * manual dengan kop tidak lengkap (hanya protectedAssets, logo SIGMA hilang).
   */
  function openRekapKehadiranModal(att) {
    var c = Core();
    var l = Layout();

    var kegOptions = state.kegiatanList.slice().sort(function (a, b) {
      return String(getField(b, ['Mulai_WIB', 'mulaiWIB'], '')).localeCompare(String(getField(a, ['Mulai_WIB', 'mulaiWIB'], '')));
    }).map(function (k) {
      var kid = getField(k, ['ID_Kegiatan', 'idKegiatan'], '');
      var nm = getField(k, ['Nama_Kegiatan', 'namaKegiatan'], 'Kegiatan');
      var tgl = c.formatTanggalWIB(getField(k, ['Mulai_WIB', 'mulaiWIB'], ''), { shortMonth: true });
      return '<option value="' + c.escapeHtml(kid) + '">' + c.escapeHtml(nm) + ' \u2014 ' + c.escapeHtml(tgl) + '</option>';
    }).join('');

    l.openModal({
      id: 'modal-rekap-kehadiran',
      title: 'Cetak / Unduh Rekap Kehadiran',
      size: 'md',
      bodyHtml:
        '<div class="flex flex-col gap-3">' +
          '<div class="flex items-center gap-1 bg-slate-100 rounded-xl p-1">' +
            '<button type="button" id="rekap-mode-pribadi" class="flex-1 rounded-lg px-2.5 py-2 text-xs font-bold bg-blue-600 text-white shadow-sm">Rekap Pribadi</button>' +
            '<button type="button" id="rekap-mode-kegiatan" class="flex-1 rounded-lg px-2.5 py-2 text-xs font-bold bg-transparent text-slate-500">Per Kegiatan</button>' +
          '</div>' +
          '<div id="rekap-kegiatan-picker" class="hidden">' +
            '<label class="form-label" for="rekap-kegiatan-select">Pilih Kegiatan</label>' +
            '<select id="rekap-kegiatan-select" class="select-field text-xs">' + kegOptions + '</select>' +
            '<p class="text-[11px] text-slate-500 mt-1">Hanya menampilkan guru yang tercatat HADIR pada kegiatan ini.</p>' +
          '</div>' +
          '<div class="grid grid-cols-2 gap-2 pt-1">' +
            '<button type="button" id="rekap-btn-pdf" class="btn-secondary text-xs py-2.5 inline-flex items-center justify-center gap-1.5">' + l.getIcon('print', 13) + '<span>Cetak / PDF</span></button>' +
            '<button type="button" id="rekap-btn-docx" class="btn-primary text-xs py-2.5 inline-flex items-center justify-center gap-1.5">' + l.getIcon('download', 13) + '<span>Unduh DOCX</span></button>' +
          '</div>' +
        '</div>',
      onMount: function (el) {
        var mode = 'pribadi';
        var modePribadiBtn = el.querySelector('#rekap-mode-pribadi');
        var modeKegiatanBtn = el.querySelector('#rekap-mode-kegiatan');
        var pickerWrap = el.querySelector('#rekap-kegiatan-picker');

        function setMode(m) {
          mode = m;
          var isPribadi = m === 'pribadi';
          modePribadiBtn.className = 'flex-1 rounded-lg px-2.5 py-2 text-xs font-bold ' + (isPribadi ? 'bg-blue-600 text-white shadow-sm' : 'bg-transparent text-slate-500');
          modeKegiatanBtn.className = 'flex-1 rounded-lg px-2.5 py-2 text-xs font-bold ' + (!isPribadi ? 'bg-blue-600 text-white shadow-sm' : 'bg-transparent text-slate-500');
          pickerWrap.classList.toggle('hidden', isPribadi);
        }
        modePribadiBtn.addEventListener('click', function () { setMode('pribadi'); });
        modeKegiatanBtn.addEventListener('click', function () { setMode('kegiatan'); });

        function runExport(format) {
          if (mode === 'kegiatan') {
            var idKeg = (el.querySelector('#rekap-kegiatan-select') || {}).value || '';
            if (!idKeg) { c.showToast('Pilih kegiatan terlebih dahulu.', 'warning'); return; }
            runRekapPerKegiatan(idKeg, format);
          } else {
            runRekapPribadi(att, format);
          }
          l.closeModal('modal-rekap-kehadiran');
        }

        var pdfBtn = el.querySelector('#rekap-btn-pdf');
        if (pdfBtn) pdfBtn.addEventListener('click', function () { runExport('pdf'); });
        var docxBtn = el.querySelector('#rekap-btn-docx');
        if (docxBtn) docxBtn.addEventListener('click', function () { runExport('docx'); });
      }
    });
  }

  /* Rekap Kehadiran Pribadi: 1 baris per kegiatan untuk guru yang sedang login. */
  function runRekapPribadi(att, format) {
    var c = Core();
    var ex = ExportDoc();
    var guruName = getCurrentGuruName();
    var jabatan = getField(state.guruProfile || {}, ['Jabatan', 'jabatan'], 'Anggota');

    var rows = att.history.map(function (h) {
      return {
        namaGelar: guruName,
        jabatan: jabatan,
        statusKehadiran: h.status,
        waktuDatang: h.waktuHadir ? c.formatTanggalWIB(h.waktuHadir, { shortMonth: true, withTime: true }).split(' ').slice(-1)[0] : '-',
        waktuPulang: '-',
        keterangan: h.namaKegiatan + (h.selisihMenit !== null && h.selisihMenit !== undefined ? ' (' + formatMenitLabel(h.selisihMenit) + ')' : '')
      };
    });

    var payload = {
      mode: 'kegiatan',
      title: 'Rekap Kehadiran Pribadi',
      subtitle: 'an. ' + guruName + ' \u2022 ' + att.hadir + ' dari ' + att.total + ' kegiatan (' + att.pct + '%)',
      settings: state.settings,
      assets: getMergedAssets(),
      rows: rows,
      summary: { totalGuru: 1, totalHadir: att.hadir, persenHadir: att.pct, totalSakit: 0, totalIzin: att.izinSakit, totalTanpaKeterangan: Math.max(0, att.total - att.hadir - att.izinSakit) }
    };

    if (format === 'docx') {
      if (ex && typeof ex.downloadRekapKehadiranDocx === 'function') { ex.downloadRekapKehadiranDocx(payload); return; }
      c.showToast('Modul DOCX belum siap. Coba lagi sesaat.', 'warning', 3500);
      return;
    }
    if (ex && typeof ex.printRekapKehadiran === 'function') { ex.printRekapKehadiran(payload); return; }
    c.showToast('Modul cetak belum siap. Coba lagi sesaat.', 'warning', 3500);
  }

  /* Rekap Kehadiran Per Kegiatan: 1 baris per guru, HANYA yang tercatat HADIR
   * (ada rekam presensi DATANG/PULANG) pada kegiatan terpilih. */
  function runRekapPerKegiatan(idKegiatan, format) {
    var c = Core();
    var ex = ExportDoc();
    var keg = state.kegiatanList.find(function (k) {
      return String(getField(k, ['ID_Kegiatan', 'idKegiatan'], '')) === idKegiatan;
    });
    var judulKeg = keg ? getField(keg, ['Nama_Kegiatan', 'namaKegiatan'], 'Kegiatan') : 'Kegiatan';
    var tglKeg = keg ? c.formatTanggalWIB(getField(keg, ['Mulai_WIB', 'mulaiWIB'], ''), { shortMonth: true, withDay: true }) : '-';

    var recByGuru = {};
    for (var i = 0; i < state.kehadiranList.length; i++) {
      var r = state.kehadiranList[i];
      if (String(getField(r, ['ID_Kegiatan', 'idKegiatan'], '')) !== idKegiatan) continue;
      var tp = String(getField(r, ['Tipe_Presensi', 'tipePresensi'], '')).toUpperCase();
      if (tp !== 'DATANG' && tp !== 'PULANG') continue;
      var gid = String(getField(r, ['ID_Guru', 'idGuru'], ''));
      if (!gid) continue;
      if (!recByGuru[gid]) recByGuru[gid] = {};
      recByGuru[gid][tp] = r;
    }

    var rows = [];
    for (var j = 0; j < state.guruPublicList.length; j++) {
      var g = state.guruPublicList[j];
      var gid2 = String(getField(g, ['ID_Guru', 'idGuru'], ''));
      var recs = recByGuru[gid2];
      if (!recs) continue; // hanya yang HADIR (ada rekam presensi)
      var datangRec = recs.DATANG, pulangRec = recs.PULANG;
      rows.push({
        namaGelar: getField(g, ['Nama_Gelar', 'namaGelar'], 'Guru'),
        jabatan: getField(g, ['Jabatan', 'jabatan'], 'Anggota'),
        statusKehadiran: 'HADIR',
        waktuDatang: datangRec ? c.formatTanggalWIB(getField(datangRec, ['Waktu_WIB', 'waktuWIB'], ''), { withTime: true }).split(' ').slice(-1)[0] : '-',
        waktuPulang: pulangRec ? c.formatTanggalWIB(getField(pulangRec, ['Waktu_WIB', 'waktuWIB'], ''), { withTime: true }).split(' ').slice(-1)[0] : '-',
        keterangan: '-'
      });
    }
    rows.sort(function (a, b) { return String(a.namaGelar).localeCompare(String(b.namaGelar), 'id'); });

    var payload = {
      mode: 'kegiatan',
      title: 'Rekap Kehadiran Per Kegiatan',
      subtitle: judulKeg + ' \u2022 ' + tglKeg,
      settings: state.settings,
      assets: getMergedAssets(),
      rows: rows,
      summary: { totalGuru: state.guruPublicList.length, totalHadir: rows.length, persenHadir: state.guruPublicList.length > 0 ? Math.round((rows.length / state.guruPublicList.length) * 100) : 0, totalSakit: 0, totalIzin: 0, totalTanpaKeterangan: Math.max(0, state.guruPublicList.length - rows.length) }
    };

    if (format === 'docx') {
      if (ex && typeof ex.downloadRekapKehadiranDocx === 'function') { ex.downloadRekapKehadiranDocx(payload); return; }
      c.showToast('Modul DOCX belum siap. Coba lagi sesaat.', 'warning', 3500);
      return;
    }
    if (ex && typeof ex.printRekapKehadiran === 'function') { ex.printRekapKehadiran(payload); return; }
    c.showToast('Modul cetak belum siap. Coba lagi sesaat.', 'warning', 3500);
  }

  /* ------------------------------------------------------------------------
   * 7. BOOTSTRAP UTAMA HALAMAN PORTAL (DOMContentLoaded)
   * ------------------------------------------------------------------------ */
  function initPortal() {
    var c = Core();
    var l = Layout();
    if (!c || !l) return;

    if (typeof c.registerServiceWorker === 'function') {
      c.registerServiceWorker();
    }

    var existingSess = c.getSession(SCOPE);
    var wasIdleLocked = false;
    if (existingSess && c.isSessionIdleLocked(SCOPE)) {
      c.clearSession(SCOPE);
      existingSess = null;
      wasIdleLocked = true;
    }
    state.session = existingSess;
    if (existingSess) state.guruProfile = existingSess.user || { idGuru: existingSess.uid, namaGelar: existingSess.namaGelar, jenisKelamin: existingSess.jenisKelamin, jabatan: existingSess.jabatan };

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

    global.addEventListener('online', function () {
      if (state.session) flushPortalQueue();
    });

    syncShellUi();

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
      recordPageVisit(state.activeTab);
      flushPortalQueue();
      loadScopeData(false, false);
      return;
    }

    c.bootPublic({ force: false })
      .then(function (res) { applyPublicBootstrap(res); })
      .finally(function () {
        syncShellUi();
        renderLoginView(wasIdleLocked);
      });
  }

  document.addEventListener('DOMContentLoaded', initPortal);
})(window);
