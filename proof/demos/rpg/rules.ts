// The rules components cannot express in the role playing game:
//   walker   moves one cell per press (a held key walks on), slides there, bumps a taken cell
//   talk     walking into a pawn shows its lines one by one (a or enter); fight=1: a fight follows
//   fighter  the turn-based fight: damage less armor, Defend adds armor until the next turn,
//            the opponent strikes a quarter second after its turn begins
//   lifebar  a bar whose width follows a fighter's life
// Everything lives in one scene: the camera (entity `view`) goes to the arena for the fight and
// back to the map afterwards, so the map is still as it was.
export default (k) => {
  const ONE = k.ONE;
  k.component('rpg', 'game state: mode 0 map, 1 dialogue, 2 fight, 3 fading to the fight; arena: y of the fight screen', [
    { name: 'mode', type: 'int', def: 0 },
    { name: 'talker', type: 'int', def: -1 },
    { name: 'line', type: 'int', def: 0 },
    { name: 'turn', type: 'int', def: 0 },
    { name: 'wait', type: 'int', def: 0 },
    { name: 'was', type: 'int', def: 0 },
    { name: 'arena', type: 'int', def: 12 },
  ]);
  k.component('walker', 'moves one cell per press (needs ctrl 0 and vel); slide: ticks per cell', [
    { name: 'tx', type: 'int', def: -1 },
    { name: 'ty', type: 'int', def: -1 },
    { name: 'dx', type: 'int', def: 0 },
    { name: 'dy', type: 'int', def: 0 },
    { name: 'probe', type: 'int', def: 0 },
    { name: 'wait', type: 'int', def: 0 },
    { name: 'lock', type: 'int', def: 0 },
    { name: 'slide', type: 'int', def: 8 },
  ]);
  k.component('talk', 'lines shown when a walker walks into this pawn, parted by |; fight=1: then a fight', [
    { name: 'lines', type: 'str', def: '' },
    { name: 'fight', type: 'int', def: 0 },
  ]);
  k.component('fighter', 'side 0 the player, 1 the opponent; defend: armor Defend adds until the next turn', [
    { name: 'side', type: 'int', def: 0 },
    { name: 'life', type: 'int', def: 1 },
    { name: 'max', type: 'int', def: 1 },
    { name: 'damage', type: 'int', def: 1 },
    { name: 'armor', type: 'int', def: 0 },
    { name: 'guard', type: 'int', def: 0 },
    { name: 'defend', type: 'int', def: 1 },
  ]);
  k.component('lifebar', 'a bar as wide as full at full life of the fighter named by of', [
    { name: 'of', type: 'str', def: '' },
    { name: 'full', type: 'fx', def: ONE },
  ]);

  const DIRS = [['right', 1, 0], ['left', -1, 0], ['down', 0, 1], ['up', 0, -1]];

  const text = (w, name, t) => {
    const id = w.ids.get(name);
    if (id !== undefined) w.get(id, 'label').text = t;
  };

  /** The solid entity (not a tile map) whose box holds the middle of cell (cx, cy), or -1. */
  const pawnAt = (w, self, cx, cy) => {
    const mx = cx * ONE + ONE / 2, my = cy * ONE + ONE / 2;
    for (const id of w.query('solid', 'pos', 'box')) {
      if (id === self || w.has(id, 'tiles')) continue;
      const p = w.get(id, 'pos'), b = w.get(id, 'box');
      if (p.x <= mx && mx < p.x + b.w && p.y <= my && my < p.y + b.h) return id;
    }
    return -1;
  };

  const lock = (w) => { for (const id of w.query('walker')) w.get(id, 'walker').lock = 1; };

  const showLine = (w, g) => {
    const lines = w.get(g.talker, 'talk').lines.split('|');
    text(w, 'say', lines[g.line] + '___(Z)');
  };

  const endFight = (w, g, line, event) => {
    g.mode = 0;
    g.talker = -1;
    w.get(w.ids.get('view'), 'pos').y = 0;
    lock(w);
    text(w, 'say', line);
    text(w, 'news', '');
    w.emit(event);
  };

  const map = (w, g) => {
    for (const id of w.query('walker', 'pos', 'vel')) {
      const wk = w.get(id, 'walker'), p = w.get(id, 'pos'), v = w.get(id, 'vel');
      v.x = 0; v.y = 0;
      if (wk.tx < 0) { wk.tx = Math.trunc(p.x / ONE); wk.ty = Math.trunc(p.y / ONE); }
      const step = Math.trunc(ONE / wk.slide);
      const gx = wk.tx * ONE, gy = wk.ty * ONE;
      if (p.x !== gx || p.y !== gy) {
        p.x += Math.max(-step, Math.min(step, gx - p.x));
        p.y += Math.max(-step, Math.min(step, gy - p.y));
        continue;
      }
      const dir = DIRS.find(([key]) => w.on(key));
      if (wk.lock) { if (!dir) wk.lock = 0; continue; }
      if (wk.wait > 0) { wk.wait -= 1; continue; }
      if (!dir) continue;
      const by = pawnAt(w, id, wk.tx + dir[1], wk.ty + dir[2]);
      if (by >= 0 && w.has(by, 'talk')) {
        g.mode = 1; g.talker = by; g.line = 0;
        showLine(w, g);
        w.emit('talk', w.names[id], w.names[by]);
      } else if (by >= 0) {
        wk.wait = wk.slide;
        w.emit('bump', w.names[id], w.names[by]);
      } else {
        // The first slice of the slide goes by vel, so the engine's collision says whether a
        // wall tile is in the way; the post system looks at where that left the walker.
        text(w, 'say', '');
        wk.dx = dir[1]; wk.dy = dir[2]; wk.probe = 1;
        v.x = dir[1] * step * w.hz; v.y = dir[2] * step * w.hz;
      }
    }
  };

  const fight = (w, g, press) => {
    let me = -1, foe = -1;
    for (const id of w.query('fighter')) { if (w.get(id, 'fighter').side === 0) me = id; else foe = id; }
    const mf = w.get(me, 'fighter'), ff = w.get(foe, 'fighter');
    const strike = (d, af, df) => {
      const dmg = Math.max(0, af.damage - (df.armor + df.guard));
      df.life = Math.max(0, df.life - dmg);
      w.emit('hit', w.names[d]);
      return dmg;
    };
    if (g.turn === 0) {
      if (press & 1) {
        const dmg = strike(foe, mf, ff);
        text(w, 'news', `You_hit_for_${dmg}`);
        if (ff.life === 0) return endFight(w, g, 'You_won_the_fight!', 'won');
        g.turn = 1; g.wait = Math.trunc(w.hz / 4);
      } else if (press & 2) {
        mf.guard = mf.defend;
        text(w, 'news', `You_defend:_armor_+${mf.defend}`);
        w.emit('defend', w.names[me]);
        g.turn = 1; g.wait = Math.trunc(w.hz / 4);
      } else if (press & 4) {
        return endFight(w, g, 'You_ran_away.', 'fled');
      }
    } else if (g.wait > 0) {
      g.wait -= 1;
    } else {
      const dmg = strike(me, ff, mf);
      text(w, 'news', `The_opponent_hits_for_${dmg}`);
      if (mf.life === 0) return endFight(w, g, 'The_opponent_won_the_fight.', 'lost');
      mf.guard = 0;
      g.turn = 0;
    }
  };

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'rpg');
    const held = (w.on('a') ? 1 : 0) | (w.on('b') ? 2 : 0) | (w.on('enter') ? 4 : 0);
    const press = held & ~g.was;
    g.was = held;
    if (g.mode === 0) map(w, g);
    else if (g.mode === 1) {
      if (!(press & 5)) return;
      const talk = w.get(g.talker, 'talk');
      g.line += 1;
      if (g.line < talk.lines.split('|').length) return showLine(w, g);
      text(w, 'say', '');
      if (!talk.fight) { g.mode = 0; g.talker = -1; lock(w); return; }
      // The fight: first the screen fades to black (the system after movement, below).
      g.mode = 3; g.wait = 0;
    } else if (g.mode === 3) return;
    else fight(w, g, press);
    for (const id of w.query('lifebar', 'box')) {
      const bar = w.get(id, 'lifebar'), f = w.get(w.ids.get(bar.of), 'fighter');
      w.get(id, 'box').w = Math.max(1, Math.trunc((bar.full * f.life) / f.max));
      text(w, w.names[id], `${f.life}/${f.max}`);
    }
  });

  // The fade to the fight, after movement so that the tweens hear what it emits (they look at the events of
  // the tick's end): dim at once (dusk darkens), and a quarter second on fresh life on both sides, the
  // camera to the arena, the player's turn, and fight (dawn, black at that tick, lightens).
  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'rpg');
    if (g.mode !== 3) return;
    if (g.wait++ === 0) w.emit('dim');
    if (g.wait <= w.hz / 4) return;
    g.mode = 2; g.turn = 0; g.wait = 0;
    for (const id of w.query('fighter')) { const f = w.get(id, 'fighter'); f.life = f.max; f.guard = 0; }
    w.get(w.ids.get('view'), 'pos').y = g.arena * ONE;
    w.get(w.ids.get('dusk'), 'sprite').alpha = 0;
    w.get(w.ids.get('dawn'), 'sprite').alpha = 100;
    text(w, 'news', 'Your_turn');
    w.emit('fight');
  }, 'post');

  // After movement: a walker that took no step on its first slice met a wall tile.
  k.system((w) => {
    for (const id of w.query('walker', 'pos', 'vel')) {
      const wk = w.get(id, 'walker'), p = w.get(id, 'pos'), v = w.get(id, 'vel');
      if (!wk.probe) continue;
      wk.probe = 0;
      v.x = 0; v.y = 0;
      if (p.x === wk.tx * ONE && p.y === wk.ty * ONE) {
        wk.wait = wk.slide;
        w.emit('bump', w.names[id], '');
      } else {
        wk.tx += wk.dx; wk.ty += wk.dy;
      }
    }
  }, 'post');
};
