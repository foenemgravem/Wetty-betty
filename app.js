// Bet tracker: storage, views and forms. The arithmetic is in calc.js, everything Claude does is in ask.js.
'use strict';
/* global APPS, Ask, SPORTS -- ask.js */
/* global Calc -- calc.js */
/* global Exit -- exit.js */
/* global Lines -- lines.js */
/* global Mac -- mac.js */
/* global Research -- research.js */
const $ = s => document.querySelector(s),
  esc = s =>
    String(s ?? '').replace(
      /[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
const money = x =>
    '$' +
    Math.abs(x).toLocaleString('en-US', {
      minimumFractionDigits: Math.abs(x % 1) > 0.004 ? 2 : 0,
      maximumFractionDigits: 2,
    }),
  plus = x => (x > 0 ? '+' : x < 0 ? '−' : '') + money(x),
  odd = o => (o === null || o === undefined ? '?' : o > 0 ? '+' + o : '−' + -o),
  tone = x => (x > 0 ? 'up' : x < 0 ? 'down' : ''),
  many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const date = (ms, o) =>
    new Date(ms).toLocaleDateString('en-US', o || { weekday: 'short', month: 'short', day: 'numeric' }),
  newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const ICON = {
  home: '<path d="M4 4h16v16H4zM4 12h16M8 4v16M16 4v16"/>',
  bets: '<path d="M4 5h16v5a2 2 0 0 0 0 4v5H4v-5a2 2 0 0 0 0-4zM9 9h6M9 15h6"/>',
  stats: '<path d="M12 3v18M12 7h7M12 12H6M12 17h4"/>',
  money: '<path d="M3 7h18v12H3zM3 11h18M15 15h3"/>',
  lines:
    '<path d="M6 18L18 6M9.500 7.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19.500 16.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z"/>',
  yes: '<path d="M4 13l5 5L20 6"/>',
  no: '<path d="M6 6l12 12M18 6L6 18"/>',
  photo: '<path d="M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"/>',
  text: '<path d="M4 5h16v11H9l-5 4zM8 9h8M8 12h5"/>',
  hand: '<path d="M4 20h16M5 16L16 5l3 3L8 19H5z"/>',
};
const icon = n =>
  /* HTML */ `<svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    ${ICON[n]}
  </svg>`;
const BALL =
  '<svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="28" fill="#dff24a"/>' +
  '<path d="M7 14c10 8 10 24 0 32M53 14c-10 8-10 24 0 32" fill="none" stroke="#fff" stroke-width="3"/>' +
  '<path d="M30 20v20M20 30h20" stroke="#14210a" stroke-width="4.5" stroke-linecap="round"/></svg>';

// ------------------------------------------------------------------ what's stored
const S = { bets: [], cash: [], set: { limit: null }, ready: false, off: '', demo: false },
  ALONE = 'alone' in document.documentElement.dataset, // the phone app: the page runs with no Claude around it
  // The screens this copy of the page has: all of them, unless it names its own (<html data-tabs="lines">).
  TABS = (document.documentElement.dataset.tabs || 'home lines bets stats money').split(' '),
  TRACKS = TABS.includes('bets'); // without the Bets screen there is nowhere to log a bet
let refs = null,
  DL = null,
  view = TABS[0],
  range = 'all',
  month = null,
  late = false,
  asked = null,
  queue = [];
const filt = { q: '', st: 'all', app: 'all', sport: 'all', n: 60 },
  chain = {};
const store = { bets: () => (S.demo ? DEMO.bets : S.bets), cash: () => (S.demo ? DEMO.cash : S.cash) },
  all = () => store.bets(),
  openBets = () =>
    all()
      .filter(b => b.status === 'open')
      .sort((a, b) => b.placed - a.placed),
  closed = () => all().filter(Calc.settled);
const mirror = () => {
  try {
    localStorage.setItem('bet-tracker', JSON.stringify({ bets: S.bets, cash: S.cash, set: S.set }));
  } catch (e) {
    /* no room or no storage: the page just loads a little slower next time */
  }
};
function put(kind, doc) {
  const list = store[kind](),
    i = list.findIndex(x => x.id === doc.id);
  if (i < 0) list.push(doc);
  else list[i] = doc;
  list.sort((a, b) => a.placed - b.placed);
  draw();
  if (S.demo) return;
  if (!refs) {
    queue.push([kind, doc]);
    return;
  }
  const { id, ...data } = doc;
  chain[id] = (chain[id] || Promise.resolve())
    .then(() => refs[kind].doc(id).set(data))
    .catch(e =>
      toast(
        e && e.code === 'quota_exceeded'
          ? 'The tracker is full. Download your bets and delete old ones.'
          : "That didn't save. Check your connection and try again.",
      ),
    );
}
function drop(kind, id) {
  const list = store[kind](),
    i = list.findIndex(x => x.id === id),
    old = list[i];
  if (i < 0) return;
  list.splice(i, 1);
  draw();
  if (!S.demo && !refs) queue = queue.filter(q => q[1].id !== id);
  if (!S.demo && refs)
    chain[id] = (chain[id] || Promise.resolve())
      .then(() => refs[kind].doc(id).delete())
      .catch(() => toast("That didn't delete. Try again."));
  toast('Deleted.', () => put(kind, old));
}
const prefs = () => (S.demo ? DEMO : S.set);
/** "+6.4 units" for an amount of money, nothing while no unit size is set. */
const units = x => (prefs().unit ? `${x < 0 ? '−' : '+'}${Math.abs(x / prefs().unit).toFixed(1)} units` : '');
/** Saves a dollar amount typed on the Money page, or clears it when the field is empty. */
function amount(key, name) {
  const n = Ask.num(val(`#${key}`));
  $(`#${key}`).blur();
  setting({ [key]: n && n > 0 ? n : null });
  toast(`${name} ${n ? 'set' : 'removed'}.`);
}
function setting(patch) {
  if (S.demo) {
    Object.assign(DEMO, patch);
    draw();
    return;
  }
  S.set = { ...S.set, ...patch };
  draw();
  if (refs)
    refs.set
      .doc('main')
      .set(S.set)
      .catch(() => toast("That didn't save. Try again."));
}
async function start(was) {
  if (was && was.view) {
    view = was.view;
    range = was.range || range;
    cut = was.cut || cut;
    Object.assign(filt, was.filt || {});
    Lines.at = was.at || null;
  }
  try {
    const m = JSON.parse(localStorage.getItem('bet-tracker'));
    if (m && Array.isArray(m.bets)) {
      S.bets = m.bets;
      S.cash = m.cash || [];
      S.set = m.set || S.set;
    }
  } catch (e) {
    /* first visit */
  }
  draw();
  if (TABS.includes('lines')) Lines.load();
  if (was && was.draft) form(was.draft);
  const c = window.claude;
  if (!c) {
    S.off = 'Open this page in Claude to save bets.';
    draw();
    return;
  }
  c.use('sample')
    .then(async s => {
      if (s) Ask.start(s, await s.limits().catch(() => null));
      if ($('#sheet').hidden) draw();
      else if ($('.how')) addSheet();
    })
    .catch(() => {});
  c.use('downloads')
    .then(d => {
      DL = d;
    })
    .catch(() => {});
  Mac.start().catch(() => {});
  const wait = setTimeout(() => {
    if (!S.ready) {
      S.off = "Can't reach your saved bets yet. Still trying.";
      draw();
    }
  }, 10000);
  let db = null,
    id = null;
  try {
    const [d, u] = await Promise.all([c.use('db'), c.use('user')]);
    db = d;
    id = u ? await u.id() : null;
  } catch (e) {
    /* handled below */
  }
  if (!db || !id) {
    clearTimeout(wait);
    S.off = "Your bets can't be saved here. Sign in to Claude and open the page again.";
    draw();
    return;
  }
  const base = `data/users/${id}/lists/`,
    gone = () => {
      clearTimeout(wait);
      S.off = 'The connection to your bets was lost. Close the page and open it again.';
      draw();
    };
  refs = { bets: db.collection(base + 'bets'), cash: db.collection(base + 'cash'), set: db.collection(base + 'set') };
  const wrote = queue;
  queue = [];
  const take = (kind, s) => {
    const l = s.docs.map(d => ({ ...d.data(), id: d.id }));
    if (kind === 'set') S.set = { limit: null, ...(l.find(x => x.id === 'main') || {}) };
    else S[kind] = l.sort((a, b) => a.placed - b.placed);
    if (kind === 'bets' && !s.metadata.fromCache) {
      S.ready = true;
      S.off = '';
      clearTimeout(wait);
    }
    if (S.ready) mirror();
    if (!S.demo) draw();
  };
  for (const k of ['bets', 'cash', 'set']) refs[k].onSnapshot(s => take(k, s), gone);
  for (const [k, d] of wrote) put(k, d);
}

// ------------------------------------------------------------------ pieces
const RANGES = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
  ['all', 'All'],
];
function inRange(list) {
  if (range === 'all') return list;
  const n = new Date(),
    from =
      range === 'week'
        ? Calc.monday(Date.now())
        : range === 'month'
          ? new Date(n.getFullYear(), n.getMonth(), 1).getTime()
          : new Date(n.getFullYear(), 0, 1).getTime();
  return list.filter(b => b.placed >= from);
}
const seg = () =>
  /* HTML */ `<div class="seg" role="group" aria-label="Period">
    ${RANGES.map(([k, t]) => /* HTML */ `<button type="button" data-range="${k}" aria-pressed="${k === range}">${t}</button>`).join('')}
  </div>`;
const title = b =>
    b.legs.length
      ? esc(b.legs[0].pick || b.legs[0].event) + (b.legs.length > 1 ? ` and ${b.legs.length - 1} more` : '')
      : 'Bet',
  STATE = { push: 'push', cash: 'cashed out' };
const row = b =>
  /* HTML */ `<button type="button" class="row" data-edit="${esc(b.id)}">
    <span
      ><b>${title(b)}</b
      ><small
        >${esc(b.app)}, ${Calc.size(b).toLowerCase()},
        ${odd(b.odds)}${b.bonus ? ', bonus bet' : ''}${STATE[b.status] ? ', ' + STATE[b.status] : ''}</small
      ></span
    ><span class="amt num ${b.status === 'open' ? '' : tone(Calc.profit(b))}"
      >${b.status === 'open' ? 'Open' : Calc.profit(b) ? plus(Calc.profit(b)) : '$0'}</span
    >
  </button>`;
function slip(b) {
  return /* HTML */ `<article class="slip">
    <div class="hd">
      <span class="sub"
        >${esc(b.app)}, ${Calc.size(b).toLowerCase()},
        ${date(b.placed, { month: 'short', day: 'numeric' })}${b.bonus ? ', bonus bet' : ''}</span
      ><span class="od num">${odd(b.odds)}</span>
    </div>
    ${b.legs
      .map(
        (l, i) =>
          /* HTML */ `<div class="leg">
            <div>
              <b>${esc(l.pick || l.event)}</b
              >${l.event && l.pick ? /* HTML */ `<small>${esc(l.event)}${b.legs.length > 1 && l.odds ? ', ' + odd(l.odds) : ''}</small>` : ''}
            </div>
            <div class="yn">
              <button
                type="button"
                class="y"
                data-leg="${esc(b.id)}|${i}|won"
                aria-pressed="${l.result === 'won'}"
                aria-label="Hit: ${esc(l.pick || l.event)}"
              >
                ${icon('yes')}</button
              ><button
                type="button"
                class="n"
                data-leg="${esc(b.id)}|${i}|lost"
                aria-pressed="${l.result === 'lost'}"
                aria-label="Missed: ${esc(l.pick || l.event)}"
              >
                ${icon('no')}
              </button>
            </div>
          </div>`,
      )
      .join('')}
    <div class="tear">
      <b class="num">${money(b.stake)} pays ${money(Calc.pays(b))}</b
      ><span class="acts"
        >${b.legs.length > 1 ? /* HTML */ `<button type="button" class="btn s l" data-allhit="${esc(b.id)}">All hit</button>` : ''}<button
          type="button"
          class="btn s l"
          data-exit="${esc(b.id)}"
        >
          Cash out?</button
        ><button type="button" class="btn s l" data-edit="${esc(b.id)}">Edit</button></span
      >
    </div>
  </article>`;
}
function bars(groups, order) {
  const g = groups.sort(order || ((a, b) => b.profit - a.profit)),
    top = Math.max(1, ...g.map(x => Math.abs(x.profit)));
  if (!g.length) return '<p class="sub">Nothing settled yet.</p>';
  return g
    .map(x => {
      const w = (50 * Math.abs(x.profit)) / top;
      return /* HTML */ `<div class="nb">
        <b>${esc(x.key)}</b><span class="amt num ${tone(x.profit)}">${plus(x.profit) || '$0'}</span
        ><i aria-hidden="true"
          ><span
            style="width:${w}%;${x.profit >= 0 ? 'left:50%;background:var(--up)' : `left:${50 - w}%;background:var(--down)`}"
          ></span></i
        ><small
          >${x.won} won, ${x.lost}
          lost${x.push ? `, ${x.push} pushed or cashed out` : ''}${x.staked ? `. ${per(x.roi)}` : ''}</small
        >
      </div>`;
    })
    .join('');
}
const coin = r => {
    const c = Math.round(100 * Math.abs(r));
    return c < 100 ? c + '¢' : '$' + (c / 100).toFixed(2);
  },
  per = r =>
    Math.abs(r) < 0.005
      ? 'About even'
      : r <= -0.995
        ? 'All of it lost'
        : `${coin(r)} ${r > 0 ? 'made' : 'lost'} per $1`;
const pct = r => (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(Math.round(100 * r)) + '%';
const status = () =>
  S.demo
    ? '<div class="say"><p><b>These are example bets.</b> Nothing you change here is saved.</p><p><button type="button" class="btn s" data-act="demo">Close the examples</button></p></div>'
    : S.off
      ? /* HTML */ `<div class="say"><p>${esc(S.off)}</p></div>`
      : '';

/** The court from above. The net is even: every settled bet moves the ball toward your side or theirs. */
function court(svg, list) {
  const W = svg.clientWidth || 360,
    H = Math.round(Math.min(300, Math.max(232, W * 0.56))),
    L = 6,
    R = W - 6,
    T = 10,
    B = H - 26,
    pts = [0];
  for (const b of list) pts.push(Calc.cents(pts[pts.length - 1] + Calc.profit(b)));
  const U = Math.max(0, ...pts),
    D = Math.max(0, -Math.min(...pts)),
    hi = B - T,
    N = U + D ? Math.max(T + 0.24 * hi, Math.min(B - 0.24 * hi, T + 32 + (U * (hi - 66)) / (U + D))) : T + hi / 2,
    k = Math.min(U ? (N - T - 32) / U : 1e9, D ? (B - N - 34) / D : 1e9),
    y = v => N - v * (k > 1e8 ? 0 : k),
    x0 = L + (R - L) * 0.09,
    x1 = R - (R - L) * 0.09,
    x = i => (pts.length < 2 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (pts.length - 1));
  const ln = (a, b, c, d) =>
      /* HTML */ `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="#fff" stroke-opacity=".62" stroke-width="2" />`,
    s1 = T + (N - T) * 0.46,
    s2 = B - (B - N) * 0.46,
    t = (X, Y, w, a = 'start') =>
      /* HTML */ `<text
        x="${X}"
        y="${Y}"
        text-anchor="${a}"
        fill="#fff"
        font-size="15"
        font-weight="600"
        font-family="var(--text)"
        >${w}</text
      >`,
    e = pts.length - 1,
    bx = x(e),
    by = y(pts[e]);
  const trace = pts.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('height', H);
  svg.innerHTML = /* HTML */ `<rect
      x="${L}"
      y="${T}"
      width="${R - L}"
      height="${B - T}"
      fill="var(--court)"
      stroke="#fff"
      stroke-opacity=".62"
      stroke-width="2"
    />${ln(x0, T, x0, B)}${ln(x1, T, x1, B)}${ln(x0, s1, x1, s1)}${ln(x0, s2, x1, s2)}${ln(W / 2, s1, W / 2, s2)}<path
      d="M0 ${N + 3}H${W}"
      stroke="#04101f"
      stroke-opacity=".28"
      stroke-width="7"
    /><path d="M0 ${N}H${W}" stroke="#fff" stroke-width="4" />
    ${pts.length > 1 ? /* HTML */ `<path d="M${trace}" fill="none" stroke="#dff24a" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round" />` : ''}<g
      id="ballm"
      transform="translate(${bx} ${by})"
      ><ellipse cx="3" cy="4" rx="9" ry="9" fill="#04101f" fill-opacity=".3" /><circle r="9" fill="#dff24a" /><path
        d="M-6.500 -6c3.500 3.500 3.500 8.500 0 12M6.500 -6c-3.500 3.500 -3.500 8.500 0 12"
        fill="none"
        stroke="#fff"
        stroke-width="1.700" /></g
    >${list.length ? t(L, H - 6, date(list[0].placed, { month: 'short', day: 'numeric' })) + t(R, H - 6, date(list[list.length - 1].placed, { month: 'short', day: 'numeric' }), 'end') : ''}`;
  const tag = (i, up) => {
    const v = pts[i],
      X = Math.max(x0 + 22, Math.min(x1 - 26, x(i))),
      Y = y(v) + (up ? -11 : 23);
    if (i !== e && i)
      svg.insertAdjacentHTML(
        'beforeend',
        /* HTML */ `<text
          x="${X}"
          y="${Y}"
          text-anchor="middle"
          fill="#fff"
          font-size="15"
          font-weight="600"
          font-family="var(--text)"
          paint-order="stroke"
          stroke="var(--court)"
          stroke-width="5"
          >${plus(Math.round(v))}</text
        >`,
      );
  };
  if (U) tag(pts.indexOf(U), true);
  if (D) tag(pts.indexOf(-D), false);
  const at = ev => {
      const q = svg.getBoundingClientRect(),
        i = Math.max(0, Math.min(e, Math.round(((ev.clientX - q.left - x0) / (x1 - x0)) * e)));
      $('#ballm').setAttribute('transform', `translate(${x(i)} ${y(pts[i])})`);
      const b = list[i - 1];
      $('#tip').textContent = b
        ? `${date(b.placed, { month: 'short', day: 'numeric' })}: ${plus(Calc.profit(b)) || '$0'}, total ${plus(pts[i]) || '$0'}. ${picked(b)}`
        : 'Where you started';
    },
    rest = () => {
      $('#ballm').setAttribute('transform', `translate(${bx} ${by})`);
      $('#tip').textContent = TIP;
    };
  if (e) {
    svg.onpointermove = at;
    svg.onpointerdown = at;
    svg.onpointerleave = rest;
  }
}
const TIP = "Above the net you're up. Slide to see each bet.";
/** A bet in a few words: its first pick, "and 2 more" for a parlay. */
const picked = b =>
  b.legs.length
    ? (b.legs[0].pick || b.legs[0].event) + (b.legs.length > 1 ? ` and ${b.legs.length - 1} more` : '')
    : '';

// ------------------------------------------------------------------ the four views
function week() {
  const l = prefs().limit,
    from = Calc.monday(Date.now()),
    used = Calc.cents(
      all()
        .filter(b => b.placed >= from && !b.bonus)
        .reduce((s, b) => s + b.stake, 0),
    );
  return { limit: l, used, left: l ? Calc.cents(l - used) : null };
}
function limitBar() {
  const w = week();
  return w.limit
    ? /* HTML */ `<h2>This week</h2>
        <p>
          ${money(w.used)} of your ${money(w.limit)} limit.
          ${w.left >= 0 ? `${money(w.left)} left until Monday.` : /* HTML */ `<span class="warn">${money(w.left)} over.</span>`}
        </p>
        <div class="meter" aria-hidden="true">
          <i class="${w.left < 0 ? 'over' : ''}" style="width:${Math.min(100, (100 * w.used) / w.limit)}%"></i>
        </div>`
    : '';
}
function home() {
  const list = inRange(closed()),
    s = Calc.sum(list),
    o = openBets(),
    none = !all().length,
    risk = Calc.cents(o.filter(b => !b.bonus).reduce((t, b) => t + b.stake, 0)),
    big = plus(s.profit) || '$0';
  return /* HTML */ `<section class="court">
      <div class="wrap hero">
        <div>
          <div class="top">
            <h1>Bet tracker</h1>
            ${none ? '' : seg()}
          </div>
          ${
            none
              ? '<p class="big num">$0</p><p class="rec">No bets in here yet. Tap the ball to add your first one.</p>'
              : /* HTML */ `<p class="big num" ${big.length > 8 ? ' style="font-size:58px"' : ''}>${big}</p>
                  <p class="rec num">
                    ${s.n ? `${s.won} won, ${s.lost} lost${s.push ? `, ${s.push} other` : ''}. ${s.staked ? `${pct(s.roi)} on ${money(s.staked)} staked.` : ''}` : 'Nothing settled in this period.'}
                  </p>`
          }
        </div>
        <div>
          <svg id="chart" role="img" aria-label="${none ? 'An empty court' : `Profit over time, now ${big}`}"></svg
          >${none ? '' : /* HTML */ `<p id="tip">${list.length ? TIP : ''}</p>`}
        </div>
      </div>
    </section>
    <div class="wrap">
      ${status()}${
        Mac.state === 'available' || Mac.state === 'installed'
          ? /* HTML */ `<div class="say">
              <p>
                ${Mac.state === 'available' ? 'You can have this as its own app on this computer, with its own icon.' : 'This computer has the app.'}
              </p>
              <p>
                <button type="button" class="btn s" data-act="install">
                  ${Mac.state === 'available' ? 'Install the app' : 'Open the app'}
                </button>
              </p>
            </div>`
          : ''
      }${
        none && !S.demo
          ? /* HTML */ `<div class="say">
              <p>
                ${ALONE ? 'Your bets are kept on this phone only.' : 'Send Claude a screenshot of any slip in the chat and it shows up here by itself.'}
              </p>
              <p><button type="button" class="btn s" data-act="demo">Look around with example bets</button></p>
            </div>`
          : ''
      }${limitBar()}
      <div class="duo">
        <section>
          ${
            o.length
              ? /* HTML */ `<h2>Open${o.length > 1 ? `, ${o.length} slips` : ''}</h2>
                  <p class="sub num">
                    ${money(risk)} riding on ${o.length > 1 ? 'them' : 'it'},
                    ${money(Calc.cents(o.reduce((t, b) => t + Calc.pays(b), 0)))} back if
                    ${o.length > 1 ? 'they all hit' : 'it hits'}. Tap the check or the cross as legs finish.
                  </p>
                  ${Ask.search && o.some(b => b.placed < Date.now() - 54e5) ? '<p><button type="button" class="btn s l" data-act="results">Look up results for me</button></p>' : ''}${o.map(slip).join('')}`
              : none
                ? ''
                : '<h2>Open</h2><p class="sub">Nothing open right now.</p>'
          }
        </section>
        <section>
          ${
            closed().length
              ? /* HTML */ `<h2>Last settled</h2>
                  ${closed().slice(-6).reverse().map(row).join('')}
                  <p><button type="button" class="btn l wide" data-go="bets">See all bets</button></p>`
              : ''
          }${purse()}
        </section>
      </div>
    </div>`;
}
function purse() {
  const b = balances().filter(x => x.moves),
    t = Calc.cents(b.reduce((a, x) => a + x.now, 0));
  return /* HTML */ `<div class="purse">
    <h2>Money</h2>
    <button type="button" class="row" data-go="money">
      <span
        ><b>${b.length ? `${t < 0 ? '−' : ''}${money(t)} in your apps` : 'Balances and weekly limit'}</b
        ><small
          >${b.length ? b.map(x => `${esc(x.app)} ${x.now < 0 ? '−' : ''}${money(x.now)}`).join(', ') : "What's in each app, year totals, download"}</small
        ></span
      ><span class="amt" aria-hidden="true">›</span>
    </button>
  </div>`;
}
function betsView() {
  const used = k => [...new Set(all().flatMap(k))].sort(),
    q = filt.q.toLowerCase(),
    list = all()
      .filter(
        b =>
          (filt.st === 'all' || (filt.st === 'other' ? ['push', 'cash'].includes(b.status) : b.status === filt.st)) &&
          (filt.app === 'all' || b.app === filt.app) &&
          (filt.sport === 'all' || b.legs.some(l => l.sport === filt.sport)) &&
          (!q || [b.app, b.note, ...b.legs.flatMap(l => [l.pick, l.event])].join(' ').toLowerCase().includes(q)),
      )
      .sort((a, b) => b.placed - a.placed),
    days = new Map();
  for (const b of list.slice(0, filt.n)) {
    const d = Calc.day(b.placed);
    if (!days.has(d)) days.set(d, []);
    days.get(d).push(b);
  }
  const s = Calc.sum(list);
  return /* HTML */ `<div class="wrap page">
    <h1>Bets</h1>
    ${status()}<label
      ><span class="sub">Search a player, team or note</span
      ><input id="q" type="search" value="${esc(filt.q)}" autocomplete="off"
    /></label>
    <div class="chips" role="group" aria-label="Status">
      ${[
        ['all', 'All'],
        ['open', 'Open'],
        ['won', 'Won'],
        ['lost', 'Lost'],
        ['other', 'Other'],
      ]
        .map(
          ([k, t]) => /* HTML */ `<button type="button" data-st="${k}" aria-pressed="${k === filt.st}">${t}</button>`,
        )
        .join('')}
    </div>
    <div class="f2">
      <select id="fapp" aria-label="App">
        <option value="all">Every app</option>
        ${used(b => [b.app])
          .map(a => /* HTML */ `<option ${a === filt.app ? 'selected' : ''}>${esc(a)}</option>`)
          .join('')}</select
      ><select id="fsport" aria-label="Sport">
        <option value="all">Every sport</option>
        ${used(b => b.legs.map(l => l.sport))
          .map(a => /* HTML */ `<option ${a === filt.sport ? 'selected' : ''}>${esc(a)}</option>`)
          .join('')}
      </select>
    </div>
    <p class="sub num">${many(list.length, 'bet')}${s.n ? `, ${plus(s.profit) || '$0'}` : ''}</p>
    ${
      [...days]
        .map(([, l]) => {
          const p = Calc.sum(l).profit;
          return /* HTML */ `<div class="dayh">
              <span>${date(l[0].placed)}</span><span class="num ${tone(p)}">${p && l.length > 1 ? plus(p) : ''}</span>
            </div>
            ${l.map(row).join('')}`;
        })
        .join('') || '<p>No bets match.</p>'
    }${list.length > filt.n ? '<p><button type="button" class="btn l wide" data-act="more">Show more</button></p>' : ''}
  </div>`;
}
function calendar() {
  const n = month || new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    m = new Map();
  for (const b of closed()) {
    const d = Calc.day(b.placed);
    m.set(d, Calc.cents((m.get(d) || 0) + Calc.profit(b)));
  }
  const first = (n.getDay() + 6) % 7,
    last = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate(),
    sum = [...m].filter(([d]) => d.startsWith(Calc.day(n.getTime()).slice(0, 7))).reduce((s, [, v]) => s + v, 0);
  return /* HTML */ `<div class="calh">
      <button type="button" data-mo="-1" aria-label="Month before">‹</button>
      <h3>
        ${date(n.getTime(), { month: 'long', year: 'numeric' })}
        <span class="num ${tone(sum)}">${sum ? plus(Calc.cents(sum)) : ''}</span>
      </h3>
      <button type="button" data-mo="1" aria-label="Month after">›</button>
    </div>
    <div class="cal">
      ${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => /* HTML */ `<span>${d}</span>`).join('')}${'<span></span>'.repeat(first)}${Array.from(
        { length: last },
        (_, i) => {
          const d = Calc.day(new Date(n.getFullYear(), n.getMonth(), i + 1).getTime()),
            v = m.get(d);
          return /* HTML */ `<button
            type="button"
            data-day="${d}"
            class="${v > 0 ? 'u' : v < 0 ? 'w' : ''}"
            ${v === undefined ? ' disabled' : ''}
            aria-label="${date(new Date(n.getFullYear(), n.getMonth(), i + 1).getTime())}${v === undefined ? '' : ', ' + (plus(v) || '$0')}"
          >
            ${i + 1}${v === undefined ? '' : /* HTML */ `<b class="num ${tone(v)}">${v ? (v > 0 ? '+' : '−') + Math.round(Math.abs(v)) : '0'}</b>`}
          </button>`;
        },
      ).join('')}
    </div>`;
}
function headline(list) {
  const s = Calc.sum(list),
    out = [],
    g = Calc.group(list, Calc.size),
    single = g.find(x => x.key === 'Single'),
    par = Calc.sum(list.filter(b => b.legs.length > 1)),
    sp = Calc.group(list, Calc.sportOf)
      .filter(x => x.n >= 3)
      .sort((a, b) => b.profit - a.profit);
  if (!s.n) return '';
  if (sp.length > 1 && sp[0].profit > 0 && sp[sp.length - 1].profit < 0)
    out.push(
      `${sp[0].key} makes you money (${plus(sp[0].profit)}). ${sp[sp.length - 1].key} costs you (${plus(sp[sp.length - 1].profit)}).`,
    );
  if (single && par.n >= 3 && Math.sign(single.profit) !== Math.sign(par.profit) && single.profit && par.profit)
    out.push(
      single.profit > 0
        ? `Singles are up ${money(single.profit)}, parlays are down ${money(par.profit)}.`
        : `Parlays are up ${money(par.profit)}, singles are down ${money(single.profit)}.`,
    );
  const dec = s.won + s.lost;
  if (dec >= 5)
    out.push(
      `To break even at your prices you needed about ${s.need.toFixed(1)} wins out of ${dec}. You have ${s.won}.`,
    );
  if (s.n < 30) out.push(`Only ${many(s.n, 'settled bet')} so far, so don't read too much into any of it yet.`);
  return /* HTML */ `<div class="say">${out.map(x => /* HTML */ `<p>${esc(x)}</p>`).join('')}</div>`;
}
const CUT = [
    ['sport', 'Sport'],
    ['size', 'Singles and parlays'],
    ['app', 'App'],
    ['price', 'Odds'],
    ['kind', 'Kind'],
    ['day', 'Day'],
    ['by', 'Whose pick'],
  ],
  WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  SZ = ['Single', '2 legs', '3 legs', '4 legs', '5 legs or more'],
  RG = Calc.RANGE.map(x => x[2]);
let cut = 'sport';
function split(list) {
  const by = {
      sport: Calc.sportOf,
      size: Calc.size,
      app: b => b.app,
      price: Calc.oddsOf,
      kind: Calc.kindOf,
      day: b => WD[(new Date(b.placed).getDay() + 6) % 7],
      by: b => BY[b.by || 'me'],
    }[cut],
    order = { size: SZ, price: RG, day: WD }[cut];
  return bars(Calc.group(list, by), order && ((a, b) => order.indexOf(a.key) - order.indexOf(b.key)));
}
function called(list) {
  const c = list.filter(b => b.chance && (b.status === 'won' || b.status === 'lost'));
  if (c.length < 3) return '';
  const G = [
      [1, 49, 'Under 50%'],
      [50, 59, '50 to 59%'],
      [60, 69, '60 to 69%'],
      [70, 79, '70 to 79%'],
      [80, 99, '80% or more'],
    ],
    hit = l => l.filter(b => b.status === 'won').length,
    avg = l => Math.round(l.reduce((s, b) => s + b.chance, 0) / l.length);
  const own = c.filter(b => !b.bonus),
    ev = Calc.cents(own.reduce((s, b) => s + b.stake * ((b.chance / 100) * Calc.dec(b.odds) - 1), 0));
  return /* HTML */ `<h2>Do the chances hold up?</h2>
    <p>
      Said ${avg(c)}% on average, won ${Math.round((100 * hit(c)) / c.length)}% of ${c.length}. If the chances were
      right you'd expect ${plus(ev) || '$0'}, you got ${plus(Calc.sum(own).profit) || '$0'}.
    </p>
    ${G.map(([a, z, t]) => {
      const l = c.filter(b => b.chance >= a && b.chance <= z),
        h = l.length ? Math.round((100 * hit(l)) / l.length) : 0;
      return l.length
        ? /* HTML */ `<div class="nb">
            <b>${t}</b><span class="amt num">${h}% won</span
            ><i class="ch" aria-hidden="true"
              ><span style="left:0;width:${h}%;background:var(--court)"></span><u style="left:${avg(l)}%"></u></i
            ><small>${hit(l)} of ${l.length}. The mark is what was said, ${avg(l)}%.</small>
          </div>`
        : '';
    }).join('')}`;
}
function stats() {
  const list = inRange(closed()),
    s = Calc.sum(list),
    p = Calc.parlays(list),
    r = Calc.runs(list),
    best = list.reduce((m, b) => (!m || Calc.profit(b) > Calc.profit(m) ? b : m), null),
    bon = list.filter(b => b.bonus),
    clv = Calc.beat(list),
    cash = list.filter(b => !b.bonus);
  return /* HTML */ `<div class="wrap page">
    <div class="top" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <h1>Stats</h1>
      <div style="background:var(--out);color:#fff;border-radius:99px">${seg()}</div>
    </div>
    ${status()}${s.n ? '' : '<p>Nothing settled in this period. Once a few bets are in, this shows where you win and where you lose.</p>'}${
      s.n
        ? /* HTML */ `${headline(list)}
            <div class="two">
              <div>
                <small>${prefs().unit ? `Profit, ${units(s.profit)}` : 'Profit'}</small
                ><b class="num ${tone(s.profit)}">${plus(s.profit) || '$0'}</b>
              </div>
              <div>
                <small>${s.roi < 0 ? 'Lost' : 'Made'} per $1 staked</small
                ><b class="num ${tone(s.roi)}">${coin(s.roi)}</b>
              </div>
              <div>
                <small>Average stake</small
                ><b class="num">${cash.length ? money(Calc.cents(s.staked / cash.length)) : '$0'}</b>
              </div>
              <div>
                <small>Best win</small
                ><b class="num">${best && Calc.profit(best) > 0 ? plus(Calc.profit(best)) : 'None'}</b>
              </div>
              <div><small>Longest winning run</small><b class="num">${r.best}</b></div>
              <div><small>Longest losing run</small><b class="num">${r.worst}</b></div>
            </div>
            <h2>Where it comes from</h2>
            <div class="chips" role="group" aria-label="Split by">
              ${CUT.filter(c => c[0] !== 'by' || list.some(b => (b.by || 'me') !== 'me'))
                .map(
                  ([k, t]) =>
                    /* HTML */ `<button type="button" data-cut="${k}" aria-pressed="${k === cut}">${t}</button>`,
                )
                .join('')}
            </div>
            ${split(list)}
            ${called(list)}${
              p.n
                ? /* HTML */ `<h2>What your parlays do</h2>
                    <div class="two">
                      <div>
                        <small>Legs that hit</small
                        ><b class="num">${p.legs ? Math.round((100 * p.hit) / p.legs) + '%' : 'None yet'}</b>
                      </div>
                      <div><small>Slips that won</small><b class="num">${p.won} of ${p.n}</b></div>
                      <div><small>Lost by one leg</small><b class="num">${p.byOne} of ${p.lost}</b></div>
                    </div>
                    ${
                      p.sank.size
                        ? /* HTML */ `<p>
                            The one leg that missed:
                            ${[...p.sank]
                              .sort((a, b) => b[1] - a[1])
                              .map(([k, v]) => `${esc(k)} ${v}`)
                              .join(', ')}.
                          </p>`
                        : ''
                    }${
                      p.sameN >= 3
                        ? /* HTML */ `<div class="say">
                            <p>
                              Same picks, same money, but each leg as its own bet:
                              <b class="num">${plus(p.same) || '$0'}</b>. As parlays:
                              <b class="num">${plus(p.real) || '$0'}</b>.
                            </p>
                            <p class="sub">From the ${p.sameN} parlays where every leg has a price.</p>
                          </div>`
                        : ''
                    }`
                : ''
            }
            ${
              bon.length
                ? /* HTML */ `<h2>Bonus bets</h2>
                    <p>
                      ${many(bon.length, 'bonus bet')} worth ${money(bon.reduce((t, b) => t + b.stake, 0))} turned into
                      <b class="num">${money(Calc.sum(bon).profit)}</b> of real money.
                    </p>`
                : ''
            }${
              clv.n
                ? /* HTML */ `<h2>Against the closing price</h2>
                    <p>
                      You got a better price than the last one on ${clv.better} of ${clv.n} bets, ${pct(clv.by)} on
                      average. Staying above zero here is the best sign a bettor has.
                    </p>`
                : ''
            }
            <h2>Calendar</h2>
            ${calendar()}`
        : ''
    }${
      Ask.on && s.n
        ? /* HTML */ `<h2>Ask about your bets</h2>
            <label
              ><span class="sub">For example: am I better at favorites or underdogs?</span
              ><textarea id="ask" rows="2"></textarea>
            </label>
            <p><button type="button" class="btn" data-act="ask">Ask Claude</button></p>
            <div id="answer" aria-live="polite">
              ${asked ? /* HTML */ `<div class="say"><p style="white-space:pre-wrap">${esc(asked)}</p></div>` : ''}
            </div>`
        : ''
    }
  </div>`;
}
function balances() {
  const m = new Map(),
    g = a => {
      if (!m.has(a)) m.set(a, { app: a, put: 0, out: 0, adj: 0, profit: 0, open: 0, moves: 0 });
      return m.get(a);
    };
  for (const c of store.cash()) {
    const x = g(c.app);
    x.moves++;
    if (c.kind === 'in') x.put += c.amount;
    else if (c.kind === 'out') x.out += c.amount;
    else x.adj += c.amount;
  }
  for (const b of all()) {
    const x = g(b.app);
    if (b.status === 'open') x.open += b.bonus ? 0 : b.stake;
    else x.profit += Calc.profit(b);
  }
  return [...m.values()]
    .map(x => ({ ...x, now: Calc.cents(x.put - x.out + x.adj + x.profit - x.open) }))
    .sort((a, b) => b.moves - a.moves || b.now - a.now);
}
const appOptions = sel => {
  const seen = [
      ...new Set(
        all()
          .slice()
          .reverse()
          .map(b => b.app)
          .concat(store.cash().map(c => c.app)),
      ),
    ],
    l = [...new Set([...seen, ...APPS])].filter(a => a !== 'Other');
  return (
    l.map(a => /* HTML */ `<option ${a === sel ? 'selected' : ''}>${esc(a)}</option>`).join('') +
    /* HTML */ `<option value="Other" ${sel === 'Other' ? ' selected' : ''}>Another app</option>`
  );
};
/** One sportsbook on the Money page: what is in it now, or the profit from bets while no deposit is on file. */
function wallet(x) {
  const profit = plus(Calc.cents(x.profit)) || '$0',
    shown = x.moves ? (x.now < 0 ? '−' : '') + money(x.now) : profit,
    detail = x.moves
      ? `Put in ${money(x.put)}, took out ${money(x.out)}, bets ${profit}${x.open ? `, ${money(x.open)} on open bets` : ''}`
      : 'Profit from bets. Add what you put in to see your balance.';
  return /* HTML */ `<div class="nb">
    <b>${esc(x.app)}</b><span class="amt num">${shown}</span><small>${detail}</small>
  </div>`;
}
function moneyView() {
  const b = balances(),
    w = week(),
    yrs = Calc.group(closed(), x => String(new Date(x.placed).getFullYear())).sort((x, y) => y.key - x.key),
    K = { in: 'Put in', out: 'Took out', adj: 'Balance corrected' };
  return /* HTML */ `<div class="wrap page">
    <h1>Money</h1>
    ${status()}
    <h2>In your apps</h2>
    ${b.map(wallet).join('') || '<p class="sub">Add a bet or a deposit and your apps show up here.</p>'}
    <p><button type="button" class="btn" data-act="cash">Add a deposit or withdrawal</button></p>
    ${
      store.cash().length
        ? /* HTML */ `<h3 style="margin:24px 0 8px">Deposits and withdrawals</h3>
            ${store
              .cash()
              .slice()
              .reverse()
              .map(
                c =>
                  /* HTML */ `<div class="row">
                    <span
                      ><b>${K[c.kind]}, ${esc(c.app)}</b
                      ><small>${date(c.placed, { month: 'short', day: 'numeric', year: 'numeric' })}</small></span
                    ><span style="display:flex;align-items:center;gap:8px"
                      ><span class="amt num">${c.kind === 'adj' ? plus(c.amount) : money(c.amount)}</span
                      ><button type="button" class="btn s d" data-delcash="${esc(c.id)}" aria-label="Delete this one">
                        Delete
                      </button></span
                    >
                  </div>`,
              )
              .join('')}`
        : ''
    }
    <h2>Weekly limit</h2>
    <p>
      Set what you're fine with staking from Monday to Sunday. The tracker shows how much is left and tells you before a
      bet goes over.
    </p>
    ${w.limit ? /* HTML */ `<p class="num">${money(w.used)} used of ${money(w.limit)}.</p>` : ''}
    <div class="f2">
      <input
        id="limit"
        inputmode="decimal"
        aria-label="Weekly limit in dollars"
        placeholder="$100"
        value="${w.limit || ''}"
      /><button type="button" class="btn" data-act="limit">${w.limit ? 'Change' : 'Set limit'}</button>
    </div>
    <p class="sub">If it stops being fun: 1-800-GAMBLER, free, day and night.</p>
    <h2>Unit size</h2>
    <p>
      Counting in units makes results comparable whatever the stakes were. Set yours and Stats shows your profit in
      units too.
    </p>
    <div class="f2">
      <input
        id="unit"
        inputmode="decimal"
        aria-label="One unit in dollars"
        placeholder="$10"
        value="${prefs().unit || ''}"
      /><button type="button" class="btn" data-act="unit">${prefs().unit ? 'Change' : 'Set unit'}</button>
    </div>
    <h2>Year totals</h2>
    ${
      yrs.length
        ? yrs
            .map(y => {
              const up = y.list.reduce((t, x) => t + Math.max(0, Calc.profit(x)), 0),
                dn = y.list.reduce((t, x) => t + Math.min(0, Calc.profit(x)), 0);
              return /* HTML */ `<div class="nb">
                <b>${y.key}</b><span class="amt num ${tone(y.profit)}">${plus(y.profit) || '$0'}</span
                ><small>Won ${money(Calc.cents(up))}, lost ${money(Calc.cents(dn))}, ${many(y.n, 'bet')}</small>
              </div>`;
            })
            .join('')
        : '<p class="sub">Nothing settled yet.</p>'
    }
    <p class="sub">Handy at tax time, but the statements from the apps are what counts.</p>
    <p><button type="button" class="btn l" data-act="csv">Download all bets as a spreadsheet</button></p>
    <p><button type="button" class="btn l" data-act="backup">Save a backup of everything</button></p>
    <p><button type="button" class="btn l" data-act="restore">Restore from a backup</button></p>
    <p>
      <button type="button" class="btn l" data-act="demo">
        ${S.demo ? 'Close the examples' : 'Look around with example bets'}
      </button>
    </p>
  </div>`;
}
function draw(top) {
  const a = document.activeElement;
  if (!top && a && $('#main').contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
    late = true;
    return;
  }
  late = false;
  if (!$('#nav').firstChild)
    $('#nav').innerHTML = [
      ['home', 'Home'],
      ['lines', 'Research'],
      ['bets', 'Bets'],
      ['stats', 'Stats'],
      ['money', 'Money'],
    ]
      .filter(x => TABS.includes(x[0]))
      .toSpliced(2, 0, ...(TRACKS ? [null] : [])) // the ball to add a bet sits after the first two tabs
      .map(x =>
        x
          ? /* HTML */ `<button type="button" data-go="${x[0]}">${icon(x[0])}${x[1]}</button>`
          : /* HTML */ `<button type="button" class="plus" data-act="add" aria-label="Add a bet">
              ${BALL}<span>Add a bet</span>
            </button>`,
      )
      .join('');
  $('nav').hidden = TABS.length < 2; // one screen needs no tab bar
  for (const b of $('#nav').children)
    if (b.dataset.go === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  const key = a && $('#main').contains(a) && a.tagName === 'BUTTON' ? Object.entries(a.dataset)[0] : null;
  $('#main').innerHTML = { home, lines: Research.html, bets: betsView, stats, money: moneyView }[view]();
  Lines.panel();
  Research.settle($('#main'));
  if (!S.demo) Mac.open(openBets().length);
  const c = $('#chart');
  if (c) court(c, inRange(closed()));
  if (top) scrollTo(0, 0);
  else if (key) {
    const e = [...$('#main').querySelectorAll('button')].find(x => x.dataset[key[0]] === key[1]);
    if (e) e.focus({ preventScroll: true });
  }
}
let bye = 0;
function toast(t, undo) {
  const e = $('#toast');
  e.innerHTML = /* HTML */ `<span>${esc(t)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  e.hidden = false;
  clearTimeout(bye);
  bye = setTimeout(
    () => {
      e.hidden = true;
    },
    undo ? 7000 : 4500,
  );
  const b = e.querySelector('button');
  if (b)
    b.onclick = () => {
      e.hidden = true;
      undo();
    };
}
function mark(id, legs, extra) {
  const old = all().find(b => b.id === id);
  if (!old) return;
  const st = Calc.fromLegs(legs),
    next = { ...old, legs, status: st, updated: Date.now(), ...extra };
  put('bets', next);
  if (st !== 'open')
    toast(
      st === 'won'
        ? `Won ${plus(Calc.profit(next))}.`
        : st === 'lost'
          ? `Lost${old.bonus ? ', but it was a bonus bet' : ' ' + money(old.stake)}.`
          : 'Push, stake back.',
      () => put('bets', old),
    );
}

// ------------------------------------------------------------------ sheets
let back = null;
function sheet(html) {
  const e = $('#sheet');
  if (e.hidden) back = document.activeElement;
  e.innerHTML = /* HTML */ `<div class="wrap">${html}</div>`;
  e.hidden = false;
  e.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  $('#main').inert = $('nav').inert = true;
  const f = e.querySelector('h1');
  if (f) {
    f.tabIndex = -1;
    f.focus({ preventScroll: true });
  }
}
function shut() {
  $('#sheet').hidden = true;
  $('#sheet').innerHTML = '';
  document.body.style.overflow = '';
  $('#main').inert = $('nav').inert = false;
  draft = null;
  if (late) draw();
  if (back && back.isConnected) back.focus({ preventScroll: true });
}
const head = (t, x = 'Cancel') =>
  /* HTML */ `<div class="x">
    <h1 id="st">${esc(t)}</h1>
    <button type="button" data-act="shut">${x}</button>
  </div>`;
let draft = null,
  found = null;
function addSheet() {
  sheet(
    /* HTML */ `${head('Add a bet')}
      <div class="how">
        ${
          Ask.photos
            ? /* HTML */ `<label
                >${icon('photo')}<span
                  ><b>From a screenshot</b
                  ><small>Pick one or more slips, settled ones too. Claude reads them, you check them.</small></span
                ><input type="file" id="pics" accept="image/*" multiple
              /></label>`
            : ''
        }${
          Ask.on
            ? /* HTML */ `<button type="button" data-act="type">
                ${icon('text')}<span
                  ><b>Say it or type it</b
                  ><small>"10 on Alcaraz and Sabalenka, plus 120, BetMGM." Use the mic on your keyboard.</small></span
                >
              </button>`
            : ''
        }<button type="button" data-act="form">
          ${icon('hand')}<span><b>Fill it in</b><small>Stake, odds and picks.</small></span>
        </button>
      </div>
      ${Ask.photos ? '<p class="sub roomy">On a computer you can also drop a screenshot on this window or paste it.</p>' : ALONE ? '' : '<p class="sub">Or send Claude a screenshot in the chat and it goes in for you.</p>'}`,
  );
}
const BY = { me: 'Mine', claude: "Claude's", other: "Someone else's" };
const local = ms => {
    const d = new Date(ms);
    return `${Calc.day(ms)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  },
  blankLeg = s => ({ pick: '', event: '', sport: s || 'Tennis', kind: 'win', odds: null, result: 'open' }),
  RESULT = [
    ['open', 'Not finished'],
    ['won', 'Hit'],
    ['lost', 'Missed'],
    ['push', 'Push'],
  ],
  STATUS = [
    ['open', 'Open'],
    ['won', 'Won'],
    ['lost', 'Lost'],
    ['push', 'Push'],
    ['cash', 'Cashed out'],
  ];
function form(bet, from) {
  const last = all()[all().length - 1];
  draft = {
    from: from || null,
    isNew: !bet || !bet.id,
    touched: false,
    b: bet
      ? JSON.parse(JSON.stringify(bet))
      : {
          placed: null,
          app: last ? last.app : 'BetMGM',
          stake: null,
          odds: null,
          status: 'open',
          paid: null,
          bonus: false,
          live: false,
          boost: '',
          note: '',
          close: null,
          by: 'me',
          chance: null,
          legs: [blankLeg(last && last.legs[0] ? last.legs[0].sport : '')],
        },
  };
  if (!draft.b.legs.length) draft.b.legs.push(blankLeg());
  paint();
}
const opt = (l, v) =>
  l
    .map(x =>
      Array.isArray(x)
        ? /* HTML */ `<option value="${x[0]}" ${x[0] === v ? ' selected' : ''}>${x[1]}</option>`
        : /* HTML */ `<option ${x === v ? 'selected' : ''}>${x}</option>`,
    )
    .join('');
function paint() {
  const b = draft.b,
    known = APPS.includes(b.app) || all().some(x => x.app === b.app),
    y = $('#sheet').scrollTop;
  sheet(
    /* HTML */ `${head(draft.from ? 'Check this one' : draft.isNew ? 'Add a bet' : 'Edit bet', draft.from ? 'Back' : 'Cancel')}
      <form id="bet" novalidate>
        <label
          ><span>App</span
          ><select id="f-app">
            ${appOptions(known ? b.app : 'Other')}
          </select></label
        ><label id="other" ${known && b.app !== 'Other' ? 'hidden' : ''}
          ><span>Which one?</span
          ><input
            id="f-other"
            value="${esc(known && b.app !== 'Other' ? '' : b.app === 'Other' ? '' : b.app)}"
            autocomplete="off"
        /></label>
        <div class="f3">
          <label
            ><span>Stake</span
            ><input
              id="f-stake"
              inputmode="decimal"
              placeholder="$10"
              value="${b.stake ?? ''}"
              autocomplete="off" /></label
          ><label
            ><span>Odds</span
            ><input
              id="f-odds"
              placeholder="+150"
              value="${b.odds === null ? '' : (b.odds > 0 ? '+' : '') + b.odds}"
              autocomplete="off" /></label
          ><label
            ><span>Pays</span
            ><input
              id="f-pays"
              inputmode="decimal"
              placeholder="$25"
              value="${b.stake && b.odds ? Calc.pays(b) : ''}"
              autocomplete="off"
          /></label>
        </div>
        <p class="sub" id="hint" role="status">${hint(b.odds, b.chance, b.by)}</p>
        ${b.legs
          .map(
            (l, i) =>
              /* HTML */ `<div class="legbox" data-i="${i}">
                <div class="calh">
                  <h3>${b.legs.length > 1 ? `Leg ${i + 1}` : 'Pick'}</h3>
                  ${b.legs.length > 1 ? /* HTML */ `<button type="button" class="btn s d" style="width:auto" data-rmleg="${i}" aria-label="Remove leg ${i + 1}">Remove</button>` : ''}
                </div>
                <label
                  ><span>What you bet on</span
                  ><input
                    class="l-pick"
                    value="${esc(l.pick)}"
                    placeholder="Alcaraz to win"
                    autocomplete="off" /></label
                ><label
                  ><span>Match <span class="sub">(optional)</span></span
                  ><input class="l-event" value="${esc(l.event)}" placeholder="Alcaraz v Sinner" autocomplete="off"
                /></label>
                <div class="f2">
                  <label
                    ><span>Sport</span
                    ><select class="l-sport">
                      ${opt(SPORTS, l.sport)}
                    </select></label
                  ><label
                    ><span>Kind</span
                    ><select class="l-kind">
                      ${opt(Object.entries(Calc.KIND), l.kind)}
                    </select></label
                  >
                </div>
                ${
                  b.legs.length > 1
                    ? /* HTML */ `<div class="f2">
                        <label
                          ><span>Leg odds</span
                          ><input
                            class="l-odds"
                            placeholder="−150"
                            value="${l.odds === null ? '' : (l.odds > 0 ? '+' : '') + l.odds}"
                            autocomplete="off" /></label
                        ><label
                          ><span>Result</span
                          ><select class="l-result">
                            ${opt(RESULT, l.result)}
                          </select></label
                        >
                      </div>`
                    : ''
                }
              </div>`,
          )
          .join('')}
        <p><button type="button" class="btn l wide" data-act="leg">Add a leg</button></p>
        <div class="f2">
          <label
            ><span>Status</span
            ><select id="f-status">
              ${opt(STATUS, b.status)}
            </select></label
          ><label id="paid" ${b.status === 'cash' ? '' : ' hidden'}
            ><span>Cashed out for</span><input id="f-paid" inputmode="decimal" value="${b.paid ?? ''}"
          /></label>
        </div>
        <label
          ><span>Placed</span
          ><input id="f-placed" type="datetime-local" value="${b.placed ? local(b.placed) : ''}" /></label
        >${b.placed ? '' : '<p class="sub">Leave it empty to use the time right now.</p>'}
        <div style="margin-top:12px">
          <label class="ck"
            ><input type="checkbox" id="f-bonus" ${b.bonus ? 'checked' : ''} />Bonus bet (the stake wasn't my
            money)</label
          ><label class="ck"><input type="checkbox" id="f-live" ${b.live ? 'checked' : ''} />Live bet</label>
        </div>
        <details ${!b.src && (b.close || b.note || b.chance || (b.by && b.by !== 'me')) ? 'open' : ''}>
          <summary>Whose pick, chance, closing odds, note</summary>
          <div class="f2">
            <label
              ><span>Whose pick</span
              ><select id="f-by">
                ${opt(Object.entries(BY), b.by || 'me')}
              </select></label
            ><label
              ><span>Chance you gave it</span
              ><input id="f-chance" inputmode="numeric" placeholder="65%" value="${b.chance || ''}" autocomplete="off"
            /></label>
          </div>
          <div class="f2">
            <label
              ><span>Closing odds</span
              ><input
                id="f-close"
                placeholder="−140"
                value="${b.close ? (b.close > 0 ? '+' : '') + b.close : ''}"
                autocomplete="off" /></label
            ><label><span>Note</span><input id="f-note" value="${esc(b.note)}" autocomplete="off" /></label>
          </div>
          <p class="sub">Fill in the chance and the Stats page shows how often those really win.</p>
        </details>
        <div class="stay">
          <p id="over" class="warn" role="status"></p>
          <p id="bad" class="warn" role="alert"></p>
          <button type="submit" class="btn wide">
            ${draft.from ? 'Done' : draft.isNew ? 'Save bet' : 'Save changes'}
          </button>
        </div>
        ${draft.isNew || draft.from ? '' : '<div class="f2"><button type="button" class="btn l" data-act="again">Same bet again</button><button type="button" class="btn d" data-act="delete">Delete</button></div>'}
      </form>`,
  );
  $('#sheet').scrollTop = y;
  over();
}
/** What the price asks for and, when the pick came with a chance, whether the price is still worth it. */
const hint = (o, c, by) => {
  if (!o) return 'Fill in the odds or what it pays. The other one follows.';
  const need = 100 / Calc.dec(o);
  if (!c) return `At ${odd(o)} it has to win ${Math.round(need)}% of the time to break even.`;
  const verdict = c / need >= 1.02 ? 'a good price.' : c / need >= 0.97 ? 'about fair.' : 'not worth it at this price.';
  return `At ${odd(o)} it needs ${Math.round(need)}%. ${by === 'claude' ? "Claude's" : 'Your'} number is ${c}%: ${verdict}`;
};
const val = s => {
  const e = $(s);
  return e ? e.value.trim() : '';
};
function collect() {
  const b = draft.b;
  b.app = val('#f-app') === 'Other' ? val('#f-other') || 'Other' : val('#f-app');
  b.stake = Ask.num(val('#f-stake'));
  b.odds = /^ev/i.test(val('#f-odds')) ? 100 : Ask.odds(val('#f-odds').replace('−', '-'));
  b.status = val('#f-status');
  b.paid = b.status === 'cash' ? Ask.num(val('#f-paid')) : null;
  b.bonus = $('#f-bonus').checked;
  b.live = $('#f-live').checked;
  b.close = Ask.odds(val('#f-close').replace('−', '-'));
  b.note = val('#f-note').slice(0, 300);
  b.by = val('#f-by') || 'me';
  b.chance = Ask.chance(val('#f-chance'));
  const p = val('#f-placed');
  b.placed = p ? new Date(p).getTime() : null;
  b.legs = [...document.querySelectorAll('.legbox')].map(e => {
    const g = c => {
      const q = e.querySelector(c);
      return q ? q.value.trim() : '';
    };
    return {
      pick: g('.l-pick').slice(0, 120),
      event: g('.l-event').slice(0, 120),
      sport: g('.l-sport'),
      kind: g('.l-kind'),
      odds: e.querySelector('.l-odds') ? Ask.odds(g('.l-odds').replace('−', '-')) : null,
      result: g('.l-result') || 'open',
    };
  });
  if (b.legs.length === 1) b.legs[0].result = ['won', 'lost', 'push'].includes(b.status) ? b.status : 'open';
  return b;
}
function over() {
  const e = $('#over');
  if (!e || !draft) return;
  const w = week(),
    b = draft.b,
    st = Ask.num(val('#f-stake')) || 0,
    mine = draft.isNew ? 0 : (all().find(x => x.id === b.id) || { stake: 0 }).stake;
  e.textContent =
    w.limit && st && !$('#f-bonus').checked && val('#f-status') === 'open' && w.used - mine + st > w.limit
      ? `This puts you ${money(Calc.cents(w.used - mine + st - w.limit))} over your ${money(w.limit)} week.`
      : '';
}
function save() {
  const b = collect(),
    bad =
      b.stake === null || b.stake <= 0
        ? ['How much did you stake?', '#f-stake']
        : b.odds === null
          ? ['What are the odds? Or fill in what it pays.', '#f-odds']
          : !b.legs.some(l => l.pick || l.event)
            ? ['What did you bet on?', '.l-pick']
            : b.status === 'cash' && b.paid === null
              ? ['How much did you cash out for?', '#f-paid']
              : null;
  if (bad) {
    $('#bad').textContent = bad[0];
    $(bad[1]).focus();
    return;
  }
  b.legs = b.legs.filter(l => l.pick || l.event);
  b.placed = b.placed || Date.now();
  if (b.legs.length === 1) b.legs[0].odds = b.odds;
  if (draft.from) {
    draft.from(b);
    return;
  }
  const old = draft.isNew ? null : all().find(x => x.id === b.id);
  b.id = b.id || newId();
  b.updated = Date.now();
  if (draft.isNew) b.created = Date.now();
  const fresh = draft.isNew;
  shut();
  put('bets', b);
  toast(fresh ? 'Bet saved.' : 'Changes saved.', fresh ? () => drop('bets', b.id) : () => put('bets', old));
}
const twin = b =>
    all().some(
      x =>
        x.app === b.app &&
        x.stake === b.stake &&
        x.odds === b.odds &&
        Math.abs(x.placed - b.placed) < 4 * 864e5 &&
        x.legs[0] &&
        b.legs[0] &&
        x.legs[0].pick.toLowerCase() === b.legs[0].pick.toLowerCase(),
    ),
  lacks = b =>
    [
      b.stake === null ? 'stake' : '',
      b.odds === null ? 'odds' : '',
      b.legs.length ? '' : 'picks',
      b.status === 'cash' && b.paid === null ? 'cash-out amount' : '',
    ].filter(Boolean);
function review() {
  draft = null;
  const ok = found.filter(f => f.on && !lacks(f.b).length).length;
  sheet(
    /* HTML */ `${head(found.length === 1 ? 'Is this right?' : `${found.length} bets found`)}${found
        .map((f, i) => {
          const m = lacks(f.b),
            b = f.b,
            several = b.legs.length > 1;
          return /* HTML */ `<div class="legbox" style="padding-top:12px">
            <label class="ck" style="margin:0"
              ><input type="checkbox" data-pick="${i}" ${f.on ? 'checked' : ''} /><span class="num"
                ><b>${esc(b.app)}, ${b.stake === null ? 'stake?' : money(b.stake)} at ${odd(b.odds)}</b><br /><span
                  class="sub"
                  >${date(b.placed)},
                  ${STATUS.find(s => s[0] === b.status)[1].toLowerCase()}${b.bonus ? ', bonus bet' : ''}${b.status === 'open' || m.length ? '' : ', ' + (plus(Calc.profit(b)) || '$0')}</span
                ></span
              ></label
            >
            <ul style="margin:6px 0;padding-left:20px">
              ${b.legs.map(l => /* HTML */ `<li>${esc(l.pick || l.event)}${several && l.odds ? ', ' + odd(l.odds) : ''}${several && l.result !== 'open' ? `, ${RESULT.find(r => r[0] === l.result)[1].toLowerCase()}` : ''}</li>`).join('')}
            </ul>
            ${m.length ? /* HTML */ `<p class="warn">Missing: ${m.join(', ')}.</p>` : ''}
            ${f.dated || b.status === 'open' ? '' : '<p class="warn">No date on it, so it says today.</p>'}
            ${f.twin ? '<p class="warn">Looks like one you already have.</p>' : ''}<button
              type="button"
              class="btn s l"
              data-fix="${i}"
            >
              ${m.length ? 'Fill it in' : 'Change'}
            </button>
          </div>`;
        })
        .join('')}
      <p>
        <button type="button" class="btn wide" data-act="keep" ${ok ? '' : ' disabled'}>
          ${found.length === 1 ? 'Save this bet' : `Save ${many(ok, 'bet')}`}
        </button>
      </p>`,
  );
}
async function readIn(text, files) {
  sheet(
    /* HTML */ `${head(files ? 'Reading your slips' : 'Working it out')}
      <p id="busy">
        ${files ? `Claude is reading ${files.length === 1 ? 'the screenshot' : files.length + ' screenshots'}. This takes up to a minute.` : 'One moment.'}
      </p>`,
  );
  const box = $('#busy');
  try {
    const all_ = [],
      n = Math.max(1, Ask.max);
    for (let i = 0; i < (files ? files.length : 1); i += n) {
      all_.push(...(await Ask.read(text, files ? files.slice(i, i + n) : null)));
      if (!box.isConnected) return;
      if (files && files.length > n)
        box.textContent = `${Math.min(files.length, i + n)} of ${files.length} screenshots read.`;
    }
    if (!all_.length) {
      sheet(
        /* HTML */ `${head('Nothing found')}
          <p>
            ${files ? 'No betting slip in that picture. Use a screenshot of the whole slip.' : "I couldn't find a bet in that. Say the stake, the odds and who you took."}
          </p>
          <p><button type="button" class="btn" data-act="add">Try again</button></p>`,
      );
      return;
    }
    found = all_.map(({ b, dated }) => {
      const t = twin(b);
      return { b, on: !t, twin: t, dated };
    });
    review();
  } catch (e) {
    if (box.isConnected)
      sheet(
        /* HTML */ `${head("That didn't work")}
          <p>${esc(Ask.say(e))}</p>
          <p>
            <button type="button" class="btn" data-act="add">Try again</button>
            <button type="button" class="btn l" data-act="form">Fill it in by hand</button>
          </p>`,
      );
  }
}
let scores = null;
async function lookUp() {
  const legs = openBets()
    .flatMap(b => b.legs.map((l, i) => ({ id: `${b.id}|${i}`, l, b })).filter(x => x.l.result === 'open'))
    .slice(0, 25);
  sheet(
    /* HTML */ `${head('Looking up results')}
      <p id="busy">Claude is searching for ${many(legs.length, 'result')}. This can take a minute or two.</p>`,
  );
  const box = $('#busy');
  try {
    const r = await Ask.results(
      legs.map(x => ({ id: x.id, pick: x.l.pick, event: x.l.event, sport: x.l.sport, placed: Calc.day(x.b.placed) })),
    );
    if (!box.isConnected) return;
    scores = legs.map(x => ({ ...x, r: r.find(q => q.id === x.id) || { result: 'open', why: '', url: '' } }));
    const done = scores.filter(s => s.r.result !== 'open');
    sheet(
      `${head(done.length ? 'Results' : 'Nothing finished yet', 'Close')}${scores
        .map(
          (s, i) =>
            /* HTML */ `<label
              class="ck"
              style="align-items:flex-start;border-top:1px solid var(--line);padding:10px 0;margin:0"
              ><input type="checkbox" data-score="${i}" ${s.r.result === 'open' ? 'disabled' : 'checked'} /><span
                ><b class="${s.r.result === 'won' ? 'up' : s.r.result === 'lost' ? 'down' : ''}"
                  >${{ won: 'Hit', lost: 'Missed', push: 'Push', open: 'Not found or not finished' }[s.r.result]}</b
                >: ${esc(s.l.pick || s.l.event)}<br /><span class="sub"
                  >${esc(s.r.why)}${s.r.url ? /* HTML */ ` <a href="${esc(s.r.url)}" target="_blank" rel="noopener noreferrer">source</a>` : ''}</span
                ></span
              ></label
            >`,
        )
        .join(
          '',
        )}${done.length ? '<p>Check them before you save. Untick any that look wrong.</p><p><button type="button" class="btn wide" data-act="scores">Save results</button></p>' : ''}`,
    );
  } catch (e) {
    if (box.isConnected)
      sheet(
        /* HTML */ `${head("That didn't work")}
          <p>${esc(Ask.say(e))}</p>`,
      );
  }
}
function cashSheet() {
  sheet(
    /* HTML */ `${head('Deposit or withdrawal')}
      <form id="cash" novalidate>
        <label
          ><span>What happened</span
          ><select id="c-kind">
            <option value="in">I put money in</option>
            <option value="out">I took money out</option>
            <option value="adj">Set the balance the app shows now</option>
          </select></label
        ><label
          ><span>App</span
          ><select id="c-app">
            ${appOptions((all()[all().length - 1] || {}).app || 'BetMGM')}
          </select></label
        ><label
          ><span>Amount</span><input id="c-amount" inputmode="decimal" placeholder="$50" autocomplete="off"
        /></label>
        <p id="bad" class="warn" role="alert"></p>
        <p><button type="submit" class="btn wide">Save</button></p>
      </form>`,
  );
}
function saveCash() {
  const k = val('#c-kind'),
    a = val('#c-app'),
    n = Ask.num(val('#c-amount'));
  if (n === null || n < 0 || (!n && k !== 'adj')) {
    $('#bad').textContent = 'How much?';
    $('#c-amount').focus();
    return;
  }
  const now = (balances().find(x => x.app === a) || { now: 0 }).now,
    c = { id: newId(), placed: Date.now(), app: a, kind: k, amount: k === 'adj' ? Calc.cents(n - now) : n };
  shut();
  put('cash', c);
  toast('Saved.', () => drop('cash', c.id));
}
function facts() {
  const list = closed(),
    g = (k, n = 12) =>
      Calc.group(list, k)
        .sort((a, b) => b.n - a.n)
        .slice(0, n)
        .map(x => ({
          name: x.key,
          bets: x.n,
          won: x.won,
          lost: x.lost,
          profit: x.profit,
          per_dollar: Math.round(100 * x.roi) + '%',
        })),
    s = Calc.sum(list),
    p = Calc.parlays(list);
  return {
    settled: s.n,
    won: s.won,
    lost: s.lost,
    staked: s.staked,
    profit: s.profit,
    wins_needed_to_break_even: +s.need.toFixed(1),
    open_bets: openBets().length,
    by_sport: g(Calc.sportOf),
    by_app: g(b => b.app),
    by_size: g(Calc.size),
    by_price: g(Calc.oddsOf),
    favorites_or_underdogs_singles: Calc.group(
      list.filter(b => b.legs.length === 1),
      b => (b.odds < 0 ? 'favorites' : 'underdogs'),
    ).map(x => ({ name: x.key, bets: x.n, won: x.won, lost: x.lost, profit: x.profit })),
    by_kind: g(Calc.kindOf),
    whose_pick: g(b => BY[b.by || 'me']),
    by_month: g(b => Calc.day(b.placed).slice(0, 7)),
    live: g(b => (b.live ? 'live' : 'before the match')),
    parlays: {
      slips: p.n,
      won: p.won,
      legs: p.legs,
      legs_hit: p.hit,
      lost_by_one_leg: p.byOne,
      same_money_on_single_legs: p.sameN >= 3 ? p.same : null,
      those_parlays_made: p.sameN >= 3 ? p.real : null,
    },
    last_15: list.slice(-15).map(b => ({
      day: Calc.day(b.placed),
      pick: b.legs
        .map(l => l.pick)
        .join(' + ')
        .slice(0, 90),
      odds: b.odds,
      stake: b.stake,
      profit: Calc.profit(b),
    })),
  };
}
async function ask() {
  const q = val('#ask'),
    out = $('#answer'),
    btn = $('[data-act=ask]');
  if (!q) {
    $('#ask').focus();
    return;
  }
  btn.disabled = true;
  $('#ask').blur();
  out.innerHTML = '<div class="say"><p style="white-space:pre-wrap">Thinking…</p></div>';
  const p = out.querySelector('p');
  try {
    const r = await Ask.answer(q, facts(), ({ text }) => {
      p.textContent = text;
    });
    asked = r.text;
    p.textContent = r.text;
  } catch (e) {
    p.textContent = (e && e.text ? e.text + '\n\n' : '') + Ask.say(e);
  }
  btn.disabled = false;
  if (!p.isConnected) draw();
}
async function csv() {
  const q = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v),
    safe = v => (/^[=+\-@]/.test(v) ? "'" + v : v),
    rows = [
      [
        'Date',
        'App',
        'Type',
        'Picks',
        'Sport',
        'Stake',
        'Odds',
        'Status',
        'Profit',
        'Bonus bet',
        'Live',
        'Whose pick',
        'Chance',
        'Closing odds',
        'Note',
      ],
      ...all().map(b => [
        local(b.placed).replace('T', ' '),
        safe(b.app),
        Calc.size(b),
        safe(b.legs.map(l => [l.pick, l.event].filter(Boolean).join(' / ')).join(' + ')),
        Calc.sportOf(b),
        b.stake,
        b.odds,
        b.status,
        b.status === 'open' ? '' : Calc.profit(b),
        b.bonus ? 'yes' : '',
        b.live ? 'yes' : '',
        BY[b.by || 'me'],
        b.chance || '',
        b.close || '',
        safe(b.note || ''),
      ]),
    ];
  await download('my-bets.csv', '\ufeff' + rows.map(r => r.map(q).join(',')).join('\n'));
}
/** Hands a file to whatever saves files here, and says how it went. */
async function download(filename, data) {
  if (!DL) {
    toast("Downloads don't work here. Ask Claude in the chat for the file.");
    return;
  }
  try {
    await DL.save({ filename, data });
    toast('Saved.');
  } catch (e) {
    if (e && e.code !== 'declined')
      toast(
        e.code === 'host_unavailable'
          ? "This app can't save files. Open the page on a computer."
          : "That didn't download. Try again.",
      );
  }
}
/** Every bet, money entry and setting in one file, which Restore takes back here or on another device. */
const backup = () =>
  download(
    'bet-tracker-backup.json',
    JSON.stringify({ app: 'bet-tracker', made: Date.now(), bets: S.bets, cash: S.cash, set: S.set }),
  );
/** Asks for a backup file and puts back what it holds. A bet already here under the same id is replaced by the file's. */
function restore() {
  if (S.demo) {
    toast('Close the examples first.');
    return;
  }
  const file = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' }),
    whole = x => x && typeof x.id === 'string' && /^[\w.\-~:@+]+$/.test(x.id) && Number.isFinite(x.placed);
  file.onchange = async () => {
    try {
      const b = JSON.parse(await file.files[0].text());
      if (b.app !== 'bet-tracker' || !Array.isArray(b.bets) || !Array.isArray(b.cash)) throw new Error('not a backup');
      const bets = b.bets.filter(x => whole(x) && Array.isArray(x.legs));
      bets.forEach(x => put('bets', x));
      b.cash.filter(whole).forEach(x => put('cash', x));
      if (b.set && typeof b.set === 'object') setting(b.set);
      toast(`Restored ${many(bets.length, 'bet')}.`);
    } catch (e) {
      toast("That isn't a backup from this tracker.");
    }
  };
  file.click();
}

// ------------------------------------------------------------------ taps
document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  const d = t.dataset;
  if (d.go) {
    view = d.go;
    draw(true);
  } else if (d.range) {
    range = d.range;
    draw();
  } else if (d.edit) {
    const b = all().find(x => x.id === d.edit);
    if (b) form(b);
  } else if (d.cut) {
    cut = d.cut;
    draw();
  } else if (d.st) {
    filt.st = d.st;
    filt.n = 60;
    draw();
  } else if (d.mo) {
    const n = month || new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    month = new Date(n.getFullYear(), n.getMonth() + +d.mo, 1);
    draw();
  } else if (d.day) {
    const l = all().filter(b => Calc.day(b.placed) === d.day);
    sheet(`${head(date(l[0].placed), 'Close')}${l.map(row).join('')}`);
  } else if (d.rs) Research.act(d.rs);
  else if (d.exit) Exit.open(all().find(b => b.id === d.exit));
  else if (d.board) Lines.go(d.board);
  else if (d.pickup) Lines.add(d.pickup);
  else if (d.nba) Lines.nba(d.nba);
  else if (d.leg) {
    const [id, i, r] = d.leg.split('|'),
      b = all().find(x => x.id === id);
    if (b)
      mark(
        id,
        b.legs.map((l, j) => (j === +i ? { ...l, result: l.result === r ? 'open' : r } : l)),
      );
  } else if (d.allhit) {
    const b = all().find(x => x.id === d.allhit);
    if (b)
      mark(
        b.id,
        b.legs.map(l => (l.result === 'push' ? l : { ...l, result: 'won' })),
      );
  } else if (d.delcash) drop('cash', d.delcash);
  else if (d.rmleg) {
    collect();
    draft.b.legs.splice(+d.rmleg, 1);
    redo();
    paint();
  } else if (d.fix) {
    const f = found[+d.fix];
    form(f.b, b => {
      f.b = b;
      f.on = true;
      f.dated = true;
      review();
    });
  } else if (d.act)
    ({
      shut() {
        if (draft && draft.from) review();
        else shut();
      },
      add: addSheet,
      form: () => form(null),
      type() {
        sheet(
          /* HTML */ `${head('Say it or type it')}<label
              ><span class="sub">Stake, odds, who you took and the app. Several bets are fine.</span
              ><textarea id="say" rows="4"></textarea>
            </label>
            <p><button type="button" class="btn wide" data-act="parse">Turn it into a bet</button></p>`,
        );
        $('#say').focus();
      },
      parse() {
        const v = val('#say');
        if (v) readIn(v);
        else $('#say').focus();
      },
      leg() {
        collect();
        draft.b.legs.push(blankLeg(draft.b.legs[draft.b.legs.length - 1].sport));
        paint();
        const l = document.querySelectorAll('.l-pick');
        l[l.length - 1].focus();
      },
      again() {
        const b = collect();
        form({
          ...b,
          id: undefined,
          src: undefined,
          placed: null,
          status: 'open',
          paid: null,
          close: null,
          legs: b.legs.map(l => ({ ...l, result: 'open' })),
        });
      },
      delete() {
        const id = draft.b.id;
        shut();
        drop('bets', id);
      },
      keep() {
        const l = found.filter(f => f.on && !lacks(f.b).length);
        shut();
        const ids = l.map(f => {
          const id = newId();
          put('bets', { ...f.b, id, created: Date.now(), updated: Date.now() });
          return id;
        });
        toast(l.length === 1 ? 'Bet saved.' : `${l.length} bets saved.`, () => {
          ids.forEach(id => drop('bets', id));
          toast('Taken out again.');
        });
      },
      results: lookUp,
      scores() {
        const by = new Map();
        document.querySelectorAll('[data-score]').forEach(c => {
          if (c.checked) {
            const s = scores[+c.dataset.score],
              [id, i] = s.id.split('|');
            if (!by.has(id)) by.set(id, {});
            by.get(id)[i] = s.r.result;
          }
        });
        shut();
        const olds = [...by.keys()].map(id => all().find(x => x.id === id)).filter(Boolean);
        for (const [id, m] of by) {
          const b = all().find(x => x.id === id);
          if (b)
            mark(
              id,
              b.legs.map((l, i) => (m[i] ? { ...l, result: m[i] } : l)),
            );
        }
        toast('Results saved.', () => olds.forEach(b => put('bets', b)));
      },
      more() {
        filt.n += 60;
        draw();
      },
      demo() {
        S.demo = !S.demo;
        if (S.demo) DEMO = examples();
        view = 'home';
        range = 'all';
        draw(true);
      },
      cash: cashSheet,
      limit: () => amount('limit', 'Limit'),
      unit: () => amount('unit', 'Unit'),
      csv,
      backup,
      restore,
      ask,
      install: () => Mac.install(),
    })[d.act]();
});
function redo() {
  const b = draft.b,
    o = b.legs.length > 1 ? Calc.parlayOdds(b.legs) : null;
  if (o) b.odds = o;
}
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'bet') save();
  else if (e.target.id === 'cash') saveCash();
});
document.addEventListener('input', e => {
  const i = e.target;
  if (Research.input(i) || Exit.input(i)) return;
  if (i.id === 'q') {
    filt.q = i.value;
    clearTimeout(i.t);
    i.t = setTimeout(() => {
      const at = i.selectionStart;
      i.blur();
      draw();
      const n = $('#q');
      if (n) {
        n.focus();
        try {
          n.setSelectionRange(at, at);
        } catch (x) {
          /* not every browser lets a search field do this */
        }
      }
    }, 350);
    return;
  }
  if (!draft) return;
  const st = Ask.num(val('#f-stake')),
    od = /^ev/i.test(val('#f-odds')) ? 100 : Ask.odds(val('#f-odds').replace('−', '-')),
    bon = $('#f-bonus') && $('#f-bonus').checked;
  if (i.id === 'f-pays') {
    const p = Ask.num(i.value);
    if (st && p && p > (bon ? 0 : st)) {
      const o = Calc.american(p / st + (bon ? 1 : 0));
      $('#f-odds').value = (o > 0 ? '+' : '') + o;
    }
  } else if (i.id === 'f-stake' || i.id === 'f-odds' || i.id === 'f-bonus') {
    if (st && od) $('#f-pays').value = Calc.pays({ stake: st, odds: od, bonus: bon, legs: [] });
  } else if (i.classList.contains('l-odds')) {
    const l = [...document.querySelectorAll('.l-odds')].map(x => ({ odds: Ask.odds(x.value.replace('−', '-')) })),
      o = Calc.parlayOdds(l);
    if (o) {
      $('#f-odds').value = (o > 0 ? '+' : '') + o;
      if (st) $('#f-pays').value = Calc.pays({ stake: st, odds: o, bonus: bon, legs: [] });
    }
  }
  if (i.id === 'f-stake' || i.id === 'f-bonus') over();
  if ($('#hint'))
    $('#hint').textContent = hint(
      /^ev/i.test(val('#f-odds')) ? 100 : Ask.odds(val('#f-odds').replace('−', '-')),
      Ask.chance(val('#f-chance')),
      val('#f-by'),
    );
});
document.addEventListener('change', e => {
  const t = e.target;
  if (Research.change(t)) return;
  if (t.id === 'pics' && t.files.length) {
    readIn('', [...t.files]);
    return;
  }
  if (t.id === 'fapp') {
    filt.app = t.value;
    t.blur();
    draw();
  } else if (t.id === 'fsport') {
    filt.sport = t.value;
    t.blur();
    draw();
  } else if (t.dataset.pick) {
    found[+t.dataset.pick].on = t.checked;
    const y = $('#sheet').scrollTop;
    review();
    $('#sheet').scrollTop = y;
  } else if (t.id === 'f-app') {
    $('#other').hidden = t.value !== 'Other';
    if (t.value === 'Other') $('#f-other').focus();
  } else if (t.id === 'f-status') {
    $('#paid').hidden = t.value !== 'cash';
    const r = document.querySelectorAll('.l-result');
    if (t.value === 'won')
      r.forEach(x => {
        if (x.value === 'open' || x.value === 'lost') x.value = 'won';
      });
    if (t.value === 'open')
      r.forEach(x => {
        x.value = 'open';
      });
    over();
  } else if (t.classList.contains('l-result')) {
    const s = Calc.fromLegs([...document.querySelectorAll('.l-result')].map(x => ({ result: x.value })));
    $('#f-status').value = s;
    $('#paid').hidden = true;
  }
});
document.addEventListener('focusout', () =>
  setTimeout(() => {
    if (late && !$('#main').contains(document.activeElement)) draw();
  }, 300),
);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#sheet').hidden) {
    if (draft && draft.from) review();
    else shut();
  }
});
const shots = l => [...(l || [])].filter(f => /^image\//.test(f.type)),
  busy = () => draft && !$('#sheet').hidden;
document.addEventListener('paste', e => {
  const f = shots(e.clipboardData && e.clipboardData.files);
  if (f.length && Ask.photos && !busy()) {
    e.preventDefault();
    readIn('', f);
  }
});
document.addEventListener('dragover', e => {
  if (Ask.photos && [...e.dataTransfer.types].includes('Files')) {
    e.preventDefault();
    document.body.classList.add('drop');
  }
});
document.addEventListener('dragleave', e => {
  if (!e.relatedTarget) document.body.classList.remove('drop');
});
document.addEventListener('drop', e => {
  document.body.classList.remove('drop');
  const f = shots(e.dataTransfer.files);
  if (!Ask.photos) return;
  e.preventDefault();
  if (busy()) toast('Save this bet first, then drop the screenshot.');
  else if (f.length) readIn('', f);
});
let wide = innerWidth;
addEventListener('resize', () => {
  if (innerWidth !== wide) {
    wide = innerWidth;
    Lines.panel();
    const c = $('#chart');
    if (c) court(c, inRange(closed()));
  }
});

// ------------------------------------------------------------------ examples, only in memory
let DEMO = { bets: [], cash: [], limit: 120 };
function examples() {
  const T = 'Tennis',
    F = 'NFL',
    C = 'Soccer',
    R = [
      [
        41,
        'Fanatics',
        10,
        [
          ['Lindqvist to win', 'Lindqvist v Okafor', T, 'win', -240, 'won'],
          ['Marchetti to win', 'Marchetti v Doyle', T, 'win', -180, 'won'],
        ],
      ],
      [40, 'Fanatics', 10, [['Jets +6.5', 'Jets at Bills', F, 'spread', -110, 'lost']]],
      [
        38,
        'BetMGM',
        15,
        [
          ['Over 1.5 goals', 'Fulham v Everton', C, 'total', -260, 'won'],
          ['Varga to win', 'Varga v Ito', T, 'win', -210, 'lost'],
          ['Castell to win', 'Castell v Brandt', T, 'win', -300, 'won'],
        ],
      ],
      [36, 'BetMGM', 20, [['Okafor to win', 'Okafor v Reyes', T, 'win', -145, 'won']]],
      [34, 'BetMGM', 25, [['Doyle to win', 'Doyle v Marchetti', T, 'win', 180, 'won']], { bonus: true }],
      [33, 'Fanatics', 10, [['Giants moneyline', 'Giants v Cowboys', F, 'win', 165, 'lost']]],
      [
        31,
        'BetMGM',
        10,
        [
          ['Reyes to win', 'Reyes v Sato', T, 'win', -190, 'won'],
          ['Lindqvist to win', 'Lindqvist v Varga', T, 'win', -160, 'won'],
          ['Castell to win', 'Castell v Ito', T, 'win', -220, 'won'],
        ],
      ],
      [29, 'BetMGM', 20, [['Running back over 60.5 yards', 'Lions v Bears', F, 'prop', -115, 'lost']]],
      [27, 'BetMGM', 10, [['Sato to win', 'Sato v Brandt', T, 'win', -130, 'won']]],
      [
        26,
        'Fanatics',
        15,
        [
          ['Arsenal to win', 'Arsenal v Leeds', C, 'win', -280, 'won'],
          ['Over 2.5 goals', 'Milan v Torino', C, 'total', -105, 'lost'],
        ],
      ],
      [24, 'BetMGM', 20, [['Varga to win', 'Varga v Doyle', T, 'win', -155, 'won']]],
      [
        22,
        'BetMGM',
        10,
        [
          ['Eagles −3', 'Eagles v Commanders', F, 'spread', -110, 'lost'],
          ['Receiver over 4.5 catches', 'Eagles v Commanders', F, 'prop', -125, 'won'],
        ],
      ],
      [20, 'BetMGM', 25, [['Marchetti to win', 'Marchetti v Reyes', T, 'win', -170, 'won']]],
      [18, 'Fanatics', 10, [['Ito to win', 'Ito v Castell', T, 'win', 240, 'lost']]],
      [
        17,
        'BetMGM',
        10,
        [
          ['Over 0.5 goals', 'Lyon v Lille', C, 'total', -900, 'won'],
          ['Lindqvist to win', 'Lindqvist v Sato', T, 'win', -200, 'won'],
          ['Brandt to win', 'Brandt v Okafor', T, 'win', -140, 'lost'],
        ],
      ],
      [15, 'BetMGM', 20, [['Doyle to win', 'Doyle v Varga', T, 'win', -120, 'lost']], { live: true }],
      [13, 'BetMGM', 20, [['Castell to win', 'Castell v Reyes', T, 'win', -165, 'won']]],
      [
        11,
        'Fanatics',
        10,
        [
          ['Chiefs moneyline', 'Chiefs at Raiders', F, 'win', -210, 'won'],
          ['Under 47.5', 'Rams v Seahawks', F, 'total', -110, 'lost'],
        ],
      ],
      [
        9,
        'BetMGM',
        15,
        [
          ['Okafor to win', 'Okafor v Ito', T, 'win', -185, 'won'],
          ['Marchetti to win', 'Marchetti v Sato', T, 'win', -150, 'won'],
        ],
      ],
      [6, 'BetMGM', 20, [['Reyes to win', 'Reyes v Brandt', T, 'win', -135, 'lost']], { status: 'cash', paid: 12 }],
      [4, 'BetMGM', 20, [['Lindqvist to win', 'Lindqvist v Doyle', T, 'win', -140, 'won']]],
      [1, 'Fanatics', 10, [['Varga to win', 'Varga v Castell', T, 'win', 135, 'lost']]],
      [
        0.2,
        'BetMGM',
        15,
        [
          ['Sato to win', 'Sato v Marchetti', T, 'win', -175, 'won'],
          ['Okafor to win', 'Okafor v Lindqvist', T, 'win', 110, 'open'],
          ['Over 1.5 goals', 'Porto v Braga', C, 'total', -330, 'open'],
        ],
      ],
      [0.1, 'BetMGM', 20, [['Ito to win', 'Ito v Reyes', T, 'win', -125, 'open']]],
    ];
  const now = Date.now();
  return {
    limit: 120,
    cash: [
      { id: 'c1', placed: now - 42 * 864e5, app: 'Fanatics', kind: 'in', amount: 100 },
      { id: 'c2', placed: now - 39 * 864e5, app: 'BetMGM', kind: 'in', amount: 150 },
      { id: 'c3', placed: now - 12 * 864e5, app: 'BetMGM', kind: 'out', amount: 60 },
    ],
    bets: R.map(([d, app, stake, l, x], i) => {
      const legs = l.map(([pick, event, sport, kind, odds, result]) => ({ pick, event, sport, kind, odds, result }));
      return {
        id: 'x' + i,
        placed: now - d * 864e5,
        app,
        stake,
        odds: legs.length > 1 ? Calc.parlayOdds(legs) : legs[0].odds,
        status: Calc.fromLegs(legs),
        paid: null,
        bonus: false,
        live: false,
        boost: '',
        note: '',
        close: null,
        by: i % 3 === 1 ? 'claude' : 'me',
        chance: legs.length === 1 && i !== 5 ? Math.round(100 / Calc.dec(legs[0].odds)) + 3 : null,
        legs,
        ...x,
      };
    }).sort((a, b) => a.placed - b.placed),
  };
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot)
  hot.snapshot(() => ({
    view,
    range,
    cut,
    filt: { ...filt },
    at: Lines.at,
    draft: draft && !draft.from && $('#bet') ? JSON.parse(JSON.stringify(collect())) : null,
  }));
if (hot && hot.ready) hot.ready(start);
else start((hot && hot.data) || {});
