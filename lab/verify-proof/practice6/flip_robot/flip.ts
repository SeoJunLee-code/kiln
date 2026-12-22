// The robot runs by itself; Space turns gravity over while it has its feet on something.
export default (k) => {
  k.component('robot', 'run speed, and which way is down', [
    { name: 'speed', type: 'fx', def: k.fx(7) },
    { name: 'over', type: 'int', def: 0 },    // 1: running on the ceiling
    { name: 'was', type: 'int', def: 0 },
  ]);
  const PULL = k.fx(30);
  k.system((w) => {
    for (const id of w.query('robot', 'vel', 'body', 'rot')) {
      const r = w.get(id, 'robot'), v = w.get(id, 'vel');
      v.x = r.speed;
      if (w.on('a') && !r.was && v.y === 0) {           // at rest up or down: on the floor or the ceiling
        r.over = 1 - r.over;
        w.emit('flip', w.names[id], w.names[id]);
      }
      r.was = w.on('a') ? 1 : 0;
      w.gy = r.over ? -PULL : PULL;
      w.get(id, 'rot').angle = r.over ? k.fx(180) : 0;
    }
  });
};
