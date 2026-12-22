// Hold the Castle: waves of enemies, towers, shots and gold.
// State: siege on the entity game; foe, tower and shot on the entities this script makes.
export default (k) => {
  k.component('siege', 'the run of the game', [
    { name: 'gold', type: 'int', def: 60 },
    { name: 'lives', type: 'int', def: 10 },
    { name: 'kind', type: 'int', def: 1 }, // the tower a click builds: 1 arrow, 2 cannon
    ...['wave', 'left', 'wait', 'born', 'built', 'shots', 'done', 'held', 'talk'].map((name) => ({ name, type: 'int', def: 0 })),
    { name: 'say', type: 'str', def: 'Build_a_tower,_then_press_N' },
  ]);
  k.component('road', 'the corners an enemy walks through, x,y;x,y', [{ name: 'pts', type: 'str' }]);
  k.component('foe', 'an enemy on the road', [
    { name: 'hp', type: 'int' }, { name: 'leg', type: 'int' }, { name: 'pays', type: 'int' },
    { name: 'speed', type: 'fx' }, { name: 'gone', type: 'fx' }, // how far it has walked
  ]);
  k.component('tower', 'a tower', [{ name: 'kind', type: 'int' }, { name: 'wait', type: 'int' }]);
  k.component('shot', 'a shot on its way', [{ name: 'to', type: 'str' }, { name: 'kind', type: 'int' }]);

  // Each wave: how many, how tough, how fast. Every fourth enemy is a brute: twice as tough, pays double.
  const WAVES = [
    { many: 6, hp: 3, speed: k.fx(1.5) },
    { many: 8, hp: 5, speed: k.fx(1.6) },
    { many: 10, hp: 8, speed: k.fx(1.7) },
    { many: 12, hp: 12, speed: k.fx(1.8) },
    { many: 14, hp: 17, speed: k.fx(2) },
  ];
  const PAYS = 5, APART = 55; // gold for an enemy; ticks between two of them
  const TOWERS = {
    1: { name: 'Arrow', cost: 20, range: k.fx(2.5), harm: 1, every: 30, splash: 0, color: '#60a5fa', shot: '#dbeafe' },
    2: { name: 'Cannon', cost: 50, range: k.fx(3), harm: 4, every: 90, splash: k.fx(1.2), color: '#a78bfa', shot: '#111827' },
  };
  const SHOT = k.fx(11), HALF = k.ONE >> 1;
  const sprite = (color) => ({ glyph: '', color, image: '', mesh: '', alpha: 100, parallax: 100 });

  k.system((w) => {
    const g = w.get(w.ids.get('game'), 'siege');
    if (g.done) return;
    const rows = w.get(w.ids.get('map'), 'tiles').rows.split('\n');
    const road = w.get(w.ids.get('map'), 'road').pts.split(';').map((p) => p.split(',').map((n) => Number(n) * k.ONE));
    const now = new Set(w.events.filter((e) => e.tick === w.tick - 1).map((e) => e.name));
    const tell = (text) => { g.say = text; g.talk = 2 * w.hz; };
    const mid = (id) => { const p = w.get(id, 'pos'), b = w.get(id, 'box'); return [p.x + (b.w >> 1), p.y + (b.h >> 1)]; };
    const near = (a, b, r) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 <= r * r;

    // The buttons.
    if (now.has('arrow')) g.kind = 1;
    if (now.has('cannon')) g.kind = 2;
    if (now.has('next') && !g.left && !w.query('foe').length) {
      g.wave += 1; g.left = WAVES[g.wave - 1].many; g.wait = 1;
      tell(`Wave_${g.wave}!`);
    }

    // New enemies, one after another from the start of the road.
    if (g.left > 0 && --g.wait === 0) {
      const wave = WAVES[g.wave - 1], brute = (wave.many - g.left) % 4 === 3;
      g.left -= 1; g.born += 1; g.wait = APART;
      const id = w.spawn('foe' + g.born), hp = brute ? wave.hp * 2 : wave.hp;
      w.add(id, 'pos', { x: road[0][0] - k.ONE + k.fx(0.15), y: road[0][1] + k.fx(0.15), z: 0 });
      w.add(id, 'box', { w: k.fx(0.7), h: k.fx(0.7), d: k.ONE });
      w.add(id, 'sprite', sprite(brute ? '#7f1d1d' : '#ef4444'));
      w.add(id, 'label', { text: `${hp}`, color: 'white' });
      w.add(id, 'foe', { hp, leg: 0, pays: brute ? PAYS * 2 : PAYS, speed: wave.speed, gone: 0 });
    }

    // They walk from corner to corner; at the last one they are in.
    for (const id of w.query('foe')) {
      const f = w.get(id, 'foe'), p = w.get(id, 'pos'), step = Math.trunc(f.speed / w.hz);
      const to = road[f.leg], dx = to[0] + k.fx(0.15) - p.x, dy = to[1] + k.fx(0.15) - p.y;
      if (Math.abs(dx) + Math.abs(dy) <= step) {
        p.x += dx; p.y += dy; f.leg += 1;
        if (f.leg === road.length) {
          w.despawn(id);
          g.lives -= 1;
          w.emit('through', 0, 0);
          continue;
        }
      } else if (dx) p.x += Math.sign(dx) * step;
      else p.y += Math.sign(dy) * step;
      f.gone += step;
    }

    // A tower shoots at the enemy in reach that has come farthest.
    for (const id of w.query('tower')) {
      const t = w.get(id, 'tower'), kind = TOWERS[t.kind];
      if (t.wait > 0) { t.wait -= 1; continue; }
      const at = mid(id);
      let best = -1, far = -1;
      for (const f of w.query('foe')) {
        const gone = w.get(f, 'foe').gone;
        if (gone > far && near(at, mid(f), kind.range)) { best = f; far = gone; }
      }
      if (best < 0) continue;
      t.wait = kind.every;
      g.shots += 1;
      const shot = w.spawn('shot' + g.shots), size = kind.splash ? k.fx(0.4) : k.fx(0.22);
      w.add(shot, 'pos', { x: at[0] - (size >> 1), y: at[1] - (size >> 1), z: 0 });
      w.add(shot, 'box', { w: size, h: size, d: k.ONE });
      w.add(shot, 'round', {});
      w.add(shot, 'sprite', sprite(kind.shot));
      w.add(shot, 'shot', { to: w.names[best], kind: t.kind });
    }

    // Shots follow their enemy; a cannon ball hurts everyone close to where it lands.
    const hurt = (id, harm) => {
      const f = w.get(id, 'foe');
      f.hp -= harm;
      w.get(id, 'label').text = `${f.hp}`;
      if (f.hp > 0) return;
      g.gold += f.pays;
      w.despawn(id);
      w.emit('kill', 0, 0);
    };
    for (const id of w.query('shot')) {
      const s = w.get(id, 'shot'), kind = TOWERS[s.kind], to = w.ids.get(s.to);
      if (to === undefined) { w.despawn(id); continue; }
      const a = mid(id), b = mid(to), step = Math.trunc(SHOT / w.hz);
      if (near(a, b, step)) {
        w.despawn(id);
        if (kind.splash) { for (const f of w.query('foe')) if (near(b, mid(f), kind.splash)) hurt(f, kind.harm); }
        else hurt(to, kind.harm);
        continue;
      }
      const long = Math.trunc(Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)), p = w.get(id, 'pos');
      p.x += Math.trunc(((b[0] - a[0]) * step) / long);
      p.y += Math.trunc(((b[1] - a[1]) * step) / long);
    }

    // The mouse: the cell under it, green where the chosen tower can go; a click builds it there.
    const mark = w.get(w.ids.get('cursor'), 'sprite'), cell = w.get(w.ids.get('cursor'), 'pos'), kind = TOWERS[g.kind];
    const x = w.pointer ? Math.floor(w.pointer.x / k.ONE) : -1, y = w.pointer ? Math.floor(w.pointer.y / k.ONE) : -1;
    const on = y >= 0 && y < rows.length && x >= 0 && x < rows[0].length;
    const taken = on && w.query('tower').some((id) => w.get(id, 'pos').x >> 16 === x && w.get(id, 'pos').y >> 16 === y);
    const free = on && rows[y][x] === '.' && !taken;
    mark.alpha = on ? 45 : 0;
    mark.color = free && g.gold >= kind.cost ? '#4ade80' : '#ef4444';
    if (on) { cell.x = x * k.ONE; cell.y = y * k.ONE; }
    const click = w.on('mouse') && !g.held;
    g.held = w.on('mouse') ? 1 : 0;
    if (click && on) {
      if (!free) tell('You_can_only_build_on_free_grass');
      else if (g.gold < kind.cost) tell('Not_enough_gold');
      else {
        g.gold -= kind.cost; g.built += 1;
        tell(`${kind.name}_tower_built`);
        const id = w.spawn('tower' + g.built);
        w.add(id, 'pos', { x: x * k.ONE + k.fx(0.1), y: y * k.ONE + k.fx(0.1), z: 0 });
        w.add(id, 'box', { w: k.fx(0.8), h: k.fx(0.8), d: k.ONE });
        w.add(id, 'sprite', sprite(kind.color));
        w.add(id, 'tower', { kind: g.kind, wait: 0 });
        w.emit('build', 0, 0);
      }
    }

    // How it stands.
    const quiet = !g.left && !w.query('foe').length;
    if (g.lives <= 0) { g.lives = 0; g.done = 1; w.emit('lost', 0, 0); }
    else if (quiet && g.wave === WAVES.length) { g.done = 1; w.emit('won', 0, 0); }
    if (g.talk > 0 && --g.talk === 0) g.say = '';
    if (!g.talk) g.say = quiet ? (g.wave ? 'All_clear._Build,_then_press_N' : 'Build_a_tower,_then_press_N') : '';
    const label = (name, text) => { w.get(w.ids.get(name), 'label').text = text; };
    label('gold', `Gold_${g.gold}`);
    label('castle', `Castle_${g.lives}`);
    label('wave', `Wave_${g.wave}/${WAVES.length}`);
    label('say', g.say);
    w.get(w.ids.get('arrow'), 'sprite').color = g.kind === 1 ? '#1d4ed8' : '#334155';
    w.get(w.ids.get('cannon'), 'sprite').color = g.kind === 2 ? '#1d4ed8' : '#334155';
    w.get(w.ids.get('next'), 'sprite').color = quiet ? '#15803d' : '#334155';
  });
};
