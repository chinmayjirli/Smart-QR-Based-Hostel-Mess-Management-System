// MessMate Service Worker — Phase 1 Foundation
// - Versioned static asset caching (safe upgrades, never blindly expired at 24h)
// - Strictly 24-hour retention ONLY for public rotating menu snapshots (/api/public/menu-cache)
// - Fail-closed exclusion of ALL authenticated, student, admin, payment, OTP, and QR APIs

const STATIC_CACHE = "messmate-static-v1";
const MENU_DATA_CACHE = "messmate-menu-snapshot-v1";
const MENU_RETENTION_MS = 24 * 60 * 60 * 1000; // Exactly 24 hours
const MENU_CACHE_PATH = "/api/public/menu-cache";
const CACHED_AT_HEADER = "X-Messmate-Cached-At";

const PRECACHE_ASSETS = [
  "/menu-offline",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
  "/fonts/stitch-1.woff2",
  "/fonts/stitch-2.woff2",
  "/fonts/stitch-3.woff2",
  "/fonts/stitch-4.woff2",
];

function isStaticAssetPath(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/fonts/") ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/images/") ||
    pathname.startsWith("/wasm/") ||
    pathname === "/manifest.webmanifest"
  );
}

async function storePublicMenuWithTimestamp(request, response) {
  const cache = await caches.open(MENU_DATA_CACHE);
  const headers = new Headers(response.headers);
  headers.set(CACHED_AT_HEADER, String(Date.now()));
  const body = await response.clone().arrayBuffer();
  const stamped = new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  await cache.put(request, stamped);
}

async function readValidPublicMenuSnapshot(request) {
  const cache = await caches.open(MENU_DATA_CACHE);
  const cached = await cache.match(request);
  if (!cached) return null;

  const cachedAtRaw = cached.headers.get(CACHED_AT_HEADER);
  const cachedAt = Number(cachedAtRaw);
  if (!Number.isFinite(cachedAt) || Date.now() - cachedAt > MENU_RETENTION_MS) {
    await cache.delete(request);
    return null;
  }
  return cached;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.allSettled(PRECACHE_ASSETS.map((url) => cache.add(url)))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const keep = new Set([STATIC_CACHE, MENU_DATA_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => !keep.has(name)).map((name) => caches.delete(name)))
      )
      .then(async () => {
        // Purge any non-immutable Next.js dev assets previously cached under STATIC_CACHE
        const cache = await caches.open(STATIC_CACHE);
        const requests = await cache.keys();
        await Promise.all(
          requests.map(async (req) => {
            const res = await cache.match(req);
            const cc = res?.headers.get("cache-control") || "";
            if (cc.includes("no-store")) {
              await cache.delete(req);
            }
          })
        );
      })
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "CLEAR_USER_CACHE") {
    // Purge non-static caches cleanly when logging out or switching accounts
    event.waitUntil(
      caches
        .keys()
        .then((names) =>
          Promise.all(
            names
              .filter((name) => name !== STATIC_CACHE && name !== MENU_DATA_CACHE)
              .map((name) => caches.delete(name))
          )
        )
        .finally(() => {
          event.ports?.[0]?.postMessage({ cleared: true });
        })
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 1. Public rotating menu cache ONLY — 24h retention, network-first
  if (url.pathname === MENU_CACHE_PATH) {
    event.respondWith(
      fetch(request)
        .then(async (res) => {
          if (res.ok) {
            await storePublicMenuWithTimestamp(request, res);
          }
          return res;
        })
        .catch(async () => {
          const cached = await readValidPublicMenuSnapshot(request);
          if (cached) return cached;
          return new Response(
            JSON.stringify({
              error: "Offline and no fresh 24-hour menu snapshot is cached.",
            }),
            {
              status: 503,
              headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
            }
          );
        })
    );
    return;
  }

  // 2. Fail-closed: NEVER cache any authenticated/sensitive/dynamic /api/* endpoint
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // 3. Versioned static application assets — safe cache-first for immutable builds; bypass dev no-store assets
  if (isStaticAssetPath(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          const cachedCc = cached.headers.get("cache-control") || "";
          if (!cachedCc.includes("no-store")) {
            return cached;
          }
          await cache.delete(request);
        }
        const netRes = await fetch(request);
        const netCc = netRes.headers.get("cache-control") || "";
        if (netRes.ok && !netCc.includes("no-store")) {
          void cache.put(request, netRes.clone());
        }
        return netRes;
      })
    );
    return;
  }

  // 4. HTML navigations: network-only when online; safe /menu-offline fallback when offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offlinePage = await caches.match("/menu-offline");
        if (offlinePage) return offlinePage;
        return new Response("Offline — please reconnect to use MessMate.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      })
    );
  }
});
