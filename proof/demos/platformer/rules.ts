// What components cannot express in this platformer: the tuned jump and the gun.
//
// robot (on the hero), after ctrl has set this tick's walking speed:
//   - acceleration: the sideways speed moves towards the walking speed by `accel` a second
//   - a second jump in the air (a fresh press of up), which multiplies the sideways speed by `boost`
//   - a jump cut: letting go of up while rising keeps `cut` of the rise
//   - a terminal falling speed, `fall`
//   - the jump from the ground is said (event `jump`, for its sound; ctrl makes it)
//   - the gun: a fresh press of `a` fires a bullet the way the robot faces, at most once
//     every `cool` ticks; the bullet (a circle with a trail) flies straight for `life` ticks, stops at a wall and
//     destroys the first #enemy it touches (event `kill`).
export default (k) => {
  k.component('robot', 'the tuned jump and the gun of the hero', [
    { name: 'accel', type: 'fx', def: k.fx(28) },
    { name: 'boost', type: 'fx', def: k.fx(2.5) },
    { name: 'cut', type: 'fx', def: k.fx(0.6) },
    { name: 'fall', type: 'fx', def: k.fx(10.9) },
    { name: 'shot', type: 'fx', def: k.fx(13.3) },
    { name: 'cool', type: 'int', def: 18 },
    { name: 'vx', type: 'fx', def: 0 },
    { name: 'face', type: 'int', def: 1 },
    { name: 'charged', type: 'int', def: 0 },
    { name: 'up', type: 'int', def: 0 },
    { name: 'fire', type: 'int', def: 0 },
    { name: 'wait', type: 'int', def: 0 },
  ]);
  k.component('bullet', 'flies straight, destroys an #enemy, gone after life ticks', [{ name: 'life', type: 'int', def: 60 }]);

  k.system((w) => {
    for (const id of w.query('robot', 'ctrl', 'vel', 'body', 'pos', 'box')) {
      const r = w.get(id, 'robot'), v = w.get(id, 'vel'), body = w.get(id, 'body');
      const want = v.x; // ctrl's walking speed for the keys held now
      const step = Math.trunc(r.accel / w.hz);
      if (r.vx < want) r.vx = Math.min(want, r.vx + step);
      else if (r.vx > want) r.vx = Math.max(want, r.vx - step);
      if (body.grounded) r.charged = 1;
      const up = w.on('up') ? 1 : 0;
      // ctrl made the jump from the ground; it is said, for its sound.
      if (up && !r.up && body.grounded) w.emit('jump', w.names[id]);
      if (up && !r.up && !body.grounded && r.charged) {
        r.charged = 0;
        r.vx = k.mul(r.vx, r.boost);
        v.y = -w.get(id, 'ctrl').jump;
        w.emit('jump2', w.names[id]);
      } else if (!up && r.up && v.y < 0) v.y = k.mul(v.y, r.cut);
      r.up = up;
      v.x = r.vx;
      if (v.y > r.fall) v.y = r.fall;
      if (want > 0) r.face = 1;
      else if (want < 0) r.face = -1;

      const fire = w.on('a') ? 1 : 0;
      if (r.wait > 0) r.wait -= 1;
      if (fire && !r.fire && r.wait === 0) {
        r.wait = r.cool;
        const p = w.get(id, 'pos'), b = w.get(id, 'box');
        // one shot a tick at most (the cooldown), so the tick makes the name unique
        const name = w.names[id] + '_shot' + w.tick;
        const s = w.spawn(name);
        const bw = k.fx(0.24), bh = k.fx(0.24);
        w.add(s, 'pos', { x: r.face > 0 ? p.x + b.w : p.x - bw, y: p.y + Math.trunc(b.h / 2) - Math.trunc(bh / 2), z: 0 });
        w.add(s, 'vel', { x: r.face * r.shot, y: 0, z: 0 });
        w.add(s, 'box', { w: bw, h: bh, d: k.ONE });
        w.add(s, 'round', {}); // Godot's CircleShape2D
        // a short trail of dots going from yellow to clear
        w.add(s, 'particles', { rate: k.fx(40), on: '', count: 0, life: k.fx(0.15), speed: 0, angle: 0, spread: 0, gravity: 0, size: k.fx(0.15), color: 'yellow', to: '#ff800000', grow: k.fx(0.3), image: '', add: 0, hit: 0 });
        w.add(s, 'bullet', { life: 60 });
        w.add(s, 'sprite', { glyph: '-', color: 'yellow', image: '', mesh: '' });
        w.emit('shoot', w.names[id], name);
      }
      r.fire = fire;
    }
  });

  k.system((w) => {
    // After movement: the speed the walls left is the speed to go on from.
    for (const id of w.query('robot', 'vel')) w.get(id, 'robot').vx = w.get(id, 'vel').x;
    const enemies = w.match('#enemy');
    for (const id of w.query('bullet', 'pos', 'box', 'vel')) {
      const s = w.get(id, 'bullet'), p = w.get(id, 'pos'), b = w.get(id, 'box');
      s.life -= 1;
      let gone = s.life <= 0 || w.get(id, 'vel').x === 0;
      for (const e of enemies) {
        if (gone || !w.has(e, 'pos')) continue;
        const q = w.get(e, 'pos'), c = w.get(e, 'box');
        if (p.x < q.x + c.w && q.x < p.x + b.w && p.y < q.y + c.h && q.y < p.y + b.h) {
          w.emit('kill', w.names[e], w.names[id]);
          w.despawn(e);
          gone = true;
        }
      }
      if (gone) w.despawn(id);
    }
  }, 'post');
};
