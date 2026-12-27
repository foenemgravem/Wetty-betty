// What the tracker asks Claude for: reading a slip, finding results, answering a question. Everything that comes back is checked before it's used.
'use strict';
/* global Calc -- calc.js */
const SPORTS = [
    'Tennis',
    'Soccer',
    'NFL',
    'NBA',
    'MLB',
    'NHL',
    'College football',
    'College basketball',
    'WNBA',
    'Golf',
    'MMA',
    'Other',
  ],
  APPS = [
    'BetMGM',
    'Fanatics',
    'FanDuel',
    'DraftKings',
    'bet365',
    'Caesars',
    'Polymarket',
    'Kalshi',
    'Novig',
    'PrizePicks',
  ];
const Ask = (() => {
  let sample = null,
    limits = null;
  const str = (v, n = 120) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : ''),
    num = v =>
      typeof v === 'number' && isFinite(v)
        ? v
        : typeof v === 'string' && v.trim() && isFinite(+v.replace(/[$,+]/g, ''))
          ? +v.replace(/[$,+]/g, '')
          : null,
    one = (v, list, d) => (list.includes(v) ? v : d);
  const odds = v => {
    v = num(v);
    if (v === null) return null;
    if (Math.abs(v) >= 100) return Math.round(v);
    return v > 1 && v < 100 ? Calc.american(v) : null;
  };
  const chance = v => {
    v = num(typeof v === 'string' ? v.replace('%', '') : v);
    if (v !== null && v > 0 && v < 1) v *= 100;
    return v !== null && v >= 1 && v <= 99 ? Math.round(v) : null;
  };
  const RES = ['open', 'won', 'lost', 'push'],
    KINDS = ['win', 'spread', 'total', 'prop', 'other'];
  /** Whatever Claude, a file or the chat hands over, in the tracker's own shape. */
  function clean(x) {
    const legs = (Array.isArray(x.legs) ? x.legs : [])
      .slice(0, 25)
      .map(l => ({
        pick: str(l.pick),
        event: str(l.event),
        sport: one(l.sport, SPORTS, 'Other'),
        kind: one(l.kind, KINDS, 'other'),
        odds: odds(l.odds),
        result: one(l.result, RES, 'open'),
      }))
      .filter(l => l.pick || l.event);
    const t = typeof x.placed === 'number' ? x.placed : Date.parse(x.placed),
      now = Date.now();
    let st = one(x.status, ['open', 'won', 'lost', 'push', 'cash'], 'open');
    if (st === 'open' && legs.length) st = Calc.fromLegs(legs);
    if (st === 'won')
      legs.forEach(l => {
        if (l.result === 'open') l.result = 'won';
      });
    if (st === 'lost' && legs.length === 1) legs[0].result = 'lost';
    const stake = num(x.stake),
      paid = num(x.paid);
    return {
      placed: isFinite(t) && t < now + 864e5 && t > 1e12 ? t : now,
      app: str(x.app, 30) || 'Other',
      stake: stake !== null && stake >= 0 ? stake : null,
      odds: odds(x.odds) || Calc.parlayOdds(legs),
      status: st,
      paid: st === 'cash' ? paid : null,
      bonus: x.bonus === true,
      live: x.live === true,
      boost: str(x.boost, 60),
      note: str(x.note, 300),
      close: odds(x.close),
      by: one(x.by, ['me', 'claude', 'other'], 'me'),
      chance: chance(x.chance),
      legs,
    };
  }
  /** Several lines of a prompt as one text. */
  const lines = (...parts) => parts.join('\n');
  /** What a slip looks like as data, and the rules for filling it in. */
  const SHAPE = () =>
    lines(
      'Reply with only JSON: {"bets":[{"app":string,"placed":"YYYY-MM-DDTHH:MM" or null,"stake":number or null,',
      '"odds":American integer for the whole slip or null,"status":"open"|"won"|"lost"|"push"|"cash",',
      '"paid":number or null,"bonus":boolean,"live":boolean,"boost":string,',
      `"legs":[{"pick":string,"event":string,"sport":one of ${JSON.stringify(SPORTS)},`,
      '"kind":"win"|"spread"|"total"|"prop"|"other","odds":American integer or null,',
      '"result":"open"|"won"|"lost"|"push"}]}]}.',
      'Rules: one entry per slip, never two for the same slip.',
      'Decimal or fractional odds become American.',
      '"Payout" or "returns" includes the stake, "to win" doesn\'t:',
      'if odds are missing but stake and payout are there, work the odds out.',
      '"paid" only for a cash out. "bonus" is true only for a bonus or free bet.',
      '"pick" is short, such as "Alcaraz to win" or "McCaffrey over 50.5 rushing yards";',
      '"event" is the match, such as "Alcaraz v Sinner".',
      "Use null for anything you can't see or that wasn't said. Never guess a stake, price or result.",
      `Today is ${Calc.day(Date.now())}. Apps are usually ${APPS.join(', ')}.`,
    );
  async function read(text, images) {
    const r = await sample.json(
      images
        ? `These are screenshots of someone's own sports betting slips. Copy every slip you can see.\n${SHAPE()}`
        : `Someone describes a bet they placed. Turn it into data.\n${SHAPE()}\n\nWhat they wrote:\n${text.slice(0, 4000)}`,
      images ? { images, cache: false } : { cache: false },
    );
    return (Array.isArray(r) ? r : r && Array.isArray(r.bets) ? r.bets : [])
      .slice(0, 40)
      .map(x => ({ b: clean(x || {}), dated: !!(x && x.placed) }))
      .filter(({ b }) => b.legs.length || b.stake !== null);
  }
  /** legs: [{id, pick, event, sport, placed}], nothing about money. */
  async function results(legs) {
    const r = await sample.json(
      lines(
        'Find the final results that decide these bets. Search the web for each one.',
        JSON.stringify(legs),
        `Today is ${Calc.day(Date.now())}. The event is on or shortly after "placed".`,
        'Reply with only JSON: {"legs":[{"id":string,"result":"won"|"lost"|"push"|"open",',
        '"why":string under 80 characters with the score or number,"url":string}]}.',
        'Mark won or lost only if you found the final result of exactly that event.',
        'If it hasn\'t finished, or you aren\'t sure, use "open".',
      ),
      { webSearch: true, cache: false },
    );
    return (r && Array.isArray(r.legs) ? r.legs : []).map(l => ({
      id: str(l.id, 60),
      result: one(l.result, RES, 'open'),
      why: str(l.why, 140),
      url: /^https:\/\//.test(l.url || '') ? l.url : '',
    }));
  }
  const TEAM_CODES =
    'ATL BOS BKN CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS';
  /** Today's NBA slate for the model on this device. Team codes and statuses are checked; anything else is dropped. */
  async function nba(day, known) {
    const r = await sample.json(
      lines(
        `Today is ${day} (US Eastern time). Search the web for:`,
        "today's NBA games with tip-off times in Eastern time;",
        "each game's current moneylines at a major US sportsbook;",
        "the NBA's latest official injury report for today's games;",
        'and which NBA teams played yesterday.',
        'Reply with only JSON: {"games":[{"away":"POR","home":"WAS","tip":"13:00","home_ml":-150,"away_ml":130}],',
        '"status":{"POR":{"Player Name":"out"}},"played_yesterday":["SAS"],',
        '"read":"where and when the injury report and the prices were read, under 100 characters"}.',
        `Team codes: ${TEAM_CODES}.`,
        'A status is exactly "out", "doubtful", "questionable" or "probable"; leave players who are available out.',
        "Moneylines are American integers, or null if you can't find them. Never guess a status or a price.",
        'If there are no NBA games today, reply {"games":[]}.',
      ),
      { webSearch: true, cache: false },
    );
    const code = c => (typeof c === 'string' && known(c.toUpperCase()) ? c.toUpperCase() : null),
      games = [],
      status = {},
      played = {};
    for (const g of Array.isArray(r && r.games) ? r.games.slice(0, 16) : []) {
      const away = code(g.away),
        home = code(g.home),
        h = odds(g.home_ml),
        w = odds(g.away_ml);
      if (!away || !home || away === home) continue;
      games.push({
        away,
        home,
        tip: /^\d\d:\d\d$/.test(g.tip) ? g.tip : '',
        market: h && w ? 1 / Calc.dec(h) / (1 / Calc.dec(h) + 1 / Calc.dec(w)) : null,
      });
    }
    for (const [t, list] of Object.entries(r && r.status && typeof r.status === 'object' ? r.status : {})) {
      const c = code(t);
      if (!c || !list || typeof list !== 'object') continue;
      for (const [name, st] of Object.entries(list).slice(0, 20))
        if (['out', 'doubtful', 'questionable', 'probable'].includes(st) && str(name, 40))
          (status[c] = status[c] || {})[str(name, 40)] = st;
    }
    const y = new Date(Date.parse(day + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
    for (const t of Array.isArray(r && r.played_yesterday) ? r.played_yesterday.slice(0, 30) : [])
      if (code(t)) played[code(t)] = [y];
    return { day, games, status, played, read: str(r && r.read, 120) };
  }
  // the player markets of the Research tab, by the names its data uses
  const MARKETS = {
    nfl: [
      'pass_yds passing yards, pass_td passing touchdowns, cmp completions, att pass attempts, int interceptions',
      'long_pass longest completion, pr_yds pass + rush yards, rush_yds rushing yards, car rush attempts',
      'long_rush longest rush, rec_yds receiving yards, rec receptions, long_rec longest reception',
      'rr_yds rush + receiving yards, td anytime touchdown, q1_pass_yds q1_rush_yds q1_rec_yds first-quarter yards',
      'fg field goals made, kp kicking points, tackles tackles + assists',
    ],
    nba: [
      'pts points, reb rebounds, ast assists, fg3 threes made, pra points + rebounds + assists, pr points + rebounds',
      'pa points + assists, ra rebounds + assists, stl steals, blk blocks, sb steals + blocks, tov turnovers',
      'q1_pts q1_reb q1_ast first quarter',
    ],
    nhl: [
      'sog shots on goal, p points, g goals, a assists, ppp power-play points, blk blocked shots, hits hits',
      'saves goalie saves, ga goals against',
    ],
    soccer: [
      'sh shots, sot shots on target, g goals, a assists, ga goal or assist, fc fouls committed, fs fouls won',
      'card cards, sv goalkeeper saves',
    ],
    mlb: [
      'h hits, tb total bases, hr home runs, rbi runs batted in, hrbi hits + RBIs, bb walks, so batter strikeouts',
      'pk pitcher strikeouts, pouts outs recorded, ph hits allowed, pbb walks allowed, pr runs allowed',
    ],
  };
  /** Player lines on a sportsbook screenshot. Anything that isn't a known market with a line and a price is dropped. */
  async function props(images) {
    const r = await sample.json(
      lines(
        'These are screenshots of player prop lines in a sportsbook app. Copy every player line you can see, nothing else.',
        'Reply with only JSON: {"lines":[{"sport":"nfl","player":"First Last","team":"abbreviation or null",',
        '"market":"rec_yds","line":45.5,"over":-115,"under":-105}]}.',
        '"over" and "under" are American odds, null when not shown.',
        'A line like "50+" is 49.5 with only an over. An anytime scorer is line 0.5 with only an over.',
        'Use exactly these market names:',
        ...Object.entries(MARKETS).map(([sport, names]) => `${sport}: ${names.join(', ')}`),
      ),
      { images, cache: false },
    );
    return (r && Array.isArray(r.lines) ? r.lines : [])
      .slice(0, 60)
      .map(l => ({
        sport: one(l.sport, Object.keys(MARKETS), null),
        player: str(l.player, 50),
        team: str(l.team, 30) || null,
        market: str(l.market, 20),
        line: num(l.line),
        over: odds(l.over),
        under: odds(l.under),
      }))
      .filter(l => l.sport && l.player && l.line !== null && l.line >= 0 && (l.over || l.under));
  }
  /** Who is hurt, resting or back for one game. */
  async function hurt(sport, teams, day) {
    const r = await sample.json(
      lines(
        `Search the web for the latest injury report and expected lineups of this ${sport} game:`,
        `${teams.join(' at ')}, on ${day}. Prefer the league's official report, then team reporters.`,
        `Reply with only JSON: {"players":[{"name":"First Last","team":"${teams[0]}","status":"out"}],`,
        '"read":"which report, and when it was published, under 100 characters"}.',
        `"team" is exactly "${teams[0]}" or "${teams[1]}".`,
        'A status is exactly "out", "doubtful", "questionable", "probable" or "in";',
        'use "in" for a player who had been listed and is now confirmed to play.',
        'Leave everyone else out. Never guess.',
      ),
      { webSearch: true, cache: false },
    );
    return {
      players: (r && Array.isArray(r.players) ? r.players : [])
        .slice(0, 50)
        .map(p => ({
          name: str(p.name, 50),
          team: one(p.team, teams, null),
          status: one(p.status, ['out', 'doubtful', 'questionable', 'probable', 'in'], null),
        }))
        .filter(p => p.name && p.status),
      read: str(r && r.read, 120),
    };
  }
  const answer = (question, facts, onText, signal) =>
    sample(
      lines(
        'Someone asks about their own betting record.',
        'Answer in plain words, at most 110 words, no headings, no lists longer than three lines.',
        "Use only the numbers below; if they don't answer it, say so.",
        'Groups under 30 bets are too small to prove anything: say that when it matters.',
        'Be straight about what loses money. Never tell them to bet more, raise stakes or win losses back.',
        '',
        'Their record (money in dollars):',
        JSON.stringify(facts),
        '',
        `Question: ${question.slice(0, 600)}`,
      ),
      { onText, signal, cache: false },
    );
  const WORDS = {
    not_granted: "Claude isn't allowed on this page yet. Open the page again and tap Allow.",
    rate_limited: "Claude is busy or you've hit your usage limit. Try again in a bit.",
    image_rejected: "That picture couldn't be read. Try a plain screenshot.",
    images_unavailable: "Pictures don't work here. Send the screenshot to Claude in the chat instead.",
    web_search_unavailable: "Claude can't look up results here. Mark them yourself, or ask in the chat.",
    invalid_json: "Claude couldn't make sense of that. Try once more, or fill it in by hand.",
    session_expired: 'Sign in to Claude again first.',
  };
  return {
    clean,
    read,
    results,
    nba,
    props,
    hurt,
    answer,
    odds,
    num,
    chance,
    say: e => WORDS[e && e.code] || "That didn't work. Try again in a moment.",
    start(s, l) {
      sample = s;
      limits = l;
    },
    get on() {
      return !!sample;
    },
    get photos() {
      return !!(sample && limits && limits.images);
    },
    get search() {
      return !!(sample && limits && limits.webSearch);
    },
    get max() {
      return limits && limits.images ? limits.images.maxCount : 1;
    },
  };
})();
if (typeof module !== 'undefined') module.exports = Ask;
