// Keeps the app on its newest version, and working with no connection. The service worker (sw.js) stores the app's
// files. When a newer version has been fetched and takes over, the page starts again on it, waiting first for an open
// sheet to close so that nothing being typed is lost.
(() => {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  const worker = navigator.serviceWorker,
    updating = !!worker.controller, // on the very first visit the page already is the newest
    restart = () => (document.querySelector('dialog[open]') ? setTimeout(restart, 1000) : location.reload());
  worker.addEventListener('controllerchange', () => updating && restart());
  worker
    .register('sw.js')
    .then(registration =>
      // An app left open for days is never loaded again, so it looks for a newer version each time it comes back.
      document.addEventListener(
        'visibilitychange',
        () => document.visibilityState === 'visible' && registration.update().catch(() => {}),
      ),
    )
    .catch(() => {});
})();
