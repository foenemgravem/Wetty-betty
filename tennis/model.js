// Turns the matches the phone found into lines. For each match: who the two players are in the ratings, the court,
// the simulator's chance (engine.js), the market's chance, and the one number shown, which blends the two the way the
// full tennis model does. Also the possible slips, and the simulator alone for any two players.
//
// The full model knows four things the phone can't look up: the matches a player has already won at the event, the
// head-to-head, who is at home, and how fast this event's court plays. On the model's own board of 28 December,
// leaving them out moved the number by 0.7 points on average and 3.8 at most (tests/tennis.test.js keeps that check).
'use strict';
/* global TennisSim -- engine.js */
const Model = (() => {
  // The columns of a player's row that are read here. engine.js lists them all.
  const NAME = 1,
    SEX = 2,
    RANK = 4,
    MATCHES = 6,
    LEVEL = 19,
    SHORT = 20;
  const COURTS = 'CHIG', // clay, hard, indoor, grass: the simulator's order
    KINDS = new Set(['challenger', 'itf', 'wta', 'atp', 'men', 'women', 'futures']), // what an event is, not where
    ALSO = { 'roland garros': 'french open' }, // an event's other name in the table of places
    DAY = 864e5,
    HOUR = 36e5,
    BEHIND = 6 * HOUR, // a match this long past its start time without being on is taken as over
    AHEAD = 3 * DAY, // how far ahead matches are listed
    // How much the simulator counts against the market's price, by level (tour, Challenger or WTA 125, ITF) and
    // sex (men, women). The model fitted these on 460,000 priced matches; the rest of the weight is the price's.
    SIM_WEIGHT = [
      [0.2, 0.2],
      [0.3, 0.2],
      [0.5, 0.5],
    ],
    TRADED = 0.12, // a wider gap between Polymarket's bid and ask means too few people are trading to go by it
    BLENDED = [0.02, 0.98], // a price outside this isn't blended in: that near the ends, the blend overreacts
    // Slips
    SOON = 36 * HOUR, // a slip's matches all start within this long
    ENOUGH = 20, // matches on record before a player's rating goes into a slip
    BAND = [0.62, 0.82], // a slip's picks: likely enough to trust, not so likely that they add nothing
    POOL = 12, // the most picks combined
    PAYS_DOUBLE = [1 / 3, 1 / 2], // chances whose fair payout is 2x to 3x
    LONG_SHOT = [1 / 8, 1 / 4]; // 4x to 8x

  let players = [],
    meta = null,
    places = {},
    names = [], // each player's name as plain words
    whole = new Map(), // sex and every word of a name, sorted -> the player's place in players
    short = new Map(); // sex, surname and first initial -> the same

  // ------------------------------------------------------------------ names and places
  /** Plain words: "Félix Auger-Aliassime" -> ['felix', 'auger', 'aliassime']. */
  const words = text =>
    text
      .normalize('NFD')
      .replace(/[\u0080-\uffff]/g, '') // what is left of an accented letter is the letter
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean);
  /** Where an event is played: "W15 Monastir" -> "monastir". tools/tennis_data.py names the table's places this way. */
  const place = name =>
    words(name)
      .filter(word => word.length > 1 && !KINDS.has(word))
      .join(' ');
  /** A row's short name, "Auger Aliassime F.", as surname and first initial: ['auger aliassime', 'f']. */
  function surnameAndInitial(player) {
    const parts = player[SHORT].split(' ');
    let initial = '';
    while (parts.length > 1 && /^[A-Za-z](-[A-Za-z])?\.?$/.test(parts[parts.length - 1])) initial = parts.pop()[0];
    return [words(parts.join(' ')).join(' '), initial.toLowerCase()];
  }
  /** A row's name is written surname first. The way it is said: "Zverev Alexander" -> "Alexander Zverev". */
  function said(player) {
    const surname = player[SHORT].replace(/( [A-Za-z](-[A-Za-z])?\.?)+$/, '');
    return player[NAME].startsWith(surname + ' ')
      ? `${player[NAME].slice(surname.length + 1)} ${surname}`
      : player[NAME];
  }

  /** Takes the three data files and makes the ways to find a player by name. */
  function ready(data) {
    ({ players, meta, places } = data);
    names = players.map(player => words(player[NAME]));
    whole = new Map();
    short = new Map();
    const add = (map, key, i) => map.set(key, map.has(key) ? null : i); // a key two players share finds neither
    players.forEach((player, i) => {
      const [surname, initial] = surnameAndInitial(player);
      add(whole, `${player[SEX]} ${names[i].slice().sort().join(' ')}`, i);
      if (initial) add(short, `${player[SEX]} ${surname} ${initial}`, i);
    });
  }
  /** A player's place in the ratings, by every word of the name in any order, else by surname and first initial. */
  function find(name, sex) {
    const typed = words(name);
    if (typed.length < 2) return null;
    const exact = whole.get(`${sex} ${typed.slice().sort().join(' ')}`);
    if (exact !== undefined && exact !== null) return exact;
    // The surname is everything after the first name, or just the last word.
    for (const surname of new Set([typed.slice(1).join(' '), typed[typed.length - 1]])) {
      const close = short.get(`${sex} ${surname} ${typed[0][0]}`);
      if (close !== undefined && close !== null) return close;
    }
    return null;
  }
  /** Both players of a match. When the source doesn't say the sex, the one under which both are found. */
  function pair(match) {
    const tries = (match.sex === null ? [0, 1] : [match.sex]).map(sex => match.names.map(name => find(name, sex)));
    return tries.find(found => found.every(i => i !== null)) || tries[0];
  }
  /** The court a match is on, from the table of places: by the event's name, then its city, for that month. */
  function courtOf(match) {
    const known = [match.event, match.city]
        .map(name => place(name))
        .map(name => places[name] || places[ALSO[name]])
        .find(Boolean),
      month = new Date(match.at).getUTCMonth();
    return known ? { court: known[month] || known[0], assumed: false } : { court: 'H', assumed: true };
  }

  // ------------------------------------------------------------------ the numbers
  const logit = p => Math.log(p / (1 - p)),
    sigmoid = x => 1 / (1 + Math.exp(-x));
  /** The simulator's chance pulled toward the market's, on the log-odds scale. Without a usable price, its own. */
  function blend(sim, market, weight) {
    if (market === null || market <= BLENDED[0] || market >= BLENDED[1]) return sim;
    return sigmoid(weight * logit(sim) + (1 - weight) * logit(market));
  }
  /** The simulator's chance that a beats b. Only what the phone knows goes in; the rest is left at "nothing special". */
  function simulate(a, b, court, level, bestOf, at) {
    const setup = {
      c: COURTS.indexOf(court),
      lvl: level,
      bo: bestOf,
      dk: Math.max(0, Math.floor(at / DAY) - meta.D0), // days since the ratings were made
      em: 0,
      h2h: 0,
      A: {},
      B: {},
    };
    return TennisSim.prepare(players[a], players[b], setup, meta).p;
  }
  /**
   * A match as a line. Every chance is the first player's. Without a rating for both players there is no number:
   * chance is null and unrated names who is missing.
   */
  function line(match) {
    const [a, b] = pair(match),
      { sex, city, bid, ask, ...base } = match; // base: what is shown as the source gave it
    if (a === null || b === null)
      return { ...base, chance: null, unrated: match.names.filter((_, i) => [a, b][i] === null) };
    const A = players[a],
      B = players[b],
      // Where the source doesn't say the level, it is a tour match if either player is a tour player, else a Challenger.
      level = match.level !== null ? match.level : Math.min(A[LEVEL], B[LEVEL], 1),
      { court, assumed } = courtOf(match),
      sim = simulate(a, b, court, level, match.bestOf, match.at),
      traded = bid !== null && ask - bid <= TRADED,
      market = traded ? (bid + ask) / 2 : null, // halfway between what buyers offer and sellers ask
      weight = SIM_WEIGHT[level][A[SEX]];
    return {
      ...base,
      rated: [said(A), said(B)],
      ranks: [A[RANK], B[RANK]],
      history: [A[MATCHES], B[MATCHES]],
      level,
      court,
      assumed,
      sim,
      market,
      untraded: bid !== null && !traded ? [bid, ask] : null,
      weight,
      chance: blend(sim, market, weight),
    };
  }
  /** The same match from both sources becomes one: ESPN's entry, with Polymarket's price turned to its first player. */
  function merged(matches) {
    const byPlayers = new Map();
    for (const match of matches) {
      // who: each player's place in the ratings, or the name's words for a player who isn't in them
      const who = pair(match).map((i, side) => (i === null ? words(match.names[side]).join(' ') : i)),
        key = who.slice().sort().join('|'),
        entry = { match, who },
        other = byPlayers.get(key);
      if (!other) byPlayers.set(key, entry);
      if (!other || other.match.source === match.source) continue; // a source's second listing of a match is left out
      const [kept, priced] = match.source === 'ESPN' ? [entry, other] : [other, entry],
        same = kept.who[0] === priced.who[0],
        { bid, ask, at } = priced.match;
      if (kept.match.bid !== null) continue; // it has its price already
      byPlayers.set(key, {
        who: kept.who,
        match: {
          ...kept.match,
          bid: bid === null || same ? bid : 1 - ask,
          ask: ask === null || same ? ask : 1 - bid,
          ...(kept.match.timed ? {} : { at, timed: true }), // ESPN sometimes knows only the day
        },
      });
    }
    return [...byPlayers.values()].map(entry => entry.match);
  }
  /** The lines for the matches found, soonest first: those on now, and those starting within the next days. */
  function lines(matches, now) {
    const current = matches.filter(m => (m.live || m.at > now - BEHIND) && m.at < now + AHEAD);
    return merged(current)
      .map(line)
      .sort((x, y) => x.at - y.at);
  }

  // ------------------------------------------------------------------ slips
  /** Every way to choose `size` of the picks. */
  const combinations = (picks, size) =>
    size === 0
      ? [[]]
      : picks.flatMap((pick, i) => combinations(picks.slice(i + 1), size - 1).map(rest => [pick, ...rest]));
  const slipOf = (name, legs) => {
    const chance = legs.reduce((p, leg) => p * leg.chance, 1);
    return { name, legs, chance, fair: 1 / chance }; // fair: what a dollar must come back as for the slip to break even
  };
  /**
   * Possible slips from the lines: the favourites between 62% and 82% in matches that start soon, have a market price
   * behind the number, and two players with enough matches on record. Different matches are taken as independent, so
   * a slip's chance is its picks' chances multiplied.
   */
  function slips(all, now) {
    const picks = all
        .filter(l => l.chance !== null && !l.live && l.at > now && l.at < now + SOON)
        .filter(l => l.market !== null && Math.min(...l.history) >= ENOUGH)
        .map(l => {
          const side = l.chance >= 0.5 ? 0 : 1;
          return { id: l.id, name: l.names[side], over: l.names[1 - side], chance: side ? 1 - l.chance : l.chance };
        })
        .filter(pick => pick.chance >= BAND[0] && pick.chance <= BAND[1])
        .sort((x, y) => y.chance - x.chance)
        .slice(0, POOL),
      taken = new Set(), // the slips already made, so that no two are the same picks
      legsOf = slip => slip.legs.map(leg => leg.id).join(),
      take = slip => {
        if (slip) taken.add(legsOf(slip));
        return slip;
      },
      /** The likeliest slip of those sizes whose chance is within the range. */
      likeliest = (name, sizes, [low, high]) =>
        take(
          sizes
            .flatMap(size => combinations(picks, size))
            .map(legs => slipOf(name, legs))
            .filter(slip => slip.chance >= low && slip.chance <= high && !taken.has(legsOf(slip)))
            .sort((x, y) => y.chance - x.chance)[0],
        );
    return [
      picks.length >= 2 ? take(slipOf('Safest two', picks.slice(0, 2))) : null,
      likeliest('Pays about double', [2, 3], PAYS_DOUBLE),
      likeliest('Long shot', [3, 4], LONG_SHOT),
    ].filter(Boolean);
  }

  // ------------------------------------------------------------------ any two players
  /** Up to eight players whose name has a word starting with each word typed, best ranked first. */
  function search(text, sex) {
    const typed = words(text),
      rank = i => players[i][RANK] || 1e6; // the unranked come last, those with the most matches first
    if (!typed.length) return [];
    return players
      .map((_, i) => i)
      .filter(i => sex === null || players[i][SEX] === sex)
      .filter(i => typed.every(start => names[i].some(word => word.startsWith(start))))
      .sort((x, y) => rank(x) - rank(y) || players[y][MATCHES] - players[x][MATCHES])
      .slice(0, 8);
  }
  /** What the app shows of a player. */
  const player = i => ({
    name: said(players[i]),
    sex: players[i][SEX],
    rank: players[i][RANK],
    history: players[i][MATCHES],
  });
  /** The simulator alone, for any two players of the same sex. No price goes in. */
  const headToHead = (a, b, court, bestOf, now) =>
    simulate(a, b, court, Math.min(players[a][LEVEL], players[b][LEVEL]), bestOf, now);
  /** The day the ratings were made, as a moment. */
  const ratingsDay = () => meta.D0 * DAY;

  return { ready, lines, slips, search, player, headToHead, ratingsDay, find, place, blend, BAND, ENOUGH };
})();
if (typeof module !== 'undefined') module.exports = Model;
