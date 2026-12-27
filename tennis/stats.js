// The sums behind the Research tab: no page, no storage, so they can be tested on their own (tools/stats_parity.js holds
// them against Python). A file per sport (stats/SPORT.json, written by models/props/pack.py) has the players' game logs,
// today's projections and the weights; this turns them into hit rates, chances, what-ifs and parlays.
'use strict';
const Stats = (() => {
  const files = {},
    waiting = {},
    BEFORE = '9999',
    clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
    curve = x => 1 / (1 + Math.exp(-x)),
    odds = p => Math.log(p / (1 - p)),
    mean = l => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);

  // ---------------------------------------------------------------- a sport's file
  function ready(f) {
    f.kind = new Map(f.markets.map(m => [m.k, m]));
    f.teams = f.teams || [];
    f.games = f.games || [];
    f.at = Object.fromEntries((f.fields || []).map((k, i) => [k, i]));
    f.players.forEach((p, i) => {
      p.i = i;
      p.sport = f.sport;
    });
    f.played = f.teams.map(() => []);
    f.coming = [];
    f.games.forEach((g, i) => {
      if (g[4] === null) f.coming.push(i);
      else {
        f.played[g[2]].push(i);
        f.played[g[3]].push(i);
      }
    });
    f.roster = f.teams.map(() => []);
    for (const p of f.players)
      if (p.g) {
        const last = p.g[p.g.length - 1] >> 1;
        p.gone = f.played[p.t].filter(g => g > last).length; // team games since he last played
        f.roster[p.t].push(p);
      }
    f.hurt = new Map((f.out || []).map(([i, state, note, back]) => [i, { status: state, note, back }]));
    f.notes = f.notes || {};
    f.named = new Set(Object.values(f.notes).flatMap(n => Object.values(n.starters || {}).map(x => x[0])));
    f.set = new Map(); // what the owner changed: player number -> 'out' or 'in'
    // a price counts only for the game it was quoted for: once that game has started it says nothing about the next one
    const playsOn = p => {
      const gi = nextGame(f, p.t);
      return gi === null ? null : f.games[gi][0];
    };
    f.price = new Map(
      (f.lines || [])
        .filter(([i, , , day]) => !day || day === playsOn(f.players[i]))
        .map(([i, k, books]) => [i + '|' + k, books]),
    );
    return f;
  }
  const load = k =>
    (waiting[k] =
      waiting[k] ||
      fetch(`stats/${k}.json`)
        .then(r => {
          if (!r.ok) throw new Error(r.status);
          return r.json();
        })
        .then(j => (files[k] = ready(j)))
        .catch(e => {
          delete waiting[k];
          throw e;
        }));

  // ---------------------------------------------------------------- who plays
  /** 'out', 'doubtful', 'questionable', 'probable' or 'in'. What the owner tapped wins over the injury report. */
  function status(f, p) {
    if (f.set.has(p.i)) return f.set.get(p.i);
    const h = f.hurt.get(p.i);
    return h ? h.status : p.gone > 1 && !f.named.has(p.i) ? 'out' : 'in';
  }
  const isOut = (f, p) => ['out', 'doubtful'].includes(status(f, p));

  /** Who plays where only one does (quarterback, goalie, kicker): the one named for this game, else the healthy one who
   *  started last. Null when the one named has never played. */
  function starter(f, team, pos, gi) {
    const said = ((f.notes[gi] || {}).starters || {})[f.teams[team]],
      p = said && f.players[said[0]];
    if (said && !p) return null;
    if (p && p.p === pos && !isOut(f, p)) return p;
    return f.roster[team]
      .filter(q => q.p === pos && !isOut(f, q))
      .sort((a, b) => b.s - a.s || a.gone - b.gone || b.m - a.m)[0];
  }

  /** The share of a team's usual output (or playing time) that sits out. Regulars only; someone gone for longer than
   *  `reach` games isn't news any more, the others' numbers already have it. */
  function missing(f, p, m) {
    if (!f.regular || m.pos.every(x => f.alone.includes(x))) return null; // passing, saves: only one plays
    let there = 0,
      gone = 0,
      time = 0,
      timeGone = 0;
    const who = [];
    for (const q of f.roster[p.t]) {
      const out = isOut(f, q), // then what counts is what he did before his last game, which may have been cut short
        his = out ? q.mb : q.m,
        x = q.x[m.k],
        usual = x ? x[out ? 5 : 2] : ((q.u || {})[m.k] || [0, 0])[out ? 1 : 0];
      if (!m.pos.includes(q.p) || his < f.regular || q.gone >= f.reach) continue;
      if (out) {
        gone += usual;
        timeGone += his;
        if (q !== p) who.push([usual, q]);
      } else {
        there += usual;
        time += his;
      }
    }
    return {
      share: clamp(gone / (there + gone + 1e-9), 0, 0.7),
      time: clamp(timeGone / (time + timeGone + 1e-9), 0, 0.7),
      who: who.sort((a, b) => b[0] - a[0]).map(x => x[1]), // the one who leaves the most behind first
    };
  }

  // ---------------------------------------------------------------- the coming game
  const nextGame = (f, team, now = Date.now()) =>
    f.coming.find(g => (f.games[g][2] === team || f.games[g][3] === team) && f.games[g][1] * 1000 > now - 36e5) ?? null;
  /** Everything about a game that moves a player's number. */
  function setting(f, p, gi) {
    if (gi === null || gi === undefined) return {};
    const g = f.games[gi],
      home = g[2] === p.t,
      opp = home ? g[3] : g[2],
      days = (Date.parse(g[0]) - Date.parse(f.games[p.g[p.g.length - 1] >> 1][0])) / 864e5, // since he last played
      s = { gi, home, opp, tired: days <= 1 };
    if (f.alone.includes(p.p)) s.role = starter(f, p.t, p.p, gi) === p; // the only one who plays there, or not at all
    if ('line' in f.at) {
      const line = g[f.at.line],
        total = g[f.at.total],
        sky = (f.notes[gi] || {}).weather;
      if (line !== null && total !== null) s.edge = (home ? 1 : -1) * line;
      s.total = total;
      s.wind = g[f.at.roof] ? 0 : sky ? sky[1] : 8;
    }
    return s;
  }

  /** The very highest numbers at a position only come true in part: the share that is left of this one. */
  function ceiling(m, pos, mu) {
    const [start, lost] = m.top[pos];
    return Math.max(mu / start, 1) ** -lost;
  }
  /** His projection for a market in a setting, and what each thing did to it. `role`: true if he starts, false off the
   *  bench, left out for what the setting says, or what he did last time. */
  function project(f, p, k, s = {}, role = s.role) {
    const m = f.kind.get(k),
      x = p.x[k];
    if (!m || !x || !m.move) return null;
    const w = m.move[p.p];
    if (!w) return null;
    const usual = role === undefined || role === !!p.s,
      base = (usual ? x[0] : x[1]) ?? x[0],
      parts = [],
      add = (name, log) => {
        const by = Math.exp(log);
        if (Math.abs(by - 1) >= 0.0005) parts.push({ name, by });
        return by;
      };
    let mu = base;
    if (s.opp !== undefined) {
      const allows = (m.allowed[p.p] || {})[f.teams[s.opp]];
      if (allows) mu *= add('opponent', w.opponent * Math.log(allows));
      if (s.home) mu *= add('home', w.home);
      if (s.tired) mu *= add('tired', w.tired);
      if ('team_total' in w) {
        if (s.edge !== undefined)
          mu *= add(
            'line',
            w.team_total * Math.log(clamp((s.total + s.edge) / 2, 8, 45) / 22.5) + (w.favorite * s.edge) / 10,
          );
        if (s.wind) mu *= add('wind', (w.wind * Math.min(s.wind, 25)) / 10);
      }
    }
    const gone = missing(f, p, m);
    if (gone) {
      const by = add(
        'missing',
        w.missing * Math.log((1 - x[3]) / (1 - gone.share)) + w.missing_time * Math.log((1 - x[4]) / (1 - gone.time)),
      );
      mu *= by;
      const part = parts.find(q => q.name === 'missing');
      if (part) part.who = gone.who;
    }
    mu *= add('ceiling', Math.log(ceiling(m, p.p, mu)));
    return { mu, base, parts };
  }

  // ---------------------------------------------------------------- chances
  /** The chance of more than `line` when `mu` is expected: a negative binomial with extra zeros. */
  function over(mu, line, s) {
    const top = Math.floor(line);
    if (top < 0) return 1;
    const log = Math.log(Math.max(mu, 1e-4)),
      size = Math.exp(clamp(s[0] + s[1] * log, -5, 9)),
      zero = curve(clamp(s[2] + s[3] * log, -14, 3)),
      average = mu / (1 - zero),
      q = average / (size + average);
    let term = Math.exp(size * Math.log(size / (size + average))),
      sum = term;
    for (let n = 1; n <= top; n++) {
      term *= ((n - 1 + size) / n) * q;
      sum += term;
    }
    return (1 - zero) * Math.max(0, 1 - sum);
  }
  const values = (f, p, k) => {
    const m = f.kind.get(k),
      n = p.g ? p.g.length : p.d.length,
      from = p.g ? p.c : p.s;
    return Array.from({ length: n }, (_, i) =>
      Math.max(
        0,
        m.cols.reduce((sum, c, j) => sum + (m.times ? m.times[j] : 1) * ((from[c] || [])[i] || 0), 0),
      ),
    );
  };
  /** The curve's chance, set right: how honest it was in the test, and how his own last 20 games at this line went. */
  function chance(f, p, k, line, mu) {
    const m = f.kind.get(k),
      raw = over(mu, line, m.curve),
      last = values(f, p, k).slice(-20),
      own = last.length >= 10 ? last.filter(v => v > line).length / last.length - raw : 0;
    return curve(m.fix[0] + m.fix[1] * odds(clamp(raw, 0.005, 0.995)) + m.fix[2] * own);
  }
  const dec = a => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
  /** The sportsbook's own chance of the over, its cut taken out. */
  const fairShare = (o, u) => 1 / dec(o) / (1 / dec(o) + 1 / dec(u));
  const UNTESTED = { weights: [-0.05, 1.05, 0.2, 0], cold: { below: 0, rec: 0, other: 0 } }; // mostly the price
  /** Price, projection and his own last 20 games at this line, with the weights that did best on real prices. */
  function blend(f, p, k, line, mine, market) {
    const { weights: w, cold } = f.blend || UNTESTED,
      last = values(f, p, k).slice(-20),
      own = last.length >= 10 ? last.filter(v => v > line).length / last.length : null,
      run = own === null ? 0 : Math.max(0, cold.below - own) * (k === 'rec' ? cold.rec : cold.other);
    return curve(
      w[0] +
        w[1] * odds(clamp(market, 0.05, 0.95)) +
        w[2] * odds(clamp(mine, 0.03, 0.97)) +
        w[3] * (own === null ? 0 : own - market) +
        run,
    );
  }
  /** The half-point line closest to an even chance. */
  function evenLine(f, p, k, mu) {
    let best = 0.5,
      gap = 1;
    for (let line = Math.max(0.5, Math.floor(mu * 0.4) + 0.5); line <= mu * 1.7 + 1.5; line++) {
      const d = Math.abs(chance(f, p, k, line, mu) - 0.5);
      if (d < gap) {
        gap = d;
        best = line;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- his past games
  /** One row a game, oldest first, with this market's number. */
  function games(f, p, k) {
    const v = values(f, p, k);
    if (!p.g)
      return v.map((x, i) => ({
        i,
        v: x,
        date: p.d[i],
        opp: f.opponents[p.o[i]],
        oppId: f.opponent_ids[p.o[i]],
        event: f.events[p.e[i]],
        surface: p.f[i],
        level: p.l[i],
        won: p.w[i] === '1',
        served: p.v[i] === '1',
      }));
    return v.map((x, i) => {
      const gi = p.g[i] >> 1,
        home = !!(p.g[i] & 1),
        g = f.games[gi];
      return {
        i,
        gi,
        v: x,
        home,
        date: g[0],
        opp: home ? g[3] : g[2],
        start: p.st[i] === '1',
        mins: p.mi[i],
        us: home ? g[4] : g[5],
        them: home ? g[5] : g[4],
      };
    });
  }
  /** Leaves the games that fit: {last, season, vs, home, start, with: player, without: player, surface, level}. */
  function pick(f, rows, w = {}) {
    let l = rows;
    if (w.vs !== undefined && w.vs !== null) l = l.filter(g => g.opp === w.vs);
    if (w.home !== undefined && w.home !== null) l = l.filter(g => g.home === w.home);
    if (w.start !== undefined && w.start !== null) l = l.filter(g => g.start === w.start);
    if (w.since) l = l.filter(g => g.date >= w.since);
    if (w.surface) l = l.filter(g => w.surface.includes(g.surface));
    for (const [q, there] of [
      [w.with, true],
      [w.without, false],
    ])
      if (q) {
        const his = new Set(q.g.map(x => x >> 1));
        l = l.filter(g => his.has(g.gi) === there);
      }
    return w.last ? l.slice(-w.last) : l;
  }
  const hits = (rows, line, side = 'over') => rows.filter(g => (side === 'over' ? g.v > line : g.v < line)).length;

  /** What a defense allows this position, and where that ranks: 1 = allows the least. */
  function wall(f, k, pos, team) {
    const t = (f.kind.get(k).allowed || {})[pos];
    if (!t || !(f.teams[team] in t)) return null;
    const by = t[f.teams[team]],
      all = Object.entries(t).filter(([name]) => f.teams.includes(name) && name !== '?');
    return { by, rank: 1 + all.filter(([, v]) => v < by).length, of: all.length };
  }

  // ---------------------------------------------------------------- one line, everything about it
  /** The best price for a side among the sportsbooks that show this very line, and BetMGM's own. */
  function shop(books, line, side) {
    const at = Object.entries(books || {}).filter(([, b]) => b[0] === line),
      price = b => b[side === 'over' ? 1 : 2],
      best = at.sort((a, b) => price(b[1]) - price(a[1]))[0];
    return { best: best ? { book: best[0], price: price(best[1]) } : null, all: at };
  }
  /** The sportsbooks' middle line and what they think of it, cut taken out. */
  function middle(books) {
    const l = Object.values(books || {});
    if (!l.length) return null;
    const lines = l.map(b => b[0]).sort((a, b) => a - b),
      line = lines[Math.floor((lines.length - 1) / 2)],
      p = l.filter(b => b[0] === line).map(b => fairShare(b[1], b[2]));
    return { line, p: mean(p), n: p.length };
  }
  /** Everything known about "this player over or under this line in this game". */
  function read(f, p, k, line, s, role) {
    const pr = project(f, p, k, s, role);
    if (!pr) return null;
    const books = f.price.get(p.i + '|' + k),
      mine = chance(f, p, k, line, pr.mu),
      at = Object.values(books || {}).filter(b => b[0] === line),
      market = at.length ? mean(at.map(b => fairShare(b[1], b[2]))) : null;
    return { ...pr, line, books, mine, market, p: market === null ? mine : blend(f, p, k, line, mine, market) };
  }

  // ---------------------------------------------------------------- the game itself (football)
  /** The chance that a team expected to win by `by` wins by more than `line`, pushes left out. The table has what happened
   *  to teams favored by that much, so margins of 3 and 7 count for what they are. */
  function covers(f, by, line) {
    const { far, table } = f.board,
      row = table[Math.min(Math.round(Math.abs(by) * 2), table.length - 1)],
      sign = by < 0 ? -1 : 1;
    let more = 0,
      less = 0;
    row.forEach((p, i) => {
      const margin = sign * (i - far);
      if (margin > line) more += p;
      else if (margin < line) less += p;
    });
    return more / (more + less);
  }
  const passes = (f, expected, line) => bell((expected - line) / f.board.sd);

  // ---------------------------------------------------------------- parlays
  /** The share of a bell curve below x (Abramowitz and Stegun 26.2.17). */
  function bell(x) {
    const t = 1 / (1 + 0.2316419 * Math.abs(x)),
      tail =
        (Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI)) *
        t *
        (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x > 0 ? 1 - tail : tail;
  }
  function bellAt(p) {
    // the point of a bell curve with share p below it (Acklam)
    const a = [
        -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
        2.506628277459239,
      ],
      b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572],
      c = [
        -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968,
        2.938163982698783,
      ],
      d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    p = clamp(p, 1e-6, 1 - 1e-6);
    const tail = q =>
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    if (p < 0.02425) return tail(Math.sqrt(-2 * Math.log(p)));
    if (p > 0.97575) return -tail(Math.sqrt(-2 * Math.log(1 - p)));
    const q = p - 0.5,
      r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  /** How two legs move together: from the measured table, 0 if they never met in it. */
  function tie(a, b) {
    if (a.sport !== b.sport || a.gi === null || a.gi !== b.gi || !a.k || !b.k) return 0;
    const f = files[a.sport];
    if (!f || !f.together) return 0;
    const same = a.i === b.i,
      t = f.together[same ? 'same' : a.t === b.t ? 'mate' : 'rival'] || {},
      r = same && a.k === b.k ? 0.98 : (t[a.k + '|' + b.k] ?? t[b.k + '|' + a.k] ?? 0);
    return a.side === b.side ? r : -r;
  }
  /** The chance that every leg hits. Legs of one game are drawn together from a bell curve with the measured ties;
   *  different games don't touch each other. */
  function together(legs, draws = 40000) {
    const plain = legs.reduce((x, l) => x * l.p, 1);
    const groups = new Map();
    legs.forEach((l, i) => {
      const key = l.gi === null || l.gi === undefined ? 'solo' + i : l.sport + l.gi;
      groups.set(key, [...(groups.get(key) || []), l]);
    });
    let all = 1;
    for (const g of groups.values()) {
      const n = g.length;
      if (n === 1) {
        all *= g[0].p;
        continue;
      }
      const r = g.map((a, i) => g.map((b, j) => (i === j ? 1 : tie(a, b))));
      if (r.every((row, i) => row.every((v, j) => i === j || !v))) {
        all *= g.reduce((x, l) => x * l.p, 1);
        continue;
      }
      let L = null;
      for (let keep = 1; !L; keep *= 0.9) L = triangle(r.map((row, i) => row.map((v, j) => (i === j ? 1 : v * keep))));
      const need = g.map(l => bellAt(l.p)),
        rnd = dice(20261226);
      let hit = 0;
      for (let d = 0; d < draws; d++) {
        const z = need.map(() => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()));
        let ok = true;
        for (let i = 0; i < n && ok; i++) {
          let x = 0;
          for (let j = 0; j <= i; j++) x += L[i][j] * z[j];
          ok = x < need[i];
        }
        if (ok) hit++;
      }
      all *= hit / draws;
    }
    return { p: all, plain };
  }
  function triangle(a) {
    const n = a.length,
      L = a.map(() => new Array(n).fill(0));
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= i; j++) {
        let s = a[i][j];
        for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
        if (i === j) {
          if (s <= 1e-9) return null;
          L[i][i] = Math.sqrt(s);
        } else L[i][j] = s / L[j][j];
      }
    return L;
  }
  function dice(a) {
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** In how many of the games they all played did every one of these legs hit? Null if they never met. */
  function joint(legs) {
    const f = files[legs[0].sport];
    if (!f || legs.length < 2 || legs.some(l => !l.k || l.sport !== legs[0].sport)) return null;
    const per = legs.map(
        l => new Map(games(f, f.players[l.i], l.k).map(g => [g.gi, l.side === 'over' ? g.v > l.line : g.v < l.line])),
      ),
      shared = [...per[0].keys()].filter(g => per.every(m => m.has(g)));
    return shared.length ? { n: shared.length, hit: shared.filter(g => per.every(m => m.get(g))).length } : null;
  }

  return {
    BEFORE,
    load,
    ready,
    files,
    status,
    isOut,
    starter,
    missing,
    nextGame,
    setting,
    project,
    ceiling,
    over,
    chance,
    blend,
    evenLine,
    values,
    games,
    pick,
    hits,
    wall,
    shop,
    middle,
    read,
    covers,
    passes,
    fairShare,
    dec,
    together,
    tie,
    joint,
    mean,
    clamp,
  };
})();
if (typeof module !== 'undefined') module.exports = Stats;
