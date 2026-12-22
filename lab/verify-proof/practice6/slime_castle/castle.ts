// Slime Castle: the sword, the slimes, the hearts and the doors.
// The rooms are drawn in room1, room2 and room3.kiln; everything that moves by a rule is here.
export default (k) => {
  k.component('life', 'hearts left, kept from room to room', [{ name: 'n', type: 'int', def: 4 }]);
  k.component('knight', 'the hero: where they look, the swing, and how long they are safe after a hit', [
    { name: 'face', type: 'int', def: 1 },      // 0 up, 1 right, 2 down, 3 left
    { name: 'swing', type: 'int', def: 0 },     // ticks left of a swing
    { name: 'was', type: 'int', def: 0 },
    { name: 'safe', type: 'int', def: 0 },
  ]);
  k.component('slime', 'hits it can take, how fast it hops, where it is in its hop', [
    { name: 'hp', type: 'int', def: 2 },
    { name: 'speed', type: 'fx', def: k.fx(2.4) },
    { name: 'beat', type: 'int', def: 0 },
    { name: 'hurt', type: 'int', def: 0 },      // ticks until the sword can hit it again
  ]);
  k.component('king', 'spits a blob at the hero every so often', [
    { name: 'every', type: 'int', def: 150 },
    { name: 'wait', type: 'int', def: 90 },
    { name: 'next', type: 'int', def: 1 },
  ]);
  k.component('room', 'one room', [
    { name: 'left', type: 'int', def: 0 },
    { name: 'open', type: 'int', def: 0 },
    { name: 'over', type: 'int', def: 0 },
  ]);

  const HEARTS = 4, SWING = 14, SAFE = 60, AWAY = k.fx(-50);
  const HOP = 45, REST = 25;                    // a slime moves for HOP ticks, then sits for REST
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0], KEYS = ['up', 'right', 'down', 'left'];
  const over = (p, b, q, c) => p.x < q.x + c.w && q.x < p.x + b.w && p.y < q.y + c.h && q.y < p.y + b.h;
  const box = (w, id) => [w.get(id, 'pos'), w.get(id, 'box')];
  const middle = (p, b) => [p.x + Math.trunc(b.w / 2), p.y + Math.trunc(b.h / 2)];

  // ---- the hero and the sword
  const fight = (w, hero) => {
    const h = w.get(hero, 'knight'), [p, b] = box(w, hero);
    const way = KEYS.findIndex((key) => w.on(key));
    if (way >= 0 && !h.swing) h.face = way;
    if (h.swing) h.swing -= 1;
    if (w.on('a') && !h.was && !h.swing) { h.swing = SWING; w.emit('swing', 'hero', 'sword'); }
    h.was = w.on('a') ? 1 : 0;
    if (h.safe) h.safe -= 1;
    w.get(hero, 'sprite').alpha = h.safe % 10 >= 5 ? 35 : 100;       // blinks while safe

    // the sword sticks out a little, and all the way during a swing
    const long = h.swing ? k.fx(1.1) : k.fx(0.35), thin = k.fx(0.3);
    const [sp, sb] = box(w, w.ids.get('sword')), side = h.face % 2 === 1;
    sb.w = side ? long : thin;
    sb.h = side ? thin : long;
    const [mx, my] = middle(p, b), reach = Math.trunc(b.w / 2);
    sp.x = side ? (h.face === 1 ? mx + reach : mx - reach - long) : mx - Math.trunc(thin / 2);
    sp.y = side ? my : (h.face === 2 ? my + reach : my - reach - long);
    if (!h.swing) return;

    for (const id of w.match('#slime')) {
      const s = w.get(id, 'slime'), [q, c] = box(w, id);
      if (s.hurt || !over(sp, sb, q, c)) continue;
      s.hp -= 1;
      s.hurt = SWING + 4;                       // one swing, one hit
      w.emit('cut', w.names[id], 'sword');
      if (s.hp <= 0) { w.emit('kill', w.names[id], 'sword'); w.despawn(id); }
    }
  };

  // ---- slimes hop toward the hero; one that was just hit is pushed back
  const hop = (w, hero) => {
    const [mx, my] = middle(...box(w, hero)), h = w.get(hero, 'knight');
    for (const id of w.query('slime', 'pos', 'vel')) {
      const s = w.get(id, 'slime'), v = w.get(id, 'vel'), [x, y] = middle(...box(w, id));
      if (s.hurt) s.hurt -= 1;
      if (s.hurt > SWING - 4 && !w.has(id, 'king')) {
        v.x = DX[h.face] * k.fx(8); v.y = DY[h.face] * k.fx(8);
        continue;
      }
      s.beat = (s.beat + 1) % (HOP + REST);
      const dx = mx - x, dy = my - y, far = Math.max(Math.abs(dx), Math.abs(dy), 1);
      const go = s.beat < HOP;
      v.x = go ? k.mul(s.speed, k.div(dx, far)) : 0;
      v.y = go ? k.mul(s.speed, k.div(dy, far)) : 0;
    }
  };

  // ---- the slime king spits blobs, three of them in turn
  const spit = (w, hero) => {
    for (const id of w.query('king', 'pos')) {
      const c = w.get(id, 'king');
      c.wait -= 1;
      if (c.wait > 0) continue;
      c.wait = c.every;
      const blob = w.ids.get('blob' + c.next), p = w.get(blob, 'pos'), v = w.get(blob, 'vel');
      const [x, y] = middle(...box(w, id)), [mx, my] = middle(...box(w, hero));
      const dx = mx - x, dy = my - y, far = Math.max(Math.abs(dx), Math.abs(dy), 1);
      p.x = x; p.y = y;
      v.x = k.mul(k.fx(5), k.div(dx, far)); v.y = k.mul(k.fx(5), k.div(dy, far));
      c.next = c.next % 3 + 1;
      w.emit('spit', w.names[id], 'blob');
    }
    for (const id of w.match('#blob')) {        // a blob that a wall stopped is gone
      const p = w.get(id, 'pos'), v = w.get(id, 'vel');
      if (p.x > 0 && !v.x && !v.y) p.x = AWAY;
    }
  };

  k.system((w) => {
    if (!w.ids.has('room')) return;
    const hero = w.ids.get('hero');
    if (w.get(w.ids.get('room'), 'room').over) return;
    fight(w, hero);
    hop(w, hero);
    spit(w, hero);
  });

  // ---- after everything moved: who touches whom, and is the room clear
  k.system((w) => {
    if (!w.ids.has('room')) return;
    const room = w.get(w.ids.get('room'), 'room'), hero = w.ids.get('hero');
    const life = w.get(hero, 'life'), h = w.get(hero, 'knight'), [p, b] = box(w, hero);
    if (room.over) return;
    for (let i = w.events.length - 1; i >= 0 && w.events[i].tick === w.tick; i--) {
      if (w.events[i].name === 'heal') life.n = Math.min(HEARTS, life.n + 1);
    }
    for (const id of [...w.match('#slime'), ...w.match('#blob')]) {
      if (h.safe || !over(p, b, ...box(w, id))) continue;
      if (w.has(id, 'king') || w.has(id, 'slime')) w.get(id, 'slime').beat = HOP;   // it sits down after a bite
      else w.get(id, 'pos').x = AWAY;
      life.n -= 1;
      h.safe = SAFE;
      w.emit('ouch', 'hero', w.names[id]);
    }
    for (let i = 1; i <= HEARTS; i++) w.get(w.ids.get('heart' + i), 'sprite').alpha = i <= life.n ? 100 : 20;
    room.left = w.match('#slime').length;
    if (life.n <= 0) { room.over = 1; w.emit('dead', 'hero', 'room'); return; }
    if (!room.left && !room.open) {
      room.open = 1;
      if (w.ids.has('door')) w.despawn(w.ids.get('door'));
      w.emit('clear', 'room', 'hero');
    }
  }, 'post');
};
