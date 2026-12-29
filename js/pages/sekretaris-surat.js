/**
 * SIGMA R-2 — Modul Sekretaris: Surat & Notulensi
 * File: js/pages/sekretaris-surat.js
 * Namespace: window.SekretarisSurat
 *
 * Fitur Utama:
 * 1. Pengelolaan Surat KELUAR (auto-number non-reusable) & Surat MASUK.
 * 2. Camera Document Scanner bawaan (getUserMedia + fallback kamera HP,
 *    filter Teks Tajam / Hitam Putih / Asli, rotasi 90°, kompresi adaptif).
 * 3. Pengelolaan Notulensi Rapat (autofill dari Kegiatan, Tindak Lanjut dinamis,
 *    lampiran scan daftar hadir/dokumentasi).
 * 4. Ekspor dokumen resmi ber-Kop MGMP ke PDF (#print-area / ExportDoc) & DOCX.
 */
(function (global) {
  'use strict';

  const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const SURAT_SIFAT_LIST = ['Biasa', 'Penting', 'Undangan', 'Edaran', 'Tugas', 'Keputusan'];
  const SURAT_STATUS_KELUAR = ['TERKIRIM', 'ARSIP', 'BATAL'];
  const SURAT_STATUS_MASUK = ['DITERIMA', 'ARSIP', 'BATAL'];

  // State lokal modul (UI filter, konteks router, scanner aktif)
  const localState = {
    ctx: null,
    suratContainer: null,
    notulensiContainer: null,
    suratFilter: {
      search: '',
      jenis: 'ALL',
      status: 'ALL',
      tahun: 'ALL'
    },
    notulensiFilter: {
      search: '',
      status: 'ALL',
      tahun: 'ALL'
    },
    activeStream: null,
    scannerWorking: false
  };

  /* ============================================================================
   * 1. ADAPTER AMAN KE CORE, LAYOUT & EXPORT-DOC
   * ========================================================================== */

  function getCore() {
    return global.Core || global.SigmaCore || global.AppCore || {};
  }

  function getLayout() {
    return global.Layout || global.SigmaLayout || {};
  }

  function getExportDoc() {
    return global.ExportDoc || global.SigmaExportDoc || {};
  }

  function esc(val) {
    const core = getCore();
    if (typeof core.esc === 'function') return core.esc(val);
    if (typeof core.escapeHtml === 'function') return core.escapeHtml(val);
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, type) {
    const layout = getLayout();
    const core = getCore();
    if (typeof layout.toast === 'function') return layout.toast(message, type || 'info');
    if (typeof layout.showToast === 'function') return layout.showToast(message, type || 'info');
    if (typeof core.toast === 'function') return core.toast(message, type || 'info');
    if (typeof core.showToast === 'function') return core.showToast(message, type || 'info');

    // Fallback toast ringan ke #toast-root
    const root = document.getElementById('toast-root');
    if (!root) return;
    const tone = type === 'error'
      ? 'bg-rose-600 text-white'
      : type === 'success'
        ? 'bg-emerald-600 text-white'
        : type === 'warning'
          ? 'bg-amber-500 text-white'
          : 'bg-slate-900 text-white';
    const el = document.createElement('div');
    el.className = 'px-4 py-2.5 rounded-2xl shadow-lg text-xs font-semibold mb-2 transition-opacity ' + tone;
    el.textContent = String(message || '');
    root.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 260);
    }, 3200);
  }

  async function apiCall(action, payload) {
    const core = getCore();
    const fn = core.apiPost || core.post || core.callApi || core.request;
    if (typeof fn !== 'function') {
      throw new Error('Koneksi API Core belum siap. Muat ulang halaman.');
    }
    const res = await fn.call(core, action, payload || {});
    if (res && res.ok === false) {
      throw new Error(res.message || (res.error && res.error.message) || 'Gagal memproses permintaan ke server.');
    }
    return res;
  }

  function openModal(options) {
    const layout = getLayout();
    if (typeof layout.openModal === 'function') {
      return layout.openModal(options);
    }
    // Fallback modal ke #modal-root bila Layout.openModal belum tersedia
    const root = document.getElementById('modal-root');
    if (!root) return;
    const sizeClass = options.size === 'xl'
      ? 'max-w-4xl'
      : options.size === 'lg'
        ? 'max-w-2xl'
        : 'max-w-lg';
    root.innerHTML = ''
      + '<div id="ss-fallback-modal" class="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">'
      + '  <div class="bg-white w-full ' + sizeClass + ' rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">'
      + '    <div class="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">'
      + '      <h3 class="text-base font-extrabold text-slate-900 truncate">' + esc(options.title || '') + '</h3>'
      + '      <button type="button" data-ss-close-modal class="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center font-bold" aria-label="Tutup">&times;</button>'
      + '    </div>'
      + '    <div class="p-5 overflow-y-auto flex-1">' + (options.body || '') + '</div>'
      + (options.footer ? ('<div class="px-5 py-3.5 border-t border-slate-100 bg-slate-50/80 flex items-center justify-end gap-2 flex-wrap">' + options.footer + '</div>') : '')
      + '  </div>'
      + '</div>';
    const overlay = root.querySelector('#ss-fallback-modal');
    if (overlay) {
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay || e.target.closest('[data-ss-close-modal]')) {
          closeModal();
        }
      });
    }
    if (typeof options.onMount === 'function') {
      options.onMount(root);
    }
  }

  function closeModal() {
    stopCameraStream();
    const layout = getLayout();
    if (typeof layout.closeModal === 'function') {
      layout.closeModal();
      return;
    }
    const root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
  }

  /* ============================================================================
   * 2. AKSES DATA STATE & NORMALISASI RECORD
   * ========================================================================== */

  function getAppState() {
    if (localState.ctx && typeof localState.ctx.getState === 'function') {
      return localState.ctx.getState() || {};
    }
    const core = getCore();
    return (core && core.state) ? core.state : {};
  }

  function getPengaturan() {
    if (localState.ctx && typeof localState.ctx.getPengaturan === 'function') {
      return localState.ctx.getPengaturan() || {};
    }
    const st = getAppState();
    const raw = st.pengaturan || st.Pengaturan || {};
    if (Array.isArray(raw)) {
      const map = {};
      raw.forEach(function (row) {
        if (row && (row.kunci || row.key)) {
          map[row.kunci || row.key] = row.nilai !== undefined ? row.nilai : row.value;
        }
      });
      return map;
    }
    return raw;
  }

  function getKegiatanList() {
    if (localState.ctx && typeof localState.ctx.getKegiatan === 'function') {
      return localState.ctx.getKegiatan() || [];
    }
    const st = getAppState();
    const list = st.kegiatan || st.Kegiatan || [];
    return Array.isArray(list) ? list : [];
  }

  function getSuratList() {
    const st = getAppState();
    const list = st.surat || st.Surat || [];
    return Array.isArray(list) ? list.map(normalizeSurat) : [];
  }

  function getNotulensiList() {
    const st = getAppState();
    const list = st.notulensi || st.Notulensi || [];
    return Array.isArray(list) ? list.map(normalizeNotulensi) : [];
  }

  function canEdit() {
    if (localState.ctx && typeof localState.ctx.canEdit === 'function') {
      return !!localState.ctx.canEdit();
    }
    return true;
  }

  function normalizeSurat(raw) {
    const r = raw || {};
    const jenis = String(r.jenis || r.jenis_surat || 'KELUAR').toUpperCase() === 'MASUK' ? 'MASUK' : 'KELUAR';
    return {
      id_surat: String(r.id_surat || r.id || ''),
      jenis: jenis,
      nomor_surat: String(r.nomor_surat || ''),
      nomor_urut: Number(r.nomor_urut || extractUrutFromNomor(r.nomor_surat) || 0),
      tanggal_surat: toIsoDate(r.tanggal_surat || r.tanggal || todayIso()),
      sifat: String(r.sifat || 'Biasa'),
      perihal: String(r.perihal || ''),
      tujuan_pengirim: String(r.tujuan_pengirim || r.tujuan || r.pengirim || ''),
      lampiran_ket: String(r.lampiran_ket || r.lampiran || '-'),
      isi_ringkas: String(r.isi_ringkas || r.isi_surat || r.isi || ''),
      tembusan: String(r.tembusan || ''),
      id_kegiatan: String(r.id_kegiatan || ''),
      lampiran_url: String(r.lampiran_url || r.scan_url || r.file_url || ''),
      status: String(r.status || (jenis === 'KELUAR' ? 'TERKIRIM' : 'DITERIMA')).toUpperCase(),
      catatan: String(r.catatan || ''),
      created_by: String(r.created_by || ''),
      updated_at: String(r.updated_at || r.created_at || '')
    };
  }

  function normalizeNotulensi(raw) {
    const r = raw || {};
    return {
      id_notulensi: String(r.id_notulensi || r.id || ''),
      id_kegiatan: String(r.id_kegiatan || ''),
      judul_rapat: String(r.judul_rapat || r.judul || ''),
      tanggal_rapat: toIsoDate(r.tanggal_rapat || r.tanggal || todayIso()),
      waktu_rapat: String(r.waktu_rapat || r.waktu || ''),
      tempat_rapat: String(r.tempat_rapat || r.tempat || ''),
      pemimpin_rapat: String(r.pemimpin_rapat || ''),
      notulis: String(r.notulis || ''),
      jumlah_hadir: r.jumlah_hadir !== undefined && r.jumlah_hadir !== '' ? Number(r.jumlah_hadir) : '',
      peserta_ringkas: String(r.peserta_ringkas || r.daftar_peserta || ''),
      agenda: String(r.agenda || ''),
      pembahasan: String(r.pembahasan || r.ringkasan || ''),
      keputusan: String(r.keputusan || r.kesepakatan || ''),
      tindak_lanjut: parseTindakLanjut(r.tindak_lanjut),
      lampiran_url: String(r.lampiran_url || r.scan_url || r.file_url || ''),
      status: String(r.status || 'FINAL').toUpperCase(),
      created_by: String(r.created_by || ''),
      updated_at: String(r.updated_at || r.created_at || '')
    };
  }

  function parseTindakLanjut(val) {
    if (Array.isArray(val)) {
      return val.map(function (item) {
        return {
          tugas: String((item && item.tugas) || ''),
          pic: String((item && item.pic) || ''),
          tenggat: toIsoDateOrEmpty(item && item.tenggat),
          status: String((item && item.status) || 'BELUM').toUpperCase()
        };
      }).filter(function (x) { return x.tugas || x.pic; });
    }
    if (typeof val === 'string' && val.trim()) {
      const trimmed = val.trim();
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) return parseTindakLanjut(parsed);
        } catch (_err) {
          // fallback ke plain text per baris
        }
      }
      return trimmed.split(/\r?\n/).map(function (line) {
        return line.trim();
      }).filter(Boolean).map(function (line) {
        return { tugas: line, pic: '', tenggat: '', status: 'BELUM' };
      });
    }
    return [];
  }

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function toIsoDate(val) {
    if (!val) return todayIso();
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    return todayIso();
  }

  function toIsoDateOrEmpty(val) {
    if (!val) return '';
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    return '';
  }

  function formatDateId(iso) {
    if (!iso) return '-';
    const parts = String(iso).slice(0, 10).split('-');
    if (parts.length !== 3) return String(iso);
    const bulan = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    const y = Number(parts[0]);
    const m = Number(parts[1]) - 1;
    const d = Number(parts[2]);
    if (m < 0 || m > 11 || !d) return String(iso);
    return d + ' ' + bulan[m] + ' ' + y;
  }

  function extractUrutFromNomor(nomor) {
    const match = String(nomor || '').trim().match(/^(\d{1,5})\s*\//);
    return match ? Number(match[1]) : 0;
  }

  function previewNextNomorSurat(pengaturan, suratList, tanggalIso) {
    const cfg = pengaturan || getPengaturan();
    const list = Array.isArray(suratList) ? suratList : getSuratList();
    const tgl = toIsoDate(tanggalIso || todayIso());
    const parts = tgl.split('-');
    const tahun = Number(parts[0]) || new Date().getFullYear();
    const bulanIdx = Math.max(0, Math.min(11, (Number(parts[1]) || 1) - 1));
    const bulanRomawi = ROMAN_MONTHS[bulanIdx];

    const prefix = String(cfg.nomor_surat_prefix || cfg.prefix_nomor_surat || 'MGMP-MTK.R2').trim();
    const counterYear = Number(cfg.nomor_surat_tahun || tahun);
    const cfgCounter = counterYear === tahun ? Number(cfg.nomor_surat_counter || cfg.counter_surat_keluar || 0) : 0;

    let maxInYear = 0;
    list.forEach(function (item) {
      const s = normalizeSurat(item);
      if (s.jenis !== 'KELUAR') return;
      const itemYear = Number(String(s.tanggal_surat || '').slice(0, 4));
      if (itemYear === tahun) {
        const u = s.nomor_urut || extractUrutFromNomor(s.nomor_surat);
        if (u > maxInYear) maxInYear = u;
      }
    });

    const nextSeq = Math.max(cfgCounter, maxInYear) + 1;
    const padded = String(nextSeq).padStart(3, '0');
    return {
      seq: nextSeq,
      nomor: padded + '/' + prefix + '/' + bulanRomawi + '/' + tahun,
      tahun: tahun,
      prefix: prefix
    };
  }

  function findKegiatanLabel(idKegiatan) {
    if (!idKegiatan) return '';
    const list = getKegiatanList();
    const found = list.find(function (k) {
      return String(k.id_kegiatan || k.id || '') === String(idKegiatan);
    });
    if (!found) return '';
    const nama = found.nama_kegiatan || found.judul || found.nama || '';
    const tgl = found.tanggal ? ' (' + formatDateId(toIsoDate(found.tanggal)) + ')' : '';
    return nama + tgl;
  }

  function extractYears(items, dateField) {
    const set = new Set();
    set.add(String(new Date().getFullYear()));
    items.forEach(function (it) {
      const y = String(it[dateField] || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    });
    return Array.from(set).sort(function (a, b) { return Number(b) - Number(a); });
  }

  function upsertLocalRecord(collectionKey, idKey, record) {
    const st = getAppState();
    const current = Array.isArray(st[collectionKey]) ? st[collectionKey].slice() : [];
    const recId = String(record[idKey] || '');
    const idx = current.findIndex(function (x) {
      return String((x && (x[idKey] || x.id)) || '') === recId && recId !== '';
    });
    if (idx >= 0) {
      current[idx] = Object.assign({}, current[idx], record);
    } else {
      current.unshift(record);
    }
    if (localState.ctx && typeof localState.ctx.setState === 'function') {
      const patch = {};
      patch[collectionKey] = current;
      localState.ctx.setState(patch);
    } else {
      st[collectionKey] = current;
    }
  }

  async function triggerSyncAfterMutation() {
    if (localState.ctx && typeof localState.ctx.syncAfterMutation === 'function') {
      try {
        await localState.ctx.syncAfterMutation();
      } catch (_e) {
        // State lokal sudah diperbarui optimistik; delta akan menyusul otomatis
      }
    }
  }

  /* ============================================================================
   * 3. RENDER TAB SURAT (KELUAR AUTO-NUMBER & MASUK)
   * ========================================================================== */

  function renderSuratView(container, ctx) {
    if (ctx) localState.ctx = ctx;
    if (container) localState.suratContainer = container;
    const host = localState.suratContainer;
    if (!host) return;

    const allSurat = getSuratList().sort(function (a, b) {
      if (a.tanggal_surat !== b.tanggal_surat) {
        return a.tanggal_surat < b.tanggal_surat ? 1 : -1;
      }
      return (b.nomor_urut || 0) - (a.nomor_urut || 0);
    });

    const pengaturan = getPengaturan();
    const nextPreview = previewNextNomorSurat(pengaturan, allSurat, todayIso());
    const years = extractYears(allSurat, 'tanggal_surat');
    const editable = canEdit();

    const totalKeluar = allSurat.filter(function (s) { return s.jenis === 'KELUAR' && s.status !== 'BATAL'; }).length;
    const totalMasuk = allSurat.filter(function (s) { return s.jenis === 'MASUK' && s.status !== 'BATAL'; }).length;
    const totalScan = allSurat.filter(function (s) { return !!s.lampiran_url; }).length;

    const f = localState.suratFilter;
    const q = f.search.trim().toLowerCase();
    const filtered = allSurat.filter(function (s) {
      if (f.jenis !== 'ALL' && s.jenis !== f.jenis) return false;
      if (f.status !== 'ALL' && s.status !== f.status) return false;
      if (f.tahun !== 'ALL' && String(s.tanggal_surat).slice(0, 4) !== f.tahun) return false;
      if (q) {
        const hay = [s.nomor_surat, s.perihal, s.tujuan_pengirim, s.sifat, s.isi_ringkas].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    const html = ''
      + '<div class="space-y-4">'
      // Banner Header & Auto-Number Non-Reusable Info
      + '  <div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">'
      + '    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">'
      + '      <div>'
      + '        <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold mb-1.5">'
      + '          <span>Arsip Persuratan</span>'
      + '          <span class="text-blue-300">&bull;</span>'
      + '          <span>Auto-Number Non-Reusable</span>'
      + '        </div>'
      + '        <h2 class="text-lg sm:text-xl font-extrabold text-slate-900">Surat Keluar &amp; Surat Masuk</h2>'
      + '        <p class="text-xs text-slate-500 mt-0.5">Estimasi nomor keluar berikutnya: <strong class="text-slate-800 font-mono">' + esc(nextPreview.nomor) + '</strong> (dikunci otomatis saat disimpan).</p>'
      + '      </div>'
      + (editable
        ? ('      <div class="flex items-center gap-2 flex-wrap">'
          + '        <button type="button" data-action="new-surat-keluar" class="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-xs font-bold shadow-sm transition">'
          + '          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 5v14M5 12h14"/></svg>'
          + '          <span>Buat Surat Keluar</span>'
          + '        </button>'
          + '        <button type="button" data-action="new-surat-masuk" class="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition">'
          + '          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>'
          + '          <span>Catat Surat Masuk</span>'
          + '        </button>'
          + '      </div>')
        : '')
      + '    </div>'
      // KPI Ringkas
      + '    <div class="grid grid-cols-3 gap-2.5 mt-4">'
      + '      <div class="rounded-2xl bg-blue-50/70 border border-blue-100 p-3">'
      + '        <p class="text-[11px] font-semibold text-blue-700">Surat Keluar</p>'
      + '        <p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalKeluar + '</p>'
      + '      </div>'
      + '      <div class="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-3">'
      + '        <p class="text-[11px] font-semibold text-emerald-700">Surat Masuk</p>'
      + '        <p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalMasuk + '</p>'
      + '      </div>'
      + '      <div class="rounded-2xl bg-slate-50 border border-slate-200/70 p-3">'
      + '        <p class="text-[11px] font-semibold text-slate-600">Arsip Scan</p>'
      + '        <p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalScan + '</p>'
      + '      </div>'
      + '    </div>'
      + '  </div>'

      // Filter Bar
      + '  <div class="rounded-3xl bg-white border border-slate-200/80 p-3.5 shadow-sm flex flex-col sm:flex-row gap-2.5">'
      + '    <div class="relative flex-1">'
      + '      <input type="search" data-filter="surat-search" value="' + esc(f.search) + '" placeholder="Cari nomor surat, perihal, tujuan/pengirim..." class="w-full pl-9 pr-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500">'
      + '      <svg class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>'
      + '    </div>'
      + '    <div class="flex items-center gap-2 overflow-x-auto pb-0.5 sm:pb-0">'
      + '      <select data-filter="surat-jenis" class="px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-500">'
      + '        <option value="ALL"' + (f.jenis === 'ALL' ? ' selected' : '') + '>Semua Jenis</option>'
      + '        <option value="KELUAR"' + (f.jenis === 'KELUAR' ? ' selected' : '') + '>Surat Keluar</option>'
      + '        <option value="MASUK"' + (f.jenis === 'MASUK' ? ' selected' : '') + '>Surat Masuk</option>'
      + '      </select>'
      + '      <select data-filter="surat-status" class="px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-500">'
      + '        <option value="ALL"' + (f.status === 'ALL' ? ' selected' : '') + '>Semua Status</option>'
      + '        <option value="TERKIRIM"' + (f.status === 'TERKIRIM' ? ' selected' : '') + '>Terkirim</option>'
      + '        <option value="DITERIMA"' + (f.status === 'DITERIMA' ? ' selected' : '') + '>Diterima</option>'
      + '        <option value="ARSIP"' + (f.status === 'ARSIP' ? ' selected' : '') + '>Arsip</option>'
      + '        <option value="BATAL"' + (f.status === 'BATAL' ? ' selected' : '') + '>Dibatalkan</option>'
      + '      </select>'
      + '      <select data-filter="surat-tahun" class="px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-500">'
      + '        <option value="ALL"' + (f.tahun === 'ALL' ? ' selected' : '') + '>Semua Tahun</option>'
      + years.map(function (y) {
          return '<option value="' + esc(y) + '"' + (f.tahun === y ? ' selected' : '') + '>' + esc(y) + '</option>';
        }).join('')
      + '      </select>'
      + '    </div>'
      + '  </div>'

      // Daftar Surat
      + (filtered.length === 0
        ? renderEmptyCard(
            'Belum ada data surat yang cocok',
            allSurat.length === 0
              ? 'Mulai buat Surat Keluar bernomor otomatis atau catat Surat Masuk lengkap dengan hasil scan kamera.'
              : 'Ubah kata kunci pencarian atau filter jenis/tahun untuk melihat arsip lainnya.'
          )
        : ('  <div class="space-y-2.5">' + filtered.map(function (s) {
            return renderSuratCard(s, editable);
          }).join('') + '</div>'))
      + '</div>';

    host.innerHTML = html;
    bindSuratViewEvents(host);
  }

  function renderSuratCard(s, editable) {
    const isKeluar = s.jenis === 'KELUAR';
    const isBatal = s.status === 'BATAL';
    const jenisBadge = isKeluar
      ? 'bg-blue-50 text-blue-700 border-blue-200/80'
      : 'bg-emerald-50 text-emerald-700 border-emerald-200/80';
    const statusBadge = isBatal
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : s.status === 'ARSIP'
        ? 'bg-slate-100 text-slate-600 border-slate-200'
        : 'bg-amber-50 text-amber-700 border-amber-200/80';

    return ''
      + '<article class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm hover:border-blue-200 transition ' + (isBatal ? 'opacity-75' : '') + '">'
      + '  <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">'
      + '    <div class="min-w-0 flex-1">'
      + '      <div class="flex items-center gap-1.5 flex-wrap mb-1.5">'
      + '        <span class="px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold tracking-wide ' + jenisBadge + '">' + (isKeluar ? 'KELUAR' : 'MASUK') + '</span>'
      + '        <span class="px-2.5 py-0.5 rounded-full border text-[10px] font-bold ' + statusBadge + '">' + esc(s.status) + '</span>'
      + '        <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold">' + esc(s.sifat) + '</span>'
      + (s.lampiran_url ? '<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">Lampiran Scan</span>' : '')
      + '      </div>'
      + '      <p class="font-mono text-xs font-bold text-slate-500 ' + (isBatal ? 'line-through' : '') + '">' + esc(s.nomor_surat || '(Nomor belum terbit)') + '</p>'
      + '      <h3 class="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 break-words">' + esc(s.perihal || '(Tanpa Perihal)') + '</h3>'
      + '      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1.5">'
      + '        <span><strong class="text-slate-700">' + (isKeluar ? 'Tujuan:' : 'Pengirim:') + '</strong> ' + esc(s.tujuan_pengirim || '-') + '</span>'
      + '        <span><strong class="text-slate-700">Tanggal:</strong> ' + esc(formatDateId(s.tanggal_surat)) + '</span>'
      + '      </div>'
      + '    </div>'
      + '    <div class="flex items-center gap-1.5 flex-wrap sm:flex-nowrap shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100">'
      + '      <button type="button" data-action="detail-surat" data-id="' + esc(s.id_surat) + '" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">Detail</button>'
      + '      <button type="button" data-action="pdf-surat" data-id="' + esc(s.id_surat) + '" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition" title="Cetak / Simpan PDF">PDF</button>'
      + '      <button type="button" data-action="docx-surat" data-id="' + esc(s.id_surat) + '" class="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition" title="Unduh Dokumen Word">DOCX</button>'
      + (editable
        ? '      <button type="button" data-action="edit-surat" data-id="' + esc(s.id_surat) + '" class="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition">Edit</button>'
        : '')
      + '    </div>'
      + '  </div>'
      + '</article>';
  }

  function bindSuratViewEvents(host) {
    if (host._ssSuratBound) return;
    host._ssSuratBound = true;

    host.addEventListener('input', function (e) {
      const target = e.target;
      if (target && target.getAttribute('data-filter') === 'surat-search') {
        localState.suratFilter.search = target.value;
        const selStart = target.selectionStart;
        renderSuratView(host);
        const restored = host.querySelector('[data-filter="surat-search"]');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(selStart, selStart); } catch (_e) {}
        }
      }
    });

    host.addEventListener('change', function (e) {
      const target = e.target;
      if (!target) return;
      const key = target.getAttribute('data-filter');
      if (key === 'surat-jenis') {
        localState.suratFilter.jenis = target.value;
        renderSuratView(host);
      } else if (key === 'surat-status') {
        localState.suratFilter.status = target.value;
        renderSuratView(host);
      } else if (key === 'surat-tahun') {
        localState.suratFilter.tahun = target.value;
        renderSuratView(host);
      }
    });

    host.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');
      if (action === 'new-surat-keluar') {
        openSuratModal(null, 'KELUAR');
      } else if (action === 'new-surat-masuk') {
        openSuratModal(null, 'MASUK');
      } else if (action === 'detail-surat') {
        openSuratDetail(id);
      } else if (action === 'edit-surat') {
        const found = getSuratList().find(function (s) { return s.id_surat === id; });
        if (found) openSuratModal(found, found.jenis);
      } else if (action === 'pdf-surat') {
        const found = getSuratList().find(function (s) { return s.id_surat === id; });
        if (found) exportSuratPdf(found);
      } else if (action === 'docx-surat') {
        const found = getSuratList().find(function (s) { return s.id_surat === id; });
        if (found) exportSuratDocx(found);
      }
    });
  }

  /* ============================================================================
   * 4. MODAL FORM SURAT & DETAIL SURAT
   * ========================================================================== */

  function openSuratModal(suratOrNull, defaultJenis) {
    const isEdit = !!(suratOrNull && suratOrNull.id_surat);
    const data = isEdit
      ? normalizeSurat(suratOrNull)
      : normalizeSurat({
          jenis: defaultJenis === 'MASUK' ? 'MASUK' : 'KELUAR',
          tanggal_surat: todayIso(),
          sifat: defaultJenis === 'MASUK' ? 'Biasa' : 'Undangan',
          status: defaultJenis === 'MASUK' ? 'DITERIMA' : 'TERKIRIM'
        });

    const isKeluar = data.jenis === 'KELUAR';
    const nextPreview = previewNextNomorSurat(getPengaturan(), getSuratList(), data.tanggal_surat);
    const kegiatanList = getKegiatanList();

    // State sementara lampiran scan dalam modal
    const modalDraft = {
      scan_base64: '',
      scan_filename: '',
      lampiran_url: data.lampiran_url || ''
    };

    const statusOptions = isKeluar ? SURAT_STATUS_KELUAR : SURAT_STATUS_MASUK;

    const bodyHtml = ''
      + '<form id="ss-form-surat" class="space-y-4">'
      + '  <input type="hidden" name="id_surat" value="' + esc(data.id_surat) + '">'
      + '  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Jenis Surat</label>'
      + '      <select name="jenis" ' + (isEdit ? 'disabled' : '') + ' class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 disabled:opacity-70">'
      + '        <option value="KELUAR"' + (isKeluar ? ' selected' : '') + '>Surat Keluar (Auto-Number)</option>'
      + '        <option value="MASUK"' + (!isKeluar ? ' selected' : '') + '>Surat Masuk</option>'
      + '      </select>'
      + '    </div>'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Tanggal Surat</label>'
      + '      <input type="date" name="tanggal_surat" required value="' + esc(data.tanggal_surat) + '" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '    </div>'
      + '  </div>'

      // Nomor Surat (Readonly & Auto-Number Non-Reusable untuk KELUAR)
      + '  <div id="ss-nomor-box" class="rounded-2xl p-3.5 border ' + (isKeluar ? 'bg-blue-50/60 border-blue-200' : 'bg-slate-50 border-slate-200') + '">'
      + '    <div class="flex items-center justify-between gap-2 mb-1">'
      + '      <label class="text-xs font-bold text-slate-800">Nomor Surat</label>'
      + '      <span id="ss-nomor-badge" class="text-[10px] font-extrabold px-2 py-0.5 rounded-full ' + (isKeluar ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700') + '">'
      + (isKeluar ? (isEdit ? 'TERKUNCI (NON-REUSABLE)' : 'OTOMATIS OLEH SERVER') : 'INPUT MANUAL')
      + '      </span>'
      + '    </div>'
      + '    <input type="text" name="nomor_surat" value="' + esc(isKeluar ? (isEdit ? data.nomor_surat : nextPreview.nomor) : data.nomor_surat) + '" ' + (isKeluar ? 'readonly' : 'required') + ' placeholder="Contoh: 045/DINAS-DIK/XII/2026" class="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 font-mono text-xs font-bold text-slate-900 read-only:bg-blue-50/40 read-only:text-blue-900">'
      + '    <p id="ss-nomor-hint" class="text-[11px] text-slate-600 mt-1.5">'
      + (isKeluar
          ? (isEdit
              ? 'Nomor surat keluar bersifat permanen (non-reusable). Jika surat batal digunakan, ubah status menjadi BATAL.'
              : 'Nomor di atas adalah estimasi berurutan. Server akan menerbitkan dan mengunci nomor resmi secara atomik saat disimpan.')
          : 'Masukkan nomor resmi yang tertera pada dokumen surat masuk dari instansi/pengirim.')
      + '    </p>'
      + '  </div>'

      + '  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Sifat / Kategori</label>'
      + '      <select name="sifat" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + SURAT_SIFAT_LIST.map(function (sf) {
          return '<option value="' + esc(sf) + '"' + (data.sifat === sf ? ' selected' : '') + '>' + esc(sf) + '</option>';
        }).join('')
      + '      </select>'
      + '    </div>'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Status Surat</label>'
      + '      <select name="status" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + statusOptions.map(function (st) {
          return '<option value="' + esc(st) + '"' + (data.status === st ? ' selected' : '') + '>' + esc(st) + '</option>';
        }).join('')
      + '      </select>'
      + '    </div>'
      + '  </div>'

      + '  <div>'
      + '    <label class="block text-xs font-bold text-slate-700 mb-1">Perihal <span class="text-rose-500">*</span></label>'
      + '    <input type="text" name="perihal" required value="' + esc(data.perihal) + '" placeholder="Contoh: Undangan Pertemuan Rutin MGMP Matematika Rayon 2" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '  </div>'

      + '  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">'
      + '    <div>'
      + '      <label id="ss-label-tujuan" class="block text-xs font-bold text-slate-700 mb-1">' + (isKeluar ? 'Tujuan / Yth.' : 'Pengirim / Instansi Asal') + ' <span class="text-rose-500">*</span></label>'
      + '      <input type="text" name="tujuan_pengirim" required value="' + esc(data.tujuan_pengirim) + '" placeholder="' + (isKeluar ? 'Yth. Kepala Sekolah / Guru Matematika se-Rayon 2' : 'Contoh: Dinas Pendidikan Kabupaten') + '" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '    </div>'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Keterangan Lampiran</label>'
      + '      <input type="text" name="lampiran_ket" value="' + esc(data.lampiran_ket) + '" placeholder="Contoh: - atau 1 berkas" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '    </div>'
      + '  </div>'

      + '  <div>'
      + '    <label class="block text-xs font-bold text-slate-700 mb-1">Tautkan Kegiatan (Opsional)</label>'
      + '    <select name="id_kegiatan" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '      <option value="">-- Tidak ditautkan ke kegiatan tertentu --</option>'
      + kegiatanList.map(function (k) {
          const kid = String(k.id_kegiatan || k.id || '');
          const label = (k.nama_kegiatan || k.judul || 'Kegiatan') + (k.tanggal ? ' (' + formatDateId(toIsoDate(k.tanggal)) + ')' : '');
          return '<option value="' + esc(kid) + '"' + (data.id_kegiatan === kid ? ' selected' : '') + '>' + esc(label) + '</option>';
        }).join('')
      + '    </select>'
      + '  </div>'

      + '  <div>'
      + '    <div class="flex items-center justify-between mb-1">'
      + '      <label class="text-xs font-bold text-slate-700">Isi Surat / Ringkasan</label>'
      + '      <button type="button" id="ss-btn-template-undangan" class="text-[11px] font-bold text-blue-600 hover:underline">Isi Template Undangan</button>'
      + '    </div>'
      + '    <textarea name="isi_ringkas" rows="6" placeholder="Tuliskan badan surat lengkap (untuk ekspor PDF/DOCX resmi) atau ringkasan isi surat masuk..." class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs leading-relaxed text-slate-800">' + esc(data.isi_ringkas) + '</textarea>'
      + '  </div>'

      + '  <div>'
      + '    <label class="block text-xs font-bold text-slate-700 mb-1">Tembusan (Opsional, pisahkan dengan baris baru)</label>'
      + '    <textarea name="tembusan" rows="2" placeholder="1. Pengawas Pembina&#10;2. Arsip" class="w-full px-3.5 py-2 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-800">' + esc(data.tembusan) + '</textarea>'
      + '  </div>'

      // Lampiran & Camera Document Scanner
      + '  <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">'
      + '    <div class="flex items-center justify-between gap-2 flex-wrap">'
      + '      <div>'
      + '        <p class="text-xs font-bold text-slate-800">Scan Dokumen / Lampiran Digital</p>'
      + '        <p class="text-[11px] text-slate-500">Pindai surat fisik langsung dengan kamera (filter tajam &amp; hemat kuota) atau tempel URL Drive.</p>'
      + '      </div>'
      + '      <button type="button" id="ss-btn-open-scanner-surat" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition">'
      + '        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>'
      + '        <span>Scan Kamera</span>'
      + '      </button>'
      + '    </div>'
      + '    <input type="url" name="lampiran_url" value="' + esc(data.lampiran_url) + '" placeholder="https://drive.google.com/... (otomatis terisi saat scan disimpan)" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700">'
      + '    <div id="ss-surat-scan-preview" class="' + (data.lampiran_url ? '' : 'hidden') + ' pt-1">'
      + renderScanPreviewSnippet(data.lampiran_url, '')
      + '    </div>'
      + '  </div>'
      + '</form>';

    const footerHtml = ''
      + '<button type="button" data-ss-close-modal class="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Batal</button>'
      + '<button type="submit" form="ss-form-surat" id="ss-btn-save-surat" class="px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm">' + (isEdit ? 'Simpan Perubahan' : 'Terbitkan &amp; Simpan Surat') + '</button>';

    openModal({
      title: isEdit ? ('Edit Surat ' + data.jenis) : ('Buat Surat ' + data.jenis),
      body: bodyHtml,
      footer: footerHtml,
      size: 'lg',
      onMount: function (root) {
        const form = root.querySelector('#ss-form-surat');
        if (!form) return;

        const jenisEl = form.querySelector('[name="jenis"]');
        const tglEl = form.querySelector('[name="tanggal_surat"]');
        const nomorEl = form.querySelector('[name="nomor_surat"]');
        const statusEl = form.querySelector('[name="status"]');
        const nomorBox = form.querySelector('#ss-nomor-box');
        const nomorBadge = form.querySelector('#ss-nomor-badge');
        const nomorHint = form.querySelector('#ss-nomor-hint');
        const labelTujuan = form.querySelector('#ss-label-tujuan');
        const tujuanEl = form.querySelector('[name="tujuan_pengirim"]');
        const previewBox = form.querySelector('#ss-surat-scan-preview');
        const urlEl = form.querySelector('[name="lampiran_url"]');

        function refreshJenisUI() {
          const j = jenisEl.value;
          const keluar = j === 'KELUAR';
          if (keluar && !isEdit) {
            const p = previewNextNomorSurat(getPengaturan(), getSuratList(), tglEl.value);
            nomorEl.value = p.nomor;
            nomorEl.readOnly = true;
            nomorEl.required = false;
            nomorBox.className = 'rounded-2xl p-3.5 border bg-blue-50/60 border-blue-200';
            nomorBadge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-blue-600 text-white';
            nomorBadge.textContent = 'OTOMATIS OLEH SERVER';
            nomorHint.textContent = 'Nomor di atas adalah estimasi berurutan. Server akan menerbitkan dan mengunci nomor resmi secara atomik saat disimpan.';
          } else if (!keluar) {
            nomorEl.readOnly = false;
            nomorEl.required = true;
            if (!isEdit && nomorEl.value === nextPreview.nomor) nomorEl.value = '';
            nomorBox.className = 'rounded-2xl p-3.5 border bg-slate-50 border-slate-200';
            nomorBadge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700';
            nomorBadge.textContent = 'INPUT MANUAL';
            nomorHint.textContent = 'Masukkan nomor resmi yang tertera pada dokumen surat masuk dari instansi/pengirim.';
          }
          labelTujuan.innerHTML = (keluar ? 'Tujuan / Yth.' : 'Pengirim / Instansi Asal') + ' <span class="text-rose-500">*</span>';
          tujuanEl.placeholder = keluar ? 'Yth. Kepala Sekolah / Guru Matematika se-Rayon 2' : 'Contoh: Dinas Pendidikan Kabupaten';

          if (!isEdit) {
            const opts = keluar ? SURAT_STATUS_KELUAR : SURAT_STATUS_MASUK;
            statusEl.innerHTML = opts.map(function (st) {
              return '<option value="' + esc(st) + '">' + esc(st) + '</option>';
            }).join('');
          }
        }

        if (!isEdit) {
          jenisEl.addEventListener('change', refreshJenisUI);
          tglEl.addEventListener('change', function () {
            if (jenisEl.value === 'KELUAR') {
              const p = previewNextNomorSurat(getPengaturan(), getSuratList(), tglEl.value);
              nomorEl.value = p.nomor;
            }
          });
        }

        const tplBtn = form.querySelector('#ss-btn-template-undangan');
        if (tplBtn) {
          tplBtn.addEventListener('click', function () {
            const isiEl = form.querySelector('[name="isi_ringkas"]');
            const kId = form.querySelector('[name="id_kegiatan"]').value;
            const kObj = getKegiatanList().find(function (k) {
              return String(k.id_kegiatan || k.id || '') === String(kId);
            });
            const tglAcara = kObj && kObj.tanggal ? formatDateId(toIsoDate(kObj.tanggal)) : '[Hari, Tanggal]';
            const tempatAcara = (kObj && (kObj.tempat || kObj.lokasi)) || '[Tempat Kegiatan]';
            const namaAcara = (kObj && (kObj.nama_kegiatan || kObj.judul)) || 'Pertemuan Rutin MGMP Matematika Rayon 2';
            isiEl.value = ''
              + 'Dengan hormat,\n'
              + 'Sehubungan dengan agenda program kerja MGMP Matematika Rayon 2, kami mengundang Bapak/Ibu Guru Matematika untuk hadir pada kegiatan:\n\n'
              + 'Hari / Tanggal : ' + tglAcara + '\n'
              + 'Waktu          : 08.30 WIB s.d. selesai\n'
              + 'Tempat         : ' + tempatAcara + '\n'
              + 'Agenda         : ' + namaAcara + '\n\n'
              + 'Demikian undangan ini kami sampaikan. Atas perhatian dan kehadiran Bapak/Ibu, kami ucapkan terima kasih.';
          });
        }

        const scanBtn = form.querySelector('#ss-btn-open-scanner-surat');
        if (scanBtn) {
          scanBtn.addEventListener('click', function () {
            openInlineScannerOverlay(function (captured) {
              modalDraft.scan_base64 = captured.dataUrl;
              modalDraft.scan_filename = captured.filename;
              previewBox.classList.remove('hidden');
              previewBox.innerHTML = renderScanPreviewSnippet(captured.dataUrl, captured.filename + ' (' + captured.kb + ' KB)');
              bindClearScanButton(previewBox, modalDraft, urlEl);
            });
          });
        }

        bindClearScanButton(previewBox, modalDraft, urlEl);

        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          const saveBtn = root.querySelector('#ss-btn-save-surat');
          const jenisVal = isEdit ? data.jenis : jenisEl.value;
          const payload = {
            id_surat: data.id_surat || '',
            jenis: jenisVal,
            auto_number: !isEdit && jenisVal === 'KELUAR',
            nomor_surat: (!isEdit && jenisVal === 'KELUAR') ? '' : nomorEl.value.trim(),
            tanggal_surat: tglEl.value || todayIso(),
            sifat: form.querySelector('[name="sifat"]').value,
            perihal: form.querySelector('[name="perihal"]').value.trim(),
            tujuan_pengirim: tujuanEl.value.trim(),
            lampiran_ket: form.querySelector('[name="lampiran_ket"]').value.trim() || '-',
            id_kegiatan: form.querySelector('[name="id_kegiatan"]').value,
            isi_ringkas: form.querySelector('[name="isi_ringkas"]').value.trim(),
            tembusan: form.querySelector('[name="tembusan"]').value.trim(),
            lampiran_url: urlEl.value.trim(),
            status: statusEl.value,
            scan_base64: modalDraft.scan_base64 || '',
            scan_filename: modalDraft.scan_filename || ''
          };

          if (!payload.perihal || !payload.tujuan_pengirim) {
            toast('Perihal dan Tujuan/Pengirim wajib diisi.', 'warning');
            return;
          }
          if (jenisVal === 'MASUK' && !payload.nomor_surat) {
            toast('Nomor Surat wajib diisi untuk Surat Masuk.', 'warning');
            return;
          }

          if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.textContent = 'Menyimpan...';
          }

          try {
            const res = await apiCall('saveSurat', payload);
            const saved = normalizeSurat((res && (res.data || res.surat || res.record)) || Object.assign({}, payload, {
              id_surat: payload.id_surat || ('SRT-' + Date.now()),
              nomor_surat: payload.nomor_surat || nextPreview.nomor,
              lampiran_url: payload.lampiran_url || (modalDraft.scan_base64 ? modalDraft.scan_base64 : '')
            }));
            upsertLocalRecord('surat', 'id_surat', saved);
            closeModal();
            renderSuratView();
            toast(
              !isEdit && jenisVal === 'KELUAR'
                ? ('Surat Keluar terbit: ' + saved.nomor_surat)
                : 'Data surat berhasil disimpan.',
              'success'
            );
            triggerSyncAfterMutation();
          } catch (err) {
            toast(err.message || 'Gagal menyimpan surat.', 'error');
            if (saveBtn) {
              saveBtn.disabled = false;
              saveBtn.textContent = isEdit ? 'Simpan Perubahan' : 'Terbitkan & Simpan Surat';
            }
          }
        });
      }
    });
  }

  function openSuratDetail(idOrObj) {
    const s = typeof idOrObj === 'string'
      ? getSuratList().find(function (x) { return x.id_surat === idOrObj; })
      : normalizeSurat(idOrObj);
    if (!s) return;

    const kegLabel = findKegiatanLabel(s.id_kegiatan);
    const isKeluar = s.jenis === 'KELUAR';
    const isImageUrl = s.lampiran_url && (/^data:image\//i.test(s.lampiran_url) || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(s.lampiran_url));

    const bodyHtml = ''
      + '<div class="space-y-4">'
      + '  <div class="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2">'
      + '    <div class="flex items-center gap-2 flex-wrap">'
      + '      <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ' + (isKeluar ? 'bg-blue-600 text-white' : 'bg-emerald-600 text-white') + '">SURAT ' + esc(s.jenis) + '</span>'
      + '      <span class="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-700">' + esc(s.status) + '</span>'
      + '      <span class="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-semibold text-slate-600">' + esc(s.sifat) + '</span>'
      + '    </div>'
      + '    <p class="font-mono text-sm font-extrabold text-slate-900">' + esc(s.nomor_surat || '-') + '</p>'
      + '    <h4 class="text-base font-extrabold text-slate-900">' + esc(s.perihal) + '</h4>'
      + '    <dl class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 text-xs">'
      + '      <div><dt class="text-slate-500">Tanggal Surat</dt><dd class="font-bold text-slate-800">' + esc(formatDateId(s.tanggal_surat)) + '</dd></div>'
      + '      <div><dt class="text-slate-500">' + (isKeluar ? 'Tujuan / Yth.' : 'Pengirim') + '</dt><dd class="font-bold text-slate-800">' + esc(s.tujuan_pengirim || '-') + '</dd></div>'
      + '      <div><dt class="text-slate-500">Lampiran</dt><dd class="font-bold text-slate-800">' + esc(s.lampiran_ket || '-') + '</dd></div>'
      + (kegLabel ? '      <div><dt class="text-slate-500">Kegiatan Terkait</dt><dd class="font-bold text-slate-800">' + esc(kegLabel) + '</dd></div>' : '')
      + '    </dl>'
      + '  </div>'

      + '  <div>'
      + '    <p class="text-xs font-bold text-slate-700 mb-1.5">Isi / Ringkasan Surat</p>'
      + '    <div class="rounded-2xl bg-white border border-slate-200 p-4 text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">' + esc(s.isi_ringkas || 'Belum ada teks isi surat.') + '</div>'
      + '  </div>'

      + (s.tembusan
        ? ('  <div>'
          + '    <p class="text-xs font-bold text-slate-700 mb-1">Tembusan</p>'
          + '    <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 whitespace-pre-wrap">' + esc(s.tembusan) + '</div>'
          + '  </div>')
        : '')

      + (s.lampiran_url
        ? ('  <div>'
          + '    <p class="text-xs font-bold text-slate-700 mb-1.5">Lampiran / Hasil Scan Dokumen</p>'
          + (isImageUrl
              ? '<div class="rounded-2xl border border-slate-200 overflow-hidden bg-slate-100"><img src="' + esc(s.lampiran_url) + '" alt="Scan Surat" class="w-full max-h-96 object-contain"></div>'
              : '<a href="' + esc(s.lampiran_url) + '" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold">Buka Berkas Lampiran &nearr;</a>')
          + '  </div>')
        : '')
      + '</div>';

    const footerHtml = ''
      + '<button type="button" id="ss-detail-surat-pdf" class="px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">Cetak / PDF</button>'
      + '<button type="button" id="ss-detail-surat-docx" class="px-4 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">Unduh DOCX</button>'
      + (canEdit() ? '<button type="button" id="ss-detail-surat-edit" class="px-4 py-2.5 rounded-2xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold">Edit</button>' : '')
      + '<button type="button" data-ss-close-modal class="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Tutup</button>';

    openModal({
      title: 'Detail Surat',
      body: bodyHtml,
      footer: footerHtml,
      size: 'lg',
      onMount: function (root) {
        const btnPdf = root.querySelector('#ss-detail-surat-pdf');
        const btnDocx = root.querySelector('#ss-detail-surat-docx');
        const btnEdit = root.querySelector('#ss-detail-surat-edit');
        if (btnPdf) btnPdf.addEventListener('click', function () { exportSuratPdf(s); });
        if (btnDocx) btnDocx.addEventListener('click', function () { exportSuratDocx(s); });
        if (btnEdit) btnEdit.addEventListener('click', function () { openSuratModal(s, s.jenis); });
      }
    });
  }

  /* ============================================================================
   * 5. RENDER TAB NOTULENSI RAPAT
   * ========================================================================== */

  function renderNotulensiView(container, ctx) {
    if (ctx) localState.ctx = ctx;
    if (container) localState.notulensiContainer = container;
    const host = localState.notulensiContainer;
    if (!host) return;

    const allNotulensi = getNotulensiList().sort(function (a, b) {
      return a.tanggal_rapat < b.tanggal_rapat ? 1 : (a.tanggal_rapat > b.tanggal_rapat ? -1 : 0);
    });

    const years = extractYears(allNotulensi, 'tanggal_rapat');
    const editable = canEdit();
    const f = localState.notulensiFilter;
    const q = f.search.trim().toLowerCase();

    const filtered = allNotulensi.filter(function (n) {
      if (f.status !== 'ALL' && n.status !== f.status) return false;
      if (f.tahun !== 'ALL' && String(n.tanggal_rapat).slice(0, 4) !== f.tahun) return false;
      if (q) {
        const hay = [n.judul_rapat, n.tempat_rapat, n.pemimpin_rapat, n.notulis, n.pembahasan, n.keputusan].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    const totalFinal = allNotulensi.filter(function (n) { return n.status === 'FINAL'; }).length;
    const totalDraft = allNotulensi.filter(function (n) { return n.status === 'DRAFT'; }).length;
    const totalActionOpen = allNotulensi.reduce(function (acc, n) {
      return acc + n.tindak_lanjut.filter(function (t) { return t.status !== 'SELESAI'; }).length;
    }, 0);

    const html = ''
      + '<div class="space-y-4">'
      + '  <div class="rounded-3xl bg-white border border-slate-200/80 p-4 sm:p-5 shadow-sm">'
      + '    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">'
      + '      <div>'
      + '        <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold mb-1.5">'
      + '          <span>Risalah Rapat</span>'
      + '          <span class="text-indigo-300">&bull;</span>'
      + '          <span>PDF &amp; DOCX Resmi</span>'
      + '        </div>'
      + '        <h2 class="text-lg sm:text-xl font-extrabold text-slate-900">Notulensi Pertemuan MGMP</h2>'
      + '        <p class="text-xs text-slate-500 mt-0.5">Dokumentasikan pembahasan, keputusan rapat, dan tindak lanjut terhubung ke agenda kegiatan.</p>'
      + '      </div>'
      + (editable
        ? ('      <button type="button" data-action="new-notulensi" class="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-xs font-bold shadow-sm transition self-start sm:self-auto">'
          + '        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 5v14M5 12h14"/></svg>'
          + '        <span>Buat Notulensi</span>'
          + '      </button>')
        : '')
      + '    </div>'
      + '    <div class="grid grid-cols-3 gap-2.5 mt-4">'
      + '      <div class="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-3">'
      + '        <p class="text-[11px] font-semibold text-emerald-700">Notulensi Final</p>'
      + '        <p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalFinal + '</p>'
      + '      </div>'
      + '      <div class="rounded-2xl bg-amber-50/70 border border-amber-100 p-3">'
      + '        <p class="text-[11px] font-semibold text-amber-700">Masih Draft</p>'
      + '        <p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalDraft + '</p>'
      + '      </div>'
      + '      <div class="rounded-2xl bg-blue-50/70 border border-blue-100 p-3">'
      + '        <p class="text-[11px] font-semibold text-blue-700">Tindak Lanjut Aktif</p>'
      + '        <p class="text-xl font-extrabold text-slate-900 mt-0.5">' + totalActionOpen + '</p>'
      + '      </div>'
      + '    </div>'
      + '  </div>'

      // Filter Notulensi
      + '  <div class="rounded-3xl bg-white border border-slate-200/80 p-3.5 shadow-sm flex flex-col sm:flex-row gap-2.5">'
      + '    <div class="relative flex-1">'
      + '      <input type="search" data-filter="notulensi-search" value="' + esc(f.search) + '" placeholder="Cari judul rapat, tempat, pemimpin, keputusan..." class="w-full pl-9 pr-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500">'
      + '      <svg class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>'
      + '    </div>'
      + '    <div class="flex items-center gap-2">'
      + '      <select data-filter="notulensi-status" class="px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700">'
      + '        <option value="ALL"' + (f.status === 'ALL' ? ' selected' : '') + '>Semua Status</option>'
      + '        <option value="FINAL"' + (f.status === 'FINAL' ? ' selected' : '') + '>Final</option>'
      + '        <option value="DRAFT"' + (f.status === 'DRAFT' ? ' selected' : '') + '>Draft</option>'
      + '      </select>'
      + '      <select data-filter="notulensi-tahun" class="px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700">'
      + '        <option value="ALL"' + (f.tahun === 'ALL' ? ' selected' : '') + '>Semua Tahun</option>'
      + years.map(function (y) {
          return '<option value="' + esc(y) + '"' + (f.tahun === y ? ' selected' : '') + '>' + esc(y) + '</option>';
        }).join('')
      + '      </select>'
      + '    </div>'
      + '  </div>'

      + (filtered.length === 0
        ? renderEmptyCard(
            'Belum ada notulensi rapat',
            allNotulensi.length === 0
              ? 'Buat notulensi rapat pertama untuk mencatat keputusan dan tindak lanjut pertemuan MGMP.'
              : 'Tidak ada notulensi yang cocok dengan filter pencarian Anda.'
          )
        : ('  <div class="space-y-2.5">' + filtered.map(function (n) {
            return renderNotulensiCard(n, editable);
          }).join('') + '</div>'))
      + '</div>';

    host.innerHTML = html;
    bindNotulensiViewEvents(host);
  }

  function renderNotulensiCard(n, editable) {
    const isFinal = n.status === 'FINAL';
    const tlCount = n.tindak_lanjut.length;
    const tlDone = n.tindak_lanjut.filter(function (t) { return t.status === 'SELESAI'; }).length;

    return ''
      + '<article class="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm hover:border-blue-200 transition">'
      + '  <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">'
      + '    <div class="min-w-0 flex-1">'
      + '      <div class="flex items-center gap-1.5 flex-wrap mb-1.5">'
      + '        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ' + (isFinal ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200') + '">' + esc(n.status) + '</span>'
      + '        <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold">' + esc(formatDateId(n.tanggal_rapat)) + '</span>'
      + (tlCount > 0 ? '<span class="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">Tindak Lanjut: ' + tlDone + '/' + tlCount + '</span>' : '')
      + (n.lampiran_url ? '<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">Lampiran</span>' : '')
      + '      </div>'
      + '      <h3 class="text-sm sm:text-base font-extrabold text-slate-900 break-words">' + esc(n.judul_rapat || '(Tanpa Judul)') + '</h3>'
      + '      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1.5">'
      + '        <span><strong class="text-slate-700">Tempat:</strong> ' + esc(n.tempat_rapat || '-') + '</span>'
      + '        <span><strong class="text-slate-700">Pemimpin:</strong> ' + esc(n.pemimpin_rapat || '-') + '</span>'
      + (n.jumlah_hadir !== '' ? '        <span><strong class="text-slate-700">Hadir:</strong> ' + esc(n.jumlah_hadir) + ' orang</span>' : '')
      + '      </div>'
      + (n.keputusan
        ? '<p class="text-xs text-slate-600 mt-2 line-clamp-2"><strong class="text-slate-800">Keputusan:</strong> ' + esc(n.keputusan) + '</p>'
        : '')
      + '    </div>'
      + '    <div class="flex items-center gap-1.5 flex-wrap sm:flex-nowrap shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100">'
      + '      <button type="button" data-action="detail-notulensi" data-id="' + esc(n.id_notulensi) + '" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">Detail</button>'
      + '      <button type="button" data-action="pdf-notulensi" data-id="' + esc(n.id_notulensi) + '" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition">PDF</button>'
      + '      <button type="button" data-action="docx-notulensi" data-id="' + esc(n.id_notulensi) + '" class="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition">DOCX</button>'
      + (editable
        ? '      <button type="button" data-action="edit-notulensi" data-id="' + esc(n.id_notulensi) + '" class="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition">Edit</button>'
        : '')
      + '    </div>'
      + '  </div>'
      + '</article>';
  }

  function bindNotulensiViewEvents(host) {
    if (host._ssNotulensiBound) return;
    host._ssNotulensiBound = true;

    host.addEventListener('input', function (e) {
      const target = e.target;
      if (target && target.getAttribute('data-filter') === 'notulensi-search') {
        localState.notulensiFilter.search = target.value;
        const selStart = target.selectionStart;
        renderNotulensiView(host);
        const restored = host.querySelector('[data-filter="notulensi-search"]');
        if (restored) {
          restored.focus();
          try { restored.setSelectionRange(selStart, selStart); } catch (_e) {}
        }
      }
    });

    host.addEventListener('change', function (e) {
      const target = e.target;
      if (!target) return;
      const key = target.getAttribute('data-filter');
      if (key === 'notulensi-status') {
        localState.notulensiFilter.status = target.value;
        renderNotulensiView(host);
      } else if (key === 'notulensi-tahun') {
        localState.notulensiFilter.tahun = target.value;
        renderNotulensiView(host);
      }
    });

    host.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      const id = btn.getAttribute('data-id');
      if (action === 'new-notulensi') {
        openNotulensiModal(null);
      } else if (action === 'detail-notulensi') {
        openNotulensiDetail(id);
      } else if (action === 'edit-notulensi') {
        const found = getNotulensiList().find(function (n) { return n.id_notulensi === id; });
        if (found) openNotulensiModal(found);
      } else if (action === 'pdf-notulensi') {
        const found = getNotulensiList().find(function (n) { return n.id_notulensi === id; });
        if (found) exportNotulensiPdf(found);
      } else if (action === 'docx-notulensi') {
        const found = getNotulensiList().find(function (n) { return n.id_notulensi === id; });
        if (found) exportNotulensiDocx(found);
      }
    });
  }

  /* ============================================================================
   * 6. MODAL FORM NOTULENSI & DETAIL NOTULENSI
   * ========================================================================== */

  function openNotulensiModal(notulensiOrNull, defaultKegiatanId) {
    const isEdit = !!(notulensiOrNull && notulensiOrNull.id_notulensi);
    const pengaturan = getPengaturan();
    const data = isEdit
      ? normalizeNotulensi(notulensiOrNull)
      : normalizeNotulensi({
          id_kegiatan: defaultKegiatanId || '',
          tanggal_rapat: todayIso(),
          waktu_rapat: '08.30 - 12.00 WIB',
          pemimpin_rapat: pengaturan.ketua_nama || '',
          notulis: pengaturan.sekretaris_nama || '',
          status: 'FINAL'
        });

    const kegiatanList = getKegiatanList();
    const modalDraft = {
      scan_base64: '',
      scan_filename: '',
      lampiran_url: data.lampiran_url || ''
    };

    const tlRows = data.tindak_lanjut.length > 0 ? data.tindak_lanjut : [];

    const bodyHtml = ''
      + '<form id="ss-form-notulensi" class="space-y-4">'
      + '  <input type="hidden" name="id_notulensi" value="' + esc(data.id_notulensi) + '">'

      + '  <div>'
      + '    <label class="block text-xs font-bold text-slate-700 mb-1">Tautkan Kegiatan (Isi Otomatis Tanggal &amp; Tempat)</label>'
      + '    <select name="id_kegiatan" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '      <option value="">-- Rapat Umum / Tanpa Tautan Kegiatan --</option>'
      + kegiatanList.map(function (k) {
          const kid = String(k.id_kegiatan || k.id || '');
          const label = (k.nama_kegiatan || k.judul || 'Kegiatan') + (k.tanggal ? ' (' + formatDateId(toIsoDate(k.tanggal)) + ')' : '');
          return '<option value="' + esc(kid) + '"' + (data.id_kegiatan === kid ? ' selected' : '') + '>' + esc(label) + '</option>';
        }).join('')
      + '    </select>'
      + '  </div>'

      + '  <div>'
      + '    <label class="block text-xs font-bold text-slate-700 mb-1">Judul / Nama Rapat <span class="text-rose-500">*</span></label>'
      + '    <input type="text" name="judul_rapat" required value="' + esc(data.judul_rapat) + '" placeholder="Contoh: Rapat Penyusunan Kisi-Kisi Asesmen Semester Genap" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '  </div>'

      + '  <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Tanggal Rapat</label>'
      + '      <input type="date" name="tanggal_rapat" required value="' + esc(data.tanggal_rapat) + '" class="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '    </div>'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Waktu</label>'
      + '      <input type="text" name="waktu_rapat" value="' + esc(data.waktu_rapat) + '" placeholder="08.30 - 12.00 WIB" class="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '    </div>'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Status</label>'
      + '      <select name="status" class="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800">'
      + '        <option value="FINAL"' + (data.status === 'FINAL' ? ' selected' : '') + '>FINAL</option>'
      + '        <option value="DRAFT"' + (data.status === 'DRAFT' ? ' selected' : '') + '>DRAFT</option>'
      + '      </select>'
      + '    </div>'
      + '  </div>'

      + '  <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">'
      + '    <div class="sm:col-span-2">'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Tempat Rapat</label>'
      + '      <input type="text" name="tempat_rapat" value="' + esc(data.tempat_rapat) + '" placeholder="Contoh: Aula SMPN 1 Rayon 2" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '    </div>'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Jumlah Hadir</label>'
      + '      <input type="number" min="0" name="jumlah_hadir" value="' + esc(data.jumlah_hadir) + '" placeholder="0" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '    </div>'
      + '  </div>'

      + '  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Pemimpin Rapat</label>'
      + '      <input type="text" name="pemimpin_rapat" value="' + esc(data.pemimpin_rapat) + '" placeholder="Nama Ketua / Pemimpin Rapat" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '    </div>'
      + '    <div>'
      + '      <label class="block text-xs font-bold text-slate-700 mb-1">Notulis</label>'
      + '      <input type="text" name="notulis" value="' + esc(data.notulis) + '" placeholder="Nama Sekretaris / Notulis" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800">'
      + '    </div>'
      + '  </div>'

      + '  <div>'
      + '    <label class="block text-xs font-bold text-slate-700 mb-1">Agenda Rapat</label>'
      + '    <textarea name="agenda" rows="2" placeholder="1. Pembukaan&#10;2. Pembahasan Materi&#10;3. Kesepakatan &amp; Penutup" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-800">' + esc(data.agenda) + '</textarea>'
      + '  </div>'

      + '  <div>'
      + '    <label class="block text-xs font-bold text-slate-700 mb-1">Jalannya Pembahasan <span class="text-rose-500">*</span></label>'
      + '    <textarea name="pembahasan" rows="5" required placeholder="Catat poin penting jalannya diskusi, masukan peserta, dan paparan narasumber..." class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs leading-relaxed text-slate-800">' + esc(data.pembahasan) + '</textarea>'
      + '  </div>'

      + '  <div>'
      + '    <label class="block text-xs font-bold text-slate-700 mb-1">Keputusan / Kesepakatan Rapat</label>'
      + '    <textarea name="keputusan" rows="3" placeholder="Tuliskan poin keputusan resmi hasil pertemuan..." class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs leading-relaxed text-slate-800">' + esc(data.keputusan) + '</textarea>'
      + '  </div>'

      // Tindak Lanjut Dinamis
      + '  <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">'
      + '    <div class="flex items-center justify-between gap-2">'
      + '      <p class="text-xs font-bold text-slate-800">Daftar Tindak Lanjut (Action Items)</p>'
      + '      <button type="button" id="ss-btn-add-tl" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold">+ Tambah Baris</button>'
      + '    </div>'
      + '    <div id="ss-tl-list" class="space-y-2">'
      + (tlRows.length > 0
          ? tlRows.map(renderTindakLanjutInputRow).join('')
          : '<p id="ss-tl-empty" class="text-[11px] text-slate-500 italic">Belum ada item tindak lanjut. Klik "+ Tambah Baris" jika diperlukan.</p>')
      + '    </div>'
      + '  </div>'

      + '  <div>'
      + '    <label class="block text-xs font-bold text-slate-700 mb-1">Ringkasan Peserta (Opsional)</label>'
      + '    <input type="text" name="peserta_ringkas" value="' + esc(data.peserta_ringkas) + '" placeholder="Contoh: Perwakilan guru matematika dari 14 sekolah Rayon 2" class="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-800">'
      + '  </div>'

      // Lampiran / Scan Daftar Hadir
      + '  <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">'
      + '    <div class="flex items-center justify-between gap-2 flex-wrap">'
      + '      <div>'
      + '        <p class="text-xs font-bold text-slate-800">Scan Daftar Hadir / Dokumentasi</p>'
      + '        <p class="text-[11px] text-slate-500">Pindai lembar daftar hadir atau foto kegiatan dengan kamera.</p>'
      + '      </div>'
      + '      <button type="button" id="ss-btn-open-scanner-notulensi" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm">'
      + '        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>'
      + '        <span>Scan Kamera</span>'
      + '      </button>'
      + '    </div>'
      + '    <input type="url" name="lampiran_url" value="' + esc(data.lampiran_url) + '" placeholder="https://drive.google.com/..." class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-700">'
      + '    <div id="ss-notulensi-scan-preview" class="' + (data.lampiran_url ? '' : 'hidden') + ' pt-1">'
      + renderScanPreviewSnippet(data.lampiran_url, '')
      + '    </div>'
      + '  </div>'
      + '</form>';

    const footerHtml = ''
      + '<button type="button" data-ss-close-modal class="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Batal</button>'
      + '<button type="submit" form="ss-form-notulensi" id="ss-btn-save-notulensi" class="px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm">' + (isEdit ? 'Simpan Perubahan' : 'Simpan Notulensi') + '</button>';

    openModal({
      title: isEdit ? 'Edit Notulensi Rapat' : 'Buat Notulensi Rapat',
      body: bodyHtml,
      footer: footerHtml,
      size: 'lg',
      onMount: function (root) {
        const form = root.querySelector('#ss-form-notulensi');
        if (!form) return;

        const kegEl = form.querySelector('[name="id_kegiatan"]');
        const tlListEl = form.querySelector('#ss-tl-list');
        const addTlBtn = form.querySelector('#ss-btn-add-tl');
        const previewBox = form.querySelector('#ss-notulensi-scan-preview');
        const urlEl = form.querySelector('[name="lampiran_url"]');

        // Autofill dari Kegiatan terpilih
        kegEl.addEventListener('change', function () {
          const kObj = kegiatanList.find(function (k) {
            return String(k.id_kegiatan || k.id || '') === String(kegEl.value);
          });
          if (!kObj) return;
          const judulEl = form.querySelector('[name="judul_rapat"]');
          const tglEl = form.querySelector('[name="tanggal_rapat"]');
          const tempatEl = form.querySelector('[name="tempat_rapat"]');
          if (!judulEl.value.trim()) judulEl.value = kObj.nama_kegiatan || kObj.judul || '';
          if (kObj.tanggal) tglEl.value = toIsoDate(kObj.tanggal);
          if (!tempatEl.value.trim() && (kObj.tempat || kObj.lokasi)) {
            tempatEl.value = kObj.tempat || kObj.lokasi;
          }
        });

        addTlBtn.addEventListener('click', function () {
          const emptyNote = tlListEl.querySelector('#ss-tl-empty');
          if (emptyNote) emptyNote.remove();
          const wrapper = document.createElement('div');
          wrapper.innerHTML = renderTindakLanjutInputRow({ tugas: '', pic: '', tenggat: '', status: 'BELUM' });
          if (wrapper.firstElementChild) tlListEl.appendChild(wrapper.firstElementChild);
        });

        tlListEl.addEventListener('click', function (e) {
          const rm = e.target.closest('[data-ss-remove-tl]');
          if (!rm) return;
          const row = rm.closest('[data-ss-tl-row]');
          if (row) row.remove();
          if (!tlListEl.querySelector('[data-ss-tl-row]')) {
            tlListEl.innerHTML = '<p id="ss-tl-empty" class="text-[11px] text-slate-500 italic">Belum ada item tindak lanjut. Klik "+ Tambah Baris" jika diperlukan.</p>';
          }
        });

        const scanBtn = form.querySelector('#ss-btn-open-scanner-notulensi');
        if (scanBtn) {
          scanBtn.addEventListener('click', function () {
            openInlineScannerOverlay(function (captured) {
              modalDraft.scan_base64 = captured.dataUrl;
              modalDraft.scan_filename = captured.filename;
              previewBox.classList.remove('hidden');
              previewBox.innerHTML = renderScanPreviewSnippet(captured.dataUrl, captured.filename + ' (' + captured.kb + ' KB)');
              bindClearScanButton(previewBox, modalDraft, urlEl);
            });
          });
        }

        bindClearScanButton(previewBox, modalDraft, urlEl);

        form.addEventListener('submit', async function (e) {
          e.preventDefault();
          const saveBtn = root.querySelector('#ss-btn-save-notulensi');
          const tlItems = Array.from(tlListEl.querySelectorAll('[data-ss-tl-row]')).map(function (row) {
            return {
              tugas: row.querySelector('[data-tl="tugas"]').value.trim(),
              pic: row.querySelector('[data-tl="pic"]').value.trim(),
              tenggat: row.querySelector('[data-tl="tenggat"]').value,
              status: row.querySelector('[data-tl="status"]').value
            };
          }).filter(function (x) { return x.tugas || x.pic; });

          const jumlahRaw = form.querySelector('[name="jumlah_hadir"]').value;
          const payload = {
            id_notulensi: data.id_notulensi || '',
            id_kegiatan: kegEl.value,
            judul_rapat: form.querySelector('[name="judul_rapat"]').value.trim(),
            tanggal_rapat: form.querySelector('[name="tanggal_rapat"]').value || todayIso(),
            waktu_rapat: form.querySelector('[name="waktu_rapat"]').value.trim(),
            tempat_rapat: form.querySelector('[name="tempat_rapat"]').value.trim(),
            pemimpin_rapat: form.querySelector('[name="pemimpin_rapat"]').value.trim(),
            notulis: form.querySelector('[name="notulis"]').value.trim(),
            jumlah_hadir: jumlahRaw === '' ? '' : Number(jumlahRaw),
            peserta_ringkas: form.querySelector('[name="peserta_ringkas"]').value.trim(),
            agenda: form.querySelector('[name="agenda"]').value.trim(),
            pembahasan: form.querySelector('[name="pembahasan"]').value.trim(),
            keputusan: form.querySelector('[name="keputusan"]').value.trim(),
            tindak_lanjut: JSON.stringify(tlItems),
            lampiran_url: urlEl.value.trim(),
            status: form.querySelector('[name="status"]').value,
            scan_base64: modalDraft.scan_base64 || '',
            scan_filename: modalDraft.scan_filename || ''
          };

          if (!payload.judul_rapat || !payload.pembahasan) {
            toast('Judul Rapat dan Jalannya Pembahasan wajib diisi.', 'warning');
            return;
          }

          if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.textContent = 'Menyimpan...';
          }

          try {
            const res = await apiCall('saveNotulensi', payload);
            const saved = normalizeNotulensi((res && (res.data || res.notulensi || res.record)) || Object.assign({}, payload, {
              id_notulensi: payload.id_notulensi || ('NOT-' + Date.now()),
              lampiran_url: payload.lampiran_url || (modalDraft.scan_base64 ? modalDraft.scan_base64 : '')
            }));
            upsertLocalRecord('notulensi', 'id_notulensi', saved);
            closeModal();
            renderNotulensiView();
            toast('Notulensi rapat berhasil disimpan.', 'success');
            triggerSyncAfterMutation();
          } catch (err) {
            toast(err.message || 'Gagal menyimpan notulensi.', 'error');
            if (saveBtn) {
              saveBtn.disabled = false;
              saveBtn.textContent = isEdit ? 'Simpan Perubahan' : 'Simpan Notulensi';
            }
          }
        });
      }
    });
  }

  function renderTindakLanjutInputRow(item) {
    const t = item || {};
    return ''
      + '<div data-ss-tl-row class="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2.5 rounded-xl bg-white border border-slate-200">'
      + '  <input type="text" data-tl="tugas" value="' + esc(t.tugas || '') + '" placeholder="Uraian tugas / tindak lanjut" class="sm:col-span-5 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800">'
      + '  <input type="text" data-tl="pic" value="' + esc(t.pic || '') + '" placeholder="PIC" class="sm:col-span-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800">'
      + '  <input type="date" data-tl="tenggat" value="' + esc(t.tenggat || '') + '" class="sm:col-span-2 px-2 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800">'
      + '  <select data-tl="status" class="sm:col-span-2 px-2 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700">'
      + '    <option value="BELUM"' + (t.status === 'BELUM' ? ' selected' : '') + '>Belum</option>'
      + '    <option value="PROSES"' + (t.status === 'PROSES' ? ' selected' : '') + '>Proses</option>'
      + '    <option value="SELESAI"' + (t.status === 'SELESAI' ? ' selected' : '') + '>Selesai</option>'
      + '  </select>'
      + '  <button type="button" data-ss-remove-tl class="sm:col-span-1 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-extrabold" title="Hapus baris">&times;</button>'
      + '</div>';
  }

  function openNotulensiDetail(idOrObj) {
    const n = typeof idOrObj === 'string'
      ? getNotulensiList().find(function (x) { return x.id_notulensi === idOrObj; })
      : normalizeNotulensi(idOrObj);
    if (!n) return;

    const kegLabel = findKegiatanLabel(n.id_kegiatan);
    const isImageUrl = n.lampiran_url && (/^data:image\//i.test(n.lampiran_url) || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(n.lampiran_url));

    const bodyHtml = ''
      + '<div class="space-y-4">'
      + '  <div class="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2">'
      + '    <div class="flex items-center gap-2">'
      + '      <span class="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ' + (n.status === 'FINAL' ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white') + '">' + esc(n.status) + '</span>'
      + (kegLabel ? '<span class="text-[11px] font-semibold text-blue-700">' + esc(kegLabel) + '</span>' : '')
      + '    </div>'
      + '    <h4 class="text-base font-extrabold text-slate-900">' + esc(n.judul_rapat) + '</h4>'
      + '    <dl class="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 text-xs">'
      + '      <div><dt class="text-slate-500">Tanggal</dt><dd class="font-bold text-slate-800">' + esc(formatDateId(n.tanggal_rapat)) + '</dd></div>'
      + '      <div><dt class="text-slate-500">Waktu</dt><dd class="font-bold text-slate-800">' + esc(n.waktu_rapat || '-') + '</dd></div>'
      + '      <div><dt class="text-slate-500">Tempat</dt><dd class="font-bold text-slate-800">' + esc(n.tempat_rapat || '-') + '</dd></div>'
      + '      <div><dt class="text-slate-500">Pemimpin Rapat</dt><dd class="font-bold text-slate-800">' + esc(n.pemimpin_rapat || '-') + '</dd></div>'
      + '      <div><dt class="text-slate-500">Notulis</dt><dd class="font-bold text-slate-800">' + esc(n.notulis || '-') + '</dd></div>'
      + '      <div><dt class="text-slate-500">Peserta Hadir</dt><dd class="font-bold text-slate-800">' + (n.jumlah_hadir !== '' ? esc(n.jumlah_hadir) + ' orang' : '-') + '</dd></div>'
      + '    </dl>'
      + '  </div>'

      + (n.agenda
        ? ('  <div><p class="text-xs font-bold text-slate-700 mb-1">Agenda</p>'
          + '  <div class="rounded-2xl bg-white border border-slate-200 p-3.5 text-xs text-slate-800 whitespace-pre-wrap">' + esc(n.agenda) + '</div></div>')
        : '')

      + '  <div>'
      + '    <p class="text-xs font-bold text-slate-700 mb-1">Jalannya Pembahasan</p>'
      + '    <div class="rounded-2xl bg-white border border-slate-200 p-3.5 text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">' + esc(n.pembahasan || '-') + '</div>'
      + '  </div>'

      + (n.keputusan
        ? ('  <div><p class="text-xs font-bold text-slate-700 mb-1">Keputusan Rapat</p>'
          + '  <div class="rounded-2xl bg-emerald-50/60 border border-emerald-200 p-3.5 text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">' + esc(n.keputusan) + '</div></div>')
        : '')

      + (n.tindak_lanjut.length > 0
        ? ('  <div>'
          + '    <p class="text-xs font-bold text-slate-700 mb-1.5">Tindak Lanjut</p>'
          + '    <div class="overflow-x-auto rounded-2xl border border-slate-200">'
          + '      <table class="w-full text-left text-xs">'
          + '        <thead class="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">'
          + '          <tr><th class="px-3 py-2">Tugas</th><th class="px-3 py-2">PIC</th><th class="px-3 py-2">Tenggat</th><th class="px-3 py-2">Status</th></tr>'
          + '        </thead>'
          + '        <tbody class="divide-y divide-slate-100">'
          + n.tindak_lanjut.map(function (t) {
              return '<tr>'
                + '<td class="px-3 py-2 font-medium text-slate-800">' + esc(t.tugas) + '</td>'
                + '<td class="px-3 py-2 text-slate-600">' + esc(t.pic || '-') + '</td>'
                + '<td class="px-3 py-2 text-slate-600">' + esc(t.tenggat ? formatDateId(t.tenggat) : '-') + '</td>'
                + '<td class="px-3 py-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ' + (t.status === 'SELESAI' ? 'bg-emerald-100 text-emerald-700' : t.status === 'PROSES' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600') + '">' + esc(t.status) + '</span></td>'
                + '</tr>';
            }).join('')
          + '        </tbody>'
          + '      </table>'
          + '    </div>'
          + '  </div>')
        : '')

      + (n.lampiran_url
        ? ('  <div>'
          + '    <p class="text-xs font-bold text-slate-700 mb-1.5">Lampiran / Daftar Hadir</p>'
          + (isImageUrl
              ? '<div class="rounded-2xl border border-slate-200 overflow-hidden bg-slate-100"><img src="' + esc(n.lampiran_url) + '" alt="Lampiran Notulensi" class="w-full max-h-96 object-contain"></div>'
              : '<a href="' + esc(n.lampiran_url) + '" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold">Buka Lampiran &nearr;</a>')
          + '  </div>')
        : '')
      + '</div>';

    const footerHtml = ''
      + '<button type="button" id="ss-detail-not-pdf" class="px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">Cetak / PDF</button>'
      + '<button type="button" id="ss-detail-not-docx" class="px-4 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">Unduh DOCX</button>'
      + (canEdit() ? '<button type="button" id="ss-detail-not-edit" class="px-4 py-2.5 rounded-2xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold">Edit</button>' : '')
      + '<button type="button" data-ss-close-modal class="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Tutup</button>';

    openModal({
      title: 'Detail Notulensi Rapat',
      body: bodyHtml,
      footer: footerHtml,
      size: 'lg',
      onMount: function (root) {
        const btnPdf = root.querySelector('#ss-detail-not-pdf');
        const btnDocx = root.querySelector('#ss-detail-not-docx');
        const btnEdit = root.querySelector('#ss-detail-not-edit');
        if (btnPdf) btnPdf.addEventListener('click', function () { exportNotulensiPdf(n); });
        if (btnDocx) btnDocx.addEventListener('click', function () { exportNotulensiDocx(n); });
        if (btnEdit) btnEdit.addEventListener('click', function () { openNotulensiModal(n); });
      }
    });
  }

  /* ============================================================================
   * 7. CAMERA DOCUMENT SCANNER (OVERLAY MANDIRI & MODAL PUBLIK)
   * ========================================================================== */

  function stopCameraStream() {
    if (localState.activeStream) {
      try {
        localState.activeStream.getTracks().forEach(function (track) { track.stop(); });
      } catch (_e) {}
      localState.activeStream = null;
    }
  }

  function renderScanPreviewSnippet(src, label) {
    if (!src) return '';
    const isImg = /^data:image\//i.test(src) || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(src);
    return ''
      + '<div class="flex items-center gap-3 p-2.5 rounded-xl bg-white border border-slate-200">'
      + (isImg
          ? '<img src="' + esc(src) + '" alt="Pratinjau Scan" class="w-14 h-16 object-cover rounded-lg border border-slate-200 shrink-0">'
          : '<div class="w-14 h-16 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center text-[10px] font-extrabold shrink-0">FILE</div>')
      + '  <div class="min-w-0 flex-1">'
      + '    <p class="text-xs font-bold text-slate-800 truncate">' + esc(label || 'Lampiran Dokumen Siap') + '</p>'
      + '    <p class="text-[11px] text-emerald-600 font-semibold">Tersimpan di draf form</p>'
      + '  </div>'
      + '  <button type="button" data-ss-clear-scan class="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold">Hapus</button>'
      + '</div>';
  }

  function bindClearScanButton(previewBox, draft, urlEl) {
    if (!previewBox) return;
    const btn = previewBox.querySelector('[data-ss-clear-scan]');
    if (!btn) return;
    btn.addEventListener('click', function () {
      draft.scan_base64 = '';
      draft.scan_filename = '';
      if (urlEl) urlEl.value = '';
      previewBox.innerHTML = '';
      previewBox.classList.add('hidden');
    });
  }

  /**
   * Overlay scanner tingkat atas (muncul di atas modal form surat/notulensi
   * tanpa menghancurkan input form yang sedang diisi).
   */
  function openInlineScannerOverlay(onDone) {
    stopCameraStream();
    const existing = document.getElementById('ss-scanner-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'ss-scanner-overlay';
    overlay.className = 'fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4';
    overlay.innerHTML = ''
      + '<div class="bg-white w-full max-w-2xl rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">'
      + '  <div class="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-100">'
      + '    <div>'
      + '      <h3 class="text-sm sm:text-base font-extrabold text-slate-900">Camera Document Scanner</h3>'
      + '      <p class="text-[11px] text-slate-500">Pindai surat / daftar hadir dengan filter kontras dokumen &amp; kompresi otomatis.</p>'
      + '    </div>'
      + '    <button type="button" data-scan-close class="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold">&times;</button>'
      + '  </div>'

      + '  <div class="p-4 overflow-y-auto flex-1 space-y-3">'
      // Stage 1: Sumber Kamera / Upload
      + '    <div id="ss-scan-stage-capture" class="space-y-3">'
      + '      <div class="relative rounded-2xl overflow-hidden bg-slate-900 aspect-[4/3] flex items-center justify-center">'
      + '        <video id="ss-scan-video" autoplay playsinline muted class="w-full h-full object-cover hidden"></video>'
      + '        <div id="ss-scan-placeholder" class="text-center px-6 py-8 text-slate-300 space-y-2">'
      + '          <div class="w-12 h-12 rounded-2xl bg-slate-800 text-blue-400 mx-auto flex items-center justify-center">'
      + '            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>'
      + '          </div>'
      + '          <p class="text-xs font-bold text-white">Aktifkan Kamera Belakang atau Ambil Foto</p>'
      + '          <p class="text-[11px] text-slate-400">Letakkan dokumen di permukaan terang dan rata agar hasil pindaian tajam.</p>'
      + '        </div>'
      + '        <div id="ss-scan-guide" class="hidden pointer-events-none absolute inset-4 border-2 border-dashed border-white/60 rounded-xl"></div>'
      + '      </div>'

      + '      <div class="flex items-center justify-center gap-2 flex-wrap">'
      + '        <button type="button" id="ss-scan-start-cam" class="px-4 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm">Buka Kamera Langsung</button>'
      + '        <button type="button" id="ss-scan-snap" class="hidden px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">Jepret Dokumen</button>'
      + '        <label class="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer">'
      + '          <span>Kamera HP / Galeri</span>'
      + '          <input type="file" id="ss-scan-file" accept="image/*" capture="environment" class="hidden">'
      + '        </label>'
      + '      </div>'
      + '    </div>'

      // Stage 2: Preview & Filter Dokumen
      + '    <div id="ss-scan-stage-edit" class="hidden space-y-3">'
      + '      <div class="rounded-2xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center max-h-[48vh]">'
      + '        <canvas id="ss-scan-canvas" class="max-w-full max-h-[48vh] object-contain"></canvas>'
      + '      </div>'
      + '      <div class="flex items-center justify-between gap-2 flex-wrap">'
      + '        <div class="flex items-center gap-1.5 flex-wrap">'
      + '          <button type="button" data-scan-filter="enhance" class="px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-600 text-white">Teks Tajam</button>'
      + '          <button type="button" data-scan-filter="bw" class="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700">Hitam Putih</button>'
      + '          <button type="button" data-scan-filter="original" class="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700">Warna Asli</button>'
      + '          <button type="button" id="ss-scan-rotate" class="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">Putar 90&deg;</button>'
      + '        </div>'
      + '        <span id="ss-scan-size-info" class="text-[11px] font-mono font-bold text-slate-500">0 KB</span>'
      + '      </div>'
      + '    </div>'
      + '  </div>'

      + '  <div class="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">'
      + '    <button type="button" id="ss-scan-retake" class="hidden px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold">Ulangi</button>'
      + '    <div class="flex items-center gap-2 ml-auto">'
      + '      <button type="button" data-scan-close class="px-4 py-2 rounded-xl bg-slate-200/80 text-slate-700 text-xs font-bold">Batal</button>'
      + '      <button type="button" id="ss-scan-confirm" disabled class="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-bold">Gunakan Hasil Scan</button>'
      + '    </div>'
      + '  </div>'
      + '</div>';

    document.body.appendChild(overlay);

    const videoEl = overlay.querySelector('#ss-scan-video');
    const placeholderEl = overlay.querySelector('#ss-scan-placeholder');
    const guideEl = overlay.querySelector('#ss-scan-guide');
    const stageCapture = overlay.querySelector('#ss-scan-stage-capture');
    const stageEdit = overlay.querySelector('#ss-scan-stage-edit');
    const startCamBtn = overlay.querySelector('#ss-scan-start-cam');
    const snapBtn = overlay.querySelector('#ss-scan-snap');
    const fileInput = overlay.querySelector('#ss-scan-file');
    const canvasEl = overlay.querySelector('#ss-scan-canvas');
    const sizeInfoEl = overlay.querySelector('#ss-scan-size-info');
    const rotateBtn = overlay.querySelector('#ss-scan-rotate');
    const retakeBtn = overlay.querySelector('#ss-scan-retake');
    const confirmBtn = overlay.querySelector('#ss-scan-confirm');

    let sourceImage = null;
    let rotation = 0;
    let filterMode = 'enhance';
    let lastResult = null;

    function closeScanner() {
      stopCameraStream();
      overlay.remove();
    }

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.closest('[data-scan-close]')) {
        closeScanner();
      }
    });

    function renderProcessedCanvas() {
      if (!sourceImage) return;
      const maxDim = 1500;
      const rawW = sourceImage.naturalWidth || sourceImage.width;
      const rawH = sourceImage.naturalHeight || sourceImage.height;
      const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
      const drawW = Math.max(1, Math.round(rawW * scale));
      const drawH = Math.max(1, Math.round(rawH * scale));
      const rotated90 = rotation % 180 !== 0;

      canvasEl.width = rotated90 ? drawH : drawW;
      canvasEl.height = rotated90 ? drawW : drawH;

      const ctx = canvasEl.getContext('2d', { willReadFrequently: true });
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);
      ctx.translate(canvasEl.width / 2, canvasEl.height / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(sourceImage, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      if (filterMode === 'enhance' || filterMode === 'bw') {
        const imgData = ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
        const d = imgData.data;
        if (filterMode === 'enhance') {
          const contrast = 1.38;
          const intercept = 128 * (1 - contrast) + 14;
          for (let i = 0; i < d.length; i += 4) {
            d[i] = clampByte(d[i] * contrast + intercept);
            d[i + 1] = clampByte(d[i + 1] * contrast + intercept);
            d[i + 2] = clampByte(d[i + 2] * contrast + intercept);
          }
        } else {
          // Hitam putih kontras tinggi untuk dokumen teks
          for (let i = 0; i < d.length; i += 4) {
            const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            const boosted = clampByte((lum - 128) * 1.95 + 142);
            const finalVal = boosted > 205 ? 255 : (boosted < 55 ? 20 : boosted);
            d[i] = finalVal;
            d[i + 1] = finalVal;
            d[i + 2] = finalVal;
          }
        }
        ctx.putImageData(imgData, 0, 0);
      }

      // Kompresi adaptif agar hemat payload GAS
      let quality = 0.82;
      let dataUrl = canvasEl.toDataURL('image/jpeg', quality);
      while (dataUrl.length > 480000 && quality > 0.52) {
        quality -= 0.08;
        dataUrl = canvasEl.toDataURL('image/jpeg', quality);
      }

      const kb = Math.max(1, Math.round((dataUrl.length * 3) / 4 / 1024));
      sizeInfoEl.textContent = kb + ' KB • ' + canvasEl.width + '×' + canvasEl.height + 'px';
      lastResult = {
        dataUrl: dataUrl,
        kb: kb,
        filename: 'scan-dokumen-' + todayIso() + '-' + String(Date.now()).slice(-4) + '.jpg'
      };
      confirmBtn.disabled = false;
    }

    function enterEditStage(img) {
      stopCameraStream();
      sourceImage = img;
      rotation = 0;
      stageCapture.classList.add('hidden');
      stageEdit.classList.remove('hidden');
      retakeBtn.classList.remove('hidden');
      renderProcessedCanvas();
    }

    startCamBtn.addEventListener('click', async function () {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        toast('Browser tidak mendukung kamera langsung. Gunakan tombol Kamera HP / Galeri.', 'warning');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } },
          audio: false
        });
        localState.activeStream = stream;
        videoEl.srcObject = stream;
        videoEl.classList.remove('hidden');
        placeholderEl.classList.add('hidden');
        guideEl.classList.remove('hidden');
        snapBtn.classList.remove('hidden');
        startCamBtn.classList.add('hidden');
      } catch (_err) {
        toast('Izin kamera ditolak atau kamera tidak tersedia. Gunakan Kamera HP / Galeri.', 'warning');
      }
    });

    snapBtn.addEventListener('click', function () {
      if (!videoEl.videoWidth || !videoEl.videoHeight) return;
      const temp = document.createElement('canvas');
      temp.width = videoEl.videoWidth;
      temp.height = videoEl.videoHeight;
      temp.getContext('2d').drawImage(videoEl, 0, 0);
      const img = new Image();
      img.onload = function () { enterEditStage(img); };
      img.src = temp.toDataURL('image/jpeg', 0.92);
    });

    fileInput.addEventListener('change', function () {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function (ev) {
        const img = new Image();
        img.onload = function () { enterEditStage(img); };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });

    overlay.querySelectorAll('[data-scan-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        filterMode = btn.getAttribute('data-scan-filter');
        overlay.querySelectorAll('[data-scan-filter]').forEach(function (b) {
          const active = b === btn;
          b.className = 'px-3 py-1.5 rounded-xl text-xs font-bold ' + (active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700');
        });
        renderProcessedCanvas();
      });
    });

    rotateBtn.addEventListener('click', function () {
      rotation = (rotation + 90) % 360;
      renderProcessedCanvas();
    });

    retakeBtn.addEventListener('click', function () {
      sourceImage = null;
      lastResult = null;
      confirmBtn.disabled = true;
      stageEdit.classList.add('hidden');
      stageCapture.classList.remove('hidden');
      retakeBtn.classList.add('hidden');
      videoEl.classList.add('hidden');
      guideEl.classList.add('hidden');
      snapBtn.classList.add('hidden');
      placeholderEl.classList.remove('hidden');
      startCamBtn.classList.remove('hidden');
      fileInput.value = '';
    });

    confirmBtn.addEventListener('click', function () {
      if (!lastResult) return;
      const result = lastResult;
      closeScanner();
      if (typeof onDone === 'function') onDone(result);
    });
  }

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : v);
  }

  /* ============================================================================
   * 8. GENERATOR DOKUMEN RESMI (KOP MGMP -> PDF & DOCX)
   * ========================================================================== */

  function buildKopHtml(cfg) {
    const namaOrg = cfg.nama_organisasi || 'MUSYAWARAH GURU MATA PELAJARAN (MGMP) MATEMATIKA';
    const wilayah = cfg.wilayah || cfg.sub_judul_kop || 'RAYON 2';
    const alamat = cfg.alamat_sekretariat || 'Sekretariat MGMP Matematika Rayon 2';
    const kontak = [cfg.email_organisasi, cfg.telepon_organisasi].filter(Boolean).join(' • ');
    const logoUrl = cfg.logo_url || './assets/icons/icon-192.png';

    return ''
      + '<table style="width:100%;border-collapse:collapse;border-bottom:3px double #111827;margin-bottom:16px;padding-bottom:8px;">'
      + '  <tr>'
      + '    <td style="width:76px;vertical-align:middle;padding-bottom:8px;">'
      + '      <img src="' + esc(logoUrl) + '" alt="Logo" style="width:64px;height:64px;object-fit:contain;">'
      + '    </td>'
      + '    <td style="text-align:center;vertical-align:middle;padding-bottom:8px;">'
      + '      <div style="font-size:14pt;font-weight:800;letter-spacing:0.3px;color:#0f172a;">' + esc(namaOrg) + '</div>'
      + '      <div style="font-size:12pt;font-weight:700;color:#1e293b;margin-top:2px;">' + esc(wilayah) + '</div>'
      + '      <div style="font-size:9.5pt;color:#334155;margin-top:3px;">' + esc(alamat) + (kontak ? ('<br>' + esc(kontak)) : '') + '</div>'
      + '    </td>'
      + '    <td style="width:76px;"></td>'
      + '  </tr>'
      + '</table>';
  }

  function buildSuratDocumentHtml(surat, cfg) {
    const s = normalizeSurat(surat);
    const kota = cfg.kota_ttd || 'Rayon 2';
    const ketuaNama = cfg.ketua_nama || '_________________________';
    const ketuaNip = cfg.ketua_nip ? ('NIP. ' + cfg.ketua_nip) : '';
    const sekNama = cfg.sekretaris_nama || '_________________________';
    const sekNip = cfg.sekretaris_nip ? ('NIP. ' + cfg.sekretaris_nip) : '';

    const paragrafHtml = (s.isi_ringkas || '').split(/\n{2,}/).map(function (p) {
      return '<p style="margin:0 0 10px 0;text-align:justify;white-space:pre-wrap;line-height:1.6;">' + esc(p.trim()) + '</p>';
    }).join('');

    return ''
      + '<div style="font-family:\'Times New Roman\',Times,serif;font-size:11.5pt;color:#0f172a;max-width:740px;margin:0 auto;padding:12px;">'
      + buildKopHtml(cfg)
      + '<div style="text-align:right;margin-bottom:12px;">' + esc(kota) + ', ' + esc(formatDateId(s.tanggal_surat)) + '</div>'
      + '<table style="width:100%;border-collapse:collapse;margin-bottom:14px;">'
      + '  <tr><td style="width:92px;vertical-align:top;">Nomor</td><td style="width:14px;vertical-align:top;">:</td><td><strong>' + esc(s.nomor_surat || '-') + '</strong></td></tr>'
      + '  <tr><td style="vertical-align:top;">Sifat</td><td style="vertical-align:top;">:</td><td>' + esc(s.sifat || 'Biasa') + '</td></tr>'
      + '  <tr><td style="vertical-align:top;">Lampiran</td><td style="vertical-align:top;">:</td><td>' + esc(s.lampiran_ket || '-') + '</td></tr>'
      + '  <tr><td style="vertical-align:top;">Perihal</td><td style="vertical-align:top;">:</td><td><strong>' + esc(s.perihal || '-') + '</strong></td></tr>'
      + '</table>'
      + '<div style="margin-bottom:16px;">'
      + '  <div>' + (s.jenis === 'KELUAR' ? 'Kepada Yth.' : 'Dari / Pengirim:') + '</div>'
      + '  <div style="font-weight:700;margin-top:2px;">' + esc(s.tujuan_pengirim || '-') + '</div>'
      + (s.jenis === 'KELUAR' ? '  <div>di Tempat</div>' : '')
      + '</div>'
      + '<div style="margin-bottom:24px;">' + (paragrafHtml || '<p>-</p>') + '</div>'
      + '<table style="width:100%;border-collapse:collapse;margin-top:24px;">'
      + '  <tr>'
      + '    <td style="width:50%;text-align:center;vertical-align:top;">'
      + '      <div>Ketua MGMP,</div>'
      + '      <div style="height:64px;"></div>'
      + '      <div style="font-weight:700;text-decoration:underline;">' + esc(ketuaNama) + '</div>'
      + (ketuaNip ? ('      <div style="font-size:10pt;">' + esc(ketuaNip) + '</div>') : '')
      + '    </td>'
      + '    <td style="width:50%;text-align:center;vertical-align:top;">'
      + '      <div>Sekretaris,</div>'
      + '      <div style="height:64px;"></div>'
      + '      <div style="font-weight:700;text-decoration:underline;">' + esc(sekNama) + '</div>'
      + (sekNip ? ('      <div style="font-size:10pt;">' + esc(sekNip) + '</div>') : '')
      + '    </td>'
      + '  </tr>'
      + '</table>'
      + (s.tembusan
        ? ('<div style="margin-top:22px;font-size:10pt;">'
          + '  <div style="font-weight:700;">Tembusan:</div>'
          + '  <div style="white-space:pre-wrap;margin-top:2px;">' + esc(s.tembusan) + '</div>'
          + '</div>')
        : '')
      + '</div>';
  }

  function buildNotulensiDocumentHtml(notulensi, cfg) {
    const n = normalizeNotulensi(notulensi);
    const kota = cfg.kota_ttd || 'Rayon 2';

    const tlTableHtml = n.tindak_lanjut.length > 0
      ? ('<div style="margin-top:14px;">'
        + '  <div style="font-weight:700;margin-bottom:6px;">D. Tindak Lanjut</div>'
        + '  <table style="width:100%;border-collapse:collapse;font-size:10.5pt;">'
        + '    <thead>'
        + '      <tr style="background:#f1f5f9;">'
        + '        <th style="border:1px solid #334155;padding:6px;text-align:center;width:36px;">No</th>'
        + '        <th style="border:1px solid #334155;padding:6px;text-align:left;">Uraian Tugas</th>'
        + '        <th style="border:1px solid #334155;padding:6px;text-align:left;width:130px;">PIC</th>'
        + '        <th style="border:1px solid #334155;padding:6px;text-align:left;width:110px;">Tenggat</th>'
        + '        <th style="border:1px solid #334155;padding:6px;text-align:center;width:75px;">Status</th>'
        + '      </tr>'
        + '    </thead>'
        + '    <tbody>'
        + n.tindak_lanjut.map(function (t, idx) {
            return '<tr>'
              + '<td style="border:1px solid #334155;padding:6px;text-align:center;">' + (idx + 1) + '</td>'
              + '<td style="border:1px solid #334155;padding:6px;">' + esc(t.tugas) + '</td>'
              + '<td style="border:1px solid #334155;padding:6px;">' + esc(t.pic || '-') + '</td>'
              + '<td style="border:1px solid #334155;padding:6px;">' + esc(t.tenggat ? formatDateId(t.tenggat) : '-') + '</td>'
              + '<td style="border:1px solid #334155;padding:6px;text-align:center;">' + esc(t.status) + '</td>'
              + '</tr>';
          }).join('')
        + '    </tbody>'
        + '  </table>'
        + '</div>')
      : '';

    return ''
      + '<div style="font-family:\'Times New Roman\',Times,serif;font-size:11.5pt;color:#0f172a;max-width:740px;margin:0 auto;padding:12px;">'
      + buildKopHtml(cfg)
      + '<div style="text-align:center;margin-bottom:14px;">'
      + '  <div style="font-size:13pt;font-weight:800;text-decoration:underline;">NOTULENSI RAPAT</div>'
      + '  <div style="font-size:11.5pt;font-weight:700;margin-top:3px;">' + esc(n.judul_rapat) + '</div>'
      + '</div>'
      + '<table style="width:100%;border-collapse:collapse;margin-bottom:14px;">'
      + '  <tr><td style="width:140px;padding:2px 0;">Hari / Tanggal</td><td style="width:14px;">:</td><td>' + esc(formatDateId(n.tanggal_rapat)) + '</td></tr>'
      + '  <tr><td style="padding:2px 0;">Waktu</td><td>:</td><td>' + esc(n.waktu_rapat || '-') + '</td></tr>'
      + '  <tr><td style="padding:2px 0;">Tempat</td><td>:</td><td>' + esc(n.tempat_rapat || '-') + '</td></tr>'
      + '  <tr><td style="padding:2px 0;">Pemimpin Rapat</td><td>:</td><td>' + esc(n.pemimpin_rapat || '-') + '</td></tr>'
      + '  <tr><td style="padding:2px 0;">Notulis</td><td>:</td><td>' + esc(n.notulis || '-') + '</td></tr>'
      + '  <tr><td style="padding:2px 0;">Peserta Hadir</td><td>:</td><td>' + esc(n.jumlah_hadir !== '' ? (n.jumlah_hadir + ' orang') : '-') + (n.peserta_ringkas ? (' (' + esc(n.peserta_ringkas) + ')') : '') + '</td></tr>'
      + '</table>'
      + (n.agenda
        ? ('<div style="margin-bottom:12px;"><div style="font-weight:700;margin-bottom:4px;">A. Agenda Rapat</div>'
          + '<div style="white-space:pre-wrap;line-height:1.55;">' + esc(n.agenda) + '</div></div>')
        : '')
      + '<div style="margin-bottom:12px;">'
      + '  <div style="font-weight:700;margin-bottom:4px;">B. Jalannya Pembahasan</div>'
      + '  <div style="white-space:pre-wrap;text-align:justify;line-height:1.6;">' + esc(n.pembahasan || '-') + '</div>'
      + '</div>'
      + '<div style="margin-bottom:12px;">'
      + '  <div style="font-weight:700;margin-bottom:4px;">C. Keputusan / Kesepakatan Rapat</div>'
      + '  <div style="white-space:pre-wrap;text-align:justify;line-height:1.6;">' + esc(n.keputusan || '-') + '</div>'
      + '</div>'
      + tlTableHtml
      + '<table style="width:100%;border-collapse:collapse;margin-top:28px;">'
      + '  <tr>'
      + '    <td style="width:50%;text-align:center;vertical-align:top;">'
      + '      <div>Mengetahui,<br>Pemimpin Rapat</div>'
      + '      <div style="height:64px;"></div>'
      + '      <div style="font-weight:700;text-decoration:underline;">' + esc(n.pemimpin_rapat || cfg.ketua_nama || '_________________________') + '</div>'
      + '    </td>'
      + '    <td style="width:50%;text-align:center;vertical-align:top;">'
      + '      <div>' + esc(kota) + ', ' + esc(formatDateId(n.tanggal_rapat)) + '<br>Notulis</div>'
      + '      <div style="height:64px;"></div>'
      + '      <div style="font-weight:700;text-decoration:underline;">' + esc(n.notulis || cfg.sekretaris_nama || '_________________________') + '</div>'
      + '    </td>'
      + '  </tr>'
      + '</table>'
      + '</div>';
  }

  function printViaPrintArea(docHtml, title) {
    const exp = getExportDoc();
    if (typeof exp.printHtml === 'function') {
      return exp.printHtml(docHtml, title);
    }
    if (typeof exp.exportPdf === 'function') {
      return exp.exportPdf(docHtml, title);
    }
    const area = document.getElementById('print-area');
    if (!area) {
      toast('Area cetak (#print-area) tidak ditemukan.', 'error');
      return;
    }
    const prevTitle = document.title;
    if (title) document.title = title;
    area.innerHTML = docHtml;
    setTimeout(function () {
      window.print();
      setTimeout(function () {
        document.title = prevTitle;
      }, 400);
    }, 120);
  }

  function downloadWordFallback(docHtml, filename) {
    const safeName = String(filename || 'dokumen-mgmp').replace(/[^a-zA-Z0-9._-]+/g, '-');
    const finalName = /\.(docx|doc)$/i.test(safeName) ? safeName : (safeName + '.doc');
    const wordHtml = ''
      + '<html xmlns:o="urn:schemas-microsoft-com:office:office" '
      + 'xmlns:w="urn:schemas-microsoft-com:office:word" '
      + 'xmlns="http://www.w3.org/TR/REC-html40">'
      + '<head><meta charset="utf-8"><title>' + esc(finalName) + '</title>'
      + '<style>@page{size:A4;margin:2cm;} body{font-family:"Times New Roman",serif;}</style>'
      + '</head><body>' + docHtml + '</body></html>';
    const blob = new Blob(['\ufeff', wordHtml], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function exportSuratPdf(surat) {
    const s = normalizeSurat(surat);
    const cfg = getPengaturan();
    const exp = getExportDoc();
    if (typeof exp.exportSuratPdf === 'function') {
      return exp.exportSuratPdf(s, cfg);
    }
    const html = buildSuratDocumentHtml(s, cfg);
    printViaPrintArea(html, 'Surat-' + (s.nomor_surat || s.perihal || 'MGMP'));
  }

  function exportSuratDocx(surat) {
    const s = normalizeSurat(surat);
    const cfg = getPengaturan();
    const exp = getExportDoc();
    const filename = 'Surat-' + (s.nomor_surat || s.tanggal_surat || 'MGMP') + '.docx';
    if (typeof exp.exportSuratDocx === 'function') {
      return exp.exportSuratDocx(s, cfg, filename);
    }
    const html = buildSuratDocumentHtml(s, cfg);
    if (typeof exp.exportDocx === 'function') {
      return exp.exportDocx(html, filename, { title: s.perihal, pengaturan: cfg });
    }
    if (typeof exp.downloadDocx === 'function') {
      return exp.downloadDocx(html, filename);
    }
    downloadWordFallback(html, filename);
    toast('Dokumen surat diunduh.', 'success');
  }

  function exportNotulensiPdf(notulensi) {
    const n = normalizeNotulensi(notulensi);
    const cfg = getPengaturan();
    const exp = getExportDoc();
    if (typeof exp.exportNotulensiPdf === 'function') {
      return exp.exportNotulensiPdf(n, cfg);
    }
    const html = buildNotulensiDocumentHtml(n, cfg);
    printViaPrintArea(html, 'Notulensi-' + (n.tanggal_rapat || 'MGMP'));
  }

  function exportNotulensiDocx(notulensi) {
    const n = normalizeNotulensi(notulensi);
    const cfg = getPengaturan();
    const exp = getExportDoc();
    const filename = 'Notulensi-' + (n.tanggal_rapat || 'MGMP') + '-' + (n.judul_rapat || 'Rapat').slice(0, 30) + '.docx';
    if (typeof exp.exportNotulensiDocx === 'function') {
      return exp.exportNotulensiDocx(n, cfg, filename);
    }
    const html = buildNotulensiDocumentHtml(n, cfg);
    if (typeof exp.exportDocx === 'function') {
      return exp.exportDocx(html, filename, { title: n.judul_rapat, pengaturan: cfg });
    }
    if (typeof exp.downloadDocx === 'function') {
      return exp.downloadDocx(html, filename);
    }
    downloadWordFallback(html, filename);
    toast('Dokumen notulensi diunduh.', 'success');
  }

  /* ============================================================================
   * 9. HELPER UI BERSAMA & PUBLIC API
   * ========================================================================== */

  function renderEmptyCard(title, subtitle) {
    return ''
      + '<div class="rounded-3xl bg-white border border-dashed border-slate-300 p-8 text-center">'
      + '  <p class="text-sm font-extrabold text-slate-800">' + esc(title) + '</p>'
      + '  <p class="text-xs text-slate-500 mt-1 max-w-md mx-auto">' + esc(subtitle) + '</p>'
      + '</div>';
  }

  function init(ctx) {
    localState.ctx = ctx || null;
  }

  global.SekretarisSurat = {
    init: init,
    renderSuratView: renderSuratView,
    renderNotulensiView: renderNotulensiView,
    openSuratModal: openSuratModal,
    openSuratDetail: openSuratDetail,
    openNotulensiModal: openNotulensiModal,
    openNotulensiDetail: openNotulensiDetail,
    openScannerModal: openInlineScannerOverlay,
    exportSuratPdf: exportSuratPdf,
    exportSuratDocx: exportSuratDocx,
    exportNotulensiPdf: exportNotulensiPdf,
    exportNotulensiDocx: exportNotulensiDocx,
    previewNextNomorSurat: previewNextNomorSurat
  };
})(window);