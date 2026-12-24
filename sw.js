/* Tilawa service worker: keeps the app's own files on the phone so it opens fast, and keeps each surah's text
   and each mushaf page once it has been opened, so reading works offline. Recitation audio always streams from the reciters' servers.
   The page itself is fetched fresh first (so new versions arrive at once) and falls back to the stored copy after 4 s or offline. */
const CACHE = 'tl-shell-14';
const TEXT = 'tl-text-1';
const PAGES = 'tl-pages-1';
const WAIT = 4000;
const local = (u) => !/^[a-z]+:|^\/\/|^#/i.test(u);
function assetsIn(html) {
  const out = new Set();
  for (const m of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) if (local(m[1])) out.add(m[1]);
  for (const m of html.matchAll(/url\(([^)'"]+)\)/g)) if (local(m[1])) out.add(m[1]);
  return [...out];
}
async function storePage(res) {
  const c = await caches.open(CACHE), html = await res.clone().text(), keep = new Set(assetsIn(html).map((u) => new URL(u, self.registration.scope).href));
  await c.put(self.registration.scope, res);
  for (const req of await c.keys()) if (/\?v=/.test(req.url) && !keep.has(req.url)) await c.delete(req);   // drop old versions of app.js etc.
  return html;
}
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const res = await fetch(self.registration.scope, { cache: 'no-cache' });
  if (res.ok) {
    const html = await storePage(res), c = await caches.open(CACHE);
    await Promise.all(assetsIn(html).map((u) => c.add(u).catch(() => {})));
  }
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE && k !== TEXT && k !== PAGES) await caches.delete(k);
  await self.clients.claim();
})()));
function fresh(req, key) {
  return new Promise((resolve, reject) => {
    let done = false;
    const fallback = async () => { const hit = await caches.match(key || req, { ignoreSearch: !!key }); if (hit && !done) { done = true; resolve(hit); } return hit; };
    const t = setTimeout(fallback, WAIT);
    fetch(req).then(async (res) => {
      clearTimeout(t);
      if (res.ok) { if (key) await storePage(res.clone()); else await (await caches.open(CACHE)).put(req, res.clone()); }
      else if (res.type !== 'opaqueredirect' && await fallback()) return;
      if (!done) { done = true; resolve(res); }
    }).catch(async () => { clearTimeout(t); if (!(await fallback()) && !done) reject(new Error('offline')); });
  });
}
async function stored(req, name = CACHE) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') (await caches.open(name)).put(req, res.clone());
  return res;
}
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('range')) return;   // recitation audio: untouched
  const home = new URL(self.registration.scope).pathname;
  if (req.mode === 'navigate') { if (url.pathname === home || url.pathname === home + 'index.html') e.respondWith(fresh(req, self.registration.scope)); return; }
  if (/\/data\/text\/\d{3}\.json$/.test(url.pathname)) e.respondWith(stored(req, TEXT));   // the Quran text never changes
  else if (/\/data\/mushaf\/\d{3}\.bin$/.test(url.pathname)) e.respondWith(stored(req, PAGES));   // nor do the printed pages
  else if (/\.json$|\.webmanifest$/.test(url.pathname)) e.respondWith(fresh(req));
  else e.respondWith(stored(req));
});
