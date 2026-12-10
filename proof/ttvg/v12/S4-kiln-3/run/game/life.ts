const W = 40, H = 30, N = 1200;
const SPEEDS = [1, 2, 5, 10, 30];
const PAT: Record<string, number[][]> = {
  glider: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  blinker: [[0, 0], [1, 0], [2, 0]],
  block: [[0, 0], [1, 0], [0, 1], [1, 1]],
};
const PATS = ['glider', 'blinker', 'block'];
const BTN = ['play', 'step', 'clear', 'random', 'slower', 'faster', 'undo', 'glider', 'blinker', 'block'];
const ALIVE = '#7CFC00', DEAD = '#1b1f27';

export default (k) => {
  k.component('life', 'board state', [
    { name: 'board', type: 'str', def: '' },
    { name: 'shown', type: 'str', def: '' },
    { name: 'undo', type: 'str', def: '' },
    { name: 'cur', type: 'str', def: '' },
    ...['init', 'gen', 'run', 'stable', 'speedi', 'cnt', 'evi', 'md', 'pv', 'sel', 'esc'].map((name) => ({ name, type: 'int', def: 0 })),
  ]);
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'life');
    if (!g.init) {
      g.init = 1;
      g.board = '0'.repeat(N);
      g.shown = '2'.repeat(N);
      g.speedi = 2;
      for (let i = 0; i < N; i++) {
        const id = w.spawn('c' + i);
        w.add(id, 'box', { w: k.fx(0.92), h: k.fx(0.92), d: k.ONE });
        w.add(id, 'sprite', { glyph: '', color: DEAD, image: '', mesh: '' });
        w.add(id, 'pos', { x: k.fx(i % W + 0.04), y: k.fx(Math.floor(i / W) + 0.04), z: 0 });
      }
    }
    const b = g.board.split('');
    const touch = (i, v, diff) => { if (b[i] !== v) { diff.push(i + ':' + b[i]); b[i] = v; } };
    const pushUndo = (diff) => {
      if (!diff.length) return;
      const list = g.undo ? g.undo.split('|') : [];
      list.push(diff.join(','));
      while (list.length > 20) list.shift();
      g.undo = list.join('|');
    };
    const doStep = () => {
      const nx = new Array(N);
      for (let i = 0; i < N; i++) {
        const x = i % W, y = Math.floor(i / W);
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (dx || dy) { if (b[((y + dy + H) % H) * W + (x + dx + W) % W] === '1') n++; }
        }
        nx[i] = (b[i] === '1' ? (n === 2 || n === 3) : n === 3) ? '1' : '0';
      }
      let same = true;
      for (let i = 0; i < N; i++) if (nx[i] !== b[i]) { same = false; break; }
      for (let i = 0; i < N; i++) b[i] = nx[i];
      g.gen += 1;
      if (same) { g.stable = 1; g.run = 0; }
    };

    // events from buttons and keys
    const evs = w.events.slice(g.evi);
    g.evi = w.events.length;
    for (const ev of evs) {
      const nm = ev.name;
      if (nm === 'play') { if (g.run) g.run = 0; else { g.run = 1; g.cnt = 0; } }
      else if (nm === 'step') { if (!g.run) doStep(); }
      else if (nm === 'clear') {
        const d = []; for (let i = 0; i < N; i++) touch(i, '0', d);
        pushUndo(d); g.gen = 0; g.run = 0; g.stable = 0;
      } else if (nm === 'random') {
        const d = []; for (let i = 0; i < N; i++) touch(i, w.rand() % 3 === 0 ? '1' : '0', d);
        pushUndo(d); g.stable = 0;
      } else if (nm === 'slower') { if (g.speedi > 0) g.speedi -= 1; }
      else if (nm === 'faster') { if (g.speedi < 4) g.speedi += 1; }
      else if (nm === 'undo') {
        if (g.undo) {
          const list = g.undo.split('|');
          const e = list.pop();
          g.undo = list.join('|');
          for (const part of e.split(',')) { const [i, v] = part.split(':'); b[Number(i)] = v; }
          g.stable = 0;
        }
      } else if (PATS.indexOf(nm) >= 0) g.sel = PATS.indexOf(nm) + 1;
    }
    const esc = w.on('escape') ? 1 : 0;
    if (esc && !g.esc) g.sel = 0;
    g.esc = esc;

    // mouse on the board
    const m = w.on('mouse') ? 1 : 0;
    const p = w.pointer;
    let cx = -1, cy = -1;
    if (p && p.x >= 0 && p.y >= 0 && p.x < k.fx(W) && p.y < k.fx(H)) {
      cx = Math.trunc(p.x / k.ONE); cy = Math.trunc(p.y / k.ONE);
    }
    if (m && !g.md) {
      if (cx < 0) g.md = 3;
      else if (g.sel) {
        const d = [];
        for (const [dx, dy] of PAT[PATS[g.sel - 1]]) touch(((cy + dy) % H) * W + (cx + dx) % W, '1', d);
        pushUndo(d); g.sel = 0; g.md = 2; g.stable = 0;
      } else {
        g.pv = b[cy * W + cx] === '1' ? 0 : 1;
        g.md = 1; g.cur = '';
      }
    }
    if (m && g.md === 1 && cx >= 0) {
      const d = g.cur ? g.cur.split(',') : [];
      const before = d.length;
      touch(cy * W + cx, g.pv ? '1' : '0', d);
      if (d.length !== before) { g.cur = d.join(','); g.stable = 0; }
    }
    if (!m && g.md) {
      if (g.md === 1 && g.cur) pushUndo(g.cur.split(','));
      g.md = 0; g.cur = '';
    }

    // generations running
    if (g.run) {
      g.cnt += 1;
      if (g.cnt >= Math.floor(w.hz / SPEEDS[g.speedi])) { g.cnt = 0; doStep(); }
    }

    g.board = b.join('');
    // draw cells
    const sh = g.shown.split('');
    let alive = 0, changed = false;
    for (let i = 0; i < N; i++) {
      if (b[i] === '1') alive++;
      if (sh[i] !== b[i]) {
        sh[i] = b[i]; changed = true;
        w.get(w.ids.get('c' + i), 'sprite').color = b[i] === '1' ? ALIVE : DEAD;
      }
    }
    if (changed) g.shown = sh.join('');

    // panel
    w.get(w.ids.get('genl'), 'label').text = 'Generation_' + g.gen;
    w.get(w.ids.get('alivel'), 'label').text = 'Alive_' + alive;
    w.get(w.ids.get('speedl'), 'label').text = 'Speed_' + SPEEDS[g.speedi] + '/s';
    w.get(w.ids.get('celll'), 'label').text = cx >= 0 ? 'Cell_' + cx + ',' + cy : 'Cell_-';
    w.get(w.ids.get('stablel'), 'label').text = g.stable ? 'Stable' : '_';
    w.get(w.ids.get('play'), 'label').text = g.run ? 'Pause' : 'Play';
    for (const nm of BTN) {
      const id = w.ids.get(nm);
      const pos = w.get(id, 'pos'), bx = w.get(id, 'box');
      const hover = p && p.x >= pos.x && p.x < pos.x + bx.w && p.y >= pos.y && p.y < pos.y + bx.h;
      const pi = PATS.indexOf(nm);
      const sel = pi >= 0 && g.sel === pi + 1;
      w.get(id, 'sprite').color = sel ? (hover ? '#ffb347' : '#d9822b') : (hover ? '#6fa3ee' : '#3a5a8c');
    }
  });
};
