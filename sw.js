// Macht die App offline nutzbar. Zeigt sofort die gespeicherte Fassung und holt
// Änderungen (z. B. neue Preise) im Hintergrund, sie gelten ab dem nächsten Öffnen.
const LAGER = 'kbv-bedienung-2';
const DATEIEN = ['./', 'index.html', 'app.css', 'karte.js', 'qr.js', 'app.js', 'manifest.webmanifest', 'logo.png', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(LAGER).then(c => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(n => n.startsWith('kbv-bedienung-') && n !== LAGER).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const lager = await caches.open(LAGER);
    const da = await lager.match(e.request, { ignoreSearch: true });
    const frisch = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) lager.put(e.request, r.clone()); return r; });
    if (da) { e.waitUntil(frisch.catch(() => {})); return da; }
    return frisch;
  })());
});
