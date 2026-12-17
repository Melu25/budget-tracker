/* Budget tracker — offline cache. After the first visit the whole app loads
   from this cache, so it opens and works with no connection at all.
   Bump VERSION whenever you change any file below. */
const VERSION = 'bt-v7';
const FILES = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/vendor/qrcode.js', './js/vendor/jsqr.js', './js/store.js', './js/sync.js', './js/charts.js', './js/app.js',
  './fonts/outfit-600.woff2', './fonts/inter-400.woff2', './fonts/inter-600.woff2',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
  );
});
