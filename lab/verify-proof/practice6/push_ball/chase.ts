// 빨간 공: 내 공 쪽으로 speed까지 빨라지려 하고, 판 가장자리에 가까우면 안쪽으로 버틴다.
export default (k) => {
  k.component('chase', 'pushed toward the player ball', [
    { name: 'speed', type: 'fx', def: k.fx(2) },
    { name: 'power', type: 'fx', def: k.fx(4) },
  ]);
  const EDGE = k.fx(5.6);    // 가운데에서 이만큼 나가면 안쪽으로 버틴다 (판은 7까지)
  const clamp = (v, m) => Math.max(-m, Math.min(m, v));

  k.system((w) => {
    const me = w.get(w.ids.get('me'), 'pos');
    for (const id of w.query('chase', 'pos', 'vel', 'force')) {
      const c = w.get(id, 'chase'), p = w.get(id, 'pos'), v = w.get(id, 'vel'), f = w.get(id, 'force');
      const far = Math.max(Math.abs(me.x - p.x), Math.abs(me.z - p.z), k.ONE);
      const falling = p.y > k.fx(-0.5);
      for (const a of ['x', 'z']) {
        const at = p[a] + k.fx(0.5);
        let want = me.y > 0 ? 0 : k.mul(c.speed, k.div(me[a] - p[a], far));
        if (at > EDGE) want = -c.speed;
        if (at < -EDGE) want = c.speed;
        f[a] = falling ? 0 : clamp(k.mul(k.fx(4), want - v[a]), c.power);
      }
    }
  });
};
