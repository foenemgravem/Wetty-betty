// Keeps the app working without a connection. The app's own files are stored the first time a version is seen and
// served from that store from then on; the numbers (the .lock files) are fetched fresh every time, and the last copy
// is the fallback when there's no connection. Requests to other sites pass straight through.
//
// build.py writes the next two lines: a new VERSION makes the phone fetch the app's files again.
const VERSION = 'a406cb46c8a4';
const SHELL = ["./", "index.html", "styles.css", "app.js", "ask.js", "calc.js", "exit.js", "game.js", "lines.js", "live.js", "mac.js", "nba.js", "parlay.js", "research.js", "sheets.js", "stats.js", "tennis-engine.js", "tennis.js", "trends.js", "words.js", "lock.js", "local.js", "install.js", "local.css", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"];
const STORE = 'app-' + VERSION,
  NUMBERS = 'numbers';

self.addEventListener('install', event =>
  event.waitUntil(
    caches
      .open(STORE)
      .then(store => store.addAll(SHELL.map(file => new Request(file, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', event =>
  event.waitUntil(
    caches
      .keys()
      .then(names => Promise.all(names.filter(n => n.startsWith('app-') && n !== STORE).map(n => caches.delete(n))))
      .then(() => self.clients.claim()),
  ),
);
/** The numbers: from the network, or the last copy when there is no connection. */
async function fresh(request) {
  const store = await caches.open(NUMBERS);
  try {
    const answer = await fetch(request, { cache: 'no-store' });
    if (answer.ok) store.put(request, answer.clone());
    return answer;
  } catch (e) {
    const kept = await store.match(request);
    if (kept) return kept;
    throw e;
  }
}
self.addEventListener('fetch', event => {
  const { request } = event,
    url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith(
    url.pathname.endsWith('.lock')
      ? fresh(request)
      : caches.match(request, { ignoreSearch: true }).then(kept => kept || fetch(request)),
  );
});
