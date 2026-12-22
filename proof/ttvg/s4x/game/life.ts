const W = 40, H = 30, N = 1200;
const BTN = ['play','step','clear','random','slower','faster','undo','glider','blinker','block'];
const SPEEDS = [1, 2, 5, 10, 30];
const PATS = [
  [[1,0],[2,1],[0,2],[1,2],[2,2]],
  [[0,0],[1,0],[2,0]],
  [[0,0],[1,0],[0,1],[1,1]],
];
const ALIVE = '#7CFC00', DEAD = '#1b1f2a';

export default (k) => {
  k.component('life', 'board state', [
    { name: 'cells', type: 'str', def: '' },
    { name: 'shown', type: 'str', def: '' },
    { name: 'hist', type: 'str', def: '' },
    { name: 'run', type: 'int', def: 0 },
    { name: 'gen', type: 'int', def: 0 },
    { name: 'spd', type: 'int', def: 2 },
    { name: 'acc', type: 'int', def: 0 },
    { name: 'seen', type: 'int', def: 0 },
    { name: 'md', type: 'int', def: 0 },
    { name: 'paint', type: 'int', def: -1 },
    { name: 'sel', type: 'int', def: 0 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'rng', type: 'int', def: 12345 },
    { name: 'esc', type: 'int', def: 0 },
    { name: 'init', type: 'int', def: 0 },
    { name: 'lx', type: 'int', def: 0 },
    { name: 'ly', type: 'int', def: 0 },
  ]);

  const setText = (w, name, t) => { const id = w.ids.get(name); if (id !== undefined) w.get(id, 'label').text = t; };

  k.system((w) => {
    const gid = w.ids.get('game');
    const g = w.get(gid, 'life');
    if (!g.init) {
      g.init = 1;
      g.cells = '0'.repeat(N);
      g.shown = '0'.repeat(N);
      for (let i = 0; i < N; i++) {
        const id = w.spawn('cell' + i);
        w.add(id, 'pos', { x: k.fx(i % W) + k.fx(0.04), y: k.fx(Math.floor(i / W)) + k.fx(0.04), z: 0 });
        w.add(id, 'box', { w: k.fx(0.92), h: k.fx(0.92), d: k.fx(1) });
        w.add(id, 'sprite', { glyph: '', color: DEAD, image: '', mesh: '' });
      }
    }

    const push = () => {
      const parts = g.hist === '' ? [] : g.hist.split('|');
      parts.push(g.cells);
      while (parts.length > 20) parts.shift();
      g.hist = parts.join('|');
    };
    const setCells = (s) => { g.cells = s; g.stable = 0; };
    const doStep = () => {
      const c = g.cells;
      let out = '';
      for (let i = 0; i < N; i++) {
        const x = i % W, y = Math.floor(i / W);
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (c[((y + dy + H) % H) * W + ((x + dx + W) % W)] === '1') n++;
        }
        out += (n === 3 || (n === 2 && c[i] === '1')) ? '1' : '0';
      }
      g.gen += 1;
      if (out === c) { g.stable = 1; g.run = 0; } else { g.stable = 0; g.cells = out; }
    };
    const alter = (fn) => { push(); const a = g.cells.split(''); fn(a); setCells(a.join('')); };

    // button events
    const evs = w.events;
    for (; g.seen < evs.length; g.seen++) {
      const name = evs[g.seen].name;
      if (name === 'play') { g.run = g.run ? 0 : 1; g.acc = 0; }
      else if (name === 'step') { if (!g.run) doStep(); }
      else if (name === 'clear') { setCells('0'.repeat(N)); g.gen = 0; g.run = 0; }
      else if (name === 'random') {
        alter((a) => { for (let i = 0; i < N; i++) { g.rng = (g.rng * 16807) % 2147483647; a[i] = (g.rng % 100) < 20 ? '1' : '0'; } });
      }
      else if (name === 'slower') { if (g.spd > 0) g.spd--; }
      else if (name === 'faster') { if (g.spd < 4) g.spd++; }
      else if (name === 'undo') {
        if (g.hist !== '') {
          const parts = g.hist.split('|');
          const last = parts.pop();
          g.hist = parts.join('|');
          setCells(last);
        }
      }
      else if (name === 'glider') g.sel = 1;
      else if (name === 'blinker') g.sel = 2;
      else if (name === 'block') g.sel = 3;
    }

    // escape
    const esc = w.on('escape') ? 1 : 0;
    if (esc && !g.esc) g.sel = 0;
    g.esc = esc;

    // pointer
    const p = w.pointer;
    let cx = -1, cy = -1, px = -1000, py = -1000;
    if (p) {
      px = p.x / k.ONE; py = p.y / k.ONE;
      cx = Math.floor(px); cy = Math.floor(py);
    }
    const onBoard = p && cx >= 0 && cx < W && cy >= 0 && cy < H;
    const m = w.on('mouse') ? 1 : 0;
    const press = m && !g.md;
    if (press && onBoard) {
      const idx = cy * W + cx;
      if (g.sel > 0) {
        const pat = PATS[g.sel - 1];
        g.sel = 0;
        g.paint = -1;
        alter((a) => { for (const [dx, dy] of pat) a[((cy + dy) % H) * W + ((cx + dx) % W)] = '1'; });
      } else {
        const v = g.cells[idx] === '1' ? 0 : 1;
        g.paint = v;
        alter((a) => { a[idx] = v ? '1' : '0'; });
      }
    } else if (p && g.paint >= 0 && (m || g.md)) {
      // Every cell on the way from where the pointer was a tick ago, the tick it is let go in too.
      const x0 = g.lx / k.ONE, y0 = g.ly / k.ONE, n = Math.max(1, Math.ceil(Math.max(Math.abs(px - x0), Math.abs(py - y0)) * 16));
      const ch = g.paint ? '1' : '0', a = g.cells.split('');
      for (let i = 0; i <= n; i++) {
        const x = Math.floor(x0 + (px - x0) * i / n), y = Math.floor(y0 + (py - y0) * i / n);
        if (x >= 0 && x < W && y >= 0 && y < H) a[y * W + x] = ch;
      }
      const s = a.join('');
      if (s !== g.cells) setCells(s);
    }
    if (p) { g.lx = p.x; g.ly = p.y; }
    if (!m) g.paint = -1;
    g.md = m;

    // generations
    if (g.run) {
      g.acc += g.spd === 1 ? 1 : SPEEDS[g.spd];
      while (g.acc >= w.hz && g.run) { g.acc -= w.hz; doStep(); }
    }

    // render cells
    if (g.cells !== g.shown) {
      for (let i = 0; i < N; i++) {
        if (g.cells[i] !== g.shown[i]) {
          const id = w.ids.get('cell' + i);
          w.get(id, 'sprite').color = g.cells[i] === '1' ? ALIVE : DEAD;
        }
      }
      g.shown = g.cells;
    }

    // buttons look
    for (let b = 0; b < BTN.length; b++) {
      const id = w.ids.get('b_' + BTN[b]);
      const bp = w.get(id, 'pos'), bb = w.get(id, 'box');
      const x0 = bp.x / k.ONE, y0 = bp.y / k.ONE, x1 = x0 + bb.w / k.ONE, y1 = y0 + bb.h / k.ONE;
      const hover = p && px >= x0 && px < x1 && py >= y0 && py < y1;
      const selected = b >= 7 && g.sel === b - 6;
      w.get(id, 'sprite').color = selected ? '#e0a020' : hover ? '#5a8fd8' : (b === 0 && g.run ? '#2f7a3a' : '#33445c');
    }
    setText(w, 'b_play', g.run ? 'Pause' : 'Play');
    let alive = 0;
    for (let i = 0; i < N; i++) if (g.cells[i] === '1') alive++;
    setText(w, 't_gen', 'Generation_' + g.gen);
    setText(w, 't_alive', 'Alive_' + alive);
    setText(w, 't_cell', onBoard ? 'Cell_' + cx + ',' + cy : 'Cell_-');
    setText(w, 't_speed', 'Speed_' + SPEEDS[g.spd]);
    setText(w, 't_stable', g.stable ? 'Stable' : '_');
  });
};
