import type { Kiln } from '/home/user/kiln/src/load.ts';

// The bell becomes a button half a second in.
export default (k: Kiln): void => {
  k.system((w) => {
    if (w.tick !== 30) return;
    const id = w.ids.get('bell');
    if (id !== undefined && !w.has(id, 'button')) w.add(id, 'button', { event: 'rung', action: 'none', key: '' });
  });
};
