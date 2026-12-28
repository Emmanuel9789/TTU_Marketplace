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

self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("TTU Marketplace", {
      body: "You have a new message on TTU Marketplace.",
      icon: new URL(
        "images/marketplace-icon-192.png",
        self.registration.scope
      ).href,
      tag: "ttu-new-message"
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const target = new URL(
    "messages.html",
    self.registration.scope
  ).href;

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    const existing = windows.find(
      client => client.url === target
    );

    if (existing) {
      return existing.focus();
    }

    return self.clients.openWindow(target);
  })());
});