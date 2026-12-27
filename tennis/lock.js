// The lock on the phone app. Its address is public, so the numbers are stored locked (build.py) and none of the app
// runs until this browser holds the key. The key comes once, at the end of the owner's own link (.../#k=KEY). It is
// kept on the device and never sent anywhere: a browser keeps the part of an address after the # to itself.
//
// This is the only script index.html loads itself. With the right key it loads the app's scripts, which its own tag
// names in order; without it, it shows a place to paste the link.
(() => {
  'use strict';
  const KEPT = 'bet-tracker-key',
    PROOF = 'picks.json', // a small locked file every app has: a key that opens it is the right key
    HEAD = 17, // a locked file starts with "LOCK1" and the 12 bytes its lock was set with
    scripts = document.currentScript.dataset.app.split(' '),
    plain = window.fetch.bind(window);
  let key = null;

  /** The page asks for its numbers by their plain names. They are fetched locked and handed over opened. */
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.endsWith('.json')) return plain(input, init);
    const answer = await plain(url.origin + url.pathname + '.lock' + url.search, init);
    if (!answer.ok) return answer;
    const locked = new Uint8Array(await answer.arrayBuffer()),
      opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: locked.slice(5, HEAD) }, key, locked.slice(HEAD));
    return new Response(opened, { headers: { 'content-type': 'application/json' } });
  };
  /** True when a key opens the proof file. Throws only when the file can't be fetched, which says nothing of the key. */
  async function fits(text) {
    let answer;
    try {
      const raw = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
      answer = await fetch(PROOF, { cache: 'no-cache' });
    } catch (e) {
      key = null;
      if (e instanceof TypeError) throw e; // no connection
      return false; // not a key at all, or not this app's key
    }
    if (!answer.ok) throw new TypeError(`${PROOF} answered ${answer.status}`);
    return true;
  }
  function remembered() {
    try {
      return localStorage.getItem(KEPT);
    } catch (e) {
      return null;
    }
  }
  /** Keeps the key on the device and in the address, so that an icon made from this page carries it too. */
  function remember(text) {
    try {
      localStorage.setItem(KEPT, text);
    } catch (e) {
      /* kept in the address only */
    }
    history.replaceState(null, '', '#k=' + text);
  }
  /** Loads the app's scripts one after the other, as index.html would have. */
  const run = () =>
    scripts.reduce(
      (before, src) =>
        before.then(
          () =>
            new Promise((done, failed) => {
              const tag = Object.assign(document.createElement('script'), { src, onload: done, onerror: failed });
              document.body.append(tag);
            }),
        ),
      Promise.resolve(),
    );
  /** What a pasted link or key holds: the key itself. */
  const keyIn = text => ((text.match(/k=([\w-]+)/) || [])[1] || text).trim();
  async function open(text) {
    if (!(await fits(text))) return false;
    remember(text);
    await run();
    return true;
  }
  /** The locked screen: a line on why, and a place to paste the link. */
  function ask(why) {
    document.getElementById('main').innerHTML = /* HTML */ `<section class="court">
        <div class="wrap">
          <div class="top"><h1>Bet tracker</h1></div>
          <p class="rec" role="status">${why}</p>
        </div>
      </section>
      <form class="wrap" id="unlock">
        <p>This app opens with its owner's link. Paste the link, or the key at its end.</p>
        <label
          ><span>Link or key</span><input id="key" autocomplete="off" autocapitalize="off" spellcheck="false"
        /></label>
        <p><button type="submit" class="btn">Unlock</button></p>
      </form>`;
    document.getElementById('unlock').addEventListener('submit', e => {
      e.preventDefault();
      open(keyIn(document.getElementById('key').value))
        .then(fit => fit || ask("That isn't this app's key."))
        .catch(() => ask("No connection, so the key couldn't be checked."));
    });
  }

  (async () => {
    const given = (location.hash.match(/[#&]k=([\w-]+)/) || [])[1];
    for (const text of [given, remembered()]) if (text && (await open(text))) return;
    ask(given ? "That link doesn't open this app." : 'Locked.');
  })().catch(() => ask('No connection. The first time it opens, the app needs one.'));
})();
