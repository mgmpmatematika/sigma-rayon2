/* ==========================================================================
 * SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2
 * Modul Galeri Bukti 9:16 & Rekap Kehadiran (window.KehadiranGaleri)
 * File: js/pages/kehadiran-galeri.js
 *
 * Tanggung Jawab (Langkah 27 / Sesi 26 — File #34):
 * 1. Tab Galeri Bukti Presensi 9:16:
 *    - Filter Kegiatan, Tipe Presensi, Status Record (AKTIF / VOID / SEMUA),
 *      serta pencarian cepat nama guru/keterangan.
 *    - Thumbnail Drive sz=w540 dengan atribut wajib referrerpolicy="no-referrer".
 *    - Antrean pemuatan gambar berbasis IntersectionObserver dengan batas
 *      ketat maksimal 4 permintaan gambar bersamaan (anti-throttle Drive).
 *    - Lightbox pratinjau penuh, pembatalan record (voidPresensi) dengan
 *      alasan wajib, serta Unduh Batch JSZip (maks. 5 foto per batch) lengkap
 *      fallback unduh satuan bila JSZip tidak tersedia atau sebagian gagal.
 * 2. Tab Rekap Kehadiran & Cetak Resmi:
 *    - Agregasi kehadiran per kegiatan (Hadir Lengkap / Datang / Pulang /
 *      Sakit / Izin / Belum Hadir) urut A–Z guru aktif lengkap kolom
 *      Status Kas dari proyeksi minimal Transaksi_Kas.
 *    - Ekspor resmi .pdf dan .docx ber-Kop Surat & Tanda Tangan Pengurus
 *      (terintegrasi dengan window.AppPrint serta memiliki generator mandiri
 *      via jsPDF / docx.js / print fallback agar selalu berfungsi).
 * ========================================================================== */

