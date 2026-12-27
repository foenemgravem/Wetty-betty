// The page's host on a phone without Claude. Inside Claude the app around the page hands it window.claude; here this
// file hands it the same few things, kept on the device: a database (in localStorage), a user and a way to save files.
// What needs Claude itself (reading a slip from a photo, the look-ups) isn't offered, and the page hides those by itself.
(() => {
  'use strict';
  if (window.claude) return;
  const KEY = 'bet-tracker-db',
    copy = value => JSON.parse(JSON.stringify(value));

  // ---------------------------------------------------------------- the database
  let stored = new Map();
  try {
    stored = new Map(Object.entries(JSON.parse(localStorage.getItem(KEY)) || {}));
  } catch (e) {
    /* nothing stored yet, or nowhere to store: the page starts empty */
  }
  const listeners = new Set();
  /** Writes everything to the device. A change that doesn't fit is taken back and reported the way Claude's database does. */
  function keep(undo) {
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(stored)));
    } catch (e) {
      undo();
      throw Object.assign(new Error('no room left on this device'), { code: 'quota_exceeded' });
    }
  }
  const inside = (folder, path) => path.startsWith(folder + '/') && !path.slice(folder.length + 1).includes('/'),
    snapshot = folder => ({
      docs: [...stored]
        .filter(([path]) => inside(folder, path))
        .map(([path, value]) => ({ id: path.slice(folder.length + 1), exists: true, data: () => copy(value) })),
      metadata: { fromCache: false, hasPendingWrites: false },
    }),
    tell = folder => listeners.forEach(l => l.folder === folder && setTimeout(() => l.notify(snapshot(folder)))),
    collection = folder => ({
      path: folder,
      doc: id => ({
        id,
        path: `${folder}/${id}`,
        async set(value) {
          const path = `${folder}/${id}`,
            old = stored.get(path);
          stored.set(path, copy(value));
          keep(() => (old === undefined ? stored.delete(path) : stored.set(path, old)));
          tell(folder);
        },
        async delete() {
          const path = `${folder}/${id}`,
            old = stored.get(path);
          stored.delete(path);
          keep(() => old !== undefined && stored.set(path, old));
          tell(folder);
        },
      }),
      onSnapshot(notify) {
        const listener = { folder, notify };
        listeners.add(listener);
        setTimeout(() => notify(snapshot(folder)));
        return () => listeners.delete(listener);
      },
    });

  // ---------------------------------------------------------------- files
  /** Hands a file to the phone's share sheet ("Save to Files"); a browser without one downloads it. */
  async function save({ filename, data }) {
    const type = filename.endsWith('.csv') ? 'text/csv' : 'application/json',
      file = new File([data], filename, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
      } catch (e) {
        if (e.name === 'AbortError') throw Object.assign(new Error('not saved'), { code: 'declined' });
        throw e;
      }
      return;
    }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: filename });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  // ---------------------------------------------------------------- what the page asks for
  const offered = { db: { collection }, user: { id: async () => 'me' }, downloads: { save } };
  window.claude = { use: async name => offered[name] || null };
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) {
    // When a newer version of the app has been fetched and takes over, the page starts again on it. The first visit
    // is taken over too, but there the page already is the newest.
    const updating = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => updating && location.reload());
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
