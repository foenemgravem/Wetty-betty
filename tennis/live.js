// Tennis matches about to be played, found by the device itself. ESPN's scoreboard lists the tour matches; Polymarket
// gives a market price, and lists the Challenger matches ESPN leaves out. Neither needs a key or an account.
//
// The page only does this where it is told it may (<html data-live="tennis">, which the phone app sets): inside Claude a
// page can't reach other sites. tennis.js draws the list and prices each match with the simulator.
'use strict';
/* global Words -- words.js */
const Live = (() => {
  const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/tennis/',
    POLY = 'https://gamma-api.polymarket.com/events?closed=false&limit=200&series_id=',
    TOURS = [
      ['atp', 'M', 10365], // ESPN's name for the tour, the players' sex, Polymarket's number for the tour
      ['wta', 'W', 10366],
    ],
    SINGLES = { 'mens-singles': 'M', 'womens-singles': 'W' },
    DAY = 864e5,
    STALE = 10 * 60 * 1000, // a list older than this is read again when the screen opens
    TIGHT = 0.1; // a wider gap between Polymarket's bid and ask means few people are trading
  const on = (document.documentElement.dataset.live || '').split(' ').includes('tennis'),
    state = { busy: false, failed: false, at: 0, list: [] };

  // ---------------------------------------------------------------- names and places
  /** A name as a list of plain words: "Félix Auger-Aliassime" -> ['felix', 'auger', 'aliassime']. */
  const words = name =>
    Words.plain(name.replace(/[-'’.]/g, ' '))
      .split(/\s+/)
      .filter(Boolean);
  /** Where an event is played, without what kind of event it is: "Brisbane 3 challenger" -> "brisbane". */
  const place = name => words(name.replace(/\b(challenger|itf|wta|atp)\b|\d+/gi, ' ')).join(' ');
  /** Ways to find a player of the stats file: by every word of the name in any order, or by surname and initial. */
  function index(f) {
    const whole = new Map(),
      short = new Map();
    for (const p of f.players) {
      const w = words(p.n),
        k = `${p.p} ${w[w.length - 1]} ${w[0][0]}`;
      whole.set(`${p.p} ${w.slice().sort().join(' ')}`, p);
      short.set(k, short.has(k) ? null : p); // two players share it: it finds neither
    }
    return { whole, short };
  }
  function find(ix, name, sex) {
    const w = words(name);
    if (w.length < 2) return null;
    return (
      ix.whole.get(`${sex} ${w.slice().sort().join(' ')}`) ||
      ix.short.get(`${sex} ${w[w.length - 1]} ${w[0][0]}`) ||
      null
    );
  }
  /** The court each place's matches were played on, from the players' logs: 'brisbane' -> 'H'. */
  function courts(f) {
    const tally = new Map();
    for (const p of f.players)
      p.e.forEach((e, i) => {
        const k = place(f.events[e]),
          t = tally.get(k) || tally.set(k, {}).get(k);
        if (p.f[i] !== 'U') t[p.f[i]] = (t[p.f[i]] || 0) + 1;
      });
    return new Map([...tally].map(([k, t]) => [k, Object.keys(t).sort((x, y) => t[y] - t[x])[0]]));
  }

  // ---------------------------------------------------------------- what each source says
  /** Singles matches still to be played on one of ESPN's scoreboards. */
  function espn(board) {
    const out = [];
    for (const e of board.events || [])
      for (const g of e.groupings || []) {
        const sex = SINGLES[g.grouping && g.grouping.slug];
        if (!sex) continue;
        for (const c of g.competitions || []) {
          const names = (c.competitors || [])
              .slice()
              .sort((x, y) => x.order - y.order)
              .map(p => p.athlete && p.athlete.displayName),
            status = (c.status && c.status.type && c.status.type.state) || '',
            round = (c.round && c.round.displayName) || '';
          if (names.length !== 2 || names.some(n => !n || n === 'TBD') || !['pre', 'in'].includes(status)) continue;
          out.push({
            id: 'e' + c.id,
            at: Date.parse(c.date),
            timed: c.timeValid !== false,
            event: e.shortName || e.name,
            city: ((c.venue && c.venue.fullName) || (e.venue && e.venue.displayName) || '').split(',')[0],
            round,
            sex,
            bo: e.major && sex === 'M' && !/qualif/i.test(round) ? 5 : 3,
            names,
            live: status === 'in',
            market: null,
          });
        }
      }
    return out;
  }
  /** Singles matches with a price on Polymarket. market is its chance for the first player named. */
  function poly(events, sex) {
    const out = [];
    for (const e of events) {
      const m = (e.markets || []).find(x => x.sportsMarketType === 'moneyline' && !x.closed);
      if (!m || e.ended) continue;
      const names = JSON.parse(m.outcomes || '[]'),
        prices = JSON.parse(m.outcomePrices || '[]').map(Number),
        tight = m.bestBid > 0 && m.bestAsk > 0 && m.bestAsk - m.bestBid <= TIGHT,
        market = tight ? (m.bestBid + m.bestAsk) / 2 : prices[0];
      if (names.length !== 2 || names.some(n => n.includes('/')) || !(market > 0 && market < 1)) continue;
      const where = e.title.includes(':') ? e.title.split(':')[0] : '';
      out.push({
        id: 'p' + e.id,
        at: Date.parse(e.startTime || m.gameStartTime),
        timed: true,
        event: where,
        city: where,
        round: '',
        sex,
        bo: 3,
        names,
        live: !!e.live,
        market,
        thin: !tight,
      });
    }
    return out;
  }
  /**
   * One row per match, soonest first: ESPN's entry where it has one, with Polymarket's price, the two players found
   * in the stats file (a and b: their place in f.players, or null) and the court (c; guess: true when it was assumed).
   */
  function merge(f, found, now) {
    const ix = index(f),
      where = courts(f),
      rows = new Map();
    for (const m of found) {
      if (!(m.at > now - DAY / 4 || m.live) || m.at > now + 4 * DAY) continue;
      const [a, b] = m.names.map(n => find(ix, n, m.sex)),
        who = (p, n) => (p ? p.i : words(n).pop() + words(n)[0][0]),
        key = m.sex + [who(a, m.names[0]), who(b, m.names[1])].sort().join('|'),
        c = where.get(place(m.event)) || where.get(place(m.city)),
        row = { ...m, a: a ? a.i : null, b: b ? b.i : null, c: c || 'H', guess: !c },
        old = rows.get(key);
      if (!old) {
        rows.set(key, row);
        continue;
      }
      // the same match from both sources: ESPN's entry stays, Polymarket's price goes onto it, turned round if need be
      const [keep, price] = old.market === null ? [old, row] : [row, old],
        same = keep.a !== null ? keep.a === price.a : words(keep.names[0]).pop() === words(price.names[0]).pop();
      if (keep.market === null && price.market !== null)
        Object.assign(keep, { market: same ? price.market : 1 - price.market, thin: price.thin });
      rows.set(key, keep);
    }
    return [...rows.values()].sort((x, y) => x.at - y.at);
  }

  // ---------------------------------------------------------------- reading them
  async function read(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${url} answered ${r.status}`);
    return r.json();
  }
  /** Reads both tours from both sources. A source that doesn't answer is left out; if none does, the read failed. */
  async function load(f) {
    if (state.busy) return;
    state.busy = true;
    const day = t => new Date(t).toISOString().slice(0, 10).replace(/-/g, ''),
      now = Date.now(),
      days = `${day(now - DAY)}-${day(now + 2 * DAY)}`, // a tournament counts if it is on around now
      got = await Promise.allSettled(
        TOURS.flatMap(([tour, sex, series]) => [
          read(`${ESPN}${tour}/scoreboard?dates=${days}`).then(espn),
          read(POLY + series).then(events => poly(events, sex)),
        ]),
      ),
      found = got.flatMap(g => g.value || []);
    state.failed = got.every(g => g.status === 'rejected');
    if (!state.failed)
      Object.assign(state, { at: now, list: merge(f, [...new Map(found.map(m => [m.id, m])).values()], now) });
    state.busy = false;
  }
  /** True when the list should be read without being asked: never read, or read a while ago. */
  const due = () => on && !state.busy && !state.failed && Date.now() - state.at > STALE;

  return { on, state, load, due, espn, poly, merge, find, index, courts };
})();
