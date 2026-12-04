import { ONE } from '../../../src/fx.ts';
import type { Kiln } from '../../../src/load.ts';

// Half a second in, a gong is made: an entity the scene does not begin with, a button from the start.
export default (k: Kiln): void => {
  k.system((w) => {
    if (w.tick !== 30 || w.ids.has('gong')) return;
    const id = w.spawn('gong');
    w.add(id, 'pos', { x: 5 * ONE, y: ONE, z: 0 });
    w.add(id, 'box', { w: ONE, h: ONE, d: 0 });
    w.add(id, 'button', { event: 'rung', action: 'none', key: '' });
  });
};
