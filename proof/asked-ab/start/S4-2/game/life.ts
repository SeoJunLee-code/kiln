export default (k) => {
  const W = 40, H = 30, N = W * H;
  const SPEEDS = [1, 2, 5, 10, 30];
  const ints = ['init', 'running', 'speed', 'acc', 'gen', 'stable', 'sel', 'pm', 'pe', 'paint', 'last'];
  k.component('game', 'life state', [
    ...ints.map((name) => ({ name, type: 'int', def: 0 })),
    { name: 'board', type: 'str', def: '' },
    { name: 'hist', type: 'str', def: '' },
  ]);
  k.component('cell', 'a cell', [{ name: 'i', type: 'int', def: 0 }]);
  const PATS = {
    1: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
    2: [[0, 0], [1, 0], [2, 0]],
    3: [[0, 0], [1, 0], [0, 1], [1, 1]],
  };
  const count = (b) => { let n = 0; for (let i = 0; i < N; i++) if (b[i] === '1') n++; return n; };
  const gens = (b) => {
    const o = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (dx || dy) n += b[((y + dy + H) % H) * W + ((x + dx + W) % W)] === '1' ? 1 : 0;
      }
      const a = b[y * W + x] === '1';
      o.push((a ? n === 2 || n === 3 : n === 3) ? '1' : '0');
    }
    return o.join('');
  };
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    if (!g.init) {
      g.init = 1; g.speed = 2; g.board = '0'.repeat(N);
      for (let i = 0; i < N; i++) {
        const id = w.spawn('c' + i);
        w.add(id, 'pos', { x: k.fx((i % W) + 0.04), y: k.fx(Math.floor(i / W) + 0.04), z: 0 });
        w.add(id, 'box', { w: k.fx(0.92), h: k.fx(0.92), d: k.ONE });
        w.add(id, 'sprite', { glyph: '.', color: '#1c1c24', image: '', mesh: '' });
        w.add(id, 'cell', { i });
      }
    }
    const push = () => {
      const h = g.hist ? g.hist.split(';') : [];
      h.push(g.board);
      while (h.length > 20) h.shift();
      g.hist = h.join(';');
    };
    const set = (b) => { g.board = b; g.stable = 0; };
    const step = () => {
      const nb = gens(g.board);
      g.gen += 1;
      if (nb === g.board) { g.stable = 1; g.running = 0; } else g.stable = 0;
      g.board = nb;
    };
    const seen = new Set();
    for (const e of w.events) {
      if (e.tick !== w.tick - 1 || seen.has(e.name)) continue;
      seen.add(e.name);
      const n = e.name;
      if (n === 'b_play') { g.running = g.running ? 0 : 1; g.acc = 0; }
      else if (n === 'b_step') { if (!g.running) step(); }
      else if (n === 'b_clear') { push(); set('0'.repeat(N)); g.gen = 0; g.running = 0; }
      else if (n === 'b_random') {
        push(); const o = [];
        for (let i = 0; i < N; i++) o.push(w.rand() % 3 === 0 ? '1' : '0');
        set(o.join(''));
      }
      else if (n === 'b_slower') g.speed = Math.max(0, g.speed - 1);
      else if (n === 'b_faster') g.speed = Math.min(4, g.speed + 1);
      else if (n === 'b_undo') {
        const h = g.hist ? g.hist.split(';') : [];
        if (h.length) { set(h.pop()); g.hist = h.join(';'); }
      }
      else if (n === 'b_glider') g.sel = 1;
      else if (n === 'b_blinker') g.sel = 2;
      else if (n === 'b_block') g.sel = 3;
    }
    const esc = w.on('escape') ? 1 : 0;
    if (esc && !g.pe) g.sel = 0;
    g.pe = esc;
    if (g.running) {
      g.acc += SPEEDS[g.speed];
      if (g.acc >= w.hz) { g.acc -= w.hz; step(); }
    }
    // mouse
    const p = w.pointer;
    let cx = -1, cy = -1;
    if (p) {
      const px = Math.floor(p.x / k.ONE), py = Math.floor(p.y / k.ONE);
      if (px >= 0 && px < W && py >= 0 && py < H) { cx = px; cy = py; }
    }
    const down = w.on('mouse') ? 1 : 0;
    const ci = cx >= 0 ? cy * W + cx : -1;
    const edit = (i, v) => { g.board = g.board.slice(0, i) + v + g.board.slice(i + 1); g.stable = 0; };
    if (down && !g.pm && ci >= 0) {
      push();
      if (g.sel) {
        const b = g.board.split('');
        for (const [dx, dy] of PATS[g.sel]) b[((cy + dy) % H) * W + ((cx + dx) % W)] = '1';
        set(b.join('')); g.sel = 0; g.paint = -1;
      } else {
        g.paint = g.board[ci] === '1' ? 0 : 1;
        edit(ci, String(g.paint)); g.last = ci;
      }
    } else if (down && g.pm && g.paint >= 0 && ci >= 0 && ci !== g.last) {
      edit(ci, String(g.paint)); g.last = ci;
    }
    g.pm = down;
    // draw
    const b = g.board;
    for (const id of w.query('cell', 'sprite')) {
      const c = w.get(id, 'cell');
      w.get(id, 'sprite').color = b[c.i] === '1' ? '#7CFC8C' : '#1c1c24';
    }
    const lab = (n, t) => { w.get(w.ids.get(n), 'label').text = t; };
    lab('genl', 'Generation_' + g.gen);
    lab('alivel', 'Alive_' + count(b));
    lab('celll', ci >= 0 ? 'Cell_' + cx + ',' + cy : 'Cell_-');
    lab('speedl', 'Speed_' + SPEEDS[g.speed]);
    lab('stablel', g.stable ? 'Stable' : '_');
    lab('play', g.running ? 'Pause' : 'Play');
    for (const [n, v] of [['glider', 1], ['blinker', 2], ['block', 3]]) {
      w.get(w.ids.get(n), 'sprite').color = g.sel === v ? '#c0802a' : '#3a4a7a';
    }
  });
};
