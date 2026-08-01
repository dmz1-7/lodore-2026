/* Lodore River Guide — service worker.
   Cache-first offline. Clean update flow: a new version waits until the user taps
   "update" (never tears down the working cache mid-download). Reports precache
   progress + cache status to the page so the "Saved for offline" badge is honest. */
const VERSION = 'lodore-2026-08-01.1';
const CACHE = 'lodore-' + VERSION;
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './lodore_landmarks.gpx'];

function postAll(msg) {
  self.clients.matchAll({ includeUncontrolled: true }).then(cs => cs.forEach(c => c.postMessage(msg)));
}

async function precache() {
  const cache = await caches.open(CACHE);
  let done = 0;
  for (const url of ASSETS) {
    try {
      if (url === './index.html') { done++; postAll({ type: 'PRECACHE', done, total: ASSETS.length }); continue; } // served from './'
      const resp = await fetch(url, { cache: 'reload' });
      await cache.put(url, resp.clone());
      if (url === './') await cache.put('./index.html', resp.clone()); // one download, two keys
      done++; postAll({ type: 'PRECACHE', done, total: ASSETS.length });
    } catch (e) {
      postAll({ type: 'PRECACHE', error: url, done, total: ASSETS.length });
    }
  }
}

self.addEventListener('install', e => { e.waitUntil(precache()); }); // NOTE: no skipWaiting — wait for user opt-in

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE && k.indexOf('lodore') === 0).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
  if (d.type === 'STATUS') {
    e.waitUntil((async () => {
      const cache = await caches.open(CACHE);
      let present = 0, bytes = 0; const items = [];
      for (const url of ASSETS) {
        const r = await cache.match(url); const ok = !!r;
        if (ok) { present++; try { const b = await r.clone().blob(); bytes += b.size; } catch (_) {} }
        items.push({ url, ok });
      }
      const msg = { type: 'STATUS', version: VERSION, present, total: ASSETS.length, allPresent: present === ASSETS.length, bytes, items };
      if (e.ports && e.ports[0]) e.ports[0].postMessage(msg); else postAll(msg);
    })());
  }
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(r => {
      if (r) return r;
      if (e.request.mode === 'navigate') return caches.match('./index.html').then(x => x || fetch(e.request));
      return fetch(e.request);
    })
  );
});
