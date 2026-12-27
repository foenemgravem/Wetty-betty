// The Mac app: its icon, its window, its menus. In a browser or on a phone only the install button is left of it.
'use strict';
/* global addSheet, draw, shut, toast, view:writable -- app.js */
const Mac = (() => {
  let d = null,
    state = 'unavailable';
  /** The app's icon: the court, the net and the line that made it over. */
  function icon() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d'),
      body = () => {
        g.beginPath();
        g.roundRect(25, 23, 206, 206, 47);
      };
    g.save();
    g.shadowColor = 'rgba(0,0,0,.35)';
    g.shadowBlur = 9;
    g.shadowOffsetY = 4;
    g.fillStyle = '#174c89';
    body();
    g.fill();
    g.restore();
    g.save();
    body();
    g.clip();
    g.fillStyle = '#2467b3';
    g.fillRect(53, 23, 150, 206);
    g.strokeStyle = 'rgba(255,255,255,.72)';
    g.lineWidth = 4;
    for (const [a, b, x, y] of [
      [53, 23, 53, 229],
      [203, 23, 203, 229],
      [53, 76, 203, 76],
      [53, 200, 203, 200],
      [128, 76, 128, 200],
    ]) {
      g.beginPath();
      g.moveTo(a, b);
      g.lineTo(x, y);
      g.stroke();
    }
    g.fillStyle = 'rgba(4,16,31,.3)';
    g.fillRect(25, 144, 206, 9);
    g.fillStyle = '#fff';
    g.fillRect(25, 136, 206, 9);
    g.strokeStyle = '#dff24a';
    g.lineWidth = 13;
    g.lineJoin = g.lineCap = 'round';
    g.beginPath();
    [
      [56, 168],
      [88, 186],
      [116, 128],
      [142, 146],
      [180, 86],
    ].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    g.fillStyle = 'rgba(4,16,31,.3)';
    g.beginPath();
    g.arc(185, 84, 30, 0, 7);
    g.fill();
    g.fillStyle = '#dff24a';
    g.beginPath();
    g.arc(180, 78, 30, 0, 7);
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 5;
    g.lineCap = 'butt';
    g.save();
    g.beginPath();
    g.arc(180, 78, 30, 0, 7);
    g.clip();
    for (const x of [139, 221]) {
      g.beginPath();
      g.arc(x, 78, 28, 0, 7);
      g.stroke();
    }
    g.restore();
    g.restore();
    return c.toDataURL('image/png');
  }
  const WANT = { width: 1240, height: 840, minWidth: 380, minHeight: 560 };
  /** Sets the window's size. Asking with new options reloads the page, so it's asked at most twice a session. */
  async function sized() {
    const cur = await d.window.getOptions().catch(() => null);
    if (cur && cur.options && Object.keys(WANT).every(k => cur.options[k] === WANT[k])) return;
    let n = 2;
    try {
      n = +sessionStorage.getItem('sized') || 0;
      sessionStorage.setItem('sized', n + 1);
    } catch (e) {
      /* no storage: leave the window as it is */
    }
    if (n < 2) await d.window.setOptions(WANT);
  }
  async function start() {
    d = await window.claude.use('desktop');
    if (!d) return;
    if (!d.window) {
      state = d.install ? await d.install.state() : 'unavailable';
      if (state !== 'unavailable') draw();
      return;
    }
    state = 'app';
    d.app.dock.setIcon(icon()).catch(() => {});
    sized().catch(() => {});
    const go = (label, v, n) => ({
      label,
      accelerator: `CmdOrCtrl+${n}`,
      click: () => {
        shut();
        view = v;
        draw(true);
        d.window.show().catch(() => {});
      },
    });
    d.Menu.setApplicationMenu([
      {
        label: 'File',
        submenu: [
          {
            label: 'Add a bet',
            accelerator: 'CmdOrCtrl+N',
            click: () => {
              d.window.show().catch(() => {});
              addSheet();
            },
          },
          { type: 'separator' },
          { role: 'close' },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          go('Home', 'home', 1),
          go('Lines', 'lines', 2),
          go('Bets', 'bets', 3),
          go('Stats', 'stats', 4),
          go('Money', 'money', 5),
        ],
      },
      { role: 'windowMenu' },
    ]).catch(() => {});
    draw();
  }
  let badge = '';
  function open(n) {
    const t = n ? String(n) : '';
    if (state === 'app' && t !== badge) {
      badge = t;
      d.app.dock.setBadge(t).catch(() => {});
    }
  }
  async function install() {
    try {
      const r = await (state === 'installed' && d.install.open ? d.install.open() : d.install.request());
      if (r === 'installed') {
        state = 'installed';
        draw();
      } else if (r === 'failed') toast('That didn\'t work. Try "Install as app" in the menu at the top of this page.');
    } catch (e) {
      toast('That didn\'t work. Try "Install as app" in the menu at the top of this page.');
    }
  }
  return {
    start,
    open,
    install,
    icon,
    get state() {
      return state;
    },
  };
})();
