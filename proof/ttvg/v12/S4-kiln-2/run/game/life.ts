const N = 1200, W = 40, H = 30, CS = 0.4;
const SPEEDS = [1, 2, 5, 10, 30];
const BTN = ['play', 'step', 'clear', 'random', 'slower', 'faster', 'undo', 'glider', 'blinker', 'block'];
const PATS = [
  [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  [[0, 0], [1, 0], [2, 0]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
];
const ints = ['running', 'gen', 'sidx', 'acc', 'stable', 'sel', 'was', 'drag', 'target', 'esc', 'seen', 'init'];

export default (k) => {
  k.component('game', 'life state', [
    ...ints.map((name) => ({ name, type: 'int', def: name === 'sidx' ? 2 : 0 })),
    { name: 'board', type: 'str', def: '' },
    { name: 'hist', type: 'str', def: '' },
  ]);

  const step = (b) => {
    const out = new Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (dx || dy) n += b[((y + dy + H) % H) * W + ((x + dx + W) % W)] === '1' ? 1 : 0;
      }
      const a = b[y * W + x] === '1';
      out[y * W + x] = (a ? n === 2 || n === 3 : n === 3) ? '1' : '0';
    }
    return out.join('');
  };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    if (!g.init) {
      g.init = 1;
      g.board = '0'.repeat(N);
      for (let i = 1; i < N; i++) {
        const id = w.spawn('cell' + i);
        w.add(id, 'pos', { x: k.fx((i % W) * CS + 0.015), y: k.fx(Math.trunc(i / W) * CS + 0.015), z: 0 });
        w.add(id, 'box', { w: k.fx(0.37), h: k.fx(0.37), d: k.fx(1) });
        w.add(id, 'sprite', { glyph: '', color: '#1b1f27', image: '', mesh: '' });
        w.add(id, 'tag', { name: 'cell' });
      }
      g.seen = w.events.length;
    }
    const push = () => {
      const arr = g.hist ? g.hist.split(',') : [];
      arr.push(g.board);
      while (arr.length > 20) arr.shift();
      g.hist = arr.join(',');
    };
    const evs = new Set();
    for (let i = g.seen; i < w.events.length; i++) evs.add(w.events[i].name);
    g.seen = w.events.length;

    // pointer
    const ptr = w.pointer;
    let px = -1, py = -1, cx = -1, cy = -1;
    if (ptr) {
      px = ptr.x / k.ONE; py = ptr.y / k.ONE;
      if (px >= 0 && py >= 0 && px < W * CS && py < H * CS) { cx = Math.floor(px / CS); cy = Math.floor(py / CS); }
    }
    const onBoard = cx >= 0;

    // events
    if (evs.has('e_play')) { g.running = g.running ? 0 : 1; g.acc = 0; }
    if (evs.has('e_step') && !g.running) {
      const nb = step(g.board);
      g.stable = nb === g.board ? 1 : 0; g.board = nb; g.gen += 1;
    }
    if (evs.has('e_clear')) { push(); g.board = '0'.repeat(N); g.gen = 0; g.running = 0; g.stable = 0; }
    if (evs.has('e_random')) {
      push();
      const o = [];
      for (let i = 0; i < N; i++) o.push(w.rand() % 3 === 0 ? '1' : '0');
      g.board = o.join(''); g.stable = 0;
    }
    if (evs.has('e_slower') && g.sidx > 0) g.sidx -= 1;
    if (evs.has('e_faster') && g.sidx < 4) g.sidx += 1;
    if (evs.has('e_undo') && g.hist) {
      const arr = g.hist.split(',');
      g.board = arr.pop(); g.hist = arr.join(','); g.stable = 0;
    }
    if (evs.has('e_glider')) g.sel = 1;
    if (evs.has('e_blinker')) g.sel = 2;
    if (evs.has('e_block')) g.sel = 3;
    const esc = w.on('escape') ? 1 : 0;
    if (esc && !g.esc) g.sel = 0;
    g.esc = esc;

    // mouse
    const down = w.on('mouse') ? 1 : 0;
    if (down && !g.was) {
      g.drag = 0;
      if (onBoard) {
        push(); g.stable = 0;
        const b = g.board.split('');
        if (g.sel) {
          for (const [dx, dy] of PATS[g.sel - 1]) b[((cy + dy) % H) * W + ((cx + dx) % W)] = '1';
          g.sel = 0;
        } else {
          g.target = b[cy * W + cx] === '1' ? 0 : 1;
          b[cy * W + cx] = g.target ? '1' : '0';
          g.drag = 1;
        }
        g.board = b.join('');
      }
    } else if (down && g.drag && onBoard) {
      const i = cy * W + cx, c = g.target ? '1' : '0';
      if (g.board[i] !== c) {
        g.board = g.board.slice(0, i) + c + g.board.slice(i + 1); g.stable = 0;
      }
    }
    if (!down) g.drag = 0;
    g.was = down;

    // running
    if (g.running) {
      g.acc += 1;
      if (g.acc * SPEEDS[g.sidx] >= 60) {
        g.acc = 0;
        const nb = step(g.board);
        g.gen += 1;
        if (nb === g.board) { g.stable = 1; g.running = 0; }
        g.board = nb;
      }
    }

    // draw
    let alive = 0;
    const cells = w.match('#cell');
    for (let i = 0; i < N && i < cells.length; i++) {
      const a = g.board[i] === '1';
      if (a) alive++;
      const s = w.get(cells[i], 'sprite');
      const c = a ? '#6fe38a' : '#1b1f27';
      if (s.color !== c) s.color = c;
    }
    const setText = (n, t) => { const l = w.get(w.ids.get(n), 'label'); if (l.text !== t) l.text = t; };
    setText('t_gen', 'Generation_' + g.gen);
    setText('t_alive', 'Alive_' + alive);
    setText('t_cell', onBoard ? 'Cell_' + cx + ',' + cy : 'Cell_-');
    setText('t_speed', 'Speed_' + SPEEDS[g.sidx]);
    setText('t_stable', g.stable ? 'Stable' : '_');
    setText('b_play', g.running ? 'Pause' : 'Play');
    BTN.forEach((n, i) => {
      const id = w.ids.get('b_' + n);
      const p = w.get(id, 'pos'), b = w.get(id, 'box');
      const x0 = p.x / k.ONE, y0 = p.y / k.ONE;
      const hover = ptr && px >= x0 && px < x0 + b.w / k.ONE && py >= y0 && py < y0 + b.h / k.ONE;
      const sel = (n === 'glider' && g.sel === 1) || (n === 'blinker' && g.sel === 2) || (n === 'block' && g.sel === 3);
      const c = sel ? '#d9a21b' : hover ? '#8ab4e8' : '#445566';
      const s = w.get(id, 'sprite');
      if (s.color !== c) s.color = c;
    });
  });
};
