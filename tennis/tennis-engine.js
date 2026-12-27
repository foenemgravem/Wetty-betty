// The simulator's engine in JavaScript, for the "pick two players" page.  No price is used anywhere.
//
// A port of three Python modules: tennis/simulator/today.py (skills -> chance of winning a point on serve ->
// chance of winning the match -> today's context), match_engine.py (the exact numbers) and play_points.py
// (the match played point by point).
//
// One file in four places: the simulator page (tennis project, page/engine.js, which tennis.page.build_page drops into
// page/template.html), the phone page, the portfolio and the bet tracker (tennis-engine.js). tests/parity_test.js in the
// tennis project checks it against the Python simulator: every listed match must agree.
(function (root) {
  'use strict';
  const LO = 0.03,
    HI = 0.97;
  const SETS = [
    [6, 0],
    [6, 1],
    [6, 2],
    [6, 3],
    [6, 4],
    [7, 5],
    [7, 6],
    [0, 6],
    [1, 6],
    [2, 6],
    [3, 6],
    [4, 6],
    [5, 7],
    [6, 7],
  ];
  const WA = SETS.map(s => s[0] > s[1]),
    PARI = SETS.map(s => (s[0] + s[1]) % 2);
  const IDX = {};
  SETS.forEach((s, i) => {
    IDX[s[0] * 8 + s[1]] = i;
  });
  const SG3 = [0, 1, 1, 2]; // court group for "changing surface": clay / hard + indoor / grass
  const clip = p => Math.min(HI, Math.max(LO, p));
  const sig = x => 1 / (1 + Math.exp(-x));
  const logit = p => {
    p = Math.min(1 - 1e-6, Math.max(1e-6, p));
    return Math.log(p / (1 - p));
  };

  function game(p) {
    const q = 1 - p;
    return (
      Math.pow(p, 4) * (1 + 4 * q + 10 * q * q) + 20 * Math.pow(p, 3) * Math.pow(q, 3) * ((p * p) / (1 - 2 * p * q))
    );
  }

  // P(A wins a 7-point tie-break).  a = P(A wins a point on A's serve), b = P(A wins a point on B's serve); first: 0 = A serves first.
  function tiebreak(a, b, first) {
    const P = new Float64Array(64);
    P[0] = 1;
    let win = 0;
    for (let n = 0; n < 12; n++) {
      const srvA = (((n + 1) >> 1) % 2 === 0) === (first === 0),
        pt = srvA ? a : b;
      for (let i = Math.max(0, n - 6); i <= Math.min(6, n); i++) {
        const j = n - i,
          pr = P[i * 8 + j];
        if (!pr) continue;
        if (i + 1 === 7) win += pr * pt;
        else P[(i + 1) * 8 + j] += pr * pt;
        if (j + 1 < 7) P[i * 8 + j + 1] += pr * (1 - pt);
      }
    }
    return win + P[6 * 8 + 6] * ((a * b) / (a * b + (1 - a) * (1 - b)));
  }

  // Chances of the 14 possible set scores; f = who serves first in the set (0 = A).
  function setDist(pA, pB, f) {
    const hA = game(pA),
      hB = game(pB),
      out = new Float64Array(14),
      P = new Float64Array(64);
    P[0] = 1;
    for (let n = 0; n < 12; n++) {
      const w = (n % 2 === 0) === (f === 0) ? hA : 1 - hB;
      for (let i = 0; i <= n; i++) {
        const j = n - i;
        if (i > 6 || j > 6) continue;
        const pr = P[i * 8 + j];
        if (!pr) continue;
        P[i * 8 + j] = 0;
        const a1 = pr * w,
          b1 = pr * (1 - w);
        if ((i + 1 >= 6 || j >= 6) && Math.abs(i + 1 - j) >= 2) out[IDX[(i + 1) * 8 + j]] += a1;
        else P[(i + 1) * 8 + j] += a1;
        if ((i >= 6 || j + 1 >= 6) && Math.abs(i - j - 1) >= 2) out[IDX[i * 8 + j + 1]] += b1;
        else P[i * 8 + j + 1] += b1;
      }
    }
    const tb = tiebreak(pA, 1 - pB, f),
      p66 = P[6 * 8 + 6];
    out[IDX[7 * 8 + 6]] += p66 * tb;
    out[IDX[6 * 8 + 7]] += p66 * (1 - tb);
    return out;
  }

  // Form on the day: k levels, starting weights, and the move between sets (T1 after A won the set, T0 after A lost it).
  const _formCache = new Map();
  function form(sigma, rho, mu, k) {
    const key = sigma + '|' + rho + '|' + mu + '|' + k;
    if (_formCache.has(key)) return _formCache.get(key);
    let F;
    if (sigma <= 0) F = { e: [0], pi: [1], T0: [[1]], T1: [[1]], k: 1 };
    else {
      const e = [],
        pi = [];
      let tot = 0;
      for (let i = 0; i < k; i++) {
        const v = -3 * sigma + (6 * sigma * i) / (k - 1);
        e.push(v);
        const w = Math.exp(-0.5 * (v / sigma) * (v / sigma));
        pi.push(w);
        tot += w;
      }
      for (let i = 0; i < k; i++) pi[i] /= tot;
      const sd = Math.max(sigma * Math.sqrt(Math.max(1 - rho * rho, 0)), sigma * 0.12);
      const tr = shift =>
        e.map(ei => {
          const row = e.map(ej => Math.exp(-0.5 * Math.pow((ej - rho * ei - shift) / sd, 2)));
          const s = row.reduce((x, y) => x + y, 0);
          return row.map(v => v / s);
        });
      const eye = e.map((_, i) => e.map((__, j) => (i === j ? 1 : 0)));
      F = rho >= 0.999 && mu === 0 ? { e, pi, T0: eye, T1: eye, k } : { e, pi, T0: tr(-mu), T1: tr(mu), k };
    }
    F.c0 = F.T0.map(cum);
    F.c1 = F.T1.map(cum);
    F.cpi = cum(F.pi);
    _formCache.set(key, F);
    return F;
  }
  function cum(a) {
    let s = 0;
    return a.map(v => (s += v));
  }

  function tables(pA, pB, F) {
    const Sb = [];
    for (let l = 0; l < F.k; l++) {
      const a = clip(pA + F.e[l]),
        b = clip(pB - F.e[l]);
      Sb.push([setDist(a, b, 0), setDist(a, b, 1)]);
    }
    return Sb;
  }
  function matVec(T, v) {
    const k = v.length,
      o = new Float64Array(k);
    for (let i = 0; i < k; i++) {
      let s = 0;
      const r = T[i];
      for (let j = 0; j < k; j++) s += r[j] * v[j];
      o[i] = s;
    }
    return o;
  }

  // Exact chance that A wins a first-to-`need`-sets match.
  function winAny(pA, pB, F, need) {
    const Sb = tables(pA, pB, F),
      k = F.k,
      memo = new Map();
    const ones = new Float64Array(k).fill(1),
      zeros = new Float64Array(k);
    function val(sa, sb) {
      if (sa === need) return [ones, ones];
      if (sb === need) return [zeros, zeros];
      const key = sa * 8 + sb;
      if (memo.has(key)) return memo.get(key);
      const w = val(sa + 1, sb),
        l = val(sa, sb + 1),
        tw = [matVec(F.T1, w[0]), matVec(F.T1, w[1])],
        tl = [matVec(F.T0, l[0]), matVec(F.T0, l[1])],
        res = [];
      for (let f = 0; f < 2; f++) {
        const t = new Float64Array(k);
        for (let o = 0; o < 14; o++) {
          const nf = f ^ PARI[o],
            v = WA[o] ? tw[nf] : tl[nf];
          for (let i = 0; i < k; i++) t[i] += Sb[i][f][o] * v[i];
        }
        res.push(t);
      }
      memo.set(key, res);
      return res;
    }
    const v = val(0, 0);
    let tot = 0;
    for (let i = 0; i < k; i++) tot += F.pi[i] * 0.5 * (v[0][i] + v[1][i]);
    return tot;
  }
  // The two serve-point chances that give win chance P at serve level s.
  function solve(P, s, F, need) {
    let lo = -0.7,
      hi = 0.7;
    for (let it = 0; it < 34; it++) {
      const mid = (lo + hi) / 2;
      if (winAny(s + mid / 2, s - mid / 2, F, need) > P) hi = mid;
      else lo = mid;
    }
    const d = (lo + hi) / 2;
    return [s + d / 2, s - d / 2];
  }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function draw(c, x) {
    for (let i = 0; i < c.length; i++) if (x <= c[i]) return i;
    return c.length - 1;
  }

  // n matches, every point rolled.  pA / pB = chance A / B wins a point on his own serve against this opponent (at average form).
  // keep = how many full matches to return game by game (for the "watch one" view).
  function playPoints(pA, pB, F, bo, n, seed, keep) {
    const need = (bo + 1) >> 1,
      u = mulberry32(seed >>> 0),
      k = F.k;
    const aL = F.e.map(e => clip(pA + e)),
      bL = F.e.map(e => clip(pB - e));
    let winA = 0,
      games = 0,
      points = 0,
      ptsA = 0,
      tbs = 0,
      set1A = 0,
      brkA = 0,
      brkB = 0,
      deciders = 0,
      strA = 0,
      strB = 0;
    const scores = new Map(),
      gamesHist = new Int32Array(80),
      wonA = new Int32Array(80),
      wonB = new Int32Array(80),
      margin = new Int32Array(80), // A's games minus B's, plus 40
      setScore = new Int32Array(16),
      full = [];
    for (let m = 0; m < n; m++) {
      let lev = k > 1 ? draw(F.cpi, u()) : 0,
        srv = u() < 0.5 ? 0 : 1,
        sA = 0,
        sB = 0,
        anytb = false,
        g = 0,
        ga = 0,
        key = '';
      const log = m < keep ? [] : null;
      let first = true;
      while (sA < need && sB < need) {
        const a = aL[lev],
          qb = 1 - bL[lev];
        let gA = 0,
          gB = 0;
        const seq = log ? [] : null;
        for (;;) {
          if (gA === 6 && gB === 6) {
            let x = 0,
              y = 0,
              s = srv,
              c = 0;
            for (;;) {
              if (u() < (s === 0 ? a : qb)) x++;
              else y++;
              c++;
              if (c & 1) s = 1 - s;
              if ((x >= 7 || y >= 7) && Math.abs(x - y) >= 2) break;
            }
            points += c;
            ptsA += x;
            anytb = true;
            if (x > y) gA++;
            else gB++;
            if (seq) seq.push([2, srv, x, y]);
            srv = 1 - srv;
            break;
          }
          const p = srv === 0 ? a : qb;
          let x = 0,
            y = 0;
          for (;;) {
            if (u() < p) x++;
            else y++;
            if ((x >= 4 || y >= 4) && Math.abs(x - y) >= 2) break;
          }
          points += x + y;
          ptsA += x;
          if (x > y) {
            gA++;
            if (srv === 1) brkA++;
          } else {
            gB++;
            if (srv === 0) brkB++;
          }
          if (seq) seq.push([x > y ? (srv === 1 ? 1 : 0) : srv === 0 ? 1 : 0, srv, x, y]); // [break?, server, points A, points B]
          srv = 1 - srv;
          if ((gA >= 6 || gB >= 6) && Math.abs(gA - gB) >= 2) break;
        }
        const wa = gA > gB;
        if (wa) sA++;
        else sB++;
        if (first) {
          if (wa) set1A++;
          first = false;
        }
        g += gA + gB;
        ga += gA;
        key += (key ? ' ' : '') + gA + '-' + gB;
        if (log) log.push({ a: gA, b: gB, games: seq });
        if (k > 1) lev = draw(wa ? F.c1[lev] : F.c0[lev], u());
      }
      if (sA === need) {
        winA++;
        if (sB === 0) strA++;
      } else if (sA === 0) strB++;
      if (sA + sB === 2 * need - 1) deciders++;
      setScore[sA * 4 + sB]++;
      if (anytb) tbs++;
      games += g;
      gamesHist[Math.min(g, 79)]++;
      wonA[ga]++;
      wonB[g - ga]++;
      margin[2 * ga - g + 40]++;
      scores.set(key, (scores.get(key) || 0) + 1);
      if (log) full.push({ sets: log, winA: sA === need });
    }
    const top = [...scores.entries()].sort((x, y) => y[1] - x[1]).slice(0, 6);
    return {
      n,
      winA,
      strA,
      strB,
      deciders,
      tbs,
      set1A,
      games: games / n,
      points: points / n,
      ptsShareA: ptsA / points,
      brkA: brkA / n,
      brkB: brkB / n,
      top,
      gamesHist,
      wonA,
      wonB,
      margin,
      setScore,
      full,
    };
  }

  // ---------------------------------------------------------------- the model around the engine
  // players: record = [id, name, sex, country, rank, dobDay, n, offDays, lastGroup, x[8], vs[4], vr[4], cv[4], recent[[daysAgo, group]], form5, luck20, finluck, ace, dfr, level, short, daysSinceUpdate]
  // Rest on the match day.  tw.rest = "suppose he has not played for this many days" (it can only lengthen the break): later matches are forgotten and we are less sure about him.
  // tw.extra = "suppose he played this many more matches this week on this court type".
  function restOf(p, dk, tw) {
    let off = p[7] >= 0 ? p[7] + dk : -1,
      extra = 0,
      recent = p[13];
    if (tw && tw.rest && tw.rest > off) {
      extra = off >= 0 ? tw.rest - off : 0;
      off = tw.rest;
      recent = recent.filter(r => r[0] + dk >= tw.rest);
    }
    if (tw && tw.extra > 0 && (off < 0 || off > 1)) off = 1;
    return { off, drift: Math.max(0, dk) + extra, recent };
  }
  function feats(p, c, o, M) {
    const g = SG3[c],
      dk = o.dk || 0,
      t = o.tw || {},
      R = restOf(p, dk, t);
    const age = p[5] === null ? null : (M.D0 + dk - p[5]) / 365.25;
    const off = R.off >= 0 ? Math.min(R.off, 400) : 60;
    let m7 = 0,
      m21 = 0,
      s30 = 0;
    for (const r of R.recent) {
      const d = r[0] + dk;
      if (d <= 7) m7++;
      if (d <= 21) m21++;
      if (d <= 30 && r[1] === g) s30++;
    }
    const ex = t.extra || 0;
    m7 += ex;
    m21 += ex;
    s30 += ex;
    const unc = p[10][c] + M.q[0] * R.drift + (p[11][c] + M.q[1] * R.drift) + 2 * p[12][c];
    return {
      young: age === null ? 0 : Math.max(0, 24 - age),
      old: age === null ? 0 : Math.max(0, age - 30),
      form5: p[14],
      tprog: o.tp || 0,
      unc,
      off: Math.log1p(off),
      lay: off > 60 ? 1 : 0,
      m7,
      m21,
      sw: ex === 0 && p[8] >= 0 && p[8] !== g ? 1 : 0,
      s30,
      luck20: p[15],
      finluck: p[16],
      ace: p[17],
      dfr: p[18],
      home: o.home ? 1 : 0,
      h2h: 0,
      age,
      offDays: R.off,
    };
  }
  const LAB = {
    young: 'younger and still improving',
    old: 'age 30+',
    home: 'home country',
    h2h: 'head-to-head',
    form5: 'last five results v expectation',
    tprog: 'matches already won here',
    unc: 'how well we know him',
    off: 'days since last match',
    lay: 'back from 60+ days off',
    m7: 'matches in the last 7 days',
    m21: 'matches in the last 21 days',
    sw: 'changing court type',
    s30: 'matches on this court type, last 30 days',
    luck20: 'score luck lately',
    finluck: 'first-serve luck lately',
    ace: 'ace rate',
    dfr: 'double faults lately',
  };

  function groupOf(sex, lvl) {
    return {
      eng: sex === 0 ? ['M-T', 'M-CH', 'M-ITF'][lvl] : ['W-T', 'W-125', 'W-ITF'][lvl],
      ctx: lvl === 2 ? (sex === 0 ? 'M-ITF' : 'W-ITF') : sex === 0 ? 'M-main' : 'W-main',
    };
  }

  // Everything before the dice: point chances, skills-only win chance, context, final win chance, engine inputs.
  // o = { c (0 clay, 1 hard, 2 indoor, 3 grass), lvl (0 tour, 1 Challenger / 125, 2 ITF), bo, em (court-speed shift, logit), vE, dk, h2h, A:{tp, home, tw:{serve, ret, layoff, extra}}, B:{...} }
  function prepare(A, B, o, M) {
    const sx = A[2],
      c = o.c,
      bo = o.bo || 3,
      need = (bo + 1) >> 1,
      dk = o.dk || 0;
    const twA = (o.A && o.A.tw) || {},
      twB = (o.B && o.B.tw) || {},
      K = 0.235,
      dA = restOf(A, dk, twA).drift,
      dB = restOf(B, dk, twB).drift;
    const sA = A[9][c] + (twA.serve || 0) / 100 / K,
      rA = A[9][4 + c] + (twA.ret || 0) / 100 / K,
      sB = B[9][c] + (twB.serve || 0) / 100 / K,
      rB = B[9][4 + c] + (twB.ret || 0) / 100 / K;
    const m = M.mu[sx][c] + (o.em || 0),
      vE = o.vE === undefined ? M.ve : o.vE;
    const eA = m + sA - rB,
      eB = m + sB - rA,
      pA = sig(eA),
      pB = sig(eB);
    const vsA = A[10][c] + M.q[0] * dA,
      vrA = A[11][c] + M.q[1] * dA,
      vsB = B[10][c] + M.q[0] * dB,
      vrB = B[11][c] + M.q[1] * dB;
    const VA = vsA + vrB + vE,
      VB = vsB + vrA + vE,
      V01 = -A[12][c] - B[12][c] + vE,
      qa = pA * (1 - pA),
      qb = pB * (1 - pB);
    const tau = M.wp.tmult * Math.sqrt(Math.max(qa * qa * VA + qb * qb * VB - 2 * qa * qb * V01, 0));
    const Fw = form(M.wp.sigma, M.wp.rho, M.wp.mu, 21),
      s0 = Math.min(0.76, Math.max(0.46, (pA + pB) / 2)),
      d0 = pA - pB;
    let pSk = 0;
    for (let i = 0; i < 9; i++) {
      const d = Math.min(0.6, Math.max(-0.6, d0 + Math.SQRT2 * tau * M.gh[0][i]));
      pSk += M.gh[1][i] * winAny(s0 + d / 2, s0 - d / 2, Fw, need);
    }
    pSk /= Math.sqrt(Math.PI);
    const G = groupOf(sx, o.lvl),
      cf = M.coef[G.ctx],
      cols = M.cols[G.ctx];
    const fa = feats(A, c, Object.assign({ dk }, o.A || {}), M),
      fb = feats(B, c, Object.assign({ dk }, o.B || {}), M),
      hh = Math.max(-3, Math.min(3, o.h2h || 0));
    fa.h2h = hh / 2;
    fb.h2h = -hh / 2;
    const lg = logit(pSk);
    let z = cf.sim * lg;
    const why = [];
    for (const k of cols) {
      if (k === 'sim5') {
        if (bo === 5) z += cf[k] * lg;
        continue;
      }
      const v = cf[k] * (fa[k] - fb[k]);
      z += v;
      if (Math.abs(v) >= 0.02) why.push({ k, label: LAB[k] || k, v, forA: v > 0, pts: Math.abs((100 * v) / 4) });
    }
    why.sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
    const p = sig(z),
      ep = M.sp[G.eng],
      s = Math.min(0.74, Math.max(0.48, (pA + pB) / 2 + ep.shift)),
      F = form(ep.sigma, ep.rho, ep.mu, 25),
      ab = solve(p, s, F, need);
    // player cards: points won on serve / on return against the average tour-level player on this court
    const ref = M.ref[sx],
      card = (sv, rt) => ({
        serve: 100 * sig(M.mu[sx][c] + sv - ref[1][c]),
        ret: 100 * (1 - sig(M.mu[sx][c] + ref[0][c] - rt)),
      });
    return {
      pA_raw: pA,
      pB_raw: pB,
      tau,
      pSk,
      p,
      a: ab[0],
      b: ab[1],
      s,
      F,
      bo,
      need,
      grp: G.eng,
      why,
      fa,
      fb,
      cardA: card(sA, rA),
      cardB: card(sB, rB),
    };
  }
  function simulate(A, B, o, M, n, seed, keep) {
    const pre = prepare(A, B, o, M);
    pre.sim = playPoints(pre.a, pre.b, pre.F, pre.bo, n, seed, keep || 0);
    return pre;
  }

  const api = {
    game,
    tiebreak,
    setDist,
    form,
    winAny,
    solve,
    playPoints,
    prepare,
    simulate,
    feats,
    restOf,
    groupOf,
    LAB,
    SG3,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TennisSim = api;
})(typeof window !== 'undefined' ? window : globalThis);
