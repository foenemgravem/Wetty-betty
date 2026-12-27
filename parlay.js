// The parlay being built: the chance that every leg hits (legs of one game move together), the fair price, how often they
// all hit before, and a sportsbook screenshot checked line by line.
'use strict';
/* global $, TRACKS, all, draw, esc, form, many, odd, toast -- app.js */
/* global Ask -- ask.js */
/* global Calc -- calc.js */
/* global Research -- research.js */
/* global Sheets -- sheets.js */
/* global Stats -- stats.js */
/* global Trends -- trends.js */
/* global Words -- words.js */
const Parlay = (() => {
  const { HOUSE, pct, fair, n1, cap, needs, when, bet, verdict } = Words;
  let legs = [],
    price = null, // what the app pays for the whole parlay
    scan = null; // {busy} | {err} | {rows, missed}

  const same = (l, sport, i, k, line, side) =>
      l.sport === sport && l.i === i && l.k === k && l.line === +line && l.side === side,
    has = (...x) => legs.some(l => same(l, ...x));
  function leg(sport, i, k, line, side, gi, odds, book, given) {
    const f = Stats.files[sport],
      p = f.players[+i],
      at = gi === '' || gi === null || gi === undefined ? null : +gi,
      r = given === undefined ? Stats.read(f, p, k, +line, Stats.setting(f, p, at)) : null,
      chance = given ?? (side === 'over' ? r.p : 1 - r.p);
    return {
      sport,
      i: +i,
      k,
      line: +line,
      side,
      gi: at,
      t: p.t,
      p: Stats.clamp(chance, 0.01, 0.99),
      price: odds ? +odds : null,
      book: book || '',
      pick: `${p.n} ${bet(f, k, side, +line)}`,
      event: at === null ? '' : Words.game(f, at),
      start: at === null ? null : f.games[at][1] * 1000,
    };
  }
  function add(l) {
    if (l.sport === 'tennis' && legs.some(x => x.sport === 'tennis' && x.event === l.event)) {
      toast('One leg per tennis match: two from the same match move together.');
      return;
    }
    legs.push(l);
    price = null;
    Research.keep();
    draw();
    toast(`${many(legs.length, 'leg')} in the parlay.`, () => set(legs.slice(0, -1)));
  }
  function set(l) {
    legs = l;
    price = null;
    Research.keep();
    draw();
  }
  const quoted = () =>
    legs.length && legs.every(l => l.price) ? Calc.parlayOdds(legs.map(l => ({ odds: l.price }))) : null;
  /** Opens the bet form filled in with these legs. */
  function log(l, odds, p) {
    const last = all()[all().length - 1],
      name = Object.fromEntries(Research.SPORTS);
    form({
      app: last ? last.app : HOUSE,
      stake: null,
      odds: odds || null,
      placed: null,
      status: 'open',
      paid: null,
      bonus: false,
      live: false,
      boost: '',
      note: '',
      close: null,
      by: 'me',
      chance: Math.round(100 * p),
      legs: l.map(x => ({
        pick: x.pick,
        event: x.event,
        sport: name[x.sport],
        kind: 'prop',
        odds: x.price,
        result: 'open',
      })),
    });
    $('#f-stake').focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- the section
  function slip() {
    const missing = [...new Set(legs.map(l => l.sport))].filter(k => !Stats.files[k]);
    missing.forEach(k => Research.open(k));
    const t = Stats.together(legs),
      before = missing.length ? null : Stats.joint(legs),
      pays = price || quoted(),
      mixed = legs.some(a => !a.k && a.gi !== null && legs.some(b => b !== a && b.sport === a.sport && b.gi === a.gi)),
      line = (l, i) =>
        /* HTML */ `<div class="leg">
          <div>
            <b>${esc(l.pick)}</b
            ><small
              >${esc(l.event)}${l.start ? `, ${when(l.start / 1000)}` : ''}.
              ${pct(l.p)}${l.price ? `, ${esc(l.book)} ${odd(l.price)}` : ''}</small
            >
          </div>
          <button type="button" class="btn s l" data-rs="drop|${i}" aria-label="Take out ${esc(l.pick)}">
            Take out
          </button>
        </div>`;
    return /* HTML */ `<article class="slip">
        <div class="hd">
          <h3>${legs.length > 1 ? `${legs.length} legs` : 'One leg'}</h3>
          <span class="od num">${pct(t.p)}</span>
        </div>
        ${legs.map(line).join('')}
        <div class="tear"><span>Fair price</span><b class="num">${fair(t.p)}</b></div>
      </article>
      ${legs.length > 1 && Math.abs(t.p - t.plain) >= 0.005 ? /* HTML */ `<p>These legs move together. Simply multiplied they'd be ${pct(t.plain)}; measured on past games, ${pct(t.p)}.</p>` : ''}
      ${mixed ? "<p>A bet on a game and a bet on one of its players also move together. That isn't counted here.</p>" : ''}
      ${before && before.n >= 5 ? /* HTML */ `<p>All of them hit in ${before.hit} of the ${before.n} games on file that these players shared.</p>` : ''}
      <label
        ><span>What the app pays${quoted() ? ' (prices multiplied)' : ''}</span
        ><input id="rslip" inputmode="text" autocomplete="off" placeholder="+250" value="${pays ? odd(pays) : ''}"
      /></label>
      <p id="rslipsay" role="status">${verdict(pays, t.p)}</p>
      <div class="acts">
        ${TRACKS ? '<button type="button" class="btn" data-rs="logslip">Log it as a bet</button>' : ''}
        <button type="button" class="btn l" data-rs="clear">Start over</button>
      </div>`;
  }
  /** Slips of two to four legs from the good prices: the surest leg is the anchor, the best value fills it up. */
  function ideas(f) {
    const all = Trends.good(f),
      house = all.filter(x => x.price.book === HOUSE), // a slip has to fit in one app
      l = house.length > 1 ? house : all,
      anchor = l.slice(0, 8).sort((a, b) => b.p - a.p)[0],
      rest = l.filter(x => x !== anchor);
    return [1, 2, 3]
      .filter(n => rest.length >= n)
      .map(n => [anchor, ...rest.slice(0, n)].map(x => legOf(f, x)))
      .map(group => ({
        legs: group,
        p: Stats.together(group).p,
        pays: Calc.parlayOdds(group.map(x => ({ odds: x.price }))),
      }));
  }
  const legOf = (f, x) => leg(f.sport, x.pl.i, x.k, x.line, x.side, x.s.gi, x.price.price, x.price.book, x.p);
  let offered = []; // the slips on the screen, for the button under each
  function suggested() {
    offered = ['nfl', 'nba'].flatMap(k => (Stats.files[k] ? ideas(Stats.files[k]) : []));
    if (!offered.length) return '';
    const name = Object.fromEntries(Research.SPORTS),
      row = (s, i) =>
        /* HTML */ `<article class="pk rs">
          <h3>${name[s.legs[0].sport]}, ${s.legs.length} legs</h3>
          <div class="ch num">${pct(s.p)}<small>pays ${odd(s.pays)}</small></div>
          <p>
            ${s.legs
              .map((l, n) => `${n ? '' : '<b>Anchor:</b> '}${esc(l.pick)}, ${pct(l.p)}, ${esc(l.book)} ${odd(l.price)}`)
              .join('<br>')}
          </p>
          <p class="sub">
            Fair price
            ${fair(s.p)}.${s.legs.some(l => l.book !== HOUSE) ? ` Prices from other apps: check yours in ${HOUSE}.` : ''}
          </p>
          <div class="acts"><button type="button" class="btn s l" data-rs="use|${i}">Use this one</button></div>
        </article>`;
    return /* HTML */ `<h2>Slips from the best prices</h2>
      <p>One leg a game, each at a price better than my chance needs. The anchor is the surest one.</p>
      ${offered.map(row).join('')}`;
  }
  const html = () =>
    `${
      legs.length
        ? slip()
        : "<p>Add legs from Trends or a player's page. This works out the chance that all of them hit, the fair price, and how often they hit together before.</p>"
    }${
      Ask.photos
        ? /* HTML */ `<p>
            <label class="btn l wide pic"
              >Check a ${HOUSE} screenshot<input type="file" accept="image/*" multiple id="rpics"
            /></label>
          </p>`
        : ''
    }${scanned()}${suggested()}`;

  // ---------------------------------------------------------------- a screenshot of props, checked line by line
  function scanned() {
    if (!scan) return '';
    if (scan.busy) return '<p role="status">Reading the screenshot…</p>';
    if (scan.err) return /* HTML */ `<p role="alert">${esc(scan.err)}</p>`;
    return /* HTML */ `<h2>From your screenshot</h2>
      ${scan.rows.map(checked).join('') || '<p>No player lines I could match with this data.</p>'}${scan.missed.length ? /* HTML */ `<p class="sub">Not matched: ${esc(scan.missed.join('; '))}.</p>` : ''}`;
  }
  /** Its sides, best value first: [{side, odds, p, value}]. */
  const offers = x =>
    [
      ['over', x.over, x.p],
      ['under', x.under, 1 - x.p],
    ]
      .filter(o => o[1])
      .map(([side, odds, p]) => ({ side, odds, p, value: p * Stats.dec(odds) - 1 }))
      .sort((a, b) => b.value - a.value);
  function checked(x, n) {
    const f = Stats.files[x.sport],
      l = offers(x),
      out = Stats.isOut(f, f.players[x.i]),
      say = o =>
        `${cap(o.side)} ${odd(o.odds)}: needs ${pct(needs(o.odds))}, I have ${pct(o.p)}${o.value > 0.01 ? ' <b class="up">good price</b>' : ''}`;
    return /* HTML */ `<article class="pk rs">
      <button type="button" class="ttl" data-rs="scan|${n}">
        <b>${esc(f.players[x.i].n)}</b><span>${x.line} ${esc(Words.label(f, x.k))}</span
        ><small>${out ? 'Listed as out. ' : ''}Over in ${x.hit} of ${x.n}. Projection ${n1(x.mu)}</small>
      </button>
      <div class="ch num">${pct(l[0].p)}<small>${l[0].side}</small></div>
      <p>${l.map(say).join('<br>')}</p>
      <div class="acts"><button type="button" class="btn s l" data-rs="addscan|${n}">Add the ${l[0].side}</button></div>
    </article>`;
  }
  async function check(files) {
    scan = { busy: true };
    draw(true);
    try {
      const got = await Ask.props(files),
        rows = [],
        missed = [];
      for (const k of new Set(got.map(g => g.sport))) await Stats.load(k);
      for (const g of got) {
        const f = Stats.files[g.sport],
          p = f.kind.has(g.market) && Sheets.find(f, g.player, g.team);
        if (!p || !p.g || !p.x[g.market]) {
          missed.push(`${g.player} ${g.line} ${g.market}`);
          continue;
        }
        const s = Stats.setting(f, p, Stats.nextGame(f, p.t)),
          { mu } = Stats.project(f, p, g.market, s),
          mine = Stats.chance(f, p, g.market, g.line, mu),
          last = Stats.games(f, p, g.market).slice(-10),
          both = g.over && g.under;
        rows.push({
          ...g,
          i: p.i,
          k: g.market,
          mu,
          p: both ? Stats.blend(f, p, g.market, g.line, mine, Stats.fairShare(g.over, g.under)) : mine,
          hit: Stats.hits(last, g.line),
          n: last.length,
        });
      }
      scan = { rows, missed };
    } catch (e) {
      scan = { err: Ask.say(e) };
    }
    draw();
  }

  // ---------------------------------------------------------------- taps
  const DO = {
    add: (i, k, line, side, gi, odds, book) => add(leg(Research.R.sport, i, k, line, side, gi, odds, book)),
    use: i => set(offered[+i].legs),
    drop: i => set(legs.filter((_, n) => n !== +i)),
    clear() {
      const was = legs;
      set([]);
      toast('Parlay cleared.', () => set(was));
    },
    logslip: () => log(legs, price || quoted(), Stats.together(legs).p),
    scan(n) {
      const x = scan.rows[+n];
      Sheets.open(x.i, x.k, x.line, offers(x)[0].side, undefined, x.sport);
    },
    addscan(n) {
      const x = scan.rows[+n],
        f = Stats.files[x.sport],
        o = offers(x)[0];
      add(leg(x.sport, x.i, x.k, x.line, o.side, Stats.nextGame(f, f.players[x.i].t), o.odds, HOUSE, o.p));
    },
  };
  function act(what, a) {
    if (!DO[what]) return false;
    DO[what](...a);
    return true;
  }
  function input(e) {
    if (e.id !== 'rslip') return false;
    price = Words.typed(e.value);
    Research.keep();
    $('#rslipsay').textContent = verdict(price, Stats.together(legs).p);
    return true;
  }
  function change(e) {
    if (e.id !== 'rpics' || !e.files.length) return false;
    check([...e.files].slice(0, Ask.max));
    return true;
  }
  return {
    html,
    ideas,
    act,
    input,
    change,
    leg,
    add,
    has,
    log,
    size: () => legs.length,
    save: () => ({ legs, price }),
    restore: x => ([legs, price] = [x.legs || [], x.price || null]),
  };
})();
