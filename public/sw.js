const CACHE = "field-dope-v6";

// Install only succeeds when every listed file was cached. If anything fails (offline, a missing file), the new
// cache is discarded and the install fails, so the older worker and its cache stay in use.
self.addEventListener("install", (event) => {
  event.waitUntil(
    fetch("/precache.json")
      .then((response) => {
        if (!response.ok) throw new Error("precache list unavailable");
        return response.json();
      })
      .then((files) => caches.open(CACHE).then((cache) => cache.addAll(Array.isArray(files) ? files : [])))
      .then(() => self.skipWaiting())
      .catch((error) => caches.delete(CACHE).then(() => { throw error; })),
  );
});

// Old caches are removed only when this worker's install finished, which means its own cache is complete.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const save = (response) => {
    if (response && response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
    }
    return response;
  };
  // Built files under /assets/ have content-hashed names and never change: serve from cache first.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then(save).catch(() => Response.error())));
    return;
  }
  // Pages and other files: network first so updates arrive, cache when offline.
  event.respondWith(
    fetch(request)
      .then(save)
      .catch(() => caches.match(request).then((cached) => cached || caches.match("/index.html"))),
  );
});
