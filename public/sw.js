// Offline support. Kept deliberately simple:
// - /_astro/* (hashed, never change): cache first
// - /data/*.json and /pagefind/*: served from cache at once, refreshed in the background
// - pages: network first, the cached copy when offline
// - /api/* is never cached (progress syncs when you are back online)
const VERSION = 'v1';
const STATIC = `static-${VERSION}`;
const PAGES = `pages-${VERSION}`;
const DATA = `data-${VERSION}`;
const PRECACHE = ['/', '/dashboard/', '/mix/', '/review/', '/drill/', '/offline/'];
const PRECACHE_DATA = ['/data/cards.json', '/data/study.json', '/data/commands.json', '/data/errors.json', '/data/fill.json', '/data/tasks.json', '/data/exams.json', '/data/scenarios.json'];

/** Cache a page and the scripts and styles it loads, so it can start offline. */
async function cachePage(url, pages, stat) {
  const res = await fetch(url);
  if (!res.ok) return;
  await pages.put(url, res.clone());
  const html = await res.text();
  const assets = new Set([...html.matchAll(/(?:src|href)="(\/_astro\/[^"]+)"/g)].map((m) => m[1]));
  // module scripts import their chunks: follow one level of imports
  for (const a of [...assets]) {
    if (!a.endsWith('.js')) continue;
    try {
      const js = await (await fetch(a)).text();
      for (const m of js.matchAll(/["'](\.\/[^"']+\.js)["']/g)) assets.add(new URL(m[1], location.origin + a).pathname);
    } catch {}
  }
  await Promise.all([...assets].map((a) => stat.add(a).catch(() => {})));
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const pages = await caches.open(PAGES);
      const data = await caches.open(DATA);
      const stat = await caches.open(STATIC);
      // one failure must not stop the install
      await Promise.all([
        ...PRECACHE.map((u) => cachePage(u, pages, stat).catch(() => {})),
        ...PRECACHE_DATA.map((u) => data.add(u).catch(() => {})),
      ]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      const keep = new Set([STATIC, PAGES, DATA]);
      for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

async function cacheFirst(req) {
  const c = await caches.open(STATIC);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, event) {
  const c = await caches.open(DATA);
  const hit = await c.match(req);
  const fresh = fetch(req)
    .then((res) => {
      if (res.ok) c.put(req, res.clone());
      return res;
    })
    .catch(() => null);
  if (hit) {
    event.waitUntil(fresh);
    return hit;
  }
  return (await fresh) || new Response('{"error":"offline"}', { status: 503, headers: { 'content-type': 'application/json' } });
}

async function networkFirst(req) {
  const c = await caches.open(PAGES);
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') {
      c.put(req, res.clone());
      // the scripts of a page you open are cached by the cache-first rule as they load
    }
    return res;
  } catch {
    const hit = (await c.match(req, { ignoreSearch: true })) || (await c.match('/offline/'));
    return hit || new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain' } });
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/_astro/')) return e.respondWith(cacheFirst(req));
  if (url.pathname.startsWith('/data/') || url.pathname.startsWith('/pagefind/')) return e.respondWith(staleWhileRevalidate(req, e));
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) return e.respondWith(networkFirst(req));
});
