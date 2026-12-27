// Claude's picks from the lines pages, one tap from being a bet. picks.json is written by the lines runs (README.md says how).
'use strict';
/* global $, STATUS, TRACKS, all, draw, esc, form, odd, view:writable -- app.js */
/* global Ask -- ask.js */
/* global NBA -- nba.js */
/* global Research -- research.js */
const Lines = (() => {
  let boards = null,
    at = null,
    failed = false,
    E,
    off = false;
  const open = p => !p.start || p.start > Date.now(),
    mine = id => all().find(b => b.src === id),
    when = ms =>
      ms ? new Date(ms).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '',
    now = () => boards && (boards.find(b => b.id === at) || boards[0]);
  // ---- the NBA model on this device: a tap on a player prices his game again (nba.js does the sums, nba.json holds the ratings)
  let N = null;
  const STEP = { in: 'questionable', probable: 'questionable', questionable: 'out', doubtful: 'out', out: 'in' },
    TAG = { probable: 'likely', questionable: '?', doubtful: 'unlikely', out: 'out' },
    keyOf = g => `${g.away}@${g.home}`,
    pct = p => Math.round(100 * p);
  const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()),
    short = n => (n.endsWith('Trail Blazers') ? 'Trail Blazers' : n.split(' ').pop()),
    clock = t => {
      const [h, m] = t.split(':').map(Number);
      return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    };
  const dayName = d =>
      new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }),
    rows = () =>
      N.games
        .filter(g => NBA.has(g.home) && NBA.has(g.away))
        .map(g => ({ g, r: NBA.price(g, N.status, N.played, N.day) }));
  function slate(s, text) {
    N = {
      day: s.day,
      games: s.games,
      status: JSON.parse(JSON.stringify(s.status || {})),
      first: JSON.stringify(s.status || {}),
      played: s.played || {},
      read: text,
      open: N ? N.open : new Set(),
      busy: false,
      err: '',
    };
    N.rows = rows();
    N.base = new Map(N.rows.map(x => [keyOf(x.g), x.r.mine]));
  }
  async function engine() {
    try {
      const d = await NBA.load();
      let kept = null;
      try {
        kept = JSON.parse(localStorage.getItem('bet-tracker-nba'));
      } catch (e) {
        /* nothing kept */
      }
      if (kept && Array.isArray(kept.games) && kept.day >= d.day && kept.at > (d.made || 0)) slate(kept, kept.read);
      else slate({ day: d.day, ...d.slate }, d.read || '');
      if (view === 'lines') draw();
    } catch (e) {
      /* the board still shows without it */
    }
  }
  function game({ g, r }) {
    const k = keyOf(g),
      home = (r.market ?? r.p_mine) >= 0.5,
      side = p => (home ? p : 1 - p),
      use = side(r.market ?? r.p_mine),
      name = short(home ? r.home_name : r.away_name),
      moved = r.mine - N.base.get(k),
      shown = N.open.has(k);
    const adj = r.market === null ? use : side(NBA.chance(r.line + moved, NBA.data.model.link_mkt));
    const who = code =>
      /* HTML */ `<div class="who">
        <b>${esc(short(code === g.home ? r.home_name : r.away_name))}</b>${NBA.names(code, N.status, N.day)
          .map(n => {
            const st = (N.status[code] || {})[n] || 'in';
            return /* HTML */ `<button
              type="button"
              data-nba="set|${esc(code)}|${esc(n)}"
              data-s="${st}"
              aria-label="${esc(n)}: ${st === 'in' ? 'playing' : st}. Tap to change."
            >
              ${esc(n)}${st === 'in' ? '' : /* HTML */ `<i>${TAG[st]}</i>`}
            </button>`;
          })
          .join('')}
      </div>`;
    const out = [
      [r.home_name, r.out_h, r.cost_h],
      [r.away_name, r.out_a, r.cost_a],
    ]
      .filter(x => x[1].length)
      .map(
        ([t, l, cost]) =>
          `${esc(short(t))} without ${esc(l.join(', '))}: ${cost >= 0 ? 'costs' : 'adds'} ${Math.abs(cost).toFixed(1)} points`,
      )
      .join('. ');
    return /* HTML */ `<article class="pk">
      <div>
        <b>${esc(short(r.away_name))} at ${esc(short(r.home_name))}</b
        ><small
          >${g.tip ? clock(g.tip) + ' ET. ' : ''}My model: ${esc(name)}
          ${pct(side(r.p_mine))}%${r.market === null ? '' : `, market ${pct(side(r.market))}%`}</small
        >
      </div>
      <div class="ch num">${pct(use)}%<small>${esc(name)}</small></div>
      ${
        Math.abs(moved) >= 0.05
          ? /* HTML */ `<p>
              <b>With your changes</b> my number moves ${Math.abs(moved).toFixed(1)} points toward the
              ${esc(short(moved > 0 ? r.home_name : r.away_name))}. Expect a price near ${pct(adj)}% for the
              ${esc(name)}, fair ${odd(NBA.american(adj))}.
            </p>`
          : /* HTML */ `<p class="sub num">Worth taking at ${odd(NBA.american(use))} or better.</p>`
      }
      ${out ? /* HTML */ `<p class="sub">${out}.</p>` : ''} ${shown ? who(g.away) + who(g.home) : ''}
      <div class="acts">
        <button type="button" class="btn s l" data-nba="open|${esc(k)}" aria-expanded="${shown}">
          ${shown ? 'Hide players' : "Who's playing"}
        </button>
      </div>
    </article>`;
  }
  function nbaHtml() {
    if (!N || !N.rows.length) return '';
    const old = N.day < nyDay(),
      changed = JSON.stringify(N.status) !== N.first;
    return /* HTML */ `<h2>Priced on this device</h2>
      <p class="sub">
        The model runs right here. Mark a player questionable or out and his game is priced
        again.${old ? ` These are the games of ${dayName(N.day)}.` : ''}
      </p>
      ${N.rows.map(game).join('')}
      <div class="acts" style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 4px">
        ${
          Ask.search
            ? /* HTML */ `<button type="button" class="btn s" data-nba="fetch" ${N.busy ? 'disabled' : ''}>
                ${N.busy ? 'Looking them up…' : "Get today's games, prices and injuries"}
              </button>`
            : ''
        }
        ${changed ? '<button type="button" class="btn s l" data-nba="reset">Undo my changes</button>' : ''}
      </div>
      ${N.err ? /* HTML */ `<p role="alert">${esc(N.err)}</p>` : ''}
      <p class="sub">
        ${esc(N.read)} Team and player ratings include games through
        ${dayName(NBA.data.data_through)}.${Ask.search ? " The button has Claude look up today's slate, which takes a minute or two; check anything that looks off." : ''}
      </p>`;
  }
  function nba(cmd) {
    const [what, a, b] = cmd.split('|');
    if (!N) return;
    if (what === 'open') {
      if (N.open.has(a)) N.open.delete(a);
      else N.open.add(a);
      draw();
    } else if (what === 'set') {
      const next = STEP[(N.status[a] || {})[b] || 'in'];
      N.status[a] = N.status[a] || {};
      if (next === 'in') delete N.status[a][b];
      else N.status[a][b] = next;
      N.rows = rows();
      draw();
    } else if (what === 'reset') {
      N.status = JSON.parse(N.first);
      N.rows = rows();
      draw();
    } else if (what === 'fetch' && !N.busy) {
      N.busy = true;
      N.err = '';
      draw();
      Ask.nba(nyDay(), NBA.has)
        .then(s => {
          if (!s.games.length) {
            N.err = 'No NBA games turned up for today.';
            return;
          }
          const text = `${s.read || 'Looked up by Claude'}, ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.`;
          try {
            localStorage.setItem('bet-tracker-nba', JSON.stringify({ ...s, read: text, at: Date.now() }));
          } catch (e) {
            /* kept for this visit only */
          }
          slate(s, text);
        })
        .catch(e => {
          N.err = Ask.say(e);
        })
        .finally(() => {
          N.busy = false;
          if (view === 'lines') draw();
        });
    }
  }
  async function load() {
    if (!N && typeof NBA !== 'undefined' && Research.carries('nba')) engine();
    try {
      const r = await fetch('picks.json', { cache: 'no-cache' });
      if (!r.ok) throw 0;
      boards = (await r.json()).boards;
      failed = false;
    } catch (e) {
      failed = !boards;
    }
    if (boards && !boards.some(b => b.id === at)) at = (boards.find(b => b.picks.some(open)) || boards[0]).id;
    if (view === 'lines') draw();
  }
  const state = m =>
    /* HTML */ `<span class="sub"
      >In your bets${m.status === 'open' ? '' : ', ' + STATUS.find(s => s[0] === m.status)[1].toLowerCase()}</span
    >`;
  const pick = (p, b) =>
    /* HTML */ `<article class="pk">
      <div><b>${esc(p.pick)}</b><small>${esc(p.event)}${p.start ? ', ' + when(p.start) : ''}</small></div>
      <div class="ch num">
        ${p.chance}%<small>${p.odds ? odd(p.odds) : 'no price yet'}${p.app ? ' ' + esc(p.app) : ''}</small>
      </div>
      ${p.note ? /* HTML */ `<p>${esc(p.note)}</p>` : ''}
      ${p.fair ? /* HTML */ `<p class="sub num">Worth taking at ${odd(p.fair)} or better.</p>` : ''}
      ${
        mine(p.id)
          ? state(mine(p.id))
          : TRACKS
            ? /* HTML */ `<button type="button" class="btn s b" data-pickup="${esc(b.id)}|${esc(p.id)}">
                Add to my bets
              </button>`
            : ''
      }
    </article>`;
  const ticket = (s, b) =>
    /* HTML */ `<article class="slip">
      <div class="hd">
        <h3>${esc(s.name)}</h3>
        <span class="od num">${s.odds ? odd(s.odds) : ''}</span>
      </div>
      ${s.legs
        .map(
          l =>
            /* HTML */ `<div class="leg">
              <div><b>${esc(l.pick)}</b><small>${esc(l.event)}${l.odds ? ', ' + odd(l.odds) : ''}</small></div>
              <span class="num">${l.chance}%</span>
            </div>`,
        )
        .join('')}
      <div class="tear">
        <b class="num">Lands ${s.chance}%</b
        ><span class="acts"
          >${mine(s.id) ? state(mine(s.id)) : TRACKS ? /* HTML */ `<button type="button" class="btn s l" data-pickup="${esc(b.id)}|${esc(s.id)}">Add to my bets</button>` : ''}</span
        >
      </div>
      ${s.note ? /* HTML */ `<p class="sub" style="margin:8px 0 0">${esc(s.note)}</p>` : ''}
    </article>`;
  function html() {
    const b = now(),
      head = '<div class="wrap page"><h1>Lines</h1>';
    if (!b)
      return (
        head +
        (failed ? "<p>The lines didn't load. Close the page and open it again.</p></div>" : '<p>Loading…</p></div>')
      );
    const up = b.picks.filter(open),
      gone = b.picks.filter(p => !open(p)),
      slips = b.slips.filter(s => s.legs.every(open)),
      groups = [...new Set(up.map(p => p.group))];
    const tab = x =>
      /* HTML */ `<button type="button" data-board="${esc(x.id)}" aria-pressed="${x === b}">${esc(x.name)}</button>`;
    return /* HTML */ `${head}
      <div class="chips" role="group" aria-label="Sport">${boards.map(tab).join('')}</div>
      <div class="say"><p><b>${esc(b.head)}</b> ${esc(b.verdict)}</p></div>
      ${b.id === 'nba' ? nbaHtml() : ''}
    ${groups
      .map(
        g =>
          /* HTML */ `<h2>${esc(g)}</h2>
            ${up
              .filter(p => p.group === g)
              .map(p => pick(p, b))
              .join('')}`,
      )
      .join('')}${
      slips.length
        ? /* HTML */ `<h2>Slips</h2>
            ${slips.map(s => ticket(s, b)).join('')}`
        : ''
    }${
      gone.length
        ? /* HTML */ `<details>
            <summary>Already started, ${gone.length}</summary>
            ${gone.map(p => pick(p, b)).join('')}
          </details>`
        : ''
    }
    <p class="sub">${esc(b.made)} The percentage is my chance that it hits.</p>${b.url ? /* HTML */ `<p class="full"><a class="btn l wide" href="${esc(b.url)}" target="_blank" rel="noopener">Open the full page</a></p>` : ''}</div>`;
  }
  function add(key) {
    const [bid, id] = key.split('|'),
      b = boards.find(x => x.id === bid),
      p = b.picks.find(x => x.id === id),
      s = b.slips.find(x => x.id === id),
      last = all()[all().length - 1],
      legs = (p ? [p] : s.legs).map(l => ({
        pick: l.pick,
        event: l.event,
        sport: l.sport,
        kind: l.kind,
        odds: l.odds || null,
        result: 'open',
      })),
      x = p || s;
    form({
      app: x.app || (last ? last.app : 'BetMGM'),
      stake: null,
      odds: x.odds || null,
      placed: null,
      status: 'open',
      paid: null,
      bonus: false,
      live: false,
      boost: '',
      note: '',
      close: null,
      by: 'claude',
      chance: x.chance,
      src: x.id,
      legs,
    });
    $('#f-stake').focus({ preventScroll: true });
  }
  /** Where there's room, the whole lines page runs beside the picks. The panel lives outside #main, which is redrawn. */
  async function panel() {
    const box = $('#live'),
      b = view === 'lines' && Research.R.sec === 'picks' && now(),
      room = innerWidth >= 1180;
    if (!b || !b.url || !room || off || !window.claude) {
      box.hidden = true;
      document.body.classList.remove('split');
      return;
    }
    if (!E) {
      E = await window.claude.use('embed').catch(() => null);
      if (!E || !E.render) {
        off = true;
        return;
      }
      if (view !== 'lines' || now() !== b) return panel();
    }
    for (const c of box.children) c.hidden = c.dataset.p !== b.id;
    box.hidden = false;
    document.body.classList.add('split');
    if ([...box.children].some(c => c.dataset.p === b.id)) return;
    const el = document.createElement('div');
    el.dataset.p = b.id;
    el.title = `${b.name} lines`;
    el.innerHTML = /* HTML */ `<p style="padding:24px">
      <a href="${esc(b.url)}" target="_blank" rel="noopener">Open the full page</a>
    </p>`;
    box.append(el);
    const bad = x => {
      if (x && (x.status === 'blocked' || x.status === 'fallback')) {
        b.url = '';
        el.remove();
        panel();
      }
    };
    try {
      const r = await E.render(el, { server: 'Artifacts', tool: 'render_artifact', input: { slug: b.url } });
      bad(r);
      if (r && r.onStatus) r.onStatus(bad);
    } catch (e) {
      bad({ status: 'fallback' });
    }
  }
  return {
    load,
    html,
    add,
    panel,
    nba,
    go(id) {
      at = id;
      draw(true);
    },
    get at() {
      return at;
    },
    set at(v) {
      at = v;
    },
  };
})();
