// Offline support for the status light app.
// Pages and files are fetched fresh when online (so updates show up right away) and
// served from the cache when offline. Only this site's own files are ever cached;
// status.claude.com and anything else cross-origin is left alone.
const CACHE = 'status-light-v17';
const FILES = [
  './',
  './index.html',
  './agents/',
  './delivery/',
  './app.js',
  './core.js',
  './colors.js',
  './dial.js',
  './today.js', './plan.js', './wheel.js', './pulse.js', './statuses.js', './theme.js', './title.js',
  './app.css',
  './pip.css',
  './manifest.webmanifest',
  './icons/icon-16.png',
  './icons/icon-32.png',
  './icons/icon-48.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('status-light-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  // Only this app's own folder: on a shared host (like username.github.io) other
  // sites live on the same origin, and their files must not end up in this cache.
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  // Pages are stored under their path only, so ?s=dnd links work offline too.
  const key = req.mode === 'navigate' ? new Request(url.origin + url.pathname) : req;
  e.respondWith(
    // GitHub Pages lets browsers reuse a file for 10 minutes. Ask every time instead, or an update
    // could mix new files with old ones. Unchanged files aren't downloaded again.
    fetch(req, { cache: 'no-cache' })
      .then(res => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy)));
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(key, { ignoreSearch: true });
        if (hit || req.mode !== 'navigate') return hit || Response.error();
        // Short links (/dnd) have no page of their own. Online, 404.html sends them on.
        const home = self.registration.scope;
        const word = url.href.slice(home.length).split(/[?#]/)[0].replace(/\/$/, '');
        if (/^[^/.]+$/.test(word)) return Response.redirect(home + '?s=' + word);
        return caches.match('./');
      })
  );
});
