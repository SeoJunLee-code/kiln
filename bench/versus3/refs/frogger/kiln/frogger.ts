// Rows 1 to 11 from the top. A log carries the frog; what the frog touches is seen here, not by triggers, so that a hop and a car in the same tick have one order.
export default (k: any) => {
  const int = (name: string, def = 0) => ({ name, type: 'int', def }), KEYS = [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]] as const, LEFT = k.fx(2), RIGHT = k.fx(22), HALF = k.fx(0.375);
  k.component('frogger', 'mode 0 title, 1 play, 2 over; full: the homes that are taken, a bit each', [int('mode'), int('row', 11), int('lives'), int('full'), int('enter'), int('held')]);
  k.system((w: any) => {
    const g = w.get(w.ids.get('game'), 'frogger'), enter = w.on('enter') ? 1 : 0, start = enter && !g.enter && g.mode !== 1;
    g.enter = enter;
    const place = (name: string, x: number, y?: number): number => { const id = w.spawn(name), p = w.get(id, 'pos'); p.x = x; if (y !== undefined) p.y = y; return id; };
    const clear = (): void => { for (const t of ['#log', '#car', '#home', '#life']) for (const id of w.match(t).slice()) w.despawn(id); for (const n of ['frog', 'side', 'side2', 'cover', 'bar', 'said', 'hint']) if (w.ids.has(n)) w.despawn(w.ids.get(n)); };
    const show = (colour: string, text: string): void => { clear(); w.spawn('cover'); w.get(w.spawn('bar'), 'sprite').color = colour; w.get(w.spawn('said'), 'label').text = text; w.spawn('hint'); };
    const newFrog = (): void => { const p = w.get(w.ids.get('frog'), 'pos'); g.row = 11; p.x = k.fx(11.125); p.y = k.fx(11.625); };
    if (w.tick === 0) show('#20D0FF', 'Frogger');
    if (start) {
      clear(); g.mode = 1; g.lives = 3; g.full = 0;
      for (let i = 0; i < 4; i++) {
        const way = i % 2 ? -1 : 1;
        for (let n = 0; n < 4; n++) { const id = place('log', k.fx(-3) + k.fx(6.25) * n + k.fx(1.5) * i, k.fx(2.6 + i)); w.get(id, 'box').w = k.fx([4, 3.5, 4.25, 4][i]); w.get(id, 'vel').x = k.fx(1.5) * way; }
        for (let n = 0; n < 3; n++) w.get(place('car', k.fx(-3) + k.fx(8.25) * n + k.fx(2.25) * i, k.fx(7.65 + i)), 'vel').x = k.fx(1.875) * way;
      }
      for (let i = 0; i < 5; i++) place('home', k.fx(3.375) + k.fx(4) * i);
      w.spawn('frog'); w.spawn('side'); place('side', RIGHT); for (let i = 0; i < 3; i++) place('life', LEFT + k.fx(0.7) * i);
      g.held = 15;
      return;
    }
    if (g.mode !== 1) return;
    // Round again, 25 units on: only the part between 2 and 22 is in view.
    for (const t of ['#log', '#car']) for (const id of w.match(t)) { const p = w.get(id, 'pos'), v = w.get(id, 'vel').x; if (v > 0 && p.x > k.fx(22)) p.x -= k.fx(25); if (v < 0 && p.x < k.fx(-3)) p.x += k.fx(25); }
    const p = w.get(w.ids.get('frog'), 'pos'), was = g.held; g.held = 0;
    KEYS.forEach(([key, dx, dy], i) => {
      if (!w.on(key)) return;
      g.held |= 1 << i;
      if (was & (1 << i)) return;
      const x = p.x + k.ONE * dx, row = g.row + dy;
      if (row > 11 || x < LEFT || x + k.fx(0.75) > RIGHT) return;
      if (row > 1) { p.x = x; p.y += k.ONE * dy; g.row = row; return; }
      const homes = w.match('#home'), h = homes.findIndex((id: number, n: number) => !(g.full & (1 << n)) && Math.abs(w.get(id, 'pos').x + k.fx(0.625) - p.x - HALF) < k.fx(0.625));
      if (h < 0) return;
      g.full |= 1 << h; w.get(homes[h], 'sprite').color = '#FFE020'; newFrog();
    });
    if (g.full === 31) { g.mode = 2; show('#FF30D0', 'All_home!'); return; }
    const mid = p.x + HALF, on = (tag: string, by: number): number | undefined => w.match(tag).find((id: number) => { const q = w.get(id, 'pos'), b = w.get(id, 'box'); return Math.abs(q.y + b.h / 2 - p.y - HALF) < k.fx(0.4) && mid + by > q.x && mid - by < q.x + b.w; });
    let lost = false;
    if (g.row > 1 && g.row < 6) {
      const log = on('#log', k.fx(-0.1));
      if (log === undefined) lost = true; else p.x += k.tickShare(w.get(log, 'vel').x, w.tick, w.hz);
      if (mid < LEFT || mid > RIGHT) lost = true;
    } else lost = on('#car', HALF) !== undefined;
    if (!lost) return;
    g.lives--; w.despawn(w.match('#life').at(-1));
    if (g.lives) newFrog(); else { g.mode = 2; show('#FF30D0', 'Game_over'); }
  });
};
