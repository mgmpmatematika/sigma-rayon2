/* ==========================================================================
 * SIGMA R-2 — Service Worker (PWA Offline-Resilient MPA)
 * Sinkronisasi Versi: APP_VERSION === APP_CLIENT_VERSION (js/core.js)
 * ========================================================================== */

const APP_VERSION = '5.0.6';
const CACHE_PREFIX = 'sigma-r2-v';
const CACHE_VERSION = CACHE_PREFIX + APP_VERSION + '-r2';

/**
 * 27 Entri Lokal Kanonis (100% relatif './', 0% path diawali '/')
 * Tanpa .gitignore, README.md, tools/generate-icons.html, atau sw.js
 */
const PRECACHE_URLS = [
  './',
  './index.html',
  './pengaturan.html',
  './portal.html',
  './sekretaris.html',
  './bendahara.html',
  './pustaka.html',
  './kehadiran.html',
  './css/app.css',
  './manifest.json',
  './js/core.js',
  './js/layout.js',
  './js/export-doc.js',
  './js/export-media.js',
  './js/pages/index.js',
  './js/pages/pengaturan.js',
  './js/pages/portal.js',
  './js/pages/sekretaris-surat.js',
  './js/pages/sekretaris-admin.js',
  './js/pages/bendahara.js',
  './js/pages/pustaka.js',
  './js/pages/kehadiran-presensi.js',
  './js/pages/kehadiran-galeri.js',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png'
];

/**
 * Host backend GAS yang wajib selalu bypass Service Worker
 * (JANGAN masukkan fonts.googleapis.com, fonts.gstatic.com, atau CDN ber-CORS)
 */
const BYPASS_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com'
]);

/**
 * Validasi apakah respons aman untuk dimasukkan ke Cache Storage:
 * Hanya respons HTTP 200 OK dan bukan opaque / opaqueredirect / error.
 */
function isCacheableResponse(response) {
  if (!response) return false;
  if (!response.ok) return false;
  if (
    response.type === 'opaque' ||
    response.type === 'opaqueredirect' ||
    response.type === 'error'
  ) {
    return false;
  }
  return response.status === 200;
}

/**
 * Tentukan apakah request harus dilewati langsung ke jaringan tanpa cache SW.
 */
function shouldBypassRequest(request, url) {
  if (request.method !== 'GET') return true;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
  if (BYPASS_HOSTS.has(url.hostname)) return true;
  if (url.pathname.endsWith('/exec')) return true;
  if (request.headers && request.headers.has('range')) return true;

  // Pastikan file sw.js sendiri selalu diambil langsung dari jaringan
  if (url.origin === self.location.origin && url.pathname.endsWith('/sw.js')) {
    return true;
  }

  return false;
}

/**
 * Deteksi request dokumen HTML / navigasi halaman MPA.
 */
function isNavigationOrHtmlRequest(request, url) {
  if (request.mode === 'navigate') return true;
  const accept = request.headers ? request.headers.get('accept') || '' : '';
  if (accept.includes('text/html')) return true;
  if (
    url.origin === self.location.origin &&
    (url.pathname.endsWith('.html') || url.pathname.endsWith('/'))
  ) {
    return true;
  }
  return false;
}

/**
 * Event INSTALL:
 * - Precache 27 entri lokal dengan Promise.allSettled per-URL agar tahan kegagalan parsial.
 * - Sengaja TIDAK memanggil self.skipWaiting() otomatis; pembaruan dipicu eksplisit
 *   melalui postMessage({ type: 'SKIP_WAITING' }) oleh klien.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      await Promise.allSettled(
        PRECACHE_URLS.map(async (assetUrl) => {
          try {
            const req = new Request(assetUrl, { cache: 'reload' });
            const res = await fetch(req);
            if (isCacheableResponse(res)) {
              await cache.put(assetUrl, res.clone());
            }
          } catch (_) {
            // Biarkan gagal parsial tanpa membatalkan instalasi Service Worker
          }
        })
      );
    })()
  );
});

/**
 * Event ACTIVATE:
 * - Bersihkan seluruh cache versi lama berawalan sigma-r2-v selain CACHE_VERSION aktif.
 */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_VERSION)
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

