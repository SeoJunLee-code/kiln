const W = 40, H = 30, N = W * H;
const SPEEDS = [1, 2, 5, 10, 30];
const PATS = [
  [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  [[0, 0], [1, 0], [2, 0]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
];
const ALIVE = '#7CFC00', DEAD = '#1b1b24';
const BTN = '#3a5a8c', BTN_ON = '#c8892b';

export default (k) => {
  k.component('cell', 'a board cell', [
    { name: 'on', type: 'int', def: 0 },
  ]);
  k.component('life', 'game state', [
    { name: 'gen', type: 'int', def: 0 },
    { name: 'run', type: 'int', def: 0 },
    { name: 'spd', type: 'int', def: 2 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'sel', type: 'int', def: 0 },
    { name: 'acc', type: 'int', def: 0 },
    { name: 'seen', type: 'int', def: 0 },
    { name: 'alive', type: 'int', def: 0 },
    { name: 'cellc', type: 'int', def: -1 },
    { name: 'hist', type: 'str', def: '' },
  ]);

  const snap = (cells) => {
    let s = '';
    for (const c of cells) s += c.on ? '1' : '0';
    return s;
  };
  const load = (cells, s) => { for (let i = 0; i < N; i++) cells[i].on = s[i] === '1' ? 1 : 0; };

  k.system((w) => {
    const ctl = w.ids.get('ctl');
    const L = w.get(ctl, 'life');
    const ids = w.query('cell');
    if (ids.length !== N) return;
    const index = new Map();
    ids.forEach((id, i) => index.set(id, i));
    const cells = ids.map((id) => w.get(id, 'cell'));
    const push = () => {
      const h = L.hist ? L.hist.split(',') : [];
      h.push(snap(cells));
      while (h.length > 20) h.shift();
      L.hist = h.join(',');
    };
    const step = () => {
      const cur = snap(cells);
      const nx = new Array(N);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (dx || dy) n += cells[((y + dy + H) % H) * W + ((x + dx + W) % W)].on;
        }
        const on = cells[y * W + x].on;
        nx[y * W + x] = (on ? (n === 2 || n === 3) : n === 3) ? 1 : 0;
      }
      let s = '';
      for (let i = 0; i < N; i++) { cells[i].on = nx[i]; s += nx[i]; }
      L.gen += 1;
      if (s === cur) { L.stable = 1; L.run = 0; } else L.stable = 0;
    };
    const evs = w.events;
    for (; L.seen < evs.length; L.seen++) {
      const e = evs[L.seen];
      const name = e.name;
      if (name === 'cell') console.log(JSON.stringify(e), typeof e.a, ids.indexOf(e.a), w.names[ids[0]], w.names[ids[1]], w.names[ids[40]]);
      if (name === 'cell') {
        const i = index.get(e.a);
        if (i === undefined) continue;
        L.cellc = i;
        push();
        if (L.sel) {
          const x0 = i % W, y0 = (i / W) | 0;
          for (const [dx, dy] of PATS[L.sel - 1]) cells[((y0 + dy) % H) * W + ((x0 + dx) % W)].on = 1;
          L.sel = 0;
        } else cells[i].on = cells[i].on ? 0 : 1;
        L.stable = 0;
      } else if (name === 'play') {
        L.run = L.run ? 0 : 1; L.acc = 0;
      } else if (name === 'step') {
        if (!L.run) step();
      } else if (name === 'clear') {
        push(); for (const c of cells) c.on = 0; L.gen = 0; L.run = 0; L.stable = 0;
      } else if (name === 'random') {
        push();
        let s = 12345;
        for (const c of cells) {
          s = (Math.imul(s, 1103515245) + 12345) >>> 0;
          c.on = ((s >>> 16) % 3) === 0 ? 1 : 0;
        }
        L.stable = 0;
      } else if (name === 'slower') {
        if (L.spd > 0) L.spd -= 1;
      } else if (name === 'faster') {
        if (L.spd < 4) L.spd += 1;
      } else if (name === 'undo') {
        const h = L.hist ? L.hist.split(',') : [];
        if (h.length) { load(cells, h.pop()); L.hist = h.join(','); L.stable = 0; }
      } else if (name === 'glider' || name === 'blinker' || name === 'block') {
        const v = name === 'glider' ? 1 : name === 'blinker' ? 2 : 3;
        L.sel = L.sel === v ? 0 : v;
      }
    }
    if (L.run) {
      L.acc += SPEEDS[L.spd];
      if (L.acc >= w.hz) { L.acc -= w.hz; step(); }
    }
    let alive = 0;
    for (let i = 0; i < N; i++) {
      alive += cells[i].on;
      const sp = w.get(ids[i], 'sprite');
      const col = cells[i].on ? ALIVE : DEAD;
      if (sp.color !== col) sp.color = col;
    }
    L.alive = alive;
    const setText = (name, t) => { const lb = w.get(w.ids.get(name), 'label'); if (lb.text !== t) lb.text = t; };
    setText('tgen', 'Generation_' + L.gen);
    setText('talive', 'Alive_' + alive);
    setText('tspeed', 'Speed_' + SPEEDS[L.spd] + '_per_second');
    setText('tcell', L.cellc < 0 ? 'Cell_-,-' : 'Cell_' + (L.cellc % W) + ',' + ((L.cellc / W) | 0));
    setText('tstable', L.stable ? 'Stable' : '_');
    setText('play', L.run ? 'Pause' : 'Play');
    const mark = (name, on) => { const sp = w.get(w.ids.get(name), 'sprite'); const c = on ? BTN_ON : BTN; if (sp.color !== c) sp.color = c; };
    mark('glider', L.sel === 1); mark('blinker', L.sel === 2); mark('block', L.sel === 3);
  });
};
