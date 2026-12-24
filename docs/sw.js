// Opens the newest page when there is a connection and the last good copy when there is none. Tracks are kept once they have been heard.
const NAME = 'apothem.2-3729da47b38c', MUSIC = 'tracks-1', FILES = ['./', 'icon-192.png', 'icon-512.png', 'app.webmanifest'];
// "reload" goes past the browser's own cache, which could otherwise hand back the previous page and keep it here for good.
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
    const old = (await caches.keys()).filter(n => n.startsWith('apothem') && n !== NAME); await Promise.all(old.map(n => caches.delete(n))); await self.clients.claim();
    // The first version always opened its saved copy, so people were left on an old page: move them on once.
    if (old.some(n => n.startsWith('apothem-'))) for (const w of await self.clients.matchAll({ type: 'window' })) w.navigate(w.url).catch(() => { });
})()));
const saved = r => caches.match(r, { ignoreSearch: true });
async function page(r) {
    const net = fetch(new Request(r, { cache: 'no-cache' })).then(async a => { if (a.ok) await (await caches.open(NAME)).put('./', a.clone()); return a; });
    const late = new Promise((_, no) => setTimeout(no, 3000)); try { return await Promise.race([net, late]); } catch { return await saved('./') || net; }
}
async function track(r) { const a = await fetch(r); if (a.ok && a.status === 200) { const b = a.clone(); caches.open(MUSIC).then(c => c.put(r.url, b)).catch(() => { }); } return a; }
self.addEventListener('fetch', e => { const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin) return; e.respondWith(r.mode === 'navigate' ? page(r) : saved(r).then(a => a || (u.pathname.includes('/music/') ? track(r) : fetch(r)))); });
