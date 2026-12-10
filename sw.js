// Offline cache for Daily Tracker (works when served over http/https)
const CACHE = 'daily-tracker-v12';
const FILES = ['./', './index.html', './css/styles.css', './css/motion.css', './css/ink.css', './images/ink-portrait.webp', './images/ink-landscape.webp', './js/icons.js', './js/data.js', './js/fx.js', './js/wheel.js', './js/sound.js', './js/native.js', './js/app.js', './manifest.webmanifest', './icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png', './icons/favicon-48.png', './fonts/instrument-sans-latin-variable.woff2', './fonts/instrument-serif-latin-400-normal.woff2', './fonts/instrument-serif-latin-400-italic.woff2'];
// 'reload' skips the browser's own cache, so a new version never starts out with old files
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // never cache AI API calls
  // Network first. Files are re-checked with the server on every open (a cheap "not modified" when
  // nothing changed), so an update shows up straight away instead of after GitHub Pages' 10-minute
  // cache. Page navigations go out unchanged so redirects keep working. Offline: the saved copy.
  const req = e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request)));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow('./index.html')));
});
