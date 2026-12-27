// Trends: every player line of the coming games, sorted into ready-made lists, each with what it returned at real prices.
'use strict';
/* global draw, esc, odd -- app.js */
/* global Parlay -- parlay.js */
/* global Stats -- stats.js */
/* global Words -- words.js */
const Trends = (() => {
  const { HOUSE, YES, cap, pct, signed, move, fair, needs, nth, when, dayOf, names, bet, versus, game, chips, chip } =
      Words,
    SPAN = { nfl: 4.5, nba: 1, nhl: 1, soccer: 3, mlb: 1 }, // days covered, from the next game on
    SMALL = /^(td|hr|g|a|card|int|ppp|blk|stl|pass_td)$/, // too rare for a "safer line"
    fresh = () => ({ sheet: '', market: '', side: '', game: '', least: 0, house: false, n: 15, open: false });
  let F = fresh(),
    kept = {};

  /** The games of the next days that haven't started. */
  function coming(f) {
    const now = Date.now() / 1000,
      l = f.coming.filter(g => f.games[g][1] > now).sort((a, b) => f.games[a][1] - f.games[b][1]);
    if (!l.length) return [];
    const until = f.games[l[0]][1] + SPAN[f.sport] * 86400 - 10800;
    return l.filter(g => f.games[g][1] < until);
  }
  /** A row for every player and stat of a game worth listing, at BetMGM's line, else the usual one, else the fairest. */
  function linesOf(f, gi) {
    const now = [...f.set].join();
    if (kept.f !== f || kept.now !== now) kept = { f, now, games: {} };
    if (!kept.games[gi]) {
      const rows = (kept.games[gi] = []);
      for (const p of f.games[gi].slice(2, 4).flatMap(team => f.roster[team])) {
        const s = Stats.setting(f, p, gi);
        if (s.role === undefined ? Stats.isOut(f, p) || p.gone > 3 : !s.role) continue;
        for (const k of Object.keys(p.x)) {
          const pr = Stats.project(f, p, k, s);
          if (pr && pr.mu >= f.kind.get(k).least) rows.push(row(f, p, k, s, firstLine(f, p, k, pr.mu)));
        }
      }
    }
    return kept.games[gi];
  }
  function firstLine(f, p, k, mu) {
    const books = f.price.get(p.i + '|' + k);
    if (books) return (books[HOUSE] || [Stats.middle(books).line])[0];
    return Stats.evenLine(f, p, k, mu);
  }
  /** A line with everything the lists look at. */
  function row(f, p, k, s, line) {
    const r = Stats.read(f, p, k, line, s),
      g = Stats.games(f, p, k),
      gone = r.parts.find(x => x.name === 'missing');
    return {
      f,
      pl: p,
      k,
      s,
      line,
      r,
      g,
      gone,
      vs: Stats.pick(f, g, { vs: s.opp }),
      at: Stats.pick(f, g, { home: s.home, last: 10 }),
      wall: Stats.wall(f, k, p.p, s.opp),
      lift: gone ? r.mine - Stats.chance(f, p, k, line, r.mu / gone.by) : 0, // what the absences add to his over
    };
  }
  /** One side of a line: its chance and the price that counts (BetMGM's if it has this line, else the best). */
  function side(x, to) {
    const p = to === 'over' ? x.r.p : 1 - x.r.p,
      shop = Stats.shop(x.r.books, x.line, to),
      house = shop.all.find(b => b[0] === HOUSE),
      price = house ? { book: HOUSE, price: house[1][to === 'over' ? 1 : 2] } : shop.best;
    return { ...x, side: to, p, price, best: shop.best, value: price ? p * Stats.dec(price.price) - 1 : null };
  }
  const count = (x, n) => [Stats.hits(x.g.slice(-n), x.line, x.side), Math.min(n, x.g.length)],
    share = x => count(x, 20)[0] / count(x, 20)[1],
    size = by => Math.abs(Math.log(by)),
    pricedFirst = (a, b) => (b.price !== null) - (a.price !== null),
    result = r => `${signed(r[2])} on ${r[0].toLocaleString()} bets`;

  const SHEETS = {
    best: {
      name: 'Best prices',
      on: f => f.price.size > 0,
      say: f =>
        `Where the price pays at least 2% more than my chance needs.${
          f.proof
            ? ` On later games the model hadn't seen, bets like these returned ${result(f.proof.best)} at ${f.proof.book} (margin of error ${Math.round(100 * f.proof.best[3])}).`
            : ''
        }`,
      list: l =>
        l
          .filter(x => x.r.market !== null)
          .flatMap(x => [side(x, 'over'), side(x, 'under')])
          .filter(x => x.value >= 0.02 && (x.side === 'over' ? x.lift > -0.06 : x.lift < 0.06))
          .sort((a, b) => b.value - a.value),
    },
    cold: {
      name: 'Cold runs',
      say: f =>
        `Under in 16 or more of the last 20, and no missing teammate to lift them. ${
          f.sport === 'nfl'
            ? `Receptions are where this paid: ${result(f.proof.cold)} at real ${f.proof.book} prices, and up in all three seasons. Other stats: ${signed(f.proof.cold_other[2])}.`
            : f.proof
              ? `In football this pays on receptions. Here it returned ${result(f.proof.cold)}: no edge by itself.`
              : 'In football this pays on receptions. Here there are no past prices to test it on.'
        }`,
      list: l =>
        l
          .map(x => side(x, 'under'))
          .filter(x => x.g.length >= 20 && count(x, 20)[0] >= 16 && x.line >= 1 && x.lift < 0.06)
          .sort((a, b) => pricedFirst(a, b) || (b.k === 'rec') - (a.k === 'rec') || share(b) - share(a) || b.p - a.p),
    },
    out: {
      name: "Someone's out",
      on: f => ['nfl', 'nba', 'soccer'].includes(f.sport),
      say: f =>
        `Whose numbers change because a regular is missing. ${
          f.sport === 'nfl'
            ? `Don't bet these overs blindly: at closing prices they returned ${result(f.proof.stepping_in)}. The line jumps past them. Good for checking an early line.`
            : f.proof
              ? `Hours before the game, bets where my chance beat the price by 10% returned ${result(f.proof.early)}. Betting all of these overs returned ${signed(f.proof.stepping_in[2])}, so look at the price.`
              : 'Averages miss this completely.'
        }`,
      list: l =>
        l
          .filter(x => x.gone && x.gone.by >= 1.05 && x.gone.who.length)
          .map(x => side(x, 'over'))
          .sort((a, b) => size(b.gone.by) - size(a.gone.by)),
    },
    safe: {
      name: 'Safer lines',
      say: () =>
        'Lower lines you can usually buy as alternates: 70 to 84% by my numbers, and hit in at least 7 of the last 10. For building a parlay.',
      list: l =>
        l
          .filter(x => x.g.length >= 10 && !SMALL.test(x.k))
          .map(safer)
          .filter(x => x && count(x, 10)[0] >= 7)
          .sort((a, b) => share(b) - share(a) || b.p - a.p),
    },
    hot: {
      name: 'Hot runs',
      say: f =>
        `Over in 8 or more of the last 10. Careful: ${
          f.proof
            ? `at real prices these returned ${result(f.proof.hot)}.`
            : 'in football and basketball these lost money at real prices.'
        } The line has already gone up.`,
      list: l =>
        l
          .map(x => side(x, 'over'))
          .filter(x => x.g.length >= 10 && count(x, 10)[0] >= 8)
          .sort((a, b) => pricedFirst(a, b) || count(b, 10)[0] - count(a, 10)[0] || share(b) - share(a)),
    },
    match: {
      name: 'Good match-ups',
      say: () =>
        "Defenses that allow a position much more or less than others, adjusted for who they've faced. Worth a little, and already in my chance.",
      list: l =>
        l
          .filter(x => x.wall && Math.abs(x.wall.by - 1) >= 0.08)
          .map(x => side(x, x.wall.by > 1 ? 'over' : 'under'))
          .sort((a, b) => size(b.wall.by) - size(a.wall.by)),
    },
  };
  /** The first lower line with a 70% chance, or null when it jumps past 84%. */
  function safer(x) {
    for (let line = x.line; line >= 0.5; line--) {
      const p = Stats.chance(x.f, x.pl, x.k, line, x.r.mu);
      if (p >= 0.7) return p > 0.84 ? null : { ...x, line, side: 'over', p, price: null, best: null, value: null };
    }
    return null;
  }

  // ---------------------------------------------------------------- a card
  function strip(x) {
    const l = x.g.slice(-10),
      top = Math.max(x.line * 1.6, ...l.map(g => g.v), 1),
      bar = (g, i) => {
        const h = Math.max(1.5, (28 * g.v) / top),
          hit = x.side === 'under' ? g.v < x.line : g.v > x.line;
        return /* HTML */ `<rect
          x="${i * 10 + 1}"
          y="${30 - h}"
          width="8"
          height="${h}"
          class="${hit ? 'hit' : 'no'}"
        />`;
      },
      y = 30 - (28 * x.line) / top;
    return /* HTML */ `<svg class="strip" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      ${l.map(bar).join('')}
      <line x1="0" x2="100" y1="${y}" y2="${y}" />
    </svg>`;
  }
  /** His record at this line in words: "9 of the last 10 and 18 of 20". */
  function told(x) {
    const [hit, n] = count(x, 10);
    return `${cap(x.side)} in ${hit} of the last ${n}${x.g.length >= 20 ? ` and ${count(x, 20)[0]} of 20` : ''}`;
  }
  function runs(x) {
    const of = (l, name) => `${Stats.hits(l, x.line, x.side)} of ${l.length} ${name}`,
      [hit, n] = count(x, 10),
      l = [/* HTML */ `<b>${hit} of ${n}</b>`];
    if (x.g.length >= 20) l.push(`${count(x, 20)[0]} of 20`);
    if (x.vs.length >= 2) l.push(of(x.vs, 'v ' + x.f.teams[x.s.opp]));
    if (x.at.length >= 5) l.push(of(x.at, x.s.home ? 'home' : 'away'));
    return l.join(', ');
  }
  function reasons(x) {
    const l = [],
      w = x.wall;
    if (x.gone && x.gone.by >= 1.03 && x.gone.who.length) l.push(`${names(x.gone.who)} out: ${move(x.gone.by)}`);
    if (x.gone && x.gone.by <= 0.97) l.push(`Fewer teammates out than lately: ${move(x.gone.by)}`);
    if (w && Math.abs(w.by - 1) >= 0.04) {
      const most = w.rank > w.of / 2,
        place = most ? w.of + 1 - w.rank : w.rank;
      l.push(
        `${x.f.teams[x.s.opp]} allow the ${place === 1 ? '' : nth(place) + ' '}${most ? 'most' : 'least'} of ${w.of}`,
      );
    }
    if (Stats.status(x.f, x.pl) === 'questionable') l.push('He is questionable himself');
    return l.join('. ');
  }
  function prices(x) {
    if (!x.price) return '';
    const better = x.best.book !== x.price.book && x.best.price > x.price.price;
    return /* HTML */ `<span class="sub"
      >${esc(x.price.book)} <b>${odd(x.price.price)}</b>, needs
      ${pct(needs(x.price.price))}${better ? `. ${esc(x.best.book)} ${odd(x.best.price)}` : ''}</span
    >`;
  }
  function card(x) {
    const { f, pl, k, line, s } = x,
      id = `${pl.i}|${k}|${line}|${x.side}|${s.gi}`,
      why = reasons(x),
      there = Parlay.has(f.sport, pl.i, k, line, x.side);
    return /* HTML */ `<article class="pk rs">
      <button type="button" class="ttl" data-rs="one|${id}">
        <b>${esc(pl.n)}</b><span>${esc(Words.cap(bet(f, k, x.side, line)))}</span
        ><small>${esc(f.teams[pl.t])} ${esc(versus(f, s))}, ${when(f.games[s.gi][1])}</small>
      </button>
      <div class="ch num">${pct(x.p)}<small>fair ${fair(x.p)}</small></div>
      <div class="ev">${strip(x)}<span>${runs(x)}</span></div>
      ${why ? /* HTML */ `<p class="sub">${esc(why)}.</p>` : ''}
      <div class="acts">
        <button
          type="button"
          class="btn s l"
          data-rs="add|${id}|${x.price ? `${x.price.price}|${x.price.book}` : '|'}"
          ${there ? ' disabled' : ''}
        >
          ${there ? 'In the parlay' : 'Add to parlay'}</button
        >${prices(x)}
      </div>
    </article>`;
  }

  // ---------------------------------------------------------------- the section
  function filters(f, games) {
    const on = [F.market, F.game !== '', F.side, +F.least, F.house].filter(Boolean).length,
      list = (id, name, l) =>
        /* HTML */ `<label
          ><span>${name}</span
          ><select data-rf="${id}">
            ${l
              .map(
                ([v, t]) =>
                  /* HTML */ `<option value="${esc(v)}" ${String(F[id]) === String(v) ? ' selected' : ''}>
                    ${esc(t)}
                  </option>`,
              )
              .join('')}
          </select></label
        >`;
    return /* HTML */ `<details ${F.open ? 'open' : ''}>
      <summary>Filters${on ? ` (${on} on)` : ''}</summary>
      <div class="f2">
        ${list('market', 'Stat', [['', 'All stats'], ...f.markets.map(m => [m.k, m.name])])}${list('game', 'Game', [
          ['', 'All games'],
          ...games.map(g => [g, game(f, g)]),
        ])}${list('side', 'Side', [
          ['', 'Over and under'],
          ['over', 'Overs only'],
          ['under', 'Unders only'],
        ])}${list('least', 'Last 10', [[0, 'Any record'], ...[6, 7, 8, 9, 10].map(n => [n, `Hit in ${n}+ of 10`])])}
      </div>
      ${
        f.price.size
          ? /* HTML */ `<label class="ck"
              ><input type="checkbox" data-rf="house" ${F.house ? 'checked' : ''} />Only lines ${HOUSE} shows</label
            >`
          : ''
      }
    </details>`;
  }
  const fits = x =>
    !(YES[x.k] && x.side === 'under') &&
    (!F.market || x.k === F.market) &&
    (F.game === '' || x.s.gi === +F.game) &&
    (!F.side || x.side === F.side) &&
    (!+F.least || (x.g.length >= 10 && count(x, 10)[0] >= +F.least)) &&
    (!F.house || (x.price && x.price.book === HOUSE));
  function html(f) {
    const games = coming(f);
    if (!games.length)
      return /* HTML */ `<p>
        ${
          f.sport === 'mlb'
            ? "No baseball games to list: the season starts in spring, if the lockout ends. Last season's game logs are under Players."
            : `No games ahead in this file. It was made ${dayOf(new Date(f.made * 1000).toISOString().slice(0, 10))}: ask me in the chat for a new one.`
        }
      </p>`;
    const offered = Object.entries(SHEETS).filter(([, s]) => !s.on || s.on(f)),
      at = offered.some(([k]) => k === F.sheet) ? F.sheet : offered[0][0],
      l = SHEETS[at].list(games.flatMap(g => linesOf(f, g))).filter(fits),
      left = l.length - F.n;
    return /* HTML */ `${chips(
        'List',
        offered.map(([k, s]) => [k, s.name]),
        at,
        'sheet',
      )}
      <p>${SHEETS[at].say(f)}</p>
      ${filters(f, games)} ${l.length ? l.slice(0, F.n).map(card).join('') : '<p>Nothing fits right now.</p>'}
      ${left > 0 ? /* HTML */ `<p>${chip('more', `Show more, ${left} left`, false).replace('<button', '<button class="btn l wide"')}</p>` : ''}
      <p class="sub">
        Games through ${dayOf(f.through)}. Injuries as of
        ${when(f.made)}${f.priced ? `, prices as of ${when(f.priced)}` : ''}. The percentage is my chance; "fair" is the
        price that would break even.
      </p>`;
  }
  /** Every good price of the coming games, best value first. */
  const best = f =>
    SHEETS.best.list(coming(f).flatMap(g => linesOf(f, g))).filter(x => !(YES[x.k] && x.side === 'under'));
  /** The good prices of the coming games, one a game and a player, best value first: what a slip is built from. */
  function good(f) {
    const seen = new Set();
    return best(f).filter(x => x.p >= 0.55 && !seen.has(x.s.gi) && seen.add(x.s.gi));
  }
  const DO = {
    sheet: k => Object.assign(F, { sheet: k, n: 15 }),
    more: () => Object.assign(F, { n: F.n + 25 }),
  };
  function act(what, a) {
    if (!DO[what]) return false;
    DO[what](...a);
    draw();
    return true;
  }
  function change(e) {
    if (!e.dataset.rf) return false;
    Object.assign(F, { [e.dataset.rf]: e.type === 'checkbox' ? e.checked : e.value, open: true, n: 15 });
    e.blur();
    draw();
    return true;
  }
  /** Another sport: same list if it has one, filters off. */
  const reset = () => (F = { ...fresh(), sheet: F.sheet });
  return { html, act, change, reset, linesOf, coming, firstLine, best, good, reasons, told };
})();
