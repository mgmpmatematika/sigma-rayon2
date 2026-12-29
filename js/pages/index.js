/* ==========================================================================
 * SIGMA R-2 — Pengendali Halaman Beranda (index.html)
 * Kontrak: window.AppCore (js/core.js) & window.AppLayout (js/layout.js)
 * Fitur:
 * - Shell 100dvh + auto .allow-scroll saat banner aktif / viewport pendek
 * - Hero Maskot + Ucapan/Tanggal WIB (getWibNowParts + clockOffsetMs)
 * - Kartu Info Kegiatan (Judul saja) -> Modal 3-State Countdown Timer
 * - Penguncian 5 Modul saat SYSTEM_ACTIVATED = FALSE
 * - Bottom Nav 5 Slot (Mobile) & Dark Navy Sidebar (Desktop) + Versi
 * ========================================================================== */

(function (global) {
  'use strict';

  var MODAL_KEGIATAN_ID = 'modal-home-kegiatan';
  var LOCKED_TOAST_MSG = 'Sistem belum diaktifkan oleh Ketua di menu Pengaturan';

  var state = {
    systemActivated: true,
    hasServerStatus: false,
    publicAssets: {},
    kegiatanList: [],
    featuredKegiatan: null,
    isSyncing: false,
    heroClockTimerId: null,
    modalCountdownTimerId: null
  };

  function Core() { return global.AppCore; }
  function Layout() { return global.AppLayout; }

  /* ------------------------------------------------------------------------
   * 1. HELPER NORMALISASI KEGIATAN & 3-STATE COUNTDOWN DETERMINISTIK
   * ------------------------------------------------------------------------ */
  function getField(obj, keys, fallback) {
    if (!obj || typeof obj !== 'object') return fallback !== undefined ? fallback : '';
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null && String(v).trim() !== '') return v;
    }
    return fallback !== undefined ? fallback : '';
  }

  function pad2(n) {
    var num = Math.max(0, Math.floor(Number(n) || 0));
    return num < 10 ? '0' + num : String(num);
  }

  function getSyncedNowMs() {
    var c = Core();
    var offset = (c && typeof c.getClockOffsetMs === 'function') ? Number(c.getClockOffsetMs() || 0) : 0;
    return Date.now() + offset;
  }

  function normalizeKegiatan(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var c = Core();
    var status = String(getField(raw, ['Status_Kegiatan', 'statusKegiatan', 'status'], 'AKTIF')).trim().toUpperCase();
    if (status === 'ARSIP') return null;

    var id = String(getField(raw, ['ID_Kegiatan', 'idKegiatan', 'id'], '')).trim();
    var nama = String(getField(raw, ['Nama_Kegiatan', 'namaKegiatan', 'judul'], '')).trim();
    if (!nama) return null;

    var mulaiStr = String(getField(raw, ['Mulai_WIB', 'mulaiWib', 'mulaiWIB'], '')).trim();
    var selesaiStr = String(getField(raw, ['Selesai_WIB', 'selesaiWib', 'selesaiWIB'], '')).trim();
    var startMs = c.parseWibDateTimeToMs(mulaiStr);
    var endMs = c.parseWibDateTimeToMs(selesaiStr);

    if (Number.isFinite(startMs) && (!Number.isFinite(endMs) || endMs < startMs)) {
      endMs = startMs + 3 * 3600000;
    }

    return {
      id: id,
      nama: nama,
      mulaiStr: mulaiStr,
      selesaiStr: selesaiStr,
      tempat: String(getField(raw, ['Tempat', 'tempat'], '')).trim(),
      deskripsi: String(getField(raw, ['Deskripsi', 'deskripsi'], '')).trim(),
      peserta: String(getField(raw, ['Peserta', 'peserta'], '')).trim(),
      isCurrent: c.toBool(getField(raw, ['Is_Current', 'isCurrent'], false)),
      status: status,
      startMs: Number.isFinite(startMs) ? startMs : NaN,
      endMs: Number.isFinite(endMs) ? endMs : NaN
    };
  }

  function pickFeaturedKegiatan(list, explicitCurrent) {
    var items = [];
    if (explicitCurrent) {
      var normCur = normalizeKegiatan(explicitCurrent);
      if (normCur && normCur.status === 'AKTIF') return normCur;
      if (normCur) items.push(normCur);
    }

    if (Array.isArray(list)) {
      for (var i = 0; i < list.length; i++) {
        var norm = normalizeKegiatan(list[i]);
        if (norm) items.push(norm);
      }
    }

    if (items.length === 0) return null;

    // 1. Prioritas Is_Current === true & AKTIF
    for (var j = 0; j < items.length; j++) {
      if (items[j].isCurrent && items[j].status === 'AKTIF') return items[j];
    }

    var nowMs = getSyncedNowMs();
    var activeOnly = items.filter(function (k) { return k.status === 'AKTIF'; });
    var pool = activeOnly.length > 0 ? activeOnly : items;

    // 2. Sedang berlangsung
    var live = pool.filter(function (k) {
      return Number.isFinite(k.startMs) && Number.isFinite(k.endMs) && nowMs >= k.startMs && nowMs <= k.endMs;
    }).sort(function (a, b) { return a.endMs - b.endMs; });
    if (live.length > 0) return live[0];

    // 3. Akan datang terdekat
    var upcoming = pool.filter(function (k) {
      return Number.isFinite(k.startMs) && nowMs < k.startMs;
    }).sort(function (a, b) { return a.startMs - b.startMs; });
    if (upcoming.length > 0) return upcoming[0];

    // 4. Kegiatan terbaru berdasarkan Mulai_WIB desc
    return pool.slice().sort(function (a, b) {
      return String(b.mulaiStr || '').localeCompare(String(a.mulaiStr || ''));
    })[0];
  }

  /**
   * 3 Status Deterministik Countdown Timer:
   * - 'BELUM_MULAI'        : nowMs < startMs (Hari, Jam, Menit, Detik menuju Mulai_WIB)
   * - 'SEDANG_BERLANGSUNG' : startMs <= nowMs <= endMs (badge aktif + sisa waktu ke Selesai_WIB)
   * - 'TELAH_SELESAI'      : nowMs > endMs atau Status_Kegiatan === 'SELESAI' (tanpa angka negatif)
   */
  function evaluateCountdown(keg, nowMs) {
    if (!keg || !Number.isFinite(keg.startMs)) {
      return { state: 'TELAH_SELESAI', diffMs: 0 };
    }
    if (keg.status === 'SELESAI') {
      return { state: 'TELAH_SELESAI', diffMs: 0 };
    }
    if (nowMs < keg.startMs) {
      return { state: 'BELUM_MULAI', diffMs: Math.max(0, keg.startMs - nowMs) };
    }
    if (Number.isFinite(keg.endMs) && nowMs <= keg.endMs) {
      return { state: 'SEDANG_BERLANGSUNG', diffMs: Math.max(0, keg.endMs - nowMs) };
    }
    return { state: 'TELAH_SELESAI', diffMs: 0 };
  }

  function splitDuration(ms) {
    var totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    return {
      days: Math.floor(totalSec / 86400),
      hours: Math.floor((totalSec % 86400) / 3600),
      mins: Math.floor((totalSec % 3600) / 60),
      secs: totalSec % 60
    };
  }

  /* ------------------------------------------------------------------------
   * 2. RENDER HERO, ASET, MENU & STATUS PENGUNCIAN SISTEM
   * ------------------------------------------------------------------------ */
  function syncScrollAllowance() {
    var shell = document.getElementById('app-shell');
    if (!shell) return;
    var c = Core();
    var gasCheck = c.validateGasUrl();
    var hasBanner = c.isInAppBrowser() || !gasCheck.ok;
    var bannerHost = document.getElementById('home-system-banners');
    if (bannerHost && bannerHost.children.length > 0) {
      hasBanner = true;
    }
    shell.classList.toggle('allow-scroll', hasBanner);
  }

  function renderHeroClockAndGreeting() {
    var c = Core();
    var nowParts = c.getWibNowParts();
    var greetEl = document.getElementById('home-greeting-text');
    var dateEl = document.getElementById('home-date-wib');

    if (greetEl) {
      var greeting = typeof c.getTimeGreetingWIB === 'function'
        ? c.getTimeGreetingWIB(nowParts)
        : 'Selamat Datang';
      greetEl.textContent = greeting + ' !';
      var hero = greetEl.closest('.card-hero');
      if (hero) hero.setAttribute('data-waktu', (greeting.split(' ')[1] || '').toLowerCase());
    }
    if (dateEl) {
      dateEl.textContent = c.formatTanggalWIB(nowParts.dateStr, { withDay: true }) + ' • ' + nowParts.timeStr.slice(0, 5) + ' WIB';
    }
  }

  function renderAssets() {
    var c = Core();
    var l = Layout();
    var maskotEl = document.getElementById('home-maskot-img');
    var logoSrc = c.getAssetOrDefault(state.publicAssets, 'logoSigma');
    var maskotSrc = c.getAssetOrDefault(state.publicAssets, 'maskot');

    if (l && typeof l.updateHeaderLogo === 'function') {
      l.updateHeaderLogo(logoSrc);
    }

    if (maskotEl) {
      maskotEl.onerror = function () {
        if (this.src !== c.DEFAULT_ASSETS.maskot) {
          this.src = c.DEFAULT_ASSETS.maskot;
        }
      };
      maskotEl.src = maskotSrc;
    }
  }

  function renderHeroKegiatanCard() {
    var titleEl = document.getElementById('home-kegiatan-title');
    var dotEl = document.getElementById('home-kegiatan-dot');
    if (!titleEl) return;

    var keg = state.featuredKegiatan;
    if (!keg) {
      titleEl.textContent = 'Belum ada jadwal kegiatan aktif';
      if (dotEl) dotEl.className = 'w-2 h-2 rounded-full bg-slate-300 shrink-0';
      return;
    }

    // Kontrak Beranda: kartu Info Kegiatan HANYA menampilkan Judul Kegiatan
    titleEl.textContent = keg.nama;

    if (dotEl) {
      var ev = evaluateCountdown(keg, getSyncedNowMs());
      if (ev.state === 'SEDANG_BERLANGSUNG') {
        dotEl.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0';
      } else if (ev.state === 'BELUM_MULAI') {
        dotEl.className = 'w-2 h-2 rounded-full bg-amber-300 shrink-0';
      } else {
        dotEl.className = 'w-2 h-2 rounded-full bg-slate-300 shrink-0';
      }
    }
  }

  function renderMenuIcons() {
    var l = Layout();
    if (!l || typeof l.getIcon !== 'function') return;

    var map = [
      ['menu-icon-portal', 'portal', 24],
      ['menu-icon-sekretaris', 'mail', 20],
      ['menu-icon-bendahara', 'wallet', 20],
      ['menu-icon-pustaka', 'book', 20],
      ['menu-icon-kehadiran', 'calendar', 20]
    ];

    for (var i = 0; i < map.length; i++) {
      var el = document.getElementById(map[i][0]);
      if (el) el.innerHTML = l.getIcon(map[i][1], map[i][2]);
    }
  }

  function renderMenuLockState() {
    var l = Layout();
    var locked = state.hasServerStatus && !state.systemActivated;
    var lockIconHtml = (l && typeof l.getIcon === 'function') ? l.getIcon('lock', 12) : '🔒';

    var cards = document.querySelectorAll('#home-menu-grid [data-module-key]');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var key = card.getAttribute('data-module-key');
      card.classList.toggle('card-locked', locked);
      card.setAttribute('aria-disabled', locked ? 'true' : 'false');

      var badge = document.getElementById('menu-badge-' + key);
      if (!badge) continue;

      if (locked) {
        badge.className = 'badge badge-amber text-[10px] font-bold inline-flex items-center gap-1';
        badge.innerHTML = lockIconHtml + '<span>Terkunci</span>';
      } else if (key === 'portal') {
        badge.className = 'badge badge-blue text-[10px] sm:text-[11px] font-bold';
        badge.textContent = 'Akses Guru';
      } else {
        badge.className = 'badge badge-slate text-[10px] font-bold';
        badge.textContent = 'Login';
      }
    }
  }

  function renderVersionLabels() {
    var c = Core();
    var label = 'SIGMA R-2 - Sistem Integrasi Guru Matematika v.' + c.APP_CLIENT_VERSION;
    var mobEl = document.getElementById('home-version-mobile');
    if (mobEl) mobEl.textContent = label;
    return label;
  }

  /* ------------------------------------------------------------------------
   * 3. POP-UP DETAIL KEGIATAN + 3-STATE COUNTDOWN TIMER REAL-TIME
   * ------------------------------------------------------------------------ */
  function stopModalCountdown() {
    if (state.modalCountdownTimerId) {
      clearInterval(state.modalCountdownTimerId);
      state.modalCountdownTimerId = null;
    }
  }

  function updateModalCountdownDom(keg) {
    var statusBadge = document.getElementById('home-cd-status');
    var labelEl = document.getElementById('home-cd-label');
    var gridEl = document.getElementById('home-cd-grid');
    var doneEl = document.getElementById('home-cd-done');
    if (!statusBadge || !gridEl || !doneEl) {
      stopModalCountdown();
      return;
    }

    var ev = evaluateCountdown(keg, getSyncedNowMs());
    var dur = splitDuration(ev.diffMs);

    if (ev.state === 'BELUM_MULAI') {
      statusBadge.className = 'badge badge-amber text-xs font-bold';
      statusBadge.textContent = 'Belum Mulai';
      if (labelEl) labelEl.textContent = 'Hitung Mundur Menuju Mulai Kegiatan';
      gridEl.classList.remove('is-hidden');
      doneEl.classList.add('is-hidden');
    } else if (ev.state === 'SEDANG_BERLANGSUNG') {
      statusBadge.className = 'badge badge-emerald text-xs font-bold';
      statusBadge.textContent = 'Sedang Berlangsung';
      if (labelEl) labelEl.textContent = 'Sisa Waktu Hingga Kegiatan Selesai';
      gridEl.classList.remove('is-hidden');
      doneEl.classList.add('is-hidden');
    } else {
      statusBadge.className = 'badge badge-slate text-xs font-bold';
      statusBadge.textContent = 'Telah Selesai';
      if (labelEl) labelEl.textContent = 'Status Pelaksanaan Kegiatan';
      gridEl.classList.add('is-hidden');
      doneEl.classList.remove('is-hidden');
    }

    var dEl = document.getElementById('home-cd-days');
    var hEl = document.getElementById('home-cd-hours');
    var mEl = document.getElementById('home-cd-mins');
    var sEl = document.getElementById('home-cd-secs');
    if (dEl) dEl.textContent = pad2(dur.days);
    if (hEl) hEl.textContent = pad2(dur.hours);
    if (mEl) mEl.textContent = pad2(dur.mins);
    if (sEl) sEl.textContent = pad2(dur.secs);
  }

  function openKegiatanDetailModal() {
    var c = Core();
    var l = Layout();
    if (!l || typeof l.openModal !== 'function') return;

    stopModalCountdown();

    var keg = state.featuredKegiatan;
    if (!keg) {
      l.openModal({
        id: MODAL_KEGIATAN_ID,
        title: 'Info Kegiatan SIGMA R-2',
        subtitle: 'Jadwal MGMP Matematika Rayon 2',
        size: 'md',
        bodyHtml:
          '<div class="text-center py-6 px-3">' +
            '<div class="text-sm font-bold text-slate-800">Belum Ada Jadwal Kegiatan Aktif</div>' +
            '<p class="text-xs text-slate-500 mt-1.5 leading-relaxed">Pengurus belum menetapkan kegiatan aktif berikutnya. Silakan tekan tombol Sinkron secara berkala untuk memeriksa pembaruan jadwal.</p>' +
          '</div>',
        footerHtml:
          '<button type="button" class="btn-secondary" data-modal-close="' + MODAL_KEGIATAN_ID + '">Tutup</button>'
      });
      return;
    }

    var waktuMulaiFmt = keg.mulaiStr ? c.formatTanggalWIB(keg.mulaiStr, { withDay: true, withTime: true }) : '-';
    var waktuSelesaiFmt = keg.selesaiStr ? c.formatTanggalWIB(keg.selesaiStr, { withDay: true, withTime: true }) : '-';

    var bodyHtml =
      '<div class="flex flex-col gap-3.5">' +
        '<div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5">' +
          '<div class="flex items-center justify-between gap-2 flex-wrap mb-2">' +
            '<span id="home-cd-status" class="badge badge-slate text-xs font-bold">Memuat...</span>' +
            '<span id="home-cd-label" class="text-[11px] font-semibold text-slate-500">Waktu WIB</span>' +
          '</div>' +
          '<div id="home-cd-grid" class="grid grid-cols-4 gap-2">' +
            '<div class="rounded-xl bg-white border border-slate-200/80 p-2 text-center">' +
              '<div id="home-cd-days" class="text-lg sm:text-xl font-extrabold text-blue-700 tabular-nums">00</div>' +
              '<div class="text-[10px] font-bold uppercase text-slate-500">Hari</div>' +
            '</div>' +
            '<div class="rounded-xl bg-white border border-slate-200/80 p-2 text-center">' +
              '<div id="home-cd-hours" class="text-lg sm:text-xl font-extrabold text-blue-700 tabular-nums">00</div>' +
              '<div class="text-[10px] font-bold uppercase text-slate-500">Jam</div>' +
            '</div>' +
            '<div class="rounded-xl bg-white border border-slate-200/80 p-2 text-center">' +
              '<div id="home-cd-mins" class="text-lg sm:text-xl font-extrabold text-blue-700 tabular-nums">00</div>' +
              '<div class="text-[10px] font-bold uppercase text-slate-500">Menit</div>' +
            '</div>' +
            '<div class="rounded-xl bg-white border border-slate-200/80 p-2 text-center">' +
              '<div id="home-cd-secs" class="text-lg sm:text-xl font-extrabold text-blue-700 tabular-nums">00</div>' +
              '<div class="text-[10px] font-bold uppercase text-slate-500">Detik</div>' +
            '</div>' +
          '</div>' +
          '<div id="home-cd-done" class="is-hidden rounded-xl bg-slate-100 border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-600 text-center">' +
            'Kegiatan ini telah selesai dilaksanakan.' +
          '</div>' +
        '</div>' +

        '<div class="flex flex-col gap-2 text-xs sm:text-sm">' +
          '<div class="rounded-2xl bg-white border border-slate-200/80 p-3">' +
            '<div class="text-[11px] font-bold uppercase text-slate-400">Waktu Pelaksanaan</div>' +
            '<div class="font-semibold text-slate-800 mt-0.5">Mulai: ' + c.escapeHtml(waktuMulaiFmt) + '</div>' +
            '<div class="font-semibold text-slate-800">Selesai: ' + c.escapeHtml(waktuSelesaiFmt) + '</div>' +
          '</div>' +
          '<div class="rounded-2xl bg-white border border-slate-200/80 p-3">' +
            '<div class="text-[11px] font-bold uppercase text-slate-400">Tempat</div>' +
            '<div class="font-semibold text-slate-800 mt-0.5 break-words">' + c.escapeHtml(keg.tempat || 'Belum ditentukan') + '</div>' +
          '</div>' +
          '<div class="rounded-2xl bg-white border border-slate-200/80 p-3">' +
            '<div class="text-[11px] font-bold uppercase text-slate-400">Peserta</div>' +
            '<div class="font-semibold text-slate-800 mt-0.5 break-words">' + c.escapeHtml(keg.peserta || 'Seluruh Guru Matematika Rayon 2') + '</div>' +
          '</div>' +
          (keg.deskripsi
            ? '<div class="rounded-2xl bg-white border border-slate-200/80 p-3">' +
                '<div class="text-[11px] font-bold uppercase text-slate-400">Deskripsi</div>' +
                '<div class="text-slate-700 mt-0.5 leading-relaxed whitespace-pre-line break-words">' + c.escapeHtml(keg.deskripsi) + '</div>' +
              '</div>'
            : '') +
        '</div>' +
      '</div>';

    l.openModal({
      id: MODAL_KEGIATAN_ID,
      title: keg.nama,
      subtitle: 'Detail Jadwal Kegiatan SIGMA R-2',
      size: 'md',
      bodyHtml: bodyHtml,
      footerHtml:
        '<button type="button" class="btn-secondary" data-modal-close="' + MODAL_KEGIATAN_ID + '">Tutup</button>',
      onMount: function () {
        updateModalCountdownDom(keg);
        state.modalCountdownTimerId = setInterval(function () {
          if (document.hidden) return;
          updateModalCountdownDom(keg);
        }, 1000);
      },
      onClose: function () {
        stopModalCountdown();
      }
    });
  }

  /* ------------------------------------------------------------------------
   * 4. BOOTSTRAP PUBLIK, SINKRONISASI & SHELL NAVIGATION
   * ------------------------------------------------------------------------ */
  function applyPublicData(rawRes) {
    var c = Core();
    var payload = (rawRes && rawRes.data && typeof rawRes.data === 'object') ? rawRes.data : (rawRes || {});

    if (payload.systemActivated !== undefined) {
      state.systemActivated = c.toBool(payload.systemActivated);
      state.hasServerStatus = true;
    } else if (payload.SYSTEM_ACTIVATED !== undefined) {
      state.systemActivated = c.toBool(payload.SYSTEM_ACTIVATED);
      state.hasServerStatus = true;
    }

    if (payload.publicAssets && typeof payload.publicAssets === 'object') {
      state.publicAssets = Object.assign({}, state.publicAssets, payload.publicAssets);
    }

    var list = Array.isArray(payload.kegiatan)
      ? payload.kegiatan
      : (Array.isArray(payload.kegiatanList) ? payload.kegiatanList : []);
    state.kegiatanList = list;
    state.featuredKegiatan = pickFeaturedKegiatan(list, payload.currentKegiatan || payload.kegiatanAktif || null);

    renderAssets();
    renderHeroClockAndGreeting();
    renderHeroKegiatanCard();
    renderMenuLockState();
    syncScrollAllowance();
  }

  function loadPublicData(forceNetwork, showSuccessToast) {
    var c = Core();
    if (!c || state.isSyncing) return Promise.resolve();

    var gasCheck = c.validateGasUrl();
    if (!gasCheck.ok) {
      state.featuredKegiatan = null;
      renderAssets();
      renderHeroClockAndGreeting();
      renderHeroKegiatanCard();
      syncScrollAllowance();
      return Promise.resolve();
    }

    state.isSyncing = true;
    return c.bootPublic({ force: !!forceNetwork })
      .then(function (res) {
        if (res && (res.ok !== false)) {
          applyPublicData(res);
          if (showSuccessToast) {
            c.showToast('Data Beranda SIGMA R-2 berhasil disinkronkan.', 'success', 2400);
          }
        } else if (showSuccessToast) {
          var errMsg = (res && res.error && res.error.message) || 'Gagal menyinkronkan data dari server.';
          c.showToast(errMsg, 'warning', 3500);
        }
      })
      .catch(function () {
        if (showSuccessToast) {
          c.showToast('Koneksi bermasalah. Menampilkan data terakhir di perangkat.', 'warning', 3500);
        }
      })
      .finally(function () {
        state.isSyncing = false;
      });
  }

  function handleManualSync() {
    var c = Core();
    if (!c) return;
    var gasCheck = c.validateGasUrl();
    if (!gasCheck.ok) {
      if (Layout() && typeof Layout().openGasSetupModal === 'function') {
        Layout().openGasSetupModal();
      }
      return;
    }
    loadPublicData(true, true);
  }

  function startHeroClock() {
    stopHeroClock();
    renderHeroClockAndGreeting();
    state.heroClockTimerId = setInterval(function () {
      if (document.hidden) return;
      renderHeroClockAndGreeting();
      renderHeroKegiatanCard();
    }, 15000);
  }

  function stopHeroClock() {
    if (state.heroClockTimerId) {
      clearInterval(state.heroClockTimerId);
      state.heroClockTimerId = null;
    }
  }

  function bindHomeEvents() {
    var c = Core();
    var kegBtn = document.getElementById('home-kegiatan-trigger');
    if (kegBtn) {
      kegBtn.addEventListener('click', openKegiatanDetailModal);
    }

    // Pengaman klik 5 menu saat SYSTEM_ACTIVATED = FALSE
    var menuGrid = document.getElementById('home-menu-grid');
    if (menuGrid) {
      menuGrid.addEventListener('click', function (evt) {
        var card = evt.target && evt.target.closest ? evt.target.closest('[data-module-key]') : null;
        if (!card) return;
        if (state.hasServerStatus && !state.systemActivated) {
          evt.preventDefault();
          c.showToast(LOCKED_TOAST_MSG, 'warning', 3600);
        }
      });
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopHeroClock();
        stopModalCountdown();
      } else {
        startHeroClock();
        if (document.getElementById('home-cd-status') && state.featuredKegiatan) {
          updateModalCountdownDom(state.featuredKegiatan);
          state.modalCountdownTimerId = setInterval(function () {
            if (!document.hidden) updateModalCountdownDom(state.featuredKegiatan);
          }, 1000);
        }
      }
    });

    global.addEventListener('pagehide', function () {
      stopHeroClock();
      stopModalCountdown();
    });
  }

  function initHome() {
    var c = Core();
    var l = Layout();
    if (!c || !l) return;

    var versionText = renderVersionLabels();

    var navItems = [
      { key: 'home', label: 'Home', icon: 'home', href: './index.html' },
      { key: 'install', label: 'Instal', icon: 'download', onClick: function () { l.triggerInstall(); } },
      { key: 'fullscreen', label: 'Penuh', icon: 'fullscreen', onClick: function () { l.toggleFullscreen(); } },
      { key: 'sync', label: 'Sinkron', icon: 'sync', onClick: handleManualSync },
      { key: 'pengaturan', label: 'Pengaturan', icon: 'settings', href: './pengaturan.html' }
    ];

    l.initShell({
      pageId: 'index',
      scope: 'public',
      logoSrc: c.DEFAULT_ASSETS.logoSigma,
      headerAction: {
        icon: 'settings',
        label: 'Pengaturan',
        href: './pengaturan.html'
      },
      navItems: navItems,
      activeNavKey: 'home',
      sidebarFooterHtml:
        '<div class="px-3 py-2.5 text-[11px] leading-snug text-slate-400 border-t border-slate-800/80">' +
          c.escapeHtml(versionText) +
        '</div>',
      onManualSync: handleManualSync,
      showSplash: true
    });

    if (typeof l.renderSystemBanners === 'function') {
      l.renderSystemBanners();
    }

    renderMenuIcons();
    renderAssets();
    renderMenuLockState();
    syncScrollAllowance();
    bindHomeEvents();
    startHeroClock();

    // Registrasi Service Worker PWA
    if (typeof c.registerServiceWorker === 'function') {
      c.registerServiceWorker();
    }

    // Muat aset publik dari IndexedDB seketika sebelum jaringan selesai
    if (typeof c.getPublicAssets === 'function') {
      Promise.resolve(c.getPublicAssets())
        .then(function (cachedAssets) {
          if (cachedAssets && typeof cachedAssets === 'object') {
            state.publicAssets = Object.assign({}, state.publicAssets, cachedAssets);
            renderAssets();
          }
        })
        .catch(function () {});
    }

    // 1 Request Boot Coalescing ke GAS (getPublicBootstrap)
    loadPublicData(false, false);
  }

  document.addEventListener('DOMContentLoaded', initHome);
})(window);
