// Tennis in the Research tab: form lists, a player's page, and any two players played out on the device by the tennis
// simulator (tennis-engine.js). There are no teams and no fixture list in the file, so it has its own screens; where
// the page may look them up itself (live.js), the matches coming up are listed and priced too.
'use strict';
/* global $, draw, esc, head, shut, view:writable -- app.js */
/* global Live -- live.js */
/* global Parlay -- parlay.js */
/* global Research -- research.js */
/* global Sheets -- sheets.js */
/* global Stats -- stats.js */
/* global TennisSim -- tennis-engine.js */
/* global Words -- words.js */
const Court = (() => {
  const { pct, fair, chips, n1, dayOf } = Words,
    SEXES = [
      ['M', 'Men'],
      ['W', 'Women'],
    ],
    SURFACES = [
      ['H', 'Hard'],
      ['I', 'Indoor'],
      ['C', 'Clay'],
      ['G', 'Grass'],
    ],
    SURFACE = Object.fromEntries(SURFACES),
    ANY = [['', 'All courts'], ...SURFACES],
    TOP = [
      [50, 'Top 50'],
      [100, 'Top 100'],
      [300, 'Top 300'],
    ],
    BEST = [
      [3, 'Best of 3'],
      [5, 'Best of 5'],
    ],
    CODE = { C: 0, H: 1, I: 2, G: 3 }, // the simulator's numbers for the surfaces
    LEVEL = 19, // where a simulator row says at which level he plays
    PLAYS = 20000,
    START = { games: 21.5, gw: 11.5, sets: 2.5, s1: 0.5, set1: 9.5, tb: 0.5, ace: 5.5, df: 2.5 };
  const list = { k: 'games', line: 21.5, side: 'over', surface: '', top: 100, sex: 'M' },
    M = { a: null, b: null, typed: { a: '', b: '' }, c: 'H', bo: 3, line: 21.5, by: -0.5, out: null };
  let one = null;
  const file = () => Stats.files.tennis,
    surname = p => p.n.split(' ').pop(),
    from = (h, n) => h.slice(n).reduce((x, y) => x + y, 0),
    stats = (f, at, cmd) =>
      chips(
        'Stat',
        f.markets.map(m => [m.k, m.name]),
        at,
        cmd,
      );
  /** His matches that count: with serve stats, where the stat needs them. */
  const matches = (f, p, k, want) =>
    Stats.pick(
      f,
      Stats.games(f, p, k).filter(g => g.served || !['ace', 'df'].includes(k)),
      want,
    );

  // ---------------------------------------------------------------- form lists
  function forms(f) {
    const l = f.players
      .filter(p => p.p === list.sex && p.r && p.r <= list.top)
      .map(p => {
        const g = matches(f, p, list.k, { surface: list.surface, last: 10 });
        return { p, n: g.length, hit: Stats.hits(g, list.line, list.side), mean: Stats.mean(g.map(x => x.v)) };
      })
      .filter(x => x.n >= 6)
      .sort((a, b) => b.hit / b.n - a.hit / a.n || b.n - a.n || a.p.r - b.p.r);
    const row = x =>
      /* HTML */ `<button type="button" class="row" data-rs="one|${x.p.i}|${list.k}|${list.line}|${list.side}">
        <span><b>${esc(x.p.n)}</b><small>No. ${x.p.r}. Average ${n1(x.mean)}</small></span
        ><span class="amt num">${x.hit} of ${x.n}</span>
      </button>`;
    return /* HTML */ `<p>
        The next draws aren't in the file yet, so this ranks players by form: how often each cleared a line in the last
        ten matches. For a real match, use Games.
      </p>
      ${chips('Tour', SEXES, list.sex, 'tsex')}${chips('Ranking', TOP, list.top, 'ttop')}${stats(f, list.k, 'tk')}${chips('Surface', ANY, list.surface, 'tsurf')}
      <div class="dial">${Sheets.sides('tside', list.side)}${Sheets.dial('tline', list.line)}</div>
      ${l.slice(0, 30).map(row).join('') || '<p>Nobody has six matches like that.</p>'}
      <p class="sub">
        Matches through ${dayOf(f.through)}. Aces and double faults are counted where the event published them.
      </p>`;
  }

  // ---------------------------------------------------------------- one player
  function open(p, k, line, side) {
    k = START[k] ? k : 'games';
    one = { i: p.i, k, line: line ? +line : START[k], side: side || 'over', last: 10, surface: '' };
    page(true);
  }
  /** Aces or double faults to expect: his number v an average opponent, moved by the opponent, surface and best of five. */
  function serve(f, p, k, rival, surface, best) {
    const m = f.kind.get(k),
      x = p.x[k];
    if (!x) return null;
    const longer = (m.best[p.p + best] ?? 1) / (m.best[p.p + 3] ?? 1),
      wall = rival && (m.allowed[p.p] || {})[rival.id],
      mu = x[0] * (m.surface[p.p + surface] ?? 1) * longer * (wall ? wall ** m.move[p.p].opponent : 1);
    return mu * Stats.ceiling(m, p.p, mu);
  }
  function page(first) {
    const f = file(),
      p = f.players[one.i],
      name = f.kind.get(one.k).name,
      g = matches(f, p, one.k, { surface: one.surface, last: one.last || undefined }),
      mu = f.kind.get(one.k).sim ? null : serve(f, p, one.k, null, one.surface || 'H', 3),
      over = mu && Stats.chance(f, p, one.k, one.line, mu),
      mine = one.side === 'over' ? over : 1 - over,
      hit = v => (one.side === 'under' ? v < one.line : v > one.line),
      row = x =>
        /* HTML */ `<tr>
          <td>${dayOf(x.date)}</td>
          <td>${esc(x.opp)}</td>
          <td>${SURFACE[x.surface] || ''}</td>
          <td>${x.won ? 'W' : 'L'}</td>
          <td class="${hit(x.v) ? 'up' : ''}"><b>${n1(x.v)}</b></td>
        </tr>`;
    Sheets.show(
      /* HTML */ `${head(p.n, 'Close')}
        <p class="sub">
          ${p.r ? `No. ${p.r}` : 'Unranked'}, ${esc(p.c)}${p.h ? `, ${p.h === 'L' ? 'left' : 'right'}-handed` : ''}. Won
          ${g.filter(x => x.won).length} of the ${g.length} matches shown.
        </p>
        ${stats(f, one.k, 'tmk')}
        <div class="dial">${Sheets.sides('tos', one.side)}${Sheets.dial('tol', one.line)}</div>
        ${
          mu
            ? /* HTML */ `<div class="two">
                <div>
                  <small>My chance v an average opponent</small><b class="num">${pct(mine)}</b
                  ><small>fair price ${fair(mine)}</small>
                </div>
                <div>
                  <small>Projection</small><b class="num">${n1(mu)}</b
                  ><small>${esc(name.toLowerCase())}, ${SURFACE[one.surface || 'H'].toLowerCase()} court</small>
                </div>
              </div>`
            : ''
        }
        <h3>${Stats.hits(g, one.line, one.side)} of ${g.length} ${one.side} ${one.line}</h3>
        ${Sheets.chart(f, g, one.line, one.side)}
        ${chips('Matches', Sheets.LASTS, one.last, 'tlast')}${chips('Surface', ANY, one.surface, 'tosurf')}${Sheets.spread(g)}
        <div class="acts">
          <button type="button" class="btn" data-rs="tplay|${p.i}">Play a match with ${esc(surname(p))}</button>
        </div>
        <h3>Matches</h3>
        <table class="kv log">
          <thead>
            <tr>
              <th>Date</th>
              <th>Against</th>
              <th>Court</th>
              <th></th>
              <th>${esc(name)}</th>
            </tr>
          </thead>
          <tbody>
            ${g.slice().reverse().slice(0, 25).map(row).join('')}
          </tbody>
        </table>`,
      first,
    );
  }

  // ---------------------------------------------------------------- the matches coming up
  const hour = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    weekday = t => new Date(t).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  /** Reads the matches again and redraws the screen when they are in. */
  function reread(f) {
    Live.load(f).then(() => view === 'lines' && draw());
  }
  /** One match of the list: who is favored and by how much, against the market where there is one. */
  function fixture(f, m, k) {
    const [a, b] = [m.a, m.b].map(i => (i === null ? null : f.players[i])),
      about = [
        m.live ? 'Live' : m.timed ? hour(m.at) : '',
        m.event,
        m.round,
        SURFACE[m.c] + (m.guess ? ' assumed' : ''),
      ]
        .filter(Boolean)
        .join(', ');
    if (!a || !b)
      return /* HTML */ `<div class="row">
        <span><b>${esc(m.names.join(' v '))}</b><small>${esc(about)}</small></span
        ><span class="sub">${esc(surname({ n: m.names[a ? 1 : 0] }))} isn't in the file</span>
      </div>`;
    const p = chance(f, a, b, m.c, m.bo),
      [fav, mine, theirs] = p >= 0.5 ? [a, p, m.market] : [b, 1 - p, m.market === null ? null : 1 - m.market],
      gap = theirs === null ? null : Math.round(100 * mine) - Math.round(100 * theirs);
    return /* HTML */ `<button type="button" class="row" data-rs="tgo|${k}">
      <span
        ><b>${esc(a.n)} v ${esc(b.n)}</b><small>${esc(about)}</small
        ><small
          >${esc(surname(fav))} ${pct(mine)}, fair ${fair(mine)}.
          ${theirs === null ? 'No market price.' : `Market ${pct(theirs)}${m.thin ? ', thinly traded' : ''}.`}</small
        ></span
      ><span class="amt num"
        >${pct(mine)}<small
          >${gap === null ? '' : gap ? `${gap > 0 ? '+' : '−'}${Math.abs(gap)} v market` : 'as market'}</small
        ></span
      >
    </button>`;
  }
  function coming(f) {
    const { busy, failed, at, list: rows } = Live.state,
      days = [...new Set(rows.map(m => weekday(m.at)))],
      note = failed
        ? '<p role="alert">The schedule didn\'t load. Check the connection and read it again.</p>'
        : !at
          ? '<p role="status">Reading the schedule…</p>'
          : rows.length
            ? ''
            : '<p>No singles matches are listed right now.</p>';
    if (Live.due()) reread(f);
    return /* HTML */ `<h3>Matches coming up</h3>
      <p class="sub">
        ${at ? `Read at ${hour(at)} from ESPN's schedule and Polymarket's prices.` : ''} The chance is the simulator's,
        from serve and return numbers through ${dayOf(f.through)}. Tap a match for every bet on it.
      </p>
      <p><button type="button" class="btn s l" data-rs="tlive">${busy ? 'Reading…' : 'Read again'}</button></p>
      ${note}
      ${days
        .map(
          d =>
            `<div class="dayh"><span>${esc(d)}</span></div>` +
            rows.map((m, k) => (weekday(m.at) === d ? fixture(f, m, k) : '')).join(''),
        )
        .join('')}
      <h3>Any two players</h3>`;
  }

  // ---------------------------------------------------------------- a match played out
  function match(f) {
    const [a, b] = [M.a, M.b].map(i => (i === null ? null : f.players[i])),
      field = (id, name, p) =>
        /* HTML */ `<label
          ><span>${name}</span
          ><input id="t${id}" list="people" autocomplete="off" value="${esc(p ? p.n : M.typed[id])}" placeholder="Name"
        /></label>`;
    return /* HTML */ `${Live.on ? coming(f) : ''}
      <p id="tm">
        Pick two players and the simulator plays the match ${PLAYS.toLocaleString()} times from their serve and return
        numbers. No price goes into it.
      </p>
      <datalist id="people">
        ${f.players
          .filter(p => p.r)
          .map(p => `<option value="${esc(p.n)}">`)
          .join('')}
      </datalist>
      <div class="f2">${field('a', 'Player', a)}${field('b', 'Against', b)}</div>
      ${chips('Surface', SURFACES, M.c, 'tc')}${chips('Length', BEST, M.bo, 'tbo')}
      ${a && b ? (a.p === b.p ? result(f, a, b) : '<p role="alert">Pick two men or two women.</p>') : ''}`;
  }
  /** What the simulator is told about a match: the court, the level the two play at and its length, nothing else. */
  function setup(f, a, b, c, bo) {
    const level = p => (p.sim[LEVEL] === 2 ? 1 : p.sim[LEVEL]);
    return { c: CODE[c], lvl: Math.min(level(a), level(b)), bo, em: 0, vE: f.meta.ve, dk: 0, h2h: 0, A: {}, B: {} };
  }
  function play(f, a, b) {
    const key = [a.i, b.i, M.c, M.bo].join();
    if (!M.out || M.out.key !== key) {
      const o = setup(f, a, b, M.c, M.bo);
      M.out = { key, s: TennisSim.simulate(a.sim, b.sim, o, f.meta, PLAYS, 20261226, 0).sim };
    }
    return M.out.s;
  }
  /** The first player's chance of winning, worked out exactly (no match is played out for it). */
  const chance = (f, a, b, c, bo) => TennisSim.prepare(a.sim, b.sim, setup(f, a, b, c, bo), f.meta).p;
  const by = x => (x >= 0 ? '+' : '−') + Math.abs(x);
  /** Every bet on this match: {name: [text, chance, whose]}. */
  function bets(f, a, b) {
    const s = play(f, a, b),
      win = s.winA / s.n,
      first = s.set1A / s.n,
      over = from(s.gamesHist, Math.ceil(M.line)) / s.n,
      cover = from(s.margin, 40 + Math.floor(-M.by) + 1) / s.n;
    return {
      a: [`${a.n} to win`, win, a],
      b: [`${b.n} to win`, 1 - win, b],
      sa: [`${a.n} to win the first set`, first, a],
      sb: [`${b.n} to win the first set`, 1 - first, b],
      tb: ['A tie-break in the match', s.tbs / s.n, a],
      o: [`Over ${M.line} games`, over, a],
      u: [`Under ${M.line} games`, 1 - over, a],
      ha: [`${a.n} ${by(M.by)} games`, cover, a],
      hb: [`${b.n} ${by(-M.by)} games`, 1 - cover, b],
    };
  }
  function result(f, a, b) {
    const s = play(f, a, b),
      l = bets(f, a, b),
      need = (M.bo + 1) / 2,
      row = (text, p, id) =>
        /* HTML */ `<tr>
          <td>${esc(text)}</td>
          <td class="num"><b>${pct(p)}</b></td>
          <td class="num">${fair(p)}</td>
          <td>${id ? /* HTML */ `<button type="button" class="btn s l" data-rs="tadd|${id}">Add</button>` : ''}</td>
        </tr>`,
      table = ids =>
        /* HTML */ `<table class="kv">
          <thead>
            <tr>
              <th></th>
              <th>Chance</th>
              <th>Fair</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${ids.map(id => row(l[id][0], l[id][1], id)).join('')}
          </tbody>
        </table>`,
      scores = Array.from({ length: need }, (_, lost) => [
        [`${surname(a)} ${need}–${lost}`, s.setScore[need * 4 + lost] / s.n],
        [`${surname(b)} ${need}–${lost}`, s.setScore[lost * 4 + need] / s.n],
      ])
        .flat()
        .sort((x, y) => y[1] - x[1]),
      serves = ['ace', 'df']
        .map(k => [f.kind.get(k).name, serve(f, a, k, b, M.c, M.bo), serve(f, b, k, a, M.c, M.bo)])
        .filter(x => x[1] && x[2]);
    return /* HTML */ `${table(['a', 'b', 'sa', 'sb', 'tb'])}
      <h3>Total games</h3>
      <div class="dial"><span class="sub">Average ${s.games.toFixed(1)}</span>${Sheets.dial('tml', M.line)}</div>
      ${table(['o', 'u'])}
      <h3>Games handicap</h3>
      <div class="dial"><span class="sub">${esc(surname(a))}</span>${Sheets.dial('tmb', by(M.by))}</div>
      ${table(['ha', 'hb'])}
      <h3>Set score</h3>
      <table class="kv">
        <tbody>
          ${scores.map(x => row(...x)).join('')}
        </tbody>
      </table>
      ${
        serves.length
          ? /* HTML */ `<h3>Serve</h3>
              <table class="kv">
                <thead>
                  <tr>
                    <th></th>
                    <th>${esc(surname(a))}</th>
                    <th>${esc(surname(b))}</th>
                  </tr>
                </thead>
                <tbody>
                  ${serves
                    .map(
                      ([name, x, y]) =>
                        /* HTML */ `<tr>
                          <td>${name}</td>
                          <td class="num">${n1(x)}</td>
                          <td class="num">${n1(y)}</td>
                        </tr>`,
                    )
                    .join('')}
                </tbody>
              </table>`
          : ''
      }
      <p class="sub">
        By itself the simulator doesn't beat the bookmakers' price on tour matches. Use it to see the shape of a match
        and to price the smaller markets. Player numbers as of ${dayOf(f.through)}.
      </p>`;
  }
  function add(id) {
    const f = file(),
      a = f.players[M.a],
      b = f.players[M.b],
      [pick, p, who] = bets(f, a, b)[id];
    Parlay.add({
      sport: 'tennis',
      i: who.i,
      k: null,
      line: null,
      side: 'over',
      gi: null,
      t: who.id,
      p,
      price: null,
      book: '',
      pick,
      event: `${a.n} v ${b.n}`,
      start: null,
    });
  }

  // ---------------------------------------------------------------- taps
  const step = (x, d) => Math.max(0.5, x + +d),
    LIST = {
      tsex: x => ({ sex: x }),
      ttop: x => ({ top: +x }),
      tk: x => ({ k: x, line: START[x] }),
      tsurf: x => ({ surface: x }),
      tside: x => ({ side: x }),
      tline: d => ({ line: step(list.line, d) }),
    },
    ONE = {
      tmk: x => ({ k: x, line: START[x] }),
      tos: x => ({ side: x }),
      tol: d => ({ line: step(one.line, d) }),
      tlast: n => ({ last: +n }),
      tosurf: x => ({ surface: x }),
    },
    MATCH = {
      tc: x => ({ c: x }),
      tbo: x => ({ bo: +x, line: +x === 5 ? 38.5 : 21.5 }),
      tml: d => ({ line: step(M.line, d) }),
      tmb: d => ({ by: Stats.clamp(M.by + +d, -20.5, 20.5) }),
    };
  function act(what, a) {
    if (LIST[what]) Object.assign(list, LIST[what](...a));
    else if (MATCH[what]) Object.assign(M, MATCH[what](...a));
    else if (ONE[what]) {
      Object.assign(one, ONE[what](...a));
      page();
      return true;
    } else if (what === 'tadd') {
      add(...a);
      return true;
    } else if (what === 'tlive') {
      Live.state.failed = false;
      reread(file());
    } else if (what === 'tgo') {
      const m = Live.state.list[+a[0]];
      Object.assign(M, { a: m.a, b: m.b, c: m.c, bo: m.bo, line: m.bo === 5 ? 38.5 : 21.5, typed: { a: '', b: '' } });
      draw();
      $('#tm').scrollIntoView({ behavior: 'smooth' });
      return true;
    } else if (what === 'tplay') {
      Object.assign(M, { a: +a[0], b: null, typed: { a: '', b: '' } });
      shut();
      Object.assign(Research.R, { sport: 'tennis', sec: 'games' });
      draw(true);
      $('#tb').focus();
      return true;
    } else return false;
    draw();
    return true;
  }
  function input(e) {
    const id = { ta: 'a', tb: 'b' }[e.id];
    if (!id) return false;
    const p = file().players.find(q => Words.plain(q.n) === Words.plain(e.value));
    M.typed[id] = e.value;
    M[id] = p ? p.i : null;
    if (p) {
      e.blur();
      draw();
    }
    return true;
  }
  return { forms, open, match, act, input, SEXES };
})();
