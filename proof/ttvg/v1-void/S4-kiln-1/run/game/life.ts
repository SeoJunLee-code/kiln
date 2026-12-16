export default (k) => {
  k.component('game', 'life state', [
    { name: 'init', type: 'int', def: 0 },
    { name: 'board', type: 'str', def: '' },
    { name: 'undo', type: 'str', def: '' },
    { name: 'gen', type: 'int', def: 0 },
    { name: 'running', type: 'int', def: 0 },
    { name: 'speed', type: 'int', def: 2 },
    { name: 'acc', type: 'int', def: 0 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'sel', type: 'int', def: 0 },
    { name: 'seed', type: 'int', def: 12345 },
    { name: 'seen', type: 'int', def: 0 },
    { name: 'cx', type: 'int', def: -1 },
    { name: 'cy', type: 'int', def: -1 },
    { name: 'keys', type: 'int', def: 0 },
  ]);
  const W = 40, H = 30, N = 1200;
  const SPEEDS = [1, 2, 5, 10, 30];
  const PATS = [
    [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
    [[0, 0], [1, 0], [2, 0]],
    [[0, 0], [1, 0], [0, 1], [1, 1]],
  ];
  const PN = ['glider', 'blinker', 'block'];
  const setb = (b, i, v) => b.slice(0, i) + v + b.slice(i + 1);
  const count = (b) => { let n = 0; for (let i = 0; i < N; i++) if (b[i] === '1') n++; return n; };
  const next = (b) => {
    let o = '';
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (dx || dy) if (b[((y + dy + H) % H) * W + ((x + dx + W) % W)] === '1') n++;
      }
      const a = b[y * W + x] === '1';
      o += (a ? (n === 2 || n === 3) : n === 3) ? '1' : '0';
    }
    return o;
  };
  k.system((w) => {
    const gid = w.ids.get('game');
    const g = w.get(gid, 'game');
    const ent = (n) => w.ids.get(n);
    if (!g.init) {
      g.init = 1;
      g.board = '0'.repeat(N);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const id = w.spawn('c_' + x + '_' + y);
        w.add(id, 'pos', { x: k.fx(x + 0.03), y: k.fx(y + 0.03), z: 0 });
        w.add(id, 'box', { w: k.fx(0.94), h: k.fx(0.94), d: k.fx(1) });
        w.add(id, 'sprite', { glyph: '.', color: '#1b2a3a', image: '', mesh: '' });
        w.add(id, 'button', { event: 'cell', action: 'none', key: '' });
      }
    }
    const push = () => {
      const list = g.undo ? g.undo.split(',') : [];
      list.push(g.board);
      while (list.length > 20) list.shift();
      g.undo = list.join(',');
    };
    const changed = () => { g.stable = 0; };
    const doStep = () => {
      const nb = next(g.board);
      if (nb === g.board) { g.stable = 1; g.running = 0; return; }
      g.board = nb; g.gen += 1; g.stable = 0;
      if (next(nb) === nb) { /* will be detected on following generation */ }
    };
    // events
    const evs = w.events;
    for (; g.seen < evs.length; g.seen++) {
      const e = evs[g.seen];
      const n = e.name;
      if (n === 'cell') {
        const nm = typeof e.a === 'string' ? e.a : (w.names[e.a] || '');
        const m = /^c_(\d+)_(\d+)$/.exec(nm);
        if (!m) continue;
        const cx = +m[1], cy = +m[2];
        g.cx = cx; g.cy = cy;
        push();
        if (g.sel > 0) {
          const p = PATS[g.sel - 1];
          let b = g.board;
          for (const [dx, dy] of p) b = setb(b, ((cy + dy) % H) * W + ((cx + dx) % W), '1');
          g.board = b; g.sel = 0;
        } else {
          const i = cy * W + cx;
          g.board = setb(g.board, i, g.board[i] === '1' ? '0' : '1');
        }
        changed();
      } else if (n === 'play') {
        if (w.on('z')) continue;
        g.running = g.running ? 0 : 1; g.acc = 0;
        if (g.running) g.stable = 0;
      } else if (n === 'step') {
        if (!g.running) doStep();
      } else if (n === 'clear') {
        push(); g.board = '0'.repeat(N); g.gen = 0; g.running = 0; changed();
      } else if (n === 'random') {
        push();
        let s = g.seed, b = '';
        for (let i = 0; i < N; i++) { s = (s * 48271) % 2147483647; b += (s % 3 === 0) ? '1' : '0'; }
        g.seed = s; g.board = b; changed();
      } else if (n === 'slower') {
        if (g.speed > 0) g.speed -= 1;
      } else if (n === 'faster') {
        if (g.speed < 4) g.speed += 1;
      } else if (n === 'undo') {
        if (g.undo) {
          const list = g.undo.split(',');
          g.board = list.pop(); g.undo = list.join(','); changed();
        }
      } else if (PN.indexOf(n) >= 0) {
        const s = PN.indexOf(n) + 1;
        g.sel = g.sel === s ? 0 : s;
      }
    }
    const KN = [['n'], ['c'], ['r'], ['z'], ['minus', '-'], ['plus', 'equal', '='], ['escape', 'esc']];
    let km = 0;
    const held = [];
    for (const raw of w.pressed) held.push(String(raw).toLowerCase().replace(/^(key|digit|numpad)/, ''));
    const ALT = { minus: ['-', 'subtract', 'numpadsubtract'], plus: ['+', 'add', 'equal', '=', 'numpadadd'], escape: ['esc'] };
    KN.forEach((names, i) => {
      const all = names.concat(...names.map((x) => ALT[x] || []));
      if (all.some((x) => w.on(x) || held.indexOf(x) >= 0)) km |= 1 << i;
    });
    const kp = (i) => (km & (1 << i)) !== 0 && (g.keys & (1 << i)) === 0;
    g.keys = km;
    if (kp(0) && !g.running) doStep();
    if (kp(1)) { push(); g.board = '0'.repeat(N); g.gen = 0; g.running = 0; changed(); }
    if (kp(2)) {
      push();
      let s = g.seed, b = '';
      for (let i = 0; i < N; i++) { s = (s * 48271) % 2147483647; b += (s % 3 === 0) ? '1' : '0'; }
      g.seed = s; g.board = b; changed();
    }
    if (kp(3) && g.undo) { const list = g.undo.split(','); g.board = list.pop(); g.undo = list.join(','); changed(); }
    if (kp(4) && g.speed > 0) g.speed -= 1;
    if (kp(5) && g.speed < 4) g.speed += 1;
    if (km & (1 << 6)) g.sel = 0;
    if (g.running) {
      g.acc += SPEEDS[g.speed];
      if (g.acc >= w.hz) { g.acc -= w.hz; doStep(); }
    }
    // render
    const b = g.board;
    for (let i = 0; i < N; i++) {
      const id = ent('c_' + (i % W) + '_' + Math.trunc(i / W));
      const s = w.get(id, 'sprite');
      const c = b[i] === '1' ? '#ffd23f' : '#1b2a3a';
      if (s.color !== c) s.color = c;
    }
    const setl = (n, t) => { const l = w.get(ent(n), 'label'); if (l.text !== t) l.text = t; };
    setl('play', g.running ? 'Pause' : 'Play');
    setl('genl', 'Generation_' + g.gen);
    setl('alivel', 'Alive_' + count(b));
    setl('celll', g.cx < 0 ? 'Cell_-,-' : 'Cell_' + g.cx + ',' + g.cy);
    setl('speedl', 'Speed_' + SPEEDS[g.speed]);
    setl('stablel', g.stable ? 'Stable' : '_');
    for (let j = 0; j < 3; j++) {
      const s = w.get(ent(PN[j]), 'sprite');
      const c = g.sel === j + 1 ? '#e07a1f' : '#35506b';
      if (s.color !== c) s.color = c;
    }
  });
};
