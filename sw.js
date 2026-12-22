const CACHE = 'calcpunch-1.7';
const FILES = ['./index.html', './manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.registration.navigationPreload && self.registration.navigationPreload.enable().catch(() => {}))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate') {
    // 整個 App 就一個檔案：直接回快取的 index.html，不逐檔請求
    e.respondWith(caches.open(CACHE).then(async c => {
      const hit = await c.match('./index.html');
      if (hit) return hit;
      const pre = e.preloadResponse ? await e.preloadResponse.catch(() => null) : null;
      return pre || fetch(e.request);
    }));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