/**
 * Event MESSAGE:
 * - SKIP_WAITING : aktifkan SW baru saat pengguna menekan tombol Muat Ulang.
 * - GET_VERSION  : laporkan APP_VERSION & CACHE_VERSION ke js/core.js.
 */
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'GET_VERSION') {
    const payload = {
      type: 'SW_VERSION',
      version: APP_VERSION,
      cacheVersion: CACHE_VERSION
    };
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage(payload);
    } else if (event.source && typeof event.source.postMessage === 'function') {
      event.source.postMessage(payload);
    }
  }
});

/**
 * Strategi Network-First untuk HTML / Navigasi MPA:
 * Ambil terbaru dari jaringan; bila offline, cari di cache (ignoreSearch: true),
 * lalu fallback aman ke ./index.html.
 */
async function handleNavigationNetworkFirst(request) {
  const cache = await caches.open(CACHE_VERSION);

  try {
    const networkResponse = await fetch(request);
    if (isCacheableResponse(networkResponse)) {
      await cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (_) {
    const cachedPage = await cache.match(request, { ignoreSearch: true });
    if (cachedPage) return cachedPage;

    const cachedRoot = await cache.match('./', { ignoreSearch: true });
    if (cachedRoot) return cachedRoot;

    const cachedIndex = await cache.match('./index.html', { ignoreSearch: true });
    if (cachedIndex) return cachedIndex;

    return new Response(
      '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline — SIGMA R-2</title></head><body style="font-family:system-ui,sans-serif;padding:24px;background:#F4F7FE;color:#0F172A;"><h2>SIGMA R-2 Sedang Offline</h2><p>Halaman ini belum tersimpan di memori perangkat. Periksa koneksi internet Anda lalu muat ulang.</p></body></html>',
      {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      }
    );
  }
}

/**
 * Strategi Stale-While-Revalidate untuk CSS, JS, Font, CDN ber-CORS & aset statis:
 * Sajikan segera dari cache bila tersedia sambil memperbarui di latar belakang.
 */
async function handleStaleWhileRevalidate(event, request, url) {
  const cache = await caches.open(CACHE_VERSION);
  const isSameOrigin = url.origin === self.location.origin;

  let cachedResponse = await cache.match(request);
  if (!cachedResponse && isSameOrigin) {
    cachedResponse = await cache.match(request, { ignoreSearch: true });
  }

  const networkFetchPromise = fetch(request)
    .then(async (networkResponse) => {
      if (isCacheableResponse(networkResponse)) {
        await cache.put(request, networkResponse.clone());
      }
      return networkResponse;
    })
    .catch(() => null);

  if (cachedResponse) {
    event.waitUntil(networkFetchPromise);
    return cachedResponse;
  }

  const networkResponse = await networkFetchPromise;
  if (networkResponse) {
    return networkResponse;
  }

  return new Response('', {
    status: 504,
    statusText: 'Gateway Timeout'
  });
}

/**
 * Event FETCH:
 * - Bypass mutasi, skema non-http(s), host GAS exact, /exec, dan sw.js.
 * - Navigasi/HTML -> Network-First.
 * - Aset statis/CSS/JS/Font/CDN ber-CORS -> Stale-While-Revalidate.
 */
self.addEventListener('fetch', (event) => {
  const request = event.request;
  let url;

  try {
    url = new URL(request.url);
  } catch (_) {
    return;
  }

  if (shouldBypassRequest(request, url)) {
    return;
  }

  if (isNavigationOrHtmlRequest(request, url)) {
    event.respondWith(handleNavigationNetworkFirst(request));
    return;
  }

  event.respondWith(handleStaleWhileRevalidate(event, request, url));
});
