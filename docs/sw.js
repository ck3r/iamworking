// Offline support for the status light app.
// Pages and files are fetched fresh when online (so updates show up right away) and
// served from the cache when offline. Only this site's own files are ever cached;
// status.claude.com and anything else cross-origin is left alone.
const CACHE = 'status-light-v29';
const FILES = [
  './',
  './index.html',
  './agents/',
  './delivery/',
  './privacy/',
  './app.js',
  './core.js',
  './colors.js',
  './dial.js',
  './today.js', './plan.js', './wheel.js', './pulse.js', './statuses.js', './theme.js', './start.js', './title.js',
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
const PAGES = FILES.map(f => /^\.\/(\w+)\/$/.exec(f)?.[1]).filter(Boolean);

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
  // Pages are asked for and stored under their path only: which status a ?s=dnd link sets is
  // nobody else's business, so it isn't sent to the web host, and the links work offline too.
  const page = req.mode === 'navigate';
  const key = page ? new Request(url.origin + url.pathname, { redirect: 'manual' }) : req;
  // Short links (/dnd) are sent on to the app from here, without asking the web host (on a first visit, 404.js does it).
  const home = self.registration.scope;
  const word = page && /^([^/.]{1,200})\/?$/.exec(url.href.slice(home.length).split(/[?#]/)[0]);
  if (word && !PAGES.includes(word[1])) {
    e.respondWith(Response.redirect(`${home}?s=${word[1]}${url.search && '&' + url.search.slice(1)}`));
    return;
  }
  e.respondWith(
    // GitHub Pages lets browsers reuse a file for 10 minutes. Ask every time instead, or an update
    // could mix new files with old ones. Unchanged files aren't downloaded again.
    fetch(key, { cache: 'no-cache' })
      .then(res => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy)));
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(key, { ignoreSearch: true });
        if (hit || !page) return hit || Response.error();
        return caches.match('./');
      })
  );
});
