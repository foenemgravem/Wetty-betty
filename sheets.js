// The two pages that slide up in the Research tab: one player (any stat, any line, any split) and one game (who plays,
// what that changes, what each defense allows).
'use strict';
/* global $, TRACKS, date, draw, esc, head, many, odd, sheet, shut -- app.js */
/* global Ask -- ask.js */
/* global Game -- game.js */
/* global Parlay -- parlay.js */
/* global Research -- research.js */
/* global Stats -- stats.js */
/* global Court -- tennis.js */
/* global Trends -- trends.js */
/* global Words -- words.js */
const Sheets = (() => {
  const { HOUSE, pct, signed, move, fair, n1, nth, cap, clock, when, dayOf, names, label, bet, versus, chip } = Words,
    LASTS = [
      [5, 'Last 5'],
      [10, 'Last 10'],
      [20, 'Last 20'],
      [0, 'All'],
    ],
    PLAYED = { nfl: 'Snaps', mlb: 'PA' }, // the name of "playing time", minutes elsewhere
    TITLE = { nfl: ['Quarterbacks', 'QB'], nhl: ['Goalies', 'G'] };
  let one = null, // {sport, i, k, gi, line, side, last, home, vs, start, with, without, all, price}
    match = null; // {sport, g, busy, err}
  const file = x => Stats.files[x.sport];
  /** Draws a page into the sheet and keeps the place when it was already open. */
  function show(html, first) {
    const e = $('#sheet'),
      y = first ? 0 : e.scrollTop;
    sheet(html);
    Research.settle(e);
    if (!first) e.scrollTop = y;
  }

  // ---------------------------------------------------------------- the chart
  /** His games as bars against the line; short lists get numbers and opponents. */
  function chart(f, rows, line, side) {
    const l = rows.slice(-20);
    if (!l.length) return '<p>No games like that on file.</p>';
    const W = 340,
      H = 150,
      base = 128,
      w = W / l.length,
      top = Math.max(line * 1.3, ...l.map(g => g.v), 1),
      y = v => base - (112 * v) / top,
      rival = g => (f.teams.length ? f.teams[g.opp] : g.opp.split(' ').pop()).slice(0, 4),
      bar = (g, i) => {
        const h = Math.max(2, base - y(g.v)),
          x = i * w,
          mid = (x + w / 2).toFixed(1),
          hit = side === 'under' ? g.v < line : g.v > line;
        return /* HTML */ `<rect
            x="${(x + w * 0.12).toFixed(1)}"
            y="${(base - h).toFixed(1)}"
            width="${(w * 0.76).toFixed(1)}"
            height="${h.toFixed(1)}"
            rx="2"
            class="${hit ? 'hit' : 'no'}"
          />${
            l.length > 12
              ? ''
              : /* HTML */ `<text x="${mid}" y="${(base - h - 4).toFixed(1)}">${n1(g.v)}</text
                  ><text x="${mid}" y="${H - 6}" class="ax">${esc(rival(g))}</text>`
          }`;
      },
      at = y(line).toFixed(1);
    return /* HTML */ `<svg
      class="bars"
      viewBox="0 0 ${W} ${H}"
      role="img"
      aria-label="Last ${l.length} games against ${line}"
    >
      ${l.map(bar).join('')}
      <line x1="0" x2="${W}" y1="${at}" y2="${at}" />
    </svg>`;
  }
  const dial = (cmd, line) =>
      /* HTML */ `<div class="step">
        <button type="button" data-rs="${cmd}|-1" aria-label="Lower line">−</button><output class="num">${line}</output
        ><button type="button" data-rs="${cmd}|1" aria-label="Higher line">+</button>
      </div>`,
    sides = (cmd, side) =>
      /* HTML */ `<div class="chips">
        ${chip(cmd + '|over', 'Over', side === 'over')}${chip(cmd + '|under', 'Under', side === 'under')}
      </div>`;
  function spread(rows) {
    const v = rows.map(g => g.v).sort((a, b) => a - b);
    return v.length
      ? /* HTML */ `<p class="sub">
          Average ${n1(Stats.mean(v))}, middle game ${n1(v[Math.floor(v.length / 2)])}, lowest ${n1(v[0])}, highest
          ${n1(v[v.length - 1])}.
        </p>`
      : '';
  }

  // ---------------------------------------------------------------- one player
  function open(i, k, line, side, gi, sport = Research.R.sport) {
    const f = Stats.files[sport],
      p = f.players[i];
    if (!p.g) return Court.open(p, k, line, side);
    k = p.x[k] ? k : Words.leads(f, p)[0] || Object.keys(p.x)[0];
    gi = gi === undefined || gi === '' ? Stats.nextGame(f, p.t) : +gi;
    one = { sport, i, k, gi, side: side || 'over', last: 10, home: null, vs: false, start: null, price: '' };
    Object.assign(one, { with: '', without: '', all: false, line: line ? +line : usual() });
    player(true);
  }
  const setting = () => Stats.setting(file(one), file(one).players[one.i], one.gi),
    usual = () => {
      const f = file(one),
        p = f.players[one.i],
        pr = Stats.project(f, p, one.k, setting());
      return pr ? Trends.firstLine(f, p, one.k, pr.mu) : 0.5;
    },
    read = () => Stats.read(file(one), file(one).players[one.i], one.k, one.line, setting(), one.start ?? undefined),
    chance = r => r && (one.side === 'over' ? r.p : 1 - r.p);
  /** The sentence under his name: team, position, next game, health. */
  function about(f, p, s) {
    const st = Stats.status(f, p),
      hurt = f.hurt.get(p.i) || {},
      l = [`${f.teams[p.t]}, ${p.p}`];
    if (s.opp !== undefined) l.push(`Next ${versus(f, s)}, ${when(f.games[one.gi][1])}`);
    let health = '';
    if (st !== 'in') {
      health = /* HTML */ ` <b class="down">${cap(st)}</b
        >${hurt.note ? ` (${esc(hurt.note.toLowerCase())})` : ''}${hurt.back ? `, expected back ${dayOf(hurt.back)}` : ''}.`;
      if (st === 'questionable' && f.sport === 'nba')
        health += ` Players listed like this at 5 PM have played ${pct(f.plays.questionable[1])} of the time.`;
    } else if (hurt.status === 'in') health = ` ${esc(hurt.note)}.`;
    else if (s.role === false) health = ' Not expected to start.';
    return /* HTML */ `<p class="sub">${esc(l.join('. '))}.${health}</p>`;
  }
  const PART = {
    opponent: (f, s) => `${f.teams[s.opp]} defense`,
    home: () => 'At home',
    tired: () => 'Played yesterday',
    line: () => 'Expected score of the game',
    wind: () => 'Wind',
    ceiling: () => 'Numbers this high rarely hold up in full',
    missing: (f, s, x) => (x.by > 1 && x.who.length ? `Without ${names(x.who)}` : 'Fewer teammates out than lately'),
  };
  function parts(f, r, s) {
    const rows = r.parts
      .filter(x => Math.abs(x.by - 1) >= 0.005)
      .map(
        x =>
          /* HTML */ `<tr>
            <td>${esc(PART[x.name](f, s, x))}</td>
            <td class="${x.by > 1 ? 'up' : 'down'}">${move(x.by)}</td>
          </tr>`,
      );
    return /* HTML */ `<table class="kv">
      <tbody>
        <tr>
          <td>His own numbers, recent games counting most</td>
          <td>${n1(r.base)}</td>
        </tr>
        ${rows.join('')}
        <tr class="sum">
          <td>Projection</td>
          <td>${n1(r.mu)}</td>
        </tr>
      </tbody>
    </table>`;
  }
  function against(f, p, s) {
    const w = s.opp === undefined ? null : Stats.wall(f, one.k, p.p, s.opp);
    if (!w) return '';
    return /* HTML */ `<p class="sub">
      ${esc(f.teams[s.opp])} allow ${p.p === 'G' ? 'goalies' : 'this position'} ${signed(w.by - 1).slice(1)}
      ${w.by > 1 ? 'more' : 'less'} than an average defense, ${nth(w.rank)} of ${w.of} (1st allows the least).
    </p>`;
  }
  function books(f, r) {
    const l = Object.entries((r && r.books) || {}).sort(
        (a, b) => (b[0] === HOUSE) - (a[0] === HOUSE) || a[1][0] - b[1][0],
      ),
      over = p => pct(one.side === 'over' ? p : 1 - p);
    if (!l.length) return '';
    return /* HTML */ `<h3>Prices</h3>
      <table class="kv odds">
        <thead>
          <tr>
            <th>Sportsbook</th>
            <th>Line</th>
            <th>Over</th>
            <th>Under</th>
          </tr>
        </thead>
        <tbody>
          ${l
            .map(
              ([b, x]) =>
                /* HTML */ `<tr ${b === HOUSE ? 'class="mine"' : ''}>
                  <td>${esc(b)}</td>
                  <td><button type="button" data-rs="set|${x[0]}">${x[0]}</button></td>
                  <td>${odd(x[1])}</td>
                  <td>${odd(x[2])}</td>
                </tr>`,
            )
            .join('')}
        </tbody>
      </table>
      <p class="sub">
        ${f.priced ? `Prices as of ${when(f.priced)}.` : ''}${
          r.market === null
            ? ''
            : ` At this line the sportsbooks say ${over(r.market)} and my projection alone ${over(r.mine)}. My chance is the mix that did best on past prices.`
        }
      </p>`;
  }
  function log(f, p, rows) {
    const time = PLAYED[f.sport] && p.p === 'P' ? 'Faced' : PLAYED[f.sport] || 'Min',
      hit = v => (one.side === 'under' ? v < one.line : v > one.line),
      row = g =>
        /* HTML */ `<tr>
          <td>${dayOf(g.date)}</td>
          <td>${g.home ? 'v' : 'at'} ${esc(f.teams[g.opp])}</td>
          <td>${g.us > g.them ? 'W' : g.us < g.them ? 'L' : 'D'} ${g.us}–${g.them}</td>
          <td>${f.sport === 'nfl' ? pct(g.mins) : Math.round(g.mins)}</td>
          <td class="${hit(g.v) ? 'up' : ''}"><b>${n1(g.v)}</b></td>
        </tr>`,
      l = rows.slice().reverse();
    return /* HTML */ `<h3>Game log</h3>
      <table class="kv log">
        <thead>
          <tr>
            <th>Date</th>
            <th>Against</th>
            <th>Score</th>
            <th>${time}</th>
            <th>${esc(f.kind.get(one.k).name)}</th>
          </tr>
        </thead>
        <tbody>
          ${l
            .slice(0, one.all ? undefined : 12)
            .map(row)
            .join('')}
        </tbody>
      </table>
      ${l.length > 12 && !one.all ? '<p><button type="button" class="btn l s" data-rs="alllog">Show all</button></p>' : ''}`;
  }
  function tested(m) {
    const t = m.test,
      hot = t && t.after_ten.hot;
    return t
      ? /* HTML */ `<p class="sub">
          Tested on ${t.rows.toLocaleString()} games it hadn't seen: this projection misses by ${t.miss.toFixed(1)} on
          average, the average of the last ten by
          ${t.miss_last_ten.toFixed(1)}.${hot ? ` After 8 or more of 10 over a fair line, the next game went over ${pct(hot[1])} of the time.` : ''}
        </p>`
      : '';
  }
  function player(first) {
    const f = file(one),
      p = f.players[one.i],
      s = setting(),
      r = read(),
      mine = chance(r),
      mate = id => (id === '' ? null : f.players[+id]),
      mates = f.roster[p.t].filter(q => q !== p && q.g.length > 3).sort((a, b) => b.m - a.m),
      choose = (id, name) =>
        /* HTML */ `<label
          ><span>${name}</span
          ><select data-ro="${id}">
            <option value="">Anyone</option>
            ${mates
              .map(
                q =>
                  /* HTML */ `<option value="${q.i}" ${String(one[id]) === String(q.i) ? ' selected' : ''}>
                    ${esc(q.n)}
                  </option>`,
              )
              .join('')}
          </select></label
        >`,
      rows = Stats.pick(f, Stats.games(f, p, one.k), {
        last: one.last || undefined,
        home: one.home,
        vs: one.vs ? s.opp : null,
        start: one.start,
        with: mate(one.with),
        without: mate(one.without),
      });
    show(
      /* HTML */ `${head(p.n, 'Close')}${about(f, p, s)}
        <div class="chips run" role="group" aria-label="Stat">
          ${f.markets
            .filter(m => p.x[m.k])
            .map(m => chip('mk|' + m.k, esc(m.name), m.k === one.k))
            .join('')}
        </div>
        <div class="dial">${sides('side', one.side)}${dial('line', one.line)}</div>
        ${
          r
            ? /* HTML */ `<div class="two">
                <div>
                  <small>My chance</small><b class="num">${pct(mine)}</b><small>fair price ${fair(mine)}</small>
                </div>
                <div><small>Projection</small><b class="num">${n1(r.mu)}</b><small>${esc(label(f, one.k))}</small></div>
              </div>`
            : ''
        }
        <h3>${Stats.hits(rows, one.line, one.side)} of ${rows.length} ${one.side} ${one.line}</h3>
        ${chart(f, rows, one.line, one.side)}
        <div class="chips run" role="group" aria-label="Games">
          ${LASTS.map(([n, t]) => chip('last|' + n, t, one.last === n)).join('')}
          ${s.opp === undefined ? '' : chip('vs', 'v ' + esc(f.teams[s.opp]), one.vs)}
          ${chip('home|1', 'Home', one.home === true)}${chip('home|0', 'Away', one.home === false)}
          ${chip('start|1', 'Starting', one.start === true)}${chip('start|0', 'Off the bench', one.start === false)}
        </div>
        <div class="f2">${choose('without', 'Without')}${choose('with', 'With')}</div>
        ${spread(rows)}
        ${
          r
            ? /* HTML */ `<h3>Where my number comes from</h3>
                ${parts(f, r, s)}${against(f, p, s)}`
            : ''
        }${books(f, r)}
        <label
          ><span>Your price</span
          ><input id="rprice" inputmode="text" autocomplete="off" placeholder="−110" value="${esc(one.price)}"
        /></label>
        <p id="rsay" role="status">${Words.verdict(Words.typed(one.price), mine)}</p>
        <div class="acts">
          <button type="button" class="btn" data-rs="addone">Add to parlay</button>
          ${TRACKS ? '<button type="button" class="btn l" data-rs="logone">Log it as a bet</button>' : ''}
        </div>
        ${log(f, p, rows)}${tested(f.kind.get(one.k))}`,
      first,
    );
  }
  /** The price typed on this page, else BetMGM's for the line, else the best one saved: [price, sportsbook]. */
  function priced() {
    const own = Words.typed(one.price);
    if (own) return [own, ''];
    const f = file(one),
      shop = Stats.shop(f.price.get(one.i + '|' + one.k), one.line, one.side),
      house = shop.all.find(b => b[0] === HOUSE);
    if (house) return [house[1][one.side === 'over' ? 1 : 2], HOUSE];
    return shop.best ? [shop.best.price, shop.best.book] : [null, ''];
  }
  const leg = () => Parlay.leg(one.sport, one.i, one.k, one.line, one.side, one.gi, ...priced());

  // ---------------------------------------------------------------- one game
  const NEXT = { in: 'out', probable: 'out', questionable: 'out', doubtful: 'in', out: 'in' },
    MARK = { questionable: '?', probable: 'likely', doubtful: 'unlikely', out: 'out' };
  function squad(f, team) {
    const l = f.roster[team]
      .filter(
        p =>
          p.gone < f.reach && (p.m >= f.regular || f.hurt.has(p.i)) && (f.sport !== 'nfl' || /QB|RB|WR|TE/.test(p.p)),
      )
      .sort((a, b) => b.m - a.m)
      .slice(0, 14);
    return /* HTML */ `<div class="who">
      <b>${esc(f.teams[team])}</b>${l
        .map(p => {
          const st = Stats.status(f, p),
            say = st === 'in' ? 'playing' : st;
          return /* HTML */ `<button
            type="button"
            data-rs="tap|${p.i}"
            data-s="${st === 'in' ? 'in' : Stats.isOut(f, p) ? 'out' : st}"
            aria-label="${esc(p.n)}: ${say}. Tap to change."
          >
            ${esc(p.n)}${st === 'in' ? '' : /* HTML */ `<i>${MARK[st]}</i>`}
          </button>`;
        })
        .join('')}
    </div>`;
  }
  const row = (x, text, right, cls = '') =>
    /* HTML */ `<button
      type="button"
      class="row"
      data-rs="one|${x.pl.i}|${x.k}|${x.line}|${x.side || 'over'}|${x.s.gi}"
    >
      <span><b>${esc(x.pl.n)}</b><small>${esc(text)}</small></span
      ><span class="amt num ${cls}">${right}</span>
    </button>`;
  /** "46.6 rushing yards (line 60.5)", or for a yes-or-no bet "28% to score a touchdown". */
  const tell = (f, x) => {
    if (Words.YES[x.k]) return `${pct(Stats.chance(f, x.pl, x.k, 0.5, x.r.mu))} ${bet(f, x.k, 'over', 0.5)}`;
    return `${n1(x.r.mu)} ${label(f, x.k)}${x.r.market === null ? '' : ` (line ${x.line})`}`;
  };
  function changed(f, l) {
    const big = l
      .filter(x => x.gone && x.gone.by >= 1.04 && x.gone.who.length && !/^(q1|long)_/.test(x.k))
      .sort((a, b) => Math.abs(Math.log(b.gone.by)) - Math.abs(Math.log(a.gone.by)))
      .slice(0, 8);
    if (!big.length) return '';
    const number = (x, mu) => (Words.YES[x.k] ? pct(Stats.chance(f, x.pl, x.k, 0.5, mu)) : n1(mu)),
      say = x => `${number(x, x.r.mu / x.gone.by)} → ${tell(f, x)}`;
    return /* HTML */ `<h2>What the absences change</h2>
      ${big.map(x => row(x, say(x), move(x.gone.by), 'up')).join('')}`;
  }
  /** A team's leading players with the numbers I expect of them. */
  function expected(f, l, team) {
    const by = new Map();
    for (const x of l) if (x.pl.t === team) by.set(x.pl, { ...by.get(x.pl), [x.k]: x });
    const value = m => Math.max(...Object.values(m).map(x => x.r.mu / f.kind.get(x.k).least)),
      rows = [...by].map(([p, m]) => ({ p, m, keys: Words.leads(f, p).filter(k => m[k]) })).filter(x => x.keys.length);
    if (!rows.length) return '';
    return /* HTML */ `<h2>${esc(f.teams[team])}</h2>
      ${rows
        .sort((a, b) => value(b.m) - value(a.m))
        .slice(0, 9)
        .map(({ m, keys }) => row(m[keys[0]], keys.map(k => tell(f, m[k])).join(', '), '›'))
        .join('')}`;
  }
  function defense(f, team) {
    const l = [];
    for (const [k, positions] of Object.entries(Words.WALLS[f.sport]))
      for (const pos of positions || f.kind.get(k).pos) {
        const w = Stats.wall(f, k, pos, team),
          { name, pos: all } = f.kind.get(k);
        if (w && Math.abs(w.by - 1) >= 0.03) l.push([all.length > 1 ? `${name}, ${pos}` : name, w]);
      }
    if (!l.length) return '';
    return /* HTML */ `<h2>${esc(f.teams[team])} defense</h2>
      <table class="kv">
        <tbody>
          ${l
            .sort((a, b) => Math.abs(Math.log(b[1].by)) - Math.abs(Math.log(a[1].by)))
            .slice(0, 6)
            .map(
              ([name, w]) =>
                /* HTML */ `<tr>
                  <td>${esc(name)}</td>
                  <td class="${w.by > 1 ? 'up' : 'down'}">${move(w.by)}</td>
                  <td>${nth(w.rank)} of ${w.of}</td>
                </tr>`,
            )
            .join('')}
        </tbody>
      </table>`;
  }
  function facts(f, gi) {
    const g = f.games[gi],
      { weather, starters } = f.notes[gi] || {},
      l = [`${date(g[1] * 1000)}, ${clock(g[1])}`];
    if (Words.gameLine(f, gi)) l.push(Words.gameLine(f, gi));
    if (weather) l.push(`${weather[0]}°F, wind ${Math.round(weather[1])} mph, ${weather[2]}% chance of rain or snow`);
    else if ('roof' in f.at && g[f.at.roof]) l.push('Indoors');
    if (starters)
      l.push(
        `${TITLE[f.sport][0]}: ${Object.entries(starters)
          .map(([t, [, sure, name]]) => `${t} ${name}${sure ? ` (${sure})` : ''}`)
          .join(', ')}`,
      );
    return /* HTML */ `<p class="sub">${esc(l.join('. '))}.</p>`;
  }
  function gamePage(first) {
    const f = file(match),
      [, , home, away] = f.games[match.g],
      l = Trends.linesOf(f, match.g),
      look = Research.R.look[f.sport + match.g];
    show(
      /* HTML */ `${head(Words.game(f, match.g), 'Close')}${facts(f, match.g)}${Game.html(f, match.g)}
        ${
          f.regular
            ? /* HTML */ `<h2>Who's playing</h2>
                <p class="sub">Tap a name to rule him out or back in. Everyone's numbers change with it.</p>
                ${squad(f, away)}${squad(f, home)}${
                  Ask.search
                    ? /* HTML */ `<p>
                        <button type="button" class="btn s l" data-rs="look" ${match.busy ? ' disabled' : ''}>
                          ${match.busy ? 'Looking it up…' : 'Look up the latest injuries'}
                        </button>
                      </p>`
                    : ''
                }${match.err ? /* HTML */ `<p role="alert">${esc(match.err)}</p>` : ''}${look ? /* HTML */ `<p class="sub">${esc(look)}</p>` : ''}`
            : ''
        }
        ${changed(f, l)}${expected(f, l, away)}${expected(f, l, home)}${defense(f, away)}${defense(f, home)}
        <p class="sub">Defenses: plus means they allow more than average, 1st allows the least.</p>`,
      first,
    );
  }
  /** Claude reads the newest injury report for this game and fills in who is out. */
  async function lookUp() {
    const at = match,
      f = file(at),
      [day, , home, away] = f.games[at.g];
    Object.assign(at, { busy: true, err: '' });
    gamePage();
    try {
      const got = await Ask.hurt(f.name, [f.teams[away], f.teams[home]], day);
      let n = 0;
      for (const h of got.players) {
        const p = find(f, h.name, h.team);
        if (p) n += f.set.set(p.i, h.status) && 1;
      }
      Research.R.look[f.sport + at.g] =
        `${n ? `${many(n, 'player')} updated` : 'Nothing new found'}, ${clock(Date.now() / 1000)}. ${got.read}`;
      Research.keep();
    } catch (e) {
      at.err = Ask.say(e);
    }
    at.busy = false;
    if (match === at && !$('#sheet').hidden) gamePage();
    draw();
  }
  /** A player by name, and by team when two share one. */
  function find(f, name, team) {
    const want = Words.plain(name),
      last = want.split(' ').pop(),
      same = f.players.filter(p => Words.plain(p.n) === want),
      l = same.length
        ? same
        : f.players.filter(p => Words.plain(p.n).split(' ').pop() === last && Words.plain(p.n)[0] === want[0]),
      here = team ? l.filter(p => p.g && f.teams[p.t] === team) : [];
    return here.length === 1 ? here[0] : l.length === 1 ? l[0] : null;
  }

  // ---------------------------------------------------------------- taps
  function dialed(k, d) {
    Game.turn(file(match), k, d);
    gamePage();
  }
  const flip = (k, v) => () => (one[k] = one[k] === v ? null : v),
    TURN = {
      mk(k) {
        one.k = k;
        one.line = usual();
      },
      side: s => (one.side = s),
      line: d => (one.line = Math.max(0.5, one.line + d * (one.line >= 100 ? 5 : one.line >= 40 ? 2 : 1))),
      set: x => (one.line = +x),
      last: n => (one.last = +n),
      vs: () => (one.vs = !one.vs),
      home: x => flip('home', !!+x)(),
      start: x => flip('start', !!+x)(),
      alllog: () => (one.all = true),
    },
    DO = {
      one: (i, k, line, side, gi) => open(+i, k, line, side, gi),
      addone() {
        Parlay.add(leg());
        shut();
      },
      logone: () => Parlay.log([leg()], priced()[0], chance(read())),
      game(g) {
        const f = Stats.files[Research.R.sport],
          mine = { sport: f.sport, g: +g };
        match = mine;
        Game.open(f, match.g, () => match === mine && !$('#sheet').hidden && gamePage());
        gamePage(true);
      },
      gs: d => dialed('by', -d), // the dial shows the favorite's spread, which falls as he has to win by more
      gt: d => dialed('total', +d),
      gadd(text, p) {
        const f = file(match),
          g = f.games[match.g],
          blank = {
            sport: f.sport,
            i: null,
            k: null,
            line: null,
            side: 'over',
            gi: match.g,
            t: null,
            price: null,
            book: '',
          };
        Parlay.add({ ...blank, p: +p, pick: text, event: Words.game(f, match.g), start: g[1] * 1000 });
      },
      tap(i) {
        const f = file(match);
        f.set.set(+i, NEXT[Stats.status(f, f.players[+i])]);
        Research.keep();
        gamePage();
      },
      look: lookUp,
    };
  function act(what, a) {
    if (TURN[what]) {
      TURN[what](...a);
      player();
    } else if (DO[what]) DO[what](...a);
    else return false;
    return true;
  }
  function input(e) {
    if (e.id !== 'rprice') return false;
    one.price = e.value;
    $('#rsay').textContent = Words.verdict(Words.typed(e.value), chance(read()));
    return true;
  }
  function change(e) {
    if (!e.dataset.ro) return false;
    one[e.dataset.ro] = e.value;
    player();
    return true;
  }
  return { open, act, input, change, chart, dial, sides, spread, show, find, LASTS };
})();
