/* مصروفي: يشتغل من غير نت */
const CACHE = 'masroofy-v20';
const ASSETS = ['./', 'index.html', 'app.js', 'parser.js', 'sms.js', 'defaults.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'fonts/plex-arabic-400.woff2', 'fonts/plex-latin-400.woff2', 'fonts/plex-arabic-500.woff2', 'fonts/plex-latin-500.woff2', 'fonts/plex-arabic-600.woff2', 'fonts/plex-latin-600.woff2', 'fonts/readex-arabic.woff2', 'fonts/readex-latin.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // الشبكه الأول عشان التحديثات توصل، والكاش لو مفيش نت
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && new URL(e.request.url).origin === location.origin) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then(m => m || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
