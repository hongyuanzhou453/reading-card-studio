// Reading Card Studio — 原生离线 Service Worker (PWA)
// 零外部 npm 依赖，提供断网离线精读训练、弱点生词复盘与即时资产缓存

const CACHE_NAME = 'rcs-v5-cache';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './train.html',
  './manifest.webmanifest',
  './icon.svg',
  './css/style.css',
  './vendor/html-to-image.js',
  './js/prompt.js',
  './js/validate.js',
  './js/glossary.js',
  './js/sample.js',
  './js/typeset.js',
  './js/financial_glossary.js',
  './js/retention_calendar.js',
  './js/briefing.js',
  './js/render.js',
  './js/export.js',
  './js/critic.js',
  './js/ledger.js',
  './js/slicer.js',
  './js/syntax.js',
  './js/cleaner.js',
  './js/srs.js',
  './js/tts.js',
  './js/vocab.js',
  './js/touch.js',
  './js/cloze.js',
  './js/shadow.js',
  './js/dashboard.js',
  './js/train.js',
  './js/app.js',
  './js/research_picker.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // API 代理与非 GET 请求一律直通网络，绝不缓存
  if (req.method !== 'GET' || url.pathname.startsWith('/api/')) {
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      // Stale-while-revalidate 策略：若命中缓存先秒回，并在后台静默更新
      const fetchPromise = fetch(req)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return networkResponse;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});
