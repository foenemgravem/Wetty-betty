// How to put the app on the Home Screen: a card shown in a browser tab until that's done or the card is closed. A page
// can't install itself on an iPhone. The way in is Safari's Share menu, so the card spells out the taps. Chrome on
// Android does let a page offer an Install button, and there the card has one.
(() => {
  'use strict';
  const SEEN = 'bet-tracker-install', // under this name since the first version
    installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    iphone =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  let seen = false;
  try {
    seen = !!localStorage.getItem(SEEN);
  } catch (e) {
    /* nothing can be remembered here: the card shows on each visit */
  }
  if (installed || seen) return;

  const STEPS = /* HTML */ `<ol>
      <li>
        Tap <b>•••</b> in Safari's bar, then <b>Share</b>. On an older iPhone the Share button is in the bar itself.
      </li>
      <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
      <li>Tap <b>Add</b>.</li>
    </ol>
    <p class="sub">Not in the list? Then this page is open inside another app. Open it in Safari and look again.</p>`;
  /** Shows the card. offer is Chrome's install prompt where the browser has one. */
  function show(offer) {
    const card = document.createElement('aside');
    card.id = 'install';
    card.setAttribute('aria-label', 'Install');
    card.innerHTML =
      '<h2>Put this on your Home Screen</h2>' +
      (offer ? '<p>It opens like any other app, full screen, and works without a connection.</p>' : STEPS) +
      '<p class="acts">' +
      (offer ? '<button type="button" class="btn" data-install="yes">Install</button>' : '') +
      '<button type="button" class="btn quiet" data-install="no">Not now</button></p>';
    card.addEventListener('click', e => {
      const answer = e.target.closest('[data-install]');
      if (!answer) return;
      if (answer.dataset.install === 'yes') offer.prompt();
      try {
        localStorage.setItem(SEEN, '1');
      } catch (e2) {
        /* asked again next time */
      }
      card.remove();
    });
    document.body.append(card);
  }
  if (iphone) show(null);
  else
    addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      show(e);
    });
})();
