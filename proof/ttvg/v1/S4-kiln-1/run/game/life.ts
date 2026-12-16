const W = 40, H = 30, N = 1200, HN = 20;
const SPEEDS = [1, 2, 5, 10, 30];
const PATS = [
  [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  [[0, 0], [1, 0], [2, 0]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
];
const ON = '#f2c94c', OFF = '#222831', BTN = 'teal', SEL = '#d35400';

export default (k) => {
  k.component('lifegame', 'life state', [
    { name: 'run', type: 'int', def: 0 },
    { name: 'gen', type: 'int', def: 0 },
    { name: 'sel', type: 'int', def: 0 },
    { name: 'acc', type: 'int', def: 0 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'sp', type: 'int', def: 2 },
    { name: 'last', type: 'str', def: '-' },
    { name: 'hist', type: 'str', def: '' },
    { name: 'was', type: 'int', def: 0 },
  ]);
  k.component('life', 'cell alive', [{ name: 'v', type: 'int', def: 0 }]);

  k.system((w) => {
    const gid = w.ids.get('game');
    const g = w.get(gid, 'lifegame');
    const cells = new Array(N).fill(-1);
    for (const id of w.query('life', 'pos')) {
      const p = w.get(id, 'pos');
      cells[Math.trunc(p.y / k.ONE) * W + Math.trunc(p.x / k.ONE)] = id;
    }
    const read = () => cells.map((id) => w.get(id, 'life').v);
    const snap = () => read().join('');
    const put = (arr) => { for (let i = 0; i < N; i++) w.get(cells[i], 'life').v = arr[i]; };
    const push = () => {
      const hs = g.hist ? g.hist.split(',') : [];
      hs.push(snap());
      while (hs.length > HN) hs.shift();
      g.hist = hs.join(',');
    };
    const nextGen = () => {
      const a = read(), b = new Array(N).fill(0);
      for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (dr || dc) n += a[((r + dr + H) % H) * W + (c + dc + W) % W];
        }
        const alive = a[r * W + c];
        b[r * W + c] = (alive ? (n === 2 || n === 3) : n === 3) ? 1 : 0;
      }
      const same = a.every((v, i) => v === b[i]);
      put(b); g.gen++;
      if (same) { g.stable = 1; g.run = 0; } else g.stable = 0;
    };
    const stamp = (c0, r0, pat) => {
      for (const [dc, dr] of pat) w.get(cells[((r0 + dr) % H) * W + (c0 + dc) % W], 'life').v = 1;
    };

    // handle presses of the tick before
    const pressed = [];
    for (let i = w.events.length - 1; i >= 0; i--) {
      const e = w.events[i];
      if (e.tick < w.tick - 1) break;
      if (e.tick === w.tick - 1) pressed.push(e);
    }
    pressed.reverse();
    // extra keys (edge detected): right=step left=undo up=random down=clear enter=faster
    const KEYS = [['right', 'step'], ['left', 'undo'], ['up', 'random'], ['down', 'clear'], ['enter', 'faster']];
    let now = 0;
    KEYS.forEach(([a, ev], i) => {
      if (w.on(a)) { now |= 1 << i; if (!(g.was & (1 << i))) pressed.push({ name: ev }); }
    });
    g.was = now;
    for (const e of pressed) {
      const n = e.name;
      if (n === 'cell') {
        const id = w.ids.get(e.a);
        const p = w.get(id, 'pos');
        const c = Math.trunc(p.x / k.ONE), r = Math.trunc(p.y / k.ONE);
        g.last = c + ',' + r;
        push(); g.stable = 0;
        if (g.sel) { stamp(c, r, PATS[g.sel - 1]); g.sel = 0; }
        else { const l = w.get(id, 'life'); l.v = 1 - l.v; }
      } else if (n === 'play') { g.run = 1 - g.run; g.acc = 0; }
      else if (n === 'step') { if (!g.run) nextGen(); }
      else if (n === 'clear') { push(); put(new Array(N).fill(0)); g.gen = 0; g.run = 0; g.stable = 0; }
      else if (n === 'random') {
        push();
        const b = [];
        for (let i = 0; i < N; i++) b.push(w.rand() % 3 === 0 ? 1 : 0);
        put(b); g.stable = 0;
      }
      else if (n === 'slower') { if (g.sp > 0) g.sp--; }
      else if (n === 'faster') { if (g.sp < 4) g.sp++; }
      else if (n === 'undo') {
        if (g.hist) {
          const hs = g.hist.split(',');
          put(hs.pop().split('').map(Number));
          g.hist = hs.join(','); g.stable = 0;
        }
      }
      else if (n === 'glider') g.sel = g.sel === 1 ? 0 : 1;
      else if (n === 'blinker') g.sel = g.sel === 2 ? 0 : 2;
      else if (n === 'block') g.sel = g.sel === 3 ? 0 : 3;
      else if (n === 'cancel') g.sel = 0;
    }

    if (g.run) {
      g.acc++;
      if (g.acc * SPEEDS[g.sp] >= w.hz) { g.acc = 0; nextGen(); }
    }

    let alive = 0;
    for (let i = 0; i < N; i++) {
      const id = cells[i];
      const v = w.get(id, 'life').v;
      alive += v;
      w.get(id, 'sprite').color = v ? ON : OFF;
    }
    const txt = (name, t) => { w.get(w.ids.get(name), 'label').text = t; };
    txt('play', g.run ? 'Pause' : 'Play');
    txt('gen', 'Generation_' + g.gen);
    txt('alive', 'Alive_' + alive);
    txt('curs', 'Cell_' + g.last);
    txt('speed', 'Speed_' + SPEEDS[g.sp] + '/s');
    txt('stable', g.stable ? 'Stable' : '_');
    ['glider', 'blinker', 'block'].forEach((nm, i) => { w.get(w.ids.get(nm), 'sprite').color = g.sel === i + 1 ? SEL : BTN; });
  });
};
