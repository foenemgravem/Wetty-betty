// The arithmetic of the bet tracker: no page, no storage, so it can be tested on its own.
// A bet: {placed ms, app, stake, odds (American, whole slip), status, paid (money back when it differs), bonus, live, boost, note, close, legs: [{pick, event, sport, kind, odds, result}]}
'use strict';
const Calc = (() => {
  const dec = o => (o > 0 ? 1 + o / 100 : 1 + 100 / -o),
    american = d => (d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1))),
    cents = x => Math.round(x * 100) / 100;
  const SETTLED = ['won', 'lost', 'push', 'cash'],
    settled = b => SETTLED.includes(b.status);
  /** What the slip pays per dollar. A pushed leg drops out when every leg's own price is known. */
  function price(b) {
    const l = b.legs || [];
    if (l.length > 1 && l.some(x => x.result === 'push') && l.every(x => x.odds))
      return l.reduce((p, x) => (x.result === 'push' ? p : p * dec(x.odds)), 1);
    return dec(b.odds);
  }
  /** Money that comes back when it's settled. A bonus stake itself never comes back. */
  function back(b) {
    if (!settled(b)) return 0;
    if (b.paid !== null && b.paid !== undefined) return b.paid;
    if (b.status === 'won') return b.stake * (price(b) - (b.bonus ? 1 : 0));
    return b.status === 'push' && !b.bonus ? b.stake : 0;
  }
  const profit = b => (settled(b) ? cents(back(b) - (b.bonus ? 0 : b.stake)) : 0),
    pays = b => cents(b.stake * (price(b) - (b.bonus ? 1 : 0)));
  /** One miss sinks the slip; it's won when nothing is open and something hit. */
  function fromLegs(legs) {
    const r = legs.map(l => l.result || 'open');
    return r.includes('lost') ? 'lost' : r.includes('open') ? 'open' : r.every(x => x === 'push') ? 'push' : 'won';
  }
  function parlayOdds(legs) {
    return legs.length && legs.every(l => l.odds) ? american(legs.reduce((p, l) => p * dec(l.odds), 1)) : null;
  }
  function sum(list) {
    const s = { n: 0, won: 0, lost: 0, push: 0, staked: 0, profit: 0, need: 0, wins: 0, back: 0 };
    for (const b of list) {
      if (!settled(b)) continue;
      s.n++;
      const p = profit(b);
      s.profit += p;
      if (!b.bonus) s.staked += b.stake;
      if (b.status === 'won') s.won++;
      else if (b.status === 'lost') s.lost++;
      else s.push++;
      if (b.status === 'won' || b.status === 'lost') s.need += 1 / dec(b.odds);
    }
    s.profit = cents(s.profit);
    s.staked = cents(s.staked);
    s.roi = s.staked ? s.profit / s.staked : 0;
    return s;
  }
  function group(list, key) {
    const m = new Map();
    for (const b of list) {
      if (!settled(b)) continue;
      const k = key(b);
      if (k === null || k === undefined) continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(b);
    }
    return [...m].map(([k, v]) => ({ key: k, list: v, ...sum(v) }));
  }
  const size = b => {
    const n = (b.legs || []).length;
    return n < 2 ? 'Single' : n > 4 ? '5 legs or more' : n + ' legs';
  };
  const sportOf = b => {
    const s = new Set((b.legs || []).map(l => l.sport || 'Other'));
    return s.size === 1 ? [...s][0] : s.size ? 'Mixed' : 'Other';
  };
  const KIND = { win: 'Winner', spread: 'Spread', total: 'Over or under', prop: 'Player prop', other: 'Other' },
    kindOf = b =>
      (b.legs || []).length === 1 ? KIND[b.legs[0].kind] || 'Other' : (b.legs || []).length ? 'Parlay' : 'Other';
  const RANGE = [
      [-1e9, -200, '−200 or shorter'],
      [-199, -121, '−199 to −121'],
      [-120, 119, '−120 to +119'],
      [120, 250, '+120 to +250'],
      [251, 600, '+251 to +600'],
      [601, 1e9, 'Longer than +600'],
    ],
    oddsOf = b => RANGE.find(r => b.odds >= r[0] && b.odds <= r[1])[2];
  /** Parlays: how the legs did, how often one leg sank it, and what the same money on the legs one by one would have made. */
  function parlays(list) {
    const p = list.filter(b => (b.legs || []).length > 1 && (b.status === 'won' || b.status === 'lost')),
      r = { n: p.length, won: 0, legs: 0, hit: 0, byOne: 0, lost: 0, same: 0, sameN: 0, real: 0, sank: new Map() };
    for (const b of p) {
      const l = b.legs,
        miss = l.filter(x => x.result === 'lost');
      if (b.status === 'won') r.won++;
      else r.lost++;
      for (const x of l)
        if (x.result === 'won' || x.result === 'lost') {
          r.legs++;
          if (x.result === 'won') r.hit++;
        }
      if (
        b.status === 'lost' &&
        miss.length === 1 &&
        l.every(x => x === miss[0] || x.result === 'won' || x.result === 'push')
      ) {
        r.byOne++;
        const k = miss[0].sport || 'Other';
        r.sank.set(k, (r.sank.get(k) || 0) + 1);
      }
      if (!b.bonus && l.every(x => x.odds && ['won', 'lost', 'push'].includes(x.result))) {
        r.sameN++;
        r.real += profit(b);
        r.same += l.reduce(
          (s, x) => s + (b.stake / l.length) * (x.result === 'won' ? dec(x.odds) - 1 : x.result === 'lost' ? -1 : 0),
          0,
        );
      }
    }
    r.same = cents(r.same);
    r.real = cents(r.real);
    return r;
  }
  function runs(list) {
    let best = 0,
      worst = 0,
      cur = 0;
    for (const b of list) {
      if (b.status === 'won') cur = cur > 0 ? cur + 1 : 1;
      else if (b.status === 'lost') cur = cur < 0 ? cur - 1 : -1;
      else continue;
      best = Math.max(best, cur);
      worst = Math.min(worst, cur);
    }
    return { cur, best, worst: -worst };
  }
  const pad = n => String(n).padStart(2, '0'),
    day = ms => {
      const d = new Date(ms);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    };
  /** Monday of the week a moment falls in, at midnight. */
  const monday = ms => {
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.getTime();
  };
  const beat = list => {
    const c = list.filter(b => b.close && b.odds);
    return {
      n: c.length,
      better: c.filter(b => dec(b.odds) > dec(b.close)).length,
      by: c.length ? c.reduce((s, b) => s + dec(b.odds) / dec(b.close) - 1, 0) / c.length : 0,
    };
  };
  return {
    dec,
    american,
    cents,
    settled,
    price,
    back,
    profit,
    pays,
    fromLegs,
    parlayOdds,
    sum,
    group,
    size,
    sportOf,
    kindOf,
    oddsOf,
    KIND,
    RANGE,
    parlays,
    runs,
    day,
    monday,
    beat,
  };
})();
if (typeof module !== 'undefined') module.exports = Calc;
