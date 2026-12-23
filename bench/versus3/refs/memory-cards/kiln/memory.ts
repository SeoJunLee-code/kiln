// Screens: 0 title, 1 menu, 2 help, 3 play, 4 end. The deal is a string of colour numbers, `up` one of 0 and 1.
export default (k: any) => {
  const COLOURS = ['#FF2020', '#FF9020', '#FFE020', '#20D040', '#3050FF', '#FF30D0'], int = (name: string, def = 0) => ({ name, type: 'int', def }), str = (name: string) => ({ name, type: 'str', def: '' });
  k.component('memory', 'the game', [int('screen'), int('enter'), int('escape'), int('mouse'), int('left'), str('deal'), str('up'), str('open'), int('drawn', -1)]);
  k.system((w: any) => {
    const g = w.get(w.ids.get('game'), 'memory'), size = w.get(w.ids.get('size'), 'tally'), was = `${g.screen} ${size.n} ${g.up}`;
    const enter = w.on('enter') ? 1 : 0, escape = w.on('escape') ? 1 : 0, mouse = w.on('mouse') ? 1 : 0, hit = enter && !g.enter, esc = escape && !g.escape, click = mouse && !g.mouse && w.pointer;
    g.enter = enter; g.escape = escape; g.mouse = mouse;
    const over = (id: number): boolean => { const p = w.get(id, 'pos'), b = w.get(id, 'box'), at = w.pointer; return at.x >= p.x && at.x < p.x + b.w && at.y >= p.y && at.y < p.y + b.h; };
    const shuffled = (list: number[]): number[] => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = w.rand() % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const deal = (): void => {
      // The random numbers of a scene begin the same each time: how long the player took to get here decides where in them to go on.
      for (let i = w.tick % 997; i > 0; i--) w.rand();
      const some = shuffled([0, 1, 2, 3, 4, 5]).slice(0, size.n ? 6 : 3), all = shuffled([...some, ...some]), cols = size.n ? 4 : 3, rows = all.length / cols;
      for (const id of w.match('#card')) w.despawn(id);
      all.forEach((_, i) => { const p = w.get(w.spawn('card'), 'pos'); p.x = k.fx(12 - cols * 1.5 + 0.25) + k.fx(3) * (i % cols); p.y = k.fx(6.75 - rows * 1.75 + 0.25) + k.fx(3.5) * Math.trunc(i / cols); });
      g.deal = all.join(''); g.up = '0'.repeat(all.length); g.open = ''; g.left = 0; g.screen = 3;
    };
    const setUp = (i: number, v: string): void => { g.up = g.up.slice(0, i) + v + g.up.slice(i + 1); };
    if (g.screen === 0) { if (hit) g.screen = 1; }
    else if (g.screen === 1) {
      if (click && over(w.ids.get('play'))) deal();
      else if (click && over(w.ids.get('large'))) { size.n = 1 - size.n; w.emit('saved', w.ids.get('size'), w.ids.get('size')); }
      else if (click && over(w.ids.get('help'))) g.screen = 2;
    } else if (g.screen === 2) { if (click && over(w.ids.get('back'))) g.screen = 1; }
    else if (esc) { g.screen = 1; for (const id of w.match('#card')) w.despawn(id); }
    else if (g.screen === 4) { if (hit) deal(); }
    else if (g.left > 0) {
      if (--g.left === 0) {
        for (const i of g.open ? g.open.split(' ') : []) setUp(Number(i), '0');
        g.open = '';
        if (!g.up.includes('0')) { g.screen = 4; for (const id of w.match('#card')) w.despawn(id); }
      }
    } else if (click) {
      const i = w.match('#card').findIndex((id: number) => over(id));
      if (i >= 0 && g.up[i] === '0') {
        setUp(i, '1');
        if (g.open === '') g.open = String(i);
        else if (g.deal[Number(g.open)] !== g.deal[i]) { g.open += ` ${i}`; g.left = 60; }
        else { g.open = ''; if (!g.up.includes('0')) g.left = 60; }
      }
    }
    if (was === `${g.screen} ${size.n} ${g.up}`) return;
    const put = (name: string, x: number): void => { w.get(w.ids.get(name), 'pos').x = k.fx(x); }, say = (name: string, text: string): void => { w.get(w.ids.get(name), 'label').text = text || '_'; };
    put('bar', g.screen === 0 || g.screen === 4 ? 7 : -50);
    w.get(w.ids.get('bar'), 'sprite').color = g.screen === 4 ? '#FF30D0' : '#20D0FF';
    for (const b of ['play', 'large', 'help']) put(b, g.screen === 1 ? 8.75 : -50);
    put('back', g.screen === 2 ? 10 : -50);
    w.get(w.ids.get('head'), 'pos').y = k.fx(g.screen === 1 || g.screen === 2 ? 2.5 : 7.4);
    say('head', ['Memory', 'Memory', 'Rules', '', 'All_found'][g.screen]);
    w.get(w.ids.get('hint'), 'pos').y = k.fx(g.screen === 1 ? 11 : g.screen === 2 ? 5 : 9);
    say('hint', ['Enter_to_start', size.n ? 'Large:_12_cards' : 'Small:_6_cards', 'Turn_over_two_cards_at_a_time._Two_of_one_colour_stay_up.', '', 'Enter_for_a_new_game,_Escape_for_the_menu'][g.screen]);
    w.get(w.ids.get('more'), 'pos').y = k.fx(6.5);
    say('more', g.screen === 2 ? 'Find_all_the_pairs.' : '');
    w.match('#card').forEach((id: number, i: number) => { w.get(id, 'sprite').color = g.up[i] === '1' ? COLOURS[Number(g.deal[i])] : '#20D0FF'; });
  });
};
