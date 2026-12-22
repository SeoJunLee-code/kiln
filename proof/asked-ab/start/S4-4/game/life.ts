const N = 1200;
const SPEEDS = [1, 2, 5, 10, 30];
const PATS: number[][][] = [
  [],
  [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  [[0, 0], [1, 0], [2, 0]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
];
const PNAMES = ['', 'glider', 'blinker', 'block'];

export default (k: any) => {
  k.component('life', 'life state', [
    { name: 'cells', type: 'str', def: '' },
    { name: 'hist', type: 'str', def: '' },
    { name: 'gen', type: 'int', def: 0 },
    { name: 'run', type: 'int', def: 0 },
    { name: 'spd', type: 'int', def: 2 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'sel', type: 'int', def: 0 },
    { name: 'acc', type: 'int', def: 0 },
    { name: 'pm', type: 'int', def: 0 },
    { name: 'paint', type: 'int', def: -1 },
    { name: 'rs', type: 'int', def: 12345 },
    { name: 'init', type: 'int', def: 0 },
    { name: 'lastev', type: 'int', def: -1 },
  ]);

  k.system((w: any) => {
    const gid = w.ids.get('game');
    const g = w.get(gid, 'life');
    if (!g.init) {
      g.init = 1;
      g.cells = '0'.repeat(N);
    }
    let c: number[] = g.cells.split('').map((x: string) => (x === '1' ? 1 : 0));
    const hist: string[] = g.hist === '' ? [] : g.hist.split(',');
    const push = () => {
      hist.push(c.join(''));
      while (hist.length > 20) hist.shift();
    };
    const clearStable = () => { g.stable = 0; };

    const step = () => {
      const n = new Array(N).fill(0);
      for (let y = 0; y < 30; y++) for (let x = 0; x < 40; x++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (dx || dy) s += c[((y + dy + 30) % 30) * 40 + ((x + dx + 40) % 40)];
        }
        const i = y * 40 + x;
        n[i] = c[i] ? (s === 2 || s === 3 ? 1 : 0) : (s === 3 ? 1 : 0);
      }
      const same = n.every((v: number, i: number) => v === c[i]);
      c = n;
      g.gen += 1;
      if (same) { g.stable = 1; g.run = 0; }
    };

    // events from buttons (emitted last tick)
    const evs = w.events.filter((e: any) => e.tick > g.lastev && e.tick >= w.tick - 1);
    for (const e of evs) {
      if (e.tick > g.lastev) g.lastev = e.tick;
      const nm = e.name;
      if (nm === 'play') { if (g.run) g.run = 0; else { g.run = 1; g.acc = 0; } }
      else if (nm === 'step') { if (!g.run) step(); }
      else if (nm === 'clear') { push(); c = new Array(N).fill(0); g.gen = 0; g.run = 0; clearStable(); }
      else if (nm === 'random') {
        push();
        c = new Array(N).fill(0);
        for (let i = 0; i < N; i++) { g.rs = (g.rs * 48271) % 2147483647; c[i] = g.rs % 3 === 0 ? 1 : 0; }
        clearStable();
      }
      else if (nm === 'slower') { if (g.spd > 0) g.spd -= 1; }
      else if (nm === 'faster') { if (g.spd < 4) g.spd += 1; }
      else if (nm === 'undo') {
        if (hist.length) { c = hist.pop()!.split('').map((x) => (x === '1' ? 1 : 0)); clearStable(); }
      }
      else if (nm === 'glider') g.sel = g.sel === 1 ? 0 : 1;
      else if (nm === 'blinker') g.sel = g.sel === 2 ? 0 : 2;
      else if (nm === 'block') g.sel = g.sel === 3 ? 0 : 3;
    }
    if (w.on('escape')) g.sel = 0;

    // pointer
    const p = w.pointer;
    let cx = -1, cy = -1;
    if (p) {
      const fx = Math.floor(p.x / k.ONE), fy = Math.floor(p.y / k.ONE);
      if (fx >= 0 && fx < 40 && fy >= 0 && fy < 30) { cx = fx; cy = fy; }
    }
    const down = w.on('mouse') ? 1 : 0;
    if (down && !g.pm && cx >= 0) {
      push();
      clearStable();
      if (g.sel) {
        for (const [dx, dy] of PATS[g.sel]) c[((cy + dy) % 30) * 40 + ((cx + dx) % 40)] = 1;
        g.sel = 0;
        g.paint = -1;
      } else {
        const i = cy * 40 + cx;
        c[i] = c[i] ? 0 : 1;
        g.paint = c[i];
      }
    } else if (down && g.paint >= 0 && cx >= 0) {
      const i = cy * 40 + cx;
      if (c[i] !== g.paint) { c[i] = g.paint; clearStable(); }
    }
    if (!down) g.paint = -1;
    g.pm = down;

    // running
    if (g.run) {
      g.acc += SPEEDS[g.spd];
      while (g.acc >= w.hz && g.run) { g.acc -= w.hz; step(); }
    }

    g.cells = c.join('');
    g.hist = hist.join(',');

    // draw
    let alive = 0;
    for (const id of w.match('#cell')) {
      const p2 = w.get(id, 'pos');
      const i = Math.trunc(p2.y / k.ONE) * 40 + Math.trunc(p2.x / k.ONE);
      const v = c[i];
      alive += v;
      w.get(id, 'sprite').color = v ? '#7CFC8A' : '#1b1f2a';
    }
    w.get(w.ids.get('gen'), 'label').text = 'Generation_' + g.gen;
    w.get(w.ids.get('alive'), 'label').text = 'Alive_' + alive;
    w.get(w.ids.get('cellpos'), 'label').text = cx >= 0 ? 'Cell_' + cx + ',' + cy : 'Cell_-';
    w.get(w.ids.get('speed'), 'label').text = 'Speed_' + SPEEDS[g.spd];
    w.get(w.ids.get('stable'), 'label').text = g.stable ? 'Stable' : '_';
    w.get(w.ids.get('play'), 'label').text = g.run ? 'Pause' : 'Play';
    for (let s = 1; s <= 3; s++) {
      w.get(w.ids.get(PNAMES[s]), 'sprite').color = g.sel === s ? '#c0782a' : '#2e5d9e';
    }
  });
};
