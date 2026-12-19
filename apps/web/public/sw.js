/*
 * SWG360 operator tablet: service worker.
 *
 * Keeps what the tablet needs to go on without network:
 *   - the tablet's pages (/hub...), network first, the kept copy when there is no network;
 *   - the app's scripts, styles and fonts (/_next/static, file names change with every build), kept first;
 *   - the data the tablet's pages last read from the API (GET only), network first, kept per person.
 * Nothing else is touched: other pages, and every write, go to the network as before.
 * Actions done without network are kept by the page itself (lib/offline/outbox.ts), not here.
 *
 * A service worker needs https (or localhost). On plain http the tablet still
 * keeps its actions; only a reload without network needs this file.
 */
const VERSION = 'swg360-tablet-v1';
const PAGES = `${VERSION}-pages`;
const STATIC = `${VERSION}-static`;
const DATA = `${VERSION}-data`;
const MAX_DATA = 400;
const NETWORK_WAIT_MS = 8000;

const OFFLINE_PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SWG360</title>
<style>body{font-family:system-ui,sans-serif;background:#0b1310;color:#e8f0ec;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
main{max-width:34rem;padding:2rem;text-align:center}h1{font-size:1.5rem}a{display:inline-block;margin-top:1.5rem;padding:.9rem 1.6rem;border-radius:.9rem;background:#1f8a5c;color:#fff;text-decoration:none;font-weight:700}</style></head>
<body><main><h1>No network</h1><p>This page was not opened on this tablet before the network dropped.</p>
<p dir="rtl" lang="ar">لا توجد شبكة. لم تُفتح هذه الصفحة على هذا الجهاز قبل انقطاع الشبكة.</p>
<a href="/hub">Tablet home · شاشة الجهاز</a></main></body></html>`;

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('swg360-tablet-') && !name.startsWith(VERSION)) await caches.delete(name);
    await self.clients.claim();
  })());
});

// The page names what it already loaded before this worker took over, so a reload without network finds it.
self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'keep' || !Array.isArray(msg.urls)) return;
  event.waitUntil((async () => {
    for (const u of msg.urls.slice(0, 300)) {
      try {
        const url = new URL(u, self.location.origin);
        if (url.origin !== self.location.origin) continue;
        if (url.pathname.startsWith('/_next/static/')) {
          const cache = await caches.open(STATIC);
          if (!(await cache.match(url.href))) await cache.add(url.href);
        } else if (url.pathname.startsWith('/hub')) {
          const res = await fetch(url.pathname, { credentials: 'same-origin' });
          if (res.ok) await (await caches.open(PAGES)).put(url.pathname, res);
        }
      } catch (_) { /* best effort */ }
    }
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname === '/logo.png' || url.pathname === '/manifest.json') {
    event.respondWith(keptFirst(req));
    return;
  }
  if (req.mode === 'navigate' && url.pathname.startsWith('/hub')) {
    event.respondWith(page(req, url));
    return;
  }
  if (url.pathname.startsWith('/api/v1/') && !url.pathname.startsWith('/api/v1/auth/refresh')) {
    event.respondWith(data(event, req, url));
  }
});

async function keptFirst(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

/** Network, but give up after a while and answer from the kept copy. */
function networkOr(req, kept) {
  return new Promise((resolve, reject) => {
    let done = false;
    const fallback = async (err) => {
      if (done) return;
      const hit = await kept();
      if (hit) { done = true; resolve(hit); } else if (err) { done = true; reject(err); }
    };
    const timer = setTimeout(() => fallback(null), NETWORK_WAIT_MS);
    fetch(req).then((res) => { clearTimeout(timer); if (!done) { done = true; resolve(res); } }, (err) => { clearTimeout(timer); fallback(err || new Error('offline')); });
  });
}

async function page(req, url) {
  const cache = await caches.open(PAGES);
  try {
    const res = await networkOr(req, () => cache.match(url.pathname));
    if (res.ok && res.type === 'basic' && !res.redirected) cache.put(url.pathname, res.clone());
    return res;
  } catch (_) {
    return (await cache.match(url.pathname)) || new Response(OFFLINE_PAGE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

/** Only for the tablet's pages, and kept per person: a shared tablet never shows one person's data to another. */
async function data(event, req, url) {
  const client = event.clientId ? await self.clients.get(event.clientId) : null;
  const fromTablet = client && new URL(client.url).pathname.startsWith('/hub');
  if (!fromTablet) return fetch(req);
  const who = personOf(req.headers.get('Authorization'));
  if (!who) return fetch(req);
  const key = new Request(`${url.origin}${url.pathname}${url.search}${url.search ? '&' : '?'}__who=${encodeURIComponent(who)}`);
  const cache = await caches.open(DATA);
  try {
    const res = await networkOr(req, () => cache.match(key));
    if (res.ok && !res.headers.has('X-Kept')) {
      const copy = res.clone();
      const headers = new Headers(copy.headers);
      headers.set('X-Kept', new Date().toISOString());
      await cache.put(key, new Response(await copy.blob(), { status: copy.status, statusText: copy.statusText, headers }));
      trim(cache);
    }
    return res;
  } catch (_) {
    const hit = await cache.match(key);
    return hit || Response.error();
  }
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_DATA; i++) await cache.delete(keys[i]);
}

/** The person a token belongs to (its `sub`); the signature is the server's business. */
function personOf(auth) {
  try {
    const token = (auth || '').replace(/^Bearer\s+/i, '');
    const part = token.split('.')[1];
    if (!part) return null;
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return json.sub || json.id || json.userId || null;
  } catch (_) {
    return null;
  }
}
