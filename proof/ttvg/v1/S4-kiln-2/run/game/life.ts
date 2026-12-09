const W = 40, H = 30, N = 1200;
const SPEEDS = [1, 2, 5, 10, 30];
const PATS = {
  glider: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  blinker: [[0, 0], [1, 0], [2, 0]],
  block: [[0, 0], [1, 0], [0, 1], [1, 1]],
};
const EMPTY = '0'.repeat(N);

export default (k) => {
  k.component('game', 'life state', [
    { name: 'init', type: 'int', def: 0 },
    { name: 'seen', type: 'int', def: 0 },
    { name: 'running', type: 'int', def: 0 },
    { name: 'sp', type: 'int', def: 2 },
    { name: 'gen', type: 'int', def: 0 },
    { name: 'acc', type: 'int', def: 0 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'sel', type: 'str', def: '' },
    { name: 'rs', type: 'int', def: 12345 },
    { name: 'board', type: 'str', def: EMPTY },
    { name: 'shown', type: 'str', def: '' },
    { name: 'hist', type: 'str', def: '' },
    { name: 'last', type: 'str', def: '-,-' },
    { name: 'held', type: 'str', def: '' },
  ]);

  const nextGen = (b) => {
    let out = '';
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const xx = (x + dx + W) % W, yy = (y + dy + H) % H;
            if (b.charCodeAt(yy * W + xx) === 49) n++;
          }
        }
        const alive = b.charCodeAt(y * W + x) === 49;
        out += (alive ? n === 2 || n === 3 : n === 3) ? '1' : '0';
      }
    }
    return out;
  };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'game');
    const ent = (n) => w.ids.get(n);
    const setLabel = (n, t) => { w.get(ent(n), 'label').text = t; };
    const setColor = (n, c) => { w.get(ent(n), 'sprite').color = c; };

    const snapshot = () => {
      const parts = g.hist ? g.hist.split(',') : [];
      parts.push(g.board);
      while (parts.length > 20) parts.shift();
      g.hist = parts.join(',');
    };
    const edited = () => { g.stable = 0; };
    const doStep = () => {
      const nb = nextGen(g.board);
      g.gen += 1;
      if (nb === g.board) { g.running = 0; g.stable = 1; }
      else g.stable = 0;
      g.board = nb;
      g.acc = 0;
    };

    // keyboard: raw key names, edge-detected
    // the engine only has left/right/up/down/a/b/enter; a, b and enter are
    // handled by the buttons' key= (Play, Step/drop selection, Undo)
    const KEYS = {
      left: 'slower', right: 'faster', up: 'random', down: 'clear',
    };
    const prev = g.held ? g.held.split(' ') : [];
    const nowHeld = [];
    const keyEvents = [];
    for (const key of Object.keys(KEYS)) {
      if (w.on(key)) {
        nowHeld.push(key);
        if (prev.indexOf(key) < 0) keyEvents.push(KEYS[key]);
      }
    }
    g.held = nowHeld.join(' ');
    const queue = [];
    for (; g.seen < w.events.length; g.seen++) queue.push(w.events[g.seen]);
    for (const ke of keyEvents) queue.push({ name: ke, a: '' });

    for (const e of queue) {
      const nm = e.name;
      if (nm === 'esc') {
        g.sel = '';
      } else if (nm === 'cell') {
        const i = parseInt(e.a.slice(4), 10) - 1;
        if (!(i >= 0 && i < N)) continue;
        const cx = i % W, cy = Math.floor(i / W);
        g.last = cx + ',' + cy;
        snapshot();
        if (g.sel) {
          let b = g.board.split('');
          for (const [dx, dy] of PATS[g.sel]) b[((cy + dy) % H) * W + ((cx + dx) % W)] = '1';
          g.board = b.join('');
          g.sel = '';
        } else {
          const b = g.board.split('');
          b[i] = b[i] === '1' ? '0' : '1';
          g.board = b.join('');
        }
        edited();
      } else if (nm === 'play') {
        g.running = g.running ? 0 : 1;
        g.acc = 0;
        if (g.running) g.stable = 0;
      } else if (nm === 'step') {
        if (g.sel) g.sel = '';
        else if (!g.running) doStep();
      } else if (nm === 'clear') {
        snapshot();
        g.board = EMPTY; g.gen = 0; g.running = 0; edited();
      } else if (nm === 'random') {
        snapshot();
        let s = g.rs, b = '';
        for (let i = 0; i < N; i++) {
          s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
          b += ((s >>> 8) % 3) === 0 ? '1' : '0';
        }
        g.rs = s; g.board = b; edited();
      } else if (nm === 'slower') {
        if (g.sp > 0) g.sp -= 1;
      } else if (nm === 'faster') {
        if (g.sp < 4) g.sp += 1;
      } else if (nm === 'undo') {
        if (g.hist) {
          const parts = g.hist.split(',');
          g.board = parts.pop();
          g.hist = parts.join(',');
          edited();
        }
      } else if (nm === 'glider' || nm === 'blinker' || nm === 'block') {
        g.sel = g.sel === nm ? '' : nm;
      }
    }

    if (g.running) {
      g.acc += 1;
      if (g.acc * SPEEDS[g.sp] >= w.hz) doStep();
    }

    // draw
    if (g.shown !== g.board) {
      let alive = 0;
      for (let i = 0; i < N; i++) {
        const on = g.board.charCodeAt(i) === 49;
        if (on) alive++;
        if (g.shown === '' || (g.shown.charCodeAt(i) === 49) !== on) {
          const id = ent('cell' + (i + 1));
          w.get(id, 'sprite').color = on ? '#7CFC00' : '#1b1b24';
        }
      }
      g.shown = g.board;
      setLabel('alivel', 'Alive_' + alive);
    }
    setLabel('genl', 'Generation_' + g.gen);
    setLabel('play', g.running ? 'Pause' : 'Play');
    setColor('play', g.running ? '#c52' : '#2a6');
    setLabel('speedl', 'Speed_' + SPEEDS[g.sp]);
    setLabel('celll', 'Cell_' + g.last);
    setLabel('stablel', g.stable ? 'Stable' : '_');
    for (const p of ['glider', 'blinker', 'block']) setColor(p, g.sel === p ? '#e4e' : '#535');
  });
};
