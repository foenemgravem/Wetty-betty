// The wording the Research screens share: percentages, prices, names of bets.
'use strict';
/* global esc, odd -- app.js */
/* global Ask -- ask.js */
/* global Calc -- calc.js */
/* global Stats -- stats.js */
const Words = (() => {
  const HOUSE = 'BetMGM', // the sportsbook whose prices come first
    YES = {
      // sold as yes or no, so there is no "under" to buy
      td: ['to score a touchdown', 'touchdowns'],
      hr: ['to hit a home run', 'home runs'],
      g: ['to score', 'goals'],
      card: ['to be carded', 'cards'],
    },
    SHOW = {
      // what a line about a player leads with
      nfl: {
        QB: ['pass_yds', 'pass_td', 'rush_yds'],
        RB: ['rush_yds', 'rec_yds', 'td'],
        K: ['kp'],
        any: ['rec', 'rec_yds', 'td'],
      },
      nba: { any: ['pts', 'reb', 'ast'] },
      nhl: { G: ['saves'], any: ['sog', 'p', 'g'] },
      soccer: { G: ['sv'], any: ['sh', 'sot', 'g'] },
      mlb: { P: ['pk', 'pouts'], any: ['h', 'tb', 'hr'] },
    },
    WALLS = {
      // what a defense is judged on: stat -> positions, or all of them
      nfl: {
        pass_yds: null,
        rush_yds: ['RB', 'QB'],
        rec_yds: ['WR', 'TE', 'RB'],
        rec: ['WR', 'TE', 'RB'],
        td: ['RB', 'WR', 'TE'],
      },
      nba: { pts: null, reb: null, ast: null, fg3: null },
      nhl: { sog: null, p: null, saves: null },
      soccer: { sh: null, sot: null, fc: null },
      mlb: { h: null, tb: null, pk: null },
    };
  const pct = p => Math.round(100 * p) + '%',
    signed = x => `${x < 0 ? '−' : '+'}${Math.abs(Math.round(100 * x))}%`,
    move = by => signed(by - 1),
    fair = p => odd(Calc.american(1 / Stats.clamp(p, 0.01, 0.99))),
    needs = price => 1 / Stats.dec(price),
    n1 = x => (x === null || x === undefined ? '' : Math.abs(x) >= 100 ? Math.round(x) : Math.round(x * 10) / 10),
    nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'),
    cap = s => s[0].toUpperCase() + s.slice(1),
    clock = s => new Date(s * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    when = s => new Date(s * 1000).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }),
    dayOf = iso =>
      new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
    names = l => (l.length > 2 ? `${l[0].n} and ${l.length - 1} more` : l.map(p => p.n).join(' and ')),
    plain = s =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z ]/g, '')
        .trim();
  const label = (f, k) => {
      const name = f.kind.get(k).name;
      return /^(1Q|TD|RBI)/.test(name) ? name : name[0].toLowerCase() + name.slice(1);
    },
    /** "under 5.5 receptions", "to score a touchdown", "2+ touchdowns" */
    bet = (f, k, side, line) =>
      YES[k] && side === 'over'
        ? line < 1
          ? YES[k][0]
          : `${Math.ceil(line)}+ ${YES[k][1]}`
        : `${side} ${line} ${label(f, k)}`,
    leads = (f, p) => {
      const l = (SHOW[f.sport] || {})[p.p] || (SHOW[f.sport] || {}).any || [];
      return l.filter(k => p.x[k]);
    },
    versus = (f, s) => `${s.home ? 'v' : 'at'} ${f.teams[s.opp]}`,
    game = (f, gi) => `${f.teams[f.games[gi][3]]} at ${f.teams[f.games[gi][2]]}`,
    /** The game line in words: "ATL −3.5, total 42.5". */
    gameLine = (f, gi) => {
      const g = f.games[gi],
        line = 'line' in f.at ? g[f.at.line] : null;
      if (line === null) return '';
      return `${line === 0 ? 'Even' : `${f.teams[line > 0 ? g[2] : g[3]]} −${Math.abs(line)}`}, total ${g[f.at.total]}`;
    },
    /** Is a price worth it? "At −120 it has to hit 55% of the time. I have 58%, so the price is good." */
    verdict = (price, p) => {
      if (!price || p === null) return '';
      const need = needs(price),
        so =
          p > need + 0.005 ? ', so the price is good' : p < need - 0.005 ? ', so the price is short' : ': about fair';
      return `At ${odd(price)} it has to hit ${pct(need)} of the time. I have ${pct(p)}${so}.`;
    },
    chip = (cmd, text, on) =>
      /* HTML */ `<button type="button" data-rs="${esc(cmd)}" aria-pressed="${!!on}">${text}</button>`,
    chips = (name, l, at, cmd) =>
      /* HTML */ `<div class="chips run" role="group" aria-label="${name}">
        ${l.map(([k, t]) => chip(`${cmd}|${k}`, esc(t), k === at)).join('')}
      </div>`,
    typed = text => Ask.odds(String(text).replace('−', '-'));
  return {
    HOUSE,
    YES,
    WALLS,
    pct,
    signed,
    move,
    fair,
    needs,
    n1,
    nth,
    cap,
    clock,
    when,
    dayOf,
    names,
    plain,
    label,
    bet,
    leads,
    versus,
    game,
    gameLine,
    verdict,
    chip,
    chips,
    typed,
  };
})();
