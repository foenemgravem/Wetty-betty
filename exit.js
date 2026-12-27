// Leaving an open bet early: is the cash-out offer fair, and what to bet on the other side to end up the same either way.
'use strict';
/* global $, esc, head, many, money, odd, plus, sheet -- app.js */
/* global Ask -- ask.js */
/* global Calc -- calc.js */
const Exit = (() => {
  const CUT = 1.045; // two sides of a line usually add up to about 104.5%
  let bet = null;
  const typed = text => Ask.odds(String(text).replace('−', '-')),
    chance = odds => 1 / Calc.dec(odds) / CUT,
    left = b => b.legs.filter(l => l.result === 'open'),
    /** What the bet pays if it hits, a bonus bet without its stake. */
    pays = b => Calc.pays(b);

  /** Holding is worth the payout times the chance; an offer is fair when it comes close to that. */
  function offer(b, p, amount) {
    const worth = pays(b) * p;
    if (amount === null)
      return `Holding it is worth about ${money(Calc.cents(worth))}: ${Math.round(100 * p)}% of ${money(pays(b))}.`;
    const short = 1 - amount / worth;
    return `Holding it is worth about ${money(Calc.cents(worth))}. ${
      short > 0.03
        ? `Their offer is ${Math.round(100 * short)}% under that, so cashing out costs you on average.`
        : 'Their offer is as good as holding.'
    }`;
  }
  /** The bet on the other side that makes both endings pay the same. */
  function hedge(b, odds) {
    const other = pays(b) / Calc.dec(odds),
      end = pays(b) - other - (b.bonus ? 0 : b.stake);
    return `${money(Calc.cents(other))} on the other side at ${odd(odds)} ends at ${plus(Calc.cents(end)) || '$0'} either way.`;
  }
  function open(b) {
    bet = b;
    const l = left(b),
      now = l.map(
        (x, i) =>
          /* HTML */ `<label
            ><span>Odds now: ${esc(x.pick || x.event)}</span
            ><input
              class="x-now"
              data-i="${i}"
              inputmode="text"
              autocomplete="off"
              placeholder="−120"
              value="${x.odds ? odd(x.odds) : l.length === 1 && b.legs.length === 1 ? odd(b.odds) : ''}"
          /></label>`,
      );
    sheet(
      /* HTML */ `${head('Cash out or hold?', 'Close')}
        <p class="sub">
          ${esc(b.app)}, pays ${money(pays(b))}.
          ${l.length === b.legs.length ? '' : `${many(b.legs.length - l.length, 'leg')} done. `}Put in the odds the app
          shows now, and what it offers.
        </p>
        ${now.join('')}<label
          ><span>They offer</span><input id="x-offer" inputmode="decimal" autocomplete="off" placeholder="$20"
        /></label>
        <p id="x-say" role="status"></p>
        ${l.length === 1 ? '<h3>Or bet the other side</h3><label><span>Odds of the other side</span><input id="x-other" inputmode="text" autocomplete="off" placeholder="+110"></label><p id="x-hedge" role="status"></p>' : ''}`,
    );
    work();
  }
  function work() {
    const odds = [...document.querySelectorAll('.x-now')].map(e => typed(e.value)),
      known = odds.every(Boolean),
      other = $('#x-other') && typed($('#x-other').value);
    $('#x-say').textContent = known
      ? offer(
          bet,
          odds.reduce((p, o) => p * chance(o), 1),
          Ask.num($('#x-offer').value),
        )
      : 'Fill in the odds of every leg still open.';
    if ($('#x-hedge')) $('#x-hedge').textContent = other ? hedge(bet, other) : '';
  }
  function input(e) {
    if (!e.classList.contains('x-now') && !/^x-/.test(e.id)) return false;
    work();
    return true;
  }
  return { open, input, offer, hedge };
})();
