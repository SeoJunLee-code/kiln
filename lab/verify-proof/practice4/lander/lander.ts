// Moon lander: how the ship flies and what counts as a landing. State: flight on the entity game.
export default (k) => {
  k.component('flight', 'one descent', [
    { name: 'mode', type: 'int', def: 0 }, // 0 flying, 1 landed, 2 crashed
    { name: 'fuel', type: 'int', def: 1000 }, // tenths of a unit
    { name: 'say', type: 'str', def: '' },
  ]);

  // Units a second, and units a second each second.
  const GRAVITY = k.fx(1.5), ENGINE = k.fx(3.6), JET = k.fx(1.6);
  const SAFE_DOWN = k.fx(2), SAFE_SIDE = k.fx(1);
  const BURN_MAIN = 2, BURN_JET = 1; // tenths of a unit of fuel each tick
  const WIDTH = k.fx(24);

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'flight');
    const ship = w.ids.get('ship'), p = w.get(ship, 'pos'), b = w.get(ship, 'box'), v = w.get(ship, 'vel');
    const each = (a) => Math.trunc(a / w.hz);
    let main = false, left = false, right = false;

    if (g.mode === 0) {
      main = w.on('up') && g.fuel > 0;
      left = w.on('left') && g.fuel > 0;
      right = w.on('right') && g.fuel > 0;
      v.y += each(GRAVITY) - (main ? each(ENGINE) : 0);
      v.x += (right ? each(JET) : 0) - (left ? each(JET) : 0);
      g.fuel = Math.max(0, g.fuel - (main ? BURN_MAIN : 0) - (left ? BURN_JET : 0) - (right ? BURN_JET : 0));
      // The edges of the picture hold the ship in.
      if (p.x <= 0 && v.x < 0) { p.x = 0; v.x = 0; }
      if (p.x >= WIDTH - b.w && v.x > 0) { p.x = WIDTH - b.w; v.x = 0; }
      if (p.y <= 0 && v.y < 0) { p.y = 0; v.y = 0; }

      const meets = (id) => {
        const q = w.get(id, 'pos'), c = w.get(id, 'box');
        return p.x < q.x + c.w && q.x < p.x + b.w && p.y < q.y + c.h && q.y < p.y + b.h;
      };
      const pad = w.ids.get('pad'), pp = w.get(pad, 'pos'), pb = w.get(pad, 'box');
      const end = (mode, say, event) => { g.mode = mode; g.say = say; v.x = 0; v.y = 0; w.emit(event, ship, pad); };
      if (w.match('#rock').some(meets)) end(2, 'You_crashed_into_the_rocks!_R:_try_again', 'crash');
      else if (meets(pad)) {
        const on = p.x >= pp.x && p.x + b.w <= pp.x + pb.w;
        if (!on) end(2, 'You_missed_the_pad!_R:_try_again', 'crash');
        else if (v.y > SAFE_DOWN || Math.abs(v.x) > SAFE_SIDE) end(2, 'Too_fast,_you_crashed!_R:_try_again', 'crash');
        else { end(1, `Landed!_Fuel_left:_${Math.trunc(g.fuel / 10)}___R:_again`, 'landed'); p.y = pp.y - b.h; }
      }
    }

    // What the pilot sees.
    w.get(w.ids.get('flame'), 'sprite').alpha = main ? 100 : 0;
    w.get(w.ids.get('jetr'), 'sprite').alpha = left ? 100 : 0;
    w.get(w.ids.get('jetl'), 'sprite').alpha = right ? 100 : 0;
    w.get(ship, 'sprite').color = g.mode === 2 ? '#ef4444' : '#e5e7eb';
    const tenths = (n) => { const t = Math.round((Math.abs(n) * 10) / k.ONE); return `${Math.trunc(t / 10)}.${t % 10}`; };
    const show = (name, text, good) => { const l = w.get(w.ids.get(name), 'label'); l.text = text; l.color = good ? '#4ade80' : '#f87171'; };
    show('down', `${v.y < 0 ? 'Rising' : 'Falling'}_${tenths(v.y)}`, v.y <= SAFE_DOWN);
    show('side', `Sideways_${tenths(v.x)}`, Math.abs(v.x) <= SAFE_SIDE);
    show('fuel', `Fuel_${Math.trunc(g.fuel / 10)}`, g.fuel > 200);
    w.get(w.ids.get('say'), 'label').text = g.say;
  });
};
