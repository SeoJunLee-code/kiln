// Three lamps lit by the keys 1, 2, 3 in one right order: 2, 3, 1. A wrong key puts all out; the fifth wrong key ends it.
import type { Kiln } from '../../../../../src/load.ts';

const RIGHT = ['2', '3', '1'];
export default (k: Kiln): void => {
  k.component('order', 'how far the order is', [{ name: 'lit', type: 'int', def: 0 }, { name: 'wrong', type: 'int', def: 0 }, { name: 'was', type: 'str', def: '-' }]);
  k.system((w) => {
    const id = w.ids.get('state')!, o = w.get(id, 'order')!, key = ['1', '2', '3'].find((x) => w.on(x)) ?? '-';
    if (key === o.was) return;
    o.was = key;
    if (key === '-') return;
    if (key === RIGHT[o.lit as number]) o.lit = (o.lit as number) + 1;
    else { o.lit = 0; o.wrong = (o.wrong as number) + 1; w.emit('buzz'); }
    for (const [i, x] of RIGHT.entries()) w.get(w.ids.get(`lamp${x}`)!, 'sprite')!.color = i < (o.lit as number) ? 'gold' : '#444444';
    w.get(id, 'label')!.text = `Lit_${o.lit}_of_3`;
    if (o.lit === 3) w.emit('open');
    if ((o.wrong as number) >= 5) w.emit('shut');
  });
};
