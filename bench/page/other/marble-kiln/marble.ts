export default (k) => {
  k.component('run', 'falls left, coins seen', [{ name: 'falls', type: 'int', def: 3 }, { name: 'coins', type: 'int', def: 5 }]);
  k.system((w) => {
    const r = w.get(w.ids.get('run'), 'run'), m = w.ids.get('marble'), p = w.get(m, 'pos'), n = w.match('#coin').length;
    while (r.coins > n) { w.despawn(w.ids.get('mark' + r.coins)); r.coins -= 1; if (!r.coins) w.spawn('gate'); }
    if (p.y > k.fx(8)) {
      w.despawn(w.ids.get('fall' + r.falls)); r.falls -= 1; w.emit('fall', m, m);
      p.x = k.fx(-0.5); p.y = k.fx(-1.5); p.z = k.fx(-0.5);
      const v = w.get(m, 'vel'); v.x = v.y = v.z = 0;
      if (!r.falls) w.emit('dead', m, m);
    }
  }, 'post');
};
