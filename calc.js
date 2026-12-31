// The arithmetic of the bet tracker: no screen and no storage, so it can be tested on its own (tests/calc.test.js).
//
// A bet: { id, placed (ms), app, stake, odds (American, for the whole slip), status ('open', 'won', 'lost', 'push' or
// 'cash'), paid (the money that came back when it isn't what the odds say, else null), bonus (a bonus bet: its stake
// never comes back), legs: [{ pick, sport, odds, result }] }
'use strict';
const Calc = (() => {
  const SETTLED = ['won', 'lost', 'push', 'cash'];

  /** American odds as what one dollar turns into, stake included: -110 -> 1.909, +150 -> 2.5. */
  const decimal = odds => (odds > 0 ? 1 + odds / 100 : 1 + 100 / -odds);
  /** The other way round, to the nearest whole number: 2.5 -> 150, 1.5 -> -200. */
  const american = d => (d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));
  /** To the cent. The small push keeps 1.005 from landing on 1.00 through the way computers hold decimals. */
  const cents = x => Math.round((x + Number.EPSILON) * 100) / 100;
  const settled = bet => SETTLED.includes(bet.status);

  /** What the slip pays per dollar. A pushed leg drops out of a parlay when every leg's own price is known. */
  function price(bet) {
    const legs = bet.legs || [];
    if (legs.length > 1 && legs.some(leg => leg.result === 'push') && legs.every(leg => leg.odds))
      return legs.reduce((p, leg) => (leg.result === 'push' ? p : p * decimal(leg.odds)), 1);
    return decimal(bet.odds);
  }
  /** The money that came back once it was settled. A bonus bet's stake itself never comes back. */
  function back(bet) {
    if (!settled(bet)) return 0;
    if (bet.paid !== null && bet.paid !== undefined) return bet.paid;
    if (bet.status === 'won') return bet.stake * (price(bet) - (bet.bonus ? 1 : 0));
    return bet.status === 'push' && !bet.bonus ? bet.stake : 0;
  }
  /** What the bet made or lost. An open bet has made nothing yet; a bonus bet can't lose its owner money. */
  const profit = bet => (settled(bet) ? cents(back(bet) - (bet.bonus ? 0 : bet.stake)) : 0);
  /** What a win would add on top of the stake. */
  const toWin = bet => cents(bet.stake * (price(bet) - 1));

  /** The settled bets of a list, added up. other counts refunds and cash-outs. */
  function sum(list) {
    const total = { bets: 0, won: 0, lost: 0, other: 0, staked: 0, profit: 0 };
    for (const bet of list.filter(settled)) {
      total.bets++;
      total[bet.status === 'won' || bet.status === 'lost' ? bet.status : 'other']++;
      total.profit += profit(bet);
      if (!bet.bonus) total.staked += bet.stake;
    }
    total.profit = cents(total.profit);
    total.staked = cents(total.staked);
    total.roi = total.staked ? total.profit / total.staked : 0; // profit per dollar staked
    return total;
  }
  /** The settled bets added up under each answer key gives, biggest profit first. */
  function group(list, key) {
    const groups = new Map();
    for (const bet of list.filter(settled)) groups.set(key(bet), [...(groups.get(key(bet)) || []), bet]);
    return [...groups].map(([name, bets]) => ({ name, ...sum(bets) })).sort((a, b) => b.profit - a.profit);
  }
  /** The slip's sport: its legs' sport when they agree, else Mixed. */
  function sportOf(bet) {
    const sports = new Set((bet.legs || []).map(leg => leg.sport || 'Other'));
    return sports.size === 1 ? [...sports][0] : sports.size ? 'Mixed' : 'Other';
  }

  /** Midnight on the Monday of the week a moment falls in, on this device's clock. */
  function monday(ms) {
    const day = new Date(ms);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
    return day.getTime();
  }
  /** Midnight on the first of the month a moment falls in. */
  function firstOfMonth(ms) {
    const day = new Date(ms);
    return new Date(day.getFullYear(), day.getMonth(), 1).getTime();
  }

  return { decimal, american, cents, settled, price, back, profit, toWin, sum, group, sportOf, monday, firstOfMonth };
})();
if (typeof module !== 'undefined') module.exports = Calc;
