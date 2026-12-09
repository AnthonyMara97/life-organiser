// Life Organiser service worker — a conservative offline shell.
//
// Strategy:
//   • Page loads are network-first: the signed-in app is always fresh when
//     there is a connection, and the last good copy of each page is cached for
//     when there is not.
//   • The immutable, content-hashed assets under /_next/static/ are
//     cache-first (their filenames change on every deploy, so this is safe).
//   • Everything else — the RSC payloads and any API or data request — is
//     passed straight through and never cached. The app is database-backed and
//     household-scoped, so nothing but the shell should be held offline.
//
// Bump VERSION whenever the precache list changes.

const VERSION = "v1";
const PRECACHE = `${VERSION}-precache`;
const RUNTIME = `${VERSION}-runtime`;

const PRECACHE_URLS = [
  "/offline.html",
  "/icon.svg",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PRECACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(VERSION))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(RUNTIME).then((cache) => cache.put(request, copy)),
            );
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          const offline = await caches.match("/offline.html");
          if (offline) return offline;
          return new Response("You're offline.", {
            status: 503,
            headers: { "Content-Type": "text/plain" },
          });
        }),
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          const copy = response.clone();
          event.waitUntil(
            caches.open(RUNTIME).then((cache) => cache.put(request, copy)),
          );
          return response;
        });
      }),
    );
    return;
  }

  // Data, API and RSC payloads: network only, never cached.
});
