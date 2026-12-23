// Which robot is picked, and its shader's `amount` going down to 0 and back to 1 when it is played.
const COLS = 4, TICKS = 60;

export default (k) => {
  k.component('picked', 'n: the robot the keys are at; age: ticks since its play began (-1: none); was: the keys held the tick before', [{ name: 'n', type: 'int', def: 0 }, { name: 'age', type: 'int', def: -1 }, { name: 'was', type: 'str', def: '' }]);
  k.system((w) => {
    const mark = w.query('picked')[0], p = w.get(mark, 'picked'), robots = w.match('#robot');
    const held = ['left', 'right', 'up', 'down', 'a', 'mouse'].filter((a) => w.on(a)), was = p.was.split(',');
    const hit = (a) => held.includes(a) && !was.includes(a);
    p.was = held.join();
    let to = p.n + hit('right') - hit('left') + COLS * hit('down') - COLS * hit('up'), play = hit('a');
    if (hit('mouse') && w.pointer) {
      const on = robots.findIndex((id) => { const q = w.get(id, 'pos'), b = w.get(id, 'box'); return w.pointer.x >= q.x && w.pointer.x < q.x + b.w && w.pointer.y >= q.y && w.pointer.y < q.y + b.h; });
      if (on >= 0) { play = on === p.n; to = on; }
    }
    if (to !== p.n && to >= 0 && to < robots.length) {
      w.get(robots[p.n], 'shader').amount = k.ONE;
      p.n = to;
      p.age = -1;
    }
    const robot = robots[p.n], at = w.get(robot, 'pos'), m = w.get(mark, 'pos');
    m.x = at.x - k.fx(0.2);
    m.y = at.y - k.fx(0.2);
    if (play) { p.age = 0; w.emit('play', w.names[robot]); }
    if (p.age < 0) return;
    p.age++;
    w.get(robot, 'shader').amount = Math.trunc((Math.abs(TICKS - p.age) * k.ONE) / TICKS);
    if (p.age === 2 * TICKS) p.age = -1;
  });
};
