// Life Board: a grid you paint with the mouse, run by the Game of Life rule.
// The board is the `tiles` rows of the entity `board` ('#' alive, '.' dead): this script rewrites
// them, and the tiles' paint= draws them. Buttons in the scene emit events; this script answers.
// State lives in the `life` component on the entity `game` (no variables outside it).
export default (k) => {
  k.component('life', 'the board editor', [
    ...['run', 'gen', 'alive', 'speed', 'paint', 'held', 'last', 'cx', 'cy'].map((name) => ({ name, type: 'int', def: 0 })),
    { name: 'undo', type: 'str', def: '' }, // earlier boards, '|' between, newest last (20 at most)
  ]);
  const SPEEDS = [1, 2, 5, 10, 30]; // generations a second; speed is an index here

  const rowsOf = (w) => w.get(w.ids.get('board'), 'tiles').rows.split('\n');
  const setRows = (w, g, rows) => {
    w.get(w.ids.get('board'), 'tiles').rows = rows.join('\n');
    g.alive = rows.join('').split('#').length - 1;
  };
  const remember = (w, g) => {
    const all = (g.undo ? g.undo.split('|') : []).concat(rowsOf(w).join(','));
    g.undo = all.slice(-20).join('|');
  };
  // One generation: alive with 2 or 3 neighbours stays, dead with exactly 3 is born; the edges wrap.
  const next = (rows) => {
    const H = rows.length, W = rows[0].length;
    return rows.map((row, y) => [...row].map((c, x) => {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
        if ((dx || dy) && rows[(y + dy + H) % H][(x + dx + W) % W] === '#') n++;
      return n === 3 || (n === 2 && c === '#') ? '#' : '.';
    }).join(''));
  };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'life');
    if (w.tick === 0) g.speed = 2;
    const now = new Set(w.events.filter((e) => e.tick === w.tick - 1).map((e) => e.name)); // a tap's event comes the tick after
    let rows = rowsOf(w);
    if (now.has('play')) g.run = g.run ? 0 : 1;
    if (now.has('step') && !g.run) rows = next(rows), g.gen += 1;
    if (now.has('slower')) g.speed = Math.max(0, g.speed - 1);
    if (now.has('faster')) g.speed = Math.min(SPEEDS.length - 1, g.speed + 1);
    if (now.has('clear')) remember(w, g), rows = rows.map((r) => '.'.repeat(r.length)), g.gen = 0, g.run = 0;
    if (now.has('random')) {
      remember(w, g);
      rows = rows.map((r) => [...r].map(() => (w.rand() % 3 === 0 ? '#' : '.')).join(''));
    }
    if (now.has('undo') && g.undo) {
      const all = g.undo.split('|');
      rows = all.pop().split(',');
      g.undo = all.join('|');
    }

    // The mouse: a click flips a cell, a drag paints every cell it passes to what the first became.
    const bp = w.get(w.ids.get('board'), 'pos'), at = w.pointer;
    g.cx = -1; g.cy = -1;
    if (at) {
      const x = Math.floor((at.x - bp.x) / k.ONE), y = Math.floor((at.y - bp.y) / k.ONE);
      if (y >= 0 && y < rows.length && x >= 0 && x < rows[0].length) g.cx = x, g.cy = y;
    }
    const down = w.on('mouse');
    if (down && g.cx >= 0) {
      const cell = g.cy * 1000 + g.cx;
      if (!g.held) remember(w, g), g.paint = rows[g.cy][g.cx] === '#' ? 0 : 1;
      if (!g.held || cell !== g.last) {
        const r = rows[g.cy];
        rows[g.cy] = r.slice(0, g.cx) + (g.paint ? '#' : '.') + r.slice(g.cx + 1);
        w.emit('paint', 0, 0);
      }
      g.last = cell;
    }
    g.held = down ? 1 : 0;

    // Running: one generation every hz / speed ticks.
    if (g.run && w.tick % Math.max(1, Math.trunc(w.hz / SPEEDS[g.speed])) === 0) rows = next(rows), g.gen += 1;
    setRows(w, g, rows);

    const say = (name, text) => { const id = w.ids.get(name); if (id !== undefined) w.get(id, 'label').text = text; };
    say('play', g.run ? 'Pause' : 'Play');
    say('gens', `Generation_${g.gen}`);
    say('count', `Alive_${g.alive}`);
    say('rate', `${SPEEDS[g.speed]}_per_second`);
    say('cell', g.cx >= 0 ? `Cell_${g.cx},${g.cy}` : 'Cell_-');
  });
};
