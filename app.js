// The Bet tracker's screens: Bets (add one, what's open, what's finished), Results and More. calc.js does the
// arithmetic and store.js keeps the bets; this file draws the screens and listens for taps.
'use strict';
/* global Calc, Store */
(() => {
  // The same names as the first version and the tracker inside Claude, so that old and new bets add up together.
  const BOOKS = ['BetMGM', 'Fanatics', 'FanDuel', 'DraftKings', 'bet365', 'Caesars', 'Polymarket', 'Kalshi', 'Other'],
    SPORTS = [
      'Tennis',
      'Soccer',
      'NFL',
      'NBA',
      'MLB',
      'NHL',
      'College football',
      'College basketball',
      'Mixed',
      'Other',
    ],
    RESULT = { open: 'Open', won: 'Won', lost: 'Lost', push: 'Refunded', cash: 'Cashed out' },
    TABS = [
      ['bets', 'Bets'],
      ['results', 'Results'],
      ['more', 'More'],
    ],
    PERIODS = [
      ['week', 'This week'],
      ['month', 'This month'],
      ['all', 'All time'],
    ],
    FINISHED_SHOWN = 15, // the finished bets listed before "Show all"
    MIXED = 'Mixed'; // the sport of a parlay across sports: a pick that already has a sport of its own keeps it
  const main = document.getElementById('main'),
    sheet = Object.assign(document.createElement('dialog'), { className: 'sheet' }),
    state = { tab: 'bets', period: 'all', all: false };
  document.body.append(sheet);

  // ------------------------------------------------------------------ words and numbers
  const esc = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`),
    dollars = x => '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    signed = x => (x > 0 ? '+' : x < 0 ? '−' : '') + dollars(x),
    tone = x => (x > 0 ? 'good' : x < 0 ? 'bad' : ''),
    oddsText = odds => (odds > 0 ? '+' : '−') + Math.abs(odds),
    many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`,
    date = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    dateAndTime = ms =>
      new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
    /** A moment the way a date-and-time field wants it, on this device's clock: 2026-12-31T09:41. */
    forField = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16),
    title = bet =>
      bet.legs.length > 1 ? `${bet.legs.length}-pick parlay` : bet.legs.length ? bet.legs[0].pick : 'Bet',
    find = id => Store.bets().find(bet => bet.id === id),
    options = (list, chosen) =>
      list.map(name => `<option${name === chosen ? ' selected' : ''}>${esc(name)}</option>`).join('');

  // ------------------------------------------------------------------ the message at the foot of the screen
  let fading;
  /** Says what just happened for a few seconds, with Undo when undo is given. */
  function toast(text, undo) {
    document.getElementById('toast')?.remove();
    clearTimeout(fading);
    const box = Object.assign(document.createElement('div'), { id: 'toast', textContent: text });
    box.setAttribute('role', 'status');
    if (undo) {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Undo' });
      button.addEventListener('click', () => {
        box.remove();
        undo();
        draw();
      });
      box.append(button);
    }
    // Inside the open sheet when there is one, so that the message isn't hidden behind it.
    (sheet.open ? sheet : document.body).append(box);
    fading = setTimeout(() => box.remove(), undo ? 7000 : 3500);
  }
  /** Runs a change to the stored bets. False, with the reason on screen, when the device has no room for it. */
  function stored(change) {
    try {
      change();
      return true;
    } catch (e) {
      toast('No room left on this phone. Save a backup, then delete old bets.');
      return false;
    }
  }

  // ------------------------------------------------------------------ the Bets screen
  function budget(bets) {
    const { limit } = Store.settings();
    if (!(limit > 0)) return '';
    const monday = Calc.monday(Date.now()),
      staked = Calc.cents(
        bets.filter(bet => bet.placed >= monday && !bet.bonus).reduce((total, bet) => total + bet.stake, 0),
      ),
      over = staked > limit;
    return /* HTML */ `<p class="card budget${over ? ' bad' : ''}">
      ${
        over
          ? `Over this week's budget by ${dollars(staked - limit)}.`
          : `This week: ${dollars(staked)} of your ${dollars(limit)} budget staked.`
      }
      <meter min="0" max="${limit}" value="${Math.min(staked, limit)}"></meter>
    </p>`;
  }
  /** One line under a bet's name: the money, the price, where and when. */
  const facts = bet =>
    `${dollars(bet.stake)}${bet.bonus ? ' bonus bet' : ''} to win ${dollars(Calc.toWin(bet))} · ${oddsText(bet.odds)}` +
    `${bet.app ? ' · ' + esc(bet.app) : ''} · ${date(bet.placed)}`;
  /** A parlay's picks as a list. It sits inside a button, where a real list isn't allowed, so it is made of spans. */
  const picks = bet =>
    bet.legs.length > 1
      ? `<span class="picks">${bet.legs.map(leg => `<span>${esc(leg.pick)}</span>`).join('')}</span>`
      : '';
  const openCard = bet =>
    /* HTML */ `<article class="card">
      <button type="button" class="bet" data-act="view" data-id="${esc(bet.id)}">
        <b>${esc(title(bet))}</b>${picks(bet)}<span class="sub">${facts(bet)}</span>
      </button>
      <div class="acts">
        <button type="button" class="btn small" data-act="won" data-id="${esc(bet.id)}">Won</button>
        <button type="button" class="btn small quiet" data-act="lost" data-id="${esc(bet.id)}">Lost</button>
        <button type="button" class="btn small quiet" data-act="view" data-id="${esc(bet.id)}">Other</button>
      </div>
    </article>`;
  const finishedRow = bet =>
    /* HTML */ `<button type="button" class="row" data-act="view" data-id="${esc(bet.id)}">
      <span><b>${esc(title(bet))}</b><span class="sub">${RESULT[bet.status]} · ${date(bet.placed)}</span></span>
      <span class="${tone(Calc.profit(bet))}">${signed(Calc.profit(bet))}</span>
    </button>`;
  function betsScreen(bets) {
    const total = Calc.sum(bets),
      open = bets.filter(bet => bet.status === 'open').reverse(),
      finished = bets.filter(Calc.settled).reverse(),
      shown = state.all ? finished : finished.slice(0, FINISHED_SHOWN),
      headline = total.profit > 0 ? 'Up ' : total.profit < 0 ? 'Down ' : '';
    return /* HTML */ `<header class="top">
        <div class="wrap">
          <h1>Bet tracker</h1>
          <p class="headline">${headline}${dollars(total.profit)}</p>
          <p class="sub">
            ${
              total.bets
                ? `${many(total.bets, 'finished bet')}: ${total.won} won, ${total.lost} lost` +
                  (total.other ? `, ${total.other} refunded or cashed out` : '')
                : 'No finished bets yet'
            }
          </p>
        </div>
      </header>
      <div class="wrap">
        ${budget(bets)}
        <button type="button" class="btn add" data-act="add">Add a bet</button>
        <h2>Open bets</h2>
        ${open.map(openCard).join('') || '<p class="card empty">Nothing open. Add a bet right after you place it.</p>'}
        <h2>Finished</h2>
        ${
          shown.length
            ? `<div class="card list">${shown.map(finishedRow).join('')}</div>`
            : '<p class="card empty">When a bet is over, tap Won or Lost and it moves here.</p>'
        }
        ${
          finished.length > shown.length
            ? `<button type="button" class="btn quiet" data-act="all">Show all ${finished.length}</button>`
            : ''
        }
      </div>`;
  }

  // ------------------------------------------------------------------ the Results screen
  const table = (heading, groups) =>
    /* HTML */ `<h2>${heading}</h2>
      <div class="card list">
        ${groups
          .map(
            g =>
              /* HTML */ `<p class="row">
                <span
                  ><b>${esc(g.name)}</b
                  ><span class="sub">${many(g.bets, 'bet')} · ${g.won} won, ${g.lost} lost</span></span
                >
                <span class="${tone(g.profit)}">${signed(g.profit)}</span>
              </p>`,
          )
          .join('')}
      </div>`;
  function resultsScreen(bets) {
    const starts = { week: Calc.monday(Date.now()), month: Calc.firstOfMonth(Date.now()), all: -Infinity },
      inPeriod = bets.filter(bet => bet.placed >= starts[state.period]),
      total = Calc.sum(inPeriod);
    return /* HTML */ `<header class="top">
        <div class="wrap"><h1>Results</h1></div>
      </header>
      <div class="wrap">
        <div class="chips">
          ${PERIODS.map(
            ([id, name]) =>
              `<button type="button" data-act="period" data-period="${id}" aria-pressed="${id === state.period}">${name}</button>`,
          ).join('')}
        </div>
        ${
          total.bets
            ? /* HTML */ `<div class="tiles">
                  <p class="card">
                    <span class="sub">Profit</span><b class="${tone(total.profit)}">${signed(total.profit)}</b>
                  </p>
                  <p class="card"><span class="sub">Record</span><b>${total.won} won, ${total.lost} lost</b></p>
                  <p class="card"><span class="sub">Staked</span><b>${dollars(total.staked)}</b></p>
                  <p class="card">
                    <span class="sub">Made per $100 staked</span
                    ><b class="${tone(total.roi)}">${total.staked ? signed(Calc.cents(total.roi * 100)) : 'n/a'}</b>
                  </p>
                </div>
                ${table('By sport', Calc.group(inPeriod, Calc.sportOf))}
                ${table(
                  'By sportsbook',
                  Calc.group(inPeriod, bet => bet.app || 'Other'),
                )}`
            : '<p class="card empty">No finished bets in this period.</p>'
        }
        <p class="sub note">
          Counts finished bets by the day they were placed. Refunds and cash-outs are in the profit and the count, but
          not in won or lost. Bonus bets aren't counted as money staked.
        </p>
      </div>`;
  }

  // ------------------------------------------------------------------ the More screen
  function moreScreen() {
    const { limit } = Store.settings();
    return /* HTML */ `<header class="top">
        <div class="wrap"><h1>More</h1></div>
      </header>
      <div class="wrap">
        <h2>Weekly budget</h2>
        <p class="sub">Optional. The Bets screen then shows how much of it you've staked since Monday.</p>
        <form id="limit-form" class="inline" novalidate>
          <input
            name="limit"
            inputmode="decimal"
            autocomplete="off"
            aria-label="Weekly budget in dollars"
            placeholder="No budget"
            value="${limit > 0 ? limit : ''}"
          />
          <button type="submit" class="btn small">Save</button>
        </form>

        <h2>Your bets</h2>
        <p class="sub">
          They are kept on this phone only. Save a backup now and then: removing the app from the Home Screen deletes
          them, and in a Safari tab an iPhone can clear them after a week without a visit.
        </p>
        <p><button type="button" class="btn quiet" data-act="backup">Save a backup</button></p>
        <p><button type="button" class="btn quiet" data-act="restore">Restore from a backup</button></p>
        <p><button type="button" class="btn quiet" data-act="csv">Save as a spreadsheet</button></p>

        <h2>How it works</h2>
        <ul class="how">
          <li>Add a bet right after you place it: what you picked, the odds and the stake.</li>
          <li>When it's over, tap <b>Won</b> or <b>Lost</b>. <b>Other</b> is for a refund or a cash-out.</li>
          <li>Odds are American: −110 means $110 wins $100, and +150 means $100 wins $150.</li>
          <li>For a parlay, list every pick and type the odds of the whole slip.</li>
          <li>A bonus bet's stake isn't your money: a win pays the winnings only, and a loss costs nothing.</li>
        </ul>
        <p class="sub note">If betting stops being fun: 1-800-GAMBLER, free, day and night.</p>
      </div>`;
  }

  function draw() {
    const bets = Store.bets(),
      screen = { bets: betsScreen, results: resultsScreen, more: moreScreen }[state.tab](bets);
    main.innerHTML = /* HTML */ `${screen}
      <nav class="tabs" aria-label="Screens">
        ${TABS.map(
          ([id, name]) =>
            `<button type="button" data-act="tab" data-tab="${id}"${id === state.tab ? ' aria-current="page"' : ''}>${name}</button>`,
        ).join('')}
      </nav>`;
  }

  // ------------------------------------------------------------------ the sheets
  function show(html) {
    sheet.innerHTML = html;
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }
  const sheetTop = heading =>
    /* HTML */ `<div class="sheet-top">
      <h2>${heading}</h2>
      <button type="button" class="close" data-act="close" aria-label="Close">×</button>
    </div>`;

  /** The form that adds a bet, or changes the one given. */
  function betForm(old) {
    const last = Store.bets().pop(), // a new bet starts with the sportsbook and sport of the one before it
      like = old || last,
      sport = like ? Calc.sportOf(like) : SPORTS[0],
      book = like ? like.app || 'Other' : BOOKS[0],
      sign = old ? (old.odds > 0 ? '+' : '-') : '',
      others = old
        ? esc(
            old.legs
              .slice(1)
              .map(leg => leg.pick)
              .join('\n'),
          )
        : '', // a parlay's picks after the first
      radio = (value, shown) =>
        `<label><input type="radio" name="sign" value="${value}"${sign === value ? ' checked' : ''} /><span>${shown}</span></label>`;
    show(/* HTML */ `<form id="bet-form" novalidate data-id="${old ? esc(old.id) : ''}">
      ${sheetTop(old ? 'Change the bet' : 'Add a bet')}
      <label class="field"
        ><span>What did you bet on?</span
        ><input name="pick" autocomplete="off" placeholder="Sinner to win" value="${old ? esc(old.legs[0]?.pick ?? '') : ''}"
      /></label>
      <div class="field">
        <span class="legend">Odds</span>
        <div class="odds">
          <span class="sign" role="radiogroup" aria-label="Minus or plus">${radio('-', '−')}${radio('+', '+')}</span>
          <input
            name="odds"
            inputmode="numeric"
            autocomplete="off"
            aria-label="Odds"
            placeholder="110"
            value="${old ? Math.abs(old.odds) : ''}"
          />
        </div>
      </div>
      <label class="field"
        ><span>Stake ($)</span
        ><input name="stake" inputmode="decimal" autocomplete="off" placeholder="10" value="${old ? old.stake : ''}"
      /></label>
      <p class="preview sub" id="preview" aria-live="polite"></p>
      <details${old && (old.legs.length > 1 || old.bonus) ? ' open' : ''}>
        <summary>More options</summary>
        <label class="field"
          ><span>Other picks on the same slip, one per line</span
          ><textarea name="others" placeholder="Leave empty unless it's a parlay">${others}</textarea
          ></label
        >
        <label class="check"
          ><input type="checkbox" name="bonus"${old && old.bonus ? ' checked' : ''} /><span
            >Bonus bet (the stake isn't my money)</span
          ></label
        >
        <label class="field"
          ><span>Sportsbook</span
          ><select name="app">
            ${options(BOOKS.includes(book) ? BOOKS : [book, ...BOOKS], book)}
          </select></label
        >
        <label class="field"
          ><span>Sport</span
          ><select name="sport">
            ${options(SPORTS.includes(sport) ? SPORTS : [sport, ...SPORTS], sport)}
          </select></label
        >
        <label class="field"
          ><span>Placed</span
          ><input type="datetime-local" name="placed" value="${forField(old ? old.placed : Date.now())}"
        /></label>
      </details>
      <p class="error" id="form-error" role="alert" hidden></p>
      <button type="submit" class="btn">${old ? 'Save changes' : 'Save bet'}</button>
    </form>`);
    preview();
    if (!old) sheet.querySelector('[name=pick]').focus();
  }
  /** What the form holds, or the reason it can't be saved yet: { bet } or { error }. */
  function readForm(form, old) {
    const field = name => form.elements[name].value.trim(),
      typed = /^([+\-−])?\s*(\d+)$/.exec(field('odds')),
      sign = typed && typed[1] ? (typed[1] === '+' ? '+' : '-') : form.elements.sign.value,
      number = typed ? Number(typed[2]) : NaN,
      stake = Calc.cents(Number(field('stake').replace(/[$,\s]/g, ''))),
      placed = new Date(field('placed')).getTime(),
      sport = field('sport'),
      names = [field('pick'), ...field('others').split('\n')].map(line => line.trim()).filter(Boolean);
    if (!field('pick')) return { error: 'Say what you bet on.' };
    if (!typed) return { error: 'Type the odds as a whole number, like 110.' };
    if (number < 100) return { error: 'American odds are 100 or more, like −110 or +150.' };
    if (!sign) return { error: 'Tap − or + for the odds.' };
    if (!(stake > 0)) return { error: 'Type the stake in dollars.' };
    const odds = sign === '+' ? number : -number,
      legs = names.map((pick, i) => ({
        event: '',
        kind: 'other',
        result: 'open',
        ...(old && old.legs[i]),
        pick,
        odds: names.length === 1 ? odds : (old && old.legs.length === names.length && old.legs[i].odds) || null,
        ...(sport === MIXED && old && old.legs[i] ? {} : { sport }),
      }));
    return {
      bet: {
        status: 'open',
        paid: null,
        ...old,
        placed: Number.isFinite(placed) ? placed : old ? old.placed : Date.now(),
        app: field('app'),
        stake,
        odds,
        bonus: form.elements.bonus.checked,
        legs,
        updated: Date.now(),
      },
    };
  }
  /** Under the stake, as it's typed: what the bet would win. */
  function preview() {
    const form = document.getElementById('bet-form'),
      { bet } = readForm(form, null),
      won = bet && Calc.toWin(bet);
    document.getElementById('preview').textContent = bet
      ? `${dollars(bet.stake)} at ${oddsText(bet.odds)} wins ${dollars(won)}. ` +
        (bet.bonus ? 'A bonus bet pays the winnings only.' : `You'd get ${dollars(bet.stake + won)} back.`)
      : '';
  }
  function saveForm(form) {
    const old = find(form.dataset.id),
      { bet, error } = readForm(form, old),
      says = document.getElementById('form-error');
    says.hidden = !error;
    says.textContent = error || '';
    if (error) return;
    let saved;
    if (!stored(() => (saved = Store.put(bet)))) return;
    sheet.close();
    draw();
    toast(old ? 'Changes saved.' : 'Bet saved.', () => stored(() => (old ? Store.put(old) : Store.remove(saved.id))));
  }

  /** Everything about one bet, and what can be done with it. */
  function betSheet(id) {
    const bet = find(id);
    if (!bet) return;
    const mark = { won: ' ✓', lost: ' ✗', push: ' (refunded)' },
      settled = Calc.settled(bet),
      fact = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`,
      choice = (status, name) =>
        `<button type="button" class="btn small quiet" data-act="settle" data-status="${status}" data-id="${esc(id)}"${bet.status === status ? ' aria-pressed="true"' : ''}>${name}</button>`;
    show(
      /* HTML */ `${sheetTop(esc(title(bet)))}
        ${
          bet.legs.length > 1
            ? `<ul class="picks">${bet.legs.map(leg => `<li>${esc(leg.pick)}${mark[leg.result] || ''}</li>`).join('')}</ul>`
            : ''
        }
        <dl class="facts card">
          ${fact('Stake', dollars(bet.stake) + (bet.bonus ? ' (bonus bet)' : ''))} ${fact('Odds', oddsText(bet.odds))}
          ${fact('A win adds', dollars(Calc.toWin(bet)))} ${bet.app ? fact('Sportsbook', esc(bet.app)) : ''}
          ${fact('Placed', dateAndTime(bet.placed))}
          ${fact(
            'Result',
            settled
              ? `${RESULT[bet.status]}, <span class="${tone(Calc.profit(bet))}">${signed(Calc.profit(bet))}</span>`
              : 'Still open',
          )}
          ${bet.note ? fact('Note', esc(bet.note)) : ''}
        </dl>
        <p class="legend">How did it end?</p>
        <div class="choices">
          ${choice('won', 'Won')} ${choice('lost', 'Lost')} ${choice('push', 'Refunded')}
          <button
            type="button"
            class="btn small quiet"
            data-act="cash"
            ${bet.status === 'cash' ? ' aria-pressed="true"' : ''}
          >
            Cashed out
          </button>
        </div>
        <form id="cash-form" novalidate data-id="${esc(id)}" hidden>
          <label class="field"
            ><span>How much came back in all, stake included? ($)</span
            ><input
              name="paid"
              inputmode="decimal"
              autocomplete="off"
              value="${bet.status === 'cash' && bet.paid !== null ? bet.paid : ''}"
          /></label>
          <p class="sub">Also for a slip that paid less than its odds said, such as a parlay with a refunded pick.</p>
          <p class="error" id="cash-error" role="alert" hidden></p>
          <button type="submit" class="btn">Save</button>
        </form>
        ${
          settled
            ? `<p><button type="button" class="btn quiet" data-act="settle" data-status="open" data-id="${esc(id)}">It's still open</button></p>`
            : ''
        }
        <div class="acts">
          <button type="button" class="btn quiet" data-act="edit" data-id="${esc(id)}">Change</button>
          <button type="button" class="btn danger" data-act="delete" data-id="${esc(id)}">Delete</button>
        </div>`,
    );
  }
  /**
   * Marks a bet won, lost, refunded ('push'), cashed out for paid dollars, or open again. A single pick takes the
   * slip's result. In a parlay, a won slip means every pick won that wasn't refunded; anything else leaves the picks
   * as they are, because a lost slip doesn't say which pick lost.
   */
  function settle(id, status, paid = null) {
    const old = find(id);
    if (!old) return;
    const single = old.legs.length === 1,
      result = leg => {
        if (single) return status === 'cash' ? leg.result : status;
        return status === 'won' && leg.result !== 'push' ? 'won' : leg.result;
      },
      next = {
        ...old,
        status,
        paid,
        legs: old.legs.map(leg => ({ ...leg, result: result(leg) })),
        updated: Date.now(),
      };
    if (!stored(() => Store.put(next))) return;
    if (sheet.open) sheet.close();
    draw();
    toast(status === 'open' ? 'Back with the open bets.' : `${RESULT[status]}: ${signed(Calc.profit(next))}.`, () =>
      stored(() => Store.put(old)),
    );
  }
  function saveCash(form) {
    const paid = Calc.cents(Number(form.elements.paid.value.replace(/[$,\s]/g, ''))),
      valid = form.elements.paid.value.trim() !== '' && paid >= 0,
      says = document.getElementById('cash-error');
    says.hidden = valid;
    says.textContent = valid ? '' : 'Type the dollars that came back. 0 if nothing did.';
    if (valid) settle(form.dataset.id, 'cash', paid);
  }
  function remove(id) {
    const old = find(id);
    if (!old || !stored(() => Store.remove(id))) return;
    sheet.close();
    draw();
    toast('Bet deleted.', () => stored(() => Store.put(old)));
  }

  // ------------------------------------------------------------------ files
  /** Hands a file to the phone's share sheet ("Save to Files"); a browser without one downloads it. */
  async function save(filename, type, text) {
    const file = new File([text], filename, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        toast('Saved.');
      } catch (e) {
        if (e.name !== 'AbortError') toast("That didn't save. Try again.");
      }
      return;
    }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: filename });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    toast('Saved.');
  }
  /** Asks for a backup file and puts back what it holds. */
  function restore() {
    const picker = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    picker.addEventListener('change', async () => {
      try {
        const { restored, skipped } = Store.restore(JSON.parse(await picker.files[0].text()));
        draw();
        toast(
          `Restored ${many(restored, 'bet')}.` +
            (skipped ? ` ${skipped} in the file had details missing and were left out.` : ''),
        );
      } catch (e) {
        toast(
          e.name === 'QuotaExceededError' ? 'No room left on this phone.' : "That isn't a backup from this tracker.",
        );
      }
    });
    picker.click();
  }
  /** Every bet as a spreadsheet, newest last. Text that a spreadsheet would run as a formula is defused. */
  function spreadsheet() {
    const text = value =>
        `"${String(value)
          .replace(/^[=+\-@\t\r]/, "'$&")
          .replace(/"/g, '""')}"`,
      cell = value => (typeof value === 'number' ? value : text(value)),
      rows = [
        ['Placed', 'Sportsbook', 'Picks', 'Sport', 'Stake', 'Odds', 'Result', 'Profit', 'Bonus bet'],
        ...Store.bets().map(bet => [
          forField(bet.placed).replace('T', ' '),
          bet.app || '',
          bet.legs.map(leg => leg.pick).join(' + '),
          Calc.sportOf(bet),
          bet.stake,
          bet.odds,
          RESULT[bet.status],
          Calc.settled(bet) ? Calc.profit(bet) : '',
          bet.bonus ? 'yes' : '',
        ]),
      ];
    return save('my-bets.csv', 'text/csv', '\ufeff' + rows.map(row => row.map(cell).join(',')).join('\n'));
  }

  // ------------------------------------------------------------------ taps and typing
  const acts = {
    tab(el) {
      Object.assign(state, { tab: el.dataset.tab, all: false });
      draw();
      scrollTo(0, 0);
    },
    period(el) {
      state.period = el.dataset.period;
      draw();
    },
    all() {
      state.all = true;
      draw();
    },
    add: () => betForm(null),
    view: el => betSheet(el.dataset.id),
    edit: el => betForm(find(el.dataset.id)),
    won: el => settle(el.dataset.id, 'won'),
    lost: el => settle(el.dataset.id, 'lost'),
    settle: el => settle(el.dataset.id, el.dataset.status),
    cash() {
      document.getElementById('cash-form').hidden = false;
      sheet.querySelector('[name=paid]').focus();
    },
    delete: el => remove(el.dataset.id),
    close: () => sheet.close(),
    // As plain text, which every phone's share sheet takes; not every one takes a file marked as JSON.
    backup: () => save('bet-tracker-backup.json', 'text/plain', JSON.stringify(Store.backup())),
    restore,
    csv: spreadsheet,
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (el) acts[el.dataset.act](el);
  });
  document.addEventListener('input', e => e.target.closest('#bet-form') && preview());
  document.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.id === 'bet-form') saveForm(e.target);
    if (e.target.id === 'cash-form') saveCash(e.target);
    if (e.target.id === 'limit-form') {
      const typed = e.target.elements.limit.value.replace(/[$,\s]/g, ''),
        limit = Calc.cents(Number(typed));
      if (typed !== '' && !(limit > 0)) toast('Type the budget in dollars, or leave it empty for none.');
      else if (stored(() => Store.setLimit(typed === '' ? null : limit)))
        toast(typed === '' ? 'No weekly budget.' : `Weekly budget: ${dollars(limit)}.`);
    }
  });

  draw();
})();
