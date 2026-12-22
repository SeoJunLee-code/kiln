// From tick 30 on, a little every tick, until it has gone all the way.
export default (k) => {
  k.system((w) => {
    const id = w.ids.get('object_moving'), n = Math.min(Math.max(w.tick - 30, 0), 120);
    const now = Math.trunc(k.fx(80) * n / 120), was = Math.trunc(k.fx(80) * Math.max(n - 1, 0) / 120);
    if (n > 0 && w.tick <= 150) w.get(id, 'rot').angle = now;
  });
};
