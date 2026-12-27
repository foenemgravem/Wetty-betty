// The NBA model, run on the device. nba.json holds the ratings and the model as they stood after the last game in the data;
// this file repeats models/nba/features.tonight() and today.py step for step. tests/parity.js holds it against Python's numbers.
'use strict';
const NBA = (() => {
  let D = null;
  const NAME = 0,
    TEAM = 1,
    MU = 2,
    MU_LONG = 3,
    Q = 4,
    START = 5,
    GP = 6,
    WORTH = 7,
    MK = 8,
    LAST = 9,
    PF = 10;
  const plain = s =>
    s
      .toLowerCase()
      .replace(/-/g, ' ')
      .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '')
      .replace(/[^a-z ]/g, '')
      .trim();
  const dayOf = s => Math.round(Date.parse(s + 'T00:00:00Z') / 864e5),
    or = (v, d) => (v === null || v === undefined ? d : v);

  // ---- the normal curve, to full precision
  function erf(x) {
    const a = Math.abs(x);
    let r;
    if (a < 3) {
      let term = a,
        sum = a;
      for (let n = 1; n < 80; n++) {
        term *= (-a * a) / n;
        sum += term / (2 * n + 1);
      }
      r = (2 / Math.sqrt(Math.PI)) * sum;
    } else {
      let f = 0;
      for (let n = 60; n >= 1; n--) f = n / 2 / (a + f);
      r = 1 - Math.exp(-a * a) / Math.sqrt(Math.PI) / (a + f);
    }
    return x < 0 ? -r : r;
  }
  const cdf = z => 0.5 * (1 + erf(z / Math.SQRT2));
  function inverse(p) {
    // Acklam's approximation, then one Newton step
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
    let q, x;
    if (p < 0.02425) {
      q = Math.sqrt(-2 * Math.log(p));
      x =
        (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    } else if (p > 1 - 0.02425) {
      q = Math.sqrt(-2 * Math.log(1 - p));
      x =
        -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    } else {
      q = p - 0.5;
      const r = q * q;
      x =
        ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    }
    return x - (cdf(x) - p) * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  }
  const chance = (x, link) => cdf((Math.sign(x) * Math.abs(x) ** link[1]) / link[0]);
  const marginFor = (p, link) => {
    const z = inverse(p);
    return Math.sign(z) * (Math.abs(z) * link[0]) ** (1 / link[1]);
  };
  const american = p => (p >= 0.5 ? -Math.round((100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));

  // ---- boosted trees
  function grow(trees, x) {
    let s = 0;
    for (const t of trees) {
      let i = t.root;
      while (i >= 0) i = x[t.f[i]] <= t.t[i] ? t.l[i] : t.r[i];
      s += t.v[-i - 1];
    }
    return s;
  }

  // ---- who is who
  const team = code => D.teams[D.alias[code] || code] || D.teams[code];
  const known = id =>
    D.players[id] || ['?', 0, null, null, null, null, 0, D.consts.replacement, D.consts.replacement, null, ...D.debut];
  const rosterOf = (tid, day) =>
    Object.keys(D.players)
      .filter(
        i => D.players[i][TEAM] === tid && D.players[i][LAST] && dayOf(D.players[i][LAST]) > day - D.consts.roster_days,
      )
      .map(Number);

  /** Minutes for the players who dress, each side adding up to 240. sides: [ids of the home team, ids of the away team]. */
  function minutes(sides, playoff, day) {
    const out = new Map();
    for (const ids of sides) {
      const rows = ids.map(id => {
        const p = known(id),
          mu = or(p[MU], 12),
          q = or(p[Q], 0.6);
        return { id, p, mu, q, e: q * mu };
      });
      const S = rows.reduce((s, r) => s + r.e, 0),
        smu = rows.reduce((s, r) => s + r.mu, 0);
      const raw = rows.map(r => {
        const above = rows.filter(o => o.e > r.e).length,
          same = rows.filter(o => o.e === r.e).length,
          f = {
            mu: r.mu,
            q: r.q,
            e: r.e,
            S,
            nd: rows.length,
            rank: above + (same + 1) / 2,
            share: r.e / S,
            start: or(r.p[START], 0),
            smu,
            ml: or(r.p[MU_LONG], r.mu),
            gp: Math.min(r.p[GP], 200),
            po: playoff ? 1 : 0,
            layoff: r.p[LAST] ? Math.min(day - dayOf(r.p[LAST]), 60) : 60,
          };
        return Math.max(
          grow(
            D.minutes.trees,
            D.minutes.features.map(k => f[k]),
          ),
          1e-6,
        );
      });
      const sum = raw.reduce((s, v) => s + v, 0);
      rows.forEach((r, i) => out.set(r.id, (raw[i] * 240) / sum));
    }
    return out;
  }

  /** (minutes out, summed value out, largest single value out) for a team's rotation, given who is dressed. */
  function missing(t, dressed) {
    let mins = 0,
      total = 0,
      star = 0;
    for (const [id, last, mu, w] of t.rotation)
      if (t.games - last <= D.consts.rotation_games && !dressed.has(id)) {
        const v = (mu * (w - D.consts.replacement)) / 48;
        mins += mu;
        total += v;
        star = Math.max(star, v);
      }
    return [mins, total, star];
  }

  /** One row of features for home team h against a, with the given players dressed. The twin of features.tonight(). */
  function tonight(h, a, dh, da, o) {
    const day = o.day,
      c = D.consts,
      m = minutes([[...dh], [...da]], o.playoff, day),
      n = D.profile.length;
    const sum = ids => {
      const s = new Array(n + 2).fill(0);
      for (const id of ids) {
        const p = known(id),
          w = m.get(id);
        for (let j = 0; j < n; j++) s[j] += (p[PF + j] * w) / 240;
        s[n] += (5 * w * or(p[WORTH], c.replacement)) / 240;
        s[n + 1] += (w * p[MK]) / 48;
      }
      return s;
    };
    const sh = sum(dh),
      sa = sum(da),
      home = o.neutral ? 0 : 1,
      mh = missing(h, dh),
      ma = missing(a, da);
    const dates = t => [...new Set(t.recent.concat(o.played[t.id] || []))].map(dayOf),
      since = t =>
        Math.min(
          4,
          ...dates(t)
            .filter(d => d < day && day - d < 100)
            .map(d => day - d),
        ),
      busy = t => dates(t).filter(d => day - d > 0 && day - d <= 4).length;
    const f = {
      elo: h.elo - a.elo + c.elo_home * home,
      eff_h: D.league + h.off - a.dfn + (c.od_home / 2) * home,
      eff_a: D.league + a.off - h.dfn - (c.od_home / 2) * home,
      pace: D.lpace + h.pace + a.pace,
      lineup: sh[n] - sa[n] + c.od_home * home,
      mk: sh[n + 1] - sa[n + 1] + c.od_home * home,
      hot: h.hot - a.hot,
      ats: h.ats - a.ats,
      mr: h.mr - a.mr,
      mres: h.mres - a.mres,
      outmin_h: mh[0],
      outmin_a: ma[0],
      outval: mh[1] - ma[1],
      outstar: mh[2] - ma[2],
      rest_h: since(h),
      rest_a: since(a),
      busy_h: busy(h),
      busy_a: busy(a),
      high: c.high.includes(h.id) && home ? 1 : 0,
      is_po: o.playoff ? 1 : 0,
    };
    D.profile.forEach((k, j) => {
      f['bx_' + k] = sh[j] - sa[j];
    });
    f.od = (f.pace * (f.eff_h - f.eff_a)) / 100;
    f.rest = f.rest_h - f.rest_a;
    f.busy = f.busy_h - f.busy_a;
    f.b2b_h = f.rest_h === 1 ? 1 : 0;
    f.b2b_a = f.rest_a === 1 ? 1 : 0;
    f.po = f.is_po * home;
    for (const [k, src] of [
      ['po_line', 'lineup'],
      ['po_mk', 'mk'],
      ['po_elo', 'elo'],
      ['po_od', 'od'],
      ['po_mr', 'mr'],
      ['po_mres', 'mres'],
    ])
      f[k] = f.is_po * f[src];
    return { f, m };
  }

  function margin(h, a, dh, da, o) {
    const { f, m } = tonight(h, a, dh, da, o),
      M = D.model;
    let lin = M.w[M.linear.length];
    M.linear.forEach((k, i) => {
      lin += f[k] * M.w[i];
    });
    return {
      pred:
        (lin +
          grow(
            M.trees,
            M.tree_cols.map(k => f[k]),
          )) /
        2,
      f,
      m,
    };
  }

  /** Who is sure to dress, who may (with his chance), and which rotation players are ruled out. status: {name: 'out' | 'doubtful' | 'questionable' | 'probable'}. */
  function squad(t, status, day) {
    const roster = rosterOf(t.id, day),
      key = {},
      sure = new Set(roster),
      unsure = new Map(),
      out = [],
      notes = [];
    for (const i of Object.keys(D.players)) if (D.players[i][TEAM] === t.id) key[plain(D.players[i][NAME])] = +i;
    for (const [name, st] of Object.entries(status || {})) {
      const i = key[plain(name)];
      if (i === undefined) {
        if (st !== 'out') notes.push(`${name} (${st}) isn't in the data for this team, so he isn't counted`);
        continue;
      }
      sure.delete(i);
      if (st === 'out') {
        if (roster.includes(i)) out.push(i);
      } else {
        unsure.set(i, D.consts.chance[st]);
        if (!roster.includes(i))
          notes.push(`${name} (${st}) hasn't played in 40 days; counted at his old minutes if he plays`);
      }
    }
    return { sure, unsure, out, notes };
  }

  /** Prices one game. g: {away, home, market (home chance, 0 to 1, or null), playoff}; status: {CODE: {name: status}}; played: {CODE: [dates]}; day: 'YYYY-MM-DD'. */
  function price(g, status, played, dayText) {
    const h = team(g.home),
      a = team(g.away),
      day = dayOf(dayText || D.day),
      M = D.model;
    const o = {
      day,
      playoff: !!g.playoff,
      neutral: false,
      played: { [h.id]: (played || {})[g.home] || [], [a.id]: (played || {})[g.away] || [] },
    };
    const H = squad(h, (status || {})[g.home], day),
      A = squad(a, (status || {})[g.away], day);
    const unsure = new Map([
      ...[...H.unsure].map(([i, c]) => [i, [c, 0]]),
      ...[...A.unsure].map(([i, c]) => [i, [c, 1]]),
    ]);
    const usual = i => or(known(i)[MU], 0),
      both = [...unsure.keys()].sort((x, y) => usual(y) - usual(x)).slice(0, D.consts.max_unsure),
      fixedIn = [...unsure.keys()].filter(i => !both.includes(i) && unsure.get(i)[0] >= 0.5);
    const line = g.market === null || g.market === undefined ? null : marginFor(g.market, M.link_mkt),
      tot = { pred: 0, p: 0, both: 0, p_both: 0 },
      split = new Map(both.map(i => [i, [0, 0, 0, 0]]));
    let base = null;
    for (let mask = 0; mask < 1 << both.length; mask++) {
      const on = both.map((_, k) => !((mask >> (both.length - 1 - k)) & 1)); // all in first, like itertools.product((1, 0), ...)
      const w = both.reduce((s, i, k) => s * (on[k] ? unsure.get(i)[0] : 1 - unsure.get(i)[0]), 1),
        playing = both.filter((_, k) => on[k]).concat(fixedIn);
      const dh = new Set([...H.sure, ...playing.filter(i => unsure.get(i)[1] === 0)]),
        da = new Set([...A.sure, ...playing.filter(i => unsure.get(i)[1] === 1)]);
      const r = margin(h, a, dh, da, o),
        p = chance(r.pred, M.link);
      tot.pred += w * r.pred;
      tot.p += w * p;
      if (line !== null) {
        const b = M.mix[0] * line + M.mix[1] * (r.pred - line);
        tot.both += w * b;
        tot.p_both += w * chance(b, M.link_both);
      }
      both.forEach((i, k) => {
        const s = split.get(i);
        s[on[k] ? 0 : 2] += w * p;
        s[on[k] ? 1 : 3] += w;
      });
      if (!base || w > base.w) base = { w, pred: r.pred, f: r.f, m: r.m, dh, da };
    }
    const cost_h = H.out.length ? margin(h, a, new Set([...base.dh, ...H.out]), base.da, o).pred - base.pred : 0,
      cost_a = A.out.length ? base.pred - margin(h, a, base.dh, new Set([...base.da, ...A.out]), o).pred : 0;
    const top = ids =>
      [...ids]
        .map(i => [known(i)[NAME], base.m.get(i)])
        .sort((x, y) => y[1] - x[1])
        .slice(0, 9);
    return {
      away: g.away,
      home: g.home,
      home_name: h.name,
      away_name: a.name,
      mine: tot.pred,
      p_mine: tot.p,
      line,
      both: line === null ? null : tot.both,
      p_both: line === null ? null : tot.p_both,
      market: or(g.market, null),
      out_h: H.out.map(i => known(i)[NAME]),
      out_a: A.out.map(i => known(i)[NAME]),
      cost_h,
      cost_a,
      notes: H.notes.map(n => `${g.home}: ${n}`).concat(A.notes.map(n => `${g.away}: ${n}`)),
      unsure: both.map(i => ({
        name: known(i)[NAME],
        team: unsure.get(i)[1] === 0 ? g.home : g.away,
        chance: unsure.get(i)[0],
        p_with: split.get(i)[0] / split.get(i)[1],
        p_without: split.get(i)[2] / split.get(i)[3],
      })),
      minutes_h: top(base.dh),
      minutes_a: top(base.da),
      total: (base.f.pace * (base.f.eff_h + base.f.eff_a)) / 100,
    };
  }

  /** The players worth a status button for a team: its rotation by usual minutes, plus anyone the slate names. */
  function names(code, status, dayText) {
    const t = team(code),
      day = dayOf(dayText || D.day),
      listed = Object.keys((status || {})[code] || {});
    const ids = rosterOf(t.id, day)
      .sort((x, y) => or(known(y)[MU], 0) - or(known(x)[MU], 0))
      .slice(0, 10)
      .map(i => known(i)[NAME]);
    return [...new Set(ids.concat(listed))];
  }

  return {
    price,
    names,
    american,
    plain,
    chance,
    marginFor,
    cdf,
    inverse,
    start(data) {
      D = data;
    },
    get data() {
      return D;
    },
    get ready() {
      return !!D;
    },
    has: code => !!(D && team(code)),
    same: (a, b) => a === b || D.alias[a] === b || D.alias[b] === a, // the league's code and ESPN's: NYK, NY
    of: (o, code) => o[code] || o[Object.keys(D.alias).find(k => D.alias[k] === code)], // o is keyed by the league's codes
    async load() {
      if (!D) {
        const r = await fetch('nba.json', { cache: 'no-cache' });
        if (!r.ok) throw new Error('nba.json');
        D = await r.json();
      }
      return D;
    },
  };
})();
if (typeof module !== 'undefined') module.exports = NBA;