(function (global) {
  'use strict';

  var MAX_CONCURRENT_IMG = 4;
  var IMG_LOAD_TIMEOUT_MS = 20000;
  var MAX_BATCH_PHOTOS = 5;

  var BULAN_ID = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  var local = {
    ctx: null,
    galeri: {
      kegiatanId: '',
      tipe: 'SEMUA',
      statusRecord: 'AKTIF',
      search: '',
      selectedIds: [] // Maksimal 5 ID_Presensi berfoto untuk batch JSZip
    },
    rekap: {
      kegiatanId: '',
      statusFilter: 'SEMUA', // SEMUA | HADIR | SAKIT | IZIN | ALPHA
      kasFilter: 'SEMUA',    // SEMUA | LUNAS | BELUM
      search: ''
    },
    loader: {
      observer: null,
      queue: [],
      active: 0
    }
  };

  /* ------------------------------------------------------------------------
   * 1. ADAPTER AMAN AppCore, AppLayout & HELPER FORMAT
   * ------------------------------------------------------------------------ */
  function getCore() {
    return global.AppCore || {};
  }

  function getLayout() {
    return global.AppLayout || {};
  }

  function esc(val) {
    if (local.ctx && typeof local.ctx.esc === 'function') return local.ctx.esc(val);
    var Core = getCore();
    if (typeof Core.escapeHtml === 'function') return Core.escapeHtml(val);
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, type) {
    if (local.ctx && typeof local.ctx.toast === 'function') {
      local.ctx.toast(msg, type || 'info');
      return;
    }
    var Core = getCore();
    if (typeof Core.showToast === 'function') Core.showToast(msg, type || 'info');
  }

  function playSound(kind) {
    if (local.ctx && typeof local.ctx.playSound === 'function') {
      local.ctx.playSound(kind);
      return;
    }
    var Core = getCore();
    if (typeof Core.playSound === 'function') Core.playSound(kind);
  }

  function icon(name, size) {
    var Layout = getLayout();
    if (typeof Layout.getIcon === 'function') return Layout.getIcon(name, size || 16);
    return '';
  }

  function sanitizeFileName(name) {
    var Core = getCore();
    if (typeof Core.sanitizeFileName === 'function') return Core.sanitizeFileName(name);
    return String(name || 'sigma_r2')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 120);
  }

  function sortGuruAZ(list) {
    var Core = getCore();
    if (typeof Core.sortGuruAZ === 'function') return Core.sortGuruAZ(list.slice());
    return list.slice().sort(function (a, b) {
      var na = String(a.Nama_Gelar || a.namaGelar || '').trim();
      var nb = String(b.Nama_Gelar || b.namaGelar || '').trim();
      return na.localeCompare(nb, 'id', { sensitivity: 'base' });
    });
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

  function formatTanggal(val) {
    if (local.ctx && typeof local.ctx.formatTanggal === 'function') {
      return local.ctx.formatTanggal(val);
    }
    return val ? String(val).slice(0, 16).replace('T', ' ') : '-';
  }

  function formatJamWib(waktuStr) {
    var s = String(waktuStr || '').trim();
    if (!s) return '-';
    var match = s.match(/(\d{2}:\d{2})/);
    return match ? (match[1] + ' WIB') : s;
  }

  function formatDistance(meters) {
    if (local.ctx && typeof local.ctx.formatDistance === 'function') {
      return local.ctx.formatDistance(meters);
    }
    var m = Number(meters);
    if (!Number.isFinite(m) || m < 0) return '-';
    return m < 1000 ? (Math.round(m) + ' m') : ((m / 1000).toFixed(2) + ' km');
  }

  function getTodayWibLong() {
    var Core = getCore();
    var offset = typeof Core.getClockOffsetMs === 'function' ? Number(Core.getClockOffsetMs() || 0) : 0;
    var d = new Date(Date.now() + offset + 7 * 3600000);
    var dd = String(d.getUTCDate()).padStart(2, '0');
    var mm = BULAN_ID[d.getUTCMonth()] || '';
    var yyyy = d.getUTCFullYear();
    return dd + ' ' + mm + ' ' + yyyy;
  }

  function getThumbnailUrl(fileId, size) {
    var id = String(fileId || '').trim();
    if (!id) return '';
    return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=' + (size || 'w540');
  }

  function getDriveViewUrl(fileId) {
    var id = String(fileId || '').trim();
    return id ? ('https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view') : '';
  }

  function getDriveDirectDownloadUrl(fileId) {
    var id = String(fileId || '').trim();
    return id ? ('https://drive.google.com/uc?export=download&id=' + encodeURIComponent(id)) : '';
  }

  function getTipeBadgeClass(tipe) {
    if (tipe === 'DATANG') return 'bg-emerald-100 text-emerald-800';
    if (tipe === 'PULANG') return 'bg-blue-100 text-blue-800';
    if (tipe === 'SAKIT') return 'bg-rose-100 text-rose-800';
    if (tipe === 'IZIN') return 'bg-amber-100 text-amber-800';
    return 'bg-slate-100 text-slate-700';
  }

  function normalizeKasBadge(statusKasRaw) {
    var raw = String(statusKasRaw || '').trim().toUpperCase();
    if (!raw || raw === '-' || raw === 'N/A') {
      return { code: 'NONE', label: '-', cls: 'bg-slate-100 text-slate-500' };
    }
    if (raw === 'LUNAS' || raw === 'PAID' || raw === 'BEBAS' || raw === 'EXEMPT') {
      return {
        code: 'LUNAS',
        label: raw === 'BEBAS' || raw === 'EXEMPT' ? 'Bebas Kas' : 'Lunas',
        cls: 'bg-emerald-100 text-emerald-800'
      };
    }
    if (raw === 'SEBAGIAN' || raw === 'CICIL' || raw === 'PARTIAL') {
      return { code: 'BELUM', label: 'Sebagian', cls: 'bg-amber-100 text-amber-800' };
    }
    if (raw === 'BELUM' || raw === 'BELUM_LUNAS' || raw === 'BELUM BAYAR' || raw === 'TUNGGAK' || raw === 'UNPAID') {
      return { code: 'BELUM', label: 'Belum Lunas', cls: 'bg-rose-100 text-rose-800' };
    }
    return { code: 'OTHER', label: statusKasRaw, cls: 'bg-slate-100 text-slate-700' };
  }

  function triggerBlobDownload(blob, fileName) {
    var url = URL.createObjectURL(blob);
    try {
      var a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      global.setTimeout(function () {
        try { URL.revokeObjectURL(url); } catch (_) {}
      }, 2500);
    }
  }

  function base64ToBlob(base64Str, mimeType) {
    var clean = String(base64Str || '');
    var commaIdx = clean.indexOf(',');
    if (commaIdx >= 0) clean = clean.slice(commaIdx + 1);
    var bin = global.atob(clean);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType || 'image/jpeg' });
  }

  function dataUrlToUint8Array(dataUrl) {
    var s = String(dataUrl || '');
    if (s.indexOf('data:image/') !== 0) return null;
    var commaIdx = s.indexOf(',');
    if (commaIdx < 0) return null;
    try {
      var bin = global.atob(s.slice(commaIdx + 1));
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch (_) {
      return null;
    }
  }

  function getSortedKegiatanList(ctx) {
    var st = ctx.getState();
    var list = (st.kegiatan || []).slice();
    list.sort(function (a, b) {
      if (a.Is_Current && !b.Is_Current) return -1;
      if (!a.Is_Current && b.Is_Current) return 1;
      return String(b.Mulai_WIB || '').localeCompare(String(a.Mulai_WIB || ''));
    });
    return list;
  }

  function resolveDefaultKegiatanId(ctx, currentId, allowAll) {
    var list = getSortedKegiatanList(ctx);
    if (allowAll && currentId === 'SEMUA') return 'SEMUA';
    if (currentId && list.some(function (k) { return k.ID_Kegiatan === currentId; })) {
      return currentId;
    }
    var active = ctx.getActiveKegiatan();
    if (active) return active.ID_Kegiatan;
    var latest = ctx.getLatestKegiatan();
    if (latest) return latest.ID_Kegiatan;
    return allowAll ? 'SEMUA' : '';
  }

  /* ------------------------------------------------------------------------
   * 2. ANTREAN PEMUATAN GAMBAR (IntersectionObserver, MAKS. 4 BERSAMAAN)
   * ------------------------------------------------------------------------ */
  function cleanupImageLoader() {
    if (local.loader.observer) {
      try { local.loader.observer.disconnect(); } catch (_) {}
      local.loader.observer = null;
    }
    local.loader.queue = [];
    local.loader.active = 0;
  }

  function pumpImageQueue() {
    while (local.loader.active < MAX_CONCURRENT_IMG && local.loader.queue.length > 0) {
      var img = local.loader.queue.shift();
      if (!img || !img.isConnected) continue;
      var src = img.getAttribute('data-src');
      if (!src || img.getAttribute('data-loaded') === '1') continue;

      startSingleImageLoad(img, src);
    }
  }

  function startSingleImageLoad(img, src) {
    local.loader.active += 1;
    var settled = false;
    var card = img.closest('[data-gal-card]');
    var skel = card ? card.querySelector('[data-gal-skel]') : null;
    var errBox = card ? card.querySelector('[data-gal-err]') : null;

    var finish = function (ok) {
      if (settled) return;
      settled = true;
      global.clearTimeout(timerId);
      local.loader.active = Math.max(0, local.loader.active - 1);

      if (skel) skel.classList.add('hidden');
      if (ok) {
        img.setAttribute('data-loaded', '1');
        img.classList.remove('opacity-0');
        img.classList.add('opacity-100');
        if (errBox) errBox.classList.add('hidden');
      } else {
        img.classList.add('hidden');
        if (errBox) errBox.classList.remove('hidden');
      }
      pumpImageQueue();
    };

    var timerId = global.setTimeout(function () {
      finish(false);
    }, IMG_LOAD_TIMEOUT_MS);

    img.onload = function () { finish(true); };
    img.onerror = function () { finish(false); };
    img.src = src;
  }

  function setupLazyGalleryImages(host) {
    cleanupImageLoader();
    var imgs = Array.prototype.slice.call(host.querySelectorAll('img[data-gal-lazy="1"]'));
    if (imgs.length === 0) return;

    if (typeof global.IntersectionObserver === 'function') {
      local.loader.observer = new global.IntersectionObserver(function (entries, obs) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var target = entry.target;
          obs.unobserve(target);
          local.loader.queue.push(target);
        });
        pumpImageQueue();
      }, {
        root: null,
        rootMargin: '160px 0px',
        threshold: 0.01
      });

      imgs.forEach(function (img) {
        local.loader.observer.observe(img);
      });
    } else {
      imgs.forEach(function (img) {
        local.loader.queue.push(img);
      });
      pumpImageQueue();
    }
  }

  /* ------------------------------------------------------------------------
   * 3. TAB GALERI BUKTI PRESENSI 9:16
   * ------------------------------------------------------------------------ */
  function getFilteredGaleriRecords(ctx) {
    var st = ctx.getState();
    var g = local.galeri;
    var q = g.search.trim().toLowerCase();

    var rows = (st.presensi || []).filter(function (rec) {
      if (g.kegiatanId && g.kegiatanId !== 'SEMUA' && rec.ID_Kegiatan !== g.kegiatanId) return false;
      if (g.tipe !== 'SEMUA' && rec.Tipe_Presensi !== g.tipe) return false;
      if (g.statusRecord !== 'SEMUA' && rec.Status_Record !== g.statusRecord) return false;

      if (q) {
        var guru = ctx.getGuruById(rec.ID_Guru);
        var keg = ctx.getKegiatanById(rec.ID_Kegiatan);
        var hay = [
          guru ? guru.Nama_Gelar : rec.ID_Guru,
          keg ? keg.Nama_Kegiatan : rec.ID_Kegiatan,
          rec.Tipe_Presensi,
          rec.Keterangan,
          rec.Alasan_Void
        ].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    // Terbaru di atas
    rows.sort(function (a, b) {
      var ta = String(a.Waktu_WIB || a.Created_At || '');
      var tb = String(b.Waktu_WIB || b.Created_At || '');
      return tb.localeCompare(ta);
    });
    return rows;
  }

  function pruneSelectedIds(visibleRows) {
    var validSet = {};
    visibleRows.forEach(function (r) {
      if (r.File_ID_Drive) validSet[r.ID_Presensi] = true;
    });
    local.galeri.selectedIds = local.galeri.selectedIds.filter(function (id) {
      return !!validSet[id];
    }).slice(0, MAX_BATCH_PHOTOS);
  }

  function renderGaleri(host, ctx) {
    if (!host || !ctx) return;
    local.ctx = ctx;
    if (typeof ctx.stopCameraStream === 'function') ctx.stopCameraStream();

    var kegList = getSortedKegiatanList(ctx);
    local.galeri.kegiatanId = resolveDefaultKegiatanId(ctx, local.galeri.kegiatanId, true);

    var records = getFilteredGaleriRecords(ctx);
    pruneSelectedIds(records);

    var withPhotoCount = records.filter(function (r) { return !!r.File_ID_Drive; }).length;
    var selectedCount = local.galeri.selectedIds.length;

    host.innerHTML =
      '<div class="space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-3.5">' +
          '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">' +
            '<div>' +
              '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Galeri Bukti Presensi 9:16</h1>' +
              '<p class="text-xs text-slate-500 mt-0.5">Pratinjau ber-watermark, pembatalan (Void) beralasan, dan unduh batch ZIP maks. 5 foto.</p>' +
            '</div>' +
            '<div class="flex items-center gap-2 flex-wrap">' +
              '<button type="button" id="btn-gal-select-top5" class="btn-secondary text-xs"' + (withPhotoCount === 0 ? ' disabled' : '') + '>Pilih 5 Foto</button>' +
              (selectedCount > 0
                ? '<button type="button" id="btn-gal-clear-sel" class="px-3 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Reset (' + selectedCount + ')</button>'
                : '') +
              '<button type="button" id="btn-gal-batch-zip" class="btn-primary text-xs"' + (selectedCount === 0 ? ' disabled' : '') + '>' +
                icon('download', 14) +
                '<span>Unduh ZIP (' + selectedCount + '/' + MAX_BATCH_PHOTOS + ')</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">' +
            '<div>' +
              '<label class="form-label" for="gal-filter-keg">Kegiatan</label>' +
              '<select id="gal-filter-keg" class="select-field text-xs font-bold">' +
                '<option value="SEMUA"' + (local.galeri.kegiatanId === 'SEMUA' ? ' selected' : '') + '>Semua Kegiatan</option>' +
                kegList.map(function (k) {
                  var sel = k.ID_Kegiatan === local.galeri.kegiatanId ? ' selected' : '';
                  var tag = k.Is_Current && k.Status_Kegiatan === 'AKTIF' ? ' [AKTIF]' : '';
                  return '<option value="' + esc(k.ID_Kegiatan) + '"' + sel + '>' + esc(k.Nama_Kegiatan + tag) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="gal-filter-tipe">Tipe Presensi</label>' +
              '<select id="gal-filter-tipe" class="select-field text-xs font-bold">' +
                ['SEMUA', 'DATANG', 'PULANG', 'SAKIT', 'IZIN'].map(function (t) {
                  var sel = local.galeri.tipe === t ? ' selected' : '';
                  return '<option value="' + t + '"' + sel + '>' + (t === 'SEMUA' ? 'Semua Tipe' : t) + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="gal-filter-status">Status Record</label>' +
              '<select id="gal-filter-status" class="select-field text-xs font-bold">' +
                '<option value="AKTIF"' + (local.galeri.statusRecord === 'AKTIF' ? ' selected' : '') + '>Aktif Saja</option>' +
                '<option value="VOID"' + (local.galeri.statusRecord === 'VOID' ? ' selected' : '') + '>Dibatalkan (Void)</option>' +
                '<option value="SEMUA"' + (local.galeri.statusRecord === 'SEMUA' ? ' selected' : '') + '>Semua Status</option>' +
              '</select>' +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="gal-filter-search">Cari Guru / Catatan</label>' +
              '<input id="gal-filter-search" type="search" value="' + esc(local.galeri.search) + '" placeholder="Ketik nama guru..." class="input-field text-xs">' +
            '</div>' +
          '</div>' +

          '<div class="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-500 pt-1 border-t border-slate-100">' +
            '<span>Menampilkan <strong>' + records.length + '</strong> presensi (<strong>' + withPhotoCount + '</strong> dengan foto Drive).</span>' +
            '<span>Pemuatan antrean aman: maks. <strong>' + MAX_CONCURRENT_IMG + '</strong> foto bersamaan.</span>' +
          '</div>' +
        '</div>' +

        (records.length === 0
          ? renderEmptyBlock('Belum Ada Bukti Presensi', 'Belum ada data presensi yang cocok dengan filter saat ini. Catat presensi baru di tab Presensi atau ubah filter.')
          : '<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">' +
              records.map(function (rec) {
                return buildGaleriCardHtml(rec, ctx);
              }).join('') +
            '</div>') +
      '</div>';

    bindGaleriEvents(host, ctx, records);
    setupLazyGalleryImages(host);
  }

  function renderEmptyBlock(title, desc) {
    var Layout = getLayout();
    if (typeof Layout.renderEmptyState === 'function') {
      return Layout.renderEmptyState({ icon: 'image', title: title, description: desc });
    }
    return (
      '<div class="rounded-3xl bg-white border border-slate-200/80 p-8 text-center">' +
        '<div class="text-sm font-extrabold text-slate-800">' + esc(title) + '</div>' +
        '<p class="text-xs text-slate-500 mt-1">' + esc(desc) + '</p>' +
      '</div>'
    );
  }

  function buildGaleriCardHtml(rec, ctx) {
    var guru = ctx.getGuruById(rec.ID_Guru);
    var namaGuru = guru ? guru.Nama_Gelar : (rec.ID_Guru || 'Guru');
    var isVoid = rec.Status_Record === 'VOID';
    var hasPhoto = !!rec.File_ID_Drive;
    var isSelected = local.galeri.selectedIds.indexOf(rec.ID_Presensi) !== -1;
    var thumbUrl = hasPhoto ? getThumbnailUrl(rec.File_ID_Drive, 'w540') : '';

    return (
      '<article data-gal-card="' + esc(rec.ID_Presensi) + '" class="rounded-3xl bg-white border ' +
        (isSelected ? 'border-blue-500 ring-2 ring-blue-100' : (isVoid ? 'border-rose-200 opacity-85' : 'border-slate-200/80')) +
        ' overflow-hidden shadow-sm flex flex-col">' +

        '<div class="relative bg-slate-900 overflow-hidden" style="aspect-ratio:9/16;">' +
          (hasPhoto
            ? '<div data-gal-skel class="absolute inset-0 bg-slate-200 animate-pulse flex items-center justify-center text-[11px] font-bold text-slate-400">Memuat foto...</div>' +
              '<img data-gal-lazy="1" data-src="' + esc(thumbUrl) + '" referrerpolicy="no-referrer" alt="Foto presensi ' + esc(namaGuru) + '" class="w-full h-full object-cover opacity-0 transition-opacity duration-300 cursor-pointer" data-gal-open="' + esc(rec.ID_Presensi) + '">' +
              '<div data-gal-err class="hidden absolute inset-0 bg-slate-900/95 text-slate-200 p-3 flex flex-col items-center justify-center text-center gap-2">' +
                '<div class="text-[11px] font-bold">Pratinjau Drive belum termuat</div>' +
                '<div class="flex items-center gap-1.5 flex-wrap justify-center">' +
                  '<button type="button" data-gal-retry="' + esc(rec.ID_Presensi) + '" class="px-2.5 py-1 rounded-xl bg-blue-600 text-white text-[10px] font-bold">Coba Lagi</button>' +
                  '<a href="' + esc(getDriveViewUrl(rec.File_ID_Drive)) + '" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-xl bg-white/15 text-white text-[10px] font-bold">Buka Drive</a>' +
                '</div>' +
              '</div>'
            : '<button type="button" data-gal-open="' + esc(rec.ID_Presensi) + '" class="w-full h-full bg-gradient-to-b from-slate-800 to-slate-900 text-slate-200 p-4 flex flex-col items-center justify-center text-center gap-2">' +
                '<span class="px-3 py-1 rounded-full text-[11px] font-extrabold ' + getTipeBadgeClass(rec.Tipe_Presensi) + '">' + esc(rec.Tipe_Presensi) + '</span>' +
                '<div class="text-xs font-bold">Tanpa Lampiran Foto</div>' +
                (rec.Keterangan ? '<p class="text-[11px] text-slate-300 line-clamp-4 leading-relaxed">' + esc(rec.Keterangan) + '</p>' : '') +
              '</button>') +

          '<div class="absolute top-2 left-2 flex items-center gap-1 flex-wrap">' +
            '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold shadow-sm ' + getTipeBadgeClass(rec.Tipe_Presensi) + '">' + esc(rec.Tipe_Presensi) + '</span>' +
            (isVoid ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-600 text-white shadow-sm">VOID</span>' : '') +
          '</div>' +

          (hasPhoto
            ? '<label class="absolute top-2 right-2 w-7 h-7 rounded-xl bg-white/90 backdrop-blur flex items-center justify-center shadow cursor-pointer" title="Pilih untuk unduh batch ZIP (maks. 5)">' +
                '<input type="checkbox" data-gal-select="' + esc(rec.ID_Presensi) + '"' + (isSelected ? ' checked' : '') + ' class="w-4 h-4 accent-blue-600 cursor-pointer">' +
              '</label>'
            : '') +
        '</div>' +

        '<div class="p-3 flex-1 flex flex-col justify-between gap-2">' +
          '<div class="min-w-0">' +
            '<div class="text-xs font-extrabold text-slate-900 truncate" title="' + esc(namaGuru) + '">' + esc(namaGuru) + '</div>' +
            '<div class="text-[11px] text-slate-500 mt-0.5">' + esc(formatJamWib(rec.Waktu_WIB)) +
              (rec.Jarak_Meter !== null && rec.Tipe_Presensi !== 'SAKIT' && rec.Tipe_Presensi !== 'IZIN'
                ? (' • ' + esc(formatDistance(rec.Jarak_Meter)))
                : '') +
            '</div>' +
            (isVoid && rec.Alasan_Void
              ? '<div class="text-[10px] font-semibold text-rose-700 mt-1 line-clamp-2">Void: ' + esc(rec.Alasan_Void) + '</div>'
              : (rec.Keterangan
                  ? '<div class="text-[10px] text-slate-500 mt-1 line-clamp-2">' + esc(rec.Keterangan) + '</div>'
                  : '')) +
          '</div>' +

          '<div class="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100">' +
            '<button type="button" data-gal-open="' + esc(rec.ID_Presensi) + '" class="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold">Detail</button>' +
            (!isVoid
              ? '<button type="button" data-gal-void="' + esc(rec.ID_Presensi) + '" class="px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold">Void</button>'
              : '<span class="text-[10px] font-bold text-rose-600">Dibatalkan</span>') +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function bindGaleriEvents(host, ctx, records) {
    var recMap = {};
    records.forEach(function (r) { recMap[r.ID_Presensi] = r; });

    var selKeg = host.querySelector('#gal-filter-keg');
    if (selKeg) {
      selKeg.addEventListener('change', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        local.galeri.kegiatanId = selKeg.value;
        local.galeri.selectedIds = [];
        renderGaleri(host, ctx);
      });
    }

    var selTipe = host.querySelector('#gal-filter-tipe');
    if (selTipe) {
      selTipe.addEventListener('change', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        local.galeri.tipe = selTipe.value;
        renderGaleri(host, ctx);
      });
    }

    var selStatus = host.querySelector('#gal-filter-status');
    if (selStatus) {
      selStatus.addEventListener('change', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        local.galeri.statusRecord = selStatus.value;
        renderGaleri(host, ctx);
      });
    }

    var searchInp = host.querySelector('#gal-filter-search');
    if (searchInp) {
      searchInp.addEventListener('input', function () {
        var pos = searchInp.selectionStart;
        local.galeri.search = searchInp.value;
        ctx.touchActivity();
        renderGaleri(host, ctx);
        var restored = host.querySelector('#gal-filter-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var btnTop5 = host.querySelector('#btn-gal-select-top5');
    if (btnTop5) {
      btnTop5.addEventListener('click', function () {
        ctx.touchActivity();
        local.galeri.selectedIds = records
          .filter(function (r) { return !!r.File_ID_Drive; })
          .slice(0, MAX_BATCH_PHOTOS)
          .map(function (r) { return r.ID_Presensi; });
        renderGaleri(host, ctx);
      });
    }

    var btnClearSel = host.querySelector('#btn-gal-clear-sel');
    if (btnClearSel) {
      btnClearSel.addEventListener('click', function () {
        ctx.touchActivity();
        local.galeri.selectedIds = [];
        renderGaleri(host, ctx);
      });
    }

    var btnBatchZip = host.querySelector('#btn-gal-batch-zip');
    if (btnBatchZip) {
      btnBatchZip.addEventListener('click', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        var chosen = local.galeri.selectedIds.map(function (id) { return recMap[id]; }).filter(Boolean);
        handleBatchZipDownload(chosen, ctx, btnBatchZip);
      });
    }

    host.querySelectorAll('[data-gal-select]').forEach(function (chk) {
      chk.addEventListener('change', function () {
        ctx.touchActivity();
        var id = chk.getAttribute('data-gal-select');
        var idx = local.galeri.selectedIds.indexOf(id);
        if (chk.checked) {
          if (idx === -1) {
            if (local.galeri.selectedIds.length >= MAX_BATCH_PHOTOS) {
              chk.checked = false;
              toast('Maksimal ' + MAX_BATCH_PHOTOS + ' foto per unduhan batch ZIP agar memori peramban tetap aman.', 'warning');
              return;
            }
            local.galeri.selectedIds.push(id);
          }
        } else if (idx !== -1) {
          local.galeri.selectedIds.splice(idx, 1);
        }
        renderGaleri(host, ctx);
      });
    });

    host.querySelectorAll('[data-gal-open]').forEach(function (el) {
      el.addEventListener('click', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        var rec = recMap[el.getAttribute('data-gal-open')];
        if (rec) openDetailModal(rec, ctx, host);
      });
    });

    host.querySelectorAll('[data-gal-void]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        var rec = recMap[btn.getAttribute('data-gal-void')];
        if (rec) openVoidModal(rec, ctx, host);
      });
    });

    host.querySelectorAll('[data-gal-retry]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var card = btn.closest('[data-gal-card]');
        if (!card) return;
        var img = card.querySelector('img[data-gal-lazy="1"]');
        var skel = card.querySelector('[data-gal-skel]');
        var errBox = card.querySelector('[data-gal-err]');
        if (!img) return;
        var baseUrl = img.getAttribute('data-src');
        if (!baseUrl) return;
        if (errBox) errBox.classList.add('hidden');
        if (skel) skel.classList.remove('hidden');
        img.classList.remove('hidden');
        img.classList.add('opacity-0');
        img.removeAttribute('data-loaded');
        startSingleImageLoad(img, baseUrl + '&cb=' + Date.now());
      });
    });
  }

  /* ------------------------------------------------------------------------
   * 4. MODAL DETAIL LIGHTBOX, VOID PRESENSI & UNDUH BATCH JSZIP + FALLBACK
   * ------------------------------------------------------------------------ */
  function openDetailModal(rec, ctx, host) {
    var Layout = getLayout();
    var guru = ctx.getGuruById(rec.ID_Guru);
    var keg = ctx.getKegiatanById(rec.ID_Kegiatan);
    var isVoid = rec.Status_Record === 'VOID';
    var hasPhoto = !!rec.File_ID_Drive;
    var fullThumb = hasPhoto ? getThumbnailUrl(rec.File_ID_Drive, 'w1000') : '';

    Layout.openModal({
      id: 'gal-modal-detail',
      title: guru ? guru.Nama_Gelar : (rec.ID_Guru || 'Detail Presensi'),
      subtitle: (keg ? keg.Nama_Kegiatan : rec.ID_Kegiatan) + ' • ' + rec.Tipe_Presensi,
      bodyHtml:
        '<div class="space-y-3">' +
          (hasPhoto
            ? '<div class="mx-auto rounded-2xl overflow-hidden bg-slate-900 border border-slate-200" style="max-width:290px;aspect-ratio:9/16;">' +
                '<img src="' + esc(fullThumb) + '" referrerpolicy="no-referrer" alt="Foto bukti presensi penuh" class="w-full h-full object-cover">' +
              '</div>'
            : '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-center text-xs text-slate-600">Tidak ada lampiran foto pada catatan ' + esc(rec.Tipe_Presensi) + ' ini.</div>') +

          '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1.5">' +
            '<div class="flex items-center justify-between gap-2">' +
              '<span class="text-slate-500">Status Record</span>' +
              '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + (isVoid ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800') + '">' + esc(rec.Status_Record) + '</span>' +
            '</div>' +
            '<div class="flex items-center justify-between gap-2"><span class="text-slate-500">Waktu WIB</span><strong class="text-slate-900">' + esc(rec.Waktu_WIB || '-') + '</strong></div>' +
            (rec.Tipe_Presensi !== 'SAKIT' && rec.Tipe_Presensi !== 'IZIN'
              ? '<div class="flex items-center justify-between gap-2"><span class="text-slate-500">Jarak / Akurasi</span><strong class="text-slate-900">' + esc(formatDistance(rec.Jarak_Meter)) + (rec.Akurasi_Meter ? (' (±' + rec.Akurasi_Meter + ' m)') : '') + '</strong></div>'
              : '') +
            (rec.Lat_Teks && rec.Lng_Teks
              ? '<div class="flex items-center justify-between gap-2"><span class="text-slate-500">Koordinat</span><span class="font-mono text-[11px]">' + esc(rec.Lat_Teks + ', ' + rec.Lng_Teks) + '</span></div>'
              : '') +
            (rec.Keterangan
              ? '<div class="pt-1 border-t border-slate-200/80"><span class="text-slate-500 block text-[11px]">Keterangan:</span><div class="font-semibold text-slate-800 mt-0.5">' + esc(rec.Keterangan) + '</div></div>'
              : '') +
            (isVoid
              ? '<div class="pt-1 border-t border-rose-200 text-rose-800"><span class="block text-[11px] font-bold">Alasan Void:</span><div class="mt-0.5">' + esc(rec.Alasan_Void || '-') + '</div><div class="text-[10px] opacity-80 mt-0.5">Oleh: ' + esc(rec.Void_By || '-') + ' • ' + esc(rec.Void_At || '-') + '</div></div>'
              : '') +
          '</div>' +
        '</div>',
      footerHtml:
        (hasPhoto
          ? '<button type="button" id="btn-det-dl-single" class="btn-secondary text-xs">Unduh Foto</button>' +
            '<a href="' + esc(getDriveViewUrl(rec.File_ID_Drive)) + '" target="_blank" rel="noopener noreferrer" class="btn-secondary text-xs">Buka Drive</a>'
          : '') +
        (!isVoid
          ? '<button type="button" id="btn-det-void" class="px-3.5 py-2 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold">Batalkan (Void)</button>'
          : '') +
        '<button type="button" class="btn-primary text-xs" data-modal-close="gal-modal-detail">Tutup</button>',
      onMount: function (el, mid) {
        var btnSingle = el.querySelector('#btn-det-dl-single');
        if (btnSingle) {
          btnSingle.addEventListener('click', function () {
            downloadSinglePhoto(rec, ctx, btnSingle);
          });
        }
        var btnVoid = el.querySelector('#btn-det-void');
        if (btnVoid) {
          btnVoid.addEventListener('click', function () {
            Layout.closeModal(mid);
            openVoidModal(rec, ctx, host);
          });
        }
      }
    });
  }

  function openVoidModal(rec, ctx, host) {
    var Layout = getLayout();
    var guru = ctx.getGuruById(rec.ID_Guru);
    var keg = ctx.getKegiatanById(rec.ID_Kegiatan);

    Layout.openModal({
      id: 'gal-modal-void',
      title: 'Batalkan (Void) Presensi',
      subtitle: (guru ? guru.Nama_Gelar : rec.ID_Guru) + ' — ' + rec.Tipe_Presensi,
      bodyHtml:
        '<form id="form-gal-void" class="space-y-3" novalidate>' +
          '<div class="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 leading-relaxed">' +
            'Pembatalan (<strong>VOID</strong>) tetap menyimpan jejak audit pada sheet <code>Presensi</code> &amp; <code>Log_Aktivitas</code>, serta membuka kembali slot presensi guru ini pada kegiatan <strong>' + esc(keg ? keg.Nama_Kegiatan : rec.ID_Kegiatan) + '</strong>.' +
          '</div>' +
          '<div>' +
            '<label class="form-label" for="gal-void-reason">Alasan Pembatalan <span class="text-rose-500">*</span></label>' +
            '<textarea id="gal-void-reason" rows="3" maxlength="250" class="textarea-field text-xs" placeholder="Contoh: Salah pilih nama guru / foto buram sehingga perlu diulang..." required></textarea>' +
          '</div>' +
        '</form>',
      footerHtml:
        '<button type="button" class="btn-secondary text-xs" data-modal-close="gal-modal-void">Batal</button>' +
        '<button type="submit" form="form-gal-void" id="btn-gal-void-submit" class="px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold">Konfirmasi Void</button>',
      onMount: function (el, mid) {
        var form = el.querySelector('#form-gal-void');
        var reasonEl = el.querySelector('#gal-void-reason');
        var submitBtn = el.querySelector('#btn-gal-void-submit');
        if (reasonEl) reasonEl.focus();

        if (form) {
          form.addEventListener('submit', function (ev) {
            ev.preventDefault();
            if (ctx.enforceIdleCheck()) return;
            var alasan = reasonEl ? reasonEl.value.trim() : '';
            if (alasan.length < 5) {
              toast('Tuliskan alasan pembatalan minimal 5 karakter.', 'warning');
              return;
            }

            withSubmitLock('gal-void-' + rec.ID_Presensi, submitBtn, function () {
              var Core = getCore();
              var ses = ctx.getSession();
              return Core.request('voidPresensi', {
                scope: ctx.scope,
                token: ses ? ses.token : '',
                idPresensi: rec.ID_Presensi,
                ID_Presensi: rec.ID_Presensi,
                alasanVoid: alasan,
                Alasan_Void: alasan
              }, { noRetry: true }).then(function (res) {
                if (!res || !res.ok) {
                  playSound('error');
                  ctx.handleApiError(res && res.error, 'Gagal membatalkan presensi.');
                  return;
                }

                var st = ctx.getState();
                var updated = (st.presensi || []).map(function (item) {
                  if (item.ID_Presensi !== rec.ID_Presensi) return item;
                  return Object.assign({}, item, {
                    Status_Record: 'VOID',
                    Alasan_Void: alasan,
                    Void_By: ses ? (ses.namaGelar || ses.uid || '') : '',
                    Void_At: new Date().toISOString().slice(0, 19).replace('T', ' ')
                  });
                });
                ctx.setState({ presensi: updated });
                Layout.closeModal(mid);
                playSound('success');
                toast('Presensi berhasil dibatalkan (VOID).', 'success');
                renderGaleri(host, ctx);
                ctx.syncAfterMutation();
              }).catch(function () {
                playSound('error');
                toast('Koneksi terputus saat membatalkan presensi.', 'error');
              });
            });
          });
        }
      }
    });
  }

  function buildPhotoExportFileName(rec, ctx, index) {
    var guru = ctx.getGuruById(rec.ID_Guru);
    var nama = guru ? guru.Nama_Gelar : rec.ID_Guru;
    var prefix = String(index + 1).padStart(2, '0');
    return sanitizeFileName(prefix + '_' + nama + '_' + rec.Tipe_Presensi + '_' + (rec.Tanggal_WIB || 'foto')) + '.jpg';
  }

  function downloadSinglePhoto(rec, ctx, btnEl) {
    if (!rec || !rec.File_ID_Drive) return;
    var Core = getCore();
    var ses = ctx.getSession();
    var fileName = buildPhotoExportFileName(rec, ctx, 0);

    withSubmitLock('gal-dl-one-' + rec.ID_Presensi, btnEl, function () {
      return Core.request('getPresensiPhotosBatch', {
        scope: ctx.scope,
        token: ses ? ses.token : '',
        fileIds: [rec.File_ID_Drive],
        items: [{ idPresensi: rec.ID_Presensi, fileId: rec.File_ID_Drive }]
      }, { timeoutMs: 45000, noRetry: true }).then(function (res) {
        var list = extractBatchFilesList(res);
        var hit = list.find(function (f) { return f.base64; });
        if (hit && hit.base64) {
          var blob = base64ToBlob(hit.base64, hit.mimeType || 'image/jpeg');
          hit.base64 = null;
          triggerBlobDownload(blob, fileName);
          toast('Foto berhasil diunduh.', 'success');
          return;
        }
        // Fallback unduh satuan langsung via Google Drive
        global.open(getDriveDirectDownloadUrl(rec.File_ID_Drive), '_blank', 'noopener,noreferrer');
        toast('Membuka tautan unduhan satuan dari Google Drive.', 'info');
      }).catch(function () {
        global.open(getDriveDirectDownloadUrl(rec.File_ID_Drive), '_blank', 'noopener,noreferrer');
        toast('Membuka tautan unduhan satuan dari Google Drive.', 'info');
      });
    });
  }

  function extractBatchFilesList(res) {
    if (!res || !res.ok || !res.data) return [];
    var raw = res.data.files || res.data.photos || res.data.items || (Array.isArray(res.data) ? res.data : []);
    if (!Array.isArray(raw)) return [];
    return raw.map(function (item) {
      var r = item || {};
      return {
        fileId: String(r.fileId || r.File_ID_Drive || r.id || '').trim(),
        idPresensi: String(r.idPresensi || r.ID_Presensi || '').trim(),
        fileName: String(r.fileName || r.name || '').trim(),
        mimeType: String(r.mimeType || 'image/jpeg').trim(),
        base64: r.base64 || r.dataBase64 || r.contentBase64 || r.dataUrl || '',
        error: r.error || ''
      };
    });
  }

  function handleBatchZipDownload(records, ctx, btnEl) {
    var list = (records || []).filter(function (r) { return !!r.File_ID_Drive; }).slice(0, MAX_BATCH_PHOTOS);
    if (list.length === 0) {
      toast('Pilih minimal 1 foto (maks. ' + MAX_BATCH_PHOTOS + ') terlebih dahulu.', 'warning');
      return;
    }

    var Core = getCore();
    var ses = ctx.getSession();

    withSubmitLock('gal-batch-zip', btnEl, function () {
      toast('Mengambil ' + list.length + ' foto dari server untuk dikemas...', 'info');
      return Core.request('getPresensiPhotosBatch', {
        scope: ctx.scope,
        token: ses ? ses.token : '',
        fileIds: list.map(function (r) { return r.File_ID_Drive; }),
        items: list.map(function (r) { return { idPresensi: r.ID_Presensi, fileId: r.File_ID_Drive }; })
      }, { timeoutMs: 60000, noRetry: true }).then(function (res) {
        if (!res || !res.ok) {
          openFallbackSingleDownloadModal(list, ctx, 'Server tidak dapat mengemas batch ZIP saat ini. Gunakan tautan unduh satuan di bawah.');
          return;
        }

        var fetched = extractBatchFilesList(res);
        var byFileId = {};
        fetched.forEach(function (f) {
          if (f.fileId && f.base64) byFileId[f.fileId] = f;
        });

        var readyItems = [];
        var failedRecords = [];
        list.forEach(function (rec, idx) {
          var hit = byFileId[rec.File_ID_Drive];
          if (hit && hit.base64) {
            readyItems.push({
              rec: rec,
              fileName: buildPhotoExportFileName(rec, ctx, idx),
              base64: hit.base64,
              mimeType: hit.mimeType || 'image/jpeg'
            });
          } else {
            failedRecords.push(rec);
          }
        });

        if (readyItems.length === 0) {
          openFallbackSingleDownloadModal(list, ctx, 'Data foto batch kosong. Gunakan unduh satuan langsung dari Google Drive.');
          return;
        }

        // Jika JSZip tersedia -> kemas ke .zip (compression STORE karena JPEG sudah terkompresi)
        if (typeof global.JSZip === 'function') {
          var zip = new global.JSZip();
          readyItems.forEach(function (item) {
            var b64 = String(item.base64 || '');
            var cIdx = b64.indexOf(',');
            var rawB64 = cIdx >= 0 ? b64.slice(cIdx + 1) : b64;
            zip.file(item.fileName, rawB64, { base64: true });
            item.base64 = null; // Segera lepas referensi memori
          });

          return zip.generateAsync({ type: 'blob', compression: 'STORE' }).then(function (zipBlob) {
            var keg = local.galeri.kegiatanId !== 'SEMUA' ? ctx.getKegiatanById(local.galeri.kegiatanId) : null;
            var zipName = sanitizeFileName('SIGMA_Bukti_' + (keg ? keg.Nama_Kegiatan : 'Presensi') + '_' + readyItems.length + 'Foto') + '.zip';
            triggerBlobDownload(zipBlob, zipName);
            playSound('success');
            toast('Berhasil mengunduh ZIP berisi ' + readyItems.length + ' foto.', 'success');

            if (failedRecords.length > 0) {
              openFallbackSingleDownloadModal(failedRecords, ctx, failedRecords.length + ' foto gagal masuk ke ZIP. Unduh satu per satu di bawah:');
            }
          }).catch(function () {
            openFallbackSingleDownloadModal(list, ctx, 'Gagal menyusun arsip ZIP di peramban. Silakan unduh satu per satu di bawah.');
          });
        }

        // Fallback satuan otomatis bila JSZip tidak tersedia
        readyItems.forEach(function (item, idx) {
          global.setTimeout(function () {
            try {
              var blob = base64ToBlob(item.base64, item.mimeType);
              item.base64 = null;
              triggerBlobDownload(blob, item.fileName);
            } catch (_) {}
          }, idx * 350);
        });
        toast('Pustaka JSZip tidak tersedia. Mengunduh ' + readyItems.length + ' foto secara satuan...', 'warning');
        if (failedRecords.length > 0) {
          openFallbackSingleDownloadModal(failedRecords, ctx, 'Sebagian foto memerlukan unduhan satuan langsung dari Google Drive:');
        }
      }).catch(function () {
        openFallbackSingleDownloadModal(list, ctx, 'Koneksi terputus saat unduh batch ZIP. Gunakan tautan unduh satuan berikut:');
      });
    });
  }

  function openFallbackSingleDownloadModal(records, ctx, message) {
    var Layout = getLayout();
    Layout.openModal({
      id: 'gal-modal-fallback-dl',
      title: 'Fallback Unduh Foto Satuan',
      subtitle: 'Maks. ' + records.length + ' berkas',
      bodyHtml:
        '<div class="space-y-3">' +
          '<div class="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 leading-relaxed">' + esc(message) + '</div>' +
          '<div class="space-y-2">' +
            records.map(function (rec, idx) {
              var guru = ctx.getGuruById(rec.ID_Guru);
              var nama = guru ? guru.Nama_Gelar : rec.ID_Guru;
              return (
                '<div class="rounded-2xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-2">' +
                  '<div class="min-w-0">' +
                    '<div class="text-xs font-extrabold text-slate-900 truncate">' + (idx + 1) + '. ' + esc(nama) + '</div>' +
                    '<div class="text-[11px] text-slate-500">' + esc(rec.Tipe_Presensi) + ' • ' + esc(formatJamWib(rec.Waktu_WIB)) + '</div>' +
                  '</div>' +
                  '<a href="' + esc(getDriveDirectDownloadUrl(rec.File_ID_Drive)) + '" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold shrink-0">Unduh</a>' +
                '</div>'
              );
            }).join('') +
          '</div>' +
        '</div>',
      footerHtml: '<button type="button" class="btn-primary text-xs" data-modal-close="gal-modal-fallback-dl">Selesai</button>'
    });
  }

  /* ------------------------------------------------------------------------
   * 5. TAB REKAP KEHADIRAN LENGKAP KOLOM STATUS KAS
   * ------------------------------------------------------------------------ */
  function buildRekapRows(ctx, kegiatanId) {
    var st = ctx.getState();
    var allGuru = st.guru || [];
    var activePresensi = (st.presensi || []).filter(function (p) {
      return p.ID_Kegiatan === kegiatanId && p.Status_Record === 'AKTIF';
    });

    var byGuru = {};
    activePresensi.forEach(function (p) {
      if (!byGuru[p.ID_Guru]) byGuru[p.ID_Guru] = {};
      byGuru[p.ID_Guru][p.Tipe_Presensi] = p;
    });

    // Semua guru AKTIF + guru nonaktif yang memang tercatat hadir/izin di kegiatan tersebut
    var targetGuru = sortGuruAZ(allGuru.filter(function (g) {
      return g.Status_Aktif === 'AKTIF' || !!byGuru[g.ID_Guru];
    }));

    return targetGuru.map(function (g, idx) {
      var map = byGuru[g.ID_Guru] || {};
      var datang = map.DATANG || null;
      var pulang = map.PULANG || null;
      var sakit = map.SAKIT || null;
      var izin = map.IZIN || null;

      var group = 'ALPHA';
      var statusLabel = 'Belum Hadir';
      var statusCls = 'bg-slate-100 text-slate-600';
      if (datang && pulang) {
        group = 'HADIR';
        statusLabel = 'Hadir Lengkap';
        statusCls = 'bg-emerald-100 text-emerald-800';
      } else if (datang) {
        group = 'HADIR';
        statusLabel = 'Hadir (Datang)';
        statusCls = 'bg-emerald-50 text-emerald-700';
      } else if (pulang) {
        group = 'HADIR';
        statusLabel = 'Hadir (Pulang)';
        statusCls = 'bg-blue-100 text-blue-800';
      } else if (sakit) {
        group = 'SAKIT';
        statusLabel = 'Sakit';
        statusCls = 'bg-rose-100 text-rose-800';
      } else if (izin) {
        group = 'IZIN';
        statusLabel = 'Izin';
        statusCls = 'bg-amber-100 text-amber-800';
      }

      var kasBadge = normalizeKasBadge(ctx.getGuruStatusKas(g.ID_Guru));
      var notes = [];
      if (sakit && sakit.Keterangan) notes.push(sakit.Keterangan);
      else if (izin && izin.Keterangan) notes.push(izin.Keterangan);
      else {
        if (datang && datang.Keterangan) notes.push(datang.Keterangan);
        if (pulang && pulang.Keterangan && pulang.Keterangan !== (datang && datang.Keterangan)) notes.push(pulang.Keterangan);
      }
      if (datang && datang.Jarak_Meter !== null && Number.isFinite(Number(datang.Jarak_Meter))) {
        notes.push('GPS ' + formatDistance(datang.Jarak_Meter));
      } else if (pulang && pulang.Jarak_Meter !== null && Number.isFinite(Number(pulang.Jarak_Meter))) {
        notes.push('GPS ' + formatDistance(pulang.Jarak_Meter));
      }

      return {
        no: idx + 1,
        idGuru: g.ID_Guru,
        namaGelar: g.Nama_Gelar + (g.Status_Aktif !== 'AKTIF' ? ' (Nonaktif)' : ''),
        jabatan: g.Jabatan || 'Anggota',
        group: group,
        statusLabel: statusLabel,
        statusCls: statusCls,
        jamDatang: datang ? formatJamWib(datang.Waktu_WIB) : '-',
        jamPulang: pulang ? formatJamWib(pulang.Waktu_WIB) : '-',
        statusKasCode: kasBadge.code,
        statusKasLabel: kasBadge.label,
        statusKasCls: kasBadge.cls,
        keterangan: notes.join(' • ') || '-'
      };
    });
  }

  function renderRekap(host, ctx) {
    if (!host || !ctx) return;
    local.ctx = ctx;
    cleanupImageLoader();
    if (typeof ctx.stopCameraStream === 'function') ctx.stopCameraStream();

    var kegList = getSortedKegiatanList(ctx);
    local.rekap.kegiatanId = resolveDefaultKegiatanId(ctx, local.rekap.kegiatanId, false);
    var activeKeg = ctx.getKegiatanById(local.rekap.kegiatanId);

    var allRows = activeKeg ? buildRekapRows(ctx, activeKeg.ID_Kegiatan) : [];
    var q = local.rekap.search.trim().toLowerCase();

    var filteredRows = allRows.filter(function (row) {
      if (local.rekap.statusFilter !== 'SEMUA' && row.group !== local.rekap.statusFilter) return false;
      if (local.rekap.kasFilter === 'LUNAS' && row.statusKasCode !== 'LUNAS') return false;
      if (local.rekap.kasFilter === 'BELUM' && row.statusKasCode !== 'BELUM') return false;
      if (q && (row.namaGelar + ' ' + row.jabatan + ' ' + row.keterangan).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });

    var totalGuru = allRows.length;
    var cntHadir = allRows.filter(function (r) { return r.group === 'HADIR'; }).length;
    var cntSakit = allRows.filter(function (r) { return r.group === 'SAKIT'; }).length;
    var cntIzin = allRows.filter(function (r) { return r.group === 'IZIN'; }).length;
    var cntAlpha = allRows.filter(function (r) { return r.group === 'ALPHA'; }).length;
    var cntKasLunas = allRows.filter(function (r) { return r.statusKasCode === 'LUNAS'; }).length;
    var pctHadir = totalGuru > 0 ? Math.round((cntHadir / totalGuru) * 100) : 0;

    host.innerHTML =
      '<div class="space-y-4">' +
        '<div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-3.5">' +
          '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">' +
            '<div>' +
              '<h1 class="text-lg sm:text-xl font-extrabold text-slate-900">Rekap Kehadiran &amp; Cetak Resmi</h1>' +
              '<p class="text-xs text-slate-500 mt-0.5">Rekap daftar hadir urut A–Z lengkap kolom Status Kas serta cetak dokumen .pdf dan .docx.</p>' +
            '</div>' +
            '<div class="flex items-center gap-2 flex-wrap">' +
              '<button type="button" id="btn-rek-pdf" class="btn-primary text-xs"' + (!activeKeg ? ' disabled' : '') + '>' +
                icon('print', 14) + '<span>Cetak PDF</span>' +
              '</button>' +
              '<button type="button" id="btn-rek-docx" class="btn-secondary text-xs"' + (!activeKeg ? ' disabled' : '') + '>' +
                icon('download', 14) + '<span>Unduh DOCX</span>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">' +
            '<div>' +
              '<label class="form-label" for="rek-filter-keg">Pilih Kegiatan</label>' +
              '<select id="rek-filter-keg" class="select-field text-xs font-bold">' +
                (kegList.length === 0
                  ? '<option value="">Belum ada kegiatan</option>'
                  : kegList.map(function (k) {
                      var sel = k.ID_Kegiatan === local.rekap.kegiatanId ? ' selected' : '';
                      var tag = k.Is_Current && k.Status_Kegiatan === 'AKTIF' ? ' [AKTIF]' : '';
                      return '<option value="' + esc(k.ID_Kegiatan) + '"' + sel + '>' + esc(k.Nama_Kegiatan + tag) + '</option>';
                    }).join('')) +
              '</select>' +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="rek-filter-status">Status Kehadiran</label>' +
              '<select id="rek-filter-status" class="select-field text-xs font-bold">' +
                '<option value="SEMUA"' + (local.rekap.statusFilter === 'SEMUA' ? ' selected' : '') + '>Semua Status</option>' +
                '<option value="HADIR"' + (local.rekap.statusFilter === 'HADIR' ? ' selected' : '') + '>Hadir (' + cntHadir + ')</option>' +
                '<option value="SAKIT"' + (local.rekap.statusFilter === 'SAKIT' ? ' selected' : '') + '>Sakit (' + cntSakit + ')</option>' +
                '<option value="IZIN"' + (local.rekap.statusFilter === 'IZIN' ? ' selected' : '') + '>Izin (' + cntIzin + ')</option>' +
                '<option value="ALPHA"' + (local.rekap.statusFilter === 'ALPHA' ? ' selected' : '') + '>Belum Hadir (' + cntAlpha + ')</option>' +
              '</select>' +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="rek-filter-kas">Status Kas</label>' +
              '<select id="rek-filter-kas" class="select-field text-xs font-bold">' +
                '<option value="SEMUA"' + (local.rekap.kasFilter === 'SEMUA' ? ' selected' : '') + '>Semua Status Kas</option>' +
                '<option value="LUNAS"' + (local.rekap.kasFilter === 'LUNAS' ? ' selected' : '') + '>Lunas / Bebas (' + cntKasLunas + ')</option>' +
                '<option value="BELUM"' + (local.rekap.kasFilter === 'BELUM' ? ' selected' : '') + '>Belum Lunas</option>' +
              '</select>' +
            '</div>' +

            '<div>' +
              '<label class="form-label" for="rek-filter-search">Cari Guru</label>' +
              '<input id="rek-filter-search" type="search" value="' + esc(local.rekap.search) + '" placeholder="Ketik nama guru..." class="input-field text-xs">' +
            '</div>' +
          '</div>' +
        '</div>' +

        (activeKeg
          ? '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">' +
              buildKpiCard('Hadir', cntHadir + ' / ' + totalGuru, pctHadir + '% kehadiran', 'text-emerald-700', 'bg-emerald-50 border-emerald-200/70') +
              buildKpiCard('Sakit & Izin', String(cntSakit + cntIzin), 'Sakit: ' + cntSakit + ' • Izin: ' + cntIzin, 'text-amber-700', 'bg-amber-50 border-amber-200/70') +
              buildKpiCard('Belum Hadir', String(cntAlpha), 'Belum ada catatan aktif', 'text-rose-700', 'bg-rose-50 border-rose-200/70') +
              buildKpiCard('Status Kas Lunas', cntKasLunas + ' / ' + totalGuru, 'Proyeksi kas anggota', 'text-blue-700', 'bg-blue-50 border-blue-200/70') +
            '</div>' +

            '<div class="rounded-3xl bg-white border border-slate-200/80 shadow-sm overflow-hidden">' +
              '<div class="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">' +
                '<div class="min-w-0">' +
                  '<div class="text-xs font-extrabold text-slate-900 truncate">' + esc(activeKeg.Nama_Kegiatan) + '</div>' +
                  '<div class="text-[11px] text-slate-500">' + esc(activeKeg.Tempat || '-') + ' • ' + esc(formatTanggal(activeKeg.Mulai_WIB)) + ' WIB</div>' +
                '</div>' +
                '<span class="text-[11px] font-bold text-slate-500">Menampilkan ' + filteredRows.length + ' baris</span>' +
              '</div>' +

              (filteredRows.length === 0
                ? '<div class="p-8 text-center text-xs text-slate-500">Tidak ada data guru yang sesuai dengan filter.</div>'
                : '<div class="overflow-x-auto">' +
                    '<table class="w-full text-left border-collapse" style="min-width:740px;">' +
                      '<thead>' +
                        '<tr class="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold text-slate-600 uppercase tracking-wide">' +
                          '<th class="py-2.5 px-3 w-10 text-center">No</th>' +
                          '<th class="py-2.5 px-3">Nama Guru &amp; Jabatan</th>' +
                          '<th class="py-2.5 px-3">Kehadiran</th>' +
                          '<th class="py-2.5 px-3 text-center">Datang</th>' +
                          '<th class="py-2.5 px-3 text-center">Pulang</th>' +
                          '<th class="py-2.5 px-3 text-center">Status Kas</th>' +
                          '<th class="py-2.5 px-3">Keterangan / GPS</th>' +
                        '</tr>' +
                      '</thead>' +
                      '<tbody class="divide-y divide-slate-100 text-xs">' +
                        filteredRows.map(function (r, idx) {
                          return (
                            '<tr class="hover:bg-slate-50/70 transition">' +
                              '<td class="py-2.5 px-3 text-center text-slate-500 font-semibold">' + (idx + 1) + '</td>' +
                              '<td class="py-2.5 px-3">' +
                                '<div class="font-bold text-slate-900">' + esc(r.namaGelar) + '</div>' +
                                '<div class="text-[10px] text-slate-500">' + esc(r.jabatan) + '</div>' +
                              '</td>' +
                              '<td class="py-2.5 px-3">' +
                                '<span class="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ' + r.statusCls + '">' + esc(r.statusLabel) + '</span>' +
                              '</td>' +
                              '<td class="py-2.5 px-3 text-center font-mono text-[11px] text-slate-700">' + esc(r.jamDatang) + '</td>' +
                              '<td class="py-2.5 px-3 text-center font-mono text-[11px] text-slate-700">' + esc(r.jamPulang) + '</td>' +
                              '<td class="py-2.5 px-3 text-center">' +
                                '<span class="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ' + r.statusKasCls + '">' + esc(r.statusKasLabel) + '</span>' +
                              '</td>' +
                              '<td class="py-2.5 px-3 text-[11px] text-slate-600 max-w-xs break-words">' + esc(r.keterangan) + '</td>' +
                            '</tr>'
                          );
                        }).join('') +
                      '</tbody>' +
                    '</table>' +
                  '</div>') +
            '</div>'
          : renderEmptyBlock('Belum Ada Kegiatan', 'Buat kegiatan di menu Pengaturan agar rekap kehadiran dapat ditampilkan dan dicetak.')) +
      '</div>';

    bindRekapEvents(host, ctx, activeKeg, allRows, {
      totalGuru: totalGuru,
      cntHadir: cntHadir,
      cntSakit: cntSakit,
      cntIzin: cntIzin,
      cntAlpha: cntAlpha,
      pctHadir: pctHadir
    });
  }

  function buildKpiCard(title, value, sub, valCls, cardCls) {
    return (
      '<div class="rounded-3xl border p-3.5 sm:p-4 ' + cardCls + '">' +
        '<div class="text-[11px] font-bold text-slate-600">' + esc(title) + '</div>' +
        '<div class="text-xl font-extrabold mt-1 ' + valCls + '">' + esc(value) + '</div>' +
        '<div class="text-[10px] text-slate-500 mt-0.5">' + esc(sub) + '</div>' +
      '</div>'
    );
  }

  function bindRekapEvents(host, ctx, activeKeg, allRows, summary) {
    var selKeg = host.querySelector('#rek-filter-keg');
    if (selKeg) {
      selKeg.addEventListener('change', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        local.rekap.kegiatanId = selKeg.value;
        renderRekap(host, ctx);
      });
    }

    var selStatus = host.querySelector('#rek-filter-status');
    if (selStatus) {
      selStatus.addEventListener('change', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        local.rekap.statusFilter = selStatus.value;
        renderRekap(host, ctx);
      });
    }

    var selKas = host.querySelector('#rek-filter-kas');
    if (selKas) {
      selKas.addEventListener('change', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        local.rekap.kasFilter = selKas.value;
        renderRekap(host, ctx);
      });
    }

    var searchInp = host.querySelector('#rek-filter-search');
    if (searchInp) {
      searchInp.addEventListener('input', function () {
        var pos = searchInp.selectionStart;
        local.rekap.search = searchInp.value;
        ctx.touchActivity();
        renderRekap(host, ctx);
        var restored = host.querySelector('#rek-filter-search');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(pos, pos); } catch (_) {}
        }
      });
    }

    var btnPdf = host.querySelector('#btn-rek-pdf');
    if (btnPdf && activeKeg) {
      btnPdf.addEventListener('click', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        exportRekapPdf(ctx, activeKeg, allRows, summary, btnPdf);
      });
    }

    var btnDocx = host.querySelector('#btn-rek-docx');
    if (btnDocx && activeKeg) {
      btnDocx.addEventListener('click', function () {
        if (ctx.enforceIdleCheck()) return;
        ctx.touchActivity();
        exportRekapDocx(ctx, activeKeg, allRows, summary, btnDocx);
      });
    }
  }

  /* ------------------------------------------------------------------------
   * 6. METADATA KOP SURAT & EKSPOR RESMI .PDF / .DOCX
   * ------------------------------------------------------------------------ */
  function buildReportEnvelope(ctx, keg, rows, summary) {
    var peng = ctx.getPengaturan() || {};
    var pub = ctx.getPublicAssets() || {};
    var prot = ctx.getProtectedAssets() || {};
    var Core = getCore();
    var defaultLogo = (Core.DEFAULT_ASSETS && (Core.DEFAULT_ASSETS.logoSigma || Core.DEFAULT_ASSETS.logo)) || '';

    return {
      title: 'DAFTAR HADIR & REKAP KEHADIRAN KEGIATAN',
      fileBase: sanitizeFileName('Rekap_Kehadiran_' + (keg.Nama_Kegiatan || keg.ID_Kegiatan)),
      kop: {
        baris1: peng.kopBaris1 || peng.namaOrganisasi || 'MUSYAWARAH GURU MATA PELAJARAN (MGMP) MATEMATIKA',
        baris2: peng.kopBaris2 || 'RAYON 2 KABUPATEN PANDEGLANG',
        baris3: peng.kopBaris3 || 'Sistem Integrasi Guru Matematika (SIGMA R-2)',
        alamat: peng.kopAlamat || peng.alamatSekretariat || 'Kabupaten Pandeglang, Banten',
        kotaTanggal: (peng.kotaSurat || 'Pandeglang') + ', ' + getTodayWibLong()
      },
      ttd: {
        ketuaLabel: 'Ketua MGMP Matematika Rayon 2',
        ketuaNama: peng.namaKetua || peng.ketuaNama || '........................................',
        ketuaNip: peng.nipKetua ? ('NIP. ' + peng.nipKetua) : '',
        sekretarisLabel: 'Sekretaris',
        sekretarisNama: peng.namaSekretaris || peng.sekretarisNama || '........................................',
        sekretarisNip: peng.nipSekretaris ? ('NIP. ' + peng.nipSekretaris) : ''
      },
      assets: {
        logoPemkab: prot.logoPemkab || '',
        logoSigma: pub.logoSigma || defaultLogo || '',
        ttdKetua: prot.ttdKetua || '',
        ttdSekretaris: prot.ttdSekretaris || ''
      },
      kegiatan: keg,
      rows: rows,
      summary: summary
    };
  }

  function exportRekapPdf(ctx, keg, rows, summary, btnEl) {
    var env = buildReportEnvelope(ctx, keg, rows, summary);
    var Print = global.AppPrint || global.PrintEngine || null;

    withSubmitLock('rek-export-pdf', btnEl, function () {
      // 1. Delegasi ke AppPrint bila tersedia metode khusus
      if (Print && typeof Print.exportPresensiPdf === 'function') {
        return Promise.resolve(Print.exportPresensiPdf(env)).then(function () {
          toast('Dokumen PDF resmi berhasil dibuat.', 'success');
        });
      }

      // 2. Generator mandiri berbasis jsPDF (+ autoTable bila tersedia)
      var JsPdfCtor = (global.jspdf && global.jspdf.jsPDF) || global.jsPDF;
      if (typeof JsPdfCtor === 'function') {
        try {
          var doc = new JsPdfCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
          var pageW = doc.internal.pageSize.getWidth();
          var marginX = 14;
          var y = 14;

          if (env.assets.logoPemkab && env.assets.logoPemkab.indexOf('data:image/') === 0) {
            try { doc.addImage(env.assets.logoPemkab, 'PNG', marginX, 11, 16, 18); } catch (_) {}
          }
          if (env.assets.logoSigma && env.assets.logoSigma.indexOf('data:image/') === 0) {
            try { doc.addImage(env.assets.logoSigma, 'PNG', pageW - marginX - 16, 11, 16, 16); } catch (_) {}
          }

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(11);
          doc.text(String(env.kop.baris1), pageW / 2, y, { align: 'center' });
          y += 5;
          doc.setFontSize(12);
          doc.text(String(env.kop.baris2), pageW / 2, y, { align: 'center' });
          y += 4.5;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.text(String(env.kop.alamat), pageW / 2, y, { align: 'center' });

          y += 4;
          doc.setLineWidth(0.7);
          doc.line(marginX, y, pageW - marginX, y);
          doc.setLineWidth(0.25);
          doc.line(marginX, y + 1, pageW - marginX, y + 1);

          y += 8;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10.5);
          doc.text(env.title, pageW / 2, y, { align: 'center' });

          y += 6;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.text('Kegiatan : ' + (keg.Nama_Kegiatan || '-'), marginX, y);
          y += 4.5;
          doc.text('Tempat   : ' + (keg.Tempat || '-') + '   |   Waktu: ' + formatTanggal(keg.Mulai_WIB) + ' WIB', marginX, y);
          y += 4.5;
          doc.text(
            'Ringkasan: Hadir ' + summary.cntHadir + '/' + summary.totalGuru + ' (' + summary.pctHadir + '%)  •  Sakit: ' +
            summary.cntSakit + '  •  Izin: ' + summary.cntIzin + '  •  Belum Hadir: ' + summary.cntAlpha,
            marginX, y
          );
          y += 4;

          var head = [['No', 'Nama Guru', 'Kehadiran', 'Datang', 'Pulang', 'Status Kas', 'Keterangan']];
          var body = rows.map(function (r, idx) {
            return [
              String(idx + 1),
              r.namaGelar,
              r.statusLabel,
              r.jamDatang,
              r.jamPulang,
              r.statusKasLabel,
              r.keterangan
            ];
          });

          if (typeof doc.autoTable === 'function') {
            doc.autoTable({
              startY: y,
              head: head,
              body: body,
              margin: { left: marginX, right: marginX },
              styles: { fontSize: 7.5, cellPadding: 2, textColor: [30, 41, 59] },
              headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontStyle: 'bold' },
              alternateRowStyles: { fillColor: [248, 250, 252] },
              columnStyles: {
                0: { halign: 'center', cellWidth: 9 },
                3: { halign: 'center', cellWidth: 18 },
                4: { halign: 'center', cellWidth: 18 },
                5: { halign: 'center', cellWidth: 22 }
              }
            });
            y = (doc.lastAutoTable && doc.lastAutoTable.finalY ? doc.lastAutoTable.finalY : y) + 10;
          } else {
            // Fallback vektor baris sederhana bila autoTable belum termuat
            y += 5;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.text('No   Nama Guru — Status Kehadiran | Datang / Pulang | Status Kas', marginX, y);
            y += 4;
            doc.setFont('helvetica', 'normal');
            rows.forEach(function (r, idx) {
              if (y > 265) {
                doc.addPage();
                y = 18;
              }
              var line = (idx + 1) + '. ' + r.namaGelar + ' — ' + r.statusLabel +
                ' (' + r.jamDatang + ' / ' + r.jamPulang + ') | Kas: ' + r.statusKasLabel;
              doc.text(line.slice(0, 108), marginX, y);
              y += 4.5;
            });
            y += 6;
          }

          if (y > 248) {
            doc.addPage();
            y = 20;
          }

          var leftColX = marginX + 32;
          var rightColX = pageW - marginX - 32;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.text(env.kop.kotaTanggal, rightColX, y, { align: 'center' });
          y += 4.5;
          doc.text('Mengetahui,', leftColX, y, { align: 'center' });
          doc.text(env.ttd.sekretarisLabel, rightColX, y, { align: 'center' });
          y += 4;
          doc.text(env.ttd.ketuaLabel, leftColX, y, { align: 'center' });

          if (env.assets.ttdKetua && env.assets.ttdKetua.indexOf('data:image/') === 0) {
            try { doc.addImage(env.assets.ttdKetua, 'PNG', leftColX - 16, y + 2, 32, 14); } catch (_) {}
          }
          if (env.assets.ttdSekretaris && env.assets.ttdSekretaris.indexOf('data:image/') === 0) {
            try { doc.addImage(env.assets.ttdSekretaris, 'PNG', rightColX - 16, y + 2, 32, 14); } catch (_) {}
          }

          y += 20;
          doc.setFont('helvetica', 'bold');
          doc.text(env.ttd.ketuaNama, leftColX, y, { align: 'center' });
          doc.text(env.ttd.sekretarisNama, rightColX, y, { align: 'center' });
          if (env.ttd.ketuaNip || env.ttd.sekretarisNip) {
            y += 4;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            if (env.ttd.ketuaNip) doc.text(env.ttd.ketuaNip, leftColX, y, { align: 'center' });
            if (env.ttd.sekretarisNip) doc.text(env.ttd.sekretarisNip, rightColX, y, { align: 'center' });
          }

          doc.save(env.fileBase + '.pdf');
          playSound('success');
          toast('Rekap kehadiran (.pdf) berhasil diunduh.', 'success');
          return;
        } catch (_) {}
      }

      // 3. Fallback cetak A4 siap-print bila pustaka jsPDF tidak termuat
      openPrintableHtmlWindow(env);
      toast('Membuka jendela cetak resmi A4 (pilih Simpan sebagai PDF).', 'info');
    });
  }

  function exportRekapDocx(ctx, keg, rows, summary, btnEl) {
    var env = buildReportEnvelope(ctx, keg, rows, summary);
    var Print = global.AppPrint || global.PrintEngine || null;

    withSubmitLock('rek-export-docx', btnEl, function () {
      // 1. Delegasi ke AppPrint bila tersedia
      if (Print && typeof Print.exportPresensiDocx === 'function') {
        return Promise.resolve(Print.exportPresensiDocx(env)).then(function () {
          toast('Dokumen Word (.docx) berhasil dibuat.', 'success');
        });
      }

      // 2. Generator mandiri via pustaka window.docx
      var D = global.docx;
      if (D && D.Document && D.Packer && D.Paragraph && D.Table && D.TableRow && D.TableCell) {
        try {
          var AlignmentType = D.AlignmentType || { CENTER: 'center', LEFT: 'left' };
          var WidthType = D.WidthType || { PERCENTAGE: 'pct' };

          var makeCell = function (text, bold, align) {
            return new D.TableCell({
              children: [
                new D.Paragraph({
                  alignment: align || AlignmentType.LEFT,
                  children: [new D.TextRun({ text: String(text || '-'), bold: !!bold, size: 18 })]
                })
              ]
            });
          };

          var tableRows = [
            new D.TableRow({
              tableHeader: true,
              children: [
                makeCell('No', true, AlignmentType.CENTER),
                makeCell('Nama Guru', true),
                makeCell('Kehadiran', true),
                makeCell('Datang', true, AlignmentType.CENTER),
                makeCell('Pulang', true, AlignmentType.CENTER),
                makeCell('Status Kas', true, AlignmentType.CENTER),
                makeCell('Keterangan', true)
              ]
            })
          ];

          rows.forEach(function (r, idx) {
            tableRows.push(new D.TableRow({
              children: [
                makeCell(String(idx + 1), false, AlignmentType.CENTER),
                makeCell(r.namaGelar, false),
                makeCell(r.statusLabel, false),
                makeCell(r.jamDatang, false, AlignmentType.CENTER),
                makeCell(r.jamPulang, false, AlignmentType.CENTER),
                makeCell(r.statusKasLabel, false, AlignmentType.CENTER),
                makeCell(r.keterangan, false)
              ]
            }));
          });

          var children = [
            new D.Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new D.TextRun({ text: String(env.kop.baris1), bold: true, size: 24 })]
            }),
            new D.Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new D.TextRun({ text: String(env.kop.baris2), bold: true, size: 26 })]
            }),
            new D.Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 180 },
              children: [new D.TextRun({ text: String(env.kop.alamat), size: 18 })]
            }),
            new D.Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 120, after: 160 },
              children: [new D.TextRun({ text: env.title, bold: true, size: 22 })]
            }),
            new D.Paragraph({
              children: [new D.TextRun({ text: 'Kegiatan: ' + (keg.Nama_Kegiatan || '-'), bold: true, size: 19 })]
            }),
            new D.Paragraph({
              children: [new D.TextRun({ text: 'Tempat: ' + (keg.Tempat || '-') + '  |  Waktu: ' + formatTanggal(keg.Mulai_WIB) + ' WIB', size: 18 })]
            }),
            new D.Paragraph({
              spacing: { after: 160 },
              children: [new D.TextRun({
                text: 'Ringkasan: Hadir ' + summary.cntHadir + '/' + summary.totalGuru + ' (' + summary.pctHadir + '%) • Sakit: ' + summary.cntSakit + ' • Izin: ' + summary.cntIzin + ' • Belum Hadir: ' + summary.cntAlpha,
                size: 18
              })]
            }),
            new D.Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: tableRows
            })
          ];

          // Blok tanda tangan 2 kolom
          var sigLeftRuns = [new D.TextRun({ text: 'Mengetahui,\n' + env.ttd.ketuaLabel, size: 18 })];
          var sigRightRuns = [new D.TextRun({ text: env.kop.kotaTanggal + '\n' + env.ttd.sekretarisLabel, size: 18 })];
          var ttdKBytes = D.ImageRun ? dataUrlToUint8Array(env.assets.ttdKetua) : null;
          var ttdSBytes = D.ImageRun ? dataUrlToUint8Array(env.assets.ttdSekretaris) : null;

          children.push(new D.Paragraph({ text: '', spacing: { before: 240 } }));
          children.push(new D.Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new D.TableRow({
                children: [
                  new D.TableCell({
                    children: [
                      new D.Paragraph({ alignment: AlignmentType.CENTER, children: sigLeftRuns }),
                      ttdKBytes
                        ? new D.Paragraph({ alignment: AlignmentType.CENTER, children: [new D.ImageRun({ data: ttdKBytes, transformation: { width: 96, height: 42 } })] })
                        : new D.Paragraph({ text: '', spacing: { before: 420 } }),
                      new D.Paragraph({ alignment: AlignmentType.CENTER, children: [new D.TextRun({ text: env.ttd.ketuaNama, bold: true, size: 18 })] }),
                      new D.Paragraph({ alignment: AlignmentType.CENTER, children: [new D.TextRun({ text: env.ttd.ketuaNip, size: 16 })] })
                    ]
                  }),
                  new D.TableCell({
                    children: [
                      new D.Paragraph({ alignment: AlignmentType.CENTER, children: sigRightRuns }),
                      ttdSBytes
                        ? new D.Paragraph({ alignment: AlignmentType.CENTER, children: [new D.ImageRun({ data: ttdSBytes, transformation: { width: 96, height: 42 } })] })
                        : new D.Paragraph({ text: '', spacing: { before: 420 } }),
                      new D.Paragraph({ alignment: AlignmentType.CENTER, children: [new D.TextRun({ text: env.ttd.sekretarisNama, bold: true, size: 18 })] }),
                      new D.Paragraph({ alignment: AlignmentType.CENTER, children: [new D.TextRun({ text: env.ttd.sekretarisNip, size: 16 })] })
                    ]
                  })
                ]
              })
            ]
          }));

          var docxDoc = new D.Document({ sections: [{ children: children }] });
          return D.Packer.toBlob(docxDoc).then(function (blob) {
            triggerBlobDownload(blob, env.fileBase + '.docx');
            playSound('success');
            toast('Rekap kehadiran (.docx) berhasil diunduh.', 'success');
          });
        } catch (_) {}
      }

      // 3. Fallback dokumen Word HTML (.doc) bila pustaka window.docx tidak termuat
      var htmlDoc = buildPrintableHtmlString(env, false);
      var wordBlob = new Blob(['\ufeff' + htmlDoc], { type: 'application/msword;charset=utf-8' });
      triggerBlobDownload(wordBlob, env.fileBase + '.doc');
      playSound('success');
      toast('Rekap kehadiran Word (.doc) berhasil diunduh.', 'success');
    });
  }

  function buildPrintableHtmlString(env, autoPrint) {
    var keg = env.kegiatan;
    var s = env.summary;
    return (
      '<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><title>' + esc(env.fileBase) + '</title>' +
      '<style>' +
        'body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:18px 24px;font-size:11px;}' +
        '.kop{display:flex;align-items:center;justify-content:space-between;border-bottom:3px double #0f172a;padding-bottom:8px;margin-bottom:14px;}' +
        '.kop-text{text-align:center;flex:1;padding:0 10px;}' +
        '.kop-logo{width:56px;height:56px;object-fit:contain;}' +
        'h1{font-size:13px;margin:0 0 2px;text-transform:uppercase;}' +
        'h2{font-size:14px;margin:0 0 2px;text-transform:uppercase;}' +
        '.title{text-align:center;font-size:13px;font-weight:700;margin:10px 0 8px;}' +
        '.meta{margin-bottom:10px;line-height:1.5;}' +
        'table{width:100%;border-collapse:collapse;margin-top:6px;}' +
        'th,td{border:1px solid #334155;padding:5px 6px;text-align:left;vertical-align:top;}' +
        'th{background:#1e3a8a;color:#fff;font-size:10.5px;}' +
        '.center{text-align:center;}' +
        '.ttd-wrap{width:100%;margin-top:26px;border:none;}' +
        '.ttd-wrap td{border:none;width:50%;text-align:center;padding:4px 12px;}' +
        '.ttd-img{height:48px;object-fit:contain;margin:4px auto;display:block;}' +
        '@media print{@page{size:A4 portrait;margin:12mm;}}' +
      '</style></head><body>' +
      '<div class="kop">' +
        (env.assets.logoPemkab ? '<img class="kop-logo" src="' + env.assets.logoPemkab + '" alt="Logo Pemkab">' : '<div class="kop-logo"></div>') +
        '<div class="kop-text">' +
          '<h1>' + esc(env.kop.baris1) + '</h1>' +
          '<h2>' + esc(env.kop.baris2) + '</h2>' +
          '<div>' + esc(env.kop.alamat) + '</div>' +
        '</div>' +
        (env.assets.logoSigma ? '<img class="kop-logo" src="' + env.assets.logoSigma + '" alt="Logo SIGMA">' : '<div class="kop-logo"></div>') +
      '</div>' +
      '<div class="title">' + esc(env.title) + '</div>' +
      '<div class="meta">' +
        '<div><strong>Kegiatan:</strong> ' + esc(keg.Nama_Kegiatan || '-') + '</div>' +
        '<div><strong>Tempat &amp; Waktu:</strong> ' + esc(keg.Tempat || '-') + ' • ' + esc(formatTanggal(keg.Mulai_WIB)) + ' WIB</div>' +
        '<div><strong>Ringkasan:</strong> Hadir ' + s.cntHadir + '/' + s.totalGuru + ' (' + s.pctHadir + '%) • Sakit: ' + s.cntSakit + ' • Izin: ' + s.cntIzin + ' • Belum Hadir: ' + s.cntAlpha + '</div>' +
      '</div>' +
      '<table><thead><tr>' +
        '<th class="center">No</th><th>Nama Guru</th><th>Kehadiran</th><th class="center">Datang</th><th class="center">Pulang</th><th class="center">Status Kas</th><th>Keterangan</th>' +
      '</tr></thead><tbody>' +
        env.rows.map(function (r, idx) {
          return '<tr>' +
            '<td class="center">' + (idx + 1) + '</td>' +
            '<td><strong>' + esc(r.namaGelar) + '</strong><br><span style="font-size:9.5px;color:#475569;">' + esc(r.jabatan) + '</span></td>' +
            '<td>' + esc(r.statusLabel) + '</td>' +
            '<td class="center">' + esc(r.jamDatang) + '</td>' +
            '<td class="center">' + esc(r.jamPulang) + '</td>' +
            '<td class="center">' + esc(r.statusKasLabel) + '</td>' +
            '<td>' + esc(r.keterangan) + '</td>' +
          '</tr>';
        }).join('') +
      '</tbody></table>' +
      '<table class="ttd-wrap"><tr>' +
        '<td>Mengetahui,<br>' + esc(env.ttd.ketuaLabel) +
          (env.assets.ttdKetua ? '<img class="ttd-img" src="' + env.assets.ttdKetua + '" alt="TTD Ketua">' : '<div style="height:54px;"></div>') +
          '<strong>' + esc(env.ttd.ketuaNama) + '</strong><br>' + esc(env.ttd.ketuaNip) +
        '</td>' +
        '<td>' + esc(env.kop.kotaTanggal) + '<br>' + esc(env.ttd.sekretarisLabel) +
          (env.assets.ttdSekretaris ? '<img class="ttd-img" src="' + env.assets.ttdSekretaris + '" alt="TTD Sekretaris">' : '<div style="height:54px;"></div>') +
          '<strong>' + esc(env.ttd.sekretarisNama) + '</strong><br>' + esc(env.ttd.sekretarisNip) +
        '</td>' +
      '</tr></table>' +
      (autoPrint ? '<script>window.onload=function(){window.print();};</script>' : '') +
      '</body></html>'
    );
  }

  function openPrintableHtmlWindow(env) {
    var win = global.open('', '_blank', 'width=900,height=720');
    if (!win) {
      toast('Popup diblokir peramban. Izinkan popup untuk mencetak PDF.', 'warning');
      return;
    }
    win.document.open();
    win.document.write(buildPrintableHtmlString(env, true));
    win.document.close();
  }

  /* ------------------------------------------------------------------------
   * 7. INISIALISASI & LIFECYCLE CLEANUP
   * ------------------------------------------------------------------------ */
  function init(ctx) {
    if (ctx) local.ctx = ctx;
  }

  global.addEventListener('pagehide', cleanupImageLoader);

  global.KehadiranGaleri = {
    init: init,
    renderGaleri: renderGaleri,
    renderRekap: renderRekap,
    getThumbnailUrl: getThumbnailUrl,
    buildRekapRows: buildRekapRows,
    cleanupObservers: cleanupImageLoader
  };
})(window);