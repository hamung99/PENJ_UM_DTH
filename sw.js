const CACHE_NAME = 'rekap-gabungan-v7';
const APP_SHELL = [
  './index.html',
  './penjualan.html',
  './uangmasuk.html',
  './dth.html',
  './rekap-ar.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png'
];

// Library eksternal yang dipakai aplikasi (export Excel).
// Di-precache "best effort": kalau CDN gagal, install service worker tetap berhasil.
const CDN_PRECACHE = [
  'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js'
];

// Batas tunggu jaringan sebelum memakai cache (ms)
const NETWORK_TIMEOUT = 5000;

// Install: cache app shell (wajib) + library CDN (opsional)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(APP_SHELL);
      await Promise.all(
        CDN_PRECACHE.map(async (url) => {
          try {
            const res = await fetch(url, { mode: 'cors' });
            if (res && res.ok) await cache.put(url, res);
          } catch (_) { /* abaikan: akan di-cache saat pertama kali dimuat online */ }
        })
      );
      await self.skipWaiting();
    })
  );
});

// Activate: hapus cache versi lama
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// Network-first dengan batas waktu: kalau jaringan lambat (> NETWORK_TIMEOUT)
// dan ada salinan di cache, pakai cache. Kalau belum ada cache, tetap tunggu jaringan.
function networkFirst(req) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (res) => { if (!settled) { settled = true; resolve(res); } };

    const fromCache = () => caches.match(req, { ignoreSearch: false });

    const timer = setTimeout(() => {
      fromCache().then((cached) => { if (cached) done(cached); });
    }, NETWORK_TIMEOUT);

    fetch(req)
      .then((res) => {
        clearTimeout(timer);
        // Simpan hanya respons sukses (jangan cache 404/500)
        if (res && res.ok) {
          const resClone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
        }
        done(res);
      })
      .catch(() => {
        clearTimeout(timer);
        fromCache().then((cached) => {
          if (cached) return done(cached);
          // Fallback ke index.html hanya untuk halaman utama,
          // bukan untuk iframe (supaya tidak muncul app di dalam app)
          if (req.destination === 'document') {
            return caches.match('./index.html').then((idx) => done(idx || Response.error()));
          }
          done(Response.error());
        });
      });
  });
}

// Cache-first untuk sumber luar (CDN, dll.)
function cacheFirst(req) {
  return caches.match(req, { ignoreVary: true }).then((cached) => {
    if (cached) return cached;
    return fetch(req).then((res) => {
      // res.type === 'opaque' terjadi pada <script> lintas-origin tanpa CORS; tetap boleh disimpan
      if (res && (res.ok || res.type === 'opaque')) {
        const resClone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
      }
      return res;
    });
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (!/^https?:$/.test(url.protocol)) return;

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(req));
  } else {
    event.respondWith(cacheFirst(req));
  }
});
