/* MetroWave PWA - offline shell. Music itself is kept in IndexedDB by js/player.js. */
const VERSION = 'metrowave-1.0.1';
const IMAGES = 'metrowave-images';
const SHELL = [
  './', 'css/app.css', 'manifest.json', 'js/app.js', 'js/core.js', 'js/config.js', 'js/api.js', 'js/player.js', 'js/ui.js', 'js/nowplaying.js', 'js/screens.js',
  'js/settings.js', 'js/icons.js', 'vendor/color.js', 'vendor/hls.js', 'i18n/index.json', 'i18n/en.json', 'i18n/pl.json', 'icons/icon-192.png', 'icons/icon-512.png',
  'covers/library_cover_liked.webp', 'covers/library_cover_downloaded.webp', 'covers/library_cover_top100.webp',
];
const ART = /(^|\.)(sndcdn\.com|ytimg\.com|googleusercontent\.com|ggpht\.com|scdn\.co|spotifycdn\.com)$/;

self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('metrowave-') && k !== VERSION && k !== IMAGES).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

async function image(request) {
  const cache = await caches.open(IMAGES);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') {
    await cache.put(request, response.clone()).catch(() => {});
    const keys = await cache.keys();
    if (keys.length > 400) await Promise.all(keys.slice(0, 60).map((k) => cache.delete(k)));
  }
  return response;
}
async function shell(request) {
  const cache = await caches.open(VERSION);
  const page = request.mode === 'navigate';
  const isApp = page && new URL(request.url).pathname === new URL('./', self.registration.scope).pathname;
  const hit = await cache.match(isApp ? './' : request, { ignoreSearch: isApp });
  // Show the cached copy at once. A changed VERSION in this file replaces the whole set together.
  if (hit) return hit;
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic' && !response.redirected) cache.put(request, response.clone());
    return response;
  } catch (error) {
    if (page) return cache.match('./');
    throw error;
  }
}
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.destination === 'image' && ART.test(url.hostname)) return e.respondWith(image(request));
  if (url.origin !== location.origin || (url.pathname.includes('/api/') && !url.pathname.endsWith('/api/img'))) return;
  e.respondWith(url.pathname.endsWith('/api/img') ? image(request) : shell(request));
});
