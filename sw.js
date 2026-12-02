// The site used to install a service worker that pre-downloaded ~36 files on
// every visit and again on every release. This version removes itself: it
// clears those caches and unregisters, so browsers go back to plain HTTP
// caching (long-lived, versioned files). Keep this file so old installs find it.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
  })());
});
