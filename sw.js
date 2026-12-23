// Offline-Unterstützung: App-Dateien werden zwischengespeichert, neue Versionen im Hintergrund geladen.
const CACHE = 'spukverdacht-v9';
const SHELL = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/data.js', 'js/logic.js', 'js/art.js',
  'fonts/creepster.woff2', 'fonts/nunito.woff2', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
  'data/leicht.json', 'data/mittel.json', 'data/schwer.json', 'data/experte.json',
  'data/daily-leicht.json', 'data/daily-mittel.json', 'data/daily-schwer.json', 'data/daily-experte.json'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Erst Netz (damit neue Fälle ankommen), sonst Zwischenspeicher
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
