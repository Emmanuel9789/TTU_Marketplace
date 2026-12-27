const CACHE_NAME = "ttu-marketplace-offline-v1";

const OFFLINE_URL = new URL(
  "offline.html",
  self.registration.scope
).href;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    const response = await fetch(OFFLINE_URL, {
      cache: "reload",
      credentials: "omit",
      redirect: "error"
    });

    if (!response.ok) {
      throw new Error("Could not load offline page");
    }

    await cache.put(OFFLINE_URL, response);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();

    await Promise.all(
      names
        .filter(name =>
          name.startsWith("ttu-marketplace-offline-") &&
          name !== CACHE_NAME
        )
        .map(name => caches.delete(name))
    );

    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  if (
    event.request.mode !== "navigate" ||
    new URL(event.request.url).origin !== self.location.origin
  ) {
    return;
  }

  event.respondWith((async () => {
    try {
      return await fetch(event.request, {
        cache: "no-store"
      });
    } catch {
      const cache = await caches.open(CACHE_NAME);

      return (
        await cache.match(OFFLINE_URL)
      ) || Response.error();
    }
  })());
});