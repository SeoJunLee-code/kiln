// Life Board: a grid you paint with the mouse, run by the Game of Life rule.
// The board is the `tiles` rows of the entity `board` ('#' alive, '.' dead): this script rewrites
// them, and the tiles' paint= draws them. Buttons in the scene emit events; this script answers.
// State lives in the `life` component on the entity `game` (no variables outside it).
export default (k) => {
  k.component('life', 'the board editor', [
    ...['run', 'gen', 'alive', 'speed', 'paint', 'held', 'lx', 'ly', 'cx', 'cy'].map((name) => ({ name, type: 'int', def: 0 })),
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

    // The mouse: a click flips a cell, a drag paints every cell it passes to what the first became. A quick hand
    // is several cells further a tick later, so the cells between where it was (lx, ly) and where it is are painted too.
    const bp = w.get(w.ids.get('board'), 'pos'), at = w.pointer;
    g.cx = -1; g.cy = -1;
    const x = at ? Math.floor((at.x - bp.x) / k.ONE) : -1, y = at ? Math.floor((at.y - bp.y) / k.ONE) : -1;
    const on = (cx, cy) => cy >= 0 && cy < rows.length && cx >= 0 && cx < rows[0].length;
    if (on(x, y)) g.cx = x, g.cy = y;
    const down = at && w.on('mouse');
    if (down && !g.held && on(x, y)) remember(w, g), g.paint = rows[y][x] === '#' ? 0 : 1, g.lx = x, g.ly = y, g.held = 2;
    if (down && g.held) {
      const dx = x - g.lx, dy = y - g.ly, far = Math.max(Math.abs(dx), Math.abs(dy));
      let painted = 0;
      for (let i = g.held === 2 ? 0 : 1; i <= far; i++) {
        const cx = g.lx + (far && Math.floor((2 * dx * i + far) / (2 * far))), cy = g.ly + (far && Math.floor((2 * dy * i + far) / (2 * far)));
        if (on(cx, cy)) rows[cy] = rows[cy].slice(0, cx) + (g.paint ? '#' : '.') + rows[cy].slice(cx + 1), painted = 1;
      }
      if (painted) w.emit('paint', 0, 0);
      g.lx = x; g.ly = y; g.held = 1;
    } else if (!down) g.held = 0;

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
