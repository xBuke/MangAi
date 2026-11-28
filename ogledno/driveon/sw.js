// DriveON – service worker oglednog primjera: osnovni ekrani rade i bez interneta.
const CACHE = 'driveon-7ce61b940e';
const SHELL = ['./', 'index.html', 'app.css?v=7ce61b940e', 'kit.js?v=7ce61b940e', 'app.js?v=7ce61b940e', 'manifest.webmanifest', 'ikone/ikona.svg', 'ikone/ikona-192.png',
  '/assets/v2/fonts/Geist-Variable.woff2', '/assets/v2/fonts/jersey-10-latin-400-normal.woff2', '/assets/v2/fonts/jersey-10-latin-ext-400-normal.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('driveon-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put('index.html', c)); return r; }).catch(() => caches.match('index.html')));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
    if (r.ok && (u.pathname.startsWith('/ogledno/driveon/') || u.pathname.startsWith('/assets/v2/fonts/'))) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); }
    return r;
  })));
});
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.openWindow('/ogledno/driveon/#/kandidat/voznje')); });
