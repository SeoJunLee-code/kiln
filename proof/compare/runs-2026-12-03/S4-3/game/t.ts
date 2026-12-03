const W = 40, H = 30, N = W * H;
const SPEEDS = [1, 2, 5, 10, 30];
const PATS: Record<string, number[][]> = {
  glider: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
  blinker: [[0, 0], [1, 0], [2, 0]],
  block: [[0, 0], [1, 0], [0, 1], [1, 1]],
};
const NAMES = ['glider', 'blinker', 'block'];

export default (k: any): void => {
  k.component('life', 'life board state', [
    { name: 'gen', type: 'int', def: 0 },
    { name: 'run', type: 'int', def: 0 },
    { name: 'spd', type: 'int', def: 2 },
    { name: 'acc', type: 'int', def: 0 },
    { name: 'stable', type: 'int', def: 0 },
    { name: 'sel', type: 'int', def: 0 },
    { name: 'rng', type: 'int', def: 12345 },
    { name: 'board', type: 'str', def: '' },
    { name: 'hist', type: 'str', def: '' },
    { name: 'keys', type: 'int', def: 0 },
  ]);

  const nextGen = (b: string): string => {
    const out: string[] = new Array(N);
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          if (b[((r + dr + H) % H) * W + ((c + dc + W) % W)] === '1') n++;
        }
        const alive = b[r * W + c] === '1';
        out[r * W + c] = (alive ? (n === 2 || n === 3) : n === 3) ? '1' : '0';
      }
    }
    return out.join('');
  };

  const setText = (w: any, name: string, text: string): void => {
    const id = w.ids.get(name);
    if (id === undefined) return;
    const l = w.get(id, 'label');
    if (l && l.text !== text) l.text = text;
  };
  const setColor = (w: any, name: string, color: string): void => {
    const id = w.ids.get(name);
    if (id === undefined) return;
    const s = w.get(id, 'sprite');
    if (s && s.color !== color) s.color = color;
  };
  const held = (w: any, a: string): boolean => { try { return !!w.on(a); } catch { return false; } };

  k.system((w: any) => {
    const gid = w.ids.get('game');
    if (gid === undefined) return;
    const L = w.get(gid, 'life');
    if (L.board.length !== N) L.board = '0'.repeat(N);

    const snapshot = (): void => {
      const h = L.hist ? L.hist.split(',') : [];
      h.push(L.board);
      while (h.length > 20) h.shift();
      L.hist = h.join(',');
    };
    const changed = (): void => { L.stable = 0; };
    const doStep = (): void => {
      const nb = nextGen(L.board);
      const same = nb === L.board;
      L.board = nb;
      L.gen += 1;
      L.acc = 0;
      if (same) { L.stable = 1; L.run = 0; } else L.stable = 0;
    };
    const act = (name: string, arg: string): void => {
      switch (name) {
        case 'play':
          if (L.run) L.run = 0; else { L.run = 1; L.acc = 0; }
          break;
        case 'step': if (!L.run) doStep(); break;
        case 'clear':
          snapshot(); L.board = '0'.repeat(N); L.gen = 0; L.run = 0; changed(); break;
        case 'random': {
          snapshot();
          const o: string[] = new Array(N);
          let x = L.rng;
          for (let i = 0; i < N; i++) {
            x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
            o[i] = ((x >>> 12) % 3) === 0 ? '1' : '0';
          }
          L.rng = x; L.board = o.join(''); changed(); break;
        }
        case 'slower': if (L.spd > 0) L.spd -= 1; break;
        case 'faster': if (L.spd < SPEEDS.length - 1) L.spd += 1; break;
        case 'undo': {
          const h = L.hist ? L.hist.split(',') : [];
          if (h.length) { L.board = h.pop(); L.hist = h.join(','); changed(); }
          break;
        }
        case 'glider': case 'blinker': case 'block': {
          const i = NAMES.indexOf(name) + 1;
          L.sel = L.sel === i ? 0 : i;
          break;
        }
        case 'cell': {
          const idx = parseInt(arg.replace('cell', ''), 10) - 1;
          if (!(idx >= 0 && idx < N)) break;
          snapshot();
          const b = L.board.split('');
          if (L.sel > 0) {
            const c0 = idx % W, r0 = Math.floor(idx / W);
            for (const [dc, dr] of PATS[NAMES[L.sel - 1]]) b[((r0 + dr) % H) * W + ((c0 + dc) % W)] = '1';
            L.sel = 0;
          } else b[idx] = b[idx] === '1' ? '0' : '1';
          L.board = b.join('');
          changed();
          break;
        }
      }
    };

    for (const e of w.events) {
      if (e.tick !== w.tick - 1) continue;
      act(e.name, String(e.a));
    }

    // keyboard extras (only where the engine reports them)
    const keyList = ['n', 'c', 'r', 'minus', 'plus', 'z', 'escape'];
    let mask = 0;
    keyList.forEach((kn, i) => { if (held(w, kn)) mask |= 1 << i; });
    const press = mask & ~L.keys;
    L.keys = mask;
    if (press & 1) act('step', '');
    if (press & 2) act('clear', '');
    if (press & 4) act('random', '');
    if (press & 8) act('slower', '');
    if (press & 16) act('faster', '');
    if (press & 32) act('undo', '');
    if (press & 64) L.sel = 0;

    if (L.run) {
      L.acc += 1;
      if (L.acc >= Math.floor(60 / SPEEDS[L.spd])) doStep();
    }

    // draw
    let alive = 0;
    for (let i = 0; i < N; i++) {
      const on = L.board[i] === '1';
      if (on) alive++;
      const id = w.ids.get('cell' + (i + 1));
      if (id === undefined) continue;
      const s = w.get(id, 'sprite');
      const col = on ? '#ffd23f' : '#2a2a33';
      if (s.color !== col) s.color = col;
    }
    setText(w, 'play', L.run ? 'Pause' : 'Play');
    setText(w, 'tgen', 'Generation_' + L.gen);
    setText(w, 'talive', 'Alive_' + alive);
    setText(w, 'tspeed', 'Speed_' + SPEEDS[L.spd]);
    setText(w, 'tstable', L.stable ? 'Stable' : '_');
    NAMES.forEach((n, i) => setColor(w, n, L.sel === i + 1 ? '#c63' : '#556'));
  });
};
