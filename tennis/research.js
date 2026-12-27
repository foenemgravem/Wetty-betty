// The Research tab: its sections and sports, what is remembered between visits, and who gets each tap. The sums are in
// stats.js, the data in stats/*.json (written by models/props), the screens in trends, sheets, parlay and tennis.js.
'use strict';
/* global $, TABS, date, draw, esc, many, view:writable -- app.js */
/* global Calc -- calc.js */
/* global Lines -- lines.js */
/* global Live -- live.js */
/* global Parlay -- parlay.js */
/* global Sheets -- sheets.js */
/* global Stats -- stats.js */
/* global Court -- tennis.js */
/* global Trends -- trends.js */
/* global Words -- words.js */
const Research = (() => {
  // A copy of the page that carries only some sports' files names them: <html data-sports="tennis">.
  const CARRIED = (document.documentElement.dataset.sports || '').split(' ').filter(Boolean),
    SPORTS = [
      ['nfl', 'NFL'],
      ['nba', 'NBA'],
      ['nhl', 'NHL'],
      ['soccer', 'Soccer'],
      ['tennis', 'Tennis'],
      ['mlb', 'MLB'],
    ].filter(([k]) => !CARRIED.length || CARRIED.includes(k)),
    SECTIONS = [
      ['trends', 'Trends'],
      ['players', 'Players'],
      ['games', 'Games'],
      ['slip', 'Parlay'],
      ['picks', 'Picks'],
    ],
    KEPT = 'bet-tracker-research';
  const { chips, chip, n1, clock } = Words,
    R = { sec: Live.on ? 'games' : 'trends', sport: SPORTS[0][0], q: '', sex: 'M', look: {} }, // look: what the injury look-ups said today
    trouble = {}; // sport -> 'busy' | 'failed'

  // ---------------------------------------------------------------- remembered on this device
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  let was = {};
  try {
    was = JSON.parse(localStorage.getItem(KEPT)) || {};
  } catch (e) {
    /* nothing kept */
  }
  if (was.sec) R.sec = was.sec;
  if (SPORTS.some(([k]) => k === was.sport)) R.sport = was.sport;
  if (was.slip) Parlay.restore(was.slip);
  if (was.day === today()) R.look = was.look || {};
  else was.set = {}; // who's in or out is only remembered for the day
  function keep() {
    const set = { ...was.set };
    for (const [k, f] of Object.entries(Stats.files)) if (f.set.size) set[k] = [...f.set];
    try {
      localStorage.setItem(
        KEPT,
        JSON.stringify({ sec: R.sec, sport: R.sport, slip: Parlay.save(), set, look: R.look, day: today() }),
      );
    } catch (e) {
      /* kept for this visit only */
    }
  }
  async function open(k) {
    if (Stats.files[k] || trouble[k]) return;
    trouble[k] = 'busy';
    try {
      const f = await Stats.load(k);
      if (was.set && was.set[k]) f.set = new Map(was.set[k]);
      delete trouble[k];
    } catch (e) {
      trouble[k] = 'failed';
    }
    if (view === 'lines') draw();
  }

  // ---------------------------------------------------------------- players and games
  function players(f) {
    const q = Words.plain(R.q),
      tennis = f.sport === 'tennis',
      first = p => Words.leads(f, p)[0],
      expect = p => Stats.project(f, p, first(p)).mu,
      worth = p => (first(p) ? expect(p) / f.kind.get(first(p)).least : 0),
      soon = tennis ? null : new Set(Trends.coming(f).flatMap(g => f.games[g].slice(2, 4))),
      listed = q
        ? f.players.filter(p => Words.plain(p.n).includes(q))
        : tennis
          ? f.players.filter(p => p.p === R.sex)
          : f.players.filter(p => !soon.size || soon.has(p.t)).sort((a, b) => worth(b) - worth(a)),
      about = p => {
        if (tennis) return `${p.r ? `No. ${p.r}` : 'Unranked'}, ${esc(p.c)}`;
        const st = Stats.status(f, p);
        return `${esc(f.teams[p.t])}, ${p.p}${st === 'in' ? '' : /* HTML */ `, <span class="down">${st}</span>`}`;
      },
      row = p =>
        /* HTML */ `<button type="button" class="row" data-rs="one|${p.i}">
          <span><b>${esc(p.n)}</b><small>${about(p)}</small></span
          ><span class="amt num"
            >${tennis || !first(p) ? '›' : /* HTML */ `${n1(expect(p))}<small>${esc(Words.label(f, first(p)))}</small>`}</span
          >
        </button>`;
    return /* HTML */ `<label
        ><span>Find a player</span
        ><input id="rq" type="search" autocomplete="off" value="${esc(R.q)}" placeholder="Name"
      /></label>
      ${tennis && !q ? chips('Tour', Court.SEXES, R.sex, 'sex') : ''}${listed.slice(0, 40).map(row).join('') || '<p>No player by that name in this file.</p>'}
      ${listed.length > 40 ? /* HTML */ `<p class="sub">${listed.length - 40} more. Type a name to find anyone.</p>` : ''}${tennis ? '' : '<p class="sub">The number is what I expect of him now against an average opponent.</p>'}`;
  }
  function games(f) {
    const l = f.coming
      .filter(g => f.games[g][1] > Date.now() / 1000 - 9000)
      .sort((a, b) => f.games[a][1] - f.games[b][1]);
    if (!l.length) return Trends.html(f);
    const day = g => Calc.day(f.games[g][1] * 1000),
      gone = g =>
        f.games[g]
          .slice(2, 4)
          .flatMap(t => f.roster[t])
          .filter(p => f.hurt.has(p.i) && Stats.isOut(f, p) && p.gone < f.reach && p.m >= f.regular).length,
      row = g => {
        const about = [
          clock(f.games[g][1]),
          Words.gameLine(f, g),
          gone(g) && f.regular ? `${many(gone(g), 'regular')} out` : '',
        ];
        return /* HTML */ `<button type="button" class="row" data-rs="game|${g}">
          <span><b>${esc(Words.game(f, g))}</b><small>${esc(about.filter(Boolean).join('. '))}</small></span
          ><span class="amt">›</span>
        </button>`;
      };
    return [...new Set(l.map(day))]
      .slice(0, f.sport === 'nfl' ? 9 : 5)
      .map(d => {
        const that = l.filter(g => day(g) === d);
        return /* HTML */ `<div class="dayh"><span>${date(f.games[that[0]][1] * 1000)}</span></div>
          ${that.map(row).join('')}`;
      })
      .join('');
  }

  // ---------------------------------------------------------------- the tab
  function body() {
    if (R.sec === 'slip') return Parlay.html();
    const f = Stats.files[R.sport],
      which = SPORTS.length > 1 ? chips('Sport', SPORTS, R.sport, 'sport') : ''; // one sport needs no choice
    if (!f) {
      open(R.sport);
      return (
        which +
        (trouble[R.sport] === 'failed'
          ? /* HTML */ `<p>The numbers didn't load.</p>
              <p>${chip('retry', 'Try again', false)}</p>`
          : '<p role="status">Loading the numbers…</p>')
      );
    }
    const show = {
      trends: f.sport === 'tennis' ? Court.forms : Trends.html,
      players,
      games: f.sport === 'tennis' ? Court.match : games,
    };
    return which + show[R.sec](f);
  }
  function html() {
    const title = TABS.length > 1 ? 'Research' : esc(document.title), // where Research is the whole app, its name
      n = Parlay.size(),
      bar = chips(
        'Section',
        SECTIONS.map(([k, t]) => [k, k === 'slip' && n ? `${t} (${n})` : t]),
        R.sec,
        'sec',
      );
    if (R.sec === 'picks')
      return Lines.html().replace(
        '<h1>Lines</h1>',
        /* HTML */ `<h1>${title}</h1>
          ${bar}`,
      );
    return /* HTML */ `<div class="wrap page">
      <h1>${title}</h1>
      ${bar}${body()}
    </div>`;
  }

  /** Scrolls every row of buttons so that the chosen one shows. */
  function settle(root) {
    for (const row of root.querySelectorAll('.chips.run')) {
      const on = row.querySelector('[aria-pressed=true]');
      if (on) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
    }
  }

  // ---------------------------------------------------------------- taps
  const go = change => {
      Object.assign(R, change);
      keep();
      draw(true);
    },
    DO = {
      sec: k => go({ sec: k }),
      sport(k) {
        Trends.reset();
        go({ sport: k, q: '' });
      },
      sex: k => go({ sex: k }),
      retry() {
        delete trouble[R.sport];
        draw();
      },
    };
  function act(cmd) {
    const [what, ...a] = cmd.split('|');
    if (DO[what]) DO[what](...a);
    else [Trends, Sheets, Parlay, Court].some(x => x.act(what, a));
  }
  let typing = 0;
  function input(e) {
    if (e.id !== 'rq') return [Sheets, Parlay, Court].some(x => x.input(e));
    R.q = e.value;
    clearTimeout(typing);
    typing = setTimeout(() => {
      const at = e.selectionStart;
      e.blur(); // draw() leaves a field alone while someone types in it
      draw();
      const again = $('#rq');
      if (again) {
        again.focus();
        again.setSelectionRange(at, at);
      }
    }, 300);
    return true;
  }
  const change = e => [Trends, Sheets, Parlay].some(x => x.change(e));
  /** True when this copy of the page carries a sport's files. */
  const carries = k => SPORTS.some(([sport]) => sport === k);
  return { html, act, input, change, settle, keep, open, carries, R, SPORTS };
})();
