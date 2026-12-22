const W = 40, H = 30, N = 1200;
const SPEEDS = [1, 2, 5, 10, 30];
const PATS = [
  [],
  [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  [[0, 0], [1, 0], [2, 0]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
];
const NAMES = ['', 'pglider', 'pblinker', 'pblock'];

function nextBoard(b: string): string {
  let out = '';
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const rr = (r + dr + H) % H, cc = (c + dc + W) % W;
          if (b.charCodeAt(rr * W + cc) === 49) n++;
        }
      }
      const alive = b.charCodeAt(r * W + c) === 49;
      out += (alive ? (n === 2 || n === 3) : n === 3) ? '1' : '0';
    }
  }
  return out;
}

export default (k: any) => {
  k.component('life', 'life state', [
    { name: 'board', type: 'str', def: '' },
    { name: 'hist', type: 'str', def: '' },
    { name: 'init', type: 'int', def: 0 },
    { name: 'running', type: 'int', def: 0 },
    { name: 'gen', type: 'int', def: 0 },
    { name: 'speed', type: 'int', def: 2 },
    { name: 'timer', type: 'int', def: 0 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'sel', type: 'int', def: 0 },
    { name: 'mdown', type: 'int', def: 0 },
    { name: 'paint', type: 'int', def: -1 },
    { name: 'seed', type: 'int', def: 12345 },
    { name: 'seen', type: 'int', def: -1 },
    { name: 'esc', type: 'int', def: 0 },
  ]);
  k.system((w: any) => {
    const gid = w.ids.get('game');
    const g = w.get(gid, 'life');
    if (!g.init) {
      g.init = 1;
      g.board = '0'.repeat(N);
      for (let i = 0; i < N; i++) {
        const id = w.spawn('c' + i);
        w.add(id, 'pos', { x: k.fx(i % W), y: k.fx(Math.trunc(i / W)), z: 0 });
        w.add(id, 'box', { w: k.fx(0.92), h: k.fx(0.92), d: k.ONE });
        w.add(id, 'sprite', { glyph: '.', color: '#20242c', image: '', mesh: '' });
      }
    }
    const push = () => {
      const arr = g.hist ? g.hist.split(',') : [];
      arr.push(g.board);
      while (arr.length > 20) arr.shift();
      g.hist = arr.join(',');
    };
    const setCell = (i: number, ch: string) => {
      g.board = g.board.slice(0, i) + ch + g.board.slice(i + 1);
    };
    const doStep = () => {
      const nb = nextBoard(g.board);
      if (nb === g.board) { g.stable = 1; g.running = 0; }
      g.board = nb;
      g.gen += 1;
    };
    const act = (name: string) => {
      if (name === 'play') {
        g.running = g.running ? 0 : 1; g.timer = 0; g.stable = 0;
      } else if (name === 'step') {
        if (!g.running) doStep();
      } else if (name === 'clear') {
        push(); g.board = '0'.repeat(N); g.gen = 0; g.running = 0; g.stable = 0;
      } else if (name === 'random') {
        push();
        let s = '';
        for (let i = 0; i < N; i++) {
          g.seed = (g.seed * 75 + 74) % 65537;
          s += g.seed % 3 === 0 ? '1' : '0';
        }
        g.board = s; g.stable = 0;
      } else if (name === 'slower') {
        if (g.speed > 0) g.speed -= 1;
      } else if (name === 'faster') {
        if (g.speed < 4) g.speed += 1;
      } else if (name === 'undo') {
        const arr = g.hist ? g.hist.split(',') : [];
        if (arr.length) { g.board = arr.pop(); g.hist = arr.join(','); g.stable = 0; }
      } else {
        const n = NAMES.indexOf(name);
        if (n > 0) g.sel = g.sel === n ? 0 : n;
      }
    };
    let maxT = g.seen;
    for (const e of w.events) {
      if (e.tick > g.seen) {
        act(e.name);
        if (e.tick > maxT) maxT = e.tick;
      }
    }
    g.seen = maxT;

    const esc = w.on('escape') ? 1 : 0;
    if (esc && !g.esc) g.sel = 0;
    g.esc = esc;

    if (g.running) {
      g.timer += 1;
      if (g.timer >= Math.trunc(w.hz / SPEEDS[g.speed])) { g.timer = 0; doStep(); }
    }

    // pointer
    const p = w.pointer;
    let cc = -1, rr = -1;
    if (p && p.x >= 0 && p.y >= 0) {
      const c = Math.trunc(p.x / k.ONE), r = Math.trunc(p.y / k.ONE);
      if (c < W && r < H) { cc = c; rr = r; }
    }
    const down = w.on('mouse') ? 1 : 0;
    const i = rr * W + cc;
    if (down && !g.mdown) {
      if (cc >= 0) {
        push(); g.stable = 0;
        if (g.sel) {
          for (const [dx, dy] of PATS[g.sel]) {
            setCell(((rr + dy) % H) * W + ((cc + dx) % W), '1');
          }
          g.sel = 0; g.paint = -1;
        } else {
          const v = g.board[i] === '1' ? '0' : '1';
          setCell(i, v); g.paint = v === '1' ? 1 : 0;
        }
      } else g.paint = -1;
    } else if (down && g.paint >= 0 && cc >= 0) {
      const ch = g.paint ? '1' : '0';
      if (g.board[i] !== ch) { setCell(i, ch); g.stable = 0; }
    }
    if (!down) g.paint = -1;
    g.mdown = down;

    // render
    for (let j = 0; j < N; j++) {
      const s = w.get(w.ids.get('c' + j), 'sprite');
      const col = g.board[j] === '1' ? '#4cd964' : '#20242c';
      if (s.color !== col) s.color = col;
    }
    let alive = 0;
    for (let j = 0; j < N; j++) if (g.board[j] === '1') alive++;
    const lab = (n: string, t: string) => { w.get(w.ids.get(n), 'label').text = t; };
    lab('gen', 'Generation_' + g.gen);
    lab('alive', 'Alive_' + alive);
    lab('cell', cc >= 0 ? 'Cell_' + cc + ',' + rr : 'Cell_-');
    lab('speed', 'Speed_' + SPEEDS[g.speed] + '/s');
    lab('stable', g.stable ? 'Stable' : '_');
    lab('play', g.running ? 'Pause' : 'Play');
    for (let n = 1; n <= 3; n++) {
      const s = w.get(w.ids.get(NAMES[n]), 'sprite');
      const col = g.sel === n ? '#e0a020' : '#3a4a6a';
      if (s.color !== col) s.color = col;
    }
  });
};
