/* BCI – keeps the app's own files on the phone so it opens at once (the data always comes fresh from the server). */
const V = 'bci-v41', FILES = ['./', './index.html', './start.html', './room.html', './grow.html', './photos.html', './fert.html', './batch.html', './prop.html', './mgmt.html', './settings.html', './stations.html', './cf.js', './app.js', './fert.js', './moms.js', './style.css', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // the server data is never cached here
  if (/\/farm[^/]*$/.test(u.pathname)) return;   // the app of the farm manager is another app: not served and not kept by this one
  // network first (new versions show up at once), the kept copy when there is no connection
  // no-cache = always ask the server whether the file changed (a short answer when it did not), never the browser's 10-minute copy
  e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
/* the time-lapse photos downloaded in the background (Background Fetch): the download goes on when the app is closed (Android shows
   it as a download); when it ends the photos are put in the phone's store that photos.html reads (IndexedDB bci-frames / f) */
const fdbOpen = () => new Promise((ok) => { try { const r = indexedDB.open('bci-frames', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); } catch (e) { ok(null); } });
async function bgStore(reg) {
  const db = await fdbOpen(); if (!db) return 0; let n = 0;
  for (const rec of await reg.matchAll()) {
    try { const res = await rec.responseReady, j = await res.json(), w = new URL(rec.request.url).searchParams.get('w'), now = Date.now();
      const tx = db.transaction('f', 'readwrite'), st = tx.objectStore('f');
      (j.frames || []).forEach((f) => { if (f.b64) { st.put({ v: 'data:image/jpeg;base64,' + f.b64, at: now }, w + f.id); n++; } });
      await new Promise((ok) => { tx.oncomplete = ok; tx.onerror = ok; tx.onabort = ok; }); } catch (e) {}
  }
  return n;
}
const bgTell = async (msg) => (await self.clients.matchAll({ includeUncontrolled: true })).forEach((c) => c.postMessage(msg));
self.addEventListener('backgroundfetchsuccess', (e) => { e.waitUntil((async () => { const n = await bgStore(e.registration); try { await e.updateUI({ title: /-en$/.test(e.registration.id) ? '🎞 Time-lapse photos downloaded (' + n + ') – tap to open' : '🎞 תמונות הטיימלאפס ירדו (' + n + ') – לחץ לפתיחה' }); } catch (x) {} await bgTell({ tl: 'done', id: e.registration.id, n }); })()); });
self.addEventListener('backgroundfetchfail', (e) => { e.waitUntil((async () => { const n = await bgStore(e.registration); try { await e.updateUI({ title: /-en$/.test(e.registration.id) ? 'The time-lapse download did not finish – ' + n + ' photos kept' : 'הורדת הטיימלאפס לא הושלמה – ' + n + ' תמונות נשמרו' }); } catch (x) {} await bgTell({ tl: 'fail', id: e.registration.id, n }); })()); });
self.addEventListener('backgroundfetchabort', (e) => { e.waitUntil(bgTell({ tl: 'fail', id: e.registration.id, n: 0 })); });
self.addEventListener('backgroundfetchclick', (e) => { e.waitUntil(self.clients.openWindow('photos.html')); });
