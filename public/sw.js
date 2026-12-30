/* global FILES, VERSION */
const PREFIX = 'framefall-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));
});

self.addEventListener('activate', event => {
  /* Other sites on the same github.io address share this storage. */
  event.waitUntil(
    caches.keys().then(names =>
      Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name))),
    ),
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches
      .open(CACHE)
      .then(cache => cache.match(event.request, { ignoreSearch: true, ignoreVary: true }))
      .then(cached => cached ?? fetch(event.request)),
  );
});
