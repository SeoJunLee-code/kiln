const SPEEDS = [1, 2, 5, 10, 30];
const PATS = {
  glider: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  blinker: [[0, 0], [1, 0], [2, 0]],
  block: [[0, 0], [1, 0], [0, 1], [1, 1]],
};
const PATNO = { glider: 1, blinker: 2, block: 3 };
const W = 40, H = 30;

export default (k) => {
  k.component('cl', 'cell alive', [{ name: 'a', type: 'int', def: 0 }]);
  k.component('life', 'game state', [
    { name: 'gen', type: 'int', def: 0 },
    { name: 'run', type: 'int', def: 0 },
    { name: 'spd', type: 'int', def: 2 },
    { name: 'acc', type: 'int', def: 0 },
    { name: 'sel', type: 'int', def: 0 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'seen', type: 'int', def: 0 },
    { name: 'lc', type: 'int', def: -1 },
    { name: 'lr', type: 'int', def: -1 },
    { name: 'hist', type: 'str', def: '' },
    { name: 'keys', type: 'str', def: '' },
  ]);

  k.system((w) => {
    const gid = w.ids.get('game');
    const g = w.get(gid, 'life');
    const cells = w.query('cl');
    const snap = () => cells.map((id) => (w.get(id, 'cl').a ? '1' : '0')).join('');
    const load = (s) => { cells.forEach((id, i) => { w.get(id, 'cl').a = s[i] === '1' ? 1 : 0; }); };
    const push = () => {
      const h = g.hist ? g.hist.split(',') : [];
      h.push(snap());
      while (h.length > 20) h.shift();
      g.hist = h.join(',');
    };
    const step = () => {
      const s = snap();
      let out = '';
      for (let i = 0; i < W * H; i++) {
        const c = i % W, r = Math.trunc(i / W);
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (dx || dy) n += s[((r + dy + H) % H) * W + ((c + dx + W) % W)] === '1' ? 1 : 0;
        }
        out += (s[i] === '1' ? n === 2 || n === 3 : n === 3) ? '1' : '0';
      }
      g.gen += 1;
      if (out === s) { g.stable = 1; g.run = 0; }
      load(out);
    };
    const changed = () => { g.stable = 0; };

    // keyboard: edge-detected, state kept in the component
    const KEYS = [['space', 'play'], [' ', 'play'], ['n', 'step'], ['N', 'step'], ['c', 'clear'], ['C', 'clear'], ['r', 'random'], ['R', 'random'],
      ['minus', 'slower'], ['-', 'slower'], ['plus', 'faster'], ['+', 'faster'], ['equal', 'faster'], ['=', 'faster'], ['z', 'undo'], ['Z', 'undo'],
      ['escape', 'esc'], ['Escape', 'esc'], ['esc', 'esc'], ['b', 'esc'],
      ['KeyN', 'step'], ['KeyC', 'clear'], ['KeyR', 'random'], ['KeyZ', 'undo'], ['Space', 'play'],
      ['Minus', 'slower'], ['Equal', 'faster'], ['NumpadSubtract', 'slower'], ['NumpadAdd', 'faster'],
      ['keyn', 'step'], ['keyc', 'clear'], ['keyr', 'random'], ['keyz', 'undo']];
    const prev = g.keys ? g.keys.split(',') : [];
    const now = [];
    const fired = [];
    for (const [kn, ev] of KEYS) {
      if (w.on(kn)) { now.push(kn); if (!prev.includes(kn) && !fired.includes(ev)) fired.push(ev); }
    }
    g.keys = now.join(',');
    const pending = [];
    for (let i = g.seen; i < w.events.length; i++) pending.push(w.events[i]);
    for (const ev of fired) pending.push({ name: ev, a: '', b: '' });
    for (const e of pending) {
      const nm = e.name;
      if (nm === 'cell') {
        const idx = Number(String(e.a).slice(4)) - 1;
        const c = idx % W, r = Math.trunc(idx / W);
        g.lc = c; g.lr = r;
        if (g.sel > 0) {
          const pat = PATS[['', 'glider', 'blinker', 'block'][g.sel]];
          push();
          for (const [dx, dy] of pat) w.get(cells[((r + dy) % H) * W + ((c + dx) % W)], 'cl').a = 1;
          g.sel = 0;
        } else {
          push();
          const cl = w.get(cells[idx], 'cl');
          cl.a = cl.a ? 0 : 1;
        }
        changed();
      } else if (nm === 'play') {
        if (g.run) g.run = 0; else { g.run = 1; g.acc = 0; }
      } else if (nm === 'step') {
        if (!g.run) step();
      } else if (nm === 'clear') {
        push(); load('0'.repeat(W * H)); g.gen = 0; g.run = 0; changed();
      } else if (nm === 'random') {
        push();
        cells.forEach((id) => { w.get(id, 'cl').a = w.rand() % 3 === 0 ? 1 : 0; });
        changed();
      } else if (nm === 'slower') {
        if (g.spd > 0) g.spd -= 1;
      } else if (nm === 'faster') {
        if (g.spd < 4) g.spd += 1;
      } else if (nm === 'undo') {
        const h = g.hist ? g.hist.split(',') : [];
        if (h.length) { load(h.pop()); g.hist = h.join(','); changed(); }
      } else if (PATNO[nm]) {
        g.sel = g.sel === PATNO[nm] ? 0 : PATNO[nm];
      } else if (nm === 'esc') {
        g.sel = 0;
      }
    }
    g.seen = w.events.length;

    if (g.run) {
      g.acc += 1;
      if (g.acc >= Math.trunc(w.hz / SPEEDS[g.spd])) { g.acc = 0; step(); }
    }

    // draw
    let alive = 0;
    for (const id of cells) {
      const a = w.get(id, 'cl').a;
      alive += a;
      const sp = w.get(id, 'sprite');
      const col = a ? '#7CFC00' : '#222';
      if (sp.color !== col) sp.color = col;
    }
    const lab = (name, text) => {
      const id = w.ids.get(name);
      if (id === undefined) return;
      const l = w.get(id, 'label');
      if (l.text !== text) l.text = text;
    };
    const tint = (name, on) => {
      const id = w.ids.get(name);
      if (id === undefined) return;
      const sp = w.get(id, 'sprite');
      const col = on ? '#d9822b' : '#3a6ea5';
      if (sp.color !== col) sp.color = col;
    };
    lab('b_play', g.run ? 'Pause' : 'Play');
    lab('i_gen', 'Generation_' + g.gen);
    lab('i_alive', 'Alive_' + alive);
    lab('i_speed', 'Speed_' + SPEEDS[g.spd] + '/s');
    lab('i_cell', g.lc < 0 ? 'Cell_-,-' : 'Cell_' + g.lc + ',' + g.lr);
    lab('i_stable', g.stable ? 'Stable' : '_');
    tint('b_play', g.run);
    tint('b_glider', g.sel === 1);
    tint('b_blinker', g.sel === 2);
    tint('b_block', g.sel === 3);
  });
};
