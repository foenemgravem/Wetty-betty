// The tennis matches coming up, found by the phone itself. ESPN's scoreboards list the main tours' matches. Polymarket
// lists tour, Challenger and ITF matches, each with the price people are trading at. Neither needs a key or an
// account. model.js turns what comes back into lines.
//
// A match, from either source: { id, source, at (ms), timed, event, city, round, sex (0 men, 1 women), level (0 main
// tour, 1 Challenger, 2 ITF), bestOf, names: [first, second], live, bid, ask }. sex and level are null when the source
// doesn't say. bid and ask are Polymarket's for the first player, or null.
'use strict';
const Sources = (() => {
  const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/tennis/',
    POLYMARKET = 'https://gamma-api.polymarket.com/events?closed=false&limit=200&series_id=',
    TOURS = ['atp', 'wta'], // ESPN's two scoreboards
    SERIES = [
      // Polymarket's number for each of its lists, and what the list itself settles: the players' sex, the level
      { id: 10365, sex: 0, level: null }, // men: the main tour and Challengers
      { id: 10366, sex: 1, level: null }, // women
      { id: 11634, sex: null, level: 2 }, // ITF, men and women
    ],
    TOUR = 0,
    CHALLENGER = 1,
    SINGLES = { 'mens-singles': 0, 'womens-singles': 1 },
    PAGE = 200, // events Polymarket gives per request
    PAGES = 5,
    WAIT = 15000, // a source that hasn't answered after this long is left out
    DAY = 864e5;

  /** Singles matches that aren't over, from one of ESPN's scoreboards. */
  function espn(board) {
    const matches = [];
    for (const event of board.events || [])
      for (const draw of event.groupings || []) {
        const sex = SINGLES[draw.grouping && draw.grouping.slug];
        if (sex === undefined) continue;
        for (const match of draw.competitions || []) {
          const names = (match.competitors || [])
              .slice()
              .sort((a, b) => a.order - b.order)
              .map(player => player.athlete && player.athlete.displayName),
            state = (match.status && match.status.type && match.status.type.state) || '',
            round = (match.round && match.round.displayName) || '';
          if (names.length !== 2 || names.some(name => !name || name === 'TBD') || !['pre', 'in'].includes(state))
            continue;
          matches.push({
            id: 'e' + match.id,
            source: 'ESPN',
            at: Date.parse(match.date),
            timed: match.timeValid !== false,
            event: event.shortName || event.name || '',
            city: ((match.venue && match.venue.fullName) || (event.venue && event.venue.displayName) || '').split(
              ',',
            )[0],
            round,
            sex,
            level: TOUR, // ESPN lists the main tours only
            // Only the men's main draw of a Grand Slam is best of five.
            bestOf: event.major && sex === 0 && !/qualif/i.test(round) ? 5 : 3,
            names,
            live: state === 'in',
            bid: null,
            ask: null,
          });
        }
      }
    return matches;
  }

  /** Singles matches that aren't over, from one of Polymarket's lists of events. */
  function polymarket(events, series) {
    const matches = [];
    for (const event of events) {
      const market = (event.markets || []).find(m => m.sportsMarketType === 'moneyline' && !m.closed);
      if (!market || event.ended) continue;
      let names;
      try {
        names = JSON.parse(market.outcomes);
      } catch (e) {
        continue;
      }
      // A doubles match names each side as "One / Two".
      if (
        !Array.isArray(names) ||
        names.length !== 2 ||
        names.some(name => typeof name !== 'string' || name.includes('/'))
      )
        continue;
      const title = event.title || '',
        where = title.includes(':') ? title.split(':')[0].trim() : '',
        kind = /^([MW])\d/.exec(where), // an ITF event is named by its size: "M25 Marrakech", "W15 Monastir"
        bid = Number(market.bestBid),
        ask = Number(market.bestAsk),
        priced = bid > 0 && ask < 1 && ask >= bid;
      matches.push({
        id: 'p' + event.id,
        source: 'Polymarket',
        at: Date.parse(event.startTime || market.gameStartTime),
        timed: true,
        event: where,
        city: where,
        round: '',
        sex: series.sex !== null ? series.sex : kind ? (kind[1] === 'M' ? 0 : 1) : null,
        level: series.level !== null ? series.level : /challenger/i.test(title) ? CHALLENGER : null,
        bestOf: 3,
        names,
        live: !!event.live,
        bid: priced ? bid : null,
        ask: priced ? ask : null,
      });
    }
    return matches;
  }

  async function read(url) {
    const answer = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout ? AbortSignal.timeout(WAIT) : undefined,
    });
    if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
    return answer.json();
  }
  /** Every event of one of Polymarket's series, a page at a time. */
  async function everyEvent(series) {
    const events = [];
    for (let page = 0; page < PAGES; page++) {
      const batch = await read(`${POLYMARKET}${series.id}&offset=${page * PAGE}`);
      events.push(...batch);
      if (batch.length < PAGE) break;
    }
    return events;
  }
  /**
   * Asks both sources. Returns the matches found and the names of the sources that didn't answer in full; when
   * neither answered at all, there is nothing to show and it throws.
   */
  async function load(now) {
    const compact = ms => new Date(ms).toISOString().slice(0, 10).replace(/-/g, ''),
      days = `${compact(now - DAY)}-${compact(now + 2 * DAY)}`, // a tournament counts if it is on around now
      asked = [
        ...TOURS.map(tour => ['ESPN', read(`${ESPN}${tour}/scoreboard?dates=${days}`).then(espn)]),
        ...SERIES.map(series => ['Polymarket', everyEvent(series).then(events => polymarket(events, series))]),
      ],
      answers = await Promise.allSettled(asked.map(([, answer]) => answer)),
      failed = asked.filter((_, i) => answers[i].status === 'rejected').map(([name]) => name);
    if (failed.length === asked.length) throw new Error('no source answered');
    const found = answers.flatMap(answer => answer.value || []).filter(match => Number.isFinite(match.at));
    // ESPN lists a shared event on both scoreboards: each match once.
    return { matches: [...new Map(found.map(match => [match.id, match])).values()], missing: [...new Set(failed)] };
  }

  return { espn, polymarket, load };
})();
if (typeof module !== 'undefined') module.exports = Sources;
