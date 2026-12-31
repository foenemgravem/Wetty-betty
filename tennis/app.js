// The Tennis lines screen. Running the lines (the button, or pulling the screen down) asks ESPN and Polymarket for the
// matches coming up (sources.js), prices each one on the phone (model.js) and shows possible slips and every match.
// The last run is kept on the phone, so the app opens on it at once, with or without a connection.
'use strict';
/* global Sources, Model */
(() => {
  const LAST = 'tennis-lines-last', // the name the last run is kept under
    LAYOUT = 1, // goes up when what is kept of a run changes, so that a run kept by an older version isn't read
    STALE = 15 * 60 * 1000, // opening the app runs the lines by itself when the last run is older than this
    OLD_RATINGS = 7, // days after which the age of the ratings is called out
    PULL = 90, // how far down the screen is pulled, in pixels, to run the lines
    TOP = 10, // a player ranked this high gets a star
    COURTS = { H: 'hard court', C: 'clay', G: 'grass', I: 'indoor hard court' },
    LEVELS = ['tour level', 'Challenger level', 'ITF level'],
    TOURS = ['Main tour', 'Challenger', 'ITF'], // the same three, as headings in the list of matches
    DAY = 864e5;
  const main = document.getElementById('main'),
    sheet = Object.assign(document.createElement('dialog'), { className: 'sheet' }),
    pull = Object.assign(document.createElement('p'), { id: 'pull' }),
    // lines: the last run. at: when it was made. missing: the sources that didn't answer then.
    state = { loaded: false, broken: false, running: false, failed: false, lines: [], at: 0, missing: [] },
    chosen = { a: null, b: null }; // the two players picked on the "any two players" sheet
  document.body.prepend(pull);
  document.body.append(sheet);

  // ------------------------------------------------------------------ words and numbers
  const esc = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`),
    percent = p => Math.min(99, Math.max(1, Math.round(100 * p))) + '%',
    /** The American odds at which a bet with this chance breaks even: 0.64 -> −178. */
    fair = p => (p > 0.5 ? '−' + Math.round((100 * p) / (1 - p)) : '+' + Math.round((100 * (1 - p)) / p)),
    /** What a winning dollar comes back as at that break-even price: 0.5 -> 2.00x. */
    payout = p => (1 / p).toFixed(2) + 'x',
    midnight = ms => new Date(ms).setHours(0, 0, 0, 0),
    clock = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    date = (ms, timeZone) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone }),
    /** The day the ratings were made. It is a calendar day, not a moment, so it reads the same everywhere. */
    ratingsDate = () => date(Model.ratingsDay(), 'UTC'),
    /** The day a match is on, as a heading: Today, Tomorrow, or the date. A match held over from earlier is today's. */
    dayOf = (ms, now) => {
      const days = Math.round((midnight(ms) - midnight(now)) / DAY);
      if (days <= 1) return days < 1 ? 'Today' : 'Tomorrow';
      return new Date(ms).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    },
    /** A line turned to its favourite: who is likelier to win, over whom, and by what chance. */
    favourite = line => {
      const side = line.chance >= 0.5 ? 0 : 1;
      return { side, name: line.names[side], over: line.names[1 - side], chance: side ? 1 - line.chance : line.chance };
    },
    star = line =>
      Math.min(...line.ranks.map(rank => rank || Infinity)) <= TOP
        ? '<span class="star" title="A top-10 player">★</span> '
        : '',
    ranked = rank => (rank ? `ranked ${rank}` : 'unranked');

  // ------------------------------------------------------------------ the screen
  /** The line under the title: when the lines were run and how old the ratings are. */
  function status(now) {
    const ratings = state.loaded ? `Player ratings through ${ratingsDate()}` : 'Getting the player ratings…';
    if (state.running) return `Running the lines… · ${ratings}`;
    if (!state.at) return ratings;
    const ran = midnight(state.at) === midnight(now) ? clock(state.at) : `${date(state.at)}, ${clock(state.at)}`;
    return `Lines from ${ran} · ${ratings}`;
  }
  /** What the reader should know before trusting the numbers: a failed run, a missing source, old ratings. */
  function warnings(now) {
    const age = state.loaded ? Math.floor((now - Model.ratingsDay()) / DAY) : 0,
      said = [];
    if (state.broken)
      said.push("The player ratings didn't load. Check the connection, then close the app and open it again.");
    if (state.failed)
      said.push(
        `ESPN and Polymarket couldn't be reached. Check the connection and run the lines again.` +
          (state.at ? ' Below is the last run.' : ''),
      );
    if (!state.failed && state.missing.length)
      said.push(
        `${state.missing.join(' and ')} didn't answer on the last run, so some matches or prices may be missing.`,
      );
    if (age > OLD_RATINGS)
      said.push(
        `The player ratings are ${age} days old. Matches played since then aren't in them, so the numbers drift. ` +
          'Ask Claude in the tennis chat to update the app.',
      );
    return said.map(text => `<p class="card warn">${text}</p>`).join('');
  }
  /** The top-10 players on the list and when each plays, so that a big name is never missed among the small events. */
  function bigNames(now) {
    const seen = new Map();
    for (const line of state.lines.filter(l => l.chance !== null))
      line.ranks.forEach((rank, side) => {
        if (rank && rank <= TOP && !seen.has(line.names[side]))
          seen.set(line.names[side], line.live ? 'on now' : `${dayOf(line.at, now).toLowerCase()} ${clock(line.at)}`);
      });
    return seen.size
      ? `<p class="card names"><span class="star">★</span> Top-10 players on the list: ${[...seen]
          .map(([name, when]) => `${esc(name)} (${when})`)
          .join(', ')}.</p>`
      : '';
  }
  const slipCard = slip =>
    /* HTML */ `<article class="card slip">
      <h3>${slip.name}</h3>
      <ol>
        ${slip.legs
          .map(
            leg =>
              `<li><span><b>${esc(leg.name)}</b> over ${esc(leg.over)}</span><span>${percent(leg.chance)}</span></li>`,
          )
          .join('')}
      </ol>
      <p>
        <b>Chance ${slip.legs.length === 2 ? 'both' : `all ${slip.legs.length}`} win: ${percent(slip.chance)}.</b> Fair
        payout ${payout(slip.chance)} (${fair(slip.chance)}).
      </p>
    </article>`;
  function slipsPart(now) {
    const slips = Model.slips(state.lines, now),
      none = state.at
        ? `No slips right now. A slip needs two matches starting in the next 36 hours that have a market price and a
          favourite between ${percent(Model.BAND[0])} and ${percent(Model.BAND[1])}.`
        : 'Run the lines to see possible slips.';
    return /* HTML */ `<h2>Possible slips</h2>
      ${
        slips.length
          ? slips.map(slipCard).join('') +
            `<p class="sub note">
              The likeliest combinations on the list, not sure things. A slip is worth playing only if your sportsbook
              pays more than its fair payout.
            </p>`
          : `<p class="card empty">${none}</p>`
      }`;
  }
  const lineRow = line => {
    const { name, over, chance } = favourite(line);
    return /* HTML */ `<button type="button" class="line" data-act="line" data-id="${esc(line.id)}">
      <span class="who">${star(line)}<b>${esc(name)}</b> over ${esc(over)}</span>
      <span class="pct">${percent(chance)}</span>
      <span class="sub"
        >${line.timed ? clock(line.at) : 'Time not set'} · ${esc(line.event)} · fair
        ${fair(chance)}${line.market === null ? ' · simulator only' : ''}${
          Math.min(...line.history) < Model.ENOUGH ? ' · little history' : ''
        }</span
      >
    </button>`;
  };
  /** The priced matches still to start: a heading for each day, and under it the main tour first, the ITF last. */
  function linesPart(now) {
    const priced = state.lines.filter(line => line.chance !== null && !line.live),
      groups = new Map(); // "Today" -> level -> its lines, soonest first
    for (const line of priced) {
      const day = dayOf(line.at, now),
        levels = groups.get(day) || groups.set(day, [[], [], []]).get(day);
      levels[line.level].push(line);
    }
    if (!priced.length)
      return `<h2>Matches</h2><p class="card empty">${
        state.at
          ? 'No matches the model can price are listed right now.'
          : 'Run the lines to see the matches coming up.'
      }</p>`;
    return [...groups]
      .map(
        ([day, levels]) =>
          `<h2>${day}</h2>` +
          levels
            .map((lines, level) =>
              lines.length ? `<h3>${TOURS[level]}</h3><div class="card list">${lines.map(lineRow).join('')}</div>` : '',
            )
            .join(''),
      )
      .join('');
  }
  /** The matches without a number: those already on, and those with a player the ratings don't have. */
  function restPart() {
    const on = state.lines.filter(line => line.live),
      unrated = state.lines.filter(line => line.chance === null && !line.live),
      versus = line => `${esc(line.names[0])} v ${esc(line.names[1])}`,
      list = (heading, note, lines, extra) =>
        lines.length
          ? /* HTML */ `<details class="rest">
              <summary>${heading} (${lines.length})</summary>
              <p class="sub">${note}</p>
              <ul>
                ${lines.map(line => `<li>${versus(line)}<span class="sub"> · ${esc(line.event)}${extra(line)}</span></li>`).join('')}
              </ul>
            </details>`
          : '';
    return (
      list(
        'On now',
        'These numbers are for before the first ball, so a match that has started gets none.',
        on,
        () => '',
      ) +
      list(
        'No number',
        "At least one player isn't in the ratings, usually for having played too few matches.",
        unrated,
        line => ` · no rating for ${esc(line.unrated.join(' or '))}`,
      )
    );
  }
  function draw() {
    const now = Date.now();
    main.innerHTML = /* HTML */ `<header class="top">
        <div class="wrap">
          <h1>Tennis lines</h1>
          <p class="sub" role="status">${status(now)}</p>
        </div>
      </header>
      <div class="wrap">
        <button type="button" class="btn run" data-act="run" ${state.running || !state.loaded ? 'disabled' : ''}>
          ${state.running ? 'Running…' : 'Run the lines'}
        </button>
        <p class="sub hint">Or pull the screen down.</p>
        ${warnings(now)} ${bigNames(now)} ${slipsPart(now)} ${linesPart(now)} ${restPart()}
        <h2>Any two players</h2>
        <p class="sub">For a match that isn't on the list.</p>
        <p>
          <button type="button" class="btn quiet" data-act="pair" ${state.loaded ? '' : 'disabled'}>
            Pick two players
          </button>
        </p>
        <h2>How to read this</h2>
        <ul class="how">
          <li>The <b>%</b> is the chance the first player named wins.</li>
          <li>
            <b>Fair</b> is the price at which a bet on that player breaks even. Odds better than fair at your sportsbook
            are a good price; worse than fair, a bad one.
          </li>
          <li>
            The chance blends the tennis simulator with the price people are trading at on Polymarket.
            <b>Simulator only</b> means there was no such price: take that number as a rough guide.
          </li>
          <li>Matches come from ESPN and Polymarket. An event neither lists isn't here: use Pick two players.</li>
          <li>A <span class="star">★</span> marks a match with a top-10 player.</li>
          <li>
            On the main tour, nothing tested so far beats the bookmakers' odds over time. Read these as fair prices, not
            as sure wins.
          </li>
        </ul>
        <p class="sub note">If betting stops being fun: 1-800-GAMBLER, free, day and night.</p>
      </div>`;
  }

  // ------------------------------------------------------------------ running the lines
  function keep() {
    try {
      const { at, lines, missing } = state;
      localStorage.setItem(LAST, JSON.stringify({ layout: LAYOUT, at, lines, missing }));
    } catch (e) {
      /* no room: the next opening starts with an empty list and runs the lines itself */
    }
  }
  async function run() {
    if (state.running || !state.loaded) return;
    state.running = true;
    draw();
    try {
      const now = Date.now(),
        { matches, missing } = await Sources.load(now);
      Object.assign(state, { lines: Model.lines(matches, now), at: now, missing, failed: false });
      keep();
    } catch (e) {
      state.failed = true;
    }
    state.running = false;
    draw();
  }

  // ------------------------------------------------------------------ one match
  const sheetTop = heading =>
    /* HTML */ `<div class="sheet-top">
      <h2>${heading}</h2>
      <button type="button" class="close" data-act="close" aria-label="Close">×</button>
    </div>`;
  const fact = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
  function show(html) {
    sheet.innerHTML = html;
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }
  /** Everything behind one line: both chances, the fair prices, and how the number was made. */
  function lineSheet(id) {
    const line = state.lines.find(l => l.id === id);
    if (!line || line.chance === null) return;
    const { side, name, over, chance } = favourite(line),
      turned = p => (side ? 1 - p : p), // a chance kept for the first player, as the favourite's
      share = Math.round(100 * line.weight),
      made =
        line.market === null
          ? fact('Polymarket', line.untraded ? 'Too few people trading to go by its price' : 'No price for this match')
          : fact("Polymarket's price", percent(turned(line.market))) +
            fact('How they are blended', `${share}% simulator, ${100 - share}% price, on the odds scale`),
      few = line.history
        .map((n, i) => (n < Model.ENOUGH ? `${esc(line.names[i])} has only ${n} matches on record.` : ''))
        .filter(Boolean);
    show(
      /* HTML */ `${sheetTop(`${esc(name)} over ${esc(over)}`)}
        <p class="sub">
          ${esc(line.event)}${line.round ? ' · ' + esc(line.round) : ''} ·
          ${line.timed ? `${dayOf(line.at, Date.now())} ${clock(line.at)}` : 'time not set'}
        </p>
        <dl class="facts card">
          ${fact(esc(name), `<b>${percent(chance)}</b> · fair ${fair(chance)}`)}
          ${fact(esc(over), `<b>${percent(1 - chance)}</b> · fair ${fair(1 - chance)}`)}
        </dl>
        <p class="legend">How ${esc(name)}'s ${percent(chance)} is made</p>
        <dl class="facts card">${fact('The simulator', percent(turned(line.sim)))} ${made}</dl>
        <p class="legend">What went into the simulator</p>
        <dl class="facts card">
          ${fact(esc(line.rated[0]), ranked(line.ranks[0]))} ${fact(esc(line.rated[1]), ranked(line.ranks[1]))}
          ${fact('Court', COURTS[line.court] + (line.assumed ? ', assumed: the place is not in the table' : ''))}
          ${fact('Length', `best of ${line.bestOf} sets`)} ${fact('Level', LEVELS[line.level])}
          ${fact('Found on', line.source)}
        </dl>
        ${few.length ? `<p class="card warn">${few.join(' ')} With so few, the simulator's number is shaky.</p>` : ''}`,
    );
  }

  // ------------------------------------------------------------------ any two players
  function pairSheet() {
    Object.assign(chosen, { a: null, b: null });
    const side = (id, label) =>
      /* HTML */ `<div class="field">
        <label class="legend" for="pair-${id}">${label}</label>
        <input
          id="pair-${id}"
          data-side="${id}"
          autocomplete="off"
          autocapitalize="words"
          spellcheck="false"
          placeholder="Type a name"
        />
        <div class="suggest" id="suggest-${id}"></div>
      </div>`;
    show(
      /* HTML */ `${sheetTop('Any two players')}
        <p class="sub lead">The simulator alone. No market price goes in, so take the number as a rough guide.</p>
        ${side('a', 'First player')} ${side('b', 'Second player')}
        <label class="field"
          ><span>Court</span
          ><select id="pair-court">
            ${Object.entries(COURTS)
              .map(([letter, name]) => `<option value="${letter}">${name[0].toUpperCase() + name.slice(1)}</option>`)
              .join('')}
          </select></label
        >
        <label class="field"
          ><span>Length</span
          ><select id="pair-sets">
            <option value="3">Best of 3 sets</option>
            <option value="5">Best of 5 sets (men at a Grand Slam)</option>
          </select></label
        >
        <div id="pair-result" aria-live="polite"></div>`,
    );
    document.getElementById('pair-a').focus();
  }
  /** The players matching what is typed in one of the two fields, as buttons. The other field's player sets the sex. */
  function suggest(input) {
    const side = input.dataset.side,
      other = chosen[side === 'a' ? 'b' : 'a'],
      found = Model.search(input.value, other === null ? null : Model.player(other).sex).filter(i => i !== other);
    chosen[side] = null;
    document.getElementById(`suggest-${side}`).innerHTML = found
      .map(i => {
        const p = Model.player(i);
        return /* HTML */ `<button type="button" data-act="choose" data-side="${side}" data-player="${i}">
          ${esc(p.name)}<span class="sub"> · ${ranked(p.rank)}</span>
        </button>`;
      })
      .join('');
    pairResult();
  }
  function choose(button) {
    const side = button.dataset.side;
    chosen[side] = Number(button.dataset.player);
    document.getElementById(`pair-${side}`).value = Model.player(chosen[side]).name;
    document.getElementById(`suggest-${side}`).innerHTML = '';
    pairResult();
  }
  function pairResult() {
    const box = document.getElementById('pair-result');
    if (chosen.a === null || chosen.b === null) {
      box.innerHTML = '';
      return;
    }
    const [a, b] = [chosen.a, chosen.b].map(Model.player),
      court = document.getElementById('pair-court').value,
      sets = Number(document.getElementById('pair-sets').value),
      p = Model.headToHead(chosen.a, chosen.b, court, sets, Date.now()),
      who = player => `${esc(player.name)}<span class="sub"> · ${ranked(player.rank)}</span>`;
    box.innerHTML = /* HTML */ `<dl class="facts card">
        ${fact(who(a), `<b>${percent(p)}</b> · fair ${fair(p)}`)}
        ${fact(who(b), `<b>${percent(1 - p)}</b> · fair ${fair(1 - p)}`)}
      </dl>
      <p class="sub">On ${COURTS[court]}, best of ${sets}, with the ratings through ${ratingsDate()}.</p>`;
  }

  // ------------------------------------------------------------------ taps, typing and pulling down
  const acts = {
    run,
    line: el => lineSheet(el.dataset.id),
    pair: pairSheet,
    choose,
    close: () => sheet.close(),
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (el) acts[el.dataset.act](el);
  });
  sheet.addEventListener('input', e => (e.target.dataset.side ? suggest(e.target) : pairResult()));

  // Pulling the screen down from its top runs the lines, as in most apps.
  let from = null, // where the finger went down, when a pull can start there
    pulled = 0;
  const settle = () => {
    from = null;
    pulled = 0;
    pull.style.height = '';
    pull.textContent = '';
  };
  addEventListener(
    'touchstart',
    e => (from = scrollY <= 0 && !sheet.open && !state.running && state.loaded ? e.touches[0].clientY : null),
    { passive: true },
  );
  addEventListener(
    'touchmove',
    e => {
      if (from === null) return;
      pulled = Math.max(0, e.touches[0].clientY - from);
      pull.style.height = Math.min(pulled, PULL + 30) / 2 + 'px';
      pull.textContent = pulled > 20 ? (pulled >= PULL ? 'Let go to run the lines' : 'Pull down to run the lines') : '';
    },
    { passive: true },
  );
  addEventListener('touchend', () => {
    const far = from !== null && pulled >= PULL;
    settle();
    if (far) run();
  });
  addEventListener('touchcancel', settle);

  // ------------------------------------------------------------------ starting
  /** The last run, as kept on the phone. */
  function restore() {
    try {
      const last = JSON.parse(localStorage.getItem(LAST));
      if (last && last.layout === LAYOUT)
        Object.assign(state, { at: last.at, lines: last.lines, missing: last.missing });
    } catch (e) {
      /* nothing kept, or nothing readable: the list starts empty */
    }
  }
  (async () => {
    restore();
    draw();
    try {
      const [players, meta, places] = await Promise.all(
        ['players.json', 'meta.json', 'places.json'].map(file => fetch(file).then(answer => answer.json())),
      );
      Model.ready({ players, meta, places });
      state.loaded = true;
    } catch (e) {
      state.broken = true;
    }
    draw();
    // Opening the app runs the lines by itself when there is no recent run, and so does reloading the page.
    const reloaded = (performance.getEntriesByType('navigation')[0] || {}).type === 'reload';
    if (state.loaded && (reloaded || Date.now() - state.at > STALE)) run();
  })();
})();
