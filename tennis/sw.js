// Keeps the app working without a connection. Every file of the app, its locked numbers included, is stored when a
// version is first seen and served from that store from then on. A newer version is fetched in the background and
// takes over once all of it has arrived. Requests to other sites (where the tennis app reads its matches) pass
// straight through.
//
// build.py writes the next two lines: VERSION changes whenever one of the files does.
const VERSION = '6fd8250f9709';
const FILES = ["./", "app.js", "base.css", "engine.js", "icon-180.png", "icon-192.png", "icon-512.png", "index.html", "install.js", "lock.js", "manifest.webmanifest", "meta.json.lock", "model.js", "places.json.lock", "players.json.lock", "proof.json.lock", "sources.js", "styles.css", "update.js"];
// Two apps live at one address (one in a folder of the other), so each names its store after its own place.
const MINE = `app:${self.registration.scope}:`,
  STORE = MINE + VERSION,
  FIRST = /^(app-[0-9a-f]{12}|numbers)$/; // the stores of the first release

/**
 * Fetches one of the app's files as it is online now and stores it. The version goes along as a query, which the host
 * ignores, so that no cache on the way can hand back the file of an earlier version.
 */
async function fetchInto(store, file) {
  const answer = await fetch(`${file}?v=${VERSION}`, { cache: 'reload' });
  if (!answer.ok) throw new Error(`${file} answered ${answer.status}`);
  await store.put(file, answer);
}
self.addEventListener('install', event =>
  event.waitUntil(
    caches
      .open(STORE)
      .then(store => Promise.all(FILES.map(file => fetchInto(store, file))))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', event =>
  event.waitUntil(
    caches
      .keys()
      .then(names => names.filter(name => (name.startsWith(MINE) && name !== STORE) || FIRST.test(name)))
      .then(old => Promise.all(old.map(name => caches.delete(name))))
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    caches
      .open(STORE)
      .then(store => store.match(request, { ignoreSearch: true }))
      .then(kept => kept || fetch(request)),
  );
});
