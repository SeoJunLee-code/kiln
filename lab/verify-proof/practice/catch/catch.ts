import type { Kiln } from '../../../../src/load.ts';

export default (k: Kiln): void => {
  k.component('game', 'the score', [
    { name: 'caught', type: 'int', def: 0 },
    { name: 'missed', type: 'int', def: 0 },
  ]);

  k.system((w) => {
    const g = w.get(w.ids.get('game')!, 'game')!, fish = w.ids.get('fish')!, cat = w.ids.get('cat')!;
    const f = w.get(fish, 'pos')!, c = w.get(cat, 'pos')!;
    const under = f.y > k.fx(9.5) && f.y < k.fx(11), beside = f.x < c.x + k.fx(2) && f.x + k.fx(0.8) > c.x;
    let again = false;
    if (under && beside) {
      g.caught = (g.caught as number) + 1;
      w.emit('eat');
      again = true;
      if (g.caught === 4) w.emit('win');
    } else if (f.y > k.fx(12)) {
      g.missed = (g.missed as number) + 1;
      w.emit('miss');
      again = true;
      if (g.missed === 3) w.emit('lose');
    }
    if (again) {
      f.y = 0;
      f.x = k.fx(w.rand() % 19);
    }
    w.get(w.ids.get('game')!, 'label')!.text = `Caught_${g.caught}__Missed_${g.missed}`;
  });
};
