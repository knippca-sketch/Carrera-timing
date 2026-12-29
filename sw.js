// Offline-Betrieb: erst aus dem Netz (damit Updates sofort ankommen), sonst aus dem Zwischenspeicher
const CACHE = 'carrera-timing-v15';
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'link.js', 'sound.js', 'clips.js', 'voice.js', 'stimme/names.json', 'cars/audi-8.jpg', 'cars/porsche-75.jpg', 'cars/porsche-24.jpg', 'cup.js', 'app.js', 'manifest.webmanifest', 'apple-touch-icon.png', 'icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((keys) => Promise.all(keys.filter((k) => k.startsWith('carrera-timing-') && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
