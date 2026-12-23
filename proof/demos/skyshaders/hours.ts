// The hour and the clouds, turned by the arrows, and what they do to the sky's shader and to the daylight.
export default (k) => {
  k.component('day', 'h: the hour, 0..24; cover: how much cloud, 0..1; was: Space held the tick before', [{ name: 'h', type: 'fx' }, { name: 'cover', type: 'fx', def: k.fx(0.5) }, { name: 'was', type: 'int', def: 0 }]);
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + ((b[i] - v) * t) / 1000)), hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  k.system((w) => {
    const hud = w.ids.get('hour'), d = w.get(hud, 'day'), sky = w.ids.get('sky'), turn = w.on('right') - w.on('left'), more = w.on('up') - w.on('down'), a = w.on('a') ? 1 : 0;
    d.h = (d.h + turn * k.fx(0.04) + 24 * k.ONE) % (24 * k.ONE);
    d.cover = Math.min(k.ONE, Math.max(0, d.cover + more * k.fx(0.008)));
    const grey = w.get(w.ids.get('grey'), 'shader');
    if (a && !d.was) grey.amount = k.ONE - grey.amount;
    d.was = a;
    if (!turn && !more && w.tick > 1) return;
    // Light: none at 6 and 18, all of it from 8 to 16, in thousandths.
    const from6 = Math.min(d.h - 6 * k.ONE, 18 * k.ONE - d.h), t = Math.min(1000, Math.max(0, Math.trunc((from6 * 500) / k.ONE))), far = hex(mix([14, 18, 34], [168, 196, 220], t));
    w.get(sky, 'shader').set = `hour:${k.fmtFx(d.h)};cover:${k.fmtFx(d.cover)}`;
    w.get(sky, 'sky').light = k.fx(0.28) + Math.trunc((k.fx(0.72) * t) / 1000);
    w.get(sky, 'sky').color = far;
    w.get(w.ids.get('water'), 'shader').set = `sky:${far}`;
    w.get(hud, 'label').text = `hour_${Math.trunc(d.h / k.ONE)}`;
  });
};
