/* ==========================================================================
 * SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2
 * Modul Cetak Resmi (.pdf via #print-area.print-only) & Ekspor .docx OOXML
 * (window.AppExportDoc)
 * 4 Dokumen Resmi: Surat, Notulensi, Rekap Keuangan, Rekap Kehadiran
 * Multi-CDN docx@8.5.0 (jsdelivr -> unpkg) + Fallback HTML-Word Offline
 * ========================================================================== */

(function (global) {
  'use strict';

  var Core = global.AppCore;
  var Layout = global.AppLayout;

  /* ------------------------------------------------------------------------
   * 1. KONSTANTA TATA NASKAH DINAS & MULTI-CDN DOCX@8.5.0
   * ------------------------------------------------------------------------ */
  var DOCX_CDN_URLS = [
    'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js',
    'https://unpkg.com/docx@8.5.0/build/index.umd.js'
  ];

  // 1 inch = 25.4 mm = 1440 twips
  var MM_TO_TWIPS = 1440 / 25.4;

  var PAPER_DIMENSIONS = {
    A4: {
      cssWidthMm: 210,
      cssHeightMm: 297,
      twipsWidth: 11906,
      twipsHeight: 16838,
      label: 'A4 (210 × 297 mm)'
    },
    F4: {
      cssWidthMm: 215,
      cssHeightMm: 330,
      twipsWidth: 12189,
      twipsHeight: 18709,
      label: 'F4 (215 × 330 mm)'
    }
  };

  var DEFAULT_PRINT_SETTINGS = {
    kopBaris1: 'MUSYAWARAH GURU MATA PELAJARAN (MGMP)',
    kopBaris2: 'MATEMATIKA SEKOLAH MENENGAH PERTAMA',
    kopBaris3: 'RAYON 2 KABUPATEN PANDEGLANG',
    kopBaris4: 'Jln. Cibiuk KM.01 Desa Medong, Kec. Mekarjaya – Kab. Pandeglang (42252)',
    paperSize: 'A4',
    marginTopMm: 20,
    marginBottomMm: 20,
    marginLeftMm: 25,
    marginRightMm: 20,
    printFont: 'Arial',
    printFontSizePt: 11,
    ketuaNama: 'ADE HIDAYATULLAH, M.Pd',
    ketuaNip: '19920620 201902 1 003',
    sekretarisNama: 'Elies Rosiana, S.Pd',
    sekretarisNip: '19881210 202221 2 006',
    bendaharaNama: 'Wiriyanti, S.Pd',
    bendaharaNip: '19910602 202221 2 014',
    showTtdKetua: true,
    showTtdSekretaris: true,
    showTtdBendahara: true
  };

  /* ------------------------------------------------------------------------
   * 2. NORMALISASI KONFIGURASI CETAK & ASET
   * ------------------------------------------------------------------------ */
  function mmToTwips(mm) {
    return Math.round(Number(mm || 0) * MM_TO_TWIPS);
  }

  function normalizePrintSettings(rawSettings) {
    var src = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};
    var paper = String(src.paperSize || DEFAULT_PRINT_SETTINGS.paperSize).trim().toUpperCase();
    if (paper !== 'F4') paper = 'A4';

    var fontRaw = String(src.printFont || DEFAULT_PRINT_SETTINGS.printFont).trim();
    var font = fontRaw === 'Times New Roman' ? 'Times New Roman' : 'Arial';

    var fontSizeNum = Core.parseSheetNumber(src.printFontSizePt, DEFAULT_PRINT_SETTINGS.printFontSizePt);
    var fontSizePt = (fontSizeNum === 10 || fontSizeNum === 11 || fontSizeNum === 12) ? fontSizeNum : 11;

    return {
      kopBaris1: String(src.kopBaris1 !== undefined ? src.kopBaris1 : DEFAULT_PRINT_SETTINGS.kopBaris1).trim(),
      kopBaris2: String(src.kopBaris2 !== undefined ? src.kopBaris2 : DEFAULT_PRINT_SETTINGS.kopBaris2).trim(),
      kopBaris3: String(src.kopBaris3 !== undefined ? src.kopBaris3 : DEFAULT_PRINT_SETTINGS.kopBaris3).trim(),
      kopBaris4: String(src.kopBaris4 !== undefined ? src.kopBaris4 : DEFAULT_PRINT_SETTINGS.kopBaris4).trim(),
      paperSize: paper,
      marginTopMm: Core.clamp(Core.parseSheetNumber(src.marginTopMm, DEFAULT_PRINT_SETTINGS.marginTopMm), 5, 50),
      marginBottomMm: Core.clamp(Core.parseSheetNumber(src.marginBottomMm, DEFAULT_PRINT_SETTINGS.marginBottomMm), 5, 50),
      marginLeftMm: Core.clamp(Core.parseSheetNumber(src.marginLeftMm, DEFAULT_PRINT_SETTINGS.marginLeftMm), 5, 50),
      marginRightMm: Core.clamp(Core.parseSheetNumber(src.marginRightMm, DEFAULT_PRINT_SETTINGS.marginRightMm), 5, 50),
      printFont: font,
      printFontSizePt: fontSizePt,
      ketuaNama: String(src.ketuaNama !== undefined ? src.ketuaNama : DEFAULT_PRINT_SETTINGS.ketuaNama).trim(),
      ketuaNip: String(src.ketuaNip !== undefined ? src.ketuaNip : DEFAULT_PRINT_SETTINGS.ketuaNip).trim(),
      sekretarisNama: String(src.sekretarisNama !== undefined ? src.sekretarisNama : DEFAULT_PRINT_SETTINGS.sekretarisNama).trim(),
      sekretarisNip: String(src.sekretarisNip !== undefined ? src.sekretarisNip : DEFAULT_PRINT_SETTINGS.sekretarisNip).trim(),
      bendaharaNama: String(src.bendaharaNama !== undefined ? src.bendaharaNama : DEFAULT_PRINT_SETTINGS.bendaharaNama).trim(),
      bendaharaNip: String(src.bendaharaNip !== undefined ? src.bendaharaNip : DEFAULT_PRINT_SETTINGS.bendaharaNip).trim(),
      showTtdKetua: src.showTtdKetua !== undefined ? Core.toBool(src.showTtdKetua) : DEFAULT_PRINT_SETTINGS.showTtdKetua,
      showTtdSekretaris: src.showTtdSekretaris !== undefined ? Core.toBool(src.showTtdSekretaris) : DEFAULT_PRINT_SETTINGS.showTtdSekretaris,
      showTtdBendahara: src.showTtdBendahara !== undefined ? Core.toBool(src.showTtdBendahara) : DEFAULT_PRINT_SETTINGS.showTtdBendahara
    };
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

  function getPrintTimestampLabel() {
    var now = Core.getWibNowParts();
    return Core.formatTanggalWIB(now.dateTimeStr, { withDay: true, withTime: true });
  }

  function getTodayDateLabel() {
    var now = Core.getWibNowParts();
    return Core.formatTanggalWIB(now.dateStr, { withDay: false, withTime: false });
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

  /* ------------------------------------------------------------------------
   * 3. KONFIGURASI HALAMAN CETAK DINAMIS (@page A4/F4 & CSS VARS)
   * ------------------------------------------------------------------------ */
  function applyPrintPageConfig(printSettings) {
    var cfg = normalizePrintSettings(printSettings);
    var paper = PAPER_DIMENSIONS[cfg.paperSize] || PAPER_DIMENSIONS.A4;
    var rootStyle = document.documentElement.style;
    var fontStack = cfg.printFont === 'Times New Roman'
      ? "'Times New Roman', Times, serif"
      : "Arial, Helvetica, sans-serif";

    rootStyle.setProperty('--print-font', fontStack);
    rootStyle.setProperty('--print-font-size', cfg.printFontSizePt + 'pt');
    rootStyle.setProperty('--print-margin-top', cfg.marginTopMm + 'mm');
    rootStyle.setProperty('--print-margin-right', cfg.marginRightMm + 'mm');
    rootStyle.setProperty('--print-margin-bottom', cfg.marginBottomMm + 'mm');
    rootStyle.setProperty('--print-margin-left', cfg.marginLeftMm + 'mm');

    var styleId = 'sigma-dynamic-print-page';
    var styleEl = document.getElementById(styleId);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent =
      '@page {' +
      '  size: ' + paper.cssWidthMm + 'mm ' + paper.cssHeightMm + 'mm;' +
      '  margin: ' + cfg.marginTopMm + 'mm ' + cfg.marginRightMm + 'mm ' + cfg.marginBottomMm + 'mm ' + cfg.marginLeftMm + 'mm;' +
      '}';

    return cfg;
  }

  /* ------------------------------------------------------------------------
   * 4. RASTERISASI GAMBAR KE PNG BYTES (imageToPngBytes — ANTI-SVG/WEBP FAIL)
   * ------------------------------------------------------------------------ */
  function blobToUint8Array(blob) {
    if (!blob) return Promise.resolve(null);
    if (typeof blob.arrayBuffer === 'function') {
      return blob.arrayBuffer().then(function (buf) {
        return new Uint8Array(buf);
      });
    }
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(reader.result ? new Uint8Array(reader.result) : null);
      };
      reader.onerror = function () { resolve(null); };
      reader.readAsArrayBuffer(blob);
    });
  }

  function canvasToPngData(canvas) {
    return new Promise(function (resolve) {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(function (blob) {
          if (!blob) {
            resolve(null);
            return;
          }
          blobToUint8Array(blob).then(function (bytes) {
            var dataUrl = '';
            try { dataUrl = canvas.toDataURL('image/png'); } catch (_) {}
            resolve(bytes ? { bytes: bytes, dataUrl: dataUrl } : null);
          }).catch(function () { resolve(null); });
        }, 'image/png');
      } else {
        try {
          var dataUrl = canvas.toDataURL('image/png');
          var parts = dataUrl.split(',');
          var bin = atob(parts[1] || '');
          var arr = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          resolve({ bytes: arr, dataUrl: dataUrl });
        } catch (_) {
          resolve(null);
        }
      }
    });
  }

  /**
   * Rasterisasi semua Data URI (termasuk svg+xml & webp) via <canvas> offscreen
   * menjadi PNG Uint8Array + informasi dimensi proporsional.
   */
  function rasterizeImageToPng(src, maxWidthPx, maxHeightPx) {
    if (!src || typeof src !== 'string') {
      return Promise.resolve(null);
    }
    var maxW = maxWidthPx || 320;
    var maxH = maxHeightPx || 320;

    return Core.loadImageElement(src)
      .then(function (img) {
        var natW = img.naturalWidth || img.width || 160;
        var natH = img.naturalHeight || img.height || 160;
        if (natW <= 0 || natH <= 0) {
          natW = 160;
          natH = 160;
        }
        var ratio = Math.min(maxW / natW, maxH / natH, 2);
        var w = Math.max(16, Math.round(natW * ratio));
        var h = Math.max(16, Math.round(natH * ratio));

        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        return canvasToPngData(canvas)
          .then(function (res) {
            if (!res || !res.bytes || res.bytes.length === 0) return null;
            return {
              bytes: res.bytes,
              dataUrl: res.dataUrl,
              width: w,
              height: h
            };
          })
          .finally(function () {
            canvas.width = 1;
            canvas.height = 1;
          });
      })
      .catch(function () {
        return null;
      });
  }

  /**
   * Kontrak Publik: imageToPngBytes(src) -> Promise<Uint8Array | null>
   */
  function imageToPngBytes(src) {
    return rasterizeImageToPng(src, 480, 480).then(function (res) {
      return res ? res.bytes : null;
    });
  }

  /* ------------------------------------------------------------------------
   * 5. UNDUH BLOB AMAN (PATUH iOS USER-GESTURE RULE)
   * ------------------------------------------------------------------------ */
  function downloadBlobSafe(blob, fileName, opts) {
    var options = opts || {};
    var safeName = Core.sanitizeFileName(fileName || 'dokumen_sigma_r2');
    if (options.extension) {
      var ext = String(options.extension).replace(/^\./, '');
      if (!new RegExp('\\.' + ext + '$', 'i').test(safeName)) {
        safeName += '.' + ext;
      }
    }

    var blobUrl = URL.createObjectURL(blob);

    // iOS User-Gesture Rule: pasca-await, tampilkan tautan ketuk eksplisit
    if (Core.isIosDevice() && Layout && typeof Layout.openModal === 'function') {
      Layout.openModal({
        title: options.modalTitle || 'Berkas Siap Diunduh',
        subtitle: safeName,
        bodyHtml:
          '<div style="display:flex;flex-direction:column;gap:0.75rem;font-size:0.86rem;color:var(--text-secondary);">' +
            (options.compatibilityNotice
              ? '<div class="system-banner system-banner-amber"><div>' + Core.escapeHtml(options.compatibilityNotice) + '</div></div>'
              : '') +
            '<p style="margin:0;">Dokumen Anda telah selesai dibuat. Ketuk tombol di bawah ini untuk menyimpan atau membuka berkas di perangkat iPhone/iPad Anda.</p>' +
            '<a id="ios-doc-download-link" href="' + blobUrl + '" download="' + Core.escapeHtml(safeName) + '" class="btn-primary" style="width:100%;padding:0.75rem 1rem;text-align:center;">' +
              Layout.getIcon('download', 18) +
              '<span>Unduh ' + Core.escapeHtml(safeName) + '</span>' +
            '</a>' +
          '</div>',
        footerHtml: '<button type="button" class="btn-secondary" data-modal-close="ios-dl-close">Tutup</button>',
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

  /* ------------------------------------------------------------------------
   * 6. HELPER HTML CETAK (#print-area.print-only + img.decode())
   * ------------------------------------------------------------------------ */
  function mergeAssets(a) {
    return Object.assign({}, global.SigmaAssetCache || {}, a || {});
  }

  function buildKopHtml(printSettings, assetsMap) {
    var cfg = normalizePrintSettings(printSettings);
    var assets = mergeAssets(assetsMap);
    function logo(key, alt) {
      return '<td style="width:84px;text-align:center;vertical-align:middle;padding:0 0 8px;">' +
        '<img src="' + Core.escapeHtml(Core.getAssetOrDefault(assets, key)) + '" alt="' + alt + '" width="72" height="72" style="width:72px;height:72px;object-fit:contain;"></td>';
    }
    function line(text, pt, weight) {
      return text ? '<div style="font-size:' + pt + 'pt;font-weight:' + weight + ';line-height:1.25;">' + Core.escapeHtml(text) + '</div>' : '';
    }
    return '<table class="print-kop-table" style="width:100%;border-collapse:collapse;border-bottom:3px double #000;margin-bottom:14px;color:#000;"><tr>' +
      logo('logoPemkab', 'Logo Kabupaten') +
      '<td style="text-align:center;vertical-align:middle;padding:0 4px 8px;">' +
      line(cfg.kopBaris1, 12, 700) + line(cfg.kopBaris2, 14, 800) + line(cfg.kopBaris3, 14, 800) + line(cfg.kopBaris4, 9.5, 400) +
      '</td>' + logo('logoSigma', 'Logo SIGMA') + '</tr></table>';
  }

  function resolveSignerPair(rolePair, cfg, assetsMap) {
    assetsMap = mergeAssets(assetsMap);
    var left = {
      jabatanHeader: 'Mengetahui,',
      jabatan: 'Ketua MGMP Matematika Rayon 2',
      nama: cfg.ketuaNama || '-',
      nip: cfg.ketuaNip || '',
      showTtd: !!cfg.showTtdKetua,
      ttdSrc: (cfg.showTtdKetua && assetsMap && assetsMap.ttdKetua) ? assetsMap.ttdKetua : ''
    };

    var isBendahara = rolePair === 'ketua_bendahara';
    var right = isBendahara
      ? {
          jabatanHeader: '',
          jabatan: 'Bendahara',
          nama: cfg.bendaharaNama || '-',
          nip: cfg.bendaharaNip || '',
          showTtd: !!cfg.showTtdBendahara,
          ttdSrc: (cfg.showTtdBendahara && assetsMap && assetsMap.ttdBendahara) ? assetsMap.ttdBendahara : ''
        }
      : {
          jabatanHeader: '',
          jabatan: 'Sekretaris',
          nama: cfg.sekretarisNama || '-',
          nip: cfg.sekretarisNip || '',
          showTtd: !!cfg.showTtdSekretaris,
          ttdSrc: (cfg.showTtdSekretaris && assetsMap && assetsMap.ttdSekretaris) ? assetsMap.ttdSekretaris : ''
        };

    return { left: left, right: right };
  }

  function buildTtdHtml(rolePair, printSettings, assetsMap, tanggalText) {
    var cfg = normalizePrintSettings(printSettings);
    var signers = resolveSignerPair(rolePair, cfg, assetsMap);
    var tgl = tanggalText || ('Pandeglang, ' + getTodayDateLabel());

    function renderCol(signer, topLine) {
      var imgHtml = signer.ttdSrc
        ? '<img src="' + Core.escapeHtml(signer.ttdSrc) + '" alt="TTD ' + Core.escapeHtml(signer.jabatan) + '" style="display:block;margin:0 auto;">'
        : '';
      var nipLine = signer.nip
        ? '<div>NIP. ' + Core.escapeHtml(signer.nip) + '</div>'
        : '<div>&nbsp;</div>';

      return (
        '<div class="print-ttd-col">' +
          '<div>' + (topLine ? Core.escapeHtml(topLine) : '&nbsp;') + '</div>' +
          '<div>' + Core.escapeHtml(signer.jabatan) + '</div>' +
          '<div class="print-ttd-space">' + imgHtml + '</div>' +
          '<div class="print-ttd-name">' + Core.escapeHtml(signer.nama) + '</div>' +
          nipLine +
        '</div>'
      );
    }

    return (
      '<section class="print-ttd-block print-avoid-break">' +
        '<div class="print-ttd-grid">' +
          renderCol(signers.left, signers.left.jabatanHeader) +
          renderCol(signers.right, tgl) +
        '</div>' +
      '</section>'
    );
  }

  function buildFooterStampHtml(docLabel, extraNote) {
    var stamp = getPrintTimestampLabel();
    return (
      '<footer class="print-footer-stamp">' +
        '<div>Dokumen resmi dicetak melalui SIGMA R-2 (Sistem Integrasi Guru Matematika Rayon 2)' +
        (docLabel ? ' — ' + Core.escapeHtml(docLabel) : '') + '</div>' +
        '<div>Waktu Cetak: ' + Core.escapeHtml(stamp) + (extraNote ? ' • ' + Core.escapeHtml(extraNote) : '') + '</div>' +
      '</footer>'
    );
  }

  function waitNextPaint() {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () {
        requestAnimationFrame(resolve);
      });
    });
  }

  /**
   * Render ke #print-area.print-only (tanpa Tailwind .hidden), tunggu img.decode()
   * + requestAnimationFrame, lalu panggil window.print().
   */
  function printHtmlDocument(htmlContent, printSettings) {
    var area = document.getElementById('print-area');
    if (!area) {
      Core.showToast('Wadah cetak (#print-area) tidak ditemukan pada halaman ini.', 'error');
      return Promise.resolve(false);
    }

    applyPrintPageConfig(printSettings);

    // Pastikan kelas .print-only aktif dan tidak memakai .hidden
    area.classList.remove('hidden', 'is-hidden');
    area.classList.add('print-only');
    area.innerHTML = htmlContent;

    var imgs = Array.prototype.slice.call(area.querySelectorAll('img'));
    var decodeTasks = imgs.map(function (img) {
      if (typeof img.decode === 'function') {
        return img.decode().catch(function () {});
      }
      if (img.complete) return Promise.resolve();
      return new Promise(function (resolve) {
        img.onload = resolve;
        img.onerror = resolve;
        setTimeout(resolve, 2500);
      });
    });

    return Promise.all(decodeTasks)
      .then(waitNextPaint)
      .then(function () {
        global.print();
        return true;
      })
      .catch(function () {
        Core.showToast('Gagal membuka dialog cetak browser.', 'error');
        return false;
      });
  }

  /* ------------------------------------------------------------------------
   * 7. PEMBENTUK HTML UNTUK 4 DOKUMEN RESMI
   * ------------------------------------------------------------------------ */
  function buildSuratHtml(payload) {
    var p = payload || {};
    var surat = p.surat || {};
    var cfg = normalizePrintSettings(p.settings || p.printSettings);
    var assets = mergeAssetsMap(p);

    var jenis = String(getField(surat, ['Jenis_Surat', 'jenisSurat'], 'KELUAR')).toUpperCase();
    var nomor = String(getField(surat, ['Nomor_Surat', 'nomorSurat'], '-'));
    var perihal = String(getField(surat, ['Perihal', 'perihal'], '-'));
    var tglRaw = String(getField(surat, ['Tanggal_Surat', 'tanggalSurat'], ''));
    var tglLabel = tglRaw ? Core.formatTanggalWIB(tglRaw, { withDay: false, withTime: false }) : getTodayDateLabel();
    var tujuan = String(getField(surat, ['Tujuan_Pengirim', 'tujuanPengirim'], '-'));
    var status = String(getField(surat, ['Status_Surat', 'statusSurat'], 'AKTIF')).toUpperCase();
    var isiHtml = Core.sanitizeRichHtml(getField(surat, ['Isi_Ringkas_HTML', 'isiRingkasHtml', 'isiHtml'], ''));

    var tujuanLabel = jenis === 'MASUK' ? 'Pengirim' : 'Kepada Yth.';
    var docTitle = jenis === 'MASUK' ? 'ARSIP SURAT MASUK' : 'SURAT RESMI';
    var voidBanner = status === 'VOID'
      ? '<div style="border:2px solid #000;padding:4px 8px;text-align:center;font-weight:700;margin-bottom:8px;">DOKUMEN INI BERSTATUS DIBATALKAN (VOID)</div>'
      : '';

    return (
      buildKopHtml(cfg, assets) +
      voidBanner +
      '<div class="print-doc-title">' + Core.escapeHtml(docTitle) + '</div>' +
      '<table class="print-meta-table">' +
        '<tr><td style="width:18%;">Nomor</td><td style="width:2%;">:</td><td style="width:48%;">' + Core.escapeHtml(nomor) + '</td><td style="width:32%;text-align:right;">Pandeglang, ' + Core.escapeHtml(tglLabel) + '</td></tr>' +
        '<tr><td>Sifat / Jenis</td><td>:</td><td colspan="2">' + Core.escapeHtml(jenis === 'MASUK' ? 'Surat Masuk' : 'Surat Keluar') + '</td></tr>' +
        '<tr><td>Perihal</td><td>:</td><td colspan="2"><strong>' + Core.escapeHtml(perihal) + '</strong></td></tr>' +
        '<tr><td>' + Core.escapeHtml(tujuanLabel) + '</td><td>:</td><td colspan="2">' + Core.escapeHtml(tujuan) + '</td></tr>' +
      '</table>' +
      '<div class="print-rich-body" style="margin-top:10px;text-align:justify;">' +
        (isiHtml || '<p>(Tidak ada ringkasan isi surat)</p>') +
      '</div>' +
      buildTtdHtml('ketua_sekretaris', cfg, assets, 'Pandeglang, ' + tglLabel) +
      buildFooterStampHtml('Surat ' + nomor)
    );
  }

  function formatPlainTextToHtmlParagraphs(text) {
    var raw = String(text || '').trim();
    if (!raw) return '<p>(Tidak ada catatan isi notulensi)</p>';
    var blocks = raw.split(/\r?\n\r?\n/);
    return blocks.map(function (blk) {
      var safe = Core.escapeHtml(blk).replace(/\r?\n/g, '<br>');
      return '<p style="margin:0 0 8px 0;">' + safe + '</p>';
    }).join('');
  }

  function buildNotulensiHtml(payload) {
    var p = payload || {};
    var notulensi = p.notulensi || {};
    var cfg = normalizePrintSettings(p.settings || p.printSettings);
    var assets = mergeAssetsMap(p);

    var judul = String(getField(notulensi, ['Judul', 'judul'], 'Notulensi Rapat'));
    var tglRaw = String(getField(notulensi, ['Tanggal_WIB', 'tanggalWIB', 'tanggal'], ''));
    var tglLabel = tglRaw ? Core.formatTanggalWIB(tglRaw, { withDay: true, withTime: tglRaw.length > 10 }) : getTodayDateLabel();
    var tglTtd = tglRaw ? Core.formatTanggalWIB(tglRaw.slice(0, 10), { withDay: false, withTime: false }) : getTodayDateLabel();
    var pimpinan = String(getField(notulensi, ['Pimpinan_Rapat', 'pimpinanRapat'], '-'));
    var status = String(getField(notulensi, ['Status_Notulensi', 'statusNotulensi'], 'AKTIF')).toUpperCase();
    var isi = String(getField(notulensi, ['Isi_Notulensi', 'isiNotulensi'], ''));
    var kegNama = String(p.kegiatanNama || getField(notulensi, ['Nama_Kegiatan', 'kegiatanNama'], '-'));
    var kegTempat = String(p.kegiatanTempat || getField(notulensi, ['Tempat', 'kegiatanTempat'], ''));

    var voidBanner = status === 'VOID'
      ? '<div style="border:2px solid #000;padding:4px 8px;text-align:center;font-weight:700;margin-bottom:8px;">NOTULENSI INI BERSTATUS DIBATALKAN (VOID)</div>'
      : '';

    return (
      buildKopHtml(cfg, assets) +
      voidBanner +
      '<div class="print-doc-title">NOTULENSI RAPAT / KEGIATAN</div>' +
      '<div class="print-doc-subtitle">' + Core.escapeHtml(judul) + '</div>' +
      '<table class="print-meta-table">' +
        '<tr><td style="width:24%;">Kegiatan Terkait</td><td style="width:2%;">:</td><td>' + Core.escapeHtml(kegNama) + '</td></tr>' +
        '<tr><td>Hari / Tanggal</td><td>:</td><td>' + Core.escapeHtml(tglLabel) + '</td></tr>' +
        (kegTempat ? '<tr><td>Tempat</td><td>:</td><td>' + Core.escapeHtml(kegTempat) + '</td></tr>' : '') +
        '<tr><td>Pimpinan Rapat</td><td>:</td><td>' + Core.escapeHtml(pimpinan) + '</td></tr>' +
      '</table>' +
      '<div style="font-weight:700;margin:10px 0 4px 0;text-decoration:underline;">Ringkasan Pembahasan &amp; Keputusan:</div>' +
      '<div class="print-rich-body" style="text-align:justify;">' +
        formatPlainTextToHtmlParagraphs(isi) +
      '</div>' +
      buildTtdHtml('ketua_sekretaris', cfg, assets, 'Pandeglang, ' + tglTtd) +
      buildFooterStampHtml('Notulensi')
    );
  }

  function buildRekapKeuanganHtml(payload) {
    var p = payload || {};
    var cfg = normalizePrintSettings(p.settings || p.printSettings);
    var assets = mergeAssetsMap(p);
    var title = String(p.title || 'Rekap Keuangan SIGMA R-2');
    var subtitle = String(p.subtitle || p.filterLabel || 'Seluruh Periode Aktif');
    var rows = Array.isArray(p.rows) ? p.rows : [];
    var kegMap = p.kegiatanMap || {};

    var totalMasuk = 0;
    var totalKeluar = 0;
    var totalIuranMasuk = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var st = String(getField(r, ['Status', 'status'], 'AKTIF')).toUpperCase();
      if (st !== 'AKTIF') continue;
      var nom = Core.parseSheetNumber(getField(r, ['Nominal', 'nominal'], 0), 0);
      var jns = String(getField(r, ['Jenis', 'jenis'], '')).toUpperCase();
      if (jns === 'MASUK') {
        totalMasuk += nom;
        if (Core.toBool(getField(r, ['Is_Iuran_Kas', 'isIuranKas'], false))) {
          totalIuranMasuk += nom;
        }
      } else if (jns === 'KELUAR') {
        totalKeluar += nom;
      }
    }

    var sum = p.summary || {};
    var dispMasuk = sum.totalMasuk !== undefined ? Core.parseSheetNumber(sum.totalMasuk, totalMasuk) : totalMasuk;
    var dispKeluar = sum.totalKeluar !== undefined ? Core.parseSheetNumber(sum.totalKeluar, totalKeluar) : totalKeluar;
    var dispSaldo = sum.saldoGlobal !== undefined ? Core.parseSheetNumber(sum.saldoGlobal, dispMasuk - dispKeluar) : (dispMasuk - dispKeluar);
    var dispIuran = sum.totalIuranMasuk !== undefined ? Core.parseSheetNumber(sum.totalIuranMasuk, totalIuranMasuk) : totalIuranMasuk;

    var bodyRowsHtml = '';
    if (rows.length === 0) {
      bodyRowsHtml = '<tr><td colspan="7" style="text-align:center;">Tidak ada data transaksi pada filter ini.</td></tr>';
    } else {
      bodyRowsHtml = rows.map(function (tx, idx) {
        var waktu = Core.formatTanggalWIB(getField(tx, ['Waktu_WIB', 'waktuWIB'], ''), { shortMonth: true, withTime: true });
        var kat = String(getField(tx, ['Kategori', 'kategori'], '-'));
        var idKeg = String(getField(tx, ['ID_Kegiatan', 'idKegiatan'], ''));
        var kegLabel = (idKeg && kegMap[idKeg]) ? (' (' + kegMap[idKeg] + ')') : '';
        var ket = String(getField(tx, ['Keterangan', 'keterangan'], ''));
        var jenis = String(getField(tx, ['Jenis', 'jenis'], '')).toUpperCase();
        var status = String(getField(tx, ['Status', 'status'], 'AKTIF')).toUpperCase();
        var nominal = Core.parseSheetNumber(getField(tx, ['Nominal', 'nominal'], 0), 0);
        var strikeStyle = status === 'VOID' ? 'text-decoration:line-through;color:#555;' : '';

        return (
          '<tr style="' + strikeStyle + '">' +
            '<td style="text-align:center;">' + (idx + 1) + '</td>' +
            '<td>' + Core.escapeHtml(waktu) + '</td>' +
            '<td>' + Core.escapeHtml(kat + kegLabel) + '</td>' +
            '<td>' + Core.escapeHtml(ket || '-') + '</td>' +
            '<td style="text-align:center;">' + Core.escapeHtml(jenis) + (status === 'VOID' ? ' (VOID)' : '') + '</td>' +
            '<td style="text-align:right;white-space:nowrap;">' + (jenis === 'MASUK' ? Core.escapeHtml(Core.formatRupiah(nominal)) : '-') + '</td>' +
            '<td style="text-align:right;white-space:nowrap;">' + (jenis === 'KELUAR' ? Core.escapeHtml(Core.formatRupiah(nominal)) : '-') + '</td>' +
          '</tr>'
        );
      }).join('');
    }

    return (
      buildKopHtml(cfg, assets) +
      '<div class="print-doc-title">' + Core.escapeHtml(title.toUpperCase()) + '</div>' +
      '<div class="print-doc-subtitle">' + Core.escapeHtml(subtitle) + '</div>' +
      '<table class="print-meta-table print-avoid-break">' +
        '<tr><td style="width:28%;">Total Pemasukan Aktif</td><td style="width:2%;">:</td><td style="width:22%;"><strong>' + Core.escapeHtml(Core.formatRupiah(dispMasuk)) + '</strong></td>' +
            '<td style="width:24%;">Total Iuran Kas Masuk</td><td style="width:2%;">:</td><td><strong>' + Core.escapeHtml(Core.formatRupiah(dispIuran)) + '</strong></td></tr>' +
        '<tr><td>Total Pengeluaran Aktif</td><td>:</td><td><strong>' + Core.escapeHtml(Core.formatRupiah(dispKeluar)) + '</strong></td>' +
            '<td>Saldo Akhir / Global</td><td>:</td><td><strong>' + Core.escapeHtml(Core.formatRupiah(dispSaldo)) + '</strong></td></tr>' +
      '</table>' +
      '<table class="print-table">' +
        '<thead>' +
          '<tr>' +
            '<th style="width:5%;text-align:center;">No</th>' +
            '<th style="width:17%;">Waktu (WIB)</th>' +
            '<th style="width:20%;">Kategori / Kegiatan</th>' +
            '<th style="width:22%;">Keterangan</th>' +
            '<th style="width:10%;text-align:center;">Jenis</th>' +
            '<th style="width:13%;text-align:right;">Masuk</th>' +
            '<th style="width:13%;text-align:right;">Keluar</th>' +
          '</tr>' +
        '</thead>' +
        '<tbody>' + bodyRowsHtml + '</tbody>' +
        '<tfoot>' +
          '<tr>' +
            '<td colspan="5" style="text-align:right;font-weight:700;">TOTAL AKTIF</td>' +
            '<td style="text-align:right;font-weight:700;white-space:nowrap;">' + Core.escapeHtml(Core.formatRupiah(dispMasuk)) + '</td>' +
            '<td style="text-align:right;font-weight:700;white-space:nowrap;">' + Core.escapeHtml(Core.formatRupiah(dispKeluar)) + '</td>' +
          '</tr>' +
          '<tr>' +
            '<td colspan="5" style="text-align:right;font-weight:700;">SALDO AKHIR</td>' +
            '<td colspan="2" style="text-align:right;font-weight:700;white-space:nowrap;">' + Core.escapeHtml(Core.formatRupiah(dispSaldo)) + '</td>' +
          '</tr>' +
        '</tfoot>' +
      '</table>' +
      buildTtdHtml('ketua_bendahara', cfg, assets) +
      buildFooterStampHtml(title)
    );
  }

  function buildRekapKehadiranHtml(payload) {
    var p = payload || {};
    var cfg = normalizePrintSettings(p.settings || p.printSettings);
    var assets = mergeAssetsMap(p);
    var title = String(p.title || 'Rekap Kehadiran SIGMA R-2');
    var subtitle = String(p.subtitle || p.filterLabel || 'Rekapitulasi Kehadiran');
    var mode = p.mode === 'keseluruhan' ? 'keseluruhan' : 'kegiatan';
    var includeKas = !!p.includeStatusKas;
    var rows = Array.isArray(p.rows) ? p.rows : [];
    var sum = p.summary || {};

    var metaHtml = '';
    if (mode === 'kegiatan') {
      metaHtml =
        '<table class="print-meta-table print-avoid-break">' +
          '<tr><td style="width:22%;">Total Guru Aktif</td><td style="width:2%;">:</td><td style="width:24%;">' + Core.parseSheetNumber(sum.totalGuru, rows.length) + ' orang</td>' +
              '<td style="width:22%;">Hadir</td><td style="width:2%;">:</td><td><strong>' + Core.parseSheetNumber(sum.totalHadir, 0) + ' orang</strong> (' + Core.clamp(Core.parseSheetNumber(sum.persenHadir, 0), 0, 100) + '%)</td></tr>' +
          '<tr><td>Sakit / Izin</td><td>:</td><td>' + Core.parseSheetNumber(sum.totalSakit, 0) + ' Sakit / ' + Core.parseSheetNumber(sum.totalIzin, 0) + ' Izin</td>' +
              '<td>Belum / Tidak Hadir</td><td>:</td><td>' + Core.parseSheetNumber(sum.totalTanpaKeterangan, 0) + ' orang</td></tr>' +
        '</table>';
    } else {
      metaHtml =
        '<table class="print-meta-table print-avoid-break">' +
          '<tr><td style="width:24%;">Cakupan Rekap</td><td style="width:2%;">:</td><td>' + Core.escapeHtml(subtitle) + '</td></tr>' +
          '<tr><td>Jumlah Guru Tercatat</td><td>:</td><td>' + Core.parseSheetNumber(sum.totalGuru, rows.length) + ' orang</td></tr>' +
        '</table>';
    }

    var theadHtml = '';
    var tbodyHtml = '';

    if (mode === 'kegiatan') {
      theadHtml =
        '<tr>' +
          '<th style="width:6%;text-align:center;">No</th>' +
          '<th style="width:' + (includeKas ? '30%' : '36%') + ';">Nama Guru</th>' +
          '<th style="width:16%;">Jabatan</th>' +
          '<th style="width:12%;text-align:center;">Status</th>' +
          '<th style="width:12%;text-align:center;">Datang</th>' +
          '<th style="width:12%;text-align:center;">Pulang</th>' +
          (includeKas ? '<th style="width:12%;text-align:center;">Status Kas</th>' : '<th style="width:12%;">Keterangan</th>') +
        '</tr>';

      if (rows.length === 0) {
        tbodyHtml = '<tr><td colspan="7" style="text-align:center;">Belum ada data kehadiran.</td></tr>';
      } else {
        tbodyHtml = rows.map(function (r, idx) {
          var nama = String(getField(r, ['namaGelar', 'Nama_Gelar', 'nama'], '-'));
          var jab = String(getField(r, ['jabatan', 'Jabatan'], 'Anggota'));
          var st = String(getField(r, ['statusKehadiran', 'status', 'Tipe_Presensi'], '-'));
          var datang = String(getField(r, ['waktuDatang', 'datang'], '-'));
          var pulang = String(getField(r, ['waktuPulang', 'pulang'], '-'));
          var ket = String(getField(r, ['keterangan', 'Keterangan'], '-'));
          var stKas = String(getField(r, ['statusKas', 'statusKasLabel'], '-'));

          return (
            '<tr>' +
              '<td style="text-align:center;">' + (idx + 1) + '</td>' +
              '<td>' + Core.escapeHtml(nama) + '</td>' +
              '<td>' + Core.escapeHtml(jab) + '</td>' +
              '<td style="text-align:center;font-weight:700;">' + Core.escapeHtml(st) + '</td>' +
              '<td style="text-align:center;">' + Core.escapeHtml(datang) + '</td>' +
              '<td style="text-align:center;">' + Core.escapeHtml(pulang) + '</td>' +
              '<td style="text-align:' + (includeKas ? 'center' : 'left') + ';">' + Core.escapeHtml(includeKas ? stKas : ket) + '</td>' +
            '</tr>'
          );
        }).join('');
      }
    } else {
      theadHtml =
        '<tr>' +
          '<th style="width:6%;text-align:center;">No</th>' +
          '<th style="width:' + (includeKas ? '32%' : '40%') + ';">Nama Guru</th>' +
          '<th style="width:18%;">Jabatan</th>' +
          '<th style="width:10%;text-align:center;">Hadir</th>' +
          '<th style="width:9%;text-align:center;">Sakit</th>' +
          '<th style="width:9%;text-align:center;">Izin</th>' +
          '<th style="width:8%;text-align:center;">Menit</th>' +
          (includeKas ? '<th style="width:14%;text-align:center;">Status Kas</th>' : '') +
        '</tr>';

      var colCount = includeKas ? 8 : 7;
      if (rows.length === 0) {
        tbodyHtml = '<tr><td colspan="' + colCount + '" style="text-align:center;">Belum ada data rekap kehadiran.</td></tr>';
      } else {
        tbodyHtml = rows.map(function (r, idx) {
          var nama = String(getField(r, ['namaGelar', 'Nama_Gelar', 'nama'], '-'));
          var jab = String(getField(r, ['jabatan', 'Jabatan'], 'Anggota'));
          var hadir = Core.parseSheetNumber(getField(r, ['hadir', 'jumlahHadir'], 0), 0);
          var sakit = Core.parseSheetNumber(getField(r, ['sakit', 'jumlahSakit'], 0), 0);
          var izin = Core.parseSheetNumber(getField(r, ['izin', 'jumlahIzin'], 0), 0);
          var menit = Math.max(0, Core.parseSheetNumber(getField(r, ['durasiMenit', 'totalMenit'], 0), 0));
          var stKas = String(getField(r, ['statusKas', 'statusKasLabel'], '-'));

          return (
            '<tr>' +
              '<td style="text-align:center;">' + (idx + 1) + '</td>' +
              '<td>' + Core.escapeHtml(nama) + '</td>' +
              '<td>' + Core.escapeHtml(jab) + '</td>' +
              '<td style="text-align:center;font-weight:700;">' + hadir + '</td>' +
              '<td style="text-align:center;">' + sakit + '</td>' +
              '<td style="text-align:center;">' + izin + '</td>' +
              '<td style="text-align:center;">' + menit + '</td>' +
              (includeKas ? '<td style="text-align:center;">' + Core.escapeHtml(stKas) + '</td>' : '') +
            '</tr>'
          );
        }).join('');
      }
    }

    return (
      buildKopHtml(cfg, assets) +
      '<div class="print-doc-title">' + Core.escapeHtml(title.toUpperCase()) + '</div>' +
      '<div class="print-doc-subtitle">' + Core.escapeHtml(subtitle) + '</div>' +
      metaHtml +
      '<table class="print-table">' +
        '<thead>' + theadHtml + '</thead>' +
        '<tbody>' + tbodyHtml + '</tbody>' +
      '</table>' +
      buildTtdHtml('ketua_sekretaris', cfg, assets) +
      buildFooterStampHtml(title)
    );
  }

  /* ------------------------------------------------------------------------
   * 8. FALLBACK OFFLINE HTML-WORD (.doc MODE KOMPATIBILITAS)
   * ------------------------------------------------------------------------ */
  function buildOfflineWordHtmlFile(innerHtml, printSettings, title) {
    var cfg = normalizePrintSettings(printSettings);
    var paper = PAPER_DIMENSIONS[cfg.paperSize] || PAPER_DIMENSIONS.A4;
    var fontStack = cfg.printFont === 'Times New Roman'
      ? "'Times New Roman', Times, serif"
      : "Arial, Helvetica, sans-serif";

    return (
      '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
      'xmlns:w="urn:schemas-microsoft-com:office:word" ' +
      'xmlns="http://www.w3.org/TR/REC-html40">' +
      '<head><meta charset="utf-8"><title>' + Core.escapeHtml(title || 'Dokumen SIGMA R-2') + '</title>' +
      '<style>' +
        '@page Section1 {' +
        '  size: ' + paper.cssWidthMm + 'mm ' + paper.cssHeightMm + 'mm;' +
        '  margin: ' + cfg.marginTopMm + 'mm ' + cfg.marginRightMm + 'mm ' + cfg.marginBottomMm + 'mm ' + cfg.marginLeftMm + 'mm;' +
        '}' +
        'div.Section1 { page: Section1; }' +
        'body { font-family: ' + fontStack + '; font-size: ' + cfg.printFontSizePt + 'pt; color: #000000; line-height: 1.4; }' +
        '.print-kop { width: 100%; border-bottom: 3px double #000000; padding-bottom: 8px; margin-bottom: 12px; display: table; }' +
        '.print-kop-logo { width: 64px; height: 64px; object-fit: contain; }' +
        '.print-kop-text { text-align: center; }' +
        '.print-kop-line-1, .print-kop-line-2 { font-weight: bold; font-size: 11pt; }' +
        '.print-kop-line-3 { font-weight: bold; font-size: 13pt; }' +
        '.print-kop-line-4 { font-size: 9pt; font-style: italic; }' +
        '.print-doc-title { text-align: center; font-weight: bold; font-size: 12pt; text-decoration: underline; margin: 10px 0 4px 0; }' +
        '.print-doc-subtitle { text-align: center; font-size: 10pt; margin-bottom: 10px; }' +
        '.print-meta-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }' +
        '.print-meta-table td { padding: 2px 4px; vertical-align: top; }' +
        '.print-table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9.5pt; }' +
        '.print-table th, .print-table td { border: 1px solid #000000; padding: 4px 6px; vertical-align: top; }' +
        '.print-table th { background: #F1F5F9; font-weight: bold; }' +
        '.print-ttd-block { margin-top: 24px; }' +
        '.print-ttd-grid { width: 100%; display: table; }' +
        '.print-ttd-col { display: table-cell; width: 50%; text-align: center; vertical-align: top; }' +
        '.print-ttd-space { height: 72px; }' +
        '.print-ttd-space img { max-height: 68px; max-width: 170px; }' +
        '.print-ttd-name { font-weight: bold; text-decoration: underline; }' +
        '.print-footer-stamp { margin-top: 16px; border-top: 1px solid #888; padding-top: 4px; font-size: 8pt; color: #333; }' +
      '</style></head>' +
      '<body><div class="Section1">' +
        innerHtml +
        '<p style="font-size:8pt;color:#444;margin-top:6px;"><em>Mode Kompatibilitas Offline — Dibuat dalam format HTML-Word karena pustaka OOXML tidak tersedia saat offline.</em></p>' +
      '</div></body></html>'
    );
  }

  function downloadOfflineWordFallback(innerHtml, printSettings, fileNameBase, title) {
    var htmlDoc = buildOfflineWordHtmlFile(innerHtml, printSettings, title);
    var blob = new Blob(['\ufeff', htmlDoc], { type: 'application/msword;charset=utf-8' });
    Core.showToast('Pustaka OOXML offline/terblokir. Mengunduh dalam Mode Kompatibilitas Word (.doc).', 'warning', 4500);
    downloadBlobSafe(blob, fileNameBase + '_kompatibilitas.doc', {
      extension: 'doc',
      modalTitle: 'Unduh Dokumen (Mode Kompatibilitas)',
      compatibilityNotice: 'Mode Kompatibilitas Offline: berkas berformat .doc agar tetap dapat dibuka di Microsoft Word / WPS / Google Docs.'
    });
    return true;
  }

  /* ------------------------------------------------------------------------
   * 9. GENERATOR .DOCX VALID OOXML (docx@8.5.0 + Multi-CDN Fallback)
   * ------------------------------------------------------------------------ */
  function loadDocxLibrary() {
    return Core.loadExternalScriptWithFallback(DOCX_CDN_URLS, 'docx');
  }

  function noBorderCell() {
    return {
      top: { style: 'none', size: 0, color: 'FFFFFF' },
      bottom: { style: 'none', size: 0, color: 'FFFFFF' },
      left: { style: 'none', size: 0, color: 'FFFFFF' },
      right: { style: 'none', size: 0, color: 'FFFFFF' }
    };
  }

  function solidBorderCell() {
    return {
      top: { style: 'single', size: 6, color: '000000' },
      bottom: { style: 'single', size: 6, color: '000000' },
      left: { style: 'single', size: 6, color: '000000' },
      right: { style: 'single', size: 6, color: '000000' }
    };
  }

  function makeTextRun(docxLib, text, cfg, opts) {
    var o = opts || {};
    var pt = o.sizePt !== undefined ? o.sizePt : cfg.printFontSizePt;
    return new docxLib.TextRun({
      text: String(text === null || text === undefined ? '' : text),
      font: cfg.printFont,
      size: Math.round(pt * 2),
      bold: !!o.bold,
      italics: !!o.italics,
      underline: o.underline ? {} : undefined,
      color: o.color || '000000',
      strike: !!o.strike,
      break: o.breakCount || undefined
    });
  }

  function buildDocxKopElements(docxLib, cfg, logoLeftPng, logoRightPng) {
    var leftChildren = [];
    if (logoLeftPng && logoLeftPng.bytes) {
      var lScale = Math.min(62 / logoLeftPng.width, 62 / logoLeftPng.height);
      leftChildren.push(new docxLib.Paragraph({
        alignment: docxLib.AlignmentType.CENTER,
        children: [
          new docxLib.ImageRun({
            data: logoLeftPng.bytes,
            transformation: {
              width: Math.max(24, Math.round(logoLeftPng.width * lScale)),
              height: Math.max(24, Math.round(logoLeftPng.height * lScale))
            }
          })
        ]
      }));
    } else {
      leftChildren.push(new docxLib.Paragraph({ children: [] }));
    }

    var rightChildren = [];
    if (logoRightPng && logoRightPng.bytes) {
      var rScale = Math.min(62 / logoRightPng.width, 62 / logoRightPng.height);
      rightChildren.push(new docxLib.Paragraph({
        alignment: docxLib.AlignmentType.CENTER,
        children: [
          new docxLib.ImageRun({
            data: logoRightPng.bytes,
            transformation: {
              width: Math.max(24, Math.round(logoRightPng.width * rScale)),
              height: Math.max(24, Math.round(logoRightPng.height * rScale))
            }
          })
        ]
      }));
    } else {
      rightChildren.push(new docxLib.Paragraph({ children: [] }));
    }

    var centerLines = [];
    if (cfg.kopBaris1) {
      centerLines.push(new docxLib.Paragraph({
        alignment: docxLib.AlignmentType.CENTER,
        spacing: { after: 20 },
        children: [makeTextRun(docxLib, cfg.kopBaris1, cfg, { bold: true, sizePt: 11 })]
      }));
    }
    if (cfg.kopBaris2) {
      centerLines.push(new docxLib.Paragraph({
        alignment: docxLib.AlignmentType.CENTER,
        spacing: { after: 20 },
        children: [makeTextRun(docxLib, cfg.kopBaris2, cfg, { bold: true, sizePt: 14 })]
      }));
    }
    if (cfg.kopBaris3) {
      centerLines.push(new docxLib.Paragraph({
        alignment: docxLib.AlignmentType.CENTER,
        spacing: { after: 30 },
        children: [makeTextRun(docxLib, cfg.kopBaris3, cfg, { bold: true, sizePt: 14 })]
      }));
    }
    if (cfg.kopBaris4) {
      centerLines.push(new docxLib.Paragraph({
        alignment: docxLib.AlignmentType.CENTER,
        spacing: { after: 0 },
        children: [makeTextRun(docxLib, cfg.kopBaris4, cfg, { italics: true, sizePt: 10 })]
      }));
    }
    if (centerLines.length === 0) {
      centerLines.push(new docxLib.Paragraph({ children: [] }));
    }

    var kopTable = new docxLib.Table({
      width: { size: 100, type: docxLib.WidthType.PERCENTAGE },
      borders: {
        top: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        left: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        right: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        insideHorizontal: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        insideVertical: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        bottom: { style: docxLib.BorderStyle.DOUBLE, size: 18, color: '000000' }
      },
      rows: [
        new docxLib.TableRow({
          cantSplit: true,
          children: [
            new docxLib.TableCell({
              width: { size: 15, type: docxLib.WidthType.PERCENTAGE },
              verticalAlign: docxLib.VerticalAlign.CENTER,
              borders: noBorderCell(),
              margins: { bottom: 100 },
              children: leftChildren
            }),
            new docxLib.TableCell({
              width: { size: 70, type: docxLib.WidthType.PERCENTAGE },
              verticalAlign: docxLib.VerticalAlign.CENTER,
              borders: noBorderCell(),
              margins: { bottom: 100 },
              children: centerLines
            }),
            new docxLib.TableCell({
              width: { size: 15, type: docxLib.WidthType.PERCENTAGE },
              verticalAlign: docxLib.VerticalAlign.CENTER,
              borders: noBorderCell(),
              margins: { bottom: 100 },
              children: rightChildren
            })
          ]
        })
      ]
    });

    return [
      kopTable,
      new docxLib.Paragraph({ spacing: { after: 140 }, children: [] })
    ];
  }

  function buildDocxTtdTable(docxLib, rolePair, cfg, leftTtdPng, rightTtdPng, tanggalText) {
    var signers = resolveSignerPair(rolePair, cfg, {});
    var tgl = tanggalText || ('Pandeglang, ' + getTodayDateLabel());

    function makeSignerCell(signer, topLine, pngObj) {
      var children = [
        new docxLib.Paragraph({
          alignment: docxLib.AlignmentType.CENTER,
          keepNext: true,
          spacing: { after: 20 },
          children: [makeTextRun(docxLib, topLine || ' ', cfg)]
        }),
        new docxLib.Paragraph({
          alignment: docxLib.AlignmentType.CENTER,
          keepNext: true,
          spacing: { after: 60 },
          children: [makeTextRun(docxLib, signer.jabatan, cfg)]
        })
      ];

      if (signer.showTtd && pngObj && pngObj.bytes) {
        var scale = Math.min(165 / pngObj.width, 68 / pngObj.height);
        children.push(new docxLib.Paragraph({
          alignment: docxLib.AlignmentType.CENTER,
          keepNext: true,
          spacing: { before: 40, after: 40 },
          children: [
            new docxLib.ImageRun({
              data: pngObj.bytes,
              transformation: {
                width: Math.max(40, Math.round(pngObj.width * scale)),
                height: Math.max(24, Math.round(pngObj.height * scale))
              }
            })
          ]
        }));
      } else {
        // Ruang TTD kosong 24mm (~1360 twips)
        children.push(new docxLib.Paragraph({
          alignment: docxLib.AlignmentType.CENTER,
          keepNext: true,
          spacing: { before: 460, after: 460 },
          children: [makeTextRun(docxLib, ' ', cfg)]
        }));
      }

      children.push(new docxLib.Paragraph({
        alignment: docxLib.AlignmentType.CENTER,
        keepNext: true,
        spacing: { after: 20 },
        children: [makeTextRun(docxLib, signer.nama, cfg, { bold: true, underline: true })]
      }));

      children.push(new docxLib.Paragraph({
        alignment: docxLib.AlignmentType.CENTER,
        spacing: { after: 0 },
        children: [makeTextRun(docxLib, signer.nip ? ('NIP. ' + signer.nip) : ' ', cfg, { sizePt: Math.max(9, cfg.printFontSizePt - 1) })]
      }));

      return new docxLib.TableCell({
        width: { size: 50, type: docxLib.WidthType.PERCENTAGE },
        borders: noBorderCell(),
        children: children
      });
    }

    return new docxLib.Table({
      width: { size: 100, type: docxLib.WidthType.PERCENTAGE },
      borders: {
        top: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        bottom: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        left: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        right: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        insideHorizontal: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
        insideVertical: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' }
      },
      rows: [
        new docxLib.TableRow({
          cantSplit: true,
          children: [
            makeSignerCell(signers.left, signers.left.jabatanHeader, leftTtdPng),
            makeSignerCell(signers.right, tgl, rightTtdPng)
          ]
        })
      ]
    });
  }

  function buildDocxFooter(docxLib, cfg, docLabel) {
    var stamp = getPrintTimestampLabel();
    return new docxLib.Footer({
      children: [
        new docxLib.Paragraph({
          border: {
            top: { style: docxLib.BorderStyle.SINGLE, size: 4, color: '888888', space: 4 }
          },
          spacing: { before: 80, after: 0 },
          children: [
            makeTextRun(
              docxLib,
              'SIGMA R-2 (Sistem Integrasi Guru Matematika Rayon 2)' + (docLabel ? ' — ' + docLabel : '') + ' | Dicetak: ' + stamp,
              cfg,
              { sizePt: 8, italics: true, color: '444444' }
            )
          ]
        })
      ]
    });
  }

  function buildDocxDocumentShell(docxLib, cfg, children, docLabel) {
    var paper = PAPER_DIMENSIONS[cfg.paperSize] || PAPER_DIMENSIONS.A4;
    return new docxLib.Document({
      creator: 'SIGMA R-2',
      title: docLabel || 'Dokumen SIGMA R-2',
      sections: [
        {
          properties: {
            page: {
              size: {
                width: paper.twipsWidth,
                height: paper.twipsHeight
              },
              margin: {
                top: mmToTwips(cfg.marginTopMm),
                bottom: mmToTwips(cfg.marginBottomMm),
                left: mmToTwips(cfg.marginLeftMm),
                right: mmToTwips(cfg.marginRightMm)
              }
            }
          },
          footers: {
            default: buildDocxFooter(docxLib, cfg, docLabel)
          },
          children: children
        }
      ]
    });
  }

  /**
   * Konversi HTML ringkas hasil sanitizeRichHtml() menjadi array docx.Paragraph.
   */
  function parseRichHtmlToDocxParagraphs(docxLib, safeHtml, cfg) {
    var wrapper = document.createElement('div');
    wrapper.innerHTML = Core.sanitizeRichHtml(safeHtml || '');
    var paragraphs = [];

    function collectRuns(node, styleState, runsOut) {
      if (node.nodeType === 3) {
        var text = node.nodeValue || '';
        if (text) {
          runsOut.push(makeTextRun(docxLib, text, cfg, styleState));
        }
        return;
      }
      if (node.nodeType !== 1) return;
      var tag = node.tagName.toLowerCase();
      if (tag === 'br') {
        runsOut.push(new docxLib.TextRun({ text: '', break: 1 }));
        return;
      }
      var nextStyle = Object.assign({}, styleState);
      if (tag === 'b' || tag === 'strong') nextStyle.bold = true;
      if (tag === 'i' || tag === 'em') nextStyle.italics = true;
      if (tag === 'u') nextStyle.underline = true;

      for (var i = 0; i < node.childNodes.length; i++) {
        collectRuns(node.childNodes[i], nextStyle, runsOut);
      }
    }

    function walkBlock(parent) {
      var inlineBuf = [];
      function flushInline() {
        if (inlineBuf.length > 0) {
          paragraphs.push(new docxLib.Paragraph({
            alignment: docxLib.AlignmentType.JUSTIFIED,
            spacing: { after: 120, line: 276 },
            children: inlineBuf.slice()
          }));
          inlineBuf = [];
        }
      }

      for (var i = 0; i < parent.childNodes.length; i++) {
        var child = parent.childNodes[i];
        if (child.nodeType === 3) {
          var txt = child.nodeValue || '';
          if (txt.trim()) {
            inlineBuf.push(makeTextRun(docxLib, txt, cfg));
          }
        } else if (child.nodeType === 1) {
          var tag = child.tagName.toLowerCase();
          if (tag === 'p') {
            flushInline();
            var pRuns = [];
            collectRuns(child, {}, pRuns);
            paragraphs.push(new docxLib.Paragraph({
              alignment: docxLib.AlignmentType.JUSTIFIED,
              spacing: { after: 120, line: 276 },
              children: pRuns.length > 0 ? pRuns : [makeTextRun(docxLib, ' ', cfg)]
            }));
          } else if (tag === 'ul' || tag === 'ol') {
            flushInline();
            var liIndex = 0;
            for (var j = 0; j < child.childNodes.length; j++) {
              var li = child.childNodes[j];
              if (li.nodeType === 1 && li.tagName.toLowerCase() === 'li') {
                liIndex++;
                var prefix = tag === 'ol' ? (liIndex + '. ') : '• ';
                var liRuns = [makeTextRun(docxLib, prefix, cfg)];
                collectRuns(li, {}, liRuns);
                paragraphs.push(new docxLib.Paragraph({
                  alignment: docxLib.AlignmentType.JUSTIFIED,
                  indent: { left: 360, hanging: 180 },
                  spacing: { after: 80, line: 276 },
                  children: liRuns
                }));
              }
            }
          } else {
            collectRuns(child, {}, inlineBuf);
          }
        }
      }
      flushInline();
    }

    walkBlock(wrapper);
    if (paragraphs.length === 0) {
      paragraphs.push(new docxLib.Paragraph({
        spacing: { after: 120 },
        children: [makeTextRun(docxLib, '(Tidak ada isi teks)', cfg, { italics: true })]
      }));
    }
    return paragraphs;
  }

  function makeMetaRow(docxLib, cfg, label, value, rightText) {
    var cells = [
      new docxLib.TableCell({
        width: { size: 22, type: docxLib.WidthType.PERCENTAGE },
        borders: noBorderCell(),
        children: [new docxLib.Paragraph({ spacing: { after: 40 }, children: [makeTextRun(docxLib, label, cfg)] })]
      }),
      new docxLib.TableCell({
        width: { size: 3, type: docxLib.WidthType.PERCENTAGE },
        borders: noBorderCell(),
        children: [new docxLib.Paragraph({ spacing: { after: 40 }, children: [makeTextRun(docxLib, ':', cfg)] })]
      })
    ];

    if (rightText !== undefined) {
      cells.push(new docxLib.TableCell({
        width: { size: 43, type: docxLib.WidthType.PERCENTAGE },
        borders: noBorderCell(),
        children: [new docxLib.Paragraph({ spacing: { after: 40 }, children: [makeTextRun(docxLib, value, cfg)] })]
      }));
      cells.push(new docxLib.TableCell({
        width: { size: 32, type: docxLib.WidthType.PERCENTAGE },
        borders: noBorderCell(),
        children: [new docxLib.Paragraph({ alignment: docxLib.AlignmentType.RIGHT, spacing: { after: 40 }, children: [makeTextRun(docxLib, rightText, cfg)] })]
      }));
    } else {
      cells.push(new docxLib.TableCell({
        width: { size: 75, type: docxLib.WidthType.PERCENTAGE },
        columnSpan: 2,
        borders: noBorderCell(),
        children: [new docxLib.Paragraph({ spacing: { after: 40 }, children: [makeTextRun(docxLib, value, cfg)] })]
      }));
    }

    return new docxLib.TableRow({ cantSplit: true, children: cells });
  }

  function makeDataCell(docxLib, text, cfg, opts) {
    var o = opts || {};
    var align = docxLib.AlignmentType.LEFT;
    if (o.align === 'center') align = docxLib.AlignmentType.CENTER;
    else if (o.align === 'right') align = docxLib.AlignmentType.RIGHT;

    var cellOpts = {
      borders: solidBorderCell(),
      verticalAlign: docxLib.VerticalAlign.CENTER,
      margins: { top: 60, bottom: 60, left: 80, right: 80 },
      children: [
        new docxLib.Paragraph({
          alignment: align,
          spacing: { after: 0 },
          children: [
            makeTextRun(docxLib, text, cfg, {
              sizePt: o.sizePt !== undefined ? o.sizePt : Math.max(9, cfg.printFontSizePt - 1.5),
              bold: !!o.bold,
              strike: !!o.strike,
              color: o.color || '000000'
            })
          ]
        })
      ]
    };

    if (o.widthPct) {
      cellOpts.width = { size: o.widthPct, type: docxLib.WidthType.PERCENTAGE };
    }
    if (o.colSpan && o.colSpan > 1) {
      cellOpts.columnSpan = o.colSpan;
    }
    if (o.shading) {
      cellOpts.shading = { fill: o.shading };
    }
    return new docxLib.TableCell(cellOpts);
  }

  function prepareDocAssetsPng(rolePair, cfg, assetsMap) {
    var logoLeftSrc = Core.getAssetOrDefault(assetsMap, 'logoPemkab');
    var logoRightSrc = Core.getAssetOrDefault(assetsMap, 'logoSigma');
    assetsMap = mergeAssets(assetsMap);
    var ttdLeftSrc = (cfg.showTtdKetua && assetsMap && assetsMap.ttdKetua) ? assetsMap.ttdKetua : '';
    var ttdRightSrc = rolePair === 'ketua_bendahara'
      ? ((cfg.showTtdBendahara && assetsMap && assetsMap.ttdBendahara) ? assetsMap.ttdBendahara : '')
      : ((cfg.showTtdSekretaris && assetsMap && assetsMap.ttdSekretaris) ? assetsMap.ttdSekretaris : '');

    return Promise.all([
      rasterizeImageToPng(logoLeftSrc, 220, 220),
      rasterizeImageToPng(logoRightSrc, 220, 220),
      ttdLeftSrc ? rasterizeImageToPng(ttdLeftSrc, 420, 180) : Promise.resolve(null),
      ttdRightSrc ? rasterizeImageToPng(ttdRightSrc, 420, 180) : Promise.resolve(null)
    ]).then(function (arr) {
      return {
        logoLeft: arr[0],
        logoRight: arr[1],
        ttdLeft: arr[2],
        ttdRight: arr[3]
      };
    });
  }

  /* ------------------------------------------------------------------------
   * 10. API PUBLIK 4 DOKUMEN RESMI: PRINT PDF & DOWNLOAD DOCX
   * ------------------------------------------------------------------------ */

  /* --- 10A. SURAT --- */
  function printSurat(payload) {
    var html = buildSuratHtml(payload);
    var settings = (payload && (payload.settings || payload.printSettings)) || {};
    return printHtmlDocument(html, settings);
  }

  function downloadSuratDocx(payload) {
    var p = payload || {};
    var surat = p.surat || {};
    var cfg = normalizePrintSettings(p.settings || p.printSettings);
    var assets = mergeAssetsMap(p);
    var jenis = String(getField(surat, ['Jenis_Surat', 'jenisSurat'], 'KELUAR')).toUpperCase();
    var nomor = String(getField(surat, ['Nomor_Surat', 'nomorSurat'], 'Surat'));
    var perihal = String(getField(surat, ['Perihal', 'perihal'], '-'));
    var tglRaw = String(getField(surat, ['Tanggal_Surat', 'tanggalSurat'], ''));
    var tglLabel = tglRaw ? Core.formatTanggalWIB(tglRaw, { withDay: false, withTime: false }) : getTodayDateLabel();
    var tujuan = String(getField(surat, ['Tujuan_Pengirim', 'tujuanPengirim'], '-'));
    var status = String(getField(surat, ['Status_Surat', 'statusSurat'], 'AKTIF')).toUpperCase();
    var isiHtml = String(getField(surat, ['Isi_Ringkas_HTML', 'isiRingkasHtml', 'isiHtml'], ''));
    var fileBase = Core.sanitizeFileName('Surat_' + nomor + '_' + perihal).slice(0, 80);

    return loadDocxLibrary()
      .then(function (docxLib) {
        return prepareDocAssetsPng('ketua_sekretaris', cfg, assets).then(function (pngs) {
          var children = [];
          children = children.concat(buildDocxKopElements(docxLib, cfg, pngs.logoLeft, pngs.logoRight));

          if (status === 'VOID') {
            children.push(new docxLib.Paragraph({
              alignment: docxLib.AlignmentType.CENTER,
              spacing: { after: 120 },
              children: [makeTextRun(docxLib, 'DOKUMEN INI BERSTATUS DIBATALKAN (VOID)', cfg, { bold: true })]
            }));
          }

          children.push(new docxLib.Paragraph({
            alignment: docxLib.AlignmentType.CENTER,
            spacing: { after: 140 },
            children: [makeTextRun(docxLib, jenis === 'MASUK' ? 'ARSIP SURAT MASUK' : 'SURAT RESMI', cfg, { bold: true, underline: true, sizePt: cfg.printFontSizePt + 1 })]
          }));

          children.push(new docxLib.Table({
            width: { size: 100, type: docxLib.WidthType.PERCENTAGE },
            borders: {
              top: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              bottom: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              left: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              right: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              insideHorizontal: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              insideVertical: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' }
            },
            rows: [
              makeMetaRow(docxLib, cfg, 'Nomor', nomor, 'Pandeglang, ' + tglLabel),
              makeMetaRow(docxLib, cfg, 'Jenis Surat', jenis === 'MASUK' ? 'Surat Masuk' : 'Surat Keluar'),
              makeMetaRow(docxLib, cfg, 'Perihal', perihal),
              makeMetaRow(docxLib, cfg, jenis === 'MASUK' ? 'Pengirim' : 'Kepada Yth.', tujuan)
            ]
          }));

          children.push(new docxLib.Paragraph({ spacing: { after: 120 }, children: [] }));
          children = children.concat(parseRichHtmlToDocxParagraphs(docxLib, isiHtml, cfg));
          children.push(new docxLib.Paragraph({ spacing: { after: 220 }, children: [] }));
          children.push(buildDocxTtdTable(docxLib, 'ketua_sekretaris', cfg, pngs.ttdLeft, pngs.ttdRight, 'Pandeglang, ' + tglLabel));

          var doc = buildDocxDocumentShell(docxLib, cfg, children, 'Surat ' + nomor);
          return docxLib.Packer.toBlob(doc).then(function (blob) {
            downloadBlobSafe(blob, fileBase + '.docx', { extension: 'docx', modalTitle: 'Unduh Surat (.docx)' });
            Core.showToast('Berkas Surat .docx berhasil dibuat.', 'success');
            return true;
          });
        });
      })
      .catch(function () {
        return downloadOfflineWordFallback(buildSuratHtml(p), cfg, fileBase, 'Surat ' + nomor);
      });
  }

  /* --- 10B. NOTULENSI --- */
  function printNotulensi(payload) {
    var html = buildNotulensiHtml(payload);
    var settings = (payload && (payload.settings || payload.printSettings)) || {};
    return printHtmlDocument(html, settings);
  }

  function downloadNotulensiDocx(payload) {
    var p = payload || {};
    var notulensi = p.notulensi || {};
    var cfg = normalizePrintSettings(p.settings || p.printSettings);
    var assets = mergeAssetsMap(p);
    var judul = String(getField(notulensi, ['Judul', 'judul'], 'Notulensi Rapat'));
    var tglRaw = String(getField(notulensi, ['Tanggal_WIB', 'tanggalWIB', 'tanggal'], ''));
    var tglLabel = tglRaw ? Core.formatTanggalWIB(tglRaw, { withDay: true, withTime: tglRaw.length > 10 }) : getTodayDateLabel();
    var tglTtd = tglRaw ? Core.formatTanggalWIB(tglRaw.slice(0, 10), { withDay: false, withTime: false }) : getTodayDateLabel();
    var pimpinan = String(getField(notulensi, ['Pimpinan_Rapat', 'pimpinanRapat'], '-'));
    var status = String(getField(notulensi, ['Status_Notulensi', 'statusNotulensi'], 'AKTIF')).toUpperCase();
    var isi = String(getField(notulensi, ['Isi_Notulensi', 'isiNotulensi'], ''));
    var kegNama = String(p.kegiatanNama || getField(notulensi, ['Nama_Kegiatan', 'kegiatanNama'], '-'));
    var kegTempat = String(p.kegiatanTempat || getField(notulensi, ['Tempat', 'kegiatanTempat'], ''));
    var fileBase = Core.sanitizeFileName('Notulensi_' + judul).slice(0, 80);

    return loadDocxLibrary()
      .then(function (docxLib) {
        return prepareDocAssetsPng('ketua_sekretaris', cfg, assets).then(function (pngs) {
          var children = [];
          children = children.concat(buildDocxKopElements(docxLib, cfg, pngs.logoLeft, pngs.logoRight));

          if (status === 'VOID') {
            children.push(new docxLib.Paragraph({
              alignment: docxLib.AlignmentType.CENTER,
              spacing: { after: 120 },
              children: [makeTextRun(docxLib, 'NOTULENSI INI BERSTATUS DIBATALKAN (VOID)', cfg, { bold: true })]
            }));
          }

          children.push(new docxLib.Paragraph({
            alignment: docxLib.AlignmentType.CENTER,
            spacing: { after: 60 },
            children: [makeTextRun(docxLib, 'NOTULENSI RAPAT / KEGIATAN', cfg, { bold: true, underline: true, sizePt: cfg.printFontSizePt + 1 })]
          }));
          children.push(new docxLib.Paragraph({
            alignment: docxLib.AlignmentType.CENTER,
            spacing: { after: 140 },
            children: [makeTextRun(docxLib, judul, cfg, { bold: true })]
          }));

          var metaRows = [
            makeMetaRow(docxLib, cfg, 'Kegiatan Terkait', kegNama),
            makeMetaRow(docxLib, cfg, 'Hari / Tanggal', tglLabel)
          ];
          if (kegTempat) {
            metaRows.push(makeMetaRow(docxLib, cfg, 'Tempat', kegTempat));
          }
          metaRows.push(makeMetaRow(docxLib, cfg, 'Pimpinan Rapat', pimpinan));

          children.push(new docxLib.Table({
            width: { size: 100, type: docxLib.WidthType.PERCENTAGE },
            borders: {
              top: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              bottom: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              left: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              right: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              insideHorizontal: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              insideVertical: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' }
            },
            rows: metaRows
          }));

          children.push(new docxLib.Paragraph({
            spacing: { before: 160, after: 80 },
            children: [makeTextRun(docxLib, 'Ringkasan Pembahasan & Keputusan:', cfg, { bold: true, underline: true })]
          }));

          var textBlocks = String(isi || '(Tidak ada catatan isi notulensi)').trim().split(/\r?\n/);
          for (var b = 0; b < textBlocks.length; b++) {
            children.push(new docxLib.Paragraph({
              alignment: docxLib.AlignmentType.JUSTIFIED,
              spacing: { after: 80, line: 276 },
              children: [makeTextRun(docxLib, textBlocks[b] || ' ', cfg)]
            }));
          }

          children.push(new docxLib.Paragraph({ spacing: { after: 220 }, children: [] }));
          children.push(buildDocxTtdTable(docxLib, 'ketua_sekretaris', cfg, pngs.ttdLeft, pngs.ttdRight, 'Pandeglang, ' + tglTtd));

          var doc = buildDocxDocumentShell(docxLib, cfg, children, 'Notulensi ' + judul);
          return docxLib.Packer.toBlob(doc).then(function (blob) {
            downloadBlobSafe(blob, fileBase + '.docx', { extension: 'docx', modalTitle: 'Unduh Notulensi (.docx)' });
            Core.showToast('Berkas Notulensi .docx berhasil dibuat.', 'success');
            return true;
          });
        });
      })
      .catch(function () {
        return downloadOfflineWordFallback(buildNotulensiHtml(p), cfg, fileBase, 'Notulensi ' + judul);
      });
  }

  /* --- 10C. REKAP KEUANGAN --- */
  function printRekapKeuangan(payload) {
    var html = buildRekapKeuanganHtml(payload);
    var settings = (payload && (payload.settings || payload.printSettings)) || {};
    return printHtmlDocument(html, settings);
  }

  function downloadRekapKeuanganDocx(payload) {
    var p = payload || {};
    var cfg = normalizePrintSettings(p.settings || p.printSettings);
    var assets = mergeAssetsMap(p);
    var title = String(p.title || 'Rekap Keuangan SIGMA R-2');
    var subtitle = String(p.subtitle || p.filterLabel || 'Seluruh Periode Aktif');
    var rows = Array.isArray(p.rows) ? p.rows : [];
    var kegMap = p.kegiatanMap || {};

    var totalMasuk = 0;
    var totalKeluar = 0;
    var totalIuranMasuk = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (String(getField(r, ['Status', 'status'], 'AKTIF')).toUpperCase() !== 'AKTIF') continue;
      var nom = Core.parseSheetNumber(getField(r, ['Nominal', 'nominal'], 0), 0);
      var jns = String(getField(r, ['Jenis', 'jenis'], '')).toUpperCase();
      if (jns === 'MASUK') {
        totalMasuk += nom;
        if (Core.toBool(getField(r, ['Is_Iuran_Kas', 'isIuranKas'], false))) totalIuranMasuk += nom;
      } else if (jns === 'KELUAR') {
        totalKeluar += nom;
      }
    }

    var sum = p.summary || {};
    var dispMasuk = sum.totalMasuk !== undefined ? Core.parseSheetNumber(sum.totalMasuk, totalMasuk) : totalMasuk;
    var dispKeluar = sum.totalKeluar !== undefined ? Core.parseSheetNumber(sum.totalKeluar, totalKeluar) : totalKeluar;
    var dispSaldo = sum.saldoGlobal !== undefined ? Core.parseSheetNumber(sum.saldoGlobal, dispMasuk - dispKeluar) : (dispMasuk - dispKeluar);
    var dispIuran = sum.totalIuranMasuk !== undefined ? Core.parseSheetNumber(sum.totalIuranMasuk, totalIuranMasuk) : totalIuranMasuk;

    var fileBase = Core.sanitizeFileName('Rekap_Keuangan_SIGMA_R2_' + Core.getWibNowParts().dateStr);

    return loadDocxLibrary()
      .then(function (docxLib) {
        return prepareDocAssetsPng('ketua_bendahara', cfg, assets).then(function (pngs) {
          var children = [];
          children = children.concat(buildDocxKopElements(docxLib, cfg, pngs.logoLeft, pngs.logoRight));

          children.push(new docxLib.Paragraph({
            alignment: docxLib.AlignmentType.CENTER,
            spacing: { after: 40 },
            children: [makeTextRun(docxLib, title.toUpperCase(), cfg, { bold: true, underline: true, sizePt: cfg.printFontSizePt + 1 })]
          }));
          children.push(new docxLib.Paragraph({
            alignment: docxLib.AlignmentType.CENTER,
            spacing: { after: 140 },
            children: [makeTextRun(docxLib, subtitle, cfg, { sizePt: Math.max(9.5, cfg.printFontSizePt - 0.5) })]
          }));

          children.push(new docxLib.Table({
            width: { size: 100, type: docxLib.WidthType.PERCENTAGE },
            borders: {
              top: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              bottom: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              left: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              right: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              insideHorizontal: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              insideVertical: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' }
            },
            rows: [
              makeMetaRow(docxLib, cfg, 'Total Pemasukan', Core.formatRupiah(dispMasuk), 'Iuran Kas: ' + Core.formatRupiah(dispIuran)),
              makeMetaRow(docxLib, cfg, 'Total Pengeluaran', Core.formatRupiah(dispKeluar), 'Saldo Akhir: ' + Core.formatRupiah(dispSaldo))
            ]
          }));

          children.push(new docxLib.Paragraph({ spacing: { after: 100 }, children: [] }));

          var tableRows = [
            new docxLib.TableRow({
              tableHeader: true,
              cantSplit: true,
              children: [
                makeDataCell(docxLib, 'No', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 5 }),
                makeDataCell(docxLib, 'Waktu (WIB)', cfg, { bold: true, shading: 'F1F5F9', widthPct: 17 }),
                makeDataCell(docxLib, 'Kategori / Kegiatan', cfg, { bold: true, shading: 'F1F5F9', widthPct: 20 }),
                makeDataCell(docxLib, 'Keterangan', cfg, { bold: true, shading: 'F1F5F9', widthPct: 22 }),
                makeDataCell(docxLib, 'Jenis', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 10 }),
                makeDataCell(docxLib, 'Masuk', cfg, { bold: true, align: 'right', shading: 'F1F5F9', widthPct: 13 }),
                makeDataCell(docxLib, 'Keluar', cfg, { bold: true, align: 'right', shading: 'F1F5F9', widthPct: 13 })
              ]
            })
          ];

          if (rows.length === 0) {
            tableRows.push(new docxLib.TableRow({
              children: [makeDataCell(docxLib, 'Tidak ada data transaksi pada filter ini.', cfg, { colSpan: 7, align: 'center' })]
            }));
          } else {
            for (var idx = 0; idx < rows.length; idx++) {
              var tx = rows[idx];
              var waktu = Core.formatTanggalWIB(getField(tx, ['Waktu_WIB', 'waktuWIB'], ''), { shortMonth: true, withTime: true });
              var kat = String(getField(tx, ['Kategori', 'kategori'], '-'));
              var idKeg = String(getField(tx, ['ID_Kegiatan', 'idKegiatan'], ''));
              var kegLabel = (idKeg && kegMap[idKeg]) ? (' (' + kegMap[idKeg] + ')') : '';
              var ket = String(getField(tx, ['Keterangan', 'keterangan'], '-'));
              var jenis = String(getField(tx, ['Jenis', 'jenis'], '')).toUpperCase();
              var status = String(getField(tx, ['Status', 'status'], 'AKTIF')).toUpperCase();
              var nominal = Core.parseSheetNumber(getField(tx, ['Nominal', 'nominal'], 0), 0);
              var isVoid = status === 'VOID';

              tableRows.push(new docxLib.TableRow({
                cantSplit: true,
                children: [
                  makeDataCell(docxLib, String(idx + 1), cfg, { align: 'center', strike: isVoid }),
                  makeDataCell(docxLib, waktu, cfg, { strike: isVoid }),
                  makeDataCell(docxLib, kat + kegLabel, cfg, { strike: isVoid }),
                  makeDataCell(docxLib, ket, cfg, { strike: isVoid }),
                  makeDataCell(docxLib, jenis + (isVoid ? ' (VOID)' : ''), cfg, { align: 'center', strike: isVoid }),
                  makeDataCell(docxLib, jenis === 'MASUK' ? Core.formatRupiah(nominal) : '-', cfg, { align: 'right', strike: isVoid }),
                  makeDataCell(docxLib, jenis === 'KELUAR' ? Core.formatRupiah(nominal) : '-', cfg, { align: 'right', strike: isVoid })
                ]
              }));
            }
          }

          tableRows.push(new docxLib.TableRow({
            cantSplit: true,
            children: [
              makeDataCell(docxLib, 'TOTAL AKTIF', cfg, { colSpan: 5, align: 'right', bold: true, shading: 'F8FAFC' }),
              makeDataCell(docxLib, Core.formatRupiah(dispMasuk), cfg, { align: 'right', bold: true, shading: 'F8FAFC' }),
              makeDataCell(docxLib, Core.formatRupiah(dispKeluar), cfg, { align: 'right', bold: true, shading: 'F8FAFC' })
            ]
          }));
          tableRows.push(new docxLib.TableRow({
            cantSplit: true,
            children: [
              makeDataCell(docxLib, 'SALDO AKHIR', cfg, { colSpan: 5, align: 'right', bold: true, shading: 'F1F5F9' }),
              makeDataCell(docxLib, Core.formatRupiah(dispSaldo), cfg, { colSpan: 2, align: 'right', bold: true, shading: 'F1F5F9' })
            ]
          }));

          children.push(new docxLib.Table({
            width: { size: 100, type: docxLib.WidthType.PERCENTAGE },
            rows: tableRows
          }));

          children.push(new docxLib.Paragraph({ spacing: { after: 220 }, children: [] }));
          children.push(buildDocxTtdTable(docxLib, 'ketua_bendahara', cfg, pngs.ttdLeft, pngs.ttdRight));

          var doc = buildDocxDocumentShell(docxLib, cfg, children, title);
          return docxLib.Packer.toBlob(doc).then(function (blob) {
            downloadBlobSafe(blob, fileBase + '.docx', { extension: 'docx', modalTitle: 'Unduh Rekap Keuangan (.docx)' });
            Core.showToast('Berkas Rekap Keuangan .docx berhasil dibuat.', 'success');
            return true;
          });
        });
      })
      .catch(function () {
        return downloadOfflineWordFallback(buildRekapKeuanganHtml(p), cfg, fileBase, title);
      });
  }

  /* --- 10D. REKAP KEHADIRAN --- */
  function printRekapKehadiran(payload) {
    var html = buildRekapKehadiranHtml(payload);
    var settings = (payload && (payload.settings || payload.printSettings)) || {};
    return printHtmlDocument(html, settings);
  }

  function downloadRekapKehadiranDocx(payload) {
    var p = payload || {};
    var cfg = normalizePrintSettings(p.settings || p.printSettings);
    var assets = mergeAssetsMap(p);
    var title = String(p.title || 'Rekap Kehadiran SIGMA R-2');
    var subtitle = String(p.subtitle || p.filterLabel || 'Rekapitulasi Kehadiran');
    var mode = p.mode === 'keseluruhan' ? 'keseluruhan' : 'kegiatan';
    var includeKas = !!p.includeStatusKas;
    var rows = Array.isArray(p.rows) ? p.rows : [];
    var sum = p.summary || {};
    var fileBase = Core.sanitizeFileName('Rekap_Kehadiran_SIGMA_R2_' + Core.getWibNowParts().dateStr);

    return loadDocxLibrary()
      .then(function (docxLib) {
        return prepareDocAssetsPng('ketua_sekretaris', cfg, assets).then(function (pngs) {
          var children = [];
          children = children.concat(buildDocxKopElements(docxLib, cfg, pngs.logoLeft, pngs.logoRight));

          children.push(new docxLib.Paragraph({
            alignment: docxLib.AlignmentType.CENTER,
            spacing: { after: 40 },
            children: [makeTextRun(docxLib, title.toUpperCase(), cfg, { bold: true, underline: true, sizePt: cfg.printFontSizePt + 1 })]
          }));
          children.push(new docxLib.Paragraph({
            alignment: docxLib.AlignmentType.CENTER,
            spacing: { after: 140 },
            children: [makeTextRun(docxLib, subtitle, cfg, { sizePt: Math.max(9.5, cfg.printFontSizePt - 0.5) })]
          }));

          var metaRows = mode === 'kegiatan'
            ? [
                makeMetaRow(
                  docxLib,
                  cfg,
                  'Total Guru Aktif',
                  Core.parseSheetNumber(sum.totalGuru, rows.length) + ' orang',
                  'Hadir: ' + Core.parseSheetNumber(sum.totalHadir, 0) + ' (' + Core.clamp(Core.parseSheetNumber(sum.persenHadir, 0), 0, 100) + '%)'
                ),
                makeMetaRow(
                  docxLib,
                  cfg,
                  'Sakit / Izin',
                  Core.parseSheetNumber(sum.totalSakit, 0) + ' Sakit / ' + Core.parseSheetNumber(sum.totalIzin, 0) + ' Izin',
                  'Tidak Hadir: ' + Core.parseSheetNumber(sum.totalTanpaKeterangan, 0) + ' orang'
                )
              ]
            : [
                makeMetaRow(docxLib, cfg, 'Cakupan Rekap', subtitle),
                makeMetaRow(docxLib, cfg, 'Jumlah Guru', Core.parseSheetNumber(sum.totalGuru, rows.length) + ' orang')
              ];

          children.push(new docxLib.Table({
            width: { size: 100, type: docxLib.WidthType.PERCENTAGE },
            borders: {
              top: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              bottom: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              left: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              right: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              insideHorizontal: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              insideVertical: { style: docxLib.BorderStyle.NONE, size: 0, color: 'FFFFFF' }
            },
            rows: metaRows
          }));

          children.push(new docxLib.Paragraph({ spacing: { after: 100 }, children: [] }));

          var tableRows = [];
          if (mode === 'kegiatan') {
            tableRows.push(new docxLib.TableRow({
              tableHeader: true,
              cantSplit: true,
              children: [
                makeDataCell(docxLib, 'No', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 6 }),
                makeDataCell(docxLib, 'Nama Guru', cfg, { bold: true, shading: 'F1F5F9', widthPct: includeKas ? 30 : 36 }),
                makeDataCell(docxLib, 'Jabatan', cfg, { bold: true, shading: 'F1F5F9', widthPct: 16 }),
                makeDataCell(docxLib, 'Status', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 12 }),
                makeDataCell(docxLib, 'Datang', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 12 }),
                makeDataCell(docxLib, 'Pulang', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 12 }),
                makeDataCell(docxLib, includeKas ? 'Status Kas' : 'Keterangan', cfg, { bold: true, align: includeKas ? 'center' : 'left', shading: 'F1F5F9', widthPct: 12 })
              ]
            }));

            if (rows.length === 0) {
              tableRows.push(new docxLib.TableRow({
                children: [makeDataCell(docxLib, 'Belum ada data kehadiran.', cfg, { colSpan: 7, align: 'center' })]
              }));
            } else {
              for (var k = 0; k < rows.length; k++) {
                var r = rows[k];
                tableRows.push(new docxLib.TableRow({
                  cantSplit: true,
                  children: [
                    makeDataCell(docxLib, String(k + 1), cfg, { align: 'center' }),
                    makeDataCell(docxLib, String(getField(r, ['namaGelar', 'Nama_Gelar', 'nama'], '-')), cfg),
                    makeDataCell(docxLib, String(getField(r, ['jabatan', 'Jabatan'], 'Anggota')), cfg),
                    makeDataCell(docxLib, String(getField(r, ['statusKehadiran', 'status', 'Tipe_Presensi'], '-')), cfg, { align: 'center', bold: true }),
                    makeDataCell(docxLib, String(getField(r, ['waktuDatang', 'datang'], '-')), cfg, { align: 'center' }),
                    makeDataCell(docxLib, String(getField(r, ['waktuPulang', 'pulang'], '-')), cfg, { align: 'center' }),
                    makeDataCell(
                      docxLib,
                      String(includeKas ? getField(r, ['statusKas', 'statusKasLabel'], '-') : getField(r, ['keterangan', 'Keterangan'], '-')),
                      cfg,
                      { align: includeKas ? 'center' : 'left' }
                    )
                  ]
                }));
              }
            }
          } else {
            var headerCells = [
              makeDataCell(docxLib, 'No', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 6 }),
              makeDataCell(docxLib, 'Nama Guru', cfg, { bold: true, shading: 'F1F5F9', widthPct: includeKas ? 32 : 40 }),
              makeDataCell(docxLib, 'Jabatan', cfg, { bold: true, shading: 'F1F5F9', widthPct: 18 }),
              makeDataCell(docxLib, 'Hadir', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 10 }),
              makeDataCell(docxLib, 'Sakit', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 9 }),
              makeDataCell(docxLib, 'Izin', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 9 }),
              makeDataCell(docxLib, 'Menit', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 8 })
            ];
            if (includeKas) {
              headerCells.push(makeDataCell(docxLib, 'Status Kas', cfg, { bold: true, align: 'center', shading: 'F1F5F9', widthPct: 14 }));
            }
            tableRows.push(new docxLib.TableRow({ tableHeader: true, cantSplit: true, children: headerCells }));

            if (rows.length === 0) {
              tableRows.push(new docxLib.TableRow({
                children: [makeDataCell(docxLib, 'Belum ada data rekap kehadiran.', cfg, { colSpan: includeKas ? 8 : 7, align: 'center' })]
              }));
            } else {
              for (var m = 0; m < rows.length; m++) {
                var row = rows[m];
                var rowCells = [
                  makeDataCell(docxLib, String(m + 1), cfg, { align: 'center' }),
                  makeDataCell(docxLib, String(getField(row, ['namaGelar', 'Nama_Gelar', 'nama'], '-')), cfg),
                  makeDataCell(docxLib, String(getField(row, ['jabatan', 'Jabatan'], 'Anggota')), cfg),
                  makeDataCell(docxLib, String(Core.parseSheetNumber(getField(row, ['hadir', 'jumlahHadir'], 0), 0)), cfg, { align: 'center', bold: true }),
                  makeDataCell(docxLib, String(Core.parseSheetNumber(getField(row, ['sakit', 'jumlahSakit'], 0), 0)), cfg, { align: 'center' }),
                  makeDataCell(docxLib, String(Core.parseSheetNumber(getField(row, ['izin', 'jumlahIzin'], 0), 0)), cfg, { align: 'center' }),
                  makeDataCell(docxLib, String(Math.max(0, Core.parseSheetNumber(getField(row, ['durasiMenit', 'totalMenit'], 0), 0))), cfg, { align: 'center' })
                ];
                if (includeKas) {
                  rowCells.push(makeDataCell(docxLib, String(getField(row, ['statusKas', 'statusKasLabel'], '-')), cfg, { align: 'center' }));
                }
                tableRows.push(new docxLib.TableRow({ cantSplit: true, children: rowCells }));
              }
            }
          }

          children.push(new docxLib.Table({
            width: { size: 100, type: docxLib.WidthType.PERCENTAGE },
            rows: tableRows
          }));

          children.push(new docxLib.Paragraph({ spacing: { after: 220 }, children: [] }));
          children.push(buildDocxTtdTable(docxLib, 'ketua_sekretaris', cfg, pngs.ttdLeft, pngs.ttdRight));

          var doc = buildDocxDocumentShell(docxLib, cfg, children, title);
          return docxLib.Packer.toBlob(doc).then(function (blob) {
            downloadBlobSafe(blob, fileBase + '.docx', { extension: 'docx', modalTitle: 'Unduh Rekap Kehadiran (.docx)' });
            Core.showToast('Berkas Rekap Kehadiran .docx berhasil dibuat.', 'success');
            return true;
          });
        });
      })
      .catch(function () {
        return downloadOfflineWordFallback(buildRekapKehadiranHtml(p), cfg, fileBase, title);
      });
  }

  /* ------------------------------------------------------------------------
   * 11. EKSPOR GLOBAL window.AppExportDoc
   * ------------------------------------------------------------------------ */
  global.AppExportDoc = {
    applyPrintPageConfig: applyPrintPageConfig,
    imageToPngBytes: imageToPngBytes,
    loadDocxLibrary: loadDocxLibrary,
    printHtmlDocument: printHtmlDocument,
    buildKopHtml: buildKopHtml,
    buildTtdHtml: buildTtdHtml,
    buildFooterStampHtml: buildFooterStampHtml,
    printSurat: printSurat,
    downloadSuratDocx: downloadSuratDocx,
    printNotulensi: printNotulensi,
    downloadNotulensiDocx: downloadNotulensiDocx,
    printRekapKeuangan: printRekapKeuangan,
    downloadRekapKeuanganDocx: downloadRekapKeuanganDocx,
    printRekapKehadiran: printRekapKehadiran,
    downloadRekapKehadiranDocx: downloadRekapKehadiranDocx
  };
})(window);
