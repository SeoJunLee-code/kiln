// Cells are 0..19 by 0..11. The snake is its cells, head first, in a string: "10,6 9,6 8,6".
export default (k: any) => {
  const int = (name: string, def = 0) => ({ name, type: 'int', def }), W = 20, H = 12;
  k.component('snake', 'the game: mode 1 play, 2 over', [int('mode'), int('n'), int('dx', 1), int('dy'), int('nx', 1), int('ny'), int('score'), int('paused'), int('enter'), int('p'), int('fx'), int('fy'), { name: 'body', type: 'str', def: '' }]);
  k.system((w: any) => {
    const g = w.get(w.ids.get('game'), 'snake'), enter = w.on('enter') ? 1 : 0, p = w.on('p') ? 1 : 0;
    const at = (id: number, x: number, y: number, m: number): void => { const q = w.get(id, 'pos'); q.x = k.fx(2) + x * k.ONE + k.fx(m); q.y = k.fx(1.25) + y * k.ONE + k.fx(m); };
    let body = g.body ? g.body.split(' ') : [], moved = false;
    const feed = (): void => {
      const free: [number, number][] = [];
      for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (!body.includes(`${x},${y}`)) free.push([x, y]);
      [g.fx, g.fy] = free[w.rand() % free.length];
      at(w.ids.get('food') ?? w.spawn('food'), g.fx, g.fy, 0.15);
    };
    if (w.tick === 0 || (enter && !g.enter && g.mode !== 1)) {
      for (const id of [...w.match('#part'), ...w.match('#pip')]) w.despawn(id);
      body = ['10,6', '9,6', '8,6'];
      g.mode = 1; g.n = 0; g.dx = g.nx = 1; g.dy = g.ny = 0; g.score = 0; g.paused = 0; moved = true;
      if (!w.ids.has('head')) w.spawn('head');
      feed();
    } else if (g.mode === 1) {
      if (p && !g.p) g.paused = 1 - g.paused;
      if (!g.paused) {
        for (const [key, x, y] of [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]] as const) if (w.on(key) && (x !== -g.dx || y !== -g.dy)) { g.nx = x; g.ny = y; }
        if (++g.n % 8 === 0) {
          g.dx = g.nx; g.dy = g.ny;
          const [hx, hy] = body[0].split(',').map(Number), x = hx + g.dx, y = hy + g.dy, ate = x === g.fx && y === g.fy, rest = ate ? body : body.slice(0, -1);
          if (x < 0 || y < 0 || x >= W || y >= H || rest.includes(`${x},${y}`)) g.mode = 2;
          else {
            body = [`${x},${y}`, ...rest]; moved = true;
            if (ate) { w.get(w.spawn('pip'), 'pos').x = k.fx(2) + k.fx(0.55) * g.score; g.score++; feed(); }
          }
        }
      }
    }
    g.enter = enter; g.p = p;
    if (moved) {
      g.body = body.join(' ');
      const parts = w.match('#part').slice();
      while (parts.length < body.length - 1) parts.push(w.spawn('part'));
      body.forEach((c: string, i: number) => { const [x, y] = c.split(',').map(Number); at(i ? parts[i - 1] : w.ids.get('head'), x, y, 0.1); });
    }
    const bar = w.get(w.ids.get('bar'), 'pos'), say = w.get(w.ids.get('said'), 'label'), hint = w.get(w.ids.get('hint'), 'label');
    bar.x = g.mode === 1 ? k.fx(-50) : k.fx(7);
    w.get(w.ids.get('bar'), 'sprite').color = g.mode === 2 ? '#FF30D0' : '#20D0FF';
    say.text = g.mode === 0 ? 'Snake' : g.mode === 2 ? `Game_over:_${g.score}` : g.paused ? 'Paused' : '';
    hint.text = g.mode === 0 ? 'Enter_to_start' : g.mode === 2 ? 'Enter_for_a_new_game' : '';
  });
};
