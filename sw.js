/* Service worker : fonctionnement hors ligne quand l'application est installée sur son propre domaine. */
const CACHE = 'ngeyeen-v3.0';
const FILES = ['./', './index.html', './styles.css', './core.js', './layout.js', './familytree.js', './treeui.js', './branches.js', './assistant.js', './ai.js', './gedcom.js', './demo.js', './store.js', './app.js', './vendor/cytoscape-3.34.5.min.js', './vendor/supabase-2.119.2.js', './config.js', './icon.svg', './manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
