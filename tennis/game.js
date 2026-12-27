// The game itself on a game's page: who wins, the spread, the total, at any line. Football is priced from the line with
// the key-number table, hockey from the numbers of models/nhl, basketball by nba.js with whoever is marked out.
'use strict';
/* global esc -- app.js */
/* global NBA -- nba.js */
/* global Sheets -- sheets.js */
/* global Stats -- stats.js */
/* global Words -- words.js */
const Game = (() => {
  const { pct, fair } = Words,
    PUCKS = [4.5, 8.5]; // the totals hockey's file has a chance for, half a goal apart
  let at = { by: 0, total: 0 }; // the spread and total dialed in
  const sign = x => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x),
    teams = (f, gi) => f.games[gi].slice(2, 4).map(t => f.teams[t]),
    row = ([text, p]) =>
      /* HTML */ `<tr>
        <td>${esc(text)}</td>
        <td class="num"><b>${pct(p)}</b></td>
        <td class="num">${fair(p)}</td>
        <td><button type="button" class="btn s l" data-rs="gadd|${esc(text)}|${p.toFixed(4)}">Add</button></td>
      </tr>`,
    table = rows =>
      /* HTML */ `<table class="kv bets">
        <tbody>
          ${rows.map(row).join('')}
        </tbody>
      </table>`,
    dialed = (name, cmd, value) => /* HTML */ `<div class="dial"><b>${name}</b>${Sheets.dial(cmd, value)}</div>`,
    /** Both sides of a bet: the likelier one first. */
    winner = (home, away, p) => {
      const l = [
        [`${home} to win`, p],
        [`${away} to win`, 1 - p],
      ];
      return table(p >= 0.5 ? l : l.reverse());
    },
    overUnder = (line, unit, over) =>
      table([
        [`Over ${line} ${unit}`, over],
        [`Under ${line} ${unit}`, 1 - over],
      ]);

  function football(f, gi) {
    const g = f.games[gi],
      line = g[f.at.line];
    if (!f.board || line === null) return '';
    const [home, away] = teams(f, gi),
      [fav, dog] = line >= 0 ? [home, away] : [away, home],
      size = Math.abs(line),
      cover = Stats.covers(f, size, at.by),
      [margin, total] = (f.notes[gi] || {}).mine || [],
      mine =
        margin === undefined
          ? ''
          : ` My own number: ${margin >= 0 ? home : away} by ${Math.abs(margin).toFixed(1)}, ${total.toFixed(1)} points.`;
    return /* HTML */ `${winner(fav, dog, Stats.covers(f, size, 0))}${dialed('Spread', 'gs', sign(-at.by))}${table([
        [`${fav} ${sign(-at.by)}`, cover],
        [`${dog} ${sign(at.by)}`, 1 - cover],
      ])}${dialed('Total', 'gt', at.total)}${overUnder(at.total, 'points', Stats.passes(f, g[f.at.total], at.total))}
      <p class="sub">
        Priced from the line, with how often games really end on 3, 7 and the rest.${mine} On game day the line has been
        the better of the two; my number pays early in the week.
      </p>`;
  }

  function hockey(f, gi) {
    const m = (f.notes[gi] || {}).mine;
    if (!m) return '';
    const [home, away] = teams(f, gi),
      ahead = m.win >= 0.5,
      cover = m.two[ahead ? 0 : 1];
    return /* HTML */ `${winner(home, away, m.win)}${table([
        [`${ahead ? home : away} −1.5`, cover],
        [`${ahead ? away : home} +1.5`, 1 - cover],
      ])}${dialed('Total', 'gt', at.total)}${overUnder(at.total, 'goals', m.over[(at.total - PUCKS[0]) * 2])}
      <p class="sub">
        ${m.priced ? "The sportsbooks' price and my model, mixed" : 'My model alone, no price saved yet'}. I expect
        ${m.total.toFixed(1)} goals, with ${esc(m.goalies.join(' and '))} in net.
      </p>`;
  }

  /** Who is hurt on a team, {name: status}: the report the slate was made with, else the one in the sport's file. */
  const reported = (f, t) =>
    NBA.of(NBA.data.slate.status, f.teams[t]) ||
    Object.fromEntries(f.roster[t].filter(p => f.hurt.has(p.i)).map(p => [p.n, f.hurt.get(p.i).status]));
  /** The same with the owner's taps on top. */
  function tapped(f, t) {
    const status = { ...reported(f, t) };
    for (const p of f.roster[t]) {
      if (!f.set.has(p.i)) continue;
      for (const name of Object.keys(status)) if (Words.plain(name) === Words.plain(p.n)) delete status[name];
      if (f.set.get(p.i) !== 'in') status[p.n] = f.set.get(p.i);
    }
    return status;
  }
  function basketball(f, gi) {
    const [day, , ...ids] = f.games[gi].slice(0, 4);
    if (!NBA.ready || day < NBA.data.day) return '';
    const [home, away] = teams(f, gi),
      both = what => ({ [home]: what(ids[0]), [away]: what(ids[1]) }),
      since = both(t =>
        f.games.filter(g => g[0] > NBA.data.data_through && g[0] < day && g.slice(2, 4).includes(t)).map(g => g[0]),
      ),
      listed = day === NBA.data.day && NBA.data.slate.games.find(g => NBA.same(g.home, home) && NBA.same(g.away, away)),
      priced = who => NBA.price({ home, away, market: listed ? listed.market : null }, both(who), since, day),
      first = priced(t => reported(f, t)),
      now = priced(t => tapped(f, t)),
      moved = now.mine - first.mine,
      market = now.market !== null,
      p = market ? NBA.chance(now.line + moved, NBA.data.model.link_mkt) : now.p_mine,
      side = now.p_mine >= 0.5 ? [home, now.p_mine] : [away, 1 - now.p_mine];
    return /* HTML */ `${winner(home, away, p)}
      <p class="sub">
        ${market ? "The market's chance without the bookmaker's cut" : 'My model alone, no market price yet'}. My model
        says ${side[0]}
        ${pct(side[1])}.${
          Math.abs(moved) >= 0.05
            ? ` Your changes move the game ${Math.abs(moved).toFixed(1)} points toward ${moved > 0 ? home : away}.`
            : ' Mark someone out below and the game is priced again.'
        }
      </p>`;
  }

  const SPORT = { nfl: football, nhl: hockey, nba: basketball };
  function html(f, gi) {
    const inside = SPORT[f.sport] ? SPORT[f.sport](f, gi) : '';
    return (
      inside &&
      /* HTML */ `<h2>The game</h2>
        ${inside}`
    );
  }
  /** Sets the lines to where the game stands. `again` draws the page once more when the NBA ratings have loaded. */
  function open(f, gi, again) {
    const { line, total } = f.at,
      m = (f.notes[gi] || {}).mine;
    at = { by: Math.abs(f.games[gi][line]), total: f.games[gi][total] };
    if (f.sport === 'nhl' && m) at.total = m.over.reduce((best, p, i) => (Math.abs(p - 0.5) < Math.abs(m.over[best] - 0.5) ? i : best), 0) / 2 + PUCKS[0]; // prettier-ignore
    if (f.sport === 'nba' && !NBA.ready)
      NBA.load().then(again, () => {
        /* the page does without */
      });
  }
  /** Moves a line: football by one, or by a half when that lands on a half point; hockey by a half within its file. */
  function turn(f, k, d) {
    if (f.sport === 'nhl') at[k] = Math.max(PUCKS[0], Math.min(PUCKS[1], at[k] + d / 2));
    else at[k] += d * (Number.isInteger(at[k]) ? 0.5 : 1);
  }
  return { html, open, turn };
})();
