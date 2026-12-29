/* ==========================================================================
 * SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2
 * Modul Ekspor Spreadsheet (.xlsx/.csv), Gambar (.png), & Batch Galeri (.zip)
 * (window.AppExportMedia)
 * Multi-CDN: xlsx@0.18.5 & jszip@3.10.1 (jsdelivr -> unpkg) + Fallback Offline
 * Patuh iOS User-Gesture Rule & Anti-Tainted Canvas (Data URI Only)
 * ========================================================================== */

(function (global) {
  'use strict';

  var Core = global.AppCore;
  var Layout = global.AppLayout;

  /* ------------------------------------------------------------------------
   * 1. KONSTANTA CDN BER-VERSI TETAP & PENGATURAN BATCH
   * ------------------------------------------------------------------------ */
  var XLSX_CDN_URLS = [
    'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
    'https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js'
  ];

  var JSZIP_CDN_URLS = [
    'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
    'https://unpkg.com/jszip@3.10.1/dist/jszip.min.js'
  ];

  var MAX_PHOTOS_PER_BATCH = 5;

  /* ------------------------------------------------------------------------
   * 2. HELPER UMUM, FIELD RESOLVER & UNDUH BLOB AMAN iOS
   * ------------------------------------------------------------------------ */
  function loadXlsxLibrary() {
    return Core.loadExternalScriptWithFallback(XLSX_CDN_URLS, 'XLSX');
  }

  function loadJsZipLibrary() {
    return Core.loadExternalScriptWithFallback(JSZIP_CDN_URLS, 'JSZip');
  }

  function getField(obj, keys, fallback) {
    if (!obj || typeof obj !== 'object') return fallback !== undefined ? fallback : '';
    for (var i = 0; i < keys.length; i++) {
      var val = obj[keys[i]];
      if (val !== undefined && val !== null && String(val) !== '') {
        return val;
      }
    }
    return fallback !== undefined ? fallback : '';
  }

  function mergeAssetsMap(payload) {
    var p = payload || {};
    var merged = {};
    if (p.publicAssets && typeof p.publicAssets === 'object') {
      Object.assign(merged, p.publicAssets);
    }
    if (p.protectedAssets && typeof p.protectedAssets === 'object') {
      Object.assign(merged, p.protectedAssets);
    }
    if (p.assets && typeof p.assets === 'object') {
      Object.assign(merged, p.assets);
    }
    return merged;
  }

  function ensureExtension(fileName, ext) {
    var safe = Core.sanitizeFileName(fileName || 'berkas_sigma_r2');
    var cleanExt = String(ext || '').replace(/^\./, '');
    if (!cleanExt) return safe;
    if (!new RegExp('\\.' + cleanExt + '$', 'i').test(safe)) {
      return safe + '.' + cleanExt;
    }
    return safe;
  }

  function downloadBlobSafe(blob, fileName, opts) {
    var options = opts || {};
    var safeName = ensureExtension(fileName, options.extension);
    var blobUrl = URL.createObjectURL(blob);

    // iOS User-Gesture Rule: pasca-await, tampilkan tombol tautan ketuk eksplisit
    if (Core.isIosDevice() && Layout && typeof Layout.openModal === 'function') {
      Layout.openModal({
        title: options.modalTitle || 'Berkas Siap Diunduh',
        subtitle: safeName,
        bodyHtml:
          '<div style="display:flex;flex-direction:column;gap:0.75rem;font-size:0.86rem;color:var(--text-secondary);">' +
            (options.notice
              ? '<div class="system-banner system-banner-amber"><div>' + Core.escapeHtml(options.notice) + '</div></div>'
              : '') +
            '<p style="margin:0;">Berkas selesai diproses. Ketuk tombol di bawah untuk mengunduh ke perangkat iPhone/iPad Anda.</p>' +
            '<a href="' + blobUrl + '" download="' + Core.escapeHtml(safeName) + '" class="btn-primary" style="width:100%;padding:0.75rem 1rem;text-align:center;">' +
              Layout.getIcon('download', 18) +
              '<span>Unduh ' + Core.escapeHtml(safeName) + '</span>' +
            '</a>' +
          '</div>',
        footerHtml: '<button type="button" class="btn-secondary" data-modal-close="media-ios-dl-close">Tutup</button>',
        onClose: function () {
          setTimeout(function () {
            try { URL.revokeObjectURL(blobUrl); } catch (_) {}
          }, 5000);
        }
      });
      return;
    }

    var a = document.createElement('a');
    a.href = blobUrl;
    a.download = safeName;
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    setTimeout(function () {
      try { URL.revokeObjectURL(blobUrl); } catch (_) {}
    }, 15000);
  }

  function canvasToPngResult(canvas) {
    return new Promise(function (resolve, reject) {
      var dataUrl = '';
      try {
        dataUrl = canvas.toDataURL('image/png');
      } catch (e) {
        reject(new Error('Gagal merender gambar PNG dari canvas.'));
        return;
      }

      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(function (blob) {
          if (blob) {
            resolve({ blob: blob, dataUrl: dataUrl });
            return;
          }
          try {
            var parts = dataUrl.split(',');
            var bin = atob(parts[1] || '');
            var arr = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
            resolve({ blob: new Blob([arr], { type: 'image/png' }), dataUrl: dataUrl });
          } catch (err) {
            reject(err);
          }
        }, 'image/png');
      } else {
        try {
          var parts = dataUrl.split(',');
          var bin = atob(parts[1] || '');
          var arr = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          resolve({ blob: new Blob([arr], { type: 'image/png' }), dataUrl: dataUrl });
        } catch (err) {
          reject(err);
        }
      }
    });
  }

  function loadImageSafe(src) {
    if (!src || typeof src !== 'string') return Promise.resolve(null);
    // Hanya terima Data URI / Blob URI agar anti-tainted canvas
    if (src.indexOf('data:') !== 0 && src.indexOf('blob:') !== 0) {
      return Promise.resolve(null);
    }
    return Core.loadImageElement(src).catch(function () { return null; });
  }

  /* ------------------------------------------------------------------------
   * 3. EKSPOR SPREADSHEET (.XLSX + SANITASI cell.t='s' + FALLBACK .CSV)
   * ------------------------------------------------------------------------ */
  function escapeCsvCell(val) {
    var safe = Core.sanitizeSpreadsheetExportCell(val);
    var s = String(safe === null || safe === undefined ? '' : safe);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function exportCsvFallback(aoa, fileNameBase, modalTitle) {
    var lines = aoa.map(function (row) {
      return (Array.isArray(row) ? row : []).map(escapeCsvCell).join(',');
    });
    var csvText = '\ufeff' + lines.join('\r\n');
    var blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    Core.showToast('Pustaka Excel (.xlsx) tidak tersedia. Mengunduh dalam format .csv aman.', 'warning', 4200);
    downloadBlobSafe(blob, fileNameBase + '.csv', {
      extension: 'csv',
      modalTitle: modalTitle || 'Unduh Spreadsheet (.csv)',
      notice: 'Mode Fallback Offline: berkas .csv dapat dibuka langsung di Microsoft Excel, Google Sheets, atau WPS Office.'
    });
    return { ok: true, format: 'csv' };
  }

  /**
   * Ekspor tabel generik ke .xlsx (dengan cell.t = 's' untuk seluruh sel teks
   * & sanitizeSpreadsheetExportCell) atau fallback otomatis ke .csv.
   */
  function exportRowsToXlsxOrCsv(opts) {
    var options = opts || {};
    var headers = Array.isArray(options.headers) ? options.headers : [];
    var dataRows = Array.isArray(options.rows) ? options.rows : [];
    var numericColSet = {};
    if (Array.isArray(options.numericColumns)) {
      for (var n = 0; n < options.numericColumns.length; n++) {
        numericColSet[options.numericColumns[n]] = true;
      }
    }

    var sheetName = String(options.sheetName || 'Data_SIGMA_R2')
      .replace(/[\\/?*[\]:]/g, '_')
      .slice(0, 31) || 'Data';
    var fileBase = Core.sanitizeFileName(options.fileName || ('SIGMA_R2_' + Core.getWibNowParts().dateStr));

    var aoa = [];
    if (options.title) {
      aoa.push([Core.sanitizeSpreadsheetExportCell(options.title)]);
    }
    if (options.subtitle) {
      aoa.push([Core.sanitizeSpreadsheetExportCell(options.subtitle)]);
    }
    if (options.title || options.subtitle) {
      aoa.push(['Waktu Ekspor (WIB): ' + Core.formatTanggalWIB(Core.getWibNowParts().dateTimeStr, { withDay: true, withTime: true })]);
      aoa.push([]);
    }

    var headerRowIdx = aoa.length;
    aoa.push(headers.map(function (h) { return Core.sanitizeSpreadsheetExportCell(h); }));

    for (var r = 0; r < dataRows.length; r++) {
      var row = Array.isArray(dataRows[r]) ? dataRows[r] : [];
      var cleanedRow = [];
      for (var c = 0; c < headers.length; c++) {
        var rawVal = row[c];
        if (numericColSet[c] && rawVal !== '' && rawVal !== null && rawVal !== undefined && Number.isFinite(Number(rawVal))) {
          cleanedRow.push(Number(rawVal));
        } else {
          cleanedRow.push(Core.sanitizeSpreadsheetExportCell(rawVal === null || rawVal === undefined ? '' : String(rawVal)));
        }
      }
      aoa.push(cleanedRow);
    }

    if (Array.isArray(options.summaryRows) && options.summaryRows.length > 0) {
      aoa.push([]);
      for (var s = 0; s < options.summaryRows.length; s++) {
        var sRow = Array.isArray(options.summaryRows[s]) ? options.summaryRows[s] : [];
        aoa.push(sRow.map(function (cellVal, idx) {
          if (numericColSet[idx] && cellVal !== '' && cellVal !== null && cellVal !== undefined && Number.isFinite(Number(cellVal))) {
            return Number(cellVal);
          }
          return Core.sanitizeSpreadsheetExportCell(cellVal === null || cellVal === undefined ? '' : String(cellVal));
        }));
      }
    }

    return loadXlsxLibrary()
      .then(function (XLSX) {
        var ws = XLSX.utils.aoa_to_sheet(aoa);
        var range = XLSX.utils.decode_range(ws['!ref'] || 'A1');

        // Paksa sel non-numerik bertipe string eksplisit (cell.t = 's') & bebas formula
        for (var R = range.s.r; R <= range.e.r; R++) {
          for (var C = range.s.c; C <= range.e.c; C++) {
            var addr = XLSX.utils.encode_cell({ r: R, c: C });
            var cell = ws[addr];
            if (!cell) continue;
            var isNumericDataRow = R > headerRowIdx && !!numericColSet[C] && typeof cell.v === 'number' && Number.isFinite(cell.v);
            if (isNumericDataRow) {
              cell.t = 'n';
            } else {
              cell.v = Core.sanitizeSpreadsheetExportCell(cell.v === null || cell.v === undefined ? '' : String(cell.v));
              cell.t = 's';
              delete cell.f;
            }
          }
        }

        // Atur lebar kolom otomatis agar rapi dibaca
        var colWidths = [];
        for (var ci = 0; ci < Math.max(1, headers.length); ci++) {
          var maxLen = String(headers[ci] || '').length;
          for (var ri = headerRowIdx + 1; ri < aoa.length; ri++) {
            var valStr = String((aoa[ri] && aoa[ri][ci] !== undefined) ? aoa[ri][ci] : '');
            if (valStr.length > maxLen) maxLen = valStr.length;
          }
          colWidths.push({ wch: Core.clamp(maxLen + 3, 10, 44) });
        }
        ws['!cols'] = colWidths;

        var wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
        var outBytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        var blob = new Blob([outBytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });

        downloadBlobSafe(blob, fileBase + '.xlsx', {
          extension: 'xlsx',
          modalTitle: options.modalTitle || 'Unduh Excel (.xlsx)'
        });
        Core.showToast('Berkas Excel (.xlsx) berhasil dibuat.', 'success');
        return { ok: true, format: 'xlsx' };
      })
      .catch(function () {
        return exportCsvFallback(aoa, fileBase, options.modalTitle);
      });
  }

  function exportRekapKeuanganXlsx(payload) {
    var p = payload || {};
    var rows = Array.isArray(p.rows) ? p.rows : [];
    var kegMap = p.kegiatanMap || {};
    var title = String(p.title || 'Rekap Keuangan SIGMA R-2');
    var subtitle = String(p.subtitle || p.filterLabel || 'Seluruh Periode Aktif');

    var totalMasuk = 0;
    var totalKeluar = 0;
    var totalIuranMasuk = 0;

    var mappedRows = rows.map(function (tx, idx) {
      var waktu = String(getField(tx, ['Waktu_WIB', 'waktuWIB'], '-'));
      var jenis = String(getField(tx, ['Jenis', 'jenis'], '')).toUpperCase();
      var status = String(getField(tx, ['Status', 'status'], 'AKTIF')).toUpperCase();
      var nominal = Core.parseSheetNumber(getField(tx, ['Nominal', 'nominal'], 0), 0);
      var isIuran = Core.toBool(getField(tx, ['Is_Iuran_Kas', 'isIuranKas'], false));
      var idKeg = String(getField(tx, ['ID_Kegiatan', 'idKegiatan'], ''));
      var kegNama = (idKeg && kegMap[idKeg]) ? kegMap[idKeg] : '-';

      if (status === 'AKTIF') {
        if (jenis === 'MASUK') {
          totalMasuk += nominal;
          if (isIuran) totalIuranMasuk += nominal;
        } else if (jenis === 'KELUAR') {
          totalKeluar += nominal;
        }
      }

      return [
        idx + 1,
        String(getField(tx, ['ID_Transaksi', 'idTransaksi'], '-')),
        waktu,
        String(getField(tx, ['Kategori', 'kategori'], '-')),
        kegNama,
        String(getField(tx, ['Keterangan', 'keterangan'], '-')),
        jenis,
        isIuran ? 'Ya' : 'Tidak',
        String(getField(tx, ['Metode', 'metode'], '-')),
        status,
        jenis === 'MASUK' ? nominal : 0,
        jenis === 'KELUAR' ? nominal : 0
      ];
    });

    var sum = p.summary || {};
    var dispMasuk = sum.totalMasuk !== undefined ? Core.parseSheetNumber(sum.totalMasuk, totalMasuk) : totalMasuk;
    var dispKeluar = sum.totalKeluar !== undefined ? Core.parseSheetNumber(sum.totalKeluar, totalKeluar) : totalKeluar;
    var dispSaldo = sum.saldoGlobal !== undefined ? Core.parseSheetNumber(sum.saldoGlobal, dispMasuk - dispKeluar) : (dispMasuk - dispKeluar);
    var dispIuran = sum.totalIuranMasuk !== undefined ? Core.parseSheetNumber(sum.totalIuranMasuk, totalIuranMasuk) : totalIuranMasuk;

    return exportRowsToXlsxOrCsv({
      title: title,
      subtitle: subtitle,
      sheetName: 'Rekap_Keuangan',
      fileName: p.fileName || ('Rekap_Keuangan_SIGMA_R2_' + Core.getWibNowParts().dateStr),
      modalTitle: 'Unduh Rekap Keuangan (.xlsx)',
      headers: [
        'No', 'ID Transaksi', 'Waktu WIB', 'Kategori', 'Kegiatan',
        'Keterangan', 'Jenis', 'Iuran Kas', 'Metode', 'Status',
        'Masuk (Rp)', 'Keluar (Rp)'
      ],
      rows: mappedRows,
      numericColumns: [0, 10, 11],
      summaryRows: [
        ['', '', '', '', '', '', '', '', '', 'TOTAL AKTIF', dispMasuk, dispKeluar],
        ['', '', '', '', '', '', '', '', '', 'TOTAL IURAN KAS', dispIuran, ''],
        ['', '', '', '', '', '', '', '', '', 'SALDO AKHIR', dispSaldo, '']
      ]
    });
  }

  function exportRekapKehadiranXlsx(payload) {
    var p = payload || {};
    var rows = Array.isArray(p.rows) ? p.rows : [];
    var mode = p.mode === 'keseluruhan' ? 'keseluruhan' : 'kegiatan';
    var includeKas = !!p.includeStatusKas;
    var title = String(p.title || 'Rekap Kehadiran SIGMA R-2');
    var subtitle = String(p.subtitle || p.filterLabel || 'Rekapitulasi Kehadiran');

    var headers;
    var mappedRows;
    var numericColumns;

    if (mode === 'kegiatan') {
      headers = ['No', 'Nama Guru', 'Jabatan', 'Status Kehadiran', 'Waktu Datang', 'Waktu Pulang', 'Keterangan'];
      if (includeKas) headers.push('Status Kas');
      numericColumns = [0];
      mappedRows = rows.map(function (r, idx) {
        var row = [
          idx + 1,
          String(getField(r, ['namaGelar', 'Nama_Gelar', 'nama'], '-')),
          String(getField(r, ['jabatan', 'Jabatan'], 'Anggota')),
          String(getField(r, ['statusKehadiran', 'status', 'Tipe_Presensi'], '-')),
          String(getField(r, ['waktuDatang', 'datang'], '-')),
          String(getField(r, ['waktuPulang', 'pulang'], '-')),
          String(getField(r, ['keterangan', 'Keterangan'], '-'))
        ];
        if (includeKas) {
          row.push(String(getField(r, ['statusKas', 'statusKasLabel'], '-')));
        }
        return row;
      });
    } else {
      headers = ['No', 'Nama Guru', 'Jabatan', 'Hadir', 'Sakit', 'Izin', 'Total Menit'];
      if (includeKas) headers.push('Status Kas');
      numericColumns = [0, 3, 4, 5, 6];
      mappedRows = rows.map(function (r, idx) {
        var row = [
          idx + 1,
          String(getField(r, ['namaGelar', 'Nama_Gelar', 'nama'], '-')),
          String(getField(r, ['jabatan', 'Jabatan'], 'Anggota')),
          Core.parseSheetNumber(getField(r, ['hadir', 'jumlahHadir'], 0), 0),
          Core.parseSheetNumber(getField(r, ['sakit', 'jumlahSakit'], 0), 0),
          Core.parseSheetNumber(getField(r, ['izin', 'jumlahIzin'], 0), 0),
          Math.max(0, Core.parseSheetNumber(getField(r, ['durasiMenit', 'totalMenit'], 0), 0))
        ];
        if (includeKas) {
          row.push(String(getField(r, ['statusKas', 'statusKasLabel'], '-')));
        }
        return row;
      });
    }

    return exportRowsToXlsxOrCsv({
      title: title,
      subtitle: subtitle,
      sheetName: 'Rekap_Kehadiran',
      fileName: p.fileName || ('Rekap_Kehadiran_SIGMA_R2_' + Core.getWibNowParts().dateStr),
      modalTitle: 'Unduh Rekap Kehadiran (.xlsx)',
      headers: headers,
      rows: mappedRows,
      numericColumns: numericColumns
    });
  }

  /* ------------------------------------------------------------------------
   * 4. HELPER CANVAS: ROUNDED RECT, WORD WRAP & PREVIEW MODAL (iOS-SAFE)
   * ------------------------------------------------------------------------ */
  function fillRoundRect(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function wrapCanvasLines(ctx, text, maxWidth, maxLines) {
    var words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return ['-'];
    var lines = [];
    var current = words[0];

    for (var i = 1; i < words.length; i++) {
      var candidate = current + ' ' + words[i];
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
        if (maxLines && lines.length >= maxLines - 1) {
          var rest = [current].concat(words.slice(i + 1)).join(' ');
          while (rest.length > 3 && ctx.measureText(rest + '…').width > maxWidth) {
            rest = rest.slice(0, -1);
          }
          lines.push(rest + (ctx.measureText(rest).width > maxWidth ? '' : ''));
          return lines;
        }
      }
    }
    lines.push(current);
    return lines;
  }

  function drawDashedLine(ctx, x1, y, x2, color) {
    ctx.save();
    ctx.strokeStyle = color || '#D6C79C';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
    ctx.restore();
  }

  function canNativeShareFile(file) {
    try {
      if (!global.navigator || typeof global.navigator.share !== 'function') return false;
      if (typeof global.navigator.canShare === 'function') {
        return !!global.navigator.canShare({ files: [file] });
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  /**
   * Modal pratinjau PNG dengan tombol ketuk langsung untuk Unduh & Web Share API
   * (100% patuh iOS User-Gesture Rule: tidak pernah auto-share/auto-open pasca-await).
   */
  function openImagePreviewModal(result, opts) {
    var options = opts || {};
    var safeName = ensureExtension(result.fileName, 'png');
    var blobUrl = URL.createObjectURL(result.blob);
    var shareFile = null;
    try {
      shareFile = new File([result.blob], safeName, { type: 'image/png' });
    } catch (_) {
      shareFile = null;
    }
    var supportsShare = shareFile && canNativeShareFile(shareFile);

    var footerButtons =
      '<button type="button" class="btn-secondary" data-modal-close="img-prev-close">Tutup</button>' +
      (supportsShare
        ? '<button type="button" id="media-share-png-btn" class="btn-secondary">' + Layout.getIcon('whatsapp', 16) + '<span>Bagikan</span></button>'
        : '') +
      '<a id="media-download-png-link" href="' + blobUrl + '" download="' + Core.escapeHtml(safeName) + '" class="btn-primary">' +
        Layout.getIcon('download', 16) +
        '<span>Unduh .PNG</span>' +
      '</a>';

    Layout.openModal({
      title: options.title || 'Pratinjau Gambar (.png)',
      subtitle: safeName,
      size: options.size || 'md',
      bodyHtml:
        '<div style="display:flex;flex-direction:column;align-items:center;gap:0.75rem;">' +
          '<div style="width:100%;background:#F1F5F9;border-radius:1rem;padding:0.75rem;display:flex;justify-content:center;border:1px solid var(--border-soft);">' +
            '<img src="' + result.dataUrl + '" alt="' + Core.escapeHtml(options.title || 'Pratinjau PNG') + '" style="max-width:100%;max-height:60dvh;object-fit:contain;border-radius:0.75rem;box-shadow:0 8px 24px rgba(15,23,42,0.12);">' +
          '</div>' +
          '<p style="margin:0;font-size:0.78rem;color:var(--text-muted);text-align:center;">Ketuk <strong>Unduh .PNG</strong>' + (supportsShare ? ' atau <strong>Bagikan</strong> langsung ke WhatsApp/Galeri.' : ' untuk menyimpan gambar ke perangkat Anda.') + '</p>' +
        '</div>',
      footerHtml: footerButtons,
      onMount: function (el) {
        var shareBtn = el.querySelector('#media-share-png-btn');
        if (shareBtn && shareFile) {
          shareBtn.addEventListener('click', function () {
            global.navigator.share({
              title: options.shareTitle || options.title || 'SIGMA R-2',
              text: options.shareText || 'Dokumen gambar dari SIGMA R-2.',
              files: [shareFile]
            }).catch(function (err) {
              if (err && err.name !== 'AbortError') {
                Core.showToast('Gagal membagikan langsung. Silakan gunakan tombol Unduh .PNG.', 'warning');
              }
            });
          });
        }
      },
      onClose: function () {
        setTimeout(function () {
          try { URL.revokeObjectURL(blobUrl); } catch (_) {}
        }, 4000);
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 5. GENERATOR STRUK PEMBAYARAN KAS .PNG (PUTIH KEKUNINGAN + STEMPEL VOID)
   * ------------------------------------------------------------------------ */
  function generateStrukKasPng(payload) {
    var p = payload || {};
    var tx = p.transaksi || p.tx || {};
    var guru = p.guru || {};
    var settings = p.settings || {};
    var assets = mergeAssetsMap(p);

    var idTx = String(getField(tx, ['ID_Transaksi', 'idTransaksi'], '-'));
    var waktuRaw = String(getField(tx, ['Waktu_WIB', 'waktuWIB'], Core.getWibNowParts().dateTimeStr));
    var waktuLabel = Core.formatTanggalWIB(waktuRaw, { withDay: true, withTime: true });
    var namaGuru = String(getField(guru, ['Nama_Gelar', 'namaGelar'], '') || getField(tx, ['Nama_Gelar', 'namaGuru', 'Keterangan'], 'Anggota SIGMA R-2'));
    var asalSekolah = String(getField(guru, ['Asal_Sekolah', 'asalSekolah'], ''));
    var kategori = String(getField(tx, ['Kategori', 'kategori'], 'Iuran Kas Bulanan'));
    var metode = String(getField(tx, ['Metode', 'metode'], 'Tunai'));
    var keterangan = String(getField(tx, ['Keterangan', 'keterangan'], ''));
    var nominal = Core.parseSheetNumber(getField(tx, ['Nominal', 'nominal'], 0), 0);
    var status = String(getField(tx, ['Status', 'status'], 'AKTIF')).toUpperCase();
    var alasanVoid = String(getField(tx, ['Alasan_Void', 'alasanVoid'], ''));
    var isVoid = status === 'VOID';

    var rincianRaw = Core.safeJsonParse(getField(tx, ['Rincian_Bulan_JSON', 'rincianBulan'], '[]'), []);
    var rincian = Array.isArray(rincianRaw) ? rincianRaw : [];

    var bendaharaNama = String(settings.bendaharaNama || 'Bendahara SIGMA R-2');
    var bendaharaNip = String(settings.bendaharaNip || '');
    var showTtdBendahara = settings.showTtdBendahara !== undefined ? Core.toBool(settings.showTtdBendahara) : true;

    var logoSrc = Core.getAssetOrDefault(assets, 'logoSigma');
    var ttdSrc = (showTtdBendahara && assets.ttdBendahara) ? assets.ttdBendahara : '';

    return Promise.all([
      loadImageSafe(logoSrc),
      ttdSrc ? loadImageSafe(ttdSrc) : Promise.resolve(null)
    ]).then(function (imgs) {
      var logoImg = imgs[0];
      var ttdImg = imgs[1];

      var W = 760;
      var padX = 48;
      var contentW = W - padX * 2;
      var visibleMonths = rincian.slice(0, 24);
      var hasOverflowMonths = rincian.length > 24;
      var monthsBlockH = visibleMonths.length > 0
        ? (46 + visibleMonths.length * 34 + (hasOverflowMonths ? 34 : 0))
        : 60;
      var voidNoteH = (isVoid && alasanVoid) ? 68 : 0;
      var H = 820 + monthsBlockH + voidNoteH;

      var canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      var ctx = canvas.getContext('2d');

      // 1. Latar khusus Struk Kas: PUTIH KEKUNINGAN (Warm Ivory Receipt Paper)
      ctx.fillStyle = '#FFFDF0';
      ctx.fillRect(0, 0, W, H);

      // Bingkai lembut kertas struk
      ctx.strokeStyle = '#E8DAB2';
      ctx.lineWidth = 4;
      fillRoundRect(ctx, 18, 18, W - 36, H - 36, 26);
      ctx.stroke();

      // Header pita atas bernuansa hangat-biru elegan
      ctx.save();
      fillRoundRect(ctx, 32, 32, W - 64, 126, 20);
      var grad = ctx.createLinearGradient(32, 32, W - 32, 158);
      grad.addColorStop(0, '#1E3A8A');
      grad.addColorStop(1, '#1D4ED8');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();

      if (logoImg) {
        ctx.save();
        fillRoundRect(ctx, 54, 55, 80, 80, 16);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.drawImage(logoImg, 60, 61, 68, 68);
        ctx.restore();
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 30px Arial, sans-serif';
      ctx.fillText('SIGMA R-2', 152, 86);
      ctx.fillStyle = '#DBEAFE';
      ctx.font = '600 17px Arial, sans-serif';
      ctx.fillText('Sistem Integrasi Guru Matematika Rayon 2', 152, 112);
      ctx.fillStyle = '#FEF3C7';
      ctx.font = '700 16px Arial, sans-serif';
      ctx.fillText('BUKTI PEMBAYARAN IURAN KAS RESMI', 152, 138);

      var y = 198;

      // Badge Status
      ctx.save();
      fillRoundRect(ctx, padX, y - 24, 210, 34, 17);
      ctx.fillStyle = isVoid ? '#FFE4E6' : '#D1FAE5';
      ctx.fill();
      ctx.fillStyle = isVoid ? '#9F1239' : '#065F46';
      ctx.font = '800 15px Arial, sans-serif';
      ctx.fillText(isVoid ? 'STATUS: DIBATALKAN' : 'STATUS: LUNAS / SAH', padX + 18, y - 2);
      ctx.restore();

      ctx.fillStyle = '#475569';
      ctx.font = '700 16px Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('No: ' + idTx, W - padX, y - 2);
      ctx.textAlign = 'left';

      y += 28;
      drawDashedLine(ctx, padX, y, W - padX, '#D8C798');
      y += 36;

      // Metadata Pembayar
      function drawMetaPair(label, value, isBold) {
        ctx.fillStyle = '#64748B';
        ctx.font = '600 17px Arial, sans-serif';
        ctx.fillText(label, padX, y);
        ctx.fillStyle = '#0F172A';
        ctx.font = (isBold ? '800 ' : '600 ') + '18px Arial, sans-serif';
        var lines = wrapCanvasLines(ctx, value || '-', contentW - 190, 2);
        for (var li = 0; li < lines.length; li++) {
          ctx.fillText(':  ' + (li === 0 ? lines[li] : '   ' + lines[li]), padX + 175, y + li * 24);
        }
        y += Math.max(32, lines.length * 24 + 10);
      }

      drawMetaPair('Tanggal / Waktu', waktuLabel, false);
      drawMetaPair('Nama Guru', namaGuru, true);
      if (asalSekolah) drawMetaPair('Asal Sekolah', asalSekolah, false);
      drawMetaPair('Kategori', kategori, false);
      drawMetaPair('Metode Bayar', metode, false);
      if (keterangan && keterangan !== namaGuru) {
        drawMetaPair('Keterangan', keterangan, false);
      }

      y += 6;
      drawDashedLine(ctx, padX, y, W - padX, '#D8C798');
      y += 34;

      // Rincian Bulan Kas
      ctx.fillStyle = '#1E3A8A';
      ctx.font = '800 18px Arial, sans-serif';
      ctx.fillText('RINCIAN PERIODE IURAN KAS', padX, y);
      y += 26;

      if (visibleMonths.length > 0) {
        for (var m = 0; m < visibleMonths.length; m++) {
          var item = visibleMonths[m];
          var periode = typeof item === 'string' ? item : (item && item.periode ? item.periode : '');
          var itemNom = typeof item === 'object' && item && item.nominal !== undefined
            ? Core.parseSheetNumber(item.nominal, 0)
            : Math.round(nominal / Math.max(1, rincian.length));
          var perLabel = Core.formatYearMonthLabel(periode, false);

          if (m % 2 === 0) {
            ctx.fillStyle = '#FAF3D7';
            ctx.fillRect(padX, y - 20, contentW, 30);
          }
          ctx.fillStyle = '#1E293B';
          ctx.font = '600 17px Arial, sans-serif';
          ctx.fillText((m + 1) + '. ' + perLabel, padX + 12, y);

          ctx.textAlign = 'right';
          ctx.font = '700 17px Arial, sans-serif';
          ctx.fillText(Core.formatRupiah(itemNom), W - padX - 12, y);
          ctx.textAlign = 'left';
          y += 34;
        }
        if (hasOverflowMonths) {
          ctx.fillStyle = '#64748B';
          ctx.font = 'italic 15px Arial, sans-serif';
          ctx.fillText('... dan ' + (rincian.length - visibleMonths.length) + ' periode bulan lainnya', padX + 12, y);
          y += 32;
        }
      } else {
        ctx.fillStyle = '#475569';
        ctx.font = '600 17px Arial, sans-serif';
        ctx.fillText('Pembayaran sesuai keterangan di atas', padX + 12, y + 6);
        y += 44;
      }

      y += 6;

      // Kotak Total Pembayaran
      ctx.save();
      fillRoundRect(ctx, padX, y, contentW, 74, 16);
      ctx.fillStyle = isVoid ? '#FFF1F2' : '#FEF3C7';
      ctx.fill();
      ctx.strokeStyle = isVoid ? '#FDA4AF' : '#EAB308';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.font = '800 18px Arial, sans-serif';
      ctx.fillText('TOTAL PEMBAYARAN', padX + 20, y + 44);

      ctx.fillStyle = isVoid ? '#9F1239' : '#1E3A8A';
      ctx.font = '800 30px Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(Core.formatRupiah(nominal), W - padX - 20, y + 47);
      ctx.textAlign = 'left';
      ctx.restore();
      y += 96;

      if (isVoid && alasanVoid) {
        ctx.save();
        fillRoundRect(ctx, padX, y, contentW, 56, 12);
        ctx.fillStyle = '#FFE4E6';
        ctx.fill();
        ctx.fillStyle = '#9F1239';
        ctx.font = '700 15px Arial, sans-serif';
        var vLines = wrapCanvasLines(ctx, 'Alasan Pembatalan: ' + alasanVoid, contentW - 28, 2);
        ctx.fillText(vLines[0] || '', padX + 14, y + 24);
        if (vLines[1]) ctx.fillText(vLines[1], padX + 14, y + 44);
        ctx.restore();
        y += 72;
      }

      // Blok Tanda Tangan Bendahara (Kanan)
      var ttdCenterX = W - padX - 155;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#334155';
      ctx.font = '600 16px Arial, sans-serif';
      ctx.fillText('Pandeglang, ' + Core.formatTanggalWIB(waktuRaw.slice(0, 10)), ttdCenterX, y + 20);
      ctx.fillText('Bendahara SIGMA R-2', ttdCenterX, y + 44);

      if (ttdImg) {
        var tw = ttdImg.naturalWidth || ttdImg.width || 220;
        var th = ttdImg.naturalHeight || ttdImg.height || 90;
        var sc = Math.min(180 / tw, 76 / th);
        var dw = Math.round(tw * sc);
        var dh = Math.round(th * sc);
        ctx.drawImage(ttdImg, Math.round(ttdCenterX - dw / 2), y + 54 + Math.round((76 - dh) / 2), dw, dh);
      }

      ctx.fillStyle = '#0F172A';
      ctx.font = '800 17px Arial, sans-serif';
      ctx.fillText(bendaharaNama, ttdCenterX, y + 150);
      if (bendaharaNip) {
        ctx.fillStyle = '#475569';
        ctx.font = '600 14px Arial, sans-serif';
        ctx.fillText('NIP. ' + bendaharaNip, ttdCenterX, y + 172);
      }
      ctx.textAlign = 'left';

      // Catatan Kiri Bawah
      ctx.fillStyle = '#64748B';
      ctx.font = 'italic 14px Arial, sans-serif';
      ctx.fillText('Simpan struk ini sebagai bukti', padX, y + 96);
      ctx.fillText('pembayaran iuran kas resmi.', padX, y + 116);

      // Footer Timestamp WIB
      var footerY = H - 48;
      drawDashedLine(ctx, padX, footerY - 26, W - padX, '#D8C798');
      ctx.fillStyle = '#64748B';
      ctx.font = '600 13px Arial, sans-serif';
      ctx.fillText(
        'Dicetak via SIGMA R-2 • ' + Core.formatTanggalWIB(Core.getWibNowParts().dateTimeStr, { withDay: true, withTime: true }),
        padX,
        footerY
      );

      // Stempel Merah Besar jika status === VOID
      if (isVoid) {
        ctx.save();
        ctx.translate(W / 2, H * 0.48);
        ctx.rotate(-0.28);
        ctx.strokeStyle = 'rgba(190, 18, 60, 0.82)';
        ctx.lineWidth = 10;
        fillRoundRect(ctx, -250, -56, 500, 112, 18);
        ctx.fillStyle = 'rgba(255, 228, 230, 0.72)';
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(159, 18, 57, 0.92)';
        ctx.font = '900 44px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('DIBATALKAN / VOID', 0, 15);
        ctx.restore();
      }

      var fileName = Core.sanitizeFileName('Struk_Kas_' + namaGuru + '_' + idTx) + '.png';
      return canvasToPngResult(canvas).then(function (res) {
        return {
          blob: res.blob,
          dataUrl: res.dataUrl,
          fileName: fileName
        };
      }).finally(function () {
        canvas.width = 1;
        canvas.height = 1;
      });
    });
  }

  function openStrukKasModal(payload) {
    return generateStrukKasPng(payload)
      .then(function (res) {
        openImagePreviewModal(res, {
          title: 'Struk Pembayaran Kas (.png)',
          shareTitle: 'Struk Pembayaran Kas SIGMA R-2',
          shareText: 'Bukti pembayaran iuran kas SIGMA R-2.'
        });
        return res;
      })
      .catch(function (err) {
        Core.showToast((err && err.message) || 'Gagal membuat gambar Struk Kas.', 'error');
        return null;
      });
  }

  /* ------------------------------------------------------------------------
   * 6. GENERATOR RINGKASAN KEUANGAN .PNG (Rekap Keuangan SIGMA R-2)
   * ------------------------------------------------------------------------ */
  function generateRingkasanKeuanganPng(payload) {
    var p = payload || {};
    var sum = p.summary || {};
    var settings = p.settings || {};
    var assets = mergeAssetsMap(p);

    var title = String(p.title || 'Rekap Keuangan SIGMA R-2');
    var subtitle = String(p.subtitle || p.filterLabel || 'Ringkasan Kondisi Kas Aktif');
    var saldoGlobal = Core.parseSheetNumber(sum.saldoGlobal, 0);
    var totalMasuk = Core.parseSheetNumber(sum.totalMasuk, 0);
    var totalKeluar = Core.parseSheetNumber(sum.totalKeluar, 0);
    var totalIuranMasuk = Core.parseSheetNumber(sum.totalIuranMasuk, 0);
    var persenLunas = Core.clamp(Math.round(Core.parseSheetNumber(sum.persenLunas, 0)), 0, 100);
    var jumlahLunas = Core.parseSheetNumber(sum.jumlahLunas, 0);
    var jumlahBelumLunas = Core.parseSheetNumber(sum.jumlahBelumLunas, 0);
    var jumlahBelumWajib = Core.parseSheetNumber(sum.jumlahBelumWajib, 0);
    var jumlahTxAktif = Core.parseSheetNumber(sum.jumlahTransaksiAktif, Array.isArray(p.rows) ? p.rows.length : 0);

    var logoSrc = Core.getAssetOrDefault(assets, 'logoSigma');
    var bendaharaNama = String(settings.bendaharaNama || 'Bendahara SIGMA R-2');

    return loadImageSafe(logoSrc).then(function (logoImg) {
      var W = 1080;
      var H = 980;
      var pad = 54;

      var canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      var ctx = canvas.getContext('2d');

      // Latar Modern SaaS Soft UI
      ctx.fillStyle = '#F4F7FE';
      ctx.fillRect(0, 0, W, H);

      // Header Hero Biru Gradasi
      ctx.save();
      fillRoundRect(ctx, pad, pad, W - pad * 2, 190, 32);
      var grad = ctx.createLinearGradient(pad, pad, W - pad, pad + 190);
      grad.addColorStop(0, '#2563EB');
      grad.addColorStop(0.55, '#1D4ED8');
      grad.addColorStop(1, '#3730A3');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();

      if (logoImg) {
        ctx.save();
        fillRoundRect(ctx, pad + 34, pad + 44, 100, 100, 22);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.drawImage(logoImg, pad + 44, pad + 54, 80, 80);
        ctx.restore();
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 38px Arial, sans-serif';
      ctx.fillText(title, pad + 158, pad + 92);

      ctx.fillStyle = '#DBEAFE';
      ctx.font = '600 22px Arial, sans-serif';
      var subLines = wrapCanvasLines(ctx, subtitle, W - pad * 2 - 190, 2);
      ctx.fillText(subLines[0] || '', pad + 158, pad + 130);
      if (subLines[1]) ctx.fillText(subLines[1], pad + 158, pad + 158);

      // Grid 4 Kartu Metrik (2x2)
      var cardW = (W - pad * 2 - 28) / 2;
      var cardH = 165;
      var startY = pad + 222;

      var metrics = [
        { label: 'SALDO GLOBAL AKTIF', val: Core.formatRupiah(saldoGlobal), accent: '#2563EB', bg: '#EFF6FF', note: 'Total Masuk dikurangi Keluar' },
        { label: 'TOTAL IURAN KAS MASUK', val: Core.formatRupiah(totalIuranMasuk), accent: '#059669', bg: '#ECFDF5', note: 'Khusus transaksi iuran kas aktif' },
        { label: 'TOTAL PEMASUKAN', val: Core.formatRupiah(totalMasuk), accent: '#0284C7', bg: '#F0F9FF', note: 'Seluruh pemasukan kas aktif' },
        { label: 'TOTAL PENGELUARAN', val: Core.formatRupiah(totalKeluar), accent: '#E11D48', bg: '#FFF1F2', note: 'Seluruh pengeluaran kas aktif' }
      ];

      for (var i = 0; i < metrics.length; i++) {
        var col = i % 2;
        var row = Math.floor(i / 2);
        var cx = pad + col * (cardW + 28);
        var cy = startY + row * (cardH + 24);
        var m = metrics[i];

        ctx.save();
        fillRoundRect(ctx, cx, cy, cardW, cardH, 28);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Pil warna aksen atas kiri
        fillRoundRect(ctx, cx + 26, cy + 24, 12, 42, 6);
        ctx.fillStyle = m.accent;
        ctx.fill();

        ctx.fillStyle = '#64748B';
        ctx.font = '800 17px Arial, sans-serif';
        ctx.fillText(m.label, cx + 52, cy + 51);

        ctx.fillStyle = '#0F172A';
        ctx.font = '800 36px Arial, sans-serif';
        ctx.fillText(m.val, cx + 26, cy + 112);

        ctx.fillStyle = '#64748B';
        ctx.font = '600 16px Arial, sans-serif';
        ctx.fillText(m.note, cx + 26, cy + 142);
        ctx.restore();
      }

      // Kartu Kepatuhan Pelunasan Kas Guru
      var progY = startY + (cardH + 24) * 2 + 6;
      ctx.save();
      fillRoundRect(ctx, pad, progY, W - pad * 2, 198, 28);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.font = '800 24px Arial, sans-serif';
      ctx.fillText('Tingkat Pelunasan Iuran Kas Guru Aktif', pad + 32, progY + 48);

      ctx.textAlign = 'right';
      ctx.fillStyle = persenLunas >= 80 ? '#059669' : '#2563EB';
      ctx.font = '900 36px Arial, sans-serif';
      ctx.fillText(persenLunas + '%', W - pad - 32, progY + 52);
      ctx.textAlign = 'left';

      // Progress bar track & fill
      var barX = pad + 32;
      var barY = progY + 76;
      var barW = W - pad * 2 - 64;
      fillRoundRect(ctx, barX, barY, barW, 28, 14);
      ctx.fillStyle = '#E2E8F0';
      ctx.fill();

      var fillW = Math.max(persenLunas > 0 ? 28 : 0, Math.round(barW * (persenLunas / 100)));
      if (fillW > 0) {
        fillRoundRect(ctx, barX, barY, fillW, 28, 14);
        ctx.fillStyle = persenLunas >= 80 ? '#10B981' : (persenLunas >= 50 ? '#2563EB' : '#F59E0B');
        ctx.fill();
      }

      // 3 Pill Statistik Guru
      var pills = [
        { txt: 'Lunas: ' + jumlahLunas + ' guru', bg: '#D1FAE5', fg: '#065F46' },
        { txt: 'Belum Lunas: ' + jumlahBelumLunas + ' guru', bg: '#FFE4E6', fg: '#9F1239' },
        { txt: 'Belum Wajib: ' + jumlahBelumWajib + ' guru', bg: '#F1F5F9', fg: '#334155' },
        { txt: 'Transaksi Tercatat: ' + jumlahTxAktif, bg: '#DBEAFE', fg: '#1D4ED8' }
      ];
      var px = barX;
      var py = progY + 130;
      ctx.font = '700 17px Arial, sans-serif';
      for (var k = 0; k < pills.length; k++) {
        var tw = Math.ceil(ctx.measureText(pills[k].txt).width) + 32;
        fillRoundRect(ctx, px, py, tw, 40, 20);
        ctx.fillStyle = pills[k].bg;
        ctx.fill();
        ctx.fillStyle = pills[k].fg;
        ctx.fillText(pills[k].txt, px + 16, py + 26);
        px += tw + 14;
      }
      ctx.restore();

      // Footer
      var footY = H - 54;
      ctx.fillStyle = '#475569';
      ctx.font = '700 17px Arial, sans-serif';
      ctx.fillText('Bendahara: ' + bendaharaNama + '  •  SIGMA R-2', pad, footY);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#64748B';
      ctx.font = '600 16px Arial, sans-serif';
      ctx.fillText('Diperbarui: ' + Core.formatTanggalWIB(Core.getWibNowParts().dateTimeStr, { withDay: true, withTime: true }), W - pad, footY);
      ctx.textAlign = 'left';

      var fileName = Core.sanitizeFileName('Ringkasan_Keuangan_SIGMA_R2_' + Core.getWibNowParts().dateStr) + '.png';
      return canvasToPngResult(canvas).then(function (res) {
        return {
          blob: res.blob,
          dataUrl: res.dataUrl,
          fileName: fileName
        };
      }).finally(function () {
        canvas.width = 1;
        canvas.height = 1;
      });
    });
  }

  function openRingkasanKeuanganModal(payload) {
    return generateRingkasanKeuanganPng(payload)
      .then(function (res) {
        openImagePreviewModal(res, {
          title: 'Ringkasan Keuangan (.png)',
          size: 'lg',
          shareTitle: 'Rekap Keuangan SIGMA R-2',
          shareText: 'Ringkasan keuangan SIGMA R-2.'
        });
        return res;
      })
      .catch(function (err) {
        Core.showToast((err && err.message) || 'Gagal membuat gambar Ringkasan Keuangan.', 'error');
        return null;
      });
  }

  /* ------------------------------------------------------------------------
   * 7. UNDUH MASSAL GALERI 9:16 (BATCH MAX 5 FOTO + JSZIP + FALLBACK SATUAN)
   * ------------------------------------------------------------------------ */
  function openFallbackSingleDownloadsModal(items, opts) {
    var options = opts || {};
    var list = Array.isArray(items) ? items : [];
    var reason = options.reason || 'Pustaka ZIP (JSZip) tidak dapat dimuat (offline/diblokir jaringan). Anda tetap dapat mengunduh setiap foto secara langsung satu per satu.';

    var rowsHtml = list.map(function (it, idx) {
      var fileId = String(getField(it, ['File_ID_Drive', 'fileId'], '')).trim();
      var nama = String(getField(it, ['namaGelar', 'Nama_Gelar', 'ID_Guru'], 'Guru'));
      var tipe = String(getField(it, ['Tipe_Presensi', 'tipePresensi'], 'PRESENSI'));
      var waktu = String(getField(it, ['Waktu_WIB', 'waktuWIB'], ''));
      var dlUrl = Core.getDriveDownloadUrl(fileId);
      var prevUrl = Core.getDrivePreviewUrl(fileId);

      return (
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:0.6rem;padding:0.6rem 0.75rem;border-radius:0.875rem;background:#F8FAFC;border:1px solid var(--border-soft);">' +
          '<div class="min-w-0" style="flex:1 1 auto;">' +
            '<div class="truncate-line" style="font-size:0.84rem;font-weight:700;color:var(--text-main);">' + (idx + 1) + '. ' + Core.escapeHtml(nama) + '</div>' +
            '<div class="truncate-line" style="font-size:0.74rem;color:var(--text-muted);">' + Core.escapeHtml(tipe) + (waktu ? ' • ' + Core.escapeHtml(waktu) : '') + '</div>' +
          '</div>' +
          '<div style="display:flex;gap:0.35rem;flex-shrink:0;">' +
            '<a href="' + Core.escapeHtml(prevUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-secondary" style="padding:0.35rem 0.65rem;font-size:0.74rem;">Pratinjau</a>' +
            '<a href="' + Core.escapeHtml(dlUrl) + '" target="_blank" rel="noopener noreferrer" class="btn-primary" style="padding:0.35rem 0.65rem;font-size:0.74rem;">Unduh</a>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    Layout.openModal({
      title: options.title || 'Unduh Foto Galeri (Satuan)',
      subtitle: list.length + ' foto tersedia',
      size: 'lg',
      bodyHtml:
        '<div style="display:flex;flex-direction:column;gap:0.65rem;">' +
          '<div class="system-banner system-banner-amber"><div>' + Core.escapeHtml(reason) + '</div></div>' +
          '<div style="display:flex;flex-direction:column;gap:0.45rem;">' + rowsHtml + '</div>' +
        '</div>',
      footerHtml: '<button type="button" class="btn-secondary" data-modal-close="fb-single-dl-close">Tutup</button>'
    });
  }

  function extractBase64Payload(item) {
    if (!item) return '';
    if (item.base64 && typeof item.base64 === 'string') {
      return item.base64.replace(/^data:[^;]+;base64,/, '').trim();
    }
    if (item.dataUri && typeof item.dataUri === 'string') {
      var idx = item.dataUri.indexOf('base64,');
      return idx !== -1 ? item.dataUri.slice(idx + 7).trim() : '';
    }
    return '';
  }

  function mimeToExtension(mime) {
    var m = String(mime || '').toLowerCase();
    if (m.indexOf('png') !== -1) return 'png';
    if (m.indexOf('webp') !== -1) return 'webp';
    return 'jpg';
  }

  /**
   * Unduh massal foto galeri per kegiatan via GAS getPresensiPhotosBatch (maks. 5 foto/batch)
   * + JSZip (fallback modal unduh satuan bila CDN JSZip gagal dimuat).
   */
  function downloadGaleriBatchZip(payload) {
    var p = payload || {};
    var rawRecords = Array.isArray(p.records) ? p.records : [];
    var scope = p.scope || 'kehadiran';
    var kegiatanNama = String(p.kegiatanNama || 'Kegiatan_SIGMA_R2');

    // Filter HANYA baris AKTIF dengan File_ID_Drive non-kosong
    var eligible = rawRecords.filter(function (rec) {
      if (!rec) return false;
      var st = String(getField(rec, ['Status_Record', 'statusRecord'], 'AKTIF')).toUpperCase();
      var fid = String(getField(rec, ['File_ID_Drive', 'fileId'], '')).trim();
      var pid = String(getField(rec, ['ID_Presensi', 'idPresensi'], '')).trim();
      return st === 'AKTIF' && fid !== '' && pid !== '';
    });

    if (eligible.length === 0) {
      Core.showToast('Tidak ada foto presensi aktif yang tersedia untuk diunduh.', 'warning');
      return Promise.resolve({ ok: false, downloaded: 0 });
    }

    return loadJsZipLibrary()
      .catch(function () {
        openFallbackSingleDownloadsModal(eligible, {
          title: 'Unduh Foto: ' + kegiatanNama,
          reason: 'Pustaka JSZip sedang tidak dapat dijangkau. Gunakan tombol Unduh di bawah untuk menyimpan foto secara satuan langsung dari Google Drive.'
        });
        return null;
      })
      .then(function (JSZip) {
        if (!JSZip) return { ok: false, fallback: true };

        var cancelled = false;
        var zipBlobUrl = '';
        var total = eligible.length;
        var totalBatches = Math.ceil(total / MAX_PHOTOS_PER_BATCH);
        var zip = new JSZip();
        var usedNames = new Set();
        var successCount = 0;
        var failedList = [];

        var modalId = Layout.openModal({
          title: 'Mengemas Foto Galeri (.zip)',
          subtitle: kegiatanNama + ' (' + total + ' foto)',
          dismissible: false,
          bodyHtml:
            '<div style="display:flex;flex-direction:column;gap:0.85rem;">' +
              '<div id="zip-progress-text" style="font-size:0.86rem;font-weight:700;color:var(--text-main);">Menyiapkan batch 1 dari ' + totalBatches + '...</div>' +
              '<div style="width:100%;height:12px;border-radius:999px;background:#E2E8F0;overflow:hidden;">' +
                '<div id="zip-progress-bar" style="height:100%;width:4%;background:linear-gradient(90deg,#2563EB,#3730A3);transition:width 0.25s ease;"></div>' +
              '</div>' +
              '<div id="zip-progress-sub" style="font-size:0.78rem;color:var(--text-muted);">Memuat maksimal 5 foto per batch agar aman terhadap batas kuota server.</div>' +
              '<div id="zip-result-box" class="is-hidden"></div>' +
            '</div>',
          footerHtml:
            '<button type="button" id="zip-cancel-btn" class="btn-secondary">Batalkan</button>',
          onMount: function (el) {
            var cancelBtn = el.querySelector('#zip-cancel-btn');
            if (cancelBtn) {
              cancelBtn.addEventListener('click', function () {
                cancelled = true;
                Layout.closeModal(modalId);
                Core.showToast('Proses unduh massal dibatalkan.', 'info');
              });
            }
          },
          onClose: function () {
            cancelled = true;
            if (zipBlobUrl) {
              var u = zipBlobUrl;
              zipBlobUrl = '';
              setTimeout(function () {
                try { URL.revokeObjectURL(u); } catch (_) {}
              }, 5000);
            }
          }
        });

        function setProgressUi(pct, titleText, subText) {
          var bar = document.getElementById('zip-progress-bar');
          var txt = document.getElementById('zip-progress-text');
          var sub = document.getElementById('zip-progress-sub');
          if (bar) bar.style.width = Core.clamp(pct, 0, 100) + '%';
          if (txt && titleText) txt.textContent = titleText;
          if (sub && subText) sub.textContent = subText;
        }

        function processBatch(batchIdx) {
          if (cancelled) return Promise.resolve();
          if (batchIdx >= totalBatches) return Promise.resolve();

          var start = batchIdx * MAX_PHOTOS_PER_BATCH;
          var slice = eligible.slice(start, start + MAX_PHOTOS_PER_BATCH);
          var chunkIds = slice.map(function (r) {
            return String(getField(r, ['ID_Presensi', 'idPresensi'], ''));
          });

          var pct = Math.round(((batchIdx) / totalBatches) * 85);
          setProgressUi(
            Math.max(5, pct),
            'Mengunduh batch ' + (batchIdx + 1) + ' dari ' + totalBatches + '...',
            'Berhasil: ' + successCount + ' / ' + total + ' foto'
          );

          return Core.request('getPresensiPhotosBatch', {
            idPresensiList: chunkIds,
            presensiIds: chunkIds,
            ids: chunkIds
          }, {
            scope: scope,
            timeoutMs: 60000,
            noRetry: true
          }).then(function (res) {
            if (cancelled) return;
            if (!res.ok || !res.data) {
              for (var f = 0; f < slice.length; f++) {
                failedList.push({
                  idPresensi: chunkIds[f],
                  reason: (res.error && res.error.message) || 'Gagal mengambil batch dari server'
                });
              }
              return processBatch(batchIdx + 1);
            }

            var items = Array.isArray(res.data.items) ? res.data.items : [];
            var serverFailed = Array.isArray(res.data.failed) ? res.data.failed : [];
            for (var sf = 0; sf < serverFailed.length; sf++) {
              failedList.push(serverFailed[sf]);
            }

            for (var i = 0; i < items.length; i++) {
              var it = items[i];
              var b64 = extractBase64Payload(it);
              if (!b64) {
                failedList.push({ idPresensi: it.idPresensi || '', reason: 'Data gambar kosong' });
                continue;
              }
              var ext = mimeToExtension(it.mimeType);
              var rawName = it.fileName || ((it.namaGelar || it.idGuru || 'Guru') + '_' + (it.tipePresensi || 'PRESENSI') + '_' + (it.idPresensi || i));
              var baseClean = Core.sanitizeFileName(rawName.replace(/\.[a-z0-9]{2,5}$/i, ''));
              var finalName = baseClean + '.' + ext;
              var dupCounter = 1;
              while (usedNames.has(finalName.toLowerCase())) {
                finalName = baseClean + '_' + (++dupCounter) + '.' + ext;
              }
              usedNames.add(finalName.toLowerCase());
              zip.file(finalName, b64, { base64: true });
              // Bersihkan referensi base64 segera untuk hemat memori HP
              it.base64 = null;
              it.dataUri = null;
              successCount++;
            }

            return processBatch(batchIdx + 1);
          });
        }

        return processBatch(0).then(function () {
          if (cancelled) return { ok: false, cancelled: true };

          if (successCount === 0) {
            Layout.closeModal(modalId);
            Core.showToast('Tidak ada foto yang berhasil diunduh ke ZIP. Membuka daftar unduh satuan.', 'warning', 4500);
            openFallbackSingleDownloadsModal(eligible, {
              title: 'Unduh Foto Satuan: ' + kegiatanNama,
              reason: 'Semua batch gagal diambil sebagai ZIP. Gunakan tautan unduh satuan langsung dari Google Drive di bawah ini.'
            });
            return { ok: false, downloaded: 0, failed: failedList.length };
          }

          setProgressUi(92, 'Mengemas ' + successCount + ' foto ke berkas .zip...', 'Mohon tunggu sebentar...');

          return zip.generateAsync({
            type: 'blob',
            compression: 'STORE' // JPEG sudah terkompresi, STORE jauh lebih cepat & hemat RAM HP
          }).then(function (zipBlob) {
            if (cancelled) return { ok: false, cancelled: true };

            var zipFileName = Core.sanitizeFileName('Galeri_' + kegiatanNama + '_' + Core.getWibNowParts().dateStr) + '.zip';
            zipBlobUrl = URL.createObjectURL(zipBlob);
            setProgressUi(100, 'Berkas ZIP Siap Diunduh!', 'Berhasil dikemas: ' + successCount + ' foto' + (failedList.length > 0 ? (' • Dilewati: ' + failedList.length) : ''));

            var resultBox = document.getElementById('zip-result-box');
            var cancelBtn = document.getElementById('zip-cancel-btn');
            if (cancelBtn) {
              cancelBtn.textContent = 'Tutup';
            }

            if (resultBox) {
              var warnHtml = failedList.length > 0
                ? '<div class="system-banner system-banner-amber" style="margin-bottom:0.65rem;"><div>' + failedList.length + ' foto tidak dapat disertakan (berkas terhapus/gagal muat), namun ' + successCount + ' foto lainnya berhasil dikemas.</div></div>'
                : '';
              // Patuh iOS User-Gesture Rule: tombol <a> ketuk langsung
              resultBox.innerHTML =
                warnHtml +
                '<a href="' + zipBlobUrl + '" download="' + Core.escapeHtml(zipFileName) + '" class="btn-primary" style="width:100%;padding:0.75rem 1rem;text-align:center;">' +
                  Layout.getIcon('download', 18) +
                  '<span>Unduh ' + Core.escapeHtml(zipFileName) + ' (' + Math.max(1, Math.round(zipBlob.size / 1024)) + ' KB)</span>' +
                '</a>';
              resultBox.classList.remove('is-hidden');
            }

            Core.showToast('ZIP berisi ' + successCount + ' foto siap diunduh.', 'success');
            return { ok: true, downloaded: successCount, failed: failedList.length, fileName: zipFileName };
          });
        });
      });
  }

  /* ------------------------------------------------------------------------
   * 8. EKSPOR GLOBAL window.AppExportMedia
   * ------------------------------------------------------------------------ */
  global.AppExportMedia = {
    loadXlsxLibrary: loadXlsxLibrary,
    loadJsZipLibrary: loadJsZipLibrary,
    exportRowsToXlsxOrCsv: exportRowsToXlsxOrCsv,
    exportRekapKeuanganXlsx: exportRekapKeuanganXlsx,
    exportRekapKehadiranXlsx: exportRekapKehadiranXlsx,
    generateStrukKasPng: generateStrukKasPng,
    openStrukKasModal: openStrukKasModal,
    generateRingkasanKeuanganPng: generateRingkasanKeuanganPng,
    openRingkasanKeuanganModal: openRingkasanKeuanganModal,
    downloadGaleriBatchZip: downloadGaleriBatchZip,
    openFallbackSingleDownloadsModal: openFallbackSingleDownloadsModal
  };
})(window);