// Macht die App offline nutzbar. Die Fassung wird beim Hochladen automatisch gesetzt.
// Eine neue Fassung wird komplett geladen und dann auf einmal übernommen, nie halb alt und halb neu.
const LAGER = 'kbv-bedienung-07055a2297';
const DATEIEN = ['./', 'index.html', 'app.css', 'karte.js', 'server.js', 'qr.js', 'app.js', 'manifest.webmanifest', 'logo.png', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(LAGER).then(c => c.addAll(DATEIEN.map(d => new Request(d, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(n => n.startsWith('kbv-bedienung-') && n !== LAGER).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(LAGER).then(l => l.match(e.request, { ignoreSearch: true })).then(da => da || fetch(e.request)));
});
