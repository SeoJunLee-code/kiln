// Life board logic. All state lives in the `life` component of entity `ctl`.
const W = 40, H = 30, N = W * H;
const SPEEDS = [1, 2, 5, 10, 30];
const ALIVE = '#e8f06a', DEAD = '#1b2230';
const STAMPS = {
  1: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]], // glider
  2: [[0, 0], [1, 0], [2, 0]],                 // blinker
  3: [[0, 0], [1, 0], [0, 1], [1, 1]],         // block
};
const PAT_BTN = { 1: 'glider', 2: 'blinker', 3: 'block' };

function nextGen(b) {
  const out = new Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const xx = (x + dx + W) % W, yy = (y + dy + H) % H;
          if (b[yy * W + xx] === '1') n++;
        }
      }
      const a = b[y * W + x] === '1';
      out[y * W + x] = (a ? n === 2 || n === 3 : n === 3) ? '1' : '0';
    }
  }
  return out.join('');
}

export default (k) => {
  k.component('life', 'life board state', [
    { name: 'board', type: 'str', def: '' },
    { name: 'shown', type: 'str', def: '' },
    { name: 'hist', type: 'str', def: '' },
    { name: 'gen', type: 'int', def: 0 },
    { name: 'run', type: 'int', def: 0 },
    { name: 'speed', type: 'int', def: 2 },
    { name: 'acc', type: 'int', def: 0 },
    { name: 'sel', type: 'int', def: 0 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'cx', type: 'int', def: -1 },
    { name: 'cy', type: 'int', def: -1 },
    { name: 'prev', type: 'int', def: 0 },
  ]);

  k.system((w) => {
    const ctl = w.ids.get('ctl');
    const L = w.get(ctl, 'life');
    const cellName = (i) => ('cell' + (i + 1));
    if (L.board.length !== N) {
      L.board = '0'.repeat(N);
      L.shown = '1'.repeat(N); // force first paint
    }

    const pushUndo = () => {
      const h = L.hist ? L.hist.split('|') : [];
      h.push(L.board);
      while (h.length > 20) h.shift();
      L.hist = h.join('|');
    };
    const changed = () => { L.stable = 0; };
    const doStep = () => {
      const nb = nextGen(L.board);
      L.gen += 1;
      if (nb === L.board) { L.stable = 1; L.run = 0; } else { L.stable = 0; }
      L.board = nb;
    };
    const act = {
      play: () => { if (L.stable && !L.run) { /* stays stable until a change */ } L.run = L.run ? 0 : 1; L.acc = 0; },
      step: () => { if (!L.run) doStep(); },
      clear: () => { pushUndo(); L.board = '0'.repeat(N); L.gen = 0; L.run = 0; changed(); },
      random: () => {
        pushUndo();
        const o = new Array(N);
        for (let i = 0; i < N; i++) o[i] = (w.rand() % 3) === 0 ? '1' : '0';
        L.board = o.join(''); changed();
      },
      slower: () => { if (L.speed > 0) L.speed -= 1; },
      faster: () => { if (L.speed < 4) L.speed += 1; },
      undo: () => {
        const h = L.hist ? L.hist.split('|') : [];
        if (h.length) { L.board = h.pop(); L.hist = h.join('|'); changed(); }
      },
      glider: () => { L.sel = L.sel === 1 ? 0 : 1; },
      blinker: () => { L.sel = L.sel === 2 ? 0 : 2; },
      block: () => { L.sel = L.sel === 3 ? 0 : 3; },
    };

    // keys: held actions, edge detected (a/b/enter are also bound to buttons)
    const keys = ['left', 'right', 'up', 'down', 'escape'];
    let mask = 0;
    keys.forEach((n, i) => { if (w.on(n)) mask |= 1 << i; });
    const edge = mask & ~L.prev;
    L.prev = mask;
    if (edge & 1) act.slower();
    if (edge & 2) act.faster();
    if (edge & 4) act.undo();
    if (edge & 8) act.clear();
    if (edge & 16) L.sel = 0;

    for (const e of w.events) {
      if (e.tick !== w.tick) continue;
      if (e.name === 'cell') {
        const m = /^cell(\d*)$/.exec(e.a);
        if (!m) continue;
        const ci = +m[1] - 1;
        const x = ci % W, y = Math.floor(ci / W);
        L.cx = x; L.cy = y;
        pushUndo();
        const b = L.board.split('');
        if (L.sel) {
          for (const [dx, dy] of STAMPS[L.sel]) b[((y + dy) % H) * W + ((x + dx) % W)] = '1';
          L.sel = 0;
        } else {
          b[y * W + x] = b[y * W + x] === '1' ? '0' : '1';
        }
        L.board = b.join(''); changed();
      } else if (act[e.name]) act[e.name]();
    }

    // running
    if (L.run) {
      const period = Math.max(1, Math.floor(w.hz / SPEEDS[L.speed]));
      L.acc += 1;
      if (L.acc >= period) { L.acc = 0; doStep(); }
    }

    // paint changed cells
    if (L.shown !== L.board) {
      for (let i = 0; i < N; i++) {
        if (L.shown[i] !== L.board[i]) {
          const id = w.ids.get(cellName(i));
          if (id !== undefined) w.get(id, 'sprite').color = L.board[i] === '1' ? ALIVE : DEAD;
        }
      }
      L.shown = L.board;
    }

    // panel texts
    const txt = (name, s) => {
      const id = w.ids.get(name);
      if (id !== undefined) { const l = w.get(id, 'label'); const t = s.replace(/ /g, '_'); if (l.text !== t) l.text = t; }
    };
    let alive = 0;
    for (let i = 0; i < N; i++) if (L.board[i] === '1') alive++;
    txt('t_gen', 'Generation ' + L.gen);
    txt('t_alive', 'Alive ' + alive);
    txt('t_speed', 'Speed ' + SPEEDS[L.speed]);
    txt('t_cell', L.cx < 0 ? 'Cell -,-' : 'Cell ' + L.cx + ',' + L.cy);
    txt('t_stable', L.stable ? 'Stable' : ' ');
    txt('play', L.run ? 'Pause' : 'Play');
    for (const s of [1, 2, 3]) {
      const id = w.ids.get(PAT_BTN[s]);
      const c = L.sel === s ? '#d9822b' : '#2f6f8f';
      const sp = w.get(id, 'sprite');
      if (sp.color !== c) sp.color = c;
    }
  });
};
