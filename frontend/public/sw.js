const CACHE_VERSION = 'v51';
const CACHE_NAME = `sumo-party-${CACHE_VERSION}`;

// Core shell + critical audio + self-hosted font assets precached so repeat visits & offline play work instantaneously
const STATIC_ASSETS = [
  '/',
  '/logo.png',
  '/favicon.ico?v=51',
  '/favicon-32.png?v=51',
  '/manifest.webmanifest',
  '/assets/dojo-loading-bg.webp',
  '/assets/frames/wooden-frame.png',
  '/assets/fonts/luckiest-guy-400-latin.woff2',
  '/assets/fonts/luckiest-guy-400-latin-ext.woff2',
  '/assets/fonts/lilita-one-400-latin.woff2',
  '/assets/fonts/lilita-one-400-latin-ext.woff2',
  '/assets/fonts/fredoka-500-latin.woff2',
  '/assets/fonts/fredoka-500-latin-ext.woff2',
  '/assets/fonts/fredoka-600-latin.woff2',
  '/assets/fonts/fredoka-600-latin-ext.woff2',
  '/assets/fonts/fredoka-700-latin.woff2',
  '/assets/fonts/fredoka-700-latin-ext.woff2',
  '/icons/emblem-192.png',
  '/icons/emblem-512.png',
  '/icons/emblem-512-maskable.png',
  '/icons/emblem-apple-touch.png',
  '/icons/emblem-logo.png',
  '/icons/og-share.png',
  '/shared/fonts.css?v=51',
  '/shared/theme.css?v=51',
  '/shared/arena.css?v=51',
  '/shared/arena-renderer.js?v=51',
  '/shared/audio-engine.js',
  '/shared/audio-settings-ui.js',
  '/shared/auth-client.js?v=51',
  '/shared/chat-widget.js?v=51',
  '/shared/config.js',
  '/shared/dojo-env.js',
  '/shared/loading-screen.js?v=51',
  '/shared/sumo-physics.js?v=51',
  '/shared/net-sync.js?v=51',
  '/shared/notifications.js',
  '/shared/pwa-install.js?v=51',
  '/assets/audio/music/bgm-home.mp3',
  '/assets/audio/music/bgm-lobby.mp3',
  '/assets/audio/ui/ui-primary.mp3',
  '/assets/audio/ui/ui-secondary.mp3',
  '/assets/audio/ui/ui-play.mp3',
  '/assets/audio/ui/ui-popup-open.mp3',
  '/assets/audio/ui/ui-popup-close.mp3'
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
    pathname.startsWith('/assets/') ||
    pathname === '/logo.png' ||
    pathname === '/favicon.ico' ||
    pathname === '/favicon-32.png' ||
    pathname === '/manifest.webmanifest'
  );
}

function fetchWithTimeout(req, timeoutMs) {
  return Promise.race([
    fetch(req),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Network timeout')), timeoutMs))
  ]);
}

async function createRangeResponse(fullRes, rangeHeader) {
  const buf = await fullRes.arrayBuffer();
  const total = buf.byteLength;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHeader || '').trim());
  if (!match) {
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': fullRes.headers.get('Content-Type') || 'audio/mpeg',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(total)
      }
    });
  }

  let start = match[1] ? parseInt(match[1], 10) : 0;
  let end = match[2] ? parseInt(match[2], 10) : (total - 1);
  if (!match[1] && match[2]) {
    // Suffix byte range: bytes=-N
    const suffixLen = parseInt(match[2], 10);
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }
  end = Math.min(end, total - 1);
  const sliced = buf.slice(start, end + 1);
  return new Response(sliced, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': fullRes.headers.get('Content-Type') || 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(sliced.byteLength)
    }
  });
}

async function handleAudioRequest(req, url) {
  const cache = await caches.open(CACHE_NAME);
  const cacheKey = url.pathname;
  let fullRes = await cache.match(cacheKey);

  if (!fullRes) {
    try {
      const cleanReq = new Request(url.origin + url.pathname, {
        method: 'GET',
        credentials: 'same-origin'
      });
      const netRes = await fetch(cleanReq);
      if (netRes && netRes.status === 200 && netRes.type === 'basic') {
        await cache.put(cacheKey, netRes.clone());
        fullRes = netRes;
      } else if (netRes && netRes.ok) {
        fullRes = netRes;
      }
    } catch {
      fullRes = null;
    }
  }

  if (!fullRes) {
    try {
      return await fetch(req);
    } catch {
      return Response.error();
    }
  }

  const rangeHeader = req.headers.get('range');
  if (rangeHeader) {
    return createRangeResponse(fullRes, rangeHeader);
  }
  return fullRes;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or cache API calls, private admin routes, health checks, SW script, or authenticated requests
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/admin') ||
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

  // Shared JS/CSS/config, icons & manifest: network-first with cache fallback so updates apply promptly
  if (url.pathname.startsWith('/shared/') || url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      fetchWithTimeout(new Request(req.url, { cache: 'no-cache' }), 1800)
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

  // Audio assets: cache-first full MP3 + clean 206 Partial Content Range slicing
  if (url.pathname.startsWith('/assets/audio/')) {
    event.respondWith(handleAudioRequest(req, url));
    return;
  }

  // Other static binary icons & images: cache-first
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
