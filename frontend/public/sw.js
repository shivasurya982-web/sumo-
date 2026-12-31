const CACHE_VERSION = 'v12';
const CACHE_NAME = `sumo-party-${CACHE_VERSION}`;

// Core shell assets precached so repeat visits & cold-backend offline play open instantaneously
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/logo.png',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png',
  '/shared/theme.css',
  '/shared/arena.css',
  '/shared/arena-renderer.js',
  '/shared/audio-engine.js',
  '/shared/audio-settings-ui.js',
  '/shared/auth-client.js',
  '/shared/chat-widget.js',
  '/shared/config.js',
  '/shared/dojo-env.js',
  '/shared/loading-screen.js',
  '/shared/notifications.js',
  '/shared/pwa-install.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(STATIC_ASSETS.map((asset) => cache.add(asset)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('sumo-party-') && key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      )
    ).then(() => self.clients.claim())
  );
});

function isSafeStaticPath(pathname) {
  return (
    pathname.startsWith('/shared/') ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/assets/audio/') ||
    pathname === '/logo.png' ||
    pathname === '/manifest.webmanifest'
  );
}

function fetchWithTimeout(req, timeoutMs) {
  return Promise.race([
    fetch(req),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Network timeout')), timeoutMs))
  ]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or cache API calls, health checks, service worker script, or authenticated requests
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/health' ||
    url.pathname === '/healthz' ||
    url.pathname === '/sw.js' ||
    req.headers.has('Authorization')
  ) {
    return;
  }

  // HTML page navigations: network-first (with 2.5s slow-network timeout) so updates arrive cleanly while repeat/slow visits stay fast
  if (req.mode === 'navigate') {
    event.respondWith(
      fetchWithTimeout(req, 2500)
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy));
          }
          return networkRes;
        })
        .catch(async () => {
          const cachedExact = await caches.match(url.pathname);
          if (cachedExact) return cachedExact;
          const cachedHome = await caches.match('/');
          if (cachedHome) return cachedHome;
          return new Response(
            '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sumo Party — Offline</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:linear-gradient(180deg,#a87c52 0%,#754c29 100%);color:#3b2010;font-family:"Trebuchet MS",Arial,sans-serif;text-align:center;padding:24px;}.card{background:linear-gradient(180deg,#fffdf5,#fbf1da);border:4px solid #32c27b;outline:3px solid #0f5d39;border-radius:24px;padding:26px 22px;max-width:360px;box-shadow:0 8px 0 #198d56,0 16px 32px rgba(34,15,4,0.45);}h1{color:#ff6b00;margin:0 0 10px;font-size:24px;}p{color:#69442a;line-height:1.5;font-weight:bold;margin:0;}</style></head><body><div class="card"><h1>Sumo Party is Offline</h1><p>Online multiplayer rooms, chat, and friends require an active internet connection. Reconnect and refresh to continue.</p></div></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=UTF-8' } }
          );
        })
    );
    return;
  }

  // config.js must always reflect current deploy without stale cache
  if (url.pathname === '/shared/config.js' || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      fetchWithTimeout(req, 2000)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Shared CSS/JS: stale-while-revalidate for near-instant repeat visits while fetching fresh updates in background
  if (url.pathname.startsWith('/shared/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const netPromise = fetch(req)
          .then((res) => {
            if (res && res.status === 200 && res.type === 'basic') {
              cache.put(req, res.clone());
            }
            return res;
          })
          .catch(() => null);
        return cached || (await netPromise) || Response.error();
      })
    );
    return;
  }

  // Static binary icons, images, and audio: cache-first / stale-while-revalidate
  if (isSafeStaticPath(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && res.status === 200 && res.type === 'basic') {
            cache.put(req, res.clone());
          }
          return res;
        } catch {
          return Response.error();
        }
      })
    );
  }
});
