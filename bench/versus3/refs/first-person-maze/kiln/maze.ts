// The sine of 0 to 90 degrees in steps of 1.5, times 65536: a quarter turn a second is one step a tick.
const SIN = [0, 1716, 3430, 5142, 6850, 8554, 10252, 11943, 13626, 15299, 16962, 18613, 20252, 21876, 23486, 25080, 26656, 28214, 29753, 31271, 32768, 34242, 35693, 37120, 38521, 39896, 41243, 42562, 43852, 45112, 46341, 47538, 48703, 49834, 50931, 51993, 53020, 54010, 54963, 55879, 56756, 57594, 58393, 59152, 59870, 60547, 61183, 61777, 62328, 62837, 63303, 63725, 64104, 64439, 64729, 64975, 65177, 65334, 65446, 65514, 65536];
const sin = (n: number): number => { const a = ((n % 240) + 240) % 240, q = a % 120, v = SIN[q > 60 ? 120 - q : q]; return a < 120 ? v : -v; };
export default (k: any) => {
  const int = (name: string, def = 0) => ({ name, type: 'int', def }), HALF = k.fx(0.3);
  k.component('maze', 'mode 0 title, 1 play, 2 out; turn: 0 east, 60 south, 240 all the way round', [int('mode'), int('enter'), int('turn'), int('key')]);
  k.system((w: any) => {
    const g = w.get(w.ids.get('game'), 'maze'), enter = w.on('enter') ? 1 : 0, id = (n: string): number => w.ids.get(n), p = w.get(id('player'), 'pos'), v = w.get(id('player'), 'vel');
    if (enter && !g.enter && g.mode !== 1) {
      g.mode = 1; g.turn = 0; g.key = 0; p.x = p.z = k.fx(2.7);
      if (!w.ids.has('key')) Object.assign(w.get(w.spawn('key'), 'pos'), { x: k.fx(14.75), y: k.fx(-1.85), z: k.fx(2.75) });
      if (!w.ids.has('door')) Object.assign(w.get(w.spawn('door'), 'pos'), { x: k.fx(14), y: k.fx(-2.5), z: k.fx(14) });
    }
    g.enter = enter;
    const play = g.mode === 1, go = play ? (w.on('up') ? 3 : 0) - (w.on('down') ? 3 : 0) : 0;
    if (play) g.turn += (w.on('right') ? 1 : 0) - (w.on('left') ? 1 : 0);
    v.x = sin(g.turn + 60) * go; v.z = sin(g.turn) * go;
  });
  // After the player has moved: what the cell holds, what stopped them, and the eye.
  k.system((w: any) => {
    const g = w.get(w.ids.get('game'), 'maze'), id = (n: string): number => w.ids.get(n), p = w.get(id('player'), 'pos'), x = p.x + HALF, z = p.z + HALF, cx = Math.trunc(x / k.fx(2)), cz = Math.trunc(z / k.fx(2));
    if (g.mode === 1 && cx === 7 && cz === 1 && w.ids.has('key')) { g.key = 1; w.despawn(id('key')); }
    if (g.key && w.ids.has('door') && Object.values(w.read(id('player'), 'blocked')).includes('door')) w.despawn(id('door'));
    if (g.mode === 1 && cx === 7 && cz === 8) g.mode = 2;
    const a = w.get(id('ahead'), 'pos'), e = w.get(id('ahead'), 'eye'), c = sin(g.turn + 60), s = sin(g.turn);
    a.x = x + c; a.z = z + s; e.x = -c; e.z = -s;
    const put = (n: string, there: boolean): void => { const q = w.get(id(n), 'pin'); q.dy = there ? HOME[n] : k.fx(-60); };
    for (const n of ['cover', 'bar', 'said', 'hint']) put(n, g.mode !== 1);
    put('badge', g.mode === 1 && g.key === 1);
    w.get(id('bar'), 'sprite').color = g.mode === 2 ? '#FF30D0' : '#20D0FF';
    w.get(id('said'), 'label').text = g.mode === 2 ? 'You_are_out' : 'The_maze';
  }, 'post');
  const HOME: Record<string, number> = { cover: 0, bar: k.fx(-2), said: k.fx(0.3), hint: k.fx(1.7), badge: k.fx(0.4444) };
};
